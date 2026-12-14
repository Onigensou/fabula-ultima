/**
 * Migration: 2026-12-15-nfa-floralist  (Natural Fantasy Atlas: Floralist complete + Brambleheart)
 * ---------------------------------------------------------------------------
 * Plan page r8, every pick approved (https://claude.ai/artifact/AH9w3VgMEHnmisSMK2QWL4). Book text untouched.
 * The garden itself is code (scripts/floralist/*): these rows only call it.
 *  - Chloromancy (renamed from "Chrolomancy", the book's name): an Active action, 20 MP, lit while the garden is
 *    empty. pre_activate opens the Garden panel (pick a seed), on_activate plants it; turn_end runs the Growth Clock;
 *    conflict_end clears the garden. 20 disabled "Magiseed: X" effects = the Level Up per-level choice
 *    (levelup-choices.js "chloromancy": one seed discovered per level).
 *  - Graft: an Active action (no MP), lit with a seed planted and 1+ sections filled; same panel, swaps the seed.
 *  - The 20 magiseeds: skill_type "Magiseed" (learned seeds, not actions; Level Up doesn't offer them), a note each.
 *    Arctic Narcissus gets its own icon (decision fl-icon).
 *  - Battle Gardening, Tree of Life, Green Thumb, Greater Chloromancy, Verdant Sway: notes (their logic is the garden
 *    engine's; Verdant Sway's Ritualism grant is ritual-const.js).
 *  - Brambleheart (Heroic, new; decision 10): Resistant to light + poison; after HP loss in Crisis an ask to fill 1
 *    section; Shadow Strike asks Dark or Poison (+2 × filled sections). On the Floralist and Darkblade sheets.
 * Updates and creates only, no deletes. Idempotent.
 */
import { authorItem } from "./2026-12-15-nfa-invoker.js";

