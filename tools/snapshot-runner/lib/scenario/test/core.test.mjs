// node --test tools/snapshot-runner/lib/scenario/test/   (pure parts: no Foundry, no page)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../sc-core.cjs");

test("compare: undefined actual never passes (fail-permissive read guard)", () => {
  assert.equal(C.compare(undefined, "eq", undefined).ok, false);
  assert.match(C.compare(undefined, "eq", 1).why, /undefined/);
  assert.equal(C.compare(undefined, "falsy").ok, false);
  assert.equal(C.compare(undefined, "absent").ok, true);
  assert.equal(C.compare(undefined, "eq", undefined, { allowUndefined: true }).ok, true);
  assert.match(C.compare(1, "eq", undefined).why, /expected is undefined/);
});

test("compare: numeric ops refuse non-numbers (null < 5 is true in JS)", () => {
  assert.equal(C.compare(null, "<", 5).ok, false);
  assert.equal(C.compare("", ">=", 0).ok, false);
  assert.equal(C.compare(true, ">", 0).ok, false);
  assert.equal(C.compare("12", ">", 11).ok, true);
  assert.equal(C.compare(3, "between", [1, 3]).ok, true);
  assert.equal(C.compare(4, "between", [1, 3]).ok, false);
  assert.equal(C.compare(1.0000001, "approx", 1, { tol: 1e-3 }).ok, true);
});

test("compare: deep eq, includes, has, match, unknown op", () => {
  assert.equal(C.compare({ a: 1, b: [1, 2] }, "eq", { b: [1, 2], a: 1 }).ok, true);
  assert.equal(C.compare([1, 2], "eq", [2, 1]).ok, false);
  assert.equal(C.compare([{ n: "Burn" }], "includes", { n: "Burn" }).ok, true);
  assert.equal(C.compare({ a: 1, b: { c: 2, d: 3 } }, "has", { b: { c: 2 } }).ok, true);
  assert.equal(C.compare({ a: 1 }, "has", { b: 1 }).ok, false);
  assert.equal(C.compare("reached nobody — re-picking", "match", /re-picking/).ok, true);
  assert.equal(C.compare(5, "match", /5/).ok, false);
  assert.equal(C.compare(1, "zz", 1).ok, false);
  assert.equal(C.compare([1, 2, 3], "lengthOf", 3).ok, true);
});

test("ledger: a false precondition VOIDs its section, never passes", () => {
  const L = new C.Ledger();
  const s = L.enter("arm");
  assert.equal(L.pre("board ready", false, { why: "summons up" }), false);
  assert.equal(L.expect("wipe held", true, "eq", true), "void");
  assert.equal(L.expect("explicitly independent", 1, "eq", 1, { needs: [] }), "pass");
  L.exit(s);
  assert.equal(L.expect("outside the section", 1, "eq", 1), "pass");
  const r = L.result();
  assert.equal(r.verdict, "VOID");
  assert.deepEqual(r.voided, ["board ready", "wipe held"]);
});

test("ledger: needs names a pre; an unknown pre is VOID, a thrown pre is FAIL", () => {
  const L = new C.Ledger();
  assert.equal(L.expect("x", 1, "eq", 1, { needs: "never" }), "void");
  L.pre("p", () => { throw new Error("boom"); });
  assert.equal(L.rows.at(-1).status, "fail");
  assert.equal(L.expect("y", 1, "eq", 1, { needs: ["p"] }), "void");
  L.pre("q", true); L.pre("q", false);           // same name twice: AND
  assert.equal(L.expect("z", 1, "eq", 1, { needs: "q" }), "void");
  assert.equal(L.result().verdict, "FAIL");
});

test("ledger: control must differ, and may also have to match an expectation", () => {
  const L = new C.Ledger();
  assert.equal(L.control("same", [1, 1, 1], [1, 1, 1]), "fail");
  assert.match(L.rows.at(-1).message, /did not move/);
  assert.equal(L.control("moved", [1, 1, 1], [0, 0, 0], { expect: { op: "eq", value: [0, 0, 0] } }), "pass");
  assert.equal(L.control("moved wrong", [1, 1, 1], [0, 2, 0], { expect: { op: "eq", value: [0, 0, 0] } }), "fail");
  assert.equal(L.control("undef", undefined, 0), "fail");
});

test("ledger: verdicts, duplicate names, path validation", () => {
  const L = new C.Ledger();
  assert.equal(L.result().verdict, "FAIL");                 // no assertions ran
  assert.equal(L.result().reason, "no assertions ran");
  L.expect("a", 1, "eq", 1, { path: "real" }); L.expect("a", 2, "eq", 2, { path: "direct" });
  assert.deepEqual(L.rows.map((r) => r.name), ["a", "a #2"]);
  assert.equal(L.result().verdict, "PASS");
  assert.throws(() => L.expect("b", 1, "eq", 1, { path: "realish" }), /path must be/);
  L.skip("s", "no source"); L.info("i", { x: 1 });
  const r = L.result();
  assert.equal(r.verdict, "PASS"); assert.equal(r.skip, 1); assert.equal(r.info, 1);
  L.fail("thrown", new Error("helper said no"));
  assert.equal(L.result().verdict, "FAIL");
  assert.deepEqual(L.result().failed, ["thrown"]);
});

