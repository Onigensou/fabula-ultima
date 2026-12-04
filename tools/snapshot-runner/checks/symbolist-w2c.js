// Symbolist wave 2 (feat/symbolist): real sim battles, . Runner only. Same command line as symbolist-w1.js.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], fights: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let log = [];
const oL = console.log, oW = console.warn, oE = console.error;
const KEYS = /applyDamage|applied .* dmg|check_reroll|change_damage|reaction:|symbol|sy_|Forbiddance|Rebirth|adjust_accuracy|free_action|FREE_ACTION|Symbolism|place_symbol|NEGATED|limit|threw|aborted|consume_resource|DECLARE/i;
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


await (await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave2.js`)).migrate(game, () => {});
// in a sim the party are clones: the symbol's owner stamp and the HP wanted are put on the clones once they exist
const solo = async (label, opt, want = {}) => { const done = new Set(); const id = setInterval(async () => {
  const toks = canvas.scene.tokens.filter((t) => t.actor), zs = toks.find((t) => /^Zarg/.test(t.actor.name) && (/SIM/.test(t.actor.name) || done.has("live")))?.actor ?? toks.find((t) => /^Zarg/.test(t.actor.name))?.actor;
  for (const t of toks) for (const [k, v] of Object.entries(want)) if (t.actor.name.startsWith(k) && (v.__hold || !done.has(t.uuid + k)) && (/SIM/.test(t.actor.name) || !t.actorLink)) { done.add(t.uuid + k); const { __hold, ...u } = v; if (Object.entries(u).some(([p, x]) => foundry.utils.getProperty(t.actor, p) !== x)) await t.actor.update(u); }
  if (zs && /SIM/.test(zs.name)) for (const t of toks) for (const e of t.actor.effects) if (S.symbolData(e) && S.symbolOwnerUuid(e) !== zs.uuid && !done.has(e.uuid)) { done.add(e.uuid); await e.update({ [`flags.${NS}.directorAppliedBy`]: { reactorActorUuid: zs.uuid } }); }
}, 150); try { return await fight(label, opt); } finally { clearInterval(id); } };
const hp = (n) => ({ "system.props.current_hp": n }), hold = (n) => ({ ...hp(n), __hold: true }), keren = A("Keren"), hina = A("Hina"), two = { maxRounds: 2, expectedRounds: 2 };

let off, f;
off = await put(zarg, 600);
f = await solo("creation", { enemies: HH(1), party: [zarg.uuid, hina.uuid], scripts: [script(zarg, "Symbolism", "self")] }, { Zarg: { "system.props.current_ip": 0 }, Hellhound: hp(900) }); await off();
ok("Creation: Symbolism at 0 IP is paid by the symbol", f.log.some((l) => l.includes("paid for IP")) && f.ev.some((e) => e.startsWith("+ ")), f);
off = await put(zarg, 905);
f = await solo("elementsSelf", { enemies: HH(2), party: [zarg.uuid] }, { Hellhound: hp(900) }); await off();
ok("Elements: the bearer who is the Symbolist", f.log.some((l) => /"sy_el_mp" debited/.test(l)), f);
off = await put(hina, 905);
f = await solo("elements", { enemies: HH(2), party: [hina.uuid, zarg.uuid], scripts: [script(hina, "Glacies", "enemies", { force: { hit: true } })] }, { Hellhound: hp(900) }); await off();
ok("Elements: Zarg pays for an ally's damage", f.log.some((l) => /"sy_el_mp" debited/.test(l)) && f.log.some((l) => l.includes("Symbol of Elements")), f);
const ds = game.items.get("mM2aqYpIfOeIJ9ne").toObject(); delete ds._id; const [own] = await zarg.createEmbeddedDocuments("Item", [ds]);
off = await put(zarg, 800);
f = await solo("destiny", { enemies: HH(2), party: [zarg.uuid] }, { Hellhound: hp(900), Zarg: { "system.props.fabula_point": 2 } }); await off(); await own.delete();
ok("Destiny: the Check is rerolled", f.log.some((l) => l.includes("check_reroll")), f);
off = await put(hound, 1800);
f = await solo("sorcery", { enemies: HH(1), party: [hina.uuid] }, { Hellhound: hp(900) }); await off();
ok("Sorcery: a spell on the bearer costs 5 less", f.log.some((l) => l.includes("Symbol of Sorcery: ")), f);

console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].filter((e) => !/ActionReader|Forge|file upload/.test(e)).slice(0, 20);
return out;
