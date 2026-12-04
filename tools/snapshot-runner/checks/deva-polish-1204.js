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

async function fight(tag, enemies, rounds, onFairy, party = [hina, bl, ke]) {
  const rec = out[tag] = { hp: [] }; let once = false;
  const h1 = Hooks.on("updateActor", (a, ch) => { const v = ch?.system?.props?.current_hp; if (v !== undefined) rec.hp.push([a.name, Number(v)]); });
  const h2 = Hooks.on("createToken", async (t) => { if (!/Fairy/.test(t.name) || once) return; once = true; rec.fairy = true; if (onFairy) { try { await onFairy(t, rec); } catch (e) { out.errors.push(`${tag} onFairy ${e?.stack ?? e}`.slice(0, 600)); } } });
  const t0 = Date.now();
  out.at = `${tag} sim`; globalThis.__bdLog = []; rec.all = [];
  const drain = setInterval(() => { const b = globalThis.__bdLog; if (b?.length) { rec.all.push(...b.map((l) => l.slice(0, 260))); globalThis.__bdLog = []; } }, 40);
  try { await Promise.race([wait(3600000).then(() => { throw new Error("sim timeout"); }), FUCompanion.api.experimental.sim.run({ enemies, party: party.map((a) => a.uuid), maxRounds: rounds, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
    scripts: party.map((a) => ({ caster: a.uuid, skill: "Guard", targets: "self" })) })]); } catch (e) { out.errors.push(`${tag} ${String(e?.stack ?? e).slice(0, 500)}`); }
  Hooks.off("updateActor", h1); Hooks.off("createToken", h2);
  clearInterval(drain); if (globalThis.__bdLog?.length) rec.all.push(...globalThis.__bdLog.map((l) => l.slice(0, 260)));
  if (rec.deb) { try { rec.after = rec.deb(); } catch {} delete rec.deb; }
  rec.ms = Date.now() - t0; rec.lines = out.lines.splice(0); rec.bdTail = rec.all.slice(-40);
  rec.lines.push(...rec.all.filter((l) => /el_ward|fl_heal|pg_|Detonate|Coil|Bile Spew|picker|target_sort/i.test(l)).map((l) => l.slice(0, 260)));
  const dd = director(); if (dd) { try { await FUCompanion.api.experimental.battleDirector.endBattle?.(); } catch {} }
  return rec;
}

// ── 3. real turns: Fey Light heals + Purifying Glow cleanses at the end of Hina's turn, rounds 1 AND 2 ──
const DEBUFF = (name) => ({ name, img: "icons/svg/daze.svg", system: { tags: ["debuff"] }, changes: [], flags: { [NS]: { category: "debuff" } } });
await fight("A", [{ uuid: aoe.uuid, quantity: 1 }], 3, async (t, rec) => {
  const by = (n) => combat().find((x) => x.name.startsWith(n));
  for (let i = 0; i < 80 && !(by("Blanche") && by("Keren")); i++) await wait(100);
  await by("Blanche").createEmbeddedDocuments("ActiveEffect", [DEBUFF("Test Hex A"), DEBUFF("Test Hex B"), DEBUFF("Test Hex C")]);
  await by("Keren").createEmbeddedDocuments("ActiveEffect", [DEBUFF("Test Hex D")]);
  const reg = globalThis["oni.IdentifierRegistry"];
  rec.before = { blanche: reg.countDebuffs(by("Blanche")), keren: reg.countDebuffs(by("Keren")) };
  rec.deb = () => ({ blanche: reg.countDebuffs(by("Blanche")), keren: reg.countDebuffs(by("Keren")) });
});
{
  const A = out.A; const L = A.all;
  out.A.counts = { flHeal: L.filter((l) => /auto-fired "Fey Light"/.test(l)).length, pgPick: L.filter((l) => /auto-fired "Purifying Glow"/.test(l)).length,
    pgRemoved: L.filter((l) => /remove_(tagged_)?ae.*(Blanche|Keren)/i.test(l) && !/has no/.test(l)).length, elWard: L.filter((l) => /on Fairy .*via Elusive/.test(l)).length,
    picker: L.filter((l) => /requestTargeting|target picker|picker open/i.test(l)).length, rounds: L.filter((l) => /round_end|ROUND_END/.test(l)).length };
  out.A.glowLines = L.filter((l) => /pg_|fl_heal|remove_.*ae/i.test(l)).slice(0, 20);
  ok("Purifying Glow: auto-picks (most_debuffs), no GM picker", out.A.counts.pgPick >= 1 && out.A.counts.picker === 0, out.A.counts);
  ok("Purifying Glow cleansed Blanche (most debuffs) first", A.before?.blanche === 3 && A.after && A.after.blanche < 3, { before: A.before, after: A.after, lines: out.A.glowLines });
  ok("Fey Light + Purifying Glow both fire in round 2 too", out.A.counts.flHeal >= 2 && out.A.counts.pgPick >= 2, out.A.counts);
  ok("Elusive fires on the all-enemies spell", out.A.counts.elWard >= 1, out.A.counts);
}

// ── 4. single target + Missile Fist Detonate: Elusive must stay quiet ──
await fight("B", [{ uuid: one.uuid, quantity: 2 }], 2, null, [hina]);
// Missile Fist Detonate: not simulated (fists need Deva; alone they stall the sim). By code: Elusive is a
// creature_targeted_by_action reaction, scanned at CONFIRM against the DECLARED targets; Detonate declares
// Self and hits its random victim from an effect row, so the victim is never "targeted" → full damage.
for (const k of ["B"]) out[k].counts = { fairyHit: out[k].all.filter((l) => /applied d+ dmg to Fairy/.test(l)).length, elWard: out[k].all.filter((l) => /via Elusive/.test(l)).length, det: out[k].all.filter((l) => /Detonate/.test(l)).length, coil: out[k].all.filter((l) => /Coil/.test(l)).length };
ok("single-target Coil never triggers Elusive", out.B.counts.coil >= 1 && out.B.counts.elWard === 0, out.B.counts);
out.B.fairyLines = out.B.all.filter((l) => /dmg to Fairy|Detonate|fd_hit/.test(l)).slice(0, 10); out.C && (out.C.fairyLines = out.C.all.filter((l) => /dmg to|Detonate|fd_hit|fd_victim/.test(l)).slice(0, 12));
out.fairyHits = { B: out.B.hp.filter(([n]) => n === "Fairy") };

for (const a of [aoe, one]) { try { await a.delete(); } catch {} }
console.log = oL;
out.pass = Object.values(out.steps).filter((s) => s.pass).length; out.total = Object.keys(out.steps).length;
return out;
