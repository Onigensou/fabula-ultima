// To-do 34 (2026-12-02): class-sheet skills carry the main item's animation, and a skill learned through level-up
// (the same spendPoint character creation uses) arrives with it.
// Runner only (writes to the throwaway world):
//   node bin/build-snapshot.mjs --profile classanim --snapshot snap-classanim
//   node bin/run.mjs --snapshot snap-classanim --port 30172 --code fix/class-anim-sync --fast --eval checks/class-anim-sync.js --dump results/class-anim-sync.json
const MOD = "/modules/fabula-ultima-companion/";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { migration: {}, learned: {}, fails: [] };
const fail = (m) => out.fails.push(m);
const M = await import(MOD + "data-migrations/2026-12-02-class-anim-sync.js");
const main = (n) => game.items.filter((i) => i.name === n && i.system?.props?.skill_type != null && !String(i.system?.container ?? "").trim());
const script = (i) => String(i?.system?.props?.animation_script ?? "").trim();

// 1. The migration ran at boot: every class copy whose main item has a script now has the same one.
for (let i = 0; i < 160 && !script(M.classActors(game).find((a) => a.name === "Dancer")?.items.getName("Lion Dance")); i++) await wait(250);
let synced = 0, missing = [];
for (const a of M.classActors(game)) for (const it of a.items) {
  const ms = main(it.name); if (ms.length !== 1 || !script(ms[0])) continue;
  if (script(it) === script(ms[0])) synced++; else missing.push(`${a.name} / ${it.name}`);
}
for (const [actor, skills] of Object.entries(M.EXTRA_COPIES ?? {})) for (const n of skills) {
  const it = game.actors.getName(actor)?.items.getName(n), ms = main(n);
  if (it && ms.length === 1 && script(it) === script(ms[0]) && Object.values(it.system.props.effect_table ?? {}).some((x) => x?.effect_kind === "play_animation" && !x.$deleted)) synced++;
  else missing.push(`${actor} / ${n}`);
}
out.migration = { classActors: M.classActors(game).length, synced, missing, second: await M.migrate(game) };
if (missing.length) fail(`class copies still differ: ${missing.join(", ")}`);
if (out.migration.second.length) fail(`second run wrote: ${out.migration.second.join(" | ")}`);

// 2. Learn through the real level-up API on throwaway copies of Zarg (no classes, 10 points).
const LU = FUCompanion.api.levelUp;
const REG = await import(MOD + "scripts/levelup-system/class-registry.js");
REG.invalidate?.();
const { resolveAnimationSpec } = await import(MOD + "scripts/battle-director/director-animation.js");
async function blank(name) {
  const d = game.actors.getName("Zarg").toObject();
  delete d._id; d.name = name; d.items = []; d.effects = [];
  d.system.props.class_list = {}; d.system.props.skill_point = 10;
  return Actor.create(d);
}
// skill: a class skill; facet: learned as the facet of the class skill that grants one.
async function learn(actor, className, name) {
  const cls = REG.resolveClass(className); if (!cls) return fail(`${className}: class not in the registry`);
  const direct = cls.skills.find((s) => s.name === name);
  let r;
  if (direct) r = await LU.spendPoint({ actorUuid: actor.uuid, classKey: cls.key, skillUuid: direct.uuid, benefit: "hp" });
  else {
    const facet = cls.facets.find((f) => f.name === name), host = cls.skills.find((s) => s.facetGrant > 0);
    if (!facet || !host) return fail(`${className} / ${name}: not a skill or facet of the class`);
    r = await LU.spendPoint({ actorUuid: actor.uuid, classKey: cls.key, skillUuid: host.uuid, benefit: "hp", facetUuids: [facet.uuid] });
  }
  const got = actor.items.getName(name), m = main(name)[0];
  const rec = { ok: r?.ok ?? null, reason: r?.reason ?? null, has: !!got };
  if (!got) { fail(`${name}: not learned (${JSON.stringify(r)})`); out.learned[name] = rec; return; }
  rec.sameAsMain = Object.fromEntries(M.ANIM_FIELDS.map((f) => [f, JSON.stringify(got.system.props[f] ?? null) === JSON.stringify(m.system.props[f] ?? null)]));
  const spec = await resolveAnimationSpec({ skillUuid: got.uuid });
  rec.spec = { hasScript: spec.hasScript, timing: spec.timingMode, offset: spec.timingOffset, len: script(got).length };
  if (!spec.hasScript) fail(`${name}: learned copy resolves to no animation`);
  if (Object.values(rec.sameAsMain).includes(false)) fail(`${name}: animation fields differ from main`);
  const spec2 = M.ANIM_ROWS[name];
  if (spec2) {
    const rows = Object.values(got.system.props.effect_table ?? {}).filter((x) => x && !x.$deleted);
    rec.rows = rows.map((x) => `${x.effect_kind}:${x.effect_label}${x.chain_steps ? "=" + x.chain_steps : ""}`);
    for (const l of spec2.rows) if (!rows.some((x) => x.effect_label === l)) fail(`${name}: row ${l} missing`);
    const anim = spec2.rows[0];
    if (!rows.some((x) => x.effect_kind === "chain" && String(x.chain_steps).split(",").map((s) => s.trim()).includes(anim))) fail(`${name}: no chain runs ${anim}`);
  }
  out.learned[name] = rec;
}
// Skill Points are spendable only at camp or on the title screen: make the throwaway scene a title scene.
await game.scenes.active.update({ "flags.fabula-ultima-companion.oniFabula.general.sceneMode": "title" });
const a1 = await blank("ClassAnim Test A"), a2 = await blank("ClassAnim Test B");
await learn(a1, "Guardian", "Protect");
await learn(a1, "Dancer", "Lion Dance");
await learn(a2, "Entropist", "Stop");
await learn(a2, "Elementalist", "Iceberg");
out.pass = out.fails.length === 0;
return out;
