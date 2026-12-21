/**
 * Monk — the Foundry side of the Soul Bead state (rules: monk-rules.js). The Ace of Cards store pattern.
 * ---------------------------------------------------------------------------
 * State lives on the actor: flags.<module>.monkBeads (shape: monk-rules.js header). Reads are safe on any client (the
 * plate chip and the spectator panel read it). Every write goes through ONE GM-side handler (advancement-net's relay):
 * op(actor, name, args) → the acting GM re-reads the actor, checks the requester owns it, applies the op to the CURRENT
 * state and writes the flag once. Ops on one actor run one after another.
 * Beads only exist in a conflict: "start" on battle start, "end" on battle end. The Clarity loadout (load + recips) stays
 * between battles and is set out of battle on the Party Menu class page (decision mk-camp "yes").
 * API: FUCompanion.api.monk
 */
import * as R from "./monk-rules.js";
import { registerHandler, request, installNet, isActingGM } from "../advancement/advancement-net.js";
import { skillLevelOf } from "../shared/skill-level.js";

export const MOD = "fabula-ultima-companion";
export const FLAG = "monkBeads";
const TAG = "[FU Monk]";
const MSG_REQ = "monk.op.req";
const MSG_RES = "monk.op.res";

/** Skill names as the world spells them. "Soul Beads" is the rule passive granted with the class (decision mk-text). */
export const SKILL_NAMES = Object.freeze({
  beads: ["Soul Beads"], clarity: ["Clarity"], resonant: ["Resonant Clarity"], renewal: ["Soul Renewal"], shot: ["Spirit Shot"],
  fortress: ["Spiritual Fortress"], crystal: ["Crystal Clear"], beaded: ["Beaded Weapon"],
});
export const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
/** A skill item (not gear-contained). "Clarity" must be the Monk's (class Monk), never another item of that name. */
export function skillItem(actor, key) {
  const want = new Set((SKILL_NAMES[key] ?? []).map(idKey));
  return itemsOf(actor).find((i) => want.has(idKey(i.name)) && !String(i.system?.props?.container ?? "").trim()
    && (key !== "clarity" || /monk/i.test(String(i.system?.props?.class ?? "Monk")))) ?? null;
}
/** { beads, clarity, resonant, renewal, shot, fortress, crystal, beaded } skill levels (0 = not learned; Heroics read 1). */
export function skillsOf(actor) {
  const out = {};
  for (const key of Object.keys(SKILL_NAMES)) {
    const it = skillItem(actor, key);
    out[key] = it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
  }
  return out;
}
/** A Monk: holds Soul Beads or any bead skill (Clarity alone does not count: the name is shared). */
export const isMonk = (actor) => ["beads", "renewal", "shot", "fortress", "beaded", "resonant", "crystal"].some((k) => !!skillItem(actor, k));
export const levelOf = (actor) => Number(actor?.system?.props?.level ?? 0) || 0;
export const wlpDieOf = (actor) => { const p = actor?.system?.props ?? {}; return Number(p.wlp_current) || Number(p.wlp_base) || 6; };
/** The Soul Bead limit right now (current WLP die). */
export const limitOf = (actor) => R.limitFor(wlpDieOf(actor));
export const stateOf = (actor) => R.readState(actor?.flags?.[MOD]?.[FLAG]);
export const curMp = (actor) => Number(actor?.system?.props?.current_mp ?? 0) || 0;
const logPush = (st, entry) => ({ ...st, log: (st.log || []).concat([{ t: Date.now(), ...entry }]).slice(-20) });

/**
 * Everything the HUD needs, one read (plate chip, Bead panel, class page, spectators).
 * → { active, core, resolve, total, limit, released, beaded, editable, pairPing, load, recips, sk,
 *     lit: [pick…], shared: [pick…], crystal: bool, full: bool }
 */
export function viewOf(actor) {
  const st = stateOf(actor), sk = skillsOf(actor), limit = limitOf(actor);
  return {
    active: st.active, core: st.core, resolve: st.resolve, total: R.total(st), limit, released: st.released, beaded: st.beaded,
    editable: !st.active || st.editable, pairPing: st.pairPing, load: st.load, recips: st.recips, sk,
    lit: sk.clarity ? R.litPicks(st, sk.clarity) : [], shared: R.sharedPicks(st, sk.clarity, sk.resonant),
    crystal: sk.crystal > 0 && R.crystalOn(st, limit), full: R.fullString(st, limit),
  };
}

