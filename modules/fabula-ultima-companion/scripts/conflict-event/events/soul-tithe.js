// ============================================================================
// Conflict Event — Soul Tithe.
//
// The hazard of the Sealed Cavern (Valley of the Dragon). Design doc:
// docs/soul-tithe-design.md.
//
// The rules, at the end of each round, in this order:
//
//   1. CALLING. Every Soul Fragment that was already on the field steals Max HP
//      from its owner equal to its current HP, and adds what it stole to its own
//      Max HP and current HP. It cannot be blocked or evaded and it is not damage.
//   2. THE LOCK. A wounded player's Max HP drops to their current HP. What they
//      lost goes into their fragment, which is spawned if they have none.
//
// Destroying a fragment gives its owner back all the stolen Max HP plus the same
// amount of current HP. A KO'd owner gets the Max HP only and stays down.
//
// Max HP never falls below 1. A KO'd player is neither locked nor Called on. Only
// player characters are affected: no guests, no summons. Victory does not need
// the fragments gone; when the fight ends the Max HP comes back and current HP
// stays where it is.
//
// ── Where the state lives ───────────────────────────────────────────────────
//
// An event holds no state (conflict-event-design.md, rule 2).
//
//   - What a player has lost is the Soul-Torn AE on the player: a `max_hp` change
//     plus the total in its flags.
//   - A fragment's HP is the HP on its own token actor. Its rounds are the mark AE
//     on that actor. Its owner never changes, so that one is a token flag.
//
// Both AEs are `directorPermanent` so nothing ticks them, and `conflictScoped`,
// which does two things: the scene-end sweep still removes them, so a battle that
// dies before its teardown cannot leave a player with a shorter HP bar, and a
// rewind restores them whole (a surviving token keeps its flags through a rewind,
// which is why the rounds are not token flags).
//
// The fragment's Max HP is always SET to what its owner has lost, never added to.
// That is the invariant, and it is what makes a re-run after an F5 land correctly.
//
// ── Why this writes HP directly ─────────────────────────────────────────────
//
// Rule 1 of the event system routes DAMAGE through BD's executor so it picks up
// affinity, absorb and the trigger cascade. Calling is explicitly none of those:
// it is not damage, it must not provoke Guard, Cover or an on-damage reaction, and
// a fragment's growth is not a heal. An AE-only Max change notifies nothing, so
// every player write ends in touchActor: the HUD, the banner and Crisis all follow
// `updateActor`.
// ============================================================================

import { registerConflictEvent } from "../conflict-event-registry.js";
import { isPermanentSoulFragment } from "../../battle-director/battlefield-object.js";
import { KEEP_NAME_FLAG } from "../../battle-director/spawn-keep-name.js";

const FLAG_NS = "fabula-ultima-companion";

/** `flags.<ns>.conflictObject` on the world actor — how the event finds its template. */
export const FRAGMENT_OBJECT_ID = "soul-fragment";

/** The status on the player. Found by flag; the name is for people. */
export const TORN_AE_NAME = "Soul-Torn";

const ACTION_NAME = "Calling";
const TORN_ICON = "modules/fabula-ultima-companion/assets/status-icons/soul-torn.png";
const FRAGMENT_ICON = "icons/svg/aura.svg";

/**
 * The look of a fragment: its owner's sprite, turned the Sealed Cavern's green.
 * Tint multiplies, so it can only darken: the approved brighter body (FX mockup v12,
 * FRAG_BRIGHT 0.55) is a lighter tint here plus a 1.6x lift that every client puts on
 * the mesh (soul-fx-runtime FRAGMENT_LOOK, which must match these two). Its fire is
 * the glow; there is no blur filter. One place to retune: here and FRAGMENT_LOOK.
 */
const FRAGMENT_TINT = "#a6ff9c";
const FRAGMENT_ALPHA = 0.9;
/** The defeat it plays: the Destroyed show (soul-fx), which the removal waits for. */
const FRAGMENT_DEFEAT_STYLE = "soul_release";
/** Seconds between two players' shows in one beat (the user's "simultaneous with a slight offset"). */
const SHOW_STAGGER_S = 0.18;

/**
 * Where fragments stand, as fractions of the STAGE (token-centre coordinates): on the
 * enemy side, just in front of the enemy line (the user, 2026-11-09: the middle of the
 * stage read as no one's), one slot per player in party order so a fragment keeps its
 * place across rounds and two can never land on one spot. Two columns, slots alternating
 * between them (0 and 2 left, 1 and 3 right), so the two fragments that share a column
 * are never neighbours in order. Retuned 2026-12-12 with real numbers (stage 1682 x 788
 * ref px, fragment 176 px square; measured in the Staging still): a fragment's HP badge sits
 * on its head, ~60 px above its centre, and its name label ~150 px below it (at the feet,
 * which differ by sprite), so its drawn extent is about -75..+165; two in one column
 * therefore need centres >= ~240 px (0.31 of stage h) apart, or the lower one's badge
 * lands on the upper one's name (what 2026-11-09 and the 12-12 still showed). The
 * columns are 0.12 apart (> a fragment and its label, ~180 px), so slots in different
 * columns may share a height. Vertical limits: the top HUD strip ends at ref y ~52 (the
 * first centre is >= ~0.16) and the GM desk starts at ref y 620 (formation.js ENEMY_ZONE
 * y1; the last name label, centre + 165, must clear it: centre <= ~0.57; a first try at
 * 0.58/0.60 put the lower row's names under the desk).
 * For scale: the enemy zone ends at x 0.39 and its front lane stands at x 0.28; the
 * party's line starts at x 0.71. Against a wide boss, fragmentAnchor shifts the pair right.
 */
const ANCHORS = [
  { x: 0.33, y: 0.18 },
  { x: 0.45, y: 0.205 },
  { x: 0.33, y: 0.52 },
  { x: 0.45, y: 0.54 },
];

/** Stage fractions the fragment columns must stay inside: the party line starts at x 0.71; the margin keeps a gap. */
const PARTY_LINE = 0.71;
const AVOID_MARGIN = 0.015;
let warnedNoRoom = false;

/**
 * Where party slot `slot`'s fragment token is centred (scene px) on a stage rect {x, y, w, h}. Pure. Used by
 * spawnFragment, by the Oath show (sealing-crystal/nidhogg-oath-show.js) and by the staging rig, which stand
 * their fragments here.
 *
 * `avoid` (opt-in): scene-px rects {x, y, w, h} = the visible bounds of the enemy sprites on the field; `size`
 * = the fragment token's {w, h} in scene px. When a fragment would cover one, the WHOLE column pair (all four
 * slots, so a fragment never changes place with the slot it is asked for, and the stagger stays) moves right
 * until the nearer column clears the rightmost overlapping edge, stopping short of the party line (then it
 * keeps the clamped spot and warns once). No `avoid` = the plain table.
 */
export function fragmentAnchor(stage, slot, { avoid = null, size = null } = {}) {
  const n = ANCHORS.length;
  const frac = ANCHORS[((whole(slot) % n) + n) % n];
  let shift = 0;
  const rects = Array.isArray(avoid) ? avoid.filter((r) => r && r.w > 0 && r.h > 0) : [];
  if (rects.length) {
    const fw = Math.max(0, Number(size?.w) || 0), fh = Math.max(0, Number(size?.h) || 0);
    const m = stage.w * AVOID_MARGIN;
    const left = (f, sh) => stage.x + stage.w * (f.x + sh) - fw / 2;
    for (let pass = 0; pass < 8; pass++) {
      let need = shift;
      for (const f of ANCHORS) {
        const top = stage.y + stage.h * f.y - fh / 2;
        for (const r of rects) {
          if (r.y - m >= top + fh || r.y + r.h + m <= top) continue;     // not on this slot's row
          const l = left(f, shift);
          if (r.x - m >= l + fw || r.x + r.w + m <= l) continue;         // already clear sideways
          need = Math.max(need, ((r.x + r.w + m + fw / 2 - stage.x) / stage.w) - f.x);
        }
      }
      if (need <= shift) break;
      shift = need;
    }
    const maxCol = Math.max(...ANCHORS.map((f) => f.x));
    const room = PARTY_LINE - AVOID_MARGIN - (maxCol + (fw / 2) / stage.w);
    if (shift > room) {
      shift = Math.max(0, room);
      if (!warnedNoRoom) { warnedNoRoom = true; console.warn("soul-tithe: no room to stand fragments clear of the enemy sprites; kept the clamped spot"); }
    }
  }
  return { x: stage.x + stage.w * (frac.x + shift), y: stage.y + stage.h * frac.y };
}

/**
 * The rects fragments must stand clear of, ready to spread into fragmentAnchor's options: { avoid, size }.
 * avoid = every visible enemy sprite on the field (not fragments), as it is DRAWN: the token's mesh bounds
 * through the stage transform, in scene px. Measured on Nidhogg (Staging, 2026-12-12): his token rect is 165 px
 * while his sprite is drawn 813 x 792 px (texture scale 5.78) and its image has no transparent margin, so the
 * token rect would miss almost all of it and the trimmed image equals the mesh. No mesh (headless, not on this
 * scene's canvas) falls back to the token's rect times its texture scale about its centre.
 * size = the fragment token's {w, h}: the template's token size times FRAGMENT_SPRITE_FIT, the same for every
 * owner so all fragments agree on one column shift (owner sprites are drawn up to 1.6x their token).
 * The one place spawnFragment, the Oath show and the staging rig all ask, so they cannot drift.
 */
const FRAGMENT_SPRITE_FIT = 1.6;
export function fragmentPlacement(scene, template = null) {
  const gs = scene?.grid?.size ?? canvas?.grid?.size ?? 100;
  const proto = template?.prototypeToken ?? null;
  const size = { w: (proto?.width ?? 1) * gs * FRAGMENT_SPRITE_FIT, h: (proto?.height ?? 1) * gs * FRAGMENT_SPRITE_FIT };
  const avoid = [];
  const wt = canvas?.stage?.worldTransform;
  for (const t of canvas?.tokens?.placeables ?? []) {
    const d = t.document;
    if (!d || t.destroyed || d.disposition >= 0 || d.hidden) continue;
    if (d.flags?.[FLAG_NS]?.soulFragment) continue;
    let r = null;
    try {
      const b = t.mesh?.getBounds?.();
      if (b && wt && b.width > 0 && b.height > 0) {
        const a = wt.applyInverse({ x: b.x, y: b.y }), z = wt.applyInverse({ x: b.x + b.width, y: b.y + b.height });
        r = { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y };
      }
    } catch { r = null; }
    if (!r) {
      const tw = d.width * gs, th = d.height * gs, sx = Math.abs(d.texture?.scaleX ?? 1), sy = Math.abs(d.texture?.scaleY ?? 1);
      r = { x: d.x + tw / 2 - (tw * sx) / 2, y: d.y + th / 2 - (th * sy) / 2, w: tw * sx, h: th * sy };
    }
    avoid.push(r);
  }
  return { avoid, size };
}

// ── Pure rules (exported for the bare-Node harness) ─────────────────────────

const whole = (v) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : 0;
};

/** Nothing can take a player below this much Max HP. */
export const MAX_HP_FLOOR = 1;

/** How much a Calling takes: the fragment's current HP, stopped by the floor. */
export function callingSteal({ fragmentHp, ownerMax } = {}) {
  return Math.min(Math.max(0, whole(fragmentHp)), Math.max(0, whole(ownerMax) - MAX_HP_FLOOR));
}

/**
 * One Calling, start to finish. The stolen amount comes off the owner's Max, and
 * only reaches their current HP if it goes past what they were already missing.
 */
export function resolveCalling({ ownerMax, ownerHp, fragmentHp, fragmentMax } = {}) {
  const stolen = callingSteal({ fragmentHp, ownerMax });
  const nextMax = whole(ownerMax) - stolen;
  return {
    stolen,
    ownerMax: nextMax,
    ownerHp: Math.min(whole(ownerHp), nextMax),
    fragmentHp: whole(fragmentHp) + stolen,
    fragmentMax: whole(fragmentMax) + stolen,
  };
}

/** What the lock takes from a standing player. A KO'd player is not locked. */
export function lockWound({ ownerMax, ownerHp } = {}) {
  const hp = whole(ownerHp);
  if (hp <= 0) return 0;
  return Math.max(0, whole(ownerMax) - Math.max(hp, MAX_HP_FLOOR));
}

/**
 * The Nox Servant's tear: every Max HP but the floor. Current HP is clamped to the
 * new Max (a direct write, so the Servant's HP floor never has to block it).
 */
export function servantTear({ ownerMax, ownerHp } = {}) {
  const max = Math.max(0, whole(ownerMax));
  const stolen = callingSteal({ fragmentHp: max, ownerMax: max });
  const nextMax = max - stolen;
  return { stolen, ownerMax: nextMax, ownerHp: Math.min(Math.max(0, whole(ownerHp)), nextMax) };
}

/**
 * What the Servant step does for one Servant. Pure, so the decision table is testable.
 * Ruling 2026-12-04 (A): a Nox Servant always ends at Max HP 1 / HP 1, and ONE permanent
 * fragment holds all the rest. Every branch but "wait" takes `servantTear` (the stolen
 * part may be 0), never the ordinary lock wound.
 *   "tear" = none stands: tear all but the floor into a NEW permanent fragment;
 *   "mark" = an ordinary fragment stands: it becomes permanent AND takes the rest (same token);
 *   "grow" = a permanent fragment stands but the Servant's Max is above the floor: the rest goes into it;
 *   "keep" = a permanent fragment stands and the Servant is already at the floor: nothing to do;
 *   "respawn" = none stands, the Servant is already at the floor, but the Soul-Torn ledger still
 *     holds an amount (`held` > 0): its permanent fragment was destroyed (no refund, ruling
 *     2026-12-05). A new permanent fragment at full (Max = HP = held), no new tear;
 *   "wait" = KO'd (unless `tearDown`), or no fragment and nothing left to tear or respawn.
 * `held` is the ledger's held amount. A round end and ANY round start pass it (the round end may
 * have been held while Nidhogg was down, so the next round start brings the fragment back too, ruling
 * 2026-12-13 run-9 bug); a caller that must NOT respawn (the binding, the lock action) passes 0.
 * (The 2026-11-21 "an existing fragment is kept as is" no longer holds.)
 */
export function servantStep({ hasFragment, fragmentPermanent, ownerMax, ownerHp, held = 0, tearDown = false } = {}) {
  if (whole(ownerHp) <= 0 && !tearDown) return "wait";
  const rest = servantTear({ ownerMax, ownerHp }).stolen;
  if (hasFragment && !fragmentPermanent) return "mark";
  if (hasFragment) return rest > 0 ? "grow" : "keep";
  if (rest > 0) return "tear";
  return whole(held) > 0 ? "respawn" : "wait";
}

/**
 * What a destroyed fragment pays its owner (returnToOwner's one seam). Ruling 2026-12-05
 * (Option 1): a Nox Servant's PERMANENT fragment pays NOTHING on every path (party kill,
 * sweep, Soul Devour, Soul Strike kill, Soul Confluence donor): the Servant stays at Max 1 /
 * HP 1 and the fragment returns at full at the round end (servantStep "respawn"). In an Army
 * of the Damned phase Soul Devour / Soul Confluence leave it as a 1/1 remnant instead of removing
 * it (ruling 2026-12-13); it pays nothing there either (leaveRemnant) and grows back to full at the
 * round end (restoredRemnant). Any other fragment pays `refund` unchanged. Returns "none" or the
 * refund mode. Pure.
 */
export function permanentRefund({ permanent, refund } = {}) {
  return permanent === true ? "none" : refund;
}

/**
 * Round-end recovery of a Nox Servant's permanent fragment (ruling 2026-12-04, B): its
 * current HP back to its Max. Returns the new HP, or null when nothing is written: not
 * permanent, not standing (hp <= 0), already full, or overflowed above its Max (Soul
 * Confluence), which is never trimmed. Pure.
 */
export function recoveredFragmentHp({ hp, max, permanent } = {}) {
  if (permanent !== true) return null;
  const h = whole(hp), m = whole(max);
  if (h <= 0 || m <= 0 || h >= m) return null;
  return m;
}

/**
 * Round-end regrowth of a Nox Servant's permanent REMNANT (user ruling 2026-12-13, choice a).
 * In an Army of the Damned phase Soul Devour / Soul Confluence leave a permanent fragment on the
 * field at 1 Max HP / 1 HP but pay its owner nothing, so the Soul-Torn ledger still holds the full
 * amount (`held`). At the round end it grows back to that amount, as a removed permanent fragment
 * returns at full ("respawn"), except it never left: Max = held, and HP = held, or for an
 * overflowed remnant (HP above its Max 1, a Confluence recipient) HP + the same Max gain, so the
 * overflow is never trimmed. Returns { hp, max }, or null: not permanent, not standing, not a
 * remnant (Max above 1), or nothing more held. Pure.
 */
export function restoredRemnant({ hp, max, held, permanent } = {}) {
  if (permanent !== true) return null;
  const h = whole(hp), m = whole(max), full = whole(held);
  if (h <= 0 || m <= 0 || m > REMNANT_HP || full <= m) return null;
  return { max: full, hp: h > m ? h + (full - m) : full };
}

/** The Army show's once-per-phase key: this battle (dCombat id) and the phase's first round. Pure. */
export function armyShowKey(combatId, phaseRound) {
  return `${combatId ?? "?"}:${whole(phaseRound)}`;
}

/**
 * Whether the Army show is due: the first round of the phase, a show item, and no record
 * that this phase's show was already started (`shown` = the key saved on the holder). Pure.
 */
export function armyShowDue({ round, phaseRound, showItem, shown, combatId } = {}) {
  if (!showItem || phaseRound == null || whole(round) !== whole(phaseRound)) return false;
  return shown !== armyShowKey(combatId, phaseRound);
}

/** The owner's HP once their fragment is destroyed. A KO'd owner stays down. */
export function returnedHp({ ownerHp, ownerMax, stolen } = {}) {
  const hp = whole(ownerHp);
  if (hp <= 0) return hp;
  return Math.min(whole(ownerMax), hp + Math.max(0, whole(stolen)));
}

/** A fragment Calls from the round after it appears, once per round. */
export function fragmentMayCall({ spawnRound, calledRound, round } = {}) {
  const r = whole(round);
  return whole(spawnRound) < r && whole(calledRound) !== r;
}

export function fragmentName(ownerName) {
  return `${String(ownerName ?? "").trim() || "Someone"}'s Soul Fragment`;
}

// ── Fragment Eater (2026-11-19, approved by Oni) ────────────────────────────
//
// A few monsters EAT a fragment instead of the party destroying it. An eaten
// fragment pays no refund: what it held stays lost until the battle ends. The
// player's Soul-Torn AE keeps the whole loss (`soulStolen`, its max_hp change)
// and records the eaten part next to it (`soulEaten`), which no fragment holds.
// The invariant becomes: a fragment's Max HP = what its owner has lost − eaten.

/** The reaction trigger every destroyed fragment raises (not the battle-end sweep). */
export const FRAGMENT_DESTROYED_TRIGGER = "soul_fragment_destroyed";

/** What a player's fragment holds: everything they have lost, less what was eaten. */
export function heldLoss({ stolen, eaten } = {}) {
  return Math.max(0, whole(stolen) - Math.max(0, whole(eaten)));
}

/**
 * The round-end re-square (reconcileFragments): a standing fragment's Max is set to
 * what its owner has lost less what was eaten, and its HP moves by the same amount
 * (at least 1, at most the new Max). Null when nothing changes or nothing is held.
 */
export function squareFragment({ hp, max, stolen, eaten } = {}) {
  const held = heldLoss({ stolen, eaten });
  const m = whole(max);
  if (whole(hp) <= 0 || held === m || held <= 0) return null;
  // An overflowed fragment (HP above its Max, Soul Confluence) is never trimmed by a Max move.
  if (whole(hp) > m) return { hp: whole(hp) + Math.max(0, held - m), max: held };
  return { hp: Math.max(1, Math.min(whole(hp) + (held - m), held)), max: held };
}

/**
 * A wound (round-end lock, titheWound) grows a standing fragment: HP += wound, capped
 * at the new Max. An overflow already standing (HP above the OLD Max) survives: the
 * wound is added on top and nothing is trimmed. Otherwise identical to the old cap.
 */
export function woundedFragmentHp({ hp, oldMax, wound, max } = {}) {
  const cur = whole(hp);
  const next = cur + Math.max(0, whole(wound));
  return cur > whole(oldMax) ? next : Math.min(next, whole(max));
}

/**
 * A destroyed fragment's refund (returnToOwner + releaseHeld): what comes back, and
 * what stays on the Soul-Torn AE (the eaten part) until the battle ends.
 */
export function refundSplit({ stolen, eaten } = {}) {
  const keep = Math.min(Math.max(0, whole(eaten)), Math.max(0, whole(stolen)));
  return { returned: heldLoss({ stolen, eaten }), keep };
}

/** A permanent fragment (Nox Servant's) is never eaten: AE flags soulFragmentMark + soulPermanent. */
export function isPermanentFragmentAe(ae) {
  const f = ae?.flags?.[FLAG_NS];
  return f?.soulFragmentMark === true && f?.soulPermanent === true;
}

