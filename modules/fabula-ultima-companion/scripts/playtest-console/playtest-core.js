// ============================================================================
// Playtest Console — pure core (no Foundry globals; tested by playtest-core.test.mjs)
// ----------------------------------------------------------------------------
// Mystery of Mistilteinn only, GM only. This file holds the rules every other
// playtest file leans on, written so node can test them without a game:
//
//   availability   isAvailable({ profileId, isGM })  → the ONLY gate
//   mode machine   reduce(state, action)              → off → entering → on → leaving → off
//   restore ring   planPoint(state) / addPoint(...)   → rolling recovery snapshots
//   namespace      safeFileName(name)                 → files stay inside fu-saves/playtest/
//   registries     normalizeTab / normalizeSection / normalizeAction / normalizeWidget
//
// Persisted state (fu-saves/playtest/state.json) is `persistable(state)`: the
// two in-between phases are never written, so a reload mid-change comes back
// as the last settled phase (see `revive`).
// ============================================================================

export const MODULE_ID = "fabula-ultima-companion";
export const PROFILE_ID = "mistilteinn";
export const NS_DIR = "fu-saves/playtest";
export const STATE_FILE = "state.json";
export const ORIGIN_FILE = "origin.json";
export const RING_SIZE = 10;
export const LOG_KEEP = 100;
export const STATE_VERSION = 1;

// The ordinary slots and the review templates are never a playtest file name.
const FORBIDDEN = /^(slot-\d+\.json(\.bak)?|index\.json)$/i;

// ── availability ────────────────────────────────────────────────────────────

/** The one gate: Mistilteinn profile AND a GM user. Everything else asks this. */
export function isAvailable({ profileId, isGM } = {}) {
  return profileId === PROFILE_ID && isGM === true;
}

/**
 * Is this user a GM, early (init hook: game.user is not built yet)?
 * game.user when it exists, else the raw user record from the world data.
 * Assistant GM (role 3) counts as GM, the same as Foundry's User#isGM.
 */
export function isGmEarly(game) {
  if (game?.user) return game.user.isGM === true;
  const id = game?.userId ?? game?.data?.userId ?? null;
  const rec = (game?.data?.users ?? []).find((u) => (u?._id ?? u?.id) === id);
  return Number(rec?.role) >= 3;
}

// ── mode state machine ──────────────────────────────────────────────────────

export const PHASES = Object.freeze(["off", "entering", "on", "leaving"]);

export function initialState() {
  return {
    v: STATE_VERSION,
    phase: "off",
    enteredAt: null,
    enteredBy: null,
    origin: null,      // { file, savedAt, label } once an origin snapshot exists
    ring: [],          // [{ seq, slot, file, label, savedAt, reason }]
    nextSeq: 1,
    log: [],           // newest last, LOG_KEEP max
    lastExit: null,    // { at, by, restored }
  };
}

const TRANSITIONS = {
  "enter:begin": { from: ["off"], to: "entering" },
  "enter:done": { from: ["entering"], to: "on" },
  "enter:fail": { from: ["entering"], to: "off" },
  "leave:begin": { from: ["on"], to: "leaving" },
  "leave:done": { from: ["leaving"], to: "off" },
  "leave:fail": { from: ["leaving"], to: "on" },
};

/** Pure reducer. Illegal transitions throw (callers check `canDo` first). */
export function reduce(state, action) {
  const s = state ?? initialState();
  const t = TRANSITIONS[action?.type];
  if (!t) throw new Error(`playtest: unknown action ${action?.type}`);
  if (!t.from.includes(s.phase)) throw new Error(`playtest: ${action.type} not allowed while ${s.phase}`);
  const next = { ...s, phase: t.to };
  if (action.type === "enter:done") {
    next.enteredAt = action.at ?? null;
    next.enteredBy = action.by ?? null;
    next.origin = action.origin ?? null;
    next.ring = []; // a new session starts a new ring
  }
  if (action.type === "leave:done") {
    next.lastExit = { at: action.at ?? null, by: action.by ?? null, restored: !!action.restored };
    next.enteredAt = null;
    next.enteredBy = null;
  }
  return next;
}

