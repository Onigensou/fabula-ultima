// TFA Pilot (2026-12-15): the migration, the vehicle rules, board / leave / stow / call / ride (slot takeover + restore),
// the tfaVehicle anim flag, the docked panel + Garage DOM, and the battle-start / Heart in the Engine rows through the FSM. Runner only.
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile tfapilot --snapshot snap-tfapilot   (from the main Data dir)
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tfapilot \
//     --port 30371 --code feat/tfa-pilot --fast --eval <this file> --dump out.json
// globalThis.__TFP = { only: ["ops", …], logAll: true } picks sections (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__TFP ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, static: {}, ops: {}, hud: {}, scenarios: {}, errors: [] };
const oerr = console.error; console.error = (...x) => { out.errors.push(x.map((e) => String(e?.stack ?? e)).join(" ").slice(0, 300)); return oerr(...x); };
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const coreOf = (id) => game.items.find((i) => i.flags?.[NS]?.coreAction === id);
for (let i = 0; i < 160 && !coreOf("objective:pilot_board"); i++) await wait(250);
const P = FUCompanion.api.pilot; const R = P?.rules;
out.static.api = P ? Object.keys(P) : "no FUCompanion.api.pilot";

// ── migration ──
{
  const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-tfa-pilot.js");
  for (const n of Object.keys(M.SPEC)) out.migration[n] = all().filter((i) => i.name === n).map((i) => `${i.parent?.name ?? "world"}: `
    + `${live(i.system?.props?.effect_table).map((r) => r.effect_label).join(",")} / ${live(i.system?.props?.reaction_config_table).map((r) => `${r.reaction_effect_ref}@${r.reaction_trigger}`).join(",")}`
    + ` aes[${i.effects.map((e) => `${e.name}:${e.changes.map((c) => c.value).join("+")}`).join(",")}]`);
  out.migration.options = M.OPTIONS.map((o) => { const it = coreOf(o.coreAction ?? o.id ?? ""); return it ? `${it.name} gate=${it.flags?.[NS]?.objectiveGate ?? "-"} free=${it.system?.props?.skill_free_action ?? "-"} rows=${live(it.system?.props?.effect_table).map((r) => `${r.effect_label}:${r.effect_kind}`).join(",")}` : `MISSING ${JSON.stringify(o).slice(0, 80)}`; });
  out.migration.targeting = all().filter((i) => /Advance(d)? Targeting/.test(i.name)).map((i) => i.name).join(" | ");
  out.migration.second = await M.migrate(game);
}

// ── static: rules + anim flag ──
if (P) {
  const v = R.normVehicle({ frame: "mecha", owned: ["machinegun", "standard", "aerial", "targeting", "counterstrike"], en: ["machinegun", "standard"], hands: { main: "machinegun", off: null } });
  out.static.cap = { sl1: R.capOf(1), sl3: R.capOf(3), allow1: R.moduleAllowance(1), allow3: R.moduleAllowance(3) };
  out.static.rulesOk = !R.firstBad(v, { pvSL: 1 });
  out.static.overCap = R.tryMove(R.tryMove(v, "aerial", "en", { pvSL: 1 }).v ?? v, "targeting", "en", { pvSL: 1 }).why ?? "allowed";
  out.static.anim = R.animFlagOf({ ...v, aboard: true, look: { mecha: { img: "x.webp", size: 1.25 } } });
}

