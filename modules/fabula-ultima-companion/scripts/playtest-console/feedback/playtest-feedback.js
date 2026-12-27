// ============================================================================
// Playtest Console · Feedback (lane PT-C) — entry
// ----------------------------------------------------------------------------
// Mystery of Mistilteinn only. What it adds:
//
//  GM (through window.oni.Playtest, CONTRACT.md):
//   - Dialogue history: the last 50 spoken lines, narration, choices and picks,
//     each with speaker, text and its content row id (WR_BN_MS3) when the
//     binder's line index is present (fu-saves/playtest/feedback/lines-index.json,
//     written by the binder's tech/playtest/build-line-index.cjs); otherwise the
//     runtime row id. Fed by the "oniPlaytestRow" hook (event-eventRegistry.js).
//   - Feedback note: F9 (Configure Controls, GM only) or the Feedback tab /
//     quick action. A small box; Enter saves. Auto-attached: date + session,
//     versions, quest + story switches, scene + party position, day/period/
//     weather, running event + row, last lines, recent interactions, console
//     log + overrides, nearest restore point, GM screenshot, and the player
//     client's screenshot when one is chosen and has opted in.
//   - Session package: fu-saves/playtest/feedback/<session>/ (items, images,
//     package.json via "Export session"), read by the binder's
//     tech/playtest/import-feedback.cjs.
//
//  Player client (Mistilteinn only): ONE client setting, "Playtest: let the GM
//  capture this screen" (client scope, default OFF). Off: nothing else happens
//  on that client (no socket handler, no DOM, no hooks). On (Oni's own test
//  client): a socket handler that answers a GM's request with a picture of
//  its map and nothing else. It never receives story data.
//
//  Dragonslayer / any other profile: init and ready return at once.
// ============================================================================
import * as PTCore from "../playtest-core.js";
import * as FB from "./feedback-core.js";
import { captureCanvasBlob, blobToDataUrl, dataUrlToBlob, imageFileToBlob } from "./feedback-capture.js";
import { installUI } from "./feedback-ui.js";
import * as FBL from "./feedback-load-core.js";
import { installLoader } from "./feedback-load.js";

const TAG = "[ONI][Playtest][Feedback]";
const MODULE_ID = PTCore.MODULE_ID;
const KEY_NOTE = "playtestFeedbackNote";
const OPT_IN = "playtestCaptureOptIn";
export const SOCKET_CAPTURE = "ptcCaptureView";
const CAPTURE_TIMEOUT_MS = 12000;
const LS_CAPTURE_USER = "oni.playtest.fb.captureUser";

const profileId = () => globalThis.FU?.GameProfile?.id?.() ?? "dragonslayer";
const isMistilteinn = () => profileId() === PTCore.PROFILE_ID;

let GM = null;   // the GM controller once the console is ready

// ── init: key binding (GM) or the opt-in setting (player) ───────────────────
Hooks.once("init", () => {
  if (!isMistilteinn()) return;
  if (PTCore.isGmEarly(game)) {
    try {
      game.keybindings.register(MODULE_ID, KEY_NOTE, {
        name: "Playtest feedback note (Mistilteinn GM)",
        hint: "Open the playtest feedback box: type a note, Enter saves it with a screenshot and where the game is.",
        editable: [{ key: "F9" }],
        restricted: true,
        onDown: () => { if (!GM || !window.oni?.Playtest) return false; GM.openNote(); return true; },
      });
    } catch (e) { console.warn(TAG, "key binding failed", e); }
    return;
  }
  try {
    game.settings.register(MODULE_ID, OPT_IN, {
      name: "Playtest: let the GM capture this screen",
      hint: "Only for the GM's own test client. When on, the GM's Playtest Console can ask this client for a picture of its map (no chat, no windows) to attach to a feedback note. Off by default.",
      scope: "client",
      config: true,
      type: Boolean,
      default: false,
      requiresReload: true,
    });
  } catch (e) { console.warn(TAG, "opt-in setting failed", e); }
});

