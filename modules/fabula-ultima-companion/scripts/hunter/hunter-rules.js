/**
 * Hunter (Low Fantasy Atlas, p.87-93) — pure rules. No Foundry calls; unit-tested (hunter-rules.test.mjs).
 * Plan page WPgviRWzzYxhiWC2wKH3uh (Dark/Low classes), every decision = the approved pick:
 *   hn-trigger a (traps spring at deploy), hn-facet a (two of the new tier's three), hn-throw a (only the stored trap),
 *   hn-lock a (until the Hunter's next turn start), hn-fatal a (+5 only when Vital Strike fires), hn-moth a (Set Trap SL),
 *   hn-snare a (lose one action), hn-pursuit a (IP only), hn-lockon-scope acc (Accuracy Checks only),
 *   hn-mirror-multi once, hn-throw-pick bd, hn-stored yes (survives sessions), hn-track-list beast (+ GM free text).
 */
export const NS = "fabula-ultima-companion";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const icon = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");

/**
 * The 15 traps (world names end in "Trap"; same tiers and IP as the atlas). `icon` = the approved Forge Skill Icon
 * (r2.js TRAP_PICK → research/trapicons.json). `fx` = the effect in game keywords (HUD / class page).
 */
export const TRAPS = Object.freeze([
  { key: "tripwire",  name: "Tripwire Trap",        tier: 1, take: "hn_tripwire",  fx: "【HR + 10】 physical",                    icon: icon("Skill Icon/Tree of Savior/Archer/icon_arch_punjistake.png") },
  { key: "siren",     name: "Siren Trap",           tier: 1, take: "hn_siren",     fx: "Dazed",                                   icon: icon("Skill Icon/FFXIVIcons Battle(PvE)/BLU/whistle.png") },
  { key: "smoke",     name: "Smoke bomb Trap",      tier: 1, take: "hn_smoke",     fx: "−2 Accuracy for a round",                 icon: icon("Skill Icon/Tree of Savior/Archer/icon_arch_smokegrenade.png") },
  { key: "snare",     name: "Snare Net Trap",       tier: 2, take: "hn_snare",     fx: "loses an action · flying: Grounded, 【HR + 10】 physical", icon: icon("Skill Icon/Tree of Savior/Swordsman/icon_warri_throwingfishingnet.png") },
  { key: "blind",     name: "Blinding Powder Trap", tier: 2, take: "hn_blind",     fx: "Dazed + Slow",                            icon: icon("Skill Icon/Tree of Savior/Swordsman/icon_warri_dustdevil.png") },
  { key: "mocking",   name: "Mocking Trap",         tier: 2, take: "hn_mocking",   fx: "Enraged",                                 icon: icon("Skill Icon/Elsword/Elesis/Provoke.png") },
  { key: "dart",      name: "Poison Dart Trap",     tier: 3, take: "hn_dart",      fx: "【HR + 10】 poison + Poisoned",            icon: icon("Skill Icon/FFXIVIcons Battle(PvE)/BLU/1000_Needles.png") },
  { key: "snap",      name: "Snap Out Trap",        tier: 3, take: "hn_snap",      fx: "【HR + 10】 bolt + −2 Accuracy for a round", icon: icon("Skill Icon/CLOSERS/Tina/Thunderbolt.webp") },
  { key: "sting",     name: "Sting Thing Trap",     tier: 3, take: "hn_sting",     fx: "【HR + 15】 physical, bolt or poison",      icon: icon("Skill Icon/CLOSERS/Violet/Stinger.webp") },
  { key: "bear",      name: "Bear Trap",            tier: 4, take: "hn_bear",      fx: "【HR + 20】 physical + Slow",               icon: icon("Skill Icon/FFXIVIcons Battle(PvE)/08_DRG/fang_and_claw.png") },
  { key: "moth",      name: "Moth Trap",            tier: 4, take: "hn_moth",      fx: "【HR + 15】 light + −SL Accuracy for a round", icon: icon("Skill Icon/Tree of Savior/Swordsman/icon_warri_butterfly.png") },
  { key: "fly",       name: "Fly Trap",             tier: 4, take: "hn_fly",       fx: "loses an action + Slow · flying: Grounded, 【HR + 10】 physical", icon: icon("Skill Icon/Elsword/Ara/ChainField.png") },
  { key: "explosive", name: "Explosive Trap",       tier: 5, take: "hn_explosive", fx: "【HR + 25】 fire",                          icon: icon("Skill Icon/Elsword/Rena/Explosiontrap.png") },
  { key: "venom",     name: "Venomous Cloud Trap",  tier: 5, take: "hn_venom",     fx: "【HR + 20】 poison + Poisoned",            icon: icon("Skill Icon/FFXIVIcons Battle(PvE)/05_SCH/miasma.png") },
  { key: "mirror",    name: "Soul Mirror Trap",     tier: 5, take: "hn_mirror",    fx: "its next offensive spell hits itself",    icon: icon("Skill Icon/Elsword/Ara/Reflect.png") },
]);
const BY_NAME = new Map(TRAPS.map((t) => [t.name.toLowerCase(), t]));
const BY_KEY = new Map(TRAPS.map((t) => [t.key, t]));
export const trapByName = (n) => BY_NAME.get(String(n ?? "").trim().toLowerCase()) ?? null;
export const trapByKey = (k) => BY_KEY.get(String(k ?? "").trim().toLowerCase()) ?? null;
export const trapsOfTier = (tier) => TRAPS.filter((t) => t.tier === Number(tier));

