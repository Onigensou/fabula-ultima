/**
 * Migration: 2026-12-04-deva-pressure  (Deva pressure tuning, user design 2026-12-04)
 * ---------------------------------------------------------------------------
 * Playtest 12-04: "a real fight, pacing + length + HP 1550 stay, more pressure on the party".
 *
 * 1. Guard rounds harden her: every attack aimed at her in a Guard round adds +1 Defense (Strike) or
 *    +1 Magic Defense (Magic) until the round ends, max +4 each (user pick). Built as 4 hidden tier AEs per
 *    side on Celestial Discipline ("Strike Guard 1..4" / "Magic Guard 1..4", tag deva_guard), applied
 *    highest-first so one attack adds exactly one tier. deva_guard is cleared at every Guard and Offense
 *    round start, so each Guard round begins at her normal DEF/MDEF. The stack rule itself is unchanged.
 * 2. Guard moves +25%: Vajra Fist / Mudra Lance damage 56 → 72, Double Slap 40 → 52. Missile Fist unchanged.
 * 3. Rahu's Eclipse: MP loss 40% → 50% of current MP (the Dark damage stays 40% of the MP lost).
 * 4. Fists of Focus = the Focus finisher: the MP drain rider is gone; damage 22 → 8 plus
 *    【75% of the target's missing MP】 per target (creature_will_deal_damage → adjust_damage outgoing add).
 * 5. Fists of Fury = the Fury finisher: Chain (12) gone, one target, damage 46 → 93 (~100 with the roll),
 *    Crush + Execute, players only (no summons / guests), AI focus lowest_hp_pct (new deterministic mode).
 * 6. Base Defense / Magic Defense 12 → 10 (def_mod / mdef_mod "+2" → "+0" on her d10 dice), to pay back the
 *    Guard-round tiers so the fight keeps its length (user 2026-12-04).
 * 7. Kala Strike: on hit also inflicts Bleed (pushes back on healing, user 2026-12-04).
 * Every copy (world actors, unlinked tokens). Idempotent.
 */
export const key = "2026-12-04-deva-pressure";
export const description = "Deva pressure: Guard-round stack DEF/MDEF (+1 each, max 4), Guard moves +25%, Rahu 50%, Fists of Focus missing-MP finisher, Fists of Fury single-target Crush/Execute finisher.";

const M = "fabula-ultima-companion";
const DEVA = "amxILxU7mqQ0jKhZ";
const DISC = "DvDisciplineP001", VAJRA = "DvVajraFist00001", LANCE = "DvMudraLance0001", SLAP = "DvDoubleSlap0001";
const RAHU = "DvRahuEclipse001", FOCUS = "DvFistsOfFocus01", FURY = "DvFistsOfFury001";

const link = (uuid, label) => `<a class="content-link" data-uuid="${uuid}" data-id="${uuid.split(".").pop()}" data-type="${uuid.split(".")[0] === "Item" ? "Item" : "JournalEntry"}" data-tooltip="${uuid.split(".")[0] === "Item" ? "Item" : "Journal Entry"}"><strong>${label}</strong></a>`;
const LIGHT = link("Item.IQaK3IzvfFp4I1xB", "Light"), DARK = link("Item.vKU8UYT6DBhgOjtE", "Dark");
const CRUSH = link("JournalEntry.U76k25jMlkIFIVB9", "Crush"), EXECUTE = link("JournalEntry.KHCaZjNmClkp7yfM", "Execute");

const GUARD_LINE = "<p>In a Guard round, each attack aimed at her raises the defense it checked by 1 until the round ends. Max +4 each.</p>";
const FURY_TEXT = `<ul><li><p>${CRUSH}</p></li><li><p>${EXECUTE}</p></li></ul>` +
  `<p>A storm of fists crashes down on one foe. Deals ${LIGHT}&nbsp;damage to the player with the lowest HP %.</p><p>Fury form.</p>`;
const FOCUS_TEXT = `<p>A wall of dark fists slams across the whole field. Deals ${DARK}&nbsp;damage to all enemies.</p>` +
  `<p>Each target takes extra damage equal to 【75% of its missing MP】.</p><p>Focus form.</p>`;
const KALA = "DvKalaStrike0001";
const BLEED = link("JournalEntry.GePNxftPupElcCWp", "Bleed");
const KALA_OLD = "<strong>Curse</strong></a>. Focus form.";
const KALA_NEW = `<strong>Curse</strong></a> and ${BLEED}. Focus form.`;
const PLAYERS_ONLY ="IS_SUMMON == 0 && IS_GUEST == 0";
const FOCUS_GAP = "floor((TARGET_MAX_MP - TARGET_CURRENT_MP) * 0.75)";

