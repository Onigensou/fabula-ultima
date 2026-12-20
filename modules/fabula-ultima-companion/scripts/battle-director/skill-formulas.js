// Re-export sentinel — bumped whenever a new identifier ships so
// reload-aware callers can verify they have a fresh enough module.
// Currently 9 (added three families for defender-/used-weapon-side gates that
// had no expression at all: USED_WEAPON_CATEGORY_IS_<X> — "swung one" vs
// HAS_WEAPON_CATEGORY_<X>'s "owns one"; SUBJECT_IS_ALLY/_ENEMY/_NEUTRAL — the
// per-victim allegiance gate; ATTACKER_SPECIES_IS_<X>/ATTACKER_RANK_IS_<X> — the
// incoming creature on creature_targeted_by_action, whose payload SUBJECT is the
// reactor itself. Prev: ALLY_COUNT / ANY_ALLY_IN_CRISIS for the Guest system;
// TARGET_MDEF / CLASS_COUNT / ENEMY_COUNT; pow(); ALL_TARGETS_HIT).
// Not load-bearing; diagnostic only.
export const SKILL_FORMULAS_SCHEMA = 14; // 14: ACTED_THIS_ROUND. 13: ATTACKER_CURRENT_HP / ATTACKER_MAX_HP

// Skill formula resolver — director-native equivalent of legacy
// `window["oni.ReactionFormula"]`. The schema doc (docs/reaction-config-
// schema.md) is the source of truth for identifier names and grammar;
// this file is a from-scratch parser/evaluator that reads the SAME spec
// — no calls into legacy `scripts/reaction-system/`.
//
// Grammar (from the schema doc):
//
//   Operators:   + - * / %, < > <= >= == !=, && || !, unary - + !
//   Functions:   floor, ceil, round, abs, min, max
//   Booleans:    1 / 0; truthy = nonzero
//   Identifiers: SL, MAX_HP, CUR_HP, MAX_MP, CUR_MP, MAX_IP, CUR_IP,
//                BOND_STRENGTH, BOND_COUNT, BOND_COUNT_<EMOTION>,
//                STATUS_COUNT, DAMAGE_DEALT, HP_DEALT, MP_DEALT,
//                SHIELD_DEALT, ROUND, IN_CONFLICT, ACTION_TARGET_COUNT,
//                ADDED_TARGET_COUNT.
//                Unknown identifiers resolve to 0 (fail-open, matches legacy).
//
// No `eval` / `new Function`. Tokenizer + recursive-descent parser.

import { battleRitualOf, ritualReady, ritualClockCount, isRitualClock } from "./battle-ritual.js";
import { disciplinesForActor } from "../ritual-system/ritual-actor.js";
import { castTimeOf } from "./cast-x-rules.js";
import { actedThisRound, combatantForActor } from "./take-turn-next-rules.js";
import { bearsSymbol, symbolsBorne, symbolData, symbolOwnerUuid, personalTouch } from "./symbols.js";
import { multiFromText } from "./attack-takeover-rules.js";
import { log, warn } from "./logger.js";
import { cleansableDebuffCount, dispellableBuffCount } from "./ae-cleanse-rules.js";
import { aliasCategories } from "./weapon-alias.js";
import { actionWeaponCategoryOf } from "./action-weapon-category.js";
import { crisisThreshold } from "./crisis-reactor.js";
import { orbmentReduction } from "../orbment/orbment-dr.js";
import { effectiveReductionPct, outgoingPct } from "../shared/stat-rules.js";
import { bossStage, bossCycle } from "./boss-rules/boss-rules.js";
import { companionOf } from "../shared/companion-rule.js";
import { wornItem } from "../shared/equipped-gear.js";
import { skillLevelOf } from "../shared/skill-level.js";
import { tamerFormula } from "../tamer/tamer-formulas.js";
import { tailorFormula } from "../tailor/tailor-rules.js";
import { UNARMED_STRIKE_ID, isUnarmedUuid, unarmedShape, followsUnarmed, countsAsUnarmed, hasUnarmedStrike, unarmedTargetText } from "../shared/unarmed.js";

// snapshot.getBlockedActionLabels, registered by snapshot.js at load (it already
// imports this module, so a static import back would be a cycle). Read by the
// ACTION_BLOCKED_<LABEL> identifier.
let _blockedActionReader = null;
// Also published on globalThis: skill-effects imports this module cache-busted
// ("./skill-formulas.js?cb=…"), a SEPARATE instance whose module-local slot is
// never registered — without the global fallback ACTION_BLOCKED_* read 0 there
// (row-dispatch gates, reaction conditions) and failed permissive.
export function registerBlockedActionReader(fn) {
  _blockedActionReader = typeof fn === "function" ? fn : null;
  try { globalThis.__fuBlockedActionReader = _blockedActionReader; } catch (_e) { /* noop */ }
}

// ── Tokenizer ───────────────────────────────────────────────────────────

const T_NUMBER = "num";
const T_IDENT  = "id";
const T_OP     = "op";
const T_LPAREN = "(";
const T_RPAREN = ")";
const T_COMMA  = ",";
const T_STRING = "str";
const T_END    = "$";

function tokenize(src) {
  const tokens = [];
  const s = String(src ?? "").trim();
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "(") { tokens.push({ type: T_LPAREN }); i++; continue; }
    if (ch === ")") { tokens.push({ type: T_RPAREN }); i++; continue; }
    if (ch === ",") { tokens.push({ type: T_COMMA }); i++; continue; }
    // String literals — single- or double-quoted. Enables string equality in
    // formulas (e.g. `PERFORMED_SKILL == "Golem Dance"`, or comparing two
    // string accessors like `AE_FLAG(...) != PERFORMED_SKILL`). No escapes —
    // a literal is everything up to the matching closing quote.
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      let str = "";
      while (j < s.length && s[j] !== quote) { str += s[j]; j++; }
      if (j >= s.length) throw new Error(`tokenize: unterminated string literal in "${s}"`);
      tokens.push({ type: T_STRING, value: str });
      i = j + 1;
      continue;
    }
    // Numbers (integer or decimal)
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      tokens.push({ type: T_NUMBER, value: Number(s.slice(i, j)) });
      i = j;
      continue;
    }
    // Identifiers / function names (uppercase / lowercase / digits / underscore)
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      tokens.push({ type: T_IDENT, value: s.slice(i, j) });
      i = j;
      continue;
    }
    // Multi-char operators first
    const two = s.slice(i, i + 2);
    if (two === "&&" || two === "||" || two === "==" || two === "!="
        || two === "<=" || two === ">=") {
      tokens.push({ type: T_OP, value: two });
      i += 2;
      continue;
    }
    if (/[+\-*/%<>!]/.test(ch)) {
      tokens.push({ type: T_OP, value: ch });
      i++;
      continue;
    }
    throw new Error(`tokenize: unexpected char "${ch}" at index ${i} in "${s}"`);
  }
  tokens.push({ type: T_END });
  return tokens;
}

// ── Parser (recursive descent, precedence climbing) ──────────────────────
//
// Precedence (lowest → highest):
//   1. ||
//   2. &&
//   3. == !=
//   4. < > <= >=
//   5. + -
//   6. * / %
//   7. unary (- + !)
//   8. primary (number, identifier, function call, parenthesized)

