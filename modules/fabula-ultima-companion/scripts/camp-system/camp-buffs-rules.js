// ============================================================================
// Camp buffs — pure rules (no Foundry globals; node-testable)
//
// The "you may, before the next rest" buffs a camp activity leaves on a
// character. Each is one Active Effect carrying the flag its activity stamps;
// this file is the only place that knows which flag means what.
//
//   training        block the statuses of one source        (1-3 charges)
//   daydream        cut one HP loss by 25-75%
//   doublePortion   multiply one HP recovery (failed minigame: +5 HP)
//   pepTalk         multiply one MP recovery
//   massage         cut one MP cost by 25-75% (never a Ritual's)
//   meditate        cut one MP cost by 30 (a Ritual's too)
//   combatLesson    +1..+5 to one Accuracy / offensive Magic Check
//   planning        +3..+6 to one Study, examine Check or Group Check as leader
//   martialPractice one attack reaches Multi (2..4)
//   sleepSoundly    an extra Equipment, Hinder or Inventory action (1-3 uses)
//   magicLesson     cast an ally's spell (1-3 uses)
//   curse           a debuff on the next Villain that appears (automatic)
//
// The engine side (who is asked, and when) is camp-buffs.js.
// ============================================================================

export const NS = "fabula-ultima-companion";

export const PEP_TALK_MULT = Object.freeze({ high: 3, standard: 2 });
const PEP_TALK_MIN_MULT = 1.5;
const FAILED_PORTION_FLAT = 5;

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const flagsOf = (ae) => ae?.flags?.[NS] ?? {};
const pctOf = (v) => Math.max(0, Math.min(100, num(v)));

const READERS = {
  training: (f) => (f.trainingShieldActive === true && num(f.trainingCharges) > 0
    ? { charges: Math.floor(num(f.trainingCharges)), chargeFlag: "trainingCharges" } : null),
  daydream: (f) => (f.daydreamReduction != null ? { pct: pctOf(f.daydreamReduction) } : null),
  doublePortion: (f) => {
    if (f.doublePortionMultiplier == null) return null;
    const mult = num(f.doublePortionMultiplier, 1);
    return mult > 1 ? { mult, flat: 0 } : { mult: 1, flat: FAILED_PORTION_FLAT };
  },
  pepTalk: (f) => (f.pepTalkGrade != null ? { mult: PEP_TALK_MULT[f.pepTalkGrade] ?? PEP_TALK_MIN_MULT, flat: 0 } : null),
  massage: (f) => (f.massageReduction != null ? { pct: pctOf(f.massageReduction) } : null),
  meditate: (f) => (num(f.meditateReduction) > 0 ? { flat: num(f.meditateReduction) } : null),
  combatLesson: (f) => (num(f.combatLessonBonus) > 0 ? { bonus: num(f.combatLessonBonus) } : null),
  planning: (f) => (num(f.planningBonus) > 0 ? { bonus: num(f.planningBonus) } : null),
  martialPractice: (f) => (f.martialPracticeActive === true ? { multi: Math.max(2, num(f.martialPracticeMulti, 2)) } : null),
  // Its uses are the generic `charges` (spent by the reaction that fires).
  sleepSoundly: (f) => (f.sleepSoundlyActive === true && num(f.charges, num(f.sleepSoundlyCharges)) > 0
    ? { charges: num(f.charges, num(f.sleepSoundlyCharges)) } : null),
  magicLesson: (f) => (f.magicLessonSpell === true && num(f.usagesLeft) > 0
    ? { charges: num(f.usagesLeft), chargeFlag: "usagesLeft", spellUuid: f.spellUuid, spellName: f.spellName ?? "", teacherId: f.magicLessonTeacherId ?? "" } : null),
  curse: (f) => (f.curseTier ? { tier: String(f.curseTier) } : null),
};

// Used by the holder's choice; a Curse goes off on its own, so it is no "Ready".
export const isChosenBuff = (b) => !!b && b.kind !== "curse";

export const CAMP_BUFF_KINDS = Object.freeze(Object.keys(READERS));

/** What this effect is as a usable camp buff, else null. */
export function readCampBuff(ae) {
  if (!ae || ae.disabled) return null;
  const f = flagsOf(ae);
  for (const kind of CAMP_BUFF_KINDS) {
    const data = READERS[kind](f);
    if (data) return { kind, ae, charges: 1, ...data };
  }
  return null;
}

