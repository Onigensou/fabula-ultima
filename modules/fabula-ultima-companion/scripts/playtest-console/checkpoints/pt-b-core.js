// ============================================================================
// Playtest Console PT-B — pure core (no Foundry globals; pt-b-core.test.mjs)
// ----------------------------------------------------------------------------
// Checkpoints, quick saves and rewind for the Mistilteinn Playtest Console.
// This file holds only rules node can test:
//
//   registry      normalizeRegistry(raw)      → chapters / entries / errors
//   setup steps   validateSetup(steps)        → switch / variable / time only
//   variants      resolveVariant(entry, id)   → { source, setup, label }
//   backgrounds   fixBackgrounds(blob, ...)   → grey-box / superseded maps → painted
//   state + diff  stateOf / stateFromBlob / applySetupToState / diffStates
//   auto points   classifyEvent / autoDecision
//   journal       journalAdd / journalPrune / journalDecision / pickTarget
//
// The registry DATA (which checkpoints exist) is campaign content and lives in
// the world: worlds/<world>/content/playtest-checkpoints.json (installed from
// the binder's content/playtest/checkpoints.json). Nothing Mistilteinn-specific
// is written here.
// ============================================================================

export const REGISTRY_URL = (worldId) => `worlds/${worldId}/content/playtest-checkpoints.json`;
export const REVIEW_URL = (worldId, file) => `worlds/${worldId}/fu-saves/review/${file}`;
export const CHECKPOINT_DIR = "checkpoints";
export const QUICK_DIR = "quick";
export const QUICK_INDEX = "quick/index.json";
export const JOURNAL_FILE = "rewind/journal.json";
export const QUICK_SLOTS = Object.freeze(["quick", "named-1", "named-2", "named-3"]);
export const DEFAULT_PERIODS = Object.freeze(["morning", "afternoon", "evening", "night"]);
export const MAX_SETUP = 20;
export const JOURNAL_MAX = 30;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.json$/;
const NAME_RE = /^[^\n\r]{1,80}$/;

// ── setup steps ─────────────────────────────────────────────────────────────
// Only named values, no scripting: { type:"switch", name, on } ·
// { type:"variable", name, value (number or short text) } · { type:"time", day, period }.
export function validateSetup(steps, { periods = DEFAULT_PERIODS } = {}) {
  const errors = [];
  const out = [];
  if (steps == null) return { ok: true, steps: [], errors };
  if (!Array.isArray(steps)) return { ok: false, steps: [], errors: ["setup must be a list"] };
  if (steps.length > MAX_SETUP) errors.push(`setup has ${steps.length} steps (max ${MAX_SETUP})`);
  let times = 0;
  steps.slice(0, MAX_SETUP).forEach((s, i) => {
    const at = `setup[${i}]`;
    if (!s || typeof s !== "object") { errors.push(`${at}: not an object`); return; }
    const keys = Object.keys(s);
    if (s.type === "switch") {
      if (typeof s.name !== "string" || !NAME_RE.test(s.name.trim())) errors.push(`${at}: switch needs a name`);
      else if (typeof s.on !== "boolean") errors.push(`${at}: switch ${s.name} needs on: true|false`);
      else if (keys.some((k) => !["type", "name", "on"].includes(k))) errors.push(`${at}: unknown field on switch ${s.name}`);
      else out.push({ type: "switch", name: s.name.trim(), on: s.on });
    } else if (s.type === "variable") {
      const v = s.value;
      const okVal = (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length <= 80);
      if (typeof s.name !== "string" || !NAME_RE.test(s.name.trim())) errors.push(`${at}: variable needs a name`);
      else if (!okVal) errors.push(`${at}: variable ${s.name} needs a number or a short text value`);
      else if (keys.some((k) => !["type", "name", "value"].includes(k))) errors.push(`${at}: unknown field on variable ${s.name}`);
      else out.push({ type: "variable", name: s.name.trim(), value: v });
    } else if (s.type === "time") {
      times++;
      const day = Number(s.day);
      if (!Number.isInteger(day) || day < 0 || day > 99) errors.push(`${at}: time needs a whole day 0-99`);
      else if (!periods.includes(s.period)) errors.push(`${at}: time period must be one of ${periods.join("/")}`);
      else if (keys.some((k) => !["type", "day", "period"].includes(k))) errors.push(`${at}: unknown field on time`);
      else out.push({ type: "time", day, period: s.period });
    } else {
      errors.push(`${at}: unknown step type "${s.type}" (switch / variable / time only)`);
    }
  });
  if (times > 1) errors.push("setup sets the time more than once");
  return { ok: errors.length === 0, steps: errors.length ? [] : out, errors };
}

