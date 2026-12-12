/**
 * Adaptive playlist tracks (BGM step 1b, 2026-12-07): a PlaylistSound flagged as adaptive plays through the
 * adaptive-bgm MusicEngine (stems + mixes) instead of Foundry's plain buffer playback, on every client.
 *
 * Opt-in per track: flags["fabula-ultima-companion"].adaptive = { score: "nidhogg", baseUrl: "<folder url of the stems>" }.
 * Unflagged tracks are untouched (the previous _createSound runs, so playlist-loop-points.js still patches them).
 *
 * How: PlaylistSound#_createSound returns an AdaptiveSound, a subclass of foundry.audio.Sound. Foundry's own state
 * machine (play / stop / pause / fade / volume / events) is kept; only the protected hooks are overridden
 * (_load, _createNodes, _connectPipeline, _disconnectPipeline, _play, _pause, _stop) plus duration / currentTime / loaded.
 *   engine session bus -> input GainNode -> [Sound#effects] -> Sound#gainNode (playlist volume + Foundry fades)
 *                      -> context.gainNode (music slider, module ducks) -> destination;   context = game.audio.music.
 * So the music slider, the ducks (gainNode.gain.setTargetAtTime) and the pause screen's context suspend apply as before.
 *
 * Load gate: the Sound's _load waits for preloadAdaptiveScore() to say "ready" (every manifest file fetched, decoded and
 * its decoded duration verified; crystal loop baked; reverb impulse rendered). Until then the client is silent and the
 * playlist shows its spinner. On "failed" the Sound falls back to Foundry's plain playback of the PlaylistSound's own
 * path, with one console warning (and a ui.notifications.warn for a GM).
 *
 * Hold / free rule: a score's decoded buffers are held while any adaptive Sound is loading, playing or paused on it,
 * or while an explicit preloadAdaptiveScore(..., {hold:true}) hold is set (released by releaseAdaptiveScore). When the
 * last hold goes, the buffers are freed after FREE_GRACE_MS (30 s; a playlist pause = stop + replay keeps them).
 *
 * Seams for later steps (not built here): Hooks "fu-adaptive-bgm-state" fires on every readiness change (client -> GM
 * ready report); getAdaptiveScoreStatus() is the sync query (battle-start wait); AdaptiveSound#engine is the live
 * MusicEngine on that client (section / mix / show landings); the start position is chosen in AdaptiveSound#_startSpec.
 */
import { MusicEngine, makeReverbImpulse } from "./engine.js";
import { createStemLoader, prefetchStemBytes } from "./loader.js";
import NIDHOGG_SCORE from "./score-nidhogg.js";

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[FUCompanion][AdaptiveBGM]";
const STATE_HOOK = "fu-adaptive-bgm-state";
const START_HOOK = "fu-adaptive-bgm-start";   // every engine start of an adaptive Sound on this client ({sound, doc, aligned, resume})

/**
 * Start resolver (BGM step 2a seam): fn(adaptiveSound) -> null (start as _startSpec says) or
 * { spec (section name or {offset, region, then, handover, bank}), anchorT (context time where music = spec.offset), fadeInS, mode }.
 * Set by music-state.js; kept as a setter so this file does not import it (no import cycle).
 */
let _startResolver = null;
export function setAdaptiveStartResolver(fn) { _startResolver = typeof fn === "function" ? fn : null; }
/** The class of adaptive Sounds (null until the first one is created). */
export function adaptiveSoundClassOrNull() { return AdaptiveSound; }

export const ADAPTIVE_BGM_CONFIG = {
  freeGraceMs: 30000,     // free a score's buffers this long after its last hold is released
  durationTolS: 0.02,     // decoded duration must match the manifest within this (a FLAC block is 85 ms: a truncation shows)
  failedRetryMs: 30000,   // a failed score is retried by a new request only after this long (or with {retry:true})
};

// ---------------------------------------------------------------------------------------------------------------
// Score registry
const SCORES = new Map([[NIDHOGG_SCORE.id, NIDHOGG_SCORE]]);
export function registerAdaptiveScore(id, score) {
  if (!id || !score || !Array.isArray(score.stems)) throw new Error(`${TAG} registerAdaptiveScore: bad score`);
  SCORES.set(id, score);
  return score;
}
export function getAdaptiveScore(id) { return SCORES.get(id) ?? null; }

