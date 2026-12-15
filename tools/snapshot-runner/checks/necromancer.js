// Necromancer (2026-12-15, feat/necromancer): the migration, the static pieces (Pulse lock, Languages, Speak with the Dead,
// Bell Tolls offers) and the main rules through the REAL battle FSM. Runner only.
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile necro --snapshot snap-necro   (from the main Data dir)
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-necro \
//     --port 30371 --code feat/necromancer --fast --eval <this file> --dump out.json
// globalThis.__NEC = { only: ["bell-dmg", …], logAll: true } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast", logN: 400 }, globalThis.__NEC ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, static: {}, scenarios: {}, fails: [] };
const ok = (n, c, d) => { if (!c) out.fails.push({ n, d }); return !!c; };
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
for (let i = 0; i < 160 && !game.items.get("NecroSpeakDead01"); i++) await wait(250);

// ── migration ──
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-necromancer.js");
for (const n of [...Object.keys(M.SPEC), M.SPEAK_NAME]) {
  out.migration[n] = all().filter((i) => i.name === n).map((i) => `${i.parent?.name ?? "world"}: ${live(i.system?.props?.effect_table).length}e/${live(i.system?.props?.reaction_config_table).length}r`
    + ` aes[${i.effects.map((e) => e.name).join(",")}]`);
}
out.migration.bell = all().filter((i) => i.name === "For Whom the Bell Tolls").map((i) => live(i.system.props.reaction_config_table).map((r) => `${r.reaction_effect_ref}|${r.reaction_offer_label ?? ""}`).join(" / "));
out.migration.vigor = all().filter((i) => i.name === "Drain Vigor").map((i) => `${i.parent?.name ?? "world"}: ${i.system.props.post_damage_effect_ref} ${live(i.system.props.effect_table).find((r) => r.effect_label === "drain_recover")?.grant_amount}`);
out.migration.spiritTags = all().filter((i) => i.name === "Drain Spirit").map((i) => i.system.props.skill_tags);
out.migration.botcFolder = all().filter((i) => i.name === "Birth of the Cruel").map((i) => JSON.stringify(live(i.system.props.effect_table).find((r) => r.effect_label === "botc_summon")?.summon_folder));
out.migration.second = await M.migrate(game);
ok("migration idempotent", out.migration.second?.summary === "= already in place", out.migration.second?.summary);

