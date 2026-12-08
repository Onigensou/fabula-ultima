// Gearwright gacha set + banner (2026-12-07, feat/gacha-gws).
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gws --port 30191 --code feat/gacha-gws --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const safe = async (name, fn) => { try { await fn(); } catch (e) { out.errors.push(`${name}: ${String(e?.stack ?? e).slice(0, 700)}`); ok(name, false, "threw"); } };
const KEYS = /Heat|Overheat|Arquebus|gw_|gc_|gg_|pr_|od_|Reloaded|reveal_affinit|Gearwright|Primed|Overdrive|carrier/i;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (lvl) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (KEYS.test(s) && out.lines.length < 2500) out.lines.push(`${lvl} ${s.slice(0, 300)}`); if (lvl === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); };
console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); };
console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
const ID = { gun: "GwrArquebus00001", blast: "GwrHeatBlast0001", gunPsv: "GwrArqPsv0000001", coat: "GwrCoat000000001", coatPsv: "GwrCoatPsv000001",
  gog: "GwrGoggles000001", gogPsv: "GwrGoglPsv000001", set: "GwrSetDef0000001", t2: "GwrPrimed0000001", t3: "GwrOverdrive0001", banner: "GachaBnrGearwrt1" };
for (let i = 0; i < 240 && !game.tables.get(ID.banner); i++) await wait(250);
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
if (game.paused) await game.togglePause(false, true);
const W = (id) => game.items.get(id);
const P = (id) => W(id)?.system?.props ?? {};
const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
const SF = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
const RES = await import(`/modules/${NS}/scripts/shared/round-end-sweep.js`);
const { applyEquipmentSwap } = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
const scene = canvas.scene ?? game.scenes.active ?? game.scenes.contents[0];

// ── 1. data, journals, banner, filler ─────────────────────────────────────────
await safe("data", async () => {
  const pcs = [ID.gun, ID.coat, ID.gog].map((id) => `${W(id)?.name}:${P(id).item_rarity}:${P(id).item_cost}:${/forge-vtt/.test(W(id)?.img ?? "")}:${P(id).set_name}`);
  out.data = { pcs, set: Object.values(P(ID.set).set_bonus_table ?? {}).map((r) => `${r.pieces}:${r.bonus_skill_ref}`),
    gun: { cat: P(ID.gun).category, hands: P(ID.gun).hand_slots, range: P(ID.gun).weapon_range, a: `${P(ID.gun).rolled_atr1}+${P(ID.gun).rolled_atr2}`, cb: P(ID.gun).check_bonus, db: P(ID.gun).damage_bonus, mart: P(ID.gun).isMartial },
    blast: { carrier: P(ID.blast).attack_with_carrier, mult: W(ID.blast)?.flags?.[NS]?.carrierAttack?.damageMult, avail: P(ID.blast).availability_formula, container: W(ID.blast)?.system?.container, level: P(ID.blast).level },
    coatAes: W(ID.coat)?.effects?.map((e) => e.name), gunAes: W(ID.gun)?.effects?.map((e) => e.name), gogAes: W(ID.gog)?.effects?.map((e) => e.name),
    journals: [game.journal.get("OverheatedKwd001")?.name, game.journal.get("HeatGaugeKwd0001")?.name],
    filler: ["mODVDmjIfozcfERi", "2MAkZpclKVJH9Hvx", "GN7J22oyhK3BevNR"].map((id) => `${W(id)?.name}:${P(id).item_rarity}`) };
  ok("three pieces Rare, priced, Forge icons, set name", pcs.every((s) => /:Rare:\d+:true:Gearwright$/.test(s)), pcs);
  ok("set table 2:Primed 3:Overdrive", JSON.stringify(out.data.set) === '["2:Primed","3:Overdrive"]', out.data.set);
  ok("Arquebus: Firearm 2H ranged martial DEX+INS +1 HR+10", out.data.gun.cat === "Firearm" && out.data.gun.hands === "Two-handed" && out.data.gun.range === "Ranged" && out.data.gun.a === "DEX+INS" && String(out.data.gun.cb) === "1" && String(out.data.gun.db) === "10" && out.data.gun.mart === true, out.data.gun);
  ok("Heat Blast: carrier ×1.35, Heat + not-Overheated gate, contained, level 0", out.data.blast.carrier === true && out.data.blast.mult === 1.35 && /AE_CHARGES_HEAT >= 1/.test(out.data.blast.avail) && /AE_COUNT_OVERHEATED == 0/.test(out.data.blast.avail) && out.data.blast.container === ID.gun && out.data.blast.level === "0", out.data.blast);
  ok("Coat keeps Armor DEF/MDEF effects + SL grant", ["Armor DEF", "Armor MDEF"].every((n) => out.data.coatAes?.includes(n)) && out.data.coatAes?.some((n) => /SL\+1/.test(n)), out.data.coatAes);
  ok("gear SL grants on gun (2) + goggles (1)", out.data.gunAes?.filter((n) => /SL\+1/.test(n)).length === 2 && out.data.gogAes?.filter((n) => /SL\+1/.test(n)).length === 1, { gun: out.data.gunAes, gog: out.data.gogAes });
  ok("journals Overheated + Heat", out.data.journals[0] === "Overheated" && out.data.journals[1] === "Heat", out.data.journals);
  ok("Arm of the Law pieces Rare", out.data.filler.every((s) => s.endsWith(":Rare")), out.data.filler);
  const { listBanners } = await import(`/modules/${NS}/scripts/gacha-system/gacha-banners.js`);
  const b = listBanners().find((x) => x.name === "Gearwright");
  out.banner = b ? { epithet: b.epithet, main: b.mainSet?.setName ?? b.mainSet, lead: b.lead?.name, fillers: (b.fillerSets ?? []).map((s) => s.setName ?? s) } : null;
  ok("banner Gearwright: epithet, main set, lead Arquebus, filler Arm of the Law", !!b && out.banner.epithet === "The Barrel Never Cools" && /Arquebus/.test(JSON.stringify(out.banner)) && /Arm of the Law/.test(JSON.stringify(out.banner)), out.banner);
  const KR = await import(`/modules/${NS}/scripts/battle-director/keyword-registry.js`);
  out.kw = Object.keys(KR).slice(0, 20);
});

