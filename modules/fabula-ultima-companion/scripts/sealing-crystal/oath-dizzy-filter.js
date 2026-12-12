// ============================================================================
// Oath of Servitude: the DIZZY filter (WP4). ONE full-screen PIXI.Filter on the canvas stage, used twice:
//   7.8-10.4  the heroes go under: the picture sways like a lolling head (rotation + drift in the UVs: the camera has
//             no roll), 3 lagging ghost copies trail the sway, a red/green split grows from 8.6, the colour drains to
//             dark green with a vignette, a soft blur creeps in, and the EYELIDS (soft-edged black from top and bottom,
//             drawn here in screen space, above everything) blink twice and shut.
//   15.4-17.9 the eyes open: the lids part with one false start, the picture blurred then sharpening, a faint ghost
//             settling to nothing by 17.9.
// The show's fx (oath-fx.js) makes one per window, sets it every frame from dizzyParams(), and destroys it at the end
// of the window (and in drop()). Cost: one render of the stage into a texture + one pass of <= 27 texture reads.
// ============================================================================

const FRAG = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;    // highp: PIXI's vertex shader declares these highp; a mismatch fails the link
uniform highp vec4 outputFrame;
uniform highp vec4 inputClamp;
uniform vec4 uTap[4];            // per copy of the picture: drift x, y (screen px), angle (rad), scale. [0] = the picture
uniform vec4 uW;                 // their weights
uniform vec2 uSplit;             // red shifted by +uSplit, green by -uSplit (screen px)
uniform float uBlur;             // soft blur radius of the main copy (screen px)
uniform float uDark;             // 0..1: colour drained toward dark green, darker, vignette
uniform float uLid;              // eyelid closure 0..1 (shut a little before 1)
uniform float uLidSoft;          // the lids' soft edge (screen px)

