// Gear-granted skill edge cases (12-06, v1.0.747). Snapshot: --profile gsd --snapshot snap-gsd.
// "carriers" mirrors reaction-deck carriersOf / findPassiveCandidates: items with reaction rows
// that pass weaponReactionInPlay + containerReactionInPlay.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], info: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
const M = "/modules/fabula-ultima-companion/scripts/";
const SE = await import(M + "battle-director/skill-effects.js");
const SP = await import(M + "battle-director/skill-picker.js");
const LU = await import(M + "levelup-system/levelup-api.js");
const carriers = (actor, name) => actor.items.contents.filter((it) => {
  const rc = it.system?.props?.reaction_config_table;
  if (!rc || typeof rc !== "object") return false;
  if (!SE.weaponReactionInPlay(it, {}, actor)) return false;
  if (!SE.containerReactionInPlay(it, actor, {})) return false;
  return it.name === name;
}).map((it) => ({ id: it.id, from: it.system.container ? actor.items.get(it.system.container)?.name : "own", lvl: it.system?.props?.level }));
const menu = async (actor, name) => (await SP.gatherSkillsForActor(actor)).filter((c) => c.name === name).map((c) => c.source ?? "?");
const protectLvl = (actor) => (LU.getState(actor.uuid)?.classes ?? []).flatMap((c) => c.skills ?? []).find((s) => s.name === "Protect")?.level ?? null;
try {
  const hina = game.actors.getName("Hina");
  const armor = hina.items.get("SCdL3yGW9VO3LnOC");
  const own = hina.items.get("2wtmJwJBfSFmwHq8");
  const ownData = own.toObject();
  const otherArmor = hina.items.find((i) => i.id !== armor.id && String(i.system?.props?.item_type).toLowerCase() === "armor" && i.system?.props?.isEquipped);
  out.info.start = { selflessEquipped: armor.system.props.isEquipped, otherArmor: otherArmor?.name ?? null, protectRx: !!own.system.props.reaction_config_table };

  // E1 own + armor off (her 12-05 table state)
  await armor.update({ "system.props.isEquipped": false });
  const e1 = carriers(hina, "Protect");
  ok("E1 own Protect, armor off → 1 Protect (own)", e1.length === 1 && e1[0].from === "own", e1);
  // E2 own + armor on
  await armor.update({ "system.props.isEquipped": true });
  const e2 = carriers(hina, "Protect");
  ok("E2 own Protect, armor on → 1 Protect (own)", e2.length === 1 && e2[0].from === "own", e2);
  // drop her own copy for the gear-only cases
  await hina.deleteEmbeddedDocuments("Item", [own.id]);
  // E3 no own + armor on → the armor's Protect is her Protect
  const e3 = carriers(hina, "Protect");
  ok("E3 no own, armor on → 1 Protect (from The Selfless)", e3.length === 1 && e3[0].from === armor.name, e3);
  out.info.e3menu = await menu(hina, "Protect");
  // E4 no own + armor off → no Protect
  await armor.update({ "system.props.isEquipped": false });
  const e4 = carriers(hina, "Protect");
  ok("E4 no own, armor off → no Protect", e4.length === 0, e4);
  // E5 no own, armor on, a SECOND gear piece also granting Protect (clone of The Selfless, as an accessory)
  await armor.update({ "system.props.isEquipped": true });
  const cloneData = armor.toObject(); delete cloneData._id; cloneData.name = "Test Protect Charm";
  cloneData.system.props.item_type = "accessory"; cloneData.system.props.isEquipped = true;
  const [charm] = await hina.createEmbeddedDocuments("Item", [cloneData]);
  const childData = hina.items.find((i) => i.name === "Protect" && i.system.container === armor.id).toObject();
  delete childData._id; childData.system.container = charm.id;
  const [charmChild] = await hina.createEmbeddedDocuments("Item", [childData]);
  const e5 = carriers(hina, "Protect");
  out.info.e5 = e5;
  ok("E5 two gear pieces grant Protect, none learned → how many Protects?", e5.length === 1, e5);
  await hina.deleteEmbeddedDocuments("Item", [charmChild.id, charm.id]);
  // E6 level-up window with only the armor's Protect → not learned, she can take it
  ok("E6 window: armor-only Protect shows level 0", protectLvl(hina) === 0, protectLvl(hina));
  // E7 she learns Protect again (own copy recreated) while wearing the armor → own wins, gear sleeps
  const [own2] = await hina.createEmbeddedDocuments("Item", [ownData]);
  const e7 = carriers(hina, "Protect");
  ok("E7 learned again with armor on → 1 Protect (own)", e7.length === 1 && e7[0].id === own2.id, e7);
  ok("E7 window shows level 1", protectLvl(hina) === 1, protectLvl(hina));
  // E8 armor removed entirely (sold) → own copy stays
  await hina.deleteEmbeddedDocuments("Item", [armor.id]);
  const e8 = carriers(hina, "Protect");
  out.info.e8leftoverChild = hina.items.filter((i) => i.name === "Protect").map((i) => ({ id: i.id, c: i.system.container ?? null }));
  ok("E8 armor sold → 1 Protect (own)", e8.length === 1 && e8[0].id === own2.id, { e8, items: out.info.e8leftoverChild });
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 700)); }
return out;
