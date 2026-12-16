/**
 * Merchant (Natural Fantasy Atlas) — boot: the API, the Trade Points moments and the Napping status hooks.
 * Approved plan: class-design/nfa-classes (decisions me-tp … me-nap, all on the recommended pick).
 *   Winds of Trade      start 2 TP on first learn; SL + 1 after a rest where commerce is possible (inn = yes, camp = the
 *                       GM is asked, one tap); spend 2 on the Merchant page (Find an item / Know someone, GM approves).
 *   I've Heard of It!   after an examine roll (Study; event checks ticked "examine") a Merchant is asked: + SL × 2 for 1 TP.
 *   Private Stock       when a PC is about to spend SL + 2 IP or fewer, the Merchant is asked (8 s): pay 1 TP instead.
 *   Expiration Date     the Merchant's created healing potion / Gourmet dish: Heal or Expired (poison, half level + SL × 10,
 *                       halved on 2+ targets, type locked). In conflicts.
 *   Real Treasure       GM button on the Merchant page, once per session (reset by Start Session).
 *   For a Better Future TP may pay Fabula Points (never Alter Story); a 2+ TP gain asks "Donate instead?" (+1 TP and a
 *                       settlement's prosperity + SL Winds + SL Real Treasure). Prosperity 10: shop / inn costs halved in that
 *                       area; 15: inn rest free. d8 travel and Villain UP ×2 are GM reminders on the page.
 *   Power Nap           a Battle Director action (rows on the item); the Napping status ends at the next turn start (AE
 *                       lifetime), on any HP loss (hook below) or when hit by an action (reaction row on the item).
 * API: FUCompanion.api.merchant
 */
import * as R from "./merchant-rules.js";
import * as Store from "./merchant-store.js";
import { onSkillChange } from "../levelup-system/levelup-hooks.js";
import { installGauge } from "./merchant-gauge.js";
import { openClassPage } from "./merchant-classpage.js";

const MOD = R.MODULE_ID;
const TAG = "[FU Merchant]";
const NAP = "Napping";
const isPrimaryGM = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── who answers an ask ─────────────────────────────────────────────────────
/** The active player who decides for this actor (Spectator rule), else null. */
function deciderOf(actor) {
  const S = globalThis.FUCompanion?.api?.Spectator;
  try { const id = S?.deciderUserIdForActor?.(actor); if (id) return id; } catch { /* fall through */ }
  const u = (game.users?.contents ?? []).filter((x) => !x.isGM && x.active && actor?.testUserPermission?.(x, "OWNER")).sort((a, b) => a.id.localeCompare(b.id))[0];
  return u?.id ?? null;
}
const gmUserId = () => game.users?.activeGM?.id ?? (game.users?.contents ?? []).find((u) => u.isGM && u.active)?.id ?? null;
const noHuman = () => globalThis.__FU_HARNESS_HEADLESS__ === true || !!globalThis.FUCompanion?.api?.experimental?.sim?.mode?.active;

/**
 * Ask one user a button question. choices [{ id, label }] → the picked id, or `fallback` on timeout / no answer.
 * Tests answer through globalThis.__FU_MERCHANT_TEST__.answer(kind, info) → id (null = no answer).
 */
export async function ask({ kind, userId, title, body = "", choices, timeoutMs = 120000, fallback = null, info = {} }) {
  const T = globalThis.__FU_MERCHANT_TEST__;
  if (typeof T?.answer === "function") { const v = await T.answer(kind, { ...info, title, choices }); (T.log ??= []).push({ kind, title, v }); return v ?? fallback; }
  if (noHuman()) return fallback;
  const RC = game.modules?.get(MOD)?.api?.RemoteChoice;
  if (!RC?.requestChoice) return fallback;
  const target = userId ?? game.user.id;
  const timer = new Promise((r) => setTimeout(() => r(null), timeoutMs + 250));
  const res = await Promise.race([
    RC.requestChoice({ userId: target, title, bodyHtml: body, choices: choices.map((c) => ({ id: c.id, label: c.label, value: c.id })), cancelLabel: "Skip", timeoutMs, dock: true }).catch(() => null),   // in battle: the plate / desk drawer, not a centred dialog (user 12-17)
    timer,
  ]);
  return res?.id ?? fallback;
}
/** Ask whoever plays this actor (the GM when no player is on). */
const askOwner = (actor, o) => ask({ ...o, userId: deciderOf(actor) ?? (game.user?.isGM ? game.user.id : gmUserId()) });

