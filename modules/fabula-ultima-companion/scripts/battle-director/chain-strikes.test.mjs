// ============================================================================
// Chain N — pure strike planner.
//
//     node scripts/battle-director/chain-strikes.test.mjs
//
// One action card, N strikes, each with its own accuracy and damage. These
// pin the rules the planner owns: the keyword forms, per-strike targets, the
// running state from strike to strike (KO cut-off, shield, blockers, the
// hits-this-turn tally), one Opportunity per side, the per-target breakdown,
// and pseudo multi-hit ticks that always add up.
//
// Pure module, so no Foundry globals are needed.
// ============================================================================

const {
  parseChainKeyword, assignStrikeTargets, planStrikes, createStrikeWalker, applyStrikeToState,
  breakdownForTarget, summarizeTarget, splitTicks, fallbackBeatMs, makeRng,
  foldChargeSteps, aeRefreshIsNoop, isSeparateChain, planSingleChain, singleBreakdown, redirectSeek,
} = await import("./chain-strikes.js");

let failed = 0, passed = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { passed++; return; }
  failed++;
  console.log(`FAIL  ${label}\n      got  ${g}\n      want ${w}`);
}

// ── keyword ──────────────────────────────────────────────────────────────────
eq("chain 3 = one roll",   parseChainKeyword(["chain 3"]),            { count: 3, mode: "single" });
eq("chain(2)",             parseChainKeyword("pierce, chain(2)"),     { count: 2, mode: "single" });
eq("chain 3 separate",     parseChainKeyword(["chain 3 separate"]),   { count: 3, mode: "separate" });
eq("chain x4 random",      parseChainKeyword(["chain x4 random"]),    { count: 4, mode: "random" });
eq("chain:3:pick",         parseChainKeyword(["chain:3:pick"]),       { count: 3, mode: "pick" });
eq("Chain 3 (case)",       parseChainKeyword(["Chain 3"]),            { count: 3, mode: "single" });
eq("chain 8 hidden",       parseChainKeyword("pierce, overflow, chain 8 hidden"), { count: 8, mode: "single", hidden: true });
eq("bare chain ignored",   parseChainKeyword(["chain"]),              null);
eq("chain 1 is no chain",  parseChainKeyword(["chain 1"]),            null);
eq("combo is not chain",   parseChainKeyword(["combo 2"]),            null);
eq("capped at 30",         parseChainKeyword(["chain 99"]),           { count: 30, mode: "single" });
eq("chain 24 (Zarg volley)", parseChainKeyword(["chain 24"]),         { count: 24, mode: "single" });
// `chain {FORMULA}`: the count is evaluated later (chain-plan chainSpecFor evalCount); case is kept.
eq("chain {formula}",      parseChainKeyword('fire, chain {OWN_PHANTASM_COUNT + OWN_NUMEN_COUNT * 2 + (ON_FIELD("Leichi") + ON_FIELD("Leilan") > 0) + 2}'),
                           { count: null, formula: 'OWN_PHANTASM_COUNT + OWN_NUMEN_COUNT * 2 + (ON_FIELD("Leichi") + ON_FIELD("Leilan") > 0) + 2', mode: "single" });
eq("chain {formula} hidden", parseChainKeyword(["chain {A + 1} hidden"]), { count: null, formula: "A + 1", mode: "single", hidden: true });
eq("chain {formula} separate", parseChainKeyword(["Chain {A} separate"]), { count: null, formula: "A", mode: "separate" });
{
  const { resolveChainCount } = await import("./chain-strikes.js");
  const f = parseChainKeyword(["chain {X}"]);
  eq("formula resolves to its count", resolveChainCount(f, 7), { count: 7, mode: "single" });
  eq("formula under 2 is no chain", resolveChainCount(f, 1), null);
  eq("formula clamps at CHAIN_MAX", resolveChainCount(f, 99), { count: 30, mode: "single" });
  eq("formula floors", resolveChainCount(f, 4.9), { count: 4, mode: "single" });
  eq("literal spec passes through", resolveChainCount({ count: 3, mode: "single" }, 9), { count: 3, mode: "single" });
}
eq("other words ignored",  parseChainKeyword(["chain reaction"]),     null);
eq("unknown mode word ignored", parseChainKeyword(["chain 3 same"]),  null);
eq("separate kinds", ["single", "separate", "random", "pick"].map((mode) => isSeparateChain({ count: 3, mode })), [false, true, true, true]);

// ── per-strike targets ───────────────────────────────────────────────────────
eq("same: every strike hits all card targets",
  assignStrikeTargets({ count: 2, mode: "same", cardTargets: ["A", "B"] }),
  { strikeTargets: [["A", "B"], ["A", "B"]], cardTargets: ["A", "B"] });
{
  const r = assignStrikeTargets({ count: 5, mode: "random", pool: ["A", "B", "C"], rng: makeRng(7) });
  eq("random: one target per strike", r.strikeTargets.every((l) => l.length === 1), true);
  eq("random: targets come from the pool", r.strikeTargets.every(([t]) => ["A", "B", "C"].includes(t)), true);
  eq("random: card shows the distinct set", r.cardTargets.every((t) => r.strikeTargets.some(([x]) => x === t)), true);
  const again = assignStrikeTargets({ count: 5, mode: "random", pool: ["A", "B", "C"], rng: makeRng(7) });
  eq("random: seeded draw is repeatable", again.strikeTargets, r.strikeTargets);
}
eq("pick: one creature takes every strike",
  assignStrikeTargets({ count: 3, mode: "pick", picks: ["A"] }),
  { strikeTargets: [["A"], ["A"], ["A"]], cardTargets: ["A"] });
