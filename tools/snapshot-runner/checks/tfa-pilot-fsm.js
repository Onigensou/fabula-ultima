// TFA Pilot pass 2 (2026-12-15): the reaction skills through the FSM — Overload Burst, Steel Witch, Flexible Configuration
// (Guard), Dynamic Synchronization, Counterstrike. Runner only.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tfapilot \
//     --port 30371 --code feat/tfa-pilot --fast --eval <this file> --dump out.json
// globalThis.__TFP2 = { only: ["overload", …], logAll: true } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__TFP2 ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const coreOf = (id) => game.items.find((i) => i.flags?.[NS]?.coreAction === id);
for (let i = 0; i < 160 && !coreOf("objective:pilot_board"); i++) await wait(250);
const P = FUCompanion.api.pilot; const R = P.rules;
const out = { scenarios: {}, errors: [] };
const oerr = console.error; console.error = (...x) => { out.errors.push(x.map((e) => String(e?.stack ?? e)).join(" ").slice(0, 300)); return oerr(...x); };

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const master = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !/weapon|armor|shield|accessory/i.test(String(i.system?.props?.item_type ?? "")));
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
const ES = await import(BD + "equipment-swap.js");
const PILOT_SKILLS = ["Personal Vehicle", "Compression Tech", "Heart in the Engine", "Flexible Configuration", "Steel Witch", "Overload Burst", "Dynamic Synchronization"];
const FX = /^(Driving|Aboard|Seat Offer|Flying|Vehicle Stowed|Overdrive|Brace|Synchronized|Overload Spent|Steel Witch Used|Witch Spark|Witch Mend|Crisis)$/;
async function strip(a) {
  const old = a.items.filter((i) => i.getFlag(NS, "tfpTest") || i.getFlag(NS, "pilotModule")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old);
  const fx = a.effects.filter((e) => FX.test(e.name)).map((e) => e.id); if (fx.length) await a.deleteEmbeddedDocuments("ActiveEffect", fx);
  await a.update({ [`flags.${NS}.-=pilot`]: null, [`flags.${NS}.-=tfaVehicle`]: null });
}
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.tfpTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
async function setupPilot(a, vehicle, { skills = PILOT_SKILLS, hp = null } = {}) {
  await strip(a);
  const sword = await give(a, weaponItem("Bronze Sword"));
  await ES.applyEquipmentSwap(a, { main: sword.id, off: null }); if (!sword.system?.props?.isEquipped) await sword.update({ "system.props.isEquipped": true });
  for (const s of skills) if (!a.items.getName(s)) await give(a, master(s), { system: { props: { level: 1 } } });
  await P.save(a, vehicle);
  await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_hp": hp ?? a.system.props.max_hp, "system.props.current_ip": 6, "system.props.shield_value": 0 });
}
const VEH = { frame: "mecha", name: "Test Mecha", owned: ["machinegun", "standard", "counterstrike", "targeting", "seat"], en: ["machinegun", "standard", "counterstrike"], hands: { main: "machinegun", off: null } };

