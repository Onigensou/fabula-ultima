/**
 * Gourmet — the Foundry side of the state (rules: gourmet-rules.js).
 * ---------------------------------------------------------------------------
 * Reads are safe on any client. Every write goes through ONE GM-side handler (advancement-net's single socket,
 * the same relay the Party Menu uses), so a player's Kitchen, drag or rename never races the GM's own writes:
 *   request(op, { actorUuid, ...args }) → the acting GM re-reads the actor, checks the requester owns it, applies
 *   the op to the CURRENT state and writes the whole flag once. Ops on one actor run one after another.
 * After a write, everyone sees `updateActor` with flags.<module>.gourmet in the diff (the HUD gauge and the Party
 * Menu class page listen for that).
 * API: FUCompanion.api.gourmet
 */
import * as R from "./gourmet-rules.js";
import { tasteOfItem as tasteOfItemSync } from "./gourmet-bag.js";
import { registerHandler, request, installNet, isActingGM } from "../advancement/advancement-net.js";
import { skillLevelOf } from "../shared/skill-level.js";

const MOD = R.MODULE_ID;
const TAG = "[FU Gourmet]";
const MSG_REQ = "gourmet.op.req";
const MSG_RES = "gourmet.op.res";

/** Skill names (book, as the world masters spell them) → the keys the rules use. */
export const SKILL_NAMES = Object.freeze({
  cooking: "Cooking", knife: "Knife and Fork", love: "Made with Love", salt: "Salt and Pepper",
  travel: "Traveling Cook", ayce: "All You Can Eat", specialty: "Specialty of the House", dosage: "Skillful Dosage",
});
export const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const KEY_OF = Object.fromEntries(Object.entries(SKILL_NAMES).map(([k, n]) => [idKey(n), k]));
export const skillKeyOf = (name) => KEY_OF[idKey(name)] ?? null;

const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
/** The actor's own (non-container) copy of a skill, by name. */
export function skillItem(actor, key) {
  const want = idKey(SKILL_NAMES[key]);
  return itemsOf(actor).find((i) => idKey(i.name) === want && !String(i.system?.props?.container ?? "").trim()) ?? null;
}
/** Skill levels for the rules: { cooking, knife, love, salt, travel, ayce, specialty, dosage } (0 = not learned). Heroics read 1 when held. */
export function skillsOf(actor) {
  const out = {};
  for (const key of Object.keys(SKILL_NAMES)) {
    const it = skillItem(actor, key);
    out[key] = it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
  }
  return out;
}
export const isGourmet = (actor) => !!skillItem(actor, "cooking");
export const levelOf = (actor) => Number(actor?.system?.props?.level ?? 0) || 0;
export const stateOf = (actor) => R.normalize(actor?.flags?.[MOD]?.[R.FLAG]);
export const capFor = (actor) => R.capOf(skillsOf(actor).cooking);

