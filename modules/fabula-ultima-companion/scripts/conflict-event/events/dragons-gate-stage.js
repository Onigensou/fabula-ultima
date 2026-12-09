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
//   - The wall plane: a masonry plane through the Gate along the hall's depth,
//     with the breach (the passage under the Gate) cut out and rimmed, teal
//     when you look at the Front, orange-red from Behind; it leans as the
//     camera slides off it.
//   - Face / back looks: the Gate token shows its face from the Front and its
//     back plating from Behind; when it turns, one look squeezes out through
//     the wall line and the other squeezes in. A shiver the round before it
//     turns.
//   - Motes: in the Gate Crash round, 14 teal sparks drift from the Front
//     floor into the breach (the way out).
//
// Every number below is the mockup's (r23 boot3 / frameC). Coordinates are
// stage-local on the 1682x788 reference, like the mockup's.
// ============================================================================

import { floorPoint3, projectLive, liveBattler, battlerDrawScale } from "../../battle-director/battle-stage-3d-rules.js";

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
  // Wall plane
  plane: { far: 165, near: 900, height: 13, lean: 1.5, leanShift: 2.6, row: 452 },
  rimFront: [0.35, 0.95, 0.88], rimBack: [1, 0.36, 0.2], pulseEaseMs: 250,
  // Face / back looks
  rotEaseMs: 180, spriteH: 405,
  anchorFlat: [0.409, 0.981], anchorDepth: [0.245, 0.981],
  tellPx: 1.6, tellPeriodMs: 34, puff: 0.006, puffPeriodMs: 700,
  // Colour grading (the mockup's CSS filters on each look) and the Gate Crash glow
  gradeFace: { sat: 0.68, hue: -8, bright: 0.97 },
  gradeBack: { sat: 0.55, hue: -12, bright: 0.9 },
  crashBright: 1.18, crashGlow: [1, 0.353, 0.118], crashGlowPeriodMs: 160,
  // Motes
  motes: 14, motePeriodMs: 2300,
});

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

// The parts of each look that stand on the near side of the wall plane (mockup clip-path, depth on).
const CLIP_FACE = [[24.5, 12], [91, 31.5], [91, 62], [100, 70], [100, 100], [24.5, 100], [24.5, 97], [12, 94], [12, 68], [24.5, 66]];
const CLIP_BACK = [[24.5, 12], [91, 31.5], [91, 100], [24.5, 100]];

/** How far the wall plane leans, from where the wall sits across the screen (0 = left edge, 1 = right). */
export function leanOf(wx) {
  return Math.max(-1, Math.min(1.5, (0.5 - wx) * (wx < 0.5 ? 3.9 : 2.4))) * STAGE.plane.lean;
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
  tex: null,                // PIXI textures {face, back, face3, back3}
  applied: null,            // what we last wrote to the Gate mesh
  motesEl: null,
};

