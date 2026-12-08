// Velvet Tyrant gacha set + banner (2026-12-07, feat/gacha-gws).
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gws --port 30193 --code feat/gacha-gws --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const safe = async (name, fn) => { try { await fn(); } catch (e) { out.errors.push(`${name}: ${String(e?.stack ?? e).slice(0, 700)}`); ok(name, false, "threw"); } };
const KEYS = /Discipline|Velvet|Shared Pain|Queen|Command Spent|dc_|qc_|vc_|ck_|sp_|free_action|FREE_ACTION|carrier|benign|autoHit|TARGET \(Attack/i;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (lvl) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (KEYS.test(s) && out.lines.length < 3000) out.lines.push(`${lvl} ${s.slice(0, 300)}`); if (lvl === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); };
console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); };
console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
const ID = { whip: "VltDiscipline001", whipPsv: "VltDiscPsv000001", corset: "VltCorset0000001", choker: "VltChoker0000001",
  set: "VltSetDef0000001", t2: "VltSharedPain001", t3: "VltQueenCmd00001", banner: "GachaBnrVelvet01",
  fWhip: "2sLJqsT2XTEZtewC", fGarment: "E3pWg5IWc9mGcGOx", fMask: "o6OrL1676fHvOffJ" };
for (let i = 0; i < 240 && !game.tables.get(ID.banner); i++) await wait(250);
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
if (game.paused) await game.togglePause(false, true);
const W = (id) => game.items.get(id);
const P = (id) => W(id)?.system?.props ?? {};
const SF = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
const { applyEquipmentSwap } = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);

await safe("data", async () => {
  const pcs = [ID.whip, ID.corset, ID.choker].map((id) => `${W(id)?.name}:${P(id).item_rarity}:${P(id).item_cost}:${/forge-vtt/.test(W(id)?.img ?? "")}:${P(id).set_name}`);
  const wf = W(ID.whip)?.flags?.[NS] ?? {};
  out.data = { pcs, set: Object.values(P(ID.set).set_bonus_table ?? {}).map((r) => `${r.pieces}:${r.bonus_ae_ref || r.bonus_skill_ref}`),
    whip: `${P(ID.whip).category}|${P(ID.whip).hand_slots}|${P(ID.whip).weapon_range}|${P(ID.whip).rolled_atr1}+${P(ID.whip).rolled_atr2}|${P(ID.whip).check_bonus}|${P(ID.whip).damage_bonus}|${P(ID.whip).skill_target}`,
    whipFlags: { a: wf.attacksAllies, h: wf.autoHitAllies, pct: wf.allyHealPct },
    corset: `${P(ID.corset).isMartial}|${P(ID.corset).item_def_bonus}|${P(ID.corset).item_mdef_bonus}`, corsetAes: W(ID.corset)?.effects?.map((e) => e.name),
    queen: { carrier: P(ID.t3).attack_with_carrier, ca: W(ID.t3)?.flags?.[NS]?.carrierAttack, tgt: P(ID.t3).skill_target, avail: P(ID.t3).availability_formula, cont: W(ID.t3)?.system?.container },
    filler: [ID.fWhip, ID.fGarment, ID.fMask].map((id) => `${W(id)?.name}:${P(id).item_rarity}`), fWhipAllies: W(ID.fWhip)?.flags?.[NS]?.attacksAllies, fWhipTgt: P(ID.fWhip).skill_target };
  ok("three pieces Rare, priced, Forge icons, set name", pcs.every((s) => /:Rare:\d+:true:Velvet Tyrant$/.test(s)), pcs);
  ok("set table 2:Shared Pain 3:Queen's Command", JSON.stringify(out.data.set) === `["2:Shared Pain","3:Queen's Command"]`, out.data.set);
  ok("Discipline: Flail 1H melee DEX+WLP +0 HR+8, One Creature, ally flags", out.data.whip === "Flail|One-handed|Melee|DEX+WLP|0|8|One Creature" && wf.attacksAllies === true && wf.autoHitAllies === true && wf.allyHealPct === 50, out.data);
  ok("Corset non-martial +1/+1 with armor effects", out.data.corset === "false|1|1" && ["Armor DEF", "Armor MDEF"].every((n) => out.data.corsetAes?.includes(n)), out.data);
  ok("Queen's Command: carrier, flail category, auto-hit, All Ally, once-per-scene gate", out.data.queen.carrier === true && out.data.queen.ca?.carrierCategory === "flail" && out.data.queen.ca?.autoHitAllies === true && out.data.queen.tgt === "All Ally" && /COMMAND_SPENT/.test(out.data.queen.avail) && out.data.queen.cont === ID.set, out.data.queen);
  ok("Midnight Mistress pieces Rare; Dominatrix Whip can attack allies", out.data.filler.every((s) => /:Rare$/.test(s)) && out.data.fWhipAllies === true && out.data.fWhipTgt === "One Creature", out.data);
  const { listBanners } = await import(`/modules/${NS}/scripts/gacha-system/gacha-banners.js`);
  const b = listBanners().find((x) => x.name === "Velvet Tyrant");
  out.banner = b ? { epithet: b.epithet, lead: b.lead?.name, fillers: (b.fillerSets ?? []).map((s) => s.setName ?? s) } : null;
  ok("banner listed with epithet + Midnight Mistress filler", !!b && out.banner.epithet === "Pain Is the Lesson" && out.banner.lead === "Discipline" && /Midnight Mistress/.test(JSON.stringify(out.banner)), out.banner);
});

