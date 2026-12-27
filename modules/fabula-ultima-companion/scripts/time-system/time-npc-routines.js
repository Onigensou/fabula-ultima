// ============================================================================
// Time System — NPC routines on the map (games with the time system only).
//
// Authoring model ("one token per appearance"):
//   • A scene that is a routine location carries a code:
//       flags.fabula-ultima-companion.locationCode = "T05"
//   • An NPC token placed where that NPC can be carries:
//       flags.fabula-ultima-companion.routine = { npcId: "NPC03_GOLDWYN", anchor: "desk" }
//     (anchor optional: no anchor = shown whenever the NPC is on this map)
//   • Routines live in worlds/<id>/content/time.json (time-core resolveRoutine).
//
// The primary GM shows exactly the matching tokens and hides the rest,
// on every scene with a location code, whenever the clock or the flags
// change, and once at load. Tokens keep their own events (dialogue), so an
// NPC's talk event only exists where and when the NPC does.
// ============================================================================

const MOD = "fabula-ultima-companion";
const T = () => globalThis.FU?.Time;
const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user.isGM && game.users.activeGM?.id === game.user.id);

export const sceneCode = (scene) => String(scene?.flags?.[MOD]?.locationCode ?? "").trim() || null;
export const tokenTag = (tok) => {
  const t = tok?.flags?.[MOD]?.routine ?? tok?.actor?.flags?.[MOD]?.routine ?? null;
  return t?.npcId ? { npcId: String(t.npcId), anchor: t.anchor ? String(t.anchor) : null } : null;
};

/** Should this token be visible given the resolved routine? */
export function shouldShow(resolved, code, tag) {
  if (!resolved?.present || !code || resolved.location !== code) return false;
  return !tag.anchor || !resolved.anchor || tag.anchor === resolved.anchor;
}

/** { npcId -> resolved } for the current time. */
function resolvedMap() {
  const Time = T();
  const out = new Map();
  for (const r of Time.core.resolveAll(Time.routines, Time.context())) out.set(r.npcId, r);
  return out;
}

let busy = false, again = false;
async function apply(reason = "") {
  const Time = T();
  if (!Time?.enabled || !game.user.isGM || !isPrimary()) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    const map = resolvedMap();
    let changed = 0;
    for (const scene of game.scenes) {
      const code = sceneCode(scene);
      if (!code) continue;
      const updates = [];
      for (const tok of scene.tokens) {
        const tag = tokenTag(tok);
        if (!tag || !map.has(tag.npcId)) continue;
        const hidden = !shouldShow(map.get(tag.npcId), code, tag);
        if (tok.hidden !== hidden) updates.push({ _id: tok.id, hidden });
      }
      if (updates.length) { await scene.updateEmbeddedDocuments("Token", updates, { fuRoutine: true, animate: false }); changed += updates.length; }
    }
    if (changed) console.debug(`[FU.Time] routines: ${changed} token(s) shown/hidden (${reason})`);
  } catch (e) {
    console.error("[FU.Time] routine apply failed", e);
  } finally {
    busy = false;
    if (again) { again = false; apply("queued"); }
  }
}

/** Where is this NPC right now? { present, location, anchor, activity } (Leads page, dialogue). */
function where(npcId) {
  return resolvedMap().get(npcId) ?? null;
}

/** GM authoring helpers (console / build scripts). */
async function setLocationCode(scene, code) { return scene.update({ [`flags.${MOD}.locationCode`]: code || null }); }
async function tagToken(tokenDoc, npcId, anchor = null) { return tokenDoc.update({ [`flags.${MOD}.routine`]: { npcId, anchor } }); }

Hooks.once("fuTimeReady", () => {
  const Time = T();
  if (!Time?.enabled) return;
  Object.assign(Time, { npcWhere: where, applyRoutines: apply, setLocationCode, tagToken });
  apply("ready");
});
Hooks.on("fuTimeChanged", () => apply("time"));
// After a save load: the load writes every token back as saved (hidden included), after the party-actor pass already
// fired fuTimeChanged. A slot saved under older routines (or that race) would leave NPCs shown / hidden wrongly until the
// next period. Re-apply once the load is done (save-core.js fuSaveApplied); busy/again queues it behind a running pass.
Hooks.on("fuSaveApplied", () => apply("load"));

// Missed appointments: an override with missed.setSwitch (Goldwyn's delivery night)
// that ended with no recorded meeting leaves its switch on (the receipt + tracks).
Hooks.on("fuTimeAdvanced", async ({ from, to, steps } = {}) => {
  const Time = T();
  if (!Time?.enabled || !game.user.isGM || !isPrimary()) return;
  try {
    const ended = Time.core.endedPeriods(from, steps);
    if (!ended.length) return;
    const meetings = globalThis.FU?.Investigation?.state?.()?.meetings ?? [];
    const wasMet = (npcId, location, day, period) => meetings.some((m) => m.npcId === npcId && m.location === location && m.day === day && m.period === period);
    const ctxAt = ({ day, period }) => Time.core.context({ ...to, day, period }, Time.calendar);
    for (const m of Time.core.missedAppointments(Time.routines, ended, ctxAt, wasMet)) {
      console.log(`[FU.Time] missed: ${m.npcId} (${m.override}) on day ${m.day} ${m.period} -> ${m.setSwitch}`);
      await window.oni?.GameState?.setSwitch?.(m.setSwitch, true);
    }
  } catch (e) { console.warn("[FU.Time] missed-appointment check failed", e); }
});
// Story world events (calendar.worldEvents, time-core dueWorldEvents): offscreen changes when a period ends.
Hooks.on("fuTimeAdvanced", async ({ from, to, steps } = {}) => {
  const Time = T();
  if (!Time?.enabled || !game.user.isGM || !isPrimary()) return;
  const events = Time.calendar?.worldEvents;
  if (!Array.isArray(events) || !events.length) return;
  try {
    const GS = window.oni?.GameState;
    const sw = (n) => !!GS?.getSwitch?.(n);
    const skippedFog = (p) => !!Time.core.skippedFog?.(to ?? Time.state?.(), Time.calendar, p);
    for (const due of Time.core.dueWorldEvents(events, Time.core.endedPeriods(from, steps), sw, { skippedFog })) {
      console.log(`[FU.Time] world event: ${due.id} -> ${due.set.join(", ")}`);
      for (const name of due.set) await GS?.setSwitch?.(name, true);
      Hooks.callAll("fuWorldEvent", due);
    }
  } catch (e) { console.warn("[FU.Time] world event check failed", e); }
});
// a newly placed / retagged NPC token, or a scene that just got its code
Hooks.on("createToken", (tok) => { if (tokenTag(tok)) setTimeout(() => apply("token"), 100); });
Hooks.on("updateToken", (tok, change, opts) => { if (!opts?.fuRoutine && foundry.utils.hasProperty(change, `flags.${MOD}.routine`)) apply("token"); });
Hooks.on("updateScene", (scene, change) => { if (foundry.utils.hasProperty(change, `flags.${MOD}.locationCode`)) apply("scene"); });
Hooks.on("oniGameStateChanged", () => apply("switch"));
