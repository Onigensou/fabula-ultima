// ============================================================================
// Defeat styles — the table and the flag read (pure; no Foundry, no DOM).
//
// The twin of boss-entrance-fx.js's DESCENT_STYLES: a monster opts into a
// bespoke defeat with an actor flag naming a style here,
//
//   actor.flags["fabula-ultima-companion"].defeatStyle = "dissolve"
//
// set from Token Config → Appearance → Battle Defeat. Anything without the
// flag reads as "standard": the FF7 red fade timed by its rank (ff7_*, chosen by
// resolveDefeatStyle — or its element style, with that world setting on).
// The renderer lives in defeat-fx.js; this file is what the bare-Node test
// (defeat-styles.test.mjs) covers.
//
// Every timing is in ms; every size is a fraction of the token's on-screen
// height, so a style reads the same at any zoom. Re-tuning is a constant
// change here, never a code change.
// ============================================================================

export const DEFEAT_MODULE_ID     = "fabula-ultima-companion";
export const DEFEAT_STYLE_FLAG    = "defeatStyle";
export const DEFAULT_DEFEAT_STYLE = "standard";

import { ELEMENT_RGB } from "./gather-styles.js";

const SFX_BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";

// FF7-style red fade, the "standard" defeat — 2026-11-04 user ask: the default
// stays the classic "actor turns red, then fades away", timed by rank so a
// Champion's fall reads as an event. `internal` styles are never offered in the
// Token Config dropdown: "Standard" resolves to one of them by rank
// (resolveDefeatStyle). The body tint ramps over `tintMs` BEFORE the fade
// (applyBody), where the older styles cool while they fade.
// `wisps` (2026-11-05, user ask: the red fade with crimson wisps instead of
// motes) is a particles/wisps.js burst. Its wisps may outlive totalMs: they
// keep rising on the overlay after the token is gone, so they never hold the
// battle — only the release window must fall inside totalMs.
const DEATH_SFX = { url: SFX_BASE + "Enemy_Death.ogg", volume: 0.6 };
const RED = 0xff2a2a;

