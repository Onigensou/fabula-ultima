/**
 * Mutant — the Party Menu class page: Therioform look (user 2026-12-21: "like the Pilot's vehicle, a Therioform sprite
 * with an entry point to wire art in; the current form overlays stay the fallback").
 *  - Pick art: the character's own therioform sprite (actor.flags[NS].tfaFormLook = { img, size }, tfa-flags.js). While
 *    any form is active it stands in for the battler (tfa-layers.js); blank = the form overlays (wings, claws, glows...).
 *  - The template the art follows: the battler itself (same facing, feet at the bottom edge, size % of its height).
 * Code entry point: FUCompanion.api.mutant.setTherioformLook(actor, { img, size }) / .therioformLook(actor).
 *
 * Look (mockup tfa-classes/hud-mutant r2, approved 2026-12-21; Tales of Berseria + DMC): the page's own two windows go
 * dark crimson (the menu frame, crumb and party row stay the game's), crimson brush headers, faint claw scratches,
 * frameless stage with a breathing floor glow while a form is active, form-slot runes (DMC Devil Trigger row), claw
 * cursor on the hovered form, and a description bar in the game's linked-text formatting. Only this page changes.
 */
import { registerClassPage } from "../shared/class-pages.js";
import { safeHtml } from "../party-menu/party-menu-ui.js";
import { NS, FLAG_FORM_LOOK, FORMS, formsOf, formLookOf } from "./tfa-flags.js";

const isMutant = (actor) => actor?.type === "character" && !!actor.items?.some?.((i) => i.name === "Theriomorphosis");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const known = (actor) => FORMS.map((f) => actor.items.find((i) => i.name.toLowerCase() === f)).filter(Boolean);
// active forms as items, in the order they were taken (formsOf keeps that order)
const liveForms = (actor) => formsOf(actor).map((f) => actor.items.find((i) => i.name.toLowerCase() === f)).filter(Boolean);
const slotsOf = (actor) => (actor.items?.some?.((i) => i.name === "Greater Theriomorphosis") ? 3 : 2);
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
// the page's sting on open (user 2026-12-21: "Monster 2"); navigation uses the menu's own cursor sounds (api.SND)
const SND_OPEN = FORGE + "Sound/Monster2.ogg";

export async function setTherioformLook(actor, { img = "", size = 100 } = {}) {
  if (!actor?.isOwner) return false;
  const s = Math.max(40, Math.min(250, Math.round(Number(size) || 100)));
  if (!String(img).trim()) await actor.unsetFlag(NS, FLAG_FORM_LOOK);
  else await actor.setFlag(NS, FLAG_FORM_LOOK, { img: String(img).trim(), size: s });
  return true;
}

// ── drawn shapes (mockup constants, ported as they are)
const svgUrl = (s) => "url(\"data:image/svg+xml," + encodeURIComponent(s) + "\")";
const BRUSH = svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 40' preserveAspectRatio='none'><path d='M2 22 C 20 8, 60 6, 110 7 S 185 9, 198 14 L 194 22 C 170 30, 120 34, 70 33 S 18 36, 4 30 Z' fill='#b3263a'/><path d='M8 27 C 50 31, 120 30, 190 19' stroke='#e0485c' stroke-width='3' fill='none' opacity='.7'/><path d='M150 10 L 199 6 L 190 13 Z' fill='#b3263a' opacity='.8'/></svg>`);
const SCRATCH = svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 540' preserveAspectRatio='none'><g fill='none' stroke='rgba(224,72,92,.10)' stroke-linecap='round' opacity='.55'><path d='M430 40 C 470 150, 500 230, 560 330' stroke-width='7'/><path d='M465 30 C 505 140, 530 220, 590 310' stroke-width='5'/><path d='M400 60 C 440 165, 465 250, 520 350' stroke-width='4'/><path d='M40 380 C 90 430, 150 470, 230 520' stroke-width='5'/><path d='M20 410 C 70 455, 120 490, 190 535' stroke-width='3'/></g></svg>`);
const CLAW = `<svg class="mu-claw" viewBox="0 0 34 30" aria-hidden="true"><defs><linearGradient id="mu-cg" x1="0" x2="1"><stop offset="0" stop-color="#5b2aa8"/><stop offset="1" stop-color="#c79bff"/></linearGradient></defs>
  <path d="M2 15 C 8 9, 16 8, 22 10 L 33 4 L 25 12 L 34 15 L 25 18 L 33 26 L 22 20 C 16 22, 8 21, 2 15 Z" fill="url(#mu-cg)" stroke="#2a0d4d" stroke-width="1.2"/>
  <path d="M6 15 C 11 12.5, 16 12.5, 21 14" stroke="#efe0ff" stroke-width="1.2" fill="none" opacity=".8"/></svg>`;