/** Every buff of one kind on the actor (several Magic Lessons can stand at once). */
export function campBuffsOf(actor, kind) {
  const list = actor?.effects;
  if (!list) return [];
  const out = [];
  for (const ae of (list.contents ?? list)) {
    const b = readCampBuff(ae);
    if (b?.kind === kind) out.push(b);
  }
  return out;
}

/** The actor's buff of one kind, else null. Cheap: safe on every damage write. */
export const findCampBuff = (actor, kind) => campBuffsOf(actor, kind)[0] ?? null;

/** HP loss after Daydream. */
export function daydreamLoss(loss, pct) {
  const n = Math.max(0, Math.floor(num(loss)));
  return Math.max(0, n - Math.floor(n * num(pct) / 100));
}

/** A recovery after Double Portion / Pep Talk. */
export function boostedRecovery(amount, { mult = 1, flat = 0 } = {}) {
  const n = Math.max(0, Math.floor(num(amount)));
  return Math.max(n, Math.floor(n * num(mult, 1)) + num(flat));
}

/** MP taken off a cost by Meditate. */
export const meditateDiscount = (cost, flat) => Math.min(Math.max(0, Math.floor(num(cost))), Math.max(0, num(flat)));

/** May Planning help this Check (outside a battle)? Leading a Group Check, or examining. */
export function planningApplies({ context = null, label = "", attrA = "", attrB = "" } = {}) {
  if (context?.groupCheck) return context.phase === "leader";
  if (/\b(study|examin|investigat|inspect|identif|analy[sz]e|apprais)/i.test(String(label))) return true;
  return String(attrA).toUpperCase() === "INS" && String(attrB).toUpperCase() === "INS";
}

/**
 * Who a Curse may land on: the Fabula Ledger's Villain status, or the sheet's
 * Villain checkbox. Neutral and Never are the GM's deliberate no. An unmarked
 * Champion is a villain once the GM confirms the ledger's prompt, or calls them
 * one (Villain Entrance, cameo, reveal, Auto-pay): `confirmed`.
 */
export function isVillainFor({ status = "auto", sheetVillain = false, confirmed = false } = {}) {
  if (status === "neutral" || status === "never") return false;
  return status === "villain" || sheetVillain === true || confirmed === true;
}

