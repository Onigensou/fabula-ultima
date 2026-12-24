// ============================================================================
// Quest system — field HUD (mockup r4.1, approved 12-24):
//   • a small "Quests · Q" button at the right edge (below the minimap's spot)
//   • the tracker: hidden until Q / the button; slides + fades in from the
//     right, out again on the next press. FFXIV-style clear look: no panel,
//     text right-aligned on the map, outlined, over a soft shadow. Main Quest
//     first (guild crest), then this player's pinned quests (up to 3). Quest
//     name + a checklist of tasks only; no faces, no details.
//   • on any change while it's closed: the button glows once and the tracker
//     peeks in for 3.5 s (client setting, on by default)
//   • banners (new quest / quest complete) and small notices
//   • a gold pip on the NPC talk button when that person has a quest thing
// Shown on exploration / dungeon / camp / stealth maps only, and never while
// an event has the HUD hidden. Every client draws its own.
// ============================================================================

import { QUESTS, esc, kindOf, kindIcon, rewardView, CREST, qplay, QSND } from "./quest-ui.js";
import { summonsOpen } from "../camp-system/camp-summons-core.js";

const MOD = "fabula-ultima-companion";
const ID = "fu-quest-hud";
const SHOW_MODES = new Set(["exploration", "dungeon", "camp", "stealth"]);
const OPEN = new Set(["active", "ready"]);
const H = { el: null, open: false, peekT: null, flash: null, bannerT: null };

const cfg = () => QUESTS()?.config?.()?.tracker ?? {};
const sceneMode = () => { try { return window.oni?.FabulaConfig?.readGeneral?.(canvas?.scene)?.sceneMode ?? "none"; } catch { return "none"; } };
const eventLocked = () => { const a = window.oni?.EventSystem?.Flow?.state?.active; if (!a?.size) return false; for (const e of a.values()) if (e?.locked) return true; return false; };
const peekOn = () => { try { return game.settings.get(MOD, "questTrackerPeek"); } catch { return true; } };
function fieldShown() {
  return !!QUESTS()?.enabled && !!canvas?.scene && SHOW_MODES.has(sceneMode()) && !game.combat?.started;
}

// ── what the tracker lists ─────────────────────────────────────────────────
function tracked() {
  const all = (QUESTS()?.list?.() ?? []).filter((q) => OPEN.has(q.status));
  const pins = QUESTS()?.pins?.() ?? [];
  const main = all.filter((q) => q.kind === "main");
  const side = pins.map((id) => all.find((q) => q.id === id && q.kind !== "main")).filter(Boolean);
  return [...main, ...side];
}

function card(q, n) {
  const k = kindOf(q.kind);
  const li = q.objectives.filter((o) => !o.hidden).map((o) => {
    const cls = o.state === "failed" ? "no" : o.state === "done" ? "ok" : o.current ? "now" : "";
    const box = o.state === "failed" ? '<i class="fas fa-xmark"></i>' : o.state === "done" ? '<i class="fas fa-check"></i>' : "";
    return `<li class="${cls}"><span class="tt">${esc(o.text)}</span>${o.need ? `<em>${o.count} / ${o.need}</em>` : ""}<span class="cb2">${box}</span></li>`;
  }).join("") + (q.report ? `<li class="now"><span class="tt">${esc(q.report)}</span><span class="cb2"><i class="fas fa-reply" style="color:#ffd56e"></i></span></li>` : "");
  return `<div class="tq ${H.flash === q.id ? "flash" : ""}" data-q="${esc(q.id)}" style="--kc:${k.c};--kt:${k.t};--n:${n}" title="Open in the Journal">
    <div class="t">${kindIcon(q)}<span>${esc(q.title)}</span></div><ul class="ck">${li}</ul></div>`;
}

