// Trade UI: what a player sees. Two free windows (the bag and the trade window)
// open together when a trade opens and close together when it ends; the bag
// has no close button. Plus the "Trade with…" picker, the request / waiting
// card, short notices, and the Trade complete box.
//
// Spec: the approved mockup (round 5, 2026-12-07). Sizes live in trade-ui-css.js.
// The windows only SHOW the host's session (trade-host.js on the acting GM) and
// send asks through trade-client.js; every rule is checked again by the host.

import { trade, reasonText } from "./trade-client.js";
import { REQUEST_MS, MAX_ITEMS, LOCK_MS } from "./trade-rules.js";
import { menuCss } from "../../party-menu/party-menu-app.js";
import { esc, kbd, zenitIcon, ZENIT_ICON, play, SND, safeHtml } from "../../party-menu/party-menu-ui.js";
import { getPartyRoster } from "../../party-menu/party-menu-core.js";
import { sortedInventory, isWorn, itemType, quantityOf, itemSummary, visibleItemFilters } from "../../party-menu/party-menu-inventory.js";
import { tradeCss, receiptCss, SIZE, POS0 } from "./trade-ui-css.js";

const ROOT_ID = "fud-trade";
const STYLE_ID = "fud-trade-style";
const POS_KEY = () => `fuTrade.pos.${game.user?.id}`;
const MODE_KEY = "fuTrade.bagMode";
const fmt = (n) => Math.floor(Number(n) || 0).toLocaleString("en-US");
const RAR = { Uncommon: "rar-u", Rare: "rar-r", Legendary: "rar-l" };
const ICON_GM = `<i class="fas fa-crown"></i>`;

/** Client state. */
const U = {
  root: null,
  view: null,            // the open (or settling) session I am in
  prev: null,            // the view before it, to spot what the other side changed
  side: null,            // "a" | "b"
  roster: null,
  filter: "all", search: "", bagMode: "grid",
  modal: null,           // { kind: "qty", itemId, n, max } | { kind: "zenit", n, sel }
  fresh: {},             // keys glowing after the other side changed them
  lockUntil: 0,
  req: null,             // a request I was asked { view, asActorId, mine: [...] }
  wait: null,            // a request I sent (view)
  picker: null,          // { mine, people, gmSide, asId, cursor }
  done: null,            // { view }
  notes: [],             // [{ id, text, icon, ok }]
  tipFor: null,
  drag: null,
  ticker: null,
};

// ── small helpers ────────────────────────────────────────────────────────────
const me = () => game.user;
const other = (s) => (s === "a" ? "b" : "a");
const mySide = () => U.view?.sides?.[U.side] ?? null;
const theirSide = () => U.view?.sides?.[other(U.side)] ?? null;
const myActor = () => { const s = mySide(); return s && !s.system ? game.actors?.get(s.actorId) ?? null : null; };
const offersOf = (k) => U.view?.offers?.[k] ?? [];
const offered = (itemId) => offersOf(U.side).find((o) => o.itemId === itemId)?.qty ?? 0;
const zOf = (actor) => Math.max(0, Math.floor(Number(actor?.system?.props?.zenit) || 0));
const docOf = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const rarOf = (doc) => RAR[String(doc?.system?.props?.item_rarity ?? "")] ?? "";
const costOf = (doc) => Math.max(0, Number(doc?.system?.props?.item_cost) || 0);
const portrait = (src, cls = "xs") => `<div class="pm-portrait ${cls}">${src ? `<img src="${esc(src)}" alt="">` : ICON_GM}</div>`;
const isOpen = () => U.view && (U.view.state === "open" || U.view.state === "settling");
const locked = () => Date.now() < U.lockUntil;

function loadPos() { try { return { ...structuredClone(POS0), ...(JSON.parse(localStorage.getItem(POS_KEY()) || "null") ?? {}) }; } catch { return structuredClone(POS0); } }
function savePos(key, p) { const all = loadPos(); all[key] = p; try { localStorage.setItem(POS_KEY(), JSON.stringify(all)); } catch { /* private mode */ } }
function clampPos(p, w = 300) {
  return { x: Math.max(0, Math.min(window.innerWidth - Math.min(w, window.innerWidth), p.x)), y: Math.max(0, Math.min(window.innerHeight - 40, p.y)) };
}

function note(text, icon = "fa-circle-info", ok = false) {
  const id = foundry.utils.randomID();
  U.notes.push({ id, text, icon, ok });
  renderPart("notes");
  setTimeout(() => { U.notes = U.notes.filter((n) => n.id !== id); renderPart("notes"); }, 5200);
}
async function ask(promise) {
  try {
    const r = await promise;
    if (r && r.ok === false) { play(SND.buzz, 0.5); note(r.message ?? reasonText(r.reason), "fa-circle-xmark"); }
    return r;
  } catch (e) { play(SND.buzz, 0.5); note(reasonText("timeout"), "fa-circle-xmark"); return { ok: false }; }
}

// ── root + styles ────────────────────────────────────────────────────────────
function ensureRoot() {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = menuCss(ROOT_ID) + tradeCss(`#${ROOT_ID}`);
    document.head.appendChild(st);
  }
  if (U.root?.isConnected) return U.root;
  const r = document.createElement("div");
  r.id = ROOT_ID;
  r.innerHTML = `<div data-part="bag"></div><div data-part="win"></div><div data-part="req"></div><div data-part="picker"></div><div data-part="modal"></div><div data-part="done"></div><div data-part="notes"></div><div class="pm-win tr-tip" hidden></div>`;
  document.body.appendChild(r);
  U.root = r;
  wire(r);
  return r;
}
const part = (k) => ensureRoot().querySelector(`[data-part="${k}"]`);

