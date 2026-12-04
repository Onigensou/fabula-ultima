// ============================================================================
// reaction-config-lint — target_ref sugar ("a|b" fallback, "a,b" union).
//
//     node scripts/lint/reaction-config-lint.test.mjs
//
// The resolver (battle-director/skill-targeting.js resolveTargetRef) accepts
// "a|b" (a, or b when a yields nobody) and "a,b" (union). The lint used to look
// the WHOLE string up as one effect_label, so Wailing Inhale's
// `target_ref: "wi_owner|wi_fallback"` read as TARGET_REF_UNRESOLVED. Each
// alternative / member is now checked on its own, and a bad one still fires.
// ============================================================================
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = {
  console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
  Hooks: { once() {}, on() {} }, game: { items: { contents: [] }, actors: { contents: [] }, user: { isGM: false } },
  ui: {}, CONFIG: {}, foundry: { utils: {} }, setTimeout, clearTimeout,
};
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(here, "reaction-config-lint.js"), "utf8"), ctx);
const lintOneItem = ctx.FUCompanion?.api?.lint?.lintOneItem;
assert.equal(typeof lintOneItem, "function", "lintOneItem not exposed");

// Wailing Inhale's real rows (the author script's WI_EFFECT_TABLE), wired as a reaction so the lint walks the table.
const tableWith = (breathRef, { fallbackKind = "targeting" } = {}) => ({
  "0": { effect_kind: "chain", effect_label: "wi_root", chain_steps: "wi_breath, wi_frag, wi_self" },
  "1": { effect_kind: "apply_ae", effect_label: "wi_breath", target_ref: breathRef, ae_template_ref: "Breath Target", ae_duplicate_mode: "replace" },
  "2": { effect_kind: "apply_ae", effect_label: "wi_frag", target_ref: "action_targets", ae_template_ref: "Soul Inhaled", ae_duplicate_mode: "replace" },
  "3": { effect_kind: "apply_ae", effect_label: "wi_self", target_ref: "self", ae_template_ref: "Wailing Inhale", ae_duplicate_mode: "replace" },
  "4": { effect_kind: "targeting", effect_label: "wi_owner", candidate_source: "action_target_owners", mode: "all", auto_target: "skip", target_filter: "CUR_HP > 0" },
  "5": fallbackKind === "targeting"
    ? { effect_kind: "targeting", effect_label: "wi_fallback", candidate_source: "combat", category: "enemy", mode: "exact", count: "1", target_sort: "highest_hp", auto_target: "skip" }
    : { effect_kind: fallbackKind, effect_label: "wi_fallback", target_ref: "self", ae_template_ref: "X" },
});
const item = (effect_table) => ({
  name: "Wailing Inhale", uuid: "Item.test", type: "equippableItem",
  system: { props: {
    isReaction: true,
    reaction_config_table: { "0": { reaction_trigger: "creature_deals_damage", reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: "wi_root" } },
    effect_table,
  } },
  effects: [],
});
// Array.from: the lint runs in a vm realm, and deepStrictEqual compares prototypes.
const refIssues = (t) => Array.from(lintOneItem(item(t))).filter((i) => /^TARGET_REF_/.test(i.code)).map((i) => `${i.code}: ${i.message}`);

let n = 0;
const t = (name, fn) => { fn(); n++; };

t("a|b: both alternatives are targeting rows -> no finding", () => {
  assert.deepEqual(refIssues(tableWith("wi_owner|wi_fallback")), []);
  assert.deepEqual(refIssues(tableWith(" wi_owner | wi_fallback ")), []);
});

t("a,b union and a reserved word inside the sugar -> no finding", () => {
  assert.deepEqual(refIssues(tableWith("wi_owner,wi_fallback")), []);
  assert.deepEqual(refIssues(tableWith("wi_owner|self")), []);
  assert.deepEqual(refIssues(tableWith("wi_owner,action_targets|wi_fallback")), []);
});

t("a bad alternative still fires, naming the alternative", () => {
  const r = refIssues(tableWith("wi_owner|wi_nope"));
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.match(r[0], /^TARGET_REF_UNRESOLVED: target_ref "wi_nope" \(in "wi_owner\|wi_nope"\)/);
  assert.equal(refIssues(tableWith("nope_a|nope_b")).length, 2);
  assert.equal(refIssues(tableWith("wi_owner,nope")).length, 1);
});

t("an alternative that is not a targeting row fires TARGET_REF_NOT_TARGETING", () => {
  const r = refIssues(tableWith("wi_owner|wi_fallback", { fallbackKind: "apply_ae" }));
  assert.ok(r.some((x) => /^TARGET_REF_NOT_TARGETING: target_ref "wi_fallback"/.test(x)), JSON.stringify(r));
});

t("plain refs unchanged: a single good label passes, a single bad one fires", () => {
  assert.deepEqual(refIssues(tableWith("wi_owner")), []);
  const r = refIssues(tableWith("wi_missing"));
  assert.equal(r.length, 1);
  assert.match(r[0], /^TARGET_REF_UNRESOLVED: target_ref "wi_missing" doesn't match/);
});

console.log(`reaction-config-lint: ${n} groups passed`);
