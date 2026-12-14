// HFA Chanter (2026-12-14): Magichant verses + after-verse skills through the FSM. Runner only.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hfacls --port 30351 \
//     --code feat/hfa-classes --fast --eval <this file> --dump out.json
// globalThis.__HFC = { only: ["frantic", …] } picks scenarios (default: all).
// The singer is Cradle with a test songbook (Hope + Flame keys, all 7 tones); the verse comes from __FU_CHANTER_TEST_VERSE.
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__HFC ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, static: {}, scenarios: {} };
for (let i = 0; i < 160 && !game.actors.getName("Cradle")?.items?.getName("Magichant"); i++) await wait(250);
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const R = await import("/modules/fabula-ultima-companion/scripts/chanter/chanter-rules.js");
const V = await import("/modules/fabula-ultima-companion/scripts/chanter/chanter-verse.js");
const RC = await import("/modules/fabula-ultima-companion/scripts/ritual-system/ritual-const.js");

// ── migration ──
{
  const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-14-hfa-chanter.js");
  for (const n of Object.keys(M.SPEC ?? {})) { const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
    out.migration[n] = { copies: all().filter((i) => i.name === n).length, rows: live(w?.system?.props?.effect_table).map((r) => r.effect_label).join(","), reactions: live(w?.system?.props?.reaction_config_table).length, aes: (w?.effects ?? []).map((e) => `${e.name}${e.disabled ? "(off)" : ""}`) }; }
  const c = game.actors.getName("Cradle");
  out.migration.cradle = { magichantSl: R.magichantSl(c), keys: R.keysOf(c).map((k) => `${k.name}/${k.type}/${k.status}/${k.attr}/${k.rec}`), tones: R.tonesOf(c), learn: R.learnState(c), theme: R.themeOf(c) };
  out.migration.ritualism = JSON.stringify(RC.RITUALISM ?? RC).slice(0, 300);
  out.migration.second = (await M.migrate(game)).slice(0, 6);
}
// ── static: rules ──
out.static = {
  costHigh: R.verseCost({ volume: "high", keyName: "Hope" }), costThemeHalf: R.verseCost({ volume: "high", keyName: "Hope", themeKeys: ["hope"] }),
  costChordMp: R.verseCost({ volume: "medium", keyName: "Flame", chord: "mp" }), costChordFp: R.verseCost({ volume: "medium", keyName: "Flame", chord: "fp" }),
  costLowChord: R.verseCost({ volume: "low", keyName: "Flame", chord: "mp" }),
  oddMed: R.oddWarning("medium", "Frantic"), oddHigh: R.oddWarning("high", "Calm"), oddOk: R.oddWarning("high", "Frantic"),
};

