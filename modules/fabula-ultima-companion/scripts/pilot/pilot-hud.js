/**
 * Pilot — the docked Vehicle panel in battle (approved HUD r6: the r2 slot layout in the r1 skin, cyber-blue fill).
 * ---------------------------------------------------------------------------
 * Docks above this client's control plate the way the Chanter composer does (left 924 / bottom 186 at 1920×1080,
 * same scale as the plate), grows upward, never covers the centre. Closed by default (user 12-21): it opens only
 *   - as a PEEK from the Pilot gauge chip (pilot-boot.js): own chip = your vehicle, an ally's chip / a GM = read only;
 *     a second click, × or Escape closes it; a turn change closes it;
 *   - for a pick (below). Board / Call / Stow / Leave are Objective actions in the action menu only (one rule path,
 *     your own turn), never panel buttons.
 * Picks (openPanelPick, through remote-pick PILOT_PANEL): Heart in the Engine (the heart view) and Flexible
 * Configuration / Steel Witch's swap (the flex view: drag or tap between frame and tray, Confirm / Cancel). The
 * owner's copy mirrors every draft to the other players (socket FU_PILOT_PANEL_WATCH); the GM's racing copy is quiet.
 */
import * as R from "./pilot-rules.js";
import { hostClassHud, gmRoute, watchAudience } from "../shared/class-hud-host.js";
import { PILOT_CSS } from "./pilot-hud-css.js";
import { panelHTML, morphInto, attachInteractions, hideTip } from "./pilot-hud-view.js";

const TAG = "[FU Pilot]";
const NS = R.NS;
const ROOT_ID = "fu-pilot-root";
const CSS_ID = "fu-pilot-style";
const WATCH = "FU_PILOT_PANEL_WATCH";
export const ART = { exo: "modules/fabula-ultima-companion/assets/pilot/exo_back.png", mecha: "modules/fabula-ultima-companion/assets/pilot/mecha.png", steed: "modules/fabula-ultima-companion/assets/pilot/steed.png" };
const HEART_ICON = "modules/fabula-ultima-companion/assets/pilot/mecha.png";
const SND = { pick: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/BattleCursor_2.wav", bad: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Buzzer1.wav",
  open: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Gundam.mp3" };
const play = (src, volume = 0.45) => { try { foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false); } catch { /* no audio */ } };