// ── helpers ──
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const master = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !/weapon|armor|shield|accessory/i.test(String(i.system?.props?.item_type ?? "")));
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
const ES = await import(BD + "equipment-swap.js");
const SKILLS = ["Personal Vehicle", "Compression Tech", "Heart in the Engine", "Flexible Configuration"];
async function strip(a) {
  const old = a.items.filter((i) => i.getFlag(NS, "tfpTest") || i.getFlag(NS, "pilotModule")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old);
  const fx = a.effects.filter((e) => /^(Driving|Aboard|Seat Offer|Flying|Vehicle Stowed|Overdrive|Brace|Synchronized|Overload Spent|Steel Witch Used|Crisis)$/.test(e.name)).map((e) => e.id);
  if (fx.length) await a.deleteEmbeddedDocuments("ActiveEffect", fx);
  await a.update({ [`flags.${NS}.-=pilot`]: null, [`flags.${NS}.-=tfaVehicle`]: null });
}
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.tfpTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const wornNames = (a) => { const w = ES.resolveWornItems(a); return { main: w.main?.name ?? null, off: w.off?.name ?? null, armor: w.armorWorn?.name ?? null }; };
const fxNames = (a) => a.effects.map((e) => e.name).filter((n) => /Driving|Aboard|Seat|Flying|Stowed|Overdrive|Brace|Synchron/.test(n));
async function setupPilot(a, vehicle, { sl = 1 } = {}) {
  await strip(a);
  const sword = await give(a, weaponItem("Bronze Sword"));
  await ES.applyEquipmentSwap(a, { main: sword.id, off: null }); if (!sword.system?.props?.isEquipped) await sword.update({ "system.props.isEquipped": true });
  for (const s of SKILLS) if (!a.items.getName(s)) await give(a, master(s), { system: { props: { level: s === "Personal Vehicle" ? sl : 1 } } });
  await P.save(a, vehicle);
  await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_hp": a.system.props.max_hp, "system.props.current_ip": 6 });
}
const VEH = { frame: "mecha", name: "Test Mecha", owned: ["machinegun", "standard", "counterstrike"], en: ["machinegun", "standard", "counterstrike"], hands: { main: "machinegun", off: null } };

// ── board / leave / stow / call / ride (no FSM) ──
if (want("ops") && P) {
  const res = out.ops; const k = pc("Keren"), h = pc("Hina");
  const ops = []; const hk = Hooks.on("fuPilotVehicle", (e) => ops.push(e.op));
  try {
    await setupPilot(k, VEH);
    res.before = { worn: wornNames(k), fx: fxNames(k), anim: k.getFlag(NS, "tfaVehicle") };
    res.board = await P.board(k);
    res.aboard = { worn: wornNames(k), fx: fxNames(k), anim: k.getFlag(NS, "tfaVehicle"), saved: R.readVehicle(k).saved, mods: R.ownModuleItems(k).map((i) => `${i.name}:${i.system?.props?.isEquipped}`),
      def: k.system.props.defense, mdef: k.system.props.magic_defense, armorMod: k.system.props.armor_mod, mdefMod: k.system.props.magic_defense_mod, layer: await P.layer(k) };
    await wait(1000); res.defLater = { def: k.system.props.defense, mdef: k.system.props.magic_defense };
    res.boardAgain = await P.board(k);
    // Seat: Mecha 0 passengers + the Seat module = 1 (swap Counterstrike out for Seat via the loadout)
    { const v0 = R.readVehicle(k); v0.owned.push("seat"); await P.save(k, v0); }
    res.seatLoadout = await P.setLoadout(k, { en: ["machinegun", "standard", "seat"], hands: { main: "machinegun", off: null }, opt: {} });
    res.ride = await P.ride(h, k);
    res.hina = { fx: fxNames(h), def: h.system.props.defense, passengers: R.readVehicle(k).passengers.map((p) => p.name) };
    res.rideCap = await P.ride(pc("Blanche") ?? h, k);
    res.stowAboard = await P.stow(k);
    res.hinaLeave = await P.leave(h);
    res.hinaAfter = fxNames(h);
    res.leave = await P.leave(k);
    res.left = { worn: wornNames(k), fx: fxNames(k), anim: k.getFlag(NS, "tfaVehicle"), present: R.readVehicle(k).present };
    res.stow = await P.stow(k);
    res.stowed = { fx: fxNames(k), present: R.readVehicle(k).present };
    res.boardStowed = await P.board(k);
    const ip0 = k.system.props.current_ip;
    res.call = await P.call(k);
    res.called = { ip: `${ip0} → ${k.system.props.current_ip}`, worn: wornNames(k), fx: fxNames(k), aboard: R.readVehicle(k).aboard };
    // Garage loadout while aboard: swap the Machine Gun for a Claymore (owned), re-equips
    const v = R.readVehicle(k); v.owned.push("claymore"); await P.save(k, v);
    res.loadout = await P.setLoadout(k, { en: ["claymore", "standard", "counterstrike"], hands: { main: "claymore", off: null }, opt: {} });
    res.reloaded = { worn: wornNames(k), anim: k.getFlag(NS, "tfaVehicle") };
    res.badLoadout = await P.setLoadout(k, { en: ["claymore", "standard", "counterstrike", "machinegun"], hands: { main: "claymore", off: "machinegun" }, opt: {} });
    await P.leave(k);
    res.final = { worn: wornNames(k), fx: fxNames(k) };
    // the Objective gate formula on the actor
    const F = await import(BD + "skill-formulas.js");
    const g = (a, f) => F.evaluateFormula(f, F.buildSkillResolver({ actor: a, payload: {}, skill: null, round: 0 }), -1);
    res.gate = { out: g(k, "AE_COUNT_DRIVING == 0 && AE_COUNT_VEHICLE_STOWED == 0") };
    await P.board(k); res.gate.in = g(k, "AE_COUNT_DRIVING == 0 && AE_COUNT_VEHICLE_STOWED == 0"); res.gate.leaveIn = g(k, "AE_COUNT_DRIVING > 0 || AE_COUNT_ABOARD > 0");
    await P.leave(k);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 500); }
  Hooks.off("fuPilotVehicle", hk); res.hookOps = ops;
}

