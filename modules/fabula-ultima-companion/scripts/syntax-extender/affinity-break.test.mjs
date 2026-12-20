// aeAffinityBreak(value): VU / NA / RS becomes the value, IM / AB is kept.
//     node scripts/syntax-extender/affinity-break.test.mjs
//
// Runs the real gate file (patched ActiveEffect.apply, parse -> ladder -> write) on a
// minimal Foundry stand-in, then checks the other places that list the sibling directives:
// the apply_ae bake exemption, the apply_ae IM/AB filter and the party menu.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const GATE = read("./syntaxExtender-conditionalChangeGate.js");
const SE = read("../battle-director/skill-effects.js");
const PM = read("../party-menu/party-menu-effects.js");

// ── the gate on a stand-in Foundry ───────────────────────────────────────────
class Actor {
  documentName = "Actor";
  constructor(props) { this.name = "Bearer"; this.effects = []; this.items = []; this._source = { system: { props: { ...props } } }; this.system = { props: { ...props } }; }
  applyActiveEffects() {}
}
class ActiveEffect {
  constructor(parent, name, changes) { Object.assign(this, { parent, name, uuid: `AE.${name}`, changes, disabled: false, statuses: new Set(), flags: {} }); }
  apply(actor, change) { actor.system.props[change.key] = change.value; return { [change.key]: change.value }; }
}
const hooks = {};
const clone = (o) => JSON.parse(JSON.stringify(o));
const sb = vm.createContext({
  console: { log() {}, warn: console.warn, error: console.error, debug() {}, info() {} }, queueMicrotask, setTimeout,
  Hooks: { once: (k, f) => { (hooks[k] ??= []).push(f); }, on() {} },
  game: { settings: { register() {}, get() { throw new Error("unregistered: use the default"); } }, items: [], actors: [] },
  CONFIG: { ActiveEffect: { documentClass: ActiveEffect }, Actor: { documentClass: Actor }, statusEffects: [] },
  CONST: { ACTIVE_EFFECT_MODES: { CUSTOM: 0, MULTIPLY: 1, ADD: 2, DOWNGRADE: 3, UPGRADE: 4, OVERRIDE: 5 } },
  foundry: { utils: { deepClone: clone, duplicate: clone, getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o),
    setProperty: (o, p, v) => { const ks = p.split("."), l = ks.pop(); ks.reduce((x, k) => (x[k] ??= {}), o)[l] = v; return true; } } },
  fromUuidSync: () => null,
});
sb.globalThis = sb; sb.ActiveEffect = ActiveEffect; sb.Actor = Actor;
vm.runInContext(GATE, sb);
for (const f of hooks.init ?? []) f();
const api = sb.FUCompanion.api.activeEffectConditionalGate;

// The bearer's grade after one derivation pass with these change values on `key`.
async function grade(base, values, { key = "affinity_9", mode = 5 } = {}) {
  await null;                                  // the ladder bucket of the previous pass is dropped in a microtask
  const a = new Actor({ [key]: base });
  a.effects = values.map((v, i) => new ActiveEffect(a, `e${i}`, [{ key, mode, value: v }]));
  for (const e of a.effects) e.apply(a, { ...e.changes[0] });
  return a.system.props[key];
}
const BREAK = 'aeAffinityBreak("VU")';

test("the stand-in really goes through the patched apply (sibling control)", async () => {
  assert.equal(await grade("RS", ['aeAffinityStep("-1")']), "NA");
  assert.equal(await grade("AB", ['aeAffinityCap("NA")']), "NA");
});

for (const [from, to] of [["VU", "VU"], ["NA", "VU"], ["RS", "VU"], ["IM", "IM"], ["AB", "AB"], ["", "VU"]]) {
  test(`break("VU") alone: ${from || "(blank)"} -> ${to}`, async () => assert.equal(await grade(from, [BREAK]), to));
}

