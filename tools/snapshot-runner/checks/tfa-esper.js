// TFA Esper (2026-12-15): the migration, the Esper gifts through the FSM, Clairvoyance's question flow. Runner only.
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile tfaesp --snapshot snap-tfaesp   (from the main Data dir)
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tfaesp \
//     --port 30361 --code feat/tfa-esper --fast --eval <this file> --dump out.json
// globalThis.__TFE = { only: ["kin", …], logAll: true } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__TFE ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, static: {}, scenarios: {} };
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
for (let i = 0; i < 160 && !live(game.items.find((x) => x.name === "Psychic Gifts" && x.type === "equippableItem")?.system?.props?.effect_table).some((r) => r.effect_label === "pg_kin_offer"); i++) await wait(250);

// ── migration ──
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-tfa-esper.js");
for (const n of Object.keys(M.SPEC)) {
  out.migration[n] = all().filter((i) => i.name === n).map((i) => `${i.parent?.name ?? "world"}: ${live(i.system?.props?.effect_table).length}e/${live(i.system?.props?.reaction_config_table).length}r`
    + ` aes[${i.effects.map((e) => e.name + (e.disabled ? "(off)" : "")).join(",")}]`);
}
out.migration.thermoRows = all().filter((i) => i.name === "Thermokinesis").map((i) => live(i.system?.props?.reaction_config_table).map((r) => r.reaction_effect_ref).join("/") || "none");
out.migration.fjordGifts = game.actors.getName("Fjord")?.items.filter((i) => i.name === "Psychic Gifts").map((i) => i.system.props.level) ?? "no Fjord";
out.migration.magichant = all().filter((i) => i.name === "Magichant").map((i) => live(i.system?.props?.effect_table).find((r) => r.effect_label === "mc_go")?.chain_steps);
out.migration.second = await M.migrate(game);
out.migration.third = await M.migrate(game);

// ── static ──
const F = await import(BD + "skill-formulas.js");
const T = await import(BD + "director-triggers.js");
out.static.trigger = { bridged: T.LEGACY_BRIDGED_TRIGGERS.has("creature_loses_opposed_check"), phase: T.phaseOf("creature_loses_opposed_check") };
{
  const LR = await import("/modules/fabula-ultima-companion/scripts/levelup-system/class-registry.js");
  const esper = game.actors.getName("Esper");
  try {
    const c = LR.resolveClass("Esper");
    out.static.levelup = c ? { skills: c.skills.map((s) => `${s.name}${s.facetGrant ? `(+${s.facetGrant} facet)` : ""}`), facets: c.facets.map((s) => s.name), heroics: c.heroics.map((s) => s.name) }
      : { gifts: LR.facetGrantCount(esper?.items.getName("Psychic Gifts")?.system?.props?.description), note: "registry not read; facetGrant of Psychic Gifts only", exports: Object.keys(LR) };
  } catch (e) { out.static.levelup = { err: String(e).slice(0, 200), exports: Object.keys(LR) }; }
}

