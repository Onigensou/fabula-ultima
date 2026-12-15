/**
 * Migration: 2026-12-15-necromancer  (Halloween bonus class: Necromancer completed)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-15 (user: Necromancer plan page r1–r3 approved, "yes approved on Children of the Grave":
 * https://claude.ai/artifact/FPmdMCfy2oSGA2Yoo1pFSX). Book text is untouched; only rows, AEs, props, flags and
 * implementation_note are written. Every copy (world, class sheets, actors, unlinked tokens), by name.
 *  - For Whom the Bell Tolls: the two-option menu becomes ONE yes/no prompt, because the target's statuses decide the
 *    option: a status on it → "+N damage" (the exact number on the prompt, reaction_offer_label); none → Shaken.
 *  - Drain Spirit / Drain Vigor: recover half the MP / HP lost, all of it with Harvester of Sorrow. Drain Vigor gets
 *    the drain row it never had. Drain Spirit is tagged "drainspirit" (Harvester's MP loss bonus reads the tag).
 *  - Harvester of Sorrow: Drain Spirit drains +5 MP at level 20, +10 at level 40 (an outgoing damage add).
 *  - Pulse of the Maggots: a transfer AE whose affinity locks (aeAffinityLock, conditionalChangeGate) hold while the
 *    bearer has 1+ Grave Point: dark + poison IM, physical RS, light VU, beating every other affinity change.
 *  - Rondo of Nightmare: the dark retype is locked (lock_element): later element changes are skipped.
 *  - Fear Is the Key: its Grave Point respects the Beyond the Realms of Death cap (SL + 1) even before the seed.
 *  - Birth of the Cruel: the Minion goes to the caster's own actor folder (summon_folder blank), not "Blue's PC".
 *  - Children of the Grave: transfer AE "Speaks with the Dead" (grants the Undead language) + the companion skill
 *    "Children of the Grave: Speak with the Dead" (free action, one undead, once per scene: necromancer/necro-speak.js),
 *    granted with the skill (companion_skills) and given now to everyone who has Children of the Grave.
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-15-necromancer";
export const description = "Necromancer completed: Bell Tolls single prompt, Drain Spirit/Vigor drain + Harvester of Sorrow, Pulse of the Maggots affinity lock, Rondo element lock, Fear Is the Key cap, Birth of the Cruel folder, Children of the Grave (Undead language + Speak with the Dead).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && !i.flags?.[M]?.coreAction);
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const liveKeys = (t) => Object.keys(t ?? {}).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
function upsertRows(item, field, keyField, rows, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = liveKeys(t);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => String(t[x]?.[keyField] ?? "").trim() === row[keyField]);
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

// ── For Whom the Bell Tolls ─────────────────────────────────────────────────
const BELL_GATE = "ACTION_IS_SPELL == 1 && SINGLE_TARGET_ATTACK && AE_CHARGES_GRAVE_POINTS >= 1";
const bellRow = (ref, gate, label) => ({ reaction_effect_ref: ref, reaction_trigger: "creature_will_deal_damage", reaction_source: "self",
  reaction_passive_mode: "ask", reaction_action_target: "enemy", condition_formula: `${BELL_GATE} && ${gate}`, reaction_offer_label: label });
export const BELL_REACTIONS = [
  bellRow("fwtbt_dmg_opt", "TARGET_STATUS_COUNT >= 1", "Spend 1 Grave Point: +{{SL * 2 + TARGET_STATUS_COUNT}} damage"),
  bellRow("fwtbt_shaken_opt", "TARGET_STATUS_COUNT == 0", "Spend 1 Grave Point: Shaken"),
];
/** The old menu row (fwtbt_offer) becomes the damage row, so no stale menu prompt is left beside the new two. */
async function bellRetarget(it) {
  const t = it.system?.props?.reaction_config_table ?? {};
  const live = liveKeys(t);
  if (live.some((k) => t[k].reaction_effect_ref === "fwtbt_dmg_opt")) return 0;
  const k = live.find((x) => t[x].reaction_effect_ref === "fwtbt_offer");
  if (k == null) return 0;
  await it.update({ [`system.props.reaction_config_table.${k}.reaction_effect_ref`]: "fwtbt_dmg_opt" });
  return 1;
}

