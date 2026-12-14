/**
 * Migration: 2026-12-14-hfa-chanter  (High Fantasy Atlas: Chanter complete)
 * ---------------------------------------------------------------------------
 * Plan page r1 + r2 approved 2026-12-14 (https://claude.ai/artifact/1dWGE3TV1qxq1CRroXEcSf). Book text untouched.
 *  - Magichant, every copy: an Active skill (Self, any range) whose chain is the verse — compose (Verse composer) →
 *    the volume's targets (Low: one creature; Medium: every ally, not you; High: every enemy) → MP / FP → sing
 *    (chanter/chanter-verse.js). Known keys and tones = the sheet's Chanter tab.
 *  - Sound Barrier: book rule (decision ch-barrier) — granted after a Medium / High verse; its always-on AE is switched
 *    off (Cradle loses the standing −5).
 *  - Theme Song: start / end tracked by the engine; its always-on +5 AE is switched off (the "Now Playing" AE carries
 *    Resistance + 5 extra damage while the song plays). A turn ending with no verse ends the song (this row).
 *  - Resonance / Vibrato / Power Chord / Siren's Song: implementation notes (the code lives in the verse + the ritual
 *    system's discipline table).
 *  - Cradle (Chanter 10): Magichant SL 3 (decision ch-cradle), keeping the sheet's keys and tones (Hope stays custom).
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-14-hfa-chanter";
export const description = "Chanter complete: Magichant verses (composer, 7 tones, volumes), Sound Barrier after Medium/High verses, Theme Song start/end, Resonance, Vibrato, Power Chord, Siren's Song; Cradle gets Magichant SL 3.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const CRADLE = "E5vtxJ5XReaej0U7";
const MAGICHANT = "334Ga6H8jZlUfVWZ";

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function upsertRows(item, field, keyField, rows, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => String(t[x]?.[keyField] ?? "").trim() === row[keyField]);
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}

export const MAGICHANT_ROWS = [
  // mc_hc (TFA Esper Hypercognition on verses, 2026-12-15-tfa-esper) is part of the chain, so a re-run of this
  // migration keeps it instead of reverting the chain the Esper migration extended.
  { effect_label: "mc_go", effect_kind: "chain", chain_steps: "mc_compose, mc_low, mc_med, mc_high, mc_hc, mc_mp, mc_fp, mc_sing" },
  { effect_label: "mc_compose", effect_kind: "chanter_compose" },
  { effect_label: "mc_low", effect_kind: "targeting", candidate_source: "combat", category: "creature", exclude_self: false, mode: "exact", count: "1",
    target_prompt: "Sing to", condition_formula: "VAR_MC_VOL == 1", on_condition_fail: "skip", auto_confirm_when_obvious: false },
  { effect_label: "mc_med", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_self: true, mode: "all", auto_target: "skip", allow_empty: true,
    target_filter: "CUR_HP > 0", condition_formula: "VAR_MC_VOL == 2", on_condition_fail: "skip" },
  { effect_label: "mc_high", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all", auto_target: "skip", allow_empty: true,
    target_filter: "CUR_HP > 0", condition_formula: "VAR_MC_VOL == 3", on_condition_fail: "skip" },
  { effect_label: "mc_hc", effect_kind: "chanter_hypercog" },
  { effect_label: "mc_mp", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "VAR_MC_MP", target_ref: "self",
    condition_formula: "VAR_MC_MP > 0", on_condition_fail: "skip", on_empty: "abort" },
  { effect_label: "mc_fp", effect_kind: "consume_resource", consume_resource: "fp", consume_amount: "VAR_MC_FP", target_ref: "self",
    condition_formula: "VAR_MC_FP > 0", on_condition_fail: "skip", on_empty: "abort" },
  { effect_label: "mc_sing", effect_kind: "chanter_sing" },
];
export const MAGICHANT_PROPS = {
  skill_type: "Active", skill_target: "Self", skill_range: "Any", cost: "Verse",
  pre_activate_effect_ref: "mc_go", on_activate_effect_ref: "mc_go",
  implementation_note: "Automated (chanter/chanter-verse.js): Sing a Verse opens the Verse composer (volume, key, tone). Keys and tones are the ones on the sheet's Chanter tab; learn new ones on the Songbook page (Party Menu → Class). One verse per turn. Medium = every ally (not you), High = every enemy, Low = one creature.",
};

export const SPEC = {
  "Magichant": { props: MAGICHANT_PROPS, effects: MAGICHANT_ROWS },
  "Theme Song": {
    props: { isReaction: true, implementation_note: "Automated: name it, pick its key and (optional) music on the Songbook page. Once per battle, after a verse in its key, you're asked to start it. While it plays (the Now Playing status): Resistance to the key's type, 5 extra damage of that type, half MP for verses in that key (you and allies who sing). It ends at the end of the conflict, if you fall, when you sing in another key, when a turn of yours ends with no verse, or when someone else starts theirs." },
    reactions: [{ reaction_effect_ref: "th_end", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self",
      condition_formula: "AE_COUNT_NOW_PLAYING > 0 && AE_COUNT_VERSE_SUNG == 0" }],
    effects: [{ effect_label: "th_end", effect_kind: "remove_ae", ae_template_ref: "Now Playing", count: "all", include_persistent: true, target_ref: "self" }],
    offAes: ["Theme Song"],
  },
  "Sound Barrier": {
    props: { implementation_note: "Automated: after you sing a Medium or High verse, physical damage you suffer is reduced by your Skill Level (before Affinities) until the start of your next turn." },
    offAes: ["Sound Barrier"],
  },
  "Resonance": { props: { implementation_note: "Automated: after a verse that affected an enemy, with an arcane weapon equipped, choose Rally (your allies deal SL extra damage to those enemies) or Echo (you recover SL MP each time one of them suffers damage), until the start of your next turn." } },
  "Vibrato": { props: { implementation_note: "Automated: after a Low or Medium verse you get a free attack with an equipped weapon; High Roll counts as 0 for its damage." } },
  "Power Chord": { props: { implementation_note: "Automated: the Verse composer's Power Chord switch (Medium / High): pay double MP or 1 Fabula Point. You and every ally: any doubles on an Accuracy Check is a critical (not a fumble) until the start of your next turn." } },
  "Siren's Song": { props: { implementation_note: "Automated: you can perform Ritualism Rituals (Begin Ritual, in and out of battle). Hearing-based illusions are a story tool." } },
};

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
      if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        // the always-on stand-ins: switched off (kept, not deleted)
        for (const nm of s.offAes ?? []) {
          const e = it.effects.find((x) => x.name === nm);
          if (e && (!e.disabled || e.transfer)) { await e.update({ disabled: true, transfer: false }); n++; }
        }
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  // Cradle: Magichant SL 3 (keys / tones already on her Chanter tab)
  const cradle = game.actors.get(CRADLE);
  const master = game.items.get(MAGICHANT) ?? game.items.find((i) => i.name === "Magichant" && i.type === "equippableItem");
  if (cradle && master && !cradle.items.some((i) => i.name === "Magichant")) {
    const d = master.toObject(); delete d._id;
    foundry.utils.setProperty(d, "system.props.level", 3);
    foundry.utils.setProperty(d, "_stats.duplicateSource", master.uuid);
    await cradle.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${cradle.name}: Magichant SL 3`);
  }
  for (const l of out) log(l);
  return out;
}
