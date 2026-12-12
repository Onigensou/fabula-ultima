// ============================================================================
// Conflict Event — Dragon's Gate (Fafnir Castle elite, first playable build 2026-12-09).
//
// Design: class-design/dragons-gate + https://claude.ai/artifact/97MWQ3Bhgj81yhm81yrrNb (round 23).
// Numbers are rough; art is placeholder.
//
// The rules this event owns:
//   - Sides. Every hero stands on the LEFT or the RIGHT of the Gate (`battle_side` change on a
//     "Front" / "Behind" AE). The Gate is on both (`battle_side: both`). The engine reads the
//     sides: creatures only target their own side and the Gate (snapshot.js isSideBlockedFor),
//     and Back Plating cuts damage from Behind (damage-ruleset.js sidePlatingMult).
//   - Front / Behind. The Gate's AE carries `gate_front` (left | right): the side its face points
//     at. A hero's AE is NAMED Front or Behind from that, so the chip players see is always right.
//   - Start: the party splits 2/2 at random. The Gate's face points right (the party side).
//     The bridge cutscene can choose the split instead: its ram throws two heroes past the Gate
//     and writes their actor uuids to the Gate's world actor (flag dragonsGateSplit). setUp uses
//     that once and clears it; a stale or unmatched preset falls back to random.
//   - Cross the Bridge (Objective, costs the action): swap sides, run to the other side.
//   - Turn (its own move, uses its turn): a hidden rhythm by Gate Crash cycle, No Turn / Turn / No Turn / Turn...
//     (user 12-11, shouldTurn), charging or not, always at least 0.75 round before the next Gate Crash. No tell is shown.
//     `gate_front` flips (event action turnGate, after the animation's gate), every Front/Behind chip swaps names,
//     nobody moves, whoever Iron Grasp holds is let go.
//   - The Gate's turns: odd turn of a round = its FACE (acts on the Front), even = its TAIL
//     (acts Behind). The event picks the move and marks the Gate with a hidden marker AE; the
//     Gate's action pattern rows read the marker (self_has_status). Each move's
//     `target_eligibility` (IN_FRONT_OF_SOURCE / BEHIND_SOURCE) keeps it on its side.
//       face: Turn (above), else Iron Grasp (35%, nobody held), else Petrifying Breath if 2+ heroes in Front and
//       30 MP to pay for it (user 12-12), else Gate Fang.
//       tail: Tail Lash or Rubble Spit 50/50 (Spit reaches either side).
//       A turn whose own side is empty spits rubble at the other side instead (Settle removed, user 12-12: a filler,
//       never a big move). Settle is left only for nobody standing anywhere.
//   - MP: Petrifying Breath costs 30 MP; each Gate Crash (empty bridge too) gives 30 back, at the Gate's next turn.
//   - Gate Crash: the Overdrive bar (first fill 25-30 points = 2.5-3 rounds, then 15-20 = 1.5-2 rounds, rolled per
//     fill; fills by time, goes off when full, locked, repeats; with nobody in Front it still goes off at nobody and
//     resets), started here at conflict start.
//
// ── State ───────────────────────────────────────────────────────────────────
// None in this module (conflict-event-design.md rule 2). Sides live on each hero's side AE (with
// the hero's two stand points in its flags), the face direction + turn count on the Gate's
// facing AE. Positions and facings are re-derived from those AEs every round and turn start, so
// an F5 or a rewind (which restores AEs, not token x / scaleX) comes back consistent.
// ============================================================================

import { registerConflictEvent } from "../conflict-event-registry.js";
import { isGrappled, grapplerOf, breakFree } from "../../battle-director/grappled.js";
import { SIDE_LINES, planSide } from "./dragons-gate-formation.js";

const NS = "fabula-ultima-companion";
const EVENT_ID = "dragons-gate";
const SIDE_FLAG = "dragonsGateSide";       // on a hero's Front/Behind AE: { home, left }
const FACING_FLAG = "dragonsGateFacing";   // on the Gate's facing AE: { round, turns }
const MARK_FLAG = "dragonsGateMove";       // on the Gate's per-turn move marker AE
const SPLIT_FLAG = "dragonsGateSplit";     // on the Gate's world actor: { behind: [actor uuids], at } set by the bridge cutscene
const SPLIT_FRESH_MS = 30 * 60 * 1000;     // an older preset is ignored (a cutscene that never reached its battle)
const SOURCE_LABEL = "Dragon's Gate";
const REF_W = 1682;                        // the director's reference stage width
// Version C layout (mockup r23, WALL / SLOT): the Gate stands near the stage's left edge and the left
// side is out on the bridge, past the stage (the scene's canvas is the 4000-wide bridge).
const GATE_REF_X = 430;                    // where the Gate stands (reference x of its centre) = WALL.x
const GATE_REF_Y = 430;                    // ...and the row its feet stand on = WALL.y
const SLOT_R = [670, 690, 706, 722];       // reference px right of the Gate, by row (top row first)
const SLOT_L = [640, 680, 725, 772];       // reference px left of the Gate, by row
const LEFT_MIN = -1440;                    // nobody stands past this (the bridge's left edge is -1480)
// Each side's formation spot, moved as a whole (placement page r2-r4, user 12-10: tune the formation, not the members).
// Reference px added to every stand on that side; y moves the side's rows toward the camera (+) or away (-).
export const FORMATION = { left: { x: -286, y: -2 }, right: { x: 116, y: 175 } };
// The heroes' and followers' places come from dragons-gate-formation.js (placement page r8-r12, user 12-10).
// The bridge's floor ends at the stage's bottom edge: a stand's feet stay this far above it (reference px). The
// right side's rows (+175) on top of the director's lowest row put a hero's feet past the edge (user 12-10).
const FLOOR_MARGIN = 20;
/** Lowest token y on the floor for a token of this size. */
function floorMaxY(stage, k, doc, grid) { return stage.y + stage.h - FLOOR_MARGIN * k - (Number(doc?.height) || 1) * grid; }
/** Front room minus Behind room for row i (reference px). */
export function faceRoom(i) {
  const r = Math.max(0, Math.min(SLOT_R.length - 1, Number(i) || 0));
  return (SLOT_L[r] - FORMATION.left.x) - (SLOT_R[r] + FORMATION.right.x);
}
const FRONT_IMG = "icons/svg/sword.svg";
const BEHIND_IMG = "icons/svg/shield.svg";