/** "⭐️ Geist (Overworld)" → "Geist": actor names carry the GM's own marks. */
export function villainDisplayName(name) {
  const s = String(name ?? "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  return s || String(name ?? "");
}

const CURSE_BASIC = ["Slow", "Dazed", "Weak", "Shaken"];
const CURSE_BAD = ["Enraged", "Poisoned"];
/**
 * The debuffs a Curse inflicts: standard = one basic, good = one bad, perfect =
 * one of each. A pool the Villain is immune to is replaced from the other one.
 */
export function pickCurse(tier, { canTake = () => true, random = Math.random } = {}) {
  const usable = (pool, taken) => pool.filter((n) => canTake(n) && !taken.includes(n));
  const wants = tier === "perfect" ? [CURSE_BASIC, CURSE_BAD] : tier === "good" ? [CURSE_BAD] : [CURSE_BASIC];
  const out = [];
  for (const pool of wants) {
    let list = usable(pool, out);
    if (!list.length) list = usable([...CURSE_BASIC, ...CURSE_BAD], out);
    if (list.length) out.push(list[Math.floor(random() * list.length)]);
  }
  return out;
}

/** MP taken off a cost by Massage. */
export function massageDiscount(cost, pct) {
  return Math.floor(Math.max(0, num(cost)) * num(pct) / 100);
}

/** HP/MP the buff would really add. A heal that already tops the holder up adds 0. */
export function recoveryGain({ current, max, amount, buff }) {
  const room = Math.max(0, num(max) - num(current));
  return Math.min(room, boostedRecovery(amount, buff)) - Math.min(room, Math.max(0, num(amount)));
}

/**
 * Training only stops what somebody or something ELSE inflicts.
 *   applierIds  ids / uuids the status is traced to (empty = a hazard or event)
 *   standing    equipment-managed and never expiring ("You're always Wet")
 *   unblockable the row says nothing can block it (Muramasa's own Doom)
 */
export function trainingMayBlock({ actorIds = [], applierIds = [], standing = false, unblockable = false, isDebuff = false } = {}) {
  if (!isDebuff || standing || unblockable) return false;
  const mine = new Set(actorIds.filter(Boolean));
  return !applierIds.some((id) => id && mine.has(id));
}

/** The action-card row Massage carries. Offered only for a cost it can lower. */
export function massageReactionConfig(pct) {
  const share = Math.round(pctOf(pct)) / 100;
  return {
    name: "Massage",
    reaction_config_table: {
      0: {
        reaction_trigger: "creature_performs_action",
        reaction_source: "self",
        reaction_passive_mode: "ask",
        condition_formula: `floor(ACTION_EFFECTIVE_COST_MP * ${share}) > 0 && ACTION_IS_FREE_CAST == 0`,
        reaction_effect_ref: "massage_discount",
        consume_self: true,
      },
    },
    effect_table: {
      0: {
        effect_label: "massage_discount",
        effect_kind: "adjust_cost",
        cost_resource: "mp",
        cost_operation: "add",
        cost_amount: `0 - floor(ACTION_EFFECTIVE_COST_MP * ${share})`,
      },
    },
  };
}

const oneRow = (name, row, effects) => ({
  name,
  reaction_config_table: Object.fromEntries([].concat(row).map((r, i) => [i, { reaction_source: "self", reaction_passive_mode: "ask", ...r }])),
  effect_table: Object.fromEntries([].concat(effects).map((e, i) => [i, e])),
});

export const meditateReactionConfig = (flat) => oneRow("Meditate",
  {
    reaction_trigger: "creature_performs_action", reaction_effect_ref: "meditate_discount", consume_self: true,
    condition_formula: "ACTION_EFFECTIVE_COST_MP > 0 && ACTION_IS_FREE_CAST == 0",
  },
  {
    effect_label: "meditate_discount", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add",
    cost_amount: `0 - min(ACTION_EFFECTIVE_COST_MP, ${num(flat)})`,
  });

export const combatLessonReactionConfig = (bonus) => oneRow("Combat Lesson",
  {
    reaction_trigger: "creature_performs_action", reaction_effect_ref: "lesson_accuracy", consume_self: true,
    condition_formula: "FUMBLE == 0 && ACTION_ROLLS_ACCURACY == 1 && (ACTION_IS_ATTACK == 1 || ACTION_IS_OFFENSIVE_SPELL == 1)",
  },
  { effect_label: "lesson_accuracy", effect_kind: "adjust_accuracy", accuracy_operation: "add", accuracy_amount: String(num(bonus)) });

export const planningReactionConfig = (bonus) => oneRow("Planning",
  {
    reaction_trigger: "creature_performs_action", reaction_effect_ref: "planning_study", reaction_action_kind: "Study",
    consume_self: true, condition_formula: "FUMBLE == 0",
  },
  { effect_label: "planning_study", effect_kind: "adjust_accuracy", accuracy_operation: "add", accuracy_amount: String(num(bonus)) });

// Not consume_self: the extra targets are picked while the card is still open and
// can be cancelled, so the engine spends it when the card is confirmed.
export const martialPracticeReactionConfig = (multi) => oneRow("Martial Practice",
  {
    reaction_trigger: "creature_performs_action", reaction_effect_ref: "practice_add", reaction_action_kind: "Attack",
    condition_formula: `ACTION_TARGET_COUNT < ${num(multi, 2)}`,
  },
  [
    { effect_label: "practice_add", effect_kind: "add_target", target_ref: "practice_pick", menu_label: "Martial Practice" },
    {
      effect_label: "practice_pick", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "up_to",
      count: `${num(multi, 2)} - ACTION_TARGET_COUNT`, auto_target: "skip", exclude_action_targets: true,
      auto_confirm_when_obvious: false, skip_when_passive: false, iteration_mode: "together",
    },
  ]);

export const sleepSoundlyReactionConfig = () => oneRow("Sleep Soundly",
  // One window a turn (its start): one at the end too would mean two passes a turn.
  { reaction_trigger: "turn_start", reaction_effect_ref: "Sleep Soundly" },
  {
    effect_label: "Sleep Soundly", effect_kind: "free_action", action_ref: "Equipment,Hinder,Item",
    menu_label: "Sleep Soundly", menu_description: "Take an extra Equipment, Hinder or Inventory action.",
  });
