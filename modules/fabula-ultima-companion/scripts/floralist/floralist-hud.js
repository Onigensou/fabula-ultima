/**
 * Floralist — the Garden panel (port of the approved mockup r8: class-design/nfa-classes/hud/garden-hud.{js,css}, layout B).
 * ---------------------------------------------------------------------------
 * Docked above this client's control plate (the Chanter composer's spot), CLOSED by default: it opens only for
 * Chloromancy / Graft (pick a seed: click a packet then Plant / Graft, click the plot, Enter/Space, or drag it onto the
 * plot), for the turn-end asks (spec.ask), or when the plate chip is clicked (peek). It closes on confirm / skip / ×.
 *
 *   openGarden({ spec, externalCancel, mirror }) → Promise<{ seed } | { pick } | null>
 *     spec = floralist-garden.js baseSpec() + { mode: "plant" | "graft" | "ask" | "peek", ask?: { kind, seed?, icon?, title, sub,
 *            options: [{ id, label, sub, img?, pre?, dim?, sw? }], skip? } }
 *   watchGarden({ spec }) → { apply(state), close() }   the other players' read-only copy (mirror over socketlib)
 * Plant sprites: assets/floralist/plant-<seedId>.png, 5 frames of 48 × 48 (just planted, T 1 sprout, T 2 leaves, T 3 bud, T 4 open).
 */
const MODULE_ID = "fabula-ultima-companion";
import { hostClassHud, gmRoute, watchAudience } from "../shared/class-hud-host.js";
const ROOT_ID = "fu-floralist-garden";
const CSS_ID = "fu-floralist-garden-css";
const ACTION = "FU_FLORALIST_GARDEN_WATCH";
const TAG = "[FU Floralist]";
const SPR = (id) => `modules/${MODULE_ID}/assets/floralist/plant-${id}.png`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TCOL = { earth: "#b38a4a", fire: "#ff6a2c", ice: "#8fd8ff", light: "#fff2a8", air: "#9ff2c8", bolt: "#ffe14a" };
const TNAME = { earth: "Earth", fire: "Fire", ice: "Ice", light: "Light", air: "Air", bolt: "Bolt" };
const STATUS_RE = /\b(dazed|enraged|shaken|poisoned|slow|weak)\b/gi;

let _linked = null;
async function linker() {
  if (_linked) return;
  try { _linked = (await import("../linked-text/lt-render.js")).renderLinkedText; } catch { _linked = null; }
  if (!_linked) _linked = (s) => s;
}
/** Book text with its status words as the game's hover links (never inline explanations). */
const fx = (text) => {
  const s = esc(text);
  try { return _linked(s.replace(STATUS_RE, (w) => `@Status[${w}]`)); } catch { return s; }
};

// ── the ring: 4 arcs, filled ones in the seed colour ──
export function ring(t, col, size = 44, w = 5, popIdx = -1) {
  const c = size / 2, r = c - w / 2 - 1, C = 2 * Math.PI * r, seg = C / 4, gap = 3;
  let s = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="#1b2418" stroke="none"/>`;
  for (let i = 0; i < 4; i++) s += `<circle class="seg${i === popIdx ? " pop" : ""}" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${i < t ? col : "rgba(255,255,255,.16)"}" stroke-width="${w}" stroke-dasharray="${seg - gap} ${C - seg + gap}" stroke-dashoffset="${-(i * seg) + C / 4}" transform="rotate(-90 ${c} ${c})" stroke-linecap="butt"/>`;
  return s + "</svg>";
}
const rowAt = (s, t) => s?.rows?.find((r) => t >= r.lo && t <= r.hi) ?? null;

