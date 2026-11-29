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
for (const [n, code, want] of [['guard', 202, true], ['guardNo', 204, false]]) { const off = await put(bl, code);
  f = await fight(n, { enemies: HH(), party: [bl.uuid], scripts: [{ caster: bl.uuid, skill: 'Guard', targets: 'self', guard: true, once: true }] }); await off();
  ok('Guard vs code ' + code + ' = ' + want, f.ev.some((e) => /act Blanche: Guard/.test(e)) && f.log.some((l) => /sy_fb_hp/.test(l)) === want, f); }



console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 20);
return out;