function renderPart(k) {
  const el = part(k);
  if (k === "bag") {
    // typing in the search box: refresh the list only, so the box keeps focus
    const q = document.activeElement;
    if (q?.id === "fud-trade-q" && el.contains(q)) { const b = el.querySelector(".tr-bagbody"); if (b) b.innerHTML = bagBody(); return; }
    el.innerHTML = isOpen() && myActor() ? bagWin() : "";
  }
  else if (k === "win") el.innerHTML = isOpen() ? tradeWin() : "";
  else if (k === "req") el.innerHTML = reqCard();
  else if (k === "picker") el.innerHTML = pickerWin();
  else if (k === "modal") el.innerHTML = modalHtml();
  else if (k === "done") el.innerHTML = doneBox();
  else if (k === "notes") el.innerHTML = U.notes.length ? `<div class="tr-notes">${U.notes.map((n) => `<div class="pm-win tr-note ${n.ok ? "is-ok" : ""}"><i class="fas ${n.icon}"></i>${esc(n.text)}</div>`).join("")}</div>` : "";
}
function render() { for (const k of ["bag", "win", "req", "picker", "modal", "done", "notes"]) renderPart(k); }

// ── the trade window ─────────────────────────────────────────────────────────
function stamp(on, who, mine) {
  return `<span class="tr-stamp ${on ? "is-on" : ""}">${on ? `<i class="fas fa-check"></i>Ready` : mine ? "You're choosing…" : `${esc(who)} is choosing…`}</span>`;
}
function rowsFor(k) {
  const mine = k === U.side, list = offersOf(k);
  if (!list.length) return `<div class="tr-none">${mine ? `<i class="fas fa-hand-pointer"></i> Drag items here${myActor() ? " from your bag" : " from the Items sidebar"}` : "Nothing yet."}</div>`;
  return list.map((o) => {
    const doc = docOf(o.uuid), fresh = U.fresh[k + o.itemId] ? "is-new" : "";
    return `<div class="pm-skill tr-row ${mine ? "pm-hit" : ""} ${fresh}" data-tip="${esc(o.uuid ?? "")}" data-tside="${mine ? "mine" : "theirs"}"
      ${mine ? `data-act="takeback" data-id="${o.itemId}" draggable="true" data-drag="mine"` : ""}>
      <img src="${esc(o.img || doc?.img || "icons/svg/item-bag.svg")}" alt="" draggable="false"><span class="pm-skill-name ${rarOf(doc)}">${esc(o.name)}</span>
      <span class="pm-skill-cost pm-qty">×${o.qty}</span>${mine ? `<i class="fas fa-xmark tr-x" title="Take it back"></i>` : ""}</div>`;
  }).join("");
}
function sideValue(k) {
  return offersOf(k).reduce((n, o) => n + costOf(docOf(o.uuid)) * o.qty, 0) + (U.view?.zenit?.[k] ?? 0);
}
function col(k) {
  const v = U.view, sd = v.sides[k], mine = k === U.side, ready = !!v.ready[k];
  const who = sd.system ? "GM side" : sd.player;
  return `<div class="tr-wcol ${mine ? "is-mine" : ""} ${ready ? "is-ready" : ""}">
    <div class="tr-whead">${portrait(sd.img)}<div class="tr-wwho"><div class="pm-name">${esc(sd.name)}</div><div class="pm-sub">${esc(who)}${mine ? " · you" : ""}</div></div>${stamp(ready, sd.name, mine)}</div>
    <div class="tr-wlist is-slots" ${mine ? `data-drop="mine"` : ""}>${rowsFor(k)}</div>
    <div class="tr-wline"><span class="tr-zrow ${U.fresh[k + "z"] ? "is-new" : ""}">${zenitIcon()}<b>${fmt(v.zenit[k])}</b><em>z</em>${mine ? `<button type="button" class="pm-btn pm-hit" data-act="zopen">Set ${kbd("G")}</button>` : ""}</span>
      <span class="tr-val" title="Shop price of the items, plus the zenit">Value <b>≈ ${fmt(sideValue(k))} z</b></span><span class="tr-cnt">${offersOf(k).length}/${MAX_ITEMS}</span></div>
  </div>`;
}
function goBtn() {
  const v = U.view, lk = locked(), mineReady = !!v.ready[U.side], settling = v.state === "settling";
  const txt = settling ? `<i class="fas fa-hourglass-half"></i>Trading…`
    : mineReady ? `<i class="fas fa-hourglass-half"></i>Waiting for ${esc(theirSide().name)}`
    : lk ? `Trade (${Math.max(1, Math.ceil((U.lockUntil - Date.now()) / 1000))})` : `Trade ${kbd("R")}`;
  return `<button type="button" class="pm-btn pm-hit is-go tr-go" data-act="ready" ${mineReady || lk || settling ? "disabled" : ""}>${txt}</button>`;
}
function tradeWin() {
  const v = U.view, a = mySide(), b = theirSide(), p = clampPos(loadPos().win, SIZE.win);
  return `<div class="pm-win tr-w tr-float" data-win="win" style="left:${p.x}px;top:${p.y}px">
    <div class="tr-wbar"><i class="fas fa-grip-vertical tr-grip" title="Drag to move"></i><span class="pm-label">Trade</span><span class="tr-wtitle">${esc(a.name)} <i class="fas fa-right-left"></i> ${esc(b.name)}</span>
      <button type="button" class="pm-btn pm-hit tr-cx" data-act="cancel" title="Cancel trade (Esc)"><i class="fas fa-xmark"></i></button></div>
    <div class="tr-wbody">${col(U.side)}<i class="fas fa-right-left tr-wswap"></i>${col(other(U.side))}</div>
    ${locked() ? `<div class="tr-lock"><i class="fas fa-triangle-exclamation"></i>${esc(b.name)} changed their offer. Check it before you trade.</div>` : ""}
    <div class="tr-foot"><span class="tr-rule">Any change clears both Ready marks.</span>
      <button type="button" class="pm-btn pm-hit" data-act="cancel" ${v.state === "settling" ? "disabled" : ""}>Cancel ${kbd("Esc")}</button>${goBtn()}</div>
  </div>`;
}

