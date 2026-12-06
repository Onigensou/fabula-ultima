// ───────────────────────────────────────────────────────────────────────────
// formula-audit — "does every authored gate formula actually MEAN anything?"
//
// Why this exists.
//
// Gate formulas (`availability_formula`, `target_eligibility`, `condition_formula`,
// `target_filter`, `focus_max_formula`) are free text on the sheet with no
// validation, and the evaluator fails SILENTLY in two opposite directions:
//
//   • Unparseable text — `evaluateFormula` catches internally and returns the
//     CALLER's fallback. skill-picker.js passes `1`, so a GM who types
//     "When you have a Minion" gets NO GATE AT ALL. That is exactly the
//     silent-permissive end-state the declared-props work existed to prevent.
//
//   • A typo'd identifier — `OWN_PERSISTANT_SUMMON_COUNT` — resolves to null and
//     folds to 0, so `>= 1` is falsy and the skill is PERMANENTLY greyed out,
//     displaying its authored player-facing reason. The player reads "You have no
//     Minion to destroy" while standing next to their Minion. Nothing warns.
//
// The second is worse than a crash: it is indistinguishable from correct
// behaviour. Neither shows up in the sheet, the console, or the picker.
//
// The vocabulary is statically enumerable — the resolver is a flat
// `switch (name)` over ~150 `case "IDENT":` arms plus a small set of dynamic
// PREFIXES — so an offline reader can decide whether an identifier can ever
// resolve. Game-CLOSED: reads skill-formulas.js for the vocabulary and the
// authored export for the formulas.
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const FORMULAS_JS = path.join(ROOT, "modules", "fabula-ultima-companion", "scripts",
  "battle-director", "skill-formulas.js");
const EXPORT_DIR = path.join(ROOT, "worlds", "fabula-ultima-2", "_authored-export");

// Top-level props whose value is a formula.
const TOP_LEVEL_FORMULA_PROPS = ["availability_formula", "target_eligibility"];
// Row-level formula cells inside the dynamic tables.
const ROW_FORMULA_PROPS = ["condition_formula", "target_filter", "focus_max_formula"];
// Formulas that live in an ACTIVE EFFECT change row rather than in system.props.
// `cannot_be_targeted_by_unless` is the exception clause on a target-side block
// ("cannot be melee'd UNLESS the attacker is airborne too"). It is evaluated with
// a fallback of 0, so an unknown identifier RESTORES the block — i.e. it fails
// closed and silently refuses reach the author meant to grant, which is exactly
// the indistinguishable-from-working failure this audit exists to surface.
const AE_CHANGE_FORMULA_KEYS = ["cannot_be_targeted_by_unless"];
// The `formula` ACTION-PATTERN condition (actionReader-evaluateConditions.js):
// an actor's `action_pattern_table` row whose condition is `formula` carries a
// skill formula in `action_pattern_string`, evaluated with the pattern var the
// action-reader injects (they live outside battle-director/, so the vars scrape
// below cannot see them). Like every gate here an unknown identifier folds to 0,
// which a `== 0` test reads as TRUE, so a typo makes the AI row fire always.
const PATTERN_FORMULA_VARS = ["ACTIVATION_NO"];   // ROUND is the resolver's own (the director round), already in the vocabulary

// Identifiers the resolver serves through a PREFIX rather than a literal case.
// Anything starting with one of these is resolvable by construction.
const DYNAMIC_PREFIXES = [
  "VAR_", "HAS_SKILL_", "AE_COUNT_", "AE_CHARGES_", "COMBAT_MAX_AE_CHARGES_",
  "TARGET_AE_CHARGES_", "TARGET_AE_COUNT_", "SPECIES_IS_", "TARGET_SPECIES_IS_",
  "ATTACKER_SPECIES_IS_", "ATTACKER_RANK_IS_", "RANK_IS_", "TARGET_RANK_IS_",
  "SUBTYPE_IS_", "TARGET_SUBTYPE_IS_", "TRIGGER_DAMAGE_IS_", "ANY_TARGET_HAS_",
  "HAS_STATUS_", "BOND_COUNT_", "SAVE_TIER_",   // TARGET_HAS_STATUS_ removed: the resolver never served it
];

// Bare words that are language, not identifiers.
const LANGUAGE_WORDS = new Set([
  "true", "false", "null", "and", "or", "not", "if", "else",
  "min", "max", "floor", "ceil", "round", "abs", "switchCase", "equalText",
]);