export const MOVE_MARKS = {
  breath: "Gate Move: Petrifying Breath",
  fang: "Gate Move: Gate Fang",
  lash: "Gate Move: Tail Lash",
  turn: "Gate Move: Turn",
  spit: "Gate Move: Rubble Spit",
  grab: "Gate Move: Iron Grasp",
  idle: "Gate Move: Settle",
};

// ── Pure rules (exported for the bare-Node harness) ─────────────────────────

// The Turn (user 12-11): a fixed, hidden rhythm by Gate Crash cycle (cycle = Gate Crashes so far): No Turn, Turn,
// No Turn, Turn... So the party sees the first Gate Crash, learns it, and the Gate turns on them in the next cycle.
// It turns whether or not the bar is charging, but never at the last second: at least TURN_WARN_ROUNDS of fill must
// be left before the next Gate Crash (0.75 = about 3 hero turns, user 12-11: fair, not generous). Inside that, as late as it can: on its
// first face turn of the cycle only if waiting for the next face turn (about half a round) would be too late.
export const TURN_WARN_ROUNDS = 0.75;

/** Turn cycles: the 2nd, 4th, 6th... (Gate Crashes so far = 1, 3, 5...). */
export function isTurnCycle(fires) {
  const n = Number(fires);
  return Number.isFinite(n) && n >= 0 && n % 2 === 1;
}

/**
 * Does the Gate turn on this face turn? `fires` = Gate Crashes so far, `faceNo` = its face turns this cycle (this one
 * included, from 1), `turnedCycle` = the cycle it last turned in, `points`/`x` = the Gate Crash bar, `perRound` = the
 * bar's fill per round (10 at speed 1).
 */
export function shouldTurn({ fires, faceNo = 1, turnedCycle = -1, points = 0, x = 0, perRound = 10 }) {
  if (!isTurnCycle(fires) || Number(turnedCycle) === Number(fires)) return false;
  const X = Number(x) || 0, per = Math.max(0.1, Number(perRound) || 10);
  if (X <= 0) return false;
  const left = X - (Number(points) || 0);
  const warn = per * TURN_WARN_ROUNDS;
  if (left < warn) return false;                      // too late this cycle: it skips rather than turn unfairly
  if (Number(faceNo) >= 2) return true;
  return left - per / 2 < warn;                       // the next face turn would come too late: turn now
}

/** Is `actor` held by the Gate (Grappled, with the Gate as its grappler)? */
function heldByGate(actor, gate) {
  if (!isGrappled(actor)) return false;
  const by = grapplerOf(actor);
  return !!by && (by.actorUuid === gate?.actor?.uuid || by.tokenUuid === docOf(gate?.token)?.uuid);
}

/** Name of a hero's side chip, given where it stands and where the face points. */
export function sideLabel(side, front) {
  return side === front ? "Front" : "Behind";
}

/** Petrifying Breath's MP cost, and what each Gate Crash gives back (user 12-12). */
export const BREATH_MP = 30;
export const CRASH_MP = 30;

/** Chance the face turn is Iron Grasp, while the Gate holds nobody (review round 4, user 12-09). */
export const GRAB_CHANCE = 0.35;

/**
 * The move for the Gate's turn. `turnNo` counts its turns this round from 1. Its arm is on the face side:
 * Iron Grasp grabs one creature in Front, one at a time (`holding` = it already holds someone).
 */
export function pickGateMove({ turnNo, frontCount, backCount, holding = false, turn = false, mp = Infinity, roll = Math.random(), grabRoll = Math.random() }) {
  const face = turnNo % 2 === 1;
  if (face) {
    // Turn: only on its hidden rhythm (shouldTurn), never just because the Front is empty (user 12-11)
    if (turn) return "turn";
    if (frontCount <= 0) return backCount > 0 ? "spit" : "idle";
    if (!holding && grabRoll < GRAB_CHANCE) return "grab";
    return frontCount >= 2 && Number(mp) >= BREATH_MP ? "breath" : "fang";
  }
  if (backCount <= 0) return frontCount > 0 ? "spit" : "idle";
  return roll < 0.5 ? "lash" : "spit";
}

/** Random 2/2 split: which of `keys` start on the left. Any party size works (half, rounded down). */
export function pickLeftStarters(keys, rand = Math.random) {
  const a = [...keys];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, Math.floor(a.length / 2));
}

// ── Battlefield helpers ─────────────────────────────────────────────────────

const docOf = (t) => t?.document ?? t ?? null;

function changeOf(actor, key) {
  for (const ae of actor?.effects ?? []) {
    if (!ae || ae.disabled) continue;
    for (const ch of (ae.changes ?? [])) if (ch?.key === key) return String(ch.value ?? "").trim().toLowerCase();
  }
  return "";
}

const isGate = (actor) => {
  for (const ae of actor?.effects ?? []) {
    if (ae?.disabled) continue;
    if ((ae.changes ?? []).some((c) => c?.key === "back_plating")) return true;
  }
  return false;
};

const isGuest = (actor) => {
  for (const ae of actor?.effects ?? []) {
    if (ae?.disabled) continue;
    if ((ae.changes ?? []).some((c) => c?.key === "cannot_be_targeted_by" && /\bany\b/i.test(String(c.value ?? "")))) return true;
  }
  return false;
};

const sideAeOf = (actor) => (actor?.effects ?? []).find((e) => e?.flags?.[NS]?.[SIDE_FLAG]) ?? null;
const facingAeOf = (actor) => (actor?.effects ?? []).find((e) => e?.flags?.[NS]?.[FACING_FLAG]) ?? null;
const markAesOf = (actor) => (actor?.effects ?? []).filter((e) => e?.flags?.[NS]?.[MARK_FLAG]);

async function stageOfScene(scene) {
  const { stageOf } = await import("../../battle-director/director-camera.js");
  return stageOf(scene);
}

function boxW(doc, grid) { return (Number(doc?.width) || 1) * grid; }
function centreX(doc, grid) { return Number(doc.x) + boxW(doc, grid) / 2; }

async function all(ctx) {
  return typeof ctx.allCombatants === "function" ? await ctx.allCombatants() : await ctx.combatants();
}

function findGate(list) { return list.find((e) => isGate(e.actor)) ?? null; }

/** The actor uuid a summon belongs to (token flag `summonedBy`), or "". */
function summonOwnerOf(e) {
  const f = docOf(e.token)?.flags?.[NS] ?? {};
  return f.isSummon || f.summonedBy ? String(f.summonedBy ?? "") : "";
}

const onPartySide = (e) => { const d = docOf(e.token); return !!d && Number(d.disposition) === 1 && !isGate(e.actor); };
const isFollower = (e) => !!summonOwnerOf(e) || isGuest(e.actor);

