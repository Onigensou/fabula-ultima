// Symbolist wave 3 (feat/symbolist): real sim battles, . Runner only. Same command line as symbolist-w1.js.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], fights: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let log = [];
const oL = console.log, oW = console.warn, oE = console.error;
const KEYS = /Personal Touch|Arcane|Magic Symbols|scene_spells|remove_ae|applyDamage|applied .* dmg|check_reroll|change_damage|reaction:|symbol|sy_|Forbiddance|Rebirth|adjust_accuracy|free_action|FREE_ACTION|Symbolism|place_symbol|NEGATED|limit|threw|aborted|consume_resource|DECLARE/i;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.stack ?? x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && !/Invalid Asset|texture/i.test(s) && log.length < 900) log.push(l + " " + s.slice(0, 300)); if (l === "E" && !/Invalid Asset/.test(s)) out.errors.push(s.slice(0, 400)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const sim = FUCompanion.api.experimental.sim, A = (n) => game.actors.getName(n);
const S = await import(`/modules/${NS}/scripts/battle-director/symbols.js`);
const zarg = A("Zarg"), bl = A("Blanche"), hound = A("Hellhound"), sy = zarg.items.getName("Symbolism");
const rowOf = (label) => Object.entries(sy.system.props.effect_table).find(([, r]) => r.effect_label === label);
const setRefs = async (label, refs, labels) => { const [k] = rowOf(label); await sy.update({ [`system.props.effect_table.${k}.menu_option_refs`]: refs, [`system.props.effect_table.${k}.menu_option_labels`]: labels }); };
const put = async (actor, code) => { const t = S.symbolTemplate(code).toObject(); delete t._id; t.flags[NS].directorAppliedBy = { reactorActorUuid: zarg.uuid };
  for (const e of Object.values(t.flags[NS].reactionConfig?.effect_table ?? {})) if (/CHAR_LEVEL/.test(e.consume_amount ?? "")) e.consume_amount = "20";
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [t]); return () => actor.effects.get(ae.id)?.delete(); };
let ev = [];
const bare = (n) => String(n ?? "?").replace(/ \[SIM\]$/, "");
Hooks.on("createActiveEffect", (e) => { if (S.symbolData(e)) ev.push("+ " + bare(e.parent.name) + ": " + e.name); });
Hooks.on("deleteActiveEffect", (e) => { if (S.symbolData(e)) ev.push("- " + bare(e.parent.name) + ": " + e.name); });
Hooks.on("updateActor", (a, c) => { const p = c.system?.props ?? {}; for (const k of ["current_hp", "current_mp", "current_ip"]) if (k in p) ev.push(`${bare(a.name)} ${k.slice(8)}=${p[k]}`); });
Hooks.on("fu-director-action", (p) => ev.push(`act ${bare(p.actorName)}: ${p.actionName ?? p.actionKind} -> ${(p.targetNames ?? []).map(bare).join("/")}`));
const fight = async (label, opt) => { log = []; ev = []; let r = null;
  try { r = await Promise.race([sim.run({ reactions: "apply", guests: false, startingZp: 0, pace: "fast", maxRounds: 1, expectedRounds: 1, ...opt }), wait(150000).then(() => "TIMEOUT")]); } catch (e) { log.push("THROW " + String(e?.stack ?? e).slice(0, 600)); }
  out.fights[label] = { ev: [...ev], log: [...log], res: typeof r === "string" ? r : r?.outcome ?? null }; return out.fights[label]; };
const HH = (q = 1) => [{ uuid: hound.uuid, quantity: q }];
const script = (caster, skill, targets, extra = {}) => ({ caster: caster.uuid, skill, targets, once: true, ...extra });
out.syBefore = zarg.system.props.current_ip;


