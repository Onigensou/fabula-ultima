/**
 * Tamer — the Tamer Stock (roster) on the actor + its GM-side writes (Ace / Gourmet store pattern).
 * ---------------------------------------------------------------------------
 * flags.<module>.tamerStock = {
 *   creatures: [{ key, name, species, rank, level, attitude, rs, vu, attacks: [{ name, A1, A2, element, range, img }],
 *                 img, battler, sourceUuid, spent (scene key | null), from?, source: "negotiate"|"fusion"|"starter" }],
 *   talk: { targetTokenUuid, targetActorUuid, name, attitude, why, dl, level, elite, img, battler, filled, clockId, price?, log: [] } | null,
 *   fuseCharges: 0|1,          // Hybridization: one fusion per rest (tm-fuse-count)
 *   lend: { key, name, rs, vu, why } | null,   // the affinities the Tamer carries now (HUD Active strip)
 *   guard: key | null,         // Interceptor: the creature that guards first (HUD Guard toggle)
 *   box: { boxes: [{ name, wall, slots }] },   // the Creature Box (tamer-box.js): storage, counts for nothing in play
 * }
 * A creature is a SNAPSHOT (the source monster may be gone). Its basic attacks are also real hidden items on the Tamer
 * (tm-store), kept in step by syncAttackItems after every stock write (GM). Every write runs on ONE GM (advancement-net relay).
 * API: FUCompanion.api.tamer
 */
import * as R from "./tamer-rules.js";
import { registerHandler, request, installNet, isActingGM } from "../advancement/advancement-net.js";
import { skillLevelOf } from "../shared/skill-level.js";
import * as BX from "./tamer-box.js";

export const MOD = "fabula-ultima-companion";
export const FLAG = "tamerStock";
const TAG = "[FU Tamer]";
const MSG_REQ = "tamer.op.req";
const MSG_RES = "tamer.op.res";

export const SKILL_NAMES = Object.freeze({
  negotiate: ["Negotiate"], allout: ["All-Out Attack"], hybrid: ["Hybridization"], intercept: ["Interceptor"], unleash: ["Unleash"],
  elite: ["Elite Recruitment"], expanded: ["Expanded Party"], rapid: ["Rapid Hybridization"],
});
export const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const KEY_OF = {}; for (const [k, ns] of Object.entries(SKILL_NAMES)) for (const n of ns) KEY_OF[idKey(n)] = k;
export const skillKeyOf = (name) => KEY_OF[idKey(name)] ?? null;

const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
export const isAttackItem = (it) => !!it?.flags?.[MOD]?.tamerAttack;
export function skillItem(actor, key) {
  const want = new Set((SKILL_NAMES[key] ?? []).map(idKey));
  return itemsOf(actor).find((i) => want.has(idKey(i.name)) && !isAttackItem(i) && !String(i.system?.props?.container ?? "").trim()) ?? null;
}
/** skill levels (0 = not learned; Heroics read 1) */
export function skillsOf(actor) {
  const out = {};
  for (const key of Object.keys(SKILL_NAMES)) {
    const it = skillItem(actor, key);
    out[key] = it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
  }
  return out;
}
/** Expanded Party picks: the Species flags its level-up choice sets (two takes = two different Species) */
export function expandedOf(actor) {
  const f = actor?.flags?.[MOD] ?? {};
  return R.EXTRA_SPECIES.filter((s) => { const v = f[`expanded_party_${s}`]; return v === true || v === 1 || v === "1" || v === "true"; });
}
export const isTamer = (actor) => !!skillItem(actor, "negotiate");
export const levelOf = (actor) => Number(actor?.system?.props?.level ?? 0) || 0;
export const capOfActor = (actor) => { const sk = skillsOf(actor); return R.capOf({ negotiate: sk.negotiate, expanded: expandedOf(actor).length }); };
export const sceneKeyNow = () => { try { const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.(); return d ? `combat:${d.dCombat?.id ?? d.id ?? "live"}` : `scene:${canvas?.scene?.id ?? "none"}`; } catch { return "scene:none"; } };

const blank = () => ({ creatures: [], talk: null, fuseCharges: 0, lend: null, guard: null, box: BX.defaultBox() });
export function stateOf(actor) {
  const raw = actor?.flags?.[MOD]?.[FLAG];
  if (!raw || typeof raw !== "object") return blank();
  return { creatures: Array.isArray(raw.creatures) ? raw.creatures.filter((c) => c && c.key) : [], talk: raw.talk ?? null,
    fuseCharges: Number(raw.fuseCharges) > 0 ? 1 : 0, lend: raw.lend ?? null, guard: raw.guard ?? null, box: BX.normBox(raw.box) };
}
/** what the HUD / chip / All-Out read: the creatures with a live "spent" mark (spent this scene) */
export function liveView(actor, st = stateOf(actor)) {
  const sk = sceneKeyNow();
  return { ...st, sceneKey: sk, cap: capOfActor(actor), used: R.usedSlots(st.creatures),
    creatures: st.creatures.map((c) => ({ ...c, spentNow: R.isSpent(c, sk) })) };
}