/** A fragment can be eaten once it has Called, while it stands, nobody has paid it out, and it is not permanent. */
export function fragmentMayBeEaten({ hp, calledRound, returned, permanent } = {}) {
  return whole(hp) > 0 && whole(calledRound) > 0 && returned !== true && permanent !== true;
}

/**
 * Which fragment an eater takes. `list`: [{ id, hp, calledRound, returned, ownerUuid }].
 * `pick` "largest" (by current HP) takes from the whole field; "trigger_subject_owner"
 * only from fragments owned by `ownerUuids` (largest of those). Ties keep field order.
 * Null when nothing is eligible: the action then fails closed.
 */
export function pickFragmentToEat(list, { pick = "largest", ownerUuids = null } = {}) {
  const byOwner = pick === "trigger_subject_owner";
  const owners = new Set(ownerUuids ?? []);
  let best = null;
  for (const f of list ?? []) {
    if (!fragmentMayBeEaten(f)) continue;
    if (byOwner && !owners.has(f.ownerUuid)) continue;
    if (!best || whole(f.hp) > whole(best.hp)) best = f;
  }
  return best;
}

/**
 * One eat. Everything the owner has lost becomes eaten (the eaten fragment held all of
 * it that was not eaten before, and a player has one fragment at most), so it is
 * idempotent: a re-run after an F5 lands on the same numbers. `consumed` is the
 * fragment's current HP, the amount an eater's skill reads (Soul Sever).
 */
export function eatFragment({ stolen, eaten, fragmentHp } = {}) {
  return { eaten: Math.max(whole(eaten), whole(stolen)), consumed: Math.max(0, whole(fragmentHp)) };
}

/**
 * The ONE fragment ordering (Confluence recipient, Soul Strike pick): current HP desc, then
 * Max HP desc, then party slot asc (a missing / negative slot sorts last). Pure, returns a copy.
 */
export function rankFragments(list = []) {
  const slot = (f) => (Number.isFinite(f.slot) && f.slot >= 0 ? f.slot : Number.MAX_SAFE_INTEGER);
  return [...(list ?? [])].filter(Boolean).sort((a, b) => whole(b.hp) - whole(a.hp) || whole(b.max) - whole(a.max) || slot(a) - slot(b));
}

/**
 * Soul Strike (Nidhogg): what throwing the top fragment does. Pure. `list` = standing
 * fragments [{ id, hp, max, slot }]; `hit` / `pierceMiss` = the enemy's outcome from the card.
 * Pick = rankFragments(live)[0]. User ruling 2026-11-28: the damage X is HALF the fragment's
 * current HP, floor(hp / 2) (the item's `damage_bonus` reads the same number at COMPUTE:
 * `floor(CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT / 2)`). `amount` = X, `hp` = the fragment's
 * current HP before the throw (an overflowed one counts whole).
 * loss = X on a hit, ceil(X / 2) on a Pierce miss (same ceil as the enemy's half,
 * action-profile.js:762 `Math.ceil(shareBase / 2)`), else 0; the fragment loses the ORIGINAL X,
 * the target's defences change only the target's number. newHp = hp - loss, so a hit leaves
 * about half the fragment standing; `destroys` only when loss takes it to 0 (never for X = hp/2,
 * kept general). No standing fragment -> null.
 */
export function planStrike({ list = [], hit = false, pierceMiss = false } = {}) {
  const live = (list ?? []).filter((f) => f && whole(f.hp) > 0);
  const top = rankFragments(live)[0];
  if (!top) return null;
  const hp = whole(top.hp);
  const amount = Math.floor(hp / 2);
  const loss = hit ? amount : pierceMiss ? Math.ceil(amount / 2) : 0;
  return { fragmentId: top.id, hp, amount, loss, newHp: hp - loss, destroys: loss > 0 && hp - loss <= 0 };
}

/**
 * Soul Confluence (Nidhogg): who receives, who gives. Pure. `list` = standing fragments
 * [{ id, hp, max, slot }]. Recipient = highest current HP, tie highest Max HP, tie lowest
 * party slot (a missing slot sorts last). Fewer than 2 -> null (nothing to merge).
 * `gain` = the donors' current HP summed; the recipient's HP is not clamped to Max.
 */
export function planConfluence(list = [], { remnant = false } = {}) {
  const live = (list ?? []).filter((f) => f && whole(f.hp) > 0);
  if (live.length < 2) return null;
  const sorted = rankFragments(live);
  const [recipient, ...donors] = sorted;
  if (!remnant) {
    return {
      recipientId: recipient.id,
      donorIds: donors.map((d) => d.id),
      gain: donors.reduce((n, d) => n + whole(d.hp), 0),
    };
  }
  // Remnant mode (row option `remnant=<phaseTag>` while that tag is on): every donor stays as a
  // 1/1 remnant and hands over only its HP above 1; one with nothing to give (Max 1, HP 1) is not a
  // donor. A permanent (Nox Servant) donor is no exception (user ruling 2026-12-13: it is part of
  // the Army too); it pays its owner nothing and grows back to full at the round end (restoredRemnant).
  const real = donors.filter((d) => remnantHasSomething(d));
  if (!real.length) return null;
  return {
    recipientId: recipient.id,
    donorIds: real.map((d) => d.id),
    remnantIds: real.map((d) => d.id),
    gain: real.reduce((n, d) => n + remnantGive(d.hp), 0),
  };
}

// ── Remnants (Army of the Damned ruling 2026-12-04) ─────────────────────────
// "Only Nidhogg own, non-offensive moves like Soul Devour and Soul Confluence": while the boss
// phase tag a row names (`remnant=armyOfTheDamned`) is on, the fragment such a row would remove
// is left standing at 1 Max HP / 1 HP instead. Data on the row; no move is named here.

/** A remnant's Max HP and HP. */
export const REMNANT_HP = 1;

/** What a remnant donor hands the Confluence recipient: its HP above the remnant's 1. Pure. */
export function remnantGive(hp) {
  return Math.max(0, whole(hp) - REMNANT_HP);
}

/** Whether leaving this fragment as a remnant changes anything (HP or Max above 1). Pure. */
export function remnantHasSomething({ hp, max } = {}) {
  return whole(hp) > REMNANT_HP || whole(max) > REMNANT_HP;
}

/**
 * A fragment left as a remnant instead of removed, pure. `held` = what its owner's fragment
 * holds (heldFrom: stolen less eaten). The owner gets back everything but the 1 Max HP the
 * remnant still holds (`give`), with the row's refund mode for current HP (max_only: none,
 * full: the same amount, as returnedHp); the ledger keeps `keep` (1, or 0 when nothing was
 * held), so a later ordinary destroy refunds exactly that. The fragment ends at 1/1.
 * A PERMANENT (Nox Servant) fragment pays nothing (permanentRefund, ruling 2026-12-05): `give` 0,
 * the owner unchanged, and the ledger keeps the whole held amount, which the round end grows the
 * remnant back to (restoredRemnant, ruling 2026-12-13).
 */
export function remnantPlan({ held, ownerHp, ownerMax, refund = "full", permanent = false } = {}) {
  const h = Math.max(0, whole(held));
  const keep = permanentRefund({ permanent, refund }) === "none" ? h : Math.min(h, REMNANT_HP);
  const give = h - keep;
  const nextMax = whole(ownerMax) + give;
  const hp = refund === "max_only" ? whole(ownerHp) : returnedHp({ ownerHp, ownerMax: nextMax, stolen: give });
  return { give, keep, ownerMax: nextMax, ownerHp: hp, fragment: { hp: REMNANT_HP, max: REMNANT_HP } };
}

/**
 * Soul Ripper's wound, locked at once: how much Max HP the target loses. Nothing from
 * a KO'd player, and Max HP never below the floor.
 */
export function titheWoundAmount({ ownerMax, ownerHp, amount } = {}) {
  if (whole(ownerHp) <= 0) return 0;
  return Math.max(0, Math.min(whole(amount), whole(ownerMax) - MAX_HP_FLOOR));
}

// ── Battlefield queries ─────────────────────────────────────────────────────

const propNum = (actor, key) => whole(actor?.system?.props?.[key]);

function isFragmentActor(actor) {
  try { return actor?.flags?.[FLAG_NS]?.conflictObject === FRAGMENT_OBJECT_ID; }
  catch { return false; }
}

function findFragmentTemplate() {
  return game.actors?.find?.((a) => isFragmentActor(a)) ?? null;
}

/** The player characters in this conflict: no rank, no guest, no battlefield object. */
function players(ctx) {
  return (ctx.dCombat?.combatants ?? []).filter(isTithePlayer);
}

/** A combatant ({ side, actorDoc, tokenDoc }) that holds a party slot for the tithe (players(); the Oath show mirrors it). */
export function isTithePlayer(c) {
  if (c?.side !== "party") return false;
  const actor = c.actorDoc ?? null;
  if (!actor) return false;
  const f = actor.flags?.[FLAG_NS] ?? {};
  if (f.bdGuest || f.bdObject || f.isPersistentSummon) return false;
  const t = c.tokenDoc?.flags?.[FLAG_NS] ?? {};
  if (t.isSummon || t.isPhantasm || t.summonedBy) return false;
  return !String(actor.system?.props?.npc_rank ?? "").trim();
}

/**
 * Who a `noxServant` request names: the token ids of `tokens`, and, when the trigger
 * subject had no token uuid (so `tokens` is empty), the subject's actor uuid from the
 * firing payload.
 */
export function noxSubjectKeys(request = {}) {
  const ids = new Set((request.tokens ?? []).map((t) => t?.id ?? t?.document?.id).filter(Boolean));
  const actorUuids = new Set();
  if (!ids.size) {
    const u = request.effectCtx?.payload?.subjectActorUuid ?? request.effectCtx?.subjectActorUuid ?? null;
    if (u) actorUuids.add(u);
  }
  return { ids, actorUuids };
}

const ZP_PROP = "system.props.zero_power_value";
const ZP_HARD_CAP = 6;   // resources.js RESOURCE_REGISTRY.zero_power.hardMax

/** The next Zero Power value after `n` gains, clamped to the hard cap (never lowers a total above it). */
export function nextNoxZeroPower(current, n) {
  const cur = Number(current) || 0;
  return Math.max(cur, Math.min(ZP_HARD_CAP, cur + (Number(n) || 0)));
}

/** +n Zero Power on the reactor (Nidhogg), GM only. Returns the written value, or null. */
export async function grantNoxZeroPower(actor, n, ctx = {}) {
  try {
    if (!actor || !(n > 0) || !globalThis.game?.user?.isGM) return null;
    const cur = Number(actor.system?.props?.zero_power_value) || 0;
    const next = nextNoxZeroPower(cur, n);
    if (next === cur) return null;
    await actor.update({ [ZP_PROP]: next });
    return next;
  } catch (e) { ctx.warn?.("noxServant: Zero Power grant failed", e); return null; }
}

/** A combatant-level Servant test from an actor-level predicate. */
function servantOf(isServant) {
  return (owner) => { try { return !!isServant(owner?.actorDoc); } catch { return false; } };
}

function fragmentCombatants(ctx) {
  return (ctx.dCombat?.combatants ?? []).filter((c) => isFragmentActor(c?.actorDoc));
}

/** The boss-cycle phase tag Army of the Damned is data-driven by (BD boss-rules bossPhaseTag). */
export const ARMY_TAG = "armyOfTheDamned";

/**
 * Who Army raises at a round start: an owner standing (hp > 0) with no fragment and at
 * least one Max HP to spare above the floor (1 is torn from them). The round-end lock's
 * eligibility. Pure. list: [{ id, hp, max, hasFragment }]. Returns ids.
 */
export function armyRaisePlan(list = []) {
  const raise = [];
  for (const o of list ?? []) {
    if (!o?.id || o.hasFragment) continue;
    if ((Number(o.hp) || 0) <= 0) continue;
    if ((Number(o.max) || 0) - 1 < MAX_HP_FLOOR) continue;
    raise.push(o.id);
  }
  return raise;
}

/**
 * Who takes the Servant step at an Army round start: EVERY Nox Servant (ruling 2026-12-04:
 * the step itself decides tear / mark / grow / keep / wait), not only those the raise would
 * pick. Pure. list: [{ id, isServant }]. Returns ids. The raise (armyRaisePlan) is then run
 * on the other owners only.
 */
export function armyServantIds(list = []) {
  return (list ?? []).filter((o) => o?.id && o.isServant).map((o) => o.id);
}

/** A raised owner's current HP once Max drops by `wound`: clamped, never raised. Pure. */
export function raisedOwnerHp({ ownerHp, ownerMax, wound } = {}) {
  return Math.min(whole(ownerHp), Math.max(0, whole(ownerMax) - Math.max(0, whole(wound))));
}

/**
 * Who gets this round's follow-up turn: a standing fragment (hp > 0, permanent ones
 * included) not already stamped for this round (idempotency = followUp.round). Pure.
 * list: [{ id, hp, followRound }]. Returns ids.
 */
export function armyFollowPlan(list = [], round = 0) {
  const grant = [];
  for (const f of list ?? []) {
    if (!f?.id) continue;
    if ((Number(f.hp) || 0) <= 0) continue;
    if (f.followRound != null && (Number(f.followRound) || 0) === (Number(round) || 0)) continue;
    grant.push(f.id);
  }
  return grant;
}

let phaseTagOverride = null;
/** Test seam: fn(director, tag) -> holder | null. Null restores boss-rules.js. */
export function setPhaseTagResolver(fn) { phaseTagOverride = typeof fn === "function" ? fn : null; }
async function resolvePhaseTag(director, tag) {
  if (phaseTagOverride) return phaseTagOverride(director, tag);
  try {
    const path = "../../battle-director/boss-rules/boss-rules.js";
    return (await import(path)).bossPhaseTag(director, tag) ?? null;
  } catch { return null; }
}

/**
 * Take back every follow-up turn still unplayed this round (Nidhogg fell before his
 * fragments acted). Permanent fragments survive his fall, so theirs must be revoked
 * explicitly: they end with 0 turns and no stamp. Called by destroyAllFragments (the
 * boss-cycle onDown row). Returns the count.
 */
export function revokeArmyGrants(ctx) {
  const dc = ctx?.dCombat;
  if (!dc || typeof dc.revokeFollowUps !== "function") return 0;
  const leaders = new Set();
  for (const c of fragmentCombatants(ctx)) {
    if (c.followUp && c.followUp.round === dc.round && c.followUp.leaderId) leaders.add(c.followUp.leaderId);
  }
  let n = 0;
  for (const id of leaders) n += dc.revokeFollowUps(id);
  if (n) ctx.log?.(`Army of the Damned: ${n} follow-up turn(s) revoked`);
  return n;
}

function ownerUuidOf(c) {
  return c?.tokenDoc?.flags?.[FLAG_NS]?.soulFragmentOwner ?? null;
}

function markAe(actor) {
  try { return actor?.effects?.find?.((e) => e?.flags?.[FLAG_NS]?.soulFragmentMark === true) ?? null; }
  catch { return null; }
}

function fragmentState(actor) {
  const f = markAe(actor)?.flags?.[FLAG_NS] ?? {};
  return { spawnRound: whole(f.soulSpawnRound), calledRound: whole(f.soulCalledRound), returned: f.soulReturned === true };
}

function tornAe(actor) {
  try { return actor?.effects?.find?.((e) => e?.flags?.[FLAG_NS]?.soulTorn === true) ?? null; }
  catch { return null; }
}

function stolenFrom(actor) {
  return whole(tornAe(actor)?.flags?.[FLAG_NS]?.soulStolen);
}

/** The eaten part of what `actor` has lost (Fragment Eater): held by no fragment. */
function eatenFrom(actor) {
  return whole(tornAe(actor)?.flags?.[FLAG_NS]?.soulEaten);
}

/** What `actor`'s fragment should hold: the loss less the eaten part. */
function heldFrom(actor) {
  return heldLoss({ stolen: stolenFrom(actor), eaten: eatenFrom(actor) });
}

/** The standing, unpaid fragment of a player (an eaten one waiting for removal is not). */
function liveFragmentOf(ctx, ownerUuid) {
  return fragmentCombatants(ctx).find((c) => ownerUuidOf(c) === ownerUuid
    && propNum(c.actorDoc, "current_hp") > 0
    && markAe(c.actorDoc)?.flags?.[FLAG_NS]?.soulReturned !== true) ?? null;
}

/** Standing, unpaid, not-eaten fragment combatants (hp > 0, with a mark AE). */
function standingFragments(ctx) {
  return fragmentCombatants(ctx).filter((c) => propNum(c.actorDoc, "current_hp") > 0
    && markAe(c.actorDoc) && markAe(c.actorDoc).flags?.[FLAG_NS]?.soulReturned !== true
    && markAe(c.actorDoc).flags?.[FLAG_NS]?.soulEatenAt == null);
}

// ── The ONE Soul Confluence planner ─────────────────────────────────────────
// The show (every client) must pour into the fragment the engine merges into, so the host plans once from the
// engine's own inputs (standing fragments, real party slots, the remnant flag), hands { recipientId, donorIds,
// remnantIds } to the show in the animation payload (director-animation.js), and mergeFragments plans from the
// same function at RESOLVE (it reuses the dispatched plan while its fragments still stand, and warns on a mismatch).

/** Fragments as planConfluence reads them: the engine's inputs, one place. */
function confluenceList(ctx) {
  const pl = players(ctx);
  const standing = standingFragments(ctx);
  return {
    standing,
    list: standing.map((c) => ({
      id: c.tokenDoc?.id, hp: propNum(c.actorDoc, "current_hp"), max: propNum(c.actorDoc, "max_hp"),
      slot: pl.findIndex((p) => p.actorDoc?.uuid === ownerUuidOf(c)),
      permanent: isPermanentSoulFragment(c.actorDoc),
    })),
  };
}

/** One console.info line: the recipient and each fragment's hp / max / slot (ctx.log does not reach the console). */
function logConfluence(tag, plan, list) {
  const frag = (f) => `${f.id} hp ${f.hp}/${f.max} slot ${f.slot}${f.permanent ? " permanent" : ""}`;
  console.info(`[SoulTithe] Confluence ${tag}: recipient ${plan ? plan.recipientId : "none"}; donors ${plan ? plan.donorIds.join(",") : "-"}; fragments [${list.map(frag).join(" | ")}]`);
}

function logStrike(tag, fragmentId, list) {
  console.info(`[SoulTithe] Strike ${tag}: fragment ${fragmentId ?? "none"}; fragments [${list.map((f) => `${f.id} hp ${f.hp}/${f.max} slot ${f.slot}`).join(" | ")}]`);
}

/** Plans made at dispatch, by action instance id (module memory only: nothing persisted). */
const dispatchedConfluence = new Map();   // action id -> { plan, remnant } | { strike: the planned fragment id }
const confluenceActionId = (director) => director?.ctx?.actionResult?._instanceId ?? null;

/** What the show carries: { recipientId, donorIds, remnantIds } or null. */
function confluencePayload(plan) {
  return plan ? { recipientId: plan.recipientId, donorIds: [...plan.donorIds], remnantIds: [...(plan.remnantIds ?? [])] } : null;
}

/**
 * Host, at animation dispatch: the plan for the running action when its skill has a `mergeFragments` row
 * ({ recipientId, donorIds, remnantIds }) or a `strikeFragment` row ({ fragmentId }), else null. Remembered by
 * action id for the engine action. Never throws (a show without a plan falls back to its own).
 */
export async function fragmentPlanForAction(director) {
  try {
    const ar = director?.ctx?.actionResult;
    const item = ar?.skillUuid ? await fromUuid(ar.skillUuid) : null;
    const rows = Object.values(item?.system?.props?.effect_table ?? {});
    const strikeRow = rows.find((r) => /^\s*strikeFragment\b/.test(String(r?.conflict_action ?? "")));
    const row = rows.find((r) => /^\s*mergeFragments\b/.test(String(r?.conflict_action ?? "")));
    if (!row && !strikeRow) return null;
    const ctx = { dCombat: director.dCombat, director };
    if (!row) {
      // Soul Strike: the throw is the top standing fragment (hit / miss only changes the loss, which each client reads from the card)
      const { list } = confluenceList(ctx);
      const top = planStrike({ list, hit: false, pierceMiss: false });
      logStrike("dispatch", top?.fragmentId, list);
      const sid = confluenceActionId(director);
      if (sid != null && top) { dispatchedConfluence.clear(); dispatchedConfluence.set(sid, { strike: top.fragmentId }); }
      return top ? { fragmentId: top.fragmentId } : null;
    }
    const remnant = await remnantOn(ctx, parseOptionText(row.conflict_action).remnant);
    const { list } = confluenceList(ctx);
    const plan = planConfluence(list, { remnant });
    logConfluence("dispatch", plan, list);
    const id = confluenceActionId(director);
    if (id != null) { dispatchedConfluence.clear(); dispatchedConfluence.set(id, { plan, remnant }); }
    return confluencePayload(plan);
  } catch (e) { console.warn("[SoulTithe] fragmentPlanForAction failed", e); return null; }
}

/** `mergeFragments show=none remnant=x` -> { remnant: "x" } (the row text's key=value words). */
function parseOptionText(text) {
  const o = {};
  for (const w of String(text ?? "").trim().split(/\s+/).slice(1)) { const i = w.indexOf("="); if (i > 0) o[w.slice(0, i)] = w.slice(i + 1); }
  return o;
}

