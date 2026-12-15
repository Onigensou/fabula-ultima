/**
 * Ace of Cards — "Double or nothing?" before a Clock check (the clock panel click, in or out of battle).
 * ---------------------------------------------------------------------------
 * Book: "Before you perform ... a Check to advance or turn back a Clock, you may declare 'double or nothing'."
 * In battle an arm on the plate chip (×2) is spent without asking; otherwise a small felt card asks on this client.
 * → askDon(actor) resolves true (declared) / false (roll normally). Our own panel, no browser dialog.
 */
import { skillsOf, stateOf, op as storeOp, skillItem } from "./ace-store.js";

const ID = "fu-ace-don";
const CSS_ID = "fu-ace-don-css";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const CURSOR = FORGE + "Sound/BattleCursor_2.wav";
const BOOK1 = FORGE + "Sound/Soundboard/Book1.ogg";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const canDeclareDon = (actor) => !!actor && (skillsOf(actor).don || 0) > 0;

function sfx(src, volume = 0.5) {
  try { foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false); } catch { /* audio locked */ }
}

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const st = document.createElement("style");
  st.id = CSS_ID;
  st.textContent = `
#${ID} { position: fixed; left: 50%; bottom: 190px; z-index: 105; transform: translateX(-50%) translateY(14px) scale(.92); opacity: 0;
  transition: transform 260ms cubic-bezier(.3,1.6,.5,1), opacity 180ms ease-out; pointer-events: auto; font-family: "Signika", sans-serif; }
#${ID}.in { transform: translateX(-50%) translateY(0) scale(1); opacity: 1; }
#${ID}.out { transform: translateX(-50%) translateY(10px) scale(.94); opacity: 0; transition-duration: 160ms; }
#${ID} .card { display: flex; gap: 12px; align-items: center; min-width: 380px; max-width: 460px; padding: 12px 14px;
  background: radial-gradient(120% 140% at 30% 0%, #6b1a2c 0%, #4a0f1d 55%, #2c0814 100%), #4a0f1d; color: #fbf6ea;
  border: 2px solid #d9b45a; border-radius: 12px; box-shadow: 0 10px 28px rgba(0,0,0,.55), inset 0 0 0 1px rgba(243,220,148,.25); }
#${ID} img.ic { width: 48px; height: 48px; border-radius: 8px; border: 1px solid #d9b45a; flex: none; }
#${ID} .tx { flex: 1; min-width: 0; }
#${ID} .tx b.t { display: block; font-size: 17px; color: #f3dc94; letter-spacing: .3px; }
#${ID} .tx span { display: block; font-size: 12.5px; line-height: 1.35; opacity: .95; margin-top: 2px; }
#${ID} .kw-crit { color: #ffd36a; font-weight: 800; }
#${ID} .kw-fail { color: #ff8f8f; font-weight: 800; }
#${ID} .kw-clock { color: #9fe0ff; font-weight: 800; }
#${ID} .bt { display: flex; flex-direction: column; gap: 6px; flex: none; }
#${ID} button { width: auto; min-height: 0; margin: 0; line-height: normal; font-family: inherit; cursor: pointer;
  padding: 6px 12px; border-radius: 8px; font-size: 13px; font-weight: 700; border: 1px solid rgba(243,220,148,.5);
  background: rgba(0,0,0,.28); color: #fbf6ea; transition: transform 120ms ease, background 120ms ease; }
#${ID} button:hover, #${ID} button:focus-visible { transform: translateY(-1px); background: rgba(0,0,0,.42); outline: none; }
#${ID} button.go { background: linear-gradient(#f3dc94, #d9b45a); color: #3c0c18; border-color: #f3dc94; font-size: 14px; padding: 7px 14px; }
#${ID} button.go:hover, #${ID} button.go:focus-visible { background: linear-gradient(#fff0b8, #e6c46a); }
`;
  document.head.appendChild(st);
}

/** In battle with the ×2 arm on: spend it (no prompt). Else ask. → true | false */
export async function askDon(actor) {
  if (!canDeclareDon(actor)) return false;
  const st = stateOf(actor);
  if (st.active && st.donArmed) {
    try { await storeOp(actor, "setDon", { on: false }); } catch { /* the GM re-checks */ }
    return true;
  }
  ensureCss();
  document.getElementById(ID)?.remove();
  const img = skillItem(actor, "don")?.img || "icons/svg/coins.svg";
  const el = document.createElement("div");
  el.id = ID;
  el.innerHTML = `<div class="card" role="dialog" aria-label="Double or Nothing">
    <img class="ic" src="${esc(img)}" alt="">
    <div class="tx"><b class="t">Double or nothing?</b>
      <span>A <span class="kw-crit">critical success</span> moves the <span class="kw-clock">clock</span> twice as far.</span>
      <span>Any other success becomes a <span class="kw-fail">failure</span>.</span></div>
    <div class="bt"><button type="button" class="go" data-don="yes">×2 Declare</button><button type="button" data-don="no">Roll normally</button></div>
  </div>`;
  document.body.appendChild(el);
  sfx(BOOK1, 0.35);
  requestAnimationFrame(() => el.classList.add("in"));
  el.querySelector('[data-don="no"]')?.focus();
  return await new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return; done = true;
      window.removeEventListener("keydown", onKey, true);
      sfx(CURSOR, 0.45);
      el.classList.remove("in"); el.classList.add("out");
      setTimeout(() => el.remove(), 200);
      resolve(v);
    };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); } };
    window.addEventListener("keydown", onKey, true);
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-don]"); if (b) finish(b.dataset.don === "yes"); });
  });
}