/** Box swaps (Seal <-> Box) only while resting: the active scene is a camp. The world setting opens them anywhere (demo / GM tools). */
export const BOX_SETTING = "tamerBoxAnywhere";
export function boxOpen() {
  try { if (game.settings.get(MOD, BOX_SETTING)) return true; } catch {}
  const sc = game.scenes?.active;
  return sc?.flags?.[MOD]?.oniFabula?.general?.sceneMode === "camp";
}

// ── the GM-side ops ────────────────────────────────────────────────────────
const findC = (st, key) => st.creatures.find((c) => c.key === key) ?? null;
const OPS = {
  talkStart: (actor, st, { talk } = {}) => ({ state: { ...st, talk: { filled: 0, log: [], ...talk } }, result: {} }),
  talkSet: (actor, st, { patch } = {}) => (st.talk ? { state: { ...st, talk: { ...st.talk, ...(patch ?? {}), log: (st.talk.log ?? []).concat(patch?.logLine ? [patch.logLine] : []).slice(-8) } }, result: {} } : { error: "no-talk" }),
  talkClear: (actor, st) => ({ state: { ...st, talk: null }, result: {} }),
  /** args { creature, release: [keys], box: [keys] (Seal creatures sent to the Box to make room — house rule), toBox (the newcomer goes straight to the Box) } */
  recruit: (actor, st, { creature, release = [], box = [], toBox = false } = {}) => {
    if (!creature?.key) return { error: "bad-creature" };
    const cap = capOfActor(actor);
    if (toBox) {
      const spot = BX.firstFree(st.box); if (!spot) return { error: "box-full" };
      const nb = BX.normBox(st.box); nb.boxes[spot.b].slots[spot.i] = { ...creature, spent: null };
      return { state: { ...st, box: nb, talk: null }, result: { boxed: [creature.key] } };
    }
    if (!R.roomFor(st.creatures, creature, cap, release.concat(box))) return { error: "full" };
    let s2 = st;
    if (box.length) { const r = BX.sendToBox(st, box); if (r.error) return r; s2 = r.state; }
    const creatures = s2.creatures.filter((c) => !release.includes(c.key)).concat([{ spent: null, ...creature }]);
    return { state: { ...s2, creatures, talk: null, lend: release.includes(s2.lend?.key) ? null : s2.lend, guard: release.includes(s2.guard) ? null : s2.guard },
      result: { released: release, boxed: box } };
  },
  /** Seal or Box */
  release: (actor, st, { key } = {}) => { const r = BX.remove(st, key); return r.error ? r : { state: r.state, result: {} }; },
  rename: (actor, st, { key, name } = {}) => { const nm = String(name ?? "").trim().slice(0, 40); if (!nm) return { error: "bad-name" };
    const r = BX.patch(st, key, (c) => ({ ...c, name: nm })); return r.error ? r : { state: r.state, result: {} }; },
  /** the Creature Box: move / swap between the Seal and the Box (only while resting: boxOpen) and rename a box */
  boxMove: (actor, st, { from, to } = {}) => { if (!boxOpen()) return { error: "not-resting" };
    const r = BX.move(st, from, to, capOfActor(actor)); return r.error ? r : { state: r.state, result: {} }; },
  boxRename: (actor, st, { b, name } = {}) => { const r = BX.renameBox(st, b, name); return r.error ? r : { state: r.state, result: {} }; },
  /** Interceptor: the creature is out until the scene ends */
  spend: (actor, st, { key, sceneKey = sceneKeyNow() } = {}) => { const c = findC(st, key); if (!c) return { error: "no-creature" }; if (R.isSpent(c, sceneKey)) return { error: "spent" };
    return { state: { ...st, creatures: st.creatures.map((x) => (x.key === key ? { ...x, spent: sceneKey } : x)) }, result: {} }; },
  unspendAll: (actor, st) => ({ state: { ...st, creatures: st.creatures.map((c) => ({ ...c, spent: null })) }, result: {} }),
  /** Hybridization (rest charge) / Rapid Hybridization (rapid: true, no charge). args { a, b, parent, attacks, name, rapid } */
  fuse: (actor, st, { a, b, parent = 0, attacks = [], name = "", rapid = false, sceneKey = sceneKeyNow() } = {}) => {
    if (!rapid && st.fuseCharges < 1) return { error: "no-charge" };
    // Rapid Hybridization (in battle) fuses Seal creatures only; Hybridization at rest may take Box creatures too
    const A = rapid ? findC(st, a) : BX.creatureAt(st, a), B = rapid ? findC(st, b) : BX.creatureAt(st, b);
    if (!A || !B) return { error: "no-creature" };
    if (R.isSpent(A, sceneKey) || R.isSpent(B, sceneKey)) return { error: "spent" };
    const r = R.fuse(A, B, { parent, attacks, name, eliteRecruitment: skillsOf(actor).elite > 0 });
    if (!r.ok) return { error: r.reason };
    if (!findC(st, a) || !findC(st, b)) {   // a Box parent: the result takes parent a's place (Seal or Box)
      const p = BX.fusePlace(st, a, b, r.creature, capOfActor(actor)); if (p.error) return p;
      return { state: { ...p.state, fuseCharges: 0 }, result: { creature: r.creature } };
    }
    const creatures = st.creatures.filter((c) => c.key !== a && c.key !== b).concat([r.creature]);
    return { state: { ...st, creatures, fuseCharges: rapid ? st.fuseCharges : 0, lend: st.lend && [a, b].includes(st.lend.key) ? null : st.lend }, result: { creature: r.creature } };
  },
  setCharge: (actor, st, { n = 1 } = {}) => ({ state: { ...st, fuseCharges: n > 0 ? 1 : 0 }, result: {} }),
  lend: (actor, st, { lend = null } = {}) => ({ state: { ...st, lend }, result: {} }),
  /** Interceptor: the creature that guards first (a creature resisting the hit's element still goes first, × 2) */
  setGuard: (actor, st, { key = null } = {}) => ({ state: { ...st, guard: key && findC(st, key) ? key : null }, result: {} }),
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
    if (out?.state) await actor.update({ [`flags.${MOD}.${FLAG}`]: out.state }, { fuTamer: op });
    if (["recruit", "release", "fuse", "rename", "boxMove"].includes(op)) { try { await syncAttackItems(actor); } catch (e) { console.error(TAG, "attack items", e); } }
    return { ok: true, ...(out?.result ?? {}) };
  };
  const prev = chains.get(actor.id) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(actor.id, next.catch(() => {}));
  try { return await next; }
  catch (e) { console.error(TAG, op, e); return { ok: false, reason: "error" }; }
}