/**
 * RESOLVE: the plan to merge by. The fresh plan, unless the dispatched one (same action) still stands whole
 * (recipient and donors all standing) and differs: then the dispatched plan wins, so the merge goes where the
 * show poured, and both are warned. Pure but for the console.
 */
export function chooseConfluencePlan(fresh, dispatched, list) {
  if (!dispatched?.plan) return fresh;
  const ids = new Set(list.map((f) => f.id));
  const d = dispatched.plan;
  const same = fresh && fresh.recipientId === d.recipientId && fresh.donorIds.join() === d.donorIds.join();
  if (same) return fresh;
  console.warn("[SoulTithe] Confluence plan at RESOLVE differs from the plan at dispatch", { dispatched: d, fresh });
  if (![d.recipientId, ...d.donorIds].every((id) => ids.has(id))) return fresh;
  const hp = (id) => whole(list.find((f) => f.id === id)?.hp);
  const gain = d.donorIds.reduce((n, id) => n + (new Set(d.remnantIds ?? []).has(id) ? remnantGive(hp(id)) : hp(id)), 0);
  return { ...d, gain };
}

// ── Writes ──────────────────────────────────────────────────────────────────

function tornChange(total) {
  return { key: "max_hp", mode: 2, value: String(-total), priority: 20 };
}

function tornAeData(total) {
  return {
    name: TORN_AE_NAME,
    img: TORN_ICON,
    transfer: false,
    disabled: false,
    description: "Part of this soul is held by a Soul Fragment. Destroy the fragment to take it back.",
    changes: [tornChange(total)],
    flags: {
      [FLAG_NS]: {
        soulTorn: true,
        soulStolen: total,
        // Never ticked, never reseeded; the event owns it. conflictScoped is what
        // keeps the scene-end sweep able to remove it anyway (isTransientAE).
        directorPermanent: true,
        conflictScoped: true,
      },
    },
  };
}

// ── CSB create stamps (perf, 2026-12-13) ────────────────────────────────────
// Custom System Builder's CustomActiveEffect._onCreateOperation follows EVERY ActiveEffect create with four
// sequential setFlag writes (originalParentId, originalId, originalUuid, isFromTemplate), skipped only when
// `originalUuid` is already set. Each is a document update every client recomputes the sheet for. Pre-stamped
// with the values CSB itself would write (the id is chosen here and kept with keepId), the create is one write.
// Effects created inside a token's delta (spawnFragments) fire no create operation at all; stamped the same way
// they look exactly like the ones CSB stamps.

/** A fresh document id: Foundry's own when loaded, else 16 random alphanumerics (bare Node). */
export function newDocId() {
  try { const id = globalThis.foundry?.utils?.randomID?.(); if (id) return id; } catch { /* bare Node */ }
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 16; i++) id += a[Math.floor(Math.random() * a.length)];
  return id;
}

/** `data` with `_id` and CSB's four origin flags pre-stamped (see above). Pure; returns a new object. */
export function withCsbOrigin(data, { id, parentId, parentUuid }) {
  let scope = "custom-system-builder";
  try { scope = globalThis.game?.system?.id || scope; } catch { /* bare Node */ }
  const csb = data?.flags?.[scope] ?? {};
  return {
    ...data,
    _id: id,
    flags: {
      ...(data?.flags ?? {}),
      [scope]: { ...csb, originalParentId: parentId, originalId: id, originalUuid: `${parentUuid}.ActiveEffect.${id}`, isFromTemplate: false },
    },
  };
}

/** Create one AE on `actor` in ONE write (CSB origin pre-stamped, id kept). */
async function createStampedAe(actor, data) {
  const id = newDocId();
  return actor.createEmbeddedDocuments("ActiveEffect", [withCsbOrigin(data, { id, parentId: actor.id, parentUuid: actor.uuid })], { keepId: true });
}

/** Add to what `actor` has lost. The AE is one per player and holds the total. */
async function addStolen(actor, amount) {
  if (amount <= 0) return;
  const ae = tornAe(actor);
  if (!ae) {
    await createStampedAe(actor, tornAeData(amount));
    return;
  }
  const total = stolenFrom(actor) + amount;
  await ae.update({ changes: [tornChange(total)], [`flags.${FLAG_NS}.soulStolen`]: total });
}

async function clearTorn(actor) {
  const ae = tornAe(actor);
  if (ae) await ae.delete();
}

/**
 * A destroyed fragment's refund: give back what it held. With nothing eaten that is
 * the whole Soul-Torn (the original behaviour); with an eaten part, the AE stays and
 * keeps exactly that part until the battle ends.
 */
async function releaseHeld(actor) {
  const ae = tornAe(actor);
  if (!ae) return;
  const { keep: eaten } = refundSplit({ stolen: stolenFrom(actor), eaten: eatenFrom(actor) });
  if (eaten <= 0) { await ae.delete(); return; }
  await ae.update({ changes: [tornChange(eaten)], [`flags.${FLAG_NS}.soulStolen`]: eaten, [`flags.${FLAG_NS}.soulEaten`]: eaten });
}

/** Book an eat on the owner's ledger. Idempotent (eatFragment), so a re-run is safe. */
async function bookEaten(actor) {
  const ae = tornAe(actor);
  if (!ae) return 0;
  const { eaten } = eatFragment({ stolen: stolenFrom(actor), eaten: eatenFrom(actor), fragmentHp: 0 });
  if (eaten !== eatenFrom(actor)) await ae.update({ [`flags.${FLAG_NS}.soulEaten`]: eaten });
  return eaten;
}

/**
 * Tell the world this actor's Max HP moved. An AE change fires no updateActor, and
 * the HUD's Max, the banner and Crisis all listen for it. `diff: false` sends it
 * even though the value is unchanged.
 */
async function touchActor(actor, hp = null) {
  // `hp`: a clamp to write in the same update (runLock's Servant / fixed-raise clamp): one owner write, not two.
  await actor.update({ "system.props.current_hp": hp ?? propNum(actor, "current_hp") }, { diff: false });
}

/** The fragment's Max / HP. No write when it already holds both (a new fragment is born at its full amount). */
async function setFragmentHp(c, hp, max) {
  const p = c?.actorDoc?.system?.props ?? {};
  const same = (cur, want) => cur !== "" && cur != null && Number(cur) === Number(want);
  if (same(p.max_hp, max) && same(p.current_hp, hp)) return;
  await c.actorDoc.update({ "system.props.max_hp": max, "system.props.current_hp": hp });
}

function markAeData(round, { permanent = false } = {}) {
  return {
    name: "Soul Fragment",
    img: FRAGMENT_ICON,
    transfer: false,
    disabled: false,
    changes: [],
    flags: {
      [FLAG_NS]: {
        soulFragmentMark: true,
        soulSpawnRound: round,
        soulCalledRound: 0,
        soulReturned: false,
        ...(permanent ? { soulPermanent: true } : {}),
        directorPermanent: true,
        conflictScoped: true,
      },
    },
  };
}

// "Called" marker (Nox Legion tuning, 2026-11-20). A fragment that has Called at
// least once carries this visible status, so the AI can read what the eaters
// need (`creature_has_status "Called"` on Devour Soul / Soul Sever) and players
// can see which fragments a Fragment Eater may take. The source of truth stays
// `soulCalledRound` on the mark; the marker only mirrors it and never decides.
export const CALLED_STATUS = "Called";

function calledAeData() {
  return {
    name: CALLED_STATUS,
    img: "icons/svg/eye.svg",
    transfer: false,
    disabled: false,
    changes: [],
    description: "<p>This Soul Fragment has Called. A Fragment Eater can now take it.</p>",
    flags: { [FLAG_NS]: { soulCalledMark: true, directorPermanent: true, conflictScoped: true } },
  };
}

async function markCalled(actor) {
  try {
    if (!actor || actor.effects?.find?.((e) => e?.flags?.[FLAG_NS]?.soulCalledMark === true)) return;
    await actor.createEmbeddedDocuments("ActiveEffect", [calledAeData()]);
  } catch (e) { console.warn("[soul-tithe] Called marker failed", e); }
}

/**
 * Which of the owner's ActiveEffects must be left out of its "status-free" sheet?
 * Pure; the predicates are the engine's own (skill-effects.js `isBuffOrDebuffAE`, the same
 * one Cleanse / on-KO cleanse use, and `isTransientAE`), passed in so this stays node-testable.
 * Dropped: disabled effects, buffs/debuffs (tags), and transient effects (director-applied,
 * duration-bearing, or tagged). Kept: gear transfer AEs, passives, persistent_counter
 * trackers (isBuffOrDebuffAE already refuses those) and the event's own Soul-Torn
 * (conflictScoped makes isTransientAE call it transient, but it is not a stat status).
 * Returns the Set of effect ids to drop.
 */
export function transientEffectIds(effects, { isBuffOrDebuff, isTransient } = {}) {
  const drop = new Set();
  for (const e of effects ?? []) {
    if (!e) continue;
    const id = e.id ?? e._id;
    if (id == null) continue;
    if (e.flags?.[FLAG_NS]?.soulTorn === true) continue;
    if (e.disabled === true || isBuffOrDebuff?.(e) || isTransient?.(e)) drop.add(id);
  }
  return drop;
}

let _statusFreeWarned = false;

/**
 * The owner's DEF / MDEF with every transient buff / debuff / status removed, computed by CSB
 * itself (exact by construction, 2026-11-23). An in-memory, unsaved copy of the owner is built
 * from its source data minus the transient AEs and constructed through the world's Actor
 * document class: Foundry's constructor runs prepareData -> CustomActor.prepareDerivedData ->
 * TemplateSystem.prepareData, i.e. the real prop computation incl. clamps, armor floors and AE
 * priority order. Nothing is saved or registered (no parent, no collection, no create call).
 * Returns { def, mdef } as rounded integers, or null (caller keeps the template's 6/6).
 * `ActorClass` and `preds` are injectable for tests.
 */
export function ownerStatusFreeSheet(owner, { ActorClass, preds, useMemo = false, prime = false, fast = true, onStale = null, cloneKind = "soul-tithe:sheet-miss" } = {}) {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const measure = (name) => { try { if (t0) performance.measure(name, { start: t0, end: performance.now() }); } catch { /* no perf API */ } };
  let kind = prime ? "soul-tithe:sheet-prime" : cloneKind;
  try {
    if (!owner) return null;
    const live = _liveEffects(owner);
    const drop = transientEffectIds(live, preds);
    if (prime && drop.size > 0) { kind = "soul-tithe:sheet-prime-skip"; return null; }   // a capture never clones
    const sig = _sheetSignature(owner, drop);
    const memoKey = sig && (!ActorClass || useMemo) ? (owner.uuid ?? owner.id ?? "?") : null;
    if (memoKey) {
      const hit = _sheetMemo.get(memoKey);
      if (hit && hit.sig === sig) { kind = prime ? "soul-tithe:sheet-prime-hit" : "soul-tithe:sheet"; return hit.value ? { ...hit.value } : null; }
    }
    // Fast path (2026-12-13, stall fix): nothing to drop -> the status-free copy would be built
    // from exactly the owner's own source data, so CSB derives exactly the values the live owner
    // already holds. Read them; no clone. Proven equal on the real party in the Snapshot Runner
    // (tools/handoffs/soul-tithe-stall-fix.md). ANY dropped effect, even a disabled or changeless
    // one, takes the clone: AE gates (aeWhen / aeBuffDebuffWhen / statuses) read effect PRESENCE.
    let value = fast && drop.size === 0 ? _liveSheet(owner) : null;
    if (value) kind = prime ? "soul-tithe:sheet-prime-live" : "soul-tithe:sheet-live";
    else {
      if (prime) return null;   // a capture never clones: the clone is the 40-140 ms stall
      // Spawn (2026-12-19): a value known under an older signature stands in now; the exact inputs are
      // handed to onStale, and the caller clones them after the show (settleProvisionalSheets).
      const old = onStale && memoKey ? _sheetMemo.get(memoKey) : null;
      if (old?.value) {
        let snap = null;
        try { snap = _sheetSnapshot(owner, { ActorClass, drop, sig, memoKey }); } catch { /* clone now instead */ }
        if (snap) { onStale(snap); kind = "soul-tithe:sheet-stale"; return { ...old.value }; }
      }
      value = _computeOwnerStatusFreeSheet(owner, { ActorClass, preds, drop });
    }
    if (memoKey && value) _sheetMemo.set(memoKey, { sig, value });
    return value ? { ...value } : null;
  } finally {
    // Named apart so a Staging run can count them: sheet (memo hit), sheet-live (fast path),
    // sheet-miss (clone inside the spawn), sheet-stale (an older value stood in), sheet-seed (clone at
    // conflict start), sheet-prime-* (a capture; never clones). sheet-settle: see settleSheetSnapshot.
    measure(kind);
  }
}

/** The exact inputs of a status-free sheet: the owner's source minus the dropped effects, and its signature. */
function _sheetSnapshot(owner, { ActorClass, drop, sig, memoKey }) {
  const data = owner.toObject();
  data.effects = (data.effects ?? []).filter((e) => !drop.has(e._id));
  return { data, sig, memoKey, ActorClass };
}

/** Test seam (Snapshot Runner): the snapshot the spawn would keep for this owner right now. */
export function ownerSheetSnapshotForTest(owner, { preds = _predsCache } = {}) {
  const drop = transientEffectIds(_liveEffects(owner), preds);
  return _sheetSnapshot(owner, { drop, sig: _sheetSignature(owner, drop), memoKey: owner.uuid ?? owner.id ?? "?" });
}

/**
 * Clone a snapshot (CSB derives DEF / MDEF from the spawn-time inputs, not the live owner) and record
 * the value under the snapshot's signature. Returns { def, mdef } or null.
 */
export function settleSheetSnapshot(snap) {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  try {
    const value = _cloneSheetValue(snap?.data, snap?.ActorClass);
    if (value && snap.memoKey && snap.sig) _sheetMemo.set(snap.memoKey, { sig: snap.sig, value });
    return value ? { ...value } : null;
  } finally {
    try { if (t0) performance.measure("soul-tithe:sheet-settle", { start: t0, end: performance.now() }); } catch { /* no perf API */ }
  }
}

function _liveEffects(owner) {
  try { return owner?.effects?.contents ?? [...(owner?.effects ?? [])]; } catch { return []; }
}

/** The live owner's own prepared DEF / MDEF, rounded; null when either is unreadable. */
function _liveSheet(owner) {
  const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const p = owner?.system?.props;
  const def = num(p?.defense), mdef = num(p?.magic_defense);
  if (!Number.isFinite(def) || !Number.isFinite(mdef)) return null;
  return { def: Math.round(def), mdef: Math.round(mdef) };
}

/**
 * Per-owner memo of the status-free sheet (2026-12-13). Keyed by owner uuid; valid while the
 * signature is unchanged (no TTL). The signature covers only what the status-free value is a
 * function of: the owner's source props minus volatile resources, the KEPT effects (the dropped
 * ones are removed from the copy, so a status coming or going never invalidates), the items and
 * their effects. Contents, not `_stats.modifiedTime`: a charge counter ticking on a permanent AE
 * or a consumable's quantity changing does not move DEF. A null result is never cached.
 */
const _sheetMemo = new Map();
export function clearOwnerSheetMemo() { _sheetMemo.clear(); _itemSigCache.clear(); }
/** Test / Staging seam: how many owners have a memoised sheet. */
export function ownerSheetMemoSize() { return _sheetMemo.size; }
/** Whether the value kept for this owner is the one for its inputs right now. */
export function ownerSheetIsCurrent(owner, { preds = _predsCache } = {}) {
  const hit = _sheetMemo.get(owner?.uuid ?? owner?.id ?? "?");
  return !!hit && hit.sig === _sheetSignature(owner, transientEffectIds(_liveEffects(owner), preds));
}

/** One frame (rAF) with a timer fallback: a hidden tab runs no rAF. */
function framePause() {
  return new Promise((res) => {
    let done = false;
    const go = () => { if (!done) { done = true; res(); } };
    try { globalThis.requestAnimationFrame?.(go); } catch { /* timer below */ }
    setTimeout(go, 50);
  });
}

/**
 * After the show, before anyone can target a fragment: clone each provisional owner sheet from its
 * spawn-time snapshot, one hero per frame, and correct the fragment's DEF / MDEF mods once if the
 * exact value differs from the one it was born with. Never throws; a failure keeps the born value.
 * `pause` false (nobody watches): no frame between heroes, a hidden tab would stretch it to ~1 s each.
 */
export async function settleProvisionalSheets(ctx, list, { pause = true } = {}) {
  for (let i = 0; i < (list?.length ?? 0); i++) {
    const r = list[i];
    try {
      if (i && pause) await framePause();
      const td = r.combatant?.tokenDoc;
      if (!td || (td.parent?.tokens?.get && !td.parent.tokens.get(td.id))) continue;   // the fragment is gone
      const value = settleSheetSnapshot(r.snap);
      if (!value) { ctx.warn(`${r.name}: exact DEF/MDEF unavailable, fragment keeps its provisional mods`); continue; }
      const mods = fragmentDefenseMods({ ownerDef: value.def, ownerMdef: value.mdef, fragDex: r.fragDex, fragIns: r.fragIns });
      if (!mods || (mods.def_mod === r.born?.def_mod && mods.mdef_mod === r.born?.mdef_mod)) continue;
      await r.combatant.actorDoc.update({ "system.props.def_mod": mods.def_mod, "system.props.mdef_mod": mods.mdef_mod });
      ctx.log(`${r.name}: DEF/MDEF mods settled ${r.born?.def_mod}/${r.born?.mdef_mod} -> ${mods.def_mod}/${mods.mdef_mod}`);
    } catch (e) { try { ctx.warn(`${r.name}: DEF/MDEF settle threw — provisional mods kept`, e); } catch { /* */ } }
  }
}

let _seedRun = Promise.resolve();
/** Test seam: resolves when the last conflict-start seeding has finished. */
export function seedOwnerSheetsDone() { return _seedRun; }
/**
 * Conflict start: a hero that enters carrying a status, with no value or an out-of-date one (the memo outlives a
 * battle; gear changed since), is cloned once. A frame before each, so the conflict's own path never pays it.
 */
export function seedOwnerSheets(actors, { preds = _predsCache } = {}) {
  _seedRun = (async () => {
    for (const a of actors ?? []) {
      try {
        if (!a?.uuid || ownerSheetIsCurrent(a, { preds })) continue;
        await framePause();
        ownerStatusFreeSheet(a, { preds, cloneKind: "soul-tithe:sheet-seed" });
      } catch { /* seeding never breaks the conflict */ }
    }
  })();
  return _seedRun;
}

