/**
 * Merchant — the Trade Points count on the battle HUD (decision me-tp): your plate shows gold coin pips and "TP n / cap";
 * a party member's compact card shows one coin with the count. A coin gained since the last draw pops.
 * Click it: the Party Menu's Merchant page.
 */
import { isMerchant, stateOf, capFor, tpOf, touchesState } from "./merchant-store.js";
import { registerClassGauge } from "../shared/class-gauges.js";

const last = new Map();   // actorId → TP at the last draw
const tip = (tp, cap) => `Trade Points ${tp} / ${cap}`;

function plate(actor) {
  const tp = tpOf(actor), cap = capFor(actor), prev = last.get(actor.id);
  last.set(actor.id, tp);
  const pips = Array.from({ length: cap }, (_, i) => `<i class="fu-mg-pip${i < tp ? " on" : ""}${prev != null && i >= prev && i < tp ? " pop" : ""}"></i>`).join("");
  return `<div class="dhud-ritem fu-mg" data-merchant-gauge role="button" data-tooltip="${tip(tp, cap)}"><span class="dhud-lbl">Trade</span><span class="fu-mg-pips">${pips}</span>`
    + `<span class="fu-mg-cap"><span class="v">${tp}/${cap}</span></span></div>`;
}
const card = (actor) => `<span class="fu-mg-coin" data-merchant-gauge data-tooltip="${tip(tpOf(actor), capFor(actor))}"><i></i><b>${tpOf(actor)}</b></span>`;

const CSS = `
.fu-mg { gap: 8px; pointer-events: auto; cursor: pointer; }
.fu-mg-pips { display: flex; gap: 4px; align-items: center; }
.fu-mg-pip { width: 14px; height: 14px; border-radius: 50%; box-sizing: border-box; border: 2px solid rgba(122,106,85,.55); background: rgba(255,255,255,.35); }
.fu-mg-pip.on { border-color: #b8862a; background: radial-gradient(circle at 35% 35%, #fff3b8, #f0c24a 45%, #b8862a); box-shadow: 0 0 5px rgba(240,194,74,.7); }
.fu-mg-cap .v { font: 800 14px var(--dhud-ui, Inter, sans-serif); font-variant-numeric: tabular-nums; color: var(--dhud-ink, #3a3228); }
.fu-mg-coin { position: relative; width: 26px; height: 26px; display: inline-block; pointer-events: auto; }
.fu-mg-coin i { position: absolute; inset: 3px; border-radius: 50%; border: 2px solid #b8862a; background: radial-gradient(circle at 35% 35%, #fff3b8, #f0c24a 45%, #b8862a); }
.fu-mg-coin b { position: absolute; right: -5px; bottom: -4px; min-width: 16px; height: 15px; padding: 0 3px; box-sizing: border-box; border-radius: 8px; display: grid; place-items: center;
  font: 800 10px var(--dhud-ui, Inter, sans-serif); color: var(--dhud-parch-top, #f6f1e6); background: var(--dhud-ink, #3a3228); border: 1.5px solid #e2b34a; }
@keyframes fuMgPop { 0% { transform: scale(.3); } 45% { transform: scale(1.35, .8); } 70% { transform: scale(.9, 1.12); } 100% { transform: none; } }
.fu-mg-pip.pop { animation: fuMgPop .5s ease-out; }
@media (prefers-reduced-motion: reduce) { .fu-mg-pip.pop { animation: none !important; } }
`;

export function installGauge() {
  registerClassGauge({
    id: "merchant",
    applies: (actor) => isMerchant(actor),
    sig: (actor) => [tpOf(actor), capFor(actor), stateOf(actor).treasureUsed],
    plate, card, css: CSS,
    touches: (diff) => touchesState(diff),
    mount(host, actor) {
      host.querySelectorAll("[data-merchant-gauge]").forEach((el) => el.addEventListener("click", (e) => {
        e.stopPropagation();
        globalThis.FUCompanion?.api?.merchant?.openClassPage?.(actor);
      }));
    },
  });
}