export function canDo(state, type) {
  const t = TRANSITIONS[type];
  return !!t && t.from.includes((state ?? initialState()).phase);
}

export const isActive = (state) => state?.phase === "on";

/** What goes to disk: settled phases only. */
export function persistable(state) {
  const s = { ...initialState(), ...state };
  if (s.phase === "entering") s.phase = "off";
  if (s.phase === "leaving") s.phase = "on";
  return { ...s, log: s.log.slice(-LOG_KEEP) };
}

/** What comes back from disk: unknown junk becomes a clean OFF state. */
export function revive(raw) {
  if (!raw || typeof raw !== "object") return initialState();
  const s = { ...initialState(), ...raw };
  if (!PHASES.includes(s.phase)) s.phase = "off";
  if (s.phase === "entering") s.phase = "off";
  if (s.phase === "leaving") s.phase = "on";
  // ON without an origin cannot offer "Restore original session": still ON
  // (the badge must show), the UI says the origin is missing.
  if (!Array.isArray(s.ring)) s.ring = [];
  if (!Array.isArray(s.log)) s.log = [];
  if (!Number.isFinite(s.nextSeq) || s.nextSeq < 1) s.nextSeq = 1 + s.ring.reduce((m, p) => Math.max(m, p.seq ?? 0), 0);
  return s;
}

// ── restore-point ring ──────────────────────────────────────────────────────

const ringFile = (slot) => `rp-${slot}.json`;

/** Where the next restore point goes: a fixed file name per ring slot, reused. */
export function planPoint(state, size = RING_SIZE) {
  const seq = state.nextSeq ?? 1;
  const slot = (seq - 1) % size;
  const evicts = (state.ring ?? []).find((p) => p.slot === slot) ?? null;
  return { seq, slot, file: ringFile(slot), evicts };
}

/** The ring after a point was written. Keeps at most `size` entries, newest last. */
export function addPoint(state, plan, meta = {}, size = RING_SIZE) {
  const entry = {
    seq: plan.seq,
    slot: plan.slot,
    file: plan.file,
    label: String(meta.label ?? "").slice(0, 120),
    reason: meta.reason ?? "mutate",
    savedAt: meta.savedAt ?? null,
    sceneName: meta.sceneName ?? null,
  };
  const ring = (state.ring ?? []).filter((p) => p.slot !== plan.slot && p.slot < size);
  ring.push(entry);
  ring.sort((a, b) => a.seq - b.seq);
  return { ...state, ring: ring.slice(-size), nextSeq: plan.seq + 1 };
}

export function findPoint(state, seq) {
  return (state.ring ?? []).find((p) => p.seq === Number(seq)) ?? null;
}

// ── log ─────────────────────────────────────────────────────────────────────

export function normalizeLog(entry, at) {
  const e = (entry && typeof entry === "object") ? entry : { text: String(entry ?? "") };
  return {
    at: e.at ?? at ?? null,
    kind: String(e.kind ?? "note").slice(0, 32),
    text: String(e.text ?? e.label ?? "").slice(0, 300),
    ok: e.ok === undefined ? true : !!e.ok,
    ...(e.point != null ? { point: e.point } : {}),
    ...(e.source ? { source: String(e.source).slice(0, 32) } : {}),
    ...(e.data !== undefined ? { data: e.data } : {}),
  };
}

export function appendLog(state, entry, at) {
  const log = [...(state.log ?? []), normalizeLog(entry, at)];
  return { ...state, log: log.slice(-LOG_KEEP) };
}

// ── namespace ───────────────────────────────────────────────────────────────

// Images a lane may store (PT-C feedback screenshots), only through files.writeImage.
export const IMAGE_EXT = /\.(webp|png|jpe?g)$/i;

/**
 * A file name inside fu-saves/playtest/. One optional sub-folder ("feedback/PT-0001.json").
 * Throws on anything that could leave the folder or hit a real slot/index name.
 * Extension (PT-C, additive): { maxParts: 3 } allows two sub-folders
 * ("feedback/<session>/N-001.json"); { binary: true } takes an image name
 * (.webp/.png/.jpg) instead of a .json one. The defaults are unchanged.
 */