// ---- Free capture: record a hero's sheet whenever it holds NO transient effect ----
// 2026-12-13 stall fix: the idle PRIME (a 40-140 ms clone per hero, ~260 runs a battle, 7 paid
// off) is gone. A capture only reads the live owner (signature + two props, ~1 ms) and never
// clones, so it is safe while a show plays. A spawn that finds no memo and a carried status
// clones as it always did (rare: the signature ignores statuses, counters and HP).
let _captureHooks = false;
const _captureTimers = new Map();
let _predsCache = null;
/** Test seam: seed (or clear) the cached engine predicates. */
export function setSheetPredicatesForTest(p) { _predsCache = p ?? null; }
/** The party heroes of a conflict ctx (non-fragment, side "party"). */
function partyHeroActors(ctx) {
  const out = [];
  for (const c of ctx?.dCombat?.combatants ?? []) {
    try { if (c?.side === "party" && c.actorDoc && !isFragmentActor(c.actorDoc)) out.push(c.actorDoc); } catch { /* */ }
  }
  return out;
}
/** Record each actor's sheet if it can be read for free (no transient effect). GM client only. */
export function primeOwnerSheets(actors, { preds = _predsCache } = {}) {
  if (globalThis.game?.user && !globalThis.game.user.isGM) return 0;
  if (!preds) return 0;
  let n = 0;
  for (const a of actors ?? []) {
    try { if (a?.uuid && ownerStatusFreeSheet(a, { preds, prime: true })) n++; } catch { /* best effort */ }
  }
  return n;
}
/** Re-capture a hero (debounced) when its AEs / items / data change. Installed once, GM only. */
export function installSheetPrimeHooks(getHeroUuids) {
  if (_captureHooks || typeof Hooks === "undefined" || !globalThis.game?.user?.isGM) return;
  _captureHooks = true;
  const touch = (actor) => {
    try {
      if (!actor?.uuid || !getHeroUuids().has(actor.uuid)) return;
      clearTimeout(_captureTimers.get(actor.uuid));
      _captureTimers.set(actor.uuid, setTimeout(() => { _captureTimers.delete(actor.uuid); primeOwnerSheets([actor]); }, 400));
    } catch { /* */ }
  };
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "createItem", "updateItem", "deleteItem"]) {
    Hooks.on(h, (doc) => touch(doc?.parent?.documentName === "Item" ? doc.parent.parent : doc?.parent));
  }
  Hooks.on("updateActor", (actor, changes) => { if (!isVolatileActorChange(changes)) touch(actor); });
  // The moment before a hero's first status lands is its last free read: capture it then
  // (synchronous, ~1 ms; a no-op when the hero already carries a transient effect).
  Hooks.on("preCreateActiveEffect", (doc) => {
    try {
      const actor = doc?.parent;
      if (actor?.documentName === "Actor" && actor.uuid && getHeroUuids().has(actor.uuid)) primeOwnerSheets([actor]);
    } catch { /* */ }
  });
}
let _heroUuids = new Set();
/** Props that move in play without being able to change DEF / MDEF (def derives from dex/ins, mods, gear, AEs). */
const VOLATILE_PROP = /^(current_(hp|mp|ip|health|mind)|hp|mp|ip|fabula_points?|fp|zero_power_value|shield_value)$/;   // fabula_point = the real prop (Staging 12-13: FP spends broke the memo)
export function isVolatileActorChange(changes) {
  try {
    const flat = globalThis.foundry?.utils?.flattenObject ? globalThis.foundry.utils.flattenObject(changes ?? {}) : null;
    const keys = flat ? Object.keys(flat) : _flatKeys(changes);
    return keys.length > 0 && keys.every((k) => {
      if (k.startsWith("_stats") || k.startsWith("flags.") || k === "_id") return true;
      const m = /^system\.props\.([^.]+)/.exec(k);
      return !!m && VOLATILE_PROP.test(m[1]);
    });
  } catch { return false; }
}
function _flatKeys(o, pre = "", out = []) {
  for (const [k, v] of Object.entries(o ?? {})) {
    const key = pre ? `${pre}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) _flatKeys(v, key, out); else out.push(key);
  }
  return out;
}
function _stableProps(props) {
  if (!props || typeof props !== "object") return "";
  const parts = [];
  for (const k of Object.keys(props).sort()) {
    if (VOLATILE_PROP.test(k)) continue;
    const v = props[k];
    parts.push(`${k}=${typeof v === "object" ? JSON.stringify(v) : v}`);
  }
  return parts.join(";");
}
// Module flags on an effect that are pure bookkeeping (charge counters, once-per-scene marks).
// Audited 2026-12-13: nothing in the derivation path (CSB, applyActiveEffects wrappers, the AE gate
// syntax, csb-ae-round-up) reads them; it reads roundUp / category / directorAppliedBy, which stay.
// An unknown key is KEPT in the signature (an extra recompute, never a stale value).
const AE_BOOKKEEPING_FLAG = /charges$|usedscene$|count$/i;
function _effectSig(e) {
  try {
    const s = e?._source ?? e;
    const fl = s?.flags ?? {};
    const ns = {};
    for (const [k, v] of Object.entries(fl[FLAG_NS] ?? {})) if (!AE_BOOKKEEPING_FLAG.test(k)) ns[k] = v;
    return JSON.stringify([e.id ?? e._id, s.name, !!(e.disabled ?? s.disabled), s.transfer ?? null, s.origin ?? null,
      s.statuses ?? null, s.changes ?? null, s.duration ?? null, s.system ?? null, ns,
      Object.entries(fl).filter(([k]) => k !== FLAG_NS)]);
  } catch { return `${e?.id ?? e?._id}:${e?._stats?.modifiedTime ?? Math.random()}`; }
}
// Items: content minus `system.props.item_quantity` (a consumable count) and _stats, cached per
// item by its own + its effects' modifiedTime, so a steady signature costs a Map lookup per item.
// The stamp alone is not trusted: any item / item-AE write also drops the entry through the hooks
// below (every client, from module load). The Snapshot Runner's stand-in server never bumps
// modifiedTime, and a stamp-only cache returned a stale DEF there after an unequip.
const _itemSigCache = new Map();
if (typeof Hooks !== "undefined" && typeof Hooks.on === "function") {
  const forget = (doc) => {
    try {
      const item = doc?.documentName === "Item" ? doc : doc?.parent?.documentName === "Item" ? doc.parent : null;
      if (item) { _itemSigCache.delete(item.uuid); _itemSigCache.delete(item.id); }
    } catch { /* */ }
  };
  for (const h of ["createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
    try { Hooks.on(h, forget); } catch { /* */ }
  }
}
function _itemSig(i) {
  const effs = i?.effects?.contents ?? [...(i?.effects ?? [])];
  const stamp = `${i?._stats?.modifiedTime ?? ""}|${effs.map((e) => `${e.id}:${e._stats?.modifiedTime ?? ""}:${e.disabled ? 1 : 0}`).join(",")}`;
  const key = i?.uuid ?? i?.id;
  const hit = key != null ? _itemSigCache.get(key) : null;
  if (hit && hit.stamp === stamp) return hit.sig;
  let sig;
  try {
    const s = i?._source ?? i;
    const body = JSON.stringify(s, function (k, v) {
      if (this === s && (k === "_stats" || k === "effects")) return undefined;
      if (k === "item_quantity" && this === s?.system?.props) return undefined;
      return v;
    });
    sig = `${i?.id}#${_hash(body)}#${effs.map(_effectSig).map(_hash).join(".")}`;
  } catch { sig = `${i?.id}:${stamp}`; }
  if (key != null) _itemSigCache.set(key, { stamp, sig });
  return sig;
}
function _hash(str) {   // FNV-1a 32 bit, hex; a collision can only cost a stale memo on two identical-length edits
  let h = 0x811c9dc5;
  for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 0x01000193); }
  return `${(h >>> 0).toString(16)}:${str.length}`;
}
function _sheetSignature(owner, drop = new Set()) {
  try {
    if (!owner || typeof owner.toObject !== "function") return null;
    // Actor part: SOURCE props (the inputs; the prepared props also hold derived values that a
    // status moves) minus volatile resources, which cannot change DEF/MDEF.
    const src = owner._source ?? owner;
    const parts = [owner.name ?? "", src.system?.template ?? "", _stableProps(src.system?.props ?? owner.system?.props)];
    for (const e of _liveEffects(owner)) {
      if (drop.has(e?.id ?? e?._id)) continue;   // removed from the copy: cannot move the value
      parts.push(_effectSig(e));
    }
    parts.push("|");
    for (const i of owner.items?.contents ?? [...(owner.items ?? [])]) parts.push(_itemSig(i));
    return parts.join(",");
  } catch { return null; }
}

function _computeOwnerStatusFreeSheet(owner, { ActorClass, preds, drop } = {}) {
  try {
    const Cls = ActorClass ?? globalThis.CONFIG?.Actor?.documentClass ?? globalThis.Actor?.implementation;
    if (!owner || !Cls) return null;
    drop ??= transientEffectIds(_liveEffects(owner), preds);
    const data = owner.toObject();
    data.effects = (data.effects ?? []).filter((e) => !drop.has(e._id));
    return _cloneSheetValue(data, Cls);
  } catch (e) {
    if (!_statusFreeWarned) { _statusFreeWarned = true; console.warn("[soul-tithe] status-free owner sheet failed", e); }
    return null;
  }
}

function _cloneSheetValue(data, ActorClass) {
  try {
    const Cls = ActorClass ?? globalThis.CONFIG?.Actor?.documentClass ?? globalThis.Actor?.implementation;
    if (!data || !Cls) return null;
    const clone = new Cls(data);
    const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
    const def = num(clone.system?.props?.defense), mdef = num(clone.system?.props?.magic_defense);
    if (!Number.isFinite(def) || !Number.isFinite(mdef)) return null;
    return { def: Math.round(def), mdef: Math.round(mdef) };
  } catch (e) {
    if (!_statusFreeWarned) { _statusFreeWarned = true; console.warn("[soul-tithe] status-free owner sheet failed", e); }
    return null;
  }
}

/** The engine's shared predicates (dynamic: skill-effects.js needs Foundry globals to load). */
async function engineAePredicates() {
  // Cached after the first load: the spawn path and the captures then read them without an import.
  if (_predsCache) return _predsCache;
  const m = await import("../../battle-director/skill-effects.js");
  return (_predsCache = { isBuffOrDebuff: m.isBuffOrDebuffAE, isTransient: m.isTransientAE ?? null });
}

/**
 * A fragment's DEF / MDEF mirror its owner's STATUS-FREE values, snapshotted at spawn.
 * CSB derives them as: defense = def_mod has "+" ? dex_current + def_mod : def_mod;
 * magic_defense = ins_current + mdef_mod. Both mods are RELATIVE signed integer strings
 * ("+N" / "-N") against the fragment's own status-free dex_base / ins_base (default 6), so
 * with no statuses the computed value equals the owner's and the fragment's own Slow /
 * Dazed ... would move it, but the fragment layout floors dex_current/ins_current at 6, so only Swift/Clarity/Awake (+2) and AE-key statuses (Armor Break ...) do. Owner values are rounded first (a fractional value would be read as
 * x100 by the accuracy readers). Returns null when unreadable: the caller keeps 6/6.
 */
export function fragmentDefenseMods({ ownerDef, ownerMdef, fragDex = 6, fragIns = 6 } = {}) {
  const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const d = num(ownerDef), m = num(ownerMdef), dx = num(fragDex), i = num(fragIns);
  if (![d, m, dx, i].every(Number.isFinite)) return null;
  const sgn = (n) => (n < 0 ? String(n) : `+${n}`);
  const dd = Math.round(d) - Math.round(dx);
  // The DEF formula tests def_mod.includes('+'): a "-N" would be read as the ABSOLUTE value -N.
  // So a negative DEF diff (owner DEF below the fragment's dex basis) is written absolute: the
  // value stays correct, only the fragment's own Slow stops moving it. MDEF has no such test.
  return { def_mod: dd < 0 ? String(Math.round(d)) : sgn(dd), mdef_mod: sgn(Math.round(m) - Math.round(i)) };
}

/**
 * Ruling 2026-12-12 (user): no Soul Fragment is created during crystal rounds or from the Oath on (boss-cycle
 * fragmentSpawnBlocked). OPEN QUESTION for the user: do the Nox Servant's permanent-fragment "tear" / "respawn" steps
 * (runLock) still spawn in a crystal round? RULED 2026-12-12: no fragment on screen, period (false = blocked too; true = exempt).
 */
export const SERVANT_SPAWN_EXEMPT = false;
let servantExempt = SERVANT_SPAWN_EXEMPT;
/** Test seam: flip the exemption for one run; null restores the constant. */
export function setServantSpawnExempt(v) { servantExempt = v == null ? SERVANT_SPAWN_EXEMPT : !!v; }
let spawnBlockOverride = null;
/** Test seam: fn(director) -> boolean. Null restores boss-cycle.js fragmentSpawnBlocked. */
export function setSpawnBlockResolver(fn) { spawnBlockOverride = typeof fn === "function" ? fn : null; }
async function spawnBlocked(ctx) {
  if (spawnBlockOverride) return !!spawnBlockOverride(ctx.director);
  try {
    const path = "../../battle-director/boss-rules/boss-cycle.js";
    return !!(await import(path)).fragmentSpawnBlocked(ctx.director);
  } catch { return false; }
}

let spawnIoOverride = null;
/**
 * Test seam: { spawnTokens(opts) -> tokenDocs, stageOf(scene) } in place of director-init's
 * spawnLiveDirectorTokens and director-camera's stageOf. Null restores them.
 */
export function setFragmentSpawnIo(io) { spawnIoOverride = io && typeof io === "object" ? io : null; }
async function fragmentSpawnIo() {
  if (spawnIoOverride) return spawnIoOverride;
  const { spawnLiveDirectorTokens } = await import("../../battle-director/director-init.js");
  const { stageOf } = await import("../../battle-director/director-camera.js");
  return { spawnTokens: spawnLiveDirectorTokens, stageOf };
}

/** One fragment, through the batch (titheWound). */
async function spawnFragment(ctx, owner, slot, amount, round, { hold = false, permanent = false, servant = false, pending = null } = {}) {
  const [c] = await spawnFragments(ctx, [{ owner, slot, amount, hold, permanent, servant }], round, pending);
  return c ?? null;
}

/**
 * Spawn fragments, all of them in ONE Token create (perf 2026-12-13: each fragment used to be a create, a token
 * update, an actor update and a mark AE create plus CSB's four setFlag writes, ~100-230 ms frozen per fragment on
 * every client). Each token is born whole: its look, name and flags on the token, its actor's name / img / Max+HP /
 * DEF+MDEF mods / sprites / defeat style and its Soul Fragment mark in the token's actor DELTA (the fragment's
 * actor is synthetic: spawned enemy tokens are unlinked), so no write follows it.
 * `reqs` = [{ owner, slot, amount, hold, permanent, servant }]. Returns an array aligned with `reqs`: the new
 * combatant, or null for a refused / failed spawn (the others still get theirs).
 * `pending` (array): gets one record per fragment born with a provisional DEF/MDEF (settleProvisionalSheets).
 */
async function spawnFragments(ctx, reqs, round, pending = null) {
  const out = reqs.map(() => null);
  if (!reqs.length) return out;
  const blocked = await spawnBlocked(ctx);
  const live = [];
  reqs.forEach((r, k) => {
    if (!(r.servant && servantExempt) && blocked) {
      ctx.log(`no Soul Fragment for ${r.owner.actorDoc?.name}: none are created during crystal rounds or from the Oath on`);
      return;
    }
    live.push(k);
  });
  if (!live.length) return out;
  const template = findFragmentTemplate();
  if (!template) {
    for (const k of live) ctx.warn(`no world actor is flagged conflictObject "${FRAGMENT_OBJECT_ID}" — ${reqs[k].owner.actorDoc?.name} gets no fragment`);
    return out;
  }
  const io = await fragmentSpawnIo();
  const stage = io.stageOf(ctx.scene);
  const placement = fragmentPlacement(ctx.scene, template);   // other fragments are not in it: once is the same for all
  const tplProps = template.system?.props ?? {};               // a new delta is empty: the token actor reads these
  const sceneUuid = ctx.scene?.uuid ?? `Scene.${ctx.scene?.id}`;
  const holdUntil = serverTime() + 9000;
  let preds = _predsCache;
  if (!preds) { try { preds = await engineAePredicates(); } catch (e) { ctx.warn("status-free owner sheet unavailable", e); } }
  const plans = live.map((k) => {
    const { owner, slot, amount, hold = false, permanent = false } = reqs[k];
    const name = fragmentName(owner.actorDoc?.name);
    const ownerTexture = owner.tokenDoc?.texture ?? owner.actorDoc?.prototypeToken?.texture ?? null;
    const ownerSprite = owner.actorDoc?.system?.props?.sprite_battle || ownerTexture?.src || "";
    let free = null, snap = null;
    try { free = ownerStatusFreeSheet(owner.actorDoc, { preds, onStale: pending ? (x) => { snap = x; } : null }); }
    catch (e) { ctx.warn("status-free owner sheet unavailable", e); }
    const defMods = fragmentDefenseMods({
      ownerDef: free?.def, ownerMdef: free?.mdef,
      fragDex: tplProps.dex_base ?? 6, fragIns: tplProps.ins_base ?? 6,
    });
    if (!defMods) ctx.warn(`${owner.actorDoc?.name}: DEF/MDEF unreadable, fragment keeps the template's`);
    const tokenId = newDocId();
    const mark = withCsbOrigin(markAeData(round, { permanent }), {
      id: newDocId(), parentId: template.id, parentUuid: `${sceneUuid}.Token.${tokenId}.Actor.${template.id}`,
    });
    const tokenData = {
      _id: tokenId,
      name,
      alpha: FRAGMENT_ALPHA,
      texture: {
        tint: FRAGMENT_TINT,
        // Negative scaleX: it stands on the enemy side, so it faces the party.
        ...(ownerTexture?.src ? { src: ownerTexture.src, scaleX: -Math.abs(ownerTexture.scaleX ?? 1), scaleY: ownerTexture.scaleY ?? 1 } : {}),
      },
      flags: {
        [FLAG_NS]: {
          soulFragment: true,
          soulFragmentOwner: owner.actorDoc.uuid,
          conflictSpawned: true,
          // The pin has to be a token flag as well as on the combatant:
          // _resetRoundCounters recomputes turnsPerRound every round and after a reload.
          turnsPerRound: 0,
          // The name it is born with is the one it keeps: Token Mold would letter it, and a template whose
          // prototype links actor data would stamp the template's own name here (spawn-keep-name.js).
          [KEEP_NAME_FLAG]: name,
          // Born in its owner's look and, with an audience, hidden on every client until its own arrival
          // shows it. The hold is a server-time deadline, so an F5 or a missed broadcast only delays it.
          ...(hold ? { soulFxHoldUntil: holdUntil } : {}),
        },
      },
      delta: {
        _id: tokenId,   // a token's ActorDelta shares its token's id
        name,
        ...(owner.actorDoc?.img ? { img: owner.actorDoc.img } : {}),
        system: {
          props: {
            ...(defMods ? { def_mod: defMods.def_mod, mdef_mod: defMods.mdef_mod } : {}),
            max_hp: amount,
            current_hp: amount,
            default_facing_direction: owner.actorDoc?.system?.props?.default_facing_direction ?? "left",
            ...(ownerSprite ? { sprite_battle: ownerSprite, sprite_standard: ownerSprite } : {}),
          },
        },
        flags: { [FLAG_NS]: { defeatStyle: FRAGMENT_DEFEAT_STYLE } },
        effects: [mark],
      },
    };
    // exactCenter: the enemy formation would otherwise pick the spot and ignore the slot.
    return { k, name, amount, permanent, round, tokenId, mark, snap, defMods, fragDex: tplProps.dex_base ?? 6, fragIns: tplProps.ins_base ?? 6, exactCenter: fragmentAnchor(stage, slot, placement), tokenData };
  });
  let created = [];
  try {
    created = await io.spawnTokens({
      scene: ctx.scene, actorUuids: plans.map(() => template.uuid), disposition: -1, batch: true,
      perToken: plans.map((p) => ({ exactCenter: p.exactCenter, tokenData: p.tokenData })),
    }) ?? [];
  } catch (e) { ctx.warn("fragment spawn threw", e); created = []; }
  for (const p of plans) {
    const tokenDoc = created.find((t) => t?.id === p.tokenId) ?? null;
    if (!tokenDoc) { ctx.warn(`fragment spawn produced no token for ${p.name}`); continue; }
    const actor = tokenDoc.actor;
    // Safety net, silent when the delta landed (it should): a fragment without its mark is not a fragment to
    // the rules (liveFragmentOf), and its Max is the loss it holds. Each costs one write, and warns.
    try {
      if (!markAe(actor)) {
        ctx.warn(`${p.name}: the mark did not come with the token — written apart`);
        await createStampedAe(actor, markAeData(p.round, { permanent: p.permanent }));
      }
      if (propNum(actor, "max_hp") !== whole(p.amount) || propNum(actor, "current_hp") !== whole(p.amount)) {
        ctx.warn(`${p.name}: HP did not come with the token — written apart`);
        await actor.update({ "system.props.max_hp": p.amount, "system.props.current_hp": p.amount });
      }
    } catch (e) { ctx.warn(`${p.name}: post-spawn check threw`, e); }
    const c = ctx.dCombat.addCombatant({ tokenDoc, actorDoc: actor, side: "enemy", disposition: -1 });
    c.turnsPerRound = 0;
    c.turnsRemaining = 0;
    ctx.log(`${p.name} spawned at ${p.amount} HP`);
    if (p.snap && pending) pending.push({ combatant: c, snap: p.snap, born: p.defMods, name: p.name, fragDex: p.fragDex, fragIns: p.fragIns });
    out[p.k] = c;
  }
  return out;
}

async function refreshRoster(ctx) {
  try {
    const { refreshTurnActions } = await import("../../battle-director/director-round-banner.js");
    refreshTurnActions?.(ctx.dCombat);
  } catch (e) { ctx.warn("banner refresh threw", e); }
  try { Hooks.callAll("fu-director-roster-changed", { dCombat: ctx.dCombat, change: "add" }); } catch { /* observers only */ }
}

async function removeFragment(ctx, c) {
  const td = c?.tokenDoc ?? null;
  if (!td) return;
  try {
    const res = await globalThis.FUCompanion?.api?.experimental?.battleDirector?.removeCombatant?.({ tokenUuid: td.uuid });
    if (res?.ok) return;
  } catch (e) { ctx.warn("removeCombatant threw — deleting the token directly", e); }
  try {
    if (td.parent?.tokens?.get?.(td.id)) await td.parent.deleteEmbeddedDocuments("Token", [td.id]);
  } catch (e) { ctx.warn(`could not delete fragment token ${td.id}`, e); }
}

/**
 * Tokens left on the scene by a fight that ended without its teardown, and the
 * Soul-Torn left on the players by the same fight.
 */
async function sweepLeftovers(ctx) {
  try {
    const ids = (ctx.scene?.tokens?.contents ?? [])
      .filter((td) => isFragmentActor(td.actor))
      .map((td) => td.id);
    if (ids.length) await ctx.scene.deleteEmbeddedDocuments("Token", ids);
  } catch (e) { ctx.warn("stray fragment sweep threw", e); }
  for (const p of players(ctx)) {
    try { await clearTorn(p.actorDoc); }
    catch (e) { ctx.warn(`could not clear ${TORN_AE_NAME} from ${p.actorDoc?.name}`, e); }
  }
}

/**
 * A fragment at 0 HP whose token survived (auto-defeat off, a sim's lean mode) or
 * that reached 0 with no HP event at all. The owner still gets it back.
 */
