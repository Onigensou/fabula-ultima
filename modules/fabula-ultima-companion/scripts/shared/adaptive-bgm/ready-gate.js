/**
 * Adaptive BGM ready gate (BGM step 1c, 2026-12-07): before a battle's adaptive track starts, every connected client
 * preloads it (playlist-adaptive.js preloadAdaptiveScore) and reports its readiness to the GM; the GM's music start
 * waits until all are done or a time limit passes.
 *
 * Wire (socketlib, module socket):
 *   GM -> clients  FU_ABGM_GATE_PRELOAD {gateId, score, baseUrl, soundUuid, name}   preload this score now
 *   client -> GMs  FU_ABGM_GATE_REPORT  {gateId, userId, state, ms, reason, progress}  on every state change
 *                  (loading with coarse progress = one report per finished file, then ready / failed / locked)
 *   client -> GMs  FU_ABGM_GATE_ASK     {userId}   a client that connects / reloads mid-battle asks what to preload
 *   GM -> clients  FU_ABGM_GATE_END     {gateId}   drop the gate's preload hold
 *
 * GM table: one entry per connected user {userId, name, isGM, state, ms, reason, progress}. state is
 * pending (no report yet) | loading | locked (no click yet: no audio context) | ready | failed | freed.
 * A user who is not connected (!user.active) is not waited for. awaitAllReady() is "done" when every connected user is
 * ready or failed (failed = that client will play the plain-file fallback); pending / loading / locked are waited for
 * until the timeout. startNow() ends the wait at once.
 *
 * Hold rule (client): the gate's preload takes the score's "preload" hold; it is released when the gate's PlaylistSound
 * starts playing on this client (the Sound then holds the score itself), on FU_ABGM_GATE_END, or after holdMaxMs
 * (a battle that never started its music).
 *
 * API (FUCompanion.api.adaptiveBgm, merged into the step-1b object at ready): readiness(), awaitAllReady({timeoutMs}),
 * startNow(), beginGate(spec), endGate(), gateConfig. Hook "fu-adaptive-bgm-readiness" (GM) fires with readiness() on
 * every table change. Director use: findAdaptiveBgmSound(name) + awaitAdaptiveBgmReady(playlistSound).
 */
import { preloadAdaptiveScore, prefetchAdaptiveScoreBytes, releaseAdaptiveScore, adaptiveSpecOf } from "./playlist-adaptive.js";

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[FUCompanion][AdaptiveBGM][gate]";
const READINESS_HOOK = "fu-adaptive-bgm-readiness";
const STATE_HOOK = "fu-adaptive-bgm-state";
const A_PRELOAD = "FU_ABGM_GATE_PRELOAD";
const A_REPORT = "FU_ABGM_GATE_REPORT";
const A_ASK = "FU_ABGM_GATE_ASK";
const A_END = "FU_ABGM_GATE_END";

export const READY_GATE_CONFIG = {
  timeoutMs: 20000,           // default awaitAllReady limit
  noticeAfterMs: 1500,        // the GM gets one "still loading" notice once the wait is longer than this
  holdMaxMs: 300000,          // a gate whose track never started drops its preload hold (client) / closes (GM) after this
  releaseAfterStartMs: 1000,  // after the track starts on a client, drop the gate hold this much later (the Sound holds)
};

const DONE = new Set(["ready", "failed"]);
const now = () => (globalThis.performance?.now?.() ?? Date.now());
const normBase = (u) => String(u || "").replace(/\\/g, "/").replace(/\/?$/, "/");
const isGM = () => !!globalThis.game?.user?.isGM;
let _socket = null;

// ---------------------------------------------------------------------------------------------------------------
// GM side: the gate and its table
let _gate = null;
let _gateN = 0;

function userEntry(u) {
  return { userId: u.id, name: u.name ?? u.id, isGM: !!u.isGM, connected: true, state: "pending", ms: 0, reason: "no report yet", progress: null, at: now() };
}

