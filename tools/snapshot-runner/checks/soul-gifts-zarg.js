// Soul gifts, Zarg "Soul Infusion" + "Nidhogg Dance": T6, T6b, T6c, T7 (Gadgets), T9, T14 + reviewer tests 1 and 2.
// Needs --scenario and snap-soulgifts.
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC);
const { ID, num, aff, evs } = G, Z = ID.zarg, D = "Training Dummy", O = "Dire Orc", IMP = "Imp", HH = "Hellhound";
const zarg = game.actors.get(Z.self), gad = zarg.items.get(Z.gadgets), dance = zarg.items.get(Z.dance), bat = zarg.items.find((i) => i.name === "Bat Dance");
const SOUL = "Soul (3 IP)", VU = "Soul Infusion (Poison Vulnerable)";
SC.pre("gift items present", !!zarg.items.get(Z.gift) && !!gad && !!dance && !!bat, null);
const ipr = () => num(zarg.system.props.ip_reduction_value) ?? 0, dp = G.deepPockets();
const noDiscount = async (fn) => { await dp.update({ disabled: true }); try { SC.pre("Deep Pockets is off (discount reads 0)", ipr() === 0, ipr()); return await fn(); } finally { await dp.update({ disabled: false }); } };
const ask = async (ip, label) => { await G.set("Zarg", { ip }); const r = await G.pick(zarg, gad, "inf_offer", label, { targetTokenUuids: [G.uuid(D)], hitTargetTokenUuids: [G.uuid(D)] }); return { ip: num(zarg.system.props.current_ip), cancelled: r.cancelled, offered: r.offered, picks: r.picks }; };
const swing = (targets, picks, extra = {}) => G.attack("Zarg", targets, picks ? { acceptReactions: ["Gadgets"], picks, ...extra } : extra);

// ── A. harness ─────────────────────────────────────────────────────────────────
await G.sec("A1 T6c cannot afford Soul: the menu itself refuses (real Zarg, real Gadgets)", async () => {
  SC.pre("Deep Pockets discounts 1 IP", ipr() === 1, ipr());
  const poor = await ask(1, SOUL), cryo = await ask(1, "Cryo"), two = await ask(2, SOUL); SC.note("with Deep Pockets", { poor, cryo, two });
  SC.pre("control: at 1 IP Cryo (2 - 1) IS allowed, so the menu opens", cryo.offered && cryo.ip === 1, cryo);
  SC.expect("1 IP with Deep Pockets: Soul is refused, nothing picked", [poor.cancelled, poor.picks], "eq", [true, []], { path: "direct", evidence: poor });
  SC.expect("2 IP with Deep Pockets: Soul is allowed", [two.cancelled, two.picks], "eq", [false, [SOUL]], { path: "direct", evidence: two });
  await noDiscount(async () => {
    const a = await ask(2, SOUL), b = await ask(2, "Cryo"), c = await ask(3, SOUL); SC.note("without Deep Pockets", { a, b, c });
    SC.pre("control: at 2 IP Cryo is allowed", b.offered, b);
    SC.expect("2 IP without it: Soul refused; 3 IP: allowed", [a.cancelled, a.picks, c.cancelled, c.picks], "eq", [true, [], false, [SOUL]], { path: "direct", evidence: { a, c } });
  });
});

