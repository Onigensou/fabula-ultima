// Hexer (Dark Fantasy Atlas, 2026-12-16): the migration + every changed skill through the FSM. Runner only.
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile hexer --snapshot snap-hexer
//   cd tools/fvtt-playwright && FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hexer \
//     --port 30377 --fast --eval ../snapshot-runner/checks/dl-hexer.js --dump hexer-out.json
// Seams: __FU_HEXER_ANIM_LOG (hexer-anim.js soloSpec), __FU_HEXER_DET_LOG + __FU_HEXER_TEST_KEEP (hexer-play.js Deteriorate),
// SimMode.takePickHint wrapped with a sticky label (menus: Rift of Dread, Weak, ...).
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__HX ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {} };
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-dl-hexer.js");
const { SimMode } = await import("/modules/fabula-ultima-companion/scripts/battle-director/sim/sim-mode.js");
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const MASTER = { "Encroaching Hex": "DO5WAMWcUFtLTxfi", "Acid Splash": "7rushbzFKnrjFFdZ", "Aura of Decay": "ZWUn6A7lzpZaXLbB", "Blind": "ugffxiCSwymr95bP",
  "Deteriorate": "gQNqXMnOYBQrQfoB", "Muddle": "6pjBWpijmao9yHng", "Plague": "sGrWBZ1E4yDlVgSy", "Pressure": "oLmE2d9UVATweFC0", "Seething Blight": "Gixyg4DKrK3zSZt4",
  "Shadow Mask": "88RMlBlB3uXxvzOn", "Symptom Shift": "LsQkDSEbvQ7S0b3L", "Transfer Life": "WiCs6a65AnrGEY8Q", "Venomous Weapon": "vnAEcFSRA2xUhF58",
  "Abyss": "LLmPfmG5yRVzmD2x", "Contagion": "x75KjOuq1UE1KGFM", "Lethal Dosage": "kPMIUSuEpQ8Az5HK", "Fell Resonance": "iQwhZxs3JmvrWwym" };
