// Damage estimate — "how much will this action probably do to that target?"
//
// The sim's party used to choose offence by name and element tables (Hina: ice,
// always; Keren: Strike, always), which is how Hina cast Iceberg 26 times into a
// dragon that is weak to Light and never once cast Lux. This file is the general
// rule that replaces those tables:
//
//     EV = P(hit) x (E[HR | hit] + flat) x efficiency x affinity       (x targets)
//
// It reads only what a player at the table knows: their own sheet (dice, check
// bonuses, the item's damage and element) and the target's affinities and
// defences — the same reads the brain already makes for its affinity-aware basic
// attack and focus fire (see profiles.js refreshFocus: the user's explicit call).
//
// Pure: no Foundry imports. Callers pass `affinityOf(dc, element)` and
// `defOf(dc) -> { def, mdef }`, so the tests can run it on fake rosters.
// Simplifications (all symmetric across options, so the RANKING holds): ceil steps,
// outgoing flat mods beyond all/spell, reaction riders, crits adding nothing.

export const ELEMENTS = ["air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];
export const AFF_MULT = { VU: 2, NA: 1, RS: 0.5, IM: 0, AB: -1 };
const NON_DAMAGE = new Set(["", "none", "n/a", "-", "no", "heal", "healing", "hp", "mp"]);
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

const props = (d) => d?.system?.props ?? {};
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const die = (v) => { const n = Math.round(num(v, 6)); return Math.max(4, Math.min(12, n)); };

// ── The check ───────────────────────────────────────────────────────────────
// Exact over the two dice (same rule as the contract snippet): fumble = both 1s
// always misses, crit = doubles >= critMin always hits, else total >= def.
// Returns { pHit, eHr } with eHr = E[higher die | hit].
export function checkOdds(dA, dB, bonus, def, critMin = 6) {
  let hits = 0, hrSum = 0;
  const a = die(dA), b = die(dB);
  for (let x = 1; x <= a; x++) for (let y = 1; y <= b; y++) {
    const fumble = x <= 1 && y <= 1;
    const crit = !fumble && x === y && x >= critMin;
    if (crit || (!fumble && x + y + bonus >= def)) { hits++; hrSum += Math.max(x, y); }
  }
  return { pHit: hits / (a * b), eHr: hits ? hrSum / hits : 0 };
}

// ── Flat damage ─────────────────────────────────────────────────────────────
// damage_bonus is often a formula ("12 + (CHAR_LEVEL >= 20) * 4 + …"). Substitute
// the identifiers we can answer honestly and evaluate pure arithmetic; anything
// else is unknown -> 0 (an action we cannot price is not preferred on a guess).
export function evalFlat(formula, actor, vars = {}) {
  const raw = String(formula ?? "").trim();
  if (!raw) return 0;
  if (Number.isFinite(Number(raw))) return Number(raw);
  const level = num(props(actor).level, 0);
  const known = { CHAR_LEVEL: level, CASTER_LEVEL: level, LEVEL: level, ...vars };
  const expr = raw.replace(/[A-Z_][A-Z0-9_]*/g, (id) => (id in known ? String(num(known[id], 0)) : "NaN"));
  if (!/^[\d\s+\-*/().<>=!&|NaN]+$/.test(expr)) return 0;
  try {
    // eslint-disable-next-line no-new-func
    const v = Function(`"use strict"; return (${expr});`)();
    return Number.isFinite(Number(v)) ? Number(v) : 0;
  } catch { return 0; }
}

// ── Element(s) the action can carry ─────────────────────────────────────────
// A VAR_ELEMENT action (Detonate Phantasm, Meteor Shower) lets the caster pick —
// from `element_options` when authored, else any element.
export function elementChoices(item) {
  const p = props(item);
  const td = String(p.type_damage ?? "").trim().toLowerCase();
  if (td.startsWith("var_")) {
    const opts = String(p.element_options ?? "").split(/[|,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    return opts.length ? opts : ELEMENTS.slice();
  }
  return [td];
}

export function isDamaging(item) {
  const td = String(props(item).type_damage ?? "").trim().toLowerCase();
  return !NON_DAMAGE.has(td);
}

// "Up to three creatures" -> 3, "All Enemy" -> Infinity, "One creature" -> 1.
export function targetCap(item) {
  const t = String(props(item).skill_target ?? "").trim().toLowerCase();
  if (/\ball\b/.test(t)) return Infinity;
  const m = t.match(/(?:up to\s+)?(\d+|one|two|three|four|five|six)\b/);
  if (!m) return 1;
  const n = NUM_WORDS[m[1]] ?? Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function aimsAtFoes(item) {
  const t = String(props(item).skill_target ?? "").trim().toLowerCase();
  return !!t && !/self|ally|allies/.test(t);
}

// MP price for `n` targets ("10 x T MP" scales; "20 MP" does not). null = not MP.
export function mpCostFor(item, n = 1) {
  const c = String(props(item).cost ?? "").trim();
  if (!/\bmp\b/i.test(c)) return 0;
  const m = c.match(/\d+/);
  if (!m) return 0;
  return Number(m[0]) * (/\bx\s*t\b/i.test(c) ? Math.max(1, n) : 1);
}

// The dice an action rolls. Spells are INS + WLP (Fabula Ultima's magic check);
// a checked skill uses the actor's stored pair (rolled_atr1/2).
function diceFor(actor, item) {
  const p = props(actor);
  const own = props(item)._dice;   // a weapon attack names its own pair (attackAsItem)
  if (Array.isArray(own) && own.length === 2) return own.map((a) => die(p[`${String(a).trim().toLowerCase()}_current`]));
  const isSpell = String(props(item).skill_type ?? "").trim().toLowerCase() === "spell";
  const pair = isSpell
    ? ["ins", "wlp"]
    : [String(p.rolled_atr1 ?? "dex"), String(p.rolled_atr2 ?? "ins")].map((s) => s.trim().toLowerCase());
  return pair.map((a) => die(p[`${a}_current`]));
}

function checkBonusFor(actor, item) {
  const p = props(actor), ip = props(item);
  const isSpell = String(ip.skill_type ?? "").trim().toLowerCase() === "spell";
  return num(ip.check_bonus) + num(p.check_mod_all) + (isSpell ? num(p.check_mod_magic) : num(p.check_mod_accuracy));
}

// Expected damage of `item` on ONE target `dc`, best element if the caster picks.
// -> { ev, element, aff, pHit }
export function estimateOn(actor, item, dc, { affinityOf, defOf, vars = {} } = {}) {
  const ip = props(item);
  const ap = props(actor);
  const isSpell = String(ip.skill_type ?? "").trim().toLowerCase() === "spell";
  const isCheck = !(ip.isCheck === false || String(ip.isCheck).toLowerCase() === "false");
  const noHr = !isCheck || ip.ignore_hr === true || String(ip.ignore_hr).toLowerCase() === "true";

  let pHit = 1, eHr = 0;
  if (isCheck) {
    const d = defOf ? defOf(dc) : { def: 10, mdef: 10 };
    const vsM = String(ip.defense_target_type ?? "").trim().toLowerCase() === "mdef" || isSpell;
    const [a, b] = diceFor(actor, item);
    const odds = checkOdds(a, b, checkBonusFor(actor, item), num(vsM ? d.mdef : d.def, 10), num(ap.minimum_critical_dice, 6) || 6);
    pHit = odds.pHit; eHr = noHr ? 0 : odds.eHr;
  }

  const flat = evalFlat(ip.damage_bonus, actor, vars)
    + num(ap.extra_damage_mod_all) + (isSpell ? num(ap.extra_damage_mod_spell) : 0);
  // Spells use Arcane efficiency (contract §2 step 6); a weapon attack its own
  // category's (`_efKey`, attackAsItem); other skills have none.
  const efKey = isSpell ? "arcane" : String(ip._efKey ?? "").trim().toLowerCase();
  const eff = efKey ? num(props(dc?.actorDoc)[`${efKey}_ef`], 100) / 100 : 1;

  let best = null;
  for (const el of elementChoices(item)) {
    const aff = (!el || el === "null" || el === "physical_null") ? "NA"
      : String(affinityOf ? affinityOf(dc, el) : "NA").toUpperCase();
    const mult = AFF_MULT[aff] ?? 1;
    const ev = pHit * (eHr + flat) * eff * mult;
    // gain = EV of +1 flat damage on this target (what an overcharge rider is worth)
    if (!best || ev > best.ev) best = { ev, element: el, aff, pHit, gain: pHit * eff * mult };
  }
  return best ?? { ev: 0, element: "", aff: "NA", pHit, gain: 0 };
}

// Best use of a damaging item against `foes`: which targets (up to its cap and the
// MP that pays "x T"), the element to pick, and the summed EV. Targets that would
// feed the foe (IM/AB) are never included.
//   opts.maxMp      — MP budget for this item (a free-action cap, or current MP)
//   opts.focusUuid  — the party's called target leads unless it is clearly worse
//   opts.avoid      — (item, dc) => true: never aim this item at dc (a grappler whose
//                     held ally the splash would endanger, grapple-brain.js). An item that
//                     hits ALL foes cannot leave one out, so it is dropped whole.
export function planOn(actor, item, foes, opts = {}) {
  let pool = foes;
  if (typeof opts.avoid === "function") {
    const avoided = foes.filter((dc) => opts.avoid(item, dc));
    if (avoided.length && targetCap(item) === Infinity) return null;
    if (avoided.length) pool = foes.filter((dc) => !avoided.includes(dc));
  }
  const per = pool
    .map((dc) => ({ dc, ...estimateOn(actor, item, dc, opts) }))
    .filter((s) => s.ev > 0)
    .sort((a, b) => b.ev - a.ev);
  if (!per.length) return null;
  // Focus fire: the called target leads unless another is worth 1.5x as much.
  if (opts.focusUuid) {
    const i = per.findIndex((s) => s.dc?.tokenUuid === opts.focusUuid);
    if (i > 0 && per[i].ev * 1.5 >= per[0].ev) per.unshift(per.splice(i, 1)[0]);
  }
  const cap = targetCap(item);
  const budget = opts.maxMp ?? Infinity;
  const chosen = [];
  for (const s of per) {
    if (chosen.length >= cap) break;
    if (mpCostFor(item, chosen.length + 1) > budget) break;
    // a VAR_ELEMENT pick is ONE element for the whole action: keep it consistent
    if (chosen.length && s.element !== chosen[0].element) continue;
    chosen.push(s);
  }
  if (!chosen.length) return null;
  return {
    item,
    targets: chosen.map((s) => s.dc),
    element: chosen[0].element,
    ev: chosen.reduce((t, s) => t + s.ev, 0),
    gain: chosen.reduce((t, s) => t + s.gain, 0),
    mp: mpCostFor(item, chosen.length),
  };
}

// The single best damaging plan among `items`. `accept(item)` filters (affordable,
// not blocked, right type). Returns the plan or null.
export function bestPlan(actor, items, foes, opts = {}) {
  let best = null;
  for (const item of items) {
    if (!isDamaging(item) || !aimsAtFoes(item)) continue;
    if (opts.accept && !opts.accept(item)) continue;
    const plan = planOn(actor, item, foes, opts);
    if (plan && (!best || plan.ev > best.ev)) best = plan;
  }
  return best;
}

// ── Double cast (Bimagus) ───────────────────────────────────────────────────
// Two free spells from one budget B. The second may cost at most
//     min(B - cost1, floor(cost1 / 2))           (Bimagus Encore, as authored)
// where cost1 includes any overcharge (Cataclysm) spent on the first. So the
// FIRST spell decides whether a second exists at all: a 10-MP Lux with no
// overcharge leaves an Encore of 5 and nothing fits. Picks the first spell that
// maximises EV(first + its overcharge) + EV(best second).
//   The two spells must differ (the engine refuses a repeat), so the pair is planned
//   together: best pair by EV, second chosen from the others under the Encore cap.
//   overcharge: { maxMp, dmgPer10 } | null — what the rider adds when it fires
export function planDoubleCast(actor, spells, foes, budget, opts = {}, overcharge = null) {
  let best = null;
  for (const s1 of spells) {
    const p1 = planOn(actor, s1, foes, { ...opts, maxMp: budget });
    if (!p1) continue;
    const oc = overcharge ? Math.max(0, Math.min(overcharge.maxMp, Math.floor((budget - p1.mp) / 10) * 10)) : 0;
    const ocDmg = oc ? (oc / 10) * overcharge.dmgPer10 * p1.gain : 0;
    const last = p1.mp + oc;
    const cap2 = Math.max(0, Math.min(budget - last, Math.floor(last / 2)));
    // The Encore refuses a repeat of the first spell: the two must DIFFER (run 7: 11 bounces).
    const p2 = bestPlan(actor, spells.filter((s2) => s2 !== s1 && s2?.name !== s1?.name), foes, { ...opts, maxMp: cap2 });
    const total = p1.ev + ocDmg + (p2?.ev ?? 0);
    if (!best || total > best.total) best = { first: p1, second: p2, overcharge: oc, total };
  }
  return best;
}

// A basic weapon attack, dressed as an item so estimateOn can price it. `weapon` is
// the engine's own weapon snapshot (snapshot.resolvePrimaryAttackWeapon: A1/A2,
// checkBonus, damageBonus, damageType, range, weaponType) — the same numbers the
// attack will roll with. Range mods (check_mod_ranged/melee, extra_damage_mod_*)
// are folded in here because estimateOn only adds the generic ones.
export function attackAsItem(actor, weapon) {
  if (!weapon?.A1) return null;
  const p = props(actor);
  const ranged = /ranged/i.test(String(weapon.range ?? ""));
  return {
    name: "Attack",
    system: { props: {
      skill_type: "attack",
      skill_target: "One creature",
      type_damage: String(weapon.damageType ?? "physical").toLowerCase(),
      defense_target_type: "def",
      check_bonus: num(weapon.checkBonus) + (ranged ? num(p.check_mod_ranged) : num(p.check_mod_melee)),
      damage_bonus: num(weapon.damageBonus) + (ranged ? num(p.extra_damage_mod_ranged) : num(p.extra_damage_mod_melee)),
      _dice: [weapon.A1, weapon.A2 || weapon.A1],
      _efKey: String(weapon.weaponType ?? "").toLowerCase(),
    } },
  };
}
