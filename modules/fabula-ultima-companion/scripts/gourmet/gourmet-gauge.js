/**
 * Gourmet — the Pantry gauge on the battle HUD (approved mockup r2, decision 7): your plate shows the five taste
 * jars with their counts, the Pick jar, "Held n / cap" and the All You Can Eat plate; a party member's compact
 * card shows a small taste ring. Jars that changed since the last draw pop (jelly motion, Gourmet UI only).
 * Click the gauge: the Party Menu's Gourmet page (when the menu offers it).
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";
import { isGourmet, stateOf, capFor, skillsOf, touchesState, skillItem } from "./gourmet-store.js";
import { registerClassGauge } from "../shared/class-gauges.js";
import { bagTasteTotals, matsOf, clickCount } from "./gourmet-mats.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const last = new Map();   // actorId → { taste: count } at the last draw (for the pop)

const sceneKey = () => String(globalThis.__fudActiveDCombat?.combatId ?? game.combat?.id ?? canvas?.scene?.id ?? "scene");
function popped(actor, st) {
  const prev = last.get(actor.id);
  const now = { ...st.pantry };
  last.set(actor.id, now);
  if (!prev) return new Set();
  return new Set(Object.keys(now).filter((k) => now[k] !== prev[k]));
}
// r7: a jar = Pantry taste + this character's bag materials of that taste
const tip = (st, cap, bag = {}) => `Pantry ${R.heldOf(st)} / ${cap}: ` + R.TASTES.map((t) => `${R.TNAME[t]} ${st.pantry[t]}${bag[t] ? ` + ${bag[t]} mat.` : ""}`).join(", ") + (st.pantry.pick ? `, Pick ${st.pantry.pick}` : "");

function plate(actor) {
  const st = stateOf(actor), cap = capFor(actor), pop = popped(actor, st), sk = skillsOf(actor), bag = bagTasteTotals(actor);
  const jars = R.TASTES.map((t) => { const n = st.pantry[t] + bag[t]; return `<span class="fu-gg-jar${n ? "" : " zero"}${pop.has(t) ? " pop" : ""}" style="--tc:${TASTE_COLOR[t]}"><img src="${TASTE_ICON[t]}" alt=""><b>${n}</b></span>`; }).join("")
    + (st.pantry.pick ? `<span class="fu-gg-jar pick${pop.has("pick") ? " pop" : ""}"><span>?</span><b>${st.pantry.pick}</b></span>` : "");
  let ayce = "";
  if (sk.ayce) {
    const spent = !!(st.ayce?.scene && st.ayce.scene === sceneKey());
    const img = skillItem(actor, "ayce")?.img ?? "";
    ayce = `<span class="fu-gg-sep"></span><span class="fu-gg-plate${spent ? " spent" : ""}" data-tooltip="All You Can Eat: ${spent ? "used this scene" : "ready"}">${img ? `<img src="${esc(img)}" alt="">` : ""}</span>`;
  }
  return `<div class="dhud-ritem fu-gg" data-gourmet-gauge role="button" data-tooltip="${esc(tip(st, cap, bag))}"><span class="dhud-lbl">Pantry</span><span class="fu-gg-jars">${jars}</span>`
    + `<span class="fu-gg-cap"><span class="dhud-lbl">Held</span><span class="v">${R.heldOf(st)}/${cap}</span></span>${ayce}</div>`;
}

function card(actor) {
  const st = stateOf(actor), cap = capFor(actor);
  const tot = R.TASTES.reduce((n, t) => n + st.pantry[t], 0), held = R.heldOf(st);
  const r = 11, C = 2 * Math.PI * r;
  let off = 0, arcs = "";
  if (tot) for (const t of R.TASTES) {
    const len = (st.pantry[t] / tot) * C;
    if (len > 0) arcs += `<circle cx="15" cy="15" r="${r}" fill="none" stroke="${TASTE_COLOR[t]}" stroke-width="5" stroke-dasharray="${Math.max(0, len - 1)} ${C - len + 1}" stroke-dashoffset="${-off}" transform="rotate(-90 15 15)"/>`;
    off += len;
  }
  return `<span class="fu-gg-ring" data-gourmet-gauge data-tooltip="${esc(tip(st, cap))}"><svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="${r}" fill="none" stroke="rgba(58,50,40,.15)" stroke-width="5"/>${arcs}</svg><b>${held}</b></span>`;
}

const CSS = `
.fu-gg { gap: 8px; pointer-events: auto; cursor: pointer; }
.fu-gg-jars { display: flex; gap: 5px; }
.fu-gg-jar { position: relative; width: 30px; height: 30px; border-radius: 8px; box-sizing: border-box; display: grid; place-items: center;
  border: 2px solid var(--tc); background: rgba(255,255,255,.55); }
.fu-gg-jar img { width: 22px; height: 22px; object-fit: contain; }
.fu-gg-jar b { position: absolute; right: -6px; bottom: -6px; min-width: 16px; height: 15px; padding: 0 3px; box-sizing: border-box; border-radius: 8px;
  background: var(--dhud-ink, #3a3228); color: var(--dhud-parch-top, #f6f1e6); border: 1px solid var(--tc); font: 800 10px var(--dhud-ui, Inter, sans-serif); display: grid; place-items: center; line-height: 1; }
.fu-gg-jar.zero { filter: grayscale(.85); opacity: .5; }
.fu-gg-jar.pick { --tc: #9a8f7c; border-style: dashed; }
.fu-gg-jar.pick span { font: 900 15px var(--dhud-ui, Inter, sans-serif); color: #7a6a55; }
.fu-gg-cap { display: grid; line-height: 1.05; }
.fu-gg-cap .v { font: 800 14px var(--dhud-ui, Inter, sans-serif); font-variant-numeric: tabular-nums; color: var(--dhud-ink, #3a3228); }
.fu-gg-sep { width: 1px; align-self: stretch; background: rgba(122,106,85,.4); }
.fu-gg-plate { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; box-sizing: border-box; border: 2px solid #e2b34a; background: #3a3228;
  box-shadow: 0 0 0 1px rgba(255,236,170,.5) inset, 0 0 7px rgba(226,179,74,.8); overflow: hidden; }
.fu-gg-plate img { width: 18px; height: 18px; object-fit: contain; }
.fu-gg-plate.spent { border-color: rgba(122,106,85,.6); box-shadow: none; filter: grayscale(1); opacity: .5; }
.fu-gg-ring { position: relative; width: 30px; height: 30px; display: inline-block; pointer-events: auto; }
.fu-gg-ring svg { display: block; }
.fu-gg-ring b { position: absolute; right: -5px; bottom: -4px; min-width: 18px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; display: grid; place-items: center;
  font: 800 10px var(--dhud-ui, Inter, sans-serif); color: var(--dhud-parch-top, #f6f1e6); background: var(--dhud-ink, #3a3228); border: 1.5px solid var(--dhud-gold-1, #d5b67a); }
@keyframes fuGgPop { 0% { transform: scale(1); } 30% { transform: scale(1.38,.78); box-shadow: 0 0 12px 3px var(--tc, #d9a326); } 55% { transform: scale(.86,1.16); } 78% { transform: scale(1.05,.96); } 100% { transform: none; } }
@keyframes fuGgBreathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.08,.94); } }
.fu-gg-jar.pop { animation: fuGgPop .55s ease-out; }
.fu-gg-plate:not(.spent) img { animation: fuGgBreathe 2.2s ease-in-out infinite; }
.fu-gg-jar:active, .fu-gg-ring:active { transform: scale(1.1,.86); transition: transform .07s; }
@media (prefers-reduced-motion: reduce) { .fu-gg-jar.pop, .fu-gg-plate img { animation: none !important; } }
`;

export function installGauge() {
  registerClassGauge({
    id: "gourmet",
    applies: (actor) => isGourmet(actor),
    sig: (actor) => { const st = stateOf(actor); return [st.pantry, bagTasteTotals(actor), capFor(actor), st.ayce?.scene === sceneKey(), skillsOf(actor).ayce]; },
    plate, card, css: CSS,
    touches: (diff) => touchesState(diff),
    mount(host, actor) {
      host.querySelectorAll("[data-gourmet-gauge]").forEach((el) => el.addEventListener("click", (e) => {
        e.stopPropagation();
        globalThis.FUCompanion?.api?.gourmet?.openClassPage?.(actor);
      }));
    },
  });
}

// ── Cost preview (battle Cooking menu, mockup r4): while a dish is highlighted, each jar it uses gets a red "−n" tag
// (or "need n" when short) and "after cooking: N" sits by Held. The jar keeps showing what you HAVE. need = { taste: n } | null.
const PREVIEW_CSS_ID = "fu-gg-preview-css";
export function previewGaugeCost(actorId, need) {
  if (!document.getElementById(PREVIEW_CSS_ID)) {
    const st = document.createElement("style");
    st.id = PREVIEW_CSS_ID;
    st.textContent = `
.fu-gg-jar .fu-gg-take { position: absolute; left: 50%; top: -15px; transform: translateX(-50%); z-index: 2; padding: 0 5px; border-radius: 7px; white-space: nowrap;
  font: 900 11px/14px var(--dhud-ui, Inter, sans-serif); font-style: normal; color: #fff; background: #c4473a; box-shadow: 0 1px 3px rgba(0,0,0,.35); pointer-events: none; }
.fu-gg-jar.is-cost { box-shadow: 0 0 0 2px rgba(196,71,58,.65); }
.fu-gg-jar.is-short { box-shadow: 0 0 0 2px #b3261e; }
.fu-gg-jar.is-short .fu-gg-take { background: #7a1a12; }
.fu-gg-jar.zero.is-short { filter: none; opacity: 1; }
.fu-gg-jar.zero.is-short img { filter: grayscale(.85); opacity: .5; }
.fu-gg-after { font: 700 11px var(--dhud-ui, Inter, sans-serif); color: #6a5d4c; white-space: nowrap; }
.fu-gg-after b { color: #9b2f24; font-size: 13px; }
.fu-gg-after em { color: #b3261e; font-style: normal; font-weight: 800; }`;
    document.head.appendChild(st);
  }
  const roots = document.querySelectorAll(`.dhud-unit[data-actor-id="${globalThis.CSS.escape(String(actorId ?? ""))}"] .fu-gg`);
  const actor = game.actors?.get(actorId);
  const st = actor ? stateOf(actor) : null;
  const have = actor && st ? clickCount(st.pantry, matsOf(actor)) : null;   // r7: what a click can use (Pantry + safe materials)
  for (const g of roots) {
    g.querySelectorAll(".fu-gg-take, .fu-gg-after").forEach((el) => el.remove());
    const jars = [...g.querySelectorAll(".fu-gg-jars .fu-gg-jar:not(.pick)")];
    jars.forEach((j) => j.classList.remove("is-cost", "is-short"));
    if (!need || !st) continue;
    let short = false, used = 0;
    R.TASTES.forEach((t, i) => {
      const n = Number(need[t]) || 0, j = jars[i];
      if (!n || !j) return;
      const lack = n > (have?.[t] ?? st.pantry[t]);
      short ||= lack; used += n;
      j.classList.add("is-cost"); if (lack) j.classList.add("is-short");
      j.insertAdjacentHTML("afterbegin", `<i class="fu-gg-take">${lack ? `need ${n}` : `−${n}`}</i>`);
    });
    g.querySelector(".fu-gg-jars")?.insertAdjacentHTML("afterend", `<span class="fu-gg-after">${short ? "<em>Not enough</em>" : `after cooking: <b>${R.heldOf(st) - used}</b>`}</span>`);
  }
}
