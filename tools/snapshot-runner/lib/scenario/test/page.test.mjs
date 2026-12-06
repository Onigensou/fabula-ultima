// The in-page half against a FAKE page (vm context). Proves the bookkeeping around swaps, stubs,
// pins, barriers and teardown; it does NOT prove any engine path (T3 does that on the runner).
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scenarioSource, buildEval } from "../index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const compileOnly = (body) => new vm.Script(`(async () => {\n${body}\n})`);   // parse, never execute

test("bundle and the example check parse as one eval body", () => {
  compileOnly(scenarioSource());
  const check = readFileSync(resolve(HERE, "../../../checks/_example-scenario.js"), "utf8");
  const emit = "const __AUTHOR = await (async () => ({ ok: true }))();";
  const body = buildEval({ check, params: { arm: "A" }, emits: [{ label: "soulflare", src: emit }, { label: "other", src: emit }] });
  compileOnly(body);   // two emits both declaring const __AUTHOR must not collide
  assert.ok(body.indexOf("scenario library") < body.indexOf("author emit: soulflare"));
  assert.ok(body.indexOf("author emit: other") < body.indexOf("// ── check ──"));
  assert.match(body, /globalThis.__ARM = "A"/);
});

function fakePage() {
  const getProperty = (o, p) => p.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
  const setProperty = (o, p, v) => { const ks = p.split("."); let x = o; for (const k of ks.slice(0, -1)) x = x[k] ??= {}; x[ks.at(-1)] = v; };
  const mkDoc = (name, src) => ({ name, id: name, documentName: "Item", uuid: `Item.${name}`, _source: src, get system() { return this._source.system; },
    async update(ch) { for (const [k, v] of Object.entries(ch)) { const m = k.match(/^(.*)\.-=([^.]+)$/); if (m) delete getProperty(this._source, m[1])[m[2]]; else setProperty(this._source, k, v); } } });
  const sf = mkDoc("Soulflare", { system: { props: { effect_table: { 0: { target_ref: "hit_action_targets" } } } } });
  const nid = { name: "Nidhogg, Dragon King", documentName: "Actor", uuid: "Actor.nid", id: "nid", type: "npc", items: { contents: [sf] }, effects: { contents: [] }, system: { props: { current_hp: 100, max_hp: 100 } } };
  const hina = { name: "Hina [SIM]", documentName: "Actor", uuid: "Actor.hina", id: "hina", type: "character", items: { contents: [] }, effects: { contents: [] }, system: { props: { current_hp: 50, max_hp: 50 } } };
  const dCombat = { round: 1, ended: false, combatants: [
    { side: "enemy", actorDoc: nid, tokenDoc: { id: "t1", name: "Nidhogg", actor: nid, flags: {} } },
    { side: "party", actorDoc: hina, tokenDoc: { id: "t2", name: "Hina", actor: hina, flags: {} }, isDefeatedLive: () => false } ],
    current: null, end() { this.ended = true; } };
  const fsm = { state: null };
  const director = { dCombat, ctx: {} };
  let active = null;
  class DiceTerm { constructor(f) { this.faces = f; } randomFace() { return 3; } }
  const ctx = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    performance, setTimeout, setInterval, clearInterval, Promise,
    Hooks: { on: () => 1, off() {} },
    foundry: { utils: { getProperty, setProperty, deepClone: (x) => (x === undefined ? undefined : structuredClone(x)) }, dice: { terms: { DiceTerm } } },
    CONFIG: { Dice: { randomUniform: () => 0.5 } },
    game: { paused: false, actors: { contents: [{ ...nid, name: "Nidhogg, Dragon King" }] }, items: [] },
    ONI: { CheckRequester: { request: async () => "real" } },
    fromUuid: async () => "real-fromUuid",
    FUCompanion: { api: { experimental: {
      battleDirector: { getActiveDirector: () => active, status: () => ({ state: fsm.state, running: !!active }), skipAnimation() {} },
      sim: { async run(opts) {
        active = director; fsm.state = "DECLARE"; dCombat.current = dCombat.combatants[0];
        const r1 = await ctx.fromUuid(opts.scripts[0].skill); const r2 = await ctx.fromUuid(opts.scripts[0].skill);
        const other = await ctx.fromUuid("Actor.x");
        ctx.__seen = { r1, r2, other, scripts: opts.scripts };
        return { outcome: "victory", rounds: 1 };
      }, async abort() {} } } } },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  return { ctx, sf, DiceTerm, dCombat };
}
const load = (page) => vm.runInContext(scenarioSource(), page.ctx);
const run = (page, body) => vm.runInContext(`(async () => {\n${body}\n})()`, page.ctx);