eq("pick: round-robin in pick order",
  assignStrikeTargets({ count: 3, mode: "pick", picks: ["A", "B"] }).strikeTargets,
  [["A"], ["B"], ["A"]]);
eq("pick: more picks than strikes leaves the last unstruck",
  assignStrikeTargets({ count: 2, mode: "pick", picks: ["A", "B", "C"] }).cardTargets,
  ["A", "B"]);
eq("random with an empty pool falls back to the card",
  assignStrikeTargets({ count: 2, mode: "random", pool: [], cardTargets: ["A"] }).strikeTargets,
  [["A"], ["A"]]);

// ── state math ───────────────────────────────────────────────────────────────
{
  const s = { hp: 50, maxHp: 100, shield: 10 };
  eq("shield soaks first", applyStrikeToState(s, { kind: "hit", amount: 25 }),
    { hpBefore: 50, hpAfter: 35, shieldBefore: 10, shieldAfter: 0, hpLoss: 15, shieldLoss: 10, hpGain: 0 });
  eq("hp clamps at 0", applyStrikeToState(s, { kind: "hit", amount: 99 }).hpAfter, 0);
  const a = { hp: 90, maxHp: 100, shield: 0 };
  eq("absorb heals up to max", applyStrikeToState(a, { kind: "absorb", amount: 30 }).hpGain, 10);
  const i = { hp: 40, maxHp: 40, shield: 0 };
  eq("immune changes nothing", applyStrikeToState(i, { kind: "immune", amount: 0 }).hpAfter, 40);
}

// ── the walk ─────────────────────────────────────────────────────────────────
// Evaluate from a table: per strike index, per target → outcome.
const table = (rows) => (strike, uuid) => rows[strike.index]?.[uuid] ?? { hit: false, kind: "miss" };
const roll = (o = {}) => ({ total: 12, hr: 6, isCrit: false, isFumble: false, ...o });

{ // Dark Bane ×3 on Blanche: 53, miss, 54 crit = 107.
  const states = new Map([["B", { hp: 176, maxHp: 176, shield: 0, priorHits: 0 }]]);
  const plan = planStrikes({
    strikes: [1, 2, 3].map((i) => ({ index: i, roll: roll({ isCrit: i === 3 }), targets: ["B"] })),
    states,
    evaluate: table({
      1: { B: { hit: true, kind: "hit", amount: 53 } },
      2: { B: { hit: false, kind: "miss" } },
      3: { B: { hit: true, kind: "hit", amount: 54, isCrit: true } },
    }),
  });
  const t = plan.perTarget.get("B");
  eq("chain3: landed", t.landed, 2);
  eq("chain3: missed", t.missed, 1);
  eq("chain3: damage", t.damage, 107);
  eq("chain3: hp after", states.get("B").hp, 69);
  eq("chain3: landed total", plan.landed, 2);
  eq("chain3: one opportunity from strike 3", [plan.attackerOpportunity, plan.firstCritStrike], [true, 3]);
  eq("chain3: breakdown", breakdownForTarget(plan, "B"), "53 / MISS / 54★");
  eq("chain3: summary", summarizeTarget(t), "2 hits, 1 miss");
}

{ // KO mid-chain: the target loses its remaining strikes.
  const states = new Map([["S", { hp: 30, maxHp: 30, shield: 0 }]]);
  const plan = planStrikes({
    strikes: [1, 2, 3].map((i) => ({ index: i, roll: roll(), targets: ["S"] })),
    states,
    evaluate: () => ({ hit: true, kind: "hit", amount: 20 }),
  });
  const t = plan.perTarget.get("S");
  eq("ko: two land, one lost", [t.landed, t.lost], [2, 1]);
  eq("ko: defeated on strike 2", [t.defeated, t.defeatedOnStrike], [true, 2]);
  eq("ko: killing flag on the killing strike", plan.strikes[1].outcomes[0].killing, true);
  eq("ko: third strike is lost", plan.strikes[2].outcomes[0].kind, "lost");
}

{ // Ninja Log: a one-shot blocker stops the first landing strike only.
  const states = new Map([["N", { hp: 100, maxHp: 100, shield: 0, blockers: 1 }]]);
  const plan = planStrikes({
    strikes: [1, 2].map((i) => ({ index: i, roll: roll(), targets: ["N"] })),
    states,
    evaluate: (s, u, st) => (st.blockers > 0
      ? { hit: true, kind: "block", blockedBy: "Ninja Log" }
      : { hit: true, kind: "hit", amount: 40 }),
  });
  eq("block: first strike blocked", plan.strikes[0].outcomes[0].kind, "block");
  eq("block: second strike lands", plan.strikes[1].outcomes[0].amount, 40);
  eq("block: blocker used up", states.get("N").blockers, 0);
  eq("block: breakdown", breakdownForTarget(plan, "N"), "BLOCK / 40");
}

