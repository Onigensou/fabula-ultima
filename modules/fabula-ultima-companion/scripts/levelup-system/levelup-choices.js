/**
 * Character Level-Up System — per-level choices ("each time you take this Skill, choose …")
 * ---------------------------------------------------------------------------
 * Some skills ask the player for a choice every time they gain a level, and the
 * answer is not a separate item (that is what Facets are for) but a switch on
 * the skill itself. Bane Oils is the first: "Each time you take this Skill,
 * choose a creature Species." The skill already carries one ActiveEffect per
 * species ("Bane Oils: Beast", "Bane Oils: Monster", …), all disabled; enabling
 * one is what makes that species' oil appear in the battle menu (its
 * availability formula and menu rows read the flag the effect sets).
 *
 * So a choice here is: one of the skill's OWN ActiveEffects whose name starts
 * with a declared prefix. Picked = enabled. Count of enabled = picks held.
 * Nothing is stored anywhere else, so the sheet, the stash and a save slot all
 * carry the answer for free.
 *
 * The declaration is code-side, keyed by the skill's idKey, so no world data has
 * to change. Adding the next "choose X each level" skill = one entry below,
 * provided the skill carries the prefixed effects.
 */

import { idKey } from "./levelup-const.js";

export const LEVEL_CHOICES = Object.freeze({
  baneoils: Object.freeze({ effectPrefix: "Bane Oils: ", label: "Species", noun: "species", perLevel: 1 }),
  // Heroic Companion (Wayfarer): "choose one of the companion's Attributes; it is one die size higher". The picked
  // effect sets FLAG_HEROIC_COMPANION_<DEX|INS|MIG|WLP>, which the skill's conflict_start row reads.
  heroiccompanion: Object.freeze({ effectPrefix: "Heroic Companion: ", label: "Attribute", noun: "Attribute", perLevel: 1 }),
  // Spell Mimic (Chimerist): "choose INS + WLP or MIG + WLP" ONCE, when the skill is first taken (`once`: the target is
  // perLevel at any level above 0). Refunded to SL 0, the pair goes back and the next first level asks again.
  spellmimic: Object.freeze({ effectPrefix: "Spell Mimic: ", label: "Attribute pair", noun: "attribute pair", perLevel: 1, once: true }),
  // Chimeric Mastery (Chimerist Heroic, may be taken twice): each take unlocks two Species.
  chimericmastery: Object.freeze({ effectPrefix: "Chimeric Mastery: ", label: "Species", noun: "species", perLevel: 2 }),
  // Expanded Party (Tamer Heroic, may be taken twice): each take picks one Species (beast, construct or plant).
  expandedparty: Object.freeze({ effectPrefix: "Expanded Party: ", label: "Species", noun: "species", perLevel: 1 }),
  // Chloromancy (Floralist): "each time you acquire this Skill, you discover a new type of magiseed". The picked
  // "Magiseed: X" effects are the seeds the Garden panel offers (scripts/floralist/floralist-rules.js knownSeeds).
  chloromancy: Object.freeze({ effectPrefix: "Magiseed: ", label: "Magiseed", noun: "magiseed", perLevel: 1 }),
  // Personal Vehicle (Pilot): TWO groups on one skill (user 12-21). The frame is chosen once, with the first level, and
  // only goes back when that level does (never swapped for a nut: book p. 160, fixed for the rest of the game). Modules:
  // three with the first level, two more with each later one; a refund gives back two (the player picks which).
  // scripts/pilot/pilot-rules.js reads the enabled "Frame: X" / "Module: X" effects as the vehicle's frame and modules.
  personalvehicle: Object.freeze({ label: "Vehicle", noun: "choice", groups: Object.freeze([
    Object.freeze({ id: "frame", effectPrefix: "Frame: ", label: "Frame", noun: "frame", plural: "frames", perLevel: 1, once: true, swap: false }),
    Object.freeze({ id: "module", effectPrefix: "Module: ", label: "Module", noun: "module", plural: "modules", perLevel: 2, first: 3 }),
  ]) }),
});

/** One group's picks at `level`: perLevel per level (`first` at level 1 when set), or perLevel once for a `once` group. */
export const groupTarget = (g, level) => {
  const l = Math.max(0, Number(level) || 0);
  if (l < 1) return 0;
  if (g?.once) return g.perLevel ?? 0;
  return (g?.first ?? g?.perLevel ?? 0) + (l - 1) * (g?.perLevel ?? 0);
};

/** The groups of a spec or a view: its own `groups`, or the spec itself as one unnamed group. */
export const groupsOf = (spec) => (spec?.groups?.length ? spec.groups : spec ? [{ id: "", ...spec }] : []);

/** How many picks a skill at `level` holds, every group together. Takes a spec or a view. */
export const choiceTarget = (spec, level) => groupsOf(spec).reduce((n, g) => n + groupTarget(g, level), 0);

