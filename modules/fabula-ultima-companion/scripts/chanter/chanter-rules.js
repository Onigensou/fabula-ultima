/**
 * Chanter (High Fantasy Atlas p.137-139) — the verse rules, pure (no world writes).
 * ---------------------------------------------------------------------------
 * A verse = volume × key × tone. The singer's KNOWN keys and tones live on the character sheet's Chanter tab
 * (system.props.chanter_key_list / chanter_tone_list, CSB dynamic tables), so a custom key (Cradle's "Hope") is a
 * key like any other. Plan page r1/r2 (approved 2026-12-14): key table = themed reading; Medium = allies only (not
 * the singer); odd combos allowed with a warning; durations "until the start of your next turn" = the engine's
 * default applier lifetime ("" + 1 round, ticked at the singer's turn start).
 */
export const NS = "fabula-ultima-companion";

// Book keys (themed reading of the p.138 table, decision ch-keys).
export const BOOK_KEYS = Object.freeze({
  flame:    { name: "Flame",    type: "fire",     status: "shaken", attr: "MIG", rec: "hp", col: "#e8603c" },
  frost:    { name: "Frost",    type: "ice",      status: "weak",   attr: "INS", rec: "mp", col: "#58b6e8" },
  iron:     { name: "Iron",     type: "physical", status: "slow",   attr: "WLP", rec: "mp", col: "#9aa0a8" },
  radiance: { name: "Radiance", type: "light",    status: "shaken", attr: "WLP", rec: "hp", col: "#f2d36b" },
  shadow:   { name: "Shadow",   type: "dark",     status: "dazed",  attr: "DEX", rec: "hp", col: "#8a5cc8" },
  stone:    { name: "Stone",    type: "earth",    status: "weak",   attr: "MIG", rec: "mp", col: "#b08850" },
  thunder:  { name: "Thunder",  type: "bolt",     status: "dazed",  attr: "INS", rec: "hp", col: "#c9b13a" },
  wind:     { name: "Wind",     type: "air",      status: "slow",   attr: "DEX", rec: "mp", col: "#6cc79a" },
});
export const TONES = Object.freeze(["Calm", "Energetic", "Frantic", "Haunting", "Lively", "Menacing", "Solemn"]);
export const VOLUMES = Object.freeze({
  low:    { id: "low",    n: 1, name: "Low",    mp: 10, who: "you or another creature you can see" },
  medium: { id: "medium", n: 2, name: "Medium", mp: 20, who: "every ally" },
  high:   { id: "high",   n: 3, name: "High",   mp: 30, who: "every enemy" },
});
export const TYPES = Object.freeze(["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"]);
// affinity_N slot per damage type (apply-damage-core.js:286-290)
export const AFFINITY_SLOT = Object.freeze({ physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 });
export const ATTR = Object.freeze({
  MIG: { label: "Might", cur: "mig_current" }, DEX: { label: "Dexterity", cur: "dex_current" },
  INS: { label: "Insight", cur: "ins_current" }, WLP: { label: "Willpower", cur: "wlp_current" },
});
const STATUS_LABEL = { weak: "Weak", slow: "Slow", dazed: "Dazed", shaken: "Shaken" };
export const statusLabel = (s) => STATUS_LABEL[String(s ?? "").toLowerCase()] ?? "";
export const Cap = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);

const live = (t) => Object.values(t ?? {}).filter((r) => r && typeof r === "object" && r.$deleted !== true);
const attrCode = (v) => {
  const s = String(v ?? "").trim().toLowerCase();
  if (s.startsWith("mig") || s === "might") return "MIG";
  if (s.startsWith("dex")) return "DEX";
  if (s.startsWith("ins")) return "INS";
  if (s.startsWith("wil") || s.startsWith("wlp")) return "WLP";
  return "";
};
const recCode = (v) => { const s = String(v ?? "").trim().toLowerCase(); return s.startsWith("m") ? "mp" : s.startsWith("h") ? "hp" : ""; };
const typeCode = (v) => { const s = String(v ?? "").trim().toLowerCase(); return TYPES.includes(s) ? s : ""; };
const statusCode = (v) => { const s = String(v ?? "").trim().toLowerCase(); return STATUS_LABEL[s] ? s : ""; };

