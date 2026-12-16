// Hunter (Low Fantasy Atlas, 2026-12-16): the migration (first run + rerun) and every Hunter skill through the real FSM
// (sim battles): Set Trap -> free trap pick, all 15 traps, flying Snare Net / Fly Trap, Lock-On (+ Weak judge, re-mark,
// Unerring Focus), Track (+ Relentless Pursuit), Vital Strike / Fatal Precision, Master Trapper discount + Throw Trap,
// Soul Mirror, the store ops, the level-up tier gate, and every approved take played once. Runner only.
//   cd tools/fvtt-playwright && node ../snapshot-runner/bin/build-snapshot.mjs --profile dl-hunter --snapshot snap-hun
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hun --port 30368 \
//     --fast --eval ../snapshot-runner/checks/dl-hunter.js --dump ../snapshot-runner/snap-hun/hun-out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__HUN ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const H = FUCompanion.api.hunter;
const out = { api: !!H && !!FUCompanion.api.hunterAnim, migration: {}, scenarios: {} };
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent);
const all = (n) => [...game.items.filter((i) => i.name === n), ...game.actors.contents.flatMap((a) => a.items.filter((i) => i.name === n))];
const TRAPS = H.rules.TRAPS;

// ── migration ────────────────────────────────────────────────────────────────
if (want("migration")) {
  const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-dl-hunter.js");
  out.migration.ledgerHad = JSON.stringify(game.settings.get(NS, "appliedMigrations") ?? []).includes("dl-hunter");
  const lines1 = [], lines2 = [];
  const r1 = await M.migrate(game, (l) => lines1.push(l));
  out.migration.first = r1.summary; out.migration.firstLines = lines1.slice(0, 200);
  const r2 = await M.migrate(game, (l) => lines2.push(l));
  out.migration.second = r2.summary; out.migration.secondLines = lines2;
  const p = (i) => i.system.props;
  out.migration.traps = TRAPS.map((t) => { const c = all(t.name);
    return `${t.name}: ${c.length} copies; tags=${[...new Set(c.map((i) => p(i).skill_tags))].join("/")}; avail=${[...new Set(c.map((i) => p(i).availability_formula ?? p(i).availability ?? ""))].join("/")}; cost=${[...new Set(c.map((i) => p(i).cost))].join("/")}; anim=${[...new Set(c.map((i) => i.flags?.[NS]?.animSolo?.move))].join("/")}; tier=${[...new Set(c.map((i) => i.flags?.[NS]?.facetTier))].join("/")}; script=${c.some((i) => String(p(i).animation_script ?? "").trim()) ? "LEFT" : "none"}; img=${c.every((i) => i.img === t.icon) ? "ok" : "MISMATCH"}`; });
  out.migration.throw = all("Throw Trap").map((i) => `${i.parent?.name ?? "world"}:${p(i).skill_target}:${i.flags?.[NS]?.animSolo?.move}`);
  out.migration.master = all("Master Trapper").map((i) => `${i.parent?.name ?? "world"}:${p(i).companion_skills}`);
  out.migration.stash = (() => { const z = game.actors.getName("Zarg"); const st = z?.flags?.[NS]?.levelupStash ?? {};
    return Object.values(st).filter((v) => v && typeof v === "object").map((v) => `${v.name ?? v.item?.name ?? "?"}`).slice(0, 30); })();
  out.migration.lock = all("Lock-On").map((i) => `${i.parent?.name ?? "world"}:${p(i).cost}:${live(p(i).reaction_config_table).map((r) => r.reaction_trigger).join(",")}`);
  out.migration.track = all("Track").map((i) => `${i.parent?.name ?? "world"}:${live(p(i).reaction_config_table).map((r) => r.reaction_trigger).join(",")}`);
}

