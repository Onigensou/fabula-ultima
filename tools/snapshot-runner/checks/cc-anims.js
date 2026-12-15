// Core-class anims (2026-12-15, feat/core-class-anims): the migration, the copies it flags, its rows, the cc router's plans,
// every take played on the board, a BD Lux turn, a Gamble chain and play_animation {var}. Runner only.
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile cc --snapshot snap-cc        (from the main Data dir)
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true node ../snapshot-runner/bin/run.mjs --snapshot snap-cc \
//     --port 30131 --code feat/core-class-anims --eval <this file> --dump out.json          (canvas ON: the takes draw)
// globalThis.__CCA = { only: ["mig", "flags", "rows", "plans", "plays", "lux", "gamble", "var"], keys: [...] } picks parts.
const NS = "fabula-ultima-companion", MOD = "/modules/fabula-ultima-companion/", BD = MOD + "scripts/battle-director/";
const O = Object.assign({ only: null, keys: null, pace: "fast" }, globalThis.__CCA ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { asserts: [] };
const ok = (name, cond, detail) => { out.asserts.push({ name, ok: !!cond, ...(cond ? {} : { detail }) }); return !!cond; };

// console capture
const cap = { errors: [], warns: [] };
{ const ce = console.error.bind(console), cw = console.warn.bind(console);
  console.error = (...a) => { cap.errors.push(a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" ").slice(0, 500)); return ce(...a); };
  console.warn = (...a) => { cap.warns.push(a.map((x) => String(x?.message ?? x)).join(" ").slice(0, 300)); return cw(...a); };
  window.addEventListener("error", (e) => cap.errors.push("window.error " + String(e?.error?.stack ?? e?.message).slice(0, 500)));
  window.addEventListener("unhandledrejection", (e) => cap.errors.push("unhandled " + String(e?.reason?.stack ?? e?.reason).slice(0, 500))); }
// every animation payload published (director-animation + playScriptNoGate set globalThis.__PAYLOAD)
const NOISE = /The Forge|file upload request|\[ActionReader\]\[MatchAndPickAction\] ERROR .*no evaluated rows/;
const real = (list) => list.filter((e) => !NOISE.test(e));
const BACK = /clip missing: px_[a-z_]+_back$/;   // a pixelfx effect with no back layer (shared pxfx helper: a no-op dummy)
const seen = [];
{ let _p = globalThis.__PAYLOAD;
  Object.defineProperty(globalThis, "__PAYLOAD", { configurable: true, get: () => _p, set: (v) => { _p = v;
    if (v) seen.push({ t: Math.round(performance.now()), variant: v.variant ?? null, cc: String(v.animationScriptRaw ?? "").startsWith("// Core classes"), keys: Object.keys(v).length }); } }); }

const MIG = await import(MOD + "data-migrations/2026-12-15-cc-anims.js");
const CC = await import(MOD + "scripts/core-classes/cc-anim.js");
const A = await import(MOD + "scripts/core-classes/cc-anims.js");
const MOVES = {
  "Bind and Summon": ["ar_bind", "ar_bind"], "Shadow Strike": ["dk_shadow", "none"],
  "Flare": ["el_flare", "el_flare"], "Ignis": ["el_ignis", "el_ignis"], "Rift": ["el_rift", "el_rift"], "Thunderbolt": ["el_thunder", "el_thunder"],
  "Terra": ["el_terra", "el_terra"], "Ventus": ["el_ventus", "el_ventus"], "Vortex": ["el_vortex", "el_vortex"], "Wind Wall": ["el_windwall", "el_windwall"], "Soaring Strike": ["el_soar", "none"],
  "Drain Vigor": ["en_drain", "en_drain"], "Anomaly": ["en_anomaly", "en_anomaly"], "Mirror": ["en_mirror", "en_mirror"], "Dark Weapon": ["en_darkweapon", "en_darkweapon"],
  "Gamble": ["en_gamble", "none"], "Stolen Time": ["en_stolen", "none"], "Umbra": ["en_umbra", "en_umbra"],
  "Aura": ["sp_aura", "sp_aura"], "Barrier": ["sp_barrier", "sp_barrier"], "Reinforce": ["sp_reinforce", "sp_reinforce"], "Awaken": ["sp_awaken", "sp_awaken"],
  "Soul Weapon": ["sp_soulweapon", "sp_soulweapon"], "Lux": ["sp_lux", "sp_lux"], "Torpor": ["sp_torpor", "sp_torpor"], "Hallucination": ["sp_hallucination", "sp_hallucination"],
  "Enrage": ["sp_enrage", "sp_enrage"], "Mercy": ["sp_mercy", "sp_mercy"],
};
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];
const isGear = (i) => GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase());
const live = (t) => Object.entries(t ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);
const rowsOf = (i) => live(i.system?.props?.effect_table).map(([, r]) => r);
const row = (i, l) => rowsOf(i).find((r) => String(r.effect_label ?? "").trim() === l) ?? null;
const steps = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const where = (i) => `${i.parent ? i.parent.name + "/" : "world/"}${i.name}`;
const ownScript = (i) => !!String(i.system?.props?.animation_script ?? "").replace(/<[^>]+>/g, "").trim();
const solo = (i) => i.flags?.[NS]?.animSolo ?? null;