// ── helpers (FSM scenarios) ──
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const master = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !/weapon|armor|shield|accessory/i.test(String(i.system?.props?.item_type ?? "")));
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
const ES = await import(BD + "equipment-swap.js");
async function strip(a) {
  const old = a.items.filter((i) => i.getFlag(NS, "tfeTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old);
  const fx = a.effects.filter((e) => /Grounded|Cognitive Focus|Crisis/.test(e.name)).map((e) => e.id); if (fx.length) await a.deleteEmbeddedDocuments("ActiveEffect", fx);
}
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.tfeTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
async function arm(a, o) {
  await strip(a);
  if (o.weapon) { const w = await give(a, weaponItem(o.weapon)); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
  for (const s of o.skills ?? []) if (!a.items.getName(s)) await give(a, master(s));
  await a.update({ "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": o.hp ?? a.system.props.max_hp, ...(o.props ?? {}) });
}
const clockOf = (act) => Number(act?.effects?.find?.((e) => e.name === "Brainwave Clock")?.flags?.[NS]?.charges ?? -1);
async function run(label, o) {
  if (!want(label)) return;
  const res = { err: null }; const hidden = [];
  const party = (o.party ?? [o.who]).map(pc);
  const a = pc(o.who);
  try {
    for (const [who, list] of Object.entries(o.without ?? {})) for (const n of list) { const act = pc(who); const it = act.items.getName(n); if (it) { hidden.push([act, it.toObject()]); await act.deleteEmbeddedDocuments("Item", [it.id]); } }
    for (const [who, spec] of Object.entries(o.arm ?? { [o.who]: o })) await arm(pc(who), spec);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = o.dice ?? [[9, 12, 8, 12]]; const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); (res.decl ??= []).push(String(k).slice(0, 40)); return orig(k, s); };
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const L = []; const RX = /pg_|ps_|cv_|pb_|lt_|Psychic|kinesis|Brainwave|adjust_defense|observer|Grounded|clairvoy|opposed|threw|hit targets/i;
    const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.logAll || RX.test(t)) L.push((k + ": " + t).slice(0, O.logAll ? 900 : 240)); return onote(k, t, ...z); };
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if ((O.logAll || RX.test(t)) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    const mine = (act, who) => act?.name === who || act?.name?.startsWith?.(who + " [SIM]");
    const mp = {}, hp = {}, made = [];
    const hk = Hooks.on("updateActor", (act, d) => { const m = foundry.utils.getProperty(d, "system.props.current_mp"), h = foundry.utils.getProperty(d, "system.props.current_hp");
      const who = String(act?.name ?? "?").replace(/ \[SIM\].*$/, ""); if (m != null) (mp[who] ??= []).push(m); if (h != null) (hp[who] ??= []).push(h); });
    const hk2 = Hooks.on("createActiveEffect", (e) => { if (/Grounded|Brainwave|Dazed|Shaken|Cognitive/.test(e.name)) made.push(`${e.parent?.name}: ${e.name} c=${e.flags?.[NS]?.charges ?? ""}`); });
    const hk3 = Hooks.on("updateActiveEffect", (e, d) => { const c = foundry.utils.getProperty(d, `flags.${NS}.charges`); if (e.name === "Brainwave Clock" && c != null) made.push(`${e.parent?.name}: clock → ${c}`); });
    const dmg = []; const hk4 = Hooks.on("fuDamageNumberEmitted", (p) => dmg.push(`${p?.targetName ?? p?.name ?? "?"} ${p?.amount ?? p?.value ?? "?"} ${p?.element ?? p?.damageType ?? ""}`));
    if (o.before) await o.before(a, res);
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(o.foe ?? "Test Target Enemy").uuid, quantity: o.foes ?? 1 }], party: party.map((x) => x.uuid), pace: O.pace,
      maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [], scripts: o.scripts ?? [{ caster: a.uuid, skill: "Attack", attack: true, targets: "enemy", once: true }] }); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("updateActor", hk); Hooks.off("createActiveEffect", hk2); Hooks.off("updateActiveEffect", hk3); Hooks.off("fuDamageNumberEmitted", hk4); if (lg) lg.push = push;
    Object.assign(res, { simOk: !!r, outcome: r?.outcome ?? r?.result ?? null, mp, hp, made, dmg: dmg.slice(0, 12), log: L.slice(0, O.logN ?? 40) });
    if (o.after) await o.after(a, res, r);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { for (const x of party) await strip(x); for (const [act, d] of hidden) await act.createEmbeddedDocuments("Item", [d], { keepId: true }); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}

