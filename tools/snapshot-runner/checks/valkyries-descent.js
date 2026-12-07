// Valkyrie's Descent gacha set + banner (2026-12-07, feat/gacha-gws).
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gws --port 30192 --code feat/gacha-gws --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const safe = async (name, fn) => { try { await fn(); } catch (e) { out.errors.push(`${name}: ${String(e?.stack ?? e).slice(0, 700)}`); ok(name, false, "threw"); } };
const KEYS = /Jump|Landed|Flying|pk_|jp_|ev_|vc_|Valkyrie|free_action|carrier|pierce/i;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (lvl) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (KEYS.test(s) && out.lines.length < 2500) out.lines.push(`${lvl} ${s.slice(0, 300)}`); if (lvl === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); };
console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); };
console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
const ID = { pike: "VkdPike000000001", jump: "VkdJump000000001", land: "VkdJumpLand00001", pikePsv: "VkdPikePsv000001", plate: "VkdPlate00000001",
  circ: "VkdCirclet000001", set: "VkdSetDef0000001", t3: "VkdValkChoice001", banner: "GachaBnrValkyri1" };
for (let i = 0; i < 240 && !game.tables.get(ID.banner); i++) await wait(250);
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
if (game.paused) await game.togglePause(false, true);
const W = (id) => game.items.get(id);
const P = (id) => W(id)?.system?.props ?? {};
const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
const SF = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
const { applyEquipmentSwap } = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
const scene = canvas.scene ?? game.scenes.active ?? game.scenes.contents[0];