// ── 1. migration ──
if (want("mig")) {
  const has = () => JSON.stringify(game.settings.get(NS, "appliedMigrations") ?? "").includes(MIG.key);
  for (let i = 0; i < 240 && !has(); i++) await wait(250);
  ok("mig: ledger has 2026-12-15-cc-anims after boot", has(), String(JSON.stringify(game.settings.get(NS, "appliedMigrations"))).slice(-400));
  const second = await MIG.migrate(game);
  out.migSecond = second;
  ok("mig: a second run writes 0", !second.some((l) => l.startsWith("~") || l.startsWith("!")), second.filter((l) => !l.startsWith("-")));
}

// ── 2. flags on the copies ──
if (want("flags")) {
  const all = [...game.items.map((i) => ({ i, k: "world" })), ...game.actors.contents.flatMap((a) => a.items.contents.map((i) => ({ i, k: a.type === "character" && a.hasPlayerOwner ? "pc" : "npc" })))];
  out.flags = {};
  const bad = [];
  for (const [name, [move, turn]] of Object.entries(MOVES)) {
    const c = all.filter(({ i }) => i.name === name && !isGear(i));
    const s = out.flags[name] = { world: 0, pc: 0, npc: 0, flagged: 0, own: [], npcTouched: [] };
    for (const { i, k } of c) {
      s[k]++;
      const f = solo(i);
      if (k === "npc") { if (f?.family === "cc") s.npcTouched.push(where(i)); continue; }
      if (ownScript(i)) { s.own.push(where(i)); if (f?.family === "cc") bad.push(`${where(i)}: own script AND flagged`); continue; }
      if (f?.family === "cc" && f.move === move && f.turn === turn) s.flagged++;
      else bad.push(`${where(i)} [${i.parent?.type ?? "world"}]: ${JSON.stringify(f)}`);
    }
    if (!s.own.length) delete s.own; if (!s.npcTouched.length) delete s.npcTouched;
  }
  ok("flags: every world / class-sheet / PC copy flagged {cc, move, turn}", bad.length === 0, bad.slice(0, 30));
  ok("flags: no NPC copy flagged", !Object.values(out.flags).some((s) => s.npcTouched), Object.fromEntries(Object.entries(out.flags).filter(([, s]) => s.npcTouched).map(([n, s]) => [n, s.npcTouched])));
  const pg = game.actors.getName("Pyro Gorger"), pgI = pg?.items.getName("Ignis");
  ok("flags: Pyro Gorger's Ignis untouched", pg && (!pgI || !solo(pgI)), { actor: !!pg, type: pg?.type, ignis: !!pgI, flag: pgI && solo(pgI) });
  out.pyroGorger = { found: !!pg, type: pg?.type, hasIgnis: !!pgI };
  const ge = game.actors.find((a) => a.name.includes("Geist")), geSS = ge?.items.getName("Shadow Strike");
  ok("flags: Geist's Shadow Strike untouched (own script)", ge && geSS && !solo(geSS), { actor: ge?.name, type: ge?.type, ss: !!geSS, own: geSS && ownScript(geSS), flag: geSS && solo(geSS) });
  const hina = game.actors.getName("Hina");
  const hv = hina?.items.find((i) => /^Bind and Summon \(variant\)/.test(i.name)), hl = hina?.items.getName("Lux");
  ok("flags: Hina's Bind and Summon (variant) untouched", hv && !solo(hv), { found: !!hv, flag: hv && solo(hv) });
  ok("flags: Hina's Lux flagged sp_lux", hl && solo(hl)?.family === "cc" && solo(hl)?.move === "sp_lux", { found: !!hl, flag: hl && solo(hl) });
  out.classSheets = ["Elementalist", "Entropist", "Spiritist", "Arcanist", "Darkblade"].map((n) => { const a = game.actors.getName(n);
    return `${n}: ${a ? a.type : "missing"} ${a ? a.items.filter((i) => MOVES[i.name]).map((i) => `${i.name}${solo(i) ? "✓" : "✗"}`).join(" ") : ""}`; });
}

