// ============================================================================
// Class HUD host — where a class's own HUD sits on each client (user 12-16)
// ----------------------------------------------------------------------------
// A class HUD (Ace Card Hand, Chanter Wheel, Monk Bead panel, Gourmet Kitchen,
// Tamer panel, Floralist garden, Pilot panel) is part of the battle HUD. One
// copy per client, three placements:
//
//   owner  the player who plays it: docked above their own plate (each HUD's
//          own placeHost, unchanged).
//   watch  another player / the stream Spectator: where Ally Watch puts a
//          watched menu, above the ACTING ally's compact card (bottom left on a
//          spectator), at the party HUD's scale. No ally card (outside a
//          battle): the HUD's own placement, as before.
//   gm     a GM with the Battle Desk: docked into the desk's Console as its own
//          "class" layer (gm-desk.js deskDockClassHud), never a floating popup.
//          The desk's Watch | Act lock decides who plays: Watch = the GM's copy
//          follows the player's live picks (feedGm) and is read-only; Act = the
//          GM plays it. A creature with no online player is the GM's to play.
//
//   const ch = hostClassHud({ root, host, kind, actorRef, watch, ownerPlace, apply, label, passive });
//   passive: a display with no decision in it (Pilot's turn panel): the desk shows it only when nothing else is up.
//   ch.mode            "owner" | "watch" | "gm"
//   ch.release()       on teardown (the desk also undocks when root leaves the DOM)
//
// The players' watch copies already exist per HUD (ace-hand-watch.js, …). On a
// GM those messages now come too: gmRoute(kind, msg) feeds them into the GM's
// docked playable copy when there is one; otherwise the HUD opens its read-only
// watch copy, which docks itself here like any other GM copy.
// ============================================================================
import { hudScale } from "../battle-director/director-player-hud.js";
import { deskDockClassHud } from "../battle-director/gm-desk.js";
import { playUiHoverSfx, playUiClickSfx, playUiOpenSfx } from "../battle-director/director-ui-sfx.js";

const TICK_MS = 400;

/**
 * The owner dock's CSS `bottom` above this client's plate unit (rect r, plate scale s): 164 px above the plate's foot,
 * and NEVER over the plate itself. On the player's own turn the action menu drawer grows the unit upward, so the dock
 * sits above the unit's top (Pilot fix 12-21, now shared by every class HUD: user 12-22 "it obscures the main HUD
 * panel again").
 */
export const dockBottomAbovePlate = (r, s = 1) => Math.max(window.innerHeight - r.bottom + 164 * s, window.innerHeight - r.top + 6 * s);
const gmCopies = new Map();   // kind → { apply, actorId, watch, last, handle }

/** Base actor id from an id, an Actor uuid or a token-synthetic uuid (…Token.x.Actor.<id>). */
export function baseActorId(ref) {
  if (!ref) return null;
  const s = String(ref);
  const m = [...s.matchAll(/Actor\.([A-Za-z0-9]{16})/g)];
  if (m.length) return m[m.length - 1][1];
  return /^[A-Za-z0-9]{16}$/.test(s) ? s : null;
}

const allyCard = (actorId) => actorId
  ? document.querySelector(`.dhud-root .dhud-card[data-actor-id="${CSS.escape(String(actorId))}"]`) : null;
export const inBattle = () => !!document.querySelector(".dhud-root");

/**
 * Basic menu sounds for a class HUD (user 12-16): the battle menus' own cues
 * (director-ui-sfx.js). hover = cursor blip on a new control, click = confirm,
 * open = the panel arriving. Only a playable copy makes sound (the owner, or a
 * GM's copy on Act); watch copies stay silent. HUDs with their own sound set
 * (Ace) pass no sfx. sfx = { sel, noClick } : sel = the HUD's controls,
 * noClick = controls that already play their own pick sound.
 */
function wireSfx(root, sfx, playable) {
  if (!sfx?.sel || !root || root.__classSfx) return () => {};
  root.__classSfx = true;
  let last = null;
  const ctl = (t) => { const el = t?.closest?.(sfx.sel); if (!el || !root.contains(el)) return null;
    if (el.disabled || el.classList?.contains("is-disabled") || el.classList?.contains("is-off") || el.getAttribute?.("aria-disabled") === "true") return null; return el; };
  const over = (e) => { const el = ctl(e.target); if (el === last) return; last = el; if (el && playable()) playUiHoverSfx(); };
  const click = (e) => { const el = ctl(e.target); if (!el || !playable()) return; if (sfx.noClick && el.matches(sfx.noClick)) return; playUiClickSfx(); };
  root.addEventListener("pointerover", over, true);
  root.addEventListener("click", click, true);
  return () => { root.removeEventListener("pointerover", over, true); root.removeEventListener("click", click, true); delete root.__classSfx; };
}

