// ============================================================================
// Playtest Console v1.1 · "Where Next?" (lane WN) — the read-only core
// ----------------------------------------------------------------------------
// Pure ESM, no Foundry. One answer to "where do I go next?" from three
// sources, compared (PM handoffs/2026-12-27_pm_where-next.md):
//   1. the progress map  = what SHOULD be open (binder design/timeline SPINE,
//                          authored in tech/where-next/progress-map.json,
//                          installed as <world>/content/where-next.json)
//   2. the built events  = what IS open: every event tile / NPC token in the
//                          game data, searched for the row that sets a beat's
//                          switch; the gate is that event's own "available
//                          when", its "once only" memory, the tile / token
//                          being there (NPC routines from content/time.json)
//                          and every Condition row on the way to that row
//   3. the live state    = switches, variables, event memory, clock, quests
// A beat the design opens but whose built gate is shut (and waiting does not
// open it) is "Unexpectedly blocked", with the exact unmet conditions.
//
// The game's own rules decide every check: the caller passes the engine's
// EventSystem.Logic (event conditions) and time-core.js (clock, weather, fog,
// routines). Nothing here writes anything: the console panel and the node CLI
// (binder tech/where-next/where-next.mjs) both call analyze() and print it.
// ============================================================================

export const WN_VERSION = 1;
export const PERIODS = ["morning", "afternoon", "evening", "night"];
const PERIOD_LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" };
const MOD = "fabula-ultima-companion";
const EV = "oni-event-system";
export const STATUS = Object.freeze({ NOW: "available", LATER: "later", DONE: "completed", MISSED: "missed", BLOCKED: "blocked" });
export const STATUS_LABEL = Object.freeze({ available: "Available now", later: "Available later", completed: "Completed", missed: "Missed", blocked: "Unexpectedly blocked" });

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const nameKey = (raw) => String(raw ?? "").trim().toLowerCase().replace(/[\s_\-]+/g, "");
const isOnRaw = (raw) => raw === true || ["on", "true", "1", "yes"].includes(String(raw ?? "").trim().toLowerCase());
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
export const slotLabel = (day, period) => `Day ${day} ${PERIOD_LABEL[period] ?? period}`;
const stampOf = (day, period) => (Number(day) - 1) * 4 + Math.max(0, PERIODS.indexOf(period));
const fromStamp = (n) => ({ day: Math.floor(n / 4) + 1, period: PERIODS[((n % 4) + 4) % 4] });

// ── the state snapshot ──────────────────────────────────────────────────────
// One plain shape for a save file, a live game and a test:
// { source, label, switches: {name: bool}, variables: {name: number}, memory, time, quests, investigation,
//   activeScene: { id, name, code }, scenes: { id: { name, code } }, party: [name],
//   events: [{ sceneId, kind: "tile"|"token", id, name, hidden, data, routine }] }

/** Plain table rows → { name: bool } / { name: value } (deleted rows skipped). */
export function readSwitchTable(tbl) {
  const out = {};
  for (const row of Object.values(tbl ?? {})) {
    if (!row || row.$deleted === true) continue;
    const n = String(row.global_switch_name ?? "").trim();
    if (n) out[n] = isOnRaw(row.global_switch_boolean);
  }
  return out;
}
export function readVariableTable(tbl) {
  const out = {};
  for (const row of Object.values(tbl ?? {})) {
    if (!row || row.$deleted === true) continue;
    const n = String(row.global_variable_name ?? "").trim();
    if (n) out[n] = row.global_variable_value;
  }
  return out;
}

const docName = (d) => d?.name || d?.flags?.[MOD]?.m2name || d?.flags?.[MOD]?.eventsName || d?.flags?.[MOD]?.townName || d?.flags?.[MOD]?.keepName || "";
const routineTag = (d) => { const t = d?.flags?.[MOD]?.routine; return t?.npcId ? { npcId: String(t.npcId), anchor: t.anchor ? String(t.anchor) : null } : null; };

/** Event sources of one scene's plain tile / token documents. */
export function eventsOfScene(sceneId, tiles, tokens) {
  const out = [];
  for (const [kind, docs] of [["tile", tiles], ["token", tokens]]) {
    for (const d of Array.isArray(docs) ? docs : Object.values(docs ?? {})) {
      const data = d?.flags?.[EV];
      if (!data || !data.eventRows) continue;
      out.push({ sceneId, kind, id: d._id ?? d.id, name: docName(d) || (kind === "tile" ? "event tile" : "token"), hidden: d.hidden === true, data, routine: kind === "token" ? routineTag(d) : null });
    }
  }
  return out;
}

/**
 * Snapshot from a save-slot file ({ version, savedAt, label, data }) — the saves carry the party sheet, every scene's
 * tiles (sceneTileVisibility) and tokens (sceneTokenData) with their event flags. `scenes` = { id: { name, code } } from
 * the world's scene store (names and location codes are not in a save).
 */
export function snapshotFromSave(save, { scenes = {} } = {}) {
  const d = save?.data ?? save ?? {};
  const pa = d.partyActorData ?? {};
  const f = pa.flags?.[MOD] ?? {};
  const props = pa.system?.props ?? {};
  const sc = {};
  for (const [id, s] of Object.entries(scenes ?? {})) sc[id] = { name: s?.name ?? id, code: s?.code ?? null };
  const events = [];
  const ids = new Set([...Object.keys(d.sceneTileVisibility ?? {}), ...Object.keys(d.sceneTokenData ?? {})]);
  for (const sid of ids) {
    if (!sc[sid]) sc[sid] = { name: sid, code: null };
    events.push(...eventsOfScene(sid, d.sceneTileVisibility?.[sid], d.sceneTokenData?.[sid]));
  }
  const act = d.activeScene ?? {};
  if (act.sceneId && !sc[act.sceneId]) sc[act.sceneId] = { name: act.sceneName ?? act.sceneId, code: null };
  return {
    source: "save", label: save?.label ?? "", savedAt: save?.savedAt ?? null,
    switches: readSwitchTable(props.global_switch_table),
    variables: readVariableTable(props.global_variable_table),
    memory: f.eventState ?? {},
    time: f.timeState ?? null,
    quests: f.quests ?? null,
    investigation: f.investigation ?? null,
    activeScene: { id: act.sceneId ?? null, name: sc[act.sceneId]?.name ?? act.sceneName ?? null, code: sc[act.sceneId]?.code ?? null },
    scenes: sc,
    party: [1, 2, 3, 4].map((i) => props[`member_name_${i}`]).filter(Boolean),
    events,
  };
}

