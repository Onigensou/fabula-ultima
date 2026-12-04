// ============================================================================
// Status classifier — tier and cue harness.
//
//     node scripts/battle-director/status-classifier.test.mjs
//
// Every battle surface (token icons, HUD pips, NPC strip, cues, pop text)
// trusts this one answer. A wrong tier hides a debuff from the player or puts
// a meal on an enemy's feet, and nothing at the table reports it.
// ============================================================================
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { classifyEffect, cueOf, conditionOf, baseSlug, isNpcActor, isStatusTier, shownMarkTone, TIER } from "./status-classifier.js";

// CONFIG.statusEffects-like: opaque ids mapped to names, as in the live world.
const CFG = [
  { id: "cDgbFRi9TA68TvYr", name: "Burn" },
  { id: "x1", name: "Paralyze" },
  { id: "x2", name: "Hidden" },
  { id: "guard", name: "Guard" },
  { id: "permanent", name: "Permanent" },
];
const fx = (o) => ({ name: "", statuses: [], changes: [], duration: {}, system: { tags: [] }, flags: {}, ...o });
const cls = (o) => classifyEffect(fx(o), CFG);

let n = 0;
const t = (name, fn) => { fn(); n++; };

t("conditions are debuffs by name, by status id, and by alias", () => {
  assert.equal(cls({ name: "Burn" }), TIER.DEBUFF);
  assert.equal(cls({ name: "Something", statuses: ["cDgbFRi9TA68TvYr"] }), TIER.DEBUFF);
  assert.equal(cls({ name: "Paralyzed", statuses: ["x1"] }), TIER.DEBUFF);
  assert.equal(conditionOf(fx({ name: "Charmed" }), CFG), "charm");
  assert.equal(cls({ name: "Provoked (Capote)" }), TIER.DEBUFF);
});

t("tags win over everything below them", () => {
  assert.equal(cls({ name: "Breach (Exposed)", system: { tags: ["debuff"] } }), TIER.DEBUFF);
  assert.equal(cls({ name: "Mercy", system: { tags: ["buff", "dispellable"] } }), TIER.BUFF);
  assert.equal(cls({ name: "Brainwave Clock", system: { tags: ["resource"] } }), TIER.RESOURCE);
  assert.equal(cls({ name: "Burn", system: { tags: ["hidden"] } }), TIER.HIDDEN);
  assert.equal(cls({ name: "Burn", flags: { "fabula-ultima-companion": { hidden: true } } }), TIER.HIDDEN);
});

t("ready = tag or a name ending in Ready", () => {
  assert.equal(cls({ name: "Emergency Item Ready" }), TIER.READY);
  assert.equal(cls({ name: "Heart of Darkness Ready" }), TIER.READY);
  assert.equal(cls({ name: "Protect", system: { tags: ["ready"] } }), TIER.READY);
  assert.equal(cls({ name: "Already Gone" }), TIER.MARKER);     // "ready" must be the last word
});

t("guard is a buff; food and camp results are markers", () => {
  assert.equal(cls({ name: "Guard", statuses: ["guard"], duration: { rounds: 1 } }), TIER.BUFF);
  assert.equal(cls({ name: "Hearty Hot-Pot", system: { tags: ["food"] } }), TIER.MARKER);
  assert.equal(cls({ name: "Cartography" }), TIER.MARKER);
  assert.equal(cls({ name: "Cartography", statuses: ["permanent"] }), TIER.MARKER);
});

t("tactical states: dispellable spells and Flying/Hidden are buffs, Crisis a debuff, KO never a pip", () => {
  assert.equal(cls({ name: "Elemental Weapon (Fire)", system: { tags: ["dispellable"] } }), TIER.BUFF);
  assert.equal(cls({ name: "Flying" }), TIER.BUFF);
  assert.equal(cls({ name: "Hidden", statuses: ["x2"] }), TIER.BUFF);
  assert.equal(cls({ name: "Crisis" }), TIER.DEBUFF);
  assert.equal(cls({ name: "KO" }), TIER.HIDDEN);
});

t("untagged timed effects take the sign of their changes", () => {
  assert.equal(cls({ name: "Odd Curse", duration: { rounds: 2 }, changes: [{ value: "-2" }] }), TIER.DEBUFF);
  assert.equal(cls({ name: "Odd Boon", duration: { rounds: 2 }, changes: [{ value: "3" }] }), TIER.BUFF);
  assert.equal(cls({ name: "Odd Flag", duration: { turns: 1 } }), TIER.BUFF);
});

t("cues: only the registered statuses draw on the token", () => {
  assert.equal(cueOf(fx({ name: "Burn" }), CFG), "burn");
  assert.equal(cueOf(fx({ name: "Envenomed" }), CFG), "poison");
  assert.equal(cueOf(fx({ name: "x", statuses: ["x1"] }), CFG), "paralyze");
  assert.equal(cueOf(fx({ name: "Provoked (Thread the Horns)" }), CFG), "provoked");
  assert.equal(cueOf(fx({ name: "Berserk" }), CFG), "berserk");   // red rage aura since 2026-11-16
  assert.equal(cueOf(fx({ name: "Slow" }), CFG), null);
  assert.equal(cueOf(fx({ name: "Armor Break" }), CFG), "armorbreak");
  assert.equal(cueOf(fx({ name: "Magic Break" }), CFG), "magicbreak");
  assert.equal(cueOf(fx({ name: "Break" }), CFG), null);
  assert.equal(cueOf(fx({ name: "Crippled", statuses: ["crippled"] }), CFG), "armorbreak");
});

