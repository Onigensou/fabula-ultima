// Symbol mark — the painted glyph a bearer carries over its head while a Symbolist's symbol lasts (symbols.js).
//
// Approved mockup (Symbolist round 1, "Held marks", 2026-11-29): a glyph 36% of the body's height, 6 px above the head, an ink
// disc behind it, a slow 4 px bob over 2.6 s, and a small chip for the choice made when the symbol was created.
// Same architecture as brand-mark.js (DOM docked to the rendered sprite, driven by the AE's own replication, so F5-safe and
// no socket), kept apart because a creature can carry a brand AND a symbol: the symbol then stands above the brand.
// Battle only (a PC keeps its symbol between battles; a badge over it on every map would be noise), hidden while an action
// animation plays (the fuBattleMarksHidden hook, brand-mark.js).

import { log, warn } from "./logger.js";
import { symbolBorneBy, symbolData } from "./symbols.js";
import { readMark } from "./brand-mark.js";

const FLAG_NS = "fabula-ultima-companion";
const STYLE_ID = "fud-symbol-mark-style";
const Z = 57;                                            // just under the brand badge
// the approved numbers
export const HELD = { size: 0.36, gap: 6, bob: 4, glow: 0.7, periodMs: 2600, refBody: 160 };
// glow colour per symbol = its pigment (moves/symbolist/head.js SYM)
export const SYMBOL_RGB = {
  truth: "70,166,240", forbiddance: "240,88,46", metamorphosis: "174,102,238", rebirth: "246,188,48", binding: "108,120,222",
  creation: "220,210,218", despair: "128,144,176", destiny: "244,104,168", elements: "60,200,204", enmity: "240,88,46", flux: "60,200,204",
  growth: "86,204,98", prosperity: "246,188,48", protection: "70,166,240", rebellion: "248,138,36", revenge: "240,88,46",
  sacrifice: "244,104,168", sorcery: "174,102,238", weakness: "108,120,222",
};

const _marks = new Map();                                // tokenId -> { el, sig }
let _ticking = false, _hidden = false, _on = false;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
.fud-symbol-mark { position: fixed; pointer-events: none; z-index: ${Z}; transform: translate(-50%, -50%); transition: opacity 450ms ease; }
.fud-symbol-mark.is-anim-hidden { opacity: 0 !important; }
.fud-symbol-mark .pl { position: absolute; inset: -9%; border-radius: 50%; background: radial-gradient(circle, rgba(14,10,18,.72) 45%, rgba(14,10,18,.35) 66%, rgba(14,10,18,0) 74%); box-shadow: 0 0 0 1.5px rgba(var(--rgb), .55) inset; }
.fud-symbol-mark img { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; border: 0 !important; outline: 0 !important; background: none !important;
  filter: drop-shadow(0 0 4px rgba(var(--rgb), ${HELD.glow})) drop-shadow(0 0 12px rgba(var(--rgb), ${HELD.glow * 0.8})); animation: fudSymBreathe ${HELD.periodMs}ms ease-in-out infinite; }
