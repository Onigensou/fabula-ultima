/**
 * Migration: 2026-12-03-npc-weapon-category
 * ---------------------------------------------------------------------------
 * NPC actions can carry a weapon category label (battle-director/action-weapon-category.js).
 *
 *   1. _Skill Template: an `action_weapon_category` dropdown after Action Keywords
 *      (an undeclared prop is pruned by reloadTemplate). Default "none" = weaponless,
 *      so every existing action is unchanged.
 *   2. The user's picks (2026-12-03), on the world actors:
 *        Kalina (guest)  Skyfall Dive, Dragonfire Dive                       -> Spear
 *        Masked Girl     Spear, Piercing Talon, Skyfall Dive, Dragonfire Dive,
 *                        Hurl Spear, Spear Rain                              -> Spear
 *        Crysta          Moonlight Blade, Crescent Cut,
 *                        Zero Power: Water-Moon Mirage                       -> Dagger
 *      Only the prop is written: a skill item keeps a stub layout and CSB draws
 *      its sheet from the live template, so the dropdown shows on every skill
 *      sheet once (1) lands. No item is re-stamped.
 *
 * Animation is untouched by design: the engine never reads this label for a clip.
 * Idempotent.
 */

export const key = "2026-12-03-npc-weapon-category";
export const description = "NPC action weapon category: template dropdown + Kalina/Masked Girl = Spear, Crysta = Dagger.";

const SKILL_TEMPLATE = "j0F5Msw5RZ8aIB3j";
const PROP = "action_weapon_category";

export const FIELD = {
  key: PROP, colSpan: 1, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0,
  tooltip: "The weapon category this action counts as, for an action that is not a weapon attack (an NPC move). "
    + "None = weaponless (the default). A category feeds weapon efficiency, weapon-category damage bonuses, the card, "
    + "the battle log and USED_WEAPON_CATEGORY_IS_*. It never changes the animation. A Spell set to a category no longer counts as Arcane.",
  visibilityFormula: "or(or(equalText(skill_type, 'Active'), equalText(skill_type, 'Spell')), equalText(skill_type, 'Attack'))",
  type: "select", size: "full-size", label: "Weapon category", defaultValue: "none", selectedOptionType: "custom",
  options: [
    { key: "none", value: "None (weaponless)" },
    { key: "arcane", value: "Arcane" }, { key: "bow", value: "Bow" }, { key: "brawling", value: "Brawling" },
    { key: "dagger", value: "Dagger" }, { key: "firearm", value: "Firearm" }, { key: "flail", value: "Flail" },
    { key: "heavy", value: "Heavy" }, { key: "spear", value: "Spear" }, { key: "sword", value: "Sword" },
    { key: "thrown", value: "Thrown" },
  ],
};

// actorId -> { itemId: category }. Ids, not names: Masked Girl and Kalina share move names.
export const PICKS = {
  JNewwFN6zvDk7Bfn: { // Kalina (guest)
    hf3NWmwqZgSB90o9: "spear", // Skyfall Dive
    uo5X0wsuKZv7dIVJ: "spear", // Dragonfire Dive
  },
  LnlydRl7Ed7agd1g: { // ⭐️ Masked Girl
    cA6tvxYGAvm4Q4ja: "spear", // Spear
    "2ORjvuQCwdFP2Oyc": "spear", // Piercing Talon
    Z55Pf8GXtq3Pp4JN: "spear", // Skyfall Dive
    AmcXC7n0jM0WujmT: "spear", // Dragonfire Dive
    "16TYZoJ5DR52yZgn": "spear", // Hurl Spear
    F5izbUbO8rbN1ATn: "spear", // Spear Rain
  },
  ZPPCxB0eOJPulEHv: { // Crysta
    Oxm4sqSsxie9fq06: "dagger", // Moonlight Blade
    VItgqLojzjs9TDIH: "dagger", // Crescent Cut
    vfnF9LahzS0jyNNB: "dagger", // Zero Power: Water-Moon Mirage
  },
};

function walk(node, fn, parent = null, depth = 0) {
  if (depth > 16 || !node || typeof node !== "object") return;
  fn(node, parent);
  for (const k of Object.keys(node)) walk(node[k], fn, node, depth + 1);
}

// Splice FIELD after the template's Action Keywords field. 1 if added.
export function addField(tree) {
  let has = false, list = null;
  walk(tree, (n, parent) => {
    if (n.key === PROP && n.type) has = true;
    if (n.key === "action_keywords" && n.type === "textField" && Array.isArray(parent)) list ??= parent;
  });
  if (has) return 0;
  if (!list) throw new Error("the Action Keywords field was not found");
  list.splice(list.findIndex((n) => n?.key === "action_keywords") + 1, 0, foundry.utils.deepClone(FIELD));
  return 1;
}

export async function migrate(game, log) {
  let changed = 0;

  const tmpl = game.items.get(SKILL_TEMPLATE);
  if (!tmpl) log(`template "${SKILL_TEMPLATE}" not found, skipping the field.`);
  else {
    const system = foundry.utils.deepClone(tmpl.toObject(false).system ?? {});
    if (addField(system)) {
      // CSB caches the parsed template; drop it so the new field counts this session too.
      if (tmpl.templateSystem) { tmpl.templateSystem.customHeader = undefined; tmpl.templateSystem.customBody = undefined; }
      await tmpl.update({ system });
      changed += 1;
      log(`  ${tmpl.name}: Weapon category field added.`);
    }
  }

  for (const [actorId, items] of Object.entries(PICKS)) {
    const actor = game.actors.get(actorId);
    if (!actor) { log(`! actor ${actorId} not found`); continue; }
    for (const [itemId, cat] of Object.entries(items)) {
      const it = actor.items.get(itemId);
      if (!it) { log(`! ${actor.name}: item ${itemId} not found`); continue; }
      if (it.system?.props?.[PROP] === cat) continue;
      await it.update({ [`system.props.${PROP}`]: cat });
      changed += 1;
      log(`  ${actor.name} / ${it.name}: ${cat}`);
    }
  }
  return { applied: true, summary: changed ? `${changed} change(s)` : "already canon" };
}
