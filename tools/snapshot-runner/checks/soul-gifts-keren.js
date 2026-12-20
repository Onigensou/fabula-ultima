// Soul gifts, Keren "Soulkinesis" + the Nidhogg essence: T7 (Psychic Gifts, Numen), T8, T10, T10b, T14 + reviewer test 8.
// Needs --scenario and snap-soulgifts. --param essence=Diablos is the control run: the same battle must then be Dark.
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC);
const { ID, num, aff, evs } = G, K = ID.keren, D = "Training Dummy";
const ESS = globalThis.__SC_PARAMS?.essence ?? "Nidhogg", AE_NAME = ESS === "Nidhogg" ? "Numen Essence: Nidhogg (Poison)" : `Numen Essence: ${ESS}`, EL = { Nidhogg: "poison", Diablos: "dark", Asura: "light" }[ESS];
const keren = game.actors.get(K.self), gifts = keren.items.get(K.gifts), numen = keren.items.get(K.numen), CLOCK = "Brainwave Clock";
SC.pre("gift items present", !!keren.items.get(K.gift) && !!gifts && !!numen, null); SC.note("essence", ESS);
const withClock = async (n, fn) => {
  await G.dropAes(keren, /^Brainwave Clock$/); const d = G.tpl(gifts, CLOCK); d.flags[G.NS].charges = n;
  await keren.createEmbeddedDocuments("ActiveEffect", [d]);
  try { const r = G.ability(keren, "AE_CHARGES_BRAINWAVE_CLOCK"); SC.pre(`the clock reads ${n} filled sections`, r === n, r); return await fn(); } finally { await G.dropAes(keren, /^Brainwave Clock$/); }
};

await G.sec("A1 T8 one menu, Poison next to the old elements", async () => withClock(2, async () => {
  await G.set("Keren", { mp: 70 });
  const m = await G.menu(keren, gifts, "pg_kin_offer"); SC.note("menu Keren", m);
  SC.pre("Thermokinesis still offers Fire (control)", m.offered.includes("Fire"), m);
  SC.expect("Poison is offered", m.offered.includes("Poison"), "eq", true, { path: "direct" });
  SC.expect("the menu takes exactly one pick", String(G.rowOf(gifts, "pg_kin_offer").menu_pick_count), "eq", "1", { path: "pure" });
  await G.set("Keren", { mp: 9 }); const poor = await G.pick(keren, gifts, "pg_kin_offer", "Poison");
  await G.set("Keren", { mp: 10 }); const just = await G.pick(keren, gifts, "pg_kin_offer", "Poison"); await G.set("Keren", { mp: 70 });
  SC.expect("at two sections it costs 10 MP: refused at 9, offered at 10", [poor.offered, just.offered], "eq", [false, true], { path: "direct", evidence: [poor, just] });
}));

await G.sec("A2 T8 Soulkinesis on a weapon hit: element, +2 +clock, MP, clock fill", async () => {
  SC.pre("the dummy is neutral to poison", aff(D) === "NA", aff(D));
  for (const n of [0, 2]) await withClock(n, async () => {
    await G.set("Keren", { mp: 70 });
    const run = (picks) => G.attack("Keren", [D], picks ? { acceptReactions: ["Psychic Gifts"], picks } : {});
    const plain = await run(null), fire = await run(["Fire"]), soul = await run(["Poison"]), three = [plain, fire, soul], row = (r) => r.passes[0]?.rows[0]; SC.note(`soulkinesis clock ${n}`, { plain, fire, soul });
    SC.pre("all three hit on the same roll, same affinity grade", three.every((r) => r.ok && row(r)?.hit) && new Set(three.map((r) => row(r).affinity)).size === 1, three.map((r) => [r.reason, row(r)]));
    SC.expect(`+${2 + n} damage over the plain hit`, row(soul).damage - row(plain).damage, "eq", 2 + n, { path: "direct" });
    SC.expect("same damage as Thermokinesis' Fire", row(soul).damage, "eq", row(fire).damage, { path: "direct" });
    const el = (r) => /poison|fire|dark|physical/i.exec(JSON.stringify([row(r).element, r.passes[0].element]))?.[0]?.toLowerCase();
    SC.expect("the hit is Poison, and Fire is Fire (control)", [el(soul), el(fire)], "eq", ["poison", "fire"], { path: "direct", evidence: [soul, fire].map((r) => [row(r).element, r.passes[0].element]) });
    const pay = Math.max(5, n * 5);
    SC.expect(`MP 70 -> ${70 - pay}, one write`, G.wrote(soul.writes, "Keren", "current_mp"), "eq", [70 - pay], { path: "direct", evidence: soul.writes });
    const charges = (p) => num(p?.[`flags.${G.NS}.charges`] ?? foundry.utils.getProperty(foundry.utils.expandObject(p ?? {}), `flags.${G.NS}.charges`));
    const filled = [...soul.aeUpdates.filter((u) => u.name === CLOCK).map((u) => charges(u.patch)), ...soul.aes.filter((a) => a.name === CLOCK).map((a) => num(a.charges))].filter((x) => x !== null);
    SC.expect(`clock ${n} -> ${n + 1}`, filled, "eq", [n + 1], { path: "direct", evidence: { u: soul.aeUpdates, c: soul.aes } });
    const scan = soul.passes[0].scan ?? [];
    SC.expect("ONE offer for this damage event", scan.filter((c) => /Psychic Gifts|kinesis/i.test(c.carrierName ?? "") && c.available).map((c) => c.carrierName), "eq", ["Psychic Gifts"], { path: "direct", evidence: scan });
  });
});

