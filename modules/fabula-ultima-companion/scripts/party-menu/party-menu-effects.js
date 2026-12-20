// Party Menu — the Status view's Active Effect list (data layer).
//
// Three things the raw `actor.appliedEffects` list does not tell a player:
//   - WHERE an effect comes from. Gear and passive skills keep their effects on
//     the item (v12 transfer), so most carry no description of their own; the
//     source item's description stands in.
//   - HOW MUCH it does. Amounts are read by DRY-APPLYING each change through the
//     effect's own (CSB + syntax-extender + conditional-gate patched) `apply()`
//     onto a throwaway copy of the actor, so this can never disagree with what
//     the game applies. Before each change its target key is reset to a neutral
//     value (0 for add, 1 for multiply, ±∞ for upgrade/downgrade), so the result
//     IS the change's own value rather than the post-effect total. Override and
//     custom keys keep their current value: Foundry casts the change to the
//     key's type, and a numeric placeholder turned "RS" into NaN.
//   - HOW LONG it lasts. AELifetime.describe (shared/ae-lifetime.js) — the same
//     markers the rest / scene-sweep / turn-tick machinery acts on.
//
// Same-named effects in the same lifetime group merge into one row (three DEF UP
// from three pieces of gear → "DEF UP +7" with a per-source breakdown). A source
// whose every change is a numeric no-op (the gear template stamps DEF UP and
// MDEF UP on every equippable, worth +0 on most) is inactive: it drops out of the
// row's total and breakdown, and a row with no active source is listed last.

import { MODULE_ID } from "./party-menu-core.js";
import { itemType } from "./party-menu-inventory.js";

const NS = MODULE_ID;
const GEAR_TEMPLATE = "ZoiV53VaLzeRsEps";
const GEAR_TYPES = new Set(["weapon", "armor", "shield", "accessory"]);
const MODES = CONST.ACTIVE_EFFECT_MODES;

const str = (v) => String(v ?? "").trim();
// Authored text only: an empty editor leaves "<p></p>", which is not a description.
const textOf = (html) => (str(html).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() ? str(html) : "");
const ELEMENTS = ["Physical", "Air", "Bolt", "Dark", "Earth", "Fire", "Ice", "Light", "Poison"];
const AFFINITY = { RS: "Resistant", VU: "Vulnerable", IM: "Immune", AB: "Absorbs", NA: "Normal" };

const KEY_LABEL = {
  bonus_defense: "DEF", bonus_magic_defense: "M.DEF", defense: "DEF", magic_defense: "M.DEF",
  base_defense: "Base DEF", base_magic_defense: "Base M.DEF",
  override_defense: "DEF", override_magic_defense: "M.DEF",
  max_hp: "Max HP", max_mp: "Max MP", max_ip: "Max IP",
  dex_current: "DEX", ins_current: "INS", mig_current: "MIG", wlp_current: "WLP",
  bonus_dex: "DEX", bonus_ins: "INS", bonus_mig: "MIG", bonus_wlp: "WLP",
  override_dex: "DEX", override_ins: "INS", override_mig: "MIG", override_wlp: "WLP",
  check_mod_all: "All checks", check_mod_accuracy: "Accuracy", check_mod_magic: "Magic checks",
  check_mod_ranged: "Ranged checks", check_mod_dex: "DEX checks", bonus_check: "Checks",
  extra_damage_mod_all: "Damage", extra_damage_mod_item: "Item damage",
  item_restore_mod: "Item healing", ip_reduction_value: "IP cost", enmity: "Enmity",
  bonus_hp: "Bonus HP", bonus_mp: "Bonus MP", bonus_ip: "Bonus IP",
  override_attack_damage_type: "Attack damage type", override_damage_type: "Damage type",
  override_all_damage_type: "All damage type",
  cannot_target_uuids: "Can't target", must_include_applier: "Must include caster in",
  can_target_flying_with: "Hits flyers with",
  disable_action: "Can't use", enable_action_only: "Can only use",
  cast_speed: "Cast Speed", cast_focus: "Focus",   // Cast X (cast-x-rules.js)
  // Recovery received (Bleed, Wither, Vitality Up, King's Castle; False Idol), 2026-11-28.
  heal_receiving_mod_all: "Healing received", heal_receiving_flat_all: "Healing received",
  mp_receiving_mod_all: "MP gained", mp_receiving_flat_all: "MP gained",
  heal_reversed_all: "Healing hurts", mp_reversed_all: "MP gain hurts", species_override: "Species",
};

