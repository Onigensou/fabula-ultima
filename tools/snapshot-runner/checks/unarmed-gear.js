// Unarmed strikes + Beowulf / Rocket Punch / Therion Ripper + Akromorphosis (to-do 28). Runner only.
//   node bin/run.mjs --snapshot <snap> --port 30181 --code <ref> --eval ../snapshot-runner/checks/unarmed-gear.js --dump <out>
// `window.__UG_DOCS` (tools/safe-edit/lib/unarmed-gear-docs.js output) puts the documents in when the
// snapshot's world does not have them yet; without it the world's own documents are tested.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error;
console.error = (...a) => { const s = a.map((x) => x?.stack ?? x?.message ?? String(x)).join(" "); if (!/Invalid Asset|texture/i.test(s)) out.errors.push(s.slice(0, 300)); return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.test; i++) await wait(250);
await wait(1000);

const M = (f) => import(`/modules/${NS}/scripts/${f}`);
const S = await M("battle-director/snapshot.js"), E = await M("battle-director/equipment-swap.js"), U = await M("shared/unarmed.js"),
  P = await M("battle-director/weapon-mode-picker.js"), F = await M("battle-director/skill-formulas.js"), FX = await M("battle-director/skill-effects.js");

// ── documents ──
const DOCS = globalThis.__UG_DOCS ?? null;
if (DOCS) for (const d of DOCS.world) {
  const cur = game.items.get(d._id);
  if (cur) await cur.delete();
  await Item.create(d, { keepId: true });
}
const W = { beowulf: "Bu3U5MhkxzFhZjRa", rocket: "5CjAC78JMmlcO744", therion: "7Qc6YoHblezkuamj" };
const AK = "Usk1AJGhBbHVbEVf", GA = "QKEsByx8YcbNIhlE";
const src = game.actors.getName("Keren");
const raw = src.toObject(); delete raw._id; raw.name = "UG Tester";
raw.items = raw.items.filter((i) => !["weapon", "shield", "accessory"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && i.system?.props?.skill_type === undefined);
raw.effects = [];
for (const k of ["main_hand", "off_hand", "accessory_name", "accessory2_name"]) raw.system.props[k] = "";
foundry.utils.setProperty(raw, `flags.${NS}.equipSlots`, {});
raw.prototypeToken = { ...raw.prototypeToken, actorLink: true };
const A = await Actor.create(raw);
const add = async (id, level) => {
  const top0 = game.items.get(id).toObject(); delete top0._id; if (level) { top0.system.props.level = String(level); top0.system.level = level; }
  const [top] = await A.createEmbeddedDocuments("Item", [top0]);
  const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; d.system.container = top.id; return d; });
  if (kids.length) await A.createEmbeddedDocuments("Item", kids);
  return top;
};
const td = (await A.getTokenDocument({ x: 500, y: 500 })).toObject(); delete td._id; td.actorLink = true;
const [tok] = await canvas.scene.createEmbeddedDocuments("Token", [td]);
const bundle = () => S.snapshotDirectorCombatant({ id: "ug", tokenDoc: tok, actorDoc: A, name: A.name }) ?? {};
const equip = async (main, off) => { await E.applyEquipmentSwap(A, { main: main?.id ?? null, off: off?.id ?? null, accessory1: null, accessory2: null }); await wait(80); };
const f = (expr, payload = null, skill = null) => F.evaluateFormula(expr, F.buildSkillResolver({ actor: A, payload, skill }), 0);

// enemies
const mk = async (name, species) => {
  const base = game.actors.find((a) => a.type && String(a.system?.props?.npc_rank ?? "") && String(a.system?.props?.species ?? "").toUpperCase() === species) ?? game.actors.getName("Test Target Enemy");
  const d = base.toObject(); delete d._id; d.name = name; d.items = []; d.effects = []; d.system.props.species = species;
  const a = await Actor.create(d); const t = (await a.getTokenDocument({ x: 900, y: 500 })).toObject(); delete t._id; t.disposition = -1;
  return (await canvas.scene.createEmbeddedDocuments("Token", [t]))[0];
};
const monster = await mk("UG Monster", "MONSTER"), beast = await mk("UG Beast", "BEAST"), construct = await mk("UG Construct", "CONSTRUCT");
const sim = async (weapon, targets, accept = []) => {
  const r = await FUCompanion.api.test.runDirectorAttackSimulate({ attackerTokenUuid: tok.uuid, targetTokenUuids: targets.map((t) => t.uuid), pendingPasses: [weapon], force: { rA: 10, rB: 9 }, acceptReactions: accept });
  const ar = r?.passes?.[0]?.actionResult;
  return { ok: r?.ok, reason: r?.reason, rows: (ar?.perTargetResults ?? []).map((p) => ({ n: p.name, raw: p.rawDamage, hit: p.hit, def: p.defense })), total: ar?.roll?.total, scan: (ar?.reactionScanLog ?? []).map((x) => JSON.stringify(x).slice(0, 140)).slice(0, 6), acc: (ar?.acceptedCardReactions ?? []).length };
};

