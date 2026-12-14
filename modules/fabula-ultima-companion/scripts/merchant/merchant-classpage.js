/**
 * Merchant — the Party Menu class page (decision me-tp).
 *   Trade        the Trade Points pips, the recent gains / spends, and (GM view) Real Treasure + a TP fix.
 *   Find         Winds of Trade: a material or rare item worth level × 30 z or less; the GM approves; 2 TP.
 *   Someone      Winds of Trade: describe an NPC nearby and how you met; the GM approves; 2 TP.
 *   Settlements  For a Better Future: prosperity per settlement and what it unlocks.
 * Writes go through the GM op socket (merchant-store.js). Only the character's owner (or the GM) can spend.
 */
import * as R from "./merchant-rules.js";
import { stateOf, capFor, tpOf, skillsOf, skillItem, levelOf, isMerchant, op } from "./merchant-store.js";
import { registerClassPage } from "../shared/class-pages.js";

const WHY = { rest: "Rest (Winds of Trade)", start: "First learned", treasure: "Real Treasure" };

function tabsOf(actor) {
  const sk = skillsOf(actor), st = stateOf(actor);
  const t = [{ id: "trade", label: "Trade Points" }, { id: "find", label: "Find an item" }, { id: "someone", label: "Know someone" }];
  if (sk.future || Object.keys(st.towns).length) t.push({ id: "towns", label: "Settlements" });
  return t;
}

function pips(tp, cap) {
  return `<div class="mc-pips">${Array.from({ length: cap }, (_, i) => `<i class="${i < tp ? "on" : ""}"></i>`).join("")}</div>`;
}

function tradeLeft(api) {
  const { actor, esc } = api;
  const st = stateOf(actor), tp = tpOf(actor), cap = capFor(actor), sk = skillsOf(actor);
  const rows = st.log.slice().reverse().map((l) => `<div class="pm-skill"><span class="pm-skill-name">${esc(WHY[l.why] ?? l.why ?? "")}</span><b class="mc-d ${l.d >= 0 ? "up" : "down"}">${l.d >= 0 ? "+" : ""}${l.d}</b></div>`).join("");
  return `<div class="mc-head"><span class="pm-label">Trade Points</span>${pips(tp, cap)}<b class="mc-n">${tp} / ${cap}</b></div>
    <div class="pm-sub">Cap = Winds of Trade SL ${sk.winds} + 3.</div>
    <div class="pm-section"><span>Recent</span><b>${st.log.length}</b></div>
    <div class="mc-list">${rows || `<div class="pm-empty">Nothing yet.</div>`}</div>`;
}
function tradeRight(api) {
  const { actor, esc } = api;
  const sk = skillsOf(actor), st = stateOf(actor), img = skillItem(actor, "winds")?.img ?? "";
  const line = (k, txt) => (sk[k] ? `<li><b>${esc(skillItem(actor, k)?.name ?? "")}${k === "future" || k === "nap" ? "" : ` SL ${sk[k]}`}</b>: ${txt}</li>` : "");
  const gm = game.user?.isGM ? `<div class="pm-section"><span>GM</span><b></b></div>
      <div class="row">${sk.treasure ? `<button type="button" class="pm-btn pm-hit" data-action="mc-treasure" ${st.treasureUsed ? "disabled" : ""}>Real Treasure +${sk.treasure + 1}</button>` : ""}
      <button type="button" class="pm-btn pm-hit" data-action="mc-tp" data-d="-1">TP −1</button><button type="button" class="pm-btn pm-hit" data-action="mc-tp" data-d="1">TP +1</button></div>
      ${sk.treasure ? `<p class="pm-sub">${st.treasureUsed ? "Real Treasure was used this session. Start Session makes it ready again." : "Once per session, when they help someone defeat greed, improve their life, or coexist."}</p>` : ""}` : "";
  return `<div class="pm-detail-head">${img ? `<img src="${esc(img)}" alt="">` : ""}<div><div class="pm-detail-name">Trade Points</div><div class="pm-sub">Spent on Merchant skills</div></div></div>
    <div class="mc-detail"><ul class="mc-ul">
      ${line("winds", `+${sk.winds + 1} after a rest where trade is possible. Spend 2 to find an item or know someone.`)}
      ${line("heard", `after an examine check, 1 TP for +${R.heardBonus(sk.heard)}.`)}
      ${line("stock", `a PC spends ${sk.stock + 2} IP or fewer: 1 TP instead.`)}
      ${line("treasure", `+${sk.treasure + 1} once per session (the GM decides).`)}
      ${line("future", "TP can pay Fabula Points (not Alter Story). A gain of 2+ can be donated to a settlement.")}
    </ul>${gm}</div>`;
}

