/**
 * Floralist — boot: the Garden chip on the battle HUD (shared/class-gauges.js), the read-only watch socket, the API.
 * ---------------------------------------------------------------------------
 * Plate chip (approved mockup r8): the seed icon inside its 4-section Growth Clock ring, "<Seed> · t/4", the live row,
 * the Green Thumb mark. Click = peek (the Garden panel opens read-only for the turn; × / Escape / click again closes).
 * A party member's compact card shows the small ring.
 * API: FUCompanion.api.floralist = { rules, gardenOf, openGarden, peek, clear, anim }
 */
import * as R from "./floralist-rules.js";
import { registerClassGauge, peekReadOnly } from "../shared/class-gauges.js";
import "./floralist-hud.js";   // the watch socket registers on ready

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const last = new Map();   // actorId → "seed:t" at the last draw (the ring pops on a change)

function ringSvg(t, col, size, w, popIdx = -1) {
  const c = size / 2, r = c - w / 2 - 1, C = 2 * Math.PI * r, seg = C / 4, gap = 3;
  let s = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="#1b2418" stroke="none"/>`;
  for (let i = 0; i < 4; i++) s += `<circle class="seg${i === popIdx ? " pop" : ""}" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${i < t ? col : "rgba(255,255,255,.16)"}" stroke-width="${w}" stroke-dasharray="${seg - gap} ${C - seg + gap}" stroke-dashoffset="${-(i * seg) + C / 4}" transform="rotate(-90 ${c} ${c})" stroke-linecap="butt"/>`;
  return s + "</svg>";
}
const imgOf = (actor, seed) => {
  const c = R.chloroOf(actor);
  return (c?.effects?.contents ?? []).find((e) => e.name === `${R.DISCOVER_PREFIX}${seed.name}`)?.img ?? "";
};

function plate(actor) {
  const g = R.gardenOf(actor), s = g.seed ? R.SEED[g.seed] : null, chloro = R.chloroOf(actor);
  const key = `${g.seed}:${g.t}`, prev = last.get(actor.id); last.set(actor.id, key);
  const pop = prev != null && prev !== key && !!s;
  if (!s) return `<span class="dhud-ritem fl-gauge" data-floralist-gauge role="button" data-tooltip="Garden: empty"><span class="fl-gpot">${ringSvg(0, "#8fe39a", 44, 5)}<img src="${esc(chloro?.img ?? "")}" alt="" style="filter:grayscale(1);opacity:.5"></span><span class="fl-gtx"><b>Garden · empty</b><small>Chloromancy: plant a seed (20 MP)</small></span></span>`;
  const r = R.rowAt(s, g.t);
  const thumb = (actor.items?.contents ?? []).find((i) => i.name === "Green Thumb");
  return `<span class="dhud-ritem fl-gauge" data-floralist-gauge role="button" data-tooltip="${esc(s.name)} · Growth Clock ${g.t}/4"><span class="fl-gpot${pop ? " pop" : ""}">${ringSvg(g.t, s.col, 44, 5, pop ? g.t - 1 : -1)}<img src="${esc(imgOf(actor, s))}" alt=""></span>
    <span class="fl-gtx"><b>${esc(s.name)} · ${g.t}/4</b><small>${r ? esc(r.text) : "No effect at this section"}</small></span>${thumb ? `<img class="fl-gthumb${g.thumbSpent ? " spent" : ""}" src="${esc(thumb.img)}" alt="" data-tooltip="Green Thumb: ${g.thumbSpent ? "spent until the Clock empties" : "ready"}">` : ""}</span>`;
}
function card(actor) {
  const g = R.gardenOf(actor), s = g.seed ? R.SEED[g.seed] : null;
  return `<span class="fl-cring" data-floralist-gauge data-tooltip="${s ? esc(s.name) + " · " + g.t + "/4" : "Garden empty"}">${ringSvg(s ? g.t : 0, s ? s.col : "#8fe39a", 30, 4)}<img src="${esc(s ? imgOf(actor, s) : R.chloroOf(actor)?.img ?? "")}" alt=""${s ? "" : ' style="filter:grayscale(1);opacity:.5"'}></span>`;
}
const CSS = `
.fl-gauge { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; padding: 0 8px 0 0; border-radius: 22px; pointer-events: auto; max-width: 420px; }
.fl-gauge:hover { background: rgba(255,255,255,.35); }
.fl-gpot { position: relative; width: 44px; height: 44px; flex: none; }
.fl-gpot svg { position: absolute; inset: 0; }
.fl-gpot img { position: absolute; left: 9px; top: 9px; width: 26px; height: 26px; border-radius: 50%; object-fit: cover; border: 0; }
.fl-gpot .seg.pop { animation: flGSeg .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes flGSeg { 0% { stroke-width: 9; } 100% { stroke-width: 5; } }
.fl-gpot.pop { animation: flGJelly .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes flGJelly { 0% { transform: scale(1); } 35% { transform: scale(1.18, .86); } 65% { transform: scale(.94, 1.06); } 100% { transform: none; } }
.fl-gtx { display: flex; flex-direction: column; line-height: 1.15; min-width: 0; }
.fl-gtx b { font: 800 13px var(--dhud-ui, Inter, sans-serif); white-space: nowrap; color: var(--dhud-ink, #3a3228); }
.fl-gtx small { font: 600 11px var(--dhud-ui, Inter, sans-serif); color: #6b5a3c; white-space: nowrap; max-width: 330px; overflow: hidden; text-overflow: ellipsis; }
.fl-gthumb { width: 22px; height: 22px; border-radius: 5px; box-shadow: 0 0 0 1px #8a7457; border: 0; flex: none; }
.fl-gthumb.spent { filter: grayscale(1); opacity: .4; }
.fl-cring { position: relative; display: inline-grid; place-items: center; width: 30px; height: 30px; pointer-events: auto; }
.fl-cring img { width: 18px; height: 18px; border-radius: 50%; position: absolute; left: 6px; top: 6px; border: 0; }
.fl-cring svg { position: absolute; inset: 0; }
.fl-gauge:active { transform: scale(1.04, .94); transition: transform .07s; }
@media (prefers-reduced-motion: reduce) { .fl-gpot, .fl-gpot .seg { animation: none !important; } }
`;