// ── 3. rows ──
if (want("rows")) {
  const copies = (n) => [...game.items.filter((i) => i.name === n), ...game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner).flatMap((a) => a.items.filter((i) => i.name === n))].filter((i) => !isGear(i) && !ownScript(i));
  const fails = [], counts = {};
  for (const it of copies("Shadow Strike")) {
    counts.ss = (counts.ss ?? 0) + 1;
    for (const l of ["ss_freeattack", "ss_freeattack_p"]) { const r = row(it, l); if (r && r.free_anim_ref !== "self#dk_shadow") fails.push(`${where(it)} ${l}: ${r.free_anim_ref}`); if (!r && l === "ss_freeattack") fails.push(`${where(it)} no ${l}`); }
  }
  for (const it of copies("Soaring Strike")) { counts.sst = (counts.sst ?? 0) + 1; const r = row(it, "sst_free"); if (r?.free_anim_ref !== "self#el_soar") fails.push(`${where(it)} sst_free: ${r?.free_anim_ref}`); }
  for (const it of copies("Dark Weapon")) { counts.dw = (counts.dw ?? 0) + 1; const r = row(it, "dw_free"); if (r?.free_anim_ref !== "self#en_darkweapon:atk") fails.push(`${where(it)} dw_free: ${r?.free_anim_ref}`); }
  out.gambleRows = null;
  for (const it of copies("Gamble")) {
    counts.g = (counts.g ?? 0) + 1;
    for (const [b, r, tgt] of [["g_b1", "r1", "self"], ["g_b23", "r2", "all_combatants"], ["g_b46", "r4", "all_combatants"]]) {
      const k = row(it, b.replace("g_b", "g_k")), a = row(it, b.replace("g_b", "g_a")), br = row(it, b);
      if (!k || !a || !br) { fails.push(`${where(it)} ${b}: missing wrap/anim/branch ${!!k}/${!!a}/${!!br}`); continue; }
      if (String(k.condition_formula ?? "") !== String(br.condition_formula ?? "") || !String(br.condition_formula ?? "").trim()) fails.push(`${where(it)} ${k.effect_label} cond "${k.condition_formula}" vs ${b} "${br.condition_formula}"`);
      if (steps(k.chain_steps).join(",") !== `${a.effect_label},${b}`) fails.push(`${where(it)} ${k.effect_label} steps ${k.chain_steps}`);
      if (a.effect_kind !== "play_animation" || a.action_ref !== `Gamble#en_gamble:${r}` || a.target_ref !== tgt) fails.push(`${where(it)} ${a.effect_label}: ${a.effect_kind} ${a.action_ref} ${a.target_ref}`);
    }
    const menu = steps(row(it, "g_menu")?.menu_option_refs);
    if (["g_b1", "g_b23", "g_b46"].some((x) => menu.includes(x)) || !["g_k1", "g_k23", "g_k46"].every((x) => menu.includes(x))) fails.push(`${where(it)} g_menu: ${menu}`);
    const s78 = steps(row(it, "g_b78")?.chain_steps), s9 = steps(row(it, "g_b9")?.chain_steps);
    if (s78.indexOf("g_a78") !== s78.indexOf("g_b78_pick") + 1 || s78.indexOf("g_b78_pick") < 0) fails.push(`${where(it)} g_b78: ${s78}`);
    if (s9.indexOf("g_a9") !== s9.indexOf("g_b9_el") + 1 || s9.indexOf("g_b9_el") < 0) fails.push(`${where(it)} g_b9: ${s9}`);
    const a78 = row(it, "g_a78"), a9 = row(it, "g_a9");
    if (a78?.action_ref !== "Gamble#en_gamble:r7" || a78?.target_ref !== "g_b78_pick") fails.push(`${where(it)} g_a78 ${a78?.action_ref} ${a78?.target_ref}`);
    if (a9?.action_ref !== "Gamble#en_gamble:r9:e{gelem}" || a9?.target_ref !== "g_b9_pick") fails.push(`${where(it)} g_a9 ${a9?.action_ref} ${a9?.target_ref}`);
    out.gambleRows ??= { menu, g_b78: s78, g_b9: s9, g_k1: row(it, "g_k1"), g_b1cond: row(it, "g_b1")?.condition_formula };
  }
  out.stolenRows = null;
  for (const it of copies("Stolen Time")) {
    counts.st = (counts.st ?? 0) + 1;
    for (const [ch, opt, pay] of [["st_slow", "slow", "st_pay1"], ["st_unslow", "unslow", "st_pay2"], ["st_equip", "equip", "st_pay3"], ["st_turn", "next", "st_pay4"]]) {
      const s = steps(row(it, ch)?.chain_steps), a = row(it, `st_a_${opt}`), after = row(it, pay) ? pay : `${ch}_pick`;
      if (s.indexOf(`st_a_${opt}`) !== s.indexOf(after) + 1 || s.indexOf(after) < 0) fails.push(`${where(it)} ${ch}: ${s} (after ${after})`);
      if (a?.action_ref !== `Stolen Time#en_stolen:${opt}` || a?.target_ref !== `${ch}_pick`) fails.push(`${where(it)} st_a_${opt}: ${a?.action_ref} ${a?.target_ref}`);
    }
    out.stolenRows ??= Object.fromEntries(["st_slow", "st_unslow", "st_equip", "st_turn"].map((c) => [c, row(it, c)?.chain_steps]));
  }
  out.rowCounts = counts;
  ok("rows: Shadow Strike / Soaring Strike / Dark Weapon / Gamble / Stolen Time rows as specified on every copy", fails.length === 0, fails.slice(0, 30));
  ok("rows: each of the 4 skills has >=1 copy checked", ["ss", "dw", "g", "st"].every((k) => counts[k] > 0), counts);
}

