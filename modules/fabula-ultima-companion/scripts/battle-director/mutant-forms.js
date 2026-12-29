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
// One writer per actor. Several effects can come and go in one go (a load swaps the
// whole set): a second write must see what the first one left, or an old list wins.
const _syncing = new Map();   // actor uuid -> the running sync
function syncFormsFlag(actor) {
  if (!actor || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return Promise.resolve();
  const next = (_syncing.get(actor.uuid) ?? Promise.resolve()).then(() => writeFormsFlag(actor));
  _syncing.set(actor.uuid, next);
  next.then(() => { if (_syncing.get(actor.uuid) === next) _syncing.delete(actor.uuid); });
  return next;
}
async function writeFormsFlag(actor) {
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

// ── Battle end: keep the forms for 10 MP, or they fade ────────────────────────────────────────────────────────
// Book: "When a scene ends, if you are under the effects of Theriomorphosis, you may spend 10 Mind Points to extend
// your current therioforms to the next scene you will be in." A battle is a scene here. The Battle Director has no
// conflict_end dispatch yet (state-handlers.js STOPPED), so director-boot's stop awaits this right after the FSM halts
// (before tokens and sim clones are swept), on the one active GM: the owner is asked (their client), the GM answers for an owner who is offline; the automated playtest
// keeps them when the MP is there. Kept forms carry a "Forms Kept" receipt that Theriomorphosis's conflict_start row
// clears (forms nobody paid for end there too, as a safety net).
const PURGE = new Set(["Flying", "Grounded", "Arpaktida Spent"]);
async function fadeForms(actor) {
  const hasPtero = manifestedForms(actor).some((f) => f.id === "pterotheria");
  const ids = actor.effects.filter((e) => e.flags?.[NS]?.tfaForm || e.name === "Forms Kept" || (PURGE.has(e.name) && (e.name !== "Flying" || hasPtero))).map((e) => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}
async function keepForms(actor) {
  const mp = Number(actor.system?.props?.current_mp ?? 0) || 0;
  await actor.update({ "system.props.current_mp": Math.max(0, mp - 10) });
  const src = actor.items.find((i) => i.name === "Theriomorphosis")?.effects?.find((e) => e.name === "Forms Kept")
    ?? game.items.find((i) => i.name === "Theriomorphosis")?.effects?.find((e) => e.name === "Forms Kept");
  if (src && !actor.effects.some((e) => e.name === "Forms Kept")) {
    const d = src.toObject(); delete d._id; d.transfer = false; d.origin = actor.items.find((i) => i.name === "Theriomorphosis")?.uuid ?? null;
    await actor.createEmbeddedDocuments("ActiveEffect", [d]);
  }
}
async function askKeep(actor) {
  const mp = Number(actor.system?.props?.current_mp ?? 0) || 0;
  if (mp < 10) return false;
  if (globalThis.FUCompanion?.api?.experimental?.sim?.mode?.active) return true;
  const RC = game.modules.get(NS)?.api?.RemoteChoice;
  if (!RC?.requestChoice) return false;
  const owner = game.users.find((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER"));
  const names = manifestedForms(actor).map((f) => f.name).join(", ");
  const pick = await RC.requestChoice({ userId: owner?.id ?? game.user.id, title: "Theriomorphosis",
    bodyHtml: `<p>${actor.name}: keep ${names} into the next battle for 10 MP?</p>`, timeoutMs: 60000,
    choices: [{ id: "keep", label: "Keep them (10 MP)" }, { id: "fade", label: "Let them fade" }], cancelLabel: "Let them fade" });
  return pick?.id === "keep";
}
async function battleEndForms({ reason } = {}) {
  if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return;
  if (["rewind", "preflight-stale-cleanup", "save-load"].includes(String(reason ?? ""))) return;
  const seen = new Set(), list = [];
  for (const a of [...game.actors, ...(canvas?.scene?.tokens?.contents ?? []).map((t) => t.actor)]) {
    if (!a || seen.has(a.uuid) || !manifestedForms(a).length) continue;
    seen.add(a.uuid); list.push(a);
  }
  for (const a of list) {
    try { if (await askKeep(a)) await keepForms(a); else await fadeForms(a); }
    catch (e) { console.warn("[mutant-forms] battle-end forms failed", a?.name, e); }
  }
}
export { battleEndForms };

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