/** Snapshot from plain documents (the live game: party actor toObject(), scenes with their tiles / tokens). */
export function snapshotFromDocs({ party, scenes = [], activeSceneId = null, label = "live game" } = {}) {
  const f = party?.flags?.[MOD] ?? {};
  const props = party?.system?.props ?? {};
  const sc = {}, events = [];
  for (const s of scenes) {
    const id = s._id ?? s.id;
    sc[id] = { name: s.name ?? id, code: String(s.flags?.[MOD]?.locationCode ?? "").trim() || null };
    events.push(...eventsOfScene(id, s.tiles, s.tokens));
  }
  return {
    source: "live", label, savedAt: null,
    switches: readSwitchTable(props.global_switch_table),
    variables: readVariableTable(props.global_variable_table),
    memory: f.eventState ?? {},
    time: f.timeState ?? null,
    quests: f.quests ?? null,
    investigation: f.investigation ?? null,
    activeScene: { id: activeSceneId, name: sc[activeSceneId]?.name ?? null, code: sc[activeSceneId]?.code ?? null },
    scenes: sc,
    party: [1, 2, 3, 4].map((i) => props[`member_name_${i}`]).filter(Boolean),
    events,
  };
}

// ── reading the state the way the game does ─────────────────────────────────
function switchGetter(snap, overlay) {
  const map = new Map(Object.entries(snap.switches ?? {}).map(([k, v]) => [nameKey(k), !!v]));
  return (name) => {
    const k = nameKey(name);
    if (overlay && overlay.has(k)) return overlay.get(k);
    return map.get(k) ?? false;
  };
}

/** FU.Time.context() for (day, period) from a snapshot (switches feed the routine / condition flags, as time-runtime does). */
export function timeContext(snap, deps, at = null) {
  const T = deps.Time;
  const st = T.normalize(snap.time ?? T.initialState());
  if (at) { st.day = at.day; st.period = at.period; }
  return T.context({ ...st, flags: { ...(snap.switches ?? {}), ...(st.flags ?? {}) } }, deps.calendar ?? {});
}

function questStatus(snap, id) { return snap.quests?.quests?.[id]?.status ?? null; }
function questObjective(snap, id, obj) {
  const rec = snap.quests?.quests?.[id];
  if (!rec) return null;
  const o = rec.obj?.[obj];
  return o?.s ?? o?.state ?? "open";
}

/** The condition reader EventSystem.Logic.evalCondition expects (event-gameState.js readerFor), for one event source. */
export function readerFor(snap, deps, { sceneId = null, sourceId = null, ctx = null, overlay = null } = {}) {
  const sw = switchGetter(snap, overlay);
  const vars = new Map(Object.entries(snap.variables ?? {}).map(([k, v]) => [nameKey(k), v]));
  const mem = snap.memory?.[String(sceneId ?? "")]?.[String(sourceId ?? "")] ?? {};
  const tc = ctx ?? timeContext(snap, deps);
  return {
    switch: (n) => sw(n),
    variable: (n) => num(vars.get(nameKey(n)), 0),
    self: (slot) => mem.self?.[slot] === true,
    runs: () => num(mem.runs, 0),
    erased: () => mem.erased === true,
    timeContext: () => tc,
    questStatus: (id) => questStatus(snap, id),
    questObjective: (id, obj) => questObjective(snap, id, obj),
    // not knowable offline: items / zenit / members / forms / offerings read as nothing
  };
}

// ── conditions in the progress map ──────────────────────────────────────────
// Short strings, turned into the engine's own condition objects:
//   "name" / "!name"          switch on / off
//   "day>=2", "day=1"         day compare (=, !=, >, >=, <, <=)
//   "period=evening,night"    time of day
//   "fog" / "!fog"            the fog is out / not
//   "quest:MQ01_MISSING=notGiven" (any quest state Logic knows; "!quest:..." = not)
export function parseCond(s) {
  if (s && typeof s === "object") return s;
  let t = String(s ?? "").trim();
  let neg = false;
  if (t.startsWith("!")) { neg = true; t = t.slice(1).trim(); }
  let m;
  if ((m = t.match(/^day\s*(=|!=|>=|<=|>|<)\s*(\d+)$/i))) return { kind: "time", test: "day", op: m[1], value: Number(m[2]) };
  if ((m = t.match(/^(period|weekday|weather)\s*=\s*(.+)$/i))) return { kind: "time", test: m[1].toLowerCase(), values: m[2].split(",").map((x) => x.trim()), want: neg ? "no" : "yes", _neg: neg };
  if (/^fog$/i.test(t)) return { kind: "time", test: "fog", want: neg ? "no" : "yes" };
  if ((m = t.match(/^quest:([^=:]+)(?::([^=]+))?=(.+)$/i))) return { kind: "quest", quest: m[1].trim(), obj: (m[2] ?? "").trim(), state: m[3].trim(), want: neg ? "no" : "yes" };
  return { kind: "switch", name: t, want: neg ? "off" : "on" };
}

/** Evaluate one condition with the engine's Logic (period/weekday/weather lists are negated here: the engine has no "not" for them). */
function evalOne(deps, cond, reader) {
  const ok = deps.Logic.evalCondition(cond, reader);
  return cond?._neg ? !ok : ok;
}

