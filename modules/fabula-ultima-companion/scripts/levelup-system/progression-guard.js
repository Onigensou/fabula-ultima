// ============================================================================
// Progression guard: Skill Points, level, EXP and class levels change only
// through the game's own systems.
//
// WHY (12-06 investigation, Keren +1 Skill Point twice, 11-21 and 12-05):
// every writer of these fields runs on the acting GM (EXP award in exp-core,
// level-up spend/refund in levelup-api, character creation in cc-api, save
// loads). A player's client never needs to write them. The CSB character sheet
// did let it: the header's SP / Level / EXP number fields and the class list's
// level column were player-editable (hover +/-), and the sheet's form holds a
// hidden copy of each value that it re-submits whenever the form is saved,
// including CSB's "save the old form before re-rendering" step. An old copy of
// SP sent back after a level-up spend gives the point back.
//
// Two parts:
//   1. GUARD (every non-GM client): `preUpdateActor` drops changes to those
//      fields from the update before it leaves the client. The rest of the
//      update (HP, notes, anything else on the sheet) still goes through.
//   2. ALARM (acting GM only): after any change touching them settles, if a
//      player character's stored SP no longer equals level + bonus - class
//      levels, and that gap changed, a whispered "Level-up ledger" line names
//      the values and who sent the last changes. Next time there is evidence.
//
// The template also has those fields locked to GM (world data), so players no
// longer see controls for them; this file is the net under that.
// ============================================================================

import { LEVELUP, num } from "./levelup-const.js";

const MOD = "fabula-ultima-companion";
const { LEVEL, SKILL_POINT, SKILL_POINT_BONUS, CLASS_LIST } = LEVELUP.PROP;
/** Header fields a player may not write (props keys). */
export const GUARDED_PROPS = Object.freeze([SKILL_POINT, LEVEL, "experience", SKILL_POINT_BONUS]);
/** How long the alarm waits after the last progression change (a spend writes the class row, then items, then the debit). */
export const ALARM_SETTLE_MS = 4000;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Remove progression writes from a player's actor update, in place.
 * `change` is the update as preUpdateActor receives it (nested, possibly with
 * dotted keys left in). `source` is the actor's stored data (`actor._source`).
 * Returns the list of what was dropped ("skill_point", "class_list.0.level", ...).
 */
export function stripProgression(change, source) {
  const dropped = [];
  if (!isObj(change)) return dropped;
  const srcProps = source?.system?.props ?? {};
  const srcRows = isObj(srcProps[CLASS_LIST]) ? srcProps[CLASS_LIST] : {};

  // Dotted keys at the top level ("system.props.skill_point", "system.props.class_list.0.level").
  for (const key of Object.keys(change)) {
    const m = /^system\.props\.(.+)$/.exec(key);
    if (!m) continue;
    const [head, row, col] = m[1].split(".");
    if (GUARDED_PROPS.includes(head) && row === undefined) { delete change[key]; dropped.push(head); continue; }
    if (head === CLASS_LIST) {
      if (row === undefined) { cleanTable(change, key, change[key], srcRows, dropped); continue; }
      if (!(row in srcRows) || col === "level" || col === "$deleted") { delete change[key]; dropped.push(`${CLASS_LIST}.${row}${col ? "." + col : ""}`); }
    }
  }

  // Nested form ({ system: { props: { ... } } }), possibly with dotted keys inside props.
  const props = change.system?.props;
  if (isObj(props)) {
    for (const key of Object.keys(props)) {
      const [head, row, col] = key.split(".");
      if (GUARDED_PROPS.includes(head) && row === undefined) { delete props[key]; dropped.push(head); continue; }
      if (head !== CLASS_LIST) continue;
      if (row === undefined) { cleanTable(props, key, props[key], srcRows, dropped); continue; }
      if (!(row in srcRows) || col === "level" || col === "$deleted") { delete props[key]; dropped.push(`${CLASS_LIST}.${row}${col ? "." + col : ""}`); }
    }
  }
  return dropped;
}

/** A whole class_list in the change: keep other columns, drop level edits, new rows and row deletions. */
function cleanTable(holder, key, table, srcRows, dropped) {
  if (!isObj(table)) { delete holder[key]; dropped.push(CLASS_LIST); return; }
  for (const row of Object.keys(table)) {
    const r = table[row];
    if (row.startsWith("-=")) { delete table[row]; dropped.push(`${CLASS_LIST}.${row}`); continue; }
    if (!(row in srcRows)) { delete table[row]; dropped.push(`${CLASS_LIST}.${row}`); continue; }
    if (!isObj(r)) continue;
    if ("$deleted" in r && !!r.$deleted !== !!srcRows[row]?.$deleted) { delete r.$deleted; dropped.push(`${CLASS_LIST}.${row}.$deleted`); }
    if ("level" in r && num(r.level, NaN) !== num(srcRows[row]?.level, NaN)) { delete r.level; dropped.push(`${CLASS_LIST}.${row}.level`); }
  }
}

