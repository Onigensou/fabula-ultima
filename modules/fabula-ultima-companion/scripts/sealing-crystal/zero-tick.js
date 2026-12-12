// ============================================================================
// Nidhogg's Zero Trigger tick (pure: no Foundry, no PIXI). After the Oath of Servitude, at the end of each Crystal Round
// Nidhogg gains +1 Zero Power (4 -> 5, 5 -> 6; 6 ARMS the Ascension). Each tick is a short in-place show
// (zero-tick-show.js): the Crystal's heart beats FAST while the chains of the Oath reach from every Nox Servant into it
// and drain soul-green light along them into the heart; the Zero Power lands on the final hard beat (boss-cycle.js
// writes it at show.at(final)); the heart then settles to its new resting rate (the ambient pulse, crystal-runtime.js).
// The arming tick (5 -> 6) is stronger: more beats, bigger ghosts, louder, the chains flash white-green at the end.
//
// The user (2026-12-12): "It should be a heart beating fast as it drain the soul from the players using the chain."
//
// Everything here is plain numbers (zero-tick.test.mjs): the plan (beats, final beat, end), the crystal's ghosts per
// frame (at most GHOST_SLOTS, the host's show-beat sprites), the chains' alpha, the pulses on the chains, the sound
// cues (ONE file, heartbeat-strong.wav, re-triggered per beat with a rising pitch / volume; each cut before the next so
// voices never pile up), and the servant pick.
// ============================================================================

import { HEARTBEAT, OATH_BEAT } from "./crystal-heartbeat.js";

const NS = "fabula-ultima-companion";
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (x) => x * x * (3 - 2 * x);
const easeOut = (k) => 1 - (1 - k) ** 3;

/** The crystal host makes this many show-beat sprites (the Oath's beat made 3 too; a host keeps the first set it made). */
export const GHOST_SLOTS = 3;

/**
 * The two looks. Beats: `beats` quick ones from `first`, the period easing from p0 to p1 (accelerating), then a hard
 * lub-dub: the lub `lub` s before the final beat, the final (the Zero Power lands on it) at `final`; the show ends at `end`.
 *   s1 / finalS1   the ghosts' end scale (burst / final; the round pulse's 1.6, the Oath's 2.2)
 *   vol / rate     the burst's [first, last] volume and playback rate (the one sample re-triggered)
 *   finalVol / finalRate / lubK   the final beat's; the lub's volume is lubK x finalVol
 *   pulseD         a pulse's knot diameter, x the screen height; flash: the chains' white-green flash at the end (0 = none)
 */
export const ZERO_TICK = Object.freeze({
  normal: Object.freeze({ beats: 7, first: 0.5, p0: 0.42, p1: 0.26, lub: 0.2, final: 3.0, end: 3.6, s1: 1.6, finalS1: 2.0,
    vol: [0.45, 0.8], rate: [1.0, 1.1], finalVol: 0.9, finalRate: 0.96, lubK: 0.7, pulseD: 0.026, flash: 0 }),
  armed: Object.freeze({ beats: 9, first: 0.5, p0: 0.4, p1: 0.22, lub: 0.2, final: 3.4, end: 4.0, s1: 1.75, finalS1: 2.4,
    vol: [0.5, 0.9], rate: [1.0, 1.15], finalVol: 1.0, finalRate: 0.94, lubK: 0.7, pulseD: 0.031, flash: 1 }),
  A0: HEARTBEAT.A0,                 // a ghost's start alpha (the round pulse's 0.3)
  FADE_IN_S: HEARTBEAT.FADE_IN_S,
  FINAL_STARTS: Object.freeze([0, 0.08, 0.16]),   // the final beat's three ghosts (the Oath beat's trio, tighter)
  FINAL_LIFE: 0.6,                  // at most; cut to end inside the show
  LUB_LIFE: 0.3,
  CHAIN_IN: Object.freeze([0.3, 1.1]),            // the chains fade in over this (rank-staggered)
  CHAIN_STAGGER: 0.12,              // s per rank
  CHAIN_OUT: 0.45,                  // they fade out over the last this-many s of the show (from final + 0.1 at the earliest)
  TRAVEL: 0.75,                     // a pulse's run up a chain (s); it ARRIVES on a beat
  TRAVEL_STAGGER: Object.freeze([0.06, 0, 0.12, 0.18]),   // by hero index: the others leave a little earlier (longer run)
  DEPART_AFTER: 0.75,               // no pulse leaves before the chains are mostly in
  FLARE_S: 0.35,                    // a chest flare when a pulse leaves
  ARRIVE_S: 0.4,                    // a core flash when it arrives
  DIM: Object.freeze({ drain: 0.28, final: 0.45 }),   // the servants' mesh dimmed toward soul-green (0..1 of the way)
  SOUND: OATH_BEAT.SOUND,
  SOUND_PEAK_S: OATH_BEAT.SOUND_PEAK_S,
  SOUND_LEN_S: 1.5,                 // the file's length (measured): its tail would ring into the next beat
});

