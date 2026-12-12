/**
 * 2026-12-12 Iron Colossus tune (user playtest + runner sims, scratchpad fc-* batches).
 *
 *  Iron Scrap Pile  HP 1500 -> 1250, starts at 283 HP (playtest: the High Speed opener kept killing it at 263-273), the Reassemble bar heals the other 967 as it fills.
 *                   DEF 6 -> 18, MDEF 6 -> 18, every weapon efficiency 200% (weak to eight elements, immune to Poison + body/mind statuses).
 *                   Full focus + a lucky opener can destroy it before it stands up; otherwise it stands up hurt.
 *                   The Reassemble bar fills in 1 round (was 1.2), so the Colossus is up for round 2.
 *                   Its own sprite (Forge Beastiary/IronScrapPile_Battle.png), no dark tint.
 *  Iron Colossus    HP 900 -> 1350, DEF 16 -> 18, MDEF 8 -> 12, 2 turns per round.
 *                   Iron body, the pile's opposite: VU Ice / Bolt / Earth, RS Physical / Air / Dark / Fire / Light, IM Poison.
 *                   Weapon EF 200 Arcane / Heavy / Flail / Brawling, 50 Bow / Firearm / Dagger / Sword.
 *                   Auto Protect -> the normal Protect (its AI uses it: monster-reaction-autopilot.js).
 *                   Auto Protect is kept as a world Item (NPC Skill folder) for later monsters.
 *                   Siege Fist +9 / 138, Grinding Quake +7 / 108, Seismic Stomp +7 / 79 + Slow.
 *                   Riveted Plating (25% less damage) removed: the resistances do that job; fights stay 4-5 rounds.
 *  Dire Orc         War Howl damage 20 -> 33 (~40 to all).
 *  Dragon Guard     Halberd Sweep damage 36 -> 43 (~50, up to two).
 *  Encounter row    "Imp, Dragon Guard, Iron Scrap Pile, Dragon Guard, Imp" loses one Imp.
 *
 * World actors only (encounters spawn from them). Idempotent. Foundry V12.
 */

export const key = "2026-12-12-colossus-tune";
export const description = "Iron Colossus tune: Scrap Pile 1250 HP / 283 start / DEF 18 MDEF 18 / weapon EF 200, bar 1 round; Colossus 1350 HP, 2 turns, DEF 18 MDEF 12, resists most elements (VU Ice/Bolt/Earth), weapon EF 200/50, Protect instead of Auto Protect, no plating, heavier moves + Stomp Slow; War Howl, Halberd Sweep; Imp row trimmed.";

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
const SCRAP_START_HP = 283;
const SCRAP_MAX_HP = 1250;
const SCRAP_ART = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Beastiary/IronScrapPile_Battle.png";
const BAR_X = "10"; // 10 points = 1 round of the Cast X clock
const PROTECT_SRC = "MZXmnywINICmx7Ua";   // world Item "Protect" (Skill/Class Skill/Guardian)
const NPC_SKILL_FOLDER = "dDUDRyua0YhbSGGC"; // Skill/NPC Skill
const TRIGGER = J("P7eaFojxra2gTRTG", "Trigger");
const REBUILDING_DESC = `<ul><li><p>${TRIGGER}&nbsp;the conflict starts</p></li></ul><p>The pile starts at <strong>${SCRAP_START_HP}</strong> HP, and the Reassemble bar starts. It fills over 1 round and cannot be broken.</p><p>As the bar fills, the pile recovers HP. Left alone, it is at full HP when the bar is full.</p>`;
const AUTO_PROTECT_DESC = "<p>Attacks aimed at this creature's allies hit this creature instead.</p><p>Moves that hit everyone, or pick their targets at random, are not redirected.</p>";

const ACTOR_PROPS = {
  [ID.scrap]: {
    max_hp: String(SCRAP_MAX_HP), current_hp: String(SCRAP_START_HP),
    def_mod: "+12", mdef_mod: "+12", ...Object.fromEntries(WEAPON_EF.map((w) => [`${w}_ef`, "200"])),
    // A pile of iron: no blood, mind, breath or flesh. Poison damage does nothing.
    affinity_9: "IM",
    // its own art (was the Colossus's, tinted dark)
    sprite_battle: SCRAP_ART, sprite_standard: SCRAP_ART, img: SCRAP_ART, cut_in_critical: SCRAP_ART, cut_in_fumble: SCRAP_ART, cut_in_zero_power: SCRAP_ART,
    ...Object.fromEntries(["bleed", "blind", "dazed", "despair", "panic", "berserk", "fatigue", "hypothermia", "paralyzed", "petrify", "silence", "wither"].map((s) => [`condition_${s}`, "IM"])),
  },
  [ID.colossus]: {
    max_hp: "1350", current_hp: "1350", def_mod: "+12", mdef_mod: "+6", activation: "2",
    // affinity_1..9 = physical, air, bolt, dark, earth, fire, ice, light, poison
    affinity_1: "RS", affinity_2: "RS", affinity_3: "VU", affinity_4: "RS", affinity_5: "VU", affinity_6: "RS", affinity_7: "VU", affinity_8: "RS", affinity_9: "IM",
    arcane_ef: "200", heavy_ef: "200", flail_ef: "200", brawling_ef: "200",
    bow_ef: "50", firearm_ef: "50", dagger_ef: "50", sword_ef: "50",
  },
};

