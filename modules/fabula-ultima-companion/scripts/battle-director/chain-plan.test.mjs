// ============================================================================
// Chain N — engine adapter helpers + hit counter rules.
//
//     node scripts/battle-director/chain-plan.test.mjs
//
// The parts of the Chain adapter that decide what each later strike inherits
// from the confirmed card (accuracy re-base, the one-shot block), plus the
// keyword gate, random-target narrowing, the RESOLVE hit view, and the hit
// counter's counting rules. buildChainPlan itself needs a live director
// (dice, recompute) and is covered by the live run; only who each strike is
// aimed at is checked here.
// ============================================================================

const {
  chainSpecFor, drawChainTargets, narrowToTargets, strikesPerTarget,
  isBlockingOverride, rebaseAccuracyOverride, chainHitsView, _test,
  chainCombinedLine, chainCombinedMissOf, chainMissesOf,
} = await import("./chain-plan.js");
const { makeRng } = await import("./chain-strikes.js");

let failed = 0, passed = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { passed++; return; }
  failed++;
  console.log(`FAIL  ${label}\n      got  ${g}\n      want ${w}`);
}

// ── keyword gate ─────────────────────────────────────────────────────────────
const skill = (kw) => ({ system: { props: { action_keywords: kw } } });
eq("skill chain (one roll)", chainSpecFor({ kind: "Skill", skillItem: skill("pierce, chain 3"), isCheck: true, hasDamage: true }), { count: 3, mode: "single" });
eq("skill chain (separate)", chainSpecFor({ kind: "Skill", skillItem: skill("chain 3 separate"), isCheck: true, hasDamage: true }), { count: 3, mode: "separate" });
eq("weapon chain on an attack", chainSpecFor({ kind: "Attack", weapon: { actionKeywords: "chain 2 random" } }), { count: 2, mode: "random" });
eq("weapon keywords ignored for a skill", chainSpecFor({ kind: "Skill", weapon: { actionKeywords: "chain 2" }, isCheck: true, hasDamage: true }), null);
// An auto-hit skill (no Check) can be a ONE-ROLL Chain (its ticks split the card's damage),
// never a separate / random / pick Chain (those strikes each roll).
eq("no check: one-roll chain allowed", chainSpecFor({ kind: "Skill", skillItem: skill("chain 3"), isCheck: false, hasDamage: true }), { count: 3, mode: "single" });
eq("no check: separate chain refused", chainSpecFor({ kind: "Skill", skillItem: skill("chain 3 separate"), isCheck: false, hasDamage: true }), null);
eq("no check: hidden one-roll allowed", chainSpecFor({ kind: "Skill", skillItem: skill("chain 8 hidden"), isCheck: false, hasDamage: true }), { count: 8, mode: "single", hidden: true });
eq("no check: formula one-roll", chainSpecFor({ kind: "Skill", skillItem: skill("chain {N}"), isCheck: false, hasDamage: true, evalCount: () => 6 }), { count: 6, mode: "single" });
eq("no damage, no chain", chainSpecFor({ kind: "Skill", skillItem: skill("chain 3"), isCheck: false, hasDamage: false }), null);
// `chain {FORMULA}`: evaluated by the caller's evalCount; no evaluator = no Chain.
eq("formula chain evaluated", chainSpecFor({ kind: "Skill", skillItem: skill("fire, chain {OWN_PHANTASM_COUNT + 2}"), isCheck: true, hasDamage: true, evalCount: (f) => (f === "OWN_PHANTASM_COUNT + 2" ? 5 : 0) }), { count: 5, mode: "single" });
eq("formula chain under 2 = none", chainSpecFor({ kind: "Skill", skillItem: skill("chain {N}"), isCheck: true, hasDamage: true, evalCount: () => 1 }), null);
eq("formula chain without evaluator = none", chainSpecFor({ kind: "Skill", skillItem: skill("chain {N}"), isCheck: true, hasDamage: true }), null);
eq("formula chain evaluator throws = none", chainSpecFor({ kind: "Skill", skillItem: skill("chain {N}"), isCheck: true, hasDamage: true, evalCount: () => { throw new Error("x"); } }), null);
eq("no damage, no chain", chainSpecFor({ kind: "Skill", skillItem: skill("chain 3"), isCheck: true, hasDamage: false }), null);
eq("old Combo items never chain", chainSpecFor({ kind: "Skill", skillItem: skill("combo 3"), isCheck: true, hasDamage: true }), null);

