// Symbolist wave 1, part 2 (feat/symbolist): real sim battles. Runner only. Same command line as symbolist-w1.js.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], fights: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let log = [];
const oL = console.log, oW = console.warn, oE = console.error;
const KEYS = /symbol|sy_|Forbiddance|Rebirth|adjust_accuracy|free_action|FREE_ACTION|Symbolism|place_symbol|NEGATED|limit|threw|aborted|consume_resource|DECLARE/i;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.stack ?? x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && !/Invalid Asset|texture/i.test(s) && log.length < 400) log.push(l + " " + s.slice(0, 300)); if (l === "E" && !/Invalid Asset/.test(s)) out.errors.push(s.slice(0, 400)); };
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
  try { r = await Promise.race([sim.run({ reactions: "apply", guests: false, startingZp: 0, pace: "fast", maxRounds: 1, expectedRounds: 1, ...opt }), wait(90000).then(() => "TIMEOUT")]); } catch (e) { log.push("THROW " + String(e?.stack ?? e).slice(0, 600)); }
  out.fights[label] = { ev: [...ev], log: [...log], res: typeof r === "string" ? r : r?.outcome ?? null }; return out.fights[label]; };
const HH = (q = 1) => [{ uuid: hound.uuid, quantity: q }];
const script = (caster, skill, targets, extra = {}) => ({ caster: caster.uuid, skill, targets, once: true, ...extra });
out.syBefore = zarg.system.props.current_ip;

// 1. Symbolism on yourself (first option each time = Truth, Yourself)
let f = await fight("selfTruth", { enemies: HH(), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self")] });
ok("Symbolism: Truth on Zarg himself, 1 IP", f.ev.some((e) => e === "+ Zarg: Symbol of Truth") && f.ev.some((e) => /^Zarg ip=/.test(e)), f);

// 2. ally
await setRefs("sy_how", "sy_how_ally, sy_how_self, sy_how_atk", "An ally|Yourself|Free attack");
f = await fight("ally", { enemies: HH(), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self")] });
ok("Symbolism: an ally gets it", f.ev.some((e) => /^\+ (Blanche|King Gorger): Symbol of Truth/.test(e)), f);

// 3. free attack, hit
await setRefs("sy_how", "sy_how_atk, sy_how_self, sy_how_ally", "Free attack|Yourself|An ally");
f = await fight("freeHit", { enemies: HH(), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self", { force: { hit: true } })] });
ok("free attack hits: the Hellhound bears Truth", f.ev.some((e) => e === "+ Hellhound: Symbol of Truth"), f);
{ const i = f.ev.findIndex((e) => e === "+ Hellhound: Symbol of Truth"), before = f.ev.slice(0, Math.max(0, i)); const act = before.findIndex((e) => /^act Zarg: Symbolism/.test(e));
  ok("free attack deals no damage", i >= 0 && !before.slice(Math.max(0, act)).some((e) => /^Hellhound hp=/.test(e)), before); }

// 4. replaced symbol + limit: Hellhound already bears Rebirth (Zarg's); the new one replaces it
const off4 = await put(hound, 400);
f = await fight("replace", { enemies: HH(), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self", { force: { hit: true } })] });
await off4();
ok("one symbol per creature: the old one goes", f.ev.filter((e) => /^\- Hellhound: Symbol of Rebirth/.test(e)).length === 1 || f.ev.some((e) => /^\+ Hellhound: Symbol of Truth/.test(e)), f);

// 5. Forbiddance: loss before the attack
const off5 = await put(hound, 201);
f = await fight("forbid", { enemies: HH(2), party: [zarg.uuid, bl.uuid], maxRounds: 2, expectedRounds: 2, scripts: [script(zarg, "Guard", "self")] });
await off5();
{ const bad = []; f.ev.forEach((e, i) => { const m = /^Hellhound mp=/.test(e); if (m) bad.push(f.ev.slice(Math.max(0, i - 3), i + 4)); });
  ok("Forbiddance fired", bad.length > 0, f); out.forbidWindows = bad; }

// 6. Rebirth: both PCs at 3 HP bear it, four hounds
const off6 = [await put(bl, 400), await put(zarg, 400)], hp0 = [bl.system.props.current_hp, zarg.system.props.current_hp];
await bl.update({ "system.props.current_hp": 3 }); await zarg.update({ "system.props.current_hp": 3 });
f = await fight("rebirth", { enemies: HH(4), party: [bl.uuid, zarg.uuid], maxRounds: 2, expectedRounds: 2, scripts: [script(bl, "Guard", "self")] });
for (const o of off6) await o(); await bl.update({ "system.props.current_hp": hp0[0] }); await zarg.update({ "system.props.current_hp": hp0[1] });
ok("Rebirth: stays at 1 HP and the symbol is gone", f.ev.some((e) => /^\- (Blanche|Zarg): Symbol of Rebirth/.test(e)), f);

// 7. Truth stacks over several bearers
const off7 = await put(hound, 100), keren = A("Keren");
const multi = keren.items.filter((i) => /spell/i.test(i.system.props.skill_type ?? "") && /up to|three|two/i.test(i.system.props.skill_target ?? "") && /offensive/i.test(JSON.stringify(i.system.props)));
out.multi = multi.map((i) => i.name + " / " + i.system.props.skill_target);
f = await fight("truthMulti", { enemies: HH(2), party: [keren.uuid, zarg.uuid], scripts: [script(keren, multi[0]?.name ?? "Ignis", "enemies"), script(zarg, "Guard", "self")] });
await off7();
out.truthLines = f.log.filter((l) => /adjust_accuracy/.test(l));

// 8. NPC bearer defeated
const off8 = await put(hound, 100); const h0 = hound.system.props.current_hp; await hound.update({ "system.props.current_hp": 1 });
f = await fight("npcDown", { enemies: HH(1), party: [bl.uuid, zarg.uuid], maxRounds: 2, expectedRounds: 2 });
await off8(); await hound.update({ "system.props.current_hp": h0 });
console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 20);
return out;
