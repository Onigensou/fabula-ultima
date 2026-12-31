// Director per-client broadcast channel — zero-first-play-latency SFX (Web
// Audio) plus lightweight UI sync (sidebar collapse).
//
// Why the Web Audio path: the battle preloader warms audio through Foundry's
// AudioHelper, but Sequencer's `.sound()` uses its OWN loader, so a cue played
// that way still paid a full fetch + decode on its first use (the audible
// "delay the first time a SFX plays"). This module instead fetches the FULL
// file once (a plain 200 GET, NOT a Range request — which also dodges the
// Forge `.wav` 206 `ERR_CONTENT_DECODING_FAILED` decode bug), decodes it to an
// AudioBuffer, and caches it. Subsequent plays are instant.
//
// Cross-client model: each client owns its own warmed buffer cache (the boot
// warm in director-boot runs on EVERY client). The GM-side director calls
// `broadcastSfx`, which plays the cue locally AND tells every other client to
// play it from THEIR cache via socketlib. So a battle SFX lands on all screens
// with no per-cue audio streamed over the socket. Same split the cut-in and
// round banner already use for their visuals.
//
// Autoplay caveat: a browser tab that has had ZERO user interaction keeps its
// AudioContext suspended (autoplay policy). We `resume()` on every play, so any
// client whose user has clicked the page at all (joining Foundry involves
// clicks) will hear cues; a totally-idle spectator tab may stay silent until
// its first interaction. This matches the round banner's behavior.

import { log, warn } from "./logger.js";
import { createBurstGuard } from "./sfx-burst-guard.js";

const MODULE_ID = "fabula-ultima-companion";
const ACTION_SFX = "FU_DIRECTOR_SFX_PLAY";
const ACTION_SIDEBAR_COLLAPSE = "FU_DIRECTOR_SIDEBAR_COLLAPSE";

let _socket = null;

const _audio = { ctx: null, buffers: new Map(), pending: new Map() };

// Refocus burst cap (sfx-burst-guard.js): for 1 s after a hidden window is shown again, at most 2 cues start in
// any 50 ms. Work that waited on a frame while hidden resumes all at once, and its sounds would stack into one
// loud hit. The per-run rule in pseudo-animation/run-staleness.js drops most of those; this catches the rest.
const _burst = createBurstGuard();
try {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") _burst.onShown(); });
} catch { /* non-browser (tests) */ }

