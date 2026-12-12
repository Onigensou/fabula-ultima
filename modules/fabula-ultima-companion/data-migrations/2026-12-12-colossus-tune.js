/**
 * 2026-12-12 Iron Colossus tune (user playtest + runner sims, scratchpad fc-* batches).
 *
 *  Iron Scrap Pile  HP 1500 -> 1250, starts at 273 HP (playtest: the High Speed opener kept killing it at 263-268), the Reassemble bar heals the other 977 as it fills.
 *                   DEF 6 -> 18, MDEF 6 -> 18, every weapon efficiency 200% (weak to eight elements, immune to Poison + body/mind statuses).
 *                   Full focus + a lucky opener can destroy it before it stands up; otherwise it stands up hurt.
 *  Iron Colossus    HP 900 -> 1350, DEF 16 -> 18, MDEF 8 -> 12, Arcane EF 150 -> 200, 2 turns per round.
 *                   Siege Fist +9 / 115, Grinding Quake +7 / 90, Seismic Stomp +7 / 66 + Slow.
 *  Dire Orc         War Howl damage 20 -> 33 (~40 to all).
 *  Dragon Guard     Halberd Sweep damage 36 -> 43 (~50, up to two).
 *  Encounter row    "Imp, Dragon Guard, Iron Scrap Pile, Dragon Guard, Imp" loses one Imp.
 *
 * World actors only (encounters spawn from them). Idempotent. Foundry V12.
 */

export const key = "2026-12-12-colossus-tune";
export const description = "Iron Colossus tune: Scrap Pile 1250 HP / 273 start / DEF 20 MDEF 20 / weapon EF 200; Colossus 1350 HP, 2 turns, DEF 18 MDEF 12, Arcane 200, heavier moves + Stomp Slow; War Howl, Halberd Sweep; Imp row trimmed.";

const ID = { orc: "rftRuHZwWx5SiNpH", guard: "tJCXrTtfLkrN9E57", colossus: "FLy3XRr40wNRmYxV", scrap: "4xMbDdESWetXP5fo" };
const ENCOUNTER_TABLE = "hpCzLw5RI4wQNtF7";
const ROW_FROM = "Imp, Dragon Guard, Iron Scrap Pile, Dragon Guard, Imp";
const ROW_TO = "Imp, Dragon Guard, Iron Scrap Pile, Dragon Guard";

// Text: statuses + keywords explained by their hover links.
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const DT = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item">${label}</a>`;
const EARTH = DT("ZyOMe6IkUTlBzfjw", "Earth");
const MULTI = J("Gm3upxgpUVoLSK5u", "Multi");
const SLOW = J("HHmYmj7xffQMqtzT", "Slow");

const WEAPON_EF = ["arcane", "bow", "brawling", "dagger", "firearm", "flail", "heavy", "spear", "sword", "thrown"];
const SCRAP_START_HP = 273;
const SCRAP_MAX_HP = 1250;

const ACTOR_PROPS = {
  [ID.scrap]: {
    max_hp: String(SCRAP_MAX_HP), current_hp: String(SCRAP_START_HP),
    def_mod: "+14", mdef_mod: "+14", ...Object.fromEntries(WEAPON_EF.map((w) => [`${w}_ef`, "200"])),
    // A pile of iron: no blood, mind, breath or flesh. Poison damage does nothing.
    affinity_9: "IM",
    ...Object.fromEntries(["bleed", "blind", "dazed", "despair", "panic", "berserk", "fatigue", "hypothermia", "paralyzed", "petrify", "silence", "wither"].map((s) => [`condition_${s}`, "IM"])),
  },
  [ID.colossus]: { max_hp: "1350", current_hp: "1350", def_mod: "+12", mdef_mod: "+6", arcane_ef: "200", activation: "2" },
};

