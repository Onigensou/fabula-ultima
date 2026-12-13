/**
 * Migration: 2026-12-13-skillful-dosage  (Gourmet wave 3: the Skillful Dosage Heroic)
 * ---------------------------------------------------------------------------
 * Natural Fantasy Atlas p.167, shared by Gourmet, Loremaster, Merchant and Tinkerer. Not in the world before (tuning
 * page decision 8: "Author it and build it in wave 3"). Text = the book's, word for word.
 *   1. the world item in the Heroic Skill folder (built on All You Can Eat's document, fixed id)
 *   2. a copy on each of the 4 class sheets, so Level Up offers it to a master of any of them
 * The rule itself is code (battle-director/skillful-dosage.js): heals from the holder's spells, delicacies and
 * potions may reach 150% of Max; the scene's end trims back to Max. Idempotent.
 */
export const key = "2026-12-13-skillful-dosage";
export const description = "Skillful Dosage (Heroic, NFA): authored, on the Gourmet / Loremaster / Merchant / Tinkerer class sheets; heals past Max up to 150%.";

const ID = "gmSkillfulDosage";
const NAME = "Skillful Dosage";
const TEMPLATE_ITEM = "eHGyYCDreZJfZvkP";   // All You Can Eat (same template, same Heroic Skill folder)
const CLASS_SHEETS = { Gourmet: "jcirGKyrbSZI68Oz", Loremaster: "WKglGpKgoeGQfF8j", Merchant: "YcnY1uYj3v3MmVVX", Tinkerer: "b3jiIxFXDiwQGg7Z" };
const IMG = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/Potion/FFIX_Hi-Potion_Icon_HD.webp";
export const PROPS = {
  name: NAME,
  class: "Gourmet",
  skill_type: "Passive",
  level: "1",
  max_level: "1",
  isHeroic: true,
  heroic_requirement: "You must have mastered one or more Classes among Gourmet, Loremaster, Merchant, and Tinkerer.",
  description: "<p>Potions and delicacies you create, as well as spells you cast, can now cause creatures to recover Hit Points and Mind Points beyond their maximum HP and MP scores. This cannot cause a creature's current HP and/or MP to go above 150% of the respective maximum scores; at the end of each scene, if the current Hit Points and/or Mind Points of a creature are still above their maximum scores, they become equal to the maximum score.</p>",
  implementation_note: "Automated (battle-director/skillful-dosage.js): HP / MP recovery from the holder's spells, delicacies (Cooking) and potions may reach 150% of Max. A creature above Max keeps it until the scene ends (the battle ends or the scene changes), then it is trimmed to Max.",
};
const idKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export async function migrate(game, log = () => {}) {
  const out = [];
  // 1. the world item
  let world = game.items.get(ID) ?? game.items.find((i) => idKey(i.name) === idKey(NAME) && !i.parent);
  if (!world) {
    const tpl = game.items.get(TEMPLATE_ITEM);
    if (!tpl) { log("! no All You Can Eat to build on"); return { applied: false, summary: "no template item" }; }
    const d = tpl.toObject();
    d._id = ID; d.name = NAME; d.img = IMG;
    d.system.props = { ...d.system.props, ...PROPS, uuid: `Item.${ID}`, id: ID, img: IMG };
    delete d.flags?.["fabula-ultima-companion"]?.moveEngine;
    [world] = await Item.createDocuments([d], { keepId: true });
    out.push(`+ world item ${NAME} (${ID})`);
  }
  // 2. the class sheets
  for (const [cls, aid] of Object.entries(CLASS_SHEETS)) {
    const a = game.actors.get(aid);
    if (!a) { out.push(`! no ${cls} class sheet`); continue; }
    if (a.items.find((i) => idKey(i.name) === idKey(NAME))) continue;
    const d = world.toObject(); delete d._id;
    await a.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${cls}: ${NAME}`);
  }
  if (!out.length) out.push(`= ${NAME} already in place`);
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
