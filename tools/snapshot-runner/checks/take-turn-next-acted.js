// take_turn_next must not hand a turn BACK (2026-12-06, tools/handoffs/take-turn-next-acted-fix-2026-12-06.md).
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-b --port 30197 \
//     --canvas off --time-warp 20 [--code HEAD for the OLD engine] --eval ../snapshot-runner/checks/take-turn-next-acted.js --dump <out.json>
// Real sim battles (real Battle Director, real dCombat). The effect is driven through the engine's own applyEffectRow with a
// take_turn_next row (target pre-seeded into ctx.resolvedTargets), at a point of the battle we choose by the action hook.
// Each probe records its PRECONDITION (what the combat counters read at that instant) before the assertion.
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], probes: {}, acts: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const sim = FUCompanion.api.experimental.sim;
const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const lean = async (n, keep = () => true) => { const d = game.actors.getName(n).toObject(); delete d._id; d.name = n + " Lean"; d.items = d.items.filter(keep); d.effects = []; d.system.props.current_hp = d.system.props.max_hp; d.system.props.current_mp = d.system.props.max_mp ?? 60; return Actor.create(d); };
const vd = game.actors.getName("Imp").toObject(); delete vd._id; vd.name = "Bag"; vd.items = []; vd.effects = []; vd.system.props.action_pattern_table = {};
Object.assign(vd.system.props, { max_hp: 99999, current_hp: 99999 });
const bag = await Actor.create(vd);
const dirOf = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();
const snapC = (c) => c ? { name: strip(c.name), id: c.id, perRound: c.turnsPerRound, left: c.turnsRemaining } : null;

async function takeNext(dc, c) {
  const tdoc = c.tokenDoc;
  const ctx = { director: dirOf(), dCombat: dc, resolvedTargets: new Map(), payload: {} };
  ctx.resolvedTargets.set("probe", { ok: true, tokens: [tdoc] });
  const res = await SE.applyEffectRow({ effect_kind: "take_turn_next", target_ref: "probe" }, ctx);
  return res;
}
async function fight(tag, party, scripts, onAct) {
  const acts = [];
  const h = Hooks.on("fu-director-action", (a) => { const dc = dirOf()?.dCombat; const e = { who: strip(a.actorName), kind: a.actionKind, name: a.actionName, round: dc?.round, cur: strip(dc?.current?.name) }; acts.push(e); try { Promise.resolve(onAct?.(e, dc, acts)).catch((x) => out.errors.push(tag + " onAct: " + String(x?.stack ?? x).slice(0, 300))); } catch (x) { out.errors.push(tag + " onAct sync: " + x); } });
  try { await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 0, pace: "fast", party: party.map((a) => a.uuid), enemies: [{ uuid: bag.uuid, quantity: 1 }], maxRounds: 2, scripts }), wait(40000000).then(() => { throw new Error("TIMEOUT " + tag); })]); }
  catch (e) { out.errors.push(tag + ": " + String(e?.stack ?? e).slice(0, 400)); }
  Hooks.off("fu-director-action", h);
  out.acts[tag] = acts.map((a) => `${a.round}:${a.who}:${a.kind}:${a.name}`);
  await wait(1500);
  return acts;
}
const guardAll = (as) => as.map((a) => ({ caster: a.uuid, skill: "Guard", targets: "self", guard: true }));