export function describeStep(s) {
  if (s.type === "switch") return `${s.name} ${s.on ? "on" : "off"}`;
  if (s.type === "variable") return `${s.name} = ${s.value}`;
  if (s.type === "time") return `Day ${s.day} ${s.period}`;
  return "?";
}

// ── registry ────────────────────────────────────────────────────────────────
function normSource(src, at, errors) {
  if (!src || typeof src !== "object") { errors.push(`${at}: source required`); return null; }
  if (!["review", "checkpoint"].includes(src.kind)) { errors.push(`${at}: source.kind must be review or checkpoint`); return null; }
  if (typeof src.file !== "string" || !FILE_RE.test(src.file)) { errors.push(`${at}: bad source file "${src.file}"`); return null; }
  return { kind: src.kind, file: src.file };
}

/**
 * The world registry, checked. Entries with an error stay listed (with
 * `error`) but cannot be loaded; the console never guesses.
 */
export function normalizeRegistry(raw, { periods = DEFAULT_PERIODS } = {}) {
  const errors = [];
  const reg = { version: 1, chapters: [], entries: [], superseded: [], errors };
  if (!raw || typeof raw !== "object") { errors.push("no registry"); return reg; }
  if (raw.version !== 1) errors.push(`registry version ${raw.version} not supported (1)`);
  const per = Array.isArray(raw.periods) && raw.periods.length ? raw.periods.map(String) : periods;
  reg.superseded = Array.isArray(raw.supersededBackgrounds) ? raw.supersededBackgrounds.filter((u) => typeof u === "string") : [];
  const chapters = new Map();
  for (const c of Array.isArray(raw.chapters) ? raw.chapters : []) {
    if (!c || !ID_RE.test(c.id ?? "") || typeof c.title !== "string") { errors.push(`bad chapter ${JSON.stringify(c)?.slice(0, 60)}`); continue; }
    if (chapters.has(c.id)) { errors.push(`chapter ${c.id} twice`); continue; }
    chapters.set(c.id, { id: c.id, title: c.title, entries: [] });
  }
  const seen = new Set();
  for (const e of Array.isArray(raw.checkpoints) ? raw.checkpoints : []) {
    const errs = [];
    const id = String(e?.id ?? "");
    if (!ID_RE.test(id)) { errors.push(`bad checkpoint id "${id}"`); continue; }
    if (seen.has(id)) { errors.push(`checkpoint ${id} twice`); continue; }
    seen.add(id);
    const ch = chapters.get(e.chapter);
    if (!ch) errs.push(`unknown chapter "${e.chapter}"`);
    const source = normSource(e.source, "source", errs);
    const setup = validateSetup(e.setup, { periods: per });
    errs.push(...setup.errors);
    const variants = [];
    const vseen = new Set(["default"]);
    for (const v of Array.isArray(e.variants) ? e.variants : []) {
      const vid = String(v?.id ?? "");
      if (!ID_RE.test(vid) || vseen.has(vid)) { errs.push(`bad or repeated variant id "${vid}"`); continue; }
      vseen.add(vid);
      const vs = v.source ? normSource(v.source, `variant ${vid} source`, errs) : source;
      const vset = v.setup !== undefined ? validateSetup(v.setup, { periods: per }) : setup;
      if (v.setup !== undefined) errs.push(...vset.errors.map((x) => `variant ${vid}: ${x}`));
      variants.push({ id: vid, label: String(v.label ?? vid).slice(0, 80), source: vs, setup: vset.steps });
    }
    const entry = {
      id,
      chapter: ch ? ch.id : null,
      title: String(e.title ?? id).slice(0, 100),
      test: String(e.test ?? "").slice(0, 300),
      made: String(e.made ?? "").slice(0, 300),
      defaultLabel: String(e.defaultLabel ?? "Default").slice(0, 80),
      source,
      setup: setup.steps,
      variants,
      error: errs.length ? errs.join("; ") : null,
    };
    reg.entries.push(entry);
    if (ch) ch.entries.push(entry);
  }
  reg.chapters = [...chapters.values()];
  return reg;
}

