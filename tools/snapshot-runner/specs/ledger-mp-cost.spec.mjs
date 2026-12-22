// Regression (found + fixed 2026-12-21, fix/bug-batch-1221): MP/IP spent on a cost was debited without
// a resource-ledger line (skill-cost.debitCost wrote the actor directly), so creature_lose_resource
// {resource:"mp"} never fired for it and Storm Gathering (Fafnir's phase latch) never latched. Costs
// now stamp the update and the host GM ledgers them (director-boot cost-spend hook).
export default {
  name: "ledger-mp-cost",
  profile: "battle",
  snapshot: "snap-kit-battle",   // the kit's own copy, so a rebuild never swaps another session's snapshot
  flags: { canvas: "off" },
  params: { enemies: ["Hellhound", "Imp"] },
  check: async (SC, params) => {
    const probe = FUCompanion.api.test?.probe;
    if (!SC.pre("probe installed", !!probe)) return;
    probe.start();
    try {
      await SC.startBattle({ enemies: params.enemies, maxRounds: 3, seed: 11 });
      await SC.endBattle();
    } finally { probe.stop(); }
    const r = probe.report();
    if (!SC.pre("the fight got going (actions were taken)", r.summary.actions > 0, r.summary)) return;
    const gaps = r.warnings.filter((w) => w.code === "ledger-gap" && /\|(mp|ip)\|loss$/.test(w.key));
    // Precondition: someone actually spent MP in the fight (else the test proves nothing).
    const mpLoss = r.resources.filter((x) => x.resource === "mp" && x.direction === "loss");
    if (!SC.pre("someone lost MP during the fight", mpLoss.length > 0, r.resources)) return;
    SC.info("MP lost vs ledgered", mpLoss);
    SC.expect("every MP loss reached the ledger", gaps.map((w) => w.message), "eq", []);
  },
};