function lookLeft(api) {
  const a = api.actor, look = formLookOf(a), battler = a.prototypeToken?.texture?.src || a.img || "";
  const live = liveForms(a), n = slotsOf(a);
  const art = look.img
    ? `<img class="mu-art" src="${api.esc(look.img)}" alt="" style="height:${Math.min(100, look.size * .8)}%"><span class="mu-tag">Your therioform art</span>`
    : `<img class="mu-art tpl" src="${api.esc(battler)}" alt=""><span class="mu-tag">Template: your battler</span>`;
  const runes = Array.from({ length: n }, (_, i) => { const it = live[i];
    return `<span class="mu-rune${it ? " on" : ""}" data-mu-rune="${i}"${it ? ` data-tooltip="${api.esc(it.name)}"` : ""}>${it ? `<img src="${api.esc(it.img || "icons/svg/aura.svg")}" alt="">` : `<span class="gl"></span>`}</span>`; }).join("");
  const own = a.isOwner ? "" : "disabled";
  return `<div class="fu-cls-mu">
    <span class="mu-brush">Therioform look</span>
    <div class="mu-stage${live.length ? " live" : ""}"><span class="glow"></span><span class="shadow"></span>${art}${live.length ? `<span class="stmp">${live.length} form${live.length > 1 ? "s" : ""} active</span>` : ""}</div>
    <div class="mu-runes"><span class="rl">Form slots<b>${live.length} / ${n}</b></span>${runes}
      <span class="rn">${n === 3 ? "Greater Theriomorphosis: 3 forms" : "Theriomorphosis: up to 2 forms"}</span></div>
    <div class="mu-row"><button type="button" class="mu-b" data-action="mu-pick" ${own}>${look.img ? "Change art" : "Pick art"}</button>
    ${look.img ? `<button type="button" class="mu-b" data-action="mu-clear" ${own}>Use form overlays</button>` : ""}</div>
    ${look.img ? `<label class="mu-size">Size <input type="range" min="40" max="250" step="5" value="${look.size}" data-mu-size ${own}><b>${look.size}%</b></label>`
      : `<p class="mut">Draw your art facing the same way as your battler, feet on the bottom edge. Blank = the form overlays (wings, claws, scales, glows).</p>`}</div>`;
}

function infoBar(api, it, on) {
  if (!it) return "";
  return `<div class="ih"><img src="${api.esc(it.img || "icons/svg/aura.svg")}" alt=""><b>${api.esc(it.name)}</b><span class="st${on ? " on" : ""}">${on ? "Active" : "Learned"}</span></div>
    <div class="lt-desc">${safeHtml(it.system?.props?.description ?? "")}</div>`;
}

const curIndex = (api, have) => Math.min(Math.max(0, api.pv?.muCur ?? 0), Math.max(0, have.length - 1));

function lookRight(api) {
  const a = api.actor, live = formsOf(a), have = known(a), ci = curIndex(api, have);
  const chips = have.length ? have.map((it, i) => { const on = live.includes(it.name.toLowerCase());
    return `<span class="mu-chip${on ? " on" : ""}${i === ci ? " cur" : ""}" data-mu-nav data-mu-i="${i}">${i === ci ? CLAW : ""}<img src="${api.esc(it.img || "icons/svg/aura.svg")}" alt=""><b>${api.esc(cap(it.name.toLowerCase()))}</b></span>`; }).join("")
    : `<span class="mut">No therioforms learned yet.</span>`;
  const cur = have[ci];
  return `<div class="fu-cls-mu">
    <span class="mu-brush">Your therioforms</span>
    <p class="mut mu-hint">● = active now</p>
    <div class="mu-chips">${chips}</div>
    ${cur ? `<div class="mu-info">${infoBar(api, cur, live.includes(cur.name.toLowerCase()))}</div>` : ""}</div>`;
}

