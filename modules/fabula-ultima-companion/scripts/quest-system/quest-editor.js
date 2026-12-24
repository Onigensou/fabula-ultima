// ============================================================================
// Quest system — GM editor (the manual path; Forien's Quest Log sheet, made to
// drive FU.Quests). GM only. Open: Journal → "Edit (GM)" / "New quest", or
// FU.QuestEditor.open(id).
//
// It is a floating window over the game, not part of the Party Menu, so the
// Items / Actors sidebars stay reachable for drag and drop:
//   an Item  onto Rewards     adds it as a reward (the same item again: +1)
//   an Item  onto Objectives  adds a bag-count task the game ticks by itself
//   an Actor onto the face    sets who gave the quest
// Everything else: click text to edit it (Enter saves, Esc cancels); the box
// cycles open → done → failed; − / + counters; the eye hides from players
// (they see ? ? ? / ???); ⋮⋮ drags to reorder. Undo: the button or Ctrl+Z.
// Every change is an FU.Quests call, the same ones scripts use.
// ============================================================================

import { QUESTS, esc, kindOf, faceHtml, rewardView, stampText, STATUS_LABEL, qplay, QSND } from "./quest-ui.js";

const ID = "fu-quest-editor";
const OPEN = new Set(["active", "ready"]);
const CLOSED = new Set(["done", "failed", "missed"]);

const E = {
  el: null, sel: null, tab: "details", edit: null, msg: "", delArm: null, resetArm: null,
  undo: [], pos: null, dragObj: null, pendingRender: false,
};

// ── helpers ────────────────────────────────────────────────────────────────
const Q = () => QUESTS();
const cur = () => (E.sel ? Q()?.get?.(E.sel, { gm: true }) : null);
const recOf = (id) => Q()?.state?.().quests?.[id] ?? null;
const clone = (o) => (o == null ? null : JSON.parse(JSON.stringify(o)));

/** Run one FU.Quests change with an undo step taken first. */
async function act(id, fn, { undoable = true } = {}) {
  if (undoable && id) {
    E.undo.push({ id, rec: clone(recOf(id)) });
    if (E.undo.length > 60) E.undo.shift();
  }
  const r = await fn();
  if (r?.ok === false) { E.msg = r.reason ?? "refused"; render(); }
  else if (E.msg) { E.msg = ""; }
  return r;
}
async function undo() {
  const u = E.undo.pop();
  if (!u) return;
  await Q().restore(u.id, u.rec);
  if (u.rec) E.sel = u.id;
  E.msg = "Undone.";
  qplay(QSND.back, 0.4);
  render();
}

function ed(key, val, ph, cls = "") {
  if (E.edit === key) return `<input class="qe-inl ${cls}" data-inl="${esc(key)}" value="${esc(val ?? "")}" placeholder="${esc(ph ?? "")}">`;
  return `<span class="qe-edt ${cls} ${val ? "" : "ph"}" data-ed="${esc(key)}" title="Click to edit">${esc(val || ph || "")}</span><i class="fas fa-pen qe-pen" data-ed="${esc(key)}" title="Edit"></i>`;
}
const ic2 = (a, k, off, ico, tip) => `<button type="button" class="qe-ic ${off ? "off" : ""}" data-gm="${a}" data-k="${esc(k)}" title="${esc(tip)}"><i class="fas ${ico}"></i></button>`;
const btn = (a, ico, t, cls = "") => `<button type="button" class="qe-btn ${cls}" data-gm="${a}"><i class="fas ${ico}"></i> ${t}</button>`;

// ── list ───────────────────────────────────────────────────────────────────
function listHtml() {
  const all = Q()?.list?.({ gm: true }) ?? [];
  const given = new Set(all.map((q) => q.id));
  const notGiven = [...(Q()?.defs?.values?.() ?? [])].filter((d) => !given.has(d.id));
  const groups = [
    ["Hidden from players", all.filter((q) => !q.shown && !CLOSED.has(q.status)), "#9c8463"],
    [kindOf("main").plural, all.filter((q) => q.shown && q.kind === "main" && OPEN.has(q.status)), kindOf("main").c],
    [kindOf("side").plural, all.filter((q) => q.shown && q.kind !== "main" && OPEN.has(q.status)), kindOf("side").c],
    ["Heard", all.filter((q) => q.shown && q.status === "heard"), "#b49a6e"],
    ["Done / failed", all.filter((q) => CLOSED.has(q.status)), "#b49a6e"],
  ];
  const row = (q) => `<div class="qe-row ${E.sel === q.id ? "cur" : ""} ${CLOSED.has(q.status) ? "done" : ""} ${q.shown ? "" : "gmh"}" data-pick="${esc(q.id)}">
      ${faceHtml(q, { badge: q.status === "ready" ? '<span class="qj-bdg"><i class="fas fa-reply"></i></span>' : "" })}
      <span class="qe-nm">${esc(q.title)}<small>${esc(q.giver?.name ?? kindOf(q.kind).label)} · ${esc(STATUS_LABEL[q.status] ?? q.status)}</small></span></div>`;
  const html = groups.map(([h, arr, c]) => (arr.length ? `<div class="qe-grp" style="--kc:${c}"><span class="qe-dot"></span><span class="qe-lab">${esc(h)}</span></div>${arr.map(row).join("")}` : "")).join("");
  const ng = notGiven.length ? `<div class="qe-grp" style="--kc:#7a7971"><span class="qe-dot"></span><span class="qe-lab">Not given yet (quests.json)</span></div>${notGiven.map((d) => `<div class="qe-row ng ${E.sel === d.id ? "cur" : ""}" data-pick="${esc(d.id)}">${faceHtml({ kind: d.kind, giver: d.giver })}<span class="qe-nm">${esc(d.title)}<small>${esc(d.id)}</small></span></div>`).join("")}` : "";
  return `<div class="qe-lhead"><span class="qe-lab">Quests</span><span style="flex:1"></span>${btn("newq", "fa-plus", "New quest", "sm")}</div>${html || ""}${ng}${!html && !ng ? '<p class="qe-sub">No quests yet. Press New quest, or give one from a script.</p>' : ""}`;
}

