// ============================================================================
// Playtest Console — the docked panel, the PLAYTEST MODE badge, dialogs
// ----------------------------------------------------------------------------
// GM client only (playtest-console.js never calls this anywhere else).
// Utilitarian on purpose (PM §2): a small dark panel docked beside the
// sidebar, not a modal, draggable by its title bar. Tabs: Play, Travel,
// Events, Story, Party, Inspect, Feedback (+ any a lane registers).
//
// Re-render policy: the shell's own home boxes redraw on every change; lane
// sections/widgets redraw only on tab switch, mode change or registry change
// (or when they call ctx.refresh()), so a lane's inputs keep their focus.
// ============================================================================
import { placeholderFor } from "./playtest-core.js";

const ROOT_ID = "oni-playtest-console";
const BADGE_ID = "oni-playtest-badge";
const STYLE_ID = "oni-playtest-style";
const POS_KEY = "oni.playtest.pos";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (iso) => {
  const t = Date.parse(iso ?? ""); if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
};

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
#${ROOT_ID}{position:fixed;top:8px;right:316px;z-index:96;width:380px;max-height:calc(100vh - 120px);display:flex;flex-direction:column;
  background:#1d1f24;color:#e4e6eb;border:1px solid #4a4f5a;border-radius:6px;box-shadow:0 6px 20px rgba(0,0,0,.5);
  font:12px/1.4 "Signika","Segoe UI",sans-serif;pointer-events:auto}
#${ROOT_ID}[hidden]{display:none}
#${ROOT_ID} .pt-head{display:flex;align-items:center;gap:6px;padding:5px 8px;background:#2a2d34;border-bottom:1px solid #4a4f5a;cursor:move;user-select:none;border-radius:6px 6px 0 0}
#${ROOT_ID} .pt-title{flex:1;font-weight:700;letter-spacing:.3px}
#${ROOT_ID} .pt-mode{font-size:10px;padding:1px 6px;border-radius:9px;background:#3a3f4a;color:#aab}
#${ROOT_ID} .pt-mode.on{background:#b3261e;color:#fff}
#${ROOT_ID} .pt-busy{font-size:10px;color:#f0c674}
#${ROOT_ID} .pt-tabs{display:flex;flex-wrap:wrap;gap:2px;padding:4px 6px 0;background:#23262c;border-bottom:1px solid #4a4f5a}
#${ROOT_ID} .pt-tab{all:unset;cursor:pointer;padding:3px 8px;border-radius:4px 4px 0 0;color:#aab;font-size:12px}
#${ROOT_ID} .pt-tab.on{background:#1d1f24;color:#fff;box-shadow:inset 0 2px 0 #6ea8fe}
#${ROOT_ID} .pt-body{overflow:auto;padding:8px;display:flex;flex-direction:column;gap:8px}
#${ROOT_ID} .pt-box{border:1px solid #3a3f4a;border-radius:4px;padding:6px 8px;background:#22252b}
#${ROOT_ID} .pt-box h4{margin:0 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.6px;color:#8b93a1;border:0}
#${ROOT_ID} .pt-muted{color:#8b93a1}
#${ROOT_ID} .pt-warn{color:#f0c674}
#${ROOT_ID} .pt-err{color:#ff8a80}
#${ROOT_ID} .pt-row{display:flex;align-items:center;gap:6px;min-height:22px}
#${ROOT_ID} .pt-row .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} button.pt-btn{all:unset;cursor:pointer;padding:2px 8px;border:1px solid #5a606c;border-radius:4px;background:#30343c;color:#e4e6eb;font-size:12px;line-height:18px;white-space:nowrap}
#${ROOT_ID} button.pt-btn:hover{border-color:#6ea8fe}
#${ROOT_ID} button.pt-btn:disabled{opacity:.45;cursor:not-allowed}
#${ROOT_ID} button.pt-btn.primary{background:#28466e;border-color:#6ea8fe}
#${ROOT_ID} button.pt-btn.danger{background:#5a1f1c;border-color:#b3261e}
#${ROOT_ID} button.pt-x{all:unset;cursor:pointer;padding:0 4px;color:#aab}
#${ROOT_ID} .pt-actions{display:flex;flex-wrap:wrap;gap:4px}
#${ROOT_ID} .pt-list{margin:0;padding:0;list-style:none}
#${ROOT_ID} .pt-list li{display:flex;gap:6px;align-items:center;padding:1px 0}
#${ROOT_ID} .pt-list li .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} .pt-ph{color:#8b93a1;font-style:italic;padding:12px 4px;text-align:center}
#${BADGE_ID}{position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:97;padding:3px 14px;border-radius:12px;
  background:#b3261e;color:#fff;font:700 12px/18px "Signika","Segoe UI",sans-serif;letter-spacing:1.5px;box-shadow:0 0 0 2px #fff3,0 3px 10px #0008;cursor:pointer;pointer-events:auto}