// ── static ──
const F = await import(BD + "skill-formulas.js");
const SE = await import(BD + "skill-effects.js");
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const master = (s) => game.items.find((i) => i.name === s && i.type === "equippableItem" && !/weapon|armor|shield|accessory/i.test(String(i.system?.props?.item_type ?? "")));
const ev = (a, f, p = {}, skill = null) => F.evaluateFormula(f, F.buildSkillResolver({ actor: a, payload: p, skill, round: 0 }), -1);
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.necTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
const TEST_AES = /^(Grave Points|Weak|Shaken|Spoke with the Dead|Grave Toll)$/;
async function strip(a) {
  const old = a.items.filter((i) => i.getFlag(NS, "necTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old);
  const fx = a.effects.filter((e) => TEST_AES.test(e.name)).map((e) => e.id); if (fx.length) await a.deleteEmbeddedDocuments("ActiveEffect", fx);
}
const gpTemplate = () => master("Beyond the Realms of Death")?.effects.find((e) => e.name === "Grave Points");
async function setGp(a, n, max = 5) {
  const have = a.effects.find((e) => e.name === "Grave Points");
  if (have) return have.update({ [`flags.${NS}.charges`]: n, [`flags.${NS}.chargesMax`]: max });
  const d = gpTemplate().toObject(); delete d._id; d.transfer = false;
  foundry.utils.setProperty(d, `flags.${NS}.charges`, n); foundry.utils.setProperty(d, `flags.${NS}.chargesMax`, max);
  return (await a.createEmbeddedDocuments("ActiveEffect", [d]))[0];
}
const gpOf = (a) => Number(a?.effects?.find?.((e) => e.name === "Grave Points")?.flags?.[NS]?.charges ?? -1);
const sid = (id) => CONFIG.statusEffects.find((s) => s.id === id || String(s.name ?? "").toLowerCase() === id || String(s.id).endsWith("-" + id))?.id ?? id;
const addStatus = async (a, name) => {
  const id = sid(name);
  await a.toggleStatusEffect(id, { active: true });
  for (let i = 0; i < 80 && !a.effects.find((x) => x.statuses?.has?.(id)); i++) await wait(50);
  return !!a.effects.find((x) => x.statuses?.has?.(id));
};
const keren = pc("Keren"), foe = game.actors.getName("Test Target Enemy"), zombie = game.actors.getName("Bandit Zombie");

if (want("pulse")) {
  const res = {};
  try {
    await strip(keren);
    await give(keren, master("Pulse of the Maggots"));
    const aff = () => [1, 4, 8, 9].map((n) => `${n}:${keren.system.props[`affinity_${n}`]}`).join(" ");
    res.none = aff();
    await setGp(keren, 0); await wait(200); res.gp0 = aff();
    await setGp(keren, 2); await wait(200); res.gp2 = aff();
    await setGp(keren, 0); await wait(200); res.gpBack0 = aff();
    ok("pulse: locks at 1+ GP", res.gp2 === "1:RS 4:IM 8:VU 9:IM", res);
    ok("pulse: nothing at 0 GP", res.gp0 === res.none && res.gpBack0 === res.none, res);
    await strip(keren);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.static.pulse = res;
}

if (want("lang")) {
  const res = {};
  try {
    const L = FUCompanion.api.languages;
    res.keren = L.languagesOf(keren); res.zombie = L.languagesOf(zombie); res.foe = L.languagesOf(foe); res.known = L.knownLanguages();
    ok("lang: Keren understands Undead (Children of the Grave AE)", L.understands(keren, "Undead"), res);
    ok("lang: Bandit Zombie speaks Undead", L.spokenBy(zombie) === "Undead", res);
    const PM = await import("/modules/fabula-ultima-companion/scripts/party-menu/party-menu-stats.js");
    const html = PM.socTab(keren);
    res.menu = { languages: /Languages/.test(html), button: /data-fu-speak-dead/.test(html) };
    ok("lang: Party Menu block + button", res.menu.languages && res.menu.button, res.menu);
    const LR = await import("/modules/fabula-ultima-companion/scripts/levelup-system/class-registry.js");
    res.companions = LR.companionKeysOf(master("Children of the Grave"));
    ok("lang: Children declares its companion", res.companions.length === 1, res.companions);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.static.lang = res;
}

if (want("speak")) {
  const res = {};
  try {
    const S = FUCompanion.api.speakWithDead;
    await strip(keren);
    res.notUndead = !!(await S.speak(keren, foe, { quiet: true }));
    res.availBefore = ev(keren, "AE_COUNT_SPOKE_WITH_THE_DEAD");
    const m = await S.speak(keren, zombie, { quiet: true });
    res.first = m ? { title: m.flags?.[NS]?.clairvoyance?.title, voice: m.flags?.[NS]?.clairvoyance?.voice, source: m.flags?.[NS]?.clairvoyance?.source } : null;
    res.availAfter = ev(keren, "AE_COUNT_SPOKE_WITH_THE_DEAD");
    res.second = !!(await S.speak(keren, zombie, { quiet: true }));
    const C = await import("/modules/fabula-ultima-companion/scripts/esper/esper-clairvoyance.js");
    const q = await C.ask(m.id, "Who killed you?"); const an = await C.answer(q.id, "The baron.");
    res.answer = { alias: an?.speaker?.alias, content: String(an?.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) };
    ok("speak: not on a non-undead", !res.notUndead, res);
    ok("speak: first ask posts the voiced box", res.first?.voice === true && res.first?.source === "Children of the Grave", res);
    ok("speak: once per scene", res.availBefore === 0 && res.availAfter === 1 && !res.second, res);
    ok("speak: answer in the undead's voice", res.answer.alias === zombie.name, res.answer);
    await strip(keren);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.static.speak = res;
}

if (want("bell-offer")) {
  const res = {};
  try {
    await strip(keren); await setGp(keren, 2);
    const spell = keren.items.getName("Drain Vigor") ?? await give(keren, master("Drain Vigor"));
    const scan = async () => (await SE.findPassiveCandidates({ casterActor: keren, trigger: "creature_will_deal_damage", includeUnavailable: true,
      payload: { trigger: "creature_will_deal_damage", actorUuid: keren.uuid, sourceActorUuid: keren.uuid, subjectActorUuid: foe.uuid, targetActorUuids: [foe.uuid],
        actionKind: "Spell", isSpell: true, skillName: "Drain Vigor", skillUuid: spell.uuid, targetCount: 1 } }) ?? [])
      .filter((c) => /Bell/.test(c.carrierName ?? "") || /fwtbt/.test(c.ref ?? "")).map((c) => `${c.carrierName}:${c.ref}:${c.available}`);
    res.clean = await scan();
    res.weak = await addStatus(foe, "weak");
    res.statusCount = ev(keren, "TARGET_STATUS_COUNT", { subjectActorUuid: foe.uuid, targetActorUuids: [foe.uuid] });
    res.withStatus = await scan();
    res.terms = Object.fromEntries(["ACTION_IS_SPELL", "SINGLE_TARGET_ATTACK", "AE_CHARGES_GRAVE_POINTS", "TARGET_STATUS_COUNT"].map((t) => [t, ev(keren, t, { subjectActorUuid: foe.uuid, targetActorUuids: [foe.uuid], actionKind: "Spell", isSpell: true, targetCount: 1 })]));
    await foe.toggleStatusEffect(sid("weak"), { active: false });
    if (O.bellStaticAsserts) ok("bell: clean target → Shaken prompt", res.clean.some((c) => /Shaken:fwtbt_shaken_opt:true/.test(c)) && !res.clean.some((c) => /fwtbt_dmg_opt:true/.test(c)), res.clean);
    if (O.bellStaticAsserts) ok("bell: status → damage prompt with the number", res.withStatus.some((c) => /\+\d+ damage:fwtbt_dmg_opt:true/.test(c)), res.withStatus);
    await strip(keren);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.static.bellOffer = res;
}

// ── FSM scenarios ──
async function run(label, o) {
  if (!want(label)) return;
  const res = { err: null }; const hidden = [];
  const a = pc(o.who ?? "Keren");
  try {
    for (const n of o.without ?? []) { const it = a.items.getName(n); if (it) { hidden.push(it.toObject()); await a.deleteEmbeddedDocuments("Item", [it.id]); } }
    await strip(a);
    for (const s of o.skills ?? []) if (!a.items.getName(s)) await give(a, master(s));
    if (o.gp != null) await setGp(a, o.gp);
    await a.update({ "system.props.current_mp": a.system.props.max_mp, "system.props.current_hp": o.hp ?? Math.floor(a.system.props.max_hp / 2), ...(o.props ?? {}) });
    const f = game.actors.getName(o.foe ?? "Test Target Enemy");
    const fOld = { hp: f.system.props.current_hp, mp: f.system.props.current_mp };
    if (o.foeHp != null) await f.update({ "system.props.current_hp": o.foeHp });
    for (const s of o.foeStatus ?? []) res[`foe_${s}`] = await addStatus(f, s);
    if (o.before) await o.before(a, res);
    const SM = sim.mode, orig = SM.recordDeclaration.bind(SM);
    SM.recordDeclaration = (k, s) => { SM.armDice(9, 12, 8, 12); return orig(k, s); };
    const L = []; const RX = O.rx ?? /fwtbt|drain|hos_|rondo|botc|cg_|speak|Grave|Toll|Shaken|lock|adjust_damage|summon/i;
    const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (O.logAll || RX.test(t)) L.push((k + ": " + t).slice(0, 260)); return onote(k, t, ...z); };
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if ((O.logAll || RX.test(t)) && !/Suppressed|watcher|Snapshot computed/.test(t)) L.push(t.slice(0, 260)); } return push(...x); };
    const hp = {}, mp = {}, made = [], dmg = [], chat = [];
    const h1 = Hooks.on("updateActor", (act, d) => { const m = foundry.utils.getProperty(d, "system.props.current_mp"), h = foundry.utils.getProperty(d, "system.props.current_hp"), mx = foundry.utils.getProperty(d, "system.props.max_hp");
      const who = String(act?.name ?? "?").replace(/ \[SIM\].*$/, ""); if (m != null) (mp[who] ??= []).push(m); if (h != null) (hp[who] ??= []).push(h); if (mx != null) made.push(`${who}: max_hp ${mx}`); });
    const h2 = Hooks.on("createActiveEffect", (e) => { if (TEST_AES.test(e.name) || /Zombie|Toll/.test(e.name)) made.push(`+${e.parent?.name}: ${e.name}`);
      if (e.name === "Grave Toll") { const p = e.parent; made.push(`toll changes ${JSON.stringify(e.changes.map((c) => c.value))}`); setTimeout(() => made.push(`${p?.name} max_hp ${p?.system?.props?.max_hp} max_mp ${p?.system?.props?.max_mp}`), 400); } });
    const h3 = Hooks.on("updateActiveEffect", (e, d) => { const c = foundry.utils.getProperty(d, `flags.${NS}.charges`); if (c != null) made.push(`~${e.parent?.name}: ${e.name} → ${c}`); });
    const h4 = Hooks.on("fuDamageNumberEmitted", (p) => dmg.push(`${p?.targetName ?? p?.name ?? "?"} ${p?.amount ?? p?.value ?? "?"} ${p?.element ?? p?.damageType ?? ""}`));
    const h5 = Hooks.on("createChatMessage", (m) => { const f = m.flags?.[NS]?.clairvoyance; if (f) chat.push(`${f.kind}:${f.source}:${f.npcName}`); });
    const h6 = Hooks.on("createActor", (act) => made.push(`+actor ${act.name} folder=${act.folder?.name ?? "-"} fx=${act.effects.map((e) => e.name + (e.flags?.[NS]?.charges != null ? "#" + e.flags[NS].charges : "")).join(",")}`));
    let r = null;
    try { r = await Promise.race([sim.run({ enemies: [{ uuid: f.uuid, quantity: o.foes ?? 1 }], party: [a.uuid], pace: O.pace, maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1,
      guests: false, forceReactions: o.force ?? [], scripts: o.scripts }), wait(O.timeout ?? 3000000).then(() => "TIMEOUT")]); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
    SM.recordDeclaration = orig; SM.note = onote; if (lg) lg.push = push;
    for (const [h, n] of [[h1, "updateActor"], [h2, "createActiveEffect"], [h3, "updateActiveEffect"], [h4, "fuDamageNumberEmitted"], [h5, "createChatMessage"], [h6, "createActor"]]) Hooks.off(n, h);
    Object.assign(res, { outcome: r === "TIMEOUT" ? "TIMEOUT" : (r?.outcome ?? null), hp, mp, made: made.slice(0, 40), dmg: dmg.slice(0, 12), chat, log: L.slice(0, O.logN ?? 50) });
    for (const s of o.foeStatus ?? []) await f.toggleStatusEffect(sid(s), { active: false }).catch(() => {});
    await f.update({ "system.props.current_hp": fOld.hp, "system.props.current_mp": fOld.mp });
    if (o.after) await o.after(a, res, r);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { await strip(a); if (hidden.length) await a.createEmbeddedDocuments("Item", hidden, { keepId: true }); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
  return res;
}
const cast = (skill, targets = "enemy") => [{ caster: keren.uuid, skill, targets, once: true }];
const BOTRD = ["Beyond the Realms of Death"];   // its battle-start seed would reset the pre-set Grave Points

// Bell Tolls, target with a status: +SL×2 + statuses, 1 GP spent; Drain Vigor heals half.
await run("bell-dmg", { without: BOTRD, gp: 2, skills: ["Drain Vigor"], foeStatus: ["weak"], force: ["For Whom the Bell Tolls"], scripts: cast("Drain Vigor") });
// Bell Tolls, clean target: Shaken, 1 GP spent.
await run("bell-shaken", { without: BOTRD, gp: 2, skills: ["Drain Vigor"], foe: "Bandit Zombie", force: ["For Whom the Bell Tolls"], scripts: cast("Drain Vigor") });
// Harvester: Drain Spirit at level 50 → +10 MP loss, full recovery.
await run("harvester", { without: BOTRD, gp: 0, skills: ["Drain Spirit", "Harvester of Sorrow"], scripts: cast("Drain Spirit") });
await run("spirit-plain", { without: BOTRD, gp: 0, skills: ["Drain Spirit"], scripts: cast("Drain Spirit") });
// Rondo: a non-dark single-target spell spreads and turns dark.
await run("rondo", { without: BOTRD, gp: 3, foes: 2, skills: [O.rondoSpell ?? "Acid Splash", "Rondo of Nightmare"], force: ["Rondo of Nightmare"], scripts: cast(O.rondoSpell ?? "Acid Splash") });
// Speak with the Dead in battle (free action) vs the Bandit Zombie.
await run("speak-battle", { foe: "Bandit Zombie", scripts: cast(M.SPEAK_NAME) });
// Birth of the Cruel: a 1-HP foe dies → Minion, 2 GP, Grave Toll (max HP − foe level), folder = Keren's.
await run("botc", { without: BOTRD, gp: 3, foe: "Bandit", foes: 2, foeHp: 1, force: ["Birth of the Cruel"], scripts: [{ caster: keren.uuid, skill: "Attack", attack: true, targets: "enemy", once: true }],
  before: async (a, res) => { res.maxBefore = a.system.props.max_hp; res.folder = a.folder?.name ?? null; res.foeLevel = game.actors.getName("Bandit")?.system.props.level;
    res.mpBefore = a.system.props.max_mp;
    // Keren's real Minion would fill the one slot: hide it from the sim's persistent-summon clone
    res.hiddenMinions = [];
    for (const m of game.actors.filter((x) => x.flags?.[NS]?.isPersistentSummon && x.flags?.[NS]?.summonOwnerActorUuid === a.uuid)) { res.hiddenMinions.push(m.name); await m.update({ [`flags.${NS}.isPersistentSummon`]: false }); } },
  after: async (a, res) => { for (const n of res.hiddenMinions ?? []) await game.actors.getName(n)?.update({ [`flags.${NS}.isPersistentSummon`]: true }); } });
const sc = out.scenarios, logHas = (k, re) => (sc[k]?.log ?? []).some((l) => re.test(l));
if (sc["bell-dmg"]) ok("bell-dmg: damage offer applied, 1 GP spent", logHas("bell-dmg", /Spend 1 Grave Point: \+\d+ damage → apply/) && sc["bell-dmg"].made.some((m) => /Grave Points → 1/.test(m)), sc["bell-dmg"].made);
if (sc["bell-shaken"]) ok("bell-shaken: Shaken offer applied", logHas("bell-shaken", /Spend 1 Grave Point: Shaken → apply/), sc["bell-shaken"].made);
const mpHit = (k) => { const l = (sc[k]?.log ?? []).find((x) => /Drain Spirit: applied \d+ MP damage/.test(x)); return l ? Number(/applied (\d+) MP/.exec(l)[1]) : null; };
const mpGot = (k) => { const l = (sc[k]?.log ?? []).find((x) => /row "drain_recover" applied \d+ mp/.test(x)); return l ? Number(/applied (\d+) mp/.exec(l)[1]) : null; };
if (sc.harvester && sc["spirit-plain"]) {
  out.drain = { harvester: [mpHit("harvester"), mpGot("harvester")], plain: [mpHit("spirit-plain"), mpGot("spirit-plain")] };
  ok("harvester: +10 MP lost at level 50, full recovery", out.drain.harvester[0] - out.drain.plain[0] === 10 && out.drain.harvester[1] === out.drain.harvester[0] && out.drain.plain[1] === Math.floor(out.drain.plain[0] / 2), out.drain);
}
if (sc.rondo) ok("rondo: dark spread", sc.rondo.dmg.filter((d) => / dark$/.test(d)).length >= 2, sc.rondo.dmg);
if (sc["speak-battle"]) ok("speak-battle: prompt posted", sc["speak-battle"].chat.some((c) => /^prompt:Children of the Grave:Bandit Zombie/.test(c)), sc["speak-battle"].chat);
if (want("speak-anim")) {
  try { const DA = await import(BD + "director-animation.js"), it = keren.items.getName(M.SPEAK_NAME);
    const spec = await DA.resolveAnimationSpec({ skillUuid: it?.uuid }, { allowDefault: true });
    out.speakAnim = { solo: it?.flags?.[NS]?.animSolo ?? null, hasScript: !!spec?.hasScript, claims: !!spec?.claimsImpact, variant: spec?.variant ?? null };
    ok("speak-anim: Speak with the Dead plays nc_speak as the action's take", spec?.hasScript && JSON.parse(spec.variant || "{}").m === "nc_speak", out.speakAnim);
  } catch (e) { ok("speak-anim: resolve", false, String(e)); }
}
if (sc.botc) ok("botc: Minion raised + Grave Toll", sc.botc.made.some((m) => /Reanimated\)/.test(m) && !/Carlbero/.test(m)) && sc.botc.made.some((m) => /Grave Toll/.test(m)), sc.botc.made);
if (sc.botc) ok("botc: Grave Toll = −foe level to max HP and MP", sc.botc.made.some((m) => m.endsWith(`max_hp ${sc.botc.maxBefore - Number(sc.botc.foeLevel)} max_mp ${sc.botc.mpBefore - Number(sc.botc.foeLevel)}`)), sc.botc.made);
return out;