/** { source, setup, label } of an entry's variant ("default" or a variant id). */
export function resolveVariant(entry, variantId = "default") {
  if (!entry) return null;
  if (!variantId || variantId === "default") return { id: "default", label: entry.defaultLabel, source: entry.source, setup: entry.setup };
  const v = entry.variants.find((x) => x.id === variantId);
  return v ? { id: v.id, label: v.label, source: v.source, setup: v.setup } : null;
}

// ── backgrounds ─────────────────────────────────────────────────────────────
// A save carries every scene's background.src and a load writes it back. A
// save made before a map was painted would put the grey-box back. The same
// rule as the binder's tech/apply/slot-backgrounds.cjs, applied in memory at
// load time (the source file is never written):
//   painted map (flags paintedLook), no story background switch (storyBg),
//   the save's picture is a grey-box (/assets/blockout/) or a superseded file.
// The picture put back is the world's own, or, when the world scene itself was
// left on a grey-box by an earlier raw load, its painted "day" variant
// (scenes value: { name, src, painted, storyBg, fallback }).
export const isGreyBox = (src) => /\/assets\/blockout\/[^/]+\.webp$/i.test(String(src ?? ""));

export function fixBackgrounds(blob, scenes, superseded = []) {
  const bg = blob?.data?.sceneBackgrounds;
  const fixed = [];
  const kept = [];
  if (!bg || typeof bg !== "object") return { fixed, kept };
  const sup = new Set(superseded);
  for (const [id, src] of Object.entries(bg)) {
    const s = scenes.get(id);
    if (!s) continue;
    const stale = (u) => isGreyBox(u) || sup.has(u);
    const want = s.src && !stale(s.src) ? s.src : (s.fallback && !stale(s.fallback) ? s.fallback : null);
    if (!want || want === src) continue;
    if (s.painted && !s.storyBg && stale(src)) { bg[id] = want; fixed.push(s.name ?? id); }
    else if (s.src !== src) kept.push(s.name ?? id);
  }
  return { fixed, kept };
}

// ── game state (switches, variables, time, evidence) ───────────────────────
const MOD = "fabula-ultima-companion";

/** From a party actor's { system, flags } (a live actor or a save's partyActorData). */
export function stateOf(actorLike, sceneName = null) {
  const props = actorLike?.system?.props ?? {};
  const switches = {};
  for (const r of Object.values(props.global_switch_table ?? {})) {
    if (!r || r.$deleted === true || !r.global_switch_name) continue;
    switches[String(r.global_switch_name)] = String(r.global_switch_boolean) === "on" || r.global_switch_boolean === true;
  }
  const variables = {};
  for (const r of Object.values(props.global_variable_table ?? {})) {
    if (!r || r.$deleted === true || !r.global_variable_name) continue;
    variables[String(r.global_variable_name)] = r.global_variable_value ?? "";
  }
  const f = actorLike?.flags?.[MOD] ?? {};
  const ts = f.timeState ?? {};
  const inv = f.investigation ?? {};
  return {
    switches,
    variables,
    time: { day: ts.day ?? null, period: ts.period ?? null },
    evidence: Object.keys(inv.evidence ?? {}).sort(),
    leads: Object.keys(inv.leads ?? {}).sort(),
    scene: sceneName,
  };
}

