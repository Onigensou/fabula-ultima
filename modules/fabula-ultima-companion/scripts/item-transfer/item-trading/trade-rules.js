// Trade rules: pure, no Foundry. The acting GM's host (trade-host.js) owns the
// session and calls these with what it read from the live documents; the
// window only shows the result. Test: node trade-rules.test.mjs
//
// MMO trade-window conventions this follows (checkup 2026-12-07):
//   - you offer only what is in your own bag; equipped gear and Key Items stay
//   - an offer never shows more than you carry; zenit never more than your wallet
//   - any change clears BOTH Ready marks
//   - Ready counts only for the offer you saw (revision number), and is refused
//     for LOCK_MS after the other side changed something (bait-and-switch guard)
//   - the trade settles only if everything is still there, all or nothing

export const LOCK_MS = 2000;
export const REQUEST_MS = 60000;
export const MAX_ITEMS = 8;      // different items per side (the window shows 8 rows)
export const SIDES = ["a", "b"];
export const other = (side) => (side === "a" ? "b" : "a");

export const REASONS = {
  "not-yours": "That item isn't in your bag.",
  "not-an-item": "Only bag items can be traded.",
  "equipped": "Equipped: unequip it first.",
  "key": "Key Items stay with you.",
  "none-left": "All of it is already in your offer.",
  "bad-qty": "Choose how many first.",
  "zenit-short": "You don't carry that much zenit.",
  "stale": "The offer changed. Check it and press Trade again.",
  "locked": "The other side just changed their offer. Check it first.",
  "closed": "This trade has ended.",
  "not-open": "The other player hasn't opened the trade yet.",
  "not-in-offer": "That item isn't in your offer.",
  "full": "Your side is full (8 items).",
};

const posInt = (n) => { const v = Math.floor(Number(n)); return Number.isFinite(v) && v > 0 ? v : 0; };

/** Why `info` cannot go into an offer, or "". info: { inBag, inventory, worn, type, held } */
export function itemRefusal(info, { system = false } = {}) {
  if (system) return "";                       // the GM side gives from the world, not a bag
  if (!info?.inBag) return "not-yours";
  if (!info.inventory) return "not-an-item";
  if (info.worn) return "equipped";
  if (info.type === "key") return "key";
  return "";
}

export function newSession({ id, a, b, now }) {
  return {
    id, state: "asking", reason: "", createdAt: now, rev: 0,
    sides: { a: { ...a }, b: { ...b } },
    offers: { a: [], b: [] }, zenit: { a: 0, b: 0 },
    ready: { a: false, b: false }, changedAt: { a: 0, b: 0 },
  };
}

function changed(s, side, now) {
  s.rev += 1; s.ready.a = false; s.ready.b = false; s.changedAt[side] = now;
}

/**
 * Apply one side's operation. Returns { session, error } (error = REASONS key).
 * The input is not mutated.
 *   add    { itemId, qty, info, name, img }   info from the live item (itemRefusal)
 *   remove { itemId }
 *   zenit  { amount, wallet }                 wallet = what the side carries (Infinity for the GM side)
 *   ready  { rev }
 *   cancel {}
 */
export function reduce(session, side, op, args = {}, now = Date.now()) {
  const s = structuredClone(session);
  if (s.state === "done" || s.state === "cancelled") return { session, error: "closed" };
  if (op === "cancel") { s.state = "cancelled"; s.reason = `cancelled-by-${side}`; return { session: s, error: "" }; }
  if (s.state !== "open") return { session, error: "not-open" };
  const mine = s.offers[side];
  if (op === "add") {
    const why = itemRefusal(args.info, { system: !!s.sides[side].system });
    if (why) return { session, error: why };
    const qty = posInt(args.qty);
    if (!qty) return { session, error: "bad-qty" };
    const cur = mine.find((o) => o.itemId === args.itemId);
    const already = cur?.qty ?? 0;
    const held = s.sides[side].system ? Infinity : posInt(args.info?.held);
    if (already + qty > held) return { session, error: "none-left" };
    if (!cur && mine.length >= MAX_ITEMS) return { session, error: "full" };
    if (cur) cur.qty += qty;
    else mine.push({ itemId: args.itemId, qty, name: String(args.name ?? "Item"), img: args.img ?? null, uuid: args.uuid ?? null });
    changed(s, side, now);
    return { session: s, error: "" };
  }
  if (op === "remove") {
    const i = mine.findIndex((o) => o.itemId === args.itemId);
    if (i < 0) return { session, error: "not-in-offer" };
    mine.splice(i, 1);
    changed(s, side, now);
    return { session: s, error: "" };
  }
  if (op === "zenit") {
    const amt = Math.max(0, Math.floor(Number(args.amount) || 0));
    const wallet = s.sides[side].system ? Infinity : Math.max(0, Math.floor(Number(args.wallet) || 0));
    if (amt > wallet) return { session, error: "zenit-short" };
    if (amt === s.zenit[side]) return { session: s, error: "" };
    s.zenit[side] = amt;
    changed(s, side, now);
    return { session: s, error: "" };
  }
  if (op === "ready") {
    if (Number(args.rev) !== s.rev) return { session, error: "stale" };
    if (now - s.changedAt[other(side)] < LOCK_MS) return { session, error: "locked" };
    s.ready[side] = true;
    return { session: s, error: "" };
  }
  return { session, error: "bad-op" };
}

export const bothReady = (s) => s.state === "open" && s.ready.a && s.ready.b;

/**
 * Check a ready session against the live world before anything moves.
 * live = { a: { items: { [itemId]: info }, wallet }, b: {...} }  (info as itemRefusal, with held)
 * Returns { ok, problems: [{ side, itemId?, reason }] }.
 */
export function settleCheck(s, live) {
  const problems = [];
  for (const side of SIDES) {
    const system = !!s.sides[side].system;
    for (const o of s.offers[side]) {
      const info = live?.[side]?.items?.[o.itemId];
      const why = system ? (info?.exists === false ? "not-yours" : "") : itemRefusal(info);
      if (why) { problems.push({ side, itemId: o.itemId, name: o.name, reason: why }); continue; }
      if (!system && posInt(info.held) < o.qty) problems.push({ side, itemId: o.itemId, name: o.name, reason: "none-left" });
    }
    if (!system && s.zenit[side] > Math.max(0, Number(live?.[side]?.wallet) || 0)) problems.push({ side, reason: "zenit-short" });
  }
  return { ok: !problems.length, problems };
}

/** What a participant's window needs (no live document handles). */
export function publicView(s) {
  return {
    id: s.id, state: s.state, reason: s.reason, rev: s.rev, createdAt: s.createdAt,
    sides: structuredClone(s.sides), offers: structuredClone(s.offers), zenit: { ...s.zenit },
    ready: { ...s.ready }, changedAt: { ...s.changedAt },
  };
}

/** Which side `userId` is in `s`, or null. */
export function sideOf(s, userId) {
  if (s?.sides?.a?.userId === userId) return "a";
  if (s?.sides?.b?.userId === userId) return "b";
  return null;
}