// Every combination is checked in both application orders: the ladder must not care.
const combos = [
  ["floor RS can't cancel it",                 "NA", ['aeAffinityFloor("RS")'], "VU"],
  ["plain RS override can't cancel it",        "NA", ["RS"], "VU"],
  ["floor IM saves the bearer",                "NA", ['aeAffinityFloor("IM")'], "IM"],
  ["floor AB saves the bearer",                "VU", ['aeAffinityFloor("AB")'], "AB"],
  ["step +1 from NA is RS, broken",            "NA", ['aeAffinityStep("+1")'], "VU"],
  ["step +1 from RS is IM, kept",              "RS", ['aeAffinityStep("+1")'], "IM"],
  ["step -1 from IM is RS, broken",            "IM", ['aeAffinityStep("-1")'], "VU"],
  ["step -1 from AB is IM, kept",              "AB", ['aeAffinityStep("-1")'], "IM"],
  ["cap NA takes IM down, broken",             "IM", ['aeAffinityCap("NA")'], "VU"],
  ["strip RS + break",                         "RS", ['aeAffinityStrip("RS")'], "VU"],
  ["floor RS + step +1 = IM, kept",            "NA", ['aeAffinityFloor("RS")', 'aeAffinityStep("+1")'], "IM"],
  ["two breaks: lowest wins",                  "RS", ['aeAffinityBreak("NA")'], "VU"],
];
for (const [label, base, others, want] of combos) {
  test(`combined: ${label}`, async () => {
    assert.equal(await grade(base, [BREAK, ...others]), want, "break applied first");
    assert.equal(await grade(base, [...others, BREAK]), want, "break applied last");
  });
}

test("a lock beats the break; an unreadable grade is ignored", () => {
  assert.equal(api.resolveAffinityLadder("NA", [{ kind: "break", value: "VU" }, { kind: "lock", value: "AB" }]), "AB");
  assert.equal(api.resolveAffinityLadder("RS", [{ kind: "break", value: "bogus" }]), "RS");
});

test("other grades, and the condition_* keys that skip the ladder", async () => {
  assert.equal(await grade("RS", ['aeAffinityBreak("NA")']), "NA");
  assert.equal(await grade("IM", ['aeAffinityBreak("NA")']), "IM");
  assert.equal(await grade("RS", [BREAK], { key: "condition_slow" }), "VU");
  assert.equal(await grade("IM", [BREAK], { key: "condition_slow" }), "IM");
});

// ── the sibling lists ────────────────────────────────────────────────────────
// Pull the live regex literals out of the source and run them: a \b saved as a raw 0x08
// byte still parses as a regex and matches nothing.
const liftRegex = (src, marker) => {
  const line = src.split(/\r?\n/).find((l) => l.includes(marker));
  assert.ok(line, `line with ${marker}`);
  return vm.runInNewContext(/(\/\\b.*\/i)\.test/.exec(line)[1]);
};

test("apply_ae never bakes the directive to a number", () => {
  const re = liftRegex(SE, "aeAffinityFloor|aeAffinityStep");
  for (const v of [BREAK, 'aeAffinityStep("-1")', 'aeAffinityCap("NA")', 'aeAffinityStrip("RS")', 'aeAffinityFloor("RS")', 'aeWhen("Crisis", "RS")']) assert.ok(re.test(v), v);
  assert.ok(!re.test("SL * 2"));
});

test("apply_ae keeps the change on an Immune / Absorbing target", () => {
  const re = liftRegex(SE, "aeAffinity(?:Step|");
  for (const v of [BREAK, 'aeAffinityStep("-1")', 'aeAffinityCap("NA")', 'aeAffinityLock("k>=1", "VU")']) assert.ok(re.test(v), v);
  assert.ok(!re.test('aeAffinityFloor("RS")'));
});

test("no control bytes in the files that hold these regexes", () => {
  for (const [n, s] of Object.entries({ GATE, SE, PM })) assert.ok(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s), n);
});

test("the party menu reads the directive as its grade, override mode only", () => {
  const from = PM.indexOf("function affinityBreak("), to = PM.indexOf("/** UUIDs", from);
  const fn = vm.runInNewContext(`const MODES = { OVERRIDE: 5 }; ${PM.slice(from, to)}; affinityBreak`);
  assert.equal(fn({ mode: 5, value: BREAK }), "VU");
  assert.equal(fn({ mode: 5, value: 'aeAffinityCap("NA")' }), null);
  assert.equal(fn({ mode: 2, value: BREAK }), null);
});