const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const bareKey = (key) => String(key ?? "").replace(/^target\./, "").replace(/^system\.props\./, "").replace(/^props\./, "")
  .replace(`flags.${NS}.`, "");

export function keyLabel(key) {
  const k = bareKey(key);
  if (KEY_LABEL[k]) return KEY_LABEL[k];
  const aff = /^affinity_(\d)$/.exec(k);
  if (aff) return `${ELEMENTS[Number(aff[1]) - 1] ?? "?"} affinity`;
  const cond = /^condition_(\w+)$/.exec(k);
  if (cond) return cond[1][0].toUpperCase() + cond[1].slice(1);
  const dmg = /^extra_damage_mod_(\w+)$/.exec(k);
  if (dmg) return `${dmg[1][0].toUpperCase()}${dmg[1].slice(1)} damage`;
  // Per-weapon-category Accuracy (resolveAccuracyParts weaponKey, 2026-12-07): Reloaded, Valkyrie Circlet.
  const wacc = /^check_mod_weapon_(\w+)$/.exec(k);
  if (wacc) return `${wacc[1][0].toUpperCase()}${wacc[1].slice(1)} Accuracy`;
  const chk = /^check_mod_(\w+)$/.exec(k);
  if (chk) return `${["dex", "ins", "mig", "wlp"].includes(chk[1]) ? chk[1].toUpperCase() : chk[1][0].toUpperCase() + chk[1].slice(1)} checks`;
  const red = /^damage_receiving_mod_(\w+)$/.exec(k);
  if (red) return `${cap(red[1] === "range" ? "ranged" : red[1])} damage taken`;
  // % families (shared/stat-rules.js): "Damage +10%", "Fire damage +10%", "Dmg taken −25%".
  const outPct = /^damage_outgoing_percentage_(\w+)$/.exec(k);
  if (outPct) return outPct[1] === "all" ? "Damage" : `${cap(outPct[1])} damage`;
  const redPct = /^damage_receiving_percentage_(\w+)$/.exec(k);
  if (redPct) return redPct[1] === "all" ? "Damage taken" : `${cap(redPct[1] === "range" ? "ranged" : redPct[1])} damage taken`;
  const taken = /^damage_taken_increased_(\w+)$/.exec(k);
  if (taken) return `${taken[1][0].toUpperCase()}${taken[1].slice(1)} damage taken`;
  const sl = /^skill_level_bonus_(\w+)$/.exec(k);
  if (sl) return `${sl[1].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} SL`;
  return k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Hp|Mp|Ip|Def|Mdef|Sl|Dex|Ins|Mig|Wlp)\b/g, (w) => w.toUpperCase());
}

// ── presentation ──────────────────────────────────────────────────────────────
// Stat first, then the change ("DEF +7"), the way FF menus write it. The card
// gets the full line; the list gets a chip { k, v, bad, el, grade } short enough
// to sit beside the effect name: element-typed stats drop the element word for
// its icon, and affinities/immunities use the same RS/VU/IM/AB badge as the
// Affinities strip. `bad` marks a penalty (shown red).

const ELEMENT_KEYS = new Set(ELEMENTS.map((e) => e.toLowerCase()));
const CHIP_LABEL = {
  check_mod_all: "All checks", extra_damage_mod_all: "Damage", extra_damage_mod_item: "Item damage",
  item_restore_mod: "Item healing", ip_reduction_value: "IP cost", damage_receiving_mod_all: "Dmg taken",
  bonus_hp: "HP", bonus_mp: "MP", bonus_ip: "IP",
  heal_receiving_mod_all: "Healing", heal_receiving_flat_all: "Healing", mp_receiving_mod_all: "MP gain", mp_receiving_flat_all: "MP gain",
  override_attack_damage_type: "Attack type", override_damage_type: "Damage type", override_all_damage_type: "Damage type",
};

function elementOf(k) {
  const aff = /^affinity_(\d)$/.exec(k);
  if (aff) return ELEMENTS[Number(aff[1]) - 1]?.toLowerCase() ?? null;
  const m = /_([a-z]+)$/.exec(k);
  return m && ELEMENT_KEYS.has(m[1]) && /^(extra_damage_mod|damage_receiving_mod|damage_taken_increased|damage_outgoing_percentage|damage_receiving_percentage)_/.test(k) ? m[1] : null;
}

