// ============================================================================
// Conflict Event — Dragon's Gate: the dressed 3D stage (mockup r23, version C).
//
// Runs on EVERY client, driven by dragons-gate-view.js (which owns the camera
// side and tells this file what it sees through LOOK). Nothing is written to
// any document; it is all this client's drawing.
//
//   - Floor glow: the floor each side of the wall tints, Front hot red, Behind
//     cool teal (backdrop shader patch, eased as the Gate turns).
//   - Danger pulse: in the Gate Crash round (the Overdrive bar's last third)
//     the Front floor pulses red with stripes.
//   - The boundary: a faint light line on the floor through the Gate, along
//     the hall's depth, where Front meets Behind. (The mockup's masonry wall
//     plane was cut on review: the Gate sprite carries that look.)
//   - Face / back looks: the Gate token shows its face from the Front and its
//     back plating from Behind; when it turns, one look squeezes out through
//     the wall line and the other squeezes in. A shiver the round before it
//     turns.
//   - Real art (user's parts, 12-10): looping idle videos per look, each with its own spot and size
//     (TUNE.looks, from the placement page r4), no colour grade by default.
//   - Crossing arrows: faint chevrons on the floor past the wall's near end, pointing to the other
//     side, only for a player whose own hero can cross right now (LOOK.cross, set by the view).
//   - Action card nudge: while the face is on screen the battle's action card slides a little toward the
//     wall, so it covers less of the dragon's head (not while the reaction hand has stepped it aside).
//   - Motes: in the Gate Crash round, 14 teal sparks drift from the Front
//     floor into the breach (the way out).
//
// Every number below is the mockup's (r23 boot3 / frameC), except the boundary
// line (review round 3). Coordinates are
// stage-local on the 1682x788 reference, like the mockup's.
// ============================================================================

import { floorPoint3, liveBattler, battlerDrawScale } from "../../battle-director/battle-stage-3d-rules.js";

const NS = "fabula-ultima-companion";
const EVENT_ID = "dragons-gate";
const ART = "modules/fabula-ultima-companion/assets/dragons-gate/";

export const STAGE = Object.freeze({
  wall: { x: 430, y: 430 },        // WALL
  breach: { x: 430, y: 566 },      // BREACH
  // Floor glow + danger (BG shader patch)
  hot: [0.94, 0.30, 0.18], cool: [0.30, 0.80, 0.75],
  glowEaseMs: 220, dangerEaseMs: 300, dangerPeriodMs: 190,
  glowRows: { near: 640, far: 190 },   // zN / zF
  // Boundary line: metres either side of the wall line, colour, strength of the line and of its soft glow
  line: { halfM: 0.06, glowM: 0.5, color: [1, 0.94, 0.82], alpha: 0.38, glowAlpha: 0.12 },
  // Face / back looks (the look's wall foot (40.9 %, 98.1 %) sits on the token's feet: migration GATE_LOOK)
  rotEaseMs: 180, spriteH: 405,
  tellPx: 1.6, tellPeriodMs: 34, puff: 0, puffPeriodMs: 700,   // puff off: the idle video breathes
  // Colour grading (the mockup's CSS filters on each look) and the Gate Crash glow
  gradeFace: { sat: 0.68, hue: -8, bright: 0.97 },
  gradeBack: { sat: 0.55, hue: -12, bright: 0.9 },
  crashBright: 1.18, crashGlow: [1, 0.353, 0.118], crashGlowPeriodMs: 160,
  // Motes
  motes: 14, motePeriodMs: 2300,
  // The action card steps aside from the dragon's head while the face is on screen (user 12-10): px at a
  // 1920-wide screen, toward the wall (away from where the head reaches), eased.
  cardNudgePx: 120, cardNudgeEaseMs: 200,
});

/**
 * The real art (placement page r4, 12-10). Live-editable (the sandbox tuning panel writes here); the numbers are the
 * shipped values. Per look: the idle video + its still (first frame), the wall's floor point in the art (anchor),
 * the rest scale (canvas px per art px at k = 1, before the camera's depth scale) and the floor point the look
 * stands on, as an offset from the token's feet in canvas px (x is mirrored with the art: + = the way the
 * unmirrored art faces). The 3D camera projects that floor point like a battler's feet every frame, so the look
 * stays planted under every camera (side views, close-ups, the sway).
 * Arrows: stage-local reference spot of the chevrons' centre, length (ref px) and direction (+1 = toward the
 * right side), one per viewer side.
 */
