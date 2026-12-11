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
//     the bridge's depth, where Front meets Behind. (The mockup's masonry wall
//     plane was cut on review: the Gate sprite carries that look.)
//   - Face / back looks: the Gate token shows its face from the Front and its
//     back plating from Behind; when it turns, one look squeezes out through
//     the wall line and the other squeezes in. A shiver the round before it
//     turns.
//   - Real art (user's parts, 12-10): looping idle videos per look, each with its own spot and size
//     (TUNE.looks, from the placement page r4), no colour grade by default.
//   - Crossing arrows: faint chevrons on the floor past the wall's near end, pointing to the other
//     side, only for a player whose own hero can cross right now (LOOK.cross, set by the view).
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
  holdTurnMs: 6000,   // after a Turn animation: how long the shown facing waits for the rules to catch up
  tellPx: 1.6, tellPeriodMs: 34, puff: 0, puffPeriodMs: 700,   // puff off: the idle video breathes
  // Colour grading (the mockup's CSS filters on each look) and the Gate Crash glow
  gradeFace: { sat: 0.68, hue: -8, bright: 0.97 },
  gradeBack: { sat: 0.55, hue: -12, bright: 0.9 },
  crashBright: 1.18, crashGlow: [1, 0.353, 0.118], crashGlowPeriodMs: 160,
  // Motes
  motes: 14, motePeriodMs: 2300,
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
  // Where each look stands and how big, per facing (placement page r7, user 12-10, tuned on the real side cameras):
  // spots[front][look] replaces the look's x / y / scale above. Face left was the old tuning, nudged; face right is new.
  spots: {
    right: { face: { x: -216.8, y: 252.9, scale: 1.9009 }, back: { x: -91.7, y: 236.8, scale: 1.8914 } },
    left: { face: { x: 142.1, y: 257.4, scale: 1.9059 }, back: { x: 205.5, y: 231.9, scale: 1.9057 } },
  },
  grade: false,                 // the placeholder's colour grade (gradeFace / gradeBack); off for the real art
  arrows: {
    left: { x: 409, y: 709, len: 272, dir: 1 },
    right: { x: 137, y: 719, len: 350, dir: -1 },
    // Per facing on top of the side's arrow (placement page r7): face right, right side = shorter.
    byFront: { right: { right: { len: 310.4 } } },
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
/**
 * The Gate's hurt flinch (user 2026-12-11: the generic flinch drew a flat copy of the token art, unmirrored, so the
 * Gate turned around in its damaged frame). It flinches in its own mesh instead: a shake, a squash and a red flash,
 * so facing, look, spot and the 3D projection stay the stage's. t = ms since the hit; returns null when over.
 */
export const HURT = Object.freeze({ normal: { ms: 260, px: 9, sq: 0.035, red: 0.45 }, strong: { ms: 420, px: 15, sq: 0.06, red: 0.6 } });
export function hurtAt(t, strong = false) {
  const s = strong ? HURT.strong : HURT.normal;
  if (!(t >= 0) || t >= s.ms) return null;
  const u = t / s.ms, fade = 1 - u;
  return {
    dx: Math.sin(u * Math.PI * 6) * s.px * fade,          // three shakes, dying out (reference px)
    kx: 1 - s.sq * fade, ky: 1 + s.sq * 0.6 * fade,       // a quick squash
    red: s.red * (u < 0.25 ? u / 0.25 : fade / 0.75),     // flash up fast, fade with the shake
  };
}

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

// ── What a Gate move's animation asks for (move-engine family dragons-gate, written every frame while it plays) ──
// Offsets on top of the look's rest placement. dx / dy: canvas px on the floor (projected with the look); air: canvas px
// straight up on screen; rot: degrees on screen; kx / ky: scale; alpha: fade. tex: { url, anchor: [x, y], flip } a picture in
// place of the idle (the charge pose, the Turn in-betweens: same art density as the look). heat: { v 0..1, rgb [r, g, b] 0..1 }
// the cracks heating up. forceFront: "left" | "right" holds the facing (a Turn swings before the rules flip it).
export const ANIM = { on: false, dx: 0, dy: 0, air: 0, rot: 0, kx: 1, ky: 1, alpha: 1, tex: null, heat: null, forceFront: null };
export function resetAnim() { Object.assign(ANIM, { on: false, dx: 0, dy: 0, air: 0, rot: 0, kx: 1, ky: 1, alpha: 1, tex: null, heat: null, forceFront: null }); }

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
      R.vis = sideOnScreen();
      bgMat.uniforms.lineOn.value = LOOK.gate?.() ? 1 : 0;
      // Danger pulse on the Front floor.
      R.dz += ((LOOK.danger ? 1 : 0) - R.dz) * Math.min(1, dt / STAGE.dangerEaseMs);
      bgMat.uniforms.danger.value = R.dz * (0.55 + 0.45 * Math.sin(now / STAGE.dangerPeriodMs));
      bgMat.uniforms.dangerSide.value = faceL ? -1 : 1;
      // Crossing arrows: this client's side, only while its hero can cross (or forced while tuning).
      const want = TUNE.arrows.force ?? LOOK.cross;
      if (want) R.arSide = want;
      R.ar += ((want && LOOK.gate?.() ? 1 : 0) - R.ar) * Math.min(1, dt / TUNE.arrows.easeMs);
      const arS = R.arSide ?? "left", a0 = TUNE.arrows[arS];
      const a = a0 ? { ...a0, ...(TUNE.arrows.byFront?.[LOOK.front]?.[arS] ?? {}) } : a0;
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
      m.position.set(p.x + pl.jit * p.m, p.y - (pl.air ?? 0) * p.m);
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
  R.tex = {}; R.vid = {}; R.opaque = {};
  for (const key of ["face", "back"]) {
    const L = TUNE.looks[key];
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { R.tex[key] = PIXI.Texture.from(img); R.opaque[key] = opaqueSpan(img); };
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

/** The art's solid columns as fractions of its width (the slab's edge, not the file's transparent margin). */
function opaqueSpan(img) {
  try {
    const w = Math.max(1, Math.round(img.naturalWidth / 4)), h = Math.max(1, Math.round(img.naturalHeight / 4));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, x1 = -1;
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let y = 0; y < h; y++) if (d[(y * w + x) * 4 + 3] > 40) n++;
      if (n > h * 0.04) { if (x < x0) x0 = x; x1 = x; }
    }
    return x1 >= x0 ? { x0: x0 / w, x1: (x1 + 1) / w, px: img.naturalWidth } : null;
  } catch { return null; }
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

// A move's picture (charge pose, Turn frames): loaded on first ask, shown once it has decoded (the look stays until then).
const ANIM_TEX = new Map();
function animTexture(url) {
  if (!url) return null;
  let e = ANIM_TEX.get(url);
  if (!e) {
    e = { tex: null };
    ANIM_TEX.set(url, e);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { e.tex = PIXI.Texture.from(img); };
    img.src = /^https?:|^data:/.test(url) ? url : foundry.utils.getRoute(url);
  }
  return e.tex;
}
export const preloadAnimTexture = (url) => { animTexture(url); };

/** A look's spot (x, y, scale) while the face points `front`: the per-facing tuning, else the look's own. */
export function spotOf(key, front) {
  const L = TUNE.looks[key] ?? TUNE.looks.face, s = TUNE.spots?.[front]?.[key];
  return s ? { ...L, ...s } : L;
}

/**
 * Where a look stands (for a move's effects): its rest foot on the canvas, where the 3D camera draws that foot this frame
 * (x, y, m: its size factor), the art's mirror (-1 while the face points left) and its scale (canvas px per art px at rest).
 */
export function lookGeom(key) {
  const t = LOOK.gate?.(), m = t?.mesh;
  if (!t || !m) return null;
  const L = spotOf(key, LOOK.front), k = (LOOK.stage?.()?.w ?? 1682) / 1682;
  const base = R.applied?.mesh === m ? R.applied.base : { x: t.center.x, y: t.center.y };
  const mir = LOOK.front === "left" ? -1 : 1;
  const foot = { x: base.x + L.x * k * mir, y: base.y + t.h / 2 + L.y * k };
  let p = null;
  try { p = globalThis.__ONI_BATTLE_STAGE_3D__?.projectFoot?.(foot) ?? null; } catch { p = null; }
  // view: the side this client sees now ("front" = the face side)
  return { foot, drawn: p ? { x: p.x, y: p.y, m: p.m } : { x: foot.x, y: foot.y, m: 1 }, mir, scale: L.scale * k, view: R.vis === LOOK.front ? "front" : "behind" };
}

/**
 * Where a look is drawn on the canvas this frame (the solid art, left and right edge), or null before its art loads.
 * The side views put the slab's far edge at the screen edge with this (dragons-gate-view).
 */
export function lookBox(key) {
  const g = lookGeom(key);
  loadLooks();
  const L = spotOf(key, LOOK.front), sp = R.opaque?.[key];
  if (!g || !sp) return null;
  const w = sp.px * g.scale * g.drawn.m, ax = L.anchor[0], x = g.drawn.x;
  // mirrored art (face left): the drawn image is flipped around its anchor
  const a = g.mir > 0 ? x + (sp.x0 - ax) * w : x - (sp.x1 - ax) * w;
  const b = g.mir > 0 ? x + (sp.x1 - ax) * w : x - (sp.x0 - ax) * w;
  return { left: Math.min(a, b), right: Math.max(a, b) };
}

/**
 * The side on screen: the wall line left of the centre of what this client can SEE means we look at the right side.
 * The centre leaves out the chrome on top of the canvas (an open sidebar), else a player with the chat open
 * looking left got the face drawn (user 12-10).
 */
function sideOnScreen() {
  const st = canvas.stage, sw = canvas.app.renderer.screen.width;
  // The insets are a layout read: refreshed twice a second, not every frame.
  const now = performance.now();
  if (!R.insAt || now - R.insAt > 500) {
    R.insAt = now;
    try { R.ins = globalThis.FUCompanion?.api?.camera?.reservedInsets?.() ?? null; } catch { R.ins = null; }
  }
  const ins = R.ins ?? { left: 0, right: 0 };
  const midScreen = ((ins.left ?? 0) + sw - (ins.right ?? 0)) / 2;
  const wallScreen = (toCanvas(STAGE.wall).x - st.pivot.x) * st.scale.x + sw / 2;
  return wallScreen < midScreen ? "right" : "left";
}

const depthLive = () => performance.now() - R.camAt < 120;

/**
 * Every frame before the draw: pick the look, squeeze it through a turn, shiver before one.
 * Writes are absolute from Foundry's own values (re-read whenever Foundry changed them), so they never stack.
 */
function dressGate(now, dt) {
  const t = LOOK.on ? LOOK.gate?.() : null;
  const m = t?.mesh;
  if (!m || m.destroyed) { R.applied = null; return; }
  const tex = loadLooks();
  const depth = depthLive();
  if (!depth) {
    // Flat view: the side on screen from where the wall sits.
    R.vis = sideOnScreen();
  }
  const AN = ANIM.on ? ANIM : null;
  // A Turn animation draws the swing itself (its in-between frames) and tells the stage the facing to show: take it at
  // once, and keep it after the animation until the rules flip LOOK.front to it (or a few seconds pass), so the stage
  // never adds its own squeeze-flip on top (user 12-10: "you just use the default flip"). Without an animation (a GM
  // tool, an old save) the facing still eases over as before.
  if (AN?.forceFront) R.hold = { front: AN.forceFront, until: now + STAGE.holdTurnMs };
  if (R.hold && (LOOK.front === R.hold.front || now > R.hold.until) && !AN?.forceFront) R.hold = null;
  const shownFacing = AN?.forceFront ?? R.hold?.front ?? LOOK.front;
  const faceL = shownFacing === "left", target = 38 + 180 * (faceL ? 1 : 0);
  if (AN?.forceFront || R.hold) R.rot = target;
  else R.rot += (target - R.rot) * Math.min(1, dt / STAGE.rotEaseMs);
  const f = looksAt(R.rot, R.vis);
  const useFace = f.face > 0.02 || !(f.back > 0.02);
  const amt = useFace ? f.face : f.back;
  const key = useFace ? "face" : "back";
  // The spot of the facing this look belongs to on this screen (mid-turn the outgoing look keeps its own spot):
  // the face shows where the face points, the back plating on the other side.
  const shownFront = useFace ? R.vis : (R.vis === "left" ? "right" : "left");
  const L = spotOf(key, shownFront === "left" || shownFront === "right" ? shownFront : (faceL ? "left" : "right"));
  let want = lookTexture(key) ?? tex[key];
  let anchor = L.anchor, tflip = 1;
  const at = AN?.tex ? animTexture(AN.tex.url) : null;
  if (at) { want = at; anchor = AN.tex.anchor ?? anchor; tflip = AN.tex.flip ?? 1; }

  const A = R.applied;
  const fresh = !A || A.mesh !== m;
  const base = fresh ? { sx: m.scale.x, sy: m.scale.y, x: m.position.x, y: m.position.y, ax: m.anchor.x, ay: m.anchor.y, alpha: m.alpha, tex: m.texture, rot: m.rotation } : A.base;
  if (!fresh) {
    if (m.scale.x !== A.sx) base.sx = m.scale.x;
    if (m.scale.y !== A.sy) base.sy = m.scale.y;
    if (m.position.x !== A.x) base.x = m.position.x;
    if (m.position.y !== A.y) base.y = m.position.y;
    if (m.anchor.x !== A.ax || m.anchor.y !== A.ay) { base.ax = m.anchor.x; base.ay = m.anchor.y; }
    if (m.alpha !== A.alpha) base.alpha = m.alpha;
    if (m.texture !== A.tex) base.tex = m.texture;
    if (m.rotation !== A.rot) base.rot = m.rotation;
  }
  const rm = reduced();
  // The art is drawn for the face on the right: mirrored while the face points left (flips edge-on, mid-turn).
  const mir = R.rot > 128 ? -1 : 1;
  const k = (LOOK.stage?.()?.w ?? 1682) / 1682;
  const puff = rm ? 1 : 1 + STAGE.puff * Math.sin(now / STAGE.puffPeriodMs);
  const jit = !rm && LOOK.tell ? Math.sin(now / STAGE.tellPeriodMs) * STAGE.tellPx : 0;
  if (want && m.texture !== want) m.texture = want;
  const H = R.hurt ? hurtAt(now - R.hurt.t0, R.hurt.strong) : null;
  if (!H) R.hurt = null;
  gradeGate(m, useFace, now, AN?.heat, H?.red ?? 0);
  // Foundry puts the mesh at the token's centre (base). The look stands on its floor point (token feet + offset):
  // flat, drawn right there at rest scale; under the 3D camera, afterBattlers re-projects it this frame.
  const foot = { x: base.x + L.x * k * mir + (AN?.dx ?? 0) + (H?.dx ?? 0) * k, y: base.y + t.h / 2 + L.y * k + (AN?.dy ?? 0) };
  const sx = L.scale * k * mir * tflip * Math.max(0.12, amt) * (AN?.kx ?? 1), sy = L.scale * k * puff * (AN?.ky ?? 1);
  const air = AN?.air ?? 0;
  R.place = { mesh: m, foot, sx, sy, jit, air };
  m.anchor.set(anchor[0], anchor[1]);
  m.rotation = AN ? (AN.rot * Math.PI) / 180 : base.rot;
  m.scale.x = sx * (H?.kx ?? 1);
  m.scale.y = sy * (H?.ky ?? 1);
  m.position.x = foot.x + jit;
  m.position.y = foot.y - air;
  m.alpha = amt <= 0.02 ? 0 : base.alpha * Math.min(1, amt * 2) * (AN?.alpha ?? 1);
  R.applied = { mesh: m, base, sx: m.scale.x, sy: m.scale.y, x: m.position.x, y: m.position.y, ax: m.anchor.x, ay: m.anchor.y, alpha: m.alpha, tex: m.texture, rot: m.rotation };
}

// Our two filters ride at the end of the mesh's own list (other systems' filters stay as they are).
function gradeGate(m, useFace, now, heat = null, red = 0) {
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
  const list = (m.filters ?? []).filter((x) => x !== R.grade && x !== R.glow && x !== R.heatF && x !== R.heatGlow && x !== R.hurtF);
  // a move's heat (the mockup's CSS drop-shadow(18 v px, rgb) + brightness(1 + .22 v) + saturate(1 + .3 v)): the brightness and
  // the mockup's CSS "drop-shadow(0 0 18px rgba(rgb, .9v)) brightness(1+.22v) saturate(1+.3v)":
  // a soft coloured halo behind the sprite (our own filter; Foundry's glow overlay is a hard pulsing band),
  // then brightness and saturation as a colour matrix
  const hv = heat?.v ?? 0;
  if (hv > 0.01) {
    R.heatGlow ??= makeHalo();
    if (R.heatGlow) {
      const c = heat.rgb ?? [1, 0.34, 0.16];
      R.heatGlow.uniforms.uColor = [c[0], c[1], c[2]];
      R.heatGlow.uniforms.uAlpha = 0.9 * hv;
      R.heatGlow.uniforms.uRadius = 18;
      list.push(R.heatGlow);
    }
    R.heatF ??= new PIXI.ColorMatrixFilter();
    R.heatF.matrix = cssGrade({ sat: 1 + 0.3 * hv, bright: 1 + 0.22 * hv });
    list.push(R.heatF);
  }
  if (TUNE.grade || danger) list.push(R.grade);
  if (red > 0.01) {
    // the battler flinch's red silhouette blend (battler-pose.js startFullFlinch), alpha untouched
    R.hurtF ??= new PIXI.ColorMatrixFilter();
    const kk = 1 - red;
    R.hurtF.matrix = [kk, 0, 0, 0, red, 0, kk, 0, 0, red * 0.17, 0, 0, kk, 0, red * 0.17, 0, 0, 0, 1, 0];
    list.push(R.hurtF);
  }   // no full-screen-size filter pass for an identity grade
  if (danger && R.glow) {
    R.glow.uniforms.alpha = 0.7 + 0.3 * Math.sin(now / STAGE.crashGlowPeriodMs);
    list.push(R.glow);
  }
  const cur = m.filters ?? [];
  if (cur.length !== list.length || cur.some((x, i) => x !== list[i])) m.filters = list;
  R.gradeMesh = m;
}

// a CSS-style drop-shadow halo: the sprite's alpha blurred over a disc, tinted, drawn behind the sprite
const HALO_FRAG = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;   // highp: PIXI's vertex shader declares it highp, a mismatch fails the link and the Gate vanishes
uniform vec3 uColor;
uniform float uAlpha;
uniform float uRadius;
void main(void) {
  vec4 src = texture2D(uSampler, vTextureCoord);
  float sum = 0.0, wsum = 0.0;
  for (int r = 1; r <= 4; r++) {
    float rr = float(r) / 4.0;
    float w = exp(-rr * rr * 2.0);
    for (int i = 0; i < 16; i++) {
      float an = (float(i) + float(r) * 0.5) * 0.3926991;
      vec2 o = vec2(cos(an), sin(an)) * rr * uRadius * inputSize.zw;
      sum += texture2D(uSampler, vTextureCoord + o).a * w;
      wsum += w;
    }
  }
  float halo = clamp(sum / wsum * 1.6, 0.0, 1.0) * uAlpha;
  gl_FragColor = src + vec4(uColor * halo, halo) * (1.0 - src.a);
}`;
function makeHalo() {
  try {
    const f = new PIXI.Filter(undefined, HALO_FRAG, { uColor: [1, 0.34, 0.16], uAlpha: 0, uRadius: 18 });
    f.padding = 30;
    return f;
  } catch { return null; }
}

function ungradeGate() {
  const m = R.gradeMesh;
  if (m && !m.destroyed && m.filters) {
    const rest = m.filters.filter((x) => x !== R.grade && x !== R.glow && x !== R.heatF && x !== R.heatGlow);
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

// ── Ticker ──────────────────────────────────────────────────────────────────
let lastTick = 0;
function onTick() {
  const now = performance.now();
  const dt = Math.max(0, Math.min(60, now - (lastTick || now)));
  lastTick = now;
  try { dressGate(now, dt); paintMotes(now); } catch (e) { console.warn("[DragonsGate:stage] frame failed", e); }
}

/** The hurt reaction asks first: is this token the Gate the stage draws? Then it flinches here and says so (true). */
export function hurtGate(token, intensity = "normal") {
  if (!LOOK.on) return false;
  const g = LOOK.gate?.();
  const uuid = token?.document?.uuid ?? token?.uuid ?? null;
  if (!g || !token || (g !== token && (!uuid || g.document?.uuid !== uuid))) return false;
  R.hurt = { t0: performance.now(), strong: intensity === "strong" };
  return true;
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
      m.anchor.set(A.base.ax, A.base.ay); m.alpha = A.base.alpha; m.rotation = A.base.rot ?? 0;
    } catch { /* gone */ }
  }
  R.applied = null; R.place = null;
  for (const h of Object.values(R.vid ?? {})) try { h.v.pause(); } catch { /* gone */ }
  ungradeGate();
  R.motesEl?.remove(); R.motesEl = null;
}

// Tuning handle (sandbox panel, console): the live numbers and what the view tells us.
if (globalThis.Hooks && globalThis.game) globalThis.__ONI_DG_STAGE__ = { TUNE, LOOK, ANIM, resetAnim, lookGeom, lookBox, preloadAnimTexture, hurt: hurtGate };

// The camera module needs Foundry, so it is imported only in Foundry (the pure helpers above test in bare Node).
// At load, not on "ready": the battle camera can start with the first canvas, before "ready".
if (globalThis.Hooks && globalThis.game) {
  import("../../battle-director/battle-stage-3d-camera.js")
    .then((m) => m.addStage3dExtra(stageExtra))
    .catch((e) => console.warn("[DragonsGate:stage] 3D stage extra not registered", e));
}