/** Heroes the 2/2 split applies to: party side, not a summon, not a guest, not the Gate. */
function heroesOf(list) {
  return list.filter((e) => onPartySide(e) && !isFollower(e));
}

/** Summons and guests: they stand with a leader instead of being split (mockup round 10). */
function followersOf(list) {
  return list.filter((e) => onPartySide(e) && isFollower(e));
}

/**
 * Whom a follower stands with. A summon: its owner. A guest: the first hero in party order.
 * null when the owner is not in this conflict (the follower then keeps its stand).
 */
function leaderOf(e, heroes, front = null) {
  const owner = summonOwnerOf(e);
  if (owner) return heroes.find((h) => h.actor?.uuid === owner || docOf(h.token)?.actor?.uuid === owner || `Actor.${docOf(h.token)?.actorId}` === owner) ?? null;
  // A guest stands with the first living hero on the Front (party order) when the bridge sets it up, and stays with
  // that hero through turns, as on the placement page (user 12-10); a new one is picked only when that hero is KO'd.
  const up = (h) => Number(h.actor?.system?.props?.current_hp ?? 1) > 0;
  const kept = sideAeOf(e.actor)?.flags?.[NS]?.[SIDE_FLAG]?.leader;
  const was = kept ? heroes.find((h) => h.actor?.uuid === kept) : null;
  if (was && up(was)) return was;
  // Only heroes the bridge has placed count (a summon joining before the split must not pick for the guest).
  const byRow = heroes.filter((h) => sideAeOf(h.actor)).sort((a, b) => rowOf(a, 1) - rowOf(b, 1));
  if (!byRow.length) return null;
  return (front && byRow.find((h) => up(h) && changeOf(h.actor, "battle_side") === front)) ?? byRow.find(up) ?? byRow[0];
}

/** A follower's stand: left / right. A summon's is its battle_side; a guest keeps "both" and stores the stand. */
function standOf(e) {
  const ae = sideAeOf(e.actor);
  return ae?.flags?.[NS]?.[SIDE_FLAG]?.stand ?? changeOf(e.actor, "battle_side");
}

async function moveToken(doc, x, faceRight, { duration = 650, clearStep = true, y = null } = {}) {
  const sx = Math.abs(Number(doc.texture?.scaleX) || 1) || 1;
  const upd = { x: Math.round(x), "texture.scaleX": faceRight ? -sx : sx };
  if (Number.isFinite(y)) upd.y = Math.round(y);
  if (clearStep) upd[`flags.${NS}.-=turnStepHome`] = null;
  const same = Math.round(Number(doc.x)) === upd.x && Number(doc.texture?.scaleX) === upd["texture.scaleX"]
    && (!("y" in upd) || Math.round(Number(doc.y)) === upd.y);
  if (same && !doc.flags?.[NS]?.turnStepHome) return;
  // Turn round with a snap, never Foundry's animated scaleX "paper" flip (user 12-10): the facing lands first, unanimated,
  // then the move animates on its own.
  if (Number(doc.texture?.scaleX) !== upd["texture.scaleX"]) {
    await doc.update({ "texture.scaleX": upd["texture.scaleX"] }, { oniBypassGate: true, animate: false });
  }
  delete upd["texture.scaleX"];
  await doc.update(upd, { oniBypassGate: true, animation: { duration } });
}

/** The Gate faces its front: front right = mirrored (sprites are authored facing left). */
async function faceGate(gateDoc, front) {
  const sx = Math.abs(Number(gateDoc.texture?.scaleX) || 1) || 1;
  const want = front === "right" ? -sx : sx;
  if (Number(gateDoc.texture?.scaleX) === want) return;
  await gateDoc.update({ "texture.scaleX": want }, { oniBypassGate: true, animation: { duration: 500 } });
}

/** Put every hero where its side AE says, facing the Gate; turn the Gate to its front. */
async function reconcile(ctx, list = null, { ms = 0 } = {}) {
  list = list ?? await all(ctx);
  const gate = findGate(list);
  if (!gate) return;
  const front = changeOf(gate.actor, "gate_front") || "right";
  await faceGate(docOf(gate.token), front);
  for (const e of heroesOf(list)) {
    const ae = sideAeOf(e.actor);
    if (!ae) continue;
    const label = sideLabel(changeOf(e.actor, "battle_side"), front);
    if (ae.name !== label) await ae.update({ name: label, img: label === "Front" ? FRONT_IMG : BEHIND_IMG });
  }
  await placeFollowers(ctx, list, gate, front);
  await applyLayout(ctx, await all(ctx), front, { ms });
}

/** The director's row of a creature (token y when the bridge set it up). */
function rowOf(e, k) {
  const f = sideAeOf(e.actor)?.flags?.[NS]?.[SIDE_FLAG];
  if (Number.isFinite(f?.y0)) return f.y0;
  if (Number.isFinite(f?.homeY)) return f.homeY - FORMATION.right.y * k;
  return Number(docOf(e.token)?.y ?? 0);
}

// A battler for the side planner (dragons-gate-formation.js), in reference px: its box (w, h) and its sprite on the
// player's side camera (sw x sh when its bottom sits at screen y 580). The 12-10 in-game measures give a sprite
// 1.10x its token's height there (seven battlers, 1.05-1.13), as wide as the art's own aspect.
const SPRITE_AT_580 = 1.10;
function planUnit(e, grid, k, { label = false } = {}) {
  const doc = docOf(e.token), tex = doc?.object?.texture;
  const H = (Number(doc?.height) || 1) * grid * Math.abs(Number(doc?.texture?.scaleY) || 1) / k;
  const aspect = tex?.width && tex?.height ? tex.width / tex.height : 1;
  const name = String(doc?.name ?? e.actor?.name ?? "");
  return {
    key: doc?.id ?? e.actor?.id, w: H * Math.min(1, aspect), h: H,
    sw: SPRITE_AT_580 * H * aspect, sh: SPRITE_AT_580 * H, y0: 580,
    label: label && name ? 8 * name.length + 20 : 0,
  };
}

/**
 * Everyone to their place, the approved placement page r12 (user 12-10): per side, the heroes spread evenly along
 * that side's line in party order (more heroes = closer together), summons right behind their owner, the guest
 * behind the line in the gap nearest its middle, nobody hidden behind another on the player's screen. Runs on every
 * change (setup, crossing, newcomers, KO, Turn), so the side closes up or spreads out as people come and go.
 * Skips a Grappled one (it stands in its grappler's space) and a hero stepped out toward the Gate on its own half
 * (the director walks it home). moveToken does nothing for a token already there.
 */
