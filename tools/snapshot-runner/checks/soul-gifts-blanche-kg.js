// Soul gifts, Blanche "Soul Invocation" + King Gorger: T2, T3, T4, T5, T7 (Invocation), T12, T14 + reviewer tests 5, 6, 7.
// Needs --scenario and snap-soulgifts. One battle per page, so --param part=... picks it:
//   part=inv (default): harness sections + Blanche's battle   part=free: Soul Leech in the Free Round (round 0)   part=kg: King Gorger
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC);
const { ID, aff, evs, num } = G, B = ID.blanche, K = ID.kg, D = "Training Dummy", O = "Dire Orc", IMP = "Imp";
const PART = globalThis.__SC_PARAMS?.part ?? "inv"; SC.note("part", PART);
const bl = game.actors.get(B.self), inv = bl.items.get(B.inv), kgA = game.actors.get(K.self);
const SOUL = ["Soul Blast", "Soul Hex", "Blight", "Soul Leech"], ELEMS = ["Fire", "Ice", "Earth", "Bolt", "Air", "Poison"], WP = "WELLSPRING_POISON_AVAILABLE";
SC.pre("gift items present", !!bl.items.get(B.gift) && !!inv && !!kgA.items.get(K.gorge) && !!kgA.items.get(K.overflow), null);
const refresh = async (...more) => { for (const n of ["Hina", "Keren", "Blanche", "Zarg", D, O, ...more]) await SC.setHp(n, num(G.prop(n, "max_hp"))); };
const cast = (label, pick, o = {}) => G.step({ label, caster: "Blanche", item: "Invocation", targets: [D], hints: [pick], ...o, setup: async () => {
  await refresh(IMP); await G.set("Blanche", { mp: 40 }); await G.dropAes(G.actor(D), /Hex$/); await o.prep?.(); } });
// the marker must be data of the CURRENT authoring (gate on IN_CONFLICT, not ROUND): an old snapshot = NOT PROVEN
const fresh = () => SC.pre("snapshot rebuilt after the marker fix (soul_leech_mark gates on IN_CONFLICT)", /IN_CONFLICT/.test(G.rowOf(inv, "soul_leech_mark")?.condition_formula ?? ""), G.rowOf(inv, "soul_leech_mark")?.condition_formula);
const leech = (label, mp, lost, gain, opt) => G.sec(`T12 Soul Leech on ${mp} MP (${label})`, async () => {
  fresh(); const w = G.win(label, "Invocation", opt);
  SC.pre("Blanche 40 MP, target at the stated MP", w.before.Blanche.mp === 40 && w.before[D].mp === mp, [w.before.Blanche.mp, w.before[D].mp]);
  SC.expect("the marker landed once and is gone afterwards", [evs(w, "ae+", "Blanche", (e) => e.name === "Soul Leech").length, w.after.Blanche.aes.includes("Soul Leech")], "eq", [1, false], { path: "real" });
  SC.expect(`target loses ${lost}`, w.before[D].mp - w.after[D].mp, "eq", lost, { path: "real" });
  SC.expect(`Blanche: -5 cost, +${gain}`, w.after.Blanche.mp, "eq", 35 + gain, { path: "real", evidence: evs(w, "mp") });
});

