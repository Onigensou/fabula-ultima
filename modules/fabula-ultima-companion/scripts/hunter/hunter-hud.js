/**
 * Hunter — the battle HUD (port of the approved mockup: class-design/dark-low-classes/hud/hunter-hud.{js,css}).
 * ---------------------------------------------------------------------------
 *  chip   plate row 3 (class gauge): the stored trap's icon + size pips, the paw badge for a tracked prey (gold when the
 *         prey is in this fight). No stored trap and no prey = no chip. A party member's compact card gets a small copy.
 *  card   docked above the plate, CLOSED by default; the chip opens it (peek) and closes it again (or ×). Three tiles:
 *         Stored trap (+ Throw Trap hint), Tracked prey, Lock-On (+2, hits / misses → Weak when it ends).
 *  mirror when the owner opens the card, the other players see the same card read only ("Watching · <name>") over
 *         socketlib; it closes with the owner's. Clicking another hero's compact chip opens the same read-only card.
 * Throw Trap itself is a skill (Battle Director's menu + target step); the card points at it.
 */
import * as R from "./hunter-rules.js";
import { readState, isHunter, skillItem, slOf } from "./hunter-store.js";
import { registerClassGauge } from "../shared/class-gauges.js";
import { hostClassHud } from "../shared/class-hud-host.js";

const NS = R.NS;
const ROOT_ID = "fu-hunter-card";
const TIP_ID = "fu-hunter-tip";
const ACTION = "FU_HUNTER_CARD_WATCH";
const TAG = "[FU Hunter]";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── keywords (colour-coded) and the one-line effect of each trap
const hr = (n) => `<span class="hn-k dmg">【HR + ${n}】</span>`;
const el = (e) => `<span class="hn-k el-${e}">${e}</span>`;
const st = (s) => `<span class="hn-k stt">${s}</span>`;
const acc = (v) => `<span class="hn-k acc">${v} Accuracy</span>`;
const TCOL = { tripwire: "#9a7d5a", siren: "#a46be0", smoke: "#8d8a9c", snare: "#7d6a48", blind: "#e2c24a", mocking: "#e0503a", dart: "#4fb04a", snap: "#4aa8e8",
  sting: "#9fb0c0", bear: "#b0b8c0", moth: "#f2dc7a", fly: "#e89a2a", explosive: "#ff6a2c", venom: "#3fae6a", mirror: "#b48cff" };
const FX = {
  tripwire: hr(10) + " " + el("physical"), siren: st("Dazed"), smoke: acc("−2") + " for a round",
  snare: "loses an action · flying: " + st("Grounded") + " + " + hr(10) + " " + el("physical"), blind: st("Dazed") + " + " + st("Slow"), mocking: st("Enraged"),
  dart: hr(10) + " " + el("poison") + " + " + st("Poisoned"), snap: hr(10) + " " + el("bolt") + " · " + acc("−2"),
  sting: hr(15) + " " + el("physical") + " / " + el("bolt") + " / " + el("poison"),
  bear: hr(20) + " " + el("physical") + " + " + st("Slow"), moth: hr(15) + " " + el("light") + " · " + acc("−SL"), fly: "loses an action + " + st("Slow") + " · flying: " + st("Grounded"),
  explosive: hr(25) + " " + el("fire"), venom: hr(20) + " " + el("poison") + " + " + st("Poisoned"), mirror: "its next offensive spell hits itself",
};
export const trapFx = (key) => FX[key] ?? "";
export const trapColour = (key) => TCOL[key] ?? "#b7935a";