// ── the GM-side ops ────────────────────────────────────────────────────────
const OPS = {
  /** battle start: a full set of Core beads (not on a resume of the same battle) */
  start: (actor, st, { combatId = null } = {}) => {
    if (st.active && combatId && st.combatId === combatId) return { state: st, result: { resumed: true } };
    return { state: logPush({ ...R.freshBattle(st, limitOf(actor), combatId), log: [] }, { op: "start" }), result: { resumed: false } };
  },
  /** battle end: the beads and the Clarity picks are gone */
  end: (actor, st) => ({ state: { ...R.blank(st), load: [], log: st.log }, result: {} }),
  /** release n beads. args { n, why, to, pick } (to = one token uuid per bead, for the orbit's flight; pick = { core, resolve }
   *  the beads the player clicked, else Core first) → { core, resolve } spent */
  spend: (actor, st, { n = 0, why = "", to = null, pick = null } = {}) => {
    if (!st.active) return { error: "no-beads" };
    const r = R.spend(st, n, pick);
    if (!r.ok) return { error: r.error };
    return { state: logPush(r.state, { op: "spend", n, why, core: r.core, resolve: r.resolve, ...(Array.isArray(to) && to.length ? { to: to.map(String).slice(0, 12) } : {}) }), result: { core: r.core, resolve: r.resolve, kinds: "c".repeat(r.core) + "r".repeat(r.resolve) } };
  },
  /** start of the Monk's turn: +2 Resolve (after the first release); the loadout is editable this turn */
  tick: (actor, st, { turnKey = null } = {}) => {
    if (!st.active) return { error: "no-beads" };
    if (turnKey && st.turnKey === turnKey) return { state: st, result: { gained: 0, newPair: false, repeat: true } };
    const r = R.tick(st, limitOf(actor));
    return { state: logPush({ ...r.state, editable: true, turnKey }, { op: "tick", gained: r.gained }), result: { gained: r.gained, newPair: r.newPair } };
  },
  /** end of the Monk's turn: the loadout locks until her next turn start */
  turnEnd: (actor, st) => (st.active ? { state: { ...st, editable: false }, result: {} } : { state: st, result: {} }),
  /** the Clarity loadout (+ Resonant recipients). Out of battle, or during the Monk's own turn. args { load, recips } */
  setLoadout: (actor, st, { load, recips } = {}, { user } = {}) => {
    if (st.active && !st.editable && !user?.isGM) return { error: "locked" };
    const next = { ...st };
    if (load !== undefined) next.load = R.normalizeLoad(load);
    if (recips !== undefined) next.recips = R.normalizeRecips(recips);
    return { state: next, result: {} };
  },
  /** Beaded Weapon: the full string goes into the weapon (no 2 MP per bead; the 40 MP is the skill's cost) */
  beaded: (actor, st, { weaponId, weaponName = "" } = {}) => {
    if (!st.active) return { error: "no-beads" };
    if (!R.fullString(st, limitOf(actor))) return { error: "not-full" };
    if (!weaponId) return { error: "no-weapon" };
    return { state: logPush({ ...st, core: 0, resolve: 0, load: [], released: true, beaded: { weaponId: String(weaponId), weaponName: String(weaponName) } }, { op: "beaded", weaponName }), result: {} };
  },
  clearBeaded: (actor, st) => ({ state: { ...st, beaded: null }, result: {} }),
  /** Clarity: a benefit for a waiting pair (the turn-start menu, monk-clarity.js). args { k, v } */
  pick: (actor, st, { k, v } = {}) => {
    const r = R.pickBenefit(st, skillsOf(actor).clarity, k, v);
    if (!r.ok) return { error: r.error };
    return { state: logPush(r.state, { op: "pick", why: R.benefitKey(r.pick) }), result: { pick: r.pick } };
  },
  /** Resonant Clarity: share the newest lit benefit */
  share: (actor, st, { to } = {}) => {
    const sk = skillsOf(actor), r = R.shareNewest(st, sk.clarity, sk.resonant, to);
    if (!r.ok) return { error: r.error };
    return { state: logPush(r.state, { op: "share" }), result: {} };
  },
};

const chains = new Map();
async function handle(payload) {
  const { op, actorUuid, args = {}, requesterUserId } = payload ?? {};
  const fn = OPS[op];
  if (!fn) return { ok: false, reason: "unknown-op" };
  const actor = await fromUuid(actorUuid);
  if (!actor) return { ok: false, reason: "no-actor" };
  const user = requesterUserId ? game.users.get(requesterUserId) : game.user;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) return { ok: false, reason: "not-owner" };
  const run = async () => {
    const out = await fn(actor, stateOf(actor), args, { user });
    if (out?.error) return { ok: false, reason: out.error };
    if (out?.state) await actor.update({ [`flags.${MOD}.${FLAG}`]: out.state }, { fuMonk: op });
    return { ok: true, ...(out?.result ?? {}) };
  };
  const prev = chains.get(actor.id) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(actor.id, next.catch(() => {}));
  try { return await next; }
  catch (e) { console.error(TAG, op, e); return { ok: false, reason: "error" }; }
}

/** Run a state op as the acting GM (directly on the GM, over the socket for a player). */
export function op(actor, name, args = {}) {
  const actorUuid = typeof actor === "string" ? actor : actor?.uuid;
  return request(MSG_REQ, { op: name, actorUuid, args }, { timeoutMs: 15000 });
}
export { isActingGM };

registerHandler(MSG_REQ, MSG_RES, handle);
Hooks.once("ready", () => installNet());

export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.${FLAG}`);
