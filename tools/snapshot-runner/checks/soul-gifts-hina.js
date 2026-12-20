// Soul gifts, Hina "Lord of Soul": T1, T11, T14 + reviewer tests 3 and 4. Needs --scenario and snap-soulgifts.
// Command + case table: tools/handoffs/soul-gifts-s8-prep.md
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC);
const { ID, num, aff, evs } = G;
const MOBS = ["Training Dummy", "Dire Orc", "Imp"];
const H = ID.hina, DIS = "Lord of Soul: Dismiss", SPEND = "Lord of Soul: Spend 6 ZP", PULSE = "Lord of Soul: Pulse", BURST = "SG Poison Burst";
const hina = game.actors.get(H.self);
for (const [k, id] of Object.entries(H)) if (k !== "self") SC.pre(`gift item present: ${k}`, !!hina.items.get(id), id);
// Her robe's orbment ("Vitality Up", heal_receiving_flat_all +5) turns the gift's 80 into 85 on her: off here, so the gift's own number shows.
const vit = [...hina.items].flatMap((i) => [...i.effects]).filter((e) => !e.disabled && e.transfer && e.changes.some((c) => c.key === "heal_receiving_flat_all")); for (const e of vit) await e.update({ disabled: true });
// Keren's Fairy cleanses (Purifying Glow) and took Envenomed off Keren; her Fey Light heals allies and would count as a heal.
for (const n of ["Purifying Glow", "Fey Light"]) await game.actors.getName("Fairy")?.items.getName(n)?.delete();
const ceil3 = (n, w) => Math.ceil(0.03 * w.before[n].max);

// ── A. harness (nothing committed) ─────────────────────────────────────────────
await G.sec("A0 neutral targets", async () => { for (const n of MOBS) SC.pre(`${n} is NEUTRAL to poison on its sheet`, aff(n) === "NA", aff(n)); });

await G.sec("A1 both Arcana are on the Bind and Summon menu", async () => {
  SC.pre("Hina is not merged", G.ability(hina, "ARCANUM_MERGED") === 0, G.ability(hina, "ARCANUM_MERGED"));
  await G.set("Hina", { mp: 100 });
  const bind = G.item(H.self, H.bind), got = {};
  for (const l of ["Lord of Soul", "Avatar of Vengeance", "No Such Arcanum"]) got[l] = await G.pick(hina, bind, "arcanum_control", l);
  SC.note("bindMenu", got);
  SC.expect("Avatar of Vengeance is offered (control: the old one still is)", got["Avatar of Vengeance"].picks, "eq", ["Avatar of Vengeance"], { path: "direct" });
  SC.expect("Lord of Soul is offered", got["Lord of Soul"].picks, "eq", ["Lord of Soul"], { path: "direct" });
  SC.expect("an unknown label is NOT echoed back (the probe can say no)", got["No Such Arcanum"].offered, "eq", false, { path: "direct" });
});

await G.sec("A2 T11 Pulse: Envenomed on three, no cost", async () => {
  for (const n of MOBS) SC.pre(`${n} is not Envenomed yet`, !G.actor(n).effects.some((e) => e.name === "Envenomed"), null);
  const r = await SC.simulate(PULSE, "Hina", MOBS, {}); SC.note("pulse", r);
  for (const n of MOBS) SC.expect(`${n}: exactly one Envenomed`, (r.aeCreatedOn[n] ?? []).filter((x) => x === "Envenomed").length, "eq", 1, { path: "direct" });
  SC.expect("no MP written on Hina", G.wrote(r.actorWrites, "Hina", "current_mp"), "eq", [], { path: "direct" });
  SC.expect("target text says up to three creatures (the cap itself is the TARGET picker: not run here)", String(G.item(H.self, H.pulse).system.props.skill_target), "match", /up to three creatures/i, { path: "pure" });
});