const pips = (n, max = 3, cls = "") => `<span class="hn-pips${cls}">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
const imgOf = (actor, name, fb = "icons/svg/target.svg") => skillItem(actor, name)?.img ?? fb;

/** Is the tracked prey in the running conflict? */
export function preyHere(actor, prey = readState(actor).prey) {
  if (!prey) return false;
  const c = game.combat;
  if (!c?.started && !c?.round) return false;
  return (c.combatants?.contents ?? []).some((cb) => {
    const a = cb.actor;
    return R.isPrey(prey, { actorId: a?.id, baseActorId: cb.token?.actorId ?? a?.id, name: cb.name ?? a?.name ?? "" });
  });
}
const lockOf = (actor) => {
  const l = actor?.flags?.[NS]?.hunter_lock;
  return l && l.name ? { name: String(l.name), img: l.img ?? null, bonus: Number(l.bonus) || 2, hits: Number(l.hits) || 0, misses: Number(l.misses) || 0 } : null;
};

// ── the chip (plate) and the small copy (compact card)
function chipHTML(actor) {
  const { stored, prey } = readState(actor);
  if (!stored && !prey) return "";
  const t = stored ? R.trapByKey(stored.key) : null;
  const here = preyHere(actor, prey), open = isOpenFor(actor) ? "▾" : "▸";
  return `<span class="hn-chip" data-hn-chip role="button" tabindex="0" aria-expanded="${isOpenFor(actor)}" aria-label="Hunter: stored trap and prey">
    <span class="hn-cicon${t ? "" : " prey"}" style="--tc:${t ? trapColour(t.key) : "#e8a43a"}"><img src="${esc(t ? t.icon : imgOf(actor, "Track"))}" alt="">${t ? pips(stored.size, 3, " mini") : ""}</span>
    ${prey && t ? `<span class="hn-paw${here ? " here" : ""}"><img src="${esc(imgOf(actor, "Track"))}" alt=""></span>` : ""}
    <span class="hn-ctx"><b>${t ? esc(t.name) : "No trap stored"} ${open}</b><small>${prey ? (here ? "Prey here: " : "Prey: ") + esc(prey.name) : "No prey tracked"}</small></span></span>`;
}
function miniHTML(actor) {
  const { stored, prey } = readState(actor);
  if (!stored && !prey) return "";
  const t = stored ? R.trapByKey(stored.key) : null;
  const tip = [t ? `${t.name} (${stored.size})` : "", prey ? `Prey: ${prey.name}` : ""].filter(Boolean).join(" · ");
  return `<span class="hn-mini" data-hn-chip data-tooltip="${esc(tip)}"><img src="${esc(t ? t.icon : imgOf(actor, "Track"))}" alt="">${t ? pips(stored.size, 3, " mini") : ""}${prey && preyHere(actor, prey) ? '<i class="hn-dot"></i>' : ""}</span>`;
}

// ── the card
function trapTile(actor, ro) {
  const { stored } = readState(actor);
  const master = !!skillItem(actor, "Master Trapper");
  if (!stored) return `<div class="hn-tile off"><span class="hn-ticon"><img src="${esc(imgOf(actor, "Master Trapper", imgOf(actor, "Set Trap")))}" alt=""></span><span class="hn-tbody"><b>No trap stored</b><small>${master ? "Prepare one at a rest: Party Menu → Class → Hunter → Trap kit" : "Master Trapper lets you prepare one at a rest"}</small></span></div>`;
  const t = R.trapByKey(stored.key);
  const act = ro ? "" : `<span class="hn-btn" data-hn-hint="throw">Throw Trap<small>action · no cost</small></span>`;
  return `<div class="hn-tile trap"><span class="hn-ticon big" style="--tc:${trapColour(t.key)}" data-hn-tip="${esc(t.name)}"><img src="${esc(t.icon)}" alt="" draggable="false">${pips(stored.size)}</span>
    <span class="hn-tbody"><span class="hn-tl">Stored trap · tier ${t.tier} · ${stored.size} creature${stored.size > 1 ? "s" : ""}</span><b>${esc(t.name)}</b><small class="hn-fx">${trapFx(t.key)}</small></span>${act}</div>`;
}
function preyTile(actor) {
  const { prey } = readState(actor);
  if (!prey) return `<div class="hn-tile off"><span class="hn-ticon"><img src="${esc(imgOf(actor, "Track"))}" alt=""></span><span class="hn-tbody"><b>No prey tracked</b><small>Track a prey between fights: Party Menu → Class → Hunter → Track</small></span></div>`;
  const here = preyHere(actor, prey), sl = slOf(actor, "Track") || prey.sl;
  return `<div class="hn-tile prey${here ? " here" : ""}"><span class="hn-port"><img src="${esc(prey.img || "icons/svg/mystery-man.svg")}" alt=""><img class="hn-pb" src="${esc(imgOf(actor, "Track"))}" alt=""></span>
    <span class="hn-tbody"><span class="hn-tl">Tracked prey · Track SL ${sl}</span><b>${esc(prey.name)}</b>
    <small>${here ? `First Accuracy Check vs it <span class="hn-k acc">+${sl}</span> · on hit +${hr(15)} · then the mark ends` : "Pays off in the first fight it joins"}</small></span>
    <span class="hn-tag${here ? " gold" : ""}">${here ? "In this fight" : "Not here"}</span></div>`;
}
function lockTile(actor) {
  const L = lockOf(actor);
  if (!skillItem(actor, "Lock-On")) return "";
  if (!L) return `<div class="hn-tile off"><span class="hn-ticon"><img src="${esc(imgOf(actor, "Lock-On"))}" alt=""></span><span class="hn-tbody"><b>No Lock-On target</b><small>Lock-On: an action, 10 MP</small></span></div>`;
  const weak = R.lockEndsWeak(L.hits, L.misses);
  return `<div class="hn-tile lock"><span class="hn-port foe"><img src="${esc(L.img || "icons/svg/mystery-man.svg")}" alt=""><img class="hn-pb" src="${esc(imgOf(actor, "Lock-On"))}" alt=""></span>
    <span class="hn-tbody"><span class="hn-tl">Lock-On · until your next turn</span><b>${esc(L.name)}</b>
    <small>Allies' checks against it <span class="hn-k acc">+${L.bonus}</span> · ${L.hits} hit${L.hits === 1 ? "" : "s"}, ${L.misses} miss${L.misses === 1 ? "" : "es"} → ${weak ? `${st("Weak")} when it ends` : L.misses ? `<s>${st("Weak")}</s> (a check missed)` : `${st("Weak")} if a check hits and none miss`}</small></span>
    <span class="hn-hm">${"<i class=\"h\"></i>".repeat(Math.min(8, L.hits))}${"<i class=\"m\"></i>".repeat(Math.min(8, L.misses))}</span></div>`;
}
function cardHTML(actor, ro) {
  return `<div class="hn-card${ro ? " ro" : ""}"><div class="hn-top"><img src="${esc(imgOf(actor, "Set Trap", actor.img))}" alt=""><span class="hn-title"><b>Hunter</b><small>${ro ? `${esc(actor.name)}'s trap and prey, read only` : "Your stored trap, prey and mark"}</small></span>
    ${ro ? `<span class="hn-pill watch">Watching · ${esc(actor.name)}</span><button type="button" class="hn-x" data-hn-close aria-label="Close">×</button>` : `<span class="hn-pill">Set Trap SL ${slOf(actor, "Set Trap")}</span><button type="button" class="hn-x" data-hn-close aria-label="Close the Hunter card">×</button>`}</div>
    <div class="hn-tiles">${trapTile(actor, ro)}${preyTile(actor)}${lockTile(actor)}</div></div>`;
}

// ── open / close (one card at a time on this client)
let _open = null;   // { actorId, ro, watched }
function isOpenFor(actor) { return !!_open && _open.actorId === actor?.id; }
// Placement (user 12-17, class HUD host): the owner's card above their own plate; a watcher's copy above the Hunter's
// party card (never over the watcher's own plate); a GM's copy docked in the desk as a passive display.
let _hud = null;   // { key, h: hostClassHud handle }
function releaseHud() { try { _hud?.h?.release(); } catch { /* gone */ } _hud = null; }
function placeOwner(root) {
  const host = root.querySelector(".hn-host"); if (!host) return;
  const a = anchor();
  host.style.left = `${a.left}px`; host.style.bottom = `${a.bottom}px`;
}
// The Battle Director runs no Foundry Combat (deleteCombat never fires): close when the battle HUD goes away.
let _battleWatch = null;
function watchBattleEnd(on) {
  clearInterval(_battleWatch); _battleWatch = null;
  if (on) _battleWatch = setInterval(() => { if (!document.querySelector(".dhud-root")) closeCard(); }, 1000);
}
function anchor() {
  const chip = document.querySelector(".dhud-plate [data-hn-chip]") ?? document.querySelector(".dhud-plate");
  const r = chip?.getBoundingClientRect?.();
  if (!r || !r.width) return { left: 870, bottom: 160 };
  return { left: Math.max(8, Math.round(r.left - 20)), bottom: Math.round(window.innerHeight - r.top + 14) };
}
function draw() {
  let root = document.getElementById(ROOT_ID);
  if (!_open) { releaseHud(); root?.remove(); hideTip(); return; }
  const actor = game.actors?.get(_open.actorId);
  if (!actor) { _open = null; releaseHud(); root?.remove(); return; }
  if (!root) {
    root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML = `<div class="hn-host"></div>`;
    document.body.appendChild(root);
    root.addEventListener("click", (e) => {
      if (e.target.closest("[data-hn-close]")) { closeCard(); return; }
      if (e.target.closest("[data-hn-hint='throw']")) {
        try { ui.notifications?.info?.("Throw Trap is in your Skills menu on your turn: pick it, then the foes (up to the stored size)."); } catch { /* no ui */ }
      }
    });
    root.addEventListener("pointerover", (e) => { const t = e.target.closest("[data-hn-tip]"); if (t) showTip(t); else hideTip(); });
    root.addEventListener("pointerleave", hideTip);
  }
  const host = root.querySelector(".hn-host");
  host.innerHTML = cardHTML(actor, _open.ro);
  const key = `${actor.id}|${_open.ro}`;
  if (_hud?.key !== key) {
    releaseHud();
    _hud = { key, h: hostClassHud({ root, host, kind: "hunter", actorRef: actor.uuid, watch: !!_open.ro, ownerPlace: placeOwner, passive: true, label: "Hunter",
      sfx: { sel: "[data-hn-close], [data-hn-hint]" } }) };
  } else _hud.h.place();
}
export function openCard(actor, { ro = !actor?.isOwner, watched = false } = {}) {
  if (!actor) return;
  _open = { actorId: actor.id, ro: !!ro, watched };
  draw();
  watchBattleEnd(!!document.querySelector(".dhud-root"));
  if (!ro && !watched) send({ actorId: actor.id, open: true });
  refreshChips();
}
export function closeCard() {
  const was = _open;
  _open = null;
  watchBattleEnd(false);
  draw();
  if (was && !was.ro && !was.watched) send({ actorId: was.actorId, open: false });
  refreshChips();
}
export const cardState = () => (_open ? { ..._open } : null);
function toggle(actor) { if (isOpenFor(actor)) closeCard(); else openCard(actor); }
function refreshChips() {
  document.querySelectorAll("[data-hn-chip][aria-expanded]").forEach((el) => {
    const on = !!_open; el.setAttribute("aria-expanded", String(on));
    const b = el.querySelector(".hn-ctx b"); if (b) b.textContent = b.textContent.replace(/[▸▾]\s*$/, on ? "▾" : "▸");
  });
}

// ── book text tooltip (our own panel, never the browser title)
function showTip(el) {
  const actor = _open ? game.actors?.get(_open.actorId) : null;
  const t = R.trapByName(el.dataset.hnTip);
  if (!actor || !t) return;
  const item = skillItem(actor, t.name);
  const raw = String(item?.system?.props?.description ?? item?.system?.description ?? "");
  const text = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  let tip = document.getElementById(TIP_ID);
  if (!tip) { tip = document.createElement("div"); tip.id = TIP_ID; document.body.appendChild(tip); }
  tip.innerHTML = `<b>${esc(t.name)}</b> <span class="hn-k">tier ${t.tier}</span><p>${trapFx(t.key)}</p>${text ? `<p>${esc(text)}</p>` : ""}`;
  const r = el.getBoundingClientRect();
  tip.style.left = `${Math.round(r.left)}px`;
  tip.style.bottom = `${Math.round(window.innerHeight - r.top + 10)}px`;
  tip.hidden = false;
}
function hideTip() { const t = document.getElementById(TIP_ID); if (t) t.hidden = true; }

// ── the mirror (owner's open card → the other players, read only)
let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !globalThis.socketlib) return null;
  try {
    _socket = globalThis.socketlib.registerModule(NS);
    _socket.register(ACTION, (msg) => receive(msg));
  } catch (e) { console.warn(TAG, "card watch socket", e); _socket = null; }
  return _socket;
}
function send(msg) {
  try { ensureSocket()?.executeForOthers(ACTION, { ...msg, from: game.user?.id }); } catch (e) { console.warn(TAG, "card watch send", e); }
}
function receive(msg) {
  const actor = game.actors?.get(msg?.actorId);
  if (!actor) return;
  if (msg.open) {
    if (_open && !_open.watched) return;   // my own card stays
    openCard(actor, { ro: true, watched: true });
  } else if (_open?.watched && _open.actorId === actor.id) closeCard();
}

const CSS = `
.hn-k { font-weight: 800; white-space: nowrap; }
.hn-k.dmg { color: #c8352b; } .hn-k.stt { color: #8a4fc4; } .hn-k.acc { color: #2f6fb8; } .hn-k.mp { color: #1f5fd1; } .hn-k.ip { color: #c4612f; }
.hn-k.el-physical { color: #7a6650; } .hn-k.el-fire { color: #e2531c; } .hn-k.el-bolt { color: #b88a00; } .hn-k.el-poison { color: #3f9a3a; } .hn-k.el-light { color: #c09a1a; }
.hn-chip { position: relative; display: inline-flex; align-items: center; gap: 8px; margin-right: auto; padding: 2px 10px 2px 2px; border-radius: 22px; cursor: pointer; pointer-events: auto;
  background: rgba(79,107,58,.12); box-shadow: inset 0 0 0 1px rgba(79,107,58,.35); outline: none; }
.hn-chip:hover, .hn-chip:focus-visible { background: rgba(79,107,58,.24); }
.hn-chip:focus-visible { box-shadow: inset 0 0 0 2px #e8a43a; }
.hn-chip:active { animation: hnJelly .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes hnJelly { 0% { transform: scale(.9, 1.08); } 45% { transform: scale(1.06, .95); } 100% { transform: none; } }
.hn-cicon { position: relative; width: 34px; height: 34px; flex: none; }
.hn-cicon > img { width: 34px; height: 34px; border-radius: 8px; box-shadow: 0 0 0 2px var(--tc, #b7935a); display: block; border: 0; }
.hn-cicon .hn-pips { position: absolute; left: 50%; bottom: -5px; transform: translateX(-50%); }
.hn-paw { position: absolute; left: 24px; top: -8px; width: 20px; height: 20px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 2px #3a3228; background: #3a3228; }
.hn-paw img { width: 100%; height: 100%; object-fit: cover; border: 0; }
.hn-paw.here { box-shadow: 0 0 0 2px #e8a43a, 0 0 10px 2px rgba(232,164,58,.7); animation: hnBreathe 3.6s ease-in-out infinite; }
@keyframes hnBreathe { 0%, 100% { box-shadow: 0 0 0 2px #e8a43a, 0 0 6px 1px rgba(232,164,58,.45); } 50% { box-shadow: 0 0 0 2px #e8a43a, 0 0 14px 4px rgba(232,164,58,.8); } }
.hn-ctx { display: flex; flex-direction: column; line-height: 1.15; min-width: 0; padding-left: 4px; }
.hn-ctx b { font: 800 12.5px var(--dhud-ui, Inter, sans-serif); white-space: nowrap; color: var(--dhud-ink, #3a3228); }
.hn-ctx small { font: 600 10.5px var(--dhud-ui, Inter, sans-serif); color: #5d6b45; white-space: nowrap; }
.hn-pips { display: inline-flex; gap: 3px; padding: 2px 4px; border-radius: 8px; background: #2a2620; }
.hn-pips i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,.18); }
.hn-pips i.on { background: #e8a43a; box-shadow: 0 0 4px rgba(232,164,58,.8); }
.hn-pips.mini { padding: 1px 3px; gap: 2px; } .hn-pips.mini i { width: 5px; height: 5px; }
.hn-mini { position: relative; display: inline-block; pointer-events: auto; cursor: pointer; }
.hn-mini > img { width: 22px; height: 22px; border-radius: 5px; border: 0; box-shadow: 0 0 0 1.5px #b7935a; display: block; }
.hn-mini .hn-pips { position: absolute; left: 50%; bottom: -5px; transform: translateX(-50%); }
.hn-mini .hn-dot { position: absolute; right: -3px; top: -3px; width: 8px; height: 8px; border-radius: 50%; background: #e8a43a; box-shadow: 0 0 6px rgba(232,164,58,.9); }
#${ROOT_ID} { position: fixed; inset: 0; z-index: 97; pointer-events: none; font-family: Inter, Signika, sans-serif; color: #3a3228; }
#${ROOT_ID} .hn-host { position: absolute; width: 600px; pointer-events: auto; }
#${ROOT_ID} .hn-card { position: relative; box-sizing: border-box; padding: 0 10px 10px; border-radius: 14px 14px 8px 8px; transform-origin: 30% 100%;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); color: #3a3228;
  box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 0 0 4px #2a2620, 0 0 0 6px #b7935a, 0 -10px 30px rgba(0,0,0,.45);
  animation: hnRise .42s cubic-bezier(.3,1.4,.5,1) both; }
#${ROOT_ID} .hn-card * { box-sizing: border-box; }
#${ROOT_ID} .hn-card::after { content: ""; position: absolute; left: 34px; bottom: -14px; width: 22px; height: 12px; background: #b7935a; clip-path: polygon(0 0, 100% 0, 50% 100%); }
@keyframes hnRise { 0% { transform: translateY(36px) scaleY(.45); opacity: 0; } 60% { transform: translateY(-4px) scaleY(1.04); opacity: 1; } 100% { transform: none; } }
#${ROOT_ID} .hn-card.ro { filter: saturate(.9); }
#${ROOT_ID} .hn-top { display: flex; align-items: center; gap: 10px; height: 50px; margin: 0 -10px 8px; padding: 0 10px 0 8px; border-radius: 12px 12px 0 0;
  background: linear-gradient(180deg, #3d5230, #1f2a18); color: #eef3e2; border-bottom: 2px solid #b7935a; }
#${ROOT_ID} .hn-top > img { width: 36px; height: 36px; border-radius: 8px; box-shadow: 0 0 0 2px #b7935a; border: 0; }
#${ROOT_ID} .hn-title { display: flex; flex-direction: column; line-height: 1.1; flex: 1; min-width: 0; }
#${ROOT_ID} .hn-title b { font: italic 800 19px Signika, sans-serif; text-shadow: 0 1px 0 #000; }
#${ROOT_ID} .hn-title small { font: 600 11.5px Inter, sans-serif; color: #cbd8b6; font-style: italic; }
#${ROOT_ID} .hn-pill { flex: none; padding: 3px 10px; border-radius: 10px; font: 800 12px Inter, sans-serif; background: #e8a43a; color: #2a1a08; }
#${ROOT_ID} .hn-pill.watch { background: #6b8ab0; color: #fff; }
#${ROOT_ID} .hn-x { flex: none; width: 28px; height: 28px; border-radius: 8px; border: 0; cursor: pointer; font: 900 17px Inter, sans-serif; color: #eef3e2; background: rgba(255,255,255,.14); line-height: 1; padding: 0; }
#${ROOT_ID} .hn-x:hover { background: rgba(255,255,255,.28); }
#${ROOT_ID} .hn-tiles { display: flex; flex-direction: column; gap: 6px; }
#${ROOT_ID} .hn-tile { display: flex; align-items: center; gap: 10px; min-height: 58px; padding: 6px 10px 6px 6px; border-radius: 10px; background: rgba(255,255,255,.5); border: 1px solid rgba(58,50,40,.18); }
#${ROOT_ID} .hn-tile.off { opacity: .55; min-height: 44px; }
#${ROOT_ID} .hn-tile.off .hn-ticon img { width: 32px; height: 32px; filter: grayscale(.8); }
#${ROOT_ID} .hn-tile.trap { background: #fffaf0; border: 2px solid #b7935a; }
#${ROOT_ID} .hn-tile.prey.here { border: 2px solid #e8a43a; background: #fff6e2; }
#${ROOT_ID} .hn-ticon { position: relative; flex: none; display: grid; place-items: center; }
#${ROOT_ID} .hn-ticon img { width: 36px; height: 36px; border-radius: 8px; border: 0; }
#${ROOT_ID} .hn-ticon.big { width: 60px; padding-bottom: 6px; cursor: help; }
#${ROOT_ID} .hn-ticon.big img { width: 54px; height: 54px; box-shadow: 0 0 0 2px var(--tc, #b7935a); }
#${ROOT_ID} .hn-ticon.big .hn-pips { position: absolute; bottom: -2px; }
#${ROOT_ID} .hn-tbody { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
#${ROOT_ID} .hn-tl { font: 800 10px Inter, sans-serif; letter-spacing: .07em; text-transform: uppercase; color: #6a5d4c; }
#${ROOT_ID} .hn-tbody b { font: 800 16px Signika, sans-serif; }
#${ROOT_ID} .hn-tbody small { font: 600 12.5px Inter, sans-serif; color: #4a4033; }
#${ROOT_ID} .hn-port { position: relative; flex: none; width: 54px; height: 54px; border-radius: 50%; overflow: hidden; background: radial-gradient(circle at 50% 70%, #d9caa8, #a89470); box-shadow: 0 0 0 2px #b7935a; }
#${ROOT_ID} .hn-port > img:first-child { position: absolute; left: -6px; top: -4px; width: 66px; height: 66px; object-fit: contain; border: 0; }
#${ROOT_ID} .hn-port .hn-pb { position: absolute; right: -1px; bottom: -1px; width: 22px; height: 22px; border-radius: 50%; box-shadow: 0 0 0 2px #3a3228; border: 0; }
#${ROOT_ID} .hn-port.foe { box-shadow: 0 0 0 2px #c8352b; }
#${ROOT_ID} .hn-tag { flex: none; padding: 3px 9px; border-radius: 10px; font: 800 11.5px Inter, sans-serif; background: #e3dccb; color: #5b4a30; }
#${ROOT_ID} .hn-tag.gold { background: #e8a43a; color: #2a1a08; }
#${ROOT_ID} .hn-hm { flex: none; display: flex; gap: 4px; }
#${ROOT_ID} .hn-hm i { width: 12px; height: 12px; border-radius: 3px; }
#${ROOT_ID} .hn-hm i.h { background: #4f9a4a; } #${ROOT_ID} .hn-hm i.m { background: #c8352b; }
#${ROOT_ID} .hn-btn { flex: none; display: flex; flex-direction: column; align-items: center; padding: 6px 14px; border-radius: 10px; cursor: pointer; font: 800 14px Inter, sans-serif; color: #2a1a08;
  border: 1px solid rgba(90,60,34,.65); background: linear-gradient(180deg, #f4d488, #caa44d 60%, #9a7a2b); box-shadow: inset 0 1px 0 rgba(255,255,255,.6), 0 3px 8px rgba(0,0,0,.2); }
#${ROOT_ID} .hn-btn small { font: 700 10.5px Inter, sans-serif; color: #4b3517; }
#${TIP_ID} { position: fixed; z-index: 10060; width: 330px; padding: 10px 12px; border-radius: 10px; pointer-events: none; font: 500 12.5px/1.4 Inter, sans-serif; color: #3a3228;
  background: #fbf6ea; box-shadow: 0 0 0 2px #b7935a, 0 8px 24px rgba(0,0,0,.4); }
#${TIP_ID}[hidden] { display: none; }
#${TIP_ID} b { font: 800 14px Signika, sans-serif; }
#${TIP_ID} p { margin: 5px 0 0; }
@media (prefers-reduced-motion: reduce) { .hn-chip, .hn-paw, #${ROOT_ID} .hn-card { animation: none !important; } }
`;

export function installHud() {
  registerClassGauge({
    id: "hunter",
    applies: (actor) => isHunter(actor),
    sig: (actor) => { const s = readState(actor); return [s.stored?.key ?? null, s.stored?.size ?? 0, s.prey?.name ?? null, preyHere(actor, s.prey), isOpenFor(actor)]; },
    plate: (actor) => chipHTML(actor),
    card: (actor) => miniHTML(actor),
    css: CSS,
    touches: (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${NS}.hunter`),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-hn-chip]").forEach((el) => {
        const go = (e) => { e.stopPropagation(); if (kind === "plate" && actor.isOwner) toggle(actor); else if (isOpenFor(actor)) closeCard(); else openCard(actor, { ro: true }); };
        el.addEventListener("click", go);
        el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
      });
    },
  });
  // the open card follows the actor (stored trap thrown, lock counted, prey changed) and goes when the conflict ends
  Hooks.on("updateActor", (a) => { if (_open && a?.id === _open.actorId) draw(); });
  Hooks.on("deleteCombat", () => { if (_open) closeCard(); });
  Hooks.on("fu-director-stopped", () => { if (_open) closeCard(); });
  Hooks.once("ready", () => ensureSocket());
}
