// AE reaction bridge — which applied AEs inherit a template's reactionConfig (no game needed).
//   node modules/fabula-ultima-companion/scripts/reaction-system/reaction-aeReactionBridge.test.mjs
// Loads the real reaction-aeReactionBridge.js in a vm with minimal Foundry stubs and drives both of its
// hooks (the preCreate fast path and the GM post-create fallback) the way an apply does.
//
// The leak (2026-12-05, found by review): an AE-carried reaction runs with ctx.skill = the item that
// applied the carrier AE; when that reaction applies a status-hub AE (Slow / Dazed / ...: no
// reactionConfig, origin null), skill-effects apply_ae stamps origin = ctx.skill.uuid. The bridge then
// found no same-named template on that item and GREEDILY copied the first reaction-bearing template's
// config onto the status — so the victim's Slow carried Terrifier's "inflict a random status on hit"
// rows and the victim started inflicting statuses too (and it chained).
//   A. leak: a differently named AE whose origin is an item with one reaction template gets NOTHING
//   B. same-named template carrying a reactionConfig: inherited (the normal copy path, unchanged)
//   C. same-named template WITHOUT a reactionConfig beside a reaction sibling: nothing (07-11 fix, unchanged)
//   D. explicit pointer (flags.sourceEffId = the template id): inherited even when renamed / origin is an item
//   E. chain: the victim's status, re-applied by the victim's next hit (origin still the carrier's item), gets nothing
//   F. an AE that already carries its own reactionConfig is left alone
// BRIDGE_SRC=<file> runs the same checks against another copy (the red run: the pre-fix bridge).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(process.env.BRIDGE_SRC || resolve(HERE, "reaction-aeReactionBridge.js"), "utf8");
const NS = "fabula-ultima-companion";
let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ok   " + msg); else { fails++; console.log("  FAIL " + msg); } };

const clone = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)));

function setPath(obj, path, value) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] ??= {}; cur = cur[parts[i]]; }
  cur[parts.at(-1)] = value;
}

// A template AE on an item.
function tmplAE(id, name, reactionConfig) {
  return { id, name, flags: reactionConfig ? { [NS]: { reactionConfig } } : {} };
}
function item(uuid, name, effects, { world = false } = {}) {
  const it = { uuid, id: uuid.split(".").pop(), name, documentName: "Item", effects: { contents: effects } };
  it.parent = world ? null : { documentName: "Actor" };
  for (const e of effects) e.parent = it;
  return it;
}
// The AE being created on an actor (what the hooks receive).
function newAE({ name, origin = null, flags = {} }) {
  const ae = {
    name, origin, flags: clone(flags), parent: { documentName: "Actor" }, setFlagCalls: [],
    updateSource(changes) { for (const [k, v] of Object.entries(changes)) setPath(this, k, v); },
    getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
    async setFlag(scope, key, v) { this.setFlagCalls.push(key); setPath(this, `flags.${scope}.${key}`, v); },
  };
  return ae;
}

function boot({ uuidMap = {}, worldItems = [] }) {
  const hooks = { on: {}, once: {} };
  const resolveUuid = (u) => uuidMap[u] ?? null;
  const ctx = {
    console: { log() {}, debug() {}, warn: (...a) => console.warn(...a) },
    Hooks: {
      on(n, fn) { (hooks.on[n] ??= []).push(fn); },
      once(n, fn) { (hooks.once[n] ??= []).push(fn); },
    },
    game: { ready: true, user: { isGM: true }, items: { contents: worldItems } },
    fromUuidSync: resolveUuid,
    fromUuid: async (u) => resolveUuid(u),
    foundry: { utils: { deepClone: clone } },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: "reaction-aeReactionBridge.js" });
  // Run the creation the way Foundry does: preCreate handlers, then (the doc now exists) create handlers.
  return async function create(ae) {
    for (const fn of hooks.on.preCreateActiveEffect ?? []) fn(ae, {}, {}, "gm");
    for (const fn of hooks.on.createActiveEffect ?? []) await fn(ae, {}, "gm");
    return ae;
  };
}

const RC_TERRIFIER = { reaction_trigger: "hit_by_action", effect_table: { r1: { effect_kind: "apply_ae", effect_label: "random status" } } };
const RC_BOLT = { effect_table: { r1: { effect_kind: "change_damage_element", value: "bolt" } } };