Hooks.once("ready", () => {
  if (!isMistilteinn()) return;
  if (game.user?.isGM) {
    // The console exists only for a Mistilteinn GM; build on it once it is up.
    if (window.oni?.Playtest) installGM(window.oni.Playtest);
    else Hooks.once("oniPlaytestReady", installGM);
    return;
  }
  installPlayer();
});

// ── player: answer capture requests only when opted in ──────────────────────
function optedIn() {
  try { return game.settings.get(MODULE_ID, OPT_IN) === true; } catch { return false; }
}

function installPlayer() {
  if (!optedIn()) return;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return;
  try {
    const sock = window.socketlib.registerModule(MODULE_ID);
    sock.register(SOCKET_CAPTURE, async function captureForGm(opts) {
      const from = game.users?.get?.(this?.socketdata?.userId);
      if (!from?.isGM) return { ok: false, error: "only a GM may ask" };
      if (!optedIn()) return { ok: false, error: "capture not allowed on this client" };
      try {
        const { blob, width, height } = await captureCanvasBlob({ maxWidth: opts?.maxWidth });
        return { ok: true, dataUrl: await blobToDataUrl(blob), width, height, user: game.user?.name ?? null };
      } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
    });
    console.info(TAG, "This client answers the GM's playtest screenshot requests (opt-in is on).");
  } catch (e) { console.warn(TAG, "capture handler failed", e); }
}