function chipLabel(k, label) {
  if (/^affinity_\d$/.test(k)) return "";
  if (/^(extra_damage_mod|damage_outgoing_percentage)_/.test(k) && (elementOf(k) || /_all$/.test(k))) return "Damage";
  if (/^(damage_receiving_mod|damage_taken_increased|damage_receiving_percentage)_/.test(k)) return "Dmg taken";
  return CHIP_LABEL[k] ?? label;
}

const fmtNum = (x) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100));
const signed = (x) => `${x < 0 ? "−" : "+"}${fmtNum(Math.abs(x))}`;

/** { text, chip } for one change. `n` is the numeric value (or null), `shown` the display text otherwise. */
function present(key, mode, n, shown) {
  const k = bareKey(key);
  const label = keyLabel(key);
  const el = elementOf(k);
  const ck = chipLabel(k, label);
  const graded = /^(affinity_\d|condition_\w+)$/.test(k);
  // A reduction is shown as the minus it is ("Dmg taken −4", "IP cost −1"); for
  // these and for "damage taken increased" a bigger shown number is the bad one.
  const reduces = /^damage_receiving_(mod|percentage)_/.test(k) || k === "ip_reduction_value";
  const worse = /^damage_taken_increased_/.test(k);
  const pct = /^damage_(outgoing|receiving)_percentage_/.test(k) ? "%" : "";
  // Recovery received as a fraction (Bleed / Wither: −0.5) reads as the multiplier it is:
  // "Healing ×½" (approved status checklist 2026-11-28).
  if (mode === MODES.ADD && n != null && /^(heal|mp)_receiving_mod_all$/.test(k)) {
    const m = Math.max(0, 1 + n), v = m === 0.5 ? "×½" : `×${fmtNum(m)}`;
    return { text: `${label} ${v}`, chip: { k: ck, v, bad: m < 1, el } };
  }
  // A recovery that becomes a loss (False Idol), and the Zombie status's species stamp
  // (UNDEAD: an HP heal lands as damage, skill-formulas.js isHealReversedActor).
  if (/^(heal|mp)_reversed_all$/.test(k) && (n ?? 0) > 0) return { text: label, chip: { k: label, v: "", bad: true, el } };
  if (k === "species_override") {
    const sp = String(shown ?? "").trim();
    if (/^undead$/i.test(sp)) return { text: "Undead: healing hurts", chip: { k: "Healing hurts", v: "", bad: true, el } };
    const nice = sp ? sp[0].toUpperCase() + sp.slice(1).toLowerCase() : "?";
    return { text: `Species: ${nice}`, chip: { k: "Species", v: nice, el } };
  }
  if (mode === MODES.ADD && n != null) {
    const v = reduces ? -n : n;
    const bad = reduces || worse ? v > 0 : v < 0;
    return { text: `${label} ${signed(v)}${pct}`, chip: { k: ck, v: `${signed(v)}${pct}`, bad, el } };
  }
  // Max HP / MP %: authored as ×1.10, read as the +10% it is (stat-rules.js rule 1).
  if (mode === MODES.MULTIPLY && n != null && (k === "max_hp" || k === "max_mp")) {
    const p = Math.round((n - 1) * 1000) / 10;
    return { text: `${label} ${signed(p)}%`, chip: { k: ck, v: `${signed(p)}%`, bad: p < 0, el } };
  }
  if (mode === MODES.MULTIPLY && n != null) return { text: `${label} ×${fmtNum(n)}`, chip: { k: ck, v: `×${fmtNum(n)}`, el } };
  if (mode === MODES.UPGRADE && n != null) return { text: `${label} at least ${fmtNum(n)}`, chip: { k: ck, v: fmtNum(n), el } };
  if (mode === MODES.DOWNGRADE && n != null) return { text: `${label} at most ${fmtNum(n)}`, chip: { k: ck, v: `≤ ${fmtNum(n)}`, el } };
  if (graded) {
    const g = String(shown ?? "").toUpperCase();
    return { text: `${label}: ${AFFINITY[g] ?? g}`, chip: { k: el ? "" : label, grade: g, el, bad: g === "VU" } };
  }
  if (n != null) return { text: `${label} set to ${fmtNum(n)}`, chip: { k: ck, v: fmtNum(n), el } };
  const list = String(shown ?? "").split(",").map((x) => x.trim()).filter(Boolean).join(", ");
  return { text: `${label}: ${list}`, chip: { k: ck, v: list, el } };
}