function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  const P = `#${ROOT_ID}`;
  s.textContent = `
${P} { position: fixed; inset: 0; z-index: 97; pointer-events: none; font-family: Inter, Signika, sans-serif; color: #3a3228; }
${P} .host { position: absolute; left: 924px; bottom: 186px; width: 600px; transform-origin: 0 100%; pointer-events: auto; }
${P} .fl-card { position: relative; box-sizing: border-box; padding: 0 10px 10px; border-radius: 14px 14px 8px 8px; transform-origin: 50% 100%;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); color: #3a3228;
  box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 0 0 4px #2a2620, 0 0 0 6px #b7935a, 0 -10px 30px rgba(0,0,0,.45), 0 0 30px color-mix(in srgb, var(--sc) 40%, transparent);
  animation: flRise .42s cubic-bezier(.3,1.4,.5,1) both; }
${P} .fl-card * { box-sizing: border-box; }
${P} .fl-card::after { content: ""; position: absolute; left: 190px; bottom: -14px; width: 22px; height: 12px; background: #b7935a; clip-path: polygon(0 0, 100% 0, 50% 100%); }
@keyframes flRise { 0% { transform: translateY(40px) scaleY(.4); opacity: 0; } 60% { transform: translateY(-4px) scaleY(1.04); opacity: 1; } 100% { transform: none; } }
${P} .fl-card.ro { filter: saturate(.92); }
${P} .fl-top { display: flex; align-items: center; gap: 10px; height: 46px; margin: 0 -10px 8px; padding: 0 10px 0 8px; border-radius: 12px 12px 0 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--sc) 45%, #1e2a1c), #19221a); color: #f1f6e4; border-bottom: 2px solid #b7935a; }
${P} .fl-top > img { width: 34px; height: 34px; border-radius: 8px; box-shadow: 0 0 0 2px #b7935a; border: 0; }
${P} .fl-title { display: flex; flex-direction: column; line-height: 1.1; flex: 1; min-width: 0; }
${P} .fl-title b { font: italic 800 19px Signika, sans-serif; text-shadow: 0 1px 0 #000; }
${P} .fl-title small { font: 600 11.5px Inter, sans-serif; color: #cfdcc0; font-style: italic; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${P} .fl-pill { flex: none; padding: 3px 10px; border-radius: 10px; font: 800 12px Inter, sans-serif; background: #e8a43a; color: #2a1a08; }
${P} .fl-pill.watch { background: #6b8ab0; color: #fff; }
${P} .fl-x { flex: none; width: 28px; height: 28px; border-radius: 8px; border: 0; cursor: pointer; font: 900 17px Inter, sans-serif; color: #f1f6e4; background: rgba(255,255,255,.14); line-height: 1; padding: 0; }
${P} .fl-x:hover { background: rgba(255,255,255,.28); }
${P} .fl-pot { position: relative; width: 40px; height: 40px; flex: none; }
${P} .fl-pot svg { position: absolute; inset: 0; }
${P} .fl-pot .seg.pop { animation: flSeg .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes flSeg { 0% { stroke-width: 9; } 100% { stroke-width: 5; } }
${P} .fl-pot.pop { animation: flJelly .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes flJelly { 0% { transform: scale(1); } 35% { transform: scale(1.18, .86); } 65% { transform: scale(.94, 1.06); } 100% { transform: none; } }
${P} .fl-foot { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
${P} .fl-fx { display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px; border-radius: 9px; font: 700 12px Inter, sans-serif; background: #ece4d2; border: 1px solid rgba(58,50,40,.2); }
${P} .fl-fx.on { background: color-mix(in srgb, var(--sc) 30%, #fffaf0); border-color: var(--sc); }
${P} .fl-fx.off { opacity: .5; }
${P} .fl-fx img { width: 18px; height: 18px; border-radius: 4px; border: 0; }
${P} .fl-ask { margin: 0 -10px 0; padding: 8px 10px 10px; border-radius: 12px 12px 0 0; background: linear-gradient(180deg, #23361f, #172515); color: #e9f2dc; }
${P} .fl-ask + .fl-top { border-radius: 0; }
${P} .fl-askh { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
${P} .fl-askh img { width: 30px; height: 30px; border-radius: 6px; box-shadow: 0 0 0 2px #e8a43a; border: 0; }
${P} .fl-askh b { font: italic 800 18px Signika, sans-serif; }
${P} .fl-askh small { flex: 1; font: 600 11.5px Inter, sans-serif; color: #c9dbb8; }
${P} .fl-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 7px; }
${P} .fl-opt { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border-radius: 10px; text-align: left; cursor: pointer; color: #2a3a1a; border: 0; margin: 0; line-height: 1.25;
  background: linear-gradient(#fbf6ea, #e9dfc6); box-shadow: 0 0 0 1px #8a7457, 0 2px 0 #6b5a3c; font: 600 12.5px Inter, sans-serif; }
${P} .fl-opt b { display: block; font: 800 14px Signika, sans-serif; color: #2d5a1a; }
${P} .fl-opt.pre { box-shadow: 0 0 0 3px #e8a43a, 0 2px 0 #6b5a3c; }
${P} .fl-opt.dim { opacity: .45; }
${P} .fl-opt img { width: 30px; height: 30px; border-radius: 6px; flex: none; border: 0; object-fit: cover; }
${P} .fl-opt .sw { width: 16px; height: 16px; border-radius: 50%; flex: none; box-shadow: 0 0 0 2px rgba(0,0,0,.25); }
${P} .fl-opt:active { transform: scale(1.06, .9); transition: transform .07s; }
${P} .fl-wait { font: 700 14px Inter, sans-serif; color: #e9f2dc; padding: 4px 2px; }
${P} .fl-wait i { display: inline-block; animation: flDots 1.2s infinite; font-style: normal; }
@keyframes flDots { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }
${P} .pv-btn { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 30px; width: auto; padding: 0 11px; border-radius: 9px; cursor: pointer; border: 0; margin: 0;
  background: linear-gradient(#fbf6ea, #e2d6ba); box-shadow: 0 0 0 1px #8a7457; font: 700 13px Inter, sans-serif; color: #3a3228; }
${P} .fl-bmain { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px; align-items: stretch; }
${P} .fl-plot { position: relative; width: 96px; height: 112px; border-radius: 10px; display: grid; place-items: end center; overflow: hidden;
  background: radial-gradient(ellipse 60% 22% at 50% 84%, rgba(110,74,44,.22), transparent 70%), linear-gradient(180deg, #f6f1e6, #ebe3d0); box-shadow: inset 0 0 0 2px #b7935a, 0 0 0 1px #2a2620; }
${P} .fl-plot.empty { outline: 2px dashed #b7935a; outline-offset: -8px; place-items: center; cursor: pointer; }
${P} .fl-plot.hot { box-shadow: inset 0 0 0 3px #e8a43a, 0 0 0 1px #2a2620, 0 0 16px #e8a43a; }
${P} .fl-plot > * { grid-area: 1 / 1; }
${P} .fl-plot .fl-spr { margin-bottom: 4px; }
${P} .fl-plot.grow .fl-spr { animation: flJelly .55s cubic-bezier(.3,1.6,.5,1); transform-origin: 50% 90%; }
${P} .fl-drop { font: 800 13px/1.1 Signika, sans-serif; color: #8a7457; text-align: center; margin-bottom: 18px; }
${P} .fl-spr { display: block; flex: none; background-size: 500% 100%; background-repeat: no-repeat; image-rendering: pixelated; }
${P} .fl-spr.out { animation: flOut .32s ease-in forwards; transform-origin: 50% 85%; }
${P} .fl-spr.in { animation: flIn .62s cubic-bezier(.3,1.6,.5,1) both; transform-origin: 50% 85%; }
@keyframes flOut { to { transform: scale(.82, .7); opacity: 0; filter: brightness(1.8); } }
@keyframes flIn { 0% { transform: scale(.35, .2); opacity: 0; filter: brightness(2.2); } 30% { opacity: 1; } 55% { transform: scale(1.12, .9); filter: brightness(1.4); } 78% { transform: scale(.96, 1.05); } 100% { transform: none; filter: none; } }
${P} .fl-burst { position: relative; width: 0; height: 0; align-self: end; justify-self: center; margin-bottom: 30px; pointer-events: none; }
${P} .fl-burst i { position: absolute; left: -2px; top: -2px; width: 4px; height: 4px; background: var(--sc); box-shadow: 0 0 4px var(--sc); opacity: 0; animation: flMote .7s .12s ease-out forwards; }
@keyframes flMote { 0% { opacity: 1; transform: rotate(var(--a)) translateY(0); } 100% { opacity: 0; transform: rotate(var(--a)) translateY(calc(-1 * var(--d))); } }
${P} .fl-side { display: flex; flex-direction: column; justify-content: center; gap: 5px; min-width: 0; padding: 3px; }
${P} .fl-now, ${P} .fl-next, ${P} .fl-hint { margin: 0; font: 600 12.5px/1.3 Inter, sans-serif; color: #3a3228; }
${P} .fl-now { padding: 4px 7px; border-radius: 7px; background: color-mix(in srgb, var(--sc) 20%, #fffaf0); box-shadow: inset 0 0 0 2px var(--sc), 0 0 0 2px #e8a43a, 0 0 10px 1px color-mix(in srgb, var(--sc) 70%, #e8a43a); }
${P} .fl-now .cl { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
${P} .fl-now b, ${P} .fl-next b { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 6px; font: 800 10.5px Inter, sans-serif; background: var(--sc); color: #10180e; }
${P} .fl-next { opacity: .7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${P} .fl-next b { background: #e9e1cc; color: #5b4a30; }
${P} .fl-now, ${P} .fl-next { position: relative; }
${P} .fl-now.cut, ${P} .fl-now.full, ${P} .fl-next.cut, ${P} .fl-next.full { cursor: pointer; }
${P} .fl-now.full .cl { display: block; -webkit-line-clamp: unset; overflow: visible; }
${P} .fl-next.full { white-space: normal; opacity: .85; }
${P} .fl-more { display: none; position: absolute; right: 5px; bottom: 3px; padding: 0 5px; border-radius: 5px; font: 800 9.5px/1.5 Inter, sans-serif; font-style: normal; background: #3a3228; color: #f6f1e6; box-shadow: -6px 0 6px 2px color-mix(in srgb, var(--sc) 20%, #fffaf0); }
${P} .fl-next .fl-more { box-shadow: -6px 0 6px 2px #fffaf0; }
${P} .cut > .fl-more, ${P} .full > .fl-more { display: block; }
${P} .full > .fl-more { position: static; display: inline-block; margin-left: 6px; box-shadow: none; }
${P} .cut > .fl-more::before { content: "more ▾"; }
${P} .full > .fl-more::before { content: "less ▴"; }
${P} .fl-peek { display: flex; flex-direction: column; gap: 4px; font: 600 11.5px/1.3 Inter, sans-serif; max-height: 190px; overflow: auto; padding: 4px; }
${P} .fl-row { display: grid; grid-template-columns: 42px minmax(0, 1fr); align-items: start; gap: 7px; padding: 4px 6px 4px 4px; border-radius: 7px;
  background: rgba(255,255,255,.45); box-shadow: inset 0 0 0 1px rgba(58,50,40,.14); }
${P} .fl-row > em { display: grid; place-items: center; height: 20px; border-radius: 5px; font: 800 11px Inter, sans-serif; font-style: normal; white-space: nowrap;
  background: color-mix(in srgb, var(--rc) 55%, #3a3228); color: #fff; text-shadow: 0 1px 0 rgba(0,0,0,.35); }
${P} .fl-row > span i { font-style: normal; display: inline-block; margin-right: 5px; padding: 0 5px; border-radius: 5px; font: 800 9.5px/15px Inter, sans-serif; letter-spacing: .03em; vertical-align: 1px; }
${P} .fl-row.now { background: color-mix(in srgb, var(--rc) 24%, #fffaf0); box-shadow: inset 0 0 0 2px var(--rc), 0 0 0 2px #e8a43a, 0 0 10px 1px color-mix(in srgb, var(--rc) 70%, #e8a43a); }
${P} .fl-row.now > span i { background: var(--rc); color: #10180e; }
${P} .fl-row.next > span i { background: #e9e1cc; color: #5b4a30; box-shadow: inset 0 0 0 1px #b7935a; }
${P} .fl-row.past { opacity: .45; }
${P} .fl-row.extra { grid-template-columns: minmax(0, 1fr); font-style: italic; }
${P} .fl-peekh { display: flex; align-items: center; gap: 8px; }
${P} .fl-peek b { font: 800 14px Signika, sans-serif; color: #2d5a1a; }
${P} .fl-peek > em { font-style: normal; font-weight: 800; margin-right: 5px; padding: 0 5px; border-radius: 5px; background: #3a3228; color: #f6f1e6; }
${P} .fl-go { margin-left: auto; flex: none; height: 26px; width: auto; padding: 0 12px; border: 0; border-radius: 8px; cursor: pointer; font: 800 12px Inter, sans-serif; color: #10180e;
  background: linear-gradient(#f6c25a, #e8a43a); box-shadow: 0 0 0 1px #6b5a3c, 0 2px 0 #6b5a3c; line-height: 1; }
${P} .fl-go:disabled { cursor: default; opacity: .5; filter: grayscale(.6); }
${P} .fl-go:not(:disabled):active { transform: scale(1.08, .9); transition: transform .07s; }
${P} .fl-shelf { display: flex; align-items: center; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(58,50,40,.18); }
${P} .fl-pkt { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 38px; height: 38px; padding: 0; border-radius: 50%; cursor: grab; touch-action: none; user-select: none;
  background: linear-gradient(#fbf6ea, #e9dfc6); box-shadow: 0 0 0 1px #8a7457, 0 2px 0 #6b5a3c; }
${P} .fl-pkt img { width: 32px; height: 32px; border-radius: 50%; box-shadow: 0 0 0 2px var(--pc); pointer-events: none; border: 0; }
${P} .fl-pkt.cur { opacity: .45; cursor: default; }
${P} .fl-pkt.hv { box-shadow: 0 0 0 3px #e8a43a, 0 2px 0 #6b5a3c; }
${P} .fl-pkt:hover { transform: translateY(-2px) scale(1.05); transition: transform .18s cubic-bezier(.3,1.6,.5,1); }
${P} .fl-pkt:focus-visible { outline: 3px solid #e8a43a; outline-offset: 2px; }
${P} .fl-shelf .fl-go { margin-left: 8px; height: 32px; padding: 0 18px; min-width: 96px; font-size: 13px; }
${P} .fl-shl { margin-left: auto; font: 600 10.5px Inter, sans-serif; color: #8a7457; white-space: nowrap; }
.fl-ghost { position: fixed; z-index: 9999; width: 48px; height: 48px; margin: -24px 0 0 -24px; border-radius: 50%; pointer-events: none; box-shadow: 0 0 0 3px #e8a43a, 0 8px 18px rgba(0,0,0,.5); animation: flJelly .4s cubic-bezier(.3,1.6,.5,1); }
@media (prefers-reduced-motion: reduce) { ${P} .fl-card, ${P} .fl-spr, ${P} .fl-pot { animation: none !important; } }
`;
  document.head.appendChild(s);
}