t("baseSlug strips the parenthesised source and maps aliases", () => {
  assert.equal(baseSlug("Provoked (Capote)"), "provoked");
  assert.equal(baseSlug("Paralyze"), "paralyzed");
  assert.equal(baseSlug("  Cursed "), "curse");
});

t("NPC = npc_rank OR species; a PC has neither", () => {
  assert.equal(isNpcActor({ system: { props: { npc_rank: "soldier" } } }), true);
  assert.equal(isNpcActor({ system: { props: { npc_rank: "", species: "Humanoid" } } }), true);
  assert.equal(isNpcActor({ system: { props: { npc_rank: "", species: "" } } }), false);
  assert.equal(isNpcActor({}), false);
});

// ── showAsStatus: a mark drawn like a status, never a real buff/debuff ───────
// The three Wailing Breath marks ("Breath Target", "Soul Inhaled", "Wailing
// Inhale") carry no changes / statuses / tags / duration, so without the flag
// they are MARKERs: never on an NPC strip, never popped. With it they are drawn,
// and every cleanse / counter still ignores them.
const NS = "fabula-ultima-companion";
const mark = (flag, extra = {}) => fx({
  name: "Breath Target", flags: { [NS]: { lifetimeMode: "round_end", endsOnCutRound: true, ...(flag === undefined ? {} : { showAsStatus: flag }) } }, ...extra,
});

t("showAsStatus: flagged mark is drawn (threat = debuff colour, boon = buff colour)", () => {
  assert.equal(classifyEffect(mark("threat"), CFG), TIER.DEBUFF);
  assert.equal(classifyEffect(mark(true), CFG), TIER.DEBUFF);
  assert.equal(classifyEffect(mark("boon"), CFG), TIER.BUFF);
  assert.equal(classifyEffect(mark("Boon "), CFG), TIER.BUFF);
  assert.equal(shownMarkTone(mark("threat")), "threat");
  assert.equal(shownMarkTone(mark("boon")), "boon");
  assert.equal(isStatusTier(classifyEffect(mark("threat"), CFG)), true);
});

t("showAsStatus: unflagged / switched-off marker is unchanged", () => {
  assert.equal(classifyEffect(mark(undefined), CFG), TIER.MARKER);
  assert.equal(classifyEffect(mark(false), CFG), TIER.MARKER);
  assert.equal(classifyEffect(mark(""), CFG), TIER.MARKER);
  assert.equal(shownMarkTone(mark(undefined)), null);
  // the other existing tiers do not move because a sibling key exists in the flags
  assert.equal(cls({ name: "Cartography", flags: { [NS]: { lifetimeMode: "round_end" } } }), TIER.MARKER);
  assert.equal(cls({ name: "Burn" }), TIER.DEBUFF);
});

t("showAsStatus: hidden / resource still win", () => {
  assert.equal(classifyEffect(mark("threat", { flags: { [NS]: { showAsStatus: "threat", hidden: true } } }), CFG), TIER.HIDDEN);
  assert.equal(classifyEffect(mark("threat", { system: { tags: ["resource"] } }), CFG), TIER.RESOURCE);
});

// The REAL predicates the cleanses and counters use (none of them reads the tier).
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "skill-effects.js"), "utf8");
const isBuffOrDebuffSrc = src.match(/export function isBuffOrDebuffAE\(eff\) \{[\s\S]*?\r?\n\}\r?\n/)?.[0];
assert.ok(isBuffOrDebuffSrc, "isBuffOrDebuffAE not found in skill-effects.js (moved? update this test)");
const isBuffOrDebuffAE = new Function("FLAG_NS", `${isBuffOrDebuffSrc.replace("export ", "")}; return isBuffOrDebuffAE;`)(NS);
const { isDebuffEffect } = await import("../healing-system/healing-cleanse.js");
const { countDebuffs } = await import("../shared/identifier-registry.js");

// The Active Effect Manager's category guess (its last resort greps the flags JSON).
function loadAemInferCategory() {
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Hooks: { once() {}, on() {} }, game: { modules: { get: () => null } },
    foundry: { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o) } },
    CONFIG: { statusEffects: [] }, setTimeout, clearTimeout,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(here, "../active-effect-manager/ActiveEffectManager-registry.js"), "utf8"), ctx);
  return ctx.FUCompanion?.api?.activeEffectRegistry?._internal?.inferCategory ?? null;
}
const inferCategory = loadAemInferCategory();

t("showAsStatus: flagged marks are not cleansable and not counted", () => {
  for (const tone of ["threat", "boon", true]) {
    for (const name of ["Breath Target", "Soul Inhaled", "Wailing Inhale"]) {
      const e = mark(tone, { name, disabled: false });
      assert.equal(isBuffOrDebuffAE(e), false, `${name}/${tone}: Cleanse / Dispel / on-KO cleanse would take it`);
      assert.equal(isDebuffEffect(e), false, `${name}/${tone}: the Healing menu's Cleanse would take it`);
      assert.equal(countDebuffs({ effects: [e] }), 0, `${name}/${tone}: STATUS_COUNT would count it`);
      if (inferCategory) assert.equal(String(inferCategory(e)).toLowerCase(), "other", `${name}/${tone}: AEM guesses ${inferCategory(e)}`);
    }
  }
  // control: the same predicates DO see a tagged debuff (the rig can fail)
  const burn = fx({ name: "Burn", system: { tags: ["debuff"] } });
  assert.equal(isBuffOrDebuffAE(burn), true);
  assert.equal(isDebuffEffect(burn), true);
  assert.equal(countDebuffs({ effects: [burn] }), 1);
  assert.ok(inferCategory, "AEM registry inferCategory did not load in the vm");
  assert.equal(String(inferCategory(burn)).toLowerCase(), "debuff");
});

console.log(`status-classifier: ${n} groups passed`);
