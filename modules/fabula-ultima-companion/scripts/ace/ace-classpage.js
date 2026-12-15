/**
 * Ace of Cards — the Party Menu class page (decision classpage "yes"): Deck (suit ↔ damage type pairing, changeable out
 * of battle; what the deck holds right now) and Sets (the 8 sets with what they need, what they do at your level, the
 * odds a 5-card hand holds them, and last battle's plays).
 */
import * as R from "./ace-rules.js";
import { isAce, stateOf, skillsOf, levelOf, op as storeOp, effectCtx } from "./ace-store.js";
import { registerClassPage } from "../shared/class-pages.js";

const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const iconUrl = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");
const REQ = { monarch: "4 of the same value (no joker) + 1 joker", jackpot: "4 of the same value, no joker", mflush: "4 in a row, all one suit", bflush: "4 in a row",
  full: "3 of a value + 2 of another", triple: "3 of the same value", trouble: "2 of a value + 2 of a value", pair: "2 of the same value" };
const ODDS = { monarch: "0.01%", jackpot: "0.13%", mflush: "2.9%", bflush: "28.5%", full: "3.4%", triple: "24%", trouble: "29.8%", pair: "84.9%" };
// an example hand per set (for "what it does at your level")
const SAMPLE = { monarch: ["D5", "C5", "H5", "S5", "J1"], jackpot: ["D5", "C5", "H5", "S5"], mflush: ["H4", "H5", "H6", "H7"], bflush: ["D4", "C5", "H6", "S7"],
  full: ["D5", "C5", "H5", "S6", "D6"], triple: ["D5", "C5", "H5"], trouble: ["D5", "C5", "H6", "S6"], pair: ["D5", "C5"] };

function lineOf(e) {
  if (!e) return "";
  const el = (x) => R.EL_LABEL[x] ?? x;
  switch (e.kind) {
    case "damage": return e.monarch ? `777 ${el(e.elements[0])} to every enemy (Light if the value is even, Dark if odd). Against a Boss: at most 25% of its max HP.`
      : `${e.amount} ${e.elements.map(el).join(" / ")} damage to ${e.targets === "two" ? "up to 2 enemies" : "every enemy"}${e.ignoreAffinity ? ", ignoring Resistance and Immunity" : ""}.`;
    case "recover": return e.revive ? "777 HP and 777 MP to you and every ally; KO'd allies stand back up." : `You and every ally regain ${e.hp} HP and ${e.mp} MP (with 5s).`;
    case "status": return "Pick 2 of Dazed / Shaken / Slow / Weak: highest card even = you and your allies recover them; odd = every enemy suffers them.";
    case "attack": return `A free attack with your weapon, as one of the pair's types${e.duel ? `; Duel Master with an Arcane or Thrown weapon: +${e.duel.dmg} damage and +${e.duel.mp} MP` : ""}.`;
  }
  return "";
}

function page(api) {
  const a = api.actor, st = stateOf(a), sk = skillsOf(a);
  return { a, st, sk, canEdit: a.isOwner, lv: levelOf(a) };
}
const SUITC = { D: "#2f9b78", C: "#93702a", H: "#cc3f2a", S: "#2f78b8" };

function deckLeft(api, P) {
  const rows = R.SUITS.map((s) => `<button type="button" class="ac-pr${api.pv.sel === s ? " on" : ""}" data-action="ace-sel" data-id="${s}">
    <span class="g" style="color:${SUITC[s]}">${R.GLYPH[s]}</span><b>${R.EL_LABEL[P.st.pairing[s]]}</b><small>7 cards, 1-7</small></button>`).join("");
  return `<div class="fu-cls-ace"><div class="ac-h">Suit pairing</div>${rows}<div class="ac-pr j"><span class="g">★</span><b>Jokers</b><small>2 · any suit and value</small></div></div>`;
}
function deckRight(api, P) {
  const s = api.pv.sel;
  const live = P.st.active ? `<p>In this battle: <b>${P.st.hand.length}</b> in hand, <b>${P.st.deck.length}</b> in the deck, <b>${P.st.discard.length}</b> in the discard pile${P.st.vanguard.length ? `, <b>${P.st.vanguard.length}</b> vanguard${P.st.vanguard.length > 1 ? "s" : ""}` : ""}.</p>` : `<p>Your deck shuffles when a battle starts; you draw 5.</p>`;
  if (!s) return `<div class="fu-cls-ace"><div class="ac-h">Your deck</div>${live}<p>Each suit is tied to a damage type. It decides Magic Flush's type, Double Trouble's and Magic Pair's choices, what your vanguards block, and Forbidden Rite's Resistance.</p><p class="mut">Pick a suit to change its type${P.st.active ? " (after this battle)" : ""}.</p></div>`;
  const opts = R.ELEMENTS.map((e) => `<button type="button" class="ac-el${P.st.pairing[s] === e ? " on" : ""}" data-action="ace-pair" data-id="${s}:${e}" ${P.st.active || !P.canEdit ? "disabled" : ""}>${R.EL_LABEL[e]}</button>`).join("");
  return `<div class="fu-cls-ace"><div class="ac-h"><span style="color:${SUITC[s]}">${R.GLYPH[s]}</span> ${R.EL_LABEL[P.st.pairing[s]]}</div><div class="ac-els">${opts}</div>
    <p class="mut">${P.st.active ? "The pairing is locked during a battle." : "Picking a type another suit has swaps the two."}</p>${live}</div>`;
}
function setsLeft(api, P) {
  const ectx = effectCtx(P.a, P.st);
  const rows = R.ORDER.filter((id) => id !== "monarch" || P.sk.rite).map((id) => {
    const need = { pair: 1, triple: 1, trouble: 2, bflush: 2, mflush: 2, full: 3, jackpot: 2, monarch: 3 }[id];
    const off = (P.sk.magic || 1) < need;
    return `<button type="button" class="ac-pr${api.pv.set === id ? " on" : ""}${off ? " off" : ""}" data-action="ace-set" data-id="${id}"><img src="${iconUrl(R.SET_ICON[id])}" alt=""><b>${R.NAME[id]}</b><small>${ODDS[id]}</small></button>`;
  }).join("");
  void ectx;
  return `<div class="fu-cls-ace"><div class="ac-h">Sets</div>${rows}</div>`;
}
function setsRight(api, P) {
  const id = api.pv.set;
  const log = (P.st.log || []).filter((x) => x.op === "play" && x.set).slice(-6).reverse();
  const last = log.length ? `<div class="ac-h sm">Last battle</div>${log.map((x) => `<div class="ac-log"><img src="${iconUrl(R.SET_ICON[x.set])}" alt=""><b>${R.NAME[x.set]}</b><small>${(x.ids || []).map(R.label).join(" ")}</small></div>`).join("")}` : "";
  if (!id) return `<div class="fu-cls-ace"><div class="ac-h">Magic Cards SL ${P.sk.magic || 1}</div><p>Play up to <b>${R.maxCards(P.sk.magic || 1)}</b> cards: 5 MP each, at least 10. Set damage needs no check, so it can't miss or crit.</p>${last}</div>`;
  const m = R.detect(SAMPLE[id], { rite: true }).find((x) => x.id === id);
  const e = m ? R.effectOf(m, effectCtx(P.a, P.st)) : null;
  const need = { pair: 2, triple: 3, trouble: 4, bflush: 4, mflush: 4, full: 5, jackpot: 4, monarch: 5 }[id];
  return `<div class="fu-cls-ace"><div class="ac-h"><img src="${iconUrl(R.SET_ICON[id])}" alt=""> ${R.NAME[id]}</div><p><b>Needs:</b> ${REQ[id]} (${need} cards, ${R.mpCost(need)} MP).</p>
    <p><b>Does</b> (e.g. ${SAMPLE[id].map(R.label).join(" ")}): ${lineOf(e)}</p><p class="mut">A 5-card hand holds it ${ODDS[id]} of the time.</p>${last}</div>`;
}

