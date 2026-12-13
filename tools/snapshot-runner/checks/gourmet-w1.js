// Gourmet wave 1 (feat/gourmet). Runner only. From Data/tools/fvtt-playwright:
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30320 --code feat/gourmet --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /Gourmet|gourmet|ck_|Kitchen|Marinated|Seasoned|Resist \(|Stagger|Silence|Paralyzed|free_action|consume_resource/;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 600) out.lines.push(l + " " + s.slice(0, 300)); if (l === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
globalThis.__FU_HARNESS_HEADLESS__ = true;   // the Kitchen auto-plans (no human here)

// ── 1. data
const mig = await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`);
const m1 = await mig.migrate(game, () => {}), m2 = await mig.migrate(game, () => {});
out.mig = [m1.summary.slice(0, 2000), m2.summary.slice(0, 400)];
ok("migration idempotent", !/(^|\| )[+~] /.test(m2.summary), m2.summary);
const debuff = game.items.get("XVOWOq9oUmEECGrU"), buff = game.items.get("0rfKFWTyPt7TfUvl");
ok("18 templates", ["Air", "Bolt", "Earth", "Fire", "Ice", "Poison"].every((t) => debuff.effects.getName(`Marinated (${t})`) && buff.effects.getName(`Seasoned (${t})`) && buff.effects.getName(`Resist (${t})`)));
const master = game.items.get("0Vih9E0FXoykGEf7");
ok("Cooking master: Self + ck_go", master.system.props.skill_target === "Self" && master.system.props.pre_activate_effect_ref === "ck_go" && Object.keys(master.system.props.effect_table).length === 11, master.system.props);
const cls = game.actors.get("jcirGKyrbSZI68Oz"); if (cls) ok("class IP benefit", cls.system.props.benefit_dropdown === "ip_benefit"); else out.noClassSheet = true;

// ── 2. first learn → 10 ingredients (createItem hook)
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche");
await cook.unsetFlag(NS, "gourmet").catch(() => {});
const data = master.toObject(); delete data._id;
await cook.createEmbeddedDocuments("Item", [data]);
for (let i = 0; i < 40 && !G.stateOf(cook).started; i++) await wait(150);
const st0 = G.stateOf(cook);
ok("first learn: 10 ingredients, started", st0.started && G.rules.heldOf(st0) === 10, st0);
const again = await G.op(cook, "start");
ok("start is once", again?.skipped === true, again);
ok("cap SL1 = 15", G.capFor(cook) === 15);

// ── 3. deterministic Pantry + Cookbook for the cooks below
const setState = async (st) => { await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(st) }); await wait(100); };
const base = { ...G.rules.emptyState(), started: true, pantry: { bitter: 2, salty: 2, sour: 2, sweet: 4, umami: 2, pick: 1 },
  book: { "bitter+sweet": { roll: 3, pick: "" }, "sour+sweet": { roll: 6, pick: "fire" }, "salty+umami": { roll: 7, pick: "" } } };
await setState(base);
const plan = { mode: "serve", counter: ["bitter", "sweet"], season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: ["umami"], name: "x", icon: "", dishId: null };
const r = await G.op(cook, "cook", { plan, lv: 10, conflict: true, sceneKey: "t", ip: 10, mp: 50 });
const st1 = G.stateOf(cook);
ok("cook op: HP effect, ingredients taken, Pick → umami", r?.ok && r.specs?.[0]?.kind === "hp" && st1.pantry.bitter === 1 && st1.pantry.sweet === 3 && st1.pantry.pick === 0 && st1.pantry.umami === 3, { r, p: st1.pantry });
const bad = await G.op(cook, "cook", { plan: { ...plan, counter: ["sour", "sour", "sour"] }, lv: 10, conflict: true, sceneKey: "t", ip: 10, mp: 50 });
ok("cook op refuses a short Pantry", bad?.ok === false, bad);
const learn = await G.op(cook, "cook", { plan: { ...plan, pickTo: [], counter: ["bitter", "salty"], learned: [{ key: "bitter+salty", roll: 1, pick: "Dazed" }] }, lv: 10, conflict: true, sceneKey: "t", ip: 10, mp: 50 });
ok("cook op writes a new pair", learn?.ok && G.stateOf(cook).book["bitter+salty"]?.pick === "Dazed" && learn.specs[0]?.kind === "cure", learn);

// ── 4. every effect kind on real documents
const C = await import(`/modules/${NS}/scripts/gourmet/gourmet-cook.js`);
const tok = async (n, x) => { let t = canvas.scene.tokens.find((d) => d.actor?.name === n); if (t) return t;
  const a = game.actors.getName(n); const td = await a.getTokenDocument({ x, y: 400, hidden: false }); [t] = await canvas.scene.createEmbeddedDocuments("Token", [td.toObject()]); await wait(200); return t; };
const enemy = await tok("Test Target Enemy", 800), ally = await tok("Zarg", 600), self = await tok("Blanche", 400);
out.tokens = { enemy: !!enemy, ally: ally?.name, self: !!self };
const ctx = { reactorActor: cook, reactorToken: self ?? null, director: null, payload: {} };
const names = (a) => a.effects.map((e) => `${e.name}:${e.flags?.[NS]?.charges ?? "-"}`);
const run = async (specs, t) => { const res = await C.applyCooked({ name: "Test Dish", specs }, [t.uuid], ctx); await wait(250); return res; };
const ea = enemy.actor;
const hp0 = Number(ea.system.props.current_hp);
await run([{ kind: "damage", type: "fire", amount: 20 }, { kind: "marinate", type: "fire", amount: 5 }, { kind: "noGuard" }, { kind: "noSpell" }, { kind: "noSkill" }, { kind: "inflict", status: "Weak" }, { kind: "season", type: "ice" }, { kind: "taunt" }], enemy);
out.enemyAfter = names(ea);
ok("enemy: fire damage dealt", Number(ea.system.props.current_hp) < hp0, { hp0, hp: ea.system.props.current_hp });
for (const n of ["Marinated (Fire)", "Stagger", "Silence", "Paralyzed", "Weak", "Seasoned (Ice)", "Provoked"]) ok(`enemy has ${n}`, ea.effects.some((e) => e.name === n), out.enemyAfter);
ok("Silence = 1 turn (row override)", ea.effects.find((e) => e.name === "Silence")?.flags?.[NS]?.charges === 1, out.enemyAfter);
ok("Marinated: +5 fire taken", Number(ea.flags?.[NS]?.damage_taken_increased_fire) >= 5, ea.flags?.[NS]);
ok("Seasoned: override_all_damage_type", String(ea.system.props.override_all_damage_type ?? "").toLowerCase() === "ice", ea.system.props.override_all_damage_type);
const za = ally.actor;
await za.update({ "system.props.current_hp": Math.max(1, Number(za.system.props.current_hp) - 45), "system.props.current_mp": Math.max(0, Number(za.system.props.current_mp) - 45) });
const ahp = Number(za.system.props.current_hp), amp = Number(za.system.props.current_mp);
await run([{ kind: "hp", amount: 40 }, { kind: "mp", amount: 40 }, { kind: "resist", type: "bolt" }, { kind: "attr", attr: "dex" }], ally);
ok("ally healed HP + MP", Number(za.system.props.current_hp) > ahp && Number(za.system.props.current_mp) > amp, { ahp, hp: za.system.props.current_hp, amp, mp: za.system.props.current_mp });
ok("ally: Resist (Bolt) + Swift", za.effects.some((e) => e.name === "Resist (Bolt)") && za.effects.some((e) => e.name === "Swift"), names(za));
ok("Resist (Bolt) makes bolt RS", String(za.system.props.affinity_3 ?? "").toUpperCase().includes("RS"), za.system.props.affinity_3);
await run([{ kind: "cure", statuses: ["Weak", "Dazed"] }], enemy);
ok("cure removes Weak", !ea.effects.some((e) => e.name === "Weak"), names(ea));

// ── 5. the skill through the Battle Director (simulate: picks auto-planned)
await setState(base);
const sk = cook.items.getName("Cooking");
const T = FUCompanion.api.test;
let sim;
try { sim = await T.runDirectorSkillSimulate({ skillUuid: sk.uuid, casterTokenUuid: self.uuid, targetTokenUuids: [self.uuid], picks: [] }); }
catch (e) { sim = { err: String(e?.stack ?? e).slice(0, 800) }; }
out.sim = JSON.stringify(sim?.captures?.perActorWrites ?? sim).slice(0, 3000);
ok("simulate runs without error", !sim?.err, out.sim.slice(0, 800));
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.warn = oW; console.error = oE;
out.lines = out.lines.slice(0, 120); out.errors = [...new Set(out.errors)].slice(0, 25);
return out;
