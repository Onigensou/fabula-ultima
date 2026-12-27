// ============================================================================
// Playtest Console v2 · Feedback-save loader (lane PT-F, PM ruling B6) — pure core
// ----------------------------------------------------------------------------
// No Foundry globals: node tests drive it (feedback-load-core.test.mjs).
//
//   snapshot kind  noteKind(item)        "restorable" (a save is attached) or
//                                        "diagnostic" (context + pictures only,
//                                        never loadable)
//   stamp          saveStamp(...)        what a feedback save carries about where
//                                        it was made (world, engine, content,
//                                        Foundry, save format) and the cheats in
//                                        force at capture
//   cheats         readCheats(...)       speed, skip, encounters off, forced
//                                        battle outcomes, skipped / fast-forwarded
//                                        / emergency-ended events, story edits,
//                                        checkpoint jumps: from PT-D's state and
//                                        the console log since playtest mode began
//                  cheatLines(cheats)    the same as short lines for the UI/report
//   compatibility  compatCheck(...)      { level: ok|warn|block, blockers, warnings, notes }
//   references     parseNoteRef(text)    "2026-12-27_1530/N-003", a save path from
//                                        an exported report, a note json path
// Sessions without playtest mode are "<date>_table" (feedback-core sessionIdFor).
// ============================================================================

export const SAVE_KIND = "feedback-save";
export const STAMP_VERSION = 2;          // v1 = PT-C's { kind, localId, session, savedAt } (no versions)
export const RESTORABLE = "restorable";
export const DIAGNOSTIC = "diagnostic";

// ── kinds ───────────────────────────────────────────────────────────────────
/** A note is a restorable save only when a save file was written with it. */
export function noteKind(item) {
  return item?.save?.file ? RESTORABLE : DIAGNOSTIC;
}

export const KIND_LABEL = Object.freeze({
  [RESTORABLE]: "Restorable save",
  [DIAGNOSTIC]: "Diagnostic only",
});
export const KIND_HINT = Object.freeze({
  [RESTORABLE]: "A full save of that moment is attached: it can be loaded (in playtest mode, after a restore point of the current state).",
  [DIAGNOSTIC]: "Context and pictures only (where, when, quest, switches, last lines). No save was attached, so there is nothing to load.",
});

