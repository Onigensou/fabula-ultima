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

const solo = async (label, opt, hpOf) => { let done = false; const h = Hooks.on('updateActor', async () => {}); const id = setInterval(() => { for (const t of canvas.scene.tokens) { const n = t.actor?.name ?? ''; for (const [k, v] of Object.entries(hpOf)) if ((n.startsWith(k)) && (/SIM/.test(n) || !t.actorLink) && t.actor && !t.actor.__sy && /SIM|Hellhound/.test(n) && n !== 'x') { t.actor.__sy = 1; t.actor.update({ 'system.props.current_hp': v }); } } }, 300); try { return await fight(label, opt); } finally { clearInterval(id); Hooks.off('updateActor', h); } };
const off5 = await put(hound, 201);
let f = await solo('forbid', { enemies: HH(3), party: [bl.uuid], maxRounds: 2, expectedRounds: 2, scripts: [{ caster: bl.uuid, skill: 'Guard', targets: 'self' }, ] }, { Hellhound: 60 });
await off5(); ok('Forbiddance fired', f.ev.some((e) => /^Hellhound mp=/.test(e)), f);
const off5b = await put(hound, 201);
f = await solo('forbidKO', { enemies: HH(3), party: [bl.uuid], maxRounds: 2, expectedRounds: 2 }, { Hellhound: 15 });
await off5b(); ok('Forbiddance KO: defeated before acting', f.log.some((l) => /was defeated before acting/.test(l)), f);
const off6 = await put(bl, 400);
f = await solo('rebirth', { enemies: HH(4), party: [bl.uuid], maxRounds: 2, expectedRounds: 2 }, { Blanche: 3 });
await off6(); ok('Rebirth: 1 HP and the symbol is gone', f.ev.some((e) => /^- Blanche: Symbol of Rebirth/.test(e)) && f.ev.includes('Blanche hp=1'), f);
const off9 = await put(bl, 201);
f = await solo('pcForbid', { enemies: HH(1), party: [bl.uuid], maxRounds: 1, expectedRounds: 1 }, {});
await off9(); ok('Forbiddance on a PC attack', f.log.some((l) => /sy_fb_hp/.test(l)), f);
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
