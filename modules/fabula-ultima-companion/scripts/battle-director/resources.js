// Single source of truth for character RESOURCES (HP/MP/IP/Shield/Zero Power/…).
//
// One row here defines a resource's storage props + display, and is consumed by
// every layer so a NEW resource becomes fully supported everywhere at once:
//   - grant / consume / set_resource         (skill-effects.js)
//   - restore-preview headline + per-target   (action-profile.js buildHealPerTarget)
//   - the action-card RESTORE label/colour    (action-card.js, via healingObj)
//
// To add a future resource: add a row (prop + label + restorable:true). That's it.
//
// Fields:
//   prop        — actor.system.props key holding the current value (REQUIRED)
//   max         — actor.system.props key holding the max (null = uncapped)
//   hardMin     — clamp floor (default none)
//   hardMax     — clamp ceiling (default none / use `max`)
//   label       — display name on the card headline ("HP", "Zero Power", …)
//   restorable  — true if a positive `grant` to it should render a RESTORE preview
//   colour      — headline tint when restoring (falls back to a generic restore hue)

export const RESOURCE_REGISTRY = {
  hp:         { prop: "current_hp",       max: "max_hp",  label: "HP",             restorable: true, colour: "#2a8a3a" },
  mp:         { prop: "current_mp",       max: "max_mp",  label: "MP",             restorable: true, colour: "#1e6cff" },
  ip:         { prop: "current_ip",       max: "max_ip",  label: "IP",             restorable: true, colour: "#c9a227" },
  zero_power: { prop: "zero_power_value", max: null, hardMin: 0, hardMax: 6, label: "Zero Power", restorable: true, colour: "#b061ff" },
  zenit:      { prop: "zenit",            max: null,      label: "Zenit",          restorable: true, colour: "#c9a227" },
  enmity:     { prop: "enmity",           max: null,      label: "Enmity",         restorable: true, colour: "#c0392b" },
  // hardMax 10: Fabula Ledger cap (user, 2026-11-05). writeResourceDelta never
  // clamps a spend or a total already above it — gains just stop there.
  fp:         { prop: "fabula_point",     max: null, hardMax: 10, label: "Fabula Points",  restorable: true, colour: "#c9a227" },
  shield:     { prop: "shield_value",     max: null, hardMin: 0, label: "Shield",  restorable: true, colour: "#7f8c8d" },
};

// Author-friendly synonyms → canonical key. Keep lowercase.
const RESOURCE_ALIASES = {
  zp: "zero_power", "zero power": "zero_power", zeropower: "zero_power",
  hitpoints: "hp", mindpoints: "mp", inventorypoints: "ip",
  fabula: "fp", "fabula point": "fp", "fabula points": "fp", fabula_points: "fp",
};

// Resolve a resource key (case-insensitive, alias-aware) → its def (+ canonical key).
export function resolveResourceDef(key) {
  const k = String(key ?? "").trim().toLowerCase();
  if (!k) return null;
  const canon = RESOURCE_ALIASES[k] ?? k;
  const def = RESOURCE_REGISTRY[canon];
  return def ? { key: canon, ...def } : null;
}

export function resourceLabel(key) {
  return resolveResourceDef(key)?.label ?? String(key ?? "").toUpperCase();
}

// Only a Soul Fragment may hold HP/MP above its Max (Soul Confluence overflow).
// Same test as soul-tithe.js isFragmentActor (flags.<ns>.conflictObject ===
// "soul-fragment"); that helper is module-private, so the flag read lives here.
// Skillful Dosage (skillful-dosage.js): a creature healed above Max keeps it until the scene ends (flags dosageOver).
export function mayExceedMax(actor) {
  try { const f = actor?.flags?.["fabula-ultima-companion"]; return f?.conflictObject === "soul-fragment" || f?.dosageOver === true; }
  catch { return false; }
}

// Next value of a capped pool after a signed delta.
// Ordinary actors: EXACTLY the old rule, Math.min(max, cur + delta) (a pool above
// Max is trimmed back, on a loss too). With { allowOverflow } (a Soul Fragment):
// a GAIN never raises the pool above Max and never LOWERS a pool already above it
// (454/128 + heal 50 stays 454); a LOSS subtracts from the real current value
// (454 - 30 = 424), not clamped by Max.
// { ceiling }: a GAIN may reach this instead of Max (Skillful Dosage: 150% of Max), never lowering a pool above it.
export function capAwareNext(cur, delta, max, { allowOverflow = false, ceiling = null } = {}) {
  const next = cur + delta;
  const capped = max != null && Number.isFinite(max);
  if (delta > 0 && capped && Number.isFinite(ceiling) && ceiling > max) return Math.min(Math.max(cur, ceiling), next);
  if (!allowOverflow) return capped ? Math.min(max, next) : next;
  if (delta > 0 && capped) return Math.min(Math.max(cur, max), next);
  return next;
}