// ---------------------------------------------------------------------------------------------------------------
// Readiness records: one per (score, baseUrl, context)
const RECORDS = new Map();
const _ctxIds = new WeakMap(); let _ctxN = 0;
const ctxId = (c) => { if (!c) return "none"; if (!_ctxIds.has(c)) _ctxIds.set(c, ++_ctxN); return _ctxIds.get(c); };
const normBase = (u) => String(u || "").replace(/\\/g, "/").replace(/\/?$/, "/");
const keyOf = (scoreId, baseUrl, context) => `${scoreId}|${normBase(baseUrl)}|${ctxId(context)}`;
const absUrl = (baseUrl, path) => new URL(path, new URL(normBase(baseUrl), globalThis.location?.href ?? "http://localhost/")).href;
const now = () => (globalThis.performance?.now?.() ?? Date.now());
const _lockArmed = new Set();

function readiness(rec) {
  return {
    state: rec.state, scoreId: rec.scoreId, baseUrl: rec.baseUrl,
    files: rec.files.map(f => ({ ...f })), ms: rec.ms,
    bytes: rec.bytes, decodedBytes: rec.decodedBytes, bakedBytes: rec.bakedBytes,
    progress: { ...rec.progress }, holds: rec.holds.size, sampleRate: rec.context?.sampleRate ?? null,
  };
}
function lockedRecord(scoreId, baseUrl) {
  return { state: "locked", scoreId, baseUrl, files: [], ms: 0, bytes: 0, decodedBytes: 0, bakedBytes: 0, progress: {}, holds: 0, sampleRate: null };
}
function setState(rec, state) {
  rec.state = state;
  const r = readiness(rec);
  for (const fn of rec.listeners) { try { fn({ phase: "state", ...r }); } catch (e) { console.error(e); } }
  try { Hooks.callAll(STATE_HOOK, r); } catch { /* no Hooks outside Foundry */ }
}

/**
 * Load + verify every file a score can use. Idempotent per (score, baseUrl, context): concurrent calls share one load.
 * opts: { context (default game.audio.music), onProgress(p), hold (default true: keep loaded until releaseAdaptiveScore),
 *         wait (default true: resolve when settled; false = current status now), retry (re-run a failed load now) }.
 * Resolves to { state: "ready"|"loading"|"failed"|"locked", files:[{name, ok, reason}], ms, bytes, decodedBytes, ... }.
 * "locked": the audio context does not exist yet (no user gesture); the load starts by itself on unlock.
 */
export async function preloadAdaptiveScore(scoreId, baseUrl, opts = {}) {
  const { onProgress = null, hold = true, wait = true, retry = false, _holder = null } = opts;
  const score = SCORES.get(scoreId);
  if (!score) return { ...lockedRecord(scoreId, baseUrl), state: "failed", files: [{ name: "(score)", ok: false, reason: `unknown score "${scoreId}"` }] };
  const context = opts.context ?? (game.audio?.locked ? null : game.audio?.music);
  if (!context) {
    const lk = `${scoreId}|${normBase(baseUrl)}`;
    if (!_lockArmed.has(lk) && game.audio?.unlock) {
      _lockArmed.add(lk);
      game.audio.unlock.then(() => { _lockArmed.delete(lk); preloadAdaptiveScore(scoreId, baseUrl, { hold, onProgress }); });
    }
    return lockedRecord(scoreId, baseUrl);
  }
  const key = keyOf(scoreId, baseUrl, context);
  let rec = RECORDS.get(key);
  if (rec && rec.state === "failed" && (retry || now() - rec.failedAt > ADAPTIVE_BGM_CONFIG.failedRetryMs)) { RECORDS.delete(key); rec = null; }
  if (!rec) {
    rec = {
      key, scoreId, score, baseUrl: normBase(baseUrl), context, state: "loading", files: [], ms: 0, bytes: 0, decodedBytes: 0, bakedBytes: 0,
      progress: { filesDone: 0, filesTotal: (score.manifest || []).length, bytesLoaded: 0, bytesTotal: 0 },
      holds: new Set(), listeners: new Set(), sounds: new Set(), freeTimer: null, template: null, stemBuffers: null, extras: null, failedAt: 0, warned: false,
    };
    RECORDS.set(key, rec);
    rec.promise = loadRecord(rec);
  }
  if (onProgress) rec.listeners.add(onProgress);
  if (hold) holdRecord(rec, "preload");
  if (_holder) holdRecord(rec, _holder);
  if (!wait || rec.state !== "loading") { if (onProgress) rec.listeners.delete(onProgress); return readiness(rec); }
  await rec.promise;
  if (onProgress) rec.listeners.delete(onProgress);
  return readiness(rec);
}