/** The choice declaration for a skill name, or null. */
export const choiceSpecFor = (name) => LEVEL_CHOICES[idKey(name)] ?? null;

/** Which group an effect belongs to and its stable key, or null. A grouped key carries the group ("module-rifle"). */
export function optionOf(spec, effectName) {
  const name = String(effectName ?? "");
  for (const g of groupsOf(spec)) {
    if (!g.effectPrefix || !name.startsWith(g.effectPrefix)) continue;
    const k = idKey(name.slice(g.effectPrefix.length));
    return { group: g.id, key: g.id ? `${g.id}-${k}` : k, label: name.slice(g.effectPrefix.length).trim() };
  }
  return null;
}

/** A choice's stable key: the effect name past the prefix, as an idKey ("beast"; grouped: "module-rifle"). */
export const choiceKeyOf = (spec, effectName) => optionOf(spec, effectName)?.key ?? "";

/** An item's effects as plain-ish records, for a live document OR item.toObject() data. */
function effectsOf(item) {
  const raw = item?.effects;
  const list = Array.isArray(raw) ? raw : (raw?.contents ?? (raw ? [...raw] : []));
  return list.map((e) => ({ id: e._id ?? e.id ?? null, name: String(e.name ?? ""), img: e.img ?? e.icon ?? "", disabled: e.disabled === true,
    description: String(e.description ?? "") }));
}

/**
 * Read a skill's choices.
 * @param {object} item  a live Item or item data (toObject())
 * @param {number} [level] the skill level to measure against (default: the item's own)
 * @returns {null | { spec, options: [{key,label,img,effectId,held,group,description}], held, level, owed, groups }}
 *   owed = picks still to make at this level (never negative); picks beyond the
 *   level (a GM hand-enabled extra) are tolerated, not reported as owed. Counted per group
 *   (groups = [{ id, label, noun, held, target, owed }]; one unnamed group for a plain spec).
 */
export function readChoices(item, level) {
  const spec = choiceSpecFor(item?.name);
  if (!spec) return null;
  const options = effectsOf(item)
    .map((e) => ({ e, o: optionOf(spec, e.name) }))
    .filter((x) => x.o)
    .map(({ e, o }) => ({
      key: o.key,
      label: o.label,
      img: e.img,
      effectId: e.id,
      held: !e.disabled,
      group: o.group,
      description: e.description,
    }));
  if (!options.length) return null;
  const lvl = Number.isFinite(level) ? level : Number(item?.system?.props?.level ?? 0) || 0;
  const held = options.filter((o) => o.held).length;
  const groups = groupStats(spec, options, lvl);
  return { spec, options, held, level: lvl, owed: groups.reduce((n, g) => n + g.owed, 0), groups };
}

/** Per-group counts at `level` (owed never negative, so an extra pick in one group never hides a debt in another). */
function groupStats(spec, options, level) {
  return groupsOf(spec).map((g) => {
    const held = options.filter((o) => o.held && (o.group ?? "") === g.id).length;
    const target = groupTarget(g, level);
    return { id: g.id, label: g.label, noun: g.noun, plural: g.plural ?? g.noun, held, target, owed: Math.max(0, target - held) };
  });
}

/**
 * The window's view of a skill's per-level choice (getState's `skill.choice`), or null.
 * `heldKeys` overrides what counts as held — Character Creation has no actor
 * copy yet, so its picks live on the draft rows and the item read is the
 * class copy (everything disabled).
 * @param {object} item  a live Item or item data
 * @param {number} level the skill level to measure against
 * @param {Iterable<string>|null} [heldKeys]
 */
export function choiceViewOf(item, level, heldKeys = null) {
  const c = item ? readChoices(item, level) : null;
  if (!c) return null;
  const override = heldKeys ? new Set(heldKeys) : null;
  const options = c.options.map((o) => ({ key: o.key, label: o.label, img: o.img, held: override ? override.has(o.key) : o.held,
    group: o.group, description: o.description }));
  const held = options.filter((o) => o.held).length;
  const stats = groupStats(c.spec, options, c.level);
  return {
    label: c.spec.label, noun: c.spec.noun, perLevel: c.spec.perLevel, once: !!c.spec.once,
    held, owed: stats.reduce((n, g) => n + g.owed, 0),
    // grouped choices only (Personal Vehicle): each group's rule, for the window's own counting (choiceTarget, groupTarget)
    groups: c.spec.groups ? c.spec.groups.map((g) => ({ ...g, ...stats.find((x) => x.id === g.id) })) : null,
    options,
  };
}

/**
 * Validate a set of keys to switch ON for a skill reaching `newLevel`.
 * Fewer than owed is allowed (the catch-up button settles the rest); more is not.
 * @returns {{ok:true, picks:object[]} | {ok:false, reason:string, need?:number}}
 */