test("withSwap restores and asserts; stub scoped + persistent; leaks forced back", async () => {
  const page = fakePage(); load(page);
  const res = await run(page, `
    const sf = SC.item("Nidhogg, Dragon King", "Soulflare", { base: true });
    const inside = await SC.withSwap(sf, "system.props.effect_table.0.target_ref", "trigger_subject", async () => sf.system.props.effect_table[0].target_ref);
    SC.expect("swap visible inside", inside, "eq", "trigger_subject", { path: "direct" });
    SC.expect("restored after", sf.system.props.effect_table[0].target_ref, "eq", "hit_action_targets");
    await SC.withSwap(sf, "system.props.newKey", 7, async () => {});
    SC.expect("absent key removed again", "newKey" in sf.system.props, "eq", false);
    const h = await SC.stub(ONI.CheckRequester, "request", async (orig, uuids) => ["stub", uuids.length], async (h) => { SC.expect("stub answers", await ONI.CheckRequester.request([1, 2]), "eq", ["stub", 2]); });
    SC.expect("stub calls recorded", h.calls.length, "eq", 1);
    SC.stub(ONI.CheckRequester, "request", async () => "persistent");
    globalThis.fromUuid = async () => "leaked by somebody";
    return await SC.end();
  `);
  assert.equal(res.verdict, "PASS", JSON.stringify(res.rows.filter((r) => r.status !== "pass"), null, 1));
  assert.equal(res.rows.filter((r) => r.kind === "restore").length, 4);
  assert.equal(await page.ctx.ONI.CheckRequester.request(), "real");
  assert.equal(await page.ctx.fromUuid(), "real-fromUuid");
  assert.ok(res.notes.leaks.some((l) => l.seam === "fromUuid"));
});

test("a thrown helper is a FAIL row; a missing actor throws loud", async () => {
  const page = fakePage(); load(page);
  const res = await run(page, `
    await SC.step("look up a ghost", () => SC.actor("Nobody"));
    SC.expect("fine", 1, "eq", 1);
    return SC.result();
  `);
  assert.equal(res.verdict, "FAIL");
  assert.match(res.rows[0].message, /no actor "Nobody"/);
});

test("forceDice patches DiceTerm#randomFace with the plan and SC.end restores it", async () => {
  const page = fakePage(); load(page);
  const orig = page.DiceTerm.prototype.randomFace;
  const res = await run(page, `
    const h = SC.forceDice({ crit: true });
    const D = foundry.dice.terms.DiceTerm;
    SC.expect("crit faces on d10+d8", [new D(10).randomFace(), new D(8).randomFace()], "eq", [6, 6], { path: "pure" });
    SC.expect("rolls recorded", h.rolls.length, "eq", 2);
    SC.expect("harness form", h.harness, "eq", { crit: true });
    return await SC.end();
  `);
  assert.equal(res.verdict, "PASS", JSON.stringify(res.rows, null, 1));
  assert.equal(page.DiceTerm.prototype.randomFace, orig);
});

test("barrier: runs once inside the parked DECLARE, its pre VOIDs its asserts, fromUuid restored", async () => {
  const page = fakePage(); load(page);
  const res = await run(page, `
    SC.atBarrier("N1", async (ctx) => {
      SC.pre("board staged", false, { ctx });
      SC.expect("held", true, "eq", true, { path: "real" });
      return null;
    }, { caster: "Nidhogg, Dragon King", targets: ["Hina"] });
    SC.atBarrier("never", async () => null, { caster: "Nidhogg, Dragon King", when: () => false });
    await SC.startBattle({ enemies: ["Nidhogg, Dragon King"], conflictEvent: "soul-tithe" });
    await SC.until(() => globalThis.__seen, 2000, { label: "fake sim" });
    let threw = null; try { SC.atBarrier("late", async () => null, { caster: "Nidhogg, Dragon King" }); } catch (e) { threw = e.message; }
    SC.expect("late barrier refused", threw, "match", /BEFORE SC.startBattle/, { needs: [] });
    return await SC.end();
  `);
  const seen = page.ctx.__seen;
  assert.equal(seen.r1, null); assert.equal(seen.r2, null); assert.equal(seen.other, "real-fromUuid");
  assert.equal(seen.scripts[0].skill, "Park.SC0"); assert.equal(JSON.stringify(seen.scripts[0].targets), JSON.stringify(["Hina"]));
  assert.equal(res.verdict, "VOID");
  const byName = Object.fromEntries(res.rows.map((r) => [r.name, r.status]));
  assert.equal(byName["board staged"], "void");
  assert.equal(byName["held"], "void");
  assert.equal(byName["barrier never was reached"], "void");
  assert.equal(byName["late barrier refused"], "pass");
  assert.equal(res.barriers.find((b) => b.label === "N1").runs.length, 1);   // second DECLARE did not re-run the setup
  assert.equal(await page.ctx.fromUuid("x"), "real-fromUuid");
  assert.equal(res.battle.outcome, "victory");
});