export const TUNE = {
  looks: {
    face: { idle: "Gate_Face_Idle.webm", still: "Gate_Face.webp", anchor: [0.3737, 0.9915], scale: 1.906, x: 133.7, y: 248.9 },
    back: { idle: "Gate_Back_Idle.webm", still: "Gate_Back.webp", anchor: [0.6281, 0.9915], scale: 1.906, x: 204, y: 217.6 },
  },
  grade: false,                 // the placeholder's colour grade (gradeFace / gradeBack); off for the real art
  arrows: {
    left: { x: 409, y: 709, len: 272, dir: 1 },
    right: { x: 137, y: 719, len: 350, dir: -1 },
    alpha: 1, periodMs: 1100, easeMs: 400,
    force: null,                // tuning only: "left" | "right" shows that arrow whatever the hero can do
  },
};

/** CSS "saturate(sat) hue-rotate(hue deg) brightness(bright)" as a PIXI ColorMatrixFilter matrix (5x4). */
export function cssGrade({ sat = 1, hue = 0, bright = 1 } = {}) {
  const S = [
    0.213 + 0.787 * sat, 0.715 - 0.715 * sat, 0.072 - 0.072 * sat,
    0.213 - 0.213 * sat, 0.715 + 0.285 * sat, 0.072 - 0.072 * sat,
    0.213 - 0.213 * sat, 0.715 - 0.715 * sat, 0.072 + 0.928 * sat,
  ];
  const a = (hue * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
  const H = [
    0.213 + c * 0.787 - n * 0.213, 0.715 - c * 0.715 - n * 0.715, 0.072 - c * 0.072 + n * 0.928,
    0.213 - c * 0.213 + n * 0.143, 0.715 + c * 0.285 + n * 0.140, 0.072 - c * 0.072 - n * 0.283,
    0.213 - c * 0.213 - n * 0.787, 0.715 - c * 0.715 + n * 0.715, 0.072 + c * 0.928 + n * 0.072,
  ];
  // CSS applies left to right: brightness(hue(saturate(x))).
  const M = [];
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
    let v = 0;
    for (let j = 0; j < 3; j++) v += H[r * 3 + j] * S[j * 3 + k];
    M[r * 3 + k] = v * bright;
  }
  return [M[0], M[1], M[2], 0, 0, M[3], M[4], M[5], 0, 0, M[6], M[7], M[8], 0, 0, 0, 0, 0, 1, 0];
}

/**
 * The two looks while the Gate turns. rot eases between 38 (face right) and 218 (face left); vis is the
 * side on screen. Returns each look's squeeze (0 = edge on, 1 = full).
 */
export function looksAt(rot, vis) {
  const tt = Math.max(0, Math.min(1, (rot - 38) / 180));
  const n = vis === "right" ? 1 - tt : tt;
  return { face: Math.max(0, n * 2 - 1), back: Math.max(0, 1 - n * 2) };
}

/** Mote n at phase u (0..1), stage-local; dir -1 when the Front is left. */
export function moteAt(n, u, dir) {
  const g = u * u;
  return {
    x: STAGE.breach.x + dir * (620 - ((30 * n) % 90)) * (1 - g),
    y: STAGE.breach.y + (((n * 53) % 200) - 110) * (1 - g),
    lift: 14 + 26 * Math.sin(u * 3.1 + n),
    alpha: Math.sin(Math.PI * u),
  };
}

/** The Gate Crash round: the Overdrive bar is in its last third. */
export function crashRound(gauge) {
  const x = Number(gauge?.x) || 0, p = Number(gauge?.points) || 0;
  return x > 0 && p >= (x * 2) / 3 - 0.5 && !gauge?.firing;
}

// ── What the view tells us ──────────────────────────────────────────────────
export const LOOK = {
  on: false,
  front: "right",       // the Gate's face side
  danger: false,        // Gate Crash round
  tell: false,          // it turns next round
  cross: null,          // "left" | "right": this client's hero stands there and can cross now (else null)
  gate: null,           // () => Token
  stage: null,          // () => {x, y, w, h}
};

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Stage-local -> canvas.
function toCanvas(p) {
  const st = LOOK.stage?.() ?? { x: 0, y: 0, w: 1682 };
  const k = st.w / 1682;
  return { x: st.x + p.x * k, y: st.y + p.y * k };
}