// ── the bag window ───────────────────────────────────────────────────────────
function bagRefusal(it) {
  if (isWorn(it, U.roster)) return "Equipped: unequip it first";
  if (itemType(it) === "key") return "Key Items stay with you";
  return "";
}
function bagItems() {
  const q = U.search.trim().toLowerCase();
  return sortedInventory(myActor(), U.filter).filter((it) => !q || it.name.toLowerCase().includes(q));
}
function bagCell(it) {
  const why = bagRefusal(it), off = offered(it.id), left = quantityOf(it) - off, dim = why || left <= 0, t = itemType(it);
  const showQty = quantityOf(it) > 1 || t === "consumable" || t === "material";
  return `<div class="tr-cell pm-hit ${dim ? "is-locked" : ""}" data-act="bag" data-id="${it.id}" data-tip="${esc(it.uuid)}" data-tside="bag" ${dim ? "" : `draggable="true" data-drag="bag"`} aria-label="${esc(it.name)}">
    <img src="${esc(it.img || "icons/svg/item-bag.svg")}" alt="" draggable="false">${showQty ? `<b class="tr-cq">${left}</b>` : ""}${isWorn(it, U.roster) ? `<i class="pm-badge pm-worn tr-ce">E</i>` : ""}${t === "key" ? `<i class="fas fa-lock tr-ck"></i>` : ""}${off ? `<i class="tr-co" title="${off} in your offer">${off}</i>` : ""}</div>`;
}
function bagRow(it) {
  const why = bagRefusal(it), off = offered(it.id), left = quantityOf(it) - off, dim = why || left <= 0, t = itemType(it);
  return `<div class="pm-skill pm-hit ${dim ? "is-locked" : ""}" data-act="bag" data-id="${it.id}" data-tip="${esc(it.uuid)}" data-tside="bag" ${dim ? "" : `draggable="true" data-drag="bag"`}>
    <img src="${esc(it.img || "icons/svg/item-bag.svg")}" alt="" draggable="false"><span class="pm-skill-name ${rarOf(it)}">${esc(it.name)}${isWorn(it, U.roster) ? ` <i class="pm-badge pm-worn">E</i>` : ""}${t === "key" ? ` <i class="fas fa-lock tr-lk"></i>` : ""}</span>
    ${off ? `<span class="tr-off">${off} in offer</span>` : ""}<span class="pm-skill-cost pm-qty">${quantityOf(it) > 1 || t === "consumable" ? `×${left}` : ""}</span></div>`;
}
function bagBody() {
  const list = bagItems();
  if (!list.length) return `<div class="tr-none">Nothing matches${U.search ? ` “${esc(U.search)}”` : ""}.</div>`;
  if (U.bagMode === "list") return `<div class="pm-skill-list tr-onecol">${list.map(bagRow).join("")}</div>`;
  const cells = list.map(bagCell), C = SIZE.bagCols;
  const pad = (C - (cells.length % C)) % C + C;   // finish the row, plus one empty row
  for (let i = 0; i < pad; i++) cells.push(`<div class="tr-cell is-empty"></div>`);
  return `<div class="tr-gridbag">${cells.join("")}</div>`;
}
function bagWin() {
  const actor = myActor(), p = clampPos(loadPos().bag, SIZE.bag), grid = U.bagMode !== "list";
  // no Key tab: Key Items stay with their owner (they still show, locked, under All)
  const tabs = visibleItemFilters().filter((f) => f.id !== "key").map((f) => `<span class="pm-tab pm-hit ${U.filter === f.id ? "is-on" : ""}" data-act="filter" data-id="${f.id}"><i class="fas ${f.icon}"></i>${esc(f.label)}</span>`).join("");
  return `<div class="pm-win tr-bag tr-float" data-win="bag" style="left:${p.x}px;top:${p.y}px">
    <div class="tr-wbar"><i class="fas fa-grip-vertical tr-grip" title="Drag to move"></i><span class="pm-label">${esc(actor.name)}'s bag</span><span class="pm-sub tr-bagz">${zenitIcon()}${fmt(zOf(actor))} z</span><i class="fas fa-lock tr-pin" title="Stays open until the trade ends"></i></div>
    <div class="tr-bagtools"><label class="tr-search"><i class="fas fa-magnifying-glass"></i><input type="search" id="fud-trade-q" placeholder="Search items" value="${esc(U.search)}" aria-label="Search items by name" autocomplete="off"></label>
      <div class="tr-modes" role="group" aria-label="Bag view"><button type="button" class="pm-btn pm-hit ${grid ? "is-on" : ""}" data-act="mode" data-m="grid" title="Grid" aria-pressed="${grid}"><i class="fas fa-table-cells"></i></button><button type="button" class="pm-btn pm-hit ${grid ? "" : "is-on"}" data-act="mode" data-m="list" title="List" aria-pressed="${!grid}"><i class="fas fa-list"></i></button></div></div>
    <div class="pm-tabs">${tabs}</div>
    <div class="tr-bagbody" data-drop="bag">${bagBody()}</div>
    <div class="pm-hint tr-baghint">Drag to your side or click to offer · Shift+click offers the whole stack · Equipped gear and Key Items stay with you</div></div>`;
}