/**
 * Network-only head start: download the raw bytes of every manifest file now (no audio context, no gesture, no decoding), so the
 * battle's preloadAdaptiveScore finds them (loader.js SHARED_BYTES: one fetch per file). Silent and harmless on any failure.
 * Resolves to { ok, failed } counts, or null (unknown score). Never rejects.
 */
export async function prefetchAdaptiveScoreBytes(scoreId, baseUrl, opts = {}) {
  try {
    const score = SCORES.get(scoreId);
    if (!score) return null;
    const manifest = score.manifest && score.manifest.length ? score.manifest : score.stems.map(s => ({ path: s.file }));
    return await prefetchStemBytes(manifest.map(m => absUrl(baseUrl, m.path)), opts);
  } catch { return null; }
}

/** Drop the explicit preload hold (buffers are freed after the grace period if no Sound holds them). */
export function releaseAdaptiveScore(scoreId, baseUrl, { context = null } = {}) {
  const rec = findRecord(scoreId, baseUrl, context);
  if (rec) unholdRecord(rec, "preload");
  return !!rec;
}
/** Current status without starting anything. */
export function getAdaptiveScoreStatus(scoreId, baseUrl, { context = null } = {}) {
  const rec = findRecord(scoreId, baseUrl, context);
  if (rec) return readiness(rec);
  return game.audio?.locked ? lockedRecord(scoreId, baseUrl) : { ...lockedRecord(scoreId, baseUrl), state: "none" };
}
function findRecord(scoreId, baseUrl, context) {
  const c = context ?? game.audio?.music;
  return c ? RECORDS.get(keyOf(scoreId, baseUrl, c)) : null;
}

