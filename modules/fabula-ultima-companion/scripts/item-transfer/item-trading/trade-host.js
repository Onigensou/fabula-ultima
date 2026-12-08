// Trade host: the ONE acting GM keeps every trade session in memory and is the
// only writer. Players and other GMs ask through advancement-net (one socket, a
// sender id Foundry stamps, so nobody can speak for someone else). Every rule
// is in trade-rules.js; this file reads the live documents for it, pushes each
// session to its two traders, and moves the goods through ItemTransferCore.
//
// Replaces the scene-flag store of the 2025 trade window (sessions lived in
// flags.world.oniTradeSessions on whatever scene was open, were never deleted,
// and were copied along with every duplicated scene).

import { registerHandler, installNet, isActingGM, NET_CHANNEL } from "../../advancement/advancement-net.js";
import { getPartyRoster, conflictLive } from "../../party-menu/party-menu-core.js";
import { isInventoryItem, isWorn, itemType, quantityOf } from "../../party-menu/party-menu-inventory.js";
import { ZENIT_ICON } from "../../party-menu/party-menu-ui.js";
import { newSession, reduce, bothReady, settleCheck, publicView, sideOf, other, SIDES, REQUEST_MS, REASONS } from "./trade-rules.js";

const TAG = "[Trade]";
const log = (...a) => console.log(TAG, ...a);
const warn = (...a) => console.warn(TAG, ...a);
export const STATE_MSG = "fuTrade.state";

/** id → session (the full record, host only). */
const sessions = new Map();
const timers = new Map();
let watch = null;

const zenitOf = (actor) => Math.max(0, Math.floor(Number(actor?.system?.props?.zenit) || 0));
const userOf = (id) => game.users?.get(id) ?? null;
/**
 * Yours to trade: you are named as its owner, or it is your assigned character.
 * "Everyone owns it" (a shared guest such as Zarg, default OWNER) does not count:
 * every player would otherwise trade away a shared character's bag.
 */