/** Run a stock op as the acting GM (directly on the GM, over the socket for a player). */
export function op(actor, name, args = {}) {
  const actorUuid = typeof actor === "string" ? actor : actor?.uuid;
  return request(MSG_REQ, { op: name, actorUuid, args }, { timeoutMs: 15000 });
}
export { isActingGM };
registerHandler(MSG_REQ, MSG_RES, handle);
Hooks.once("ready", () => installNet());
export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.${FLAG}`);

// ── the hidden creature-attack items (tm-store) ─────────────────────────────
const attackSig = (c, i) => `${c.key}:${i}`;
/** the item data of creature c's attack i, cloned from the Tamer's own Negotiate skill (a skill-template item the sheet knows) */
export function attackItemData(actor, c, i) {
  const base = skillItem(actor, "negotiate");
  const at = c.attacks[i];
  const data = base.toObject();
  delete data._id;
  data.name = `${at.name} (${c.name})`;
  data.img = at.img || c.img || data.img;
  data.effects = [];
  const p = data.system?.props ?? {};
  for (const k of Object.keys(p)) if (/_table$/.test(k)) p[k] = {};
  Object.assign(p, {
    skill_type: "", menu_hidden: true, isCheck: false, cost: `${R.CREATURE_ATTACK_MP} MP`,
    rolled_atr1: at.A1, rolled_atr2: at.A2, type_damage: at.element ?? "physical", skill_range: at.range ?? "Melee", weapon_range: at.range ?? "Melee",
    pre_activate_effect_ref: "", on_activate_effect_ref: "", skill_target: "One creature",
    description: `<p>${c.name}'s basic attack. Attack action · 10 MP · your Attributes.</p>`,
    implementation_note: "Tamer creature attack (scripts/tamer): offered in the Attack command under Creatures. Kept in step with the Tamer Stock; don't edit by hand.",
  });
  data.system = { ...(data.system ?? {}), props: p, uniqueId: "" };
  data.flags = { ...(data.flags ?? {}), [MOD]: { tamerAttack: { key: c.key, i, sig: attackSig(c, i), creature: c.name, attitude: c.attitude, rs: c.rs ?? null, vu: c.vu ?? null },
    animSolo: { family: "tamer", move: "tm_strike", turn: "tm_strike" } } };
  return data;
}
/** GM: create / delete / rename the hidden attack items so they match the stock */
export async function syncAttackItems(actor) {
  if (!actor || !skillItem(actor, "negotiate")) return { created: 0, deleted: 0 };
  const st = stateOf(actor);
  const want = new Map(); for (const c of st.creatures) (c.attacks ?? []).forEach((_, i) => want.set(attackSig(c, i), [c, i]));
  const have = itemsOf(actor).filter(isAttackItem);
  const del = [], upd = [];
  for (const it of have) { const f = it.flags[MOD].tamerAttack; const w = want.get(f.sig);
    if (!w) { del.push(it.id); continue; }
    const d = attackItemData(actor, w[0], w[1]);
    if (it.name !== d.name) upd.push({ _id: it.id, name: d.name, [`flags.${MOD}.tamerAttack`]: d.flags[MOD].tamerAttack });
    want.delete(f.sig); }
  if (del.length) await actor.deleteEmbeddedDocuments("Item", del);
  if (upd.length) await actor.updateEmbeddedDocuments("Item", upd);
  const make = [...want.values()].map(([c, i]) => attackItemData(actor, c, i));
  if (make.length) await actor.createEmbeddedDocuments("Item", make);
  return { created: make.length, deleted: del.length, renamed: upd.length };
}