/** What a condition reads now, for the "current value" column. */
function currentOf(cond, reader) {
  const c = cond ?? {};
  switch (c.kind) {
    case "switch": return reader.switch(c.name) ? "on" : "off";
    case "variable": return String(reader.variable(c.name));
    case "self": return reader.self(c.slot) ? "on" : "off";
    case "hasRun": return `${reader.runs()} run(s)`;
    case "quest": return c.obj ? String(reader.questObjective(c.quest, c.obj) ?? "not given") : String(reader.questStatus(c.quest) ?? "not given");
    case "time": {
      const tc = reader.timeContext() ?? {};
      if (c.test === "day") return `Day ${tc.day}`;
      if (c.test === "period") return String(tc.period);
      if (c.test === "weekday") return String(tc.weekday);
      if (c.test === "weather" || c.test === "badWeather") return String(tc.weather);
      if (c.test === "fog") return tc.fog ? "fog" : "no fog";
      if (c.test === "daysSince") return tc.flagDays?.[c.name] == null ? "never" : `${num(tc.day) - num(tc.flagDays[c.name])} day(s)`;
      return "";
    }
    default: return "";
  }
}

/** One unmet condition as data: { kind, name?, want, current, text, waitable }. */
function unmetItem(deps, cond, reader, negate = false) {
  const c = deps.Logic.normalizeCondition(cond);
  const neg = !!cond?._neg !== negate;
  let want, text;
  if (c.kind === "switch") {
    const w = negate ? (c.want === "on" ? "off" : "on") : c.want;
    want = w; text = `switch ${c.name} = ${w}`;
    return { kind: "switch", name: c.name, want, current: currentOf(c, reader), text, waitable: false };
  }
  const base = deps.Logic.describeCondition(c);
  text = neg ? `NOT (${base})` : base;
  const waitable = c.kind === "time";
  return { kind: c.kind, name: c.name || c.quest || c.test || "", want: neg ? "false" : "true", current: currentOf(c, reader), text, waitable };
}

// ── built events: where does a switch get turned on? ────────────────────────
/** The switches a row turns on / off: [{ name, value }] (setSwitch, evidence / lead ids, quest give, simple runCode). */
export function writesOf(row) {
  const out = [];
  if (!row || typeof row !== "object") return out;
  switch (row.type) {
    case "setSwitch":
      if ((row.scope ?? "story") === "story" && row.name) out.push({ name: String(row.name), value: String(row.value ?? "on") !== "off" });
      break;
    case "invAddEvidence": case "invAddLead":
      if (row.id) out.push({ name: String(row.id), value: true });
      break;
    case "questGive":
      if (row.id) out.push({ name: `Q_${row.id}`, value: true });
      break;
    case "runCode": {
      const re = /setSwitch\(\s*["'`]([A-Za-z0-9_]+)["'`]\s*,\s*(true|false|!0|!1)\s*\)/g;
      let m; while ((m = re.exec(String(row.code ?? "")))) out.push({ name: m[1], value: m[2] === "true" || m[2] === "!0", approx: true });
      break;
    }
    default: break;
  }
  return out;
}

function rowsOf(raw) {
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return []; } }
  return Array.isArray(raw) ? raw : [];
}

/** The child lists of a row with what it takes to enter each: [{ rows, step }] (step null = always entered). */
function childLists(row) {
  const out = [];
  switch (row.type) {
    case "condition":
      out.push({ rows: rowsOf(row.thenRows), step: { type: "cond", row, branch: true } });
      out.push({ rows: rowsOf(row.elseRows), step: { type: "cond", row, branch: false } });
      return out;
    case "showChoices":
      for (const o of row.options ?? []) out.push({ rows: rowsOf(o?.rows), step: { type: "choice", text: `choose "${o?.label ?? "?"}"` } });
      return out;
    case "pauseForGM":
      for (const o of row.choices ?? []) out.push({ rows: rowsOf(o?.rows), step: { type: "gm", text: `GM picks "${o?.label ?? o?.text ?? "?"}"` } });
      return out;
    case "confirm":
      out.push({ rows: rowsOf(row.yesRows), step: { type: "choice", text: `answer yes to "${String(row.text ?? "").slice(0, 60)}"` } });
      out.push({ rows: rowsOf(row.noRows), step: { type: "choice", text: `answer no to "${String(row.text ?? "").slice(0, 60)}"` } });
      return out;
    case "runCheck":
      out.push({ rows: rowsOf(row.successRows), step: { type: "check", text: "pass the check" } });
      out.push({ rows: rowsOf(row.failureRows), step: { type: "check", text: "fail the check" } });
      return out;
    case "startBattle":
      out.push({ rows: rowsOf(row.victoryRows), step: { type: "battle", text: "win the battle" } });
      out.push({ rows: rowsOf(row.defeatRows), step: { type: "battle", text: "lose the battle" } });
      return out;
    case "loop":
      out.push({ rows: rowsOf(row.rows), step: null });
      return out;
    default:
      // any other row type that owns rows (future types): entered as is
      for (const [k, v] of Object.entries(row)) {
        if (Array.isArray(v) && v.some((x) => x && typeof x === "object" && typeof x.type === "string")) out.push({ rows: v, step: null });
        else if (Array.isArray(v)) for (const x of v) if (x && typeof x === "object" && Array.isArray(x.rows)) out.push({ rows: x.rows, step: { type: "choice", text: `${k}: "${x.label ?? "?"}"` } });
      }
      return out;
  }
}

/**
 * Every switch write in an event's rows, with the static path that reaches it:
 * [{ name, value, rowId, row, path: [step...] }]  (row = the row object itself: the simulation marks the rows it reaches)
 */
export function collectWrites(rawRows, path = [], out = [], depth = 0) {
  if (depth > 60) return out;
  for (const row of rowsOf(rawRows)) {
    if (!row || typeof row !== "object") continue;
    for (const w of writesOf(row)) out.push({ ...w, rowId: row.id ?? null, row, path });
    for (const { rows, step } of childLists(row)) collectWrites(rows, step ? [...path, step] : path, out, depth + 1);
  }
  return out;
}

