/**
 * Migration: 2026-12-18-skill-menu-traps  (Tamer demo 2026-12-18, user: "something that picks and don't work and waste
 * player action is a genuine bug")
 * ---------------------------------------------------------------------------
 * Skills that are automated SOMEWHERE ELSE but still sat in the Skill menu as Active entries with no on-cast effect:
 * picking one spent the turn and did nothing. Every copy gets `menu_hidden: true` (skill-picker isMenuHiddenSkill: off the
 * standalone Skill menu; still on the sheet, still owned, so every rule that reads them by name keeps working).
 *   Negotiate (Tamer)            the flow is Objective → Negotiate (objective:tamer_negotiate); the skill only sets the stock size
 *   Atmo / Gravito / Photokinesis (Esper)  one kinesis offer on Psychic Gifts when you deal damage (2026-12-15-tfa-esper);
 *                                Thermokinesis is already a Passive
 *   Revelation (Arcanist)        read as "owns Revelation" by the Arcanum dismiss rule (skill-effects ownsRevelation)
 * Also: the Objective option Negotiate targets "One enemy" (was "One creature": the picker offered you and your allies,
 * every one of them refused by the Negotiate check).
 * Also: Help Negotiate leaves a Tamer's Objective list (flag objectiveHide "TAMER_NEGOTIATE > 0"): the Tamer keeps their own
 * talks going with Negotiate, and picking Help there was refused ("Use Negotiate ...") (Tamer demo 2026-12-19).
 * Found by the class-wide scan of castable skills with no on-cast effect (tools note in the commit). Idempotent.
 */
export const key = "2026-12-18-skill-menu-traps";
export const description = "Negotiate, Atmo/Gravito/Photokinesis and Revelation leave the Skill menu (automated elsewhere; casting them did nothing); Objective Negotiate targets One enemy; Help Negotiate is off a Tamer's own Objective list.";

export const HIDE = Object.freeze({
  yRQsyxvsol3UGPlO: "Negotiate",
  NzmcGwUf0XAzSHjl: "Atmokinesis",
  qTU1jyH5qDXfr1MU: "Gravitokinesis",
  "6XmuxDXTLafg6mMP": "Photokinesis",
  GIMjNZBMu5Riek1k: "Revelation",
});
const OBJ_NEGOTIATE_ID = "6PSnVyZ8ixrJsMyF";

const isObjective = (it) => !!it?.flags?.["fabula-ultima-companion"]?.coreAction;
function copiesOf(id, name) {
  const out = [], w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items) => { for (const it of items) if (it.name === name && !isObjective(it) && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it); };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const hidden = (it) => { const v = it.system?.props?.menu_hidden; return v === true || String(v ?? "").trim().toLowerCase() === "true"; };

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [id, name] of Object.entries(HIDE)) {
    for (const it of copiesOf(id, name)) {
      if (hidden(it)) continue;
      await it.update({ "system.props.menu_hidden": true });
      out.push(`hide: ${where(it)}`);
    }
  }
  const obj = game.items.get(OBJ_NEGOTIATE_ID);
  if (obj && String(obj.system?.props?.skill_target ?? "") !== "One enemy") {
    await obj.update({ "system.props.skill_target": "One enemy" });
    out.push(`target One enemy: ${where(obj)}`);
  }
  const HIDE_HELP = "TAMER_NEGOTIATE > 0";
  for (const help of game.items.filter((i) => i.flags?.["fabula-ultima-companion"]?.coreAction === "objective:tamer_help")) {
    if (help.getFlag("fabula-ultima-companion", "objectiveHide") === HIDE_HELP) continue;
    await help.setFlag("fabula-ultima-companion", "objectiveHide", HIDE_HELP);
    out.push(`help hidden from Tamers: ${where(help)}`);
  }
  if (!out.length) out.push("= skill menu traps already hidden");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
