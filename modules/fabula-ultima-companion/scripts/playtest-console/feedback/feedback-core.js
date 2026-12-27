// ============================================================================
// Playtest Console · Feedback (lane PT-C) — pure core
// ----------------------------------------------------------------------------
// No Foundry globals: node tests drive it (feedback-core.test.mjs).
//
//   lines index    normText / buildLineIndex / lookupLine
//                  The binder's content line ids (WR_BN_MS3) are not on the
//                  runtime rows: the builders give rows fresh ids (ev0001a).
//                  tech/playtest/build-line-index.cjs (binder) writes every
//                  authored line as [id, kind, speaker, text] into
//                  fu-saves/playtest/feedback/lines-index.json; the console
//                  matches a shown line's text against it.
//   history        rowToEntry / createHistory : the last 50 dialogue lines,
//                  narration, choices and picks, with speaker, text, runtime
//                  row id and content id
//   report         sessionIdFor / localIdFor / buildItem : one feedback item
//   package        buildPackage : every item of a session in one JSON
// ============================================================================

export const HISTORY_SIZE = 50;
export const FB_DIR = "feedback";
export const INDEX_FILE = `${FB_DIR}/lines-index.json`;
export const PACKAGE_KIND = "mistilteinn-playtest-feedback";
export const PACKAGE_VERSION = 1;

export const CATEGORIES = Object.freeze([
  { id: "bug", label: "Bug" },
  { id: "dialogue", label: "Dialogue" },
  { id: "continuity", label: "Continuity" },
  { id: "pacing", label: "Pacing" },
  { id: "ux", label: "UX / controls" },
  { id: "art", label: "Art / map" },
  { id: "balance", label: "Balance" },
  { id: "idea", label: "Idea" },
  { id: "note", label: "Note" },
]);
export const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? "Note";

// ── text ────────────────────────────────────────────────────────────────────
const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };

