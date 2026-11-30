// ============================================================================
// Gacha System — Constants & tuning
// ----------------------------------------------------------------------------
// Single source of truth for ids, socket names, rarity presentation and the
// pull-rate / pity tuning. Nothing in here touches game state.
//
// Tuning precedence: the party (database) actor's `gacha_rate_*` props win over
// the defaults below when they parse to sane numbers, so the GM can retune from
// the sheet without a reload. See resolveRates() in gacha-state.js.
// ============================================================================

export const GACHA = {
  TAG: "[FU][Gacha]",

  MODULE_ID: "fabula-ultima-companion",
  CHANNEL: "module.fabula-ultima-companion",

  // Scene mode that arms the overlay. Registered in the Scene Config dropdown
  // by scripts/custom-ui/dungeon-configuration-ui.js — keep the two in step.
  SCENE_MODE: "gacha",

  // Flag namespace for per-banner pity, stored on the party actor:
  //   flags[MODULE_ID].gacha.pity[bannerId] = { five: n, four: n }
  FLAG_NS: "fabula-ultima-companion",
  FLAG_KEY: "gacha",

  MSG: {
    // player → GM
    WISH_REQ:      "FU_GACHA_WISH_REQ_V1",
    BUY_REQ:       "FU_GACHA_BUY_REQ_V1",
    SWAP_REQ:      "FU_GACHA_SWAP_REQ_V1",
    REDEEM_REQ:    "FU_GACHA_REDEEM_REQ_V1",
    // GM → requester (paired result, resolves a pending promise)
    WISH_RESULT:   "FU_GACHA_WISH_RESULT_V1",
    BUY_RESULT:    "FU_GACHA_BUY_RESULT_V1",
    SWAP_RESULT:   "FU_GACHA_SWAP_RESULT_V1",
    REDEEM_RESULT: "FU_GACHA_REDEEM_RESULT_V1",
    // requester → everyone, the instant the button is pressed, so the whole
    // table's streak launches together instead of after the GM's round-trip
    WISH_START:    "FU_GACHA_WISH_START_V1",
    // GM → everyone (spectators included)
    REVEAL:        "FU_GACHA_REVEAL_V1",
    POOL_UPDATE:   "FU_GACHA_POOL_UPDATE_V1",
    // roller → everyone, when the roller's own reveal is dismissed: frees the
    // machine for the next wish (the GM's lock listens to this too)
    REVEAL_END:    "FU_GACHA_REVEAL_END_V1",
    // everyone → everyone, presentation only (no writes, no GM gate)
    PRESENCE:      "FU_GACHA_PRESENCE_V1",      // {op: enter|leave|select|hello, userId, bannerId}
    CHEER:         "FU_GACHA_CHEER_V1",         // {userId, kind: cheer|groan}
  },

  // How long a client waits on a GM round-trip before giving up.
  REQ_TIMEOUT_MS: 15_000,

  // The machine runs one reveal at a time. The lock is released by the
  // roller's REVEAL_END; this is only the fallback if that never arrives
  // (roller disconnected mid-reveal). A x10 measured ~22s end to end.
  MACHINE_LOCK_MS: 45_000,

  // Client setting: what happens on THIS client when someone else wishes and
  // this client does not have the machine open.
  WATCH_SETTING: "gachaWatchMode",           // auto | ask | card
  WATCH_COUNTDOWN_MS: 1600,

  // Party wish log on the party actor: flags[MODULE_ID].gacha.history
  HISTORY_MAX: 50,
};

// ── Walk-up access ──────────────────────────────────────────────────────────
// Actor flag that puts the Gachapon button over an NPC (Hako). Set by the
// 2026-11-23-gacha-vendor migration, or FUCompanion.api.gacha.setVendor().
export const VENDOR_FLAG = "gachaVendor";

// The machine no longer needs its own map: it opens over whatever scene is
// loaded, so it paints the Wonderous Gachapon art itself, fully opaque.
export const BACKDROP_SRC =
  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Campaign/The%20Legend%20of%20Dragonslayer/Image/Scene/Gacha_Scene001.png";

