// Deva playtest fixes (2026-12-04): Fairy data + Sylph art, Fey Light / Purifying Glow split (no GM prompt),
// Elusive (50% from multi-target, full from single-target and Missile Fist Detonate), token borders hidden, bond names.
//   cd Data/tools/fvtt-playwright
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile full --snapshot snap-dpol
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-dpol --port 30196 --code feat/deva-polish-1204 --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oL = console.log;
console.log = (...a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (/el_ward|fl_heal|pg_|Purifying|Elusive|Detonate|Bile Spew|Coil|picker|requestTargeting|target_sort|applied \d+ dmg/i.test(s) && out.lines.length < 1500) out.lines.push(s.slice(0, 260)); return oL(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const SYLPH = /Sylph_Standard\.png$/;
const fairy = game.actors.get("FeyWndFairyAct01");
const hina = game.actors.getName("Hina"), bl = game.actors.getName("Blanche"), ke = game.actors.getName("Keren");

// ── 1. data ──
{
  const P = fairy.system.props;
  const items = fairy.items.map((i) => i.name).sort();
  out.fairy = { items, img: fairy.img, battle: P.sprite_battle, std: P.sprite_standard, cut: P.cut_in_critical, traits: P.traits,
    fly: fairy.items.getName("Flying")?.system.props.description, border: fairy.prototypeToken.flags?.["hex-size-support"]?.hideBorder };
  ok("Fairy items: Flying, Fey Light, Purifying Glow, Elusive", JSON.stringify(items) === JSON.stringify(["Elusive", "Fey Light", "Flying", "Purifying Glow"]), items);
  ok("Fairy art is the Sylph, no hawk left", SYLPH.test(P.sprite_battle) && SYLPH.test(P.sprite_standard) && SYLPH.test(P.cut_in_critical) && !JSON.stringify(P).includes("hunter_falcon"), out.fairy);
  ok("Fairy text is its own", /^The Fairy always has/.test(out.fairy.fly.replace(/<[^>]+>/g, "")) && !/hawk/i.test(P.traits), out.fairy);
  const fl = fairy.items.getName("Fey Light").system.props, pg = fairy.items.getName("Purifying Glow").system.props, el = fairy.items.getName("Elusive").system.props;
  out.rows = { fl: Object.values(fl.effect_table).map((r) => r.effect_label), flRc: Object.values(fl.reaction_config_table).map((r) => r.condition_formula),
    pg: Object.values(pg.effect_table).map((r) => `${r.effect_label}:${r.target_sort ?? ""}`), pgRc: Object.values(pg.reaction_config_table).map((r) => `${r.reaction_trigger}|${r.condition_formula}`),
    el: Object.values(el.reaction_config_table).map((r) => `${r.reaction_trigger}|${r.condition_formula}`) };
  ok("Fey Light = heal only, every round", out.rows.fl.join() === "fl_heal_do,fl_pick,fl_heal" && out.rows.flRc.join() === "SUBJECT_IS_MY_SUMMONER == 1", out.rows);
  ok("Purifying Glow = most_debuffs pick, every round", out.rows.pg.includes("pg_pick:most_debuffs") && /^turn_end\|SUBJECT_IS_MY_SUMMONER == 1 && ANY_ALLY_HAS_DEBUFF == 1$/.test(out.rows.pgRc[0]), out.rows);
  ok("Elusive = creature_targeted_by_action, 2+ targets", out.rows.el.join() === "creature_targeted_by_action|ACTION_TARGET_COUNT >= 2", out.rows);
  ok("world item Elusive in Passive Item", game.items.get("ElusivePassive01")?.folder?.id === "kMUk901tczu8hwhi", game.items.get("ElusivePassive01")?.folder?.name);
  const robes = [...game.items, ...[...game.actors].flatMap((a) => [...a.items])].filter((i) => /Glimmerwing Robe/.test(i.name));
  ok("every robe copy has the new Fairy lines", robes.length >= 3 && robes.every((i) => /Elusive/.test(i.system.props.description) && /most debuffs/.test(i.system.props.description) && !/multi-target/.test(i.system.props.description)), robes.map((i) => [i.parent?.name ?? "world", i.name]));
  const bordered = game.actors.filter((a) => a.prototypeToken?.flags?.["hex-size-support"]?.hideBorder !== true).map((a) => a.name);
  const tokens = game.scenes.contents.flatMap((s) => s.tokens.filter((t) => t.flags?.["hex-size-support"]?.hideBorder !== true).map((t) => `${s.name}:${t.name}`));
  ok("no actor prototype / placed token shows a border", !bordered.length && !tokens.length, { bordered, tokens });
  ok("bonds read King Gorger", hina.system.props.bond_5 === "King Gorger" && bl.system.props.bond_6 === "King Gorger", [hina.system.props.bond_5, bl.system.props.bond_6]);
  // preCreateToken safety net
  const sc = game.scenes.active ?? game.scenes.contents[0];
  out.at = "probe";
  const [t] = await sc.createEmbeddedDocuments("Token", [{ name: "Border probe", actorId: game.actors.getName("Nox Viper").id, x: 0, y: 0, flags: { "hex-size-support": {} } }]);
  out.probe = t?.flags?.["hex-size-support"]?.hideBorder;
  ok("new token without the flag spawns border-hidden", out.probe === true, out.probe);
  try { await t?.delete(); } catch {}
}

// ── 2. enemies ──
async function viper(name, keep) {
  const d = game.actors.getName("Nox Viper").toObject(); delete d._id; d.name = name;
  Object.assign(d.system.props, { max_hp: 3000, current_hp: 3000, check_mod_all: 40, check_mod_magic: 40 });
  d.items = d.items.filter((i) => i.name === keep);
  Object.assign(d.items[0].system.props, { cost: "", effect_table: {}, on_activate_effect_ref: "", post_damage_effect_ref: "" });
  d.system.props.action_pattern_table = { 0: { ...Object.values(d.system.props.action_pattern_table)[0], action_pattern_name: keep, action_pattern_condition: "always", action_pattern_cooldown: "0", action_pattern_string: "" } };
  return Actor.create(d);
}
const aoe = await viper("AoE Viper", "Bile Spew"), one = await viper("Single Viper", "Coil");
const fist = game.actors.get("MsFistSummon0001");
const director = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();
const combat = () => { const d = director()?.dCombat; return (Array.isArray(d?.combatants) ? d.combatants : Object.values(d?.combatants ?? {})).map((c) => c.actor ?? c.actorDoc ?? c.token?.actor).filter(Boolean); };

async function fight(tag, enemies, rounds, onFairy) {
  const rec = out[tag] = { hp: [] }; let once = false;
  const h1 = Hooks.on("updateActor", (a, ch) => { const v = ch?.system?.props?.current_hp; if (v !== undefined) rec.hp.push([a.name, Number(v)]); });
  const h2 = Hooks.on("createToken", async (t) => { if (!/Fairy/.test(t.name) || once) return; once = true; rec.fairy = true; if (onFairy) { try { await onFairy(t, rec); } catch (e) { out.errors.push(`${tag} onFairy ${e?.stack ?? e}`.slice(0, 600)); } } });
  const t0 = Date.now();
  out.at = `${tag} sim`; globalThis.__bdLog = [];
  try { await Promise.race([wait(150000).then(() => { throw new Error("sim timeout 150s"); }), FUCompanion.api.experimental.sim.run({ enemies, party: [hina.uuid, bl.uuid, ke.uuid], maxRounds: rounds, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
    scripts: [hina, bl, ke].map((a) => ({ caster: a.uuid, skill: "Guard", targets: "self" })) })]); } catch (e) { out.errors.push(`${tag} ${String(e?.stack ?? e).slice(0, 500)}`); }
  Hooks.off("updateActor", h1); Hooks.off("createToken", h2);
  rec.ms = Date.now() - t0; rec.lines = out.lines.splice(0); rec.bd = [...(globalThis.__bdLog ?? [])]; rec.bdTail = rec.bd.slice(-60).map((l) => l.slice(0, 240));
  rec.lines.push(...rec.bd.filter((l) => /el_ward|fl_heal|pg_|Detonate|Coil|Bile Spew|picker|target_sort/i.test(l)).map((l) => l.slice(0, 260)));
  const dd = director(); if (dd) { try { await FUCompanion.api.experimental.battleDirector.endBattle?.(); } catch {} }
  return rec;
}

// ── 3. Fey Light + Purifying Glow, direct, then two sim rounds ──
out.statusIds = CONFIG.statusEffects.map((e) => e.id);
const DEB_IDS = out.statusIds.filter((id) => /slow|daz|weak|shaken|poison|enrag/i.test(id));
const deb = async (a, n) => { const ids = DEB_IDS.slice(0, n); for (const s of ids) { try { await a.toggleStatusEffect?.(s, { active: true }); } catch {} } };
await fight("A", [{ uuid: aoe.uuid, quantity: 1 }], 2, async (t, rec) => {
  for (let i = 0; i < 80 && !combat().some((a) => a.name === "Fairy"); i++) await wait(100);
  const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
  const by = (n) => combat().find((x) => x.name.startsWith(n));
  const reg = globalThis["oni.IdentifierRegistry"];
  await deb(by("Keren"), 1); await deb(by("Blanche"), 2); await wait(400);
  rec.before = { keren: reg.countDebuffs(by("Keren")), blanche: reg.countDebuffs(by("Blanche")) };
  const pg = t.actor.items.getName("Purifying Glow");
  const ctx = (sk) => ({ casterActor: t.actor, reactorActor: t.actor, reactorToken: t, skill: sk, payload: {}, isPassive: true, effect_table: sk.system.props.effect_table, runtimeEffectTable: sk.system.props.effect_table, resolvedTargets: new Map(), director: director(), dCombat: director()?.dCombat });
  const race = (p) => Promise.race([p.then(() => "done"), wait(8000).then(() => "TIMEOUT (picker?)")]);
  rec.glow = await race(SE.applyEffectByLabel("pg_do", ctx(pg))); await wait(500);
  rec.after = { keren: reg.countDebuffs(by("Keren")), blanche: reg.countDebuffs(by("Blanche")) };
  await by("Keren").update({ "system.props.current_hp": "20" });
  const fl = t.actor.items.getName("Fey Light");
  rec.heal = await race(SE.applyEffectByLabel("fl_heal_do", ctx(fl))); await wait(500);
  rec.kerenHp = Number(by("Keren").system.props.current_hp);
});
{
  const A = out.A;
  ok("Purifying Glow: no prompt, cleanses the ally with the most debuffs", A.glow === "done" && A.after?.blanche === A.before?.blanche - 1 && A.after?.keren === A.before?.keren, { glow: A.glow, before: A.before, after: A.after });
  ok("Fey Light heal still lands", A.heal === "done" && A.kerenHp > 20, { heal: A.heal, keren: A.kerenHp });
  const lines = A.lines.join("\n");
  out.A.counts = { flHeal: (lines.match(/fl_heal/g) ?? []).length, pg: (lines.match(/pg_(do|clean)/g) ?? []).length, elWard: (lines.match(/el_ward/g) ?? []).length, picker: (lines.match(/picker/gi) ?? []).length };
  ok("Elusive fires on the all-enemies spell", out.A.counts.elWard >= 1, out.A.counts);
}

// ── 4. single target + Missile Fist Detonate: Elusive must stay quiet ──
await fight("B", [{ uuid: one.uuid, quantity: 2 }], 3);
await fight("C", [{ uuid: fist.uuid, quantity: 3 }], 2);
for (const k of ["B", "C"]) out[k].counts = { elWard: out[k].lines.filter((l) => /el_ward/.test(l)).length, det: out[k].lines.filter((l) => /Detonate/.test(l)).length, coil: out[k].lines.filter((l) => /Coil/.test(l)).length };
ok("single-target Coil never triggers Elusive", out.B.counts.coil >= 1 && out.B.counts.elWard === 0, out.B.counts);
ok("Missile Fist Detonate never triggers Elusive", out.C.counts.det >= 1 && out.C.counts.elWard === 0, out.C.counts);
out.fairyHits = { B: out.B.hp.filter(([n]) => n === "Fairy"), C: out.C.hp.filter(([n]) => n === "Fairy") };

for (const a of [aoe, one]) { try { await a.delete(); } catch {} }
console.log = oL;
out.pass = Object.values(out.steps).filter((s) => s.pass).length; out.total = Object.keys(out.steps).length;
return out;
