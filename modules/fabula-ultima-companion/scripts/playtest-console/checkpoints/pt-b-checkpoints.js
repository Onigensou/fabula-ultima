// ============================================================================
// Playtest Console PT-B — chapter select, quick saves, rewind (Mistilteinn GM)
// ----------------------------------------------------------------------------
// Built ONLY on the console contract (CONTRACT.md): everything below runs
// inside the "oniPlaytestReady" hook, which fires only for a GM in a
// Mistilteinn world. Anywhere else this file registers one inert once-hook.
//
//   Chapter select  the world registry content/playtest-checkpoints.json:
//                   review saves (fu-saves/review, read only) and checkpoint
//                   files (fu-saves/playtest/checkpoints), plus validated setup
//                   steps per variant. Loaded through PT.restoreBlob.
//   Quick saves     fu-saves/playtest/quick/{quick,named-1..3}.json
//   Rewind          automatic restore points (PT.markPoint) before a major
//                   event, before a battle outside events, on a map change;
//                   replay current / previous event, last decision, previous
//                   map, compare with the last checkpoint / quick save / point.
//
// Pure rules: pt-b-core.js (tested by pt-b-core.test.mjs).
// ============================================================================
import * as C from "./pt-b-core.js";

const TAG = "[ONI][Playtest PT-B]";
const MOD = "fabula-ultima-companion";
const AUTO_KEY = "oni.playtest.ptb.auto";
const DEV_KEY = "oni.playtest.ptb.authoring";

const S = {
  PT: null,
  reg: null,               // normalized registry
  regLoadedAt: 0,
  exists: new Map(),       // url -> boolean
  journal: [],
  lastLoad: null,          // { kind, id?, variant?, label, source?, setup?, slot?, at }
  lastAutoAt: 0,
  lastConsoleAt: 0,
  lastMapSceneId: null,
  suppress: null,          // { sourceId, until }
  quick: {},               // slot -> { name, savedAt, scene, time, label }
  busy: null,              // this lane's own long operation (label)
  compare: null,           // { title, rows }
  persistTimer: null,
  refreshers: new Set(),
  decisionLabels: null,
  activeMiss: null,        // the saved scene could not be opened after the last load
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (iso) => {
  const t = typeof iso === "number" ? iso : Date.parse(iso ?? ""); if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== "off"; } catch { return true; } };
const devOn = () => { try { return localStorage.getItem(DEV_KEY) === "on"; } catch { return false; } };
const setLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const GS = () => window.oni?.GameState ?? window.oni?.EventSystem?.GameState ?? null;
const Flow = () => window.oni?.EventSystem?.Flow ?? null;
const BD = () => globalThis.FUCompanion?.api?.experimental?.battleDirector ?? null;
const route = (p) => (globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(p) : `/${p}`);
const refreshAll = () => { for (const fn of [...S.refreshers]) { try { fn(); } catch { /* panel closed */ } } };
const notify = (lvl, msg) => ui.notifications?.[lvl]?.(`Playtest: ${msg}`);

function eventRunningId(id) {
  try { return !!Flow()?.state?.running?.has?.(id); } catch { return false; }
}

function eventRunning() {
  try { return (Flow()?.state?.running?.size ?? 0) > 0; } catch { return false; }
}
function battleActive() {
  try { const d = BD()?.getActiveDirector?.(); return !!d && d.state !== "STOPPED" && !d._stopped; } catch { return false; }
}

