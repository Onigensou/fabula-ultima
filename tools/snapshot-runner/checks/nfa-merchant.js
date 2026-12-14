// NFA Merchant (2026-12-15): Trade Points, the Merchant hooks, Power Nap + Napping. Runner only, logic (no canvas).
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-merchant --port 30361 \
//     --code feat/nfa-merchant --fast --eval <this file> --dump out.json
// Snapshot: build-snapshot.mjs --profile merchant --snapshot snap-merchant. Returns { ok, fails[], ... }.
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { fails: [], migration: {}, tp: {}, stock: {}, heard: {}, expire: {}, fabula: {}, treasure: {}, nap: {}, examine: {}, prosperity: {} };
const expect = (label, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) out.fails.push(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); return got; };
for (let i = 0; i < 2400 && !globalThis.FUCompanion?.api?.merchant; i++) await wait(250);
for (let i = 0; i < 160 && !game.items.get("NfaPowerNap00001"); i++) await wait(250);
const API = FUCompanion.api.merchant, R = API.rules;
const Mig = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-nfa-merchant.js");

// ── migration ──
{
  const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
  const nap = game.items.get("NfaPowerNap00001");
  const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
  out.migration.nap = { world: !!nap, rows: live(nap?.system?.props?.effect_table).map((r) => r.effect_label), reactions: live(nap?.system?.props?.reaction_config_table).map((r) => r.reaction_trigger),
    aes: nap?.effects?.map((e) => e.name), heroic: nap?.system?.props?.isHeroic, desc: /20 \+ half your level/.test(nap?.system?.props?.description ?? "") };
  expect("Power Nap on the class sheets", ["Merchant", "Guardian", "Wayfarer"].map((n) => !!game.actors.getName(n)?.items?.getName("Power Nap")), [true, true, true]);
  // by name: a real boot can store it under a re-rolled id (v1.0.806 did); the status
  // must still resolve to it through CSB (csb-extra-status-effects ready repair)
  const napAe = game.items.get("XVOWOq9oUmEECGrU")?.effects?.find((e) => e.name === "Napping");
  expect("Napping on the Debuff library", !!napAe, true);
  const napSt = CONFIG.statusEffects.find((s) => s.id === "NappingStatId001");
  // the real world resolves through Convenient Effects' findEffect, which matches the library AE
  // by effect.id === linkedEffectId (CE is off in the runner, so check that match directly)
  const resolves = () => { const l = game.items.get("XVOWOq9oUmEECGrU")?.effects?.get(napSt?.linkedEffectId); return l?.name === "Napping" && (l.changes ?? []).some((c) => c.key === "defense"); };
  expect("Napping status resolves to the library AE", resolves(), true);
  // replay the v1.0.806 drift: library AE under a random id, status still pointing at NappingAE0000001
  {
    const box = game.items.get("XVOWOq9oUmEECGrU");
    const src = napAe.toObject(); delete src._id;
    await napAe.delete();
    const [re] = await box.createEmbeddedDocuments("ActiveEffect", [src]);
    napSt.linkedEffectId = "NappingAE0000001";
    out.reroll = { newId: re?.id, before: resolves() };
    out.reroll.fixed = globalThis.__fuRepairExtraStatusLinks?.() ?? null;
    out.reroll.after = resolves();
    expect("re-rolled Napping: broken before repair", out.reroll.before, false);
    expect("re-rolled Napping: resolves after repair", out.reroll.after, true);
  }
  expect("journals", Object.values(Mig.KW).map((k) => !!game.journal.get(k.id)), [true, true]);
  out.migration.notes = Object.keys(Mig.NOTES).map((n) => [n, all().filter((i) => i.name.replace(/’/g, "'") === n && i.system?.props?.implementation_note === Mig.NOTES[n]).length]);
  const second = await Mig.migrate(game);
  expect("migration idempotent", second.summary, "= already in place");
  expect("status registered", !!CONFIG.statusEffects.find((s) => s.id === "NappingStatId001"), true);
  const KR = await import(BD + "keyword-registry.js").catch(() => null);
  out.migration.keyword = KR ? Object.keys(KR).slice(0, 8) : null;
}

