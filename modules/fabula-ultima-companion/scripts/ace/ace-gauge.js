/**
 * Ace of Cards — the chip on the battle HUD (approved mockup r1-r10): your plate shows a small fanned card back with the
 * hand count, "Deck n · Discard <top card> · Trap <suit>", and a pip per vanguard in play. A party member's compact
 * card shows the hand count on a card back. Click: the Party Menu's Deck page. The Card Hand itself only opens on a
 * command or an ask (closed by default, decision: class HUD docks on the panel).
 */
import * as R from "./ace-rules.js";
import { isAce, stateOf, skillsOf, touchesState } from "./ace-store.js";
import { registerClassGauge, peekReadOnly } from "../shared/class-gauges.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SUITC = { D: "#3fae86", C: "#a07a2c", H: "#d5452f", S: "#3f86c8", J: "#c99a3c" };
const topChip = (id) => { const c = R.card(id); if (!c) return `<span class="fu-ac-top none">–</span>`;
  return c.v ? `<span class="fu-ac-top" style="--sc:${SUITC[c.s]}">${c.v}${R.GLYPH[c.s]}</span>` : `<span class="fu-ac-top j" style="--sc:${SUITC.J}">★</span>`; };
/** The newest Trap Card flip of this battle's log: { id, sprung } or null. */
function lastTrap(st) {
  const e = (st.log || []).slice().reverse().find((x) => x?.op === "trap");
  return e?.ids?.[0] ? { id: e.ids[0], sprung: !!e.sprung, t: e.t ?? 0 } : null;
}
function tip(st, sk) {
  const top = R.discardTop(st);
  const parts = [`Hand ${st.hand.length}`, `Deck ${st.deck.length}`, `Discard ${st.discard.length}${top ? ` (top ${R.label(top)})` : ""}`];
  if (sk.trap) parts.push(`Trap ${R.GLYPH[st.trapSuit]} ${R.EL_LABEL[st.pairing[st.trapSuit]]}`);
  if (sk.vanguard) parts.push(`Vanguards ${st.vanguard.length}/3`);
  if (sk.rite && top) parts.push(`Forbidden Rite: Resistance to ${R.riteResistances(st).map((e) => R.EL_LABEL[e]).join(", ")}`);
  return parts.join(" · ") + " · Click: look at the hand";
}
function plate(actor) {
  const st = stateOf(actor), sk = skillsOf(actor);
  if (!st.active) return `<div class="dhud-ritem fu-ac" data-ace-gauge role="button" data-tooltip="Magic Cards: your deck shuffles when a battle starts."><span class="fu-ac-back"><b>–</b></span><span class="dhud-lbl">Magic Cards</span></div>`;
  const rite = sk.rite && R.discardTop(st);
  const last = sk.trap ? lastTrap(st) : null;
  const lastChip = last ? `<span class="fu-ac-last ${last.sprung ? "hit" : "miss"}" data-tooltip="Last Trap Card flip: ${esc(R.label(last.id))}, ${last.sprung ? "sprung" : "no match"}.">${topChip(last.id)}<b>${last.sprung ? "✓" : "✗"}</b></span>` : "";
  const trap = sk.trap ? `<span class="fu-ac-sep"></span><span class="dhud-lbl">Trap</span><span class="fu-ac-pip" style="--sc:${SUITC[st.trapSuit]}">${R.GLYPH[st.trapSuit]}</span>${lastChip}` : "";
  const don = sk.don ? `<span class="fu-ac-sep"></span><button type="button" class="fu-ac-don${st.donArmed ? " on" : ""}" data-ace-don data-tooltip="Double or Nothing: ${st.donArmed ? "ARMED for your next Attack, offensive spell or Clock check (click to disarm). A critical success doubles the damage or the sections; any other success fails." : "click to arm it for your next Attack, offensive spell or Clock check."}">×2</button>` : "";
  const vg = sk.vanguard && st.vanguard.length ? `<span class="fu-ac-vg">${st.vanguard.map(() => "<i></i>").join("")}</span>` : "";
  return `<div class="dhud-ritem fu-ac" data-ace-gauge role="button" data-tooltip="${esc(tip(st, sk))}">`
    + `<span class="fu-ac-back"><b>${st.hand.length}</b></span>`
    + `<span class="fu-ac-col"><span class="fu-ac-name">Magic Cards</span><span class="fu-ac-row"><span class="dhud-lbl">Deck</span><span class="v">${st.deck.length}</span>`
    + `<span class="dhud-lbl">Discard</span><span class="fu-ac-disc${rite ? " rite" : ""}">${topChip(R.discardTop(st))}</span>${trap}${vg}${don}</span></span></div>`;
}
function card(actor) {
  const st = stateOf(actor);
  return `<span class="fu-ac-mini" data-ace-gauge data-tooltip="${esc(tip(st, skillsOf(actor)))}"><span class="fu-ac-back sm"><b>${st.active ? st.hand.length : "–"}</b></span></span>`;
}
const CSS = `
.fu-ac { gap: 7px; pointer-events: auto; cursor: pointer; align-items: center; }
.fu-ac-back { position: relative; width: 22px; height: 30px; border-radius: 4px; flex: none; box-sizing: border-box; border: 1.5px solid #c99a3c;
  background: repeating-linear-gradient(45deg, #1d2a52 0 3px, #24356a 3px 6px); box-shadow: 3px -2px 0 -1px #1d2a52, 3px -2px 0 0 #c99a3c, 0 1px 2px rgba(0,0,0,.35); }
.fu-ac-back.sm { width: 18px; height: 24px; }
.fu-ac-back b { position: absolute; right: -7px; bottom: -6px; min-width: 16px; height: 15px; padding: 0 3px; box-sizing: border-box; border-radius: 8px; display: grid; place-items: center;
  font: 800 10px var(--dhud-ui, Inter, sans-serif); color: #2a1a08; background: linear-gradient(#f3dc94, #c99a3c); border: 1px solid #7a5418; }
.fu-ac-col { display: grid; line-height: 1.1; }
.fu-ac-name { font: 800 12px var(--dhud-ui, Inter, sans-serif); color: var(--dhud-ink, #3a3228); }
.fu-ac-row { display: flex; align-items: center; gap: 4px; }
.fu-ac-row .v { font: 800 12px var(--dhud-ui, Inter, sans-serif); font-variant-numeric: tabular-nums; color: var(--dhud-ink, #3a3228); margin-right: 3px; }
.fu-ac-top { display: inline-grid; place-items: center; min-width: 20px; height: 16px; padding: 0 3px; box-sizing: border-box; border-radius: 3px; background: #fbf6e8;
  border: 1px solid var(--sc); color: var(--sc); font: 800 10px var(--dhud-ui, Inter, sans-serif); }
.fu-ac-top.none { border-color: rgba(122,106,85,.4); color: #9a8f7c; }
.fu-ac-disc.rite .fu-ac-top { box-shadow: 0 0 0 1px rgba(201,154,60,.4), 0 0 6px rgba(201,154,60,.55); }
.fu-ac-sep { width: 1px; align-self: stretch; background: rgba(122,106,85,.4); margin: 0 2px; }
.fu-ac-last { display: inline-flex; align-items: center; gap: 2px; margin-left: 2px; }
.fu-ac-last b { font: 900 10px sans-serif; }
.fu-ac-last.hit b { color: #c99a3c; } .fu-ac-last.miss b { color: #9a8f7c; }
.fu-ac-pip { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: #fbf6e8; border: 1.5px solid var(--sc); color: var(--sc); font: 900 10px sans-serif; }
.fu-ac-vg { display: inline-flex; gap: 2px; margin-left: 3px; }
.fu-ac-vg i { width: 7px; height: 10px; border-radius: 2px; background: #24356a; border: 1px solid #c99a3c; }
.fu-ac-don { width: 26px; height: 20px; padding: 0; border-radius: 10px; border: 1.5px solid rgba(122,106,85,.55); background: rgba(255,255,255,.5); font: 900 10px var(--dhud-ui, Inter, sans-serif); color: #7a6a55; cursor: pointer; }
.fu-ac-don.on { border-color: #7a5418; color: #2a1a08; background: linear-gradient(#f3dc94, #c99a3c); box-shadow: 0 0 6px rgba(201,154,60,.6); }
.fu-ac-mini { position: relative; display: inline-block; pointer-events: auto; }
`;

export function installGauge() {
  registerClassGauge({
    id: "ace",
    applies: (actor) => isAce(actor),
    sig: (actor) => { const st = stateOf(actor); return [st.active, st.hand.length, st.deck.length, st.discard.length, R.discardTop(st), st.trapSuit, st.vanguard.length, skillsOf(actor).rite, st.donArmed, lastTrap(st)?.t ?? 0]; },
    plate, card, css: CSS,
    touches: (diff) => touchesState(diff),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-ace-don]").forEach((el) => el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!actor.isOwner) return;
        globalThis.FUCompanion?.api?.ace?.op?.(actor, "setDon", { on: !stateOf(actor).donArmed });
      }));
      // Between turns (user 12-17): the chip peeks at the hand (own = above the plate, an ally's = read only above their card);
      // outside a battle (no deck dealt) it opens the Deck page as before.
      host.querySelectorAll("[data-ace-gauge]").forEach((el) => el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!stateOf(actor).active) { globalThis.FUCompanion?.api?.ace?.openClassPage?.(actor); return; }
        import("./ace-hand.js").then((H) => H.peekHand(actor, { readOnly: peekReadOnly(actor, kind) })).catch((err) => console.warn("[FU Ace] peek", err));
      }));
    },
  });
}
