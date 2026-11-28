// Run: node nox-servant-mirror-drift.test.mjs
// Drift test: ActionReader's zero-import mirror AR.isNoxServantActor must agree with the single
// definition, isNoxServant (battle-director/nox-servant.js), on a table of actor shapes.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.foundry = { utils: { getProperty: (o, p) => String(p).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o) } };
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
const S = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(S, p)).href);
const { isNoxServant, noxServantAeData } = await imp("battle-director/nox-servant.js");
const { ActionReaderCore: AR } = await imp("action-reader/actionReader-core.js");

const NS = "fabula-ultima-companion";
const ae = (flags, disabled = false) => ({ name: "x", disabled, flags, changes: [] });
const real = noxServantAeData();
const actor = (effects) => ({ effects: { contents: effects } });
const cases = [
  ["real Servant AE data", actor([real]), true],
  ["real Servant AE, disabled", actor([{ ...real, disabled: true }]), false],
  ["flag true", actor([ae({ [NS]: { noxServant: true } })]), true],
  ["flag false", actor([ae({ [NS]: { noxServant: false } })]), false],
  ["flag string 'true'", actor([ae({ [NS]: { noxServant: "true" } })]), false],
  ["other module namespace", actor([ae({ other: { noxServant: true } })]), false],
  ["no flags", actor([ae(undefined)]), false],
  ["second effect carries it", actor([ae({}), ae({ [NS]: { noxServant: true } })]), true],
  ["array-shaped effects", { effects: [ae({ [NS]: { noxServant: true } })] }, true],
  ["no effects", actor([]), false],
  ["no effects prop", {}, false],
  ["null actor", null, false],
  ["appliedEffects disabled", { appliedEffects: [ae({ [NS]: { noxServant: true } }, true)], effects: [] }, false],
];
for (const [name, a, expect] of cases) {
  const canon = isNoxServant(a);
  assert.equal(canon, expect, `canonical: ${name}`);
  assert.equal(AR.isNoxServantActor(a), canon, `DRIFT: ${name}`);
}
// Known, intended superset: the mirror ALSO reads actor.appliedEffects (live + Snapshot Runner actor
// objects); the canonical isNoxServant reads effects only. Pinned so a change to either side shows.
for (const [name, a] of [["appliedEffects only, array", { appliedEffects: [ae({ [NS]: { noxServant: true } })], effects: [] }],
  ["appliedEffects only, contents", { appliedEffects: { contents: [ae({ [NS]: { noxServant: true } })] } }]]) {
  assert.equal(AR.isNoxServantActor(a), true, `mirror superset: ${name}`);
  assert.equal(isNoxServant(a), false, `canonical ignores appliedEffects: ${name}`);
}
console.log(`nox-servant-mirror-drift tests OK (${cases.length} cases)`);
