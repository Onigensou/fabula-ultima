// ============================================================================
// Playtest Console v2 · Feedback-save loader (lane PT-F, PM ruling B6)
// ----------------------------------------------------------------------------
// GM client only: installed by playtest-feedback.js inside the console's
// "oniPlaytestReady" (Mystery of Mistilteinn GM). Nowhere else does this file
// run anything.
//
//   Feedback tab → "Load a note's save"
//     - every note of a session, marked RESTORABLE SAVE (a save is attached)
//       or DIAGNOSTIC ONLY (context + pictures, never loadable)
//     - "Load attached save…" opens a check first: the world, engine and
//       content version the save was made on against this world's, outdated
//       map pictures, maps the world no longer has, and the cheats / skipped
//       events in force at capture. Blockers refuse; warnings need a yes.
//     - the load itself is ONE PT.restoreBlob: a restore point of the current
//       state first (Play tab → Restore points), the running event / battle
//       ended, the save system loads the blob in memory (no slot, no review
//       file is ever written). Leaving playtest mode with "Restore original
//       session" brings back the session as it was when the mode began.
//       With playtest mode off, the dialog offers to turn it on first (the
//       current session becomes the original).
//     - "Find" takes what an exported report names: "<session>/N-003", the
//       save path, or the note's json path (a sandbox copy gets the package
//       through the binder's tech/playtest/feedback-to-sandbox.cjs).
//
// Pure rules: feedback-load-core.js (feedback-load-core.test.mjs).
// Developer / harness handle (GM console only): window.oni.PlaytestPtF
// ============================================================================
import * as FBL from "./feedback-load-core.js";
import { isGreyBox, fixBackgrounds } from "../checkpoints/pt-b-core.js";

