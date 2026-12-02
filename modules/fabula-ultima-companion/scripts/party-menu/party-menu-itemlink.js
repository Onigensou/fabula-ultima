// Party Menu — pin and link buttons for an item's detail card (Item and Equip views).
//
// Approved mockup (round 5): https://claude.ai/artifact/5ASuqi4eCRGUMBufFhNP3U
//
//   pin  (button, I)  pins the item's Item Window (lt-itemwindow.js); again closes it.
//                     A row click stays a JRPG select: pinning is only ever asked for.
//   link (chain, L)   where Party Talk runs (exploration / dungeon / camp, no battle,
//                     no event): puts 【Name】 into the talk box at the cursor, opening
//                     the box if it is closed, so "Hey, check this" + chain + "out!"
//                     reads as one line. Elsewhere: posts the link to Foundry chat.

import { openItemWindow, isItemWindowOpen, postItemLink } from "../linked-text/lt-itemwindow.js";
import { play, SND } from "./party-menu-ui.js";

const REPOST_MS = 3000;   // the same item to chat twice within this is one post
let _lastPost = { uuid: null, at: 0 };

/** The two buttons for a detail card's head. */
export function itemLinkButtons(item) {
  if (!item?.uuid) return "";
  const pinned = isItemWindowOpen(item.uuid);
  return `<span class="pm-itemlink">
    <button type="button" class="pm-ilbtn pm-hit ${pinned ? "is-on" : ""}" data-action="il-pin" aria-pressed="${pinned}"
      title="${pinned ? "Close the item window (I)" : "Pin the item window (I)"}" aria-label="Pin item window"><i class="fas fa-window-restore"></i></button>
    <button type="button" class="pm-ilbtn pm-hit" data-action="il-link" title="Show the party (L)" aria-label="Show the party"><i class="fas fa-link"></i></button>
  </span>`;
}

/** Bottom-bar hints (they are buttons too). */
export function itemLinkNav(item) {
  if (!item?.uuid) return [];
  return [
    { key: "i", label: isItemWindowOpen(item.uuid) ? "Unpin" : "Pin", icon: "fa-window-restore" },
    { key: "l", label: "Show party", icon: "fa-link" },
  ];
}

/** Pin (or unpin) the item's window, beside the menu's detail card. */
export function pinItem(ctx, item) {
  if (!item?.uuid) { play(SND.buzz, 0.5); return; }
  const r = ctx.root()?.querySelector(".pm-detail")?.getBoundingClientRect();
  const x = r ? Math.min(r.right + 8, innerWidth - 360) : undefined;
  const y = r ? r.top + 40 : undefined;
  openItemWindow(item.uuid, x === undefined ? {} : { x, y });   // its own open/close sounds
  ctx.render();
}

/** The chain: into the Party Talk box where talk runs, else straight to chat. */
export async function shareItem(ctx, item) {
  if (!item?.uuid) { play(SND.buzz, 0.5); return; }
  const talk = globalThis.oni?.PartyTalk;
  if (talk?.canTalk?.() && talk.insertItem) {
    const r = talk.insertItem(item.uuid, item.name);
    if (r === true) return;
    if (r === "full") { play(SND.buzz, 0.5); ctx.toast("Up to 3 items in one line."); return; }
    if (r === "too-long") { play(SND.buzz, 0.5); ctx.toast("The line is too long to add that."); return; }
  }
  const now = Date.now();
  if (_lastPost.uuid === item.uuid && now - _lastPost.at < REPOST_MS) return;
  _lastPost = { uuid: item.uuid, at: now };
  try {
    await postItemLink(item.uuid, item.name);
    play(SND.ok, 0.45);
    ctx.toast(`Linked in chat: ${item.name}`);
  } catch (e) {
    console.error("[PartyMenu] link to chat failed", e);
    play(SND.buzz, 0.5);
    ctx.toast("Couldn't post the link.");
  }
}

/** Shared click/key handling; returns true when it took the input. */
export function itemLinkClick(ctx, a, item) {
  if (a === "il-pin") { pinItem(ctx, item); return true; }
  if (a === "il-link") { shareItem(ctx, item); return true; }
  return false;
}
export function itemLinkKey(ctx, k, item) {
  if (k === "i" || k === "I") { pinItem(ctx, item); return true; }
  if (k === "l" || k === "L") { shareItem(ctx, item); return true; }
  return false;
}

export const ITEMLINK_CSS = (ROOT) => `
#${ROOT} .pm-itemlink { display: inline-flex; gap: 6px; margin-left: auto; align-self: flex-start; flex: none; }
#${ROOT} .pm-ilbtn { width: 30px; height: 30px; margin: 0; padding: 0; display: grid; place-items: center; line-height: 1; cursor: pointer;
  border-radius: 8px; border: 1px solid rgba(154,122,43,.45); background: rgba(255,255,255,.4); color: var(--ink-soft); font-size: 13px; }
#${ROOT} .pm-ilbtn:hover { background: var(--gold-1); color: var(--ink); box-shadow: 0 0 0 3px rgba(244,212,136,.45); }
#${ROOT} .pm-ilbtn.is-on { background: linear-gradient(var(--gold-1), var(--gold-2)); color: var(--ink); border-color: var(--gold-3); }
#${ROOT} .pm-detail-head:has(.pm-itemlink) { padding-right: 0; }
#${ROOT} .pm-detail-head:has(.pm-itemlink) > div { flex: 1; min-width: 0; }
`;
