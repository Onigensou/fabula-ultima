/**
 * Migration: 2026-12-18-tailor-r2  (Tailor decisions after the v1.0.820 push)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-18 (user, on the six open Tailor decisions):
 *  1. "leave the recovery to villain only": the added line "Champion-rank NPCs count as Villains for this effect."
 *     comes off every Down to Size copy and the Tailor class sheet tables.
 *  2. "Stick to book text": Shared Attribution's 1 IP can come from either of you. When both can pay you pick who.
 *  5. The chalk-flare animation (tl_rider) plays on the first hit after the Measured mark moves: the live link
 *     statuses ("Model" / "Tailor") get the tl_rider_cue row.
 * Updates only, no deletes. Idempotent.
 */
import { linkReactionConfig } from "../scripts/tailor/tailor-battle.js";

export const key = "2026-12-18-tailor-r2";
export const description = "Tailor r2: Down to Size back to Villains only, Shared Attribution payer choice (book text), first-hit chalk flare on the Measured foe.";

const M = "fabula-ultima-companion";
const CLASS_ID = "xFvYvNVewhgbS1I2";
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];
const CHAMP = "<p>Champion-rank NPCs count as Villains for this effect.</p>";
const SA_NOTE = "Automated: when an enemy's damaging action targets you or your Model (not both), you're asked to sew a Life Thread. Either of you may spend the 1 IP: when both can, you pick who. The other one joins the hit: damage −SL before Affinities, then the HP loss is split evenly (an odd point stays on the target). Not on Massive actions.";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && !i.flags?.[M]?.coreAction);
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

function allActors() {
  const out = [...game.actors];
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(t.actor);
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies("Down to Size")) {
    const d = String(it.system?.props?.description ?? "");
    if (d.includes(CHAMP)) { await it.update({ "system.props.description": d.replace(CHAMP, "") }); out.push(`~ ${where(it)}: Champion line removed`); }
  }
  for (const it of copies("Shared Attribution")) {
    if (it.system?.props?.implementation_note !== SA_NOTE) { await it.update({ "system.props.implementation_note": SA_NOTE }); out.push(`~ ${where(it)}: payer note`); }
  }
  const cls = game.actors.get(CLASS_ID);
  if (cls) {
    const upd = {};
    for (const [field, dk] of [["class_skill", "skill_description"], ["class_facet", "facet_description"]]) {
      for (const [k, r] of Object.entries(cls.system?.props?.[field] ?? {})) {
        if (!r || r.$deleted || !String(r[dk] ?? "").includes(CHAMP)) continue;
        upd[`system.props.${field}.${k}.${dk}`] = String(r[dk]).replace(CHAMP, "");
      }
    }
    if (Object.keys(upd).length) { await cls.update(upd); out.push(`~ Tailor class sheet tables: ${Object.keys(upd).length} change(s)`); }
  } else out.push("! Tailor class sheet missing");
  for (const a of allActors()) {
    for (const e of a.effects?.contents ?? []) {
      const tm = e.flags?.[M]?.tailorModel; if (!tm) continue;
      const rc = linkReactionConfig(!!tm.tailorUuid);
      if (same(e.flags?.[M]?.reactionConfig, rc)) continue;
      await e.update({ [`flags.${M}.reactionConfig`]: rc }); out.push(`~ ${a.name} / ${e.name}: link rows refreshed`);
    }
  }
  for (const l of out) log(l);
  return out;
}
