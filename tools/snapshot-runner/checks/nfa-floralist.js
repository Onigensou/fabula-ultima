// NFA Floralist (2026-12-15): Chloromancy → the garden through the FSM (plant, turn-end Growth Clock, seed rows, bloom,
// scene clear) + the migration. Runner only.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-nfacls --port 30364 \
//     --fast --eval ../snapshot-runner/checks/nfa-floralist.js --dump out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast", rounds: 5 }, globalThis.__NFF ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {} };
for (let i = 0; i < 200 && !game.items.getName("Brambleheart"); i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-nfa-floralist.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent);
{
  const c = w("Chloromancy"), p = c?.system?.props ?? {};
  out.migration.chloro = { copies: all().filter((i) => i.name === "Chloromancy").map((i) => i.parent?.name ?? "world"), old: all().filter((i) => i.name === "Chrolomancy").length,
    type: p.skill_type, cost: p.cost, avail: p.availability_formula, pre: p.pre_activate_effect_ref, on: p.on_activate_effect_ref,
    rows: live(p.effect_table).map((r) => r.effect_label).join(","), reactions: live(p.reaction_config_table).map((r) => r.reaction_trigger).join(","),
    magiseeds: c?.effects?.filter((e) => e.name.startsWith("Magiseed: ")).length, enabled: c?.effects?.filter((e) => e.name.startsWith("Magiseed: ") && !e.disabled).length };
  const g = game.actors.getName("Floralist")?.items.getName("Graft")?.system?.props ?? {};
  out.migration.graft = { type: g.skill_type, avail: g.availability_formula, pre: g.pre_activate_effect_ref };
  out.migration.seeds = [...new Set(game.actors.getName("Floralist")?.items.filter((i) => /Narcissus|Lily|Carnation|Asphodel/.test(i.name)).map((i) => i.system.props.skill_type))];
  out.migration.narcImg = w("Arctic Narcissus")?.img?.slice(-30);
  out.migration.bramble = { copies: all().filter((i) => i.name === "Brambleheart").map((i) => i.parent?.name ?? "world"), aes: w("Brambleheart")?.effects.map((e) => e.name),
    rows: live(w("Brambleheart")?.system?.props?.effect_table).length, rc: live(w("Brambleheart")?.system?.props?.reaction_config_table).map((r) => r.reaction_trigger) };
  const ss = game.actors.getName("Darkblade")?.items.getName("Shadow Strike")?.system?.props ?? {};
  out.migration.ss = { pre: ss.pre_activate_effect_ref, on: ss.on_activate_effect_ref, rows: live(ss.effect_table).map((r) => r.effect_label).join(",") };
  const LC = await import("/modules/fabula-ultima-companion/scripts/levelup-system/levelup-choices.js");
  const rc = LC.readChoices(game.actors.getName("Floralist")?.items.getName("Chloromancy"));
  out.migration.levelChoice = rc ? { options: rc.options.length, owed: rc.owed, label: rc.spec.label } : null;
  out.migration.second = (await M.migrate(game)).slice(0, 6);
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    const d = w("Chloromancy").toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.nffTest`, true);
    for (const e of d.effects) e.disabled = !(o.seeds ?? []).some((n) => e.name === `Magiseed: ${n}`);
    const extra = (o.give ?? []).map((n) => { const x = w(n).toObject(); delete x._id; foundry.utils.setProperty(x, `flags.${NS}.nffTest`, true); return x; });
    await a.createEmbeddedDocuments("Item", [d, ...extra]);
    await a.update({ "system.props.current_mp": a.system.props.max_mp, [`flags.${NS}.garden`]: null, [`flags.${NS}.garden_t`]: 0, [`flags.${NS}.garden_seeded`]: 0 });
    const SM = sim.mode;
    const made = [], gone = [], takes = [], states = [];
    const h1 = Hooks.on("createActiveEffect", (e) => { if (/^Garden|Shaken|Slow|Dazed|Weak|Provoked|Poisoned/.test(e.name)) made.push((e.parent?.name ?? "?") + ": " + e.name); });
    const h2 = Hooks.on("deleteActiveEffect", (e) => { if (/^Garden/.test(e.name)) gone.push((e.parent?.name ?? "?") + ": " + e.name); });
    const h3 = Hooks.on("updateActor", (x, diff) => { if (x === a && diff?.flags?.[NS]?.garden !== undefined) { const g = diff.flags[NS].garden; states.push(g ? `${g.seed}:${g.t}` : "null"); } });
    const hp0 = Object.fromEntries((o.allies ?? []).concat(o.who).map((n) => [n, pc(n).system.props.current_hp]));
    const api = FUCompanion.api.nfaAnim, oplay = api.play; api.play = async (take, opts) => { takes.push(take + JSON.stringify(opts?.variant ?? {})); return { ok: true }; };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/Floralist|floralist|cl_|gf_|threw|Chloromancy|Graft/i.test(t) && !/source filter failed|PassiveCard|pushToHistory/.test(t)) L.push(t.slice(0, 220)); } return push(...x); };
    const ow = console.warn, oe = console.error, cons = [];
    console.warn = (...x) => { const t = x.map(String).join(" "); if (/Floralist|floralist/.test(t)) cons.push(t.slice(0, 240)); return ow(...x); };
    console.error = (...x) => { const t = x.map(String).join(" "); if (/Floralist|floralist/.test(t)) cons.push(t.slice(0, 240)); return oe(...x); };
    const ol = console.log; console.log = (...x) => { const t = x.map(String).join(" "); if (/\[FU Floralist\]/.test(t)) cons.push(t.slice(0, 200)); return ol(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(FOE).uuid, quantity: 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? O.rounds, expectedRounds: o.rounds ?? O.rounds, guests: false,
      scripts: [{ caster: a.uuid, skill: "Chloromancy", attack: false, targets: "self", once: true }, ...(o.scripts ?? []).map((sk) => ({ caster: a.uuid, skill: sk, attack: false, targets: "self", once: true }))] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    api.play = oplay; console.warn = ow; console.error = oe; console.log = ol;
    Hooks.off("createActiveEffect", h1); Hooks.off("deleteActiveEffect", h2); Hooks.off("updateActor", h3); if (lg) lg.push = push;
    res.simOk = !!r; res.rounds = r?.rounds ?? r?.summary?.rounds ?? null; res.made = made; res.gone = gone; res.takes = takes; res.states = states; res.log = L.slice(0, 25); res.cons = cons.slice(0, 40);
    res.hp = Object.fromEntries(Object.keys(hp0).map((n) => [n, `${hp0[n]}→${pc(n).system.props.current_hp}`]));
    res.endGarden = a.flags?.[NS]?.garden ?? null;
    res.leftAes = game.actors.contents.flatMap((x) => x.effects.filter((e) => /^Garden/.test(e.name)).map((e) => x.name + ": " + e.name));
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "nffTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  out.scenarios[label] = res;
}
await run("graft", { who: "Hina", allies: ["Blanche"], seeds: ["Remedy Lily", "Desert Dahlia"], give: ["Graft"], scripts: ["Graft"], rounds: 4 });
await run("carn", { who: "Hina", allies: ["Blanche"], seeds: ["Wrathful Carnation"], rounds: 5 });
await run("hook", { who: "Hina", allies: ["Blanche"], seeds: ["Hookleaf Nightshade"], rounds: 4 });
await run("lily", { who: "Hina", allies: ["Blanche"], seeds: ["Remedy Lily"], give: ["Tree of Life", "Battle Gardening"] });
await run("aspho", { who: "Hina", allies: ["Blanche"], seeds: ["Grave Asphodel"] });
await run("chrys", { who: "Hina", allies: ["Blanche"], seeds: ["Blazing Chrysanthemum"], rounds: 3 });
await run("dahlia", { who: "Hina", allies: ["Blanche"], seeds: ["Desert Dahlia"], rounds: 4 });
return out;