export const stateFromBlob = (blob) => stateOf(blob?.data?.partyActorData, blob?.data?.activeScene?.sceneName ?? null);

/** What a checkpoint's setup steps do to a state, for the compare view. */
export function applySetupToState(state, steps = []) {
  const s = { ...state, switches: { ...state.switches }, variables: { ...state.variables }, time: { ...state.time } };
  for (const st of steps) {
    if (st.type === "switch") s.switches[st.name] = st.on;
    else if (st.type === "variable") s.variables[st.name] = st.value;
    else if (st.type === "time") s.time = { day: st.day, period: st.period };
  }
  return s;
}

/** base → current, as a flat list of changes. Switches missing on one side count as off. */
export function diffStates(base, cur) {
  const out = [];
  if (base.time.day !== cur.time.day || base.time.period !== cur.time.period) {
    out.push({ kind: "time", name: "Time", from: `Day ${base.time.day} ${base.time.period}`, to: `Day ${cur.time.day} ${cur.time.period}` });
  }
  if ((base.scene ?? null) !== (cur.scene ?? null) && base.scene && cur.scene) out.push({ kind: "scene", name: "Scene", from: base.scene, to: cur.scene });
  const names = [...new Set([...Object.keys(base.switches), ...Object.keys(cur.switches)])].sort();
  for (const n of names) {
    const a = !!base.switches[n], b = !!cur.switches[n];
    if (a !== b) out.push({ kind: "switch", name: n, from: a ? "on" : "off", to: b ? "on" : "off" });
  }
  const vars = [...new Set([...Object.keys(base.variables), ...Object.keys(cur.variables)])].sort();
  for (const n of vars) {
    const a = String(base.variables[n] ?? ""), b = String(cur.variables[n] ?? "");
    if (a !== b) out.push({ kind: "variable", name: n, from: a || "(none)", to: b || "(none)" });
  }
  for (const [kind, key] of [["evidence", "evidence"], ["lead", "leads"]]) {
    const a = new Set(base[key] ?? []), b = new Set(cur[key] ?? []);
    for (const x of b) if (!a.has(x)) out.push({ kind, name: x, from: "-", to: "held" });
    for (const x of a) if (!b.has(x)) out.push({ kind, name: x, from: "held", to: "-" });
  }
  return out;
}

// ── automatic restore points ────────────────────────────────────────────────
// A snapshot is a whole save (~12 MB, ~2 s), so only events that matter get
// one: a player or GM decision, a battle, a one-shot story event (run memory),
// or a longer scene that writes story state. Ambient talk does not.
export const DECISION_TYPES = Object.freeze(["showChoices", "confirm", "offerItem", "pickMembers", "runCheck", "runContest", "pauseForGM", "nameInput"]);
export const BATTLE_TYPES = Object.freeze(["startBattle", "cardDuel", "startMinigame"]);
const STATE_TYPES = new Set(["setSwitch", "setVariable", "changeItems", "eraseEvent", "changeScene", "recoverAll", "changeFabulaPoints"]);

export function classifyEvent({ types = [], usesRunMemory = false, preset = false } = {}) {
  if (preset) return { major: false, why: "preset" };
  const t = new Set(types);
  if (BATTLE_TYPES.some((x) => t.has(x))) return { major: true, why: "battle" };
  if (DECISION_TYPES.some((x) => t.has(x))) return { major: true, why: "decision" };
  if (usesRunMemory) return { major: true, why: "once" };
  const writes = types.filter((x) => STATE_TYPES.has(x)).length;
  if (writes && types.length >= 6) return { major: true, why: "story" };
  return { major: false, why: "minor" };
}

