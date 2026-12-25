// node flag-write.test.mjs : replaceFlagData builds one gapless update; makeSerial keeps read-modify-write whole.
import assert from "node:assert/strict";
globalThis.foundry = { utils: { deepClone: (o) => structuredClone(o) } };
const { replaceFlagData, makeSerial } = await import("./flag-write.js");
const M = "fabula-ultima-companion";
const doc = { flags: { [M]: { timeState: { day: 3, period: "evening", weatherOverrides: { "3:evening": "fog", "2:night": "rain" }, flagDays: { a: 1, b: 2 }, list: [1, 2] } } } };
const next = { day: 3, period: "night", weatherOverrides: { "3:evening": "fog" }, flagDays: { a: 1 }, list: [1] };
const up = replaceFlagData(doc, M, "timeState", next);
assert.deepEqual(Object.keys(up), [`flags.${M}.timeState`, `flags.${M}.timeState.weatherOverrides.-=2:night`, `flags.${M}.timeState.flagDays.-=b`]);
assert.deepEqual(up[`flags.${M}.timeState`], next); assert.notEqual(up[`flags.${M}.timeState`], next);   // a copy
assert.deepEqual(Object.keys(replaceFlagData(doc, M, "timeState", { day: 1 })).sort(),
  [`flags.${M}.timeState`, `flags.${M}.timeState.-=flagDays`, `flags.${M}.timeState.-=list`, `flags.${M}.timeState.-=period`, `flags.${M}.timeState.-=weatherOverrides`].sort());
assert.deepEqual(replaceFlagData({ flags: {} }, M, "x", { a: 1 }), { [`flags.${M}.x`]: { a: 1 } });
assert.deepEqual(replaceFlagData(doc, M, "timeState", null), { [`flags.${M}.-=timeState`]: null });
// serial: the second read happens after the first write
const serial = makeSerial(); let state = 1; const log = [];
const rmw = (tag, v) => serial(async () => { const s = state; await new Promise((r) => setTimeout(r, 20)); state = s + v; log.push(tag); });
await Promise.all([rmw("a", 1), rmw("b", 10), serial(async () => { throw new Error("boom"); }).catch(() => log.push("err")), rmw("c", 100)]);
assert.equal(state, 112); assert.deepEqual(log, ["a", "b", "err", "c"]);
console.log("flag-write: all ok");