// ---- A/B/C: Zarg acts, then (1) dances on himself mid-turn, (2) on himself after his turn, (3) on a creature that has not acted
const zarg = await lean("Zarg"), hina = await lean("Hina"), blanche = await lean("Blanche");
const P = out.probes;
let done1 = false, done2 = false, done3 = false, afterPick = null;
await fight("ZG", [zarg, hina, blanche], guardAll([zarg, hina, blanche, bag]), async (e, dc, acts) => {
  if (!dc) return;
  const zc = dc.combatants.find((c) => strip(c.name) === "Zarg Lean");
  const allyC = dc.combatants.filter((c) => c.side === "party" && c !== zc && !(c.turnsRemaining > 0) === false)[0] ?? null;
  if (!done1 && e.who === "Zarg Lean" && Number(dc.round) >= 1 && dc.currentCombatantId === zc.id) {
    done1 = true;
    // PRECONDITION: Zarg is the creature acting right now and still counted (turnsRemaining 1 of 1).
    const pre = { zarg: snapC(zc), current: strip(dc.current?.name), currentCombatantId: dc.currentCombatantId === zc.id };
    const res = await takeNext(dc, zc);
    P.selfMidTurn = { pre, res: { ok: res.ok, applied: res.applied, reason: res.reason, refused: res.refused }, after: { zarg: snapC(zc), forced: dc.forcedNextCombatantId, pinned: dc.currentCombatantId === zc.id } };
    ok("1 precondition: Zarg is the current combatant with turns counted", pre.currentCombatantId && pre.zarg.left >= 1, pre);
    ok("1 self mid-turn is refused (acting-now)", res.ok === false && res.reason === "acting-now", P.selfMidTurn);
    ok("1 no forced-next slot, turnsRemaining unchanged", dc.forcedNextCombatantId == null && zc.turnsRemaining === pre.zarg.left, P.selfMidTurn.after);
    // 3: an ally that has not acted this round (turnsRemaining > 0) -> moved to the front
    const ally = dc.combatants.find((c) => c.side === "party" && c !== zc && c.turnsRemaining > 0 && !c.isDefeatedLive());
    if (ally) {
      done3 = true;
      const pre3 = { ally: snapC(ally), allyIsCurrent: dc.currentCombatantId === ally.id, currentIsZarg: dc.currentCombatantId === zc.id };
      const r3 = await takeNext(dc, ally);
      afterPick = strip(ally.name);
      P.allyNotActed = { pre: pre3, res: { ok: r3.ok, applied: r3.applied }, forced: dc.forcedNextCombatantId === ally.id };
      ok("3 precondition: ally has a turn left and is not the current creature", pre3.ally.left > 0 && !pre3.allyIsCurrent && pre3.currentIsZarg, pre3);
      ok("3 ally not yet acted -> moved next (forced slot set)", r3.ok === true && dc.forcedNextCombatantId === ally.id, P.allyNotActed);
    } else ok("3 an ally with a turn left existed", false, dc.combatants.map(snapC));
  } else if (done1 && !done2 && e.who !== "Zarg Lean" && e.who !== "Bag" && e.who !== "Imp") {
    // Zarg's own turn is over; this is another creature's action in (or after) the same round.
    if (!(zc.turnsRemaining > 0) && zc.turnsPerRound > 0 && dc.current !== zc) {
      done2 = true;
      const pre = { zarg: snapC(zc), current: strip(dc.current?.name), round: dc.round, forcedBefore: dc.forcedNextCombatantId };
      const before = dc.forcedNextCombatantId;
      const res = await takeNext(dc, zc);
      P.selfAfterActing = { pre, res: { ok: res.ok, reason: res.reason, refused: res.refused }, after: { zarg: snapC(zc), forced: dc.forcedNextCombatantId } };
      ok("2 precondition: Zarg already acted (turnsRemaining 0 of >0) and is not current", pre.zarg.left === 0 && pre.zarg.perRound > 0, pre);
      ok("2 self after acting is refused (already-acted)", res.ok === false && res.reason === "already-acted", P.selfAfterActing);
      ok("2 turnsRemaining stays 0, no forced-next set by the dance", zc.turnsRemaining === 0 && dc.forcedNextCombatantId === before, P.selfAfterActing.after);
    }
  }
});
ok("1 ran", done1, null); ok("2 ran (Zarg acted, later another creature acted)", done2, out.acts.ZG);
{ // 3b: the ally actually acts next
  const a = out.acts.ZG ?? []; const iz = a.findIndex((x) => /Zarg Lean/.test(x));
  const nxt = a.slice(iz + 1).find((x) => !/Zarg Lean/.test(x));
  P.allyActsNext = { picked: afterPick, nextActor: nxt }; ok("3 the picked ally is the next non-Zarg actor", afterPick && nxt && nxt.includes(afterPick.replace(/ Lean$/, "") + " Lean"), P.allyActsNext);
  P.zargActsAfterSelfDance = a.filter((x) => /Zarg Lean/.test(x)).length;
}

// ---- D: fresh summon this round still gets its turn (Keren's Create Phantasm: Numen)
const keren = await lean("Keren");
const numenItem = [...keren.items].find((i) => /Create Phantasm: Numen/i.test(i.name));
ok("D precondition: Keren owns Create Phantasm: Numen", !!numenItem, [...keren.items].map((i) => i.name).slice(0, 40));
if (numenItem) {
  const summons = {};
  const acts = await fight("NU", [keren, hina], [{ caster: keren.uuid, skill: numenItem.name, targets: "self", once: true }, ...guardAll([hina, bag])], async (e, dc) => { for (const c of dc?.combatants ?? []) if (c.tokenDoc?.flags?.[NS]?.isSummon || c.tokenDoc?.flags?.[NS]?.isPhantasm) summons[strip(c.name)] = { perRound: c.turnsPerRound, left: c.turnsRemaining, side: c.side }; });
  P.summons = summons;
  const names = out.acts.NU;
  const ik = names.findIndex((x) => x.includes("Keren Lean") && x.includes("Numen"));
  P.numen = { acts: names.slice(0, 14), summonIdx: ik };
  const after = names.slice(ik + 1, ik + 3);
  ok("D Keren cast the summon", ik >= 0, names.slice(0, 10));
  const nx = (after[0] ?? "").split(":");
  ok("D precondition: the summon is a phantasm with 0 turns of its own", Object.values(summons).some((v) => v.perRound === 0), summons);
  ok("D the summon acts straight after Keren (same round)", after.length > 0 && !!summons[nx[1]] && nx[0] === names[ik].split(":")[0], { summon: names[ik], next: after, summons });
}
out.verdict = out.fails.length === 0 && out.errors.length === 0 ? "PASS" : "FAIL";
return out;