// ── quantity + zenit boxes ───────────────────────────────────────────────────
function modalHtml() {
  const m = U.modal;
  if (!m || !isOpen()) return "";
  if (m.kind === "qty") {
    const it = myActor()?.items?.get(m.itemId);
    if (!it) return "";
    return `<div class="pm-picker-veil" data-act="mclose"></div><div class="pm-win pm-picker pm-qtybox tr-modal">
      <div class="pm-picker-head"><span class="pm-label">Offer how many ${esc(it.name)}?</span></div>
      <div class="pm-qtyrow"><button type="button" class="pm-btn pm-hit" data-act="qty" data-d="-1">−</button><span class="pm-qtyval">${m.n}</span><span class="pm-sub">/ ${m.max}</span><button type="button" class="pm-btn pm-hit" data-act="qty" data-d="1">+</button></div>
      <div class="pm-pickfoot"><button type="button" class="pm-btn pm-hit" data-act="qtyall">All</button><button type="button" class="pm-btn pm-hit" data-act="mclose">Cancel</button><button type="button" class="pm-btn pm-hit is-go" data-act="qtyok">Offer</button></div></div>`;
  }
  if (m.kind === "zenit") {
    const a = mySide(), b = theirSide(), actor = myActor(), wallet = a.system ? Infinity : zOf(actor);
    const DIG = Math.max(5, String(Number.isFinite(wallet) ? wallet : 99999).length);
    const digits = String(m.n).padStart(DIG, "0").split(""), firstLit = digits.findIndex((d) => d !== "0");
    const dial = digits.map((d, i) => `${i > 0 && (DIG - i) % 3 === 0 ? `<span class="pm-zcomma">,</span>` : ""}<div class="pm-zdig ${i === m.sel ? "is-sel" : ""} ${firstLit !== -1 && i >= firstLit ? "is-lit" : ""}">
      <button type="button" class="pm-hit" data-act="zdig" data-i="${i}" data-d="1" aria-label="Up">▲</button><span>${d}</span><button type="button" class="pm-hit" data-act="zdig" data-i="${i}" data-d="-1" aria-label="Down">▼</button></div>`).join("");
    const theirZ = b.system ? null : zOf(game.actors?.get(b.actorId));
    const pocket = (sd, before, after) => `<div class="pm-zpocket">${portrait(sd.img)}<div style="min-width:0"><div class="pm-zname">${esc(sd.name)}</div><div class="pm-znums">${before == null ? "" : `${zenitIcon()}${fmt(before)} → <b>${fmt(after)}</b> z`}</div></div></div>`;
    return `<div class="pm-picker-veil" data-act="mclose"></div><div class="pm-win pm-picker pm-zbox tr-modal">
      <div class="pm-picker-head"><span class="pm-label">Offer zenit</span></div>
      <div class="pm-zflow">${pocket(a, a.system ? null : wallet, wallet - m.n)}<i class="fas fa-arrow-right pm-zarrow"></i>${pocket(b, theirZ, theirZ + m.n)}</div>
      <div class="pm-zamt is-cursor"><div class="pm-zdigits">${zenitIcon()}${dial}<span class="pm-zunit">&nbsp;z</span></div>
        <div class="pm-zquick"><button type="button" class="pm-btn pm-hit" data-act="zall">All ${kbd("A")}</button><button type="button" class="pm-btn pm-hit" data-act="zclear">Clear</button></div></div>
      <div class="pm-pickfoot"><span class="pm-hint">${a.system ? "The GM side has no wallet" : `Up to ${fmt(wallet)} z, what ${esc(a.name)} carries`}</span>
        <button type="button" class="pm-btn pm-hit" data-act="mclose">Cancel</button><button type="button" class="pm-btn pm-hit is-go" data-act="zok">Offer</button></div></div>`;
  }
  return "";
}

// ── Trade with… picker ───────────────────────────────────────────────────────
function pickerWin() {
  const P = U.picker;
  if (!P) return "";
  const chips = P.mine.map((a) => `<span class="pm-pchip pm-hit ${P.asId === a.id ? "is-on" : ""}" data-act="pas" data-id="${a.id}" title="${esc(a.name)}"><img src="${esc(a.img)}" alt=""></span>`).join("")
    + (P.gmSide ? `<span class="pm-pchip pm-hit is-gm ${P.asId === null ? "is-on" : ""}" data-act="pas" data-id="" title="GM side (gives from the world)">${ICON_GM}</span>` : "");
  const asName = P.asId === null ? "GM side" : P.mine.find((a) => a.id === P.asId)?.name ?? "";
  const rows = P.people.map((p, i) => `<div class="pm-pick pm-hit ${P.cursor === i ? "is-cursor" : ""} ${p.online ? "" : "is-locked"}" data-act="pask" data-i="${i}">
      ${portrait(p.actors[0]?.img)}<span>${esc(p.actors.map((a) => a.name).join(", "))}</span><span class="pm-why">${p.online ? esc(p.player) : "Offline"}</span></div>`).join("");
  return `<div class="pm-picker-veil" data-act="pclose"></div><div class="pm-win pm-picker tr-pickwin">
    <div class="pm-picker-head"><span class="pm-label">Trade with…</span></div>
    ${chips ? `<div class="tr-as"><span class="pm-sub">Trade as</span>${chips}<span class="pm-sub">${esc(asName)}</span></div>` : ""}
    <div class="pm-picker-list">${rows || `<div class="pm-empty">Nobody else has a character in the party.</div>`}</div>
    <div class="pm-pickfoot"><span class="pm-hint">↑↓ choose · Enter ask · Esc cancel</span><button type="button" class="pm-btn pm-hit" data-act="pclose">Cancel</button></div></div>`;
}
export async function openPicker() {
  ensureRoot();
  if (U.view || U.wait) { play(SND.buzz, 0.5); note(reasonText("you-busy"), "fa-circle-xmark"); return; }
  const c = await trade.candidates(me());
  if (!c.mine.length && !c.gmSide) { play(SND.buzz, 0.5); note(reasonText("no-character"), "fa-circle-xmark"); return; }
  const own = c.mine.find((a) => a.id === me().character?.id) ?? c.mine[0];
  U.picker = { ...c, asId: me().isGM && !own ? null : own?.id ?? null, cursor: Math.max(0, c.people.findIndex((p) => p.online)) };
  play(SND.ok); renderPart("picker");
}
async function pickerAsk(i) {
  const P = U.picker, p = P?.people?.[i];
  if (!p) return;
  if (!p.online) { play(SND.buzz, 0.5); note(reasonText("target-offline"), "fa-circle-xmark"); return; }
  U.picker = null; renderPart("picker");
  const r = await ask(trade.start(p.userId, P.asId));
  if (r?.ok) play(SND.ok);
}