/** Index: nameKey(switch) → [site] over every event source of the snapshot (switch turned ON only). */
export function indexWriters(snap) {
  const idx = new Map();
  for (const src of snap.events ?? []) {
    for (const w of collectWrites(src.data?.eventRows)) {
      if (!w.value) continue;
      const k = nameKey(w.name);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push({ src, ...w });
    }
  }
  return idx;
}

/** Routine presence, as time-npc-routines.js shouldShow (scene code + routine + anchor). */
function tokenPresent(src, snap, deps, ctx) {
  const code = snap.scenes?.[src.sceneId]?.code ?? null;
  if (src.kind !== "token") return { ok: !src.hidden, why: src.hidden ? `the event tile "${src.name}" is hidden` : "" };
  const tag = src.routine;
  const routine = tag && code ? (deps.routines ?? []).find((r) => r.npcId === tag.npcId) : null;
  if (!routine) return { ok: !src.hidden, why: src.hidden ? `${src.name} is hidden (no routine shows them; only an event can)` : "" };
  const res = deps.Time.resolveRoutine(routine, ctx);
  const ok = !!res?.present && res.location === code && (!tag.anchor || !res.anchor || tag.anchor === res.anchor);
  return { ok, why: ok ? "" : res?.present ? `${src.name} is at ${res.location}${res.anchor ? ` (${res.anchor})` : ""} now, not at this spot` : `${src.name} is not out anywhere now (routine ${tag.npcId})`, routine: true };
}

// ── a dry run of an event ───────────────────────────────────────────────────
// Runs the rows the way event-executeCore does, against the snapshot, without doing anything: a Condition row takes the
// branch its checks give (the engine's own Logic), switch writes earlier in the same run count for later checks, and
// every player / GM / dice decision (choices, confirm, Pause for GM buttons, checks, battles) and every switch a
// runCode row may set is tried both ways. Result: the rows a run can reach now, and for each Condition row the checks
// that stopped a branch. Bounded: a huge event that blows the budget falls back to the static path checks.
const SIM_MAX_STATES = 48;
const SIM_MAX_STEPS = 60000;
const UNKNOWN = "?";