/** The look for a tick: armed = it takes Zero Power to 6 (ARMS the Ascension). */
export const zeroTickLook = (armed) => (armed ? ZERO_TICK.armed : ZERO_TICK.normal);

/**
 * The plan for one tick: { armed, final, end, beats: [{ t, kind: "burst" | "lub" | "final", i, period, vol, rate }] }
 * (sorted by t). period = the time to the next beat (the final's = its own run to the end).
 */
export function zeroTickPlan({ armed = false } = {}) {
  const L = zeroTickLook(armed), n = Math.max(2, L.beats), beats = [];
  const r = (L.p1 / L.p0) ** (1 / Math.max(1, n - 2));
  let t = L.first;
  for (let i = 0; i < n; i++) {
    const p = L.p0 * r ** Math.min(i, n - 2), k = i / (n - 1);
    beats.push({ t: +t.toFixed(4), kind: "burst", i, period: p, vol: +lerp(L.vol[0], L.vol[1], k).toFixed(3), rate: +lerp(L.rate[0], L.rate[1], k).toFixed(3) });
    t += p;
  }
  beats.push({ t: +(L.final - L.lub).toFixed(4), kind: "lub", i: n, period: L.lub, vol: +(L.lubK * L.finalVol).toFixed(3), rate: L.finalRate });
  beats.push({ t: L.final, kind: "final", i: n + 1, period: L.end - L.final, vol: L.finalVol, rate: L.finalRate });
  // the burst's last period runs to the lub (a short breath before the hard double)
  const last = beats[n - 1];
  last.period = +(beats[n].t - last.t).toFixed(4);
  return { armed: !!armed, final: L.final, end: L.end, look: L, beats };
}

/** The show's beat list for rigs / the boss rule: { final, end } (the Zero Power lands on `final`). */
export const zeroTickBeats = (spec = {}) => { const p = zeroTickPlan(spec); return { final: p.final, end: p.end }; };

/**
 * Every ghost event of the plan: { start, life, a0, s1, linear } — a burst beat = the round pulse's ghost (cubic fade,
 * life min(0.9, 1.6 periods)), the lub a short one, the final three (the Oath beat's trio, linear fade, sized to end
 * inside the show).
 */
export function zeroTickGhostEvents(plan) {
  const L = plan.look, out = [];
  for (const b of plan.beats) {
    if (b.kind === "burst") out.push({ start: b.t, life: Math.min(HEARTBEAT.LIFE_S, HEARTBEAT.LIFE_K * b.period), a0: ZERO_TICK.A0, s1: L.s1, linear: false });
    else if (b.kind === "lub") out.push({ start: b.t, life: ZERO_TICK.LUB_LIFE, a0: ZERO_TICK.A0, s1: L.s1, linear: false });
    else for (const d of ZERO_TICK.FINAL_STARTS) {
      const life = Math.min(ZERO_TICK.FINAL_LIFE, plan.end - (b.t + d) - 0.02);
      if (life > 0.05) out.push({ start: b.t + d, life, a0: ZERO_TICK.A0, s1: L.finalS1, linear: true });
    }
  }
  return out;
}

