// Core book skills wave 2 (2026-12-02): the migration's result and real sim battles through the FSM.
// Runner only (writes to the throwaway world).
//   node run.mjs --snapshot snap-w2 --port 30172 --code <sha> --fast --eval checks/core-wave2.js --dump out.json
// globalThis.__W2 = { only: ["heart", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__W2 ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {}, static: {} };
for (let i = 0; i < 120 && !game.items.getName("Heartbreaker")?.getFlag(NS, "attackTakeover"); i++) await wait(250);
const A = await import(BD + "attack-takeover-anims.js");
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-02-core-wave2.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
for (const n of Object.keys(M.SPEC ?? {})) out.migration[n] = all().filter((i) => i.name === n).length;
for (const n of ["Heartbreaker", "Fleeting Moment", "Withstand", "Disarming Rhetoric", "Repetition", "Monkey Grip"]) { const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
  out.migration[n + " (world)"] = w ? { flags: Object.keys(w.flags?.[NS] ?? {}), rows: Object.values(w.system.props.effect_table ?? {}).filter((r) => r && !r.$deleted).map((r) => r.effect_label), reactions: Object.values(w.system.props.reaction_config_table ?? {}).filter((r) => r && !r.$deleted).length, aes: w.effects.map((e) => e.name) } : null; }
