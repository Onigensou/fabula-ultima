/**
 * Tailor — Party Menu writes, run by the acting GM (advancement-net relay, the Ace store pattern).
 *   setModel  { modelUuid }            out of battle: the Model link (tailor-battle.setModel) + 20 MP
 *   sew       { donorUuid, recvUuid }  Tailor-Made, once per rest: the donor's first quality moves onto the receiver
 *                                       (same item_type, no quality), the donor is destroyed, the receiver becomes Rare
 *                                       (if it was below) and is worth 80 × Tailor level more
 *   finish    { itemUuid, name, img }  name + icon of the item just made (only that item, only once)
 * The once-per-rest mark is the actor flag tailorSewn (its own key: the link flag `tailor` is rewritten on every pick);
 * tailor-battle.js clears it on fabula.restPerformed.
 */
import * as R from "./tailor-rules.js";
import { registerHandler, request, installNet } from "../advancement/advancement-net.js";

const NS = R.MOD;
const TAG = "[FU Tailor]";
const MSG_REQ = "tailor.op.req";
const MSG_RES = "tailor.op.res";
export const SEW_FLAG = "tailorSewn";
export const MODEL_MP = 20;
const BASIC = ["Taking Measurement", "Shared Attribution", "Our Bond Is Unbreakable", "Looking Fabulous!", "Tailor-Made"];
const GEAR = new Set(["weapon", "armor", "shield"]);

/** Tailor level: the Tailor skill levels this character holds (Heroics excluded). */
export const tailorLevel = (actor) => BASIC.reduce((s, n) => s + R.slOf(actor, n), 0);
export const inBattle = () => !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
export const sewnThisRest = (actor) => !!actor?.flags?.[NS]?.[SEW_FLAG];
const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
const kind = (it) => String(it?.system?.props?.item_type ?? "").trim().toLowerCase();
const rarityRank = (it) => R.RARITY_STYLE[String(it?.system?.props?.item_rarity ?? "").trim().toLowerCase()] ?? 0;

/** Read-only: the quality list of an item ({ slots: [{ id, param, value, label, icon } | null] }) or null. */
export async function qualitiesOf(item) {
  try { return await globalThis.FUCompanion?.api?.orbment?.list?.(item); } catch { return null; }
}
export const hasQuality = (orb) => !!orb?.slots?.some(Boolean);

const OPS = {
  async setModel(actor, { modelUuid }) {
    if (!R.isTailor(actor)) return { error: "not-tailor" };
    if (inBattle()) return { error: "in-battle" };
    const model = await fromUuid(modelUuid).catch(() => null);
    if (!model || model.uuid === actor.uuid || model.type !== "character") return { error: "bad-model" };
    if (R.modelOf(actor)?.uuid === model.uuid) return { result: { same: true } };
    const mp = Number(actor.system?.props?.current_mp) || 0;
    if (mp < MODEL_MP) return { error: "mp" };
    const B = await import("./tailor-battle.js");
    const r = await B.setModel(actor, model);
    if (!r?.ok) return { error: r?.reason ?? "failed" };
    await actor.update({ "system.props.current_mp": mp - MODEL_MP });
    return { result: { model: model.name, old: r.old ?? null } };
  },

  async sew(actor, { donorUuid, recvUuid }) {
    if (!R.slOf(actor, R.SKILLS.made)) return { error: "no-skill" };
    if (sewnThisRest(actor)) return { error: "used" };
    const donor = await fromUuid(donorUuid).catch(() => null), recv = await fromUuid(recvUuid).catch(() => null);
    if (!donor || !recv || donor.parent?.uuid !== actor.uuid || recv.parent?.uuid !== actor.uuid || donor.id === recv.id) return { error: "bad-items" };
    if (!GEAR.has(kind(donor)) || kind(donor) !== kind(recv)) return { error: "type" };
    const O = globalThis.FUCompanion?.api?.orbment;
    if (!O?.install) return { error: "no-orbment" };
    const dOrb = await O.list(donor), rOrb = await O.list(recv);
    const slot = dOrb?.slots?.find(Boolean);
    if (!slot) return { error: "donor-empty" };
    if (hasQuality(rOrb)) return { error: "recv-has" };
    const lv = tailorLevel(actor), bonus = 80 * lv;
    const p = recv.system?.props ?? {};
    const upd = { [`flags.${NS}.tailorMade`]: { by: actor.name, byUuid: actor.uuid, level: lv, quality: slot.label, at: Date.now() } };
    if (rarityRank(recv) < 2) upd["system.props.item_rarity"] = "Rare";
    upd["system.props.item_cost"] = String(num(p.item_cost) + bonus);
    await recv.update(upd);
    try { await O.install(recv, 0, slot.id, { param: slot.param ?? null, value: slot.value ?? null, source: "craft", deductZenit: false, quiet: true }); }
    catch (e) { console.warn(TAG, "sew install", e); await recv.update({ [`flags.${NS}.-=tailorMade`]: null, "system.props.item_cost": String(num(p.item_cost)), ...(p.item_rarity !== undefined ? { "system.props.item_rarity": p.item_rarity } : {}) }); return { error: "install", detail: e.message }; }
    const donorName = donor.name;
    await donor.delete();
    await actor.update({ [`flags.${NS}.${SEW_FLAG}`]: { at: Date.now(), itemUuid: recv.uuid, donor: donorName } });
    return { result: { itemUuid: recv.uuid, item: recv.name, donor: donorName, quality: slot.label, bonus, level: lv } };
  },

  async finish(actor, { itemUuid, name, img }) {
    const it = await fromUuid(itemUuid).catch(() => null);
    const mark = actor.flags?.[NS]?.[SEW_FLAG];
    if (!it || it.parent?.uuid !== actor.uuid || mark?.itemUuid !== itemUuid || mark?.named) return { error: "bad-item" };
    const upd = {};
    const n = String(name ?? "").trim().slice(0, 28);
    if (n) { upd.name = n; if (it.system?.props?.name !== undefined) upd["system.props.name"] = n; }
    if (img && typeof img === "string") upd.img = img;
    if (Object.keys(upd).length) await it.update(upd);
    await actor.update({ [`flags.${NS}.${SEW_FLAG}.named`]: true });
    return { result: { item: it.name } };
  },
};

const chains = new Map();
async function handle(payload) {
  const { op, actorUuid, args = {}, requesterUserId } = payload ?? {};
  const fn = OPS[op];
  if (!fn) return { ok: false, reason: "unknown-op" };
  const actor = await fromUuid(actorUuid).catch(() => null);
  if (!actor) return { ok: false, reason: "no-actor" };
  const user = requesterUserId ? game.users.get(requesterUserId) : game.user;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) return { ok: false, reason: "not-owner" };
  const run = async () => {
    const out = await fn(actor, args, { user });
    if (out?.error) return { ok: false, reason: out.error, detail: out.detail ?? null };
    return { ok: true, ...(out?.result ?? {}) };
  };
  const prev = chains.get(actor.id) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(actor.id, next.catch(() => {}));
  try { return await next; } catch (e) { console.error(TAG, op, e); return { ok: false, reason: "error" }; }
}

/** Run an op as the acting GM (directly on the GM, over the socket for a player). */
export function op(actor, name, args = {}) {
  const actorUuid = typeof actor === "string" ? actor : actor?.uuid;
  return request(MSG_REQ, { op: name, actorUuid, args }, { timeoutMs: 20000 });
}

registerHandler(MSG_REQ, MSG_RES, handle);
Hooks.once("ready", () => installNet());
