// sc-core: the PURE half of the scenario library (no Foundry, no DOM). Node tests load it with
// require(); in the page it is prepended before sc-page.js and publishes globalThis.__SC_CORE.
// Everything that decides PASS / FAIL / VOID lives here so it can be unit-tested.
// See ./README.md for the API and the lessons each rule encodes.
(function (root) {
  "use strict";
  const VERSION = "1.0.0";

  // ── safe clone: JSON-able, cycle-safe, size-capped evidence ──────────────────
  function safeClone(v, { maxDepth = 8, maxString = 2000, maxArray = 200, maxKeys = 200 } = {}) {
    const seen = new WeakSet();
    const walk = (x, d) => {
      if (x === undefined) return null;
      if (x === null) return null;
      const t = typeof x;
      if (t === "number") return Number.isFinite(x) ? x : String(x);
      if (t === "string") return x.length > maxString ? `${x.slice(0, maxString)}…(+${x.length - maxString})` : x;
      if (t === "boolean") return x;
      if (t === "bigint" || t === "symbol") return String(x);
      if (t === "function") return `[fn ${x.name || "anon"}]`;
      if (x instanceof Error) return { error: String(x.message ?? x), stack: String(x.stack ?? "").split("\n").slice(0, 5).join(" | ") };
      if (x instanceof RegExp) return String(x);
      if (seen.has(x)) return "[circular]";
      if (d >= maxDepth) return "[depth]";
      seen.add(x);
      try {
        if (x instanceof Map) { const o = {}; for (const [k, val] of Map.prototype.entries.call(x)) o[String(k)] = walk(val, d + 1); return o; }   // Foundry Collection (a Map subclass) iterates VALUES — hunt-fragment-targets 11-22
        if (x instanceof Set) return walk([...x], d);
        if (Array.isArray(x)) {
          const a = x.slice(0, maxArray).map((e) => walk(e, d + 1));
          if (x.length > maxArray) a.push(`…(+${x.length - maxArray})`);
          return a;
        }
        // A Foundry document: name it, never walk it (a walk reaches the whole world).
        if (typeof x.uuid === "string" && typeof x.documentName === "string") return { doc: x.documentName, uuid: x.uuid, name: x.name ?? null };
        const keys = Object.keys(x);
        const o = {};
        for (let i = 0; i < keys.length; i++) {
          if (i >= maxKeys) { o["…"] = `+${keys.length - maxKeys} keys`; break; }
          o[keys[i]] = walk(x[keys[i]], d + 1);
        }
        return o;
      } finally { seen.delete(x); }
    };
    return walk(v, 0);
  }

  // Key-sorted stringify: the deep-equality oracle (on safeClone'd values).
  function stableStringify(v) {
    const norm = (x) => {
      if (Array.isArray(x)) return x.map(norm);
      if (x && typeof x === "object") { const o = {}; for (const k of Object.keys(x).sort()) o[k] = norm(x[k]); return o; }
      return x;
    };
    return JSON.stringify(norm(safeClone(v, { maxDepth: 30, maxString: 1e7, maxArray: 1e6, maxKeys: 1e6 })));
  }
  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return true;
    if (a === undefined || b === undefined) return false;
    return stableStringify(a) === stableStringify(b);
  }

  // ── comparison ops. FAIL LOUD: undefined / non-numbers never pass by accident ─
  // (JS: null < 5 is true, undefined == null is true. A read path that missed returns
  // undefined, and a permissive op turns that into a PASS. These ops refuse it.)
  const isNum = (x) => typeof x === "number" && Number.isFinite(x);
  const numOf = (x) => (isNum(x) ? x : (typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null));
  function hasSubset(actual, want) {
    if (want === null || typeof want !== "object") return deepEqual(actual, want);
    if (actual === null || typeof actual !== "object") return false;
    if (Array.isArray(want)) return Array.isArray(actual) && want.every((w) => actual.some((a) => hasSubset(a, w)));
    return Object.keys(want).every((k) => hasSubset(actual[k], want[k]));
  }
  const OPS = {
    eq: (a, e) => deepEqual(a, e),
    ne: (a, e) => !deepEqual(a, e),
    lt: (a, e) => num2(a, e, (x, y) => x < y),
    le: (a, e) => num2(a, e, (x, y) => x <= y),
    gt: (a, e) => num2(a, e, (x, y) => x > y),
    ge: (a, e) => num2(a, e, (x, y) => x >= y),
    approx: (a, e, o) => num2(a, e, (x, y) => Math.abs(x - y) <= (Number(o?.tol) || 1e-9)),
    between: (a, e) => { if (!Array.isArray(e) || e.length !== 2) return why("between needs [lo, hi]"); return num2(a, e[0], (x, lo) => x >= lo) === true && num2(a, e[1], (x, hi) => x <= hi) === true; },
    includes: (a, e) => (typeof a === "string" ? (typeof e === "string" ? a.includes(e) : why("string includes needs a string")) : Array.isArray(a) ? a.some((x) => deepEqual(x, e)) : why("includes needs an array or string actual")),
    excludes: (a, e) => (typeof a === "string" ? !a.includes(String(e)) : Array.isArray(a) ? !a.some((x) => deepEqual(x, e)) : why("excludes needs an array or string actual")),
    in: (a, e) => (Array.isArray(e) ? e.some((x) => deepEqual(x, a)) : why("in needs an array expected")),
    match: (a, e) => (typeof a !== "string" ? why(`match needs a string actual, got ${typeof a}`) : (e instanceof RegExp ? e : new RegExp(String(e))).test(a)),
    truthy: (a) => !!a,
    falsy: (a) => !a,
    defined: (a) => a !== undefined && a !== null,
    absent: (a) => a === undefined || a === null,
    lengthOf: (a, e) => (a != null && typeof a.length === "number" ? a.length === Number(e) : why("lengthOf needs an array or string")),
    has: (a, e) => hasSubset(a, e),
  };
  const ALIAS = { "===": "eq", "==": "eq", "!==": "ne", "!=": "ne", "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "~": "approx", "≈": "approx", subset: "has", length: "lengthOf" };
  // a tagged "why" so an op can explain a refusal
  function why(msg) { return { __why: msg }; }
  function num2(a, e, f) {
    const x = numOf(a), y = numOf(e);
    if (x === null) return why(`actual is not a number (${a === undefined ? "undefined" : JSON.stringify(safeClone(a))})`);
    if (y === null) return why(`expected is not a number (${e === undefined ? "undefined" : JSON.stringify(safeClone(e))})`);
    return f(x, y);
  }
  const NO_EXPECTED = new Set(["truthy", "falsy", "defined", "absent"]);
  /** compare(actual, op, expected, opts) -> { ok, why } . Never throws. */
  function compare(actual, op, expected, opts = {}) {
    const name = ALIAS[op] ?? op;
    const f = OPS[name];
    if (!f) return { ok: false, why: `unknown op "${op}" (ops: ${Object.keys(OPS).join(", ")})` };
    if (actual === undefined && !opts.allowUndefined && name !== "absent")
      return { ok: false, why: "actual is undefined: the read path is probably wrong (pass allowUndefined:true if undefined is the real answer)" };
    if (expected === undefined && !NO_EXPECTED.has(name) && !opts.allowUndefined)
      return { ok: false, why: "expected is undefined: the expectation was computed from a missing read" };
    let r;
    try { r = f(actual, expected, opts); } catch (e) { return { ok: false, why: `op ${name} threw: ${e?.message ?? e}` }; }
    if (r && typeof r === "object" && "__why" in r) return { ok: false, why: r.__why };
    return { ok: r === true, why: r === true ? null : `${name} is false` };
  }

  // ── the ledger: rows, preconditions, VOID propagation, verdict ───────────────
  // Row status: pass | fail | void | skip | info.
  //   pre false      -> the pre row is VOID (setup did not reach the scenario) and every
  //                     dependent row is VOID, never PASS.
  //   a thrown error -> FAIL with the message (helpers fail loud).
  // Verdict: any fail -> FAIL; else any void -> VOID; else no pass at all -> FAIL ("no
  // assertions ran"); else PASS.
  const PATHS = new Set(["real", "direct", "mixed", "pure", null]);
  class Ledger {
    constructor({ clock = () => null } = {}) {
      this.rows = []; this.pres = new Map(); this.sections = []; this.clock = clock; this.names = new Map();
    }
    get section() { return this.sections.length ? this.sections[this.sections.length - 1] : null; }
    _name(n) {
      const s = String(n ?? "(unnamed)");
      const k = (this.names.get(s) ?? 0) + 1; this.names.set(s, k);
      return k === 1 ? s : `${s} #${k}`;
    }
    _path(p) {
      if (p === undefined) return null;
      if (!PATHS.has(p)) throw new Error(`path must be "real" | "direct" | "mixed" | "pure", got ${JSON.stringify(p)}`);
      return p;
    }
    add(row) {
      const r = { name: this._name(row.name), kind: row.kind ?? "expect", status: row.status, path: row.path ?? null,
        section: row.section !== undefined ? row.section : (this.section?.name ?? null), t: this.clock(),
        message: row.message ?? null, evidence: row.evidence === undefined ? null : safeClone(row.evidence) };
      if (row.needs) r.needs = row.needs;
      this.rows.push(r);
      return r;
    }
    /** Precondition. Returns the boolean so callers can branch. */
    pre(name, cond, evidence, opts = {}) {
      let ok, message = null;
      try { ok = typeof cond === "function" ? !!cond() : !!cond; } catch (e) { ok = false; message = `precondition threw: ${e?.message ?? e}`; }
      const prev = this.pres.get(String(name));
      this.pres.set(String(name), prev === undefined ? ok : prev && ok);
      if (this.section) this.section.pres.push({ name: String(name), ok });
      this.add({ name, kind: "pre", status: ok ? "pass" : (message ? "fail" : "void"), path: this._path(opts.path), evidence,
        message: ok ? null : (message ?? "precondition false: dependent rows are VOID") });
      return ok;
    }
    /** Why a row must be VOID (or null). needs: string | string[] | [] (= ignore the section). */
    voidReason(needs) {
      if (needs !== undefined) {
        const list = Array.isArray(needs) ? needs : [needs];
        for (const n of list) {
          if (!this.pres.has(String(n))) return `precondition "${n}" was never evaluated`;
          if (!this.pres.get(String(n))) return `precondition "${n}" is false`;
        }
        return null;
      }
      for (const s of this.sections) for (const p of s.pres) if (!p.ok) return `precondition "${p.name}" (section "${s.name}") is false`;
      return null;
    }
    expect(name, actual, op, expected, opts = {}) {
      const path = this._path(opts.path);
      const v = this.voidReason(opts.needs);
      const evidence = { actual: safeClone(actual), op, expected: safeClone(expected), ...(opts.evidence !== undefined ? { extra: safeClone(opts.evidence) } : {}) };
      if (v) return this.add({ name, status: "void", path, evidence, message: v, needs: opts.needs }).status;
      const c = compare(actual, op, expected, opts);
      return this.add({ name, status: c.ok ? "pass" : "fail", path, evidence, message: c.ok ? null : c.why, needs: opts.needs }).status;
    }
    /** A control MUST differ from the armed case (else the test cannot tell the two apart). */
    control(name, armed, control, opts = {}) {
      const path = this._path(opts.path);
      const v = this.voidReason(opts.needs);
      const evidence = { armed: safeClone(armed), control: safeClone(control) };
      if (v) return this.add({ name, kind: "control", status: "void", path, evidence, message: v }).status;
      if (armed === undefined || control === undefined)
        return this.add({ name, kind: "control", status: "fail", path, evidence, message: `${armed === undefined ? "armed" : "control"} value is undefined` }).status;
      if (deepEqual(armed, control))
        return this.add({ name, kind: "control", status: "fail", path, evidence, message: "control did not move: armed and control are equal, so the armed result proves nothing" }).status;
      if (opts.expect) {
        const c = compare(control, opts.expect.op ?? "eq", opts.expect.value, opts);
        if (!c.ok) return this.add({ name, kind: "control", status: "fail", path, evidence, message: `control differs but is wrong: ${c.why}` }).status;
      }
      return this.add({ name, kind: "control", status: "pass", path, evidence }).status;
    }
    fail(name, err, opts = {}) {
      const msg = err instanceof Error ? err.message : String(err);
      return this.add({ name, kind: opts.kind ?? "error", status: "fail", path: this._path(opts.path), message: msg,
        evidence: { ...(err instanceof Error ? { stack: String(err.stack ?? "").split("\n").slice(0, 6).join(" | ") } : {}), ...(opts.evidence !== undefined ? { extra: safeClone(opts.evidence) } : {}) } }).status;
    }
    pass(name, evidence, opts = {}) { return this.add({ name, kind: opts.kind ?? "expect", status: "pass", path: this._path(opts.path), evidence }).status; }
    skip(name, reason) { return this.add({ name, kind: "skip", status: "skip", message: String(reason ?? "skipped") }).status; }
    info(name, evidence) { return this.add({ name, kind: "info", status: "info", evidence }).status; }
    /** run fn inside a named section: a false pre in it VOIDs the section's later rows. */
    enter(name) { const s = { name: String(name), pres: [] }; this.sections.push(s); return s; }
    exit(s) { const i = this.sections.lastIndexOf(s); if (i >= 0) this.sections.splice(i, 1); }
    counts() {
      const c = { pass: 0, fail: 0, void: 0, skip: 0, info: 0 };
      for (const r of this.rows) c[r.status] = (c[r.status] ?? 0) + 1;
      return c;
    }
    verdict() {
      const c = this.counts();
      if (c.fail) return { verdict: "FAIL", reason: `${c.fail} failed row(s)` };
      if (c.void) return { verdict: "VOID", reason: `${c.void} void row(s): a precondition did not hold` };
      if (!c.pass) return { verdict: "FAIL", reason: "no assertions ran" };
      return { verdict: "PASS", reason: null };
    }
    result(extra = {}) {
      const c = this.counts(); const v = this.verdict();
      return { verdict: v.verdict, reason: v.reason, pass: c.pass, fail: c.fail, void: c.void, skip: c.skip, info: c.info,
        total: this.rows.length, failed: this.rows.filter((r) => r.status === "fail").map((r) => r.name),
        voided: this.rows.filter((r) => r.status === "void").map((r) => r.name), rows: this.rows, ...extra };
    }
  }

  // ── dice orientation (Foundry V12) ───────────────────────────────────────────
  // DiceTerm#mapRandomFace: face = ceil((1 - u) * faces)  (resources/app foundry-esm.js:61510)
  // So u = 0.95 is face 1 on a d10 (a FUMBLE when both dice do it), u = 0.01 is face 10.
  // H1b's "crit pin 0.95" was a fumble for exactly this reason.
  function faceForU(u, faces) { return Math.ceil((1 - u) * faces); }
  function uForFace(face, faces) {
    if (!Number.isInteger(faces) || faces < 1) throw new Error(`uForFace: faces must be a positive integer, got ${faces}`);
    if (!Number.isInteger(face) || face < 1 || face > faces) throw new Error(`uForFace: face ${face} is not on a d${faces}`);
    return 1 - (face - 0.5) / faces;
  }
  const DICE_KEYS = ["crit", "fumble", "hit", "miss", "values"];
  function validateDiceSpec(spec) {
    if (!spec || typeof spec !== "object") throw new Error("dice spec must be an object: {crit|fumble|hit|miss: true} or {values: [..]}");
    const keys = DICE_KEYS.filter((k) => spec[k] !== undefined && spec[k] !== false);
    if (keys.length !== 1) throw new Error(`dice spec needs exactly one of ${DICE_KEYS.join("/")}, got ${JSON.stringify(Object.keys(spec))}`);
    if (keys[0] === "values" && (!Array.isArray(spec.values) || !spec.values.length || !spec.values.every((v) => Number.isInteger(v) && v >= 1)))
      throw new Error("dice spec values must be a non-empty array of positive integers (die faces)");
    return keys[0];
  }
  /**
   * A face plan for the REAL battle path: next(faces) -> the face this die shows.
   * Dice come in check pairs (2 per accuracy check), so position = draw index % 2.
   *   crit   every die shows critFace (default 6, clamped to the die): doubles >= 6 on any FU pair
   *          (max faces would NOT be doubles on a d10+d8).
   *   fumble every die shows 1.
   *   hit    [max of die A, max-1 of die B]: high and never doubles (no accidental crit).
   *          NOT a guaranteed hit: the plan does not know the target's defense. For a guaranteed
   *          hit use a sim directive force:{hit:true} (armForcedDice reads DEF/MDEF live).
   *   miss   [2, 1]: low, never a fumble.
   *   values cycled; a value above the die is clamped to the die (recorded in clamps).
   */
  function facePlan(spec) {
    const kind = validateDiceSpec(spec);
    let i = 0, last = null;
    const clamps = [];
    const critFace = Number.isInteger(spec.critFace) ? spec.critFace : 6;
    const next = (faces) => {
      const pos = i % 2; i++;
      let f;
      if (kind === "crit") f = Math.min(critFace, faces);
      else if (kind === "fumble") f = 1;
      else if (kind === "hit") { f = pos === 0 ? faces : Math.max(1, faces - 1); if (pos === 1 && f === last) f = Math.max(1, faces - 2); }
      else if (kind === "miss") f = pos === 0 ? Math.min(2, faces) : 1;
      else { const want = spec.values[(i - 1) % spec.values.length]; f = Math.min(want, faces); if (f !== want) clamps.push({ want, faces }); }
      last = pos === 0 ? f : null;
      return f;
    };
    return { kind, next, clamps, get draws() { return i; } };
  }
  /** The isolated harness's own force object (its expandForceSemantics knows the defense). */
  function harnessForce(spec) {
    if (spec == null) return null;
    if (spec.rA !== undefined || spec.rB !== undefined) return { rA: spec.rA, rB: spec.rB };
    const kind = validateDiceSpec(spec);
    if (kind === "values") { if (spec.values.length !== 2) throw new Error("harness force values must be exactly [rA, rB]"); return { rA: spec.values[0], rB: spec.values[1] }; }
    return { [kind]: true };
  }

  // ── seeded PRNG (the checks' mulberry32) ─────────────────────────────────────
  function mulberry32(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // ── log store: a small context ring + named channels with their OWN caps ─────
  // Lesson (area A): a shared 40-line ring was already full of earlier falls when the
  // event of interest came. Register a channel for what you need BEFORE the battle;
  // channels default to unlimited.
  function fmtArgs(args) {
    return (args ?? []).map((x) => (typeof x === "string" ? x : x instanceof Error ? x.message : (() => { try { return JSON.stringify(safeClone(x, { maxDepth: 4, maxString: 400 })); } catch { return String(x); } })())).join(" ");
  }
  function createLogStore({ ringSize = 60, clock = () => null, maxLine = 600 } = {}) {
    const ring = []; const channels = new Map(); const snaps = [];
    let seq = 0;
    return {
      addChannel(name, rx, { limit = Infinity } = {}) {
        if (!(rx instanceof RegExp)) throw new Error(`log channel "${name}" needs a RegExp`);
        channels.set(String(name), { rx, limit, lines: [], dropped: 0 });
      },
      push(level, text) {
        const line = { n: ++seq, t: clock(), level, s: String(text).slice(0, maxLine) };
        ring.push(line); if (ring.length > ringSize) ring.shift();
        for (const ch of channels.values()) {
          ch.rx.lastIndex = 0;
          if (ch.rx.test(line.s)) { if (ch.lines.length < ch.limit) ch.lines.push(line); else ch.dropped++; }
        }
        return line;
      },
      lines(name) { const ch = channels.get(String(name)); if (!ch) throw new Error(`no log channel "${name}" (registered: ${[...channels.keys()].join(", ") || "none"})`); return ch.lines.slice(); },
      dropped(name) { return channels.get(String(name))?.dropped ?? 0; },
      ring() { return ring.slice(); },
      snapshot(label) { const s = { label, t: clock(), lines: ring.slice() }; snaps.push(s); return s; },
      mark() { return seq; },
      since(mark, rx = null) { const out = []; for (const ch of [ring, ...[...channels.values()].map((c) => c.lines)]) for (const l of ch) if (l.n > mark && (!rx || rx.test(l.s)) && !out.some((o) => o.n === l.n)) out.push(l); return out.sort((a, b) => a.n - b.n); },
      dump() { const o = {}; for (const [k, ch] of channels) o[k] = { lines: ch.lines, dropped: ch.dropped }; return { channels: o, ring: ring.slice(), snapshots: snaps }; },
    };
  }

  /** Strip the sim clone suffix: "Hina [SIM]" -> "Hina". */
  function baseName(n) { return String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim(); }

  const api = { VERSION, safeClone, stableStringify, deepEqual, compare, OPS: Object.keys(OPS), ALIAS, Ledger,
    faceForU, uForFace, validateDiceSpec, facePlan, harnessForce, mulberry32, fmtArgs, createLogStore, baseName };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  else root.__SC_CORE = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
