// Which add_target branch of the CONFIRM window serves this action, or null when an added target cannot be given a
// result of its own. Pure. The offer (state-handlers.js, creature_performs_action) reads it; onAddTargetApply has one
// branch per answer, so an answer here without a branch there offers a pill that never applies.
//   "attack"  a weapon attack (Barrage)
//   "item"    an item that restores ONE creature (Potion Rain)
//   "amounts" a Skill/Spell with no Check whose damage or healing is fixed (Linked Invocation on a Blast)
//   "buff"    no Check, no damage, no healing (Follow my lead)
//   "rolled"  a Skill/Spell with a Check (Rondo of Nightmare)
export function addTargetKind({ kind = "", roll = null, hasDamage = false, hasHealing = false, targets = null } = {}) {
  const k = String(kind ?? "").toLowerCase();
  if (k === "attack") return "attack";
  if (k === "item" && hasHealing) return (targets?.length ?? 0) === 1 ? "item" : null;
  if (!roll && !hasDamage && !hasHealing) return "buff";
  if (k !== "skill") return null;
  return roll ? "rolled" : "amounts";
}