async function applyLayout(ctx, list, front, { ms = 0 } = {}) {
  const scene = ctx.scene, grid = scene?.grid?.size ?? 100;
  const stage = await stageOfScene(scene), k = stage.w / REF_W;
  const wallX = stage.x + GATE_REF_X * k;
  const heroes = heroesOf(list);
  const spot = new Map();
  for (const side of ["left", "right"]) {
    const on = heroes.filter((e) => sideAeOf(e.actor) && changeOf(e.actor, "battle_side") === side)
      .sort((a, b) => rowOf(a, k) - rowOf(b, k) || String(a.actor?.name).localeCompare(String(b.actor?.name)));
    const fol = [];
    for (const e of followersOf(list)) {
      if (!sideAeOf(e.actor) || !docOf(e.token) || standOf(e) !== side) continue;
      const leader = leaderOf(e, heroes, front);
      if (!leader || !on.includes(leader)) continue;   // a KO'd owner on the other side: the follower keeps its spot
      fol.push({ e, unit: planUnit(e, grid, k, { label: true }), kind: summonOwnerOf(e) ? "summon" : "guest", leader: docOf(leader.token)?.id });
    }
    fol.sort((a, b) => String(a.e.actor?.name).localeCompare(String(b.e.actor?.name)));
    const L = SIDE_LINES[front]?.[side] ?? SIDE_LINES.right[side];
    const plan = planSide(L, side, on.map((e) => planUnit(e, grid, k)), fol.map(({ unit, kind, leader }) => ({ unit, kind, leader })));
    for (const e of [...on, ...fol.map((f) => f.e)]) {
      const p = plan.get(docOf(e.token)?.id);
      if (p) spot.set(e, { side, cx: wallX + p[0] * k, foot: stage.y + p[1] * k });
    }
  }
  for (const [e, s] of spot) {
    const doc = docOf(e.token);
    if (!doc || isGrappled(e.actor)) continue;
    if (doc.flags?.[NS]?.turnStepHome && (centreX(doc, grid) < wallX) === (s.side === "left")) continue;
    await moveToken(doc, s.cx - boxW(doc, grid) / 2, s.side === "left", { duration: ms, y: s.foot - (Number(doc.height) || 1) * grid });
  }
}

/**
 * Summons stand on their owner's side (and are bound to it); guests stand with the first hero but act on
 * both sides (they cannot be targeted, so a side would only limit what they reach). An owner that is KO'd
 * leaves its summon where it is. Runs from reconcile, so it also covers setup, newcomers, crossing and F5.
 */
async function placeFollowers(ctx, list, gate, front) {
  const followers = followersOf(list);
  if (!followers.length) return;
  const heroes = heroesOf(list);
  const grid = ctx.scene?.grid?.size ?? 100;
  let stands = null;
  for (const e of followers) {
    const doc = docOf(e.token);
    if (!doc) continue;
    const leader = leaderOf(e, heroes, front);
    const leaderUp = leader && Number(leader.actor?.system?.props?.current_hp ?? 1) > 0;
    const leaderSide = leader ? changeOf(leader.actor, "battle_side") : "";
    let ae = sideAeOf(e.actor);
    const guest = !summonOwnerOf(e);
    if (!ae) {
      stands = stands ?? await standsFor(ctx, gate);
      const orig = centreX(doc, grid);
      const side = leaderSide === "left" || leaderSide === "right" ? leaderSide : "right";
      // Both stands keep the follower's offset to its leader from the director's formation. On the left
      // it always steps AWAY from the Gate (a summon standing ahead of its owner would otherwise land
      // inside the Gate's sprite).
      const lf = leader ? sideAeOf(leader.actor)?.flags?.[NS]?.[SIDE_FLAG] : null;
      let homeCx = orig + FORMATION.right.x * stands.k, leftCx = stands.leftOf(homeCx), room = null, faceHome = null;
      const y0 = Number(doc.y), homeY = y0 + FORMATION.right.y * stands.k, leftY = y0 + FORMATION.left.y * stands.k;
      if (lf && Number.isFinite(lf.left) && Number.isFinite(lf.home)) {
        // A summon spawned far from its leader (behind the slab, user 12-10) stays within reach of it: at least
        // 0.6 of its own width, at most that + 1 grid square (a big summon would otherwise leave the screen).
        const bw = boxW(doc, grid), near = bw * 0.6, far = near + grid;
        const raw = orig - (Number.isFinite(lf.orig) ? lf.orig : lf.home);
        const dx = Math.max(-far, Math.min(far, raw));
        const off = Math.max(Math.abs(dx), near);
        homeCx = lf.home + dx;
        leftCx = Math.max(stands.minX, lf.left - off);
        room = Number.isFinite(lf.room) ? lf.room : null;
        faceHome = lf.home + off;
      }
      const maxY = floorMaxY(stands.stage, stands.k, doc, grid);
      await e.actor.createEmbeddedDocuments("ActiveEffect", [sideAeData(side, front, homeCx, leftCx, { guest, orig, homeY, leftY, room, faceHome, maxY, y0, leader: guest && leaderSide === front ? leader?.actor?.uuid : null })]);
      ae = sideAeOf(e.actor);
      ctx.log(`${e.actor.name} stands with ${leader?.actor?.name ?? "the party"} (${side})`);
    }
    if (!ae) continue;
    const f = ae.flags[NS][SIDE_FLAG] ?? {};
    if (guest && !f.leader && leader && leaderSide === front) await ae.update({ [`flags.${NS}.${SIDE_FLAG}.leader`]: leader.actor.uuid });
    let side = standOf(e);
    if (leaderUp && (leaderSide === "left" || leaderSide === "right") && leaderSide !== side) {
      side = leaderSide;
      const label = sideLabel(side, front);
      await ae.update({
        name: label, img: label === "Front" ? FRONT_IMG : BEHIND_IMG,
        changes: [{ key: "battle_side", mode: 0, value: guest ? "both" : side, priority: 20 }],
        [`flags.${NS}.${SIDE_FLAG}.stand`]: side,
      });
      ctx.log(`${e.actor.name} follows ${leader.actor.name}: now ${label} (${side})`);
    }
    const label = sideLabel(side, front);
    if (ae.name !== label) await ae.update({ name: label, img: label === "Front" ? FRONT_IMG : BEHIND_IMG });
  }
}

