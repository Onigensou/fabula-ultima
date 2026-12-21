// Smoke: a short real fight with the playtest probe on must raise NO probe warning, except the
// shapes an `open` spec already tracks (each listed in params.knownOpen with the spec that owns it).
// A new warning here = a new silent no-op somewhere in the everyday battle path.
export default {
  name: "probe-battle-smoke",
  profile: "battle",
  snapshot: "snap-kit-battle",   // the kit's own copy, so a rebuild never swaps another session's snapshot
  flags: { canvas: "off" },
  params: {
    enemies: ["Hellhound", "Imp"],
    // key regex -> owning open spec. Remove an entry when that spec stops being open.
    knownOpen: { "\\|(mp|ip)\\|loss$": "ledger-mp-cost" },
  },
  control: { code: "dc928bb3", differs: ["probe installed"] },   // main before the playtest kit: no probe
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
    SC.info("probe summary", r.summary);
    SC.expect("probe saw triggers", Object.keys(r.triggers).length, ">", 0);
    SC.expect("probe saw action-pattern rows", r.patterns.length, ">", 0);
    const known = Object.entries(params.knownOpen).map(([rx, spec]) => [new RegExp(rx), spec]);
    const unexplained = r.warnings.filter((w) => !known.some(([rx]) => rx.test(w.key)));
    for (const w of r.warnings) SC.info(`warning ${w.code}`, w.message);
    SC.expect("no unexplained probe warnings", unexplained.map((w) => `${w.code}: ${w.message}`), "eq", []);
  },
};
