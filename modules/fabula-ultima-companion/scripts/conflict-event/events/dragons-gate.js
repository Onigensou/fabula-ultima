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
//   - Turn (its own move, uses its turn; replaced the round-4 About-Face clock, user 12-10): on a face turn, from
//     round 3, never in the Gate Crash round. Chance by rounds since its last turn: 0 / 35% / 65% / 100% (turnChance).
//     Nobody in Front: it turns instead of Settling. `gate_front` flips (event action turnGate, after the animation's
//     gate), every Front/Behind chip swaps names, nobody moves, whoever Iron Grasp holds is let go. From 65% the
//     Gate shivers at round start (restless).
//   - The Gate's turns: odd turn of a round = its FACE (acts on the Front), even = its TAIL
//     (acts Behind). The event picks the move and marks the Gate with a hidden marker AE; the
//     Gate's action pattern rows read the marker (self_has_status). Each move's
//     `target_eligibility` (IN_FRONT_OF_SOURCE / BEHIND_SOURCE) keeps it on its side.
//       face: Turn (above), else Petrifying Breath if 2+ heroes in Front, else Gate Fang; nobody in Front = Settle.
//       tail: Tail Lash or Rubble Spit 50/50 (Spit reaches either side); nobody Behind = Settle.
//   - Gate Crash: the Overdrive bar (30 points = 3 rounds, fills by time, goes off when full,
//     locked, repeats), started here at conflict start.
//
// ── State ───────────────────────────────────────────────────────────────────
// None in this module (conflict-event-design.md rule 2). Sides live on each hero's side AE (with
// the hero's two stand points in its flags), the face direction + turn count on the Gate's
// facing AE. Positions and facings are re-derived from those AEs every round and turn start, so
// an F5 or a rewind (which restores AEs, not token x / scaleX) comes back consistent.
// ============================================================================

import { registerConflictEvent } from "../conflict-event-registry.js";
import { isGrappled, grapplerOf, breakFree } from "../../battle-director/grappled.js";
import { crashRound } from "./dragons-gate-stage.js";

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
// The heroes' stands, EXACTLY as on the placement page r7 (user 12-10: "get it exactly like in the mockup"), whoever
// is in the fight: per [front][side], top to bottom, the stand's centre x and foot y in reference px from the wall's
// foot (stage.x + 430, stage.y). The page's fight had two heroes a side (Blanche + Zarg, Hina + Keren); a side's heroes
// fill these in party order (the director's rows), a third one carries on at that side's spacing, kept on the floor.
// Guests and summons stand with their leader as before (offset from the director's formation, stepping away from the Gate).
export const STANDS = {
  right: { right: [[874, 429], [966, 572]], left: [[-936, 375], [-973, 454]] },
  left: { right: [[796, 409], [828, 552]], left: [[-926, 390], [-1011, 471]] },
};
// Guests, pinned next to their leader EXACTLY as on the page (user 12-10), not where they spawned: [front][side] = offset
// of the guest's stand from its leader's (reference px, x then foot y). The page had Kalina on the right; the left mirrors.
export const FOLLOW = {
  right: { right: { guest: [94, -72] } },
  left: { right: { guest: [96, -70] } },
};
// Summons stand right BEHIND their owner (user 12-10: "the Fairy not behind Hina, her summon"): the owner's row, a body
// further from the Gate (SUMMON_GAP of the two boxes' half widths), a touch up so the owner draws over it; a second
// summon one SUMMON_STEP further out.
const SUMMON_GAP = 0.85, SUMMON_UP = -10, SUMMON_STEP = 90;
/** A guest's offset from its leader (reference px): [dx, dfoot]; n = guests already with that leader. */
export function followOffset(front, side, kind, n = 0) {
  const other = side === "left" ? "right" : "left";
  let o = FOLLOW[front]?.[side]?.guest;
  if (!o) { const m = FOLLOW[front]?.[other]?.guest ?? [90, -70]; o = [-m[0], m[1]]; }
  return [o[0] + (side === "right" ? 1 : -1) * SUMMON_STEP * n, o[1]];
}
/** A summon's offset from its owner (canvas px): [dx, dfoot]; bwOwner / bwSummon = token box widths. */
export function summonOffset(side, bwOwner, bwSummon, n = 0, k = 1) {
  const away = side === "right" ? 1 : -1;
  return [away * (SUMMON_GAP * (bwOwner + bwSummon) / 2 + SUMMON_STEP * k * n), SUMMON_UP * k];
}
/** The first n stands on a side: [{ cx, foot }] in canvas px. */
export function heroStands(front, side, n, stage, k) {
  const base = STANDS[front]?.[side] ?? STANDS.right.right;
  const wallX = stage.x + GATE_REF_X * k, floor = stage.y + stage.h - FLOOR_MARGIN * k;
  const out = [];
  for (let i = 0; i < n; i++) {
    let p = base[i];
    if (!p) {
      const a = base[base.length - 2] ?? base[0], b = base[base.length - 1], j = i - base.length + 1;
      p = [b[0] + (b[0] - a[0]) * j, b[1] + (b[1] - a[1]) * j];
    }
    out.push({ cx: wallX + p[0] * k, foot: Math.min(stage.y + p[1] * k, floor) });
  }
  return out;
}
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

/** Chance the Gate turns, by rounds since its last turn (1 = the round after): 0, 35%, 65%, then 100%. */
export function turnChance(since) {
  const n = Number(since);
  if (!Number.isFinite(n) || n <= 1) return 0;
  return n === 2 ? 0.35 : n === 3 ? 0.65 : 1;
}

