// Ace of Cards (2026-12-16): the migration + Magic Cards through the FSM (deck start, sets, Mulligan, High or Low, Trap
// Card, Card Vanguard, Forbidden Rite, the Monarch Boss cap). Runner only.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-ace --port 30366 \
//     --fast --eval ../snapshot-runner/checks/ace-w1.js --dump ace-out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast", rounds: 3 }, globalThis.__ACE ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { api: !!FUCompanion.api.ace, migration: {}, scenarios: {} };
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-ace-of-cards.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent);
{
  const r1 = await M.migrate(game, () => {});
  const p = w("Magic Cards")?.system?.props ?? {};
  out.migration.first = r1.summary;
  out.migration.monarchLeft = all().filter((i) => i.name === "Forbidden Monarch").length;
  out.migration.rite = all().filter((i) => i.name === "Forbidden Rite").map((i) => i.parent?.name ?? "world");
  out.migration.house = all().filter((i) => i.name === "Forbidden Rite").every((i) => String(i.system.props.description).includes("House rule:"));
  out.migration.magic = { pre: p.pre_activate_effect_ref, on: p.on_activate_effect_ref, rows: live(p.effect_table).map((r) => r.effect_label).join(","), rc: live(p.reaction_config_table).map((r) => r.reaction_trigger), solo: w("Magic Cards")?.flags?.[NS]?.animSolo };
  out.migration.trap = live(w("Trap Card")?.system?.props?.reaction_config_table).map((r) => `${r.reaction_trigger}/${r.reaction_source}/${r.reaction_max_per_round}`);
  out.migration.hol = live(w("High or Low")?.system?.props?.reaction_config_table).map((r) => `${r.reaction_trigger}/${r.condition_formula}`);
  out.migration.vg = live(w("Card Vanguard")?.system?.props?.effect_table).map((r) => r.effect_label).join(",");
  const ac = game.actors.getName("Ace of Cards");
  out.migration.sheet = ac?.items.map((i) => i.name + (live(i.system.props.effect_table).length ? "*" : "")).join(", ");
  out.migration.second = (await M.migrate(game, () => {})).summary;
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
const SKILLS = [["Magic Cards", 3], ["Mulligan", 5], ["High or Low", 1], ["Trap Card", 4], ["Card Vanguard", 1], ["Forbidden Rite", 1], ["Black & White", 1], ["Duel Master", 1], ["Double or Nothing", 1]];
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  const foeA = game.actors.getName(FOE); const foeProps = { npc_rank: foeA.system.props.npc_rank, max_hp: foeA.system.props.max_hp, current_hp: foeA.system.props.current_hp };
  try {
    const docs = SKILLS.map(([n, sl]) => { const x = w(n).toObject(); delete x._id; x.system.props.level = sl; foundry.utils.setProperty(x, `flags.${NS}.aceTest`, true); return x; });
    await a.createEmbeddedDocuments("Item", docs);
    await a.update({ "system.props.current_mp": a.system.props.max_mp, [`flags.${NS}.aceDeck`]: null });
    if (o.hpPct) await a.update({ "system.props.current_hp": Math.round(a.system.props.max_hp * o.hpPct) });
    globalThis.__FU_ACE_TEST_MODE = o.testMode ?? undefined; const rnd0 = CONFIG.Dice.randomUniform; if (o.maxDice) CONFIG.Dice.randomUniform = () => (o.maxDice === "fumble" ? 0.999 : 0.0001);
    if (o.foe) await foeA.update(Object.fromEntries(Object.entries(o.foe).map(([k, v]) => [`system.props.${k}`, v])));
    const ops = [], cons = [], hpLog = []; const probe = [];
    const h0 = Hooks.on("fu-director-started", () => { probe.push("started:" + (game.combat?.combatants?.contents ?? []).map((c) => `${c.actor?.name}:${!!FUCompanion.api.ace.isAce(c.actor)}`).join(",") + " gm=" + game.user.isGM + " active=" + (game.users.activeGM?.id === game.user.id)); });
    const hz = Hooks.on("fu-director-stopped", () => probe.push("stopped"));
    const aeLog = []; const aeHook = (e) => { if (e.flags?.[NS]?.aceRite || e.name === "Forbidden Rite") aeLog.push(`${e.parent?.name}:${e.name}:${(e.changes ?? []).map((c) => c.key + "=" + c.value).join(",")}`); };
    const hA = Hooks.on("createActiveEffect", aeHook), hU = Hooks.on("updateActiveEffect", aeHook), hD = Hooks.on("deleteActiveEffect", (e) => { if (e.flags?.[NS]?.aceRite) aeLog.push(`${e.parent?.name}:deleted`); });
    const pre = new Map(); const h1p = Hooks.on("preUpdateActor", (x, diff) => { if (diff?.system?.props?.current_hp !== undefined) pre.set(x.uuid, x.system.props.current_hp); });
    const h1 = Hooks.on("updateActor", (x, diff, opt) => {
      if (String(x.name).startsWith(o.who) && opt?.fuAce) { const st = x.flags?.[NS]?.aceDeck; ops.push(`${opt.fuAce} h${st?.hand?.length} d${st?.deck?.length} x${st?.discard?.length} v${st?.vanguard?.length}`);
        if (opt.fuAce === "start" && o.hand) { const s2 = { ...st, hand: o.hand, deck: st.deck.concat(st.hand).filter((id) => !o.hand.includes(id)), vanguard: o.vanguard ?? [], trapSuit: o.trap ?? st.trapSuit, donArmed: !!o.don };
          setTimeout(() => x.update({ [`flags.${NS}.aceDeck`]: s2 }), 0); globalThis.__FU_ACE_TEST_PLAN = o.plans ? JSON.parse(JSON.stringify(o.plans)) : undefined; } }
      const hp = diff?.system?.props?.current_hp; if (hp !== undefined) hpLog.push(`${x.name}#${String(x.token?.id ?? x.id).slice(-3)}:${pre.get(x.uuid)}→${hp}`);
    });
    const ow = console.warn, oe = console.error, ol = console.log;
    const keep = (t) => /\bAce\b|ace-|ace_|Card Vanguard|Trap Card|Magic Cards|Forbidden|Double or Nothing|High or Low|Mulligan/.test(t);
    console.warn = (...x) => { const t = x.map((v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" "); if (keep(t)) cons.push("W " + t.slice(0, 260)); return ow(...x); };
    console.error = (...x) => { const t = x.map(String).join(" "); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 300)); return oe(...x); };
    console.log = (...x) => { const t = x.map(String).join(" "); if (/\[FU Ace\]|damage-reaction|Double or Nothing|Test Target Enemy/.test(t)) cons.push(t.slice(0, 300)); return ol(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/Test Target Enemy|acx|ignore|halv|affin|ace_|Trap Card|Vanguard|High or Low|creature_finishes|Double or Nothing|Magic Pair|free_action|damage-reaction|holDraw|ac_duel|RESOLVE|\bhit\b|miss|struck|apply-damage|Electro|RESOLVE: free-action|grant|Attack .*applied|deal_damage|acx|FREE_ACTION_WINDOW: starting|Imp.*(damage|HP)/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: o.imp ? [{ uuid: game.actors.getName("Imp").uuid, quantity: 2 }] : [{ uuid: foeA.uuid, quantity: 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? O.rounds, expectedRounds: o.rounds ?? O.rounds, guests: false,
      scripts: (o.casts ?? ["Magic Cards", "Magic Cards"]).map((sk) => ({ caster: a.uuid, skill: sk, attack: false, targets: "self", once: true })).concat(o.foeHits ? [{ caster: game.actors.getName("Imp").uuid, skill: "Pitchfork", targets: ["Hina"] }] : []) }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    CONFIG.Dice.randomUniform = rnd0; delete globalThis.__FU_ACE_TEST_MODE;
    console.warn = ow; console.error = oe; console.log = ol; Hooks.off("updateActor", h1); Hooks.off("preUpdateActor", h1p); Hooks.off("fu-director-started", h0); Hooks.off("fu-director-stopped", hz); res.probe = probe; if (lg) lg.push = push; res.bd = L.filter((t) => !/source filter failed/.test(t)).slice(0, 120);
    res.simOk = !!r; res.ops = ops; res.cons = cons.slice(0, 50); res.hp = hpLog.slice(0, 40);
    res.endDeck = (() => { const s = (game.actors.find((x) => String(x.name).startsWith(o.who) && x.flags?.[NS]?.aceDeck?.log?.length) ?? a).flags?.[NS]?.aceDeck; return s ? { active: s.active, hand: s.hand?.length, log: (s.log || []).map((l) => `${l.op}${l.set ? ":" + l.set : ""}${l.sprung !== undefined ? ":" + l.sprung : ""}${l.blocks !== undefined ? ":" + l.blocks : ""}`) } : null; })();
    res.riteAes = aeLog; Hooks.off("createActiveEffect", hA); Hooks.off("updateActiveEffect", hU); Hooks.off("deleteActiveEffect", hD);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "aceTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  try { await foeA.update(Object.fromEntries(Object.entries(foeProps).map(([k, v]) => [`system.props.${k}`, v]))); } catch (_) {}
  delete globalThis.__FU_ACE_TEST_PLAN;
  out.scenarios[label] = res;
}
await run("auto", { who: "Hina", allies: [], imp: true, hand: ["D1", "C2", "H3", "S4", "D5"], vanguard: ["J2", "H4"], trap: "D", rounds: 4 });
await run("monarch", { who: "Hina", allies: ["Blanche"], hand: ["D7", "C7", "H7", "S7", "J1"], vanguard: ["J2"], foe: { npc_rank: "champion", max_hp: 1000, current_hp: 1000 },
  plans: [{ ids: ["D7", "C7", "H7", "S7", "J1"], set: "monarch", faces: {} }], casts: ["Magic Cards"], rounds: 2 });
await run("pair", { who: "Hina", allies: ["Blanche"], maxDice: true, hand: ["D5", "C5", "H6", "S6", "H2"], don: true,
  plans: [{ ids: ["D5", "C5"], set: "pair", faces: {}, element: "air" }, { ids: ["H6", "S6", "H2"], set: null, faces: {} }], casts: ["Magic Cards", "Magic Cards"], rounds: 3 });
await run("vanguard", { who: "Hina", allies: [], imp: true, foeHits: true, hand: ["D1", "C2", "H3", "S4", "D5"], vanguard: ["J2", "H4", "S1"], casts: [], rounds: 3 });
await run("mull", { who: "Hina", allies: [], imp: true, hand: ["D1", "C2", "H3", "S4", "D6"], testMode: { mull: { ids: "all" } }, casts: ["Magic Cards"], rounds: 2,
  plans: [{ ids: ["D1", "C2"], set: null, faces: {} }] });
await run("hol", { who: "Hina", allies: ["Blanche"], imp: true, hand: ["D1", "C2", "H3", "S4", "D6"], testMode: { hol: { draw: true } }, maxDice: "fumble", casts: [], rounds: 2 });
await run("triple", { who: "Hina", allies: ["Blanche"], hpPct: 0.3, hand: ["D3", "C3", "H3", "S6", "H5"], plans: [{ ids: ["D3", "C3", "H3"], set: "triple", faces: {} }], casts: ["Magic Cards"], rounds: 2 });
await run("jackpot", { who: "Hina", allies: ["Blanche"], hpPct: 0.3, hand: ["D7", "C7", "H7", "S7", "H1"], plans: [{ ids: ["D7", "C7", "H7", "S7"], set: "jackpot", faces: {} }], casts: ["Magic Cards"], rounds: 2 });
await run("full", { who: "Hina", allies: ["Blanche"], hand: ["D7", "C7", "H7", "S2", "H2"], plans: [{ ids: ["D7", "C7", "H7", "S2", "H2"], set: "full", faces: {}, statuses: ["slow", "weak"] }], casts: ["Magic Cards"], rounds: 2 });
if (globalThis.__ACE_ANIMPROBE ?? false) {
  const A = await import("/modules/fabula-ultima-companion/scripts/ace/ace-anim.js");
  const mk = async (n, x) => (await canvas.scene.createEmbeddedDocuments("Token", [(await game.actors.getName(n).getTokenDocument({ x, y: 600 })).toObject()]))[0];
  const made = [await mk("Hina", 600), await mk("Imp", 1200)]; await new Promise((r) => setTimeout(r, 1500)); const toks = made.map((d) => d.object);
  out.animProbe = { tokens: toks.length, canvasReady: !!canvas.ready };
  const src = toks[0]?.document?.uuid, tg = toks[1]?.document?.uuid;
  for (const [m, cards] of [["ac_draw", ["D1", "C2", "H3"]], ["ac_triple", ["D3", "C3", "H3"]], ["ac_pair", ["D5", "C5"]], ["ac_bflush", ["D2", "C3", "H4", "S5"]]]) {
    const t0 = performance.now(); let r; const ow = console.warn; const w = []; console.warn = (...x) => { w.push(x.map((v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" ").slice(0, 200)); return ow(...x); };
    try { r = await A.play({ m, cards, faces: {} }, { sourceTokenUuid: src, targetTokenUuids: tg ? [tg] : [] }); } catch (e) { r = { err: String(e) }; }
    console.warn = ow; out.animProbe[m] = { r, ms: Math.round(performance.now() - t0), w: w.filter((x) => /Move|pseudo/.test(x)) };
  }
  await canvas.scene.deleteEmbeddedDocuments("Token", made.map((d) => d.id));
}
return out;