export function safeFileName(name, { maxParts = 2, binary = false } = {}) {
  const s = String(name ?? "").trim();
  const parts = s.split("/");
  if (!s || parts.length > Math.min(3, Math.max(1, Number(maxParts) || 2))) throw new Error(`playtest: bad file name "${s}"`);
  for (const p of parts) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(p) || p.includes("..")) throw new Error(`playtest: bad file name "${s}"`);
  }
  const leaf = parts[parts.length - 1];
  if (binary ? !IMAGE_EXT.test(leaf) : !/\.json$/i.test(leaf)) throw new Error(`playtest: only ${binary ? ".webp/.png/.jpg" : ".json"} files ("${s}")`);
  if (parts.length === 1 && FORBIDDEN.test(leaf)) throw new Error(`playtest: reserved name "${s}"`);
  return s;
}

export function nsPath(worldId, name) {
  return `worlds/${worldId}/${NS_DIR}/${safeFileName(name)}`;
}

// ── registries (plug-in contract) ───────────────────────────────────────────

export const BUILTIN_TABS = Object.freeze([
  { id: "play", label: "Play", order: 10, lane: "PT-B (checkpoints, quick saves, rewind)" },
  { id: "travel", label: "Travel", order: 20, lane: "PT-E (teleport, calendar, weather)" },
  { id: "events", label: "Events", order: 30, lane: "PT-D (fast-forward, skip, replay)" },
  { id: "story", label: "Story", order: 40, lane: "PT-E (switches, variables, evidence)" },
  { id: "party", label: "Party", order: 50, lane: "PT-D (HP/MP, items, battle shortcuts)" },
  { id: "inspect", label: "Inspect", order: 60, lane: "PT-E (condition inspector)" },
  { id: "feedback", label: "Feedback", order: 70, lane: "PT-C (feedback, screenshots, dialogue history)" },
]);

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const need = (cond, msg) => { if (!cond) throw new Error(`playtest: ${msg}`); };
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function normalizeTab(def) {
  need(def && ID_RE.test(def.id ?? ""), "registerTab needs an id (lowercase letters, digits, . _ -)");
  need(typeof def.label === "string" && def.label.trim(), `tab ${def.id}: label required`);
  return { id: def.id, label: def.label.trim(), order: num(def.order, 100), lane: def.lane ?? null };
}

export function normalizeSection(def) {
  need(def && ID_RE.test(def.id ?? ""), "registerSection needs an id");
  need(ID_RE.test(def.tab ?? ""), `section ${def.id}: tab id required`);
  need(typeof def.render === "function", `section ${def.id}: render(el, ctx) required`);
  return { id: def.id, tab: def.tab, title: def.title ? String(def.title) : "", order: num(def.order, 100), render: def.render };
}

export function normalizeWidget(def) {
  need(def && ID_RE.test(def.id ?? ""), "registerHomeWidget needs an id");
  need(typeof def.render === "function", `widget ${def.id}: render(el, ctx) required`);
  return { id: def.id, title: def.title ? String(def.title) : "", order: num(def.order, 100), render: def.render };
}

export function normalizeAction(def) {
  need(def && ID_RE.test(def.id ?? ""), "registerQuickAction needs an id");
  need(typeof def.label === "string" && def.label.trim(), `action ${def.id}: label required`);
  need(typeof def.run === "function", `action ${def.id}: run(ctx) required`);
  return {
    id: def.id,
    label: def.label.trim(),
    icon: def.icon ? String(def.icon) : "",
    hint: def.hint ? String(def.hint) : "",
    order: num(def.order, 100),
    // Safe default: an action changes the game unless it says otherwise, so it
    // runs inside mutate() and is greyed out while playtest mode is off.
    mutates: def.mutates !== false,
    enabled: typeof def.enabled === "function" ? def.enabled : null,
    run: def.run,
  };
}

/** Sorted values of a Map of normalized entries. */
export const sorted = (map) => [...map.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

/** Which lane fills an empty built-in tab, for its placeholder. */
export function placeholderFor(tabId) {
  const t = BUILTIN_TABS.find((x) => x.id === tabId);
  return t ? `Coming in ${t.lane}.` : "Nothing here yet.";
}