// An enemy's buff skill (embedded on the boss) whose single AE template carries the reaction.
const terrifier = item("Actor.boss.Item.terr", "Terrifier", [tmplAE("tAE", "Terrified Aura", RC_TERRIFIER)]);

console.log("A. leak: differently named hub status, origin = the reaction item");
{
  const create = boot({ uuidMap: { [terrifier.uuid]: terrifier } });
  const slow = await create(newAE({ name: "Slow", origin: terrifier.uuid }));
  ok(!slow.flags?.[NS]?.reactionConfig, "Slow gets no reactionConfig from Terrifier's template");
  ok(slow.setFlagCalls.length === 0, "post-create fallback writes nothing either");
}

console.log("B. same-named template with a reactionConfig");
{
  const create = boot({ uuidMap: { [terrifier.uuid]: terrifier } });
  const aura = await create(newAE({ name: "Terrified Aura", origin: terrifier.uuid }));
  ok(JSON.stringify(aura.flags?.[NS]?.reactionConfig) === JSON.stringify(RC_TERRIFIER), "the same-named copy inherits its template's config");
  ok(aura.flags[NS].reactionConfig !== terrifier.effects.contents[0].flags[NS].reactionConfig, "deep-cloned, not shared");
}

console.log("C. same-named template without a reactionConfig, beside a reaction sibling (Golem Dance)");
{
  const golem = item("Actor.pc.Item.golem", "Golem Dance", [tmplAE("bR", "Bolt Resist", null), tmplAE("bE", "Bolt Element", RC_BOLT)]);
  const create = boot({ uuidMap: { [golem.uuid]: golem } });
  const resist = await create(newAE({ name: "Bolt Resist", origin: golem.uuid }));
  ok(!resist.flags?.[NS]?.reactionConfig, "Bolt Resist stays clean");
  const elem = await create(newAE({ name: "Bolt Element", origin: golem.uuid }));
  ok(JSON.stringify(elem.flags?.[NS]?.reactionConfig) === JSON.stringify(RC_BOLT), "Bolt Element inherits its own config");
}

console.log("D. explicit pointer: flags.sourceEffId names the template");
{
  const accel = item("Item.accel", "Acceleration", [tmplAE("accAE", "Acceleration", RC_BOLT)], { world: true });
  const create = boot({ uuidMap: { [accel.uuid]: accel }, worldItems: [accel] });
  const renamedNoOrigin = await create(newAE({ name: "Accelerated", flags: { [NS]: { sourceEffId: "accAE" } } }));
  ok(JSON.stringify(renamedNoOrigin.flags?.[NS]?.reactionConfig) === JSON.stringify(RC_BOLT), "renamed copy, no origin, sourceEffId -> inherits");
  const renamedWithOrigin = await create(newAE({ name: "Accelerated", origin: accel.uuid, flags: { [NS]: { sourceEffId: "accAE" } } }));
  ok(JSON.stringify(renamedWithOrigin.flags?.[NS]?.reactionConfig) === JSON.stringify(RC_BOLT), "renamed copy, origin = item, sourceEffId -> inherits");
}

console.log("E. chain: the victim's next hit re-applies a status (origin still the carrier's item)");
{
  const create = boot({ uuidMap: { [terrifier.uuid]: terrifier } });
  const hop1 = await create(newAE({ name: "Dazed", origin: terrifier.uuid }));
  ok(!hop1.flags?.[NS]?.reactionConfig, "hop 1: victim's Dazed carries no reaction rows (so the victim has no AE reaction to fire)");
  // Pre-fix, hop 1 carried Terrifier's rows, so the victim's own reaction ran with ctx.skill = Terrifier
  // (directorAppliedBy.skillUuid) and stamped its statuses with origin = Terrifier again.
  const hop2 = await create(newAE({ name: "Weak", origin: terrifier.uuid }));
  ok(!hop2.flags?.[NS]?.reactionConfig, "hop 2: a further status with the same origin carries nothing either");
}

console.log("F. an AE that already carries its own reactionConfig");
{
  const create = boot({ uuidMap: { [terrifier.uuid]: terrifier } });
  const own = { effect_table: { r1: { effect_kind: "heal" } } };
  const ae = await create(newAE({ name: "Something", origin: terrifier.uuid, flags: { [NS]: { reactionConfig: own } } }));
  ok(JSON.stringify(ae.flags[NS].reactionConfig) === JSON.stringify(own), "kept as-is");
  ok(ae.setFlagCalls.length === 0, "no fallback write");
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