/** Where a creature standing at party x `homeCx` stands on the left of the Gate. */
async function standsFor(ctx, gate) {
  const scene = ctx.scene, grid = scene?.grid?.size ?? 100;
  const stage = await stageOfScene(scene);
  const k = stage.w / REF_W;
  const gateDoc = docOf(gate.token);
  const wall = stage.x + GATE_REF_X * k;
  const minX = stage.x + LEFT_MIN * k;
  const clear = boxW(gateDoc, grid) / 2 + 60 * k;
  // Mirror the party stand (less its formation shift) across the wall, then shift by the left formation.
  const fr = FORMATION.right.x * k, fl = FORMATION.left.x * k;
  return { k, minX, stage, leftOf: (homeCx) => Math.max(minX, Math.min(wall - clear, wall - (homeCx - fr - wall) + fl)) };
}

function sideAeData(side, front, homeCx, leftCx, { guest = false, orig = null, homeY = null, leftY = null, room = null, faceHome = null, maxY = null, y0 = null, leader = null } = {}) {
  const label = sideLabel(side, front);
  return {
    name: label,
    img: label === "Front" ? FRONT_IMG : BEHIND_IMG,
    changes: [{ key: "battle_side", mode: 0, value: guest ? "both" : side, priority: 20 }],
    // home / left: the two stands (canvas x of the centre); homeY / leftY: their rows (token y, with each side's
    // formation shift); orig: where the director put it (a follower's offset).
    flags: { [NS]: { [SIDE_FLAG]: { home: homeCx, left: leftCx, stand: side, orig: Number.isFinite(orig) ? orig : homeCx,
      ...(Number.isFinite(room) ? { room } : {}),
      ...(Number.isFinite(faceHome) ? { faceHome } : {}),
      ...(Number.isFinite(maxY) ? { maxY } : {}),
      ...(Number.isFinite(y0) ? { y0 } : {}),
      ...(leader ? { leader } : {}),
      ...(Number.isFinite(homeY) && Number.isFinite(leftY) ? { homeY, leftY } : {}) } } },
    description: guest
      ? "<p>Where you stand on the bridge of the Dragon's Gate. You stay with the party's leader and can still reach both sides.</p>"
      : "<p>Where you stand on the bridge of the Dragon's Gate. You can only target your own side and the Gate.</p>",
  };
}

// ── Setup ───────────────────────────────────────────────────────────────────

/** Leftovers from an earlier fight (a battle stopped without its end sweep): nothing of them is valid now. */
async function clearStale(ctx, list) {
  for (const e of list) {
    const ids = (e.actor?.effects ?? [])
      .filter((ae) => ae?.flags?.[NS]?.[SIDE_FLAG] || ae?.flags?.[NS]?.[FACING_FLAG] || ae?.flags?.[NS]?.[MARK_FLAG])
      .map((ae) => ae.id);
    if (!ids.length) continue;
    try { await e.actor.deleteEmbeddedDocuments("ActiveEffect", ids); ctx.log(`${e.actor.name}: cleared ${ids.length} stale side effect(s)`); }
    catch (err) { ctx.warn("stale sweep failed", err); }
  }
}

/** The split the bridge cutscene chose, read once: the Behind heroes' uuids, or null for random. */
export function presetBehind(flag, heroUuids, now = Date.now()) {
  if (!flag || !Array.isArray(flag.behind)) return null;
  if (!(now - Number(flag.at ?? 0) <= SPLIT_FRESH_MS)) return null;
  const behind = flag.behind.filter((u) => heroUuids.includes(u));
  return behind.length ? behind : null;
}

async function takePresetSplit(ctx, gate, heroes) {
  const world = game.actors?.get(gate.actor?.id) ?? null;
  const flag = world?.getFlag?.(NS, SPLIT_FLAG) ?? null;
  if (!flag) return null;
  try { await world.unsetFlag(NS, SPLIT_FLAG); } catch (err) { ctx.warn("could not clear the preset split", err); }
  const behind = presetBehind(flag, heroes.map((e) => e.actor.uuid));
  ctx.log(behind ? `split from the cutscene: ${behind.length} Behind` : "cutscene split stale or unmatched; random split");
  return behind;
}

/** Row index per hero (top row first), from where the director placed them. */
function slotRows(heroes) {
  const ys = heroes.map((e) => ({ e, y: Number(docOf(e.token)?.y ?? 0) })).sort((a, b) => a.y - b.y);
  return new Map(ys.map((r, i) => [r.e, i]));
}

/** A hero's two stands (canvas x of its centre) for row i, mockup SLOT. */
export function slotStands(stage, k, i) {
  const r = Math.max(0, Math.min(SLOT_R.length - 1, Number(i) || 0));
  const wall = stage.x + GATE_REF_X * k;
  return { homeCx: wall + (SLOT_R[r] + FORMATION.right.x) * k, leftCx: Math.max(stage.x + LEFT_MIN * k, wall - (SLOT_L[r] - FORMATION.left.x) * k), room: faceRoom(r) * k };
}