// ── dock above this client's plate (the Chanter composer's rule) ──
function placeHost(root) {
  const host = root.querySelector(".host");
  if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  let left = 924, bottom = 186, s = 1;
  if (r && r.width) {
    const tr = getComputedStyle(unit.closest(".dhud-plate-root")).transform;
    const m = /matrix\(([^,]+)/.exec(tr ?? "");
    s = m ? Number(m[1]) || 1 : 1;
    left = r.left + 66 * s;
    bottom = window.innerHeight - r.bottom + 164 * s;
  }
  const w = 600 * s + 16;
  left = Math.max(8, Math.min(left, window.innerWidth - w));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}

function morphNode(o, n) {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
  if (o.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  if (o.nodeType !== 1) return;
  for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
  for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
  morphKids(o, n);
}
function morphKids(o, n) { const nk = [...n.childNodes]; nk.forEach((c, i) => { const oc = o.childNodes[i]; if (!oc) o.appendChild(c); else morphNode(oc, c); }); while (o.childNodes.length > nk.length) o.lastChild.remove(); }
function morphInto(el, html) { const t = document.createElement(el.tagName); t.innerHTML = html; morphKids(el, t); }

// ── socket (the owner's copy → the other players) ──
let _socket = null;
const _views = new Map();
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { receive(msg).catch((e) => console.warn(TAG, "garden watch failed", e)); });
  } catch (e) { console.warn(TAG, "garden watch socket failed", e); _socket = null; }
  return _socket;
}
function sendWatch(msg) {
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); } catch (e) { console.warn(TAG, "garden watch send failed", e); }
}
async function receive(msg, { force = false } = {}) {
  if (!msg?.id) return;
  // GM: a playable garden docked on the desk follows the Floralist (Watch); otherwise the watch copy docks there.
  if (!force && gmRoute("floralist", msg)) return;
  if (msg.op === "open") {
    for (const v of _views.values()) v.close?.();
    _views.clear();
    const h = await watchGarden({ spec: msg.spec ?? {} });
    _views.set(msg.id, h);
    return;
  }
  const h = _views.get(msg.id);
  if (!h) return;
  if (msg.op === "state") h.apply(msg.state ?? {});
  if (msg.op === "close") { _views.delete(msg.id); h.close(); }
}
Hooks.once("ready", () => {
  ensureSocket();
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.floralistGardenWatch = Object.freeze({ receive: (msg) => receive(msg, { force: true }), views: () => _views.size });
});