// ── the GM-side ops ────────────────────────────────────────────────────────
// Each op: (actor, state, args, ctx) → { state, result } | { error }. state is a normalized copy; return it to write.
const TRAVEL_GAP_MS = 5000;
const travelSeen = new Map();   // actorId → ms of the last Travel Roll gain (GM side)
/** Ops any user may ask for any actor: the GM decides everything from the actor itself. */
const OPEN_OPS = new Set(["travel"]);
/** A gain the owner's screen shows as a toast (gourmet-toast.js reads it off the update options). */
const GAIN_OPS = new Set(["gain", "start", "travel"]);
const OPS = {
  /** Random ingredients (rest, Travel Roll, first learn). args: { n, why } */
  gain(actor, st, { n, why }) {
    const g = R.gain(st, n, capFor(actor));
    return { state: g.state, result: { got: g.got, lost: g.lost, why: why ?? "" } };
  },
  /**
   * Traveling Cook: after a Travel Roll, [SL × 2] random ingredients. Any party member's client may ask (the roll fires on
   * the walking client); the GM reads the skill itself and takes one per actor per TRAVEL_GAP_MS (a roll and its Cartography
   * reroll are ONE roll).
   */
  travel(actor, st) {
    const sk = skillsOf(actor);
    if (!sk.cooking || !sk.travel) return { error: "no-skill" };
    const last = travelSeen.get(actor.id) ?? 0, now = Date.now();
    if (now - last < TRAVEL_GAP_MS) return { error: "already" };
    travelSeen.set(actor.id, now);
    const g = R.gain(st, sk.travel * 2, capFor(actor));
    return { state: g.state, result: { got: g.got, lost: g.lost, why: "travel" } };
  },
  /** The first-learn 10 (decision 3: any level, once). */
  start(actor, st) {
    if (st.started) return { state: null, result: { skipped: true } };
    const g = R.gain(st, 10, capFor(actor));
    g.state.started = true;
    return { state: g.state, result: { got: g.got, lost: g.lost, why: "start" } };
  },
  setPick(actor, st, { taste }) {
    const r = R.setPick(st, taste);
    return r.ok ? { state: r.state, result: { taste } } : { error: "no-pick" };
  },
  learnPair(actor, st, { key, roll, pick }) {
    const r = R.learnPair(st, key, roll, pick);
    return r.ok ? { state: r.state, result: { key } } : { error: r.reason };
  },
  saveDish(actor, st, { tastes, name, icon, side }) {
    const r = R.saveDish(st, { id: foundry.utils.randomID(8), tastes, name, icon, side });
    if (r.ok && r.state.last && R.sameTastes(r.state.last.tastes, tastes)) r.state.last = null;
    return r.ok ? { state: r.state, result: { dish: r.dish } } : { error: "bad-dish" };
  },
  editDish(actor, st, { id, name, icon, side }) {
    const r = R.editDish(st, id, { name, icon, side });
    return r.ok ? { state: r.state, result: { dish: r.dish } } : { error: "no-dish" };
  },
  deleteDish(actor, st, { id }) {
    const r = R.deleteDish(st, id);
    return r.ok ? { state: r.state, result: {} } : { error: "no-dish" };
  },
  setHouse(actor, st, { tastes, effects, type }) {
    const r = R.setHouse(st, { tastes, effects, type });
    return r.ok ? { state: r.state, result: { house: r.state.house } } : { error: "bad-house" };
  },
  /** Take the cooked ingredients (the cook itself runs in gourmet-cook.js). args: { counter, ayce, sceneKey } */
  consume(actor, st, { counter, ayce, sceneKey }) {
    for (const t of new Set(counter)) {
      const need = counter.filter((x) => x === t).length;
      if ((st.pantry[t] ?? 0) < need) return { error: `short:${t}` };
    }
    return { state: R.consume(st, counter, { ayce, sceneKey }), result: {} };
  },
  /**
   * A battle cook (gourmet-cook.js runPay): Pick tastes, new pairs, then the plan re-checked against the LIVE
   * state and the ingredients taken, all in one write. args: { plan, lv, conflict, sceneKey, ip, mp }
   * Returns the effect specs to run (pair effects in order, or the House effects).
   */
  async cook(actor, st0, { plan, lv, conflict, sceneKey, ip, mp }) {
    if (!plan || !Array.isArray(plan.counter)) return { error: "no-plan" };
    // r7: bag materials in the pot (plan.src[i] = { id }): still there, still that taste, enough of them
    const mats = matSlots(actor, plan);
    if (mats.error) return { error: mats.error };
    let st = st0;
    for (const t of plan.pickTo ?? []) { const r = R.setPick(st, t); if (!r.ok) return { error: "no-pick" }; st = r.state; }
    for (const l of plan.learned ?? []) { const r = R.learnPair(st, l.key, l.roll, l.pick); if (!r.ok) return { error: `pair-${r.reason}` }; st = r.state; }
    const p = R.planCook({
      state: st, counter: plan.counter, src: plan.src, season: plan.season, order: plan.order, off: plan.off, spec: plan.spec, specOn: plan.specOn,
      skills: skillsOf(actor), lv, conflict, mode: plan.mode, knife: plan.knife, extra: plan.extra, ip, mp, sceneKey,
    });
    if (!p.ok) return { error: p.errors[0] ?? "invalid" };
    if (p.unknown.length && !p.useHouse) return { error: "unknown-pair" };
    st = R.consume(st, plan.counter, { ayce: p.ayce, sceneKey, src: plan.src });
    const { takeFromBag } = await import("./gourmet-bag.js");
    for (const [id, n] of mats.need) { const took = await takeFromBag(actor, actor.items.get(id), n); if (took < n) return { error: "mat-gone" }; }
    st.last = !p.useHouse && !R.dishFor(st, p.tastes) ? { tastes: R.sortTastes(p.tastes) } : st.last;
    const specs = p.useHouse ? p.house.map((h) => h.spec).filter(Boolean) : p.active.filter((a) => !a.why).map((a) => a.spec).filter(Boolean);
    return { state: st, result: { specs, mode: p.mode, knife: p.knife, tastes: p.tastes } };
  },
  /**
   * Out of battle (Party Menu > Class > Open the Pot, r6): the same cook, then the dish lands on one party member here
   * (results 1-4 only; 5-12 need a conflict). args: { plan, lv, eaterUuid }
   */
  async cookOut(actor, st0, { plan, lv, eaterUuid }) {
    const eater = eaterUuid ? await fromUuid(eaterUuid) : actor;
    const who = eater?.actor ?? eater;
    if (!who) return { error: "no-eater" };
    const res = await OPS.cook(actor, st0, { plan: { ...plan, mode: "serve", knife: false, extra: 0 }, lv, conflict: false, sceneKey: null, ip: Number(actor.system?.props?.current_ip) || 0, mp: Number(actor.system?.props?.current_mp) || 0 });
    if (res.error) return res;
    const ipCost = plan.season ? 2 : 0;
    if (ipCost) await actor.update({ "system.props.current_ip": Math.max(0, (Number(actor.system?.props?.current_ip) || 0) - ipCost) });
    const applied = await applyOutOfBattle(who, res.result.specs);
    return { state: res.state, result: { ...res.result, eater: who.name, applied } };
  },
  /** The dish icon library (decision 11): Forge Item Icon/Food/, one tab per folder. Browsed by the GM (players may lack file browsing). No write. */
  async listIcons() {
    const ROOT = "Item Icon/Food/", IMG = /\.(webp|png|jpe?g|gif|svg)$/i;
    const browse = async (p) => { try { return await FilePicker.browse("forgevtt", p); } catch { return null; } };
    const top = await browse(ROOT);
    if (!top) return { error: "no-library" };
    const folders = [];
    const walk = async (dir, depth, acc) => {
      const l = depth ? await browse(dir) : null;
      if (!l) return;
      for (const f of l.files ?? []) if (IMG.test(String(f).split("?")[0])) acc.push(String(f));
      if (depth < 2) for (const d of l.dirs ?? []) await walk(d, depth + 1, acc);
    };
    for (const d of top.dirs ?? []) {
      const files = [];
      await walk(d, 1, files);
      let name = String(d).replace(/\/+$/, "").split("/").pop();
      try { name = decodeURIComponent(name); } catch { /* keep */ }
      if (files.length) folders.push({ name, files: files.slice(0, 300) });
    }
    return { state: null, result: { folders } };
  },
  /** Bag ingredient items into the Pantry, one way (decision 1). args: { itemUuid, qty } — the item's taste: gourmet-bag.js. */
  async putFromBag(actor, st, { itemUuid, qty }) {
    const { tasteOfItem, takeFromBag } = await import("./gourmet-bag.js");
    const item = await fromUuid(itemUuid);
    const taste = tasteOfItem(item);
    if (!taste) return { error: "no-taste" };
    const room = Math.max(0, capFor(actor) - R.heldOf(st));
    const want = Math.min(Math.max(1, Math.floor(Number(qty) || 1)), room);
    if (want < 1) return { error: "full" };
    const took = await takeFromBag(actor, item, want);
    if (took < 1) return { error: "empty" };
    const r = R.putFromBag(st, taste, took, capFor(actor));
    return { state: r.state, result: { taste, added: r.added } };
  },
};

