// ============================================================================
// `round` action-pattern condition ("Round No.") reads the Battle Director's
// round, not core combat's.
//
//     node scripts/action-reader/pattern-round.test.mjs
//
// Core combat stays at round 0 in a Battle Director fight, so before 2026-12-21
// every Round No. row (Fafnir's Ruinous Breath, Rauben's call for help, 7 more)
// never passed. The round now comes from the battle provider's currentRound();
// with no director running, core combat's round is still used.
// Rows are "a + b*X": round a, then every b rounds (b = 0: round a only).
// ============================================================================

globalThis.game ??= { combats: null, combat: null };
globalThis.foundry ??= { utils: {
  mergeObject: (a, b) => Object.assign({}, a ?? {}, b ?? {}),
  deepClone: (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x))),
  duplicate: (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x))),
  getProperty: (o, p) => String(p).split(".").reduce((v, k) => v?.[k], o),
} };
const { getConditionRound, evaluateABXProgression, evaluateActionReaderConditions } =
  await import("./actionReader-evaluateConditions.js");

let failed = 0;
function check(label, got, expected) {
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label} -> ${JSON.stringify(got)}${ok ? "" : ` (expected ${JSON.stringify(expected)})`}`);
}

const api = ((globalThis.FUCompanion ??= {}).api ??= {});
const withDirectorRound = (r) => { api.battleContext = { currentRound: () => r }; };
const noDirector = () => { api.battleContext = { currentRound: () => null }; };
const noProvider = () => { delete api.battleContext; };

// ── which round ─────────────────────────────────────────────────────────────
const coreZero = { combat: { round: 0 } };
withDirectorRound(3);
check("director round 3 beats core round 0", getConditionRound(coreZero), 3);
withDirectorRound(0);
check("director Battle Start (0) is 0", getConditionRound({ combat: { round: 5 } }), 0);
noDirector();
check("no director: core round used", getConditionRound({ combat: { round: 4 } }), 4);
noProvider();
check("no provider: core round used", getConditionRound({ combat: { round: 2 } }), 2);
api.battleContext = { currentRound: () => { throw new Error("boom"); } };
check("provider throws: core round used", getConditionRound({ combat: { round: 2 } }), 2);
noProvider();

// ── the authored progressions ───────────────────────────────────────────────
const fires = (a, b, upTo = 10) => {
  const out = [];
  for (let r = 1; r <= upTo; r++) if (evaluateABXProgression(r, a, b).passed) out.push(r);
  return out;
};
check("Ruinous Breath 1/2",        fires(1, 2), [1, 3, 5, 7, 9]);
check("Lance of Ruin 2/3",         fires(2, 3), [2, 5, 8]);
check("Howl 1/4",                  fires(1, 4), [1, 5, 9]);
check("Everybody Freeze! 1/3",     fires(1, 3), [1, 4, 7, 10]);
check("Flamethrower 2/1",          fires(2, 1), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
check("Rauben call 3/0",           fires(3, 0), [3]);
check("Death Gaze 2/99",           fires(2, 99), [2]);
check("round 0 never passes 1/2",  evaluateABXProgression(0, 1, 2).passed, false);

// ── through the real evaluator ──────────────────────────────────────────────
async function evalRound(directorRound, v1, v2) {
  if (directorRound === null) noProvider(); else withDirectorRound(directorRound);
  const ctx = {
    actorData: { actor: null, combat: { round: 0 } },
    combat: { round: 0 },
    patternRows: [{ conditionKey: "round", conditionLabel: "Round No.", value1: v1, value2: v2, name: "Ruinous Breath" }],
  };
  await evaluateActionReaderConditions(ctx, { includeFailedRows: true });
  return {
    passed: ctx.evaluatedRows?.[0]?.passedCondition ?? null,
    round: ctx.conditionMeta?.currentRound ?? null,
  };
}
check("evaluator: director R1, row 1/2", await evalRound(1, 1, 2), { passed: true, round: 1 });
check("evaluator: director R2, row 1/2", await evalRound(2, 1, 2), { passed: false, round: 2 });
check("evaluator: director R3, row 1/2", await evalRound(3, 1, 2), { passed: true, round: 3 });
check("evaluator: no director, core 0",  await evalRound(null, 1, 2), { passed: false, round: 0 });
noProvider();

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