async function makePc(name, ids = [], main = null, armor = null, acc = null) {
  const src = game.actors.getName("Hina").toObject(); delete src._id; src.name = name;
  const hero = await Actor.create(src);
  const ws = hero.effects.filter((e) => e.flags?.[NS]?.innerWellspring || /wellspring/i.test(e.name ?? "")).map((e) => e.id);
  if (ws.length) await hero.deleteEmbeddedDocuments("ActiveEffect", ws);
  const charm = hero.items.filter((i) => /Life Charm/i.test(i.name)).map((i) => i.id);
  if (charm.length) await hero.deleteEmbeddedDocuments("Item", charm);
  const sh = hero.effects.filter((e) => /shield/i.test(e.name ?? "")).map((e) => e.id);
  if (sh.length) await hero.deleteEmbeddedDocuments("ActiveEffect", sh);
  await hero.update({ "system.props.shield_value": 0 });
  // A clean test PC: drop Hina's own reaction kit (Protect redirects the whip, Lucky Number moves dice).
  const rx = hero.items.filter((i) => Object.keys(i.system?.props?.reaction_config_table ?? {}).length || i.system?.props?.isReaction === true).map((i) => i.id);
  if (rx.length) await hero.deleteEmbeddedDocuments("Item", rx);
  const lucky = hero.items.filter((i) => /Lucky/i.test(i.name ?? "")).map((i) => i.id);
  if (lucky.length) await hero.deleteEmbeddedDocuments("Item", lucky);
  const rxAe = hero.effects.filter((e) => e.flags?.[NS]?.reactionConfig || /Lucky/i.test(e.name ?? "")).map((e) => e.id);
  if (rxAe.length) await hero.deleteEmbeddedDocuments("ActiveEffect", rxAe);
  const got = {};
  for (const id of ids) {
    const s = W(id).toObject(); delete s._id; s.system.props.isEquipped = false;
    const [top] = await hero.createEmbeddedDocuments("Item", [s]);
    const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; delete d.folder; d.system.container = top.id; return d; });
    if (kids.length) await hero.createEmbeddedDocuments("Item", kids);
    got[id] = top;
  }
  await wait(1500);
  if (main) {
    const acc2 = hero.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped && i.system.props.item_type === "accessory" && i.id !== got[acc].id)[0];
    await applyEquipmentSwap(hero, { main: got[main].id, off: null, accessory1: got[acc].id, accessory2: acc2?.id ?? null });
    await hero.updateEmbeddedDocuments("Item", hero.items.filter((i) => !i.system?.container && String(i.system?.props?.item_type) === "armor").map((i) => ({ _id: i.id, "system.props.isEquipped": i.id === got[armor].id })));
  }
  await wait(2500);
  return { hero, got };
}


