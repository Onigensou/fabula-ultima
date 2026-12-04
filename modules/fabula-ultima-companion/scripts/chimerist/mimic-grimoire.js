/**
 * Spell Mimic — the Chimerist's spell book (Foundry side). Rules: mimic-rules.js.
 * ---------------------------------------------------------------------------
 * A learned spell is a real Spell item on the Chimerist, so casting, Pathogenesis (skill_tags "chimerist <species>"),
 * MP, the action card and the save system treat it like any other spell. It carries
 *   flags.fabula-ultima-companion.mimic.learned = { key, tier, slots, kind, source: { name, creature, species, level, actorUuid, itemId } }
 * and NO system.uniqueId: Refresh from Template follows uniqueId to a master and would put the monster's numbers back.
 *
 * Everything else lives on the actor:
 *   flags.fabula-ultima-companion.mimicBook = {
 *     seen:     { [key]: { name, img, creature, species, level, sourceUuid, dl } }   // seen but not learned (Rule 3)
 *     stash:    { [key]: itemData }                                                 // put aside by a refund (Rule 8)
 *     declined: { combatId, keys: [] }                                              // "Not now" this battle (guard)
 *   }
 * The skills themselves: Spell Mimic (its level = SL; its own "Spell Mimic: INS + WLP" / "MIG + WLP" effect = the
 * attribute pair) and Chimeric Mastery (level 1-2; its enabled "Chimeric Mastery: <Species>" effects = the species).
 *
 * Seeing a spell does NOT go through the Encyclopedia witness (encyclopedia-witness.js): it only records actions in
 * a monster's four catalogue lists, and 13 MP actions are not in them (Looker gazes, Dryad Charm, Soul Fragments,
 * Nidhogg...). The battle trigger (Wave 2) watches spell resolution itself, so the lists stay as they are.
 *
 * Writes are GM-side (the director host runs them); reads are safe anywhere.
 * API: FUCompanion.api.mimic
 */

import * as R from "./mimic-rules.js";
import { onSkillChange } from "../levelup-system/levelup-hooks.js";
import { lastTakePicks } from "../levelup-system/levelup-choices.js";

const MOD = R.MODULE_ID;
const BOOK = "mimicBook";
const TAG = "[FU Mimic]";
const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const SKILL = Object.freeze({ MIMIC: "spellmimic", MASTERY: "chimericmastery" });
export const ATTR_PREFIX = "Spell Mimic: ";
export const MASTERY_PREFIX = "Chimeric Mastery: ";

const itemsOf = (actor) => actor?.items?.contents ?? (Array.isArray(actor?.items) ? actor.items : [...(actor?.items?.values?.() ?? [])]);
const effectsOf = (item) => { const raw = item?.effects; return Array.isArray(raw) ? raw : (raw?.contents ?? (raw ? [...raw] : [])); };
const skillOf = (actor, key) => itemsOf(actor).find((i) => idKey(i.name) === key && !String(i.system?.props?.container ?? "").trim()) ?? null;
const levelOf = (item) => Math.max(0, Number(item?.system?.props?.level ?? 0) || 0);
export const learnedOf = (item) => item?.flags?.[MOD]?.mimic?.learned ?? null;

// ── reading the book ───────────────────────────────────────────────────────
export function readBook(actor) {
  const f = actor?.flags?.[MOD]?.[BOOK] ?? {};
  return { seen: { ...(f.seen ?? {}) }, stash: { ...(f.stash ?? {}) }, declined: f.declined ?? { combatId: null, keys: [] } };
}

/** The attribute pair the Chimerist chose for Spell Mimic (book: INS + WLP or MIG + WLP). Default INS + WLP. */
export function attrPairOf(actor) {
  const sm = skillOf(actor, SKILL.MIMIC);
  const on = effectsOf(sm).find((e) => String(e.name ?? "").startsWith(ATTR_PREFIX) && e.disabled !== true);
  const m = String(on?.name ?? "").slice(ATTR_PREFIX.length).match(/(INS|MIG|DEX|WLP)\s*\+\s*(INS|MIG|DEX|WLP)/i);
  return m ? { attr1: m[1].toUpperCase(), attr2: m[2].toUpperCase() } : { attr1: "INS", attr2: "WLP" };
}