async function loadRecord(rec) {
  const t0 = now(), { score, context } = rec;
  const manifest = score.manifest && score.manifest.length ? score.manifest : score.stems.map(s => ({ path: s.file, role: "stem", stem: s.name, durationS: null }));
  const loader = createStemLoader({ context });
  const perFile = manifest.map(() => ({ loaded: 0, total: 0 }));
  const emit = (extra) => {
    rec.progress.bytesLoaded = perFile.reduce((a, f) => a + f.loaded, 0);
    rec.progress.bytesTotal = perFile.reduce((a, f) => a + f.total, 0);
    for (const fn of rec.listeners) { try { fn({ phase: "progress", ...rec.progress, ...extra }); } catch (e) { console.error(e); } }
  };
  const tol = ADAPTIVE_BGM_CONFIG.durationTolS;
  const results = await Promise.all(manifest.map(async (m, i) => {
    const name = m.path.split("/").pop();
    let r;
    try {
      r = await loader.load(absUrl(rec.baseUrl, m.path), { onProgress: (p) => { perFile[i].loaded = p.loaded; perFile[i].total = p.total || p.loaded; emit({ file: name, filePhase: p.phase }); } });
    } catch (e) { r = { ok: false, reason: "error", error: String(e) }; }
    let out;
    if (!r.ok) out = { name, ok: false, reason: r.reason + (r.status ? ` ${r.status}` : "") + (r.error ? `: ${r.error}` : "") };
    else if (m.durationS != null && !(Math.abs(r.buffer.duration - m.durationS) <= tol))
      out = { name, ok: false, reason: `duration ${r.buffer.duration.toFixed(4)} s, manifest ${Number(m.durationS).toFixed(4)} s (tolerance ${tol} s)` };
    else out = { name, ok: true, reason: null, durationS: r.buffer.duration, bytes: r.bytes, decodedBytes: r.decodedBytes };
    rec.progress.filesDone++;
    emit({ file: name, filePhase: out.ok ? "verified" : "failed" });
    return { m, out, buffer: out.ok ? r.buffer : null };
  }));
  loader.clear();   // the record holds the buffers; the loader cache must not keep a second reference
  rec.files = results.map(x => x.out);
  rec.bytes = results.reduce((a, x) => a + (x.out.bytes || 0), 0);
  rec.decodedBytes = results.reduce((a, x) => a + (x.out.decodedBytes || 0), 0);
  let ok = results.every(x => x.out.ok);
  if (ok) {
    const byStem = new Map(results.filter(x => x.m.role === "stem").map(x => [x.m.stem, x.buffer]));
    const stemBuffers = score.stems.map(s => byStem.get(s.name));
    const missing = score.stems.filter((s, i) => !stemBuffers[i]);
    if (missing.length) {
      ok = false;
      rec.files.push(...missing.map(s => ({ name: s.file, ok: false, reason: "stem not in manifest" })));
    } else {
      try {
        // Pre-render everything the engine would otherwise build at first use: the baked crossfade loops and the reverb impulse.
        const tpl = new MusicEngine({ context, destination: context.gainNode ?? context.destination });
        tpl.setScore(score, stemBuffers);
        tpl._impulse = makeReverbImpulse(context, 2.5);
        rec.template = tpl;
        rec.stemBuffers = stemBuffers;
        rec.extras = Object.fromEntries(results.filter(x => x.m.role !== "stem").map(x => [x.m.id || x.m.path, x.buffer]));
        rec.bakedBytes = Object.values(tpl.banks).filter(b => b.id !== "main").reduce((a, b) => a + b.buffers.reduce((s, x) => s + x.length * x.numberOfChannels * 4, 0), 0)
          + tpl._impulse.length * tpl._impulse.numberOfChannels * 4;
      } catch (e) {
        ok = false;
        rec.files.push({ name: "(prerender)", ok: false, reason: String(e?.message || e) });
      }
    }
  }
  rec.ms = Math.round(now() - t0);
  if (!ok) {
    rec.template = null; rec.stemBuffers = null; rec.extras = null;   // free whatever decoded
    rec.failedAt = now();
    rec.holds.clear();
    setState(rec, "failed");
    return;
  }
  setState(rec, "ready");
  if (!rec.holds.size) scheduleFree(rec);   // nobody wants it any more (e.g. the only Sound was stopped while loading)
}

function holdRecord(rec, holder) {
  if (rec.state === "failed") return;
  rec.holds.add(holder);
  if (rec.freeTimer) { clearTimeout(rec.freeTimer); rec.freeTimer = null; }
}
function unholdRecord(rec, holder) {
  if (!rec.holds.delete(holder)) return;
  if (!rec.holds.size && rec.state === "ready") scheduleFree(rec);
}
function scheduleFree(rec) {
  if (rec.freeTimer) clearTimeout(rec.freeTimer);
  const ms = Math.max(0, ADAPTIVE_BGM_CONFIG.freeGraceMs);
  rec.freeTimer = setTimeout(() => { rec.freeTimer = null; if (!rec.holds.size) freeRecord(rec); }, ms);
}
function freeRecord(rec) {
  try { rec.template?.dispose(); } catch { /* ignore */ }
  rec.template = null; rec.stemBuffers = null; rec.extras = null;
  // Idle Sounds built on this record drop their engine (it references the buffers); their next play() loads again.
  for (const s of rec.sounds) { if (!s.playing) { try { s._cancelEnd(); s.engine?.dispose(); } catch { /* ignore */ } s.engine = null; } }
  rec.sounds.clear();
  if (RECORDS.get(rec.key) === rec) RECORDS.delete(rec.key);
  setState(rec, "freed");
}

/** A per-Sound engine that shares the record's decoded stems and pre-rendered banks (no re-bake, no copy). */
function engineFromRecord(rec, destination) {
  const T = rec.template;
  const e = new MusicEngine({ context: rec.context, destination, log: () => {} });
  Object.assign(e, { score: T.score, layers: T.layers, modes: JSON.parse(JSON.stringify(T.modes)), endS: T.endS, banks: T.banks, _impulse: T._impulse, extras: rec.extras ?? null });
  return e;
}

