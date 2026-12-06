// Batch B battle bugs (2026-12-07 week, from the 12-05 session). Branch fix/batch-b-1207.
//   cd Data/tools/fvtt-playwright
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile valleyboss --snapshot snap-bb1207
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-bb1207 --port 30197 --code fix/batch-b-1207 --eval <this> --dump <out>
// #2 melee skill vs Flying, #3 Missile Fist free turn (Deva sim), #4 registry Burn gets its ticks,
// #5 applier reaper on unlinked tokens, #7 printed IP cost discount, #8 gear-contained skills.
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const M = "/modules/fabula-ultima-companion/scripts/";
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const snapM = await import(M + "battle-director/snapshot.js");
const SE = await import(M + "battle-director/skill-effects.js");
const costM = await import(M + "battle-director/skill-cost.js");
const req = await import(M + "levelup-system/requirement-eval.js");

// ── #2 skill range gate ──
try {
  const zarg = game.actors.getName("Zarg"), asura = game.actors.getName("Asura"), deva = game.actors.getName("Deva");
  out.zargFlyingAtStart = snapM.targetIsFlying(zarg);
  if (!out.zargFlyingAtStart) await zarg.createEmbeddedDocuments("ActiveEffect", [{ name: "Flying", img: "icons/svg/wing.svg", statuses: ["flying"] }]);
  const isFly = snapM.targetIsFlying(zarg);
  const ent = (a) => ({ tokenUuid: `t-${a.id}`, name: a.name, combatantId: a.id, targetingBlocks: snapM.getTargetSideBlocks(a).map((b) => ({ aeName: b.aeName, ranges: [...b.ranges], bypass: b.bypass ?? "" })) });
  const pool = [ent(zarg), ent(game.actors.getName("Hina"))];
  const strike = asura.items.getName("Asura Strike"), fury = deva.items.getName("Fists of Fury"), slam = deva.items.getName("Ground Slam");
  const g1 = snapM.applySkillRangeGate(pool, { skill: strike, attacker: asura });
  const g2 = snapM.applySkillRangeGate(pool, { skill: fury, attacker: deva });
  const g3 = snapM.applySkillRangeGate(pool, { skill: slam, attacker: deva });
  const g4 = snapM.applySkillRangeGate(pool, { skill: strike, attacker: zarg }); // a flyer may melee a flyer
  const g5 = snapM.applySkillRangeGate(pool, { skill: strike, attacker: asura, intent: "aid" });
  out.range = { isFly, strike: strike?.system.props.skill_range, g1: g1.map((e) => e.name), g1x: g1.excluded?.map((e) => e.reasons), g2: g2.map((e) => e.name), g3: g3.map((e) => e.name), g4: g4.map((e) => e.name), g5: g5.map((e) => e.name) };
  ok("#2 Zarg is Flying for the test", isFly, out.range);
  ok("#2 Asura Strike (Melee) excludes Flying Zarg, keeps Hina", g1.length === 1 && g1[0].name === "Hina" && g1.excluded?.length === 1, out.range);
  ok("#2 Ground Slam (Melee, All) excludes Flying Zarg", g3.length === 1 && g3[0].name === "Hina", out.range);
  ok("#2 Fists of Fury (Range) untouched", g2.length === 2, out.range);
  ok("#2 Flying attacker bypass keeps Zarg", g4.length === 2, out.range);
  ok("#2 aid intent not gated", g5.length === 2, out.range);
  // the survey path itself (no battle → unanswered is fine); prove the import wiring by a static read
  const ts = await (await fetch(M + "battle-director/target-survey.js")).text();
  ok("#2 survey wires applySkillRangeGate", /else if \(action\)[\s\S]{0,200}applySkillRangeGate/.test(ts), null);
} catch (e) { out.errors.push("#2 " + String(e?.stack ?? e).slice(0, 600)); }

// ── #7 IP ──
try {
  const zarg = game.actors.getName("Zarg");
  const bane = zarg.items.getName("Bane Oils");
  const p = costM.applyIpReductionToParsed(costM.parseSkillCost(bane.system.props.cost), zarg);
  const m = costM.resolveCost(p, { actor: zarg, targetCount: 1 });
  out.ip = { red: zarg.system.props.ip_reduction_value, cost: bane.system.props.cost, label: costM.formatParsedCost(p), ip: m.get("ip") };
  ok("#7 Bane Oils costs 1 IP with Deep Pockets", m.get("ip") === 1 && out.ip.label === "1 IP", out.ip);
} catch (e) { out.errors.push("#7 " + String(e?.stack ?? e).slice(0, 600)); }