function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = () => tokens[pos++];
  const expect = (type, value) => {
    const t = eat();
    if (t.type !== type) throw new Error(`expected ${type} but got ${t.type}`);
    if (value !== undefined && t.value !== value) throw new Error(`expected "${value}" but got "${t.value}"`);
    return t;
  };
  const consumeOp = (...ops) => {
    const t = peek();
    if (t.type === T_OP && ops.includes(t.value)) { eat(); return t.value; }
    return null;
  };

  // OR
  function parseOr() {
    let left = parseAnd();
    let op;
    while ((op = consumeOp("||"))) {
      const right = parseAnd();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  // AND
  function parseAnd() {
    let left = parseEquality();
    let op;
    while ((op = consumeOp("&&"))) {
      const right = parseEquality();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  function parseEquality() {
    let left = parseRel();
    let op;
    while ((op = consumeOp("==", "!="))) {
      const right = parseRel();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  function parseRel() {
    let left = parseAdd();
    let op;
    while ((op = consumeOp("<", ">", "<=", ">="))) {
      const right = parseAdd();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  function parseAdd() {
    let left = parseMul();
    let op;
    while ((op = consumeOp("+", "-"))) {
      const right = parseMul();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  function parseMul() {
    let left = parseUnary();
    let op;
    while ((op = consumeOp("*", "/", "%"))) {
      const right = parseUnary();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }
  function parseUnary() {
    const op = consumeOp("-", "+", "!");
    if (op) return { kind: "un", op, expr: parseUnary() };
    return parsePrimary();
  }
  function parsePrimary() {
    const t = peek();
    if (t.type === T_NUMBER) { eat(); return { kind: "num", value: t.value }; }
    if (t.type === T_STRING) { eat(); return { kind: "str", value: t.value }; }
    if (t.type === T_LPAREN) {
      eat();
      const inner = parseOr();
      expect(T_RPAREN);
      return inner;
    }
    if (t.type === T_IDENT) {
      eat();
      // Function call?
      if (peek().type === T_LPAREN) {
        eat();
        const args = [];
        if (peek().type !== T_RPAREN) {
          args.push(parseOr());
          while (peek().type === T_COMMA) { eat(); args.push(parseOr()); }
        }
        expect(T_RPAREN);
        return { kind: "call", name: t.value, args };
      }
      return { kind: "ident", name: t.value };
    }
    throw new Error(`unexpected token ${t.type}${t.value ? ` "${t.value}"` : ""}`);
  }

  const tree = parseOr();
  if (peek().type !== T_END) {
    throw new Error(`trailing tokens after expression (next: ${peek().type})`);
  }
  return tree;
}

// ── Evaluator ───────────────────────────────────────────────────────────

const FUNCTIONS = {
  floor: (n) => Math.floor(n),
  ceil:  (n) => Math.ceil(n),
  round: (n) => Math.round(n),
  abs:   (n) => Math.abs(n),
  min:   (...n) => Math.min(...n),
  max:   (...n) => Math.max(...n),
  pow:   (base, exp) => Math.pow(base, exp),
  // chance(N): probability gate, returns 1 with N% likelihood else 0. Lets a
  // condition_formula express "N% chance to fire" (e.g. weapon on-hit
  // "25% chance to inflict Poison" → condition_formula "chance(25)"). Rolls
  // ONCE per condition evaluation (one evaluation per trigger fire in the BD
  // passive path). Math.random is fine in live play; only cron/workflow
  // contexts forbid it, and reactions never fire there.
  chance: (n) => (Math.random() * 100 < Number(n) ? 1 : 0),
  // randint(a, b): inclusive random integer in [a, b] (order-agnostic). Same
  // live-play-only caveat as chance() — uses Math.random, so never author it in
  // a cron/workflow formula. Pyrefly's Gentle Blaze applies randint(1,10) Burn.
  randint: (a, b) => {
    let lo = Math.floor(Number(a)), hi = Math.floor(Number(b));
    if (!Number.isFinite(lo)) lo = 0;
    if (!Number.isFinite(hi)) hi = lo;
    if (hi < lo) { const t = lo; lo = hi; hi = t; }
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  },
};

// Surface unknown-identifier typos / wrong-evaluator mistakes instead of
// silently folding them to 0 (the dual-evaluator "silent-0 trap": an
// identifier that exists only in the BD evaluator returns 0 with no trace if
// reused in a passive *_formula, and vice-versa). Deduped per identifier name
// so the per-render re-eval of card pills doesn't flood the console. Mirrors
// the warn the legacy oni.ReactionFormula evaluator already emits — the BD
// side was the only one staying silent.
const _UNKNOWN_IDENT_WARNED = new Set();
function warnUnknownIdentifier(name) {
  const key = String(name ?? "");
  if (_UNKNOWN_IDENT_WARNED.has(key)) return;
  _UNKNOWN_IDENT_WARNED.add(key);
  console.warn(
    `[skill-formulas] unknown identifier "${key}" → evaluated as 0. ` +
    `Likely a typo, or an identifier that only exists in the other ` +
    `(passive *_formula / reaction-system) evaluator.`,
  );
}

function evalNode(node, resolver) {
  switch (node.kind) {
    case "num":   return node.value;
    case "str":   return node.value;
    case "ident": {
      const v = resolver(node.name);
      // Unresolved → 0 (matches schema doc "all return 0 if unresolvable").
      // String-valued identifiers (e.g. PERFORMED_SKILL) pass through unchanged
      // so == / != can compare them as strings; everything else coerces numeric.
      if (v === null || v === undefined) return 0;
      if (typeof v === "string") return v;
      const n = Number(v);
      return Number.isNaN(n) ? 0 : n;
    }
    case "call": {
      const args = node.args.map((a) => evalNode(a, resolver));
      const fn = FUNCTIONS[node.name];
      if (fn) return fn(...args);
      // Resolver-aware accessor (e.g. AE_FLAG(name, key)) — reads richer context
      // than a bare identifier and MAY return a string. Unknown names fold to 0
      // (fail-open) via the resolver's default, matching the identifier path.
      const v = resolver(node.name, args);
      return (v === null || v === undefined) ? 0 : v;
    }
    case "un": {
      const v = evalNode(node.expr, resolver);
      if (node.op === "-") return -v;
      if (node.op === "+") return +v;
      if (node.op === "!") return v ? 0 : 1;
      throw new Error(`unknown unary op: ${node.op}`);
    }
    case "bin": {
      const l = evalNode(node.left, resolver);
      const r = evalNode(node.right, resolver);
      switch (node.op) {
        case "+":  return l + r;
        case "-":  return l - r;
        case "*":  return l * r;
        case "/":  return r === 0 ? 0 : l / r;  // protect against div-by-zero
        case "%":  return r === 0 ? 0 : l % r;
        case "<":  return l <  r ? 1 : 0;
        case ">":  return l >  r ? 1 : 0;
        case "<=": return l <= r ? 1 : 0;
        case ">=": return l >= r ? 1 : 0;
        case "==": return l === r ? 1 : 0;
        case "!=": return l !== r ? 1 : 0;
        case "&&": return (l && r) ? 1 : 0;
        case "||": return (l || r) ? 1 : 0;
        default:   throw new Error(`unknown binary op: ${node.op}`);
      }
    }
    default: throw new Error(`unknown node kind: ${node.kind}`);
  }
}

// A skill's own board-state gate: top-level `availability_formula`, evaluated
// against the caster (Numen's "OWN_NUMEN_COUNT == 0"). The ONE reading of it,
// shared by the player's skill picker and the enemy AI (ActionReader asks
// through the battle provider in target-survey.js), so the two can never
// disagree about whether an action is on offer. Empty formula = available; an
// unparseable one fails OPEN (evaluateFormula's fallback 1), as the picker
// always has. Returns { available, reason }.
export function evaluateSkillAvailability({ actor = null, skill = null } = {}) {
  const p = skill?.system?.props ?? {};
  // Cast X: one bar at a time. A creature that is casting cannot start another.
  if (castTimeOf(p) && actor?.effects?.some?.((e) => !e.disabled && e.flags?.["fabula-ultima-companion"]?.cast)) {
    return { available: false, reason: "Already casting" };
  }
  const formula = String(p.availability_formula ?? "").trim();
  if (!formula) return { available: true, reason: null };
  try {
    const resolver = buildSkillResolver({ actor, payload: null, skill, round: 0 });
    if (!evaluateFormula(formula, resolver, 1)) {
      // {{FORMULA}} slots in the reason read live numbers (Beaded Weapon: "{{MONK_BEADS}} / {{MONK_BEAD_LIMIT}} beads")
      const why = String(p.availability_reason ?? "").trim().replace(/\{\{([^}]+)\}\}/g, (m, ex) => { const v = evaluateFormula(ex.trim(), resolver, 0); return Number.isFinite(+v) ? String(Math.round(+v)) : String(v ?? ""); });
      return { available: false, reason: why || "Unavailable" };
    }
  } catch (e) {
    warn("skill-formulas: availability_formula threw — treated as available", e);
  }
  return { available: true, reason: null };
}

// Public API — evaluate a formula string with a resolver function.
// Resolver gets called for every identifier reference; returns
// number | null. Null is treated as "unresolvable" and folds to 0.
//
// On parse / eval failure: logs a warn and returns the fallback (default
// 0). Author errors should be surface-visible in the console; they
// shouldn't crash the FSM mid-cast.
export function evaluateFormula(expression, resolver, fallback = 0) {
  if (expression == null || expression === "") return fallback;
  // Literal-number fast path — most damage_bonus / check_bonus props
  // are just plain numbers in the wild.
  if (typeof expression === "number") return expression;
  const asNum = Number(expression);
  if (Number.isFinite(asNum) && String(asNum) === String(expression).trim()) {
    return asNum;
  }
  try {
    const tokens = tokenize(expression);
    const tree = parse(tokens);
    return evalNode(tree, resolver);
  } catch (e) {
    warn(`skill-formulas.evaluateFormula: "${expression}" failed:`, e.message);
    return fallback;
  }
}

// True iff the value looks like an expression that needs parsing
// (rather than a literal number / blank). Used by callers that want to
// short-circuit without invoking the parser.
export function isFormulaString(value) {
  if (value == null || value === "") return false;
  if (typeof value === "number") return false;
  const s = String(value).trim();
  if (!s) return false;
  // Literal int / float?
  return !/^-?\d+(\.\d+)?$/.test(s);
}

// "No-damage" placeholders that a `type_damage` field may carry to mean "this
// action deals no damage" (so it's a restore / status, not a 0-damage hit).
// Blanks, dashes, and resource/recovery words all collapse to "". "mp" is NOT
// here — it's a real damage type (MP-damage). The single guard against the
// "type_damage:'-' reads as an element → false damage mode" footgun.
const _NO_DAMAGE_DT = new Set([
  "", "-", "–", "—", "none", "n/a", "na", "/", "healing", "heal", "recovery", "hp", "restore",
]);

// Normalize a `type_damage` for DAMAGE classification. Returns "" when the value
// is a no-damage placeholder, else the trimmed/lowercased value (real elements +
// "mp" pass through). Use this as the single reader before deciding damage mode.
export function normalizeDamageType(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return _NO_DAMAGE_DT.has(s) ? "" : s;
}

// The "no element" damage token. Canonical form is "null" (displayed "Null");
// "elementless"/"elementaless" are legacy aliases that mean the same thing — a
// real damage type with NO elemental affinity (so the target's affinity is
// always NE: nothing is Vulnerable/Resistant/Immune/Absorbing to it). Treated
// like any other element through the pipeline (deals damage, can be overridden
// by a reaction, displays its name) — it just never finds an affinity entry.
const _NULL_ELEMENT_ALIASES = new Set(["null", "elementless", "elementaless"]);
export function isNullElement(el) {
  return _NULL_ELEMENT_ALIASES.has(String(el ?? "").trim().toLowerCase());
}
// Display label for a damage element: the null-family → "Null", every real
// element → Capitalized (Fire, Ice, …). Blank stays blank (no-damage actions).
export function displayElement(el) {
  const s = String(el ?? "").trim().toLowerCase();
  if (!s) return "";
  if (isNullElement(s)) return "Null";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── Context builder ─────────────────────────────────────────────────────
//
// Builds the standard resolver for skill activations + reactions. The
// returned function maps every identifier in the schema doc to a value;
// unknown identifiers fall through to 0.
//
// `ctx` shape:
//   - actor     (Actor | TokenDocument-bearing actor) — the reactor.
//   - payload   (object | null) — phase payload for reaction-time formulas.
//                Carries finalValue, valueType, targets, actionIntent, etc.
//   - skill     (Item | null)   — the firing skill, for SL.
//   - round     (number | null) — current dCombat.round; falls back to 0.

// Is `elem`'s wellspring available to `actor`? Answered by the Field system
// (scripts/field-system): the FIELD actor's AE-applied flag
// `flags.fabula-ultima-companion.wellspring_<elem>` (seeded from the scene's
// config, or put there by a skill / the GM) ∪ the ASKING creature's own flag of
// the same name (Inner Wellspring, Wheel of Moon and Sun — per-character
// grants are plain self-AEs). Legacy fallback when the world has no Field
// actor yet: the raw scene chip, UNSET → available.
function wellspringAvailable(elem, actor = null) {
  try {
    const api = globalThis.FUCompanion?.api?.field;
    if (api?.wellspringAvailableFor) return api.wellspringAvailableFor(elem, actor) ? 1 : 0;
    const key = `wellspring_${elem}`;
    if (actor?.flags?.["fabula-ultima-companion"]?.[key]) return 1;
    const scene = globalThis.game?.combat?.scene
      ?? globalThis.game?.scenes?.active
      ?? globalThis.canvas?.scene
      ?? null;
    const g = scene?.flags?.["fabula-ultima-companion"]?.oniFabula?.general;
    return g?.[key] === false ? 0 : 1;
  } catch { return 1; }
}

// The Field actor itself (null when the world has none yet).
function fieldActor() {
  try { return globalThis.FUCompanion?.api?.field?.getActor?.() ?? null; } catch { return null; }
}

// CONFLICT_OBJECT_COUNT_<ID>. The UNION of every place a conflict object can
// stand, deduped by token: the director's dCombat roster (a Battle Director fight
// often leaves `game.combat` empty — see COMBAT_MAX_AE_CHARGES_), core combat, and
// the battle scene's tokens. The scene matters on its own: a fragment an F5 left
// on the field but off the roster (Soul Tithe adopts it back only at its next
// lock or round end) still stands there, and must still count.
const _normConflictObjectId = (s) => String(s ?? "").toLowerCase().replace(/[\s_-]+/g, "-").trim();

// Whether `actor` is a conflict object of kind `rawId` (TARGET_IS_CONFLICT_OBJECT_<ID>).
function isConflictObjectOf(actor, rawId) {
  try {
    const want = _normConflictObjectId(rawId);
    return !!want && _normConflictObjectId(actor?.flags?.["fabula-ultima-companion"]?.conflictObject) === want;
  } catch { return false; }
}

// The living conflict objects of kind `rawId` (HP above 0), deduped by token.
// ONE gatherer: CONFLICT_OBJECT_COUNT_ and CONFLICT_OBJECT_HP_ both read it.
function conflictObjectActors(rawId) {
  const want = _normConflictObjectId(rawId);
  if (!want) return [];
  return _livingConflictObjects((kind) => kind === want);
}

// The shared walk behind conflictObjectActors (one kind) and MARKED_OBJECT_HP_ (any
// kind): every living conflict object whose normalised kind passes `kindOk`.
// `skipStale` (MARKED_OBJECT_HP_ only, so the older family keeps its exact
// behaviour) drops a roster combatant whose token is no longer in its scene: the
// dCombat entry of a REMOVED fragment can outlive its token for a beat, still
// holding its HP and its AEs, and a damage read must not see a ghost.
function _livingConflictObjects(kindOk, { skipStale = false } = {}) {
  try {
    const norm = _normConflictObjectId;
    const byToken = new Map();
    const add = (key, actor) => { if (actor && !byToken.has(key)) byToken.set(key, actor); };
    let dc = null;
    try {
      dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat ?? null;
      const list = dc?.combatants ? (Array.isArray(dc.combatants) ? dc.combatants : Object.values(dc.combatants)) : [];
      for (const c of list) {
        if (skipStale && _isRemovedTokenDoc(c?.tokenDoc)) continue;
        const actor = c?.actorDoc ?? c?.actor ?? null;
        add(c?.tokenDoc?.id ?? c?.tokenId ?? actor?.uuid, actor);
      }
    } catch (_) { /* no director */ }
    for (const c of (globalThis.game?.combat?.combatants ?? [])) add(c?.tokenId ?? c?.actor?.uuid, c?.actor);
    const scene = dc?.scene ?? globalThis.canvas?.scene ?? globalThis.game?.scenes?.active ?? null;
    for (const t of (scene?.tokens ?? [])) add(t.id, t.actor);
    const out = [];
    for (const a of byToken.values()) {
      const kind = norm(a.flags?.["fabula-ultima-companion"]?.conflictObject);
      if (!kind || !kindOk(kind)) continue;
      if (!(Number(a.system?.props?.current_hp) > 0)) continue;
      out.push(a);
    }
    return out;
  } catch { return []; }
}

// A token document whose parent scene no longer holds it (deleted). Unknown shape
// (no parent / no collection) reads as present: the HP > 0 test still applies.
function _isRemovedTokenDoc(td) {
  try {
    const coll = td?.parent?.tokens;
    if (!td?.id || !coll || typeof coll.has !== "function") return false;
    return !coll.has(td.id);
  } catch { return false; }
}

// MARKED_OBJECT_HP_<AE>: the current HP of the living conflict object (ANY kind)
// carrying a non-disabled AE named <AE> (the AE_COUNT_ needle: `_` -> space,
// case-insensitive). Several carry it -> the HIGHEST HP (one deterministic answer;
// an author who marks two objects reads the bigger one). None carries it, the
// carrier is at 0 HP, or its token was removed (the AE went with it) -> 0.
function markedObjectHp(rawAe) {
  const needle = String(rawAe ?? "").replace(/_/g, " ").toLowerCase().trim();
  if (!needle) return 0;
  let top = 0;
  for (const a of _livingConflictObjects(() => true, { skipStale: true })) {
    const effects = a?.effects?.contents ?? Array.from(a?.effects ?? []);
    if (!effects.some((e) => !e?.disabled && aeNameForNeedle(e?.name) === needle)) continue;
    top = Math.max(top, Number(a.system?.props?.current_hp) || 0);
  }
  return top;
}

function conflictObjectCount(rawId) {
  return conflictObjectActors(rawId).length;
}

// Sum of the CURRENT HP of the living objects (an overflowed fragment counts whole).
function conflictObjectHp(rawId) {
  let sum = 0;
  for (const a of conflictObjectActors(rawId)) sum += Number(a.system?.props?.current_hp) || 0;
  return sum;
}

// Highest CURRENT HP among the living objects (0 if none). An overflowed object counts whole.
function conflictObjectTopHp(rawId) {
  let top = 0;
  for (const a of conflictObjectActors(rawId)) top = Math.max(top, Number(a.system?.props?.current_hp) || 0);
  return top;
}


// 1 if any creature on the scene matches `needle` by SPECIES or NPC RANK, else 0.
// Prefers the active combat's combatants (a battle), else the active/viewed scene's
// tokens. `needle` is compared case-insensitively with underscores→spaces against both
// `system.props.species` (elemental/undead/…) and `system.props.npc_rank` (soldier/
// elite/champion). Backs the dynamic CREATURE_<X>_PRESENT identifier.
function creaturePresentOnScene(needle) {
  try {
    const want = String(needle ?? "").replace(/_/g, " ").toLowerCase().trim();
    if (!want) return 0;
    const actors = [];
    const combatants = globalThis.game?.combat?.combatants;
    if (combatants?.size) {
      for (const c of combatants) { if (c.actor) actors.push(c.actor); }
    } else {
      const scene = globalThis.game?.scenes?.active ?? globalThis.canvas?.scene ?? null;
      for (const t of (scene?.tokens ?? [])) { if (t.actor) actors.push(t.actor); }
    }
    for (const a of actors) {
      const sp = String(a?.system?.props?.species ?? "").replace(/_/g, " ").toLowerCase().trim();
      const rk = String(a?.system?.props?.npc_rank ?? "").replace(/_/g, " ").toLowerCase().trim();
      if (sp === want || rk === want) return 1;
    }
    return 0;
  } catch { return 0; }
}

/**
 * How long an action's effect lasts, as an ordinal rank, read from the skill's
 * FREE-FORM `duration` string.
 *
 *   0 = Instantaneous / none / "-"
 *   1 = lasts into a later turn ("Until the start of your next turn", …)
 *   2 = Scene-or-longer (scene / rest / session)
 *
 * Compared with `>=` at call sites so longer scopes can be added later.
 *
 * 🩸 Extracted so the authoring UI can show an author what the ENGINE will make
 * of what they typed, without keeping a second copy of these substrings. The
 * matching is by substring on a field the sheet does not constrain, so a
 * misspelling does not fail — it silently lands in a DIFFERENT rank. Measured
 * 2026-09-23: 10 documents spell it "Instnataneous", which does not contain
 * "instant" and is therefore ranked 1 (lasts into a later turn) rather than 0.
 */
export function actionDurationRank(durationText) {
  const d = String(durationText ?? "").toLowerCase().trim();
  if (!d || d === "-" || d.includes("instant")) return 0;
  if (d.includes("scene") || d.includes("rest") || d.includes("session")) return 2;
  return 1;
}

export function buildSkillResolver({ actor = null, payload = null, skill = null, round = 0, vars = null } = {}) {
  return (name, args = null) => {
    // Harness override hook — when `runDirectorSkillSimulate` was called
    // with `override: { SL, CHAR_LEVEL, BOND_COUNT, BOND_STRENGTH }`, the
    // harness stamps those values into a global registry that this resolver
    // consults BEFORE its switch. Lets tests pin identifiers that CSB would
    // otherwise derive from actor state (CHAR_LEVEL ← class_list, BOND_COUNT
    // ← bond_N) and clobber on every prepareData. Lives at
    // globalThis.__FU_HARNESS_FORMULA_OVERRIDES__; cleared in `finally`.
    const ov = globalThis.__FU_HARNESS_FORMULA_OVERRIDES__;
    if (ov && Object.prototype.hasOwnProperty.call(ov, name)) {
      const n = Number(ov[name]);
      if (Number.isFinite(n)) return n;
    }
    // Caller-injected variables — context the resolver itself can't derive
    // from (actor, payload, skill) alone. Consulted before the switch so a
    // caller can supply identifiers it computes with extra context. First use:
    // skill-targeting's per-candidate `target_filter` injects IS_ALLY / IS_ENEMY
    // (disposition of THIS candidate relative to the reactor — needs the reactor
    // token + allegiance overrides, which the resolver doesn't carry), so a pool
    // filter can express "ally OR debuffed-enemy" in one formula.
    if (vars && Object.prototype.hasOwnProperty.call(vars, name)) {
      const n = Number(vars[name]);
      if (Number.isFinite(n)) return n;
    }
    switch (name) {
      // ── String-valued accessors ─────────────────────────────────────────
      // These return STRINGS (evalNode passes them through uncoerced); use them
      // only with == / != (numeric ops on a string are author error → NaN-safe
      // fold). General building blocks for identity checks against AE-stored data.
      //
      // PERFORMED_SKILL — name of the action currently being performed
      // (payload.sourceSkillName). Present on creature_performs_action / *_uses_item
      // payloads. Pairs with AE_FLAG for "is this the same thing a marker recorded".
      case "PERFORMED_SKILL": return String(payload?.sourceSkillName ?? "");
      // GRANTED_BY — name of the skill that granted the current action as a free one ("" when it was not), e.g.
      // GRANTED_BY == "Counterattack" (Fleeting Moment). Stamped on the CONFIRM payload base (state-handlers actionBase).
      // Falls back to the live action's grant (director ctx.actionResult.freeActionGrant): not every scan payload is
      // built from actionBase.
      case "GRANTED_BY": {
        if (payload?.grantedBy) return String(payload.grantedBy);
        let g = null;
        try { g = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.ctx?.actionResult?.freeActionGrant ?? null; } catch (_e) { g = null; }
        if (!g) return "";
        try { const n = g.sourceItemUuid ? (foundry.utils.fromUuidSync?.(g.sourceItemUuid) ?? fromUuidSync?.(g.sourceItemUuid))?.name : null; if (n) return String(n); } catch (_e) { /* the label */ }
        return String(g.sourceLabel ?? "");
      }
      // AE_FLAG(aeName, flagKey) — the `fabula-ultima-companion` flag `flagKey`
      // off the FIRST non-disabled AE named `aeName` on the actor, as a STRING
      // ("" if the AE or flag is absent). General reader for AE-stored data —
      // e.g. base Dance's repeat-discount compares the single "Dancing" marker's
      // `rememberedAction` (stamped by apply_ae `ae_remember_action`) to the dance
      // being performed now:
      //   AE_FLAG("Dancing","rememberedAction") != PERFORMED_SKILL   → 1 if a DIFFERENT dance.
      // ON_FIELD("Name"): how many tokens on the active canvas belong to an actor
      // (or carry a token name) called Name, case-insensitive. Lets a formula see
      // creatures that are not the actor's own summons - Keren's Last Den of Cinders
      // counts Leichi and Leilan as one parade strike when either is on the field.
      case "ON_FIELD": {
        const want = String(args?.[0] ?? "").trim().toLowerCase();
        if (!want) return 0;
        let n = 0;
        for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
          const td = t?.document; if (!td) continue;
          const an = String(td.actor?.name ?? "").trim().toLowerCase(), tn = String(td.name ?? "").trim().toLowerCase();
          if (an === want || tn === want) n++;
        }
        return n;
      }
      case "AE_FLAG": {
        const aeName = String(args?.[0] ?? "").trim().toLowerCase();
        const key = String(args?.[1] ?? "").trim();
        if (!aeName || !key) return "";
        const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
        const hit = effects.find((e) => !e.disabled && String(e?.name ?? "").trim().toLowerCase() === aeName);
        return String(hit?.flags?.["fabula-ultima-companion"]?.[key] ?? "");
      }
      // Skill level — the ONE rule (shared/skill-level.js → AE gate skillLevelParts):
      // learned level + what worn gear adds. Floored at 1 like the bare base read; a
      // blank or 0 stored level reads as 1 (the old `Number(level) || 1`).
      case "SL": return skillLevelOf(actor, skill, { blankAs: 1, zeroAsBlank: true, floor: 1 });
      // Character (caster) total level — sum of class levels in
      // Fabula Ultima, lives at `actor.system.props.level`. Used by
      // skills that scale on the caster's overall power (Heal's
      // "Skill Enhancement Lv. 20 → 50 / Lv. 40 → 60" tiers, e.g.).
      case "CHAR_LEVEL": return Number(actor?.system?.props?.level ?? actor?.system?.level ?? 0) || 0;
      // Monk Soul Beads (scripts/monk): beads held (Core + Resolve), Resolve alone, the limit (half the WLP die, 3-6).
      case "MONK_BEADS": case "MONK_RESOLVE": case "MONK_BEAD_LIMIT": {
        const mb = actor?.flags?.["fabula-ultima-companion"]?.monkBeads ?? null;
        if (name === "MONK_BEAD_LIMIT") { const d = Number(actor?.system?.props?.wlp_current) || Number(actor?.system?.props?.wlp_base) || 6; return Math.max(3, Math.min(6, Math.floor(d / 2))); }
        if (!mb?.active) return 0;
        return name === "MONK_RESOLVE" ? (Number(mb.resolve) || 0) : (Number(mb.core) || 0) + (Number(mb.resolve) || 0);
      }
      // Number of DISTINCT classes the caster owns — reads the CSB `class_list`
      // dynamic table (rows { $deleted, class_name, level }), unioning class_name
      // case-insensitively. Backs Ring of Onions ("+2 max HP/MP per distinct
      // class"). 0 if the actor carries no class_list.
      case "CLASS_COUNT": return countDistinctClasses(actor);
      // Invoker wellsprings — is the given element's wellspring available to THIS
      // actor? 1 = available (gate passes), 0 = not. Field actor's flag ∪ the
      // actor's own flag (see wellspringAvailable). Used by the Invocation menu's
      // per-option condition_formula alongside the SL tier gate. The five RAW
      // scene wellsprings plus Moon (dark) / Sun (light) for Wheel of Moon and Sun.
      case "WELLSPRING_AIR_AVAILABLE":   return wellspringAvailable("air", actor);
      case "WELLSPRING_EARTH_AVAILABLE": return wellspringAvailable("earth", actor);
      case "WELLSPRING_FIRE_AVAILABLE":  return wellspringAvailable("fire", actor);
      case "WELLSPRING_BOLT_AVAILABLE":  return wellspringAvailable("bolt", actor);
      case "WELLSPRING_ICE_AVAILABLE":   return wellspringAvailable("ice", actor);
      case "WELLSPRING_DARK_AVAILABLE":  return wellspringAvailable("dark", actor);
      case "WELLSPRING_LIGHT_AVAILABLE": return wellspringAvailable("light", actor);
      // How many wellsprings THIS actor can draw from right now (field ∪ self).
      case "WELLSPRING_COUNT": {
        const elems = ["air", "earth", "fire", "bolt", "ice", "dark", "light", "poison"];
        return elems.reduce((n, e) => n + (wellspringAvailable(e, actor) ? 1 : 0), 0);
      }
      // Number of ENABLED effects on the Field actor (0 when there is no Field).
      case "FIELD_EFFECT_COUNT": {
        const f = fieldActor();
        return f ? Array.from(f.effects ?? []).filter((e) => e && e.disabled !== true).length : 0;
      }
      // Reactor resources
      // MP this actor has spent on SPELL actions so far THIS turn (Bimagus).
      // Combat-scoped, per-actor state the resolver can't derive from `actor`
      // alone, so it reads the ambient active dCombat (set in
      // DirectorCombat.start / cleared on stop). 0 out of combat or pre-spend.
      case "MP_SPENT_THIS_TURN":
        return Number(globalThis.__fudActiveDCombat?.spellMpSpentThisTurn?.(actor?.id) ?? 0) || 0;
      // 1 when it is currently THIS actor's turn, else 0. Reads the ambient
      // dCombat's current combatant (same source as MP_SPENT_THIS_TURN). Powers
      // off-turn bonuses — Viper Bone deals +5 "as long as it's not your turn",
      // authored as `IS_MY_TURN == 0`. Returns 0 out of combat / between turns,
      // so an off-turn gate reads as true there; a `== 1` gate fails closed.
      // Turns this actor still has THIS round (the DirectorCombat counter). RAW
      // "an ally who has yet to take a turn during this round" (Stolen Time,
      // Ouroboros Dance) is `TURNS_REMAINING > 0`; take_turn_next itself GRANTS
      // a turn when none remain, so the filter is the only thing that enforces
      // it. 0 outside a conflict.
      case "TURNS_REMAINING": {
        const dc = globalThis.__fudActiveDCombat ?? null;
        const mine = String(actor?.id ?? "").trim();
        if (!dc || !mine) return 0;
        // The test harness's synthetic combat answers through turnsRemainingFor
        // (it deliberately publishes no `combatants`); a real DirectorCombat does not.
        if (typeof dc.turnsRemainingFor === "function") return Math.max(0, Number(dc.turnsRemainingFor(mine)) || 0);
        const c = (dc.combatants ?? []).find((x) => String(x?.actorId ?? "").trim() === mine);
        return Math.max(0, Number(c?.turnsRemaining ?? 0) || 0);
      }
      // ACTED_THIS_ROUND: 1 when take_turn_next would REFUSE this actor (took its turn this round and has
      // none left, or is acting now). SAME predicate as the RESOLVE refusal (take-turn-next-rules.js).
      // RAW "who has yet to take a turn during this round" = `ACTED_THIS_ROUND == 0`. Players have no dCombat:
      // compose-action injects the GM-baked value via `vars`. Neither available -> 0 (open; RESOLVE refusal is the gate).
      case "ACTED_THIS_ROUND": {
        const dc = globalThis.__fudActiveDCombat ?? null;
        if (!dc || !actor) return 0;
        if (typeof dc.actedThisRoundFor === "function") return dc.actedThisRoundFor(String(actor.id ?? "")) ? 1 : 0; // harness
        return actedThisRound(dc, combatantForActor(dc, actor));
      }
      // ON_MY_TURN — IS_MY_TURN, PLUS the turn_end window of this creature's own
      // turn. TURN_END advances the BD (dCombat.current → null) BEFORE the
      // turn_end reaction window runs, so a turn-edge act ("before or after an
      // action, on your turn" — willingly dismissing an Arcanum) reads
      // IS_MY_TURN 0 there. Between turns, the window's acting actor is the
      // director's standalonePayload.actingActorUuid. Kept separate from
      // IS_MY_TURN so existing `IS_MY_TURN == 0` gates (Viper Bone) don't move.
      // Arcane Circle gates on it.
      case "ON_MY_TURN": {
        const cur = globalThis.__fudActiveDCombat?.current ?? null;
        const mine = String(actor?.id ?? "").trim();
        if (!mine) return 0;
        if (cur) return String(cur.actorId ?? "").trim() === mine ? 1 : 0;
        try {
          const dctx = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.ctx ?? null;
          if (String(dctx?.standaloneTrigger ?? "") !== "turn_end") return 0;
          const ending = String(dctx?.standalonePayload?.actingActorUuid ?? "").trim();
          if (!ending) return 0;
          if (ending === String(actor?.uuid ?? "")) return 1;
          const a = _resolveActorByUuidSync(ending);
          return a && (a.uuid === actor?.uuid || a.id === mine) ? 1 : 0;
        } catch { return 0; }
      }
      case "IS_MY_TURN": {
        const cur = globalThis.__fudActiveDCombat?.current ?? null;
        const mine = String(actor?.id ?? "").trim();
        if (!cur || !mine) return 0;
        return String(cur.actorId ?? "").trim() === mine ? 1 : 0;
      }
      // How many times this actor has ALREADY hit the subject target during the
      // current turn (Champion Gloves +5 damage each, Hot Pants +1 accuracy
      // each). Turn-scoped and per-target; the tally is bumped after an action
      // resolves, so this reads hits that landed BEFORE the in-flight one — the
      // only reading accuracy can honor. Distinct from HIT_COUNT, which counts
      // targets struck by the CURRENT action.
      case "HITS_ON_TARGET_THIS_TURN": {
        const tok = String(payload?.subjectTokenUuid ?? payload?.targetTokenUuid ?? "").trim();
        if (!tok) return 0;
        return Number(globalThis.__fudActiveDCombat?.hitsOnTargetThisTurn?.(actor?.id, tok) ?? 0) || 0;
      }
      // TOTAL MP cost of the spell that just resolved — stamped on the
      // creature_completes_spell payload (Bimagus sizes its 2nd free cast off
      // this: "2nd spell ≤ ½ the first"). 0 when not in that reaction context.
      // "Total" is RAW's word: printed cost FOLDED with adjust_cost overrides,
      // so a Cataclysm overcharge counts (a 10 MP spell raised +10 reports 20).
      // Correct for a free cast too — free_of_cost skips the DEBIT, it is not a
      // cost override. See the stamp site in state-handlers for the full rule.
      case "LAST_SPELL_MP":
        return Number(payload?.lastSpellMp ?? 0) || 0;
      // Predicted damage THIS reactor is about to take from the in-flight action,
      // stamped on the pre-resolve `creature_targeted_by_action` payload (the
      // subject's own perTargetResults.damage at CONFIRM). Lets a DEFENDER
      // incoming-damage reaction gate on "am I actually being damaged?" — a
      // beneficial/non-damaging action that merely TARGETS the reactor (Cleanse,
      // Heal, buffs) or an attack that misses/is nullified predicts 0, so the
      // reaction stays dormant. Matches RAW "when you take damage" (Ninja Log).
      // 0 outside that trigger (payload doesn't carry it), so a stray gate is safe.
      // The whole action's damage, every target hit added up (creature_will_deal_damage payload): Symbol of Elements.
      case "ACTION_TOTAL_DAMAGE":
        return Math.max(0, Number(payload?.actionTotalDamage ?? 0) || 0);
      case "INCOMING_DAMAGE":
        return Math.max(0, Number(payload?.incomingDamage ?? 0) || 0);
      // On a creature_takes_damage row: 1 when the action landing this hit picked
      // the reactor as its only target, 0 for an area hit or a non-action source.
      case "HIT_ACTION_AIMED_AT_ME":
        return payload?.actionAimedAtMe === true ? 1 : 0;
      // Native resource cost of the in-flight action, stamped on the pre-resolve
      // `creature_performs_action` payload (ar.costSerialized at CONFIRM). Lets a
      // performer-side cost reaction gate on "am I paying a cost, and how much?" —
      // Fugitive Experiment ("suffer 1d8 Instability to ignore a ≤100 HP/MP/IP cost").
      // 0 outside that trigger (payload doesn't carry it), so a stray gate is safe.
      case "ACTION_COST_HP": return Math.max(0, Number(payload?.costHp ?? 0) || 0);
      // ⚠ AMOUNT, NOT A FLAG. `ACTION_COST_MP` parses like "does the action cost
      // MP?" but it returns the cost itself. For "does it cost anything",
      // compare: `> 0` (Fugitive Experiment:
      // `ACTION_COST_TOTAL > 0 && ACTION_COST_TOTAL <= 100`).
      //
      // CANONICAL family: ACTION_COST_HP / _MP / _IP / _TOTAL, all reading
      // `costHp`/`costMp`/`costIp` off the shared actionBase. The legacy
      // `ACTION_MP_COST` spelling (and its rival `actionMpCost` payload field)
      // was the odd one out; both were collapsed into this family 2026-08-02.
      case "ACTION_COST_MP": return Math.max(0, Number(payload?.costMp ?? 0) || 0);
      case "ACTION_COST_IP": return Math.max(0, Number(payload?.costIp ?? 0) || 0);
      case "ACTION_COST_TOTAL":
        return Math.max(0,
          (Number(payload?.costHp ?? 0) || 0)
          + (Number(payload?.costMp ?? 0) || 0)
          + (Number(payload?.costIp ?? 0) || 0));
      // EFFECTIVE cost = base folded with adjust_cost overrides (overcharge /
      // discount / waive) via computeEffectiveCost — the amount actually PAID.
      // Stamped on the payload (`effectiveCost*`) wherever the override is known
      // (RESOLVE / card-mutation contexts); falls back to the base cost when no
      // override has been computed yet (e.g. the card-build performer scan), so a
      // gate reading this is always safe. Use these (not ACTION_COST_*) when a gate
      // must respect Cataclysm-style overcharge.
      case "ACTION_EFFECTIVE_COST_HP": return Math.max(0, Number(payload?.effectiveCostHp ?? payload?.costHp ?? 0) || 0);
      case "ACTION_EFFECTIVE_COST_MP": return Math.max(0, Number(payload?.effectiveCostMp ?? payload?.costMp ?? 0) || 0);
      case "ACTION_EFFECTIVE_COST_IP": return Math.max(0, Number(payload?.effectiveCostIp ?? payload?.costIp ?? 0) || 0);
      case "ACTION_EFFECTIVE_COST_TOTAL":
        return Math.max(0,
          (Number(payload?.effectiveCostHp ?? payload?.costHp ?? 0) || 0)
          + (Number(payload?.effectiveCostMp ?? payload?.costMp ?? 0) || 0)
          + (Number(payload?.effectiveCostIp ?? payload?.costIp ?? 0) || 0));
      case "CUR_HP": return readProp(actor, "current_hp");
      case "MAX_HP": return readProp(actor, "max_hp");
      case "CUR_MP": return readProp(actor, "current_mp");
      case "MAX_MP": return readProp(actor, "max_mp");
      case "CUR_IP": return readProp(actor, "current_ip");
      case "MAX_IP": return readProp(actor, "max_ip");
      // Fabula Points held (resources.js `fp` → fabula_point). Gates a reaction that
      // SPENDS one ("spend 1 Fabula Point to hold on at 1 HP" — Plot Armor), so the
      // offer never appears to a creature that cannot pay.
      case "CUR_FP": return readProp(actor, "fabula_point");
      // Remaining shield buffer (shield_value resource). Symmetric read-token for
      // the grant/set_resource "shield" writers (resources.js) — nothing else
      // could read the live shield before this. Powers "consume any remaining
      // Shield to deal damage equal to the amount consumed" (Geist's Shadow Wall):
      // a round_end row reads CUR_SHIELD for the AoE amount, then zeroes it.
      case "CUR_SHIELD": return readProp(actor, "shield_value");
      // Boss Zero Power pool (Fafnir). CUR_ZERO_POWER / ZERO_POWER read the
      // current stack count; used to cap an accumulator trigger (Zero Trigger:
      // Suffering gains ZP only while ZERO_POWER < 3).
      case "ZERO_POWER":
      case "CUR_ZERO_POWER": return readProp(actor, "zero_power_value");
      case "MAX_ZERO_POWER": return readProp(actor, "max_zero");
      // ── creature_check_adjusted identifier kit ──────────────────────
      // Reusable surface for "a reactive intervention changed a check".
      // Read off the creature_check_adjusted payload; default 0 when the
      // reactor evaluates outside that trigger (so a stray gate is safe).
      //   causer  = who applied the intervention (reroll / +acc / −DEF …)
      //   subject = whose check it is (the action-taker / checker)
      //   target  = for a per-target attack flip, which target moved
      // 1 if THIS reactor is the one who adjusted the check (Foresight:
      // "when Hina changes the outcome"). Works for self-flips AND observer
      // flips (Hina rerolls an ally's check) — the dispatch fires on the
      // causer too, not just the subject.
      case "CHECK_ADJUSTED_BY_ME":
        return (payload?.causerActorUuid && payload.causerActorUuid === actor?.uuid) ? 1 : 0;
      // 1 if it was MY OWN check that got adjusted (react to being meddled with).
      case "CHECK_ADJUSTED_ON_MINE":
        return (payload?.subjectActorUuid && payload.subjectActorUuid === actor?.uuid) ? 1 : 0;
      // 1 if the adjustment actually changed the result (pass↔fail / miss↔hit).
      // Foresight pairs this with CHECK_ADJUSTED_BY_ME so a non-flipping tweak
      // (e.g. +accuracy on an already-hitting target) grants nothing.
      case "CHECK_RESULT_CHANGED":
        return payload?.resultChanged ? 1 : 0;
      // 1 if a per-target attack flip landed on ME (an attack got flipped onto
      // me, or my defence change moved my own slot). target-scope only.
      case "CHECK_ADJUST_AGAINST_ME":
        return (payload?.targetActorUuid && payload.targetActorUuid === actor?.uuid) ? 1 : 0;
      // Direction of the change relative to the subject's success.
      case "CHECK_ADJUST_IMPROVED":
        return payload?.direction === "improved" ? 1 : 0;
      case "CHECK_ADJUST_WORSENED":
        return payload?.direction === "worsened" ? 1 : 0;
      // Signed change in the check total (after − before). Lets a future skill
      // scale by how much the check moved.
      case "CHECK_TOTAL_DELTA":
        return (Number(payload?.after?.total) || 0) - (Number(payload?.before?.total) || 0);
      // Status / bond counts
      case "STATUS_COUNT": return countStatusDebuffs(actor);
      // Distinct debuff TYPES across all enemy combatants (Zero Trigger:
      // Strategy — "two or more DIFFERENT status effects"). Unions identities,
      // so two Dazed enemies = 1, one Dazed + one Slow = 2.
      case "ENEMY_DISTINCT_STATUS_COUNT": return countEnemyDistinctStatuses(actor);
      // Number of DIFFERENTLY-NAMED buffs across the actor and its allies
      // (Commander Banner "the amount of buff with different name affecting all
      // your ally").
      case "ALLY_DISTINCT_BUFF_COUNT": return countAllyDistinctBuffs(actor);
      // 1 if ANY enemy combatant is currently in Crisis, else 0 (Fafnir's
      // "Zero Trigger: Suffering" — gain Zero Power at any turn start while an
      // enemy is bloodied). Crisis = the canonical "Crisis" AE (crisis-reactor).
      case "ENEMY_IN_CRISIS":
      case "ANY_ENEMY_IN_CRISIS": return anyEnemyInCrisis(actor) ? 1 : 0;
      // Number of ENEMY creatures on the scene relative to the reactor — the
      // plain head-count behind Army Wrecker's Overflow ("+1 Accuracy per
      // enemy"). Same enemy enumeration as ENEMY_DISTINCT_STATUS_COUNT /
      // ENEMY_IN_CRISIS (enemyActorsOf: combat roster, canvas-token fallback).
      // 0 out of combat.
      case "ENEMY_COUNT": return enemyActorsOf(actor).length;
      // Opponents that are Flying right now / that are not. Same roster as
      // ENEMY_COUNT_LACKING_ (directorOpponentsOf: living, visible, targetable, the
      // Battle Director's dCombat; 0 with no director), and the same Flying read as
      // the melee range gate (snapshot.targetIsFlying: item-granted transfer AEs
      // count, a Grounded AE suppresses it). Backs Asura's "only flyers are left →
      // Sword Enchant - Air" pattern row: `ENEMY_COUNT_FLYING > 0 && ENEMY_COUNT_GROUNDED == 0`.
      case "ENEMY_COUNT_FLYING": return directorOpponentsOf(actor).filter(_actorIsFlying).length;
      case "ENEMY_COUNT_GROUNDED": return directorOpponentsOf(actor).filter((a) => !_actorIsFlying(a)).length;
      // Opponents the reactor can TARGET that are player characters (the one
      // definition _isPlayerCharacterActor, shared with IS_PLAYER_CHARACTER below).
      // Same roster as ENEMY_COUNT_FLYING (directorOpponentsOf: living, visible, the
      // Battle Director's dCombat), so a creature the reactor's side cannot target
      // (Nox Servant `opponent` block, `cannot_be_targeted_by: any`) is never counted.
      // FOLD: no active director -> 0, so a `>= 1` gate fails CLOSED. Backs Wailing
      // Inhale's "someone legal to breathe on" gate (2026-12-05 Option 2 ruling).
      case "ENEMY_PLAYER_CHARACTER_COUNT": return directorOpponentsOf(actor).filter(_isPlayerCharacterActor).length;
      // Ally head-count / any-ally-in-Crisis, relative to the reactor (strict
      // same-sign disposition, self excluded). Backs the Guest system's heal
      // gate. Same enumeration as ENEMY_COUNT, mirrored to the ally side.
      case "ALLY_COUNT": return allyActorsOf(actor).length;
      // Allies (self excluded) carrying at least one debuff status. Backs the
      // Fey Wanderer Fairy's "every 2 rounds, cleanse instead — if any ally has a
      // debuff, else heal" split (two rows gated == 0 / >= 1).
      case "ALLY_DEBUFFED_COUNT": return allyActorsOf(actor).filter((a) => countStatusDebuffs(a) > 0).length;
      case "ANY_ALLY_HAS_DEBUFF": return allyActorsOf(actor).some((a) => countStatusDebuffs(a) > 0) ? 1 : 0;
      // What a debuff CLEANSE (remove_ae filter_tag "debuff") could actually take:
      // the counters above also count Virus (uncleansable) and clocks, so a cleanse
      // gated on them can fire and remove nothing. Same rule as the removal
      // (ae-cleanse-rules.js). Backs the Fairy's Purifying Glow.
      case "CLEANSABLE_DEBUFF_COUNT": return cleansableDebuffCount(actor);
      case "ANY_ALLY_HAS_CLEANSABLE_DEBUFF": return allyActorsOf(actor).some((a) => cleansableDebuffCount(a) > 0) ? 1 : 0;
      // Good effects a dispel could strip from the other side, every copy counted (Mercy on three
      // allies = 3). Same roster as ENEMY_COUNT_FLYING (living, visible, targetable). Gates Fafnir's
      // Spellbreaker so a party that stacks buffs gets them stripped, and one support never does.
      case "ENEMY_DISPELLABLE_BUFF_COUNT": return directorOpponentsOf(actor).reduce((n, a) => n + dispellableBuffCount(a), 0);
      // An ally (self excluded) a heal would help: alive, below max HP, and not one healing hurts
      // (Undead / Zombie). Backs the Fairy's Fey Light row + its one turn-end trigger (user 2026-12-05):
      // "skip when nobody is hurt", so the free action never lands on a GM compose menu.
      case "ANY_ALLY_HURT": return allyActorsOf(actor).some((a) => {
        const cur = Number(a?.system?.props?.current_hp ?? 0) || 0;
        const max = Number(a?.system?.props?.max_hp ?? 0) || 0;
        return cur > 0 && cur < max && !isHealReversedActor(a);
      }) ? 1 : 0;
      // Side AVERAGE total level, and the enemy Champion head-count. Backs the
      // Run Away objective, whose Group Check DL is a ladder over the level gap
      // (`7 + 3*(GAP >= 1) + 3*(GAP >= 10)` with GAP = ENEMY_AVG − PARTY_AVG),
      // and whose availability gate is `ENEMY_BOSS_COUNT == 0`.
      //
      // PARTY_AVG_LEVEL INCLUDES the caster. allyActorsOf excludes self by
      // construction (`a === actor` skip), which is right for "how many allies
      // do I have" and wrong for "what is my side's average" — the runner is on
      // their own side. ENEMY_AVG_LEVEL needs no such fix-up.
      //
      // Every actor in this world carries system.props.level, NPCs included, so
      // both sides are readable with no fallback. A side with nobody on it
      // averages 0 rather than dividing by zero.
      case "PARTY_AVG_LEVEL": return avgLevelOf([actor, ...allyActorsOf(actor)]);
      case "ENEMY_AVG_LEVEL": return avgLevelOf(enemyActorsOf(actor));
      case "ENEMY_BOSS_COUNT":
        return enemyActorsOf(actor).filter((a) => {
          const v = a?.system?.props?.isBoss;
          return v === true || String(v ?? "").trim().toLowerCase() === "true";
        }).length;
      // Live Clock System clocks this creature could spend an action on — ACTIVE,
      // visible to them, and flagged `requiresAction`. Gates the Clock
      // Interaction objective so its row dims honestly ("nothing to interact
      // with") instead of opening an empty picker and burning the turn.
      // 0 when the clock system isn't loaded, which is the safe direction.
      case "ACTIONABLE_CLOCK_COUNT": return actionableClockCount();
      // Battle rituals (battle-ritual.js). Gates for Begin / Channel / Complete Ritual.
      case "RITUAL_DISCIPLINE_COUNT": return disciplinesForActor(actor).length;
      case "RITUAL_IN_PROGRESS": return battleRitualOf(actor) ? 1 : 0;
      case "RITUAL_READY": return ritualReady(actor) ? 1 : 0;
      case "RITUAL_CLOCK_COUNT": return ritualClockCount();
      case "ALLY_IN_CRISIS":
      case "ANY_ALLY_IN_CRISIS": return anyAllyInCrisis(actor) ? 1 : 0;
      // 1 if an ALLY who is THIS actor's focus (carries a Focus AE — status
      // fud-focus — that this actor applied) is currently in Crisis, else 0.
      // Life Transference's eligibility half: "you may heal yourself or an ALLY
      // who is your focus, IF in Crisis" → gate the reaction on
      // `HAS_STATUS_CRISIS == 1 || MY_FOCUS_IN_CRISIS == 1` (self OR ally-focus).
      // Ally-restricted because the focus can be an enemy (Cognitive Focus may
      // mark a Dazed/Enraged/Shaken enemy) but Life Transference only heals an
      // ally focus. Per-applier match (actorHasNamedStatusFromApplier) so a
      // sibling Esper's focus doesn't qualify.
      case "MY_FOCUS_IN_CRISIS": return myFocusInCrisis(actor, payload) ? 1 : 0;
      // 1 if this actor currently has an Arcanum MERGED — an active AE flagged
      // `fabula-ultima-companion.arcanumMerge` (the Arcanist merge/marker AE).
      // Powers Bind and Summon's dynamic card cost (summoning costs MP; while
      // merged the action is Pulse/Dismiss, which are free) and any "while
      // merged" gate. General, not per-Arcanum.
      case "ARCANUM_MERGED": return actorHasArcanumMerge(actor) ? 1 : 0;
      // Quick Summoning dismiss lock on the merged Arcanum (arcanumQuickSummonLock):
      // 1 while "you cannot willingly dismiss that Arcanum until the start of your
      // next turn". Gates the merge AE's turn_start/turn_end dismiss offer.
      case "ARCANUM_DISMISS_LOCKED": return arcanumQuickSummonLock(actor).locked ? 1 : 0;
      // 1 when this summoning's dismiss EFFECT is unavailable (both Quick
      // Summoning options, no Revelation-in-Crisis): a willing dismiss only unmerges.
      case "ARCANUM_DISMISS_EFFECT_LOCKED": return arcanumQuickSummonLock(actor).noEffect ? 1 : 0;
      // Number of live summons (incl. phantasms) THIS actor put on the field —
      // tokens flagged summonedBy == me + isSummon/isPhantasm. Gates Create
      // Phantasm: Strike's "Command an existing Phantasm" menu option
      // (OWN_SUMMON_COUNT >= 1). General (not per-skill); reused for the 4-cap.
      case "OWN_SUMMON_COUNT": return ownSummonCount(actor);
      // Number of NUMEN summons (actor.system.props.isNumen) THIS actor has out —
      // gates Create Phantasm: Numen to one Numen (availability_formula
      // "OWN_NUMEN_COUNT == 0"). Subset of OWN_SUMMON_COUNT.
      case "OWN_NUMEN_COUNT": return ownSummonCount(actor, { numenOnly: true });
      // Live reanimated MINIONS on the field (Birth of the Cruel), by the
      // `cloneActorUuid` token flag. Deliberately NOT the same question as
      // OWN_PERSISTENT_SUMMON_COUNT, which counts the persisted world Actor
      // whether or not it is anywhere on a canvas.
      //
      // 🩸 Use THIS one to gate anything that then resolves `own_minions`. The
      // raise gate wants the persistent count (a standing minion blocks a second
      // raise even between battles); a turn_end free-action grant wants this one,
      // because a gate that passes while the performer resolves nothing used to
      // hand the SUMMONER the free action instead (that fallback now aborts, but
      // the gate should still not disagree with the ref it feeds).
      // `ownMinionCount` walks the SAME list `own_minions` does, in the same
      // precedence — see its note for why sharing the discriminator was not enough.
      case "OWN_MINION_COUNT": return ownMinionCount(actor);
      // Number of PHANTASM summons (token flag isPhantasm) THIS actor has out —
      // gates the regular Create Phantasm skills to a 3-Phantasm cap
      // ("OWN_PHANTASM_COUNT < 3"). Excludes the Numen, which is a full own-turn
      // summon (no isPhantasm flag) and carries its own one-of-a-kind limit.
      case "OWN_PHANTASM_COUNT": return ownSummonCount(actor, { phantasmOnly: true });
      // Number of PERSISTENT-summon minions this actor owns — world Actors flagged
      // `isPersistentSummon` + `summonOwnerActorUuid == me`. Unlike OWN_SUMMON_COUNT
      // (LIVE tokens only, and includes phantasms), this counts the persisted Actor
      // so a standing minion blocks a second raise whether or not it's currently on
      // the field (between battles / not yet re-added), and Phantasms never count.
      // Birth of the Cruel's authoritative one-at-a-time gate
      // (OWN_PERSISTENT_SUMMON_COUNT == 0) — independent of the Grave Toll AE, which
      // can desync from the minion.
      case "OWN_PERSISTENT_SUMMON_COUNT": return ownPersistentSummonCount(actor);
      // 1 when this actor already has a COMPANION — a standing one linked to it
      // (Faithful Companion) or a gear-granted one on the field (the Mantle's
      // Spirit Hawk). The one-companion house rule's gate, readable by data:
      // Summon Spirit Hawk's availability_formula is `HAS_COMPANION == 0`.
      case "HAS_COMPANION": return companionOf(actor?.uuid) ? 1 : 0;
      case "BOND_STRENGTH": return bondStrengthTowardSubject(actor, payload);
      case "BOND_COUNT": return countBondSlots(actor);
      case "BOND_COUNT_ADMIRATION": return countBondsByEmotion(actor, "admiration");
      case "BOND_COUNT_INFERIORITY": return countBondsByEmotion(actor, "inferiority");
      case "BOND_COUNT_LOYALTY":    return countBondsByEmotion(actor, "loyalty");
      case "BOND_COUNT_MISTRUST":   return countBondsByEmotion(actor, "mistrust");
      case "BOND_COUNT_AFFECTION":  return countBondsByEmotion(actor, "affection");
      case "BOND_COUNT_HATRED":     return countBondsByEmotion(actor, "hatred");
      // Strongest Bond the reactor holds toward ANYONE (Withstand: "SL multiplied by
      // the highest strength among your Bonds"). Strength = emotion count; prop slots
      // always carry 3 entries with blanks, hence filter(Boolean).
      case "BOND_STRENGTH_MAX":
        return getBondSlots(actor).reduce((m, s) => Math.max(m, s.emotions.filter(Boolean).length), 0);
      // The SUBJECT's strongest Bond toward anyone — "invoke one of THEIR Bonds"
      // (My Trust in You). BOND_STRENGTH_MAX reads the reactor; an observer
      // reaction needs the performer, which the payload carries as the subject.
      case "SUBJECT_BOND_STRENGTH_MAX": {
        const ref = payload?.subjectActorUuid ?? payload?.sourceActorUuid ?? null;
        const s = ref ? _resolveActorByUuidSync(String(ref)) : null;
        return s ? getBondSlots(s).reduce((m, b) => Math.max(m, b.emotions.filter(Boolean).length), 0) : 0;
      }
      // Strongest Bond the reactor holds toward ANY creature in the trigger's
      // target/hit list (vs BOND_STRENGTH which only reads the single payload
      // subject by name). Resolves each target uuid → actor → name, matched
      // case-insensitively against the reactor's Bond slots; returns the best
      // emotion-count found, else 0. Prefers the HIT list (creatures actually
      // damaged) so "after you deal damage, if Bonded to one of them" gates
      // resolve correctly on multi-target spells whose action-level payload
      // carries no subject name. Used by Agony (Darkblade).
      case "BOND_WITH_ANY_TARGET":
        return bondWithAnyTarget(actor, payload);
      // 1 if the ACTING creature (payload source/subject — e.g. the Heart of
      // Darkness caster) already holds a Bond toward THIS candidate (`actor`),
      // matched by name across BOTH authored prop bonds and AE-carried bonds
      // (getBondSlots unions them). Designed for a `target_filter` on a pick row:
      // "SOURCE_BONDED_TO_ME == 0" excludes creatures the caster is already bonded
      // to, so a HoD-style picker only offers valid (unbonded) targets instead of
      // a creature whose create_bond would no-op. The candidate is `actor`; the
      // caster comes from the trigger payload (self-reaction → source == reactor).
      case "SOURCE_BONDED_TO_ME": {
        if (!actor) return 0;
        const srcRef = payload?.sourceActorUuid ?? payload?.subjectActorUuid ?? null;
        const src = srcRef ? _resolveActorByUuidSync(String(srcRef)) : null;
        if (!src) return 0;
        const slots = getBondSlots(src);
        if (!slots.length) return 0;
        const myNames = [actor.name, actor.token?.name, actor.prototypeToken?.name]
          .filter(Boolean).map((n) => String(n).toLowerCase());
        return slots.some((s) => myNames.includes(String(s.name).toLowerCase())) ? 1 : 0;
      }
      // 1 if THIS candidate (`actor`) holds a Bond toward the ACTING creature
      // (payload source — the caster). Exact MIRROR of SOURCE_BONDED_TO_ME with
      // the bond DIRECTION reversed: SOURCE_BONDED_TO_ME asks "does the caster's
      // bond list name this candidate", BONDED_TO_SOURCE asks "does THIS
      // candidate's bond list name the caster". Reads authored prop bonds + AE
      // bonds via getBondSlots. Designed for a `target_filter` on an ally pick —
      // the RAW "choose an ally that has a Bond towards you" (Unicorn Dance):
      // "BONDED_TO_SOURCE >= 1".
      // Dragon's Gate (2026-12-09): where THIS candidate stands relative to the ACTING creature's
      // face. The source carries `gate_front` (left | right); the candidate carries `battle_side`.
      // IN_FRONT_OF_SOURCE = 1 when they match, BEHIND_SOURCE = 1 when the candidate has a side
      // that is not the front. A candidate with no side, or a source with no face, reads 0 on both.
      // Used as a skill's `target_eligibility` so each of the Gate's moves reaches one side only.
      case "IN_FRONT_OF_SOURCE":
      case "BEHIND_SOURCE": {
        if (!actor) return 0;
        const srcRef = payload?.sourceActorUuid ?? null;
        const src = srcRef ? _resolveActorByUuidSync(String(srcRef)) : null;
        if (!src) return 0;
        const changeOf = (a, key) => {
          const effs = a?.appliedEffects ? Array.from(a.appliedEffects) : (a?.effects?.contents ?? Array.from(a?.effects ?? []));
          for (const ae of effs) { if (!ae || ae.disabled) continue; for (const ch of (ae.changes ?? [])) { if (ch?.key === key) return String(ch.value ?? "").trim().toLowerCase(); } }
          return "";
        };
        const front = changeOf(src, "gate_front"), side = changeOf(actor, "battle_side");
        if (!front || !side || side === "both") return 0;
        return (name === "IN_FRONT_OF_SOURCE" ? side === front : side !== front) ? 1 : 0;
      }
      case "BONDED_TO_SOURCE": {
        if (!actor) return 0;
        const srcRef = payload?.sourceActorUuid ?? payload?.subjectActorUuid ?? null;
        const src = srcRef ? _resolveActorByUuidSync(String(srcRef)) : null;
        if (!src) return 0;
        const slots = getBondSlots(actor);
        if (!slots.length) return 0;
        const srcNames = [src.name, src.token?.name, src.prototypeToken?.name]
          .filter(Boolean).map((n) => String(n).toLowerCase());
        return slots.some((s) => srcNames.includes(String(s.name).toLowerCase())) ? 1 : 0;
      }
      // Like SOURCE_BONDED_TO_ME but only counts a bond that ALREADY carries the
      // HATRED emotion (honoring getBondSlots' AE-override). Heart of Darkness's
      // pick filter uses "SOURCE_HATRED_BOND_TO_ME == 0" so it excludes only
      // creatures the caster already HATES (re-applying would be a no-op) while
      // still offering creatures with a different Bond — whose bond the new
      // Bond of Hatred AE then overrides at runtime.
      case "SOURCE_HATRED_BOND_TO_ME": {
        if (!actor) return 0;
        const srcRef = payload?.sourceActorUuid ?? payload?.subjectActorUuid ?? null;
        const src = srcRef ? _resolveActorByUuidSync(String(srcRef)) : null;
        if (!src) return 0;
        const slots = getBondSlots(src);
        if (!slots.length) return 0;
        const myNames = [actor.name, actor.token?.name, actor.prototypeToken?.name]
          .filter(Boolean).map((n) => String(n).toLowerCase());
        return slots.some((s) =>
          myNames.includes(String(s.name).toLowerCase()) && s.emotions.includes("hatred")
        ) ? 1 : 0;
      }
      // Like SOURCE_BONDED_TO_ME but only counts a bond that carries the
      // AFFECTION emotion (mirror of SOURCE_HATRED_BOND_TO_ME). Follow my lead's
      // ally picker uses "SOURCE_AFFECTION_BOND_TO_ME >= 1" for the RAW "choose
      // one ally you can see towards whom you have a Bond of affection".
      case "SOURCE_AFFECTION_BOND_TO_ME": {
        if (!actor) return 0;
        const srcRef = payload?.sourceActorUuid ?? payload?.subjectActorUuid ?? null;
        const src = srcRef ? _resolveActorByUuidSync(String(srcRef)) : null;
        if (!src) return 0;
        const slots = getBondSlots(src);
        if (!slots.length) return 0;
        const myNames = [actor.name, actor.token?.name, actor.prototypeToken?.name]
          .filter(Boolean).map((n) => String(n).toLowerCase());
        return slots.some((s) =>
          myNames.includes(String(s.name).toLowerCase()) && s.emotions.includes("affection")
        ) ? 1 : 0;
      }
      // Damage-card payload reads (per-target — payload is per-event)
      // RAW_DAMAGE: the PRE-affinity damage this hit WILL deal — available on the
      // pre-resolve creature_will_deal_damage payload (state-handlers stamps
      // rawDamage per target). For conditions that gate on the size of the
      // pending hit, e.g. Chomp's "if the damage dealt is ≥ 100, gain Pierce"
      // (RAW_DAMAGE >= 100). Distinct from DAMAGE_DEALT (post-affinity, set at
      // HP-write on creature_deals_damage).
      case "RAW_DAMAGE":         return Number(payload?.rawDamage) || 0;
      // PREDICTED_DAMAGE: what this hit will take off the target, after its other
      // bonuses, affinity and accepted incoming reductions. Only in the amount of a
      // "final" stage adjust_damage row, which the damage fold sizes per target.
      case "PREDICTED_DAMAGE":   return Number(payload?.predictedDamage) || 0;
      // FINAL_DAMAGE: the outgoing hit AFTER pre-resolve bonuses (add/multiply)
      // but BEFORE the target's affinity — what an attack is about to deal. Set
      // by computeSenderDamageBonuses' keyword-condition pass so a keyword gate
      // (e.g. pierce "FINAL_DAMAGE >= 100") sees the post-multiply value.
      case "FINAL_DAMAGE":       return Number(payload?.finalDamage) || 0;
      case "DAMAGE_DEALT":       return Number(payload?.finalValue) || 0;
      case "DAMAGE_DEALT_TOTAL": return Number(payload?.finalValue) || 0;
      // <RES>_DEALT is the damage the hit DEALT (a Shield buffer's soak included —
      // "half the damage dealt" drains and Fling's copy read it that way). A
      // target that Absorbs the element is HEALED instead (valueDirection
      // "recover", finalValue > 0); that is not damage dealt, so it reads 0 and a
      // drain (Drain Spirit, Draining Kiss, Steal Mana) or a copy (Fling) does not
      // fire off a heal.
      case "HP_DEALT":           return resourceDealt(payload, "hp");
      case "HP_DEALT_TOTAL":     return resourceDealt(payload, "hp");
      case "MP_DEALT":           return resourceDealt(payload, "mp");
      case "MP_DEALT_TOTAL":     return resourceDealt(payload, "mp");
      case "SHIELD_DEALT":       return resourceDealt(payload, "shield");
      case "SHIELD_DEALT_TOTAL": return resourceDealt(payload, "shield");
      // HP the target actually LOST — HP_DEALT minus what a Shield buffer soaked.
      // For rules worded "creatures that lose Hit Points this way" (Quaking Titan).
      case "HP_LOST":            return Math.max(0, resourceDealt(payload, "hp") - (Number(payload?.shieldAbsorbed) || 0));
      // TRIGGER_AMOUNT: the SIZE of the resource change that fired this trigger —
      // `payload.amount`, as stamped by fireResourceChangeTrigger (skill-effects.js).
      // The resource-ledger twin of DAMAGE_DEALT: on `creature_lose_resource` it is
      // how much HP/MP/IP the subject just lost — damage, DoT tick, cost or drain
      // alike, since `reaction_cause_filter` is what narrows that — and on
      // `creature_gain_resource` it is how much was restored. Powers "react in
      // PROPORTION to what you lost" designs: Drakoza's Drako Fury banks the damage
      // taken as Fury charges (`ae_initial_charges: "TRIGGER_AMOUNT"`) and Thrash
      // pays the whole tally back in one swing.
      // Always >= 0 — the direction lives in the trigger NAME, not the sign — and 0
      // outside the resource-ledger triggers, so a stray gate is inert, not wrong.
      case "TRIGGER_AMOUNT": return Math.max(0, Number(payload?.amount ?? 0) || 0);
      // Soul Tithe (Fragment Eater, 2026-11-19). FRAGMENT_HP: the destroyed
      // fragment's HP on a soul_fragment_destroyed reaction (payload.fragmentHp,
      // set by soul-tithe announceDestroyed). CONSUMED_FRAGMENT_HP: the HP of the
      // fragment a consumeFragment row ate earlier in THIS chain (Soul Sever's
      // poison), stashed on the chain-var bag. 0 when absent.
      case "FRAGMENT_HP": return Number(payload?.fragmentHp) || 0;
      case "CONSUMED_FRAGMENT_HP": return Number(payload?._chainVars?.consumed_fragment_hp) || 0;
      // Combat state
      case "ROUND": return Math.max(0, Number(round ?? 0) || 0);
      // IN_CONFLICT: 1 while a director combat exists, INCLUDING the Free Round (round 0, where ROUND is 0);
      // 0 with none. Reads the ambient dCombat (same source as MP_SPENT_THIS_TURN), so it does not depend on
      // the `round` ctx the caller passed. Use it, not `ROUND > 0`, for "only in a battle".
      case "IN_CONFLICT": return globalThis.__fudActiveDCombat ? 1 : 0;
      // The fight's stage as a boss rule counts it (boss-rules/boss-rules.js stage()):
      // Nidhogg = his crystal's crack stage, 0 intact, 1 / 2 / 3 at or below 75 / 50 /
      // 25 % of its HP (design doc §3: each crack unlocks a harder pattern). 0 in any
      // battle no rule claims, so a "BOSS_STAGE >= 2" gate is simply off elsewhere.
      case "BOSS_STAGE": {
        try { return bossStage(globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null); }
        catch { return 0; }
      }
      // returns completed so far: dragon phase N reads N-1; 0 in a battle no rule claims
      case "BOSS_CYCLE": {
        try { return bossCycle(globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null); }
        catch { return 0; }
      }
      // 1 when the acting skill's PRINTED target is a single creature ("One
      // creature", "One Enemy", "Single", "One Random Creature"), else 0. Reads
      // payload.skillTarget (the skill_target text on the CONFIRM actionBase).
      // A weapon target ("One Weapon", "One equipped weapon") is NOT a creature.
      // Rondo of Nightmare: "an offensive spell with a target of One creature".
      case "ACTION_TARGET_TEXT_IS_ONE": {
        const t = String(payload?.skillTarget ?? "").trim().toLowerCase();
        if (!t || /weapon/.test(t)) return 0;
        return (/^one\b/.test(t) && !/^one or more\b/.test(t)) || t === "single" ? 1 : 0;
      }
      // 1 only for the printed target "One creature" (any case): Mathemagic's "a spell with a target of One creature".
      // Narrower than ACTION_TARGET_TEXT_IS_ONE ("One Enemy", "One ally", "One KO Creature" stay out).
      // 1 when the printed target hits a whole side ("All Enemies", "All creatures", "Every enemy"), else 0.
      // 1 when the printed target is drawn at random ("One Random Creature", "Random Enemy"), else 0.
      // Together they mark the moves that ignore a bodyguard the way they ignore Provoke (user rule 2026-11-28):
      // Iron Colossus Auto Protect (2026-12-12) redirects only declared targets.
      case "ACTION_TARGET_TEXT_IS_ALL":
        return /^(all|every)\b/i.test(String(payload?.skillTarget ?? "").trim()) ? 1 : 0;
      case "ACTION_TARGET_TEXT_IS_RANDOM":
        return /\brandom\b/i.test(String(payload?.skillTarget ?? "")) ? 1 : 0;
      case "ACTION_TARGET_TEXT_IS_ONE_CREATURE":
        return /^one creature$/i.test(String(payload?.skillTarget ?? "").trim()) ? 1 : 0;
      case "ACTION_TARGET_COUNT": {
        // creature_targeted_by_action payloads carry only targetTokenUuids.
        const t = payload?.targets ?? payload?.targetTokenUuids;
        return Array.isArray(t) ? t.length : 0;
      }
      // How many EXTRA targets an add_target purchase is adding — the multiplier
      // for a "pay per extra target" surcharge (Linked Invocation: 10 MP each,
      // up to SL). Read in two places, hence two sources:
      //   • in-chain, right after add_target ran → the live `_preRoll` sink;
      //   • at card-mutation Phase 2c, which resolves against `payloadAtFire`
      //     → the count onAddTargetApply stamped there once the picks resolved.
      // Before any pick exists (the pre-picker affordability gate) it means "one
      // increment" — the gate's actual question is "can you afford to buy at
      // least one?", so 1 is the right answer there, not 0.
      case "ADDED_TARGET_COUNT": {
        const stamped = Number(payload?._addedTargetCount);
        if (Number.isFinite(stamped)) return Math.max(0, stamped);
        const sink = payload?._preRoll?.addedTokenUuids;
        if (Array.isArray(sink)) return sink.length;
        return 1;
      }
      // Boolean (1/0) alias for ACTION_TARGET_COUNT == 1 — reads cleaner
      // in gates like Cheap Shot's "SINGLE_TARGET_ATTACK && ..." than
      // the equality check. Returns 1 if exactly one target was selected.
      case "SINGLE_TARGET_ATTACK": {
        const t = payload?.targets;
        return Array.isArray(t) && t.length === 1 ? 1 : 0;
      }
      // 1 if the acting creature (reactor) is among the action's own targets,
      // else 0. Reads the action target list (token OR actor uuids resolve).
      // Used by Nocebo Weapon to grant its free attack only when you imbue your
      // OWN weapon (cast on self) — skipped when cast on an ally.
      // The highest level among the action's own targets (0 with none) — a cost that grows with the target, e.g.
      // Disarming Rhetoric's "20 + half that creature's level" MP. Reads the same target list as ACTION_TARGETS_SELF.
      case "ACTION_TARGET_LEVEL": {
        const list = payload?.targetActorUuids ?? payload?.targets
          ?? payload?.targetTokenUuids ?? payload?.actionTargetUuids
          ?? (payload?.targetUuid ? [payload.targetUuid] : []);
        let best = 0;
        for (const ref of (Array.isArray(list) ? list : [])) {
          const a = _resolveActorByUuidSync(String(ref?.actorUuid ?? ref?.tokenUuid ?? ref));
          const lv = Number(a?.system?.props?.level ?? a?.system?.level ?? 0) || 0;
          if (lv > best) best = lv;
        }
        return best;
      }
      case "ACTION_TARGETS_SELF": {
        if (!actor) return 0;
        const list = payload?.targetActorUuids ?? payload?.targets
          ?? payload?.targetTokenUuids ?? payload?.actionTargetUuids
          ?? (payload?.targetUuid ? [payload.targetUuid] : []);
        const selfUuid = String(actor.uuid ?? "");
        const selfId = String(actor.id ?? "");
        for (const ref of (Array.isArray(list) ? list : [])) {
          const s = String(ref);
          if (selfUuid && s === selfUuid) return 1;
          const a = _resolveActorByUuidSync(s);
          if (a && (a.uuid === actor.uuid || (selfId && a.id === selfId))) return 1;
        }
        return 0;
      }
      // 1 when the action that fired this trigger targets at least one ENEMY of
      // `actor` — "when you perform an action that targets an enemy"
      // (Invisibility Cloak: acting against a foe breaks the stealth it granted).
      // Reads the same payload target list as ACTION_TARGETS_SELF, then classifies
      // each target by combat DISPOSITION exactly as enemyActorsOf does
      // (opposing sign, guests excluded), so ally-only and self-only actions
      // correctly read 0. Distinct from reaction_source: "enemy", which asks who
      // the REACTOR is relative to the actor — this asks who the ACTION hits.
      // Returns 0 when no target list is threaded, so an untargeted action never
      // trips an "acted against a foe" gate.
      case "ACTION_TARGETS_ENEMY": {
        if (!actor) return 0;
        const list = payload?.targetActorUuids ?? payload?.targets
          ?? payload?.targetTokenUuids ?? payload?.actionTargetUuids
          ?? (payload?.targetUuid ? [payload.targetUuid] : []);
        if (!Array.isArray(list) || !list.length) return 0;
        const myDisp = _combatDisposition(actor);
        if (myDisp == null) return 0;
        for (const ref of list) {
          const a = _resolveActorByUuidSync(String(ref));
          if (!a || a === actor || a.uuid === actor.uuid) continue;
          if (_isUntargetable(a)) continue;          // guest is inert — never a foe
          if (_noxOpponentBlockedFor(a, actor, { performerDisp: myDisp, targetDisp: _combatDisposition(a) })) continue; // Nox Servant
          const d = Number(_combatDisposition(a));
          if (!Number.isFinite(d)) continue;
          if (d * myDisp < 0) return 1;            // opposing sign => enemy
        }
        return 0;
      }
      // Status (debuff) count on the trigger's SUBJECT creature — the
      // target of the action that fired the trigger. Used by per-target
      // damage reactions like Cheap Shot's "deal +X if target is statused".
      // Reads from payload.subjectActorUuid (the trigger payload's
      // canonical subject identifier — populated by per-target firing
      // sites like creature_will_deal_damage). Falls back to 0 if no
      // subject is threaded — fail-safe for triggers without a subject.
      // Number of the six core status effects (Slow/Dazed/Weak/Shaken/Enraged/
      // Poisoned) that the resolver's `actor` AND the trigger's SUBJECT both
      // carry. Per-candidate in a target_filter: Fell Resonance's "each other
      // enemy that has at least one status effect in common with it" is
      // `SHARES_STATUS_WITH_SUBJECT >= 1`. Spell conditions (Blind, Muddle) are
      // deliberately NOT status effects here. 0 when no subject is threaded.
      case "SHARES_STATUS_WITH_SUBJECT": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid || !actor) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        let n = 0;
        for (const st of ["slow", "dazed", "weak", "shaken", "enraged", "poisoned"]) {
          if (actorHasNamedStatus(actor, st) && actorHasNamedStatus(subject, st)) n++;
        }
        return n;
      }
      case "TARGET_STATUS_COUNT": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? countStatusDebuffs(subject) : 0;
      }
      // Current HP of the trigger's subject (the target that was damaged).
      // Reads after damage is applied, so 0 means the target just died.
      // Used by kill-detection gates (Voracious, Chomp kill buff).
      case "TARGET_CURRENT_HP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.current_hp ?? 0) || 0) : 0;
      }
      // Max HP of the trigger's subject (the target). Twin of TARGET_CURRENT_HP
      // (same subjectActorUuid resolve), reading max_hp instead of current_hp.
      // Powers per-victim "% of the target's max HP" damage riders evaluated in
      // the outgoing-damage pass (computeSenderDamageBonuses), where the resolver's
      // `actor` is the CASTER — so plain MAX_HP would read the caster's HP, not the
      // victim's. Meteor Impact's Burn-detonation: 10% of the target's max HP per
      // Burn stack (`TARGET_AE_CHARGES_BURN * TARGET_MAX_HP * 0.1`).
      case "TARGET_MAX_HP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.max_hp ?? 0) || 0) : 0;
      }
      // Current / Max HP of the creature ACTING ON the reactor — the HP twins of
      // ATTACKER_SPECIES_IS_<X>. On `creature_targeted_by_action` the payload
      // SUBJECT is the reactor itself, so TARGET_CURRENT_HP would read the wearer;
      // these read `attackerActorUuid` (or `causeActorUuid`). First user: Dullahan
      // Armor's "creatures with a lower HP percentage than yours deal less damage
      // to you" (`ATTACKER_CURRENT_HP * MAX_HP < CUR_HP * ATTACKER_MAX_HP`).
      // Unresolvable attacker → 0, so a cross-multiplied "<" gate fails closed.
      case "ATTACKER_CURRENT_HP":
      case "ATTACKER_MAX_HP": {
        const attackerUuid = String(payload?.attackerActorUuid ?? payload?.causeActorUuid ?? "").trim();
        if (!attackerUuid) return 0;
        const attacker = _resolveActorByUuidSync(attackerUuid);
        if (!attacker) return 0;
        const key = name === "ATTACKER_CURRENT_HP" ? "current_hp" : "max_hp";
        return Number(attacker?.system?.props?.[key] ?? 0) || 0;
      }
      // Total Max HP of the ACTION's targets (payload.targets, the token list every
      // chain step of the action sees). TARGET_MAX_HP needs a per-target subject,
      // which an on_activate chain does not have; this reads the whole list, so a
      // one-target skill gets that target's Max HP. Read LIVE: a chain step that
      // runs after the target is removed reads 0, so put it before that step
      // (Soul Devour: "restore MP equal to twice its Max HP", then destroy it).
      // Each token counts once. 0 when no target list is threaded.
      case "ACTION_TARGETS_MAX_HP": {
        const list = Array.isArray(payload?.targets) ? payload.targets : [];
        let sum = 0;
        for (const ref of new Set(list.map((r) => String(r ?? "")).filter(Boolean))) {
          const a = _resolveActorByUuidSync(ref);
          sum += a ? (Number(a?.system?.props?.max_hp ?? 0) || 0) : 0;
        }
        return sum;
      }
      // HP at or below which the trigger's subject is in Crisis: the same number
      // the Crisis reactor applies its AE from (Vital Strike's "would enter Crisis").
      case "TARGET_CRISIS_HP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(crisisThreshold(subject)) || 0) : 0;
      }
      // HP of the creature the hit was ORIGINALLY aimed at — redirect-aware twins
      // of TARGET_CURRENT_HP / TARGET_MAX_HP. When Protect / Prophetic Defender
      // moves a slot onto a defender, TARGET_* reads the defender; these read the
      // ally that was covered, so a "scales with the victim's missing HP" rider
      // hits the defender as hard as it would have hit the ally. A defender
      // covering several allies reads the one with the LOWEST HP% (the harshest
      // slot). No redirect → identical to TARGET_*. Opt-in: only formulas naming
      // these identifiers change (first user: Hilde-Fafnir's Reinslaughter).
      case "ORIGINAL_TARGET_CURRENT_HP":
      case "ORIGINAL_TARGET_MAX_HP": {
        const list = Array.isArray(payload?.originalSubjectActorUuids) && payload.originalSubjectActorUuids.length
          ? payload.originalSubjectActorUuids
          : [String(payload?.subjectActorUuid ?? "").trim()].filter(Boolean);
        let pick = null, pickRatio = Infinity;
        for (const u of list) {
          const a = _resolveActorByUuidSync(u);
          if (!a) continue;
          const cur = Number(a?.system?.props?.current_hp ?? 0) || 0;
          const max = Number(a?.system?.props?.max_hp ?? 0) || 0;
          const ratio = max > 0 ? cur / max : 1;
          if (ratio < pickRatio) { pick = { cur, max }; pickRatio = ratio; }
        }
        if (!pick) return 0;
        return name === "ORIGINAL_TARGET_CURRENT_HP" ? pick.cur : pick.max;
      }
      // Current MP of the trigger's subject (the target). The MP twin of
      // TARGET_CURRENT_HP — same subjectActorUuid resolve, reading current_mp.
      // Needed to CAP an MP-burn at what the victim actually has, so a rider
      // that deals bonus damage equal to the MP it drained cannot over-report
      // against a nearly-dry target (Mana Ray's Mana Stinger:
      // `min(ceil(TARGET_MAX_MP * 0.2), TARGET_CURRENT_MP)`).
      case "TARGET_CURRENT_MP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.current_mp ?? 0) || 0) : 0;
      }
      // Current IP of the trigger's subject (the target) — the IP twin of
      // TARGET_CURRENT_MP. Monsters carry 0. Hrotti's Avarice: take 2 IP from a
      // target that has any, else hit harder (`TARGET_CURRENT_IP < 1`).
      case "TARGET_CURRENT_IP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.current_ip ?? 0) || 0) : 0;
      }
      // Max MP of the trigger's subject (the target). Twin of TARGET_MAX_HP,
      // reading max_mp. Powers per-victim "% of the target's max MP" riders in
      // the outgoing-damage pass (computeSenderDamageBonuses), where the
      // resolver's `actor` is the CASTER — so plain MAX_MP would read the
      // caster's pool, not the victim's. Scaling off MAX (not current) is the
      // design intent: a bigger mana pool is a bigger target.
      case "TARGET_MAX_MP": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.max_mp ?? 0) || 0) : 0;
      }
      // Remaining shield buffer of the trigger's SUBJECT (the current target).
      // Twin of CUR_SHIELD resolved against subjectActorUuid, for per-victim
      // shield reads in the outgoing-damage pass.
      case "TARGET_CUR_SHIELD": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.shield_value ?? 0) || 0) : 0;
      }
      // Magic Defense (derived) of the trigger's SUBJECT creature (the current
      // target). Twin of TARGET_MAX_HP (same subjectActorUuid resolve), reading
      // the derived magic_defense prop (fallback current_mdef/mdef — the same
      // read order action-execution-core / the director test-harness use).
      // Powers Witchbane's "×2 damage vs a target whose MDEF > 12" gate
      // (TARGET_MDEF > 12). 0 when no subject is threaded.
      case "TARGET_MDEF": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        const p = subject?.system?.props ?? {};
        return Number(p.magic_defense ?? p.current_mdef ?? p.mdef ?? 0) || 0;
      }
      // Defense (derived) of the trigger's SUBJECT creature — twin of TARGET_MDEF.
      case "TARGET_DEF": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        const p = subject?.system?.props ?? {};
        return Number(p.defense ?? p.current_def ?? p.def ?? 0) || 0;
      }
      // The reactor's OWN derived Defense / Magic Defense. Powers gear whose
      // damage scales on the wielder's defence (Golem Fist "+your Defense score",
      // Trailblaze Strike "damage equal to your DEF", Golem Punch's DEF gap).
      case "DEF": {
        const p = actor?.system?.props ?? {};
        return Number(p.defense ?? p.current_def ?? p.def ?? 0) || 0;
      }
      case "MDEF": {
        const p = actor?.system?.props ?? {};
        return Number(p.magic_defense ?? p.current_mdef ?? p.mdef ?? 0) || 0;
      }
      // Current attribute die size of the trigger's SUBJECT creature — the
      // TARGET_ twin of <ATTR>_CURRENT_DIE below. Powers "a creature whose
      // current Might die is lower than yours" (Seismic Pillar).
      case "TARGET_INS_CURRENT_DIE": case "TARGET_MIG_CURRENT_DIE":
      case "TARGET_DEX_CURRENT_DIE": case "TARGET_WLP_CURRENT_DIE": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        const attr = name.slice("TARGET_".length, "TARGET_".length + 3).toLowerCase();
        return readProp(subject, `${attr}_current`) || readProp(subject, `${attr}_base`);
      }
      // 1 iff the trigger's SUBJECT creature is Champion-rank (NPC rank lives at
      // system.props.npc_rank — soldier/elite/champion/companion). Twin of
      // TARGET_CURRENT_HP (same subjectActorUuid resolve). Used by The Tormentor's
      // "20% current-HP bonus damage, reduced to 10% vs Champions".
      case "TARGET_IS_CHAMPION": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return String(subject?.system?.props?.npc_rank ?? "").trim().toLowerCase() === "champion" ? 1 : 0;
      }
      // How many SOLDIERS the trigger's SUBJECT replaces (FU Core: an elite counts
      // as 2 soldiers, a champion(N) as N). soldier → 1, elite → 2, champion →
      // max(2, system.props.activation) — `activation` is the "takes N turns" stat
      // director-combat reads; the floor keeps a 1-turn homebrew champion at least
      // elite-sized. PCs / companions / blank rank → 0. Matched by PREFIX so the
      // abbreviated ranks in data ("sol", "cha") count. Same subject resolve as
      // TARGET_IS_CHAMPION. Powers Giant Killer: "+2 × soldiers replaced" damage.
      case "TARGET_SOLDIER_EQUIVALENT": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        const rank = String(subject?.system?.props?.npc_rank ?? "").trim().toLowerCase();
        if (!rank) return 0;
        if (rank.startsWith("sol")) return 1;
        if (rank.startsWith("eli")) return 2;
        if (rank.startsWith("cha")) return Math.max(2, Number(subject?.system?.props?.activation ?? 0) || 0);
        return 0;
      }
      // 1 iff the trigger's SUBJECT is currently Flying (and NOT already grounded).
      // Mirrors snapshot.targetIsFlying — kept inline to avoid a skill-formulas <->
      // snapshot import cycle (snapshot already imports this module). A
      // `flying_grounded` suppressor AE negates flight; otherwise flight = the
      // "flying" CONFIG status OR an AE named "Flying". Gates Dragontrap Bow's
      // force-land so it only fires on airborne targets (TARGET_IS_FLYING == 1).
      // A Lightning Crystal's turns left, 0 for anything else or one already spent.
      // Reads the same AE fields as conflict-event/events/lightning-crystal.js.
      // A target_eligibility of "TARGET_COUNTDOWN > 0" is how an action reaches a
      // Crystal at all: ActionReader widens its pool to battlefield objects only
      // for an action naming this identifier.
      case "TARGET_COUNTDOWN": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
        const ae = subject?.effects?.find?.((e) => e?.name === "Crystal Countdown");
        const f = ae?.flags?.["fabula-ultima-companion"] ?? null;
        if (!f || f.crystalSpent === true) return 0;
        return Math.max(0, Number(f.crystalCountdown) || 0);
      }
      case "TARGET_IS_FLYING": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        if (!subject) return 0;
        const effs = subject.appliedEffects ?? subject.effects?.contents ?? subject.effects ?? [];
        for (const ae of effs) {
          if (ae?.disabled) continue;
          if ((ae.changes ?? []).some((ch) => ch?.key === "flying_grounded")) return 0;
        }
        const flyId = (CONFIG.statusEffects ?? []).find(
          (s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "flying"
        )?.id ?? null;
        if (flyId && subject.statuses?.has?.(flyId)) return 1;
        return (subject.effects ?? []).some?.((e) => !e.disabled && (
          (flyId && e.statuses?.has?.(flyId)) ||
          String(e.name ?? "").trim().toLowerCase() === "flying"
        )) ? 1 : 0;
      }
      // Total (character) level of the trigger's SUBJECT creature — the twin of
      // CHAR_LEVEL (caster level) for the TARGET. Reads payload.subjectActorUuid,
      // so it requires a per-target context that threads the subject (per-victim
      // effect loops set this). Used to compare target power vs the caster, e.g.
      // Draconic Roar's "enemies lower level than you suffer a stronger debuff"
      // (`TARGET_LEVEL < CHAR_LEVEL`). 0 when no subject is threaded.
      case "TARGET_LEVEL": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const subject = _resolveActorByUuidSync(subjectUuid);
        return subject ? (Number(subject?.system?.props?.level ?? subject?.system?.level ?? 0) || 0) : 0;
      }
      // Count of targets that PASSED the Check (hit). For Active Skill
      // RESOLVE, chainPayload populates payload.hitTargets (see
      // state-handlers.js Skill resolve). For attack RESOLVE the same
      // shape is used. Falls back to 0 when no hit info is threaded
      // (no-Check skill / passive grant) — pairs with the legacy
      // "fold unknown to 0" convention so `condition_formula:
      // "HIT_COUNT > 0"` on a grant row resolves to false (no grant)
      // instead of erroring. Used by Soul Steal to gate the IP grant
      // on Check success.
      case "HIT_COUNT": {
        const h = payload?.hitTargets;
        return Array.isArray(h) ? h.length : 0;
      }
      // 1 if every targeted creature was hit this action, else 0.
      // Populated by creature_completes_attack payload (allTargetsHit field).
      // Returns 0 on creature_deals_damage (per-target) — use this identifier
      // only in creature_completes_attack rows.
      case "ALL_TARGETS_HIT": return payload?.allTargetsHit ? 1 : 0;
      // 1 if every targeted creature actually took > 0 damage this action, else 0.
      // The damage-dealing twin of ALL_TARGETS_HIT: a target can be HIT (accuracy
      // connected) yet take no damage (immune / absorb / reduced to 0), so this is
      // strictly stronger. Populated by creature_completes_attack payload
      // (allTargetsDamaged field). Returns 0 on per-target triggers — use only in
      // creature_completes_attack rows. Powers Blazing Sweep's "repeat if all
      // targets are damaged" gate.
      case "ALL_TARGETS_DAMAGED": return payload?.allTargetsDamaged ? 1 : 0;
      // 1 if the action is a basic weapon ATTACK (ar.kind/view.kind === "Attack").
      // Reads payload.actionKind. The Attack twin of ACTION_IS_SPELL — lets a reaction
      // scope to the Attack action ONLY: e.g. Swordbreaker's on-miss Bane fires on a
      // missed ATTACK, not a missed offensive spell/skill (both stamp actionKind
      // "Skill"). Available wherever the payload carries actionKind (creature_miss_action,
      // the per-hit Attack creature_deals_damage, the *_completes_* / performs_action payloads).
      case "ACTION_IS_ATTACK":
        return String(payload?.actionKind ?? "").toLowerCase() === "attack" ? 1 : 0;
      // 1 if the action is a Spell. Reads payload.actionKind (the real kind on the
      // post-resolve completion payloads — Consume's "deal damage WITH A SPELL"
      // gate) OR payload.actionSkillType (the casting item's skill_type, carried on
      // the creature_performs_action payload — Hypercognition). Needed because the
      // BD stamps both Skill AND Spell as ar.kind:"Skill", so actionKind alone can't
      // distinguish a spell from a skill on creature_performs_action.
      case "ACTION_IS_SPELL": {
        const k  = String(payload?.actionKind ?? "").toLowerCase();
        const st = String(payload?.actionSkillType ?? "").toLowerCase();
        return (k === "spell" || st === "spell") ? 1 : 0;
      }
      // 1 if the action is a SKILL that is not a spell: actionKind "skill" (the BD
      // stamps Skill and Spell both as "Skill") with a casting item whose skill_type
      // is not "spell". The Attack and Item kinds read 0. Rakshasa Armor's "attacks
      // and skills with a Bow/Flail/Sword/Thrown weapon" gate uses it, so a potion
      // thrown or a spell cast while holding a sword does not take the bonus.
      case "ACTION_IS_SKILL": {
        const k  = String(payload?.actionKind ?? "").toLowerCase();
        const st = String(payload?.actionSkillType ?? "").toLowerCase();
        return (k === "skill" && st !== "spell") ? 1 : 0;
      }
      // 1 if the action is an OFFENSIVE spell — a Spell (see ACTION_IS_SPELL)
      // that ALSO rolls a Check (the ⚡ offensive spell in FU; buff/heal spells
      // are isCheck:false). Reads payload.actionIsCheck, stamped on the
      // creature_performs_action payload. Powers Magical Artillery's "when you
      // cast an offensive spell" gate — narrower than ACTION_IS_SPELL, which
      // also matches non-Check utility spells.
      case "ACTION_IS_OFFENSIVE_SPELL": {
        const k  = String(payload?.actionKind ?? "").toLowerCase();
        const st = String(payload?.actionSkillType ?? "").toLowerCase();
        const isSpell = (k === "spell" || st === "spell");
        return (isSpell && payload?.actionIsCheck === true) ? 1 : 0;
      }
      // Ordinal RANK of how long the acting skill's effect lasts, read from the
      // skill's free-form `duration` string (forwarded as payload.skillDuration by
      // the creature_performs_action / creature_uses_item payload builders):
      //   0 = Instantaneous / none / "-"
      //   1 = lasts into a later turn ("Until the start of your next turn", etc.)
      //   2 = Scene-or-longer (scene / rest / session)
      // A general "how persistent is this action" gate — compare with >= so longer
      // scopes can be added later without touching call sites. Dances are only ever
      // Instantaneous (0) or Until-start-of-next-turn (1); Follow my lead shares a
      // dance's lasting benefit only when ACTION_DURATION >= 1 (RAW: non-instant only).
      case "ACTION_DURATION": return actionDurationRank(payload?.skillDuration);
      // 1 if the action ROLLS ACCURACY — an attack OR a check (the canonical
      // `ar.canMiss` capability, stamped as payload.actionCanMiss on the
      // creature_performs_action payload). Powers Adversity's "bonus on actions that
      // roll a check" gate: attacks + offensive spells + opposed/Hinder checks fire,
      // Heal/buff/utility (no accuracy roll) do not. Reusable for any accuracy-only
      // rider. NOTE reads the single-source flag — do NOT re-derive kind/isCheck here.
      case "ACTION_ROLLS_ACCURACY": {
        return payload?.actionCanMiss === true ? 1 : 0;
      }
      // ⚠ DEPRECATED 2026-08-02 — use ACTION_COST_MP. Same number, canonical
      // family name (ACTION_COST_HP/_MP/_IP/_TOTAL). Delegates rather than
      // duplicating the read, so the two can never disagree again.
      //
      // The reader is KEPT deliberately, per the canon's transition-state rule
      // ("drop the reader only after the sweep"). The in-world sweep covered
      // Cataclysm, the only local user — but this world is shared with a co-dev
      // whose authored rows aren't visible from here, and a dropped reader would
      // silently read 0 rather than error. Remove once that's confirmed clear.
      case "ACTION_MP_COST":
        return Math.max(0, Number(payload?.costMp ?? 0) || 0);
      // 1 if the in-flight action is a FREE cast (a free_of_cost free action —
      // e.g. a Bimagus free spell). Lets Cataclysm exclude free casts (RAW: a
      // free spell "costs no MP", so its cost can't be increased). Stamped on the
      // creature_will_deal_damage payload from the live free-action grant.
      case "ACTION_IS_FREE_CAST":
        return payload?.actionIsFreeCast === true ? 1 : 0;
      // 1 if the action CREATES its item on the spot (paid in IP) rather than
      // using one from the pack. Reads payload.itemMode, stamped the same way on
      // creature_uses_item and creature_will_deal_damage (an Alchemy-style
      // countsAsItem skill counts as a create on both). RAW keys
      // off it: Stubborn Scion's "when you CREATE an elemental shard".
      case "ACTION_IS_ITEM_CREATE":
        return String(payload?.itemMode ?? "").toLowerCase() === "create" ? 1 : 0;
      // How many keywords a struck creature could adapt to from the action that hit it
      // (creature_hit_by_action payload.actionKeywordList, adapt-keyword.js). Aenigma of
      // Adaptation gates on ACTION_KEYWORD_COUNT > 0: "if the triggering action has keywords".
      case "ACTION_KEYWORD_COUNT":
        return Array.isArray(payload?.actionKeywordList) ? payload.actionKeywordList.length : 0;
      // 1 if the action targets EXACTLY ONE creature AND that creature carries MY
      // Focus (per-applier, status fud-focus), else 0. Powers Hypercognition's
      // "SL × 2 if your focus is the only target" cost discount. Mirrors
      // ANY_TARGET_HAS_MY_FOCUS's applier match (TOKEN-first, actor-uuid fallback)
      // restricted to the single-target case.
      case "FOCUS_IS_ONLY_TARGET": {
        const list = payload?.targetActorUuids
          ?? payload?.hitTargets ?? payload?.targets ?? payload?.targetTokenUuids ?? [];
        const arr = Array.isArray(list) ? list : [];
        if (arr.length !== 1) return 0;
        const selfTokenUuid = String(payload?.sourceTokenUuid ?? "").trim();
        const selfActorUuid = String(actor?.uuid ?? "").trim();
        const a = _resolveActorByUuidSync(String(arr[0]));
        return (a && actorHasNamedStatusFromApplier(a, "focus", selfTokenUuid, selfActorUuid)) ? 1 : 0;
      }
      // Roll-derived identifiers — populated whenever the action's roll
      // is threaded onto `payload` (Skill resolveSkillAction does this
      // via makeChainContext.payload and the firePostDamageEffect
      // damagePayload). When no roll fired (no-Check skill / passive
      // grant), all four resolve to 0 — author-supplied formulas like
      // "HR + 5" still evaluate cleanly (→ 5).
      //
      //   HR     — high die roll (max(rA, rB)). 0 on fumble, 0 if no
      //            roll was made.
      //   CRIT   — 1 if the cast was a critical, else 0.
      //   FUMBLE — 1 if the cast was a fumble, else 0.
      //   TOTAL  — full accuracy check total (rA + rB + checkBonus).
      case "HR":     return Math.max(0, Number(payload?.hr ?? 0) || 0);
      case "CRIT":   return payload?.isCrit ? 1 : 0;
      case "FUMBLE": return payload?.isFumble ? 1 : 0;
      case "TOTAL":  return Math.max(0, Number(payload?.total ?? 0) || 0);
      // HIT_MARGIN — how much the action's accuracy total beat the subject's
      // defense (the SAME defense the attack checked: DEF or MDEF, already
      // baked into the per-target `defense`). Threaded onto the per-target
      // creature_deals_damage payload as `hitMargin`. Drives "Conquer N"
      // weapon on-hit gates: condition_formula "HIT_MARGIN >= N". Negative or
      // 0 when no margin was threaded → a "HIT_MARGIN >= N" gate fails closed.
      case "HIT_MARGIN": return Number(payload?.hitMargin ?? 0) || 0;
      // Equipped-weapon predicates. Read from actor.system.props.weapon_list
      // (CSB's stored equip list); each row carries `weapon_type` per the
      // legacy schema. Returns 1 if at least one EQUIPPED weapon has the
      // matching type, else 0. Authors call as e.g. `HAS_ARCANE_WEAPON`
      // (no parens — formula parser identifier).
      case "HAS_ARCANE_WEAPON":   return hasEquippedWeaponOfType(actor, "arcane") ? 1 : 0;
      case "HAS_MELEE_WEAPON":    return hasEquippedWeaponOfType(actor, "melee") ? 1 : 0;
      case "HAS_RANGED_WEAPON":   return hasEquippedWeaponOfType(actor, "ranged") ? 1 : 0;
      // Transforming weapons (Lionheart, 2026-11-21). WEAPON_FORM — the active form
      // index (0 = base) of the weapon this skill/passive is contained in, else of
      // the main-hand weapon; 0 when it has no forms. TRANSFORMED_TO_FORM — on a
      // creature_transforms_weapon payload, the form just entered when the weapon
      // that transformed is this row's carrier weapon (or the row has no carrier
      // weapon); -1 otherwise / off that trigger.
      case "WEAPON_FORM": {
        const w = carrierWeaponOf(actor, skill) ?? mainHandWeaponOf(actor);
        return Number(w?.flags?.["fabula-ultima-companion"]?.activeForm ?? 0) || 0;
      }
      // WEAPON_TRANSFORM_FREE — 1 while that weapon (carrier, else main hand) has
      // forms and its free transform is not spent this round (the Equipment
      // action's once-per-round marker, equipment-swap.js transformFreeUsedRound).
      // Gunblade's after-action transform reads it (2026-11-21).
      case "WEAPON_TRANSFORM_FREE": {
        const w = carrierWeaponOf(actor, skill) ?? mainHandWeaponOf(actor);
        const f = w?.flags?.["fabula-ultima-companion"] ?? {};
        const raw = w?.system?.props?.weapon_forms;
        const n = (raw && typeof raw === "object" && Object.keys(raw).length) ? Object.keys(raw).length : (Array.isArray(f.weaponForms) ? f.weaponForms.length : 0);
        if (n < 2) return 0;
        const used = Number(f.transformFreeUsedRound);
        return Number.isFinite(used) && used === (Number(round ?? 0) || 0) ? 0 : 1;
      }
      case "TRANSFORMED_TO_FORM": {
        if (payload?.transformedItemUuid == null || payload?.formIndex == null) return -1;
        const w = carrierWeaponOf(actor, skill);
        if (w && w.uuid !== payload.transformedItemUuid && w.id !== payload.transformedItemId) return -1;
        return Number(payload.formIndex) || 0;
      }
      // Weapon-family gate: 1 if an equipped weapon's Category is "firearm"
      // (matches the `category`/`weapon_type` field, not the range). Used by
      // Bullet Break's "with a ranged firearm weapon you have equipped" RAW gate.
      case "HAS_FIREARM":         return hasEquippedWeaponOfType(actor, "firearm") ? 1 : 0;
      // Equipped-shield + martial-armor predicates. Walk actor.items
      // for any EQUIPPED item whose item_type matches "shield" or
      // "armor" (martial flag required for the armor variant). Used by
      // Dodge's "while no shield and no martial armor" RAW gate.
      case "HAS_SHIELD":          return hasEquippedItemOfType(actor, "shield") ? 1 : 0;
      case "HAS_MARTIAL_ARMOR":   return hasEquippedItemOfType(actor, "armor", { requireMartial: true }) ? 1 : 0;
      // Count-aware variants — author can gate on N copies. Used by
      // Dual Shieldbearer's Twin Shields exposure (`EQUIPPED_SHIELD_COUNT >= 2`).
      case "EQUIPPED_SHIELD_COUNT":  return countEquippedItemsOfType(actor, "shield");
      case "EQUIPPED_WEAPON_COUNT":  return countEquippedItemsOfType(actor, "weapon");
      case "EQUIPPED_ARMOR_COUNT":   return countEquippedItemsOfType(actor, "armor");
      // Base attribute die sizes — pre-status reductions. Used by skills
      // that scale on the bearer's underlying attribute regardless of
      // current Shaken/Dazed/Slow/Weak penalties (Prophetic Defender's
      // permanent +INS-die HP, future "base attribute = die size" gates).
      case "INS_BASE_DIE": return readProp(actor, "ins_base");
      case "MIG_BASE_DIE": return readProp(actor, "mig_base");
      case "DEX_BASE_DIE": return readProp(actor, "dex_base");
      case "WLP_BASE_DIE": return readProp(actor, "wlp_base");
      // Current attribute die sizes — post-reduction. Used by skills
      // that scale on the attribute as it is at cast time.
      case "INS_CURRENT_DIE": return readProp(actor, "ins_current") || readProp(actor, "ins_base");
      case "MIG_CURRENT_DIE": return readProp(actor, "mig_current") || readProp(actor, "mig_base");
      case "DEX_CURRENT_DIE": return readProp(actor, "dex_current") || readProp(actor, "dex_base");
      case "WLP_CURRENT_DIE": return readProp(actor, "wlp_current") || readProp(actor, "wlp_base");
      // Guard-payload identifier — 1 when the triggering Guard action
      // covered an ally, else 0. Used by Bodyguard's `creature_guards`
      // reaction-config row to gate the RS-to-all grant on
      // `DID_COVER_ALLY == 1`. Read from payload.didCoverAlly (queued by
      // state-handlers.js Guard RESOLVE).
      case "DID_COVER_ALLY":      return payload?.didCoverAlly ? 1 : 0;
      // In-flight-attack weapon-class predicates. Read the triggering
      // action's weapon TYPE off the payload (`weaponType` = the homebrew
      // CSB melee/ranged/arcane class, threaded by the Attack damage
      // path onto both creature_will_deal_damage (pre-resolve) and
      // creature_deals_damage (post-resolve) payloads). Unlike
      // HAS_RANGED_WEAPON (which asks "is a ranged weapon EQUIPPED"),
      // these ask "is THIS attack a ranged/melee/arcane one" — the gate
      // Sharpshooter's Hawkeye / Warning Shot need so a "next ranged
      // attack" buff doesn't fire on a melee swing. 0 when no weaponType
      // was threaded (non-weapon action / skill) → a `== 1` gate fails closed.
      // RANGED/MELEE read the attack weapon's RANGE (payload.weaponRange,
      // e.g. "Ranged"/"Melee" from weapon.range) — NOT weaponType, which holds
      // the weapon FAMILY (sword/bow/brawling) and would never equal "ranged".
      // Substring match tolerates the capitalized sheet value. Falls back to a
      // legacy weaponType === "ranged" reading for any old caller that set it.
      case "ATTACK_IS_RANGED": {
        const wr = String(payload?.weaponRange ?? "").toLowerCase();
        return (wr.includes("rang") || String(payload?.weaponType ?? "").toLowerCase() === "ranged") ? 1 : 0;
      }
      // The acting weapon's own Multi (its targeting text: "Up to two creatures" = 2), 1 without one.
      // First user: Tempest Strike. Extra targets a reaction added (Bladestorm) are not Multi of the weapon.
      case "ATTACK_MULTI": {
        const wu = payload?.weaponUuid ?? null;
        let w = null; try { w = wu ? fromUuidSync(wu) : null; } catch { w = null; }
        // An unarmed strike under Polypoda reads its multi (3) (shared/unarmed.js).
        const wText = isUnarmedUuid(wu) ? unarmedTargetText(actor, w?.system?.props?.skill_target) : w?.system?.props?.skill_target;
        return multiFromText(wText, (expr) => evaluateFormula(expr, buildSkillResolver({ actor, payload, skill, round, vars }), 1));
      }
      case "ATTACK_IS_MELEE": {
        const wr = String(payload?.weaponRange ?? "").toLowerCase();
        return (wr.includes("mele") || String(payload?.weaponType ?? "").toLowerCase() === "melee") ? 1 : 0;
      }
      // Resource of the action's pending damage (creature_will_deal_damage payload
      // carries `valueType`). Lets a damage rider scope to HP vs MP/Shield — e.g.
      // Adversity's "+2 damage" must NOT inflate Drain Spirit's MP burn (MP loss is
      // not "damage" in FU). Absent valueType defaults to "hp" so legacy HP riders
      // and contexts without the field still read DAMAGE_IS_HP == 1 (backward-safe).
      case "DAMAGE_IS_HP": return String(payload?.valueType ?? "hp").toLowerCase() === "hp" ? 1 : 0;
      case "DAMAGE_IS_MP": return String(payload?.valueType ?? "").toLowerCase() === "mp" ? 1 : 0;
      // How far an incoming attack fell SHORT of the defender's Defense
      // (DEF − accuracy total), threaded onto the creature_miss_action payload by
      // the §7d emit. Matador's Fancy Footwork gates on it: "if their Accuracy
      // check is at least 【6 − SL】 lower than your Defense" → `MISS_MARGIN >= 6 - SL`.
      // 0 when no margin is in the payload (so a `>= n` gate fails closed).
      case "MISS_MARGIN": return Number(payload?.missMargin ?? 0) || 0;
      // ARCANE is a weapon FAMILY (not a range), so it correctly reads weaponType.
      case "ATTACK_IS_ARCANE": return String(payload?.weaponType ?? "").toLowerCase() === "arcane" ? 1 : 0;
      // Which Defense the in-flight attack's Check resolves against — the
      // "strike" (vs DEF) vs "magic" (vs MDEF) axis the damage engine + card
      // labels use, threaded onto the creature_targeted_by_action payload as
      // `defenseResolved` ("def" | "mdef" | null). Lets a Defense-specific
      // reaction gate to attacks it can actually mitigate: Verónica's +2 DEF
      // fires on ATTACK_VS_DEF == 1, skipping offensive spells / mdef-tagged
      // weapon Attacks (Arc Wand) that resolve vs Magic Defense. BOTH read 0
      // when no accuracy Check was rolled (auto-hit / non-Check action, where
      // defenseResolved is null) → a `== 1` gate fails closed.
      case "ATTACK_VS_DEF":  return payload?.defenseResolved === "def"  ? 1 : 0;
      case "ATTACK_VS_MDEF": return payload?.defenseResolved === "mdef" ? 1 : 0;
      // The in-flight action's Accuracy Check total Result (post-roll). Threaded
      // onto the creature_targeted_by_action payload at CONFIRM so a reaction to
      // an incoming attack can scale by it — Crossfire spends MP equal to the
      // attacker's Accuracy Result. 0 when no roll info is in the payload.
      case "ATTACK_CHECK_RESULT": return Number(payload?.checkTotal ?? 0) || 0;
      // 1 if the in-flight attack's Accuracy Check was a critical success / a
      // fumble. Used as a gate (Crossfire "has no effect if the Accuracy Check
      // was a critical success" → condition `ATTACK_IS_CRIT == 0`). 0 when no
      // roll info is threaded, so a `== 0` gate passes by default.
      case "ATTACK_IS_CRIT": return payload?.isCrit ? 1 : 0;
      case "ATTACK_IS_FUMBLE": return payload?.isFumble ? 1 : 0;
      // The two FACES the in-flight Check rolled (die A = rA, die B = rB). 0 when
      // no roll is threaded. Lets a reaction reference the actual rolled value —
      // primarily for live menu-label interpolation (Lucky Seven's die picker
      // shows "First die: 3 → 7"); the attribute NAMES travel as string vars
      // (CHECK_DIE_A_ATTR / _B_ATTR), not here, since formulas are numeric.
      case "CHECK_DIE_A": return Number(payload?.rollDieA ?? 0) || 0;
      case "CHECK_DIE_B": return Number(payload?.rollDieB ?? 0) || 0;
      // The flat check modifier (Accuracy/Magic bonus) on the in-flight Check.
      // Lets a menu compute a post-swap total = kept die + new die + CHECK_BONUS.
      case "CHECK_BONUS": return Number(payload?.rollCheckBonus ?? 0) || 0;
      // TRIGGER_IS_SELF — 1 when the action that fired this trigger IS this
      // reaction's own carrier skill, else 0. Scopes on-hit riders (Bite's
      // grappled bonus, Flame Breath's Burn, Sting's Oil) to the skill that
      // owns them so they don't cross-fire on every OTHER damaging action the
      // monster takes (the unscoped-rider cross-contamination bug). The
      // carrier item is `skill` — evaluateConditionFormula passes the
      // reaction's source item as the resolver's `skill`. The triggering
      // action's item uuid is threaded onto the payload as `weaponUuid`
      // (Attack path), `spellUuid` (Skill/Spell path), or `skillUuid`. For an
      // NPC attack the pseudo-weapon's uuid IS the attack skill's item uuid,
      // so `weaponUuid` matches. Author as `condition_formula:
      // "TRIGGER_IS_SELF == 1 && chance(50)"` to keep the working chance/status
      // gate AND scope it. Returns 0 when no carrier or no action uuid is
      // threaded → a `== 1` gate fails closed (rider simply won't fire).
      case "TRIGGER_IS_SELF": {
        const carrierUuid = String(skill?.uuid ?? "").trim();
        if (!carrierUuid) return 0;
        const ids = [payload?.weaponUuid, payload?.spellUuid, payload?.skillUuid];
        return ids.some((u) => u && String(u).trim() === carrierUuid) ? 1 : 0;
      }
      // SUBJECT_IS_SELF — 1 when the trigger's SUBJECT (the creature the event
      // HAPPENED TO, e.g. the damage victim on creature_takes_damage) IS the
      // reactor, else 0. The subject-side twin of the matcher's
      // reaction_source:"self" — distinct from TRIGGER_IS_SELF, which tests the
      // triggering ACTION's carrier, not the subject. Use `SUBJECT_IS_SELF == 0`
      // to scope a reaction to "another creature" (RAW "when ANOTHER creature
      // loses HP …", Beyond the Realms of Death). Correct for linked PCs (Keren);
      // matches by actor uuid (with a resolved-actor fallback). Returns 0 when no
      // subject is threaded.
      case "SUBJECT_IS_SELF": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        if (!subjectUuid) return 0;
        const selfUuid = String(actor?.uuid ?? "").trim();
        if (selfUuid && subjectUuid === selfUuid) return 1;
        const subj = _resolveActorByUuidSync(subjectUuid);
        if (subj && actor && subj.uuid === actor.uuid) return 1;
        return 0;
      }
      // IS_SUMMON / IS_GUEST — 1 when THIS actor (in `target_eligibility` and a
      // targeting row's `target_filter`, the CANDIDATE) is a summon / a guest.
      // Lets a move refuse decoys: `IS_SUMMON == 0 && IS_GUEST == 0` (Roo's
      // Approach victim, Chef's Knife, Kurona's Infectious Bite). Same markers
      // the summon autopilot reads (isSummonCombatant): token flags isSummon /
      // isPhantasm / summonedBy, the legacy actor props, and the actor's bdGuest
      // flag. Side-blind on purpose — an enemy's own summons count too.
      case "IS_SUMMON":
        return _isSummonActor(actor) ? 1 : 0;
      // HEAL_REVERSED — 1 when HP recovery lands as damage on this actor (Undead
      // species or Zombie). `target_filter: "HEAL_REVERSED == 0"` keeps a party
      // heal off the creatures it would hurt (Fairy's Sacrifice).
      case "HEAL_REVERSED":
        return isHealReversedActor(actor) ? 1 : 0;
      // STUDY_BEST — the party's best Study of this creature in the Monster Encyclopedia (page flag bestResult; 0 = never
      // studied / no page). 7+ = Identity: its Traits are known. Predictable!'s target_eligibility "STUDY_BEST >= 7".
      // Same lookup as heal-warning.js studiedToIdentity (inlined: heal-warning imports this file).
      case "STUDY_BEST": {
        const enc = globalThis.FUCompanion?.api?.encyclopedia;
        if (!enc?.getPageForActor || !actor) return 0;
        let best = 0;
        for (const uuid of [game.actors?.get?.(actor.id)?.uuid, actor.uuid].filter(Boolean)) {
          try { best = Math.max(best, Number(enc.getPageForActor(uuid)?.getFlag?.("fabula-ultima-companion", "encyclopedia")?.bestResult ?? 0) || 0); } catch { /* next */ }
        }
        return best;
      }
      case "IS_GUEST":
        return actor?.flags?.["fabula-ultima-companion"]?.bdGuest ? 1 : 0;
      // IS_PLAYER_CHARACTER — 1 when THIS actor (in a targeting row's
      // target_filter, the CANDIDATE) is a player character: no npc_rank / species
      // (the IS_NPC discriminator), not a summon / phantasm (IS_SUMMON), not a guest,
      // not a battlefield object / conflict object, not a persistent summon. A Nox
      // Servant still IS one: whether it can be targeted is the target block's
      // question, answered by the pool. FOLD: no actor -> 0 (a keep-if filter drops it).
      case "IS_PLAYER_CHARACTER":
        return _isPlayerCharacterActor(actor) ? 1 : 0;
      // IS_SOURCE — 1 when THIS actor (in `target_eligibility`, the CANDIDATE) is
      // the payload SOURCE, i.e. the performer. `IS_SOURCE == 0` is RAW "choose
      // ANOTHER creature" (Peacock Dance, Provoke). The eligibility callers
      // (compose-action, target-survey) put the performer in sourceActorUuid, not
      // subjectActorUuid, so SUBJECT_IS_SELF cannot stand in. 0 with no source.
      case "IS_SOURCE": {
        const src = String(payload?.sourceActorUuid ?? "").trim();
        if (!src || !actor) return 0;
        if (actor.uuid === src) return 1;
        const s = _resolveActorByUuidSync(src);
        return (s && s.uuid === actor.uuid) ? 1 : 0;
      }
      // ACTION_IS_PROVOKABLE — 1 when a must_include_applier pin applies to the
      // triggering action (an attack, or an offensive spell whatever its
      // skill_type), from actionBase.actionPinKind — the SAME classifier the
      // targeting pin uses, so a one-shot pin's consume fires exactly when the
      // pin did. ACTION_IS_ATTACK / ACTION_IS_OFFENSIVE_SPELL miss Active-typed
      // offensive spells and Attack-typed skills cast from the Skill menu.
      case "ACTION_IS_PROVOKABLE":
        return String(payload?.actionPinKind ?? "") ? 1 : 0;
      // CAUSE_IS_SELF — 1 when THIS reactor is the CAUSE/applier of the trigger
      // (the creature who applied the status on creature_status_applied, the
      // attacker on a resource-ledger event, …), else 0. The cause-side twin of
      // SUBJECT_IS_SELF. Powers "when YOU apply a status …" gear reactions
      // (Skull Orb). Reads payload.causeActorUuid; matches by actor uuid with a
      // resolved-actor fallback (correct for linked PCs). 0 when no cause threaded.
      case "CAUSE_IS_SELF": {
        const causeUuid = String(payload?.causeActorUuid ?? "").trim();
        if (!causeUuid) return 0;
        const selfUuid = String(actor?.uuid ?? "").trim();
        if (selfUuid && causeUuid === selfUuid) return 1;
        const c = _resolveActorByUuidSync(causeUuid);
        if (c && actor && c.uuid === actor.uuid) return 1;
        return 0;
      }
      // 1 when the trigger SUBJECT is a Phantasm that THIS reactor summoned —
      // reads the event payload (summonedBy + isPhantasm), NOT the live token, so
      // it still matches after the phantasm despawns (destroy_summon stamps both
      // into the creature_defeated payload before removing the token). Powers
      // Phantasmal Echo ("recover MP when MY phantasm is shattered"). summonedBy
      // is the summoner's ACTOR uuid (= the reactor's actor uuid).
      case "SUBJECT_IS_MY_PHANTASM": {
        if (!payload?.isPhantasm) return 0;
        const by = String(payload?.summonedBy ?? "").trim();
        const me = String(actor?.uuid ?? "").trim();
        return (by && me && by === me) ? 1 : 0;
      }
      // 1 when the trigger SUBJECT is any summon I created (phantasm OR not) —
      // the phantasm-agnostic twin of SUBJECT_IS_MY_PHANTASM. Reads the event
      // payload's `summonedBy` (the summoner's ACTOR uuid, stamped on every
      // director summon token) so it still matches after the summon despawns
      // (creature_defeated carries summonedBy before token removal). Powers the
      // reanimated-minion lifecycle (Birth of the Cruel): "when MY minion is
      // destroyed, restore the Grave Toll" fires regardless of phantasm-ness.
      case "SUBJECT_IS_MY_SUMMON": {
        const by = String(payload?.summonedBy ?? "").trim();
        const me = String(actor?.uuid ?? "").trim();
        return (by && me && by === me) ? 1 : 0;
      }
      // 1 when the trigger SUBJECT is MY Minion (a persistent summon of kind
      // "minion": Birth of the Cruel's reanimated corpse), not just any summon of
      // mine. SUBJECT_IS_MY_SUMMON also matched Keren's Numen, so Crysta falling
      // refunded the Grave Toll while the Minion still stood (playtest 11-28).
      // A clone with no kind stamp (made before summon_kind existed) still counts,
      // matching ownPersistentSummonCount's legacy rule.
      case "SUBJECT_IS_MY_MINION": {
        const by = String(payload?.summonedBy ?? "").trim();
        const me = String(actor?.uuid ?? "").trim();
        if (!(by && me && by === me)) return 0;
        const kind = String(payload?.summonKind ?? "").trim().toLowerCase();
        return (kind === "minion" || (!kind && payload?.isClone === true)) ? 1 : 0;
      }
      // The inverse question, asked FROM the summon: 1 when the trigger SUBJECT
      // (turn_start / turn_end: the acting creature) is the creature that owns
      // THIS actor as its summon. Lets a companion / minion carry its own
      // "on my owner's turn" rows instead of the owner's skill having to know
      // about it. Ownership is read off the actor first (`summonOwnerActorUuid`,
      // the persistent-summon stamp) and then the live token (`summonedBy`).
      case "SUBJECT_IS_MY_SUMMONER": {
        const owner = summonerUuidOf(actor);
        const subj = String(payload?.subjectActorUuid ?? payload?.actingActorUuid ?? payload?.sourceActorUuid ?? "").trim();
        return (owner && subj && owner === subj) ? 1 : 0;
      }
      // The summoner's total level (0 when this actor has no summoner). Twin of
      // CHAR_LEVEL read off the OWNER, so a summon can scale itself from its
      // owner — Faithful Companion's "+ half your level" max HP.
      // 1 when THIS actor is the filtering reactor's linked companion: a standing persistent summon of kind
      // "companion" whose owner is the reactor (Faithful Companion's creature, King Gorger). A companion a piece of gear
      // spawns for one conflict (the Mantle's Spirit Hawk) is not persistent, so it reads 0. Per-candidate, in a
      // targeting row's target_filter (the reactor = filterReactorActorUuid): Heroic Companion's "your companion".
      case "IS_MY_COMPANION": {
        const f = actor?.flags?.["fabula-ultima-companion"] ?? {};
        const me = String(payload?.filterReactorActorUuid ?? payload?.sourceActorUuid ?? "").trim();
        const owner = String(f.summonOwnerActorUuid ?? "").trim();
        return (me && owner === me && f.isPersistentSummon === true && String(f.persistentSummonKind ?? "").toLowerCase() === "companion") ? 1 : 0;
      }
      case "SUMMONER_LEVEL": {
        const owner = _resolveActorByUuidSync(summonerUuidOf(actor));
        return owner ? (Number(owner?.system?.props?.level ?? owner?.system?.level ?? 0) || 0) : 0;
      }
      // Allegiance of the trigger SUBJECT relative to the reactor — the
      // per-victim gate the vocabulary was missing. `reaction_source` scopes the
      // event SOURCE and `reaction_action_target` asks about the whole target
      // LIST, so neither can say "this particular creature I just hit was an
      // ally". Mistress Mask ("heal when you hit an ALLY with a Flail") needs
      // exactly that. Neutral (disposition 0) is NEITHER ally nor enemy, matching
      // allyActorsOf / enemyActorsOf. Unresolvable subject → all three read 0, so
      // any `== 1` gate fails closed.
      case "SUBJECT_IS_ALLY":    return subjectDispositionVs(actor, payload) === "ally" ? 1 : 0;
      case "SUBJECT_IS_ENEMY":   return subjectDispositionVs(actor, payload) === "enemy" ? 1 : 0;
      case "SUBJECT_IS_NEUTRAL": return subjectDispositionVs(actor, payload) === "neutral" ? 1 : 0;
      // 1 when the trigger SUBJECT is an NPC, whatever side it is on — an enemy,
      // a neutral, or an NPC guest ally. Same PC/NPC discriminator as
      // isAdvancementSubject (advancement-subject.js): an NPC carries `npc_rank`
      // or `species`, a PC carries neither. Reads the raw prop, deliberately NOT
      // speciesOf()'s override flag (see the note there). Clairvoyance: "when an
      // NPC becomes your focus". Unresolvable subject → 0 (fails closed).
      case "SUBJECT_IS_NPC": {
        const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
        const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
        if (!subject) return 0;
        const sp = subject.system?.props ?? {};
        return (String(sp.npc_rank ?? "").trim() || String(sp.species ?? "").trim()) ? 1 : 0;
      }
      // IS_NPC — the resolver-ACTOR twin of SUBJECT_IS_NPC (same discriminator:
      // an NPC carries `npc_rank` or `species`, a PC neither). In a targeting
      // row's target_filter the resolver actor is the CANDIDATE, so "another
      // Player Character" is `IS_NPC == 0` (Commander's Crushing Chariot).
      // Tamer (Dark Fantasy Atlas): the stock's counts, Interceptor's reduction, the live talks (tamer-formulas.js)
      case "TAMER_STOCK": case "TAMER_STOCK_READY": case "TAMER_ATTITUDES": case "TAMER_ATTITUDE_MAX":
      case "TAMER_INTERCEPT": case "TAMER_FUSE_READY": case "TAMER_TALK_LIVE": case "TAMER_NEGOTIATE": case "TAMER_UNLEASH":
        return tamerFormula(name, actor, payload);
      // Tailor (custom class): the rider vs this link's Measured foe, Life Thread gates, Looking Fabulous! (tailor-rules.js)
      case "TAILOR_RIDER": case "TAILOR_LINKED_SUBJECT": case "TAILOR_PAIR_TARGETED": case "TAILOR_STYLE": case "TAILOR_FAB": case "TAILOR_MODEL_IP": case "TAILOR_SUBJECT_IS_MODEL":
        return tailorFormula(name, actor, payload);
      case "IS_NPC": {
        const sp = actor?.system?.props ?? {};
        return (String(sp.npc_rank ?? "").trim() || String(sp.species ?? "").trim()) ? 1 : 0;
      }
      default:
        // Dynamic VAR_<NAME> — a chain-local variable captured earlier in the
        // SAME effect chain. `prompt_number` stores the player's entered amount
        // under `prompt_var`; later rows read it back as VAR_<NAME>. Stashed on
        // payload._chainVars so it rides the per-target resolver every consumer
        // builds. Name grammar: VAR_MOVE_AMOUNT → key "move_amount" (lowercased;
        // underscores kept, unlike the AE-name identifiers). 0 when unset.
        if (name.startsWith("VAR_")) {
          const key = name.slice("VAR_".length).toLowerCase().trim();
          const vars = payload?._chainVars;
          return vars ? (Number(vars[key]) || 0) : 0;
        }
        // Dynamic TRIGGER_DAMAGE_IS_<ELEMENT> identifier — 1 when the damage
        // event that fired this trigger was of <ELEMENT>, else 0. Reads
        // `payload.element` (fire/ice/bolt/earth/air/light/dark/physical/poison),
        // populated on creature_lose_resource / creature_gain_resource and the
        // damage-event payloads. The tokenizer has NO string literals, so the
        // element is baked into the identifier name (lowercased), mirroring
        // HAS_SKILL_<NAME>/AE_COUNT_<NAME>. Examples:
        //   TRIGGER_DAMAGE_IS_ICE  → 1 if the killing/dealt damage was Ice
        //   TRIGGER_DAMAGE_IS_FIRE → 1 if Fire
        // "Reduced to 0 by NON-Ice" = `CUR_HP <= 0 && TRIGGER_DAMAGE_IS_ICE == 0`
        // (Fire Slime's Flame Burst). Returns 0 when the payload carries no
        // element (e.g. cost/drain losses) → an `== 0` non-X gate reads true.
        if (name.startsWith("TRIGGER_DAMAGE_IS_")) {
          const want = name.slice("TRIGGER_DAMAGE_IS_".length).replace(/_/g, " ").toLowerCase().trim();
          const got = String(payload?.element ?? "").toLowerCase().trim();
          return got && got === want ? 1 : 0;
        }
        // Dynamic HAS_SKILL_<NAME> identifier — "Does this actor own
        // a skill named <NAME>?". Returns 1 / 0. The tokenizer
        // doesn't support string literals, so the skill name is
        // baked into the identifier: spaces become underscores,
        // case is uppercased. Examples:
        //   HAS_SKILL_PILLAGE      → "Pillage"
        //   HAS_SKILL_SOUL_STEAL   → "Soul Steal"
        //   HAS_SKILL_SEE_YOU_LATER → "See You Later"
        // Used by Pillage to gate Soul Steal's multi-target option,
        // and by any other cross-skill requirement check.
        // Dynamic SUMMONER_SKILL_LEVEL_<NAME> — the effective SL (base + runtime
        // boost, same read as bare SL) of the skill named <NAME> on this actor's
        // SUMMONER; 0 when there is no summoner or the summoner lacks the skill.
        // Grammar mirrors HAS_SKILL_<NAME> (spaces → underscores, case-blind).
        // Powers a companion scaling itself from its owner's skill:
        //   SUMMONER_SKILL_LEVEL_FAITHFUL_COMPANION * MIG_BASE_DIE + floor(SUMMONER_LEVEL / 2)
        if (name.startsWith("SUMMONER_SKILL_LEVEL_")) {
          const needle = name.slice("SUMMONER_SKILL_LEVEL_".length).replace(/_/g, " ").toLowerCase().trim();
          const owner = _resolveActorByUuidSync(summonerUuidOf(actor));
          if (!owner || !needle) return 0;
          const item = Array.from(owner.items ?? []).find((i) => String(i?.name ?? "").trim().toLowerCase() === needle);
          if (!item) return 0;
          return skillLevelOf(owner, item, { blankAs: 1, zeroAsBlank: true, floor: 1 });
        }
        // Dynamic SUBJECT_MARKED_<KEY> — 1 when the trigger's SUBJECT is on this actor's
        // per-key list (flags.fabula-ultima-companion.subjectMarks.<key>, actor ids). Once-
        // per-creature skills: Clairvoyance ("only once on each NPC") writes key
        // "clairvoyance" (esper/esper-clairvoyance.js) and gates on
        // SUBJECT_MARKED_CLAIRVOYANCE == 0. Unlinked tokens share their actor id.
        if (name.startsWith("SUBJECT_MARKED_")) {
          const key = name.slice("SUBJECT_MARKED_".length).toLowerCase();
          const list = actor?.flags?.["fabula-ultima-companion"]?.subjectMarks?.[key];
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
          return (Array.isArray(list) && subject && list.includes(String(subject.id))) ? 1 : 0;
        }
        if (name.startsWith("HAS_SKILL_")) {
          const needle = name
            .slice("HAS_SKILL_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return hasNamedSkill(actor, needle) ? 1 : 0;
        }
        // Dynamic USED_WEAPON_CATEGORY_IS_<X> — 1 if the weapon actually USED in
        // this action is of family <X>, else 0. The used-weapon twin of
        // HAS_WEAPON_CATEGORY_<X> below; reach for this one whenever the rule
        // says "with a <family> weapon" (an act) rather than "while wielding
        // one" (a state). Mistress Mask's "hit an ally with a Flail" needs it —
        // the equipped-set check would also fire on a bow shot taken while a
        // Flail is stowed in the other hand. Fails CLOSED on a spell (no weapon
        // threaded). MUST precede the HAS_ branch only for readability; the two
        // prefixes are disjoint.
        // USED_WEAPON_IS_EQUIPPED — 1 when the weapon actually swung in this
        // action is currently WORN, 0 when it isn't. The Versatile keyword makes
        // this distinction real: a Versatile weapon can be attacked with straight
        // out of the bag (resolveVersatileWeapons puts it in the weapon list), so
        // its linked `_skill` needs to branch — Man Catcher snares outright when
        // worn, but only on Snipe 15 when thrown. Fails CLOSED (0) with no weapon
        // threaded, e.g. on a spell, which is the safe side for a "when equipped"
        // bonus clause.
        // USED_WEAPON_FLAG_<KEY> — a number the weapon actually swung carries in its
        // module flags (key matched case-insensitively, underscores ignored), 0 when
        // absent or no weapon is threaded. Lets a set bonus read what ONE weapon does
        // without naming it: Shared Pain (Velvet Tyrant) nets the heal-back that only
        // Discipline gives (flags.<ns>.allyHealPct 50) → USED_WEAPON_FLAG_ALLYHEALPCT.
        if (name.startsWith("USED_WEAPON_FLAG_")) {
          const uuid = String(payload?.weaponUuid ?? "").trim();
          if (!uuid) return 0;
          let item = null;
          try { item = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid) ?? null; } catch (_e) { item = null; }
          const want = name.slice("USED_WEAPON_FLAG_".length).replace(/_/g, "").toLowerCase();
          const fl = item?.flags?.["fabula-ultima-companion"] ?? {};
          const k = Object.keys(fl).find((x) => x.replace(/_/g, "").toLowerCase() === want);
          const v = k ? fl[k] : 0;
          return v === true ? 1 : (Number(v) || 0);
        }
        // USED_WEAPON_DAMAGE_BONUS — the swung weapon's OWN damage (its sheet
        // `damage_bonus`, the "+N" in "HR + N"), without the skill/AE extras the
        // sheet folds into weapon1_damage. 0 with no weapon threaded. Pulverizing
        // Strike (2026-12-14): Breach on a heavy weapon deals HR + extras, "ignore the
        // damage dealt by the weapon" → an outgoing subtract of this.
        if (name === "USED_WEAPON_DAMAGE_BONUS") {
          const uuid = String(payload?.weaponUuid ?? "").trim();
          if (!uuid) return 0;
          let item = null;
          try { item = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid) ?? null; } catch (_e) { item = null; }
          const n = Number(String(item?.system?.props?.damage_bonus ?? "0").replace(/[^0-9.-]/g, ""));
          return Number.isFinite(n) ? n : 0;
        }
        if (name === "USED_WEAPON_IS_EQUIPPED") {
          const uuid = String(payload?.weaponUuid ?? "").trim();
          if (!uuid) return 0;
          let item = null;
          try { item = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid) ?? null; }
          catch (_e) { return 0; }
          return item?.system?.props?.isEquipped === true ? 1 : 0;
        }
        // USED_WEAPON_IS_UNARMED — the swing is an unarmed strike (an empty hand).
        // USED_WEAPON_COUNTS_AS_UNARMED — that, or a weapon Greater Akromorphosis
        // treats as one (Therion Ripper). Both 0 with no weapon threaded.
        if (name === "USED_WEAPON_IS_UNARMED" || name === "USED_WEAPON_COUNTS_AS_UNARMED") {
          const uuid = String(payload?.weaponUuid ?? "").trim();
          if (!uuid) return 0;
          let item = null;
          try { item = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid) ?? null; } catch (_e) { item = null; }
          return countsAsUnarmed(uuid, item, { strict: name === "USED_WEAPON_IS_UNARMED" }) ? 1 : 0;
        }
        // CARRIER_WEAPON_ATTACK_DONE — creature_completes_attack: the attack is over (its
        // last swing resolved) and it swung the weapon this skill is in. 1 / 0.
        if (name === "CARRIER_WEAPON_ATTACK_DONE") {
          const w = carrierWeaponOf(actor, skill);
          if (!w || Number(payload?.attackPassesLeft ?? 0) > 0) return 0;
          const used = Array.isArray(payload?.attackWeaponUuids) ? payload.attackWeaponUuids : [payload?.weaponUuid];
          return used.includes(w.uuid) ? 1 : 0;
        }
        // UNARMED_CATEGORY_IS_<X> — the category of the actor's unarmed strikes right now.
        if (name.startsWith("UNARMED_CATEGORY_IS_")) {
          const fam = name.slice("UNARMED_CATEGORY_IS_".length).replace(/_/g, " ").toLowerCase().trim();
          const { category, range } = unarmedShape(actor);
          return (category === fam || aliasCategories(actor, category, range.toLowerCase()).includes(fam)) ? 1 : 0;
        }
        // TARGET_HAS_SHIELD / TARGET_HAS_MARTIAL_ARMOR — what the trigger SUBJECT wears.
        if (name === "TARGET_HAS_SHIELD" || name === "TARGET_HAS_MARTIAL_ARMOR") {
          const subject = _resolveActorByUuidSync(String(payload?.subjectActorUuid ?? "").trim());
          if (!subject) return 0;
          return (name === "TARGET_HAS_SHIELD"
            ? hasEquippedItemOfType(subject, "shield")
            : hasEquippedItemOfType(subject, "armor", { requireMartial: true })) ? 1 : 0;
        }
        if (name.startsWith("USED_WEAPON_CATEGORY_IS_")) {
          const fam = name
            .slice("USED_WEAPON_CATEGORY_IS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return usedWeaponIsOfType(payload, fam) ? 1 : 0;
        }
        // Dynamic HAS_WEAPON_CATEGORY_<X> — 1 if the actor has an EQUIPPED weapon
        // of family <X> (dagger, flail, sword, …), else 0. Generalizes the fixed
        // HAS_ARCANE_WEAPON / HAS_FIREARM cases to ANY category so authors don't
        // need a per-family hardcoded identifier. Name grammar mirrors HAS_SKILL_:
        //   HAS_WEAPON_CATEGORY_DAGGER → "dagger".  HAS_WEAPON_CATEGORY_FLAIL → "flail".
        // Used by Consume's "arcane, dagger or flail weapon equipped" gate.
        if (name.startsWith("HAS_WEAPON_CATEGORY_")) {
          const fam = name
            .slice("HAS_WEAPON_CATEGORY_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return hasEquippedWeaponOfType(actor, fam) ? 1 : 0;
        }
        // Dynamic FLAG_<NAME> — reads the namespaced actor flag
        // flags["fabula-ultima-companion"].<name> as a number (default 0). This is how
        // GEAR exposes a tunable parameter to a SKILL's formula WITHOUT the skill ever
        // enumerating gear: each item carries an equip-gated AE that SETS the flag, and
        // the skill reads FLAG_<NAME> with its own default. The dependency inverts — the
        // 11th weapon is pure data (author its AE); the skill/engine never change.
        // (Cataclysm's overcharge cap: Arc Wand sets `cataclysm_mp_cap`; the skill falls
        // back to its default when the flag is 0.) Same "scope lives in the flag NAME"
        // idiom as check_mod_* / damage_dealt_mult_* / skill_level_bonus_*.
        if (name.startsWith("FLAG_")) {
          const key = name.slice("FLAG_".length).toLowerCase().trim();
          const v = actor?.flags?.["fabula-ultima-companion"]?.[key];
          return Number(v) || 0;
        }
        // Dynamic SKILL_HAS_TAG_<X> — 1 if the ACTION's skill (the one that fired the
        // trigger) carries tag <X> in its `skill_tags`, else 0. The trigger payload
        // forwards the acting skill's tags as `payload.skillTags` (a comma/space list);
        // this reads them WITHOUT a doc lookup so it stays a sync formula. General
        // tag-gated-reaction primitive — Maid Cap's craft discount gates on
        // SKILL_HAS_TAG_POTION / SKILL_HAS_TAG_MAGISPHERE. Name grammar: underscores → spaces.
        // Dynamic ANY_TARGET_HAS_EQUIPPED_<ITEM_TYPE> — 1 if ANY creature in the
        // trigger's hit list (else target list) carries an EQUIPPED embedded item of
        // that item_type (ARMOR / SHIELD / WEAPON / ACCESSORY). Gates hide_item menu
        // options (Breach) so a pick that would take nothing is dimmed, not a silent
        // no-op: most monsters wear armor/shields as sheet PROPS with no item behind
        // them, and hide_item can only take an item.
        if (name.startsWith("ANY_TARGET_HAS_EQUIPPED_")) {
          const want = name.slice("ANY_TARGET_HAS_EQUIPPED_".length).toLowerCase();
          const list = payload?.hitTargets ?? payload?.hitTargetTokenUuids
            ?? payload?.targetActorUuids ?? payload?.targets ?? payload?.targetTokenUuids ?? [];
          if (!Array.isArray(list)) return 0;
          for (const ref of list) {
            const a = _resolveActorByUuidSync(String(ref));
            const hit = a?.items?.some?.((i) => i.system?.props?.isEquipped === true
              && String(i.system?.props?.item_type ?? "").trim().toLowerCase() === want);
            if (hit) return 1;
          }
          return 0;
        }
        if (name.startsWith("SKILL_HAS_TAG_")) {
          const needle = name.slice("SKILL_HAS_TAG_".length).replace(/_/g, " ").toLowerCase().trim();
          const tags = String(payload?.skillTags ?? "")
            .split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
          return tags.includes(needle) ? 1 : 0;
        }
        // Dynamic STATUS_HAS_TAG_<X> — 1 if the STATUS that fired a status-ledger
        // trigger (creature_status_applied / creature_loses_status) carries tag <X>
        // on its AE `system.tags`, else 0. The emitter stamps `payload.statusTags`
        // (an array). Hyphen / underscore / space are equivalent on BOTH sides, so
        // STATUS_HAS_TAG_ARCANUM_MERGE matches the tag "arcanum-merge" (every Arcanum's
        // merge AE carries it — the status NAME differs per Arcanum, the tag does not).
        if (name.startsWith("STATUS_HAS_TAG_")) {
          const norm = (s) => String(s ?? "").replace(/[-_]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
          const needle = norm(name.slice("STATUS_HAS_TAG_".length));
          const raw = payload?.statusTags;
          const list = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
          return list.some((t) => norm(t) === needle) ? 1 : 0;
        }
        // Dynamic AFFECTED_BY_<TAG> — 1 if a `<tag>`-tagged Active Effect ACTUALLY
        // APPLIED its damage-increase to the hit that fired this trigger, else 0.
        // The resource-ledger stamps `payload.appliedEffectTags` with the tags of
        // every AE whose `damage_taken_increased_<element>` bump contributed to
        // THIS hit — element-gated, so an effect inert for the dealt element is NOT
        // listed (an Invoker Hex covering {bolt,fire} reads AFFECTED_BY_HEX == 1 on
        // a fire hit but 0 on an ice hit). General "react when the damage was
        // amplified by a <tag> effect" primitive; the Invoker's Ripples gates on
        // AFFECTED_BY_HEX. Provenance is by-tag, not mere AE presence — a hex
        // sitting on the target that didn't touch this element does NOT count.
        if (name.startsWith("AFFECTED_BY_")) {
          const needle = name.slice("AFFECTED_BY_".length).replace(/_/g, " ").toLowerCase().trim();
          const tags = Array.isArray(payload?.appliedEffectTags) ? payload.appliedEffectTags : [];
          return tags.map((t) => String(t ?? "").toLowerCase().trim()).includes(needle) ? 1 : 0;
        }
        // Symbolist: BEARS_SYMBOL_<KEY> (this actor bears it, whoever made it); SUBJECT_BEARS_MY_SYMBOL_<KEY> (the trigger's
        // subject bears one THIS actor made).
        if (name.startsWith("BEARS_SYMBOL_")) return bearsSymbol(actor, name.slice("BEARS_SYMBOL_".length).toLowerCase()) ? 1 : 0;
        if (name.startsWith("SUBJECT_BEARS_MY_SYMBOL_")) {
          const key = name.slice("SUBJECT_BEARS_MY_SYMBOL_".length).toLowerCase();
          const a = _resolveActorByUuidSync(String(payload?.subjectActorUuid ?? payload?.sourceActorUuid ?? ""));
          return a && symbolsBorne(a).some((e) => symbolData(e).key === key && symbolOwnerUuid(e) === actor?.uuid) ? 1 : 0;
        }
        // Dynamic ANY_TARGET_HAS_MY_<STATUS> — per-applier twin of
        // ANY_TARGET_HAS_<STATUS>: 1 if ANY of the action's targets carries the
        // named status/AE THAT THIS ACTOR APPLIED (the AE's directorAppliedBy
        // applier == the resolver actor; TOKEN-first, actor-uuid fallback — same
        // rule as TARGET_GRAPPLED_BY_SELF so sibling NPC tokens don't cross-
        // credit). Generic "I get a bonus while acting against a creature I
        // marked" gate; Cognitive Focus's "+SL accuracy when my focus is among
        // the targets" uses ANY_TARGET_HAS_MY_FOCUS (status fud-focus). MUST be
        // tested before the plain ANY_TARGET_HAS_ branch below — startsWith would
        // otherwise consume the "MY_…" and read needle = "my <status>".
        if (name.startsWith("ANY_TARGET_HAS_MY_")) {
          const needle = name
            .slice("ANY_TARGET_HAS_MY_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const list = payload?.targetActorUuids
            ?? payload?.hitTargets ?? payload?.targets ?? payload?.targetTokenUuids ?? [];
          const selfTokenUuid = String(payload?.sourceTokenUuid ?? "").trim();
          const selfActorUuid = String(actor?.uuid ?? "").trim();
          for (const ref of (Array.isArray(list) ? list : [])) {
            const a = _resolveActorByUuidSync(String(ref));
            if (a && actorHasNamedStatusFromApplier(a, needle, selfTokenUuid, selfActorUuid)) return 1;
          }
          return 0;
        }
        // Dynamic ANY_TARGET_HAS_<STATUS> — 1 if ANY creature in the trigger's
        // target list has the named status, else 0. Scans payload.targetActorUuids
        // (falls back to hitTargets / targets / targetTokenUuids — token OR actor
        // uuids both resolve via _resolveActorByUuidSync). Matches by FU status id
        // (statuses[] contains the needle, so "weak" matches "fud-weak") OR by AE
        // name. Used by Fear Is the Key's "at least one [damaged enemy] is Shaken
        // and/or Weak" gate on the per-action creature_completes_action trigger.
        if (name.startsWith("ANY_TARGET_HAS_")) {
          const needle = name
            .slice("ANY_TARGET_HAS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const list = payload?.targetActorUuids
            ?? payload?.hitTargets ?? payload?.targets ?? payload?.targetTokenUuids ?? [];
          for (const ref of (Array.isArray(list) ? list : [])) {
            const a = _resolveActorByUuidSync(String(ref));
            if (a && actorHasNamedStatus(a, needle)) return 1;
          }
          return 0;
        }
        // Emotion-scoped Bond gates (Seeing Red). BOND_WITH_ANY_TARGET_<EMO> =
        // BOND_WITH_ANY_TARGET limited to Bonds carrying <EMO>; BOND_PRESENT_<EMO>
        // = 1 if a creature I hold such a Bond toward is on the scene. An unknown
        // emotion falls through to the unknown-identifier warning below.
        if (name.startsWith("BOND_WITH_ANY_TARGET_")) {
          const emo = name.slice("BOND_WITH_ANY_TARGET_".length).toLowerCase();
          if (BOND_EMOTIONS.has(emo)) return bondWithAnyTarget(actor, payload, emo);
        }
        if (name.startsWith("BOND_PRESENT_")) {
          const emo = name.slice("BOND_PRESENT_".length).toLowerCase();
          if (BOND_EMOTIONS.has(emo)) return bondPresentOnScene(actor, emo);
        }
        // Dynamic HAS_STATUS_<NAME> — 1 if the RESOLVER's own actor carries the
        // named status, else 0. Twin of ANY_TARGET_HAS_<STATUS>, but reads
        // `actor` (the resolver subject) instead of scanning a target list — so
        // it works inside a per-candidate `target_filter` (skill-targeting.js),
        // where `actor` is the candidate being kept-or-dropped. Matches by FU
        // status id (statuses[] contains the needle, "shaken" → "fud-shaken")
        // OR by AE name. Powers Cognitive Focus's "enemy must be Dazed/Enraged/
        // Shaken" pool filter: target_filter "HAS_STATUS_DAZED + HAS_STATUS_ENRAGED
        // + HAS_STATUS_SHAKEN" (kept when > 0).
        if (name.startsWith("HAS_STATUS_")) {
          const needle = name
            .slice("HAS_STATUS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return (actor && actorHasNamedStatus(actor, needle)) ? 1 : 0;
        }
        // Dynamic SL_<NAME> — current SL of a named owned skill, 0 if
        // not owned. Cross-skill arithmetic gate: Dual Shieldbearer's
        // Twin Shields virtual weapon uses `SL_DEFENSIVE_MASTERY` to add
        // the bearer's Defensive Mastery SL as bonus damage. Same name
        // grammar as HAS_SKILL_<NAME>: underscores → spaces,
        // case-insensitive match.
        if (name.startsWith("SL_")) {
          const needle = name
            .slice("SL_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return getNamedSkillLevel(actor, needle);
        }
        // Dynamic GADGET_<TYPE>_TIER — the unlock tier of a branch of the
        // consolidated Tinkerer "Gadgets" meta-skill, read off the CARRIER
        // skill's props (mirrors how SL reads skill.system.props.level). With
        // one Gadgets skill holding all branches, "which types/tiers the
        // character has" lives in numeric props on that item:
        //   gadget_infusion_tier / gadget_alchemy_tier / gadget_magitech_tier
        //   0 = none, 1 = basic, 2 = advanced, 3 = superior
        // Used by per-infusion condition_formula gates, e.g.
        //   GADGET_INFUSION_TIER >= 2  (Advanced infusions: Cyclone/Exorcism/…)
        // Returns 0 when the prop is absent → the option is dropped by the
        // affordability/menu walker, giving a tier-appropriate menu for free.
        if (name.startsWith("GADGET_") && name.endsWith("_TIER")) {
          const branch = name
            .slice("GADGET_".length, name.length - "_TIER".length)
            .toLowerCase()
            .trim();
          return Number(skill?.system?.props?.[`gadget_${branch}_tier`] ?? 0) || 0;
        }
        // Dynamic COMBAT_MAX_AE_CHARGES_<NAME> — the HIGHEST charge total of the
        // named status across ALL combatants in the current encounter (0 if no
        // combat / nobody carries it). A field-wide scan (not reactor- or
        // subject-scoped), for a lifecycle reaction that must gate on "does ANY
        // creature carry N stacks?" — Pyrefly's Funeral Pyre fires at turn_end
        // only when COMBAT_MAX_AE_CHARGES_BURN >= 10. Sync (combatants + their
        // actors are in-memory). Must be tested before AE_CHARGES_ below, but the
        // COMBAT_ prefix already disambiguates.
        //
        // Combatant SOURCE: a Battle Director fight runs its OWN combat model
        // (director.dCombat) and does NOT populate Foundry's `game.combat` — so
        // reading `game.combat.combatants` returns 0 in every BD battle (the
        // original bug: this gate never passed under BD). Prefer the active
        // director's dCombat.combatants; fall back to `game.combat` for the
        // legacy / non-BD path. DirectorCombatant exposes the live actor as
        // `.actor` / `.actorDoc`; a core Combatant exposes `.actor` / `.token.actor`.
        //
        // COMBAT_LIVING_MAX_AE_CHARGES_<NAME> — the same scan over combatants that
        // are NOT defeated. Roo's Approach asks "is my victim still here?"; a KO by
        // damage strips Marked, but a body KO'd by an HP edit keeps it, and the
        // Roo kept walking toward it. Pyrefly keeps the all-combatant form.
        const livingOnly = name.startsWith("COMBAT_LIVING_MAX_AE_CHARGES_");
        if (livingOnly || name.startsWith("COMBAT_MAX_AE_CHARGES_")) {
          const needle = name
            .slice((livingOnly ? "COMBAT_LIVING_MAX_AE_CHARGES_" : "COMBAT_MAX_AE_CHARGES_").length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          let combatants = [];
          try {
            const dc = globalThis?.FUCompanion?.api?.experimental?.battleDirector
              ?.getActiveDirector?.()?.dCombat;
            if (dc?.combatants) {
              combatants = Array.isArray(dc.combatants)
                ? dc.combatants
                : Object.values(dc.combatants);
            }
          } catch (_) { /* no director / API — fall through to core combat */ }
          if (!combatants.length) {
            combatants = game?.combat?.combatants?.contents
              ?? Array.from(game?.combat?.combatants ?? []);
          }
          let best = 0;
          for (const c of combatants) {
            const a = c?.actor ?? c?.actorDoc ?? c?.token?.actor ?? null;
            if (!a) continue;
            // Defeated = HP <= 0 (the defeat domain's one definition), or the
            // DirectorCombatant's own flag.
            if (livingOnly && (c?.defeated === true || (Number(a?.system?.props?.current_hp ?? 1) || 0) <= 0)) continue;
            const effects = a?.effects?.contents ?? Array.from(a?.effects ?? []);
            const total = effects
              .filter((e) => !e.disabled && aeNameForNeedle(e?.name) === needle)
              .reduce((sum, e) => sum + (Number(e?.flags?.["fabula-ultima-companion"]?.charges ?? 0) || 0), 0);
            if (total > best) best = total;
          }
          return best;
        }
        // Dynamic AE_COUNT_<NAME> identifier — counts non-disabled AEs
        // with the given name on the reactor. Spaces → underscores,
        // case-insensitive. Examples:
        //   AE_COUNT_BURN      → number of "Burn" AEs on the actor
        //   AE_COUNT_SOUL_LINK → number of "Soul Link" AEs
        // Counts AE INSTANCES (presence), NOT charges — for stack/charge totals
        // (e.g. Burn stacks under the charge-as-stack model) use AE_CHARGES_<NAME>.
        // OWN_PERSISTENT_SUMMONS_<KIND> — how many persistent summons of ONE kind
        // this actor owns (world Actors, so it answers out of conflict too).
        //
        // The un-suffixed OWN_PERSISTENT_SUMMON_COUNT is every kind at once, which
        // is the right gate for "do I have a standing creature at all" and the
        // WRONG one the moment a character can own two different kinds: Birth of
        // the Cruel's one-at-a-time gate would refuse to raise a Minion because the
        // owner happened to have a captured monster. Author the kind-scoped form on
        // any skill whose cap is about ITS OWN creature.
        //   e.g. OWN_PERSISTENT_SUMMONS_MINION == 0
        if (name.startsWith("OWN_PERSISTENT_SUMMONS_")) {
          const kind = name.slice("OWN_PERSISTENT_SUMMONS_".length).toLowerCase();
          return kind ? ownPersistentSummonCount(actor, kind) : 0;
        }
        // Dynamic ACTION_BLOCKED_<LABEL> — 1 when an AE on the actor blocks that
        // top-level action (disable_action / enable_action_only / intent gates,
        // exactly snapshot.getBlockedActionLabels — injected below to avoid an
        // import cycle). Lets a menu option that COUNTS AS another action dim
        // itself: Gadgets' Alchemy is also an Inventory action, so its option
        // reads ACTION_BLOCKED_ITEM == 0. Labels: ATTACK GUARD SKILL SPELL ITEM
        // EQUIPMENT STUDY HINDER OBJECTIVE.
        // Dynamic OWN_SKILL_TAG_COUNT_<TAG> — how many of the actor's own items
        // carry <TAG> as a PLAIN skill_tags token. A scoped "tag@row" token is a
        // branch identity of a menu-parent (Gadgets' "magisphere@mt_sphere"), not
        // "this skill is a <TAG>", so it does not count. Lets an option dim when
        // nothing it would offer exists (Magisphere with no spell tagged "magisphere").
        if (name.startsWith("OWN_SKILL_TAG_COUNT_")) {
          const tag = name.slice("OWN_SKILL_TAG_COUNT_".length).toLowerCase();
          if (!tag || !actor?.items) return 0;
          let n = 0;
          for (const it of actor.items) {
            const toks = String(it?.system?.props?.skill_tags ?? "").split(/[\s,]+/).map((t) => t.trim().toLowerCase());
            if (toks.includes(tag)) n += 1;
          }
          return n;
        }
        if (name.startsWith("ACTION_BLOCKED_")) {
          const lbl = name.slice("ACTION_BLOCKED_".length).toLowerCase();
          const reader = _blockedActionReader ?? globalThis.__fuBlockedActionReader ?? null;
          if (!lbl || typeof reader !== "function" || !actor) return 0;
          try {
            const m = reader(actor);
            for (const k of (m?.keys?.() ?? [])) if (String(k).toLowerCase() === lbl) return 1;
          } catch (e) { warn("ACTION_BLOCKED_ reader threw", e); }
          return 0;
        }
        // Dynamic MY_AE_COUNT_<NAME> — AEs named <NAME> on this actor that were
        // APPLIED BY "me": payload.filterReactorActorUuid (the filtering actor,
        // set by target_filter where the resolver actor is the candidate), else
        // payload.sourceActorUuid. Magitech Override: "release the construct YOU
        // control" without touching another Tinkerer's.
        // Dynamic ENEMY_COUNT_LACKING_<A>[__<B>...] — how many of the performer's
        // opponents a status-giving spell would still CHANGE something on. The
        // roster is the Battle Director's dCombat (the same one the AI target
        // survey walks, snapshotEligibleTargetsFromDCombat): living (HP > 0, not
        // defeated), visible (token not hidden), targetable (guests and Nox
        // Servants dropped), opposite side. A creature counts when it lacks at
        // least one named status AND is not immune (condition_<slug> = "IM", via
        // the shared conditionAffinity resolver apply_ae uses) to that status.
        // Names split on `__`, each `_` -> space, matched like ANY_TARGET_HAS_
        // (status id substring or exact AE name, via actorHasNamedStatus).
        // ENEMY_COUNT_LACKING_POISONED__ENVENOMED >= 2 = "two enemies could still
        // be Poisoned or Envenomed". A name with no affinity mapping is treated
        // as not immune. No active director -> 0 (fails CLOSED for this family:
        // a count gate must not pass on a guess). An UNKNOWN status name matches
        // nothing, so every enemy lacks it and counts: the formula audit
        // (tools/skill-regression/lib/formula-audit.js) validates this suffix.
        if (name.startsWith("ENEMY_COUNT_LACKING_")) {
          const needles = name
            .slice("ENEMY_COUNT_LACKING_".length)
            .split("__")
            .map((s) => s.replace(/_/g, " ").toLowerCase().trim())
            .filter(Boolean);
          if (!needles.length) return 0;
          const affinity = globalThis.FUCompanion?.api?.conditionAffinity?.getConditionAffinity;
          return directorOpponentsOf(actor).filter((a) => needles.some((n) => {
            if (actorHasNamedStatus(a, n)) return false;
            let aff = null;
            try { aff = affinity?.(a, { name: n }) ?? null; } catch { aff = null; }
            return aff !== "IM";
          })).length;
        }
        if (name.startsWith("MY_AE_COUNT_")) {
          const needle = name.slice("MY_AE_COUNT_".length).replace(/_/g, " ").toLowerCase().trim();
          const me = String(payload?.filterReactorActorUuid ?? payload?.sourceActorUuid ?? "").trim();
          if (!me || !needle) return 0;
          const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
          return effects.filter((e) => !e.disabled && aeNameForNeedle(e?.name) === needle
            && String(e.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.reactorActorUuid ?? "") === me).length;
        }
        if (name.startsWith("AE_COUNT_")) {
          const needle = name
            .slice("AE_COUNT_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
          return effects.filter(
            (e) => !e.disabled && aeNameForNeedle(e?.name) === needle
          ).length;
        }
        // Dynamic AE_CHARGES_<NAME> — sums charges across all non-disabled
        // AEs with the given name. Works for both the single-AE-with-charges
        // model (returns that AE's charge count) and the multi-AE stacking
        // model (returns 0 for chargeless AEs, sum for any that have charges).
        // Examples:
        //   AE_CHARGES_BURN → total charges on all "Burn" AEs (e.g. 3)
        if (name.startsWith("AE_CHARGES_")) {
          const needle = name
            .slice("AE_CHARGES_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
          return effects
            .filter((e) => !e.disabled && aeNameForNeedle(e?.name) === needle)
            .reduce((sum, e) => sum + (Number(e?.flags?.["fabula-ultima-companion"]?.charges ?? 0) || 0), 0);
        }
        // Dynamic TARGET_AE_CHARGES_<NAME> — same as AE_CHARGES_<NAME> but
        // reads from the trigger's SUBJECT (the attack target) rather than
        // the reactor. Uses payload.subjectActorUuid (sync lookup).
        // Used by Blaze-style passives that consume stacks on the TARGET.
        //   TARGET_AE_CHARGES_BURN → total Burn charges on the target
        if (name.startsWith("TARGET_AE_CHARGES_")) {
          const needle = name
            .slice("TARGET_AE_CHARGES_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
          if (!subject) {
            // Subject removed (e.g. a lethal KO deleted the token). Fall back to
            // the pre-damage snapshot on the trigger payload. See
            // captureSubjectSnapshot in snapshot.js.
            const snap = payload?.subjectSnapshot;
            if (!snap?.effects) return 0;
            return snap.effects
              .filter((e) => aeNameForNeedle(e?.name) === needle)
              .reduce((sum, e) => sum + (Number(e?.charges ?? 0) || 0), 0);
          }
          const effects = subject?.effects?.contents ?? Array.from(subject?.effects ?? []);
          return effects
            .filter((e) => !e.disabled && aeNameForNeedle(e?.name) === needle)
            .reduce((sum, e) => sum + (Number(e?.flags?.["fabula-ultima-companion"]?.charges ?? 0) || 0), 0);
        }
        // Dynamic TARGET_AE_COUNT_<NAME> — counts non-disabled AEs with the
        // given name on the trigger's SUBJECT (the attack target), the
        // subject-side twin of AE_COUNT_<NAME>. Unlike TARGET_AE_CHARGES_<NAME>
        // (which sums the charges flag and returns 0 for a chargeless AE), this
        // is a pure PRESENCE check — correct for status conditions that don't
        // carry charges (e.g. Grappled). Used by Bite's "deals 50% more on a
        // Grappled creature" gate: `TARGET_AE_COUNT_GRAPPLED > 0`.
        //   TARGET_AE_COUNT_GRAPPLED → number of "Grappled" AEs on the target
        if (name.startsWith("TARGET_AE_COUNT_")) {
          const needle = name
            .slice("TARGET_AE_COUNT_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
          if (!subject) {
            // Subject removed — fall back to the pre-damage payload snapshot
            // (presence count). See captureSubjectSnapshot in snapshot.js.
            const snap = payload?.subjectSnapshot;
            if (!snap?.effects) return 0;
            return snap.effects.filter((e) => aeNameForNeedle(e?.name) === needle).length;
          }
          const effects = subject?.effects?.contents ?? Array.from(subject?.effects ?? []);
          return effects.filter(
            (e) => !e.disabled && aeNameForNeedle(e?.name) === needle
          ).length;
        }
        // Dynamic SPECIES_IS_<X> — 1 when the RESOLVER ACTOR's own species
        // (`system.props.species`, e.g. "HUMANOID") matches <X>, else 0. The
        // actor-side twin of TARGET_SPECIES_IS_<X> (which reads the trigger
        // SUBJECT via payload). Because it reads the resolver's actor directly,
        // it works inside a per-candidate `target_filter` (where actor = the
        // candidate token) — e.g. Love Potion "only affects Humanoid enemies":
        // target_filter "SPECIES_IS_HUMANOID == 1". Case-insensitive; underscores
        // → spaces. Actors with no species prop (PCs) return 0.
        if (name.startsWith("SPECIES_IS_")) {
          const needle = name
            .slice("SPECIES_IS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const species = String(speciesOf(actor))
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return species && species === needle ? 1 : 0;
        }
        // Dynamic RANK_IS_<X> — 1 when the RESOLVER ACTOR's NPC rank
        // (`system.props.npc_rank`, values "soldier" | "elite" | "champion")
        // matches <X>, else 0. Twin of SPECIES_IS_<X>; reads the resolver actor,
        // so it works inside a per-candidate `target_filter` (actor = candidate).
        // PCs carry no npc_rank → 0. Used by Love Potion's "no effect on Champion"
        // gate: target_filter "... && RANK_IS_CHAMPION == 0".
        if (name.startsWith("RANK_IS_")) {
          const needle = name
            .slice("RANK_IS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const rank = String(actor?.system?.props?.npc_rank ?? "")
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return rank && rank === needle ? 1 : 0;
        }
        // Field system (scripts/field-system) — scene-wide effects held by the
        // hidden Field actor. Three dynamic families:
        //   FIELD_HAS_<NAME>   — 1 if the Field carries an ENABLED effect whose
        //                        name, tag or status id matches <NAME>
        //                        (underscores ↔ spaces, case-insensitive):
        //                        FIELD_HAS_SCORCHING_GROUND, FIELD_HAS_HAZARD.
        //   FIELD_FLAG_<KEY>   — the numeric value of the Field's AE-applied flag
        //                        `flags.<NS>.<key>` (lower-cased), 0 when absent:
        //                        FIELD_FLAG_VISIBILITY, FIELD_FLAG_FIELD_SCORCHING.
        //   WELLSPRING_<X>_AVAILABLE — any element, same rule as the literal arms.
        // A missing Field → 0, so a `== 1` gate fails closed.
        if (name.startsWith("FIELD_HAS_")) {
          try { return globalThis.FUCompanion?.api?.field?.has?.(name.slice("FIELD_HAS_".length)) ? 1 : 0; }
          catch { return 0; }
        }
        if (name.startsWith("FIELD_FLAG_")) {
          const key = name.slice("FIELD_FLAG_".length).toLowerCase();
          const v = fieldActor()?.flags?.["fabula-ultima-companion"]?.[key];
          if (v === true) return 1;
          const n = Number(v);
          return Number.isFinite(n) ? n : (v ? 1 : 0);
        }
        if (name.startsWith("WELLSPRING_") && name.endsWith("_AVAILABLE")) {
          const elem = name.slice("WELLSPRING_".length, name.length - "_AVAILABLE".length).toLowerCase();
          return elem ? wellspringAvailable(elem, actor) : 0;
        }
        // Dynamic CREATURE_<X>_PRESENT — 1 if ANY creature on the scene matches <X>
        // by SPECIES or NPC RANK, else 0. Scene-scoped (combat combatants, else active-
        // scene tokens), NOT the resolver actor — a "is there an X anywhere on the
        // battlefield" gate. E.g. CREATURE_ELEMENTAL_PRESENT (Elemental Harmony's heal
        // bonus), CREATURE_CHAMPION_PRESENT. Case-insensitive; underscores → spaces.
        if (name.startsWith("CREATURE_") && name.endsWith("_PRESENT")) {
          return creaturePresentOnScene(name.slice("CREATURE_".length, name.length - "_PRESENT".length));
        }
        // Dynamic CONFLICT_OBJECT_COUNT_<ID> — how many conflict objects of one kind
        // still stand in this battle, whichever side they are on: roster combatants
        // AND scene tokens (unioned, so an F5 stray off the roster still counts) whose
        // actor carries `flags.<ns>.conflictObject === "<id>"` with HP above 0.
        // <ID> is the object id with `-` written as `_`, case-insensitive:
        // CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT ("soul-fragment", Soul Tithe),
        // CONFLICT_OBJECT_COUNT_LIGHTNING_CRYSTAL. Board state, so it reads the same
        // for every creature.
        if (name.startsWith("CONFLICT_OBJECT_COUNT_")) {
          return conflictObjectCount(name.slice("CONFLICT_OBJECT_COUNT_".length));
        }
        // Dynamic CONFLICT_OBJECT_HP_<ID> — the SUM of current HP of the living conflict
        // objects of one kind (same gatherer + <ID> grammar as CONFLICT_OBJECT_COUNT_).
        // CONFLICT_OBJECT_HP_SOUL_FRAGMENT: Nidhogg's Soul Confluence gate. Write gates
        // with >= : a typo after the prefix reads 0 and so never fires.
        if (name.startsWith("CONFLICT_OBJECT_HP_")) {
          return conflictObjectHp(name.slice("CONFLICT_OBJECT_HP_".length));
        }
        // Dynamic CONFLICT_OBJECT_TOP_HP_<ID> — the HIGHEST current HP among the living
        // objects of one kind (0 if none; same gatherer). Soul Strike's damage_bonus and AI
        // gate. Does not start with CONFLICT_OBJECT_HP_, so no branch shadows another.
        if (name.startsWith("CONFLICT_OBJECT_TOP_HP_")) {
          return conflictObjectTopHp(name.slice("CONFLICT_OBJECT_TOP_HP_".length));
        }
        // Dynamic MARKED_OBJECT_HP_<AE> — the current HP of the living conflict object
        // (any kind, same roster + core combat + scene union, removed tokens skipped)
        // that carries a non-disabled AE named <AE> (AE_COUNT_ needle rule). Several
        // carry it -> the highest HP. 0 when none does / it is at 0 HP / it was removed
        // / no board at all. Board state, so it reads the same for every creature and
        // at every phase: in a damage_bonus it is read at COMPUTE (the release).
        // Wailing Breath: "150 + MARKED_OBJECT_HP_SOUL_INHALED" (gone -> 150 flat).
        // FOLD: a missing read is 0, so gate with `> 0` (fails closed); a `== 0`
        // gate passes on a missing read.
        if (name.startsWith("MARKED_OBJECT_HP_")) {
          return markedObjectHp(name.slice("MARKED_OBJECT_HP_".length));
        }
        // Dynamic TARGET_IS_CONFLICT_OBJECT_<ID> — 1 when the trigger SUBJECT
        // (payload.subjectActorUuid; in a `target_eligibility` that is the candidate)
        // is a conflict object of that kind, else 0. Same <ID> grammar as
        // CONFLICT_OBJECT_COUNT_. Soul Devour: "TARGET_IS_CONFLICT_OBJECT_SOUL_FRAGMENT
        // == 1". ActionReader widens a monster's pool to battlefield objects only for
        // an action whose target_eligibility names this (or TARGET_COUNTDOWN).
        if (name.startsWith("TARGET_IS_CONFLICT_OBJECT_")) {
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          const subject = subjectUuid ? _resolveActorByUuidSync(subjectUuid) : null;
          return isConflictObjectOf(subject, name.slice("TARGET_IS_CONFLICT_OBJECT_".length)) ? 1 : 0;
        }
        // Dynamic SOUL_FRAGMENT_OWNER_IS_<NAME> — 1 when the RESOLVER ACTOR (in a
        // pattern row: the performer, i.e. the fragment itself) is a soul fragment
        // whose owner (token flag soulFragmentOwner -> actor uuid) has a name that
        // normalises (lowercase, non-alphanumerics -> `_`) to <NAME>, or an actor id
        // equal to <NAME>. Anything else is 0 and fails CLOSED: non-fragment, no
        // owner, unresolvable owner, unknown name. Army of the Damned fragments.
        if (name.startsWith("SOUL_FRAGMENT_OWNER_IS_")) {
          const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
          const want = norm(name.slice("SOUL_FRAGMENT_OWNER_IS_".length));
          if (!want || !isConflictObjectOf(actor, "soul-fragment")) return 0;
          const ownerUuid = String((actor?.token ?? actor?.parent)?.flags?.["fabula-ultima-companion"]?.soulFragmentOwner ?? "").trim();
          if (!ownerUuid) return 0;
          const owner = _resolveActorByUuidSync(ownerUuid);
          if (!owner) return 0;
          // Sim/runner PC clones are named "Hina [SIM]" (sim-run.js ~:207/:289/:348) — strip the
          // suffix so the owner gate works in sims too (Army S6a, 2026-11-22). Live names are unaffected.
          const ownerName = String(owner.name ?? "").replace(/\s*\[SIM\]\s*$/i, "");
          return (norm(ownerName) === want || norm(owner.id) === want) ? 1 : 0;
        }
        // Dynamic ATTACKER_SPECIES_IS_<X> / ATTACKER_RANK_IS_<X> — the same two
        // questions as TARGET_SPECIES_IS_ / RANK_IS_ below, asked about the
        // creature ACTING ON the reactor instead of the one being acted on.
        //
        // Needed because on `creature_targeted_by_action` the payload's SUBJECT is
        // the reactor itself (see TARGETED_PAYLOAD_KEYS in reaction-derive.js) —
        // the other party is `attackerActorUuid`. So a defender-side rule phrased
        // about the incoming creature ("when a Humanoid Non-Champion targets you"
        // — Pantie) has no subject-side identifier that can express it; without
        // these it would silently read the WEARER's own species and never fire.
        // Case-insensitive, underscores → spaces. Unresolvable attacker → 0, so a
        // `== 1` gate fails closed and a `== 0` gate treats "unknown" as "not it"
        // (matching TARGET_SPECIES_IS_'s documented behaviour for PCs).
        if (name.startsWith("ATTACKER_SPECIES_IS_") || name.startsWith("ATTACKER_RANK_IS_")) {
          const isRank = name.startsWith("ATTACKER_RANK_IS_");
          const needle = name
            .slice((isRank ? "ATTACKER_RANK_IS_" : "ATTACKER_SPECIES_IS_").length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const attackerUuid = String(
            payload?.attackerActorUuid ?? payload?.causeActorUuid ?? ""
          ).trim();
          if (!attackerUuid) return 0;
          const attacker = _resolveActorByUuidSync(attackerUuid);
          if (!attacker) return 0;
          const raw = isRank
            ? attacker?.system?.props?.npc_rank
            : speciesOf(attacker);
          const val = String(raw ?? "").replace(/_/g, " ").toLowerCase().trim();
          return val && val === needle ? 1 : 0;
        }
        // Dynamic TARGET_SPECIES_IS_<X> — 1 when the trigger SUBJECT's species
        // (enemy template `system.props.species`, e.g. "UNDEAD") matches <X>,
        // else 0. Case-insensitive; underscores → spaces. Players/PCs carry NO
        // species prop, so this returns 0 for them — i.e. a `... == 0` gate
        // treats anything without species data as "not that species" (passes).
        // Used by Beyond the Realms of Death's "if they are not undead" gate:
        //   TARGET_SPECIES_IS_UNDEAD == 0
        if (name.startsWith("TARGET_SPECIES_IS_")) {
          const needle = name
            .slice("TARGET_SPECIES_IS_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          // Subject removed: only a resource event carries its species. Answering 0
          // there would pass a "TARGET_SPECIES_IS_UNDEAD == 0" gate for a slain
          // undead. Other events stay at 0, so a "== 1" rider cannot fire on a corpse.
          if (!subject && payload?.subjectSpecies == null) return 0;
          const species = String(subject ? speciesOf(subject) : payload.subjectSpecies)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          return species && species === needle ? 1 : 0;
        }
        // Dynamic TARGET_RANK_IS_<X> / TARGET_ATTRIBUTE_IS_<X> — the trigger
        // SUBJECT's NPC rank (`system.props.npc_rank`: soldier / elite / champion)
        // and element (`system.props.attribute`: FIRE, ICE, WIND, LIGHTNING…).
        // Twins of TARGET_SPECIES_IS_<X>, same rules: case-insensitive, underscores
        // → spaces, PCs carry neither prop so they answer 0 (a "== 1" gate can never
        // pick a PC). Added 2026-11-12 for Walrog's "food, Food, FOOD" (eat an ally
        // SOLDIER, take on its element). Unresolvable subject → 0.
        if (name.startsWith("TARGET_RANK_IS_") || name.startsWith("TARGET_ATTRIBUTE_IS_")) {
          const isRank = name.startsWith("TARGET_RANK_IS_");
          const needle = name
            .slice((isRank ? "TARGET_RANK_IS_" : "TARGET_ATTRIBUTE_IS_").length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          if (!subject) return 0;
          const raw = isRank ? subject?.system?.props?.npc_rank : subject?.system?.props?.attribute;
          const val = String(raw ?? "").replace(/_/g, " ").toLowerCase().trim();
          return val && val === needle ? 1 : 0;
        }
        // Dynamic SUBTYPE_IS_<X> / TARGET_SUBTYPE_IS_<X> — the SUB-species twins of
        // SPECIES_IS_<X> / TARGET_SPECIES_IS_<X>, reading `system.props.subtype_list`
        // instead of `species`. Needed because the FU species field is coarse: every
        // dragon in this world is species MONSTER and carries its real kind in the
        // subtype (Fafnir + the Drakes are all MONSTER / DRAGON), so a "deal more
        // damage to dragons" gate can only be written against the subtype. Powers the
        // Dragonslayer Pendant's TARGET_SUBTYPE_IS_DRAGON multiplier.
        //
        // The prop is a LIST by name and single-valued in the current data; split on
        // comma/semicolon/pipe and match ANY entry so a future multi-subtype actor
        // (e.g. "DRAGON, UNDEAD") still answers 1 to both. Case-insensitive;
        // underscores → spaces. Actors with no subtype (PCs) return 0.
        // Dynamic ATTACKER_SUBTYPE_IS_<X> — the subtype twin of ATTACKER_SPECIES_IS_<X>:
        // the creature ACTING ON the reactor. On `creature_targeted_by_action` the
        // subject is the reactor itself, so "damage from Dragon-type creatures"
        // (Dragonic Scalemail) needs the attacker's subtype_list, which neither
        // ATTACKER_SPECIES_IS_ (species only) nor SUBTYPE_IS_ (self) can read.
        if (name.startsWith("ATTACKER_SUBTYPE_IS_")) {
          const needle = name.slice("ATTACKER_SUBTYPE_IS_".length).replace(/_/g, " ").toLowerCase().trim();
          const attackerUuid = String(payload?.attackerActorUuid ?? payload?.causeActorUuid ?? "").trim();
          if (!attackerUuid) return 0;
          const attacker = _resolveActorByUuidSync(attackerUuid);
          if (!attacker) return 0;
          const subtypes = String(attacker?.system?.props?.subtype_list ?? "")
            .split(/[,;|]/)
            .map((s) => s.replace(/_/g, " ").toLowerCase().trim())
            .filter(Boolean);
          return subtypes.includes(needle) ? 1 : 0;
        }
        // Dynamic TARGET_AFFINITY_<ELEM> — the trigger SUBJECT's CURRENT affinity to
        // <ELEM> as a rung: VU -1 · NA/NE/blank 0 · RS 1 · IM 2 · AB 3. Reads the
        // prepared (post-AE) system.props.affinity_N. Unknown element / unresolved
        // subject → 0 (neutral). The element→slot map is inlined (snapshot.js
        // AFFINITY_KEY) to avoid the skill-formulas <-> snapshot import cycle.
        // Gates Bane Oils' "loses one of its damage Resistances" options
        // (TARGET_AFFINITY_FIRE == 1 → the target is Resistant to fire).
        if (name.startsWith("TARGET_AFFINITY_")) {
          const SLOT = { physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 };
          const n = SLOT[name.slice("TARGET_AFFINITY_".length).toLowerCase().trim()];
          if (!n) return 0;
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          if (!subject) return 0;
          const v = String(subject?.system?.props?.[`affinity_${n}`] ?? "").trim().toUpperCase();
          return ({ VU: -1, RS: 1, IM: 2, AB: 3 })[v] ?? 0;
        }
        if (name.startsWith("SUBTYPE_IS_") || name.startsWith("TARGET_SUBTYPE_IS_")) {
          const isTarget = name.startsWith("TARGET_");
          const needle = name
            .slice((isTarget ? "TARGET_SUBTYPE_IS_" : "SUBTYPE_IS_").length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          let source = actor;
          if (isTarget) {
            const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
            if (!subjectUuid) return 0;
            source = _resolveActorByUuidSync(subjectUuid);
          }
          if (!source) return 0;
          const subtypes = String(source?.system?.props?.subtype_list ?? "")
            .split(/[,;|]/)
            .map((s) => s.replace(/_/g, " ").toLowerCase().trim())
            .filter(Boolean);
          return subtypes.includes(needle) ? 1 : 0;
        }
        // TARGET_IS_VILLAIN — 1 when the trigger SUBJECT (payload.subjectActorUuid)
        // is a Villain NPC (`system.props.isVillain` truthy), else 0. PCs and
        // ordinary NPCs → 0. Subject-based twin of TARGET_SPECIES_IS_<X> (reads the
        // defeated/triggering creature, not the resolver). Powers Birth of the
        // Cruel's "non-Villain NPC" reanimation gate: `... && TARGET_IS_VILLAIN == 0`.
        // TARGET_WAS_IN_CRISIS — 1 when the trigger SUBJECT was already in Crisis
        // BEFORE this loss, from the pre-damage snapshot. Beyond the Realms of Death's
        // "loses Hit Points while in Crisis": TARGET_AE_COUNT_CRISIS cannot answer that,
        // because it reads the creature after the hit (the hit that enters Crisis has
        // already added the effect). No snapshot on the event = 0.
        if (name === "TARGET_WAS_IN_CRISIS") return payload?.subjectSnapshot?.inCrisis ? 1 : 0;
        // TRIGGER_LOSS_IS_DAMAGE — 1 when this HP loss (or the loss behind this defeat)
        // was damage: an action's hit, a deal_damage row (ticks included), or a
        // consume_resource row aimed at someone else (Omega). HP paid as a cost or a
        // scripted drop reads 0.
        if (name === "TRIGGER_LOSS_IS_DAMAGE") return payload?.isDamage ? 1 : 0;
        if (name === "TARGET_IS_VILLAIN") {
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          if (!subject) return 0;
          return subject?.system?.props?.isVillain ? 1 : 0;
        }
        // Dynamic TARGET_HAS_MY_<STATUS> — PER-TARGET twin of
        // ANY_TARGET_HAS_MY_<STATUS>: 1 when the SINGLE subject being evaluated
        // (payload.subjectActorUuid) carries the named status/AE THAT THIS ACTOR
        // APPLIED. Used by per-target adjustments (adjust_scope:"per_target") that
        // gate on the specific target — e.g. Cognitive Focus's heal-amp only
        // boosts the heal to the focus target. Mirrors TARGET_GRAPPLED_BY_SELF
        // (subject = target, applier = reactor/self).
        if (name.startsWith("TARGET_HAS_MY_")) {
          const needle = name
            .slice("TARGET_HAS_MY_".length)
            .replace(/_/g, " ")
            .toLowerCase()
            .trim();
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          if (!subject) return 0;
          const selfTokenUuid = String(payload?.sourceTokenUuid ?? "").trim();
          const selfActorUuid = String(actor?.uuid ?? "").trim();
          return actorHasNamedStatusFromApplier(subject, needle, selfTokenUuid, selfActorUuid) ? 1 : 0;
        }
        // TARGET_GRAPPLED_BY_SELF — 1 when the trigger SUBJECT (the target) has a
        // "Grappled" AE whose grappler is THIS reactor (the acting creature),
        // else 0. Implements "deals more damage on a creature Grappled BY YOU"
        // (Bite) — not merely "Grappled by anyone" (which TARGET_AE_COUNT_GRAPPLED
        // covers). The grappler is stamped on the Grappled AE's
        // directorAppliedBy.reactorTokenUuid / reactorActorUuid at apply time
        // (see [[project_grappled_advanced_debuff]] P0). Matches TOKEN-first
        // (so one NPC token's grapple doesn't buff a sibling token sharing the
        // same base actor), with an actor-uuid fallback for linked tokens.
        // GRAPPLE_ESCAPE_DL — the DL this actor must beat to break free of
        // whoever holds it: the grappler's `grapple_escape_dl` rule (Luchador
        // Pant: 13), else 10. Read by the Break Free objective's gate.
        // snapshot.escapeDlFacing, published on globalThis (import cycle).
        if (name === "GRAPPLE_ESCAPE_DL") {
          const fn = globalThis.__fuGrappleEscapeDlFacing;
          try { return typeof fn === "function" && actor ? Number(fn(actor)) || 10 : 10; }
          catch (e) { warn("GRAPPLE_ESCAPE_DL reader threw", e); return 10; }
        }
        if (name === "TARGET_GRAPPLED_BY_SELF") {
          const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
          if (!subjectUuid) return 0;
          const subject = _resolveActorByUuidSync(subjectUuid);
          if (!subject) return 0;
          const selfTokenUuid = String(payload?.sourceTokenUuid ?? "").trim();
          const selfActorUuid = String(actor?.uuid ?? "").trim();
          const effects = subject?.effects?.contents ?? Array.from(subject?.effects ?? []);
          for (const e of effects) {
            if (e.disabled || String(e?.name ?? "").trim().toLowerCase() !== "grappled") continue;
            const by = e.flags?.["fabula-ultima-companion"]?.directorAppliedBy;
            if (!by) continue;
            if (selfTokenUuid && by.reactorTokenUuid === selfTokenUuid) return 1;
            if (selfActorUuid && by.reactorActorUuid === selfActorUuid) return 1;
          }
          return 0;
        }
        warnUnknownIdentifier(name);
        return null;  // unknown → fold to 0 in evalNode
    }
  };
}

// Does this actor own an item whose name matches `wantedLower`
// (case-insensitive)? Skill / spell / heroic items all live on
// actor.items; the cross-skill `HAS_SKILL_<NAME>` identifier uses
// this to gate behavior on the bearer's loadout.
function hasNamedSkill(actor, wantedLower) {
  if (!actor) return false;
  const items = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : []);
  // An identifier cannot carry punctuation, so a skill named with an apostrophe
  // ("Queen's Gambit") is asked for as HAS_SKILL_QUEENS_GAMBIT — match the name
  // with punctuation stripped as a fallback.
  const bare = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
  const wantedBare = bare(wantedLower);
  for (const item of items) {
    const nm = String(item?.name ?? "").trim().toLowerCase();
    if (nm === wantedLower || (wantedBare && bare(nm) === wantedBare)) return true;
  }
  return false;
}

// ── Identifier resolvers (kept private; surfaced through buildSkillResolver) ──

function readProp(actor, key) {
  const v = actor?.system?.props?.[key];
  return Number.isFinite(Number(v)) ? Number(v) : 0;
}

// Distinct class identities the actor owns — reads the CSB `class_list`
// dynamic table (each row { $deleted, class_name, level }), unioning
// class_name case-insensitively and skipping deleted / blank rows. Backs
// CLASS_COUNT (Ring of Onions). Mirrors camp-constants.actorHasClass's read of
// the same table.
function countDistinctClasses(actor) {
  const list = actor?.system?.props?.class_list;
  if (!list || typeof list !== "object") return 0;
  const seen = new Set();
  for (const row of Object.values(list)) {
    if (!row || row.$deleted) continue;
    const name = String(row.class_name ?? "").trim().toLowerCase();
    if (name) seen.add(name);
  }
  return seen.size;
}

// True if the actor has any EQUIPPED weapon of the given `weaponType`.
// Walks `actor.items` for items with `item_type === "weapon"` and
// `isEquipped === true`, matching on `category` (CSB's authoritative
// weapon-class field — values like "Arcane", "Sword", "Bow"). Used by
// Spiritist's Healing Power / Support Magic passives which gate on
// "arcane weapon equipped". Returns boolean; the formula adapter
// coerces to 1/0.
//
// Why not `actor.system.props.weapon_list`? Those rows are a derived
// presentation list — they carry `name` + `type` + `uuid` but NOT
// `isEquipped` (the source-of-truth flag lives on the item itself).
// A weapon's category FAMILY, lower-cased. The item flag `weaponTypeOverride`
// wins over the CSB `category` prop — the same flag snapshot.js reads, so "treat
// this weapon category as None" (The Balance) holds for the attack AND for every
// category gate below.
function weaponFamilyOf(item) {
  const override = String(item?.flags?.["fabula-ultima-companion"]?.weaponTypeOverride ?? "").trim();
  if (override) return override.toLowerCase();
  const p = item?.system?.props ?? {};
  return String(p.category ?? p.weapon_type ?? p.type ?? "").toLowerCase();
}

// A field of the weapon's ACTIVE form (weapon_forms prop / weaponForms flag), or
// null when on the base form or the form leaves the field blank.
function activeFormOverride(item, field) {
  const idx = Number(item?.flags?.["fabula-ultima-companion"]?.activeForm ?? 0) || 0;
  if (idx <= 0) return null;
  const raw = item?.system?.props?.weapon_forms;
  const forms = (raw && typeof raw === "object" && Object.keys(raw).length) ? Object.values(raw)
    : (Array.isArray(item?.flags?.["fabula-ultima-companion"]?.weaponForms) ? item.flags["fabula-ultima-companion"].weaponForms : []);
  const v = forms[idx]?.[field];
  return (v === undefined || v === null || String(v).trim() === "") ? null : v;
}

// The weapon Item a contained skill/passive belongs to (its CSB container), or null.
function carrierWeaponOf(actor, skill) {
  const cid = String(skill?.system?.container ?? "").trim();
  if (!cid) return null;
  const it = skill?.parent?.items?.get?.(cid) ?? actor?.items?.get?.(cid) ?? null;
  return String(it?.system?.props?.item_type ?? "").toLowerCase() === "weapon" ? it : null;
}

// The weapon Item worn in the main hand (resolved by the slot's item id —
// shared/equipped-gear.js), or null. Items inside a container are never worn.
function mainHandWeaponOf(actor) {
  if (!actor?.items) return null;
  const pool = (actor.items?.contents ?? []).filter((i) => !i?.system?.container
    && ["weapon", "shield"].includes(String(i?.system?.props?.item_type ?? "").toLowerCase()));
  const it = wornItem(actor, "main", { handPool: pool });
  return String(it?.system?.props?.item_type ?? "").toLowerCase() === "weapon" ? it : null;
}

function hasEquippedWeaponOfType(actor, weaponType) {
  if (!actor) return false;
  const wanted = String(weaponType ?? "").toLowerCase();
  const items = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : []);
  for (const item of items) {
    const p = item?.system?.props ?? {};
    if (String(p.item_type ?? "").toLowerCase() !== "weapon") continue;
    if (!p.isEquipped) continue;
    // `category`/`weapon_type` hold the weapon FAMILY (sword, bow, arcane, …)
    // while `weapon_range` holds melee/ranged. "ranged"/"melee" are ranges,
    // not families — so match against BOTH so HAS_RANGED_WEAPON /
    // HAS_MELEE_WEAPON work (via weapon_range) alongside HAS_ARCANE_WEAPON
    // and other family gates (via category).
    const follows = followsUnarmed(item) ? unarmedShape(actor) : null;
    const cat = follows?.category ?? weaponFamilyOf(item);
    // A transforming weapon's active form may change its range (Lionheart Gun = Ranged).
    const range = String(follows?.range ?? activeFormOverride(item, "weapon_range") ?? p.weapon_range ?? "").toLowerCase();
    // Blade Adept-style alias: a melee dagger that also counts as a sword (weapon-alias.js)
    if (cat === wanted || range === wanted || aliasCategories(actor, cat, range).includes(wanted)) return true;
  }
  // An empty hand counts as an equipped unarmed strike (core p.129; shared/unarmed.js).
  if (hasUnarmedStrike(actor)) {
    const { category, range } = unarmedShape(actor);
    const r = range.toLowerCase();
    if (category === wanted || r === wanted || aliasCategories(actor, category, r).includes(wanted)) return true;
  }
  // "You are treated as having an <X> weapon equipped" (Red Tunic): a live
  // `counts_as_weapon_category` AE change whose comma-list names the family.
  // Gear carriers only count while equipped. Kept local (no snapshot.js import —
  // snapshot.js imports this file).
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const item = ae?.parent?.documentName === "Item" ? ae.parent : null;
    const itype = String(item?.system?.props?.item_type ?? "").toLowerCase();
    if (["accessory", "armor", "weapon", "shield"].includes(itype) && item?.system?.props?.isEquipped !== true) continue;
    for (const ch of (ae.changes ?? [])) {
      if (ch?.key !== "counts_as_weapon_category") continue;
      if (String(ch.value ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean).includes(wanted)) return true;
    }
  }
  return false;
}

// True if the weapon ACTUALLY USED in the in-flight action is of family
// `weaponType`. The used-weapon twin of hasEquippedWeaponOfType: that one asks
// "do you OWN one", this asks "did you SWING one".
//
// The distinction matters whenever a rider is scoped to a weapon family but its
// carrier is NOT that weapon — a Flail-scoped accessory (Mistress Mask) would
// otherwise fire on a bow shot merely because a Flail sat in the other hand.
// (`reaction_requires_weapon_used` can't cover this: it matches the carrier's
// OWN weapon or its container, and an accessory has neither.)
//
// Resolves `payload.weaponUuid` — threaded by the attack pipeline, the same
// field reactionWeaponUsedSatisfied matches on — then applies the SAME
// family-or-range comparison as hasEquippedWeaponOfType so both identifiers
// speak one vocabulary. Returns false when no weapon is threaded (a spell, a
// non-weapon skill), so a `== 1` gate fails CLOSED.
function usedWeaponIsOfType(payload, weaponType) {
  const uuid = String(payload?.weaponUuid ?? "").trim();
  const wanted = String(weaponType ?? "").toLowerCase();
  // A weaponless action that declares a family (action_weapon_category, carried
  // as payload.actionWeaponCategory: Kalina's dives = Spear) counts as that family.
  const declared = String(payload?.actionWeaponCategory ?? "").trim().toLowerCase();
  if (!uuid) return !!declared && declared === wanted;
  if (isUnarmedUuid(uuid)) {
    // The world item belongs to nobody: the category is the ATTACKER's.
    const attacker = _resolveActorByUuidSync(String(payload?.sourceActorUuid ?? payload?.attackerActorUuid ?? ""));
    const { category, range } = unarmedShape(attacker);
    const r = range.toLowerCase();
    return category === wanted || r === wanted || aliasCategories(attacker, category, r).includes(wanted);
  }
  let item = null;
  try {
    item = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid) ?? null;
  } catch (_e) { return false; }
  const p = item?.system?.props ?? null;
  if (!p) return false;
  // Not a weapon: a monster Attack item (the NPC pseudo-weapon's uuid) counts as
  // the family it declares, if any (Crysta's Moonlight Blade = Dagger).
  if (String(p.item_type ?? "").toLowerCase() !== "weapon") return actionWeaponCategoryOf(p) === wanted;
  const follows = followsUnarmed(item) ? unarmedShape(item.parent) : null;
  const cat = follows?.category ?? weaponFamilyOf(item);
  const range = String(follows?.range ?? p.weapon_range ?? "").toLowerCase();
  return cat === wanted || range === wanted || aliasCategories(item?.parent ?? null, cat, range).includes(wanted);
}

// True if the actor has any EQUIPPED item with the given `item_type`
// (e.g. "shield", "armor"). Optional `requireMartial` filters for
// items whose `isMartial` flag is true — matches CSB's stored bool
// field on armor/shield items. Used by `HAS_SHIELD` and
// `HAS_MARTIAL_ARMOR` formula identifiers for Dodge's RAW gate.
function hasEquippedItemOfType(actor, item_type, { requireMartial = false } = {}) {
  if (!actor) return false;
  const wanted = String(item_type ?? "").toLowerCase();
  const items = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : []);
  for (const item of items) {
    const p = item?.system?.props ?? {};
    if (String(p.item_type ?? "").toLowerCase() !== wanted) continue;
    if (!p.isEquipped) continue;
    if (requireMartial && !p.isMartial) continue;
    return true;
  }
  return false;
}

// Damage of `valueType` a post-damage payload DEALT to its target; 0 for any
// other resource and for a hit the target absorbed (valueDirection "recover").
function resourceDealt(payload, valueType) {
  if (payload?.valueType !== valueType) return 0;
  if (payload?.valueDirection === "recover") return 0;
  return Number(payload?.finalValue) || 0;
}

// Count of EQUIPPED items of a given `item_type` — the multi-item
// generalisation of `hasEquippedItemOfType`. Used by Dual Shieldbearer
// (`EQUIPPED_SHIELD_COUNT >= 2` to gate the Twin Shields virtual
// weapon) and by any future "wield N copies of X" rule.
function countEquippedItemsOfType(actor, item_type) {
  if (!actor) return 0;
  const wanted = String(item_type ?? "").toLowerCase();
  const items = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : []);
  let count = 0;
  for (const item of items) {
    const p = item?.system?.props ?? {};
    if (String(p.item_type ?? "").toLowerCase() !== wanted) continue;
    if (!p.isEquipped) continue;
    count += 1;
  }
  return count;
}

// Slug a skill NAME into the suffix used by the runtime skill-level-boost
// flag family: lowercase, non-alphanumeric runs collapsed to "_", edges
// trimmed. "Capote" → "capote", "Thread the Horns" → "thread_the_horns".
export function skillNameSlug(name) {
  return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// RUNTIME skill-level boost. Gear/effects can raise a skill's EFFECTIVE level
// at resolution time — WITHOUT persistently mutating skill.system.level — by
// carrying an AE that ADDs to a flag in the
//   flags.fabula-ultima-companion.skill_level_bonus_<slug>
// family (<slug> = skillNameSlug of the target skill's name), plus a universal
// `skill_level_bonus_all` that lifts every skill. Mirrors the check_mod_* /
// damage_dealt_mult_* idiom: the scope lives in the flag NAME, so this is fully
// data-driven with no per-skill engine branch. Matador Cape's "【Provoke】SL+1"
// rides `skill_level_bonus_capote` +1 while equipped. ADD-mode flags need no
// accumulator seeding (an absent flag reads as 0). Read by the `SL` identifier
// (both formula evaluators) and getNamedSkillLevel so SL_<NAME> reflects it too.
export function skillLevelBonus(actor, skill) {
  const fns = actor?.flags?.["fabula-ultima-companion"];
  if (!fns || !skill) return Number(fns?.skill_level_bonus_all) || 0;
  const slug = skillNameSlug(skill?.name);
  const perSkill = slug ? (Number(fns[`skill_level_bonus_${slug}`]) || 0) : 0;
  return perSkill + (Number(fns.skill_level_bonus_all) || 0);
}

// Current SL of the named skill on the actor, 0 if not owned. Used by
// the dynamic `SL_<NAME>` formula identifier — Dual Shieldbearer reads
// `SL_DEFENSIVE_MASTERY` to add the bearer's Defensive Mastery SL as
// the Twin Shields damage rider. Skill items expose level at
// `system.level`, `system.props.skill_level`, or `system.props.level`
// depending on template — check all three (same fallback chain as the
// `SL` identifier in buildSkillResolver). Reads the ONE rule (skillLevelOf):
// every copy of a skill reports the same level (learned + worn gear), so the
// first copy found is enough.
function getNamedSkillLevel(actor, wantedLower) {
  if (!actor) return 0;
  const items = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : []);
  for (const item of items) {
    if (String(item?.name ?? "").trim().toLowerCase() !== wantedLower) continue;
    return skillLevelOf(actor, item, { blankAs: 0, floor: 0 });
  }
  return 0;
}

// Build a per-source breakdown of an actor's damage bonus for an attack
// hand. Surfaced in the action-card Damage tooltip so the player sees
// where each +N came from (weapon base, Hoplite, Twin Shields' SL_DM,
// free-action grant, etc.).
//
// Returns: [{source: "Weapon (Muscly Arm)", amount: 5}, {source: "Hoplite", amount: 5}, ...]
//
// Strategy:
//   1. Look up the equipped item for the hand → its `damage_bonus` is the
//      weapon base. PC main reads `props.main_hand`; PC off reads
//      `props.off_hand`. NPCs lack these props and fall through to a
//      single "Weapon (name)" entry equal to weapon.damageBonus.
//   2. Walk `actor.appliedEffects` for AEs whose `changes[]` write to
//      the prop CSB stores the hand's aggregated damage_bonus
//      (`weapon1_damage` for main, `off_mod_2` for off). Each contributing
//      AE adds a `{source: ae.name, amount}` entry.
//   3. Caller appends grant entries (free-action damageBonus) after.
//
// The parsed AE contribution is an APPROXIMATION:
//   - Numeric value strings → use the number directly.
//   - `aeXxxWhen("query", "N")` gate values → use N (assumes the gate is
//     active; appliedEffects already filters disabled/suppressed AEs).
//   - Other formula values → fall through to 0 (won't surface).
// If the sum of parts doesn't match `weapon.damageBonus`, an "Other"
// entry absorbs the difference so the breakdown remains internally
// consistent. False-positive Hoplite (gate active showing as
// contributing when the slot conditions actually evaluated false) is
// caught by this reconciliation.
export function buildDamageBonusParts({ actor, weapon, hand = "main", attackGrant = null } = {}) {
  const parts = [];
  if (!weapon) return parts;
  const targetKey = hand === "off" ? "off_mod_2" : "weapon1_damage";
  const handNameKey = hand === "off" ? "off_hand" : "main_hand";
  const expectedTotal = Number(weapon.damageBonus) || 0;
  const grantAmount = attackGrant ? (Number(attackGrant.damageBonus) || 0) : 0;
  // The grant contributes outside the actor-level AE walk; expected total
  // for the AE-derived breakdown excludes it.
  const aggregateTarget = expectedTotal - grantAmount;

  // 1. Weapon base — from the equipped item.
  const handName = actor?.system?.props?.[handNameKey];
  let weaponName = weapon?.name ?? "Weapon";
  let weaponBase = 0;
  if (handName) {
    // The worn item by slot id (shared/equipped-gear.js), so a refined/renamed
    // weapon still shows as "Weapon (+6 Zarg's Bow)" instead of falling to "Other".
    const item = actor?.items ? wornItem(actor, hand === "off" ? "off" : "main") : null;
    if (item) {
      weaponBase = Number(item.system?.props?.damage_bonus ?? 0) || 0;
      weaponName = item.name;
    }
  }
  // NPCs (no weapon_list / no main_hand): the pseudo-weapon's damageBonus IS
  // the attack's base damage, so attribute it to a named line (the attack name)
  // instead of letting it fall through to "Other (unattributed)" below.
  if (weapon?.unarmed) {
    // An empty hand's unarmed strike: its base is the world item's, buffs are listed below.
    weaponBase = Number(globalThis.game?.items?.get?.(UNARMED_STRIKE_ID)?.system?.props?.damage_bonus ?? 0) || 0;
  } else if (!handName && weapon) {
    weaponBase = aggregateTarget; // = weapon.damageBonus − grant
  }
  if (weaponBase !== 0 || handName) {
    parts.push({ source: handName ? `Weapon (${weaponName})` : weaponName, amount: weaponBase });
  }

  // 2. Actor AE contributions to the target prop key.
  let effs = [];
  try {
    if (actor?.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor?.allApplicableEffects) effs = Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    else if (actor?.effects?.contents) effs = actor.effects.contents;
  } catch (_e) { effs = []; }

  const gateValueRe = /^ae\w+When\s*\(\s*["'][^"']*["']\s*,\s*["']?(-?\d+(?:\.\d+)?)["']?\s*\)$/i;
  const numericRe = /^-?\d+(?:\.\d+)?$/;
  for (const ae of effs) {
    if (ae?.disabled) continue;
    for (const change of (ae?.changes ?? [])) {
      if (change.key !== targetKey) continue;
      if (Number(change.mode) !== 2) continue; // Only ADD mode counts as a contribution
      const raw = String(change.value ?? "").trim();
      let amount = 0;
      if (numericRe.test(raw)) {
        amount = Number(raw);
      } else {
        const gateMatch = raw.match(gateValueRe);
        if (gateMatch) amount = Number(gateMatch[1]) || 0;
      }
      if (amount !== 0) {
        parts.push({ source: ae.name || "Effect", amount });
      }
    }
  }

  // 3. Reconciliation — if the AE walker over- or under-counted (gate
  //    parsing approximation), absorb the difference into an "Other"
  //    entry so the displayed parts sum to weapon.damageBonus - grant.
  const parsedSum = parts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const discrepancy = aggregateTarget - parsedSum;
  if (discrepancy !== 0) {
    parts.push({ source: "Other (unattributed)", amount: discrepancy });
  }

  // 4. Free-action grant — explicit, distinct from AE-driven bonuses.
  if (grantAmount !== 0) {
    parts.push({ source: attackGrant?.sourceLabel || "Free Action grant", amount: grantAmount });
  }

  return parts;
}

// Sync uuid → actor lookup. Foundry V12's fromUuidSync handles top-
// level actors (Actor.xxx) and embedded ones (Scene.x.Token.y.Actor.z).
// Used by TARGET_STATUS_COUNT to resolve the trigger's subject during
// formula evaluation (the formula resolver is sync, so we can't await).
// Returns null on miss — caller folds to 0.
// Summon test for IS_SUMMON. An unlinked token's synthetic actor carries its
// token (`actor.token`); a LINKED summon's flags live on its scene token(s), so
// those are checked too.
function _isSummonActor(actor) {
  if (!actor) return false;
  const truthy = (v) => v === true || v === "true" || v === 1 || v === "1";
  const flagged = (td) => {
    const f = td?.flags?.["fabula-ultima-companion"] ?? {};
    return !!(f.isSummon || f.isPhantasm || f.summonedBy);
  };
  if (flagged(actor.token)) return true;
  const p = actor.system?.props ?? {};
  if (truthy(p.isSummon) || truthy(p.isPhantasm)) return true;
  try {
    for (const t of actor.getActiveTokens?.(false, true) ?? []) if (flagged(t)) return true;
  } catch { /* no canvas */ }
  return false;
}

// THE "player character" test for IS_PLAYER_CHARACTER and ENEMY_PLAYER_CHARACTER_COUNT
// (one definition, so a gate and the pick it guards agree). Same exclusions as Soul
// Tithe's players() and the Massive join card: an NPC (npc_rank or species), a guest,
// a battlefield / conflict object, a persistent summon, a summon / phantasm.
function _isPlayerCharacterActor(a) {
  if (!a) return false;
  const sp = a.system?.props ?? {};
  if (String(sp.npc_rank ?? "").trim() || String(sp.species ?? "").trim()) return false;
  const f = a.flags?.["fabula-ultima-companion"] ?? {};
  if (f.bdGuest || f.bdObject || f.conflictObject || f.isPersistentSummon) return false;
  if (_isSummonActor(a)) return false;
  return true;
}

function _resolveActorByUuidSync(uuid) {
  try {
    const doc = foundry.utils.fromUuidSync?.(uuid) ?? fromUuidSync?.(uuid);
    if (!doc) return null;
    // Token uuids resolve to a TokenDocument — unwrap to actor.
    if (doc.actor) return doc.actor;
    if (doc.documentName === "Actor") return doc;
    return null;
  } catch (_e) { return null; }
}

// AE-name → identifier-needle normalization. Identifier names can only carry
// [A-Z0-9_] (underscores decode to spaces), so an AE named with a HYPHEN —
// "Half-Life" — would otherwise be unreachable by the whole AE_*_<NAME>
// identifier family (needle "half life" ≠ raw "half-life"). Hyphens in the AE
// name normalize to spaces (runs collapse) before comparing.
function aeNameForNeedle(name) {
  return String(name ?? "").replace(/-/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

// The creature's species FOR RULES PURPOSES — its own, unless an effect has
// overridden it (Petrify: "this creature is treated as Construct").
//
// The override lives on a FLAG, not on `system.props.species`, for two reasons:
//   1. An AE simply cannot write that prop on a PC — the CSB character template
//      has no `species` field, so the change is dropped at prepareData. Measured,
//      not assumed: an OVERRIDE-mode change left species null on a PC while the
//      same AE moved an NPC ELEMENTAL → CONSTRUCT.
//   2. Adding the field to close (1) would be actively harmful. The ABSENCE of a
//      species prop is how `isAdvancementSubject` and the sim / test-battle actor
//      pickers tell a PC from an NPC — both are Foundry "character" documents with
//      no other distinguishing mark. Give PCs a species and every PC silently
//      stops being eligible to level up.
// Same problem and same shape as the `affinity_class_{strike,magic}` flags in
// apply-damage-core.js, whose comment gives the identical rationale.
//
// ONLY the SPECIES_IS_* identifier family consults this. The PC/NPC
// discriminators keep reading the raw prop and are deliberately untouched.
// Subtype has no override — Petrify changes species, not sub-species.
function speciesOf(actor) {
  const override = actor?.flags?.["fabula-ultima-companion"]?.species_override;
  return String(override ?? actor?.system?.props?.species ?? "");
}

// True if the actor carries a non-disabled status/AE matching `needle`
// (lowercased, spaces). Matches by FU status id — `statuses[]` contains the
// needle as a substring, so "weak" matches both "weak" and "fud-weak" — or by
// exact AE name ("Weak"). Powers the ANY_TARGET_HAS_<STATUS> identifier.
function actorHasNamedStatus(actor, needle) {
  if (!actor?.effects || !needle) return false;
  const effects = actor.effects.contents ?? Array.from(actor.effects);
  for (const e of effects) {
    if (e.disabled) continue;
    const statuses = e.statuses ? Array.from(e.statuses) : [];
    if (statuses.some((s) => String(s).toLowerCase().includes(needle))) return true;
    if (aeNameForNeedle(e?.name) === needle) return true;
  }
  return false;
}

// Per-applier twin of actorHasNamedStatus: the matching status/AE must ALSO
// have been applied by the given applier — matched TOKEN-first, then actor uuid
// (same discriminator as TARGET_GRAPPLED_BY_SELF, so one NPC token's mark doesn't
// credit a sibling token sharing the base actor). Powers ANY_TARGET_HAS_MY_<STATUS>.
export function actorHasNamedStatusFromApplier(actor, needle, applierTokenUuid, applierActorUuid) {
  if (!actor?.effects || !needle) return false;
  const effects = actor.effects.contents ?? Array.from(actor.effects);
  for (const e of effects) {
    if (e.disabled) continue;
    const statuses = e.statuses ? Array.from(e.statuses) : [];
    const matches = statuses.some((s) => String(s).toLowerCase().includes(needle))
      || aeNameForNeedle(e?.name) === needle;
    if (!matches) continue;
    const by = e.flags?.["fabula-ultima-companion"]?.directorAppliedBy;
    if (!by) continue;
    if (applierTokenUuid && by.reactorTokenUuid === applierTokenUuid) return true;
    if (applierActorUuid && by.reactorActorUuid === applierActorUuid) return true;
  }
  return false;
}

// Count active, non-disabled debuff-classified effects on the actor.
// Three independent classifier sources, checked in order — first match wins:
//   1. AEM `inferCategory` — preferred (heuristic + registry-aware).
//   2. `flags.fabula-ultima-companion.category` — explicit author tag.
//   3. `system.tags` array — opt-in classification per
//      [[opt-in-ae-classification]]. AEs from the standard
//      status-applying pipeline (Slow, Dazed, etc.) write
//      `system.tags: ["debuff"]`.
//
// Prior bug (fixed 2026-05-30): step 3 read `eff.system?.tags?.category`
// assuming an OBJECT, but `system.tags` is in fact an ARRAY. So even
// when an AE was correctly tagged with ["debuff"], the lookup failed
// silently and the count under-reported by every non-AEM-classified
// debuff. Cheap Shot's TARGET_STATUS_COUNT gate read 0 for any target
// whose debuffs came from the standard apply_ae path.
// RAW FU Status Effects — the six conditions any AE can apply. Recognised
// by their canonical Foundry status IDs so an AE with `statuses: ["weak"]`
// (regardless of provenance — Hinder pipeline, AE Manager UI, sheet edit,
// legacy template) counts toward TARGET_STATUS_COUNT. The opt-in
// `system.tags: ["debuff"]` path (and AEM/flag classifiers) still apply,
// for AEs whose status array doesn't match a RAW debuff but the author
// wants counted (e.g. Vismagus's custom "Sluggish" debuff).
const RAW_DEBUFF_STATUSES = new Set([
  "weak", "dazed", "shaken", "slow", "enraged", "poisoned",
]);

function countStatusDebuffs(actor) {
  // Single source of truth: delegate to the shared identifier registry when
  // present (see scripts/shared/identifier-registry.js). The body below is a
  // fail-soft fallback for the case the registry hasn't loaded.
  const reg = globalThis["oni.IdentifierRegistry"];
  if (reg?.countDebuffs) return reg.countDebuffs(actor);
  if (!actor?.effects) return 0;
  const effects = Array.from(actor.effects);
  const aem = globalThis.FUCompanion?.api?.activeEffectManager;
  let count = 0;
  for (const eff of effects) {
    if (eff.disabled) continue;
    // 1. AEM classifier.
    let aemCat = null;
    try { aemCat = aem?.inferCategory?.(eff); } catch {}
    if (String(aemCat ?? "").toLowerCase() === "debuff") { count++; continue; }
    // 2. Explicit flag.
    const flagCat = eff.flags?.["fabula-ultima-companion"]?.category;
    if (String(flagCat ?? "").toLowerCase() === "debuff") { count++; continue; }
    // 3. system.tags array contains "debuff".
    const tags = eff.system?.tags;
    if (Array.isArray(tags) && tags.includes("debuff")) { count++; continue; }
    // 4. statuses[] array contains a RAW FU debuff status ID. Catches
    //    AEs applied by paths that didn't tag system.tags (manual sheet
    //    placement, legacy templates, etc.) — the status ID itself is
    //    the canonical identity of a RAW debuff, so trusting it here
    //    keeps Cheap Shot et al. firing on standard debuffs regardless
    //    of how the AE landed.
    const statuses = eff.statuses;
    if (statuses && typeof statuses[Symbol.iterator] === "function") {
      let matched = false;
      for (const s of statuses) {
        if (RAW_DEBUFF_STATUSES.has(String(s).toLowerCase())) { matched = true; break; }
      }
      if (matched) { count++; continue; }
    }
  }
  return count;
}

// ── enemy distinct status counting (Zero Trigger: Strategy) ──────────────
// RAW: trigger fires when enemies collectively suffer "two or more DIFFERENT
// status effects". We union the debuff IDENTITIES across all enemy combatants
// and return the set size — two Dazed enemies = 1, one Dazed + one Slow = 2.
// Identity = a RAW status id if present, else the AE's first status id, else
// its normalized name (so custom debuffs like Burn/Frightened dedupe too).
function _combatDisposition(actor) {
  // Order: the director's own combat roster (placed token; game.combat is null in the Battle
  // Director), game.combat, a placed token, and only then the PROTOTYPE (the template default).
  let d = null;
  try {
    const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
    const c = dc?.combatants?.find?.((x) => x.actorDoc === actor || (actor?.uuid && x.actorDoc?.uuid === actor.uuid));
    d = c?.tokenDoc?.disposition ?? null;
  } catch {}
  if (d == null) d = globalThis.game?.combat?.combatants?.find?.((c) => c.actor === actor)?.token?.disposition;
  if (d == null) {
    try { const t = actor?.getActiveTokens?.(true, true)?.[0]; d = t?.document?.disposition ?? t?.disposition; } catch {}
  }
  if (d == null) d = actor?.prototypeToken?.disposition;
  const n = d == null ? NaN : Number(d);
  return Number.isFinite(n) ? n : null;
}

function collectDebuffStatusKeys(actor) {
  const out = new Set();
  if (!actor?.effects) return out;
  const aem = globalThis.FUCompanion?.api?.activeEffectManager;
  for (const eff of Array.from(actor.effects)) {
    if (eff.disabled) continue;
    const statuses = (eff.statuses && typeof eff.statuses[Symbol.iterator] === "function")
      ? [...eff.statuses].map((s) => String(s).toLowerCase()) : [];
    let isDebuff = false;
    let key = null;
    for (const s of statuses) { if (RAW_DEBUFF_STATUSES.has(s)) { isDebuff = true; key = s; break; } }
    if (!isDebuff) {
      let aemCat = null; try { aemCat = aem?.inferCategory?.(eff); } catch {}
      const flagCat = eff.flags?.["fabula-ultima-companion"]?.category;
      const tags = eff.system?.tags;
      if (String(aemCat ?? "").toLowerCase() === "debuff"
        || String(flagCat ?? "").toLowerCase() === "debuff"
        || (Array.isArray(tags) && tags.includes("debuff"))) {
        isDebuff = true;
      }
    }
    if (!isDebuff) continue;
    if (!key) key = statuses[0] ?? String(eff.name ?? "").trim().toLowerCase();
    if (key) out.add(key);
  }
  return out;
}

// The six Bond emotions (Core p.~46). Backs the <EMO> suffix of
// BOND_WITH_ANY_TARGET_<EMO> / BOND_PRESENT_<EMO>; an unknown suffix falls
// through to the unknown-identifier warning instead of silently reading 0.
const BOND_EMOTIONS = new Set(["admiration", "inferiority", "loyalty", "mistrust", "affection", "hatred"]);

// Strongest Bond the reactor holds toward ANY creature in the trigger's
// target/hit list, optionally only Bonds carrying `emotion`. Returns the best
// emotion-count found, else 0. Prefers the HIT list; with no target keys in the
// payload (e.g. creature_defeated) it falls back to the payload subject.
function bondWithAnyTarget(actor, payload, emotion = null) {
  if (!actor) return 0;
  const list = payload?.hitTargets ?? payload?.hitTargetTokenUuids
    ?? payload?.targetActorUuids ?? payload?.targets
    ?? payload?.targetTokenUuids
    ?? (payload?.subjectActorUuid ? [payload.subjectActorUuid] : []);
  const slots = getBondSlots(actor);
  if (!slots.length || !Array.isArray(list)) return 0;
  let best = 0;
  for (const ref of list) {
    const a = _resolveActorByUuidSync(String(ref));
    if (!a) continue;
    const names = [a.name, a.token?.name, a.prototypeToken?.name]
      .filter(Boolean).map((n) => String(n).toLowerCase());
    for (const slot of slots) {
      if (emotion && !slot.emotions.includes(emotion)) continue;
      if (names.includes(String(slot.name).toLowerCase())) {
        best = Math.max(best, slot.emotions.filter(Boolean).length);
      }
    }
  }
  return best;
}

// 1 if a creature the actor holds a Bond of `emotion` toward is on the viewed
// scene: not the actor itself, not hidden (a concealed rival must not light the
// player's prompt), not inert/untargetable, and above 0 HP. Canvas only — the
// BD makes no Foundry Combat, and reactors are collected from the canvas too.
function bondPresentOnScene(actor, emotion) {
  if (!actor) return 0;
  const want = new Set(getBondSlots(actor)
    .filter((s) => s.emotions.includes(emotion))
    .map((s) => s.name.toLowerCase()));
  if (!want.size) return 0;
  for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
    const a = t?.actor;
    if (!a || a === actor || t.document?.hidden) continue;
    if (_isUntargetable(a)) continue;
    const hp = Number(a.system?.props?.current_hp);
    if (Number.isFinite(hp) && hp <= 0) continue;
    const names = [a.name, t.document?.name, a.prototypeToken?.name].filter(Boolean);
    if (names.some((n) => want.has(String(n).toLowerCase()))) return 1;
  }
  return 0;
}

// <<nox-opponent-mirror:begin>>
// Zero-import MIRROR of isTargetBlockedFor (battle-director/snapshot.js): "target holds
// cannot_be_targeted_by:opponent and the performer is an opponent by NATURAL side or by the
// performer's allegiance override (Charm). (user ruling 2026-12-05: a Servant's permanent Soul Fragment is targetable by the party; this reverses 2026-11-20. Only the Servant itself stays blocked.)
// Neutral (0) is not an opponent; performer or
// dispositions unknown => blocked (fail closed). Drift-tested by
// shared/target-block-drift.test.mjs; keep in step with snapshot.js.
function _noxOpponentBlockedFor(target, performer, opts = {}) {
  const live = (a) => (a?.appliedEffects ? Array.from(a.appliedEffects) : (a?.effects?.contents ?? Array.from(a?.effects ?? [])));
  // Dragon's Gate sides (2026-12-09): `battle_side` left|right|both. Both creatures carry a side,
  // neither is "both" and the sides differ => blocked. Fail OPEN: no performer or no side = no side rule.
  const side = (a) => { for (const ae of live(a)) { if (ae?.disabled) continue; for (const ch of (ae?.changes ?? [])) { if (ch?.key === "battle_side") return String(ch.value ?? "").trim().toLowerCase(); } } return ""; };
  if (target && performer && performer !== target && !(performer.uuid && performer.uuid === target.uuid)) {
    const ts = side(target), ps = side(performer);
    if (ts && ps && ts !== "both" && ps !== "both" && ts !== ps) return true;
  }
  let has = false;
  for (const ae of live(target)) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "cannot_be_targeted_by") continue;
      if (String(ch.value ?? "").trim().toLowerCase().split(/[\s,]+/).includes("opponent")) has = true;
    }
  }
  if (!has) return false;
  if (!performer) return true;
  if (performer === target || (performer.uuid && performer.uuid === target.uuid)) return false;
  const aD = opts.performerDisp, tD = opts.targetDisp;
  const aN = Number(aD), tN = Number(tD);
  const known = aD != null && tD != null && Number.isFinite(aN) && Number.isFinite(tN);
  const natural = !known ? "unknown" : (aN === 0 || tN === 0) ? "neutral" : (aN === tN ? "ally" : "enemy");
  let eff = natural;
  let gated = false;
  for (const ae of live(performer)) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "ignore_action_gating") continue;
      const v = String(ch.value ?? "").trim();
      if (v && v !== "0" && v.toLowerCase() !== "false") gated = true;
    }
  }
  if (!gated) {
    const tokenUuid = opts.targetTokenUuid ?? null, actorUuid = target.uuid ?? null;
    outer: for (const ae of live(performer)) {
      if (ae?.disabled) continue;
      for (const ch of (ae?.changes ?? [])) {
        if (ch?.key !== "allegiance_override") continue;
        const raw = String(ch.value ?? "").trim();
        const i = raw.indexOf(":");
        if (i <= 0) continue;
        const to0 = raw.slice(0, i).trim().toLowerCase();
        const to = raw.slice(i + 1).trim().toLowerCase();
        if (!to0 || (to !== "ally" && to !== "enemy")) continue;
        if (to0 === natural || to0 === tokenUuid || to0 === actorUuid) { eff = to; break outer; }
      }
    }
  }
  if (natural === "enemy" || eff === "enemy") return true;
  return natural === "unknown" && eff === "unknown";
}
// <<nox-opponent-mirror:end>>

// Living, visible, targetable opponents of `actor` on the active Battle
// Director's dCombat roster ([] when no director: callers fail closed). Mirrors
// the filters of snapshotEligibleTargetsFromDCombat (snapshot.js; imported
// there, so not importable here without a cycle): HP > 0, token not hidden,
// no unconditional target block (_isUntargetable), Nox Servant opponent block.
// Flying, read exactly as snapshot.targetIsFlying (the melee range gate) reads it —
// copied, not imported: snapshot.js imports this module. A `flying_grounded`
// change suppresses it; else the Flying status id or an AE named "Flying" over
// appliedEffects (so an item's transfer AE counts).
function _actorIsFlying(actor) {
  if (!actor) return false;
  const effs = actor.appliedEffects ?? actor.effects?.contents ?? actor.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if ((ae.changes ?? []).some((ch) => ch?.key === "flying_grounded")) return false;
  }
  let id = null;
  try {
    id = (globalThis.CONFIG?.statusEffects ?? []).find(
      (s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "flying"
    )?.id ?? null;
  } catch { id = null; }
  if (id && actor.statuses?.has?.(id)) return true;
  return Array.from(effs).some((e) => !e?.disabled && (
    (id && e.statuses?.has?.(id)) || String(e.name ?? "").trim().toLowerCase() === "flying"));
}

export function directorOpponentsOf(actor) {
  if (!actor) return [];
  let list = [];
  try {
    const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
    list = dc?.combatants ? (Array.isArray(dc.combatants) ? dc.combatants : Object.values(dc.combatants)) : [];
  } catch { return []; }
  const myDisp = _combatDisposition(actor);
  if (myDisp == null) return [];
  const out = [];
  for (const c of list) {
    const a = c?.actorDoc ?? c?.actor ?? null;
    if (!a || a === actor || (actor.uuid && a.uuid === actor.uuid)) continue;
    if (c.defeated === true || c.tokenDoc?.hidden === true) continue;
    if (!(Number(a.system?.props?.current_hp ?? a.system?.props?.hp ?? 0) > 0)) continue;
    if (_isUntargetable(a)) continue;
    const disp = Number(c.disposition ?? c.tokenDoc?.disposition ?? a.prototypeToken?.disposition);
    if (!Number.isFinite(disp) || disp * myDisp >= 0) continue;
    if (_noxOpponentBlockedFor(a, actor, { performerDisp: myDisp, targetDisp: disp })) continue;
    out.push(a);
  }
  return out;
}

// Enemy actors relative to `actor` (opposite disposition sign). Prefers the
// Foundry combat roster, but FALLS BACK to canvas tokens — the Battle Director
// runs on its own `dCombat` and often leaves `game.combat` null, so a combat-
// only scan would miss every enemy mid-battle. Single source for every
// enemy-iterating formula (ENEMY_DISTINCT_STATUS_COUNT, ENEMY_IN_CRISIS).
// A creature declaring `cannot_be_targeted_by: "any"` is invisible to enemy/ally
// COUNTS too, so it never sways an enemy's ENEMY_COUNT branch or a PC's
// ALLY_COUNT. Counting a creature no action can ever reach would make every
// count-gated branch fire on a body that cannot participate.
//
// Read inline rather than imported: snapshot.js (the canonical reader) already
// imports THIS file, so importing back would close a cycle. The shared thing is
// the AE contract, not the code — keep in step with
// `getTargetSideBlocks` / `hasUnconditionalTargetBlock` in snapshot.js.
function _isUntargetable(a) {
  const effects = a?.effects?.contents ?? a?.effects ?? [];
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "cannot_be_targeted_by") continue;
      if (String(ch.value ?? "").trim().toLowerCase().split(/[\s,]+/).includes("any")) return true;
    }
  }
  return false;
}

function enemyActorsOf(actor) {
  if (!actor) return [];
  const myDisp = _combatDisposition(actor);
  if (myDisp == null) return [];
  const out = [];
  const seen = new Set();
  const consider = (a, disp) => {
    if (!a || a === actor || seen.has(a)) return;
    if (_isUntargetable(a)) return; // guest is inert — never counted
    if (_noxOpponentBlockedFor(a, actor, { performerDisp: myDisp, targetDisp: disp })) return; // Nox Servant: opponent-only block
    const d = Number(disp);
    if (!Number.isFinite(d) || d * myDisp >= 0) return; // not an enemy
    seen.add(a);
    out.push(a);
  };
  const combat = globalThis.game?.combat;
  const roster = combat?.combatants;
  if (roster && (roster.size || roster.length)) {
    for (const c of roster) consider(c.actor, c.token?.disposition ?? _combatDisposition(c.actor));
    return out;
  }
  for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
    consider(t?.actor, t.document?.disposition ?? t.disposition);
  }
  return out;
}

// Disposition of the trigger SUBJECT relative to `actor`: "ally" | "enemy" |
// "neutral" | null (unresolvable / no subject / the subject IS the actor).
//
// Fills a real gap in the vocabulary: SUBJECT_IS_SELF / _MY_SUMMON / _MY_PHANTASM
// existed, but nothing asked the plain "was that an ally or an enemy I just hit".
// `reaction_source` answers it for the event SOURCE only, and `reaction_action_
// target` asks about the ACTION's target LIST — which on a multi-victim action
// stays true for every victim, so it can't scope a per-victim rider.
//
// Sign rules are taken from allyActorsOf / enemyActorsOf verbatim (strict
// same-sign = ally, opposite sign = enemy, 0 = neutral and neither) so the whole
// file speaks ONE allegiance convention. Uses _combatDisposition for BOTH sides —
// combat roster, then prototypeToken, then active tokens — which is deliberately
// more forgiving than skill-effects' subjectMatchesSource (canvas placeables
// only, no fallback); that narrower lookup is why an "enemy"-sourced row cannot
// resolve at all in a headless page.
function subjectDispositionVs(actor, payload) {
  const subjectUuid = String(payload?.subjectActorUuid ?? "").trim();
  if (!actor || !subjectUuid) return null;
  const subject = _resolveActorByUuidSync(subjectUuid);
  if (!subject || subject === actor || subject.uuid === actor.uuid) return null;
  const mine = _combatDisposition(actor);
  const theirs = _combatDisposition(subject);
  if (mine == null || theirs == null || !Number.isFinite(mine) || !Number.isFinite(theirs)) return null;
  if (mine === 0 || theirs === 0) return "neutral";
  return mine * theirs > 0 ? "ally" : "enemy";
}

// Union of distinct BUFF names on the actor + its allies. A buff = an effect
// classified "buff" by the AE manager, its category flag, or a "buff" tag —
// the mirror of collectDebuffStatusKeys' classification.
function countAllyDistinctBuffs(actor) {
  const union = new Set();
  const aem = globalThis.FUCompanion?.api?.activeEffectManager;
  const seen = new Set();
  for (const a of [actor, ...allyActorsOf(actor)]) {
    if (!a?.effects || seen.has(a)) continue;
    seen.add(a);
    for (const eff of Array.from(a.effects)) {
      if (eff.disabled) continue;
      let aemCat = null; try { aemCat = aem?.inferCategory?.(eff); } catch {}
      const flagCat = eff.flags?.["fabula-ultima-companion"]?.category;
      const tags = eff.system?.tags;
      const isBuff = String(aemCat ?? "").toLowerCase() === "buff"
        || String(flagCat ?? "").toLowerCase() === "buff"
        || (Array.isArray(tags) && tags.includes("buff"));
      if (!isBuff) continue;
      const key = String(eff.name ?? "").trim().toLowerCase();
      if (key) union.add(key);
    }
  }
  return union.size;
}

function countEnemyDistinctStatuses(actor) {
  const union = new Set();
  for (const a of enemyActorsOf(actor)) {
    for (const k of collectDebuffStatusKeys(a)) union.add(k);
  }
  return union.size;
}

// True if any ENEMY of `actor` is in Crisis. Crisis is the canonical "Crisis"
// AE applied by crisis-reactor.js — matched by the `bdCrisis` flag or the
// literal name "crisis" (mirrors isCrisisAE), kept dependency-free to avoid a
// circular import. Enemy iteration goes through enemyActorsOf (canvas fallback).
function anyEnemyInCrisis(actor) {
  const inCrisis = (a) =>
    (a?.effects?.contents ?? []).some((e) => {
      if (e?.disabled) return false;
      if (e?.flags?.["fabula-ultima-companion"]?.bdCrisis === true) return true;
      return String(e?.name ?? "").trim().toLowerCase() === "crisis";
    });
  return enemyActorsOf(actor).some(inCrisis);
}

// ALLY enumeration — the mirror of enemyActorsOf (same-disposition combatants,
// excluding self; strict same-sign so neutral 0 is neither ally nor enemy).
// Backs ALLY_COUNT / ANY_ALLY_IN_CRISIS for the Guest system (a party-side
// guest heals a PC ally). Same combat-roster-then-canvas fallback as the enemy
// scan (the Battle Director often leaves game.combat null mid-battle).
// Count of clocks a creature could spend an Objective action on. Read through
// the published clock API, never an import: the clock system is decoupled by
// design and may be absent, in which case the honest answer is 0.
function actionableClockCount() {
  try {
    const clocks = globalThis.FUCompanion?.api?.clocks;
    if (!clocks?.list) return 0;
    const isGM = !!globalThis.game?.user?.isGM;
    return (clocks.list({ state: clocks.CLOCK_STATE.ACTIVE }) ?? [])
      .filter((c) => c?.requiresAction)
      .filter((c) => !isRitualClock(c))   // Channel Ritual's, not Clock Interaction's
      .filter((c) => isGM || c.visibility !== clocks.VISIBILITY?.GM)
      .length;
  } catch { return 0; }
}

// Mean total (character) level across a set of actors, rounded down. Reads the
// same `system.props.level` CHAR_LEVEL does. Empty set → 0, so a formula that
// divides by it still folds cleanly instead of producing NaN.
function avgLevelOf(actors) {
  const list = (actors ?? []).filter(Boolean);
  if (!list.length) return 0;
  let sum = 0;
  for (const a of list) sum += Number(a?.system?.props?.level ?? a?.system?.level ?? 0) || 0;
  return Math.floor(sum / list.length);
}

function allyActorsOf(actor) {
  if (!actor) return [];
  const myDisp = _combatDisposition(actor);
  if (myDisp == null || myDisp === 0) return [];
  const out = [];
  const seen = new Set();
  const consider = (a, disp) => {
    if (!a || a === actor || seen.has(a)) return;
    if (_isUntargetable(a)) return; // guest is inert — never counted
    if (_noxOpponentBlockedFor(a, actor, { performerDisp: myDisp, targetDisp: disp })) return; // Charmed performer: Servant reads as a foe
    const d = Number(disp);
    if (!Number.isFinite(d) || d * myDisp <= 0) return; // ally = strict same-sign
    seen.add(a);
    out.push(a);
  };
  const combat = globalThis.game?.combat;
  const roster = combat?.combatants;
  if (roster && (roster.size || roster.length)) {
    for (const c of roster) consider(c.actor, c.token?.disposition ?? _combatDisposition(c.actor));
    return out;
  }
  for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
    consider(t?.actor, t.document?.disposition ?? t.disposition);
  }
  return out;
}

// True if any ALLY of `actor` is in Crisis. Crisis = the canonical "Crisis" AE
// (bdCrisis flag or literal name) OR current HP at/below half of max — the
// fraction fallback so the gate holds even before the crisis-reactor has
// stamped the AE (and out of a director context). Powers the Guest heal gate.
function anyAllyInCrisis(actor) {
  const inCrisis = (a) => {
    const hasAe = (a?.effects?.contents ?? []).some((e) => {
      if (e?.disabled) return false;
      if (e?.flags?.["fabula-ultima-companion"]?.bdCrisis === true) return true;
      return String(e?.name ?? "").trim().toLowerCase() === "crisis";
    });
    if (hasAe) return true;
    const cur = Number(a?.system?.props?.current_hp);
    const max = Number(a?.system?.props?.max_hp);
    return Number.isFinite(cur) && Number.isFinite(max) && max > 0 && cur * 2 <= max;
  };
  return allyActorsOf(actor).some(inCrisis);
}

// 1 if `actor` currently has an Arcanum merged — any active AE flagged
// fabula-ultima-companion.arcanumMerge (the Arcanist merge/marker AE). Powers the
// ARCANUM_MERGED identifier.
// Quick Summoning's dismiss consequences on the CURRENTLY-merged Arcanum
// (June-22-2026 variant): "If you choose at least one option, you cannot
// willingly dismiss that Arcanum until the start of your next turn; if you
// choose both, that Arcanum's dismiss effect will not be available during this
// summoning." doSummonArcanum stamps the merge AE with the chosen options
// (`quickSummonOpts`), the BD round of the summon (`quickSummonRound`) and
// whether the dismiss EFFECT is gone for this summoning
// (`quickSummonNoDismissEffect`; Revelation-in-Crisis keeps it). The lock lasts
// while the live BD round is still the summon round — the Arcanist's next turn
// starts a later round. No live BD combat → no lock (QS only applies in turns).
//   { locked, noEffect, opts }
export function arcanumQuickSummonLock(actor) {
  for (const e of (actor?.effects?.contents ?? actor?.effects ?? [])) {
    if (e?.disabled) continue;
    const f = e?.flags?.["fabula-ultima-companion"];
    if (!f?.arcanumMerge) continue;
    const opts = Array.isArray(f.quickSummonOpts) ? f.quickSummonOpts : [];
    const stamp = Number(f.quickSummonRound ?? NaN);
    const round = Number(globalThis.__fudActiveDCombat?.round ?? NaN);
    const locked = opts.length > 0 && Number.isFinite(stamp) && Number.isFinite(round) && round <= stamp;
    return { locked, noEffect: !!f.quickSummonNoDismissEffect, opts };
  }
  return { locked: false, noEffect: false, opts: [] };
}

// A child skill's name without its container's prefix: "Avatar of Vengeance:
// Dismiss" reads "Dismiss" where the card title and the desk pill have 14-19
// characters and the parent is named next to it anyway. Any other skill keeps
// its name.
export function shortSkillName(item, actor = null) {
  const name = String(item?.name ?? "").trim();
  const containerId = String(item?.system?.container ?? "").trim();
  if (!name || !containerId || containerId === "-") return name;
  const owner = actor ?? item?.parent ?? null;
  const container = owner?.items?.get?.(containerId) ?? null;
  const prefix = container ? `${String(container.name ?? "").trim()}: ` : null;
  return prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

function actorHasArcanumMerge(actor) {
  for (const e of (actor?.effects?.contents ?? actor?.effects ?? [])) {
    if (e?.disabled) continue;
    if (e?.flags?.["fabula-ultima-companion"]?.arcanumMerge) return true;
  }
  return false;
}

// 1 if an ALLY who carries THIS actor's Focus AE (status fud-focus, applied by
// `actor` — per-applier match) is in Crisis, else 0. Powers MY_FOCUS_IN_CRISIS
// (Life Transference's "heal an ally focus in Crisis" eligibility). Ally =
// same/neutral disposition (mirrors enemyActorsOf's `d * myDisp >= 0` test);
// self is skipped (the caller's HAS_STATUS_CRISIS covers the self branch).
function myFocusInCrisis(actor, payload) {
  if (!actor) return false;
  const selfTokenUuid = String(payload?.sourceTokenUuid ?? "").trim();
  const selfActorUuid = String(actor?.uuid ?? "").trim();
  const myDisp = _combatDisposition(actor);
  const isCrisis = (a) =>
    (a?.effects?.contents ?? []).some((e) => {
      if (e?.disabled) return false;
      if (e?.flags?.["fabula-ultima-companion"]?.bdCrisis === true) return true;
      return String(e?.name ?? "").trim().toLowerCase() === "crisis";
    });
  const consider = (a, disp) => {
    if (!a || a === actor) return false;
    // Same exclusion its siblings enemyActorsOf / allyActorsOf already apply:
    // a creature nothing can target is not a focus you could heal.
    if (_isUntargetable(a)) return false;
    if (_noxOpponentBlockedFor(a, actor, { performerDisp: myDisp, targetDisp: disp })) return false;
    const d = Number(disp);
    // ally/neutral: not an enemy (same rule as enemyActorsOf, inverted)
    const isAlly = myDisp == null || !Number.isFinite(d) || d * myDisp >= 0;
    if (!isAlly) return false;
    if (!actorHasNamedStatusFromApplier(a, "focus", selfTokenUuid, selfActorUuid)) return false;
    return isCrisis(a);
  };
  const roster = globalThis.game?.combat?.combatants;
  if (roster && (roster.size || roster.length)) {
    for (const c of roster) {
      if (consider(c.actor, c.token?.disposition ?? _combatDisposition(c.actor))) return true;
    }
    return false;
  }
  for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
    if (consider(t?.actor, t.document?.disposition ?? t.disposition)) return true;
  }
  return false;
}

// Count live summons (incl. phantasms) THIS actor put on the field — canvas
// tokens whose `summonedBy` flag == the actor's uuid and that still carry
// isSummon/isPhantasm. Powers OWN_SUMMON_COUNT.
// The actor uuid of whoever summoned `actor`, or "" when it is nobody's summon.
// Persistent summons carry it on the ACTOR (`summonOwnerActorUuid`, stamped at
// creation and read between battles); a transient summon only has the live
// token's `summonedBy`, so fall back to the actor's active tokens. Feeds the
// SUBJECT_IS_MY_SUMMONER / SUMMONER_* identifier family.
export function summonerUuidOf(actor) {
  const NS = "fabula-ultima-companion";
  const stamped = String(actor?.flags?.[NS]?.summonOwnerActorUuid ?? "").trim();
  if (stamped) return stamped;
  try {
    for (const t of (actor?.getActiveTokens?.(true, true) ?? [])) {
      const td = t?.document ?? t;
      const by = String(td?.flags?.[NS]?.summonedBy ?? "").trim();
      if (by) return by;
    }
  } catch (_e) { /* no canvas / no tokens */ }
  return "";
}

function ownSummonCount(actor, { numenOnly = false, phantasmOnly = false } = {}) {
  const meUuid = String(actor?.uuid ?? "").trim();
  if (!meUuid) return 0;
  const NS = "fabula-ultima-companion";
  let n = 0;
  for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
    const td = t?.document;
    if (!td?.actor) continue;
    const f = td.flags?.[NS] ?? {};
    if (String(f.summonedBy ?? "") !== meUuid) continue;
    // Numen identity: prefer the isNumen TOKEN flag stamped by the summon effect
    // (summon_type:"numen"), so the tag travels with the spawned token no matter
    // what CSB template the base actor uses. Fall back to the legacy actor prop
    // (system.props.isNumen) for Numen actors that carry it as a template column.
    if (numenOnly) { if (f.isNumen || td.actor?.system?.props?.isNumen) n++; continue; }
    // phantasmOnly counts only Illusionist Phantasms (token flag isPhantasm,
    // stamped by the summon effect for summon_type:"phantasm" rows). The Numen
    // is a full own-turn summon — no isPhantasm flag — so it never counts here.
    if (phantasmOnly) { if (f.isPhantasm) n++; continue; }
    if (f.isSummon || f.isPhantasm) n++;
  }
  return n;
}