// hover moves the claw and swaps the description in place (no full re-render)
function setCur(api, i) {
  const root = api.root(), have = known(api.actor), it = have[i];
  if (!root || !it || (api.pv?.muCur ?? 0) === i) return;
  if (api.pv) api.pv.muCur = i;
  for (const c of root.querySelectorAll(".fu-cls-mu .mu-chip")) {
    const on = +c.dataset.muI === i; c.classList.toggle("cur", on);
    c.querySelector(".mu-claw")?.remove();
    if (on) c.insertAdjacentHTML("afterbegin", CLAW);
  }
  const bar = root.querySelector(".fu-cls-mu .mu-info");
  if (bar) bar.innerHTML = infoBar(api, it, formsOf(api.actor).includes(it.name.toLowerCase()));
  fitInfo(root);
}
// the description bar is pinned to the window's bottom edge: keep the list scrollable above it
function fitInfo(root) {
  const bar = root?.querySelector?.(".pm-detail.fu-cls-mutant .mu-info");
  const sc = root?.querySelector?.(".pm-detail.fu-cls-mutant .pm-scroll");
  if (bar && sc) sc.style.paddingBottom = (bar.offsetHeight + 12) + "px";
}

function pick(api) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return;
  const cur = formLookOf(api.actor);
  new FP({ type: "image", current: cur.img, callback: async (path) => {
    await setTherioformLook(api.actor, { img: path, size: cur.img ? cur.size : 100 });
    api.toast("Therioform look saved"); api.render();
  } }).render(true);
}