// ── The backdrop extra (floor glow, danger, wall plane) ─────────────────────
const FRAG_UNIFORMS = "uniform float grid,fallSh,gk,wallX,zN,zF,danger,dangerSide; uniform vec3 cL,cR;\nvoid main(){";
const FRAG_GLOW = "{float low=1.0-smoothstep(0.02,0.5,vW.y);float dx=vW.x-wallX;float e=smoothstep(0.6,2.2,abs(dx))*(1.0-smoothstep(9.0,17.0,abs(dx)));float zz=smoothstep(zF-1.0,zF+2.0,vW.z)*(1.0-smoothstep(zN-3.0,zN+1.0,vW.z));vec3 gl=dx<0.0?cL:cR;c=mix(c,c*0.75+gl*0.45,0.6*gk*e*zz*low);float gx=step(0.72,fract(dx*0.55))+step(0.78,fract(vW.z*0.16));c*=1.0-0.75*grid*min(1.0,gx+0.25)*smoothstep(1.5,3.0,dx*dangerSide)*(1.0-smoothstep(17.0,19.0,dx*dangerSide))*zz*low;c*=1.0-0.8*fallSh*(1.0-smoothstep(0.4,2.6,abs(dx)))*low;float ds=smoothstep(0.3,1.2,dx*dangerSide)*(1.0-smoothstep(16.0,26.0,dx*dangerSide));float band=0.6+0.4*step(0.5,fract((dx+vW.z)*0.22));c=mix(c,vec3(1.0,0.16,0.08),0.62*danger*ds*zz*low*band);}\n  gl_FragColor = vec4(c, 1.0);";
const PLANE_VERT = "varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}";
const PLANE_FRAG = "precision highp float;varying vec2 vU;uniform sampler2D map;uniform vec3 glow;uniform float pulse,back,len,hgt,bc,t,fc,press;void main(){float m=(vU.x-bc)*len,y=vU.y*hgt;float jag=0.22*sin(y*5.1)+0.14*sin(y*11.7+1.3);float rx=3.7+jag,ry=3.5+0.25*sin(m*4.0);float d=length(vec2(m/rx,max(0.0,y)/ry));if(d<1.0)discard;vec3 c=texture2D(map,vec2(vU.x*0.62,0.04+y/hgt*0.95)).rgb*mix(0.86,0.66,back);c=mix(vec3(dot(c,vec3(0.3,0.59,0.11))),c,0.58);c*=0.62+0.38*smoothstep(0.0,2.2,y);float fd=length(vec2((vU.x-fc)*len/5.2,(y-2.6)/4.6));c*=1.0-0.62*press*(1.0-smoothstep(0.55,1.25,fd));float crk=abs(sin((vU.x-fc)*len*1.9+sin(y*2.3)*1.4));c+=vec3(0.9,0.28,0.1)*(1.0-back)*press*(1.0-smoothstep(0.0,0.07,crk))*(1.0-smoothstep(0.7,1.55,fd))*smoothstep(0.75,1.0,fd)*0.55;float rim=1.0-smoothstep(1.0,1.22,d);c=mix(c,glow,rim*(0.55+0.45*pulse*(0.5+0.5*sin(t*5.0))));float spill=1.0-smoothstep(1.0,3.0,d);c+=glow*spill*(0.10+0.20*pulse);gl_FragColor=vec4(c,1.0);}";

function sceneIsGate(scene) {
  return scene?.flags?.[NS]?.oniFabula?.general?.conflictEvent === EVENT_ID;
}