if (PART === "inv") {
  await G.sec("A1 T5/T7 the soul wellspring reaches Blanche only; non-owners' menus are unchanged", async () => {
    const holders = G.field().effects.filter((e) => /poison/i.test(JSON.stringify(e.changes)) || /poison|soul/i.test(e.name)).map((e) => e.name);
    SC.pre("this scene has NO poison wellspring", holders.length === 0, G.field().effects.map((e) => e.name));
    SC.expect("Blanche reads it as available", !!G.ability(bl, WP), "eq", true, { path: "direct" });
    SC.expect("Keren does not (same place, no gift)", !!G.ability(G.actor("Keren"), WP), "eq", false, { path: "direct" });
    const mine = await G.menu(bl, inv, "inv_menu"); SC.note("menu Blanche", mine);
    SC.expect("Blanche is offered all four", SOUL.filter((l) => mine.offered.includes(l)), "eq", SOUL, { path: "direct", evidence: mine });
    for (const n of ["Chiyo", "Invoker"]) {
      const a = game.actors.getName(n), m = await G.menu(a, a.items.find((i) => i.name === "Invocation"), "inv_menu"); SC.note(`menu ${n}`, m);
      SC.pre(`${n}: some option is offered (the probe works here)`, m.offered.length > 0, m);
      SC.expect(`${n}: no soul option authored or offered`, [...m.authored, ...m.offered].filter((l) => SOUL.includes(l)), "eq", [], { path: "direct", evidence: m });
    }
    SC.expect("SL_SOUL_INVOCATION: Chiyo 0, Invoker 0, Blanche 1", [...["Chiyo", "Invoker"].map((n) => G.ability(game.actors.getName(n), "SL_SOUL_INVOCATION")), G.ability(bl, "SL_SOUL_INVOCATION")], "eq", [0, 0, 1], { path: "direct" });
    const gift = bl.items.get(B.gift), copy = gift.toObject(); await gift.delete();
    try {
      await bl.update({ [`flags.${G.NS}.wellspring_poison`]: 1 });
      SC.pre("without the gift item, but with the wellspring flag forced on", !!G.ability(bl, WP), null);
      const m = await G.menu(bl, inv, "inv_menu"); SC.expect("none of the four is offered", m.offered.filter((l) => SOUL.includes(l)), "eq", [], { path: "direct", evidence: m });
    } finally { await bl.update({ [`flags.${G.NS}.-=wellspring_poison`]: null }); await bl.createEmbeddedDocuments("Item", [copy], { keepId: true, keepEmbeddedIds: true }); }
  });

  await G.sec("A2 T12 Soul Blast, Blight, Soul Hex numbers", async () => {
    SC.pre("the dummy is neutral to poison", aff(D) === "NA", aff(D));
    SC.pre("Fire wellspring present (Pyro Blast is the yardstick)", !!G.ability(bl, "WELLSPRING_FIRE_AVAILABLE"), null);
    await SC.setHp(D, 5000); await G.set("Blanche", { mp: 40 });
    const run = async (p) => { const r = await SC.simulate("Invocation", "Blanche", [D], { harness: { picks: [p] } }); const o = { hp: G.wrote(r.actorWrites, D, "current_hp"), mp: G.wrote(r.actorWrites, "Blanche", "current_mp"), aes: r.aeCreatedOn }; SC.note(p, o); return o; };
    const formula = (l) => G.SF.evaluateFormula(G.rowOf(inv, l).damage_amount, G.SF.buildSkillResolver({ actor: bl, payload: {}, skill: inv, round: 1, vars: { CASTER_LEVEL: num(bl.system.props.level) } }), -999);   // the engine injects CASTER_LEVEL the same way (skill-effects.js, deal_damage)
    SC.pre("Blanche is level 50", num(bl.system.props.level) === 50, bl.system.props.level);
    const pyro = await run("Pyro Blast"), blast = await run("Soul Blast"), blight = await run("Blight"), hex = await run("Soul Hex");
    SC.pre("the harness sees invocation damage (Pyro Blast wrote HP)", pyro.hp.length === 1, pyro);
    SC.expect("both blasts: 30 at level 50", [formula("pyro_blast"), formula("soul_blast")], "eq", [30, 30], { path: "direct" });
    SC.expect("Soul Blast: -30, as Pyro Blast", [blast.hp, pyro.hp], "eq", [[4970], [4970]], { path: "direct" });
    SC.expect("Blight: -20 and Poisoned", [blight.hp, (blight.aes[D] ?? []).includes("Poisoned")], "eq", [[4980], true], { path: "direct", evidence: blight });
    SC.expect("Soul Hex: the hex, no damage", [hex.aes[D] ?? [], hex.hp], "eq", [["Soul Hex"], []], { path: "direct" });
    SC.expect("each costs 5 MP once", [blast.mp, blight.mp, hex.mp], "eq", [[35], [35], [35]], { path: "direct" });
  });

  await G.sec("A3 N1 Soul Leech OUTSIDE battle leaves no marker", async () => {
    fresh(); SC.pre("no battle and no harness combat", !SC.director({ required: false }) && !globalThis.__fudActiveDCombat && !game.combat, null);
    await SC.setMp(D, 100); await G.dropAes(bl, /^Soul Leech$/); await G.set("Blanche", { mp: 40 });
    const r = await G.chainNoBattle(bl, inv, "soul_leech", [D]); SC.note("leech outside battle", SC.J(r));
    SC.pre("the chain really ran (target drained 100 -> 60)", num(G.prop(D, "current_mp")) === 60, [G.prop(D, "current_mp"), SC.J(r)]);
    SC.expect("no marker on Blanche (the battle rows T12 show that it does land in battle)", bl.effects.filter((e) => e.name === "Soul Leech").length, "eq", 0, { path: "direct" });
  });

  for (const el of ["Poison", "Dark", "Light"]) await G.fixture("Hina", "Glacies", `SG ${el} Burst`, el.toLowerCase());
  // hex, then Hina hits the hexed dummy AND the clean orc with one roll: the difference is the hex
  for (const el of ["Light", "Dark", "Poison"]) {
    cast(`hex for ${el}`, "Soul Hex");
    G.step({ label: `${el} hit`, caster: "Hina", item: `SG ${el} Burst`, targets: [D, O], force: { hit: true }, when: () => G.actor(D).effects.some((e) => e.name === "Soul Hex"), accept: { Ripples: true, "": false }, setup: async () => {
      await refresh(IMP); await G.set("Hina", { mp: 130 }); await SC.setProp(O, "arcane_ef", 100);   // the orc's 60% arcane efficiency would blur "dummy minus orc"
      for (const n of [D, O]) await G.dropAes(G.actor(n), /^(Element Gorge|Guard$)/); await G.dropAes(G.field(), /^Elemental Overflow/);   // King Gorger's leftovers change the poison grade; a Guard (the dummy takes one in some runs) resists everything
    } });
  }
  for (const mp of [100, 25, 0]) cast(`leech ${mp}`, "Soul Leech", { prep: () => SC.setMp(D, mp) });
  cast("smoke", "Smoke", { prep: () => SC.setMp(D, 100) });
  cast("linked leech", "Soul Leech", { react: ["Linked Invocation"], prep: async () => { await G.set("Blanche", { mp: 70 }); for (const n of [D, O, IMP]) await SC.setMp(n, 40); } });
  // Ripples locks its free attack on the hexed enemy. A player's compose obeys that lock (compose-action.js, lockedOk); the sim's
  // basic attack does not read it (player-brain.js, end of step 3). So the lock is recorded here and given to the sim as its called target.
  const { freeActions } = await SC.mod("battle-director/free-actions.js"), locks = [];
  SC.stub(G.SimMode, "focus", function (orig) {
    const g = freeActions.get?.(G.actor("Blanche").id); if (!g?.lockedTargetTokenUuid) return orig.call(this);
    locks.push({ round: SC.dc({ required: false })?.round, from: g.sourceLabel, uuid: g.lockedTargetTokenUuid, name: SC.dc({ required: false })?.combatants?.find((c) => c.tokenUuid === g.lockedTargetTokenUuid)?.actorDoc?.name ?? null }); return g.lockedTargetTokenUuid;
  });
  await G.battle({ idle: ["Keren", "Zarg"], maxRounds: 10 }); SC.note("locks", locks);

  for (const el of ["Light", "Dark", "Poison"]) await G.sec(`B1 T4 Soul Hex vs ${el}`, async () => {
    const h = G.win(`hex for ${el}`, "Invocation"), w = G.win(`${el} hit`, `SG ${el} Burst`), counts = el !== "Light";
    const r = w.ars.find((a) => a.skill === `SG ${el} Burst`)?.rows ?? [], dm = r.find((x) => x.target === D), oc = r.find((x) => x.target === O);
    SC.pre("the dummy carried Soul Hex, the orc did not", w.before[D].aes.includes("Soul Hex") && !w.before[O].aes.includes("Soul Hex"), [w.before[D].aes, w.before[O].aes]);
    SC.pre("both hit, same affinity grade, no weapon or spell efficiency on either", !!dm?.hit && !!oc?.hit && dm.affinity === oc.affinity && !/efficiency/.test(JSON.stringify(r)), r);
    const lost = (n) => -evs(w, "hp", n, (e) => e.d < 0)[0]?.d;
    SC.expect(`the hex adds ${counts ? 5 : 0} ${el} damage (first HP loss, dummy minus orc)`, lost(D) - lost(O), "eq", counts ? 5 : 0, { path: "real", evidence: { rows: r, hp: evs(w, "hp") } });
    const strike = w.ars.filter((a) => a.attacker === "Blanche" && a.skill !== "Invocation");
    SC.expect(`Ripples ${counts ? "fires" : "does not fire"}`, strike.length, "eq", counts ? 1 : 0, { path: "real", evidence: strike });
    if (counts) {
      const lk = locks.filter((l) => l.round === w.round);
      SC.expect("Ripples locks its attack on the hexed dummy", [...new Set(lk.map((l) => String(l.name).replace(/ \[SIM\]$/, "")))], "eq", [D], { path: "real", evidence: lk });
      SC.expect(`the Ripples attack is ${el}`, String(strike[0]?.element).toLowerCase(), "eq", el.toLowerCase(), { path: "real" });
      SC.pre("the Ripples attack hit the dummy", !!strike[0]?.rows?.some((x) => x.target === D && x.hit), strike);
      SC.expect("a Ripples hit ends the hex", w.after[D].aes.includes("Soul Hex"), "eq", false, { path: "real" });
    } else SC.info("hex after the window", { strike: strike[0]?.rows ?? null, aes: w.after[D].aes });
    SC.info("the hex as it landed", h.ev.filter((e) => e.k === "ae+" && e.name === "Soul Hex"));
  });
  for (const a of [[100, 40, 20], [25, 25, 12], [0, 0, 0]]) await leech(`leech ${a[0]}`, ...a);
  await G.sec("B3 Smoke right after pays nothing", async () => {
    const w = G.win("smoke", "Invocation");
    SC.pre("Smoke drained the target by 40", w.before[D].mp === 100 && w.after[D].mp === 60, evs(w, "mp"));
    SC.expect("Blanche only pays the 5 MP", w.after.Blanche.mp, "eq", 35, { path: "real", evidence: evs(w, "mp") });
  });
  await G.sec("B4 Linked Invocation pays for each target", async () => {
    const w = G.win("linked leech", "Invocation"), loss = Object.keys(w.before).filter((n) => n !== "Blanche" && n !== "Field").map((n) => w.before[n].mp - w.after[n].mp).filter((x) => x > 0);
    SC.pre("more than one creature was drained", loss.length >= 2, { loss, ar: w.ars });
    SC.expect("gain = half of EACH loss, cost = 5 + 10 per added target", w.after.Blanche.mp, "eq", w.before.Blanche.mp - 5 - 10 * (loss.length - 1) + loss.reduce((s, x) => s + Math.floor(x / 2), 0), { path: "real", evidence: evs(w, "mp") });
  });
} else if (PART === "free") {
  cast("free leech", "Soul Leech", { when: (c) => c.round === 0, prep: () => SC.setMp(D, 100) });
  await G.battle({ engagement: "advantage", idle: ["Hina", "Keren", "Zarg"], maxRounds: 1, timeout: 150000 });
  await leech("free leech", 100, 40, 20, { freeRound: true });
} else {
  const KG = "King Gorger", WILD = "King Gorger (Wild)", gorge = kgA.items.get(K.gorge), noFlow = () => G.dropAes(G.field(), /^Elemental Overflow/);
  const flow = (b) => b.Field.aes.filter((n) => /^Elemental Overflow/.test(n));
  const gorgeStep = (label, mp, { dice = { hit: true }, older = [], after } = {}) => G.step({ label, caster: KG, companion: true, when: (c) => c.round > 0, item: "Element Gorge", targets: [D], dice, after, setup: async () => {
    await refresh(KG, WILD); await SC.setMp(KG, mp); await G.dropAes(G.actor(D), /^Element Gorge/); await noFlow();
    if (older.length) await G.actor(D).createEmbeddedDocuments("ActiveEffect", older.map((e) => G.tpl(gorge, `Element Gorge (${e})`)));
  } });
  gorgeStep("natural", 30);                                                                          // no older element
  for (const e of ELEMS) gorgeStep(`only ${e} left`, 30, { older: ELEMS.filter((x) => x !== e) });   // carried elements are skipped: the draw is pinned AND five older ones are present
  gorgeStep("49", 29, { after: () => SC.setMp(KG, 60) });                                            // 60 MP stays on him into his next turn start
  gorgeStep("miss", 50, { dice: { fumble: true } });                                                 // a low roll still beats the dummy's Magic Defense: only a double 1 misses it
  // isolation: the wild one has 50 HP and died to Zarg's Free Round shot before his first turn
  for (const [n, rx] of [["Zarg", /^(High Speed|Warning Shot|Cross Reaping)$/], ["Keren", /^High Speed$/], ["Carlbero (Reanimated)", /^(Tentacle Slap|Tentacle Grab|Stinky Breath)$/]]) {
    const a = game.actors.getName(n), ids = a.items.filter((i) => rx.test(i.name)).map((i) => i.id); SC.pre(`isolation: ${n} loses the actions that would kill the wild one`, ids.length > 0, ids.length); await a.deleteEmbeddedDocuments("Item", ids);
  }
  const wildStep = (label, prep) => G.step({ label, when: (c) => c.round > 1, caster: WILD, item: "Element Gorge", targets: ["Blanche"], dice: { hit: true }, setup: async () => { await refresh(KG, WILD); await SC.setHp("Blanche", 190); await G.dropAes(G.actor("Blanche"), /^Element Gorge/); await SC.setMp(KG, 60); await noFlow(); await prep?.(); } });
  wildStep("wild");
  // His real pool is Dark only, which no Overflow row listens for. Second run: his copy lands Fire, so only "CAUSE_IS_SELF" can hold the companion back.
  wildStep("wild fire", async () => {
    const it = G.actor(WILD).items.find((i) => i.name === "Element Gorge"), [k] = Object.entries(it.system.props.effect_table).find(([, r]) => r?.effect_label === "eg_shift");
    await it.createEmbeddedDocuments("ActiveEffect", [G.tpl(gorge, "Element Gorge (Fire)")]); await it.update({ [`system.props.effect_table.${k}.ae_name_pool`]: "Element Gorge (Fire)" });
  });
  await G.battle({ enemies: [D, O, WILD], idle: ["Hina", "Keren", "Blanche", "Zarg"], maxRounds: 12 });

  await G.sec("C0 T3 conflict start still empties his MP", async () => {
    G.win("natural"); SC.pre("his sheet holds MP outside battle", num(kgA.system.props.current_mp) > 0, kgA.system.props.current_mp);
    SC.pre("he acted before the wild one's step rewrote his MP", !G.windows.wild || G.windows.natural.from < G.windows.wild.from, null);
    SC.expect("0 MP on arrival at his first turn", G.windows["natural:arrive"]?.[KG]?.mp, "eq", 0, { path: "real" });
  });
  const landed = (w, n = D) => evs(w, "ae+", n, (e) => /^Element Gorge/.test(e.name)).map((e) => /\((\w+)\)/.exec(e.name)[1]);
  for (const label of ["natural", ...ELEMS.map((e) => `only ${e} left`)]) await G.sec(`C1 T2 Gorge -> Overflow: ${label}`, async () => {
    const w = G.win(label, "Element Gorge"), got = landed(w), want = /only (\w+)/.exec(label)?.[1] ?? got[0];
    SC.pre("30 MP before, no Overflow on the Field", w.before[KG].mp === 30 && flow(w.before).length === 0, [w.before[KG].mp, flow(w.before)]);
    SC.pre("Gorge hit and landed exactly one element", got.length === 1, { got, ar: w.ars });
    if (label !== "natural") { SC.pre("the five other elements were already on the target", w.before[D].aes.filter((n) => /^Element Gorge/.test(n)).length === 5, w.before[D].aes); SC.expect("the drawn element", got[0], "eq", want, { path: "real" }); }
    SC.expect("the Field holds exactly the matching Overflow", flow(w.after), "eq", [`Elemental Overflow (${got[0]})`], { path: "real", evidence: w.after.Field.aes });
    SC.expect("MP 30 -> 50 -> 0", evs(w, "mp", KG).map((e) => e.to), "eq", [50, 0], { path: "real" });
  });
  await G.sec("C2 T2 at 49 MP after the hit nothing fires", async () => {
    const w = G.win("49", "Element Gorge"); SC.pre("29 MP before, Gorge landed", w.before[KG].mp === 29 && landed(w).length === 1, evs(w, "mp", KG));
    SC.expect("49 MP kept, no Overflow", [w.after[KG].mp, flow(w.after)], "eq", [49, []], { path: "real" });
  });
  await G.sec("C3 T3 turn start with 60 MP: the old trigger is gone", async () => {
    const w = G.win("miss"), a = G.windows["miss:arrive"], between = G.all.slice(G.windows["49"]?.to ?? 0, w.from).filter((e) => e.who === KG && e.k === "mp");
    SC.pre("60 MP was really written after his previous turn", between.some((e) => e.to === 60), between);
    SC.expect("MP untouched and no Overflow at turn start", [a[KG].mp, flow(a)], "eq", [60, []], { path: "real", evidence: between });
  });
  await G.sec("C4 T2 a miss keeps the MP", async () => {
    const w = G.win("miss", "Element Gorge"); SC.pre("the Gorge missed", landed(w).length === 0 && w.ars.some((x) => x.skill === "Element Gorge" && x.rows.length && x.rows.every((r) => !r.hit)), w.ars);
    SC.expect("50 MP kept, no Overflow", [w.after[KG].mp, flow(w.after)], "eq", [50, []], { path: "real" });
  });
  for (const [label, el] of [["wild", "Dark"], ["wild fire", "Fire"]]) await G.sec(`C5 King Gorger (Wild)'s Gorge never fires the companion's Overflow (${el})`, async () => {
    const w = G.win(label, "Element Gorge"), on = landed(w, "Blanche");
    SC.pre(`the wild Gorge landed ${el} and the companion held 60 MP`, on.length === 1 && on[0] === el && w.before[KG].mp === 60, { on, mp: w.before[KG].mp });
    SC.pre("the companion was alive and on the board", w.before[KG].hp > 0 && w.after[KG].hp > 0, [w.before[KG].hp, w.after[KG].hp]);
    SC.expect("companion keeps 60 MP, no Overflow", [w.after[KG].mp, flow(w.after)], "eq", [60, []], { path: "real" });
  });
}
return await G.finish();
