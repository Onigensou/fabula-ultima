// Tailor wave 1 — migration + Model link + Measured + rider + Life Thread + Down to Size + Extra Spindle expiry. Runner only.
//   cd tools/fvtt-playwright; FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tailor --port 30331 --eval ../snapshot-runner/checks/tailor-w1.js --dump ../snapshot-runner/results/tailor-w1.json
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /lose_resource|Shared|reaction|scripted|Imp|Pitchfork|tailor|Tailor|Life Thread|life_thread|Measured|TAILOR|tl_|sa_|Model/;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 600) out.lines.push(l + " " + s.slice(0, 300)); if (l === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
try { 
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);

// ── 1. migration (twice: idempotent)
const mig = await import(`/modules/${NS}/data-migrations/2026-12-18-tailor.js`);
const r1 = await mig.migrate(game, () => {});
const r2 = await mig.migrate(game, () => {});
out.mig = { first: r1, second: r2 };
ok("migration: no errors (the boot already ran it)", !r1.some((l) => l.startsWith("!")), r1);
ok("migration: rerun writes nothing", r2.length === 0, r2);
const cls = game.actors.get("xFvYvNVewhgbS1I2");
const lf = Object.values(cls.system.props.class_skill).find((r) => r.name === "Looking Fabulous!");
ok("class sheet: Looking Fabulous! max SL 3", Number(lf?.skill_maxLevel) === 3, lf?.skill_maxLevel);
ok("Marionette template actor", !!game.actors.get("TlrMarionette001"), null);
ok("keyword journals", ["TailorModelKw001", "TailorMeasureK01", "TailorStyleKw001"].every((id) => game.journal.get(id)), null);
const migR2 = await import(`/modules/${NS}/data-migrations/2026-12-18-tailor-r2.js`);
const q1 = await migR2.migrate(game, () => {}); const q2 = await migR2.migrate(game, () => {});
out.migR2 = { first: q1, second: q2 };
ok("r2 migration: no errors, rerun writes nothing", !q1.some((l) => l.startsWith("!")) && q2.length === 0, out.migR2);
const champ = (t) => /Champion-rank/.test(String(t ?? ""));
ok("r2: Down to Size has no Champion line (world + class sheet)", !game.items.filter((i) => i.name === "Down to Size").some((i) => champ(i.system.props.description)) && !Object.values(cls.system.props.class_skill).some((r) => champ(r.skill_description)) && !cls.items.filter((i) => i.name === "Down to Size").some((i) => champ(i.system.props.description)), null);
const tm = game.items.get("JhMVPxtGjw93WzS3");
ok("Taking Measurement text = approved", /As an <strong>【🥋 Equipment】<\/strong> action/.test(tm.system.props.description), tm.system.props.description.slice(0, 120));

// ── 2. give Hina the Tailor skills (from the class sheet copies) + the Model link
const T = FUCompanion.api.tailor;
const hina = game.actors.getName("Hina"), zarg = game.actors.getName("Zarg");
const SL = { "Taking Measurement": 4, "Shared Attribution": 5, "Our Bond Is Unbreakable": 2, "Looking Fabulous!": 3, "Down to Size": 1, "Extra Spindle": 1 };
for (const [n, lv] of Object.entries(SL)) {
  if (hina.items.getName(n)) continue;
  const src = cls.items.getName(n).toObject(); delete src._id; src.system.props.level = lv;
  await hina.createEmbeddedDocuments("Item", [src]);
}
await hina.update({ "system.props.current_ip": 8, "system.props.current_mp": Math.max(80, Number(hina.system.props.current_mp) || 0) });
await wait(300);
const set = await T.setModel(hina, zarg);
await wait(300);
ok("setModel ok", set?.ok, set);
ok("Model AE on Zarg", !!zarg.effects.find((e) => e.name === "Model" && e.flags?.[NS]?.tailorModel?.tailorUuid === hina.uuid), zarg.effects.map((e) => e.name));
ok("Tailor AE on Hina", !!hina.effects.find((e) => e.name === "Tailor"), hina.effects.map((e) => e.name));
ok("modelOf(Hina) = Zarg", T.modelOf(hina)?.uuid === zarg.uuid, T.modelOf(hina)?.name);
out.rider = T.riderParts(hina);
ok("rider parts: SL 4 + bond + Our Bond 2 + level line", out.rider?.total >= 6, out.rider);
out.style = { hina: T.styleOf(hina), fab: T.rules.fabOf(hina), fabZarg: T.rules.fabOf(zarg) };

// ── 3. battle: dummy hits Hina/Zarg (Life Thread asked → applied), then Hina + Zarg hit the dummy (rider)
await T.clearModel(hina); await wait(300);
for (const who of [hina, zarg]) { const ids = who.items.filter((i) => /Magic Mirror|^Protect$|Cover/.test(i.name)).map((i) => i.id); if (ids.length) await who.deleteEmbeddedDocuments("Item", ids); }
const impD = game.actors.getName("Imp").toObject(); delete impD._id; impD.name = "Tough Imp"; impD.system.props.max_hp = 3000; impD.system.props.current_hp = 3000;
const dummy = await Actor.create(impD);
for (const id of ["eMFnmNlwEks944Vk", "C6FXZJQz0HqM6ASo"]) { const src = game.items.get(id)?.toObject(); if (src) { delete src._id; await dummy.createEmbeddedDocuments("Item", [src]); } }
out.impItems = dummy.items.map((i) => i.name);
const bd = FUCompanion.api.experimental.battleDirector;
const ars = [], seen = new Set(), aes = [], hp = [];
const idx = new Map();
const iv = setInterval(() => {
  const ar = bd.getActiveDirector?.()?.ctx?.actionResult;
  if (!ar || !(ar.perTargetResults?.length)) return;
  if (!idx.has(ar)) { idx.set(ar, ars.length); ars.push(null); }
  ars[idx.get(ar)] = ({ by: ar.attacker?.name, skill: ar.skillName ?? ar.weapon?.name,
    rows: (ar.perTargetResults ?? []).map((r) => ({ name: r.name, hit: r.hit, damage: r.damage, affinity: r.affinity,
      parts: (r.reactionParts ?? r.damageModParts ?? r.parts ?? []).map?.((p) => `${p.source ?? p.label}:${p.amount ?? ""}`) })) });
}, 20);
const h1 = Hooks.on("createActiveEffect", (e) => aes.push(`+${e.parent?.name}:${e.name}`));
const h2 = Hooks.on("deleteActiveEffect", (e) => aes.push(`-${e.parent?.name}:${e.name}`));
const marks = []; const h4 = Hooks.on("updateActiveEffect", (e, c) => { if (foundry.utils.getProperty(c, `flags.${NS}.tailorMark.riderShown`)) marks.push(`${e.parent?.name}:${e.name}`); });
const h3 = Hooks.on("updateActor", (a, c) => { const p = c.system?.props; if (p && (p.current_hp !== undefined || p.current_ip !== undefined || p.current_mp !== undefined)) hp.push(`${a.name} hp=${p.current_hp ?? "-"} ip=${p.current_ip ?? "-"} mp=${p.current_mp ?? "-"}`); });
let res = null;
try { 
  res = await Promise.race([FUCompanion.api.experimental.sim.run({
    enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [hina.uuid, zarg.uuid], maxRounds: 4, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
    scripts: [
      { caster: hina.uuid, skill: "Taking Measurement", targets: "other-allies", once: true },
      { caster: dummy.uuid, skill: "Fire Bolt", targets: ["Hina [SIM]"], once: true, force: { hit: true } },
      { caster: dummy.uuid, skill: "Fire Bolt", targets: ["Hina [SIM]"], once: true, force: { hit: true } },
      { caster: dummy.uuid, skill: "Fire Bolt", targets: ["Hina [SIM]"], once: true, force: { hit: true } },
      { caster: hina.uuid, skill: "Attack", attack: true, targets: "enemy", once: true, force: { hit: true } },
      { caster: zarg.uuid, skill: "Attack", attack: true, targets: "enemy", once: true, force: { hit: true } },
      { caster: hina.uuid, skill: "Down to Size", targets: "enemy", once: true },
      { caster: zarg.uuid, skill: "Attack", attack: true, targets: "enemy", once: true, force: { hit: true } },
    ],
  }), wait(200000).then(() => "TIMEOUT")]);
} catch (e) { out.simError = String(e?.stack ?? e).slice(0, 800); }
ars.splice(0, ars.length, ...ars.filter(Boolean)); clearInterval(iv); Hooks.off("createActiveEffect", h1); Hooks.off("deleteActiveEffect", h2); Hooks.off("updateActor", h3); Hooks.off("updateActiveEffect", h4);
out.fight = { outcome: res === "TIMEOUT" ? "TIMEOUT" : (res?.outcome ?? null), rounds: res?.rounds ?? null, ars, aes: aes.slice(0, 80), hp: hp.slice(0, 80) };
ok("sim ran", res && res !== "TIMEOUT" && !out.simError, out.simError ?? res);
ok("Measured mark on the dummy", aes.some((a) => /:Measured$/.test(a)), aes.filter((a) => /Measured/.test(a)));
const onPair = ars.filter((a) => a.rows.some((r) => r.name.startsWith("Hina")) && a.rows.some((r) => r.name.startsWith("Zarg")));
ok("Life Thread: an enemy hit landed on BOTH Hina and Zarg", onPair.length > 0, ars.filter((a) => !/^(Hina|Zarg)/.test(a.by)));
const byPair = ars.filter((a) => /^(Hina|Zarg)/.test(a.by) && a.rows.some((r) => r.parts?.some((p) => /TAILOR|Taking|rider|tl_rider|Measure/i.test(p))));
ok("rider fires on a Hina/Zarg hit vs the Measured foe", byPair.length > 0 || out.lines.some((l) => (l.includes("→ card (background): on-hit bonus") && /"(Model|Tailor)"/.test(l))), ars.filter((a) => /^(Hina|Zarg)/.test(a.by)));
ok("rider cue: first hit vs the Measured foe marks riderShown once per mark", marks.length >= 1 && marks.length <= 2, { marks, aes: aes.filter((a) => /Measured/.test(a)) });
{ const pick = out.lines.map((l) => /option "Hina \[SIM\] \((\d+) IP\)" \(tailor_thread_payer\)/.exec(l)).find(Boolean);
  const ipAfter = pick ? hp.find((l) => /^Hina .*ip=\d/.test(l)) : null;
  ok("Life Thread payer: menu asked, the Tailor paid exactly 1 IP", !!pick && ipAfter === `Hina [SIM] hp=- ip=${Number(pick[1]) - 1} mp=-`, { pick: pick?.[0], ipAfter }); }
ok("Down to Size status on the dummy", aes.some((a) => /:Down to Size$/.test(a)), aes);

// ── 4. Extra Spindle: a copy ends with its original
await T.setModel(hina, zarg); await wait(300);
const B = await import(`/modules/${NS}/scripts/tailor/tailor-battle.js`);
const spell = hina.items.find((i) => String(i.system?.props?.skill_type ?? "").toLowerCase() === "spell") ?? game.items.find((i) => String(i.system?.props?.skill_type ?? "").toLowerCase() === "spell");
const [orig] = await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "Test Aura", changes: [], flags: { [NS]: { directorAppliedBy: { skillUuid: spell?.uuid } } } }]);
const cands = await B.spindleCandidates(hina);
ok("spindle: the spell effect is a candidate", cands.some((e) => e.id === orig.id), cands.map((e) => e.name));
const mpBefore = Number(hina.system.props.current_mp);
await B.runSpindleCopy({ tl_ae: orig.uuid }, { reactorActor: hina, payload: {} });
await wait(200);
const copy = zarg.effects.find((e) => e.flags?.[NS]?.spindleOf === orig.uuid);
ok("spindle: copy on Zarg, 10 MP spent", !!copy && Number(hina.system.props.current_mp) === mpBefore - 10, { copy: !!copy, mpBefore, mp: hina.system.props.current_mp });
await orig.delete(); await wait(500);
ok("spindle: copy ends with the original", !zarg.effects.find((e) => e.flags?.[NS]?.spindleOf === orig.uuid), zarg.effects.map((e) => e.name));

// ── 5. rest ends the link
Hooks.callAll("fabula.restPerformed", [hina]); await wait(600);
ok("rest: Model link gone", !T.modelOf(hina) && !zarg.effects.find((e) => e.name === "Model"), zarg.effects.map((e) => e.name));
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
out.summary = `${Object.values(out.steps).filter((s) => s.pass).length}/${Object.keys(out.steps).length}`;
return out;