const TAG = "[ONI][Playtest][PT-F]";
const MOD = "fabula-ultima-companion";
const STYLE_ID = "oni-pt-feedback-load-style";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const notify = (kind, msg) => globalThis.ui?.notifications?.[kind]?.(msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const route = (p) => (globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(p) : `/${p}`);
const when = (iso) => { const d = new Date(iso ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "?"; };

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
.ptf-kind{display:inline-block;font-size:10px;line-height:14px;padding:0 5px;border-radius:3px;margin-right:5px;text-transform:uppercase;letter-spacing:.3px;white-space:nowrap}
.ptf-kind.restorable{background:#1f4d2e;color:#9fe0b0;border:1px solid #3f8f5a}
.ptf-kind.diagnostic{background:#30343c;color:#aab1bd;border:1px dashed #5a606c}
#oni-playtest-console .ptf-notes li{display:flex;gap:6px;align-items:center}
#oni-playtest-console .ptf-notes li .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#oni-playtest-console input.ptf-ref{flex:1;background:#111317;color:#e4e6eb;border:1px solid #5a606c;border-radius:4px;height:22px;padding:0 4px}
.ptf-dlg table{width:100%;border-collapse:collapse;font-size:12px;margin:4px 0}
.ptf-dlg td,.ptf-dlg th{border-bottom:1px solid #8884;padding:2px 4px;text-align:left;vertical-align:top}
.ptf-dlg .bad{color:#b3261e;font-weight:700}
.ptf-dlg .warn{color:#8a5a00}
.ptf-dlg ul{margin:2px 0 6px 16px;padding:0}
.ptf-dlg .box{border:1px solid #8886;border-radius:4px;padding:4px 6px;margin:4px 0}
`;
  document.head.appendChild(st);
}

export function installLoader(GM, FB) {
  const { PT } = GM;
  const S = { session: null, regSuperseded: null, busy: false, last: null };

  // ── reads ─────────────────────────────────────────────────────────────────
  function current() {
    const v = GM.versions();
    const w = FBL.splitWorld(v.world);
    return { worldId: game.world?.id ?? w.id, worldVersion: game.world?.version ?? w.version ?? null, engine: v.engine ?? null, content: v.content ?? null,
      saveVersion: globalThis.SaveSystem?.SAVE_VERSION ?? 1, profile: v.profile ?? null, foundry: v.foundry ?? null };
  }

  function scenesInfo() {
    const m = new Map();
    for (const s of game.scenes ?? []) {
      const f = s.flags?.[MOD] ?? {};
      const vars = Array.isArray(f.paintedLook?.variants) ? f.paintedLook.variants : [];
      const day = (vars.find((x) => x?.id === "day") ?? vars[0])?.src ?? null;
      m.set(s.id, { name: s.name, src: s.background?.src ?? null, painted: !!f.paintedLook, storyBg: !!f.storyBg, fallback: day });
    }
    return m;
  }

  // Background urls the checkpoint registry lists as replaced (PT-B's content/playtest-checkpoints.json).
  async function superseded() {
    if (S.regSuperseded) return S.regSuperseded;
    let list = [];
    try {
      const r = await fetch(`${route(`worlds/${game.world.id}/content/playtest-checkpoints.json`)}?t=${Date.now()}`, { cache: "no-store" });
      const raw = r.ok ? await r.json() : null;
      list = Array.isArray(raw?.supersededBackgrounds) ? raw.supersededBackgrounds.filter((u) => typeof u === "string") : [];
    } catch { list = []; }
    S.regSuperseded = list;
    return list;
  }

  async function listSessions() {
    let list = [];
    try { list = (await PT.files.read(`${FB.FB_DIR}/sessions.json`))?.sessions ?? []; } catch { list = []; }
    const ids = list.map((s) => String(s?.session ?? "")).filter(Boolean);
    const now = GM.sessionNow();
    if (!ids.includes(now)) ids.unshift(now);
    return ids;
  }

  async function listNotes(session) {
    const items = await GM.listItems(session);
    return items.map((it) => ({ item: it, kind: FBL.noteKind(it) }));
  }

  /** A note and (when it has one) its save, checked against this world. */
  async function inspect(ref) {
    const r = typeof ref === "string" ? FBL.parseNoteRef(ref) : ref;
    if (!r?.session || !r?.localId) return { ok: false, reason: "bad-ref", error: "Give a note as <session>/N-001 (or the save path from the report)." };
    let item = null;
    try { item = await PT.files.read(FB.itemFile(r.session, r.localId)); } catch { item = null; }
    const saveName = item?.save?.file ? `${FB.FB_DIR}/${r.session}/${item.save.file}` : FB.stateFile(r.session, r.localId);
    if (item && FBL.noteKind(item) === FBL.DIAGNOSTIC) {
      return { ok: false, reason: "diagnostic", kind: FBL.DIAGNOSTIC, item, ref: r, error: `${r.localId} is a diagnostic note: no save is attached, so there is nothing to load.` };
    }
    let blob = null;
    try { blob = await PT.files.read(saveName); } catch { blob = null; }
    if (!item && !blob) return { ok: false, reason: "missing", ref: r, error: `No note ${r.localId} in session ${r.session} here (copy the exported package into this world's fu-saves/playtest/feedback/ first).` };
    const compat = FBL.compatCheck({ blob, item, current: current(), scenes: scenesInfo(), superseded: await superseded(), isGreyBox });
    return { ok: compat.level !== "block", reason: compat.level === "block" ? "incompatible" : null, kind: FBL.RESTORABLE, item, blob, compat, ref: r, file: saveName,
      error: compat.level === "block" ? compat.blockers.join(" ") : null };
  }

  // The save system activates the saved scene last; when that step fails ("cosmetic" to it) the table shows
  // another map than the party stands on. Activate it again, once (as PT-B's checkpoints do).
  async function ensureActive(blob) {
    const want = blob?.data?.activeScene?.sceneId;
    if (!want || game.scenes?.active?.id === want) return null;
    const sc = game.scenes?.get?.(want);
    if (!sc) return `saved map ${blob.data.activeScene.sceneName ?? want} is not in this world`;
    try { await sc.activate(); } catch (e) { return `could not open ${sc.name}: ${e?.message ?? e}`; }
    await sleep(500);
    return game.scenes.active?.id === want ? null : `could not open ${sc.name}`;
  }

  /**
   * Load a note's attached save.
   *   opts.acceptWarnings  the person saw the warnings and said yes (the dialog does this)
   *   opts.enterIfOff      playtest mode off → turn it on first (the current session becomes the original)
   * → { ok, point?, warnings?, compat?, reason?, error? }
   */
  async function load(ref, { acceptWarnings = false, enterIfOff = false } = {}) {
    if (S.busy) return { ok: false, reason: "busy", error: "A feedback save is already loading." };
    S.busy = true;
    try {
      const insp = await inspect(ref);
      if (!insp.ok) return insp;
      if (insp.compat.level === "warn" && !acceptWarnings) return { ok: false, reason: "needs-confirm", error: "This save has warnings: confirm them first.", compat: insp.compat };
      if (!PT.isActive()) {
        if (!enterIfOff) return { ok: false, reason: "mode-off", error: "Enter playtest mode first (it saves the current session as the original)." };
        const e = await PT.enter();
        if (!e?.ok) return { ok: false, reason: "enter-failed", error: `Playtest mode could not start: ${e?.error ?? e?.reason ?? "?"}` };
      }
      const { session, localId } = insp.ref;
      const blob = insp.blob;
      const bg = fixBackgrounds(blob, scenesInfo(), await superseded());   // in memory only; the file is never written
      let miss = null;
      const label = `Load attached save ${session}/${localId}`;
      const r = await PT.restoreBlob(blob, label, { after: async () => { miss = await ensureActive(blob); return { ok: true }; } });
      const warnings = [];
      if (r.ok) {
        const lost = (r.result?.warnings ?? []).filter((w) => w !== "activeScene" || miss);
        if (lost.length) warnings.push(`the save system could not restore: ${lost.join(", ")}`);
        if (miss) warnings.push(miss);
        const sc = canvas?.scene ?? game.scenes?.active;
        if (sc && isGreyBox(sc.background?.src)) warnings.push(`${sc.name} shows a grey-box background`);
        S.last = { session, localId, at: new Date().toISOString(), point: r.point?.seq ?? null };
        PT.log({ kind: "feedback-load", text: `Loaded the save of feedback ${session}/${localId}${bg.fixed.length ? ` (${bg.fixed.length} map picture${bg.fixed.length > 1 ? "s" : ""} kept current)` : ""}`, source: "pt-f", data: { session, localId, point: r.point?.seq ?? null } });
      }
      return { ...r, warnings, compat: insp.compat, bgFixed: bg.fixed };
    } catch (e) {
      console.error(TAG, "load failed", e);
      return { ok: false, reason: "threw", error: String(e?.message ?? e) };
    } finally { S.busy = false; }
  }

  // ── confirmation ──────────────────────────────────────────────────────────
  function dialogHtml(insp) {
    const c = insp.compat;
    const made = c.made ?? {};
    const cur = current();
    const it = insp.item;
    const savedAt = insp.blob?.playtest?.savedAt ?? insp.blob?.savedAt ?? it?.save?.savedAt ?? null;
    const row = (k, a, b) => `<tr><th>${esc(k)}</th><td>${esc(a ?? "?")}</td><td>${esc(b ?? "?")}</td></tr>`;
    const list = (arr, cls) => (arr.length ? `<ul>${arr.map((x) => `<li class="${cls}">${esc(x)}</li>`).join("")}</ul>` : "");
    const cheats = FBL.cheatLines(c.cheats);
    const modeOff = !PT.isActive();
    return `<div class="ptf-dlg">
      <p><span class="ptf-kind restorable">${esc(FBL.KIND_LABEL.restorable)}</span><b>${esc(insp.ref.session)}/${esc(insp.ref.localId)}</b>${it ? ` · ${esc(FB.itemTitle(it).replace(/^N-\d+ · /, ""))}` : ""}</p>
      ${it?.note ? `<p><i>${esc(it.note)}</i></p>` : ""}
      <p>Saved ${esc(when(savedAt))}${insp.blob?.data?.activeScene?.sceneName ? ` on <b>${esc(insp.blob.data.activeScene.sceneName)}</b>` : ""}${it?.context?.time?.label ? ` · ${esc(it.context.time.label)}` : ""}${it?.by ? ` by ${esc(it.by)}` : ""}.</p>
      <table><tr><th></th><th>Save made on</th><th>This world now</th></tr>
        ${row("World", `${made.worldId ?? "?"}${made.worldVersion ? ` ${made.worldVersion}` : ""}`, `${cur.worldId}${cur.worldVersion ? ` ${cur.worldVersion}` : ""}`)}
        ${row("Engine", made.engine, cur.engine)}
        ${row("Content", made.content, cur.content)}
        ${row("Save format", made.saveVersion ?? insp.blob?.version, cur.saveVersion)}
      </table>
      ${c.blockers.length ? `<div class="box"><b class="bad">Cannot load</b>${list(c.blockers, "bad")}</div>` : ""}
      ${c.warnings.length ? `<div class="box"><b class="warn">Compatibility warnings</b>${list(c.warnings, "warn")}</div>` : ""}
      <div class="box"><b>Cheats and skipped events at capture</b>${list(cheats, "")}${list(c.notes, "")}</div>
      ${c.blockers.length ? "" : `<p>Before loading, a <b>restore point</b> of the current state is taken automatically (Play tab → Restore points).
        Leaving playtest mode with <b>Restore original session</b> brings back the session as it was when playtest mode began. No save slot is written.</p>
        ${modeOff ? `<p class="warn"><b>Playtest mode is off.</b> Loading turns it on first: the current session is saved as the original.</p>` : ""}`}
    </div>`;
  }

  function confirmDialog(insp) {
    return new Promise((resolve) => {
      const blocked = insp.compat.level === "block";
      const buttons = {};
      if (!blocked) buttons.load = { icon: '<i class="fas fa-upload"></i>', label: insp.compat.level === "warn" ? "Load anyway" : "Load save", callback: () => resolve(true) };
      buttons.cancel = { label: blocked ? "Close" : "Cancel", callback: () => resolve(false) };
      new Dialog({
        title: `Load attached save · ${insp.ref.localId}`,
        content: dialogHtml(insp),
        buttons,
        default: "cancel",
        close: () => resolve(false),
      }, { width: 560, classes: ["dialog", "ptf-dialog"] }).render(true);
    });
  }

  /** The UI path: check, show, confirm, load. */
  async function askAndLoad(ref) {
    const insp = await inspect(ref);
    if (!insp.ok && insp.reason !== "incompatible") { notify("warn", `Playtest: ${insp.error}`); return insp; }
    const yes = await confirmDialog(insp);
    if (!yes || insp.compat.level === "block") return { ok: false, reason: "cancelled" };
    notify("info", `Playtest: loading the save of ${insp.ref.localId}…`);
    const r = await load(insp.ref, { acceptWarnings: true, enterIfOff: true });
    if (r.ok) notify("info", `Playtest: loaded ${insp.ref.session}/${insp.ref.localId}. Restore point #${r.point?.seq ?? "?"} holds the state before.${r.warnings?.length ? ` Check: ${r.warnings.join("; ")}` : ""}`);
    else notify("error", `Playtest: load failed: ${r.error ?? r.reason}`);
    return r;
  }

  // ── Feedback tab section ──────────────────────────────────────────────────
  let redraw = null;
  function renderLoad(el) {
    let alive = true;
    el.innerHTML = `<div class="pt-muted">Loading…</div>`;
    const draw = async () => {
      const sessions = await listSessions();
      if (!S.session || !sessions.includes(S.session)) S.session = sessions[0];
      const notes = await listNotes(S.session);
      if (!alive) return;
      const n = notes.filter((x) => x.kind === FBL.RESTORABLE).length;
      el.innerHTML = `
        <div class="pt-row"><span>Session</span><select class="ptc-select" data-f="session">${sessions.map((s) => `<option value="${esc(s)}"${s === S.session ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
          <span class="grow pt-muted">${notes.length} note${notes.length === 1 ? "" : "s"}, ${n} with a restorable save</span></div>
        ${notes.length ? `<ul class="pt-list ptf-notes">${notes.slice().reverse().map(({ item, kind }) => `<li>
            <span class="ptf-kind ${kind}" title="${esc(FBL.KIND_HINT[kind])}">${esc(FBL.KIND_LABEL[kind])}</span>
            <span class="grow" title="${esc(item.note ?? "")}">${esc(FB.itemTitle(item))} — ${esc(item.note || item.suggestion || "")}</span>
            ${kind === FBL.RESTORABLE ? `<button type="button" class="pt-btn" data-load="${esc(item.localId)}">Load attached save…</button>` : `<span class="pt-muted" title="${esc(FBL.KIND_HINT.diagnostic)}">not loadable</span>`}
          </li>`).join("")}</ul>` : `<div class="pt-muted">No notes in this session.</div>`}
        <div class="pt-row" style="margin-top:4px"><input class="ptf-ref" data-f="ref" placeholder="From a report: 2026-12-27_1530/N-003 or the save path"><button type="button" class="pt-btn" data-a="find">Find</button></div>
        <div class="pt-muted">A restorable save loads in playtest mode after a restore point of the current state. Diagnostic notes carry context and pictures only.</div>`;
      el.querySelector('[data-f="session"]').addEventListener("change", (e) => { S.session = e.target.value; draw(); });
      for (const b of el.querySelectorAll("[data-load]")) b.addEventListener("click", () => askAndLoad({ session: S.session, localId: b.dataset.load }));
      el.querySelector('[data-a="find"]').addEventListener("click", () => {
        const v = el.querySelector('[data-f="ref"]').value;
        const ref = FBL.parseNoteRef(v);
        if (!ref) { notify("warn", "Playtest: give the note as <session>/N-001 or paste the save path from the report."); return; }
        askAndLoad(ref);
      });
    };
    redraw = () => { if (alive) draw().catch((e) => console.warn(TAG, e)); };
    redraw();
    return () => { alive = false; redraw = null; };
  }

  ensureStyle();
  PT.registerSection({ id: "pt-f.load", tab: "feedback", title: "Load a note's save", order: 35, render: renderLoad });
  const api = Object.freeze({ listSessions, listNotes, inspect, load, askAndLoad, current, last: () => (S.last ? { ...S.last } : null) });
  window.oni.PlaytestPtF = api;
  return api;
}
