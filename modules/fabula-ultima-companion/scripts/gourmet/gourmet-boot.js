/**
 * Gourmet — boot: the state socket on every client, the API, and the "gain ingredients" moments.
 *   - First learn of Cooking (Level Up, character creation, a hand drag): 10 random ingredients, once (decision 3).
 *   - A rest in a settlement (the inn Rest teleports the party into camp; fabula.restPerformed): [SL] ingredients.
 *   - Traveling Cook: after each Travel Roll (oni.travelRoll.completed, on the walking client), [SL × 2] ingredients.
 * Each gain shows a toast on the owning player's screen (gourmet-toast.js).
 * API: FUCompanion.api.gourmet
 */
import * as R from "./gourmet-rules.js";
import * as Store from "./gourmet-store.js";
import { onSkillChange } from "../levelup-system/levelup-hooks.js";
import { installGauge } from "./gourmet-gauge.js";
import { openClassPage } from "./gourmet-classpage.js";
import { installToast, showGainToast } from "./gourmet-toast.js";
import "./gourmet-kitchen-watch.js";   // the other players watch the Kitchen (socket on ready)

const TAG = "[FU Gourmet]";
const isPrimaryGM = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.gourmet = {
    rules: R,
    stateOf: Store.stateOf, skillsOf: Store.skillsOf, isGourmet: Store.isGourmet, capFor: Store.capFor,
    op: Store.op,
    /** GM tool: give ingredients by hand. */
    gain: (actor, n = 1, why = "gm") => Store.op(actor, "gain", { n, why }),
    openClassPage, showGainToast,
    openKitchen: async (actor) => (await import("./gourmet-kitchen.js")).openKitchen({ spec: (await import("./gourmet-cook.js")).kitchenSpec(actor, { conflict: false }) }),
  };
}
Hooks.once("init", () => { registerApi(); installGauge(); installToast(); });

async function startIfNew(actor) {
  if (!actor || actor.type !== "character" || !Store.isGourmet(actor)) return;
  if (Store.stateOf(actor).started) return;
  const res = await Store.op(actor, "start");
  if (res?.ok && !res.skipped) console.log(TAG, `${actor.name}: first ingredients`, res.got);
}

// Level Up (GM side, awaited).
onSkillChange(async ({ actor, key, op, prevLevel }) => {
  if (key === "cooking" && op === "spend" && !prevLevel) await startIfNew(actor);
});
// Character creation / a hand drag: the Cooking item lands on a character.
Hooks.on("createItem", (item) => {
  if (!isPrimaryGM()) return;
  if (Store.skillKeyOf(item?.name) !== "cooking" || String(item.system?.props?.container ?? "").trim()) return;
  startIfNew(item.parent).catch((e) => console.warn(TAG, "first ingredients failed", e));
});

/** Did this rest happen in a settlement? The inn's Rest teleports the party into the camp scene. */
function restedInSettlement() {
  const rp = globalThis.CampSystem?.State?.getReturnPoint?.();
  return rp?.via === "teleport";
}
Hooks.on("fabula.restPerformed", async (actors) => {
  if (!isPrimaryGM() || !restedInSettlement()) return;
  for (const actor of actors ?? []) {
    if (!Store.isGourmet(actor)) continue;
    const n = Store.skillsOf(actor).cooking;
    const res = await Store.op(actor, "gain", { n, why: "rest" });
    if (res?.ok) console.log(TAG, `${actor.name}: rest +${res.got?.length ?? 0}${res.lost ? ` (${res.lost} lost, Pantry full)` : ""}`);
  }
});

// Traveling Cook. The hook fires only on the client that walked (often a player): it asks the GM for each Gourmet in
// the party (the travel op is open to any client; the GM reads the skill itself and counts one per roll).
Hooks.on("oni.travelRoll.completed", async () => {
  try {
    const members = (await globalThis.TravelRoll?.resolvePartyMembers?.()) ?? [];
    for (const actor of members) {
      if (!Store.isGourmet(actor) || !Store.skillsOf(actor).travel) continue;
      const res = await Store.op(actor, "travel", {});
      if (res?.ok) console.log(TAG, `${actor.name}: Traveling Cook +${res.got?.length ?? 0}${res.lost ? ` (${res.lost} lost, Pantry full)` : ""}`);
    }
  } catch (e) { console.warn(TAG, "Traveling Cook gain failed", e); }
});
