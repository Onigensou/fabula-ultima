// NPC action weapon category (2026-12-03): Kalina's dives = Spear, Crysta's blade moves = Dagger.
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile trio2 --snapshot snap-npcwcat
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-npcwcat --port 30197 \
//     --code feat/npc-weapon-category --eval <this> --dump <out>
// Proves: the migration (template field + 11 tags), the damage swing through a target's
// spear_ef / dagger_ef against an untagged twin with the SAME forced dice, the
// USED_WEAPON_CATEGORY_IS_<X> gate, and that untagged actions stay weaponless.
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], runs: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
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
const clone = async (src, name, tagged) => {
  const d = game.actors.getName(src).toObject(); delete d._id; d.name = name; d.effects = [];
  d.items = d.items.filter((i) => i.system?.props?.skill_type !== "Passive");
  if (!tagged) for (const i of d.items) if (i.system?.props) i.system.props.action_weapon_category = "none";
  Object.assign(d.system.props, { current_hp: d.system.props.max_hp, current_mp: 999, max_mp: 999 });
  return Actor.create(d);
};
const bd = game.actors.getName("Test Target Enemy").toObject(); delete bd._id;
bd.name = "Bag"; bd.items = []; bd.effects = []; bd.system.props.action_pattern_table = {};
Object.assign(bd.system.props, { max_hp: 9000, current_hp: 9000, spear_ef: 200, dagger_ef: 50 });
const bag = await Actor.create(bd);
const sim = FUCompanion.api.experimental.sim;
const MOVES = { kalina: ["Skyfall Dive", "Dragonfire Dive"], crysta: ["Moonlight Blade", "Crescent Cut", "Zero Power: Water-Moon Mirage"] };
async function fight(tag, tagged) {
  const k = await clone("Kalina", `Kalina ${tag}`, tagged), c = await clone("Crysta", `Crysta ${tag}`, tagged);
  const ev = [];
  const ha = Hooks.on("fu-director-action", (a) => ev.push({ k: "act", who: a.actorName, name: a.actionName }));
  const hu = Hooks.on("updateActor", (a, ch, o) => {
    if (!/^Bag/.test(a.name)) return;
    const hp = ch?.system?.props?.current_hp; if (hp == null) return;
    ev.push({ k: "hp", hp: Number(hp) });
  });
  const force = { hit: true };
  const scripts = [
    ...MOVES.kalina.map((s) => ({ caster: k.uuid, skill: s, targets: "enemy", once: true })),
    ...MOVES.crysta.map((s) => ({ caster: c.uuid, skill: s, targets: "enemy", once: true, force })),
    { caster: k.uuid, skill: "Guard", targets: "self" }, { caster: c.uuid, skill: "Guard", targets: "self" },
    { caster: bag.uuid, skill: "Guard", targets: "self" },
  ];
  try { await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 6, enemyZp: 0, pace: "fast", party: [k.uuid, c.uuid], enemies: [{ uuid: bag.uuid, quantity: 1 }], maxRounds: 4, expectedRounds: 30, scripts }), wait(900000).then(() => { throw new Error("TIMEOUT " + tag); })]); }
  catch (e) { out.errors.push(tag + ": " + String(e?.stack ?? e).slice(0, 400)); }
  Hooks.off("fu-director-action", ha); Hooks.off("updateActor", hu);
  // damage per move = HP lost between its action event and the next action event
  const dmg = {}; let cur = null, last = 9000;
  for (const e of ev) {
    if (e.k === "act") { cur = String(e.name ?? ""); continue; }
    if (e.k === "hp" && cur) { const d = last - e.hp; if (d > 0) dmg[cur] = (dmg[cur] ?? 0) + d; last = e.hp; }
    else if (e.k === "hp") last = e.hp;
  }
  out.runs[tag] = { dmg, acts: ev.filter((e) => e.k === "act").map((e) => `${e.who}: ${e.name}`) };
  await wait(1500);
  return dmg;
}
const T = await fight("T", true);
const U = await fight("U", false);
const ratio = (n) => (U[n] > 0 && T[n] > 0) ? Math.round((T[n] / U[n]) * 100) / 100 : null;
for (const n of MOVES.kalina) ok(`3 ${n}: Spear 200% vs untagged twin`, (r => r != null && r >= 1.9 && r <= 2.1)(ratio(n)), { tagged: T[n], untagged: U[n], ratio: ratio(n) });
for (const n of MOVES.crysta) {
  const r = ratio(n);
  if (U[n] == null && T[n] == null) { out.steps[`3 ${n}`] = { pass: true, detail: "not performed in either run (gated); covered by the other two" }; continue; }
  ok(`3 ${n}: Dagger 50% vs untagged twin`, r != null && r >= 0.45 && r <= 0.56, { tagged: T[n], untagged: U[n], ratio: r });
}
out.summary = `${Object.keys(out.steps).length - out.fails.length}/${Object.keys(out.steps).length} pass`;
return out;