// ── HUD: the docked panel, the panel pick, the Garage ──
if (want("hud") && P) {
  const res = out.hud; const k = pc("Keren");
  try {
    await setupPilot(k, VEH);
    await P.peek(k); await wait(300);   // the gauge chip's peek (the panel is closed by default)
    const root = document.getElementById("fu-pilot-root");
    res.panelPark = { there: !!root, text: root?.innerText?.replace(/\s+/g, " ").slice(0, 200), style: (document.querySelector("style[id^=fu-pilot]")?.textContent?.length ?? 0) > 1000 };
    await P.board(k); await wait(400);   // the open peek follows the actor update
    res.panelDrive = { text: document.getElementById("fu-pilot-root")?.innerText?.replace(/\s+/g, " ").slice(0, 240), socks: document.querySelectorAll("#fu-pilot-root .pvs-sock").length, noActionButtons: !document.querySelector("#fu-pilot-root [data-pvz=board],#fu-pilot-root [data-pvz=call],#fu-pilot-root [data-pvz=leave]"), filled: document.querySelectorAll("#fu-pilot-root .pvs-sock .pvs-ico").length };
    // panel pick (heart): resolves null on cancel
    const pp = P.openPanelPick({ mode: "heart", actorId: k.id, heartSL: 1, steedFree: false, mp: 50, canPurge: false });
    const heartBtn = () => document.querySelector('#fu-pilot-root [data-pvz="heart"][data-v="dmg"]');
    for (let i = 0; i < 30 && !heartBtn(); i++) await wait(100);
    res.heartPick = { text: document.getElementById("fu-pilot-root")?.innerText?.replace(/\s+/g, " ").slice(0, 200), options: [...document.querySelectorAll('#fu-pilot-root [data-pvz^="heart"]')].map((b) => b.dataset.v ?? b.dataset.pvz) };
    heartBtn()?.click();
    res.heartResult = await Promise.race([pp, wait(1500).then(() => "timeout")]);
    await wait(500); // the closing panel fades for 280 ms
    // the same with Skip → null
    const pp2 = P.openPanelPick({ mode: "heart", actorId: k.id, heartSL: 1, steedFree: false, mp: 50, canPurge: false });
    for (let i = 0; i < 30 && !heartBtn(); i++) await wait(100);
    document.querySelector('#fu-pilot-root [data-pvz="heart-skip"]')?.click();
    res.heartSkip = await Promise.race([pp2, wait(1500).then(() => "timeout")]);
    await P.leave(k);
    // the Garage (Party Menu → Class)
    await FUCompanion.api.partyMenu.open({ view: "class", actorId: k.id }); await wait(800);
    const g = document.querySelector("#fud-party-menu .pvs-hangar");
    res.garage = { there: !!g, cls: g?.className, text: g?.innerText?.replace(/\s+/g, " ").slice(0, 300), socks: g?.querySelectorAll(".pvs-sock").length, filled: g?.querySelectorAll(".pvs-sock .pvs-ico").length, grid: g?.querySelectorAll("[data-pvsel]").length };
    // first visit: no frame → frame pick
    await strip(k); for (const s of SKILLS) if (!k.items.getName(s)) await give(k, master(s));
    await FUCompanion.api.partyMenu.close?.(); await FUCompanion.api.partyMenu.open({ view: "class", actorId: k.id }); await wait(800);
    const g2 = document.querySelector("#fud-party-menu .pm-ability-body");
    res.framePick = { cls: g2?.className, text: g2?.innerText?.replace(/\s+/g, " ").slice(0, 200) };
    await FUCompanion.api.partyMenu.close?.();
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 500); }
}

