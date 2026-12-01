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
};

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

/** The actor's buff of one kind, else null. Cheap: safe on every damage write. */
export function findCampBuff(actor, kind) {
  const list = actor?.effects;
  if (!list) return null;
  for (const ae of (list.contents ?? list)) {
    const b = readCampBuff(ae);
    if (b?.kind === kind) return b;
  }
  return null;
}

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