function stageExtra({ THREE, scene, P }) {
  if (!sceneIsGate(scene)) return null;
  const Z = (row) => floorPoint3(toCanvas({ x: 0, y: row }), P).Z;
  const wall = floorPoint3(toCanvas(STAGE.wall), P);
  const uniforms = {
    grid: { value: 0 }, fallSh: { value: 0 }, gk: { value: 1 }, danger: { value: 0 }, dangerSide: { value: 1 },
    wallX: { value: wall.X }, zN: { value: Z(STAGE.glowRows.near) }, zF: { value: Z(STAGE.glowRows.far) },
    cL: { value: new THREE.Vector3() }, cR: { value: new THREE.Vector3() },
  };
  let plane = null, ptex = null;
  return {
    uniforms,
    patchFrag: (src) => src.replace("void main(){", FRAG_UNIFORMS).replace("gl_FragColor = vec4(c, 1.0);", FRAG_GLOW),
    attach({ scene3, renderer }) {
      const img = new Image();
      ptex = new THREE.Texture(img);
      ptex.wrapS = ptex.wrapT = THREE.MirroredRepeatWrapping;
      ptex.minFilter = THREE.LinearMipmapLinearFilter;
      ptex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      img.onload = () => { ptex.needsUpdate = true; };
      img.src = foundry.utils.getRoute(ART + "Gate_Masonry.webp");
      const geo = new THREE.PlaneGeometry(1, 1, 40, 8);
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, transparent: true,
        uniforms: { map: { value: ptex }, glow: { value: new THREE.Vector3() }, pulse: { value: 0 }, back: { value: 0 }, len: { value: 30 }, hgt: { value: 13 }, bc: { value: 0.73 }, fc: { value: 0.5 }, press: { value: 1 }, t: { value: 0 } },
        vertexShader: PLANE_VERT, fragmentShader: PLANE_FRAG,
      });
      plane = new THREE.Mesh(geo, mat);
      plane.frustumCulled = false;
      plane.renderOrder = 2;
      scene3.add(plane);
    },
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
      // The wall plane.
      const wc = toCanvas(STAGE.wall);
      const wx = (wc.x - win.x) / win.w;
      const lean = leanOf(wx);
      R.vis = wx < 0.5 ? "right" : "left";
      const seeFront = R.vis === LOOK.front;
      if (plane) {
        plane.visible = !!LOOK.gate?.();
        const zf = Z(STAGE.plane.far), zn = Z(STAGE.plane.near), zm = wall.Z, X0 = wall.X, H = STAGE.plane.height;
        const pos = plane.geometry.attributes.position, uv = plane.geometry.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const u = uv.getX(i), v = uv.getY(i), z = zf + (zn - zf) * u, k = (z - zm) / (zn - zm);
          pos.setXYZ(i, X0 - lean * STAGE.plane.leanShift * k, v * H, z);
        }
        pos.needsUpdate = true;
        const pu = plane.material.uniforms;
        pu.bc.value = (floorPoint3(toCanvas(STAGE.breach), P).Z - zf) / (zn - zf);
        pu.len.value = zn - zf;
        pu.fc.value = (Z(440) - zf) / (zn - zf);
        pu.hgt.value = H;
        pu.t.value = now / 1000;
        pu.back.value = seeFront ? 0 : 1;
        pu.glow.value.set(...(seeFront ? STAGE.rimFront : STAGE.rimBack));
        pu.pulse.value += ((LOOK.danger && seeFront ? 1 : 0) - pu.pulse.value) * Math.min(1, dt / STAGE.pulseEaseMs);
      }
      // Danger pulse on the Front floor.
      R.dz += ((LOOK.danger ? 1 : 0) - R.dz) * Math.min(1, dt / STAGE.dangerEaseMs);
      bgMat.uniforms.danger.value = R.dz * (0.55 + 0.45 * Math.sin(now / STAGE.dangerPeriodMs));
      bgMat.uniforms.dangerSide.value = faceL ? -1 : 1;
    },
    afterBattlers({ now, rig, P: PP, win }) {
      R.cam = { rig, P: PP, win }; R.camAt = now;
      placeGateInDepth(rig, PP, win);
    },
    dispose() {
      try { plane?.geometry?.dispose(); plane?.material?.dispose(); ptex?.dispose(); } catch { /* gone */ }
      plane = null; R.init = false; R.cam = null;
    },
  };
}