// Count live reanimated MINIONS the way `own_minions` resolves them.
//
// 🩸 This deliberately does NOT reuse ownSummonCount(minionOnly). Sharing the
// `cloneActorUuid` discriminator is not the same as asking the same question:
// ownSummonCount walks `canvas.tokens.placeables`, while skill-targeting's
// `collectCombatTokens` walks dCombat -> game.combat -> canvas AND drops
// untargetable tokens. Those two lists disagree in both directions, and each
// disagreement is silent:
//   - on canvas but not in dCombat (or hidden): the gate said 1, the ref returned
//     [] and the grant aborted -> the Minion just never acts, with only a warn.
//   - in dCombat but not a canvas placeable (the documented mid-session-token
//     hazard): the gate said 0 and the reaction never fired at all, which reads
//     as "the feature is dead" rather than "the gate read the wrong list".
// So mirror the precedence exactly. The untargetable filter is intentionally NOT
// mirrored: a hidden minion should still be counted as existing, and if the ref
// then declines to resolve it, the grant fails closed rather than misfiring.
function ownMinionCount(actor) {
  const meUuid = String(actor?.uuid ?? "").trim();
  if (!meUuid) return 0;
  const NS = "fabula-ultima-companion";
  const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat ?? null;
  let list = [];
  if (dc?.combatants?.length) list = dc.combatants.map((c) => c.tokenDoc).filter(Boolean);
  else if (globalThis.game?.combat?.combatants?.size) list = [...game.combat.combatants].map((c) => c.token).filter(Boolean);
  else list = (globalThis.canvas?.tokens?.placeables ?? []).map((t) => t.document).filter(Boolean);
  let n = 0;
  for (const td of list) {
    const f = td.flags?.[NS] ?? {};
    if (String(f.summonedBy ?? "") !== meUuid) continue;
    if (!f.cloneActorUuid) continue;
    n++;
  }
  return n;
}