/** Open the panel; resolves with the answer (null on close / skip / externalCancel). */
export async function openGarden({ spec = {}, externalCancel = null, mirror = false } = {}) {
  return (await mountGarden({ spec, externalCancel, mirror })).result;
}
export async function watchGarden({ spec = {} } = {}) {
  const h = await mountGarden({ spec, watch: true });
  return { apply: h.apply, close: h.close };
}
export function isOpen() { return !!document.getElementById(ROOT_ID); }
export function closeGarden() { document.getElementById(ROOT_ID)?.__flFinish?.(null); }

async function mountGarden({ spec = {}, externalCancel = null, mirror = false, watch = false } = {}) {
  await linker();
  ensureStyles();
  if (watch && document.querySelector(`#${ROOT_ID}:not(.is-watch)`)) return { result: Promise.resolve(null), apply: () => {}, close: () => {} };
  document.getElementById(ROOT_ID)?.__flFinish?.(null);
  document.getElementById(ROOT_ID)?.remove();
  const mid = mirror ? (foundry.utils?.randomID?.() ?? `fg-${Date.now()}`) : null;
  const send = (msg) => { if (mid) sendWatch({ ...msg, id: mid }); };

  const SEEDS = spec.seeds ?? [];
  const SEED = Object.fromEntries(SEEDS.map((s) => [s.id, s]));
  const known = (spec.known ?? []).filter((id) => SEED[id]);
  const G = spec.garden ?? { seed: null, t: 0, pick: {} };
  const icons = spec.icons ?? {};
  const mode = spec.mode ?? "peek";
  const H = { full: false, hover: null, shown: null, pop: !!spec.pop, ro: watch, ask: spec.ask ?? null, waiting: false };
  const p = () => !!G.seed && !!SEED[G.seed];

  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.dataset.mode = spec.mode ?? "peek";
  if (watch) root.classList.add("is-watch");
  root.innerHTML = `<div class="host"></div>`;
  document.body.appendChild(root);
  const host = root.querySelector(".host");
  // Owner: above the plate. Watchers: above the Floralist's party card. GM: docked in the desk (class-hud-host.js).
  const hudHost = hostClassHud({ root, host, kind: "floralist", actorRef: spec.actorUuid, watch, ownerPlace: placeHost, apply: (st) => apply(st), label: "Garden", sfx: { sel: "[data-flz],[data-seed],button" } });

  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  const finish = (val) => {
    if (done) return;
    done = true;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("keydown", onEsc, true);
    hudHost.release();
    drag?.ghost?.remove();
    root.remove();
    send({ op: "close" });
    resolveFn(val);
  };
  root.__flFinish = finish;
  externalCancel?.then?.(() => finish(null));

  const spr = (id, k, w, cls = "") => `<span class="fl-spr${cls}" style="width:${w}px;height:${w}px;background-image:url(${SPR(id)});background-position:${k * 25}% 0"></span>`;
  const BURST = `<span class="fl-burst">${Array.from({ length: 10 }, (_, i) => `<i style="--a:${i * 36}deg;--d:${18 + (i % 3) * 7}px"></i>`).join("")}</span>`;
  function plotSprites(s) {
    const cur = { id: s.id, k: Math.min(4, G.t) }, old = H.shown, change = H.pop && old && (old.id !== cur.id || old.k !== cur.k);
    H.shown = cur;
    return change ? spr(old.id, old.k, 96, " out") + spr(cur.id, cur.k, 96, " in") + BURST : spr(cur.id, cur.k, 96);
  }

  function askHTML() {
    if (H.ro && H.ask) return `<div class="fl-ask"><div class="fl-wait">${esc(spec.actorName)} is choosing<i>…</i></div></div>`;
    const a = H.ask;
    if (!a) return "";
    const img = a.seed ? SEED[a.seed]?.icon : icons[a.icon];
    return `<div class="fl-ask"><div class="fl-askh">${img ? `<img src="${esc(img)}" alt="">` : ""}<b>${esc(a.title)}</b><small>${esc(a.sub)}</small>${a.skip ? '<button type="button" class="pv-btn" data-flz="skip">Skip</button>' : ""}</div>
      <div class="fl-opts">${(a.options ?? []).map((o) => `<button type="button" class="fl-opt${o.pre || a.pre === o.id ? " pre" : ""}${o.dim ? " dim" : ""}" data-flz="pick" data-v="${esc(o.id)}">${o.sw ? `<span class="sw" style="background:${TCOL[o.sw] ?? "#ccc"}"></span>` : o.img ? `<img src="${esc(o.img)}" alt="">` : ""}<span><b>${esc(o.label)}</b>${fx(o.sub ?? "")}</span></button>`).join("")}</div></div>`;
  }

  const TIP_GRAFT = "Graft (an action): swap the planted seed for another seed you have discovered. The Growth Clock keeps its filled sections.";
  const TIP_THUMB = "Green Thumb: when the Growth Clock fills, you may fill 1 more or 1 fewer section. Once, until the Clock is empty again. Your magiseeds' damage also ignores Resistances.";
  function bedHTML() {
    const ro = H.ro, planted = p(), s = planted ? SEED[G.seed] : null, live = planted ? rowAt(s, G.t) : null, next = planted && G.t < 3 ? rowAt(s, G.t + 1) : null;
    const picking = !ro && (mode === "plant" || mode === "graft");
    const hv = H.hover ? SEED[H.hover] : null;
    const head = `<div class="fl-top"><img src="${esc(planted ? s.icon : icons.chloro)}" alt=""><span class="fl-title"><b>${planted ? esc(s.n) : "Garden"}</b><small>${planted ? esc(s.line) : picking ? "Empty · pick a seed below" : "Empty · plant with Chloromancy"}</small></span>
      ${planted ? `<span class="fl-pot${H.pop ? " pop" : ""}" title="Growth Clock ${G.t}/4">${ring(G.t, s.col, 40, 5, H.pop ? G.t - 1 : -1)}</span>` : ""}${ro ? `<span class="fl-pill watch">Watching · ${esc(spec.actorName)}</span>` : planted ? `<span class="fl-pill">Growth ${G.t}/4</span>` : '<span class="fl-pill">Chloromancy · 20 MP</span>'}${ro || H.ask ? "" : '<button type="button" class="fl-x" data-flz="close" aria-label="Close the garden">×</button>'}</div>`;
    let txt;
    if (hv) {
      const same = planted && hv.id === G.seed;
      txt = `<div class="fl-peek"><div class="fl-peekh"><b>${esc(hv.n)}</b></div>${hv.rows.map((r) => {
        const st = !planted ? "" : same && G.t >= r.lo && G.t <= r.hi ? "now" : G.t + 1 >= r.lo && G.t + 1 <= r.hi && G.t < 4 ? "next" : same && r.hi < G.t ? "past" : "";
        const tag = st === "now" ? "CURRENT" : st === "next" ? (same ? "NEXT" : "AFTER GRAFT") : "";
        return `<div class="fl-row${st ? " " + st : ""}" style="--rc:${hv.col}"><em>T ${r.lo}${r.hi !== r.lo ? "-" + r.hi : ""}</em><span>${tag ? `<i>${tag}</i>` : ""}${fx(r.text)}</span></div>`; }).join("")}${hv.extra ? `<div class="fl-row extra"><span>${fx(hv.extra)}</span></div>` : ""}</div>`;
    } else if (!planted) {
      txt = picking ? `<p class="fl-hint">Click a seed, then <b>Plant</b> (20 MP), or drag it onto the plot. Click a seed to read it.</p>`
        : `<p class="fl-hint">Plant a seed with <b>Chloromancy</b> (an action, 20 MP). A different seed on a plant with 1+ sections lit is <b>Graft</b> (the Clock stays).</p>`;
    } else {
      txt = `<p class="fl-now${H.full ? " full" : ""}" data-flx="1"><span class="cl"><b>${G.t ? "Current" : "Planted"}</b>${G.t >= 4 ? "Full bloom: it leaves your garden now and the Clock empties." : live ? fx(live.text) : G.t ? "No effect at this section." : "T 1 starts after your next turn end."}</span><i class="fl-more"></i></p>${next ? `<p class="fl-next${H.full ? " full" : ""}" data-flx="1"><b>Next</b>${fx(next.text)}<i class="fl-more"></i></p>` : ""}`;
    }
    const pickEl = planted ? G.pick?.[G.seed] : null;
    const chips = planted && !hv ? [`<span class="fl-fx${G.t >= 1 ? "" : " off"}" data-tooltip="${esc(TIP_GRAFT + (G.t >= 1 ? " Ready now." : " Needs 1 filled section."))}">${icons.graft ? `<img src="${esc(icons.graft)}" alt="">` : ""}Graft ${G.t >= 1 ? "ready" : "needs 1 section"}</span>`,
      s.types && pickEl && live ? `<span class="fl-fx on" data-tooltip="${esc(`Your party deals ${TNAME[pickEl].toLowerCase()} damage while this effect lasts.`)}"><span style="width:10px;height:10px;border-radius:50%;background:${TCOL[pickEl]}"></span>${TNAME[pickEl]}</span>` : "",
      spec.thumb ? `<span class="fl-fx${G.thumbSpent ? " off" : " on"}" data-tooltip="${esc(TIP_THUMB + (G.thumbSpent ? " Used: back when the Clock empties." : " Ready."))}">${icons.thumb ? `<img src="${esc(icons.thumb)}" alt="">` : ""}Green Thumb</span>` : ""].join("") : "";
    const hvSame = planted && hv && hv.id === G.seed, hvEarly = planted && hv && !hvSame && G.t < 1;
    const goDis = !hv || hvSame || hvEarly;
    const goLbl = planted ? "Graft" : "Plant";
    const goWhy = !hv ? "Click a seed first." : hvSame ? "That seed is already growing." : hvEarly ? "Needs 1 filled section." : "";
    const goTip = (planted ? TIP_GRAFT : "Plant (Chloromancy, an action, 20 MP): put the seed in your empty garden.") + (goWhy ? " " + goWhy : "");
    const shelf = ro || !picking ? "" : `<div class="fl-shelf">${known.map((id) => { const k = SEED[id], cur = planted && id === G.seed;
      return `<span class="fl-pkt${cur ? " cur" : ""}${hv && hv.id === id ? " hv" : ""}" data-seed="${id}" role="button" tabindex="0" aria-pressed="${!!(hv && hv.id === id)}" style="--pc:${k.col}" data-tooltip="${esc(k.n)}"><img src="${esc(k.icon)}" alt="" draggable="false"></span>`; }).join("")}<span class="fl-shl">${hv ? "or drag it onto the plot" : "click a seed to read it · drag onto the plot"}</span><button type="button" class="fl-go" data-flz="go" data-tooltip="${esc(goTip)}"${goDis ? " disabled" : ""}>${goLbl}</button></div>`;
    const plot = planted ? plotSprites(s) : (H.shown = null, picking && H.hover ? '<span class="fl-drop">Click to<br>plant</span>' : `<span class="fl-drop">${picking ? "Pick<br>a seed" : "Empty"}</span>`);
    return `<div class="fl-card fl-bed${ro ? " ro" : ""}" style="--sc:${planted ? s.col : "#8fe39a"}">${askHTML()}${head}
      <div class="fl-bmain"><div class="fl-plot${planted ? "" : " empty"}${H.pop ? " grow" : ""}" data-drop="1">${plot}</div>
        <div class="fl-side">${txt}${chips ? `<div class="fl-foot">${chips}</div>` : ""}</div></div>${shelf}</div>`;
  }

  function paint() {
    morphInto(host, bedHTML());
    for (const el of host.querySelectorAll("[data-flx]")) {
      if (el.classList.contains("full")) continue;
      const c = el.querySelector(".cl") ?? el;
      el.classList.toggle("cut", c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1);
    }
    hudHost.place();
    H.pop = false;
    if (mid) send({ op: "state", state: { G, ask: !!H.ask, hover: H.hover } });
  }
  function apply(st = {}) { if (st.G) Object.assign(G, st.G); H.pop = !!st.pop; H.ask = st.ask ? (H.ask ?? { title: "", sub: "", options: [] }) : null; paint(); }

  const canPick = (id) => {
    if (!known.includes(id)) return false;
    if (mode === "plant") return !p();
    if (mode === "graft") return p() && id !== G.seed && G.t >= 1;
    return false;
  };
  function drop(id) {
    if (H.ro || !canPick(id)) { if (mode === "graft" && id === G.seed) ui.notifications?.info(`${SEED[id].n} is already growing.`); return; }
    finish({ seed: id });
  }

  host.addEventListener("click", (e) => {
    const fx1 = e.target.closest("[data-flx]");
    if (fx1 && (fx1.classList.contains("cut") || fx1.classList.contains("full"))) { H.full = !H.full; paint(); return; }
    if (H.ro || hudHost.locked) return;
    const pl = e.target.closest("[data-drop]"); if (pl && H.hover) { drop(H.hover); return; }
    const z = e.target.closest("[data-flz]"); if (!z) return;
    const k = z.dataset.flz;
    if (k === "go") { if (H.hover) drop(H.hover); return; }
    if (k === "close") { finish(null); return; }
    if (k === "skip") { finish({ pick: null }); return; }
    if (k === "pick") { finish({ pick: z.dataset.v }); return; }
  });
  // keyboard: Enter / Space on a packet selects it (the click path without a mouse)
  host.addEventListener("keydown", (e) => { const k = e.target.closest?.("[data-seed]"); if (!k || (e.key !== "Enter" && e.key !== " ")) return; e.preventDefault(); H.hover = H.hover === k.dataset.seed ? null : k.dataset.seed; paint(); });
  const onEsc = (e) => { if (e.key === "Escape" && !H.ro && !H.ask && !hudHost.locked) { e.stopPropagation(); finish(null); } };
  window.addEventListener("keydown", onEsc, true);

  // drag a seed packet onto the plot (a press with no move = the click path)
  let drag = null;
  host.addEventListener("pointerdown", (e) => { const pk = e.target.closest("[data-seed]"); if (!pk || H.ro) return; e.preventDefault(); drag = { id: pk.dataset.seed, x0: e.clientX, y0: e.clientY, ghost: null }; });
  const onMove = (e) => {
    if (!drag) return;
    if (!drag.ghost && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) { const g = document.createElement("img"); g.src = SEED[drag.id]?.icon ?? ""; g.className = "fl-ghost"; document.body.appendChild(g); drag.ghost = g; }
    if (drag.ghost) { drag.ghost.style.left = e.clientX + "px"; drag.ghost.style.top = e.clientY + "px";
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-drop]"); host.querySelectorAll(".fl-plot").forEach((el) => el.classList.toggle("hot", el === over)); }
  };
  const onUp = (e) => {
    if (!drag) return; const d = drag; drag = null;
    if (!d.ghost) { H.hover = H.hover === d.id ? null : d.id; paint(); return; }
    d.ghost.remove(); host.querySelectorAll(".fl-plot").forEach((el) => el.classList.remove("hot"));
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-drop]"); if (over) drop(d.id);
  };
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);

  if (mid) send({ op: "open", spec: { ...spec, mode: "watch" } });
  paint();
  // a peek with nothing to answer stays until × / Escape / the chip; asks + picks resolve on click
  return { result, apply, close: () => finish(null) };
}
