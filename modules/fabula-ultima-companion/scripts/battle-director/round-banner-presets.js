// Round-banner scroll presets (gate 3 of the "soul-dyed vellum scroll", ported from
// tools/handoffs/ascension-banner-gate2/variants.js; approved by the user 12-13: red hem + red wax seal on round I,
// burst + extra cues removed). Pure data + a pure resolver. scroll-banner.js reads ONLY the config object: no
// "if ascension" branch anywhere.
//
// Config (colours CSS hex):
//   id, title, subtitle|null, numeral|null (null = no wax seal), dockedLabel (what placeDockedBar shows afterwards),
//   colors { hem, hemShadow|null, hemWidth, seal?: { body, highlight, ribbon } (omitted = soul-green wax), ink, inkGlow, edgeGlow 0..1 },
//   flame  { ramp: "soul", heat, rise, hemFlame },
//   timings{ burstEnd, openFast, holdEnd, charge, exitStart, exitEnd, end, sealIn: [a, b], dockAt }   (s from the start)
//   sfx    { burst: [] (always empty), burn: { file, vol, loop: true } (a bed whose gain follows the roll flames),
//            consume: [{ file, vol, at }] (at = s from exitStart) }   file = a path under SOUND_ROOT

export const SOUND_ROOT = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";

const T_STD = Object.freeze({ burstEnd: 0.25, openFast: 0.85, holdEnd: 3.2, charge: 3.05, exitStart: 3.25, exitEnd: 4.05, end: 4.5, sealIn: [0.55, 0.72], dockAt: 3.9 });
const T_LAST = Object.freeze({ burstEnd: 0.2, openFast: 0.7, holdEnd: 3.0, charge: 2.85, exitStart: 3.05, exitEnd: 3.65, end: 4.0, sealIn: [0.45, 0.6], dockAt: 3.45 });
const SOUL = { hem: "#4ae277", hemShadow: null, hemWidth: 1, ink: "#e8ffe8", inkGlow: "#a6ff9c", edgeGlow: 0 };
const sfxOf = (burnVol, hitVol) => ({
  burst: [],
  burn: { file: "Condition_Burn_LP.ogg", vol: burnVol, loop: true },
  consume: [{ file: "Soundboard/SE_HITFIRE.wav", vol: hitVol, at: -0.04 }],
});
const timingsOf = (T) => ({ ...T, sealIn: [...T.sealIn] });   // a fresh copy per config
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII"];

/** Roman numeral or count -> the count (1..7), else null. */
export function numeralCount(v) {
  if (typeof v === "number") return Number.isInteger(v) && v >= 1 ? v : null;
  const s = String(v ?? "").trim().toUpperCase();
  if (/^\d+$/.test(s)) return Number(s) >= 1 ? Number(s) : null;
  const i = ROMAN.indexOf(s);
  return i >= 1 ? i : null;
}

/** The Ascension countdown, N rounds left (N = 7 - Zero Power). N = 1 is the last round: red hem + red wax, hotter, faster. */
export function ascension(n) {
  const num = ROMAN[n] ?? String(n), last = n <= 1;
  return {
    id: `ascension-${num}`,
    title: last ? "The Ascension Is Upon Thee" : "The Ascension Cometh",
    subtitle: null,
    numeral: num,
    dockedLabel: `Ascension · ${num}`,
    colors: last
      ? { ...SOUL, hem: "#ff2a2a", hemShadow: "#5a0608", hemWidth: 2, seal: { body: "#b3121a", highlight: "#ff4a4a", ribbon: "#5a0608" }, ink: "#f6fff0", inkGlow: "#dcffd2", edgeGlow: 0.42 }
      : { ...SOUL, edgeGlow: n === 2 ? 0.22 : 0 },
    flame: { ramp: "soul", heat: last ? 1.3 : 1, rise: last ? 1.12 : 1, hemFlame: last },
    timings: timingsOf(last ? T_LAST : T_STD),
    sfx: last ? sfxOf(0.25, 0.43) : sfxOf(0.21, 0.4),   // -6 dB 2026-12-13 (user: too loud; was 0.5/0.85, 0.42/0.8)
  };
}

/** A boss-cycle exposed round, named by its cfg.roundLabel ("Crystal Round"). A seal only if the label ends in a numeral. */
export function bossRound(label, o = {}) {
  const m = /\b([IVX]+|\d+)\s*$/.exec(label);
  return {
    id: o.id ?? String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    title: label,
    subtitle: null,
    numeral: m ? m[1] : null,
    dockedLabel: label,
    colors: { ...SOUL },
    flame: { ramp: "soul", heat: 1, rise: 1, hemFlame: false },
    timings: timingsOf(T_STD),
    sfx: sfxOf(0.21, 0.4),   // -6 dB 2026-12-13 (was 0.42, 0.8)
  };
}

/** Named presets (a boss's flags.<ns>.bossCycle may name one as `banner`). */
export const BANNER_PRESETS = Object.freeze({
  "ascension-VII": () => ascension(7), "ascension-VI": () => ascension(6), "ascension-V": () => ascension(5),
  "ascension-IV": () => ascension(4), "ascension-III": () => ascension(3), "ascension-II": () => ascension(2),
  "ascension-I": () => ascension(1),
  "crystal-round": () => bossRound("Crystal Round", { id: "crystal-round" }),
});

/**
 * The config for a round banner, or null (= the plain round plate).
 *   numeral   the Ascension countdown N (1..7, number or roman) — wins over everything
 *   bannerId  a BANNER_PRESETS key
 *   roundLabel boss-cycle's cfg.roundLabel: any non-empty label -> bossRound(label)
 * Each call returns a fresh object (callers may not share mutations).
 */
export function presetFor({ roundLabel = null, bannerId = null, numeral = null } = {}) {
  const n = numeralCount(numeral);
  if (n != null && n <= 7) return ascension(n);
  if (bannerId && BANNER_PRESETS[bannerId]) return BANNER_PRESETS[bannerId]();
  const label = String(roundLabel ?? "").trim();
  if (!label) return null;
  return bossRound(label);   // "Crystal Round" -> id "crystal-round", the same as the named preset
}

/** Every SFX URL a config plays (for preloadSfx). */
export function bannerSfxUrls(cfg) {
  const s = cfg?.sfx ?? {};
  return [...(s.burst ?? []), s.burn, ...(s.consume ?? [])].filter((c) => c?.file).map((c) => SOUND_ROOT + c.file);
}