export function checkPicks(choices, keys, newLevel) {
  const want = [...new Set((Array.isArray(keys) ? keys : []).map(String))];
  if (!choices) return want.length ? { ok: false, reason: "choice_not_offered" } : { ok: true, picks: [] };
  const picks = [];
  for (const k of want) {
    const o = choices.options.find((x) => x.key === k);
    if (!o) return { ok: false, reason: "choice_unknown", key: k };
    if (o.held) return { ok: false, reason: "choice_already_held", key: k };
    picks.push(o);
  }
  // per group: no more than that group's room at the new level (a frame can't stand in for a module)
  for (const g of groupsOf(choices.spec)) {
    const inG = (o) => (o.group ?? "") === g.id;
    const need = Math.max(0, groupTarget(g, newLevel) - choices.options.filter((o) => o.held && inG(o)).length);
    if (picks.filter(inG).length > need) return { ok: false, reason: "choice_count", need, group: g.id };
  }
  return { ok: true, picks };
}

/**
 * Validate the keys to switch OFF when a skill drops to `newLevel`.
 * Must be exactly what the lower level can no longer hold, so a refund cannot
 * keep a pick the level paid for (the same rule as Facets).
 */
export function checkGiveBack(choices, keys, newLevel) {
  const want = [...new Set((Array.isArray(keys) ? keys : []).map(String))];
  if (!choices) return want.length ? { ok: false, reason: "choice_not_offered" } : { ok: true, picks: [] };
  const picks = [];
  for (const k of want) {
    const o = choices.options.find((x) => x.key === k);
    if (!o) return { ok: false, reason: "choice_unknown", key: k };
    if (!o.held) return { ok: false, reason: "choice_not_held", key: k };
    picks.push(o);
  }
  // per group, exactly what that group can no longer hold (a refund gives back modules, never the frame, until level 0)
  for (const g of groupsOf(choices.spec)) {
    const inG = (o) => (o.group ?? "") === g.id;
    const need = Math.max(0, choices.options.filter((o) => o.held && inG(o)).length - groupTarget(g, newLevel));
    if (picks.filter(inG).length !== need) return { ok: false, reason: "choice_count", need, group: g.id };
  }
  return { ok: true, picks };
}

// ── takes: which picks came with which take (a repeatable Heroic gives back its LAST take's picks) ──
const TAKES_FLAG = "choiceTakes";
const MOD = "fabula-ultima-companion";

/** Note the keys picked with one take, in order, on the live item (flags.<module>.choiceTakes = [[keys], …]). */
export async function recordTake(item, keys) {
  if (!item || !keys?.length) return;
  const takes = Array.isArray(item.flags?.[MOD]?.[TAKES_FLAG]) ? [...item.flags[MOD][TAKES_FLAG]] : [];
  takes.push([...keys]);
  await item.update({ [`flags.${MOD}.${TAKES_FLAG}`]: takes });
}

/**
 * The held options to give back when one take leaves: the last recorded take's picks that are still held, topped up
 * (or, with no record, chosen) from the held options in effect order, latest first, up to `count`.
 */
export function lastTakePicks(item, count) {
  const c = readChoices(item);
  if (!c || count < 1) return [];
  const held = c.options.filter((o) => o.held);
  const takes = Array.isArray(item.flags?.[MOD]?.[TAKES_FLAG]) ? item.flags[MOD][TAKES_FLAG] : [];
  const last = new Set(takes.length ? takes[takes.length - 1] : []);
  const first = held.filter((o) => last.has(o.key));
  const rest = held.filter((o) => !last.has(o.key)).reverse();
  return [...first, ...rest].slice(0, count);
}

/** Drop the last recorded take (after its picks were switched off). */
export async function dropLastTake(item) {
  const takes = Array.isArray(item?.flags?.[MOD]?.[TAKES_FLAG]) ? [...item.flags[MOD][TAKES_FLAG]] : [];
  if (!takes.length) return;
  takes.pop();
  await item.update({ [`flags.${MOD}.${TAKES_FLAG}`]: takes });
}

/** Switch the given options' effects on (or off) on a live embedded Item. */
export async function setPicks(item, picks, enabled) {
  if (!item || !picks.length) return;
  // Re-read by name: on a first take the item was just created from data, so
  // the ids the picks were validated against belong to the SOURCE copy.
  const spec = choiceSpecFor(item.name);
  const live = effectsOf(item);
  const updates = [];
  for (const p of picks) {
    const e = live.find((x) => optionOf(spec, x.name)?.key === p.key);
    if (e?.id) updates.push({ _id: e.id, disabled: !enabled });
  }
  if (updates.length) await item.updateEmbeddedDocuments("ActiveEffect", updates);
}
