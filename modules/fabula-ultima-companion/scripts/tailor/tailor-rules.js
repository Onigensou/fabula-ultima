/**
 * Tailor (custom class) — shared rules. Static import, no Foundry at load (skill-formulas imports tailorFormula).
 * Plan: class-design/tailor (approved 2026-12-18, review rmxsm5yh8).
 *
 * The Model link lives on two AEs (the Pilot sync pattern):
 *   "Model"  on the ally      flags.tailorModel = { tailorUuid }   (directorPermanent + crossScene: survives battles and saves)
 *   "Tailor" on the Tailor    flags.tailorModel = { modelUuid }    (same lifetime)
 * plus the Tailor's actor flag tailor = { modelUuid } for the Party Menu. Both AEs carry the class's reaction rows.
 * The mark: "Measured" on the last enemy that damaged the Tailor or the Model, flags.tailorMark = { tailorUuid }, battle-scoped.
 *
 * Formula identifiers (skill-formulas.js → tailorFormula):
 *   TAILOR_RIDER           extra damage vs the payload subject when it wears THIS link's Measured mark (0 otherwise):
 *                          Taking Measurement SL + bond toward the Model + Our Bond SL + level line (Lv 20/30/40/50 → 2/3/4/5)
 *   TAILOR_LINKED_SUBJECT  1 when the payload subject is the resolver Tailor or its Model, hit by an enemy
 *   TAILOR_PAIR_TARGETED   1 when the action targets both the Tailor and its Model
 *   TAILOR_STYLE           Looking Fabulous!'s Style: equipped gear rarity (Uncommon 1, Rare 2, Legendary 3)
 *   TAILOR_FAB             Looking Fabulous! bonus for the resolver (its own or its Tailor's): floor(Style / 3), max SL
 */
import { skillLevelOf } from "../shared/skill-level.js";
import { bondsOf, bondNorm } from "../party-menu/party-menu-bond-data.js";

export const MOD = "fabula-ultima-companion";
export const NAMES = { model: "Model", tailor: "Tailor", measured: "Measured" };
export const SKILLS = {
  measure: "Taking Measurement", shared: "Shared Attribution", bond: "Our Bond Is Unbreakable", fab: "Looking Fabulous!",
  made: "Tailor-Made", puppet: "Dance of the Marionette", downsize: "Down to Size", spindle: "Extra Spindle",
};
export const RARITY_STYLE = { common: 0, uncommon: 1, rare: 2, legendary: 3 };

const items = (a) => a?.items?.contents ?? (Array.isArray(a?.items) ? a.items : []);
export function skillItem(actor, name) {
  return items(actor).find((i) => i?.name === name && !i?.system?.props?.container && i?.type !== "gear") ?? null;
}
export function slOf(actor, name) {
  const it = skillItem(actor, name);
  return it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
}
export const isTailor = (a) => slOf(a, SKILLS.measure) > 0;
/** Can this actor be a Model? House rule 2026-12-22 (user): Player Characters only, never a summon, companion,
 *  guest, Marionette or object. Same markers as the BD's IS_PLAYER_CHARACTER (the skill's target_eligibility). */
export function isModelPick(a) {
  if (!a || a.type !== "character") return false;
  const sp = a.system?.props ?? {};
  if (String(sp.npc_rank ?? "").trim() || String(sp.species ?? "").trim()) return false;
  const f = a.flags?.[MOD] ?? {}, tf = a.token?.flags?.[MOD] ?? {};
  if (f.bdGuest || f.bdObject || f.conflictObject || f.isPersistentSummon || f.tailorMarionette) return false;
  if (tf.isSummon || tf.isPhantasm || tf.summonedBy || sp.isSummon === true || sp.isSummon === "true") return false;
  return true;
}

const sync = (uuid) => { if (!uuid) return null; try { return globalThis.fromUuidSync?.(uuid) ?? null; } catch { return null; } };
const effects = (a) => a?.effects?.contents ?? (Array.isArray(a?.effects) ? a.effects : []);
const flagOf = (e, k) => e?.flags?.[MOD]?.[k] ?? null;

/** The Tailor's Model (actor) or null. */
export function modelOf(tailor) {
  const ae = effects(tailor).find((e) => e.name === NAMES.tailor && flagOf(e, "tailorModel")?.modelUuid);
  const m = sync(ae ? flagOf(ae, "tailorModel").modelUuid : tailor?.flags?.[MOD]?.tailor?.modelUuid);
  return m && m.uuid !== tailor?.uuid ? m : null;
}
/** The Tailor whose Model this actor is, or null. */
export function tailorOf(model) {
  const ae = effects(model).find((e) => e.name === NAMES.model && flagOf(e, "tailorModel")?.tailorUuid);
  return ae ? sync(flagOf(ae, "tailorModel").tailorUuid) : null;
}
/** The Tailor this actor plays for: itself (a Tailor with a Model) or the Tailor of its Model link. */
export function linkedTailor(actor) {
  if (!actor) return null;
  if (isTailor(actor) && modelOf(actor)) return actor;
  return tailorOf(actor);
}