// Count PERSISTENT-summon minions (world Actors flagged isPersistentSummon, owned
// by this actor via summonOwnerActorUuid) — the cross-battle-authoritative twin of
// ownSummonCount. Counts the persisted Actor, not a live token, so a standing ally
// counts whether or not it's on the current field; Phantasms are never flagged
// isPersistentSummon so they never count. Powers Birth of the Cruel's one-at-a-time.
function ownPersistentSummonCount(actor, kind = null) {
  const meUuid = String(actor?.uuid ?? "").trim();
  if (!meUuid) return 0;
  const NS = "fabula-ultima-companion";
  const want = kind ? String(kind).toLowerCase() : null;
  let n = 0;
  for (const a of (globalThis.game?.actors?.contents ?? [])) {
    const f = a?.flags?.[NS] ?? {};
    if (!f.isPersistentSummon) continue;
    if (String(f.summonOwnerActorUuid ?? "") !== meUuid) continue;
    // No kind asked for = every kind (the historical behaviour of the
    // un-suffixed identifier; do not narrow it, existing gates depend on it).
    //
    // 🩸 An UNSTAMPED clone (created before `summon_kind` existed) counts for ANY
    // requested kind, matching `collectOwnPersistentSummonTokens`. The two must
    // agree: when this was strict and the ref permissive, a legacy Minion made
    // `OWN_PERSISTENT_SUMMONS_MINION` read 0 — so the one-at-a-time gate let a
    // SECOND minion be raised — while `own_minions` still resolved the old one, so
    // Dismiss acted on an ambiguous set. A restricting gate must never see FEWER
    // creatures than the ref it feeds.
    const k = String(f.persistentSummonKind ?? "");
    if (want && k && k !== want) continue;
    n++;
  }
  return n;
}

