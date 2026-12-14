// mutant-forms.js — the Mutant's therioforms (Techno Fantasy Atlas, 2026-12-15).
//
// The forms are buff AEs on the Mutant, one per form, all named after the form and all flagged
//   flags.fabula-ultima-companion.tfaForm = "<form id>"     (e.g. "pyrophora")
// That flag is what the lasting looks on the battler read (the animation port): every live AE carrying it is one
// manifested form. Theriomorphosis's chain applies them, Genoclepsis's chain applies the GM's picks, and the end rules
// (Guard, KO, a new transformation, battle end without the 10 MP) remove them. The rows themselves are authored by
// data-migrations/2026-12-15-tfa-mutant.js; this file only holds what rows cannot: the Genoclepsis picker's
// suggestions from the NPC's Species (menu_dynamic_source "therioforms") and the Species reveal line.
const NS = "fabula-ultima-companion";

// Book p.156-157 "Genoclepsis suggestions" (quoted as printed), and the Species each one points at.
export const THERIOFORMS = Object.freeze([
  { id: "amphibia",      name: "Amphibia",      species: ["beast", "monster"], hint: "Frogs, salamanders, regenerating creatures, aquatic monsters." },
  { id: "arpaktida",     name: "Arpaktida",     species: ["beast"], hint: "Wolves, birds of prey, creatures with sharp hunting senses." },
  { id: "dynamotheria",  name: "Dynamotheria",  species: ["beast", "monster"], hint: "Bears, dinosaurs, creatures of massive size and strength." },
  { id: "electrophora",  name: "Electrophora",  species: ["elemental", "construct"], hint: "Electric creatures, lightning elementals, robots." },
  { id: "neurophagodia", name: "Neurophagodia", species: ["undead", "demon", "monster"], hint: "Parasites, undead, creatures who feed on souls." },
  { id: "placophora",    name: "Placophora",    species: ["beast", "construct"], hint: "Crustaceans, turtles, armored creatures and vehicles." },
  { id: "pneumophora",   name: "Pneumophora",   species: ["monster", "construct"], hint: "Jet-propulsion mollusks, great winged beasts, rockets." },
  { id: "polypoda",      name: "Polypoda",      species: ["monster", "plant"], hint: "Squids, octopi, creatures with tendrils or vines." },
  { id: "pterotheria",   name: "Pterotheria",   species: ["beast"], hint: "Bats, birds, winged insects, flying creatures." },
  { id: "pyrophora",     name: "Pyrophora",     species: ["elemental", "beast"], hint: "Bombardier beetles, pistol shrimps, fire elementals." },
  { id: "tachytheria",   name: "Tachytheria",   species: ["beast"], hint: "Cats, gazelles, hares, creatures that are agile and quick." },
  { id: "toxicophora",   name: "Toxicophora",   species: ["beast", "monster"], hint: "Spiders, snakes, toxic slimes and other venomous creatures." },
]);

const SUGGEST_COLOR = "#7fd99a";

const speciesOf = (actor) => String(actor?.flags?.[NS]?.species_override ?? actor?.system?.props?.species ?? "").trim();
const title = (s) => s.toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** The manifested forms on an actor: [{ id, name, aeId }] from the tfaForm flag. */
export function manifestedForms(actor) {
  const out = [];
  for (const e of actor?.effects ?? []) {
    const id = e?.flags?.[NS]?.tfaForm;
    if (id && !e.disabled) out.push({ id: String(id), name: e.name, aeId: e.id });
  }
  return out;
}

/**
 * menu_dynamic_source "therioforms": the authored option rows (menu_option_refs, one per form in THERIOFORMS order),
 * re-labelled, with the forms the book suggests for the trigger subject's Species first and highlighted.
 * `findRow(label)` resolves an authored effect row on the carrier.
 */
export function buildTherioformMenuOptions(row, ctx, findRow) {
  const refs = String(row.menu_option_refs ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const subjectUuid = String(ctx?.payload?.subjectActorUuid ?? "").trim();
  let subject = null;
  try { subject = subjectUuid ? fromUuidSync(subjectUuid) : null; } catch { subject = null; }
  if (subject?.actor) subject = subject.actor;
  const species = speciesOf(subject).toLowerCase();
  const list = THERIOFORMS.map((f, i) => ({ f, ref: refs[i] ?? null, suggested: !!species && f.species.includes(species) }))
    .filter((x) => x.ref);
  list.sort((a, b) => Number(b.suggested) - Number(a.suggested));
  const options = [], optionRows = [];
  for (const { f, ref, suggested } of list) {
    const r = findRow(ref);
    if (!r) continue;
    const icon = game.items?.find?.((i) => i.name === f.name && i.system?.props?.class === "Mutant")?.img ?? null;
    options.push({ label: f.name, description: suggested ? `Suggested for ${title(species)}. ${f.hint}` : f.hint, icon, disabled: false,
      ...(suggested ? { color: SUGGEST_COLOR } : {}) });
    optionRows.push(r);
  }
  return { options, optionRows };
}

// ── The lasting-look flag (animation port, scripts/tfa/tfa-flags.js FLAG_FORMS) ──────────────────────────
// actor.flags[NS].tfaForms = { forms: [form id] } mirrors the live form AEs. Every way a form starts or ends (the
// Theriomorphosis / Genoclepsis chains, Guard, KO, the battle-end fade, the 10 MP carry keeping them) goes through
// the AEs, so the flag follows the AEs: one active GM rewrites it whenever a tfaForm AE appears or goes.
const FLAG_FORMS = "tfaForms";
async function syncFormsFlag(actor) {
  if (!actor || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return;
  const forms = [...new Set(manifestedForms(actor).map((f) => f.id))].sort();
  const have = actor.flags?.[NS]?.[FLAG_FORMS]?.forms ?? [];
  if (JSON.stringify([...have].sort()) === JSON.stringify(forms)) return;
  try {
    if (forms.length) await actor.setFlag(NS, FLAG_FORMS, { forms });
    else if (actor.flags?.[NS]?.[FLAG_FORMS] !== undefined) await actor.unsetFlag(NS, FLAG_FORMS);
  } catch (e) { console.warn("[mutant-forms] tfaForms flag sync failed", e); }
}
const isFormAe = (e) => !!e?.flags?.[NS]?.tfaForm && e.parent?.documentName === "Actor";
if (!globalThis.__fuMutantFormsHooks) {
  globalThis.__fuMutantFormsHooks = true;
  Hooks.on("createActiveEffect", (e) => { if (isFormAe(e)) syncFormsFlag(e.parent); });
  Hooks.on("deleteActiveEffect", (e) => { if (isFormAe(e)) syncFormsFlag(e.parent); });
  Hooks.on("updateActiveEffect", (e, d) => { if (isFormAe(e) && "disabled" in (d ?? {})) syncFormsFlag(e.parent); });
}
export { syncFormsFlag };

/** The Species reveal line(s) for show_species: "{w:Name} is a Beast." */
export function speciesLines(tokens) {
  const lines = [];
  for (const t of tokens ?? []) {
    const a = t?.actor ?? t?.document?.actor ?? null;
    if (!a) continue;
    const name = String(t?.name ?? a.name ?? "").replace(/[{}]/g, "");
    const sp = speciesOf(a);
    lines.push(sp ? `{w:${name}} is ${/^[aeiou]/i.test(sp) ? "an" : "a"} ${title(sp)}.` : `{w:${name}} has no Species to learn.`);
  }
  return lines;
}