await G.sec("A2 T6/T6c the paid case: +5, Poison, price", async () => {
  SC.pre("dummy neutral, discount 1", aff(D) === "NA" && ipr() === 1, [aff(D), ipr()]);
  await G.set("Zarg", { ip: 2 }); const plain = await swing([D], null), soul = await swing([D], [SOUL]); SC.note("paid at 2 IP", { plain, soul });
  const p = plain.passes[0]?.rows[0], s = soul.passes[0]?.rows[0];
  SC.pre("both hit, same grade", plain.ok && soul.ok && p?.hit && s?.hit && p.affinity === s.affinity, [p, s]);
  SC.expect("the hit becomes Poison (the plain one is not)", [s.element, p.element !== "poison"], "eq", ["poison", true], { path: "direct", evidence: [p, s] });
  SC.expect("+5 damage", s.damage - p.damage, "eq", 5, { path: "direct" });
  SC.expect("the hit is graded NEUTRAL (no benefit for itself)", s.affinity, "eq", "NA", { path: "direct" });
  SC.expect("2 IP paid once: 2 -> 0", G.wrote(soul.writes, "Zarg", "current_ip"), "eq", [0], { path: "direct", evidence: soul.writes });
  SC.expect("the target gets the Vulnerability once", soul.aes.filter((a) => a.name === VU).map((a) => a.on), "eq", [D], { path: "direct", evidence: soul.aes });
  await noDiscount(async () => { await G.set("Zarg", { ip: 5 }); const r = await swing([D], [SOUL]); SC.expect("without Deep Pockets: 5 -> 2", G.wrote(r.writes, "Zarg", "current_ip"), "eq", [2], { path: "direct", evidence: r.writes }); });
  await G.set("Zarg", { ip: 1 }); const poor = await swing([D], [SOUL]); SC.note("harness at 1 IP: read `rest` for a refused pick (field name: soul-gifts-gate-fixes.md)", poor);
  SC.pre("Gadgets was asked for and its pick refused (so this is a refusal, not a skipped offer)", poor.passes[0]?.refused?.length === 1 && soul.passes[0]?.refused?.length === 0, poor.passes[0]?.refused);
  SC.expect("1 IP in the harness: damage equals the plain hit, no IP write, no Vulnerability", [poor.passes[0]?.rows[0]?.damage, G.wrote(poor.writes, "Zarg", "current_ip"), poor.aes.filter((a) => a.name === VU).length], "eq", [p.damage, [], 0], { path: "direct", evidence: poor.rest });
});

await G.sec("A3 T6b three targets of ONE attack: original grade each, three effects", async () => {
  await G.set("Zarg", { ip: 14 }); const set3 = [D, O, IMP], grades = { [D]: "NA", [O]: "RS", [IMP]: "NA" };
  await G.setAff(O, "RS");
  try {
    SC.pre("grades on the sheets", set3.every((n) => aff(n) === grades[n]), set3.map((n) => [n, aff(n)]));
    const r = await swing(set3, [SOUL], { force: { rA: 8, rB: 7 } }); SC.note("3 targets", r);
    SC.pre("all three hit", r.passes[0]?.rows.length === 3 && r.passes[0].rows.every((x) => x.hit), r.passes[0]?.rows);
    SC.expect("each graded at its original affinity", r.passes[0].rows.map((x) => [x.target, x.affinity]), "eq", set3.map((n) => [n, grades[n]]), { path: "direct" });
    SC.expect("one effect on each", r.aes.filter((a) => a.name === VU).map((a) => a.on).sort(), "eq", [...set3].sort(), { path: "direct" });
    SC.expect("one price for the attack", G.wrote(r.writes, "Zarg", "current_ip"), "eq", [12], { path: "direct" });
  } finally { await G.setAff(O, "NA"); }
});

await G.sec("A4 T7 Tinkerer template unchanged", async () => {
  const a = game.actors.getName("Tinkerer"), it = a.items.find((i) => i.name === "Gadgets"); await G.set("Tinkerer", { ip: 6 });
  const m = await G.menu(a, it, "inf_offer"), mine = await (async () => { await G.set("Zarg", { ip: 14 }); return G.menu(zarg, gad, "inf_offer"); })(); SC.note("gadget menus", { tinkerer: m, zarg: mine });
  SC.pre("control: Zarg's menu shows Soul", mine.offered.includes(SOUL), mine);
  // The template actor has no gadget tier, so its own menu offers nothing at all: only the authored text can be judged on it. A4b tests the gate itself.
  SC.expect("no Soul authored on the template", m.authored.filter((l) => /soul/i.test(l)), "eq", [], { path: "direct", evidence: m });
  SC.expect("the Tinkerer's authored list = Zarg's without Soul", m.authored, "eq", mine.authored.filter((l) => l !== SOUL), { path: "direct" });
});

await G.sec("A4b T7 without the gift item the option is gone, the others stay", async () => {
  const gift = zarg.items.get(Z.gift), data = gift.toObject(); await G.set("Zarg", { ip: 14 }); await gift.delete();
  let m; try { m = await G.menu(zarg, gad, "inf_offer"); } finally { await zarg.createEmbeddedDocuments("Item", [data], { keepId: true }); } SC.note("menu without the gift", m);
  SC.pre("the gift item was gone, the row still authored, and the menu works (Cryo offered)", m.authored.includes(SOUL) && m.offered.includes("Cryo"), m);
  SC.expect("Soul is not offered to a non-owner", m.offered.includes(SOUL), "eq", false, { path: "direct", evidence: m });
  SC.expect("the gift item is back for the rest of the check", !!zarg.items.get(Z.gift), "eq", true, { path: "direct" });
});