async function run(label, o) {
  if (!want(label)) return;
  const res = { err: null }; const party = (o.party ?? [o.who]).map(pc); const a = pc(o.who);
  try {
    for (const [who, spec] of Object.entries(o.pilots ?? { [o.who]: {} })) await setupPilot(pc(who), spec.vehicle ?? VEH, spec);
    if (o.before) await o.before(a, res);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = o.dice ?? [[9, 12, 8, 12]]; const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); (res.decl ??= []).push(String(k).slice(0, 40)); return orig(k, s); };
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const L = []; const RX = /pilot|pv_|hie_|fc_|sw_|ob_|dsy_|sy_|Driving|Vehicle|Overload|Witch|Synchron|Counterstrike|Flexible|take_turn|Guard|applied \d+ dmg|pass \d/i;
    const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.logAll || RX.test(t)) L.push((k + ": " + t).slice(0, 240)); return onote(k, t, ...z); };
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (RX.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    const ops = []; const hk = Hooks.on("fuPilotVehicle", (e) => ops.push(`${e.op}:${game.actors.get(e.actorId)?.name ?? e.actorId}`));
    const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (FX.test(e.name)) made.push(`${e.parent?.name}: ${e.name}`); });
    const gone = []; const hk2b = Hooks.on("deleteActiveEffect", (e) => { if (FX.test(e.name)) gone.push(`${e.parent?.name}: ${e.name}`); });
    const hp = {}, mp = {}, ip = {}; const hk3 = Hooks.on("updateActor", (act, d) => {
      const who = String(act?.name ?? "?").replace(/ \[SIM\].*$/, "");
      const h = foundry.utils.getProperty(d, "system.props.current_hp"), m = foundry.utils.getProperty(d, "system.props.current_mp"), i = foundry.utils.getProperty(d, "system.props.current_ip");
      if (h != null) (hp[who] ??= []).push(h); if (m != null) (mp[who] ??= []).push(m); if (i != null) (ip[who] ??= []).push(i); });
    const dmg = []; const hk4 = Hooks.on("fuDamageNumberEmitted", (p) => dmg.push(`${p?.targetName ?? p?.name ?? "?"} ${p?.amount ?? p?.value ?? "?"} ${p?.element ?? p?.damageType ?? ""}`));
    // the sim clones at full HP: set the scenario HP on the clone as it appears
    const hk5 = o.simHp ? Hooks.on("createActor", (act) => { if (act.name?.startsWith?.(o.who + " [SIM]")) setTimeout(() => act.update({ "system.props.current_hp": o.simHp }), 0); }) : null;
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(o.foe ?? "Death Gazer").uuid, quantity: o.foes ?? 1 }], party: party.map((x) => x.uuid), pace: O.pace,
      maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [], scripts: o.scripts ?? [] }); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; if (lg) lg.push = push;
    if (hk5) Hooks.off("createActor", hk5);
    for (const [h, f] of [["fuPilotVehicle", hk], ["createActiveEffect", hk2], ["deleteActiveEffect", hk2b], ["updateActor", hk3], ["fuDamageNumberEmitted", hk4]]) Hooks.off(h, f);
    Object.assign(res, { simOk: !!r, outcome: r?.outcome ?? r?.result ?? null, ops, made, gone, hp, mp, ip, dmg: dmg.slice(0, 16), log: L.slice(0, O.logN ?? 50) });
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { for (const x of party) await strip(x); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}
// A quiet test pilot: Keren's sheet with only her worn gear + Fire Bolt and Heal (her own skills open menus that eat pick hints).
async function makeTestPilot(name, from) {
  const old = game.actors.getName(name); if (old) await old.delete();
  const d = pc(from).toObject(); delete d._id; d.name = name; d.flags = {}; d.effects = []; Object.assign(d.system.props, { main_hand: "", off_hand: "", off_attrib_1: "", off_attrib_2: "" }); // no stale hand labels
  const keep = () => false; // no worn gear: Keren's robe passive shields 90 HP
  d.items = d.items.filter(keep).concat(["Fire Bolt", "Heal"].map((n) => { const x = game.items.find((i) => i.name === n && String(i.system?.props?.skill_type).toLowerCase() === "spell").toObject(); delete x._id; return x; }));
  return Actor.create(d);
}
await makeTestPilot("Test Pilot", "Keren"); await makeTestPilot("Test Rider", "Hina");
const uu = (n) => pc(n).uuid;

// Overload Burst: Keren drives at 3 HP, guards; the archer's hit would drop her → ask (forced yes) → 1 HP, ejected, stowed, burst on a foe.
await run("overload", { who: "Test Pilot", rounds: 2, force: ["Personal Vehicle", "Overload Burst"], picks: ["Board now"],
  simHp: 3, foe: "Elite Bandit", scripts: [{ caster: uu("Test Pilot"), skill: "Guard", guard: true, once: true }, { caster: game.actors.getName("Elite Bandit").uuid, skill: "The Strap", targets: "enemy" }] });