/** Above the acting ally's compact card (ally-watch.js anchor), never over this player's own plate. */
function anchorWatch(host, actorId) {
  const card = allyCard(actorId);
  const cardR = card?.getBoundingClientRect();
  const rootR = document.querySelector(".dhud-root")?.getBoundingClientRect();
  if (!cardR?.width && !rootR?.width) return false;
  const s = hudScale();
  const w = (host.offsetWidth || 600) * s;
  const left0 = cardR?.width ? cardR.left : rootR.left;
  const top = cardR?.width ? cardR.top : rootR.top;
  const plateR = document.querySelector(".dhud-plate-root .dhud-pcard")?.getBoundingClientRect();
  const maxRight = plateR?.width ? plateR.left - 12 : window.innerWidth - 12;
  const left = Math.max(8, Math.min(left0, maxRight - w));
  if (getComputedStyle(host).position !== "absolute") host.style.position = "absolute";
  host.style.margin = "0";
  host.style.left = `${Math.round(left)}px`;
  host.style.top = "auto";
  host.style.right = "auto";
  // The acting card's portrait stands ~25 px over the card's top edge.
  host.style.bottom = `${Math.round(window.innerHeight - top + 32 * s)}px`;
  host.style.transformOrigin = "0 100%";
  host.style.scale = s.toFixed(4);
  return true;
}

export function hostClassHud({ root, host, kind, actorRef = null, watch = false, ownerPlace = null, apply = null, label = "", passive = false, sfx = null } = {}) {
  const actorId = baseActorId(actorRef);
  let mode = game.user?.isGM ? "gm" : watch ? "watch" : "owner";
  let released = false, tick = null, handle = null;
  const place = () => {
    if (released) return;
    if (tick && root && !root.isConnected) { clearInterval(tick); tick = null; return; }   // removed without release()
    try {
      if (mode === "watch" && inBattle() && anchorWatch(host, actorId)) return;
      if (mode !== "gm") ownerPlace?.(root);
    } catch (e) { console.warn("[ClassHudHost] place failed", e); }
  };
  const onResize = () => place();
  window.addEventListener("resize", onResize);

  if (mode === "gm") {
    // A GM outside a battle (no desk) keeps the popup where it always was.
    try {
      handle = deskDockClassHud({ root, host, actorId, label, kind, watch, passive,
        onLock: (locked) => { const e = gmCopies.get(kind); if (locked && e?.last && !e.watch) safeApply(e, e.last); } }) ?? null;
    } catch (e) { console.warn("[ClassHudHost] desk dock failed", e); }
    if (!handle) { mode = "owner"; place(); }
    else if (kind) gmCopies.set(kind, { apply, actorId, watch, last: null, handle });
  } else {
    place();
    // owner too: the action menu drawer can open (unit grows upward) after the HUD did, so keep re-placing (Pilot's 400 ms)
    tick = setInterval(place, TICK_MS);
  }
  const playable = () => !released && !watch && (mode === "owner" || (mode === "gm" && !handle?.isLocked?.()));
  const unSfx = wireSfx(root, sfx, playable);
  if (sfx?.sel && !passive && playable()) playUiOpenSfx();

  return {
    get mode() { return mode; },
    /** True while a GM's docked copy only watches (desk on Watch for an online player, or a watch copy): ignore keys. */
    get locked() { return mode === "gm" && !!handle?.isLocked?.(); },
    place,
    release() {
      if (released) return;
      released = true;
      window.removeEventListener("resize", onResize);
      if (tick) clearInterval(tick);
      unSfx();
      if (kind && gmCopies.get(kind)?.handle === handle) gmCopies.delete(kind);
      try { handle?.release?.(); } catch { /* gone */ }
    },
  };
}

function safeApply(e, st) {
  try { e.apply?.(st); } catch (err) { console.warn("[ClassHudHost] mirror apply failed", err); }
}

/**
 * GM side of a HUD's watch socket. Returns true when handled here: a playable
 * copy of this kind is docked on the desk, so the player's state feeds it while
 * the desk watches that player (Watch); open / close belong to the race itself.
 * false = no playable copy: the caller opens its read-only watch copy as usual.
 */
export function gmRoute(kind, msg) {
  if (!game.user?.isGM) return false;
  const e = gmCopies.get(kind);
  if (!e || e.watch) return false;
  if (msg?.op === "state") {
    e.last = msg.state ?? null;
    if (e.handle?.isLocked?.()) safeApply(e, e.last ?? {});
  }
  return true;
}

/** Senders: every other active user, GMs included (the desk shows the player's live table). */
export function watchAudience() {
  return (game.users?.contents ?? []).filter((u) => u.active && u.id !== game.user?.id).map((u) => u.id);
}