// ── Live 3D state shared between the backdrop extra and the 2D tick ────────
const R = {
  rot: 38, init: false, dz: 0, pulse: 0, last: 0,
  vis: "right",
  cam: null, camAt: -1e9,   // last 3D frame's {rig, P}
  tex: null,                // PIXI textures {face, back} (stills), vid {face, back}: {v, tex}
  vid: null, ar: 0,
  applied: null,            // what we last wrote to the Gate mesh
  motesEl: null,
};

// ── The backdrop extra (floor glow, danger, boundary line) ──────────────────
const f1 = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));   // a GLSL float literal
const L = STAGE.line;
const FRAG_UNIFORMS = "uniform float grid,fallSh,gk,wallX,zN,zF,danger,dangerSide,lineOn,arOn,arT; uniform vec3 cL,cR; uniform vec4 arP;\nvoid main(){";
// Crossing arrows: 3 chevrons on the floor (arP = centre X, centre Z, half length, direction in floor X), a pulse
// running the way they point (the placement page's drawArrows, in floor metres).
const FRAG_ARROWS = "if(arOn>0.001){float H=arP.z;float ch=2.0*H/3.0;float hw=ch*0.32;float hh=ch*0.55;float u=(vW.x-arP.x)*arP.w;float v=abs(vW.z-arP.y);float acc=0.0;"
  + "for(int i=0;i<3;i++){float fi=float(i);float up=u-(-H+ch*(fi+0.5));float d=abs(up-(hw-2.0*hw*min(v,hh)/hh))*0.7+max(0.0,v-hh);"
  + "float a=0.18+0.55*max(0.0,sin(3.14159*fract(arT-fi/3.0)));acc=max(acc,a*(0.9*(1.0-smoothstep(ch*0.03,ch*0.06,d))+0.35*(1.0-smoothstep(ch*0.05,ch*0.16,d))));}"
  + "c=mix(c,vec3(0.82,0.97,1.0),arOn*min(1.0,acc)*low);}";
const FRAG_GLOW = "{float low=1.0-smoothstep(0.02,0.5,vW.y);float dx=vW.x-wallX;float e=smoothstep(0.6,2.2,abs(dx))*(1.0-smoothstep(9.0,17.0,abs(dx)));float zz=smoothstep(zF-1.0,zF+2.0,vW.z)*(1.0-smoothstep(zN-3.0,zN+1.0,vW.z));vec3 gl=dx<0.0?cL:cR;c=mix(c,c*0.75+gl*0.45,0.6*gk*e*zz*low);float gx=step(0.72,fract(dx*0.55))+step(0.78,fract(vW.z*0.16));c*=1.0-0.75*grid*min(1.0,gx+0.25)*smoothstep(1.5,3.0,dx*dangerSide)*(1.0-smoothstep(17.0,19.0,dx*dangerSide))*zz*low;c*=1.0-0.8*fallSh*(1.0-smoothstep(0.4,2.6,abs(dx)))*low;float ds=smoothstep(0.3,1.2,dx*dangerSide)*(1.0-smoothstep(16.0,26.0,dx*dangerSide));float band=0.6+0.4*step(0.5,fract((dx+vW.z)*0.22));c=mix(c,vec3(1.0,0.16,0.08),0.62*danger*ds*zz*low*band);"
  // The boundary: a thin light line on the wall line, with a soft glow either side.
  + `float bl=1.0-smoothstep(${f1(L.halfM)},${f1(L.halfM * 2.2)},abs(dx));float bg=1.0-smoothstep(${f1(L.halfM)},${f1(L.glowM)},abs(dx));`
  + `c=mix(c,vec3(${L.color.map(f1).join(",")}),lineOn*(${f1(L.alpha)}*bl+${f1(L.glowAlpha)}*bg)*zz*low);${FRAG_ARROWS}}\n  gl_FragColor = vec4(c, 1.0);`;

function sceneIsGate(scene) {
  return scene?.flags?.[NS]?.oniFabula?.general?.conflictEvent === EVENT_ID;
}