// ── 2. pure engine bits ──────────────────────────────────────────────────────
await safe("round-end countdown", async () => {
  const mk = (n) => ({ flags: { [NS]: { roundEndsLeft: n, directorAppliedBy: { lifetimeMode: "round_end" } } } });
  out.countdown = [RES.roundEndsLeftAfterSweep(mk(2)), RES.roundEndsLeftAfterSweep(mk(1)), RES.roundEndsLeftAfterSweep(mk(undefined)), RES.isRoundEndSwept(mk(2))];
  ok("roundEndsLeft 2 → keep (1); 1 / missing → remove", JSON.stringify(out.countdown) === "[1,null,null,true]", out.countdown);
});

// ── 3. hero with the three pieces ─────────────────────────────────────────────
async function makeHero(name, ids) {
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
  const acc2 = hero.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped && i.system.props.item_type === "accessory" && i.id !== got[ID.gog].id)[0];
  await applyEquipmentSwap(hero, { main: got[ID.gun].id, off: null, accessory1: got[ID.gog].id, accessory2: acc2?.id ?? null });
  await hero.updateEmbeddedDocuments("Item", hero.items.filter((i) => !i.system?.container && String(i.system?.props?.item_type) === "armor").map((i) => ({ _id: i.id, "system.props.isEquipped": i.id === got[ID.coat].id })));
  await wait(2500);
  return { hero, got };
}
let H = null;
await safe("hero", async () => {
  H = await makeHero("Gearwright Hero", [ID.gun, ID.coat, ID.gog]);
  const a = H.hero;
  out.hero = { granted: a.items.filter((i) => ["Primed", "Overdrive"].includes(i.name)).map((i) => i.name), blast: !!a.items.find((i) => i.name === "Heat Blast"),
    eq: a.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped).map((i) => i.name),
    mdef: a.system.props.magic_defense, def: a.system.props.defense };
  ok("hero: both set skills granted, Heat Blast owned, three pieces worn", out.hero.granted.length === 2 && out.hero.blast && ["Arquebus Mk. II", "Gunsmith's Coat", "Calibration Goggles"].every((n) => out.hero.eq.includes(n)), out.hero);
});

