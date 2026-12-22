/**
 * Tailor (custom class) — boot: API + GM hooks (Model link ends on rest; Extra Spindle copies end with their original).
 * API: FUCompanion.api.tailor { rules, modelOf, setModel(tailor, model), clearModel(tailor) }
 * Bond aura on the battle board (tailor-bond-aura.js, every client): installed on ready.
 * Hooks fired: "fuTailorModel" { tailorUuid, modelUuid, oldUuid } after a Model pick.
 */
import * as R from "./tailor-rules.js";
import { installTailorBond } from "./tailor-bond-aura.js";

const TAG = "[FU Tailor]";
const B = () => import("./tailor-battle.js");

Hooks.once("init", () => {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.tailor = {
    rules: R, modelOf: (a) => R.modelOf(a), riderParts: (a) => R.riderParts(a), styleOf: (a) => R.styleOf(a),
    setModel: async (t, m) => (await B()).setModel(t, m), clearModel: async (t) => (await B()).clearModel(t),
  };
});
Hooks.once("ready", () => { try { installTailorBond(); } catch (e) { console.warn(TAG, "bond aura install", e); } });
Hooks.once("ready", () => { B().then((m) => m.installTailorHooks()).catch((e) => console.warn(TAG, "hooks", e)); });