function stageExtra({ THREE, scene, P }) {
  if (!sceneIsGate(scene)) return null;
  const Z = (row) => floorPoint3(toCanvas({ x: 0, y: row }), P).Z;
  const wall = floorPoint3(toCanvas(STAGE.wall), P);
  const uniforms = {
    grid: { value: 0 }, fallSh: { value: 0 }, gk: { value: 1 }, danger: { value: 0 }, dangerSide: { value: 1 }, lineOn: { value: 1 },
    wallX: { value: wall.X }, zN: { value: Z(STAGE.glowRows.near) }, zF: { value: Z(STAGE.glowRows.far) },
    cL: { value: new THREE.Vector3() }, cR: { value: new THREE.Vector3() },
    arOn: { value: 0 }, arT: { value: 0 }, arP: { value: new THREE.Vector4() },
  };
  // An arrow's centre, half length and direction in floor metres (re-read each frame: the tuning panel edits TUNE).
  const arrowFloor = (a) => {
    const k = (LOOK.stage?.()?.w ?? 1682) / 1682;
    const c = floorPoint3(toCanvas({ x: a.x, y: a.y }), P);
    const l = floorPoint3(toCanvas({ x: a.x - a.len / 2, y: a.y }), P), r = floorPoint3(toCanvas({ x: a.x + a.len / 2, y: a.y }), P);
    return [c.X, c.Z, Math.abs(r.X - l.X) / 2 || 0.01 * k, Math.sign(r.X - l.X || 1) * (a.dir < 0 ? -1 : 1)];
  };
  return {
    uniforms,
    patchFrag: (src) => src.replace("void main(){", FRAG_UNIFORMS).replace("gl_FragColor = vec4(c, 1.0);", FRAG_GLOW),
    frame({ now, win, mat: bgMat }) {
      const dt = Math.max(0, Math.min(60, now - (R.last || now)));
      R.last = now;
      const faceL = LOOK.front === "left";
      // Floor glow: the face side hot, the back side cool, eased.
      for (const [n, hot] of [["cL", faceL], ["cR", !faceL]]) {
        const v = bgMat.uniforms[n].value, t = hot ? STAGE.hot : STAGE.cool, q = Math.min(1, dt / STAGE.glowEaseMs);
        if (!R.init) v.set(...t);
        v.x += (t[0] - v.x) * q; v.y += (t[1] - v.y) * q; v.z += (t[2] - v.z) * q;
      }
      R.init = true;
      // The side on screen: the wall line left of centre means we look at the right side.
      const wc = toCanvas(STAGE.wall);
      R.vis = (wc.x - win.x) / win.w < 0.5 ? "right" : "left";
      bgMat.uniforms.lineOn.value = LOOK.gate?.() ? 1 : 0;
      // Danger pulse on the Front floor.
      R.dz += ((LOOK.danger ? 1 : 0) - R.dz) * Math.min(1, dt / STAGE.dangerEaseMs);
      bgMat.uniforms.danger.value = R.dz * (0.55 + 0.45 * Math.sin(now / STAGE.dangerPeriodMs));
      bgMat.uniforms.dangerSide.value = faceL ? -1 : 1;
      // Crossing arrows: this client's side, only while its hero can cross (or forced while tuning).
      const want = TUNE.arrows.force ?? LOOK.cross;
      if (want) R.arSide = want;
      R.ar += ((want && LOOK.gate?.() ? 1 : 0) - R.ar) * Math.min(1, dt / TUNE.arrows.easeMs);
      const a = TUNE.arrows[R.arSide ?? "left"];
      bgMat.uniforms.arOn.value = R.ar < 0.002 ? 0 : R.ar * TUNE.arrows.alpha;
      if (a && R.ar >= 0.002) {
        bgMat.uniforms.arP.value.set(...arrowFloor(a));
        bgMat.uniforms.arT.value = reduced() ? 0.5 : (now / TUNE.arrows.periodMs) % 1000;
      }
    },
    afterBattlers({ now, rig, P: PP, win, camera }) {
      R.cam = { rig, P: PP, win }; R.camAt = now;
      // The Gate's look as a battler standing on its own floor point (the camera placed the token's mesh against
      // the token's feet; the camera puts the 2D values back after the draw).
      const pl = R.place, m = pl?.mesh;
      if (!m || m.destroyed || !LOOK.on || m !== LOOK.gate?.()?.mesh) return;
      const p = camera?.projectFoot?.(pl.foot);
      if (!p) return;
      m.position.set(p.x + pl.jit * p.m, p.y);
      m.scale.set(pl.sx * p.m, pl.sy * p.m);
    },
    dispose() {
      R.init = false; R.cam = null;
    },
  };
}