/** The singer's known keys: the sheet's key rows, a book key's blank cells filled from the book. */
export function keysOf(actor) {
  const out = [];
  for (const r of live(actor?.system?.props?.chanter_key_list)) {
    const name = String(r.chanter_key_name ?? "").trim();
    if (!name) continue;
    const book = BOOK_KEYS[name.toLowerCase()] ?? null;
    const k = {
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name,
      type: typeCode(r.chanter_key_type) || book?.type || "physical",
      status: statusCode(r.chanter_key_status_effect) || book?.status || "shaken",
      attr: attrCode(r.chanter_key_attribute) || book?.attr || "WLP",
      rec: recCode(r.chanter_key_recovery) || book?.rec || "hp",
      custom: !book, col: book?.col ?? "#e07ab8",
    };
    if (!out.some((x) => x.id === k.id)) out.push(k);
  }
  return out;
}
/** The singer's known tones (book names only; the sheet row's text is display). */
export function tonesOf(actor) {
  const out = [];
  for (const r of live(actor?.system?.props?.chanter_tone_list)) {
    const n = String(r.chanter_tone_name ?? "").trim().toLowerCase();
    const t = TONES.find((x) => x.toLowerCase() === n);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Magichant SL (0 = no Magichant). */
export function magichantSl(actor) {
  const it = (actor?.items?.contents ?? [...(actor?.items ?? [])]).find((i) => i.name === "Magichant");
  return it ? Math.max(1, Number(it.system?.props?.level) || 1) : 0;
}
/** "When you first acquire this Skill, you learn ... one key and one tone. Whenever you acquire this Skill again, you
 *  may learn one key or one tone": known = SL + 1 at most. Owed picks are made on the Songbook page. */
export function learnState(actor) {
  const sl = magichantSl(actor);
  const keys = keysOf(actor), tones = tonesOf(actor);
  const owedTotal = sl ? Math.max(0, sl + 1 - keys.length - tones.length) : 0;
  return {
    sl, keys, tones, owedTotal,
    // the first take must give one of EACH
    needKey: sl > 0 && keys.length === 0, needTone: sl > 0 && tones.length === 0,
  };
}

/** The singer's current die sizes and bonus tier. */
export function dieOf(actor, attr = "WLP") {
  const v = Number(actor?.system?.props?.[ATTR[attr]?.cur ?? "wlp_current"]) || 6;
  return Math.max(6, Math.min(12, v));
}
export function levelBonus(actor) {
  const lv = Number(actor?.system?.props?.level) || 1;
  return lv >= 40 ? 20 : lv >= 20 ? 10 : 0;
}
export const calmAmount = (actor) => 10 + 2 * dieOf(actor) + levelBonus(actor);
export const franticAmount = (actor) => 2 * dieOf(actor) + levelBonus(actor);

/** Theme Song: { name, key, track } (actor flag chanter.theme, else the sheet's `theme` prop = key name). */
export function themeOf(actor) {
  if (!actor?.items?.some?.((i) => i.name === "Theme Song")) return null;
  const f = actor?.flags?.[NS]?.chanter?.theme ?? null;
  const key = String(f?.key ?? actor?.system?.props?.theme ?? "").trim();
  if (!key) return { name: String(f?.name ?? "").trim() || "Theme Song", key: "", track: String(f?.track ?? "").trim() };
  return { name: String(f?.name ?? "").trim() || "Theme Song", key, track: String(f?.track ?? "").trim() };
}
/** The AE that marks a theme song playing (on its singer). */
export const THEME_AE = "Now Playing";
export function playingTheme(actor) {
  const e = (actor?.effects?.contents ?? [...(actor?.effects ?? [])]).find((x) => !x.disabled && x.name === THEME_AE);
  return e ? { key: String(e.flags?.[NS]?.chanterThemeKey ?? ""), type: String(e.flags?.[NS]?.chanterThemeType ?? ""), name: String(e.flags?.[NS]?.chanterThemeName ?? "") } : null;
}

/**
 * MP cost: volume base; halved when any singer on the singer's side is playing a theme song in THIS key ("applies to
 * you and to any of your allies who are able to sing verses"); Power Chord paid in MP doubles it.
 * @param {object} o { volume, keyName, chord: "none"|"mp"|"fp", themeKeys: [names of themes playing on my side] }
 */
export function verseCost({ volume, keyName, chord = "none", themeKeys = [] } = {}) {
  const v = VOLUMES[volume];
  if (!v) return { mp: 0, fp: 0, half: false };
  const half = themeKeys.some((k) => String(k).toLowerCase() === String(keyName ?? "").toLowerCase());
  let mp = half ? Math.floor(v.mp / 2) : v.mp;
  if (chord === "mp" && volume !== "low") mp *= 2;
  return { mp, fp: chord === "fp" && volume !== "low" ? 1 : 0, half, base: v.mp };
}

/**
 * Power Chord is one On/Off toggle in the composer (user 2026-12-18, option a): On pays by doubling the MP; when the
 * singer can't afford the doubled MP but holds a Fabula Point, it pays 1 FP instead. → "none" | "mp" | "fp".
 */
export function chordPay({ on = false, volume, keyName, themeKeys = [], mp = 0, fp = 0 } = {}) {
  if (!on || volume === "low" || !VOLUMES[volume]) return "none";
  const dbl = verseCost({ volume, keyName, chord: "mp", themeKeys });
  if (mp >= dbl.mp) return "mp";
  return fp >= 1 ? "fp" : "mp";
}

/** Odd combo warning (decision ch-odd: allowed, with a red line). */
export function oddWarning(volume, tone) {
  const hurts = tone === "Frantic" || tone === "Haunting" || tone === "Menacing";
  const helps = tone === "Calm" || tone === "Lively" || tone === "Solemn" || tone === "Energetic";
  if (volume === "medium" && hurts) return "This verse hits your allies.";
  if (volume === "high" && helps) return "This verse helps your enemies.";
  return "";
}

/** What the verse does, in one short line (composer preview, card, log). */
export function describeVerse(actor, { volume, key, tone } = {}) {
  if (!key || !tone) return "";
  const t = Cap(key.type);
  switch (tone) {
    case "Calm": return `Recover ${calmAmount(actor)} ${key.rec.toUpperCase()}${key.rec === "mp" ? " (not you)" : ""}.`;
    case "Energetic": return `A Check with ${ATTR[key.attr].label} that moves a Clock fills 1 more section.`;
    case "Frantic": return `${franticAmount(actor)} ${key.type} damage.`;
    case "Haunting": return `${statusLabel(key.status)}, and lose Resistance to ${key.type}.`;
    case "Lively": return `${ATTR[key.attr].label} one die size higher.`;
    case "Menacing": return `The next damage they suffer becomes ${key.type}.`;
    case "Solemn": return `Recover from ${statusLabel(key.status)}; Resistance to ${key.type}.`;
  }
  return t;
}

// ── Runtime AE templates (skill-effects resolveAeTemplate step 0: ctx.runtimeAeTemplates) ─────────────
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const BRD = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/11_BRD/`;
export const ICON = Object.freeze({
  Calm: `${BRD}the_warden's_paean.png`, Energetic: `${BRD}battle_voice.png`, Frantic: `${BRD}apex_arrow.png`,
  Haunting: `${BRD}foe_requiem.png`, Lively: `${BRD}enhanced_troubadour.png`, Menacing: `${BRD}Heartbreak_Shot.png`,
  Solemn: `${BRD}misery's_end.png`, chord: `${BRD}the_wanderer's_minuet.png`, theme: `${BRD}nature's_minne.png`,
  resonance: `${BRD}iron_jaws.png`, vibrato: `${BRD}radiant_finale.png`, magichant: `${BRD}troubadour.png`,
  resist: `${FORGE}Buff%20Icon/DEFENSE%20UP.png`, unresist: `${FORGE}Buff%20Icon/DEF%20DOWN.png`,
});
const DUR = { combat: null, rounds: 1, seconds: null, startRound: null, startTime: null, startTurn: null, turns: null };
const tpl = (name, img, changes, flags, tags = ["buff"]) => ({
  name, img, transfer: false, disabled: false, changes, duration: { ...DUR }, statuses: [], system: { tags },
  description: "", flags: { [NS]: { charges: 1, chargesMax: 1, chanterVerse: true, ...flags } },
});
export const NAMES = Object.freeze({
  energetic: (attr) => `Energetic (${ATTR[attr].label})`,
  lively: (attr) => `Lively (${ATTR[attr].label})`,
  menacing: (type) => `Menacing (${Cap(type)})`,
  unresist: (type) => `Unresisted (${Cap(type)})`,
  resist: (type) => `Resist (${Cap(type)})`,
  barrier: "Sound Barrier", chord: "Power Chord", sung: "Verse Sung",
});
export function templatesFor(key) {
  const T = key.type, A = key.attr, slot = AFFINITY_SLOT[T];
  const out = {};
  out[NAMES.energetic(A)] = tpl(NAMES.energetic(A), ICON.Energetic, [], { category: "buff", energeticAttr: A });
  out[NAMES.lively(A)] = tpl(NAMES.lively(A), ICON.Lively, [{ key: ATTR[A].cur, mode: 2, priority: 20, value: "2" }], { category: "buff" });
  out[NAMES.menacing(T)] = tpl(NAMES.menacing(T), ICON.Menacing,
    [{ key: `flags.${NS}.menacing_element`, mode: 5, priority: 20, value: T }],
    { category: "debuff",
      // the first damage it suffers uses it up
      reactionConfig: {
        reaction_config_table: { 0: { $deleted: false, reaction_effect_ref: "men_used", reaction_trigger: "creature_takes_damage", reaction_passive_mode: "force", reaction_source: "self" } },
        effect_table: { 0: { $deleted: false, effect_label: "men_used", effect_kind: "remove_ae", ae_template_ref: NAMES.menacing(T), count: "all", target_ref: "self" } },
      } }, ["debuff"]);
  if (slot) {
    out[NAMES.unresist(T)] = tpl(NAMES.unresist(T), ICON.unresist, [{ key: `affinity_${slot}`, mode: 5, priority: 30, value: 'aeAffinityStrip("RS")' }], { category: "debuff" }, ["debuff"]);
    out[NAMES.resist(T)] = tpl(NAMES.resist(T), ICON.resist, [{ key: `affinity_${slot}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }], { category: "buff" });
  }
  out[NAMES.chord] = tpl(NAMES.chord, ICON.chord, [], { category: "buff", doublesCritAccuracy: true });
  out[NAMES.barrier] = tpl(NAMES.barrier, null, [{ key: "damage_receiving_mod_physical", mode: 2, priority: 1, value: "SL_SOUND_BARRIER" }], { category: "buff" });
  // one verse per turn; gone at the singer's next turn start (Theme Song's turn-end check reads it first)
  out[NAMES.sung] = tpl(NAMES.sung, ICON.magichant, [], { category: "marker", hidden: true, uncleansable: true, lifetimeMode: "target_turn_start" }, []);
  return out;
}

/** Rows for the verse's own effect on `action_targets` (the caller fills them). */
export const UNTIL_MY_NEXT_TURN = { ae_lifetime_mode: "", ae_duration_rounds: "1", ae_duplicate_mode: "replace" };
export function toneRows(actor, key, tone) {
  const T = "action_targets";
  switch (tone) {
    case "Calm": return [{ effect_label: "vx_calm", effect_kind: "grant", grant_resource: key.rec, grant_amount: String(calmAmount(actor)), target_ref: T }];
    case "Energetic": return [{ effect_label: "vx_energetic", effect_kind: "apply_ae", ae_template_ref: NAMES.energetic(key.attr), ...UNTIL_MY_NEXT_TURN, target_ref: T }];
    case "Frantic": return [{ effect_label: "vx_frantic", effect_kind: "deal_damage", damage_amount: String(franticAmount(actor)), damage_element: key.type, damage_cause: "damage", target_ref: T }];
    case "Haunting": return [
      { effect_label: "vx_haunt", effect_kind: "apply_ae", ae_template_ref: statusLabel(key.status), target_ref: T },
      ...(AFFINITY_SLOT[key.type] ? [{ effect_label: "vx_unresist", effect_kind: "apply_ae", ae_template_ref: NAMES.unresist(key.type), ...UNTIL_MY_NEXT_TURN, target_ref: T }] : []),
    ];
    case "Lively": return [{ effect_label: "vx_lively", effect_kind: "apply_ae", ae_template_ref: NAMES.lively(key.attr), ...UNTIL_MY_NEXT_TURN, target_ref: T }];
    case "Menacing": return [{ effect_label: "vx_menacing", effect_kind: "apply_ae", ae_template_ref: NAMES.menacing(key.type), ...UNTIL_MY_NEXT_TURN, target_ref: T }];
    case "Solemn": return [
      { effect_label: "vx_cure", effect_kind: "remove_ae", ae_template_ref: statusLabel(key.status), count: "all", target_ref: T },
      ...(AFFINITY_SLOT[key.type] ? [{ effect_label: "vx_resist", effect_kind: "apply_ae", ae_template_ref: NAMES.resist(key.type), ...UNTIL_MY_NEXT_TURN, target_ref: T }] : []),
    ];
  }
  return [];
}

/** A computer-made verse (sim / headless): the first known key + a tone that fits the volume. */
export function autoVerse(spec) {
  const forced = globalThis.__FU_CHANTER_TEST_VERSE;
  if (forced) return JSON.parse(JSON.stringify(forced));
  const keys = spec?.keys ?? [], tones = spec?.tones ?? [];
  if (!keys.length || !tones.length) return null;
  const pickTone = (pref) => pref.find((t) => tones.includes(t)) ?? null;
  const offense = pickTone(["Frantic", "Haunting", "Menacing"]);
  if (offense && (spec.mp ?? 0) >= 30) return { volume: "high", key: keys[0].name, tone: offense, chord: "none" };
  const support = pickTone(["Calm", "Lively", "Solemn", "Energetic"]);
  if (support && (spec.mp ?? 0) >= 10) return { volume: "low", key: keys[0].name, tone: support, chord: "none" };
  if (offense && (spec.mp ?? 0) >= 10) return { volume: "low", key: keys[0].name, tone: offense, chord: "none" };
  return null;
}