function snapshot(g = _gate) {
  if (!g) return null;
  const pub = (e) => ({ userId: e.userId, name: e.name, isGM: e.isGM, state: e.state, ms: e.ms, reason: e.reason, progress: e.progress });
  const all = [...g.table.values()];
  return {
    gateId: g.gateId, score: g.score, baseUrl: g.baseUrl, soundUuid: g.soundUuid, name: g.name,
    openedAt: g.t0, closed: g.closed, trackStarted: g.started, waiting: !!(g.wait && !g.wait.settled),
    result: g.result ? { ...g.result, notReady: g.result.notReady.map(x => ({ ...x })) } : null,
    users: all.filter(e => e.connected).map(pub),
    offline: all.filter(e => !e.connected).map(pub),
  };
}
function emit(g) {
  if (g !== _gate) return;
  try { Hooks.callAll(READINESS_HOOK, snapshot(g)); } catch { /* no Hooks outside Foundry */ }
}

const waitingOn = (g) => [...g.table.values()].filter(e => e.connected && !DONE.has(e.state));
const namesOf = (list) => list.map(e => `${e.name} (${e.state})`).join(", ");

/**
 * GM: open a gate for (score, baseUrl, soundUuid). Idempotent while that gate is open: the same gate is returned.
 * A different spec supersedes (closes) the open gate. Broadcasts the preload and preloads on this client too.
 * Test hooks: users:[{id,name,isGM}] replaces the connected-user list; local:false / broadcast:false skip the preloads.
 */
export function beginGate({ score, baseUrl, soundUuid = null, name = null, users = null, local = true, broadcast = true } = {}) {
  if (!isGM() || !score || !baseUrl) return null;
  const base = normBase(baseUrl);
  if (_gate && !_gate.closed && _gate.score === score && _gate.baseUrl === base && _gate.soundUuid === soundUuid) return _gate;
  if (_gate && !_gate.closed) closeGate(_gate, "superseded");
  const list = users ?? (game.users?.filter?.(u => u.active) ?? []);
  const g = _gate = {
    gateId: `${game.user?.id ?? "gm"}-${Date.now().toString(36)}-${++_gateN}`,
    score, baseUrl: base, soundUuid, name, t0: now(), closed: false, started: false,
    table: new Map(list.map(u => [u.id, userEntry(u)])), wait: null, result: null, forceStart: false, warned: false, noticed: false,
    safety: setTimeout(() => { if (!g.started) closeGate(g, "track never started"); }, READY_GATE_CONFIG.holdMaxMs),
  };
  const spec = { gateId: g.gateId, score, baseUrl: base, soundUuid, name };
  console.log(TAG, `gate ${g.gateId}: preload "${score}" on ${g.table.size} client(s)`, spec);
  emit(g);
  if (broadcast) { try { _socket?.executeForOthers?.(A_PRELOAD, spec); } catch (e) { console.warn(TAG, "preload broadcast failed", e); } }
  if (local) clientPreload(spec);
  return g;
}

/** GM: close the open gate (late joiners are no longer asked to preload; clients drop the gate hold). */
export function endGate(reason = "ended") {
  if (!_gate || _gate.closed) return false;
  closeGate(_gate, reason);
  return true;
}
function closeGate(g, reason) {
  if (g.closed) return;
  g.closed = true;
  clearTimeout(g.safety);
  if (g.wait && !g.wait.settled) settle(g, "closed");
  console.log(TAG, `gate ${g.gateId} closed: ${reason}`);
  try { _socket?.executeForOthers?.(A_END, { gateId: g.gateId }); } catch { /* ignore */ }
  clientEnd({ gateId: g.gateId });
  emit(g);
}

/** GM: a client's report (also called directly for the GM's own client). */
function onReport(p = {}) {
  const g = _gate;
  if (!g || !p || p.gateId !== g.gateId || !p.userId) return;
  let e = g.table.get(p.userId);
  if (!e) {
    const u = game.users?.get?.(p.userId);
    e = userEntry(u ?? { id: p.userId, name: p.userId });
    g.table.set(p.userId, e);
  }
  e.connected = true;
  e.state = String(p.state || "pending");
  e.ms = Number(p.ms) || 0;
  e.reason = p.reason ?? null;
  e.progress = p.progress ?? null;
  e.at = now();
  emit(g);
  evaluate(g);
}