// ── store ops (GM side) + the rules ─────────────────────────────────────────
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
const giveTo = async (a, skills) => {
  const docs = skills.map(([n, sl]) => { const src = w(n); if (!src) throw new Error(`no world item ${n}`); const x = src.toObject(); delete x._id; x.system.props.level = sl; foundry.utils.setProperty(x, `flags.${NS}.hunTest`, true); return x; });
  return (await a.createEmbeddedDocuments("Item", docs)).map((d) => d.id);
};
if (want("store")) {
  const res = {};
  const z = pc("Zarg");
  const ids = await giveTo(z, [["Set Trap", 3], ["Snare Net Trap", 1], ["Master Trapper", 1], ["Track", 2], ["Relentless Pursuit", 1]]);
  await z.update({ "system.props.current_ip": 10, "system.props.current_mp": 100 });
  res.prepare = await H.store.op(z, "prepare", { key: "snare", size: 2 });   // GM: anywhere; tier 2 - 1 = 1 IP, 10 MP
  res.after = { ip: z.system.props.current_ip, mp: z.system.props.current_mp, st: H.store.readState(z), size: z.flags?.[NS]?.hunter_stored_size };
  res.unknown = await H.store.op(z, "prepare", { key: "bear", size: 1 });
  globalThis.__FU_HUNTER_TEST__ = { trackRoll: async ({ bonus }) => ({ won: true, how: `seam +${bonus}` }), answer: async () => "yes" };
  res.track = await H.store.op(z, "track", { prey: { actorId: null, name: "The Lantern Thief", img: "" } });
  res.trackState = H.store.readState(z); res.tracking = z.flags?.[NS]?.hunter_tracking; res.mpAfterTrack = z.system.props.current_mp;
  res.untrack = await H.store.op(z, "untrack", {});
  res.discard = await H.store.op(z, "discard", {});
  delete globalThis.__FU_HUNTER_TEST__;
  res.final = H.store.readState(z);
  await z.deleteEmbeddedDocuments("Item", ids.filter((id) => z.items.get(id)));
  out.scenarios.store = res;
}