const CSS = `
.fu-cls-ace { display: grid; gap: 6px; }
.fu-cls-ace .ac-h { font: 800 14px var(--pm-ui, Inter, sans-serif); display: flex; align-items: center; gap: 6px; }
.fu-cls-ace .ac-h.sm { font-size: 12px; margin-top: 6px; }
.fu-cls-ace .ac-h img, .fu-cls-ace .ac-pr img, .fu-cls-ace .ac-log img { width: 24px; height: 24px; border-radius: 5px; }
.fu-cls-ace .ac-pr { display: grid; grid-template-columns: 28px 1fr auto; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; text-align: left; border: 1px solid transparent; background: rgba(255,255,255,.4); }
.fu-cls-ace .ac-pr.on { border-color: #c99a3c; background: rgba(201,154,60,.18); }
.fu-cls-ace .ac-pr.off { opacity: .55; }
.fu-cls-ace .ac-pr .g { font: 900 20px sans-serif; text-align: center; }
.fu-cls-ace .ac-pr.j .g { color: #c99a3c; }
.fu-cls-ace .ac-pr small { opacity: .7; }
.fu-cls-ace .ac-els { display: flex; gap: 6px; flex-wrap: wrap; }
.fu-cls-ace .ac-el { padding: 6px 12px; border-radius: 8px; border: 1px solid rgba(122,106,85,.5); background: rgba(255,255,255,.5); font-weight: 700; }
.fu-cls-ace .ac-el.on { border-color: #c99a3c; background: linear-gradient(#f3dc94, #c99a3c); }
.fu-cls-ace .ac-el:active:not([disabled]) { transform: scale(1.08,.9); }
.fu-cls-ace .ac-log { display: grid; grid-template-columns: 24px auto 1fr; gap: 6px; align-items: center; }
.fu-cls-ace .mut { opacity: .7; font-size: 12px; }
`;

registerClassPage({
  id: "ace",
  label: "Ace of Cards",
  css: CSS,
  applies: (actor) => actor?.type === "character" && isAce(actor),
  tabs: () => [{ id: "deck", label: "Deck" }, { id: "sets", label: "Sets" }],
  enter(api) { api.pv.sel = null; api.pv.set = null; },
  left(api) { const P = page(api); return api.tab === "sets" ? setsLeft(api, P) : deckLeft(api, P); },
  right(api) { const P = page(api); return api.tab === "sets" ? setsRight(api, P) : deckRight(api, P); },
  async click(api, action, el) {
    const id = el?.dataset?.id;
    if (action === "ace-sel") { api.pv.sel = api.pv.sel === id ? null : id; api.play?.(api.SND?.move); api.render(); return; }
    if (action === "ace-set") { api.pv.set = api.pv.set === id ? null : id; api.play?.(api.SND?.move); api.render(); return; }
    if (action === "ace-pair") {
      const [s, e] = String(id).split(":"); const P = page(api);
      if (P.st.active || !P.canEdit) return;
      const pairing = { ...P.st.pairing }; const other = R.SUITS.find((x) => pairing[x] === e);
      if (other && other !== s) pairing[other] = pairing[s];
      pairing[s] = e;
      api.busy(true);
      const r = await storeOp(P.a, "setPairing", { pairing });
      api.busy(false);
      if (!r?.ok) api.toast(r?.reason === "in-battle" ? "The pairing is locked during a battle." : "That pairing didn't save.");
      api.render();
    }
  },
});

export function openClassPage(actor) {
  return globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id });
}