// Steel Witch: Keren drives and casts; picks "+5 damage" after the first spell.
await run("witch-spark", { who: "Test Pilot", rounds: 2, force: ["Personal Vehicle", "Steel Witch"], picks: ["Board now", "Death Gazer", "extra damage", "extra damage", "extra damage"], scripts: [{ caster: uu("Test Pilot"), skill: "Fire Bolt", targets: "enemy" }] });
await run("witch-swap", { who: "Test Pilot", rounds: 2, force: ["Personal Vehicle", "Steel Witch"], picks: ["Board now", "Death Gazer", "Swap a module", "Swap a module"], scripts: [{ caster: uu("Test Pilot"), skill: "Fire Bolt", targets: "enemy", once: true }] });
// Flexible Configuration on Guard: the swap (sim auto-pick: last enabled support out, first disabled in).
await run("flex-guard", { who: "Test Pilot", rounds: 2, force: ["Personal Vehicle", "Flexible Configuration"], picks: ["Board now"],
  scripts: [{ caster: uu("Test Pilot"), skill: "Guard", guard: true, once: true }] });
// Dynamic Synchronization: Keren and Hina both drive; Keren syncs with Hina at turn start, offers Hina the next turn at turn end.
await run("sync", { who: "Test Pilot", party: ["Test Pilot", "Test Rider"], rounds: 2, force: ["Personal Vehicle", "Dynamic Synchronization", "Synchronized"], picks: ["Board now", "Board now", "Test Rider"],
  pilots: { "Test Pilot": {}, "Test Rider": { skills: ["Personal Vehicle"] } }, scripts: [{ caster: uu("Test Pilot"), skill: "Guard", guard: true, once: true }] });
// Counterstrike: Keren drives (Counterstrike on), guards; the archer's ranged hit → 1 IP → 10 back.
// (no Guard here: Flexible Configuration would swap Counterstrike out)
await run("counter", { who: "Test Pilot", rounds: 2, force: ["Personal Vehicle", "Driving"], picks: ["Board now"], foe: "Elite Bandit", scripts: [{ caster: game.actors.getName("Elite Bandit").uuid, skill: "The Strap", targets: "enemy" }] });

// Machine Gun: the attack seams on the Driving marker (static), then a two-weapon Attack through the FSM.
const VEH_SEC = { frame: "mecha", name: "Test Mecha", owned: ["machinegun", "rifle", "standard", "secondary"], en: ["machinegun", "standard", "secondary"], hands: { main: "machinegun", off: null }, opt: { secondary: "rifle" } };
if (want("grants")) {
  const res = {}; const a = pc("Test Pilot");
  try {
    await setupPilot(a, VEH_SEC); await P.board(a);
    const S = await import(BD + "snapshot.js");
    const w = S.resolveAttackerWeapon(a, { which: "main" }), off = S.resolveAttackerWeapon(a, { which: "off" });
    const ev = S.evaluateTwoWeaponRules(w, off, S.actorTwoWeaponGrants(a));
    res.main = w ? `${w.name} ${w.weaponType} +${w.damageBonus}` : null; res.off = off?.name ?? null; res.twin = ev; res.grants = S.actorTwoWeaponGrants(a);
    res.virtual = S.resolveVirtualAttacks(a).map((x) => `${x.name} ${x.A1}+${x.A2} +${x.damageBonus} ${x.damageType} ${x.range} ${x.weaponType}`);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
  try { await strip(a); } catch {}
  out.scenarios.grants = res;
}
await run("mg-twin", { who: "Test Pilot", rounds: 1, force: ["Personal Vehicle"], picks: ["Board now"], dice: [[9, 12, 8, 12], [9, 12, 8, 12]],
  scripts: [{ caster: uu("Test Pilot"), skill: "Attack", attack: true, attackMode: "two-weapon", targets: "enemy", once: true }] });
await run("secondary", { who: "Test Pilot", rounds: 1, force: ["Personal Vehicle"], picks: ["Board now"], pilots: { "Test Pilot": { vehicle: VEH_SEC } },
  scripts: [{ caster: uu("Test Pilot"), skill: "Attack", attack: true, attackMode: "virtual:0", targets: "enemy", once: true }] });

console.error = oerr;
out.errors = out.errors.filter((e) => /pilot|Pilot/i.test(e)).slice(0, 20);
return out;
