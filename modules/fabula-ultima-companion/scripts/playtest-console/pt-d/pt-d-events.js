// ============================================================================
// Playtest Console PT-D — event Fast-forward, Skip dialogue, Emergency End
// ----------------------------------------------------------------------------
// Installed by pt-d.js inside "oniPlaytestReady" (Mistilteinn GM only). The
// engine reads the pace through window.oni.PlaytestHooks (event-flow.js,
// event-client.js, event-showText-execute.js, event-rows-float.js,
// event-executeCore.js); where that object is missing (Dragonslayer, players,
// any client without the console) every hook is skipped.
//
// The GM running the event drives the pace:
//   - a line's typing speed goes out with the line (every client types it
//     at that speed); the GM completes / closes it through FU.DialogUI.control,
//     which every client follows (the same call a press makes)
//   - camera pans, screen fades and BGM fades go out with shorter durations
//   - Flow.wait on this GM counts faster
// Input rows wait as always; transition rows hold the event for the GM.
// Pure rules: pace-core.js.
// ============================================================================
import * as P from "./pace-core.js";

const TAG = "[ONI][Playtest][PT-D]";
const ES = () => window.oni?.EventSystem ?? null;
const Flow = () => ES()?.Flow ?? null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installEvents(PT, hooks) {
  const S = {
    mode: "normal",
    skip: null,            // { sourceId, at, poll }
    holds: new Map(),      // sourceId -> { label, go(normal) }
    recs: new Map(),       // sourceId -> run record (pace-core newRecord)
    drivers: new Map(),    // sourceId -> token of the line driver in charge
    views: new Set(),      // refresh fns of the boxes on screen
  };

  const pace = () => (PT.isActive() ? { mode: S.mode, skip: !!S.skip } : { mode: "normal", skip: false });
  const paced = () => P.isPaced(pace());

  // ── what is running here ──────────────────────────────────────────────────
  function runs() {
    try { return Flow()?.diagnose?.()?.running ?? []; } catch { return []; }
  }
  function currentRun() { return runs()[0] ?? null; }
  const runOf = (id) => Flow()?.state?.running?.get?.(String(id ?? "")) ?? null;

  function recFor(sourceId) {
    const id = String(sourceId ?? "");
    let r = S.recs.get(id);
    if (!r) {
      const name = runs().find((x) => x.sourceId === id)?.name ?? null;
      r = P.newRecord({ sourceId: id, name, at: new Date().toISOString() });
      S.recs.set(id, r);
    }
    return r;
  }

  function redraw() { for (const fn of [...S.views]) { try { fn(); } catch { /* box gone */ } } }
  let redrawTimer = null;
  function redrawSoon() { if (!redrawTimer) redrawTimer = setTimeout(() => { redrawTimer = null; redraw(); }, 150); }

  // ── text lines ────────────────────────────────────────────────────────────
  // One driver per event: a newer line (or a mode change) takes over.
  async function drive(sourceId, bubbleId) {
    const ui = globalThis.FU?.DialogUI;
    if (!ui?.control || !bubbleId) return;
    const id = String(sourceId);
    const tok = {};
    S.drivers.set(id, tok);
    const mine = () => S.drivers.get(id) === tok && runOf(id)?.bubbleId === bubbleId && !runOf(id)?.aborted;

    // Let the line register here (a control can beat its bubble).
    let seen = false;
    for (let t = 0; t < 600 && mine(); t += 30) {
      if (ui.isShowing?.(bubbleId)) { seen = true; break; }
      await sleep(30);
    }
    if (!mine() || !paced()) return;
    const blind = !seen;   // not drawn on this GM screen: the players' copies still follow control()

    if (P.lineTyping({}, pace()).instant) ui.control(bubbleId, "complete");
    // Until it is complete (blind: as long as a 4x line would type).
    const t0 = Date.now();
    while (mine() && paced()) {
      if (blind ? Date.now() - t0 > 1500 : ui.isDone?.(bubbleId)) break;
      if (!blind && !ui.isShowing?.(bubbleId)) return;   // closed by a press
      await sleep(40);
    }
    if (!mine() || !paced()) return;
    // The hold. Nothing advances during a pause.
    let held = 0;
    while (mine() && paced()) {
      const want = P.holdMs(pace()) ?? 0;
      if (held >= want) break;
      await sleep(30);
      if (!game.paused) held += 30;
    }
    if (!mine() || !paced()) return;
    if (!blind && !ui.isShowing?.(bubbleId)) return;
    const rec = recFor(id);
    P.noteMode(rec, pace());
    if (S.skip) rec.skipped += 1; else rec.lines += 1;
    ui.control(bubbleId, "close");
  }

  // Speed changed mid-line: take over the line on screen now.
  function kick() {
    if (!paced()) return;
    for (const [id, run] of Flow()?.state?.running ?? []) if (run.bubbleId) drive(id, run.bubbleId);
  }

  // ── stops ─────────────────────────────────────────────────────────────────
  function holdBefore(sourceId, label) {
    const f = Flow();
    const id = String(sourceId);
    if (!f?.hold || !f?.onAbort) return true;
    f.hold(id);
    let off = null;
    let settle;
    const done = new Promise((resolve) => { settle = resolve; });
    const finish = (v) => { if (!S.holds.has(id)) return; S.holds.delete(id); off?.(); try { ES()?.GmChip?.setPanel?.(id, null); } catch {} f.release(id); settle(v); redrawSoon(); };
    S.holds.set(id, {
      label,
      go: (normal) => { if (normal) setMode("normal", { quiet: true }); PT.log({ kind: "pt-d.pace", text: `Fast-forward went on past ${label}${normal ? " at normal speed" : ""}`, source: "pt-d" }); finish(true); },
    });
    off = f.onAbort(id, () => finish(false));
    try { ES()?.GmChip?.setPanel?.(id, holdPanel(id)); } catch (e) { console.warn(TAG, "chip panel failed", e); }
    ui.notifications?.info?.(`Playtest: fast-forward stopped before ${label}.`);
    redrawSoon();
    return done;
  }

  function holdPanel(id) {
    const h = S.holds.get(id);
    const wrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "oni-chip-panel-title";
    title.textContent = `Playtest fast-forward stopped before: ${h?.label ?? "?"}`;
    const buttons = document.createElement("div");
    buttons.className = "oni-chip-panel-buttons";
    for (const [text, normal] of [[`Go on (${P.MODE_LABELS[S.mode] ?? S.mode})`, false], ["Go on at normal speed", true]]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "oni-chip-btn"; b.textContent = text;
      b.addEventListener("click", () => S.holds.get(id)?.go(normal));
      buttons.appendChild(b);
    }
    wrap.append(title, buttons);
    return wrap;
  }

  function beforeRow(sourceId, row, def) {
    if (!paced()) return true;
    const kind = P.stopKind(row?.type);
    const label = def?.label || String(row?.type ?? "row");
    const rec = recFor(sourceId);
    P.noteMode(rec, pace());
    if (kind === "input" || kind === "transition") {
      rec.stops.push(label);
      if (S.skip) endSkip(`reached ${label}`);
      return kind === "transition" ? holdBefore(sourceId, label) : true;
    }
    rec.rows += 1;
    return true;
  }

  // ── skip dialogue ─────────────────────────────────────────────────────────
  function startSkip() {
    if (!PT.isActive()) return { ok: false, error: "Enter playtest mode first." };
    const run = currentRun();
    if (!run) return { ok: false, error: "No event is running on this GM client." };
    if (S.holds.has(run.sourceId)) return { ok: false, error: "The event is stopped before a transition: use Go on." };
    if (run.held) return { ok: false, error: "The event is waiting for an answer (menu, check or GM panel): nothing to skip." };
    if (S.skip) return { ok: true };
    S.skip = { sourceId: run.sourceId, at: Date.now(), poll: null };
    const rec = recFor(run.sourceId);
    P.noteMode(rec, pace());
    PT.log({ kind: "pt-d.skip", text: `Skip dialogue started in ${run.name ?? run.sourceId} (row ${run.row ?? "?"})`, source: "pt-d" });
    S.skip.poll = setInterval(() => {
      const r = runOf(S.skip?.sourceId);
      if (!r) endSkip("the event ended");
      else if (r.held > 0) endSkip("the event waits for an answer");
    }, 150);
    kick();
    redraw();
    return { ok: true };
  }

  function endSkip(why) {
    if (!S.skip) return;
    clearInterval(S.skip.poll);
    const rec = S.recs.get(S.skip.sourceId);
    S.skip = null;
    PT.log({ kind: "pt-d.skip", text: `Skip dialogue stopped: ${why}${rec?.skipped ? ` (${rec.skipped} line${rec.skipped === 1 ? "" : "s"} skipped so far)` : ""}`, source: "pt-d" });
    redrawSoon();
  }

  // ── speed ─────────────────────────────────────────────────────────────────
  function setMode(m, { quiet = false } = {}) {
    const mode = P.normalizeMode(m);
    if (mode !== "normal" && !PT.isActive()) return { ok: false, error: "Enter playtest mode first." };
    if (S.mode === mode) return { ok: true };
    S.mode = mode;
    if (!quiet) PT.log({ kind: "pt-d.pace", text: `Event speed: ${P.MODE_LABELS[mode]}`, source: "pt-d" });
    if (mode === "normal") for (const h of [...S.holds.values()]) h.go(false);
    kick();
    redraw();
    return { ok: true };
  }

  // ── Emergency End (the GM chip's End, same function) ─────────────────────
  function endHidden(id) {
    try { return ES()?.GmChip?.isEndHidden?.(id) === true; } catch { return false; }
  }
  async function emergencyEnd() {
    const run = currentRun();
    if (!run) return { ok: false, error: "No event is running on this GM client." };
    if (endHidden(run.sourceId)) return { ok: false, error: "This moment cannot be ended (the event's GM pause hides End)." };
    return PT.mutate(`Emergency End: ${run.name ?? run.sourceId} (row ${run.row ?? "?"})`, () => {
      const ok = Flow()?.abort?.(run.sourceId);
      return ok ? { ok: true } : { ok: false, error: "the event is not run by this client" };
    }, { source: "pt-d.end" });
  }

  // ── hooks the engine reads ────────────────────────────────────────────────
  Object.assign(hooks, {
    waitMs: (sourceId, ms) => (paced() ? P.scaleMs(ms, pace()) : ms),
    line: (typing) => (paced() ? P.lineTyping(typing, pace()) : typing),
    onLine: (sourceId, bubbleId) => { if (bubbleId && paced()) drive(sourceId, bubbleId); },
    clientData: (kind, data) => (paced() ? P.clientData(kind, data, pace()) : data),
    beforeRow,
  });

  // ── run records → log ─────────────────────────────────────────────────────
  Hooks.on("oniEventExecuteStart", ({ sourceId } = {}) => {
    if (!sourceId || !Flow()?.isRunningHere?.(sourceId)) return;
    S.recs.delete(String(sourceId));
    if (paced()) recFor(sourceId);
    redrawSoon();
  });
  Hooks.on("oniEventExecuteDone", ({ sourceId } = {}) => {
    const id = String(sourceId ?? "");
    S.drivers.delete(id);
    if (S.holds.has(id)) S.holds.get(id).go(false);
    if (S.skip?.sourceId === id) endSkip("the event ended");
    const rec = S.recs.get(id);
    S.recs.delete(id);
    if (rec) {
      if (runOf(id)?.aborted) rec.ended = "ended early";
      const text = P.summarize(rec);
      if (text) PT.log({ kind: "pt-d.pace", text: `Fast-forwarded ${text}`, source: "pt-d", data: { sourceId: id, rows: rec.rows, lines: rec.lines, skipped: rec.skipped, stops: rec.stops } });
    }
    redrawSoon();
  });
  Hooks.on("oniEventProgress", redrawSoon);
  PT.onModeChange(({ active }) => {
    if (active) return;
    endSkip("playtest mode is off");
    S.mode = "normal";
    for (const h of [...S.holds.values()]) h.go(false);
    redrawSoon();
  });

  // ── console boxes ─────────────────────────────────────────────────────────
  function render(el, ctx, { compact = false } = {}) {
    const draw = () => {
      const active = PT.isActive();
      const run = currentRun();
      const hold = run ? S.holds.get(run.sourceId) : null;
      el.innerHTML = "";
      const head = document.createElement("div");
      head.className = "pt-row";
      head.innerHTML = run
        ? `<span class="grow"><b>${esc(run.name ?? run.sourceId)}</b> <span class="pt-muted">row ${esc(run.row ?? "?")}${run.summary ? ` — ${esc(run.summary)}` : ""}</span></span>`
        : `<span class="grow pt-muted">No event running on this GM client.</span>`;
      el.appendChild(head);

      const speeds = document.createElement("div");
      speeds.className = "pt-actions";
      const lab = document.createElement("span"); lab.className = "pt-muted"; lab.textContent = "Speed:"; speeds.appendChild(lab);
      for (const m of P.MODES) {
        const b = document.createElement("button");
        b.type = "button"; b.className = `pt-btn${S.mode === m ? " primary" : ""}`; b.textContent = P.MODE_LABELS[m];
        b.disabled = m !== "normal" && !active;
        b.title = m === "normal" ? "Events play as authored." : "Text, waits, camera moves and fades run faster on every screen. Choices, checks, GM pauses and battles still wait.";
        b.addEventListener("click", () => { const r = setMode(m); if (!r.ok) ui.notifications?.warn?.(`Playtest: ${r.error}`); });
        speeds.appendChild(b);
      }
      el.appendChild(speeds);

      const acts = document.createElement("div");
      acts.className = "pt-actions";
      const skip = document.createElement("button");
      skip.type = "button"; skip.className = `pt-btn${S.skip ? " primary" : ""}`;
      skip.textContent = S.skip ? "Skipping dialogue…" : "Skip dialogue";
      skip.title = "Instant text, moving on by itself, until the next choice, check, GM pause, battle or scene change.";
      skip.disabled = !active || !run || !!S.skip;
      skip.addEventListener("click", () => { const r = startSkip(); if (!r.ok) ui.notifications?.warn?.(`Playtest: ${r.error}`); });
      acts.appendChild(skip);
      const end = document.createElement("button");
      end.type = "button"; end.className = "pt-btn danger"; end.textContent = "Emergency End";
      end.title = "The GM chip's End: stops the event now, for everyone. The event stays available (it has not run).";
      const hidden = run ? endHidden(run.sourceId) : false;
      end.disabled = !active || !run || hidden || PT.status().busy;
      if (hidden) end.title = "End is hidden at this GM pause (a moment with no way back).";
      end.addEventListener("click", async () => {
        end.disabled = true;
        const r = await emergencyEnd();
        if (!r.ok) ui.notifications?.warn?.(`Playtest: Emergency End — ${r.error?.message ?? r.error ?? r.reason}`);
        draw();
      });
      acts.appendChild(end);
      el.appendChild(acts);

      if (hold) {
        const box = document.createElement("div");
        box.className = "pt-row";
        box.innerHTML = `<span class="grow pt-warn">Stopped before <b>${esc(hold.label)}</b>.</span>`;
        for (const [text, normal] of [["Go on", false], ["Go on at normal speed", true]]) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "pt-btn primary"; b.textContent = text;
          b.addEventListener("click", () => hold.go(normal));
          box.appendChild(b);
        }
        el.appendChild(box);
      }
      if (!compact) {
        const note = document.createElement("div");
        note.className = "pt-muted";
        note.textContent = active
          ? "The event's own logic always runs. Players see the same speed. Choices, checks, GM pauses and menus wait as always; battles and scene changes stop for you. Skipped and fast-forwarded events are listed in Recent changes."
          : "Enter playtest mode to fast-forward or skip.";
        el.appendChild(note);
      }
    };
    draw();
    S.views.add(draw);
    return () => S.views.delete(draw);
  }

  const offs = [
    PT.registerSection({ id: "pt-d.events", tab: "events", title: "Fast-forward", order: 10, render: (el, ctx) => render(el, ctx) }),
    PT.registerHomeWidget({ id: "pt-d.event", title: "Event speed", order: 20, render: (el, ctx) => render(el, ctx, { compact: true }) }),
  ];

  return {
    setMode, startSkip, endSkip, emergencyEnd,
    state: () => ({ mode: S.mode, skip: S.skip ? { sourceId: S.skip.sourceId } : null, holds: [...S.holds].map(([id, h]) => ({ sourceId: id, label: h.label })), recs: [...S.recs.values()] }),
    go: (sourceId, normal = false) => S.holds.get(String(sourceId))?.go(normal),
    uninstall: () => offs.forEach((f) => f()),
  };
}