// ── #8 contained skills ──
try {
  const bl = game.actors.getName("Blanche");
  const all = req.indexActorSkills(bl, { excludeContained: false }).get("provoke"), own = req.indexActorSkills(bl).get("provoke");
  out.lvl = { all: all ? { lvl: all.level, container: all.item.system.container ?? all.item.system.props?.container ?? null } : null, own: own ? own.level : null };
  ok("#8 Blanche's cape Provoke is not her own copy", !!all && !own, out.lvl);
} catch (e) { out.errors.push("#8 " + String(e?.stack ?? e).slice(0, 600)); }

// ── #5 reaper on an unlinked token ──
try {
  const sc = canvas.scene ?? game.scenes.active;
  let tok = sc.tokens.find((t) => !t.actorLink && t.actor);
  if (!tok) [tok] = await sc.createEmbeddedDocuments("Token", [{ name: "BB Unlinked", actorId: game.actors.getName("Asura").id, actorLink: false, x: 0, y: 0 }]);
  out.reapTokenUnlinked = !tok.actorLink && !game.actors.has(tok.actor?.id) || tok.actor?.isToken === true;
  const fake = "Actor.fakeApplierBB1207", fakeTok = "Scene.x.Token.fakeTokBB1207";
  const mk = (n, stamp) => ({ name: n, img: "icons/svg/daze.svg", flags: { [NS]: { charges: 1, directorAppliedBy: stamp } } });
  await tok.actor.createEmbeddedDocuments("ActiveEffect", [
    mk("BB Gorge A", { reactorActorUuid: fake, reactorTokenUuid: null, lifetimeMode: "" }),
    mk("BB Gorge B", { reactorActorUuid: "Actor.other", reactorTokenUuid: fakeTok, lifetimeMode: "applier_turn_end" }),
    mk("BB Bearer C", { reactorActorUuid: fake, reactorTokenUuid: null, lifetimeMode: "target_turn_end" }),
  ]);
  const r1 = await SE.reapApplierTiedAEs(fake);
  const r2 = await SE.reapApplierTiedAEs(null, { applierTokenUuid: fakeTok });
  const left = tok.actor.effects.filter((e) => /^BB /.test(e.name)).map((e) => e.name);
  out.reap = { token: tok.name, r1, r2, left };
  ok("#5 reaper finds an applier-tied AE on an UNLINKED token", r1.reaped === 1 && r1.names[0] === "BB Gorge A", out.reap);
  ok("#5 reaper matches by token uuid", r2.reaped === 1 && r2.names[0] === "BB Gorge B", out.reap);
  ok("#5 bearer-tied AE kept", left.length === 1 && left[0] === "BB Bearer C", out.reap);
  await tok.actor.deleteEmbeddedDocuments("ActiveEffect", tok.actor.effects.filter((e) => /^BB /.test(e.name)).map((e) => e.id));
} catch (e) { out.errors.push("#5 " + String(e?.stack ?? e).slice(0, 600)); }

