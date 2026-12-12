// Particle flame: the Sealing Crystal core preset (P2 of tools/handoffs/particle-flame-port-plan.md, 2026-12-11).
// Tuned in Node so its SHAPE matches the current approved core (sealing-crystal/soul-ball-fire.js at rage 1.8), measured
// with tools/handoffs/particle-flame-port/ref/shape-metrics.mjs (compareShape against reference.json core.stage0.alone,
// and core.stage3.alone at strength 1.3). Results + what still looks different: tools/handoffs/particle-flame-P2.md.
// Pure data + tiny helpers: no DOM, no Foundry.
import { LAB_KNOBS, makePerlin } from "./flame-sim.js";

const abgr = (v) => ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0;

/**
 * Knobs (strength 1 = this exactly = MEDIUM on the dial = crystal stage 0 at LOOK.rage 1.8). Only the keys that differ
 * from the lab's are listed after the spread; the comment says which reference number each one moves.
 */
export const CRYSTAL_CORE_PRESET = Object.freeze({
  ...LAB_KNOBS,
  rate: 45,          // lab 34    a denser root: the solid white teardrop over the orb (hot 40 x 97), not lacy tongues
  life: 0.68,         // lab 0.5   crown height + flame height (crownFH 114, h 155); P7: was 0.8 (the solid body ran ~19 px past the current one's, see P7 handoff)
  rise: 120,         // lab 88    crown height
  converge: 70,      // lab 36    the taper: 44 px at the orb -> 24 at 64 px up -> 12 at 112
  turb: 42,          // lab 38    outline change (8 %/frame) and the wavy tip
  turbScale: 18,     // lab 12    bigger eddies: the column sways as one instead of splitting into 2-3 parallel streaks
  turbAge: 0.3,      // lab 0.16  a calm root: the column stays filled low down
  pulse: 0.9,        // lab 0.55  P7: bulges neck off into blobs up the crown
  splat: 3.4,        // lab 2.7   fuller puffs: no holes in the body
  gain: 0.34,        // lab 0.3   overall size / pixel count (n 3250); a high gain lets half the particles fill the body (cost)
  th0: 0.97,         //           white share (FH0 14 %)
  th2: 0.74,         // P7: cooler upper body (pale bands under the red glass read pink)
  th3: 0.5,          // lab 0.44  P7: keeps the mid share at the current core's (th2 moved pale into mid)
  th4: 0.28,         // lab 0.22  P7: a higher rim cut breaks the thin upper body into blobs (the current crown is a spray, not a column)
  th1: 0.95,         // lab 0.86  hot share (FH0 + FH1 = 29 %); P7: was 0.91
  embers: 240,       // lab 10    sparks over the crown and at the sides (the source rejects ~75 % of births); P7: was 120; P10: 240 (was 480), drawn only outside the body (emberOutside)
  emberRise: 0.9,   // (new knob, default 0.55) ember buoyancy x rise; P7: was 0.55
  emberSpread: 28,   // (new knob, default 40) ember sideways kick, px/s: they still spread on the turbulence; P7: was 15
  emberLife: 0.8,   // (knob, default 1) P7: sparks die near the crown instead of flying past the crystal's apex
  // look extras
  lean: 0,
  bands: Object.freeze([0, 1, 2, 3, 5]),   // the rim band in FH5 (the current core's 6.5 % FH5), FH4 unused
  outline: 6,        // FH6 one-pixel outline, as soul-ball-fire draws (the 12 % band)
  emberBig: 0.35,    // (new look key) a quarter of the young embers are "+" sparks, as soul-ball-fire's size-2 embers; P7: was 0.25
  emberGlow: 0,      // (new look key, P7) P10: no light of its own (was 0.4): the sparks no longer light the body from inside; the wide glows are lifted instead (CRYSTAL_CORE_LOOK.glows)
  emberOutside: true, // (new look key, P9/P10) an ember is drawn only once it has left the flame body: no cluster of dots in the heart
  emberGlowR: 3.5,
  glowColor: abgr(0x2bd96b),
  airCell: 3,
  // the strength dial for this preset: knob x s^exp. Rise and life grow slower than the lab dial so that stage 3
  // (strength 1.3) lands on the current stage-3 crown (141 px) instead of overshooting the box.
  //   rate 0.4: the current core gains only 12 % pixels from stage 0 to 3; turb 0.25: it does not get wider.
  dial: Object.freeze({ rate: 0.4, rise: 0.35, life: 0.3, turb: 0.25, turbEvolve: 0.5 }),
});

