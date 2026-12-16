/**
 * Migration: 2026-12-16-dl-monk  (The Low Fantasy Atlas class: Monk, automated)
 * ---------------------------------------------------------------------------
 * Plan page (Dark/Low atlas classes) r1-r2, every Monk skill + decision approved. Book text untouched; the beads, the
 * Clarity loadout and the effects are code (scripts/monk/*): these rows only call it.
 *  - Soul Beads (NEW, decision mk-text): the class rule as a passive, granted with any Monk skill (companion_skills on all
 *    seven) and put on the Monk class sheet. It carries the bead tick (turn_start) and the loadout lock (turn_end).
 *  - Soul Renewal / Spirit Shot: Active actions. pre_activate opens the Bead panel (monk_split), on_activate spends the beads,
 *    pays 2 MP a bead, plays the take, heals / deals the damage.
 *  - Spiritual Fortress: a reaction when an enemy's action targets you or an ally (card reaction, ask): the Bead panel
 *    splits beads among up to 3 of the targets; each bead cuts SL × 2 damage before affinities.
 *  - Beaded Weapon (Heroic): an Active action, greyed until the bead string is full (availability_formula), then the
 *    weapon pick, the bead lock take and a free Attack.
 *  - Clarity / Resonant Clarity / Crystal Clear: notes (their logic is the bead sync in scripts/monk/monk-passives.js).
 * The approved takes ride flags.animSolo { family: "monk" } (scripts/monk/monk-anim.js), no animation_script.
 * Creates one world item (Soul Beads, fixed id) and its copies on the Monk sheet / holders; updates only otherwise. Idempotent.
 */
export const key = "2026-12-16-dl-monk";
export const description = "Monk automated: Soul Beads passive (new) + Bead panel actions (Soul Renewal, Spirit Shot, Beaded Weapon), Spiritual Fortress reaction, Clarity / Resonant Clarity / Crystal Clear notes, approved takes.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
const MONK_SHEET = "jMfWQJznfTBPUATv";
export const BEADS_ID = "MonkSoulBeads001";
export const BEADS_NAME = "Soul Beads";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const BEADS_IMG = FORGE + ["Skill Icon", "FFXIVIcons Battle(PvE)", "07_MNK", "anatman.png"].map(encodeURIComponent).join("/");