// Kinesis on your own hit: Keren (Thermokinesis) attacks, picks Fire → 5 MP, fire, +2, clock 0 → 1.
await run("kin", { who: "Keren", weapon: "Bronze Sword", force: ["Psychic Gifts"], picks: ["Fire"] });
// Gravitokinesis vs a flying Fairy (sword + Psychokinesis may target it): Earth, the Fairy is Grounded.
await run("gravito", { who: "Keren", weapon: "Bronze Sword", skills: ["Gravitokinesis"], foe: "Fairy", force: ["Psychic Gifts"], picks: ["Earth"],
  before: async (a, res) => { const fy = game.actors.getName("Fairy"); await fy.update({ "system.props.max_hp": 400, "system.props.current_hp": 400 }); res.fairyHp = [fy.system.props.current_hp, fy.system.props.max_hp]; const ev = (f, p = {}) => F.evaluateFormula(f, F.buildSkillResolver({ actor: fy, payload: p, skill: null, round: 0 }), -1);
    res.fairyFlying = { has: ev("HAS_STATUS_FLYING"), target: ev("TARGET_IS_FLYING", { subjectActorUuid: fy.uuid }), effects: fy.effects.map((e) => e.name), applied: [...(fy.appliedEffects ?? [])].map((e) => e.name), statuses: [...(fy.statuses ?? [])] }; },
  after: (a, res) => { res.fairyFx = (canvas.scene?.tokens?.contents ?? []).filter((t) => /Fairy/.test(t.name)).map((t) => t.actor?.effects?.map((e) => e.name).join(",")); } });
// No gift owned → no offer (control): Keren without Thermokinesis.
await run("kin-none", { who: "Keren", weapon: "Bronze Sword", force: ["Psychic Gifts"], picks: ["Fire"], without: { Keren: ["Thermokinesis"] } });
// Psychic Field: Hina attacks; Keren (Field + Thermokinesis) is offered, pays from HER MP and fills HER clock.
await run("field", { who: "Hina", party: ["Hina", "Keren"], arm: { Hina: { weapon: "Bronze Sword" }, Keren: { skills: ["Psychic Field"] } }, force: ["Psychic Gifts"], picks: ["Ice"],
  scripts: [{ caster: pc("Hina").uuid, skill: "Attack", attack: true, targets: "enemy", once: true }] });
// Field control: same without Psychic Field → no offer on Hina's hit.
await run("field-none", { who: "Hina", party: ["Hina", "Keren"], arm: { Hina: { weapon: "Bronze Sword" }, Keren: {} }, force: ["Psychic Gifts"], picks: ["Ice"],
  scripts: [{ caster: pc("Hina").uuid, skill: "Attack", attack: true, targets: "enemy", once: true }] });
// Psychic Shield: Keren (WLP die raised to d12) vs the Imp's Pitchfork (+9) with forced faces.
// low: 2+1+9 = 12, hits DEF 9 and is under the shield (12 + clock x2) -> offer, raise, miss.
// high: 7+6+9 = 22, over the shield -> no offer.
for (const [tag, rA, rB] of O.shieldForce ?? [["low", 2, 1], ["high", 7, 6]])
  await run(`shield-${tag}`, { who: "Keren", skills: ["Psychic Shield"], foe: O.shieldFoe ?? "Imp", rounds: 1, force: ["Psychic Shield"], props: { "system.props.wlp_base": 12, "system.props.wlp_current": 12 },
    scripts: [{ caster: pc("Keren").uuid, skill: "Guard", guard: true, targets: "self", once: false },
      { caster: O.shieldFoe ?? "Imp", skill: O.shieldFoeSkill ?? "Pitchfork", targets: "enemy", once: false, force: { rA, rB } }],
    before: (a, res) => { res.def = { def: a.system.props.defense, mdef: a.system.props.magic_defense, wlp: a.system.props.wlp_current, wlpBase: a.system.props.wlp_base }; } });
// Psychic Backlash on an Opposed Check: mid-battle the foe wins a contest against Keren (the emitter ONI.Contest uses).
await run("backlash-opposed", { who: "Keren", skills: ["Psychic Backlash"], force: ["Psychic Backlash"], picks: ["Dazed"], rounds: 1,
  before: (a, res) => { const SM = sim.mode, od = SM.recordDeclaration.bind(SM); let done = false;
    SM.recordDeclaration = (k, s) => { if (!done) { done = true;
      const me = game.actors.find((x) => x.name?.startsWith("Keren [SIM]")) ?? (canvas.scene?.tokens?.contents ?? []).find((t) => t.name?.startsWith("Keren"))?.actor;
      const foe = (canvas.scene?.tokens?.contents ?? []).find((t) => /Test Target Enemy/.test(t.name))?.actor;
      res.emit = { me: me?.uuid ?? null, foe: foe?.uuid ?? null };
      if (me && foe) ONI.CheckRequester._internal.emitOpposedLoss({ loserUuid: me.uuid, winnerUuid: foe.uuid, label: "test contest" }); }
      return od(k, s); }; } });

