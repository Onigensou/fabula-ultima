// Gear skill level, ONE rule (12-06, Part 1): the cases nobody is in today. Snapshot snap-gsd
// (profile gsd = valleyboss + Classes/). --code feat/gear-sl-unify.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], info: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
const M = "/modules/fabula-ultima-companion/scripts/";
const SF = await import(M + "battle-director/skill-formulas.js");
const SE = await import(M + "battle-director/skill-effects.js");
const SP = await import(M + "battle-director/skill-picker.js");
const PM = await import(M + "party-menu/party-menu-core.js");
const INV = await import(M + "party-menu/party-menu-inventory.js");
const RF = window["oni.ReactionFormula"];
const settle = () => wait(400);
const SL = (actor, item) => SF.evaluateFormula("SL", SF.buildSkillResolver({ actor, skill: item }), -99);
const named = (actor, name) => SF.evaluateFormula("SL_" + name.toUpperCase().replace(/[^A-Z0-9]+/g, "_"), SF.buildSkillResolver({ actor }), -99);
const carriers = (actor, name) => actor.items.contents.filter((it) => {
  const rc = it.system?.props?.reaction_config_table;
  return it.name === name && rc && typeof rc === "object" && SE.weaponReactionInPlay(it, {}, actor) && SE.containerReactionInPlay(it, actor, {});
}).map((it) => it.system.container ? actor.items.get(it.system.container)?.name : "own");
const menu = async (actor, name) => (await SP.gatherSkillsForActor(actor)).filter((c) => c.name === name).map((c) => c.source ?? "?");
const pm = (item) => { const s = PM.skillSummary(item); return { level: s.level, bonuses: (s.levelBonuses ?? []).map((b) => `${b.source}:${b.amount}`) }; };
const slotOf = (actor, id) => INV.equipSlotsOf(actor).find((x) => x.candidateIds.includes(id))?.key;
try {
  out.info.gateApi = Object.keys(FUCompanion.api.activeEffectConditionalGate ?? {});
  // ── S1 Blanche: Matador Cape "+1 Provoke" + stored copy → 1, not 2 ──
  const bl = game.actors.getName("Blanche");
  const capeProv = bl.items.find((i) => i.name === "Provoke");
  const s1 = { sl: SL(bl, capeProv), named: named(bl, "Provoke"), rsl: RF.evaluate("SL", { reactorActor: bl, firingSkill: capeProv }), pm: pm(capeProv), menu: await menu(bl, "Provoke") };
  ok("S1 Blanche Provoke (cape only) = 1 everywhere, one menu entry", s1.sl === 1 && s1.named === 1 && s1.rsl === 1 && s1.pm.level === 1 && !s1.pm.bonuses.length && s1.menu.length === 1, s1);

  // ── S5 Defensive Mastery: 2 learned + three +1 items = 5 (regression of the 12-06 check) ──
  const dm = bl.items.find((i) => i.name === "Defensive Mastery" && !i.system.container);
  await dm.update({ "system.props.level": 2 });
  const shield = bl.items.find((i) => i.name === "+5 Royal Shield");
  const bell = bl.items.find((i) => i.name === "Doomsayer's Bell");
  const dmFx = shield.effects.find((e) => e.name === "Guardian skills empowered").toObject(); delete dmFx._id;
  const mkRing = async (name) => { const d = bell.toObject(); delete d._id; d.name = name; d.system.props.isEquipped = false; d.effects = [{ ...dmFx, disabled: true }]; return (await bl.createEmbeddedDocuments("Item", [d]))[0]; };
  const r1 = await mkRing("Test DM Ring A"), r2 = await mkRing("Test DM Ring B");
  await INV.setEquipSlot(bl, "accessory1", r1.id); await INV.setEquipSlot(bl, "accessory2", r2.id); await settle();
  const s5 = { sl: SL(bl, dm), named: named(bl, "Defensive Mastery"), pm: pm(dm) };
  ok("S5 Defensive Mastery 2 + 1 + 1 + 1 = 5", s5.sl === 5 && s5.named === 5 && s5.pm.level === 2 && s5.pm.bonuses.length === 3, s5);

  // ── Hina + The Selfless ──
  const hina = game.actors.getName("Hina");
  const selfless = hina.items.get("SCdL3yGW9VO3LnOC");
  const own = hina.items.get("2wtmJwJBfSFmwHq8");
  const ownData = own.toObject();
  const armorProt = () => hina.items.find((i) => i.name === "Protect" && i.system.container === selfless.id);
  const before = { sl: SL(hina, own), pm: pm(own) };
  out.info.hinaBefore = before;
  const r = await INV.setEquipSlot(hina, "armor", selfless.id); await settle();
  out.info.equipSelfless = r;
  // S2 learned 1 + The Selfless +1 = 2, one reaction card (own), one menu entry
  const s2 = { worn: selfless.system.props.isEquipped, sl: SL(hina, own), slArmorCopy: SL(hina, armorProt()), named: named(hina, "Protect"), rsl: RF.evaluate("SL", { reactorActor: hina, firingSkill: own }), pm: pm(own), carriers: carriers(hina, "Protect"), menu: await menu(hina, "Protect") };
  ok("S2 Hina Protect 1 learned + The Selfless = 2, one card (own)", s2.worn && s2.sl === 2 && s2.slArmorCopy === 2 && s2.named === 2 && s2.rsl === 2 && s2.pm.level === 1 && s2.pm.bonuses.join() === "+4 The Selfless:1" && s2.carriers.join() === "own" && s2.menu.length <= 1, s2);
  // S3 she never learned it: The Selfless alone = 1, the armor's copy is the card
  await hina.deleteEmbeddedDocuments("Item", [own.id]); await settle();
  const s3 = { sl: SL(hina, armorProt()), named: named(hina, "Protect"), pm: pm(armorProt()), carriers: carriers(hina, "Protect") };
  ok("S3 no learned Protect + The Selfless = 1, armor copy is the card, menu shows 1 plain", s3.sl === 1 && s3.named === 1 && s3.pm.level === 1 && !s3.pm.bonuses.length && s3.carriers.join() === "+4 The Selfless", s3);
  // S4 a second item granting Protect (accessory with a Protect copy) → one Protect at SL 2
  const d = hina.items.find((i) => String(i.system?.props?.item_type).toLowerCase() === "accessory")?.toObject() ?? bell.toObject();
  delete d._id; d.name = "Test Protect Charm"; d.system.props.isEquipped = false; d.effects = [];
  // migrated world (Part 2b): the copy is a level-0 vehicle, the amount is the item's "+1 Protect" effect
  const armorGrant = selfless.effects.find((e) => (e.changes ?? []).some((c) => c.key === "flags.fabula-ultima-companion.skill_level_bonus_protect"));
  if (armorGrant) { const g = armorGrant.toObject(); delete g._id; g.disabled = true; d.effects = [g]; }
  const [charm] = await hina.createEmbeddedDocuments("Item", [d]);
  const cd = armorProt().toObject(); delete cd._id; cd.system.container = charm.id;
  const [charmProt] = await hina.createEmbeddedDocuments("Item", [cd]);
  const slot = slotOf(hina, charm.id);
  out.info.charmEquip = await INV.setEquipSlot(hina, slot, charm.id); await settle();
  const s4 = { slot, sl: SL(hina, armorProt()), slCharm: SL(hina, charmProt), carriers: carriers(hina, "Protect"), menu: await menu(hina, "Protect"), pm: pm(armorProt()) };
  ok("S4 two items grant Protect, none learned → ONE Protect at SL 2", s4.sl === 2 && s4.slCharm === 2 && s4.carriers.length === 1 && s4.menu.length === 1, s4);
  // S7 she learns Protect again → learned 1 + 2 items = 3, the card is hers
  const [own2] = await hina.createEmbeddedDocuments("Item", [ownData]); await settle();
  const s7 = { sl: SL(hina, own2), carriers: carriers(hina, "Protect"), pm: pm(own2) };
  ok("S7 learned again: 1 + 1 + 1 = 3, the card is her own", s7.sl === 3 && s7.carriers.join() === "own" && s7.pm.level === 1 && s7.pm.bonuses.length === 2, s7);
  // S8 take everything off → 1 (learned only)
  await INV.setEquipSlot(hina, slot, null); await INV.setEquipSlot(hina, "armor", null); await settle();
  const s8 = { sl: SL(hina, own2), carriers: carriers(hina, "Protect"), selflessWorn: selfless.system.props.isEquipped };
  ok("S8 gear off → Protect 1, one card", s8.sl === 1 && s8.carriers.join() === "own" && !s8.selflessWorn, s8);
  // S9 unworn gear copy nobody learned still reads its stored level (previews) but is not a card
  await hina.deleteEmbeddedDocuments("Item", [own2.id]); await settle();
  const s9 = { sl: SL(hina, armorProt()), carriers: carriers(hina, "Protect") };
  ok("S9 unworn, not learned: preview SL 1, no card", s9.sl === 1 && s9.carriers.length === 0, s9);

  // ── S10 Blanche takes the cape off: its Provoke (new format) still previews 1 ──
  const cape = bl.items.find((i) => i.name === "Matador Cape");
  await INV.setEquipSlot(bl, slotOf(bl, cape.id) ?? "accessory1", null); await settle();
  const capeProv2 = bl.items.find((i) => i.name === "Provoke");
  const s10 = { worn: cape.system.props.isEquipped, sl: SL(bl, capeProv2), rsl: RF.evaluate("SL", { reactorActor: bl, firingSkill: capeProv2 }), pm: pm(capeProv2), carriers: carriers(bl, "Provoke") };
  ok("S10 cape off: Provoke previews 1 (SL, reaction SL, menu), no card", !s10.worn && s10.sl === 1 && s10.rsl === 1 && s10.pm.level === 1 && s10.carriers.length === 0, s10);

  // ── S11 The Selfless in the NEW format (what Part 2 writes): "+1 Protect" effect (hidden), stored copy 0 ──
  const fx = { name: "Protect SL+1", img: "icons/svg/upgrade.svg", disabled: !selfless.system.props.isEquipped, transfer: true,
    changes: [{ key: "flags.fabula-ultima-companion.skill_level_bonus_protect", mode: 2, value: "${isEquipped ? 1 : 0}$", priority: null }],
    flags: { "fabula-ultima-companion": { hidden: true, gearSkillGrant: true } } };
  // migrated world (Part 2b): the armor already states it; else write it here
  const fxName = selfless.effects.find((e) => (e.changes ?? []).some((c) => c.key === fx.changes[0].key))?.name;
  out.info.s11migrated = fxName ?? null;
  if (fxName) fx.name = fxName; else await selfless.createEmbeddedDocuments("ActiveEffect", [fx]);
  await armorProt().update({ "system.props.level": 0 }); await settle();
  const PE = await import(M + "party-menu/party-menu-effects.js");
  const statusRows = () => PE.effectRowsOf(hina).map((r) => r.name);
  // unworn, not learned (state after S9): preview 1, reaction 1, no card
  const s11a = { sl: SL(hina, armorProt()), rsl: RF.evaluate("SL", { reactorActor: hina, firingSkill: armorProt() }), pm: pm(armorProt()), carriers: carriers(hina, "Protect") };
  ok("S11a new format, unworn: preview 1, reaction SL 1, menu 1, no card", s11a.sl === 1 && s11a.rsl === 1 && s11a.pm.level === 1 && s11a.carriers.length === 0, s11a);
  await INV.setEquipSlot(hina, "armor", selfless.id); await settle();
  const s11b = { worn: selfless.system.props.isEquipped, fxOn: selfless.effects.find((e) => e.name === fx.name)?.disabled === false, sl: SL(hina, armorProt()), rsl: RF.evaluate("SL", { reactorActor: hina, firingSkill: armorProt() }), pm: pm(armorProt()), carriers: carriers(hina, "Protect"), statusRow: statusRows().includes(fx.name) };
  ok("S11b new format, worn: SL 1, card from the armor, NOT on the Status page", s11b.worn && s11b.fxOn && s11b.sl === 1 && s11b.rsl === 1 && s11b.pm.level === 1 && !s11b.pm.bonuses.length && s11b.carriers.join() === "+4 The Selfless" && !s11b.statusRow, s11b);
  const [own3] = await hina.createEmbeddedDocuments("Item", [ownData]); await settle();
  const s11c = { sl: SL(hina, own3), pm: pm(own3), carriers: carriers(hina, "Protect") };
  ok("S11c new format + learned: 1 + 1 = 2, her own card, menu 1 ▲ The Selfless +1", s11c.sl === 2 && s11c.pm.level === 1 && s11c.pm.bonuses.join() === "+4 The Selfless:1" && s11c.carriers.join() === "own", s11c);

  // ── S12 (Part 3) a copy's own level is never an amount: a worn charm holding Protect at "3" with NO "+N" adds nothing ──
  const od = (hina.items.find((i) => String(i.system?.props?.item_type).toLowerCase() === "accessory") ?? bell).toObject();
  delete od._id; od.name = "Test Old-Format Charm"; od.system.props.isEquipped = false; od.effects = [];
  const [oldCharm] = await hina.createEmbeddedDocuments("Item", [od]);
  const ocd = own3.toObject(); delete ocd._id; ocd.system.container = oldCharm.id; ocd.system.props.level = "3";
  await hina.createEmbeddedDocuments("Item", [ocd]);
  await INV.setEquipSlot(hina, slotOf(hina, oldCharm.id) ?? "accessory1", oldCharm.id); await settle();
  const s12 = { worn: oldCharm.system.props.isEquipped, sl: SL(hina, own3), pm: pm(own3), carriers: carriers(hina, "Protect") };
  ok("S12 Part 3: worn charm with a level-3 copy and no +N adds nothing (still 1 + The Selfless 1 = 2)", s12.worn && s12.sl === 2 && s12.pm.bonuses.join() === "+4 The Selfless:1" && s12.carriers.join() === "own", s12);

  // ── S6 an item-only skill (Zarg, Apple o' Archer worn): still SL 1, one entry ──
  const zarg = game.actors.getName("Zarg");
  const apple = zarg.items.find((i) => i.name === "Apple o' Archer" && i.system.container);
  if (apple) {
    const s6 = { sl: SL(zarg, apple), pm: pm(apple), menu: await menu(zarg, "Apple o' Archer") };
    ok("S6 item-only skill (Apple o' Archer) SL 1, plain in the menu", s6.sl === 1 && s6.pm.level === 1 && !s6.pm.bonuses.length, s6);
  } else out.info.s6 = "Zarg has no Apple o' Archer in this snapshot";
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 900)); }
return out;