test("dice: Foundry V12 orientation, face = ceil((1-u)*faces)", () => {
  assert.equal(C.faceForU(0.95, 10), 1);    // H1b: the "crit pin" 0.95 was a FUMBLE
  assert.equal(C.faceForU(0.01, 10), 10);
  for (const N of [4, 6, 8, 10, 12, 20]) for (let f = 1; f <= N; f++) {
    const u = C.uForFace(f, N);
    assert.ok(u > 0 && u < 1, `u in (0,1) for d${N} face ${f}`);
    assert.equal(C.faceForU(u, N), f);
  }
  assert.throws(() => C.uForFace(0, 8)); assert.throws(() => C.uForFace(9, 8));
});

test("dice plans: crit = doubles >= 6, fumble = 1+1, hit never doubles, miss never fumbles", () => {
  const sizes = [6, 8, 10, 12];
  for (const a of sizes) for (const b of sizes) {
    const crit = C.facePlan({ crit: true }); const c1 = crit.next(a), c2 = crit.next(b);
    assert.ok(c1 === c2 && c1 >= 6, `crit d${a}+d${b}: ${c1},${c2}`);
    const fum = C.facePlan({ fumble: true }); assert.deepEqual([fum.next(a), fum.next(b)], [1, 1]);
    const hit = C.facePlan({ hit: true }); const h1 = hit.next(a), h2 = hit.next(b);
    assert.ok(h1 !== h2 && h1 + h2 >= a + b - 2, `hit d${a}+d${b}: ${h1},${h2}`);
    const miss = C.facePlan({ miss: true }); const m1 = miss.next(a), m2 = miss.next(b);
    assert.ok(!(m1 === 1 && m2 === 1) && m1 + m2 <= 3);
  }
  const v = C.facePlan({ values: [5, 12] }); assert.deepEqual([v.next(10), v.next(8), v.next(10)], [5, 8, 5]);
  assert.deepEqual(v.clamps, [{ want: 12, faces: 8 }]);
  assert.throws(() => C.facePlan({}), /exactly one/);
  assert.throws(() => C.facePlan({ hit: true, crit: true }), /exactly one/);
  assert.throws(() => C.facePlan({ values: [0] }), /positive integers/);
});

test("harnessForce maps to the harness's own semantic force", () => {
  assert.deepEqual(C.harnessForce({ hit: true }), { hit: true });
  assert.deepEqual(C.harnessForce({ crit: true }), { crit: true });
  assert.deepEqual(C.harnessForce({ values: [5, 4] }), { rA: 5, rB: 4 });
  assert.deepEqual(C.harnessForce({ rA: 3, rB: 2 }), { rA: 3, rB: 2 });
  assert.equal(C.harnessForce(null), null);
  assert.throws(() => C.harnessForce({ values: [1, 2, 3] }), /exactly \[rA, rB\]/);
});

test("safeClone: cycles, depth, documents, errors, undefined -> null", () => {
  const a = { x: 1, u: undefined }; a.self = a;
  const c = C.safeClone(a);
  assert.equal(c.self, "[circular]"); assert.equal(c.u, null);
  const shared = { k: 1 }; assert.deepEqual(C.safeClone({ p: shared, q: shared }), { p: { k: 1 }, q: { k: 1 } });   // DAG is not a cycle
  assert.deepEqual(C.safeClone({ uuid: "Actor.x", documentName: "Actor", name: "Hina", system: { huge: 1 } }), { doc: "Actor", uuid: "Actor.x", name: "Hina" });
  assert.equal(C.safeClone(new Error("e")).error, "e");
  assert.equal(C.safeClone("x".repeat(3000)).length < 2100, true);
  assert.equal(C.safeClone(new Map([["a", 1]])).a, 1);
});

test("log store: channels keep their own (unlimited) caps while the ring rolls", () => {
  const S = C.createLogStore({ ringSize: 3 });
  S.addChannel("nox", /nox/i);
  S.addChannel("capped", /x/, { limit: 2 });
  for (let i = 0; i < 50; i++) S.push("log", `noise ${i}`);
  S.push("log", "Nox AE created x"); S.push("log", "x2"); S.push("log", "x3");
  assert.equal(S.ring().length, 3);
  assert.equal(S.lines("nox").length, 1);
  assert.equal(S.lines("capped").length, 2); assert.equal(S.dropped("capped"), 1);
  assert.throws(() => S.lines("nope"), /no log channel/);
  const m = S.mark(); S.push("log", "after nox"); assert.deepEqual(S.since(m).map((l) => l.s), ["after nox"]);
  assert.throws(() => S.addChannel("bad", "nox"), /RegExp/);
});

test("mulberry32 is deterministic; baseName strips the sim suffix", () => {
  const a = C.mulberry32(11), b = C.mulberry32(11);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
  assert.equal(C.baseName("Hina [SIM]"), "Hina");
});

test("safeClone: a Map subclass whose iterator yields VALUES (Foundry Collection) clones by its real entries", () => {
  class Collection extends Map { *[Symbol.iterator]() { yield* this.values(); } }   // foundry.utils.Collection's shape
  const col = new Collection([["id1", { name: "Hina", hp: 3 }], ["id2", { name: "Keren" }]]);
  assert.throws(() => { for (const [k] of col) void k; });   // the old destructuring walk threw ".for is not iterable"
  const c = C.safeClone({ deep: { tokens: col } });
  assert.deepEqual(c, { deep: { tokens: { id1: { name: "Hina", hp: 3 }, id2: { name: "Keren" } } } });
  assert.deepEqual(C.safeClone([col]), [{ id1: { name: "Hina", hp: 3 }, id2: { name: "Keren" } }]);
});