/**
 * Peek (class gauge rule, user 12-17): a between-turns look at the garden and its clocks on this client (no answer,
 * not mirrored). Your own chip: above your plate. An ally's chip (or a GM): read only, above their card / in the desk.
 * A second click closes it. A real Garden (a plant pick, a watched turn) is never closed or replaced by a peek.
 */
// The panel root carries data-mode (floralist-hud.js): only a "peek" panel is closed by the chip. (The old check kept
// the root found right after opening, but the panel mounts after an await, so it was null and a 2nd click did nothing.)
let _opening = false;
export async function peek(actor, { readOnly = false } = {}) {
  const hud = await import("./floralist-hud.js");
  const cur = document.getElementById("fu-floralist-garden");
  if (cur?.isConnected && cur.dataset.mode === "peek") { cur.__flFinish?.(null); return; }
  if (hud.isOpen() || _opening) return;
  _opening = true;
  try {
    const { baseSpec } = await import("./floralist-garden.js");
    const spec = { ...baseSpec(actor), mode: "peek" };
    if (readOnly) await hud.watchGarden({ spec });
    else { hud.openGarden({ spec, mirror: false }); await new Promise((r) => setTimeout(r, 0)); }
  } finally { _opening = false; }
}

Hooks.once("init", () => {
  registerClassGauge({
    id: "floralist",
    applies: (actor) => R.isFloralist(actor),
    sig: (actor) => { const g = R.gardenOf(actor); return [g.seed, g.t, g.thumbSpent]; },
    plate, card, css: CSS,
    touches: (diff) => !!diff?.flags?.[R.NS] && ("garden" in diff.flags[R.NS] || "garden_t" in diff.flags[R.NS]),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-floralist-gauge]").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); peek(actor, { readOnly: peekReadOnly(actor, kind) }).catch((err) => console.warn("[FU Floralist] peek", err)); }));
    },
  });
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.floralist = {
    rules: R, gardenOf: R.gardenOf, peek,
    openGarden: async (opts) => (await import("./floralist-hud.js")).openGarden(opts),
    clear: async (actor) => (await import("./floralist-garden.js")).clearGarden(actor, {}),
    run: async (kind, row, ctx) => (await import("./floralist-garden.js")).run(kind, row, ctx),
  };
});