// ── source ────────────────────────────────────────────────────────────────────

function itemKind(item) {
  if (str(item?.system?.template) !== GEAR_TEMPLATE) return "skill";
  return GEAR_TYPES.has(itemType(item)) ? "gear" : "item";
}

function safeUuid(uuid) {
  if (!uuid) return null;
  try { return fromUuidSync(uuid) ?? null; } catch { return null; }
}

/** The document an effect comes from: the hosting item, the skill that applied it, or its origin. */
function sourceOf(eff, actor) {
  const parent = eff.parent;
  if (parent?.documentName === "Item") return describeSource(parent, true);
  const by = eff.flags?.[NS]?.directorAppliedBy;
  const skill = safeUuid(by?.skillUuid);
  if (skill?.documentName === "Item") {
    const s = describeSource(skill, false);
    const caster = safeUuid(by?.reactorActorUuid);
    if (caster && caster.id !== actor.id) s.by = caster.name;
    return s;
  }
  const origin = safeUuid(eff.origin);
  if (origin?.documentName === "Item") return describeSource(origin, false);
  if (origin?.documentName === "Actor" && origin.id !== actor.id) return { name: origin.name, kind: "actor", description: "" };
  return null;
}

function describeSource(item, hosted) {
  return { name: item.name, kind: itemKind(item), img: item.img ?? "", description: textOf(item.system?.props?.description), hosted };
}

// ── amounts (dry apply) ───────────────────────────────────────────────────────

/** The placeholder a key holds during its dry run; `undefined` = keep the current value. */
function neutralFor(mode, current) {
  // A key the actor lacks stays absent: Foundry then takes the change's value as-is
  // (a UUID list stays a string). A text prop — including an empty one — gets "".
  if (mode === MODES.ADD) {
    if (current == null) return undefined;
    return typeof current === "string" && (current.trim() === "" || !Number.isFinite(Number(current))) ? "" : 0;
  }
  if (mode === MODES.MULTIPLY) return 1;
  if (mode === MODES.UPGRADE) return -Infinity;
  if (mode === MODES.DOWNGRADE) return Infinity;
  return undefined;
}

/**
 * CSB's own key resolution, step for step (CustomActiveEffect.apply): a key may
 * be a formula (`extra_damage_mod_${find(...)}$`) and a comma list; `target.` is
 * stripped; bare keys live under system.props; and when the actor has no such
 * prop CSB falls back to the ORIGINAL key, untrimmed and still `target.`-prefixed.
 */
function resolvedKeys(eff, sandbox, rawKey) {
  let keys = [String(rawKey ?? "")];
  if (keys[0].includes("${") && globalThis.ComputablePhrase && eff.parent?.system?.props) {
    try {
      const props = { ...eff.parent.system.props, target: sandbox.system.props };
      keys = String(ComputablePhrase.computeMessageStatic(keys[0], props, {
        source: `activeEffect.${eff.name}.key`, triggerEntity: eff.parent.templateSystem,
      }).result).split(",");
    } catch { /* leave the raw key: apply() will throw and the amount reads as unknown */ }
  }
  return keys.map((key) => {
    const k = key.startsWith("target.") ? key.slice(7) : key;
    const full = k.startsWith("props") ? `system.${k}` : k.startsWith("system") ? k : `system.props.${k}`;
    return foundry.utils.getProperty(sandbox, full) === undefined ? key : full;
  });
}

/**
 * A throwaway stand-in for the actor. CSB's actor `system` is a DataModel, and
 * foundry.utils.deepClone hands a non-plain object back UNCHANGED — cloning
 * `actor.system` would write straight into the live prepared actor. Only plain
 * props / flags are copied, and the stand-in's `system` is a plain object, which
 * also routes Foundry's apply() through its legacy (setProperty) path.
 */