// ── Drain Spirit / Drain Vigor / Harvester of Sorrow ───────────────────────
export const DRAIN_SPIRIT_AMOUNT = "floor(MP_DEALT / (2 - HAS_SKILL_HARVESTER_OF_SORROW))";
export const DRAIN_VIGOR_AMOUNT = "floor(HP_DEALT / (2 - HAS_SKILL_HARVESTER_OF_SORROW))";
const drainRows = (res, amount) => [
  { effect_label: "drain_recover", effect_kind: "grant", grant_resource: res, grant_amount: amount, target_ref: "ds_self" },
  { effect_label: "ds_self", effect_kind: "targeting", category: "", auto_confirm_when_obvious: true, skip_when_passive: true, iteration_mode: "together",
    candidate_source: "self", mode: "exact", count: 1 },
];
const drainProps = (res, amount) => ({ post_damage_effect_ref: "drain_recover", recipe: "drain", recipe_resource: res, recipe_amount: amount, recipe_target: "self" });
function addTag(tag) {
  return (it, upd) => {
    const tags = String(it.system?.props?.skill_tags ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (!tags.map((s) => s.toLowerCase()).includes(tag)) upd["system.props.skill_tags"] = [...tags, tag].join(", ");
  };
}

// ── Pulse of the Maggots ────────────────────────────────────────────────────
const lock = (slot, grade) => ({ key: `affinity_${slot}`, mode: 5, value: `aeAffinityLock("grave>=1", "${grade}")`, priority: 95 });
export const PULSE_AE = { name: "Pulse of the Maggots", transfer: true,
  changes: [lock(4, "IM"), lock(9, "IM"), lock(1, "RS"), lock(8, "VU")],
  flags: { [M]: { hidden: true, category: "marker" } } };

// ── Children of the Grave ───────────────────────────────────────────────────
export const SPEAK_ID = "NecroSpeakDead01";
export const SPEAK_NAME = "Children of the Grave: Speak with the Dead";
export const SPEAKS_AE = { name: "Speaks with the Dead", transfer: true, changes: [],
  flags: { [M]: { grantsLanguages: ["Undead"], hidden: true, category: "marker" } } };
export const SPEAK_PROPS = {
  name: SPEAK_NAME, class: "Necromancer", skill_type: "Active", cost: "", duration: "", level: 1, max_level: 1, isHeroic: false, heroic_requirement: "",
  skill_target: "One creature", target_eligibility: "SPECIES_IS_UNDEAD == 1", skill_free_action: true, skill_skip_action_card: false,
  availability_formula: "AE_COUNT_SPOKE_WITH_THE_DEAD == 0", availability_reason: "You already asked an undead a question this scene",
  on_activate_effect_ref: "cg_speak", animation_script: "", skill_animation_mode: "", animation_preload_urls: "",
  description: "<p>Ask an undead creature a single question. They are compelled to answer truthfully. <strong>Free</strong>, once per scene.</p>",
  implementation_note: "Automated: pick an undead. A question box opens for you; the GM answers in the undead's own voice. Once per scene (a battle counts as its own scene). Outside battle, use the button on the Party Menu's Languages block.",
};
export const SPEAK_EFFECTS = [{ effect_label: "cg_speak", effect_kind: "speak_with_dead", target_ref: "action_targets" }];

export const SPEC = {
  "For Whom the Bell Tolls": {
    props: { isReaction: true, implementation_note: "Automated: when your spell is about to damage only one creature and you have a Grave Point, you're asked once. If the creature has a status effect: extra damage, the exact amount on the prompt. If it has none: it becomes Shaken." },
    pre: bellRetarget, reactions: BELL_REACTIONS,
  },
  "Drain Spirit": {
    props: { ...drainProps("mp", DRAIN_SPIRIT_AMOUNT), implementation_note: "Automated: you recover half the MP the target loses (all of it with Harvester of Sorrow)." },
    effects: drainRows("mp", DRAIN_SPIRIT_AMOUNT), patch: addTag("drainspirit"),
  },
  "Drain Vigor": {
    props: { ...drainProps("hp", DRAIN_VIGOR_AMOUNT), implementation_note: "Automated: you recover half the HP the target loses (all of it with Harvester of Sorrow)." },
    effects: drainRows("hp", DRAIN_VIGOR_AMOUNT),
  },
  "Harvester of Sorrow": {
    props: { isReaction: true, implementation_note: "Automated: Drain Spirit and Drain Vigor recover the full amount lost. Drain Spirit drains 5 more MP from level 20, 10 more from level 40." },
    reactions: [{ reaction_effect_ref: "hos_mp", reaction_trigger: "creature_will_deal_damage", reaction_source: "self", reaction_passive_mode: "force",
      condition_formula: "SKILL_HAS_TAG_DRAINSPIRIT == 1 && CHAR_LEVEL >= 20" }],
    effects: [{ effect_label: "hos_mp", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing",
      damage_amount: "5 + 5 * (CHAR_LEVEL >= 40)", target_ref: "trigger_subject" }],
  },
  "Pulse of the Maggots": {
    props: { implementation_note: "Automated: while you have at least 1 Grave Point you are Immune to dark and poison, Resistant to physical and Vulnerable to light, and nothing can change these four." },
    aes: [PULSE_AE],
  },
  "Rondo of Nightmare": {
    effects: [{ effect_label: "rondo_dark", effect_kind: "change_damage_element", change_element: "dark", lock_element: true, lock_label: "Rondo" }],
  },
  "Fear Is the Key": {
    props: { implementation_note: "Automated: after your action makes enemies lose HP, if one of them is Shaken or Weak: +1 Grave Point (up to your Beyond the Realms of Death limit) and you recover SL × 2 HP and MP. Needs Beyond the Realms of Death." },
    effects: [{ effect_label: "fk_gp", effect_kind: "apply_ae", ae_template_ref: "Grave Points", target_ref: "fk_self", ae_duplicate_mode: "add_charges",
      ae_initial_charges: "1", ae_initial_charges_max: "SL_BEYOND_THE_REALMS_OF_DEATH + 1" }],
  },
  "Birth of the Cruel": {
    effects: [{ effect_label: "botc_summon", summon_folder: "" }],
  },
  "Children of the Grave": {
    props: { companion_skills: SPEAK_NAME, implementation_note: "Automated: you understand Undead (Party Menu, Languages). Once per scene you may ask an undead one question: in battle with the free skill Speak with the Dead, outside battle with the Party Menu button. The GM answers in the undead's voice." },
    aes: [SPEAKS_AE],
  },
};

async function authorSpeak(out) {
  let world = game.items.get(SPEAK_ID) ?? game.items.find((i) => i.name === SPEAK_NAME && !i.parent);
  if (!world) {
    const tpl = game.items.get("OksWc0PJglEi3ZgZ") ?? game.items.find((i) => i.name === "Birth of the Cruel: Dismiss" && !i.parent);
    if (!tpl) { out.push("! no Birth of the Cruel: Dismiss to build Speak with the Dead on"); return null; }
    const img = game.items.find((i) => i.name === "Children of the Grave" && !i.parent)?.img ?? tpl.img;
    const d = tpl.toObject();
    d._id = SPEAK_ID; d.name = SPEAK_NAME; d.img = img; d.effects = [];
    d.system.uniqueId = "";
    const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));
    d.system.props = { ...d.system.props, ...SPEAK_PROPS, effect_table: table(SPEAK_EFFECTS), reaction_config_table: {}, uuid: `Item.${SPEAK_ID}`, id: SPEAK_ID, img };
    if (d.flags?.[M]) { delete d.flags[M].moveEngine; delete d.flags[M].animSolo; }
    [world] = await Item.createDocuments([d], { keepId: true });
    out.push(`+ world item ${SPEAK_NAME} (${SPEAK_ID})`);
  }
  // everyone who has Children of the Grave gets the companion (the class sheet too: level-up copies from it)
  for (const a of game.actors) {
    const cg = a.items.find((i) => i.name === "Children of the Grave");
    if (!cg || a.items.find((i) => i.name === SPEAK_NAME)) continue;
    const d = world.toObject(); delete d._id;
    d.system.props = { ...d.system.props, class: cg.system?.props?.class || "Necromancer" };
    await a.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${a.name}: ${SPEAK_NAME}`);
  }
  for (const it of copies(SPEAK_NAME)) {
    const upd = {};
    for (const k of ["skill_target", "target_eligibility", "skill_free_action", "availability_formula", "availability_reason", "on_activate_effect_ref", "implementation_note"]) {
      if (!same(it.system?.props?.[k], SPEAK_PROPS[k])) upd[`system.props.${k}`] = SPEAK_PROPS[k];
    }
    upsertRows(it, "effect_table", "effect_label", SPEAK_EFFECTS, upd);
    if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} change(s)`); }
  }
  return world;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      try {
        const pre = s.pre ? await s.pre(it) : 0;
        const upd = {};
        for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
        if (s.patch) s.patch(it, upd);
        if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
        if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        n += pre;
        if (s.aes) n += await syncAes(it, s.aes);
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await authorSpeak(out); } catch (e) { out.push(`! Speak with the Dead: ${e.message}`); }
  for (const l of out) log(l);
  return { applied: true, summary: out.length ? out.join(" | ") : "= already in place" };
}