// ---------------------------------------------------------------------------------------------------------------
// AdaptiveSound (created lazily: foundry.audio.Sound must exist)
let AdaptiveSound = null;
function adaptiveSoundClass() {
  if (AdaptiveSound) return AdaptiveSound;
  const Base = foundry.audio.Sound;
  const { STATES } = Base;
  AdaptiveSound = class AdaptiveSound extends Base {
    constructor(src, { context, doc = null, spec }) {
      super(src, { context });
      this.adaptive = { score: spec.score, baseUrl: spec.baseUrl };
      this._doc = doc;
      this._mode = "pending";      // pending | adaptive | fallback
      this._rec = null;
      this.engine = null;          // live MusicEngine while adaptive
      this._input = null;
      this._pipe = [];
      this._cancelGen = 0;
      this._playOpts = null;
      this._endTimer = null;
      this._holder = Symbol(`sound-${this.id}`);
    }
    get adaptiveMode() { return this._mode; }
    get readiness() { return this._rec ? readiness(this._rec) : getAdaptiveScoreStatus(this.adaptive.score, this.adaptive.baseUrl, { context: this.context }); }

    get loaded() {
      if (this._mode === "adaptive") return this._state >= STATES.LOADED && !!this.engine;
      return super.loaded;
    }
    get duration() {
      if (this._mode !== "adaptive") return super.duration;
      if (this._state < STATES.LOADED) return undefined;
      return this.engine?.score?.durationS ?? this._rec?.score?.durationS;
    }
    get currentTime() {
      if (this._mode !== "adaptive") return super.currentTime;
      if (!this.playing) return undefined;
      if (this.pausedTime) return this.pausedTime;
      const t = this.engine?.currentTime;
      return t ?? (Number(this._playOpts?.offset) || 0);   // inside the 0.12 s start lead
    }
    get loop() { return super.loop; }
    set loop(v) { super.loop = v; }   // adaptive: takes effect at the next play (the engine voice's region is set at start)

    /** load({autoplay}) keeps Foundry's queue, but a stop() or a doc stop that arrives while loading cancels the start. */
    async load({ autoplay = false, autoplayOptions = {} } = {}) {
      const gen = this._cancelGen;
      await super.load({ autoplay: false });
      if (this.failed || this.playing) return this;
      if (autoplay && gen === this._cancelGen && this._docWantsPlay()) this.play(autoplayOptions);
      // Loaded without a start (cancelled, or a plain load()): an idle Sound holds nothing; play() takes the hold again.
      else if (this._rec && this._state !== STATES.PAUSED) unholdRecord(this._rec, this._holder);
      return this;
    }
    _docWantsPlay() { return !this._doc || this._doc.playing !== false; }

    async _load() {
      const spec = this.adaptive;
      if (game.audio?.locked) await game.audio.unlock;
      const r = await preloadAdaptiveScore(spec.score, spec.baseUrl, { context: this.context, hold: false, _holder: this._holder });
      if (r.state === "ready") {
        this._rec = RECORDS.get(keyOf(spec.score, spec.baseUrl, this.context)) || null;
        if (this._rec?.template) {
          this._mode = "adaptive";
          this._rec.sounds.add(this);
          this._input ||= this.context.createGain();
          this.engine = engineFromRecord(this._rec, this._input);
          return;
        }
      }
      // failed (or freed underneath us): plain playback of the PlaylistSound's own file
      if (this._rec) unholdRecord(this._rec, this._holder);
      this._rec = null; this.engine = null;
      this._mode = "fallback";
      const rec = RECORDS.get(keyOf(spec.score, spec.baseUrl, this.context));
      const why = (r.files || []).filter(f => !f.ok).map(f => `${f.name}: ${f.reason}`).join("; ") || r.state;
      if (!rec || !rec.warned) {
        if (rec) rec.warned = true;
        const msg = `Adaptive music "${spec.score}" could not load (${why}). Playing the plain file "${this.src}" instead.`;
        console.warn(TAG, msg, r);
        if (game.user?.isGM) ui.notifications?.warn(msg);
      }
      return super._load();
    }

    async play(options = {}) {
      if (typeof options !== "object" || options === null) return super.play(...arguments);
      if (!this._docWantsPlay()) return this;
      if (this._mode === "adaptive" && !this.playing && this._state !== STATES.STARTING
          && (!this.engine || !this._rec || this._rec.state !== "ready" || RECORDS.get(this._rec.key) !== this._rec)) {
        // The buffers were freed since this Sound loaded: load (and verify) again, silent until ready.
        this._disposeEngine();
        this._mode = "pending";
        this._state = STATES.NONE;
        return this.load({ autoplay: true, autoplayOptions: options });
      }
      if (this._mode === "adaptive") { this._playOpts = { ...options }; holdRecord(this._rec, this._holder); }
      return super.play(options);
    }

    async stop(options = {}) {
      if (!this.playing) {
        // Still loading (or paused): a pending autoplay must not start, and this Sound no longer holds the score.
        this._cancelGen++;
        const rec = this._rec || RECORDS.get(keyOf(this.adaptive.score, this.adaptive.baseUrl, this.context));
        if (rec) unholdRecord(rec, this._holder);
        if (this.engine) this.engine.paused = null;
      }
      return super.stop(options);
    }

    _createNodes() {
      if (this._mode !== "adaptive") return super._createNodes();
      this.gainNode ||= this.context.createGain();
      this.destination ||= (this.context.gainNode ?? this.context.destination);
      this._input ||= this.context.createGain();
    }
    _connectPipeline() {
      if (this._mode !== "adaptive") return super._connectPipeline();
      this._pipe = [this._input];
      let node = this._input;
      for (const fx of this.effects) { node.connect(fx); fx.onConnectFrom?.(node); node = fx; this._pipe.push(fx); }
      node.connect(this.gainNode);
      this._pipe.push(this.gainNode);
      this.gainNode.connect(this.destination);
    }
    _disconnectPipeline() {
      if (this._mode !== "adaptive") return super._disconnectPipeline();
      for (let i = this._pipe.length - 1; i >= 0; i--) { try { this._pipe[i].disconnect(); } catch { /* not connected */ } }
    }

    /** Where a play() enters the score. Seam: battle-start wait / late-join position replace this. */
    _startSpec() {
      const E = this.engine, S = E.score, op = S.opening || { section: "intro", mode: "dragon" };
      let off = this._playOpts?.offset ?? null;
      if (Number.isFinite(this.pausedTime)) off = (off ?? 0) + this.pausedTime;   // same rule as Sound#play
      const mode = E.modeName || op.mode;
      if (E.paused && !E.paused.ended && off != null && Math.abs(off - E.paused.music) < 0.05) return { resume: true };
      if (!(off > 0)) return this.loop ? { section: op.section, mode } : { offset: S.sections?.[op.section]?.offset ?? 0, region: null, mode };
      return this.loop ? { offset: off, mode } : { offset: off, region: null, mode };
    }
    _play() {
      if (this._mode !== "adaptive") return super._play();
      const E = this.engine;
      // Step 2a: a replicated section state (music-state.js) places a late / re-joining client where the music is now.
      let al = null;
      if (_startResolver) { try { al = _startResolver(this) || null; } catch (e) { console.warn(TAG, "start resolver threw; starting from the opening", e); } }
      let sp = null, pausedForS = null;
      // Step 2b: joined while a show transition is still running (reload / late join mid-show): replay the show from its own t=0
      // (silent session; past steps clamp, the landing enters at its place) so its stem fades, one-shots and landings match.
      let shown = null;
      if (al?.show) { try { shown = E.runTransition(al.show.name, { at: al.show.showT, allowPast: true }); } catch (e) { console.warn(TAG, "show join failed; aligning", e); } }
      if (shown) { /* the show placed it */ }
      else if (al) E.startAt(al.spec, { anchorT: al.anchorT, fadeInS: al.fadeInS ?? 0.25, mode: al.mode ?? null });
      else {
        sp = this._startSpec();
        if (sp.resume) { const pz = E.paused, r = E.resume({ fade: 0.03 }); if (r && pz?.tEnd != null) pausedForS = r.startT - pz.tEnd; }   // pausedForS: how long the music clock stood still
        else if (sp.section) E.start({ section: sp.section, mode: sp.mode });
        else E.start({ offset: sp.offset, region: sp.region, mode: sp.mode });
      }
      this._armEnd();
      try { Hooks.callAll(START_HOOK, { sound: this, doc: this._doc, aligned: !!al, resume: !!sp?.resume, pausedForS, align: al }); } catch { /* no Hooks outside Foundry */ }
    }
    /** repeat off: the track plays through to its end, then ends like a plain Sound (the playlist moves on). */
    _armEnd() {
      this._cancelEnd();
      if (this.loop) return;
      const h = this.engine.nextHit("trackEnd");
      if (!h) return;
      this._endTimer = this.engine.clock.at(h.ctxTime, async () => {
        this._endTimer = null;
        if (!this.playing) return;
        await this.stop();
        this.dispatchEvent(new Event("end"));
      });
    }
    _cancelEnd() { if (this._endTimer) { this._endTimer.cancel(); this._endTimer = null; } }
    _pause() {
      if (this._mode !== "adaptive") return super._pause();
      this._cancelEnd();
      this.engine.pause({ fade: 0.03 });
    }
    _stop() {
      if (this._mode !== "adaptive") return super._stop();
      this.gain?.cancelScheduledValues(this.context.currentTime);
      this._cancelEnd();
      this.engine?.stop({ fade: 0.02 });
      if (this.engine) this.engine.paused = null;
      if (this._rec) unholdRecord(this._rec, this._holder);
    }
    _disposeEngine() {
      this._cancelEnd();
      try { this.engine?.dispose(); } catch { /* ignore */ }
      this.engine = null;
      if (this._rec) unholdRecord(this._rec, this._holder);
      this._rec = null;
    }
  };
  return AdaptiveSound;
}