// ── random targets at COMPUTE ────────────────────────────────────────────────
{
  const d = drawChainTargets({ count: 4, mode: "random" }, ["A", "B", "C"], makeRng(3));
  eq("random: spec carries 4 strike targets", d.spec.strikeTargets.length, 4);
  // Random-target Chain card (2026-11-28): random keeps every target on the card, like seek.
  eq("random: keeps every target on the card", d.keep, null);
  const n = narrowToTargets({
    targets: [{ tokenUuid: "A" }, { tokenUuid: "B" }, { tokenUuid: "C" }],
    perTargetResults: [{ tokenUuid: "A" }, { tokenUuid: "B" }, { tokenUuid: "C" }],
    hitTokenUuids: ["A", "C"],
  }, ["C"]);
  eq("narrow: targets", n.targets.map((t) => t.tokenUuid), ["C"]);
  eq("narrow: rows", n.perTargetResults.map((t) => t.tokenUuid), ["C"]);
  eq("narrow: hit list", n.hitTokenUuids, ["C"]);
  eq("separate mode keeps the card", drawChainTargets({ count: 3, mode: "separate" }, ["A"]).keep, null);
  const sk = drawChainTargets({ count: 4, mode: "seek" }, ["A", "B", "C"], makeRng(3));
  eq("seek mode keeps every target on the card", sk.keep, null);
  eq("seek mode draws one target per strike", sk.spec.strikeTargets.length === 4 && sk.spec.strikeTargets.every((l) => l.length === 1), true);
  eq("seek mode draws like random", sk.spec.strikeTargets, drawChainTargets({ count: 4, mode: "random" }, ["A", "B", "C"], makeRng(3)).spec.strikeTargets);
  eq("one-roll mode keeps the card", drawChainTargets({ count: 3, mode: "single" }, ["A", "B"]).keep, null);
  eq("pick mode: round-robin over the picks", drawChainTargets({ count: 3, mode: "pick" }, ["A", "B"]).spec.strikeTargets, [["A"], ["B"], ["A"]]);
  eq("strikes per target (random)", strikesPerTarget({ count: 3, strikeTargets: [["A"], ["B"], ["A"]] }), { A: 2, B: 1 });
  eq("strikes per target (same)", strikesPerTarget({ count: 2 }, ["A", "B"]), { A: 2, B: 2 });
}

// ── what later strikes inherit ───────────────────────────────────────────────
eq("Ninja Log set 0 is a one-shot block", isBlockingOverride({ ops: [{ op: "set", amount: 0 }] }), true);
eq("multiply 0 is a block", isBlockingOverride({ ops: [{ op: "multiply", amount: 0 }] }), true);
eq("a flat reduction is not", isBlockingOverride({ ops: [{ op: "add", amount: -5 }] }), false);
eq("halving is not", isBlockingOverride({ ops: [{ op: "multiply", amount: 0.5 }] }), false);
eq("legacy single-op set 0", isBlockingOverride({ op: "set", amount: 0 }), true);

eq("additive bonus re-bases on the strike's roll",
  rebaseAccuracyOverride({ from: 12, to: 14, parts: [{ source: "Aim", amount: 2 }] }, { total: 9 }),
  { from: 9, to: 11, blocked: false, via: null, reactorName: null, parts: [{ source: "Aim", amount: 2 }] });
eq("Crossfire set 0 stays absolute",
  rebaseAccuracyOverride({ from: 12, to: 0, parts: [], via: "Crossfire" }, { total: 15 }).to, 0);
eq("a reroll belonged to strike 1", rebaseAccuracyOverride({ from: 8, to: 13, rerolled: true }, { total: 10 }), null);
eq("a reroll's additive bonuses still ride every strike (Divination + Spellweave)",
  rebaseAccuracyOverride({ from: 6, to: 12, rerolled: true, newRoll: { total: 11 }, parts: [{ source: "Spellweave", amount: 1 }] }, { total: 10 }),
  { from: 10, to: 11, blocked: false, via: null, reactorName: null, parts: [{ source: "Spellweave", amount: 1 }] });