// ── The Gate's looks ────────────────────────────────────────────────────────
function loadLooks() {
  if (R.tex) return R.tex;
  R.tex = {}; R.vid = {};
  for (const key of ["face", "back"]) {
    const L = TUNE.looks[key];
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { R.tex[key] = PIXI.Texture.from(img); };
    img.src = foundry.utils.getRoute(ART + L.still);
    // The idle: a muted looping video, played only while its look is on screen.
    try {
      const v = document.createElement("video");
      Object.assign(v, { muted: true, loop: true, playsInline: true, preload: "auto", crossOrigin: "anonymous" });
      v.src = foundry.utils.getRoute(ART + L.idle);
      R.vid[key] = { v, tex: PIXI.Texture.from(v, { resourceOptions: { autoPlay: false } }) };
    } catch (e) { console.warn("[DragonsGate:stage] idle video failed", e); }
  }
  return R.tex;
}

/** The texture to show for a look: its idle once the video has a frame, else the still. Plays it, pauses the other. */
function lookTexture(key) {
  const rm = reduced();
  let out = R.tex?.[key] ?? null;
  for (const k of ["face", "back"]) {
    const h = R.vid?.[k];
    if (!h) continue;
    const play = LOOK.on && k === key && !rm;
    if (play && h.v.paused) h.v.play().catch(() => {});
    else if (!play && !h.v.paused) h.v.pause();
    if (k === key && !rm && h.tex.baseTexture.valid && h.v.readyState >= 2) out = h.tex;
  }
  return out;
}

const depthLive = () => performance.now() - R.camAt < 120;

/**
 * Every frame before the draw: pick the look, squeeze it through a turn, shiver before one.
 * Writes are absolute from Foundry's own values (re-read whenever Foundry changed them), so they never stack.
 */
function dressGate(now, dt) {
  const t = LOOK.on ? LOOK.gate?.() : null;
  const m = t?.mesh;
  if (!m || m.destroyed) { R.applied = null; R.faceOn = 0; return; }
  const tex = loadLooks();
  const depth = depthLive();
  if (!depth) {
    // Flat view: the side on screen from where the wall sits.
    const st = canvas.stage, half = canvas.app.renderer.screen.width / (2 * st.scale.x);
    const wc = toCanvas(STAGE.wall);
    R.vis = (wc.x - (st.pivot.x - half)) / (2 * half) < 0.5 ? "right" : "left";
  }
  const faceL = LOOK.front === "left";
  R.rot += ((38 + 180 * (faceL ? 1 : 0)) - R.rot) * Math.min(1, dt / STAGE.rotEaseMs);
  const f = looksAt(R.rot, R.vis);
  const useFace = f.face > 0.02 || !(f.back > 0.02);
  const amt = useFace ? f.face : f.back;
  const key = useFace ? "face" : "back";
  const L = TUNE.looks[key];
  const want = lookTexture(key) ?? tex[key];

  const A = R.applied;
  const fresh = !A || A.mesh !== m;
  const base = fresh ? { sx: m.scale.x, sy: m.scale.y, x: m.position.x, y: m.position.y, ax: m.anchor.x, ay: m.anchor.y, alpha: m.alpha, tex: m.texture } : A.base;
  if (!fresh) {
    if (m.scale.x !== A.sx) base.sx = m.scale.x;
    if (m.scale.y !== A.sy) base.sy = m.scale.y;
    if (m.position.x !== A.x) base.x = m.position.x;
    if (m.position.y !== A.y) base.y = m.position.y;
    if (m.anchor.x !== A.ax || m.anchor.y !== A.ay) { base.ax = m.anchor.x; base.ay = m.anchor.y; }
    if (m.alpha !== A.alpha) base.alpha = m.alpha;
    if (m.texture !== A.tex) base.tex = m.texture;
  }
  const rm = reduced();
  // The art is drawn for the face on the right: mirrored while the face points left (flips edge-on, mid-turn).
  const mir = R.rot > 128 ? -1 : 1;
  const k = (LOOK.stage?.()?.w ?? 1682) / 1682;
  const puff = rm ? 1 : 1 + STAGE.puff * Math.sin(now / STAGE.puffPeriodMs);
  const jit = !rm && LOOK.tell ? Math.sin(now / STAGE.tellPeriodMs) * STAGE.tellPx : 0;
  if (want && m.texture !== want) m.texture = want;
  gradeGate(m, useFace, now);
  // Foundry puts the mesh at the token's centre (base). The look stands on its floor point (token feet + offset):
  // flat, drawn right there at rest scale; under the 3D camera, afterBattlers re-projects it this frame.
  const foot = { x: base.x + L.x * k * mir, y: base.y + t.h / 2 + L.y * k };
  const sx = L.scale * k * mir * Math.max(0.12, amt), sy = L.scale * k * puff;
  R.place = { mesh: m, foot, sx, sy, jit };
  m.anchor.set(L.anchor[0], L.anchor[1]);
  m.scale.x = sx;
  m.scale.y = sy;
  m.position.x = foot.x + jit;
  m.position.y = foot.y;
  m.alpha = amt <= 0.02 ? 0 : base.alpha * Math.min(1, amt * 2);
  R.faceOn = useFace && amt > 0.5 ? -mir : 0;   // card nudge direction: away from the head
  R.applied = { mesh: m, base, sx: m.scale.x, sy: m.scale.y, x: m.position.x, y: m.position.y, ax: m.anchor.x, ay: m.anchor.y, alpha: m.alpha, tex: m.texture };
}

