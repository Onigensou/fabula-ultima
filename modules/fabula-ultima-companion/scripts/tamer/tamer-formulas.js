/**
 * Tamer formula identifiers (skill-formulas.js buildSkillResolver → tamerFormula). Static import: light, no Foundry at load.
 *   TAMER_STOCK         creatures in the stock (an elite counts once)
 *   TAMER_STOCK_READY   creatures not spent this scene (Interceptor / All-Out / creature attacks can use them)
 *   TAMER_ATTITUDES     All-Out Attack accuracy: different attitudes among the ready creatures (tm-spent)
 *   TAMER_ATTITUDE_MAX  the largest same-attitude group among the ready creatures (All-Out damage = 2 × this)
 *   TAMER_INTERCEPT     Interceptor's reduction for the incoming hit (payload element): SL × 4, × 2 when the guard resists it
 *   TAMER_TALK_LIVE     1 while any Tamer in this battle has talks running (Help Negotiate's gate)
 *   TAMER_FUSE_READY    1 when Rapid Hybridization can fuse (two ready creatures)
 */
import * as R from "./tamer-rules.js";
import { skillLevelOf } from "../shared/skill-level.js";

const MOD = "fabula-ultima-companion";
const director = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
export const sceneKeyNow = () => { const d = director(); return d ? `combat:${d.dCombat?.id ?? d.id ?? "live"}` : `scene:${globalThis.canvas?.scene?.id ?? "none"}`; };
const stockOf = (actor) => { const s = actor?.flags?.[MOD]?.tamerStock; return Array.isArray(s?.creatures) ? s.creatures : []; };
export const readyCreatures = (actor) => R.countable(stockOf(actor), sceneKeyNow());
const slOf = (actor, name) => { const it = (actor?.items?.contents ?? []).find((i) => i.name === name && !i.flags?.[MOD]?.tamerAttack); return it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0; };

/** Interceptor's guard for an incoming element: the ready creature that resists it (× 2) first, else the player's Guard pick,
 *  else the first ready one. → creature | null */
export function guardFor(actor, element) {
  const ready = readyCreatures(actor); if (!ready.length) return null;
  const el = R.normElement(element);
  const rs = ready.find((c) => el && c.rs === el);
  if (rs) return rs;
  const g = actor?.flags?.[MOD]?.tamerStock?.guard;
  return ready.find((c) => c.key === g) ?? ready[0];
}
export const incomingElement = (payload) => payload?.element ?? payload?.damageType ?? null;
/** Interceptor: the amount fixed when the guard was spent (the chain's adjust_damage may read the formula after the spend) */
export const RECENT_INTERCEPT = new Map();   // actorUuid → { amount, at }

export function tamerFormula(name, actor, payload) {
  try {
    switch (name) {
      case "TAMER_STOCK": return stockOf(actor).length;
      case "TAMER_STOCK_READY": return readyCreatures(actor).length;
      case "TAMER_ATTITUDES": return R.attitudesCount(stockOf(actor), sceneKeyNow());
      case "TAMER_ATTITUDE_MAX": return R.attitudeMax(stockOf(actor), sceneKeyNow());
      case "TAMER_INTERCEPT": { const r = RECENT_INTERCEPT.get(actor?.uuid); if (r && Date.now() - r.at < 20000) return r.amount;
        const el = incomingElement(payload), g = guardFor(actor, el); return g ? R.interceptAmount(slOf(actor, "Interceptor"), g, el) : 0; }
      case "TAMER_FUSE_READY": return readyCreatures(actor).length >= 2 ? 1 : 0;
      case "TAMER_NEGOTIATE": return slOf(actor, "Negotiate");
      case "TAMER_UNLEASH": return slOf(actor, "Unleash");
      case "TAMER_TALK_LIVE": {
        const list = director()?.dCombat?.combatants ?? [];
        return list.some((c) => c?.actorDoc?.flags?.[MOD]?.tamerStock?.talk) ? 1 : 0;
      }
    }
  } catch (e) { console.warn("[FU Tamer] formula", name, e); }
  return 0;
}
export const TAMER_IDS = Object.freeze(["TAMER_STOCK", "TAMER_STOCK_READY", "TAMER_ATTITUDES", "TAMER_ATTITUDE_MAX", "TAMER_INTERCEPT", "TAMER_FUSE_READY", "TAMER_TALK_LIVE", "TAMER_NEGOTIATE", "TAMER_UNLEASH"]);
