// Slayer (Dark Fantasy Atlas, 2026-12-16): the migration + every Slayer skill through the real FSM (sim battles).
// Protective Strike (cover, one per Slayer, ticks at the Slayer's turn start, Paladin Armor hears it), Weak Point (mark
// after a ranged hit, an ally cashes it: MP, +damage, status, mark gone, cash-in take), Exploit (FP on Confirm, +SL,
// Trait pick, Villain cancel), Harvester (crit -> 1 IP, full IP -> nothing), Wildlife Expert (camp-rest reveal), and
// every approved take played once (no errors). Runner only.
//   cd tools/fvtt-playwright && node ../snapshot-runner/bin/build-snapshot.mjs --profile dl-slayer --snapshot snap-sly
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-sly --port 30367 \
//     --fast --eval ../snapshot-runner/checks/dl-slayer.js --dump ../snapshot-runner/snap-sly/sly-out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__SLY ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { api: !!FUCompanion.api.slayer && !!FUCompanion.api.slayerAnim, migration: {}, scenarios: {} };
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent);
const all = (n) => [...game.items.filter((i) => i.name === n), ...game.actors.contents.flatMap((a) => a.items.filter((i) => i.name === n))];

// ── migration ────────────────────────────────────────────────────────────────
{
  const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-dl-slayer.js");
  const lines1 = [], lines2 = [];
  const r1 = await M.migrate(game, (l) => lines1.push(l));
  out.migration.first = r1.summary; out.migration.firstLines = lines1;
  const r2 = await M.migrate(game, (l) => lines2.push(l));
  out.migration.second = r2.summary; out.migration.secondLines = lines2;
  const rc = (it) => live(it?.system?.props?.reaction_config_table).map((r) => `${r.reaction_effect_ref}@${r.reaction_trigger}/${r.reaction_passive_mode}: ${r.condition_formula ?? ""}`);
  const chain = (it, l) => live(it?.system?.props?.effect_table).find((r) => r.effect_label === l)?.chain_steps;
  out.migration.ps = all("Protective Strike").map((i) => `${i.parent?.name ?? "world"}:${i.system.props.isReaction}:${chain(i, "ps_do")}:${i.flags?.[NS]?.animSolo?.move}`);
  out.migration.psRc = rc(w("Protective Strike"));
  out.migration.guardianPs = !!game.actors.getName("Guardian")?.items.find((i) => i.name === "Protective Strike");
  out.migration.wp = all("Weak Point").map((i) => `${i.parent?.name ?? "world"}:${chain(i, "wp_do")}:${rc(i).join(" | ")}`);
  out.migration.wpAe = Object.fromEntries([...(w("Weak Point")?.effects ?? [])].map((e) => [e.name, JSON.stringify({ cue: e.flags?.[NS]?.aeCue, rider: e.flags?.[NS]?.riderCosmetic })]));
  out.migration.ex = all("Exploit").map((i) => `${i.parent?.name ?? "world"}:${chain(i, "ex_root")}:${i.flags?.[NS]?.villainCancelUp}`);
  out.migration.hv = all("Harvester").map((i) => `${i.parent?.name ?? "world"}:${chain(i, "hv_do")}`);
  out.migration.we = all("Wildlife Expert").map((i) => `${i.parent?.name ?? "world"}:${String(i.system.props.implementation_note ?? "").slice(0, 40)}`);
  out.migration.paladin = [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)].filter((i) => /Paladin Armor$/.test(i.name)).map((i) => `${i.parent?.name ?? "world"}:${[...(i.effects ?? [])].flatMap((e) => live(e.flags?.[NS]?.reactionConfig?.reaction_config_table).map((r) => r.reaction_trigger)).join(",")}`);
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
const shotDone = new Set();
if (O.shots) { try { ui.sidebar?.collapse?.(); } catch (_) {} }
const short = (s) => String(s ?? "").replace(/\s*\[SIM\]/, "");
async function run(label, o) {
  if (!want(label)) return;
  const res = { err: null };
  const foeA = game.actors.getName(FOE);
  const foeProps = { npc_rank: foeA.system.props.npc_rank, ultima_point: foeA.system.props.ultima_point, traits: foeA.system.props.traits ?? "", max_hp: foeA.system.props.max_hp, current_hp: foeA.system.props.current_hp };
  const added = [];
  try {
    for (const [who, skills] of Object.entries(o.give)) {
      const a = pc(who);
      const docs = skills.map(([n, sl]) => { const x = w(n).toObject(); delete x._id; x.system.props.level = sl; foundry.utils.setProperty(x, `flags.${NS}.slyTest`, true); return x; });
      const made = await a.createEmbeddedDocuments("Item", docs); added.push([a, made.map((d) => d.id)]);
      await a.update({ "system.props.current_mp": a.system.props.max_mp });
    }
    if (o.pre) await o.pre();
    if (o.foe) await foeA.update(Object.fromEntries(Object.entries(o.foe).map(([k, v]) => [`system.props.${k}`, v])));
    globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ = o.accept ?? undefined;
    globalThis.__FU_SLAYER_TEST = o.seam ?? undefined; globalThis.__FU_SLAYER_LOG = [];
    const rnd0 = CONFIG.Dice.randomUniform; if (o.maxDice) CONFIG.Dice.randomUniform = () => 0.0001;
    const turn = () => `R${game.combat?.round ?? "?"}:${short(game.combat?.combatant?.name ?? "?")}`;
    const ae = [], res4 = [], cons = [];
    const watchAe = (e) => /Covered|Weak Point|Dazed|Shaken|Slow|Weak\b/.test(e.name);
    const hA = Hooks.on("createActiveEffect", (e) => { if (watchAe(e)) ae.push(`${turn()} +${e.name}@${short(e.parent?.name)}${e.flags?.[NS]?.guardCoverBy ? ` by ${short(fromUuidSync(e.flags[NS].guardCoverBy)?.name ?? e.flags[NS].guardCoverBy)}` : ""}`); });
    const hD = Hooks.on("deleteActiveEffect", (e) => { if (watchAe(e)) ae.push(`${turn()} -${e.name}@${short(e.parent?.name)}`); });
    // proof frames (canvas runs, __SLY.shots): the take's own beat lands the AE / the IP, so a shot then is mid-take
    const shot = (name) => { if (!O.shots || shotDone.has(name) || !globalThis.__runnerShot) return; shotDone.add(name);
      for (const [i, ms] of [[0, 0], [1, 350], [2, 900]]) setTimeout(() => { try { globalThis.__runnerShot(`sly-${label}-${name}-${i}`); } catch (_) {} }, ms); };
    const hShot = Hooks.on("createActiveEffect", (e) => { if (e.name === "Covered") shot("protect"); if (e.name === "Weak Point") shot("weakpt"); if (e.name === "Dazed") shot("weakhit"); });
    const pre = new Map(); const hP = Hooks.on("preUpdateActor", (x) => pre.set(x.uuid, { ...x.system.props }));
    const hU = Hooks.on("updateActor", (x, diff) => {
      const p = diff?.system?.props ?? {}; const was = pre.get(x.uuid) ?? {};
      if (p.current_ip !== undefined && p.current_ip > (was.current_ip ?? 0)) shot("harvest");
      for (const k of ["current_hp", "current_mp", "current_ip", "fabula_point", "ultima_point"]) if (p[k] !== undefined && p[k] !== was[k]) res4.push(`${turn()} ${short(x.name)} ${k.replace("current_", "")} ${was[k]}→${p[k]}`);
    });
    const ow = console.warn, oe = console.error, ol = console.log;
    const fmt = (x) => x.map((v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" ");
    const keep = (t) => /Slayer|slayer|\bsly\b|sl_|Protective Strike|Weak Point|Exploit|Harvester|Paladin|creature_covers|rider-cosmetic|Covered/.test(t);
    console.warn = (...x) => { const t = fmt(x); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("W " + t.slice(0, 300)); return ow(...x); };
    console.error = (...x) => { const t = fmt(x); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 300)); return oe(...x); };
    console.log = (...x) => { const t = x.map(String).join(" "); if (keep(t)) cons.push(t.slice(0, 300)); return ol(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg);
    if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (keep(t) || /accuracy|adjust_accuracy|adjust_damage|grant|free_action/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    const hS = o.onStart ? Hooks.once("fu-director-started", () => { o.onStart().catch(() => {}); }) : null;
    let r = null;
    try {
      r = await sim.run({ enemies: [{ uuid: foeA.uuid, quantity: o.foes ?? 1 }], party: o.party.map((n) => pc(n).uuid), pace: O.pace,
        maxRounds: o.rounds ?? 2, expectedRounds: o.rounds ?? 2, guests: false, fabulaPoints: 3, scripts: o.scripts(), forceReactions: o.force ?? null });
    } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
    CONFIG.Dice.randomUniform = rnd0; if (hS) Hooks.off("fu-director-started", hS);
    console.warn = ow; console.error = oe; console.log = ol; if (lg) lg.push = push;
    Hooks.off("createActiveEffect", hA); Hooks.off("createActiveEffect", hShot); Hooks.off("deleteActiveEffect", hD); Hooks.off("preUpdateActor", hP); Hooks.off("updateActor", hU);
    res.simOk = !!r; res.ae = ae.slice(0, 60); res.res = res4.slice(0, 80); res.cons = cons.slice(0, 60); res.bd = L.slice(0, 80);
    res.slayerLog = globalThis.__FU_SLAYER_LOG;
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  delete globalThis.__FU_HARNESS_ACCEPT_PASSIVES__; delete globalThis.__FU_SLAYER_TEST;
  for (const [a, ids] of added) { try { await a.deleteEmbeddedDocuments("Item", ids.filter((id) => a.items.get(id))); } catch (_) {} }
  try { await foeA.update(Object.fromEntries(Object.entries(foeProps).map(([k, v]) => [`system.props.${k}`, v]))); } catch (_) {}
  out.scenarios[label] = res;
}
const atk = (who, o = {}) => ({ caster: pc(who).uuid, skill: "Attack", attack: true, targets: "enemy", ...o });

// Protective Strike: Blanche (Paladin Armor) hits in melee, covers Keren; round 2 again (one cover, replaced)
await run("ps", { give: { Blanche: [["Protective Strike", 1]] }, party: ["Blanche", "Keren"], maxDice: true, rounds: 2,
  accept: { "Protective Strike": true, "Paladin Armor": true }, scripts: () => [atk("Blanche")] });
// Weak Point: Zarg (bow, L50 -> Spotter Lv 40: +25) marks on his hit; Keren cashes in on her next hit
await run("wp", { give: { Zarg: [["Weak Point", 1]] }, party: ["Zarg", "Keren"], maxDice: true, rounds: 3, foe: { max_hp: 3000, current_hp: 3000 },
  accept: { "Weak Point": true }, scripts: () => [atk("Zarg", { once: true }), atk("Keren")] });
// Exploit: Keren, SL 3, single-target attack; the card pill applies (sim reactions "apply"); Trait pick = first option
await run("exploit", { give: { Keren: [["Exploit", 3]] }, party: ["Keren"], rounds: 1, foe: { max_hp: 3000, current_hp: 3000 },
  force: ["Exploit"], scripts: () => [atk("Keren", { once: true })] });
// Exploit vs a Villain with 3 UP who cancels (seam): no FP spent, UP 3 -> 1
await run("exploitVeto", { give: { Keren: [["Exploit", 3]] }, party: ["Keren"], rounds: 1, foe: { max_hp: 3000, current_hp: 3000, npc_rank: "villain", ultima_point: 3 },
  force: ["Exploit"], seam: { villainCancel: true }, scripts: () => [atk("Keren", { once: true })] });
// Harvester: Keren crits; Zarg is missing IP -> 1 IP (the pick takes the first ally offered)
await run("harvest", { give: { Keren: [["Harvester", 1]] }, party: ["Keren", "Zarg"], maxDice: true, rounds: 1, foe: { max_hp: 3000, current_hp: 3000 },
  accept: { "Harvester": true }, onStart: async () => { for (const a of game.actors.filter((x) => /^Zarg \[SIM\]/.test(x.name))) await a.update({ "system.props.current_ip": 0 }); }, scripts: () => [atk("Keren", { once: true })] });

// ── Wildlife Expert: the camp-rest hook (no camp return point here -> "no tracks"), then a pick through the dialog seam ──
if (want("wildlife")) {
  const res = {};
  const z = pc("Zarg"); const [we] = await z.createEmbeddedDocuments("Item", [Object.assign(w("Wildlife Expert").toObject(), { _id: undefined })]);
  await we.update({ "system.props.level": 2 });
  globalThis.__FU_SLAYER_LOG = [];
  Hooks.callAll("fabula.restPerformed", [z]); await wait(3500);
  res.hook = JSON.stringify(globalThis.__FU_SLAYER_LOG);
  const enc = FUCompanion.api.encyclopedia; const imp = game.actors.getName("Imp");
  const best = async (a) => { try { const pg = await enc?.getPageForActor?.(a.uuid); return pg?.flags?.[NS]?.encyclopedia?.bestResult ?? null; } catch (e) { return "err:" + e.message; } };
  res.before = await best(imp);
  globalThis.__FU_SLAYER_TEST = { wildlifePicks: ["Imp", FOE, "Nope"] };
  res.run = await FUCompanion.api.slayer.wildlife.run({ actors: [z], names: ["Imp", FOE] });
  delete globalThis.__FU_SLAYER_TEST;
  res.after = await best(imp); res.encApi = !!enc?.recordResult;
  await z.deleteEmbeddedDocuments("Item", [we.id]);
  out.scenarios.wildlife = res;
}

// Exploit vs a studied Villain with Traits (Wildlife just set its Encyclopedia to Details): the pick lists its Traits
await run("exploitTraits", { give: { Keren: [["Exploit", 3]] }, party: ["Keren"], rounds: 1, foe: { max_hp: 3000, current_hp: 3000, npc_rank: "elite", ultima_point: 0, traits: "Armored, Sluggish" },
  force: ["Exploit"], scripts: () => [atk("Keren", { once: true })] });

// ── every approved take once (no gate), from real tokens ──
if (want("anims")) {
  const A = FUCompanion.api.slayerAnim;
  const sc = canvas.scene;
  const mk = async (n, x, y = 600) => (await sc.createEmbeddedDocuments("Token", [(await game.actors.getName(n).getTokenDocument({ x, y })).toObject()]))[0];
  const made = [await mk("Zarg", 600), await mk("Keren", 600, 800), await mk(FOE, 1200)]; await wait(1000);
  const [me, ally, foe] = made.map((d) => d.uuid);
  out.animProbe = { canvasReady: !!canvas.ready };
  for (const m of ["sl_protect", "sl_weakpt", "sl_weakhit", "sl_exploit", "sl_harvest"]) {
    const t0 = performance.now(); let r; const ws = []; const ow = console.warn, oe = console.error;
    console.warn = (...x) => { ws.push("W " + x.map(String).join(" ").slice(0, 200)); return ow(...x); };
    console.error = (...x) => { ws.push("E " + x.map(String).join(" ").slice(0, 200)); return oe(...x); };
    try { r = await A.play({ m, foes: m === "sl_protect" ? [] : [foe], allies: [ally], st: "dazed" }, { sourceTokenUuid: me }); } catch (e) { r = { err: String(e?.stack ?? e).slice(0, 300) }; }
    console.warn = ow; console.error = oe;
    out.animProbe[m] = { r: JSON.stringify(r)?.slice(0, 200), ms: Math.round(performance.now() - t0), w: ws.filter((x) => !/Tour|socket|pseudo/i.test(x)).slice(0, 6) };
  }
  await sc.deleteEmbeddedDocuments("Token", made.map((d) => d.id));
}
return out;