export const DEFEAT_STYLES = {
  // Played by someone else (defeat-fx registerExternalDefeat): this style only times
  // the removal, which waits for the named player on each client. `soul_release` is
  // the Soul Fragment's Destroyed show (conflict-event/soul-fx), started by its event
  // on the killing blow; totalMs covers it (soul-fx DESTROY.END, ~2.5 s) for a GM who
  // does not draw while players watch.
  soul_release: {
    label: "Soul release (Soul Fragment)",
    internal: true,
    external: "soul-release",
    totalMs: 2700,
  },
  // Nidhogg's death: his crystal body (the Sealing Crystal is his actual body, ruled 2026-11-11) shatters
  // (scripts/sealing-crystal/crystal-death-show.js): a ~28 s cinematic on every
  // client. As the battle's last foe (the ending, ruled 2026-11-11) it starts on the killing blow, the battle music
  // stops on that blow, and the white holds then fades to black: the removal waits for the black
  // (crystal-death.js ENDING_BLACK_AT 26.3 s), so the battle end runs on black. Not the last foe, the white clears
  // onto the arena (DEATH.whiteGone 22.4 s) and the fight goes on. totalMs covers the longer of the two for a GM who
  // does not draw (crystal.test.mjs keeps it in step).
  crystal_death: {
    label: "Nidhogg's crystal body shatters",
    internal: true,
    external: "crystal-death",
    totalMs: 26800,
    startOnHit: true,
    // the GM stops the battle BGM the moment the defeat begins (on the hit when it starts there)
    stopsBgm: true,
    // the battle end that follows: no victory music or camera pan, the result screen without the level-up sound,
    // the prompt drawn above the black (battle-end-orchestrator.js reads it)
    battleEnd: { quiet: true },
  },
  // Left the field as a defeat (leave_combat "Counts as Defeated": Disarming Rhetoric). The skill's own animation
  // already walked the creature off; this only finishes the fade (defeat-fx "walked-off") and times the removal.
  walked_off: {
    label: "Walked off (left the battle)",
    internal: true,
    external: "walked-off",
    totalMs: 450,
  },
  ff7_soldier: {
    label: "FF7 fade (Soldier)",
    internal: true,
    totalMs: 1000,
    body: { tintDelayMs: 0, tintMs: 250, tintTo: RED, delayMs: 300, fadeMs: 650 },
    wisps: { count: 7, fromMs: 250, spawnOverMs: 450, lifeMs: [700, 950], palette: "crimson" },
    shake: null,
    sfx: DEATH_SFX,
  },
  ff7_elite: {
    label: "FF7 fade (Elite)",
    internal: true,
    totalMs: 1450,
    flash: { atMs: 0, ms: 220, size: 0.8, rgb: "255,245,235" },
    body: { tintDelayMs: 100, tintMs: 350, tintTo: RED, delayMs: 550, fadeMs: 850 },
    wisps: { count: 11, fromMs: 450, spawnOverMs: 650, lifeMs: [800, 1100], palette: "crimson" },
    shake: { px: 3, ms: 200 },
    sfx: DEATH_SFX,
  },
  // A Champion is not removed (defeat-reactor gates): it plays this, then is
  // shown again (`stays`) and the KO status + KO pose take over as before.
  ff7_champion: {
    label: "FF7 fall (Champion)",
    internal: true,
    stays: true,
    totalMs: 3000,
    flash: { atMs: 0, ms: 320, size: 1.1, rgb: "255,248,240" },
    body: { tintDelayMs: 150, tintMs: 950, tintTo: RED, delayMs: 1300, fadeMs: 1500, fadeTo: 0.3 },
    wisps: { count: 26, fromMs: 1200, spawnOverMs: 1500, lifeMs: [1300, 1800], palette: "crimson" },
    glow: { rgb: "255,60,60", alpha: 0.28, ms: 1400 },
    screenDim: { alpha: 0.35, inMs: 300, outFromMs: 2500, outMs: 500 },
    shake: { px: 6, ms: 500 },
    sfx: [
      { atMs: 0,    ...DEATH_SFX },
      { atMs: 1300, url: SFX_BASE + "MG_DEATH_BLUR01.wav", volume: 0.5 },
    ],
  },

  // Element defeats (2026-11-04) — opt-in per monster, or chosen by the killing
  // blow's element when the world setting "Defeat style follows the killing
  // element" is on (ELEMENT_DEFEAT_STYLE).
  // Fire: the body chars black and embers rise off it.
  char: {
    label: "Char (fire)",
    totalMs: 1100,
    flash: { atMs: 0, ms: 300, size: 0.9, rgb: "255,140,60" },
    body: { tintDelayMs: 0, tintMs: 500, tintTo: 0x2a1408, delayMs: 450, fadeMs: 500 },
    motes: { count: 44, fromMs: 0, spawnOverMs: 550, lifeMs: [350, 520], rise: [0.5, 1.2], size: [0.03, 0.07], sway: 0.06,
             rgb: ["255,120,50", "255,190,90", "255,230,160"] },
    shake: null,
    sfx: DEATH_SFX,
  },
  // Ice: it freezes pale blue, then breaks into falling shards.
  shatter: {
    label: "Shatter (ice)",
    totalMs: 1050,
    body: { tintDelayMs: 0, tintMs: 220, tintTo: 0x9fe0ff, delayMs: 330, fadeMs: 30 },
    ring: { atMs: 330, ms: 450, reach: 0.9, width: 0.04, rgb: "200,240,255" },
    shards: { atMs: 330, count: 24, lifeMs: [550, 700], speed: [0.9, 2.4], size: [0.04, 0.09], gravity: 3.2,
              rgb: ["170,220,255", "220,245,255", "120,190,240"] },
    shake: { px: 4, ms: 200 },
    sfx: DEATH_SFX,
  },
  // The creature's own death animation already played (a creature_defeated play_animation on
  // itself, e.g. the Missile Fist's shatter, whose last frame has it gone): the body just goes,
  // no second death effect and no death sound.
  consumed: {
    label: "Consumed (its own animation)",
    totalMs: 60,
    body: { delayMs: 0, fadeMs: 1, tintTo: null },
    shake: null,
    sfx: null,
  },
  // Bolt: a strike from above, then the body flickers out.
  flicker: {
    label: "Flicker (bolt)",
    totalMs: 800,
    bolt: { atMs: 0, ms: 260, rgb: "255,240,140" },
    flash: { atMs: 0, ms: 220, size: 1, rgb: "255,245,180" },
    body: { delayMs: 500, fadeMs: 1, tintTo: null },
    flickerBody: { untilMs: 500, hz: 18 },
    embers: { atMs: 0, ms: 450, count: 22, reach: [0.5, 1.2], size: [0.02, 0.04], lift: 0, rgb: ["255,235,120", "255,255,220"] },
    shake: null,
    sfx: DEATH_SFX,
  },

  // The body thins into pale motes that drift upward and go out.
  dissolve: {
    label: "Dissolve",
    totalMs: 1700,
    // The sprite cools toward `tintTo` while it fades.
    body: { delayMs: 120, fadeMs: 1150, tintTo: 0xa8d8ff },
    motes: {
      count: 48,
      spawnOverMs: 650,            // motes keep leaving while the body fades
      lifeMs: [600, 1000],
      rise: [0.45, 1.1],           // how far each drifts up
      size: [0.035, 0.085],
      sway: 0.12,
      rgb: ["205,235,255", "160,210,255", "255,255,255"],
    },
    glow: { rgb: "170,215,255", alpha: 0.32, ms: 1100 },
    shake: null,
    sfx: { url: SFX_BASE + "MG_DEATH_BLUR01.wav", volume: 0.55 },
  },

  // A hard white flash, an afterimage that blows outward, a ring and embers.
  burst: {
    label: "Burst",
    totalMs: 1050,
    body: { delayMs: 90, fadeMs: 120, tintTo: null },
    flash: { rgb: "255,248,230", ms: 260, size: 0.9 },
    afterimage: { growTo: 2.3, alpha: 0.55, ms: 620 },
    ring: { rgb: "255,190,120", ms: 700, reach: 1.25, width: 0.07 },
    embers: { count: 28, ms: 820, reach: [0.7, 1.6], size: [0.04, 0.09], lift: 0.35,
              rgb: ["255,175,90", "255,235,190", "255,120,70"] },
    shake: { px: 7, ms: 320 },
    sfx: { url: SFX_BASE + "Enemy_Death.ogg", volume: 0.6 },
  },

  // King Gorger: he ate too much. He shudders through every element colour,
  // swells and bursts; the elements he swallowed scatter and his crown is flung
  // off, lands, bounces once and fades. The crown cut-out (`crown.clip` /
  // `crown.center`) is measured on KingGorger_Standard.png — on other art it
  // would cut the wrong piece. Mockup: claude.ai/artifact/S6HVbfQxWZiKBTATsT83rz.
  overfed: {
    label: "Overfed (King Gorger)",
    totalMs: 2600,
    // the real token goes at once; the copy below stands in for it
    body: { delayMs: 0, fadeMs: 1, tintTo: null },
    copy: { shudderMs: 600, popMs: 1250, jitterHz: 0.11, jitter: [0.018, 0.036, 0.027], hueDeg: 120, swell: 0.38, wobble: 0.04, bright: 0.7 },
    leak: { count: 26, fromMs: 650, toMs: 1200, lifeMs: 450, from: 0.36, to: 0.82, size: 0.064, rgb: ELEMENT_RGB },
    screenFlash: { atMs: 1250, ms: 220, alpha: 0.55, rgb: "255,250,235" },
    flash: { atMs: 1250, ms: 950, size: 1.1, rgb: "255,250,235" },
    embers: { atMs: 1250, ms: 950, count: 63, reach: [1.09, 3.8], size: [0.064, 0.145], lift: 0.45, rgb: ELEMENT_RGB },
    fluff: { atMs: 1250, ms: 950, count: 10, reach: [0.45, 0.82], size: [0.25, 0.45], alpha: 0.8 },
    crown: {
      clip: "inset(0 27% 60% 36%)", center: [0.135, -0.3],
      atMs: 1250, lift: 0.09, up: 0.64, side: 0.42, flyMs: 560, ground: 0.42,
      bounceMs: 240, bounce: 0.145, roll: 0.09, spinDeg: -540, restTiltDeg: 25,
      fadeAfterMs: 1050, fadeMs: 300,
    },
    shake: null,
    sfx: [
      { atMs: 600,  url: SFX_BASE + "Soundboard/Up4.ogg", volume: 0.5 },   // the swell
      { atMs: 1250, url: SFX_BASE + "BurstMax.ogg",       volume: 0.55 },  // the burst
      { atMs: 1810, url: SFX_BASE + "SFX_TINK.wav",       volume: 0.45 },  // crown lands
      { atMs: 2050, url: SFX_BASE + "SFX_TINK.wav",       volume: 0.3 },   // and bounces
    ],
  },

  // King Gorger (Wild): a Smash Bros. KO. The finishing hit freezes him under
  // a camera punch-in, then he is launched off the screen away from whoever hit
  // him, and the screen edge he leaves through erupts in colour. The flight is
  // timed, not paced: he crosses the edge exactly `hitstop.ms + launch.edgeMs`
  // in, however far that edge is, so the blast cue can sit on a constant.
  launched: {
    label: "Launched (Smash KO)",
    totalMs: 2200,
    // Begin on the killing blow — the frame its damage number pops — not when
    // the action has settled (measured 0.15–1.9 s later in real battles). The
    // freeze IS the hit. See defeatStartsOnHit below.
    startOnHit: true,
    body: { delayMs: 0, fadeMs: 1, tintTo: null },
    // The freeze: punch the camera in (a multiple of the current zoom), shake
    // him in place, strobe him white, darken the field around him.
    hitstop: { ms: 700, zoom: 1.7, zoomInMs: 110, shake: [0.075, 0.02], shakeHz: 0.62, strobeMs: 55, strobeUntilMs: 330, dim: 0.4, lines: 36, lineAlpha: 0.55 },
    impact: { ms: 240, size: 0.95, rgb: "255,246,214", ring: "255,206,110" },
    // The release: a kick of the board, then he is gone to the edge in
    // `edgeMs` — short on purpose, the speed is what sells the force.
    launch: { angleDeg: 34, edgeMs: 240, overshoot: 0.9, spinDeg: 900, zoomOutMs: 170, kick: { px: 7, ms: 150 }, trailMs: 200, trailAlpha: 0.75, rings: [0, 0.45], ringMs: 300 },
    // The KO blast, after Smash: one beam fired back across the whole screen
    // along his flight line. A white bloom down its middle, near-parallel
    // streaks in the seven element colours on both fringes sliding inward.
    // `band` (the beam's width) and streak widths are fractions of the SCREEN
    // height; `length` of the screen diagonal — it is a screen-scale event,
    // not a token-scale one.
    blast: {
      ms: 1150, band: 0.46, length: 1.5, core: 0.42, streaks: 58, streakW: [0.002, 0.022], streakLen: [0.12, 0.55],
      slide: [0.6, 1.4], dim: 0.52, dimLeadMs: 80, flash: { ms: 140, alpha: 0.35, size: 0.55 },
      // the opening spray of spikes, the hairline rays fanning wide, the shock
      // ring travelling down the beam, the haze where he went out (`life` =
      // fraction of the beam's life)
      spray: { count: 22, spreadDeg: 16, len: [0.45, 0.95], width: [0.004, 0.012], life: 0.35 },
      rays: { count: 26, spreadDeg: 30, alpha: 0.5 },
      ring: { life: 0.4, travel: 0.55 },
      haze: { rgb: "190,120,255", alpha: 0.35, size: 0.5 },
      shake: { px: 14, ms: 460 }, rgb: ELEMENT_RGB,
    },
    shake: null,
    // Only the exit: the finishing blow already plays its own damage sound.
    sfx: [
      { atMs: 700,  url: SFX_BASE + "Soundboard/SE_SWINGC.wav", volume: 0.5 },   // the launch: heavy swing
      { atMs: 940,  url: SFX_BASE + "Soundboard/SE_EXPLODE3.wav", volume: 0.55 }, // the blast: instant punch
    ],
  },
};

