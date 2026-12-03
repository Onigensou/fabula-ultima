/**
 * Spell Mimic in battle (Wave 2) — the pure parts: who is asked, the prompt's words, the check's outcome.
 * No Foundry here, so it is tested on its own (mimic-flow.test.mjs). Flow decided with the user 2026-12-03:
 *   - a hostile creature casts a learnable action → every Chimerist who can learn it is asked, one after another;
 *   - Learn → the INS + WLP check (or the chosen pair) against the DL, invokes on the same view;
 *   - a pass learns it (memory full: forget one, free, or keep it in Seen); a fail keeps it in Seen;
 *   - Skip keeps it in Seen; the checkbox "Do not remind again until the end of battle" silences THAT spell;
 *   - the same spell cast again later in the battle asks again (no same-round guard);
 *   - already known (or stashed) = no prompt at all.
 */
import * as R from "./mimic-rules.js";

export const MAX_DIE = 12;
export const SKIP_LABEL = "Skip";
export const QUIET_LABEL = "Do not remind again until the end of battle";

/** The die size of an attribute on a sheet (the current die, capped at d12 like the Check Requester). */
export function dieOf(props, attr) {
  const n = Number(props?.[`${String(attr).toLowerCase()}_current`]);
  return Math.max(4, Math.min(MAX_DIE, Number.isFinite(n) && n > 0 ? n : 8));
}

/**
 * The verdict of a learning check. A critical always passes and a fumble always fails (approved Rule 3);
 * otherwise the total against the DL.
 * @param {{ total:number, isCrit?:boolean, isFumble?:boolean }} roll
 */
export function outcomeOf(roll, dl) {
  const fumble = !!roll?.isFumble;
  const crit = !fumble && !!roll?.isCrit;
  const pass = !fumble && (crit || Number(roll?.total) >= Number(dl));
  return { pass, crit, fumble };
}

/** Does this cast offer a learning chance at all? (the caster side; the learner side is canLearn). */
export function castOffers({ kind, disposition, casterIsCharacter = false, sim = false, dryRun = false } = {}) {
  if (sim || dryRun) return false;            // simulations never stop for a prompt
  if (kind !== "Skill" && kind !== "Spell") return false;   // attacks, guards, items: never (spells AND opted-in skills ride "Skill")
  if (casterIsCharacter) return false;        // a player character's spell is not a creature's
  return Number(disposition) === -1;          // enemies only (user 2026-12-03: allied creatures do not prompt)
}

/**
 * The learners to ask, in order: every candidate whose canLearn() passed. A KO'd Chimerist does not see.
 * @param {Array<{ id, name, ko?:boolean, check:{ ok:boolean } }>} candidates
 */
export function learnersOf(candidates) {
  return (candidates ?? []).filter((c) => c && !c.ko && c.check?.ok);
}

const cap1 = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1).toLowerCase() : "");
const shapeWords = { one: "one creature", multi: "up to three", all: "every enemy", self: "self" };

/**
 * The prompt's words (ported from the approved mockup, mmPrompt). Plain data; the drawer escapes and lays it out.
 * @param {object} o  { learner, creature:{ name, species, level }, spell:{ name, props }, verdict, dl, attrs:{attr1,attr2},
 *                      dice:{ dA, dB }, used, cap }
 */
export function promptText(o) {
  const { learner, creature, spell, verdict, dl, attrs, dice, used, cap } = o;
  const p = spell?.props ?? {};
  const theirs = [String(p.cost ?? "").trim() || "no cost", Number(p.damage_bonus) ? `HR + ${p.damage_bonus}` : "", Number(p.check_bonus) ? `check + ${p.check_bonus}` : ""].filter(Boolean).join(" · ");
  const yours = [String(verdict.cost ?? "").replace(/ x T/i, " × T"), shapeWords[R.shapeOf(p.skill_target)] ?? "", verdict.hr != null && verdict.hr !== "" ? `HR + ${verdict.hr}${p.type_damage ? ` ${cap1(p.type_damage)}` : ""}` : "", verdict.status || ""].filter(Boolean).join(" · ");
  const full = used + (Number(verdict.slots) || 1) > cap;
  const odds = R.passOdds(dice.dA, dice.dB, dl);
  return {
    saw: `${learner} saw ${aOrAn(creature.name)} (${cap1(creature.species)}, Lv ${creature.level}) cast ${spell.name}.`,
    theirs: `The ${creature.name}'s: ${theirs}.`,
    yours: `Yours (${verdict.tier}): ${yours}.`,
    memory: full ? `Memory ${used} / ${cap}, full: a pass asks what to forget.` : `Memory ${used} / ${cap}.`,
    learn: { primary: `Learn · DL ${dl}`, secondary: `${attrs.attr1} d${dice.dA} + ${attrs.attr2} d${dice.dB} · ${odds}%` },
    skip: { primary: SKIP_LABEL, secondary: "Kept in Seen: retry at a rest, or the next time it's cast" },
    odds, full,
  };
}
const aOrAn = (n) => (/^[aeiou]/i.test(String(n ?? "")) ? `an ${n}` : `a ${n}`);

/** The roll view's result line (mockup mmRoll show()). */
export function resultLine(out, total, dl) {
  if (out.fumble) return { cls: "fail", html: `<b>Fumble.</b> Double 1s: always a fail.` };
  if (out.crit) return { cls: "pass", html: `<b>Critical!</b> Doubles: always a pass.` };
  if (out.pass) return { cls: "pass", html: `<b>Pass.</b> ${total} against DL ${dl}.` };
  return { cls: "fail", html: `<b>Fail.</b> ${total} against DL ${dl}. Invoke, or Confirm to keep it.` };
}

/** The System Message on a pass: "Keren learns the {w:Flame Breath} Spell!" (the type word from the action). */
export function learnedLine(learner, spellName, skillType) {
  const t = String(skillType ?? "").toLowerCase() === "spell" ? "Spell" : "Skill";
  return `${learner} learns the {w:${spellName}} ${t}!`;
}

// ── Camera Obscura (arcane weapon quality, wave 4) ─────────────────────────
/** The Study result the quality asks for ("a result of 13 or higher"). */
export const CAMERA_MIN = 13;
export const CAMERA_NAME = "Camera Obscura";

/**
 * Does this Study offer a Camera Obscura learn? Decided 12-03: no extra learning check (the Study IS the check), and
 * Spell Mimic's Species limits still apply (canLearn, per spell, on the GM side).
 * @param {{ kind, total, isFumble?, hasCamera, sl, targetDisposition, studierDisposition?, sim?, dryRun? }} o
 */
export function cameraOffers({ kind, total, isFumble = false, hasCamera = false, sl = 0, targetDisposition, studierDisposition = 1, sim = false, dryRun = false } = {}) {
  if (sim || dryRun || kind !== "Study" || isFumble) return false;
  if (!hasCamera || Number(sl) < 1) return false;
  if (Number(targetDisposition) !== -1 || Number(studierDisposition) === -1) return false;   // a player studying an enemy
  return Number(total) >= CAMERA_MIN;
}