#${BADGE_ID}[hidden]{display:none}
`;
  document.head.appendChild(st);
}

// ── badge ───────────────────────────────────────────────────────────────────
export function setBadge(active, onClick) {
  let el = document.getElementById(BADGE_ID);
  if (!active) { el?.remove(); return; }
  ensureStyle();
  if (!el) {
    el = document.createElement("div");
    el.id = BADGE_ID;
    el.textContent = "PLAYTEST MODE";
    el.title = "Playtest mode is on (GM only). Click to open the Playtest Console (F8).";
    el.addEventListener("click", () => onClick?.());
    el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    document.body.appendChild(el);
  }
}

// ── dialogs ─────────────────────────────────────────────────────────────────
export function confirmDialog(title, html) {
  return Dialog.confirm({ title, content: html, defaultYes: false, rejectClose: false });
}

/** Leave playtest mode: restore / keep / cancel. Resolves "restore" | "keep" | null. */
export function leaveDialog({ hasOrigin, originLabel }) {
  return new Promise((resolve) => {
    const buttons = {};
    if (hasOrigin) buttons.restore = { icon: '<i class="fas fa-rotate-left"></i>', label: "Restore original session", callback: () => resolve("restore") };
    buttons.keep = { icon: '<i class="fas fa-check"></i>', label: "Keep current state", callback: () => resolve("keep") };
    buttons.cancel = { label: "Cancel", callback: () => resolve(null) };
    new Dialog({
      title: "Leave playtest mode",
      content: `<p>How should the game be left?</p>
        <p><b>Restore original session</b>: everything goes back to how it was when playtest mode started${originLabel ? ` (<i>${esc(originLabel)}</i>)` : ""}.</p>
        <p><b>Keep current state</b>: the game stays as the playtest left it.</p>
        ${hasOrigin ? "" : `<p class="notes">No original session was saved, so it cannot be restored.</p>`}`,
      buttons,
      default: "cancel",
      close: () => resolve(null),
    }).render(true);
  });
}

/** World loaded with playtest mode still on. Resolves "restore" | "continue" | "keep". */
export function leftOnDialog({ enteredAt, enteredBy, hasOrigin }) {
  return new Promise((resolve) => {
    const buttons = {};
    if (hasOrigin) buttons.restore = { icon: '<i class="fas fa-rotate-left"></i>', label: "Restore original session", callback: () => resolve("restore") };
    buttons.continue = { icon: '<i class="fas fa-flask"></i>', label: "Keep testing", callback: () => resolve("continue") };
    buttons.keep = { icon: '<i class="fas fa-check"></i>', label: "Keep state, end playtest", callback: () => resolve("keep") };
    new Dialog({
      title: "Playtest mode is still on",
      content: `<p>This world was left in <b>playtest mode</b>${enteredBy ? ` by ${esc(enteredBy)}` : ""}${enteredAt ? ` (${esc(new Date(enteredAt).toLocaleString())})` : ""}.</p>
        <p>Before table play, restore the original session or keep the current state.</p>`,
      buttons,
      default: "continue",
      close: () => resolve("continue"),
    }).render(true);
  });
}

// ── panel ───────────────────────────────────────────────────────────────────
export function createPanel({ api, internal, info, onEnter, onLeave }) {
  const P = { el: null, tab: "play", cleanups: [], timer: null };

  const ctx = () => ({ PT: api, refresh: () => render({ lanes: true }), tab: P.tab, isActive: api.isActive() });

  function build() {
    ensureStyle();
    const el = document.createElement("div");
    el.id = ROOT_ID;
    el.hidden = true;
    el.innerHTML = `
      <div class="pt-head"><span class="pt-title">Playtest Console</span><span class="pt-busy"></span><span class="pt-mode"></span>
        <button type="button" class="pt-x" title="Close (F8)">✕</button></div>
      <div class="pt-tabs"></div>
      <div class="pt-body"></div>`;
    el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    el.querySelector(".pt-x").addEventListener("click", close);
    drag(el, el.querySelector(".pt-head"));
    document.body.appendChild(el);
    try {
      const pos = JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
      if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) place(el, pos.left, pos.top);
    } catch { /* default dock */ }
    P.el = el;
    return el;
  }

  function place(el, left, top) {
    const w = el.offsetWidth || 380;
    left = Math.min(Math.max(0, left), Math.max(0, window.innerWidth - w));
    top = Math.min(Math.max(0, top), Math.max(0, window.innerHeight - 60));
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
  }

  function drag(el, handle) {
    handle.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest("button")) return;
      const r = el.getBoundingClientRect();
      const dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      const move = (e) => place(el, e.clientX - dx, e.clientY - dy);
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
        const b = el.getBoundingClientRect();
        try { localStorage.setItem(POS_KEY, JSON.stringify({ left: b.left, top: b.top })); } catch { /* private mode */ }
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
  }

  const isOpen = () => !!P.el && !P.el.hidden;

  function open(tab) {
    if (!P.el) build();
    if (tab && internal.tabs().some((t) => t.id === tab)) P.tab = tab;
    P.el.hidden = false;
    render({ lanes: true });
    clearInterval(P.timer);
    // Light poll for the home boxes (event row, clock) while open only.
    P.timer = setInterval(() => { if (isOpen() && P.tab === "play") renderHome(false); }, 2000);
  }

  function close() {
    if (!P.el) return;
    P.el.hidden = true;
    clearInterval(P.timer); P.timer = null;
    runCleanups();
  }

  const toggle = (tab) => (isOpen() && (!tab || tab === P.tab) ? close() : open(tab));

  function runCleanups() {
    for (const fn of P.cleanups.splice(0)) { try { fn(); } catch (e) { console.warn("[ONI][Playtest] cleanup failed", e); } }
  }

  // Lane render() call, isolated: a lane bug shows in its box, never kills the panel.
  function mountLane(host, def) {
    try {
      const out = def.render(host, ctx());
      if (typeof out === "function") P.cleanups.push(out);
    } catch (e) {
      console.error(`[ONI][Playtest] ${def.id} render failed`, e);
      host.innerHTML = `<div class="pt-err">${esc(def.id)}: ${esc(e?.message ?? e)}</div>`;
    }
  }

  function render({ lanes = false } = {}) {
    if (!isOpen()) return;
    const st = api.status();
    const mode = P.el.querySelector(".pt-mode");
    mode.textContent = st.active ? "PLAYTEST ON" : (st.phase === "off" ? "off" : st.phase);
    mode.classList.toggle("on", st.active);
    P.el.querySelector(".pt-busy").textContent = st.busy ? `${st.busy}…` : "";

    const tabsEl = P.el.querySelector(".pt-tabs");
    const tabs = internal.tabs();
    if (!tabs.some((t) => t.id === P.tab)) P.tab = "play";
    tabsEl.replaceChildren(...tabs.map((t) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = `pt-tab${t.id === P.tab ? " on" : ""}`; b.textContent = t.label; b.dataset.tab = t.id;
      b.addEventListener("click", () => { if (P.tab !== t.id) { P.tab = t.id; render({ lanes: true }); } });
      return b;
    }));

    if (P.tab === "play") return renderHome(lanes);
    if (!lanes) return;
    runCleanups();
    const body = P.el.querySelector(".pt-body");
    body.replaceChildren();
    const secs = internal.sections(P.tab);
    if (!secs.length) { body.innerHTML = `<div class="pt-ph">${esc(placeholderFor(P.tab))}</div>`; return; }
    for (const s of secs) body.appendChild(laneBox(s));
  }

  function laneBox(def) {
    const box = document.createElement("div");
    box.className = "pt-box"; box.dataset.lane = def.id;
    if (def.title) { const h = document.createElement("h4"); h.textContent = def.title; box.appendChild(h); }
    const host = document.createElement("div");
    box.appendChild(host);
    mountLane(host, def);
    return box;
  }

  // ── home (Play tab) ───────────────────────────────────────────────────────
  function renderHome(lanes) {
    const body = P.el.querySelector(".pt-body");
    if (lanes || !body.querySelector('[data-home="status"]')) {
      runCleanups();
      body.replaceChildren();
      for (const k of ["status", "mode", "actions", "event", "points"]) {
        const box = document.createElement("div"); box.className = "pt-box"; box.dataset.home = k; body.appendChild(box);
      }
      for (const s of internal.sections("play")) body.appendChild(laneBox(s));
      for (const w of internal.widgets()) body.appendChild(laneBox(w));
      const logBox = document.createElement("div"); logBox.className = "pt-box"; logBox.dataset.home = "log"; body.appendChild(logBox);
    }
    const st = api.status();
    homeStatus(body.querySelector('[data-home="status"]'));
    homeMode(body.querySelector('[data-home="mode"]'), st);
    homeActions(body.querySelector('[data-home="actions"]'), st);
    homeEvent(body.querySelector('[data-home="event"]'));
    homePoints(body.querySelector('[data-home="points"]'), st);
    homeLog(body.querySelector('[data-home="log"]'));
  }

  function homeStatus(box) {
    const when = info.timeLabel() || "Clock off";
    const where = info.place() || "No scene";
    const q = info.quest();
    box.innerHTML = `<div class="pt-row"><span class="grow"><b>${esc(when)}</b> · ${esc(where)}</span></div>
      <div class="pt-row"><span class="grow pt-muted" title="${esc(q ?? "")}">${q ? `Quest: ${esc(q)}` : "No active quest"}</span></div>`;
  }

  function homeMode(box, st) {
    if (st.active) {
      box.innerHTML = `<div class="pt-row"><span class="grow"><b class="pt-warn">Playtest mode ON</b>
        <span class="pt-muted">since ${esc(ago(st.enteredAt))}${st.enteredBy ? ` · ${esc(st.enteredBy)}` : ""}</span></span>
        <button type="button" class="pt-btn danger" data-act="leave">Leave…</button></div>
        ${st.origin ? "" : `<div class="pt-err">No original session saved: it cannot be restored.</div>`}`;
    } else {
      box.innerHTML = `<div class="pt-row"><span class="grow">Playtest mode is <b>off</b>. Console changes need it.</span>
        <button type="button" class="pt-btn primary" data-act="enter">Enter playtest mode</button></div>
        <div class="pt-muted">Saves a copy of the current game first; you can restore it when you leave.</div>`;
    }
    for (const b of box.querySelectorAll("button")) b.disabled = !!st.busy || st.phase === "entering" || st.phase === "leaving";
    box.querySelector('[data-act="enter"]')?.addEventListener("click", onEnter);
    box.querySelector('[data-act="leave"]')?.addEventListener("click", onLeave);
  }

  function homeActions(box, st) {
    const acts = internal.actions();
    box.innerHTML = `<h4>Quick actions</h4>`;
    if (!acts.length) { box.insertAdjacentHTML("beforeend", `<div class="pt-muted">None yet (PT-B/C/D add resume, quick save, replay, feedback…).</div>`); return; }
    const wrap = document.createElement("div"); wrap.className = "pt-actions";
    for (const a of acts) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pt-btn"; b.dataset.action = a.id;
      b.innerHTML = `${a.icon ? `<i class="${esc(a.icon)}"></i> ` : ""}${esc(a.label)}`;
      let why = a.mutates && !st.active ? "Enter playtest mode first" : null;
      if (!why && a.enabled) { try { const e = a.enabled(ctx()); if (e !== true && e !== undefined) why = typeof e === "string" ? e : "Not available now"; } catch { why = "Not available now"; } }
      if (st.busy) why = why ?? `${st.busy} in progress`;
      b.disabled = !!why; b.title = why ?? a.hint ?? "";
      b.addEventListener("click", () => runAction(a));
      wrap.appendChild(b);
    }
    box.appendChild(wrap);
  }

  async function runAction(a) {
    try {
      const r = a.mutates ? await api.mutate(a.label, () => a.run(ctx()), { source: a.id }) : await a.run(ctx());
      if (r && r.ok === false) ui.notifications?.warn?.(`Playtest: ${a.label} — ${r.error ?? r.reason}`);
    } catch (e) {
      console.error(`[ONI][Playtest] action ${a.id} failed`, e);
      ui.notifications?.error?.(`Playtest: ${a.label} failed — ${e?.message ?? e}`);
    }
    render();
  }

  function homeEvent(box) {
    const d = info.event();
    if (!d) { box.innerHTML = `<h4>Current event</h4><div class="pt-muted">Event system not loaded.</div>`; return; }
    const run = d.running?.[0];
    if (!run) {
      const other = d.active?.length ? ` (${d.active.length} running on another GM client)` : "";
      box.innerHTML = `<h4>Current event</h4><div class="pt-muted">No event running${esc(other)}.</div>`;
      return;
    }
    const waits = [];
    if (run.held) waits.push("waiting on a menu / battle / GM panel");
    if (run.locked) waits.push("movement locked");
    if (run.travelling) waits.push("travelling");
    if (run.aborted) waits.push("ending");
    if (d.battle) waits.push(`battle: ${d.battle.state ?? "?"}`);
    const secs = Number.isFinite(run.onRowForMs) ? ` · ${Math.round(run.onRowForMs / 1000)}s on this row` : "";
    box.innerHTML = `<h4>Current event</h4>
      <div class="pt-row"><span class="grow"><b>${esc(run.name ?? run.sourceId)}</b>${run.scene ? ` <span class="pt-muted">(${esc(run.scene)})</span>` : ""}</span></div>
      <div class="pt-row"><span class="grow">Row ${esc(run.row ?? "?")}${run.summary ? ` — ${esc(run.summary)}` : ""}</span></div>
      <div class="pt-muted">${esc(waits.join(" · ") || "running")}${esc(secs)}${d.running.length > 1 ? ` · +${d.running.length - 1} more` : ""}</div>`;
  }

  function homePoints(box, st) {
    box.innerHTML = `<h4>Recent restore points</h4>`;
    const ul = document.createElement("ul"); ul.className = "pt-list";
    const items = st.points.slice(0, 5);
    for (const p of items) {
      const li = document.createElement("li");
      li.innerHTML = `<span class="pt-muted">#${p.seq}</span><span class="grow" title="${esc(p.label)}">${esc(p.label || p.reason)}</span><span class="pt-muted">${esc(ago(p.savedAt))}</span>`;
      const b = document.createElement("button"); b.type = "button"; b.className = "pt-btn"; b.textContent = "Rewind";
      b.disabled = !st.active || !!st.busy; b.title = `Go back to just before "${p.label}"`;
      b.addEventListener("click", async () => {
        if (!(await confirmDialog("Rewind", `<p>Go back to restore point #${p.seq}, before <b>${esc(p.label)}</b>?</p><p>The current state is kept as a new restore point first.</p>`))) return;
        const r = await api.restorePoint(p.seq);
        if (!r.ok) ui.notifications?.warn?.(`Playtest: rewind failed — ${r.error}`);
      });
      li.appendChild(b); ul.appendChild(li);
    }
    if (st.origin) {
      const li = document.createElement("li");
      li.innerHTML = `<span class="pt-muted">◆</span><span class="grow">Original session</span><span class="pt-muted">${esc(ago(st.origin.savedAt))}</span>`;
      const b = document.createElement("button"); b.type = "button"; b.className = "pt-btn"; b.textContent = "Start over";
      b.disabled = !st.active || !!st.busy; b.title = "Back to the original session, staying in playtest mode";
      b.addEventListener("click", async () => {
        if (!(await confirmDialog("Start over", "<p>Put the game back to the original session and keep testing?</p><p>The current state is kept as a restore point first.</p>"))) return;
        const r = await api.restoreOrigin();
        if (!r.ok) ui.notifications?.warn?.(`Playtest: start over failed — ${r.error}`);
      });
      li.appendChild(b); ul.appendChild(li);
    }
    if (!items.length && !st.origin) { box.insertAdjacentHTML("beforeend", `<div class="pt-muted">None yet. Every console change makes one.</div>`); return; }
    box.appendChild(ul);
  }

  function homeLog(box) {
    const log = api.getLog(5).reverse();
    box.innerHTML = `<h4>Recent changes</h4>` + (log.length
      ? `<ul class="pt-list">${log.map((e) => `<li><span class="grow ${e.ok ? "" : "pt-err"}" title="${esc(e.text)}">${esc(e.text)}</span><span class="pt-muted">${esc(ago(e.at))}</span></li>`).join("")}</ul>`
      : `<div class="pt-muted">Nothing changed yet.</div>`);
  }

  return { open, close, toggle, isOpen, render, get tab() { return P.tab; }, destroy: () => { close(); P.el?.remove(); P.el = null; } };
}