/** One ghost event `D` s into the show: null (not alive) or { alpha, scale }. */
export function ghostOf(ev, D) {
  const u = D - ev.start;
  if (!(u >= 0) || u >= ev.life) return null;
  const k = u / ev.life, fin = Math.min(1, u / ZERO_TICK.FADE_IN_S);
  return { alpha: ev.a0 * fin * (ev.linear ? 1 - k : (1 - k) ** 3), scale: 1 + (ev.s1 - 1) * easeOut(k) };
}

/**
 * The crystal hold's `ghosts` D s into the show: GHOST_SLOTS entries, null or { alpha, scale }; the newest alive ghosts
 * first (a slot is just a copy of the live frame, so which slot draws which ghost never shows).
 */
export function zeroTickGhosts(plan, D, events = zeroTickGhostEvents(plan)) {
  const live = [];
  for (let j = events.length - 1; j >= 0 && live.length < GHOST_SLOTS; j--) {
    const g = ghostOf(events[j], D);
    if (g && g.alpha > 0.002) live.push(g);
  }
  while (live.length < GHOST_SLOTS) live.push(null);
  return live;
}

/** How many ghost events are alive at D (tests: never more than GHOST_SLOTS). */
export const ghostsAliveAt = (plan, D, events = zeroTickGhostEvents(plan)) => events.filter((e) => ghostOf(e, D)).length;

/** The crystal's soul flame (crystal-render st.flameK) D s in: brighter on each arrival, a big kick on the final beat. */
export function zeroTickFlame(plan, D) {
  let k = 1;
  for (const b of plan.beats) {
    const u = D - b.t;
    if (u < 0 || u > 0.6) continue;
    const amp = b.kind === "final" ? (plan.armed ? 0.9 : 0.6) : b.kind === "lub" ? 0.25 : 0.18;
    k = Math.max(k, 1 + amp * Math.exp(-u / (b.kind === "final" ? 0.22 : 0.1)));
  }
  return +k.toFixed(4);
}

/** Chain `rank` (0..3)'s alpha D s in: fades in (rank-staggered), holds, fades out at the end; 0 before / after. */
export function zeroTickChainAlpha(plan, D, rank = 0) {
  const [a, b] = ZERO_TICK.CHAIN_IN, s = ZERO_TICK.CHAIN_STAGGER * clamp(rank, 0, 3);
  const inK = ease(clamp((D - a - s) / (b - a)));
  const o0 = Math.max(plan.final + 0.1, plan.end - ZERO_TICK.CHAIN_OUT);
  const outK = 1 - ease(clamp((D - o0) / Math.max(0.05, plan.end - 0.02 - o0)));
  return +(inK * outK).toFixed(4);
}

/** The chains' white-green flash D s in (the armed tick only): up on the final beat, gone by the fade-out. */
export function zeroTickFlash(plan, D) {
  const f = plan.look.flash;
  if (!f) return 0;
  const u = D - plan.final;
  if (u < 0) return 0;
  return +(f * Math.exp(-u / 0.2)).toFixed(4);
}

/**
 * The pulses: each ARRIVES on a beat (the heart pulls it in), on every chain, from the first beat a pulse can make
 * after the chains are in (it leaves its chest TRAVEL + stagger s earlier) up to the final beat. -> [{ hero, arrive, depart, big }].
 */
export function zeroTickPulses(plan, heroes = 4) {
  const out = [];
  for (const b of plan.beats) for (let h = 0; h < heroes; h++) {
    const travel = ZERO_TICK.TRAVEL + (ZERO_TICK.TRAVEL_STAGGER[h % 4] ?? 0), depart = b.t - travel;
    if (depart < ZERO_TICK.DEPART_AFTER) continue;
    out.push({ hero: h, arrive: b.t, depart: +depart.toFixed(4), travel, big: b.kind === "final" });
  }
  return out;
}

