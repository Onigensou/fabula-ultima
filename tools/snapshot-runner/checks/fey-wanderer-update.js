// Fey Wanderer update (2026-11-30): data, Fairy HP / half AoE damage, one shared save per scene, PCs only, heal skips undead.
//   node bin/build-snapshot.mjs --profile full --snapshot snap-fey
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-fey --port 30195 --code <ref> --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [], A: {}, B: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oL = console.log;
console.log = (...a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (/fl_ward|fl_|undead reversal|autopilot|target|destroy|dismiss|fs_|fg_|Fairy|damage-reaction|apply_ae bake \(rea|applied \d+ dmg/i.test(s) && out.lines.length < 900 && !/source filter|Faithful|condition_formula/.test(s)) out.lines.push(s.slice(0, 230)); return oL(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
for (let i = 0; i < 240 && !/20 \+ floor/.test(JSON.stringify(game.items.get("FeyWndRobePsv001")?.system?.props?.effect_table ?? {})); i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const { applyEquipmentSwap } = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
const MIG = await import(`/modules/${NS}/data-migrations/2026-11-30-fey-wanderer-update.js`);
const MIG2 = await import(`/modules/${NS}/data-migrations/2026-12-01-fey-wanderer-tuning.js`);
const hina = game.actors.getName("Hina"), bl = game.actors.getName("Blanche"), ke = game.actors.getName("Keren");
// data
{
  const robes = [...game.items, ...[...game.actors].flatMap((a) => [...a.items])].filter((i) => /Glimmerwing Robe/.test(i.name));
  ok("every robe copy carries the new line", robes.length >= 4 && robes.every((i) => /20 \+ ½/.test(i.system.props.description)), robes.map((i) => [i.parent?.name ?? "world", i.name]));
  ok("summon rows", robes.filter((i) => /Passive/.test(i.name)).every((i) => /20 \+ floor/.test(JSON.stringify(i.system.props.effect_table))));
  const left = [...game.items, ...[...game.actors].flatMap((a) => [...a.items])].filter((i) => Object.keys(MIG2.itemPatch(i.toObject())).length || i.effects.some((e) => Object.keys(MIG.effectPatch(e.toObject())).length)).map((i) => i.name);
  ok("idempotent: nothing left to patch", left.length === 0, left);
  out.text = { t3: game.items.get("FeyWndSacrifice1").system.props.description, ear: game.items.get("FeyWndEarring001").system.props.description, set: game.items.get("FeyWndStaff00001").system.props.set_description, robe: game.items.get("FeyWndRobe000001").system.props.description };
}
for (const a of [hina, bl, ke]) { const ids = a.items.filter((i) => /Life Charm/i.test(i.name)).map((i) => i.id); if (ids.length) await a.deleteEmbeddedDocuments("Item", ids); }
{
  const id = "FeyWndEarring001"; const s = game.items.get(id).toObject(); delete s._id; s.system.props.isEquipped = false;
  const [top] = await hina.createEmbeddedDocuments("Item", [s]);
  const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; delete d.folder; d.system.container = top.id; return d; });
  if (kids.length) await hina.createEmbeddedDocuments("Item", kids);
  await wait(1500);
  const main = hina.items.find((i) => /Glimmerwing Staff/.test(i.name)); const acc2 = hina.items.find((i) => !i.system?.container && i.system?.props?.isEquipped && i.system.props.item_type === "accessory" && i.id !== top.id);
  await applyEquipmentSwap(hina, { main: main.id, off: null, accessory1: top.id, accessory2: acc2?.id ?? null });
  await wait(2500);
}
const vd = game.actors.getName("Nox Viper").toObject(); delete vd._id; vd.name = "AoE Viper"; vd.system.props.max_hp = 3000; vd.system.props.current_hp = 3000; vd.system.props.check_mod_all = 40; vd.system.props.check_mod_magic = 40;
vd.items = vd.items.filter((i) => i.name === "Bile Spew");
Object.assign(vd.items[0].system.props, { cost: "", effect_table: {}, on_activate_effect_ref: "", post_damage_effect_ref: "" });
vd.system.props.action_pattern_table = { 0: { ...Object.values(vd.system.props.action_pattern_table)[0], action_pattern_name: "Bile Spew", action_pattern_condition: "always", action_pattern_cooldown: "0", action_pattern_string: "" } };
const viper = await Actor.create(vd);
const vskill = viper.items.getName("Bile Spew") ?? [...viper.items][0];
out.vskill = [...viper.items].map((i) => [i.name, i.system.props.skill_target, i.system.props.damage_bonus]);
const combat = () => { const d = FUCompanion.api.experimental.battleDirector.getActiveDirector()?.dCombat; return (Array.isArray(d?.combatants) ? d.combatants : Object.values(d?.combatants ?? {})).map((c) => c.actor ?? c.actorDoc ?? c.token?.actor).filter(Boolean); };
async function fight(tag, low) {
  const rec = out[tag]; rec.hp = []; let once = false;
  const h1 = Hooks.on("updateActor", (a, ch) => { const v = ch?.system?.props?.current_hp; if (v !== undefined) { rec.hp.push([a.name, Number(v)]); } });
  const h2 = Hooks.on("createToken", async (t) => {
    if (!/Fairy/.test(t.name) || once) return; once = true;
    for (let i = 0; i < 80 && !combat().some((a) => a.effects.find((e) => e.name === "Fairy's Grace")); i++) await wait(100);
    rec.fairyMax = Number(t.actor?.system?.props?.max_hp); 
    rec.grace = Object.fromEntries(combat().map((a) => [a.name, !!a.effects.find((e) => e.name === "Fairy's Grace")]));
    rec.bake = Object.values(combat().find((a) => /Blanche/.test(a.name))?.effects.find((e) => e.name === "Fairy's Grace")?.flags?.[NS]?.reactionConfig?.effect_table ?? {}).find((r) => r.effect_label === "fg_heal")?.grant_amount;
    if (tag === "C") {
      const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`); const DF = await import(`/modules/${NS}/scripts/battle-director/deferred-followups.js`);
      // Fey Light, straight: Drakoza (undead) is the lowest ally by %, Keren next.
      const by = (n) => combat().find((x) => x.name.startsWith(n)); const hpOf = (n) => Number(by(n).system.props.current_hp);
      await by("Drakoza").update({ "system.props.current_hp": "5" }); await by("Keren").update({ "system.props.current_hp": "20" });
      const fl = t.actor.items.find((i) => i.name === "Fey Light");
      const ctx = () => ({ casterActor: t.actor, reactorActor: t.actor, reactorToken: t, skill: fl, payload: {}, isPassive: true, effect_table: fl.system.props.effect_table, runtimeEffectTable: fl.system.props.effect_table, resolvedTargets: new Map(), director: FUCompanion.api.experimental.battleDirector.getActiveDirector(), dCombat: FUCompanion.api.experimental.battleDirector.getActiveDirector()?.dCombat });
      await SE.applyEffectByLabel("fl_heal_do", ctx()); await wait(500);
      rec.fl = { keren: hpOf("Keren"), drakoza: hpOf("Drakoza") };
      const coll = DF.openFollowUpCollector(); rec.two = {};
      for (const n of ["Keren", "Hina"]) {
        const a = combat().find((x) => x.name.startsWith(n)); const tok = a.token ?? a.getActiveTokens?.(false, true)?.[0] ?? canvas.scene.tokens.find((x) => x.actor?.uuid === a.uuid);
        await SE.applyDamageToTarget({ target: a, damage: Number(a.system.props.current_hp) + 40, affinity: "NA", resource: "hp", targetName: a.name, tokenUuid: tok?.uuid, deferFollowUps: coll });
        rec.two[n] = Number(a.system.props.current_hp);
      }
      rec.two.chains = coll.length;
      await DF.runCollectedFollowUps(coll); DF.closeFollowUpCollector(coll);
      rec.two.kerenAfter = Number(combat().find((x) => x.name.startsWith("Keren")).system.props.current_hp);
      await wait(1500); rec.two.fairyOnField = combat().some((x) => x.name === "Fairy" && Number(x.system.props.current_hp) > 0);
    }
    if (low) { for (const a of combat()) if (/Keren|Blanche|Fairy/.test(a.name)) await a.update({ "system.props.current_hp": "5" }); rec.lowSet = true; }
  });
  try { await FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: viper.uuid, quantity: 1 }], party: [hina.uuid, bl.uuid, ke.uuid], maxRounds: 2, reactions: low ? "apply" : "apply", guests: false, startingZp: 0, pace: "fast",
    scripts: [...[hina, bl, ke].map((a) => ({ caster: a.uuid, skill: "Guard", targets: "self" }))] }); } catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 500)); }
  Hooks.off("updateActor", h1); Hooks.off("createToken", h2);
  rec.lines = out.lines.splice(0);
  await wait(2000);
}
await fight("A", false);
ok("Fairy spawns with 20 + half level", out.A.fairyMax === 20 + Math.floor(Number(hina.system.props.level) / 2), out.A.fairyMax);
const gr = out.A.grace ?? {};
ok("only PCs carry the save", Object.entries(gr).filter(([n]) => /Hina|Blanche|Keren/.test(n)).length === 3 && Object.entries(gr).every(([n, v]) => v === /Hina|Blanche|Keren/.test(n)), gr);
ok("heal uses the wearer's level (baked)", out.A.bake === String(20 + Number(hina.system.props.level)), out.A.bake);
await fight("B", true);
{
  const dmg = (x, n) => x.lines.filter((l) => l.includes("Bile Spew: applied ") && l.includes(" dmg to " + n)).map((l) => Number(l.split("applied ")[1].split(" ")[0]));
  const a = dmg(out.A, "Fairy"), g = dmg(out.A, "King Gorger");
  ok("a multi-target hit deals the Fairy half", a.length >= 1 && g.length >= 1 && a[0] === Math.floor(g[0] / 2), { fairy: a, gorger: g });
  const saves = out.B.lines.filter((l) => /damage-reaction: .*Fairy's Grace/.test(l));
  ok("one save in the whole fight, even with several PCs at 5 HP", saves.length === 1, saves);
  ok("one party heal, undead Drakoza left out", out.B.lines.filter((l) => /fg_heal" applied 68/.test(l)).length === 1 && !out.B.lines.some((l) => /undead reversal/.test(l)));
}
out.C = {}; await fight("C", false);
ok("Fey Light skips the undead ally at 5 HP and heals Keren (20 + 34)", out.C.fl?.keren === 54 && out.C.fl?.drakoza === 5, out.C.fl);
ok("two lethal hits in one attack: only the first is saved, one chain, Fairy leaves", out.C.two?.Keren === 1 && out.C.two?.Hina === 0 && out.C.two?.chains === 1 && out.C.two?.fairyOnField === false, out.C.two);
console.log = oL;
return out;