/** Plain text of a shown line: tags out, entities decoded, whitespace collapsed. */
export function plainText(s) {
  return String(s ?? "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => ENT[m])
    .replace(/\s+/g, " ")
    .trim();
}

/** The key two texts are matched on: plain, curly quotes/dashes/ellipsis folded, lower case. */
export function normText(s) {
  return plainText(s)
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .toLowerCase();
}

const normName = (s) => normText(s).replace(/\s*\(thoughts\)$/, "");

// ── content line index ──────────────────────────────────────────────────────

/**
 * Build the lookup from a lines-index.json body:
 *   { v, contentVersion, entries: [[id, kind, speaker, text, file?], …] }
 */
export function buildLineIndex(raw) {
  const byText = new Map();
  const list = [];
  for (const e of Array.isArray(raw?.entries) ? raw.entries : []) {
    if (!Array.isArray(e) || !e[0] || typeof e[3] !== "string") continue;
    const rec = { id: String(e[0]), kind: String(e[1] ?? ""), speaker: String(e[2] ?? ""), key: normText(e[3]), file: e[4] ? String(e[4]) : null };
    if (!rec.key) continue;
    list.push(rec);
    const arr = byText.get(rec.key);
    if (arr) arr.push(rec); else byText.set(rec.key, [rec]);
  }
  return { byText, list, contentVersion: raw?.contentVersion ? String(raw.contentVersion) : null, size: list.length };
}

/**
 * The content id of a shown line.
 *   → { id, ids, match: "exact" | "loose" } | null
 * exact: the whole text is one authored line (several = the speaker decides,
 * else the first, all listed in ids). loose: an authored line of 12+ chars
 * sits inside the shown text or the other way round (joined or trimmed text).
 */
export function lookupLine(index, text, speaker = "") {
  if (!index?.byText) return null;
  const key = normText(text);
  if (!key) return null;
  const sp = normName(speaker);
  const pick = (cands, match) => {
    const bySpeaker = sp ? cands.filter((c) => normName(c.speaker) === sp) : [];
    const best = (bySpeaker.length ? bySpeaker : cands);
    return { id: best[0].id, ids: [...new Set(cands.map((c) => c.id))], match };
  };
  const exact = index.byText.get(key);
  if (exact?.length) return pick(exact, "exact");
  if (key.length < 12) return null;
  const loose = index.list.filter((c) => c.key.length >= 12 && (key.includes(c.key) || c.key.includes(key)));
  return loose.length ? pick(loose, "loose") : null;
}

// ── history ─────────────────────────────────────────────────────────────────
const SELF = new Set(["self", "this", ""]);

/**
 * What a row shows, as a history entry (or null for rows that show no text).
 * phase "start": the line as it appears. phase "done": a choice's pick.
 * ctx: { sourceId, sourceName, sceneName, rowNumber }
 */
export function rowToEntry(row, phase, result = null, ctx = {}) {
  if (!row || typeof row !== "object") return null;
  const type = String(row.type ?? "");
  const base = { rowId: row.id ? String(row.id) : null, rowType: type, sourceId: ctx.sourceId ?? null, sourceName: ctx.sourceName ?? null, sceneName: ctx.sceneName ?? null };
  if (phase === "start") {
    if (type === "showText") {
      const sp = String(row.speaker ?? "").trim();
      return { ...base, kind: "say", speaker: SELF.has(sp.toLowerCase()) ? (ctx.sourceName ?? sp) : sp, text: plainText(row.text) };
    }
    if (type === "floatingText") return { ...base, kind: "narr", speaker: String(row.name ?? "").trim(), text: plainText(row.text) };
    if (type === "pauseForGM") return row.note ? { ...base, kind: "gm", speaker: "GM", text: plainText(row.note) } : null;
    if (type === "showChoices") {
      const opts = (row.options ?? []).map((o) => plainText(o?.label)).filter(Boolean);
      const prompt = plainText(row.prompt);
      return { ...base, kind: "choice", speaker: "", text: prompt || opts.join(" / "), options: opts };
    }
    if (type === "confirm") return { ...base, kind: "choice", speaker: "", text: plainText(row.text) || "Yes / No", options: ["Yes", "No"] };
    return null;
  }
  if (phase === "done") {
    if (type === "showChoices" && result?.picked) {
      const o = (row.options ?? []).find((x) => x?.id === result.picked);
      return o ? { ...base, kind: "pick", speaker: "Party", text: plainText(o.label), optionId: String(o.id) } : null;
    }
    if (type === "confirm" && typeof result?.yes === "boolean") return { ...base, kind: "pick", speaker: "Party", text: result.yes ? "Yes" : "No" };
  }
  return null;
}

/** The last `size` lines, newest last. add() fills in content ids. */
export function createHistory({ size = HISTORY_SIZE, now = () => new Date().toISOString() } = {}) {
  let seq = 0;
  let index = null;
  const items = [];
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch { /* a listener's own problem */ } } };

  function resolve(e) {
    // A choice entry matches on its first option (choice labels are authored lines too).
    const probe = e.kind === "choice" && !lookupLine(index, e.text, e.speaker) && e.options?.length ? e.options[0] : e.text;
    const hit = lookupLine(index, probe, e.speaker);
    return hit ? { contentId: hit.id, contentIds: hit.ids, match: hit.match } : { contentId: null, contentIds: [], match: null };
  }

  return {
    add(entry) {
      if (!entry?.text) return null;
      const e = { seq: ++seq, at: now(), ...entry };
      Object.assign(e, resolve(e));
      items.push(e);
      if (items.length > size) items.splice(0, items.length - size);
      emit();
      return e;
    },
    /** A showText line's speaker as the resolver named it (after the line started). */
    patch(seq_, fields) {
      const e = items.find((x) => x.seq === seq_);
      if (!e) return null;
      Object.assign(e, fields);
      emit();
      return e;
    },
    setIndex(ix) {
      index = ix;
      for (const e of items) if (!e.contentId) Object.assign(e, resolve(e));
      emit();
    },
    get index() { return index; },
    list: (n = size) => items.slice(-n).map((e) => ({ ...e })),
    get: (s) => { const e = items.find((x) => x.seq === Number(s)); return e ? { ...e } : null; },
    clear() { items.length = 0; emit(); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get size() { return items.length; },
  };
}

/** The id a person copies for a line: the content id, else "row <runtime id>". */
export const lineRef = (e) => (e?.contentId ? e.contentId : e?.rowId ? `row ${e.rowId}` : "(no id)");

// ── sessions and items ──────────────────────────────────────────────────────
const pad = (n, w = 2) => String(n).padStart(w, "0");
const localStamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Session id: one per playtest-mode session ("2026-12-27_1530", from the time
 * playtest mode was entered), or one per day when the mode is off ("2026-12-27_table").
 * Safe as a folder name.
 */
export function sessionIdFor({ active, enteredAt, now = new Date() } = {}) {
  const t = active && enteredAt ? new Date(enteredAt) : null;
  if (t && Number.isFinite(t.getTime())) return `${localStamp(t)}_${pad(t.getHours())}${pad(t.getMinutes())}`;
  return `${localStamp(now instanceof Date ? now : new Date(now))}_table`;
}

export const localIdFor = (n) => `N-${pad(Number(n) || 0, 3)}`;

