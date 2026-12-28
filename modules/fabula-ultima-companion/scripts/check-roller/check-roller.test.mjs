// ============================================================================
// Check Roller: rules and timing.
//
//     node scripts/check-roller/check-roller.test.mjs
//
// Bare Node, no Foundry. Covers the shared check rules and the dice plan every
// screen builds from the same seed. The screen, socket and host belong in a
// live run.
// ============================================================================

import { readFileSync } from "node:fs";
import vm from "node:vm";

globalThis.game = { user: { id: "u" }, users: [], scenes: {}, i18n: { localize: (s) => s } };
globalThis.Hooks = { once() {}, on() {} };
for (const f of ["../shared/check-rules.js", "./checkRoller-timing.js"]) {
  vm.runInThisContext(readFileSync(new URL(f, import.meta.url), "utf8"), { filename: f });
}
const { CheckRules: Rules, CheckRollerTiming: T } = globalThis.ONI;

let pass = 0, fail = 0;
const ok = (label, v, extra = "") => { if (v) { pass++; return; } fail++; console.error(`FAIL ${label}`, extra); };
const eq = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
const actor = (props) => ({ documentName: "Actor", system: { props } });

// ── rules ───────────────────────────────────────────────────────────────────
eq("dice stop at d12", Rules.capDie(14), 12);
eq("dice stop at d4", Rules.capDie(2), 4);
eq("an unreadable die is a d8", Rules.capDie("?"), 8);
eq("the actor's current die", Rules.dieOf(actor({ dex_current: 10 }), "DEX"), 10);
const at = (a, b, parts = [], crit = undefined) => {
  const s = Rules.score(a, b, parts, crit);
  return [s.total, !!s.isCrit, !!s.isFumble];
};
eq("total with bonuses", at(3, 5, [{ value: 2 }, { value: -1 }]), [9, false, false]);
eq("double six is a critical", at(6, 6), [12, true, false]);
eq("double five is not", at(5, 5), [10, false, false]);
eq("double one is a fumble", at(1, 1), [2, false, true]);

// ── timing ──────────────────────────────────────────────────────────────────
let worst = 0, least = Infinity;
for (let i = 0; i < 3000; i++) {
  const rnd = T.rng(`case${i}`), die = () => [4, 6, 8, 10, 12][Math.floor(rnd() * 5)];
  const faces = { a: die(), b: die() };
  const val = { a: 1 + Math.floor(rnd() * faces.a), b: 1 + Math.floor(rnd() * faces.b) };
  const arg = { seed: T.seedOf(`m${i}`, 1), keys: ["a", "b"], val, faces, sum: val.a + val.b };
  const p = T.plan(arg), [d1, d2] = p.dice;
  ok(`${i}: every screen gets the same dice`, JSON.stringify(p) === JSON.stringify(T.plan(arg)));
  ok(`${i}: dice show faces the die has`, p.dice.every((d) => d.frames.every(([t, v]) => v >= 1 && v <= faces[d.k] && t <= d.stop)));
  ok(`${i}: frames run forward`, [...p.dice, p.total].every((d) => d.frames.every(([t], n, a) => t >= 0 && (!n || t >= a[n - 1][0]))));
  ok(`${i}: second die stops after the first, the total last`, d1.stop < d2.stop && d2.stop < p.total.stop && p.end === p.total.stop);
  ok(`${i}: the total starts before the second die stops`, p.total.frames[0][0] < d2.stop);
  ok(`${i}: the total never shows the result early`, p.total.frames.every(([, v]) => v !== arg.sum));
  ok(`${i}: one die rerolls alone`, T.plan({ ...arg, keys: ["b"], sum: null, reroll: true }).dice.map((d) => d.k).join() === "b");
  const base = { id: `m${i}`, seq: 1, kind: "roll", val, faces }, len = T.lengthOf(base);
  ok(`${i}: bonuses add time`, T.lengthOf({ ...base, mods: [1, 2] }) > len);
  worst = Math.max(worst, len); least = Math.min(least, len);
}
ok("a plain roll takes 2 to 7 seconds", least > 2000 && worst < 7000, `${least} ${worst}`);
eq("counting up", T.count(5, 8).map((x) => x[1]), [6, 7, 8]);
eq("counting down", T.count(8, 6).map((x) => x[1]), [7, 6]);
eq("no change", T.count(8, 8), [[0, 8]]);
for (const kind of ["trait", "divi", "lucky", "bond", "gear"]) {
  ok(`${kind} has a length`, T.lengthOf({ id: "x", seq: 2, kind, keys: ["a"], val: { a: 3, b: 4 }, faces: { a: 8, b: 8 }, from: 9, to: 7 }) > 0);
}

console.log(`${pass} passed, ${fail} failed · plain roll ${Math.round(least)} to ${Math.round(worst)} ms`);
process.exit(fail ? 1 : 0);