// ── versions ────────────────────────────────────────────────────────────────
/** "1.0.891" vs "1.0.887" → 1 / 0 / -1; null when either is not a dotted number. */
export function compareVersions(a, b) {
  const pa = String(a ?? "").trim().split(".");
  const pb = String(b ?? "").trim().split(".");
  if (!a || !b || pa.some((x) => !/^\d+$/.test(x)) || pb.some((x) => !/^\d+$/.test(x))) return null;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = Number(pa[i] ?? 0) - Number(pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** "mystery-of-mistilteinn 1.0" → { id, version } (PT-C's versions.world string). */
export function splitWorld(s) {
  const m = /^(\S+)(?:\s+(.+))?$/.exec(String(s ?? "").trim());
  return m ? { id: m[1] === "?" ? null : m[1], version: m[2] ?? null } : { id: null, version: null };
}

/** The versions a save was made on: its own stamp (v2), else the note's context (v1 notes). */
export function madeOn(blob, item = null) {
  const st = blob?.playtest ?? {};
  if (st.made) return { ...st.made, from: "save" };
  const v = item?.context?.versions ?? {};
  const w = splitWorld(v.world);
  if (!v.engine && !w.id) return { worldId: null, worldVersion: null, engine: null, content: null, foundry: null, saveVersion: blob?.version ?? null, from: "none" };
  return { worldId: w.id, worldVersion: w.version, engine: v.engine ?? null, content: v.content ?? null, foundry: v.foundry ?? null, saveVersion: blob?.version ?? null, from: "note" };
}

// ── cheats ──────────────────────────────────────────────────────────────────
const LIST_MAX = 20;
const entry = (e) => ({ at: e?.at ?? null, text: String(e?.text ?? "").slice(0, 200) });

/**
 * What the console did to this playtest that a person playing normally could not.
 * input: { active, enteredAt, pace: { mode, skip }, battle: { encountersOff }, log: [console log entries] }
 * Log entries before enteredAt (an earlier playtest) are ignored; with the mode off nothing counts.
 */
export function readCheats({ active = false, enteredAt = null, pace = null, battle = null, log = [] } = {}) {
  const out = {
    v: 1, active: !!active, enteredAt: active ? enteredAt ?? null : null,
    speed: active ? String(pace?.mode ?? "normal") : "normal",
    skipping: !!(active && pace?.skip),
    encountersOff: !!(active && battle?.encountersOff),
    forced: [], skipped: [], fastForwarded: [], emergencyEnds: [], storyEdits: [], loads: [], other: [],
  };
  if (!active) return out;
  const from = enteredAt ? Date.parse(enteredAt) : NaN;
  for (const e of Array.isArray(log) ? log : []) {
    if (!e || (Number.isFinite(from) && !(Date.parse(e.at ?? "") >= from))) continue;
    const text = String(e.text ?? "");
    if (e.kind === "pt-d.skip") { if (/^Skip dialogue started/.test(text)) out.skipped.push(entry(e)); continue; }
    if (e.kind === "pt-d.pace") { if (/^Fast-forwarded /.test(text)) out.fastForwarded.push(entry(e)); continue; }
    if (e.kind !== "mutate" || e.ok === false) continue;
    const src = String(e.source ?? "");
    if (src === "pt-d.end") out.emergencyEnds.push(entry(e));
    else if (src === "pt-d.battle") out.forced.push(entry(e));
    else if (src.startsWith("pt-e")) out.storyEdits.push(entry(e));
    else if (src === "pt-f.load" || /^(Checkpoint |Quick restore|Rewind to #|Back to the original session|Load attached save)/.test(text)) out.loads.push(entry(e));
    else out.other.push(entry(e));
  }
  for (const k of ["forced", "skipped", "fastForwarded", "emergencyEnds", "storyEdits", "loads", "other"]) out[k] = out[k].slice(-LIST_MAX);
  return out;
}

/** Anything at all to report? */
export function anyCheats(c) {
  if (!c) return false;
  return c.speed !== "normal" || c.skipping || c.encountersOff
    || ["forced", "skipped", "fastForwarded", "emergencyEnds", "storyEdits", "loads", "other"].some((k) => (c[k]?.length ?? 0) > 0);
}

const SPEED_LABEL = { normal: "Normal", x2: "2x", x4: "4x", instant: "Instant text" };

/** Short readable lines: "Event speed: 4x", "Field encounters OFF", "Forced battle outcome: Victory (round 2 …)". */
export function cheatLines(c) {
  if (!c) return ["(not recorded: this note was made before Console v2)"];
  const L = [];
  if (!c.active) L.push("Playtest mode was off: no console overrides.");
  if (c.speed && c.speed !== "normal") L.push(`Event speed: ${SPEED_LABEL[c.speed] ?? c.speed}`);
  if (c.skipping) L.push("Skip dialogue was running");
  if (c.encountersOff) L.push("Field encounters OFF");
  const add = (k, head) => { for (const e of c[k] ?? []) L.push(`${head}: ${e.text}`); };
  add("forced", "Battle shortcut");
  add("emergencyEnds", "Event ended early");
  add("skipped", "Dialogue skipped");
  add("fastForwarded", "Fast-forward");
  add("storyEdits", "Story edit");
  add("loads", "Jump / load");
  add("other", "Console change");
  if (c.active && L.length === 0) L.push("None: played normally since playtest mode began.");
  return L;
}

// ── the stamp a feedback save carries (blob.playtest) ───────────────────────
export function saveStamp({ localId, session, savedAt, versions = {}, saveVersion = null, cheats = null } = {}) {
  const w = splitWorld(versions.world);
  return {
    kind: SAVE_KIND,
    v: STAMP_VERSION,
    localId: String(localId ?? ""),
    session: String(session ?? ""),
    savedAt: savedAt ?? null,
    made: {
      worldId: w.id, worldVersion: w.version,
      engine: versions.engine ?? null, content: versions.content ?? null,
      foundry: versions.foundry ?? null, system: versions.system ?? null,
      profile: versions.profile ?? null, saveVersion,
    },
    cheats: cheats ?? null,
  };
}

// ── compatibility ───────────────────────────────────────────────────────────
/**
 * May this save be loaded here, and what should the person know first?
 *   blob     the save file (save-slot shape + .playtest stamp)
 *   item     its feedback note (optional; v1 saves borrow its versions)
 *   current  { worldId, worldVersion, engine, content, saveVersion, profile }
 *   scenes   Map(sceneId → { name, src, painted, storyBg, fallback }) of THIS world (pt-b-core scenesInfo shape)
 *   superseded  background urls the checkpoint registry lists as replaced
 *   isGreyBox   (src) → boolean (pt-b-core's)
 * → { level, blockers[], warnings[], notes[], made, staleBackgrounds[], missingScenes[] }
 */
export function compatCheck({ blob, item = null, current = {}, scenes = new Map(), superseded = [], isGreyBox = () => false } = {}) {
  const blockers = [], warnings = [], notes = [];
  const made = madeOn(blob, item);
  if (!blob || typeof blob !== "object" || !blob.data || typeof blob.data !== "object") {
    blockers.push("The attached save is missing or unreadable.");
    return { level: "block", blockers, warnings, notes, made, staleBackgrounds: [], missingScenes: [] };
  }
  const kind = blob.playtest?.kind;
  if (kind && kind !== SAVE_KIND) blockers.push(`This file is a ${kind} snapshot, not a feedback save.`);
  if (current.profile && current.profile !== "mistilteinn") blockers.push("Feedback saves load only in Mystery of Mistilteinn.");
  if (Number(blob.version) > Number(current.saveVersion ?? 1)) blockers.push(`The save format (${blob.version}) is newer than this engine reads (${current.saveVersion ?? 1}). Update the engine first.`);
  if (made.worldId && current.worldId && made.worldId !== current.worldId) blockers.push(`Made in world "${made.worldId}", this is "${current.worldId}". A save only loads into the world it was made in (or a sandbox copy of it).`);

  if (made.from === "none") warnings.push("No version record: this save was made before Console v2. It may be outdated.");
  const ec = compareVersions(made.engine, current.engine);
  if (ec === -1) warnings.push(`Made on an older engine (${made.engine}; this is ${current.engine}). Content or rules changed since may not match the save.`);
  else if (ec === 1) warnings.push(`Made on a NEWER engine (${made.engine}; this is ${current.engine}). Update this engine before trusting a repro.`);
  else if (ec === null && made.engine && current.engine && made.engine !== current.engine) warnings.push(`Engine differs (${made.engine} → ${current.engine}).`);
  if (made.content && current.content && made.content !== current.content) warnings.push(`Content build differs (${made.content} → ${current.content}): lines or events may have changed since.`);
  if (made.worldVersion && current.worldVersion && made.worldVersion !== current.worldVersion) warnings.push(`World version differs (${made.worldVersion} → ${current.worldVersion}).`);

  // Scenes and map pictures (the same rule as PT-B's fixBackgrounds; counted here, applied at load).
  const staleBackgrounds = [], missingScenes = [];
  const sup = new Set(superseded ?? []);
  const stale = (u) => isGreyBox(u) || sup.has(u);
  for (const [id, src] of Object.entries(blob.data.sceneBackgrounds ?? {})) {
    const s = scenes.get(id);
    if (!s) { missingScenes.push(id); continue; }
    if (s.painted && !s.storyBg && stale(src)) {
      const want = s.src && !stale(s.src) ? s.src : (s.fallback && !stale(s.fallback) ? s.fallback : null);
      if (want && want !== src) staleBackgrounds.push(s.name ?? id);
    }
  }
  if (staleBackgrounds.length) warnings.push(`Outdated map picture${staleBackgrounds.length > 1 ? "s" : ""} in the save (${staleBackgrounds.slice(0, 6).join(", ")}${staleBackgrounds.length > 6 ? "…" : ""}): the current painted one${staleBackgrounds.length > 1 ? "s are" : " is"} kept.`);
  if (missingScenes.length) warnings.push(`The save names ${missingScenes.length} map${missingScenes.length > 1 ? "s" : ""} this world no longer has.`);
  const act = blob.data.activeScene;
  if (act?.sceneId && !scenes.has(act.sceneId)) blockers.push(`The save's map (${act.sceneName ?? act.sceneId}) is not in this world.`);

  const ch = blob.playtest?.cheats ?? item?.context?.cheats ?? null;
  if (anyCheats(ch)) warnings.push("Console overrides were in force when this was captured (listed below): the state may not be reachable by normal play.");
  if (!ch) notes.push("Cheats and skipped events were not recorded (note made before Console v2).");

  return { level: blockers.length ? "block" : warnings.length ? "warn" : "ok", blockers, warnings, notes, made, staleBackgrounds, missingScenes, cheats: ch };
}

// ── references a person pastes ──────────────────────────────────────────────
/**
 * "2026-12-27_1530/N-003", "feedback/2026-12-27_1530/N-003-save.json",
 * "worlds/x/fu-saves/playtest/feedback/2026-12-27_1530/N-003.json", "…\N-003-save.json"
 *   → { session, localId } | null
 */
export function parseNoteRef(text) {
  const s = String(text ?? "").trim().replace(/\\/g, "/");
  const m = /(?:^|\/)([0-9]{4}-[0-9]{2}-[0-9]{2}_[A-Za-z0-9]+)\/(N-\d{3,})(?:-save)?(?:\.json)?\s*$/.exec(s)
    ?? /(?:^|\/)([0-9]{4}-[0-9]{2}-[0-9]{2}_[A-Za-z0-9]+)\/(N-\d{3,})\b/.exec(s);
  return m ? { session: m[1], localId: m[2] } : null;
}