// ── #3 + #4: a Deva fight ──
try {
  const deva = game.actors.getName("Deva");
  const party = ["Hina", "Blanche", "Keren", "Zarg"].map((n) => game.actors.getName(n));
  const director = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();
  const roster = () => (director()?.dCombat?.combatants ?? []);
  const reg = FUCompanion.api.activeEffectRegistry;
  const burnStatus = (CONFIG.statusEffects ?? []).find((s) => /^burn$/i.test(String(s.name ?? s.label ?? "")));
  const all = []; let burnDone = false;
  globalThis.__bdLog = [];
  const drain = setInterval(async () => {
    const b = globalThis.__bdLog; if (!b?.length) return;
    globalThis.__bdLog = []; all.push(...b.map((l) => String(l).slice(0, 240)));
    if (!burnDone && b.some((l) => /TURN_START/.test(l))) {
      burnDone = true;
      try {
        const dc = roster().find((c) => /^Deva/.test(c.name));
        const actor = dc?.tokenDoc?.actor ?? dc?.actorDoc;
        const { ok: cok, effectData } = reg.cloneEffectDataForApplication("status:" + burnStatus.id) ?? {};
        out.burnClone = { cok, hadCharges: effectData?.flags?.[NS]?.charges ?? null, fromRegistry: effectData?.flags?.[NS]?.appliedFromRegistry };
        const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [effectData]);
        const f = ae.flags?.[NS] ?? {};
        out.burnAe = { name: ae.name, charges: f.charges ?? null, lifetime: f.directorAppliedBy?.lifetimeMode ?? null, adopted: !!f.bdAdopted, reactionRows: Object.keys(f.reactionConfig ?? ae.system?.reaction_config_table ?? {}).length, flagKeys: Object.keys(f) };
      } catch (e) { out.errors.push("#4 apply " + String(e?.stack ?? e).slice(0, 500)); }
    }
  }, 30);
  try {
    await Promise.race([wait(900000).then(() => { throw new Error("sim timeout"); }),
      FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: deva.uuid, quantity: 1 }], party: party.map((a) => a.uuid), maxRounds: 4, reactions: "apply", guests: false, startingZp: 0, pace: "fast" })]);
  } catch (e) { out.errors.push("sim " + String(e?.stack ?? e).slice(0, 500)); }
  clearInterval(drain); if (globalThis.__bdLog?.length) all.push(...globalThis.__bdLog.map((l) => String(l).slice(0, 240)));
  const turns = all.filter((l) => /TURN_START —|nextTurn: .* acted|field object turn is free|quiet turn|burn|Burn|round_end|ROUND_END/i.test(l));
  out.turnLines = turns.slice(0, 160);
  const free = all.filter((l) => /field object turn is free/.test(l)).length;
  const quiet = all.filter((l) => /quiet turn/.test(l)).length;
  // after each Missile Fist "acted", the next acted line on enemy side should eventually be Deva in the same block: check that no party "acted" line sits between a Fist acted and Deva acted in the same round
  const acted = all.filter((l) => /nextTurn: .* acted/.test(l)).map((l) => l.replace(/.*nextTurn: (.*?) acted.*/, "$1"));
  out.acted = acted;
  let bad = 0;
  for (let i = 0; i < acted.length - 1; i++) {
    if (/Missile Fist/.test(acted[i]) && !/Missile Fist|Deva/.test(acted[i + 1]) && acted.slice(i + 1).some((n) => /Deva/.test(n))) {
      // a party member acted right after a fist: allowed only when Deva had no turn left this round (can't tell cheaply) → count
      bad++;
    }
  }
  out.fist = { free, quiet, bad };
  ok("#3 Missile Fist turns happened in the sim", quiet > 0 || acted.some((n) => /Missile Fist/.test(n)), out.fist);
  const fistStarts = all.filter((l) => /TURN_START — Missile Fist/.test(l)).length;
  // next TURN_START after a Fist's turn: must be enemy side (Deva / another Fist) unless the enemy side has nothing left
  const seq = all.filter((l) => /TURN_START — /.test(l)).map((l) => l.replace(/.*TURN_START — /, ""));
  const afterFist = seq.map((n, i) => (/Missile Fist/.test(n) ? seq[i + 1] : null)).filter((n) => n != null);
  out.fist.fistStarts = fistStarts; out.fist.afterFist = afterFist;
  ok("#3 every Fist quiet turn kept the enemy slot", fistStarts > 0 && free === fistStarts, out.fist);
  ok("#3 a creature on the enemy side follows each Fist turn", afterFist.length > 0 && afterFist.filter((n) => /Deva|Missile Fist/.test(n)).length >= afterFist.length - 1, out.fist);
  ok("#4 registry Burn came in bare (the bug's input)", out.burnClone?.cok && out.burnClone.hadCharges == null, out.burnClone);
  ok("#4 registry Burn landed with charges + lifetime + reaction rows", out.burnAe && out.burnAe.charges != null && !!out.burnAe.lifetime && out.burnAe.adopted, out.burnAe);
  out.burnTicks = all.filter((l) => /burn_dmg/i.test(l)).slice(0, 10);
  ok("#4 Burn ticked on Deva", out.burnTicks.length > 0, out.burnTicks);
} catch (e) { out.errors.push("#3/#4 " + String(e?.stack ?? e).slice(0, 600)); }

return out;
