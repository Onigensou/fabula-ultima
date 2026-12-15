/**
 * Pulse of the Maggots on / off cue (approved mockup take nc_pulse, plan page 748dce6d r2-r3): plays when a Necromancer
 * who owns the Heroic goes from 0 to 1+ Grave Points (on) or from 1+ to 0 (off), during a battle. Watches the Grave Points
 * AE (charges in flags.<ns>.charges): create / update / delete. ONE GM plays it (FUCompanion.isPrimaryGM), the cinematic
 * itself replicates as every other take does. The Heroic's affinities are the logic side's (feat/necromancer); this file
 * only reads the counter.
 */
import { NS, GRAVE_AE, PULSE_SKILL, playNecroTake } from "./necro-anim.js";

const isMainGM = () => (typeof globalThis.FUCompanion?.isPrimaryGM === "function" ? globalThis.FUCompanion.isPrimaryGM() : !!game.user?.isGM);
const inBattle = () => { try { return !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.(); } catch { return false; } };
const charges = (data) => Number(data?.flags?.[NS]?.charges ?? 0) || 0;
const owns = (a) => (a?.items?.contents ?? []).some((i) => i.name === PULSE_SKILL);
const OLD = new Map();   // effect uuid → charges before the update

/** the take for a change from `was` to `now` charges, or null */
export function pulseSwitch(was, now) {
  if (was < 1 && now >= 1) return "nc_pulse:on";
  if (was >= 1 && now < 1) return "nc_pulse:off";
  return null;
}
function cue(effect, was, now) {
  const actor = effect?.parent;
  if (effect?.name !== GRAVE_AE || actor?.documentName !== "Actor" || !owns(actor)) return;
  if (!isMainGM() || !inBattle()) return;
  const take = pulseSwitch(was, now);
  if (take) playNecroTake({ actor, skill: PULSE_SKILL, take }).catch((e) => console.warn("[necro] pulse cue failed", e));
}

let _on = false;
export function initNecroPulseCue() {
  if (_on) return; _on = true;
  Hooks.on("preUpdateActiveEffect", (effect) => { if (effect?.name === GRAVE_AE) OLD.set(effect.uuid, charges(effect)); });
  Hooks.on("updateActiveEffect", (effect) => {
    if (effect?.name !== GRAVE_AE) return;
    const was = OLD.has(effect.uuid) ? OLD.get(effect.uuid) : charges(effect); OLD.delete(effect.uuid);
    cue(effect, effect.disabled ? 0 : was, effect.disabled ? 0 : charges(effect));
  });
  Hooks.on("createActiveEffect", (effect) => cue(effect, 0, effect.disabled ? 0 : charges(effect)));
  Hooks.on("deleteActiveEffect", (effect) => cue(effect, effect.disabled ? 0 : charges(effect), 0));
}