// ── party ──────────────────────────────────────────────────────────────────
async function partyActors() {
  try { const a = await globalThis.CampSystem?.RestAPI?.getPartyActors?.(); if (Array.isArray(a) && a.length) return a; } catch { /* fallback */ }
  return game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner);
}
/** A battle clone ("Zarg [SIM]", an unlinked token copy) → its world actor; the TP live there. */
function worldActorOf(actor) {
  if (!actor) return null;
  if (actor.isToken && actor.token?.actorLink === false) {
    const base = game.actors.get(actor.token?.actorId ?? actor.id);
    if (base) return base;
  }
  const simBase = /\s\[SIM\]$/.test(actor.name ?? "") ? game.actors.find((a) => a.name === actor.name.replace(/\s\[SIM\]$/, "") && a.type === "character") : null;
  return simBase ?? (actor.isToken ? game.actors.get(actor.id) ?? actor : actor);
}
async function merchants() {
  return (await partyActors()).filter((a) => Store.isMerchant(a));
}
const tokenUuidOf = (actor) => actor?.token?.uuid ?? actor?.getActiveTokens?.()?.[0]?.document?.uuid ?? null;
function battleTokenOf(actor) {
  const live = canvas?.scene?.tokens?.contents ?? [];
  return live.find((t) => t.actorId === actor?.id || t.actor?.name === `${actor?.name} [SIM]`)?.uuid ?? tokenUuidOf(actor);
}
const isNapping = (actor) => !!actor?.effects?.find?.((e) => e.name === NAP && !e.disabled);

function playAnim(take, o, { wait = false } = {}) {
  const p = Promise.resolve(globalThis.FUCompanion?.api?.nfaAnim?.play?.(take, o)).catch(() => null);
  return wait ? Promise.race([p, new Promise((r) => setTimeout(r, 6000))]) : null;
}

// ── gains (Winds of Trade, Real Treasure) with For a Better Future's donate ask ──
function areaNameOf(scene) {
  const s = scene ?? game.scenes?.active ?? canvas?.scene ?? null;
  return String(s?.flags?.[MOD]?.oniFabula?.general?.areaName ?? s?.navName ?? s?.name ?? "").trim();
}
/** Gain n TP from a skill. n ≥ 2 and For a Better Future: "Donate instead?" (gain 1, a settlement prospers). */
export async function gainTp(actor, n, why) {
  const sk = Store.skillsOf(actor);
  if (n >= 2 && sk.future) {
    const here = areaNameOf();
    const st = Store.stateOf(actor);
    const known = Object.values(st.towns).map((t) => t.name).filter((x) => R.townKey(x) !== R.townKey(here)).slice(0, 3);
    const towns = [here, ...known].filter(Boolean);
    const amount = sk.winds + sk.treasure;
    const pick = await askOwner(actor, { kind: "donate", title: "For a Better Future", timeoutMs: 60000, fallback: "keep",
      body: `<p>${esc(actor.name)} gains <b>${n}</b> Trade Points. Donate instead? Gain <b>1</b>, and a settlement's prosperity rises by <b>${amount}</b>.</p>`,
      choices: [{ id: "keep", label: `Keep ${n} TP` }, ...towns.map((t, i) => ({ id: `t${i}`, label: `Donate: ${t}` }))], info: { n, towns } });
    const i = /^t(\d+)$/.exec(String(pick ?? ""))?.[1];
    if (i != null && towns[Number(i)]) return Store.op(actor, "donate", { town: towns[Number(i)], why });
  }
  return Store.op(actor, "gain", { n, why });
}