export function ensureStyles() {
  let el = document.getElementById(CSS_ID);
  if (!el) { el = document.createElement("style"); el.id = CSS_ID; document.head.appendChild(el); }
  const want = PILOT_CSS + EXTRA_CSS;
  if (el.textContent !== want) el.textContent = want;
}
const EXTRA_CSS = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 97; pointer-events: none; font-family: Inter, Signika, sans-serif; color: #3a3228; }
#${ROOT_ID} .pv-dock { position: absolute; left: 924px; bottom: 186px; width: 616px; transform-origin: 0 100%; pointer-events: auto; }
#${ROOT_ID}.closing .pv-dock { pointer-events: none; }
#${ROOT_ID} button, #fud-party-menu .pvs-hangar button { width: auto; flex: 0 0 auto; margin: 0; line-height: normal; }
#fud-party-menu .pvs-hangar button.pv-sw { width: 22px; height: 22px; padding: 0; }
#fud-party-menu .pvs-hangar .pm-section.pvs-sech { margin-left: 0; }
#${ROOT_ID} img, #fud-party-menu .pvs-hangar img { border: 0; outline: 0; }
#${ROOT_ID} .pv-emptyhand { font-style: italic; font-weight: 600; opacity: .7; }
#${ROOT_ID} .pv-panel .pv-btn.pv-x { pointer-events: auto; height: 26px; padding: 0 9px; font-size: 17px; font-weight: 800; line-height: 1; }
#${ROOT_ID}.closing .pv-panel { animation: pvSink .26s ease-in both; }
@keyframes pvSink { to { transform: translateY(40px) scaleY(.4); opacity: 0; } }
`;

// ── icons: the world module items' own art (one lookup per session)
let _icons = null;
const ICON_DIR = "modules/fabula-ultima-companion/assets/pilot/icons";
const ICON_WEBP = new Set(["arcane", "axe", "blade", "bow", "claw", "claymore", "esoteric", "flail", "scythe", "shield", "spear", "sword", "trident", "flexible", "heavy", "runic", "standard"]);
export function iconOf(id) {
  if (!_icons) {
    _icons = {};
    for (const it of game.items?.contents ?? []) { const m = R.moduleIdOfName(it.name); if (m && it.system?.props?.isModule && !_icons[m]) _icons[m] = it.img; }
  }
  // the approved HUD's own module icons (assets/pilot/icons); the world items still carry placeholder art
  if (R.MOD[id]) return `${ICON_DIR}/${id}.${ICON_WEBP.has(id) ? "webp" : "png"}`;
  return _icons[id] ?? "icons/svg/item-bag.svg";
}
export function artOf(v, f) {
  const look = v.look?.[f];
  return look?.img ? { url: look.img, custom: true, size: Number(look.size) || 1 } : { url: ART[f], custom: false, size: 1 };
}

/** The view model for an actor (live numbers read from the sheet). */
export function modelOf(actor, extra = {}) {
  const v = extra.v ?? R.readVehicle(actor), p = actor.system?.props ?? {};
  const owned = new Set(v.owned);
  return {
    v, ctx: R.ctxOf(actor), sl: { flex: extra.flexSL ?? R.skillSL(actor, "Flexible Configuration"), heart: R.skillSL(actor, "Heart in the Engine") },
    grip: R.hasSkill(actor, "Strong Grip"), name: actor.name, lv: Number(p.level) || 1,
    view: "drive", flexBase: null, msg: "", bad: null, landed: null,
    def: p.defense ?? "–", mdef: p.magic_defense ?? "–", steedFree: v.frame === "steed", canPurge: false,
    icon: (id) => (R.MOD[id] ? iconOf(id) : iconOf(id)), art: (f) => artOf(v, f), heartIcon: HEART_ICON,
    stats: { dex: Number(p.dex_current ?? p.dex) || 8, ins: Number(p.ins_current ?? p.ins) || 8 },
    readOnly: false, peek: false, owned, ...extra,
  };
}

// ── root + docking (the Chanter composer's placeHost)
function mountRoot() {
  let root = document.getElementById(ROOT_ID);
  if (root) { root.classList.remove("closing"); return root; }
  ensureStyles();
  root = document.createElement("div");
  root.id = ROOT_ID;
  root.innerHTML = `<div class="pv-dock slots"></div>`;
  document.body.appendChild(root);
  return root;
}
function placeHost(root) {
  const host = root.querySelector(".pv-dock");
  if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  let left = 924, bottom = 186, s = 1;
  if (r && r.width) {
    const tr = getComputedStyle(unit.closest(".dhud-plate-root")).transform;
    const m = /matrix\(([^,]+)/.exec(tr ?? "");
    s = m ? Number(m[1]) || 1 : 1;
    left = r.left + 66 * s;
    // never over the plate: with the action menu drawer out (own turn) the unit grows upward, so sit above its top
    bottom = Math.max(window.innerHeight - r.bottom + 164 * s, window.innerHeight - r.top + 6 * s);
  }
  const w = 616 * s + 16;
  left = Math.max(8, Math.min(left, window.innerWidth - w));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}
function closeRoot() {
  hideTip();
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  root.classList.add("closing");
  setTimeout(() => { if (root.classList.contains("closing")) root.remove(); }, 280);
}

// ── one panel at a time: S = { actorId, mode: "peek" | "pick" | "watch", M, onClick, ... }
let S = null;
function paint() {
  if (!S) return;
  const root = mountRoot();
  const host = root.querySelector(".pv-dock");
  // Owner: above the plate. Other players: above the Pilot's party card. GM: docked in the desk; a peek only when
  // nothing else is up there (class-hud-host.js).
  if (!S.hud) {
    const watching = S.mode === "watch" || (S.mode === "peek" && !!S.M.readOnly);
    S.hud = hostClassHud({ root, host, kind: "pilot", actorRef: S.actorId, watch: watching, ownerPlace: placeHost, apply: S.follow ?? null, label: "Vehicle", passive: S.mode === "peek",
      sfx: { sel: "[data-pvz],[data-pvd],[data-pvact],[data-pvopt],[data-pvsel]", noClick: '[data-pvz="heart"]' } });
  }
  // the panel arriving (user 12-21): the Gundam cue, only on a copy this client plays (own peek / own pick), never a watch copy
  if (!S.opened) { S.opened = true; const own = S.mode === "pick" ? (S.hud.mode !== "watch" && !S.hud.locked) : S.mode === "peek" && !S.readOnly; if (own) play(SND.open, 0.5); }
  S.hud.place();
  // the plate grows and shrinks (action menu drawer in / out): keep the panel just above it while open
  if (!S.tick) S.tick = setInterval(() => { try { S?.hud?.place(); } catch { /* gone */ } }, 400);
  if (!host.firstChild) host.innerHTML = panelHTML(S.M); else morphInto(host, panelHTML(S.M));
  S.M.landed = null; S.M.bad = null;
  attachInteractions(root, {
    model: () => S?.M ?? {},
    canDrag: () => !!S && S.mode === "pick" && S.M.view === "flex" && !S.M.readOnly && !S.hud?.locked,
    drop: (id, dest) => S?.onMove?.(id, dest),
    onTap: (id, e) => { if (S?.mode === "pick" && S.M.view === "flex" && !S.M.readOnly && !S.hud?.locked && e.target.closest(".pvs-panel")) S.onMove?.(id, S.M.v.en.includes(id) ? "dis" : "en"); },
  });
  if (!root.__pvc) {
    root.__pvc = true;
    root.addEventListener("click", (e) => { const z = e.target.closest?.("[data-pvz]"); if (z && !z.disabled && (z.dataset.pvz === "close" || !S?.hud?.locked)) S?.onClick?.(z.dataset.pvz, z); });
  }
}
function setS(next) { if (S?.tick) clearInterval(S.tick); if (S?.mode === "peek") window.removeEventListener("keydown", onPeekKey, true); if (S?.cleanup) try { S.cleanup(); } catch { /* gone */ } try { S?.hud?.release(); } catch { /* gone */ } S = next; if (S) paint(); else closeRoot(); }

// ── peek: a look at the vehicle from the gauge chip (class gauge rule, user 12-17 / 12-21)
let _turnActorId = null;
/** Toggle a peek of this Pilot's vehicle. A real pick (or a watched one) is never closed or replaced by a peek. */
export function peek(actor, { readOnly = false } = {}) {
  if (!actor) return;
  if (S?.mode === "peek") { const same = S.actorId === actor.id; setS(null); if (same) return; }
  if (S) return;
  const v = R.readVehicle(actor);
  if (!v.frame) { ui.notifications?.info(`${actor.name} has no vehicle frame yet: choose it in Level Up (Personal Vehicle).`); return; }
  setS({ actorId: actor.id, mode: "peek", M: peekModel(actor, readOnly), readOnly, onClick: (z) => { if (z === "close") setS(null); } });
  window.addEventListener("keydown", onPeekKey, true);
}
function peekModel(actor, readOnly) {
  const v = R.readVehicle(actor);
  return modelOf(actor, { view: v.aboard ? (readOnly ? "spectate" : "drive") : "out", readOnly, peek: true });
}
function onPeekKey(e) {
  if (e.key !== "Escape" || S?.mode !== "peek") return;
  e.stopPropagation(); e.preventDefault(); setS(null);
}
export function refreshTurnPanel() {
  if (S?.mode === "peek") { const a = game.actors?.get(S.actorId); if (!a || !R.readVehicle(a).frame) return setS(null); S.M = peekModel(a, S.readOnly); paint(); }
  else if (S?.mode === "pick" && S.refresh) S.refresh();
}

// ── picks (Heart in the Engine, Flexible Configuration, Steel Witch's swap)
/**
 * spec = { mode: "heart" | "flex", actorId, heartSL, steedFree, canPurge, flexSL, label }
 * heart → { pick: "dmg" | "guard" | "cure", cure?: "slow" | "weak" } or null (Skip). flex → the new vehicle or null.
 */
export async function openPanelPick({ spec = {}, externalCancel = null, mirror = false } = {}) {
  const actor = game.actors?.get(spec.actorId);
  if (!actor) return null;
  const base = R.readVehicle(actor);
  const id = foundry.utils.randomID();
  const send = (msg) => { if (mirror) sendWatch({ id, actorId: actor.id, ...msg }); };
  let resolveFn; const result = new Promise((r) => { resolveFn = r; });
  let done = false;
  const finish = (val) => {
    if (done) return; done = true;
    send({ op: "close" });
    window.removeEventListener("keydown", onKey, true);
    setS(null);
    resolveFn(val);
  };
  externalCancel?.then?.(() => finish(null));
  const M = modelOf(actor, { view: spec.mode === "heart" ? "heart" : "flex", flexSL: spec.flexSL, steedFree: !!spec.steedFree, canPurge: !!spec.canPurge,
    flexBase: base, v: R.clone(base), flexLabel: spec.label });
  if (spec.heartSL) M.sl.heart = spec.heartSL;
  const ctx = () => ({ ...R.ctxOf(actor), flex: { base, sl: M.sl.flex } });
  const onMove = (mid, dest) => {
    const r = R.tryMove(M.v, mid, dest, ctx());
    if (r.why === "") return;
    if (r.why) { M.bad = mid; M.msg = r.why; play(SND.bad, 0.35); paint(); return; }
    M.v = r.v; M.msg = ""; M.landed = mid; play(SND.pick, 0.4); paint();
    send({ op: "state", view: M.view, v: M.v, msg: "" });
  };
  const onClick = (z, el) => {
    if (z === "heart") { const pick = el.dataset.v; if (pick === "cure" && !M.canPurge) return; play(SND.pick, 0.5); finish({ pick, cure: el.dataset.cure ?? null }); return; }
    if (z === "heart-skip") return finish(null);
    if (z === "flex-cancel") return finish(null);
    if (z === "flex-ok") { const f = R.flexCount(base, M.v); if (f.out || f.in) finish({ en: M.v.en, hands: M.v.hands, opt: M.v.opt }); return; }
  };
  const onKey = (e) => {
    if (S?.hud?.locked) return;
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); finish(null); }
    if (e.key === "Enter" && M.view === "flex") { e.stopPropagation(); e.preventDefault(); onClick("flex-ok"); }
  };
  window.addEventListener("keydown", onKey, true);
  if (S?.mode === "peek") setS(null);   // a real pick replaces a peek
  // A GM's docked copy follows the Pilot's drafts while the desk is on Watch.
  const follow = (st = {}) => { if (done || !st.v) return; M.v = R.normVehicle({ ...base, ...st.v }); M.msg = st.msg ?? ""; paint(); };
  setS({ actorId: actor.id, mode: "pick", M, onMove, onClick, follow, cleanup: () => {} });
  send({ op: "open", view: M.view, v: M.v, flexSL: M.sl.flex, label: spec.label ?? null, heartSL: M.sl.heart, steedFree: M.steedFree });
  return result;
}

// ── spectator mirror of a pick in progress
let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(NS);
    _socket.register(WATCH, (msg) => { try { receiveWatch(msg); } catch (e) { console.warn(TAG, "watch failed", e); } });
  } catch (e) { console.warn(TAG, "socket failed", e); _socket = null; }
  return _socket;
}
function sendWatch(msg) {
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(WATCH, to, msg); } catch (e) { console.warn(TAG, "watch send failed", e); }
}
function receiveWatch(msg) {
  if (!msg?.actorId) return;
  // GM: a playable pick docked on the desk follows the Pilot (Watch); otherwise the watch copy docks there.
  if (gmRoute("pilot", { op: msg.op, state: msg })) return;
  const actor = game.actors?.get(msg.actorId);
  if (!actor) return;
  if (msg.op === "close") { if (S?.mode === "watch") setS(null); return; }
  const base = R.readVehicle(actor);
  const view = msg.view === "heart" ? "spectate" : "flex";
  const M = modelOf(actor, { view, readOnly: true, v: msg.v ? R.normVehicle({ ...base, ...msg.v }) : base, flexBase: base, flexLabel: msg.label ?? undefined, flexSL: msg.flexSL });
  if (S?.mode === "watch" && S.actorId === actor.id) { S.M = M; paint(); return; }
  if (S?.mode === "peek") setS(null);
  setS({ actorId: actor.id, mode: "watch", M, onClick: () => {} });
}

export function installHud() {
  Hooks.once("ready", () => { ensureSocket(); });
  Hooks.on("fu-hud-turn-status", (st) => {
    // A peek is a look between turns: the next turn closes it.
    const id = st?.phase === "acting" ? st.actorId ?? null : null;
    if (id !== _turnActorId && S?.mode === "peek") setS(null);
    _turnActorId = id;
  });
  Hooks.on("updateActor", (actor, diff) => {
    if (!S || S.actorId !== actor.id) return;
    if (foundry.utils.hasProperty(diff, `flags.${NS}.${R.FLAG}`) || foundry.utils.hasProperty(diff, "system.props")) refreshTurnPanel();
  });
  Hooks.on("deleteCombat", () => { _turnActorId = null; if (S?.mode === "peek") setS(null); });
  window.addEventListener("resize", () => { const r = document.getElementById(ROOT_ID); if (r && !S?.hud) placeHost(r); });
}