// The map's own overhead UI. The machine and the reveal are full screens now
// opened over ANY map, so these hide while either is up (the old dedicated
// scene had none of them). Found by listing everything stacked above the gacha
// layers on a camp map in the sandbox, 2026-11-23.
export const MAP_OVERLAY_LAYERS = [
  "#oni-event-ui-layer", "#fu-shopopen-layer-v1", "#fu-innopen-layer-v1", "#fu-craft-layer-v1",
  "#oni-craft-spot-layer", "#oni-fishing-spot-layer", "#oni-pose-spot-layer",
  "#fa-duel-layer", "#fa-duel-icons", "#oni-interact-menu", "#gacha-entrance-layer",
  "#oni-camp-btn-wrap",    // camp footprints / phase button
  "#fu-summon-campbtn",    // camp Summon button
  "#oni-camp-gm-panel",    // camp GM panel (took the cheer button's clicks on the GM)
];

// Local machine theme: plays only on the client that has the machine open.
export const BGM_SRC =
  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Campaign/The%20Legend%20of%20Dragonslayer/OST/DRG_Gacha.mp3";

// ── Currency ────────────────────────────────────────────────────────────────
// Hako Coupon is the pull currency; the pool is the `item_quantity` on the
// PARTY actor's copy (one document, one write per spend). Purchases MINT from
// the world template rather than drawing down Hako's shop stock — a currency
// vendor that can run out of currency is a bug waiting for a session.
export const COUPON_ITEM_UUID = "Item.pcVQKM3teguaitRy";
export const COUPON_NAME      = "Hako Coupon";
export const COUPON_FALLBACK_COST = 200; // used only if item_cost is unreadable

// Event/holiday reward, granted by the GM — NOT a pity payout. Redeemable for
// any 5-star on any banner.
export const TICKET_ITEM_UUID = "Item.hZYczwkEFHoKULAL";
export const TICKET_NAME      = "5-Star Exchange Ticket";

// ── Roll tables ─────────────────────────────────────────────────────────────
// Every RollTable in BANNER_FOLDER_ID is a banner except the two shared pools.
export const BANNER_FOLDER_ID = "QGWhvmRAHt4ibvnG";
export const POOL_TABLE_IDS = {
  three: "EncLgNNVpyYXgduL", // "3 Star"
  four:  "oI62OUmrfNFLBuok", // "4 Star"
};

// ── Rarity presentation ─────────────────────────────────────────────────────
// Colours carried over from the v2.7 macro so the reveal reads identically.
export const RARITY = {
  three: { key: "three", stars: 3, color: "#3C6FF0", label: "3★" },
  four:  { key: "four",  stars: 4, color: "#A335FF", label: "4★" },
  five:  { key: "five",  stars: 5, color: "#e6a015", label: "5★" },
};

export const RARITY_ORDER = ["three", "four", "five"];

/** Highest rarity present in a batch — drives the single shared streak colour. */
export function bestRarity(keys) {
  let best = "three";
  for (const k of keys) {
    if (RARITY_ORDER.indexOf(k) > RARITY_ORDER.indexOf(best)) best = k;
  }
  return best;
}

// ── Tuning ──────────────────────────────────────────────────────────────────
export const DEFAULT_RATES = { five: 3, four: 12, three: 85 }; // percent

// 5-star hard pity. At 3% the expected pull count is ~20, so 30 is a ceiling
// that fires for roughly 40% of 5-stars rather than being the usual source.
export const PITY_FIVE = 30;

// 4-star floor — backs the "every 10 wishes guarantees a 4-star or better"
// promise on the banner card. Without it a x10 is all-3-star ~20% of the time.
export const PITY_FOUR = 10;

// Valid pull sizes. x10 is one animation with ten stars, never ten animations.
export const PULL_SIZES = [1, 10];

