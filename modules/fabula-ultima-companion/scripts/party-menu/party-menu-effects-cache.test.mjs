// Cache-key logic of effectRowsOf (perf slice A): an HP-only write must keep the rows, a change an effect reads must rebuild.
// party-menu-effects.js drags in the PIXI/DOM import graph, so the pure helpers are lifted out of the
// source text (between the "cache key" marker and effectRowsOf's doc comment) and run in isolation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./party-menu-effects.js", import.meta.url), "utf8");
const a = src.indexOf("const SAFE_CALLS");
const b = src.lastIndexOf("/**", src.indexOf(" * The Status view's effect rows"));
assert.ok(a > 0 && b > a, "markers found");
const mod = await import("data:text/javascript," + encodeURIComponent(`const NS = "fabula-ultima-companion";
${src.slice(a, b)}`));

const eff = (changes, flags = {}) => ({ changes, flags });
const base = { hp: 40, mp: 10, def: 8, tbl: [{ a: 1 }] };

test("HP/MP-only write is irrelevant to a plain effect", () => {
  const rs = mod.readSetOf([eff([{ key: "bonus_defense", mode: 2, value: "2" }])]);
  const ch = mod.changedPropKeys(mod.snapshotProps(base), { ...base, hp: 30, mp: 9 });
  assert.deepEqual(ch.sort(), ["hp", "mp"]);
  assert.equal(mod.propsChangeIrrelevant(rs, ch), true);
});

test("a prop a change formula reads -> rebuild", () => {
  const rs = mod.readSetOf([eff([{ key: "bonus_defense", mode: 2, value: "${hp > 20 ? 2 : 0}$" }])]);
  const ch = mod.changedPropKeys(mod.snapshotProps(base), { ...base, hp: 30 });
  assert.equal(mod.propsChangeIrrelevant(rs, ch), false);
  assert.equal(mod.propsChangeIrrelevant(rs, ["mp"]), true);
});

test("a prop named in an effect flag (gate formula) -> rebuild", () => {
  const rs = mod.readSetOf([eff([], { "fabula-ultima-companion": { aeWhen: "mp < 5" } })]);
  assert.equal(mod.propsChangeIrrelevant(rs, ["mp"]), false);
  assert.equal(mod.propsChangeIrrelevant(rs, ["hp"]), true);
});

test("opaque function (find) -> any prop change rebuilds", () => {
  const rs = mod.readSetOf([eff([{ key: "x", mode: 2, value: "${find('t','a')}$" }])]);
  assert.equal(rs.strict, true);
  assert.equal(mod.propsChangeIrrelevant(rs, ["hp"]), false);
  assert.equal(mod.propsChangeIrrelevant(rs, []), true);
});

test("computed key name -> strict", () => {
  assert.equal(mod.readSetOf([eff([{ key: "extra_${a + b}$", mode: 2, value: "1" }])]).strict, true);
});

test("object prop change and removed prop are detected", () => {
  const snap = mod.snapshotProps(base);
  assert.deepEqual(mod.changedPropKeys(snap, { ...base, tbl: [{ a: 2 }] }), ["tbl"]);
  const { def, ...noDef } = base;
  assert.deepEqual(mod.changedPropKeys(snap, noDef), ["def"]);
  assert.deepEqual(mod.changedPropKeys(snap, { ...base }), []);
});

// The cold build opens the one-pass scope the AE syntax files read (__fuActorPrepScope).
const r0 = src.indexOf("function rebuild(actor, effects, sig) {"), r1 = src.indexOf("function rebuildRows(");
const liftRebuild = (body) => new Function("rebuildRows", `${src.slice(r0, r1)}; return rebuild;`)(body);

test("a cold build runs inside a fresh scope for its own actor", () => {
  assert.ok(r0 > 0 && r1 > r0, "rebuild markers found");
  const actor = { id: "a" }, seen = [];
  const rebuild = liftRebuild((...args) => { seen.push({ scope: globalThis.__fuActorPrepScope, args }); return "rows"; });
  assert.equal(rebuild(actor, ["e"], "sig"), "rows");
  rebuild(actor, ["e"], "sig");
  assert.deepEqual(seen[0].args, [actor, ["e"], "sig"]);
  assert.equal(seen[0].scope.actor, actor);
  assert.equal(seen[0].scope.caches.size, 0);
  assert.notEqual(seen[0].scope, seen[1].scope, "never shared between two builds");
  assert.equal(globalThis.__fuActorPrepScope, undefined, "closed after the build");
});

test("the outer scope comes back, also when the build throws", () => {
  const outer = { actor: { id: "outer" }, caches: new Map() };
  globalThis.__fuActorPrepScope = outer;
  try {
    assert.throws(() => liftRebuild(() => { throw new Error("boom"); })({ id: "a" }, [], ""), /boom/);
    assert.equal(globalThis.__fuActorPrepScope, outer);
  } finally { delete globalThis.__fuActorPrepScope; }
});