function ctx() {
  if (!_audio.ctx) {
    _audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return _audio.ctx;
}

// Fetch (full 200) → decode → cache. De-dupes concurrent decodes of the same
// URL via the `pending` map so a preload + a racing first-play share one fetch.
function decode(url) {
  if (_audio.buffers.has(url)) return Promise.resolve(_audio.buffers.get(url));
  if (_audio.pending.has(url)) return _audio.pending.get(url);
  const p = (async () => {
    // `cache: "reload"` forces a fresh full GET (200), never a cached 206.
    const resp = await fetch(url, { cache: "reload" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const buf = await ctx().decodeAudioData((await resp.arrayBuffer()).slice(0));
    _audio.buffers.set(url, buf);
    _audio.pending.delete(url);
    return buf;
  })();
  _audio.pending.set(url, p);
  // On failure, drop the pending entry so a later attempt can retry.
  p.catch(() => _audio.pending.delete(url));
  return p;
}

// Decode + cache a batch up front (call at battle start while the curtain is
// up). decodeAudioData works on a suspended context, so this is safe before
// the first user-gesture resume. Never rejects — a bad URL just logs.
export async function preloadSfx(urls = []) {
  const list = Array.from(new Set((urls ?? []).filter(Boolean)));
  if (!list.length) return;
  await Promise.allSettled(
    list.map((u) => decode(u).catch((e) => warn(`preloadSfx: decode failed for ${u}`, e)))
  );
  log(`preloadSfx: warmed ${_audio.buffers.size}/${list.length} cue(s)`);
}

// Play a cue. Instant if preloaded; otherwise decodes on demand (only that
// first uncached play pays the cost). Fire-and-forget, never throws.
// Returns a handle whose stop() cuts the cue (also before it has started, if
// it was still decoding) — for a cut that has to silence what is ringing — and
// whose fadeOut(seconds) fades it out and then stops it.
// Optional `opts` (none = the plain graph, no filter node, as always):
//   rate     playbackRate (pitch and speed together)
//   lowpass  { from, to, over }  a lowpass (Q 0.7) at `from` Hz, sweeping to `to` over `over` s
//   fade     { at, until }  seconds after the source's REAL start: full level until `at`, then to silence at `until`
//            (scheduled inside the start callback, so a late decode still fades at the right point of the sound)
//   offset   seconds into the sample to start from
//   maxLateMs  if the buffer is not ready within this many ms of the call, do NOT play (opts.onSkip(lateMs) runs instead)
//   onStart  (lateMs) called when the source really starts; lateMs = ms from this call to that start
export function playSfx(url, vol = 0.6, opts = {}) {
  const handle = {
    stopped: false, src: null, gain: null,
    stop() { this.stopped = true; try { this.src?.stop(); } catch { /* not started / ended */ } },
    fadeOut(seconds = 0.15) {
      if (this.stopped) return;
      this.stopped = true;
      try {
        const g = this.gain, c = _audio.ctx;
        if (!this.src || !g || !c) return;
        const s = Math.max(0.01, Number(seconds) || 0.15), now = c.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + s);
        this.src.stop(now + s + 0.02);
      } catch { /* not started / ended */ }
    },
  };
  try {
    if (!url) return handle;
    const c = ctx();
    if (c.state === "suspended") { c.resume().catch(() => {}); }
    const o = opts ?? {};
    const tCall = (globalThis.performance?.now?.() ?? Date.now());
    const start = (buf) => {
      if (handle.stopped) return;
      const lateMs = (globalThis.performance?.now?.() ?? Date.now()) - tCall;
      if (o.maxLateMs != null && lateMs > o.maxLateMs) {
        handle.stopped = true;
        try { o.onSkip?.(lateMs); } catch { /* caller hook */ }
        return;
      }
      if (!_burst.allow()) { handle.stopped = true; return; }
      const src = c.createBufferSource();
      handle.src = src;
      const gain = c.createGain();
      handle.gain = gain;
      gain.gain.value = vol;
      src.buffer = buf;
      let filter = null;
      if (o.rate > 0) src.playbackRate.value = o.rate;
      if (o.lowpass) {
        filter = c.createBiquadFilter();
        filter.type = "lowpass"; filter.Q.value = 0.7;
        filter.frequency.value = Number(o.lowpass.from) || 20000;
      }
      if (filter) src.connect(filter).connect(gain).connect(FUVolume.out(c));
      else src.connect(gain).connect(FUVolume.out(c));
      // Release the graph edge once the cue finishes. Without this every play
      // leaves a GainNode wired to destination until GC, and a rapid-fire UI
      // (the level-up window's cursor cue on every hover) piles up enough of
      // them to trigger GC pauses mid-interaction. Purely a cleanup — it runs
      // after playback ends and changes nothing audible.
      src.onended = () => { try { src.disconnect(); filter?.disconnect(); gain.disconnect(); } catch { /* already gone */ } };
      const t0 = c.currentTime;
      if (filter && o.lowpass.to != null && o.lowpass.over > 0) {
        filter.frequency.setValueAtTime(Number(o.lowpass.from) || 20000, t0);
        filter.frequency.exponentialRampToValueAtTime(Math.max(10, Number(o.lowpass.to)), t0 + o.lowpass.over);
      }
      if (o.fade && o.fade.until > (o.fade.at ?? 0)) {
        const at = Math.max(0, Number(o.fade.at) || 0), until = Number(o.fade.until);
        gain.gain.setValueAtTime(vol, t0 + at);
        gain.gain.exponentialRampToValueAtTime(Math.max(1e-5, vol * 1e-4), t0 + until);   // -80 dB, as the listening page
        gain.gain.setValueAtTime(0, t0 + until);
      }
      const off = Math.max(0, Number(o.offset) || 0);
      if (off > 0) src.start(0, Math.min(off, Math.max(0, (buf.duration || off) - 0.001)));
      else src.start(0);
      try { o.onStart?.(lateMs); } catch { /* caller hook */ }
    };
    const cached = _audio.buffers.get(url);
    if (cached) start(cached);
    else decode(url).then(start).catch((e) => { warn(`playSfx: ${url} failed`, e); try { o.onError?.(e); } catch { /* caller hook */ } });
  } catch (e) {
    warn("playSfx threw", e);
    try { opts?.onError?.(e); } catch { /* caller hook */ }
  }
  return handle;
}

// ── Cross-client broadcast channel ────────────────────────────────────────

// Register the socket on EVERY client (call once at boot, after socketlib is
// up). Idempotent: socketlib.registerModule returns the module's shared socket,
// so coexisting with the cut-in / round-banner registrations is fine.
/**
 * A BED: a sound that runs under an effect, its volume driven every frame by the effect's own envelope (fade in,
 * fade out), looping when the file is shorter than the bed. `offset` (s) starts it part-way in, so a bed joined late
 * (a client that came in mid-effect) is where it would be. Returns { setVolume(v), stop() }; never throws.
 */
export function playBed(url, { vol = 0, offset = 0, loop = true } = {}) {
  const handle = {
    stopped: false, src: null, gain: null, vol: Math.max(0, Number(vol) || 0),
    setVolume(v) { this.vol = Math.max(0, Number(v) || 0); try { if (this.gain) this.gain.gain.value = this.vol; } catch { /* gone */ } },
    stop() { this.stopped = true; try { this.src?.stop(); } catch { /* not started / ended */ } },
  };
  try {
    if (!url) return handle;
    const c = ctx();
    if (c.state === "suspended") { c.resume().catch(() => {}); }
    const start = (buf) => {
      if (handle.stopped) return;
      const src = c.createBufferSource(), gain = c.createGain();
      handle.src = src; handle.gain = gain;
      gain.gain.value = handle.vol;
      src.buffer = buf; src.loop = !!loop;
      src.connect(gain).connect(FUVolume.out(c));
      src.onended = () => { try { src.disconnect(); gain.disconnect(); } catch { /* already gone */ } };
      const d = buf.duration || 1, off = Math.max(0, Number(offset) || 0);
      src.start(0, loop ? off % d : Math.min(off, d));
    };
    const cached = _audio.buffers.get(url);
    if (cached) start(cached);
    else decode(url).then(start).catch((e) => warn(`playBed: ${url} failed`, e));
  } catch (e) {
    warn("playBed threw", e);
  }
  return handle;
}

export function initDirectorSfx() {
  try {
    if (typeof socketlib === "undefined" || !game.modules.get("socketlib")?.active) {
      warn("director-sfx: socketlib unavailable — SFX/sidebar stay local-only");
      return;
    }
    _socket = socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION_SFX, ({ url, vol } = {}) => playSfx(url, vol));
    _socket.register(ACTION_SIDEBAR_COLLAPSE, collapseSidebarLocal);
    log("director-sfx: socket registered");
  } catch (e) {
    warn("director-sfx: init failed", e);
  }
}

// Play a cue on THIS client + every other client (each from its own warmed
// cache). Use this from the GM-side director for any cue that should be heard
// on all screens. Falls back to local-only if the socket isn't up.
export function broadcastSfx(url, vol = 0.6) {
  playSfx(url, vol);
  try { _socket?.executeForOthers?.(ACTION_SFX, { url, vol }); }
  catch (e) { warn("broadcastSfx: executeForOthers failed", e); }
}

// ── Sidebar collapse (UI sync) ────────────────────────────────────────────

export function collapseSidebarLocal() {
  try { ui.sidebar?.collapse?.(); }
  catch (e) { warn("collapseSidebarLocal threw", e); }
}

// Collapse the Foundry sidebar on THIS client + every other client. Fired at
// the battle-start transition so the battlefield gets the full screen for
// everyone.
export function collapseSidebarAllClients() {
  collapseSidebarLocal();
  try { _socket?.executeForOthers?.(ACTION_SIDEBAR_COLLAPSE); }
  catch (e) { warn("collapseSidebarAllClients: executeForOthers failed", e); }
}