// ── board ──
const sc = canvas.scene; const G = sc?.grid?.size ?? 100;
const st = sc?.flags?.[NS]?.conflict?.stage ?? { x: sc.dimensions.sceneRect.x, y: sc.dimensions.sceneRect.y, w: sc.dimensions.sceneRect.width, h: sc.dimensions.sceneRect.height };
const ref = (x, y) => ({ x: st.x + x * st.w / 1682, y: st.y + y * st.h / 788 });
const at = (td, c) => { td.x = Math.round(c.x - (td.width * G) / 2); td.y = Math.round(c.y - (td.height * G) / 2); td.hidden = false; return td; };
let board = null;
async function setBoard() {
  if (board) return board;
  const old = sc.tokens.map((t) => t.id); if (old.length) await sc.deleteEmbeddedDocuments("Token", old);
  const mk = async (name, c, disp, flip) => { const a = game.actors.getName(name); const td = (await a.getTokenDocument({})).toObject(); td.disposition = disp;
    if (flip) td.texture.scaleX = -Math.abs(Number(td.texture.scaleX) || 1); const bs = String(a.system?.props?.sprite_battle ?? "").trim(); if (bs) td.texture.src = bs; return at(td, c); };
  const hina = game.actors.getName("Hina") ? "Hina" : "Test Caster";
  const docs = await sc.createEmbeddedDocuments("Token", [
    await mk(hina, ref(1280, 400), 1), await mk("Test Target Ally", ref(1420, 260), 1), await mk("Keren", ref(1460, 540), 1),
    await mk("Test Target Enemy", ref(300, 260), -1, true), await mk("Test Target Enemy", ref(380, 420), -1, true), await mk("Imp", ref(300, 580), -1, true)]);
  board = { caster: docs[0], allies: [docs[1], docs[2]], foes: [docs[3], docs[4], docs[5]] };
  await wait(2500);
  try { const v = FUCompanion.api.camera.restViewFor(sc); canvas.stage.pivot.set(v.x, v.y); canvas.stage.scale.set(v.scale, v.scale); } catch {}
  return board;
}
const synAr = (b, tgts, extra = {}) => ({ attacker: { tokenUuid: b.caster.uuid, actorUuid: b.caster.actor?.uuid }, targets: tgts.map((t) => t.uuid),
  perTargetResults: tgts.map(() => ({ hit: true })), preActivateMenuPicks: {}, ...extra });