export const key = "2026-12-15-nfa-floralist";
export const description = "Floralist complete: Chloromancy garden action + Growth Clock, Graft, 20 magiseeds as Level Up picks, Brambleheart authored on 2 class sheets, Shadow Strike poison option.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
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
/** Create missing AEs; update img / changes / transfer / flags of existing ones. `disabled` only on create (picks stay). */
async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes ?? [], transfer: ae.transfer, disabled: !!ae.disabled, flags: ae.flags ?? {}, description: ae.description ?? "" }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes ?? []))) u.changes = ae.changes ?? [];
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    if (ae.img && have.img !== ae.img) u.img = ae.img;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.img && it.img !== s.img) { upd.img = s.img; upd["system.props.img"] = s.img; }
    if (s.reactions) upsertRows(it, "reaction_config_table", s.reactions, upd, byRefTrigger);
    if (s.effects) upsertRows(it, "effect_table", s.effects, upd, byLabel);
    try {
      let n = Object.keys(upd).length;
      if (n) await it.update(upd);
      n += await syncAes(it, typeof s.aes === "function" ? s.aes(it) : s.aes);
      if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const NARC_IMG = `${FORGE}Item%20Icon/Material/Flower/55ea44149e7533ad76f0fc267c63858d_8412360488076215907.webp`;
const SEEDS = ["Arctic Narcissus", "Blazing Chrysanthemum", "Desert Dahlia", "Golden Ginkgo", "Grave Asphodel", "Hermit Iris", "Hookleaf Nightshade",
  "Horned Hawthorn", "Lunar Magnolia", "Ocean Lotus", "Pilgrim Gazalia", "Prancing Dandelion", "Regal Protea", "Remedy Lily", "Serrated Rose",
  "Silver Strelitzia", "Star Peony", "Striped Orchid", "Wardwattle", "Wrathful Carnation"];
const seedImg = (name) => (name === "Arctic Narcissus" ? NARC_IMG : game.items.find((i) => i.name === name && !i.parent)?.img ?? null);

// ── Chloromancy ─────────────────────────────────────────────────────────────
const CHLORO = {
  props: {
    name: "Chloromancy", skill_type: "Active", cost: "20 MP", skill_target: "Self", duration: "Scene", isCheck: false,
    availability_formula: "FLAG_GARDEN_SEEDED == 0", availability_reason: "A magiseed is already in your garden (Graft swaps it)",
    pre_activate_effect_ref: "cl_pick", on_activate_effect_ref: "cl_plant",
    implementation_note: "Automated: an action (20 MP) while your garden is empty. The Garden panel opens: click a seed then Plant, or drag it onto the plot. At the end of each of your turns the Growth Clock fills 1 section, then the seed's row for exactly that many sections applies (its asks open the panel). At 4 sections the seed leaves and the Clock empties; the garden clears when the battle ends. Each level discovers one magiseed (Level Up asks which). Your plate shows the seed in its Clock ring; click it to peek.",
  },
  reactions: [
    { reaction_effect_ref: "cl_end", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "FLAG_GARDEN_SEEDED == 1" },
    { reaction_effect_ref: "cl_clear", reaction_trigger: "conflict_end", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "FLAG_GARDEN_SEEDED == 1" },
  ],
  effects: [
    { effect_label: "cl_pick", effect_kind: "floralist_pick", fl_mode: "plant" },
    { effect_label: "cl_plant", effect_kind: "floralist_plant" },
    { effect_label: "cl_end", effect_kind: "floralist_turn_end" },
    { effect_label: "cl_clear", effect_kind: "floralist_clear" },
  ],
  aes: () => SEEDS.map((n) => ({ name: `Magiseed: ${n}`, img: seedImg(n), transfer: false, disabled: true, changes: [],
    description: `<p>Discovered magiseed: ${n}.</p>`, flags: { [M]: { hidden: true, levelChoice: "chloromancy" } } })),
};
const GRAFT = {
  props: {
    skill_type: "Active", cost: "", skill_target: "Self", isCheck: false,
    availability_formula: "FLAG_GARDEN_SEEDED == 1 && FLAG_GARDEN_T >= 1", availability_reason: "Needs a magiseed in your garden and 1 filled section",
    pre_activate_effect_ref: "gf_pick", on_activate_effect_ref: "gf_plant",
    implementation_note: "Automated: an action while a seed is planted and 1+ sections are filled. The Garden panel opens: pick a different discovered seed. The old seed leaves (Tree of Life, Greater Chloromancy and Wrathful Carnation react); the Growth Clock keeps its sections.",
  },
  effects: [
    { effect_label: "gf_pick", effect_kind: "floralist_pick", fl_mode: "graft" },
    { effect_label: "gf_plant", effect_kind: "floralist_plant" },
  ],
};
const NOTES = {
  "Battle Gardening": "Automated: right after Chloromancy plants a seed (not after Graft), the Garden panel asks: a free attack with an equipped weapon, or a free spell up to 5 + SL × 5 MP (you pay its MP). High Roll counts as 0. Skip is fine.",
  "Tree of Life": "Automated: when a seed leaves your garden (full Clock, Graft, Wrathful Carnation, battle end), the panel lists the creatures in Crisis; pick one to recover 5 + SL × 5 HP, or Skip. No ask when nobody is in Crisis.",
  "Green Thumb": "Automated: when your Growth Clock fills, the panel asks +1 more, 1 fewer or As is. Once used, it's spent (greyed on your plate) until the Clock empties. Magiseed damage ignores Resistances.",
  "Greater Chloromancy": "Automated: once per turn when a seed with \"at the end of your turn\" rows leaves, the panel lists those rows; pay 20 MP to fire one now (any section). The plant-control part is story (ask the GM).",
  "Verdant Sway": "Automated: grants the Ritualism discipline (battle rituals read it). The vegetation part is story (ask the GM).",
};
const SEED_NOTE = "Automated: a discovered magiseed (Level Up: Chloromancy). Plant it with Chloromancy; the Garden panel shows its rows, and the row for exactly the filled sections applies.";

// ── Brambleheart: authored (not in the world before) ────────────────────────
const BRAMBLE = {
  id: "nfaBrambleheart1", name: "Brambleheart", sheets: ["Floralist", "Darkblade"],
  props: {
    class: "Floralist", skill_type: "Passive", level: "1", max_level: "1", isHeroic: true, isReaction: true,
    heroic_requirement: "You must have mastered one or more Classes among Darkblade and Floralist, and must have acquired the Chloromancy Skill.",
    description: "<p>You are <strong>Resistant</strong> to <strong>light</strong> damage and <strong>poison</strong> damage.</p><p>After you lose Hit Points, if you are in <strong>Crisis</strong> and a <strong>magiseed</strong> is present in your <strong>garden</strong>, you may fill 1 section of your <strong>Growth Clock</strong>.</p><p>Additionally, when you use the <strong>Shadow Strike</strong> Skill, you may have your attack deal <strong>poison</strong> damage instead of <strong>dark</strong> damage (the damage type still cannot be changed). If you do, your Shadow Strike deals extra damage equal to twice the number of filled sections in your Growth Clock.</p>",
    implementation_note: "Automated: Resistant to light and poison. After you lose HP while in Crisis with a seed planted, the Garden panel asks to fill 1 section. Shadow Strike asks Dark or Poison; Poison adds 2 × your filled sections.",
  },
  reactions: [
    { reaction_effect_ref: "bh_fill", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_source: "self", reaction_resource_filter: "hp",
      condition_formula: "FLAG_GARDEN_SEEDED == 1" },
  ],
  effects: [{ effect_label: "bh_fill", effect_kind: "floralist_fill" }],
  aes: [{ name: "Brambleheart", transfer: true, changes: [
    { key: "affinity_8", mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }, { key: "affinity_9", mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }],
    flags: { [M]: { uncleansable: true } } }],
};
// Shadow Strike: Dark or Poison (Brambleheart only). The pick runs at RESOLVE (captured before the card), sets a marker,
// and the free attack row matching the marker fires.
const SS_POISON = "Bramble Poison";
const SS = {
  props: { pre_activate_effect_ref: "ss_bh_pick", on_activate_effect_ref: "ss_go" },
  effects: [
    { effect_label: "ss_go", effect_kind: "chain", chain_steps: "ss_bh_pick, ss_root, ss_bh_clear" },
    { effect_label: "ss_bh_pick", effect_kind: "open_action_menu", condition_formula: "HAS_SKILL_BRAMBLEHEART == 1", on_condition_fail: "skip",
      menu_title: "Brambleheart", menu_subtitle: "Shadow Strike's damage type", menu_option_refs: "ss_bh_dark, ss_bh_poison", menu_option_labels: "Dark|Poison",
      menu_option_descriptions: "Dark damage, as usual.|Poison damage: + twice your filled Growth Clock sections." },
    { effect_label: "ss_bh_self", effect_kind: "targeting", candidate_source: "self" },
    { effect_label: "ss_bh_dark", effect_kind: "remove_ae", ae_template_ref: SS_POISON, count: "all", include_persistent: true, target_ref: "ss_bh_self" },
    { effect_label: "ss_bh_poison", effect_kind: "apply_ae", ae_template_ref: SS_POISON, ae_duplicate_mode: "replace", target_ref: "ss_bh_self" },
    { effect_label: "ss_bh_clear", effect_kind: "remove_ae", ae_template_ref: SS_POISON, count: "all", include_persistent: true, target_ref: "ss_bh_self" },
    { effect_label: "ss_root", effect_kind: "chain", chain_steps: "ss_roll,ss_store,ss_hpcost,ss_freeattack,ss_freeattack_p,ss_abort_cleanup" },
    { effect_label: "ss_freeattack", condition_formula: "CUR_HP > 0 && AE_COUNT_BRAMBLE_POISON == 0" },
    { effect_label: "ss_freeattack_p", effect_kind: "free_action", action_ref: "Attack", chain: false, condition_formula: "CUR_HP > 0 && AE_COUNT_BRAMBLE_POISON > 0",
      damage_bonus_formula: "SL + AE_CHARGES_SHADOW_STRIKE + 2 * FLAG_GARDEN_T", element_override: "poison", free_of_cost: false, on_hit_effect_refs: "" },
  ],
  aes: [{ name: SS_POISON, img: null, transfer: false, changes: [],
    flags: { [M]: { lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true, hidden: true, uncleansable: true, category: "marker" } } }],
};

export async function migrate(game, log = () => {}) {
  const out = [];
  // Rename to the book's name first (every copy).
  for (const it of copies("Chrolomancy")) {
    try { await it.update({ name: "Chloromancy", "system.props.name": "Chloromancy" }); out.push(`~ ${where(it)}: renamed`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  // Arctic Narcissus's icon first, so the Magiseed effects read it.
  await applyTo(copies("Arctic Narcissus"), { img: NARC_IMG }, out);
  await applyTo(copies("Chloromancy"), CHLORO, out);
  await applyTo(copies("Graft").filter((i) => String(i.system?.props?.class ?? "") === "Floralist"), GRAFT, out);
  for (const n of SEEDS) await applyTo(copies(n).filter((i) => String(i.system?.props?.class ?? "") === "Floralist"), { props: { skill_type: "Magiseed", implementation_note: SEED_NOTE } }, out);
  for (const [n, note] of Object.entries(NOTES)) await applyTo(copies(n).filter((i) => String(i.system?.props?.class ?? "") === "Floralist"), { props: { implementation_note: note } }, out);
  BRAMBLE.img = game.items.find((i) => i.name === "Green Thumb" && !i.parent)?.img ?? null;
  await authorItem(BRAMBLE, "Green Thumb", out);
  await applyTo(copies("Brambleheart"), BRAMBLE, out);
  // Shadow Strike: the world master, the Darkblade sheet and player characters only (monster copies keep theirs).
  await applyTo(copies("Shadow Strike").filter((i) => !i.parent || i.parent.name === "Darkblade" || i.parent.hasPlayerOwner), SS, out);
  for (const l of out) log(l);
  return out;
}