export const AUTO_GAP_MS = Object.freeze({ event: 8000, battle: 8000, map: 60000 });
export const AFTER_CONSOLE_MS = 12000;

/**
 * Take an automatic point now? kind = event | battle | map.
 * ctx: { enabled, active, busy, now, lastAutoAt, lastConsoleAt, eventRunning, sameScene, suppressed }
 */
export function autoDecision(kind, ctx) {
  if (!ctx.enabled) return { take: false, why: "auto points off" };
  if (!ctx.active) return { take: false, why: "playtest mode off" };
  if (ctx.busy) return { take: false, why: "console busy" };
  if (ctx.suppressed) return { take: false, why: "replay of a known point" };
  // A console load moves the party itself (its own recovery point exists): that arrival is not a map change.
  // An event that starts right after a load still gets its point (the loaded state is the pre-event state).
  if (kind === "map" && ctx.lastConsoleAt && ctx.now - ctx.lastConsoleAt < AFTER_CONSOLE_MS) return { take: false, why: "just after a console change" };
  // Inside a running event the state is half-way through it; the event's own point covers it.
  if (ctx.eventRunning) return { take: false, why: "inside an event (its own point covers it)" };
  if (kind === "map" && ctx.sameScene) return { take: false, why: "same map" };
  const gap = AUTO_GAP_MS[kind] ?? 8000;
  if (ctx.lastAutoAt && ctx.now - ctx.lastAutoAt < gap) return { take: false, why: "too soon after the last point" };
  return { take: true, why: kind };
}

// ── journal: what each automatic point was taken before ────────────────────
// [{ seq, kind: event|battle|map, at, sourceId?, sceneId?, sceneName?, name?, decisions: [] }], oldest first.
export function journalAdd(journal, entry, max = JOURNAL_MAX) {
  const j = (journal ?? []).filter((e) => e.seq !== entry.seq);
  j.push({ decisions: [], ...entry });
  return j.slice(-max);
}

export const journalPrune = (journal, liveSeqs) => (journal ?? []).filter((e) => liveSeqs.has(e.seq));

/** A decision shown inside a running event: noted on that event's newest point. */
export function journalDecision(journal, sourceId, decision) {
  const j = [...(journal ?? [])];
  for (let i = j.length - 1; i >= 0; i--) {
    if (j[i].kind === "event" && j[i].sourceId === sourceId) {
      // A replay reaches the same choice menu again: refresh that record instead of listing it twice.
      const same = (d) => d.label === decision.label && d.row === decision.row && d.summary === decision.summary;
      const rest = (j[i].decisions ?? []).filter((d) => !same(d));
      j[i] = { ...j[i], decisions: [...rest, decision].slice(-5) };
      return { journal: j, hit: true };
    }
  }
  return { journal: j, hit: false };
}

/**
 * Which point a rewind control uses.
 *   current  — the running event's point
 *   previous — the newest event point that is not the running event
 *   decision — the newest event point that showed a decision
 *   map      — the newest map point on another scene than the current one
 */
export function pickTarget(journal, liveSeqs, mode, { runningSourceId = null, currentSceneId = null } = {}) {
  const live = (journal ?? []).filter((e) => liveSeqs.has(e.seq)).slice().reverse();
  if (mode === "current") return runningSourceId ? live.find((e) => e.kind === "event" && e.sourceId === runningSourceId) ?? null : null;
  if (mode === "previous") {
    const evs = live.filter((e) => e.kind === "event");
    if (runningSourceId) {
      const curIdx = evs.findIndex((e) => e.sourceId === runningSourceId);
      return evs.find((e, i) => i > curIdx && e.sourceId !== runningSourceId) ?? null;
    }
    return evs[0] ?? null;
  }
  if (mode === "decision") return live.find((e) => e.kind === "event" && (e.decisions?.length ?? 0) > 0) ?? null;
  if (mode === "map") return live.find((e) => e.kind === "map" && e.sceneId && e.sceneId !== currentSceneId) ?? null;
  return null;
}
