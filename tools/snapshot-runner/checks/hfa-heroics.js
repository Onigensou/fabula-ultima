// HFA / DFA Heroics on the Core class sheets (2026-12-14): the migration + real sim battles through the FSM. Runner only.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hfa --port 30341 \
//     --code feat/hfa-heroics --fast --eval <this file> --dump out.json
// globalThis.__HFA = { only: ["harvester-crit", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__HFA ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {}, static: {} };
for (let i = 0; i < 160 && !game.items.getName("Rising Tide")?.effects?.getName("Bravery Point"); i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-14-hfa-heroics.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
for (const n of Object.keys(M.SPEC ?? {})) { const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
  out.migration[n] = { copies: all().filter((i) => i.name === n).length, rows: live(w?.system?.props?.effect_table).length, reactions: live(w?.system?.props?.reaction_config_table).length, aes: (w?.effects ?? []).map((e) => e.name) }; }
out.migration.breachNullify = all().filter((i) => i.name === "Breach").map((i) => (i.parent?.name ?? "world") + ": " + (live(i.system?.props?.reaction_config_table).find((r) => r.reaction_effect_ref === "br_nullify")?.condition_formula ?? "-"));
out.migration.zargWeakPoint = game.actors.getName("Zarg")?.items.getName("Weak Point")?.system?.props?.reaction_config_table ? live(game.actors.getName("Zarg").items.getName("Weak Point").system.props.reaction_config_table).map((r) => r.reaction_effect_ref) : null;
out.migration.journals = Object.values(M.KW).map((k) => !!game.journal.get(k.id));
out.migration.second = (await M.migrate(game)).slice(0, 6);

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner);
const ES = await import(BD + "equipment-swap.js");
const TESTFX = /Bravery|Weak Point|Breach|Dazed|Shaken|Slow|Weak$/;
async function strip(a) { const ids = a.effects.filter((e) => TESTFX.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "hfaTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.hfaTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const skillItem = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !i.system?.props?.item_type?.match?.(/weapon/i));
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
// strip every skill named in `drop` the PC owns for the run (restored after)
async function arm(a, weapon, skills, o = {}) {
  await strip(a);
  if (weapon) { const w = await give(a, weapon); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
  for (const s of skills) if (!a.items.getName(s)) await give(a, skillItem(s), { system: { props: { level: 1 } } });
  await a.update({ "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": o.hp ?? a.system.props.max_hp, ...(o.ip != null ? { "system.props.current_ip": o.ip } : {}) }); }
const foeTok = (n) => canvas.tokens?.placeables?.filter((t) => t.actor?.name === n) ?? [];
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  const hidden = [];
  try {
    // a skill the PC owns but this scenario must NOT have (e.g. Zarg's own Weak Point in a control): park it
    for (const n of o.without ?? []) { const it = a.items.getName(n); if (it) { hidden.push(it.toObject()); await a.deleteEmbeddedDocuments("Item", [it.id]); } }
    await arm(a, o.weapon ? weaponItem(o.weapon) : null, o.skills ?? [], o);
    if (o.armor === "martial") { const arm2 = game.items.find((i) => i.system?.props?.item_type === "armor" && i.system?.props?.isMartial === true); const x = await give(a, arm2); await x.update({ "system.props.isEquipped": true }); res.armor = x.name; }
    if (o.before) await o.before(a, res);
    const hp0 = a.system.props.current_hp, mp0 = a.system.props.current_mp, ip0 = a.system.props.current_ip;
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = (o.dice ?? [[9, 12, 8, 12]]); const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); if (o.onDeclare && n === 1) o.onDeclare(res); return orig(k, s); };
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.noteAll || /Harvester|Pulveriz|Breach|Rising|Bravery|Weak Point|Spider|hv_|pz_|br_|rt_|wp_|wpx_/i.test(t)) L.push((k + ": " + t).slice(0, 200)); return onote(k, t, ...z); };
    const nums = []; const hk = Hooks.on("fuDamageNumberEmitted", (d) => nums.push(`${d?.kind ?? ""}:${d?.amount ?? d?.value ?? ""}`));
    const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (TESTFX.test(e.name)) made.push((e.parent?.name ?? "?") + ": " + e.name + " ch=" + (e.flags?.[NS]?.charges ?? "-")); });
    const chg = []; const hk3 = Hooks.on("updateActiveEffect", (e, d) => { const c = foundry.utils.getProperty(d, `flags.${NS}.charges`); if (c != null && /Bravery/.test(e.name)) chg.push(c); });
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/hv_|pz_|br_null|rt_|wp_|wpx_|Harvester|Pulveriz|Rising Tide|Bravery|Weak Point|Spider|adjust_charges|grant|threw|two-weapon|flail|TURN_END|conflict_end|completes_attack/i.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 200)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: o.action ?? "Attack", attack: !o.action || o.action === "Attack", targets: o.targets ?? "enemy", once: o.once ?? false, ...(o.attackMode ? { attackMode: o.attackMode } : {}), ...(o.forceRoll ? { force: o.forceRoll } : {}) }] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("fuDamageNumberEmitted", hk); Hooks.off("createActiveEffect", hk2); Hooks.off("updateActiveEffect", hk3); if (lg) lg.push = push;
    res.simOk = !!r; res.outcome = r?.outcome ?? r?.result ?? null; res.nums = nums; res.made = made; res.charges = chg; res.log = L.slice(0, O.logN ?? 40);
    res.hp = [hp0, a.system.props.current_hp]; res.mp = [mp0, a.system.props.current_mp]; res.ip = [ip0, a.system.props.current_ip];
    res.bravery = a.effects.getName("Bravery Point")?.flags?.[NS]?.charges ?? null;
    if (o.after) await o.after(a, res, r);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { await strip(a); if (hidden.length) await a.createEmbeddedDocuments("Item", hidden, { keepId: true }); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}
