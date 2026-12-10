/**
 * Adaptive BGM step 4e (2026-12-08): the music's OWN estimate of the shared (server) clock.
 *
 * Why: every client schedules the music on server ms. Foundry's estimate (game.time.serverTime, core client/core/time.js
 * GameTime.sync) is ONE "time" ping per page load, redone every 5 min, with no minimum-round-trip filter: a ping taken while
 * the page is busy is off by tens (up to hundreds) of ms, and the estimate JUMPS at each re-sync. Measured (bgm-4d): P - G
 * -9 / -3 / -25 ms, then -94 ms after the GM's own re-sync during a busy show.
 *
 * What: an NTP-style exchange with the SAME server answer Foundry uses (socket "time" -> { serverTime }), so the reference is
 * the server itself (no GM needed; a GM reload changes nothing):
 *   - samples: t0 / t1 on performance.now() around the ack; offset = serverTime + 0.5 - (t0 + rtt/2); rtt > maxRttMs rejected.
 *   - estimate: the sample with the smallest rtt (+ an age penalty for clock drift) in a short window; its error is <= rtt/2.
 *   - boot burst at ready, follow-up bursts, then a small refresh every refreshMs, never while the music is frozen (a show
 *     hold, a landing within freezeLeadMs): a busy moment gives slow round trips anyway, and the filter drops them.
 *   - the applied offset: the first estimate is taken at once (lock); later it SNAPS only while no adaptive music plays here,
 *     else it SLEWS at most slewMsPerS (a tick moves it <= slewMsPerS * tick), and stands still while frozen.
 *   - fallback: until the first good sample (or if none ever comes) the clock is Foundry's estimate; once locked, a failing
 *     exchange keeps the last estimate (it never falls back to Foundry's jumpy one).
 * Pure: every Foundry / timer dependency is injected (tests: shared-clock.test.mjs).
 */
export const CLOCK_CONFIG = {
  bootSamples: 6,          // samples at ready (sequential)
  bootGapMs: 80,           // between two samples of a burst
  followUpMs: [2500, 9000],// extra bursts after the boot burst (the page is often still busy at ready)
  refreshMs: 30000,        // then one small burst this often
  refreshSamples: 3,
  frozenRetryMs: 2000,     // a refresh due while frozen is retried this much later
  timeoutMs: 2000,         // a sample without an answer by then fails
  maxRttMs: 400,           // a slower round trip is rejected outright
  window: 24,              // samples kept
  maxAgeMs: 10 * 60 * 1000,
  agePenaltyMsPerS: 0.05,  // 50 ppm: an old fast sample loses to a fresh one once drift could exceed the rtt gain
  slewMsPerS: 1,           // applied-offset correction rate while the music plays (no audio is touched by it)
  tickMs: 250,
  maxTickDtMs: 1000,       // a throttled (hidden) tab never takes a bigger step than slewMsPerS * 1 s
  hardSnapMs: 250,         // a playing client off by more than this (broken estimate) snaps instead of slewing for minutes
  freezeLeadMs: 1000,      // music-state: no correction while a landing is within this of sounding
  rebaseMs: 50,            // a server whose time moved (restart): this many ms of disagreement ...
  rebaseCount: 3,          // ... on this many good samples in a row drops the old samples
  stateLog: 40,            // clock events kept for the debug log
};

export class SharedClock {
  /**
   * deps: { perfNow(), request() -> Promise<{ serverTime, t1? } | null>, foundryNow() -> server ms or NaN, isPlaying(), isFrozen() -> false | reason,
   *         onEvent(ev), setTimer(fn, ms), clearTimer(id), setTick(fn, ms), clearTick(id), config }
   */
  constructor(deps = {}) {
    this.d = deps;
    this.cfg = { ...CLOCK_CONFIG, ...(deps.config || {}) };
    this.samples = [];            // { rtt, offset, at }
    this.locked = false;
    this.cur = 0;                 // applied offset (server ms - perf ms)
    this.target = 0;              // best estimate
    this.best = null;
    this.lastTick = null;
    this.stats = { accepted: 0, rejected: 0, held: 0, failures: 0, snaps: 0, hardSnaps: 0, rebases: 0, frozenTicks: 0, frozenSkips: 0, maxStepMs: 0, lastOkAt: null, lastFailAt: null };
    this.pending = [];            // good samples that disagree with the estimate (a moved server clock), see addSample
    this.log = [];
    this._timer = null; this._tick = null; this._running = false; this._sampling = false;
  }
  perf() { return this.d.perfNow ? this.d.perfNow() : performance.now(); }
  foundry() { const f = this.d.foundryNow ? Number(this.d.foundryNow()) : NaN; return Number.isFinite(f) && f > 0 ? f : Date.now(); }
  playing() { try { return !!this.d.isPlaying?.(); } catch { return false; } }
  frozen() { try { return this.d.isFrozen?.() || false; } catch { return false; } }
  emit(ev) {
    const e = { ...ev, perf: +this.perf().toFixed(1) };
    this.log.push(e); if (this.log.length > this.cfg.stateLog) this.log.shift();
    try { this.d.onEvent?.(e, this); } catch { /* logging only */ }
    return e;
  }