function codeSwitchNames(row) {
  const code = String(row?.code ?? "");
  if (!/setSwitch/.test(code)) return [];
  const names = new Set();
  const re = /["'`]([A-Za-z][A-Za-z0-9_]{2,})["'`]/g;
  let m; while ((m = re.exec(code))) names.add(m[1]);
  return [...names];
}

export function simulateSource(src, snap, deps, ctx) {
  const reached = new Set();
  const visits = new Map();     // condition row → { took: Set<bool>, why: { true: [item], false: [item] } }
  let steps = 0, truncated = false;
  const baseReader = readerFor(snap, deps, { sceneId: src.sceneId, sourceId: src.id, ctx });
  // a Pass Time / Sleep row moves this run's clock: later checks read the new period (the tower's "watch until evening")
  const ctxAt = new Map();
  const ctxOf = (at) => { if (!at) return ctx; const k = stampOf(at.day, at.period); if (!ctxAt.has(k)) ctxAt.set(k, timeContext(snap, deps, at)); return ctxAt.get(k); };
  const readerWith = (st) => { const tc = ctxOf(st.at); return { ...baseReader, timeContext: () => tc, switch: (n) => { const k = nameKey(n); if (st.ov.has(k)) return st.ov.get(k) === true; return baseReader.switch(n); } }; };
  const sig = (st) => (st.k ??= [...st.ov].map(([k, v]) => `${k}:${v}`).sort().join("|")) + (st.ended ? "#E" : "") + (st.broke ? "#B" : "") + (st.at ? `@${st.at.day}${st.at.period}` : "");
  const dedup = (states) => {
    const seen = new Set(), out = [];
    for (const s of states) { const k = sig(s); if (!seen.has(k)) { seen.add(k); out.push(s); } }
    if (out.length > SIM_MAX_STATES) { truncated = true; return out.slice(0, SIM_MAX_STATES); }
    return out;
  };
  const clone = (st) => ({ ov: new Map(st.ov), ended: st.ended, broke: st.broke, at: st.at, k: st.k });
  const passTime = (st, row) => {
    const cur = st.at ?? { day: ctx.day, period: ctx.period };
    let next;
    if (row.type === "timeSleep") next = { day: cur.day + 1, period: "morning" };
    else if (row.mode === "periods") next = fromStamp(stampOf(cur.day, cur.period) + Math.max(1, num(row.periods, 1)));
    else { const want = PERIODS.includes(row.until) ? row.until : "evening"; next = { day: PERIODS.indexOf(want) > PERIODS.indexOf(cur.period) ? cur.day : cur.day + 1, period: want }; }
    return { ...st, at: next };
  };

  function runList(rows, states, depth) {
    let cur = states;
    for (const row of rowsOf(rows)) {
      if (!row || typeof row !== "object") continue;
      const live = cur.filter((s) => !s.ended && !s.broke);
      const parked = cur.filter((s) => s.ended || s.broke);
      if (!live.length) return cur;
      if (++steps > SIM_MAX_STEPS) { truncated = true; return cur; }
      reached.add(row);
      const next = [];
      for (const st of live) next.push(...runRow(row, st, depth));
      // states only multiply where a row forks: fold duplicates there (cheap rows stay cheap)
      cur = next.length > live.length ? dedup([...parked, ...next]) : [...parked, ...next];
    }
    return cur;
  }

  function writeInto(st, row) {
    for (const w of writesOf(row)) if (!w.approx) { st.ov.set(nameKey(w.name), w.value); st.k = null; }
    if (row.type === "runCode") for (const n of codeSwitchNames(row)) { st.ov.set(nameKey(n), UNKNOWN); st.k = null; }
  }

  function runRow(row, st, depth) {
    if (depth > 40) { truncated = true; return [st]; }
    switch (row.type) {
      case "endEvent": return [{ ...st, ended: true }];
      case "timePass": case "timeSleep": return [passTime(st, row)];
      case "breakLoop": return [{ ...st, broke: true }];
      case "condition": {
        const set = deps.Logic.conditionSet(row);
        const unknown = set.list.some((c) => c.kind === "switch" && st.ov.get(nameKey(c.name)) === UNKNOWN);
        const v = visits.get(row) ?? { took: new Set(), why: {} };
        visits.set(row, v);
        if (unknown) {
          v.took.add(true); v.took.add(false);
          return [...runList(row.thenRows, [clone(st)], depth + 1), ...runList(row.elseRows, [clone(st)], depth + 1)];
        }
        const reader = readerWith(st);
        const results = set.list.map((c) => deps.Logic.evalCondition(c, reader));
        const val = set.mode === "any" ? results.some(Boolean) : results.every(Boolean);
        v.took.add(val);
        if (!v.why[!val]) v.why[!val] = whyNot(deps, set, results, reader, !val);
        return runList(val ? row.thenRows : row.elseRows, [st], depth + 1);
      }
      case "loop": {
        let states = [st];
        const out = [];
        for (let i = 0; i < 2 && states.length; i++) {
          const after = runList(row.rows, states.map(clone), depth + 1);
          for (const s of after) if (s.broke || s.ended) out.push({ ...s, broke: false }); 
          states = after.filter((s) => !s.broke && !s.ended);
        }
        return dedup([...out, ...states]);
      }
      default: {
        writeInto(st, row);
        const kids = childLists(row);
        if (!kids.length) return [st];
        const forks = row.type === "pauseForGM" && !kids.length ? [] : kids;
        const out = [];
        for (const { rows } of forks) out.push(...runList(rows, [clone(st)], depth + 1));
        // a decision may also take no listed branch (Do Something Else..., a Pause with no buttons, an empty "no" list)
        if (row.type === "showChoices" || row.type === "pauseForGM" || row.type === "confirm") out.push(clone(st));
        return out.length ? out : [st];
      }
    }
  }

  const start = { ov: new Map(), ended: false, broke: false, at: null };
  runList(src.data?.eventRows, [start], 0);
  return { reached, visits, truncated };
}

/** The checks of a Condition row that must change for `branch` to be taken. */
function whyNot(deps, set, results, reader, branch) {
  if (branch) {
    const items = set.list.filter((_, i) => !results[i]).map((c) => unmetItem(deps, c, reader));
    return set.mode === "any" && items.length > 1 ? [{ kind: "any", text: `one of: ${items.map((i) => i.text).join(" | ")}`, items, waitable: items.some((i) => i.waitable), current: items.map((i) => i.current).join(" | ") }] : items;
  }
  const items = set.list.filter((_, i) => results[i]).map((c) => unmetItem(deps, c, reader, true));
  return set.mode === "all" && items.length > 1 ? [{ kind: "any", text: `one of: ${items.map((i) => i.text).join(" | ")}`, items, waitable: items.some((i) => i.waitable), current: items.map((i) => i.current).join(" | ") }] : items;
}

/**
 * Is this write site open at ctx? → { open, unmet: [item], present }.
 * Gate = the source is there + the event is offered (erased / once only / available when) + a run that starts now can
 * reach the row (simulateSource). `cache` (a Map) keeps one dry run per source and time slot.
 */
export function evalSite(site, snap, deps, ctx, cache = null) {
  const { src } = site;
  const reader = readerFor(snap, deps, { sceneId: src.sceneId, sourceId: src.id, ctx });
  const unmet = [];
  const pres = tokenPresent(src, snap, deps, ctx);
  if (!pres.ok) unmet.push({ kind: "presence", name: src.name, want: "present", current: "absent", text: pres.why || `${src.name} is not there`, waitable: !!pres.routine });
  const data = src.data ?? {};
  if (reader.erased()) unmet.push({ kind: "memory", name: src.name, want: "not erased", current: "erased", text: "the event erased itself after running", waitable: false });
  if (data.onceOnly && reader.runs() > 0) unmet.push({ kind: "memory", name: src.name, want: "never run", current: `${reader.runs()} run(s)`, text: "it runs once and has already run", waitable: false });
  if (data.availableWhen && data.availableWhen.kind && data.availableWhen.kind !== "none") {
    if (!deps.Logic.evalCondition(data.availableWhen, reader)) unmet.push({ ...unmetItem(deps, data.availableWhen, reader), via: "available when" });
  }
  const key = `${src.sceneId}.${src.kind}.${src.id}|${ctx.day}:${ctx.period}`;
  let sim = cache?.get(key);
  if (!sim) { sim = simulateSource(src, snap, deps, ctx); cache?.set(key, sim); }
  if (!sim.reached.has(site.row)) {
    const why = [];
    for (const step of site.path) {
      if (step.type !== "cond") continue;
      const v = sim.visits.get(step.row);
      if (!v || v.took.has(step.branch)) continue;
      for (const it of v.why[step.branch] ?? []) if (!why.some((w) => w.text === it.text)) why.push(it);
    }
    if (!why.length) why.push({ kind: "flow", text: sim.truncated ? "the event is too branchy to follow here (dry run cut short)" : "a run that starts now ends before this step (an earlier branch of the same event)", want: "reached", current: "not reached", waitable: false });
    unmet.push(...why);
  }
  return { open: unmet.length === 0, unmet, present: pres.ok, truncated: sim.truncated };
}

const siteWhere = (site, snap) => {
  const s = snap.scenes?.[site.src.sceneId];
  return { sceneId: site.src.sceneId, scene: s?.name ?? site.src.sceneId, code: s?.code ?? null, source: site.src.name, kind: site.src.kind, sourceId: site.src.id };
};
const choiceSteps = (site) => site.path.filter((p) => p.type !== "cond").map((p) => p.text);

// ── one beat ────────────────────────────────────────────────────────────────
function evalConds(deps, conds, reader) {
  const unmet = [];
  for (const s of list(conds)) {
    if (Array.isArray(s)) {   // a nested list = any one of them
      const cs = s.map(parseCond);
      if (cs.some((c) => evalOne(deps, c, reader))) continue;
      const items = cs.map((c) => unmetItem(deps, c, reader));
      unmet.push({ kind: "any", text: `one of: ${items.map((i) => i.text).join(" | ")}`, items, waitable: items.every((i) => i.waitable), current: items.map((i) => i.current).join(" | ") });
      continue;
    }
    const c = parseCond(s);
    if (!evalOne(deps, c, reader)) unmet.push(unmetItem(deps, c, reader));
  }
  return unmet;
}
const anyGroupMet = (deps, groups, reader) => list(groups).some((g) => evalConds(deps, list(g), reader).length === 0);

/** The future (day, period) slots to try: the next `n` periods after now. */
function futureSlots(snap, deps, n) {
  const st = deps.Time.normalize(snap.time ?? deps.Time.initialState());
  const now = stampOf(st.day, st.period);
  return Array.from({ length: n }, (_, i) => fromStamp(now + 1 + i));
}

/**
 * Status of one beat.
 * beat = { id, title, place?, action?, needs?: [cond], done?: [cond] (any) | doneAll?: [cond], missed?: [[cond]] (any group),
 *          built?: { sets?: [switch], worldEvent?: id, none?: true, note? }, window?: { at: { day, period } }, ... }
 */
export function beatStatus(beat, snap, deps, ctx, writers, opts = {}) {
  const reader = readerFor(snap, deps, { ctx });
  const horizon = opts.horizon ?? 28;
  const base = { id: beat.id, title: beat.title, place: beat.place ?? null, action: beat.action ?? beat.title, order: beat.order ?? 999, direct: !!beat.direct, chapter: beat.chapter ?? null, kind: beat.class ?? null, offscreen: !!beat.offscreen, covers: list(beat.covers) };

  // completed
  // urgent: the map says this beat matters right now (a rescue window about to close)
  base.urgent = !!(beat.priority && evalConds(deps, beat.priority, reader).length === 0);
  const doneAny = beat.done ? list(beat.done).some((s) => (Array.isArray(s) ? evalConds(deps, s, reader).length === 0 : evalOne(deps, parseCond(s), reader))) : false;
  const doneAll = beat.doneAll ? evalConds(deps, beat.doneAll, reader).length === 0 : false;
  if (doneAny || doneAll) return { ...base, status: STATUS.DONE, unmet: [] };

  // missed (an authored window that has closed)
  if (beat.missed && anyGroupMet(deps, beat.missed, reader)) return { ...base, status: STATUS.MISSED, unmet: [], note: beat.missedNote ?? null };
  // a whole part of the game closed (map.closed: the point of no return, the end of the campaign)
  for (const w of list(opts.closed)) {
    if (!list(w.chapters).includes(beat.chapter) || list(w.except).includes(beat.id)) continue;
    if (evalConds(deps, w.when, reader).length === 0) return { ...base, status: STATUS.MISSED, unmet: [], note: w.note ?? "closed" };
  }

  // design: what SHOULD be true for it to be open
  const designUnmet = evalConds(deps, beat.needs, reader);
  const slots = futureSlots(snap, deps, horizon);
  const whenOpens = (test) => {
    for (const at of slots) { const c = timeContext(snap, deps, at); if (test(c)) return at; }
    return null;
  };
  if (designUnmet.length) {
    const onlyTime = designUnmet.every((u) => u.waitable);
    const at = onlyTime ? whenOpens((c) => evalConds(deps, beat.needs, readerFor(snap, deps, { ctx: c })).length === 0) : null;
    return { ...base, status: STATUS.LATER, unmet: designUnmet, design: true, opensAt: at, timed: !!(beat.window || beat.class === "fixed" || beat.class === "recurring") };
  }

  // built: the world event's gate
  const built = beat.built ?? {};
  if (built.none) return { ...base, status: STATUS.NOW, unmet: [], note: built.note ?? "no event: the GM runs it" };
  if (built.worldEvent) {
    const ev = (deps.calendar?.worldEvents ?? []).find((e) => e.id === built.worldEvent);
    if (!ev) return { ...base, status: STATUS.BLOCKED, unmet: [{ kind: "built", text: `no world event ${built.worldEvent} in content/time.json`, current: "missing", want: "present", waitable: false }] };
    const sw = (n) => reader.switch(n);
    const holds = (ev.ifAll ?? []).every(sw) && !(ev.ifNone ?? []).some(sw);
    const at = ev.endOf ? { day: Number(ev.endOf.day), period: ev.endOf.period } : null;
    const now = stampOf(ctx.day, ctx.period);
    const future = at && stampOf(at.day, at.period) >= now;
    if (!holds) {
      const unmet = [...(ev.ifAll ?? []).filter((n) => !sw(n)).map((n) => ({ kind: "switch", name: n, want: "on", current: "off", text: `switch ${n} = on`, waitable: false })),
        ...(ev.ifNone ?? []).filter(sw).map((n) => ({ kind: "switch", name: n, want: "off", current: "on", text: `switch ${n} = off`, waitable: false }))];
      return { ...base, status: future ? STATUS.LATER : STATUS.MISSED, unmet, worldEvent: ev.id, opensAt: null, note: future ? "its world event will not fire as things stand" : "its world event did not fire" };
    }
    if (!future && built.ifPassed === "missed") return { ...base, status: STATUS.MISSED, unmet: [], worldEvent: ev.id, note: built.passedNote ?? `world event ${ev.id} did not fire` };
    return { ...base, status: future ? STATUS.LATER : STATUS.BLOCKED, unmet: future ? [] : [{ kind: "built", text: `world event ${ev.id} should have fired at the end of ${slotLabel(at.day, at.period)}`, want: "fired", current: "not fired", waitable: false }], worldEvent: ev.id, opensAt: at, timed: true, firesAtEndOf: at };
  }
  const sets = list(built.sets ?? beat.done ?? []).filter((s) => !/^!/.test(String(s)) && !/[=<>:]/.test(String(s)));
  const sites = sets.flatMap((s) => writers.get(nameKey(s)) ?? []);
  const filtered = built.scene ? sites.filter((x) => [snap.scenes?.[x.src.sceneId]?.code, snap.scenes?.[x.src.sceneId]?.name].includes(built.scene)) : sites;
  if (!filtered.length) {
    return { ...base, status: STATUS.BLOCKED, unmet: [{ kind: "built", text: `no event in the game data turns on ${sets.join(" / ") || "(nothing named)"}`, want: "an event", current: "none found", waitable: false }], noWriter: true };
  }
  const evals = filtered.map((site) => ({ site, r: evalSite(site, snap, deps, ctx, opts.cache) }));
  const open = evals.find((e) => e.r.open);
  if (open) return { ...base, status: STATUS.NOW, unmet: [], where: siteWhere(open.site, snap), steps: choiceSteps(open.site), sites: filtered.length };
  // waiting? (same switches, a later period: routines, time-of-day gates, fog)
  for (const at of slots) {
    const c = timeContext(snap, deps, at);
    const e = filtered.find((site) => evalSite(site, snap, deps, c, opts.cache).open);
    if (e) {
      const best = pickBest(evals);
      return { ...base, status: STATUS.LATER, unmet: best.r.unmet, opensAt: at, where: siteWhere(e, snap), builtWait: true, timed: !!(beat.window || beat.class === "fixed" || beat.class === "recurring") };
    }
  }
  const best = pickBest(evals);
  return { ...base, status: STATUS.BLOCKED, unmet: best.r.unmet, where: siteWhere(best.site, snap), sites: filtered.length };
}

function pickBest(evals) {
  const score = (e) => e.r.unmet.filter((u) => !u.waitable).length * 10 + e.r.unmet.length;
  return [...evals].sort((a, b) => score(a) - score(b))[0];
}

// ── the whole answer ────────────────────────────────────────────────────────
/**
 * analyze({ map, snapshot, deps }) → the "Where Next?" answer.
 * deps = { Logic (EventSystem.Logic), Time (time-core.js), calendar (time.json calendar), routines (time.json routines) }
 */
export function analyze({ map, snapshot, deps, opts = {} }) {
  if (!deps?.Logic?.evalCondition || !deps?.Time?.context) throw new Error("where-next: deps.Logic and deps.Time are required");
  const snap = snapshot;
  const ctx = timeContext(snap, deps);
  const writers = indexWriters(snap);
  const cache = new Map();
  const beats = (map?.beats ?? []).map((b) => beatStatus(b, snap, deps, ctx, writers, { ...opts, cache, closed: map?.closed }));
  const by = (st) => beats.filter((b) => b.status === st).sort((a, b) => a.order - b.order);
  const done = by(STATUS.DONE);
  const avail = by(STATUS.NOW);
  const later = by(STATUS.LATER);
  const blocked = by(STATUS.BLOCKED);
  const missed = by(STATUS.MISSED);
  const lastDone = [...done].sort((a, b) => b.order - a.order)[0] ?? null;
  const milestone = [...done].filter((b) => b.kind === "milestone" || b.kind === "fixed").sort((a, b) => b.order - a.order)[0] ?? lastDone;
  // a fixed beat that is open now (the First Fog, the morning after) comes first: it will not wait
  const recommended = avail.find((b) => !b.offscreen && b.urgent) ?? avail.find((b) => !b.offscreen && b.kind === "fixed") ?? avail.find((b) => !b.offscreen) ?? null;
  const nextDirect = beats.filter((b) => b.direct && b.status !== STATUS.DONE).sort((a, b) => a.order - b.order)[0] ?? null;
  const upcoming = upcomingBeats(snap, deps, ctx, beats, map, opts);
  const place = snap.activeScene ?? {};
  return {
    version: WN_VERSION,
    source: { kind: snap.source, label: snap.label, savedAt: snap.savedAt },
    where: {
      day: ctx.day, period: ctx.period, weekday: ctx.weekday, date: ctx.date?.text ?? null, weather: ctx.weather, fog: !!ctx.fog,
      scene: place.name ?? null, code: place.code ?? null, placeName: placeName(map, place.code, place.name),
      lastMilestone: milestone ? { id: milestone.id, title: milestone.title } : null,
      phase: phaseOf(snap, map),
    },
    recommended, nextDirect: nextDirect && nextDirect.id !== recommended?.id ? nextDirect : null,
    available: avail, later, completed: done, missed, blocked, upcoming, beats,
    counts: { total: beats.length, available: avail.length, later: later.length, completed: done.length, missed: missed.length, blocked: blocked.length },
  };
}

function placeName(map, code, fallback) {
  if (!code) return fallback ?? null;
  return map?.places?.[code] ?? fallback ?? code;
}

function phaseOf(snap, map) {
  const order = map?.phases ?? [];
  let cur = null;
  const sw = switchGetter(snap);
  for (const p of order) if (!list(p.when).length || list(p.when).some((s) => sw(String(s)))) cur = p.id;
  return cur;
}

/** Timed beats ahead: beats waiting only for the clock (fixed / recurring windows) and fog periods from the calendar. */
function upcomingBeats(snap, deps, ctx, beats, map, opts) {
  const out = [];
  for (const b of beats) {
    if (b.status !== STATUS.LATER || !b.timed) continue;
    const at = b.firesAtEndOf ?? b.opensAt;
    if (!at) continue;
    out.push({ id: b.id, title: b.title, at, text: `${b.title}: ${b.firesAtEndOf ? `end of ${slotLabel(at.day, at.period)}` : slotLabel(at.day, at.period)}${relWhen(ctx, at)}` });
  }
  // the next fog periods (the calendar's schedule, fogOff included)
  const st = deps.Time.normalize(snap.time ?? deps.Time.initialState());
  const now = stampOf(st.day, st.period);
  const fogs = [];
  for (let i = 0; i < (opts.fogHorizon ?? 16) && fogs.length < 2; i++) {
    const at = fromStamp(now + i);
    const w = deps.Time.weatherAt({ ...st, flags: { ...(snap.switches ?? {}), ...(st.flags ?? {}) } }, deps.calendar ?? {}, at.day, at.period);
    if (w === "fog" && !(fogs.length && stampOf(fogs[fogs.length - 1].day, fogs[fogs.length - 1].period) === stampOf(at.day, at.period) - 1)) fogs.push(at);
  }
  for (const at of fogs) out.push({ id: "FOG", title: "Fog", at, text: `Fog: ${slotLabel(at.day, at.period)}${relWhen(ctx, at)}${i0(at, now) ? " (now)" : ""}` });
  return out.sort((a, b) => stampOf(a.at.day, a.at.period) - stampOf(b.at.day, b.at.period));
}
const i0 = (at, now) => stampOf(at.day, at.period) === now;
function relWhen(ctx, at) {
  if (at.day === ctx.day) return at.period === ctx.period ? "" : ` (this ${at.period === "night" ? "night" : at.period})`;
  if (at.day === ctx.day + 1) return ` (tomorrow ${at.period})`;
  return "";
}

// ── words ───────────────────────────────────────────────────────────────────
const unmetLine = (u) => (u.kind === "switch" ? `${u.name} must be ${u.want} (now ${u.current})` : u.kind === "any" ? `${u.text} (now ${u.current})` : `${u.text}${u.current ? ` (now ${u.current})` : ""}`);
export const unmetText = (u) => unmetLine(u);

function beatLine(b, map) {
  // an NPC talk: where that NPC is now; anything else: the beat's own place
  const live = b.where && b.where.kind === "token" ? (b.where.code ? (map?.places?.[b.where.code] ?? b.where.scene) : b.where.scene) : null;
  const where = live ?? (b.place ? (map?.places?.[b.place] ?? b.place) : b.where?.scene ?? null);
  return `${b.id} ${b.action}${where && !String(b.action).includes(where) ? ` (${where})` : ""}`;
}

/** The plain-text block for "Copy current progress" and the CLI. */
export function formatText(res, map, { full = false } = {}) {
  const L = [];
  const w = res.where;
  const when = `Day ${w.day}${w.weekday ? ` (${w.weekday}${w.date ? `, ${w.date}` : ""})` : ""}, ${PERIOD_LABEL[w.period] ?? w.period}${w.fog ? ", fog is out" : w.weather && w.weather !== "clear" ? `, ${w.weather}` : ""}`;
  L.push(`WHERE NEXT? (Mystery of Mistilteinn, ${res.source.kind === "save" ? `save "${res.source.label}"` : res.source.label || "live game"})`);
  L.push(`You're on ${when}, at ${w.placeName ?? w.scene ?? "an unknown place"}${w.code ? ` [${w.code}]` : ""}.`);
  if (w.lastMilestone) L.push(`Last milestone: ${w.lastMilestone.id} ${w.lastMilestone.title}.${w.phase ? ` Phase: ${w.phase}.` : ""}`);
  L.push("");
  if (res.recommended) L.push(`Recommended next (complete path): ${beatLine(res.recommended, map)}.${res.recommended.steps?.length ? ` Then ${res.recommended.steps.slice(0, 2).join(", ")}.` : ""}`);
  else L.push("Recommended next: nothing is open right now. See 'Available later' and 'Upcoming'.");
  if (res.nextDirect) L.push(`Direct route (alternative): ${beatLine(res.nextDirect, map)} — ${STATUS_LABEL[res.nextDirect.status]}${res.nextDirect.opensAt ? ` (${slotLabel(res.nextDirect.opensAt.day, res.nextDirect.opensAt.period)})` : ""}.`);
  const also = res.available.filter((b) => b.id !== res.recommended?.id && b.id !== res.nextDirect?.id);
  if (also.length) L.push(`Also available: ${also.slice(0, full ? 99 : 8).map((b) => beatLine(b, map)).join("; ")}${!full && also.length > 8 ? `; +${also.length - 8} more` : ""}.`);
  if (res.upcoming.length) L.push(`Upcoming: ${res.upcoming.slice(0, 5).map((u) => u.text).join("; ")}.`);
  for (const b of res.blocked) {
    L.push(`⚠ ${b.id} ${b.title} should be available, but its event is unexpectedly blocked${b.where ? ` (${b.where.scene}: ${b.where.source})` : ""}:`);
    for (const u of b.unmet.slice(0, 6)) L.push(`    - ${unmetLine(u)}`);
  }
  if (full) {
    L.push("");
    L.push(`Available later (${res.later.length}):`);
    for (const b of res.later) L.push(`  ${b.id} ${b.title}${b.opensAt ? ` — opens ${slotLabel(b.opensAt.day, b.opensAt.period)}` : ""}${b.unmet.length ? ` — needs ${b.unmet.slice(0, 4).map(unmetLine).join("; ")}` : b.note ? ` — ${b.note}` : ""}`);
    L.push(`Completed (${res.completed.length}): ${res.completed.map((b) => b.id).join(", ") || "none"}`);
    L.push(`Missed (${res.missed.length}): ${res.missed.map((b) => `${b.id} ${b.title}`).join("; ") || "none"}`);
  } else {
    L.push(`Status: ${res.counts.completed} completed, ${res.counts.available} available now, ${res.counts.later} later, ${res.counts.missed} missed, ${res.counts.blocked} unexpectedly blocked (of ${res.counts.total} beats).`);
  }
  return L.join("\n");
}