// ── DOM ────────────────────────────────────────────────────────────────────
function ensure() {
  if (H.el) return H.el;
  ensureCss();
  const el = document.createElement("div");
  el.id = ID;
  el.innerHTML = `<button type="button" class="qh-btn" title="Quests (Q)"><i class="fas fa-scroll"></i><span>Quests</span><b class="n"></b><kbd>Q</kbd><span class="dotn"></span></button>
    <div class="qh-trk"></div><div class="qh-toasts"></div>`;
  document.body.appendChild(el);
  el.querySelector(".qh-btn").addEventListener("click", () => toggle());
  el.querySelector(".qh-trk").addEventListener("click", (ev) => {
    const c = ev.target.closest("[data-q]");
    if (c) openJournal(c.dataset.q);
  });
  const ban = document.createElement("div");
  ban.id = `${ID}-banner`;
  document.body.appendChild(ban);
  H.el = el;
  return el;
}

/** Right edge: just left of Foundry's sidebar when it shows. Top: 26 px below the
 *  minimap when it publishes its bottom edge (--fu-minimap-bottom on :root, set by
 *  the minimap engine; it also fires "fu.minimap.layout"), else the profile's
 *  tracker.top, else 292 px (clears the small minimap). */
function place() {
  if (!H.el) return;
  const sb = document.getElementById("sidebar");
  const r = sb?.getBoundingClientRect();
  const right = r && r.width && getComputedStyle(sb).display !== "none" ? Math.max(14, Math.round(window.innerWidth - r.left + 12)) : 14;
  const mm = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fu-minimap-bottom"));
  const top = Number.isFinite(mm) && mm > 0 ? Math.round(mm + 26) : Number(cfg().top ?? 292);
  H.el.style.setProperty("--qh-right", `${right}px`);
  H.el.style.setProperty("--qh-top", `${top}px`);
  const b = document.getElementById(`${ID}-banner`);
  if (b) b.style.right = `${Math.max(0, right - 14)}px`;
}

function draw() {
  if (!QUESTS()?.enabled) return;
  const el = ensure();
  const show = fieldShown();
  el.classList.toggle("on", show);
  if (!show) { setOpen(false, true); return; }
  const list = tracked();
  const openN = (QUESTS()?.list?.() ?? []).filter((q) => OPEN.has(q.status)).length;
  el.querySelector(".qh-btn .n").textContent = openN || "";
  el.querySelector(".qh-btn .n").hidden = !openN;
  const trk = el.querySelector(".qh-trk");
  trk.innerHTML = list.length
    ? list.map(card).join("") + `<div class="trkfoot"><kbd>Q</kbd> hide · <kbd>C</kbd> Journal</div>`
    : `<div class="tq empty"><div class="t"><span>No quests right now</span></div><ul class="ck"><li><span class="tt">Talk to people around town.</span></li></ul></div>`;
  el.classList.toggle("is-open", H.open);
  place();
}

function setOpen(v, quiet = false) {
  clearTimeout(H.peekT); H.peekT = null;
  if (H.open === v) return;
  H.open = v;
  if (H.el) {
    H.el.classList.toggle("is-open", v);
    if (v) H.el.querySelector(".qh-btn").classList.remove("ping");
  }
  if (!quiet) qplay(v ? QSND.ok : QSND.back, 0.35);
}

function toggle() {
  if (!fieldShown()) return false;
  draw();
  setOpen(!H.open);
  return true;
}

/** Something changed: glow the button, and peek in for 3.5 s when it's closed. */
function notifyUpdate(id) {
  if (!H.el || !fieldShown()) return;
  H.flash = id; draw();
  setTimeout(() => { if (H.flash === id) { H.flash = null; } }, 1300);
  if (H.open && !H.peekT) return;
  const b = H.el.querySelector(".qh-btn");
  b.classList.remove("ping"); void b.offsetWidth; b.classList.add("ping");
  if (!peekOn() || eventLocked()) return;
  const wasPeek = !!H.peekT;
  if (!H.open || wasPeek) {
    clearTimeout(H.peekT);
    H.open = true; H.el.classList.add("is-open");
    H.peekT = setTimeout(() => { H.peekT = null; H.open = false; H.el?.classList.remove("is-open"); }, 3500);
  }
}