/** Every copy of a Monk skill (world, actors, unlinked tokens). "Clarity" only where the class is Monk (the Clarity status shares the name). */
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && /monk/i.test(String(i.system?.props?.class ?? "")));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function upsertRows(item, field, rows, upd, keyOf) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => keyOf(t[x]) === keyOf(row));
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRefTrigger = (r) => `${r?.reaction_effect_ref ?? ""}|${r?.reaction_trigger ?? ""}`;
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.reactions) upsertRows(it, "reaction_config_table", s.reactions, upd, byRefTrigger);
    if (s.effects) upsertRows(it, "effect_table", s.effects, upd, byLabel);
    if (s.move) { const want = { family: "monk", move: s.move, turn: "none" }; if (!same(it.flags?.[M]?.animSolo, want)) upd[`flags.${M}.animSolo`] = want; }
    try {
      const n = Object.keys(upd).length;
      if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

// ── the shared bead chain (Soul Renewal / Spirit Shot / Beaded Weapon) ─────────
const chain = (mode, extra = []) => [
  { effect_label: "mk_go", effect_kind: "chain", chain_steps: ["mk_split", "mk_pay", ...(mode === "beaded" ? [] : ["mk_mp"]), "mk_anim", "mk_resolve", ...extra].join(", ") },
  { effect_label: "mk_split", effect_kind: "monk_split", monk_mode: mode },
  { effect_label: "mk_pay", effect_kind: "monk_pay" },
  ...(mode === "beaded" ? [] : [{ effect_label: "mk_mp", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "VAR_MK_MP", target_ref: "self",
    condition_formula: "VAR_MK_MP > 0", on_condition_fail: "skip", on_empty: "abort" }]),
  { effect_label: "mk_anim", effect_kind: "monk_anim" },
  { effect_label: "mk_resolve", effect_kind: "monk_resolve" },
];
const COMPANION = { companion_skills: BEADS_NAME };
const NO_BEADS = "You have no Soul Beads (they only exist in a battle).";

const SPEC = {
  "Soul Renewal": {
    props: { ...COMPANION, skill_type: "Active", skill_target: "Up to three creature", isCheck: false,
      pre_activate_effect_ref: "mk_go", on_activate_effect_ref: "mk_go",
      availability_formula: "MONK_BEADS >= 1", availability_reason: NO_BEADS,
      implementation_note: "Automated: pick up to 3 creatures (you can pick yourself), then the Bead panel opens: drop beads on each one and choose HP or MP per bead. 2 MP a bead; Core beads go first. Each bead restores 10 (12 from level 20, 15 from level 40)." },
    effects: chain("renewal"), move: "mk_renewal",
  },
  "Spirit Shot": {
    props: { ...COMPANION, skill_type: "Active", skill_target: "Up to MONK_BEADS enemies", isCheck: true, rolled_atr1: "DEX", rolled_atr2: "WLP",
      pre_activate_effect_ref: "mk_go", on_activate_effect_ref: "mk_go",
      availability_formula: "MONK_BEADS >= 1", availability_reason: NO_BEADS,
      implementation_note: "Automated: pick the enemies, then the Bead panel: each bead goes to one enemy, HP or MP. One 【DEX + WLP】 check: HP beads compare with Defense, MP beads with Magic Defense. Each landed bead takes SL × 4 HP or MP; no damage type, ignores Resistances. 2 MP a bead, spent hit or miss." },
    effects: chain("shot"), move: "mk_shot",
  },
  "Beaded Weapon": {
    props: { ...COMPANION, skill_type: "Active", skill_target: "Self", isCheck: false, cost: "40 MP",
      pre_activate_effect_ref: "mk_go", on_activate_effect_ref: "mk_go",
      availability_formula: "MONK_BEAD_LIMIT > 0 && MONK_BEADS >= MONK_BEAD_LIMIT",
      availability_reason: "Needs a full set of Soul Beads ({{MONK_BEADS}} / {{MONK_BEAD_LIMIT}}).",
      implementation_note: "Automated: once your bead string is full, pick an equipped weapon. All your beads go into it: +3 Accuracy, its damage ignores Resistances, a melee weapon attacks as ranged. Then a free 【Attack】. Lasts the battle, or until you unequip it. New Resolve beads start again next turn." },
    effects: chain("beaded", ["mk_atk"]).concat([{ effect_label: "mk_atk", effect_kind: "free_action", action_ref: "Attack", menu_label: "Beaded Weapon",
      menu_description: "A free attack with your beaded weapon." }]),
    move: "mk_beaded",
  },
  "Spiritual Fortress": {
    props: { ...COMPANION, isReaction: true, skill_target: "Up to three creature", pre_activate_effect_ref: "", on_activate_effect_ref: "",
      implementation_note: "Automated: when an enemy's action targets you or an ally, you're asked. Yes: the Bead panel splits beads among up to 3 of its targets. Each bead cuts SL × 2 damage before affinities. 2 MP a bead; Core beads go first." },
    reactions: [{ reaction_effect_ref: "mk_fort_go", reaction_trigger: "creature_targeted_by_action", reaction_source: "party", reaction_passive_mode: "ask",
      reaction_action_intent: "harmful", condition_formula: "MONK_BEADS >= 1" }],
    effects: [
      { effect_label: "mk_fort_go", effect_kind: "chain", chain_steps: "mk_fort" },
      { effect_label: "mk_fort", effect_kind: "monk_fortress" },
    ],
    move: "mk_fortress",
  },
  "Clarity": { props: { ...COMPANION, implementation_note: "Automated: set your Clarity loadout on the Party Menu class page or the Bead panel (one Immunity, one Ignore Resistances, one Resistance; the order says which lights first). Each pair of Resolve beads lights one, up to SL. You can change it at the start of your turn." } },
  "Resonant Clarity": { props: { ...COMPANION, implementation_note: "Automated: tick Share on up to SL of your Clarity picks. While lit, they also go to up to 3 allies (the ones you pick on the class page, else the first 3)." } },
  "Crystal Clear": { props: { ...COMPANION, implementation_note: "Automated: while your Resolve beads fill your whole string: +2 Defense, Magic Defense and Accuracy. With Resonant Clarity, your recipients get +1 (free, no share slot)." } },
};

// ── Soul Beads (the class rule as a passive) ─────────────────────────────────
const BEADS_DESC = "<p>Monks fight with <strong>Soul Beads</strong>. Your bead limit is half your 【WLP】 die (3 to 6). You start each conflict with a full set of <strong>Core Beads</strong>. After you first release a bead, you gain <strong>2 Resolve Beads</strong> at the start of each of your turns, up to your limit. Only Resolve Beads power <strong>Clarity</strong>.</p>";
const BEADS_PROPS = {
  skill_type: "Passive", skill_target: "-", isCheck: false, rolled_atr1: "-", rolled_atr2: "-", cost: "-", duration: "-", skill_range: "",
  class: "Monk", level: "1", max_level: "1", isHeroic: false, isFacet: false, heroic_requirement: "", description: BEADS_DESC, companion_skills: "",
  pre_activate_effect_ref: "", on_activate_effect_ref: "",
  implementation_note: "Automated: your beads show on your plate (white-gold Core, blue Resolve). Click the chip for the Bead panel and your Clarity loadout.",
};
const BEADS_REACTIONS = [
  { reaction_effect_ref: "mb_tick", reaction_trigger: "turn_start", reaction_passive_mode: "force", reaction_source: "self" },
  { reaction_effect_ref: "mb_lock", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self" },
];
const BEADS_EFFECTS = [
  { effect_label: "mb_tick", effect_kind: "monk_turn_start" },
  { effect_label: "mb_lock", effect_kind: "monk_turn_end" },
];
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));