// ── 4. plans (soloSpec on synthetic actions) ──
if (want("plans")) {
  const b = await setBoard(); const P = {};
  const plan = async (f, v, ar, item) => { const r = await CC.soloSpec(f, v, ar, item); return r ? { raw: !!r.script && !r.variant, ...(r.variant ? JSON.parse(r.variant) : {}), cc: r.script === A.CC_SCRIPT, tt: r.targetTokenUuids?.length } : null; };
  P.reinforce = await plan({ family: "cc", move: "sp_reinforce" }, "sp_reinforce", synAr(b, [b.allies[0]], { preActivateMenuPicks: { x: ["Slow"] } }));
  ok("plans: Reinforce pick Slow → cfg.opt 2", P.reinforce?.cfg?.opt === 2, P.reinforce);
  P.luxCrit = await plan({ family: "cc", move: "sp_lux" }, "sp_lux", synAr(b, [b.foes[0]], { perTargetResults: [{ hit: true, crit: true }] }));
  P.luxPlain = await plan({ family: "cc", move: "sp_lux" }, "sp_lux", synAr(b, [b.foes[0]]));
  ok("plans: Lux crit → cfg.opp 1 (plain → 0)", P.luxCrit?.cfg?.opp === 1 && P.luxPlain?.cfg?.opp === 0, { crit: P.luxCrit, plain: P.luxPlain });
  // Bind and Summon, Hina's Avatar of Vengeance
  const hina = game.actors.getName("Hina");
  const arcs = (hina?.items.contents ?? []).filter((i) => String(i.system?.props?.class ?? "").toLowerCase() === "arcanum" || i.flags?.[NS]?.isArcanum || /arcanum template/i.test(String(game.items.get(i.system?.template)?.name ?? "")));
  out.hinaArcana = arcs.map((a) => `${a.name} [${CC.arcanumElement(a) || "arcane"}] merge-script:${!!hina.items.find((i) => String(i.system?.container ?? "") === a.id && /merge/i.test(String(i.system?.props?.arcanum_role ?? "")) && String(i.system?.props?.animation_script ?? "").trim())}`);
  const aov = arcs.find((a) => /vengeance/i.test(a.name));
  const hTok = b.caster.actor?.name === "Hina" ? b.caster : null;
  P.bindAov = aov ? await plan({ family: "cc", move: "ar_bind" }, "ar_bind", { attacker: { tokenUuid: hTok?.uuid, actorUuid: hina.uuid }, targets: [], preActivateMenuPicks: { arcanum_control: [aov.name] } }, hina.items.getName("Bind and Summon")) : null;
  ok("plans: Bind and Summon picking Avatar of Vengeance → el fire (or its own merge script)", P.bindAov && (P.bindAov.el === "fire" || P.bindAov.raw), { aov: aov?.name, plan: P.bindAov, arcana: out.hinaArcana });
  P.bindNone = await plan({ family: "cc", move: "ar_bind" }, "ar_bind", synAr(b, []));
  ok("plans: Bind and Summon, no pick → el '' (Arcane)", P.bindNone?.el === "", P.bindNone);
  P.gamble = await plan({ family: "cc", move: "en_gamble" }, "en_gamble:r9:e5", null);
  ok("plans: Gamble en_gamble:r9:e5 (row) → roll 4, el 4", P.gamble?.cfg?.roll === 4 && P.gamble?.cfg?.el === 4 && P.gamble?.m === "en_gamble", P.gamble);
  P.gambleCast = await plan({ family: "cc", move: "en_gamble" }, "en_gamble", synAr(b, []));
  ok("plans: Gamble's cast with ar → m none", P.gambleCast?.m === "none", P.gambleCast);
  for (const [r, want_] of [["r1", 0], ["r3", 1], ["r5", 2], ["r8", 3]]) { const p = await plan({ family: "cc", move: "en_gamble" }, `en_gamble:${r}`, null); ok(`plans: Gamble ${r} → roll ${want_}`, p?.cfg?.roll === want_, p); }
  P.dwAlly = await plan({ family: "cc", move: "en_darkweapon" }, "en_darkweapon", synAr(b, [b.allies[0]]));
  P.dwSelf = await plan({ family: "cc", move: "en_darkweapon" }, "en_darkweapon", synAr(b, [b.caster]));
  ok("plans: Dark Weapon on an ally → who 1 atk 0", P.dwAlly?.cfg?.who === 1 && P.dwAlly?.cfg?.atk === 0, P.dwAlly);
  ok("plans: Dark Weapon on herself → m none", P.dwSelf?.m === "none", P.dwSelf);
  P.dwAtk = await plan({ family: "cc", move: "en_darkweapon" }, "en_darkweapon:atk", { weapon: { weaponType: "sword", damageType: "physical" }, damageType: "dark", attacker: synAr(b, []).attacker });
  ok("plans: Dark Weapon free attack (atk) → who 0 atk 1 + wpn", P.dwAtk?.cfg?.who === 0 && P.dwAtk?.cfg?.atk === 1 && !!P.dwAtk?.wpn, P.dwAtk);
  P.ssWpn = await plan({ family: "cc", move: "dk_shadow" }, "dk_shadow", { weapon: { weaponType: "sword", damageType: "physical" }, damageType: "physical", attacker: synAr(b, []).attacker });
  P.ssBow = await plan({ family: "cc", move: "dk_shadow" }, "dk_shadow", { weapon: { weaponType: "bow", damageType: "physical" }, damageType: "physical", attacker: synAr(b, []).attacker });
  ok("plans: Shadow Strike with a weapon → wpn present", !!P.ssWpn?.wpn, P.ssWpn);
  P.sstWpn = await plan({ family: "cc", move: "el_soar" }, "el_soar", { weapon: { weaponType: "spear", damageType: "physical" }, damageType: "physical", attacker: synAr(b, []).attacker });
  ok("plans: Soaring Strike free attack → wpn present", P.sstWpn?.m === "el_soar" && !!P.sstWpn?.wpn, P.sstWpn);
  P.stolen = await plan({ family: "cc", move: "en_stolen" }, "en_stolen:equip", null);
  ok("plans: Stolen Time row equip → cfg.equip 1, others 0", P.stolen?.cfg?.equip === 1 && P.stolen?.cfg?.slow === 0 && P.stolen?.cfg?.next === 0, P.stolen);
  P.ignis3 = await plan({ family: "cc", move: "el_ignis" }, "el_ignis", synAr(b, b.foes));
  ok("plans: a foe spell on 3 foes → L.foes [0,3]", JSON.stringify(P.ignis3?.L) === JSON.stringify({ foes: [0, 3] }), P.ignis3);
  P.aura2 = await plan({ family: "cc", move: "sp_aura" }, "sp_aura", synAr(b, b.allies));
  ok("plans: an ally spell → L.allies", JSON.stringify(P.aura2?.L) === JSON.stringify({ allies: [0, 2] }), P.aura2);
  P.unknown = await CC.soloSpec({ family: "cc", move: "zz_nope" }, null, null, null);
  ok("plans: unknown move → null", P.unknown === null, P.unknown);
  out.plans = P;
  // the attack-takeover dispatch reaches the cc router
  const AT = await import(BD + "attack-takeover.js");
  const lux = game.actors.getName("Hina")?.items.getName("Lux") ?? game.items.getName("Lux");
  const viaAT = await AT.soloSpec(lux, "sp_lux", synAr(b, [b.foes[0]]));
  ok("plans: attack-takeover.soloSpec(Lux) → the cc script", viaAT?.script === A.CC_SCRIPT && JSON.parse(viaAT.variant).m === "sp_lux", viaAT && { variant: viaAT.variant, cc: viaAT.script === A.CC_SCRIPT });
}

