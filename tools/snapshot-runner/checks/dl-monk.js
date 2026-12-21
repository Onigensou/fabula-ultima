// Monk (Low Fantasy Atlas, 2026-12-16): the migration + every Monk skill through the real FSM (Soul Beads start / tick,
// Soul Renewal, Spirit Shot hit + miss, Spiritual Fortress, Beaded Weapon + its free Attack, Clarity / Resonant Clarity /
// Crystal Clear effects). Runner only.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-monk --port 30377 \
//     --fast --eval ../snapshot-runner/checks/dl-monk.js --dump monk-out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast", rounds: 3 }, globalThis.__MONK ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { api: !!FUCompanion.api.monk, migration: {}, scenarios: {} };
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-dl-monk.js");
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const w = (n) => game.items.find((i) => i.name === n && !i.parent && (n !== "Clarity" || /monk/i.test(i.system?.props?.class ?? "")));
const NAMES = ["Soul Beads", "Clarity", "Resonant Clarity", "Soul Renewal", "Spirit Shot", "Spiritual Fortress", "Crystal Clear", "Beaded Weapon"];
{
  const r1 = await M.migrate(game, () => {});
  out.migration.first = { changes: r1.changes, summary: r1.summary.slice(0, 3000) };
  out.migration.items = Object.fromEntries(NAMES.map((n) => { const it = w(n), p = it?.system?.props ?? {};
    return [n, it ? { id: it.id, pre: p.pre_activate_effect_ref, on: p.on_activate_effect_ref, tgt: p.skill_target, avail: p.availability_formula, comp: p.companion_skills,
      rows: live(p.effect_table).map((r) => `${r.effect_label}:${r.effect_kind}`).join(","), rc: live(p.reaction_config_table).map((r) => `${r.reaction_trigger}/${r.reaction_source}/${r.reaction_passive_mode}`).join(","),
      solo: it.flags?.[NS]?.animSolo?.move ?? null } : null]; }));
  const sheet = game.actors.get("jMfWQJznfTBPUATv");
  out.migration.sheet = sheet?.items.map((i) => i.name + (live(i.system.props.effect_table).length ? "*" : "") + (i.flags?.[NS]?.animSolo ? "~" : "")).join(", ");
  out.migration.statusClarityUntouched = !game.items.get("s3nsO9JLyxAorium")?.system?.props?.companion_skills;
  const r2 = await M.migrate(game, () => {});
  out.migration.second = { changes: r2.changes, summary: r2.summary.slice(0, 600) };
  // the Clarity status linker exclusion (Monk text keeps "Clarity" plain)
  try {
    const L = await import("/modules/fabula-ultima-companion/scripts/linked-text/lt-convert.js");
    const html = "<p>Your target is Clarity and you suffer Slow.</p>";
    out.migration.ltNormal = L.convertHtml(html).html; out.migration.clarityIsTerm = !!(await import("/modules/fabula-ultima-companion/scripts/battle-director/keyword-registry.js")).lookupTerm("Clarity");
    out.migration.ltMonk = L.convertHtml(html, { notStatus: ["Clarity"] }).html;
  } catch (e) { out.migration.lt = String(e); }
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
const SL = { "Soul Beads": 1, "Clarity": 3, "Resonant Clarity": 2, "Soul Renewal": 1, "Spirit Shot": 2, "Spiritual Fortress": 3, "Crystal Clear": 1, "Beaded Weapon": 1 };
const isMe = (x, who) => String(x?.name ?? "").startsWith(who);
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    const skills = (o.skills ?? NAMES).map((n) => { const x = w(n).toObject(); delete x._id; x.system.props.level = String(SL[n] ?? 1); foundry.utils.setProperty(x, `flags.${NS}.monkTest`, true); return x; });
    await a.createEmbeddedDocuments("Item", skills);
    await a.update({ "system.props.current_mp": a.system.props.max_mp, [`flags.${NS}.monkBeads`]: { load: o.load ?? [], recips: null } });
    if (o.hpPct) for (const n of [o.who, ...(o.allies ?? [])]) { const x = pc(n); await x.update({ "system.props.current_hp": Math.round(x.system.props.max_hp * o.hpPct) }); }
    // Clarity is picked when a pair forms (12-22): the scenario's `load` becomes the auto picks, in order
    const plan = { ...(o.plan ?? {}), ...(o.load ? { clarity: o.load } : {}) };
    globalThis.__FU_MONK_TEST_PLAN = Object.keys(plan).length ? JSON.parse(JSON.stringify(plan)) : undefined;
    const ops = [], cons = [], hpLog = [], aeLog = [], probe = [];
    const h1 = Hooks.on("updateActor", (x, diff, opt) => {
      if (isMe(x, o.who) && opt?.fuMonk) { const st = x.flags?.[NS]?.monkBeads; ops.push(`${opt.fuMonk} c${st?.core} r${st?.resolve} rel${st?.released ? 1 : 0}${st?.beaded ? " B:" + st.beaded.weaponName : ""}`);
        if (opt.fuMonk === "start" && o.state) setTimeout(() => x.update({ [`flags.${NS}.monkBeads`]: { ...st, ...o.state } }), 0); }
      const p = diff?.system?.props ?? {};
      if (p.current_hp !== undefined || p.current_mp !== undefined) hpLog.push(`${x.name}#${String(x.token?.id ?? x.id).slice(-3)}:${p.current_hp !== undefined ? "hp=" + p.current_hp : ""}${p.current_mp !== undefined ? " mp=" + p.current_mp : ""}`);
    });
    const aeHook = (tag) => (e) => { if (e.flags?.[NS]?.monkAe) aeLog.push(`${tag} ${e.parent?.name}:${e.name}:${(e.changes ?? []).map((c) => c.key + "=" + c.value).join(",")}`); };
    const hA = Hooks.on("createActiveEffect", aeHook("+")), hD = Hooks.on("deleteActiveEffect", aeHook("-"));
    const hI = Hooks.on("updateItem", (it, diff) => { if (foundry.utils.hasProperty(diff, `flags.${NS}.weaponOverlay`) || foundry.utils.hasProperty(diff, `flags.${NS}.-=weaponOverlay`)) probe.push(`overlay ${it.name}: ${JSON.stringify(it.flags?.[NS]?.weaponOverlay ?? null)}`); import("/modules/fabula-ultima-companion/scripts/battle-director/snapshot.js").then((S) => { const wpn = S.resolveAttackerWeapon(it.parent); probe.push(`weapon now: check+${wpn?.checkBonus} range ${wpn?.range} kw "${wpn?.actionKeywords}"`); }).catch((e) => probe.push("weapon probe: " + e)); });
    const ow = console.warn, oe = console.error, ol = console.log;
    const keep = (t) => /monk|Monk|Soul|Bead|Spirit Shot|Fortress|Clarity/.test(t);
    console.warn = (...x) => { const t = x.map((v) => { try { return v instanceof Error ? String(v.stack ?? v).slice(0, 500) : typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" "); if (keep(t)) cons.push("W " + t.slice(0, 700)); return ow(...x); };
    console.error = (...x) => { const t = x.map(String).join(" "); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 300)); return oe(...x); };
    console.log = (...x) => { const t = x.map(String).join(" "); if (/\[FU Monk|monk_|Spiritual Fortress|Pitchfork|\[SIM\] scripted/.test(t)) cons.push(t.slice(0, 300)); return ol(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/monk|mk_|mkx|Soul|Spirit Shot|Fortress|Beaded|free_action|FREE_ACTION_WINDOW: starting|RESOLVE: free-action|deal_damage|grant|\bhit\b|miss|reduce|Reduction|availability|REFUSED|pre_activate|Attack .*applied|Pitchfork|Hina \[SIM\].*(dmg|damage)/i.test(t)) L.push(t.slice(0, 260)); } return push(...x); };
    let r = null;
    const imp = game.actors.getName("Imp");
    try { r = await sim.run({ enemies: o.imp ? [{ uuid: imp.uuid, quantity: 1 }] : [{ uuid: game.actors.getName(FOE).uuid, quantity: o.foes ?? 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? O.rounds, expectedRounds: o.rounds ?? O.rounds, guests: false,
      scripts: (o.casts ?? []).map((c) => ({ caster: a.uuid, skill: c.skill, attack: false, targets: c.targets ?? "self", once: true, ...(c.force ? { force: c.force } : {}) }))
        .concat(o.foeHits ? [{ caster: imp.uuid, skill: o.foeSkill ?? "Pitchfork", targets: [o.who], once: true, force: { hit: true } }] : []) }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
    console.warn = ow; console.error = oe; console.log = ol; Hooks.off("updateActor", h1); Hooks.off("createActiveEffect", hA); Hooks.off("deleteActiveEffect", hD); Hooks.off("updateItem", hI);
    if (lg) lg.push = push;
    res.simOk = !!r; res.ops = ops; res.cons = cons.slice(0, 60); res.hp = hpLog.slice(0, 60); res.ae = aeLog.slice(0, 40); res.probe = probe;
    res.bd = L.filter((t) => !/source filter failed/.test(t)).slice(0, 140);
    const fin = (game.actors.find((x) => isMe(x, o.who) && x.flags?.[NS]?.monkBeads?.log?.length) ?? a).flags?.[NS]?.monkBeads;
    res.end = fin ? { active: fin.active, core: fin.core, resolve: fin.resolve, beaded: fin.beaded, log: (fin.log || []).map((l) => `${l.op}${l.n != null ? ":" + l.n : ""}${l.why ? ":" + l.why : ""}${l.core != null ? " c" + l.core + "r" + l.resolve : ""}${l.gained != null ? " +" + l.gained : ""}`) } : null;
    res.leftAes = [...game.actors].flatMap((x) => x.effects.filter((e) => e.flags?.[NS]?.monkAe).map((e) => `${x.name}:${e.name}`));
    res.leftOverlay = a.items.filter((i) => i.flags?.[NS]?.weaponOverlay).map((i) => i.name);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "monkTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  delete globalThis.__FU_MONK_TEST_PLAN;
  out.scenarios[label] = res;
}
const LOAD = [{ k: "imm", v: "dazed", share: true }, { k: "res", v: "fire", share: true }, { k: "pierce", v: "ice", share: false }];
// Soul Renewal on Hina + Blanche: 3 beads (Core first) → 2 HP beads on Hina, 1 MP bead on Blanche; the next turn +2 Resolve → Clarity (Immunity Dazed) lights, shared to Blanche
await run("renewal", { who: "Hina", allies: ["Blanche"], hpPct: 0.5, load: LOAD, rounds: 3,
  plan: { renewal: { split: [{ tokenUuid: "#0", hp: 2, mp: 0 }, { tokenUuid: "#1", hp: 0, mp: 1 }] } },
  casts: [{ skill: "Soul Renewal", targets: ["Hina", "Blanche"] }] });
// Spirit Shot (SL 2): 2 HP beads at foe 1 + 1 MP bead at foe 2, a forced hit → 16 HP and 8 MP
await run("shot-hit", { who: "Hina", allies: [], rounds: 2, plan: { shot: { split: [{ tokenUuid: "#0", hp: 2, mp: 0 }, { tokenUuid: "#1", hp: 0, mp: 1 }] } },
  casts: [{ skill: "Spirit Shot", targets: "enemies", force: { crit: true } }] });
// … a fumble: the beads are spent, nothing lands
await run("shot-miss", { who: "Hina", allies: [], rounds: 2, plan: { shot: { split: [{ tokenUuid: "#0", hp: 2, mp: 0 }] } },
  casts: [{ skill: "Spirit Shot", targets: "enemies", force: { fumble: true } }] });
// … the player picks which beads go (spend panel, user 12-22): 2 Resolve beads, the 3 Core kept → log "spend:2:shot c0r2"
await run("shot-pick", { who: "Hina", allies: [], rounds: 2, state: { core: 3, resolve: 2, released: true },
  plan: { shot: { split: [{ tokenUuid: "#0", hp: 2, mp: 0 }], pick: { core: 0, resolve: 2 } } },
  casts: [{ skill: "Spirit Shot", targets: "enemies", force: { hit: true } }] });
// Spiritual Fortress (SL 3): the Imp attacks Hina; 1 bead → −6 before affinities
await run("fortress-off", { who: "Hina", allies: [], imp: true, foeHits: true, rounds: 2, skills: NAMES.filter((n) => n !== "Spiritual Fortress"), casts: [] });
await run("fortress", { who: "Hina", allies: [], imp: true, foeHits: true, rounds: 2, plan: { fortress: { split: [{ tokenUuid: "#0", n: 1 }] } }, casts: [] });
// Crystal Clear: a full Resolve string from the start → +2 on Hina, +1 on the Resonant recipients; Clarity picks lit
await run("crystal", { who: "Hina", allies: ["Blanche", "Zarg"], load: LOAD, rounds: 1, state: { core: 0, resolve: 9, released: true }, casts: [] });
// Beaded Weapon: a full string → weapon pick, overlay, −40 MP, free Attack
await run("beaded", { who: "Hina", allies: [], rounds: 2, casts: [{ skill: "Beaded Weapon", targets: "self", force: { hit: true } }] });
// Beaded Weapon refused while the string is not full (after a Spirit Shot spent beads)
await run("beaded-gate", { who: "Hina", allies: [], rounds: 1, state: { core: 1, resolve: 0, released: true }, casts: [{ skill: "Beaded Weapon", targets: "self" }] });

if (globalThis.__MONK_ANIMPROBE ?? true) {
  const A = await import("/modules/fabula-ultima-companion/scripts/monk/monk-anim.js");
  const probe = out.animProbe = { canvasReady: !!canvas?.ready };
  try {
    const mk = async (n, x) => (await canvas.scene.createEmbeddedDocuments("Token", [(await game.actors.getName(n).getTokenDocument({ x, y: 600 })).toObject()]))[0];
    const made = [await mk("Hina", 600), await mk("Blanche", 700), await mk("Imp", 1200), await mk("Imp", 1300)]; await wait(1000);
    probe.tokens = made.length;
    const [me, ally, f1, f2] = made.map((d) => d.uuid);
    const plans = [
      [{ m: "mk_renewal", n: 3, lim: 5, kinds: "ccr", split: [{ hp: 2, mp: 0 }, { hp: 0, mp: 1 }] }, [me, ally]],
      [{ m: "mk_shot", n: 3, lim: 5, kinds: "ccr", sl: 2, split: [{ hp: 2, mp: 0, hpHit: true, mpHit: false }, { hp: 0, mp: 1, hpHit: false, mpHit: true }] }, [f1, f2]],
      [{ m: "mk_fortress", n: 2, lim: 5, kinds: "cc", split: [{ n: 2 }] }, [me]],
      [{ m: "mk_beaded", n: 5, lim: 5, kinds: "ccrrr", wpn: "Sword", atk: false }, []],
    ];
    for (const [plan, tg] of plans) {
      const t0 = performance.now(); let r; const errs = []; const oe = console.error, ow = console.warn;
      console.error = (...x) => { errs.push("E " + x.map(String).join(" ").slice(0, 200)); return oe(...x); };
      console.warn = (...x) => { const t = x.map(String).join(" "); if (/Monk|monk|Move|pseudo|anim/i.test(t)) errs.push("W " + t.slice(0, 200)); return ow(...x); };
      try { r = await A.play(plan, { sourceTokenUuid: me, targetTokenUuids: tg }); } catch (e) { r = { err: String(e) }; }
      console.error = oe; console.warn = ow;
      probe[plan.m] = { r, ms: Math.round(performance.now() - t0), errs: errs.slice(0, 8) };
    }
    await canvas.scene.deleteEmbeddedDocuments("Token", made.map((d) => d.id));
  } catch (e) { probe.err = String(e?.stack ?? e).slice(0, 300); }
}
return out;