// ── sheet ──────────────────────────────────────────────────────────────────
function notGivenSheet(def) {
  return `<div class="qe-eh">${faceHtml({ kind: def.kind, giver: def.giver })}<div style="flex:1"><div class="qe-kl" style="--kd:${kindOf(def.kind).d}">${esc(kindOf(def.kind).label)} · not given yet</div><h2>${esc(def.title)}</h2><div class="qe-sub">${esc(def.giver?.name ?? "")} · ${esc(def.id)}</div></div></div>
    <p class="qe-sub">This quest is in the content file, but this party hasn't got it. Scripts and event rows normally give it. As a GM override:</p>
    <div class="qe-stbar">${btn("give", "fa-scroll", "Give it now")}${btn("offer", "fa-ear-listen", "Put it in Heard")}</div>
    <div class="qe-lab" style="margin-top:14px">Objectives</div><ul class="qe-steps">${def.objectives.map((o) => `<li><span class="qe-tx">${esc(o.text)}${o.count ? ` (×${o.count})` : ""}${o.hidden ? ' <span class="qe-tag">hidden</span>' : ""}</span></li>`).join("")}</ul>`;
}

function sheet() {
  if (!E.sel) return `<p class="qe-sub" style="padding:20px">Pick a quest, or press New quest.</p>`;
  const q = cur();
  if (!q) {
    const def = Q()?.defs?.get?.(E.sel);
    return def ? notGivenSheet(def) : `<p class="qe-sub" style="padding:20px">That quest is gone.</p>`;
  }
  const k = kindOf(q.kind);
  const st = `<div class="qe-stbar"><span class="qe-pill st-${q.shown ? q.status : "hidden"}">${q.shown ? esc(STATUS_LABEL[q.status]) : "Not shown to players"}</span>`
    + (q.shown ? btn("hide", "fa-eye-slash", "Hide from players") : btn("show", "fa-eye", "Show to players"))
    + (q.status === "heard" ? btn("give", "fa-scroll", "Take it on") : "")
    + (CLOSED.has(q.status) ? btn("reopen", "fa-play", "Reopen") : btn("complete", "fa-circle-check", "Complete") + btn("fail", "fa-circle-xmark", "Fail"))
    + (q.status === "done" && !q.paid ? btn("pay", "fa-coins", "Hand out rewards") : "")
    + `</div>`;
  const tabs = [["details", "Details"], ["notes", "Notes"], ["manage", "Manage"]].map(([t, l]) => `<span class="qe-tab ${E.tab === t ? "on" : ""}" data-etab="${t}">${l}</span>`).join("");
  let body = "";
  if (E.tab === "details") body = details(q);
  else if (E.tab === "notes") body = `<div class="qe-lab">Our notes (the players write these)</div><textarea class="qe-note" data-note="party" placeholder="Empty so far">${esc(q.notes.party)}</textarea>
    <div class="qe-lab" style="margin-top:14px;color:#8b0000">GM notes (players never see these)</div><textarea class="qe-note" data-note="gm" style="min-height:150px" placeholder="Prep, branches, what to improvise…">${esc(q.notes.gm)}</textarea>`;
  else body = manage(q);
  const log = (Q()?.state?.().log ?? []).filter((l) => l.id === q.id).slice(-3).map((l) => l.text).join(" · ");
  return `<div class="qe-eh"><div class="qe-gface" data-drop="giver" title="Drag an Actor here from the sidebar to set who gave it">${faceHtml(q)}</div>
    <div style="flex:1;min-width:0"><div class="qe-kl" style="--kd:${k.d}">${esc(k.label)}${q.forked ? ' <span class="qe-tag" title="Edited here: this save keeps its own copy of the quest text">edited</span>' : ""}</div>
    <h2>${ed("title", q.title, "Quest title", "big")}</h2>
    <div class="qe-sub">${q.giver ? `${ed("giver", q.giver.name, "Who gave it")}` : `${ed("giver", "", "Who gave it")}`} <span class="qe-hintx">· or drop an Actor on the face</span></div></div></div>
    ${st}${E.msg ? `<div class="qe-msg"><i class="fas fa-circle-info"></i> ${esc(E.msg)}</div>` : ""}
    <div class="qe-tabs">${tabs}</div>${body}
    ${log ? `<div class="qe-sub" style="margin-top:12px"><i class="fas fa-clock-rotate-left"></i> ${esc(log)}</div>` : ""}`;
}

