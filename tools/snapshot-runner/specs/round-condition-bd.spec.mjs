// Regression (found + fixed 2026-12-21, fix/round-condition-bd): the action-pattern "round" condition
// read the core combat round, which a Battle Director fight leaves at 0, so Fafnir's Ruinous Breath and
// 8 other monster rows never fired. It now reads the director's dCombat round.
export default {
  name: "round-condition-bd",
  profile: "fafnirfight",
  snapshot: "snap-kit-fafnir",
  flags: { canvas: "off" },
  params: { enemies: ["⭐️ Fafnir"], scene: "FafnirCastle_Battlemap002", conflictEvent: "draconic-presence" },
  check: async (SC, params) => {
    const probe = FUCompanion.api.test?.probe;
    if (!SC.pre("probe installed", !!probe)) return;
    probe.start();
    try {
      await SC.startBattle({ enemies: params.enemies, scene: params.scene, conflictEvent: params.conflictEvent, maxRounds: 3, seed: 11 });
      await SC.endBattle();
    } finally { probe.stop(); }
    const r = probe.report();
    const roundRows = r.patterns.filter((p) => p.condition === "round");
    if (!SC.pre("a round-condition row was evaluated in a BD fight", roundRows.some((p) => p.evaluated > 0), roundRows.map((p) => p.id))) return;
    SC.expect("no round condition read round 0", r.warnings.filter((w) => w.code === "round-reads-core-combat").map((w) => w.message), "eq", []);
    SC.expect("some round-condition row passed", roundRows.some((p) => p.passed > 0), "eq", true);
  },
};
