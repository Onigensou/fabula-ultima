/**
 * Languages: which tongues a creature understands (user 2026-12-15, Necromancer r1 note: "track it now so it can be
 * used later", like the D&D 5e Languages box). Polyglot text (a line only understanding characters can read) is a later
 * feature; this file is the data it will read.
 *
 * A creature's languages = the union of:
 *  - its Species default: an NPC speaks its Species' tongue (Undead, Demon, Elemental, Beast, Plant, Construct, Dragon);
 *    humanoids and every Player Character speak Common;
 *  - its own list: flags.fabula-ultima-companion.languages (GM- or player-added names);
 *  - every active effect that grants one: flags.fabula-ultima-companion.grantsLanguages ["Undead"] on the effect
 *    (Children of the Grave's "Speaks with the Dead" AE). Item effects count when they apply to the actor.
 * The language list the GM can pick from = BASE + the names in the world setting "languagesExtra".
 * API: FUCompanion.api.languages
 */
const NS = "fabula-ultima-companion";
export const BASE_LANGUAGES = ["Common", "Undead", "Demon", "Elemental", "Beast", "Plant", "Construct", "Dragon"];
const SPECIES_TONGUE = { undead: "Undead", demon: "Demon", elemental: "Elemental", beast: "Beast", plant: "Plant", construct: "Construct", dragon: "Dragon", humanoid: "Common", monster: null };

const norm = (s) => String(s ?? "").trim();
const key = (s) => norm(s).toLowerCase();
const isNpc = (a) => { const p = a?.system?.props ?? {}; return !!(norm(p.npc_rank) || norm(p.species)); };
const speciesOf = (a) => key(a?.flags?.[NS]?.species_override ?? a?.system?.props?.species).replace(/_/g, " ");

export function knownLanguages() {
  let extra = [];
  try { extra = String(game.settings.get(NS, "languagesExtra") ?? "").split(/[,\n]+/).map(norm).filter(Boolean); } catch (e) { /* not registered yet */ }
  const out = [];
  for (const l of [...BASE_LANGUAGES, ...extra]) if (!out.some((x) => key(x) === key(l))) out.push(l);
  return out;
}

/** [{ name, from: "Species" | "Own" | <effect name>, img }] — every language and where it comes from. */
export function languageSources(actor) {
  const out = [];
  const add = (name, from, img = null) => { const n = norm(name); if (n) out.push({ name: n, from, img }); };
  if (!actor) return out;
  if (isNpc(actor)) add(SPECIES_TONGUE[speciesOf(actor)] ?? null, "Species");
  else add("Common", "Everyone");
  for (const l of actor.flags?.[NS]?.languages ?? []) add(l, "Own");
  const effects = actor.appliedEffects ?? actor.effects?.contents ?? [...(actor.effects ?? [])];
  for (const e of effects) {
    if (e?.disabled) continue;
    for (const l of e?.flags?.[NS]?.grantsLanguages ?? []) add(l, e.parent?.documentName === "Item" ? e.parent.name : e.name, e.parent?.img ?? e.img);
  }
  // CSB: a transfer effect on an owned skill may not show in appliedEffects; read the items too.
  for (const it of actor.items ?? []) for (const e of it.effects ?? []) {
    if (e?.disabled || e?.transfer === false) continue;
    for (const l of e?.flags?.[NS]?.grantsLanguages ?? []) if (!out.some((x) => key(x.name) === key(l) && x.from === it.name)) add(l, it.name, it.img);
  }
  return out;
}

/** Unique language names the creature understands. */
export function languagesOf(actor) {
  const out = [];
  for (const s of languageSources(actor)) if (!out.some((x) => key(x) === key(s.name))) out.push(s.name);
  return out;
}
export const understands = (actor, language) => languagesOf(actor).some((l) => key(l) === key(language));
/** The tongue an NPC speaks (its Species default, else its first own language). */
export function spokenBy(npc) {
  return SPECIES_TONGUE[speciesOf(npc)] ?? norm((npc?.flags?.[NS]?.languages ?? [])[0]) ?? null;
}

export async function addLanguage(actor, name) {
  const n = norm(name);
  if (!actor || !n) return false;
  const list = [...(actor.flags?.[NS]?.languages ?? [])];
  if (list.some((x) => key(x) === key(n))) return false;
  list.push(n);
  await actor.update({ [`flags.${NS}.languages`]: list });
  return true;
}
export async function removeLanguage(actor, name) {
  const list = (actor?.flags?.[NS]?.languages ?? []).filter((x) => key(x) !== key(name));
  await actor.update({ [`flags.${NS}.languages`]: list });
}

Hooks.once("init", () => {
  try {
    game.settings.register(NS, "languagesExtra", {
      name: "Extra languages", hint: "Comma-separated language names the GM adds to the base list (Common, Undead, Demon, Elemental, Beast, Plant, Construct, Dragon).",
      scope: "world", config: true, type: String, default: "",
    });
  } catch (e) { console.warn("[FU Languages] setting", e); }
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.languages = { BASE_LANGUAGES, knownLanguages, languageSources, languagesOf, understands, spokenBy, addLanguage, removeLanguage };
});