/** Does this update touch any progression field? (for the alarm) */
export function touchesProgression(change) {
  if (!isObj(change)) return false;
  for (const key of Object.keys(change)) {
    const m = /^system\.props\.([^.]+)/.exec(key);
    if (m && (GUARDED_PROPS.includes(m[1]) || m[1] === CLASS_LIST)) return true;
  }
  const props = change.system?.props;
  if (!isObj(props)) return false;
  return Object.keys(props).some((k) => { const h = k.split(".")[0]; return GUARDED_PROPS.includes(h) || h === CLASS_LIST; });
}

/** Stored SP minus what it should be (level + bonus - class levels). 0 = in step. Unclamped. */
export function spDrift(props) {
  const p = props ?? {};
  const rows = isObj(p[CLASS_LIST]) ? Object.values(p[CLASS_LIST]) : [];
  const classLevels = rows.filter((r) => isObj(r) && !r.$deleted).reduce((n, r) => n + num(r.level, 0), 0);
  const expected = num(p[LEVEL], 0) + num(p[SKILL_POINT_BONUS], 0) - classLevels;
  const sp = num(p[SKILL_POINT], 0);
  return { drift: sp - expected, sp, expected, level: num(p[LEVEL], 0), classLevels };
}

/** A player character: has a class list and a player owner. */
const isTrackedPc = (actor) => !!actor?.hasPlayerOwner && isObj(actor?._source?.system?.props?.[CLASS_LIST]);

// ── install ────────────────────────────────────────────────────────────────

export function installProgressionGuard({ Hooks: H = globalThis.Hooks, game: G = () => globalThis.game } = {}) {
  const g = typeof G === "function" ? G : () => G;
  let warnedAt = 0;

  // 1. GUARD, on whichever client made the change. Foundry fires preUpdateActor only there.
  H.on("preUpdateActor", (actor, change, options, userId) => {
    const game = g();
    if (game?.user?.isGM) return;
    if (userId && userId !== game?.user?.id) return;
    const dropped = stripProgression(change, actor?._source);
    if (!dropped.length) return;
    console.warn(`[FU Progression] dropped a player-side change to ${actor?.name}: ${dropped.join(", ")}`);
    const now = Date.now();
    if (now - warnedAt > 10000) {
      warnedAt = now;
      globalThis.ui?.notifications?.info("Skill Points, level, EXP and class levels change through the Level Up window only.");
    }
  });

  // 2. ALARM, acting GM only.
  const lastDrift = new Map();   // actorId -> drift last seen settled
  const pending = new Map();     // actorId -> { timer, users:Set }
  const baseline = () => {
    for (const a of g()?.actors ?? []) if (isTrackedPc(a)) lastDrift.set(a.id, spDrift(a._source.system.props).drift);
  };
  H.once("ready", baseline);

  H.on("updateActor", (actor, change, options, userId) => {
    if (!isActingGMSafe(g())) return;
    if (!isTrackedPc(actor) || !touchesProgression(change)) return;
    if (!lastDrift.has(actor.id)) lastDrift.set(actor.id, 0);
    const p = pending.get(actor.id) ?? { timer: null, users: new Set() };
    if (userId) p.users.add(userId);
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { pending.delete(actor.id); checkActor(actor, [...p.users]); }, ALARM_SETTLE_MS);
    pending.set(actor.id, p);
  });

  async function checkActor(actor, userIds) {
    const game = g();
    const live = game?.actors?.get(actor.id) ?? actor;
    const d = spDrift(live?._source?.system?.props);
    const before = lastDrift.get(live.id) ?? 0;
    lastDrift.set(live.id, d.drift);
    if (d.drift === before || d.drift === 0) return;
    const who = userIds.map((id) => game.users?.get(id)?.name ?? id).join(", ") || "unknown";
    const text = `Skill Points out of step: has ${d.sp}, should have ${d.expected} (level ${d.level}, class levels ${d.classLevels}). Last changed by: ${who}.`;
    console.warn(`[FU Progression] ${live.name}: ${text}`);
    try {
      const gms = game.users.filter((u) => u.isGM).map((u) => u.id);
      const esc = globalThis.foundry?.utils?.escapeHTML ?? ((s) => String(s));
      const CM = globalThis.CONFIG?.ChatMessage?.documentClass ?? globalThis.ChatMessage;
      await CM.create({
        content: `<div class="fu-levelup-ledger"><strong>Level-up</strong> · ${esc(live.name)}: <span style="color:#c0392b">${esc(text)}</span></div>`,
        whisper: gms,
        speaker: { alias: "Level-up ledger" },
        flags: { [MOD]: { levelupLedger: { actorUuid: live.uuid, text, kind: "drift", drift: d.drift, userIds, at: Date.now() } } },
      });
    } catch (e) { console.error("[FU Progression] drift ledger line failed", e); }
  }

  return { lastDrift, pending, checkActor, baseline };
}

function isActingGMSafe(game) {
  if (!game?.user?.isGM) return false;
  try { if (typeof globalThis.FUCompanion?.isPrimaryGM === "function") return globalThis.FUCompanion.isPrimaryGM(); } catch { /* fall through */ }
  const active = game.users?.activeGM ?? null;
  return active ? active.id === game.user.id : true;
}

if (globalThis.Hooks && globalThis.game !== undefined && !globalThis.__FU_PROGRESSION_GUARD__) {
  globalThis.__FU_PROGRESSION_GUARD__ = installProgressionGuard();
}