eq("GM accuracy parts belong to strike 1",
  rebaseAccuracyOverride({ from: 10, to: 16, gm: true, parts: [{ source: "Aim", amount: 2 }, { source: "GM adjustment", amount: 4, gm: true }] }, { total: 7 }).to,
  9);
eq("GM-only override: nothing to carry",
  rebaseAccuracyOverride({ from: 10, to: 15, gm: true, parts: [{ source: "GM adjustment", amount: 5, gm: true }] }, { total: 7 }),
  null);

// ── per-target row → strike outcome ──────────────────────────────────────────
const ev = _test.evaluateRow;
eq("row: miss", ev({ hit: false, defense: 12 }, {}).kind, "miss");
eq("row: Ninja Log block", ev({ hit: true, damage: 0, damageOverride: { ops: [{ op: "set", amount: 0 }], from: 40, to: 0, via: "Ninja Log" } }, {}),
  { hit: true, kind: "block", blockedBy: "Ninja Log", defense: null });
eq("row: absorb", ev({ hit: true, damage: 30, affinity: "AB" }, {}).kind, "absorb");
eq("row: immune", ev({ hit: true, damage: 0, affinity: "IM" }, {}).kind, "immune");
eq("row: crit hit", (({ kind, amount, isCrit }) => ({ kind, amount, isCrit }))(ev({ hit: true, damage: 54, crit: true }, {})), { kind: "hit", amount: 54, isCrit: true });
eq("row: pierce half-hit", (({ kind, pierce, isCrit }) => ({ kind, pierce, isCrit }))(ev({ hit: false, pierceMiss: true, damage: 20, crit: false }, {})), { kind: "hit", pierce: true, isCrit: false });
eq("row: element falls back to the action's", ev({ hit: true, damage: 5 }, { damage: { element: "fire" } }).element, "fire");

// ── one-roll Chain plan from the card's own rows ─────────────────────────────
{
  const ar = { _instanceId: "act1", hitTokenUuids: ["A"], damage: { element: "ice" } };
  const rows = [
    { tokenUuid: "A", actorUuid: "Actor.a", name: "Hina", hit: true, damage: 12, affinity: "NE", crit: true },
    { tokenUuid: "B", actorUuid: "Actor.b", name: "Fjord", hit: false, defense: 14 },
  ];
  const states = new Map([["A", { hp: 50, maxHp: 50, shield: 0 }], ["B", { hp: 40, maxHp: 40, shield: 0 }]]);
  const meta = new Map([["A", { actorUuid: "Actor.a", name: "Hina" }], ["B", { actorUuid: "Actor.b", name: "Fjord" }]]);
  const plan = _test.planOneRoll(ar, { count: 3, mode: "single" }, rows, states, meta);
  eq("one roll: a single plan, nothing rolled", [plan.single, plan.mode, plan.strikes.length, plan.strikes.every((s) => s.roll === null)], [true, "single", 3, true]);
  eq("one roll: the card's hit list stands", plan.hitTokenUuids, ["A"]);
  eq("one roll: Hina's ticks + breakdown", [plan.strikes.map((s) => s.outcomes.find((o) => o.tokenUuid === "A").amount), plan.perTarget.A.breakdown], [[4, 4, 4], "4 + 4 + 4★"]);
  eq("one roll: Fjord's single MISS", plan.strikes.map((s) => s.outcomes.find((o) => o.tokenUuid === "B").kind), ["miss", "skip", "skip"]);
  eq("one roll: no Opportunity of its own (the card's crit is the card's)", [plan.attackerOpportunity, plan.firstCritStrike], [false, null]);
  eq("one roll: element from the action", plan.strikes[0].outcomes[0].element, "ice");
}