/** The Species Chimeric Mastery unlocked, and how many times it was taken. */
export function masteryOf(actor) {
  const cm = skillOf(actor, SKILL.MASTERY);
  if (!cm) return { count: 0, species: [] };
  const species = effectsOf(cm).filter((e) => String(e.name ?? "").startsWith(MASTERY_PREFIX) && e.disabled !== true)
    .map((e) => R.speciesKey(String(e.name).slice(MASTERY_PREFIX.length)));
  return { count: Math.max(1, levelOf(cm)), species };
}

/** Everything about one Chimerist's Spell Mimic, for the prompt, the level-up window and the sandbox. */
export function bookState(actor) {
  const sl = levelOf(skillOf(actor, SKILL.MIMIC));
  const mastery = masteryOf(actor);
  const known = itemsOf(actor).filter((i) => learnedOf(i)).map((i) => ({ id: i.id, name: i.name, img: i.img, ...learnedOf(i) }));
  const used = known.reduce((n, k) => n + (Number(k.slots) || 1), 0);
  const cap = R.capFor(sl, mastery.count);
  return { sl, cap, used, free: Math.max(0, cap - used), known, mastery, attrs: attrPairOf(actor), ...readBook(actor) };
}

// ── can this be learned? (also the guard before a prompt) ──────────────────
/**
 * @param {Actor} actor         the Chimerist
 * @param {Item} sourceItem     the creature's action
 * @param {{ species, level, combatId? }} creature
 * @returns {{ ok, reason?, verdict?, key, dl?, needSlots? }}
 *   reason: no_spell_mimic | not_learnable(+verdict.reason) | species_locked | known | stashed | declined
 */
export function canLearn(actor, sourceItem, { species, level, combatId = null } = {}) {
  const key = R.spellKey(sourceItem?.name);
  const st = bookState(actor);
  if (st.sl < 1) return { ok: false, reason: "no_spell_mimic", key };
  const verdict = R.classify(sourceItem, species);
  if (!verdict.learnable) return { ok: false, reason: "not_learnable", verdict, key };
  if (!R.speciesAllowed(species, st.mastery.species)) return { ok: false, reason: "species_locked", verdict, key };
  if (st.known.some((k) => k.key === key)) return { ok: false, reason: "known", verdict, key };
  if (st.stash[key]) return { ok: false, reason: "stashed", verdict, key };
  if (combatId && st.declined.combatId === combatId && st.declined.keys.includes(key)) return { ok: false, reason: "declined", verdict, key };
  const learnerLevel = Number(actor?.system?.props?.level ?? 0) || 0;
  return { ok: true, verdict, key, dl: R.dlFor(level, learnerLevel), needSlots: Math.max(0, verdict.slots - st.free) };
}