// ---------------------------------------------------------------------------------------------------------------
// PlaylistSound hook-in
export function adaptiveSpecOf(playlistSound) {
  const a = playlistSound?.flags?.[MODULE_ID]?.adaptive;
  if (!a || typeof a !== "object" || !a.score || !a.baseUrl) return null;
  return { score: String(a.score), baseUrl: String(a.baseUrl) };
}

let _hooked = false;
export function initPlaylistAdaptive() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  // "setup" runs after every "init" handler, so this wrapper is always OUTSIDE playlist-loop-points' init wrapper:
  // flagged tracks never reach it (its getters would bypass ours); unflagged tracks go through it unchanged.
  Hooks.once("setup", () => {
    const cls = CONFIG.PlaylistSound?.documentClass;
    const prev = cls?.prototype?._createSound;
    if (typeof prev !== "function") { console.warn(TAG, "PlaylistSound#_createSound not found; adaptive tracks disabled."); return; }
    cls.prototype._createSound = function (...args) {
      const spec = adaptiveSpecOf(this);
      if (!spec || game.audio.locked) return prev.apply(this, args);
      if (!(this.id && this.path)) return null;
      try {
        const Cls = adaptiveSoundClass();
        const sound = new Cls(this.path, { context: this.context, doc: this, spec });
        sound.addEventListener("play", this._onStart.bind(this));
        sound.addEventListener("end", this._onEnd.bind(this));
        sound.addEventListener("stop", this._onStop.bind(this));
        return sound;
      } catch (e) {
        console.warn(TAG, "could not create an adaptive sound for", this.name, e);
        return prev.apply(this, args);
      }
    };
  });
  // Toggling the flag on an idle track: drop its Sound so the next play builds the right kind.
  Hooks.on("updatePlaylistSound", (doc, changed) => {
    const f = changed?.flags?.[MODULE_ID];
    if (!f || !(("adaptive" in f) || ("-=adaptive" in f))) return;
    if (doc.sound && !doc.sound.playing && !doc.playing) doc.sound = null;
  });
  Hooks.once("ready", () => {
    const api = { preloadAdaptiveScore, prefetchAdaptiveScoreBytes, releaseAdaptiveScore, getAdaptiveScoreStatus, registerAdaptiveScore, getAdaptiveScore: (id) => SCORES.get(id) ?? null,
      adaptiveSpecOf, config: ADAPTIVE_BGM_CONFIG, _records: RECORDS };
    globalThis.FUCompanion = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    globalThis.FUCompanion.api.adaptiveBgm = api;
    globalThis.FUCompanion.api.preloadAdaptiveScore = preloadAdaptiveScore;
    try {
      const mod = game.modules?.get?.(MODULE_ID);
      if (mod) { mod.api = mod.api || {}; mod.api.adaptiveBgm = api; mod.api.preloadAdaptiveScore = preloadAdaptiveScore; }
    } catch { /* ignore */ }
  });
}

initPlaylistAdaptive();