// ── 5. play every take ──
if (want("plays")) {
  const b = await setBoard();
  const anim = await import(BD + "director-animation.js");
  const ALLY = new Set(["en_mirror", "sp_aura", "sp_barrier", "sp_reinforce", "sp_awaken", "sp_soulweapon"]);
  const VAR = { en_gamble: "en_gamble:r4", en_stolen: "en_stolen:slow", en_darkweapon: "en_darkweapon" };
  out.plays = {};
  const keys = O.keys ?? A.TAKES;
  ok("plays: build carries 28 takes", A.TAKES.length === 28, A.TAKES);
  let n = 0;
  for (const key of keys) {
    n++;
    const cnt = 1 + (n % 3);
    const tg = ALLY.has(key) ? b.allies.slice(0, Math.min(cnt, 2)) : key === "en_darkweapon" ? [b.allies[0]] : b.foes.slice(0, cnt);
    const noAr = key === "en_gamble" || key === "en_stolen";
    const ar = noAr ? null : synAr(b, tg, key === "dk_shadow" ? { weapon: { weaponType: "sword", damageType: "physical" }, damageType: "physical" } : key === "sp_reinforce" ? { preActivateMenuPicks: { x: ["Weak"] } } : {});
    const spec = await CC.soloSpec({ family: "cc", move: key }, VAR[key] ?? key, ar, null);
    const e0 = cap.errors.length, w0 = cap.warns.length, s0 = seen.length;
    globalThis.__MOVE_RUNS = [];
    const t0 = performance.now();
    let r, err = null;
    try { r = await Promise.race([anim.playScriptNoGate({ script: spec.script, casterTokenUuid: b.caster.uuid, targetTokenUuids: tg.map((t) => t.uuid), variant: spec.variant, animRunId: `cc-${key}-${n}`, stageCapMs: 8000 }), wait(60000).then(() => ({ played: false, reason: "timeout 60s" }))]); }
    catch (e) { err = String(e?.stack ?? e).slice(0, 500); }
    const gateMs = Math.round(performance.now() - t0);
    let rep_ = null; for (let i = 0; i < 160 && !(rep_ = globalThis.__MOVE_RUNS.find((x) => x.wallMs != null)); i++) await wait(250);
    const ms = Math.round(performance.now() - t0);
    await wait(500);
    const R = rep_ ?? globalThis.__MOVE_RUNS[0] ?? null;
    const warns = cap.warns.slice(w0).filter((w) => /move-engine|Move\]|cc_play|threw/i.test(w));
    const res = { targets: tg.length, gateMs, ms, played: r?.played ?? false, reason: r?.reason, err, plan: spec.variant && JSON.parse(spec.variant),
      run: R && { key: R.key, total: R.total, end: R.end, gate: R.gate, dryMs: R.dryMs, wallMs: R.wallMs, result: R.result, engineWarn: (R.warnings ?? []).slice(0, 6) },
      errors: real(cap.errors.slice(e0)), noise: cap.errors.slice(e0).filter((e) => NOISE.test(e)).length, warns: warns.filter((w) => !BACK.test(w)).slice(0, 6), backMissing: warns.filter((w) => BACK.test(w)).map((w) => w.split(": ").pop()),
      payloads: seen.slice(s0).filter((x) => x.cc).length };
    out.plays[key] = res;
    ok(`play ${key}: ran to its end (wall ${R?.wallMs} ms of ${R?.total} ms), no error`, res.played && !err && R?.wallMs != null && R.total > 300 && res.errors.length === 0 && res.warns.length === 0, res);
    await wait(300);
  }
  out.playMs = Object.fromEntries(Object.entries(out.plays).map(([k, v]) => [k, v.run ? `${v.run.wallMs}/${v.run.total} gate ${v.run.gate}` : "no report"]));
  out.backMissing = [...new Set(Object.values(out.plays).flatMap((v) => v.backMissing))];
}