/** MP of a trap of `size` creatures (1-3): 5 / 10 / 15. */
export const trapMp = (size) => 5 * Math.max(1, Math.min(3, Math.floor(Number(size) || 1)));
/** IP of a trap: its tier; Master Trapper −1 on tier 2+ (minimum 1). */
export const trapIp = (tier, masterTrapper = false) => Math.max(1, Math.floor(Number(tier) || 1) - (masterTrapper && Number(tier) >= 2 ? 1 : 0));
/** The full price of a trap: { ip, mp }. `noCheck` = Relentless Pursuit (IP only, decision hn-pursuit). */
export function trapCost(tier, size, { masterTrapper = false, noCheck = false } = {}) {
  return { ip: trapIp(tier, masterTrapper), mp: noCheck ? 0 : trapMp(size) };
}

/**
 * Level Up (decision hn-facet "two of the new tier's three"): which traps a NEW Set Trap level may teach.
 * `newLevel` = the Set Trap SL after the spend; returns the tier's traps the Hunter does not hold yet.
 */
export function teachableTraps(newLevel, heldNames = []) {
  const held = new Set((heldNames ?? []).map((n) => String(n).trim().toLowerCase()));
  return trapsOfTier(newLevel).filter((t) => !held.has(t.name.toLowerCase()));
}

/** Lock-On (decision hn-lock): at its end, Weak only if at least one Accuracy Check was made against it and none missed. */
export const lockEndsWeak = (hits, misses) => (Number(hits) || 0) >= 1 && (Number(misses) || 0) === 0;
/** Lock-On's bonus: +2, or +4 with Unerring Focus's 20 MP option. */
export const lockBonus = (focus) => (focus ? 4 : 2);

/** Track: the opposed WLP + INS bonus = SL (+2 with Relentless Pursuit). */
export const trackBonus = (sl, pursuit = false) => Math.max(0, Math.floor(Number(sl) || 0)) + (pursuit ? 2 : 0);
/** Track's contest: the Hunter wins on a strictly higher total (a tie re-rolls in the book; the page re-rolls once, then the prey keeps it). */
export const trackWins = (hunterTotal, preyTotal) => Number(hunterTotal) > Number(preyTotal);

/** A stored trap (Master Trapper): a clean { key, size, at } or null. */
export function normStored(s) {
  if (!s || typeof s !== "object") return null;
  const t = trapByKey(s.key);
  if (!t) return null;
  return { key: t.key, size: Math.max(1, Math.min(3, Math.floor(Number(s.size) || 1))), at: Number(s.at) || 0 };
}
/** A tracked prey: { actorId, name, img, sl, at, pursuit } or null. */
export function normPrey(p) {
  if (!p || typeof p !== "object") return null;
  const name = String(p.name ?? "").trim();
  if (!name) return null;
  return { actorId: String(p.actorId ?? "").trim() || null, name, img: String(p.img ?? "").trim() || null, sl: Math.max(1, Math.floor(Number(p.sl) || 1)), at: Number(p.at) || 0 };
}
/** Does a battle token's actor match the prey? World actor id (unlinked tokens share it) or, for a GM-named prey, the name. */
export function isPrey(prey, { actorId = null, baseActorId = null, name = "" } = {}) {
  const p = normPrey(prey);
  if (!p) return false;
  if (p.actorId && (p.actorId === actorId || p.actorId === baseActorId)) return true;
  const n = String(name ?? "").replace(/\s*\[SIM\]$/, "").replace(/\s+[A-Z]$/, "").trim().toLowerCase();
  return !p.actorId && !!n && n === p.name.toLowerCase();
}