const owns = (actor, user) => !!actor && !!user && (actor.ownership?.[user.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER || user.character?.id === actor.id);

/** The party characters `user` may trade as: active + reserve members they own (a GM: any of them). */
export async function tradableActorsFor(user, roster = null) {
  roster ??= await getPartyRoster();
  const members = [...(roster.active ?? []), ...(roster.reserve ?? [])];
  return user?.isGM ? members : members.filter((a) => owns(a, user));
}

function busy(userId) {
  for (const s of sessions.values()) if ((s.state === "asking" || s.state === "open" || s.state === "settling") && sideOf(s, userId)) return true;
  return false;
}

/** A side record for `user` trading as `actorId` (null = the GM's system side), or a refusal. */
async function sideFor(user, actorId, roster) {
  if (!user?.active) return { error: "offline" };
  if (!actorId) {
    if (!user.isGM) return { error: "no-character" };
    return { side: { userId: user.id, actorId: null, name: "GM", player: user.name, img: null, system: true } };
  }
  const list = await tradableActorsFor(user, roster);
  const actor = list.find((a) => a.id === actorId);
  if (!actor) return { error: "not-your-character" };
  return { side: { userId: user.id, actorId: actor.id, name: actor.name, player: user.name, img: actor.img, system: false } };
}

function push(s, extra = {}) {
  const view = { ...publicView(s), ...extra };
  const to = [s.sides.a.userId, s.sides.b.userId];
  try { game.socket.emit(NET_CHANNEL, { type: STATE_MSG, payload: { to, view } }); } catch (e) { warn("push failed", e); }
  if (to.includes(game.user.id)) Hooks.callAll("fuTradeState", view);
}

function end(s, state, reason, extra = {}) {
  s.state = state; s.reason = reason;
  clearTimeout(timers.get(s.id)); timers.delete(s.id);
  push(s, extra);
  setTimeout(() => sessions.delete(s.id), 5000);
  log(`${s.id} ${state} (${reason})`);
}

function ensureWatch() {
  if (watch) return;
  // A battle starting, or a trader leaving, ends the trade: nothing changes hands.
  watch = setInterval(() => {
    const live = [...sessions.values()].filter((s) => s.state === "asking" || s.state === "open");
    if (!live.length) { clearInterval(watch); watch = null; return; }
    const fight = conflictLive();
    for (const s of live) {
      if (fight) { end(s, "cancelled", "battle"); continue; }
      const gone = SIDES.find((k) => !userOf(s.sides[k].userId)?.active);
      if (gone) end(s, "cancelled", `left-${gone}`);
    }
  }, 1500);
}

// ── start: A asks B ──────────────────────────────────────────────────────────
async function hStart(p) {
  const uid = p?.requesterUserId ?? game.user.id;
  const me = userOf(uid), them = userOf(p?.targetUserId);
  if (!me || !them || me.id === them.id) return { ok: false, reason: "no-target" };
  if (them.isGM && !me.isGM) return { ok: false, reason: "no-target" };      // the GM side is a GM tool, hidden from players
  if (!them.active) return { ok: false, reason: "target-offline" };
  if (conflictLive()) return { ok: false, reason: "in-combat" };
  if (busy(me.id)) return { ok: false, reason: "you-busy" };
  if (busy(them.id)) return { ok: false, reason: "target-busy" };
  const roster = await getPartyRoster();
  const a = await sideFor(me, p?.asActorId ?? null, roster);
  if (a.error) return { ok: false, reason: a.error };
  if (!them.isGM && !(await tradableActorsFor(them, roster)).length) return { ok: false, reason: "target-no-character" };
  const s = newSession({ id: foundry.utils.randomID(), a: a.side, b: { userId: them.id, actorId: null, name: "", player: them.name, img: null, system: false }, now: Date.now() });
  sessions.set(s.id, s);
  timers.set(s.id, setTimeout(() => { if (s.state === "asking") end(s, "cancelled", "no-answer"); }, REQUEST_MS));
  ensureWatch();
  push(s);
  log(`${s.id} ${me.name} (${a.side.name}) asks ${them.name}`);
  return { ok: true, id: s.id };
}

// ── answer: B accepts (as one of their characters) or declines ───────────────
async function hAnswer(p) {
  const uid = p?.requesterUserId ?? game.user.id;
  const s = sessions.get(p?.id);
  if (!s || s.state !== "asking") return { ok: false, reason: "closed" };
  if (s.sides.b.userId !== uid) return { ok: false, reason: "not-yours" };
  if (!p.accept) { end(s, "cancelled", "declined"); return { ok: true }; }
  if (conflictLive()) { end(s, "cancelled", "battle"); return { ok: false, reason: "in-combat" }; }
  const b = await sideFor(userOf(uid), p?.asActorId ?? null, await getPartyRoster());
  if (b.error) return { ok: false, reason: b.error };
  if (b.side.system && s.sides.a.system) return { ok: false, reason: "no-target" };
  s.sides.b = b.side; s.state = "open";
  clearTimeout(timers.get(s.id)); timers.delete(s.id);
  push(s);
  return { ok: true };
}

// ── what the host reads for a side's item ───────────────────────────────────
function liveItem(s, side, itemId, roster) {
  const sd = s.sides[side];
  if (sd.system) {
    const it = game.items?.get(itemId);
    return it ? { it, info: { exists: true, held: Infinity } } : { it: null, info: { exists: false } };
  }
  const actor = game.actors?.get(sd.actorId);
  const it = actor?.items?.get(itemId) ?? null;
  if (!it) return { it: null, info: { inBag: false } };
  return { it, info: { inBag: true, inventory: isInventoryItem(it), worn: isWorn(it, roster), type: itemType(it), held: quantityOf(it) } };
}

// ── op: add / remove / zenit / ready / cancel ───────────────────────────────
async function hOp(p) {
  const uid = p?.requesterUserId ?? game.user.id;
  const s = sessions.get(p?.id);
  if (!s) return { ok: false, reason: "closed" };
  const side = sideOf(s, uid);
  if (!side) return { ok: false, reason: "not-yours" };
  if (p.op === "cancel") { end(s, "cancelled", `cancelled-by-${side}`); return { ok: true }; }
  if (conflictLive()) { end(s, "cancelled", "battle"); return { ok: false, reason: "in-combat" }; }
  const args = { ...p };
  if (p.op === "add") {
    const roster = await getPartyRoster();
    const { it, info } = liveItem(s, side, p.itemId, roster);
    Object.assign(args, { info, name: it?.name, img: it?.img, uuid: it?.uuid });
  }
  if (p.op === "zenit") args.wallet = s.sides[side].system ? Infinity : zenitOf(game.actors?.get(s.sides[side].actorId));
  const r = reduce(s, side, p.op, args, Date.now());
  if (r.error) return { ok: false, reason: r.error, message: REASONS[r.error] ?? r.error };
  sessions.set(s.id, r.session);
  push(r.session, p.op === "ready" ? {} : { changedBy: side });
  if (p.op === "ready" && bothReady(r.session)) settle(r.session);
  return { ok: true, rev: r.session.rev };
}

// ── settle: check everything again, then move it all ─────────────────────────
async function settle(s) {
  const roster = await getPartyRoster();
  const live = {};
  for (const side of SIDES) {
    const sd = s.sides[side];
    live[side] = { items: {}, wallet: sd.system ? Infinity : zenitOf(game.actors?.get(sd.actorId)) };
    for (const o of s.offers[side]) live[side].items[o.itemId] = liveItem(s, side, o.itemId, roster).info;
  }
  const check = settleCheck(s, live);
  if (!check.ok) {
    s.ready = { a: false, b: false };
    const lines = check.problems.map((pr) => `${pr.name ? `${s.sides[pr.side].name}'s ${pr.name}: ` : `${s.sides[pr.side].name}: `}${REASONS[pr.reason] ?? pr.reason}`);
    push(s, { problem: lines });
    log(`${s.id} settle refused`, lines);
    return;
  }
  s.state = "settling"; push(s);
  const ITC = window["oni.ItemTransferCore"];
  const moved = { a: [], b: [] }, failed = [];
  for (const side of SIDES) {
    const from = s.sides[side], to = s.sides[other(side)];
    for (const o of s.offers[side]) {
      const { it } = liveItem(s, side, o.itemId, roster);
      const mode = from.system ? "gmToActor" : to.system ? "actorToGm" : "actorToActor";
      try {
        const res = await ITC.transfer({ mode, itemUuid: it.uuid, quantity: o.qty, senderActorUuid: from.system ? null : `Actor.${from.actorId}`,
          receiverActorUuid: to.system ? null : `Actor.${to.actorId}`, requestedByUserId: from.userId });
        if (res && res.ok === false) failed.push(`${o.name} (${res.reason ?? "refused"})`);
        else moved[other(side)].push({ name: o.name, qty: o.qty, img: o.img ?? null, bag: !!res?.overflow?.quantity });
      } catch (e) { warn("transfer failed", o, e); failed.push(o.name); }
    }
    const z = s.zenit[side];
    if (z > 0) {
      try {
        let res;
        if (!from.system && !to.system) res = await ITC.transferZenit({ senderActorUuid: `Actor.${from.actorId}`, receiverActorUuid: `Actor.${to.actorId}`, amount: z, requestedByUserId: from.userId });
        else if (from.system) res = await ITC.adjustZenit({ actorUuid: `Actor.${to.actorId}`, delta: z, requestedByUserId: from.userId });
        else res = await ITC.adjustZenit({ actorUuid: `Actor.${from.actorId}`, delta: -z, requestedByUserId: from.userId });
        if (res && res.ok === false) failed.push(`${z} z (${res.reason ?? "refused"})`);
        else moved[other(side)].push({ zenit: z });
      } catch (e) { warn("zenit failed", z, e); failed.push(`${z} z`); }
    }
  }
  await receipt(s, moved, failed);
  end(s, "done", failed.length ? "partial" : "ok", { moved, failed });
  if (failed.length) ui.notifications?.warn?.(`Trade ${s.sides.a.name} ⇄ ${s.sides.b.name}: some parts did not move (${failed.join(", ")}). Check both bags.`);
}

async function receipt(s, moved, failed) {
  const esc = foundry.utils.escapeHTML ?? ((v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
  // the Trade complete box's icon list (trade-ui-css.js receiptCss)
  const line = (m) => m.zenit
    ? `<li><img src="${ZENIT_ICON}" alt=""><span>Zenit</span><b>${m.zenit.toLocaleString("en-US")} z</b></li>`
    : `<li><img src="${esc(m.img || "icons/svg/item-bag.svg")}" alt=""><span>${esc(m.name)}${m.bag ? " <em>(extra to the Party Bag)</em>" : ""}</span><b>×${m.qty}</b></li>`;
  const block = (side) => `<div class="fu-trade-rc-side"><b>${esc(s.sides[side].name)} received</b><ul class="tr-rlist">${moved[side].map(line).join("") || "<li><span>Nothing</span></li>"}</ul></div>`;
  const content = `<div class="fu-trade-receipt"><div class="fu-trade-rc-head"><i class="fas fa-right-left"></i>Trade complete · ${esc(s.sides.a.name)} ⇄ ${esc(s.sides.b.name)}</div>${block("a")}${block("b")}${failed.length ? `<div class="fu-trade-rc-fail">Did not move: ${failed.map(esc).join(", ")}</div>` : ""}</div>`;
  try {
    await ChatMessage.create({ content, whisper: [...new Set([s.sides.a.userId, s.sides.b.userId])], speaker: { alias: "Trade" }, flags: { "fabula-ultima-companion": { tradeReceipt: s.id } } });
  } catch (e) { warn("receipt failed", e); }
}

Hooks.once("ready", () => {
  installNet();
  registerHandler("fuTrade.start", "fuTrade.start.res", hStart);
  registerHandler("fuTrade.answer", "fuTrade.answer.res", hAnswer);
  registerHandler("fuTrade.op", "fuTrade.op.res", hOp);
  // A trader who disconnects ends their trade at once (the watch also catches it).
  Hooks.on("userConnected", (user, connected) => {
    if (connected || !isActingGM()) return;
    for (const s of sessions.values()) {
      const side = sideOf(s, user.id);
      if (side && (s.state === "asking" || s.state === "open")) end(s, "cancelled", `left-${side}`);
    }
  });
});

/** Runner/test access. */
export const _host = { sessions, hStart, hAnswer, hOp, settle };