async function startIfNew(actor) {
  if (!actor || !Store.isMerchant(actor) || Store.stateOf(actor).started) return;
  const res = await Store.op(actor, "start");
  if (res?.ok && !res.skipped) console.log(TAG, `${actor.name}: starts with ${res.got} Trade Points`);
}

// ── Private Stock ──────────────────────────────────────────────────────────
/** A PC is about to spend `ip` IP. True = a Merchant paid 1 TP instead (skip the IP). Runs where the spend runs. */
export async function privateStock(spender, ip) {
  const n = Number(ip) || 0;
  if (!(n > 0) || !spender) return false;
  const who = worldActorOf(spender);
  if (who?.type !== "character") return false;
  for (const m of await merchants()) {
    const sl = Store.skillsOf(m).stock;
    if (!R.stockCovers(sl, n) || Store.tpOf(m) < 1) continue;
    const self = m.id === who.id;
    const pick = await askOwner(m, { kind: "stock", title: "Private Stock", timeoutMs: 8000, fallback: "no", info: { spender: who.name, ip: n },
      body: `<p>${self ? "You are" : `${esc(who.name)} is`} about to spend <b>${n}</b> IP. Pay with <b>1</b> Trade Point instead?</p>`,
      choices: [{ id: "yes", label: "Pay 1 TP" }, { id: "no", label: `Spend ${n} IP` }] });
    if (pick !== "yes") continue;
    const res = await Store.op(m, "spend", { n: 1, why: "Private Stock" });
    if (!res?.ok) continue;
    playAnim("me_stock", { sourceTokenUuid: battleTokenOf(m), targetTokenUuids: [battleTokenOf(who)].filter(Boolean) }, { wait: true });
    console.log(TAG, `Private Stock: ${m.name} pays 1 TP for ${who.name}'s ${n} IP`);
    return true;
  }
  return false;
}

// ── I've Heard of It! ──────────────────────────────────────────────────────
/** After an examine roll by `examiner`: a Merchant may add SL × 2 for 1 TP. → { bonus, source } | null */
export async function heardOfIt({ examiner, total, label = "" }) {
  const who = worldActorOf(examiner);
  for (const m of await merchants()) {
    const sl = Store.skillsOf(m).heard;
    if (!sl || Store.tpOf(m) < 1 || isNapping(m)) continue;
    const bonus = R.heardBonus(sl);
    const pick = await askOwner(m, { kind: "heard", title: "I've Heard of It!", timeoutMs: 30000, fallback: "no", info: { examiner: who?.name, total, bonus },
      body: `<p>${esc(who?.name ?? "Someone")} rolled <b>${total}</b>${label ? ` on ${esc(label)}` : ""}. Spend <b>1</b> Trade Point for <b>+${bonus}</b>?</p>`,
      choices: [{ id: "yes", label: `+${bonus} for 1 TP` }, { id: "no", label: "No" }] });
    if (pick !== "yes") continue;
    const res = await Store.op(m, "spend", { n: 1, why: "I've Heard of It!" });
    if (res?.ok) return { bonus, source: `I've Heard of It! (${m.name})` };
  }
  return null;
}
/** The check requester's confirms (event checks ticked "examine"): add the bonus before the reveal. */
export async function heardOfItOnConfirms(cps, { label } = {}) {
  for (const cp of cps ?? []) {
    if (!cp || cp.isFumble) continue;
    const actor = await fromUuid(cp.actorUuid).catch(() => null);
    const r = await heardOfIt({ examiner: actor, total: cp.total, label });
    if (!r) continue;
    cp.total += r.bonus;
    cp.modifierParts = [...(cp.modifierParts ?? []), { label: r.source, value: r.bonus }];
    if (Number.isFinite(Number(cp.dl))) cp.pass = cp.isCrit || cp.total >= Number(cp.dl);
  }
}