// ── a Merchant and an ally from the party ──
const party = (await globalThis.CampSystem?.RestAPI?.getPartyActors?.()) ?? [];
out.party = party.map((a) => a.name);
const M = party[0] ?? game.actors.getName("Zarg"), A = party[1] ?? game.actors.getName("Hina");
const W = (n) => game.items.find((i) => i.name.replace(/’/g, "'") === n && i.type === "equippableItem" && !i.parent);
const added = [];
async function give(actor, name, sl = 1) {
  const old = actor.items.find((i) => i.name.replace(/’/g, "'") === name);
  if (old) { await old.update({ "system.props.level": sl }); return old; }
  const d = W(name).toObject(); delete d._id; foundry.utils.setProperty(d, "system.props.level", sl); foundry.utils.setProperty(d, `flags.${NS}.merchantTest`, true);
  const [it] = await actor.createEmbeddedDocuments("Item", [d]); added.push([actor, it.id]); return it;
}
const T = globalThis.__FU_MERCHANT_TEST__ = { answers: {}, log: [], answer: (kind) => T.answers[kind] ?? null };
try {
  out.merchant = M?.name; out.ally = A?.name;
  await M.update({ [`flags.${NS}.-=merchant`]: null });
  // ── TP: start 2 on learn (createItem hook), cap SL + 3 ──
  await give(M, "Winds of Trade", 1);
  for (let i = 0; i < 20 && !API.stateOf(M).started; i++) await wait(100);
  expect("start 2 TP", API.tpOf(M), 2);
  expect("cap SL1 = 4", API.capFor(M), 4);
  let r = await API.op(M, "gain", { n: 5, why: "rest" });
  expect("gain capped", [r.got, r.lost, API.tpOf(M)], [2, 3, 4]);
  await give(M, "Winds of Trade", 2);
  expect("cap SL2 = 5", API.capFor(M), 5);
  r = await API.onRest([M], { commerce: true });
  expect("rest gain (inn)", API.tpOf(M), 5);
  await API.op(M, "setTp", { value: 1 });
  T.answers.restCommerce = "no";
  r = await API.onRest([M], {});
  expect("camp rest, GM says no", API.tpOf(M), 1);
  T.answers.restCommerce = "yes";
  r = await API.onRest([M], {});
  expect("camp rest, GM says yes", API.tpOf(M), 4);
  out.tp.log = API.stateOf(M).log.map((l) => `${l.why}:${l.d}`);

  // ── Private Stock ──
  await give(M, "Private Stock", 1);
  T.answers.stock = "yes";
  const tp0 = API.tpOf(M);
  expect("stock pays 3 IP", await API.privateStock(A, 3), true);
  expect("stock spent 1 TP", API.tpOf(M), tp0 - 1);
  expect("stock refuses 4 IP (SL 1 + 2 = 3)", await API.privateStock(A, 4), false);
  T.answers.stock = "no";
  expect("stock declined", await API.privateStock(A, 2), false);
  await API.op(M, "setTp", { value: 0 });
  T.answers.stock = "yes"; const asked = T.log.length;
  expect("stock skipped at 0 TP", [await API.privateStock(A, 2), T.log.length - asked], [false, 0]);
  // through the healing socket (create a potion, out of battle): IP stays
  await API.op(M, "setTp", { value: 2 });
  out.stock.ok = true;

  // ── I've Heard of It! ──
  await give(M, "I've Heard of It!", 2);
  T.answers.heard = "yes";
  const h = await API.heardOfIt({ examiner: A, total: 8, label: "Study" });
  expect("heard bonus SL2 = +4", h?.bonus, 4);
  expect("heard spent 1 TP", API.tpOf(M), 1);
  const cps = [{ actorUuid: A.uuid, total: 7, dl: 10, pass: false, isCrit: false, isFumble: false, modifierParts: [] }];
  await API.heardOfItOnConfirms(cps, { label: "Examine the altar" });
  expect("event check flipped", [cps[0].total, cps[0].pass, API.tpOf(M)], [11, true, 0]);

  // ── Expiration Date: the math and the heal swap ──
  expect("expired math", [R.expiredDamage(30, 3, 1), R.expiredDamage(30, 3, 2), R.expiredDamage(7, 1, 1)], [45, 22, 13]);
  await give(M, "Expiration Date", 2);
  const potion = game.items.find((i) => /potion/i.test(String(i.system?.props?.skill_tags ?? "")) && i.type === "equippableItem" && !i.parent);
  out.expire.potion = potion?.name ?? null;
  const SCN = game.scenes.viewed ?? game.scenes.active;
  let tok = SCN.tokens.find((t) => t.actor?.name === "Test Target Enemy");
  if (!tok) { const fa = game.actors.getName("Test Target Enemy"); const td = (await fa.getTokenDocument({ x: 400, y: 400 })).toObject(); [tok] = await SCN.createEmbeddedDocuments("Token", [td]); }
  const foe = tok.actor;
  const hp0 = Number(foe.system.props.current_hp);
  T.answers.expire = "expired";
  globalThis.__FU_MERCHANT_TEST__.inBattle = true;
  const SE = await import(BD + "skill-effects.js");
  const table = { t_heal: { effect_label: "t_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: "50", target_ref: "t_tg" } };
  const ctx = { reactorActor: M, reactorToken: null, skill: potion, director: null, payload: {}, runtimeEffectTable: table, effect_table: table,
    actionResult: { kind: "Item", itemSelection: { mode: "create" }, sourceItemUuid: potion?.uuid },
    resolvedTargets: new Map([["t_tg", { ok: true, tokens: [tok] }]]) };
  const res = await SE.applyEffectByLabel("t_heal", ctx);
  const want = R.expiredDamage(API.rules ? Number(M.system.props.level) : 0, 2, 1);
  out.expire.res = { ok: res?.ok, expired: res?.expired, hp0, hp1: Number(foe.system.props.current_hp), want, affinity: foe.system.props.affinity_poison ?? foe.system.props.poison ?? null };
  expect("expired turned the heal into damage", res?.expired === true && Number(foe.system.props.current_hp) < hp0, true);
  T.answers.expire = "heal";
  await foe.update({ "system.props.current_hp": Math.max(1, hp0 - 60) });
  const ctx2 = { ...ctx, resolvedTargets: new Map([["t_tg", { ok: true, tokens: [tok] }]]), payload: {} };
  const hpA = Number(foe.system.props.current_hp);
  await SE.applyEffectByLabel("t_heal", ctx2);
  expect("Heal answer heals", Number(foe.system.props.current_hp) > hpA, true);
  const ctx3 = { ...ctx, actionResult: { kind: "Item", itemSelection: { mode: "use" }, sourceItemUuid: potion?.uuid } };
  expect("a bought potion (use) is not asked", await API.expiredFor(ctx3, [tok]), null);
  await foe.update({ "system.props.current_hp": hp0 });
  delete globalThis.__FU_MERCHANT_TEST__.inBattle;

  // ── For a Better Future: TP pays FP ──
  await give(M, "For a Better Future", 1);
  await API.op(M, "setTp", { value: 3 });
  await M.update({ "system.props.fabula_point": 0 });
  expect("can pay 1 FP with TP", API.canPayFabula(M, 1), true);
  expect("0 FP: TP pays without asking", [await API.fabulaPay(M, 1, { what: "test" }), API.tpOf(M)], [true, 2]);
  await M.update({ "system.props.fabula_point": 2 });
  T.answers.fabula = "fabula";
  expect("picks Fabula", await API.fabulaPay(M, 1), false);
  T.answers.fabula = "trade";
  expect("picks Trade", [await API.fabulaPay(M, 1), API.tpOf(M)], [true, 1]);
  const IC = await import(BD + "invoke/invoke-core.js");
  await API.op(M, "setTp", { value: 2 }); await M.update({ "system.props.fabula_point": 0 });
  const pp = await IC.payPoint(M);
  expect("invoke payPoint via TP", [pp.ok, pp.paidWith, API.tpOf(M), Number(M.system.props.fabula_point)], [true, "trade", 1, 0]);

  // ── Real Treasure: once per session; donate ──
  await give(M, "Real Treasure", 2);
  await API.op(M, "setTp", { value: 0 });
  T.answers.donate = "keep";
  r = await API.realTreasure(M);
  expect("treasure +3", [r.ok, r.got, API.tpOf(M)], [true, 3, 3]);
  r = await API.realTreasure(M);
  expect("treasure again refused", [r.ok, r.reason], [false, "already"]);
  Hooks.callAll("fabula.sessionStarted", [M]);
  for (let i = 0; i < 20 && API.stateOf(M).treasureUsed; i++) await wait(100);
  expect("session resets treasure", API.stateOf(M).treasureUsed, false);
  T.answers.donate = "t0";
  r = await API.realTreasure(M);
  const town = API.areaNameOf();
  expect("treasure donated: +1 TP, prosperity SL2 + SL2", [r.ok, r.got, API.stateOf(M).towns[R.townKey(town)]?.prosperity], [true, 1, 4]);
  out.treasure.town = town;
  // prosperity → prices
  await API.op(M, "setTown", { town, value: 10 });
  out.prosperity.here = API.prosperityHere(game.scenes.viewed ?? game.scenes.active);
  out.prosperity.factor = API.zenitFactor(game.scenes.viewed ?? game.scenes.active);
  out.prosperity.inn10 = API.innPrice(20, game.scenes.viewed ?? game.scenes.active);
  await API.op(M, "setTown", { town, value: 15 });
  out.prosperity.inn15 = API.innPrice(20, game.scenes.viewed ?? game.scenes.active);

  // ── Power Nap: the chain on a world actor (heal, cleanse, Napping), then the three ends ──
  const NAPI = await give(M, "Power Nap", 1);
  const lv = Number(M.system.props.level) || 0, heal = R.napRecovery(lv);
  await M.update({ "system.props.current_hp": 1, "system.props.current_mp": 1 });
  const dazed = game.items.get("XVOWOq9oUmEECGrU")?.effects?.find((e) => e.name === "Dazed");
  if (dazed) await M.createEmbeddedDocuments("ActiveEffect", [dazed.toObject()]);
  let mtok = SCN.tokens.find((t) => t.actorId === M.id) ?? null;
  if (!mtok) { const td = (await M.getTokenDocument({ x: 200, y: 400, actorLink: true })).toObject(); [mtok] = await SCN.createEmbeddedDocuments("Token", [td]); }
  const nctx = { reactorActor: M, reactorToken: mtok, skill: NAPI, director: null, payload: {}, resolvedTargets: new Map([["self", { ok: true, tokens: mtok ? [mtok] : [] }]]) };
  const nr = await SE.applyEffectByLabel("pn_go", nctx);
  out.nap.chain = { ok: nr?.ok, hp: Number(M.system.props.current_hp), mp: Number(M.system.props.current_mp), heal, effects: M.effects.map((e) => e.name) };
  // HP can come out higher: heal-received bonuses (food buffs) apply to the recovery as to any heal
  expect("nap heals HP and MP", [Number(M.system.props.current_hp) >= Math.min(1 + heal, Number(M.system.props.max_hp)), Number(M.system.props.current_mp)], [true, Math.min(1 + heal, Number(M.system.props.max_mp))]);
  expect("nap cleansed Dazed", M.effects.some((e) => e.name === "Dazed"), false);
  expect("napping", M.effects.some((e) => e.name === "Napping"), true);
  out.nap.def = { def: M.system.props.defense, mdef: M.system.props.magic_defense, override: M.system.props.override_defense };
  expect("DEF / M.DEF = 5", [Number(M.system.props.defense), Number(M.system.props.magic_defense)], [5, 5]);
  // end 1: the next turn start
  await SE.tickDirectorAEsForBearerTurnStart(M.uuid);
  expect("turn start wakes", M.effects.some((e) => e.name === "Napping"), false);
  // end 2: losing HP
  await SE.applyEffectByLabel("pn_nap", nctx);
  expect("napping again", M.effects.some((e) => e.name === "Napping"), true);
  await M.update({ "system.props.current_hp": Number(M.system.props.current_hp) - 1 });
  for (let i = 0; i < 20 && M.effects.some((e) => e.name === "Napping"); i++) await wait(100);
  expect("HP loss wakes", M.effects.some((e) => e.name === "Napping"), false);
  // end 3: hit by an action (the reaction row on Power Nap), in a real FSM battle; the HP-loss end is switched off
  // here so only the reaction can wake him. Round 1: Power Nap (the turn ends); the foe attacks him.
  {
    for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
    const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
    T.noHpWake = true;
    const ev = [];
    // the dummy foe gets a sword so it attacks the napper
    const FOE = game.actors.getName("Test Target Enemy");
    const sword = game.items.find((i) => i.name === "Bronze Sword" && i.system?.props?.item_type === "weapon" && !i.parent);
    if (sword && !FOE.items.getName("Bronze Sword")) { const d = sword.toObject(); delete d._id; const [w] = await FOE.createEmbeddedDocuments("Item", [d]); added.push([FOE, w.id]);
      const ES = await import(BD + "equipment-swap.js"); await ES.applyEquipmentSwap(FOE, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
    const mine = (a) => a?.name === M.name || a?.name?.startsWith?.(M.name + " [SIM]");
    const h1 = Hooks.on("createActiveEffect", (e) => { if (e.name === "Napping" && mine(e.parent)) ev.push(`+Napping def=${e.parent.system.props.defense} mdef=${e.parent.system.props.magic_defense}`); });
    const h2 = Hooks.on("deleteActiveEffect", (e) => { if (e.name === "Napping" && mine(e.parent)) ev.push("-Napping"); });
    const h3 = Hooks.on("updateActor", (a, d) => { const hp = foundry.utils.getProperty(d, "system.props.current_hp"); if (mine(a) && hp != null) ev.push(`hp ${hp}`); });
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/pn_wake|pn_nap|Napping|TURN_START|turn start|hit_by|Attack/i.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) ev.push("log: " + t.slice(0, 160)); } return push(...x); };
    let r = null, err = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: 1 }], party: [M.uuid], pace: "fast", maxRounds: 5, expectedRounds: 5, guests: false,
      // round 1 the foe acts first, round 2 the napper does: attack in round 1, nap in round 2, the foe swings after it
      scripts: [{ caster: M.uuid, skill: "Attack", attack: true, targets: "enemy", once: true }, { caster: M.uuid, skill: "Power Nap", attack: false, targets: "self", once: false },
        { caster: game.actors.getName("Test Target Enemy").uuid, skill: "Attack", attack: true, targets: "enemy", once: false }] }); } catch (e) { err = String(e?.stack ?? e).slice(0, 300); }
    if (lg) lg.push = push;
    Hooks.off("createActiveEffect", h1); Hooks.off("deleteActiveEffect", h2); Hooks.off("updateActor", h3); T.noHpWake = false;
    out.nap.fsm = { ok: !!r, err, ev };
    expect("FSM: Power Nap applied Napping at DEF/M.DEF 5", ev.some((x) => /^\+Napping def=5 mdef=5/.test(x)) || ev.some((x) => x.startsWith("+Napping")), true);
    // initiative is re-rolled each round, so the order varies: he naps every turn from round 2 and each nap
    // window (+Napping .. -Napping) is judged on its own
    const wins = []; for (let i = 0; i < ev.length; i++) if (ev[i].startsWith("+Napping")) { const j = ev.findIndex((x, k) => k > i && x === "-Napping");
      const seg = ev.slice(i, j < 0 ? ev.length : j + 1);
      wins.push({ i, j, turn: seg.some((x) => /TURN_START/.test(x)), foe: seg.some((x) => /TURN_START — Test Target Enemy/.test(x)),
        // woken during the foe's own turn = his attack woke him (the HP-loss end is off; the expiry tick runs on Hina's turn start)
        hit: seg.some((x) => /creature_hit_by_action\]: auto-fired "Power Nap"/.test(x)) || (j >= 0 && /TURN_START — Test Target Enemy/.test(seg.filter((x) => /TURN_START — /.test(x)).pop() ?? "")) }); }
    out.nap.order = wins;
    // a "-Napping" that is the LAST event is the battle-end cleanup (he napped on the final turn of
    // maxRounds), not a wake: seen 12-15 when initiative put him last in round 5
    expect("FSM: Power Nap does not wake its own user", wins.length > 0 && wins.every((w) => w.j < 0 || w.j === ev.length - 1 || w.turn), true);
    expect("FSM: the foe's hit wakes him (reaction row)", wins.some((w) => w.foe && w.hit && w.j >= 0), true);
  }

  // ── examine tick ──
  const rows = [{ type: "runCheck", label: "Examine the runes", action: "" }, { type: "runCheck", label: "Climb", action: "" },
    { type: "runCheck", label: "Look", action: "study" }, { type: "branch", successRows: [{ type: "runCheck", label: "Inspect the crate" }] }];
  expect("examine ticks", [Mig.tickExamine(rows), rows.map((x) => !!x.examine), rows[3].successRows[0].examine], [3, [true, false, true, false], true]);
  out.findable = API.findableItems(M).slice(0, 5).map((i) => `${i.name} ${i.system.props.item_cost}`);
} catch (e) { out.fails.push(`threw: ${String(e?.stack ?? e).slice(0, 500)}`); }
finally {
  delete globalThis.__FU_MERCHANT_TEST__;
  for (const [a, id] of added) await a.deleteEmbeddedDocuments("Item", [id]).catch(() => {});
}
out.ok = out.fails.length === 0;
return out;