// Scrape the resolver's vocabulary. It is NOT just the `case` arms — the first
// draft of this audit assumed it was and produced three false positives on its
// very first run, which is worse than no audit at all. The resolver serves an
// identifier four different ways:
//   • `case "IDENT":`             — the bulk of them
//   • `if (name === "IDENT")`     — e.g. USED_WEAPON_IS_EQUIPPED
//   • `name.startsWith("PREFIX")` — the dynamic families
//   • injected `vars`             — buildSkillResolver checks `vars` BEFORE the
//     switch, so a caller can supply extra identifiers per evaluation.
//     skill-targeting injects IS_ALLY / IS_ENEMY for each candidate.
function readVocabulary() {
  if (!fs.existsSync(FORMULAS_JS)) return null;
  const src = fs.readFileSync(FORMULAS_JS, "utf8");
  const vocab = new Set();
  for (const m of src.matchAll(/case\s+"([A-Z][A-Z0-9_]*)"\s*:/g)) vocab.add(m[1]);
  for (const m of src.matchAll(/name\s*===?\s*"([A-Z][A-Z0-9_]*)"/g)) vocab.add(m[1]);
  // `startsWith("PREFIX")` guards are the dynamic families; harvest them too so
  // the prefix list self-heals when the engine grows a new one.
  const prefixes = new Set(DYNAMIC_PREFIXES);
  for (const m of src.matchAll(/startsWith\("([A-Z][A-Z0-9_]*_)"\)/g)) prefixes.add(m[1]);

  // Identifiers injected by CALLERS through buildSkillResolver({ vars }).
  const bdDir = path.dirname(FORMULAS_JS);
  for (const f of fs.readdirSync(bdDir)) {
    if (!f.endsWith(".js")) continue;
    let code;
    try { code = fs.readFileSync(path.join(bdDir, f), "utf8"); } catch (e) { continue; }
    for (const m of code.matchAll(/\bvars\s*[:=]\s*\{([^}]*)\}/g)) {
      for (const k of m[1].matchAll(/([A-Z][A-Z0-9_]{2,})\s*:/g)) vocab.add(k[1]);
    }
  }
  return { vocab, prefixes: [...prefixes] };
}

// Every ALL-CAPS token in a formula that is not a string literal.
function identifiersIn(formula) {
  const stripped = String(formula).replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""');
  const out = [];
  // Threshold is 2 chars, NOT 3: `SL` and `HR` are real identifiers, and at the
  // old floor a two-character typo of either was never checked. Measured before
  // changing: 0 new findings across the corpus. PAIRED with identifiersIn() in
  // scripts/lint/skill-validator.js — change both, or the two tools give
  // different answers about the same formula.
  for (const m of stripped.matchAll(/\b([A-Z][A-Z0-9_]{1,})\b/g)) out.push(m[1]);
  return out;
}

