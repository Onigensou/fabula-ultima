// HFA classes wave 1 (2026-12-14): Commander + Dancer Heroics through the FSM. Runner only.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hfacls --port 30351 \
//     --code feat/hfa-classes --fast --eval <this file> --dump out.json
// globalThis.__HFC = { only: ["ceaseless", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__HFC ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {}, static: {} };
for (let i = 0; i < 160 && !game.items.getName("Showstopper")?.effects?.getName("Curtain Call"); i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-14-hfa-classes.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
for (const n of Object.keys(M.SPEC ?? {})) { const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
  out.migration[n] = { copies: all().filter((i) => i.name === n).length, rows: live(w?.system?.props?.effect_table).length, reactions: live(w?.system?.props?.reaction_config_table).length, aes: (w?.effects ?? []).map((e) => e.name) }; }
out.migration.maenad = all().filter((i) => /Maenad Dance|Meanad Dance/.test(i.name)).map((i) => `${i.parent?.name ?? "world"}: ${i.name}`);
out.migration.danceGates = all().filter((i) => i.name === "Dance").map((i) => (i.parent?.name ?? "world") + ": " + live(i.system?.props?.reaction_config_table).filter((r) => r.reaction_effect_ref === "dance_free").map((r) => /CURTAIN/.test(r.condition_formula)).join("/")
  + " cost=" + /SPOTLIGHT/.test(live(i.system?.props?.effect_table).find((r) => r.effect_label === "bd_cost")?.cost_amount ?? ""));
out.migration.fml = all().filter((i) => i.name === "Follow my lead").map((i) => (i.parent?.name ?? "world") + ": " + live(i.system?.props?.effect_table).find((r) => r.effect_label === "fml_cost")?.cost_amount);
out.migration.journals = Object.values(M.KW).map((k) => !!game.journal.get(k.id));
out.migration.second = (await M.migrate(game)).slice(0, 6);

// ── static: the cost composer (no FSM) ──
{
  const C = await import(BD + "skill-cost.js");
  let ov = C.composeCostDelta(null, { resource: "mp", delta: 10, source: "Tithe", label: "edict_tithe" });
  ov = C.composeCostFactor(ov, { resource: "mp", factor: 0.5, source: "Ceaseless", label: "cb_half" });
  const ov2 = C.composeCostFactor(null, { resource: "mp", factor: 0.5, source: "Ceaseless", label: "cb_half" });
  const merged = C.mergeCostOverrides(C.composeCostDelta(null, { resource: "mp", delta: 10, source: "Tithe", label: "edict_tithe" }), ov2);
  out.static.cost = {
    titheThenHalf: C.computeEffectiveCost({ mp: 10 }, ov).mp,                 // 10
    halfOnly: C.computeEffectiveCost({ mp: 10 }, ov2).mp,                     // 5
    mergedOrder: C.computeEffectiveCost({ mp: 10 }, merged).mp,               // 10
    dedup: C.computeEffectiveCost({ mp: 10 }, C.composeCostFactor(ov2, { resource: "mp", factor: 0.5, source: "Ceaseless", label: "cb_half" })).mp, // 5
    freeCastDrops: C.composeCostFactor(null, { resource: "mp", factor: 0.5, isFreeCast: true }) === null,
  };
}
// ── static: Paso Doble formula on Follow my lead ──
{
  const F = await import(BD + "skill-formulas.js");
  const z = game.actors.getName("Zarg");
  const fml = z?.items.getName("Follow my lead") ?? game.items.getName("Follow my lead");
  const f = live(fml?.system?.props?.effect_table).find((r) => r.effect_label === "fml_cost")?.cost_amount;
  const ev = (a) => F.evaluateFormula(f, F.buildSkillResolver({ actor: a, payload: {}, skill: fml, round: 0 }), -1);
  out.static.paso = { formula: f, zargHasPaso: !!z?.items.getName("Paso Doble"), zargNow: ev(z) };
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const ES = await import(BD + "equipment-swap.js");
const TESTFX = /Curtain Call|Spotlight|Tithe|Zeal|Siege|Supply|Crisis/;
async function strip(a) { const ids = a.effects.filter((e) => TESTFX.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "hfcTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.hfcTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const skillItem = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !i.system?.props?.item_type?.match?.(/weapon/i));
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
async function arm(a, weapon, skills, o = {}) {
  await strip(a);
  if (weapon) { const w = await give(a, weapon); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
  for (const s of skills) if (!a.items.getName(s)) await give(a, skillItem(s), { system: { props: { level: o.sl ?? 1 } } });
  await a.update({ "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": o.hp ?? a.system.props.max_hp, ...(o.fp != null ? { "system.props.current_fp": o.fp } : {}) }); }
const FOE = "Test Target Enemy";
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  const hidden = [];
  try {
    for (const n of o.without ?? []) { const it = a.items.getName(n); if (it) { hidden.push(it.toObject()); await a.deleteEmbeddedDocuments("Item", [it.id]); } }
    await arm(a, o.weapon ? weaponItem(o.weapon) : null, o.skills ?? [], o);
    if (o.before) await o.before(a, res);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = (o.dice ?? [[9, 12, 8, 12]]); const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); if (o.onDeclare && n === 1) o.onDeclare(a, res); return orig(k, s); };
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.noteAll || /Ceaseless|Tabula|Paso|Showstopper|Spotlight|Curtain|Dance|cb_|tr_|ss_|fml_|bd_cost/i.test(t)) L.push((k + ": " + t).slice(0, 220)); return onote(k, t, ...z); };
    // MP / HP / FP movement on the PC (or its [SIM] clone) and on every foe
    const mine = (act) => act?.name === a.name || act?.name?.startsWith?.(a.name + " [SIM]");
    const mp = [], fp = [], foeHp = [];
    const hk = Hooks.on("updateActor", (act, d) => {
      const m = foundry.utils.getProperty(d, "system.props.current_mp"), f = foundry.utils.getProperty(d, "system.props.current_fp"), h = foundry.utils.getProperty(d, "system.props.current_hp");
      if (mine(act) && m != null) mp.push(m); if (mine(act) && f != null) fp.push(f); if (act?.name?.startsWith?.(FOE) && h != null) foeHp.push(h); });
    const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (/Curtain|Spotlight|Tithe|Dancing|Dance$|Siege|Supply/.test(e.name) || /Dance/.test(e.origin ?? "")) made.push((e.parent?.name ?? "?") + ": " + e.name + (e.flags?.[NS]?.rememberedAction ? ` [${e.flags[NS].rememberedAction}]` : "")); });
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/cb_|tr_|ss_|fml_|bd_cost|composeCost|Ceaseless|Tabula|Showstopper|Spotlight|Curtain|free_action|threw|debit/i.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 220)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(FOE).uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: o.action ?? "Attack", attack: !o.action || o.action === "Attack", targets: o.targets ?? "enemy", once: o.once ?? false }] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("updateActor", hk); Hooks.off("createActiveEffect", hk2); if (lg) lg.push = push;
    res.simOk = !!r; res.outcome = r?.outcome ?? r?.result ?? null; res.mp = mp; res.fp = fp; res.foeHp = foeHp; res.made = made; res.log = L.slice(0, O.logN ?? 50);
    if (o.after) await o.after(a, res, r);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { await strip(a); if (hidden.length) await a.createEmbeddedDocuments("Item", hidden, { keepId: true }); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}