/**
 * Read an actor's defeat style out of its flags. "standard" for anything that
 * is not an explicitly recognised style — unset, blank, wrong type, typo'd or
 * retired — so a bad value never turns into an effect nobody asked for.
 */
export function defeatStyleFromFlags(flags, ns = DEFEAT_MODULE_ID) {
  try {
    const key = String(flags?.[ns]?.[DEFEAT_STYLE_FLAG] ?? "").trim();
    if (!key || key === DEFAULT_DEFEAT_STYLE) return DEFAULT_DEFEAT_STYLE;
    return Object.prototype.hasOwnProperty.call(DEFEAT_STYLES, key) ? key : DEFAULT_DEFEAT_STYLE;
  } catch { return DEFAULT_DEFEAT_STYLE; }
}

// Which style plays (2026-11-04): the monster's own style › the killing element
// (only with the world setting on, never for a Champion) › the FF7 fade for its
// rank. Anything without a rank (a PC) or with an unknown one reads as Soldier.
export const ELEMENT_DEFEAT_STYLE = { fire: "char", ice: "shatter", bolt: "flicker" };
export const RANK_DEFEAT_STYLE = { soldier: "ff7_soldier", elite: "ff7_elite", champion: "ff7_champion" };

export function resolveDefeatStyle({ flagStyle = DEFAULT_DEFEAT_STYLE, rank = "", element = null, followElement = false } = {}) {
  if (flagStyle && flagStyle !== DEFAULT_DEFEAT_STYLE && Object.prototype.hasOwnProperty.call(DEFEAT_STYLES, flagStyle)) return flagStyle;
  const r = String(rank ?? "").trim().toLowerCase();
  if (followElement && r !== "champion") {
    const el = ELEMENT_DEFEAT_STYLE[String(element ?? "").trim().toLowerCase()];
    if (el) return el;
  }
  return RANK_DEFEAT_STYLE[r] ?? RANK_DEFEAT_STYLE.soldier;
}