await safe("data", async () => {
  const pcs = [ID.pike, ID.plate, ID.circ].map((id) => `${W(id)?.name}:${P(id).item_rarity}:${P(id).item_cost}:${/forge-vtt/.test(W(id)?.img ?? "")}:${P(id).set_name}`);
  out.data = { pcs, set: Object.values(P(ID.set).set_bonus_table ?? {}).map((r) => `${r.pieces}:${r.bonus_ae_ref || r.bonus_skill_ref}`),
    pike: `${P(ID.pike).category}|${P(ID.pike).hand_slots}|${P(ID.pike).weapon_range}|${P(ID.pike).rolled_atr1}+${P(ID.pike).rolled_atr2}|${P(ID.pike).check_bonus}|${P(ID.pike).damage_bonus}`,
    land: { hidden: P(ID.land).menu_hidden, mult: W(ID.land)?.flags?.[NS]?.carrierAttack?.damageMult, kw: P(ID.land).action_keywords },
    plate: `${P(ID.plate).isMartial}|${P(ID.plate).item_baseDef}|${P(ID.plate).item_baseMdef}`, plateAes: W(ID.plate)?.effects?.map((e) => e.name) };
  ok("three pieces Rare, priced, Forge icons, set name", pcs.every((s) => /:Rare:\d+:true:Valkyrie's Descent$/.test(s)), pcs);
  ok("set table", JSON.stringify(out.data.set) === `["2:Valkyrie's Descent: Lance Mastery","3:Valkyrie's Choice"]`, out.data.set);
  ok("Pike stats", out.data.pike === "Spear|Two-handed|Melee|DEX+MIG|1|12", out.data.pike);
  ok("Jump Landing hidden carrier ×1.25 pierce", out.data.land.hidden === true && out.data.land.mult === 1.25 && out.data.land.kw === "pierce", out.data.land);
  ok("Plate martial 11 / +1 with armor effects", out.data.plate === "true|11|1" && ["Armor DEF", "Armor MDEF"].every((n) => out.data.plateAes?.includes(n)), out.data);
  const { listBanners } = await import(`/modules/${NS}/scripts/gacha-system/gacha-banners.js`);
  const b = listBanners().find((x) => x.name === "Valkyrie's Descent");
  out.banner = b ? { epithet: b.epithet, lead: b.lead?.name, fillers: (b.fillerSets ?? []).map((s) => s.setName ?? s) } : null;
  ok("banner listed with epithet + Last Hope filler", !!b && out.banner.epithet === "Feathers and Falling Stars" && /Last Hope/.test(JSON.stringify(out.banner)), out.banner);
  ok("Last Hope pieces Rare", ["2NJdGZQYdJMBeGGV", "tB1aPVmJEHhFU0ok", "tSjnChD08DRG7Ox5"].every((id) => P(id).item_rarity === "Rare"), ["2NJdGZQYdJMBeGGV", "tB1aPVmJEHhFU0ok", "tSjnChD08DRG7Ox5"].map((id) => `${W(id)?.name}:${P(id).item_rarity}`));
});

async function makeHero(name, ids, main, armor, acc) {
  const src = game.actors.getName("Hina").toObject(); delete src._id; src.name = name;
  const hero = await Actor.create(src);
  const ws = hero.effects.filter((e) => e.flags?.[NS]?.innerWellspring || /wellspring/i.test(e.name ?? "")).map((e) => e.id);
  if (ws.length) await hero.deleteEmbeddedDocuments("ActiveEffect", ws);
  const charm = hero.items.filter((i) => /Life Charm/i.test(i.name)).map((i) => i.id);
  if (charm.length) await hero.deleteEmbeddedDocuments("Item", charm);
  const got = {};
  for (const id of ids) {
    const s = W(id).toObject(); delete s._id; s.system.props.isEquipped = false;
    const [top] = await hero.createEmbeddedDocuments("Item", [s]);
    const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; delete d.folder; d.system.container = top.id; return d; });
    if (kids.length) await hero.createEmbeddedDocuments("Item", kids);
    got[id] = top;
  }
  await wait(1500);
  const acc2 = hero.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped && i.system.props.item_type === "accessory" && i.id !== got[acc].id)[0];
  await applyEquipmentSwap(hero, { main: got[main].id, off: null, accessory1: got[acc].id, accessory2: acc2?.id ?? null });
  await hero.updateEmbeddedDocuments("Item", hero.items.filter((i) => !i.system?.container && String(i.system?.props?.item_type) === "armor").map((i) => ({ _id: i.id, "system.props.isEquipped": i.id === got[armor].id })));
  await wait(2500);
  return { hero, got };
}
let H = null;
await safe("hero", async () => {
  H = await makeHero("Valkyrie Hero", [ID.pike, ID.plate, ID.circ], ID.pike, ID.plate, ID.circ);
  const a = H.hero;
  const f = a.flags?.[NS] ?? {};
  out.hero = { granted: a.items.filter((i) => ["Valkyrie's Choice"].includes(i.name)).map((i) => i.name), jump: !!a.items.find((i) => i.name === "Jump"),
    kw: f.weapon_keywords_spear, pierce: f.pierce_miss_pct, def: a.system.props.defense, mdef: a.system.props.magic_defense,
    eq: a.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped).map((i) => i.name),
    acc: SF.resolveAccuracyParts({ actor: a, kind: "melee", attrs: ["DEX", "MIG"], weaponKey: "spear" }).filter((p) => /Circlet/.test(p.source)).map((p) => p.amount) };
  ok("hero: 3pc skill, Jump owned, Lance Mastery flag pierce, Circlet 75 % + spear +1 Acc", out.hero.granted.length === 1 && out.hero.jump && out.hero.kw === "pierce" && Number(out.hero.pierce) === 75 && out.hero.acc.reduce((s, x) => s + x, 0) === 1, out.hero);
});