function details(q) {
  const steps = q.objectives.map((o, i) => {
    const cls = o.state === "failed" ? "no" : o.state === "done" ? "ok" : o.current ? "now" : "";
    const auto = o.auto ? ` <span class="qe-tag" title="The game ticks this by itself">${o.auto.type === "item" ? `<i class="fas fa-bag-shopping"></i> bag: ${esc(o.auto.item)}` : esc(o.auto.type)}</span>` : "";
    return `<li class="${cls} ${o.hidden ? "hidrow" : ""}" data-drop="step" data-k="${i}">
      <span class="qe-hdl" draggable="true" data-dragobj="${esc(o.id)}" title="Drag to reorder"><i class="fas fa-grip-vertical"></i></span>
      <button type="button" class="qe-bx" data-gm="cycle" data-k="${esc(o.id)}" title="Click: open → done → failed → open">${o.state === "failed" ? '<i class="fas fa-xmark"></i>' : o.state === "done" ? '<i class="fas fa-check"></i>' : ""}</button>
      <span class="qe-tx">${ed(`step:${o.id}`, o.text + (o.need ? ` /${o.need}` : ""), "Objective text")}${o.optional ? ' <span class="qe-tag">optional</span>' : ""}${auto}</span>
      ${o.need ? `<span class="qe-ctr"><button type="button" data-gm="minus" data-k="${esc(o.id)}" title="−1">−</button><b>${o.count} / ${o.need}</b><button type="button" data-gm="plus" data-k="${esc(o.id)}" title="+1">+</button></span>` : ""}
      ${ic2("hidstep", o.id, o.hidden, o.hidden ? "fa-eye-slash" : "fa-eye", o.hidden ? "Hidden: players see ? ? ?. Click to reveal" : "Visible. Click to hide")}${ic2("optstep", o.id, !o.optional, "fa-circle-half-stroke", o.optional ? "Optional. Click to make it required" : "Required. Click to make it optional")}${ic2("delstep", o.id, false, "fa-trash", "Delete objective")}</li>`;
  }).join("");
  const add = E.edit === "newstep" ? `<li><span class="qe-hdl"></span><span class="qe-bx"></span><span class="qe-tx"><input class="qe-inl" data-inl="newstep" placeholder="New objective. Enter adds the next one. End with /5 for a counter"></span></li>` : "";
  const def = q.def;
  const rws = def.rewards.map((r) => {
    const hid = q.rewards.find((x) => x.id === r.id)?.hidden;
    let m;
    if (r.type === "zenit") m = `<span class="qe-zn">${rewardView(r).icon}${E.edit === `z:${r.id}` ? `<input class="qe-inl num" type="number" min="0" step="10" data-inl="z:${esc(r.id)}" value="${r.amount}">` : `<span class="qe-edt" data-ed="z:${esc(r.id)}" title="Click to type an amount">${r.amount}</span>`} z</span><span class="qe-ctr"><button type="button" data-gm="zminus" data-k="${esc(r.id)}">−50</button><button type="button" data-gm="zplus" data-k="${esc(r.id)}">+50</button></span>`;
    else if (r.type === "item") m = `${rewardView(r).icon}<span>${esc(r.item)}</span><span class="qe-ctr"><button type="button" data-gm="qminus" data-k="${esc(r.id)}">−</button><b>×${r.qty}</b><button type="button" data-gm="qplus" data-k="${esc(r.id)}">+</button></span>`;
    else if (r.type === "text") m = `<i class="fas fa-handshake qj-unk"></i><span class="qe-tx">${ed(`rt:${r.id}`, r.text, 'Custom reward, e.g. "Mary owes you one"')}</span>`;
    else m = `${rewardView(r).icon}<span>${esc(rewardView(r).label)}</span>`;
    return `<li class="${hid ? "hidrow" : ""}">${m}<span style="flex:1"></span>${ic2("hidrw", r.id, hid, hid ? "fa-eye-slash" : "fa-eye", hid ? "Hidden: players see ???. Click to reveal" : "Visible. Click to hide")}${ic2("delrw", r.id, false, "fa-trash", "Remove reward")}</li>`;
  }).join("");
  const allHid = def.rewards.length && q.rewards.every((r) => r.hidden);
  return `<div class="qe-fgrid">
      <span><i class="fas fa-quote-left"></i> They said</span><div>${ed("said", def.said, "What they said when they asked (optional)")}</div>
      <span><i class="fas fa-location-dot"></i> Where</span><div>${ed("where", def.where, "Where to find them, as they told you")}</div>
      <span><i class="fas fa-lightbulb"></i> Hint</span><div>${ed("hint", def.hint, "Optional hint")}${def.hint ? " " + ic2("hidhint", "", !q.hintShown, q.hintShown ? "fa-eye" : "fa-eye-slash", q.hintShown ? "Players see it. Click to hide" : "Hidden from players. Click to reveal") : ""}</div>
      <span><i class="fas fa-reply"></i> Report</span><div>${ed("report", def.report, def.giver?.name ? `Report back to ${def.giver.name}` : "What to do once every task is done")}</div>
    </div>
    <div class="qe-sech"><span class="qe-lab">Objectives</span><span class="qe-sub">box: open → done → failed · ⋮⋮ reorder · drop an Item for a bag-count task</span><span style="flex:1"></span>${btn("addstep", "fa-plus", "Objective", "sm")}</div>
    <ul class="qe-steps" data-drop="steps">${steps}${add}${q.objectives.length || add ? "" : '<li class="qe-sub" style="border:0">No objectives yet. Drop an Item here, or press + Objective.</li>'}</ul>
    <div class="qe-sech"><span class="qe-lab">Rewards</span><span style="flex:1"></span>${def.rewards.length ? btn(allHid ? "showrw" : "hiderw", allHid ? "fa-eye" : "fa-eye-slash", allHid ? "Show all" : "Hide all", "sm") : ""}${def.rewards.some((r) => r.type === "zenit") ? "" : btn("addz", "fa-coins", "Zenit", "sm")}${btn("addtext", "fa-plus", "Custom", "sm")}</div>
    <ul class="qe-rwed" data-drop="reward">${rws}<li class="qe-dz" data-drop="reward"><i class="fas fa-hand-holding-hand"></i> Drag an Item here from the sidebar, a compendium or a sheet to add it as a reward</li></ul>`;
}