const SINGER = "Cradle";
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const ES = await import(BD + "equipment-swap.js");
const TESTFX = /Verse Sung|Now Playing|Sound Barrier|Power Chord|Energetic|Lively|Menacing|Resist|Unresisted|Resonance|Rally|Shaken|Dazed|Weak|Slow/;
async function strip(a) {
  const ids = a.effects.filter((e) => TESTFX.test(e.name ?? "")).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  const old = a.items.filter((i) => i.getFlag(NS, "hfcTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old);
}
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.hfcTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const skillItem = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && i.system?.props?.item_type !== "weapon");
const weaponItem = (s) => game.items.find((i) => i.name === s && i.system?.props?.item_type === "weapon");
const BOOK = { $deleted: false, chanter_key_name: "Flame", chanter_key_type: "", chanter_key_status_effect: "", chanter_key_attribute: "", chanter_key_recovery: "" };

const FOE = "Test Target Enemy";
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(SINGER); const res = { err: null };
  const saved = { keys: foundry.utils.deepClone(a.system.props.chanter_key_list ?? {}), tones: foundry.utils.deepClone(a.system.props.chanter_tone_list ?? {}), flags: foundry.utils.deepClone(a.flags?.[NS]?.chanter ?? null) };
  try {
    await strip(a);
    // test songbook: Hope (the sheet's) + Flame, all 7 tones
    const keys = { ...saved.keys, 90: BOOK }, tones = { ...saved.tones };
    R.TONES.forEach((t, i) => { if (!R.tonesOf(a).includes(t)) tones[90 + i] = { $deleted: false, chanter_tone_name: t, chanter_tone_effect: "" }; });
    await a.update({ "system.props.chanter_key_list": keys, "system.props.chanter_tone_list": tones, [`flags.${NS}.-=chanter`]: null });
    if (o.theme) await a.setFlag(NS, "chanter.theme", o.theme);
    if (o.weapon) { const w = await give(a, weaponItem(o.weapon)); await ES.applyEquipmentSwap(a, { main: w.id, off: null }); if (!w.system?.props?.isEquipped) await w.update({ "system.props.isEquipped": true }); }
    for (const s of o.skills ?? []) if (!a.items.getName(s)) await give(a, skillItem(s), { system: { props: { level: o.sl ?? 2 } } });
    await a.update({ "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": a.system.props.max_hp, "system.props.current_fp": o.fp ?? 3 });
    res.spec = (() => { const s = V.verseSpec(a); return { keys: s.keys.map((k) => k.name), tones: s.tones, mp: s.mp, calm: s.calm, frantic: s.frantic, skills: s.skills }; })();
    // the verse(s): one per declaration, the last repeats
    const verses = o.verses; let vi = 0;
    Object.defineProperty(globalThis, "__FU_CHANTER_TEST_VERSE", { configurable: true, get: () => verses[Math.min(vi++, verses.length - 1)] });
    const SM = sim.mode;
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const orig = SM.recordDeclaration.bind(SM); SM.recordDeclaration = (k, s) => { SM.armDice(9, 12, 8, 12); return orig(k, s); };
    const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.noteAll || /Chanter|mc_|vx_|th_|rz_|rly_|ech_|Magichant|verse|Theme|Resonance|Vibrato|free_action/i.test(t)) L.push((k + ": " + t).slice(0, 220)); return onote(k, t, ...z); };
    const mine = (act) => act?.name === a.name || act?.name?.startsWith?.(a.name + " [SIM]");
    const mp = [], fp = [], hp = [], foeHp = [];
    const hk = Hooks.on("updateActor", (act, d) => {
      const m = foundry.utils.getProperty(d, "system.props.current_mp"), f = foundry.utils.getProperty(d, "system.props.current_fp"), h = foundry.utils.getProperty(d, "system.props.current_hp");
      if (mine(act) && m != null) mp.push(m); if (mine(act) && f != null) fp.push(f); if (mine(act) && h != null) hp.push(h); if (act?.name?.startsWith?.(FOE) && h != null) foeHp.push(h); });
    const made = [], gone = [];
    const hk2 = Hooks.on("createActiveEffect", (e) => { if (e.parent instanceof Actor) made.push(`${e.parent.name.replace(/ \[SIM\].*/, "")}: ${e.name}`); });
    const hk3 = Hooks.on("deleteActiveEffect", (e) => { if (e.parent instanceof Actor && TESTFX.test(e.name)) gone.push(`${e.parent.name.replace(/ \[SIM\].*/, "")}: ${e.name}`); });
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/mc_|vx_|th_|rz_|rly_|ech_|chanter|Chanter|threw|Menacing|menacing|element|retyp|adjust_damage|grant/i.test(t) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 220)); } return push(...x); };
    const clog = console.log, cwarn = console.warn;
    console.log = (...x) => { if (String(x[0]).includes("[FU Chanter]")) L.push(x.map(String).join(" ").slice(0, 220)); return clog(...x); };
    console.warn = (...x) => { if (String(x[0]).includes("[FU Chanter]")) L.push("WARN " + x.map(String).join(" ").slice(0, 220)); return cwarn(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(FOE).uuid, quantity: o.foes ?? 1 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: o.force ?? [],
      scripts: [{ caster: a.uuid, skill: "Magichant", attack: false, targets: o.targets ?? "self", once: false }, ...(o.allyAttack ? [{ caster: pc(o.allyAttack).uuid, skill: "Attack", attack: true, targets: "enemy", once: false }] : [])] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    console.log = clog; console.warn = cwarn;
    SM.recordDeclaration = orig; SM.note = onote; SM.takePickHint = otake; Hooks.off("updateActor", hk); Hooks.off("createActiveEffect", hk2); Hooks.off("deleteActiveEffect", hk3); if (lg) lg.push = push;
    delete globalThis.__FU_CHANTER_TEST_VERSE;
    res.simOk = !!r; res.verseCalls = vi; res.mp = mp; res.fp = fp; res.hp = hp; res.foeHp = foeHp; res.made = made; res.gone = gone; res.log = L.slice(0, O.logN ?? 40);
    res.flags = foundry.utils.deepClone(a.flags?.[NS]?.chanter ?? null);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { delete globalThis.__FU_CHANTER_TEST_VERSE; await strip(a);
    await a.update({ "system.props.chanter_key_list": saved.keys, "system.props.chanter_tone_list": saved.tones, [`flags.${NS}.-=chanter`]: null });
    // CSB tables merge: delete the test rows explicitly
    await a.update({ "system.props.chanter_key_list.-=90": null, ...Object.fromEntries(R.TONES.map((_, i) => [`system.props.chanter_tone_list.-=${90 + i}`, null])) });
    if (saved.flags) await a.setFlag(NS, "chanter", saved.flags);
  } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}

const V1 = (volume, key, tone, chord = "none") => ({ volume, key, tone, chord });
// High Frantic Hope: every enemy takes 2·WLP die + level bonus dark damage; −30 MP; Verse Sung marker; lastVerse flag
await run("frantic", { verses: [V1("high", "Hope", "Frantic")], foes: 2, targets: "enemy" });
// Haunting Hope: Shaken + Unresisted (Dark) on each enemy
await run("haunting", { verses: [V1("high", "Hope", "Haunting")], targets: "enemy" });
// Menacing Flame: Menacing (Fire) on the enemy
await run("menacing", { verses: [V1("high", "Flame", "Menacing")], targets: "enemy" });
// Low on yourself: Calm Hope (HP), Lively Flame (Might), Solemn Flame (Resist Fire), Energetic Flame
await run("calm", { verses: [V1("low", "Hope", "Calm")] });
await run("lively", { verses: [V1("low", "Flame", "Lively")] });
await run("solemn", { verses: [V1("low", "Flame", "Solemn")] });
await run("energetic", { verses: [V1("low", "Flame", "Energetic")] });
// Medium Lively with an ally (Hina): the ally gets it, the singer doesn't
await run("medium", { verses: [V1("medium", "Flame", "Lively")], allies: ["Hina"] });
// Power Chord (MP): medium = 40 MP, Power Chord AE on the team; Sound Barrier after a medium verse
await run("chord-barrier", { verses: [V1("medium", "Flame", "Lively", "mp")], allies: ["Hina"], skills: ["Power Chord", "Sound Barrier"] });
// Theme Song: verse in its key → start offer → Now Playing (RS dark + 5 dark); round 2: Hope costs half; round 3 another key ends it
await run("theme", { verses: [V1("high", "Hope", "Frantic"), V1("high", "Hope", "Frantic"), V1("high", "Flame", "Frantic")], skills: ["Theme Song"], rounds: 3,
  theme: { name: "Shadow Waltz", key: "Hope", track: "" }, picks: ["Start Shadow Waltz"], targets: "enemy" });
// Resonance: arcane weapon, High verse → Rally (foes marked, allies spotted)
await run("resonance", { verses: [V1("high", "Hope", "Haunting")], skills: ["Resonance"], weapon: "Staff", picks: ["Rally"], allies: ["Hina"], targets: "enemy" });
// Menacing then Hina's attack: the hit turns fire, the AE is used up
await run("menacing-hit", { verses: [V1("high", "Flame", "Menacing")], allies: ["Hina"], allyAttack: "Hina", targets: "enemy", rounds: 2 });
// Rally then Hina's attack: +SL damage; Echo: Cradle recovers SL MP per hit
await run("rally-hit", { verses: [V1("high", "Hope", "Haunting")], skills: ["Resonance"], weapon: "Staff", picks: ["Start Theme Song", "Rally"], allies: ["Hina"], allyAttack: "Hina", targets: "enemy" });
await run("echo-hit", { verses: [V1("high", "Hope", "Haunting")], skills: ["Resonance"], weapon: "Staff", picks: ["Start Theme Song", "Echo"], allies: ["Hina"], allyAttack: "Hina", targets: "enemy" });
// Low Menacing Flame on the foe, then Cradle's own Vibrato attack: the hit is fire, Menacing is used up, Echo gives Cradle SL MP
await run("vibrato-menacing-echo", { verses: [V1("low", "Flame", "Menacing")], skills: ["Vibrato", "Resonance"], weapon: "Staff", picks: ["Echo"], targets: "enemy" });
// Vibrato: Low verse → free attack
await run("vibrato", { verses: [V1("low", "Hope", "Calm")], skills: ["Vibrato"], weapon: "Staff" });
return out;
