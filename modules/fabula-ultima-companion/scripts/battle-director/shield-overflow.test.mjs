// ============================================================================
// Illusory Shield (shield_redirect) overflow + Massive slots — rulings 2026-12-06.
//     node scripts/battle-director/shield-overflow.test.mjs
// 1. The defended creature's OWN affinity applies to the overflow (applyShieldSplit).
//    The code is engine-derived (the defended's row re-derived as a forced hit) and
//    arrives on the link as `overflowAffinity`; it must not depend on the defended's
//    own accuracy roll. The live proof of that derivation is the Snapshot Runner
//    check tools/snapshot-runner/checks/nidhogg-wailing-breath.js (section S).
// 2. On a Massive action a shield's phantasm (`shieldedVia`) is NOT a share slot.
// Rows here are REAL flat rows: built by the engine's own projection
// (projectProfileToActionResult -> flattenRow) from structured rows shaped like
// buildPerTarget's output, never written by hand. So: no `element` key unless a
// reaction overrode it, and a MISSED row reads affinity "NE".
// ============================================================================
import assert from "node:assert/strict";
import fs from "node:fs";

// Foundry stand-ins so the two engine modules can be imported under plain node.
const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.document = { createElement: el, addEventListener() {}, head: {}, body: {} };
for (const k of ["PIXI", "foundry", "game", "canvas", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST", "fromUuid", "fromUuidSync"]) globalThis[k] ??= deep;

const { applyShieldSplit } = await import("./card-mutations.js");
const { massiveSlotCount, projectProfileToActionResult } = await import("./action-profile.js");
const { massiveShare } = await import("./massive-keyword.js");

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

// Structured row as buildPerTarget emits it. A HIT damage row carries one primary
// resource_delta effect; a MISS row carries none (the damage branch is hit||pierceMiss).
const MASSIVE4 = { source: "Massive (÷4)", amount: -188 };   // 250 -> 62
const structRow = (id, { hit, pre = 62, affinity = "NE", value = pre, breakdown = [MASSIVE4] }) => ({
  target: { actorUuid: `act.${id}`, tokenUuid: `tok.${id}`, name: id, img: "", disposition: 1, studied: true, defenseShown: 12 },
  outcome: { kind: hit ? "hit" : "miss", hit, crit: false, pierceMiss: false, margin: hit ? 3 : -3, gmForced: false, tier: null, source: null },
  effects: hit ? [{
    id: `primary-damage:tok.${id}`, type: "resource_delta", valence: "harmful", actionKind: "Skill", source: "spell",
    targetRef: `tok.${id}`, element: "poison", resource: "hp", damageClass: "primary",
    breakdown, preAffinity: pre, affinity, value, outgoing: pre, incomingBreakdown: [], overrideElement: null, reactionParts: [],
  }] : [],
});
// Breath 250, Massive over 4 real slots: share 62.
const flatRows = ({ hinaHit = true, hinaAffinity = "RS", fox = {} } = {}) => {
  const profile = {
    action: { kind: "Skill" },
    check: { required: true, total: 15, hr: 7, rA: 7, rB: 8, attrs: { A1: "dex", A2: "ins", dA: 8, dB: 8 } },
    _summary: { primary: { element: "poison", damageBonus: 150, outgoingTotal: 0 }, hasDamage: true },
    perTarget: [
      structRow("hina", { hit: hinaHit, affinity: hinaAffinity, value: hinaAffinity === "RS" ? 31 : 62 }),
      structRow("fox", { hit: true, ...fox }),
      structRow("zarg", { hit: true, affinity: "RS", value: 31 }),
      structRow("keren", { hit: true }),
    ],
  };
  return projectProfileToActionResult(profile, { kind: "Skill" }).perTargetResults;
};
const link = (pv, extra = {}) => ({
  phantasmTokenUuid: "tok.fox", phantasmActorUuid: "act.fox", phantasmName: "Fox fire",
  defendedTokenUuid: "tok.hina", defendedActorUuid: "act.hina", defendedName: "Hina", pv, via: "Illusory Shield",
  defendedAffinities: { physical: "NE", poison: "RS" }, element: "poison", ...extra,
});
const HITS = ["tok.hina", "tok.fox", "tok.zarg", "tok.keren"];
const split = (r, l, hits = HITS) => applyShieldSplit(r, hits, [l]);
const row = (out, id) => out.perTargetResults.find((r) => r.tokenUuid === id);

t("precondition: real flat rows carry no `element`, and a missed row reads affinity NE", () => {
  const hit = flatRows();
  const miss = flatRows({ hinaHit: false });
  assert.ok(hit.every((r) => !("element" in r)), "flattenRow emits element only on a reaction override");
  const h = miss.find((r) => r.tokenUuid === "tok.hina");
  assert.equal(h.hit, false); assert.equal(h.affinity, "NE"); assert.equal(h.damage, 0);
});
t("B1: defended row MISSED its own roll; engine code RS -> overflow 50 halves to 25 [RS]", () => {
  const o = split(flatRows({ hinaHit: false }), link(12, { overflowAffinity: "RS" }), ["tok.fox", "tok.zarg", "tok.keren"]);
  const h = row(o, "tok.hina");
  assert.equal(row(o, "tok.fox").damage, 12);
  assert.equal(h.damage, 25); assert.equal(h.affinity, "RS"); assert.equal(h.hit, true);
  assert.equal(h.shieldedBy.overflow, 50);
});
t("B1: the result does not depend on the defended's own hit roll", () => {
  const a = row(split(flatRows({ hinaHit: true }), link(12, { overflowAffinity: "RS" })), "tok.hina");
  const b = row(split(flatRows({ hinaHit: false }), link(12, { overflowAffinity: "RS" })), "tok.hina");
  for (const k of ["damage", "affinity", "hit", "rawDamage"]) assert.deepEqual(a[k], b[k], k);
  assert.deepEqual(a.damageModParts, b.damageModParts);
});
t("B1 fallback (derivation failed): missed row reads the lowercase snapshot map for the action element", () => {
  const o = split(flatRows({ hinaHit: false }), link(12));
  assert.equal(row(o, "tok.hina").affinity, "RS"); assert.equal(row(o, "tok.hina").damage, 25);
});
t("ruling 1: Fox fire 53 PV: overflow 9, Resist rounds up to 5", () => {
  const o = split(flatRows(), link(53, { overflowAffinity: "RS" }));
  assert.equal(row(o, "tok.fox").damage, 53); assert.equal(row(o, "tok.hina").damage, 5);
});
t("ruling 1: Immune zeroes (still a forced hit), Vulnerable doubles, Absorb keeps the amount under AB, neutral raw", () => {
  const im = row(split(flatRows({ hinaHit: false }), link(12, { overflowAffinity: "IM" })), "tok.hina");
  assert.equal(im.damage, 0); assert.equal(im.hit, true); assert.equal(im.affinity, "IM");
  assert.equal(row(split(flatRows(), link(12, { overflowAffinity: "VU" })), "tok.hina").damage, 100);
  const ab = row(split(flatRows(), link(12, { overflowAffinity: "AB" })), "tok.hina");
  assert.equal(ab.damage, 50); assert.equal(ab.affinity, "AB");
  const ne = row(split(flatRows(), link(12, { overflowAffinity: "NE" })), "tok.hina");
  assert.equal(ne.damage, 50); assert.equal(ne.affinity, "NE");
});
t("Q-b: defended breakdown reconciles: 250 + parts = rawDamage = overflow; names the phantasm", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "RS" })), "tok.hina");
  assert.equal(h.rawDamage, 50);
  assert.deepEqual(h.damageModParts, [MASSIVE4, { source: "Absorbed by Fox fire (Illusory Shield)", amount: -12 }]);
  assert.equal(250 + h.damageModParts.reduce((s, p) => s + p.amount, 0), h.rawDamage);
});
t("Q-b: a phantasm whose own affinity moved the number gets that step listed (RS Fox fire: 62 -> 31, soaks 12, overflow 19)", () => {
  const o = split(flatRows({ fox: { affinity: "RS", value: 31 } }), link(12, { overflowAffinity: "NE" }));
  const h = row(o, "tok.hina");
  assert.equal(h.shieldedBy.overflow, 19); assert.equal(h.rawDamage, 19); assert.equal(h.damage, 19);
  assert.equal(250 + h.damageModParts.reduce((s, p) => s + p.amount, 0), 19);
  assert.ok(h.damageModParts.some((p) => p.source === "Fox fire affinity (RS)" && p.amount === -31));
});
const DM = { source: "Defensive Mastery", amount: -4 };
t("flat reduction: overflow 50 - 4 = 46, then RS -> 23; breakdown adds up (250 - 188 - 12 - 4 = 46)", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "RS", overflowReductionParts: [DM] })), "tok.hina");
  assert.equal(h.damage, 23); assert.equal(h.affinity, "RS"); assert.equal(h.hit, true);
  assert.equal(h.rawDamage, 46); assert.equal(h.shieldedBy.overflow, 50); assert.equal(h.shieldedBy.reduced, 46);
  assert.deepEqual(h.damageModParts, [MASSIVE4, { source: "Absorbed by Fox fire (Illusory Shield)", amount: -12 }, DM]);
  assert.equal(250 + h.damageModParts.reduce((s, p) => s + p.amount, 0), h.rawDamage);
});
t("flat reduction: absent parts = unchanged (no reduction -> 50 RS 25, no `reduced` field)", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "RS", overflowReductionParts: [] })), "tok.hina");
  assert.equal(h.damage, 25); assert.equal(h.rawDamage, 50); assert.ok(!("reduced" in h.shieldedBy));
});
t("flat reduction larger than the overflow: clamps at 0, no hit, tooltip only lists what bit", () => {
  const h = row(split(flatRows(), link(53, { overflowAffinity: "RS", overflowReductionParts: [{ source: "Big Guard", amount: -20 }] })), "tok.hina");
  assert.equal(h.damage, 0); assert.equal(h.hit, false); assert.equal(h.rawDamage, 0);
  assert.equal(250 + h.damageModParts.reduce((s, p) => s + p.amount, 0), 0);
});
t("flat reduction + IM: still 0 and still a hit when the reduced overflow > 0", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "IM", overflowReductionParts: [DM] })), "tok.hina");
  assert.equal(h.damage, 0); assert.equal(h.hit, true); assert.equal(h.rawDamage, 46);
});
t("flat reduction + AB: reduction first (a normal absorb row does the same), heal = 46", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "AB", overflowReductionParts: [DM] })), "tok.hina");
  assert.equal(h.damage, 46); assert.equal(h.affinity, "AB"); assert.equal(h.hit, true);
});
t("flat reduction: overflow 0 stays 'no hit' (phantasm soaks everything)", () => {
  const h = row(split(flatRows(), link(80, { overflowAffinity: "RS", overflowReductionParts: [DM] })), "tok.hina");
  assert.equal(h.damage, 0); assert.equal(h.hit, false); assert.equal(h.rawDamage, 0);
});
t("flat reduction: 'extra damage' (positive part) adds to the overflow before affinity", () => {
  const h = row(split(flatRows(), link(12, { overflowAffinity: "NE", overflowReductionParts: [{ source: "Symbol of Weakness", amount: 5 }] })), "tok.hina");
  assert.equal(h.damage, 55);
});
t("other rows are untouched; defended leaves the hit list, phantasm stays", () => {
  const before = flatRows();
  const o = split(before, link(12, { overflowAffinity: "RS" }));
  assert.deepEqual(row(o, "tok.zarg"), before.find((r) => r.tokenUuid === "tok.zarg"));
  assert.deepEqual(row(o, "tok.keren"), before.find((r) => r.tokenUuid === "tok.keren"));
  assert.ok(!o.hitTokenUuids.includes("tok.hina")); assert.ok(o.hitTokenUuids.includes("tok.fox"));
});
t("ruling 2: a shield's phantasm is not a Massive slot; 4 PCs + Fox fire still divide by 4", () => {
  const pcs = ["hina", "zarg", "keren", "blanche"].map((id) => ({ tokenUuid: `tok.${id}` }));
  const fox = { tokenUuid: "tok.fox", shieldedVia: { via: "Illusory Shield" } };
  assert.equal(massiveSlotCount([...pcs, fox]), 4);
  assert.equal(massiveShare(250, massiveSlotCount([...pcs, fox])), 62);
  assert.equal(massiveSlotCount(pcs), 4);
  assert.equal(massiveSlotCount([{ tokenUuid: "a", addedVia: { massive: true } }, ...pcs]), 5);   // joiners still count
  assert.equal(massiveSlotCount([]), 1);
});
t("wiring (source): divisor, shieldedVia on recompute snapshots, forced-hit derivation, Massive fail-safe", () => {
  const ap = fs.readFileSync(new URL("./action-profile.js", import.meta.url), "utf8");
  assert.match(ap, /const massiveCount = isMassive \? massiveSlotCount\(targets\) : 1;/);
  assert.match(ap, /\.\.\.\(t\.shieldedVia \? \{ shieldedVia: t\.shieldedVia \} : \{\}\)/);
  const cm = fs.readFileSync(new URL("./card-mutations.js", import.meta.url), "utf8");
  assert.match(cm, /gmHitOverrides: \{ \[tok\]: true \}/);
  assert.match(cm, /Illusory Shield slot\(s\) dropped/);
  assert.match(cm, /overflowReductionParts: codes\.get/);
  assert.match(cm, /async function deriveFlatReductionParts/);
});

console.log(`${n} passed`);
process.exit(0);
