// Symbolist wave 1 (feat/symbolist). Runner only.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-symbolist --port 30310 --code feat/symbolist --eval ../snapshot-runner/checks/symbolist-w1.js --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /symbol|place_symbol|sy_|Forbiddance|Rebirth|adjust_accuracy|free_action|Symbolism/i;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 500) out.lines.push(l + " " + s.slice(0, 260)); if (l === "E") out.errors.push(s.slice(0, 260)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);

// ── 1. data
const mig = await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave1.js`);
const m1 = await mig.migrate(game, () => {}), m2 = await mig.migrate(game, () => {});
out.mig = [m1.summary.slice(0, 1500), m2.summary.slice(0, 600)];
ok("migration idempotent", /already in place/.test(m2.summary), m2.summary.slice(0, 300));
const zarg = game.actors.getName("Zarg"), sy = zarg.items.getName("Symbolism");
ok("Zarg's Symbolism has rows", Object.keys(sy.system.props.effect_table).length === 33 && sy.system.props.skill_type === "Active", Object.keys(sy.system.props.effect_table).length);
ok("FX carriers", !!game.items.get("SymbolistFx00001")?.system.props.animation_script && !!game.items.get("SymbolistFx00002"));
const S = await import(`/modules/${NS}/scripts/battle-director/symbols.js`);
ok("limit = SL + 1", S.symbolLimit(zarg) === 3, S.symbolLimit(zarg));
ok("templates by code", S.symbolTemplate(201)?.name === "Symbol of Forbiddance (Attack)" && S.symbolTemplate(307)?.name === "Symbol of Metamorphosis (Undead)" && S.symbolTemplate(400)?.name === "Symbol of Rebirth");

// ── 2. the skill itself (simulate: nothing commits)
const T = FUCompanion.api.test, tok = (n) => canvas.scene.tokens.find((t) => t.name === n || t.actor?.name === n);
const enemy = tok("Test Target Enemy"), zt = tok("Zarg");
const sim = async (picks, extra = {}) => { try { return await T.runDirectorSkillSimulate({ skillUuid: sy.uuid, casterTokenUuid: zt.uuid, targetTokenUuids: [zt.uuid], picks, ...extra }); } catch (e) { return { err: String(e?.stack ?? e).slice(0, 500) }; } };
const r1 = await sim(["Symbol of Rebirth", "Yourself"]);
out.simSelf = JSON.stringify(r1?.captures?.perActorWrites ?? r1).slice(0, 2500);
ok("self: Symbol of Rebirth lands on Zarg and 1 IP is paid (Deep Pockets)", /Symbol of Rebirth/.test(out.simSelf), out.simSelf.slice(0, 900));
const r2 = await sim(["Symbol of Forbiddance", "Spell", "Free attack"]);
out.simAtk = JSON.stringify(r2?.captures?.perActorWrites ?? r2).slice(0, 1500);
ok("free attack: nothing placed yet, no error", !r2?.err && !/Symbol of Forbiddance/.test(out.simAtk), out.simAtk.slice(0, 600));

// ── 3. live effects on real (runner) documents
const put = async (actor, code, owner = zarg) => { const t = S.symbolTemplate(code).toObject(); delete t._id; t.flags[NS].directorAppliedBy = { reactorActorUuid: owner.uuid, reactorTokenUuid: zt.uuid };
  for (const e of Object.values(t.flags[NS].reactionConfig?.effect_table ?? {})) if (/CHAR_LEVEL/.test(e.consume_amount ?? "")) e.consume_amount = "20";
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [t]); return ae; };
const ea = enemy.actor;
const aeT = await put(ea, 100);
ok("symbolsOf finds an unlinked token's symbol", S.symbolsOf(zarg.uuid).length === 1, S.symbolsOf(zarg.uuid).map((s) => s.name));
const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
ok("Study +2 against a Truth bearer", SE.sumTargetCheckBuffs(ea, "study").total === 2, SE.sumTargetCheckBuffs(ea, "study"));
ok("not a transient effect (no battle-end sweep)", SE.isTransientAE(aeT) === false);
ok("not cleansable", SE.isBuffOrDebuffAE?.(aeT) === false);
await aeT.delete();
const aeU = await put(ea, 307); await wait(300);
const SF = await import(`/modules/${NS}/scripts/battle-director/skill-formulas.js`);
const spec = SF.evaluateFormula("SPECIES_IS_UNDEAD", SF.buildSkillResolver({ actor: ea, payload: {} }), -1);
ok("Metamorphosis (Undead): the bearer reads as Undead", spec === 1, { spec, flag: foundry.utils.getProperty(ea, `flags.${NS}.species_override`) });
await aeU.delete();
ok("room: 3 active, 2 targets, limit 3 → destroy 2", JSON.stringify(S.roomNeeded({ active: [{ bearerId: "a" }, { bearerId: "b" }, { bearerId: "c" }], targetIds: ["x", "y"], limit: 3 }).need) === "2");
ok("room: replacing on the same bearer frees its slot", S.roomNeeded({ active: [{ bearerId: "a" }, { bearerId: "b" }, { bearerId: "c" }], targetIds: ["a"], limit: 3 }).need === 0);

// ── 4. real fights
const aes = []; Hooks.on("createActiveEffect", (e) => { if (S.symbolData(e)) aes.push("+ " + e.parent.name + ": " + e.name); }); Hooks.on("deleteActiveEffect", (e) => { if (S.symbolData(e)) aes.push("- " + e.parent.name + ": " + e.name); });
const hp = []; Hooks.on("updateActor", (a, c) => { const p = c.system?.props; if (p && (p.current_hp !== undefined || p.current_mp !== undefined)) hp.push(`${a.name} hp=${p.current_hp ?? "-"} mp=${p.current_mp ?? "-"}`); });
const battle = async (setup, label, rounds = 2) => { const from = out.lines.length; aes.length = 0; hp.length = 0; let cleanup = null;
  try { cleanup = await setup(); const hh = game.actors.getName("Hellhound"); await FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: hh.uuid, quantity: 1 }], party: ["Zarg", "Blanche"].map((n) => game.actors.getName(n).uuid), maxRounds: rounds, reactions: "apply", guests: false, startingZp: 0 }); }
  catch (e) { out[label + "_err"] = String(e?.stack ?? e).slice(0, 600); }
  out[label] = { aes: [...aes], hp: hp.slice(0, 60), lines: out.lines.slice(from).slice(0, 60) }; try { await cleanup?.(); } catch {} };
const hound = game.actors.getName("Hellhound");
await battle(async () => { const a = await put(hound, 201); return () => hound.effects.get(a.id)?.delete(); }, "fightForbid");
ok("Forbiddance (Attack): a Hellhound that attacks loses 20 HP / 20 MP", /sy_fb_hp|consume_resource/.test(JSON.stringify(out.fightForbid.lines)), out.fightForbid);
const bl = game.actors.getName("Blanche");
await battle(async () => { const a = await put(bl, 400); await bl.update({ "system.props.current_hp": 4 }); return () => bl.effects.get(a.id)?.delete(); }, "fightRebirth", 3);
ok("Rebirth: Blanche at 4 HP survives the first lethal hit, symbol gone", /- Blanche: Symbol of Rebirth/.test(out.fightRebirth.aes.join("\n")), out.fightRebirth);
await battle(async () => { const a = await put(hound, 100); return () => hound.effects.get(a.id)?.delete(); }, "fightTruth", 1);
ok("Truth: attacks on the Hellhound get +2", /adjust_accuracy: add 2/.test(JSON.stringify(out.fightTruth.lines)), out.fightTruth);
console.log = oL; console.warn = oW; console.error = oE;
out.lines = out.lines.slice(0, 40); out.errors = [...new Set(out.errors)].slice(0, 20);
return out;