  /** Server ms now: Foundry's estimate until locked, then perf + the applied offset. */
  now() { return this.locked ? this.perf() + this.cur : this.foundry(); }
  get source() { return this.locked ? "server-ping" : "foundry"; }

  /** Pick the best sample (min rtt + age penalty) among those kept. */
  pickBest(nowPerf = this.perf()) {
    let best = null, score = Infinity;
    for (const s of this.samples) {
      const sc = s.rtt + Math.max(0, nowPerf - s.at) / 1000 * this.cfg.agePenaltyMsPerS;
      if (sc < score) { score = sc; best = s; }
    }
    return best;
  }

  /** One finished exchange. Returns { accepted, reason?, sample? }. */
  addSample(t0, t1, serverTime) {
    const rtt = t1 - t0, srv = Number(serverTime);
    if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(srv) || srv <= 0) { this.stats.failures++; this.stats.lastFailAt = t1; return { accepted: false, reason: "invalid" }; }
    if (rtt > this.cfg.maxRttMs) { this.stats.rejected++; return { accepted: false, reason: `rtt ${rtt.toFixed(1)} ms over ${this.cfg.maxRttMs}` }; }
    const s = { rtt, offset: srv + 0.5 - (t0 + rtt / 2), at: t1 };
    // A server whose clock moved (restart). An honest sample is never further from the truth than rtt/2, so a good sample that
    // disagrees with the best by more than both half round trips + rebaseMs means the reference moved: it is held back (not
    // used) until rebaseCount of them agree, then they replace the old samples (one rebase, no flip-flop between old and new).
    const prev = this.pickBest(t1);
    if (prev && rtt <= prev.rtt * 2 + 5 && Math.abs(s.offset - prev.offset) > this.cfg.rebaseMs + rtt / 2 + prev.rtt / 2) {
      this.pending.push(s);
      if (this.pending.length < this.cfg.rebaseCount) { this.stats.held++; return { accepted: false, reason: "disagrees with the estimate (held: server clock moved?)" }; }
      this.samples = this.pending; this.pending = []; this.stats.rebases++;
      this.emit({ kind: "rebase", fromMs: +prev.offset.toFixed(2), toMs: +s.offset.toFixed(2) });
    } else { this.pending = []; this.samples.push(s); }
    this.samples = this.samples.filter(x => t1 - x.at <= this.cfg.maxAgeMs).slice(-this.cfg.window);
    this.stats.accepted++; this.stats.lastOkAt = t1;
    this.best = this.pickBest(t1); this.target = this.best.offset;
    if (!this.locked) {
      const fromFoundry = this.target - (this.foundry() - this.perf());
      this.locked = true; this.cur = this.target; this.lastTick = this.perf();
      this.emit({ kind: "lock", offsetMs: +this.cur.toFixed(2), rttMs: +this.best.rtt.toFixed(2), vsFoundryMs: +fromFoundry.toFixed(2), playing: this.playing() });
    } else if (!this.playing() && !this.frozen() && this.cur !== this.target) {
      const step = this.target - this.cur; this.cur = this.target; this.stats.snaps++;
      if (Math.abs(step) >= 0.5) this.emit({ kind: "snap", stepMs: +step.toFixed(2), why: "no adaptive music playing here" });
    }
    return { accepted: true, sample: s };
  }

  /** Advance the applied offset toward the estimate (called every tickMs). Returns the step taken (ms). */
  tick() {
    const p = this.perf(), dt = this.lastTick == null ? 0 : Math.min(Math.max(0, p - this.lastTick), this.cfg.maxTickDtMs);
    this.lastTick = p;
    if (!this.locked) return 0;
    const err = this.target - this.cur;
    if (err === 0) return 0;
    if (this.frozen()) { this.stats.frozenTicks++; return 0; }
    if (!this.playing()) { this.cur = this.target; this.stats.snaps++; return err; }
    if (Math.abs(err) > this.cfg.hardSnapMs) {
      this.cur = this.target; this.stats.hardSnaps++;
      this.emit({ kind: "hard-snap", stepMs: +err.toFixed(2) });
      return err;
    }
    const cap = this.cfg.slewMsPerS * dt / 1000, step = Math.max(-cap, Math.min(cap, err));
    this.cur += step;
    if (Math.abs(step) > this.stats.maxStepMs) this.stats.maxStepMs = Math.abs(step);
    return step;
  }

  /** One exchange through deps.request (sequential use only). */
  async sampleOnce() {
    const t0 = this.perf();
    let r = null;
    try {
      r = await Promise.race([Promise.resolve(this.d.request?.()), new Promise(res => (this.d.setTimer ?? setTimeout)(() => res(null), this.cfg.timeoutMs))]);
    } catch { r = null; }
    const t1 = Number.isFinite(r?.t1) ? r.t1 : this.perf();
    if (!r || !Number.isFinite(Number(r.serverTime))) { this.stats.failures++; this.stats.lastFailAt = t1; return { accepted: false, reason: r ? "no serverTime" : "timeout / no answer" }; }
    return this.addSample(t0, t1, r.serverTime);
  }
  async burst(n, why) {
    if (this._sampling) return null;
    this._sampling = true;
    const before = this.stats.accepted, wait = (ms) => new Promise(res => (this.d.setTimer ?? setTimeout)(res, ms));
    try {
      for (let i = 0; i < n; i++) {
        if (i > 0) await wait(this.cfg.bootGapMs);
        if (why !== "boot" && this.frozen()) { this.stats.frozenSkips++; break; }
        await this.sampleOnce();
      }
    } finally { this._sampling = false; }
    return this.emit({ kind: "burst", why, got: this.stats.accepted - before, of: n, ...this.summary() });
  }
  summary() {
    return { source: this.source, offsetMs: +this.cur.toFixed(2), targetMs: +this.target.toFixed(2), pendingMs: +(this.target - this.cur).toFixed(2),
      bestRttMs: this.best ? +this.best.rtt.toFixed(2) : null, n: this.samples.length };
  }

  /** Start sampling: boot burst now, follow-ups, then the periodic refresh. */
  start() {
    if (this._running) return;
    this._running = true;
    const setT = this.d.setTimer ?? setTimeout, setI = this.d.setTick ?? setInterval;
    this.lastTick = this.perf();
    this._tick = setI(() => { try { this.tick(); } catch { /* keep ticking */ } }, this.cfg.tickMs);
    const plan = [...this.cfg.followUpMs];
    const refresh = (delay) => {
      this._timer = setT(async () => {
        if (!this._running) return;
        if (this.frozen()) { this.stats.frozenSkips++; refresh(this.cfg.frozenRetryMs); return; }
        const fu = plan.length > 0;
        await this.burst(fu ? this.cfg.bootSamples : this.cfg.refreshSamples, fu ? "follow-up" : "refresh");
        if (fu) plan.shift();
        refresh(plan.length ? plan[0] : this.cfg.refreshMs);
      }, delay);
    };
    this.burst(this.cfg.bootSamples, "boot").finally(() => refresh(plan.length ? plan[0] : this.cfg.refreshMs));
  }
  stop() {
    this._running = false;
    try { (this.d.clearTimer ?? clearTimeout)(this._timer); } catch { /* gone */ }
    try { (this.d.clearTick ?? clearInterval)(this._tick); } catch { /* gone */ }
  }

  /** Debug state (getState().clock, the rig's log). */
  state() {
    const p = this.perf(), b = this.best;
    let foundryDeltaMs = null;
    try { foundryDeltaMs = +(this.now() - this.foundry()).toFixed(2); } catch { /* none */ }
    return {
      ...this.summary(), locked: this.locked, frozen: this.frozen() || false,
      quality: b ? { errBoundMs: +(b.rtt / 2 + Math.max(0, p - b.at) / 1000 * this.cfg.agePenaltyMsPerS).toFixed(2), bestAgeS: +((p - b.at) / 1000).toFixed(1),
        rtts: this.samples.slice(-8).map(s => +s.rtt.toFixed(1)) } : null,
      foundryDeltaMs, stale: this.locked && this.stats.lastOkAt != null && p - this.stats.lastOkAt > 3 * this.cfg.refreshMs,
      stats: { ...this.stats, maxStepMs: +this.stats.maxStepMs.toFixed(3) }, log: this.log.slice(-10),
    };
  }
}