vec2 uvOf(vec2 p) { return clamp((p - outputFrame.xy) * inputSize.zw, inputClamp.xy, inputClamp.zw); }
vec2 srcOf(vec4 tp, vec2 P, vec2 C) {
  vec2 q = P - C - tp.xy;
  float c = cos(tp.z), s = sin(tp.z);
  return C + vec2(c * q.x + s * q.y, -s * q.x + c * q.y) / tp.w;
}
vec4 pick(vec2 p) {
  vec4 m = texture2D(uSampler, uvOf(p));
  return vec4(texture2D(uSampler, uvOf(p + uSplit)).r, texture2D(uSampler, uvOf(p - uSplit)).g, m.b, m.a);
}
void main(void) {
  vec2 P = outputFrame.xy + vTextureCoord * inputSize.xy;
  vec2 C = outputFrame.xy + outputFrame.zw * 0.5;
  vec2 p0 = srcOf(uTap[0], P, C);
  vec4 col = pick(p0);
  if (uBlur > 0.3) {
    float b = uBlur;
    col = col * 0.2 + pick(p0 + vec2(b, b * 0.45)) * 0.2 + pick(p0 + vec2(-b * 0.45, b)) * 0.2
        + pick(p0 + vec2(-b, -b * 0.45)) * 0.2 + pick(p0 + vec2(b * 0.45, -b)) * 0.2;
  }
  col *= uW.x;
  float wsum = uW.x;
  if (uW.y > 0.002) { col += pick(srcOf(uTap[1], P, C)) * uW.y; wsum += uW.y; }
  if (uW.z > 0.002) { col += pick(srcOf(uTap[2], P, C)) * uW.z; wsum += uW.z; }
  if (uW.w > 0.002) { col += pick(srcOf(uTap[3], P, C)) * uW.w; wsum += uW.w; }
  col /= wsum;
  // drained toward dark green, darker, a vignette closing in
  float l = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  vec3 dg = vec3(0.09, 0.40, 0.19) * l * 1.35;
  col.rgb = mix(col.rgb, dg, uDark * 0.8) * (1.0 - 0.38 * uDark);
  vec2 n = (P - C) / (outputFrame.zw * 0.5);
  col.rgb *= 1.0 - uDark * 0.65 * clamp(dot(n, n) * 0.55, 0.0, 1.0);
  // the eyelids: an almond opening (tallest in the middle), soft edges, black above everything
  float open = (1.0 - uLid * 1.1) * outputFrame.w * 0.54 * sqrt(max(0.0, 1.0 - 0.32 * n.x * n.x));
  float L = smoothstep(open - uLidSoft, open + uLidSoft * 0.25, abs(P.y - C.y));
  col.rgb *= 1.0 - L;
  col.a = mix(col.a, 1.0, L);
  gl_FragColor = col;
}`;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);

/** The lolling head: drift x/y (px), angle (rad), scale at time t, strength k (0..1). */
function sway(t, k, W, H) {
  return [
    k * W * (0.024 * Math.sin(1.5 * t + 0.4) + 0.009 * Math.sin(3.7 * t)),
    k * H * (0.018 * Math.sin(1.2 * t + 2.0) + 0.016),                      // + a little droop
    k * (0.042 * Math.sin(1.9 * t) + 0.014 * Math.sin(3.1 * t + 1.3)),
    1 + 0.05 * k,
  ];
}

/**
 * The filter's settings at show time t (s = oathState(t)); null outside the two windows. Pure (testable).
 * W, H: screen px.
 */
export function dizzyParams(t, s, W, H, T = { dizzy: [7.8, 10.4], split: 8.6, eyes: [15.4, 17.9] }) {
  let k, ghost, splitPx, blur, dark;
  const bFrom = T.blurFrom ?? T.dizzy[0];   // the blur starts at orb hit 1 (7.0); sway/ghosts/split/dark stay on 7.8
  if (t >= bFrom && t < T.dizzy[1]) {
    const on = ease(prog(t, T.dizzy[0], T.dizzy[0] + 0.25)), d = prog(t, ...T.dizzy);
    k = on * (0.55 + 0.45 * d);
    ghost = on * (0.6 + 0.4 * d);
    splitPx = 20 * Math.sqrt(prog(t, T.split, T.split + 1.2));
    // Hit 1 must be FELT: a clearly visible blur (3 px) on the first frame, no ease-in and no per-hit steps,
    // then one slow growth to the same 5.6 px end value as before.
    blur = 3 + 2.6 * Math.pow(prog(t, bFrom, T.dizzy[1]), 1.3);
    dark = on * (0.15 + 0.65 * d);
  } else if (t >= T.eyes[0] && t < T.eyes[1]) {
    const e = 1 - ease(prog(t, ...T.eyes));
    k = 0.35 * e; ghost = 0.55 * e; splitPx = 3 * e; blur = 9 * (s.blur ?? 0); dark = 0.2 * e;
  } else return null;
  const taps = [], w = [1, 0.7 * ghost, 0.5 * ghost, 0.32 * ghost];
  for (let j = 0; j < 4; j++) {
    const [dx, dy, a, sc] = sway(t - j * 0.14, k, W, H);
    // the echoes also spread along a slowly turning direction, so they read even where the sway turns round
    const sp = j * 24 * ghost;
    taps.push([dx + sp * Math.cos(0.7 * t), dy + sp * 0.5 * Math.sin(0.7 * t), a, sc * (1 + 0.018 * j * ghost)]);
  }
  return { taps, w, split: [splitPx * Math.cos(0.4 * Math.sin(0.9 * t)), splitPx * Math.sin(0.4 * Math.sin(0.9 * t))], blur, dark, lid: clamp(s.lid ?? 0, 0, 1.2), lidSoft: 28 + 55 * clamp(s.lid ?? 0) };
}

/** The filter's PIXI.Program (the same cached instance every DizzyFilter uses: Program.from keys on the sources). */
export function dizzyProgram() {
  return PIXI.Program.from(PIXI.Filter.defaultVertexSrc, FRAG);
}

export class DizzyFilter {
  /** On `target` (the canvas stage), over the whole screen. Throws if the filter cannot be made. */
  constructor(target, { resolution = null } = {}) {
    this.f = new PIXI.Filter(undefined, FRAG, { uTap: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), uW: new Float32Array([1, 0, 0, 0]),
      uSplit: new Float32Array(2), uBlur: 0, uDark: 0, uLid: 0, uLidSoft: 40 });
    this.f.__oathDizzy = true;
    if (resolution) this.f.resolution = resolution;
    this.target = target;
    this.prevArea = target.filterArea;
    target.filterArea = canvas.app.renderer.screen;      // the whole screen (also where nothing is drawn: the lids)
    target.filters = [...(target.filters ?? []), this.f];
  }

  set(p) {
    const u = this.f.uniforms;
    for (let j = 0; j < 4; j++) for (let c = 0; c < 4; c++) u.uTap[j * 4 + c] = p.taps[j][c];
    for (let j = 0; j < 4; j++) u.uW[j] = p.w[j];
    u.uSplit[0] = p.split[0]; u.uSplit[1] = p.split[1];
    u.uBlur = p.blur; u.uDark = p.dark; u.uLid = p.lid; u.uLidSoft = p.lidSoft;
  }

  /** Off the stage and destroyed (idempotent). */
  destroy() {
    if (this.gone) return;
    this.gone = true;
    const tg = this.target;
    try {
      if (tg && !tg.destroyed) {
        const rest = (tg.filters ?? []).filter((x) => x !== this.f);
        tg.filters = rest.length ? rest : null;
        tg.filterArea = this.prevArea ?? null;
      }
    } catch { /* gone */ }
    try { this.f.destroy(); } catch { /* gone */ }
  }
}