await G.sec("A5 T9 Nidhogg Dance: both options, cost like Bat Dance", async () => {
  await G.set("Zarg", { mp: 95 });
  const run = async (n, p) => { const r = await SC.simulate(n, "Zarg", ["Zarg"], { harness: { picks: [p] } }); const o = { aes: r.aeCreatedOn.Zarg ?? [], mp: G.wrote(r.actorWrites, "Zarg", "current_mp") }; SC.note(`${n}: ${p}`, o); return o; };
  const batLabel = String(Object.values(bat.system.props.effect_table).find((r) => r?.effect_kind === "open_action_menu").menu_option_labels).split("|")[0];
  const b = await run("Bat Dance", batLabel), res = await run("Nidhogg Dance", "Gain Resistance to Poison"), el = await run("Nidhogg Dance", "All your damage becomes Poison");
  SC.pre("Bat Dance works in the harness (its effect lands)", b.aes.some((n) => /^Bat Dance/.test(n)), b);
  SC.expect("option 1", res.aes.filter((n) => /^Nidhogg/.test(n)), "eq", ["Nidhogg Dance (Poison Resist)"], { path: "direct" });
  SC.expect("option 2", el.aes.filter((n) => /^Nidhogg/.test(n)), "eq", ["Nidhogg Dance (Poison Element)"], { path: "direct" });
  // A dance has no price of its own: the "Dance" framework (row bd_perform) adds it, and the harness does not bill it. So the composed price is compared.
  const price = async (it, p) => { const r = await G.T.probeCardReactions({ skillUuid: it.uuid, casterTokenUuid: G.uuid("Zarg"), targetTokenUuids: [G.uuid("Zarg")], picks: [p], triggers: ["creature_performs_action"] }); const c = (r.candidates ?? []).filter((x) => x.carrierName === "Dance"); SC.note(`price ${it.name}`, c.map((x) => [x.ref, x.available, x.unavailableReason, x.changedFields, x.probe?.costOverride])); return c.map((x) => ({ available: x.available, mp: x.probe?.costOverride?.mp ?? null })); };
  const pb = await price(bat, batLabel), pn = await price(dance, "Gain Resistance to Poison");
  SC.pre("control: the framework prices Bat Dance in MP", pb.length === 1 && pb[0].available && pb[0].mp > 0, pb);
  SC.expect("same composed MP price as Bat Dance", pn, "eq", pb, { path: "direct" });
});

await G.sec("A6 T9 the two effects at work; Dance + Cryo", async () => {
  const orig = zarg._source.system.props.affinity_9;
  // His bow's orbment ("Dual Resistance Earth/Poison") already gives RS: off for this section, or option 1 proves nothing.
  const orb = [...zarg.items].flatMap((i) => [...i.effects]).find((e) => !e.disabled && e.transfer && /Poison/.test(e.name) && e.changes.some((c) => c.key === "affinity_9")); if (orb) await orb.update({ disabled: true });
  await G.setAff("Zarg", "NA");
  const on = async (name, fn) => { const [ae] = await zarg.createEmbeddedDocuments("ActiveEffect", [G.tpl(dance, name)]); try { return await fn(); } finally { await ae.delete(); } };
  try {
    SC.pre("Zarg neutral to poison for this test", aff("Zarg") === "NA", aff("Zarg"));
    SC.expect("Resist option: NA -> RS", await on("Nidhogg Dance (Poison Resist)", async () => aff("Zarg")), "eq", "RS", { path: "direct" });
    await G.set("Zarg", { ip: 14 }); await G.setAff(D, "VU");
    const plain = await swing([D], null); SC.pre("the dummy is now Vulnerable to poison and a plain arrow does not use it", aff(D) === "VU" && plain.passes[0].rows[0].affinity !== "VU", plain.passes[0].rows[0]);
    await on("Nidhogg Dance (Poison Element)", async () => {
      const a = await swing([D], null, { acceptReactions: ["Nidhogg Dance"] }), c = await swing([D], ["Cryo"], { acceptReactions: ["Nidhogg Dance", "Gadgets"] }); SC.note("dance element", { a, c });
      SC.expect("Element option: the arrow hits the poison weakness", a.passes[0].rows[0].affinity, "eq", "VU", { path: "direct", evidence: a.passes[0] });
      SC.info("Dance + Cryo on one hit (recorded, no rule given)", { element: c.passes[0].element, row: c.passes[0].rows[0], scan: c.passes[0].scan });
    });
  } finally { await G.setAff(D, "NA"); await G.setAff("Zarg", orig); if (orb) await orb.update({ disabled: false }); }
});