// accuracy key: an AE with check_mod_weapon_firearm reaches a firearm attack only
await safe("firearm accuracy key", async () => {
  const a = H.hero;
  const [ae] = await a.createEmbeddedDocuments("ActiveEffect", [{ name: "GW acc probe", changes: [{ key: "check_mod_weapon_firearm", mode: 2, value: "3" }], transfer: false, disabled: false }]);
  await wait(300);
  const probe = (p) => p.source === "GW acc probe";
  const fire = SF.resolveAccuracyParts({ actor: a, kind: "ranged", attrs: ["DEX", "INS"], weaponKey: "firearm" }).filter(probe);
  const bow = SF.resolveAccuracyParts({ actor: a, kind: "ranged", attrs: ["DEX", "INS"], weaponKey: "bow" }).filter(probe);
  out.acc = { fire: fire.map((p) => p.amount), bow: bow.length };
  ok("check_mod_weapon_firearm +3 on firearm, not on bow", fire.reduce((s, p) => s + (Number(p.amount) || 0), 0) === 3 && bow.length === 0, out.acc);
  await a.deleteEmbeddedDocuments("ActiveEffect", [ae.id]);
});

// Heat rows + Overheated apply + countdown flag copy, direct
await safe("heat + overheated rows", async () => {
  const a = H.hero;
  const psv = a.items.find((i) => i.name === "Arquebus Mk. II (Passive)");
  const td = await a.getTokenDocument({ x: 1400, y: 1400 }); const tdo = td.toObject(); tdo.actorLink = true;
  const [tok] = await scene.createEmbeddedDocuments("Token", [tdo]);
  H.tok = tok;
  const ctx = () => ({ casterActor: a, reactorActor: a, reactorToken: tok, payload: {}, sourceUuid: null, skill: psv });
  const row = (l) => Object.values(psv.system.props.effect_table).find((r) => r.effect_label === l);
  const heat = () => a.effects.find((e) => e.name === "Heat")?.flags?.[NS]?.charges ?? null;
  for (let i = 0; i < 4; i++) { await SE.applyEffectRow(row("gw_heat"), ctx()); await wait(150); }
  const after4 = heat();
  await SE.applyEffectRow(row("gw_pay"), ctx()); await wait(200);
  const afterPay = heat();
  await SE.applyEffectRow(row("gw_over"), ctx()); await wait(300);
  const over = a.effects.find((e) => e.name === "Overheated");
  out.heat = { after4, afterPay, over: !!over, overFlags: over?.flags?.[NS] && { left: over.flags[NS].roundEndsLeft, life: over.flags[NS].directorAppliedBy?.lifetimeMode },
    overChange: over?.changes?.map((c) => `${c.key}=${c.value}`), firearmMod: a.system.props.extra_damage_mod_firearm };
  ok("Heat caps at 3; Heat Blast pays 1", after4 === 3 && afterPay === 2, out.heat);
  ok("Overheated lands: firearm +5, round_end with 2 round ends", !!over && out.heat.overFlags?.left === 2 && out.heat.overFlags?.life === "round_end" && /extra_damage_mod_firearm=5/.test(String(out.heat.overChange)), out.heat);
  // gate reads
  const r = SF.buildSkillResolver({ actor: a, payload: null, skill: null, round: 1 });
  out.heat.gate = { overCount: SF.evaluateFormula("AE_COUNT_OVERHEATED", r, -1), heatCharges: SF.evaluateFormula("AE_CHARGES_HEAT", r, -1),
    avail: SF.evaluateFormula(P(ID.blast).availability_formula, r, -1) };
  ok("Heat Blast unavailable while Overheated", out.heat.gate.overCount === 1 && out.heat.gate.heatCharges === 2 && out.heat.gate.avail === 0, out.heat.gate);
  // round-end sweep: first sweep keeps it (left 1), second removes it
  await SE.tickDirectorAEsAtRoundEnd({ extraActors: [a] }); await wait(300);
  const s1 = a.effects.find((e) => e.name === "Overheated")?.flags?.[NS]?.roundEndsLeft ?? "gone";
  await SE.tickDirectorAEsAtRoundEnd({ extraActors: [a] }); await wait(300);
  const s2 = a.effects.find((e) => e.name === "Overheated") ? "still" : "gone";
  out.heat.sweep = [s1, s2];
  ok("Overheated survives one round end, gone after the next", s1 === 1 && s2 === "gone", out.heat.sweep);
});

