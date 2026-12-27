// ============================================================================
// Playtest Console · Feedback (lane PT-C) — GM user interface
// ----------------------------------------------------------------------------
// GM client only (called from playtest-feedback.js after "oniPlaytestReady").
//   Feedback tab : Record (new note, player-view capture client), Dialogue
//                  history (select a line → copy id / comment / suggest text /
//                  continuity), Session notes (list + Export session)
//   Home widget  : the last three lines with their ids + a note button
//   Quick action : "Feedback note" (changes no game state: mutates false)
//   Note box     : small floating box; Enter saves, Shift+Enter new line, Esc cancels
// ============================================================================

import { anyCheats, cheatLines } from "./feedback-load-core.js";

const NOTE_ID = "oni-pt-note";
const STYLE_ID = "oni-pt-feedback-style";
// (LS key "oni.playtest.fb.withSave" retired 12-27: the attach-save tick is no longer remembered)

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const notify = (kind, msg) => globalThis.ui?.notifications?.[kind]?.(msg);
const hhmm = (iso) => { const d = new Date(iso ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; };

async function copyText(text) {
  try {
    if (game.clipboard?.copyPlainText) { await game.clipboard.copyPlainText(text); return true; }
    await navigator.clipboard.writeText(text); return true;
  } catch { return false; }
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
#oni-playtest-console .ptc-hist{margin:0;padding:0;list-style:none;max-height:300px;overflow:auto}
#oni-playtest-console .ptc-hist li{padding:2px 4px;border-radius:3px;cursor:pointer;display:block;line-height:1.35}
#oni-playtest-console .ptc-hist li:hover{background:#2c3038}
#oni-playtest-console .ptc-hist li.sel{background:#28466e}
#oni-playtest-console .ptc-id{font:11px/1.2 Consolas,monospace;color:#9ecbff;margin-right:4px}
#oni-playtest-console .ptc-id.none{color:#8b93a1}
#oni-playtest-console .ptc-id.loose::after{content:"~";color:#f0c674}
#oni-playtest-console .ptc-k{font-size:10px;color:#8b93a1;margin-right:3px;text-transform:uppercase}
#oni-playtest-console .ptc-sel{margin-top:6px;border-top:1px solid #3a3f4a;padding-top:6px}
#oni-playtest-console .ptc-sel .pt-muted{margin-bottom:4px}
#oni-playtest-console select.ptc-select{background:#30343c;color:#e4e6eb;border:1px solid #5a606c;border-radius:4px;height:22px;max-width:190px}
#oni-playtest-console .ptc-path{font:11px/1.3 Consolas,monospace;word-break:break-all;color:#c8e1ff}
#${NOTE_ID}{position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:100050;width:480px;background:#1d1f24;color:#e4e6eb;
  border:1px solid #6ea8fe;border-radius:6px;box-shadow:0 8px 28px rgba(0,0,0,.6);font:12px/1.4 "Signika","Segoe UI",sans-serif;pointer-events:auto}
#${NOTE_ID} .h{display:flex;gap:6px;align-items:center;padding:5px 8px;background:#28466e;border-radius:6px 6px 0 0;font-weight:700;cursor:move;user-select:none}
#${NOTE_ID} .h .grow{flex:1}
#${NOTE_ID} .b{padding:8px;display:flex;flex-direction:column;gap:6px}
#${NOTE_ID} .meta{color:#8b93a1;font-size:11px}
#${NOTE_ID} .line{border-left:3px solid #6ea8fe;padding:2px 6px;background:#22252b;font-size:12px}
#${NOTE_ID} textarea{width:100%;box-sizing:border-box;min-height:64px;resize:vertical;background:#111317;color:#e4e6eb;border:1px solid #5a606c;border-radius:4px;padding:4px;font:13px/1.4 "Signika","Segoe UI",sans-serif}
#${NOTE_ID} select{background:#30343c;color:#e4e6eb;border:1px solid #5a606c;border-radius:4px;height:22px}
#${NOTE_ID} .caps{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap}
#${NOTE_ID} .cap{width:140px;font-size:11px;color:#aab}
#${NOTE_ID} .cap img{width:140px;height:79px;object-fit:cover;border:1px solid #3a3f4a;border-radius:3px;display:block;background:#000}
#${NOTE_ID} .cap .ph{width:140px;height:79px;border:1px dashed #3a3f4a;border-radius:3px;display:flex;align-items:center;justify-content:center;text-align:center;padding:4px;box-sizing:border-box}
#${NOTE_ID} .row{display:flex;gap:6px;align-items:center}
#${NOTE_ID} .row .grow{flex:1}
#${NOTE_ID} button{all:unset;cursor:pointer;padding:2px 10px;border:1px solid #5a606c;border-radius:4px;background:#30343c;color:#e4e6eb;font-size:12px;line-height:20px}
#${NOTE_ID} button.primary{background:#28466e;border-color:#6ea8fe}
#${NOTE_ID} button:disabled{opacity:.45;cursor:not-allowed}
#${NOTE_ID} .err{color:#ff8a80}
`;
  document.head.appendChild(st);
}

export function installUI(GM, FB) {
  const { PT, history } = GM;
  const S = { selected: null, lastExport: null, box: null };
  ensureStyle();

  // ── note box ──────────────────────────────────────────────────────────────
  const MODES = {
    note: { title: "Feedback note", category: "note" },
    comment: { title: "Comment on a line", category: "dialogue" },
    suggest: { title: "Suggest replacement text", category: "dialogue" },
    continuity: { title: "Continuity flag", category: "continuity" },
  };

  function closeNote() {
    const b = S.box; if (!b) return;
    S.box = null;
    for (const u of b.urls) URL.revokeObjectURL(u);
    b.el.remove();
  }

  function openNote({ line = null, mode = "note" } = {}) {
    if (S.box) { S.box.el.querySelector("textarea")?.focus(); return; }
    const m = MODES[mode] ?? MODES.note;
    // Pictures first, so they show the moment the key was pressed.
    const caps = { gm: GM.captureGm(), player: null, manual: null };
    const playerId = GM.captureUserId();
    if (playerId) caps.player = GM.capturePlayer(playerId);
    const context = GM.gather();
    const session = GM.sessionNow();
    const ev = context.event?.running?.[0] ?? null;

    const el = document.createElement("div");
    el.id = NOTE_ID;
    // Unticked on every note (PT-QA 12-27): each attached save is ~12 MB and Foundry clients cannot delete files,
    // so a remembered tick would fill the feedback folder with no way to prune it from the game.
    const withSave = false;
    const where = [context.scene?.name, context.time?.label].filter(Boolean).join(" · ") || "—";
    const evText = ev ? `${ev.name ?? ev.sourceId} · row ${ev.row ?? "?"}${ev.contentId ? ` · ${ev.contentId}` : ev.rowId ? ` · row ${ev.rowId}` : ""}` : "no event running";
    el.innerHTML = `
      <div class="h"><span class="grow">${esc(m.title)}</span><span style="font-weight:400;font-size:11px">${esc(session)}</span></div>
      <div class="b">
        <div class="meta">${esc(where)}<br>${esc(evText)}${context.chapter?.quest ? `<br>Quest: ${esc(context.chapter.quest)}${context.chapter.objective ? ` — ${esc(context.chapter.objective)}` : ""}` : ""}${anyCheats(context.cheats) ? `<br><span style="color:#f0c674">Console overrides now: ${esc(cheatLines(context.cheats).join(" · "))}</span>` : ""}</div>
        ${line ? `<div class="line"><span class="ptc-id">${esc(FB.lineRef(line))}</span> <b>${esc(line.speaker || "")}</b>${line.speaker ? ": " : ""}${esc(line.text)}</div>` : ""}
        <div class="row"><span>Type</span><select data-f="category">${FB.CATEGORIES.map((c) => `<option value="${c.id}"${c.id === m.category ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select>
          <span class="grow"></span><span class="meta">Enter saves · Shift+Enter new line · Esc cancels</span></div>
        <textarea data-f="note" placeholder="${mode === "suggest" ? "Why change it? (optional)" : "What did you notice?"}"></textarea>
        ${mode === "suggest" ? `<div class="meta">Suggested text</div><textarea data-f="suggestion">${esc(line?.text ?? "")}</textarea>` : ""}
        <div class="caps">
          <div class="cap" data-cap="gm"><div class="ph">GM view…</div></div>
          <div class="cap" data-cap="player"><div class="ph">${playerId ? "Player view…" : "No player client chosen (Feedback tab)"}</div></div>
          <div class="cap" data-cap="manual"><div class="ph"><label style="cursor:pointer">Attach image…<input type="file" accept="image/*" hidden></label></div></div>
        </div>
        <label class="row"><input type="checkbox" data-f="withSave"${withSave ? " checked" : ""}> <span>Attach a <b>restorable save</b> of this moment (a few seconds, ~12 MB): the note can be loaded later to reproduce it</span></label>
        <div class="meta">Unticked, the note is <b>diagnostic only</b>: context and pictures, nothing to load.</div>
        <div class="row"><span class="grow err" data-f="msg"></span><button type="button" data-act="cancel">Cancel</button><button type="button" class="primary" data-act="save">Save note</button></div>
      </div>`;
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    // Drag by the title bar (the box sits above the game's dialogue boxes; move it off a line to read it).
    el.querySelector(".h").addEventListener("pointerdown", (e) => {
      const r = el.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (m) => Object.assign(el.style, { left: `${Math.max(0, Math.min(window.innerWidth - 80, m.clientX - dx))}px`, top: `${Math.max(0, Math.min(window.innerHeight - 40, m.clientY - dy))}px`, transform: "none" });
      const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
    document.body.appendChild(el);
    const box = { el, urls: [], caps, saving: false };
    S.box = box;

    const showCap = (role, r) => {
      const slot = el.querySelector(`[data-cap="${role}"]`);
      if (!slot || S.box !== box) return;
      if (r?.ok && r.blob) {
        const u = URL.createObjectURL(r.blob); box.urls.push(u);
        slot.innerHTML = `<img src="${u}" alt=""><div>${esc(role === "gm" ? "GM view" : role === "player" ? `Player view (${r.user ?? "?"})` : "Attached image")} · ${r.width}×${r.height}</div>`;
      } else slot.innerHTML = `<div class="ph err">${esc(role === "gm" ? "GM view" : "Player view")}: ${esc(r?.error ?? "failed")}</div>`;
    };
    caps.gm.then((r) => { box.gm = r; showCap("gm", r); });
    if (caps.player) caps.player.then((r) => { box.player = r; showCap("player", r); });
    el.querySelector('input[type="file"]').addEventListener("change", async (ev2) => {
      const f = ev2.target.files?.[0]; if (!f) return;
      try { const r = await GM.imageFileToBlob(f); box.manual = { ok: true, ...r, user: game.user?.name ?? null }; showCap("manual", box.manual); }
      catch (e) { box.manual = null; el.querySelector('[data-f="msg"]').textContent = `Image not usable: ${e.message ?? e}`; }
    });

    async function save() {
      if (box.saving) return;
      const note = el.querySelector('[data-f="note"]').value.trim();
      const suggestion = el.querySelector('[data-f="suggestion"]')?.value.trim() ?? "";
      if (!note && !suggestion && !line) { el.querySelector('[data-f="msg"]').textContent = "Write a note first."; return; }
      box.saving = true;
      for (const b of el.querySelectorAll("button")) b.disabled = true;
      el.querySelector('[data-f="msg"]').textContent = "Saving…";
      const ws = el.querySelector('[data-f="withSave"]').checked;
      const gm = await caps.gm;
      const player = caps.player ? await caps.player : null;
      const r = await GM.saveNote({
        session, note, suggestion: mode === "suggest" ? suggestion : "", line, context,
        category: el.querySelector('[data-f="category"]').value,
        captures: { gm, player, manual: box.manual ?? null },
        withSave: ws,
      });
      if (!r.ok) {
        box.saving = false;
        for (const b of el.querySelectorAll("button")) b.disabled = false;
        el.querySelector('[data-f="msg"]').textContent = `Not saved: ${r.error}`;
        return;
      }
      closeNote();
      const n = r.item.images.length;
      notify("info", `Feedback ${r.item.localId} saved${r.item.save?.file ? " with a restorable save" : " (diagnostic)"}${n ? `, ${n} picture${n > 1 ? "s" : ""}` : ""}${r.item.problems.length ? ` (${r.item.problems.length} problem${r.item.problems.length > 1 ? "s" : ""}, see the note)` : ""}.`);
      refreshNotes?.();
    }

    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); if (!box.saving) closeNote(); }
      else if (e.key === "Enter" && !e.shiftKey && e.target.tagName === "TEXTAREA") { e.preventDefault(); save(); }
    });
    el.addEventListener("keyup", (e) => e.stopPropagation());
    el.querySelector('[data-act="cancel"]').addEventListener("click", () => { if (!box.saving) closeNote(); });
    el.querySelector('[data-act="save"]').addEventListener("click", save);
    setTimeout(() => el.querySelector('[data-f="note"]')?.focus(), 0);
  }

  // ── history list (Feedback tab + home widget) ─────────────────────────────
  const kindLabel = { say: "", narr: "narr", choice: "menu", pick: "pick", gm: "gm" };
  function lineHtml(e) {
    const cls = e.contentId ? (e.match === "loose" ? "ptc-id loose" : "ptc-id") : "ptc-id none";
    const title = [e.contentIds?.length > 1 ? `Also: ${e.contentIds.join(", ")}` : "", e.rowId ? `runtime row ${e.rowId}` : "", e.sourceName ? `source: ${e.sourceName}` : "", e.sceneName ?? ""].filter(Boolean).join(" · ");
    const k = kindLabel[e.kind] ? `<span class="ptc-k">${kindLabel[e.kind]}</span>` : "";
    return `<span class="${cls}" title="${esc(title)}">${esc(FB.lineRef(e))}</span>${k}${e.speaker ? `<b>${esc(e.speaker)}</b>: ` : ""}${esc(e.text)}`;
  }

  function renderHistory(el) {
    el.innerHTML = `<div class="pt-muted" data-f="ix"></div><ul class="ptc-hist"></ul><div class="ptc-sel" hidden></div>`;
    const ul = el.querySelector(".ptc-hist");
    const sel = el.querySelector(".ptc-sel");
    const ix = el.querySelector('[data-f="ix"]');
    let raf = 0;
    const draw = () => {
      raf = 0;
      const n = history.index?.size ?? 0;
      ix.textContent = n ? `Line ids from the binder: ${n} authored lines${history.index.contentVersion ? ` (content ${history.index.contentVersion})` : ""}. ~ = matched loosely.`
        : "No line index loaded: lines show their runtime row id. (Binder: tech/playtest/build-line-index.cjs)";
      const items = history.list().reverse();
      ul.innerHTML = items.length ? items.map((e) => `<li data-seq="${e.seq}" class="${e.seq === S.selected ? "sel" : ""}">${lineHtml(e)}</li>`).join("")
        : `<li class="pt-muted" style="cursor:default">No lines yet. Spoken lines, narration and choices appear here as events run.</li>`;
      const cur = S.selected != null ? history.get(S.selected) : null;
      sel.hidden = !cur;
      if (cur) {
        sel.innerHTML = `<div class="pt-muted">${esc(cur.sourceName ?? "")}${cur.sceneName ? ` · ${esc(cur.sceneName)}` : ""}${cur.rowId ? ` · runtime row ${esc(cur.rowId)}` : ""}${cur.contentIds?.length > 1 ? ` · also ${esc(cur.contentIds.slice(1).join(", "))}` : ""}</div>
          <div class="pt-actions"><button type="button" class="pt-btn" data-a="copy">Copy ID</button><button type="button" class="pt-btn" data-a="comment">Comment…</button>
          <button type="button" class="pt-btn" data-a="suggest">Suggest text…</button><button type="button" class="pt-btn" data-a="continuity">Continuity…</button></div>`;
        sel.querySelector('[data-a="copy"]').addEventListener("click", async () => {
          const id = cur.contentId ?? cur.rowId ?? "";
          const ok = await copyText(id);
          notify(ok ? "info" : "warn", ok ? `Copied ${id}` : "Could not copy");
        });
        for (const a of ["comment", "suggest", "continuity"]) sel.querySelector(`[data-a="${a}"]`).addEventListener("click", () => openNote({ line: cur, mode: a }));
      }
    };
    ul.addEventListener("click", (e) => {
      const li = e.target.closest("li[data-seq]"); if (!li) return;
      const s = Number(li.dataset.seq);
      S.selected = S.selected === s ? null : s;
      draw();
    });
    draw();
    const off = history.onChange(() => { if (!raf) raf = requestAnimationFrame(draw); });
    return () => { off(); if (raf) cancelAnimationFrame(raf); };
  }

  // ── Feedback tab: Record ──────────────────────────────────────────────────
  function renderRecord(el) {
    const users = GM.playerChoices();
    const cur = GM.captureUserId();
    el.innerHTML = `
      <div class="pt-row"><button type="button" class="pt-btn primary" data-a="note">New note (F9)</button><span class="grow pt-muted">Session ${esc(GM.sessionNow())}</span></div>
      <div class="pt-row"><span>Player view from</span>
        <select class="ptc-select" data-f="user"><option value="">None (GM view only)</option>${users.map((u) => `<option value="${esc(u.id)}"${u.id === cur ? " selected" : ""}>${esc(u.name)}${u.active ? "" : " (not connected)"}</option>`).join("")}</select>
        <button type="button" class="pt-btn" data-a="test">Test</button></div>
      <div class="pt-muted" data-f="test">That client must turn on "Playtest: let the GM capture this screen" in its own Configure Settings (off by default). It sends back only a picture of its map.</div>`;
    el.querySelector('[data-a="note"]').addEventListener("click", () => openNote());
    el.querySelector('[data-f="user"]').addEventListener("change", (e) => GM.setCaptureUserId(e.target.value));
    el.querySelector('[data-a="test"]').addEventListener("click", async () => {
      const out = el.querySelector('[data-f="test"]');
      const id = el.querySelector('[data-f="user"]').value;
      if (!id) { out.textContent = "Choose a player client first."; return; }
      out.textContent = "Asking…";
      const r = await GM.capturePlayer(id);
      out.innerHTML = r.ok ? `<span>OK: ${r.width}×${r.height} from ${esc(r.user)} (${Math.round((r.blob.size ?? 0) / 1024)} KB).</span>` : `<span class="pt-err">${esc(r.error)}</span>`;
    });
  }

  // ── Feedback tab: Session notes + export ──────────────────────────────────
  let refreshNotes = null;
  function renderNotes(el) {
    const session = GM.sessionNow();
    el.innerHTML = `<div class="pt-muted">Loading…</div>`;
    let alive = true;
    const draw = async () => {
      const items = await GM.listItems(session);
      if (!alive) return;
      const ex = S.lastExport?.session === session ? S.lastExport : null;
      el.innerHTML = `
        ${items.length ? `<ul class="pt-list">${items.slice().reverse().map((it) => `<li><span class="ptf-kind ${it.save?.file ? "restorable" : "diagnostic"}" title="${it.save?.file ? "A restorable save is attached (Load a note's save, below)" : "Diagnostic only: context and pictures, nothing to load"}">${it.save?.file ? "Save" : "Diag"}</span><span class="grow" title="${esc(it.note)}">${esc(FB.itemTitle(it))} — ${esc(it.note || it.suggestion || "")}</span><span class="pt-muted">${esc(hhmm(it.createdAt))}</span></li>`).join("")}</ul>`
          : `<div class="pt-muted">No notes in session ${esc(session)} yet.</div>`}
        <div class="pt-row" style="margin-top:4px"><button type="button" class="pt-btn" data-a="export"${items.length ? "" : " disabled"}>Export session</button><span class="grow pt-muted">${items.length} note${items.length === 1 ? "" : "s"}</span></div>
        ${ex ? `<div class="pt-muted">Package written (${ex.count} notes). Folder, under Foundry's Data folder:</div><div class="ptc-path">${esc(ex.folder)}</div>
          <div class="pt-row"><button type="button" class="pt-btn" data-a="copyp">Copy folder path</button><span class="grow pt-muted">Binder: node tech/playtest/import-feedback.cjs &lt;that folder&gt;</span></div>` : ""}`;
      el.querySelector('[data-a="export"]')?.addEventListener("click", async (e) => {
        e.target.disabled = true;
        const r = await GM.exportSession(session);
        if (!r.ok) { notify("warn", `Export: ${r.error}`); e.target.disabled = false; return; }
        S.lastExport = r;
        notify("info", `Feedback session ${session} exported (${r.count} notes).`);
        draw();
      });
      el.querySelector('[data-a="copyp"]')?.addEventListener("click", async () => notify("info", (await copyText(ex.folder)) ? "Folder path copied" : "Could not copy"));
    };
    refreshNotes = () => { if (alive) draw(); };
    draw();
    return () => { alive = false; refreshNotes = null; };
  }

  // ── home widget ───────────────────────────────────────────────────────────
  function renderHome(el) {
    el.innerHTML = `<ul class="ptc-hist" style="max-height:72px"></ul><div class="pt-actions" style="margin-top:4px"><button type="button" class="pt-btn" data-a="note">Feedback note (F9)</button><button type="button" class="pt-btn" data-a="hist">History…</button></div>`;
    const ul = el.querySelector("ul");
    let raf = 0;
    const draw = () => {
      raf = 0;
      const items = history.list(3).reverse();
      ul.innerHTML = items.length ? items.map((e) => `<li data-seq="${e.seq}" style="cursor:default">${lineHtml(e)}</li>`).join("") : `<li class="pt-muted" style="cursor:default">No lines yet.</li>`;
    };
    el.querySelector('[data-a="note"]').addEventListener("click", () => openNote());
    el.querySelector('[data-a="hist"]').addEventListener("click", () => PT.open("feedback"));
    draw();
    const off = history.onChange(() => { if (!raf) raf = requestAnimationFrame(draw); });
    return () => { off(); if (raf) cancelAnimationFrame(raf); };
  }

  PT.registerSection({ id: "pt-c.record", tab: "feedback", title: "Record feedback", order: 10, render: renderRecord });
  PT.registerSection({ id: "pt-c.history", tab: "feedback", title: "Dialogue history", order: 20, render: renderHistory });
  PT.registerSection({ id: "pt-c.notes", tab: "feedback", title: "This session's notes", order: 30, render: renderNotes });
  PT.registerHomeWidget({ id: "pt-c.lines", title: "Last lines", order: 30, render: renderHome });
  PT.registerQuickAction({ id: "pt-c.note", label: "Feedback note", icon: "fas fa-comment-dots", hint: "Write a note with a screenshot and where the game is (F9)", order: 80, mutates: false, run: () => { openNote(); return { ok: true }; } });

  return { openNote, closeNote };
}
