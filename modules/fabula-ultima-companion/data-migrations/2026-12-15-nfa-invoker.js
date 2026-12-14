/**
 * Migration: 2026-12-15-nfa-invoker  (Natural Fantasy Atlas: Invoker complete + Bend Magic)
 * ---------------------------------------------------------------------------
 * Plan page r8, every pick approved (https://claude.ai/artifact/AH9w3VgMEHnmisSMK2QWL4). Book text untouched.
 *  - Invocation: scoped tags so a reaction can tell which option ran: ws<element>@<row> (no underscore: SKILL_HAS_TAG_ reads _ as a space) (air, earth, fire, bolt, ice,
 *    dark = Moon, light = Sun) and invhex@<hex row>. Read through payload.skillTags (state-handlers now resolves scoped
 *    tags against the path taken). Hex rows + Linked Invocation also hide while Bend Magic's "Bending" marker is up.
 *  - Strength of the Five Wellsprings (renamed from "...Wellspring", the book's name): after an invocation, an ask on the
 *    card: you + up to one ally step one Attribute die up (max d12) until the scene ends or the next use. air INS,
 *    fire DEX, bolt MIG, ice (water) WLP; earth, Moon and Sun pick any Attribute (decision inv-five "any").
 *  - Bend Magic (Heroic, new): after an enemy hits or misses you with an offensive spell whose Magic Check Result is
 *    even, an ask: a free Invocation at no MP against that enemy only; hexes and Linked Invocation are hidden.
 *    On the Invoker, Elementalist, Entropist and Symbolist class sheets (decision shared-h "all").
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-15-nfa-invoker";
export const description = "Invoker complete: Strength of the Five Wellsprings (die step by wellspring), Bend Magic authored on 4 class sheets, Invocation scoped wellspring tags.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const idKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const liveRows = (item, field) => Object.entries(item.system?.props?.[field] ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);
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
function patchRows(item, field, match, fields, upd) {
  for (const [k, r] of liveRows(item, field)) {
    if (!match(r)) continue;
    const f = typeof fields === "function" ? fields(r) : fields;
    for (const [n, v] of Object.entries(f)) if (!same(r[n], v)) upd[`system.props.${field}.${k}.${n}`] = v;
  }
}
async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags, description: ae.description ?? "" }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    if (ae.img && have.img !== ae.img) u.img = ae.img;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const FFX = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;

// ── Invocation: which wellspring / shape each option row is ─────────────────
const WS = {
  air: ["aero_blast", "aero_hex", "breeze", "twister"], earth: ["geo_blast", "geo_hex", "growth", "quicksand"],
  fire: ["pyro_blast", "pyro_hex", "burst", "smoke"], bolt: ["electro_blast", "electro_hex", "static", "thunder"],
  ice: ["hydro_blast", "hydro_hex", "chill", "frostbite"], dark: ["moon_blast", "moon_hex", "whisper", "midnight"],
  light: ["sun_blast", "sun_hex", "laughter", "midday"],
};
const HEX_ROWS = Object.values(WS).map((l) => l[1]);
const INV_TAGS = ["invocation", ...Object.entries(WS).flatMap(([w, rows]) => rows.map((r) => `ws${w}@${r}`)), ...HEX_ROWS.map((r) => `invhex@${r}`)].join(", ");
const NOT_BENDING = "AE_COUNT_BENDING == 0";
const addGate = (f) => (String(f ?? "").includes(NOT_BENDING) ? String(f ?? "") : (String(f ?? "").trim() ? `${f} && ${NOT_BENDING}` : NOT_BENDING));

// ── Strength of the Five Wellsprings ────────────────────────────────────────
const ATTR = { INS: "ins", DEX: "dex", MIG: "mig", WLP: "wlp" };
const STEP_NAME = (a) => `Wellspring Strength (${a})`;
const STEP_ALL = Object.keys(ATTR).map(STEP_NAME).join(", ");
const SCENE_BUFF = { category: "buff", lifetimeMode: "persistent_counter", conflictScoped: true, directorPermanent: true };
const tag = (w) => `SKILL_HAS_TAG_WS${w.toUpperCase()}`;
const stepChain = (a) => ({ effect_label: `s5_${ATTR[a]}`, effect_kind: "chain", chain_steps: `s5_${ATTR[a]}_me, s5_${ATTR[a]}_al` });
const stepRows = (a) => [
  { effect_label: `s5_${ATTR[a]}_me`, effect_kind: "apply_ae", ae_template_ref: STEP_NAME(a), ae_duplicate_mode: "replace", target_ref: "s5_me" },
  { effect_label: `s5_${ATTR[a]}_al`, effect_kind: "apply_ae", ae_template_ref: STEP_NAME(a), ae_duplicate_mode: "replace", target_ref: "s5_ally" },
];
const FIXED = { air: "INS", fire: "DEX", bolt: "MIG", ice: "WLP" };
const ANY_WS = `${tag("earth")} + ${tag("dark")} + ${tag("light")} > 0`;

export const SPEC = {
  "Invocation": {
    props: { skill_tags: INV_TAGS },
    patch: (it, upd) => patchRows(it, "effect_table", (r) => HEX_ROWS.includes(String(r.effect_label ?? "").trim()),
      (r) => ({ condition_formula: addGate(r.condition_formula) }), upd),
  },
  "Linked Invocation": {
    patch: (it, upd) => patchRows(it, "reaction_config_table", (r) => r.reaction_effect_ref === "li_do",
      (r) => ({ condition_formula: addGate(r.condition_formula) }), upd),
  },
  "Strength of the Five Wellsprings": {
    props: { isReaction: true, implementation_note: "Automated: after you perform an invocation in battle, tap it on the card. You and up to one ally step one Attribute die up (max d12) until the battle ends or you use it again: air Insight, fire Dexterity, lightning Might, water Willpower; earth (and Moon / Sun) let you pick the Attribute." },
    reactions: [{ reaction_effect_ref: "s5_go", reaction_trigger: "creature_performs_action", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_action_kind: "Skill", condition_formula: "SKILL_HAS_TAG_INVOCATION == 1" }],
    effects: [
      { effect_label: "s5_go", effect_kind: "chain", chain_steps: "s5_clear, s5_air, s5_fire, s5_bolt, s5_ice, s5_pick, s5_fx",
        menu_label: "Strength of the Five Wellsprings", menu_description: "You and up to one ally: one Attribute die one size up." },
      { effect_label: "s5_party", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "all", auto_target: "skip", allow_empty: true },
      { effect_label: "s5_clear", effect_kind: "remove_ae", ae_template_ref: STEP_ALL, count: "all", include_persistent: true, target_ref: "s5_party" },
      { effect_label: "s5_me", effect_kind: "targeting", candidate_source: "self" },
      { effect_label: "s5_ally", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "up_to", count: 1, exclude_self: true,
        allow_empty: true, skip_when_passive: false, target_prompt: "Strength of the Five Wellsprings: pick up to one ally" },
      ...Object.entries(FIXED).map(([w, a]) => ({ effect_label: `s5_${w}`, effect_kind: "chain", chain_steps: `s5_${ATTR[a]}`,
        condition_formula: `${tag(w)} == 1`, on_condition_fail: "skip" })),
      { effect_label: "s5_pick", effect_kind: "open_action_menu", condition_formula: ANY_WS, on_condition_fail: "skip",
        menu_title: "Strength of the Five Wellsprings", menu_subtitle: "Which Attribute steps up?",
        menu_option_refs: "s5_ins, s5_dex, s5_mig, s5_wlp", menu_option_labels: "Insight|Dexterity|Might|Willpower",
        menu_option_descriptions: "INS die one size up.|DEX die one size up.|MIG die one size up.|WLP die one size up." },
      ...Object.keys(ATTR).flatMap((a) => [stepChain(a), ...stepRows(a)]),
      // the take (nfa-anim iv_five): one row per wellspring; ally "auto" = the strand only when an ally was picked
      { effect_label: "s5_fx", effect_kind: "chain", chain_steps: Object.keys(WS).map((w) => `s5_fx_${w}`).join(", ") },
      ...Object.keys(WS).map((w) => ({ effect_label: `s5_fx_${w}`, effect_kind: "floralist_anim", anim_take: "iv_five",
        anim_variant: JSON.stringify({ ws: w, ally: "auto" }), target_ref: "s5_ally", condition_formula: `${tag(w)} == 1`, on_condition_fail: "skip" })),
    ],
    aes: Object.entries(ATTR).map(([a, k]) => ({ name: STEP_NAME(a), img: `${FFX}13_BLM/foul.png`, transfer: false,
      description: `<p>${a} die one size up (max d12) until the end of the scene.</p>`,
      changes: [{ key: `${k}_current`, mode: 2, priority: 1, value: "2" }], flags: { [M]: { ...SCENE_BUFF } } })),
  },
};

// ── Bend Magic: authored (not in the world before) ──────────────────────────
const BEND = {
  id: "nfaBendMagic0001", name: "Bend Magic", img: `${FFX}13_BLM/foul.png`,
  sheets: ["Invoker", "Elementalist", "Entropist", "Symbolist"],
  props: {
    class: "Invoker", skill_type: "Passive", level: "1", max_level: "1", isHeroic: true, isReaction: true,
    heroic_requirement: "You must have mastered one or more Classes among Elementalist, Entropist, Invoker, and Symbolist.",
    description: "<p>After an enemy you can see hits or misses you with an offensive spell, if the Result of their Magic Check was an even number, you may immediately use the <strong>Invocation</strong> Skill for free (after the spell has been fully resolved) to perform an invocation you have access to against that enemy, without spending Mind Points. This invocation must not be a \"hex\", and it may target only that enemy (you cannot use the <strong>Linked Invocation</strong> Skill with it).</p>",
    implementation_note: "Automated: when an enemy's offensive spell hits or misses you and its Magic Check Result is even, you're asked. Yes: a free Invocation at no MP, aimed at that enemy only; hexes and Linked Invocation are not offered. Needs the Invocation Skill.",
  },
  reactions: [
    { reaction_effect_ref: "bm_go", reaction_trigger: "creature_hit_by_action", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_damage_source: "enemy", reaction_action_intent: "harmful",
      condition_formula: "ACTION_IS_OFFENSIVE_SPELL == 1 && ATTACK_CHECK_RESULT % 2 == 0 && HAS_SKILL_INVOCATION == 1" },
    { reaction_effect_ref: "bm_go", reaction_trigger: "creature_miss_action", reaction_passive_mode: "ask", reaction_source: "enemy",
      reaction_action_intent: "harmful",
      condition_formula: "ACTION_IS_OFFENSIVE_SPELL == 1 && ATTACK_CHECK_RESULT % 2 == 0 && HAS_SKILL_INVOCATION == 1" },
    { reaction_effect_ref: "bm_clear", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
      condition_formula: "SKILL_HAS_TAG_INVOCATION == 1 && AE_COUNT_BENDING > 0" },
    { reaction_effect_ref: "bm_clear", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "all",
      condition_formula: "AE_COUNT_BENDING > 0" },
  ],
  effects: [
    { effect_label: "bm_go", effect_kind: "chain", chain_steps: "bm_mark, bm_fx, bm_free", menu_label: "Bend Magic",
      menu_description: "A free invocation (no MP, no hex) against that enemy." },
    { effect_label: "bm_foe", effect_kind: "targeting", candidate_source: "trigger_actor", mode: "exact", count: 1 },
    { effect_label: "bm_self", effect_kind: "targeting", candidate_source: "self" },
    { effect_label: "bm_mark", effect_kind: "apply_ae", ae_template_ref: "Bending", ae_duplicate_mode: "replace", target_ref: "bm_self" },
    { effect_label: "bm_free", effect_kind: "free_action", action_ref: "Skill", allowed_skill_refs: "Invocation", free_of_cost: true,
      free_no_multi: true, target_ref: "bm_foe", menu_label: "Bend Magic", menu_description: "Bend Magic: a free invocation against that enemy." },
    { effect_label: "bm_fx", effect_kind: "floralist_anim", anim_take: "iv_bend", anim_variant: "{}", target_ref: "bm_foe" },
    { effect_label: "bm_clear", effect_kind: "remove_ae", ae_template_ref: "Bending", count: "all", include_persistent: true, target_ref: "bm_self" },
  ],
  aes: [{ name: "Bending", img: null, transfer: false, changes: [],
    flags: { [M]: { lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true, hidden: true, uncleansable: true, category: "marker" } } }],
};

// Build a fresh Heroic item from the Strength item's document (same template + folder), tables emptied.
export async function authorItem(spec, templateName, out) {
  let world = game.items.get(spec.id) ?? game.items.find((i) => idKey(i.name) === idKey(spec.name) && !i.parent);
  if (!world) {
    const tpl = game.items.find((i) => i.name === templateName && !i.parent);
    if (!tpl) { out.push(`! ${spec.name}: no ${templateName} to build on`); return null; }
    const d = tpl.toObject();
    d._id = spec.id; d.name = spec.name; d.img = spec.img; d.effects = [];
    d.system.props = { ...d.system.props, ...spec.props, name: spec.name, uuid: `Item.${spec.id}`, id: spec.id, img: spec.img,
      reaction_config_table: {}, effect_table: {}, skill_tags: "", animation_script: "", on_activate_effect_ref: "", pre_activate_effect_ref: "" };
    delete d.flags?.[M]?.moveEngine;
    [world] = await Item.createDocuments([d], { keepId: true });
    out.push(`+ world item ${spec.name} (${spec.id})`);
  }
  for (const cls of spec.sheets) {
    const a = game.actors.find((x) => x.name === cls && x.type === "character");
    if (!a) { out.push(`! no ${cls} class sheet`); continue; }
    if (a.items.find((i) => idKey(i.name) === idKey(spec.name))) continue;
    const d = world.toObject(); delete d._id;
    await a.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${cls}: ${spec.name}`);
  }
  return world;
}

export async function applySpec(name, s, out) {
  const list = copies(name);
  if (!list.length) { out.push(`! ${name}: not in the world`); return; }
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd, true);
    if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
    if (s.patch) s.patch(it, upd);
    try {
      let n = Object.keys(upd).length;
      if (n) await it.update(upd);
      n += await syncAes(it, s.aes);
      if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

// Reaction rows keyed by ref + trigger (Bend Magic has two rows on bm_go, two on bm_clear).
function upsertReactions(item, rows, upd) {
  const t = item.system?.props?.reaction_config_table ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => t[x]?.reaction_effect_ref === row.reaction_effect_ref && t[x]?.reaction_trigger === row.reaction_trigger);
    if (k == null) { upd[`system.props.reaction_config_table.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.reaction_config_table.${k}.${f}`] = v;
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  // Rename to the book's name first (every copy).
  for (const it of copies("Strength of the Five Wellspring")) {
    try { await it.update({ name: "Strength of the Five Wellsprings", "system.props.name": "Strength of the Five Wellsprings" }); out.push(`~ ${where(it)}: renamed`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const [name, s] of Object.entries(SPEC)) await applySpec(name, s, out);
  await authorItem(BEND, "Strength of the Five Wellsprings", out);
  for (const it of copies(BEND.name)) {
    const upd = {};
    for (const [k, v] of Object.entries(BEND.props)) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    upsertReactions(it, BEND.reactions, upd);
    upsertRows(it, "effect_table", "effect_label", BEND.effects, upd);
    try {
      let n = Object.keys(upd).length;
      if (n) await it.update(upd);
      n += await syncAes(it, BEND.aes);
      if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