// ── Animation timing ────────────────────────────────────────────────────────
// The reveal: a treasure chest that wiggles, bursts, reveals each prize in turn,
// then summarises. Every number below is the mockup approved on 2026-11-30
// (E:/.../Resource/Animation/gacha-reveal-mockup). Change the mockup first.
//
// The HOLDS are the drama, not the motion. Lifted from the check-requester's
// die decel (cr-api.js), whose `staggerMs` is commented `hold: "is this it?"` —
// each pause has to feel like it might be the last one.
export const FX_CLIP_BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Animation/pixelfx/gacha/";

export const FX = {
  // ── intro ──
  DARKEN:       320,
  CHEST_IN:     620,   // chest drops in
  LAND_AT:      .62,   // ...and hits the floor this far through it
  CHEST_SETTLE: 260,
  CHEST_SCALE:  3,     // whole multiple of the 104 px sprite
  WIGGLE:       380,   // one shake
  NUDGE:        300,   // a fake-out twitch — shorter than a real shake
  HOLDS:        [620, 780, 900],  // after wiggle 1, 2, 3 — escalating
  // per shake: room glow, light leaking from the lid, motes pulled in on the hold
  SHAKE_TINT:   [.22, .34, .48],
  SEAM:         [.4, .7, 1],
  MOTES:        [8, 16, 28],
  CAM_PUSH:     .04,   // camera creep per shake
  FREEZE:       110,   // 5-star only: the white frame before the lid goes
  BEAM_SCALE:   1.15,
  WHITEOUT:     420,

  // ── reveal ──
  SILHOUETTE_IN: 380,
  PAUSE_FIVE:    280,  // 5-star only: the dark beat before the flash
  FLASH:         180,
  STAR_GAP:       80,
  FIREWORKS: [[420, 330, 0], [1500, 300, 260], [330, 560, 620], [1590, 560, 820]],  // x, y, delay

  // ── summary ──
  SUMMARY_IN:      420,
  SUMMARY_STAGGER:  70,

  // How long the chest will idle waiting for the engine's answer before giving
  // up and clearing the screen. Generous: a x10 does ten grants plus pity and a
  // chat receipt, and a single pull measured ~2s.
  RESULT_TIMEOUT: 20000,
};

// What each rarity buys (3, 4, 5-star). `hold` is a single wish, `holdTen` a x10.
export const FX_TIER = [
  { burstTint: .35, inhale: 130, burst: 520, burstCue: "normal",  burstSparks: 24, burstPower: 620, burstShake: [4, 200],
    revealTint: .15, rays: 0,   pop: 1.9, revealSparks: 10, revealPower: 460, revealCue: "normal",  hold: 750,  holdTen: 560 },
  { burstTint: .5,  inhale: 170, burst: 520, burstCue: "crystal", burstSparks: 48, burstPower: 760, burstShake: [8, 280],
    revealTint: .3,  rays: .28, pop: 2.7, revealSparks: 26, revealPower: 640, revealCue: "crystal", hold: 1000, holdTen: 1000 },
  { burstTint: .7,  inhale: 260, burst: 900, burstCue: "rare",    burstSparks: 96, burstPower: 920, burstShake: [16, 420],
    revealTint: .6,  rays: .5,  pop: 3.6, revealSparks: 60, revealPower: 820, revealCue: "ssr",     hold: 1900, holdTen: 1900 },
];

/**
 * Chance that a roll wiggles ONE more time than its rarity earns.
 *
 * Without this the tell is fully readable after a handful of pulls — "one
 * wiggle, nothing good" — and the anticipation dies at the first shake instead
 * of at the burst. Same trick as the check-requester's `pickIntense`, which
 * spends 8% of its rolls on drama the outcome did not justify.
 *
 * It only ever OVER-promises. Under-promising would waste the payoff: a 5-star
 * that shook once would land as a shrug instead of a shock.
 */
export const FAKEOUT_CHANCE = 0.10;

export const log  = (...a) => console.log(GACHA.TAG, ...a);
export const warn = (...a) => console.warn(GACHA.TAG, ...a);