async function setUp(ctx, { keepPrepared = false } = {}) {
  // A layout made behind the curtain (prepareLayout) is this battle's: keep it. Anything else is stale.
  if (!(keepPrepared && preparedFresh(findGate(await all(ctx))))) await clearStale(ctx, await all(ctx));
  const list = await all(ctx);
  const gate = findGate(list);
  if (!gate) { ctx.warn("no Dragon's Gate in this conflict (no back_plating AE): sides not set"); return; }
  const scene = ctx.scene;
  const grid = scene?.grid?.size ?? 100;
  const stage = await stageOfScene(scene);
  const k = stage.w / REF_W;
  const gateDoc = docOf(gate.token);

  // 1) The Gate: centre of the bridge, face right, on both sides.
  const gateCx = stage.x + GATE_REF_X * k;
  if (!facingAeOf(gate.actor)) {
    await gate.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Gate Facing",
      img: "icons/svg/door-steel.svg",
      changes: [
        { key: "battle_side", mode: 0, value: "both", priority: 20 },
        { key: "gate_front", mode: 0, value: "right", priority: 20 },
      ],
      flags: { [NS]: { [FACING_FLAG]: { round: 0, turns: 0 } } },
    }]);
  }
  await moveToken(gateDoc, gateCx - boxW(gateDoc, grid) / 2, true, { duration: 0, clearStep: false });
  const gateY = Math.round(stage.y + GATE_REF_Y * k - (Number(gateDoc.height) || 1) * grid);
  if (Math.round(Number(gateDoc.y)) !== gateY) await gateDoc.update({ y: gateY }, { oniBypassGate: true, animation: { duration: 0 } });

  // 2) Heroes: each keeps its party stand (home) and gets a mirrored stand left of the Gate.
  const heroes = heroesOf(list).filter((e) => !sideAeOf(e.actor));
  if (!heroes.length) return;
  const homes = heroes.map((e) => centreX(docOf(e.token), grid));
  const rows = slotRows(heroes);
  const leftStarters = new Set(await takePresetSplit(ctx, gate, heroes) ?? pickLeftStarters(heroes.map((e) => e.actor.uuid)));
  const front = changeOf(gate.actor, "gate_front") || "right";
  for (let i = 0; i < heroes.length; i++) {
    const e = heroes[i];
    const { homeCx, leftCx, room } = slotStands(stage, k, rows.get(e));
    const side = leftStarters.has(e.actor.uuid) ? "left" : "right";
    const doc = docOf(e.token);
    const y0 = Number(doc.y), homeY = y0 + FORMATION.right.y * k, leftY = y0 + FORMATION.left.y * k;
    const maxY = floorMaxY(stage, k, doc, grid);
    await e.actor.createEmbeddedDocuments("ActiveEffect", [sideAeData(side, front, homeCx, leftCx, { orig: homes[i], homeY, leftY, room, maxY, y0 })]);
  }
  await reconcile(ctx);
  ctx.log(`sides set: ${heroes.map((e) => `${e.actor.name} ${leftStarters.has(e.actor.uuid) ? "left" : "right"}`).join(", ")}`);
}

/** Was the Gate's layout made behind this battle's curtain (prepareLayout, minutes ago)? */
const PREPARED_FRESH_MS = 10 * 60 * 1000;
function preparedFresh(gate) {
  const at = Number(facingAeOf(gate?.actor)?.flags?.[NS]?.[FACING_FLAG]?.preparedAt ?? 0);
  return at > 0 && Date.now() - at <= PREPARED_FRESH_MS;
}

/** A hero that joined late (summon, revived guest...) stands on the party side until it crosses. */
async function adoptNewcomers(ctx, list) {
  const gate = findGate(list);
  if (!gate) return;
  const scene = ctx.scene, grid = scene?.grid?.size ?? 100;
  const stage = await stageOfScene(scene);
  const k = stage.w / REF_W;
  const front = changeOf(gate.actor, "gate_front") || "right";
  const rows = slotRows(heroesOf(list));
  for (const e of heroesOf(list)) {
    if (sideAeOf(e.actor)) continue;
    const orig = centreX(docOf(e.token), grid);
    const { homeCx, leftCx, room } = slotStands(stage, k, rows.get(e));
    const doc = docOf(e.token);
    const y0 = Number(doc.y), homeY = y0 + FORMATION.right.y * k, leftY = y0 + FORMATION.left.y * k;
    const maxY = floorMaxY(stage, k, doc, grid);
    await e.actor.createEmbeddedDocuments("ActiveEffect", [sideAeData("right", front, homeCx, leftCx, { orig, homeY, leftY, room, maxY, y0 })]);
    ctx.log(`${e.actor.name} joins on the right`);
  }
}

// ── The Gate's turn ─────────────────────────────────────────────────────────

