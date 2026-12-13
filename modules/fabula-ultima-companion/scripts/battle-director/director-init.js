// Director-owned BattleInit pipeline.
//
// Replaces the legacy BattleInit Manager pipeline (gate, resolver, transition,
// layout, spawner, preload, entrance, initiator, unleash, record). The legacy
// Battle Prompt UI still creates the payload — everything past that confirm
// click is director-native code that uses only Foundry native APIs and the
// documented public `FUCompanion.api.animationCache` for the curtain.
//
// Pipeline order:
//   1. Suppress legacy listeners (early — before any combat hooks fire)
//   2. Raise curtain (black screen)
//   3. Resolve encounter from payload (manual / fixed / random)
//   4. Resolve party members from payload.party.members
//   5. Activate battle scene
//   6. Compute layout (party right / enemies left, matches legacy positions)
//   7. Spawn tokens hidden (alpha=0) at layout positions
//   8. Build preload URL list + preload assets across clients
//   9. Drop curtain (now everything's preloaded — clean reveal)
//   10. Entrance animation (staggered fade-in)
//   11. Create Combat doc, add combatants, roll initiative, startCombat
//
// Every token we spawn is flagged with
// flags.fabula-ultima-companion.directorSpawned = true so cleanup on battle
// end can find and remove them.

import { log, warn, err } from "./logger.js";
import { stageOf, hasStageRect, restViewFor, settleRestFraming } from "./director-camera.js";
import { buildDirectorCombat } from "./director-combat.js";
import { DIRECTOR_STATIC_URLS, playBattleStartTransition, playBattleBgm, primeBattleBgm, stopBattleBgm, preloadDirectorSfx } from "./director-vfx.js";
import { preloadDirectorCutins } from "./director-cutin.js";
import { playSfx } from "./director-sfx.js";
import { playBattleStartBanner } from "./director-round-banner.js";
import { planConflictEventIntro } from "../conflict-event/conflict-event-panel.js";
import { showBattleLoader, hideBattleLoader } from "./director-battle-loader.js";
import { beginBattleShatter, battleTransitionMode, releaseActiveShatters } from "../battle-transition/shatter-broadcast.js";
import { buildDirectorHud, hudPartyActorIds, isHudPartyMember } from "./director-player-hud.js";
import { extractAnimationUrlsFromActors } from "./director-animation.js";
import {
  playDescentLocal,
  buildDescentPayload,
  entranceStyleFromFlags,
  entranceQueuedFromFlags,
  planEntrance,
  DEFAULT_ENTRANCE_STYLE,
} from "./boss-entrance-fx.js";
import { pWait, shouldRender, hasOtherViewers } from "./presentation-clock.js";
import { GATHER_STYLES } from "./gather-styles.js";
import { playGatherLocal } from "./gather-entrance-fx.js";
import { PIXEL_ENTRANCE_STYLES } from "./pixel-entrance-styles.js";
import { playPixelEntranceLocal, isPixelEntranceStyle } from "./pixel-entrance-fx.js";
import {
  PARTY_ENTRANCE_STYLES,
  partyEntranceStyleFromFlags,
  rollPartyOutcome,
  partyEntranceSpanMs,
} from "./party-entrance-styles.js";
import { playPartyEntranceLocal, preparePartyEntrance } from "./party-entrance-fx.js";
import { applyOpeningShotLocal, swingBackOpeningShot } from "./battle-opening-shot.js";
import { pickBattleOpening } from "./battle-opening-styles.js";
import { presentBattleOpening } from "./battle-opening.js";
import { SimMode } from "./sim/sim-mode.js";
import { resolveGuestRoster, ensureGuestPassive } from "../guest-roster/guest-roster-core.js";
import { planEnemies, planEnemyJoin, planParty, placeSupport, REF_W, REF_H, GIANT_H } from "./formation.js";
import { isNpcActor } from "./status-classifier.js";
import { resolvePreset, buildCamera, buildProjector, floorDepth, battlerScaleAt } from "./battle-stage-3d-rules.js";
import { readBattleStand, applyBattleStand, BASE_SPOT_FLAG } from "./battle-stand.js";
import { keepNameFor, stampKeepName, applyKeepNamePre, enforceKeptNames, readKeepName } from "./spawn-keep-name.js";

const MODULE_ID = "fabula-ultima-companion";
const FLAG_NS = MODULE_ID;
const FLAG_DIRECTOR_SPAWNED = "directorSpawned";

// ─── Helpers ───────────────────────────────────────────────────────────

// Presentation dwell — zero while hidden. All three uses are cinematic timing
// (entrance fade delay, dash stagger, post-curtain settle); the first two sit
// inside playEntranceAnimation, which a hidden window skips outright.
const wait = pWait;
// Pause between the battle-start transition clearing and the entrance.
const ENTRANCE_BEAT_MS = 900;
// After the camera swings back from the opening shot (3D-camera scenes only),
// a short held beat on the battle view before the enemies enter, so their
// entrances do not start while it is still settling (user ask 2026-10-31).
const SWING_SETTLE_MS = 300;

async function safeFromUuid(uuid) {
  if (!uuid) return null;
  try { return await fromUuid(uuid); }
  catch (e) { warn("fromUuid failed", uuid, e); return null; }
}

async function resolveScene(uuid) {
  const doc = await safeFromUuid(uuid);
  return doc?.documentName === "Scene" ? doc : null;
}

async function resolveActor(uuidOrName) {
  if (!uuidOrName) return null;
  // Try UUID first
  if (String(uuidOrName).includes(".")) {
    const doc = await safeFromUuid(uuidOrName);
    if (doc?.documentName === "Actor") return doc;
  }
  // Fall back to name lookup
  const a = game.actors?.getName?.(uuidOrName);
  return a ?? null;
}

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function lerpPoint(p1, p2, t) { return { x: lerp(p1.x, p2.x, t), y: lerp(p1.y, p2.y, t) }; }

// Distribute `count` points evenly between top and bottom on a line.
function distributeOnLine(top, bottom, count) {
  if (count <= 0) return [];
  if (count === 1) return [lerpPoint(top, bottom, 0.5)];
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    out.push(lerpPoint(top, bottom, t));
  }
  return out;
}

// Wait for `canvasReady` (with timeout) so subsequent token operations have
// a canvas. Returns true if fired, false on timeout.
function waitForCanvasReady(timeoutMs = 8000) {
  if (canvas?.ready) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const id = Hooks.once("canvasReady", () => {
      if (done) return;
      done = true;
      resolve(true);
    });
    setTimeout(() => {
      if (done) return;
      done = true;
      try { Hooks.off("canvasReady", id); } catch {}
      resolve(false);
    }, timeoutMs);
  });
}

// ─── Curtain (public API) ──────────────────────────────────────────────

async function raiseCurtain() {
  const api = globalThis.FUCompanion?.api?.animationCache;
  if (!api?.raiseCurtain) { log("raiseCurtain: animationCache unavailable, skipping"); return; }
  try { await api.raiseCurtain({ broadcast: true }); log("Curtain raised"); }
  catch (e) { warn("raiseCurtain threw", e); }
}

async function dropCurtain() {
  const api = globalThis.FUCompanion?.api?.animationCache;
  if (!api?.dropCurtain) { log("dropCurtain: animationCache unavailable, skipping"); return; }
  // NOTE: `fadeOutMs` is TRANSMITTED in the broadcast (animation-asset-cache
  // emits it to every client), so it is NOT a local dwell to shorten — cutting
  // it on a hidden GM would change the curtain fade on everyone's screen.
  // Left at the authored value deliberately.
  try { await api.dropCurtain({ fadeOutMs: 600, broadcast: true }); log("Curtain dropped"); }
  catch (e) { warn("dropCurtain threw", e); }
}

// ─── Preload ───────────────────────────────────────────────────────────

async function preloadUrls(urls, { label = "director-preload" } = {}) {
  const api = globalThis.FUCompanion?.api?.animationCache;
  const list = Array.from(new Set((urls ?? []).filter(Boolean)));
  if (!list.length) { log("preload: no URLs"); return { ok: true, urls: 0, timedOut: false }; }
  if (!api?.prepareUrlsAcrossClients) {
    // Fallback to a local Foundry preload — at least the GM gets it cached.
    log(`preload: animationCache unavailable, falling back to local preload for ${list.length} URLs`);
    try {
      const TexLoader = globalThis.foundry?.canvas?.TextureLoader ?? globalThis.TextureLoader;
      if (TexLoader?.loader?.load) await TexLoader.loader.load(list);
    } catch (e) { warn("local preload failed", e); }
    return { ok: true, urls: list.length, timedOut: false, fallback: true };
  }
  try {
    log(`preload: ${list.length} URLs across clients`);
    // Pass the legacy's options shape so the API actually waits for client
    // ACKs before resolving (label / reason are used internally for logging
    // and timeout attribution). Returns { timedOut, ... }.
    //
    // Hard watchdog: in the single-GM ("no players") path the cache awaits its
    // local preloadMany with NO internal timeout, so one asset whose decode
    // never settles (a bad audio fetch, a CDN stall) would hang here forever —
    // and since the curtain only drops AFTER this resolves, the battle would be
    // stuck on a black screen. Race the whole thing against a wall-clock cap so
    // the curtain always drops; un-warmed assets just load on first use.
    const PRELOAD_WATCHDOG_MS = 20000;
    let watchdog;
    const timeout = new Promise((resolve) => {
      watchdog = setTimeout(() => resolve({ __watchdog: true }), PRELOAD_WATCHDOG_MS);
    });
    const result = await Promise.race([
      api.prepareUrlsAcrossClients(list, { label, reason: "director-init-preload" }),
      timeout,
    ]);
    clearTimeout(watchdog);
    if (result?.__watchdog) {
      warn(`preload: watchdog fired after ${PRELOAD_WATCHDOG_MS}ms — proceeding without full preload`);
      return { ok: true, urls: list.length, timedOut: true, watchdog: true };
    }
    if (result?.timedOut) {
      warn(`preload: timed out waiting for client ACKs (proceeding anyway)`);
    } else {
      log("preload: done");
    }
    return { ok: true, urls: list.length, timedOut: !!result?.timedOut, result };
  } catch (e) {
    warn("prepareUrlsAcrossClients threw — continuing without preload", e);
    return { ok: false, urls: list.length, error: String(e?.message ?? e) };
  }
}