async function sweepDestroyed(ctx) {
  // F5 safety for Soul Strike: a throw an F5 cut short is finished first (max_only, never full).
  await finishStrikes(ctx);
  for (const c of fragmentCombatants(ctx)) {
    // Refunded already and somehow standing again (healed during its defeat
    // animation): its loss was paid back, so it has nothing left to hold.
    const f = markAe(c.actorDoc)?.flags?.[FLAG_NS] ?? {};
    const refunded = f.soulReturned === true;
    if (propNum(c.actorDoc, "current_hp") > 0 && !refunded) continue;
    if (f.soulEatenAt != null) {
      // Eaten, and an F5 cut the eat short: finish it. No refund, ever.
      const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuidOf(c));
      if (owner) await bookEaten(owner.actorDoc);
      await announceDestroyed(ctx, c.actorDoc, c.tokenDoc, { cause: "eaten", fragmentHp: whole(f.soulEatenHp) });
    } else {
      await announceDestroyed(ctx, c.actorDoc, c.tokenDoc, { cause: "destroyed" });
      await returnToOwner(ctx, c.actorDoc, c.tokenDoc);
    }
    await removeFragment(ctx, c);
  }
}

/**
 * B1: raise `soul_fragment_destroyed` once for this fragment, to every combatant's
 * reactions (Soul Siphon). Every way a fragment leaves the field calls it, except the
 * battle-end and conflict-start sweeps. Once-only through the mark (a rewind restores
 * the mark from before the kill, so a replayed kill fires again, as it should).
 * The fragment's token must still be on the scene.
 */
async function announceDestroyed(ctx, fragActor, tokenDoc, { cause = "destroyed", fragmentHp = null, causeActor = null } = {}) {
  try {
    const mark = markAe(fragActor);
    if (mark?.flags?.[FLAG_NS]?.soulDestroyedFired === true) return;
    await mark?.update({ [`flags.${FLAG_NS}.soulDestroyedFired`]: true });
    const ownerUuid = tokenDoc?.flags?.[FLAG_NS]?.soulFragmentOwner ?? null;
    const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuid) ?? null;
    const hp = fragmentHp == null ? Math.max(0, propNum(fragActor, "current_hp")) : whole(fragmentHp);
    const max = Math.max(0, propNum(fragActor, "max_hp"));
    const { emitBattlefieldObjectTrigger } = await import("../../battle-director/defeat-reactor.js");
    await emitBattlefieldObjectTrigger(ctx.director, {
      trigger: FRAGMENT_DESTROYED_TRIGGER,
      actor: fragActor,
      tokenDoc,
      payload: {
        cause,
        causeActorUuid: causeActor?.uuid ?? null,
        ownerActorUuid: ownerUuid,
        ownerTokenUuid: owner?.tokenDoc?.uuid ?? null,
        fragmentHp: hp,
        fragmentMaxHp: max,
        // TRIGGER_AMOUNT reads `amount`: the size of the soul it held.
        amount: max,
        // VAR_FRAGMENT_HP / VAR_FRAGMENT_MAX_HP in the reaction's formulas.
        _chainVars: { fragment_hp: hp, fragment_max_hp: max },
      },
    });
    ctx.log(`${fragActor?.name} ${cause} — ${FRAGMENT_DESTROYED_TRIGGER} raised (HP ${hp}/${max})`);
  } catch (e) {
    ctx.warn(`${fragActor?.name}: ${FRAGMENT_DESTROYED_TRIGGER} threw — the conflict continues without it`, e);
  }
}

/**
 * Fragment tokens on the scene that this conflict's roster does not hold: an F5
 * landed after the spawn and before the save. Take them back rather than delete
 * them, because the owner's loss may already be written against them.
 */
async function adoptStrayFragments(ctx) {
  const known = new Set(fragmentCombatants(ctx).map((c) => c.tokenDoc?.id));
  for (const td of ctx.scene?.tokens?.contents ?? []) {
    if (!isFragmentActor(td.actor) || known.has(td.id)) continue;
    // Spawning takes several writes. One cut short has no owner or no mark, and the
    // loss is written only after a spawn finishes, so it owes nobody anything.
    if (!td.flags?.[FLAG_NS]?.soulFragmentOwner || !markAe(td.actor)) {
      try { await ctx.scene.deleteEmbeddedDocuments("Token", [td.id]); }
      catch (e) { ctx.warn(`could not delete half-spawned fragment ${td.id}`, e); }
      continue;
    }
    const c = ctx.dCombat.addCombatant({ tokenDoc: td, actorDoc: td.actor, side: "enemy", disposition: -1 });
    c.turnsPerRound = 0;
    c.turnsRemaining = 0;
    ctx.log(`${td.name} taken back onto the roster`);
  }
}

/**
 * Put every fragment's Max back on what its owner has actually lost, and move its HP
 * by the same amount. An F5 between a player's write and their fragment's leaves the
 * two apart; this is what closes it. On a normal round it changes nothing.
 * A Nox Servant's permanent REMNANT (1/1 while its ledger holds more: Army of the Damned's
 * Soul Devour / Soul Confluence, ruling 2026-12-13) is not a desync: it grows back to the
 * held amount here, at full HP (restoredRemnant; an overflow is kept). Both round-end beats
 * run this, so it is back before the Callings and the Servant step.
 */
async function reconcileFragments(ctx) {
  for (const c of fragmentCombatants(ctx)) {
    const hp = propNum(c.actorDoc, "current_hp");
    if (hp <= 0) continue;
    // An F5 between the Calling stamp and its marker leaves the marker missing.
    if (fragmentState(c.actorDoc).calledRound > 0) await markCalled(c.actorDoc);
    const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuidOf(c));
    if (!owner) continue;
    // Max is written before HP, so an F5 between them leaves the owner above their bar.
    const ownerMax = propNum(owner.actorDoc, "max_hp");
    if (propNum(owner.actorDoc, "current_hp") > ownerMax) {
      ctx.warn(`${owner.actorDoc.name} stood above their Max; corrected`);
      await owner.actorDoc.update({ "system.props.current_hp": ownerMax });
    }
    const max = propNum(c.actorDoc, "max_hp");
    const back = restoredRemnant({ hp, max, held: heldFrom(owner.actorDoc), permanent: isPermanentSoulFragment(c.actorDoc) });
    if (back) {
      await setFragmentHp(c, back.hp, back.max);
      ctx.log(`${c.actorDoc.name} (permanent remnant) grows back at round end (${hp}/${max} -> ${back.hp}/${back.max})`);
      continue;
    }
    // What the fragment should hold: the loss less what was eaten (Fragment Eater).
    const sq = squareFragment({ hp, max, stolen: stolenFrom(owner.actorDoc), eaten: eatenFrom(owner.actorDoc) });
    if (!sq) continue;
    ctx.warn(`${c.actorDoc.name} held ${max} but ${owner.actorDoc.name} has lost ${sq.max} (not counting eaten); corrected`);
    await setFragmentHp(c, sq.hp, sq.max);
  }
}

/** Persist the roster and HP now, so an F5 from here on resumes with them. */
async function saveNow(ctx) {
  try {
    const { saveDirectorState } = await import("../../battle-director/persistence.js");
    await saveDirectorState(ctx.director, { skipHistory: true });
  } catch (e) { ctx.warn("could not save after the round-end beat", e); }
}

// ── Presentation ────────────────────────────────────────────────────────────

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** One macrotask (a frame when the page draws): lets a long run of writes breathe between steps. */
const nextFrame = () => new Promise((r) => setTimeout(r, 0));
const serverTime = () => { try { return game.time.serverTime; } catch { return Date.now(); } };

/** Test seam: replaces present() for the "destroy" show (returns the clock, or null). */
let destroyShowOverride = null;
export function setDestroyShowPlayer(fn) { destroyShowOverride = typeof fn === "function" ? fn : null; }

/** Will anyone see the show: this window, or another client's. */
let showOverride = null;
/** Test seam: { watched() -> bool, present(ctx, kind, items) -> clock|null } in place of the real show. Null restores. */
export function setTitheShowIo(io) { showOverride = io && typeof io === "object" ? io : null; }
async function watched() {
  if (showOverride?.watched) return !!(await showOverride.watched());
  try {
    const { shouldRender, hasOtherViewers } = await import("../../battle-director/presentation-clock.js");
    return shouldRender() || hasOtherViewers();
  } catch { return false; }
}

/**
 * Start a show on every client (soul-fx-runtime) and return its clock:
 * { at(i, s), done, T } — or null when nobody watches, and the rules then run at
 * once as before. Skip the show, never the rules.
 */
async function present(ctx, kind, items) {
  if (showOverride?.present) return showOverride.present(ctx, kind, items);
  try {
    if (!items.length) return null;
    const fx = await import("../soul-fx/soul-fx-runtime.js");
    const { TITHE, CALLING, DESTROY } = await import("../soul-fx/soul-fx-effects.js");
    // One frame between the preceding sync work and the show build (55-64 ms): splits the long task.
    // The call is still awaited, so the order of gameplay writes is unchanged. Visible tab only
    // (a hidden tab throttles setTimeout to ~1 s).
    try { if (globalThis.document?.visibilityState === "visible") await new Promise((r) => setTimeout(r, 0)); } catch { /* ignore */ }
    const clock = fx.presentSoulFx({ kind, sceneId: ctx.scene?.id ?? null, items });
    return clock ? { ...clock, T: { TITHE, CALLING, DESTROY } } : null;
  } catch (e) {
    ctx.warn(`the ${kind} show threw — the rules run without it`, e);
    return null;
  }
}

async function showing() {
  try {
    const { shouldRender } = await import("../../battle-director/presentation-clock.js");
    return shouldRender();
  } catch { return false; }
}

/** The action namecard every skill uses. Skip the show, never the rules. */
async function announceCalling(ctx) {
  try {
    if (!await showing()) return;
    const render = globalThis.FUCompanion?.api?.namecardBroadcast;
    if (typeof render !== "function") return;
    const { buildActionNamecardOptions } = await import("../../battle-director/director-vfx.js");
    const { options } = await buildActionNamecardOptions({ kind: "Skill", skillName: ACTION_NAME });
    options.iconOverride = "👻";
    Promise.resolve(render({ title: ACTION_NAME, options })).catch(() => {});
    await wait((Number(options.inMs) || 350) + (Number(options.holdMs) || 1400));
  } catch (e) {
    ctx.warn("announcement threw — Calling still resolves", e);
  }
}

// ── The beats ───────────────────────────────────────────────────────────────

async function runCallings(ctx, round) {
  const callers = [];
  for (const c of fragmentCombatants(ctx)) {
    if (propNum(c.actorDoc, "current_hp") <= 0) continue;
    if (!markAe(c.actorDoc)) continue;
    const st = fragmentState(c.actorDoc);
    if (!fragmentMayCall({ spawnRound: st.spawnRound, calledRound: st.calledRound, round })) continue;
    const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuidOf(c));
    if (!owner || propNum(owner.actorDoc, "current_hp") <= 0) continue;
    callers.push({ c, owner });
  }
  if (!callers.length) return;

  await announceCalling(ctx);
  // One namecard, then every tether together, each steal written as its first bead lands.
  const show = await present(ctx, "calling", callers.map(({ c, owner }, i) => ({
    ownerTokenId: owner.tokenDoc?.id, fragTokenId: c.tokenDoc?.id, delay: i * SHOW_STAGGER_S,
  })));
  for (let i = 0; i < callers.length; i++) {
    const { c, owner } = callers[i];
    if (show) await show.at(i, show.T.CALLING.WRITE);
    const actor = owner.actorDoc;
    const r = resolveCalling({
      ownerMax: propNum(actor, "max_hp"),
      ownerHp: propNum(actor, "current_hp"),
      fragmentHp: propNum(c.actorDoc, "current_hp"),
      fragmentMax: propNum(c.actorDoc, "max_hp"),
    });
    // The stamp first: an F5 inside these writes cannot steal twice, and
    // reconcileFragments squares the two sides on the re-run.
    await markAe(c.actorDoc)?.update({ [`flags.${FLAG_NS}.soulCalledRound`]: round });
    await markCalled(c.actorDoc);
    if (r.stolen <= 0) continue;
    await addStolen(actor, r.stolen);
    await actor.update({ "system.props.current_hp": r.ownerHp }, { diff: false });
    await setFragmentHp(c, r.fragmentHp, heldFrom(actor));
    ctx.log(`${c.actorDoc.name} Calls — steals ${r.stolen}, ${actor.name} is ${r.ownerHp}/${r.ownerMax}, fragment ${r.fragmentHp}/${r.fragmentMax}`);
  }
  if (show) await show.done;
}

let servantPredicateOverride = null;
/** Test / wiring seam: fn(actor) -> boolean. Null restores the nox-servant.js lookup. */
export function setServantPredicate(fn) { servantPredicateOverride = typeof fn === "function" ? fn : null; }

/**
 * Who is a Nox Servant. nox-servant.js is written by another slice, so it is loaded by
 * a variable specifier (no static dependency) and a missing module reads as "nobody",
 * which keeps this whole branch dark until it lands.
 */
async function servantPredicate() {
  if (servantPredicateOverride) return servantPredicateOverride;
  try {
    const path = "../../battle-director/nox-servant.js";
    const m = await import(path);
    if (typeof m.isNoxServant === "function") return m.isNoxServant;
  } catch { /* not built yet: ships dark */ }
  return () => false;
}

/** Holder-actor flag recording which phase's Army show was started: armyShowKey(combat id, phaseRound). */
export const ARMY_SHOWN_FLAG = "soulArmyShown";

let armyShowOverride = null;
/** Test seam: fn(ctx, holder) replaces the show AND the "anyone watching" gate. Null restores both. */
export function setArmyShowPlayer(fn) { armyShowOverride = typeof fn === "function" ? fn : null; }

/**
 * The Army show's music cue (adaptive BGM, shared/adaptive-bgm/nidhogg-music-director.js), GM side, fired BEFORE the
 * show starts: Hooks "fu.bossShowStart" { show: "nidhogg-army", kind: "army", preRoll: true, played }. The director
 * decides synchronously inside the call: when it runs a transition whose music turn starts before the show (the first
 * Army of the fight, music still in loop A) it writes ev.holdS (= the music's lead + a small margin) and the show's
 * t=0 into ev.startedAt; otherwise ev.holdS stays 0. Returns the seconds to hold the show (0 = start it at once, as
 * before). played: false = the show was due but will not play: the music still turns (no show, nothing to hold).
 * fragments (step 4b): how many fragments the show targets (its length grows with them: the music holds its turn mix to the
 * show's end). out (optional): out.ev = the event after the call (ev.startedAt = the t=0 the music is scheduled on).
 */
export function announceArmyMusic(ctx, holder, { played = true, fragments = null, out = null } = {}) {
  const ev = { show: "nidhogg-army", kind: "army", preRoll: true, played: played !== false, holdS: 0, startedAt: serverTime(),
    sceneId: ctx?.scene?.id ?? null, casterTokenId: holder?.c?.tokenDoc?.id ?? null, ...(Number(fragments) > 0 ? { fragments: Number(fragments) } : {}) };
  if (out && typeof out === "object") out.ev = ev;
  try { Hooks.callAll("fu.bossShowStart", ev); } catch { /* music only */ }
  const h = Number(ev.holdS);
  return ev.played && Number.isFinite(h) && h > 0 ? Math.min(h, 6) : 0;
}

/**
 * The Army show's engine calls (adaptive BGM step 4b). prepare(skillUuid): stage the show's script on every client NOW
 * (director-animation resolveAnimationSpec + animation-stage stageScript / waitStaged, capped there at 900 ms) and resolve
 * { staged } when done; play(opts) = director-animation playSkillAnimation. Test seam: setArmyShowIo({ prepare, play }); null
 * restores the real ones.
 */
let armyIoOverride = null;
export function setArmyShowIo(io) { armyIoOverride = io && typeof io === "object" ? io : null; }
async function armyShowIo() {
  if (armyIoOverride) return armyIoOverride;
  const A = await import("../../battle-director/director-animation.js");
  const St = await import("../../action-animation/animation-stage.js");
  return {
    prepare: async (skillUuid) => {
      const spec = await A.resolveAnimationSpec({ skillUuid });
      if (!spec?.hasScript) return { staged: false };
      const r = await St.waitStaged(St.stageScript(spec.script));
      return { staged: true, timedOut: !!r?.timedOut };
    },
    play: (opts) => A.playSkillAnimation(opts),
  };
}
/**
 * The Army show's HUD curtain (user 2026-12-13: hide the UI from the moment the fragments are made, so the move's
 * effect is a surprise). Reuses shared/hud-curtain.js (the Oath / fall / crystal shows' hold), broadcast to every
 * client. Held from the fragment raise until the show ends; ALWAYS given back: the caller releases in a finally, the
 * hold itself expires after ARMY_HUD_MAX_S, and the curtain lets go at battle stop and at a scene change.
 * Test seam: setArmyHudCurtain({ hide(reason, opts) -> token, show(token, opts) }); null restores the real one.
 */
let armyHudOverride = null;
export function setArmyHudCurtain(io) { armyHudOverride = io && typeof io === "object" ? io : null; }
export const ARMY_HUD_MAX_S = 75;
export async function holdArmyHud(ctx) {
  try {
    const io = armyHudOverride ?? await import("../../shared/hud-curtain.js").then((M) => ({ hide: M.hideHud, show: M.showHud }));
    const token = io.hide("army-of-the-damned", { fade: 0.35, broadcast: true, maxS: ARMY_HUD_MAX_S });
    let released = false;
    return () => {
      if (released) return; released = true;
      try { io.show(token, { fade: 0.6, broadcast: true }); } catch (e) { ctx?.warn?.("the Army HUD curtain could not be lifted (it expires on its own)", e); }
    };
  } catch (e) {
    ctx?.warn?.("the Army HUD curtain failed — the show plays with the HUD up", e);
    return () => {};
  }
}

/** The show's warm-up never holds the round longer than this before the cue (ms); past it the show stages itself, as before. */
export const ARMY_PREPARE_CAP_MS = 3000;

/**
 * The Army show: the tagged boss's item animation, once, with the standing fragments as
 * targets. Waits for the round banner (not nulled: TURN_START consumes it), then warms the
 * show up (stages its assets on every client: the variable start latency, ~0.9 s measured),
 * THEN fires the music's cue and waits its pre-roll (announceArmyMusic: held on the GM before
 * the show is started, so every client sees the same delay), then starts the show without
 * staging it again: the show's real t0 follows the planned one within the script's own
 * start-up. The total delay without adaptive music is unchanged (the staging only moved
 * before the cue). A failed show never blocks the round.
 */
export async function playArmyShow(ctx, holder) {
  let stopT0Watch = null;
  try {
    const banner = ctx.director?.ctx?.initiativeBannerDone;
    if (banner?.then) await Promise.race([Promise.resolve(banner).catch(() => {}), wait(8000)]);
    const item = holder.c.actorDoc?.items?.get?.(holder.showItem);
    const targets = fragmentCombatants(ctx)
      .filter((c) => propNum(c.actorDoc, "current_hp") > 0).map((c) => c.tokenDoc?.uuid).filter(Boolean);
    if (!item?.uuid || !holder.c.tokenDoc?.uuid || !targets.length) { announceArmyMusic(ctx, holder, { played: false }); return; }
    const io = await armyShowIo();
    let prepared = null;
    try { prepared = await Promise.race([Promise.resolve(io.prepare(item.uuid)), wait(ARMY_PREPARE_CAP_MS).then(() => null)]); }
    catch (e) { ctx.warn("the Army show's warm-up threw — it stages itself", e); prepared = null; }
    const cue = {};
    const holdS = announceArmyMusic(ctx, holder, { fragments: targets.length, out: cue });
    if (holdS > 0) stopT0Watch = watchArmyT0(holder.c.tokenDoc.id, cue.ev?.startedAt);
    if (holdS > 0) await wait(holdS * 1000);
    const res = await Promise.race([
      Promise.resolve(io.play({ skillUuid: item.uuid, casterTokenUuid: holder.c.tokenDoc.uuid, targetTokenUuids: targets, ...(prepared?.staged ? { stageJob: null } : {}) })),
      wait(8000).then(() => null),
    ]);
    if (res?.endPromise) await Promise.race([res.endPromise, wait(6000)]);
  } catch (e) {
    ctx.warn("the Army show threw — the round goes on without it", e);
  } finally {
    try { stopT0Watch?.(); } catch { /* gone */ }
  }
}
/**
 * Step 4b: report the held show's REAL start to the music director (logged there: plannedAt vs startedAt) — the show's
 * oni:animationStart on this GM (fired by its outer script on the inner's ready). -> a stop function.
 */
function watchArmyT0(casterTokenId, plannedAt) {
  if (!Number.isFinite(Number(plannedAt))) return null;
  let done = false;
  const h = (e) => {
    if (done || (e?.sourceTokenId && e.sourceTokenId !== casterTokenId)) return;
    done = true; stop();
    try { Hooks.callAll("fu.bossShowStart", { show: "nidhogg-army", kind: "army", t0Report: true, plannedAt: Number(plannedAt), startedAt: serverTime(), casterTokenId }); } catch { /* music only */ }
  };
  const stop = () => { try { Hooks.off("oni:animationStart", h); } catch { /* none */ } };
  try { Hooks.on("oni:animationStart", h); } catch { return null; }
  return stop;
}

/**
 * The lock. `only` narrows it to some players (a skill that tithes the creatures it
 * hit, the `lock` action below); the round-end beat locks everyone. A player keeps
 * their party slot either way, so their fragment stands in the same place.
 */