/** r7: the plan's bag materials, checked against the actor's real items. → { need: Map(id → n) } | { error } */
function matSlots(actor, plan) {
  const need = new Map();
  const src = Array.isArray(plan.src) ? plan.src : [];
  for (let i = 0; i < plan.counter.length; i++) {
    const s = src[i];
    if (!s?.id) continue;
    const item = actor.items.get(s.id);
    if (!item) return { error: "mat-gone" };
    if (tasteOfItemSync(item) !== plan.counter[i]) return { error: "mat-taste" };
    need.set(s.id, (need.get(s.id) ?? 0) + 1);
  }
  for (const [id, n] of need) if ((parseInt(actor.items.get(id)?.system?.props?.item_quantity) || 0) < n) return { error: "mat-short" };
  return { need };
}

/** A dish outside a conflict, straight onto the eater: HP / MP (to max), cures, inflicts. */
async function applyOutOfBattle(actor, specs) {
  const out = [];
  const P = actor.system?.props ?? {};
  const upd = {};
  const add = (k, n) => {
    const cur = Number(upd[`system.props.current_${k}`] ?? P[`current_${k}`]) || 0, max = Number(P[`max_${k}`]) || 0;
    upd[`system.props.current_${k}`] = max ? Math.min(max, cur + n) : cur + n;
  };
  const statusId = (name) => (CONFIG.statusEffects ?? []).find((s) => String(s.id).toLowerCase() === String(name).toLowerCase() || String(game.i18n?.localize?.(s.name ?? s.label ?? "") ?? "").toLowerCase() === String(name).toLowerCase())?.id ?? null;
  for (const s of specs ?? []) {
    try {
      if (s.kind === "hp" || s.kind === "mp") { add(s.kind, s.amount); out.push(s.kind); }
      else if (s.kind === "hpmp") { add("hp", s.amount); add("mp", s.amount); out.push("hpmp"); }
      else if (s.kind === "cure" || s.kind === "cureOne") {
        let left = s.kind === "cureOne" ? 1 : Infinity;
        for (const name of s.statuses ?? []) {
          if (left < 1) break;
          const low = String(name).toLowerCase();
          const hits = actor.effects.filter((e) => String(e.name ?? "").toLowerCase() === low || e.statuses?.has?.(low));
          if (hits.length) { await actor.deleteEmbeddedDocuments("ActiveEffect", hits.map((e) => e.id)); left--; out.push(`cure:${name}`); }
        }
      } else if (s.kind === "inflict") {
        const id = statusId(s.status);
        if (id && actor.toggleStatusEffect) { await actor.toggleStatusEffect(id, { active: true }); out.push(`inflict:${s.status}`); }
      }
    } catch (e) { console.warn(TAG, "out-of-battle effect failed", s, e); }
  }
  if (Object.keys(upd).length) await actor.update(upd);
  return out;
}

const chains = new Map();   // actorId → promise (one op at a time per actor)

async function handle(payload) {
  const { op, actorUuid, args = {}, requesterUserId } = payload ?? {};
  const fn = OPS[op];
  if (!fn) return { ok: false, reason: "unknown-op" };
  const actor = await fromUuid(actorUuid);
  if (!actor) return { ok: false, reason: "no-actor" };
  const user = requesterUserId ? game.users.get(requesterUserId) : game.user;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER") && !OPEN_OPS.has(op)) return { ok: false, reason: "not-owner" };
  const run = async () => {
    const out = await fn(actor, stateOf(actor), args, { user });
    if (out?.error) return { ok: false, reason: out.error };
    if (out?.state) await actor.update({ [`flags.${MOD}.${R.FLAG}`]: out.state },
      { fuGourmet: op, ...(GAIN_OPS.has(op) && (out.result?.got?.length || out.result?.lost) ? { fuGourmetGain: { got: out.result.got, lost: out.result.lost ?? 0, why: out.result.why ?? op } } : {}) });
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

/** Did this updateActor diff touch the Gourmet state? (cheap gate for HUD / menu listeners) */
export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.${R.FLAG}`);