// Build the full set of URLs to preload for a batch of TokenDocument records.
// Uses the public animationCache helpers when available — STATIC_BATTLE_URLS
// for the always-needed assets, extractAssetUrlsFromToken for per-token
// textures + sounds. Falls back to a basic texture.src scan otherwise.
async function buildPreloadUrls({ tokens, payload }) {
  const api = globalThis.FUCompanion?.api?.animationCache;
  const urls = new Set();

  // Static battle assets (curtain, dash SFX, etc.)
  if (api?.STATIC_BATTLE_URLS) {
    for (const u of api.STATIC_BATTLE_URLS) urls.add(u);
  }

  // Director's own runtime assets — Guard / Covered AE icons (Forge-vtt,
  // remote = slow first-fetch), Study VFX file, study sound. Preloading
  // these here means the first time the player uses Guard or Study mid-
  // battle there's no icon-fetch lag.
  for (const u of DIRECTOR_STATIC_URLS) urls.add(u);

  // Per-token textures + linked sounds
  // Yield to the event loop between tokens (once ~8 ms of scanning has built
  // up) so a cold first-battle scan does not land in one frame.
  // A single token with many items yields too (between items), so a slice stays near 8 ms.
  const slice = { start: performance.now() };
  for (const td of tokens) {
    if (performance.now() - slice.start > 8) {
      await new Promise((r) => setTimeout(r, 0));
      slice.start = performance.now();
    }
    if (api?.extractAssetUrlsFromTokenAsync) {
      try {
        for (const u of await api.extractAssetUrlsFromTokenAsync(td, { slice })) urls.add(u);
      } catch (e) { warn("extractAssetUrlsFromTokenAsync threw", e); }
    } else if (api?.extractAssetUrlsFromToken) {
      try {
        for (const u of api.extractAssetUrlsFromToken(td)) urls.add(u);
      } catch (e) { warn("extractAssetUrlsFromToken threw", e); }
    } else {
      const src = td.texture?.src ?? td.img;
      if (src) urls.add(src);
    }
  }

  // BGM (best-effort — the user's BGM is typically a sound name, not a URL,
  // so don't insist).
  const bgm = String(payload?.battleConfig?.bgm ?? "").trim();
  if (bgm && /^https?:\/\//.test(bgm)) urls.add(bgm);

  // Animation preload URLs declared on skill items (animation_preload_urls field).
  // Actors are derived from the token documents passed in — each td.actor gives
  // the linked world actor with its items collection.
  const actorDocs = tokens.map((t) => t.actor).filter(Boolean);
  for (const u of extractAnimationUrlsFromActors(actorDocs)) urls.add(u);

  // A party member's bespoke entrance draws extra art of theirs (base sprite,
  // walk / hurt / KO / crisis clips): warm those too.
  for (const actor of actorDocs) {
    const style = partyEntranceStyleFromFlags(actor.flags);
    for (const prop of (style ? PARTY_ENTRANCE_STYLES[style].clips ?? [] : [])) {
      const u = String(actor.system?.props?.[prop] ?? "").trim();
      if (u) urls.add(u);
    }
  }

  return Array.from(urls);
}

// ─── Battle stance: ensure WEBM/MP4 token textures auto-play and loop ──
//
// In this codebase the "battle stance animation" of an actor IS the actor's
// prototype token texture, when that texture is a WEBM/MP4. Foundry's PIXI
// pipeline normally plays + loops these automatically, but freshly-spawned
// tokens sometimes need a kick — especially when the texture was preloaded
// behind a curtain. This function walks the given tokens, finds any whose
// underlying resource is a video element, and forces play+loop on it.

async function ensureBattleStancePlaying(tokenDocs) {
  if (!Array.isArray(tokenDocs) || !tokenDocs.length) return;
  let started = 0, skipped = 0;
  for (const td of tokenDocs) {
    try {
      const placeable = canvas?.tokens?.get?.(td.id);
      if (!placeable) { skipped++; continue; }

      // Foundry can store the video on multiple objects depending on the
      // rendering pipeline; check the common ones.
      const candidates = [
        placeable.mesh?.texture,
        placeable.texture,
        placeable.icon?.texture,
      ].filter(Boolean);

      let videoEl = null;
      for (const tex of candidates) {
        const res = tex?.baseTexture?.resource ?? tex?.resource ?? null;
        const src = res?.source ?? res?.element ?? null;
        if (src && typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement) {
          videoEl = src;
          break;
        }
      }

      // Also check by extension on the document src as a hint
      if (!videoEl) {
        const srcStr = String(td.texture?.src ?? "").toLowerCase();
        const isVideo = /\.(webm|mp4|m4v|ogv)(\?|$)/.test(srcStr);
        if (!isVideo) { skipped++; continue; }
        // Texture not exposed as a video element yet (e.g. still loading).
        // Foundry will play it on next render — nothing to do here.
        skipped++;
        continue;
      }

      try {
        videoEl.muted = true;
        videoEl.loop = true;
        videoEl.playsInline = true;
        if (videoEl.paused) await videoEl.play().catch(() => {});
        started++;
      } catch (e) { warn("stance: video play failed for", td.id, e); }
    } catch (e) {
      warn("ensureBattleStancePlaying: per-token error", td?.id, e);
    }
  }
  if (started || skipped) log(`battle stance: ${started} video textures playing, ${skipped} skipped/static`);
}

// ─── Encounter resolution ──────────────────────────────────────────────
// Returns array of { actorUuid, name, source } — one entry per enemy slot.

async function drawTextFromTable(tableDoc) {
  if (!tableDoc) return "";
  try {
    const draw = await tableDoc.draw({ displayChat: false });
    const result = draw?.results?.[0];
    return String(result?.text ?? "").trim();
  } catch (e) {
    warn("table draw failed", tableDoc?.name, e);
    return "";
  }
}

function isRandomKeyword(s) { return String(s ?? "").trim().toLowerCase() === "random"; }

async function resolveEncounter(payload) {
  const plan = payload?.encounterPlan ?? {};
  const battleType = String(payload?.battlePlan?.type ?? "default").toLowerCase();
  const mode = String(plan.mode ?? "manual").trim();
  const out = [];

  // A) Manual mode
  if (mode === "manual") {
    const picks = Array.isArray(plan.manualPicks) ? plan.manualPicks : [];
    for (const p of picks) {
      const name = String(p?.name ?? "").trim();
      const actor = p?.actorUuid
        ? await safeFromUuid(p.actorUuid)
        : (name ? game.actors?.getName?.(name) : null);
      if (!actor) { warn(`manual pick: actor not found for "${name}"`); continue; }
      const qty = Math.max(1, Number(p?.quantity ?? 1) | 0);
      for (let i = 0; i < qty; i++) {
        out.push({ actorUuid: actor.uuid, name: actor.name, source: "manual" });
      }
    }
    return out;
  }

  // B) Randomize (battleType === "random")
  if (battleType === "random") {
    const enemiesTable = await safeFromUuid(payload?.battleConfig?.enemiesTableUuid);
    if (!enemiesTable) { warn("randomize: enemiesTable not found"); return out; }
    const count = 3 + Math.floor(Math.random() * 3); // 3–5
    for (let i = 0; i < count; i++) {
      const text = await drawTextFromTable(enemiesTable);
      if (!text) continue;
      const actor = game.actors?.getName?.(text);
      if (!actor) { warn(`random draw: actor "${text}" not found`); continue; }
      out.push({ actorUuid: actor.uuid, name: actor.name, source: "enemiesTable" });
    }
    return out;
  }

  // C) Fixed encounter (default/boss): roll encounter table, parse comma list
  if (mode === "rollEncounterTable" || mode === "rollRevealTable" || battleType === "default" || battleType === "boss") {
    const encounterTable = await safeFromUuid(payload?.battleConfig?.encounterTableUuid);
    if (!encounterTable) { warn("fixed encounter: encounterTable not found"); return out; }
    const text = await drawTextFromTable(encounterTable);
    if (!text) { warn("fixed encounter: empty draw"); return out; }
    const slots = text.split(",").map((s) => s.trim()).filter(Boolean);
    const enemiesTable = await safeFromUuid(payload?.battleConfig?.enemiesTableUuid);
    for (const slot of slots) {
      let actor;
      if (isRandomKeyword(slot)) {
        if (!enemiesTable) { warn("encounter slot 'Random' but no enemiesTable"); continue; }
        const sub = await drawTextFromTable(enemiesTable);
        actor = sub ? game.actors?.getName?.(sub) : null;
        if (actor) out.push({ actorUuid: actor.uuid, name: actor.name, source: "enemiesTable:random" });
        else warn(`encounter Random draw: actor "${sub}" not found`);
      } else {
        actor = game.actors?.getName?.(slot);
        if (actor) out.push({ actorUuid: actor.uuid, name: actor.name, source: "encounterTable" });
        else warn(`encounter slot actor not found: "${slot}"`);
      }
    }
    return out;
  }

  warn(`encounter resolve: unknown mode "${mode}" + battleType "${battleType}"`);
  return out;
}

// ─── Party resolution ──────────────────────────────────────────────────
// Returns array of { actorUuid, actorId, name, slot, img, isGuest }.
//
// `payload.party.members` is the DB roster (member_id_1..4), resolved upstream
// by whichever entry point launched the battle — the Battle Prompt macro, the
// Test Battle tool, a battle-end follow-up, the sim. GUESTS are merged in here,
// at the one place every one of those paths funnels through, rather than in
// each launcher: a guest is a property of the campaign, so a battle that starts
// from the follow-up path should field the same guests as one from the prompt.
//
// Guests take slots after the real party (GUEST_SLOT_BASE) so ordering, and the
// spawn layout that reads it, put them behind the PCs.

// Exported so the sim orders its guest clones identically instead of re-typing
// the number (it builds its own member list and never calls resolveGuestMembers).
export const GUEST_SLOT_BASE = 90;

async function resolveGuestMembers(alreadyPresent) {
  // A sim must never reach the LIVE guest actor: it clones the party precisely so
  // a run cannot mutate real documents, and this function resolves real ones.
  //
  // That used to mean guests sat sims out entirely — which made guest behaviour
  // the one thing a sim could not exercise. It no longer does: `sim-run` clones
  // the deployed roster itself and passes the clones in as ordinary members
  // carrying `isGuest`, which resolveParty honours. So the guests still arrive,
  // and this path stays disabled so the live actor is never added ALONGSIDE its
  // own clone.
  if (SimMode.stripsPresentation) return [];   // a WATCHED sim runs on the real party: real guests

  let roster = [];
  try { roster = await resolveGuestRoster({ activeOnly: true }); }
  catch (e) { warn("guest roster resolve failed — continuing without guests", e); return []; }

  const out = [];
  for (const [i, g] of roster.entries()) {
    if (!g?.actorUuid) continue;
    if (alreadyPresent.has(g.actorId)) continue;   // also a real party member
    // Re-assert the Guest passive on the way in. Untargetability used to ride a
    // persistent actor FLAG and could not drift; it now rides a derived AE that
    // only a roster interaction repairs. Without this, an AE deleted or disabled
    // between sessions (effects panel, actor re-import, a rewind restore
    // replaying a pre-AE snapshot) deploys a guest that is targetable AND still
    // undefeatable — an unkillable damage sponge, a state the old flag could
    // never reach. Battle start is the last point where we still own the guest
    // list, so it is the right place to make the guarantee.
    await ensureGuestPassive(g.actor);
    out.push({
      actorUuid: g.actorUuid,
      actorId: g.actorId,
      name: g.name,
      slot: GUEST_SLOT_BASE + i,
      img: g.img ?? null,
      isGuest: true,
    });
  }
  if (out.length) log(`Guests joining: ${out.map((g) => g.name).join(", ")}`);
  return out;
}

async function resolveParty(payload) {
  const members = Array.isArray(payload?.party?.members) ? payload.party.members : [];
  const out = [];
  const seen = new Set();
  for (const m of members) {
    if (!m?.actorUuid) { warn("party member has no actorUuid", m); continue; }
    out.push({
      actorUuid: m.actorUuid,
      actorId: m.actorId,
      name: m.name,
      slot: m.slot ?? 99,
      img: m.img ?? null,
      isGuest: !!m.isGuest,
    });
    if (m.actorId) seen.add(m.actorId);
  }
  out.push(...(await resolveGuestMembers(seen)));
  // Stable order by slot
  out.sort((a, b) => Number(a.slot) - Number(b.slot));
  return out;
}

// ─── Layout ────────────────────────────────────────────────────────────
// Stage 1682x788 reference, grid ref 110. Anchors scale proportionally to
// the scene's STAGE rect via sx/sy in computeLayout, and are offset by the
// stage origin.
//
// The stage is NOT necessarily the scene. A v2 conflict scene is larger than
// its play area — the surplus is painted bleed the camera moves into — and it
// declares the play area with flags[NS].conflict.stage. A legacy scene has no
// flag, so its stage IS its full rect, sx/sy collapse to 1 and the origin to
// (0,0), and every anchor below lands exactly where it always has. See
// director-camera.js.
//
// Party on right: base anchors (1202, 162) → (1367, 492). The diagonal
// goes ~71%→81% across the scene width, mirroring the monster wedge on
// the left and leaving the center column clear of the action-card overlay
// (~320px wide, anchored to viewport center). The bottom of the column
// also leaves room on the left of each token for the upcoming reaction
// menu blades. User-tuned 2026-05-29 — see [[reaction-menu-on-token]].
//
// Enemies on left: base anchors (336, 197) → (274, 329), unchanged.
// Spacing scaled by ENEMY_SPREAD = 1.80 around the midpoint.

const PARTY_OFFSET_X = 0;
const PARTY_OFFSET_Y = 0;    // bases ARE the final positions; no offset
const ENEMY_OFFSET_X = 0;
const ENEMY_OFFSET_Y = 82;   // legacy enemy column drop (kept as-is)
const ENEMY_SPREAD = 1.80;

function scaleSegmentAroundMidpoint(a, b, scale) {
  const mid = lerpPoint(a, b, 0.5);
  return {
    top: lerpPoint(mid, a, scale),
    bottom: lerpPoint(mid, b, scale),
  };
}

function computeLayout({ party, enemies, scene }) {
  const stage = stageOf(scene);
  const grid = scene?.grid?.size ?? 110;

  // Scale all reference points relative to the assumed 1682x788 base, then
  // translate into canvas space by the stage origin. On a legacy scene the
  // stage is the whole rect, so this is scale 1 / offset 0 — identity.
  const sx = stage.w / 1682;
  const sy = stage.h / 788;
  const scaledPoint = (x, y) => ({ x: stage.x + x * sx, y: stage.y + y * sy });

  // Base reference points. Party diagonal sits on the right side of the
  // scene (action-card-clear, menu-room-clear); enemy column on the left.
  const partyTopBase    = scaledPoint(1202, 162);
  const partyBottomBase = scaledPoint(1367, 492);
  const enemyTopBase    = scaledPoint(336,  197);
  const enemyBottomBase = scaledPoint(274,  329);

  const partyTop    = { x: partyTopBase.x + PARTY_OFFSET_X * sx,    y: partyTopBase.y + PARTY_OFFSET_Y * sy };
  const partyBottom = { x: partyBottomBase.x + PARTY_OFFSET_X * sx, y: partyBottomBase.y + PARTY_OFFSET_Y * sy };
  const enemyTopRaw    = { x: enemyTopBase.x + ENEMY_OFFSET_X * sx,    y: enemyTopBase.y + ENEMY_OFFSET_Y * sy };
  const enemyBottomRaw = { x: enemyBottomBase.x + ENEMY_OFFSET_X * sx, y: enemyBottomBase.y + ENEMY_OFFSET_Y * sy };

  // Apply ENEMY_SPREAD so the enemy column visually spreads further apart,
  // matching the look the legacy ships with.
  const enemySeg = scaleSegmentAroundMidpoint(enemyTopRaw, enemyBottomRaw, ENEMY_SPREAD);

  const partyPoints = distributeOnLine(partyTop, partyBottom, party.length);
  const enemyPoints = distributeOnLine(enemySeg.top, enemySeg.bottom, enemies.length);

  const partyLayout = party.map((p, i) => ({
    ...p,
    pos: partyPoints[i] ?? partyTop,
  }));
  const enemyLayout = enemies.map((e, i) => ({
    ...e,
    pos: enemyPoints[i] ?? enemySeg.top,
  }));

  return { partyLayout, enemyLayout, grid };
}

// ─── Formation (size-aware) ────────────────────────────────────────────
// formation.js plans in the 1682x788 reference stage from each unit's DRAWN
// sprite size and its name label; computeLayout above stays as the fallback
// (and the planner keeps its party diagonal exactly). See formation.js for the
// enemy picker and the party Support row.

const LABEL_ROW_H = 41;   // npc-status-strip label: status row + shield/name row
const LABEL_CHAR_W = 8.3; // 15px Signika 600, .03em spacing

// The battle token data for an actor: its prototype with the sprite_battle swap.
function battleTokenData(actor) {
  const td = actor?.prototypeToken?.toObject?.() ?? {};
  const battleSprite = String(actor?.system?.props?.sprite_battle ?? "").trim();
  if (battleSprite) td.texture = { ...(td.texture ?? {}), src: battleSprite };
  return td;
}

// Drawn sprite size in canvas px: the texture fitted into the token box the
// way Foundry fits it, times the token scale. Grid box × scale when the
// texture can't be read.
async function drawnSize(td, grid) {
  const bw = (td.width ?? 1) * grid, bh = (td.height ?? 1) * grid;
  const sx = Math.abs(Number(td.texture?.scaleX) || 1), sy = Math.abs(Number(td.texture?.scaleY) || 1);
  let iw = 0, ih = 0;
  try {
    const tex = td.texture?.src ? await loadTexture(td.texture.src) : null;
    const src = tex?.baseTexture?.resource?.source;
    iw = Number(src?.videoWidth || tex?.width) || 0;
    ih = Number(src?.videoHeight || tex?.height) || 0;
  } catch { /* fall back to the grid box */ }
  if (!(iw > 0 && ih > 0)) return { w: bw * sx, h: bh * sy };
  const fit = td.texture?.fit ?? "contain";
  if (fit === "fill") return { w: bw * sx, h: bh * sy };
  const f = fit === "cover" ? Math.max(bw / iw, bh / ih)
    : fit === "width" ? bw / iw
      : fit === "height" ? bh / ih
        : Math.min(bw / iw, bh / ih);
  return { w: iw * f * sx, h: ih * f * sy };
}

// A formation unit (reference-stage px) for an actor about to spawn or a live token.
async function formationUnit({ key, actor, td, scene, kind, caster = null }) {
  const stage = stageOf(scene), grid = scene?.grid?.size ?? 110;
  const kx = stage.w / REF_W, ky = stage.h / REF_H;
  const size = await drawnSize(td, grid);
  const props = actor?.system?.props ?? {};
  const name = String(td.name ?? actor?.name ?? "");
  const labelled = isNpcActor(actor);
  const shield = Number(props.shield_value) > 0;
  return {
    key,
    w: size.w / kx,
    h: size.h / ky,
    fh: ((td.height ?? 1) * grid) / 2 / ky,   // centre to feet (token box bottom: where depth is read)
    lw: labelled ? Math.max(name.length * LABEL_CHAR_W + (shield ? 22 : 0), 60) / kx : 0,
    lh: labelled ? LABEL_ROW_H / ky : 0,
    kind,
    rank: String(props.npc_rank ?? "").trim().toLowerCase(),
    caster,
  };
}
function refToCanvas(scene, p) {
  const s = stageOf(scene);
  return { x: s.x + p.x * (s.w / REF_W), y: s.y + p.y * (s.h / REF_H) };
}
function canvasToRef(scene, p) {
  const s = stageOf(scene);
  return { x: (p.x - s.x) / (s.w / REF_W), y: (p.y - s.y) / (s.h / REF_H) };
}

// Distance from the painted camera of feet standing on a reference-stage row,
// for scenes whose backdrop has a 3D model (the same projector the 3D camera
// uses), else null. formation.js spaces the party line evenly on the ground with it.
function groundDepthFor(scene) {
  try {
    const cfg = resolvePreset(scene?.background?.src);
    if (!cfg?.stage3d) return null;
    const ref = { x: 0, y: 0, w: REF_W, h: REF_H };
    const P = buildProjector(cfg, buildCamera(cfg, ref, (scene?.grid?.size ?? 110) * (REF_H / stageOf(scene).h)), ref);
    return P ? (row) => floorDepth(row, P) : null;
  } catch (e) {
    warn("formation: no ground depth for this scene", e);
    return null;
  }
}

// computeLayout, with formation.js placing the enemies (picker) and the
// party's guests (Support row). `formation` = an encounter override
// ("line" | "columns"); anything else lets the picker choose.
async function computeLayoutSized({ party, enemies, scene, formation = null }) {
  const legacy = computeLayout({ party, enemies, scene });
  if (SimMode.stripsPresentation) return legacy;
  try {
    const out = { ...legacy };
    if (enemies.length) {
      const units = [];
      for (const [i, e] of enemies.entries()) {
        const actor = await resolveActor(e.actorUuid);
        if (!actor) throw new Error(`enemy ${e.actorUuid} not found`);
        units.push(await formationUnit({ key: `e${i}`, actor, td: battleTokenData(actor), scene, kind: "enemy" }));
      }
      if (units.some((u) => u.h > GIANT_H)) {
        log("formation: a giant sprite is in this fight — keeping the hand-tuned enemy layout");
      } else {
        const mode = formation === "line" || formation === "columns" ? formation : "auto";
        const plan = planEnemies(units, { mode });
        log(`formation: enemies → ${plan.pick} (${plan.why})`);
        out.enemyLayout = enemies.map((e, i) => ({ ...e, pos: refToCanvas(scene, plan.pos[`e${i}`]) }));
      }
    }
    const guests = party.filter((m) => m.isGuest);
    // The planner places the party when there are guests to fit in, and on a
    // scene with a ground model (the line spaced evenly on the ground).
    const depth = groundDepthFor(scene);
    if (party.length && (guests.length || depth)) {
      const members = party.filter((m) => !m.isGuest);
      const pcs = [], extras = [];
      for (const [i, m] of party.entries()) {
        const actor = await resolveActor(m.actorUuid);
        if (!actor) throw new Error(`party member ${m.actorUuid} not found`);
        const u = await formationUnit({ key: `p${i}`, actor, td: battleTokenData(actor), scene, kind: m.isGuest ? "guest" : "pc" });
        (m.isGuest ? extras : pcs).push(u);
      }
      const pos = planParty(pcs, extras, { depth });
      if (extras.some((u) => !pos[u.key])) throw new Error("no clean support-row spot for a guest");
      out.partyLayout = party.map((m, i) => ({ ...m, pos: refToCanvas(scene, pos[`p${i}`]) }));
      log(`formation: party → ${members.length} on the line${depth ? " (even on the ground)" : ""}, ${guests.length} guest(s) in the support row`);
    }
    return out;
  } catch (e) {
    warn("formation planner failed — using the legacy layout", e);
    return legacy;
  }
}

// A placer for creatures joining a LIVE battle on one side (formation.js).
// Enemies: Hybrid — extend the line, else a free spot touching no one, else the
// whole side slides into a new formation; an anchored (caster-front) summon
// stays as near its caster as it can and never moves anyone. Party: the Support
// row, behind the PC line, in the gap nearest the caster. place() returns a
// canvas centre, or null so the caller keeps its grid fallback.
async function liveFormation(scene, disposition, { anchor = null, casterTokenId = null } = {}) {
  if (SimMode.stripsPresentation) return null;
  try {
    const grid = scene.grid?.size ?? 100;
    // Only units in the fight: director-spawned or a combatant. Scenery tokens
    // (a test dummy left on the scene) must never be counted or moved by a re-form.
    const inFight = (t) => !!t.flags?.[FLAG_NS]?.[FLAG_DIRECTOR_SPAWNED]
      || !!game.combat?.combatants?.some?.((c) => c.tokenId === t.id);
    // A summon_hidden token (alpha 0, flag revealAfterAnim, skill-effects.js) is
    // already standing there, just not shown until its cinematic ends: it must
    // block its spot, or every copy of a multi-summon (3 Missile Fists, each
    // spawned on its own) lands on the same "nearest clean spot" (playtest 11-28).
    const pendingReveal = (t) => t.flags?.[FLAG_NS]?.revealAfterAnim === true;
    const live = (scene.tokens?.contents ?? []).filter((t) =>
      t.disposition === disposition && !t.hidden && ((t.alpha ?? 1) > 0.05 || pendingReveal(t)) && t.actor && inFight(t));
    const placed = [], current = {};
    for (const t of live) {
      const kind = disposition === -1 ? "enemy" : (isNpcActor(t.actor) ? "summon" : "pc");
      const u = await formationUnit({ key: t.id, actor: t.actor, td: t.toObject(), scene, kind });
      placed.push(u);
      current[t.id] = canvasToRef(scene, { x: t.x + ((t.width ?? 1) * grid) / 2, y: t.y + ((t.height ?? 1) * grid) / 2 });
    }
    if (placed.some((u) => u.h > GIANT_H)) return null;   // hand-tuned boss fight
    const anchorRef = anchor ? canvasToRef(scene, anchor) : null;
    const pcs = () => placed.filter((u) => u.kind === "pc").sort((a, b) => current[a.key].y - current[b.key].y);
    let casterKey = casterTokenId && current[casterTokenId] ? casterTokenId : null;
    if (!casterKey && anchorRef && disposition === 1) {
      let best = Infinity;
      for (const u of pcs()) {
        const d = Math.hypot(current[u.key].x - anchorRef.x, current[u.key].y - anchorRef.y);
        if (d < best) { best = d; casterKey = u.key; }
      }
    }
    let n = 0;
    return {
      async place(actor, td) {
        const key = `join${n++}`;
        const u = await formationUnit({ key, actor, td, scene, kind: disposition === -1 ? "enemy" : "summon", caster: casterKey });
        let p = null;
        if (disposition === -1) {
          const j = planEnemyJoin(placed, current, u, { anchor: anchorRef });
          if (j.reform) {
            const updates = placed.map((v) => {
              const t = scene.tokens.get(v.key), c = refToCanvas(scene, j.pos[v.key]);
              return { _id: v.key, x: Math.round(c.x - ((t?.width ?? 1) * grid) / 2), y: Math.round(c.y - ((t?.height ?? 1) * grid) / 2) };
            });
            await scene.updateEmbeddedDocuments("Token", updates, { animation: { duration: 700 } });
            for (const v of placed) current[v.key] = j.pos[v.key];
          }
          p = j.pos[key] ?? null;
          log(`formation: enemy joins — ${j.why}`);
        } else {
          const line = pcs();
          if (line.length) p = placeSupport(line, placed, current, u);
          log(`formation: party ally joins the support row${p ? "" : " — no clean spot, grid fallback"}`);
        }
        if (!p) return null;
        placed.push(u); current[key] = p;
        return refToCanvas(scene, p);
      },
    };
  } catch (e) {
    warn("formation: live placer failed — grid fallback", e);
    return null;
  }
}

// ─── Token spawn (hidden) ──────────────────────────────────────────────
// Returns the created TokenDocument array. Tokens are placed at the layout
// positions, with alpha = 0 so the entrance animation can fade them in.

// Should this spawn's token be LINKED to its actor?
//
// Normally: PCs linked, NPCs unlinked (an unlinked token gets a synthetic delta
// actor, so ten goblins off one sheet keep separate HP).
//
// A PERSISTENT SUMMON inverts that. Its Actor is not a shared sheet — it is a
// unique standing creature created for exactly one owner, with exactly one token
// at a time, and its state is meant to OUTLIVE the battle. Unlinked, every write
// during a fight (damage, MP, AEs) lands on the token delta and evaporates when
// `cleanupDirectorSpawnedTokens` deletes that token at battle end — measured
// 2026-09-06: 20 damage took the delta 53 -> 33 while the world Actor stayed 53,
// and the minion rejoined the next battle at full HP.
//
// The ACTOR itself carries the signal (`isPersistentSummon`), so both spawn paths
// get this for free and no caller has to remember to ask — including
// `reAddPersistentSummons`, which spawns through addCombatant.
function shouldLinkSpawnedToken(actor, disposition, proto) {
  try {
    if (actor?.flags?.[FLAG_NS]?.isPersistentSummon) return true;
  } catch { /* fall through to the normal rule */ }
  return disposition === 1 ? !!proto?.actorLink : false;
}

// Battle tokens show no Foundry / Bar Brawl resource bars: the director draws its
// own HP bar, and the stock ones floated over the field (on 2D spots under the 3D
// camera, and on enemies before they had faded in). Only the spawned token's own
// data changes; the actor's prototype keeps its bars for everywhere else.
function hideStockBars(td) {
  const NONE = CONST.TOKEN_DISPLAY_MODES.NONE;
  td.displayBars = NONE;
  const bars = td.flags?.barbrawl?.resourceBars;
  if (bars && typeof bars === "object") {
    const hidden = {};
    for (const [id, bar] of Object.entries(bars)) {
      hidden[id] = { ...(bar ?? {}), gmVisibility: NONE, ownerVisibility: NONE, otherVisibility: NONE };
    }
    td.flags = { ...td.flags, barbrawl: { ...td.flags.barbrawl, resourceBars: hidden } };
  }
  return td;
}

// An actor's own nudge to its formation spot (flags.<ns>.battleStand, see
// battle-stand.js): further back on the floor, scaled up by what the depth
// scale takes away there so it is drawn the size it was. Null = none.
function battleStandFor(actor, scene, centre, heightCells, gridSize, anchorY = 0.5) {
  const stand = readBattleStand(actor?.flags?.[FLAG_NS]?.battleStand);
  if (!stand) return null;
  const s = stageOf(scene);
  let factorAt = null;
  try {
    const cfg = resolvePreset(scene?.background?.src);
    if (cfg && cfg.strength > 0) {
      const cam = buildCamera(cfg, s, gridSize);
      const P = cfg.stage3d ? buildProjector(cfg, cam, s) : null;
      factorAt = (y) => battlerScaleAt(y, cam, P);
    }
  } catch (e) { warn("battleStand: no depth curve for this scene (position only)", e); }
  return applyBattleStand({ centre, stand, k: { x: s.w / REF_W, y: s.h / REF_H }, feetBelow: (heightCells * gridSize) / 2, factorAt, anchorY });
}

async function spawnTokensHidden({ scene, layout, disposition }) {
  if (!layout?.length) return [];
  const tokensData = [];
  for (const item of layout) {
    const actor = await resolveActor(item.actorUuid);
    if (!actor) { warn(`spawn: actor ${item.actorUuid} not found`); continue; }
    const proto = actor.prototypeToken;
    const td = proto?.toObject?.() ?? {};
    // Battle-ready sprite swap: if the actor declares a `sprite_battle`
    // (an animated _Battler loop, e.g. the PCs Hina/Keren/Blanche/Zarg),
    // spawn the battle token with that texture instead of the normal
    // prototype sprite. These tokens are director-spawned and despawned at
    // battle end (cleanupDirectorSpawnedTokens), so the "revert to normal"
    // is automatic — the overworld token keeps its standard sprite. The WEBM
    // is kicked to loop by ensureBattleStancePlaying below.
    const battleSprite = String(actor.system?.props?.sprite_battle ?? "").trim();
    if (battleSprite) {
      td.texture = { ...(td.texture ?? {}), src: battleSprite };
    }
    // Facing: sprites are authored left-facing. The party spawns on the RIGHT
    // (left-facing = toward the enemies, correct), but enemies spawn on the
    // LEFT, where left-facing points them AWAY from the party. Mirror enemy
    // tokens horizontally so they face toward the centre / the party.
    if (disposition === -1) {
      const baseSx = Math.abs(Number(td.texture?.scaleX) || 1) || 1;
      td.texture = { ...(td.texture ?? {}), scaleX: -baseSx };
    }
    const width = (td.width ?? 1);
    const height = (td.height ?? 1);
    const gridSize = scene.grid?.size ?? 100;
    let pos = item.pos;
    const anchorY = Number.isFinite(Number(td.texture?.anchorY)) ? Number(td.texture.anchorY) : 0.5;
    const stand = battleStandFor(actor, scene, pos, height, gridSize, anchorY);
    const baseSpot = stand ? { x: Math.round(pos.x), y: Math.round(pos.y) } : null;
    if (stand) {
      pos = stand.centre;
      if (stand.sizeK !== 1) {
        const k = stand.sizeK;
        td.texture = { ...(td.texture ?? {}), scaleX: (Number(td.texture?.scaleX) || 1) * k, scaleY: (Number(td.texture?.scaleY) || 1) * k, anchorY: stand.anchorY };
      }
      log(`battleStand: ${actor.name} at (${Math.round(pos.x)}, ${Math.round(pos.y)}), size x${stand.sizeK.toFixed(4)}, anchorY ${stand.anchorY.toFixed(4)}`);
    }
    // Layout positions are token CENTERS — convert to top-left for Foundry
    td.x = Math.round(pos.x - (width * gridSize) / 2);
    td.y = Math.round(pos.y - (height * gridSize) / 2);
    td.actorId = actor.id;
    td.actorLink = shouldLinkSpawnedToken(actor, disposition, proto); // PCs + persistent summons linked, other NPCs unlinked
    stampKeepName(td, FLAG_NS, keepNameFor(proto, td.actorLink)); // a unique (prototype Link Actor Data) keeps its name: no Token Mold letter
    td.disposition = disposition;
    td.hidden = false;
    td.alpha = 0; // start invisible — entrance animation fades in
    td.flags = { ...(td.flags ?? {}), [FLAG_NS]: { ...(td.flags?.[FLAG_NS] ?? {}), [FLAG_DIRECTOR_SPAWNED]: true, ...(baseSpot ? { [BASE_SPOT_FLAG]: baseSpot } : {}) } };
    hideStockBars(td);
    tokensData.push(td);
  }
  if (!tokensData.length) return [];
  log(`Spawning ${tokensData.length} ${disposition === 1 ? "party" : "enemy"} tokens (hidden)`);
  const created = await scene.createEmbeddedDocuments("Token", tokensData);
  await enforceKeptNames(created, FLAG_NS);
  return created;
}

// ─── Live (mid-battle) spawn ────────────────────────────────────────────
// Spawn a token for an actor onto a LIVE battle scene — visible immediately
// (alpha 1, no curtain/entrance), flagged directorSpawned so the normal
// end-of-battle sweep removes it. Used by the Test Battle dev tool to add /
// switch combatants on the fly. Placement is pragmatic: stack just below the
// lowest existing same-disposition token, or fall back to a side column.
// `anchor` (optional) = { x, y } token-CENTER coords to spawn around instead of
// the default battle-formation corner. Used for caster-relative summons ("in
// front of the caster"): the caller passes a point one cell toward screen centre
// from the summoner, and the formation fans onward toward centre from there.
// Placement first asks formation.js (liveFormation) for a clash-free spot and
// only falls back to the grid below when it has none. `casterTokenId` tells a
// party-side summon which PC it belongs to.
// `perToken` (optional) = an array aligned with actorUuids: [{ exactCenter?, tokenData? }], each token's own
// spot and data on top of the shared ones. `batch: true` creates every token in ONE Token create (one socket
// message, one round of create hooks on every client) instead of one create per token; a token data that brings
// its own `_id` keeps it (keepId), so the caller can find each token and pre-build ids that point at it.
// Default (batch false, no perToken) is the old path, unchanged.
export async function spawnLiveDirectorTokens({ scene, actorUuids, disposition, anchor = null, casterTokenId = null, exactCenter = null, tokenData = null, perToken = null, batch = false }) {
  if (!scene || !Array.isArray(actorUuids) || !actorUuids.length) return [];
  const grid = scene.grid?.size ?? 100;
  const step = grid * 1.15;
  const useAnchor = anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y);
  // Anchor mode: start at the caster-relative point and fan toward screen centre
  // (left-of-centre → fan right, right-of-centre → fan left). Formation mode:
  // the classic top-quarter corner (enemies left/fan-right, party right/fan-left).
  // Corner + bounds come from the STAGE, not the scene: on a v2 scene the
  // surplus canvas is bleed, and a token stacked into it would sit outside the
  // play area (and outside the stage walls). Legacy scenes have stage === rect.
  const stage = stageOf(scene);
  const baseX = useAnchor
    ? Math.round(anchor.x)
    : Math.round(stage.x + stage.w * (disposition === -1 ? 0.16 : 0.82));
  const baseY = useAnchor
    ? Math.round(anchor.y)
    : Math.round(stage.y + stage.h * 0.26);
  const dir = useAnchor
    ? (anchor.x <= stage.x + stage.w / 2 ? 1 : -1)
    : (disposition === -1 ? 1 : -1); // enemies fan right, party fans left

  // Occupied token CENTERS (every existing token + ones we place this call), so
  // we never drop a new token on top of another (which would make it look like
  // a "ghost" with no visible token). We scan ALL dispositions, not just our own:
  // caster-front summons spawn toward centre where the OTHER side may stand, so
  // enemy tokens must block cells too. (Formation slots sit far from the opposite
  // side, so including them there is harmless.) Scan a small grid for the first
  // free, in-bounds cell.
  const occupied = (scene.tokens?.contents ?? [])
    .map((t) => ({ x: t.x + ((t.width ?? 1) * grid) / 2, y: t.y + ((t.height ?? 1) * grid) / 2 }));
  const freeCell = () => {
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row < 8; row++) {
        const x = baseX + col * step * dir;
        const y = baseY + row * step;
        if (x < stage.x + grid || x > stage.x + stage.w - grid || y > stage.y + stage.h - grid) continue;
        if (occupied.some((o) => Math.abs(o.x - x) < grid * 0.7 && Math.abs(o.y - y) < grid * 0.7)) continue;
        return { x, y };
      }
    }
    return { x: baseX, y: Math.min(stage.y + stage.h - grid, baseY) };
  };

  const placer = await liveFormation(scene, disposition, { anchor: useAnchor ? anchor : null, casterTokenId });

  const out = [];
  const joins = [];
  const pending = [];   // batch: { td, joinStyle, actor }, created together after the loop
  for (let k = 0; k < actorUuids.length; k++) {
    const uuid = actorUuids[k];
    const own = Array.isArray(perToken) && perToken[k] && typeof perToken[k] === "object" ? perToken[k] : null;
    const actor = await resolveActor(uuid);
    if (!actor) { warn(`spawnLive: actor ${uuid} not found`); continue; }
    const proto = actor.prototypeToken;
    const td = proto?.toObject?.() ?? {};
    const battleSprite = String(actor.system?.props?.sprite_battle ?? "").trim();
    if (battleSprite) td.texture = { ...(td.texture ?? {}), src: battleSprite };
    // Deterministic facing by disposition (authored sprites are left-facing):
    // party faces LEFT toward the enemies (+|scaleX|), enemies are mirrored to
    // face RIGHT (-|scaleX|). Normalizing from |scaleX| — rather than only
    // mirroring enemies and leaving party as-authored — makes a token whose ACTOR
    // was authored for the OTHER side face the right way: a reanimated enemy now
    // fighting as a party ally inherits the enemy prototype's mirrored scaleX, so
    // the old "party = leave as-is" path left it facing right.
    {
      const baseSx = Math.abs(Number(td.texture?.scaleX) || 1) || 1;
      td.texture = { ...(td.texture ?? {}), scaleX: disposition === -1 ? -baseSx : baseSx };
    }
    const width = td.width ?? 1, height = td.height ?? 1;
    // `exactCenter`: the token stands on this point, occupied or not. A disguised
    // Fulgimite must appear exactly where its Crystal is standing.
    let center = own?.exactCenter ?? exactCenter ?? null;
    if (!center && placer) { try { center = await placer.place(actor, td); } catch (e) { warn("formation: place threw — grid fallback", e); } }
    if (!center) center = freeCell();
    occupied.push(center);
    td.x = Math.round(center.x - (width * grid) / 2);
    td.y = Math.round(center.y - (height * grid) / 2);
    td.actorId = actor.id;
    td.actorLink = shouldLinkSpawnedToken(actor, disposition, proto);
    stampKeepName(td, FLAG_NS, keepNameFor(proto, td.actorLink)); // see spawnTokensHidden
    td.disposition = disposition;
    td.hidden = false;
    // An actor with an entrance style arrives through it (a companion joining,
    // a summon appearing): spawn it invisible, play the style, then show it.
    // Everyone else appears at once, exactly as before.
    const joinStyle = SimMode.stripsPresentation ? DEFAULT_ENTRANCE_STYLE : entranceStyleFromFlags(actor.flags);
    td.alpha = joinStyle === DEFAULT_ENTRANCE_STYLE ? 1 : 0;
    td.flags = { ...(td.flags ?? {}), [FLAG_NS]: { ...(td.flags?.[FLAG_NS] ?? {}), [FLAG_DIRECTOR_SPAWNED]: true } };
    // `tokenData`: the caller's own look and flags, in the creation itself, so the token is
    // never drawn as the template first (a Soul Fragment is born hidden in its owner's art).
    if (tokenData && typeof tokenData === "object") foundry.utils.mergeObject(td, foundry.utils.deepClone(tokenData));
    if (own?.tokenData && typeof own.tokenData === "object") foundry.utils.mergeObject(td, foundry.utils.deepClone(own.tokenData));
    hideStockBars(td);
    if (batch) { pending.push({ td, joinStyle, actor }); continue; }
    const [created] = await scene.createEmbeddedDocuments("Token", [td]);
    if (created) {
      await enforceKeptNames([created], FLAG_NS);
      out.push(created);
      if (joinStyle !== DEFAULT_ENTRANCE_STYLE) {
        joins.push({ tokenId: created.id, style: joinStyle, queued: entranceQueuedFromFlags(actor.flags) });
      }
    }
  }
  if (pending.length) {
    const keepId = pending.some((p) => p.td._id);
    const created = await scene.createEmbeddedDocuments("Token", pending.map((p) => p.td), keepId ? { keepId: true } : {});
    await enforceKeptNamesBatch(scene, created ?? []);
    for (let k = 0; k < (created ?? []).length; k++) {
      const doc = created[k];
      if (!doc) continue;
      out.push(doc);
      const p = pending.find((q) => q.td._id && q.td._id === doc.id) ?? pending[k];
      if (p && p.joinStyle !== DEFAULT_ENTRANCE_STYLE) {
        joins.push({ tokenId: doc.id, style: p.joinStyle, queued: entranceQueuedFromFlags(p.actor.flags) });
      }
    }
  }
  if (joins.length) await playJoinEntrances(scene, joins);
  // Kick battle-stance loops on the freshly-spawned tokens (idempotent).
  try { await ensureBattleStancePlaying(out); } catch (_e) {}
  log(`spawnLive: spawned ${out.length} token(s) disposition=${disposition}`);
  return out;
}