/** Its Turn chance this round: never in rounds 1-2, never the round Gate Crash goes off. lastTurnRound 0 = never turned. */
export function turnChanceFor({ round, lastTurnRound = 0, crash = false }) {
  const r = Number(round);
  if (!Number.isFinite(r) || r < 3 || crash) return 0;
  return turnChance(r - (Number(lastTurnRound) || 0));
}

/** The shiver at round start: the Gate is restless (its Turn chance is 65% or more). */
export const RESTLESS_AT = 0.65;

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

/** Chance the face turn is Iron Grasp, while the Gate holds nobody (review round 4, user 12-09). */
export const GRAB_CHANCE = 0.35;

/**
 * The move for the Gate's turn. `turnNo` counts its turns this round from 1. Its arm is on the face side:
 * Iron Grasp grabs one creature in Front, one at a time (`holding` = it already holds someone).
 */
export function pickGateMove({ turnNo, frontCount, backCount, holding = false, turnP = 0, roll = Math.random(), grabRoll = Math.random(), turnRoll = Math.random() }) {
  const face = turnNo % 2 === 1;
  if (face) {
    // Turn: its chance, or nobody in Front to hit (whenever it may turn at all)
    if (turnP > 0 && (turnRoll < turnP || frontCount <= 0)) return "turn";
    if (frontCount <= 0) return "idle";
    if (!holding && grabRoll < GRAB_CHANCE) return "grab";
    return frontCount >= 2 ? "breath" : "fang";
  }
  if (backCount <= 0) return "idle";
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

/**
 * Everyone to their stand (STANDS): heroes fill their side's stands in party order, followers stand by their leader.
 * Skips a Grappled one (it stands in its grappler's space) and a hero stepped out toward the Gate on its own half
 * (the director walks it home). moveToken does nothing for a token already there.
 */
async function applyLayout(ctx, list, front, { ms = 0 } = {}) {
  const scene = ctx.scene, grid = scene?.grid?.size ?? 100;
  const stage = await stageOfScene(scene), k = stage.w / REF_W;
  const wallX = stage.x + GATE_REF_X * k, floor = stage.y + stage.h - FLOOR_MARGIN * k;
  const heroes = heroesOf(list);
  const spot = new Map();
  for (const side of ["left", "right"]) {
    const on = heroes.filter((e) => sideAeOf(e.actor) && changeOf(e.actor, "battle_side") === side)
      .sort((a, b) => rowOf(a, k) - rowOf(b, k) || String(a.actor?.name).localeCompare(String(b.actor?.name)));
    const st = heroStands(front, side, on.length, stage, k);
    on.forEach((e, i) => spot.set(e, { side, cx: st[i].cx, foot: st[i].foot }));
  }
  const count = new Map();   // leader -> { guest, summon } already placed
  const followers = followersOf(list).sort((a, b) => Number(!!summonOwnerOf(a)) - Number(!!summonOwnerOf(b)) || String(a.actor?.name).localeCompare(String(b.actor?.name)));
  for (const e of followers) {
    const f = sideAeOf(e.actor)?.flags?.[NS]?.[SIDE_FLAG], doc = docOf(e.token);
    if (!f || !doc) continue;
    const side = standOf(e), leader = leaderOf(e, heroes, front), ls = leader ? spot.get(leader) : null;
    if (!ls || ls.side !== side) continue;          // a KO'd owner on the other side: the follower keeps its spot
    const kind = summonOwnerOf(e) ? "summon" : "guest";
    const c = count.get(leader) ?? { guest: 0, summon: 0 };
    const ld = docOf(leader.token);
    const [dx, dy] = kind === "summon"
      ? summonOffset(side, boxW(ld, grid), boxW(doc, grid), c[kind], k)
      : followOffset(front, side, kind, c[kind]).map((v) => v * k);
    c[kind] += 1; count.set(leader, c);
    spot.set(e, { side, cx: ls.cx + dx, foot: Math.min(ls.foot + dy, floor) });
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

async function setUp(ctx) {
  await clearStale(ctx, await all(ctx));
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
  const turnP = turnChanceFor({ round, lastTurnRound: f.lastTurnRound, crash: crashRound(gaugeOf(gate.actor)) });
  const move = pickGateMove({ turnNo: turns, frontCount, backCount, holding, turnP });

  const old = markAesOf(gate.actor).map((e) => e.id);
  if (old.length) await gate.actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await gate.actor.createEmbeddedDocuments("ActiveEffect", [{
    name: MOVE_MARKS[move],
    img: "icons/svg/eye.svg",
    flags: { [NS]: { [MARK_FLAG]: move } },
  }]);
  ctx.log(`turn ${turns} (${turns % 2 ? "face" : "tail"}): ${MOVE_MARKS[move]} — Front ${frontCount}, Behind ${backCount}, turn chance ${Math.round(turnP * 100)}%`);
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
      { text: "**The turn.** Now and then the Gate turns around. Front and Behind swap. It shivers when it's restless." },
      { text: "**Iron Grasp.** The Gate's arm grabs someone in Front. While Grappled you can't Cross the Bridge. Break Free, or wait: the Gate lets go when it turns around." },
    ],
  },

  actions: { crossHall, turnGate, placeSummons },

  async onConflictStart(ctx) {
    await setUp(ctx);
    // Gate Crash: the Overdrive bar. 30 points = 3 rounds by time; goes off when full; locked; repeats.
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
        gauge_x: "30",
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
    // Every client reads the round from here (the shiver while the Gate is restless: dragons-gate-view).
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