// ── separate Chain: everyone else sees ONE combined result ───────────────────
{
  const ct = { tokenUuid: "A", landed: 2, hitsLanded: 2, crits: 1, landedStrikes: [
    { index: 1, total: 11, hr: 5 }, { index: 3, total: 14, hr: 6, isCrit: true },
  ] };
  const line = chainCombinedLine(ct, { finalValue: 23, valueDirection: "loss", shieldAbsorbed: 4 }, { roll: { total: 9, hr: 3 } });
  eq("combined: the total as written, the best landed roll, crit if any",
    [line.finalValue, line.shieldAbsorbed, line.total, line.hr, line.isCrit, line.pierce, line.chainStrike, line.chainRepeat],
    [23, 4, 14, 6, true, false, null, false]);
  eq("combined: pierce only when no strike truly hit",
    chainCombinedLine({ landed: 1, hitsLanded: 0, landedStrikes: [{ total: 7, hr: 2 }] }).pierce, true);

  const plan = (aKinds) => ({
    perTarget: { A: {
      landed: aKinds.filter((k) => k === "hit").length,
      missed: aKinds.filter((k) => k === "miss").length,
      blocked: aKinds.filter((k) => k === "block").length,
    } },
    strikes: aKinds.map((kind, i) => ({ index: i + 1, roll: { total: [9, 12, 7][i] ?? 5 }, outcomes: [{ tokenUuid: "A", kind, defense: 13 }] })),
  });
  const row = { tokenUuid: "A", defense: 13 };
  eq("misses: every missed strike, with its roll", chainMissesOf(plan(["miss", "hit", "miss"]), row).map((m) => [m.chainStrike, m.total]), [[1, 9], [3, 7]]);
  eq("combined miss: hit / miss / hit is a HIT — no miss event", chainCombinedMissOf(plan(["hit", "miss", "hit"]), row), []);
  const all = chainCombinedMissOf(plan(["miss", "miss", "miss"]), row);
  eq("combined miss: all three missed — ONE miss, the closest strike", all.map((m) => [m.total, m.strikesMissed, m.chainStrike]), [[12, 3, null]]);
  eq("combined miss: a blocked strike hit (Ninja Log) — no miss", chainCombinedMissOf(plan(["block", "miss"]), row), []);
  eq("combined miss: no plan entry — nothing", chainCombinedMissOf({ perTarget: {} }, row), []);
}

// ── RESOLVE view of a Chain's targets ────────────────────────────────────────
{
  const plan = { perTarget: {
    A: { landed: 2, hitsLanded: 2, crits: 1, damage: 107 },
    B: { landed: 0, hitsLanded: 0, crits: 0, damage: 0 },
    C: { landed: 1, hitsLanded: 0, crits: 0, damage: 9 },
  } };
  const rows = chainHitsView(plan, [
    { tokenUuid: "A", hit: false, damage: 0, damageOverride: { to: 0 } },
    { tokenUuid: "B", hit: true, damage: 50 },
    { tokenUuid: "C", hit: false, damage: 0 },
  ]);
  eq("view: A hit by later strikes", [rows[0].hit, rows[0].damage, rows[0].crit, "damageOverride" in rows[0]], [true, 107, true, false]);
  eq("view: B missed every strike", [rows[1].hit, rows[1].damage], [false, 0]);
  eq("view: C only pierced", [rows[2].hit, rows[2].pierceMiss, rows[2].damage], [false, true, 9]);
}