// The batch path's kept-name safety net: the same check as enforceKeptNames, in ONE Token update
// for the whole batch (normally empty: the preCreateToken hook already restored every name).
async function enforceKeptNamesBatch(scene, created) {
  const fix = [];
  for (const t of created) {
    const keep = readKeepName(t, FLAG_NS);
    if (keep && t.name !== keep) fix.push({ _id: t.id, name: keep });
  }
  if (!fix.length) return 0;
  try { await scene.updateEmbeddedDocuments("Token", fix); } catch (e) { warn("spawnLive: kept-name fix failed", e); }
  return fix.length;
}

// ─── Entrance animation ────────────────────────────────────────────────
// Party "run in from the right": each player token is staged off-screen to
// the right of its final spot, then slides into place via Foundry's token
// animation — staggered top→bottom (Hina first … Zarg last). Ports the legacy
// party dash (DashA SFX, ~650px offset, ~650ms run). Enemies keep the simple
// staggered fade-in.

const PARTY_DASH_SFX_URL =
  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/DashA.wav";

const ROAR_BASE_URL = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const ROAR_BY_SPECIES = {
  BEAST:     "Monster1.ogg",
  CONSTRUCT: "Gundam.mp3",
  DEMON:     "Spook.mp3",
  ELEMENTAL: "Pollen.ogg",
  HUMANOID:  "Unsheathe.wav",
  MONSTER:   "Monster5.ogg",
  PLANT:     "Monster3.ogg",
  UNDEAD:    "Monster2.ogg",
};
const ROAR_FALLBACK_FILE = "Monster4.ogg";
const ROAR_VOLUME = 0.2;