const W = "#fud-party-menu .pm-win.fu-cls-mutant";
const CSS = `
/* dark panels: only this page's two windows */
${W} { background: ${SCRATCH} 0 0 / 100% 100% no-repeat, radial-gradient(ellipse at 30% 0%, #2c1219 0, #190b10 55%, #10070a 100%); color: #f1e4e6;
  border-color: #6e1f2c; box-shadow: 0 0 0 2px #2a0d14, 0 10px 28px rgba(0,0,0,.6), inset 0 0 0 1px rgba(224,72,92,.28), inset 0 0 40px rgba(0,0,0,.45); }
${W}::after { background: radial-gradient(#ff8a9a, #9c1f31); }
${W} .pm-tabs { border-bottom-color: rgba(224,72,92,.5); }
${W} .pm-tab { color: #ff9aa8; border-bottom-color: #b3263a; }
${W} .pm-tab.is-on { color: #ff9aa8; text-shadow: 0 0 8px rgba(224,72,92,.55); }
${W} .fu-cls-mu { display: block; color: #f1e4e6; }
${W} .mut { color: #b8949b; font-size: 12px; margin: 0 0 6px; }
/* crimson brush header */
${W} .mu-brush { position: relative; display: inline-block; font: 800 16px Inter, sans-serif; color: #fff6ea; padding: 3px 26px 4px 14px; margin: 0 0 12px;
  letter-spacing: .02em; z-index: 0; text-shadow: 0 1px 0 rgba(60,0,10,.6); }
${W} .mu-brush::before { content: ""; position: absolute; inset: 0 -10px 0 -4px; z-index: -1; background: ${BRUSH} center / 100% 100% no-repeat; }
/* frameless stage: the sprite stands in the panel itself */
${W} .mu-stage { position: relative; height: 218px; margin: 0 0 10px; display: flex; align-items: flex-end; justify-content: center; overflow: visible;
  background: radial-gradient(ellipse 60% 70% at 50% 100%, rgba(120,24,44,.45) 0, rgba(60,12,24,.18) 55%, transparent 80%); }
${W} .mu-stage .shadow { position: absolute; bottom: -8px; left: 50%; width: 140px; height: 40px; margin-left: -70px; border-radius: 50%; background: radial-gradient(closest-side, rgba(0,0,0,.6), transparent); }
${W} .mu-stage .glow { position: absolute; bottom: -40px; left: 50%; width: 360px; height: 120px; margin-left: -180px; border-radius: 50%; pointer-events: none;
  background: radial-gradient(closest-side, rgba(199,155,255,.55), rgba(179,38,58,.35) 55%, transparent); opacity: 0; }
${W} .mu-stage.live .glow { animation: mu-breathe 3.6s ease-in-out infinite; }
@keyframes mu-breathe { 0%, 100% { opacity: .35; transform: scale(.96); } 50% { opacity: .62; transform: scale(1.03); } }
${W} .mu-art { position: relative; height: 178px; max-width: 90%; margin-bottom: 4px; object-fit: contain; image-rendering: pixelated; border: 0 !important; background: none !important; box-shadow: none !important; }
${W} .mu-art.tpl { opacity: .28; filter: grayscale(1) brightness(1.8); }
${W} .mu-tag { position: absolute; left: 2px; top: 8px; font: 700 11px Inter, sans-serif; color: #b8949b; }
${W} .stmp { position: absolute; right: 2px; top: 8px; font: 800 11px Inter, sans-serif; letter-spacing: .08em; color: #c79bff; text-transform: uppercase; }
/* form-slot runes (DMC Devil Trigger row) */
${W} .mu-runes { display: flex; align-items: center; gap: 14px; margin: 0 0 12px; padding: 8px 14px; border-radius: 10px; background: rgba(0,0,0,.28); border: 1px solid #4a1820; }
${W} .mu-runes .rl { font: 800 11px Inter, sans-serif; letter-spacing: .1em; color: #c9a9b0; text-transform: uppercase; }
${W} .mu-runes .rl b { display: block; font-size: 18px; letter-spacing: 0; color: #fff1f3; }
${W} .mu-rune { position: relative; width: 40px; height: 40px; flex: none; transform: rotate(45deg); border: 2px solid #5a2430; border-radius: 6px; background: #120609;
  display: grid; place-items: center; box-shadow: inset 0 0 8px rgba(0,0,0,.8); transition: border-color .3s, box-shadow .3s; }
${W} .mu-rune img { width: 30px; height: 30px; transform: rotate(-45deg); border-radius: 4px; border: 0; }
${W} .mu-rune .gl { width: 10px; height: 10px; border: 2px solid #5a2430; transform: rotate(-45deg); border-radius: 2px; }
${W} .mu-rune.on { border-color: #c79bff; box-shadow: 0 0 10px rgba(199,155,255,.55), inset 0 0 6px rgba(199,155,255,.35); }
${W} .mu-rune.pop { animation: mu-pop .5s cubic-bezier(.3,1.7,.5,1); }
@keyframes mu-pop { 0% { transform: rotate(45deg) scale(.6); } 100% { transform: rotate(45deg) scale(1); } }
${W} .mu-runes .rn { margin-left: auto; font: 600 12px Inter, sans-serif; color: #c9a9b0; max-width: 170px; line-height: 1.3; }
/* buttons + slider */
${W} .mu-row { display: flex; gap: 6px; }
${W} .mu-b { flex: 1; font: 700 14px Inter, sans-serif; padding: 9px 10px; border-radius: 8px; border: 1px solid #5a2430; background: rgba(255,255,255,.05); color: #f1e4e6; cursor: pointer;
  transition: transform .16s cubic-bezier(.3,1.6,.5,1), box-shadow .16s; }
${W} .mu-b:hover:not([disabled]) { box-shadow: 0 0 0 2px #e0485c; background: rgba(224,72,92,.12); }
${W} .mu-b:active:not([disabled]) { transform: scale(1.06,.9); }
${W} .mu-size { display: flex; gap: 8px; align-items: center; margin: 10px 0 0; font: 700 13px Inter, sans-serif; color: #f1e4e6; }
${W} .mu-size input { flex: 1; accent-color: #e0485c; }
${W} .mu-row + .mut { margin-top: 10px; }
/* right: rows with claw cursor + crimson bar */
${W} .mu-chips { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 38px; margin-left: 26px; }
${W} .mu-chip { position: relative; display: flex; align-items: center; gap: 8px; padding: 4px 10px 4px 4px; border-radius: 8px; overflow: visible; cursor: default;
  background: rgba(255,255,255,.05); border: 1px solid rgba(224,72,92,.22); color: #f1e4e6; font: 700 12px Inter, sans-serif; transition: transform .18s cubic-bezier(.3,1.6,.5,1); }
${W} .mu-chip img { width: 26px; height: 26px; flex: none; border-radius: 6px; border: 0; box-shadow: 0 1px 2px rgba(0,0,0,.35); }
${W} .mu-chip b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${W} .mu-chip:hover { background: rgba(255,255,255,.09); transform: translateY(-1px) scale(1.03); }
${W} .mu-chip.on { background: linear-gradient(90deg, rgba(155,92,240,.30), rgba(155,92,240,.06)); border-color: rgba(199,155,255,.7); }
${W} .mu-chip.on b::after { content: " ●"; color: #c79bff; font-size: 10px; }
${W} .mu-chip.cur { background: linear-gradient(90deg, #b3263a, #e0485c 60%, rgba(224,72,92,.2)); border-color: #ff8a9a; color: #fff; transform: none; }
${W} .mu-chip.cur b::after { color: #ffd7ff; }
${W} .mu-claw { position: absolute; left: -34px; top: 50%; width: 34px; height: 30px; margin-top: -15px; pointer-events: none; animation: mu-bob 1.6s ease-in-out infinite;
  filter: drop-shadow(0 0 4px rgba(199,155,255,.8)); }
@keyframes mu-bob { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-4px); } }
/* description bar pinned to the window's bottom edge, in the game's linked-text formatting */
${W} .mu-info { position: absolute; left: 0; right: 0; bottom: 0; z-index: 2; padding: 12px 16px 14px; min-height: 138px; max-height: 55%; overflow-y: auto;
  background: rgba(0,0,0,.35); border-top: 2px solid #b3263a; border-radius: 0 0 11px 11px; color: #f4e8ea; }
${W} .mu-info .ih { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
${W} .mu-info .ih img { width: 28px; height: 28px; border-radius: 6px; border: 0; }
${W} .mu-info .ih b { font: 800 16px Inter, sans-serif; }
${W} .mu-info .st { margin-left: auto; font: 800 11px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #c9a9b0; }
${W} .mu-info .st.on { color: #c79bff; }
${W} .mu-info .lt-desc { font: 13.5px/1.5 Signika, Inter, sans-serif; color: #eadadd; }
${W} .mu-info .lt-desc p { margin: 0 0 5px; font: inherit; color: inherit; }
${W} .mu-info .lt-desc strong { color: #fff; font-weight: 700; }
${W} .mu-info .lt-desc ul { margin: 0; padding-left: 18px; } ${W} .mu-info .lt-desc li { margin: 0 0 3px; }
${W} .mu-info a.content-link.fu-lt--kw { color: #7fd6e3 !important; }
${W} .mu-info a.content-link.fu-lt--status { color: #f3c6a6 !important; }
${W} .mu-info a.content-link.fu-lt--status i.fu-lt-fa { color: #ff9a7a; }
${W} .mu-info a.content-link.fu-lt--dmg { filter: brightness(1.25); }
${W} .mu-info a.content-link.fu-lt img.fu-lt-img { box-shadow: 0 0 0 1px rgba(255,255,255,.25); }
${W} .mu-info a.content-link.fu-lt:hover { background: rgba(224,72,92,.2) !important; }
`;

