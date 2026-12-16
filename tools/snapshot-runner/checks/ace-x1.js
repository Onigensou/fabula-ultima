// Ace of Cards extras (2026-12-16): Trap Card ask / Auto / Off, High or Low from Check Requester checks + contests,
// Double or Nothing on a Clock check (Objective: Clock Interaction). Runner only.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-ace --port 30366 \
//     --fast --eval ../snapshot-runner/checks/ace-x1.js --dump acex-out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast", rounds: 3 }, globalThis.__ACE ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { api: !!FUCompanion.api.ace, migration: {}, scenarios: {} };
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-ace-extras.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent);
const trapModes = () => all().filter((i) => i.name === "Trap Card").map((i) => (i.parent?.name ?? "world") + ":" + live(i.system.props.reaction_config_table).map((r) => r.reaction_passive_mode).join("/"));
{
  out.migration.before = trapModes();
  out.migration.first = (await M.migrate(game, () => {})).summary;
  out.migration.after = trapModes();
  out.migration.notes = ["Trap Card", "High or Low", "Double or Nothing"].map((n) => n + ":" + all().filter((i) => i.name === n).every((i) => i.system.props.implementation_note === M.NOTES[n]));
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
    const made = await a.createEmbeddedDocuments("Item", docs);
    if (o.trapMode) { const t = made.find((i) => i.name === "Trap Card"); const rc = foundry.utils.deepClone(t.system.props.reaction_config_table); for (const k of Object.keys(rc)) if (rc[k]?.reaction_effect_ref === "ac_trap") rc[k].reaction_passive_mode = o.trapMode; await t.update({ "system.props.reaction_config_table": rc }); }
    let clock = null; if (o.clock) { const C = FUCompanion.api.clocks; clock = await C.create(C.preset.progress({ name: "Ace Test Clock", sections: 12, lifecycle: C.LIFECYCLE.COMBAT, requiresAction: true, check: { attrA: "INS", attrB: "WLP", dl: 10, hiddenDl: false } })); res.clockId = clock?.id; }
    await a.update({ "system.props.current_mp": a.system.props.max_mp, [`flags.${NS}.aceDeck`]: null });
    if (o.hpPct) await a.update({ "system.props.current_hp": Math.round(a.system.props.max_hp * o.hpPct) });
    globalThis.__FU_ACE_TEST_MODE = o.testMode ?? undefined; const rnd0 = CONFIG.Dice.randomUniform; if (o.maxDice) { let di = 0; CONFIG.Dice.randomUniform = o.maxDice === "plain" ? () => (di++ % 2 ? 0.05 : 0.3) : () => (o.maxDice === "fumble" ? 0.999 : 0.0001); }
    if (o.foe) await foeA.update(Object.fromEntries(Object.entries(o.foe).map(([k, v]) => [`system.props.${k}`, v])));
    const ops = [], cons = [], hpLog = []; const probe = [];
    const h0 = Hooks.on("fu-director-started", () => { probe.push("started:" + (game.combat?.combatants?.contents ?? []).map((c) => `${c.actor?.name}:${!!FUCompanion.api.ace.isAce(c.actor)}`).join(",") + " gm=" + game.user.isGM + " active=" + (game.users.activeGM?.id === game.user.id)); });
    const hz = Hooks.on("fu-director-stopped", () => { probe.push("stopped"); if (clock) res.clockEnd = FUCompanion.api.clocks.get(clock.id)?.value ?? "gone"; });
    const hInj = o.inject ? Hooks.on("fu-director-started", () => setTimeout(() => { const d = FUCompanion.api.experimental.battleDirector.getActiveDirector(); const c = (d?.dCombat?.combatants ?? []).find((x) => String(x.actorDoc?.name ?? x.tokenDoc?.name).startsWith(o.who)); const u = c?.actorDoc?.uuid; probe.push("inject:" + o.inject + ":" + !!u); if (!u) return; if (o.inject === "check") Hooks.callAll("oni:checkResolved", { sessionId: "t1", results: [{ slotId: "s1", actorUuid: u, isCrit: true, isFumble: false, total: 14 }] }); else Hooks.callAll("oni:contestResolved", { sides: [{ index: 0, actorUuid: u, isCrit: false, isFumble: true, total: 2 }] }); }, 4000)) : null;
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
    console.log = (...x) => { const t = x.map(String).join(" "); if (/\[FU Ace\]|damage-reaction|Double or Nothing|Test Target Enemy|Clock|clock_advance/.test(t)) cons.push(t.slice(0, 300)); return ol(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/Test Target Enemy|acx|ignore|halv|affin|ace_|Trap Card|Vanguard|High or Low|creature_finishes|Double or Nothing|Magic Pair|free_action|damage-reaction|holDraw|ac_duel|RESOLVE|\bhit\b|miss|struck|apply-damage|Electro|RESOLVE: free-action|grant|Attack .*applied|deal_damage|acx|FREE_ACTION_WINDOW: starting|Imp.*(damage|HP)|clock_advance|Objective/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: o.imp ? [{ uuid: game.actors.getName("Imp").uuid, quantity: 2 }] : [{ uuid: foeA.uuid, quantity: 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? O.rounds, expectedRounds: o.rounds ?? O.rounds, guests: false,
      scripts: (o.casts ?? ["Magic Cards", "Magic Cards"]).map((sk) => ({ caster: a.uuid, skill: sk, attack: false, targets: "self", once: true })).concat(o.objective ? [{ caster: a.uuid, skill: "Objective", objective: o.objective, once: true }] : []).concat(o.foeHits ? [{ caster: game.actors.getName("Imp").uuid, skill: "Pitchfork", targets: ["Hina"] }] : []) }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    CONFIG.Dice.randomUniform = rnd0; delete globalThis.__FU_ACE_TEST_MODE;
    console.warn = ow; console.error = oe; console.log = ol; Hooks.off("updateActor", h1); Hooks.off("preUpdateActor", h1p); Hooks.off("fu-director-started", h0); Hooks.off("fu-director-stopped", hz); if (hInj) Hooks.off("fu-director-started", hInj); res.probe = probe; if (lg) lg.push = push; res.bd = L.filter((t) => !/source filter failed/.test(t)).slice(0, 120);
    res.simOk = !!r; res.ops = ops; res.cons = cons.slice(0, 50); res.hp = hpLog.slice(0, 40);
    res.endDeck = (() => { const s = (game.actors.find((x) => String(x.name).startsWith(o.who) && x.flags?.[NS]?.aceDeck?.log?.length) ?? a).flags?.[NS]?.aceDeck; return s ? { active: s.active, hand: s.hand?.length, log: (s.log || []).map((l) => `${l.op}${l.set ? ":" + l.set : ""}${l.sprung !== undefined ? ":" + l.sprung : ""}${l.blocks !== undefined ? ":" + l.blocks : ""}`) } : null; })();
    res.riteAes = aeLog; Hooks.off("createActiveEffect", hA); Hooks.off("updateActiveEffect", hU); Hooks.off("deleteActiveEffect", hD);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "aceTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  try { await foeA.update(Object.fromEntries(Object.entries(foeProps).map(([k, v]) => [`system.props.${k}`, v]))); } catch (_) {}
  delete globalThis.__FU_ACE_TEST_PLAN;
  out.scenarios[label] = res;
}
await run("trapAsk", { who: "Hina", allies: [], imp: true, hand: ["D1", "C2", "H3", "S4", "D5"], trap: "D", casts: [], rounds: 3 });
await run("trapAuto", { who: "Hina", allies: [], imp: true, trapMode: "on", hand: ["D1", "C2", "H3", "S4", "D5"], trap: "D", casts: [], rounds: 3 });
await run("trapOff", { who: "Hina", allies: [], imp: true, trapMode: "off", hand: ["D1", "C2", "H3", "S4", "D5"], trap: "D", casts: [], rounds: 3 });
await run("holCheck", { who: "Hina", allies: [], imp: true, inject: "check", hand: ["D1", "C2", "H3", "S4", "D6"], testMode: { hol: { draw: true } }, casts: [], rounds: 2 });
await run("holContest", { who: "Hina", allies: [], imp: true, inject: "contest", hand: ["D1", "C2", "H3", "S4", "D6"], testMode: { hol: { draw: true } }, casts: [], rounds: 2 });
await run("donClockCrit", { who: "Hina", allies: [], clock: true, objective: "clock", don: true, maxDice: true, hand: ["D1", "C2", "H3", "S4", "D6"], casts: [], rounds: 2 });
await run("donClockPlain", { who: "Hina", allies: [], clock: true, objective: "clock", don: true, maxDice: "plain", hand: ["D1", "C2", "H3", "S4", "D6"], casts: [], rounds: 2 });
await run("clockNoDon", { who: "Hina", allies: [], clock: true, objective: "clock", maxDice: true, hand: ["D1", "C2", "H3", "S4", "D6"], casts: [], rounds: 2 });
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
