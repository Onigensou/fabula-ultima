// ============================================================================
// Shared - current HP/MP never stays above a Max that just dropped (party PCs).
//
// Unequipping Max-HP gear, or losing a Max HP/MP effect, left the current pool
// above the new Max (11-28: Keren 46/37). A change that can lower a Max schedules
// ONE check per actor on the primary GM; the check runs after the burst settles,
// so a direct armor swap (off, then on) is judged on its end state only.
// Party characters only (camp-system RestAPI.getPartyActors = the DB roster).
//
// holdMaxPoolClamp(): a save load or a battle rewind restores pools, items and
// effects in stages; the clamp stands down until it releases, because a Max that
// is low only because its gear is not back yet must not cost HP.
// ============================================================================
const NS = "fabula-ultima-companion";
export const SETTLE_MS = 800;
export const RELEASE_MS = 1500;
const POOLS = [["current_hp", "max_hp"], ["current_mp", "max_mp"]];
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);

// The props to write, or null. A Max that is missing / not positive says nothing.
// Cells may be strings ("46"); blank is not a number.
export function poolClampUpdate(props) {
  const out = {};
  for (const [curKey, maxKey] of POOLS) {
    const rawCur = props?.[curKey], rawMax = props?.[maxKey];
    if (rawCur == null || rawCur === "" || rawMax == null || rawMax === "") continue;
    const cur = Number(rawCur), max = Number(rawMax);
    if (!Number.isFinite(cur) || !Number.isFinite(max) || max <= 0 || cur <= max) continue;
    out[`system.props.${curKey}`] = max;
  }
  return Object.keys(out).length ? out : null;
}

const pending = new Map();
let holds = 0;

export function holdMaxPoolClamp() {
  holds++;
  for (const t of pending.values()) clearTimeout(t);
  pending.clear();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    setTimeout(() => { holds = Math.max(0, holds - 1); }, RELEASE_MS);
  };
}

const isPrimary = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? !!game.user?.isGM;

async function check(actor) {
  try {
    if (holds > 0 || !isPrimary()) return;
    const party = (await globalThis.CampSystem?.RestAPI?.getPartyActors?.()) ?? [];
    if (!party.some((a) => a?.uuid === actor.uuid)) return;
    const update = poolClampUpdate(actor.system?.props);
    if (!update) return;
    // Not damage and not a loss anyone may react to: skips the Daydream prompt.
    await actor.update(update, { daydreamProcessed: true, fuMaxPoolClamp: true });
    console.debug(`[${NS}] max-pool clamp: ${actor.name}`, update);
  } catch (e) { console.warn(`[${NS}] max-pool clamp failed for ${actor?.name}`, e); }
}

export function scheduleMaxPoolClamp(actor) {
  if (!actor || actor.documentName !== "Actor" || holds > 0 || !isPrimary()) return;
  clearTimeout(pending.get(actor.uuid));
  pending.set(actor.uuid, setTimeout(() => { pending.delete(actor.uuid); check(actor); }, SETTLE_MS));
}

const ownerActor = (doc) => {
  const p = doc?.parent;
  return p?.documentName === "Actor" ? p : (p?.parent?.documentName === "Actor" ? p.parent : null);
};
const isGear = (item) => GEAR.has(String(item?.system?.props?.item_type ?? "").toLowerCase());

let installed = false;
export function installMaxPoolClamp() {
  if (installed || typeof Hooks === "undefined") return;
  installed = true;
  Hooks.on("updateItem", (item, changes) => {
    if (changes?.system?.props && isGear(item)) scheduleMaxPoolClamp(ownerActor(item));
  });
  Hooks.on("deleteItem", (item) => scheduleMaxPoolClamp(ownerActor(item)));
  Hooks.on("updateActiveEffect", (ae) => scheduleMaxPoolClamp(ownerActor(ae)));
  Hooks.on("deleteActiveEffect", (ae) => scheduleMaxPoolClamp(ownerActor(ae)));
  // A Max lowered directly (stat respec, level change on the sheet).
  Hooks.on("updateActor", (actor, changes, options) => {
    const p = changes?.system?.props;
    if (!p || options?.fuMaxPoolClamp) return;
    // A write that touches only the pools themselves cannot lower a Max.
    if (Object.keys(p).every((k) => k === "current_hp" || k === "current_mp")) return;
    scheduleMaxPoolClamp(actor);
  });
}

// Classic scripts (save-core.js) cannot import.
if (typeof globalThis !== "undefined") globalThis.FUCompanionMaxPoolClamp = { hold: holdMaxPoolClamp };