// Bond data lives at `actor.system.props.bond_N` / `emotion_N_M`.
// Strength = count of non-empty emotion fields per slot (0..3).
//
// PLUS AE-carried temporary bonds: an AE on the actor stamping
// `flags.fabula-ultima-companion.bondAE = { bond_name, emotions:[…] }`
// contributes one VIRTUAL bond slot — the non-destructive bond form used by
// `create_bond` (Heart of Darkness) so a created Bond never overwrites the
// player's authored `bond_N` props. Every BOND_* identifier reads through here,
// so they all honor AE bonds automatically.
function getBondSlots(actor) {
  const out = [];
  if (!actor?.system?.props) return out;
  const p = actor.system.props;
  for (const n of ["1", "2", "3", "4", "5", "6", "temp"]) {
    const name = p[`bond_${n}`];
    if (!name || String(name).trim() === "") continue;
    const emotions = [
      String(p[`emotion_${n}_1`] ?? "").trim().toLowerCase(),
      String(p[`emotion_${n}_2`] ?? "").trim().toLowerCase(),
      String(p[`emotion_${n}_3`] ?? "").trim().toLowerCase(),
    ];
    out.push({ slot: n, name: String(name).trim(), emotions });
  }
  // AE-carried temporary bonds (non-destructive). An AE bond OVERRIDES any
  // same-name prop/earlier bond at RUNTIME: its emotions REPLACE that slot's,
  // so e.g. Heart of Darkness's "Bond of Hatred" makes the bearer read as
  // Hatred toward the target while the AE exists, and the original prop Bond
  // returns automatically when the AE is removed (no prop is ever written —
  // pure runtime override). A name with no existing slot is added fresh. This
  // also means an AE bond never double-counts against a same-name prop bond.
  let aeIdx = 0;
  for (const eff of (actor.appliedEffects ?? actor.effects ?? [])) {
    const b = eff?.flags?.["fabula-ultima-companion"]?.bondAE;
    if (!b) continue;
    const name = String(b.bond_name ?? b.name ?? "").trim();
    if (!name) continue;
    const emotions = Array.isArray(b.emotions)
      ? b.emotions.map((e) => String(e ?? "").trim().toLowerCase()).filter(Boolean)
      : [b.emotion_1, b.emotion_2, b.emotion_3].map((e) => String(e ?? "").trim().toLowerCase());
    const existing = out.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.emotions = emotions;     // override the prop bond's emotions
      existing.fromAE = true;
      existing.overrodeBond = true;
    } else {
      out.push({ slot: `ae${aeIdx++}`, name, emotions, fromAE: true });
    }
  }
  return out;
}