// "applied D dmg to <label> Ally" followed by "dc_heal applied floor(D/2) hp" (the HP bar can clamp at max).
const halfHeal = (label) => {
  const i = out.lines.findIndex((l) => l.includes("dmg to " + label + " Ally"));
  if (i < 0) return { found: false };
  const d = Number((out.lines[i].match(/applied (\d+) dmg/) ?? [])[1]);
  const h = out.lines.slice(i, i + 12).map((l) => l.match(/row "dc_heal" applied (\d+) hp/)).find(Boolean);
  return { found: true, dmg: d, heal: h ? Number(h[1]) : null, ok: !!h && Number(h[1]) === Math.floor(d / 2) };
};
let H = null;
await safe("hero", async () => {
  H = await makePc("Velvet Hero", [ID.whip, ID.corset, ID.choker], ID.whip, ID.corset, ID.choker);
  const a = H.hero;
  out.hero = { granted: a.items.filter((i) => ["Shared Pain", "Queen's Command"].includes(i.name)).map((i) => i.name),
    eq: a.items.filter((i) => !i.system?.container && i.system?.props?.isEquipped).map((i) => i.name),
    def: a.system.props.defense, mdef: a.system.props.magic_defense };
  ok("hero: both set skills granted, three pieces worn", out.hero.granted.length === 2 && ["Discipline", "Velvet Corset", "Velvet Choker"].every((n) => out.hero.eq.includes(n)), out.hero);
  // USED_WEAPON_FLAG_ALLYHEALPCT + the Shared Pain net-loss formula, off a fake deals_damage payload.
  const whip = a.items.find((i) => i.name === "Discipline");
  const r = (hp) => SF.buildSkillResolver({ actor: a, payload: { weaponUuid: whip.uuid, finalValue: 15, subjectActorUuid: a.uuid }, skill: null, round: 1 });
  const net = "DAMAGE_DEALT - floor(DAMAGE_DEALT * USED_WEAPON_FLAG_ALLYHEALPCT / 100) * (TARGET_CURRENT_HP > 0)";
  out.formula = { pct: SF.evaluateFormula("USED_WEAPON_FLAG_ALLYHEALPCT", r(), -1), net: SF.evaluateFormula(net, r(), -1),
    none: SF.evaluateFormula("USED_WEAPON_FLAG_ALLYHEALPCT", SF.buildSkillResolver({ actor: a, payload: {}, skill: null, round: 1 }), -1) };
  ok("USED_WEAPON_FLAG_ALLYHEALPCT reads 50; net loss of a 15 hit = 8; no weapon → 0", out.formula.pct === 50 && out.formula.net === 8 && out.formula.none === 0, out.formula);
});