// Pick a random roar URL from the set of spawned enemy token IDs, based on each
// enemy's actor species field. Mirrors the legacy Entrance Animation Listener.
//
// `preferIds` narrows the draw when some enemy is the reason the entrance is
// happening — a boss making a bespoke entrance should be the one you hear, not
// whichever mook the shuffle landed on. Falls back to the whole group when the
// preferred set yields nothing.
function pickEnemyRoarUrl(enemyTokenIds, preferIds = null) {
  const pick = (ids) => (ids ?? []).map((id) => canvas?.tokens?.get?.(id)).filter(Boolean);
  const preferred = preferIds?.length ? pick(preferIds) : [];
  const toks = preferred.length ? preferred : pick(enemyTokenIds);
  if (!toks.length) return ROAR_BASE_URL + ROAR_FALLBACK_FILE;
  const files = toks.map((tok) => {
    const s = String(tok.actor?.system?.props?.species ?? "").trim().toUpperCase();
    return ROAR_BY_SPECIES[s] ?? ROAR_FALLBACK_FILE;
  });
  const file = files[Math.floor(Math.random() * files.length)] ?? ROAR_FALLBACK_FILE;
  return ROAR_BASE_URL + file;
}

// ─── Enemy entrance styles ───────────────────────────────────────────────
//
// Enemies fade in. A boss may instead opt into a bespoke entrance by carrying
// an `entranceStyle` module flag naming a style in boss-entrance-fx.js:
//
//   actor.flags["fabula-ultima-companion"].entranceStyle = "shadowstorm"
//
// A flag rather than a `system.props` field on purpose: CSB prunes every prop
// its template does not declare, so a props-homed opt-in would need a template
// change (which world-export cannot carry) and would silently vanish on the
// next sheet re-stamp. Flags survive both.
//
// Anything without the flag — i.e. every enemy in the world today — resolves to
// "fade" and runs exactly the code it ran before this table existed.
// The read itself is pure and lives in boss-entrance-fx (covered bare in
// boss-entrance-fx.test.mjs); this only resolves the token to its actor.
function entranceStyleFor(tokenId) {
  try {
    return entranceStyleFromFlags(canvas?.tokens?.get?.(tokenId)?.actor?.flags);
  } catch { return DEFAULT_ENTRANCE_STYLE; }
}