let billed = null;
await G.sec("A3 T11 Spend 6 ZP: offered at 6, refused at 5", async () => {
  const mergeAe = G.tpl(G.item(H.self, H.merge), "Lord of Soul");
  const [ae] = await hina.createEmbeddedDocuments("ActiveEffect", [mergeAe]);
  try {
    SC.pre("merge effect makes ARCANUM_MERGED 1", G.ability(hina, "ARCANUM_MERGED") === 1, G.ability(hina, "ARCANUM_MERGED"));
    const run = async (zp, accept) => {
      await G.set("Hina", { zp, hp: 40 }); await G.set("Blanche", { hp: 50 }); await G.set("Zarg", { hp: 30 }); await G.set("Keren", { hp: 10 });
      const r = await SC.simulate(DIS, "Hina", MOBS, { raw: true, harness: accept ? { acceptReactions: [SPEND] } : {} });
      const scan = (r.raw?.actionResult?.reactionScanLog ?? []).filter((c) => c.carrierName === SPEND);
      const out = { zp, read: num(G.prop("Hina", "zero_power_value")), scan, rows: r.rows, zpWrites: G.wrote(r.actorWrites, "Hina", "zero_power_value"), hp: Object.fromEntries(["Hina", "Blanche", "Zarg", "Keren"].map((n) => [n, G.wrote(r.actorWrites, n, "current_hp")])) };
      SC.note(`dismiss zp${zp}${accept ? "+spend" : ""}`, out); return out;
    };
    const plain = await run(6, false), paid = await run(6, true), poor = await run(5, true);
    SC.pre("ZP read back 6 / 5", paid.read === 6 && poor.read === 5, [paid.read, poor.read]);
    SC.expect("Dismiss: 50 to each neutral enemy", plain.rows.map((x) => [x.target, G.grade(x.affinity), x.damage]), "eq", MOBS.map((n) => [n, "NA", 50]), { path: "direct" });
    SC.expect("without the option: no ally HP write, no ZP write", [plain.zpWrites, ...Object.values(plain.hp)], "eq", [[], [], [], [], []], { path: "direct" });
    SC.expect("at 6 ZP the offer is available", paid.scan.map((c) => c.available), "eq", [true], { path: "direct" });
    SC.expect("each ally +80 once, capped at its max", paid.hp, "eq", { Hina: [120], Blanche: [130], Zarg: [110], Keren: [num(G.prop("Keren", "max_hp"))] }, { path: "direct" });
    SC.expect("at 5 ZP the offer is seen but unavailable, with a reason", poor.scan.map((c) => [c.available, !!c.unavailableReason]), "eq", [[false, true]], { path: "direct", evidence: poor.scan });
    SC.expect("at 5 ZP nobody is healed", Object.values(poor.hp).flat(), "eq", [], { path: "direct" });
    const pr = await G.T.probeCardReactions({ skillUuid: G.item(H.self, H.dismiss).uuid, casterTokenUuid: G.uuid("Hina"), targetTokenUuids: MOBS.map(G.uuid) }), c = (pr.candidates ?? []).filter((x) => x.carrierName === SPEND);
    SC.note("spend probe", { reason: pr.reason, c, scan: pr.scanLog });
    SC.expect("the option's composed price is 6 Zero Power, once for three targets", c.map((x) => x.probe?.costOverride?.zero_power), "eq", [6], { path: "direct", evidence: c.map((x) => x.probe?.costOverride) });
    await G.set("Hina", { zp: 6 }); billed = { paid, cost: (await SC.simulate(DIS, "Hina", MOBS, { raw: true, harness: { acceptReactions: [SPEND] } })).raw?.actionResult?.costOverride ?? null };
  } finally { await ae.delete(); await G.set("Hina", { zp: 6 }); }
});
await G.sec("A3b T11 the 6 ZP payment in the harness", async () => {
  // applyAcceptedReactions (_test-harness-director.js) keeps only perTargetResults and drops costOverride; live CONFIRM keeps it. B4 proves the payment.
  SC.pre("the harness carries an accepted reaction's adjust_cost into RESOLVE", !!billed?.cost, billed?.cost ?? null);
  SC.expect("6 ZP paid once, to 0", billed?.paid?.zpWrites ?? null, "eq", [0], { path: "direct" });
});

