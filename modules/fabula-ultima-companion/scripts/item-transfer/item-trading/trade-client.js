// Trade client: what any user's window talks to. Asks go to the acting GM
// (trade-host.js) through advancement-net; the host pushes each session to its
// two traders, and this file re-fires it as the "fuTradeState" hook with the
// latest view. FUCompanion.api.trade.

import { request, installNet, NET_CHANNEL } from "../../advancement/advancement-net.js";
import { getPartyRoster } from "../../party-menu/party-menu-core.js";
import { REASONS } from "./trade-rules.js";
import { STATE_MSG, tradableActorsFor } from "./trade-host.js";

/** id → latest view this user has seen. */
const views = new Map();

const ASK_REASONS = {
  ...REASONS,
  "no-target": "Choose someone to trade with.",
  "target-offline": "They aren't online.",
  "target-busy": "They're already trading.",
  "you-busy": "Finish your current trade first.",
  "in-combat": "Trading waits until the battle is over.",
  "no-character": "Choose which character trades.",
  "not-your-character": "That character isn't yours.",
  "target-no-character": "They have no character in the party.",
  "offline": "You're offline.",
  "timeout": "No answer from the GM. Is a GM online?",
  "unregistered_request": "Trading isn't ready yet. Reload and try again.",
};
export const reasonText = (r) => ASK_REASONS[r] ?? String(r ?? "");

export const trade = {
  /** Ask `targetUserId` to trade; you trade as `asActorId` (a GM may pass null: the GM side). */
  start: (targetUserId, asActorId) => request("fuTrade.start", { targetUserId, asActorId }),
  /** Answer a request: accept as one of your characters, or decline. */
  answer: (id, accept, asActorId = null) => request("fuTrade.answer", { id, accept: !!accept, asActorId }),
  add: (id, itemId, qty) => request("fuTrade.op", { id, op: "add", itemId, qty }),
  remove: (id, itemId) => request("fuTrade.op", { id, op: "remove", itemId }),
  zenit: (id, amount) => request("fuTrade.op", { id, op: "zenit", amount }),
  ready: (id, rev) => request("fuTrade.op", { id, op: "ready", rev }),
  cancel: (id) => request("fuTrade.op", { id, op: "cancel" }),
  view: (id) => views.get(id) ?? null,
  views: () => [...views.values()],
  reasonText,

  /** Who this user may ask, and which characters they may trade as. */
  async candidates(user = game.user) {
    const roster = await getPartyRoster();
    const mine = await tradableActorsFor(user, roster);
    const people = [];
    for (const u of game.users ?? []) {
      if (u.id === user.id) continue;
      if (u.isGM) continue;   // players never see the GM side; a GM trades with players
      const chars = await tradableActorsFor(u, roster);
      if (!chars.length) continue;
      people.push({ userId: u.id, player: u.name, online: !!u.active, actors: chars.map((a) => ({ id: a.id, name: a.name, img: a.img })) });
    }
    people.sort((x, y) => (y.online - x.online) || x.player.localeCompare(y.player));
    return { mine: mine.map((a) => ({ id: a.id, name: a.name, img: a.img })), people, gmSide: !!user.isGM };
  },
};

Hooks.once("ready", () => {
  installNet();
  game.socket.on(NET_CHANNEL, (msg) => {
    if (msg?.type !== STATE_MSG) return;
    if (!msg.payload?.to?.includes?.(game.user.id)) return;
    Hooks.callAll("fuTradeState", msg.payload.view);
  });
  Hooks.on("fuTradeState", (v) => {
    if (!v?.id) return;
    views.set(v.id, v);
    if (v.state === "done" || v.state === "cancelled") setTimeout(() => { if (views.get(v.id) === v) views.delete(v.id); }, 10000);
  });
  globalThis.FUCompanion ??= {}; globalThis.FUCompanion.api ??= {};
  globalThis.FUCompanion.api.trade = trade;
});
