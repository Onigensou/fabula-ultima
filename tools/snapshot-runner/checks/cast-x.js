// Cast X (2026-12-01): declare, tick, go off, accelerate, break, round-end payout, refund. Real sim battles.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-battle --port 30196 --code <ref> --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], runs: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let lines = [];
const grab = (a) => { const s = a.map((x) => (typeof x === "string" ? x : "")).join(" "); if (/cast-x|spends the turn|TURN_START — |ROUND_END|threw|FREE_ACTION_WINDOW: start|Error/i.test(s) && lines.length < 1500) lines.push(s.slice(0, 220)); };
for (const k of ["log", "warn", "error", "debug"]) { const o = console[k]; console[k] = (...a) => { grab(a); return o.apply(console, a); }; }
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const hina = game.actors.getName("Hina"), bl = game.actors.getName("Blanche"), ke = game.actors.getName("Keren"), za = game.actors.getName("Zarg");
for (const a of [hina, bl, ke, za]) await a.update({ "system.props.current_hp": a.system.props.max_hp, "system.props.current_mp": a.system.props.max_mp });
// a Cast spell on Hina: copy a damaging spell she has
const base = [...hina.items].find((i) => String(i.system.props.skill_type).toLowerCase() === "spell" && /one/i.test(i.system.props.skill_target ?? "") && i.system.props.type_damage);
out.base = base?.name;
const sd = base.toObject(); delete sd._id;
sd.name = "Test Cast"; Object.assign(sd.system.props, { cost: "10 MP", cast_time: 10, skill_target: "One Enemy", on_activate_effect_ref: "", post_damage_effect_ref: "", effect_table: {} });
const [spell] = await hina.createEmbeddedDocuments("Item", [sd]);
out.castTime = spell.system.props.cast_time;
// a weak punching bag
const vd = game.actors.getName("Imp").toObject(); delete vd._id; vd.name = "Bag";
Object.assign(vd.system.props, { max_hp: 9000, current_hp: 9000 });
const bag = await Actor.create(vd);
const sim = FUCompanion.api.experimental.sim;
async function fight(tag, opts, { onTick = null } = {}) {
  lines = [];
  const ev = [];
  const simName = (a) => String(a?.name ?? "").replace(/ \[SIM\]/, "");
  const hc = Hooks.on("createActiveEffect", (e) => { const c = e.flags?.[NS]?.cast; if (c) ev.push({ k: "start", who: simName(e.parent), x: c.x, paid: c.paid, left: c.turnsLeft, mp: Number(e.parent.system.props.current_mp) }); });
  const hu = Hooks.on("updateActiveEffect", (e, ch) => { const c = ch?.flags?.[NS]?.cast; if (c) ev.push({ k: "tick", pts: c.points, left: c.turnsLeft, boost: c.boost, endured: c.endured }); });
  const hd = Hooks.on("deleteActiveEffect", (e, o) => { if (e.flags?.[NS]?.cast) ev.push({ k: "end", how: o.fuCast, why: o.fuCastReason ?? null, mp: Number(e.parent?.system?.props?.current_mp) }); });
  const ha = Hooks.on("fu-director-action", (a) => ev.push({ k: "act", who: a.actorName, kind: a.actionKind, name: a.actionName, t: a.targetNames }));
  const stop = onTick ? onTick(ev) : null;
  try { await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 0, pace: "fast", party: [hina.uuid, bl.uuid, ke.uuid, za.uuid], enemies: [{ uuid: bag.uuid, quantity: 4 }], maxRounds: 3, ...opts }), wait(240000).then(() => { throw new Error("TIMEOUT " + tag); })]); }
  catch (e) { out.errors.push(tag + ": " + String(e?.stack ?? e).slice(0, 400)); }
  stop?.();
  Hooks.off("createActiveEffect", hc); Hooks.off("updateActiveEffect", hu); Hooks.off("deleteActiveEffect", hd); Hooks.off("fu-director-action", ha);
  out.runs[tag] = { ev, lines: lines.filter((l) => !/TURN_START — /.test(l)).slice(0, 120) };
  await wait(1500);
  return ev;
}
const guard = (a) => ({ caster: a.uuid, skill: "Guard", targets: "self" });
const script = [{ caster: hina.uuid, skill: "Test Cast", targets: "enemy", once: true }, guard(bl), guard(ke), guard(za)];
// A: normal cast
{
  // Bag does nothing dangerous: make the check un-failable with Focus
  await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "TestFocus", changes: [{ key: "cast_focus", mode: 2, value: "500" }], flags: { [NS]: { crossScene: true } } }]);
  const ev = await fight("A", { scripts: script });
  const s = ev.find((e) => e.k === "start");
  ok("A cast starts and pays 10 MP", s && s.x === 10 && Number(s.paid?.mp) === 10, s);
  const end = ev.find((e) => e.k === "end");
  ok("A goes off", end?.how === "fired", end);
  const i = ev.indexOf(end);
  const rel = ev.find((e) => e.k === "act" && e.name === "Test Cast" && e.kind === "Skill");
  ok("A releases as a normal Skill action", !!rel, rel);
  ok("A points only rise and reach 10", (() => { const t = ev.slice(0, i).filter((e) => e.k === "tick" && e.pts != null).map((e) => e.pts); return t.length && t.every((v, n) => !n || v > t[n - 1]) && t.at(-1) >= 9.99; })(), ev.filter((e) => e.k === "tick").map((e) => [e.pts, e.left, e.boost]));
  ok("A no double pay", (() => { const e2 = ev.filter((e) => e.k === "end")[0]; return e2 && s && e2.mp === s.mp; })(), { start: s?.mp, end: end?.mp });
}
// B: break by damage (Focus -500)
{
  const f = hina.effects.getName("TestFocus"); await f.update({ changes: [{ key: "cast_focus", mode: 2, value: "-500" }] });
  let done = false;
  const ev = await fight("B", { scripts: script, maxRounds: 2 }, { onTick: () => {
    const h = Hooks.on("createActiveEffect", async (e) => {
      if (!e.flags?.[NS]?.cast || done) return; done = true;
      const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
      const d = FUCompanion.api.experimental.battleDirector.getActiveDirector();
      await wait(50);
      const a = e.parent; const tok = canvas?.scene?.tokens?.find?.((t) => t.actor?.uuid === a.uuid) ?? game.scenes.find((x) => x.tokens.some((t) => t.actorId === a.id))?.tokens.find((t) => t.actorId === a.id);
      d.ctx._postResolveTriggers ??= [];
      SE.fireResourceChangeTrigger({ director: d, actor: a, tokenUuid: tok?.uuid, resource: "hp", direction: "loss", amount: 40, cause: "damage", isDamage: true });
    });
    return () => Hooks.off("createActiveEffect", h);
  } });
  const end = ev.find((e) => e.k === "end");
  ok("B breaks on damage, no refund", end?.how === "broken" && end.why === "damage", end);
}
// C: Stunned-like block (disable_action All) breaks with no roll
{
  const f = hina.effects.getName("TestFocus"); await f.update({ changes: [{ key: "cast_focus", mode: 2, value: "500" }] });
  let done = false;
  const ev = await fight("C", { scripts: script, maxRounds: 2 }, { onTick: () => {
    const h = Hooks.on("createActiveEffect", async (e) => {
      if (!e.flags?.[NS]?.cast || done) return; done = true; await wait(80);
      await e.parent.createEmbeddedDocuments("ActiveEffect", [{ name: "Silence", changes: [{ key: "disable_action", mode: 5, value: "Spell" }] }]);
    });
    return () => Hooks.off("createActiveEffect", h);
  } });
  const end = ev.find((e) => e.k === "end");
  ok("C a status that blocks Spells breaks it", end?.how === "broken" && /silence/i.test(end.why ?? ""), end);
}
// D: only the caster on its side, long cast: every own turn accelerates
{
  await spell.update({ "system.props.cast_time": 20 });
  const ev = await fight("D", { scripts: [script[0]], party: [hina.uuid], enemies: [{ uuid: bag.uuid, quantity: 1 }], maxRounds: 5 });
  const t = ev.filter((e) => e.k === "tick" && e.pts != null);
  ok("D own turns add 5", t.some((e) => e.boost >= 1), t.map((e) => [e.pts, e.boost]));
  ok("D goes off", ev.find((e) => e.k === "end")?.how === "fired", ev.filter((e) => e.k === "end"));
}
// E: battle ends mid-cast: refund
{
  await spell.update({ "system.props.cast_time": 30 });
  const ev = await fight("E", { scripts: script, maxRounds: 1 });
  const end = ev.find((e) => e.k === "end"), s = ev.find((e) => e.k === "start");
  ok("E battle end gives the MP back", end?.how === "ended" && end.mp === (s?.mp ?? 0) + 10, { s, end });
}
// F: a Cast item is refused while casting (shared availability reading)
{
  const F = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
  const r0 = F.evaluateSkillAvailability({ actor: hina, skill: spell });
  await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "Casting", flags: { [NS]: { cast: { x: 10, points: 1 } } } }]);
  const r1 = F.evaluateSkillAvailability({ actor: hina, skill: spell });
  ok("F second Cast refused", r0.available && !r1.available && r1.reason === "Already casting", { r0, r1 });
}
return out;