/**
 * The crystal's soul orb as a flame source (a source of its own, so the shared orbSource stays as P1 built it).
 * Differs from orbSource in what the current core LOOKS like:
 *   - the orb is a crisp round BODY in the mid bands (a flat-ish disc, hotter toward the middle, cut sharply at r),
 *     not a white blob whose heat fades out at the edge: base + (1 - base) (1 - d)^1.6, x hot;
 *   - flame matter is born in a thin layer under the rim (inner .. 1 of r), weighted hard to the upper arc
 *     (floor + (1 - floor) up^pow), so the flame grows off the top half and the lower half stays a clean circle.
 *   - churn: slow diagonal noise streaks inside the orb (raw heat +-churn), as soul-ball-fire's shell churn;
 *   - plume: a hot teardrop standing on the orb (raw heat at its root, plumeH px tall above the orb top, plumeW px
 *     half-wide), breathing on slow sines. It costs no particles and gives the current core's SOLID white teardrop;
 *     particles alone gave either lacy white veins (cheap) or a solid body only at 2x the particles (5 ms a frame).
 * o: { r, hot (raw heat at the centre), base (share of hot at the rim), inner, floor, pow, churn, plume, plumeH, plumeW, salt }
 */
export function crystalOrbSource(o = {}) {
  const r = o.r ?? 19, hot = o.hot ?? 9, base = o.base ?? 0.35, inner = o.inner ?? 0.75, floor = o.floor ?? 0.05, pw = o.pow ?? 1.6;
  const plume = o.plume ?? 0, plumeH = o.plumeH ?? 60, plumeW = o.plumeW ?? 16;
  const churn = o.churn ?? 0, N = churn > 0 ? makePerlin(((o.salt ?? 0) | 0) + 77) : null;
  const TAU = Math.PI * 2;
  return {
    kind: "crystal-orb", r, salt: o.salt ?? 0,
    surface: () => TAU * r,
    speed: () => 0,
    sample(tau, rng, s) {
      const th = rng() * TAU, c = Math.cos(th), sn = Math.sin(th), up = sn < 0 ? -sn : 0;
      if (rng() > floor + (1 - floor) * Math.pow(up, pw)) return false;
      const rr = r * (inner + (1 - inner) * Math.sqrt(rng()));
      s.x = rr * c; s.y = rr * sn; s.nx = c; s.ny = sn; s.vx = 0; s.vy = 0;
      return true;
    },
    bounds: () => ({ x0: -r - 1, x1: r + 1, y0: -r - 1, y1: r + 1 }),
    heat(t, put, offX, offY, backOff) {
      if (hot <= 0) return;
      const ox = offX, oy = offY;
      for (let yy = Math.floor(oy - r - 1); yy <= oy + r + 1; yy++) for (let xx = Math.floor(ox - r - 1); xx <= ox + r + 1; xx++) {
        const d = Math.hypot(xx + 0.5 - ox, yy + 0.5 - oy) / r;
        if (d >= 1) continue;
        // churn: slow diagonal streaks of hotter and cooler matter inside the orb (soul-ball-fire's shell churn)
        const ch = churn > 0 ? churn * N((xx - ox) * 0.6 / 4 - (yy - oy) * 0.8 / 4, t * 1.5, 3.7) : 0;
        put(xx, yy, Math.max(1, hot * (base + (1 - base) * Math.pow(1 - d, 1.6)) + ch));
      }
      // the white teardrop: a hot plume standing on the orb's top half (no particles: cheap), its height and lean
      // breathing on a few slow incommensurate sines, so the particles' tongues ride round a solid hot column
      if (plume > 0) {
        const br = 1 + 0.12 * Math.sin(t * 5.3) + 0.08 * Math.sin(t * 8.9 + 1.3) + 0.05 * Math.sin(t * 14.1 + 0.4);
        const ph = plumeH * br, lean = 2.2 * Math.sin(t * 2.1 + 0.7) + 1.2 * Math.sin(t * 3.7);
        const y0 = oy - r * 0.2, y1 = oy - r - ph;
        for (let yy = Math.floor(y1); yy <= Math.ceil(y0); yy++) {
          const v = Math.max(0, Math.min(1, (y0 - yy - 0.5) / (y0 - y1)));   // 0 at the orb's middle, 1 at the tip
          const hw = plumeW * Math.pow(1 - v, 0.9) * Math.min(1, 0.75 + v * 2), cx = ox + lean * v * v;
          if (hw < 0.5) continue;
          for (let xx = Math.floor(cx - hw); xx <= Math.ceil(cx + hw); xx++) {
            const a = 1 - Math.abs(xx + 0.5 - cx) / hw; if (a <= 0) continue;
            put(xx, yy, plume * Math.sqrt(a) * (1 - 0.6 * v));
          }
        }
      }
    },
  };
}

