/**
 * Merchant — the Foundry side of the Trade Points state (rules: merchant-rules.js).
 * ---------------------------------------------------------------------------
 * Same pattern as Gourmet (gourmet-store.js): reads are safe on any client; every write goes through ONE GM-side
 * handler on advancement-net's socket, which re-reads the actor, checks the requester owns it (or is the GM), applies
 * the op to the CURRENT state and writes the whole flag once. Ops on one actor run one after another.
 * Everyone then sees `updateActor` with flags.<module>.merchant in the diff (the HUD gauge and the Party Menu page).
 */
import * as R from "./merchant-rules.js";
import { registerHandler, request, installNet, isActingGM } from "../advancement/advancement-net.js";
import { skillLevelOf } from "../shared/skill-level.js";

const MOD = R.MODULE_ID;
const TAG = "[FU Merchant]";
const MSG_REQ = "merchant.op.req";
const MSG_RES = "merchant.op.res";

/** Skill names (as the world spells them) → the keys the code uses. */
export const SKILL_NAMES = Object.freeze({
  winds: "Winds of Trade", heard: "I've Heard of It!", stock: "Private Stock", expire: "Expiration Date",
  treasure: "Real Treasure", future: "For a Better Future", nap: "Power Nap",
});
export const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const KEY_OF = Object.fromEntries(Object.entries(SKILL_NAMES).map(([k, n]) => [idKey(n), k]));
export const skillKeyOf = (name) => KEY_OF[idKey(name)] ?? null;

const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
export function skillItem(actor, key) {
  const want = idKey(SKILL_NAMES[key]);
  return itemsOf(actor).find((i) => idKey(i.name) === want && !String(i.system?.props?.container ?? "").trim()) ?? null;
}
/** { winds, heard, stock, expire, treasure, future, nap } skill levels (0 = not learned; Heroics read 1). */
export function skillsOf(actor) {
  const out = {};
  for (const key of Object.keys(SKILL_NAMES)) {
    const it = skillItem(actor, key);
    out[key] = it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
  }
  return out;
}
/** A Merchant here = holds Winds of Trade (the skill that gives Trade Points at all). */
export const isMerchant = (actor) => actor?.type === "character" && !!skillItem(actor, "winds");
export const levelOf = (actor) => Number(actor?.system?.props?.level ?? 0) || 0;
export const stateOf = (actor) => R.normalize(actor?.flags?.[MOD]?.[R.FLAG]);
export const capFor = (actor) => R.capOf(skillsOf(actor).winds);
/** Trade Points right now (0 for a non-Merchant). */
export const tpOf = (actor) => (isMerchant(actor) ? Math.min(stateOf(actor).tp, capFor(actor)) : 0);

// ── the GM-side ops ────────────────────────────────────────────────────────
// Each op: (actor, state, args, ctx) → { state, result } | { error }. state is a normalized copy; return it to write.
const GAIN_OPS = new Set(["gain", "start", "treasure"]);
const OPS = {
  /** args: { n, why } */
  gain(actor, st, { n, why }) {
    if (!isMerchant(actor)) return { error: "no-skill" };
    const g = R.gain(st, n, capFor(actor));
    g.state.log.push({ t: Date.now(), d: g.got, why: why ?? "" });
    return { state: g.state, result: { got: g.got, lost: g.lost, why: why ?? "" } };
  },
  /** First learn of Winds of Trade: 2 TP, once. */
  start(actor, st) {
    if (st.started) return { state: null, result: { skipped: true } };
    const g = R.gain(st, 2, capFor(actor));
    g.state.started = true;
    return { state: g.state, result: { got: g.got, lost: g.lost, why: "start" } };
  },
  /** args: { n, why } */
  spend(actor, st, { n, why }) {
    const r = R.spend(st, n);
    if (!r.ok) return { error: "short" };
    r.state.log.push({ t: Date.now(), d: -Math.abs(Number(n) || 0), why: why ?? "" });
    return { state: r.state, result: { spent: Number(n) || 0, why: why ?? "" } };
  },
  /** Real Treasure: once per session, SL(Real Treasure) + 1 TP (GM only; needs Winds of Trade). args: { donate } */
  treasure(actor, st, { donateTo }, ctx) {
    if (!ctx.user?.isGM) return { error: "gm-only" };
    const sk = skillsOf(actor);
    if (!sk.treasure || !sk.winds) return { error: "no-skill" };
    if (st.treasureUsed) return { error: "already" };
    let s = st, got = 0, lost = 0, town = null;
    if (donateTo && sk.future) {
      const d = R.donate(s, donateTo, sk.winds + sk.treasure); s = d.state; town = d.town;
      const g = R.gain(s, 1, capFor(actor)); s = g.state; got = g.got; lost = g.lost;
    } else {
      const g = R.gain(s, sk.treasure + 1, capFor(actor)); s = g.state; got = g.got; lost = g.lost;
    }
    s.treasureUsed = true;
    s.log.push({ t: Date.now(), d: got, why: "treasure" });
    return { state: s, result: { got, lost, why: "treasure", town } };
  },
  /** A new session: Real Treasure is ready again. */
  newSession(actor, st, a, ctx) {
    if (!ctx.user?.isGM) return { error: "gm-only" };
    if (!st.treasureUsed) return { state: null, result: { skipped: true } };
    st.treasureUsed = false;
    return { state: st, result: {} };
  },
  /** For a Better Future: gain 1 instead and raise a settlement. args: { town, why } */
  donate(actor, st, { town, why }) {
    const sk = skillsOf(actor);
    if (!sk.future) return { error: "no-skill" };
    const d = R.donate(st, town, sk.winds + sk.treasure);
    if (!d.ok) return { error: "no-town" };
    const g = R.gain(d.state, 1, capFor(actor));
    g.state.log.push({ t: Date.now(), d: g.got, why: `${why ?? "gain"} (donated)` });
    return { state: g.state, result: { got: g.got, lost: g.lost, town: d.town, why: why ?? "" } };
  },
  /** GM tool: set a settlement's prosperity by hand. args: { town, value } */
  setTown(actor, st, { town, value }, ctx) {
    if (!ctx.user?.isGM) return { error: "gm-only" };
    const key = R.townKey(town);
    if (!key) return { error: "no-town" };
    st.towns[key] = { name: st.towns[key]?.name ?? String(town).trim(), prosperity: Math.max(0, Math.trunc(Number(value) || 0)) };
    return { state: st, result: { town: st.towns[key] } };
  },
  /** GM tool: set TP by hand (clamped to the cap). */
  setTp(actor, st, { value }, ctx) {
    if (!ctx.user?.isGM) return { error: "gm-only" };
    st.tp = Math.max(0, Math.min(capFor(actor), Math.trunc(Number(value) || 0)));
    return { state: st, result: { tp: st.tp } };
  },
};

const chains = new Map();   // actorId → promise (one op at a time per actor)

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
    if (out?.state) {
      const gainInfo = GAIN_OPS.has(op) && (out.result?.got || out.result?.lost) ? { got: out.result.got, lost: out.result.lost ?? 0, why: out.result.why ?? op } : null;
      await actor.update({ [`flags.${MOD}.${R.FLAG}`]: out.state }, { fuMerchant: op, ...(gainInfo ? { fuMerchantGain: gainInfo } : {}) });
    }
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

/** Did this updateActor diff touch the Merchant state? */
export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.${R.FLAG}`);