// ── FSM: battle-start boarding + Heart in the Engine (auto-picks in a sim) ──
async function run(label, o) {
  if (!want(label) || !P) return;
  const res = { err: null }; const a = pc(o.who);
  try {
    await setupPilot(a, o.vehicle ?? VEH);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = o.dice ?? [[9, 12, 8, 12]]; const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); (res.decl ??= []).push(String(k).slice(0, 40)); return orig(k, s); };
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const L = []; const RX = /pilot|pv_|hie_|fc_|sw_|ob_|dsy_|Driving|Board|Vehicle|Overdrive|Brace/i;
    const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.logAll || RX.test(t)) L.push((k + ": " + t).slice(0, 240)); return onote(k, t, ...z); };
    const ops = []; const hk = Hooks.on("fuPilotVehicle", (e) => ops.push(`${e.op}:${game.actors.get(e.actorId)?.name ?? e.actorId}`));
    const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (/Driving|Overdrive|Brace|Flying|Aboard/.test(e.name)) made.push(`${e.parent?.name}: ${e.name}`); });
    const mp = []; const hk3 = Hooks.on("updateActor", (act, d) => { const m = foundry.utils.getProperty(d, "system.props.current_mp"); if (m != null && /Keren/.test(act.name)) mp.push(m); });
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: 1 }], party: [a.uuid], pace: O.pace,
      maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [], scripts: o.scripts ?? [{ caster: a.uuid, skill: "Attack", attack: true, targets: "enemy", once: true }] }); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("fuPilotVehicle", hk); Hooks.off("createActiveEffect", hk2); Hooks.off("updateActor", hk3); res.mp = mp;
    Object.assign(res, { simOk: !!r, outcome: r?.outcome ?? r?.result ?? null, ops, made, log: L.slice(0, O.logN ?? 40) });
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { await strip(a); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}
await run("battleStart", { who: "Keren", force: ["Personal Vehicle"], picks: ["Board now"] });
await run("heart", { who: "Keren", force: ["Personal Vehicle", "Heart in the Engine"], picks: ["Board now", "Overdrive", "Overdrive", "Overdrive"], rounds: O.heartRounds ?? 2,
  scripts: [{ caster: pc("Keren").uuid, skill: "Guard", targets: "self", once: true }] });

try { for (const n of ["Keren", "Hina"]) await strip(pc(n)); } catch { /* */ }
console.error = oerr;
out.errors = out.errors.filter((e) => /pilot|Pilot|class-page|PartyMenu/i.test(e)).slice(0, 20);
return out;