// `entranceQueue` (same flag namespace): this enemy's entrance waits its turn
// and plays alone. Set from Token Config → Appearance → Battle Entrance.
function entranceQueuedFor(tokenId) {
  try {
    return entranceQueuedFromFlags(canvas?.tokens?.get?.(tokenId)?.actor?.flags);
  } catch { return false; }
}

// Return the unique set of roar URLs for a batch of spawned enemy TokenDocuments
// so they can be added to the preload list (preloaded behind the curtain).
function buildEnemyRoarUrls(enemyTokenDocs) {
  const urls = new Set();
  for (const td of (enemyTokenDocs ?? [])) {
    const actor = td.actor ?? game.actors?.get?.(td.actorId);
    const s = String(actor?.system?.props?.species ?? "").trim().toUpperCase();
    urls.add(ROAR_BASE_URL + (ROAR_BY_SPECIES[s] ?? ROAR_FALLBACK_FILE));
  }
  if (!urls.size) urls.add(ROAR_BASE_URL + ROAR_FALLBACK_FILE);
  return Array.from(urls);
}

const ENTRANCE_MODULE_ID = "fabula-ultima-companion";
const ACTION_ENTRANCE = "FU_DIRECTOR_ENTRANCE_PLAY";
const ACTION_JOIN = "FU_DIRECTOR_JOIN_PLAY";
const ACTION_OPENING = "FU_DIRECTOR_OPENING_SHOT";
let _entranceSocket = null;

// Register the entrance socket on EVERY client (call once at boot). Lets the
// GM-side director tell each client to run the run-in dash + enemy fade on its
// OWN canvas, so players see the entrance MOTION — not just the end state.
export function initDirectorEntrance() {
  // GM side: a unique boss (prototype Link Actor Data) keeps its name on its UNLINKED battle token; Token Mold would letter it.
  // Registered after Token Mold's own preCreateToken, and enforceKeptNames after the create is the safety net.
  try { if (game.user?.isGM) Hooks.on("preCreateToken", (doc) => { try { applyKeepNamePre(doc, FLAG_NS); } catch { /* leave the name */ } }); } catch { /* no hooks yet */ }
  try {
    if (typeof socketlib === "undefined" || !game.modules.get("socketlib")?.active) {
      warn("director-entrance: socketlib unavailable — entrance stays GM-local");
      return;
    }
    _entranceSocket = socketlib.registerModule(ENTRANCE_MODULE_ID);
    _entranceSocket.register(ACTION_ENTRANCE, playEntranceLocal);
    _entranceSocket.register(ACTION_JOIN, playJoinLocal);
    _entranceSocket.register(ACTION_OPENING, applyOpeningShotLocal);
    log("director-entrance: socket registered");
  } catch (e) {
    warn("director-entrance: init failed", e);
  }
}

// CLIENT-SIDE entrance renderer — runs on EACH client against its own canvas.
// Party run in from the right (eased PIXI sprite copies), then enemies fade in.
//
// Reveal is LOCAL (mesh alpha) on every client — players have no token-doc
// write permission, and the GM persists the durable alpha:1 separately (see
// playEntranceAnimation). The token docs stay at alpha 0 for the whole dash, so
// the real tokens never flash in mid-run on any client. No-ops gracefully if
// the tokens aren't on this client's active scene (e.g. a player who hasn't
// followed to the battle scene yet — they get the persisted alpha later).
// A creature with a 3D rig (creature-rig/rig-api.js) plays its rig's entrance beat — Nidhogg roars — the
// moment its token shows. LOCAL (the entrance already runs on every client) and never awaited, so no
// entrance gets longer. Reached through the global so a rig that fails to load cannot touch the entrance.
// The rig API plays it once per token, so a style that falls back to a fade cannot roar twice.
function rigEntranceBeat(tokenId) {
  try { globalThis.FUCompanion?.api?.creatureRig?.entrance?.(tokenId)?.catch?.(() => {}); } catch {}
}