/** A pulse D s in: null (not on its chain) or { u (0 at the chest .. 1 in the core), form (0..1, grows in), sink (0..1) }. */
export function pulseAt(p, D) {
  if (D < p.depart || D >= p.arrive) return null;
  const u = (D - p.depart) / p.travel;
  return { u, form: clamp(u / 0.12), sink: clamp((u - 0.94) / 0.06) };
}

/** The chest flare of hero h D s in (a pulse leaving it): 0..1. */
export function chestFlare(pulses, h, D) {
  let a = 0;
  for (const p of pulses) if (p.hero === h) { const u = D - p.depart; if (u >= 0 && u < ZERO_TICK.FLARE_S) a = Math.max(a, 1 - u / ZERO_TICK.FLARE_S); }
  return a;
}

/** The core flash D s in (an arrival; the final's bigger): { a (0..1), big }. */
export function coreFlash(plan, D) {
  let a = 0, big = false;
  for (const b of plan.beats) {
    const u = D - b.t, life = b.kind === "final" ? ZERO_TICK.ARRIVE_S * 1.6 : ZERO_TICK.ARRIVE_S;
    if (u < 0 || u >= life || b.t - ZERO_TICK.TRAVEL < ZERO_TICK.DEPART_AFTER) continue;
    const k = 1 - u / life;
    if (k > a) { a = k; big = b.kind === "final"; }
  }
  return { a: +a.toFixed(4), big };
}

/** The servants' dim (0..1) D s in: eases in over the drain, deepest on the final beat, gone by the end. */
export function zeroTickDim(plan, D) {
  const { drain, final } = ZERO_TICK.DIM;
  const up = drain * ease(clamp((D - ZERO_TICK.CHAIN_IN[0]) / (plan.final - 0.3 - ZERO_TICK.CHAIN_IN[0])));
  const hit = D >= plan.final ? (final - drain) * Math.exp(-(D - plan.final) / 0.15) : 0;
  const back = 1 - ease(clamp((D - plan.final - 0.05) / Math.max(0.05, plan.end - plan.final - 0.1)));
  return +((up + hit) * back).toFixed(4);
}

/**
 * The sound cues (makeCueTrack's shape, peak-aligned so each lands on its beat): the ONE heartbeat sample per beat;
 * every cue but the last fades out before the next one starts (playSfx opts.fade, s after its real start), so at most
 * one voice rings at a time: clean, no pile-up. -> [{ beat, url, file, vol, peak, rate, fade, label }]
 */
export function zeroTickSfx(plan) {
  const { SOUND, SOUND_PEAK_S, SOUND_LEN_S } = ZERO_TICK, bs = plan.beats;
  return bs.map((b, j) => {
    const next = bs[j + 1], gap = next ? next.t - b.t : null;
    // the sample plays rate x faster: its own seconds = gap x rate; fade from 70 % of the gap to 95 % (before the next cue's start)
    const fade = gap ? { at: +(Math.max(0.04, gap * 0.7)).toFixed(3), until: +(gap * 0.95).toFixed(3) } : null;
    return { beat: b.t, file: "heartbeat-strong.wav", url: SOUND, vol: b.vol, peak: SOUND_PEAK_S / (b.rate || 1), rate: b.rate, fade,
      label: b.kind === "final" ? "zero power: the final beat" : b.kind === "lub" ? "the lub before it" : `beat ${b.i + 1}`, len: SOUND_LEN_S / (b.rate || 1) };
  });
}

/* ── the chain's path (in the battle framing) ────────────────────────────── */

/**
 * The Oath's artery chains arch ~1200 world px over the core: right for the Oath's own wide framing, off the top of the
 * battle framing (the Crystal stands high in it; run 2: only the chains' tops showed). The tick's chain instead runs IN
 * the frame: a cubic from the chest a, leaving along the common departure dep (unit, up and toward the Crystal), into an
 * entry e on the Crystal's face, coming in along its entry direction `into` (unit, pointing INTO the core). Its control
 * points never go above y = top (world px; the curve stays inside their hull), so no part of it leaves the frame's top.
 * Contract as oath-fx.js chainPath: { len, i, atS(s), at(u), pulseAt(u) } -> { x, y, ang } (ang = heading toward e).
 */