// ── level-up: tiered facets ─────────────────────────────────────────────────
if (want("levelup")) {
  const res = { tries: [] };
  try {
    const L = await import("/modules/fabula-ultima-companion/scripts/levelup-system/levelup-api.js");
    const sc = game.scenes.active, prev = sc.flags?.[NS]?.oniFabula?.general?.sceneMode ?? null;
    await sc.update({ [`flags.${NS}.oniFabula.general.sceneMode`]: "title" });
    try {
      for (const who of ["Zarg", "Chiyo", "Hina", "Keren", "Blanche", "Test Caster"]) {
        const z = pc(who); if (!z) continue;
        const st = L.getState(z.uuid);
        const hc = st?.classes?.find((c) => c.key === "hunter");
        if (!hc) { res.tries.push(`${who}: no hunter in state`); continue; }
        if (!res.facets) res.facets = hc.facets.map((f) => `${f.name}:T${f.tier}`);
        const set = hc.skills.find((s) => s.name === "Set Trap");
        const bad = hc.facets.find((f) => f.tier === 5);
        const good = hc.facets.filter((f) => f.tier === 1 && !f.held).slice(0, 2);
        const sp0 = z.system.props.skill_point;
        await z.update({ "system.props.skill_point": 2 });
        const rb = await L.spendPoint({ actorUuid: z.uuid, classKey: hc.key, skillUuid: set.uuid, benefit: "ip", facetUuids: [bad.uuid] });
        res.tries.push(`${who}: bad(T5 at SL1) -> ${rb.ok ? "OK" : rb.reason}`);
        if (rb.reason === "too_many_unmastered" || rb.reason?.startsWith?.("subject") || rb.reason === "not_pc") { await z.update({ "system.props.skill_point": sp0 }); continue; }
        const rg = await L.spendPoint({ actorUuid: z.uuid, classKey: hc.key, skillUuid: set.uuid, benefit: "ip", facetUuids: good.map((f) => f.uuid) });
        res.tries.push(`${who}: good(${good.map((f) => f.name).join(" + ")}) -> ${rg.ok ? "OK" : rg.reason}`);
        res.after = z.items.filter((i) => /Trap$/.test(i.name) || i.name === "Set Trap").map((i) => `${i.name}${i.name === "Set Trap" ? " SL" + i.system.props.level : ""}`);
        res.pickerPoolAtSL2 = hc.facets.filter((f) => f.tier === 2).map((f) => f.name);
        await z.update({ "system.props.skill_point": sp0 });
        break;
      }
    } finally { await sc.update({ [`flags.${NS}.oniFabula.general.sceneMode`]: prev ?? "conflict" }); }
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios.levelup = res;
}

const short = (s) => String(s ?? "").replace(/\s*\[SIM\]/, "");
async function run(label, o) {
  if (!want(label)) return;
  const res = { err: null };
  const foeName = o.foeName ?? FOE;
  const foeA = game.actors.getName(foeName);
  const foeProps = { max_hp: foeA.system.props.max_hp, current_hp: foeA.system.props.current_hp };
  const added = []; const flagsBack = [];
  let flyAe = null;
  try {
    for (const [who, skills] of Object.entries(o.give)) {
      const a = pc(who);
      added.push([a, await giveTo(a, skills)]);
      await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_ip": o.ip ?? 30 });
    }
    if (o.mutate) await o.mutate();
    for (const [who, f] of Object.entries(o.flags ?? {})) {
      const a = pc(who); flagsBack.push([a, Object.keys(f)]);
      await a.update(Object.fromEntries(Object.entries(f).map(([k, v]) => [`flags.${NS}.${k}`, v])));
    }
    if (o.foe) await foeA.update(Object.fromEntries(Object.entries(o.foe).map(([k, v]) => [`system.props.${k}`, v])));
    if (o.crisis) {
      const id = (CONFIG.statusEffects ?? []).find((s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "crisis")?.id;
      const [c] = await foeA.createEmbeddedDocuments("ActiveEffect", [{ name: "Crisis", img: "icons/svg/blood.svg", statuses: id ? [id] : [] }]);
      flyAe = c; res.crisisId = id ?? null;
    }
    if (o.flying) {
      const id = (CONFIG.statusEffects ?? []).find((s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "flying")?.id;
      [flyAe] = await foeA.createEmbeddedDocuments("ActiveEffect", [{ name: "Flying", img: "icons/svg/wing.svg", statuses: id ? [id] : [] }]);
      res.flyingId = id ?? null;
    }
    globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ = o.accept ?? undefined;
    H.memory().log.length = 0;
    const rnd0 = CONFIG.Dice.randomUniform; if (o.maxDice) CONFIG.Dice.randomUniform = () => 0.0001;
    const turn = () => `R${game.combat?.round ?? "?"}:${short(game.combat?.combatant?.name ?? "?")}`;
    const ae = [], res4 = [], cons = [], anims = [];
    const watchAe = (e) => /Locked On|Tracked|Soul Mirror|Smoked|Jolted|Moth|Grounded|Dazed|Slow|Enraged|Poisoned|Weak\b|Shaken|Wild Reflexes/.test(e.name);
    const acts = []; const hX = Hooks.on("fu-director-action", (p) => acts.push(`${turn()} ${short(p.actorName)}: ${p.actionName ?? p.actionKind} -> ${(p.targetNames ?? []).map(short).join(", ")}`));
    const hA = Hooks.on("createActiveEffect", (e) => { if (watchAe(e)) ae.push(`${turn()} +${e.name}@${short(e.parent?.name)}`); });
    const hD = Hooks.on("deleteActiveEffect", (e) => { if (watchAe(e)) ae.push(`${turn()} -${e.name}@${short(e.parent?.name)}`); });
    const pre = new Map(); const hP = Hooks.on("preUpdateActor", (x) => pre.set(x.uuid, { ...x.system.props }));
    const hU = Hooks.on("updateActor", (x, diff) => {
      const p = diff?.system?.props ?? {}; const was = pre.get(x.uuid) ?? {};
      for (const k of ["current_hp", "current_mp", "current_ip"]) if (p[k] !== undefined && p[k] !== was[k]) res4.push(`${turn()} ${short(x.name)} ${k.replace("current_", "")} ${was[k]}→${p[k]}`);
      if (diff?.flags?.[NS]?.hunter !== undefined || diff?.flags?.[NS]?.hunter_lock !== undefined) res4.push(`${turn()} ${short(x.name)} flags ${JSON.stringify(diff.flags[NS]).slice(0, 160)}`);
    });
    const A = FUCompanion.api.hunterAnim, play0 = A.play; A.play = (plan, opts) => { anims.push(JSON.stringify(plan).slice(0, 120)); return play0(plan, opts); };
    const ow = console.warn, oe = console.error, ol = console.log;
    const fmt = (x) => x.map((v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" ");
    const keep = (t) => /dmg|Hunter|hunter|\bhn_|Trap|Lock-On|Locked On|Track|Soul Mirror|redirect|free_action|contest|Vital|Fatal|pierce/i.test(t);
    console.warn = (...x) => { const t = fmt(x); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("W " + t.slice(0, 300)); return ow(...x); };
    console.error = (...x) => { const t = fmt(x); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 300)); return oe(...x); };
    console.log = (...x) => { const t = x.map(String).join(" "); if (keep(t)) cons.push(t.slice(0, 300)); return ol(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg);
    if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (keep(t) || /adjust_accuracy|adjust_damage|adjust_cost|damage/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    // proof frames (canvas runs, __HUN.shots): each Hunter take that starts in the battle gets three frames
    let seen = 0; const shotIv = O.shots && globalThis.__runnerShot ? setInterval(() => {
      const log = H.memory().log; while (seen < log.length) { const e = log[seen++]; if (e.op !== "anim") continue;
        for (const [i, ms] of [[0, 400], [1, 1100], [2, 2000]]) setTimeout(() => { try { globalThis.__runnerShot(`hun-${label}-${e.take}-${seen}-${i}`); } catch (_) {} }, ms); } }, 100) : null;
    if (O.shots) { try { ui.sidebar?.collapse?.(); } catch (_) {} }
    let r = null;
    try {
      r = await sim.run({ enemies: [{ uuid: foeA.uuid, quantity: o.foes ?? 1 }], party: o.party.map((n) => pc(n).uuid), pace: O.pace,
        maxRounds: o.rounds ?? 2, expectedRounds: o.rounds ?? 2, guests: false, fabulaPoints: 3, scripts: o.scripts(), forceReactions: o.force ?? null });
    } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
    if (shotIv) { await wait(2500); clearInterval(shotIv); }
    CONFIG.Dice.randomUniform = rnd0; A.play = play0;
    console.warn = ow; console.error = oe; console.log = ol; if (lg) lg.push = push;
    Hooks.off("createActiveEffect", hA); Hooks.off("fu-director-action", hX); Hooks.off("deleteActiveEffect", hD); Hooks.off("preUpdateActor", hP); Hooks.off("updateActor", hU);
    res.simOk = !!r; res.rounds = r?.rounds ?? r?.summary?.rounds ?? null;
    res.ae = ae.slice(0, 80); res.res = res4.slice(0, 100); res.cons = cons.slice(0, 60); res.bd = L.slice(0, 250); res.anims = anims.slice(0, 30); res.acts = acts.slice(0, 40);
    res.hunterLog = H.memory().log.map((e) => JSON.stringify(e).slice(0, 200)).slice(0, 60);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  delete globalThis.__FU_HARNESS_ACCEPT_PASSIVES__;
  for (const [a, ids] of added) { try { await a.deleteEmbeddedDocuments("Item", ids.filter((id) => a.items.get(id))); } catch (_) {} }
  for (const [a, ks] of flagsBack) { try { await a.update(Object.fromEntries(ks.map((k) => [`flags.${NS}.-=${k}`, null]))); } catch (_) {} }
  if (flyAe) { try { await foeA.deleteEmbeddedDocuments("ActiveEffect", [flyAe.id]); } catch (_) {} }
  try { await foeA.update(Object.fromEntries(Object.entries(foeProps).map(([k, v]) => [`system.props.${k}`, v]))); } catch (_) {}
  out.scenarios[label] = res;
}
const cast = (who, skill, o = {}) => ({ caster: pc(who).uuid, skill, targets: "enemies", once: true, ...o });
const atk = (who, o = {}) => ({ caster: pc(who).uuid, skill: "Attack", attack: true, targets: "enemy", ...o });
const BIG = { max_hp: 3000, current_hp: 3000 };

// Set Trap -> the free trap pick (tag:trap) -> Tripwire
await run("set", { give: { Zarg: [["Set Trap", 1], ["Tripwire Trap", 1], ["Siren Trap", 1]] }, party: ["Zarg"], foes: 2, rounds: 1, foe: BIG,
  scripts: () => [cast("Zarg", "Set Trap", { targets: "self" }), cast("Zarg", "Tripwire Trap", { free: true })] });
// all 15 traps, cast straight (the trap items run their own chain: pre, contest, take, effects), 4 Hunters x 4 rounds
const kit = (names) => [["Set Trap", 5], ...names.map((n) => [n, 1])];
const G = { Zarg: ["Tripwire Trap", "Siren Trap", "Smoke bomb Trap", "Snare Net Trap"], Keren: ["Blinding Powder Trap", "Mocking Trap", "Poison Dart Trap", "Snap Out Trap"],
  Hina: ["Sting Thing Trap", "Bear Trap", "Moth Trap", "Fly Trap"], Blanche: ["Explosive Trap", "Venomous Cloud Trap", "Soul Mirror Trap"] };
await run("traps", { give: Object.fromEntries(Object.entries(G).map(([k, v]) => [k, kit(v)])), party: Object.keys(G), foes: 3, rounds: 4, foe: BIG,
  scripts: () => Object.entries(G).flatMap(([who, ns]) => ns.map((n) => cast(who, n))) });
// the costly ones, spread so each Hunter can pay (max IP)
await run("traps2", { give: { Zarg: kit(["Bear Trap"]), Keren: kit(["Snap Out Trap"]), Hina: kit(["Moth Trap"]), Blanche: kit(["Fly Trap"]) }, party: ["Zarg", "Keren", "Hina", "Blanche"], foes: 3, rounds: 2, foe: BIG,
  scripts: () => [cast("Zarg", "Bear Trap"), cast("Keren", "Snap Out Trap"), cast("Hina", "Moth Trap"), cast("Blanche", "Fly Trap")] });
// a flying foe and Fly Trap alone (Grounded for two rounds)
await run("flying2", { give: { Zarg: kit(["Fly Trap"]) }, party: ["Zarg"], foes: 1, rounds: 3, foe: BIG, flying: true, scripts: () => [] });
// flying foes: Snare Net (Grounded + damage) and Fly Trap (Grounded)
await run("flying", { give: { Zarg: kit(["Snare Net Trap", "Fly Trap"]) }, party: ["Zarg"], foes: 2, rounds: 2, foe: BIG, flying: true,
  scripts: () => [cast("Zarg", "Snare Net Trap"), cast("Zarg", "Fly Trap")] });
// Lock-On (+ Unerring Focus menu), Keren hits it, the lock ends at Zarg's next turn start -> Weak
await run("lock", { give: { Zarg: [["Lock-On", 1], ["Unerring Focus", 1]] }, party: ["Zarg", "Keren", "Hina", "Blanche"], foes: 1, rounds: 3, foe: BIG, maxDice: true,
  scripts: () => [cast("Zarg", "Lock-On", { targets: "enemy" }), atk("Keren"), atk("Hina"), atk("Blanche")] });
// re-mark: the marked foe falls, Lock-On moves to another
await run("relock", { give: { Zarg: [["Lock-On", 1]] }, party: ["Zarg", "Keren", "Hina"], foes: 2, rounds: 3, foe: { max_hp: 3000, current_hp: 230 }, maxDice: true,
  accept: { "Lock-On": true }, scripts: () => [cast("Zarg", "Lock-On", { targets: "enemy" }), atk("Keren"), atk("Hina")] });
// Vital Strike (+ Fatal Precision +5): the hit that puts it into Crisis
await run("vital", { give: { Zarg: [["Vital Strike", 1], ["Fatal Precision", 1]] }, party: ["Zarg"], foes: 1, rounds: 1, foe: { max_hp: 3000, current_hp: 1560 }, maxDice: true,
  scripts: () => [atk("Zarg", { once: true })] });
// the same hit without Vital Strike (baseline)
await run("vital0", { give: { Zarg: [] }, party: ["Zarg"], foes: 1, rounds: 1, foe: { max_hp: 3000, current_hp: 1560 }, maxDice: true,
  scripts: () => [atk("Zarg", { once: true })] });
// Fatal Precision pierce: the foe already in Crisis, the Attack misses -> half damage
await run("pierce", { give: { Zarg: [["Fatal Precision", 1]] }, party: ["Zarg"], foes: 1, rounds: 2, foe: { max_hp: 3000, current_hp: 1000 }, crisis: true,
  scripts: () => [atk("Zarg", { force: "miss" })] });
// Track: the prey (by name) is here -> Tracked, +SL first check, +HR+15 on the hit, then the mark ends; Relentless Pursuit offer
await run("track", { give: { Zarg: [["Track", 2], ["Relentless Pursuit", 1], ["Set Trap", 1], ["Tripwire Trap", 1]] }, party: ["Zarg"], foes: 1, rounds: 2, foe: BIG, maxDice: true,
  flags: { Zarg: { hunter: { stored: null, prey: { actorId: game.actors.getName(FOE).id, name: FOE, img: "", sl: 2, at: 1 } }, hunter_tracking: 1 } },
  accept: { "Track": true }, scripts: () => [atk("Zarg")] });
// Relentless Pursuit, the trap option (test copy: the trap option first, so the sim takes it): no check, IP only
await run("pursuit", { give: { Zarg: [["Track", 2], ["Relentless Pursuit", 1], ["Set Trap", 2], ["Snare Net Trap", 1]] }, party: ["Zarg"], foes: 1, rounds: 1, foe: BIG,
  flags: { Zarg: { hunter: { stored: null, prey: { actorId: game.actors.getName(FOE).id, name: FOE, img: "", sl: 2, at: 1 } }, hunter_tracking: 1 } },
  mutate: async () => { const t = pc("Zarg").items.find((i) => i.name === "Track" && i.flags?.[NS]?.hunTest); const tab = t.system.props.effect_table;
    const k = Object.keys(tab).find((x) => tab[x]?.effect_label === "tk_menu"); await t.update({ [`system.props.effect_table.${k}.menu_option_refs`]: "tk_p_trap, tk_p_lock, tk_p_none" });
    const st = pc("Zarg").items.find((i) => i.name === "Set Trap" && i.flags?.[NS]?.hunTest); await st.update({ "system.props.level": 2 }); },
  scripts: () => [atk("Zarg", { once: true })] });
// Master Trapper: tier 2 trap costs 1 IP less; then Throw Trap throws the stored Tripwire (size 2) for free
await run("master", { give: { Zarg: [["Set Trap", 3], ["Snare Net Trap", 1], ["Tripwire Trap", 1], ["Master Trapper", 1], ["Throw Trap", 1]] }, party: ["Zarg"], foes: 2, rounds: 2, foe: BIG, ip: 10,
  flags: { Zarg: { hunter: { stored: { key: "tripwire", size: 2, at: 1 }, prey: null }, hunter_stored_size: 2 } },
  scripts: () => [cast("Zarg", "Snare Net Trap"), cast("Zarg", "Throw Trap")] });
// Soul Mirror: an Imp caught casts its next offensive spell -> onto itself
await run("mirror", { give: { Zarg: kit(["Soul Mirror Trap"]), Imp: [["Iceberg", 1]] }, party: ["Zarg", "Keren"], foes: 1, rounds: 2, foeName: "Imp", foe: { max_hp: 3000, current_hp: 3000 },
  scripts: () => [cast("Zarg", "Soul Mirror Trap", { targets: "enemy" }), { caster: pc("Imp").uuid, skill: "Iceberg", targets: "enemy" }] });

// ── the HUD chip + card and the Party Menu page (DOM read-back) ──
if (want("ui")) {
  const res = {};
  const z = pc("Zarg");
  const ids = await giveTo(z, [["Set Trap", 3], ["Tripwire Trap", 1], ["Snare Net Trap", 1], ["Master Trapper", 1], ["Track", 2], ["Lock-On", 1]]);
  try {
    await z.update({ [`flags.${NS}.hunter`]: { stored: { key: "snare", size: 2, at: 1 }, prey: { actorId: null, name: "Owl Bear", img: "", sl: 2, at: 1 } },
      [`flags.${NS}.hunter_stored_size`]: 2, [`flags.${NS}.hunter_lock`]: { name: "Wolf A", img: null, bonus: 2, hits: 2, misses: 0 } });
    const G = await import("/modules/fabula-ultima-companion/scripts/shared/class-gauges.js");
    const plate = G.gaugesFor(z, "plate"), card = G.gaugesFor(z, "card");
    const strip = (h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); };
    res.plate = strip(plate.html); res.card = card.html.length;
    H.hud.openCard(z, { ro: false }); await wait(300);
    res.cardText = document.getElementById("fu-hunter-card")?.textContent.replace(/\s+/g, " ").trim().slice(0, 600) ?? null;
    H.hud.closeCard(); H.hud.openCard(z, { ro: true, watched: true }); await wait(200);
    res.roText = document.getElementById("fu-hunter-card")?.textContent.replace(/\s+/g, " ").trim().slice(0, 200) ?? null;
    res.roButtons = document.querySelectorAll("#fu-hunter-card [data-hn-hint]").length;
    H.hud.closeCard();
    const PM = FUCompanion.api.partyMenu;
    if (PM?.open) {
      await PM.open({ view: "class", actorId: z.id }); await wait(1500);
      res.pageTrack = [...document.querySelectorAll(".fu-cls-hunter")].map((e) => e.textContent.replace(/\s+/g, " ").trim()).join(" || ").slice(0, 900);
      try { await PM.close?.(); } catch (_) {}
    } else res.pageTrack = "no partyMenu api";
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  await z.deleteEmbeddedDocuments("Item", ids.filter((id) => z.items.get(id)));
  await z.update({ [`flags.${NS}.-=hunter`]: null, [`flags.${NS}.-=hunter_lock`]: null, [`flags.${NS}.-=hunter_stored_size`]: null });
  out.scenarios.ui = res;
}

// ── every approved take once (no gate), from real tokens ──
if (want("anims")) {
  const A = FUCompanion.api.hunterAnim;
  const sc = canvas.scene;
  const mk = async (n, x, y = 600) => (await sc.createEmbeddedDocuments("Token", [(await game.actors.getName(n).getTokenDocument({ x, y })).toObject()]))[0];
  const made = [await mk("Zarg", 600), await mk(FOE, 1200), await mk(FOE, 1300, 800)]; await wait(1000);
  const [me, f1, f2] = made.map((d) => d.uuid);
  out.animProbe = { canvasReady: !!canvas.ready, takes: Object.keys(A.TAKES ?? {}) };
  if (O.shots) { try { ui.sidebar?.collapse?.(); } catch (_) {} await wait(800); }
  const EPIC = ["hn_set", "hn_explosive", "hn_venom", "hn_mirror", "hn_bear", "hn_lockon", "hn_track"];
  const ms = ["hn_set", ...TRAPS.map((t) => t.take), "hn_lockon", "hn_track"];
  for (const m of [...new Set(ms)]) {
    const t0 = performance.now(); let r; const ws = []; const ow = console.warn, oe = console.error;
    console.warn = (...x) => { ws.push("W " + x.map(String).join(" ").slice(0, 200)); return ow(...x); };
    console.error = (...x) => { ws.push("E " + x.map(String).join(" ").slice(0, 200)); return oe(...x); };
    if (O.shots && EPIC.includes(m) && globalThis.__runnerShot) for (const [i, ms] of [[0, 700], [1, 1500], [2, 2500]]) setTimeout(() => { try { globalThis.__runnerShot(`hun-${m}-${i}`); } catch (_) {} }, ms);
    try { r = await A.play({ m, foes: [f1, f2], caught: [f1], flying: m === "hn_snare" || m === "hn_fly" ? [f2] : [], v: m === "hn_sting" ? "bolt" : undefined }, { sourceTokenUuid: me }); } catch (e) { r = { err: String(e?.stack ?? e).slice(0, 300) }; }
    console.warn = ow; console.error = oe;
    if (O.shots) await wait(EPIC.includes(m) ? 2800 : 200);
    out.animProbe[m] = { r: JSON.stringify(r)?.slice(0, 160), ms: Math.round(performance.now() - t0), w: ws.filter((x) => !/Tour|socket|pseudo/i.test(x)).slice(0, 6) };
  }
  await sc.deleteEmbeddedDocuments("Token", made.map((d) => d.id));
}
return out;