{ // Champion Gloves: the evaluator sees hits that landed earlier in the chain.
  const states = new Map([["G", { hp: 500, maxHp: 500, shield: 0, priorHits: 0 }]]);
  const seen = [];
  planStrikes({
    strikes: [1, 2, 3].map((i) => ({ index: i, roll: roll(), targets: ["G"] })),
    states,
    evaluate: (s, u, st) => { seen.push(st.priorHits); return s.index === 2 ? { hit: false } : { hit: true, kind: "hit", amount: 10 + 5 * st.priorHits }; },
  });
  eq("tally: prior hits seen per strike", seen, [0, 1, 1]);
  eq("tally: grows by landed strikes only", states.get("G").priorHits, 2);
}

{ // Pierce half-hit: lands (deals damage) but is not a hit for the tally.
  const states = new Map([["P", { hp: 100, maxHp: 100, shield: 0, priorHits: 0 }]]);
  const plan = planStrikes({
    strikes: [1, 2].map((i) => ({ index: i, roll: roll(), targets: ["P"] })),
    states,
    evaluate: (s) => (s.index === 1 ? { hit: true, kind: "hit", amount: 8, pierce: true } : { hit: true, kind: "hit", amount: 16 }),
  });
  const t = plan.perTarget.get("P");
  eq("pierce: both land", t.landed, 2);
  eq("pierce: only the real hit counts", [t.hitsLanded, states.get("P").priorHits], [1, 1]);
}

{ // MP damage: 0 MP is not a KO, so later strikes still land.
  const states = new Map([["M", { hp: 10, maxHp: 50, shield: 0, noKo: true }]]);
  const plan = planStrikes({
    strikes: [1, 2].map((i) => ({ index: i, roll: roll(), targets: ["M"] })),
    states,
    evaluate: () => ({ hit: true, kind: "hit", amount: 10 }),
  });
  eq("mp: no lost strikes", [plan.perTarget.get("M").landed, plan.perTarget.get("M").lost, plan.perTarget.get("M").defeated], [2, 0, false]);
}

{ // Incremental walker = planStrikes, step by step.
  const states = new Map([["W", { hp: 25, maxHp: 25, shield: 0 }]]);
  const w = createStrikeWalker(states);
  w.step({ index: 1, roll: roll(), targets: ["W"] }, () => ({ hit: true, kind: "hit", amount: 20 }));
  eq("walker: still standing after strike 1", w.standing("W"), true);
  w.step({ index: 2, roll: roll(), targets: ["W"] }, () => ({ hit: true, kind: "hit", amount: 20 }));
  eq("walker: down after strike 2", w.standing("W"), false);
  w.step({ index: 3, roll: roll(), targets: ["W"] }, () => { throw new Error("evaluate must not run for a downed target"); });
  const plan = w.finish();
  eq("walker: third strike lost", plan.perTarget.get("W").lost, 1);
}

{ // AoE + Chain: same mode hits every target with every strike.
  const states = new Map([["A", { hp: 100, maxHp: 100, shield: 0 }], ["B", { hp: 100, maxHp: 100, shield: 5 }]]);
  const plan = planStrikes({
    strikes: [1, 2].map((i) => ({ index: i, roll: roll(), targets: ["A", "B"] })),
    states,
    evaluate: () => ({ hit: true, kind: "hit", amount: 10 }),
  });
  eq("aoe: 4 landed", plan.landed, 4);
  eq("aoe: shield soaked on B", [plan.perTarget.get("B").shieldLoss, plan.perTarget.get("B").hpLoss], [5, 15]);
}

{ // Fumble: one defender-side flag; crit never set by a fumble.
  const states = new Map([["F", { hp: 100, maxHp: 100, shield: 0 }]]);
  const plan = planStrikes({
    strikes: [
      { index: 1, roll: roll({ isFumble: true }), targets: ["F"] },
      { index: 2, roll: roll({ isFumble: true }), targets: ["F"] },
    ],
    states,
    evaluate: () => ({ hit: false }),
  });
  eq("fumble: one defender opportunity", [plan.defenderOpportunity, plan.firstFumbleStrike, plan.attackerOpportunity], [true, 1, false]);
}

// ── ticks + beat ─────────────────────────────────────────────────────────────
eq("ticks sum exactly (107 over 3)", splitTicks(107, [1, 1, 1]), [36, 35, 36]);
eq("ticks sum exactly (weights)", splitTicks(100, [0.3, 0.3, 0.4]), [30, 30, 40]);
eq("ticks: sum check", splitTicks(997, [1, 2, 3, 4]).reduce((a, b) => a + b, 0), 997);
eq("ticks: no ratios = one tick", splitTicks(50, []), [50]);
eq("beat: short chain keeps 550", fallbackBeatMs(3), 550);
eq("beat: long chain shrinks", fallbackBeatMs(10), 288);
eq("beat: floor at 140", fallbackBeatMs(40), 140);