// ── request (to me) and waiting (mine) card ──────────────────────────────────
function ring(since) {
  const left = Math.max(0, Math.ceil((REQUEST_MS - (Date.now() - since)) / 1000)), frac = left / (REQUEST_MS / 1000);
  return `<svg class="tr-ring" viewBox="0 0 36 36" aria-label="${left} seconds left"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" class="on" stroke-dasharray="${(94.25 * frac).toFixed(1)} 95"/><text x="18" y="22">${left}</text></svg>`;
}
function reqCard() {
  if (U.req) {
    const v = U.req.view, a = v.sides.a, mine = U.req.mine;
    const chips = mine.length > 1 ? `<div class="tr-as"><span class="pm-sub">Trade as</span>${mine.map((x) => `<span class="pm-pchip pm-hit ${U.req.asId === x.id ? "is-on" : ""}" data-act="ras" data-id="${x.id}" title="${esc(x.name)}"><img src="${esc(x.img)}" alt=""></span>`).join("")}</div>` : "";
    const asName = U.req.asId === null ? "the GM side" : `your ${mine.find((x) => x.id === U.req.asId)?.name ?? "character"}`;
    return `<div class="pm-win tr-req">${portrait(a.img, "tr-pp")}<div class="tr-reqb"><span class="pm-label">Trade request</span><div class="pm-name">${esc(a.name)} wants to trade</div>
      <div class="pm-sub">${esc(a.system ? "The GM" : a.player)}, with ${esc(asName)}</div>${chips}
      <div class="tr-reqbtn"><button type="button" class="pm-btn pm-hit" data-act="rno">Decline ${kbd("X")}</button><button type="button" class="pm-btn pm-hit is-go" data-act="ryes">Open trade ${kbd("Z")}</button></div></div>${ring(U.req.since)}</div>`;
  }
  if (U.wait) {
    const b = U.wait.view.sides.b;
    return `<div class="pm-win tr-req"><div class="tr-reqb"><span class="pm-label">Trade request sent</span><div class="pm-name">Waiting for ${esc(b.player)}…</div>
      <div class="tr-reqbtn"><button type="button" class="pm-btn pm-hit" data-act="withdraw">Withdraw</button></div></div>${ring(U.wait.since)}</div>`;
  }
  return "";
}

// ── Trade complete ───────────────────────────────────────────────────────────
function doneBox() {
  const d = U.done;
  if (!d) return "";
  const v = d.view;
  const list = (k) => {
    const rows = (v.moved?.[k] ?? []).map((m) => m.zenit
      ? `<li><img src="${ZENIT_ICON}" alt=""><span>Zenit</span><b>${fmt(m.zenit)} z</b></li>`
      : `<li><img src="${esc(m.img || "icons/svg/item-bag.svg")}" alt=""><span>${esc(m.name)}${m.bag ? " <em>(extra to the Party Bag)</em>" : ""}</span><b>×${m.qty}</b></li>`);
    return rows.length ? `<ul class="tr-rlist">${rows.join("")}</ul>` : `<div class="tr-none">Nothing</div>`;
  };
  const head = (k) => `<div class="tr-rhead">${portrait(v.sides[k].img)}<b>${esc(v.sides[k].name)} received</b></div>`;
  const o = other(d.side), fail = v.failed?.length ? `<p class="tr-rnote" style="color:#8b0000;font-weight:700">Did not move: ${v.failed.map(esc).join(", ")}. The GM has been told.</p>` : "";
  return `<div class="pm-picker-veil" data-act="dclose"></div><div class="pm-win pm-picker tr-modal tr-done"><div class="pm-picker-head"><span class="pm-label"><i class="fas fa-circle-check"></i> Trade complete</span></div>
    <div class="tr-rcols"><div>${head(d.side)}${list(d.side)}</div><div>${head(o)}${list(o)}</div></div>${fail}
    <p class="tr-rnote">A copy is in your chat (only you, ${esc(v.sides[o].system ? "the GM" : `${v.sides[o].player}`)} and the GM see it).</p>
    <div class="pm-pickfoot"><button type="button" class="pm-btn pm-hit is-go" data-act="dclose">Close</button></div></div>`;
}