// ── 6. play_animation {var} ──
if (want("var")) {
  const b = await setBoard();
  const SE = await import(BD + "skill-effects.js");
  const hina = [b.caster.actor, game.actors.getName("Entropist")].find((a) => a?.items.getName("Gamble")); const g = hina?.items.getName("Gamble");
  out.varTest = { caster: hina?.name, gamble: !!g };
  if (g) {
    const s0 = seen.length;
    const r = await SE.applyEffectRow({ effect_label: "g_a9", effect_kind: "play_animation", action_ref: "Gamble#en_gamble:r9:e{gelem}", target_ref: "self" },
      { reactorActor: hina, reactorToken: b.caster, skill: g, payload: { _chainVars: { gelem: 5 } }, director: null });
    await wait(500);
    const pl = seen.slice(s0).filter((x) => x.cc);
    const v = pl.map((x) => { try { return JSON.parse(x.variant); } catch { return x.variant; } });
    out.varTest.r = r; out.varTest.variants = v;
    ok("var: g_a9 row's {gelem}=5 reaches the take as cfg.el 4, roll 4", v.some((p) => p?.m === "en_gamble" && p?.cfg?.el === 4 && p?.cfg?.roll === 4), { r, v });
    const s1 = seen.length;
    await SE.applyEffectRow({ effect_label: "t", effect_kind: "play_animation", action_ref: "self#en_gamble:r1", target_ref: "self" },
      { reactorActor: hina, reactorToken: b.caster, skill: g, payload: {}, director: null });
    await wait(500);
    const v2 = seen.slice(s1).filter((x) => x.cc).map((x) => JSON.parse(x.variant));
    ok("var: 'self#…' ref = the chain's own skill", v2.some((p) => p?.m === "en_gamble" && p?.cfg?.roll === 0), v2);
  } else ok("var: caster owns Gamble", false, out.varTest);
}