function sandboxOf(actor) {
  return {
    id: actor.id, uuid: actor.uuid, name: actor.name, type: actor.type,
    schema: actor.schema,
    system: { props: foundry.utils.deepClone({ ...(actor.system?.props ?? {}) }) },
    flags: foundry.utils.deepClone({ ...(actor.flags ?? {}) }),
  };
}

/**
 * One change's own value per resolved key, read through the effect's real apply().
 * `ctx` = { actor, sb }: everything a change writes is undone before the next one
 * runs, so it can't skew a later formula. Flat props and the keys we set are put
 * back directly; a write that reaches anything else (a nested path, an object
 * value merged in place, a key we did not predict) throws the stand-in away and
 * the next change gets a fresh copy.
 */
function dryApply(eff, change, ctx) {
  const sb = ctx.sb;
  const keys = resolvedKeys(eff, sb, change.key);
  const propsBefore = { ...sb.system.props };
  const had = new Map(keys.map((k) => [k, foundry.utils.getProperty(sb, k)]));
  const neutral = new Map();
  for (const k of keys) {
    const n = neutralFor(change.mode, had.get(k));
    neutral.set(k, n);
    if (n !== undefined) foundry.utils.setProperty(sb, k, n);
  }
  const c = foundry.utils.deepClone(change);
  c.effect = eff;
  c.priority ??= c.mode * 10;
  let res = null;
  try { res = eff.apply(sb, c) ?? {}; } catch { res = null; }
  const out = keys.map((k) => {
    let value;
    if (res && k in res) value = res[k];
    // Custom mode is resolved by hooks; when none answers, the authored literal is what it means.
    else if (res && change.mode === MODES.CUSTOM && !/[$(]/.test(String(change.value ?? ""))) value = change.value;
    else if (res) value = foundry.utils.getProperty(sb, k);
    return { key: k, value, neutral: neutral.get(k), failed: !res };
  });
  const clean = Object.entries(res ?? {}).every(([k, v]) =>
    (v === null || typeof v !== "object") && (/^system\.props\.[^.]+$/.test(k) || had.has(k)));
  if (!clean || !res) { ctx.sb = sandboxOf(ctx.actor); return out; }
  sb.system.props = propsBefore;
  for (const k of keys) if (!k.startsWith("system.props.")) foundry.utils.setProperty(sb, k, had.get(k));
  return out;
}

/**
 * `aeAffinityStep(n)` moves an affinity n rungs from what the bearer has at that
 * point of the pass. A dry run can't reproduce "that point": the conditional gate
 * reads the LIVE actor (the stand-in is not an Actor document), whose affinity
 * already includes this very step, so it would be counted twice. The step itself
 * is what the player needs to know, so it is shown as one.
 */
function affinityStep(change) {
  if (change.mode !== MODES.OVERRIDE) return null;
  const m = /aeAffinityStep\s*\(\s*['"]?([-+]?\d+)['"]?\s*\)/i.exec(String(change.value ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * `aeAffinityBreak(code)`: VU / NA / RS becomes the code, IM / AB is kept. Like a step it
 * depends on the bearer's other effects, which a dry run does not see in full, so the
 * code itself is shown.
 */
function affinityBreak(change) {
  if (change.mode !== MODES.OVERRIDE) return null;
  const m = /aeAffinityBreak\s*\(\s*['"](VU|NA|RS|IM|AB)['"]\s*\)/i.exec(String(change.value ?? ""));
  return m ? m[1].toUpperCase() : null;
}

/** UUIDs ("Actor.abc,Actor.def") read as names. */
function namesFor(raw) {
  const parts = String(raw).split(",").map((x) => x.trim()).filter(Boolean);
  if (!parts.length || !parts.every((x) => /^(Actor|Scene|Item|Compendium|Token)\./.test(x))) return null;
  return parts.map((u) => safeUuid(u)?.name ?? "someone").join(", ");
}

function amountsOf(eff, change, ctx) {
  const step = affinityStep(change);
  if (step != null) {
    const label = keyLabel(change.key);
    const el = elementOf(bareKey(change.key));
    const n = Math.abs(step);
    const word = step < 0 ? "weaker" : "stronger";
    return [{ key: change.key, label, mode: change.mode, active: step !== 0,
      text: `${label}: ${n} step${n === 1 ? "" : "s"} ${word}`,
      chip: { k: el ? "" : label, v: `${n} ${word}`, el, bad: step < 0 } }];
  }
  const broken = affinityBreak(change);
  const reads = broken ? [{ key: change.key, value: broken, failed: false }] : dryApply(eff, change, ctx);
  return reads.map(({ key, value, neutral, failed }) => {
    const label = keyLabel(key);
    if (failed) return { key, label, mode: change.mode, text: `${label}: ?`, chip: { k: label, v: "?" }, active: true };
    const n = typeof value === "number" ? value : Number(value);
    const numeric = value !== "" && value != null && typeof value !== "boolean" && Number.isFinite(n);
    const shown = namesFor(value) ?? str(value);
    // `n` / `raw`: the resolved value, for the Status page's Battle tab totals (Multiply ×1.10 = +10%).
    const base = { key, label, mode: change.mode, n: numeric ? n : null, raw: str(value) };
    switch (change.mode) {
      case MODES.ADD:
        if (!numeric) return { ...base, ...present(key, change.mode, null, shown), active: value != null && str(value) !== "" && !Number.isNaN(value) };
        return { ...base, add: n, ...present(key, change.mode, n), active: n !== 0 };
      case MODES.MULTIPLY:
        return { ...base, ...present(key, change.mode, numeric ? n : null, str(value)), active: !(numeric && n === 1) };
      case MODES.UPGRADE: {
        // Raising a floor to 0 (or nothing) changes nothing: the gear template's
        // `isEquipped ? (isMartial ? base : 0) : 0`.
        const noop = !numeric || n === neutral || n <= 0;
        return { ...base, ...present(key, change.mode, numeric ? n : null, str(value)), active: !noop };
      }
      case MODES.DOWNGRADE: {
        // A cap of 0 is real (Geo Suits: M.DEF 0 while equipped); the "off" value
        // gated rows use is a huge one (`isEquipped ? 0 : 999`).
        const noop = !numeric || n === neutral || n >= 999;
        return { ...base, ...present(key, change.mode, numeric ? n : null, str(value)), active: !noop };
      }
      default: {
        const raw = str(value);
        // Affinity / condition keys take NA|RS|VU|IM|AB. Overriding one to NA is how
        // a gated row says "not now" (`isEquipped ? 'RS' : 'NA'`, aeWhen outside its
        // condition), so NA there is a no-op, not "set to Normal".
        const graded = /^(affinity_\d|condition_\w+)$/.test(bareKey(key));
        const noop = raw === "" || (numeric && n === 0) || (graded && raw === "NA");
        return { ...base, ...present(key, change.mode, graded || !numeric ? null : n, graded ? raw : shown), active: !noop };
      }
    }
  });
}

/** Test seam: the amounts one (possibly unsaved) effect contributes to `actor`. */
export function effectAmounts(eff, actor) {
  const ctx = { actor, sb: sandboxOf(actor) };
  return {
    amounts: (eff.changes ?? []).flatMap((ch) => amountsOf(eff, ch, ctx)),
    marker: isMarker(eff),
  };
}

// ── rows ──────────────────────────────────────────────────────────────────────

const _cache = new Map();   // actor.uuid → { sig, rows }

function isMarker(eff) {
  const f = eff.flags?.[NS] ?? {};
  const statuses = eff.statuses instanceof Set ? eff.statuses.size : (eff.statuses?.length ?? 0);
  return statuses > 0 || !!f.reactionConfig || f.charges != null;
}

const modTime = (d) => d?._stats?.modifiedTime ?? 0;
/** Which effects apply, and when each (and its parent item) last changed. */
function effectsSignature(effects) {
  return effects.map((e) => `${e.uuid}:${modTime(e)}:${modTime(e.parent)}`).join("|");
}

// ── cache key (perf slice A) ───────────────────────────────────────────────────
// The rows are a function of: the applied effects (their changes, flags, parents), the actor's
// props / flags that those effects' formulas READ, and the live effect state. The old key took the
// actor's modifiedTime, so every HP write rebuilt every row (sandbox deepClone + dry apply).
// Now: a changed actor misses ONLY when (a) the effect list/times changed, (b) the actor's flags
// changed, (c) a changed prop is named in an effect's change keys / values / flags (a word match),
// or (d) an effect uses a function we cannot see through (find(), fetchFrom...()), in which case
// ANY prop change misses.
const SAFE_CALLS = new Set(["min", "max", "floor", "ceil", "round", "abs", "sqrt", "pow", "if", "ternary"]);

/** key -> primitive, or "\u0000" + JSON for objects (so changes compare by value). */
export function snapshotProps(props) {
  const m = new Map();
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v !== null && typeof v === "object") { let j; try { j = JSON.stringify(v); } catch { j = String(Math.random()); } m.set(k, `\u0000${j}`); }
    else m.set(k, v);
  }
  return m;
}

/** Props whose value differs between a snapshot and the current props (added / removed / changed). */
export function changedPropKeys(snap, props) {
  const cur = snapshotProps(props);
  const out = [];
  for (const [k, v] of cur) if (!snap.has(k) || snap.get(k) !== v) out.push(k);
  for (const k of snap.keys()) if (!cur.has(k)) out.push(k);
  return out;
}

/** What the effects can read: every identifier in their change keys/values and module flags. */
export function readSetOf(effects) {
  const words = new Set();
  let strict = false;
  for (const e of effects) {
    let text;
    try { text = JSON.stringify([e.changes ?? [], e.flags?.[NS] ?? {}, e.flags?.["custom-system-builder"] ?? {}]); } catch { strict = true; continue; }
    for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) words.add(m[0]);
    for (const m of text.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) if (!SAFE_CALLS.has(m[1].toLowerCase())) strict = true;
    if (/\[\s*['"`$]|\$\{[^}]*\+/.test(text)) strict = true;   // computed names
    // Resolver identifiers (HP_PERCENT, IN_CRISIS, ...) are DERIVED from props under other names, so a word
    // match cannot see what they read: an effect that names one rebuilds on any prop change (lead fix).
    if (/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b[A-Z]{3,}\b/.test(text)) strict = true;
  }
  return { words, strict };
}

/** May the cached rows be reused although these props changed? */
export function propsChangeIrrelevant(readSet, changed) {
  if (!changed.length) return true;
  if (readSet.strict) return false;
  return !changed.some((k) => readSet.words.has(k));
}

/**
 * The Status view's effect rows, in display order: temporary, then permanent,
 * then inactive. Each row: { key, name, img, temporary, inactive, sources[],
 * totals[] (summed adds per stat), chips[] (what the list shows beside the
 * name), short (duration or counter chip), lifetime }.
 */
export function effectRowsOf(actor, { peek = false } = {}) {
  if (!actor) return peek ? null : [];
  const effects = [...(actor.appliedEffects ?? [])].filter((e) => !e.disabled && !e.flags?.[NS]?.hidden);
  const sig = effectsSignature(effects);
  const hit = _cache.get(actor.uuid);
  if (hit?.sig === sig) {
    const t = modTime(actor);
    if (hit.actorT === t) return hit.rows;
    if (!hit.props) { if (peek) return null; _cache.delete(actor.uuid); return rebuild(actor, effects, sig); }   // baseline not filled yet: rebuild
    // The actor was written (an HP / MP write, usually). Reuse the rows unless it touched something they read.
    const props = actor.system?.props ?? {};
    let flags; try { flags = JSON.stringify(actor.flags ?? {}); } catch { flags = null; }
    if (flags !== null && flags === hit.flags && propsChangeIrrelevant(hit.reads, changedPropKeys(hit.props, props))) {
      hit.actorT = t; hit.props = snapshotProps(props);
      return hit.rows;
    }
  }
  if (peek) return null;   // cold: the caller builds it later (GM Desk chips, perf A3)
  return rebuild(actor, effects, sig);
}

/** Fill the invalidation baseline (props snapshot, flags JSON, read set) off the cold-build path: those
 *  JSON.stringify passes cost as much as the rows on a cold cache (GM Desk battle start, perf A2). Skipped
 *  when the actor was written since the build (the next call then just rebuilds). */
function fillBaseline(actor, entry, effects) {
  if (_cache.get(actor.uuid) !== entry || modTime(actor) !== entry.actorT) return;
  entry.props = snapshotProps(actor.system?.props);
  try { entry.flags = JSON.stringify(actor.flags ?? {}); } catch { entry.flags = null; }
  entry.reads = readSetOf(effects);
}
const _later = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 50));

/**
 * A cold build. Every change is dry-applied, and each apply() used to list the actor's effects again for the
 * AE syntax files (2/3 of the build: a 60-250 ms hitch on the battle HUD whenever one effect came or went).
 * Nothing can change the effects during this synchronous pass, so open the scope those files already use
 * during an actor's prepare (csb-derivation-perf.js): they list them once. The amounts are still computed afresh.
 */
function rebuild(actor, effects, sig) {
  const prevScope = globalThis.__fuActorPrepScope;
  globalThis.__fuActorPrepScope = { actor, caches: new Map() };
  try { return rebuildRows(actor, effects, sig); }
  finally { globalThis.__fuActorPrepScope = prevScope; }
}

function rebuildRows(actor, effects, sig) {
  const describe = globalThis.FUCompanion?.AELifetime?.describe;
  const ctx = { actor, sb: sandboxOf(actor) };
  const groups = new Map();
  for (const eff of effects) {
    const lifetime = describe?.(eff) ?? { temporary: false, kind: "unknown", label: "", short: "", counter: null };
    const amounts = (eff.changes ?? []).flatMap((ch) => amountsOf(eff, ch, ctx));
    const source = sourceOf(eff, actor);
    if (lifetime.kind === "item" && source?.kind === "gear") lifetime.label = `While ${source.name} is equipped`;
    else if (lifetime.kind === "item" && source?.kind === "skill") lifetime.label = `Passive from ${source.name}`;
    else if (lifetime.kind === "item" && source) lifetime.label = `While ${source.name} is carried`;
    const entry = {
      eff, id: eff.id, uuid: eff.uuid, lifetime, source, amounts,
      description: textOf(eff.description),
      // Markers work without changes — a status (Airborne), a reactionConfig, a
      // counter — so they are always active. Inactive = it has changes, none do
      // anything, and nothing else about it does either.
      active: !amounts.length || amounts.some((a) => a.active) || isMarker(eff),
    };
    const gkey = `${lifetime.temporary ? "t" : "p"}|${eff.name}`;
    if (!groups.has(gkey)) groups.set(gkey, { key: gkey, name: eff.name, img: eff.img || eff.icon || "icons/svg/aura.svg", temporary: lifetime.temporary, entries: [] });
    groups.get(gkey).entries.push(entry);
  }

  const rows = [...groups.values()].map((g) => {
    const live = g.entries.filter((e) => e.active);
    const sources = live.length ? live : g.entries;
    // Adds on the same stat sum (DEF UP ×3 → DEF +7); everything else is listed once.
    const sums = new Map();
    const others = new Map();
    for (const s of live) for (const a of s.amounts) {
      if (!a.active) continue;
      if (typeof a.add === "number") sums.set(a.key, (sums.get(a.key) ?? 0) + a.add);
      else if (!others.has(a.text)) others.set(a.text, a.chip);
    }
    const totalList = [...sums.entries()].map(([key, n]) => ({ key, n, ...present(key, MODES.ADD, n) }));
    const chips = [...totalList.map((t) => t.chip), ...others.values()].filter(Boolean);
    const first = sources[0];
    let lifetime = first.lifetime;
    if (sources.length > 1 && new Set(sources.map((s) => s.lifetime.label)).size > 1) {
      lifetime = { ...first.lifetime, label: sources.every((s) => s.source?.kind === "gear")
        ? "While the gear is equipped"
        : first.lifetime.kind === "item" ? "While its sources are held" : "Varies by source (see below)" };
    }
    return {
      key: g.key, name: g.name, img: g.img, temporary: g.temporary,
      inactive: live.length === 0,
      count: sources.length,
      sources,
      totals: totalList,
      chips,
      lifetime,
      short: g.temporary
        ? (new Set(sources.map((s) => s.lifetime.short)).size > 1 ? "Varies" : first.lifetime.short)
        : (first.lifetime.counter ?? ""),
      description: sources.map((s) => s.description).find(Boolean) ?? "",
    };
  });
  const rank = (r) => (r.inactive ? 2 : r.temporary ? 0 : 1);
  rows.sort((a, b) => rank(a) - rank(b));   // stable: keeps appliedEffects order within a group
  const entry = { sig, actorT: modTime(actor), props: null, flags: null, reads: null, rows };
  _cache.set(actor.uuid, entry);
  _later(() => fillBaseline(actor, entry, effects));
  return rows;
}