.fud-symbol-mark .ch { position: absolute; right: -14%; bottom: -10%; font-size: var(--fs, 14px); line-height: 1.35; width: 1.35em; text-align: center; border-radius: 50%; background: #f6efe0; color: #3a3228; box-shadow: 0 0 0 1.5px #7a6a55, 0 1px 3px rgba(0,0,0,.5); }
.fud-symbol-mark .ch:empty { display: none; }
.fud-symbol-mark.in:not(.is-anim-hidden) { animation: fudSymIn 380ms cubic-bezier(.2,1.4,.4,1); }
@keyframes fudSymBreathe { 0%,100% { opacity: .9; } 50% { opacity: 1; filter: drop-shadow(0 0 6px rgba(var(--rgb), ${HELD.glow})) drop-shadow(0 0 18px rgba(var(--rgb), ${HELD.glow})); } }
@keyframes fudSymIn { 0% { transform: translate(-50%, -20%) scale(1.5); opacity: 0; } 100% { transform: translate(-50%, -50%) scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .fud-symbol-mark img, .fud-symbol-mark.in { animation: none !important; } }
`;
  document.head.appendChild(st);
}

const inBattle = () => {
  try { if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat) return true; } catch { /* players have no director */ }
  return document.querySelector(".dhud-root, .dhud-plate-root, .gmd-root") != null;   // the battle HUD is up on this client
};

function bodyRect(token) {
  const rect = canvas.app.view.getBoundingClientRect();
  try {
    const b = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMeshBounds?.(token) ?? token.mesh?.getBounds?.();
    if (b && b.width > 0 && b.height > 0) return { left: rect.left + b.x, top: rect.top + b.y, width: b.width, height: b.height };
  } catch { /* fall through */ }
  return null;
}

function drop(id) { const r = _marks.get(id); if (!r) return; try { r.el.remove(); } catch { /* gone */ } _marks.delete(id); if (!_marks.size && _ticking) { PIXI.Ticker.shared.remove(tick); _ticking = false; } }

function sync(token) {
  const actor = token?.actor, eff = actor ? symbolBorneBy(actor) : null;
  if (!eff || !inBattle()) { drop(token?.id); return; }
  ensureStyles();
  const d = symbolData(eff), sig = `${eff.uuid}|${d.key}|${d.choice ?? ""}`;
  let r = _marks.get(token.id);
  if (r?.sig === sig) return;
  if (!r) {
    const el = document.createElement("div");
    el.className = "fud-symbol-mark" + (_hidden ? " is-anim-hidden" : "");
    el.innerHTML = `<span class="pl"></span><img alt=""><span class="ch"></span>`;
    document.body.appendChild(el);
    r = { el, sig: null };
    _marks.set(token.id, r);
    if (!_ticking) { PIXI.Ticker.shared.add(tick); _ticking = true; }
  }
  r.sig = sig;
  r.el.style.setProperty("--rgb", SYMBOL_RGB[d.key] ?? "255,255,255");
  r.el.querySelector("img").src = eff.img ?? "";
  r.el.querySelector(".ch").textContent = String(d.chip ?? "");
  r.el.title = eff.name;
  r.el.classList.remove("in"); void r.el.offsetWidth; r.el.classList.add("in");
}

function tick() {
  for (const [id, r] of _marks) {
    const token = canvas?.tokens?.get?.(id);
    if (!token || token.destroyed) { r.miss = (r.miss ?? 0) + 1; if (r.miss > 30) drop(id); else r.el.style.opacity = "0"; continue; }
    r.miss = 0;
    const b = bodyRect(token);
    if (!b) { r.el.style.opacity = "0"; continue; }
    const k = b.height / HELD.refBody, s = Math.max(24, Math.min(110, b.height * HELD.size));
    const brand = readMark(token.actor) ? Math.min(130, Math.max(46, Math.max(b.width, b.height) * 0.42)) * 1.12 : 0;   // the brand badge keeps its place
    const y = b.top - s / 2 - HELD.gap * k - brand - Math.sin(performance.now() / HELD.periodMs * Math.PI * 2 + token.x) * HELD.bob * k;
    Object.assign(r.el.style, { left: `${b.left + b.width / 2}px`, top: `${y}px`, width: `${s}px`, height: `${s}px`, opacity: token.visible === false ? "0" : String(token.alpha ?? 1) });
    r.el.style.setProperty("--fs", `${s * 0.34}px`);
  }
}

export function rescanSymbolMarks() {
  for (const id of [..._marks.keys()]) if (!canvas?.tokens?.get?.(id)) drop(id);
  for (const t of canvas?.tokens?.placeables ?? []) try { sync(t); } catch (e) { warn("symbol-mark: sync threw", e); }
}

export function initSymbolMark() {
  if (_on) return;
  _on = true;
  const onAe = (eff) => {
    const actor = eff?.parent;
    if (actor?.documentName !== "Actor" || !symbolData(eff)) return;
    for (const t of actor.getActiveTokens?.() ?? []) try { sync(t); } catch (e) { warn("symbol-mark: sync threw", e); }
    try { Hooks.callAll("fuSymbolsChanged", eff.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? null); } catch { /* cosmetic */ }
  };
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(h, onAe);
  Hooks.on("createToken", (d) => { if (d?.actor) setTimeout(() => { const t = d.object; if (t) sync(t); }, 100); });
  Hooks.on("deleteToken", (d) => drop(d?.id));
  Hooks.on("canvasReady", () => setTimeout(rescanSymbolMarks, 300));
  Hooks.on("fuBattleMarksHidden", (hidden) => { _hidden = !!hidden; for (const r of _marks.values()) r.el.classList.toggle("is-anim-hidden", _hidden); });
  // the battle starting / ending changes nothing on the effect itself: look again now and then while any token is up
  setInterval(() => { if (canvas?.ready) rescanSymbolMarks(); }, 4000);
  log("symbol-mark: watcher installed");
}