// The last foe's defeat plays slower (the finisher). Returns a copy of `cfg`
// with every timing — keys ending in "Ms" and the bare "ms" — scaled by `k`.
export function scaleDefeatTimings(cfg, k) {
  if (!(k > 0) || k === 1) return cfg;
  const walk = (node, key = "") => {
    if (Array.isArray(node)) return node.map((v) => (typeof v === "number" && /Ms$/.test(key) ? v * k : walk(v, key)));
    if (node && typeof node === "object") {
      const out = {};
      for (const [kk, v] of Object.entries(node)) out[kk] = walk(v, kk);
      return out;
    }
    return typeof node === "number" && (/Ms$/.test(key) || key === "ms") ? node * k : node;
  };
  return walk(cfg);
}

/**
 * Does `actor` itself carry a reaction to its own defeat? Scans every item's
 * `reaction_config_table` and every Active Effect's `reactionConfig` blob for a
 * row with `reaction_trigger: "creature_defeated"`. Any such row could change
 * the creature's fate after the blow lands (an undying passive, a last stand),
 * so a style that starts on the hit must not. Conservative on purpose: a row
 * reacting to OTHER creatures' deaths also counts — that only costs the early
 * start, never correctness. Pure: plain objects or Foundry documents.
 */
export function ownsDefeatReaction(actor, ns = DEFEAT_MODULE_ID) {
  // creature_knocked_out = Auto-Life / Reraise: the creature may get back up.
  const TRIGS = new Set(["creature_defeated", "creature_knocked_out"]);
  const hasRow = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 3) return false;
    if (TRIGS.has(String(node.reaction_trigger ?? "").trim()) && !node.$deleted) return true;
    return Object.values(node).some((v) => hasRow(v, depth + 1));
  };
  const list = (c) => (Array.isArray(c) ? c : (c?.contents ?? (c ? Object.values(c) : [])));
  try {
    for (const it of list(actor?.items)) if (hasRow(it?.system?.props?.reaction_config_table)) return true;
    for (const ae of list(actor?.effects)) if (hasRow(ae?.flags?.[ns]?.reactionConfig)) return true;
  } catch { return true; }   // unreadable → assume it might react
  return false;
}

/**
 * May this defeat begin on the killing blow instead of when the action settles?
 * Every input is a fact the caller has already read; this only combines them, so
 * the rule lives in one place and is testable. All must hold:
 *   style        the actor's defeat style opts in (`startOnHit`)
 *   hp           the blow left exactly 0 HP
 *   inBattle     a Battle Director battle is running (only it removes the token)
 *   willRemove   the removal gates pass now — rank, auto-defeat setting, side
 *   ownReaction  false: nothing of its own can react to its defeat
 */
export function defeatStartsOnHit({ style, hp, inBattle, willRemove, ownReaction }) {
  // Number(null) and Number("") are 0: a missing HP read must not count as dead.
  const dead = hp != null && String(hp).trim() !== "" && Number(hp) === 0;
  return !!(DEFEAT_STYLES[style]?.startOnHit && dead && inBattle && willRemove && ownReaction === false);
}