// ── Clairvoyance (no FSM): the focus path's effect kind, the question / answer whispers, once per NPC, the Bond path ──
if (want("clair")) {
  const res = {};
  try {
    const CV = await import("/modules/fabula-ultima-companion/scripts/esper/esper-clairvoyance.js");
    const k = pc("Keren"); const npc = game.actors.getName("Test Target Enemy"); const npc2 = game.actors.getName("Fairy");
    await strip(k); await k.update({ [`flags.${NS}.subjectMarks.-=clairvoyance`]: null, "system.props.current_mp": 50 });
    if (!k.items.getName("Clairvoyance")) await give(k, master("Clairvoyance"));
    const formula = (a, subj) => F.evaluateFormula("SUBJECT_MARKED_CLAIRVOYANCE", F.buildSkillResolver({ actor: a, payload: { subjectActorUuid: subj.uuid }, skill: null, round: 0 }), -1);
    res.markedBefore = formula(k, npc);
    const r1 = await CV.runAsk({}, { reactorActor: k, payload: { subjectActorUuid: npc.uuid } });
    res.ask = r1; res.markedAfter = formula(k, npc); res.otherNpc = formula(k, npc2);
    const pm = game.messages.get(r1.messageId);
    res.prompt = { whisper: pm?.whisper?.length, kind: pm?.flags?.[NS]?.clairvoyance?.kind };
    const q = await CV.ask(r1.messageId, "What does it fear?");
    res.question = { whisperToGm: q?.whisper?.some?.((u) => game.users.get(u)?.isGM), text: q?.flags?.[NS]?.clairvoyance?.question };
    res.secondAsk = !!(await CV.ask(r1.messageId, "again?"));
    const an = await CV.answer(q.id, "Fire.");
    res.answer = { text: an?.flags?.[NS]?.clairvoyance?.answer, whisper: an?.whisper?.length };
    // Bond path: Fairy (not used yet) — pay max(5, 5 × sections), clock +1
    const mp0 = k.system.props.current_mp; const c0 = clockOf(k);
    const bm = await CV.useFromBond(k, npc2, { confirm: false });
    res.bond = { msg: !!bm, mp: `${mp0} → ${k.system.props.current_mp}`, clock: `${c0} → ${clockOf(k)}`, used: CV.usedOn(k, npc2) };
    res.bondAgain = !!(await CV.useFromBond(k, npc2, { confirm: false }));
    await k.update({ [`flags.${NS}.subjectMarks.-=clairvoyance`]: null });
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios.clair = res;
}

// ── Opposed Check loss: the bridged trigger reaches Psychic Backlash (candidate scan, no FSM) ──
if (want("backlash")) {
  const res = {};
  try {
    const SE = await import(BD + "skill-effects.js");
    const k = pc("Keren"); const foe = game.actors.getName("Test Target Enemy");
    if (!k.items.getName("Psychic Backlash")) await give(k, master("Psychic Backlash"));
    const cands = await SE.findPassiveCandidates({ casterActor: k, trigger: "creature_loses_opposed_check", includeUnavailable: true,
      payload: { trigger: "creature_loses_opposed_check", actorUuid: k.uuid, sourceActorUuid: k.uuid, subjectActorUuid: k.uuid, causeActorUuid: foe.uuid, opposed: true, pass: false } });
    res.cands = (cands ?? []).map((c) => `${c.carrierName}:${c.ref}:${c.available}/${c.unavailableKind ?? ""}`);
    res.tokens = { keren: !!canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === k.uuid), foe: !!canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === foe.uuid) };
    res.emitter = typeof ONI?.CheckRequester?._internal?.emitOpposedLoss;
    await strip(k);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios.backlash = res;
}
return out;