// ── B. one real battle ─────────────────────────────────────────────────────────
await G.fixture("Hina", "Glacies", BURST, "poison");
const full = async (hp) => { for (const n of MOBS) { await SC.setHp(n, num(G.prop(n, "max_hp"))); await G.dropAes(G.actor(n), /^(Element Gorge|Guard$)/); } for (const [n, v] of Object.entries(hp)) await SC.setHp(n, v); for (const n of ["King Gorger", "Fairy", "Carlbero (Reanimated)"]) if (G.board()[n]) await SC.setHp(n, num(G.prop(n, "max_hp"))); await G.set("Hina", { mp: 130 }); };
const LOW = { Hina: 150, Keren: 50, Zarg: 100, Blanche: 40 };            // Blanche lowest %, not Hina
G.step({ label: "merge", caster: "Hina", item: "Bind and Summon (variant)", targets: "self", hints: ["Lord of Soul"], setup: () => full(LOW) });
// Zarg lowest here: 3% of his max (125) rounds up to 4, Hina's and Blanche's to 6, so the number tells whose max was used.
G.step({ label: "burst3", caster: "Hina", item: BURST, targets: MOBS, force: { hit: true }, setup: () => full({ Hina: 150, Keren: 50, Zarg: 25, Blanche: 100 }) });
G.step({ label: "pulse", caster: "Hina", item: PULSE, targets: MOBS, setup: async () => { await full(LOW); await SC.applyStatus("King Gorger", "Envenomed"); } });
// A whole round between Pulse and Dismiss, so every creature acts (and ticks) at least once whatever the turn order is.
G.step({ label: "filler", caster: "Hina", item: PULSE, targets: MOBS, setup: () => full(LOW) });
G.step({ label: "dismiss", caster: "Hina", item: DIS, targets: "enemies", react: [SPEND], setup: async () => { await full({ Hina: 40, Blanche: 50, Zarg: 30, Keren: 10 }); await SC.setHp("King Gorger", 10); await G.set("Hina", { zp: 6 }); } });
await G.battle({ idle: ["Keren", "Blanche", "Zarg"], maxRounds: 7 });

await G.sec("B1 summon through Bind and Summon", async () => {
  const w = G.win("merge", "Bind and Summon (variant)");
  SC.expect("the merge effect is on Hina", w.after.Hina.aes.includes("Lord of Soul"), "eq", true, { path: "real", evidence: w.after.Hina.aes });
  SC.expect("it cost 30 MP", w.before.Hina.mp - w.after.Hina.mp, "eq", 30, { path: "real", evidence: evs(w, "mp", "Hina") });
});

await G.sec("B2 T1 Merge: 3-target Poison hit = 3 heals on the lowest-% ally", async () => {
  const w = G.win("burst3", BURST); const ar = w.ars.find((a) => a.skill === BURST);
  SC.pre("Hina was merged", w.before.Hina.aes.includes("Lord of Soul"), w.before.Hina.aes);
  const pct = Object.entries(w.before).filter(([n, b]) => b.max && !MOBS.includes(n)).map(([n, b]) => [n, +(b.hp / b.max).toFixed(3)]).sort((x, y) => x[1] - y[1]);
  SC.pre("Zarg is the lowest-% ally and Hina is not", pct[0]?.[0] === "Zarg" && pct[0][1] < pct[1][1], pct);
  SC.pre("all three were hit by neutral Poison damage", ar?.element?.toLowerCase?.() === "poison" && ar.rows.length === 3 && ar.rows.every((r) => r.hit && r.damage > 0 && r.affinity === "NA"), ar);
  SC.pre("3% of Zarg's max differs from 3% of Hina's", ceil3("Zarg", w) !== ceil3("Hina", w), [ceil3("Zarg", w), ceil3("Hina", w)]);
  const up = evs(w, "hp", null, (e) => e.d > 0);
  SC.expect("exactly three heals, all on Zarg, each ceil(3% of HIS OWN max)", up.map((e) => [e.who, e.d]), "eq", Array(3).fill(["Zarg", ceil3("Zarg", w)]), { path: "real", evidence: w.ev.filter((e) => e.k === "hp") });
});

