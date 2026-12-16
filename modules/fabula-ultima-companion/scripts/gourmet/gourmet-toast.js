/**
 * Gourmet — the gain toast (tuning page: "A short toast shows the new ingredients dropping into your Pantry").
 * Gains happen on the GM's side (Travel Roll, inn rest, first learn, a GM gift). The store's write carries
 * { fuGourmetGain: { got, lost, why } } in its update options (gourmet-store.js), so every client hears the updateActor;
 * the toast shows on the screen of each PLAYER who owns that character (the GM sees the Pantry on the desk).
 * Jelly motion, Gourmet UI only (decision 12); reduced-motion respected.
 */
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";

const ROOT_ID = "fu-gourmet-toasts";
const WHY = { travel: "Traveling Cook", rest: "A rest in town", start: "First ingredients", gm: "A gift", gain: "Ingredients" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CSS = `
#${ROOT_ID} { position: fixed; right: 24px; bottom: 186px; z-index: 9000; display: grid; gap: 8px; justify-items: end; pointer-events: none; }
#${ROOT_ID} .gt { display: flex; align-items: center; gap: 10px; padding: 8px 14px 8px 10px; border-radius: 14px; background: rgba(47,40,31,.94); color: #f6f1e6;
  box-shadow: 0 0 0 2px #d5b67a, 0 8px 22px rgba(0,0,0,.4); font: 600 13px Inter, Signika, "Segoe UI", sans-serif; animation: gtIn .45s cubic-bezier(.3,1.6,.5,1) both; }
#${ROOT_ID} .gt.out { animation: gtOut .35s ease-in both; }
#${ROOT_ID} .gt .who { display: grid; line-height: 1.15; }
#${ROOT_ID} .gt .who b { font-size: 14px; color: #ffe3a6; }
#${ROOT_ID} .gt .who span { font-weight: 500; opacity: .85; font-size: 12px; }
#${ROOT_ID} .gt .jar { position: relative; width: 34px; height: 34px; border-radius: 10px; background: rgba(255,250,240,.95); box-shadow: inset 0 0 0 2px var(--tc);
  display: grid; place-items: center; animation: gtDrop .55s cubic-bezier(.3,1.7,.5,1) both; animation-delay: var(--d); }
#${ROOT_ID} .gt .jar img { width: 26px; height: 26px; object-fit: contain; }
#${ROOT_ID} .gt .jar i { font: 900 16px Inter, sans-serif; color: #6c6356; font-style: normal; }
#${ROOT_ID} .gt .jar b { position: absolute; right: -6px; bottom: -6px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--tc); color: #fff; font: 800 11px/18px Inter, sans-serif; text-align: center; }
#${ROOT_ID} .gt .lost { font-size: 11px; color: #ffb4a0; font-weight: 600; }
@keyframes gtIn { 0% { opacity: 0; transform: translateY(18px) scale(.85, 1.1); } 60% { opacity: 1; transform: translateY(-3px) scale(1.06, .95); } 100% { transform: none; } }
@keyframes gtOut { to { opacity: 0; transform: translateY(10px) scale(.92); } }
@keyframes gtDrop { 0% { opacity: 0; transform: translateY(-26px) rotate(-12deg); } 55% { opacity: 1; transform: translateY(3px) scale(1.15, .82); } 80% { transform: translateY(-2px) scale(.95, 1.06); } 100% { transform: none; } }
@media (prefers-reduced-motion: reduce) { #${ROOT_ID} .gt, #${ROOT_ID} .gt .jar { animation: none !important; } }
`;

function root() {
  let el = document.getElementById(ROOT_ID);
  if (el) return el;
  if (!document.getElementById(`${ROOT_ID}-css`)) { const st = document.createElement("style"); st.id = `${ROOT_ID}-css`; st.textContent = CSS; document.head.appendChild(st); }
  el = document.createElement("div"); el.id = ROOT_ID; document.body.appendChild(el);
  return el;
}

/** Lower right with the class HUDs, above this player's plate when one is up (user 12-17: nothing in the middle). */
function placeToasts(el) {
  const unit = document.querySelector(".dhud-plate-root .dhud-unit")?.getBoundingClientRect?.();
  el.style.bottom = unit?.width ? `${Math.round(window.innerHeight - unit.top + 16)}px` : "";
  el.style.right = unit?.width ? `${Math.round(Math.max(8, window.innerWidth - unit.right))}px` : "";
}

/** One toast: { name, got: [taste], lost, why }. Exported for the runner / GM preview. */
export function showGainToast({ name, got = [], lost = 0, why = "gain" } = {}) {
  const count = {};
  for (const t of got) count[t] = (count[t] ?? 0) + 1;
  const jars = Object.entries(count).map(([t, n], i) => `<span class="jar" style="--tc:${TASTE_COLOR[t] ?? "#9a8f7c"};--d:${0.18 + i * 0.09}s">${TASTE_ICON[t] ? `<img src="${esc(TASTE_ICON[t])}" alt="">` : "<i>?</i>"}${n > 1 ? `<b>${n}</b>` : ""}</span>`).join("");
  const el = document.createElement("div");
  el.className = "gt";
  el.innerHTML = `<span class="who"><b>${esc(WHY[why] ?? WHY.gain)}</b><span>${esc(name)}${got.length ? ` · +${got.length} to the Pantry` : " · the Pantry is full"}</span></span>${jars}${lost ? `<span class="lost">${lost} lost</span>` : ""}`;
  const r = root(); placeToasts(r); r.appendChild(el);
  const life = 3200 + got.length * 120;
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 400); }, life);
  return el;
}

export function installToast() {
  Hooks.on("updateActor", (actor, _diff, options) => {
    const g = options?.fuGourmetGain;
    if (!g || game.user?.isGM || !actor?.isOwner) return;
    try { showGainToast({ name: actor.name, got: g.got ?? [], lost: g.lost ?? 0, why: g.why }); }
    catch (e) { console.warn("[FU Gourmet] toast failed", e); }
  });
}