/** GM: a user connected / disconnected. A reconnect lost its buffers: back to pending (it will ASK at its ready). */
function onUserConnection(user, connected) {
  const g = _gate;
  if (!g || g.closed || !user?.id) return;
  let e = g.table.get(user.id);
  if (connected) {
    if (!e) { e = userEntry(user); g.table.set(user.id, e); }
    else Object.assign(e, { connected: true, state: "pending", ms: 0, reason: "reconnected; no report yet", progress: null, at: now() });
  } else if (e) {
    e.connected = false;
    e.at = now();
  }
  emit(g);
  evaluate(g);
}

/** GM: a client (re)connected mid-battle and asks what to preload. */
function onAsk({ userId } = {}) {
  const g = _gate;
  if (!g || g.closed || !userId || userId === game.user?.id) return;
  if (!g.table.has(userId)) { const u = game.users?.get?.(userId); if (u) { g.table.set(userId, userEntry(u)); emit(g); } }
  try { _socket?.executeAsUser?.(A_PRELOAD, userId, { gateId: g.gateId, score: g.score, baseUrl: g.baseUrl, soundUuid: g.soundUuid, name: g.name }); }
  catch (e) { console.warn(TAG, "ask reply failed", e); }
}

function evaluate(g) {
  if (g.wait && !g.wait.settled && !waitingOn(g).length) settle(g, "all");
}

function settle(g, why) {
  const w = g.wait;
  if (!w || w.settled) return;
  w.settled = true;
  clearTimeout(w.timer); clearTimeout(w.noticeTimer);
  const connected = [...g.table.values()].filter(e => e.connected);
  const notReady = connected.filter(e => e.state !== "ready").map(e => ({ userId: e.userId, name: e.name, state: e.state, reason: e.reason }));
  const result = {
    allReady: notReady.length === 0, waitedMs: Math.round(now() - w.t0), notReady,
    timedOut: why === "timeout", forced: why === "startNow", closed: why === "closed", gateId: g.gateId,
  };
  g.result = result;
  if (why === "timeout" && !g.warned) {
    g.warned = true;
    const still = connected.filter(e => !DONE.has(e.state));
    const msg = `Battle music started without waiting for: ${namesOf(still)}. Their music joins when it has loaded.`;
    console.warn(TAG, msg, result);
    if (isGM()) ui.notifications?.warn?.(msg);
  }
  console.log(TAG, `gate ${g.gateId} wait over (${why}) after ${result.waitedMs} ms`, result);
  w.resolve(result);
  emit(g);
}

/**
 * GM: resolve when every connected client is ready or failed, or after timeoutMs, or at startNow().
 * One wait per gate: later calls return the same promise (an already-settled wait resolves at once with its result).
 * Resolves { allReady, waitedMs, notReady:[{userId,name,state,reason}], timedOut, forced, closed, gateId } (never rejects).
 */
export function awaitAllReady({ timeoutMs = READY_GATE_CONFIG.timeoutMs } = {}) {
  const g = _gate;
  if (!g) return Promise.resolve({ allReady: true, waitedMs: 0, notReady: [], timedOut: false, forced: false, closed: false, gateId: null, noGate: true });
  if (g.wait) return g.wait.promise;
  const w = g.wait = { t0: now(), settled: false, timer: null, noticeTimer: null, resolve: null, promise: null };
  w.promise = new Promise(res => { w.resolve = res; });
  if (g.closed) { settle(g, "closed"); return w.promise; }
  if (g.forceStart) { settle(g, "startNow"); return w.promise; }
  evaluate(g);
  if (!w.settled) {
    w.timer = setTimeout(() => settle(g, "timeout"), Math.max(0, Number(timeoutMs) || 0));
    w.noticeTimer = setTimeout(() => {
      if (w.settled || g.noticed) return;
      g.noticed = true;
      const still = waitingOn(g);
      if (!still.length) return;
      const msg = `Battle music: waiting for ${namesOf(still)} to load (up to ${Math.round(timeoutMs / 1000)} s).`;
      console.log(TAG, msg);
      if (isGM()) ui.notifications?.info?.(msg);
    }, READY_GATE_CONFIG.noticeAfterMs);
    emit(g);
  }
  return w.promise;
}