// ── files ───────────────────────────────────────────────────────────────────
async function fetchJson(url) {
  try {
    const r = await fetch(`${route(url)}?t=${Date.now()}`, { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function exists(url) {
  if (S.exists.has(url)) return S.exists.get(url);
  let ok = false;
  try {
    const r = await fetch(`${route(url)}?t=${Date.now()}`, { method: "HEAD", cache: "no-store" });
    ok = r.ok || r.status === 405;
  } catch { ok = false; }
  S.exists.set(url, ok);
  return ok;
}

const sourceUrl = (src) => (src.kind === "review"
  ? C.REVIEW_URL(game.world.id, src.file)
  : `worlds/${game.world.id}/fu-saves/playtest/${C.CHECKPOINT_DIR}/${src.file}`);

async function readSource(src) {
  if (!src) return null;
  if (src.kind === "review") return fetchJson(C.REVIEW_URL(game.world.id, src.file));
  return S.PT.files.read(`${C.CHECKPOINT_DIR}/${src.file}`);
}

async function loadRegistry() {
  const raw = await fetchJson(C.REGISTRY_URL(game.world.id));
  const periods = Array.isArray(globalThis.FU?.Time?.core?.PERIODS) ? [...globalThis.FU.Time.core.PERIODS] : C.DEFAULT_PERIODS;
  S.reg = raw ? C.normalizeRegistry(raw, { periods }) : { chapters: [], entries: [], superseded: [], errors: ["No checkpoint registry in this world (content/playtest-checkpoints.json)."] };
  S.regLoadedAt = Date.now();
  S.exists.clear();
  if (S.reg.errors.length) console.warn(TAG, "registry:", S.reg.errors);
}

function schedulePersist() {
  clearTimeout(S.persistTimer);
  S.persistTimer = setTimeout(async () => {
    S.persistTimer = null;
    try { await S.PT.files.write(C.JOURNAL_FILE, { v: 1, journal: S.journal, lastLoad: S.lastLoad, lastMapSceneId: S.lastMapSceneId }); }
    catch (e) { console.warn(TAG, "journal write failed", e); }
  }, 1500);
}

async function loadLaneFiles() {
  try {
    const j = await S.PT.files.read(C.JOURNAL_FILE);
    if (j && Array.isArray(j.journal)) { S.journal = j.journal; S.lastLoad = j.lastLoad ?? null; S.lastMapSceneId = j.lastMapSceneId ?? null; }
  } catch { /* first run */ }
  try { S.quick = (await S.PT.files.read(C.QUICK_INDEX)) ?? {}; } catch { S.quick = {}; }
}

const livePoints = () => new Set(S.PT.status().points.map((p) => p.seq));

// ── loading checkpoints ─────────────────────────────────────────────────────
function scenesInfo() {
  const m = new Map();
  for (const s of game.scenes ?? []) {
    const f = s.flags?.[MOD] ?? {};
    const vars = Array.isArray(f.paintedLook?.variants) ? f.paintedLook.variants : [];
    const day = (vars.find((v) => v?.id === "day") ?? vars[0])?.src ?? null;
    m.set(s.id, { name: s.name, src: s.background?.src ?? null, painted: !!f.paintedLook, storyBg: !!f.storyBg, fallback: day });
  }
  return m;
}

async function applySetup(steps) {
  const G = GS();
  for (const s of steps) {
    if (s.type === "switch") {
      const r = await G?.setSwitch?.(s.name, s.on);
      if (r === null || r === undefined) return { ok: false, error: `setup: switch ${s.name} could not be set` };
    } else if (s.type === "variable") {
      const r = typeof s.value === "number" ? await G?.setVariable?.(s.name, "set", s.value) : await G?.setVariableText?.(s.name, s.value);
      if (r === null || r === undefined) return { ok: false, error: `setup: variable ${s.name} could not be set` };
    } else if (s.type === "time") {
      if (!globalThis.FU?.Time?.enabled) return { ok: false, error: "setup: the clock is off in this world" };
      const r = await globalThis.FU.Time.request("setTo", { target: { day: s.day, period: s.period } });
      if (!r?.ok) return { ok: false, error: `setup: time not set (${r?.reason ?? "?"})` };
      await sleep(1200);   // routines and the sky follow the clock
    }
  }
  return { ok: true };
}

// The save system activates the saved scene last; when that step fails (it is "cosmetic" to the
// save system: e.g. a scene-music error on a client whose audio is still locked) the party
// stands on one map while the table shows another. Activate it again, once.
async function ensureActive(blob) {
  const want = blob?.data?.activeScene?.sceneId;
  if (!want || game.scenes?.active?.id === want) return null;
  const sc = game.scenes?.get?.(want);
  if (!sc) return `saved scene ${blob.data.activeScene.sceneName ?? want} is not in this world`;
  try { await sc.activate(); } catch (e) { return `could not open ${sc.name}: ${e?.message ?? e}`; }
  await sleep(500);
  return game.scenes.active?.id === want ? null : `could not open ${sc.name}`;
}

function afterLoadCheck(r) {
  const sc = canvas?.scene ?? game.scenes?.active;
  const warn = [];
  if (sc && C.isGreyBox(sc.background?.src)) warn.push(`${sc.name} shows a grey-box background`);
  const miss = (r?.result?.warnings ?? []).filter((w) => w !== "activeScene" || S.activeMiss);
  if (miss.length) warn.push(`the save system could not restore: ${miss.join(", ")}`);
  if (S.activeMiss) warn.push(S.activeMiss);
  return warn;
}

async function stopForLoad() {
  // A running event or battle would carry on over the loaded state: end them first.
  const F = Flow();
  if (F?.state?.running?.size) {
    for (const id of [...F.state.running.keys()]) { try { F.abort(id); } catch { /* gone */ } }
    for (let i = 0; i < 40 && F.state.running.size; i++) await sleep(250);
  }
  if (battleActive()) { try { await BD()?.stop?.({ reason: "playtest load" }); } catch (e) { console.warn(TAG, "battle stop failed", e); } }
}

async function loadEntry(entry, variantId) {
  const v = C.resolveVariant(entry, variantId);
  if (!v) return { ok: false, error: "unknown variant" };
  if (entry.error) return { ok: false, error: entry.error };
  const blob = await readSource(v.source);
  if (!blob?.data) return { ok: false, error: `checkpoint file missing: ${v.source.file}` };
  const bg = C.fixBackgrounds(blob, scenesInfo(), S.reg?.superseded ?? []);
  const label = `Checkpoint ${entry.id}: ${entry.title}${v.id !== "default" ? ` (${v.label})` : ""}`;
  await stopForLoad();
  S.activeMiss = null;
  const r = await S.PT.restoreBlob(blob, label, { after: async () => { S.activeMiss = await ensureActive(blob); return v.setup.length ? applySetup(v.setup) : { ok: true }; } });
  S.lastConsoleAt = Date.now();
  if (r.ok) {
    S.lastLoad = { kind: "checkpoint", id: entry.id, variant: v.id, label, source: v.source, setup: v.setup, at: Date.now() };
    S.lastMapSceneId = game.scenes?.active?.id ?? null;
    schedulePersist();
  }
  return { ...r, bgFixed: bg.fixed, warnings: r.ok ? afterLoadCheck(r) : [] };
}

/** Authoring: the current state becomes a checkpoint file (fu-saves/playtest/checkpoints/<file>). */
async function captureEntry(entry) {
  if (entry.source?.kind !== "checkpoint") return { ok: false, error: "only checkpoint-file entries can be captured" };
  const refused = await saveRefused(); if (refused) return { ok: false, error: refused };
  const c = await S.PT.capture();
  if (!c.ok) return c;
  const blob = c.blob;
  blob.label = `${entry.id}: ${entry.title}`;
  blob.playtest = { kind: "checkpoint", id: entry.id, capturedAt: new Date().toISOString(), scene: game.scenes?.active?.name ?? null, time: globalThis.FU?.Time?.label?.() ?? null };
  await S.PT.files.write(`${C.CHECKPOINT_DIR}/${entry.source.file}`, blob);
  S.exists.delete(sourceUrl(entry.source));
  S.PT.log({ kind: "checkpoint", text: `Captured checkpoint ${entry.id} (${entry.source.file})`, source: "pt-b" });
  return { ok: true };
}

// ── quick saves ─────────────────────────────────────────────────────────────
const saveRefused = async () => (await globalThis.SaveSystem?.Core?.saveRefused?.()) ?? null;   // "You can't save during a battle."
async function quickSave(slot, name) {
  if (!C.QUICK_SLOTS.includes(slot)) return { ok: false, error: "bad slot" };
  const refused = await saveRefused(); if (refused) return { ok: false, error: refused };
  const c = await S.PT.capture();
  if (!c.ok) return c;
  const blob = c.blob;
  const meta = { name: String(name || (slot === "quick" ? "Quick save" : slot)).slice(0, 60), savedAt: new Date().toISOString(), scene: game.scenes?.active?.name ?? null, time: globalThis.FU?.Time?.label?.() ?? null, label: blob.label };
  blob.playtest = { kind: "quick", slot, ...meta };
  await S.PT.files.write(`${C.QUICK_DIR}/${slot}.json`, blob);
  S.quick = { ...S.quick, [slot]: meta };
  await S.PT.files.write(C.QUICK_INDEX, S.quick);
  S.PT.log({ kind: "quick-save", text: `Quick save: ${meta.name} (${meta.scene ?? "?"})`, source: "pt-b" });
  return { ok: true, meta };
}

async function quickRestore(slot) {
  const meta = S.quick[slot];
  const blob = await S.PT.files.read(`${C.QUICK_DIR}/${slot}.json`);
  if (!blob?.data) return { ok: false, error: "that quick save is empty" };
  await stopForLoad();
  S.activeMiss = null;
  const r = await S.PT.restoreBlob(blob, `Quick restore: ${meta?.name ?? slot}`, { after: async () => { S.activeMiss = await ensureActive(blob); return { ok: true }; } });
  S.lastConsoleAt = Date.now();
  if (r.ok) { S.lastLoad = { kind: "quick", slot, label: meta?.name ?? slot, at: Date.now() }; S.lastMapSceneId = game.scenes?.active?.id ?? null; schedulePersist(); }
  return { ...r, warnings: r.ok ? afterLoadCheck(r) : [] };
}

// ── automatic restore points ────────────────────────────────────────────────
function autoCtx(kind, extra = {}) {
  return {
    enabled: autoOn(),
    active: S.PT.isActive(),
    busy: !!S.PT.status().busy || !!S.busy,
    now: Date.now(),
    lastAutoAt: S.lastAutoAt,
    lastConsoleAt: lastConsoleAt(),
    eventRunning: eventRunning(),
    ...extra,
  };
}

// Any console change (any lane) counts: its own recovery point already exists.
function lastConsoleAt() {
  let t = S.lastConsoleAt;
  try {
    const last = S.PT.getLog(5).filter((e) => e.kind === "mutate").at(-1);
    const at = Date.parse(last?.at ?? "");
    if (Number.isFinite(at)) t = Math.max(t, at);
  } catch { /* log unreadable */ }
  return t;
}

const docName = (doc) => { const f = doc?.flags?.[MOD] ?? {}; return doc?.name || f.townName || f.m2name || f.eventsName || doc?.id || "event"; };

async function takeAuto(kind, label, entry) {
  const r = await S.PT.markPoint(label, { reason: `auto-${kind}` });
  if (!r.ok) { if (r.reason !== "busy") console.warn(TAG, `auto point (${kind}) not taken: ${r.error}`); return; }
  S.lastAutoAt = Date.now();
  S.journal = C.journalPrune(C.journalAdd(S.journal, { seq: r.point.seq, kind, at: r.point.savedAt, ...entry }), livePoints());
  schedulePersist();
  refreshAll();
}

async function onBeforeEvent(info = {}) {
  const { sourceId = null, sceneId = null, doc = null, data = null, preset = false } = info;
  if (S.suppress && S.suppress.sourceId === sourceId && Date.now() < S.suppress.until) { S.suppress = null; return; }
  const ES = window.oni?.EventSystem;
  const peek = (t) => ES?.EventRegistry?.peek?.(t);
  const types = [];
  try { ES?.Logic?.walkRows?.(data?.eventRows ?? [], peek, (row) => types.push(String(row?.type ?? ""))); } catch { /* unreadable rows: minor */ }
  let once = false;
  try { once = !!ES?.Logic?.usesRunMemory?.(data?.eventRows ?? [], data, peek); } catch { /* */ }
  const cls = C.classifyEvent({ types, usesRunMemory: once, preset });
  if (!cls.major) return;
  // An event that starts DURING one of this lane's loads (a checkpoint's time step opens an eager tile, e.g. the First
  // Fog) waits here until the load is done, then gets its point. The event has not run a row yet, so that point is the
  // true pre-event state. Only this lane's own operations are waited for (they never await an event), capped at 20 s.
  if (S.busy) {
    const t0 = Date.now(); while (S.busy && Date.now() - t0 < 20000) await sleep(250);
    // PT-QA: a start asked for while this lane's load ran whose map the load left is a leftover of
    // the old state (the rewind's abort let the walking client step into another eager tile, e.g. the
    // First Fog's R-SOUTH variant while the replay restored T01): cancel it (CONTRACT §8, before → false).
    if (!preset && sceneId && game.scenes?.active && game.scenes.active.id !== sceneId) {
      console.info(TAG, `event ${sourceId} dropped: asked for during a load, its map is no longer the table's`);
      return false;
    }
  }
  if (!C.autoDecision("event", autoCtx("event")).take) return;
  const name = docName(doc);
  await takeAuto("event", `Before event: ${name}`, { sourceId, sceneId, sceneName: game.scenes?.get?.(sceneId)?.name ?? null, name, why: cls.why });
}

async function onBeforeBattle(info = {}) {
  const meta = info?.arg?.payload?.meta ?? {};
  if (!C.autoDecision("battle", autoCtx("battle")).take) return;
  const what = meta.group ? `field battle (${meta.group})` : meta.source ? String(meta.source) : "battle";
  await takeAuto("battle", `Before ${what}`, { sceneId: canvas?.scene?.id ?? null, sceneName: canvas?.scene?.name ?? null, name: what });
}

let mapTimer = null;
function onCanvasReady() {
  clearTimeout(mapTimer);
  mapTimer = setTimeout(async () => {
    try {
      const sc = canvas?.scene;
      const active = game.scenes?.active;
      if (!sc || !active || sc.id !== active.id || battleActive() || game.combat?.started) return;
      const pa = GS()?.partyActor?.();
      if (!pa || !sc.tokens?.some?.((t) => t.actorId === pa.id && !t.hidden)) return;
      const same = S.lastMapSceneId === sc.id;
      const d = C.autoDecision("map", autoCtx("map", { sameScene: same }));
      const prev = S.lastMapSceneId;
      S.lastMapSceneId = sc.id;
      if (!d.take) { if (!same) schedulePersist(); return; }
      await takeAuto("map", `Arrived: ${sc.navName || sc.name}`, { sceneId: sc.id, sceneName: sc.name, name: sc.navName || sc.name, from: prev });
    } catch (e) { console.warn(TAG, "map point failed", e); }
  }, 2500);
}

function decisionLabels() {
  if (S.decisionLabels) return S.decisionLabels;
  const peek = (t) => window.oni?.EventSystem?.EventRegistry?.peek?.(t);
  const set = new Set();
  for (const t of C.DECISION_TYPES) { const l = peek(t)?.label; if (l) set.add(l); }
  if (set.size) S.decisionLabels = set;
  return set;
}

function onProgress(p = {}) {
  if (!S.PT.isActive() || !p.sourceId || !decisionLabels().has(p.label)) return;
  const { journal, hit } = C.journalDecision(S.journal, String(p.sourceId), { label: p.label, summary: String(p.summary ?? "").slice(0, 80), row: Number(p.index ?? 0) + 1, at: Date.now() });
  if (!hit) return;
  S.journal = journal;
  schedulePersist();
  laneTick();
}

// The Rewind buttons depend on the running event: redraw this lane (debounced) when one starts, ends or records a choice.
let laneTimer = null;
function laneTick() { clearTimeout(laneTimer); laneTimer = setTimeout(refreshAll, 300); }

// ── rewind / replay ─────────────────────────────────────────────────────────
function running() {
  try { return Flow()?.diagnose?.()?.running?.[0] ?? null; } catch { return null; }
}

function target(mode) {
  return C.pickTarget(S.journal, livePoints(), mode, { runningSourceId: running()?.sourceId ?? null, currentSceneId: canvas?.scene?.id ?? null });
}

async function restartEvent(t) {
  if (!t?.sourceId || !t.sceneId) return { ok: false, error: "no event to restart" };
  if (canvas?.scene?.id !== t.sceneId) { try { await game.scenes.get(t.sceneId)?.view?.(); } catch { /* */ } }
  for (let i = 0; i < 80 && !(canvas?.ready && canvas.scene?.id === t.sceneId); i++) await sleep(250);
  if (canvas?.scene?.id !== t.sceneId) return { ok: false, error: "the event's map did not open; press the event yourself" };
  const ES = window.oni?.EventSystem;
  const core = ES?.Core;
  if (!core?.requestExecute) return { ok: false, error: "event system not loaded" };
  // A step-in tile starts by itself once the restored map is drawn: the party stands in it and a map change clears the
  // "already stepped in" memory. That start comes from the client walking the party (as in play), so give it time; a
  // second start from this GM would race it (seen live: the First Fog's other variant then started on R-SOUTH).
  let stepIn = false;
  try { const src = canvas.tiles?.get(t.sourceId) ?? canvas.tokens?.get(t.sourceId); stepIn = !!src && core.readEventData?.(src)?.startMode === ES.Logic?.START_MODES?.STEP_IN; } catch { /* button event */ }
  const until = Date.now() + (stepIn ? 10000 : 1500);
  // started = its pre-event hook consumed the suppress mark that rewind() set before the restore (or it already runs)
  const started = () => !S.suppress || S.suppress.sourceId !== t.sourceId || eventRunningId(t.sourceId);
  while (Date.now() < until) { if (started()) { S.lastReplay = { sourceId: t.sourceId, by: "step-in" }; return { ok: true }; } await sleep(250); }
  if (started()) { S.lastReplay = { sourceId: t.sourceId, by: "step-in" }; return { ok: true }; }
  // Players only follow an event that starts on the map they are looking at: wait until every active player has drawn it.
  const onMap = () => game.users.filter((u) => u.active && !u.isGM).every((u) => u.viewedScene === t.sceneId);
  for (let i = 0; i < 60 && !onMap(); i++) await sleep(250);
  await sleep(1000);
  S.suppress = { sourceId: t.sourceId, until: Date.now() + 30000 };
  S.lastReplay = { sourceId: t.sourceId, by: "gm", playersOnMap: onMap() };
  core.requestExecute(t.sourceId).catch((e) => console.warn(TAG, "replay start failed", e));
  return { ok: true };
}

async function rewind(mode) {
  const t = target(mode);
  if (!t) return { ok: false, error: "No restore point for that yet." };
  await stopForLoad();
  const replay = t.kind === "event" && mode !== "map";
  // Suppress before the restore: an eager tile can start by itself as soon as the restored map opens.
  if (replay) S.suppress = { sourceId: t.sourceId, until: Date.now() + 60000 };
  const r = await S.PT.restorePoint(t.seq);
  S.lastConsoleAt = Date.now();
  if (!r.ok) { if (replay) S.suppress = null; return r; }
  S.lastMapSceneId = game.scenes?.active?.id ?? null;
  if (replay) {
    const s = await restartEvent(t);
    if (!s.ok) return { ok: true, note: s.error };
  }
  return { ok: true };
}

// ── compare ─────────────────────────────────────────────────────────────────
function currentState() {
  const pa = GS()?.partyActor?.();
  return C.stateOf(pa ? { system: pa.system, flags: pa.flags } : null, game.scenes?.active?.name ?? null);
}

async function compare(what) {
  let base = null, title = "";
  if (what === "checkpoint") {
    const L = S.lastLoad;
    if (!L || L.kind !== "checkpoint") return { ok: false, error: "No checkpoint loaded in this session yet." };
    const blob = await readSource(L.source);
    if (!blob?.data) return { ok: false, error: "The checkpoint file is gone." };
    base = C.applySetupToState(C.stateFromBlob(blob), L.setup ?? []);
    title = `Since ${L.label}`;
  } else if (what === "quick") {
    const blob = await S.PT.files.read(`${C.QUICK_DIR}/quick.json`);
    if (!blob?.data) return { ok: false, error: "No quick save yet." };
    base = C.stateFromBlob(blob); title = "Since the quick save";
  } else {
    const p = S.PT.status().points[0];
    if (!p) return { ok: false, error: "No restore point yet." };
    const blob = await S.PT.files.read(p.file);
    if (!blob?.data || blob.playtest?.seq !== p.seq) return { ok: false, error: "That restore point was overwritten." };
    base = C.stateFromBlob(blob); title = `Since #${p.seq} ${p.label}`;
  }
  return { ok: true, title, rows: C.diffStates(base, currentState()) };
}

// ── UI helpers ──────────────────────────────────────────────────────────────
async function confirm(title, html) {
  return Dialog.confirm({ title, content: html, defaultYes: false, rejectClose: false });
}

async function runOp(label, fn) {
  const busy = S.busy || S.PT.status().busy;
  if (busy) { notify("warn", `${busy} in progress`); return null; }
  S.busy = label; refreshAll();
  try {
    const r = await fn();
    if (r && r.ok === false) notify("warn", `${label} — ${r.error ?? r.reason}`);
    else if (r?.warnings?.length) notify("warn", `${label}: ${r.warnings.join("; ")}`);
    else if (r?.note) notify("info", `${label}: ${r.note}`);
    else if (r) notify("info", `${label} — done${r.bgFixed?.length ? ` (painted maps kept on ${r.bgFixed.length} scenes)` : ""}`);
    return r;
  } catch (e) {
    console.error(TAG, label, e); notify("error", `${label} failed — ${e?.message ?? e}`); return { ok: false, error: String(e?.message ?? e) };
  } finally { S.busy = null; refreshAll(); }
}

// Lane buttons follow the mode and this lane's own busy flag only. The shell does not redraw lanes when ITS busy flag
// clears, which left them stuck on "enter in progress". A shell operation still running is caught at click time (runOp).
const blockReason = () => (!S.PT.isActive() ? "Enter playtest mode first" : S.busy ? `${S.busy} in progress` : null);

function btn(text, { cls = "", title = "", disabled = false, onClick } = {}) {
  const b = document.createElement("button");
  b.type = "button"; b.className = `pt-btn ${cls}`.trim(); b.textContent = text; b.title = title; b.disabled = !!disabled;
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

function bindRefresh(ctx) {
  const fn = () => ctx.refresh();
  S.refreshers.add(fn);
  return () => S.refreshers.delete(fn);
}

// ── sections ────────────────────────────────────────────────────────────────
function renderChapters(el, ctx) {
  const off = bindRefresh(ctx);
  const reg = S.reg;
  const why = blockReason();
  el.innerHTML = "";
  const head = document.createElement("div"); head.className = "pt-row";
  const n = reg?.entries?.length ?? 0;
  head.innerHTML = `<span class="grow pt-muted">${n} checkpoints${S.lastLoad ? ` · last: ${esc(S.lastLoad.label)} (${esc(ago(S.lastLoad.at))})` : ""}</span>`;
  const dev = document.createElement("label"); dev.className = "pt-muted"; dev.title = "Show Capture buttons (re-make a checkpoint file from the current state)";
  dev.innerHTML = `<input type="checkbox" ${devOn() ? "checked" : ""} style="vertical-align:middle;margin:0 3px 0 0">authoring`;
  dev.querySelector("input").addEventListener("change", (e) => { setLocal(DEV_KEY, e.target.checked ? "on" : "off"); ctx.refresh(); });
  head.appendChild(dev);
  head.appendChild(btn("↻", { title: "Reload the checkpoint list", onClick: async () => { await loadRegistry(); ctx.refresh(); } }));
  el.appendChild(head);
  if (reg?.errors?.length) { const e = document.createElement("div"); e.className = "pt-warn"; e.textContent = reg.errors.slice(0, 3).join(" · "); el.appendChild(e); }
  for (const ch of reg?.chapters ?? []) {
    if (!ch.entries.length) continue;
    const det = document.createElement("details");
    det.open = ch.entries.some((x) => x.id === S.lastLoad?.id) || ch === reg.chapters[0];
    det.innerHTML = `<summary style="cursor:pointer;color:#cfd3da">${esc(ch.title)} <span class="pt-muted">(${ch.entries.length})</span></summary>`;
    for (const e of ch.entries) det.appendChild(entryRow(e, why, ctx));
    el.appendChild(det);
  }
  return off;
}

function entryRow(e, why, ctx) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "padding:3px 0 4px;border-bottom:1px solid #2c3038";
  wrap.dataset.cp = e.id;
  const row = document.createElement("div"); row.className = "pt-row";
  row.innerHTML = `<b style="min-width:42px">${esc(e.id)}</b><span class="grow" title="${esc(e.title)}">${esc(e.title)}</span>`;
  let sel = null;
  if (e.variants.length) {
    sel = document.createElement("select");
    sel.style.cssText = "max-width:120px;background:#30343c;color:#e4e6eb;border:1px solid #5a606c;font-size:11px";
    sel.innerHTML = [`<option value="default">${esc(e.defaultLabel)}</option>`, ...e.variants.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}</option>`)].join("");
    row.appendChild(sel);
  }
  const load = btn("Load", { cls: "primary", disabled: !!why || !!e.error, title: e.error ? `Broken entry: ${e.error}` : (why ?? `Load ${e.id}`) });
  load.addEventListener("click", async () => {
    const vid = sel?.value ?? "default";
    const v = C.resolveVariant(e, vid);
    const steps = v?.setup?.length ? `<p class="notes">Then: ${esc(v.setup.map(C.describeStep).join(", "))}</p>` : "";
    if (!(await confirm("Load checkpoint", `<p>Load <b>${esc(e.id)} ${esc(e.title)}</b>${vid !== "default" ? ` (${esc(v.label)})` : ""}?</p>${steps}<p>The current state is kept as a restore point first.</p>`))) return;
    await runOp(`Load ${e.id}`, () => loadEntry(e, vid));
  });
  row.appendChild(load);
  if (devOn() && e.source?.kind === "checkpoint") {
    row.appendChild(btn("Capture", { disabled: !S.PT.isActive() || !!S.busy, title: `Save the CURRENT state as ${e.source.file} (authoring)`, onClick: async () => {
      if (!(await confirm("Capture checkpoint", `<p>Overwrite <b>${esc(e.source.file)}</b> with the current game state?</p><p>Every entry using this file changes.</p>`))) return;
      await runOp(`Capture ${e.id}`, () => captureEntry(e));
    } }));
  }
  wrap.appendChild(row);
  if (e.test) { const t = document.createElement("div"); t.className = "pt-muted"; t.style.fontSize = "11px"; t.textContent = e.test; wrap.appendChild(t); }
  if (e.error) { const t = document.createElement("div"); t.className = "pt-err"; t.textContent = e.error; wrap.appendChild(t); }
  // Missing file: say so (checked lazily, cached).
  const src = C.resolveVariant(e, "default")?.source;
  if (src && !e.error) exists(sourceUrl(src)).then((ok) => {
    if (ok) return;
    load.disabled = true; load.title = `Missing file: ${src.kind === "review" ? "fu-saves/review/" : "fu-saves/playtest/checkpoints/"}${src.file}`;
    const m = document.createElement("div"); m.className = "pt-warn"; m.textContent = `missing ${src.file}`; wrap.appendChild(m);
  });
  return wrap;
}

function renderQuick(el, ctx) {
  const off = bindRefresh(ctx);
  const why = blockReason();
  el.innerHTML = "";
  for (const slot of C.QUICK_SLOTS) {
    const meta = S.quick[slot];
    const row = document.createElement("div"); row.className = "pt-row";
    if (slot === "quick") row.innerHTML = `<b style="min-width:58px">Quick</b>`;
    else {
      const inp = document.createElement("input");
      inp.type = "text"; inp.value = meta?.name ?? ""; inp.placeholder = slot.replace("named-", "Slot ");
      inp.style.cssText = "width:88px;background:#30343c;color:#e4e6eb;border:1px solid #5a606c;font-size:11px;height:20px";
      inp.dataset.slot = slot;
      row.appendChild(inp);
    }
    const info = document.createElement("span"); info.className = "grow pt-muted";
    info.textContent = meta ? `${meta.scene ?? "?"} · ${meta.time ?? ""} · ${ago(meta.savedAt)}` : "empty";
    info.title = meta?.label ?? "";
    row.appendChild(info);
    row.appendChild(btn("Save", { disabled: !!why, title: why ?? "Save the current state here", onClick: async () => {
      const name = slot === "quick" ? "Quick save" : (row.querySelector("input")?.value?.trim() || slot.replace("named-", "Slot "));
      await runOp(`Save ${name}`, () => quickSave(slot, name));
    } }));
    row.appendChild(btn("Restore", { disabled: !!why || !meta, title: !meta ? "Empty" : (why ?? `Back to ${meta.name}`), onClick: async () => {
      if (slot !== "quick" && !(await confirm("Restore", `<p>Load <b>${esc(meta.name)}</b>?</p><p>The current state is kept as a restore point first.</p>`))) return;
      await runOp(`Restore ${meta.name}`, () => quickRestore(slot));
    } }));
    el.appendChild(row);
  }
  return off;
}

function describePoint(p) {
  const j = S.journal.find((e) => e.seq === p.seq);
  let text = p.label || p.reason;
  if (j?.decisions?.length) text += ` · ${j.decisions.length} decision${j.decisions.length > 1 ? "s" : ""}`;
  return { text, j };
}

function renderRewind(el, ctx) {
  const off = bindRefresh(ctx);
  const st = S.PT.status();
  const why = blockReason();
  el.innerHTML = "";
  const auto = document.createElement("label"); auto.className = "pt-row";
  auto.innerHTML = `<input type="checkbox" ${autoOn() ? "checked" : ""} style="margin:0"><span class="grow">Automatic restore points <span class="pt-muted">(before story events and battles, on a map change)</span></span>`;
  auto.querySelector("input").addEventListener("change", (e) => { setLocal(AUTO_KEY, e.target.checked ? "on" : "off"); });
  el.appendChild(auto);

  const acts = document.createElement("div"); acts.className = "pt-actions"; acts.style.margin = "4px 0";
  const mk = (label, mode, hint) => {
    const t = target(mode);
    const b = btn(label, { disabled: !!why || !t, title: why ?? (t ? `${hint}: #${t.seq} ${t.name ?? ""}${t.decisions?.length ? ` (${t.decisions.at(-1).label}${t.decisions.at(-1).summary ? `: ${t.decisions.at(-1).summary}` : ""})` : ""}` : "No restore point for that yet") });
    b.dataset.rewind = mode;
    b.addEventListener("click", async () => {
      const tt = target(mode); if (!tt) return;
      const again = tt.kind === "event" && mode !== "map" ? " and starts it again" : "";
      if (!(await confirm(label, `<p>Go back to restore point #${tt.seq} (<b>${esc(tt.name ?? "")}</b>)${again}?</p><p>The current state is kept as a restore point first.</p>`))) return;
      await runOp(label, () => rewind(mode));
    });
    acts.appendChild(b);
  };
  mk("Replay current event", "current", "Restore the point before the running event");
  mk("Replay previous event", "previous", "Restore the point before the last event");
  mk("Last decision", "decision", "Back before the event with the last decision");
  mk("Previous map", "map", "Back to the arrival on the previous map");
  el.appendChild(acts);

  const ul = document.createElement("ul"); ul.className = "pt-list";
  for (const p of st.points) {
    const { text, j } = describePoint(p);
    const li = document.createElement("li");
    const kind = j?.kind ?? (String(p.reason).startsWith("auto") ? String(p.reason).slice(5) : p.reason);
    li.innerHTML = `<span class="pt-muted">#${p.seq}</span><span class="grow" title="${esc(`${text}${p.sceneName ? ` — ${p.sceneName}` : ""}`)}">${esc(text)}</span><span class="pt-muted" title="${esc(kind)}">${esc(ago(p.savedAt))}</span>`;
    li.dataset.seq = p.seq;
    li.appendChild(btn("Rewind", { disabled: !!why, title: why ?? `Back to just before "${p.label}"`, onClick: async () => {
      if (!(await confirm("Rewind", `<p>Go back to restore point #${p.seq}, <b>${esc(p.label)}</b>?</p><p>The current state is kept as a restore point first.</p>`))) return;
      await runOp(`Rewind to #${p.seq}`, async () => { await stopForLoad(); const r = await S.PT.restorePoint(p.seq); S.lastConsoleAt = Date.now(); S.lastMapSceneId = game.scenes?.active?.id ?? null; return r; });
    } }));
    ul.appendChild(li);
  }
  if (!st.points.length) { const d = document.createElement("div"); d.className = "pt-muted"; d.textContent = "No restore points yet."; el.appendChild(d); }
  else el.appendChild(ul);

  const cmp = document.createElement("div"); cmp.className = "pt-row"; cmp.style.marginTop = "4px";
  const sel = document.createElement("select");
  sel.style.cssText = "background:#30343c;color:#e4e6eb;border:1px solid #5a606c;font-size:11px";
  sel.innerHTML = `<option value="checkpoint">the last checkpoint</option><option value="quick">the quick save</option><option value="point">the newest restore point</option>`;
  cmp.innerHTML = `<span class="pt-muted">Compare now with</span>`;
  cmp.appendChild(sel);
  const go = btn("Compare", { title: "List switches, variables, time, evidence and leads that differ" });
  go.addEventListener("click", async () => {
    go.disabled = true;
    const r = await compare(sel.value).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
    S.compare = r.ok ? { title: r.title, rows: r.rows } : { title: r.error, rows: null };
    ctx.refresh();
  });
  cmp.appendChild(go);
  el.appendChild(cmp);
  if (S.compare) {
    const box = document.createElement("div"); box.className = "pt-cmp"; box.style.cssText = "max-height:180px;overflow:auto;font-size:11px";
    if (!S.compare.rows) box.innerHTML = `<div class="pt-warn">${esc(S.compare.title)}</div>`;
    else {
      const rows = S.compare.rows;
      box.innerHTML = `<div class="pt-muted">${esc(S.compare.title)}: ${rows.length} difference${rows.length === 1 ? "" : "s"}</div>` +
        rows.slice(0, 60).map((r) => `<div class="pt-row"><span class="pt-muted" style="min-width:52px">${esc(r.kind)}</span><span class="grow" title="${esc(r.name)}">${esc(r.name)}</span><span>${esc(r.from)} → ${esc(r.to)}</span></div>`).join("") +
        (rows.length > 60 ? `<div class="pt-muted">… ${rows.length - 60} more</div>` : "");
    }
    el.appendChild(box);
  }
  return off;
}

// ── install ─────────────────────────────────────────────────────────────────
async function install(PT) {
  if (S.PT) return;
  S.PT = PT;
  await loadLaneFiles();
  await loadRegistry();

  PT.registerSection({ id: "pt-b.chapters", tab: "play", title: "Chapter select", order: 10, render: renderChapters });
  PT.registerSection({ id: "pt-b.quick", tab: "play", title: "Quick saves", order: 20, render: renderQuick });
  PT.registerSection({ id: "pt-b.rewind", tab: "play", title: "Rewind", order: 30, render: renderRewind });

  const act = (def) => PT.registerQuickAction({ mutates: false, ...def });
  act({ id: "pt-b.chapter-select", label: "Chapter select", icon: "fas fa-book-open", order: 10, hint: "Jump to a story checkpoint",
    run: async () => { PT.open("play"); await sleep(50); document.querySelector('#oni-playtest-console [data-lane="pt-b.chapters"]')?.scrollIntoView({ block: "start" }); } });
  act({ id: "pt-b.quick-save", label: "Quick save", icon: "fas fa-floppy-disk", order: 20, hint: "Save the current state to the quick slot",
    enabled: () => blockReason() ?? true, run: () => runOp("Quick save", () => quickSave("quick", "Quick save")) });
  act({ id: "pt-b.quick-restore", label: "Quick restore", icon: "fas fa-clock-rotate-left", order: 21, hint: "Back to the quick save",
    enabled: () => blockReason() ?? (S.quick.quick ? true : "No quick save yet"), run: () => runOp("Quick restore", () => quickRestore("quick")) });
  act({ id: "pt-b.replay", label: "Replay event", icon: "fas fa-repeat", order: 30, hint: "Restore the point before the current (or last) event and start it again",
    enabled: () => blockReason() ?? (target(running() ? "current" : "previous") ? true : "No event restore point yet"),
    run: async () => {
      const mode = running() ? "current" : "previous";
      const t = target(mode); if (!t) return;
      if (!(await confirm("Replay event", `<p>Go back to before <b>${esc(t.name ?? "")}</b> and start it again?</p><p>The current state is kept as a restore point first.</p>`))) return;
      await runOp("Replay event", () => rewind(mode));
    } });

  PT.registerBefore("event", onBeforeEvent);
  PT.registerBefore("battle", onBeforeBattle);
  Hooks.on("canvasReady", onCanvasReady);
  Hooks.on("oniEventProgress", onProgress);
  Hooks.on("oniEventExecuteStart", laneTick);
  Hooks.on("oniEventExecuteDone", laneTick);
  PT.onModeChange(({ active }) => { if (active) { S.lastMapSceneId = canvas?.scene?.id ?? null; S.lastAutoAt = 0; } refreshAll(); });

  // Test/inspection handle (GM console only; not part of the contract).
  window.oni.PlaytestPTB = Object.freeze({ state: () => ({ journal: [...S.journal], lastLoad: S.lastLoad, lastReplay: S.lastReplay ?? null, quick: { ...S.quick }, registry: S.reg, busy: S.busy, lastMapSceneId: S.lastMapSceneId }),
    loadEntry: (id, variant) => { const e = S.reg?.entries?.find((x) => x.id === id); return e ? runOp(`Load ${id}`, () => loadEntry(e, variant)) : Promise.resolve({ ok: false, error: "no entry" }); },
    captureEntry: (id) => { const e = S.reg?.entries?.find((x) => x.id === id); return e ? runOp(`Capture ${id}`, () => captureEntry(e)) : Promise.resolve({ ok: false, error: "no entry" }); },
    quickSave: (slot = "quick", name) => runOp("Quick save", () => quickSave(slot, name)),
    quickRestore: (slot = "quick") => runOp("Quick restore", () => quickRestore(slot)),
    rewind: (mode) => runOp(`Rewind ${mode}`, () => rewind(mode)),
    target, compare, reload: loadRegistry });
  console.info(TAG, `ready: ${S.reg.entries.length} checkpoints`);
}

if (window.oni?.Playtest) install(window.oni.Playtest);
else Hooks.once("oniPlaytestReady", install);