const item = (n) => game.items.get(MASTER[n]);
{
  const r1 = await M.migrate(game, (l) => (out.migration.lines ??= []).push(l));
  out.migration.first = r1.summary;
  const cls = game.actors.get("UwEys8l4AuitEI8z");
  out.migration.benefit = cls?.system?.props?.benefit_dropdown;
  const rows = (n) => live(item(n)?.system?.props?.effect_table).map((r) => r.effect_label).join(",");
  out.migration.rows = Object.fromEntries(["Encroaching Hex", "Acid Splash", "Symptom Shift", "Abyss", "Contagion", "Lethal Dosage"].map((n) => [n, rows(n)]));
  out.migration.copyRows = live(cls?.items?.get("rMUwmkAhyM2Q8NIf")?.system?.props?.effect_table).map((r) => r.effect_label).join(",");
  out.migration.boundAe = [item("Abyss"), cls?.items?.get("rMUwmkAhyM2Q8NIf")].map((i) => (i?.effects?.contents ?? []).map((e) => `${e.name}:${e.changes.map((c) => c.key + "=" + c.value)}:${e.flags?.[NS]?.lifetimeMode}`).join("|"));
  out.migration.aura = (item("Aura of Decay")?.effects?.contents ?? []).map((e) => e.flags?.[NS]?.reactionConfig?.effect_table?.[0]?.damage_amount);
  out.migration.solo = Object.fromEntries(Object.keys(MASTER).map((n) => [n, item(n)?.flags?.[NS]?.animSolo?.move ?? null]));
  out.migration.ritualism = JSON.stringify(Object.values(await import("/modules/fabula-ultima-companion/scripts/ritual-system/ritual-const.js")).find((v) => v?.RITUALISM)?.RITUALISM?.classes);
  out.migration.second = (await M.migrate(game, (l) => (out.migration.lines2 ??= []).push(l))).summary;
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const IMP = "Imp";
const debuffTpl = (name) => { for (const it of game.items) { if (it.type !== "activeEffectContainer") continue; const e = it.effects.find((x) => x.name === name); if (e) return e.toObject(); } return null; };
const origHint = SimMode.takePickHint.bind(SimMode);
async function run(label, o) {
  if (!want(label)) return;
  const a = pc("Hina"); const res = { err: null };
  const imp = game.actors.getName(IMP);
  const impProps = Object.fromEntries(["current_hp", "max_hp", ...Array.from({ length: 9 }, (_, i) => `affinity_${i + 1}`)].map((k) => [k, imp.system.props[k]]));
  const addedAe = [];
  try {
    const docs = (o.skills ?? []).map(([n, sl]) => { const x = item(n).toObject(); delete x._id; x.system.props.level = sl ?? 1; foundry.utils.setProperty(x, `flags.${NS}.hxTest`, true); return x; });
    // a same-named skill she already has would shadow the test copy
    const clash = a.items.filter((i) => docs.some((d) => d.name === i.name) && !i.getFlag(NS, "hxTest"));
    res.clash = clash.map((i) => i.name);
    await a.createEmbeddedDocuments("Item", docs);
    await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_hp": a.system.props.max_hp });
    await imp.update(Object.fromEntries([["system.props.current_hp", o.impHp ?? imp.system.props.max_hp], ...Array.from({ length: 9 }, (_, i) => [`system.props.affinity_${i + 1}`, (o.aff ?? {})[i + 1] ?? "NA"])]));
    for (const [who, names] of Object.entries(o.preAes ?? {})) { const ac = pc(who); const made = await ac.createEmbeddedDocuments("ActiveEffect", names.map(debuffTpl).filter(Boolean)); addedAe.push([ac, made.map((e) => e.id)]); }
    globalThis.__FU_HEXER_ANIM_LOG = []; globalThis.__FU_HEXER_DET_LOG = []; globalThis.__FU_HEXER_TEST_KEEP = o.keep;
    const hints = [...(o.hints ?? [])];
    const foeTok = () => { const d = FUCompanion.api.experimental.battleDirector?.getActiveDirector?.(); const c = (d?.dCombat?.combatants ?? []).find((x) => (x.side ?? (Number(x.disposition) === -1 ? "enemy" : "party")) === "enemy" && !x.defeated && Number(x.actorDoc?.system?.props?.current_hp ?? 0) > 0); return c?.tokenDoc?.uuid ?? null; };
    SimMode.takePickHint = () => origHint() ?? ((hints.length || o.hintFoe) ? { label: hints[0] ?? undefined, tokenUuid: o.hintFoe ? foeTok() : undefined } : null);
    const rnd0 = CONFIG.Dice.randomUniform; if (o.maxDice) CONFIG.Dice.randomUniform = () => 0.0001;
    const hpLog = [], aeLog = [];
    const pre = new Map(); const h1p = Hooks.on("preUpdateActor", (x, diff) => { if (diff?.system?.props?.current_hp !== undefined) pre.set(x.uuid, x.system.props.current_hp); });
    const h1 = Hooks.on("updateActor", (x, diff) => { const hp = diff?.system?.props?.current_hp; if (hp !== undefined) hpLog.push(`${x.name}#${String(x.token?.id ?? x.id).slice(-3)}:${pre.get(x.uuid)}→${hp}`); });
    const tag = (e) => `${e.parent?.name}#${String(e.parent?.token?.id ?? e.parent?.id).slice(-3)}`;
    const hA = Hooks.on("createActiveEffect", (e) => aeLog.push(`+${tag(e)}:${e.name}${(e.changes ?? []).some((c) => c.key === "cannot_target_uuids") ? "[" + e.changes.find((c) => c.key === "cannot_target_uuids").value.split(",").filter(Boolean).length + "]" : ""}`));
    const hD = Hooks.on("deleteActiveEffect", (e) => aeLog.push(`-${tag(e)}:${e.name}`));
    const cons = []; const ow = console.warn, oe = console.error;
    const keep = (t) => /hexer|Hexer|hex_|aby_|cg_|ld_|acid|Abyss|Contagion|Lethal|Deteriorate|Symptom/i.test(t);
    console.warn = (...x) => { const t = x.map((v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" "); if (keep(t)) cons.push("W " + t.slice(0, 260)); return ow(...x); };
    console.error = (...x) => { const t = x.map(String).join(" "); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 300)); return oe(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/hex_|aby_|cg_|ld_|acid_|ss_|aod_|det_|plague|hexer|Hexer|Contagion|Lethal|Abyss|Deteriorate|Symptom|Aura of Decay|reaction.*(fired|skip)|deal_damage|apply_ae|transfer_ae|remove_ae|chain: step/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: imp.uuid, quantity: o.imps ?? 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? 2, expectedRounds: o.rounds ?? 2, guests: false,
      scripts: (o.casts ?? []).map(([sk, targets, caster]) => ({ caster: caster ? (caster === IMP ? imp.uuid : pc(caster).uuid) : a.uuid, skill: sk, attack: sk === "Attack", targets, once: true })) }); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    CONFIG.Dice.randomUniform = rnd0; SimMode.takePickHint = origHint;
    console.warn = ow; console.error = oe; Hooks.off("updateActor", h1); Hooks.off("preUpdateActor", h1p); Hooks.off("createActiveEffect", hA); Hooks.off("deleteActiveEffect", hD);
    if (lg) lg.push = push;
    res.simOk = !!r; res.hp = hpLog.slice(0, 60); res.ae = aeLog.filter((t) => !/Guard|Defend|Turn|Acted|Action|Battle|Stand|Focus/i.test(t)).slice(0, 80);
    res.anim = (globalThis.__FU_HEXER_ANIM_LOG ?? []).map((x) => `${x.m}${x.variant ? "<" + x.variant + ">" : ""}`);
    res.det = globalThis.__FU_HEXER_DET_LOG; res.cons = cons.slice(0, 40); res.bd = L.slice(0, 140);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "hxTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  try { await imp.update(Object.fromEntries(Object.entries(impProps).map(([k, v]) => [`system.props.${k}`, v]))); } catch (_) {}
  for (const [ac, ids] of addedAe) { try { await ac.deleteEmbeddedDocuments("ActiveEffect", ids.filter((id) => ac.effects.has(id)), { fuDetBypass: true }); } catch (_) {} }
  delete globalThis.__FU_HEXER_TEST_KEEP;
  await wait(2500);   // let late reactions (a chained Lethal Dosage) settle before the next battle
  out.scenarios[label] = res;
}

// Encroaching Hex: fill on an offensive spell (Acid Splash, which also splashes the other imp), burst at her next turn start
await run("hex", { skills: [["Encroaching Hex", 5], ["Acid Splash", 1]], casts: [["Acid Splash", "enemy"]], rounds: 3, maxDice: true, hints: ["Poison"], hintFoe: true });
// Abyss: Disease on a poison-immune imp; Dread on both dark-immune imps (bound to each other for the round)
await run("abyss_dis", { skills: [["Abyss", 1]], casts: [["Abyss", "self"]], rounds: 1, aff: { 9: "IM" }, hints: ["Rift of Disease"], hintFoe: true });
await run("abyss_dread", { skills: [["Abyss", 1]], casts: [["Abyss", "self"]], rounds: 2, aff: { 4: "IM" }, hints: ["Rift of Dread"] });
// Contagion: Muddle lands → once per action, passed to one more creature
await run("contagion", { skills: [["Contagion", 1], ["Muddle", 1]], casts: [["Muddle", "enemy"]], rounds: 1, maxDice: true });
// Lethal Dosage: Acid Splash drops weak imps; the poison splash chains
await run("lethal", { skills: [["Lethal Dosage", 1], ["Acid Splash", 1]], casts: [["Acid Splash", "enemy"]], imps: 3, impHp: 12, rounds: 1, maxDice: true });
// Aura of Decay on Hina, an imp swings its Pitchfork at her
await run("aura", { skills: [["Aura of Decay", 1]], casts: [["Aura of Decay", "self"], ["Pitchfork", ["Hina"], IMP]], rounds: 2, imps: 1 });
// Symptom Shift: Blanche has Weak + Slow → one passes on, the other is cured
await run("symptom", { skills: [["Symptom Shift", 1]], allies: ["Blanche"], preAes: { Blanche: ["Weak", "Slow"] }, casts: [["Symptom Shift", ["Blanche"]]], rounds: 1, imps: 1, hints: ["Weak"] });
// Deteriorate (Weak) then Plague consumes the Weak → the imp keeps it, the mark ends
await run("det_plague", { skills: [["Deteriorate", 1], ["Plague", 1]], casts: [["Deteriorate", "enemy"], ["Plague", "enemy"]], rounds: 2, imps: 1, maxDice: true, hints: ["Weak"] });
// Deteriorate, then the Weak countdown runs out → kept once
await run("det_expiry", { skills: [["Deteriorate", 1]], casts: [["Deteriorate", "enemy"]], rounds: 5, imps: 1, maxDice: true, hints: ["Weak"] });
// the other takes play (anim seam): Venomous Weapon (free attack), Blind, Pressure, Shadow Mask, Seething Blight, Transfer Life
await run("takes", { skills: [["Venomous Weapon", 1], ["Blind", 1]], casts: [["Venomous Weapon", "self"], ["Blind", "enemy"]], rounds: 2, imps: 2, maxDice: true });
await run("takes2", { skills: [["Pressure", 1], ["Shadow Mask", 1], ["Transfer Life", 1], ["Seething Blight", 1]], allies: ["Blanche"], preAes: { Imp: ["Slow"] },
  casts: [["Seething Blight", "enemy"], ["Pressure", "enemy"], ["Shadow Mask", "self"], ["Transfer Life", ["Blanche"]]], rounds: 4, imps: 2, maxDice: true });
return out;