// put the PC's [SIM] clone in Crisis right before its action (the sim refills clones at battle start)
const crisis = (a, res) => { res.crisis = []; for (const act of [...game.actors, ...(canvas.scene?.tokens?.contents ?? []).map((t) => t.actor)].filter((x) => x?.name === a.name + " [SIM]"))
  act.update({ "system.props.current_hp": 1 }).then(() => res.crisis.push(act.effects.some((e) => e.name === "Crisis"))); };
const CMD = { who: "Blanche", weapon: "Bronze Sword", targets: "self", once: true };
// Ceaseless Battlefield: Bishop's Edict (10 MP) → 5; round 2 under its own Tithe → (10+10)×½ = 10. Control without: 10 then 20.
await run("ceaseless", { ...CMD, skills: ["Bishop's Edict", "Ceaseless Battlefield"], action: "Bishop's Edict", once: false, rounds: 2, picks: ["Tithe", "Tithe"] });
await run("ceaseless-control", { ...CMD, skills: ["Bishop's Edict"], action: "Bishop's Edict", once: false, rounds: 2, picks: ["Tithe", "Tithe"], without: ["Ceaseless Battlefield"] });
await run("ceaseless-castle", { ...CMD, skills: ["King's Castle", "Ceaseless Battlefield"], action: "King's Castle", picks: ["Supply"] });
// Tabula Rasa: in Crisis after King's Castle → each enemy loses HP by level; out of Crisis → nothing offered
await run("tabula", { ...CMD, skills: ["King's Castle", "Tabula Rasa"], action: "King's Castle", picks: ["Siege"], force: ["Tabula Rasa"], foes: 2, onDeclare: crisis,
  after: (a, res) => { res.level = a.system.props.level; } });
await run("tabula-nocrisis", { ...CMD, skills: ["Bishop's Edict", "Tabula Rasa"], action: "Bishop's Edict", picks: ["Zeal"], force: ["Tabula Rasa"] });
// Showstopper: Zarg (knows several dances), 2 FP; round 1 → FP −1, Curtain Call, up to 3 different dances free; round 2: no dance offer
await run("showstopper", { who: "Zarg", skills: ["Showstopper"], fp: 2, rounds: 3, force: ["Showstopper"], action: "Attack", weapon: "Bronze Sword",
  after: (a, res) => { res.dances = a.items.filter((i) => /\bdance\b/.test(String(i.system?.props?.skill_tags ?? ""))).map((i) => i.name); res.selfAes = a.effects.map((e) => e.name); } });
// same without the Dance skill (its own turn-start free dance can't overlap): 3 different dances, all free, then the lock
await run("showstopper-solo", { who: "Zarg", skills: ["Showstopper"], without: ["Dance"], fp: 2, rounds: 3, force: ["Showstopper"], action: "Attack", weapon: "Bronze Sword" });
return out;
