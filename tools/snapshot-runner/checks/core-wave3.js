// Core book skills wave 3 (2026-12-03): the migration's result, real sim battles through the FSM, and the level-up offer.
// Runner only (writes to the throwaway world).
//   node run.mjs --snapshot snap-w3 --port 30173 --code <sha> --fast --eval <this file> --dump out.json
// globalThis.__W3 = { only: ["volcano-one", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__W3 ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {}, static: {} };
for (let i = 0; i < 160 && !game.items.getName("Volcano")?.getFlag(NS, "animSolo"); i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-03-core-wave3.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
for (const n of Object.keys(M.SPEC ?? {})) { const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
  out.migration[n] = { copies: all().filter((i) => i.name === n).length, flags: Object.keys(w?.flags?.[NS] ?? {}), rows: live(w?.system?.props?.effect_table).length, reactions: live(w?.system?.props?.reaction_config_table).length, aes: (w?.effects ?? []).map((e) => e.name) }; }
out.migration.universal = { masters: ["Ambidextrous", "Extra HP", "Extra IP", "Extra MP", "Extra Spells"].map((n) => !!game.items.find((i) => i.name === n && i.system?.props?.isHeroic)),
  actor: game.actors.find((a) => a.name === "Universal" && a.folder?.name === "Universal Heroics")?.items.map((i) => i.name) ?? null };
out.migration.markers = ["Heartbreaker", "Repetition"].map((n) => live(game.items.find((i) => i.name === n && i.type === "equippableItem")?.system?.props?.effect_table).find((r) => /_mark$/.test(r.effect_label))?.ae_duration_rounds);
out.migration.second = (await M.migrate(game)).slice(0, 6);

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner && String(a.system?.props?.main_hand ?? "").trim());
const ES = await import(BD + "equipment-swap.js");
async function strip(a) { const ids = a.effects.filter((e) => e.flags?.[NS]?.innerWellspring || /wellspring|Predictable|Iron Forest|Magic Guard/i.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "w3Test")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.w3Test`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const skillItem = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem");
async function arm(a, weapon, skills, o = {}) {
  await strip(a);
  if (weapon) { const w = await give(a, weapon); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
  for (const s of skills) if (!a.items.getName(s)) await give(a, skillItem(s), { system: { props: { level: 1 } } });
  await a.update({ "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": a.system.props.max_hp, ...(o.level ? { "system.props.level": o.level } : {}) }); }
const foeTok = (n) => canvas.tokens.placeables.filter((t) => t.actor?.name === n);
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    await arm(a, o.weapon ? (game.items.get(o.weapon) ?? game.items.getName(o.weapon)) : null, o.skills, o);
    if (o.before) await o.before(a, res);
    const hp0 = a.system.props.current_hp, mp0 = a.system.props.current_mp, lv0 = a.system.props.level;
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM); let n = 0;
    SM.recordDeclaration = (k, s) => { const f = (o.dice ?? [[9, 12, 8, 12]]); const x = f[Math.min(n, f.length - 1)]; n++; if (x) SM.armDice(x[0], x[1], x[2], x[3]); return orig(k, s); };
    // a queue of picker answers, consumed in order by every list / target picker
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push((p ?? "-") + " @" + (new Error().stack.split(String.fromCharCode(10))[2] ?? "").split("/").pop().slice(0, 40)); return p ? { label: p } : otake(); };
    const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.noteAll || /Volcano|Comet|Magic Guard|Predictable|Iron Forest|Mathemagic|Triple|tax|negat|→ Guard|Heartbreaker/i.test(t)) L.push((k + ": " + t).slice(0, 190)); return onote(k, t, ...z); };
    globalThis.__MOVE_RUNS = []; globalThis.__MOVE_TRACE_ON = true; const nums = [];
    const hk = Hooks.on("fuDamageNumberEmitted", (d) => nums.push(`${d?.kind ?? ""}:${d?.amount ?? d?.value ?? ""}`)); const made = []; const hk2 = Hooks.on("createActiveEffect", (e) => { if (/Predictable|Iron Forest|Magic Guard|Heartbreaker/.test(e.name)) made.push((e.parent?.name ?? "?") + ": " + e.name + " ch=" + (e.flags?.[NS]?.charges ?? "-")); });
    const sys = []; const SMsg = globalThis.FU?.SystemMessage; const obc = SMsg?.broadcast; if (SMsg) try { Object.defineProperty(globalThis.FU, "SystemMessage", { value: { ...SMsg, broadcast: (l) => { sys.push(...[].concat(l).map((x) => typeof x === "string" ? x : x?.text ?? JSON.stringify(x))); return Promise.resolve(); } }, configurable: true, writable: true }); } catch (e) { res.smErr = String(e); }
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (((O.logAll || o.logAll) && /cost|debit|spend|surcharge|mm_|add.target|negat|tax|pr_|show_traits|apply_ae|Predictable|eligib|target|resolveAction|chain/i.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) || /takeover|ANIMATION:|play_animation|action tax|negate|add-target|add_target|show_traits|threw|deal_damage|adjust_cost|Mathemagic|Volcano|Comet|vol_|com_|mg_|pr_|if_|mm_|two-weapon|Triple/i.test(t)) L.push(t.slice(0, 190)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: o.enemies ?? [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: o.action ?? "Attack", attack: !o.action || o.action === "Attack", guard: o.action === "Guard", targets: o.targets ?? (o.action === "Guard" ? "self" : "enemy"), once: o.once ?? false, ...(o.attackMode ? { attackMode: o.attackMode } : {}) }, ...(o.foeScript ? [o.foeScript()] : [])] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("fuDamageNumberEmitted", hk); Hooks.off("createActiveEffect", hk2); res.made = made; if (lg) lg.push = push;
    if (SMsg) Object.defineProperty(globalThis.FU, "SystemMessage", { value: SMsg, configurable: true, writable: true });
    for (let i = 0; i < 80 && (globalThis.__MOVE_RUNS || []).some((x) => x.wallMs == null); i++) await wait(100);
    res.simOk = !!r; res.outcome = r?.outcome ?? r?.result ?? null; res.nums = nums; res.sys = sys; res.log = L.slice(0, o.logAll ? 90 : (O.logN ?? 30));
    res.hp = [hp0, a.system.props.current_hp]; res.mp = [mp0, a.system.props.current_mp];
    res.runs = (globalThis.__MOVE_RUNS || []).map((x) => ({ key: x.key, variant: String(x.variant ?? "").slice(0, 200), gate: x.gate, total: x.total, wallMs: x.wallMs, beats: (x.trace || []).filter((e) => e.type === "beat").map((e) => e.name).slice(0, 12), sfx: (x.trace || []).filter((e) => e.type === "sfx" && e.missing).map((e) => e.key + "!").join(" "), warnings: x.warnings }));
    if (o.after) await o.after(a, res, r);
    if (o.level) await a.update({ "system.props.level": lv0 });
    globalThis.__MOVE_RUNS = null;
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios[label] = res;
}
const HIT = [[9, 12, 8, 12]], FOE = "Test Target Enemy";
const NPC = (n, q = 1) => [{ uuid: game.actors.getName(n).uuid, quantity: q }];
const foeHp = async (res) => { res.foes = foeTok(FOE).map((t) => [t.name, t.actor.system.props.current_hp, t.actor.system.props.max_hp]); };

// Volcano / Comet: menu → targets → animation → damage (Hina, Elementalist / Entropist spells are fine on anyone)
await run("volcano-one", { who: "Hina", skills: ["Volcano"], action: "Volcano", targets: "self", once: true, foes: 2, picks: ["One creature"], after: (a, res) => foeHp(res) });
await run("volcano-all", { who: "Hina", skills: ["Volcano"], action: "Volcano", targets: "self", once: true, foes: 3, picks: ["Every enemy"], after: (a, res) => foeHp(res) });
await run("comet-one", { who: "Hina", skills: ["Comet"], action: "Comet", targets: "self", once: true, foes: 2, picks: ["One creature"], level: 40, after: (a, res) => foeHp(res) });
await run("comet-all", { who: "Hina", skills: ["Comet"], action: "Comet", targets: "self", once: true, foes: 2, picks: ["Every enemy"], after: (a, res) => foeHp(res) });

// Predictable!: the gate (no Study → no target), then with the target studied (gate stubbed to the page flag)
await run("predictable-unstudied", { who: "Hina", skills: ["Predictable!"], action: "Predictable!", once: true, picks: ["Attack"], logAll: true });
await run("predictable", { who: "Hina", skills: ["Predictable!"], action: "Predictable!", once: true, picks: ["Attack"], rounds: 2, logAll: true,
  before: async () => { const enc = FUCompanion.api.encyclopedia; const foe = game.actors.getName(FOE);
    try { await enc.recordResult({ actorUuid: foe.uuid, total: 15 }); } catch (e) { out.static.encErr = String(e); }
    const page = enc?.getPageForActor?.(foe.uuid); out.static.encPage = page ? page.getFlag(NS, "encyclopedia")?.bestResult ?? "no flag" : null;
    await foe.update({ "system.props.current_mp": 50, "system.props.max_mp": 50 }); },
  foeScript: () => ({ caster: game.actors.getName(FOE).uuid, name: FOE, skill: "Attack", attack: true, targets: "enemy", once: true }),
  after: async (a, res) => { const t = foeTok(FOE)[0]; res.foeMp = t?.actor?.system?.props?.current_mp; res.foeAes = t?.actor?.effects.map((e) => e.name + ":" + JSON.stringify(e.changes?.map((c) => c.value))) ?? null;
    const S = await import(BD + "snapshot.js"); res.taxNow = t ? Object.fromEntries(S.actionMpSurcharges(t.actor)) : null; res.blocked = t ? [...S.getBlockedActionLabels(t.actor).keys()] : null; } });

// The tax billed: Guard taxed 20 → the foe (which can only Guard) pays it on its turn; with too little MP, Guard is blocked
for (const [label, mp] of [["predictable-guard", 50], ["predictable-guard-broke", 5]])
  await run(label, { who: "Hina", skills: ["Predictable!"], action: "Predictable!", once: true, picks: ["Guard"], rounds: 1, logAll: true,
    before: async () => { const enc = FUCompanion.api.encyclopedia; const foe = game.actors.getName(FOE); await enc.recordResult({ actorUuid: foe.uuid, total: 15 }).catch(() => {});
      await foe.update({ "system.props.current_mp": mp, "system.props.max_mp": 50 }); },
    after: async (a, res) => { res.taxLines = res.log.filter((l) => /action tax|blocked|Can't pay|nothing left|Guard/i.test(l)).slice(0, 12); } });

// Iron Forest: a one-handed melee spear hit (Harpoon), no other weapon
await run("ironforest", { who: "Blanche", weapon: "Harpoon", skills: ["Iron Forest"], force: ["Iron Forest"], picks: ["Guard"], dice: HIT,
  after: async (a, res) => { const t = foeTok(FOE)[0]; res.foeAes = t?.actor?.effects.map((e) => e.name) ?? null; await foeHp(res); } });
await run("ironforest-sword", { who: "Blanche", weapon: "Bronze Sword", skills: ["Iron Forest"], force: ["Iron Forest"], dice: HIT });

// Magic Guard: Hina guards, then the foe casts a spell at her (the foe is given Acid Splash + MP)
await run("magicguard", { who: "Hina", skills: ["Magic Guard"], action: "Guard", force: ["Magic Guard"], rounds: 2, dice: HIT,
  before: async () => { const foe = game.actors.getName(FOE); if (!foe.items.getName("Acid Splash")) await give(foe, skillItem("Acid Splash")); await foe.update({ "system.props.current_mp": 99, "system.props.max_mp": 99 }); },
  foeScript: () => ({ caster: game.actors.getName(FOE).uuid, name: FOE, skill: "Acid Splash", attack: false, targets: "enemy", once: true }),
  after: async (a, res) => { res.aes = a.effects.map((e) => e.name); const foe = game.actors.getName(FOE); const old = foe.items.filter((i) => i.getFlag(NS, "w3Test")).map((i) => i.id); if (old.length) await foe.deleteEmbeddedDocuments("Item", old); } });

// Mathemagic: Acid Splash ("One creature") → Insight d8 (the foes' / party's dice decide who is hit)
await run("mathemagic", { who: "Hina", skills: ["Mathemagic", "Acid Splash"], action: "Acid Splash", once: true, foes: 2, force: ["Mathemagic"], picks: ["Insight", "d8"], dice: HIT, logAll: true,
  before: async (a, res) => { res.dice = [a, ...foeTok(FOE).map((t) => t.actor)].map((x) => [x.name, x.system.props.ins_current ?? x.system.props.ins_base]); },
  after: async (a, res) => foeHp(res) });

// Triple Slash: three one-handed daggers (main, off, armor slot) → "Triple Attack", three passes
await run("tripleslash", { who: "Blanche", skills: ["Triple Slash"], attackMode: "two-weapon-triple", dice: [[9, 12, 8, 12], [9, 12, 8, 12], [9, 12, 8, 12]], logAll: true,
  before: async (a, res) => { const d = game.items.find((i) => i.name === "Cutter" && i.type === "equippableItem"); const w = []; for (let i = 0; i < 3; i++) w.push(await give(a, d));
    const r = await ES.applyEquipmentSwap(a, { main: w[0].id, off: w[1].id, armor: w[2].id }, { allowArmor: true }); res.equip = (r?.changes ?? []).map((c) => c.label ?? c.text ?? JSON.stringify(c)).slice(0, 5);
    const S = await import(BD + "snapshot.js"); const b = S.buildWeaponBundle ? await S.buildWeaponBundle(a) : null; res.bundle = b ? { third: b.thirdWeapon?.name ?? null, triple: b.canTripleAttack } : "no buildWeaponBundle export"; },
  after: async (a, res) => { res.passes = res.log.filter((l) => /two-weapon|pass|Triple|attackMode|TARGET|COMPUTE/i.test(l)).slice(0, 16); } });

// Heartbreaker marker (wave 2 fix): one charge
await run("heart-marker", { who: "Blanche", weapon: "Bronze Sword", skills: ["Heartbreaker"], force: ["Heartbreaker"], dice: HIT, rounds: 2,
  before: async (a) => a.update({ "system.props.bond_temp": FOE, "system.props.emotion_temp_1": "admiration" }),
  after: async (a, res) => { res.aes = a.effects.filter((e) => /Heartbreaker/.test(e.name)).map((e) => e.name + " ch=" + e.flags?.[NS]?.charges); await a.update({ "system.props.bond_temp": "", "system.props.emotion_temp_1": "" }); } });

// Universal Heroics: the registry entry, the offer for a mastered character, Extra HP's AE
{ const st = {};
  try { const CR = await import("/modules/fabula-ultima-companion/scripts/levelup-system/class-registry.js"); CR.invalidate(); const reg = CR.getRegistry();
    st.universal = reg.universal ? reg.universal.heroics.map((h) => h.name) : null; st.inList = reg.list.some((c) => c.name === "Universal");
    const RE = await import("/modules/fabula-ultima-companion/scripts/levelup-system/requirement-eval.js");
    for (const n of ["Hina", "Blanche", "Keren", "Zarg"]) { const a = pc(n); if (!a) continue; const av = RE.availableHeroics(a).filter((o) => ["Ambidextrous", "Extra HP", "Extra IP", "Extra MP", "Extra Spells"].includes(o.skill.name));
      st[n] = av.map((o) => `${o.skill.name}:${o.met ? "met" : o.relevance}`); }
    const a = pc("Blanche"); await strip(a); const mx0 = a.system.props.max_hp; const it = await give(a, skillItem("Extra HP")); await wait(300); st.extraHp = [mx0, a.system.props.max_hp]; await strip(a);
    const API = await import("/modules/fabula-ultima-companion/scripts/levelup-system/levelup-api.js"); const pools = API.heroicSpellPools(pc("Hina"), "extraspells"); st.spellPools = pools?.map((p) => `${p.cls.name}:${p.spells.length}`);
  } catch (e) { st.err = String(e?.stack ?? e).slice(0, 300); }
  out.static.universal = st; }
return out;