// ── one-roll Chain: one result shown as N hits ───────────────────────────────
{
  const hit = (amount, extra = {}) => ({ kind: "hit", amount, affinity: "NE", element: "fire", ...extra });
  const st = (hp, shield = 0, extra = {}) => ({ hp, maxHp: hp, shield, ...extra });
  const p = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: hit(13), state: st(100) }] });
  const ticks = p.strikes.map((s) => s.outcomes[0].amount);
  eq("single: ticks add up to the one damage", [ticks, ticks.reduce((a, b) => a + b, 0)], [[4, 5, 4], 13]);
  eq("single: one landed hit, not three", [p.perTarget.A.landed, p.perTarget.A.hitsLanded, p.perTarget.A.damage], [1, 1, 13]);
  eq("single: running HP per tick", p.strikes.map((s) => s.outcomes[0].hpAfter), [96, 91, 87]);
  eq("single: breakdown", singleBreakdown(p.perTarget.A), "4 + 5 + 4");

  const sh = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: hit(30), state: st(100, 15) }] });
  eq("single: shield soaks the early ticks", sh.strikes.map((s) => [s.outcomes[0].shieldLoss, s.outcomes[0].hpLoss]), [[10, 0], [5, 5], [0, 10]]);

  const cr = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: hit(9, { isCrit: true }), state: st(100) }] });
  eq("single: every crit tick gold, banner on the last only",
    cr.strikes.map((s) => [s.outcomes[0].isCrit, s.outcomes[0].critBanner]), [[true, false], [true, false], [true, true]]);
  eq("single: crit breakdown", singleBreakdown(cr.perTarget.A), "3 + 3 + 3★");

  const ms = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: { kind: "miss" }, state: st(100) }] });
  eq("single: a miss shows once", ms.strikes.map((s) => s.outcomes[0].kind), ["miss", "skip", "skip"]);
  eq("single: miss breakdown", [singleBreakdown(ms.perTarget.A), ms.perTarget.A.missed], ["MISS", 1]);

  const bl = planSingleChain({ count: 2, targets: [{ tokenUuid: "A", outcome: { kind: "block", blockedBy: "Ninja Log" }, state: st(100) }] });
  eq("single: a block shows once", bl.strikes.map((s) => s.outcomes[0].kind), ["block", "skip"]);

  const ab = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: { kind: "absorb", amount: 20 }, state: { hp: 90, maxHp: 100, shield: 0 } }] });
  eq("single: an absorb heals once, capped", [ab.strikes[0].outcomes[0].hpGain, ab.strikes[1].outcomes[0].kind, singleBreakdown(ab.perTarget.A)], [10, "skip", "+10"]);

  const ko = planSingleChain({ count: 3, targets: [{ tokenUuid: "A", outcome: hit(30), state: st(12) }] });
  eq("single: a killing hit downs on its LAST tick", ko.strikes.map((s) => s.outcomes[0].killing), [false, false, true]);
  eq("single: overkill ticks still show", [ko.strikes[2].outcomes[0].amount, ko.perTarget.A.defeated, ko.perTarget.A.defeatedOnStrike], [10, true, 3]);

  const mp = planSingleChain({ count: 2, targets: [{ tokenUuid: "A", outcome: hit(50), state: st(10, 0, { noKo: true }) }] });
  eq("single: MP damage never downs", [mp.strikes[1].outcomes[0].killing, mp.perTarget.A.defeated], [false, false]);

  const aoe = planSingleChain({ count: 2, targets: [
    { tokenUuid: "A", outcome: hit(10), state: st(100) },
    { tokenUuid: "B", outcome: { kind: "miss" }, state: st(100) },
  ] });
  eq("single: AoE — each strike slot carries every target", aoe.strikes.map((s) => s.outcomes.map((o) => `${o.tokenUuid}:${o.kind}`)),
    [["A:hit", "B:miss"], ["A:hit", "B:skip"]]);
}

// ── folding a Chain's repeat status writes ───────────────────────────────────
eq("fold: plain sum", foldChargeSteps(1, [{ add: 1, max: 99 }, { add: 1, max: 99 }]), 3);
eq("fold: capped like strike-by-strike", foldChargeSteps(2, [{ add: 2, max: 5 }, { add: 2, max: 5 }]), 5);
eq("fold: per-step caps apply in order", foldChargeSteps(0, [{ add: 3, max: 3 }, { add: 3, max: 4 }]), 4);
eq("fold: no steps keeps the stack", foldChargeSteps(4, []), 4);
eq("fold: missing max = uncapped", foldChargeSteps(0, [{ add: 2 }, { add: 2 }]), 4);
{
  const NS = "fabula-ultima-companion";
  const by = { skillUuid: "Item.s", reactorActorUuid: "Actor.a", reactorTokenUuid: "T.a", effectLabel: "slow_on_hit", appliedAtRound: 2 };
  const ae = { name: "Slow", origin: "Item.s", changes: [{ key: "bonus_dex", mode: 2, value: "-2", priority: null }], statuses: new Set(["slow"]), disabled: false, flags: { [NS]: { charges: 3, directorAppliedBy: by } } };
  const same = JSON.parse(JSON.stringify({ ...ae, statuses: ["slow"] }));
  eq("noop: identical refresh", aeRefreshIsNoop(ae, same, NS), true);
  eq("noop: a reset counter is a change", aeRefreshIsNoop(ae, { ...same, flags: { [NS]: { charges: 2, directorAppliedBy: by } } }, NS), false);
  eq("noop: another applier is a change", aeRefreshIsNoop(ae, { ...same, flags: { [NS]: { charges: 3, directorAppliedBy: { ...by, reactorActorUuid: "Actor.b" } } } }, NS), false);
  eq("noop: different changes", aeRefreshIsNoop(ae, { ...same, changes: [{ key: "bonus_dex", mode: 2, value: "-4" }] }, NS), false);
  eq("noop: core duration is not compared", aeRefreshIsNoop({ ...ae, duration: { startRound: 3 } }, { ...same, duration: { startRound: null } }, NS), true);
}