export const PULSE_WARP = 1.3;
export function tickChainPath(a, e, dep, into, { i = 0, top = -Infinity, lead = 0.38, reach = 0.32, N = 96 } = {}) {
  const L = Math.hypot(e.x - a.x, e.y - a.y) || 1;
  const P1 = { x: a.x + dep.x * lead * L, y: Math.max(top, a.y + dep.y * lead * L) };
  const P2 = { x: e.x - into.x * reach * L, y: Math.max(top, e.y - into.y * reach * L) };
  const X = new Float64Array(N + 1), Y = new Float64Array(N + 1), cum = new Float64Array(N + 1);
  for (let n = 0; n <= N; n++) {
    const u = n / N, v = 1 - u;
    X[n] = v * v * v * a.x + 3 * v * v * u * P1.x + 3 * v * u * u * P2.x + u * u * u * e.x;
    Y[n] = v * v * v * a.y + 3 * v * v * u * P1.y + 3 * v * u * u * P2.y + u * u * u * e.y;
    if (n) cum[n] = cum[n - 1] + Math.hypot(X[n] - X[n - 1], Y[n] - Y[n - 1]);
  }
  const len = cum[N] || 1;
  const atS = (s) => {
    s = clamp(s, 0, len);
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const k = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
    return { x: lerp(X[lo], X[hi], k), y: lerp(Y[lo], Y[hi], k), ang: Math.atan2(Y[hi] - Y[lo], X[hi] - X[lo]) };
  };
  return { len, i, atS, at: (u) => atS(clamp(u) * len), pulseAt: (u) => atS(clamp(u) ** PULSE_WARP * len), ctrl: [a, P1, P2, e] };
}

/**
 * The chains' entries on the Crystal: by rank (0 = the lowest, inside the bundle .. 3 = outermost) each comes in from a
 * steeper angle above the party side, so the four fan into the heart without crossing. dir: +1 = the party on the RIGHT
 * of the Crystal. r: the entry's distance from the core (world px). -> { e (point), into (unit, toward the core) }.
 */
export const ENTRY_DEG = Object.freeze([8, 28, 48, 68]);
export function tickEntry(core, rank, dir, r) {
  const th = (ENTRY_DEG[clamp(Math.round(rank), 0, 3)] * Math.PI) / 180;
  const from = { x: dir * Math.cos(th), y: -Math.sin(th) };   // from the core out toward where the chain comes from
  return { e: { x: core.x + from.x * r, y: core.y + from.y * r }, into: { x: -from.x, y: -from.y } };
}

/* ── who is drained: the player characters who are Nox Servants ─────────── */

const effsOf = (a) => a?.effects?.contents ?? (Array.isArray(a?.effects) ? a.effects : []);
const hasFlag = (a, key) => effsOf(a).some((e) => !e?.disabled && e?.flags?.[NS]?.[key] === true);
/**
 * A token placeable (or { actor, document }) that is a Nox Servant player character: a character with a player owner,
 * carrying an enabled AE flagged `key` (Nidhogg's permanentExpose.whenEveryPcHas, "noxServant"); never a guest
 * (bdGuest: Kalina), a battle object, a persistent / summoned / phantasm token or a Soul Fragment.
 */
export function isServantToken(t, key = "noxServant") {
  const a = t?.actor, td = t?.document ?? {};
  if (!a || t?.destroyed) return false;
  const f = a.flags?.[NS] ?? {}, tf = td.flags?.[NS] ?? {};
  if (f.bdGuest || f.bdObject || f.isPersistentSummon || f.conflictObject) return false;
  if (tf.isSummon || tf.isPhantasm || tf.summonedBy || tf.soulFragment) return false;
  if (a.type !== "character" || !a.hasPlayerOwner) return false;
  if (String(a.system?.props?.npc_rank ?? "").trim()) return false;
  return hasFlag(a, key);
}
