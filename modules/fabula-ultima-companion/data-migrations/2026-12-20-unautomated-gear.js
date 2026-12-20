/**
 * Migration: 2026-12-20-unautomated-gear  (session 12-19 notes #7 + #8)
 * ---------------------------------------------------------------------------
 * Two weapons whose text had no automation (the GM ran both by hand on 12-19):
 *
 *  1. Myth of Sisyphus — "As long as you have this weapon equipped, treat your 【WLP】
 *     die as a D12. You are immune to Despair, Bane, Frightened, Weak and Shaken."
 *     One transferred AE "Myth of Sisyphus" on every copy:
 *       override_wlp  = ${isEquipped ? max(12 + target.bonus_wlp, 1) : 0}$  (mode 5, priority 60)
 *         — the base die becomes a d12; WLP bonuses/penalties still apply on top, the way
 *           the table ran it (wlp_base 12). Priority 60 = after the +/- bonus_wlp changes,
 *           so target.bonus_wlp already holds them. 0 when unequipped = no override.
 *       condition_despair/bane/frightened/weak/shaken = aeAffinityFloor("IM")  (mode 5, p20)
 *     Keren's hand-set TEMP workaround (wlp_base 10 → 12, session 12-19) goes back to 10,
 *     only while it still reads 12.
 *
 *  2. Aenigma of Adaptation — "When you get hit by an attack, skill or spell, if the
 *     triggering action has keywords, choose one of that keyword. This weapon gain the
 *     chosen keyword until its next attack or until you've chosen a new keyword."
 *     A contained passive "Aenigma of Adaptation (Passive)" (the legacy-gear pattern,
 *     2026-11-25-legacy-gear-authoring): creature_hit_by_action / self / on, harmful
 *     actions only, gated ACTION_KEYWORD_COUNT > 0 → adapt_weapon_keyword (the pick opens
 *     on the bearer's player). Engine: battle-director/adapt-keyword.js.
 *
 * Item text is untouched. Every copy: the world item, actor copies (a refine "+N "
 * prefix ignored), unlinked token copies. Idempotent (fixed AE id / passive by name).
 */
export const key = "2026-12-20-unautomated-gear";
export const description = "Myth of Sisyphus: WLP d12 + 5 status immunities (AE), Keren's wlp_base back to 10; Aenigma of Adaptation: keyword-adapting passive.";

const M = "fabula-ultima-companion";
const FLAG = "gearAuthoring";
const MYTH_ID = "xJdDdjPYgccjyK7Y";
const AENIGMA_ID = "sLUFIsIYIAmmO0lI";
const KEREN_ID = "gdJZ1L1kv5mjTTMr";
const PASSIVE_SHELL = "r5YlGxjwTfvpt5yM";     // Razor Plume (Passive) — the gear passive template
const PASSIVE_FOLDER = "ft3358qUh5ZDldYQ";    // CSB - Embedded Items Folder
const AENIGMA_PSV_ID = "GrAuAenigmaPsv00";

export const MYTH_AE_ID = "MythSisyphusAe01";
const IM = 'aeAffinityFloor("IM")';
export const MYTH_AE = {
  _id: MYTH_AE_ID, name: "Myth of Sisyphus", img: null, transfer: true, disabled: false,
  changes: [
    { key: "override_wlp", mode: 5, priority: 60, value: "${isEquipped ? max(12 + target.bonus_wlp, 1) : 0}$" },
    ...["despair", "bane", "frightened", "weak", "shaken"].map((s) => ({ key: `condition_${s}`, mode: 5, priority: 20, value: IM })),
  ],
  description: "",
  system: { tags: [] },
  flags: { [M]: { [FLAG]: "ae" } },
};

export const AENIGMA_REACTION = {
  reaction_trigger: "creature_hit_by_action", reaction_source: "self", reaction_passive_mode: "on",
  reaction_passive_target: "self", reaction_action_intent: "harmful",
  condition_formula: "ACTION_KEYWORD_COUNT > 0", reaction_effect_ref: "aoa_pick",
};
export const AENIGMA_ROWS = [
  { effect_label: "aoa_pick", effect_kind: "adapt_weapon_keyword", menu_title: "Aenigma of Adaptation",
    menu_subtitle: "Your weapon gains one keyword until its next attack." },
];