// ── hit counter rules (minimal DOM stub) ─────────────────────────────────────
{
  const el = () => ({
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    style: {}, textContent: "", innerHTML: "", offsetWidth: 0, childElementCount: 0,
    querySelector() { return this._child ??= el(); }, getBoundingClientRect() { return { bottom: 0 }; },
  });
  const root = el();
  let created = false;
  globalThis.document = {
    getElementById: (id) => (id === "fud-hit-counter" && created ? root : null),
    createElement: () => { created = true; return root; },
    head: { appendChild() {} }, body: { appendChild() {} },
  };
  globalThis.window = { innerHeight: 800 };
  globalThis.requestAnimationFrame = (fn) => fn();
  globalThis.Hooks = { on() {}, callAll() {} };
  const { _test: hc } = await import("./hit-counter.js");
  const t = (n) => new Promise((r) => setTimeout(r, n));

  hc.onMessage({ op: "begin", id: "a1", side: "party" });
  hc.onNumber({ kind: "loss", tokenUuid: "T1", resource: "hp", amount: 30 });
  hc.onNumber({ kind: "loss", tokenUuid: "T2", resource: "hp", amount: 25 });
  hc.onNumber({ kind: "loss", tokenUuid: "T3", resource: "hp", amount: 20 });
  eq("AoE: one hit per target", [hc.state.hits, hc.state.damage], [3, 75]);

  hc.onMessage({ op: "begin", id: "a2", side: "enemy" });
  hc.onNumber({ kind: "loss", tokenUuid: "T1", resource: "shield", amount: 10 });
  hc.onNumber({ kind: "loss", tokenUuid: "T1", resource: "hp", amount: 43 });
  eq("shield + HP of one hit = one hit", [hc.state.hits, hc.state.damage], [1, 53]);
  await t(80);
  hc.onNumber({ kind: "miss", tokenUuid: "T1" });
  hc.onNumber({ kind: "gain", tokenUuid: "T1", resource: "hp", amount: 9 });
  hc.onNumber({ kind: "absorb", tokenUuid: "T1", amount: 9 });
  eq("MISS, heals and absorbs never count", hc.state.hits, 1);
  hc.onNumber({ kind: "loss", tokenUuid: "T1", resource: "hp", amount: 54 });
  eq("a later strike on the same target counts", [hc.state.hits, hc.state.damage, hc.state.side], [2, 107, "enemy"]);

  hc.onMessage({ op: "end", id: "a2" });
  hc.onNumber({ kind: "loss", tokenUuid: "T1", resource: "hp", amount: 12 });
  eq("numbers after the window closes are not this action's", hc.state.hits, 2);
  hc.onMessage({ op: "end", id: "someone-else" });
  eq("an end for another action is ignored", hc.state.active, false);
}

