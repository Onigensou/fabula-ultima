/**
 * Hexer (Dark Fantasy Atlas): pure rules, no Foundry access. Unit tests: hexer-rules.test.mjs.
 *
 *  - Encroaching Hex burst: the variant the burst take reads (hexer-anim.js "hx_hexburst:h..:mp..:a..").
 *  - Deteriorate keep-one: which of the statuses a marked creature is about to recover from the Hexer may keep.
 */

export const DET_MARK_STATUS = "fud-deteriorate";
export const DET_MARK_NAME = "Deteriorate";
const NS = "fabula-ultima-companion";

/** The burst variant + the take's target list.
 *  hits: [{ tokenUuid, el: "d"|"p" }] in pick order; casterTokenUuid = the Hexer's token (a hit on her = index "c").
 *  → { variant, targetTokenUuids } — targetTokenUuids holds every non-caster target once, in first-hit order. */
export function hexBurstPlan(hits, { casterTokenUuid = null, mp = 0, amount = 0 } = {}) {
  const targets = [];
  let h = "";
  for (const hit of hits ?? []) {
    const el = hit?.el === "p" ? "p" : "d";
    const u = hit?.tokenUuid ?? null;
    if (!u) continue;
    if (casterTokenUuid && u === casterTokenUuid) { h += "c" + el; continue; }
    let i = targets.indexOf(u);
    if (i < 0) { targets.push(u); i = targets.length - 1; }
    if (i > 9) continue;   // the take's index is one digit; four charges never get here
    h += String(i) + el;
  }
  const parts = ["hx_hexburst"];
  if (h) parts.push("h" + h);
  if (mp > 0) parts.push("mp" + Math.round(mp));
  if (amount > 0) parts.push("a" + Math.round(amount));
  return { variant: parts.join(":"), targetTokenUuids: targets };
}

/** Is this AE a Deteriorate mark? */
export function isDetMark(eff) {
  if (!eff) return false;
  const st = eff.statuses instanceof Set ? [...eff.statuses] : Array.isArray(eff.statuses) ? eff.statuses : [];
  if (st.includes(DET_MARK_STATUS)) return true;
  return eff.name === DET_MARK_NAME && !!eff.flags?.[NS]?.retainOnRecovery;
}

/** A status the creature can "recover from": a debuff-tagged status AE (the house meaning of "status effect"). */
export function isRecoverableStatus(eff) {
  if (!eff || isDetMark(eff)) return false;
  const tags = Array.isArray(eff.system?.tags) ? eff.system.tags.map((t) => String(t).trim().toLowerCase()) : [];
  return tags.includes("debuff");
}

/** Battle states where a recovery is a real recovery (not the battle being torn down). */
const LIVE_STATES = new Set(["ROUND_START", "TURN_START", "DECLARE", "TARGET", "COMPUTE", "CONFIRM", "ANIMATION", "RESOLVE",
  "REACTION_WINDOW", "OPPORTUNITY_WINDOW", "CLEANUP", "TURN_END", "ROUND_END", "STANDALONE_REACTION_WINDOW", "FREE_ACTION_WINDOW"]);
export function isLiveBattleState(state) { return LIVE_STATES.has(String(state ?? "")); }

/**
 * Should this delete be held back for Deteriorate?
 * effects = the actor's AEs now; deleting = the ids in THIS delete call; eff = the AE whose delete is checked.
 * → the mark AE (hold) or null (let it go).
 * Not held: the mark itself, a non-status, a batch that also deletes the mark (scene / battle clean-up), a fallen creature.
 */
export function detHoldFor({ effects, deletingIds, eff, hp = 1 }) {
  if (!isRecoverableStatus(eff)) return null;
  if (!(Number(hp) > 0)) return null;
  const del = new Set(deletingIds ?? []);
  const marks = (effects ?? []).filter((e) => isDetMark(e) && !del.has(e.id ?? e._id));
  if (!marks.length) return null;
  // a batch carrying any mark of this creature is a clean-up, not a recovery
  if ((effects ?? []).some((e) => isDetMark(e) && del.has(e.id ?? e._id))) return null;
  return marks[0];
}

/** The keep choices: one per status name (two Weak AEs are one choice), in the order they were deleted. */
export function detChoices(effs) {
  const seen = new Set(), out = [];
  for (const e of effs ?? []) {
    const k = String(e?.name ?? "").toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push({ id: e.id ?? e._id, name: e.name, img: e.img ?? null });
  }
  return out;
}
