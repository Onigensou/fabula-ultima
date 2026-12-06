// Do several "SL+N" gear bonuses add onto one skill? Blanche, Defensive Mastery: learned SL set to 2,
// +5 Royal Shield (+1) plus two equipped clones (+1 each) → expect SL 5. Snapshot snap-gsd.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], info: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
const INV = await import("/modules/fabula-ultima-companion/scripts/party-menu/party-menu-inventory.js");
const SF = await import("/modules/fabula-ultima-companion/scripts/battle-director/skill-formulas.js");
const settle = () => wait(400);
try {
  const bl = game.actors.getName("Blanche");
  let dm = bl.items.find((i) => i.name === "Defensive Mastery" && !(i.system.container && i.system.container !== "-"));
  out.info.had = dm ? dm.system.props.level : null;
  const shield = bl.items.find((i) => i.name === "+5 Royal Shield");
  out.info.shield = shield ? { eq: shield.system.props.isEquipped, type: shield.system.props.item_type } : null;
  if (!dm) throw new Error("Blanche has no own Defensive Mastery");
  await dm.update({ "system.props.level": 2 });
  await shield.update({ "system.props.isEquipped": true }); await settle();
  const total = () => (Number(dm.system.props.level) || 0) + SF.skillLevelBonus(bl, dm);
  out.info.one = { bonus: SF.skillLevelBonus(bl, dm), total: total() };
  const bell = bl.items.find((i) => i.name === "Doomsayer's Bell");
  const dmFx = shield.effects.find((e) => e.name === "Guardian skills empowered").toObject(); delete dmFx._id;
  const mk = async (name) => { const d = bell.toObject(); delete d._id; d.name = name; d.system.props.isEquipped = false; d.effects = [{ ...dmFx, disabled: true }]; return (await bl.createEmbeddedDocuments("Item", [d]))[0]; };
  const g1 = await mk("Test DM Ring A", "accessory");
  const g2 = await mk("Test DM Ring B", "accessory");
  const ES = await import("/modules/fabula-ultima-companion/scripts/battle-director/equipment-swap.js");
  const slots = INV.equipSlotsOf(bl); out.info.slots = slots.map((x) => ({ key: x.key, cur: x.item?.name ?? null, has1: x.candidateIds.includes(g1.id) }));
  const accKeys = slots.filter((x) => (x.candidateIds ?? []).includes(g1.id)).map((x) => x.key);
  out.info.eq1 = await INV.setEquipSlot(bl, accKeys[0], g1.id); out.info.eq2 = await INV.setEquipSlot(bl, accKeys[1], g2.id); await settle();
  out.info.worn = bl.items.filter((i) => i.system.props.isEquipped).map((i) => i.name);
  out.info.ringFx = [g1, g2].map((g) => g.effects.filter((e) => e.name === "Guardian skills empowered").map((e) => e.disabled));
  out.info.three = { bonus: SF.skillLevelBonus(bl, dm), total: total(), flag: bl.flags["fabula-ultima-companion"]?.skill_level_bonus_defensive_mastery };
  ok("2 learned + three +1 gear = SL 5", total() === 5, out.info.three);
  out.info.uneq = await INV.setEquipSlot(bl, accKeys[1], null); await settle();
  ok("unequip one → SL 4", total() === 4, { total: total() });
  // a NEW actor with no Defensive Mastery: does gear alone give SL? (bonus has no skill to sit on)
  await bl.deleteEmbeddedDocuments("Item", [dm.id]); await settle();
  out.info.noSkill = { flag: bl.flags["fabula-ultima-companion"]?.skill_level_bonus_defensive_mastery, hasDM: !!bl.items.find((i) => i.name === "Defensive Mastery") };
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 700)); }
return out;
