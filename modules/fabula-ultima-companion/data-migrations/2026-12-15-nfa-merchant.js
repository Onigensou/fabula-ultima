/**
 * Migration: 2026-12-15-nfa-merchant  (Natural Fantasy Atlas: the Merchant class automated)
 * ---------------------------------------------------------------------------
 * Approved plan: class-design/nfa-classes (decisions me-tp, me-rest, me-heard, me-stock, me-expire, me-treasure,
 * me-future, me-nap; every recommended pick). Book text is untouched; only notes, rows, AEs and flags are written.
 * The rules themselves are code (scripts/merchant/). Every copy by name (world, class sheets, actors, unlinked tokens).
 *  1. implementation_note on the six Merchant skills.
 *  2. Power Nap (shared Heroic, NFA p.166): authored with the book text (fixed id), placed on the Merchant, Guardian and
 *     Wayfarer class sheets. A Battle Director action: cleanse, recover 20 + half level HP and MP, then Napping
 *     (DEF / M.DEF 5). Napping ends at your next turn start (AE lifetime), when an action hits you (reaction row here),
 *     or when you lose HP (code: merchant-boot.js).
 *  3. The Napping status: template AE on the Debuff library (fixed id, status id NappingStatId001), keyword journals
 *     for Napping and Trade Point (same text as keyword-registry DESC).
 *  4. Skill-check events: Run Check rows that examine (Counts as Study, or a label like "examine / inspect / study")
 *     get the new "examine" tick, so I've Heard of It! is offered on them.
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-15-nfa-merchant";
export const description = "Merchant (NFA): Trade Points notes on the 6 skills; Power Nap authored + on Merchant / Guardian / Wayfarer sheets; Napping status (AE, journal); examine tick on examine event checks.";

const M = "fabula-ultima-companion";
const EV = "oni-event-system";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const idKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);

function copies(name) {
  const want = idKey(name);
  const out = [...game.items].filter((i) => idKey(i.name) === want && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => idKey(i.name) === want));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => idKey(i.name) === want));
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
async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push(foundry.utils.deepClone(ae)); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    if (ae.img && have.img !== ae.img) u.img = ae.img;
    if (!same([...(have.statuses ?? [])], ae.statuses ?? [])) u.statuses = ae.statuses ?? [];
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

// ── 1. the Merchant skills (notes only; the rules are code) ─────────────────
export const NOTES = {
  "Winds of Trade": "Automated (scripts/merchant): Trade Points live on the Merchant page in the Party Menu (Class) and on your battle plate. You start with 2. After a rest at an inn you gain SL + 1; after a camp rest the GM is asked whether trade is possible there. Out of a conflict, the Merchant page spends 2 to find an item (material or rare, worth level × 30 z or less) or to know someone; the GM approves both.",
  "I've Heard of It!": "Automated: after a Study check, or an event check marked as examining, you're asked: spend 1 Trade Point for + SL × 2 to that check, before its result shows.",
  "Private Stock": "Automated: when a player character is about to spend SL + 2 IP or fewer, you're asked (8 seconds): pay 1 Trade Point instead. No answer = the IP is spent.",
  "Expiration Date": "Automated in conflicts: when a healing potion you create, or a healing dish you cook, would restore HP, choose Heal or Expired. Expired deals poison damage (half your level + SL × 10) instead, halved on 2 or more creatures. Its type can't change.",
  "Real Treasure": "Automated: the GM gives it from your Merchant page (Real Treasure button), once per session: + SL + 1 Trade Points, if you have Winds of Trade. Start Session makes it ready again.",
  "For a Better Future": "Automated: when you spend Fabula Points (rerolls, Bonds, skill costs; never Alter Story) you can pay with Trade Points instead. When you would gain 2+ Trade Points, you're asked to donate instead: gain 1, and a settlement's prosperity rises by your Winds of Trade SL + Real Treasure SL. The Merchant page lists your settlements. Prosperity 10+: shop and inn prices in that area are halved; 15+: inn rests are free. Travel dice and Villain Ultima Points are the GM's call.",
};

// ── 2. Power Nap ────────────────────────────────────────────────────────────
const NAP_ID = "NfaPowerNap00001";
const NAP_NAME = "Power Nap";
const TEMPLATE_ITEM = "HjNImvzXOvZw1mGF";   // Bimagus: an Active Heroic on the same template, same Heroic Skill folder
const CLASS_SHEETS = { Merchant: "YcnY1uYj3v3MmVVX", Guardian: "pZ0DEVMHTDhgFrPi", Wayfarer: "WtBFZhIad3fxPVwD" };
const BF = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/";
const NAP_IMG = BF + "Sleep.png";
const NAP_AE_ID = "NappingAE0000001";
const NAP_STATUS = "NappingStatId001";
const DEBUFF_CONTAINER = "XVOWOq9oUmEECGrU";
export const NAPPING_AE = {
  name: "Napping", img: NAP_IMG, transfer: false, disabled: false,
  changes: [
    // the computed scores themselves (as Armor Break does), last in line so nothing changes them
    { key: "defense", mode: 5, priority: 999, value: "5" },
    { key: "magic_defense", mode: 5, priority: 999, value: "5" },
  ],
  statuses: [NAP_STATUS],
  description: "<p>You can't hear or see. Your Defense and Magic Defense are 5 and can't be changed.</p><p>Ends at the start of your next turn, when you lose HP, or when an attack or offensive spell hits you.</p>",
  system: { tags: ["debuff"] },
  flags: { [M]: { category: "debuff", lifetimeMode: "target_turn_start", charges: 1, chargesMax: 1, uncleansable: true, noReapply: true } },
};
export const NAP_PROPS = {
  name: NAP_NAME,
  class: "Merchant",
  skill_type: "Active",
  level: 1,
  max_level: 1,
  isHeroic: true,
  isReaction: true,
  isCheck: false,
  cost: "",
  skill_range: "-",
  skill_target: "Self",
  rolled_atr1: "-",
  rolled_atr2: "-",
  type_damage: "",
  damage_bonus: "0",
  availability_formula: "",
  availability_reason: "",
  pre_activate_effect_ref: "",
  skill_animation_mode: "",
  animation_script: "",
  animation_preload_urls: "",
  heroic_requirement: "You must have mastered one or more Classes among Guardian, Merchant, and Wayfarer.",
  description: "<p>On your turn during a conflict, you may use an action to recover an amount of Hit Points and Mind Points equal to <strong>20 + half your level</strong> and also recover from all status effects. If you do, your turn ends immediately, you lose the ability to hear and see, and your Defense and Magic Defense scores become equal to 5 and cannot be modified in any way (but you may still use the Protect Skill from the Guardian Class, if you have acquired it!). These penalties last until the start of your next turn, until after you lose Hit Points, or until after you are hit by an attack or offensive spell.</p>",
  implementation_note: "Automated: an action in conflicts. You lose every status effect, recover 20 + half your level HP and MP, and your turn ends. Then you are Napping: your Defense and Magic Defense are 5 and can't change. It ends at the start of your next turn, when you lose HP, or when an action hits you.",
  on_activate_effect_ref: "pn_go",
};
export const NAP_EFFECTS = [
  { effect_label: "pn_go", effect_kind: "chain", chain_steps: "pn_clean, pn_hp, pn_mp, pn_nap" },
  { effect_label: "pn_clean", effect_kind: "remove_tagged_ae", filter_tag: "debuff", count: "all", target_ref: "self" },
  { effect_label: "pn_hp", effect_kind: "grant", grant_resource: "hp", grant_amount: "20 + floor(CHAR_LEVEL / 2)", target_ref: "self" },
  { effect_label: "pn_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: "20 + floor(CHAR_LEVEL / 2)", target_ref: "self" },
  { effect_label: "pn_nap", effect_kind: "apply_ae", ae_template_ref: "Napping", ae_duplicate_mode: "replace", ae_duration_rounds: "1",
    ae_lifetime_mode: "target_turn_start", target_ref: "self" },
  { effect_label: "pn_wake", effect_kind: "remove_ae", ae_template_ref: "Napping", count: "all", include_persistent: true, target_ref: "self" },
];
export const NAP_REACTIONS = [
  // "until after you are hit by an attack or offensive spell": an action with an accuracy check (never Power Nap itself)
  { reaction_effect_ref: "pn_wake", reaction_trigger: "creature_hit_by_action", reaction_passive_mode: "force", reaction_source: "self",
    condition_formula: "AE_COUNT_NAPPING > 0 && ACTION_ROLLS_ACCURACY == 1" },
];

async function authorPowerNap(out) {
  let world = game.items.get(NAP_ID) ?? game.items.find((i) => idKey(i.name) === idKey(NAP_NAME) && !i.parent);
  if (!world) {
    const tpl = game.items.get(TEMPLATE_ITEM);
    if (!tpl) { out.push("! no Bimagus to build Power Nap on"); return null; }
    const d = tpl.toObject();
    d._id = NAP_ID; d.name = NAP_NAME; d.img = NAP_IMG; d.effects = [];
    d.system.uniqueId = "";
    const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));
    d.system.props = { ...d.system.props, ...NAP_PROPS, effect_table: table(NAP_EFFECTS), reaction_config_table: table(NAP_REACTIONS), uuid: `Item.${NAP_ID}`, id: NAP_ID, img: NAP_IMG };
    if (d.flags?.[M]) { delete d.flags[M].moveEngine; delete d.flags[M].animSolo; }
    [world] = await Item.createDocuments([d], { keepId: true });
    out.push(`+ world item ${NAP_NAME} (${NAP_ID})`);
  }
  for (const [cls, aid] of Object.entries(CLASS_SHEETS)) {
    const a = game.actors.get(aid);
    if (!a) { out.push(`! no ${cls} class sheet`); continue; }
    if (a.items.find((i) => idKey(i.name) === idKey(NAP_NAME))) continue;
    const d = world.toObject(); delete d._id;
    d.system.props = { ...d.system.props, class: cls };
    await a.createEmbeddedDocuments("Item", [d]);
    out.push(`+ ${cls}: ${NAP_NAME}`);
  }
  return world;
}

async function syncPowerNap(out) {
  for (const it of copies(NAP_NAME)) {
    try {
      const upd = {};
      for (const k of ["implementation_note", "on_activate_effect_ref", "isReaction", "skill_target", "isHeroic"]) if (!same(it.system?.props?.[k], NAP_PROPS[k])) upd[`system.props.${k}`] = NAP_PROPS[k];
      upsertRows(it, "effect_table", "effect_label", NAP_EFFECTS, upd);
      upsertRows(it, "reaction_config_table", "reaction_effect_ref", NAP_REACTIONS, upd);
      let n = Object.keys(upd).length;
      if (n) await it.update(upd);
      n += await syncAes(it, [NAPPING_AE]);
      if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

async function napStatus(out) {
  const box = game.items.get(DEBUFF_CONTAINER);
  if (!box) { out.push("! Debuff library missing"); return; }
  if (box.effects.get(NAP_AE_ID) || box.effects.find((e) => e.name === "Napping")) return;
  await ActiveEffect.implementation.create({
    _id: NAP_AE_ID, ...foundry.utils.deepClone(NAPPING_AE),
    flags: { ...foundry.utils.deepClone(NAPPING_AE.flags),
      "custom-system-builder": { isFromTemplate: false, isPredefined: true, originalId: NAP_AE_ID, originalParentId: DEBUFF_CONTAINER,
        originalUuid: `Item.${DEBUFF_CONTAINER}.ActiveEffect.${NAP_AE_ID}` } },
  }, { parent: box, keepId: true });
  out.push("+ Napping on the Debuff library");
}

// ── 3. keyword journals (same text as keyword-registry DESC) ────────────────
export const KW = {
  napping: { id: "NfaNappingKwd001", page: "NfaNappingPage01", name: "Napping", icon: NAP_IMG,
    body: "<ul><li><p>You can't hear or see.</p></li><li><p>Your Defense and Magic Defense are <strong>5</strong> and can't be changed. You can still use Protect.</p></li><li><p>Ends at the start of your next turn, when you lose HP, or when an attack or offensive spell hits you.</p></li></ul>" },
  trade: { id: "NfaTradePtKwd001", page: "NfaTradePtPage01", name: "Trade Point", icon: null,
    body: "<ul><li><p>The Merchant's trade currency. Up to <strong>Winds of Trade SL + 3</strong>.</p></li><li><p>Gained after a rest where trade is possible, and from Real Treasure. Spent on Merchant skills.</p></li></ul>" },
};
async function journals(out) {
  const sib = game.journal.get("StunnedKeyword01") ?? game.journal.get("rXZqaRSx0ctgqepa");
  for (const k of Object.values(KW)) {
    if (game.journal.get(k.id)) continue;
    const content = `${k.icon ? `<p><img style="display:block;margin-left:auto;margin-right:auto" src="${k.icon}" alt="" width="21" height="21" /></p>\n` : ""}${k.body}\n`;
    await JournalEntry.implementation.create({ _id: k.id, name: k.name, folder: sib?.folder?.id ?? null,
      ownership: foundry.utils.deepClone(sib?.ownership ?? { default: 2 }),
      pages: [{ _id: k.page, name: "Description", type: "text", text: { format: 1, content } }] }, { keepId: true });
    out.push(`+ journal ${k.name}`);
  }
}

// ── 4. examine tick on event checks ─────────────────────────────────────────
export const EXAMINE_RE = /\b(examin|inspect|investigat|study|studies|apprais|identif|analy[sz]|scrutin|decipher)/i;
/** Walk an event row list (nested branches too); tick examine-type Run Check rows. → count ticked */
export function tickExamine(rows) {
  let n = 0;
  const walk = (list) => {
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || typeof r !== "object") continue;
      if (r.type === "runCheck" && r.examine !== true && (r.action === "study" || EXAMINE_RE.test(String(r.label ?? "")))) { r.examine = true; n++; }
      for (const v of Object.values(r)) if (Array.isArray(v) && v.some((x) => x && typeof x === "object" && "type" in x)) walk(v);
      for (const v of Array.isArray(r.choices) ? r.choices : []) if (v && typeof v === "object") for (const w of Object.values(v)) if (Array.isArray(w)) walk(w);
    }
  };
  walk(rows);
  return n;
}
async function examineChecks(out) {
  for (const s of game.scenes) {
    for (const coll of [s.tiles, s.tokens]) {
      for (const doc of coll ?? []) {
        const rows = doc.flags?.[EV]?.eventRows;
        if (!Array.isArray(rows) || !rows.length) continue;
        const copy = foundry.utils.deepClone(rows);
        const n = tickExamine(copy);
        if (!n) continue;
        try { await doc.update({ [`flags.${EV}.eventRows`]: copy }); out.push(`~ ${s.name} / ${doc.documentName} ${doc.id}: ${n} examine check(s)`); }
        catch (e) { out.push(`! ${s.name} / ${doc.id}: ${e.message}`); }
      }
    }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, note] of Object.entries(NOTES)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      if (same(it.system?.props?.implementation_note, note)) continue;
      try { await it.update({ "system.props.implementation_note": note }); out.push(`~ ${where(it)}: note`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await authorPowerNap(out); await syncPowerNap(out); } catch (e) { out.push(`! Power Nap: ${e.message}`); }
  try { await napStatus(out); } catch (e) { out.push(`! Napping status: ${e.message}`); }
  try { await journals(out); } catch (e) { out.push(`! journals: ${e.message}`); }
  try { await examineChecks(out); } catch (e) { out.push(`! examine checks: ${e.message}`); }
  for (const l of out) log(l);
  return { applied: true, summary: out.length ? out.join(" | ") : "= already in place" };
}