await G.sec("A3 T7/T10 other players see no change", async () => {
  for (const n of ["Fjord", "Esper"]) {
    const a = game.actors.getName(n); await G.set(n, { mp: Math.max(10, num(a.system.props.current_mp) ?? 0) }).catch(() => {});
    const m = await G.menu(a, a.items.find((i) => i.name === "Psychic Gifts"), "pg_kin_offer"); SC.note(`menu ${n}`, m);
    SC.pre(`${n}: some element is offered`, m.offered.length > 0, m);
    SC.expect(`${n}: no Poison authored or offered`, [...m.authored, ...m.offered].filter((l) => /poison|soul|nidhogg/i.test(l)), "eq", [], { path: "direct", evidence: m });
  }
  const mine = await G.menu(keren, numen, "numen_essence"), il = game.actors.getName("Illusionist"), theirs = await G.menu(il, il.items.find((i) => i.name === numen.name), "numen_essence"); SC.note("essences", { mine, theirs });
  SC.expect("Keren: four essences", mine.offered, "eq", ["Ravana (Physical)", "Asura (Light)", "Diablos (Dark)", "Nidhogg (Poison)"], { path: "direct" });
  SC.expect("Illusionist template: three, no Nidhogg", [theirs.offered.length, theirs.authored.some((l) => /nidhogg/i.test(l))], "eq", [3, false], { path: "direct", evidence: theirs });
});

await G.sec("A4 the gate: without Soulkinesis both options vanish", async () => {
  const gift = keren.items.get(K.gift), copy = gift.toObject(); await gift.delete();
  try {
    const a = await G.menu(keren, gifts, "pg_kin_offer"), b = await G.menu(keren, numen, "numen_essence");
    SC.pre("the two menus still work", a.offered.length > 0 && b.offered.length > 0, { a, b });
    SC.expect("no Poison, no Nidhogg offered", [...a.offered, ...b.offered].filter((l) => /poison/i.test(l)), "eq", [], { path: "direct" });
  } finally { await keren.createEmbeddedDocuments("Item", [copy], { keepId: true, keepEmbeddedIds: true }); }
});

G.step({ label: "numen", caster: "Keren", item: numen.name, targets: "self", hints: [ESS], setup: async () => { await G.set("Keren", { mp: 70 }); for (const n of ["Hina", "Keren", "Blanche", "Zarg"]) await SC.setHp(n, num(G.prop(n, "max_hp"))); } });
G.step({ label: "later", caster: "Keren", item: "Hypercognition", targets: "self", setup: async () => {} });   // only ends the observation; its own result is not asserted
await G.battle({ idle: ["Hina", "Blanche", "Zarg"], maxRounds: 3, timeout: 240000 });

await G.sec(`B1 T10b the ${ESS} essence is found by name and lands on the Numen`, async () => {
  const w = G.win("numen", numen.name), mine = w.ev.filter((e) => e.k === "ae+" && /^Numen Essence/.test(e.name));
  SC.pre("a new creature joined the battle", Object.keys(w.after).some((n) => !(n in w.before)), Object.keys(w.after));
  SC.expect("exactly this essence was applied (numen_pre's pick replayed in numen_do)", mine.map((e) => e.name), "eq", [AE_NAME], { path: "real", evidence: w.ev.filter((e) => e.k === "ae+") });
  SC.expect("it retypes all damage", String(mine[0]?.changes?.find((c) => /override_all_damage_type/.test(c.key))?.value).toLowerCase(), "eq", EL, { path: "real", evidence: mine[0]?.changes });
  SC.info("MP", evs(w, "mp", "Keren"));
});
await G.sec(`B2 T10 the Numen's own attack deals ${EL}`, async () => {
  const w = G.win("numen", numen.name), fresh = Object.keys(w.after).filter((n) => !(n in w.before));
  const acts = G.after("numen").filter((e) => e.k === "act" && fresh.includes(e.who)); SC.note("numen acts", acts);
  SC.pre("the Numen attacked", acts.length > 0, fresh);
  SC.expect("every attack of it carries the essence's element", [...new Set(acts.map((e) => String(e.el).toLowerCase()))], "eq", [EL], { path: "real", evidence: acts });
});
return await G.finish();