// ── sims (BD) ──
async function simRun(label, o) {
  const res = { err: null };
  const SM = sim.mode;
  const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM);
  SM.takePickHint = (...z) => { const p = picks.shift(); const d = p ? { label: p } : otake(...z); (res.pickLog ??= []).push(p ?? JSON.stringify(d)?.slice(0, 80) ?? "-"); return d; };
  const L = []; const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (o.rx?.test(t)) L.push((k + ": " + t).slice(0, 260)); return onote(k, t, ...z); };
  const s0 = seen.length, e0 = cap.errors.length;
  let r = null;
  try { r = await sim.run({ enemies: [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: 1 }], party: o.party.map((n) => game.actors.getName(n).uuid), pace: O.pace,
    maxRounds: 1, expectedRounds: 1, guests: false, scripts: o.scripts }); }
  catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  SM.takePickHint = otake; SM.note = onote;
  Object.assign(res, { simOk: !!r, outcome: r?.outcome ?? r?.result ?? null, payloads: seen.slice(s0).map((x) => ({ cc: x.cc, variant: x.variant })), errors: real(cap.errors.slice(e0)).slice(0, 8), noise: cap.errors.slice(e0).filter((e) => NOISE.test(e)).length, log: L.slice(0, 30) });
  out[label] = res; return res;
}
if (want("lux")) {
  const hina = game.actors.getName("Hina");
  await hina.update({ "system.props.current_mp": hina.system.props.max_mp });
  const res = await simRun("lux", { party: ["Hina"], rx: /Lux|anim|ANIMATION|sp_lux/i, scripts: [{ caster: hina.uuid, skill: "Lux", targets: "enemy", once: true }] });
  const p = res.payloads.filter((x) => x.cc).map((x) => JSON.parse(x.variant));
  ok("lux: a BD turn of Lux plays the cc script with m sp_lux in ANIMATION", p.some((x) => x.m === "sp_lux"), res);
  ok("lux: no console error in the turn", res.errors.length === 0, res.errors);
}
if (want("gamble")) {
  // no PC owns Gamble: Hina (real stats) gets the Entropist sheet's migrated copy for the turn
  const ent = game.actors.getName("Entropist"), hina = game.actors.getName("Hina"), src = ent?.items.getName("Gamble");
  if (!src || !hina) { out.gamble = { skipped: "no Entropist Gamble / Hina" }; }
  else {
    const d = src.toObject(); delete d._id; const [gc] = await hina.createEmbeddedDocuments("Item", [d]);
    await hina.update({ "system.props.current_mp": hina.system.props.max_mp });
    const res = await simRun("gamble", { party: ["Hina"], picks: O.gamblePicks ?? [], rx: /Gamble|g_|gamble|play_animation|anim|pick|menu/i, scripts: [{ caster: hina.uuid, skill: "Gamble", targets: O.gambleTargets ?? "enemy", once: true }] });
    res.copyFlag = gc.flags?.[NS]?.animSolo; await hina.deleteEmbeddedDocuments("Item", [gc.id]);
    const p = res.payloads.filter((x) => x.cc).map((x) => { try { return JSON.parse(x.variant); } catch { return x.variant; } });
    res.ccPlans = p;
    ok("gamble: the chain plays en_gamble with a roll", p.some((x) => x?.m === "en_gamble" && Number.isInteger(x?.cfg?.roll)), res);
  }
}

out.allOk = out.asserts.every((a) => a.ok);
out.failed = out.asserts.filter((a) => !a.ok).map((a) => a.name);
out.pass = out.asserts.filter((a) => a.ok).length; out.total = out.asserts.length;
out.errorsTotal = cap.errors.length;
return out;