function countBondSlots(actor) {
  return getBondSlots(actor).length;
}

function countBondsByEmotion(actor, emotionKey) {
  const target = String(emotionKey ?? "").toLowerCase();
  return getBondSlots(actor).filter((b) => b.emotions.includes(target)).length;
}

function bondStrengthTowardSubject(actor, payload) {
  if (!actor || !payload) return 0;
  // Subject name comes from the trigger payload (token name or actor name).
  // Case-insensitive match against any of the reactor's bond slots.
  const subjectNames = [
    payload.subjectName,
    payload.targetName,
    payload.tokenName,
    payload.actorName,
  ].filter(Boolean).map((n) => String(n).toLowerCase());
  if (!subjectNames.length) return 0;
  const slots = getBondSlots(actor);
  for (const slot of slots) {
    if (subjectNames.includes(slot.name.toLowerCase())) {
      return slot.emotions.filter(Boolean).length;
    }
  }
  return 0;
}

// ════════════════════════════════════════════════════════════════════
// Actor-status modifier layer
// ════════════════════════════════════════════════════════════════════
//
// The actor sheet derives a family of "status modifier" props (accuracy,
// outgoing damage, incoming reduction, crit) that the BD resolver
// historically DROPPED — it computed an attack from weapon + attribute +
// defense + affinity only. This section is the single source of truth that
// BOTH Attack COMPUTE and Skill/Spell COMPUTE consume, so the two paths
// can't diverge.
//
// KEY-NAME CANON: the prop key names mirror apply-damage-core.js exactly
// (that file documents the full sheet mapping). Keep the two in sync.
//
// CRITICAL — do NOT read `skill_accuracy` / `skill_attack_damage` here.
// The CSB sheet already folds them into `weapon1_mod` / `weapon1_damage`
//   weapon1_mod    = weapon1_base_mod    + skill_accuracy
//   weapon1_damage = weapon1_base_damage + skill_attack_damage
// which the snapshot surfaces as `weapon.checkBonus` / `weapon.damageBonus`.
// Re-adding them would double-count. Only the *_mod_* families below are
// unaccounted-for by the snapshot.
//
// Every resolver returns a `{ source, amount }[]` parts list (same shape as
// buildDamageBonusParts) so each contribution is traceable in the action
// card Check / Damage tooltips.

