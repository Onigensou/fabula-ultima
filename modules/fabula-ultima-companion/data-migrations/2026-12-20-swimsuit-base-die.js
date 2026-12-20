/**
 * Migration: 2026-12-20-swimsuit-base-die
 * ---------------------------------------------------------------------------
 * Swimsuit "Swift Swimmer" — while Wet, the 【DEX】 BASE die becomes a d12; DEX bonuses
 * and penalties still apply on top (same rule as Myth of Sisyphus, user 12-20:
 * "think of it like overriding only the base die").
 *
 * Before: override_dex = ${and(isEquipped, ae("Wet")) ? 12 : 0}$  (priority 2)
 *   The sheet ignores bonus_dex whenever override_dex > 0, so a Wet wearer rolled a flat
 *   d12 through every DEX penalty.
 * After:  override_dex = ${and(isEquipped, ae("Wet")) ? max(12 + target.bonus_dex, 1) : 0}$
 *   priority 60 = after the +/- bonus_dex changes, so target.bonus_dex already holds them.
 *
 * Rewrites the override_dex change of every AE named "Swift Swimmer" on every Swimsuit copy
 * (world item, actor copies incl. "+N" refines, unlinked token copies). Other changes and the
 * item text are untouched. Idempotent (matches on the old value / skips the new one).
 */
export const key = "2026-12-20-swimsuit-base-die";
export const description = "Swimsuit Swift Swimmer: Wet sets the DEX base die to d12; DEX bonuses/penalties still apply.";

export const NEW_VALUE = '${and(isEquipped, ae("Wet")) ? max(12 + target.bonus_dex, 1) : 0}$';
export const NEW_PRIORITY = 60;

const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

function allItems() {
  const out = [...game.items];
  for (const a of game.actors) out.push(...a.items);
  for (const s of game.scenes) for (const t of s.tokens) {
    if (t.actorLink || !t.actor || !t.delta?.items?.size) continue;
    out.push(...t.actor.items.filter((i) => t.delta.items.get(i.id)));
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of allItems()) {
    for (const ae of it.effects ?? []) {
      if (ae.name !== "Swift Swimmer") continue;
      const changes = foundry.utils.deepClone(ae.changes ?? []);
      const c = changes.find((ch) => ch.key === "override_dex" || ch.key === "system.props.override_dex");
      if (!c) continue;
      if (c.value === NEW_VALUE && Number(c.priority) === NEW_PRIORITY) { out.push(`= ${where(it)}`); continue; }
      c.value = NEW_VALUE; c.priority = NEW_PRIORITY;
      await ae.update({ changes });
      out.push(`~ ${where(it)}: Swift Swimmer = base die d12 + DEX bonus`);
    }
  }
  if (!out.length) out.push("! no Swift Swimmer effect found");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