// ── seek mode: random draw + a downed target's strike goes to a survivor ────
eq("chain 3 seek parses", parseChainKeyword(["chain 3 seek"]), { count: 3, mode: "seek" });
eq("chain {X} seek parses", parseChainKeyword(["chain {HITS} seek"]), { count: null, formula: "HITS", mode: "seek" });
eq("seek is a separate chain", isSeparateChain({ count: 3, mode: "seek" }), true);
{
  const r = assignStrikeTargets({ count: 6, mode: "seek", pool: ["A", "B", "C"], rng: makeRng(7) });
  eq("seek: draws like random", r.strikeTargets, assignStrikeTargets({ count: 6, mode: "random", pool: ["A", "B", "C"], rng: makeRng(7) }).strikeTargets);
}
{
  const up = new Set(["B", "C"]);
  const out = redirectSeek(["A"], ["A", "B", "C"], (u) => up.has(u), makeRng(2));
  eq("seek: a downed pick moves to a survivor", up.has(out[0]), true);
  eq("seek: a standing pick stays", redirectSeek(["B"], ["A", "B", "C"], (u) => up.has(u)), ["B"]);
  eq("seek: nobody standing keeps the pick (lost)", redirectSeek(["A"], ["A", "B"], () => false), ["A"]);
  // The walker drops A on strike 1; strikes 2 and 3 were drawn onto A too.
  const states = new Map([["A", { hp: 10, maxHp: 10, shield: 0, blockers: 0, priorHits: 0 }], ["B", { hp: 50, maxHp: 50, shield: 0, blockers: 0, priorHits: 0 }]]);
  const w = createStrikeWalker(states);
  const ev = () => ({ hit: true, kind: "hit", amount: 20 });
  const rng = makeRng(5);
  for (const k of [1, 2, 3]) w.step({ index: k, roll: {}, targets: redirectSeek(["A"], ["A", "B"], (u) => w.standing(u), rng) }, ev);
  const plan = w.finish();
  eq("seek walk: A takes strike 1 and drops", plan.strikes[0].outcomes.map((o) => [o.tokenUuid, o.killing]), [["A", true]]);
  eq("seek walk: strikes 2-3 land on B", plan.strikes.slice(1).map((s) => s.outcomes[0].tokenUuid), ["B", "B"]);
  eq("seek walk: no strike lost", plan.perTarget.get("A").lost, 0);
  eq("seek walk: B took 40", states.get("B").hp, 10);
}

// ── random / volley: a strike on a creature Protect took off the card is re-drawn ──
{
  const { redrawOffCard } = await import("./chain-strikes.js");
  // Hina (H) was drawn twice, then Protect swapped her row for Blanche (B): she is off the card.
  const drawn = [["H"], ["Z"], ["H"], ["G"]];
  const pool = ["B", "Z", "G"];
  const out = redrawOffCard(drawn, pool, () => true, makeRng(4));
  eq("random: on-card picks keep their draw", [out[1], out[3]], [["Z"], ["G"]]);
  eq("random: off-card picks are re-drawn onto the card", [out[0][0], out[2][0]].every((u) => pool.includes(u)), true);
  eq("random: nothing off the card, nothing moves", redrawOffCard([["Z"], ["G"]], pool, () => true), [["Z"], ["G"]]);
  // A downed creature still on the card keeps its strike (lost, as random always did).
  eq("random: a downed pick on the card stays", redrawOffCard([["Z"]], pool, (u) => u !== "Z"), [["Z"]]);
  eq("random: re-draw skips the downed", redrawOffCard([["H"]], pool, (u) => u === "G"), [["G"]]);
  eq("random: nobody standing keeps the pick", redrawOffCard([["H"]], pool, () => false), [["H"]]);
}

// ── pick: a strike on a creature Protect took off the card follows the swap ──
{
  const { followRedirects } = await import("./chain-strikes.js");
  // Rending Fangs `chain 2 pick` on Zarg (Z) + Kina (K); Hina (H) Protects Kina.
  const swaps = new Map([["K", "H"]]);
  eq("pick: protected strike goes to the protector", followRedirects([["Z"], ["K"]], swaps), [["Z"], ["H"]]);
  eq("pick: no swap, nothing moves", followRedirects([["Z"], ["K"]], new Map()), [["Z"], ["K"]]);
  eq("pick: every strike on the protected creature follows", followRedirects([["K"], ["K"]], swaps), [["H"], ["H"]]);
}