try {
  // 1. Unarmed strike
  await equip(null, null);
  let b = bundle();
  ok("empty hands: main + off unarmed", b.weapon?.unarmed && b.offWeapon?.unarmed, { m: b.weapon?.name, o: b.offWeapon?.name });
  ok("unarmed profile DEX+MIG, +0, Physical, Melee, Brawling", b.weapon?.A1 === "DEX" && b.weapon?.A2 === "MIG" && b.weapon?.damageType === "Physical" && b.weapon?.range === "Melee" && b.weapon?.weaponType === "Brawling", b.weapon);
  ok("two empty hands: two-weapon fighting", b.canTwoWeaponFight === true);
  ok("HAS_WEAPON_CATEGORY_BRAWLING / HAS_MELEE_WEAPON count an empty hand", f("HAS_WEAPON_CATEGORY_BRAWLING") === 1 && f("HAS_MELEE_WEAPON") === 1 && f("HAS_WEAPON_CATEGORY_SWORD") === 0);
  ok("nothing embedded", !A.items.getName("Unarmed Strike"));
  let r = await sim(b.weapon, [beast]);
  ok("unarmed attack resolves", r.ok !== false && r.rows.length === 1, r);

  const beowulf = await add(W.beowulf), rocket = await add(W.rocket), therion = await add(W.therion), rocket2 = await add(W.rocket);
  await equip(beowulf, null); b = bundle();
  ok("one weapon: off hand unarmed, no pair (Heavy + Brawling)", b.weapon?.name === "Beowulf" && b.offWeapon?.unarmed && !b.canTwoWeaponFight, { m: b.weapon?.name, o: b.offWeapon?.name, t: b.canTwoWeaponFight });
  await equip(rocket, null); b = bundle();
  ok("Brawling + empty hand pairs", b.canTwoWeaponFight === true && b.offWeapon?.unarmed);
  const two = game.items.find((i) => i.system?.props?.item_type === "weapon" && /two/i.test(i.system.props.hand_slots ?? "") && i.system.props.rolled_atr1);
  const twoItem = await add(two.id); await equip(twoItem, null); b = bundle();
  ok("two-handed weapon: no unarmed strike", b.weapon && !b.offWeapon, { m: b.weapon?.name, o: b.offWeapon?.name });
  const sh = await add(game.items.find((i) => i.system?.props?.item_type === "shield").id);
  await equip(beowulf, sh); b = bundle();
  ok("weapon + shield: no unarmed strike", !b.offWeapon, b.offWeapon?.name);
  const npcB = S.snapshotDirectorCombatant({ id: "ugm", tokenDoc: monster, actorDoc: monster.actor, name: "m" });
  ok("NPC: no unarmed strike", !npcB?.weapon && !npcB?.offWeapon);

  // 2. Beowulf
  await equip(beowulf, null); b = bundle();
  const be0 = await sim(b.weapon, [monster], []), be1 = await sim(b.weapon, [monster], ["Beowulf (Passive)"]), be2 = await sim(b.weapon, [beast], ["Beowulf (Passive)"]);
  ok("Beowulf: +5 to a Monster", be1.rows[0]?.raw === be0.rows[0]?.raw + 5, { be0, be1 });
  const be3 = await sim(b.weapon, [beast], []);
  ok("Beowulf: no bonus on a Beast", be2.rows[0]?.raw === be3.rows[0]?.raw, { be2, be3 });

  // 3. Rocket Punch
  await equip(rocket, rocket2); b = bundle();
  ok("Rocket Punch: range choice on both hands", b.weapon?.rangeChoice && b.offWeapon?.rangeChoice && b.weapon.range === "Melee" && b.canTwoWeaponFight);
  const sw = P.applySwingRanges([b.weapon, b.offWeapon], ["Ranged", "Melee"]);
  ok("ranges apply per swing", sw[0].range === "Ranged" && sw[1].range === "Melee");
  const forced = await P.pickSwingRanges({ director: null, weapons: [b.weapon, b.offWeapon], force: "melee" });
  const locked = await P.pickSwingRanges({ director: null, weapons: [b.weapon], rangeBlock: { melee: "Snared", ranged: null } });
  ok("forced / locked ranges need no prompt", forced.join() === "Melee,Melee" && locked.join() === "Ranged", { forced, locked });
  const flyer = { tokenUuid: "x", name: "Fly", targetingBlocks: [{ aeName: "Flying", ranges: ["melee"], bypass: "" }] };
  const gate = (w) => S.applyAttackRangeGate([flyer], w, A).length;
  ok("Ranged reaches Flying, Melee does not", gate(sw[0]) === 1 && gate(sw[1]) === 0);
  const psv = A.items.find((i) => i.name === "Rocket Punch (Passive)" && i.system.container === rocket.id);
  ok("after attacking: fires on the last swing only", f("CARRIER_WEAPON_ATTACK_DONE", { attackWeaponUuids: [rocket.uuid, "z"], attackPassesLeft: 0 }, psv) === 1
    && f("CARRIER_WEAPON_ATTACK_DONE", { attackWeaponUuids: [rocket.uuid], attackPassesLeft: 1 }, psv) === 0
    && f("CARRIER_WEAPON_ATTACK_DONE", { attackWeaponUuids: ["z"], attackPassesLeft: 0 }, psv) === 0);
  await FX.applyEffectRow?.({}, {}).catch?.(() => null);
  await rocket.setFlag(NS, "hiddenUntilBattleEnd", "action");
  const slotsHidden = E.gatherEquipmentSlots(A).slots.find((s) => s.key === "main").candidates.map((c) => c.id ?? c.itemId);
  const n = await FX.restoreActionHiddenItems(A);
  const slotsBack = E.gatherEquipmentSlots(A).slots.find((s) => s.key === "main").candidates.map((c) => c.id ?? c.itemId);
  ok("locked out of the Equipment card, then back", !slotsHidden.includes(rocket.id) && slotsBack.includes(rocket.id) && n === 1, { slotsHidden, slotsBack, n });

  // 4. Therion Ripper without Akromorphosis
  await equip(therion, null); b = bundle();
  ok("Ripper: Brawling, Melee by default", b.weapon?.weaponType === "Brawling" && b.weapon?.range === "Melee");
  const t0 = await sim(b.weapon, [beast], []), t1 = await sim(b.weapon, [beast], ["Therion Ripper (Passive)"]);
  ok("Ripper: no bonus without Akromorphosis", t0.rows[0]?.raw === t1.rows[0]?.raw, { t0, t1 });

  // 5. Akromorphosis SL 3
  const ak = await add(AK, 3); await wait(80);
  ok("SL_AKROMORPHOSIS = 3", f("SL_AKROMORPHOSIS") === 3, f("SL_AKROMORPHOSIS"));
  const t2 = await sim(b.weapon, [beast], ["Therion Ripper (Passive)"]);
  ok("Ripper: +SL", t2.rows[0]?.raw === t0.rows[0]?.raw + 3, { t0, t2 });
  const t3 = await sim(b.weapon, [beast], ["Akromorphosis"]);
  ok("Akromorphosis damage is not for the Ripper", t3.rows[0]?.raw === t0.rows[0]?.raw, t3);
  await equip(null, null); b = bundle();
  const u0 = await sim(b.weapon, [beast], []), u1 = await sim(b.weapon, [beast], ["Akromorphosis"]);
  ok("unarmed: +6 + SL x 2 = 12", u1.rows[0]?.raw === u0.rows[0]?.raw + 12, { u0, u1 });
  const probe = await FUCompanion.api.test.probeCardReactions({ casterTokenUuid: tok.uuid, targetTokenUuids: [beast.uuid], attack: true });
  out.probe = (probe?.candidates ?? []).map((c) => ({ n: c.carrierName ?? c.name, fired: c.fired, av: c.available, ch: c.changedFields, why: c.reason }));
  ok("unarmed: accuracy candidate available", out.probe.some((c) => c.n === "Akromorphosis" && (c.fired || c.av)), out.probe);

  const setCat = async (c) => { await A.deleteEmbeddedDocuments("ActiveEffect", A.effects.filter((e) => /^Akromorphosis: /.test(e.name)).map((e) => e.id)); if (c) { const e = ak.effects.getName(`Akromorphosis: ${c}`).toObject(); delete e._id; await A.createEmbeddedDocuments("ActiveEffect", [e]); } await wait(60); };
  await setCat("Bow"); await equip(therion, null); b = bundle();
  ok("Bow: Ripper and empty hand are Bow + Ranged and pair", b.weapon?.weaponType === "Bow" && b.weapon?.range === "Ranged" && b.offWeapon?.weaponType === "Bow" && b.canTwoWeaponFight, { m: b.weapon?.weaponType, o: b.offWeapon?.weaponType, t: b.canTwoWeaponFight });
  ok("HAS_RANGED_WEAPON / used-weapon category follow", f("HAS_RANGED_WEAPON") === 1 && f("USED_WEAPON_CATEGORY_IS_BOW", { weaponUuid: therion.uuid, sourceActorUuid: A.uuid }) === 1 && f("USED_WEAPON_CATEGORY_IS_BOW", { weaponUuid: "Item.bwqZvS4NXw7bCrmV", sourceActorUuid: A.uuid }) === 1);
  ok("the choice does not touch other weapons", f("USED_WEAPON_CATEGORY_IS_BOW", { weaponUuid: rocket.uuid, sourceActorUuid: A.uuid }) === 0);

  // 6. Greater Akromorphosis
  const ga = await add(GA); await setCat(null); await equip(therion, null); await wait(80); b = bundle();
  const ins = S.attrDieSize(construct.actor, "INS"), def = Number(construct.actor.system.props.defense);
  const g0 = await sim(b.weapon, [construct], []);
  ok("Brawling: Defense = target's INS die", b.weapon?.targetsInsight === true && ins !== def && g0.rows[0]?.def === ins, { ins, def, g0 });
  await equip(beowulf, null); let bb = bundle();
  ok("other weapons still use Defense", !bb.weapon?.targetsInsight);
  await setCat("Sword"); await equip(therion, null); b = bundle();
  const s1 = await sim(b.weapon, [beast], ["Greater Akromorphosis"]), s2 = await sim(b.weapon, [beast, monster], ["Greater Akromorphosis"]), s0 = await sim(b.weapon, [beast, monster], []);
  ok("Sword: +5 on 2+ targets only", s2.rows[0]?.raw === s0.rows[0]?.raw + 5 && s1.rows[0]?.raw === s0.rows[0]?.raw && !b.weapon.targetsInsight, { s0, s1, s2 });
  await setCat("Heavy"); b = bundle();
  const h0 = await sim(b.weapon, [construct], []), h1 = await sim(b.weapon, [construct], ["Greater Akromorphosis"]), h2 = await sim(b.weapon, [beast], ["Greater Akromorphosis"]), h3 = await sim(b.weapon, [beast], []);
  ok("Heavy: +5 to a Construct, not to a bare Beast", h1.rows[0]?.raw === h0.rows[0]?.raw + 5 && h2.rows[0]?.raw === h3.rows[0]?.raw, { h0, h1, h2, h3 });
  const shd = game.items.find((i) => i.system?.props?.item_type === "shield").toObject(); delete shd._id; shd.system.props.isEquipped = true;
  await beast.actor.createEmbeddedDocuments("Item", [shd]);
  const h4 = await sim(b.weapon, [beast], ["Greater Akromorphosis"]);
  ok("Heavy: +5 to a shield bearer", h4.rows[0]?.raw === h3.rows[0]?.raw + 5, { h3, h4 });
  await setCat("Spear"); b = bundle();
  ok("Spear: the Ripper reaches Flying, another weapon does not", b.weapon?.canMeleeFlying === true);
  await equip(rocket, null); bb = bundle();
  ok("Spear: Rocket Punch (Melee) does not reach Flying", bb.weapon?.canMeleeFlying === false && bb.offWeapon?.canMeleeFlying === true);
  ok("Akromorphosis option menu has 9 categories", Object.values(ak.system.props.effect_table)[0].menu_option_refs.split(",").length === 9);
} catch (e) { out.fails.push("THROW"); out.throw = String(e?.stack ?? e).slice(0, 900); }
console.error = oE;
out.total = Object.keys(out.steps).length;
out.errors = [...new Set(out.errors)].slice(0, 12);
return out;