async function markGateTurn(ctx, gate, list) {
  const facing = facingAeOf(gate.actor);
  if (!facing) return;
  const round = Number(ctx.dCombat?.round ?? 0);
  const f = facing.flags[NS][FACING_FLAG] ?? {};
  const turns = (Number(f.round) === round ? Number(f.turns) || 0 : 0) + 1;
  await facing.update({ [`flags.${NS}.${FACING_FLAG}`]: { ...f, round, turns } });

  const front = changeOf(gate.actor, "gate_front") || "right";
  const living = heroesOf(list).filter((e) => Number(e.actor?.system?.props?.current_hp ?? 1) > 0);
  const frontCount = living.filter((e) => changeOf(e.actor, "battle_side") === front).length;
  const backCount = living.filter((e) => { const s = changeOf(e.actor, "battle_side"); return s && s !== front; }).length;
  const holding = heroesOf(list).some((e) => heldByGate(e.actor, gate));
  // The hidden Turn rhythm: count face turns per Gate Crash cycle.
  const gauge = gaugeOf(gate.actor);
  const fires = Number(gauge?.fires) || 0;
  const face = turns % 2 === 1;
  let faceNo = 0, turn = false;
  if (face && gauge) {
    faceNo = (Number(f.cycleFace?.cycle) === fires ? Number(f.cycleFace?.n) || 0 : 0) + 1;
    const perRound = 10 * (Number(gauge.fill?.time) || 1) * (Number(gauge.fillScale) || 1);
    turn = shouldTurn({ fires, faceNo, turnedCycle: f.turnedCycle ?? -1, points: gauge.points, x: gauge.x, perRound });
    await facing.update({ [`flags.${NS}.${FACING_FLAG}.cycleFace`]: { cycle: fires, n: faceNo } });
  }
  // Each Gate Crash since the last refill gives 30 MP back (user 12-12). Counted off the bar's crash count, so a crash at an
  // empty bridge (no skill resolve) refills too. The first refill waits for the first crash.
  let mp = Number(gate.actor.system?.props?.current_mp ?? 0) || 0;
  const refilled = Number(f.mpCycle ?? 0) || 0;
  if (gauge && fires > refilled) {
    const max = Number(gate.actor.system?.props?.max_mp ?? mp) || mp;
    const next = Math.min(max, mp + CRASH_MP * (fires - refilled));
    if (next !== mp) await gate.actor.update({ "system.props.current_mp": String(next) });
    await facing.update({ [`flags.${NS}.${FACING_FLAG}.mpCycle`]: fires });
    ctx.log(`Gate Crash refill: MP ${mp} -> ${next}`);
    mp = next;
  }
  const move = pickGateMove({ turnNo: turns, frontCount, backCount, holding, turn, mp });

  const old = markAesOf(gate.actor).map((e) => e.id);
  if (old.length) await gate.actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await gate.actor.createEmbeddedDocuments("ActiveEffect", [{
    name: MOVE_MARKS[move],
    img: "icons/svg/eye.svg",
    flags: { [NS]: { [MARK_FLAG]: move } },
  }]);
  ctx.log(`turn ${turns} (${face ? "face" : "tail"}): ${MOVE_MARKS[move]} — Front ${frontCount}, Behind ${backCount}, crash cycle ${fires}${face ? `, face #${faceNo}` : ""}, bar ${gauge?.points ?? "-"}/${gauge?.x ?? "-"}, MP ${mp}`);
}

/** The Overdrive bar on the Gate (Gate Crash), or null. */
function gaugeOf(actor) {
  return (actor?.effects ?? []).map((ae) => ae?.flags?.[NS]?.gauge).find((x) => x && x.id === "overdrive") ?? null;
}

/**
 * The Gate's Turn (its skill asks for this through a conflict_event_action row, at RESOLVE, after the animation's gate):
 * the face flips to the other side, every chip swaps names, nobody moves; whoever its arm holds is let go.
 */
async function turnGate(ctx) {
  const list = await all(ctx);
  const gate = findGate(list);
  if (!gate) return false;
  const facing = facingAeOf(gate.actor);
  const front = changeOf(gate.actor, "gate_front") || "right";
  const next = front === "right" ? "left" : "right";
  const round = Number(ctx.dCombat?.round ?? 0);
  if (facing) {
    await facing.update({
      changes: (facing.changes ?? []).map((c) => (c.key === "gate_front" ? { ...c, value: next } : c)),
      [`flags.${NS}.${FACING_FLAG}.lastTurnRound`]: round,
      // once per Turn cycle (shouldTurn)
      [`flags.${NS}.${FACING_FLAG}.turnedCycle`]: Number(gaugeOf(gate.actor)?.fires) || 0,
    });
  }
  ctx.log(`Turn (round ${round}): the face now points ${next}`);
  // The arm turns away with the face: whoever it holds is let go (user 12-09). The grip snaps, the hero walks home.
  for (const e of heroesOf(await all(ctx))) {
    if (heldByGate(e.actor, gate)) { await breakFree(e.actor, { reason: "Turn" }); ctx.log(`Turn: ${e.actor.name} is let go`); }
  }
  try { ui.notifications?.info?.("The Dragon's Gate turns around! Front and Behind swap."); } catch { /* no UI */ }
  await slideToStands(ctx, await all(ctx), next);
  await reconcile(ctx);
  return true;
}

/**
 * After a turn: the Front room moved to the other side, so everyone walks to their stand for the new facing
 * (heroes and followers; a Grappled one stays in its grappler's space).
 */
async function slideToStands(ctx, list, front, ms = 900) {
  await applyLayout(ctx, list, front, { ms });
}

// ── Actions ─────────────────────────────────────────────────────────────────

/** A summon that appeared mid-window (a start-of-conflict reaction spawns it after the setup): stand it with its leader. */
async function placeSummons(ctx) {
  await reconcile(ctx);
  return true;
}

// A summon joins the fight (the director announces it): the director host places it now instead of at the next
// round start (the Fairy spawned by a conflict_start reaction stood behind the slab until then; user 12-10).
globalThis.Hooks?.on?.("fu-director-roster-changed", (info) => {
  if (info?.change !== "add") return;
  setTimeout(async () => {
    try {
      const { amHost } = await import("../../battle-director/director-host.js");
      if (!amHost()) return;
      const director = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
      if (!director) return;
      const { runConflictEventAction, conflictEventOffersAction } = await import("../conflict-event-runtime.js");
      if (!conflictEventOffersAction(director, "placeSummons")) return;
      await runConflictEventAction(director, "placeSummons", { tokens: [] });
    } catch (e) { console.warn("[DragonsGate] placing a new summon failed", e); }
  }, 300);
});

/** Cross the Bridge: the acting hero swaps sides and runs to its stand on the other side. */
// Cross the Bridge (user 12-10): a basic run, not a teleport. The crosser (and its summons) turns the way it goes, runs
// down to the bridge's near edge, round the front of the slab to the other side's lane (DashA), then everyone settles
// into the stands. The side flips as it passes the wall, so the crosser's own camera slides over with it.
const CROSS = { laneRef: 150, edgeRef: 14, pxPerMs: 1.25, minMs: 260, sfx: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/DashA.wav" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// every client from its own warm cache (the director's broadcast cue; AudioHelper.play stalls on a cold fetch)
function dashSfx() {
  import("../../battle-director/director-sfx.js").then((m) => m.broadcastSfx(CROSS.sfx, 0.7)).catch(() => { /* no sound */ });
}
/** Run these docs to (x centre, foot y) at the same pace, facing the way they go; resolves when they arrive. */
async function runTo(docs, cx, foot, grid, faceRight) {
  let ms = CROSS.minMs;
  const moves = docs.map((d) => {
    const w = boxW(d, grid), hgt = (Number(d.height) || 1) * grid;
    const x = cx - w / 2, y = foot - hgt;
    ms = Math.max(ms, Math.hypot(x - Number(d.x), y - Number(d.y)) / CROSS.pxPerMs);
    return [d, x, y];
  });
  ms = Math.round(ms);
  await Promise.all(moves.map(([d, x, y]) => moveToken(d, x, faceRight, { duration: ms, y })));
  await sleep(ms);
}

async function crossHall(ctx, request) {
  const list = await all(ctx);
  const gate = findGate(list);
  if (!gate) return false;
  const front = changeOf(gate.actor, "gate_front") || "right";
  const grid = ctx.scene?.grid?.size ?? 100;
  let done = false;
  for (const t of request?.tokens ?? []) {
    const doc = docOf(t);
    const entry = list.find((e) => docOf(e.token)?.uuid === doc?.uuid || e.actor?.uuid === (doc?.actor?.uuid ?? doc?.actorUuid));
    const actor = entry?.actor ?? doc?.actor;
    const ae = sideAeOf(actor);
    if (!ae) continue;
    // Held in the Gate's space: no crossing until it breaks free (the Objective row is greyed too; this is the backstop).
    if (isGrappled(actor)) { ctx.log(`${actor.name} is Grappled: cannot cross`); continue; }
    const f = ae.flags[NS][SIDE_FLAG] ?? {};
    const now = changeOf(actor, "battle_side");
    const next = now === "left" ? "right" : "left";
    const label = sideLabel(next, front);
    // The run: down to the near edge on this side, then round the front of the slab to the other side's lane.
    try {
      const grid = ctx.scene?.grid?.size ?? 100;
      const stage = await stageOfScene(ctx.scene), k = stage.w / REF_W;
      const wallX = stage.x + GATE_REF_X * k, edge = stage.y + stage.h - (FLOOR_MARGIN + CROSS.edgeRef) * k;
      const dir = next === "right" ? 1 : -1;
      const owner = actor?.uuid ?? "";
      const party = [doc, ...list.filter((e) => owner && summonOwnerOf(e) === owner).map((e) => docOf(e.token))].filter(Boolean);
      dashSfx();
      await runTo(party, wallX - dir * CROSS.laneRef * k, edge, grid, dir > 0);
      dashSfx();
      const across = runTo(party, wallX + dir * CROSS.laneRef * k, edge, grid, dir > 0);
      await sleep(Math.max(120, (2 * CROSS.laneRef * k / CROSS.pxPerMs) * 0.5));   // past the wall: flip the side now
      await ae.update({
        name: label, img: label === "Front" ? FRONT_IMG : BEHIND_IMG,
        changes: [{ key: "battle_side", mode: 0, value: next, priority: 20 }],
        [`flags.${NS}.${SIDE_FLAG}.stand`]: next,
      });
      await across;
    } catch (e) { console.warn("[DragonsGate] cross run failed; placing directly", e); }
    if (changeOf(actor, "battle_side") !== next) await ae.update({
      name: label, img: label === "Front" ? FRONT_IMG : BEHIND_IMG,
      changes: [{ key: "battle_side", mode: 0, value: next, priority: 20 }],
      [`flags.${NS}.${SIDE_FLAG}.stand`]: next,
    });
    ctx.log(`${actor.name} crosses the bridge: now ${label} (${next})`);
    done = true;
  }
  // Their summons cross with them.
  // Both sides re-fill their stands (the page's spots, in party order), summons with their owners.
  if (done) { await placeFollowers(ctx, await all(ctx), gate, front); await applyLayout(ctx, await all(ctx), front, { ms: 900 }); }
  return done;
}

// ── The event ───────────────────────────────────────────────────────────────

registerConflictEvent({
  id: EVENT_ID,
  label: "Dragon's Gate",
  description:
    "The Gate splits the bridge. Creatures can only target their own side and the Gate. " +
    "Cross the Bridge moves you to the other side; the Gate turns around now and then.",

  objectives: { grant: ["cross_hall"], deny: ["custom"] },

  ruling: {
    color: "#c0583a",
    line: "The Gate splits the bridge. You can only reach your own side.",
    pages: [
      { text: "**Front and Behind.** You stand in **Front** of the Gate or **Behind** it. You can only target creatures on your own side, and the Gate. **Cross the Bridge** (Objective) moves you to the other side." },
      { text: "**Gate Crash.** Watch the Gate's Overdrive bar. When it fills, it crashes into everyone in Front." },
      { text: "**The turn.** Now and then the Gate turns around. Front and Behind swap." },
      { text: "**Iron Grasp.** The Gate's arm grabs someone in Front. While Grappled you can't Cross the Bridge. Break Free, or wait: the Gate lets go when it turns around." },
    ],
  },

  actions: { crossHall, turnGate, placeSummons },

  // Behind the curtain (user 12-11: the reveal showed the standard layout, then snapped to the sides).
  async prepareLayout(ctx) {
    await setUp(ctx);
    const gate = findGate(await all(ctx));
    const ae = gate ? facingAeOf(gate.actor) : null;
    if (ae) await ae.update({ [`flags.${NS}.${FACING_FLAG}.preparedAt`]: Date.now() });
  },

  async onConflictStart(ctx) {
    await setUp(ctx, { keepPrepared: true });
    await reconcile(ctx);
    // Gate Crash: the Overdrive bar. Fills by time (10 points a round), goes off when full, locked, repeats.
    // Size 25-30 the first time, then 15-20, rolled again at every restart (user 2026-12-11).
    const list = await all(ctx);
    const gate = findGate(list);
    if (!gate) return;
    try {
      const { makeChainContext } = await import("../../battle-director/skill-targeting.js");
      const chainCtx = makeChainContext({
        reactorActor: gate.actor, reactorToken: gate.token,
        director: ctx.director, dCombat: ctx.dCombat, sourceLabel: SOURCE_LABEL,
      });
      await ctx.applyEffectRow({
        effect_label: "dg_gauge",
        effect_kind: "start_gauge",
        action_ref: "Gate Crash",
        target_ref: "self",
        gauge_id: "overdrive",
        gauge_name: "Overdrive",
        // first Gate Crash 2.5-3 rounds in, then 1.5-2 rounds after each one (user 12-11)
        gauge_x: "25", gauge_x_min: "25", gauge_x_max: "30", gauge_repeat_x_min: "15", gauge_repeat_x_max: "20",
        // an empty Front: it still crashes (animation, nobody hit) and resets, so the Turn rhythm goes on (user 12-11)
        gauge_empty_fire: true,
        gauge_fill_time: "1", gauge_fill_turn: "0", gauge_fill_hit: "0", gauge_fill_damage: "0",
        gauge_release: "on_full",
        gauge_lock: true,
        gauge_repeat: true,
        gauge_target_focus: "auto",
      }, chainCtx);
      ctx.log("Gate Crash bar started");
    } catch (e) { ctx.warn("Gate Crash bar did not start", e); }
  },

  async onRoundStart(ctx) {
    const list = await all(ctx);
    const gate = findGate(list);
    if (!gate) return;
    await adoptNewcomers(ctx, list);
    const round = Number(ctx.dCombat?.round ?? 0);
    // Every client reads the round from here (dragons-gate-view).
    const facingNow = facingAeOf(gate.actor);
    if (facingNow) await facingNow.update({ [`flags.${NS}.${FACING_FLAG}.nowRound`]: round });
    await reconcile(ctx);
  },

  async onTurnStart(ctx) {
    const list = await all(ctx);
    const gate = findGate(list);
    if (!gate) return;
    await adoptNewcomers(ctx, list);
    await reconcile(ctx, list);
    const acting = ctx.payload?.actingActorUuid ?? null;
    if (acting && acting === gate.actor.uuid) await markGateTurn(ctx, gate, list);
  },

  // Nothing of the bridge follows anyone out: side chips, the Gate's facing and its move marker.
  async onConflictEnd(ctx) {
    for (const e of await all(ctx)) {
      const ids = (e.actor?.effects ?? [])
        .filter((ae) => ae?.flags?.[NS]?.[SIDE_FLAG] || ae?.flags?.[NS]?.[FACING_FLAG] || ae?.flags?.[NS]?.[MARK_FLAG])
        .map((ae) => ae.id);
      if (!ids.length) continue;
      try { await e.actor.deleteEmbeddedDocuments("ActiveEffect", ids); } catch (err) { ctx.warn("sweep failed", err); }
    }
  },
});