// ── session updates from the host ────────────────────────────────────────────
function endText(v, side) {
  const o = v.sides[other(side)], who = o.system ? "The GM" : o.player || o.name;
  const r = v.reason;
  if (r === "battle") return ["A battle started. The trade was cancelled; nothing changed hands.", "fa-swords"];
  if (r === "declined") return side === "a" ? [`${who} declined the trade.`, "fa-circle-xmark"] : null;
  if (r === "no-answer") return side === "a" ? [`No answer from ${who}. The request was withdrawn.`, "fa-hourglass-end"] : [`The trade request from ${v.sides.a.name} expired.`, "fa-hourglass-end"];
  if (r === `left-${other(side)}`) return [`${who} left. The trade was cancelled; nothing changed hands.`, "fa-circle-xmark"];
  if (r === `cancelled-by-${other(side)}`) return [v.state === "cancelled" && !v.sides.b.actorId && !v.sides.b.system ? `${who} withdrew the trade request.` : `${who} closed the trade. Nothing changed hands.`, "fa-circle-xmark"];
  return null;
}
function spotChanges(v) {
  const p = U.prev, o = other(U.side);
  if (!p || p.id !== v.id || v.changedBy !== o) return;
  const before = new Map(p.offers[o].map((x) => [x.itemId, x.qty]));
  for (const x of v.offers[o]) if (before.get(x.itemId) !== x.qty) flash(o + x.itemId);
  if (p.zenit[o] !== v.zenit[o]) flash(o + "z");
  U.lockUntil = Date.now() + LOCK_MS;
  startTicker();
}
function flash(key) { U.fresh[key] = true; setTimeout(() => { delete U.fresh[key]; if (isOpen()) renderPart("win"); }, 3200); }
function startTicker() {
  clearInterval(U.ticker);
  U.ticker = setInterval(() => {
    if (U.req || U.wait) renderPart("req");
    if (isOpen()) renderPart("win");
    if (!U.req && !U.wait && !locked()) { clearInterval(U.ticker); U.ticker = null; if (isOpen()) renderPart("win"); }
  }, 250);
}

async function onState(v) {
  if (!v?.id) return;
  ensureRoot();
  const side = v.sides?.a?.userId === me().id ? "a" : v.sides?.b?.userId === me().id ? "b" : null;
  if (!side) return;
  if (v.state === "asking") {
    if (side === "a") U.wait = { view: v, since: Date.now() };
    else {
      const c = await trade.candidates(me());
      const own = c.mine.find((x) => x.id === me().character?.id) ?? c.mine[0];
      U.req = { view: v, since: Date.now(), mine: c.mine, asId: own?.id ?? (me().isGM ? null : null) };
      play(SND.ok);
    }
    startTicker(); renderPart("req");
    return;
  }
  if (U.req?.view.id === v.id) U.req = null;
  if (U.wait?.view.id === v.id) U.wait = null;
  if (v.state === "open" || v.state === "settling") {
    const first = !U.view || U.view.id !== v.id;
    U.prev = first ? null : U.view;
    U.view = v; U.side = side;
    if (first) { U.roster = await getPartyRoster(); U.filter = "all"; U.search = ""; U.modal = null; play(SND.ok); }
    else spotChanges(v);
    if (v.problem?.length) { play(SND.buzz, 0.5); for (const l of v.problem) note(l, "fa-triangle-exclamation"); }
    render();
    return;
  }
  // done / cancelled: both windows close
  const mine = U.view?.id === v.id;
  if (mine || v.state === "cancelled") {
    U.view = null; U.prev = null; U.modal = null; U.lockUntil = 0; hideTip();
  }
  if (v.state === "done") { U.done = { view: v, side }; play(SND.done); }
  else { const t = endText(v, side); if (t) { play(SND.back); note(t[0], t[1]); } }
  render();
}

// ── offering ─────────────────────────────────────────────────────────────────
function offerItem(itemId, all = false) {
  const it = myActor()?.items?.get(itemId);
  if (!it || !isOpen()) return;
  const why = bagRefusal(it);
  if (why) { play(SND.buzz, 0.5); note(why, "fa-lock"); return; }
  const left = quantityOf(it) - offered(it.id);
  if (left <= 0) { play(SND.buzz, 0.5); note(reasonText("none-left"), "fa-circle-info"); return; }
  if (all || left === 1) { ask(trade.add(U.view.id, it.id, all ? left : 1)); play(SND.move, 0.5); return; }
  U.modal = { kind: "qty", itemId: it.id, n: 1, max: left }; play(SND.ok); renderPart("modal");
}
/** A Foundry item drag (sheet, Items sidebar, Item view): offer it if it is mine to give. */
function offerDropped(data) {
  if (data?.type !== "Item" || !data.uuid) return false;
  const doc = docOf(data.uuid);
  if (!doc) return false;
  if (mySide()?.system) {
    if (doc.parent) { play(SND.buzz, 0.5); note("The GM side gives from the Items sidebar.", "fa-circle-info"); return true; }
    ask(trade.add(U.view.id, doc.id, 1)); return true;
  }
  if (doc.parent?.id !== myActor()?.id) { play(SND.buzz, 0.5); note(reasonText("not-yours"), "fa-circle-xmark"); return true; }
  offerItem(doc.id);
  return true;
}

// ── item card on hover ───────────────────────────────────────────────────────
function tipHtml(uuid, where) {
  const doc = docOf(uuid);
  if (!doc) return "";
  const s = itemSummary(doc);
  const facts = s.facts.filter(([k]) => k !== "Type").map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const type = s.facts.find(([k]) => k === "Type")?.[1]?.replace(/ie$/, "y") ?? "";
  const why = where === "bag" ? bagRefusal(doc) : "";
  let carry = "";
  if (where === "theirs" && myActor()) {
    const n = myActor().items.filter((i) => i.name === doc.name).reduce((t, i) => t + quantityOf(i), 0);
    carry = `<div class="tr-tipcarry"><i class="fas fa-bag-shopping"></i>${esc(myActor().name)} carries ${n ? `×${n}` : "none"}</div>`;
  }
  return `<div class="pm-detail-head"><img src="${esc(s.img)}" alt=""><div><div class="pm-detail-name ${rarOf(doc)}">${esc(s.name)}</div><div class="pm-sub">${esc(type)}</div></div></div>
    ${why ? `<div class="tr-tipwhy"><i class="fas fa-lock"></i>${esc(why)}</div>` : ""}<dl class="pm-facts">${facts}</dl>
    <div class="pm-desc">${safeHtml(s.description) || "<p><em>No description.</em></p>"}</div>${carry}`;
}
function hideTip() { U.tipFor = null; const t = U.root?.querySelector(".tr-tip"); if (t) t.hidden = true; }
function showTip(el) {
  const tip = U.root.querySelector(".tr-tip"), html = tipHtml(el.dataset.tip, el.dataset.tside);
  if (!html) { hideTip(); return; }
  tip.innerHTML = html; tip.hidden = false;
  const r = el.getBoundingClientRect(), w = SIZE.tip, h = tip.offsetHeight;
  const x = r.right + 12 + w > window.innerWidth - 10 ? r.left - w - 12 : r.right + 12;
  tip.style.left = Math.max(4, x) + "px";
  tip.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, r.top - 8)) + "px";
}