// ── GM ──────────────────────────────────────────────────────────────────────
function installGM(PT) {
  if (GM || !game.user?.isGM) return;
  const history = FB.createHistory();
  const interactions = [];        // { at, what, name, scene }
  const current = new Map();      // sourceId → { rowId, contentId, kind, text, rowType, at }
  const startSeq = new Map();     // `${sourceId}|${rowId}` → history seq (speaker patch on done)
  const sessions = new Map();     // session → { session, items: [localId], next }
  let socket = null;
  let saving = false;

  const sceneName = (id) => game.scenes?.get?.(id)?.name ?? null;
  function describe(sceneId, sourceId, doc = null) {
    const scene = game.scenes?.get?.(sceneId) ?? null;
    const d = doc ?? scene?.tiles?.get?.(sourceId) ?? scene?.tokens?.get?.(sourceId) ?? null;
    const f = d?.flags?.[MODULE_ID] ?? {};
    return { name: d?.name || f.townName || f.m2name || f.eventsName || null, scene: scene?.name ?? null };
  }
  const pushInteraction = (what, name, scene) => {
    interactions.push({ at: new Date().toISOString(), what, name: name ?? null, scene: scene ?? null });
    if (interactions.length > 30) interactions.splice(0, interactions.length - 30);
  };

  // Rows (event-eventRegistry.js → "oniPlaytestRow"; fires only while the console exists).
  function onRow({ phase, row, context, result } = {}) {
    try {
      const sourceId = String(context?.tileId || context?.tokenId || "");
      const d = describe(context?.sceneId, sourceId, context?.sourceDoc ?? null);
      const ctx = { sourceId, sourceName: d.name, sceneName: d.scene ?? sceneName(canvas?.scene?.id) };
      const key = `${sourceId}|${row?.id ?? ""}`;
      if (phase === "start") {
        const e = FB.rowToEntry(row, "start", null, ctx);
        if (e) {
          const added = history.add(e);
          if (added) {
            startSeq.set(key, added.seq);
            if (startSeq.size > 200) startSeq.delete(startSeq.keys().next().value);
            current.set(sourceId, { rowId: added.rowId, contentId: added.contentId, kind: added.kind, text: added.text, rowType: added.rowType, at: added.at });
          }
        } else if (sourceId && row?.type) {
          current.set(sourceId, { rowId: row.id ?? null, contentId: null, kind: null, text: null, rowType: String(row.type), at: new Date().toISOString() });
        }
        return;
      }
      if (phase === "done") {
        if (row?.type === "showText" && result?.payload?.speakerName) {
          const seq = startSeq.get(key);
          const before = seq ? history.get(seq) : null;
          if (before && before.speaker !== result.payload.speakerName) history.patch(seq, { speaker: result.payload.speakerName });
        }
        const e = FB.rowToEntry(row, "done", result, ctx);
        if (e) history.add(e);
      }
    } catch (err) { console.warn(TAG, "history row failed", err); }
  }
  Hooks.on("oniPlaytestRow", onRow);
  Hooks.on("oniEventExecuteStart", ({ sceneId, sourceId } = {}) => { const d = describe(sceneId, sourceId); pushInteraction("event started", d.name ?? sourceId, d.scene); });
  Hooks.on("oniEventExecuteDone", ({ sceneId, sourceId } = {}) => { const d = describe(sceneId, sourceId); current.delete(String(sourceId ?? "")); pushInteraction("event ended", d.name ?? sourceId, d.scene); });
  Hooks.on("canvasReady", (c) => pushInteraction("scene", c?.scene?.navName || c?.scene?.name || null, null));

  // Line index from the binder (optional).
  async function loadIndex() {
    try {
      const raw = await PT.files.read(FB.INDEX_FILE);
      if (raw?.entries) { history.setIndex(FB.buildLineIndex(raw)); return history.index.size; }
    } catch (e) { console.warn(TAG, "line index unreadable", e); }
    return 0;
  }

  // Player capture: socketlib needs the handler name known here too.
  if (game.modules?.get("socketlib")?.active && window.socketlib) {
    try {
      socket = window.socketlib.registerModule(MODULE_ID);
      socket.register(SOCKET_CAPTURE, () => ({ ok: false, error: "not a player client" }));
    } catch (e) { console.warn(TAG, "socket setup failed", e); socket = null; }
  }

  const captureUserId = () => { try { return localStorage.getItem(LS_CAPTURE_USER) || ""; } catch { return ""; } };
  const setCaptureUserId = (id) => { try { if (id) localStorage.setItem(LS_CAPTURE_USER, id); else localStorage.removeItem(LS_CAPTURE_USER); } catch { /* private mode */ } };
  const playerChoices = () => (game.users?.filter?.((u) => !u.isGM) ?? []).map((u) => ({ id: u.id, name: u.name, active: !!u.active }));

  /** Ask the chosen player client for its view. Resolves { ok, blob?, width, height, user, error }. */
  async function capturePlayer(userId = captureUserId()) {
    const u = userId ? game.users?.get?.(userId) : null;
    if (!u) return { ok: false, error: "no player client chosen" };
    if (u.isGM) return { ok: false, error: "pick a player client" };
    if (!u.active) return { ok: false, error: `${u.name} is not connected` };
    if (!socket) return { ok: false, error: "socketlib is not active" };
    let timer;
    try {
      const r = await Promise.race([
        socket.executeAsUser(SOCKET_CAPTURE, u.id, { maxWidth: 1280 }),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("no answer (is the opt-in setting on that client?)")), CAPTURE_TIMEOUT_MS); }),
      ]);
      if (!r?.ok) return { ok: false, error: r?.error ?? "refused", user: u.name };
      return { ok: true, blob: await dataUrlToBlob(r.dataUrl), width: r.width, height: r.height, user: u.name };
    } catch (e) {
      const msg = String(e?.message ?? e);
      return { ok: false, error: /hasn't been registered|not been registered/.test(msg) ? `${u.name} has not opted in` : msg, user: u.name };
    } finally { clearTimeout(timer); }
  }

  async function captureGm() {
    try { const r = await captureCanvasBlob(); return { ok: true, ...r, user: game.user?.name ?? null }; }
    catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
  }

  // ── what the game looks like now ──────────────────────────────────────────
  function readChapter() {
    const out = { quest: null, objective: null, quests: [], switchesOn: [], variables: {} };
    try {
      const Q = globalThis.FU?.Quests;
      if (Q?.enabled) {
        const all = Q.list({ gm: true }) ?? [];
        const open = all.filter((q) => q.status === "active" || q.status === "ready");
        const main = open.find((q) => q.kind === "main") ?? open[0] ?? null;
        out.quests = open.slice(0, 12).map((q) => ({ id: q.id ?? null, title: q.title ?? null, status: q.status ?? null, kind: q.kind ?? null, objective: q.objectives?.find((o) => o.current)?.text ?? null }));
        if (main) { out.quest = main.title ?? null; out.objective = main.status === "ready" ? (main.report ?? null) : (main.objectives?.find((o) => o.current)?.text ?? null); }
      }
    } catch { /* quests off */ }
    try {
      const GS = window.oni?.GameState;
      if (GS?.switchNames) out.switchesOn = GS.switchNames().filter((n) => GS.getSwitch(n)).sort();
      if (GS?.variableNames) for (const n of GS.variableNames()) { const v = GS.getVariable(n); if (v !== 0 && v !== "" && v != null) out.variables[n] = v; }
    } catch { /* state not loaded */ }
    return out;
  }

  function readParty() {
    try {
      const pa = window.oni?.GameState?.partyActor?.() ?? null;
      const toks = canvas?.tokens?.placeables ?? [];
      const t = toks.find((x) => pa && x.document?.actorId === pa.id) ?? toks.find((x) => x.actor?.system?.props?.isParty_boolean === true) ?? null;
      if (!t) return null;
      const x = Math.round(t.document.x), y = Math.round(t.document.y);
      let cell = null;
      try { if (canvas.grid?.type !== CONST.GRID_TYPES.GRIDLESS) { const o = canvas.grid.getOffset({ x, y }); cell = { i: o.i, j: o.j }; } } catch { /* no grid */ }
      return { name: t.document.name ?? null, x, y, cell };
    } catch { return null; }
  }

  function readTime() {
    try {
      const T = globalThis.FU?.Time;
      if (!T?.enabled) return null;
      const c = T.context?.() ?? {};
      return { label: T.label?.() ?? null, day: c.day ?? null, period: c.period ?? null, weekday: c.weekday ?? null, weather: c.weather ?? null, fog: c.fog ?? null, sky: c.sky ?? null };
    } catch { return null; }
  }

  function readEvent() {
    try {
      const d = window.oni?.EventSystem?.Flow?.diagnose?.();
      // Several events can run at once (a story event + a talk): one showing a line comes first (a note is
      // usually about what is on screen), then the one whose row started last.
      const running = (d?.running ?? []).map((r) => {
        const cur = current.get(String(r.sourceId)) ?? null;
        return { sourceId: r.sourceId, name: r.name ?? null, scene: r.scene ?? null, row: r.row ?? null, summary: r.summary ?? null,
          rowId: cur?.rowId ?? null, contentId: cur?.contentId ?? null, rowType: cur?.rowType ?? null, text: cur?.text ?? null, rowAt: cur?.at ?? null, held: r.held ?? 0, locked: !!r.locked };
      }).sort((a, b) => (Number(!!b.text) - Number(!!a.text)) || String(b.rowAt ?? "").localeCompare(String(a.rowAt ?? "")));
      return { running, activeElsewhere: (d?.active ?? []).length - running.length > 0 };
    } catch { return null; }
  }

  function readPlaytest() {
    const st = PT.status();
    const p = st.points?.[0] ?? null;
    return { active: !!st.active, enteredAt: st.enteredAt ?? null, origin: !!st.origin,
      nearestPoint: p ? { seq: p.seq, label: p.label ?? null, savedAt: p.savedAt ?? null } : null };
  }

  function readOverrides(enteredAt) {
    const from = enteredAt ? Date.parse(enteredAt) : NaN;
    return PT.getLog(100)
      .filter((e) => e.kind === "mutate" && (!Number.isFinite(from) || Date.parse(e.at ?? "") >= from))
      .map((e) => ({ at: e.at ?? null, text: e.text, ok: e.ok !== false, point: e.point ?? null, source: e.source ?? null }));
  }

  function versions() {
    const w = game.world ?? {};
    return {
      foundry: game.version ?? null,
      system: game.system ? `${game.system.id} ${game.system.version ?? ""}`.trim() : null,
      engine: game.modules?.get?.(MODULE_ID)?.version ?? null,
      world: `${w.id ?? "?"}${w.version ? ` ${w.version}` : ""}`,
      content: history.index?.contentVersion ?? null,
      profile: profileId(),
    };
  }

  // PT-F (Console v2): what the console had changed about this playtest when the note was taken.
  function readCheats() {
    try {
      const st = PT.status();
      const ptd = window.oni?.PlaytestPtD ?? null;
      let pace = null, battle = null;
      try { pace = ptd?.events?.state?.() ?? null; } catch { pace = null; }
      try { battle = ptd?.battle?.state?.() ?? null; } catch { battle = null; }
      return FBL.readCheats({ active: st.active, enteredAt: st.enteredAt, pace, battle, log: PT.getLog(100) });
    } catch { return null; }
  }

  function gather() {
    const pt = readPlaytest();
    const s = canvas?.scene ?? game.scenes?.active ?? null;
    return {
      versions: versions(),
      chapter: readChapter(),
      scene: s ? { id: s.id, name: s.navName || s.name, docName: s.name } : null,
      party: readParty(),
      time: readTime(),
      event: readEvent(),
      dialogue: history.list(10),
      interactions: interactions.slice(-12),
      log: PT.getLog(15),
      overrides: readOverrides(pt.enteredAt),
      playtest: pt,
      cheats: readCheats(),
    };
  }

  // ── sessions + saving ─────────────────────────────────────────────────────
  const sessionNow = () => { const st = PT.status(); return FB.sessionIdFor({ active: st.active, enteredAt: st.enteredAt, now: new Date() }); };

  async function sessionState(session) {
    if (sessions.has(session)) return sessions.get(session);
    let raw = null;
    try { raw = await PT.files.read(FB.sessionFile(session)); } catch { raw = null; }
    const st = { session, items: Array.isArray(raw?.items) ? raw.items.map(String) : [], next: Number(raw?.next) > 0 ? Number(raw.next) : 1, startedAt: raw?.startedAt ?? null };
    sessions.set(session, st);
    return st;
  }

  async function writeSessionState(st) {
    await PT.files.write(FB.sessionFile(st.session), { session: st.session, startedAt: st.startedAt, next: st.next, items: st.items });
    try {
      const list = (await PT.files.read(`${FB.FB_DIR}/sessions.json`))?.sessions ?? [];
      await PT.files.write(`${FB.FB_DIR}/sessions.json`, { sessions: FB.addSession(list, st.session, new Date().toISOString()) });
    } catch (e) { console.warn(TAG, "sessions list not updated", e); }
  }

  /**
   * Save one note. draft: { note, category, suggestion?, line?, context, captures: { gm, player, manual } (resolved), withSave }
   * → { ok, item, error }
   */
  async function saveNote(draft) {
    if (saving) return { ok: false, error: "a note is being saved" };
    saving = true;
    try {
      const session = draft.session ?? sessionNow();
      const st = await sessionState(session);
      if (!st.startedAt) st.startedAt = new Date().toISOString();
      const localId = FB.localIdFor(st.next);
      st.next += 1;
      const images = [];
      const problems = [];
      for (const role of ["gm", "player", "manual"]) {
        const c = draft.captures?.[role];
        if (!c) continue;
        if (!c.ok || !c.blob) { problems.push(`${role} screenshot: ${c.error ?? "failed"}`); continue; }
        const name = FB.imageFile(session, localId, role, "webp");
        try {
          await PT.files.writeImage(name, c.blob);
          images.push({ role, file: name.split("/").pop(), width: c.width ?? null, height: c.height ?? null, bytes: c.blob.size ?? null, from: c.user ?? null });
        } catch (e) { problems.push(`${role} screenshot not written: ${e.message ?? e}`); }
      }
      let save = null;
      if (draft.withSave) {
        const cap = await PT.capture();
        if (cap?.ok && cap.blob) {
          const name = FB.stateFile(session, localId);
          try {
            // PT-F stamp: where the save was made (world, engine, content, save format) + the cheats in force.
            const savedAt = new Date().toISOString();
            cap.blob.playtest = FBL.saveStamp({ localId, session, savedAt, versions: draft.context?.versions ?? versions(), saveVersion: cap.blob.version ?? null, cheats: draft.context?.cheats ?? readCheats() });
            await PT.files.write(name, cap.blob);
            save = { file: name.split("/").pop(), label: cap.blob.label ?? null, kind: FBL.RESTORABLE, savedAt, made: cap.blob.playtest.made, scene: cap.blob.data?.activeScene?.sceneName ?? null };
          } catch (e) { problems.push(`save not written: ${e.message ?? e}`); }
        } else problems.push(`save not taken: ${cap?.error ?? cap?.reason ?? "?"}`);
      }
      const item = FB.buildItem({
        localId, session, createdAt: new Date().toISOString(), by: game.user?.name ?? null,
        category: draft.category, note: draft.note, suggestion: draft.suggestion, line: draft.line,
        context: draft.context, images, save, problems,
      });
      await PT.files.write(FB.itemFile(session, localId), item);
      st.items.push(localId);
      await writeSessionState(st);
      PT.log({ kind: "feedback", text: `Feedback ${FB.itemTitle(item)}`, data: { session, localId } });
      return { ok: true, item };
    } catch (e) {
      console.error(TAG, "saving the note failed", e);
      return { ok: false, error: String(e?.message ?? e) };
    } finally { saving = false; }
  }

  async function listItems(session = sessionNow()) {
    const st = await sessionState(session);
    const out = [];
    for (const id of st.items) {
      try { const it = await PT.files.read(FB.itemFile(session, id)); if (it) out.push(it); } catch { /* skip unreadable */ }
    }
    return out;
  }

  async function exportSession(session = sessionNow()) {
    const items = await listItems(session);
    if (!items.length) return { ok: false, error: "no notes in this session yet" };
    const folder = PT.files.pathOf(FB.sessionFile(session))?.replace(/\/session\.json$/, "") ?? null;
    const pkg = FB.buildPackage({ session, items, exportedAt: new Date().toISOString(), by: game.user?.name ?? null, versions: versions(), folder });
    const path = await PT.files.write(FB.packageFile(session), pkg);
    PT.log({ kind: "feedback", text: `Exported feedback session ${session} (${items.length} notes)` });
    return { ok: true, path, folder, count: items.length, session };
  }

  GM = {
    PT, history, interactions,
    sessionNow, saveNote, listItems, exportSession, loadIndex, versions, readCheats, sessionState,
    gather, captureGm, capturePlayer, imageFileToBlob,
    captureUserId, setCaptureUserId, playerChoices,
    openNote: (opts) => view.openNote(opts),
  };
  const view = installUI(GM, FB);
  // PT-F (Console v2): load a note's attached save (Feedback tab), with version + cheat checks.
  try { GM.loader = installLoader(GM, FB); } catch (e) { console.error(TAG, "feedback-save loader failed to install", e); }
  loadIndex().then((n) => console.info(TAG, `Ready (F9). Line index: ${n ? `${n} authored lines` : "none (runtime row ids only)"}.`));
}

// Headless tests only (feedback-gating.test.mjs): the GM controller, or null.
export const _forTests = { gm: () => GM };
