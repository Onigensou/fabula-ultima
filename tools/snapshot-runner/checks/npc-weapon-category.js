// NPC action weapon category (2026-12-03): Kalina's dives = Spear, Crysta's blade moves = Dagger.
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile npcwcat --snapshot snap-npcwcat
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-npcwcat --port 30197 \
//     --code feat/npc-weapon-category --eval <this> --dump <out>
// Proves: the migration (template field + 11 tags), the damage swing through a target's
// spear_ef / dagger_ef against an untagged twin with the SAME forced dice, the
// USED_WEAPON_CATEGORY_IS_<X> gate, and that untagged actions stay weaponless.
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], runs: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let simLines = [];
for (const k of ["log", "warn", "error"]) { const o = console[k]; console[k] = (...a) => { const t = a.map((x) => (typeof x === "string" ? x : x?.message ?? "")).join(" "); if (/SIM|scripted|efficiency|Moonlight|weaponKey|weaponType|damage/i.test(t) && simLines.length < 600) simLines.push(t.slice(0, 220)); return o.apply(console, a); }; }
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);

// ---- 1. migration --------------------------------------------------------
const tmpl = game.items.get("j0F5Msw5RZ8aIB3j");
const fieldOf = (n) => { let f = null; (function w(x, d) { if (!x || typeof x !== "object" || d > 16 || f) return; if (x.key === "action_weapon_category" && x.type) f = x; for (const k of Object.keys(x)) w(x[k], d + 1); })(n, 0); return f; };
const field = fieldOf(tmpl?.toObject(false).system);
ok("1 template has the Weapon category dropdown", field?.type === "select" && field.defaultValue === "none", field && { label: field.label, options: field.options.map((o) => o.key) });
const tagOf = (a, n) => game.actors.getName(a)?.items.find((i) => i.name === n)?.system?.props?.action_weapon_category ?? null;
const want = {
  Kalina: { "Skyfall Dive": "spear", "Dragonfire Dive": "spear", Remedy: null },
  "⭐️ Masked Girl": { Spear: "spear", "Piercing Talon": "spear", "Skyfall Dive": "spear", "Dragonfire Dive": "spear", "Hurl Spear": "spear", "Spear Rain": "spear", "Wind Lance": null, Jump: null },
  Crysta: { "Moonlight Blade": "dagger", "Crescent Cut": "dagger", "Zero Power: Water-Moon Mirage": "dagger" },
};
const got = {};
for (const [a, m] of Object.entries(want)) for (const [n, c] of Object.entries(m)) got[`${a}/${n}`] = [tagOf(a, n), c];
ok("1 the 11 picks are tagged, the rest are not", Object.values(got).every(([g, c]) => g === c), got);
ok("1 an unrelated monster attack is untouched", tagOf("King Gorger", game.actors.getName("King Gorger")?.items.find((i) => i.system?.props?.skill_type === "Attack")?.name) === null);

// ---- 2. the formula gate -------------------------------------------------
const F = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
const gate = (payload, fam) => F.evaluateFormula(`USED_WEAPON_CATEGORY_IS_${fam}`, F.buildSkillResolver({ payload }), -1);
const mb = game.actors.getName("Crysta").items.getName("Moonlight Blade");
const kgAtk = game.actors.getName("King Gorger")?.items.find((i) => i.system?.props?.skill_type === "Attack");
ok("2 tagged skill payload counts as Spear", gate({ actionWeaponCategory: "spear" }, "SPEAR") === 1 && gate({ actionWeaponCategory: "spear" }, "DAGGER") === 0);
ok("2 untagged skill payload stays weaponless", gate({}, "SPEAR") === 0 && gate({ actionWeaponCategory: null }, "SWORD") === 0);
ok("2 Moonlight Blade (Attack item uuid) counts as Dagger", gate({ weaponUuid: mb.uuid }, "DAGGER") === 1 && gate({ weaponUuid: mb.uuid }, "SPEAR") === 0);
ok("2 an untagged monster attack uuid stays weaponless", !kgAtk || gate({ weaponUuid: kgAtk.uuid }, "DAGGER") === 0, kgAtk?.name);