async function playEntranceLocal({ partyTokenIds = [], enemyTokenIds = [], partyOutcomes = {} } = {}) {
  const FADE_MS = 600;
  const PER_TOKEN_STAGGER_MS = 90;

  // Party run-in tuning.
  const DASH_MS = 520;          // slide duration (matches the approved preview)
  const DASH_STAGGER_MS = 120;  // per-actor offset, top→bottom ("a bit")
  // easeOutExpo — fast in, hard deceleration into the spot (chosen via the
  // run-in test button). Applied via an rAF tween on PIXI sprite copies, NOT
  // Foundry's native token movement (which ignores custom easing → renders
  // linear). This is the legacy party-dash approach.
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

  const getP = (id) => canvas?.tokens?.get?.(id) ?? null;

  // Enemy local fade-in (visual only; the GM persists the doc alpha at the end).
  function fadeIn(id, delay) {
    return new Promise(async (resolve) => {
      await wait(delay);
      const placeable = getP(id);
      if (!placeable) { resolve(); return; }
      // the roar's breath-in plays under the fade, so its jaw snap lands just after he is fully in
      rigEntranceBeat(id);
      const start = performance.now();
      function tick(now) {
        const t = Math.min(1, (now - start) / FADE_MS);
        if (placeable && !placeable.destroyed) {
          try { placeable.alpha = t; } catch {}
          try { if (placeable.mesh) placeable.mesh.alpha = t; } catch {}
        }
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
  }

  // ── Party: run in from the right, staggered top→bottom ──
  // Animate cheap PIXI sprite copies (not the real tokens) so we get a proper
  // eased dash — Foundry's native token movement renders linear. The real
  // tokens stay hidden (alpha 0) at their final spots and are revealed (LOCAL
  // mesh alpha) once the copies arrive, then the copies are destroyed.
  async function dashInParty() {
    const placeables = partyTokenIds.map(getP).filter(Boolean);
    // A member with a bespoke party entrance (party-entrance-styles.js) plays
    // it instead of the dash, in the same top→bottom slot. It reveals its own
    // token; the dash reveals everyone else's.
    const styled = new Map();
    for (const tok of placeables) {
      const st = partyEntranceStyleFromFlags(tok.actor?.flags);
      if (st) styled.set(tok.id, st);
    }
    for (const [id, st] of styled) preparePartyEntrance(id, st);
    const revealLocal = () => {
      for (const id of partyTokenIds) {
        if (styled.has(id)) continue;
        const p = getP(id);
        if (p && !p.destroyed) {
          try { p.alpha = 1; } catch {}
          try { if (p.mesh) p.mesh.alpha = 1; } catch {}
        }
      }
    };
    if (!placeables.length) { revealLocal(); return; }

    // Top → bottom (Hina first … Zarg last): one stagger slot each, dashers
    // and styled members alike.
    const slot = new Map([...placeables].sort((a, b) => a.center.y - b.center.y).map((t, i) => [t.id, i]));
    const styledRuns = [...styled].map(([id, style]) => (async () => {
      await wait((slot.get(id) ?? 0) * DASH_STAGGER_MS);
      await playPartyEntranceLocal({ tokenId: id, style, outcome: partyOutcomes?.[id] ?? null, sceneId: canvas?.scene?.id ?? null });
    })());

    // World offset ≈ 60% of the viewport width (matches the approved preview),
    // in world units so the run-in starts off-screen at any zoom.
    const scale = canvas.stage?.scale?.x || 1;
    const screenW = canvas.app?.renderer?.screen?.width ?? 1920;
    const worldOffset = (0.6 * screenW) / scale;

    // Build a sprite copy of each dashing party token at center + offset.
    canvas.stage.sortableChildren = true;
    const sprites = [];
    for (const tok of placeables) {
      if (styled.has(tok.id)) continue;
      let tex = tok.mesh?.texture;
      if (!tex || tex === PIXI.Texture.EMPTY) {
        try { tex = await loadTexture(tok.document?.texture?.src); } catch {}
      }
      if (!tex) continue;
      const spr = new PIXI.Sprite(tex);
      spr.anchor.set(0.5);
      spr.zIndex = 5000; // above tokens (legacy value)
      // tok.center is where the 3D camera draws the token (the copy runs to its
      // drawn spot); match the drawn size too (1 off the 3D camera)
      const k3 = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnBox?.(tok)?.scale ?? 1;
      const w = (tok.mesh?.width ?? tok.w) * k3;
      const h = (tok.mesh?.height ?? tok.h) * k3;
      if (w) spr.width = w;
      if (h) spr.height = h;
      // Match the token's horizontal facing (texture scaleX sign).
      const sx = Number(tok.document?.texture?.scaleX) || 1;
      spr.scale.x = (sx < 0 ? -1 : 1) * Math.abs(spr.scale.x);
      spr.position.set(tok.center.x + worldOffset, tok.center.y);
      canvas.stage.addChild(spr);
      sprites.push({ spr, restX: tok.center.x, slot: slot.get(tok.id) ?? 0 });
    }
    canvas.stage.sortChildren?.();
    if (!sprites.length) { revealLocal(); await Promise.all(styledRuns); return; }

    // Play the (shared) battle WEBM on each copy so the characters animate
    // WHILE running in. Cheap — only the ~4 party sprites. Each copy shares the
    // real token's mesh texture, so the instant the token is revealed it shows
    // the identical animating frame → seamless handoff (see reveal below).
    const playTexVideo = (tex) => {
      try {
        const vid = tex?.baseTexture?.resource?.source;
        if (vid instanceof HTMLVideoElement) { vid.loop = true; vid.muted = true; vid.play?.()?.catch?.(() => {}); }
      } catch {}
    };
    for (const { spr } of sprites) playTexVideo(spr.texture);

    // Dash SFX — local Web Audio cue (each client plays its own from the warm
    // cache). Replaces the old AudioHelper broadcast, which would double now
    // that every client runs this function.
    playSfx(PARTY_DASH_SFX_URL, 0.85);

    // rAF tween each copy from off-right to rest with easeOutExpo, staggered.
    const tweenX = (spr, toX, ms) => new Promise((res) => {
      const fromX = spr.x;
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / ms);
        spr.x = fromX + (toX - fromX) * easeOutExpo(t);
        if (t < 1) requestAnimationFrame(step);
        else res();
      };
      requestAnimationFrame(step);
    });
    await Promise.all(sprites.map((s) => (async () => {
      await wait(s.slot * DASH_STAGGER_MS);
      await tweenX(s.spr, s.restX, DASH_MS);
    })()));

    // Reveal the real tokens at rest BEFORE removing the copies. The token
    // shares the same (already-playing) texture, so it shows the identical
    // animating frame; wait one painted frame, then destroy the copies — no
    // flicker, no freeze. (texture:false so the shared texture survives for the
    // real token's mesh.)
    revealLocal();
    await new Promise((r) => requestAnimationFrame(r));
    for (const { spr } of sprites) {
      try { canvas.stage.removeChild(spr); spr.destroy({ children: true, texture: false, baseTexture: false }); }
      catch {}
    }
    await Promise.all(styledRuns);
  }

  // Bespoke boss entrance (boss-entrance-fx.js). Resolves at impact; the real
  // token is then revealed locally underneath the fading faller, the same
  // handoff dashInParty uses. Falls back to the plain fade on any failure —
  // this gates the battle from starting, so it must never be able to hang.
  async function descendIn(id, styleKey) {
    const placeable = getP(id);
    if (!placeable) return;
    try {
      if (isPixelEntranceStyle(styleKey)) {
        // reveals its own token; false = it could not play: fade instead
        const played = await playPixelEntranceLocal({ sceneId: canvas?.scene?.id ?? null, tokenId: id, style: styleKey });
        if (!played) { await fadeIn(id, 0); return; }
      } else if (Object.prototype.hasOwnProperty.call(GATHER_STYLES, styleKey)) {
        await playGatherLocal({ sceneId: canvas?.scene?.id ?? null, tokenId: id, style: styleKey });
      } else {
        await playDescentLocal(buildDescentPayload(placeable, styleKey, canvas?.scene ?? null));
      }
      if (!placeable.destroyed) {
        try { placeable.alpha = 1; } catch {}
        try { if (placeable.mesh) placeable.mesh.alpha = 1; } catch {}
        rigEntranceBeat(id);   // landed and revealed: roar
      }
    } catch (e) {
      warn(`entrance: "${styleKey}" descent failed for ${id} — falling back to fade`, e);
      await fadeIn(id, 0);
    }
  }

  try {
    // Party dashes in first, then enemies fade in (kept light + sequential so
    // we're not moving + fading + looping every WEBM token on the same frames).
    await dashInParty();
    // From the battle-start opening shot (3D camera) back to the battle view
    // before anyone else arrives. No-op when this client is not on it.
    if (await swingBackOpeningShot()) await wait(SWING_SETTLE_MS);

    // Split the enemies by entrance style. Everything without an opt-in flag
    // lands in `fading` and takes the original path untouched.
    const { queue, fading, descending } = planEntrance(enemyTokenIds, entranceStyleFor, entranceQueuedFor);

    // Queued entrances first, one at a time in roster order, nothing else
    // moving — each owns the camera for its whole shot. descendIn/fadeIn never
    // throw, so one failed entrance cannot stall the ones behind it.
    for (const { id, style } of queue) {
      if (style === DEFAULT_ENTRANCE_STYLE) await fadeIn(id, 0);
      else await descendIn(id, style);
    }

    // Play one species-based roar (random pick from the enemy group) as enemies
    // begin fading in — mirrors the legacy Entrance Animation Listener logic.
    // Biased to a descending boss when there is one, so the roar belongs to the
    // monster the shot is actually about. Drawn from the group entering
    // together: a queued entrance has had its own moment (and a roar at the top
    // would land in the silence a camera entrance opens with).
    const together = [...fading, ...descending.map((d) => d.id)];
    if (together.length > 0) {
      playSfx(pickEnemyRoarUrl(together, descending.map((d) => d.id)), ROAR_VOLUME);
    }

    await Promise.all([
      ...fading.map((id, i) => fadeIn(id, i * PER_TOKEN_STAGGER_MS)),
      ...descending.map(({ id, style }) => descendIn(id, style)),
    ]);
  } catch (e) {
    warn("playEntranceLocal threw", e);
  }
}

// ─── Live join entrance ──────────────────────────────────────────────────
// A creature joining a battle already running (spawnLiveDirectorTokens) with an
// entrance style plays it on every client: queued ones one at a time, then the
// rest together — the same order rule as the battle-start entrance.
function entranceDurationMs(style) {
  const g = GATHER_STYLES[style] ?? PIXEL_ENTRANCE_STYLES[style];
  if (g) return g.totalMs;
  return 3000;   // descents: their own timelines; a hidden GM only needs a bound
}

async function playJoinOne({ tokenId, style }) {
  try {
    if (isPixelEntranceStyle(style)) {
      await playPixelEntranceLocal({ sceneId: canvas?.scene?.id ?? null, tokenId, style });
    } else if (Object.prototype.hasOwnProperty.call(GATHER_STYLES, style)) {
      await playGatherLocal({ sceneId: canvas?.scene?.id ?? null, tokenId, style });
    } else {
      const placeable = canvas?.tokens?.get?.(tokenId);
      if (placeable) await playDescentLocal(buildDescentPayload(placeable, style, canvas?.scene ?? null));
    }
  } catch (e) {
    warn(`join entrance: "${style}" failed for ${tokenId}`, e);
  }
  // Reveal locally; the GM persists alpha 1 right after.
  const p = canvas?.tokens?.get?.(tokenId);
  if (p && !p.destroyed) {
    try { p.alpha = 1; } catch {}
    try { if (p.mesh) p.mesh.alpha = 1; } catch {}
    rigEntranceBeat(tokenId);
  }
}

// CLIENT: play the join entrances for tokens on this client's battle scene.
async function playJoinLocal({ sceneId, joins = [] } = {}) {
  if (sceneId && canvas?.scene?.id !== sceneId) return;
  if (!shouldRender()) return;
  const queued = joins.filter((j) => j.queued);
  const rest = joins.filter((j) => !j.queued);
  for (const j of queued) await playJoinOne(j);
  await Promise.all(rest.map((j) => playJoinOne(j)));
}

// GM: broadcast, play locally, then make the tokens visible for good.
async function playJoinEntrances(scene, joins) {
  const payload = { sceneId: scene.id, joins };
  try { _entranceSocket?.executeForOthers?.(ACTION_JOIN, payload); }
  catch (e) { warn("join entrance: broadcast failed", e); }
  if (shouldRender()) await playJoinLocal(payload);
  else if (hasOtherViewers()) {
    // Nothing drawn here, but the others are watching: hold the reveal for the
    // length of the show so it does not land under their animation.
    const q = joins.filter((j) => j.queued).reduce((n, j) => n + entranceDurationMs(j.style), 0);
    const r = Math.max(0, ...joins.filter((j) => !j.queued).map((j) => entranceDurationMs(j.style)));
    await new Promise((res) => setTimeout(res, q + r));
  }
  try {
    await scene.updateEmbeddedDocuments("Token", joins.map((j) => ({ _id: j.tokenId, alpha: 1 })), { animate: false });
  } catch (e) { warn("join entrance: persist alpha failed", e); }
}

// GM-side orchestration: broadcast the entrance to all OTHER clients, run it
// locally, then persist the durable alpha:1 to the token docs (GM authority) so
// the visible state survives reload / late join and self-corrects any client
// that wasn't on the battle scene when the cinematic fired. The persist happens
// only AFTER the local cinematic completes, so the doc stays at alpha 0 for the
// duration of the dash on every client (no mid-run real-token flash).
async function playEntranceAnimation({ partyTokens, enemyTokens }) {
  const partyTokenIds = (partyTokens ?? []).map((t) => t.id);
  const enemyTokenIds = (enemyTokens ?? []).map((t) => t.id);
  // A party entrance with a chance in it (Blanche's 50/50) is rolled ONCE,
  // here, and broadcast, so every client sees the same outcome.
  const partyOutcomes = {};
  const partyMembers = [];
  for (const t of [...(partyTokens ?? [])].sort((a, b) => (a.y ?? 0) - (b.y ?? 0))) {
    const style = partyEntranceStyleFromFlags(t.actor?.flags);
    const outcome = style ? rollPartyOutcome(style) : null;
    if (outcome) partyOutcomes[t.id] = outcome;
    partyMembers.push({ style, outcome });
  }
  const payload = { partyTokenIds, enemyTokenIds, partyOutcomes };

  try { _entranceSocket?.executeForOthers?.(ACTION_ENTRANCE, payload); }
  catch (e) { warn("entrance: broadcast failed", e); }

  // The broadcast above has already left, and every other client renders the
  // entrance itself (each judging its OWN visibility). Skip only our local
  // playback when hidden: it is an rAF sprite tween, which cannot advance in a
  // hidden window and would park PREP until refocus. The alpha persist below
  // still runs, so the end state is identical either way.
  if (shouldRender()) await playEntranceLocal(payload);
  else {
    log("entrance: window hidden — broadcast sent, local playback skipped");
    // Nothing drawn here, but if a bespoke party entrance is playing for the
    // others, hold the reveal below for its length so it does not land under
    // their animation.
    if (partyMembers.some((m) => m.style) && hasOtherViewers()) {
      await new Promise((res) => setTimeout(res, partyEntranceSpanMs(partyMembers)));
    }
  }

  try {
    const scene = (partyTokens?.[0] ?? enemyTokens?.[0])?.parent ?? canvas?.scene ?? null;
    const updates = [...partyTokenIds, ...enemyTokenIds].map((id) => ({ _id: id, alpha: 1 }));
    if (scene && updates.length) await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
  } catch (e) { warn("entrance: persist alpha failed", e); }

  log("Entrance animation complete");
}

// ─── Combat creation ───────────────────────────────────────────────────

// Build combatant-data for a list of TokenDocuments. Falls back to the token's
// actor reference when actorId is missing so unlinked tokens (NPCs) still get
// a valid combatant entry.
// Build the director-owned DirectorCombat from the freshly-spawned tokens.
// No Foundry Combat doc is created — dCombat is the sole authority. The
// sourceSceneId is stamped on dCombat itself so the end pipeline can return
// to it (replacing the old `combat.flags.directorMode.sourceSceneId`).
function buildDCombatFromSpawn({ battleScene, partyTokens, enemyTokens, payload }) {
  // Initiative rule + engagement come from the Battle Prompt (battlePlan). Old
  // payloads lack these → default to the new "rolled" initiative + "normal"
  // engagement (the intended default behaviour going forward).
  const initiativeMode = String(payload?.battlePlan?.initiativeMode ?? "rolled");
  const engagement = String(payload?.battlePlan?.engagement ?? "normal");
  const dCombat = buildDirectorCombat({
    scene: battleScene,
    partyTokens,
    enemyTokens,
    sourceSceneId: payload?.context?.sourceSceneId ?? null,
    initiativeMode,
    engagement,
  });
  // Solo-player test mode (dev tool): zero everyone's turns except the main
  // player, so only they act. Set before start() so the round-1 reset honors it.
  const soloUuid = payload?.context?.soloPlayerActorUuid ?? null;
  if (soloUuid) dCombat.setSoloPlayer(soloUuid);
  dCombat.start();
  log(`DirectorCombat ready: ${dCombat.size} combatants, sourceSceneId=${dCombat.sourceSceneId ?? "(none)"}`);
  return dCombat;
}

// ─── In-place reinforce init (Battle-End follow-up) ────────────────────────
//
// A lighter init used when a battle continues as a NEW conflict on the same
// scene (e.g. the ⭐ Wandering Flame ambush). Skips the curtain / scene-activate
// / preload / party-spawn / battle-start banner that the full PREP does:
//   1. Resolve the incoming enemies (manual picks) + the party roster.
//   2. ADOPT the party tokens already on the battle scene (mid-stance from the
//      prior fight) — do NOT re-spawn them, so HP/MP/buffs/positions carry.
//   3. Spawn only the new enemy tokens (hidden), switch BGM, run the rule's
//      custom entrance (or a plain reveal), then reveal them.
//   4. Build a FRESH DirectorCombat (round resets → conflict_start re-fires in
//      PREP's standalone hand-off → the boss's beginning-of-conflict ability).
//
// Returns the same shape as runDirectorInit so PREP.onEnter is unchanged.
async function runInPlaceReinforceInit(payload, battleScene) {
  log("runDirectorInit: IN-PLACE REINFORCE — adopting party, dropping in reinforcements");

  // 1. Resolve enemies (the boss) + party roster.
  const enemies = await resolveEncounter(payload);
  if (!enemies.length) warn("in-place reinforce: no enemies resolved (check manualPicks)");
  const party = await resolveParty(payload);

  // 2. Adopt existing party tokens; spawn any roster member not on the scene.
  const adoptedPartyTokens = [];
  const missingParty = [];
  for (const m of party) {
    const tok = (battleScene.tokens?.contents ?? []).find(
      (t) => t.actorId && t.actorId === m.actorId
    ) ?? null;
    if (tok) adoptedPartyTokens.push(tok);
    else missingParty.push(m);
  }
  let spawnedMissing = [];
  if (missingParty.length) {
    log(`in-place reinforce: ${missingParty.length} party member(s) not on scene — spawning`);
    const { partyLayout } = await computeLayoutSized({ party: missingParty, enemies: [], scene: battleScene });
    spawnedMissing = await spawnTokensHidden({ scene: battleScene, layout: partyLayout, disposition: 1 });
    try {
      const ids = spawnedMissing.map((t) => t.id);
      if (ids.length) {
        await battleScene.updateEmbeddedDocuments(
          "Token", ids.map((id) => ({ _id: id, alpha: 1 })), { animate: false });
      }
    } catch (e) { warn("in-place reinforce: reveal missing party failed", e); }
  }
  const partyTokens = [...adoptedPartyTokens, ...spawnedMissing];

  // 3. Spawn the reinforcement enemy tokens (hidden) at the enemy layout.
  const { enemyLayout } = await computeLayoutSized({ party, enemies, scene: battleScene, formation: payload?.formation });
  const enemyTokens = await spawnTokensHidden({ scene: battleScene, layout: enemyLayout, disposition: -1 });

  // 3b. Switch BGM to the boss track. Stop the prior battle BGM first, using
  // the per-sound stopSound path (playlist.stopAll() is unreliable in this
  // world — the battle-end transition stops tracks by name for the same
  // reason). Three layers: the director's tracked-BGM stop + an explicit
  // by-name stop of the normal battle theme ("DRG_Battle") + a sweep of every
  // still-playing playlist sound. Awaited so silence precedes the boss track.
  try { await stopBattleBgm("DRG_Battle"); }
  catch (e) { warn("in-place reinforce: stopBattleBgm threw", e); }
  try {
    for (const pl of (game.playlists ?? [])) {
      for (const s of (pl.sounds ?? [])) {
        if (s?.playing) { try { await pl.stopSound(s); } catch (_) {} }
      }
    }
  } catch (e) { warn("in-place reinforce: per-sound BGM sweep threw", e); }
  playBattleBgm(payload).catch((e) => warn("in-place reinforce: playBattleBgm threw", e));

  // 3c. Preload the reinforcement sprite(s) across ALL clients before the
  // entrance so the falling animation plays consistently everywhere (no
  // first-play decode hitch / skipped fall on an uncached asset). Awaited but
  // bounded by preloadUrls' own timeout.
  try {
    const spriteUrls = enemyTokens
      .map((t) => t?.texture?.src)
      .filter((s) => typeof s === "string" && s.length);
    if (spriteUrls.length) await preloadUrls(spriteUrls, { label: `wf-entrance-${Date.now()}` });
  } catch (e) { warn("in-place reinforce: entrance sprite preload threw", e); }

  // 3d. Custom entrance (rule-supplied), else a plain reveal. The entrance is
  // expected to reveal the tokens at impact; we re-assert alpha:1 afterwards.
  const entranceFn = payload?.followup?.entrance;
  if (typeof entranceFn === "function") {
    try { await entranceFn({ tokens: enemyTokens, scene: battleScene }); }
    catch (e) { warn("in-place reinforce: custom entrance threw", e); }
  }
  try {
    const ids = enemyTokens.map((t) => t.id);
    if (ids.length) {
      await battleScene.updateEmbeddedDocuments(
        "Token", ids.map((id) => ({ _id: id, alpha: 1 })), { animate: false });
    }
  } catch (e) { warn("in-place reinforce: reveal enemies failed", e); }

  // 3d. Kick battle-stance loops on the new tokens.
  try { await ensureBattleStancePlaying(enemyTokens); }
  catch (e) { warn("in-place reinforce: ensureBattleStancePlaying threw", e); }

  // 3e. Rebuild the player resource HUD. BATTLE_ENDING.onEnter destroyed it
  // before this re-entry; the full PREP rebuilds it at step 10.5, but the
  // in-place path skips that, so rebuild here. Fire-and-forget (mirrors PREP).
  // Entries are filtered to the DB-resolved party roster (member_id_1..4):
  // the adopted friendly tokens also include summons / scene allies, which
  // must not get resource HUDs.
  try {
    const partyIds = await hudPartyActorIds(payload);
    buildDirectorHud(
      partyTokens
        .filter((t) => isHudPartyMember(t.actor, partyIds))
        .map((t) => ({ actor: t.actor, token: t }))
        .filter((e) => e.actor),
      battleScene
    ).catch((e) => warn("in-place reinforce: buildDirectorHud threw", e));
  } catch (e) { warn("in-place reinforce: buildDirectorHud dispatch threw", e); }

  // 4. Fresh DirectorCombat — round resets to 0 (conflict_start fires next).
  const dCombat = buildDCombatFromSpawn({ battleScene, partyTokens, enemyTokens, payload });

  log(`in-place reinforce ready: ${partyTokens.length} party + ${enemyTokens.length} reinforcement(s)`);
  return {
    dCombat,
    battleScene,
    enemyTokens: enemyTokens.length,
    partyTokens: partyTokens.length,
  };
}

// ─── Top-level orchestration ───────────────────────────────────────────

export async function runDirectorInit(payload) {
  try {
    return await runDirectorInitInner(payload);
  } catch (e) {
    // the battle shatter's glass must never hang on a failed prep
    releaseActiveShatters();
    throw e;
  }
}

async function runDirectorInitInner(payload) {
  if (!game.user?.isGM) throw new Error("runDirectorInit: GM only");
  if (!payload || typeof payload !== "object") throw new Error("runDirectorInit: invalid payload");

  const battleSceneUuid = payload?.context?.battleSceneUuid ?? payload?.battleConfig?.battleSceneUuid;
  const battleScene = await resolveScene(battleSceneUuid);
  if (!battleScene) throw new Error(`Battle scene not found: ${battleSceneUuid}`);

  // In-place reinforce ("battle continues"): a Battle-End follow-up (e.g. the
  // ⭐ Wandering Flame ambush) routed BATTLE_ENDING → PREP on the SAME live
  // director. We're already on the battle scene with the party tokens present
  // mid-stance — adopt them, drop in only the new enemies, and rebuild dCombat
  // fresh (round resets, conflict_start re-fires). No curtain, no scene swap,
  // no party teardown; HP/MP/buffs carry over. See [[battle-followup]].
  if (payload?.context?.inPlaceReinforce) {
    return await runInPlaceReinforceInit(payload, battleScene);
  }

  // Lean mode (dev "Test Battle" tool): run the REAL init pipeline — encounter
  // resolve, party resolve, scene activate, token spawn, dCombat build, FSM —
  // but skip the cinematic dressing (battle-start crack, curtain, asset-preload
  // wait, BGM, entrance dash, BATTLE START banner). Production behavior is
  // unchanged when the flag is absent. See test-battle-tool.js.
  const lean = !!(payload?.context?.lean ?? payload?.lean);
  if (lean) log("runDirectorInit: LEAN mode — cinematics skipped");
  // BGM step 1c: an adaptive battle track starts preloading on every client now (bounded wait promise, or null).
  const bgmReady = lean ? null : primeBattleBgm(payload);

  // Legacy-listener suppression is handled by director-boot.start() before
  // this function runs (in the FSM path, PrepState.onEnter awaits us — boot
  // already ran). We don't re-suppress here so the console stays quiet.
  // If you call runDirectorInit directly outside the FSM (rare), call
  // LegacySuppressor.suppress() yourself first.

  // ── 1b. Battle-start "broken screen" transition — orange ground-crack FX +
  // SFX on the CURRENT (source) scene, before the curtain raises and we swap
  // to the battle scene. Ports the legacy "BattleInit — Battle Transition"
  // cinematic; broadcasts to all clients. Awaited so the crack is visible
  // before the curtain goes black.
  //
  // SHATTER (default, setting `battleStartTransition`): instead of the crack +
  // curtain + loader, every client freezes its own field frame, cracks it and
  // holds it while its canvas swaps to the battle scene behind the glass; at
  // step 9 (where the curtain used to drop) the glass breaks and flies past
  // the camera. See battle-transition/shatter-broadcast.js.
  // A hidden GM window falls back to classic (it could not draw the glass).
  const useShatter = !lean && battleTransitionMode() === "shatter" && !globalThis.FUCompanion?.api?.vfxSuppressed?.();
  let shatter = null;
  if (useShatter) {
    await playBattleStartTransition({ waitMs: 0, visual: false, sfx: false });
    shatter = beginBattleShatter({ battleScene, payload });
    // the GM's cracked frame is up before the scene swap starts (players got
    // the start message first, so theirs are up too)
    await Promise.race([shatter.frozen, wait(3000)]);
  } else if (!lean) {
    await playBattleStartTransition({ waitMs: 900 });
  }
  const releaseShatter = () => { try { shatter?.release(); } catch (e) { warn("shatter release threw", e); } };

  // ── 2. Raise curtain — black screen for the entire prep phase.
  if (!lean && !shatter) await raiseCurtain();

  // ── 2b. Eye-catcher loader — render the "PREPARING BATTLE…" flourish ON TOP
  // of the black curtain (z 26 vs curtain 25) so the scene-activate + preload
  // pause below is covered by motion instead of dead air. Fire-and-forget; it
  // is dismissed (with a min on-screen floor) just before the curtain drops.
  // Broadcasts so every client sees it during their own canvas rebuild.
  if (!lean && !shatter) showBattleLoader({ broadcast: true });

  // ── 3. Resolve encounter (manual / random / fixed). All of this runs
  // BEHIND the curtain so the user sees nothing until step 9.
  const enemies = await resolveEncounter(payload);
  log(`Resolved ${enemies.length} enemy slots`);
  if (!enemies.length) {
    warn("No enemies resolved — combat will be party-only. Check encounter settings.");
    ui.notifications?.warn?.("Battle Director: no enemies resolved (check encounter settings in the prompt).");
  }

  // ── 4. Resolve party members from payload.party.members. These come from
  // the DB resolver in the Battle Prompt (member_id_1..4 in the game DB).
  const party = await resolveParty(payload);
  log(`Resolved ${party.length} party members`);
  if (!party.length) {
    warn("No party members resolved — combat will be enemy-only. Check that the game DB has member_id_1..4 set.");
    ui.notifications?.warn?.("Battle Director: no party members resolved. Set party slots in the game DB and try again.");
  }
  if (!party.length && !enemies.length) {
    if (!shatter) await dropCurtain();
    throw new Error("Neither party nor enemies resolved — nothing to spawn");
  }

  // ── 5. Activate battle scene + view it locally.
  //
  // `Scene.activate()` flips the world's active scene but does NOT
  // necessarily switch the calling GM's local canvas — `viewedScene` is a
  // per-client state and `activate()` only does an implicit view() if the
  // GM hasn't explicitly viewed a different scene since. After launching
  // from the title (source) scene with the GM viewing it, activate() leaves
  // the GM stuck on the title scene; subsequent token spawns + entrance
  // animation happen on the battle scene the GM can't see, and TURN_START's
  // picker can't find canvas tokens → infinite loop until the rate-limiter
  // kicks in.
  //
  // Calling `scene.view()` explicitly is the per-client switch that the
  // calling GM (and any GM running PREP) needs. Always run both: activate()
  // sets the world flag for player clients, view() pulls the GM's local
  // canvas along.
  if (canvas?.scene?.id !== battleScene.id) {
    log(`Activating battle scene: ${battleScene.name}`);
    try { await battleScene.activate(); } catch (e) { warn("battleScene.activate threw", e); }
    try { await battleScene.view();     } catch (e) { warn("battleScene.view threw", e); }
    await waitForCanvasReady(8000);
  } else {
    log(`Battle scene ${battleScene.name} already active locally`);
    // Defensive: still call activate() so the world's active flag is set
    // (covers the case where the GM viewed the battle scene manually before
    // pressing the combat button).
    if (!battleScene.active) {
      try { await battleScene.activate(); } catch (e) { warn("battleScene.activate threw", e); }
    }
  }

  // ── 5b. Rest framing (v2 stage scenes only).
  //
  // A v2 scene has bleed around its stage, so the scene's stored `initial`
  // view is the wrong thing to open on — it would either show the bleed or
  // crop the stage, and being an absolute scale it frames differently on
  // every client's window. restViewFor() contains the stage in THIS client's
  // viewport instead, so every player opens on the same stage framing with
  // the bleed filling whatever their aspect ratio leaves over.
  //
  // Gated on the flag: a legacy scene keeps using its authored `initial`,
  // which is what its 1.3 was hand-tuned for. Changing that would reframe all
  // fifteen existing arenas for no gain.
  if (hasStageRect(battleScene)) {
    try {
      const v = restViewFor(battleScene);
      if (v) {
        battleScene._viewPosition = { x: v.x, y: v.y, scale: v.scale };
        if (canvas?.ready && canvas.scene?.id === battleScene.id) {
          canvas.pan({ x: v.x, y: v.y, scale: v.scale });
        }
        log("Rest framing applied (v2 stage scene)", v);
      }
    } catch (e) { warn("restViewFor threw (continuing)", e); }
  }

  // ── 6. Compute layout (party right, enemies left). Size-aware: formation.js
  // picks the enemy formation and puts guests in the party's support row.
  const { partyLayout, enemyLayout } = await computeLayoutSized({
    party, enemies, scene: battleScene, formation: payload?.formation,
  });

  // ── 7. Spawn tokens hidden (alpha=0) at layout positions.
  const partyTokens = await spawnTokensHidden({ scene: battleScene, layout: partyLayout, disposition: 1 });
  const enemyTokens = await spawnTokensHidden({ scene: battleScene, layout: enemyLayout, disposition: -1 });

  // ── 7b. A conflict event with its own opening shape lays the field out now, still behind the curtain
  // (Dragon's Gate: the sides of the wall), so the reveal never shows the standard layout first (user 2026-12-11).
  try {
    const { dispatchConflictEventPrepare } = await import("../conflict-event/conflict-event-runtime.js");
    await dispatchConflictEventPrepare({ scene: battleScene, payload, tokenDocs: [...partyTokens, ...enemyTokens] });
  } catch (e) { warn("PREP: conflict event prepareLayout threw", e); }

  // ── 8. Build preload URL list (STATIC_BATTLE_URLS + per-token textures
  // and sounds + BGM URL) and preload across all clients. We AWAIT this —
  // the curtain stays up until the preload has either ACKed from clients or
  // timed out. This is the user's requested behavior: "only fade out the
  // darken when preload is completed".
  if (!lean) {
    const urls = [
      ...(await buildPreloadUrls({ tokens: [...partyTokens, ...enemyTokens], payload })),
      ...buildEnemyRoarUrls(enemyTokens),
    ];
    const preloadResult = await preloadUrls(urls, { label: `director-${Date.now()}` });
    if (preloadResult?.timedOut) {
      ui.notifications?.warn?.("Battle Director: asset preload timed out; some clients may see fallbacks.");
    }
    if (bgmReady) await bgmReady;   // BGM step 1c: the curtain also waits for every client's adaptive track (bounded)
  }

  // Warm-decode the director's short SFX cues (hit / heal / coin / etc.) into
  // the Web Audio buffer cache so the FIRST one of the battle plays with no
  // fetch+decode hitch. Fire-and-forget — purely a latency optimization, so we
  // don't hold the curtain on it.
  preloadDirectorSfx().catch((e) => warn("PREP: preloadDirectorSfx threw", e));

  // ── 8b. Start battle BGM in parallel with the curtain drop so the music
  // begins exactly as the scene reveals (cinematic). Fire-and-forget — the
  // playlist write broadcasts to all clients on its own; we don't block the
  // reveal on it. Ports the legacy BattleInit BGM start (plays the chosen
  // track name from whichever playlist holds it).
  if (!lean) playBattleBgm(payload).catch((e) => warn("PREP: playBattleBgm threw", e));

  // ── 8c. Dismiss the eye-catcher loader BEFORE the curtain drops. Enforces a
  // minimum on-screen floor (so a fully-cached load doesn't flash for a frame)
  // then fades out, handing off cleanly into the curtain's own fade — the
  // overlay is always gone before the battlefield is revealed.
  if (!lean && !shatter) await hideBattleLoader({ broadcast: true });

  // ── 9. Drop curtain — only now, after preload ACKs are in. Tokens are
  // positioned but still alpha=0 (invisible) underneath the curtain; the
  // entrance animation reveals them next. The party run-in animates its own
  // (cheap, ~4) WEBM sprite copies; enemy stance loops start at step 10b.
  // ── 8.5. Re-assert rest framing while the screen is still black.
  //
  // Step 5b set it, but on a COLD draw of a v2 arena the artwork is still
  // downloading and other canvasReady consumers — LockView reassigns
  // Canvas.prototype.pan and re-applies its own view — land AFTER us instead
  // of before. Observed live: the first launch of this arena settled at scale
  // 1.1719 instead of 1.1415 and cropped ~22px off each side of the stage,
  // while the second and third launches (texture cached) were correct. This is
  // the last moment nothing is visible, so it is the right place to win.
  if (hasStageRect(battleScene)) {
    try { await settleRestFraming(battleScene); }
    catch (e) { warn("settleRestFraming threw (continuing)", e); }
  }

  // ── 8.55. A battle opening style (battle-opening-styles.js): an enemy whose
  // actor names one (flags.<ns>.battleOpening, e.g. Nidhogg's
  // "nidhogg-awakening") owns the whole start from here: the shatter's break
  // becomes the style's crack-out, and its show replaces the opening shot, the
  // beat and every entrance (the party fade in at its end). No claim = the
  // usual start below, untouched.
  let openingClaim = null;
  if (!lean) {
    try { openingClaim = pickBattleOpening(enemyTokens.map((t) => ({ id: t.id, flags: t.actor?.flags ?? null }))); }
    catch (e) { warn("battle opening: pick threw (usual start)", e); openingClaim = null; }
    if (openingClaim) log(`Battle opening claimed: "${openingClaim.key}" by ${openingClaim.bossId}`);
  }

  // ── 8.6. Opening shot (3D camera scenes): every client frames the party,
  // lined up across the screen, while its view is still covered; the party
  // enter in it and the camera swings back before the enemies (see
  // battle-opening-shot.js). Nothing happens where there is no 3D camera.
  if (!lean && !openingClaim) {
    const opening = { sceneId: battleScene.id, partyTokenIds: partyTokens.map((t) => t.id) };
    try { _entranceSocket?.executeForOthers?.(ACTION_OPENING, opening); }
    catch (e) { warn("opening shot: broadcast failed", e); }
    await applyOpeningShotLocal(opening);
  }

  // The claimed opening starts on every client (it waits there for its
  // crack-out, or puts its black cover up at once on the classic curtain).
  let openingRun = null;
  if (openingClaim) {
    openingRun = presentBattleOpening({
      key: openingClaim.key, sceneId: battleScene.id, bossTokenId: openingClaim.bossId,
      partyTokenIds: partyTokens.map((t) => t.id), enemyTokenIds: enemyTokens.map((t) => t.id),
      crackOut: !!shatter,
    });
    if (!openingRun) warn(`battle opening "${openingClaim.key}" could not start (usual start)`);
  }

  if (shatter && openingRun) {
    // the glass does NOT break: the style's crack-out plays over it on every
    // client and ends on black (the show follows from there)
    try { shatter?.release({ crackOut: openingClaim.key }); } catch (e) { warn("shatter release threw", e); }
  } else if (shatter) {
    // the glass breaks and flies past the camera on every client; the beat
    // below starts as the GM's glass is finishing (the last pieces are still
    // passing the lens)
    releaseShatter();
    await shatter.ending;
  } else if (!lean) {
    await dropCurtain();
  }
  // A held beat on the empty stage between the transition and the entrance,
  // so the arena registers before anyone arrives (user ask 2026-10-31; was
  // 0 ms after the glass, 150 ms after the curtain).
  if (!lean && !openingRun) await wait(ENTRANCE_BEAT_MS);

  // ── 10. Entrance animation (party run-in from the right, staggered
  // top→bottom; enemies fade in). In lean mode there's no curtain to reveal
  // from, so we just persist the durable alpha:1 directly (the same write the
  // entrance tail does at the end of playEntranceAnimation) — no dash/fade.
  // NOTE: do NOT add `|| isWindowHidden()` here. playEntranceAnimation
  // BROADCASTS the entrance to every other client before playing it locally;
  // skipping the whole call on a hidden GM would strip the entrance from the
  // players too. The hidden-window handling lives INSIDE that function, where
  // it skips only our own local playback.
  if (lean) {
    try {
      const ids = [...partyTokens, ...enemyTokens].map((t) => t.id);
      if (ids.length) {
        await battleScene.updateEmbeddedDocuments(
          "Token", ids.map((id) => ({ _id: id, alpha: 1 })), { animate: false });
      }
    } catch (e) { warn("lean: persist token alpha failed", e); }
  } else if (openingRun) {
    // The opening's show IS the entrance (no dash, no styled entrances, no
    // entrance roar): wait until its camera is back at the battle position and
    // the party has faded in on this client (bounded inside), then persist the
    // durable alpha:1 exactly as the entrance tail does.
    await openingRun.arrived;
    try {
      const ids = [...partyTokens, ...enemyTokens].map((t) => t.id);
      if (ids.length) await battleScene.updateEmbeddedDocuments("Token", ids.map((id) => ({ _id: id, alpha: 1 })), { animate: false });
    } catch (e) { warn("battle opening: persist token alpha failed", e); }
    log("Battle opening: arrived; the usual start goes on");
  } else {
    await playEntranceAnimation({ partyTokens, enemyTokens });
  }

  // ── 10.5. Player resource HUD — slides in immediately after entrance
  // animations complete (or after lean token reveal). Started here, AWAITED
  // just before init returns and the FSM starts: the 420ms ease still runs in parallel with
  // battle-stance loops and the BATTLE START banner, but no turn or Start of
  // Conflict reaction reaches a player before their plate exists (it is where
  // their menus and reaction cards open). Scene flags are written inside
  // buildDirectorHud for reload survival.
  // Entries are filtered to the party roster (member_id_1..4, plus this
  // payload's own non-guest members — hudPartyActorIds) — the
  // definition of "party member" for the HUD — so party-side non-PCs (guest
  // NPCs, summons, scene allies) never get a resource card. Mirrors the in-place
  // reinforce + undying resume paths, which already apply this filter. Empty set
  // (DB failure) means "no filter" so the HUD never silently blanks.
  const hudPartyIds = await hudPartyActorIds(payload);
  const hudBuilt = buildDirectorHud(
    partyTokens
      .filter(t => isHudPartyMember(t.actor, hudPartyIds))
      .map(t => ({ actor: t.actor, token: t }))
      .filter(e => e.actor),
    battleScene
  ).catch(e => warn("PREP: buildDirectorHud threw", e));

  // ── 10b. Ensure battle-stance WEBM/MP4 loops are running on every token.
  // Idempotent: the party tokens are already animating (their shared texture
  // was played by the run-in copies, so the reveal handed off seamlessly);
  // this mainly kicks the enemies, which faded in on their static first frame.
  await ensureBattleStancePlaying([...partyTokens, ...enemyTokens]);

  // ── 10c. "BATTLE START" flash. Same cinematic as the per-round banner but
  // it exits (fades out) right away instead of docking to the top. Awaited
  // so the battle process (dCombat build → FSM → ROUND 1 banner → turns)
  // only begins once the flash has cleared the screen. Broadcasts to all
  // clients on its own socket channel.
  // The plate also carries the scene's Conflict Event, so every client can put
  // up its emblem as the plate clears (and the line, when this battle should
  // introduce it — see conflict-event-intro.js).
  if (!lean) {
    let conflictIntro = null;
    try { conflictIntro = await planConflictEventIntro({ battleScene, payload, enemyTokens }); }
    catch (e) { warn("PREP: planConflictEventIntro threw", e); }
    await playBattleStartBanner({ text: "BATTLE START", conflictIntro });
  }

  // ── 11. Build the director-owned DirectorCombat (no Foundry Combat doc).
  // dCombat is the sole authority for round/turn/current. The Foundry Combat
  // Tracker UI is intentionally NOT used in director mode — the End-Battle
  // button + dCombat status take its place.
  const dCombat = buildDCombatFromSpawn({
    battleScene,
    partyTokens,
    enemyTokens,
    payload,
  });

  // ── 11b. Ensure Monster Encyclopedia placeholder pages for the enemies.
  // The encyclopedia auto-creates locked "???" pages on Foundry's
  // `combatStart` hook — but the director runs its own combat with NO
  // Foundry Combat doc (step 11), so that hook never fires. Without this,
  // a monster's encyclopedia page only appears the first time it's Studied
  // or witnessed, instead of the moment the party encounters it. We rebuild
  // the trigger here, exactly as step 12 rebuilds the cut-in preloader.
  // Fire-and-forget: a GM-only journal write, not on the battle-start
  // critical path. enemyTokens are TokenDocuments carrying .uuid +
  // .disposition (-1), which the API gates on.
  try {
    const encApi = globalThis.FUCompanion?.api?.encyclopedia;
    if (encApi?.ensurePlaceholderPagesForTokens) {
      encApi.ensurePlaceholderPagesForTokens(enemyTokens, { label: "director-init" })
        .catch((e) => warn("PREP: encyclopedia placeholder ensure threw", e));
    }
  } catch (e) {
    warn("PREP: encyclopedia placeholder ensure failed to dispatch", e);
  }

  // ── 12. Preload critical-hit cut-in art across clients. The director has
  // no Foundry Combat doc, so the legacy cutin-receiver `combatStart`
  // preloader never fires — we rebuild the trigger director-side here.
  // Fire-and-forget: the first crit is at least a turn away, so clients have
  // ample time to cache before playback. See director-vfx.js for rationale.
  preloadDirectorCutins({ tokens: [...partyTokens, ...enemyTokens] })
    .catch((e) => warn("PREP: preloadDirectorCutins threw", e));

  // Every connected client has its plate before the FSM opens the battle (see
  // 10.5). buildDirectorHud caps its own wait, so this never hangs.
  await hudBuilt;

  return {
    dCombat,
    battleScene,
    enemyTokens: enemyTokens.length,
    partyTokens: partyTokens.length,
  };
}

// ─── Cleanup helper (used on battle end) ───────────────────────────────
// Removes all director-spawned tokens from a scene. Idempotent.

export async function cleanupDirectorSpawnedTokens(scene) {
  if (!scene) return 0;
  const flagged = (scene.tokens?.contents ?? []).filter((t) =>
    !!t.getFlag?.(FLAG_NS, FLAG_DIRECTOR_SPAWNED)
  );
  if (!flagged.length) return 0;
  const ids = flagged.map((t) => t.id);
  try {
    await scene.deleteEmbeddedDocuments("Token", ids);
    log(`Cleaned up ${ids.length} director-spawned tokens from ${scene.name}`);
  } catch (e) {
    warn("cleanupDirectorSpawnedTokens threw", e);
  }
  return ids.length;
}