await G.sec("B3 T1 Envenomed ticks: an enemy's heals, an ally's does not", async () => {
  const w = G.win("pulse", PULSE), d = G.win("dismiss", DIS);
  SC.pre("Pulse landed Envenomed on all three", MOBS.every((n) => w.after[n].aes.includes("Envenomed")), MOBS.map((n) => w.after[n].aes));
  SC.expect("Pulse cost no MP", w.after.Hina.mp, "eq", w.before.Hina.mp, { path: "real" });
  SC.expect("Pulse itself heals nobody", evs(w, "hp", null, (e) => e.d > 0), "eq", [], { path: "real" });
  const gap = G.all.slice(w.to, d.arriveAt).filter((e) => e.turn !== "Hina");                                  // between Pulse and Hina's next turn; the other PCs only Guard
  // Envenomed ticks when its bearer acts (creature_performs_action, 15 Poison), so a tick is HP lost on one's OWN turn; a guest's attack is not a tick.
  // The ally is King Gorger: he really acts (in Blanche's turn). The idle PCs Guard, and a Guard did not make Envenomed tick (run 2, Keren).
  const foe = gap.filter((e) => e.k === "hp" && MOBS.includes(e.who) && e.turn === e.who && e.d < 0), keren = gap.filter((e) => e.k === "hp" && e.who === "King Gorger" && ["Blanche", "King Gorger"].includes(e.turn) && e.d < 0);
  const heals = gap.filter((e) => e.k === "hp" && !MOBS.includes(e.who) && e.d > 0);
  SC.pre("an enemy ticked (it lost HP while no PC attacked)", foe.length >= 1 && !gap.some((e) => e.k === "act" && ["Hina", "Keren", "Blanche", "Zarg"].includes(e.who) && !/guard/i.test(e.name)), { foe, acts: gap.filter((e) => e.k === "act") });
  SC.expect("one 3% heal per enemy tick", heals.filter((e) => e.d === Math.ceil(0.03 * w.before[e.who].max)).length, "eq", foe.length, { path: "real", evidence: { foe, heals } });
  SC.pre("an ALLY ticked too (King Gorger, Envenomed, HP lost as he acted)", keren.length >= 1 && w.before["King Gorger"].aes.includes("Envenomed"), gap.filter((e) => e.who === "King Gorger"));
  SC.expect("the ally tick brought no extra heal (heals still = enemy ticks)", heals.length, "eq", foe.length, { path: "real", evidence: { keren, heals } });
});

await G.sec("B4 T11 Dismiss + 6 ZP in battle, 3 enemies", async () => {
  const w = G.win("dismiss", DIS); const ar = w.ars.find((a) => a.skill === DIS);
  SC.pre("Hina still merged, 6 ZP, three neutral enemies", w.before.Hina.aes.includes("Lord of Soul") && w.before.Hina.zp === 6 && MOBS.every((n) => w.before[n].a9 === "NA"), w.before);
  SC.pre("the option was taken", (ar?.reactions ?? []).includes(SPEND), ar);
  SC.expect("each enemy -50", MOBS.map((n) => w.before[n].hp - w.after[n].hp), "eq", [50, 50, 50], { path: "real", evidence: ar.rows });
  SC.expect("ZP goes 6 -> 0 in ONE write", evs(w, "zp", "Hina").map((e) => [e.from, e.to]), "eq", [[6, 0]], { path: "real" });
  const up = evs(w, "hp", null, (e) => e.d > 0);
  for (const n of ["Hina", "Blanche", "Zarg", "Keren", "King Gorger"]) SC.expect(`${n}: one heal of 80 (capped at max)`, up.filter((e) => e.who === n).map((e) => e.d), "eq", [Math.min(80, w.before[n].max - w.before[n].hp)], { path: "real" });
  SC.expect("no Merge heal from Dismiss (the same log DID show them in B2)", up.filter((e) => e.d === Math.ceil(0.03 * w.before[e.who].max)), "eq", [], { path: "real", evidence: up });
  SC.expect("the merge ended", w.after.Hina.aes.includes("Lord of Soul"), "eq", false, { path: "real" });
});

await G.sec("B5 Dismiss is offered at the start and the end of her turn", async () => {
  const j = (FUCompanion.api.experimental.sim.journal?.() ?? []).map((e) => JSON.stringify(e)).filter((s) => /Hina(?: \[SIM\])?: Dismiss \[turn_(start|end)\]/.test(s));   // the merge effect's own offer is named "Dismiss"
  const m = G.win("merge", "Bind and Summon (variant)");
  SC.pre("she is merged with Lord of Soul, not with the Avatar (whose offer has the same name)", m.after.Hina.aes.includes("Lord of Soul") && !m.after.Hina.aes.includes("Avatar of Vengeance"), m.after.Hina.aes);
  SC.expect("control: no Dismiss offer before the merge", j.map((s) => JSON.parse(s)).filter((e) => e.round < m.round || (e.round === m.round && /turn_start/.test(e.what))).length, "eq", 0, { path: "real" });
  SC.pre("the sim journal records candidates", (FUCompanion.api.experimental.sim.journal?.() ?? []).length > 0, null);
  for (const t of ["turn_start", "turn_end"]) SC.expect(`offer scanned and available at ${t}`, j.some((s) => s.includes(`[${t}]`) && s.includes('"available":true')), "eq", true, { path: "real", evidence: j.slice(0, 6) });
});
return await G.finish();