async function runLock(ctx, round, { only = null, servant = null, tearDown = false, fixedWound = null, respawn = false } = {}) {
  const party = players(ctx);
  const audience = await watched();
  const locks = [];
  const spawns = [];   // { lock, req }: every new fragment of this pass, spawned together below
  const pending = [];  // fragments born with a provisional DEF/MDEF: settled after the show
  let spawned = false;
  for (let slot = 0; slot < party.length; slot++) {
    const owner = party[slot];
    if (only && !only(owner)) continue;
    const actor = owner.actorDoc;
    const ownerMax = propNum(actor, "max_hp");
    const ownerHp = propNum(actor, "current_hp");
    let frag = liveFragmentOf(ctx, actor.uuid);
    let wound = fixedWound ?? lockWound({ ownerMax, ownerHp });
    let clampHp = null;
    let permanent = false;
    let respawned = false;
    if (servant?.(owner)) {
      const step = servantStep({ hasFragment: !!frag, fragmentPermanent: !!frag && isPermanentSoulFragment(frag.actorDoc), ownerMax, ownerHp, tearDown, held: respawn ? heldFrom(actor) : 0 });
      if (step === "wait") continue;
      if (step === "mark") await markAe(frag.actorDoc)?.update({ [`flags.${FLAG_NS}.soulPermanent`]: true });
      // Ruling 2026-12-04 (A): never the ordinary wound (nor a fixed raise) for a Servant. Every
      // Max HP but the floor goes into the ONE permanent fragment: a new one ("tear"), the
      // ordinary one just marked ("mark"), or the permanent one already standing ("grow").
      // "keep" tears 0 and is skipped below.
      const t = servantTear({ ownerMax, ownerHp });
      wound = t.stolen;
      clampHp = t.ownerHp;
      // "respawn": a destroyed permanent fragment comes back at full from the ledger (no new tear).
      permanent = step === "tear" || step === "respawn";
      respawned = step === "respawn";
    }
    if (clampHp == null && fixedWound != null && wound > 0) {
      // A fixed raise drops Max below a full-HP owner's current HP: clamp it (never raise it).
      const next = raisedOwnerHp({ ownerHp, ownerMax, wound });
      if (next < whole(ownerHp)) clampHp = next;
    }
    if (wound <= 0 && !respawned) continue;

    const isNew = !frag;
    const lock = { owner, actor, wound, frag, isNew, clampHp };
    if (isNew) spawns.push({ lock, req: { owner, slot, amount: heldFrom(actor) + wound, hold: audience, permanent, servant: permanent }, respawned });
    locks.push(lock);
  }
  // The fragments first: a player must never lose Max HP to something that is not on the
  // field to be destroyed. Every new fragment of the pass in ONE create, before the show and
  // so before any tear; a spawn that fails drops only its own player's lock.
  if (spawns.length) {
    const made = await spawnFragments(ctx, spawns.map((s) => s.req), round, pending);
    spawns.forEach((s, k) => {
      if (s.respawned && made[k]) ctx.log(`${s.lock.actor.name}'s permanent fragment returns at full (${heldFrom(s.lock.actor)})`);
      s.lock.frag = made[k] ?? null;
      if (s.lock.frag) spawned = true;
    });
  }
  try {
    const ready = locks.filter((l) => l.frag);
    // The show: every tear a beat after the last, in party order, and each player's
    // loss written at their own tear, so the bar drops with the soul leaving.
    const show = audience ? await present(ctx, "tithe", ready.map((l, i) => ({
      ownerTokenId: l.owner.tokenDoc?.id, fragTokenId: l.frag.tokenDoc?.id, merge: !l.isNew, delay: i * SHOW_STAGGER_S,
    }))) : null;
    for (let i = 0; i < ready.length; i++) {
      const { actor, wound, frag, isNew, clampHp } = ready[i];
      if (show) await show.at(i, show.T.TITHE.TEAR);
      await addStolen(actor, wound);
      // ONE owner write: the touch (an AE change fires no updateActor; the HUD, the banner and Crisis follow it)
      // carrying the clamp when there is one (the Servant tear is not "Max down to current HP").
      await touchActor(actor, clampHp);
      const max = heldFrom(actor);
      const hp = isNew ? max : woundedFragmentHp({ hp: propNum(frag.actorDoc, "current_hp"), oldMax: propNum(frag.actorDoc, "max_hp"), wound, max });
      await setFragmentHp(frag, hp, max);   // a new fragment was born at exactly this: no write
      ctx.log(`${actor.name} locked — lost ${wound} Max HP, now ${propNum(actor, "current_hp")}/${propNum(actor, "max_hp")}`);
    }
    if (spawned) await refreshRoster(ctx);
    if (show) await show.done;
  } finally {
    // Whatever the show or a write above did: no fragment goes on with a provisional DEF/MDEF, and nobody can target one first.
    await settleProvisionalSheets(ctx, pending, { pause: audience });
  }
}

/**
 * Ruling 2026-12-04 (B): at round end, after the lock / Servant step, every standing
 * permanent (Nox Servant) fragment recovers to full HP (current = Max). An overflow (HP
 * above Max, Soul Confluence) is left alone; ordinary fragments are untouched. Runs only
 * where onRoundEnd runs, so not while the dragon is down (onRoundEndHeld skips it).
 */
async function recoverServantFragments(ctx) {
  for (const c of fragmentCombatants(ctx)) {
    const mark = markAe(c.actorDoc);
    if (!mark || mark.flags?.[FLAG_NS]?.soulReturned === true) continue;
    const hp = propNum(c.actorDoc, "current_hp");
    const max = propNum(c.actorDoc, "max_hp");
    const next = recoveredFragmentHp({ hp, max, permanent: isPermanentSoulFragment(c.actorDoc) });
    if (next == null) continue;
    await c.actorDoc.update({ "system.props.current_hp": next });
    ctx.log(`${c.actorDoc.name} recovers to full at round end (${hp} -> ${next}/${max})`);
  }
}

/**
 * Whether the player stands in Crisis once the refund lands. Max comes back in two
 * steps, so the order of those steps decides whether anything flickers on the way.
 */
function endsInCrisis(hp, nextMax) {
  return hp > 0 && hp <= Math.ceil(nextMax / 2);
}

/**
 * A fragment went to 0: its owner gets it all back. Once, however many hits landed,
 * and it can finish after an F5. The mark records the HP before and after, worked out
 * once, and says when the refund is done. A re-run pays only if the owner's HP has not
 * moved since: anything that has happened to them in between stands, so it can neither
 * heal them twice nor raise someone who has since been KO'd.
 */
async function returnToOwner(ctx, fragActor, tokenDoc, firedKeys = null, { refund = REFUND.FULL } = {}) {
  const key = `soul-return:${tokenDoc?.id}`;
  if (firedKeys?.has?.(key)) return;
  firedKeys?.add?.(key);

  const ownerUuid = tokenDoc?.flags?.[FLAG_NS]?.soulFragmentOwner ?? null;
  const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuid);
  if (!owner) { ctx.warn(`${fragActor?.name} destroyed but its owner ${ownerUuid} is not in this conflict`); return; }

  const actor = owner.actorDoc;
  const mark = markAe(fragActor);
  const f = mark?.flags?.[FLAG_NS] ?? {};
  if (f.soulRefundDone === true) return;
  // An eaten fragment pays nothing (Fragment Eater); its eat marks it done anyway.
  if (f.soulEatenAt != null) return;
  // Ruling 2026-12-05 (Option 1): a permanent (Nox Servant) fragment pays nothing. The Soul-Torn
  // ledger is not touched, so the Servant stays at Max 1 / HP 1; the token is removed by the caller
  // as usual; the round end's Servant step ("respawn") brings it back at full. One write marks it
  // paid (nothing), so an F5 or a second path cannot pay it.
  if (permanentRefund({ permanent: isPermanentFragmentAe(mark), refund }) === "none") {
    await mark?.update({
      [`flags.${FLAG_NS}.soulReturned`]: true,
      [`flags.${FLAG_NS}.soulRefundDone`]: true,
      [`flags.${FLAG_NS}.soulRefundNone`]: true,
    });
    ctx.log(`${fragActor?.name} (permanent) destroyed — no refund, ${actor.name} stays at Max 1; it returns at the next round change where fragments can be made`);
    return;
  }
  const resuming = Number.isFinite(f.soulRefundHp);
  if (!resuming && !tornAe(actor)) return;

  // What the fragment held: an eaten part stays lost until the battle ends.
  const stolen = heldFrom(actor);
  const nextMax = propNum(actor, "max_hp") + stolen;
  const now = propNum(actor, "current_hp");
  const from = resuming ? f.soulRefundFrom : now;
  // max_only: the Max HP comes back and current HP stays where it is.
  const target = resuming ? f.soulRefundHp
    : refund === REFUND.MAX_ONLY ? now
    : returnedHp({ ownerHp: now, ownerMax: nextMax, stolen });
  const hp = now === from ? target : now;
  await mark?.update({
    [`flags.${FLAG_NS}.soulReturned`]: true,
    [`flags.${FLAG_NS}.soulRefundFrom`]: from,
    [`flags.${FLAG_NS}.soulRefundHp`]: target,
  });

  // Each order is right for one ending, and wrong for the other. Max first leaves a
  // player who ends clear of Crisis at their old HP under the full bar for a moment,
  // which is Crisis: the status lands and anything listening fires, for someone being
  // healed. HP first takes a player who ends in Crisis out of it and back in again.
  if (endsInCrisis(hp, nextMax)) {
    await releaseHeld(actor);
    await actor.update({ "system.props.current_hp": hp }, { diff: false });
  } else {
    await actor.update({ "system.props.current_hp": hp }, { diff: false });
    await releaseHeld(actor);
    await touchActor(actor);
  }
  await mark?.update({ [`flags.${FLAG_NS}.soulRefundDone`]: true });
  ctx.log(`${fragActor?.name} destroyed (${refund}) — ${actor.name} recovers ${stolen} Max HP, now ${hp}/${propNum(actor, "max_hp")}`);
}

/** How a destroyed fragment pays its owner back. */
export const REFUND = Object.freeze({
  /** The stolen Max HP and the same amount of current HP (the ordinary destroy). */
  FULL: "full",
  /** The stolen Max HP only; current HP stays where it is (Nidhogg's Soul Devour). */
  MAX_ONLY: "max_only",
});

/**
 * What a `destroy` request asks for, pure: the refund mode (null = unknown, refuse) and
 * whether the Destroyed show plays. `show=none` (option or arg) skips the show only; the
 * refund is the same and is paid at once. Anything else keeps the show.
 */
export function planDestroy({ options = {}, refund = null, show = null } = {}) {
  const raw = refund ?? options?.refund ?? REFUND.FULL;
  const showRaw = String(show ?? options?.show ?? "").trim().toLowerCase();
  // `remnant=<phaseTag>`: present only when the row asks (an absent option = today's object exactly).
  const remnant = String(options?.remnant ?? "").trim();
  return { raw, mode: refundMode(raw), show: showRaw !== "none", ...(remnant ? { remnant } : {}) };
}

/** True when a row's `remnant=<phaseTag>` applies now: the tag is named and that boss phase tag is on. */
async function remnantOn(ctx, tag) {
  const t = String(tag ?? "").trim();
  if (!t) return false;
  return !!(await resolvePhaseTag(ctx.director, t));
}

/**
 * A fragment that may be left as a remnant: marked, not eaten, not paid out. A permanent (Nox
 * Servant) one is eligible too (user ruling 2026-12-13: it counts as part of the Army).
 */
function remnantEligible(c) {
  const f = markAe(c?.actorDoc)?.flags?.[FLAG_NS];
  if (!f) return false;
  return f.soulEatenAt == null && f.soulReturned !== true;
}

/** Set what `actor`'s fragment holds (the eaten part stays as it is). */
async function setHeld(actor, held) {
  const ae = tornAe(actor);
  if (!ae) return;
  const total = eatenFrom(actor) + Math.max(0, whole(held));
  if (total <= 0) { await ae.delete(); return; }
  await ae.update({ changes: [tornChange(total)], [`flags.${FLAG_NS}.soulStolen`]: total });
}

/**
 * Leave this fragment on the field at 1 Max HP / 1 HP instead of removing it (remnantPlan):
 * the owner gets back all but the remnant's 1 (current HP by `refund`), the fragment's mark,
 * Called state, unplayed turn and follow-up stamp are untouched. Nothing is destroyed, so no
 * Destroyed show, no soul_fragment_destroyed, no removal. Owner first, fragment second: an F5
 * between them leaves the ledger at 1, and the round-end reconcile squares the fragment to 1/1.
 * Re-running it is a no-op (held 1 -> give 0).
 * A permanent (Nox Servant) fragment (ruling 2026-12-13): the owner is paid NOTHING and the ledger
 * is not touched (remnantPlan `permanent`: give 0), so the Servant stays at Max 1 / HP 1 and the
 * round end grows the remnant back to the full held amount (reconcileFragments -> restoredRemnant).
 * Only the fragment write happens, so there is no F5 gap and a re-run is a no-op.
 */
async function leaveRemnant(ctx, c, { refund = REFUND.FULL } = {}) {
  const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuidOf(c)) ?? null;
  const actor = owner?.actorDoc ?? null;
  const permanent = isPermanentSoulFragment(c.actorDoc);
  if (actor && tornAe(actor)) {
    const now = propNum(actor, "current_hp");
    const r = remnantPlan({ held: heldFrom(actor), ownerHp: now, ownerMax: propNum(actor, "max_hp"), refund, permanent });
    if (r.give > 0) {
      // The same write order as returnToOwner (no Crisis flicker either way).
      if (endsInCrisis(r.ownerHp, r.ownerMax)) {
        await setHeld(actor, r.keep);
        await actor.update({ "system.props.current_hp": r.ownerHp }, { diff: false });
      } else {
        await actor.update({ "system.props.current_hp": r.ownerHp }, { diff: false });
        await setHeld(actor, r.keep);
        await touchActor(actor);
      }
    }
    if (permanent) ctx.log(`${c.actorDoc?.name} (permanent) left as a remnant — no refund, ${actor.name} stays at Max ${propNum(actor, "max_hp")}; it grows back to ${r.keep} at the round end`);
    else ctx.log(`${c.actorDoc?.name} left as a remnant (${refund}) — ${actor.name} recovers ${r.give} Max HP, now ${propNum(actor, "current_hp")}/${propNum(actor, "max_hp")}`);
  } else if (actor) {
    ctx.log(`${c.actorDoc?.name} left as a remnant — ${actor.name} holds nothing in it (no Soul-Torn), nothing refunded`);
  } else {
    ctx.warn(`${c.actorDoc?.name} left as a remnant, but its owner ${ownerUuidOf(c)} is not in this conflict (nothing refunded)`);
  }
  await setFragmentHp(c, REMNANT_HP, REMNANT_HP);
}

function refundMode(raw) {
  const v = String(raw ?? "").trim().toLowerCase();
  return Object.values(REFUND).includes(v) ? v : null;
}

/**
 * Destroy these fragment combatants now: each owner is paid back by `refund`, with
 * the Destroyed show's first flamelet when anyone watches and at once when nobody
 * does, then every fragment leaves the field. Resolves once every refund is paid
 * and every fragment is gone (the show is ~2.4 s).
 *
 * The fragment never goes through 0 HP, so onObjectDestroyed (which always pays
 * in full) is not involved; the mark's soulRefundDone stops any other path paying
 * the same fragment twice.
 */
async function destroyFragments(ctx, frags, { refund = REFUND.FULL, show: playShow = true, doomed = false } = {}) {
  if (!frags.length) return;
  const pl = players(ctx);
  const rows = frags.map((c) => ({ c, owner: pl.find((p) => p.actorDoc?.uuid === ownerUuidOf(c)) ?? null }));
  const shown = rows.filter((r) => r.owner?.tokenDoc?.id && r.c.tokenDoc?.id);
  // B1: each one is a destroyed fragment (not the battle-end sweep). Raised before the
  // show and the refund, while every token still stands (destroyAllFragments + destroy).
  for (const r of rows) {
    const f = markAe(r.c.actorDoc)?.flags?.[FLAG_NS] ?? {};
    if (f.soulEatenAt != null) {
      // An eat an F5 cut short: finish it (no refund; returnToOwner skips it).
      if (r.owner) await bookEaten(r.owner.actorDoc);
      await announceDestroyed(ctx, r.c.actorDoc, r.c.tokenDoc, { cause: "eaten", fragmentHp: whole(f.soulEatenHp) });
      continue;
    }
    await announceDestroyed(ctx, r.c.actorDoc, r.c.tokenDoc, { cause: "destroyed" });
    // Each mark write recomputes the whole fragment actor (CSB, hundreds of ms): give the renderer a frame in between.
    if (doomed) await nextFrame();
  }
  // show=none: no show is requested (so none is broadcast and no flamelet event exists),
  // `when` below is already resolved, and the refund is paid right here, once, by the GM.
  const show = playShow && shown.length && (destroyShowOverride || await watched())
    ? await (destroyShowOverride ?? ((cx, k, it) => present(cx, k, it)))(ctx, "destroy", shown.map((r, i) => ({ ownerTokenId: r.owner.tokenDoc.id, fragTokenId: r.c.tokenDoc.id, delay: i * 0.08 })))
    : null;
  // Pay from the LIVE token and actor (an unlinked token's actor is rebuilt on every update).
  const pay = (c) => {
    const td = c.tokenDoc, live = td?.parent?.tokens?.get?.(td.id) ?? null;
    return live?.actor ? returnToOwner(ctx, live.actor, live, null, { refund }) : null;
  };
  // doomed: a permanent fragment with no refund (permanentRefund = none) is removed below in this same call, so the
  // "paid nothing" mark write on a token about to be deleted is skipped (it cost one more actor recompute each).
  const paid = rows.map((r) => {
    if (doomed && permanentRefund({ permanent: isPermanentSoulFragment(r.c.actorDoc), refund }) === "none") return Promise.resolve();
    const i = shown.indexOf(r);
    const when = show && i >= 0 ? show.at(i, show.T.DESTROY.FIRST) : Promise.resolve();
    return when.then(() => pay(r.c)).catch((e) => ctx.warn(`${r.c.actorDoc?.name}: the refund threw`, e));
  });
  await Promise.all(paid);
  // Off the field before the fall's black (a slow local draw must not keep them standing in it).
  if (show) await Promise.race([show.done.catch(() => {}), wait((show.T.DESTROY.END + shown.length * 0.08 + 0.3) * 1000)]);
  for (const r of rows) { await removeFragment(ctx, r.c); if (doomed) await nextFrame(); }
  await saveNow(ctx);
}

/**
 * Soul Confluence's second half, and the F5 repair for it. Stamp order is donors first
 * (`soulMergedInto`), recipient last (`soulMergeHp` = the planned total, `soulMergeApplied`).
 * Per recipient:
 *  - recipient unstamped: the merge never began; the donor stamps are cleared (no destroy, no HP write);
 *  - recipient gone, at 0 HP, returned or eaten, and not yet applied: nothing is written, stamps cleared;
 *  - stamped, not applied: the stamped donors' CURRENT HP is ADDED to the recipient's current HP
 *    (damage dealt since the merge is kept), then `soulMergeApplied` is recorded - so the add runs once;
 *  - then the stamped donors are destroyed (max_only) and the recipient's stamp cleared.
 * A donor also stamped `soulMergeRemnant` (remnant mode, decided when the merge was stamped)
 * adds only its HP above 1 (remnantGive) and is left as a 1/1 remnant (leaveRemnant, max_only)
 * instead of destroyed (a permanent one unpaid, its ledger whole); its merge stamps are cleared
 * after. Re-running that is a no-op.
 * Never a set from the stamp, never a pre-computed sum. Returns the number of donors it handled.
 */
async function finishMerges(ctx, { show = false } = {}) {
  const byToken = new Map(fragmentCombatants(ctx).map((c) => [c.tokenDoc?.id, c]));
  const donors = fragmentCombatants(ctx).filter((c) => markAe(c.actorDoc)?.flags?.[FLAG_NS]?.soulMergedInto != null);
  if (!donors.length) return 0;
  const groups = new Map();
  for (const d of donors) {
    const rid = markAe(d.actorDoc).flags[FLAG_NS].soulMergedInto;
    if (!groups.has(rid)) groups.set(rid, []);
    groups.get(rid).push(d);
  }
  const clearDonors = async (list) => { for (const d of list) await markAe(d.actorDoc)?.update({ [`flags.${FLAG_NS}.soulMergedInto`]: null, [`flags.${FLAG_NS}.soulMergeRemnant`]: null }); };
  const isRemnant = (d) => markAe(d.actorDoc)?.flags?.[FLAG_NS]?.soulMergeRemnant === true;
  const toRemnant = [];
  const clearRec = async (rec) => {
    await markAe(rec?.actorDoc)?.update({ [`flags.${FLAG_NS}.soulMergeHp`]: null, [`flags.${FLAG_NS}.soulMergeApplied`]: null });
  };
  const toDestroy = [];
  const recs = [];
  let handled = 0;
  for (const [rid, list] of groups) {
    const rec = byToken.get(rid) ?? null;
    const rf = rec ? markAe(rec.actorDoc)?.flags?.[FLAG_NS] : null;
    if (!rec || rf?.soulMergeHp == null) { await clearDonors(list); continue; }   // never started
    const applied = rf.soulMergeApplied === true;
    if (!applied) {
      const hp = propNum(rec.actorDoc, "current_hp");
      if (hp <= 0 || rf.soulReturned === true || rf.soulEatenAt != null) { await clearDonors(list); await clearRec(rec); continue; }
      // Written already (an F5 between the write and its record): the HP is exactly the planned total.
      if (hp !== whole(rf.soulMergeHp)) {
        const gain = list.reduce((n, d) => {
          const dhp = propNum(d.actorDoc, "current_hp");
          return n + (isRemnant(d) ? remnantGive(dhp) : Math.max(0, dhp));
        }, 0);
        await setFragmentHp(rec, hp + gain, propNum(rec.actorDoc, "max_hp"));
      }
      await markAe(rec.actorDoc)?.update({ [`flags.${FLAG_NS}.soulMergeApplied`]: true });
    }
    for (const d of list) (isRemnant(d) ? toRemnant : toDestroy).push(d);
    recs.push(rec);
    handled += list.length;
  }
  // Remnant donors: owner refunded (max_only, all but 1; a permanent one nothing), fragment 1/1, stamps cleared last.
  for (const d of toRemnant) await leaveRemnant(ctx, d, { refund: REFUND.MAX_ONLY });
  await clearDonors(toRemnant);
  await destroyFragments(ctx, toDestroy, { refund: REFUND.MAX_ONLY, show });
  for (const rec of recs) await clearRec(rec);
  return handled;
}

