/**
 * Esper · Mutant · Pilot (Techno Fantasy Atlas): the flag names the animation side reads. ONE place: the logic side
 * (Pilot vehicle panel / Garage, Mutant Theriomorphosis) writes these, the battler layers (tfa-layers.js) and the take
 * router (tfa-anim.js) read them. All on the ACTOR, scope NS.
 *
 *  FLAG_VEHICLE  actor.flags[NS].tfaVehicle = {
 *                  driving: bool,                          the Pilot is in the vehicle now (the layer shows it)
 *                  frame:   "steed" | "exo" | "mecha",     the active frame
 *                  look:    { [frame]: { img, size } }     Garage → Vehicle look: the character's own art per frame
 *                                                          (img blank = the class art; size % = the page's Vehicle size)
 *                }
 *  FLAG_FORMS    actor.flags[NS].tfaForms = { forms: [therioform keys] }   the Mutant's active therioforms (lasting looks),
 *                keys = the page's MU_FORMS: amphibia arpaktida dynamotheria electrophora neurophagodia placophora
 *                pneumophora polypoda pterotheria pyrophora tachytheria toxicophora
 *  FLAG_FORM_LOOK actor.flags[NS].tfaFormLook = { img, size }   Mutant class page → Therioform look: the character's own
 *                therioform art; while any form is active it stands in for the battler (img blank = the form overlays)
 *  PLAN_VAR      ar.preActivateVars.tfa_plan (JSON string): the action's take fields, set by a skill's chain
 *                (see the field list in tools/move-engine/moves/tfa/game.js); wins over what tfa-anim.js reads itself
 */
export const NS = "fabula-ultima-companion";
export const FLAG_VEHICLE = "tfaVehicle";
export const FLAG_FORMS = "tfaForms";
export const FLAG_FORM_LOOK = "tfaFormLook";
export const PLAN_VAR = "tfa_plan";
export const FRAMES = ["steed", "exo", "mecha"];
export const FORMS = ["amphibia", "arpaktida", "dynamotheria", "electrophora", "neurophagodia", "placophora", "pneumophora", "polypoda", "pterotheria", "pyrophora", "tachytheria", "toxicophora"];

/** the actor's vehicle state, normalized: { driving, frame, img, size } (img "" = the class art, size 100 = as drawn) */
export function vehicleOf(actor) {
  const v = actor?.getFlag?.(NS, FLAG_VEHICLE) ?? actor?.flags?.[NS]?.[FLAG_VEHICLE] ?? null;
  const frame = FRAMES.includes(String(v?.frame ?? "")) ? String(v.frame) : null;
  const look = (frame && v?.look?.[frame]) || {};
  const size = Number(look.size);
  return { driving: !!(v?.driving && frame), frame, img: String(look.img ?? "").trim(), size: Number.isFinite(size) && size > 0 ? size : 100 };
}
/** the actor's therioform art, normalized: { img, size } (img "" = no art: the form overlays play; size 100 = battler height) */
export function formLookOf(actor) {
  const v = actor?.getFlag?.(NS, FLAG_FORM_LOOK) ?? actor?.flags?.[NS]?.[FLAG_FORM_LOOK] ?? null;
  const size = Number(v?.size);
  return { img: String(v?.img ?? "").trim(), size: Number.isFinite(size) && size > 0 ? size : 100 };
}
/** the actor's lasting therioforms: [form key] (unknown keys dropped). The live form AEs (flags[NS].tfaForm, the Mutant
 *  logic's truth) first: the tfaForms mirror is rewritten by the GM a moment after them; the mirror when no AE says. */
export function formsOf(actor) {
  let live = [];
  try { live = (actor?.effects?.contents ?? [...(actor?.effects ?? [])]).filter((e) => !e.disabled && e.flags?.[NS]?.tfaForm).map((e) => String(e.flags[NS].tfaForm).toLowerCase()); } catch { live = []; }
  const v = actor?.getFlag?.(NS, FLAG_FORMS) ?? actor?.flags?.[NS]?.[FLAG_FORMS] ?? null;
  const list = live.length ? live : (Array.isArray(v?.forms) ? v.forms : []).map((s) => String(s).toLowerCase());
  return [...new Set(list)].filter((s) => FORMS.includes(s));
}