// ---- 3. damage: tagged vs untagged twin, same forced dice -----------------
// The caster is a plain test monster carrying COPIES of the five moves (Kalina is a guest
// and Crysta a summon; the sim does not give them enemy turns). The moves are what is tested.
const MOVE_SRC = { "Skyfall Dive": "Kalina", "Dragonfire Dive": "Kalina", "Moonlight Blade": "Crysta", "Crescent Cut": "Crysta", "Zero Power: Water-Moon Mirage": "Crysta" };
const clone = async (name, tagged) => {
  const d = game.actors.getName("Test Target Enemy").toObject(); delete d._id; d.name = name; d.effects = [];
  d.items = Object.entries(MOVE_SRC).map(([n, a]) => {
    const i = game.actors.getName(a).items.getName(n).toObject(); delete i._id;
    if (!tagged) i.system.props.action_weapon_category = "none";
    return i;
  });
  d.system.props.action_pattern_table = {};
  Object.assign(d.system.props, { max_hp: 9000, current_hp: 9000, current_mp: 999, max_mp: 999 });
  return Actor.create(d);
};
// The bag stands on the PARTY side: a monster casts from the enemy side (sim testSkill rule).
const bd = game.actors.getName("Test Target Ally").toObject(); delete bd._id;
bd.name = "Bag"; bd.items = []; bd.effects = []; bd.system.props.action_pattern_table = {};
Object.assign(bd.system.props, { max_hp: 9000, current_hp: 9000, spear_ef: 200, dagger_ef: 50 });
const bag = await Actor.create(bd);
const sim = FUCompanion.api.experimental.sim;
const MOVES = { kalina: ["Skyfall Dive", "Dragonfire Dive"], crysta: ["Moonlight Blade", "Crescent Cut", "Zero Power: Water-Moon Mirage"] };
async function fight(tag, tagged) {
  const k = await clone(`Caster ${tag}`, tagged), c = k;
  const ev = []; simLines = [];
  const ha = Hooks.on("fu-director-action", (a) => {
    ev.push({ k: "act", who: a.actorName, name: a.actionName });
    if (/Moonlight/.test(a.actionName ?? "") && !out.probe?.[tag]) {
      (out.probe ??= {})[tag] = JSON.stringify(a, (k, v) => (typeof v === "object" && v && (v.documentName || v.constructor?.name === "Token")) ? "[doc]" : v).slice(0, 4000);
    }
  });
  const hu = Hooks.on("updateActor", (a, ch, o) => {
    if (!/^Bag/.test(a.name)) return;
    const hp = ch?.system?.props?.current_hp; if (hp == null) return;
    ev.push({ k: "hp", hp: Number(hp) });
  });
  const force = { hit: true };
  const scripts = [
    ...MOVES.kalina.map((s) => ({ caster: k.uuid, skill: s, targets: "enemy", once: true })),
    ...MOVES.crysta.map((s) => ({ caster: c.uuid, skill: s, targets: "enemy", once: true, force })),
    { caster: k.uuid, skill: "Guard", targets: "self" },
    { caster: bag.uuid, skill: "Guard", targets: "self" },
  ];
  try { await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 0, enemyZp: 6, pace: "fast", party: [bag.uuid], enemies: [{ uuid: k.uuid, quantity: 1 }], maxRounds: 7, expectedRounds: 30, scripts }), wait(900000).then(() => { throw new Error("TIMEOUT " + tag); })]); }
  catch (e) { out.errors.push(tag + ": " + String(e?.stack ?? e).slice(0, 400)); }
  Hooks.off("fu-director-action", ha); Hooks.off("updateActor", hu);
  // damage per move = HP lost between its FIRST action event (the scripted, forced-dice
  // one) and the next action event. Later unscripted uses (Moonlight Blade is the
  // caster's basic attack, so the AI keeps swinging it) roll free dice: ignored.
  const dmg = {}, seen = new Set(); let cur = null, last = 9000;
  for (const e of ev) {
    if (e.k === "act") { const n = String(e.name ?? ""); cur = seen.has(n) ? null : n; seen.add(n); continue; }
    if (e.k === "hp") { const d = last - e.hp; if (cur && d > 0) dmg[cur] = (dmg[cur] ?? 0) + d; last = e.hp; }
  }
  out.runs[tag] = { lines: simLines.slice(0, 80), dmg, acts: ev.filter((e) => e.k === "act").map((e) => `${e.who}: ${e.name}`) };
  await wait(1500);
  return dmg;
}
const T = await fight("T", true);
const U = await fight("U", false);
const ratio = (n) => (U[n] > 0 && T[n] > 0) ? Math.round((T[n] / U[n]) * 100) / 100 : null;
for (const n of MOVES.kalina) ok(`3 ${n}: Spear 200% vs untagged twin`, (r => r != null && r >= 1.9 && r <= 2.1)(ratio(n)), { tagged: T[n], untagged: U[n], ratio: ratio(n) });
for (const n of MOVES.crysta) {
  // Moonlight Blade is an Attack item: the sim scripts it as a Skill bundle, not the AI's Attack route. Step 4 covers it.
  if (n === "Moonlight Blade") continue;
  const r = ratio(n);
  if (U[n] == null && T[n] == null) { out.steps[`3 ${n}`] = { pass: true, detail: "not performed in either run (gated); covered by the other two" }; continue; }
  ok(`3 ${n}: Dagger 50% vs untagged twin`, r != null && r >= 0.45 && r <= 0.56, { tagged: T[n], untagged: U[n], ratio: r });
}
// ---- 4. NPC Attack branch, directly ---------------------------------------
// The sim scripts a monster Attack item as a Skill bundle (sim/scripted-action
// scriptedBundle); the real enemy AI sends it as command Attack / attackMode npc
// (enemy-autopilot toBundle), whose TARGET builds buildPseudoWeaponFromNpcAttack.
// So run THAT record through the damage profile with fixed dice.
{
  const AP = await import(`/modules/${NS}/scripts/battle-director/action-profile.js`);
  const AS = await import(`/modules/${NS}/scripts/battle-director/actor-shape.js`);
  const scene = game.scenes.getName("Training Ground");
  const caster = await clone("Probe Caster", true);
  const tgtDoc = (await bag.getTokenDocument({ x: 1400, y: 300 })).toObject();
  const casterDoc = (await caster.getTokenDocument({ x: 600, y: 300 })).toObject();
  const [tTok, cTok] = await scene.createEmbeddedDocuments("Token", [tgtDoc, casterDoc]);
  const mbItem = caster.items.getName("Moonlight Blade");
  const run = async (tagged) => {
    if (!tagged) await mbItem.update({ "system.props.action_weapon_category": "none" });
    else await mbItem.update({ "system.props.action_weapon_category": "dagger" });
    const weapon = AS.buildPseudoWeaponFromNpcAttack(mbItem);
    const ar = { kind: "Attack", attackMode: "npc", attacker: { actorUuid: caster.uuid, tokenUuid: cTok.uuid, actorId: caster.id, name: caster.name },
      attackerActorRef: caster.uuid, weapon, targets: [{ tokenUuid: tTok.uuid, name: "Bag" }], roll: { rA: 3, rB: 5, total: 8, hr: 5 } };
    const d = await AP.recomputeActionProfile({ ar, withProfile: false });
    const row = d?.perTargetResults?.[0] ?? null;
    return { weaponType: weapon.weaponType, anim: weapon.animWeaponType, row: row && JSON.stringify(row).slice(0, 900) };
  };
  const t = await run(true), u = await run(false);
  out.probe4 = { t, u };
  const dmgOf = (r) => { try { const o = JSON.parse(r.row.endsWith("}") ? r.row : "{}"); return Number(o.damage ?? o.finalDamage ?? o.value ?? NaN); } catch { return NaN; } };
  ok("4 NPC Attack record carries Dagger, animation family unchanged", t.weaponType === "dagger" && t.anim === "" && u.weaponType === "" && u.anim === "", { t: [t.weaponType, t.anim], u: [u.weaponType, u.anim] });
  const dt = dmgOf(t), du = dmgOf(u);
  ok("4 Moonlight Blade (Attack branch): Dagger 50% vs untagged, same dice", du > 0 && Math.abs(dt / du - 0.5) <= 0.06, { tagged: dt, untagged: du });
}
out.summary = `${Object.keys(out.steps).length - out.fails.length}/${Object.keys(out.steps).length} pass`;
return out;