await G.sec("A7 T9 Follow my lead is offered for Nidhogg Dance", async () => {
  await G.set("Zarg", { mp: 95 });
  const probe = async (it, p) => { const r = await G.T.probeCardReactions({ skillUuid: it.uuid, casterTokenUuid: G.uuid("Zarg"), targetTokenUuids: [G.uuid("Zarg")], picks: [p], triggers: ["creature_performs_action"] }); const f = (r.candidates ?? []).filter((c) => c.carrierName === "Follow my lead").map((c) => ({ available: c.available, why: c.unavailableReason, fired: c.fired, fields: c.changedFields })); SC.note(`follow ${it.name}`, { f, reason: r.reason, scan: r.scanLog }); return f; };
  const first = String(Object.values(bat.system.props.effect_table).find((r) => r?.effect_kind === "open_action_menu").menu_option_labels).split("|")[0];
  const b = await probe(bat, first), n = await probe(dance, "Gain Resistance to Poison");
  SC.pre("control: offered and available for Bat Dance", b.length === 1 && b[0].available, b);
  SC.expect("same for Nidhogg Dance", n.map((x) => [x.available, x.fired]), "eq", b.map((x) => [x.available, x.fired]), { path: "direct", evidence: n });
});

// ── B. battle: real landings, real expiry ──────────────────────────────────────
// Isolation: Warning Shot (the sim uses it on its own in early rounds) turns a hit into 0 damage, so it leaves this throwaway page.
// High Speed (free attack at conflict start) and Cross Reaping (free attack per kill) killed Imp and Hellhound before round 1: out too.
// Barrage is priced out (MP 0) except in its own step.
for (const n of ["Warning Shot", "High Speed", "Cross Reaping"]) await zarg.items.getName(n).delete();
// Enemy skills that take his bow away or grapple the party, so every step really is a bow shot.
for (const [m, ns] of [[IMP, ["Strip Weapon", "Strip Armor"]], [HH, ["Pounce"]]]) for (const n of ns) await game.actors.getName(m).items.getName(n)?.delete();
// The bow reads "Up to two creatures". The sim answers a pick of 2 with the first two creatures (allies), so the second arrow
// went to Keren. One creature per shot: the target hint then works, and Double Arrow takes Multi away anyway.
const bow = zarg.items.getName("+7 Zarg's Bow"); await bow.update({ "system.props.skill_target": "One creature" });
SC.pre("the bow is equipped and shoots one creature", bow.system.props.skill_target === "One creature", bow.system.props.skill_target);
const prep = (mp) => async () => { for (const n of Object.keys(G4)) { await SC.setHp(n, num(G.prop(n, "max_hp"))); await G.dropAes(G.actor(n), /^(Element Gorge|Guard$)/); } await G.set("Zarg", { ip: 14, mp }); };
const G4 = { [D]: "NA", [O]: "RS", [IMP]: "IM", [HH]: "AB" }, one = { react: ["Gadgets"], dice: { values: [5, 4] } };
G.attackStep({ label: "double arrow", caster: "Zarg", mode: "two-weapon", targets: [D], hints: ["Soul", "Soul"], prep: prep(0), ...one });
for (const [l, n] of [["RS", O], ["IM", IMP], ["AB", HH]]) G.attackStep({ label: `grade ${l}`, caster: "Zarg", targets: [n], hints: ["Soul"], react: ["Gadgets"], prep: prep(0), dice: { hit: true } });
G.attackStep({ label: "barrage", caster: "Zarg", targets: [D], hints: ["Soul"], react: ["Barrage", "Gadgets"], prep: prep(95), dice: { hit: true } });
await G.set("Zarg", { ip: 14, mp: 95 });
await G.battle({ enemies: Object.keys(G4), idle: ["Hina", "Keren", "Blanche"], maxRounds: 7, onStart: async () => { for (const [n, g] of Object.entries(G4)) { await G.setAff(n, g); await SC.setHp(n, num(G.prop(n, "max_hp"))); } } });

