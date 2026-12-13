/*
 * Adaptive BGM engine (Web Audio). No Foundry, no DOM, no network.
 * Port of tools/nidhogg-music/preview/engine.js (+ the crystal / transitions page techniques of listen/crystal.js).
 *
 * The caller injects { context, destination, loadBuffer(url) }. In the game: context = game.audio.music (device
 * sample rate, 44.1 or 48 kHz), destination = its gainNode (so the music slider, the ducks and the pause screen apply).
 *
 * Units: EVERYTHING is seconds.
 *   pos   = seconds into a "bank" timeline (bank 'main' = the track itself: pos = sample / 48000 of the master);
 *   t     = AudioContext seconds (context.currentTime clock).
 * Frames of the decoded buffer appear only when a crossfade loop is baked (buffer.sampleRate).
 *
 * Banks: 'main' = the stems as decoded. A score loop with xfS (crossfade loop, e.g. the Crystal Round's percussion
 * and bass loop) is BAKED at setScore() into one period that already holds its equal-power seam crossfade, and is
 * then played as a plain native loop: no wrap timers at all.
 *
 * Timing model (hidden windows clamp setTimeout to >= 1 s):
 *   - every musical event is put on the audio clock when it is requested: voice starts (start(when, offset)), native
 *     loops (loopStart/loopEnd), stops (stop(when)), fades (setValueCurveAtTime), mode ramps (AudioParam automation),
 *     score transitions (all steps scheduled at once), the crystal entry -> baked loop splice, the choir handover;
 *   - what stays timer-driven (all tolerant to >= 1 s lateness): 'reached' notifications of events, the deferral of a
 *     natural re-point pressed within guardS of a loop seam (fires after the seam; correct while late < loop length),
 *     and clean-up of finished sessions (their audio is already scheduled to end). See Clock.at(): it re-arms itself
 *     from an audio-clock check, so a suspended context (pause screen) never fires a decision early.
 */

const EPS = 1e-7;
export function dbToLin(db) { return db === -Infinity || db <= -120 ? 0 : Math.pow(10, db / 20); }
const dbFloor = (lin) => lin <= 0 ? -80 : Math.max(-80, 20 * Math.log10(lin));
const OPEN_HZ = 20000;
const VHP_OFF_HZ = 10;   // a bypassed vocals highpass (modes without vocalsHpHz)

/**
 * Fade gain at normalised x in [0,1]. kind: 'power' (equal power) | 'linear'.
 */
export function fadeGain(kind, x, dir) {
  const y = dir === 'in' ? x : 1 - x;
  return kind === 'linear' ? y : Math.sin(y * Math.PI / 2);
}
export function fadeCurve(kind, n, dir) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = fadeGain(kind, n === 1 ? 1 : i / (n - 1), dir);
  return c;
}
/** Generated stereo impulse: decaying, progressively darker noise (deterministic). Same as the preview. */
export function makeReverbImpulse(ctx, seconds = 2.5) {
  const sr = ctx.sampleRate, n = Math.round(seconds * sr), buf = ctx.createBuffer(2, n, sr), pre = Math.round(0.015 * sr);
  for (let ch = 0; ch < 2; ch++) {
    let seed = 0x9e3779b9 ^ (ch * 0x85ebca6b), lp = 0;
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 * 2 - 1; };
    const d = buf.getChannelData(ch);
    for (let i = pre; i < n; i++) {
      const x = (i - pre) / sr, a = 0.35 + 0.6 * Math.min(1, x / seconds);
      lp = a * lp + (1 - a) * rnd();
      d[i] = lp * Math.exp(-x * 6.9 / seconds);
    }
  }
  return buf;
}

/** Live clock: setTimeout, re-armed until the AUDIO clock has really reached t (suspended context, hidden-tab clamps). */
export class LiveClock {
  constructor(ctx) { this.ctx = ctx; }
  now() { return this.ctx.currentTime; }
  at(t, fn) {
    const h = { dead: false, id: 0, cancel() { this.dead = true; clearTimeout(this.id); } };
    const arm = () => {
      const ms = Math.max(0, (t - this.ctx.currentTime) * 1000);
      h.id = setTimeout(() => { if (h.dead) return; if (this.ctx.currentTime < t - 0.004) arm(); else fn(); }, Math.max(ms, 4));
    };
    arm();
    return h;
  }
}
/** Offline clock (tests): OfflineAudioContext.suspend/resume on render-quantum boundaries. */
export class OfflineClock {
  constructor(ctx) { this.ctx = ctx; this.sr = ctx.sampleRate; this.q = new Map(); }
  now() { return this.ctx.currentTime; }
  at(t, fn) {
    const Q = 128, cur = Math.round(this.ctx.currentTime * this.sr);
    let qf = Math.ceil(t * this.sr / Q) * Q; if (qf <= cur) qf = cur + Q;
    let list = this.q.get(qf);
    if (!list) {
      list = []; this.q.set(qf, list);
      if (qf < this.ctx.length) this.ctx.suspend(qf / this.sr).then(() => {
        const l = this.q.get(qf) || []; this.q.delete(qf);
        for (const f of l) { try { f(); } catch (e) { console.error(e); } }
        this.ctx.resume();
      }).catch(() => {});
    }
    const h = { dead: false, cancel() { this.dead = true; } };
    list.push(() => { if (!h.dead) fn(); });
    return h;
  }
}

export class MusicEngine {
  constructor({ context, destination, loadBuffer = null, clock = null, log = () => {}, leadS = 0.12, guardS = 0.06 }) {
    this.ctx = context; this.destination = destination; this.loadBuffer = loadBuffer; this.log = log;
    this.sr = context.sampleRate;
    this.clock = clock || new LiveClock(context);
    this.leadS = leadS;      // look-ahead for work scheduled synchronously from a call
    this.guardS = guardS;    // never re-point loop params this close to a wrap
    this.score = null; this.layers = []; this.banks = {}; this.modes = {}; this.extras = null;   // extras: { id: AudioBuffer } (manifest role 'extra', show one-shots)
    this.session = null; this.dying = new Set(); this.paused = null;
    this.history = []; this.listeners = new Set(); this._vid = 0;
    this.modeName = null; this.fxTarget = null; this.fxBypass = false; this.lastRefusal = null;
  }

  // ---------- events ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(ev) { for (const fn of this.listeners) { try { fn(ev); } catch (e) { console.error(e); } } }
  _emitAt(t, ev) {
    const now = this.clock.now();
    this._emit({ ...ev, phase: 'scheduled', ctxTime: t, inS: t - now });
    if (this.listeners.size && this.session && t > now) this._timer(t, () => this._emit({ ...ev, phase: 'reached', ctxTime: t, inS: 0 }));
  }

  // ---------- score / buffers ----------
  /** Load every stem with the injected loadBuffer(url) (AudioBuffer, or {ok, buffer, error}). Returns {ok, failed[]}. */
  async prepare(score, { baseUrl = '', onProgress = null } = {}) {
    if (!this.loadBuffer) throw new Error('MusicEngine.prepare: no loadBuffer injected');
    const bufs = [], failed = [];
    for (let i = 0; i < score.stems.length; i++) {
      const st = score.stems[i];
      let r; try { r = await this.loadBuffer(baseUrl + st.file); } catch (e) { r = { ok: false, reason: 'error', error: String(e) }; }
      const buf = r && (r.buffer || (r.getChannelData ? r : null));
      if (!buf) failed.push({ stem: st.name, file: st.file, ...(r || {}) }); else bufs.push(buf);
      if (onProgress) onProgress({ done: i + 1, total: score.stems.length, stem: st.name, ok: !!buf });
    }
    if (failed.length) return { ok: false, failed };
    this.setScore(score, bufs);
    return { ok: true, failed: [] };
  }
  /** buffers: AudioBuffers in score.stems order, decoded at any rate (positions stay in seconds). */
  setScore(score, buffers) {
    if (this.session) this._hardStop(this.session);
    this.score = score;
    this.layers = score.stems.map((s, i) => ({ name: s.name, buffer: buffers[i] }));
    this.modes = JSON.parse(JSON.stringify(score.modes || {}));
    let e = score.durationS || Infinity; for (const L of this.layers) e = Math.min(e, L.buffer.duration);
    this.endS = e;
    this.banks = { main: { id: 'main', buffers: this.layers.map(L => L.buffer), endS: e } };
    for (const [name, L] of Object.entries(score.loops || {})) if (L.xfS) this.banks[name] = this._bake(name, L);
    if (this.modeName && this.modes[this.modeName]) this.fxTarget = this._modeVals(this.modes[this.modeName]);
  }
  /** One period of a crossfade loop, seam crossfade baked in: P[u] = in(u)*x[s0+u] + out(u)*x[s0+L+u] for u < xf, x[s0+u] after.
   *  s0 = start - lead. Played natively over [0, lenS) it equals the preview's voice-per-wrap loop (runChoir). */
  _bake(name, L) {
    const sr = this.sr, Lf = Math.round((L.end - L.start) * sr), xf = Math.round(L.xfS * sr);
    const s0 = Math.round((L.start - L.leadS) * sr), s1 = s0 + Lf, curve = L.curve || 'power';   // s1 = s0 + period: the wrap is sample-continuous
    const buffers = this.layers.map(Ly => {
      const src = Ly.buffer, out = this.ctx.createBuffer(src.numberOfChannels, Lf, sr);
      for (let c = 0; c < src.numberOfChannels; c++) {
        const x = src.getChannelData(c), d = out.getChannelData(c);
        d.set(x.subarray(s0, s0 + Lf));
        for (let i = 0; i < xf && i < Lf; i++) { const u = i / xf; d[i] = fadeGain(curve, u, 'in') * x[s0 + i] + fadeGain(curve, u, 'out') * (x[s1 + i] || 0); }
      }
      return out;
    });
    return { id: name, buffers, lenS: Lf / sr, endS: Lf / sr, loop: L, xfS: xf / sr, leadS: L.leadS, musicLen: L.end - L.start };
  }
  bank(id = 'main') { return this.banks[id]; }
  /** Music position (seconds of the track) of a bank position. */
  toMusic(bankId, pos) {
    const B = this.banks[bankId]; if (!B || bankId === 'main') return pos;
    const m = ((pos - B.leadS) % B.musicLen + B.musicLen) % B.musicLen;
    return B.loop.start + m;
  }
  /** Bank position that plays music position m of a crossfade loop. */
  fromMusic(bankId, m) {
    const B = this.banks[bankId]; if (!B || bankId === 'main') return m;
    return ((m - B.loop.start + B.leadS) % B.lenS + B.lenS) % B.lenS;
  }
  loopPts(region, bankId = 'main') {
    if (bankId !== 'main') return { start: 0, end: this.banks[bankId].lenS };
    if (!region) return null;
    if (typeof region === 'object') return region;
    const L = this.score.loops[region];
    return L && !L.xfS ? L : null;
  }
  regionName(r) { return typeof r === 'string' || !r ? r : 'custom'; }
  jumpSet(js) { return Array.isArray(js) ? js : ((this.score.jumpSets || {})[js] || []); }
  /** Region to loop when starting at a track position without one: the loop at or after it (A, then B), none in the ending. */
  regionFor(pos) {
    const L = this.score.loops;
    if (L.A && pos < L.A.end) return 'A';
    if (L.B && pos < L.B.end) return 'B';
    return null;
  }