/** GM override: end the wait now (or make the next wait on this gate resolve at once). */
export function startNow() {
  const g = _gate;
  if (!g) return false;
  g.forceStart = true;
  if (g.wait && !g.wait.settled) settle(g, "startNow");
  return true;
}

export function readiness() { return snapshot(); }

// ---------------------------------------------------------------------------------------------------------------
// Client side: preload on request, report, hold until the track starts
let _client = null;   // { gateId, score, baseUrl, soundUuid, name, released, safety, startTimer, lastKey, state }

function sendReport(c, state, extra = {}) {
  if (!c) return;
  const p = { gateId: c.gateId, userId: game.user?.id, state, ms: extra.ms ?? 0, reason: extra.reason ?? null, progress: extra.progress ?? null };
  const key = `${p.state}|${p.progress?.filesDone ?? ""}|${p.ms}|${p.reason ?? ""}`;
  if (key === c.lastKey) return;
  c.lastKey = key; c.state = state;
  if (isGM()) {
    onReport(p);
    try { _socket?.executeForOtherGMs?.(A_REPORT, p); } catch { /* ignore */ }
  } else {
    try { _socket?.executeForAllGMs?.(A_REPORT, p); } catch (e) { console.warn(TAG, "report failed", e); }
  }
}

const failReason = (r) => (r?.files || []).filter(f => !f.ok).map(f => `${f.name}: ${f.reason}`).join("; ") || null;

async function clientPreload(spec) {
  if (!spec?.gateId || !spec.score || !spec.baseUrl) return;
  if (_client && _client.gateId === spec.gateId) {   // a repeated request (ask + broadcast): re-send the last state
    const c = _client; c.lastKey = null;
    if (c.state && c.state !== "loading") sendReport(c, c.state, c.lastExtra || {});
    return;
  }
  if (_client) clientRelease(_client, "superseded");
  const c = _client = { ...spec, baseUrl: normBase(spec.baseUrl), released: false, startTimer: null, lastKey: null, state: null, lastExtra: null, holding: false,
    safety: setTimeout(() => clientRelease(c, "track never started"), READY_GATE_CONFIG.holdMaxMs) };
  const report = (state, extra = {}) => { c.lastExtra = extra; sendReport(c, state, extra); };
  if (game.audio?.locked || !game.audio?.music) {
    // No audio context until this user clicks the page: report, and start the preload on unlock.
    report("locked", { reason: "audio locked: this client has not clicked the page yet" });
    game.audio?.unlock?.then?.(() => { if (_client === c && !c.released) runPreload(c, report); });
    return;
  }
  return runPreload(c, report);
}

async function runPreload(c, report) {
  let lastDone = -1;
  report("loading", { progress: { filesDone: 0, filesTotal: null } });
  c.holding = true;
  let r;
  try {
    r = await preloadAdaptiveScore(c.score, c.baseUrl, { hold: true, onProgress: (p) => {
      if (p.phase !== "progress" || p.filesDone === lastDone) return;
      lastDone = p.filesDone;
      if (_client === c) report("loading", { progress: { filesDone: p.filesDone, filesTotal: p.filesTotal } });
    } });
  } catch (e) {
    r = { state: "failed", files: [{ name: "(preload)", ok: false, reason: String(e?.message || e) }], ms: 0 };
  }
  if (_client !== c) return;   // ended / superseded while loading (clientRelease already dropped the hold)
  // (released because the track already started: still report, so the GM table shows this client became ready)
  if (r.state === "locked") { report("locked", { reason: "audio locked" }); return; }
  report(r.state, { ms: r.ms, reason: r.state === "failed" ? failReason(r) : null });
  maybeReleaseOnStart(c);
}

/** The gate's track is already playing on this client (e.g. a late joiner): its Sound holds the score; drop ours soon. */
function maybeReleaseOnStart(c) {
  if (!c || c.released || !c.soundUuid || c.startTimer) return;
  let doc = null;
  try { doc = globalThis.fromUuidSync?.(c.soundUuid) ?? null; } catch { doc = null; }
  if (!doc?.playing) return;
  c.startTimer = setTimeout(() => clientRelease(c, "track started"), READY_GATE_CONFIG.releaseAfterStartMs);
}