test("aiPool refuses without a live director (no synthetic fallback)", async () => {
  const page = fakePage(); load(page);
  const res = await run(page, `await SC.step("pool", () => SC.aiPool("Nidhogg, Dragon King")); return SC.result();`);
  assert.equal(res.verdict, "FAIL");
  assert.match(res.rows[0].message, /no LIVE Battle Director/);
});

test("recordPicks observes (no arg cloning, throw-proof), pins, and is restored; captureLogs + default _errors channel", async () => {
  const page = fakePage();
  class Collection extends Map { *[Symbol.iterator]() { yield* this.values(); } }
  const AR = { weightedPick(entries, getter) { return entries.reduce((b, e) => (getter(e) > getter(b) ? e : b), entries[0]); } };
  const origPick = AR.weightedPick;
  page.ctx.__SC_MODS = { "action-reader/actionReader-core.js": { ActionReaderCore: AR } };
  load(page);
  const res = await run(page, `
    const AR = globalThis.__SC_MODS["action-reader/actionReader-core.js"].ActionReaderCore;
    const cap = SC.captureLogs({ mine: /hello/ });
    const rp = await SC.recordPicks({ attribute: () => ({ tag: "x" }), pin: (rec, list) => rec.kind === "action" ? list.find((e) => e.itemName === "B") : null });
    const g = (e) => e.w;
    const a = AR.weightedPick([{ itemName: "A", w: 5 }, { itemName: "B", w: 1 }], g);
    const t = AR.weightedPick([{ name: "Hina", w: 1, deep: { col: globalThis.__COL } }, { name: "Keren", w: 2 }], g);
    console.log("hello world"); console.warn("Unexpected error while building and picking targets");
    SC.expect("pin forced B", a.itemName, "eq", "B");
    SC.expect("target pick untouched", t.name, "eq", "Keren");
    SC.expect("picks", rp.picks.map((p) => [p.kind, p.chosen, p.pinned ?? false, p.tag, p.pool.join(",")]), "eq",
      [["action", "B", true, "x", "A:5,B:1"], ["target", "Keren", false, "x", "Hina:1,Keren:2"]]);
    SC.expect("recorder errors", rp.errors, "eq", []);
    function previewEnemyActionOdds() { return AR.weightedPick([{ itemName: "P", w: 1, item: { parent: { name: "Ghost", id: "a1" } } }], g); }
    previewEnemyActionOdds();
    AR.weightedPick([{ itemName: "R", w: 1, item: { parent: { name: "Ghost [SIM]", id: "a1" } } }], g);
    SC.expect("preview excluded from picks, kept in previews", [rp.picks.length, rp.previews.map((p) => p.pool.join())], "eq", [3, ["P"]]);
    SC.expect("performer recorded from the candidate items", [rp.picks[2].performer, rp.picks[2].performerActorId, rp.picks[2].preview ?? false], "eq", ["Ghost", "a1", false]);
    SC.expect("captureLogs channel", cap.lines("mine").map((l) => l.s), "eq", ["hello world"]);
    SC.expect("default _errors channel", SC.log.lines("_errors").length, "eq", 1);
    const ra = SC.recordActs({ every: 5 });
    SC.expect("recordActs starts empty without a director", ra.acts, "eq", []);
    return await SC.end();
  `.replace("globalThis.__COL", "new (class extends Map { *[Symbol.iterator]() { yield* this.values(); } })([['k', { v: 1 }]])"));
  assert.equal(res.verdict, "PASS", JSON.stringify(res.rows.filter((r) => r.status !== "pass"), null, 1));
  assert.equal(AR.weightedPick, origPick, "recordPicks restored at SC.end");
  void Collection;
});