const _mnum = (v) => {
  if (v === null || v === undefined) return 0;
  const n = Number(String(v).replace(/%/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};

const _capWord = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : s);

// "Melee" | "Ranged" | "range" → "melee" | "ranged" | null
function normalizeModRange(range) {
  const s = String(range ?? "").toLowerCase().trim();
  if (s === "melee") return "melee";
  if (s === "ranged" || s === "range") return "ranged";
  return null;
}

// ── Per-AE attribution ─────────────────────────────────────────────────
// The actor sheet derives each modifier prop (e.g. check_mod_ranged)
// as the SUM of every AE that writes to it, so the prop alone can't tell us
// WHICH skill contributed. To surface the source name in the action card
// ("Ranged Weapon Mastery +1" instead of "Accuracy (Ranged) +1") we walk the
// actor's active effects and attribute the derived total to the AE(s) writing
// that key. The derived prop stays authoritative — returned parts always sum
// to it, so hit/damage math is unchanged; only the labels improve.
const _numChangeRe  = /^-?\d+(?:\.\d+)?$/;
const _gateChangeRe = /^ae\w+When\s*\(\s*["'][^"']*["']\s*,\s*["']?(-?\d+(?:\.\d+)?)["']?\s*\)$/i;

function _activeEffectsOf(actor) {
  try {
    if (actor?.appliedEffects) return Array.from(actor.appliedEffects);
    if (actor?.allApplicableEffects) return Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    if (actor?.effects?.contents) return actor.effects.contents;
  } catch (_e) { /* fall through */ }
  return [];
}

// Numeric value of a change, or null when unparseable (e.g. a CSB ref
// formula like "${level}$" — common on transfer passives such as RWM).
function _changeAmount(raw) {
  const s = String(raw ?? "").trim();
  if (_numChangeRe.test(s)) return Number(s);
  const g = s.match(_gateChangeRe);
  if (g) return Number(g[1]) || 0;
  return null;
}

// Attribute a derived modifier total to the AE(s) that set `key`. Returns
// `{ source, amount }[]` summing to `total`. `label` is the generic fallback
// used when no AE can be matched (base-prop value) or to absorb a parsing
// remainder. `sign` multiplies the displayed amount (-1 for reductions).
export function attributeModParts({ actor, key, total, label, sign = 1 } = {}) {
  const T = Number(total) || 0;
  if (T === 0) return [];
  const mk = (src, amt) => ({ source: src, amount: amt * sign });
  if (!actor) return [mk(label, T)];

  const contribs = [];
  for (const ae of _activeEffectsOf(actor)) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key === key) contribs.push({ ae, change: ch });
    }
  }
  if (contribs.length === 0) return [mk(label, T)];
  // Single source — attribute the whole derived total to it. Handles the
  // common passive case (one skill → one key) including unparseable CSB
  // formula values like RWM's "${level}$".
  if (contribs.length === 1) return [mk(contribs[0].ae.name || label, T)];

  // Multiple sources — parse what we can, reconcile the remainder.
  const parts = [];
  let parsedSum = 0;
  const unparsed = [];
  for (const c of contribs) {
    const amt = _changeAmount(c.change.value);
    if (amt === null) { unparsed.push(c); continue; }
    if (amt !== 0) { parts.push(mk(c.ae.name || label, amt)); parsedSum += amt; }
  }
  const remainder = T - parsedSum;
  if (remainder !== 0) {
    // Exactly one unparsed contributor → it owns the remainder by name.
    if (unparsed.length === 1) parts.push(mk(unparsed[0].ae.name || label, remainder));
    else parts.push(mk(label, remainder));
  }
  return parts;
}