async function openJournal(id) {
  try {
    globalThis.FU = globalThis.FU ?? {};
    globalThis.FU.QuestJournalFocus = id;
    const M = await import("../party-menu/party-menu-app.js");
    const view = globalThis.FU?.GameProfile?.feature?.("evidenceJournal") ? "journal" : "quests";
    await M.openPartyMenu({ view });
  } catch (e) { console.warn("[FU.Quests] journal", e); }
}

// ── banners + notices ──────────────────────────────────────────────────────
function emblem(kind) {
  const k = kindOf(kind);
  return `<span class="emb" style="--kc:${k.c}">${k.icon === "crest" ? CREST : `<i class="fas ${esc(k.icon)}"></i>`}</span>`;
}
function banner(type, n) {
  ensure();
  const host = document.getElementById(`${ID}-banner`);
  clearTimeout(H.bannerT);
  const k = kindOf(n.kind);
  if (type === "new") {
    qplay(QSND.bell, 0.6);
    host.innerHTML = `<div class="qhb" style="--kc:${k.c}">${emblem(n.kind)}<div><div class="k"><i class="fas fa-scroll"></i> New ${esc(k.label.toLowerCase())}</div><div class="nm">${esc(n.title)}</div>${n.giver?.name || n.where ? `<div class="g">${esc(n.giver?.name ?? "")}${n.giver?.name && n.where ? " · " : ""}${esc(n.where ?? "")}</div>` : ""}</div></div>`;
  } else {
    qplay(QSND.done, 0.6);
    const rw = (n.rewards ?? []).length ? n.rewards.map((r) => rewardView(r)) : [];
    host.innerHTML = `<div class="qhb" style="--kc:${k.c}">${emblem(n.kind)}<div><div class="k"><i class="fas fa-circle-check"></i> ${esc(k.label)} complete</div><div class="nm">${esc(n.title)}</div>${rw.length ? `<div class="rw">${rw.map((r, i) => `<span style="animation-delay:${450 + i * 260}ms">${r.icon}${esc(r.label)}</span>`).join("")}</div>` : ""}</div></div>`;
    rw.forEach((_, i) => setTimeout(() => qplay(QSND.move, 0.45), 450 + i * 260));
  }
  H.bannerT = setTimeout(() => {
    const b = host.firstElementChild;
    if (b) { b.classList.add("out"); setTimeout(() => { if (b.parentNode === host) host.innerHTML = ""; }, 450); }
  }, 3600);
}

function toast(text, icon = "fa-scroll") {
  if (!fieldShown()) return;
  const host = ensure().querySelector(".qh-toasts");
  const t = document.createElement("div");
  t.className = "qhtoast";
  t.innerHTML = `<i class="fas ${icon}"></i><span>${esc(text)}</span>`;
  host.appendChild(t);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 350); }, 2800);
}

function onNotice(n) {
  if (!QUESTS()?.enabled) return;
  switch (n.type) {
    case "new": banner("new", n); break;
    case "done": banner("done", n); break;
    case "heard": toast(`Heard: ${n.title}`, "fa-ear-listen"); qplay(QSND.ok, 0.4); break;
    case "objective": toast(n.text ? `${n.text}` : `${n.title}: a task was done`, "fa-check"); qplay(QSND.tick, 0.5); break;
    case "progress": toast(`${n.text} ${n.count} / ${n.need}`, "fa-list-check"); qplay(QSND.move, 0.4); break;
    case "revealed": toast(`New task: ${n.text}`, "fa-circle-plus"); qplay(QSND.ok, 0.4); break;
    case "ready": toast(`Ready to report: ${n.title}`, "fa-reply"); qplay(QSND.ready, 0.5); break;
    case "objectiveFailed": toast(n.text ? `Failed: ${n.text}` : `${n.title}: a task failed`, "fa-xmark"); break;
    case "failed": toast(`Quest failed: ${n.title}`, "fa-circle-xmark"); break;
    case "missed": toast(`Missed: ${n.title}`, "fa-hourglass-end"); break;
    default: break;
  }
  notifyUpdate(n.id);
}