out.migration.variantCost = [...new Set(all().filter((i) => i.name === "Bind and Summon (variant)").map((i) => Object.values(i.system.props.effect_table ?? {}).find((r) => r?.effect_label === "arcanum_control")?.summon_cost_formula))];
out.migration.second = (await M.migrate(game)).slice(0, 5);

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner && String(a.system?.props?.main_hand ?? "").trim());
const ES = await import(BD + "equipment-swap.js");
async function strip(a) { const ids = a.effects.filter((e) => e.flags?.[NS]?.innerWellspring || /wellspring/i.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "w2Test")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.w2Test`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const skillItem = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem");
async function arm(a, weapon, skills, o = {}) {
  await strip(a);
  if (weapon) { const w = await give(a, weapon, o.target ? { system: { props: { skill_target: o.target } } } : {}); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
  for (const s of skills) if (!a.items.getName(s)) await give(a, skillItem(s), { system: { props: { level: o.sl ?? 1 } } });
  const bond = o.bond ? { "system.props.bond_temp": o.bond, "system.props.emotion_temp_1": "admiration", "system.props.emotion_temp_2": o.bondStr >= 2 ? "loyalty" : "", "system.props.emotion_temp_3": o.bondStr >= 3 ? "affection" : "" }
    : { "system.props.bond_temp": "", "system.props.emotion_temp_1": "", "system.props.emotion_temp_2": "", "system.props.emotion_temp_3": "" };
  await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_hp": o.hp ?? a.system.props.max_hp, ...bond }); }
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    await arm(a, o.weapon ? (game.items.get(o.weapon) ?? game.items.getName(o.weapon)) : null, o.skills, o);
    if (o.before) await o.before(a, res);
    const hp0 = a.system.props.current_hp, mp0 = a.system.props.current_mp;
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = (o.dice ?? [[9, 12, 8, 12]]); const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); return orig(k, s); };
    const otake = SM.takePickHint.bind(SM); if (o.choice) SM.takePickHint = () => ({ label: o.choice });
    const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (/Heartbreaker|Fleeting|Withstand|Disarm|Repetition|Condemn|Counterattack|→ Guard|leave|defeat/i.test(t)) L.push((k + ": " + t).slice(0, 170)); if (/→ Guard/.test(t)) for (const x of o.foeDice ?? []) SM.armDice(x[0], x[1], x[2], x[3]); return onote(k, t, ...z); };
    globalThis.__MOVE_RUNS = []; globalThis.__MOVE_TRACE_ON = true; const nums = [];
    const hk = Hooks.on("fuDamageNumberEmitted", (d) => nums.push(`${d?.kind ?? ""}:${d?.amount ?? d?.value ?? ""}`)); const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (/Withstand|Heartbreaker|Repetition|Monkey/.test(e.name)) made.push((e.parent?.name ?? "?") + ": " + e.name); });
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if ((O.logAll && /dr_|consume_resource|targeting|fm_dmg|adjust_damage|Fleeting|Counterattack|HRb|free attack/i.test(t)) || /takeover|ANIMATION:|play_animation|leave_combat|walked|free_action|Defeated|counts-as|threw|fm_dmg|hb_dmg|Fleeting|Heartbreaker|GRANTED/i.test(t)) L.push(t.slice(0, 170)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: o.enemies ?? [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: o.action ?? "Attack", attack: !o.action || o.action === "Attack", guard: o.action === "Guard", targets: o.targets ?? (o.action === "Guard" ? "self" : "enemy"), once: o.once ?? false }, ...(o.foeAttacks ? [{ caster: game.actors.getName(o.foeAttacks).uuid, name: o.foeAttacks, skill: "Attack", attack: true, targets: "enemy", once: false }] : [])] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("fuDamageNumberEmitted", hk); Hooks.off("createActiveEffect", hk2); res.made = made; if (lg) lg.push = push;
    for (let i = 0; i < 80 && (globalThis.__MOVE_RUNS || []).some((x) => x.wallMs == null); i++) await wait(100);
    res.simOk = !!r; res.outcome = r?.outcome ?? r?.result ?? null; res.nums = nums; res.log = L.slice(0, O.logN ?? 26);
    res.hp = [hp0, a.system.props.current_hp]; res.mp = [mp0, a.system.props.current_mp]; res.aes = a.effects.filter((e) => /Withstand|Heartbreaker|Repetition/.test(e.name)).map((e) => e.name);
    res.runs = (globalThis.__MOVE_RUNS || []).map((x) => ({ key: x.key, variant: String(x.variant ?? "").slice(0, 300), gate: x.gate, total: x.total, wallMs: x.wallMs, beats: (x.trace || []).filter((e) => e.type === "beat").map((e) => e.name), sfx: (x.trace || []).filter((e) => e.type === "sfx" && e.missing).map((e) => e.key + "!").join(" "), warnings: x.warnings }));
    if (o.after) await o.after(a, res, r);
    globalThis.__MOVE_RUNS = null;
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios[label] = res;
}
const SW = O.sword ?? "Bronze Sword", HIT = [[9, 12, 8, 12]], MISS = [[1, 12, 1, 12]];
const FOE = "Test Target Enemy";
// Heartbreaker
await run("heart", { who: "Blanche", weapon: SW, skills: ["Heartbreaker"], force: ["Heartbreaker"], bond: FOE, bondStr: 2, dice: HIT });
await run("heart-nobond", { who: "Blanche", weapon: SW, skills: ["Heartbreaker"], force: ["Heartbreaker"], dice: HIT });
await run("heart-miss", { who: "Blanche", weapon: SW, skills: ["Heartbreaker"], force: ["Heartbreaker"], bond: FOE, bondStr: 2, dice: MISS });
await run("heart-tempest", { who: "Blanche", weapon: SW, target: "Up to two creatures", skills: ["Heartbreaker", "Tempest Strike"], force: ["Heartbreaker", "Tempest Strike"], bond: FOE, bondStr: 1, dice: HIT });
await run("heart-bone", { who: "Blanche", weapon: SW, skills: ["Heartbreaker", "Bone Crusher"], force: ["Heartbreaker", "Bone Crusher"], bond: FOE, bondStr: 1, dice: HIT });
// Fleeting Moment (sword Counterattack)
const NPC = (n, q = 1) => [{ uuid: game.actors.getName(n).uuid, quantity: q }];
await run("counter-sword", { who: "Blanche", weapon: SW, skills: ["Counterattack"], action: "Guard", force: ["Counterattack"], enemies: NPC("Dire Orc", 3), rounds: 2, dice: [null, [10, 12, 7, 12]], foeDice: [[6, 12, 4, 12], [6, 12, 4, 12]] });
await run("fleeting", { who: "Blanche", weapon: SW, skills: ["Counterattack", "Fleeting Moment"], action: "Guard", force: ["Counterattack"], enemies: NPC("Dire Orc", 3), rounds: 2, dice: [null, [10, 12, 7, 12]], foeDice: [[6, 12, 4, 12], [6, 12, 4, 12]] });
await run("fleeting-heavy", { who: "Blanche", weapon: O.heavy ?? "Iron Hammer", skills: ["Counterattack", "Fleeting Moment"], action: "Guard", force: ["Counterattack"], enemies: NPC("Dire Orc", 3), rounds: 2, dice: [null], foeDice: [[6, 12, 4, 12], [6, 12, 4, 12]] });
// Withstand
await run("withstand", { who: "Blanche", weapon: SW, skills: ["Withstand"], sl: 3, action: "Guard", bond: "Hina", bondStr: 2, hp: 40, dice: HIT });
await run("withstand-wlp", { who: "Blanche", weapon: SW, skills: ["Withstand"], sl: 3, action: "Guard", bond: "Hina", bondStr: 2, hp: 40, choice: "Willpower", dice: HIT });
// Disarming Rhetoric (a Shaken soldier, then one that is not)
const shaken = async (a, res) => { res.foe = FOE; };
await run("disarm", { who: "Hina", skills: ["Disarming Rhetoric"], action: "Disarming Rhetoric", targets: "enemy", once: true, enemies: NPC(O.soldier ?? "Dire Orc", 1), rounds: 1, dice: HIT,
  before: async () => { const foe = game.actors.getName(O.soldier ?? "Dire Orc"); out.static.soldierRank = foe?.system?.props?.npc_rank ?? foe?.system?.props?.rank; out.static.soldierLevel = foe?.system?.props?.level;
    globalThis.__W2_HP = foe.system.props.current_hp; await foe.update({ "system.props.current_hp": Math.floor(foe.system.props.max_hp / 2) }); },
  after: async (a, res) => { const foe = game.actors.getName(O.soldier ?? "Dire Orc"); await foe.update({ "system.props.current_hp": globalThis.__W2_HP }); res.foeTokensLeft = canvas.tokens.placeables.filter((t) => t.actor?.name === foe.name).length; } });
await run("disarm-healthy", { who: "Hina", skills: ["Disarming Rhetoric"], action: "Disarming Rhetoric", targets: "enemy", once: true, enemies: NPC(O.soldier ?? "Dire Orc", 1), rounds: 1, dice: HIT,
  after: async (a, res) => { res.foeTokensLeft = canvas.tokens.placeables.filter((t) => t.actor?.name === (O.soldier ?? "Dire Orc")).length; } });
// Repetition
await run("repetition", { who: "Hina", skills: ["Condemn", "Repetition"], action: "Condemn", targets: "enemy", once: true, force: ["Repetition"], choice: "Shaken", dice: [[9, 12, 8, 12], [9, 12, 8, 12], [9, 12, 8, 12], [9, 12, 8, 12]] });
// Monkey Grip (no battle): a two-handed heavy weapon in one hand
{ const HS = await import("/modules/fabula-ultima-companion/scripts/shared/hand-slots.js"); const a = pc("Blanche"); await strip(a);
  const heavy = game.items.find((i) => /two/i.test(String(i.system?.props?.hand_slots ?? "")) && String(i.system?.props?.category ?? "").toLowerCase() === "heavy");
  const before = HS.isTwoHandedFor(a, heavy); await give(a, skillItem("Monkey Grip")); const after = HS.isTwoHandedFor(a, heavy);
  const bow = game.items.find((i) => /two/i.test(String(i.system?.props?.hand_slots ?? "")) && String(i.system?.props?.category ?? "").toLowerCase() === "bow");
  out.static.monkeyGrip = { heavy: heavy?.name, twoHandedBefore: before, twoHandedAfter: after, bow: bow?.name, bowStillTwoHanded: bow ? HS.isTwoHandedFor(a, bow) : null, cats: HS.oneHandCategories(a) }; await strip(a); }
return out;
