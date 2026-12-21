// OPEN BUG (found 2026-12-21 by the Fafnir engine check, not fixed): MP spent on a skill's cost is
// debited without a resource-ledger line (skill-cost.js debitCost writes the actor directly; IP costs too), so creature_lose_resource {resource:"mp"} never fires for it.
// Storm Gathering (Fafnir's phase latch) listens on exactly that and never latches. Any MP-cost row
// on that trigger is dead for the same reason. When fixed: remove `open` + the knownOpen entry in
// probe-battle-smoke.
export default {
  name: "ledger-mp-cost",
  profile: "battle",
  snapshot: "snap-kit-battle",   // the kit's own copy, so a rebuild never swaps another session's snapshot
  flags: { canvas: "off" },
  open: "costs paid through skill-cost.debitCost (MP, IP) queue no creature_lose_resource: Storm Gathering never latches",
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