// ── The Gate's looks ────────────────────────────────────────────────────────
function loadLooks() {
  if (R.tex) return R.tex;
  R.tex = {};
  const clipped = (img, poly) => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext("2d");
    g.beginPath();
    poly.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"]((x / 100) * c.width, (y / 100) * c.height));
    g.closePath(); g.clip();
    g.drawImage(img, 0, 0);
    return PIXI.Texture.from(c);
  };
  for (const [key, file, poly] of [["face", "Gate_Face.webp", CLIP_FACE], ["back", "Gate_Back.webp", CLIP_BACK]]) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { R.tex[key] = PIXI.Texture.from(img); R.tex[key + "3"] = clipped(img, poly); };
    img.src = foundry.utils.getRoute(ART + file);
  }
  return R.tex;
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
    const st = canvas.stage, half = canvas.app.renderer.screen.width / (2 * st.scale.x);
    const wc = toCanvas(STAGE.wall);
    R.vis = (wc.x - (st.pivot.x - half)) / (2 * half) < 0.5 ? "right" : "left";
  }
  const faceL = LOOK.front === "left";
  R.rot += ((38 + 180 * (faceL ? 1 : 0)) - R.rot) * Math.min(1, dt / STAGE.rotEaseMs);
  const f = looksAt(R.rot, R.vis);
  const useFace = f.face > 0.02 || !(f.back > 0.02);
  const amt = useFace ? f.face : f.back;
  const want = tex[(useFace ? "face" : "back") + (depth ? "3" : "")] ?? tex[useFace ? "face" : "back"];

  const A = R.applied;
  const fresh = !A || A.mesh !== m;
  const base = fresh ? { sx: m.scale.x, sy: m.scale.y, x: m.position.x, alpha: m.alpha, tex: m.texture } : A.base;
  if (!fresh) {
    if (m.scale.x !== A.sx) base.sx = m.scale.x;
    if (m.scale.y !== A.sy) base.sy = m.scale.y;
    if (m.position.x !== A.x) base.x = m.position.x;
    if (m.alpha !== A.alpha) base.alpha = m.alpha;
    if (m.texture !== A.tex) base.tex = m.texture;
  }
  const rm = reduced();
  const mir = R.vis === "right" ? 1 : -1;
  const puff = rm ? 1 : 1 + STAGE.puff * Math.sin(now / STAGE.puffPeriodMs);
  const jit = !rm && LOOK.tell ? Math.sin(now / STAGE.tellPeriodMs) * STAGE.tellPx : 0;
  if (want && m.texture !== want) m.texture = want;
  gradeGate(m, useFace, now);
  m.scale.x = Math.abs(base.sx) * mir * Math.max(0.12, amt);
  m.scale.y = base.sy * puff;
  m.position.x = base.x + jit;
  m.alpha = amt <= 0.02 ? 0 : base.alpha * Math.min(1, amt * 2);
  R.applied = { mesh: m, base, sx: m.scale.x, sy: m.scale.y, x: m.position.x, alpha: m.alpha, tex: m.texture };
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
  const g = useFace ? STAGE.gradeFace : STAGE.gradeBack;
  const key = (useFace ? "f" : "b") + (danger ? "!" : "");
  if (R.gradeKey !== key) {
    R.grade.matrix = cssGrade({ ...g, bright: g.bright * (danger ? STAGE.crashBright : 1) });
    R.gradeKey = key;
  }
  const list = (m.filters ?? []).filter((x) => x !== R.grade && x !== R.glow);
  list.push(R.grade);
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

/** Depth on: the look's wall foot (24.5%, 98.1%) stands on the leaning wall plane at row 452. */
function placeGateInDepth(rig, P, win) {
  const t = LOOK.on ? LOOK.gate?.() : null;
  const m = t?.mesh;
  if (!m || m.destroyed || !m.texture?.orig) return;
  const q = floorPoint3(toCanvas({ x: STAGE.wall.x, y: STAGE.plane.row }), P);
  const zm = floorPoint3(toCanvas(STAGE.wall), P).Z, zn = floorPoint3(toCanvas({ x: 0, y: STAGE.plane.near }), P).Z;
  const wc = toCanvas(STAGE.wall);
  const ln = leanOf((wc.x - win.x) / win.w);
  const c0 = projectLive({ X: q.X - ln * STAGE.plane.leanShift * (q.Z - zm) / (zn - zm), Y: 0, Z: q.Z }, rig);
  const tw = m.texture.orig.width, th = m.texture.orig.height;
  const [u, v] = STAGE.anchorDepth;
  m.position.set(c0.x - (u - m.anchor.x) * tw * m.scale.x, c0.y - (v - m.anchor.y) * th * m.scale.y);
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
    try { m.texture = A.base.tex; m.scale.x = A.base.sx; m.scale.y = A.base.sy; m.position.x = A.base.x; m.alpha = A.base.alpha; } catch { /* gone */ }
  }
  R.applied = null;
  ungradeGate();
  R.motesEl?.remove(); R.motesEl = null;
}

// The camera module needs Foundry, so it is imported only in Foundry (the pure helpers above test in bare Node).
// At load, not on "ready": the battle camera can start with the first canvas, before "ready".
if (globalThis.Hooks && globalThis.game) {
  import("../../battle-director/battle-stage-3d-camera.js")
    .then((m) => m.addStage3dExtra(stageExtra))
    .catch((e) => console.warn("[DragonsGate:stage] 3D stage extra not registered", e));
}