// ── talk-button pip ────────────────────────────────────────────────────────
function pips() {
  if (!QUESTS()?.enabled) return;
  for (const btn of document.querySelectorAll(".oni-event-btn.is-talk")) {
    const tid = btn.dataset.tokenId;
    const tok = tid ? canvas?.scene?.tokens?.get(tid) : null;
    const want = !!tok && !!QUESTS().npcHasNews(tok);
    let pip = btn.querySelector(":scope > .qh-pip");
    if (want && !pip) { pip = document.createElement("span"); pip.className = "qh-pip"; pip.title = "Has something for you"; btn.appendChild(pip); }
    else if (!want && pip) pip.remove();
  }
}

// ── styles (mockup r4.1 "Clear + shadow") ─────────────────────────────────
function ensureCss() {
  if (document.getElementById(`${ID}-css`)) return;
  const s = document.createElement("style");
  s.id = `${ID}-css`;
  s.textContent = `
#${ID} { --qh-right: 14px; --qh-top: 292px; position: fixed; inset: 0; pointer-events: none; z-index: 60; display: none; font-family: "Signika", sans-serif; }
#${ID}.on { display: block; }
body.oni-event-hud-off #${ID} { display: none; }
#${ID} .qh-btn { pointer-events: auto; position: absolute; top: var(--qh-top); right: var(--qh-right); width: auto; height: auto; display: flex; align-items: center; gap: 8px; padding: 5px 12px 5px 11px; margin: 0; border-radius: 999px;
  font: 600 15px "Signika", sans-serif; line-height: 1.3; color: #fff4dc; text-shadow: 0 1px 2px #000; background: rgba(18,11,5,.62); border: 1px solid rgba(244,212,136,.38); cursor: pointer; transition: background .2s, border-color .2s; }
#${ID} .qh-btn:hover, #${ID}.is-open .qh-btn { background: rgba(18,11,5,.86); border-color: rgba(244,212,136,.8); }
#${ID} .qh-btn i { color: #f4d488; }
#${ID} .qh-btn kbd { font: 700 11px "Signika", sans-serif; padding: 0 5px; border-radius: 4px; background: #f1e3c4; color: #3b2a19; text-shadow: none; border: 0; box-shadow: none; }
#${ID} .qh-btn .n { min-width: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; text-align: center; background: #5b3a1e; color: #ffe2a0; }
#${ID} .qh-btn .dotn { position: absolute; right: -3px; top: -3px; width: 11px; height: 11px; border-radius: 50%; background: #e0a92c; border: 2px solid #3b2410; display: none; }
#${ID} .qh-btn.ping .dotn { display: block; animation: qh-pop .3s ease both; }
#${ID} .qh-btn.ping { animation: qh-qp 1s ease; }
#${ID} .qh-trk { --ol: -1px -1px 0 #140b04, 1px -1px 0 #140b04, -1px 1px 0 #140b04, 1px 1px 0 #140b04, 0 -1px 0 #140b04, 0 1px 0 #140b04, -1px 0 0 #140b04, 1px 0 0 #140b04, 0 0 7px rgba(0,0,0,.9);
  position: absolute; top: calc(var(--qh-top) + 44px); right: var(--qh-right); width: 420px; color: #fff4dc; isolation: isolate;
  opacity: 0; transform: translateX(48px); pointer-events: none; transition: opacity .2s ease-in, transform .22s ease-in; }
#${ID}.is-open .qh-trk { opacity: 1; transform: none; pointer-events: auto; transition: opacity .24s ease-out, transform .3s cubic-bezier(.2,.8,.2,1); }
#${ID} .qh-trk::before { content: ""; position: absolute; inset: -30px -24px -24px -90px; z-index: -1; pointer-events: none;
  background: linear-gradient(90deg, rgba(10,6,2,0), rgba(10,6,2,.34) 45%, rgba(10,6,2,.46));
  -webkit-mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); }
#${ID} .tq { position: relative; margin-bottom: 14px; cursor: pointer; text-align: right; opacity: 0; transform: translateX(22px); transition: opacity .15s ease-in, transform .15s ease-in; }
#${ID}.is-open .tq { opacity: 1; transform: none; transition: opacity .24s ease-out calc(var(--n) * 45ms), transform .3s cubic-bezier(.2,.8,.2,1) calc(var(--n) * 45ms); }
#${ID} .tq.empty { cursor: default; --kt: #eadfc6; }
#${ID} .tq .t { display: flex; justify-content: flex-end; align-items: center; gap: 8px; font-size: 17px; font-weight: 700; line-height: 1.25; margin-bottom: 3px; color: var(--kt); text-shadow: var(--ol); letter-spacing: .01em; }
#${ID} .tq:hover .t { filter: brightness(1.18); }
#${ID} .qi { width: 22px; height: 22px; flex: none; display: grid; place-items: center; font-size: 15px; color: var(--kt); text-shadow: var(--ol); }
#${ID} .qi.crest, #${ID} .qi.crest svg { width: 26px; height: 26px; }
#${ID} .qi.crest svg { filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000) drop-shadow(0 0 5px rgba(255,196,70,.75)); }
#${ID} .qi.rep { color: #ffd56e; }
#${ID} .ck { list-style: none; margin: 0; padding: 0; }
#${ID} .ck li { display: flex; justify-content: flex-end; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; line-height: 1.45; color: #eadfc6; text-shadow: var(--ol); }
#${ID} .ck li .cb2 { order: 3; width: 15px; height: 15px; flex: none; border-radius: 3px; border: 1.5px solid rgba(255,244,214,.9); box-shadow: 0 0 0 1px #140b04, 0 0 4px rgba(0,0,0,.8); display: grid; place-items: center; font-size: 10px; color: #b4f09c; background: rgba(10,6,2,.35); }
#${ID} .ck li.ok { opacity: .6; font-weight: 400; }
#${ID} .ck li.now { color: #fff; }
#${ID} .ck li.no { color: #f2a894; opacity: .8; font-weight: 400; }
#${ID} .ck li.no .cb2 { color: #f2a894; border-color: #f2a894; }
#${ID} .ck li em { order: 2; font-style: normal; font-variant-numeric: tabular-nums; color: #ffe08a; }
#${ID} .tq.flash .t { animation: qh-fl 1.2s ease; }
#${ID} .trkfoot { text-align: right; font-size: 12px; color: #e6d6b2; padding-right: 2px; text-shadow: var(--ol); }
#${ID} .trkfoot kbd { font: 600 11px "Signika", sans-serif; border: 1px solid rgba(255,240,200,.5); border-radius: 4px; padding: 0 5px; background: none; color: inherit; box-shadow: none; }
#${ID} .qh-toasts { position: absolute; top: calc(var(--qh-top) + 44px); right: var(--qh-right); display: flex; flex-direction: column; gap: 8px; align-items: flex-end; transition: right .3s cubic-bezier(.2,.8,.2,1); }
#${ID}.is-open .qh-toasts { right: calc(var(--qh-right) + 460px); }
#${ID} .qhtoast { display: flex; align-items: center; gap: 10px; padding: 7px 15px; border-radius: 10px; color: #fff4dc; font-size: 15px; background: rgba(18,11,5,.82); border: 1px solid rgba(244,212,136,.45); animation: qh-tin .35s ease both; }
#${ID} .qhtoast i { color: #f4d488; }
#${ID} .qhtoast.out { animation: qh-tout .35s ease both; }
#${ID}-banner { position: fixed; left: 0; right: 0; top: 200px; z-index: 61; pointer-events: none; font-family: "Signika", sans-serif; }
#${ID}-banner .qhb { display: flex; justify-content: center; align-items: center; gap: 24px; padding: 18px 0 20px; color: #fff; text-shadow: 0 2px 3px #000;
  background: linear-gradient(90deg, rgba(14,8,3,0), rgba(14,8,3,.8) 25%, rgba(14,8,3,.8) 75%, rgba(14,8,3,0)); animation: qh-bin .45s cubic-bezier(.2,.8,.2,1) both; }
#${ID}-banner .qhb.out { animation: qh-bout .45s ease both; }
#${ID}-banner .emb { width: 64px; height: 64px; display: grid; place-items: center; font-size: 40px; color: var(--kc); filter: drop-shadow(0 0 8px rgba(255,200,90,.45)); }
#${ID}-banner .emb svg { width: 64px; height: 64px; }
#${ID}-banner .k { font-size: 19px; color: var(--kc); font-weight: 600; }
#${ID}-banner .nm { font-size: 40px; font-weight: 700; line-height: 1.1; }
#${ID}-banner .g { font-size: 16px; color: #ead9b4; margin-top: 4px; }
#${ID}-banner .rw { display: flex; gap: 10px; margin-top: 10px; }
#${ID}-banner .rw span { display: flex; align-items: center; gap: 8px; padding: 5px 12px; border-radius: 999px; background: rgba(255,240,200,.12); border: 1px solid rgba(244,212,136,.5); font-size: 15px; animation: qh-pop .3s ease both; }
#${ID}-banner .qj-rimg { width: 24px; height: 24px; object-fit: contain; border: 0; image-rendering: pixelated; }
.oni-event-btn.is-talk .qh-pip { position: absolute; right: -2px; top: -4px; width: 13px; height: 13px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #fff7cf, #e0a92c); border: 2px solid #3b2410; box-shadow: 0 0 6px rgba(255,210,110,.8); pointer-events: none; animation: qh-pop .3s ease both; }
@keyframes qh-tin { from { opacity: 0; transform: translateX(-30px); } }
@keyframes qh-tout { to { opacity: 0; transform: translateX(30px); } }
@keyframes qh-bin { from { opacity: 0; transform: translateX(-80px); } }
@keyframes qh-bout { to { opacity: 0; transform: translateX(80px); } }
@keyframes qh-pop { from { opacity: 0; transform: scale(.6); } }
@keyframes qh-qp { 30% { box-shadow: 0 0 0 3px rgba(255,220,130,.75), 0 0 16px rgba(255,220,130,.55); } }
@keyframes qh-fl { 25% { filter: brightness(1.5) drop-shadow(0 0 6px rgba(255,220,130,.9)); } }
@media (prefers-reduced-motion: reduce) { #${ID} .qh-trk, #${ID} .tq, #${ID}-banner .qhb { transition: none !important; animation: none !important; } }
`;
  document.head.appendChild(s);
}

