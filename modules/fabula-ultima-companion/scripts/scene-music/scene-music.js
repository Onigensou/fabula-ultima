// ============================================================================
// Scene Music — the active scene's music, by place and time of day.
//
// Mystery of Mistilteinn: the town streets play one theme by day and another
// at night; each building plays its own. Which scene plays what is world data
// (content/music.json, see scene-music-core.js), keyed by the scene's
// flags.<mod>.locationCode, so a rebuilt scene keeps its music.
//
// The acting GM reconciles when the active scene changes, when the clock moves
// (fuTimeChanged), when an event ends and when a battle ends:
//   • the wanted sound already playing → nothing (street to street keeps the
//     same theme going, no restart);
//   • otherwise every other music-channel sound stops (its fade applies) and
//     the wanted one plays.
// It leaves things alone while an event runs (cutscenes pick their own music),
// while a battle runs, while the party sleeps at camp (the rest jingle owns the
// music), and on any scene the map does not list. Environment-channel sounds
// (ambience such as River) are never touched.
//
// Only active when FU.GameProfile.feature("sceneMusic"). Dragonslayer: inert.
// API: FU.SceneMusic.{ reconcile(), wanted(), content, reloadContent() }
// ============================================================================

import * as Core from "./scene-music-core.js";
import { isActingGM } from "../advancement/advancement-net.js";
import { battleActive } from "../battle-director/battle-focus.js";

const MOD = "fabula-ultima-companion";
const TAG = "[ONI][SceneMusic]";
const log = (...a) => console.log(TAG, ...a);
const warn = (...a) => console.warn(TAG, ...a);

const S = { enabled: false, content: null, timer: null, busy: false, pending: null };

const enabled = () => !!globalThis.FU?.GameProfile?.feature?.("sceneMusic");
const period = () => { try { return globalThis.FU?.Time?.state?.()?.period ?? "morning"; } catch { return "morning"; } };
const channelOf = (s) => s?.channel || s?.parent?.channel || "music";

function eventRunning() {
  try { return (globalThis.oni?.EventSystem?.Flow?.state?.running?.size ?? 0) > 0; } catch { return false; }
}
function sleeping() {
  const C = globalThis.CampSystem;
  try { return !!C?.PHASE && C.State?.getPhase?.() === C.PHASE.SLEEPING; } catch { return false; }
}

const isTitle = (scene = game.scenes?.active) => scene?.flags?.[MOD]?.oniFabula?.general?.sceneMode === "title";

function findSound(name) {
  for (const p of game.playlists ?? []) {
    const s = p.sounds.getName(name);
    if (s && channelOf(s) === "music") return s;
  }
  return null;
}

/** The sound the active scene wants now, or null (not listed / no content). */
function wanted(scene = game.scenes?.active) {
  if (!S.content || !scene) return null;
  return Core.wantedTrack(S.content, scene.flags?.[MOD]?.locationCode, period());
}

async function reconcile(reason = "", fromPeriod = null) {
  if (!S.enabled || !S.content || !isActingGM()) return;
  if (S.busy) { schedule(reason, 300, fromPeriod); return; }
  if (eventRunning() || battleActive() || sleeping()) return;
  // The title screen plays its own theme (title-stage.js, outside the playlists): a field
  // track still playing from the last scene would sound under it (Oni 12-27). Stop them.
  if (isTitle()) {
    const playing = [];
    for (const p of game.playlists) for (const s of p.sounds) if (s.playing && channelOf(s) === "music") playing.push(s);
    if (!playing.length) return;
    S.busy = true;
    try { for (const s of playing) await s.update({ playing: false }); log(`${reason || "reconcile"}: title screen, stopped ${playing.map((s) => s.name).join(", ")}`); }
    catch (e) { warn("title stop failed:", e); }
    finally { S.busy = false; }
    return;
  }
  const name = wanted();
  if (!name) return;
  // A clock change only matters when it changes the track. The camp rest moves the
  // clock to morning while its jingle plays and resumes the music itself afterwards.
  if (reason === "time" && fromPeriod) {
    const before = Core.wantedTrack(S.content, game.scenes.active?.flags?.[MOD]?.locationCode, fromPeriod);
    if (before === name) return;
  }
  const target = findSound(name);
  if (!target) { warn(`no music sound named "${name}" (scene ${game.scenes.active?.name})`); return; }
  const others = [];
  for (const p of game.playlists) for (const s of p.sounds) if (s.playing && s !== target && channelOf(s) === "music") others.push(s);
  if (target.playing && !others.length) return;
  S.busy = true;
  try {
    for (const s of others) await s.update({ playing: false });
    if (!target.playing) await target.parent.playSound(target);
    log(`${reason || "reconcile"}: ${game.scenes.active?.name} -> "${name}"${others.length ? ` (stopped ${others.map((s) => s.name).join(", ")})` : ""}`);
  } catch (e) {
    warn("reconcile failed:", e);
  } finally {
    S.busy = false;
  }
}

/** Debounced: scene activation, clock and event hooks often fire together. */
function schedule(reason, ms = 400, fromPeriod = null) {
  // Calls folding into one run: any non-time reason means a full reconcile; two time
  // changes keep the earlier starting period.
  const prev = S.pending;
  if (prev && prev.reason !== "time") { reason = prev.reason; fromPeriod = null; }
  else if (prev && reason === "time") fromPeriod = prev.fromPeriod ?? fromPeriod;
  S.pending = { reason, fromPeriod: reason === "time" ? fromPeriod : null };
  clearTimeout(S.timer);
  S.timer = setTimeout(() => { const p = S.pending; S.pending = null; reconcile(p.reason, p.fromPeriod); }, ms);
}

async function loadContent() {
  const url = `worlds/${game.world.id}/content/music.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    S.content = await r.json();
    const problems = Core.lint(S.content, [...game.playlists].flatMap((p) => p.sounds.map((s) => s.name)));
    log(`content loaded: ${Object.keys(S.content.scenes ?? {}).length} scenes`);
    for (const p of problems) warn(p);
  } catch (e) {
    warn(`no ${url} (${e.message}); scene music off`);
    S.content = null;
  }
}

const API = {
  core: Core,
  get enabled() { return S.enabled; },
  get content() { return S.content; },
  wanted: (scene) => wanted(scene),
  reconcile: () => reconcile("manual"),
  reloadContent: loadContent,
};
globalThis.FU = globalThis.FU ?? {};
globalThis.FU.SceneMusic = API;

Hooks.once("ready", async () => {
  S.enabled = enabled();
  if (!S.enabled) return;
  await loadContent();
  schedule("ready", 1500);
});

Hooks.on("updateScene", (scene, change) => { if (S.enabled && change?.active === true) schedule("scene"); });
Hooks.on("canvasReady", () => { if (S.enabled) schedule("canvas"); });
Hooks.on("fuTimeChanged", (info) => { if (S.enabled) schedule("time", 400, info?.from?.period ?? null); });
Hooks.on("fuTimeReady", () => { if (S.enabled) schedule("time-ready"); });
Hooks.on("oniEventExecuteDone", () => { if (S.enabled) schedule("event-done", 600); });
Hooks.on("fuBattleFocusChanged", (on) => { if (S.enabled && !on) schedule("battle-end", 1500); });