// ── events ───────────────────────────────────────────────────────────────────
function wire(root) {
  root.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const a = el.dataset.act, v = U.view, m = U.modal;
    if (a === "bag") offerItem(el.dataset.id, e.shiftKey);
    else if (a === "takeback") { ask(trade.remove(v.id, el.dataset.id)); play(SND.back, 0.5); hideTip(); }
    else if (a === "filter") { U.filter = el.dataset.id; play(SND.move, 0.5); renderPart("bag"); }
    else if (a === "mode") { U.bagMode = el.dataset.m; try { localStorage.setItem(MODE_KEY, U.bagMode); } catch { /* */ } renderPart("bag"); }
    else if (a === "ready") { ask(trade.ready(v.id, v.rev)); play(SND.ok); }
    else if (a === "cancel") { ask(trade.cancel(v.id)); play(SND.back); }
    else if (a === "zopen") openZenit();
    else if (a === "zdig") zStep(Number(el.dataset.i), Number(el.dataset.d));
    else if (a === "zall") { m.n = zMax(); renderPart("modal"); }
    else if (a === "zclear") { m.n = 0; renderPart("modal"); }
    else if (a === "zok") { const n = m.n; U.modal = null; renderPart("modal"); ask(trade.zenit(v.id, n)); play(SND.ok); }
    else if (a === "qty") { m.n = Math.max(1, Math.min(m.max, m.n + Number(el.dataset.d))); play(SND.move, 0.5); renderPart("modal"); }
    else if (a === "qtyall") { m.n = m.max; renderPart("modal"); }
    else if (a === "qtyok") { const { itemId, n } = m; U.modal = null; renderPart("modal"); ask(trade.add(v.id, itemId, n)); play(SND.ok); }
    else if (a === "mclose") { U.modal = null; play(SND.back); renderPart("modal"); }
    else if (a === "pas") { U.picker.asId = el.dataset.id || null; play(SND.move, 0.5); renderPart("picker"); }
    else if (a === "pask") pickerAsk(Number(el.dataset.i));
    else if (a === "pclose") { U.picker = null; play(SND.back); renderPart("picker"); }
    else if (a === "ras") { U.req.asId = el.dataset.id; play(SND.move, 0.5); renderPart("req"); }
    else if (a === "ryes") answer(true);
    else if (a === "rno") answer(false);
    else if (a === "withdraw") { const id = U.wait?.view.id; if (id) ask(trade.cancel(id)); }
    else if (a === "dclose") { U.done = null; play(SND.back); renderPart("done"); }
  });
  root.addEventListener("contextmenu", (e) => {
    const r = e.target.closest('[data-act="takeback"]');
    if (!r || !U.view) return;
    e.preventDefault(); ask(trade.remove(U.view.id, r.dataset.id)); play(SND.back, 0.5); hideTip();
  });
  root.addEventListener("input", (e) => {
    if (e.target.id !== "fud-trade-q") return;
    U.search = e.target.value; renderPart("bag");
  });
  // item card
  root.addEventListener("mouseover", (e) => {
    const r = e.target.closest("[data-tip]");
    if (!r || !r.dataset.tip) { hideTip(); return; }
    if (r === U.tipFor || U.drag) return;
    U.tipFor = r; showTip(r);
  });
  root.addEventListener("mouseleave", hideTip, true);
  // drag and drop: bag → my side offers, my side → bag takes back; Foundry item drags too
  root.addEventListener("dragstart", (e) => {
    const el = e.target.closest?.("[data-drag]");
    if (!el) return;
    U.drag = { from: el.dataset.drag, id: el.dataset.id }; hideTip();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", JSON.stringify({ type: "fuTrade", from: U.drag.from, id: U.drag.id }));
    const img = el.querySelector("img"); if (img) e.dataTransfer.setDragImage(img, 20, 20);
    root.classList.add("from-" + U.drag.from);
  });
  const endDrag = () => { U.drag = null; root.classList.remove("from-bag", "from-mine"); root.querySelectorAll(".is-over").forEach((n) => n.classList.remove("is-over")); };
  document.addEventListener("dragend", endDrag, true);          // the source may be re-rendered away before dragend
  document.addEventListener("drop", () => setTimeout(endDrag), true);
  const zoneOf = (e) => {
    const z = e.target.closest?.("[data-drop]");
    if (!z) return null;
    if (z.dataset.drop === "bag") return U.drag?.from === "mine" ? z : null;
    return U.drag ? (U.drag.from === "bag" ? z : null) : z;    // a drag from outside (sheet, sidebar)
  };
  root.addEventListener("dragover", (e) => { const z = zoneOf(e); if (!z) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; z.classList.add("is-over"); });
  root.addEventListener("dragleave", (e) => { const z = e.target.closest?.("[data-drop]"); if (z && !z.contains(e.relatedTarget)) z.classList.remove("is-over"); });
  root.addEventListener("drop", (e) => {
    const z = zoneOf(e);
    if (!z || !U.view) return;
    e.preventDefault(); e.stopPropagation();
    const d = U.drag;
    if (z.dataset.drop === "bag") { ask(trade.remove(U.view.id, d.id)); play(SND.back, 0.5); return; }
    if (d) { offerItem(d.id, e.shiftKey); return; }
    let data = null;
    try { data = JSON.parse(e.dataTransfer.getData("text/plain")); } catch { data = null; }
    offerDropped(data);
  });
  // moving a window by its title strip
  let mv = null;
  root.addEventListener("pointerdown", (e) => {
    const bar = e.target.closest(".tr-float .tr-wbar");
    if (!bar || e.target.closest("button,input")) return;
    const w = bar.closest(".tr-float");
    mv = { w, key: w.dataset.win, sx: e.clientX, sy: e.clientY, x: parseFloat(w.style.left) || 0, y: parseFloat(w.style.top) || 0 };
    bar.setPointerCapture(e.pointerId); hideTip(); e.preventDefault();
  });
  root.addEventListener("pointermove", (e) => {
    if (!mv) return;
    const p = clampPos({ x: mv.x + e.clientX - mv.sx, y: mv.y + e.clientY - mv.sy }, mv.w.offsetWidth);
    mv.w.style.left = p.x + "px"; mv.w.style.top = p.y + "px"; mv.p = p;
  });
  root.addEventListener("pointerup", () => { if (mv?.p) savePos(mv.key, mv.p); mv = null; });
}