// ── Accuracy (added to the attack/spell Check total) ───────────────────
// `kind`: "melee" | "ranged" | "magic". Accuracy IS a Check, but the keys
// have different SCOPES:
//   check_mod_all       → EVERY check (request checks, accuracy, any) — the
//                         universal modifier (legacy attack_accuracy_mod_all
//                         unified here 2026-06-28).
//   check_mod_accuracy  → ALL accuracy checks, both strike (melee/ranged) AND
//                         magic (spell attacks), but NOT non-attack checks
//                         (Study/Stealth/request). Applied unconditionally for
//                         every attack kind below. Use this for "+N Accuracy"
//                         gear (Spectacles, Diver Goggle) — NOT check_mod_all.
//   check_mod_melee/ranged/magic → per-range refinement of attacks of that kind.
//   check_mod_<attr>    → the ATTRIBUTE DICE this attack rolls (mig/dex/ins/wlp),
//                         passed in as `attrs`. An accuracy check IS a check, so
//                         "+1 to all checks that require the 【MIG】 die" (Cow
//                         Headband) has to reach a MIG weapon's attack too — not
//                         just Check-Requester rolls. Mirrors the same option on
//                         ONI.CheckModifiers.resolve. ⚠ Read from actor FLAGS,
//                         not props, unlike every other key here — the four
//                         attribute keys are not declared on the CSB actor
//                         template, and CSB drops an AE that targets an
//                         undeclared prop. See checkModifiers.js for the full
//                         rationale; keep the two readers in step.
// `skill_accuracy` is intentionally absent (already in weapon.checkBonus,
// see header). Pass `actor` to get per-skill source names; `props` alone
// falls back to the generic label.
const _CHECK_ATTRS = new Set(["mig", "dex", "ins", "wlp"]);

export function resolveAccuracyParts({ actor = null, props = null, kind = null, attrs = null, weaponKey = null, magicCheckOnly = false } = {}) {
  const p = props ?? actor?.system?.props ?? null;
  if (!p) return [];
  const parts = [];
  const seen = new Set();
  const add = (key, label) => {
    if (seen.has(key)) return;   // a MIG+MIG weapon must not add check_mod_mig twice
    seen.add(key);
    // Props FIRST, AE changes only as a fallback — and never both, or a PC
    // double-counts. On a PC the key is a CSB template column, so an AE writing
    // it has already been folded into props by prepareData. On an NPC the column
    // does NOT exist (`check_mod_accuracy` is absent from every NPC sheet), CSB
    // drops an AE that targets an undeclared prop, and the props read returns
    // nothing — which is why Blind did nothing whatsoever to a monster even after
    // its change was authored. Falling back to the AE sum makes the key work on
    // any actor without re-stamping the NPC template (the same column-independent
    // trick heal_receiving_mod_all uses). `key in p` is the discriminator, not the
    // value: a declared-but-zero column must still take the props path.
    const total = (p && key in p) ? _mnum(p[key]) : _mnum(sumAeChangeKey(actor, key));
    if (total !== 0) parts.push(...attributeModParts({ actor, key, total, label }));
  };
  add("check_mod_all", "Check (All)");
  // A Magic Check that is not an attack (Begin / Channel / Complete Ritual) skips Accuracy: magicCheckOnly.
  if (!magicCheckOnly) add("check_mod_accuracy", "Accuracy");          // all accuracy checks (strike + magic)
  if (kind === "melee")  add("check_mod_melee",  "Check (Melee)");
  if (kind === "ranged") add("check_mod_ranged", "Check (Ranged)");
  if (kind === "magic")  add("check_mod_magic",  "Check (Magic)");
  // check_mod_weapon_<category> — attacks with a weapon of that category only (2026-12-07:
  // Gunsmith's Coat "+3 Accuracy to your next firearm attack", Valkyrie Circlet "spear attacks
  // +1 Accuracy"). Not a CSB column: read through add()'s AE-sum fallback.
  const wk = String(weaponKey ?? "").trim().toLowerCase();
  if (wk) add(`check_mod_weapon_${wk}`, `Accuracy (${wk[0].toUpperCase()}${wk.slice(1)})`);
  const rolled = new Set();
  for (const raw of attrs ?? []) {
    const a = String(raw ?? "").trim().toLowerCase();
    if (!_CHECK_ATTRS.has(a)) continue;
    rolled.add(a);
    const key = `check_mod_${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const total = _mnum(actor?.flags?.["fabula-ultima-companion"]?.[key]);
    if (total !== 0) parts.push(...attributeModParts({ actor, key, total, label: `Check (${a.toUpperCase()})` }));
  }
  // `check_mod_anyof_<a>_<b>…` — pays ONCE when the attack rolls any listed die.
  // The context-scoped `check_mod_<ctx>_anyof_…` (checkModifiers.js) is left out
  // on purpose: an Accuracy Check is not an Opposed Check.
  // Twin of the same branch in checkModifiers.js; keep the two in step. The
  // reserved `check_mod_check_anyof_…` scope ("checks that aren't Accuracy or
  // Magic Checks", Transfer Life) is excluded here by this same regex.
  const modFlags = actor?.flags?.["fabula-ultima-companion"];
  if (rolled.size && modFlags && typeof modFlags === "object") {
    for (const key of Object.keys(modFlags)) {
      const m = /^check_mod_anyof_([a-z_]+)$/.exec(key);
      if (!m || seen.has(key)) continue;
      const listed = m[1].split("_").filter((a) => _CHECK_ATTRS.has(a));
      if (!listed.length || !listed.some((a) => rolled.has(a))) continue;
      seen.add(key);
      const total = _mnum(modFlags[key]);
      if (total !== 0) {
        parts.push(...attributeModParts({ actor, key, total, label: `Check (${listed.map((a) => a.toUpperCase()).join("/")})` }));
      }
    }
  }
  return parts;
}

// ── Outgoing damage (added to rawDamage, pre-reduction/affinity) ───────
// `kind`: "melee" | "ranged" | "spell". `elementType` lowercased element
// (physical/fire/…). `weaponKey` lowercased weapon family (sword/bow/…) or
// null (spells / NPC attacks). `skill_attack_damage` is intentionally
// absent (already in weapon.damageBonus, see header). Pass `actor` for
// per-skill source names.
export function resolveOutgoingDamageParts({ actor = null, props = null, kind = null, elementType = null, weaponKey = null } = {}) {
  const p = props ?? actor?.system?.props ?? null;
  if (!p) return [];
  const parts = [];
  const add = (key, label) => {
    const total = _mnum(p[key]);
    if (total !== 0) parts.push(...attributeModParts({ actor, key, total, label }));
  };
  add("extra_damage_mod_all", "Damage (All)");
  if (kind === "melee")  add("extra_damage_mod_melee",  "Damage (Melee)");
  if (kind === "ranged") add("extra_damage_mod_ranged", "Damage (Ranged)");
  if (kind === "spell")  add("extra_damage_mod_spell",  "Damage (Spell)");
  if (kind === "item")   add("extra_damage_mod_item",   "Damage (Item)");
  const el = String(elementType ?? "").toLowerCase();
  if (el && !isNullElement(el)) add(`extra_damage_mod_${el}`, `Damage (${_capWord(el)})`);
  const wk = String(weaponKey ?? "").toLowerCase();
  if (wk && wk !== "none") {
    add(`extra_damage_mod_${wk}`, `Damage (${_capWord(wk)})`);
    // Blade Adept-style alias: a weapon that also COUNTS AS other categories takes their damage mods too (weapon-alias.js)
    if (actor) for (const c of aliasCategories(actor, wk, kind ?? "")) if (c !== wk) add(`extra_damage_mod_${c}`, `Damage (${_capWord(c)})`);
  }
  return parts;
}

// ── Outgoing Damage % (attacker side) ──────────────────────────────────
// The `damage_outgoing_percentage_*` family (All + melee/ranged + spell +
// element), ADDED together (shared/stat-rules.js). Returns a percent; the
// caller folds ×(1 + pct/100) into its attacker damage multiplier.
// `kind`: "melee" | "ranged" | "spell" | "item" | null.
export function resolveOutgoingPct({ actor = null, props = null, kind = null, elementType = null } = {}) {
  const p = props ?? actor?.system?.props ?? null;
  const k = String(kind ?? "").toLowerCase();
  return outgoingPct(p, { range: k === "melee" || k === "ranged" ? k : null, isSpell: k === "spell", element: elementType });
}

// ── Outgoing restore modifier ──────────────────────────────────────────
// The heal/restore counterpart to resolveOutgoingDamageParts: a SINGLE source
// of truth for "+X to a resource you restore", read by BOTH the card preview
// (buildHealPerTarget) AND the apply path (applyGrantEffect) so they can never
// disagree. Families mirror the damage layer — add a line here to introduce a
// new one. Currently: `item_restore_mod` applies only to item-use actions
// (Secret Formula's passive AE), so created potions restore extra but normal
// heals are untouched. Returns a flat resource-agnostic bonus (RAW: "+SL×5 to
// each restored amount").
export function resolveRestoreParts({ actor = null, props = null, kind = null, skillType = null, resource = null } = {}) {
  const p = props ?? actor?.system?.props ?? null;
  const parts = [];
  // Props-backed families (the key IS a CSB template column, e.g. item_restore_mod).
  // No-ops when there are no props to read — AE-backed families below still run.
  const add = (key, label) => {
    if (!p) return;
    const total = _mnum(p[key]);
    if (total !== 0) parts.push(...attributeModParts({ actor, key, total, label }));
  };
  // AE-backed families: the key is NOT a template column so it never surfaces to
  // system.props — read it off the actor's AE changes instead (same trick as
  // heal_receiving_mod_all). Lets a new restore family ship without a re-stamp.
  const addFromAE = (key, label) => {
    const total = sumAeChangeKey(actor, key);
    if (total !== 0) parts.push(...attributeModParts({ actor, key, total, label }));
  };

  if (String(kind ?? "").toLowerCase() === "item") add("item_restore_mod", "Restore (Item)");

  // Healing Up (orbment): +N to HP restored by the caster's SPELLS.
  //
  // ⚠ The spell test can NOT be `kind === "spell"`. BD stamps both Skill AND
  // Spell as ar.kind "Skill", so that check would never fire. The real
  // discriminator — the one ACTION_IS_SPELL uses — is the casting item's
  // system.props.skill_type, threaded in here as `skillType`.
  //
  // HP only: RAW is "spells that restore Hit Points", unlike item_restore_mod
  // which is resource-agnostic.
  const isSpell = String(kind ?? "").toLowerCase() === "spell"
    || String(skillType ?? "").toLowerCase() === "spell";
  if (isSpell && String(resource ?? "hp").toLowerCase() === "hp") {
    addFromAE("spell_restore_mod", "Restore (Spell)");
  }
  return parts;
}

// Sum a parts list (resolveRestoreParts output) to a flat bonus.
export function sumRestoreParts(parts) {
  return (Array.isArray(parts) ? parts : []).reduce((s, p) => s + (Number(p?.amount) || 0), 0);
}

// ── Incoming-heal modifier (RECIPIENT side) ────────────────────────────
// The heal counterpart of apply-damage-core's `damage_receiving_*` — read off
// the HEALED actor (not the healer). `heal_receiving_mod_all` is a FRACTIONAL
// modifier on HP recovery: the recovered amount is multiplied by (1 + sum), so
// -0.5 = "incoming healing reduced by 50%" (Bleed). Clamped at 0 (a heal can
// never become damage). Read by BOTH applyGrantEffect (apply) and
// buildHealPerTarget (preview) so they can't drift. Resource-scoped by the
// caller (HP recovery only — "healing"; MP restore is untouched).
// The FRACTIONAL part alone. Prefer applyHealReceiving() below, which also
// applies the flat part — this is kept for callers that need the raw multiplier.
export function healReceivingMultiplier(targetActor) {
  if (!targetActor) return 1;
  return Math.max(0, 1 + sumAeChangeKey(targetActor, "heal_receiving_mod_all"));
}

// Sum one modifier key off an actor's active-effect changes rather than
// system.props. Needed for keys that are NOT CSB template columns and therefore
// never surface to system.props at all — heal_receiving_mod_all,
// heal_receiving_flat_all, spell_restore_mod (all verified absent from props on
// Hina/Blanche/Zarg, 2026-07-27). Reading the AE changes is column-independent
// and self-contained, so a new modifier key ships without a template re-stamp.
//
// Use `add()`-style props reads for keys that DO have a column (item_restore_mod,
// the damage_receiving_* / extra_damage_mod_* families) — those benefit from
// CSB's own aggregation.
function sumAeChangeKey(actor, key) {
  const targetActor = actor;
  if (!targetActor) return 0;
  let mod = 0;
  const effects = targetActor.appliedEffects ?? targetActor.effects?.contents ?? targetActor.effects ?? [];
  for (const e of effects) {
    if (e?.disabled) continue;
    for (const c of (e.changes ?? [])) {
      if (c?.key === key) mod += Number(c.value) || 0;
    }
  }
  return mod;
}

// Apply the FULL recipient-side heal adjustment to a positive HP recovery:
//
//   final = max(0, floor(amount × (1 + heal_receiving_mod_all)) + heal_receiving_flat_all)
//
// Fractional FIRST, flat AFTER — so Vitality Up's "+5 extra HP" is a true final
// addition and isn't itself halved by Bleed. (Bleed -50% + Vitality Up +5 on a
// 20 heal = 15, not 12.) Clamped at 0: a heal can never become damage.
//
// This is the ONE entry point for recipient-side heal adjustment. Call it from
// both the preview (buildHealPerTarget) and the apply path (applyGrantEffect) so
// they can never disagree — that is the whole reason this helper exists.
// HP recovery only; MP restore is untouched (resource-scoped by the caller).
export function applyHealReceiving(targetActor, amount) {
  const base = Number(amount) || 0;
  if (!targetActor || base <= 0) return base;
  const mult = Math.max(0, 1 + sumAeChangeKey(targetActor, "heal_receiving_mod_all"));
  const flat = sumAeChangeKey(targetActor, "heal_receiving_flat_all") + (mult > 0 ? personalTouch(targetActor, "recovery") : 0);
  const scaled = mult === 1 ? base : Math.floor(base * mult);
  return Math.max(0, scaled + flat);
}

// ── Undead heal reversal (Final Fantasy style, Nox Legion 2026-11-19) ────────
// A creature whose RULES species is Undead (its own `species` prop, or an AE's
// `flags.fabula-ultima-companion.species_override` — see speciesOf) or that
// carries the Zombie status takes an HP HEAL as DAMAGE of the same amount. The
// reversed amount is the caster-side heal, NOT scaled by heal_receiving_* (those
// describe healing received; the creature receives none). It is committed through
// the normal damage write, so it can KO and fires damage reactions.
//
// Data opt-out: a grant row with `heal_ignore_undead: true` heals normally (a
// Wraith's own Devour Soul self-heal). Revives (set_resource) are a separate
// rule (isReviveTargetUndead / A2), and Soul Tithe fragment refunds write HP
// directly — neither passes through here.
//
// Species exemption (2026-11-28, user-approved for Crysta): an actor flagged
// `flags.fabula-ultima-companion.healReversalExempt` is NOT reversed for being
// Undead by species — so she heals normally and is no revive-kill target — but a
// Zombie STATUS on her still reverses (the status is the reason then, not her
// species). Mirrors `reviveKillImmune`. Summons / token copies inherit actor flags.
export function isHealReversalExempt(actor) {
  const v = actor?.flags?.["fabula-ultima-companion"]?.healReversalExempt;
  return v === true || String(v ?? "").trim().toLowerCase() === "true";
}
/** Undead by RULES species (own prop or an AE species_override), exemption ignored. */
export function isUndeadBySpecies(actor) {
  return !!actor && String(speciesOf(actor)).replace(/_/g, " ").trim().toLowerCase() === "undead";
}
/** Carries the Zombie status (by status id or AE name). */
export function hasZombieStatus(actor) {
  return !!actor && actorHasNamedStatus(actor, "zombie");
}
export function isHealReversedActor(actor) {
  if (!actor) return false;
  if (isUndeadBySpecies(actor) && !isHealReversalExempt(actor)) return true;
  return hasZombieStatus(actor);
}

// WHY a positive HP heal on `actor` lands as damage, for the card / picker wording
// (2026-11-28): "zombie" (the Zombie status — visible on the token), "effect" (an
// effect such as False Idol's field reverses every HP gain), "undead" (the creature's
// own species — the party may not know it yet), or null (the heal heals). Same rule
// as shouldReverseHeal, reason order Zombie → effect → species. Note the Zombie AE
// itself stamps species_override UNDEAD, so the Zombie test must come first.
export function healReversalReason(actor, { row = null } = {}) {
  if (!actor) return null;
  if (isRecoveryReversedByEffect(actor, "hp") && (rowIgnoresUndead(row) || !hasZombieStatus(actor))) return "effect";
  if (rowIgnoresUndead(row)) return null;
  if (hasZombieStatus(actor)) return "zombie";
  if (isUndeadBySpecies(actor) && !isHealReversalExempt(actor)) return "undead";
  return null;
}

// Revive-kill immunity (2026-11-20, user: "Nidhogg must not die instantly to
// revive effects"). An actor flagged `flags.fabula-ultima-companion.reviveKillImmune`
// is never defeated by a revive cast on it while it lives, even if it is Undead or
// Zombie'd, and is never offered as a revive target. Healing reversal is untouched.
export function isReviveKillImmune(actor) {
  const v = actor?.flags?.["fabula-ultima-companion"]?.reviveKillImmune;
  return v === true || String(v ?? "").trim().toLowerCase() === "true";
}

/** A LIVING creature a KO-ally revive would defeat outright (Revive on Undead, A2). */
export function isReviveKillTarget(actor) {
  return isHealReversedActor(actor) && !isReviveKillImmune(actor);
}

export function rowIgnoresUndead(row) {
  const v = row?.heal_ignore_undead;
  return v === true || String(v ?? "").trim().toLowerCase() === "true";
}

// The single decision both the preview (action-profile) and the apply
// (grantApply / out-of-combat healing) read. Returns true when a POSITIVE HP
// restore on `actor` must land as damage instead.
export function shouldReverseHeal(actor, { resource = "hp", amount = 0, row = null } = {}) {
  if (String(resource ?? "").toLowerCase() !== "hp") return false;
  if (!(Number(amount) > 0)) return false;
  // False Idol's field (an effect change `heal_reversed_all` > 0) reverses EVERY
  // HP gain, including rows that opt out of the Undead rule.
  if (isRecoveryReversedByEffect(actor, "hp")) return true;
  if (rowIgnoresUndead(row)) return false;
  return isHealReversedActor(actor);
}

// False Idol (2026-11-25): "Whenever an effect would cause a creature to gain HP
// or MP, they lose that much instead." Carried as effect changes on the creature:
// `heal_reversed_all` (HP: the heal lands as damage through shouldReverseHeal, the
// Undead path) and `mp_reversed_all` (MP: applyMpReceiving returns the loss as a
// negative restore). Revives are not touched (isReviveKillTarget stays species-only).
export function isRecoveryReversedByEffect(actor, resource = "hp") {
  const key = String(resource ?? "").toLowerCase() === "mp" ? "mp_reversed_all" : "heal_reversed_all";
  return sumAeChangeKey(actor, key) > 0;
}

// The MP twin of applyHealReceiving — recipient-side adjustment on a positive MP
// restore, via `mp_receiving_mod_all` / `mp_receiving_flat_all`:
//
//   final = max(0, floor(amount × (1 + mp_receiving_mod_all)) + mp_receiving_flat_all)
//
// Exists because the curated `Wither` status ("Reduce the effectiveness of Mana
// Gain") had no mechanical implementation at all — no changes on the AE and no
// key anywhere in scripts/ — so every skill that inflicted it was inflicting a
// tooltip. Bleed had the HP half of this pair wired since Vitality Up; this is
// the half that was never built. Same shape, same clamp, same one-entry-point
// rule: call it from both the preview and the apply path.
//
// Deliberately NOT folded into applyHealReceiving with a resource argument —
// the call sites are already resource-scoped (`canonRes === "hp"`), and a shared
// entry point taking a discriminator is the kind of thing that ends up called
// with the wrong one.
export function applyMpReceiving(targetActor, amount) {
  const base = Number(amount) || 0;
  if (!targetActor || base <= 0) return base;
  // False Idol: the gain becomes a loss of the same (unscaled) amount.
  if (isRecoveryReversedByEffect(targetActor, "mp")) return -base;
  const mult = Math.max(0, 1 + sumAeChangeKey(targetActor, "mp_receiving_mod_all"));
  const flat = sumAeChangeKey(targetActor, "mp_receiving_flat_all") + (mult > 0 ? personalTouch(targetActor, "recovery") : 0);
  const scaled = mult === 1 ? base : Math.floor(base * mult);
  return Math.max(0, scaled + flat);
}

// Apply an `adjust_grant` op to an already-final restore amount — the heal
// counterpart of adjust_damage's op model (multiply / add / set / cap / floor).
// `adjust` is { op, value, round } (e.g. Potion Rain: multiply 0.5 round up).
// Absent / unparseable → no-op, so a non-adjusted heal is untouched. `round`
// (up default, RAW "round up") only affects fractional multiply results.
// Shared adjustment arithmetic — the ONE op table used by both damage ops
// (applyDamageOp, which delegates here) and grant adjustments (applyGrantAdjust).
// Pure integer/float math; rounding for a fractional multiply is the caller's call.
export function applyAdjustOp(base, op, value) {
  switch (op) {
    case "add":      return base + value;
    case "subtract": return base - value;
    case "multiply": return base * value;
    case "set":      return value;
    case "cap":      return Math.min(base, value); // upper bound
    case "floor":    return Math.max(base, value); // lower bound
    // Signed % (Dullahan Armor, 2026-11-26): +7 = 7 % more, −7 = 7 % less. The
    // damage fold (action-profile buildPerTarget) routes it into the % FAMILIES
    // instead — outgoing joins the attacker's Damage % sum, incoming joins the
    // defender's damage-reduction % before the curve (shared/stat-rules.js). This
    // multiply is only the fallback for a path that doesn't know the families.
    case "percent":  return base * Math.max(0, 1 + value / 100);
    // A flat cut BEFORE affinities (Spiritual Fortress). The damage fold routes it into resolveIncomingReduction;
    // this subtract is only the fallback for a path that doesn't know the stages.
    case "reduce":   return base - value;
    default:         return base;
  }
}

// "The attack deals no damage" (Warning Shot, Breach, Bone Crusher, Glowstick): an
// outgoing ×0 or "set 0". It decides the hit by itself: no flat bonus listed after it
// may add damage back (Giant Killer's +4 landed on a Warning Shot, 2026-11-28).
export const isNullifyOp = (o) =>
  !!o && !o.finalFormula && (o.op === "multiply" || o.op === "set") && Number(o.amount) === 0;

// The numeric ops a hit really folds: only the nullifying one when there is one.
export function effectiveDamageOps(ops) {
  const nullify = (ops ?? []).find(isNullifyOp);
  return nullify ? [nullify] : (ops ?? []);
}

// Unified adjustment row reader — maps a namespaced adjustment row
// (<prefix>_operation / _amount / _round / _stage / _scope) onto ONE descriptor,
// so adjust_accuracy ("accuracy", defaultOp "set"), adjust_damage ("damage") and
// adjust_grant ("grant") parse the same way. Each handler consumes the fields it
// cares about (damage: stage; grant: round; accuracy: op/amount). `scope`
// (per_action | per_target) is the shared knob for scope-aware adjustments.
export function readAdjustment(row, prefix, { defaultOp = "add" } = {}) {
  return {
    op: String(row[`${prefix}_operation`] ?? defaultOp).trim().toLowerCase(),
    amountFormula: String(row[`${prefix}_amount`] ?? "0"),
    // `||`, not `??`: the column's defaultValue is now "" (a select needs a
    // falsy default to keep its blank option), and `??` does not catch the
    // empty string. Inert while the consumer tests `=== "down"`, but the corpus
    // is moving toward blank, so a later `=== "up" ? ceil : floor` would flip
    // every blank row silently. Same shape as the blank-monster-range bug.
    round: String(row[`${prefix}_round`] || "up").trim().toLowerCase(),
    stage: String(row[`${prefix}_stage`] ?? "outgoing").trim().toLowerCase(),
    scope: String(row[`${prefix}_scope`] ?? "per_target").trim().toLowerCase(),
  };
}

export function applyGrantAdjust(amount, adjust) {
  const a = Number(amount) || 0;
  if (!adjust) return a;
  const v = Number(adjust.value);
  if (!Number.isFinite(v)) return a;
  // Grant ops are {subtract,multiply,set,cap,floor}; anything else (incl.
  // "add"/blank/unknown) is add — matches the legacy switch's default.
  // Multiply rounds up unless "down".
  //
  // `subtract` was implemented in applyAdjustOp and reachable from adjust_damage
  // and adjust_accuracy, but omitted from this whitelist — so the SAME operation
  // silently meant "add" on a grant row while working everywhere else. The
  // dropdown offered it, which made it a trap rather than a gap. Additive fix:
  // blank and unknown still fall through to add, so no authored row changes
  // (0 cells use subtract today).
  const op = String(adjust.op ?? "add").toLowerCase();
  const eff = (op === "subtract" || op === "multiply" || op === "set" || op === "cap" || op === "floor") ? op : "add";
  const r = applyAdjustOp(a, eff, v);
  if (eff === "multiply") return String(adjust.round ?? "up").toLowerCase() === "down" ? Math.floor(r) : Math.ceil(r);
  return r;
}

// ── Crit detection ─────────────────────────────────────────────────────
// Mirrors invokeButtons.js / checkRoller-core.js: a crit needs the two
// dice within `critical_dice_range` of each other AND at least one die >=
// `minimum_critical_dice`. Sheet defaults (minCrit 6, range 0) reproduce
// the classic "matching dice both >= 6". A fumble is never a crit.
export function resolveCritParams(props) {
  const rangeRaw = _mnum(props?.critical_dice_range);
  const critRange = rangeRaw > 0 ? rangeRaw : 0;
  const minRaw = Number(props?.minimum_critical_dice);
  const critMin = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : 6;
  return { critMin, critRange };
}

export function isCriticalHit({ rA, rB, props, isFumble = false } = {}) {
  if (isFumble) return false;
  const { critMin, critRange } = resolveCritParams(props);
  return Math.abs(Number(rA) - Number(rB)) <= critRange &&
    (Number(rA) >= critMin || Number(rB) >= critMin);
}

// ── Crit damage (attacker-side; applied to rawDamage on a crit) ────────
// Mirrors apply-damage-core steps 5-6: + critical_damage_bonus then ×
// critical_damage_multiplier. Returns { value, parts }. Pass `actor` to
// attribute the flat bonus to the skill that granted it.
export function applyCritDamage({ raw, props = null, actor = null } = {}) {
  const p = props ?? actor?.system?.props ?? null;
  const parts = [];
  let v = _mnum(raw);
  const flat = _mnum(p?.critical_damage_bonus);
  if (flat !== 0) {
    v += flat;
    const named = attributeModParts({ actor, key: "critical_damage_bonus", total: flat, label: "Critical Bonus" });
    parts.push(...named);
  }
  const multRaw = Number(p?.critical_damage_multiplier);
  const mult = Number.isFinite(multRaw) && multRaw > 0 ? multRaw : 1;
  if (mult !== 1) {
    const before = v;
    v = Math.ceil(v * mult);
    parts.push({ source: `Critical ×${mult}`, amount: v - before });
  } else {
    v = Math.ceil(v);
  }
  return { value: v, parts };
}

// ── Incoming damage reduction (target-side; pre-affinity) ──────────────
// Mirrors apply-damage-core steps 3-4: flat (damage_receiving_mod_*) then
// % (damage_receiving_percentage_*). `range`: "melee" | "ranged". NOTE the
// sheet's FLAT ranged key is `damage_receiving_mod_range` (not `_ranged`)
// — quirk preserved from apply-damage-core. Returns { value, parts }
// where parts carry NEGATIVE amounts (they subtract from damage).
// `extraPct`: a reaction-carried reduction % for THIS hit (adjust_damage op "percent",
// incoming — Dullahan Armor), summed into the family before the curve.
export function resolveIncomingReduction({ actor = null, props = null, elementType = null, range = null, raw = 0, extraPct = 0, extraFlat = 0, extraFlatLabel = null } = {}) {
  const parts = [];
  const base = _mnum(raw);
  const p = props ?? actor?.system?.props ?? ((Number(extraPct) || 0) || (Number(extraFlat) || 0) ? {} : null);
  if (!p) return { value: base, parts };
  const r = normalizeModRange(range);
  const el = String(elementType ?? "").toLowerCase();

  // Flat reduction — attribute each key to the AE(s) that set it (negative
  // amounts, since reductions subtract). Falls back to the generic label.
  let flat = 0;
  const addFlat = (key, label) => {
    const v = _mnum(p[key]);
    if (v !== 0) { flat += v; parts.push(...attributeModParts({ actor, key, total: v, label, sign: -1 })); }
  };
  addFlat("damage_receiving_mod_all", "Reduction (All)");
  // a reaction's flat cut for THIS hit (adjust op "reduce": Spiritual Fortress), before affinities like the rest
  if (_mnum(extraFlat) > 0) { flat += _mnum(extraFlat); parts.push({ source: extraFlatLabel || "Reduction", amount: -_mnum(extraFlat) }); }
  if (r === "melee")  addFlat("damage_receiving_mod_melee", "Reduction (Melee)");
  if (r === "ranged") addFlat("damage_receiving_mod_range", "Reduction (Ranged)");
  if (el && !isNullElement(el)) addFlat(`damage_receiving_mod_${el}`, `Reduction (${_capWord(el)})`);

  // Orbment armor DR (Guard / Ward / Bastion / Aegis): its own keys, already
  // capped per character (orbment-dr.js), on top of the sheet's columns.
  const orb = orbmentReduction(actor, isNullElement(el) ? null : el);
  if (orb.flat) { flat += orb.flat; parts.push({ source: "Orbment", amount: -orb.flat }); }

  if (base > 0 && actor) { const touch = personalTouch(actor, "damage"); if (touch > 0) { flat -= touch; parts.push({ source: "Personal Touch", amount: touch }); } }
  // Extra damage (a negative reduction: Symbol of Weakness) adds to damage being dealt; it never makes a no-damage hit deal some.
  if (base <= 0 && flat < 0) return { value: 0, parts: [] };
  let v = base - flat;

  // % reduction: sum the family (Orbment included), then the quiet diminishing
  // curve (shared/stat-rules.js — exact to 30%, never 100%), then 1 − pct/100.
  let pct = 0;
  pct += _mnum(p.damage_receiving_percentage_all);
  if (r === "melee")  pct += _mnum(p.damage_receiving_percentage_melee);
  if (r === "ranged") pct += _mnum(p.damage_receiving_percentage_range);
  if (el && !isNullElement(el)) pct += _mnum(p[`damage_receiving_percentage_${el}`]);
  pct += orb.pct;
  pct += Number(extraPct) || 0;
  pct = effectiveReductionPct(pct);
  if (pct !== 0) {
    const mult = Math.max(0, 1 - pct / 100);
    const before = Math.ceil(Math.max(0, v));
    v = v * mult;
    const after = Math.ceil(Math.max(0, v));
    parts.push({ source: `Reduction (${pct}%)`, amount: after - before });
  }

  return { value: Math.max(0, Math.ceil(v)), parts };
}