const ITEM_EDITS = [
  { actor: ID.colossus, name: "Siege Fist", props: { check_bonus: "9", damage_bonus: "115" } },
  { actor: ID.colossus, name: "Grinding Quake", props: { check_bonus: "7", damage_bonus: "90",
      description: `<p>Deal ${EARTH}&nbsp;damage to all enemies.</p>` } },
  { actor: ID.colossus, name: "Seismic Stomp", props: { check_bonus: "7", damage_bonus: "66",
      effect_table: { "0": { $deleted: false, effect_kind: "apply_ae", effect_label: "st_slow", ae_template_ref: "Slow", target_ref: "hit_action_targets", ae_duplicate_mode: "replace" } },
      on_activate_effect_ref: "st_slow",
      description: `<ul><li><p>${MULTI}<strong>&nbsp;3</strong></p></li></ul><p>The Iron Colossus stamps the ground. Deal ${EARTH}&nbsp;damage. Each creature hit suffers ${SLOW}.</p>` } },
  { actor: ID.orc, name: "War Howl", props: { damage_bonus: "33" } },
  { actor: ID.guard, name: "Halberd Sweep", props: { damage_bonus: "43" } },
];

const same = (a, b) => (typeof a === "object" || typeof b === "object") ? JSON.stringify(a ?? null) === JSON.stringify(b ?? null) : String(a ?? "") === String(b ?? "");

/** Sheet list mirrors carry their own copy of name/description: keep them in step. */
function listPatchFor(actor, item) {
  const p = actor.system.props ?? {};
  const upd = {};
  for (const list of ["attack_list", "normal_spell_list", "skill_active_list", "skill_passive_list"]) {
    const row = p[list]?.[item.id];
    if (!row) continue;
    const d = item.system.props.description;
    for (const k of ["active_description", "attack_description", "spell_description", "passive_description"]) if (k in row && row[k] !== d) upd[`system.props.${list}.${item.id}.${k}`] = d;
  }
  return upd;
}

async function editActors(out) {
  for (const [id, props] of Object.entries(ACTOR_PROPS)) {
    const actor = game.actors.get(id);
    if (!actor) { out.push(`${id}: not found`); continue; }
    const p = actor.system.props ?? {};
    const upd = {};
    for (const [k, v] of Object.entries(props)) if (!same(p[k], v)) upd[`system.props.${k}`] = v;
    if (Object.keys(upd).length) { await actor.update(upd); out.push(`${actor.name}: ${Object.keys(upd).length} props`); }
  }
}

async function editScrapBar(out) {
  const scrap = game.actors.get(ID.scrap);
  const it = scrap?.items?.getName("Rebuilding");
  const row = it?.system?.props?.effect_table?.["0"];
  if (!row) { out.push("Iron Scrap Pile: Rebuilding not found"); return; }
  const want = String(Math.round(10000 * (SCRAP_MAX_HP - SCRAP_START_HP) / SCRAP_MAX_HP) / 100);
  if (row.gauge_regen_pct !== want) { await it.update({ "system.props.effect_table.0.gauge_regen_pct": want }); out.push(`Iron Scrap Pile: bar heals ${want}%`); }
}

async function editItems(out) {
  for (const e of ITEM_EDITS) {
    const actor = game.actors.get(e.actor);
    const it = actor?.items?.getName(e.name);
    if (!it) { out.push(`${actor?.name ?? e.actor}: ${e.name} not found`); continue; }
    const ip = it.system.props ?? {};
    const upd = {};
    for (const [k, v] of Object.entries(e.props)) if (!same(ip[k], v)) upd[`system.props.${k}`] = v;
    if (!Object.keys(upd).length) continue;
    await it.update(upd);
    const lp = listPatchFor(actor, it);
    if (Object.keys(lp).length) await actor.update(lp);
    out.push(`${actor.name}: ${e.name} (${Object.keys(upd).length})`);
  }
}

async function editEncounters(out) {
  const t = game.tables.get(ENCOUNTER_TABLE);
  if (!t) { out.push("Encounter table: not found"); return; }
  const upd = t.results.filter((r) => String(r.text ?? "").trim() === ROW_FROM).map((r) => ({ _id: r.id, text: ROW_TO }));
  if (upd.length) { await t.updateEmbeddedDocuments("TableResult", upd); out.push(`Encounter table: ${upd.length} row`); }
}

export async function migrate(game, log) {
  const out = [];
  await editActors(out);
  await editScrapBar(out);
  await editItems(out);
  await editEncounters(out);
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