await (await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave3.js`)).migrate(game, () => {});
// in a sim the party are clones: the symbol's owner stamp and the HP wanted are put on the clones once they exist
const solo = async (label, opt, want = {}) => { const done = new Set(); const id = setInterval(async () => {
  const toks = canvas.scene.tokens.filter((t) => t.actor), zs = toks.find((t) => /^Zarg/.test(t.actor.name) && (/SIM/.test(t.actor.name) || done.has("live")))?.actor ?? toks.find((t) => /^Zarg/.test(t.actor.name))?.actor;
  for (const t of toks) for (const [k, v] of Object.entries(want)) if (t.actor.name.startsWith(k) && (v.__hold || !done.has(t.uuid + k)) && (/SIM/.test(t.actor.name) || !t.actorLink)) { done.add(t.uuid + k); const { __hold, ...u } = v; if (Object.entries(u).some(([p, x]) => foundry.utils.getProperty(t.actor, p) !== x)) await t.actor.update(u); }
  if (zs && /SIM/.test(zs.name)) for (const t of toks) for (const e of t.actor.effects) if (S.symbolData(e) && S.symbolOwnerUuid(e) !== zs.uuid && !done.has(e.uuid)) { done.add(e.uuid); await e.update({ [`flags.${NS}.directorAppliedBy`]: { reactorActorUuid: zs.uuid } }); }
}, 150); try { return await fight(label, opt); } finally { clearInterval(id); } };
const hp = (n) => ({ "system.props.current_hp": n }), hold = (n) => ({ ...hp(n), __hold: true }), keren = A("Keren"), hina = A("Hina"), two = { maxRounds: 2, expectedRounds: 2 };


let off, f;
const step = async (n, fn) => { try { await fn(); } catch (e) { ok(n, false, String(e?.stack ?? e).slice(0, 500)); } };
const B = `/modules/${NS}/scripts/battle-director/`;
const SF = await import(B + "skill-formulas.js"), CK = await import(B + "check.js"), SP = await import(B + "skill-picker.js");
const M3 = await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave3.js`); const m2 = await M3.migrate(game, () => {});
ok("migration idempotent", m2.summary.includes("already in place"), m2.summary.slice(0, 300));
const give = async (actor, id, extra = {}) => { const d = game.items.get(id).toObject(); delete d._id; foundry.utils.mergeObject(d, extra); const [it] = await actor.createEmbeddedDocuments("Item", [d]); return it; };
// Personal Touch
await step("touch", async () => {
  const pt = await give(zarg, "MwIErp4wGIbbstsB", { "system.props.level": 3 });
  const o1 = await put(hound, 100), o2 = await put(hina, 100); await wait(200);
  const r = SF.resolveIncomingReduction({ actor: hound, elementType: "physical", raw: 20 }).value, h0 = SF.applyHealReceiving(hina, 20), foe = SF.applyHealReceiving(hound, 20), hurt = SF.resolveIncomingReduction({ actor: hina, elementType: "physical", raw: 20 }).value, mp = SF.applyMpReceiving(hina, 10);
  await o1(); await o2(); const r0 = SF.resolveIncomingReduction({ actor: hound, elementType: "physical", raw: 20 }).value, hb = SF.applyHealReceiving(hina, 20), hurt0 = SF.resolveIncomingReduction({ actor: hina, elementType: "physical", raw: 20 }).value, fb = SF.applyHealReceiving(hound, 20), mp0 = SF.applyMpReceiving(hina, 10); await pt.delete();
  ok("Personal Touch: +SL on a foe's damage and an ally's recovery only", r === r0 + 3 && h0 === hb + 3 && mp === mp0 + 3 && foe === fb && hurt === hurt0, { r, r0, h0, hb, foe, fb, hurt, hurt0, mp, mp0 });
});
// Mirage
await step("mirage", async () => {
  const R = await import(`/modules/${NS}/scripts/ritual-system/ritual-actor.js`);
  const no = R.disciplinesForActorLike({ items: [], classes: ["Symbolist"] }).map((d) => d.id), yes = R.disciplinesForActorLike({ items: [{ name: "Mirage" }], classes: ["Symbolist"] }).map((d) => d.id), cls = R.disciplinesForActorLike({ items: [], classes: ["Chimerist"] }).map((d) => d.id);
  ok("Mirage: Ritualism", !no.includes("ritualism") && yes.includes("ritualism") && cls.includes("ritualism"), { no, yes, cls });
});
// Arcane Mark: crit on doubles
await step("crit", async () => {
  ok("Arcane Mark: doubles crit, fumble does not", CK.deriveCheck({ rA: 3, rB: 3, anyDoubles: true }).isCrit && !CK.deriveCheck({ rA: 3, rB: 3 }).isCrit && !CK.deriveCheck({ rA: 1, rB: 1, anyDoubles: true }).isCrit && !CK.deriveCheck({ rA: 3, rB: 4, anyDoubles: true }).isCrit);
});
// Rune Bearer
await step("rune", async () => {
  const rb = await give(hina, "VfrNGC2AkQOY4zKf", { "system.props.isEquipped": true }); await wait(200);
  ok("Rune Bearer: found when worn", S.runeBearerOf(hina)?.id === rb.id);
  const own = await put(hina, 1403); const arm = await put(hina, 1406); await S.moveToArmor(hina, zarg.uuid, 1406); await wait(300);
  const st = () => ({ n: S.symbolsBorne(hina).map((e) => e.name), ice: hina.system.props.affinity_7, ids: S.symbolsOf(zarg.uuid).map((s) => s.bearerId.split(".").pop()) });
  const worn = st(); await rb.update({ "system.props.isEquipped": false }); await wait(400); const offd = st(); await rb.update({ "system.props.isEquipped": true }); await wait(400); const on = st();
  ok("Rune Bearer: two symbols, sleeps when taken off", worn.n.length === 2 && offd.n.length === 1 && on.n.length === 2 && offd.ids.length === 2, { worn, offd, on });
  await rb.delete(); await wait(400); ok("Rune Bearer: gone with the armor", st().n.length === 1, st()); await own();
});
// Magic Symbols: the picker
await step("magic", async () => {
  const ms = await give(zarg, "QRYj4e1hJHswRI64", { "system.props.level": 1 });
  const lux = hina.items.getName("Lux"), ld = lux.toObject(); delete ld._id; const [zl] = await zarg.createEmbeddedDocuments("Item", [ld]);
  const o = await put(keren, 100); await wait(200);
  const d = document.createElement("div"); d.className = "gmd-root"; d.style.display = "none"; document.body.appendChild(d);
  const list = S.borrowedSpells(keren).map((x) => x.spell.name), cands = (await SP.gatherSkillsForActor(keren)).filter((c) => c.borrowedFrom).map((c) => c.name);
  ok("Magic Symbols: the ally is offered the spell", list.includes("Lux") && cands.includes("Lux"), { list, cands, cost: lux.system.props.cost });
  ok("Magic Symbols: the cap", S.borrowedSpellCap(keren, zl) === 10 && S.borrowedSpellCap(keren, lux) === null, [S.borrowedSpellCap(keren, zl), S.borrowedSpellCap(keren, lux)]);
  const kt = canvas.scene.tokens.find((x) => x.name === "Keren"), et = canvas.scene.tokens.find((x) => x.name === "Test Target Enemy"); const r = await FUCompanion.api.test.runDirectorSkillSimulate({ skillUuid: zl.uuid, casterTokenUuid: kt.uuid, targetTokenUuids: [et.uuid] }).catch((e) => ({ err: String(e?.stack ?? e) })); out.cast = JSON.stringify(r?.captures?.perActorWrites ?? r).slice(0, 1500);
  const z0 = { skillUuid: zl.uuid, skillName: "Lux", attackerActorRef: keren.uuid, attacker: { actorUuid: keren.uuid, tokenUuid: kt.uuid }, targets: [{ tokenUuid: et.uuid }], skillType: "spell", kind: "Skill" }; const B2 = await import(B + "symbols.js"); await B2.beforeAction(z0); await wait(300); ok("Magic Symbols: the symbol is spent", !S.symbolBorneBy(keren), S.symbolBorneBy(keren)?.name);
  d.remove(); await o()?.catch?.(() => {}); await ms.delete(); await zl.delete();
});
// fights
const am = await give(zarg, "IhVYx6OZYAUtd9s7"), bow = zarg.items.find((i) => i.system.props.isEquipped && i.system.props.item_type === "weapon"); out.bow = [bow?.name, bow?.system.props.weapon_type ?? bow?.system.props.category];
const cat = Object.keys(bow.system.props).filter((k) => /categ|weapon_type|weaponType/i.test(k)).map((k) => [k, bow.system.props[k]]); out.cat = cat; const old = {}; for (const [k, v] of cat) if (typeof v === "string" && v.toLowerCase() === "bow") { old[k] = v; await bow.update({ [`system.props.${k}`]: "arcane" }); }
f = await solo("arcane", { enemies: HH(2), party: [zarg.uuid] }, { Hellhound: hp(900) });
ok("Arcane Mark: an arcane attack marks one creature", f.log.some((l) => l.includes('applied "Arcane Mark" to 1 actor')), f);
for (const [k, v] of Object.entries(old)) await bow.update({ [`system.props.${k}`]: v }); await am.delete();
const cs = await give(zarg, "zNDftXNAZ5IkXC4g");
const sl0 = [...game.items].flatMap((i) => [...i.effects]).find((e) => e.name === "Slow" && [...(e.system?.tags ?? [])].includes("debuff")), slow = sl0 ? (({ _id, ...x }) => ({ ...x, transfer: false, disabled: false }))(sl0.toObject()) : { name: "Slow", system: { tags: ["debuff"] } }, scene = hina.items.find((i) => i.system.props.skill_type === "Spell" && /scene/i.test(i.system.props.duration ?? "")); out.scene = scene?.name ?? null;
out.slow = sl0?.system?.tags; await hina.createEmbeddedDocuments("ActiveEffect", [slow]); await zarg.createEmbeddedDocuments("ActiveEffect", [{ name: "T scene", flags: { [NS]: { directorAppliedBy: { skillUuid: scene?.uuid } } } }]);
const gone = []; Hooks.on("deleteActiveEffect", (e) => { if (["Slow", "T scene"].includes(e.name)) gone.push(e.name + " / " + bare(e.parent?.name)); });
f = await solo("clean", { enemies: HH(1), party: [zarg.uuid, hina.uuid], scripts: [script(zarg, "Clean Slate", "allies")] }, { Hellhound: hp(900) });
ok("Clean Slate: statuses and scene spells go, 5 MP each", gone.some((g) => g.startsWith("Slow / Hina")) && gone.some((g) => g.startsWith("T scene / Zarg")) && f.ev.includes("Zarg mp=93"), { gone, ev: f.ev });
for (const e of [...zarg.effects, ...hina.effects]) if (["Slow", "T scene"].includes(e.name)) await e.delete(); await cs.delete();
console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].filter((e) => !/ActionReader|Forge|file upload/.test(e)).slice(0, 20);
return out;