function findLeft(api) {
  const { actor, esc } = api;
  const list = globalThis.FUCompanion?.api?.merchant?.findableItems?.(actor) ?? [];
  const sel = api.pv.find ?? list[0]?.id ?? null;
  api.pv.find = sel;
  return `<div class="pm-section"><span>Worth ${R.findBudget(levelOf(actor))} z or less</span><b>${list.length}</b></div>
    <div class="mc-list">${list.map((i) => `<div class="pm-skill pm-hit${i.id === sel ? " is-sel is-cursor" : ""}" data-action="mc-sel" data-id="${esc(i.id)}"><img src="${esc(i.img)}" alt=""><span class="pm-skill-name">${esc(i.name)}</span><span class="pm-sub">${Number(i.system?.props?.item_cost) || 0} z</span></div>`).join("") || `<div class="pm-empty">Nothing in reach.</div>`}</div>`;
}
function findRight(api) {
  const { actor, esc, kbd } = api;
  const item = game.items.get(api.pv.find ?? "");
  if (!item) return `<div class="pm-empty">Pick an item.</div>`;
  const p = item.system?.props ?? {}, can = actor.isOwner && tpOf(actor) >= 2;
  return `<div class="pm-detail-head"><img src="${esc(item.img)}" alt=""><div><div class="pm-detail-name">${esc(item.name)}</div><div class="pm-sub">${esc(p.item_type ?? "")} · ${esc(p.item_rarity ?? "")} · ${Number(p.item_cost) || 0} z</div></div></div>
    <div class="mc-detail"><p>Out of a conflict, you turn up this item through your trade contacts. The GM approves it.</p>
    <div class="row"><button type="button" class="pm-btn pm-hit" data-action="mc-find" ${can ? "" : "disabled"}>Ask the GM (2 TP) ${kbd("Enter")}</button></div>
    ${tpOf(actor) < 2 ? `<p class="pm-sub">You need 2 Trade Points.</p>` : ""}</div>`;
}

function someoneLeft(api) {
  return `<div class="pm-section"><span>Know someone</span><b></b></div><div class="mc-detail"><p>Out of a conflict, create an NPC who lives nearby: their job, and how you met. The GM then says what they want for their help.</p></div>`;
}
function someoneRight(api) {
  const { actor, esc } = api;
  const can = actor.isOwner && tpOf(actor) >= 2;
  return `<div class="mc-detail"><span class="pm-label">Who, and how you met</span>
    <textarea class="pm-search mc-note" rows="5" maxlength="600" ${actor.isOwner ? "" : "disabled"}>${esc(api.pv.note ?? "")}</textarea>
    <div class="row"><button type="button" class="pm-btn pm-hit" data-action="mc-know" ${can ? "" : "disabled"}>Send to the GM (2 TP)</button></div>
    ${tpOf(actor) < 2 ? `<p class="pm-sub">You need 2 Trade Points.</p>` : ""}</div>`;
}

