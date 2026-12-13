// Reaper class (feat/reaper): the migration on real documents + the main rules through the REAL battle FSM. Runner only.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-reaper --port 30330 --code feat/reaper --eval <this> --dump <out>
// snap-reaper = runner.reaper.json (Training Ground, the party, the Reaper class sheet, Dark Soul).
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /set_resource|shield|chain|Reaper|reaper|rt_|ts_|cr_|se_|bd_|kp_|ga_|cl_|sc_|hv_|st_|rp_|sh_|ce_|cv_|rq_|Collected Soul|Lost Soul|free_action|consume_charge|scripted|Doomed|Frightened|Cross Reaping|Harvest/;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 1500) out.lines.push(l + " " + s.slice(0, 300)); if (l === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
globalThis.__FU_HARNESS_HEADLESS__ = true;

// ── 1. data
const mig = await import(`/modules/${NS}/data-migrations/2026-12-14-reaper.js`);
const m1 = await mig.migrate(game, () => {}), m2 = await mig.migrate(game, () => {});
out.mig = [m1.summary.slice(0, 4000), m2.summary.slice(0, 400)];
ok("migration idempotent", !/(^|\| )[+~] /.test(m2.summary), m2.summary);
const rows = (it) => Object.values(it?.system?.props?.effect_table ?? {}).length, rcs = (it) => Object.values(it?.system?.props?.reaction_config_table ?? {}).length;
const M = { rite: "uVzENlp8IxhPNE75", temper: "ueXM3rkOpzD5hBKq", cross: "wrPDxj4nxYTw0qvc", eater: "1qZYQN596w9F4YtT", beyond: "5SjSymHIxL2Ry6tM", keeper: "ToGH9jvk799CBOiG",
  gallow: "RWlKlX7OxbhvhKra", scythe: "4Zej9Ip5Sjjp3zUu", cleaver: "TC9KKOXUiy2ZNs9x", harvest: "EEoOIG5jz2C5nvrU", strike: "f5oj8XMGXDUBboFP", rip: "moGoIJrb4sZYgvJi",
  shadow: "AbKdrta42H98h5ES", corpse: "6pz9dnHgIYwPvJxW", convert: "fRGcZSraJ5IznPgU", requiem: "MPC3YFZXWrQKthVr" };
const masters = Object.fromEntries(Object.entries(M).map(([k, id]) => [k, game.items.get(id)]));
out.masters = Object.fromEntries(Object.entries(masters).map(([k, it]) => [k, it ? { rows: rows(it), rc: rcs(it), anim: it.flags?.[NS]?.animSolo ?? null, cost: it.system.props.cost, tags: it.system.props.skill_tags } : null]));
ok("every master authored", Object.entries(masters).every(([k, it]) => it && (rows(it) > 0 || k === "trail")), out.masters);
ok("Rite carries the Collected Soul template", !!masters.rite?.effects.getName("Collected Soul"));
ok("Beyond Death: template + class fixed", !!masters.beyond?.effects.getName("Beyond Death") && masters.beyond.system.props.class === "Reaper");
ok("Keeper max_level 3", Number(masters.keeper?.system.props.max_level) === 3);
ok("check bonuses reset", ["harvest", "rip", "shadow"].every((k) => String(masters[k].system.props.check_bonus) === "0"));
const lost = game.actors.get("RprLostSoulAct01");
ok("Lost Soul actor", !!lost && lost.system.props.species === "UNDEAD" && lost.getFlag(NS, "noSideWipe") === true && lost.items.size === 0, lost?.system?.props?.max_hp);
ok("4 journals", ["RprCollSoulKwd01", "RprDirgeKwd00001", "RprBeyondDthKw01", "RprLostSoulKwd01"].every((id) => game.journal.get(id)));
const cls = game.actors.getName("Reaper");
out.classSheet = cls ? cls.items.map((i) => `${i.name}: ${rows(i)}/${rcs(i)}`) : null;
ok("class sheet copies authored", cls && cls.items.filter((i) => /Reaper/i.test(i.system.props.class ?? "") || i.getFlag(NS, "reaper")).every((i) => rows(i) > 0 || i.name === "Trail of Death"), out.classSheet);
const zarg0 = game.actors.getName("Zarg"), zcr = zarg0.items.getName("Cross Reaping");
ok("Zarg's Cross Reaping: rows, level kept, no heroic text", zcr && rows(zcr) > 0 && String(zcr.system.props.level) === "2" && !zcr.system.props.heroic_requirement, zcr && { lv: zcr.system.props.level, rows: rows(zcr) });
const anims = await import(`/modules/${NS}/scripts/reaper/reaper-anims.js`);
ok("anim script ships 15 variants", anims.VARIANTS.length === 15 && anims.REAPER_SCRIPT.length > 50000);
const at = await import(`/modules/${NS}/scripts/battle-director/attack-takeover.js`);
const sp = await at.soloSpec(masters.harvest, null);
ok("soloSpec reaper → harvest", sp?.variant === "harvest" && sp.script === anims.REAPER_SCRIPT);
const da = await import(`/modules/${NS}/scripts/battle-director/director-animation.js`);
const turnSpec = await da.resolveAnimationSpec({ skillUuid: masters.harvest.uuid }, { allowDefault: true });
ok("turn path plays the move", turnSpec.hasScript && turnSpec.variant === "harvest");
const noneSpec = await da.resolveAnimationSpec({ skillUuid: masters.gallow.uuid }, { allowDefault: true });
ok("Gallow's own action plays nothing (the free attack does)", !noneSpec.hasScript);

// ── 2. a Reaper kit on the bench caster (no other free actions in the way)
const zarg = game.actors.getName("Test Caster");
const give = async (k) => { const m = masters[k]; const have = zarg.items.find((i) => i.name === m.name); if (have) return have; const d = m.toObject(); delete d._id; d.system.uniqueId = m.id; const [it] = await zarg.createEmbeddedDocuments("Item", [d]); return it; };
for (const k of ["rite", "eater", "harvest", "convert", "scythe", "gallow"]) await give(k);
const souls = async (n) => {
  const cur = zarg.effects.find((e) => e.name === "Collected Soul");
  if (cur) { await cur.update({ [`flags.${NS}.charges`]: n }); return; }
  const tpl = masters.rite.effects.getName("Collected Soul").toObject(); delete tpl._id; tpl.flags[NS].charges = n; tpl.origin = zarg.uuid;
  await zarg.createEmbeddedDocuments("ActiveEffect", [tpl]);
};
const soulCount = () => Number(zarg.effects.find((e) => e.name === "Collected Soul")?.getFlag(NS, "charges") ?? -1);
const dummy = game.actors.getName("Test Target Enemy");
const fight = async (label, { script, enemies = 1, hp = null, setup = null, rounds = 1 }) => {
  if (setup) await setup();
  const aes = [], res0 = [];
  const h1 = Hooks.on("createActiveEffect", (e) => aes.push(`+${e.parent?.name}: ${e.name}`));
  const h2 = Hooks.on("updateActor", (a, c) => { const p = c.system?.props; if (p && (p.current_hp !== undefined || p.current_mp !== undefined || p.shield_value !== undefined)) res0.push(`${a.name} hp=${p.current_hp ?? "-"} mp=${p.current_mp ?? "-"} sh=${p.shield_value ?? "-"}`); });
  const h3 = Hooks.on("updateActiveEffect", (e, c) => { if (foundry.utils.hasProperty(c, `flags.${NS}.charges`)) aes.push(`~${e.parent?.name}: ${e.name} → ${c.flags[NS].charges}`); });
  const from = out.lines.length; let res = null, err = null;
  const oldHp = dummy.system.props.current_hp;
  if (hp != null) await dummy.update({ "system.props.current_hp": hp });
  try {
    res = await Promise.race([FUCompanion.api.experimental.sim.run({
      enemies: [{ uuid: dummy.uuid, quantity: enemies }], party: [zarg.uuid], maxRounds: rounds, reactions: "apply", guests: false, startingZp: 0, pace: "fast", scripts: [script],
    }), wait(150000).then(() => "TIMEOUT")]);
  } catch (e) { err = String(e?.stack ?? e).slice(0, 800); }
  Hooks.off("createActiveEffect", h1); Hooks.off("updateActor", h2); Hooks.off("updateActiveEffect", h3);
  if (hp != null) await dummy.update({ "system.props.current_hp": oldHp });
  out[label] = { err, res: res === "TIMEOUT" ? "TIMEOUT" : { outcome: res?.outcome ?? null, rounds: res?.rounds ?? null }, aes: aes.slice(0, 60), res: res0.slice(0, 40),
    lines: out.lines.slice(from).filter((l) => /set_resource|chain|rt_|cr_|se_|hv_|cv_|sc_|ga_|kp_|scripted|Collected Soul|collected_soul|consume_charge|Lost Soul|free_action|bounced|abort|Doomed|shield|Harvest|Gallow|Conversion|Scythe/.test(l)).slice(0, 80) };
  return out[label];
};

// A. Soul Conversion: 3 Souls → Shield
const fA = await fight("convert", { setup: () => souls(5), script: { caster: zarg.uuid, skill: "Soul Conversion", targets: "self", once: true } });
ok("convert: fight ran", !fA.err && fA.res !== "TIMEOUT", fA.err ?? fA.res);
ok("convert: Shield set", fA.res.some((r) => /sh=(4|5|6|9)\d/.test(r)), fA.res);
ok("convert: 3 Souls paid", fA.aes.some((a) => /Collected Soul → 2/.test(a)), fA.aes);
// B. Harvest Moon kills a 1-HP dummy: Rite +1, Harvest +2, Soul Eater MP
const fB = await fight("harvest", { setup: () => souls(2), hp: 12, enemies: 1, script: { caster: zarg.uuid, skill: "Harvest Moon", targets: "enemy", once: true, force: "hit" } });
ok("harvest: fight ran", !fB.err && fB.res !== "TIMEOUT", fB.err ?? fB.res);
ok("harvest: paid 1, a kill fills 1 + 2", fB.lines.some((l) => /consume_charge|collected_soul/i.test(l)) && fB.lines.some((l) => /hv_soul_add|add 2/.test(l)), fB.lines);
// C. Reaper's Scythe: Doomed on the target
const fC = await fight("scythe", { setup: () => souls(3), script: { caster: zarg.uuid, skill: "Reaper's Scythe", targets: "enemy", once: true } });
ok("scythe: Doomed applied", fC.aes.some((a) => /Doomed/.test(a)), fC.aes);
// D. Executioner's Gallow: the free attack runs
const fD = await fight("gallow", { setup: () => souls(2), script: { caster: zarg.uuid, skill: "Executioner's Gallow", targets: "self", once: true, force: "hit" } });
ok("gallow: Souls paid + a free attack", fD.aes.some((a) => /Collected Soul → 0/.test(a)) && fD.lines.some((l) => /free/i.test(l)), { aes: fD.aes, lines: fD.lines.slice(0, 30) });
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.warn = oW; console.error = oE;
out.lines = out.lines.slice(0, 300); out.errors = [...new Set(out.errors)].slice(0, 25);
return out;
