// ============================================================================
// Conflict Event — Dragon's Gate: the one-side view (mockup r23, version C).
//
// Runs on EVERY client (dragons-gate.js only runs the rules on the GM). During
// a Dragon's Gate fight the bridge is wider than the screen; each client looks
// at one side of the Gate:
//   - a player: the side their own hero stands on (follows them when they
//     cross). Look left / Look right peek at the other side until their hero
//     moves or they look back.
//   - the GM / a spectator: the side of whoever is acting (mockup "camera
//     follows whose turn it is"); the Gate's face moves show the Front, its
//     tail moves Behind, Gate Crash the Front.
// When an action plays (its animation), every client slides to the side it
// lands on (where most targets stand), then back to its own side once the turn
// has moved on. The hosting GM sends both moments to everyone.
// Corner labels name each half Front / Behind.
//
// The view is this client's HOME view (director-camera setHomeView), so every
// "back to rest" (battle start, sidebar reframe, the end of a cinematic) lands
// on the side, not the stage centre. The 3D rig still measures travel from the
// stage centre, so a slide between sides reads as real camera travel.
//
// Numbers: mockup r23 CAMD + camTarget (one side, mode "turn").
// ============================================================================

import { isCameraSuspended } from "../../battle-director/camera-authority.js";
import { LOOK, startStage, stopStage, crashRound } from "./dragons-gate-stage.js";
import { turnChanceFor, RESTLESS_AT } from "./dragons-gate.js";
import { isGrappled } from "../../battle-director/grappled.js";

const NS = "fabula-ultima-companion";
const EVENT_ID = "dragons-gate";
const SIDE_FLAG = "dragonsGateSide";
const MARK_PREFIX = "Gate Move: ";
const FACING_FLAG = "dragonsGateFacing";

export const VIEW = Object.freeze({
  wallX: 430,          // WALL.x, stage-local reference px
  screenWall: { right: 490, left: 1262 },   // where the wall sits on a 1682-wide screen, per side looked at (start point)
  edgeBleed: 16,       // the slab's far edge sits this far past the screen edge (CSS px), so the other side never shows
  restX: 841, restY: 394,                   // REST (stage centre)
  refW: 1682,
  slideMs: 650,        // CAMD.slide: a plain side change
  panMs: 1100,         // CAMD.pan: the wall turned
  shakePx: 8,          // CAMD.shake, over 420 ms, on a turn
  shakeMs: 420,
  calmMs: 900,         // after an action's animation ends, wait this long before sliding back
  actionMaxMs: 15000,  // failsafe: an action view never outlives this
});

/** Stage-local camera target for one side (mockup camTarget, mode "turn"): the start point, before edgeFit. */
export function sideTarget(side) {
  const sx = side === "left" ? VIEW.screenWall.left : VIEW.screenWall.right;
  return { x: VIEW.wallX - sx + VIEW.restX, y: VIEW.restY };
}

/**
 * Canvas x shift that puts the slab's far edge just past the screen edge (looking right: the left edge; looking
 * left: the right edge), so only the side looked at shows, whatever this client's zoom (a player's HUD changes it).
 * view = the resolved camera ({ x, scale }), box = the look's drawn box (stage lookBox), w = viewport width.
 */
export function edgeFit(side, view, box, { w, left = 0, right = 0, bleed = VIEW.edgeBleed } = {}) {
  if (!view || !box || !(view.scale > 0)) return 0;
  const want = side === "right" ? left - bleed : w - right + bleed;   // screen x the far edge should sit at
  const edge = side === "right" ? box.left : box.right;
  const pivot = edge - (want - w / 2) / view.scale;
  return pivot - view.x;
}

/** Which side the Gate's move this turn hits: face moves the Front, tail moves Behind. */
export function sideOfGateMove(markName, front) {
  const back = front === "left" ? "right" : "left";
  const m = String(markName ?? "").replace(MARK_PREFIX, "");
  // (Kiln Breath / Hinge Lash: the old names, for a marker made before the rename)
  if (m === "Petrifying Breath" || m === "Kiln Breath" || m === "Gate Fang") return front;
  if (m === "Tail Lash" || m === "Hinge Lash" || m === "Rubble Spit" || m === "Settle") return back;
  return null;
}