// ── wiring ─────────────────────────────────────────────────────────────────
function typing() {
  const t = document.activeElement;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

Hooks.once("init", () => {
  game.settings.register(MOD, "questTrackerPeek", {
    name: "Quest tracker: peek on update",
    hint: "When a quest changes while the tracker is closed, it slides in for a few seconds.",
    scope: "client", config: true, type: Boolean, default: true,
  });
  game.keybindings.register(MOD, "toggleQuestTracker", {
    name: "Quest tracker",
    hint: "Show or hide the quest tracker on the map (games with the quest log).",
    editable: [{ key: "KeyQ" }],
    onDown: () => {
      if (!QUESTS()?.enabled || typing() || document.getElementById("fud-party-menu")) return false;
      // In camp with summons out, Q keeps its job there (switch who you walk).
      if (!game.user.isGM && summonsOpen(canvas?.scene)) return false;
      return toggle();
    },
  });
});

Hooks.on("fuQuestsReady", () => { draw(); setInterval(pips, 700); });
Hooks.on("fuQuestsChanged", () => { if (QUESTS()?.enabled) { draw(); pips(); } });
Hooks.on("fuQuestNotice", onNotice);
Hooks.on("canvasReady", () => { if (QUESTS()?.enabled) { setOpen(false, true); setTimeout(draw, 50); } });
Hooks.on("updateScene", (s) => { if (s?.id === canvas?.scene?.id && QUESTS()?.enabled) draw(); });
for (const h of ["createCombat", "updateCombat", "deleteCombat"]) Hooks.on(h, () => { if (QUESTS()?.enabled) draw(); });
Hooks.on("collapseSidebar", () => setTimeout(place, 60));
Hooks.on("fu.minimap.layout", () => place());
window.addEventListener("resize", () => place());

globalThis.FU = globalThis.FU ?? {};
globalThis.FU.QuestTracker = { toggle, open: () => { if (fieldShown()) { draw(); setOpen(true); } }, close: () => setOpen(false), get isOpen() { return H.open; }, draw };