registerClassPage({
  id: "mutant",
  label: "Mutant",
  css: CSS,
  applies: isMutant,
  tabs: () => [{ id: "look", label: "Therioform" }],
  left: lookLeft,
  right: lookRight,
  enter(api) { api.play?.(SND_OPEN, 0.5); },
  async click(api, action) {
    if (action === "mu-pick") { api.play?.(api.SND?.ok, 0.45); pick(api); return; }
    if (action === "mu-clear") { api.play?.(api.SND?.back, 0.45); await setTherioformLook(api.actor, { img: "" }); api.toast("Back to the form overlays"); api.render(); }
  },
  mount(api) {
    const root = api.root();
    // the menu's cursor sound on hovering this page's controls; a form row also takes the claw
    for (const el of root?.querySelectorAll?.(".fu-cls-mu .mu-b:not([disabled]), .fu-cls-mu [data-mu-nav]") ?? []) {
      if (el.__muNav) continue; el.__muNav = true;
      el.addEventListener("pointerenter", () => {
        const i = el.dataset.muI != null ? +el.dataset.muI : null;
        if (i != null && i === (api.pv?.muCur ?? 0)) return;
        api.play?.(api.SND?.move, 0.3);
        if (i != null) setCur(api, i);
      });
    }
    // a newly lit rune pops once
    const n = liveForms(api.actor).length, prev = api.pv?.muPrev ?? n;
    if (n > prev) [...(root?.querySelectorAll?.(".fu-cls-mu .mu-rune.on") ?? [])].slice(prev).forEach((r) => r.classList.add("pop"));
    if (api.pv) api.pv.muPrev = n;
    fitInfo(root);
    const el = root?.querySelector?.("[data-mu-size]");
    if (!el || el.__mu) return;
    el.__mu = true;
    el.addEventListener("input", () => { const b = el.parentElement?.querySelector("b"); if (b) b.textContent = el.value + "%"; });
    el.addEventListener("change", async () => { api.play?.(api.SND?.move, 0.4); const cur = formLookOf(api.actor); if (!cur.img) return; await setTherioformLook(api.actor, { img: cur.img, size: el.value }); api.render(); });
  },
});

// loaded by director-boot.js on ready (dynamic import), so attach now
{
  const api = globalThis.FUCompanion?.api;
  if (api) api.mutant = { ...(api.mutant ?? {}), setTherioformLook, therioformLook: formLookOf,
    openClassPage: (actor) => api.partyMenu?.open?.({ view: "class", actorId: actor?.id }) };
}