const baseName = (n) => String(n ?? "").replace(/&#39;|&apos;/g, "'").replace(/^\+\d+\s+/, "").trim();
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

function copiesOf(id, name) {
  const out = [];
  const w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items, actor) => {
    for (const it of items) {
      if (it.parent !== actor) continue;
      if (baseName(it.name) === name && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it);
    }
  };
  for (const a of game.actors) scan(a.items, a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && t.delta?.items?.size) scan(t.actor.items.filter((i) => t.delta.items.get(i.id)), t.actor);
  return out;
}

async function authorMyth(out) {
  for (const it of copiesOf(MYTH_ID, "Myth of Sisyphus")) {
    if (it.effects.get(MYTH_AE_ID) || it.effects.some((e) => e.getFlag?.(M, FLAG) && e.name === MYTH_AE.name)) { out.push(`= ${where(it)}`); continue; }
    const ae = foundry.utils.deepClone(MYTH_AE);
    // CSB keeps a carried AE's `disabled` in step with its item's equip state.
    if (it.parent) ae.disabled = it.system?.props?.isEquipped !== true;
    await it.createEmbeddedDocuments("ActiveEffect", [ae], { keepId: true });
    out.push(`~ ${where(it)}: WLP d12 + immunities AE`);
  }
  const keren = game.actors.get(KEREN_ID);
  const wb = keren?.system?.props?.wlp_base;
  if (keren && Number(wb) === 12) {
    await keren.update({ "system.props.wlp_base": typeof wb === "string" ? "10" : 10 });
    out.push("~ Keren: wlp_base 12 → 10 (the 12-19 workaround; Myth of Sisyphus carries the d12 now)");
  } else out.push(`= Keren wlp_base ${wb ?? "?"} (left as is)`);
}

function aenigmaPassiveData(parent) {
  const src = game.items.get(PASSIVE_SHELL);
  if (!src) throw new Error(`passive shell ${PASSIVE_SHELL} missing`);
  const d = src.toObject();
  const name = "Aenigma of Adaptation (Passive)";
  const text = String(parent.system?.props?.description ?? "");
  d._id = AENIGMA_PSV_ID; d.name = name; d.img = parent.img;
  d.folder = PASSIVE_FOLDER;
  d.system.container = parent.id;
  d.system.uniqueId = AENIGMA_PSV_ID;
  d.system.props = {
    ...d.system.props, name, id: AENIGMA_PSV_ID, uuid: `Item.${AENIGMA_PSV_ID}`, img: parent.img,
    description: text, skill_description: text, isReaction: true, skill_type: "Passive", skill_target: "Self", max_level: 1,
    reaction_config_table: { 0: { ...AENIGMA_REACTION } },
    effect_table: Object.fromEntries(AENIGMA_ROWS.map((r, i) => [String(i), { ...r }])),
  };
  d.effects = [];
  d.flags = { ...(d.flags ?? {}), [M]: { ...(d.flags?.[M] ?? {}), [FLAG]: "created" } };
  delete d._stats; delete d.sort; delete d.ownership;
  return d;
}

async function authorAenigma(out) {
  const list = copiesOf(AENIGMA_ID, "Aenigma of Adaptation");
  if (!list.length) { out.push("! Aenigma of Adaptation missing"); return; }
  for (const it of list) {
    const actor = it.parent ?? null;
    if (actor) {
      if (actor.items.some((i) => i.system?.container === it.id && baseName(i.name) === "Aenigma of Adaptation (Passive)")) { out.push(`= ${where(it)}`); continue; }
      const cd = aenigmaPassiveData(it); delete cd._id; delete cd.folder;
      cd.system.container = it.id;
      await actor.createEmbeddedDocuments("Item", [cd]);
    } else {
      if (game.items.get(AENIGMA_PSV_ID) || game.items.some((i) => i.system?.container === it.id && i.name === "Aenigma of Adaptation (Passive)")) { out.push(`= ${where(it)}`); continue; }
      await Item.createDocuments([aenigmaPassiveData(it)], { keepId: true });
    }
    out.push(`~ ${where(it)}: + Aenigma of Adaptation (Passive)`);
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await authorMyth(out);
  await authorAenigma(out);
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