// ── per-strike elements (Asura Strike) ────────────────────────────────────────
{
  const { strikeElementsOf, strikeArFor } = await import("./chain-plan.js");
  const flagged = (kw, els) => ({ system: { props: { action_keywords: kw } }, flags: { "fabula-ultima-companion": { chainElements: els } } });
  eq("elements: array", strikeElementsOf(flagged("", ["Bolt", "Fire", "ICE", "air"])), ["bolt", "fire", "ice", "air"]);
  eq("elements: comma string", strikeElementsOf(flagged("", "bolt, fire,ice  air")), ["bolt", "fire", "ice", "air"]);
  eq("elements: none", strikeElementsOf(skill("chain 4 seek")), null);
  eq("elements: empty", strikeElementsOf(flagged("", "")), null);
  eq("spec carries elements (seek)", chainSpecFor({ kind: "Skill", skillItem: flagged("pierce, chain 4 seek", ["bolt", "fire", "ice", "air"]), isCheck: true, hasDamage: true }),
    { count: 4, mode: "seek", elements: ["bolt", "fire", "ice", "air"] });
  eq("one-roll chain ignores elements", chainSpecFor({ kind: "Skill", skillItem: flagged("chain 4", ["bolt", "fire"]), isCheck: true, hasDamage: true }), { count: 4, mode: "single" });
  const ar = { damageType: "Bolt", x: 1 }, spec = { count: 4, mode: "seek", elements: ["bolt", "fire", "ice", "air"] };
  eq("strike 1 keeps the card", strikeArFor(ar, spec, 1), ar);
  eq("strike 2 = fire", strikeArFor(ar, spec, 2), { damageType: "fire", x: 1, _strikeElement: "fire" });
  eq("strike 4 = air", strikeArFor(ar, spec, 4), { damageType: "air", x: 1, _strikeElement: "air" });
  eq("short list repeats its last", strikeArFor(ar, { elements: ["bolt", "fire"] }, 4), { damageType: "fire", x: 1, _strikeElement: "fire" });
  eq("no list = card", strikeArFor(ar, { count: 4 }, 3), ar);
  eq("strike element names the outcome", _test.evaluateRow({ hit: true, damage: 40, element: "bolt", affinity: "RS" }, strikeArFor(ar, spec, 3)).element, "ice");
  // RESOLVE view: a duplicate card row resolves once; mixed absorb + damage writes the net
  const plan = { perTarget: {
    a: { landed: 2, hitsLanded: 2, crits: 0, damage: 20 + 87 + 172, hpLoss: 192, shieldLoss: 0, hpGain: 87 },
    b: { landed: 1, hitsLanded: 1, crits: 0, damage: 40, hpLoss: 40, shieldLoss: 0, hpGain: 0 },
    c: { landed: 2, hitsLanded: 2, crits: 0, damage: 100, hpLoss: 10, shieldLoss: 0, hpGain: 90 },
  } };
  const view = chainHitsView(plan, [{ tokenUuid: "a", affinity: "RS" }, { tokenUuid: "b", affinity: "RS" }, { tokenUuid: "b", affinity: "RS" }, { tokenUuid: "c", affinity: "NE" }]);
  eq("duplicate row resolves once", view.map((r) => r.tokenUuid), ["a", "b", "c"]);
  eq("mixed absorb nets a loss", [view[0].damage, view[0].affinity], [105, "NE"]);
  eq("plain target unchanged", [view[1].damage, view[1].affinity], [40, "RS"]);
  eq("mixed absorb nets a heal", [view[2].damage, view[2].affinity], [80, "AB"]);
  const only = chainHitsView({ perTarget: { h: { landed: 1, hitsLanded: 1, crits: 0, damage: 87, hpLoss: 0, shieldLoss: 0, hpGain: 87 } } }, [{ tokenUuid: "h", affinity: "RS" }]);
  eq("only an absorbed strike heals (card affinity ignored)", [only[0].damage, only[0].affinity], [87, "AB"]);
  // Provoke on a drawn Chain: no pin since 2026-11-28 (random targets ignore Provoke)
  const { pinProvokerStrike } = await import("./chain-plan.js");
  eq("2026-11-28: a drawn chain ignores Provoke (seek)", pinProvokerStrike({ spec: { count: 4, mode: "seek", strikeTargets: [["h"], ["k"], ["k"], ["z"]] }, keep: null }, ["b"]).spec.strikeTargets, [["h"], ["k"], ["k"], ["z"]]);
  eq("2026-11-28: a drawn chain ignores Provoke (random)", pinProvokerStrike({ spec: { count: 2, mode: "random", strikeTargets: [["h"], ["h"]] }, keep: null }, ["b"]).spec.strikeTargets, [["h"], ["h"]]);
  // the retired 11-11 pin, behind its test flag
  const L = { legacy11_11: true };
  const seek = (st) => ({ spec: { count: 4, mode: "seek", strikeTargets: st }, keep: null });
  eq("provoker already struck: unchanged", pinProvokerStrike(seek([["h"], ["b"], ["k"], ["z"]]), ["b"], L).spec.strikeTargets, [["h"], ["b"], ["k"], ["z"]]);
  eq("provoker missed by the draw: strike 1 moves to it", pinProvokerStrike(seek([["h"], ["k"], ["k"], ["z"]]), ["b"], L).spec.strikeTargets, [["b"], ["k"], ["k"], ["z"]]);
  eq("no provoker: unchanged", pinProvokerStrike(seek([["h"], ["k"]]), [], L).spec.strikeTargets, [["h"], ["k"]]);
  eq("random mode keeps the provoker on the card", pinProvokerStrike({ spec: { count: 2, mode: "random", strikeTargets: [["h"], ["h"]] }, keep: ["h"] }, ["b"], L).keep, ["h", "b"]);
  eq("pick mode untouched (the author chose)", pinProvokerStrike({ spec: { count: 2, mode: "pick", strikeTargets: [["h"], ["k"]] }, keep: ["h", "k"] }, ["b"]).spec.strikeTargets, [["h"], ["k"]]);
}