// Our two filters ride at the end of the mesh's own list (other systems' filters stay as they are).
function gradeGate(m, useFace, now) {
  if (!R.grade) {
    R.grade = new PIXI.ColorMatrixFilter();
    try {
      // Foundry declares its filters as global classes (lexical globals, not globalThis properties).
      // eslint-disable-next-line no-undef
      const Glow = typeof GlowOverlayFilter !== "undefined" ? GlowOverlayFilter : null;
      R.glow = Glow?.create?.({ glowColor: [...STAGE.crashGlow, 1], distance: 14, quality: 0.1, knockout: false }) ?? null;
      if (R.glow) R.glow.padding = 24;
    } catch { R.glow = null; }
  }
  const danger = LOOK.danger && useFace;
  const g = TUNE.grade ? (useFace ? STAGE.gradeFace : STAGE.gradeBack) : { sat: 1, hue: 0, bright: 1 };
  const key = (useFace ? "f" : "b") + (danger ? "!" : "") + (TUNE.grade ? "g" : "");
  if (R.gradeKey !== key) {
    R.grade.matrix = cssGrade({ ...g, bright: g.bright * (danger ? STAGE.crashBright : 1) });
    R.gradeKey = key;
  }
  const list = (m.filters ?? []).filter((x) => x !== R.grade && x !== R.glow);
  if (TUNE.grade || danger) list.push(R.grade);   // no full-screen-size filter pass for an identity grade
  if (danger && R.glow) {
    R.glow.uniforms.alpha = 0.7 + 0.3 * Math.sin(now / STAGE.crashGlowPeriodMs);
    list.push(R.glow);
  }
  const cur = m.filters ?? [];
  if (cur.length !== list.length || cur.some((x, i) => x !== list[i])) m.filters = list;
  R.gradeMesh = m;
}

function ungradeGate() {
  const m = R.gradeMesh;
  if (m && !m.destroyed && m.filters) {
    const rest = m.filters.filter((x) => x !== R.grade && x !== R.glow);
    m.filters = rest.length ? rest : null;
  }
  R.gradeMesh = null; R.gradeKey = null;
}

// ── Motes (screen overlay, like the mockup's) ───────────────────────────────
const MOTE_CSS = ".fu-dg-mote{position:absolute;width:9px;height:9px;margin:-5px;border-radius:50%;background:#8ff5e6;box-shadow:0 0 12px 4px rgba(90,240,220,.65);pointer-events:none}";