// One sim: the hero whips an ally once (scripted Attack on that ally), then Queen's Command on round 2.
async function runSim(label, { allyHp = null, scripts }) {
  const a = H.hero;
  const ally = (await makePc(`${label} Ally`)).hero;
  const dd = game.actors.getName("Test Target Enemy").toObject(); delete dd._id; dd.name = `${label} Dummy`;
  dd.system.props.max_hp = 3000; dd.system.props.current_hp = 3000;
  const dummy = await Actor.create(dd);
  const ev = [];
  const on = (n, fn) => Hooks.on(n, fn);
  const hs = [
    ["createActor", on("createActor", (act) => {
      if (!new RegExp(`^${label} Ally`).test(act.name ?? "")) return;
      setTimeout(async () => {
        const upd = { "system.props.shield_value": 0 };
        if (allyHp != null) upd["system.props.current_hp"] = allyHp;
        try { await act.update(upd); ev.push(`set ${act.name} hp=${allyHp ?? "-"} shield=0`); } catch (e) { ev.push(`set failed ${e}`); }
      }, 300);
    })],
    ["createActiveEffect", on("createActiveEffect", (e) => { if (/Velvet Hero|Ally/.test(e.parent?.name ?? "")) ev.push(`+${e.name}@${e.parent.name}${e.flags?.[NS]?.charges != null ? `#${e.flags[NS].charges}` : ""}`); })],
    ["deleteActiveEffect", on("deleteActiveEffect", (e) => { if (/Velvet Hero|Ally/.test(e.parent?.name ?? "")) ev.push(`-${e.name}@${e.parent.name}`); })],
    ["updateActor", on("updateActor", (act, ch) => {
      const hp = ch?.system?.props?.current_hp; const mp = ch?.system?.props?.current_mp;
      if (hp !== undefined && /Ally|Dummy/.test(act.name)) ev.push(`hp ${act.name}=${hp}`);
      if (mp !== undefined && /Velvet Hero/.test(act.name)) ev.push(`mp ${act.name}=${mp}`);
    })],
  ];
  let simError = null;
  const start = { allyHp: ally.system.props.current_hp, allyMax: ally.system.props.max_hp, heroMp: a.system.props.current_mp };
  try {
    await FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [a.uuid, ally.uuid], maxRounds: 2, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
      scripts: scripts(a, ally) });
  } catch (e) { simError = String(e?.stack ?? e).slice(0, 600); }
  for (const [n, h] of hs) Hooks.off(n, h);
  const res = { start, ev, simError };
  try { await dummy.delete(); } catch {}
  try { await ally.delete(); } catch {}
  return res;
}

await safe("sim whip", async () => {
  const s = await runSim("VT1", { scripts: (a, ally) => [{ caster: a.uuid, skill: "Attack", attack: true, targets: "other-allies", once: true }] });
  out.simWhip = { ...s, lines: out.lines.filter((l) => /dc_|vc_|ck_|sp_|free_action|FREE_ACTION|autoHit|Shared Pain/i.test(l)).slice(-60) };
  const allyHp = s.ev.filter((x) => /^hp VT1 Ally( \[SIM\])?=/.test(x)).map((x) => Number(x.split("=")[1]));
  out.simWhip.allyHp = allyHp;
  ok("sim: whip hit the ally (HP dropped)", allyHp.some((v) => v < s.start.allyHp), out.simWhip);
  ok("sim: ally recovered half of it (heal-back)", halfHeal("VT1").ok, halfHeal("VT1"));
  ok("sim: Corset → Energized + Clarity on the ally", s.ev.some((x) => /^\+Energized@VT1 Ally/.test(x)) && s.ev.some((x) => /^\+Clarity@VT1 Ally/.test(x)), s.ev);
  ok("sim: Choker +5 MP on the hero", s.ev.some((x) => /^mp Velvet Hero/.test(x)), s.ev);
  ok("sim: Shared Pain on the ally, then spent", s.ev.some((x) => /^\+Shared Pain@VT1 Ally/.test(x)) && s.ev.some((x) => /^-Shared Pain@VT1 Ally/.test(x)), s.ev);
  ok("sim: ally took a free Attack (dummy hit)", s.ev.some((x) => /^hp VT1 Dummy/.test(x)), s.ev);
});

await safe("sim crisis ally", async () => {
  // An ally in Crisis takes 0 from the whip (Choker); still gets the hit riders.
  const s = await runSim("VT2", { allyHp: 10, scripts: (a, ally) => [{ caster: a.uuid, skill: "Attack", attack: true, targets: "other-allies", once: true }] });
  out.simCrisis = s;
  const allyHp = s.ev.filter((x) => /^hp VT2 Ally( \[SIM\])?=/.test(x)).map((x) => Number(x.split("=")[1]));
  out.simCrisis.zeroLine = out.lines.filter((l) => /ck_zero|ck_benign|VT2 Ally/.test(l)).slice(-20);
  ok("sim: Crisis HP was set on the ally clone", s.ev.some((x) => /^set VT2 Ally.*hp=10/.test(x)), s.ev);
  ok("sim: ally in Crisis takes no whip damage", allyHp.length > 0 && allyHp.every((v) => v >= 10), { allyHp, ev: s.ev });
  ok("sim: Crisis ally still gets Energized (0-damage hit counts)", s.ev.some((x) => /^\+Energized@VT2 Ally/.test(x)), s.ev);
});

await safe("sim queen", async () => {
  for (const e of H.hero.effects.filter((x) => x.name === "Command Spent")) { try { await e.delete(); } catch {} }
  const s = await runSim("VT3", { scripts: (a) => [{ caster: a.uuid, skill: "Queen's Command", targets: "other-allies", once: true }] });
  out.simQueen = { ...s, lines: out.lines.filter((l) => /Queen|qc_|Command Spent|carrier/i.test(l)).slice(-50) };
  const allyHp = s.ev.filter((x) => /^hp VT3 Ally( \[SIM\])?=/.test(x)).map((x) => Number(x.split("=")[1]));
  ok("sim: Queen's Command spent marker", s.ev.some((x) => /^\+Command Spent@Velvet Hero/.test(x)), s.ev);
  ok("sim: Queen's Command hit the ally and healed half back", halfHeal("VT3").ok, halfHeal("VT3"));
  ok("sim: ally free Attack after Queen's Command (dummy hit)", s.ev.some((x) => /^hp VT3 Dummy/.test(x)), s.ev);
});

console.log = oL; console.warn = oW; console.error = oE;
try { await H?.hero?.delete(); } catch {}
return out;