const HIT = [[9, 12, 8, 12]], CRIT = [[10, 12, 10, 12]], FOE = "Test Target Enemy";
const foeState = async (res) => { const f = game.actors.getName(FOE); res.foe = { hp: f?.system?.props?.current_hp, max: f?.system?.props?.max_hp, aes: (f?.effects ?? []).map((e) => e.name) };
  res.foeToks = foeTok(FOE).map((t) => [t.name, t.actor.system.props.current_hp, t.actor.effects.map((e) => e.name).join(",")]); };

// Harvester: a crit restores 1 IP (Keren, 3/8 IP); a plain hit does not
const D10 = ["dex", "ins", "mig", "wlp"].flatMap((k) => [[`system.props.${k}_base`, 10], [`system.props.${k}_current`, 10]]);
const simKeren = () => [...game.actors.filter((x) => /Keren \[SIM\]/.test(x.name)), ...(canvas.scene?.tokens?.contents ?? []).filter((x) => /Keren \[SIM\]/.test(x.actor?.name ?? "")).map((x) => x.actor)];
const evenDice = async (a, res) => { res.dice0 = Object.fromEntries(D10.map(([k]) => [k, foundry.utils.getProperty(a, k)])); await a.update(Object.fromEntries(D10)); };
const undoDice = async (a, res) => a.update(res.dice0 ?? {});
const lowIp = (res) => { res.cloneIp = []; Hooks.on("updateActor", (act, d) => { const v = foundry.utils.getProperty(d, "system.props.current_ip"); if (v != null && /Keren \[SIM\]/.test(act.name)) res.cloneIp.push(v); }); for (const act of simKeren()) act.update({ "system.props.current_ip": 3 }); };
await run("harvester-crit", { who: "Keren", weapon: "Bear Paw", skills: ["Harvester"], dice: [[10, 10, 10, 10]], ip: 3, before: evenDice, onDeclare: lowIp, after: undoDice });
await run("harvester-hit", { who: "Keren", weapon: "Bear Paw", skills: ["Harvester"], dice: HIT, ip: 3, onDeclare: lowIp });

// Pulverizing Strike: Breach (Expose) with a one-handed heavy weapon → HR + extras; without the Heroic → 0; with a sword → 0
for (const [label, weapon, skills] of [["pulverize-heavy", "Forest Hatchet", ["Breach", "Pulverizing Strike"]], ["breach-heavy-control", "Forest Hatchet", ["Breach"]], ["pulverize-sword", "Bronze Sword", ["Breach", "Pulverizing Strike"]]])
  await run(label, { who: "Blanche", weapon, skills, action: "Breach", once: true, force: ["Breach"], picks: ["Expose"], dice: HIT, after: (a, res) => foeState(res) });

// Rising Tide: Keren (no martial armor), Bear Paw, five rounds of attacks → BP 1..4, the 5th turn ends with 5 → spend: +10 HP/MP
await run("risingtide", { who: "Keren", weapon: "Bear Paw", skills: ["Rising Tide"], rounds: 5, dice: HIT, hp: 40, mp: 20, after: (a, res) => foeState(res) });
await run("risingtide-martial", { who: "Keren", weapon: "Bear Paw", skills: ["Rising Tide"], armor: "martial", rounds: 2, dice: HIT });

// Weak Point: Zarg marks (round 1), then cashes it in (round 2) → 25 extra (level 50) + Dazed; MP 95 → 75
await run("weakpoint", { who: "Zarg", weapon: "Composite Bow", skills: ["Weak Point"], rounds: 2, dice: HIT, force: ["Weak Point", "Weak Point Spotter", "Weak Point Spotter (Lv 40)"], picks: ["Dazed"],
  after: (a, res) => { res.selfAes = a.effects.map((e) => e.name); return foeState(res); } });
await run("weakpoint-melee", { who: "Zarg", weapon: "Bronze Sword", skills: ["Weak Point"], rounds: 1, dice: HIT, force: ["Weak Point"], after: (a, res) => foeState(res) });

// Spider's Web: one flail → the mode is offered and makes two passes; with a second weapon it is not offered
await run("spidersweb", { who: "Blanche", weapon: "Razor Whip", skills: ["Spider's Web"], attackMode: "two-weapon-flail", dice: [[9, 12, 8, 12], [9, 12, 8, 12]],
  before: async (a, res) => { const S = await import(BD + "snapshot.js"); const b = S.buildWeaponBundle ? await S.buildWeaponBundle(a) : null; res.bundle = b ? Object.fromEntries(Object.entries(b).filter(([k]) => /flail|twin|spider|canT/i.test(k)).map(([k, v]) => [k, typeof v === "object" ? (v?.name ?? !!v) : v])) : "no export"; },
  after: (a, res) => foeState(res) });
return out;