// Goggles reveal row (harness flag off, real API) + Vulnerable gate formula shape
await safe("goggles", async () => {
  const a = H.hero;
  const psv = a.items.find((i) => i.name === "Calibration Goggles (Passive)");
  const rows = Object.values(psv.system.props.reaction_config_table);
  out.gog = { rows: rows.map((r) => `${r.reaction_trigger}|${r.condition_formula?.slice(0, 60)}|${r.reaction_max_scope ?? ""}`) };
  const enemy = game.actors.getName("Test Target Enemy");
  const td = await enemy.getTokenDocument({ x: 1600, y: 1400 }); const tdo = td.toObject(); tdo.actorLink = false; tdo.disposition = -1;
  const [etok] = await scene.createEmbeddedDocuments("Token", [tdo]);
  const enc = FUCompanion.api.encyclopedia;
  const proto = await enc.resolveActorPrototypeUuid(etok.uuid);
  const reveal = Object.values(psv.system.props.effect_table).find((r) => r.effect_label === "gg_reveal");
  const res = await SE.applyEffectRow({ ...reveal, target_ref: "t" }, { casterActor: a, reactorActor: a, reactorToken: H.tok, payload: { _capturedTargets: { t: [etok.uuid] } }, skill: psv });
  out.gog.reveal = { proto, res: JSON.stringify(res ?? null).slice(0, 300) };
  ok("reveal_affinities records every element on the enemy's page", !!res?.ok && (res.applied?.length === 1 || res.harness === true), out.gog.reveal);
  ok("Goggles rows: Conquer 5 reveal + once-per-turn VU +5", /HIT_MARGIN >= 5/.test(out.gog.rows[0]) && /TRIGGER_DAMAGE_IS_PHYSICAL/.test(out.gog.rows[1]) && /turn$/.test(out.gog.rows[1]), out.gog.rows);
  try { await etok.delete(); } catch {}
});

// ── 4. real fight: Attack, Attack, Heat Blast … (sim) ──────────────────────────
await safe("sim fight", async () => {
  const a = H.hero;
  for (const e of a.effects.filter((x) => ["Heat", "Overheated", "Reloaded"].includes(x.name))) { try { await e.delete(); } catch {} }
  const dd = game.actors.getName("Test Target Enemy").toObject(); delete dd._id; dd.name = "GW Dummy";
  dd.system.props.max_hp = 3000; dd.system.props.current_hp = 3000;
  const dummy = await Actor.create(dd);
  const log = []; const dmg = [];
  const h1 = Hooks.on("createActiveEffect", (e) => { if (["Heat", "Overheated", "Reloaded"].includes(e.name)) log.push(`+${e.name}:${e.flags?.[NS]?.charges ?? ""}@${game.combat?.round ?? "?"}`); });
  const h2 = Hooks.on("updateActiveEffect", (e, ch) => { if (e.name === "Heat" && ch?.flags?.[NS]?.charges !== undefined) log.push(`Heat=${ch.flags[NS].charges}@${game.combat?.round ?? "?"}`); });
  const h3 = Hooks.on("deleteActiveEffect", (e) => { if (["Overheated", "Reloaded"].includes(e.name)) log.push(`-${e.name}@${game.combat?.round ?? "?"}`); });
  const h4 = Hooks.on("updateActor", (act, ch) => { const v = ch?.system?.props?.current_hp; if (v !== undefined && /GW Dummy/.test(act.name)) dmg.push(v); });
  let res = null;
  try {
    res = await FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [a.uuid], maxRounds: 5, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
      scripts: [{ caster: a.uuid, skill: "Heat Blast", targets: "enemy" }] });
  } catch (e) { out.simError = String(e?.stack ?? e).slice(0, 600); }
  for (const [n, h] of [["createActiveEffect", h1], ["updateActiveEffect", h2], ["deleteActiveEffect", h3], ["updateActor", h4]]) Hooks.off(n, h);
  out.sim = { log, dmg, rounds: res?.rounds ?? null, simError: out.simError ?? null, lines: out.lines.filter((l) => /gw_|Heat Blast|carrier|Overheat/i.test(l)).slice(-30) };
  ok("sim: Primed starts the conflict with 1 Heat", log.some((l) => /^\+Heat:1/.test(l)), out.sim.log);
  ok("sim: Heat Blast fires and Overheated lands", log.some((l) => l.startsWith("+Overheated")), out.sim);
  ok("sim: dummy took damage", dmg.length > 0, out.sim.dmg);
  try { await dummy.delete(); } catch {}
});

console.log = oL; console.warn = oW; console.error = oE;
try { await H?.tok?.delete(); } catch {}
try { await H?.hero?.delete(); } catch {}
return out;