export const itemFile = (session, localId) => `${FB_DIR}/${session}/${localId}.json`;
export const imageFile = (session, localId, role, ext = "webp") => `${FB_DIR}/${session}/${localId}-${role}.${ext}`;
export const stateFile = (session, localId) => `${FB_DIR}/${session}/${localId}-save.json`;
export const sessionFile = (session) => `${FB_DIR}/${session}/session.json`;
export const packageFile = (session) => `${FB_DIR}/${session}/package.json`;

const clip = (s, n) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * One feedback item from what the client gathered. Every field is copied and
 * bounded, so a broken reader can't bloat or break the file.
 * Never claims the content was "played by Oni": that is a person's call.
 */
export function buildItem(input = {}) {
  const c = input.context ?? {};
  const list = (a, n) => (Array.isArray(a) ? a.slice(-n) : []);
  const line = input.line ? {
    seq: input.line.seq ?? null, kind: input.line.kind ?? null, speaker: clip(input.line.speaker, 80), text: clip(input.line.text, 1000),
    contentId: input.line.contentId ?? null, contentIds: list(input.line.contentIds, 8), match: input.line.match ?? null,
    rowId: input.line.rowId ?? null, rowType: input.line.rowType ?? null, sourceName: input.line.sourceName ?? null, sceneName: input.line.sceneName ?? null,
  } : null;
  return {
    v: 1,
    localId: String(input.localId ?? ""),
    session: String(input.session ?? ""),
    createdAt: input.createdAt ?? null,
    by: input.by ?? null,
    category: CATEGORIES.some((x) => x.id === input.category) ? input.category : "note",
    note: clip(input.note, 4000).trim(),
    ...(input.suggestion ? { suggestion: clip(input.suggestion, 2000).trim() } : {}),
    line,
    context: {
      versions: { ...(c.versions ?? {}) },
      chapter: {
        quest: c.chapter?.quest ?? null,
        objective: c.chapter?.objective ?? null,
        quests: list(c.chapter?.quests, 12),
        switchesOn: list(c.chapter?.switchesOn, 600),
        variables: c.chapter?.variables && typeof c.chapter.variables === "object" ? { ...c.chapter.variables } : {},
      },
      scene: c.scene ?? null,
      party: c.party ?? null,
      time: c.time ?? null,
      event: c.event ?? null,
      dialogue: list(c.dialogue, 10),
      interactions: list(c.interactions, 12),
      log: list(c.log, 15),
      overrides: list(c.overrides, 40),
      playtest: c.playtest ?? null,
      // PT-F (Console v2): speed, skips, encounters off, forced outcomes, story edits, jumps at capture time.
      cheats: c.cheats && typeof c.cheats === "object" ? c.cheats : null,
    },
    images: list(input.images, 4),
    // PT-F: "restorable" = a save is attached (loadable); "diagnostic" = context + pictures only.
    snapshot: input.save?.file ? "restorable" : "diagnostic",
    save: input.save ?? null,
    problems: list(input.problems, 10),
  };
}

/** Short one-line title: "N-003 Dialogue · Sleeping Sheep Inn · Day 2 Morning · WR_BN_MS3". */
export function itemTitle(it) {
  const bits = [it.localId, categoryLabel(it.category)];
  if (it.context?.scene?.name) bits.push(it.context.scene.name);
  if (it.context?.time?.label) bits.push(it.context.time.label);
  const ref = it.line ? lineRef(it.line) : it.context?.event?.running?.[0]?.contentId ?? null;
  if (ref) bits.push(ref);
  return bits.join(" · ");
}

/** The whole session as one JSON (images referenced by file name in the same folder). */
export function buildPackage({ session, items, exportedAt, by = null, versions = {}, folder = null }) {
  const sorted = [...(items ?? [])].filter(Boolean).sort((a, b) => String(a.localId).localeCompare(String(b.localId)));
  const images = [];
  for (const it of sorted) for (const im of it.images ?? []) if (im?.file) images.push(im.file);
  return {
    kind: PACKAGE_KIND,
    v: PACKAGE_VERSION,
    session,
    exportedAt,
    by,
    folder,
    versions: { ...versions },
    count: sorted.length,
    images,
    items: sorted,
  };
}

/** Session ids the GM has recorded into, newest first, from the sessions list file. */
export function addSession(list, session, at) {
  const arr = Array.isArray(list) ? list.filter((s) => s?.session !== session) : [];
  const prev = Array.isArray(list) ? list.find((s) => s?.session === session) : null;
  arr.unshift({ session, firstAt: prev?.firstAt ?? at, lastAt: at });
  return arr.slice(0, 50);
}