async function authorBeads(out) {
  let world = game.items.get(BEADS_ID) ?? game.items.find((i) => i.name === BEADS_NAME && !i.parent);
  if (!world) {
    const tpl = game.items.get("lCSU2g4YsA0m9fWO") ?? copies("Clarity").find((i) => !i.parent);
    if (!tpl) { out.push("! no Clarity to build Soul Beads on"); return null; }
    const d = tpl.toObject();
    d._id = BEADS_ID; d.name = BEADS_NAME; d.img = BEADS_IMG; d.effects = [];
    d.system.uniqueId = "";
    d.system.props = { ...d.system.props, ...BEADS_PROPS, effect_table: table(BEADS_EFFECTS), reaction_config_table: table(BEADS_REACTIONS), uuid: `Item.${BEADS_ID}`, id: BEADS_ID, img: BEADS_IMG, name: BEADS_NAME };
    if (d.flags?.[M]) { delete d.flags[M].moveEngine; delete d.flags[M].animSolo; }
    [world] = await Item.createDocuments([d], { keepId: true });
    out.push(`+ world item ${BEADS_NAME} (${BEADS_ID})`);
  }
  // the class sheet (level-up copies from it) + anyone holding a Monk skill without the passive
  const holders = new Set();
  const sheet = game.actors.get(MONK_SHEET) ?? game.actors.find((a) => a.name === "Monk" && a.items.some((i) => /monk/i.test(String(i.system?.props?.class ?? ""))));
  if (sheet) holders.add(sheet);
  for (const n of Object.keys(SPEC)) for (const it of copies(n)) if (it.parent?.documentName === "Actor") holders.add(it.parent);
  for (const a of holders) {
    if (a.items.find((i) => i.name === BEADS_NAME)) continue;
    const d = world.toObject(); delete d._id;
    await a.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${a.name}: ${BEADS_NAME}`);
  }
  // every copy (world + sheets) kept in line with the spec
  const all = [world, ...game.actors.contents.flatMap((a) => a.items.filter((i) => i.name === BEADS_NAME))];
  for (const it of all) {
    const upd = {};
    for (const [k, v] of Object.entries(BEADS_PROPS)) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    upsertRows(it, "reaction_config_table", BEADS_REACTIONS, upd, byRefTrigger);
    upsertRows(it, "effect_table", BEADS_EFFECTS, upd, byLabel);
    if (Object.keys(upd).length) { try { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} change(s)`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); } }
  }
  return world;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    await applyTo(list, s, out);
  }
  try { await authorBeads(out); } catch (e) { out.push(`! ${BEADS_NAME}: ${e.message}`); }
  for (const l of out) log(l);
  return { applied: true, summary: out.length ? out.join(" | ") : "= already in place", changes: out.length };
}