// ── pick: each Protect moves ONE hit ─────────────────────────────────────────
{
  const { followRedirects, redirectSlotIndex, redirectSwaps } = await import("./chain-strikes.js");
  const slot = (n) => ({ actorUuid: `Actor.${n}`, tokenUuid: n });
  // One accepted Protect, written to the slot the way card-mutations does it.
  const protect = (targets, [by, covered]) => {
    const i = redirectSlotIndex(targets, `Actor.${covered}`);
    if (i === -1) return targets;
    const was = targets[i];
    return targets.map((t, k) => (k !== i ? t : { ...slot(by), redirectedFrom: {
      actorUuid: was.actorUuid, tokenUuid: was.tokenUuid, originTokenUuid: was.redirectedFrom?.originTokenUuid ?? was.tokenUuid } }));
  };
  // Rending Fangs `chain 2 pick` on the card's creatures, then the Protects in accept order.
  const play = (card, protects) => {
    const targets = protects.reduce(protect, card.map(slot));
    const { strikeTargets } = assignStrikeTargets({ count: 2, mode: "pick", picks: card });
    const strikes = followRedirects(strikeTargets, redirectSwaps(targets)).flat();
    return { card: targets.map((t) => t.tokenUuid), takes: Object.fromEntries(card.map((u, i) => [u, strikes[i]])) };
  };
  const bz = ["Blanche", "Zarg"], hb = ["Hina", "Blanche"];   // [protector, protected]
  for (const card of [["Zarg", "Blanche"], ["Blanche", "Zarg"]]) {
    const at = (z, b) => ({ card: card.map((u) => (u === "Zarg" ? z : b)), takes: Object.fromEntries(card.map((u) => [u, u === "Zarg" ? z : b])) });
    const on = `card [${card}]`;
    eq(`${on}: no Protect`, play(card, []), at("Zarg", "Blanche"));
    eq(`${on}: Hina covers Blanche`, play(card, [hb]), at("Zarg", "Hina"));
    eq(`${on}: Blanche covers Zarg, both hit her`, play(card, [bz]), at("Blanche", "Blanche"));
    eq(`${on}: both, Blanche's Protect first`, play(card, [bz, hb]), at("Blanche", "Hina"));
    eq(`${on}: both, Hina's Protect first`, play(card, [hb, bz]), at("Blanche", "Hina"));
  }
  // Blanche has no slot of her own: Hina takes over the slot Blanche took from Zarg.
  eq("a slot swapped twice follows to the last protector", play(["Zarg", "Kina"], [bz, hb]), { card: ["Hina", "Kina"], takes: { Zarg: "Hina", Kina: "Kina" } });
  eq("no slot to move", redirectSlotIndex([slot("Zarg")], "Actor.Hina"), -1);
  eq("no redirect, no swap", [redirectSwaps([slot("Zarg")]).size, redirectSwaps(null).size], [0, 0]);
  // A slot that names only its last holder still maps.
  eq("no origin recorded: the last holder", [...redirectSwaps([{ ...slot("Hina"), redirectedFrom: { tokenUuid: "Kina" } }])], [["Kina", "Hina"]]);
}

// ── who a "take their place" reaction may still cover ───────────────────────
{
  const { coverableTargets, redirectSlotIndex, rowsChooseOwnTarget } = await import("./chain-strikes.js");
  const slot = (n, extra = {}) => ({ actorUuid: `Actor.${n}`, tokenUuid: n, ...extra });
  const cover = (targets, by, whom) => targets.map((t, k) => (k !== redirectSlotIndex(targets, `Actor.${whom}`) ? t
    : slot(by, { redirectedFrom: { actorUuid: t.actorUuid, tokenUuid: t.tokenUuid } })));
  const sees = (targets, by, claimed = []) => coverableTargets(targets, {
    reactorActorUuid: by && `Actor.${by}`, claimed: claimed.map((n) => `Actor.${n}`) }).map((t) => t.tokenUuid);
  const zb = ["Zarg", "Blanche"].map((n) => slot(n)), zbk = [...zb, slot("Keren")];
  eq("Hina sees both", sees(zb, "Hina"), ["Zarg", "Blanche"]);
  eq("Blanche never covers herself", sees(zb, "Blanche"), ["Zarg"]);
  const bz = cover(zb, "Blanche", "Zarg");
  eq("Blanche covered Zarg: Hina sees Blanche once", sees(bz, "Hina"), ["Blanche"]);
  eq("Blanche covered Zarg: nobody left for her", sees(bz, "Blanche"), []);
  eq("Hina covered Blanche: Blanche still sees Zarg", sees(cover(zb, "Hina", "Blanche"), "Blanche"), ["Zarg"]);
  eq("Hina covered Zarg: nobody left for Blanche", sees(cover(zb, "Hina", "Zarg"), "Blanche"), []);
  // Claimed, slot not moved yet: the picker walks card order, so it must give the same answer.
  for (const card of [zb, [...zb].reverse()]) {
    const on = `card [${card.map((t) => t.tokenUuid)}], only claimed`;
    eq(`${on}: Blanche accepted first`, sees(card, "Hina", ["Zarg"]), ["Blanche"]);
    eq(`${on}: Hina accepted first (Blanche)`, sees(card, "Blanche", ["Blanche"]), ["Zarg"]);
    eq(`${on}: Hina accepted first (Zarg)`, sees(card, "Blanche", ["Zarg"]), []);
  }
  eq("three targets, Hina covered Zarg: Blanche sees Keren", sees(cover(zbk, "Hina", "Zarg"), "Blanche"), ["Keren"]);
  eq("three targets, both covered: Hina could still take Blanche's", sees(cover(cover(zbk, "Hina", "Zarg"), "Blanche", "Keren"), "Hina"), ["Blanche"]);
  eq("one target, covered: nobody", sees(cover([slot("Zarg")], "Blanche", "Zarg"), "Hina"), []);
  eq("two slots of one creature: one entry", sees([slot("Zarg"), slot("Zarg"), slot("Blanche")], "Hina"), ["Zarg", "Blanche"]);
  eq("reactor not passed: kept", sees([slot("Hina"), slot("Zarg")], null), ["Hina", "Zarg"]);
  eq("reactor passed: only herself left = nobody", sees([slot("Hina")], "Hina"), []);
  eq("an added creature holds its own slot", sees([slot("Keren", { addedVia: { via: "Grappling" } })], "Hina"), ["Keren"]);
  eq("no list, no actor", [coverableTargets(null), coverableTargets([null, { tokenUuid: "x" }])], [[], []]);

  // Which reactions choose: the shape of the authored rows.
  const pool = { effect_kind: "targeting", effect_label: "incoming", candidate_source: "action_targets" };
  const self = { effect_kind: "targeting", effect_label: "me", candidate_source: "self" };
  const picks = (redirect, ...more) => { const t = { 0: pool, 1: self, 2: redirect, ...more }; return rowsChooseOwnTarget(t, [redirect]); };
  eq("Protect chooses", picks({ effect_kind: "redirect_target", target_ref: "incoming", destination_ref: "me" }), true);
  eq("Illusory Shield chooses", picks({ effect_kind: "shield_redirect", target_ref: "incoming", destination_ref: "me" }), true);
  eq("Mirror Shield (own slot, no target_ref) does not", picks({ effect_kind: "redirect_target", destination_ref: "me" }), false);
  eq("a fixed pool does not", picks({ effect_kind: "redirect_target", target_ref: "me" }), false);
  eq("Magic Mirror (reserved ref, no row) does not", picks({ effect_kind: "redirect_target", target_ref: "action_targets" }), false);
  eq("another effect on that pool does not", picks({ effect_kind: "adjust_defense", target_ref: "incoming" }), false);
  eq("a deleted row does not count", rowsChooseOwnTarget({ 0: { ...pool, $deleted: true } }, [{ effect_kind: "redirect_target", target_ref: "incoming" }]), false);
  eq("no table", rowsChooseOwnTarget(null, null), false);
}