// ── 1. tier AEs + rows on Celestial Discipline ─────────────────────────────
const tierAe = (side, n) => ({
  _id: `DvAe${side === "strike" ? "SGd" : "MGd"}${n}00000000`.slice(0, 16),
  name: `${side === "strike" ? "Strike" : "Magic"} Guard ${n}`, img: null, transfer: false, disabled: false,
  changes: [{ key: side === "strike" ? "defense" : "magic_defense", mode: 2, value: "1", priority: 20 }],
  statuses: [], description: `<p>Her ${side === "strike" ? "Defense" : "Magic Defense"} is 1 higher this round.</p>`,
  duration: {}, origin: `Actor.${DEVA}.Item.${DISC}`, system: { tags: ["deva_guard"] },
  flags: { [M]: { crossScene: false, charges: 1, lifetimeMode: "persistent_counter", hidden: true } },
  type: "base", tint: "#ffffff", sort: 0,
});
const TIERS = [...[1, 2, 3, 4].map((n) => tierAe("strike", n)), ...[1, 2, 3, 4].map((n) => tierAe("magic", n))];
// highest tier first: each row needs the tier below it, so one chain run adds exactly one tier
const tierRows = (side) => {
  const S = side === "strike" ? "STRIKE" : "MAGIC", N = side === "strike" ? "Strike" : "Magic", p = side === "strike" ? "sg" : "mg";
  const rows = [];
  for (const n of [4, 3, 2, 1]) {
    const below = n > 1 ? ` && AE_COUNT_${S}_GUARD_${n - 1} > 0` : "";
    rows.push({ $deleted: false, effect_kind: "apply_ae", effect_label: `${p}_${n}`, ae_template_ref: `${N} Guard ${n}`, target_ref: "self",
      ae_duplicate_mode: "skip", on_condition_fail: "skip",
      condition_formula: `AE_COUNT_GUARD_ROUND > 0 && AE_COUNT_${S}_GUARD_${n} == 0${below}` });
  }
  return rows;
};
const DISC_ROWS = [
  { $deleted: false, effect_kind: "chain", effect_label: "st_strike_do", chain_steps: "st_strike,sg_4,sg_3,sg_2,sg_1" },
  { $deleted: false, effect_kind: "chain", effect_label: "st_magic_do", chain_steps: "st_magic,mg_4,mg_3,mg_2,mg_1" },
  ...tierRows("strike"), ...tierRows("magic"),
];

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const byLabel = (tbl, label) => Object.entries(tbl ?? {}).find(([, r]) => r && r.$deleted !== true && r.effect_label === label);
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const itemOf = (id, name) => a.items.get(id) ?? a.items.find((i) => i.name === name);

    // 1. Celestial Discipline: tier AEs, chain rows, stack reactions → chains, text line
    const disc = itemOf(DISC, "Celestial Discipline");
    if (disc) {
      const have = new Set(disc.effects.map((e) => e.name));
      const add = TIERS.filter((t) => !have.has(t.name)).map((t) => ({ ...t, origin: disc.uuid }));
      if (add.length) { await disc.createEmbeddedDocuments("ActiveEffect", add, { keepId: !a.isToken }); out.push(`+ ${tag(a)} / Celestial Discipline: ${add.length} Guard tier AEs`); }
      const P = disc.system?.props ?? {}, upd = {}; let k = nextKey(P.effect_table);
      for (const r of DISC_ROWS) if (!byLabel(P.effect_table, r.effect_label)) upd[`system.props.effect_table.${k++}`] = r;
      for (const [rk, r] of Object.entries(P.reaction_config_table ?? {})) {
        if (!r || r.$deleted) continue;
        if (r.reaction_effect_ref === "st_strike") upd[`system.props.reaction_config_table.${rk}.reaction_effect_ref`] = "st_strike_do";
        if (r.reaction_effect_ref === "st_magic") upd[`system.props.reaction_config_table.${rk}.reaction_effect_ref`] = "st_magic_do";
      }
      const d = String(P.description ?? "");
      const PROV = "<p>She cannot be ";
      if (!d.includes(GUARD_LINE) && d.includes(PROV)) upd["system.props.description"] = d.replace(PROV, GUARD_LINE + PROV);
      if (Object.keys(upd).length) { await disc.update(upd); out.push(`~ ${tag(a)} / Celestial Discipline: ${Object.keys(upd).length} field(s)`); }
      const pe = a.system?.props?.skill_passive_list?.[disc.id];
      if (pe && !String(pe.passive_description ?? "").includes(GUARD_LINE) && String(pe.passive_description ?? "").includes(PROV)) {
        await a.update({ [`system.props.skill_passive_list.${disc.id}.passive_description`]: String(pe.passive_description).replace(PROV, GUARD_LINE + PROV) });
        out.push(`~ ${tag(a)}: sheet entry Celestial Discipline text`);
      }
    }

    // 2. Guard moves +25%
    for (const [id, name, from, to] of [[VAJRA, "Vajra Fist", 56, 72], [LANCE, "Mudra Lance", 56, 72], [SLAP, "Double Slap", 40, 52]]) {
      const it = itemOf(id, name); if (!it) continue;
      const cur = String(it.system?.props?.damage_bonus ?? "");
      if (cur === String(from)) { await it.update({ "system.props.damage_bonus": String(to) }); out.push(`~ ${tag(a)} / ${name}: damage ${from} → ${to}`); }
      else if (cur !== String(to)) out.push(`= ${tag(a)} / ${name}: damage ${cur} is not the expected ${from} — left`);
    }

    // 3. Rahu's Eclipse 40% → 50% MP loss
    const rahu = itemOf(RAHU, "Rahu's Eclipse");
    if (rahu) {
      const P = rahu.system?.props ?? {}, upd = {};
      const hp = byLabel(P.effect_table, "re_hp"), mp = byLabel(P.effect_table, "re_mp");
      if (hp && hp[1].damage_amount === "floor(floor(CUR_MP * 0.4) * 0.4)") upd[`system.props.effect_table.${hp[0]}.damage_amount`] = "floor(floor(CUR_MP * 0.5) * 0.4)";
      if (mp && mp[1].damage_amount === "floor(CUR_MP * 0.4)") upd[`system.props.effect_table.${mp[0]}.damage_amount`] = "floor(CUR_MP * 0.5)";
      const OLD = "loses 40% of its current MP", NEW = "loses 50% of its current MP";
      if (String(P.description ?? "").includes(OLD)) upd["system.props.description"] = String(P.description).replace(OLD, NEW);
      if (Object.keys(upd).length) { await rahu.update(upd); out.push(`~ ${tag(a)} / Rahu's Eclipse: 50% MP`); }
      const se = a.system?.props?.skill_active_list?.[rahu.id];
      if (se && String(se.active_description ?? "").includes(OLD)) { await a.update({ [`system.props.skill_active_list.${rahu.id}.active_description`]: String(se.active_description).replace(OLD, NEW) }); out.push(`~ ${tag(a)}: sheet entry Rahu's Eclipse text`); }
    }

    // 4. Fists of Focus: missing-MP finisher
    const focus = itemOf(FOCUS, "Fists of Focus");
    if (focus) {
      const P = focus.system?.props ?? {}, upd = {};
      if (String(P.damage_bonus) === "22") upd["system.props.damage_bonus"] = "8";
      const drain = byLabel(P.effect_table, "fo_drain"); if (drain) upd[`system.props.effect_table.${drain[0]}.$deleted`] = true;
      if (!byLabel(P.effect_table, "fo_gap")) upd[`system.props.effect_table.${nextKey(P.effect_table)}`] =
        { $deleted: false, effect_kind: "adjust_damage", effect_label: "fo_gap", damage_stage: "outgoing", damage_operation: "add", damage_amount: FOCUS_GAP };
      let hasGap = false;
      for (const [rk, r] of Object.entries(P.reaction_config_table ?? {})) {
        if (!r || r.$deleted) continue;
        if (r.reaction_effect_ref === "fo_drain") upd[`system.props.reaction_config_table.${rk}.$deleted`] = true;
        if (r.reaction_effect_ref === "fo_gap") hasGap = true;
      }
      if (!hasGap) upd[`system.props.reaction_config_table.${nextKey(P.reaction_config_table)}`] = { $deleted: false, reaction_trigger: "creature_will_deal_damage",
        reaction_source: "self", reaction_isPassive: true, reaction_passive_mode: "force", reaction_effect_ref: "fo_gap",
        reaction_cause_filter: "", reaction_resource_filter: "", reaction_source_skill: "Fists of Focus" };
      if (P.description !== FOCUS_TEXT) upd["system.props.description"] = FOCUS_TEXT;
      if (Object.keys(upd).length) { await focus.update(upd); out.push(`~ ${tag(a)} / Fists of Focus: ${Object.keys(upd).map((x) => x.replace("system.props.", "")).join(", ")}`); }
      for (const list of ["attack_list", "skill_active_list"]) {
        const e = a.system?.props?.[list]?.[focus.id]; if (!e) continue;
        const field = list === "attack_list" ? "attack_description" : "active_description";
        if (e[field] !== FOCUS_TEXT) { await a.update({ [`system.props.${list}.${focus.id}.${field}`]: FOCUS_TEXT }); out.push(`~ ${tag(a)}: ${list} Fists of Focus text`); }
      }
    }

    // 5. Fists of Fury: single-target Crush / Execute finisher, players only, lowest HP %
    const fury = itemOf(FURY, "Fists of Fury");
    if (fury) {
      const P = fury.system?.props ?? {}, upd = {};
      if (String(P.damage_bonus) === "46") upd["system.props.damage_bonus"] = "93";
      if (P.action_keywords !== "crush, execute") upd["system.props.action_keywords"] = "crush, execute";
      if (P.skill_target !== "One Creature") upd["system.props.skill_target"] = "One Creature";
      if (P.target_eligibility !== PLAYERS_ONLY) upd["system.props.target_eligibility"] = PLAYERS_ONLY;
      if (P.description !== FURY_TEXT) upd["system.props.description"] = FURY_TEXT;
      if (Object.keys(upd).length) { await fury.update(upd); out.push(`~ ${tag(a)} / Fists of Fury: ${Object.keys(upd).map((x) => x.replace("system.props.", "")).join(", ")}`); }
      for (const list of ["attack_list", "skill_active_list"]) {
        const e = a.system?.props?.[list]?.[fury.id]; if (!e) continue;
        const field = list === "attack_list" ? "attack_description" : "active_description", u = {};
        if (e[field] !== FURY_TEXT) u[`system.props.${list}.${fury.id}.${field}`] = FURY_TEXT;
        if (e.active_target !== "One Creature") u[`system.props.${list}.${fury.id}.active_target`] = "One Creature";
        if (Object.keys(u).length) { await a.update(u); out.push(`~ ${tag(a)}: ${list} Fists of Fury entry`); }
      }
    }
    // 6. base DEF / MDEF 12 → 10
    {
      const P = a.system?.props ?? {}, upd = {};
      if (String(P.def_mod) === "+2") { upd["system.props.def_mod"] = "+0"; upd["system.props.defense"] = 10; }
      if (String(P.mdef_mod) === "+2") { upd["system.props.mdef_mod"] = "+0"; upd["system.props.magic_defense"] = 10; }
      if (Object.keys(upd).length) { await a.update(upd); out.push(`~ ${tag(a)}: base DEF/MDEF → 10`); }
    }

    // 7. Kala Strike: Bleed on hit
    const kala = itemOf(KALA, "Kala Strike");
    if (kala) {
      const P = kala.system?.props ?? {}, upd = {};
      if (!byLabel(P.effect_table, "ks_bleed")) upd[`system.props.effect_table.${nextKey(P.effect_table)}`] =
        { $deleted: false, effect_kind: "apply_ae", effect_label: "ks_bleed", ae_template_ref: "Bleed", target_ref: "trigger_subject", ae_duplicate_mode: "replace" };
      const wipe = byLabel(P.effect_table, "ks_wipe");
      if (wipe && !String(wipe[1].chain_steps).includes("ks_bleed")) upd[`system.props.effect_table.${wipe[0]}.chain_steps`] = `${wipe[1].chain_steps},ks_bleed`;
      const fix = (s) => String(s ?? "").includes(KALA_OLD) && !String(s).includes(BLEED) ? String(s).replace(KALA_OLD, KALA_NEW) : null;
      const d = fix(P.description); if (d) upd["system.props.description"] = d;
      if (Object.keys(upd).length) { await kala.update(upd); out.push(`~ ${tag(a)} / Kala Strike: Bleed on hit`); }
      const e = a.system?.props?.attack_list?.[kala.id]; const ed = e ? fix(e.attack_description) : null;
      if (ed) { await a.update({ [`system.props.attack_list.${kala.id}.attack_description`]: ed }); out.push(`~ ${tag(a)}: sheet entry Kala Strike text`); }
    }

    const pt = a.system?.props?.action_pattern_table ?? {};
    for (const [rk, r] of Object.entries(pt)) {
      if (r && !r.$deleted && r.action_pattern_name === "Fists of Fury" && r.action_pattern_target_focus !== "lowest_hp_pct") {
        await a.update({ [`system.props.action_pattern_table.${rk}.action_pattern_target_focus`]: "lowest_hp_pct" });
        out.push(`~ ${tag(a)}: AI Fists of Fury → Lowest HP %`);
      }
    }
  }
  if (!out.length) out.push("= Deva pressure tuning already applied (or no Deva in the world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