// ── the learned copy's text (house style: effect only; cost/target/check live in the data fields) ──
function link(kind, name) {
  if (!name) return "";
  try {
    const doc = kind === "Item" ? game.items?.getName?.(name) : game.journal?.getName?.(name);
    if (doc) return `<a class="content-link" data-uuid="${kind}.${doc.id}" data-id="${doc.id}" data-type="${kind}">${name}</a>`;
  } catch { /* plain text below */ }
  return name;
}
const chanceOf = (props, status) => {
  for (const r of Object.values(props?.reaction_config_table ?? {})) {
    const m = String(r?.condition_formula ?? "").match(/chance\((\d+)\)/i);
    if (m) return Number(m[1]);
  }
  // the capped rider (mimic-rules riderCap): "50", or "min(25, <monster formula>)" read as its cap
  for (const r of Object.values(props?.effect_table ?? {})) {
    if (r?.effect_kind !== "apply_ae" || String(r.ae_template_ref ?? "").trim() !== status) continue;
    const m = String(r.ae_chance_percent ?? "").trim().match(/^(?:min\(\s*)?(\d+)/);
    if (m) return Math.min(100, Number(m[1]));
  }
  return 100;
};
export function copyDescription(copyProps, verdict) {
  if (verdict.kind === "profile" && verdict.profile?.text) return `<p>${verdict.profile.text}</p>`;
  const lines = [];
  const statuses = String(verdict.status ?? "").split(" + ").map((s) => s.trim()).filter(Boolean);
  const pct = chanceOf(copyProps, statuses[0]);
  const inflict = statuses.length
    ? `${pct < 100 ? `${pct}% chance to inflict` : "Inflicts"} ${statuses.map((s) => link("JournalEntry", s)).join(" and ")}.` : "";
  if (copyProps.damage_bonus) {
    const el = String(copyProps.type_damage ?? "").trim();
    const elName = el ? el[0].toUpperCase() + el.slice(1).toLowerCase() : "";
    lines.push(`Deals <strong>【HR + ${copyProps.damage_bonus}】</strong>${elName ? link("Item", elName) : ""}&nbsp;damage.${inflict ? " " + inflict : ""}`);
  } else if (inflict) lines.push(inflict);
  return lines.map((l) => `<p>${l}</p>`).join("");
}

/** The data of the learned copy, ready for createEmbeddedDocuments. */
export function buildLearnedData(actor, sourceItem, verdict, { creature = "", species = "", level = 0, actorUuid = "" } = {}) {
  const data = typeof sourceItem.toObject === "function" ? sourceItem.toObject() : JSON.parse(JSON.stringify(sourceItem));
  delete data._id;
  // The creature's action as it was: a forget puts the spell back in Seen, and a rest retry learns from this copy.
  const sourceData = JSON.parse(JSON.stringify(data));
  if (sourceData.flags?.[MOD]) delete sourceData.flags[MOD][BOOK];
  const props = R.buildCopyProps(data.system?.props ?? {}, verdict, attrPairOf(actor));
  props.skill_tags = `chimerist ${R.speciesKey(species)}`;
  props.description = copyDescription(props, verdict);
  data.system = { ...(data.system ?? {}), props, uniqueId: "" };
  // a monster item's own effects (passives, legacy copies) are not part of the spell, unless a hand profile keeps its
  // legacy on-hit table (Sleep, Float, Invisibility: the effect it copies lives on the item)
  if (!(verdict.kind === "profile" && verdict.profile?.legacy === true)) data.effects = [];
  data.flags = { ...(data.flags ?? {}) };
  data.flags[MOD] = { ...(data.flags[MOD] ?? {}) };
  delete data.flags[MOD][R.FLAG];
  data.flags[MOD][R.FLAG] = { learned: {
    key: R.spellKey(sourceItem.name), tier: verdict.tier, slots: verdict.slots, kind: verdict.kind, at: Date.now(),
    source: { name: sourceItem.name, creature, species: R.speciesKey(species), level: Number(level) || 0, actorUuid, itemId: sourceItem.id ?? sourceItem._id ?? "", data: sourceData },
  } };
  return data;
}

// ── writes (GM) ────────────────────────────────────────────────────────────
const gmOnly = () => { if (!game.user?.isGM) throw new Error(`${TAG} spell book writes run on the GM`); };

async function setBook(actor, patch) {
  const cur = readBook(actor);
  await actor.update({ [`flags.${MOD}.${BOOK}`]: { ...cur, ...patch } });
}

/** Note a spell as seen (Rule 3). Kept until it is learned. */
export async function markSeen(actor, sourceItem, { creature = "", species = "", level = 0, sourceUuid = "", dl = null } = {}) {
  gmOnly();
  const key = R.spellKey(sourceItem?.name);
  const book = readBook(actor);
  if (book.seen[key] || bookState(actor).known.some((k) => k.key === key)) return false;
  // `data`: a copy of the action itself. The creature is usually an unlinked token that is gone after the battle, and
  // the rest retry (Wave 2) learns from this copy.
  const data = typeof sourceItem.toObject === "function" ? sourceItem.toObject() : JSON.parse(JSON.stringify(sourceItem));
  book.seen[key] = { name: sourceItem.name, img: sourceItem.img ?? "", creature, species: R.speciesKey(species), level: Number(level) || 0, sourceUuid, dl, data };
  await setBook(actor, { seen: book.seen });
  return true;
}

/** The Seen entries as learnable sources: { key, entry, item } where item is the stored copy (or null for old entries). */
export function seenSources(actor) {
  return Object.entries(readBook(actor).seen).map(([key, entry]) => ({ key, entry, item: entry?.data ?? null }));
}

/** Drop one Seen entry (learned elsewhere, or no longer learnable). */
export async function unsee(actor, key) {
  gmOnly();
  if (!readBook(actor).seen[key]) return false;
  await actor.update({ [`flags.${MOD}.${BOOK}.seen.-=${key}`]: null });
  return true;
}

/** "Not now": no more prompts for this spell in this battle. */
export async function decline(actor, key, combatId) {
  gmOnly();
  const book = readBook(actor);
  const keys = book.declined.combatId === combatId ? [...new Set([...book.declined.keys, key])] : [key];
  await setBook(actor, { declined: { combatId, keys } });
}

/** Forget a learned spell (free at the learn prompt): it goes back to Seen. */
export async function forget(actor, key) {
  gmOnly();
  const item = itemsOf(actor).find((i) => learnedOf(i)?.key === key);
  if (!item) return false;
  const l = learnedOf(item);
  const book = readBook(actor);
  book.seen[key] = { name: l.source?.name ?? item.name, img: item.img ?? "", creature: l.source?.creature ?? "", species: l.source?.species ?? "", level: l.source?.level ?? 0, sourceUuid: l.source?.actorUuid ?? "", dl: null, data: l.source?.data ?? null };
  await actor.deleteEmbeddedDocuments("Item", [item.id]);
  await setBook(actor, { seen: book.seen });
  return true;
}

/**
 * Learn: forget what must go, then create the copy. Re-checks everything (the prompt may be stale).
 * @returns {{ ok, reason?, item? }}
 */
export async function learn(actor, sourceItem, creature = {}, { forgetKeys = [] } = {}) {
  gmOnly();
  const c = canLearn(actor, sourceItem, creature);
  if (!c.ok) return { ok: false, reason: c.reason };
  const st = bookState(actor);
  const freed = forgetKeys.reduce((n, k) => n + (Number(st.known.find((x) => x.key === k)?.slots) || 0), 0);
  if (c.needSlots > freed) return { ok: false, reason: "no_room", need: c.needSlots };
  for (const k of forgetKeys) await forget(actor, k);
  const data = buildLearnedData(actor, sourceItem, c.verdict, creature);
  const [item] = await actor.createEmbeddedDocuments("Item", [data]);
  if (readBook(actor).seen[c.key]) await actor.update({ [`flags.${MOD}.${BOOK}.seen.-=${c.key}`]: null });
  console.log(`${TAG} ${actor.name} learned ${item?.name} (${c.verdict.tier})`);
  return { ok: true, item };
}

/** Put learned spells aside (a Spell Mimic refund or a Mastery unlearn). They come back with wake(). */
export async function stash(actor, keys) {
  gmOnly();
  const book = readBook(actor);
  const items = itemsOf(actor).filter((i) => keys.includes(learnedOf(i)?.key));
  for (const i of items) book.stash[learnedOf(i).key] = i.toObject();
  if (!items.length) return 0;
  await setBook(actor, { stash: book.stash });
  await actor.deleteEmbeddedDocuments("Item", items.map((i) => i.id));
  return items.length;
}

/** Bring stashed spells back while there is room and their Species is allowed (a level re-bought). */
export async function wake(actor) {
  gmOnly();
  const st = bookState(actor);
  let free = st.free;
  const back = [];
  for (const [key, data] of Object.entries(st.stash)) {
    const l = data?.flags?.[MOD]?.[R.FLAG]?.learned;
    const slots = Number(l?.slots) || 1;
    if (slots > free || !R.speciesAllowed(l?.source?.species, st.mastery.species)) continue;
    back.push({ key, data: { ...data, _id: undefined } });
    free -= slots;
  }
  if (!back.length) return [];
  for (const b of back) delete b.data._id;
  await actor.createEmbeddedDocuments("Item", back.map((b) => b.data));
  const upd = {};
  for (const b of back) upd[`flags.${MOD}.${BOOK}.stash.-=${b.key}`] = null;
  await actor.update(upd);
  return back.map((b) => b.data.name);
}

/** Learned spells whose Species is no longer allowed (a Mastery unlearned), plus the slots over the limit. */
export function overflowAfter(actor, { sl, masteryCount, masterySpecies }) {
  const st = bookState(actor);
  const cap = R.capFor(sl ?? st.sl, masteryCount ?? st.mastery.count);
  const allowed = masterySpecies ?? st.mastery.species;
  const locked = st.known.filter((k) => !R.speciesAllowed(k.source?.species, allowed));
  const keepUsed = st.known.filter((k) => !locked.includes(k)).reduce((n, k) => n + (Number(k.slots) || 1), 0);
  return { cap, locked: locked.map((k) => k.key), overSlots: Math.max(0, keepUsed - cap) };
}

/**
 * What a staged level-up change would leave too little room for, so the window can ask which spells to put aside
 * (the player picks; user 12-03). Read-only, runs on the player's client.
 * @param {{ mimicRefunds?: number, masteryUnlearns?: number }} change  staged Spell Mimic refunds / Chimeric Mastery takes given back
 * @returns {null | { over: number, cap: number, locked: {key,name}[], pool: {key,name,img,tier,slots,creature}[] }}
 *   null = nothing to ask: everything fits, or Spell Mimic drops to 0 and every spell goes aside anyway.
 */
export function asideNeeded(actor, { mimicRefunds = 0, masteryUnlearns = 0 } = {}) {
  const st = bookState(actor);
  if (!st.known.length) return null;
  const sl = Math.max(0, st.sl - (Number(mimicRefunds) || 0));
  if (sl <= 0) return null;
  let count = st.mastery.count, species = [...st.mastery.species];
  const cm = skillOf(actor, SKILL.MASTERY);
  if (cm && masteryUnlearns > 0) {
    const after = Math.max(0, levelOf(cm) - masteryUnlearns);
    if (after === 0) { count = 0; species = []; }
    else {
      const back = new Set(lastTakePicks(cm, 2 * masteryUnlearns).map((p) => R.speciesKey(p.label ?? p.key)));
      species = species.filter((k) => !back.has(R.speciesKey(k)));
      count = after;
    }
  }
  const o = overflowAfter(actor, { sl, masteryCount: count, masterySpecies: species });
  if (o.overSlots <= 0) return null;
  const lockedSet = new Set(o.locked);
  return {
    over: o.overSlots, cap: o.cap,
    locked: st.known.filter((k) => lockedSet.has(k.key)).map((k) => ({ key: k.key, name: k.name })),
    pool: st.known.filter((k) => !lockedSet.has(k.key)).map((k) => ({ key: k.key, name: k.name, img: k.img, tier: k.tier ?? "",
      slots: Number(k.slots) || 1, creature: k.source?.creature ?? "" })),
  };
}

/**
 * Bring the book in line with the skills (Rule 8, Forget me Nut): run after any Spell Mimic / Chimeric Mastery change.
 * Learned spells whose Species is no longer unlocked are stashed, then the player's picks (aside: spell keys, chosen in
 * the level-up window), then the most recently learned, until the rest fit the limit (SL 0 = all of them); afterwards
 * stashed spells come back while there is room.
 * @param {{ aside?: string[] }} [opts]
 * @returns {{ stashed: string[], woke: string[] }}
 */
export async function reconcile(actor, { aside = [] } = {}) {
  gmOnly();
  const o = overflowAfter(actor, {});
  const st = bookState(actor);
  const out = [...o.locked];
  if (o.overSlots > 0) {
    let over = o.overSlots;
    const picked = new Set(Array.isArray(aside) ? aside : []);
    const keep = st.known.filter((k) => !o.locked.includes(k.key))
      .sort((a, b) => (picked.has(b.key) - picked.has(a.key)) || ((Number(b.at) || 0) - (Number(a.at) || 0)));
    for (const k of keep) { if (over <= 0) break; out.push(k.key); over -= Number(k.slots) || 1; }
  }
  const names = st.known.filter((k) => out.includes(k.key)).map((k) => k.name);
  if (out.length) await stash(actor, out);
  const woke = await wake(actor);
  if (names.length || woke.length) console.log(`${TAG} ${actor.name}: stashed [${names.join(", ")}], back [${woke.join(", ")}]`);
  return { stashed: names, woke };
}

// ── the Learnable flag on a monster action (Rule 2) ────────────────────────
/**
 * Set an action's Learnable flag. mode: "auto" | "learnable" | "not"; profile: { tier, cost, damage, status, text } or null.
 * "auto" with no profile clears the flag (the default needs nothing stored).
 * @param {Item|string} itemOrUuid
 */
export async function setLearnable(itemOrUuid, mode = "auto", profile = undefined) {
  gmOnly();
  const item = typeof itemOrUuid === "string" ? await fromUuid(itemOrUuid) : itemOrUuid;
  if (!item) throw new Error(`${TAG} no item ${itemOrUuid}`);
  if (!["auto", "learnable", "not"].includes(mode)) throw new Error(`${TAG} mode must be auto, learnable or not`);
  const cur = R.mimicFlagOf(item);
  const prof = profile === undefined ? cur.profile : profile;
  if (mode === "auto" && !prof) return item.unsetFlag(MOD, R.FLAG);
  return item.setFlag(MOD, R.FLAG, { mode, ...(prof ? { profile: prof } : {}) });
}

/** Every creature action in the world (sidebar actors), with its verdict: the GM audit behind the review list. */
export function audit({ onlyUnclear = false } = {}) {
  const rows = [];
  for (const a of game.actors ?? []) {
    const p = a.system?.props ?? {};
    if (p.npc_rank === undefined) continue;
    for (const it of a.items) {
      const q = it.system?.props ?? {};
      if (!/\bMP\b/i.test(String(q.cost ?? "")) && q.skill_type !== "Spell") continue;
      const v = R.classify(it, p.species);
      const unclear = !v.learnable && ["not_a_spell", "needs_profile"].includes(v.reason);
      if (onlyUnclear && !unclear) continue;
      rows.push({ actor: a.name, species: p.species, level: p.level, action: it.name, type: q.skill_type, mode: R.mimicFlagOf(it).mode,
        learnable: v.learnable, reason: v.reason ?? "", tier: v.tier ?? "", uuid: it.uuid });
    }
  }
  return rows;
}

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.mimic = {
    rules: R, bookState, canLearn, learn, forget, markSeen, seenSources, unsee, decline, stash, wake, overflowAfter,
    attrPairOf, masteryOf, buildLearnedData, copyDescription, learnedOf, setLearnable, audit, reconcile, asideNeeded,
  };
}
Hooks.once("init", registerApi);

// Forget me Nut / level-up: the limit follows Spell Mimic's SL and Chimeric Mastery's takes (levelup-hooks.js, GM-side)
onSkillChange(async ({ actor, key, asideKeys }) => {
  if (key !== SKILL.MIMIC && key !== SKILL.MASTERY) return;
  const st = bookState(actor);
  if (!st.known.length && !Object.keys(st.stash).length) return;
  await reconcile(actor, { aside: asideKeys ?? [] });
});
