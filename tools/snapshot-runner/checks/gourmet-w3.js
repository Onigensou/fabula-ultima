// Gourmet wave 3 — Skillful Dosage: the authored Heroic, the 150% heal on both heal paths (a delicacy's grant rows in a
// REAL battle; a spell recovery through applyDamage), an ordinary heal never pulls it down, damage takes from the real
// value, and the end of the battle trims back to Max. Runner only.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30325 --code <ref> --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oL = console.log, oE = console.error;
console.log = (...a) => { try { const s = a.map(String).join(" "); if (/Dosage|Gourmet|ck_/.test(s)) out.lines.push(s.slice(0, 240)); } catch {} return oL(...a); };
console.error = (...a) => { try { out.errors.push(a.map(String).join(" ").slice(0, 240)); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
await (await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`)).migrate(game, () => {});
out.mig = []; await (await import(`/modules/${NS}/data-migrations/2026-12-13-skillful-dosage.js`)).migrate(game, (l) => out.mig.push(l));
const w = game.items.get("gmSkillfulDosage");
ok("world item authored (Heroic, book text, folder)", !!w && w.system.props.isHeroic === true && /150% of the respective maximum/.test(w.system.props.description) && w.folder?.name === "Heroic Skill", { mig: out.mig, folder: w?.folder?.name });
const again = []; await (await import(`/modules/${NS}/data-migrations/2026-12-13-skillful-dosage.js`)).migrate(game, (l) => again.push(l));
ok("migration idempotent", again.every((l) => !/^\+/.test(l)), again);

const G = FUCompanion.api.gourmet, D = globalThis.FUCompanionDosage;
const cook = game.actors.getName("Blanche"), ally = game.actors.getName("Zarg"), dummy = game.actors.getName("Test Target Enemy");
if (!cook.items.getName("Cooking")) { const d = game.items.get("0Vih9E0FXoykGEf7").toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); await wait(600); }
const P = (a) => a.system.props, num = (v) => Number(v) || 0;
const full = async (a) => { await a.update({ "system.props.current_hp": num(P(a).max_hp), "system.props.current_mp": num(P(a).max_mp), [`flags.${NS}.-=dosageOver`]: null }); await wait(200); };

// A. the rule, unit level
ok("ceiling: no Heroic = Max", D.recoveryCeiling(100, { healer: cook, spellish: true }) === 100, null);
const [mine] = await cook.createEmbeddedDocuments("Item", [w.toObject()]); await wait(300);
ok("ceiling: Heroic + spell = 150", D.recoveryCeiling(100, { healer: cook, spellish: true }) === 150, null);
ok("ceiling: Heroic + a weapon attack = Max", D.recoveryCeiling(100, { healer: cook }) === 100, null);

// B. a spell recovery (applyDamage, the attacker = the healer)
await full(ally);
const mx = num(P(ally).max_hp);
await FUCompanion.api.applyDamage.applyToActor({ baseDamage: 999, valueType: "hp", isRecovery: true, isSpellish: true, attackerUuid: cook.uuid, attackerName: cook.name, sourceType: "Skill", targetActor: ally, verbosity: 0 });
await wait(400);
ok("spell heal: HP to 150% of Max", num(P(ally).current_hp) === Math.floor(mx * 1.5), { max: mx, hp: P(ally).current_hp });
ok("spell heal: over-Max flag set", ally.flags?.[NS]?.dosageOver === true, ally.flags?.[NS]);
// an ordinary heal (no Heroic) never pulls it down
const hpOver = num(P(ally).current_hp);
await FUCompanion.api.applyDamage.applyToActor({ baseDamage: 10, valueType: "hp", isRecovery: true, isSpellish: true, attackerUuid: ally.uuid, attackerName: ally.name, sourceType: "Skill", targetActor: ally, verbosity: 0 });
await wait(300);
ok("ordinary heal keeps the extra", num(P(ally).current_hp) === hpOver, P(ally).current_hp);
// damage takes from the real value
await FUCompanion.api.applyDamage.applyToActor({ baseDamage: 5, valueType: "hp", isRecovery: false, attackerUuid: dummy.uuid, attackerName: "x", sourceType: "Skill", targetActor: ally, ignoreDR: true, ignoreAffinity: true, ignoreShield: true, verbosity: 0 });
await wait(300);
ok("damage subtracts from the over-Max value", num(P(ally).current_hp) === hpOver - 5, { before: hpOver, after: P(ally).current_hp });
// scene end trims
await D.trimOverMax("test"); await wait(300);
ok("trim: back to Max, flag cleared", num(P(ally).current_hp) === mx && !ally.flags?.[NS]?.dosageOver, { hp: P(ally).current_hp, f: ally.flags?.[NS]?.dosageOver });

// C. a delicacy in a REAL battle (Bitter + Sweet = Restore HP on the ally), cook holds the Heroic
const base = { ...G.rules.emptyState(), started: true, pantry: { bitter: 3, salty: 3, sour: 3, sweet: 6, umami: 3, pick: 0 }, book: { "bitter+sweet": { roll: 3, pick: "" } } };
await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(base) });
await full(ally); await full(cook);
const hpSeen = [];
const h = Hooks.on("updateActor", (a, c) => { if (/^(Zarg|Blanche)/.test(a.name ?? "") && c.system?.props?.current_hp !== undefined) hpSeen.push({ who: a.name, hp: c.system.props.current_hp, max: a.system.props.max_hp }); });
globalThis.__FU_GOURMET_TEST_PLAN = { mode: "serve", counter: ["bitter", "sweet"], season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: [], name: "Test", icon: "", dishId: null };
for (let i = 0; i < 480 && !FUCompanion.api.experimental?.sim?.run; i++) await wait(250);
out.simReady = !!FUCompanion.api.experimental?.sim?.run;
let res = null;
try { res = await Promise.race([FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [cook.uuid, ally.uuid], maxRounds: 1, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
  scripts: [{ caster: cook.uuid, skill: "Cooking", targets: "self", once: true }] }), wait(150000).then(() => "TIMEOUT")]); } catch (e) { out.simErr = String(e).slice(0, 400); }
Hooks.off("updateActor", h); globalThis.__FU_GOURMET_TEST_PLAN = null;
out.hpSeen = hpSeen.slice(0, 20); out.sim = res === "TIMEOUT" ? "TIMEOUT" : res?.outcome;
const peak = Math.max(0, ...hpSeen.map((x) => num(x.hp) - num(x.max)));
ok("delicacy in battle: someone healed above Max", peak > 0, out.hpSeen);
ok("delicacy in battle: never above 150%", hpSeen.every((x) => num(x.hp) <= Math.floor(num(x.max) * 1.5)), out.hpSeen);
await mine.delete();
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.error = oE;
out.errors = [...new Set(out.errors)].filter((e) => /Dosage|dosage|apply|Gourmet/.test(e)).slice(0, 20); out.lines = out.lines.slice(0, 60);
return out;