// ── Expiration Date ────────────────────────────────────────────────────────
const expAsked = new WeakMap();   // the action's payload → { amount } (one answer per use, every heal row of it)
const tagsOf = (it) => String(it?.system?.props?.skill_tags ?? "").toLowerCase().split(/[,;|]/).map((s) => s.trim());
/**
 * In a heal row's apply (skill-effects grantApply). The Merchant's own created potion, or a dish they cooked:
 * ask Heal / Expired once. → { amount } (the poison damage per target) | null (heal as usual).
 */
export async function expiredFor(ctx, tokens) {
  const user = ctx?.reactorActor;
  const m = worldActorOf(user);
  if (!m) return null;
  const sl = Store.skillsOf(m).expire;
  const inConflict = !!ctx?.director || !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() || globalThis.__FU_MERCHANT_TEST__?.inBattle === true;
  if (!sl || !inConflict) return null;
  const ar = ctx.actionResult ?? null;
  let dish = false;
  if (Store.idKey(ctx.skill?.name) === "cooking" && ctx.runtimeEffectTable) {
    if (Object.values(ctx.runtimeEffectTable).some((r) => r?.effect_kind === "deal_damage")) return null;   // a dish that deals damage
    dish = true;
  } else {
    if (ar?.kind !== "Item" || ar?.itemSelection?.mode !== "create") return null;   // "a potion you created"
    const src = ar.sourceItemUuid ? await fromUuid(ar.sourceItemUuid).catch(() => null) : null;
    if (!tagsOf(ctx.skill).includes("potion") && !tagsOf(src).includes("potion")) return null;
  }
  const uuids = (tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean).sort();
  const key = ctx.payload && typeof ctx.payload === "object" ? ctx.payload : null;
  const prev = key ? expAsked.get(key) : null;
  if (prev) return prev.amount ? { amount: prev.amount } : null;
  const amount = R.expiredDamage(Store.levelOf(m), sl, uuids.length);
  const pick = await askOwner(m, { kind: "expire", title: "Expiration Date", timeoutMs: 30000, fallback: "heal", info: { amount, targets: uuids.length, dish },
    body: `<p>${dish ? "Your dish" : "Your potion"} would restore HP. Turn it into <b>${amount}</b> poison damage${uuids.length > 1 ? " to each" : ""}?</p>`,
    choices: [{ id: "heal", label: "Heal" }, { id: "expired", label: `Expired: ${amount} poison` }] });
  const yes = pick === "expired";
  if (key) expAsked.set(key, { amount: yes ? amount : 0 });
  if (!yes) return null;
  await playAnim("me_expire", { sourceTokenUuid: ctx.reactorToken?.uuid ?? battleTokenOf(m), targetTokenUuids: uuids, variant: { n: Math.min(1, uuids.length - 1), dish: dish ? 1 : 0 } }, { wait: true });
  return { amount };
}

// ── For a Better Future: Trade Points pay Fabula Points ────────────────────
export function canPayFabula(actor, n = 1) {
  const m = worldActorOf(actor);
  return !!m && Store.isMerchant(m) && Store.skillsOf(m).future > 0 && Store.tpOf(m) >= n;
}
/** About to spend n Fabula Points (never Alter Story). True = paid with TP (skip the FP). */
export async function fabulaPay(actor, n = 1, { what = "" } = {}) {
  if (!canPayFabula(actor, n)) return false;
  const m = worldActorOf(actor);
  const fp = Number(actor?.system?.props?.fabula_point ?? m.system?.props?.fabula_point ?? 0) || 0;
  let pick = "trade";
  if (fp >= n) {
    pick = await askOwner(m, { kind: "fabula", title: "For a Better Future", timeoutMs: 30000, fallback: "fabula", info: { n, what },
      body: `<p>Pay ${n} Fabula Point${n > 1 ? "s" : ""}${what ? ` for ${esc(what)}` : ""} with:</p>`,
      choices: [{ id: "fabula", label: `Fabula (${fp})` }, { id: "trade", label: `Trade (${Store.tpOf(m)} TP)` }] });
  }
  if (pick !== "trade") return false;
  const res = await Store.op(m, "spend", { n, why: `For a Better Future${what ? `: ${what}` : ""}` });
  return !!res?.ok;
}

