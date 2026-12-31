/**
 * [ONI][PseudoAnim] Listener (Foundry VTT v12)
 * - Boots on every client
 * - Listens for socket events on "module.fabula-ultima-companion"
 * - Plays pseudo animations locally on each client
 *
 * DESIGN:
 * - Dynamic mode: payload provides `scriptSource` (JS string) executed on each client.
 * - Optional mode: payload provides `scriptId` (looked up in REGISTRY).
 *
 * SECURITY NOTE (intentional design choice):
 * - `scriptSource` executes code. Only do this if you trust the sender/scripts in your module.
 * - We do NOT pass `game` into the dynamic function by default.
 */

import { buildOni } from "../anim-studio/oni-helpers.js";
import { frameMeter } from "../action-animation/animation-stage.js";
import { sweepAllowed, scopedPixi, sweepWhenUnused } from "./texture-sweep.js";
import { isMoveScriptId, beginMoveRun } from "./move-run-tracker.js";
import { createRunStaleness } from "./run-staleness.js";
import { installTokenMeshAfterlife } from "./token-mesh-afterlife.js";

// A token deleted mid-show keeps a readable (invisible) mesh, so a script still
// holding it does not throw (token-mesh-afterlife.js).
installTokenMeshAfterlife();

// A pseudo script runs on EVERY client, so a Sequencer call inside it must play
// only here. Sequencer's default is to also push to every other client, which
// (everyone running the same script) stacked one copy per connected client on
// every screen: N impact videos decoding at once, N hit sounds at N x volume.
// Scripts see this as their `Sequence`; play() is forced local.
// With `isStale` (run-staleness.js), every `.sound()` section gets a playIf that skips it once the window was
// hidden mid-run: Sequencer checks playIf when the section starts, so a Sequence played from a branch that sat
// parked while hidden plays its visuals but not its stale sound.
function makeLocalSequence(isStale = null) {
  return function LocalSequence(...args) {
    const seq = new globalThis.Sequence(...args);
    const play = seq.play;
    seq.play = function (opts = {}) { return play.call(this, { ...opts, local: true, remote: false }); };
    if (typeof isStale === "function" && typeof seq.sound === "function") {
      const sound = seq.sound;
      seq.sound = function (...a) {
        const section = sound.apply(this, a);
        try { section?.playIf?.(() => !isStale()); } catch { /* not a Sequencer section */ }
        return section;
      };
    }
    return seq;
  };
}