/** Soul Strike's stamps on a fragment mark: null when it carries none. */
function strikeStamp(actor) {
  const f = markAe(actor)?.flags?.[FLAG_NS] ?? {};
  if (f.soulStrikeKill !== true && f.soulStrikeHp == null) return null;
  return {
    round: whole(f.soulStrikeRound),
    hp: f.soulStrikeHp == null ? null : whole(f.soulStrikeHp),
    amount: whole(f.soulStrikeAmount),
    // A stamped HP of 0 or less is a kill whatever the flag says: 0 HP is never written.
    kill: f.soulStrikeKill === true || (f.soulStrikeHp != null && whole(f.soulStrikeHp) <= 0),
  };
}

async function clearStrikeStamp(actor) {
  await markAe(actor)?.update({
    [`flags.${FLAG_NS}.soulStrikeRound`]: null, [`flags.${FLAG_NS}.soulStrikeHp`]: null,
    [`flags.${FLAG_NS}.soulStrikeKill`]: null, [`flags.${FLAG_NS}.soulStrikeAmount`]: null,
  });
}

/**
 * Soul Strike's F5 repair (sweepDestroyed runs it first; strikeFragment runs it before a
 * new throw). A fragment mark stamped by strikeFragment means an F5 cut the throw short:
 *  - kill stamp: destroyed max_only (Max HP back, current HP untouched), whatever its HP and
 *    whatever round it is from. Never through 0 HP, so never the FULL refund;
 *  - partial stamp (`soulStrikeHp` = the ABSOLUTE HP after the throw), this round, fragment
 *    standing: HP above the stamp is SET to the stamp (an absolute set, so a replay can never
 *    subtract twice); at or below it (written already, or hit since) it is left alone;
 *  - partial stamp from an OLDER round: cleared with nothing written. A round end has passed
 *    without its sweep, and a Calling or heal since may have moved the HP legitimately, so a
 *    set could undo real play; losing a half throw is the safe side (no subtract, no refund);
 *  - then the stamps are cleared (a destroyed fragment's go with it).
 * Returns [{ name, round, amount, kill }] for every stamp it handled.
 */
async function finishStrikes(ctx, { show = false } = {}) {
  const round = Number(ctx.dCombat?.round) || 0;
  const handled = [];
  const kills = [];
  for (const c of fragmentCombatants(ctx)) {
    const s = strikeStamp(c.actorDoc);
    if (!s) continue;
    handled.push({ name: c.actorDoc?.name, round: s.round, amount: s.amount, kill: s.kill });
    if (s.kill) { kills.push(c); continue; }
    const f = markAe(c.actorDoc)?.flags?.[FLAG_NS] ?? {};
    const hp = propNum(c.actorDoc, "current_hp");
    const standing = hp > 0 && f.soulReturned !== true && f.soulEatenAt == null;
    if (standing && s.round === round && hp > s.hp) {
      await setFragmentHp(c, s.hp, propNum(c.actorDoc, "max_hp"));
      ctx.log(`strikeFragment (resumed): ${c.actorDoc?.name} ${hp} -> ${s.hp}`);
    } else if (standing && s.round !== round) {
      ctx.warn(`strikeFragment: ${c.actorDoc?.name} carried a throw stamp from round ${s.round} (now ${round}); cleared, nothing written`);
    }
    await clearStrikeStamp(c.actorDoc);
  }
  if (kills.length) {
    await destroyFragments(ctx, kills, { refund: REFUND.MAX_ONLY, show });
    ctx.log(`strikeFragment (resumed): ${kills.map((c) => c.actorDoc?.name).join(", ")} destroyed (max_only)`);
  }
  return handled;
}

// ── The event ───────────────────────────────────────────────────────────────

