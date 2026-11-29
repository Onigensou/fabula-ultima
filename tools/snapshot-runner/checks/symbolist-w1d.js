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


const keren = A("Keren"); let f;
// A. which kinds fire: one fight per forbidden kind, one scripted action each
const KINDS = { 201: "Attack", 202: "Guard", 203: "Objective", 204: "Spell", 205: "Skill" };
const fired = () => f.log.some((l) => /sy_fb_hp/.test(l));
const cases = [["guard", bl, 202, "Guard", true], ["guardNo", bl, 201, "Guard", false], ["spell", bl, 204, "Heal", true], ["spellVsSkill", bl, 205, "Heal", false], ["skill", bl, 205, "Provoke", true], ["skillVsSpell", bl, 204, "Provoke", false], ["inventory", zarg, 205, "Symbolism", false]];
for (const [n, who, code, skill, want] of cases) { const off = await put(who, code);
  f = await fight("kind_" + n, { enemies: HH(), party: [who.uuid, keren.uuid], scripts: [script(who, skill, skill === "Provoke" ? "enemy" : "self")] }); await off();
  const acted = f.ev.filter((e) => e.startsWith("act " + who.name));
  ok("Forbiddance (" + KINDS[code] + ") vs " + skill + " = " + want, acted.some((e) => e.includes(skill)) && (want ? fired() : n === "inventory" ? !f.log.some((l) => /sy_fb_hp/.test(l)) || acted.length > 1 : !f.log.slice(0, f.log.findIndex((l) => /scripted: .*→/.test(l)) + 60).some((l) => /sy_fb_hp/.test(l)) || acted.length > 1), { acted, fired: fired(), log: f.log.filter((l) => /Forbidd|sy_|scripted/.test(l)).slice(0, 12) }); }
// B. Truth against an offensive spell
const off7 = await put(hound, 100);
f = await fight("truthSpell", { enemies: HH(2), party: [keren.uuid, bl.uuid], scripts: [script(keren, "Multi Shatter", "enemies")] });
await off7(); { const i = f.ev.findIndex((e) => /act Keren: Multi Shatter/.test(e)); ok("Truth: +2 per bearer on an offensive spell", f.log.filter((l) => /adjust_accuracy: add 2/.test(l)).length >= 2, { ev: f.ev.slice(0, i + 3), l: f.log.filter((l) => /adjust_accuracy|Symbol of Truth/.test(l)).slice(0, 20) }); }
// C. the limit: Zarg already has three symbols; a fourth destroys one first. His clone owns the ones it finds through directorAppliedBy = the clone.
await setRefs("sy_how", "sy_how_self, sy_how_ally, sy_how_atk", "Yourself|An ally|Free attack");
{ const iv = setInterval(async () => { const cl = game.actors.find((x) => x.name === "Zarg [SIM]"); if (!cl || cl.__sy) return; cl.__sy = 1; const hs = canvas.scene.tokens.filter((t) => !t.actorLink && t.actor?.name === "Hellhound").slice(0, 3); if (hs.length < 3) { cl.__sy = 0; return; }
    for (const t of hs) { const d = S.symbolTemplate(100).toObject(); delete d._id; d.flags[NS].directorAppliedBy = { reactorActorUuid: cl.uuid }; await t.actor.createEmbeddedDocuments("ActiveEffect", [d]); } }, 200);
  f = await fight("limit", { enemies: HH(4), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self")] }); clearInterval(iv);
  ok("limit 3: the fourth asks which one to destroy", f.ev.filter((e) => /^\+ Hellhound/.test(e)).length === 3 && f.log.some((l) => /symbols: destroyed 1 symbol\(s\) \(over/i.test(l)) && f.ev.includes("+ Zarg: Symbol of Truth"), { ev: f.ev, log: f.log.filter((l) => /symbol|picker/i.test(l)).slice(0, 25) }); }
// D. free attack that misses
await setRefs("sy_how", "sy_how_atk, sy_how_self, sy_how_ally", "Free attack|Yourself|An ally");
f = await fight("freeMiss", { enemies: HH(), party: [zarg.uuid, bl.uuid], scripts: [script(zarg, "Symbolism", "self"), { ...script(zarg, "Attack", "enemy", { force: { miss: true } }) }] });
out.missNote = f.ev;
// E. no IP
const ip = zarg.system.props.current_ip; await zarg.update({ "system.props.current_ip": 0 });
const SF = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
ok("0 IP: Symbolism is unavailable", !SF.evaluateFormula(sy.system.props.availability_formula, SF.buildSkillResolver({ actor: zarg, skill: sy, payload: {} }), 0));
await zarg.update({ "system.props.current_ip": 1 });
ok("1 IP with Deep Pockets: available", !!SF.evaluateFormula(sy.system.props.availability_formula, SF.buildSkillResolver({ actor: zarg, skill: sy, payload: {} }), 0));
await zarg.update({ "system.props.current_ip": ip });
// F. metamorphosis is dimmed for yourself / ally
const { symbolismRows } = await import(`/modules/${NS}/data-migrations/_symbolist-data.js`);
const res = (sy_) => SF.buildSkillResolver({ actor: zarg, skill: sy, payload: {}, chainVars: { sy: sy_ }, vars: { sy: sy_ } });
out.npcRow = symbolismRows().find((r) => r.effect_label === "sy_how_self").condition_formula;
console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 20);
return out;