export function bondToward(from, to) {
  if (!from || !to) return 0;
  try {
    const k = bondNorm(to.name);
    return bondsOf(from).filter((b) => bondNorm(b.name) === k).reduce((m, b) => Math.max(m, b.strength), 0);
  } catch { return 0; }
}
export const levelLine = (lv) => (Number(lv) >= 20 ? Math.min(5, Math.floor(Number(lv) / 10)) : 0);
export const levelOf = (a) => Number(a?.system?.props?.level ?? 0) || 0;

/** The bond the Tailor's skills read: bond toward the Model + Our Bond Is Unbreakable SL. */
export function modelBond(tailor, model = modelOf(tailor)) {
  return model ? bondToward(tailor, model) + slOf(tailor, SKILLS.bond) : 0;
}
/** Taking Measurement's extra damage for this Tailor (SL + bond + Our Bond + level line). */
export function riderOf(tailor) {
  const sl = slOf(tailor, SKILLS.measure);
  if (!sl) return 0;
  return sl + modelBond(tailor) + levelLine(levelOf(tailor));
}
export function riderParts(tailor) {
  const model = modelOf(tailor);
  return { sl: slOf(tailor, SKILLS.measure), bond: model ? bondToward(tailor, model) : 0, ourBond: slOf(tailor, SKILLS.bond),
    level: levelLine(levelOf(tailor)), total: riderOf(tailor) };
}
/** The Measured AE on `subject` that belongs to this Tailor. */
export function measuredBy(subject, tailor) {
  if (!subject || !tailor) return null;
  return effects(subject).find((e) => e.name === NAMES.measured && flagOf(e, "tailorMark")?.tailorUuid === tailor.uuid) ?? null;
}

// ── Looking Fabulous!
export function equippedGear(actor) {
  return items(actor).filter((i) => i?.system?.props?.isEquipped === true
    && ["weapon", "armor", "shield", "accessory"].includes(String(i.system.props.item_type ?? "").toLowerCase()));
}
export const rarityStyle = (item) => RARITY_STYLE[String(item?.system?.props?.item_rarity ?? "").trim().toLowerCase()] ?? 0;
export const styleOf = (actor) => equippedGear(actor).reduce((s, i) => s + rarityStyle(i), 0);
/** The Looking Fabulous! bonus: floor(Style / 3), at most SL. The Model reads its Tailor's skill and Style. */
export function fabOf(actor) {
  const t = slOf(actor, SKILLS.fab) ? actor : tailorOf(actor);
  const sl = slOf(t, SKILLS.fab);
  return sl ? Math.min(sl, Math.floor(styleOf(t) / 3)) : 0;
}

// ── sides (token disposition; an NPC without a token counts as hostile)
function dispOf(actorUuid) {
  const a = sync(actorUuid);
  const tok = a?.token ?? a?.getActiveTokens?.()?.[0]?.document ?? null;
  return Number(tok?.disposition ?? (a?.type === "character" ? 1 : -1));
}
export const hostileTo = (aUuid, bUuid) => { const x = dispOf(aUuid), y = dispOf(bUuid); return x !== y && x !== 0 && y !== 0; };

const subjectOf = (payload) => sync(payload?.subjectActorUuid ?? payload?.sourceActorUuid ?? null);

export function tailorFormula(name, actor, payload) {
  try {
    switch (name) {
      case "TAILOR_RIDER": {
        const t = linkedTailor(actor), s = subjectOf(payload);
        if (!t || !s || s.uuid === actor?.uuid) return 0;
        return measuredBy(s, t) ? riderOf(t) : 0;
      }
      case "TAILOR_LINKED_SUBJECT": {
        if (!isTailor(actor)) return 0;
        const m = modelOf(actor), s = subjectOf(payload);
        if (!m || !s || (s.uuid !== actor.uuid && s.uuid !== m.uuid)) return 0;
        const atk = payload?.attackerActorUuid ?? payload?.causeActorUuid ?? null;
        return atk && hostileTo(atk, s.uuid) ? 1 : 0;
      }
      case "TAILOR_PAIR_TARGETED": {
        const m = modelOf(actor); if (!m) return 0;
        const toks = new Set(payload?.targetTokenUuids ?? []);
        const has = (a) => (a?.getActiveTokens?.() ?? []).some((t) => toks.has(t.document?.uuid ?? t.uuid))
          || (payload?.targetActorUuids ?? []).includes(a?.uuid);
        return has(actor) && has(m) ? 1 : 0;
      }
      case "TAILOR_MODEL_IP": return Number(modelOf(actor)?.system?.props?.current_ip) || 0;
      case "TAILOR_SUBJECT_IS_MODEL": { const m = modelOf(actor), s = subjectOf(payload); return m && s && s.uuid === m.uuid ? 1 : 0; }
      case "TAILOR_STYLE": return styleOf(actor);
      case "TAILOR_FAB": return fabOf(actor);
      default: return 0;
    }
  } catch { return 0; }
}