registerConflictEvent({
  id: "soul-tithe",
  label: "Soul Tithe",
  description:
    "At the end of each round a wounded player's Max HP drops to their current HP, and the loss " +
    "forms their Soul Fragment on the enemy side. Each round it survives, a fragment steals Max HP " +
    "equal to its current HP and gains that much HP. Destroying it returns the Max HP and the same " +
    "amount of current HP.",

  ruling: {
    color: "#4fbf7a",
    line: "Wounds become Soul Fragments at round's end. Destroy them to recover.",
    pages: [
      { image: "", text: "At the end of each round, a wounded player's **Max HP drops to their current HP**. What they lost forms their **Soul Fragment** on the enemy side." },
      { image: "", text: `Each round a fragment survives, it uses **${ACTION_NAME}**: it steals Max HP equal to its current HP and gains that much HP. Damage it to slow the theft.` },
      { image: "", text: "**Destroy a fragment** to return all the stolen Max HP to its owner, along with the same amount of HP." },
    ],
  },

  // A conflict inherited from a battle-end follow-up, or one after a crash, must
  // not start with a stale fragment or a stale Soul-Torn.
  async onConflictStart(ctx) {
    try {
      const heroes = partyHeroActors(ctx);
      _heroUuids = new Set(heroes.map((a) => a.uuid));
      installSheetPrimeHooks(() => _heroUuids);
      // Load the predicates once, then one free capture per hero (reads only, never clones).
      await engineAePredicates();
      primeOwnerSheets(heroes);
      // A hero that enters carrying a status could not be captured: clone it once, off the conflict's path.
      seedOwnerSheets(heroes);
    } catch (e) { console.warn("[soul-tithe] conflict-start sheet capture failed", e); /* capturing never blocks the conflict */ }
    for (const c of fragmentCombatants(ctx)) await removeFragment(ctx, c);
    await sweepLeftovers(ctx);
  },

  async onRoundEnd(ctx) {
    const dc = ctx.dCombat;
    if (!dc || dc.ended) return;
    const round = Number(dc.round) || 0;
    await adoptStrayFragments(ctx);
    // Sweep first: a 0 HP recipient is paid out and gone before a half-done merge could lift it.
    await sweepDestroyed(ctx);
    await finishMerges(ctx);
    await reconcileFragments(ctx);
    await runCallings(ctx, round);
    // After the Callings, in the lock: every Servant ends at Max 1 / HP 1 with one permanent
    // fragment holding the rest (servantStep: tear / mark / grow / keep / respawn). While Nidhogg is down
    // the caller runs onRoundEndHeld instead (below).
    await runLock(ctx, round, { servant: servantOf(await servantPredicate()), respawn: true });
    // Then every Servant's permanent fragment recovers to full (one torn or grown just now too).
    await recoverServantFragments(ctx);
    await saveNow(ctx);
  },

  /**
   * The round end while a boss rule holds the event (Nidhogg down: his Crystal Round, and
   * the permanent exposure after the Oath, where he never returns). User ruling 2026-12-04
   * ("Player that becomes Nox Servant should always have 1 Hp"): ONLY the Servant step runs,
   * so every Nox Servant is back at Max 1 / HP 1 with one permanent fragment holding the rest
   * by the next round change. Still paused: the Callings, the ordinary lock of non-Servants,
   * and the round-end recovery of a Servant's fragment (a fragment torn now is full anyway).
   * The F5 repairs run first because the Servant step reads their result: a stray fragment
   * from a cut-short spawn is adopted (else it would be torn a second time), a 0-HP or
   * half-merged one is settled. They finish writes already made; they start no rule.
   * reconcileFragments also grows a Servant's permanent 1/1 remnant back to full here (ruling
   * 2026-12-13: "at the round end"), as the full beat does; that is a return, not a recovery.
   * Re-running is a no-op ("keep"), so an F5 that replays this beat changes nothing.
   */
  async onRoundEndHeld(ctx) {
    const dc = ctx.dCombat;
    if (!dc || dc.ended) return;
    const round = Number(dc.round) || 0;
    await adoptStrayFragments(ctx);
    await sweepDestroyed(ctx);
    await finishMerges(ctx);
    await reconcileFragments(ctx);
    const servant = servantOf(await servantPredicate());
    await runLock(ctx, round, { only: servant, servant, respawn: true });
    await saveNow(ctx);
  },

  /**
   * Army of the Damned (the boss-cycle phase tag): every dragon-phase round, every Nox
   * Servant takes the Servant step and the other owners with no fragment get a 1-Max-HP
   * one, then every standing fragment (permanent included) gets ONE follow-up turn behind
   * the tagged boss, then ONE save, then (first round of the phase only, recorded so it
   * plays once) the boss's show. Runs after beginPendingRound (the round_start beat).
   */
  async onRoundStart(ctx) {
    const dc = ctx.dCombat;
    if (!dc || dc.ended || dc.freeRound) return;
    const holder = await resolvePhaseTag(ctx.director, ARMY_TAG);
    if (!holder?.c) {
      // No Army: a Servant's destroyed permanent fragment still comes back at this round change (the held round ends could not spawn it while he was down).
      await adoptStrayFragments(ctx);
      await sweepDestroyed(ctx);
      const servant = servantOf(await servantPredicate());
      const before = fragmentCombatants(ctx).length;
      await runLock(ctx, Number(dc.round) || 0, { only: servant, servant, respawn: true });
      // Save only when a fragment came back: an ordinary round start writes nothing.
      if (fragmentCombatants(ctx).length !== before) await saveNow(ctx);
      return;
    }
    await adoptStrayFragments(ctx);
    await sweepDestroyed(ctx);
    const round = Number(dc.round) || 0;
    // a. raise
    const isServant = servantOf(await servantPredicate());
    const owners = players(ctx).map((o) => ({
      id: o.actorDoc?.uuid, hp: propNum(o.actorDoc, "current_hp"), max: propNum(o.actorDoc, "max_hp"),
      hasFragment: !!liveFragmentOf(ctx, o.actorDoc?.uuid),
      isServant: isServant(o),
    }));
    // The show's due-ness is decided up front: when it will play, the HUD goes down BEFORE the fragments are made.
    const combatId = dc.id ?? null;
    const shown = holder.c.actorDoc?.flags?.[FLAG_NS]?.[ARMY_SHOWN_FLAG] ?? null;
    const showDue = armyShowDue({ round, phaseRound: holder.phaseRound, showItem: holder.showItem, shown, combatId });
    const play = showDue ? (armyShowOverride ?? (await watched() ? playArmyShow : null)) : null;
    let liftHud = () => {};
    try {
    if (play) liftHud = await holdArmyHud(ctx);
    // Every Servant takes the Servant step (ruling 2026-12-04: Max 1 / HP 1, one permanent
    // fragment holding the rest); the other owners with no fragment are raised by 1 Max HP.
    const servants = new Set(armyServantIds(owners));
    const raise = new Set(armyRaisePlan(owners.filter((o) => !servants.has(o.id))));
    if (raise.size || servants.size) {
      const id = (o) => o.actorDoc?.uuid;
      // respawn: a Servant's destroyed permanent fragment returns here when the round end that should have was held (he was down)
      await runLock(ctx, round, { only: (o) => raise.has(id(o)) || servants.has(id(o)), fixedWound: 1, servant: (o) => servants.has(id(o)), respawn: true });
    }
    // b. follow-up turns
    const frags = fragmentCombatants(ctx);
    const grant = armyFollowPlan(frags.map((c) => ({
      id: c.id, hp: propNum(c.actorDoc, "current_hp"), followRound: c.followUp?.round ?? null,
    })), round);
    let granted = 0;
    for (const id of grant) {
      const c = frags.find((f) => f.id === id);
      if (c && dc.grantFollowUpTurn(c, { leaderId: holder.c.id, turns: 1 })) granted += 1;
    }
    await refreshRoster(ctx);
    await saveNow(ctx);
    ctx.log(`Army of the Damned: ${raise.size} raised, ${servants.size} Servant step(s), ${granted} follow-up turn(s) granted`);
    // c. the show, once per dragon phase. The record ("<combat id>:<phaseRound>" on the holder's
    // actor) is written BEFORE the show starts, so a round_start re-dispatched in this round
    // (an F5 inside the window) does not play it twice; a later phase has a new phaseRound.
    if (showDue) {
      if (play) {
        try { await holder.c.actorDoc?.update?.({ [`flags.${FLAG_NS}.${ARMY_SHOWN_FLAG}`]: armyShowKey(combatId, holder.phaseRound) }); }
        catch (e) { ctx.warn("could not record the Army show — it may replay after an F5", e); }
        await play(ctx, holder);
      } else announceArmyMusic(ctx, holder, { played: false });   // due, nobody watching: the music still turns (no show)
    }
    } finally { liftHud(); }   // the HUD ALWAYS comes back (show done, failed, or the round code threw)
  },

  async onObjectDestroyed(ctx, { actor, tokenDoc, firedKeys }) {
    if (!isFragmentActor(actor)) return;
    // The claim is taken here, whichever way it pays, so a multi-hit kill plays once.
    const key = `soul-return:${tokenDoc?.id}`;
    if (firedKeys?.has?.(key)) return;
    firedKeys?.add?.(key);
    // Fragment Eater B1: every combatant hears it now, while the token still stands
    // (Soul Siphon's MP lands the moment the fragment dies).
    await announceDestroyed(ctx, actor, tokenDoc, { cause: "destroyed" });
    // Watched: the Destroyed show plays and the refund lands with its first flamelet.
    // Not awaited: the action's settle goes on, and the removal waits for the show (its
    // defeat style). An F5 before the payment leaves a 0 HP fragment on the field,
    // which the round-end sweep pays out of, so nothing is lost.
    const ownerUuid = tokenDoc?.flags?.[FLAG_NS]?.soulFragmentOwner ?? null;
    const owner = players(ctx).find((p) => p.actorDoc?.uuid === ownerUuid);
    const show = owner?.tokenDoc?.id && tokenDoc?.id && (await watched())
      ? await present(ctx, "destroy", [{ ownerTokenId: owner.tokenDoc.id, fragTokenId: tokenDoc.id }])
      : null;
    if (!show) { await returnToOwner(ctx, actor, tokenDoc, null); return; }
    // By the first flamelet the documents may have moved on: a round end can sweep (and
    // pay out of) the 0 HP fragment first, and an unlinked token's actor is rebuilt on
    // every token update. So pay from the LIVE token and actor; a token that is gone was
    // already paid by whoever removed it (the sweep, the conflict end).
    show.at(0, show.T.DESTROY.FIRST)
      .then(() => {
        const live = tokenDoc?.parent?.tokens?.get?.(tokenDoc.id) ?? null;
        if (!live?.actor) { ctx.log(`${actor?.name}: gone before its first flamelet — already paid by the sweep`); return; }
        return returnToOwner(ctx, live.actor, live, null);
      })
      .catch((e) => ctx.warn(`${actor?.name}: the refund after the show threw — the round-end sweep pays it`, e));
  },

  actions: {
    /**
     * The lock, now, on the given creatures: what the round-end beat does to a wounded
     * player, run mid-round (Nidhogg's Call of the Master, a `conflict_event_action`
     * row aimed at the creatures it hit, after the damage lands). Each wounded player
     * among `tokens` has their Max HP dropped to their current HP and turns Soul-Torn,
     * and the loss goes into their fragment, spawned if they have none, with the
     * Tithe show. Anyone else in the list (a guest, a summon, an enemy, a KO'd or
     * unwounded player) is left alone, exactly as at round end.
     *
     * A fragment spawned here is stamped with this round, so it first Calls at the end
     * of the NEXT round (the "it does not Call the round it appears" rule). This
     * round's own end-beat finds the player already locked and takes nothing more
     * unless they are hurt again.
     */
    async lock(ctx, { tokens } = {}) {
      const dc = ctx.dCombat;
      if (!dc || dc.ended) return;
      const ids = new Set((tokens ?? []).map((t) => t?.id ?? t?.document?.id).filter(Boolean));
      if (!ids.size) return;
      // A fragment an F5 left off the roster is still this player's fragment: take it
      // back first, or the lock would spawn a second one beside it.
      await adoptStrayFragments(ctx);
      await runLock(ctx, Number(dc.round) || 0, { only: (owner) => ids.has(owner.tokenDoc?.id), servant: servantOf(await servantPredicate()) });
      await saveNow(ctx);
    },

    /**
     * A player becomes a Nox Servant (conflict_event_action `noxServant`, aimed at the
     * trigger subject): the fragment step, THEN makeNoxServant (nox-servant.js: status,
     * HP to the fresh Max, revive). Fragment step per player (servantStep, ruling
     * 2026-12-04): every Max HP but 1 goes into ONE permanent fragment, the one already
     * standing (made permanent, same token) or a new one torn now (works on a KO'd owner:
     * they are revived after, at Max 1 / HP 1). Anyone who is not a party player in this
     * conflict is left alone.
     */
    async noxServant(ctx, request = {}) {
      const dc = ctx.dCombat;
      // Returning false = "nothing was converted": the conflict_event_action step turns it
      // into ok:false, so the chain stops before Zero Power is paid.
      if (!dc || dc.ended) return false;
      const { ids, actorUuids } = noxSubjectKeys(request);
      if (!ids.size && !actorUuids.size) return false;
      const mine = (owner) => ids.has(owner.tokenDoc?.id) || actorUuids.has(owner.actorDoc?.uuid);
      if (!players(ctx).some(mine)) return false;
      await adoptStrayFragments(ctx);
      await sweepDestroyed(ctx);
      await runLock(ctx, Number(dc.round) || 0, { only: mine, servant: () => true, tearDown: true });
      let make = null;
      try {
        const path = "../../battle-director/nox-servant.js";
        make = (await import(path)).makeNoxServant;
      } catch (e) { ctx.warn("noxServant: nox-servant.js not available, fragment step done but no Servant status", e); }
      let converted = 0;
      if (typeof make === "function") {
        for (const owner of players(ctx).filter(mine)) {
          try {
            const r = await make(owner.actorDoc, ctx);
            if (r?.ok) converted += 1;
            else ctx.warn(`noxServant: makeNoxServant failed for ${owner.actorDoc?.name}: ${r?.reason ?? "unknown"}`);
          } catch (e) { ctx.warn(`noxServant: makeNoxServant threw for ${owner.actorDoc?.name}`, e); }
        }
      }
      await saveNow(ctx);
      // Nidhogg's Zero Trigger pays +1 Zero Power per player really converted (only here, so an
      // absent event / a refused conversion leaves it untouched).
      if (converted > 0) await grantNoxZeroPower(request.effectCtx?.reactorActor ?? null, converted, ctx);
      return converted > 0;
    },

    /**
     * Every fragment destroyed at once — a boss's hold on the souls breaking (Nidhogg's
     * fall: his Boss Cycle's onDown, boss-rules/boss-cycle.js; design doc §2b). The ordinary destroy:
     * each owner gets the stolen Max HP back plus the same HP, with the Destroyed show's
     * first flamelet when anyone watches, at once when nobody does. Resolves once every
     * refund is paid and every fragment is off the field (the show is ~2.4 s).
     * `request.silent` (fix-batch-6c): the Oath's fall (boss-cycle passes it when the cycle is permanent) runs
     * under a fully black screen, so the ordinary fragments go with NO show (refund paid at once, event kept).
     */
    async destroyAllFragments(ctx, request) {
      // His hold breaks: Army turns not yet played are lost, permanent fragments' too.
      revokeArmyGrants(ctx);
      // A Nox Servant's permanent fragment survives the fall only while SERVANT_SPAWN_EXEMPT (spawns allowed in a crystal
      // round). Ruled 2026-12-12: no fragment on screen in a crystal round or after the Oath, so it goes too: no show, no
      // refund (permanentRefund = none; the ledger keeps what it held, conflict end settles it).
      const all = fragmentCombatants(ctx);
      const perm = all.filter((c) => isPermanentSoulFragment(c.actorDoc));
      const frags = all.filter((c) => !perm.includes(c));
      if (perm.length && servantExempt) ctx.log(`${perm.length} permanent Soul Fragment(s) kept`);
      if (perm.length && !servantExempt) { await destroyFragments(ctx, perm, { refund: REFUND.FULL, show: false, doomed: true }); ctx.log(`${perm.length} permanent Soul Fragment(s) removed (crystal round)`); }
      if (!frags.length) return;
      await destroyFragments(ctx, frags, request?.silent ? { refund: REFUND.FULL, show: false } : { refund: REFUND.FULL });
      ctx.log(`every Soul Fragment destroyed (${frags.length})`);
    },

    /**
     * The given fragments destroyed now, by a skill (a `conflict_event_action` row
     * "destroy", "destroy refund=<mode>" or "... show=none", aimed at the fragments it targets).
     * Anything in `tokens` that is not a standing fragment is left alone.
     * `options.refund` (or `refund`): "full" (default) — the ordinary destroy, Max HP
     * plus the same current HP; "max_only" — the Max HP comes back and the owner is no
     * longer Soul-Torn by it, but current HP is not raised (Nidhogg's Soul Devour).
     * An unknown mode refuses the whole action rather than guess.
     * `options.show` = "none": no Destroyed show (a skill's own animation owns the
     * visuals); the refund is paid at once instead of on the show's first flamelet.
     * `options.remnant` = a boss phase tag (e.g. "armyOfTheDamned"): while that tag is on,
     * each standing target is left at 1 Max HP / 1 HP (leaveRemnant: owner refunded all but 1 by
     * the same refund mode; nothing destroyed, no show, no trigger). A permanent (Nox Servant)
     * target is left the same way but refunds nothing and grows back to full at the round end
     * (ruling 2026-12-13). Eaten or paid-out targets, and every target while the tag is off,
     * are destroyed as above.
     *
     * A skill that reads the fragment (its Max HP) must read it in an EARLIER chain
     * step: once this resolves the fragment is off the field.
     */
    async destroy(ctx, { tokens, options = {}, refund = null, show = null } = {}) {
      const dc = ctx.dCombat;
      if (!dc || dc.ended) return;
      const { raw, mode, show: playShow, remnant } = planDestroy({ options, refund, show });
      if (!mode) { ctx.warn(`destroy: unknown refund "${raw}" — nothing destroyed`); return; }
      const ids = new Set((tokens ?? []).map((t) => t?.id ?? t?.document?.id).filter(Boolean));
      if (!ids.size) return;
      // A fragment an F5 left off the roster is still a fragment on the field.
      await adoptStrayFragments(ctx);
      const frags = fragmentCombatants(ctx).filter((c) => ids.has(c.tokenDoc?.id) && markAe(c.actorDoc));
      if (!frags.length) { ctx.log("destroy: no standing Soul Fragment among the targets"); return; }
      // `remnant=<phaseTag>` while that tag is on: a standing fragment stays at 1/1 (leaveRemnant;
      // a permanent one too, unpaid, ruling 2026-12-13); an eaten or paid-out one is destroyed as before.
      const keep = remnant && (await remnantOn(ctx, remnant))
        ? frags.filter((c) => remnantEligible(c) && propNum(c.actorDoc, "current_hp") > 0)
        : [];
      for (const c of keep) await leaveRemnant(ctx, c, { refund: mode });
      const gone = frags.filter((c) => !keep.includes(c));
      if (gone.length) await destroyFragments(ctx, gone, { refund: mode, show: playShow });
      else await saveNow(ctx);
      if (keep.length) ctx.log(`${keep.length} Soul Fragment(s) left as 1/1 remnants (${remnant} on, ${mode})`);
      if (gone.length) ctx.log(`${gone.length} Soul Fragment(s) destroyed (${mode}${playShow ? "" : ", no show"})`);
    },

    /**
     * Fragment Eater (B2/B4): a monster eats one Soul Fragment. Effect row:
     *   { effect_kind: "conflict_event_action", conflict_action: "consumeFragment",
     *     conflict_pick: "largest" | "trigger_subject_owner", target_ref: ... }
     * `largest`: the eligible fragment with the most current HP on the field (Devour
     * Soul, Soul Sever). `trigger_subject_owner`: the fragment of the player(s) that
     * target_ref names (Beheading: the beheaded player; a KO'd owner is fine). With
     * conflict_pick blank it is read from target_ref: a fragment token is eaten itself,
     * a player's is theirs, anything else (self) means largest.
     * Only a fragment that has Called at least once can be eaten. No refund: the owner's
     * loss stays, booked as eaten, until the battle ends. Its current HP is left on the
     * chain as VAR_CONSUMED_FRAGMENT_HP (0 when nothing was eaten, so later rows gate on
     * `VAR_CONSUMED_FRAGMENT_HP > 0`). Raises soul_fragment_destroyed. Returns false (the
     * row applies nothing) when no fragment is eligible.
     */
    async consumeFragment(ctx, { tokens = [], row = {}, effectCtx = null } = {}) {
      const setVar = (v) => {
        if (!effectCtx) return;
        if (!effectCtx.payload) effectCtx.payload = {};
        if (!effectCtx.payload._chainVars) effectCtx.payload._chainVars = {};
        effectCtx.payload._chainVars.consumed_fragment_hp = v;
      };
      setVar(0);
      const tokenActor = (t) => t?.actor ?? t?.document?.actor ?? null;
      const tokenId = (t) => t?.id ?? t?.document?.id ?? null;
      const named = new Set((tokens ?? []).map(tokenId).filter(Boolean));
      let ownerUuids = (tokens ?? []).map((t) => tokenActor(t)?.uuid).filter(Boolean);
      const frags = fragmentCombatants(ctx);
      const pl = players(ctx);

      let pick = String(row?.conflict_pick ?? "").trim().toLowerCase();
      if (pick === "target_owner" || pick === "owner") pick = "trigger_subject_owner";
      let only = null;
      if (!pick) {
        const hit = frags.filter((c) => named.has(c.tokenDoc?.id));
        if (hit.length) { only = new Set(hit.map((c) => c.tokenDoc.id)); pick = "largest"; }
        else if (pl.some((p) => ownerUuids.includes(p.actorDoc?.uuid))) pick = "trigger_subject_owner";
        else pick = "largest";
      }
      if (pick === "trigger_subject_owner" && !ownerUuids.length) {
        // No target_ref tokens: fall back to the trigger's own subject.
        const p = effectCtx?.payload ?? {};
        ownerUuids = [p.subjectActorUuid, p.sourceActorUuid, p.targetActorUuid].filter(Boolean);
      }

      const list = frags
        .filter((c) => !only || only.has(c.tokenDoc?.id))
        .map((c) => {
          const st = fragmentState(c.actorDoc);
          return { c, id: c.tokenDoc?.id, ownerUuid: ownerUuidOf(c), hp: propNum(c.actorDoc, "current_hp"), calledRound: st.calledRound, returned: st.returned || !markAe(c.actorDoc), permanent: isPermanentFragmentAe(markAe(c.actorDoc)) };
        });
      const chosen = pickFragmentToEat(list, { pick, ownerUuids });
      if (!chosen) {
        ctx.log(`consumeFragment (${pick}): no fragment that has Called is there to eat`);
        return false;
      }

      const { c, hp } = chosen;
      const round = Number(ctx.dCombat?.round) || 0;
      // The mark first: from here no path pays a refund for it, and an F5 before the
      // removal is finished by the round-end sweep (bookEaten is idempotent).
      await markAe(c.actorDoc)?.update({
        [`flags.${FLAG_NS}.soulEatenAt`]: round,
        [`flags.${FLAG_NS}.soulEatenHp`]: hp,
        [`flags.${FLAG_NS}.soulReturned`]: true,
        [`flags.${FLAG_NS}.soulRefundDone`]: true,
      });
      const owner = pl.find((p) => p.actorDoc?.uuid === chosen.ownerUuid) ?? null;
      if (owner) await bookEaten(owner.actorDoc);
      setVar(hp);
      await announceDestroyed(ctx, c.actorDoc, c.tokenDoc, {
        cause: "eaten", fragmentHp: hp, causeActor: effectCtx?.casterActor ?? effectCtx?.reactorActor ?? null,
      });
      await removeFragment(ctx, c);
      ctx.log(`${c.actorDoc?.name} eaten at ${hp} HP — no refund; ${owner?.actorDoc?.name ?? "its owner"} has ${owner ? eatenFrom(owner.actorDoc) : "?"} eaten until the battle ends`);
      await saveNow(ctx);
      return true;
    },

    /**
     * Soul Confluence (Nidhogg): the standing fragment with the most current HP takes the
     * current HP of every other one. Row (item skill, Self-targeted, no MP):
     *   { effect_kind: "conflict_event_action", conflict_action: "mergeFragments show=none",
     *     target_ref: "self" }
     * The action picks the recipient itself (planConfluence: HP, then Max HP, then party
     * slot). Its HP may pass its Max (never clamped; a Calling then steals all of it, down
     * to the owner's Max 1). Donors are destroyed max_only: their owners get the Max HP back,
     * no current HP (as Soul Devour). A permanent (Nox Servant) donor goes the same way and
     * pays nothing and returns at full at the round end (Servant step "respawn"), except in
     * remnant mode (below). Fewer than 2 standing fragments: nothing is written and
     * the row returns false. Stamps first (donors `soulMergedInto`, then the recipient `soulMergeHp`),
     * so an F5 mid-merge is finished, not repeated, by the next merge or the round end.
     * Leaves VAR_CONFLUENCE_HP (the recipient's new HP) on the chain.
     * `options.remnant` = a boss phase tag: while it is on, planConfluence runs in remnant mode
     * (each donor is left at 1/1 and gives only its HP above 1; a 1/1 is no donor; a permanent
     * donor too, but it pays its owner nothing and grows back to full at the round end, ruling
     * 2026-12-13). The donors carry `soulMergeRemnant`, so a resume after an F5
     * finishes the merge the same way whatever the tag says by then. No real donor: false.
     */
    async mergeFragments(ctx, { options = {}, effectCtx = null } = {}) {
      const dc = ctx.dCombat;
      if (!dc || dc.ended) return false;
      const setVar = (v) => {
        if (!effectCtx) return;
        if (!effectCtx.payload) effectCtx.payload = {};
        if (!effectCtx.payload._chainVars) effectCtx.payload._chainVars = {};
        effectCtx.payload._chainVars.confluence_hp = v;
      };
      setVar(0);
      await adoptStrayFragments(ctx);
      // A merge an F5 cut short comes first: it is this action's own earlier run.
      if (await finishMerges(ctx)) {
        const rec = fragmentCombatants(ctx).filter((c) => propNum(c.actorDoc, "current_hp") > 0)
          .sort((a, b) => propNum(b.actorDoc, "current_hp") - propNum(a.actorDoc, "current_hp"))[0];
        setVar(rec ? propNum(rec.actorDoc, "current_hp") : 0);
        return true;
      }
      await sweepDestroyed(ctx);
      const remnant = await remnantOn(ctx, options?.remnant);
      const { standing, list } = confluenceList(ctx);
      const fresh = planConfluence(list, { remnant });
      const aid = confluenceActionId(ctx.director ?? effectCtx?.director);
      const plan = chooseConfluencePlan(fresh, aid != null ? dispatchedConfluence.get(aid) : null, list);
      if (aid != null) dispatchedConfluence.delete(aid);
      logConfluence("resolve", plan, list);
      if (!plan) { ctx.log(`mergeFragments: ${standing.length} standing fragment(s), nothing to merge${remnant ? " (remnant mode: no donor above 1/1)" : ""}`); return false; }
      const rec = standing.find((c) => c.tokenDoc?.id === plan.recipientId);
      const donors = standing.filter((c) => plan.donorIds.includes(c.tokenDoc?.id));
      const remnantIds = new Set(plan.remnantIds ?? []);
      const hp = propNum(rec.actorDoc, "current_hp") + plan.gain;
      const round = Number(dc.round) || 0;
      // Donors first, the recipient last: a re-run that finds donors without a recipient stamp
      // clears them (the merge never began); one that finds the recipient stamp finishes it.
      for (const d of donors) {
        await markAe(d.actorDoc)?.update({
          [`flags.${FLAG_NS}.soulMergedInto`]: plan.recipientId,
          ...(remnantIds.has(d.tokenDoc?.id) ? { [`flags.${FLAG_NS}.soulMergeRemnant`]: true } : {}),
        });
      }
      await markAe(rec.actorDoc)?.update({ [`flags.${FLAG_NS}.soulMergeHp`]: hp, [`flags.${FLAG_NS}.soulMergeRound`]: round, [`flags.${FLAG_NS}.soulMergeApplied`]: false });
      const playShow = String(options?.show ?? "").trim().toLowerCase() !== "none";
      await finishMerges(ctx, { show: playShow });
      setVar(propNum(rec.actorDoc, "current_hp"));
      ctx.log(`mergeFragments: ${donors.length} fragment(s) into ${rec.actorDoc?.name} — ${hp} HP (Max ${propNum(rec.actorDoc, "max_hp")}, not clamped)`);
      await saveNow(ctx);
      return true;
    },

    /**
     * Soul Strike (Nidhogg): the standing fragment with the most current HP (planStrike /
     * rankFragments: HP, then Max HP, then party slot) is thrown at one enemy. Row (item
     * skill, One Enemy, on_activate):
     *   { effect_kind: "conflict_event_action", conflict_action: "strikeFragment show=none",
     *     target_ref: "action_targets" }
     * The ENEMY's damage is the card's own (damage_bonus
     * `floor(CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT / 2)`, read at COMPUTE, Pierce halves it on a
     * miss). This action does the FRAGMENT's half: it reads the enemy's outcome from the card's
     * single result row (effectCtx.actionResult.perTargetResults[0]: `hit`, `pierceMiss`) and the
     * fragment loses the same amount X = floor(hp / 2) (planStrike): X on a hit, so it SURVIVES
     * with the rest (hp 1: X = 0, nothing lost); ceil(X / 2) on a Pierce miss; nothing otherwise.
     * A kill (planStrike `destroys`, only reachable if the rule ever takes the fragment to 0) is
     * a destroy max_only (owner's Max HP back, current HP not): 0 HP is NEVER written,
     * because a 0 HP fragment pays the FULL refund (onObjectDestroyed / sweepDestroyed). A
     * partial loss is an absolute HP set. Stamps first (`soulStrikeRound`, `soulStrikeHp`,
     * `soulStrikeKill`, `soulStrikeAmount`), so an F5 mid-throw is finished, not repeated
     * (finishStrikes). A permanent (Nox Servant) fragment pays nothing (ruling 2026-12-05) and
     * returns at full at the round end (Servant step "respawn"). Leaves VAR_STRIKE_AMOUNT (X = half the thrown fragment's HP) on the chain for a show;
     * never use it as the damage (it is set at RESOLVE, after the card's damage was computed).
     * Returns false when there is no result row or no standing fragment.
     */
    async strikeFragment(ctx, { options = {}, effectCtx = null } = {}) {
      const dc = ctx.dCombat;
      if (!dc || dc.ended) return false;
      const setVar = (v) => {
        if (!effectCtx) return;
        if (!effectCtx.payload) effectCtx.payload = {};
        if (!effectCtx.payload._chainVars) effectCtx.payload._chainVars = {};
        effectCtx.payload._chainVars.strike_amount = v;
      };
      setVar(0);
      const round = Number(dc.round) || 0;
      await adoptStrayFragments(ctx);
      // A throw an F5 cut short this round is this action's own earlier run: finish it, do not throw again.
      const resumed = (await finishStrikes(ctx)).filter((s) => s.round === round);
      if (resumed.length) {
        setVar(resumed[0].amount);
        ctx.log(`strikeFragment: finished a throw an F5 cut short (${resumed.map((s) => s.name).join(", ")}); no second throw`);
        await saveNow(ctx);
        return true;
      }
      await sweepDestroyed(ctx);
      const row = effectCtx?.actionResult?.perTargetResults?.[0] ?? null;
      if (!row) { ctx.log("strikeFragment: no result row on the card (actionResult.perTargetResults[0]); nothing thrown"); return false; }
      const hit = row.hit === true, pierceMiss = row.pierceMiss === true;
      const { standing, list: strikeList } = confluenceList(ctx);
      const plan = planStrike({ list: strikeList, hit, pierceMiss });
      // the show threw the fragment planned at dispatch: the same one here while it stands (else warn and go by the fresh pick)
      const strikeAid = confluenceActionId(ctx.director ?? effectCtx?.director);
      const said = strikeAid != null ? dispatchedConfluence.get(strikeAid) : null;
      if (said?.strike) {
        dispatchedConfluence.delete(strikeAid);
        if (plan && plan.fragmentId !== said.strike) {
          console.warn("[SoulTithe] Strike fragment at RESOLVE differs from the one at dispatch", { dispatched: said.strike, fresh: plan.fragmentId });
          const kept = planStrike({ list: strikeList.filter((f) => f.id === said.strike), hit, pierceMiss });
          if (kept) Object.assign(plan, kept);
        }
      }
      logStrike("resolve", plan?.fragmentId, strikeList);
      if (!plan) { ctx.log(`strikeFragment: no standing fragment to throw`); return false; }
      const c = standing.find((f) => f.tokenDoc?.id === plan.fragmentId);
      if (!c) { ctx.log(`strikeFragment: planned fragment ${plan.fragmentId} not found`); return false; }
      setVar(plan.amount);
      const name = c.actorDoc?.name;
      if (plan.loss <= 0) {
        ctx.log(`strikeFragment: ${name} ${plan.hp} untouched (neither hit nor pierce-miss)`);
        return true;
      }
      // Never a 0 HP write: anything that would leave it at 0 or below is the max_only destroy.
      const kill = plan.destroys || plan.newHp <= 0;
      const max = propNum(c.actorDoc, "max_hp");
      await markAe(c.actorDoc)?.update({
        [`flags.${FLAG_NS}.soulStrikeRound`]: round,
        [`flags.${FLAG_NS}.soulStrikeHp`]: kill ? 0 : plan.newHp,
        [`flags.${FLAG_NS}.soulStrikeKill`]: kill,
        [`flags.${FLAG_NS}.soulStrikeAmount`]: plan.amount,
      });
      if (kill) {
        const playShow = String(options?.show ?? "").trim().toLowerCase() !== "none";
        // The fragment leaves the field here; its stamps go with it.
        await destroyFragments(ctx, [c], { refund: REFUND.MAX_ONLY, show: playShow });
      } else {
        await setFragmentHp(c, plan.newHp, max);
        await clearStrikeStamp(c.actorDoc);
      }
      ctx.log(`strikeFragment: ${name} ${plan.hp} -> ${kill ? 0 : plan.newHp} (${hit ? "hit" : "pierce-miss"})${kill ? " destroyed, max_only" : ""}`);
      await saveNow(ctx);
      return true;
    },

    /**
     * Soul Ripper (B3): the wound is locked at once. Effect row:
     *   { effect_kind: "conflict_event_action", conflict_action: "titheWound",
     *     conflict_amount: "HP_LOST", target_ref: <the player hit> }
     * Each player target loses that much Max HP now (floor 1; a KO'd player gets no
     * lock), and it goes into their fragment, spawned if they have none (a new one does
     * not Call until next round, as at the round end). Not a player: nothing.
     */
    async titheWound(ctx, { tokens = [], amount = 0 } = {}) {
      const want = whole(amount);
      if (want <= 0) return false;
      const party = players(ctx);
      const round = Number(ctx.dCombat?.round) || 0;
      const audience = await watched();
      let any = false;
      let spawned = false;
      for (const t of tokens ?? []) {
        const uuid = (t?.actor ?? t?.document?.actor)?.uuid ?? null;
        const slot = party.findIndex((p) => p.actorDoc?.uuid === uuid);
        if (slot < 0) continue;
        const owner = party[slot];
        const actor = owner.actorDoc;
        const ownerMax = propNum(actor, "max_hp");
        const ownerHp = propNum(actor, "current_hp");
        const wound = titheWoundAmount({ ownerMax, ownerHp, amount: want });
        if (wound <= 0) continue;
        // The fragment first, as in the lock: no Max HP lost to nothing on the field.
        let frag = liveFragmentOf(ctx, actor.uuid);
        const isNew = !frag;
        const pending = [];
        if (isNew) {
          frag = await spawnFragment(ctx, owner, slot, heldFrom(actor) + wound, round, { hold: audience, pending });
          if (!frag) continue;
          spawned = true;
        }
        try {
          const show = audience ? await present(ctx, "tithe", [{
            ownerTokenId: owner.tokenDoc?.id, fragTokenId: frag.tokenDoc?.id, merge: !isNew, delay: 0,
          }]) : null;
          if (show) await show.at(0, show.T.TITHE.TEAR);
          await addStolen(actor, wound);
          // Also the touch: the HUD, the banner and Crisis follow updateActor.
          await actor.update({ "system.props.current_hp": Math.min(ownerHp, ownerMax - wound) }, { diff: false });
          const max = heldFrom(actor);
          const hp = isNew ? max : woundedFragmentHp({ hp: propNum(frag.actorDoc, "current_hp"), oldMax: propNum(frag.actorDoc, "max_hp"), wound, max });
          await setFragmentHp(frag, hp, max);
          any = true;
          ctx.log(`${actor.name} torn at once — lost ${wound} Max HP, fragment ${hp}/${max}`);
          if (show) await show.done;
        } finally { await settleProvisionalSheets(ctx, pending, { pause: audience }); }   // as in the lock
      }
      if (spawned) await refreshRoster(ctx);
      if (any) await saveNow(ctx);
      return any;
    },
  },

  // Max HP comes back; current HP stays where the fight left it.
  async onConflictEnd(ctx) {
    for (const c of fragmentCombatants(ctx)) await removeFragment(ctx, c);
    await sweepLeftovers(ctx);
  },
});