// The AudioHelper a pseudo script gets as `FAudioHelper`: the real one, except that a one-shot play() in a stale
// run is skipped. Returns a silent stand-in, since scripts may await play() and call stop()/fade() on the result.
// Looping sounds are left alone (a script that starts a loop also stops it).
function staleAwareAudio(audio, isStale) {
  if (!audio || typeof isStale !== "function") return audio;
  const silent = { playing: false, volume: 0, stop() {}, fade() { return Promise.resolve(); }, addEventListener() {}, removeEventListener() {} };
  return new Proxy(audio, {
    get(target, key) {
      if (key === "play") {
        return (data, ...rest) => {
          if (!data?.loop && isStale()) return Promise.resolve(silent);
          return target.play(data, ...rest);
        };
      }
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

(() => {
  const TAG = "[ONI][PseudoAnim][Listener]";
  const SOCKET_NS = "module.fabula-ultima-companion";
  const DEBUG = window.__ONI_PSEUDO_DEBUG__ ?? false;

  function log(...args) { if (DEBUG) console.log(TAG, ...args); }
  function warn(...args) { console.warn(TAG, ...args); }
  function err(...args) { console.error(TAG, ...args); }

  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  // Optional registry (empty by default). You can add presets later if you want.
  const REGISTRY = {};

  // Dedupe guard: prevents double-play on same client (local + socket, or accidental echo)
  globalThis.__ONI_PSEUDO_SEEN_RUNIDS__ ??= new Set();

  // ---------------------------------------------------------------------------
  // Dynamic Script Runner (scriptSource)
  // ---------------------------------------------------------------------------
  async function runDynamicScript(scriptSource, ctx) {
    if (typeof scriptSource !== "string" || !scriptSource.trim()) {
      throw new Error("scriptSource is empty or not a string.");
    }

    // We compile a function that runs an async IIFE containing the scriptSource.
    // The script can use: ctx, canvas, PIXI, AudioHelper, loadTexture, fromUuid,
    // wait, foundry, and `oni` (the Anim Studio helper library — screen-lock,
    // token clone/hide, whiteout, screenshake, sfx, fireDone, …).
    //
    // NOTE: We intentionally do NOT pass `game` here by default.
    // If you need it later, you can add it explicitly as a parameter.
    //
    // `oni` is ADDITIVE: pre-existing scripts don't reference it and are
    // unaffected. New scripts opt in. oni resources auto-dispose after the
    // inner async IIFE resolves (so a script that forgets to clean up still
    // leaves the stage at baseline) — scripts wanting a lingering cosmetic tail
    // must `await` it before returning.
globalThis.__ONI_PSEUDO_FN_CACHE__ ??= new Map();

const cacheKey = scriptSource;
let fn = globalThis.__ONI_PSEUDO_FN_CACHE__.get(cacheKey);

if (!fn) {
  fn = new Function(
    "ctx",
    "canvas",
    "PIXI",
    "FAudioHelper",
    "loadTexture",
    "fromUuid",
    "wait",
    "foundry",
    "oni",
    "Sequence",
    "Audio",   // follows the player's volume (shared/volume-link.js)
    `
    "use strict";
    return (async () => {
      ${scriptSource}
    })();
    `
  );

  globalThis.__ONI_PSEUDO_FN_CACHE__.set(cacheKey, fn);
}

// Hidden mid-run for long enough = the rest of this run's sounds are stale (run-staleness.js). Fed to oni.sfx,
// to the script's FAudioHelper and to its Sequence's sound sections.
const staleness = createRunStaleness();
const isStale = staleness.isStale;
const audio = staleAwareAudio(foundry?.audio?.AudioHelper ?? globalThis.AudioHelper, isStale);

// Build the per-run `oni` helper (snapshots the current stage; binds this
// run's caster/targets). Guarded so a helper-build failure can never break a
// legacy script that doesn't use it.
let oni = null;
try {
  oni = buildOni(ctx, { canvas, PIXI, FAudioHelper: audio, loadTexture, fromUuid, wait, foundry, isStale });
} catch (e) {
  warn("buildOni failed (continuing without helpers):", e);
}

const Seq = typeof globalThis.Sequence === "function" ? makeLocalSequence(isStale) : undefined;
const meter = frameMeter(`pseudo:${ctx?.msg?.scriptId ?? "?"}`);
// Textures the script makes from its own canvases / videos are freed once nothing shows them
// (texture-sweep.js: they used to stay in PIXI's cache for the session, one set per cast).
const made = new Set();
let pixi = PIXI;
if (sweepAllowed(scriptSource)) { try { pixi = scopedPixi(PIXI, made); } catch (e) { warn("texture sweep scope failed", e); } }
try {
  return await fn(ctx, canvas, pixi, audio, loadTexture, fromUuid, wait, foundry, oni, Seq, globalThis.FUVolume?.Audio ?? globalThis.Audio);
} finally {
  try { oni?.dispose?.(); } catch (e) { warn("oni.dispose threw", e); }
  staleness.dispose();
  meter.stop();
  if (made.size) sweepWhenUnused(made, { root: () => canvas?.app?.stage }).catch((e) => warn("texture sweep threw", e));
}
  }

  // ---------------------------------------------------------------------------
  // Helpers: resolve tokens from UUIDs
  // ---------------------------------------------------------------------------
  async function resolveTokenFromUuid(uuid) {
    if (!uuid) return null;

    const doc = await fromUuid(uuid);
    // doc might be TokenDocument (preferred), or something else.
    // The LIVE placeable on this canvas: a placeable Foundry has already
    // destroyed (redrawn or deleted since) is never handed to a script.
    const live = doc?.id ? canvas.tokens?.get(doc.id) ?? null : null;
    let tok = doc?.object ?? live ?? null;
    if (tok?.destroyed) tok = live && !live.destroyed ? live : null;
    return tok ?? null;
  }

  async function resolveTokensFromUuids(uuids) {
    const out = [];
    for (const u of (uuids ?? [])) {
      const tok = await resolveTokenFromUuid(u);
      if (tok) out.push(tok);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Socket Receiver (and local receiver entry point)
  // ---------------------------------------------------------------------------
  async function onSocketMessage(msg) {
    try {
      // Only handle our message type
      if (!msg || msg.type !== "oni.pseudo.play") return;

      // If this tab isn't the active one, drop the VFX. A hidden tab pauses
      // rAF and throttles timers, so accumulated animations would otherwise all
      // burst at once on refocus. Game state syncs separately; nothing to catch
      // up on. (See FUCompanion.api.vfxSuppressed.)
      if (globalThis.FUCompanion?.api?.vfxSuppressed?.()) return;

      const runId = msg.runId ?? "NO_RUNID";

      // Dedupe guard
      if (globalThis.__ONI_PSEUDO_SEEN_RUNIDS__.has(runId)) {
        warn(`SKIP (dedupe) runId=${runId} scriptId=${msg.scriptId}`);
        return;
      }
      globalThis.__ONI_PSEUDO_SEEN_RUNIDS__.add(runId);

      log(`RECV runId=${runId} scriptId=${msg.scriptId ?? "(none)"}`, msg);

      if (!canvas?.ready) {
        throw new Error("Canvas not ready on this client.");
      }

      // Resolve caster + targets
      const casterToken = await resolveTokenFromUuid(msg.casterTokenUuid);
      const targetTokens = await resolveTokensFromUuids(msg.targetTokenUuids);

      // Build context passed to the animation script
      const ctx = {
        runId,
        msg, // raw message for advanced needs
        casterToken,
        targetTokens,
        params: msg.params ?? {},
        meta: msg.meta ?? {},
      };

      // Dynamic script mode
      if (msg.scriptSource) {
        log(`RUN (dynamic) runId=${runId}`, { scriptBytes: msg.scriptSource.length });
        // A move-engine run is listed while it plays, so the director waits for its last frame (move-run-tracker.js).
        const endRun = isMoveScriptId(msg.scriptId) ? beginMoveRun(runId, msg.casterTokenUuid) : null;
        try { await runDynamicScript(msg.scriptSource, ctx); }
        finally { endRun?.(); }
        log(`DONE (dynamic) runId=${runId}`);
        return;
      }

      // Optional registry fallback mode
      const scriptId = msg.scriptId;
      const scriptFn = scriptId ? REGISTRY[scriptId] : null;
      if (!scriptFn) {
        throw new Error(
          `No scriptSource provided and unknown scriptId="${scriptId}". ` +
          `Either include msg.scriptSource or register msg.scriptId in REGISTRY.`
        );
      }

      await scriptFn(ctx);
      log(`DONE runId=${runId} scriptId=${scriptId}`);

    } catch (e) {
      err("Socket playback error:", e);
    }
  }

  Hooks.once("ready", () => {
    // Listen for broadcasts from other clients
    game.socket.on(SOCKET_NS, onSocketMessage);

    // Expose local entry point so broadcaster can run it locally (no socket echo)
    game.ONI ??= {};
    game.ONI.pseudo ??= {};
    game.ONI.pseudo._receive = onSocketMessage;

    log("Listener ready. Dynamic scriptSource enabled. Registry keys:", Object.keys(REGISTRY));
  });

})();