function townsLeft(api) {
  const { actor, esc } = api;
  const towns = Object.entries(stateOf(actor).towns).sort((a, b) => b[1].prosperity - a[1].prosperity);
  const sel = api.pv.town ?? towns[0]?.[0] ?? null;
  api.pv.town = sel;
  return `<div class="pm-section"><span>Settlements</span><b>${towns.length}</b></div>
    <div class="mc-list">${towns.map(([k, t]) => `<div class="pm-skill pm-hit${k === sel ? " is-sel is-cursor" : ""}" data-action="mc-town" data-id="${esc(k)}"><span class="pm-skill-name">${esc(t.name)}</span><b class="mc-n">${t.prosperity}</b></div>`).join("") || `<div class="pm-empty">No donations yet. When you gain 2 or more Trade Points, you can donate them.</div>`}</div>`;
}
function townsRight(api) {
  const { actor, esc } = api;
  const t = stateOf(actor).towns[api.pv.town ?? ""];
  if (!t) return `<div class="pm-empty">Pick a settlement.</div>`;
  const gm = game.user?.isGM ? `<div class="row"><button type="button" class="pm-btn pm-hit" data-action="mc-pros" data-d="-1">−1</button><button type="button" class="pm-btn pm-hit" data-action="mc-pros" data-d="1">+1</button></div>` : "";
  return `<div class="pm-detail-head"><div><div class="pm-detail-name">${esc(t.name)}</div><div class="pm-sub">Prosperity ${t.prosperity}</div></div></div>
    <div class="mc-detail"><ul class="mc-ul">${R.PERK_TEXT.map(([n, txt]) => `<li class="${t.prosperity >= n ? "on" : "off"}"><b>${n}+</b> ${esc(txt)}</li>`).join("")}</ul>
    <p class="pm-sub">Shop and inn prices in this area follow it on their own. Travel dice and Villains are the GM's call.</p>${gm}</div>`;
}

async function run(api, fn, okMsg) {
  api.busy(true);
  let res;
  try { res = await fn(); } finally { api.busy(false); }
  if (!res?.ok) {
    api.play(api.SND.buzz, 0.5);
    api.toast({ short: "Not enough Trade Points.", denied: "The GM said not now.", already: "Already used this session.", timeout: "No GM answered. A GM must be online.", "not-owner": "Only this character's player or the GM can do that." }[res?.reason] ?? `Could not do that (${res?.reason ?? "unknown"}).`);
  } else { api.play(api.SND.ok, 0.5); if (okMsg) api.toast(typeof okMsg === "function" ? okMsg(res) : okMsg); }
  api.render();
  return res;
}

const CSS = `
.fu-cls-merchant .mc-head { display: flex; align-items: center; gap: 10px; margin: 4px 0 2px; }
.fu-cls-merchant .mc-pips { display: flex; gap: 5px; }
.fu-cls-merchant .mc-pips i { width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box; border: 2px solid rgba(122,106,85,.55); background: rgba(255,255,255,.35); }
.fu-cls-merchant .mc-pips i.on { border-color: #b8862a; background: radial-gradient(circle at 35% 35%, #fff3b8, #f0c24a 45%, #b8862a); box-shadow: 0 0 6px rgba(240,194,74,.7); animation: mcIn .45s ease-out; }
.fu-cls-merchant .mc-n { font-weight: 800; font-variant-numeric: tabular-nums; margin-left: auto; }
.fu-cls-merchant .mc-list { display: grid; gap: 3px; max-height: 420px; overflow: auto; }
.fu-cls-merchant .mc-list .pm-skill img { width: 24px; height: 24px; object-fit: contain; }
.fu-cls-merchant .mc-d.up { color: #2f7a3a; } .fu-cls-merchant .mc-d.down { color: #9a3a2a; }
.fu-cls-merchant .mc-detail { display: grid; gap: 8px; }
.fu-cls-merchant .mc-detail .row { display: flex; gap: 6px; flex-wrap: wrap; }
.fu-cls-merchant .mc-ul { margin: 0; padding-left: 18px; display: grid; gap: 4px; }
.fu-cls-merchant .mc-ul li.off { opacity: .45; }
.fu-cls-merchant .mc-note { width: 100%; box-sizing: border-box; resize: vertical; min-height: 90px; }
@keyframes mcIn { 0% { transform: scale(.4); } 55% { transform: scale(1.2, .85); } 80% { transform: scale(.94, 1.06); } 100% { transform: none; } }
@media (prefers-reduced-motion: reduce) { .fu-cls-merchant * { animation: none !important; } }
`;