/** The orb the preset was tuned with (crystalOrbSource options). */
export const CRYSTAL_CORE_SOURCE = Object.freeze({ r: 19, hot: 4.5, base: 0.35, inner: 0.75, floor: 0.03, pow: 2.5, churn: 2.5, plume: 6, plumeH: 60, plumeW: 16 });
export const crystalCoreSource = (o = {}) => crystalOrbSource({ ...CRYSTAL_CORE_SOURCE, ...o });

/** The crystal's own copy box round the core (crystal-render.js: fX +-90, fY -170..+60). */
export const CRYSTAL_CORE_BOX = Object.freeze({ x0: -90, y0: -170, w: 180, h: 230 });

/** The plan's crystal mapping: strength = rage / 1.8, clamped 0.5..1.6 (stage 0 = 1.0, stage 3 = 1.3). */
export const crystalCoreStrength = (rage) => Math.max(0.5, Math.min(1.6, (Number.isFinite(+rage) ? +rage : 1.8) / 1.8));

/**
 * The current core's soft glows (soul-ball-fire.js draw: one round the orb, three over the crown, one hot one on the
 * body), for a painter placed at the orb centre: p.glow(x, y, r, colour, k). P7 (2026-12-11): through the crystal's red
 * glass the flame's brightness and its green-white read come mostly from this ADDITIVE light (the glass tints the colour
 * buffer, not the light), and the particle field's own halo is narrow and held to 35 % on the body. t = sim time
 * (the breath), glowK as the crystal passes it. k scales all five (1 = the current core's).
 */
/** How the crystal paints this preset (P7): halo = x the field halo glowK, glows = x crystalCoreGlows (P10: 0.6 -> 0.99 = +65 %, makes up the ember light that was dropped; crystal-render trims it at high stage). */
export const CRYSTAL_CORE_LOOK = Object.freeze({ halo: 0.5, glows: 0.99, glowsTrim: 0.3 });
const CORE_GLOW = abgr(0x78ef91), CORE_GLOW_HOT = abgr(0xa6ff9c);
export function crystalCoreGlows(p, t, glowK = 1, k = 1, r = 19) {
  const KS = r / 13, LIFT = r * 2.3, top = -r - LIFT * 0.5;
  const fl = (0.88 + 0.07 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 19.1 + 1.1)) * glowK * k;
  const lx = 1.4 * Math.sin(t * 2.1 + 0.7);
  p.glow(lx, -r * 0.6, r * 2.6, CORE_GLOW, 0.2 * fl);
  // the current core's three crown glows (x -6, 0, +6, k 0.85 / 1 / 0.85) as ONE a little wider (k 2.3, about the same light sum): a third of the cost (stage 3 budget)
  p.glow(lx * KS, top - 4, 42 * KS, CORE_GLOW, 0.18 * 2.3 * fl);
  p.glow(lx, top + 4, 15 * KS, CORE_GLOW_HOT, 0.14 * fl);
}

/** Ready-made options for makeParticleFlame (seed 4 as the current core). */
export function crystalCoreOptions(o = {}) {
  return { source: crystalCoreSource(o.sourceOpts), preset: CRYSTAL_CORE_PRESET, seed: 4, strength: 1, box: { ...CRYSTAL_CORE_BOX }, caps: { particles: 4000 }, ...o };
}