function clientRelease(c, why) {
  if (!c || c.released) return;
  c.released = true;
  clearTimeout(c.safety); clearTimeout(c.startTimer);
  if (c.holding) { try { releaseAdaptiveScore(c.score, c.baseUrl); } catch { /* ignore */ } }
  console.log(TAG, `client hold released (${why}) for gate ${c.gateId}`);
}

function clientEnd({ gateId } = {}) {
  if (!_client || _client.gateId !== gateId) return;
  clientRelease(_client, "gate ended");
  _client = null;
}

// ---------------------------------------------------------------------------------------------------------------
// Director helpers (GM)

/** The PlaylistSound playBattleBgm would play for `name` (first match across playlists), if it is adaptive; else null. */
export function findAdaptiveBgmSound(name) {
  try {
    const n = String(name ?? "").trim();
    if (!n) return null;
    for (const pl of (game.playlists ?? [])) {
      const snd = pl.sounds?.getName?.(n);
      if (snd) return adaptiveSpecOf(snd) ? snd : null;
    }
  } catch (e) { console.warn(TAG, "findAdaptiveBgmSound threw", e); }
  return null;
}

/** GM: open (or join) the gate for this adaptive PlaylistSound and wait for every connected client. Never rejects. */
export function awaitAdaptiveBgmReady(playlistSound, opts = {}) {
  try {
    const spec = adaptiveSpecOf(playlistSound);
    if (!spec || !isGM()) return Promise.resolve(null);
    beginGate({ ...spec, soundUuid: playlistSound.uuid ?? null, name: playlistSound.name ?? null });
    return awaitAllReady(opts).catch((e) => { console.warn(TAG, "wait threw", e); return null; });
  } catch (e) {
    console.warn(TAG, "awaitAdaptiveBgmReady threw", e);
    return Promise.resolve(null);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Early download (2026-12-12): a client on the Nidhogg battle scene fetches the stems' bytes before the battle starts, so the
// 20 s ready gate does not have to carry 63 MB x every client. Bytes only (no decoding: that is ~400 MB of AudioBuffers); the
// battle's preload (loader.js) joins the in-flight / finished download. Kept for the session after leaving the scene (63 MB).
export const PREFETCH_SCENE_NAME = "The Great Seal";
export const PREFETCH_BUTTON_LABEL = "Start Nidhogg Battle";
export const PREFETCH_TRACK_NAME = "DRG_Nidhogg";
/** Pure: is this the scene whose GM button starts the Nidhogg battle (the scene flag label, else the scene's name)? */
export function isNidhoggBattleScene(scene) {
  if (!scene) return false;
  const label = scene.flags?.[MODULE_ID]?.gmEventButton?.label;
  if (typeof label === "string" && label.trim() === PREFETCH_BUTTON_LABEL) return true;
  return String(scene.name ?? "").trim() === PREFETCH_SCENE_NAME;
}
const _prefetched = new Set();
/** Start the early download when `scene` is the battle scene. Never throws; returns the promise or null. */
export function prefetchForScene(scene, { find = findAdaptiveBgmSound, prefetch = prefetchAdaptiveScoreBytes } = {}) {
  try {
    if (!isNidhoggBattleScene(scene)) return null;
    const snd = find(PREFETCH_TRACK_NAME);
    const spec = snd ? adaptiveSpecOf(snd) : null;
    if (!spec) return null;
    const key = `${spec.score}|${normBase(spec.baseUrl)}`;
    if (_prefetched.has(key)) return null;   // one download per session (the bytes are shared, loader.js)
    _prefetched.add(key);
    return Promise.resolve(prefetch(spec.score, spec.baseUrl)).then((r) => {
      if (!r || r.failed) _prefetched.delete(key);   // a failed or partial prefetch may try again on the next visit
      return r;
    }, () => { _prefetched.delete(key); return null; });
  } catch { return null; }
}

// ---------------------------------------------------------------------------------------------------------------
// Registration
let _hooked = false;
export function initReadyGate() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;

  Hooks.on("userConnected", (user, connected) => { if (isGM()) onUserConnection(user, connected); });
  // Early stem download on the battle scene (every client, GM included). canvasReady also fires when the world loads on it.
  Hooks.on("canvasReady", (cv) => { prefetchForScene(cv?.scene ?? globalThis.canvas?.scene); });

  const onPlaying = (doc, playing) => {
    if (!doc?.uuid || typeof playing !== "boolean") return;
    // GM: the gate's track started / stopped.
    const g = _gate;
    if (g && !g.closed && g.soundUuid && doc.uuid === g.soundUuid) {
      if (playing) { g.started = true; emit(g); }
      else if (g.started) closeGate(g, "track stopped");
    }
    // Client: the gate's track started here -> its Sound holds the score; drop the gate hold.
    const c = _client;
    if (c && !c.released && playing && c.soundUuid && doc.uuid === c.soundUuid && !c.startTimer)
      c.startTimer = setTimeout(() => clientRelease(c, "track started"), READY_GATE_CONFIG.releaseAfterStartMs);
  };
  // Playlist#playSound / stopSound update the PARENT playlist ({sounds:[{_id, playing}]}): no updatePlaylistSound hook.
  Hooks.on("updatePlaylist", (playlist, changed) => {
    for (const s of (Array.isArray(changed?.sounds) ? changed.sounds : [])) {
      if (s && "playing" in s) onPlaying(playlist.sounds?.get?.(s._id), s.playing);
    }
  });
  Hooks.on("updatePlaylistSound", (doc, changed) => { if (changed && "playing" in changed) onPlaying(doc, changed.playing); });

  // Later state changes of the gate's score on this client (freed, a retry that failed / succeeded) are reported too.
  Hooks.on(STATE_HOOK, (r) => {
    const c = _client;
    if (!c || !r || r.scoreId !== c.score || normBase(r.baseUrl) !== c.baseUrl) return;
    if (c.state === "loading" || c.state === "locked") return;   // the preload in flight reports its own result
    if (!["ready", "failed", "freed"].includes(r.state)) return;
    c.lastExtra = { ms: r.ms, reason: r.state === "failed" ? failReason(r) : null };
    sendReport(c, r.state, c.lastExtra);
  });

  Hooks.once("ready", () => {
    try {
      if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
        _socket = socketlib.registerModule(MODULE_ID);
        _socket.register(A_PRELOAD, (spec) => { clientPreload(spec); });
        _socket.register(A_REPORT, (p) => { if (isGM()) onReport(p); });
        _socket.register(A_ASK, (p) => { if (isGM()) onAsk(p); });
        _socket.register(A_END, (p) => { clientEnd(p); });
        // A client that (re)connects mid-battle: ask the GM whether a gate is open.
        const ask = { userId: game.user?.id };
        if (isGM()) _socket.executeForOtherGMs?.(A_ASK, ask); else _socket.executeForAllGMs?.(A_ASK, ask);
      } else {
        console.warn(TAG, "socketlib unavailable: the ready gate only covers this client");
      }
    } catch (e) { console.warn(TAG, "socket registration failed", e); }

    prefetchForScene(globalThis.canvas?.scene);   // in case canvasReady already fired before this ready handler
    const gateApi = {
      prefetchForScene,
      readiness, awaitAllReady, startNow, beginGate, endGate, gateConfig: READY_GATE_CONFIG,
      findAdaptiveBgmSound, awaitAdaptiveBgmReady,
      _gateTest: { onReport, onUserConnection, onAsk, clientState: () => (_client ? { ..._client, safety: undefined, startTimer: undefined } : null), gate: () => _gate },
    };
    globalThis.FUCompanion = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    globalThis.FUCompanion.api.adaptiveBgm = Object.assign(globalThis.FUCompanion.api.adaptiveBgm || {}, gateApi);
    try {
      const mod = game.modules?.get?.(MODULE_ID);
      if (mod) { mod.api = mod.api || {}; mod.api.adaptiveBgm = globalThis.FUCompanion.api.adaptiveBgm; }
    } catch { /* ignore */ }
  });
}

initReadyGate();