function paintMotes(now) {
  const on = LOOK.on && LOOK.danger && !reduced();
  if (!on) { if (R.motesEl) R.motesEl.hidden = true; return; }
  if (!R.motesEl) {
    if (!document.getElementById("fu-dg-mote-css")) {
      const st = document.createElement("style"); st.id = "fu-dg-mote-css"; st.textContent = MOTE_CSS; document.head.append(st);
    }
    const el = document.createElement("div");
    el.id = "fu-dg-motes";
    el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:59";
    for (let n = 0; n < STAGE.motes; n++) { const i = document.createElement("i"); i.className = "fu-dg-mote"; el.append(i); }
    document.body.append(el);
    R.motesEl = el;
  }
  R.motesEl.hidden = false;
  const dir = LOOK.front === "left" ? -1 : 1;
  const wt = canvas.stage.worldTransform, sc = canvas.stage.scale.x;
  const cam = depthLive() ? R.cam : null;
  const dots = R.motesEl.children;
  for (let n = 0; n < dots.length; n++) {
    const u = ((now / STAGE.motePeriodMs + n / STAGE.motes) % 1);
    const p = moteAt(n, u, dir);
    const foot = toCanvas(p);
    let at = foot, s = sc;
    if (cam) { const b = liveBattler(foot, cam.P, cam.rig); at = { x: b.x, y: b.y }; s = sc * battlerDrawScale(b.scale, cam.rig); }
    const sp = wt.apply(at);
    const e = dots[n];
    e.style.left = `${sp.x}px`;
    e.style.top = `${sp.y - p.lift * s}px`;
    e.style.opacity = String(p.alpha);
  }
}

// ── Action card nudge ──────────────────────────────────────────────────────
// The action card is centred on screen (action-card.js); its `left` belongs to the reaction hand, so the nudge
// rides on the separate CSS `translate` and stands down while the hand has stepped the card aside.
const CARD_ROOT = "fud-battlefield-card-root";
function nudgeCard(dt) {
  const el = document.getElementById(CARD_ROOT);
  if (!el) { R.nudge = 0; return; }
  const want = LOOK.on && R.faceOn && !el.style.left ? R.faceOn * STAGE.cardNudgePx * (window.innerWidth / 1920) : 0;
  const cur = R.nudge ?? 0;
  const next = reduced() ? want : cur + (want - cur) * Math.min(1, dt / STAGE.cardNudgeEaseMs * 2.5);
  R.nudge = Math.abs(next - want) < 0.5 ? want : next;
  const css = Math.abs(R.nudge) < 0.5 ? "" : `${Math.round(R.nudge)}px 0`;
  if (el.style.translate !== css) el.style.translate = css;
}

// ── Ticker ──────────────────────────────────────────────────────────────────
let lastTick = 0;
function onTick() {
  const now = performance.now();
  const dt = Math.max(0, Math.min(60, now - (lastTick || now)));
  lastTick = now;
  try { dressGate(now, dt); paintMotes(now); nudgeCard(dt); } catch (e) { console.warn("[DragonsGate:stage] frame failed", e); }
}

export function startStage() {
  if (LOOK.on) return;
  LOOK.on = true;
  R.rot = LOOK.front === "left" ? 218 : 38;   // start on the current facing, no turn
  R.applied = null;
  canvas.app.ticker.add(onTick, null, PIXI.UPDATE_PRIORITY.NORMAL);
}

export function stopStage() {
  if (!LOOK.on) return;
  LOOK.on = false;
  try { canvas.app?.ticker?.remove(onTick); } catch { /* torn down */ }
  // Hand the mesh back the way Foundry had it.
  const A = R.applied, m = A?.mesh;
  if (m && !m.destroyed) {
    try {
      m.texture = A.base.tex; m.scale.x = A.base.sx; m.scale.y = A.base.sy; m.position.x = A.base.x; m.position.y = A.base.y;
      m.anchor.set(A.base.ax, A.base.ay); m.alpha = A.base.alpha;
    } catch { /* gone */ }
  }
  R.applied = null; R.place = null; R.faceOn = 0;
  const card = document.getElementById(CARD_ROOT);
  if (card) card.style.translate = "";
  R.nudge = 0;
  for (const h of Object.values(R.vid ?? {})) try { h.v.pause(); } catch { /* gone */ }
  ungradeGate();
  R.motesEl?.remove(); R.motesEl = null;
}

// Tuning handle (sandbox panel, console): the live numbers and what the view tells us.
if (globalThis.Hooks && globalThis.game) globalThis.__ONI_DG_STAGE__ = { TUNE, LOOK };

// The camera module needs Foundry, so it is imported only in Foundry (the pure helpers above test in bare Node).
// At load, not on "ready": the battle camera can start with the first canvas, before "ready".
if (globalThis.Hooks && globalThis.game) {
  import("../../battle-director/battle-stage-3d-camera.js")
    .then((m) => m.addStage3dExtra(stageExtra))
    .catch((e) => console.warn("[DragonsGate:stage] 3D stage extra not registered", e));
}