registerClassPage({
  id: "merchant",
  label: "Merchant",
  css: CSS,
  applies: (actor) => isMerchant(actor),
  tabs: (actor) => tabsOf(actor),
  enter(api) { api.pv.find = null; api.pv.town = null; api.pv.note = ""; },
  detailKey: (api) => `${api.pv.find ?? ""}|${api.pv.town ?? ""}`,
  left(api) {
    if (api.tab === "find") return findLeft(api);
    if (api.tab === "someone") return someoneLeft(api);
    if (api.tab === "towns") return townsLeft(api);
    return tradeLeft(api);
  },
  right(api) {
    if (api.tab === "find") return findRight(api);
    if (api.tab === "someone") return someoneRight(api);
    if (api.tab === "towns") return townsRight(api);
    return tradeRight(api);
  },
  actions(api) {
    if (api.tab === "find" && api.actor.isOwner && api.pv.find) return [{ key: "Enter", label: "Ask the GM", icon: "fa-coins" }];
    return [];
  },
  input(api, ev) { if (ev.target?.classList?.contains("mc-note")) api.pv.note = ev.target.value; },
  key(api, k, ev) {
    if (ev?.target?.classList?.contains("mc-note")) return k !== "Escape";
    if (api.tab === "find" && (k === "ArrowUp" || k === "ArrowDown")) {
      const list = globalThis.FUCompanion?.api?.merchant?.findableItems?.(api.actor) ?? [];
      if (!list.length) return true;
      const i = list.findIndex((x) => x.id === api.pv.find);
      api.pv.find = list[(i + (k === "ArrowUp" ? -1 : 1) + list.length) % list.length].id;
      api.play(api.SND.move, 0.4); api.render();
      return true;
    }
    if (api.tab === "find" && k === "Enter") { this.click(api, "mc-find"); return true; }
    return false;
  },
  async click(api, a, el) {
    const M = globalThis.FUCompanion?.api?.merchant;
    const actor = api.actor;
    switch (a) {
      case "mc-sel": api.pv.find = el.dataset.id; api.play(api.SND.move, 0.4); api.render(); return;
      case "mc-town": api.pv.town = el.dataset.id; api.play(api.SND.move, 0.4); api.render(); return;
      case "mc-find": if (api.pv.find && actor.isOwner) await run(api, () => M.findItem(actor, api.pv.find), (r) => `Found: ${r.item}`); return;
      case "mc-know": if (actor.isOwner) { const r = await run(api, () => M.knowSomeone(actor, api.pv.note), "The GM approved. Ask what they want."); if (r?.ok) { api.pv.note = ""; api.render(); } } return;
      case "mc-treasure": await run(api, () => M.realTreasure(actor), (r) => `Real Treasure: +${r.got} TP${r.town ? ` (donated to ${r.town.name})` : ""}`); return;
      case "mc-tp": await run(api, () => op(actor, "setTp", { value: stateOf(actor).tp + Number(el.dataset.d) })); return;
      case "mc-pros": { const t = stateOf(actor).towns[api.pv.town ?? ""]; if (t) await run(api, () => op(actor, "setTown", { town: t.name, value: t.prosperity + Number(el.dataset.d) })); return; }
    }
  },
});

/** Open the Party Menu on this character's Merchant page (the HUD gauge's click). */
export function openClassPage(actor) {
  const open = globalThis.FUCompanion?.api?.partyMenu?.open;
  if (typeof open === "function") return open({ view: "class", actorId: actor?.id });
  return null;
}