// ── Prosperity effects (For a Better Future) ───────────────────────────────
/** The best prosperity any party Merchant has raised in this scene's area (sync: reads cached party). */
export function prosperityHere(scene) {
  const key = R.townKey(areaNameOf(scene));
  if (!key) return 0;
  let best = 0;
  for (const a of game.actors?.contents ?? []) {
    if (a.type !== "character" || !a.hasPlayerOwner) continue;
    const t = a.flags?.[MOD]?.[R.FLAG]?.towns?.[key];
    if (t && Store.skillsOf(a).future) best = Math.max(best, Number(t.prosperity) || 0);
  }
  return best;
}
/** Multiplier on a zenit cost in this scene's area: 0.5 at prosperity 10+. */
export const zenitFactor = (scene) => (R.perks(prosperityHere(scene)).half ? 0.5 : 1);
/** The inn's price per member here: free at 15+, half at 10+. */
export function innPrice(base, scene) {
  const p = R.perks(prosperityHere(scene));
  return p.freeRest ? 0 : p.half ? Math.ceil(base / 2) : base;
}

// ── GM approval (Winds of Trade spends) ────────────────────────────────────
async function gmApproves(kind, title, body, info) {
  const pick = await ask({ kind, userId: game.user?.isGM ? game.user.id : gmUserId(), title, body, timeoutMs: 300000, fallback: "no", info,
    choices: [{ id: "yes", label: "Approve" }, { id: "no", label: "Not now" }] });
  return pick === "yes";
}
/** The items Find an item may create: material or rare, worth level × 30 z or less (and more than 0). */
export function findableItems(actor) {
  const budget = R.findBudget(Store.levelOf(actor));
  return game.items.filter((i) => {
    const p = i.system?.props ?? {};
    const type = String(p.item_type ?? "").toLowerCase();
    if (!type || ["key", "recipe"].includes(type)) return false;
    if (type !== "material" && String(p.item_rarity ?? "").toLowerCase() !== "rare") return false;
    const cost = Number(p.item_cost) || 0;
    return cost > 0 && cost <= budget;
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export async function findItem(actor, itemId) {
  const item = game.items.get(itemId);
  if (!item || !findableItems(actor).some((i) => i.id === itemId)) return { ok: false, reason: "not-findable" };
  if (Store.tpOf(actor) < 2) return { ok: false, reason: "short" };
  const ok = await gmApproves("find", "Winds of Trade: Find an item", `<p><b>${esc(actor.name)}</b> wants to find <b>${esc(item.name)}</b> (${Number(item.system?.props?.item_cost) || 0} z) for 2 Trade Points.</p>`, { item: item.name });
  if (!ok) return { ok: false, reason: "denied" };
  const res = await Store.op(actor, "spend", { n: 2, why: `Found ${item.name}` });
  if (!res?.ok) return { ok: false, reason: res?.reason ?? "short" };
  const tc = globalThis["oni.ItemTransferCore"];
  if (tc?.transfer) await tc.transfer({ mode: "gmToActor", itemUuid: item.uuid, quantity: 1, receiverActorUuid: actor.uuid, requestedByUserId: game.user.id, showTransferCard: true });
  else { const d = item.toObject(); delete d._id; await actor.createEmbeddedDocuments("Item", [d]); }
  return { ok: true, item: item.name };
}
export async function knowSomeone(actor, note) {
  const text = String(note ?? "").trim().slice(0, 600);
  if (!text) return { ok: false, reason: "empty" };
  if (Store.tpOf(actor) < 2) return { ok: false, reason: "short" };
  const ok = await gmApproves("know", "Winds of Trade: Know someone", `<p><b>${esc(actor.name)}</b> knows someone nearby:</p><blockquote>${esc(text)}</blockquote><p>Approve for 2 Trade Points, then say what they want in exchange.</p>`, { note: text });
  if (!ok) return { ok: false, reason: "denied" };
  const res = await Store.op(actor, "spend", { n: 2, why: "Knows someone" });
  if (!res?.ok) return { ok: false, reason: res?.reason ?? "short" };
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><b>Winds of Trade</b>: ${esc(actor.name)} knows someone nearby.</p><blockquote>${esc(text)}</blockquote>` }).catch(() => null);
  return { ok: true };
}
/** Real Treasure (GM page button). */
export async function realTreasure(actor) {
  const sk = Store.skillsOf(actor);
  if (!sk.treasure || !sk.winds) return { ok: false, reason: "no-skill" };
  if (Store.stateOf(actor).treasureUsed) return { ok: false, reason: "already" };
  const n = sk.treasure + 1;
  let donateTo = null;
  if (n >= 2 && sk.future) {
    const here = areaNameOf();
    const pick = await askOwner(actor, { kind: "donate", title: "For a Better Future", timeoutMs: 60000, fallback: "keep",
      body: `<p>Real Treasure: ${esc(actor.name)} gains <b>${n}</b> Trade Points. Donate instead? Gain <b>1</b>, and ${esc(here || "this settlement")} prospers by <b>${sk.winds + sk.treasure}</b>.</p>`,
      choices: [{ id: "keep", label: `Keep ${n} TP` }, ...(here ? [{ id: "t0", label: `Donate: ${here}` }] : [])], info: { n, towns: [here] } });
    if (pick === "t0") donateTo = here;
  }
  return Store.op(actor, "treasure", { donateTo });
}

// ── API ────────────────────────────────────────────────────────────────────
function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.merchant = {
    rules: R, op: Store.op, stateOf: Store.stateOf, skillsOf: Store.skillsOf, isMerchant: Store.isMerchant, capFor: Store.capFor, tpOf: Store.tpOf,
    gainTp, privateStock, heardOfIt, heardOfItOnConfirms, expiredFor, canPayFabula, fabulaPay,
    prosperityHere, zenitFactor, innPrice, findableItems, findItem, knowSomeone, realTreasure, openClassPage,
    onRest, onSessionStarted, startIfNew, areaNameOf,
  };
}
Hooks.once("init", () => { registerApi(); installGauge(); });

// ── moments ────────────────────────────────────────────────────────────────
onSkillChange(async ({ actor, key, op, prevLevel }) => {
  if (Store.skillKeyOf(key) === "winds" || String(key ?? "").replace(/[^a-z]/gi, "").toLowerCase() === "windsoftrade") {
    if (op === "spend" && !prevLevel) await startIfNew(actor);
  }
});
Hooks.on("createItem", (item) => {
  if (!isPrimaryGM() || Store.skillKeyOf(item?.name) !== "winds" || String(item.system?.props?.container ?? "").trim()) return;
  startIfNew(item.parent).catch((e) => console.warn(TAG, "start failed", e));
});
// Merchants who learned Winds of Trade before Trade Points existed start with 2.
Hooks.once("ready", () => {
  if (!isPrimaryGM()) return;
  setTimeout(async () => { for (const a of await merchants()) await startIfNew(a).catch(() => {}); }, 4000);
});

/** Did this rest happen in a settlement? The inn's Rest teleports the party into the camp scene. */
function restedInSettlement() {
  return globalThis.CampSystem?.State?.getReturnPoint?.()?.via === "teleport";
}
/** Winds of Trade: SL + 1 after a rest where commerce is possible (inns yes; a camp asks the GM). */
async function onRest(actors, { commerce = null } = {}) {
  const list = (actors ?? []).filter((a) => Store.isMerchant(a));
  if (!list.length) return [];
  let ok = commerce ?? restedInSettlement();
  if (!ok) {
    ok = (await ask({ kind: "restCommerce", userId: game.user.id, title: "Winds of Trade", timeoutMs: 120000, fallback: "no",
      body: `<p>Is trade possible where the party rested? ${list.map((a) => esc(a.name)).join(", ")} would gain Trade Points.</p>`,
      choices: [{ id: "yes", label: "Yes, commerce here" }, { id: "no", label: "No" }] })) === "yes";
  }
  if (!ok) return [];
  const out = [];
  for (const a of list) out.push({ actor: a.name, res: await gainTp(a, Store.skillsOf(a).winds + 1, "rest") });
  return out;
}
Hooks.on("fabula.restPerformed", (actors) => {
  if (!isPrimaryGM()) return;
  onRest(actors).catch((e) => console.warn(TAG, "rest gain failed", e));
});
/** A new session: Real Treasure is ready again. */
async function onSessionStarted(actors) {
  for (const a of (actors?.length ? actors : await partyActors())) if (Store.isMerchant(a)) await Store.op(a, "newSession");
}
Hooks.on("fabula.sessionStarted", (actors) => { if (isPrimaryGM()) onSessionStarted(actors).catch((e) => console.warn(TAG, "session reset failed", e)); });

// Gains show on the owner's screen.
Hooks.on("updateActor", (actor, diff, options) => {
  const g = options?.fuMerchantGain;
  if (!g || !actor?.isOwner || game.user.isGM && actor.hasPlayerOwner && deciderOf(actor)) return;
  const why = { rest: "Winds of Trade", treasure: "Real Treasure", start: "Winds of Trade" }[g.why] ?? "";
  ui.notifications?.info?.(`${actor.name}: +${g.got} Trade Point${g.got === 1 ? "" : "s"}${why ? ` (${why})` : ""}${g.lost ? `, ${g.lost} over the cap` : ""}.`);
});

// ── Napping (Power Nap) ────────────────────────────────────────────────────
// Ends "until after you lose Hit Points": any HP drop on a napping creature removes it (the hit-by-action end is a
// reaction row on Power Nap; the turn-start end is the AE's own lifetime).
Hooks.on("preUpdateActor", (actor, change, options) => {
  const next = foundry.utils.getProperty(change, "system.props.current_hp");
  if (next == null || !isNapping(actor) || globalThis.__FU_MERCHANT_TEST__?.noHpWake) return;
  if (Number(next) < (Number(actor.system?.props?.current_hp) || 0)) options.fuNapWake = true;
});
export async function wake(actor, why = "") {
  const ids = (actor?.effects?.contents ?? []).filter((e) => e.name === NAP).map((e) => e.id);
  if (!ids.length) return false;
  await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  console.log(TAG, `${actor.name} wakes up${why ? ` (${why})` : ""}`);
  return true;
}
Hooks.on("updateActor", (actor, diff, options, userId) => {
  if (!options?.fuNapWake || userId !== game.user.id) return;
  wake(actor, "lost HP").then((w) => { if (w) playAnim("me_nap_wake", { sourceTokenUuid: tokenUuidOf(actor) }); }).catch((e) => console.warn(TAG, "wake failed", e));
});
Hooks.on("createActiveEffect", (eff, options, userId) => {
  if (eff?.name !== NAP || userId !== game.user.id) return;
  const actor = eff.parent;
  if (actor?.documentName !== "Actor") return;
  playAnim("me_nap", { sourceTokenUuid: tokenUuidOf(actor), variant: { wake: 0 } });
});