// ── volley: N shots, flat bonuses counted once ───────────────────────────────
{
  const {
    splitVolleyFlat, volleyShotContext, volleyTargetShare, volleyPrimary, volleyShareOps, isDrawnChainMode, CHAIN_MODES,
  } = await import("./chain-strikes.js");
  eq("volley keyword", parseChainKeyword(["chain 5 volley"]), { count: 5, mode: "volley" });
  eq("volley keyword (x form)", parseChainKeyword("pierce, chain x5 volley"), { count: 5, mode: "volley" });
  eq("volley formula keyword", parseChainKeyword(["chain {SL} volley"]), { count: null, formula: "SL", mode: "volley" });
  eq("volley is a mode", CHAIN_MODES.includes("volley"), true);
  eq("volley rolls each shot", isSeparateChain({ count: 5, mode: "volley" }), true);
  eq("drawn modes", ["single", "separate", "random", "pick", "seek", "volley"].map(isDrawnChainMode), [false, false, true, false, true, true]);
  const r = assignStrikeTargets({ count: 5, mode: "volley", pool: ["A", "B", "C"], rng: makeRng(7) });
  const rr = assignStrikeTargets({ count: 5, mode: "random", pool: ["A", "B", "C"], rng: makeRng(7) });
  eq("volley draws exactly like random", r.strikeTargets, rr.strikeTargets);

  // The split: floor per shot, remainder to the earliest shots, exact total.
  const shares = (t, n) => Array.from({ length: n }, (_, k) => splitVolleyFlat(t, n, k));
  eq("10 over 5", shares(10, 5), [2, 2, 2, 2, 2]);
  eq("16 over 5 (remainder first)", shares(16, 5), [4, 3, 3, 3, 3]);
  eq("7 over 5", shares(7, 5), [2, 2, 1, 1, 1]);
  eq("3 over 5 (late shots get 0)", shares(3, 5), [1, 1, 1, 0, 0]);
  eq("negative splits with its sign", shares(-7, 5), [-2, -2, -1, -1, -1]);
  eq("0 splits to 0", shares(0, 3), [0, 0, 0]);
  for (const [t, n] of [[16, 5], [23, 4], [1, 7], [99, 30], [-11, 3]]) {
    eq(`shares add up (${t}/${n})`, shares(t, n).reduce((a, b) => a + b, 0), t);
  }
  eq("shot past the end gets nothing", splitVolleyFlat(10, 5, 5), 0);

  // Shot context: action-wide index + per-creature index.
  const spec = { count: 5, mode: "volley", strikeTargets: [["A"], ["B"], ["A"], ["A"], ["B"]] };
  eq("not a volley: no context", volleyShotContext({ count: 5, mode: "random", strikeTargets: spec.strikeTargets }, 1), null);
  eq("shot 1 context", volleyShotContext(spec, 1), { shots: 5, shot: 0, targets: { A: { shots: 3, shot: 0 }, B: { shots: 2, shot: null } } });
  eq("shot 4 context", volleyShotContext(spec, 4), { shots: 5, shot: 3, targets: { A: { shots: 3, shot: 2 }, B: { shots: 2, shot: null } } });
  eq("shot 5 context", volleyShotContext(spec, 5).targets.B, { shots: 2, shot: 1 });
  eq("undrawn volley: action-wide only", volleyShotContext({ count: 3, mode: "volley" }, 2), { shots: 3, shot: 1, targets: {} });
  // A per-creature bonus (+6 on A) is counted once for A, over A's three shots.
  const aShares = [1, 3, 4].map((k) => volleyTargetShare(volleyShotContext(spec, k), "A", 6));
  eq("+6 on A over A's 3 shots", aShares, [2, 2, 2]);
  const bShares = [2, 5].map((k) => volleyTargetShare(volleyShotContext(spec, k), "B", 7));
  eq("+7 on B over B's 2 shots", bShares, [4, 3]);
  eq("undrawn: falls back to the action-wide split", volleyTargetShare(volleyShotContext({ count: 3, mode: "volley" }, 1), "A", 7), 3);
  eq("no volley: the full bonus", volleyTargetShare(null, "A", 6), 6);

  // Zarg + Tommy Gun: weapon +4 own, Powerful Shot +10 (outgoing), no grant.
  const z = volleyPrimary({ damageBonus: 4, grantDamageBonus: 0, outgoingTotal: 10 }, volleyShotContext({ count: 5, mode: "volley" }, 1));
  eq("Zarg shot 1 split", [z.ownBonus, z.flatTotal, z.flatShare], [4, 10, 2]);
  // A free-action grant's damage is the attacker's, shared too; the weapon's own stays per shot.
  const g = volleyPrimary({ damageBonus: 7, grantDamageBonus: 3, outgoingTotal: 10 }, volleyShotContext({ count: 5, mode: "volley" }, 5));
  eq("grant is shared, weapon own stays", [g.ownBonus, g.flatTotal, g.flatShare], [4, 13, 2]);
  eq("no volley: no split", volleyPrimary({ damageBonus: 4, outgoingTotal: 10 }, null), null);
  // A shot's base the way action-profile builds it: floor((HR + own) x mult) + share.
  const shotBase = (hr, v, mult) => Math.floor((hr + v.ownBonus) * mult) + v.flatShare;
  const fiveShots = [1, 2, 3, 4, 5].map((k) => volleyPrimary({ damageBonus: 4, outgoingTotal: 10 }, volleyShotContext({ count: 5, mode: "volley" }, k)));
  eq("Zarg HR 8 x0.25, five shots", fiveShots.map((v) => shotBase(8, v, 0.25)), [5, 5, 5, 5, 5]);
  eq("the flats total once across the volley", fiveShots.reduce((s, v) => s + v.flatShare, 0), 10);
  // A missed shot loses its share: only landed shots add up.
  const landed = [true, false, true, true, true];
  eq("a miss loses its share", fiveShots.filter((_, i) => landed[i]).reduce((s, v) => s + v.flatShare, 0), 8);

  // Reaction ops: flat add / subtract shared per creature, the rest per shot.
  const ops = [
    { op: "add", amount: 6, source: "Aim" }, { op: "multiply", amount: 1.5, source: "Bite" },
    { op: "subtract", amount: 3, source: "Dull" }, { op: "keyword", keyword: "pierce" },
    { op: "add", amount: 0, finalFormula: "CUR_HP", source: "Vital" },
  ];
  const v1 = volleyShotContext(spec, 1);
  eq("ops on A, shot 1", volleyShareOps(ops, v1, "A").map((o) => [o.op, o.amount ?? null]),
    [["add", 2], ["multiply", 1.5], ["subtract", 1], ["keyword", null], ["add", 0]]);
  eq("the op keeps its full amount for the log", volleyShareOps(ops, v1, "A")[0].volleyTotal, 6);
  eq("no volley: ops untouched", volleyShareOps(ops, null, "A"), ops);

  // Final-stage bonus (Vital Strike: + DEX die when THIS shot would put the target
  // into Crisis): still evaluated per shot, then counted once for the creature.
  const { volleyFinalShare } = await import("./chain-strikes.js");
  const solo = { count: 5, mode: "volley", strikeTargets: [["A"], ["A"], ["A"], ["A"], ["A"]] };
  const vs = (amountPerShot) => [1, 2, 3, 4, 5].map((k) => volleyFinalShare("add", amountPerShot, volleyShotContext(solo, k), "A"));
  eq("Vital Strike d12 over 5 shots", vs(12), [3, 3, 2, 2, 2]);
  eq("Vital Strike d12 totals the die once", vs(12).reduce((a, b) => a + b, 0), 12);
  eq("Fatal Precision d12+5 totals 17 once", vs(17).reduce((a, b) => a + b, 0), 17);
  // Each shot decides its own condition: only shots whose formula gave 12 take a share.
  const earned = [false, false, true, true, true];
  eq("only shots that earned it take their share", [1, 2, 3, 4, 5].reduce((sum, k, i) =>
    sum + (earned[i] ? volleyFinalShare("add", 12, volleyShotContext(solo, k), "A") : 0), 0), 6);
  eq("a missed shot loses its share", vs(12).filter((_, i) => i !== 0).reduce((a, b) => a + b, 0), 9);
  eq("a final multiply stays per shot", volleyFinalShare("multiply", 1.5, volleyShotContext(solo, 2), "A"), 1.5);
  eq("not a volley: the full bonus", volleyFinalShare("add", 12, null, "A"), 12);
}

console.log(`chain-strikes: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
