// 12-20 gaps: (1) a killing-blow crit's Opportunity is not offered once the battle's end is
// decided (it opened under the ending black); (2) the battle-grade kill check subtracts what a
// Shield soaked, so a shielded survivor is not counted killed.
//   cd tools/fvtt-playwright; FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-aenigma --port 30172 --eval ../snapshot-runner/checks/end-gaps-1220.js --dump ../snapshot-runner/results/end-gaps-1220.json
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
try {
  for (let i = 0; i < 240 && !game?.ready; i++) await wait(250);
  await wait(1500);
  const M = (f) => import(`/modules/${NS}/scripts/battle-director/${f}`);
  const SH = await M("state-handlers.js"), ST = await M("states.js");
  const OW = SH.STATE_HANDLERS[ST.STATES.OPPORTUNITY_WINDOW];
  const realOpp = globalThis.ONI?.OpportunitySystem;
  let offers = 0;
  globalThis.ONI ??= {};
  globalThis.ONI.OpportunitySystem = { offer: async () => { offers++; } };
  const mk = (ctxExtra, dc) => {
    const q = [];
    return { q, d: { ctx: { hasPendingOpportunity: { actorUuid: "Actor.x", actorName: "Tester" }, ...ctxExtra }, dCombat: dc, enqueue: (i) => q.push(i?.type) } };
  };
  // a) end decided by the ending mark (Sealing Crystal style)
  let r = mk({ battleEndDecided: "test" }, { started: false });
  await OW.onEnter(r.d);
  ok("end marked: no Opportunity offered, FSM moves on", offers === 0 && r.q.length === 1, { offers, q: r.q });
  // b) end decided by a side wipe already latched
  r = mk({}, { started: true, ended: true, combatants: [] });
  await OW.onEnter(r.d);
  ok("side wiped: no Opportunity offered", offers === 0 && r.q.length === 1, { offers, q: r.q });
  // c) battle goes on: offered as before
  r = mk({}, { started: false });
  await OW.onEnter(r.d);
  ok("battle goes on: Opportunity offered", offers === 1 && r.q.length === 1, { offers, q: r.q });
  if (realOpp) globalThis.ONI.OpportunitySystem = realOpp;

  // ── grade tally ──
  const GT = await M("battle-grade/grade-tally.js");
  await GT.clearTally();
  const foe = game.actors.find((a) => a.type !== "character") ?? game.actors.contents[0];
  const pc = game.actors.find((a) => a.type === "character");
  const fake = { dCombat: { combatants: [
    { actorUuid: "Actor.FOE_SHIELD", side: "enemy", name: "Shielded", actorDoc: foe },
    { actorUuid: "Actor.FOE_PLAIN", side: "enemy", name: "Plain", actorDoc: foe },
    { actorUuid: pc.uuid, side: "party", name: pc.name, actorDoc: pc },
  ] } };
  const hit = (subj, amount, hp, shieldAbsorbed) => GT.gradeTallyReactor(fake, { trigger: "creature_lose_resource", casterActor: foe, payload: {
    resource: "hp", amount, isDamage: true, subjectActorUuid: subj, causeActorUuid: pc.uuid, subjectSnapshot: { hp }, dealt: amount,
    ...(shieldAbsorbed != null ? { shieldAbsorbed } : {}) } });
  await hit("Actor.FOE_SHIELD", 30, 20, 15);   // 30 dealt, 15 soaked, 20 HP -> 5 HP left
  await hit("Actor.FOE_PLAIN", 30, 20, 0);     // no shield -> dead
  const t = await GT.readTally();
  out.killed = t.killed; out.events = t.events.map((e) => `${e.k}:${e.t ?? ""}:${e.v ?? ""}`);
  ok("shielded survivor is NOT counted killed", !t.killed["Actor.FOE_SHIELD"], t.killed);
  ok("unshielded kill still counted", t.killed["Actor.FOE_PLAIN"] === true, t.killed);
  ok("shield-soaked damage still credited as dealt (30)", t.events.some((e) => e.k === "dmg" && e.t === "Actor.FOE_SHIELD" && e.v === 30), out.events);
  await GT.clearTally();
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 600)); out.fails.push("threw"); }
return out;