  // ---------- session ----------
  _newSession(kind) {
    if (this.session) this.stop({ fade: 0.02 });
    const bus = new GainNode(this.ctx, { gain: 1 }); bus.connect(this.destination);
    const T = this.fxTarget || this._modeVals(this.modes.dragon || { stemDb: [] });
    const layerGains = this.layers.map((L, i) => { const g = new GainNode(this.ctx, { gain: T.gl[i] ?? 1 }); return g; });
    const s = { kind, bus, layerGains, voices: [], events: [], timers: new Set(), lockUntil: 0, fx: null, handover: null };
    this.session = s;
    this._buildFx(s, T);
    return s;
  }
  /** layerGains -> [peak on one stem] -> fx.in -> lowpass -> dry + wet(reverb) -> fx.out (busDb) -> bus -> destination. */
  _buildFx(s, init) {
    const ctx = this.ctx, fx = {}, P = this.score.peak, V = this.score.vocalsFx;
    fx.out = new GainNode(ctx, { gain: init.busLin }); fx.out.connect(s.bus);
    fx.in = new GainNode(ctx, { gain: 1 });
    if (this.fxBypass) fx.in.connect(fx.out);
    else {
      fx.lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: init.lp, Q: 0.7 });
      fx.dry = new GainNode(ctx, { gain: 1 }); fx.wet = new GainNode(ctx, { gain: init.wet });
      fx.conv = new ConvolverNode(ctx, { buffer: this._impulse || (this._impulse = makeReverbImpulse(ctx, 2.5)) });
      fx.in.connect(fx.lp); fx.lp.connect(fx.dry); fx.dry.connect(fx.out);
      fx.lp.connect(fx.wet); fx.wet.connect(fx.conv); fx.conv.connect(fx.out);
      // (oath-v7) keep the filter awake: Chromium skips a BiquadFilterNode whose input is silent, and a lowpass automated while
      // nothing plays keeps its OLD coefficients (frequency.value reads the new one). Measured: the Oath's reset to an open
      // filter at 14.5 s fell in the silence after its stopVoices, so the choir landing at 15.4 s played through the 180 Hz
      // muddy filter (-19 dB, dull), offline and in game. A constant 1e-9 (-180 dBFS, inaudible DC) keeps the input non-silent.
      if (typeof ConstantSourceNode === 'function') {
        try { fx.awake = new ConstantSourceNode(ctx, { offset: 1e-9 }); fx.awake.connect(fx.in); fx.awake.start(); } catch (e) { fx.awake = null; }
      }
    }
    s.layerGains.forEach((g, i) => {
      if (V && i === V.stem && !this.fxBypass) {
        // optional per-mode vocals filters (modes' vocalsHpHz / vocalsPeakDb): a bypassed highpass sits at VHP_OFF_HZ, a flat peak at 0 dB
        // (no rewiring, so ramps never click). Absent in the score = this branch is not built = the old graph.
        fx.vhp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: init.vhp, Q: V.hpQDb ?? -3.0103 });   // highpass Q is in dB: -3.01 = Butterworth
        fx.vpk = new BiquadFilterNode(ctx, { type: 'peaking', frequency: V.peakHz, Q: V.peakQ, gain: init.vpk });
        g.connect(fx.vhp); fx.vhp.connect(fx.vpk); fx.vpk.connect(fx.in);
      } else if (P && i === P.stem && !this.fxBypass) {
        fx.peak = new BiquadFilterNode(ctx, { type: 'peaking', frequency: P.hz, Q: P.q, gain: init.pk });
        g.connect(fx.peak); fx.peak.connect(fx.in);
      } else g.connect(fx.in);
    });
    fx.plans = [{ t0: -Infinity, t1: -Infinity, from: init, to: init, N: 1 }];
    s.fx = fx;
  }

  // ---------- modes ----------
  _modeVals(m) {
    const gl = this.layers.map((L, i) => dbToLin(m.stemDb && m.stemDb[i] != null ? m.stemDb[i] : 0));
    return { gl, busLin: dbToLin(m.busDb ?? 0), lp: m.lowpassHz || OPEN_HZ, wet: Math.max(0, Math.min(1, m.reverbWet || 0)), pk: m.otherPeakDb || 0,
      vhp: m.vocalsHpHz > 0 ? m.vocalsHpHz : VHP_OFF_HZ, vpk: m.vocalsPeakDb || 0 };
  }
  /**
   * A mode with `partial: true` changes only the fields it names (stemDb, busDb, lowpassHz, reverbWet, otherPeakDb);
   * the rest hold the values `cur` has (the mix at that time), e.g. a reverb throw on whatever turn mix is playing.
   * A full mode (no `partial`) is returned as is.
   */
  _partialVals(m, cur) {
    const v = this._modeVals(m);
    if (!m.partial || !cur) return v;
    return { gl: m.stemDb ? v.gl : cur.gl.slice(), busLin: m.busDb != null ? v.busLin : cur.busLin, lp: m.lowpassHz !== undefined ? v.lp : cur.lp,
      wet: m.reverbWet != null ? v.wet : cur.wet, pk: m.otherPeakDb != null ? v.pk : cur.pk,
      vhp: m.vocalsHpHz !== undefined ? v.vhp : cur.vhp, vpk: m.vocalsPeakDb != null ? v.vpk : cur.vpk };
  }
  /** Values the scheduled ramps have at time t (dB-stepped gains, exponential Hz, linear wet / peak dB). */
  _fxAt(t) {
    const plans = this.session.fx.plans; let P = plans[0];
    for (const p of plans) if (p.t0 <= t + EPS) P = p;
    const { t0, t1, from, to, N } = P;
    if (t >= t1) return to;
    const x = (t - t0) / (t1 - t0), i = Math.min(N - 1, Math.floor(x * N)), y = x * N - i;
    const pt = (a, b, k) => k >= N ? b : k <= 0 ? a : dbToLin(dbFloor(a) + (dbFloor(b) - dbFloor(a)) * k / N);
    const g = (a, b) => { const p = pt(a, b, i), q = pt(a, b, i + 1); return p + (q - p) * y; };
    return { gl: from.gl.map((a, k) => g(a, to.gl[k])), busLin: g(from.busLin, to.busLin), lp: from.lp * Math.pow(to.lp / from.lp, x), wet: from.wet + (to.wet - from.wet) * x, pk: from.pk + (to.pk - from.pk) * x,
      vhp: from.vhp * Math.pow(to.vhp / from.vhp, x), vpk: from.vpk + (to.vpk - from.vpk) * x };
  }
  _gridTimes(v, kind) {
    const S = this.score; let list = kind === 'beat' && S.beats && S.beats.length ? S.beats : (S.bars || []);
    if (v.bank === 'main') return list;
    const L = this.banks[v.bank].loop;
    return list.filter(x => x >= L.start && x < L.end).map(x => this.fromMusic(v.bank, x));
  }
  _nextGrid(v, t, kind, lead) {
    let best = null;
    for (const X of this._gridTimes(v, kind)) { const d = this.secsUntil(v, t, X, lead); if (d != null && (best == null || d < best.d)) best = { X, d }; }
    return best;
  }
  /**
   * Switch mix mode. mode = name in this.modes or {stemDb, lowpassHz, reverbWet, busDb, otherPeakDb, vocalsHpHz, vocalsPeakDb, partial} (see _partialVals).
   * opts: { rampS = 3, quantize = 'bar'|'beat'|'now', at (exact context time), source }.
   * A later call for an earlier time replaces ramps scheduled after it (latest command wins).
   * Choir handover (score transitions): once a handover is pending, a mode requested for a time after it is mapped
   * through its map (e.g. crystal-menu -> crystal-inst-menu) and a change inside its fade waits until the fade ends.
   */
  setMode(mode, { rampS = 3, quantize = 'bar', at = null, source = 'user' } = {}) {
    let name = typeof mode === 'string' ? mode : (mode && mode.name) || 'custom';
    const s = this.session;
    if (!s) {
      const m = typeof mode === 'string' ? this.modes[mode] : mode; if (!m) { this.log(`setMode: unknown mode ${mode}`); return null; }
      this.modeName = name; this.fxTarget = this._partialVals(m, this.fxTarget); return { name, at: null };
    }
    const now = this.clock.now();
    let T0 = now;
    if (at != null) T0 = Math.max(now, at);
    else if (quantize !== 'now') {
      const v = this._voiceAt(now) || this._voiceAt(now + this.leadS);
      const ref = v ? Math.max(now, v.startT) : now, nb = v && this._nextGrid(v, ref, quantize, this.leadS);
      T0 = nb ? ref + nb.d : now + this.leadS;
    }
    const H = s.handover;
    if (H && source !== 'handover' && typeof mode === 'string' && T0 >= H.at - EPS) {
      name = H.map[name] || name;
      if (T0 < H.end + 64 / this.sr) T0 = H.end + 64 / this.sr;   // a change AT the fade end would cancel its last ramp event
    }
    const m = typeof mode === 'string' ? this.modes[name] : mode;
    if (!m) { this.log(`setMode: unknown mode ${name}`); return null; }
    const r = this._applyMode(s, name, this._partialVals(m, this._fxAt(T0)), T0, rampS, source);
    if (H && source !== 'handover' && T0 < H.at - EPS) {   // re-schedule the handover from the new mix
      this._applyMode(s, H.map[name] || H.fallback, this._modeVals(this.modes[H.map[name] || H.fallback]), H.at, H.rampS, 'handover');
    }
    return r;
  }
  _applyMode(s, name, to, T0, rampS, source) {
    const fx = s.fx;
    fx.plans = fx.plans.filter((p, i) => i === 0 || p.t0 < T0 - EPS);
    const from = this._fxAt(T0);
    const R = Math.max(0.01, rampS), T1 = T0 + R, N = Math.max(1, Math.ceil(R * 24));
    // (oath-v7) cancel from half a sample AFTER T0: a ramp of the previous mode that ENDS at T0 (back-to-back mode steps, e.g. the
    // Oath's muddy-in 7.0 -> 10.4 then muddy-deep at 10.4) is an event AT T0, and cancelScheduledValues(T0) removed it, so the whole
    // previous ramp was skipped (held, then a jump at T0). Measured on a Chromium OfflineAudioContext replay of the Oath's calls.
    const C = T0 + 0.5 / this.sr;
    const stepped = (param, a, b) => {
      param.cancelScheduledValues(C); param.setValueAtTime(a, T0);
      if (a === b) return;
      for (let i = 1; i <= N; i++) param.linearRampToValueAtTime(i === N ? b : dbToLin(dbFloor(a) + (dbFloor(b) - dbFloor(a)) * i / N), T0 + i * R / N);
    };
    s.layerGains.forEach((g, i) => stepped(g.gain, from.gl[i], to.gl[i]));
    stepped(fx.out.gain, from.busLin, to.busLin);
    const lin = (param, a, b, exp) => {
      param.cancelScheduledValues(C); param.setValueAtTime(a, T0);
      if (a !== b) exp ? param.exponentialRampToValueAtTime(b, T1) : param.linearRampToValueAtTime(b, T1);
    };
    if (fx.lp) { lin(fx.lp.frequency, from.lp, to.lp, true); lin(fx.wet.gain, from.wet, to.wet, false); }
    if (fx.peak) lin(fx.peak.gain, from.pk, to.pk, false);
    if (fx.vhp) { lin(fx.vhp.frequency, from.vhp, to.vhp, true); lin(fx.vpk.gain, from.vpk, to.vpk, false); }
    fx.plans.push({ t0: T0, t1: T1, from, to, N, name });
    this.modeName = name; this.fxTarget = to;
    this.history.push({ t: 'mode', name, at: T0, rampS: R, source });
    this._emitAt(T0, { type: 'mode', name, source, rampS: R });
    return { name, at: T0, end: T1, rampS: R };
  }
  modeStatus(t = this.clock.now()) {
    const s = this.session, out = { name: this.modeName, state: 'idle' };
    if (!s) return out;
    const p = s.fx.plans[s.fx.plans.length - 1];
    if (t < p.t0) { out.state = 'pending'; out.startsInS = p.t0 - t; } else if (t < p.t1) { out.state = 'ramping'; out.progress = (t - p.t0) / (p.t1 - p.t0); }
    return out;
  }

  // ---------- voices ----------
  _timer(t, fn) {
    const s = this.session;
    const h = this.clock.at(t, () => { s.timers.delete(h); if (this.session === s) fn(); });
    s.timers.add(h);
    return h;
  }
  /** A voice: one source per stem, started at context time `at` from bank position `offset`. Late start = enters later, same alignment. */
  _makeVoice({ at, offset, region = null, bank = 'main', gain0 = 1, meta = null, notBefore = null }) {
    const s = this.session, B = this.banks[bank], pts = this.loopPts(region, bank);
    const now = this.clock.now(), late = Math.max(now + 0.005, notBefore ?? -Infinity) - at;   // notBefore: earliest audible time (aligned entries)
    if (late > 0) { at += late; offset += late; }
    if (pts && offset >= pts.end) offset = pts.start + ((offset - pts.end) % (pts.end - pts.start));
    const v = { id: ++this._vid, bank, startT: at, offset, region, stopT: null, sources: [], gains: [], meta,
      anchors: [{ t: at, pos: offset, wraps: 0, loop: !!pts, ls: pts ? pts.start : 0, le: pts ? pts.end : 0, region }] };
    B.buffers.forEach((buf, i) => {
      const src = new AudioBufferSourceNode(this.ctx, { buffer: buf });
      if (pts) { src.loop = true; src.loopStart = pts.start; src.loopEnd = pts.end; }
      const g = new GainNode(this.ctx, { gain: gain0 });
      src.connect(g); g.connect(s.layerGains[i]);
      src.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
      src.start(at, Math.max(0, offset));
      v.sources.push(src); v.gains.push(g);
    });
    s.voices.push(v);
    this.history.push({ t: 'voice', id: v.id, at, offset, bank, region: this.regionName(region), late: late > 0 ? late : 0 });
    return v;
  }
  _stopVoiceAt(v, t) {
    v.stopT = t;
    this.history.push({ t: 'stopAt', id: v.id, at: t });
    for (const src of v.sources) { try { src.stop(t); } catch (e) { /* stopped */ } }
  }
  _fade(v, t, dur, kind, dir, stems = null, custom = null) {
    const n = Math.max(2, Math.min(Math.round(dur * this.sr) + 1, 8192)), c = custom ? custom(n) : fadeCurve(kind, n, dir);
    v.gains.forEach((g, i) => { if (stems && !stems.includes(i)) return; try { g.gain.setValueCurveAtTime(c, Math.max(t, this.clock.now()), dur); } catch (e) { this.log('fade: ' + e.message); } });
  }
  /**
   * (oath-music-v8) Late show replay: drop a voice's scheduled gain automation from t on (stems = only those) and, with value != null,
   * hold that value from t; rampS > 0 then ramps linearly to 1 over rampS (a join fade-in). AudioParam times stay >= now.
   */
  _holdGains(v, t, value, stems = null, rampS = 0) {
    const at = Math.max(t, this.clock.now());
    v.gains.forEach((g, i) => {
      if (stems && !stems.includes(i)) return;
      try {
        g.gain.cancelScheduledValues(at);
        if (value != null) g.gain.setValueAtTime(value, at);
        if (rampS > 0) g.gain.linearRampToValueAtTime(1, at + rampS);
      } catch (e) { this.log('hold: ' + e.message); }
    });
  }
  _setLoop(v, t, region) {
    const st = this._posAt(v, t), pts = this.loopPts(region, v.bank);
    let pos = st ? st.pos : v.offset;
    if (pts && pos >= pts.end) pos = pts.start;   // Chrome wraps at once when the playhead is past a new loopEnd
    v.anchors.push({ t, pos, wraps: 0, loop: !!pts, ls: pts ? pts.start : 0, le: pts ? pts.end : 0, region });
    v.region = region;
    for (const src of v.sources) {
      if (!pts) { src.loop = false; continue; }
      if (pts.start >= src.loopEnd) { src.loopEnd = pts.end; src.loopStart = pts.start; } else { src.loopStart = pts.start; src.loopEnd = pts.end; }
      src.loop = true;
    }
    this.history.push({ t: 'setLoop', id: v.id, at: t, pos, region: this.regionName(region) });
  }

  // ---------- playhead math (pure arithmetic on the audio clock) ----------
  _posAt(v, t) {
    if (t < v.startT - EPS) return null;
    if (v.stopT != null && t >= v.stopT - EPS) return null;
    let a = v.anchors[0];
    for (const x of v.anchors) { if (x.t <= t + EPS) a = x; else break; }
    let p = a.pos + (t - a.t), wraps = a.wraps;
    if (a.loop && a.pos < a.le - EPS && p >= a.le - EPS) {
      const len = a.le - a.ls, over = Math.max(0, p - a.le), k = Math.floor(over / len + EPS);
      wraps += k + 1; p = a.ls + (over - k * len);
    }
    const end = this.banks[v.bank].endS;
    if (!a.loop && p >= end - EPS) return { pos: end, wraps, ended: true, a };
    return { pos: p, wraps, ended: false, a };
  }
  _voiceAt(t) {
    const s = this.session; if (!s) return null;
    let best = null;
    for (const v of s.voices) { const st = this._posAt(v, t); if (st && !st.ended) best = v; }
    return best;
  }
  /** Seconds from t until voice v plays bank position X, at least `lead` away (null if unreachable). */
  secsUntil(v, t, X, lead) {
    const st = this._posAt(v, t); if (!st || st.ended) return null;
    const p = st.pos, a = st.a, end = this.banks[v.bank].endS;
    if (X >= p + lead - EPS && (!a.loop || X < a.le) && X < end) return X - p;
    if (a.loop && X >= a.ls && X < a.le && a.le - p + X - a.ls >= lead - EPS) return (a.le - p) + (X - a.ls);
    return null;
  }
  nextBar(v, t, lead) { return this._nextGrid(v, t, 'bar', lead); }
  barLenAt(X) {
    const b = this.score.bars || [], i = b.indexOf(X);
    if (i >= 0 && i + 1 < b.length) return b[i + 1] - b[i];
    return b.length > 1 ? (b[b.length - 1] - b[0]) / (b.length - 1) : 4 * 60 / 139.7;
  }
  sectionOf(music) {
    for (const [n, a, c] of this.score.ranges || []) if (music >= a && music < c) return n;
    return null;
  }

  // ---------- position / status ----------
  /** {state, bank, pos, music, section, region, loopCount} at context time t. */
  position(t = this.clock.now()) {
    const s = this.session;
    if (!s) return this.paused ? { state: 'paused', music: this.paused.music, section: this.sectionOf(this.paused.music) } : { state: 'stopped' };
    const v = this._voiceAt(t);
    if (!v) return { state: s.voices.some(x => t < x.startT) ? 'starting' : 'silent' };
    const st = this._posAt(v, t), music = this.toMusic(v.bank, st.pos);
    return { state: 'playing', bank: v.bank, pos: st.pos, music, section: this.sectionOf(music), region: v.bank === 'main' ? this.regionName(v.region) : v.bank, loopCount: st.wraps, voice: v.id };
  }
  /** Track position in seconds (what a PlaylistSound would call currentTime). */
  get currentTime() { const p = this.position(); return p.music ?? null; }
  get playing() { return !!this.session && !this.session.stopping; }

  // ---------- schedule query (animation sync) ----------
  /**
   * Upcoming hits of the CURRENT schedule (all voices incl. scheduled ones), sorted by time.
   * names: null = score landmarks + 'loopWrap' + 'trackEnd' + 'transition' ('bar'/'beat' only when asked for).
   * Each hit: { name, ctxTime, inS, pos (bank), music, loop, voice }.
   */
  upcomingHits({ from = null, horizonS = 30, names = null, bars = false, max = 200 } = {}) {
    const s = this.session; if (!s || !this.score) return [];
    const now = this.clock.now(), f0 = from == null ? now : from, f1 = f0 + horizonS;
    const want = (n) => !names || names.includes(n);
    const mainMarks = (this.score.landmarks || []).filter(([n]) => want(n));
    if (bars || want('bar') && names) for (const b of this.score.bars || []) mainMarks.push(['bar', b]);
    if (names && names.includes('beat')) for (const b of this.score.beats || []) mainMarks.push(['beat', b]);
    const hits = [];
    for (const v of s.voices) {
      const lo = Math.max(f0, v.handin ?? v.startT), hi = Math.min(f1, v.handoff ?? (v.stopT ?? Infinity));
      if (hi <= lo) continue;
      const st = this._posAt(v, lo); if (!st || st.ended) continue;
      const B = this.banks[v.bank], baked = v.bank !== 'main';
      let marks = mainMarks;
      if (baked) {
        marks = mainMarks.filter(([n, X]) => X >= B.loop.start && X < B.loop.end).map(([n, X]) => [n, this.fromMusic(v.bank, X)]);
        if (want('loopWrap')) marks.push(['loopWrap', B.leadS]);   // the musical seam is the centre of the baked crossfade
      }
      const a = st.a, loop = baked ? v.bank : this.regionName(v.region);
      let t = lo, p = st.pos, n = 0;
      while (t < hi && n++ < 4000) {
        const looping = a.loop && p < a.le, segEnd = looping ? a.le : B.endS, tEnd = t + (segEnd - p);
        for (const [name, X] of marks) {
          if (X < p - EPS || X >= segEnd || (t === lo && Math.abs(X - p) < EPS)) continue;
          const ht = t + (X - p);
          if (ht < hi) hits.push({ name, ctxTime: ht, pos: X, music: this.toMusic(v.bank, X), loop, voice: v.id });
        }
        if (looping) {
          if (!baked && tEnd < hi && want('loopWrap')) hits.push({ name: 'loopWrap', ctxTime: tEnd, pos: a.ls, music: a.ls, from: a.le, loop, voice: v.id });
          t = tEnd; p = a.ls;
        } else {
          if (tEnd < hi && want('trackEnd')) hits.push({ name: 'trackEnd', ctxTime: tEnd, pos: segEnd, music: segEnd, loop, voice: v.id });
          break;
        }
      }
    }
    if (want('transition')) for (const e of s.events) if ((e.kind === 'switch' || e.kind === 'show') && e.t >= f0 && e.t < f1) hits.push({ name: 'transition', label: e.label, kind: e.kind, ctxTime: e.t });
    hits.sort((x, y) => x.ctxTime - y.ctxTime);
    return hits.slice(0, max).map(h => ({ ...h, inS: h.ctxTime - now }));
  }
  nextHit(names = null, opts = {}) {
    const n = typeof names === 'string' ? [names] : names;
    return this.upcomingHits({ horizonS: 400, ...opts, names: n, max: 1 })[0] || null;
  }

  // ---------- transport ----------
  /**
   * Start playing. section = name in score.sections, or explicit { offset (track s), region, bank }.
   * opts: { at (context time, default now + leadS), fadeInS, mode }. A playing session is replaced; one that is
   * fading out (stop/pause) finishes its own fade. Returns { startT, voice }.
   */
  start({ section = null, offset = null, region, bank = 'main', at = null, fadeInS = 0, mode = null } = {}) {
    const sec = section ? this.score.sections[section] : null;
    if (section && !sec) throw new Error('unknown section ' + section);
    if (mode) this.setMode(mode, { quantize: 'now', rampS: 0 });
    const s = this._newSession(section || 'custom');
    this.paused = null;
    const now = this.clock.now(), t = Math.max(now + this.leadS, at ?? 0);
    const spec = sec ? { ...sec, fadeInS: fadeInS || sec.fadeInS || 0 } : { offset: offset ?? 0, region: region === undefined ? (bank === 'main' ? this.regionFor(offset ?? 0) : null) : region, bank, fadeInS };
    const v = this._entry(spec, t);
    this.history.push({ t: 'start', at: t, section, offset: spec.offset, region: this.regionName(spec.region) });
    this.log(`start ${section || '@' + (spec.offset ?? 0).toFixed(3)}`);
    return { startT: t, voice: v.id };
  }
  /** Entry voice from spec at context time t: { offset, region, bank, fadeInS, curve, stemFades, then, handover }.
   *  then = crossfade-loop bank name: the voice splices into that baked loop where its crossfade begins (loop.end - lead). */
  _entry(sp, t, notBefore = null) {
    const s = this.session, bank = sp.bank || 'main';
    const gain0 = sp.fadeInS || sp.stemFades ? 0 : 1;
    // Entered so late (aligned join) that the timeline is already past the splice into its baked loop: start in the loop.
    const enter = Math.max(this.clock.now() + 0.005, notBefore ?? -Infinity);
    const TB = sp.then && bank === 'main' ? this.banks[sp.then] : null, spliceT = TB ? TB.loop.end - TB.leadS : null;
    let v, inLoop = false;
    if (TB && sp.offset + Math.max(0, enter - t) >= spliceT) {
      v = this._makeVoice({ at: t + (spliceT - sp.offset), offset: 0, region: 'loop', bank: sp.then, gain0, meta: sp, notBefore });
      v.handin = v.startT; inLoop = true;
    } else v = this._makeVoice({ at: t, offset: sp.offset, region: sp.then ? null : sp.region, bank, gain0, meta: sp, notBefore });
    const t0 = v.startT;   // a late start enters the same schedule later (offset moved with it)
    if (sp.stemFades && !inLoop) for (const f of sp.stemFades) {
      const ft = f.atMusic != null ? t0 + (f.atMusic - v.offset) : t0;
      // fromDb: a rise linear in dB from fromDb to 0 dB over durS, under an inS sine fade-in (listen/crystal.js BEDB 'other' lead-in)
      const custom = f.fromDb != null ? (n) => { const c = new Float32Array(n); for (let k = 0; k < n; k++) { const x = k / (n - 1), tt = x * f.durS; c[k] = dbToLin(f.fromDb * (1 - x)) * (f.inS ? Math.sin(Math.PI / 2 * Math.min(1, tt / f.inS)) : 1); } return c; } : null;
      if (ft + f.durS <= this.clock.now()) { v.gains.forEach((g, i) => { if (!f.stems || f.stems.includes(i)) g.gain.setValueAtTime(1, this.clock.now()); }); continue; }   // entered after this fade: full
      this._fade(v, Math.max(t0, ft), f.durS, f.curve || 'power', 'in', f.stems, custom);
    } else if (sp.fadeInS) this._fade(v, t0, sp.fadeInS, sp.curve || 'power', 'in');
    if (sp.then && !inLoop) {
      const B = this.banks[sp.then], spliceAt = B.loop.end - B.leadS;   // track position where the first crossfade starts
      if (v.offset < spliceAt) {
        const x0 = t0 + (spliceAt - v.offset);
        const nv = this._makeVoice({ at: x0, offset: 0, region: 'loop', bank: sp.then });
        v.handoff = x0; nv.handin = x0;
        this._stopVoiceAt(v, x0);
        s.events.push({ label: `${sp.then} loop`, t: x0, kind: 'splice' });
      }
    }
    if (sp.handover) {
      const H = sp.handover, at = inLoop ? -Infinity : t0 + (H.atMusic - v.offset) - H.rampS / 2;
      if (at > this.clock.now() + 0.01) {
        s.handover = { at, end: at + H.rampS, rampS: H.rampS, map: H.map, fallback: H.fallback };
        this._applyMode(s, H.map[this.modeName] || H.fallback, this._modeVals(this.modes[H.map[this.modeName] || H.fallback]), at, H.rampS, 'handover');
      } else {
        // Entered after the handover (late / aligned start): later mode requests still map to the choir-out twins.
        s.handover = { at, end: at + H.rampS, rampS: H.rampS, map: H.map, fallback: H.fallback, past: true };
        if (this.modeName && H.map[this.modeName]) this.setMode(H.map[this.modeName], { quantize: 'now', rampS: 0.01, source: 'handover' });
      }
    }
    return v;
  }

  // ---------- aligned entries (BGM step 2a: replicated section state, late join) ----------
  /** A section spec: name in score.sections, or {offset, region, bank, then, handover} (a copy; stemFades dropped). */
  specOf(spec) {
    const sec = typeof spec === 'string' ? this.score.sections[spec] : spec;
    if (!sec) throw new Error('unknown section ' + spec);
    const out = { ...sec, offset: sec.offset ?? 0, bank: sec.bank || 'main' };
    if (out.region === undefined && out.bank === 'main' && !out.then) out.region = this.regionFor(out.offset);
    if (typeof spec === 'string') out.name = spec;
    return out;
  }
  /**
   * Where a section timeline is `elapsedS` seconds after its anchor (music = spec.offset at elapsed 0), with the same
   * rules the voices follow (native loop wrap, crystal splice into the baked loop, end of track). Pure arithmetic.
   * Returns { bank, pos, music, ended } or null for elapsed < 0 (not entered yet).
   */
  specPosAt(spec, elapsedS) {
    if (!(elapsedS >= 0)) return null;
    const sp = this.specOf(spec), p = sp.offset + elapsedS;
    if (sp.bank !== 'main') { const B = this.banks[sp.bank], pos = ((p % B.lenS) + B.lenS) % B.lenS; return { bank: sp.bank, pos, music: this.toMusic(sp.bank, pos), ended: false }; }
    if (sp.then) {
      const B = this.banks[sp.then], spliceT = B.loop.end - B.leadS;
      if (p >= spliceT) { const pos = (p - spliceT) % B.lenS; return { bank: sp.then, pos, music: this.toMusic(sp.then, pos), ended: false }; }
      return { bank: 'main', pos: p, music: p, ended: false };
    }
    const pts = this.loopPts(sp.region);
    if (pts && sp.offset < pts.end && p >= pts.end) { const pos = pts.start + ((p - pts.end) % (pts.end - pts.start)); return { bank: 'main', pos, music: pos, ended: false }; }
    if (p >= this.endS) return { bank: 'main', pos: this.endS, music: this.endS, ended: true };
    return { bank: 'main', pos: p, music: p, ended: false };
  }
  /**
   * Start a section whose timeline began (music = spec.offset) at context time anchorT, which may be in the PAST (late
   * join / reload) or the future (joined during a show's silence). The voice enters where that timeline is at the
   * entry time (loop-wrapped, crystal splice respected, choir handover mapped), with a short fade-in.
   * opts: { anchorT (default: entry time), at (earliest audible time, default now + leadS), fadeInS = 0.25, mode }.
   * Returns { startT, voice, bank, pos (bank position at startT), anchorT }.
   */
  startAt(spec, { anchorT = null, at = null, fadeInS = 0.25, mode = null } = {}) {
    const sp = { ...this.specOf(spec), stemFades: null, fadeInS };
    if (mode) this.setMode(mode, { quantize: 'now', rampS: 0 });
    this._newSession(sp.name || 'aligned');
    this.paused = null;
    const now = this.clock.now(), enter = Math.max(now + this.leadS, at ?? 0), A = anchorT ?? enter;
    const v = this._entry(sp, A, enter);
    this.history.push({ t: 'startAt', at: v.startT, anchorT: A, section: sp.name || null, offset: v.offset, bank: v.bank });
    this.log(`startAt ${sp.name || '@' + sp.offset.toFixed(3)} (anchor ${(A - now).toFixed(3)} s from now)`);
    return { startT: v.startT, voice: v.id, bank: v.bank, pos: v.offset, anchorT: A };
  }
  /**
   * Crossfade from whatever plays into a section timeline: old voices fade out over xfadeS from `at`, the new timeline
   * (music = spec.offset at anchorT, default anchorT = at) fades in over the same span. Used for section changes with
   * no musical transition of their own (switched on a bar line by the caller) and for re-aligning a drifted client.
   * Nothing playing: same as startAt. Returns { switchT, anchorT, voice, bank, xfadeS }.
   */
  crossTo(spec, { anchorT = null, at = null, xfadeS = 0.3, curve = 'power', label = 'cross' } = {}) {
    const s = this.session;
    if (!s || s.stopping) { const r = this.startAt(spec, { anchorT, at, fadeInS: xfadeS }); return { ...r, switchT: r.startT, xfadeS }; }
    const sp = { ...this.specOf(spec), stemFades: null, fadeInS: xfadeS, curve };
    const now = this.clock.now(), T = Math.max(now + this.leadS, at ?? 0), A = anchorT ?? T, xf = Math.max(0.005, xfadeS);
    const out = fadeCurve(curve, Math.max(2, Math.min(Math.round(xf * this.sr) + 1, 8192)), 'out');
    for (const v of s.voices) {
      if (v.stopT != null && v.stopT <= T) continue;
      for (const g of v.gains) {   // hold whatever automation runs at T (a fade-in still running would make a curve throw)
        try { if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(T); else g.gain.cancelScheduledValues(T); g.gain.setValueCurveAtTime(out, T, xf); }
        catch (e) { this.log('crossTo fade: ' + e.message); }
      }
      this._stopVoiceAt(v, T + xf);
    }
    s.handover = null;
    const nv = this._entry(sp, A, T);
    s.lockUntil = T + xf;
    s.events.push({ label, t: T, kind: 'switch' });
    this.history.push({ t: 'crossTo', label, at: T, anchorT: A, xf, offset: nv.offset, bank: nv.bank, to: nv.id });
    this._emitAt(T, { type: 'transition', target: sp.name || 'custom', route: 'cross' });
    return { switchT: T, anchorT: A, voice: nv.id, bank: nv.bank, xfadeS: xf };
  }
  /** Low-level splice: switch from old voice to a new one at t (exact), optional centred / one-sided crossfade. */
  _switch(old, { at, toOffset, region, bank = 'main', xf = 0, centered = false, curve = 'power', label = 'switch' }) {
    const half = centered ? xf / 2 : 0, ns = at - half;
    const nv = this._makeVoice({ at: ns, offset: toOffset - half, region, bank, gain0: xf > 0 ? 0 : 1 });
    old.handoff = at; nv.handin = at;
    if (xf > 0) { this._fade(nv, ns, xf, curve, 'in'); this._fade(old, ns, xf, curve, 'out'); this._stopVoiceAt(old, ns + xf); }
    else this._stopVoiceAt(old, at);
    this.session.lockUntil = ns + xf;
    this.session.events.push({ label, t: at, kind: 'switch' });
    this.history.push({ t: 'switch', label, at, fadeStart: ns, xf, toOffset, bank, from: old.id, to: nv.id, region: this.regionName(region) });
    return nv;
  }
  _busy(now) { const s = this.session; if (!s || s.stopping) return 'not playing'; if (now < s.lockUntil) return 'transition in progress'; return null; }
  _refuse(why, extra = {}) { this.lastRefusal = why; this.log(why); this._emit({ type: 'refused', why, ...extra }); return null; }

  /**
   * Transition to a loop ('A' | 'B' | {start,end}) of the main bank. Same routes as the preview:
   *   natural (re-point the live loop when the target is ahead), jump (next enabled jump point, centred xfade),
   *   bar (next bar line, one-bar crossfade, or xfadeMs with barXfade:false), cut (next bar, hard).
   * opts: { route, jumpSet, xfadeMs, maxWaitS, fallback, entry, fromRange, curve }.
   * From a crossfade-loop bank only bar/cut exist (natural/jump fall back to bar).
   */
  transition(target, opts = {}) {
    const now0 = this.clock.now();
    const busy = this._busy(now0); if (busy) return this._refuse(`transition -> ${this.regionName(target)} ignored: ${busy}`, { target, busy: true });
    if (!this.loopPts(target)) return this._refuse(`transition: unknown loop ${target}`, { target });
    const v = this._voiceAt(now0) || this._voiceAt(now0 + this.leadS);
    if (!v) return this._refuse('transition ignored: nothing playing', { target });
    const now = Math.max(now0, v.startT);
    this.lastRefusal = null;
    let route = opts.route || 'natural';
    if (v.bank !== 'main' && route !== 'cut') route = 'bar';
    const res = this._route(v, now, target, route, opts, 0);
    if (res) {
      res.target = this.regionName(target);
      this.history.push({ t: 'transition', target: res.target, route: res.route, switchT: res.switchT, enterT: res.enterT, fallbackFrom: res.fallbackFrom || null });
      this._emitAt(res.switchT, { type: 'transition', target: res.target, route: res.route, enterT: res.enterT });
    }
    return res;
  }
  _route(v, now, target, route, o, depth) {
    const T = this.loopPts(target), st = this._posAt(v, now), lead = this.leadS, curve = o.curve || 'power';
    const fb = (why) => {
      if (depth === 0 && o.fallback && o.fallback !== route) {
        const r = this._route(v, now, target, o.fallback, o, 1); if (r) r.fallbackFrom = route; return r;
      }
      return this._refuse(`transition -> ${this.regionName(target)} (${route}) refused: ${why}`, { target });
    };
    if (v.bank === 'main' && route !== 'natural' && st.a.loop && st.pos < st.a.ls && st.pos >= T.start && st.pos < T.end) {
      const r = this._naturalTo(v, now, target); if (r) r.cancelled = true; return r;
    }
    if (route === 'natural') {
      if (!(st.pos < T.end)) return fb('target is behind the playhead');
      return this._naturalTo(v, now, target);
    }
    if (route === 'jump') {
      const set = this.jumpSet(o.jumpSet), xf = (o.xfadeMs ?? 20) / 1000, maxWait = o.maxWaitS ?? 20;
      let best = null;
      for (const j of set) {
        if (j.enabled === false || (j.enabled == null && j.flag)) continue;
        let d;
        if (j.natural || j.from === j.to) {
          if (!st.a.loop || !(st.pos < T.end) || st.pos >= st.a.le) continue;
          d = st.a.le - st.pos; if (d < lead) d = null;
        } else {
          if (j.to < 0 || j.to >= T.end || j.to >= this.endS) continue;
          if (o.fromRange && (j.from < o.fromRange.start || j.from >= o.fromRange.end)) continue;
          d = this.secsUntil(v, now, j.from, lead + xf / 2);
        }
        if (d != null && (best == null || d < best.d)) best = { j, d };
      }
      if (!best || best.d > maxWait) return fb(`no enabled jump point within ${maxWait}s`);
      if (best.j.natural || best.j.from === best.j.to) { const r = this._naturalTo(v, now, target); if (r) { r.jump = best.j; r.viaJumpSet = true; } return r; }
      const at = now + best.d;
      const nv = this._switch(v, { at, toOffset: best.j.to, region: target, xf, centered: true, curve, label: 'jump' });
      return { route: 'jump', switchT: at, enterT: best.j.to >= T.start ? at : at + (T.start - best.j.to), jump: best.j, voice: nv.id };
    }
    if (route === 'bar' || route === 'cut') return this._barSwitchTo(v, now, target, route, o);
    return this._refuse(`transition: unknown route ${route}`, { target });
  }
  _naturalTo(v, now, target) {
    const st = this._posAt(v, now), a = st.a, T = this.loopPts(target);
    if (a.loop && st.pos < a.le && a.le - st.pos < this.guardS) {
      const when = now + (a.le - st.pos) + this.guardS;
      this._timer(when, () => { if (v.stopT == null) this._naturalTo(v, this.clock.now(), target); });
      return { route: 'natural', deferred: true, switchT: when + (a.le - a.ls), enterT: null };
    }
    this._setLoop(v, now, target);
    const leaving = a.loop && st.pos < a.le && a.le <= T.start;
    const leaveAt = leaving ? now + (a.le - st.pos) : null;
    const enterAt = T.start > st.pos ? now + (T.start - st.pos) : now;
    if (leaving) this.session.events.push({ label: 'run-on', t: leaveAt, kind: 'natural' });
    if (enterAt > now) this.session.events.push({ label: `enter ${this.regionName(target)}`, t: enterAt, kind: 'natural' });
    return { route: 'natural', switchT: leaveAt != null ? leaveAt : enterAt, enterT: enterAt };
  }
  _barSwitchTo(v, now, target, mode, o = {}) {
    const T = this.loopPts(target), nb = this.nextBar(v, now, this.leadS);
    const at = nb ? now + nb.d : now + this.leadS, Xm = nb ? this.toMusic(v.bank, nb.X) : null;
    const xf = mode === 'cut' ? 0 : (o.barXfade === false ? (o.xfadeMs ?? 20) / 1000 : this.barLenAt(Xm ?? -1));
    const entry = o.entry != null ? o.entry : T.start;
    const nv = this._switch(v, { at, toOffset: entry, region: target, xf, curve: o.curve || 'power', label: mode === 'cut' ? 'cut' : 'bar xfade' });
    return { route: mode, switchT: at, enterT: entry >= T.start ? at : at + (T.start - entry), bar: Xm, xf, entry, voice: nv.id };
  }

  /**
   * Score transition (show-synced, all steps scheduled at once on the audio clock).
   * name in score.transitions; opts.at = context time of the show's t=0 (default now + leadS).
   * Steps (times in show seconds): busFade {at, durS}, stopVoices {at}, fadeVoices {at, durS, curve, stems} (the music playing
   * before the show fades on its own voice gains, the bus stays open), bus {at, value}, mode {at|atLand, name, rampS|endAt},
   * land {from, land, at, region, bank, fadeInS, stemFades, then, handover, fadeOutAt, fadeOutS, stopAt} = track position `land`
   * plays exactly at show time `at` (voice starts at at - (land - from)), route {target, route, ...} = transition(),
   * oneShot {extra, at, alignS, gainDb} = this.extras[extra] second alignS at show time `at` (see _oneShot),
   * end {at} = the music is over at show time `at` (voices stop, the session retires there, nothing more accepted).
   * spec.fromSilence = the show starts its own session (battle start); spec.kind 'ending' = ending() (victory).
   * stemFades entries: {stems, atMusic, durS, curve} or {stems, atMusic, durS, fromDb, inS} (rise linear in dB to 0 dB).
   */
  runTransition(name, { at = null, allowPast = false } = {}) {
    const spec = this.score.transitions[name];
    if (!spec) return this._refuse(`unknown transition ${name}`);
    if (spec.kind === 'route') return this.transition(spec.target, spec);
    if (spec.kind === 'victory') return this.victory(spec);
    if (spec.kind === 'defeat') return this.defeat(spec);
    if (spec.kind === 'ending') return this.ending(spec);
    // fromSilence (a battle start): the show makes its own fresh session (a playing one gets start()'s 20 ms fade).
    if (spec.fromSilence) { this._newSession(name); this.paused = null; }
    // allowPast (a client that hears of a show late): keep the show's own t=0 even if it has passed; past steps clamp
    // to now and the landing enters late at its place on the timeline. With nothing playing, a silent session is made.
    if (!this.session && allowPast && at != null) this._newSession(name);
    const s = this.session; if (!s) return this._refuse(`transition ${name}: nothing playing`);
    const now = this.clock.now(), S = allowPast && at != null ? at : Math.max(now + this.leadS, at ?? 0), T = (x) => S + x;
    const out = { name, showT: S, steps: [], voices: [] };
    s.handover = null;   // a show starts a new phase; a land step with a handover sets it again
    let landVoice = null, landT = null;
    for (const st of spec.steps) {
      if (st.op === 'busFade') {
        const p = s.bus.gain, n = 8192;
        if (T(st.at) >= now) { p.cancelScheduledValues(T(st.at)); p.setValueCurveAtTime(fadeCurve('power', n, 'out'), T(st.at), st.durS); }
        else if (s.voices.length && T(st.at) + st.durS - now > 0.01) {   // late: the rest of the fade, from about where it would be
          const dur = T(st.at) + st.durS - now, k = dur / st.durS;
          p.cancelScheduledValues(now); p.setValueCurveAtTime(fadeCurve('power', n, 'out').map(x => x * Math.sin(k * Math.PI / 2)), now, dur);
        }
      } else if (st.op === 'stopVoices') {
        // every voice of the session so far, also ones scheduled to start later (a stop before its start = it never plays)
        for (const v of s.voices) if (v.stopT == null || v.stopT > T(st.at)) this._stopVoiceAt(v, Math.max(T(st.at), now));
      } else if (st.op === 'fadeVoices') {
        // fadeVoices {at, durS, curve, stems}: every voice the session had BEFORE this show (not this show's own landings)
        // fades out on its own per-stem gains from show time `at` over durS, so a landing can overlap the outgoing music
        // (busFade fades everything on the bus, the landing too). stems = only those stems (e.g. [2, 3]: the choir and the
        // orchestra leave, drums + bass play on); a stem already faded by an earlier fadeVoices is left alone. A voice is
        // stopped (128 frames after its fade) once all its stems are faded. Late (allowPast): the rest of the fade, from now.
        // (oath-music-v8) late: the voice's own automation (a joiner's 0.25 s entry fade-in) is cancelled first, so the fade does not
        // overlap it (setValueCurveAtTime threw, the fade was lost: a joiner inside the Oath's fade heard the music on); a fade that is
        // already OVER just sets the stems silent (no 5 ms curve: a reviveVoices replayed at the same moment overlapped it and threw).
        const late = T(st.at) < now, over = T(st.at) + st.durS <= now;
        const ft = Math.max(T(st.at), now), dur = Math.max(0.005, T(st.at) + st.durS - ft), mine = new Set(out.voices.map(x => x.id));
        for (const v of s.voices) {
          if (mine.has(v.id) || (v.stopT != null && v.stopT <= ft)) continue;
          const faded = v.faded || (v.faded = []), list = (st.stems || v.gains.map((g, i) => i)).filter(i => i < v.gains.length && !faded[i]);
          if (!list.length) continue;
          if (late) this._holdGains(v, now, over ? 0 : null, list);
          if (!over) this._fade(v, ft, dur, st.curve || 'power', 'out', list);
          for (const i of list) faded[i] = true;
          // keep (oath-v3): the voice runs on, silent, so a reviveVoices step can bring it back at its running position
          if (!st.keep && v.gains.every((g, i) => faded[i])) this._stopVoiceAt(v, ft + dur + 128 / this.sr);
        }
      } else if (st.op === 'reviveVoices') {
        // reviveVoices {at, durS, curve}: the voices a fadeVoices {keep: true} left running silent fade back in on their own gains
        // (the playing position never moved: "as if it had kept playing under the silence"). Late: the rest of the fade, from now;
        // (oath-music-v8) already over (a joiner after it): the stems come back with the join's 0.25 s fade-in from the voice's entry.
        const late = T(st.at) < now, over = T(st.at) + (st.durS ?? 0.01) <= now;
        const ft = Math.max(T(st.at), now), dur = Math.max(0.005, T(st.at) + (st.durS ?? 0.01) - ft);
        for (const v of s.voices) {
          if (!v.faded || (v.stopT != null && v.stopT <= ft)) continue;
          const list = v.gains.map((g, i) => i).filter(i => v.faded[i]);
          if (!list.length) continue;
          if (over) this._holdGains(v, Math.max(now, v.startT), 0, list, 0.25);
          else { if (late) this._holdGains(v, now, null, list); this._fade(v, ft, dur, st.curve || 'power', 'in', list); }
          v.faded = null;
        }
      } else if (st.op === 'bus') {
        s.bus.gain.setValueAtTime(st.value, Math.max(T(st.at), now));   // past (allowPast) = now: AudioParam times must be >= 0
      } else if (st.op === 'land') {
        landT = T(st.at);
        const v = this._entry({ offset: st.from, region: st.region ?? null, bank: st.bank || 'main', fadeInS: st.fadeInS, curve: st.curve, stemFades: st.stemFades, then: st.then, handover: st.handover }, landT - (st.land - st.from));
        if (st.fadeOutS) { this._fade(v, T(st.fadeOutAt), st.fadeOutS, 'power', 'out'); }
        if (st.stopAt != null) this._stopVoiceAt(v, Math.max(T(st.stopAt), now));
        if (st.primary !== false) landVoice = v;
        out.voices.push({ id: v.id, startT: v.startT, offset: v.offset, land: st.land, landT, deltaS: v.startT + (st.land - v.offset) - landT });
      } else if (st.op === 'oneShot') {
        out.oneShots = (out.oneShots || []).concat(this._oneShot(s, st, T(st.at), now));
      } else if (st.op === 'mode') {
        let t0 = st.atLand ? landVoice.startT : T(st.at); const rampS = st.endAt != null ? T(st.endAt) - t0 : (st.rampS ?? 0.01);
        // endOnBar (oath-v3): the ramp ENDS on the first bar line of the playing voice at or after (at + rampS), so a stem lands on the downbeat
        // (oath-music-v8) the ramp's END is kept (t0 may fall before now; a past start is placed below): a joiner whose voice enters a
        // moment after now (startAt's lead) looks for the bar from that voice's start, so its stage ends on the bar the others use
        if (st.endOnBar) {
          const v = this._voiceAt(t0 + rampS) || this._voiceAt(Math.max(now, t0)) || s.voices.filter(x => x.stopT == null).slice(-1)[0];
          const ref = v && Math.max(now, t0 + rampS, v.startT), nb = v && this._nextGrid(v, ref, 'bar', 0);
          if (nb) t0 = ref + nb.d - rampS;
        }
        // (oath-music-v8) a mode step already started when the show is joined late (allowPast: a reload / late join replays it) is placed
        // where it would be: one whose ramp is over applies at once, one in flight runs only the rest of its ramp (from just after the
        // steps applied at once, so it ramps from where they left the mix). Before, each past step re-ran its whole ramp from now, so a
        // joiner at the Oath's 31 s heard the turn mix's drums fade out over 1.5 s and one at 20 s the muddy filter clear for 2.5 s.
        let rS = rampS;
        if (allowPast && t0 < now) { const end = t0 + rampS; if (end <= now + 0.01) { t0 = now; rS = 0.01; } else { t0 = now + 0.01; rS = end - t0; } }
        this.setMode(st.name, { quantize: 'now', at: t0, rampS: rS, source: 'transition' });
      } else if (st.op === 'end') {
        // the music is over at show time `at`: every voice and one-shot stops there, nothing more is accepted, and the
        // session retires at that time (until then position() still reports it, so a page can follow the tail)
        const te = Math.max(T(st.at), now);
        for (const v of s.voices) if (v.stopT == null || v.stopT > te) this._stopVoiceAt(v, te);
        for (const src of s.oneShots || []) { try { src.stop(te); } catch (e) { /* stopped */ } }
        s.lockUntil = Infinity; s.endT = te;
        this._timer(te, () => this._retire(s, te));
        out.endT = te;
      }
      out.steps.push({ op: st.op, t: st.at != null ? T(st.at) : null });
    }
    s.events.push({ label: name, t: landT ?? S, kind: 'show' });
    out.landT = landT;
    this.history.push({ t: 'runTransition', name, showT: S, landT, voices: out.voices });
    this._emitAt(landT ?? S, { type: 'transition', target: name, route: 'show' });
    return out;
  }

  /**
   * A show's one-shot layer (e.g. the first word's breath): this.extras[st.extra] (an AudioBuffer decoded with the score,
   * manifest role 'extra') plays so that its second st.alignS sounds at context time landT, at st.gainDb, straight into the
   * session bus (after the stem mix / fx: as listen/crystal.js plays it into the page output). A late show enters it at its
   * place; one already over is skipped. Missing buffer = logged and skipped (the stems still land).
   */
  _oneShot(s, st, landT, now) {
    const buf = this.extras?.[st.extra];
    if (!buf) { this.log(`oneShot ${st.extra}: no buffer`); this.history.push({ t: 'oneShot', extra: st.extra, skipped: 'no buffer' }); return { oneShot: st.extra, skipped: 'no buffer' }; }
    let at = landT - (st.alignS || 0), off = 0;
    const enter = now + 0.005;
    if (at < enter) { off = enter - at; at = enter; }
    if (off >= buf.duration) { this.history.push({ t: 'oneShot', extra: st.extra, skipped: 'over' }); return { oneShot: st.extra, skipped: 'over' }; }
    const src = new AudioBufferSourceNode(this.ctx, { buffer: buf }), g = new GainNode(this.ctx, { gain: dbToLin(st.gainDb ?? 0) });
    src.connect(g); g.connect(s.bus);
    src.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
    src.start(at, off);
    (s.oneShots = s.oneShots || []).push(src);
    const rec = { t: 'oneShot', extra: st.extra, at, offset: off, landT, alignS: st.alignS || 0 };
    this.history.push(rec);
    return { oneShot: st.extra, startT: at, offset: off, landT };
  }

  /**
   * Musical ending (score transition kind 'ending', e.g. the victory): on the next `quantize` line ('bar' | 'beat' |
   * 'now') of whatever plays (main bank or a baked loop), every voice fades out over xfadeS while the track's own ending
   * enters at track position `to` (same equal-power span), in `mode` (ramped over the crossfade, choir handover
   * cleared). Its final hit `hit` sounds (hit - to) s after the switch; the track then plays out to its end and the
   * session retires tailS later (a reverb tail). Never refused while something plays: an ending always ends.
   * Returns { route: 'ending', switchT, hitT, endT, bar (track position of the grid line used) }.
   */
  ending({ to, hit = null, quantize = 'bar', xfadeS = 0.25, curve = 'power', mode = null, tailS = 0.5 } = {}) {
    const s = this.session; if (!s || s.stopping) return this._refuse('ending ignored: not playing');
    const now0 = this.clock.now(), v = this._voiceAt(now0) || this._voiceAt(now0 + this.leadS);
    if (!v) return this._refuse('ending ignored: nothing audible');
    const ref = Math.max(now0, v.startT), nb = quantize === 'now' ? null : this._nextGrid(v, ref, quantize, this.leadS);
    const at = nb ? ref + nb.d : Math.max(ref, now0 + this.leadS), xf = Math.max(0.005, xfadeS);
    const outC = fadeCurve(curve, Math.max(2, Math.min(Math.round(xf * this.sr) + 1, 8192)), 'out');
    s.handover = null;
    for (const x of s.voices) {
      if (x.stopT != null && x.stopT <= at) continue;
      if (x.startT >= at - EPS) { this._stopVoiceAt(x, at); continue; }   // scheduled for later (a splice): never plays
      for (const g of x.gains) {   // hold whatever automation runs at `at` (a running fade would make a curve throw)
        try { if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(at); else g.gain.cancelScheduledValues(at); g.gain.setValueCurveAtTime(outC, at, xf); }
        catch (e) { this.log('ending fade: ' + e.message); }
      }
      x.handoff = at;
      this._stopVoiceAt(x, at + xf);
    }
    const nv = this._makeVoice({ at, offset: to, region: null, gain0: 0 });
    nv.handin = at;
    this._fade(nv, at, xf, curve, 'in');
    if (mode) this.setMode(mode, { quantize: 'now', at, rampS: xf, source: 'transition' });
    const endT = at + (this.endS - to), hitT = hit != null ? at + (hit - to) : null;
    s.lockUntil = Infinity; s.endT = endT + tailS;
    s.events.push({ label: 'ending', t: at, kind: 'switch' });
    if (hitT != null) s.events.push({ label: 'final hit', t: hitT, kind: 'ending' });
    this._timer(endT + tailS, () => this._retire(s, endT + tailS));
    const bar = nb ? this.toMusic(v.bank, nb.X) : null;
    this.history.push({ t: 'ending', at, to, hitT, endT, bar, from: v.id, to_voice: nv.id });
    this._emitAt(at, { type: 'transition', target: 'ending', route: 'ending', hitT });
    return { route: 'ending', switchT: at, hitT, endT, bar, voice: nv.id };
  }
  /** Victory: let B run into the ending (loop off) or jump at the next bar to leadBars before B.end. */
  victory({ maxWaitS = 8, xfadeMs = 300, leadBars = 2, curve = 'power' } = {}) {
    const now0 = this.clock.now();
    const busy = this._busy(now0); if (busy) return this._refuse(`victory ignored: ${busy}`);
    const v = this._voiceAt(now0) || this._voiceAt(now0 + this.leadS); if (!v) return null;
    const now = Math.max(now0, v.startT), B = this.score.loops.B, st = this._posAt(v, now);
    if (v.bank === 'main' && v.region === 'B' && st.pos < B.end) {
      const d = B.end - st.pos;
      if (d <= maxWaitS && d > this.guardS) { this._setLoop(v, now, null); this.session.events.push({ label: 'ending', t: now + d, kind: 'victory' }); return { route: 'natural', switchT: now + d }; }
    }
    const bars = (this.score.bars || []).filter(b => b >= B.start && b < B.end);
    const target = bars.length ? bars[Math.max(0, bars.length - leadBars)] : B.end - 2;
    const nb = this.nextBar(v, now, this.leadS), at = nb ? now + nb.d : now + this.leadS;
    this._switch(v, { at, toOffset: target, region: null, xf: xfadeMs / 1000, curve, label: 'victory jump' });
    return { route: 'jump', switchT: at, target };
  }
  defeat({ fadeS = 3 } = {}) {
    const s = this.session; if (!s) return null;
    const t0 = this.clock.now() + this.leadS, p = s.bus.gain;
    p.cancelScheduledValues(t0); p.setValueCurveAtTime(fadeCurve('power', 8192, 'out'), t0, fadeS);
    for (const v of s.voices) if (v.stopT == null || v.stopT > t0 + fadeS) this._stopVoiceAt(v, t0 + fadeS);
    s.lockUntil = Infinity;
    this._retire(s, t0 + fadeS);
    this.history.push({ t: 'defeat', at: t0, fadeS });
    return { fadeStart: t0, fadeEnd: t0 + fadeS };
  }
  /** Stop with a fade (default 20 ms). Everything ends on the audio clock; returns { endT }. */
  stop({ fade = 0.02 } = {}) {
    const s = this.session; if (!s) return null;
    const now = this.clock.now(), t0 = now + 0.005, t1 = t0 + Math.max(0.005, fade), p = s.bus.gain;
    const g0 = Math.max(0, p.value);
    p.cancelScheduledValues(t0);
    if (fade > 0.05) p.setValueCurveAtTime(fadeCurve('power', 2048, 'out').map(x => x * g0), t0, t1 - t0);
    else { p.setValueAtTime(g0, t0); p.linearRampToValueAtTime(0, t1); }
    for (const v of s.voices) if (v.stopT == null || v.stopT > t1) this._stopVoiceAt(v, t1);
    this._retire(s, t1);
    this.history.push({ t: 'stop', at: t0, endT: t1 });
    return { endT: t1 };
  }
  /** Pause: fade out, remember where (bank position at the end of the fade). resume() continues from there. */
  pause({ fade = 0.25 } = {}) {
    const s = this.session; if (!s) return null;
    const tEnd = this.clock.now() + 0.005 + fade, v = this._voiceAt(tEnd) || this._voiceAt(this.clock.now());
    const st = v && (this._posAt(v, tEnd) || this._posAt(v, this.clock.now()));
    const state = v && st ? { bank: v.bank, offset: st.pos, region: v.region, music: this.toMusic(v.bank, st.pos), mode: this.modeName, meta: v.meta, ended: st.ended, tEnd } : null;
    this.stop({ fade });
    this.paused = state;
    return state;
  }
  resume({ fade = 0.25, at = null } = {}) {
    const P = this.paused; if (!P || P.ended) return null;
    const m = P.meta, spec = m && m.then && P.bank === 'main' ? { ...m, offset: P.offset, stemFades: null, handover: null, fadeInS: fade } : { offset: P.offset, region: P.region, bank: P.bank, fadeInS: fade };
    this._newSession('resume');
    this.paused = null;
    const t = Math.max(this.clock.now() + this.leadS, at ?? 0), v = this._entry(spec, t);
    return { startT: t, voice: v.id };
  }
  /** Old session keeps playing its scheduled fade; clean-up later (timer, tolerant to lateness). */
  _retire(s, endT = null) {
    s.stopping = true;
    if (this.session === s) this.session = null;
    this.dying.add(s);
    const t = endT ?? this.clock.now();
    const h = this.clock.at(t + 0.1, () => this._hardStop(s));
    s.timers.add(h);
  }
  _hardStop(s = this.session) {
    if (!s) return;
    for (const h of s.timers) h.cancel();
    s.timers.clear();
    for (const v of s.voices) for (const src of v.sources) { try { src.stop(); } catch (e) { } try { src.disconnect(); } catch (e) { } }
    for (const src of s.oneShots || []) { try { src.stop(); } catch (e) { } try { src.disconnect(); } catch (e) { } }
    try { s.bus.disconnect(); } catch (e) { }
    if (s.fx?.awake) { try { s.fx.awake.stop(); } catch (e) { } try { s.fx.awake.disconnect(); } catch (e) { } }
    this.dying.delete(s);
    if (this.session === s) this.session = null;
    this.history.push({ t: 'stopped', at: this.clock.now() });
  }
  dispose() { if (this.session) this._hardStop(this.session); for (const s of [...this.dying]) this._hardStop(s); this.listeners.clear(); }
}