// ── Live state (this client only; nothing is written) ───────────────────────
const S = {
  on: false, sceneId: null,
  focus: null,          // "left" | "right": what this client looks at
  peek: null,           // a Look left/right override (players)
  front: null,          // the Gate's face side last seen
  actingId: null,       // GM: the actor whose turn it is
  ui: null,
  action: null,         // the side an action is playing on (overrides everything while it plays)
  actionAt: 0, calm: 0,
};

const camApi = () => globalThis.FUCompanion?.api?.camera ?? null;
const isSpectator = () => !!globalThis.FUCompanion?.api?.Spectator?.isSpectator?.(game.user);
const watcher = () => game.user?.isGM || isSpectator();

function changeOf(actor, key) {
  for (const ae of actor?.effects ?? []) {
    if (!ae || ae.disabled) continue;
    for (const ch of (ae.changes ?? [])) if (ch?.key === key) return String(ch.value ?? "").trim().toLowerCase();
  }
  return "";
}

function sceneEventId(scene) {
  return scene?.flags?.[NS]?.oniFabula?.general?.conflictEvent ?? null;
}

function gateToken() {
  return (canvas?.tokens?.placeables ?? []).find((t) => changeOf(t.actor, "gate_front")) ?? null;
}

const heroTokens = () => (canvas?.tokens?.placeables ?? []).filter((t) => t.actor?.effects?.some((ae) => ae?.flags?.[NS]?.[SIDE_FLAG]) && !t.document?.flags?.[NS]?.isSummon);

function stage() {
  return camApi()?.stageOf?.(canvas.scene) ?? { x: 0, y: 0, w: VIEW.refW, h: 788 };
}

function intentFor(side) {
  const st = stage(), k = st.w / VIEW.refW, t = sideTarget(side);
  const intent = { point: { x: st.x + t.x * k, y: st.y + t.y * k }, zoom: 1 };
  // The look on screen for that side: the face where it points, else the back plating.
  try {
    const front = changeOf(gateToken()?.actor, "gate_front") || "right";
    const box = globalThis.__ONI_DG_STAGE__?.lookBox?.(side === front ? "face" : "back");
    const view = camApi()?.resolveIntent?.(intent, canvas.scene);
    const ins = camApi()?.reservedInsets?.() ?? {};
    intent.point.x += edgeFit(side, view, box, { w: window.innerWidth, left: ins.left ?? 0, right: ins.right ?? 0 });
  } catch (e) { console.warn("[DragonsGate:view] edge fit failed", e); }
  return intent;
}

/** The side this client should look at now. */
function wantedSide() {
  const g = gateToken();
  const front = changeOf(g?.actor, "gate_front") || "right";
  if (S.action) return S.action;
  if (S.peek) return S.peek;
  if (!watcher()) {
    const me = game.user?.character;
    const tok = me ? (canvas.tokens.placeables.find((t) => t.actor?.id === me.id || t.document.actorId === me.id)) : null;
    const side = changeOf(tok?.actor, "battle_side");
    return side === "left" || side === "right" ? side : front;
  }
  // GM / spectator: whose turn it is.
  const acting = S.actingId ? canvas.tokens.placeables.find((t) => t.actor?.id === S.actingId || t.document.actorId === S.actingId) : null;
  if (acting && acting === g) {
    const mark = (g.actor?.effects ?? []).find((ae) => String(ae.name ?? "").startsWith(MARK_PREFIX));
    return sideOfGateMove(mark?.name, front) ?? S.focus ?? front;
  }
  const side = changeOf(acting?.actor, "battle_side");
  if (side === "left" || side === "right") return side;
  return S.focus ?? front;
}

/** Is the camera away from where this client's side view would put it? */
function awayFrom(side) {
  const api = camApi();
  const v = api?.resolveIntent?.(intentFor(side), canvas.scene);
  if (!v) return false;
  return Math.abs(canvas.stage.pivot.x - v.x) > 40 || Math.abs(canvas.stage.pivot.y - v.y) > 40
    || Math.abs(canvas.stage.scale.x - v.scale) > 0.02;
}