await safe("jump cycle", async () => {
  const a = H.hero;
  const jump = a.items.find((i) => i.name === "Jump"); const psv = a.items.find((i) => i.name === "Valkyrie Pike (Passive)");
  const td = await a.getTokenDocument({ x: 1400, y: 1400 }); const tdo = td.toObject(); tdo.actorLink = true;
  const [tok] = await scene.createEmbeddedDocuments("Token", [tdo]);
  H.tok = tok;
  const has = (n) => a.effects.filter((e) => e.name === n && !e.disabled).length;
  for (const l of ["jp_fly", "jp_mark"]) await SE.applyEffectRow(Object.values(jump.system.props.effect_table).find((r) => r.effect_label === l), { casterActor: a, reactorActor: a, reactorToken: tok, payload: {}, skill: jump });
  await wait(500);
  const afterJump = { flying: has("Flying"), jumping: has("Jumping") };
  const r = () => SF.buildSkillResolver({ actor: a, payload: null, skill: null, round: 1 });
  const gateLand = SF.evaluateFormula("AE_COUNT_JUMPING > 0 && AE_COUNT_FLYING > 0", r(), -1);
  const row = (l) => Object.values(psv.system.props.effect_table).find((x) => x.effect_label === l);
  for (const l of ["pk_unmark", "pk_unfly", "pk_landed"]) await SE.applyEffectRow(row(l), { casterActor: a, reactorActor: a, reactorToken: tok, payload: {}, skill: psv });
  await wait(500);
  const afterLand = { flying: has("Flying"), jumping: has("Jumping"), landed: has("Landed"), jumpAvail: SF.evaluateFormula(P(ID.jump).availability_formula, r(), -1) };
  out.jump = { afterJump, gateLand, afterLand };
  ok("Jump: Flying + Jumping; landing gate reads 1", afterJump.flying === 1 && afterJump.jumping === 1 && gateLand === 1, out.jump);
  ok("Landing: Flying + Jumping gone, Landed on, Jump unavailable", afterLand.flying === 0 && afterLand.jumping === 0 && afterLand.landed === 1 && afterLand.jumpAvail === 0, out.jump);
  for (const e of a.effects.filter((x) => ["Landed", "Flying", "Jumping"].includes(x.name))) { try { await e.delete(); } catch {} }
});

await safe("sim fight", async () => {
  const a = H.hero;
  const dd = game.actors.getName("Test Target Enemy").toObject(); delete dd._id; dd.name = "VK Dummy";
  dd.system.props.max_hp = 3000; dd.system.props.current_hp = 3000;
  const dummy = await Actor.create(dd);
  const log = []; const dmg = [];
  const h1 = Hooks.on("createActiveEffect", (e) => { if (["Flying", "Jumping", "Landed"].includes(e.name) && /Valkyrie Hero/.test(e.parent?.name ?? "")) log.push(`+${e.name}@${game.combat?.round ?? "?"}`); });
  const h3 = Hooks.on("deleteActiveEffect", (e) => { if (["Flying", "Jumping", "Landed"].includes(e.name) && /Valkyrie Hero/.test(e.parent?.name ?? "")) log.push(`-${e.name}@${game.combat?.round ?? "?"}`); });
  const h4 = Hooks.on("updateActor", (act, ch) => { const v = ch?.system?.props?.current_hp; if (v !== undefined && /VK Dummy/.test(act.name)) dmg.push(v); });
  let res = null;
  try {
    res = await FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [a.uuid], maxRounds: 4, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
      scripts: [{ caster: a.uuid, skill: "Jump", targets: "self" }] });
  } catch (e) { out.simError = String(e?.stack ?? e).slice(0, 600); }
  for (const [n, h] of [["createActiveEffect", h1], ["deleteActiveEffect", h3], ["updateActor", h4]]) Hooks.off(n, h);
  out.sim = { log, dmg, simError: out.simError ?? null, lines: out.lines.filter((l) => /pk_|Jump Landing|free_action|Jumping|Landed/i.test(l)).slice(-40) };
  ok("sim: Jump → Flying + Jumping", log.includes("+Jumping@?") || log.some((l) => l.startsWith("+Jumping")), out.sim.log);
  ok("sim: landing removes Jumping and adds Landed", log.some((l) => l.startsWith("-Jumping")) && log.some((l) => l.startsWith("+Landed")), out.sim.log);
  ok("sim: Jump Landing attack fired", out.lines.some((l) => /Jump Landing/.test(l) && /free|carrier|TARGET|DECLARE|Attack/i.test(l)), out.sim.lines);
  ok("sim: dummy took damage", dmg.length > 0, out.sim.dmg);
  try { await dummy.delete(); } catch {}
});

console.log = oL; console.warn = oW; console.error = oE;
try { await H?.tok?.delete(); } catch {}
try { await H?.hero?.delete(); } catch {}
return out;