await G.sec("B1 T6b Double Arrow, Soul on both: arrow 1 neutral, arrow 2 may profit (ruled)", async () => {
  const w = G.win("double arrow"), hits = w.ars.filter((a) => a.attacker === "Zarg");
  SC.pre("two passes, both hit, target neutral before", hits.length === 2 && hits.every((a) => a.rows[0]?.hit) && w.before[D].a9 === "NA", { hits, a9: w.before[D].a9 });
  SC.pre("Soul was taken on both arrows", hits.every((a) => a.reactions.includes("Gadgets") && /Soul/.test(JSON.stringify(a.picks))), hits.map((a) => a.picks));
  SC.expect("arrow 1 graded NA", hits[0].rows[0].affinity, "eq", "NA", { path: "real" });
  SC.expect("arrow 2 graded VU and hits for more", [hits[1].rows[0].affinity, hits[1].rows[0].damage > hits[0].rows[0].damage], "eq", ["VU", true], { path: "real", evidence: { hits, hp: evs(w, "hp", D) } });
  SC.expect("2 IP per arrow, two writes", evs(w, "ip", "Zarg").map((e) => e.d), "eq", [-2, -2], { path: "real" });
  SC.info("damage numbers for the user", hits.map((a) => [a.pass, a.rows[0].affinity, a.rows[0].raw, a.rows[0].damage]));
});
for (const [l, n, want] of [["RS", O, "VU"], ["IM", IMP, "IM"], ["AB", HH, "AB"]]) await G.sec(`B2 T6 original grade ${l}`, async () => {
  const w = G.win(`grade ${l}`), a = w.ars.find((x) => x.attacker === "Zarg"), r = a?.rows?.[0];
  SC.pre(`${n} read ${l} before and was hit by the Soul arrow`, w.before[n].a9 === l && r?.target === n && r.hit && a.reactions.includes("Gadgets"), { a9: w.before[n].a9, a });
  SC.expect("the hit used the ORIGINAL grade", r.affinity, "eq", l, { path: "real", evidence: r });
  SC.pre("the effect landed", w.after[n].aes.includes(VU), w.after[n].aes);
  SC.expect(`sheet afterwards: ${want}`, w.after[n].a9, "eq", want, { path: "real" });
});
await G.sec("B3 T6 the Vulnerability ends at the start of his next turn", async () => {
  const a = G.win("grade RS"), b = G.win("grade IM");
  SC.pre("the orc was Vulnerable at the end of the earlier turn", a.after[O].a9 === "VU", a.after[O]);
  SC.expect("back to Resistant when his next turn opens, effect gone", [b.before[O].a9, b.before[O].aes.includes(VU)], "eq", ["RS", false], { path: "real" });
});
await G.sec("B4 T6b Barrage is ONE attack: nobody profits, each marked once", async () => {
  const w = G.win("barrage"), a = w.ars.filter((x) => x.attacker === "Zarg");
  // Barrage settles when the action is declared, so it is not in this card's reaction list: its 10 MP and the second target show it.
  SC.pre("Barrage and Gadgets taken, at least two targets hit", a.length === 1 && a[0].rows.length >= 2 && evs(w, "mp", "Zarg").some((e) => e.d === -10) && a[0].reactions.includes("Gadgets") && a.flatMap((x) => x.rows).filter((r) => r.hit).length >= 2, a);
  SC.pre("every target read its own grade before (older Vulnerability gone)", a.flatMap((x) => x.rows).every((r) => w.before[r.target]?.a9 === G4[r.target]), a.flatMap((x) => x.rows).map((r) => [r.target, w.before[r.target]?.a9]));
  SC.expect("every target at its original grade", a.flatMap((x) => x.rows).map((r) => [r.target, r.affinity]), "eq", a.flatMap((x) => x.rows).map((r) => [r.target, G4[r.target]]), { path: "real" });
  const hit = [...new Set(a.flatMap((x) => x.rows).filter((r) => r.hit).map((r) => r.target))];
  SC.expect("one Vulnerability per hit target", evs(w, "ae+", null, (e) => e.name === VU).map((e) => e.who).sort(), "eq", hit.sort(), { path: "real" });
  SC.expect("one infusion price", evs(w, "ip", "Zarg").map((e) => e.d), "eq", [-2], { path: "real" });
});
return await G.finish();