const ITEM_EDITS = [
  { actor: ID.colossus, name: "Siege Fist", props: { check_bonus: "9", damage_bonus: "138" } },
  { actor: ID.colossus, name: "Grinding Quake", props: { check_bonus: "7", damage_bonus: "108",
      description: `<p>Deal ${EARTH}&nbsp;damage to all enemies.</p>` } },
  { actor: ID.colossus, name: "Seismic Stomp", props: { check_bonus: "7", damage_bonus: "79",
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

/** The pile's own sprite on the actor and its token, no tint. */
async function scrapArt(out) {
  const a = game.actors.get(ID.scrap);
  if (!a) return;
  const upd = {};
  if (a.img !== SCRAP_ART) upd.img = SCRAP_ART;
  if (a.prototypeToken?.texture?.src !== SCRAP_ART) upd["prototypeToken.texture.src"] = SCRAP_ART;
  if (String(a.prototypeToken?.texture?.tint ?? "").toLowerCase() !== "#ffffff") upd["prototypeToken.texture.tint"] = "#ffffff";
  if (Object.keys(upd).length) { await a.update(upd); out.push("Iron Scrap Pile: own sprite"); }
}

async function editScrapBar(out) {
  const scrap = game.actors.get(ID.scrap);
  const it = scrap?.items?.getName("Rebuilding");
  const row = it?.system?.props?.effect_table?.["0"];
  if (!row) { out.push("Iron Scrap Pile: Rebuilding not found"); return; }
  const want = String(Math.round(10000 * (SCRAP_MAX_HP - SCRAP_START_HP) / SCRAP_MAX_HP) / 100);
  const upd = {};
  if (row.gauge_regen_pct !== want) upd["system.props.effect_table.0.gauge_regen_pct"] = want;
  if (String(row.gauge_x) !== BAR_X) upd["system.props.effect_table.0.gauge_x"] = BAR_X;
  if (it.system.props.description !== REBUILDING_DESC) upd["system.props.description"] = REBUILDING_DESC;
  if (!Object.keys(upd).length) return;
  await it.update(upd);
  const lp = listPatchFor(scrap, it);
  if (Object.keys(lp).length) await scrap.update(lp);
  out.push(`Iron Scrap Pile: bar heals ${want}%, fills in 1 round`);
}

/** Riveted Plating off the Colossus: its item, its sheet row and the damage-reduction AE the roster tune made. */
async function removePlating(out) {
  const actor = game.actors.get(ID.colossus);
  if (!actor) return;
  const aes = actor.effects.filter((e) => e.flags?.["fabula-ultima-companion"]?.fafnirRoster === "riveted" || e.name === "Riveted Plating");
  if (aes.length) await actor.deleteEmbeddedDocuments("ActiveEffect", aes.map((e) => e.id));
  const it = actor.items.getName("Riveted Plating");
  if (it) {
    const upd = {};
    for (const list of ["attack_list", "normal_spell_list", "skill_active_list", "skill_passive_list"]) {
      if (actor.system.props?.[list]?.[it.id]) upd[`system.props.${list}.-=${it.id}`] = null;
    }
    await actor.deleteEmbeddedDocuments("Item", [it.id]);
    if (Object.keys(upd).length) await actor.update(upd);
  }
  if (aes.length || it) out.push(`Iron Colossus: Riveted Plating removed (${aes.length} AE)`);
}

/** Auto Protect -> Protect on the Colossus; Auto Protect lives on as a world Item for later monsters. */
async function swapProtect(out) {
  const actor = game.actors.get(ID.colossus);
  if (!actor) return;
  const ap = actor.items.getName("Auto Protect");
  if (ap) {
    if (!game.items.some((i) => i.name === "Auto Protect" && i.type === ap.type)) {
      const data = ap.toObject();
      delete data._id;
      data.system.props.description = AUTO_PROTECT_DESC;
      if (game.folders.get(NPC_SKILL_FOLDER)) data.folder = NPC_SKILL_FOLDER;
      await Item.create(data);
      out.push("world Item: Auto Protect kept (NPC Skill)");
    }
    const upd = {};
    for (const list of ["attack_list", "normal_spell_list", "skill_active_list", "skill_passive_list"]) {
      if (actor.system.props?.[list]?.[ap.id]) upd[`system.props.${list}.-=${ap.id}`] = null;
    }
    await actor.deleteEmbeddedDocuments("Item", [ap.id]);
    if (Object.keys(upd).length) await actor.update(upd);
    out.push("Iron Colossus: Auto Protect removed");
  }
  if (!actor.items.some((i) => i.name === "Protect")) {
    const src = game.items.get(PROTECT_SRC);
    if (!src) { out.push("Protect source item not found"); return; }
    const data = src.toObject();
    delete data._id; delete data.folder; delete data.sort; delete data.ownership;
    const [it] = await actor.createEmbeddedDocuments("Item", [data]);
    const p = it.system.props;
    await actor.update({ [`system.props.skill_active_list.${it.id}`]: {
      name: it.name, id: "${item.id}", uuid: it.uuid, roll: "",
      active_target: p.skill_target, active_cost: p.cost, active_duration: p.duration, active_description: p.description,
    } });
    out.push("Iron Colossus: Protect added");
  }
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
  await scrapArt(out);
  await editScrapBar(out);
  await swapProtect(out);
  await removePlating(out);
  await editItems(out);
  await editEncounters(out);
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