function manage(q) {
  const kinds = Object.entries(Q()?.kinds?.() ?? {});
  const all = Q()?.list?.({ gm: true }) ?? [];
  const others = [...new Map([...all.map((x) => [x.id, x.title]), ...[...(Q()?.defs?.values?.() ?? [])].map((d) => [d.id, d.title])]).entries()].filter(([id]) => id !== q.id);
  const pcs = (game.actors?.contents ?? []).filter((a) => a.hasPlayerOwner && a.type === "character");
  const lim = q.limit;
  return `<div class="qe-fgrid">
      <span>Kind</span><div>${kinds.map(([id, k]) => `<button type="button" class="qe-btn sm ${q.kind === id ? "on" : ""}" data-gm="kind" data-v="${esc(id)}">${esc(k.label)}</button>`).join(" ")}</div>
      <span>Finishes</span><div><select class="qe-sel" data-sel="completeBy"><option value="report" ${q.def.completeBy !== "auto" ? "selected" : ""}>When the party reports back (Complete)</option><option value="auto" ${q.def.completeBy === "auto" ? "selected" : ""}>By itself, once every task is done</option></select></div>
      <span>Follow-up</span><div><select class="qe-sel" data-sel="next"><option value="">None</option>${others.map(([id, t]) => `<option value="${esc(id)}" ${q.next === id ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      <span>Shown to</span><div><select class="qe-sel" data-sel="audience"><option value="">The whole party</option>${pcs.map((a) => `<option value="${a.id}" ${q.audience === a.id ? "selected" : ""}>${esc(a.name)} only</option>`).join("")}</select></div>
      <span>Time limit</span><div class="qe-lim">${lim ? `Missed after Day <input class="qe-inl num" type="number" min="1" data-lim="day" value="${lim.day}"> <select class="qe-sel" data-lim="period">${["morning", "afternoon", "evening", "night"].map((p) => `<option value="${p}" ${lim.period === p ? "selected" : ""}>${p}</option>`).join("")}</select> ${btn("nolimit", "fa-xmark", "No limit", "sm")}` : `None ${btn("addlimit", "fa-hourglass-half", "Add a limit", "sm")}`}</div>
    </div>
    <div class="qe-sech"><span class="qe-lab">For quests.json</span><span class="qe-sub">a quest made at the table can move into the content file</span><span style="flex:1"></span>${btn("copyjson", "fa-copy", "Copy as JSON", "sm")}</div>
    <pre class="qe-json">${esc(Q()?.toJSON?.(q.id) ?? "")}</pre>
    <div class="qe-sech">${btn("reset", "fa-rotate-left", E.resetArm === q.id ? "Click again to reset" : "Reset progress", "sm")}${btn("delq", "fa-trash", E.delArm === q.id ? "Click again to delete" : (Q()?.defs?.has?.(q.id) ? "Remove from this save" : "Delete quest"), "sm rd")}</div>`;
}

// ── window ─────────────────────────────────────────────────────────────────
function render() {
  if (!E.el) return;
  // Don't pull an open text box out from under the GM; draw once it closes.
  const active = document.activeElement;
  if (active && E.el.contains(active) && active.matches("textarea.qe-note")) { E.pendingRender = true; return; }
  const lscroll = E.el.querySelector(".qe-list")?.scrollTop ?? 0;
  const sscroll = E.el.querySelector(".qe-sheet")?.scrollTop ?? 0;
  E.el.querySelector(".qe-body").innerHTML = `<div class="qe-list">${listHtml()}</div><div class="qe-sheet">${sheet()}</div>`;
  E.el.querySelector(".qe-list").scrollTop = lscroll;
  E.el.querySelector(".qe-sheet").scrollTop = sscroll;
  E.el.querySelector("[data-gm=undo]").disabled = !E.undo.length;
  const inp = E.el.querySelector(".qe-inl[data-inl]");
  if (inp && document.activeElement !== inp) { inp.focus(); if (inp.select && inp.type !== "number") inp.setSelectionRange(inp.value.length, inp.value.length); }
  E.pendingRender = false;
}

function build() {
  const el = document.createElement("div");
  el.id = ID;
  el.innerHTML = `<header class="qe-head"><i class="fas fa-scroll"></i><span>Quest Log · GM</span><span class="qe-sub" style="margin-left:10px">Scripts usually make these changes. This is the manual path.</span><span style="flex:1"></span>
    <button type="button" class="qe-btn sm" data-gm="undo" title="Undo (Ctrl+Z)"><i class="fas fa-rotate-left"></i> Undo</button><a class="qe-x" data-gm="close" title="Close"><i class="fas fa-xmark"></i></a></header>
    <div class="qe-body"></div>`;
  document.body.appendChild(el);
  if (E.pos) { el.style.left = `${E.pos.x}px`; el.style.top = `${E.pos.y}px`; }
  wire(el);
  E.el = el;
}

function close() {
  E.el?.remove(); E.el = null; E.edit = null;
}

async function open(id = null, { create = false } = {}) {
  if (!game.user?.isGM) return;
  if (!Q()?.enabled) { ui.notifications?.warn("The quest log is off in this game."); return; }
  ensureCss();
  if (!E.el) build();
  if (create) await newQuest();
  else if (id) { E.sel = id; E.tab = "details"; }
  render();
}

async function newQuest() {
  const r = await act(null, () => Q().create({ title: "New quest", kind: "side", objectives: [] }, { shown: false }), { undoable: false });
  if (r?.ok && r.id) { E.undo.push({ id: r.id, rec: null }); E.sel = r.id; E.tab = "details"; E.edit = "title"; }
}

// ── events ─────────────────────────────────────────────────────────────────
function wire(el) {
  // drag the window by its header
  el.querySelector(".qe-head").addEventListener("pointerdown", (ev) => {
    if (ev.target.closest("button, a")) return;
    const r = el.getBoundingClientRect(); const dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    const move = (e) => { E.pos = { x: Math.max(0, e.clientX - dx), y: Math.max(0, e.clientY - dy) }; el.style.left = `${E.pos.x}px`; el.style.top = `${E.pos.y}px`; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
  el.addEventListener("click", onClick);
  el.addEventListener("keydown", onKey);
  el.addEventListener("focusout", onFocusOut);
  el.addEventListener("change", onChange);
  el.addEventListener("dragstart", onDragStart);
  el.addEventListener("dragover", onDragOver);
  el.addEventListener("dragleave", (ev) => ev.target.closest?.("[data-drop]")?.classList.remove("qe-over"));
  el.addEventListener("drop", onDrop);
}

async function onClick(ev) {
  const t = ev.target;
  // A text box still open elsewhere is saved before the click does anything.
  const pending = E.el?.querySelector(".qe-inl[data-inl]:not([data-done])");
  if (pending && !pending.contains(t)) { pending.dataset.done = "1"; await commitInline(pending); }
  const pick = t.closest("[data-pick]");
  if (pick) { E.sel = pick.dataset.pick; E.edit = null; E.msg = ""; E.delArm = E.resetArm = null; qplay(QSND.move, 0.35); return render(); }
  const tab = t.closest("[data-etab]");
  if (tab) { E.tab = tab.dataset.etab; E.edit = null; return render(); }
  const edk = t.closest("[data-ed]");
  if (edk) { E.edit = edk.dataset.ed; return render(); }
  const b = t.closest("[data-gm]");
  if (!b) return;
  const a = b.dataset.gm, k = b.dataset.k, id = E.sel, q = cur();
  const F = Q();
  switch (a) {
    case "close": return close();
    case "undo": return undo();
    case "newq": await newQuest(); return render();
    case "give": await act(id, () => F.give(id)); break;
    case "offer": await act(id, () => F.offer(id)); break;
    case "show": await act(id, () => F.show(id)); break;
    case "hide": await act(id, () => F.hide(id)); break;
    case "complete": await act(id, () => F.complete(id)); qplay(QSND.done, 0.4); break;
    case "fail": await act(id, () => F.fail(id)); break;
    case "reopen": await act(id, () => F.reopen(id)); break;
    case "pay": await act(id, () => F.payRewards(id)); break;
    case "cycle": {
      const o = q?.objectives.find((x) => x.id === k); if (!o) return;
      const next = o.state === "open" ? "completeObjective" : o.state === "done" ? "failObjective" : "reopenObjective";
      await act(id, () => F.op({ op: next, id, obj: k, force: true }));
      if (next === "completeObjective") qplay(QSND.tick, 0.4);
      break;
    }
    case "minus": case "plus": {
      const o = q?.objectives.find((x) => x.id === k); if (!o) return;
      await act(id, () => F.op({ op: "setCount", id, obj: k, n: o.count + (a === "plus" ? 1 : -1), force: true }));
      break;
    }
    case "hidstep": { const o = q?.objectives.find((x) => x.id === k); await act(id, () => (o?.hidden ? F.reveal(id, k) : F.hideObjective(id, k))); break; }
    case "optstep": { const o = q?.objectives.find((x) => x.id === k); await act(id, () => F.editObjective(id, k, { optional: !o?.optional })); break; }
    case "delstep": await act(id, () => F.removeObjective(id, k)); break;
    case "addstep": E.edit = "newstep"; return render();
    case "hidrw": { const r = q?.rewards.find((x) => x.id === k); await act(id, () => (r?.hidden ? F.revealReward(id, k) : F.hideReward(id, k))); break; }
    case "delrw": await act(id, () => F.removeReward(id, k)); break;
    case "hiderw": await act(id, () => F.hideReward(id, "*")); break;
    case "showrw": await act(id, () => F.revealReward(id, "*")); break;
    case "hidhint": await act(id, () => (q?.hintShown ? F.hideHint(id) : F.revealHint(id))); break;
    case "zminus": case "zplus": {
      const r = q?.def.rewards.find((x) => x.id === k); if (!r) return;
      await act(id, () => F.setReward(id, k, { amount: Math.max(0, r.amount + (a === "zplus" ? 50 : -50)) })); break;
    }
    case "qminus": case "qplus": {
      const r = q?.def.rewards.find((x) => x.id === k); if (!r) return;
      if (a === "qminus" && r.qty <= 1) return;
      await act(id, () => F.setReward(id, k, { qty: r.qty + (a === "qplus" ? 1 : -1) })); break;
    }
    case "addz": { const r = await act(id, () => F.addReward(id, { type: "zenit", amount: 100 })); if (r?.reward) E.edit = `z:${r.reward}`; break; }
    case "addtext": { const r = await act(id, () => F.addReward(id, { type: "text", text: "" })); if (r?.reward) E.edit = `rt:${r.reward}`; break; }
    case "kind": await act(id, () => F.edit(id, { kind: b.dataset.v })); break;
    case "addlimit": { const t0 = globalThis.FU?.Time?.context?.() ?? { day: 1 }; await act(id, () => F.edit(id, { limit: { day: (t0.day ?? 1) + 3, period: "night" } })); break; }
    case "nolimit": await act(id, () => F.edit(id, { limit: null })); break;
    case "copyjson": {
      const json = F.toJSON(id) ?? "";
      try { await navigator.clipboard.writeText(json); E.msg = "Copied. Paste it into the world's content/quests.json."; } catch { E.msg = "Copy failed: select the text below and copy it by hand."; }
      break;
    }
    case "reset":
      if (E.resetArm !== id) { E.resetArm = id; return render(); }
      E.resetArm = null; await act(id, () => F.reset(id)); break;
    case "delq":
      if (E.delArm !== id) { E.delArm = id; return render(); }
      E.delArm = null; await act(id, () => F.remove(id)); if (!F.defs.has(id)) E.sel = null; break;
    default: return;
  }
  render();
}

async function commitInline(input) {
  const key = input.dataset.inl;
  const val = input.value;
  const id = E.sel, F = Q();
  E.edit = null;
  if (!id) return render();
  if (key === "title") await act(id, () => F.edit(id, { title: val }));
  else if (["said", "where", "hint", "report"].includes(key)) await act(id, () => F.edit(id, { [key]: val }));
  else if (key === "giver") { const g = cur()?.def?.giver ?? {}; await act(id, () => F.edit(id, { giver: val.trim() ? { ...g, name: val.trim() } : null })); }
  else if (key.startsWith("step:")) {
    const p = F.parseObjectiveText(val);
    await act(id, () => F.editObjective(id, key.slice(5), { text: p.text, count: p.count ?? 0 }));
  } else if (key === "newstep") {
    if (val.trim()) {
      const p = F.parseObjectiveText(val);
      await act(id, () => F.addObjective(id, p));
      E.edit = "newstep"; // stays open for the next one
    }
  } else if (key.startsWith("z:")) await act(id, () => F.setReward(id, key.slice(2), { amount: Number(val) || 0 }));
  else if (key.startsWith("rt:")) await act(id, () => F.setReward(id, key.slice(3), { text: val }));
  render();
}

function onKey(ev) {
  const t = ev.target;
  if (t.matches?.(".qe-inl[data-inl]")) {
    if (ev.key === "Enter") { ev.preventDefault(); t.dataset.done = "1"; commitInline(t); }
    else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); t.dataset.done = "1"; E.edit = null; render(); }
    ev.stopPropagation();
    return;
  }
  if (t.matches?.("textarea, input, select")) { ev.stopPropagation(); return; }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.stopPropagation(); undo(); }
  else if (ev.key === "Escape") { ev.stopPropagation(); close(); }
}

function onFocusOut(ev) {
  const t = ev.target;
  if (t.matches?.(".qe-inl[data-inl]") && !t.dataset.done) {
    // Leaving the box saves it (unless it was already removed by a re-render).
    setTimeout(() => { if (t.isConnected && !t.dataset.done) { t.dataset.done = "1"; commitInline(t); } }, 0);
  }
  if (t.matches?.("textarea.qe-note")) {
    const which = t.dataset.note, q = cur();
    if (q && (q.notes[which] ?? "") !== t.value) act(E.sel, () => Q().setNotes(E.sel, t.value, which));
    if (E.pendingRender) setTimeout(render, 0);
  }
}

async function onChange(ev) {
  const t = ev.target, id = E.sel, F = Q();
  if (!id) return;
  if (t.dataset.sel) { await act(id, () => F.edit(id, { [t.dataset.sel]: t.value })); return render(); }
  if (t.dataset.lim) {
    const lim = { ...(cur()?.limit ?? { day: 1, period: "night" }) };
    lim[t.dataset.lim] = t.dataset.lim === "day" ? Number(t.value) || 1 : t.value;
    await act(id, () => F.edit(id, { limit: lim }));
    return render();
  }
}

// reorder objectives (inside the window)
function onDragStart(ev) {
  const h = ev.target.closest?.("[data-dragobj]");
  if (!h) return;
  E.dragObj = h.dataset.dragobj;
  ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "fuQuestObjective", obj: E.dragObj }));
  ev.dataTransfer.effectAllowed = "move";
}
function onDragOver(ev) {
  const z = ev.target.closest?.("[data-drop]");
  if (!z) return;
  ev.preventDefault();
  E.el.querySelectorAll(".qe-over").forEach((x) => x !== z && x.classList.remove("qe-over"));
  z.classList.add("qe-over");
}
async function onDrop(ev) {
  const z = ev.target.closest?.("[data-drop]");
  if (!z) return;
  ev.preventDefault();
  z.classList.remove("qe-over");
  const id = E.sel, F = Q(), q = cur();
  if (!id || !q) return;
  let data = null;
  try { data = TextEditor.getDragEventData(ev); } catch { /* not JSON */ }
  if (!data) return;
  // reorder
  if (data.type === "fuQuestObjective") {
    const to = z.dataset.drop === "step" ? Number(z.dataset.k) : q.objectives.length - 1;
    if (data.obj) await act(id, () => F.moveObjective(id, data.obj, to));
    E.dragObj = null;
    return render();
  }
  const doc = data.uuid ? await fromUuid(data.uuid).catch(() => null) : null;
  const where = z.dataset.drop;
  if (data.type === "Actor" && where === "giver" && doc) {
    await act(id, () => F.edit(id, { giver: { name: doc.name, img: doc.img && !/mystery-man/.test(doc.img) ? doc.img : doc.prototypeToken?.texture?.src ?? "", actor: doc.id } }));
    qplay(QSND.ok, 0.4);
    return render();
  }
  if (data.type === "Item" && doc) {
    // Keep the uuid only for a world item (it resolves at hand-out time); a
    // compendium or sheet copy is found again by name.
    const world = !doc.parent && !doc.pack;
    const ref = { item: doc.name, img: doc.img, ...(world ? { uuid: doc.uuid } : {}) };
    if (where === "reward") await act(id, () => F.addReward(id, { type: "item", qty: 1, ...ref }));
    else if (where === "steps" || where === "step") await act(id, () => F.addObjective(id, { text: `Get ${doc.name}`, auto: { type: "item", item: doc.name } }));
    else return;
    qplay(QSND.ok, 0.4);
    return render();
  }
  E.msg = where === "giver" ? "Drop an Actor from the Actors sidebar here." : "Drop an Item here (Items sidebar, a compendium or a character sheet).";
  render();
}

Hooks.on("fuQuestsChanged", () => { if (E.el) render(); });

// ── styles ─────────────────────────────────────────────────────────────────
function ensureCss() {
  if (document.getElementById(`${ID}-style`)) return;
  const s = document.createElement("style");
  s.id = `${ID}-style`;
  s.textContent = `
#${ID} { position: fixed; left: calc(50% - 560px); top: 60px; width: 1120px; height: min(820px, calc(100vh - 90px)); z-index: 10020; display: flex; flex-direction: column;
  color: #3b2a19; font-family: "Signika", sans-serif; border-radius: 14px; overflow: hidden;
  background: linear-gradient(180deg, #fbf3e0, #efe0bf); border: 2px solid #6f5a46; box-shadow: 0 0 0 2px rgba(202,164,77,.55), 0 18px 48px rgba(0,0,0,.5); }
#${ID} .qe-head { display: flex; align-items: center; gap: 8px; padding: 9px 14px; cursor: move; background: linear-gradient(180deg, #5b3a1e, #3e2712); color: #ffe2a0; font-weight: 700; font-size: 16px; }
#${ID} .qe-head .qe-sub { color: #e6d6b2; }
#${ID} .qe-x { color: #ffe2a0; font-size: 18px; padding: 0 4px; cursor: pointer; }
#${ID} .qe-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 330px minmax(0, 1fr); }
#${ID} .qe-list { overflow-y: auto; padding: 12px 10px 12px 14px; border-right: 1px solid rgba(111,90,70,.35); background: rgba(255,255,255,.18); }
#${ID} .qe-sheet { overflow-y: auto; padding: 16px 22px 22px; }
#${ID} .qe-lab { color: #704a1d; font-size: 12.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
#${ID} .qe-sub { color: #704a1d; font-size: 12.5px; }
#${ID} .qe-hintx { font-size: 12px; color: rgba(59,42,25,.45); }
#${ID} .qe-lhead { display: flex; align-items: center; margin-bottom: 4px; }
#${ID} .qe-grp { margin: 12px 0 4px; display: flex; align-items: center; gap: 8px; }
#${ID} .qe-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--kc); }
#${ID} .qe-row { display: flex; align-items: center; gap: 9px; padding: 5px 8px; border-radius: 9px; cursor: pointer; }
#${ID} .qe-row:hover { background: rgba(255,255,255,.35); }
#${ID} .qe-row.cur { background: rgba(255,255,255,.65); box-shadow: inset 0 0 0 1px rgba(111,90,70,.45); }
#${ID} .qe-row.done, #${ID} .qe-row.gmh, #${ID} .qe-row.ng { opacity: .62; }
#${ID} .qe-row .qj-face { width: 34px; height: 34px; }
#${ID} .qe-nm { flex: 1; min-width: 0; font-weight: 700; font-size: 14.5px; line-height: 1.2; }
#${ID} .qe-nm small { display: block; font-weight: 400; font-size: 11.5px; color: #704a1d; }
#${ID} .qj-face { position: relative; display: inline-block; flex: none; border-radius: 50%; background: radial-gradient(circle at 50% 35%, #fff6df, #d9c39a 70%, #b49a6e); box-shadow: 0 0 0 2px var(--rg), 0 0 0 3.5px rgba(20,10,4,.6); }
#${ID} .qj-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 12%; border: 0; border-radius: 50%; image-rendering: pixelated; }
#${ID} .qj-face.crest { background: radial-gradient(circle at 50% 35%, #5b3a1e, #2e1c0d); }
#${ID} .qj-face.crest svg { position: absolute; inset: 14%; width: 72%; height: 72%; }
#${ID} .qj-face.none { display: grid; place-items: center; background: #fff7e6; color: #9c8463; }
#${ID} .qj-bdg { position: absolute; right: -5px; bottom: -4px; width: 17px; height: 17px; border-radius: 50%; display: grid; place-items: center; font-size: 8px; color: #3b2a19; background: radial-gradient(circle at 35% 35%, #fff7cf, #e0a92c); border: 2px solid #3b2410; }
#${ID} .qe-eh { display: flex; gap: 16px; align-items: center; margin-bottom: 10px; }
#${ID} .qe-gface { border-radius: 50%; padding: 3px; border: 2px dashed transparent; }
#${ID} .qe-gface .qj-face { width: 84px; height: 84px; font-size: 30px; }
#${ID} .qe-gface.qe-over { border-color: #8b0000; }
#${ID} .qe-kl { font-size: 13px; font-weight: 700; color: var(--kd); }
#${ID} h2 { margin: 2px 0 3px; font-size: 25px; line-height: 1.15; border: 0; color: #3b2a19; }
#${ID} .qe-edt { cursor: text; border-bottom: 1px dashed rgba(112,74,29,.35); }
#${ID} .qe-edt.ph { color: rgba(59,42,25,.42); font-style: italic; }
#${ID} .qe-edt:hover { background: rgba(255,240,190,.6); }
#${ID} .qe-pen { margin-left: 6px; font-size: 11px; color: rgba(112,74,29,.55); cursor: pointer; }
#${ID} .qe-inl { font: inherit; color: #3b2a19; background: #fffaf0; border: 1px solid #9c8463; border-radius: 6px; padding: 2px 7px; width: min(100%, 560px); height: auto; }
#${ID} .qe-inl.big { font-size: 22px; font-weight: 700; }
#${ID} .qe-inl.num { width: 90px; }
#${ID} .qe-stbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0 8px; }
#${ID} .qe-pill { padding: 3px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; background: #5b3a1e; color: #ffe2a0; }
#${ID} .qe-pill.st-ready { background: #8a5a00; color: #fff1c4; }
#${ID} .qe-pill.st-done { background: #2f7a2a; color: #e7ffd9; }
#${ID} .qe-pill.st-failed, #${ID} .qe-pill.st-missed { background: #7a1d14; color: #ffd9d0; }
#${ID} .qe-pill.st-hidden { background: rgba(90,60,34,.22); color: #5c421e; }
#${ID} .qe-msg { margin: 0 0 8px; padding: 6px 10px; border-radius: 8px; background: rgba(240,170,70,.16); border: 1px solid rgba(170,95,20,.35); color: #7a4300; font-size: 13.5px; }
#${ID} .qe-btn { width: auto; display: inline-flex; align-items: center; gap: 6px; padding: 3px 12px; border-radius: 8px; font: 600 13.5px "Signika", sans-serif; line-height: 1.5; cursor: pointer; color: #3b2a19; background: linear-gradient(180deg, #fffaf0, #ead8b4); border: 1px solid #9c8463; }
#${ID} .qe-btn:hover { box-shadow: 0 0 8px rgba(202,164,77,.6); }
#${ID} .qe-btn:disabled { opacity: .45; cursor: default; box-shadow: none; }
#${ID} .qe-btn.on { background: #5b3a1e; color: #ffe2a0; }
#${ID} .qe-btn.sm { padding: 1px 9px; font-size: 12.5px; }
#${ID} .qe-btn.rd { color: #8b0000; border-color: #b0675e; }
#${ID} .qe-tabs { display: flex; gap: 6px; margin: 8px 0 10px; border-bottom: 1px solid rgba(111,90,70,.35); }
#${ID} .qe-tab { padding: 4px 14px; cursor: pointer; border-radius: 8px 8px 0 0; font-weight: 600; color: #704a1d; }
#${ID} .qe-tab.on { background: rgba(255,255,255,.6); color: #3b2a19; box-shadow: inset 0 -2px 0 #8b0000; }
#${ID} .qe-fgrid { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 7px 14px; align-items: center; margin-bottom: 10px; font-size: 14.5px; }
#${ID} .qe-fgrid > span { color: #704a1d; white-space: nowrap; }
#${ID} .qe-fgrid i { width: 16px; color: #9a7a2b; }
#${ID} .qe-sech { display: flex; align-items: center; gap: 8px; margin: 14px 0 4px; flex-wrap: wrap; }
#${ID} .qe-steps, #${ID} .qe-rwed { list-style: none; margin: 0; padding: 0; border-radius: 10px; }
#${ID} .qe-steps li, #${ID} .qe-rwed li { display: flex; align-items: center; gap: 8px; padding: 5px 4px; border-top: 1px dashed rgba(111,90,70,.35); font-size: 15px; }
#${ID} .qe-steps li.ok .qe-tx { color: rgba(59,42,25,.5); text-decoration: line-through; }
#${ID} .qe-steps li.no { color: #8b0000; }
#${ID} .qe-steps li.now .qe-tx { font-weight: 700; }
#${ID} .hidrow { background: repeating-linear-gradient(135deg, rgba(90,60,34,.06) 0 8px, transparent 8px 16px); }
#${ID} .hidrow .qe-tx, #${ID} .hidrow > span { opacity: .7; }
#${ID} .qe-tx { flex: 1; min-width: 0; }
#${ID} .qe-hdl { width: 14px; color: rgba(112,74,29,.5); cursor: grab; }
#${ID} .qe-bx { width: 20px; height: 20px; flex: none; padding: 0; border-radius: 5px; border: 2px solid #6f5a46; background: #fffaf0; display: grid; place-items: center; font-size: 11px; color: #2f7a2a; cursor: pointer; line-height: 1; }
#${ID} li.no .qe-bx { color: #8b0000; border-color: #8b0000; }
#${ID} .qe-ctr { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
#${ID} .qe-ctr button { width: auto; min-width: 24px; height: 22px; padding: 0 6px; line-height: 1; border-radius: 6px; border: 1px solid #9c8463; background: #fffaf0; cursor: pointer; font-size: 12px; }
#${ID} .qe-ic { width: 26px; height: 24px; padding: 0; border: 0; background: none; color: #5c421e; cursor: pointer; line-height: 1; }
#${ID} .qe-ic.off { color: rgba(92,66,30,.38); }
#${ID} .qe-ic:hover { color: #8b0000; }
#${ID} .qe-tag { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: rgba(90,60,34,.14); color: #5c421e; white-space: nowrap; font-weight: 400; text-decoration: none; display: inline-block; }
#${ID} .qe-zn { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; }
#${ID} .qj-rimg { width: 24px; height: 24px; object-fit: contain; border: 0; image-rendering: pixelated; }
#${ID} .qj-unk { width: 24px; text-align: center; color: #8a6a3a; }
#${ID} .qe-dz { justify-content: center; color: #704a1d; font-size: 13px; border: 2px dashed rgba(111,90,70,.45) !important; border-radius: 10px; margin-top: 8px; padding: 10px !important; }
#${ID} .qe-over, #${ID} .qe-dz.qe-over { background: rgba(255,226,160,.55); border-color: #8b0000 !important; }
#${ID} .qe-steps.qe-over { box-shadow: 0 0 0 2px #8b0000; }
#${ID} .qe-note { width: 100%; min-height: 90px; font: 14px "Signika", sans-serif; color: #3b2a19; padding: 8px 10px; border-radius: 8px; border: 1px solid #9c8463; background: #fffaf0; resize: vertical; }
#${ID} .qe-sel { width: auto; max-width: 100%; height: 26px; font: 14px "Signika", sans-serif; background: #fffaf0; border: 1px solid #9c8463; border-radius: 6px; color: #3b2a19; }
#${ID} .qe-lim { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
#${ID} .qe-json { max-height: 220px; overflow: auto; font-size: 12px; background: rgba(255,255,255,.55); border: 1px solid rgba(111,90,70,.35); border-radius: 8px; padding: 8px 10px; white-space: pre-wrap; }
`;
  document.head.appendChild(s);
}

Hooks.once("init", () => {
  globalThis.FU = globalThis.FU ?? {};
  globalThis.FU.QuestEditor = { open, close, get isOpen() { return !!E.el; } };
  game.keybindings.register("fabula-ultima-companion", "openQuestEditor", {
    name: "Quest Log: GM editor",
    hint: "GM only: open the quest editor (games with the quest log).",
    editable: [],
    restricted: true,
    onDown: () => { if (E.el) close(); else open(E.sel); return true; },
  });
});