async function look(side, { turned = false, instant = false, reassert = false } = {}) {
  const api = camApi();
  if (!api || !side) return;
  const changed = side !== S.focus;
  S.focus = side;
  paintUi();
  // Re-assert only when nothing else holds the camera (a cinematic, the battle entrance).
  if (!changed && !instant && !(reassert && !isCameraSuspended() && awayFrom(side))) return;
  const ms = instant || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : (turned ? VIEW.panMs : VIEW.slideMs);
  try { await api.panTo(intentFor(side), { duration: ms, scene: canvas.scene }); } catch (e) { console.warn("[DragonsGate:view] pan failed", e); }
  // The 3D camera draws the slab a little differently once it has moved: measure again and settle the edge.
  try {
    await new Promise((r) => setTimeout(r, 60));
    if (S.focus !== side) return;
    const again = intentFor(side), v = api.resolveIntent?.(again, canvas.scene);
    if (v && Math.abs(canvas.stage.pivot.x - v.x) * canvas.stage.scale.x > 3) await api.panTo(again, { duration: Math.min(200, ms), scene: canvas.scene });
  } catch { /* the first pan stands */ }
}

function shake() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // A relative nudge on y only, so it rides on top of the pan that a turn also starts.
  const t0 = performance.now();
  let was = 0;
  const step = (now) => {
    const s = Math.min(1, (now - t0) / VIEW.shakeMs);
    const sh = !S.on || s >= 1 ? 0 : VIEW.shakePx * (1 - s) * Math.sin(s * 46);
    canvas.stage.pivot.y += sh - was;
    was = sh;
    if (S.on && s < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Tell the stage dressing what the Gate is doing (face side, Gate Crash round, turning next round). */
function updateLook(g) {
  LOOK.front = changeOf(g?.actor, "gate_front") || "right";
  const gauge = (g?.actor?.effects ?? []).map((ae) => ae?.flags?.[NS]?.gauge).find((x) => x && x.id === "overdrive") ?? null;
  LOOK.danger = crashRound(gauge);
  const facing = (g?.actor?.effects ?? []).find((ae) => ae?.flags?.[NS]?.[FACING_FLAG]);
  const ff = facing?.flags?.[NS]?.[FACING_FLAG] ?? {};
  const round = Number(ff.nowRound) || 0;
  LOOK.tell = round > 0 && turnChanceFor({ round, lastTurnRound: ff.lastTurnRound, crash: LOOK.danger }) >= RESTLESS_AT;
  updateCross();
}

/**
 * The floor arrows (conflict-event rule, user 12-10): drawn only when crossing is possible locally, i.e. this
 * player's own hero is in the fight on a side, standing (HP > 0) and not Grappled. GM / spectators: none.
 */
function updateCross() {
  LOOK.cross = null;
  if (watcher()) return;
  const me = game.user?.character;
  const tok = me ? canvas.tokens.placeables.find((t) => t.actor?.id === me.id || t.document.actorId === me.id) : null;
  const a = tok?.actor;
  if (!a || !a.effects?.some((ae) => ae?.flags?.[NS]?.[SIDE_FLAG])) return;
  const side = changeOf(a, "battle_side");
  if (side !== "left" && side !== "right") return;
  if (!(Number(a.system?.props?.current_hp ?? 1) > 0) || isGrappled(a)) return;
  LOOK.cross = side;
}

function refresh({ instant = false, reassert = false } = {}) {
  if (!S.on) return;
  const g = gateToken();
  updateLook(g);
  const front = changeOf(g?.actor, "gate_front") || null;
  const turned = !!(S.front && front && front !== S.front);
  S.front = front;
  // A player's peek ends when their own hero changes side.
  // A turn re-takes the side view too (something else may have the camera elsewhere).
  look(wantedSide(), { turned, instant, reassert: reassert || turned });
  if (turned) shake();
  paintUi();
}

// ── HUD: corner labels, Look buttons ────────────────────────────────────────────────────────────────────
const CSS = `
#fu-dg-view{position:fixed;inset:0;pointer-events:none;z-index:60;font-family:var(--font-primary,sans-serif)}
#fu-dg-view .zone{position:absolute;top:12px;padding:2px 10px;background:rgba(23,20,31,.85);color:#f2e9d8;font:700 17px var(--font-primary,serif);border-radius:3px}
#fu-dg-view .zone.f{color:#ff8a6a}#fu-dg-view .zone.b{color:#7fe6da}
#fu-dg-view .look{position:absolute;top:calc(34% - 34px);pointer-events:auto;background:rgba(23,20,31,.88);color:#f2e9d8;border:1px solid rgba(200,180,140,.45);font:600 13px var(--font-primary,sans-serif);padding:3px 9px;cursor:pointer;width:auto;line-height:1.4}
#fu-dg-view .look:hover{border-color:#e8c98a}
#fu-dg-view .look[aria-pressed=true]{opacity:.45}
`;

function insets() {
  const ins = { ...(camApi()?.reservedInsets?.() ?? { left: 0, right: 0, top: 0, bottom: 0 }) };
  // The GM desk's rail docks on the left edge.
  const rail = document.querySelector("#fud-gm-desk .gmd-bar");
  const r = rail?.offsetParent ? rail.getBoundingClientRect() : null;
  if (r && r.left < 40 && r.width < 200) ins.left = Math.max(ins.left, r.right + 4);
  return ins;
}

function buildUi() {
  if (S.ui) return;
  if (!document.getElementById("fu-dg-view-css")) {
    const st = document.createElement("style"); st.id = "fu-dg-view-css"; st.textContent = CSS; document.head.append(st);
  }
  const root = document.createElement("div");
  root.id = "fu-dg-view";
  root.innerHTML = `<div class="zone" data-z="left"></div><div class="zone" data-z="right"></div>
    <button type="button" class="look" data-l="left">◀ Look left</button><button type="button" class="look" data-l="right">Look right ▶</button>`;
  root.querySelectorAll(".look").forEach((b) => b.addEventListener("click", () => {
    const side = b.dataset.l;
    // Looking at the side you'd see anyway clears the peek.
    S.peek = null;
    S.peek = side === wantedSide() ? null : side;
    look(side);
  }));
  document.body.append(root);
  S.ui = root;
}

function paintUi() {
  if (!S.ui) return;
  const ins = insets();
  const front = S.front || "right";
  for (const z of S.ui.querySelectorAll(".zone")) {
    const isFront = z.dataset.z === front;
    z.textContent = isFront ? "Front" : "Behind";
    z.className = "zone " + (isFront ? "f" : "b");
    z.style.left = z.dataset.z === "left" ? `${ins.left + 120}px` : "";
    z.style.right = z.dataset.z === "right" ? `${ins.right + 16}px` : "";
    // Only the side on screen is named: the slab hides the other half (user 12-10: "Behind" over the Front read wrong).
    z.style.display = S.focus && z.dataset.z !== S.focus ? "none" : "";
  }
  for (const b of S.ui.querySelectorAll(".look")) {
    b.style.left = b.dataset.l === "left" ? `${ins.left + 4}px` : "";
    b.style.right = b.dataset.l === "right" ? `${ins.right + 4}px` : "";
    b.setAttribute("aria-pressed", String(b.dataset.l === S.focus));
  }
}

// ── Camera to the action ────────────────────────────────────────────────────
const sideOf = (tok) => {
  const a = tok?.actor ?? tok?.document?.actor ?? (tok?.effects && tok?.system ? tok : null) ?? (tok?.actorId ? game.actors.get(tok.actorId) : null);
  const v = changeOf(a, "battle_side");
  return v === "left" || v === "right" ? v : null;
};

async function tokenOf(ref) {
  if (!ref) return null;
  if (ref.document || ref.actor) return ref;
  if (typeof ref === "string") {
    const byId = canvas.tokens.get(ref);
    if (byId) return byId;
    try { const d = await fromUuid(ref); return d?.object ?? d ?? null; } catch { return null; }
  }
  return null;
}

/** The side an action lands on: where most of its targets stand, else where its user stands. */
export function sideOfAction(targetSides, sourceSide) {
  const n = { left: 0, right: 0 };
  for (const s of targetSides) if (s === "left" || s === "right") n[s]++;
  if (n.left || n.right) return n.left > n.right ? "left" : n.right > n.left ? "right" : (sourceSide ?? null);
  return sourceSide ?? null;
}

async function onActionStart(p) {
  if (!S.on) return;
  const targets = [];
  for (const t of (Array.isArray(p?.targets) ? p.targets : [])) targets.push(await tokenOf(t));
  const src = await tokenOf(p?.actorUuid ?? null);
  const side = sideOfAction(targets.map(sideOf), sideOf(src));
  if (!side) return;
  clearTimeout(S.calm);
  S.action = side; S.actionAt = performance.now();
  look(side);
  S.calm = setTimeout(endAction, VIEW.actionMaxMs);
}

function endAction() {
  if (!S.action) return;
  S.action = null;
  if (S.on) look(wantedSide());
}

// The director runs on the hosting GM only, so that GM tells every client when an action starts playing (its
// animation) and when the turn has moved on. The final targets come from "fu-director-action" (CONFIRM).
const SOCKET = `module.${NS}`;
const MSG = "fu-dragons-gate-action";
const END_STATES = new Set(["TURN_END", "ROUND_END", "TURN_START", "DECLARE", "IDLE"]);
const isHost = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;
const host = { pending: null, playing: false };

function sendAction(m) {
  const msg = { type: MSG, sceneId: canvas.scene?.id ?? null, ...m };
  try { game.socket.emit(SOCKET, msg); } catch (e) { console.warn("[DragonsGate:view] action broadcast failed", e); }
  onActionMsg(msg);
}

function onActionMsg(d) {
  if (d?.type !== MSG || !S.on || d.sceneId !== S.sceneId) return;
  if (d.phase === "start") onActionStart(d).catch((e) => console.warn("[DragonsGate:view] action pan failed", e));
  else if (d.phase === "end") onActionEnd();
}

function onDirectorAction(a) {
  if (!S.on || !isHost()) return;
  host.pending = { actorUuid: a?.actorUuid ?? null, targets: [...(a?.targetTokenUuids ?? [])] };
}

function onDirectorState(st) {
  if (!S.on || !isHost()) return;
  const state = st?.state;
  if (state === "ANIMATION" && host.pending) {
    sendAction({ phase: "start", ...host.pending });
    host.pending = null; host.playing = true;
  } else if (host.playing && END_STATES.has(state)) {
    host.playing = false;
    sendAction({ phase: "end" });
  }
}

function onActionEnd() {
  if (!S.on || !S.action) return;
  clearTimeout(S.calm);
  S.calm = setTimeout(endAction, VIEW.calmMs);
}

// ── Lifecycle ───────────────────────────────────────────────────────────────
function shouldRun() {
  return !!canvas?.ready && sceneEventId(canvas.scene) === EVENT_ID && !!gateToken();
}

function start() {
  if (S.on) return;
  S.on = true; S.sceneId = canvas.scene.id; S.focus = null; S.peek = null; S.front = null; S.action = null;
  camApi()?.setHomeView?.((scene) => (S.on && scene?.id === S.sceneId && S.focus ? intentFor(S.focus) : null));
  buildUi();
  LOOK.gate = gateToken; LOOK.stage = stage;
  updateLook(gateToken());
  startStage();
  refresh({ instant: true });
}

function stop() {
  if (!S.on) return;
  S.on = false;
  clearTimeout(S.calm); S.action = null;
  camApi()?.setHomeView?.(null);
  stopStage();
  S.ui?.remove(); S.ui = null;
}

let pending = 0;
function sync() {
  clearTimeout(pending);
  pending = setTimeout(() => {
    if (shouldRun()) { if (!S.on) start(); else refresh(); }
    else stop();
  }, 60);
}

globalThis.Hooks?.once?.("ready", () => {
  Hooks.on("canvasReady", sync);
  Hooks.on("canvasTearDown", stop);
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
    Hooks.on(h, (ae) => {
      if (!S.on && !ae?.changes?.some?.((c) => c.key === "gate_front")) return;
      // A player's own crossing ends their peek.
      const me = game.user?.character;
      if (S.peek && me && ae?.parent?.id === me.id && ae?.flags?.[NS]?.[SIDE_FLAG]) S.peek = null;
      sync();
    });
  }
  // Every turn status: the GM follows the acting side; everyone re-takes their view if something
  // (the battle entrance, a close-up that restored an old view) left the camera elsewhere.
  Hooks.on("fu-hud-turn-status", (status) => {
    S.actingId = status?.phase === "acting" ? (status.actorId ?? null) : (status?.actorId ?? S.actingId);
    if (S.on) refresh({ reassert: true }); else sync();
  });
  // Downed or back up: the arrows follow the hero's HP.
  Hooks.on("updateActor", (actor) => { if (S.on && actor?.id === game.user?.character?.id) updateCross(); });
  Hooks.on("fu-battle-start-closed", () => { if (S.on) refresh({ reassert: true }); });
  Hooks.on("collapseSidebar", () => setTimeout(paintUi, 50));
  // An action playing: look where it lands, back home when it is over (sent by the hosting GM).
  Hooks.on("fu-director-action", onDirectorAction);
  Hooks.on("fu-director-state", onDirectorState);
  game.socket?.on?.(SOCKET, onActionMsg);
  sync();
});