// Cheap structural parse check: balanced parens/quotes and no obviously prose text.
function parseProblems(formula) {
  const f = String(formula);
  const problems = [];
  let depth = 0;
  for (const ch of f) {
    if (ch === "(") depth++;
    else if (ch === ")") { depth--; if (depth < 0) break; }
  }
  if (depth !== 0) problems.push("unbalanced parentheses");
  if ((f.match(/'/g) || []).length % 2) problems.push("unbalanced single quote");
  if ((f.match(/"/g) || []).length % 2) problems.push("unbalanced double quote");
  // Prose smell: lowercase words with no operator anywhere.
  // A lowercase word immediately followed by `(` is a CALL, not prose —
  // whatever its name. Detecting that structurally beats maintaining a list of
  // known function names, which is how this audit and skill-validator.js came
  // to disagree (the validator knew `chance`/`randint`/`pow`; this did not).
  // With call syntax stripped, `max(chance(50), randint(1,3))` reads as zero
  // prose words while `chance roulette` still reads as two.
  const stripped = f.replace(/'[^']*'/g, "").replace(/"[^"]*"/g, "")
    .replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\s*\(/g, "(");
  const hasOperator = /[<>=!+\-*/]|&&|\|\||\b(and|or|not|switchCase|equalText)\b/.test(stripped);
  const lowerWords = (stripped.match(/\b[a-z]{2,}\b/g) || [])
    .filter((w) => !LANGUAGE_WORDS.has(w));
  if (!hasOperator && lowerWords.length >= 2) problems.push("looks like prose, not a formula");
  return problems;
}

function* walkExport() {
  const dirs = ["items", "actors"];
  for (const d of dirs) {
    const full = path.join(EXPORT_DIR, d);
    if (!fs.existsSync(full)) continue;
    for (const f of fs.readdirSync(full)) {
      if (!f.endsWith(".json")) continue;
      let doc;
      try { doc = JSON.parse(fs.readFileSync(path.join(full, f), "utf8")); } catch (e) { continue; }
      yield { doc, owner: null };
      for (const it of (doc.items || [])) yield { doc: it, owner: doc.name };
    }
  }
}

function collectFormulas() {
  const found = [];
  for (const { doc, owner } of walkExport()) {
    const where = `${owner ? owner + " / " : ""}${doc.name}`;
    // AE-change formulas first — they hang off `effects`, not `system.props`, so
    // they must be collected before the `props` early-out below (an AE-only doc
    // has no props to speak of).
    for (const eff of (doc?.effects || [])) {
      for (const ch of (eff?.changes || [])) {
        if (!AE_CHANGE_FORMULA_KEYS.includes(ch?.key)) continue;
        const v = String(ch.value ?? "").trim();
        if (v) found.push({ where, field: `effect[${eff.name}].${ch.key}`, formula: v });
      }
    }
    const p = doc?.system?.props;
    if (!p) continue;
    const pat = p.action_pattern_table;
    if (pat && typeof pat === "object") {
      for (const [rk, row] of Object.entries(pat)) {
        if (!row || typeof row !== "object" || row.$deleted === true) continue;
        if (String(row.action_pattern_condition ?? "").trim().toLowerCase() !== "formula") continue;
        const v = String(row.action_pattern_string ?? "").trim();
        // An EMPTY formula row is a defect too (it fails closed, so the row never acts).
        found.push({ where, field: `action_pattern_table[${rk}].action_pattern_string`, formula: v || "(empty)", empty: !v, extraVocab: PATTERN_FORMULA_VARS });
      }
    }
    for (const key of TOP_LEVEL_FORMULA_PROPS) {
      const v = p[key];
      if (v && String(v).trim()) found.push({ where, field: key, formula: String(v).trim() });
    }
    for (const tableKey of ["effect_table", "reaction_config_table"]) {
      const t = p[tableKey];
      if (!t || typeof t !== "object") continue;
      for (const [rk, row] of Object.entries(t)) {
        if (!row || typeof row !== "object") continue;
        // $deleted rows are TOMBSTONES — the engine never evaluates them, so a
        // typo on one is not a defect. Skipping them reconciles this audit with
        // scripts/lint/skill-validator.js (723 here vs 714 there; the gap was
        // exactly these 9 rows).
        if (row.$deleted === true) continue;
        for (const key of ROW_FORMULA_PROPS) {
          const v = row[key];
          if (v && String(v).trim()) {
            found.push({ where, field: `${tableKey}[${rk}].${key}`, formula: String(v).trim() });
          }
        }
      }
    }
  }
  return found;
}

// ENEMY_COUNT_LACKING_<A>[__<B>...]: an unknown status name matches nothing, so
// every enemy "lacks" it and counts (fails permissive) while the prefix check
// passes. Validate each `__`-separated name against the status library: the AE
// names carried by activeEffectContainer items in the export.
const LACKING_PREFIX = "ENEMY_COUNT_LACKING_";
function readStatusLibraryNames() {
  const names = new Set();
  const dir = path.join(EXPORT_DIR, "items");
  if (!fs.existsSync(dir)) return names;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    let doc; try { doc = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { continue; }
    if (doc.type !== "activeEffectContainer") continue;
    for (const e of (doc.effects || [])) if (e?.name) names.add(String(e.name).trim().toLowerCase());
  }
  return names;
}
// Bad suffix names (`_` -> space, lowercased) of one identifier; [] when fine.
function badLackingNames(id, library) {
  if (!id.startsWith(LACKING_PREFIX)) return [];
  const needles = id.slice(LACKING_PREFIX.length).split("__")
    .map((x) => x.replace(/_/g, " ").toLowerCase().trim());
  if (!needles.length || needles.some((n) => !n)) return ["(empty status name)"];
  return needles.filter((n) => !library.has(n));
}

function runFormulaAudit() {
  const voc = readVocabulary();
  if (!voc) return { engineMissing: true };
  if (!fs.existsSync(EXPORT_DIR)) return { exportMissing: true };

  const formulas = collectFormulas();
  const unparseable = [];
  const unknown = new Map();   // identifier -> [{where, field, formula}]
  const library = readStatusLibraryNames();

  for (const entry of formulas) {
    const probs = entry.empty ? ["empty formula (a `formula` pattern row with nothing to test never acts)"] : parseProblems(entry.formula);
    if (probs.length) unparseable.push({ ...entry, problems: probs });
    for (const id of identifiersIn(entry.formula)) {
      const bad = badLackingNames(id, library);
      if (bad.length) {
        const key = `${id}  (unknown status name: ${bad.join(", ")})`;
        if (!unknown.has(key)) unknown.set(key, []);
        unknown.get(key).push(entry);
        continue;
      }
      if (voc.vocab.has(id)) continue;
      if (entry.extraVocab?.includes(id)) continue;
      if (voc.prefixes.some((p) => id.startsWith(p))) continue;
      if (!unknown.has(id)) unknown.set(id, []);
      unknown.get(id).push(entry);
    }
  }
  return {
    vocabSize: voc.vocab.size,
    prefixCount: voc.prefixes.length,
    formulaCount: formulas.length,
    unparseable,
    unknown: [...unknown.entries()].map(([id, uses]) => ({ id, uses })).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

// A green audit that CANNOT go red is worthless. This feeds known-bad formulas
// through the same two checks the real run uses and asserts each is caught, plus
// known-good ones (including the three shapes that were false positives on the
// first draft) and asserts they are NOT. Run it with `formulas --self-test`.
function selfTest() {
  const voc = readVocabulary();
  if (!voc) return [{ name: "vocabulary loads", pass: false, detail: "skill-formulas.js not found" }];
  const unknownIds = (f) => identifiersIn(f)
    .filter((id) => !voc.vocab.has(id) && !voc.prefixes.some((p) => id.startsWith(p)));
  const t = [];
  const add = (name, pass, detail) => t.push({ name, pass: !!pass, detail });

  // must be CAUGHT
  add("prose is caught", parseProblems("When you have a Minion").length > 0,
      JSON.stringify(parseProblems("When you have a Minion")));
  add("unbalanced paren is caught", parseProblems("and(A, B").includes("unbalanced parentheses"), "");
  add("unbalanced quote is caught",
      parseProblems("equalText(skill_type, 'Active)").includes("unbalanced single quote"), "");
  add("typo'd identifier is caught",
      unknownIds("OWN_PERSISTANT_SUMMON_COUNT >= 1").includes("OWN_PERSISTANT_SUMMON_COUNT"), "");

  // must NOT be caught (the first draft got all three of these wrong)
  add("real identifier passes", unknownIds("OWN_PERSISTENT_SUMMON_COUNT >= 1").length === 0, "");
  add("if(name===) identifier passes (USED_WEAPON_IS_EQUIPPED)",
      unknownIds("USED_WEAPON_IS_EQUIPPED == 1").length === 0, "");
  add("injected vars pass (IS_ALLY / IS_ENEMY)",
      unknownIds("IS_ALLY + IS_ENEMY * HAS_STATUS_DAZED").length === 0, "");
  add("dynamic prefix passes (AE_CHARGES_)",
      unknownIds("AE_CHARGES_BRAINWAVE_CLOCK >= 4").length === 0, "");
  add("string literal is not an identifier",
      unknownIds("equalText(skill_type, 'ACTIVE')").length === 0,
      JSON.stringify(unknownIds("equalText(skill_type, 'ACTIVE')")));
  add("a real formula parses clean", parseProblems("OWN_NUMEN_COUNT == 0").length === 0, "");
  add("pattern vars are NOT global vocabulary (ACTIVATION_NO outside a pattern row is caught)",
      unknownIds("ACTIVATION_NO == 1").includes("ACTIVATION_NO"), "");
  add("conflict-object prefix passes (CONFLICT_OBJECT_COUNT_)",
      unknownIds("CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT == 0").length === 0, "");
  add("conflict-object HP prefix passes (CONFLICT_OBJECT_HP_)",
      unknownIds("CONFLICT_OBJECT_HP_SOUL_FRAGMENT >= 200").length === 0, "");
  add("conflict-object TOP_HP prefix passes (CONFLICT_OBJECT_TOP_HP_)",
      unknownIds("CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT >= 100").length === 0, "");
  // ENEMY_COUNT_LACKING_ suffix is validated against the status library
  const lib = new Set(["poisoned", "envenomed", "soul link"]);
  add("lacking: typo'd status name is caught (ENEMY_COUNT_LACKING_POISIONED)",
      badLackingNames("ENEMY_COUNT_LACKING_POISIONED", lib).length === 1,
      JSON.stringify(badLackingNames("ENEMY_COUNT_LACKING_POISIONED", lib)));
  add("lacking: one typo in a __ list is caught",
      badLackingNames("ENEMY_COUNT_LACKING_POISONED__ENVENOMD", lib).join() === "envenomd", "");
  add("lacking: real names pass (incl. underscore -> space)",
      badLackingNames("ENEMY_COUNT_LACKING_POISONED__ENVENOMED", lib).length === 0
      && badLackingNames("ENEMY_COUNT_LACKING_SOUL_LINK", lib).length === 0, "");
  add("lacking: empty suffix is caught", badLackingNames("ENEMY_COUNT_LACKING_", lib).length === 1, "");
  add("lacking: library is non-empty and holds Poisoned + Envenomed",
      (() => { const l = readStatusLibraryNames(); return l.has("poisoned") && l.has("envenomed"); })(), "");
  return t;
}

module.exports = { runFormulaAudit, selfTest, DYNAMIC_PREFIXES };