// ── volley ───────────────────────────────────────────────────────────────────
{
  const { pinProvokerStrike, strikeArFor } = await import("./chain-plan.js");
  eq("weapon volley chain", chainSpecFor({ kind: "Attack", weapon: { actionKeywords: "chain 5 volley" } }), { count: 5, mode: "volley" });
  eq("no check: volley refused", chainSpecFor({ kind: "Skill", skillItem: skill("chain 5 volley"), isCheck: false, hasDamage: true }), null);
  const d = drawChainTargets({ count: 5, mode: "volley" }, ["A", "B", "C"], makeRng(3));
  eq("volley draws a target per shot", d.spec.strikeTargets.length === 5 && d.spec.strikeTargets.every((l) => l.length === 1), true);
  eq("volley keeps every target on the card", d.keep, null);
  eq("pick still keeps the picked set", drawChainTargets({ count: 2, mode: "pick" }, ["A", "B", "C"]).keep, ["A", "B"]);
  eq("volley ignores Provoke like random (2026-11-28)",
    pinProvokerStrike({ spec: { count: 3, mode: "volley", strikeTargets: [["h"], ["k"], ["k"]] }, keep: ["h", "k"] }, ["b"]).spec.strikeTargets,
    [["h"], ["k"], ["k"]]);
  const spec = { count: 3, mode: "volley", strikeTargets: [["A"], ["A"], ["B"]] };
  const ar = { x: 1 };
  eq("volley strike 1 is the card", strikeArFor(ar, spec, 1), ar);
  eq("volley strike 2 carries its shot", strikeArFor(ar, spec, 2), { x: 1, _volley: { shots: 3, shot: 1, targets: { A: { shots: 2, shot: 1 }, B: { shots: 1, shot: null } } } });
  eq("volley strike + element", strikeArFor(ar, { ...spec, elements: ["ice", "fire"] }, 3)._strikeElement, "fire");
  eq("volley strike 3 shot index", strikeArFor(ar, spec, 3)._volley.targets.B, { shots: 1, shot: 0 });
  eq("random strikes carry no volley", strikeArFor(ar, { ...spec, mode: "random" }, 2), ar);
}

// ── who each strike is aimed at once Protect has changed the card ────────────
{
  const { buildChainPlan } = await import("./chain-plan.js");
  // Creatures at 0 HP: the plan names every strike's target without rolling later strikes.
  globalThis.fromUuid = async (u) => ({ actor: { uuid: `Actor.${u}`, name: u, system: { props: { current_hp: 0, max_hp: 10 } } } });
  const slot = (u, from = null) => ({ actorUuid: `Actor.${u}`, tokenUuid: u, name: u, ...(from ? { redirectedFrom: { actorUuid: `Actor.${from}`, tokenUuid: from, originTokenUuid: from } } : {}) });
  const arOf = (targets, chain) => ({ kind: "Skill", chain, roll: { rA: 1, rB: 2 }, targets, perTargetResults: targets.map((t) => ({ ...t, hit: true, damage: 1 })) });
  const aimed = (plan) => plan.strikes.map((s) => s.outcomes.map((o) => o.tokenUuid));
  const pick = drawChainTargets({ count: 2, mode: "pick" }, ["Blanche", "Zarg"]).spec;

  eq("pick: no Protect", aimed(await buildChainPlan(null, arOf([slot("Blanche"), slot("Zarg")], pick))), [["Blanche"], ["Zarg"]]);
  // Hina covers Blanche, Blanche covers Zarg.
  const both = arOf([slot("Hina", "Blanche"), slot("Blanche", "Zarg")], pick);
  const first = await buildChainPlan(null, both);
  eq("pick: each Protect moves one strike", aimed(first), [["Hina"], ["Blanche"]]);
  eq("pick: the action keeps the original lists", both.chain.strikeTargets, [["Blanche"], ["Zarg"]]);
  eq("pick: the plan hands back no strike lists", "strikeTargets" in first || "spec" in first || "chain" in first, false);
  eq("pick: planned again, no strike moves twice", aimed(await buildChainPlan(null, { ...both, chainPlan: first })), [["Hina"], ["Blanche"]]);
  // Separate: every strike hits everyone on the card as it now stands.
  const sep = drawChainTargets({ count: 2, mode: "separate" }, ["Blanche", "Zarg"]).spec;
  eq("separate: no lists before Protect", "strikeTargets" in sep, false);
  eq("separate: strikes are not moved again", aimed(await buildChainPlan(null, { ...both, chain: sep })), [["Hina", "Blanche"], ["Hina", "Blanche"]]);
}

console.log(`chain-plan: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
process.exit();
