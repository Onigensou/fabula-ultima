// Symbolist the last open items (feat/symbolist): real sim battles, . Runner only. Same command line as symbolist-w1.js.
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
await step("growth", async () => {
  const TS = await import(B + "target-survey.js"), spell = game.items.getName("Multi Shatter") ?? keren.items.find((i) => /spell/i.test(i.system.props.skill_type ?? "")), active = keren.items.find((i) => i.system.props.skill_type === "Active");
  const plan = (text, skill = spell) => { const p = TS.resolveTargetPlan({ actor: keren, skill, skillTargetText: text, eligibleCount: 6, freeOfCost: true }); return p.mode + p.count; };
  const before = [plan("Up to three creatures"), plan("Up to two creatures"), plan("Up to three creatures", active), plan("Three creatures")];
  off = await put(keren, 1200); const after = [plan("Up to three creatures"), plan("Up to two creatures"), plan("Up to three creatures", active), plan("Three creatures")]; await off();
  ok("Growth: a spell's up to three is up to four, nothing else changes", Number(after[0].slice(5)) === Number(before[0].slice(5)) + 1 && after[1] === before[1] && after[2] === before[2] && after[3] === before[3], { before, after, type: spell?.system.props.skill_type, active: active?.name });
});
await step("contest", async () => {
  const L = ONI.ContestLogic, s = (a, b, any) => ({ a, b, mods: [], anyDoubles: any });
  ok("Rebellion: low doubles crit, 1-1 is still a fumble, other dice do not", L.isCrit(s(3, 3, true)) && !L.isCrit(s(3, 3, false)) && L.isFumble(s(1, 1, true)) && !L.isCrit(s(1, 1, true)) && !L.isCrit(s(3, 4, true)) && L.leaderIndex([s(3, 3, true), s(8, 7, false)]) === 0);
});
// the free attack: both hounds hit = two copies; none hit = none
await setRefs("sy_how", "sy_how_atk, sy_how_self, sy_how_ally", "Free attack|Yourself|An ally");
f = await solo("barrage", { enemies: HH(2), party: [zarg.uuid], scripts: [script(zarg, "Symbolism", "self")] }, { Hellhound: hp(900) });
ok("Barrage: a copy on each enemy hit, no damage", f.ev.filter((e) => e === "+ Hellhound: Symbol of Truth").length === 2, f);
const [wall] = await hound.createEmbeddedDocuments("ActiveEffect", [{ name: "T wall", changes: [{ key: "defense", mode: 5, priority: 90, value: "60" }, { key: "magic_defense", mode: 5, priority: 90, value: "60" }] }]);
f = await solo("miss", { enemies: HH(1), party: [zarg.uuid], scripts: [script(zarg, "Symbolism", "self")] }, { Hellhound: hp(900) }); await wall.delete();
out.missAct = f.ev.slice(0, 14);
ok("a missed free attack leaves no symbol and still costs the IP", !f.ev.some((e) => e.startsWith("+ Hellhound")) && f.ev.some((e) => /^Zarg ip=/.test(e)) && f.ev.some((e) => e.startsWith("act Zarg: Symbolism")), f);
await setRefs("sy_how", "sy_how_self, sy_how_ally, sy_how_atk", "Yourself|An ally|Free attack");
console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].filter((e) => !/ActionReader|Forge|file upload|Invalid Asset/.test(e)).slice(0, 20);
return out;
