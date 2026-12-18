// effect-damage-preview-rules.js — pure rules for the action card's effect-damage Result (user 2026-12-05).
//
// An action with no Check that deals its damage through `deal_damage` rows (Deva's Rahu's Eclipse: lose 50% of
// current MP, then take Dark damage = 50% of it) used to show only its description: nobody could see what each
// target would take. The card now lists every target with each row's amount, computed against THAT target by the
// same ruleset the hit uses (skill-effects.js ruleDealDamageForVictim). This file holds the parts that need no
// Foundry: which rows run, in what order, how a row changes the target before the next one, and the label.

// Target refs that resolve to the action's own targets (with no Check every target is hit, so both mean "them").
const ACTION_TARGET_REFS = new Set(["action_targets", "hit_action_targets"]);
export const isActionTargetRef = (ref) => ACTION_TARGET_REFS.has(String(ref ?? "").trim().toLowerCase());

const splitSteps = (s) => String(s ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const kindOf = (r) => String(r?.effect_kind ?? "").trim().toLowerCase();

/**
 * The rows an activation runs, in run order: start at `startRef` and expand every `chain` in place (depth-first,
 * the way the executor walks chain_steps). A label seen twice is skipped (no loops). Deleted rows are ignored.
 */
export function walkActivationRows(effectTable, startRef, { maxRows = 64 } = {}) {
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted === true || !r.effect_label) continue;
    if (!byLabel.has(r.effect_label)) byLabel.set(r.effect_label, r);
  }
  const out = [], seen = new Set();
  const visit = (label) => {
    if (out.length >= maxRows || seen.has(label)) return;
    const row = byLabel.get(label);
    if (!row) return;
    seen.add(label);
    if (kindOf(row) === "chain") { for (const s of splitSteps(row.chain_steps)) visit(s); return; }
    out.push(row);
  };
  for (const s of splitSteps(startRef)) visit(s);
  return out;
}

/** The deal_damage rows of an activation that hit the action's targets, in run order. */
export function actionTargetDamageRows(effectTable, startRef) {
  return walkActivationRows(effectTable, startRef).filter((r) => kindOf(r) === "deal_damage" && isActionTargetRef(r.target_ref));
}

/**
 * The target after one row lands: HP rows take `damage` off HP (an Absorb heals instead, capped at max HP); MP rows
 * take `amount` off MP. Both floor at 0. Later rows read these (CUR_HP / CUR_MP), as they do in play.
 */
export function stepState(state, line) {
  const s = { ...state };
  const n = Math.max(0, Math.floor(Number(line?.amount) || 0));
  if (line?.resource === "mp") { s.mp = Math.max(0, (Number(s.mp) || 0) - n); return s; }
  if (line?.affinity === "AB") { s.hp = Math.min(Number(s.maxHp) || Infinity, (Number(s.hp) || 0) + n); return s; }
  s.hp = Math.max(0, (Number(s.hp) || 0) - n);
  return s;
}

const ELEMENT_LABEL = {
  physical: "Physical", air: "Air", bolt: "Bolt", dark: "Dark", earth: "Earth", fire: "Fire", ice: "Ice",
  light: "Light", poison: "Poison", elementless: "", varies: "",
};
export const elementLabel = (el) => {
  const k = String(el ?? "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ELEMENT_LABEL, k) ? ELEMENT_LABEL[k] : (k ? k[0].toUpperCase() + k.slice(1) : "");
};

/**
 * One line's text: "−60 MP", "15 Dark", "Immune", "heals 15". MP loss carries no element (it skips affinity).
 * Returns plain text; the card wraps the number.
 */
export function lineText(line) {
  const n = Math.max(0, Math.floor(Number(line?.amount) || 0));
  // a recovery line (card_fx grant row, e.g. Magichant's Calm verse): "+46 HP" / "+46 MP"
  if (line?.heal) return { num: `+${n}`, unit: line.resource === "mp" ? "MP" : "HP" };
  if (line?.resource === "mp") return { num: `−${n}`, unit: "MP" };
  if (line?.affinity === "IM") return { num: null, unit: "Immune" };
  const el = elementLabel(line?.element);
  if (line?.affinity === "AB") return { num: String(n), unit: el ? `${el} · heals` : "heals" };
  return { num: String(n), unit: el };
}

/** The affinity the row's colour + pill follow: the first HP line's (MP loss has none). */
export function rowAffinity(lines) {
  return (lines ?? []).find((l) => l?.resource !== "mp" && !l?.heal)?.affinity ?? "NE";
}
