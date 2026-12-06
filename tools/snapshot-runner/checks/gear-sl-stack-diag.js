// Why don't three +1 Defensive Mastery gear pieces sum? Dump the effects, the flag, the gate's table.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { errors: [], info: {} };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
const SF = await import("/modules/fabula-ultima-companion/scripts/battle-director/skill-formulas.js");
const KEY = "flags.fabula-ultima-companion.skill_level_bonus_defensive_mastery";
const dump = (bl) => {
  const eff = [];
  for (const e of bl.allApplicableEffects()) for (const c of e.changes ?? []) if (c.key === KEY)
    eff.push({ parent: e.parent?.name, eff: e.name, active: e.active, disabled: e.disabled, transfer: e.transfer, mode: c.mode, value: c.value });
  const api = game.modules.get("fabula-ultima-companion")?.api;
  let sources = null;
  try { sources = FUCompanion.api.activeEffectConditionalGate?.skillLevelBonusSources?.(bl, bl.items.find((i) => i.name === "Defensive Mastery")) ?? null; } catch (e) { sources = String(e); }
  return { eff, flag: bl.flags["fabula-ultima-companion"]?.skill_level_bonus_defensive_mastery, sources };
};
try {
  const bl = game.actors.getName("Blanche");
  const shield = bl.items.find((i) => i.name === "+5 Royal Shield");
  await shield.update({ "system.props.isEquipped": true }); await wait(400);
  out.info.before = dump(bl);
  const mk = async (name, type) => { const d = shield.toObject(); delete d._id; d.name = name; d.system.props.item_type = type; d.system.props.isEquipped = true; return (await bl.createEmbeddedDocuments("Item", [d]))[0]; };
  const g1 = await mk("Test DM Ring A", "accessory"); await wait(400);
  out.info.after1 = dump(bl);
  out.info.g1 = { eq: g1.system.props.isEquipped, effects: g1.effects.map((e) => ({ name: e.name, disabled: e.disabled, transfer: e.transfer })) };
  // second shape: a different SL+1 item entirely (Matador Cape-like) built by hand on a fresh accessory
  const d = { name: "Test DM Charm", type: shield.type, system: foundry.utils.deepClone(shield.toObject().system),
    effects: [{ name: "Test DM Charm", disabled: false, transfer: true, changes: [{ key: KEY, mode: 2, value: "1" }] }] };
  d.system.props.item_type = "accessory"; d.system.props.isEquipped = true;
  await bl.createEmbeddedDocuments("Item", [d]); await wait(400);
  out.info.after2 = dump(bl);
  bl.prepareData(); await wait(200);
  out.info.afterPrep = dump(bl);
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 700)); }
return out;