function zMax() { const a = mySide(); return a?.system ? 99999 : zOf(myActor()); }
function openZenit() {
  if (!isOpen() || U.view.state === "settling") return;
  const DIG = Math.max(5, String(zMax()).length);
  U.modal = { kind: "zenit", n: Math.min(U.view.zenit[U.side] ?? 0, zMax()), sel: DIG - 3 };
  play(SND.ok); renderPart("modal");
}
function zStep(i, d) {
  const m = U.modal, DIG = Math.max(5, String(zMax()).length), place = 10 ** (DIG - 1 - i);
  const n = m.n + d * place;
  m.sel = i;
  if (n < 0 || n > zMax()) { play(SND.buzz, 0.4); renderPart("modal"); return; }
  m.n = n; play(SND.move, 0.5); renderPart("modal");
}
async function answer(yes) {
  const r = U.req;
  if (!r) return;
  U.req = null; renderPart("req");
  await ask(trade.answer(r.view.id, yes, yes ? r.asId : null));
}

// keys while a trade window, card, picker or box is up (never while typing)
function onKey(e) {
  if (!U.root?.isConnected) return;
  const t = e.target;
  if (t?.closest?.("input, textarea, [contenteditable='true']") && t.id !== "fud-trade-q") return;
  const k = e.key.toLowerCase();
  const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (t?.id === "fud-trade-q") { if (k === "escape") { take(); U.search = ""; t.value = ""; t.blur(); renderPart("bag"); } return; }
  if (U.done) { if (k === "escape" || k === "enter") { take(); U.done = null; renderPart("done"); } return; }
  if (U.modal) {
    if (k === "escape") { take(); U.modal = null; renderPart("modal"); }
    else if (k === "enter") { take(); U.root.querySelector(U.modal.kind === "zenit" ? '[data-act="zok"]' : '[data-act="qtyok"]')?.click(); }
    else if (U.modal.kind === "zenit" && k === "a") { take(); U.modal.n = zMax(); renderPart("modal"); }
    return;
  }
  if (U.picker) {
    const n = U.picker.people.length;
    if (k === "escape") { take(); U.picker = null; renderPart("picker"); }
    else if (k === "arrowdown" || k === "arrowup") { take(); if (n) { U.picker.cursor = (U.picker.cursor + (k === "arrowdown" ? 1 : n - 1)) % n; play(SND.move, 0.5); renderPart("picker"); } }
    else if (k === "enter" || k === "z") { take(); pickerAsk(U.picker.cursor); }
    return;
  }
  if (U.req && !U.view) { if (k === "z") { take(); answer(true); } else if (k === "x") { take(); answer(false); } return; }
  if (!isOpen()) return;
  if (k === "escape") { take(); ask(trade.cancel(U.view.id)); }
  else if (k === "g") { take(); openZenit(); }
  else if (k === "r") { take(); if (!U.view.ready[U.side] && !locked()) U.root.querySelector('[data-act="ready"]')?.click(); }
}

// ── boot ─────────────────────────────────────────────────────────────────────
Hooks.once("ready", () => {
  try { U.bagMode = localStorage.getItem(MODE_KEY) === "list" ? "list" : "grid"; } catch { /* */ }
  if (!document.getElementById("fud-trade-receipt-style")) {
    const st = document.createElement("style"); st.id = "fud-trade-receipt-style"; st.textContent = receiptCss(); document.head.appendChild(st);
  }
  Hooks.on("fuTradeState", (v) => { onState(v).catch((e) => console.error("[Trade] UI", e)); });
  // the bag follows the live actor (an item used, zenit spent elsewhere)
  const refresh = (doc) => { const a = myActor(); if (!a || !isOpen()) return; const owner = doc?.documentName === "Actor" ? doc : doc?.parent; if (owner?.id === a.id) { renderPart("bag"); renderPart("win"); } };
  for (const h of ["createItem", "updateItem", "deleteItem", "updateActor"]) Hooks.on(h, refresh);
  window.addEventListener("keydown", onKey, true);
  trade.openPicker = openPicker;
  globalThis.FUCompanion ??= {}; globalThis.FUCompanion.api ??= {};
  globalThis.FUCompanion.api.trade = trade;
  // the chat-bar button and old macros call this
  window["oni.TradeStartTrade"] = { startTrade: openPicker };
});

/** Runner access. */
export const _ui = { U, render, onState, openPicker, offerItem, offerDropped, tipHtml };
