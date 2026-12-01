// Attack takeovers (2026-12-02): the migration's result and real sim battles through the FSM, recording every move-engine run.
// Runner only (writes to the throwaway world).
//   node run.mjs --snapshot snap-core --port 30171 --code <sha> --fast --eval checks/attack-takeover.js --dump out.json
// globalThis.__ATK = { only: ["bone", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__ATK ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {} };
for (let i = 0; i < 120 && !game.items.getName("Bone Crusher")?.getFlag(NS, "attackTakeover"); i++) await wait(250);
const A = await import(BD + "attack-takeover-anims.js");
for (const c of Object.values(A.CLIPS)) if (c.url.includes("/pixelfx/")) c.url = "/_corelab/" + c.url.split("/").pop();   // not on Forge yet
const V = await import(BD + "attack-takeover-rules.js");
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-02-attack-takeovers.js");
for (const n of Object.keys(M.TAKEOVERS)) { const all = [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)].filter((i) => i.name === n);
  out.migration[n] = { copies: all.length, flagged: all.filter((i) => i.getFlag(NS, "attackTakeover")).length, script: all.filter((i) => String(i.system?.props?.animation_script ?? "").trim()).length }; }
out.migration.second = (await M.migrate(game)).slice(0, 5);   // idempotent: nothing left to write

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner && String(a.system?.props?.main_hand ?? "").trim());
const ES = await import(BD + "equipment-swap.js");
async function strip(a) { const ids = a.effects.filter((e) => e.flags?.[NS]?.innerWellspring || /wellspring/i.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "atkTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.atkTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
async function arm(a, weapon, skills, target) {
  await strip(a); const w = await give(a, weapon, target ? { system: { props: { skill_target: target } } } : {});
  await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true });
  for (const s of skills) if (!a.items.getName(s)) await give(a, game.items.find((i) => i.name === s && i.type === "equippableItem"), { system: { props: { level: 1 } } });
  await a.update({ "system.props.current_mp": a.system.props.max_mp }); return w; }
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    await arm(a, game.items.get(o.weapon) ?? game.items.getName(o.weapon), o.skills, o.target);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = (o.dice ?? [[9, 12, 8, 12]]); const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); return orig(k, s); };
    const otake = SM.takePickHint.bind(SM); if (o.choice) SM.takePickHint = () => ({ label: o.choice });
    const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (/Counterattack|Crossfire|Hawkeye|→ Guard|Bone|Breach|Bladestorm|Barrage|Warning|Tempest/.test(t)) L.push((k + ": " + t).slice(0, 170)); if (/→ Guard/.test(t)) for (const x of o.foeDice ?? []) SM.armDice(x[0], x[1], x[2], x[3]); return onote(k, t, ...z); };
    const L = []; globalThis.__MOVE_RUNS = []; globalThis.__MOVE_TRACE_ON = true; const nums = [];
    const hk = Hooks.on("fuDamageNumberEmitted", (d) => nums.push(`${d?.kind ?? ""}:${d?.amount ?? d?.value ?? ""}`));
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (/takeover|ANIMATION:|card reaction|play_animation|add_target|Crossfire|threw/i.test(t)) L.push(t.slice(0, 170)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: o.enemies ?? [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: o.action ?? "Attack", attack: !o.action || o.action === "Attack", guard: o.action === "Guard", targets: o.targets ?? (o.action === "Guard" ? "self" : "enemy"), once: false }, ...(o.foeAttacks ? [{ caster: game.actors.getName(o.foeAttacks).uuid, name: o.foeAttacks, skill: "Attack", attack: true, targets: "enemy", once: false }] : [])] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("fuDamageNumberEmitted", hk); if (lg) lg.push = push;
    for (let i = 0; i < 80 && (globalThis.__MOVE_RUNS || []).some((x) => x.wallMs == null); i++) await wait(100);
    res.simOk = !!r; res.nums = nums; res.log = L.slice(0, 24);
    res.runs = (globalThis.__MOVE_RUNS || []).map((x) => ({ key: x.key, variant: String(x.variant ?? "").slice(0, 600), gate: x.gate, total: x.total, wallMs: x.wallMs, beats: (x.trace || []).filter((e) => e.type === "beat").map((e) => e.name), sfx: (x.trace || []).filter((e) => e.type === "sfx").map((e) => e.key + (e.missing ? "!" : "")).join(" "), result: x.result && (x.result.hit ? "hit" : "miss"), warnings: x.warnings }));
    globalThis.__MOVE_RUNS = null;
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios[label] = res;
}
const SW = O.sword ?? "Bronze Sword", BOW = O.bow ?? "Shortbow", HIT = [[9, 12, 8, 12]], MISS = [[1, 12, 1, 12]], CRIT = [[6, 12, 6, 12]];
await run("plain", { who: "Blanche", weapon: SW, skills: [], dice: HIT });
await run("bone", { who: "Blanche", weapon: SW, skills: ["Bone Crusher"], force: ["Bone Crusher"], dice: HIT });
await run("bone-miss", { who: "Blanche", weapon: SW, skills: ["Bone Crusher"], force: ["Bone Crusher"], dice: MISS });
await run("bone-crit", { who: "Blanche", weapon: SW, skills: ["Bone Crusher"], force: ["Bone Crusher"], dice: CRIT });
await run("storm", { who: "Blanche", weapon: SW, skills: ["Bladestorm"], force: ["Bladestorm"], foes: 2, dice: HIT });
await run("storm-bone", { who: "Blanche", weapon: SW, skills: ["Bladestorm", "Bone Crusher"], force: ["Bladestorm", "Bone Crusher"], foes: 2, dice: HIT });
await run("tempest", { who: "Blanche", weapon: SW, target: "Up to three creatures", skills: ["Tempest Strike"], foes: 1, dice: HIT });
await run("tempest-two", { who: "Blanche", weapon: SW, target: "Up to two creatures", skills: ["Tempest Strike"], foes: 2, dice: HIT });
await run("tempest-none", { who: "Blanche", weapon: SW, skills: ["Tempest Strike"], dice: HIT });
await run("breach", { who: "Blanche", weapon: SW, skills: ["Breach"], action: "Breach", force: ["Breach"], dice: HIT });
await run("breach-bone", { who: "Blanche", weapon: SW, skills: ["Breach", "Bone Crusher"], action: "Breach", force: ["Breach", "Bone Crusher"], dice: HIT });
await run("bone-mp", { who: "Blanche", weapon: SW, skills: ["Bone Crusher"], force: ["Bone Crusher"], choice: "Drain Mind Points", dice: HIT });
await run("barrage", { who: "Zarg", weapon: BOW, skills: ["Barrage"], force: ["Barrage"], foes: 2, dice: HIT });
await run("warning", { who: "Zarg", weapon: BOW, skills: ["Warning Shot"], force: ["Warning Shot"], dice: HIT });
await run("barrage-warning", { who: "Zarg", weapon: BOW, skills: ["Barrage", "Warning Shot"], force: ["Barrage", "Warning Shot"], foes: 2, dice: HIT });
// Chain (Tommy Gun) and a weapon with its own script keep their animation; only the effect plays
await run("chain", { who: "Zarg", weapon: "Tommy Gun", skills: ["Warning Shot"], force: ["Warning Shot"], foes: 2, dice: HIT });
// spear / heavy / thrown looks
await run("spear", { who: "Blanche", weapon: "Light Spear", skills: ["Bone Crusher"], force: ["Bone Crusher"], dice: HIT });
await run("pistol", { who: "Zarg", weapon: "Pistol", skills: ["Barrage"], force: ["Barrage"], foes: 2, dice: HIT });
// enemy turns
const NPC = (n, q = 1) => [{ uuid: game.actors.getName(n).uuid, quantity: q }];
await run("counter", { who: "Blanche", weapon: SW, skills: ["Counterattack"], action: "Guard", force: ["Counterattack"], enemies: NPC("Dire Orc", 3), rounds: 2, dice: [null], foeDice: [[6, 12, 4, 12], [6, 12, 4, 12]] });
await run("counter-miss", { who: "Blanche", weapon: SW, skills: ["Counterattack"], action: "Guard", force: ["Counterattack"], enemies: NPC("Dire Orc", 3), rounds: 2, dice: [null], foeDice: [[1, 12, 3, 12], [1, 12, 3, 12]] });
await run("crossfire", { who: "Zarg", weapon: BOW, skills: ["Crossfire"], action: "Guard", force: ["Crossfire"], enemies: NPC("Bandit Archer", 3), foeAttacks: "Bandit Archer", rounds: 2, dice: [[5, 12, 4, 12]] });
await run("hawkeye", { who: "Zarg", weapon: BOW, skills: ["Hawkeye"], action: "Guard", force: ["Hawkeye"], dice: HIT });
await run("hawkeye-snap", { who: "Zarg", weapon: BOW, skills: ["Hawkeye"], action: "Guard", force: ["Hawkeye"], choice: "Free attack", rounds: 2, dice: HIT });
await run("cinematic", { who: "Blanche", weapon: O.cine ?? "Gunblade", skills: ["Bone Crusher"], force: ["Bone Crusher"], dice: HIT });
return out;
