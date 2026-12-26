// Party Menu — Journal view.
//
// One command, up to three tabs (←/→ or click):
//   Quests    the quest log (games with feature "questLog"): Main Quest, Side
//             Quests, Heard (favours not taken yet), Done. Giver faces live here
//             only; the field tracker has none.
//   Leads     ┐ the evidence journal (games with feature "evidenceJournal"),
//   Evidence  ┘ unchanged, drawn by party-menu-view-leads.js.
// Mistilteinn has all three ("Journal"). A game with quests and no evidence
// journal gets the same view under a plain "Quests" command.
//
// Players read; they may pin up to 3 open quests to their tracker (Z / Enter
// or the button) and write the party's notes on a quest. The GM also sees
// quests hidden from players and opens the GM editor from here.

import { play, SND } from "./party-menu-ui.js";
import { leadsParts, leadsKey } from "./party-menu-view-leads.js";
import { QUESTS, esc, kindOf, faceHtml, rewardView, stampText, STATUS_LABEL } from "../quest-system/quest-ui.js";

const INV = () => globalThis.FU?.Investigation;
const TABS = {
  quests: { label: "Quests", icon: "fa-scroll" },
  leads: { label: "Leads", icon: "fa-user-clock", page: 0 },
  evidence: { label: "Evidence", icon: "fa-magnifying-glass", page: 1 },
};
const OPEN = new Set(["active", "ready"]);
const CLOSED = new Set(["done", "failed", "missed"]);

function tabs() {
  const out = [];
  if (QUESTS()?.enabled) out.push("quests");
  if (INV()?.enabled) out.push("leads", "evidence");
  return out.length ? out : ["quests"];
}

// ── which quests, in which groups ──────────────────────────────────────────
const SEEN_KEY = () => `fu-quest-seen:${game.world?.id}:${game.user?.id}`;
function seen() { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY()) ?? "[]")); } catch { return new Set(); } }
function markSeen(q) {
  if (!q) return;
  const s = seen(); const key = `${q.id}:${q.status}`;
  if (s.has(key)) return;
  s.add(key);
  try { localStorage.setItem(SEEN_KEY(), JSON.stringify([...s].slice(-400))); } catch { /* private mode */ }
}

function filters() {
  const k = QUESTS()?.kinds?.() ?? {};
  const heard = QUESTS()?.config?.()?.heard !== false;
  return [["all", "All"], ["main", k.main?.plural ?? "Main Quest"], ["side", k.side?.plural ?? "Side Quests"], ...(heard || game.user.isGM ? [["heard", "Heard"]] : []), ["done", "Done"]];
}

function groups(filter) {
  const all = QUESTS()?.list?.() ?? [];
  const k = QUESTS()?.kinds?.() ?? {};
  const main = all.filter((q) => q.kind === "main" && OPEN.has(q.status));
  const side = all.filter((q) => q.kind !== "main" && OPEN.has(q.status)).sort((a, b) => (a.status === "ready" ? 0 : 1) - (b.status === "ready" ? 0 : 1));
  const heard = all.filter((q) => q.status === "heard");
  const done = all.filter((q) => CLOSED.has(q.status));
  const G = {
    main: [k.main?.plural ?? "Main Quest", main, "main"],
    side: [k.side?.plural ?? "Side Quests", side, "side"],
    heard: ["Heard", heard, "heard"],
    done: ["Done", done, "done"],
  };
  if (filter === "all") return [G.main, G.side, G.heard, G.done];
  return [G[filter] ?? G.main];
}
const flat = (filter) => groups(filter).flatMap((g) => g[1]);

// ── pieces ─────────────────────────────────────────────────────────────────
function tags(q) {
  const vis = q.objectives.filter((o) => !o.hidden || game.user.isGM);
  const done = vis.filter((o) => o.state === "done").length;
  const out = [];
  if (!q.shown) out.push(`<span class="qj-tag gm" title="Players can't see this quest">Hidden</span>`);
  if (q.status === "ready") out.push(`<span class="qj-tag rep"><i class="fas fa-reply"></i> Report</span>`);
  else if (q.status === "failed" || q.status === "missed") out.push(`<span class="qj-tag bad">${STATUS_LABEL[q.status]}</span>`);
  else if (OPEN.has(q.status) && vis.length) out.push(`<span class="qj-tag">${done} / ${vis.length}</span>`);
  if (QUESTS()?.pins?.().includes(q.id)) out.push(`<i class="fas fa-thumbtack qj-pinned" title="On your tracker"></i>`);
  return out.join("");
}

function stepRow(o) {
  const cls = o.state === "failed" ? "no" : o.state === "done" ? "ok" : o.hidden && !game.user.isGM ? "q" : o.current ? "now" : "";
  const text = o.hidden && !game.user.isGM ? "? ? ?" : o.text;
  const ctr = o.need ? ` <b class="qj-ctr">${o.count} / ${o.need}</b><span class="qj-bar"><i style="width:${Math.round((o.count / o.need) * 100)}%"></i></span>` : "";
  const box = o.state === "failed" ? '<i class="fas fa-xmark"></i>' : o.state === "done" ? '<i class="fas fa-check"></i>' : "";
  const opt = o.optional ? ' <span class="qj-tag2">optional</span>' : "";
  const gmHid = o.hidden && game.user.isGM ? ' <span class="qj-tag2" title="Players see ? ? ?"><i class="fas fa-eye-slash"></i> hidden</span>' : "";
  const when = (o.state === "done" || o.state === "failed") && o.at ? `<span class="qj-ds">${esc(stampText(o.at))}</span>` : "";
  return `<li class="${cls}"><span class="qj-bx">${box}</span><span class="qj-tx">${esc(text)}${opt}${gmHid}</span>${ctr}${when}</li>`;
}

function detail(q, v) {
  if (!q) return `<div class="pm-empty">${v.list === "heard" ? "Nobody has asked you for anything you turned down." : v.list === "done" ? "Nothing finished yet." : "No quests yet. Talk to people; someone always needs a hand."}</div>`;
  const k = kindOf(q.kind);
  const g = q.giver;
  const status = q.status === "active" ? "" : ` · ${STATUS_LABEL[q.status]}${q.status === "done" && q.end ? `, ${esc(stampText(q.end))}` : ""}`;
  const said = q.said ? `<div class="qj-said">${esc(q.said)}<small>${esc(g?.name?.split(" ")[0] ?? "")}${q.at ? `, ${esc(stampText(q.at))}` : ""}</small></div>` : "";
  const facts = [
    q.where ? `<span><i class="fas fa-location-dot"></i> Where</span><b>${esc(q.where)}</b>` : "",
    q.at && q.status !== "heard" ? `<span><i class="fas fa-calendar"></i> Taken</span><b>${esc(stampText(q.at))}</b>` : "",
    q.limit && OPEN.has(q.status) ? `<span><i class="fas fa-hourglass-half"></i> Until</span><b>${esc(stampText(q.limit))}</b>` : "",
  ].join("");
  const hint = q.hint ? `<div class="qj-hint"><i class="fas fa-lightbulb"></i> ${esc(q.hint)}${game.user.isGM && !q.hintShown ? ' <span class="qj-tag2"><i class="fas fa-eye-slash"></i> hidden</span>' : ""}</div>` : "";
  // A closed quest takes no more goal updates, so an optional goal still open there can never be ticked:
  // players don't see it (it would read as "still to do"). The GM sees every goal.
  const steps = q.objectives.filter((o) => game.user.isGM || !CLOSED.has(q.status) || !o.optional || o.state === "done").map(stepRow).join("")
    + (q.report ? `<li class="now"><span class="qj-bx"><i class="fas fa-reply"></i></span><span class="qj-tx">${esc(q.report)}</span></li>` : "");
  const shownRewards = q.rewards.filter((r) => r.type !== "hidden");
  const hidN = q.rewards.length - shownRewards.length;
  const chip = (r) => { const rv = rewardView(r); return `<div class="qj-rw ${q.status === "done" && q.paid ? "got" : ""} ${r.hidden ? "gmh" : ""}" ${r.hidden ? 'title="Players see ???"' : ""}>${rv.icon}<span>${esc(rv.label)}</span></div>`; };
  const rw = shownRewards.map(chip).join("") + (hidN ? `<div class="qj-rw"><i class="fas fa-question qj-unk"></i><span>???</span></div>` : "")
    || `<div class="pm-sub">${q.status === "heard" ? "Not discussed yet." : "Nothing promised."}</div>`;
  const last = q.last?.text ? `<p class="qj-last"><i class="fas fa-clock-rotate-left"></i> ${esc(q.last.text)} · ${esc(stampText(q.last))}</p>` : "";
  const heardLine = q.status === "heard" ? `<p class="pm-sub">Talk to ${esc(g?.name?.split(" ")[0] ?? "them")} again to take this on.</p>` : "";
  const draft = v.note?.id === q.id ? v.note.text : q.notes.party;
  const pinnable = OPEN.has(q.status) && q.kind !== "main";
  const pinned = QUESTS()?.pins?.().includes(q.id);
  const btns = [
    pinnable ? `<button type="button" class="qj-btn ${pinned ? "dk" : ""}" data-action="qj-pin"><i class="fas fa-thumbtack"></i> ${pinned ? "Unpin" : "Pin to tracker"}</button>` : "",
    game.user.isGM ? `<button type="button" class="qj-btn gm" data-action="qj-edit"><i class="fas fa-pen-to-square"></i> Edit (GM)</button>` : "",
  ].join("");
  return `
    <div class="qj-dh">${faceHtml(q)}<div>
      <div class="qj-kl" style="--kd:${k.d}">${esc(k.label)}${status}</div>
      <h2>${esc(q.title)}</h2>
      ${g?.name ? `<div class="pm-sub">${esc(g.name)}</div>` : ""}
    </div></div>
    ${said}
    ${facts ? `<div class="qj-facts">${facts}</div>` : ""}
    ${q.summary ? `<p class="qj-sum">${esc(q.summary)}</p>` : ""}
    ${hint}
    <div class="pm-label">${q.status === "heard" ? "If you help" : "Tasks"}</div>
    <ul class="qj-steps">${steps || '<li><span class="qj-tx pm-sub">Nothing to do yet.</span></li>'}</ul>
    <div class="pm-label">Rewards</div><div class="qj-rws">${rw}</div>
    ${last}${heardLine}
    <div class="pm-label" style="margin-top:14px">Our notes</div>
    <textarea class="qj-notes" data-qid="${esc(q.id)}" placeholder="Anything the table wants to remember about this one…">${esc(draft)}</textarea>
    ${btns ? `<div class="qj-btns">${btns}</div>` : ""}`;
}

// ── the view ───────────────────────────────────────────────────────────────
let _ctx = null;
let _noteTimer = null;

function saveNote(v) {
  clearTimeout(_noteTimer);
  const n = v?.note;
  if (!n) return;
  const q = QUESTS()?.get?.(n.id);
  if (q && q.notes.party !== n.text) QUESTS().setNotes(n.id, n.text);
}

export const journalView = {
  id: "journal",
  title: "Journal",

  enter(ctx) {
    _ctx = ctx;
    ctx.S.v = { tab: tabs()[0], list: "all", i: 0, ld: { page: 0, i: 0 }, note: null };
    // Opened from a tracker card: start on that quest.
    const focus = globalThis.FU?.QuestJournalFocus;
    if (focus) {
      globalThis.FU.QuestJournalFocus = null;
      const i = flat("all").findIndex((q) => q.id === focus);
      if (i >= 0) { ctx.S.v.tab = "quests"; ctx.S.v.i = i; }
    }
  },

  nav(ctx) {
    const v = ctx.S.v;
    const actions = [];
    if (tabs().length > 1) actions.push({ key: "ArrowRight", label: "Page", icon: "fa-arrows-left-right" });
    if (v.tab === "quests") actions.push({ key: "e", label: "Filter", icon: "fa-filter" }, { key: "Enter", label: "Pin", icon: "fa-thumbtack" });
    return { crumbs: [TABS[v.tab].label], actions };
  },

  render(ctx) {
    _ctx = ctx;
    const v = ctx.S.v;
    const T = tabs();
    if (!T.includes(v.tab)) v.tab = T[0];
    const pill = ctx.S.view === "quests" ? "Quests" : "Journal";
    const openN = (QUESTS()?.list?.() ?? []).filter((q) => OPEN.has(q.status)).length;
    const tabHtml = T.length > 1 ? T.map((t) => `<span class="pm-cfval pm-hit ${t === v.tab ? "is-on" : ""}" data-action="qj-tab" data-id="${t}"><i class="fas ${TABS[t].icon}"></i> ${TABS[t].label}${t === "quests" && openN ? ` <b class="qj-cnt">${openN}</b>` : ""}</span>`).join("") : "";
    let sub, left, right, label;
    if (v.tab === "quests") {
      sub = "Who asked, what they need, and what they promised.";
      const fl = filters().map(([id, l]) => `<span class="pm-tab pm-hit ${v.list === id ? "is-on" : ""}" data-action="qj-list" data-id="${id}">${esc(l)}</span>`).join("");
      const list = flat(v.list);
      if (v.i >= list.length) v.i = Math.max(0, list.length - 1);
      const s = seen();
      let idx = 0;
      const rows = groups(v.list).map(([h, arr, key]) => (arr.length ? `<div class="qj-grp" style="--kc:${key === "main" ? kindOf("main").c : key === "side" ? kindOf("side").c : "#b49a6e"}"><span class="qj-dot"></span><span class="pm-label">${esc(h)}</span></div>` + arr.map((q) => {
        const k = idx++;
        const fresh = OPEN.has(q.status) && !s.has(`${q.id}:${q.status}`);
        const badge = q.status === "ready" ? '<span class="qj-bdg"><i class="fas fa-reply"></i></span>' : fresh ? '<span class="qj-bdg new">!</span>' : "";
        return `<div class="qj-row pm-hit ${k === v.i ? "is-cursor" : ""} ${CLOSED.has(q.status) ? "done" : ""} ${q.status === "heard" ? "heard" : ""} ${q.shown ? "" : "gmh"}" data-action="qj-pick" data-index="${k}">
          ${faceHtml(q, { badge })}<span class="qj-nm">${esc(q.title)}<small>${esc(q.giver?.name ?? kindOf(q.kind).label)}</small></span>${tags(q)}</div>`;
      }).join("") : "")).join("") || `<div class="pm-empty">${v.list === "all" ? "No quests yet." : "Nothing here."}</div>`;
      const sel = list[v.i];
      if (sel && !game.user.isGM) markSeen(sel);
      const gmNew = game.user.isGM ? `<button type="button" class="qj-btn gm sm" data-action="qj-new"><i class="fas fa-plus"></i> New quest</button>` : "";
      left = `<div class="qj-lhead"><div class="pm-tabs qj-filters">${fl}</div>${gmNew}</div><div class="pm-skill-list pm-onecol qj-list" data-keep-scroll="qj-list">${rows}</div>`;
      right = detail(sel, v);
      label = "";
    } else {
      sub = v.tab === "leads" ? "What people told you. Go there at that time to meet them." : "What you have seen for yourselves.";
      v.ld.page = TABS[v.tab].page;
      const p = leadsParts(v.ld);
      left = `<div class="pm-label">${TABS[v.tab].label}</div><div class="pm-skill-list pm-onecol pm-sulist">${p.rows}</div>`;
      right = p.detail;
      label = v.tab;
    }
    if (v.tab === "quests" && v.note?.focus) queueMicrotask(() => restoreNoteFocus(ctx));
    return `
      <div class="pm-ability qj-journal">
        ${ctx.nav()}
        <div class="pm-ability-top">
          <div class="pm-win pm-title"><span class="pm-pill">${pill}</span></div>
          <div class="pm-win pm-who pm-who-plain"><div class="pm-who-body">
            ${tabHtml ? `<div class="pm-member-top"><span class="pm-cfvals" style="margin:0">${tabHtml}</span></div>` : ""}
            <div class="pm-sub">${sub}</div>
          </div></div>
        </div>
        <div class="pm-ability-body ${v.tab === "quests" ? "qj-body" : ""}">
          <div class="pm-win pm-skills">${left}</div>
          <div class="pm-win pm-detail"><div class="pm-scroll pm-sulist qj-detail" data-key="${esc(label || (flat(v.list)[v.i]?.id ?? ""))}">${right}</div></div>
        </div>
      </div>`;
  },

  key(ctx, k) {
    const v = ctx.S.v;
    if (k === "Escape") { saveNote(v); return ctx.back(); }
    if (k === "ArrowLeft" || k === "ArrowRight") {
      const T = tabs(); if (T.length < 2) return;
      const i = T.indexOf(v.tab);
      v.tab = T[(i + (k === "ArrowRight" ? 1 : T.length - 1)) % T.length];
      saveNote(v); v.note = null; play(SND.move, 0.4); return ctx.render();
    }
    if (v.tab !== "quests") return leadsKey(ctx, v.ld, k);
    const F = filters().map((f) => f[0]);
    if (k === "e" || k === "E" || k === "q" || k === "Q") {
      const i = F.indexOf(v.list);
      v.list = F[(i + (k.toLowerCase() === "e" ? 1 : F.length - 1)) % F.length]; v.i = 0;
      play(SND.move, 0.4); return ctx.render();
    }
    const n = flat(v.list).length;
    if (!n) return;
    if (k === "ArrowUp") { saveNote(v); v.note = null; v.i = (v.i - 1 + n) % n; play(SND.move, 0.4); ctx.render(); }
    else if (k === "ArrowDown") { saveNote(v); v.note = null; v.i = (v.i + 1) % n; play(SND.move, 0.4); ctx.render(); }
    else if (k === "Enter") togglePin(ctx, flat(v.list)[v.i]);
  },

  async click(ctx, a, el) {
    const v = ctx.S.v;
    if (a === "qj-tab") { if (v.tab !== el.dataset.id) { saveNote(v); v.note = null; v.tab = el.dataset.id; play(SND.ok); ctx.render(); } return; }
    if (a === "qj-list") { if (v.list !== el.dataset.id) { v.list = el.dataset.id; v.i = 0; play(SND.ok); ctx.render(); } return; }
    if (a === "qj-pick") { const i = Number(el.dataset.index); if (v.i !== i) { saveNote(v); v.note = null; v.i = i; play(SND.move, 0.4); ctx.render(); } return; }
    if (a === "qj-pin") return togglePin(ctx, flat(v.list)[v.i]);
    if (a === "qj-edit" || a === "qj-new") {
      if (!game.user.isGM) return;
      saveNote(v);
      const id = a === "qj-edit" ? flat(v.list)[v.i]?.id : null;
      play(SND.ok); ctx.close();
      globalThis.FU?.QuestEditor?.open?.(id, { create: a === "qj-new" });
      return;
    }
    if (a === "ld-pick") { const i = Number(el.dataset.index); if (v.ld.i !== i) { v.ld.i = i; play(SND.move, 0.4); ctx.render(); } }
  },

  hover(ctx, a, i) {
    const v = ctx.S.v;
    if (a === "ld-pick" && v.ld.i !== i) { v.ld.i = i; return true; }
    return false;
  },

  input(ctx, ev) {
    const t = ev.target;
    if (!t?.classList?.contains("qj-notes")) return;
    const v = ctx.S.v;
    v.note = { id: t.dataset.qid, text: t.value, focus: true, at: t.selectionStart };
    clearTimeout(_noteTimer);
    _noteTimer = setTimeout(() => saveNote(v), 1500);
  },
};

function restoreNoteFocus(ctx) {
  const v = ctx.S.v;
  const el = ctx.root()?.querySelector?.(".qj-notes");
  if (!el || !v?.note || el.dataset.qid !== v.note.id) return;
  if (document.activeElement === el) return;
  el.value = v.note.text;
  el.focus();
  const at = Math.min(v.note.at ?? el.value.length, el.value.length);
  el.setSelectionRange(at, at);
}

async function togglePin(ctx, q) {
  if (!q || q.kind === "main" || !OPEN.has(q.status)) { play(SND.buzz, 0.4); return; }
  const r = await QUESTS().togglePin(q.id);
  if (r?.ok === false && r.reason === "full") { play(SND.buzz, 0.5); ctx.toast(`You can pin ${r.max} quests. Unpin one first.`); return; }
  play(SND.ok, 0.5);
  ctx.render();
}

// Re-draw when quests or this user's pins change while the Journal is open.
Hooks.on("fuQuestsChanged", () => {
  if (!_ctx?.isOpen?.() || !["journal", "quests"].includes(_ctx.S.view)) return;
  _ctx.render();
});
// Leaving a notes box: save it right away.
document.addEventListener("focusout", (ev) => {
  if (!ev.target?.classList?.contains("qj-notes") || !_ctx?.S?.v) return;
  _ctx.S.v.note = _ctx.S.v.note ? { ..._ctx.S.v.note, focus: false } : null;
  saveNote(_ctx.S.v);
}, true);

export const JOURNAL_CSS = (R) => `
#${R} .qj-journal { --qgood: #2f7a2a; --qedge: #6f5a46; }
#${R} .qj-body { grid-template-columns: minmax(0, .95fr) minmax(0, 1.2fr); }
#${R} .qj-cnt { display: inline-block; min-width: 18px; padding: 0 6px; margin-left: 2px; border-radius: 999px; font-size: 11px; text-align: center; background: #5b3a1e; color: #ffe2a0; }
#${R} .qj-lhead { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
#${R} .qj-filters { flex: 1; display: flex; gap: 12px; flex-wrap: wrap; }
#${R} .qj-list { overflow-y: auto; }
#${R} .qj-grp { margin: 12px 0 4px; display: flex; align-items: center; gap: 8px; }
#${R} .qj-grp:first-child { margin-top: 2px; }
#${R} .qj-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--kc); box-shadow: 0 0 0 1px rgba(59,42,25,.5); }
#${R} .qj-row { position: relative; display: flex; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 9px; cursor: pointer; min-height: 48px; }
#${R} .qj-row:hover { background: rgba(255,255,255,.3); }
#${R} .qj-row.is-cursor { background: rgba(255,255,255,.55); box-shadow: inset 0 0 0 1px rgba(111,90,70,.45); }
#${R} .qj-row .qj-face { width: 38px; height: 38px; }
#${R} .qj-nm { flex: 1; min-width: 0; font-size: 16px; font-weight: 700; line-height: 1.2; }
#${R} .qj-nm small { display: block; font-size: 12px; font-weight: 400; color: var(--ink-soft); }
#${R} .qj-row.done .qj-nm, #${R} .qj-row.heard .qj-nm { color: var(--ink-dim); }
#${R} .qj-row.done .qj-face, #${R} .qj-row.heard .qj-face { filter: saturate(.35); opacity: .8; }
#${R} .qj-row.gmh { opacity: .6; }
#${R} .qj-tag { font-size: 11.5px; padding: 1px 8px; border-radius: 999px; background: #5b3a1e; color: #ffe2a0; white-space: nowrap; }
#${R} .qj-tag.rep { background: #8a5a00; color: #fff1c4; }
#${R} .qj-tag.bad { background: #7a1d14; color: #ffd9d0; }
#${R} .qj-tag.gm { background: rgba(90,60,34,.2); color: #5c421e; }
#${R} .qj-tag2 { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: rgba(90,60,34,.14); color: #5c421e; white-space: nowrap; font-weight: 400; text-decoration: none; display: inline-block; }
#${R} .qj-pinned { color: #8b0000; font-size: 13px; }
#${R} .qj-face { position: relative; display: inline-block; flex: none; overflow: hidden; border-radius: 50%; background: radial-gradient(circle at 50% 35%, #fff6df, #d9c39a 70%, #b49a6e); box-shadow: 0 0 0 2px var(--rg), 0 0 0 3.5px rgba(20,10,4,.6); }
#${R} .qj-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 12%; border: 0; image-rendering: pixelated; }
#${R} .qj-face.crest { background: radial-gradient(circle at 50% 35%, #5b3a1e, #2e1c0d); }
#${R} .qj-face.crest svg { position: absolute; inset: 14%; width: 72%; height: 72%; }
#${R} .qj-face.none { display: grid; place-items: center; background: #fff7e6; color: #9c8463; font-size: 18px; }
#${R} .qj-row .qj-face { overflow: visible; }
#${R} .qj-row .qj-face img, #${R} .qj-row .qj-face svg { border-radius: 50%; }
#${R} .qj-row .qj-face img { clip-path: circle(50%); }
#${R} .qj-bdg { position: absolute; right: -5px; bottom: -4px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 9px; font-weight: 900; line-height: 1; color: #3b2a19; background: radial-gradient(circle at 35% 35%, #fff7cf, #e0a92c); border: 2px solid #3b2410; }
#${R} .qj-bdg.new { background: radial-gradient(circle at 35% 35%, #ffb3a3, #b3261b); color: #fff; }
#${R} .qj-detail { padding-right: 6px; }
#${R} .qj-dh { display: flex; gap: 16px; align-items: center; margin-bottom: 12px; }
#${R} .qj-dh .qj-face { width: 84px; height: 84px; box-shadow: 0 0 0 3px var(--rg), 0 0 0 5px rgba(59,42,25,.5); }
#${R} .qj-dh .qj-face.none { font-size: 34px; }
#${R} .qj-dh h2 { margin: 2px 0; font-size: 26px; line-height: 1.1; border: 0; color: var(--ink); }
#${R} .qj-kl { font-size: 13px; font-weight: 700; color: var(--kd); }
#${R} .qj-said { position: relative; margin: 0 0 12px; padding: 10px 14px 10px 40px; border-radius: 10px; background: rgba(255,255,255,.5); border: 1px solid rgba(111,90,70,.3); font-size: 15px; line-height: 1.45; }
#${R} .qj-said::before { content: "\\f10d"; font: 900 14px "Font Awesome 6 Pro", "Font Awesome 6 Free"; position: absolute; left: 14px; top: 12px; color: #b49a6e; }
#${R} .qj-said small { display: block; margin-top: 3px; font-size: 12px; color: var(--ink-soft); }
#${R} .qj-facts { display: grid; grid-template-columns: auto 1fr; gap: 3px 14px; margin: 0 0 12px; font-size: 14.5px; }
#${R} .qj-facts span { color: var(--ink-soft); }
#${R} .qj-facts i { width: 16px; color: #9a7a2b; }
#${R} .qj-sum { margin: 0 0 12px; line-height: 1.45; }
#${R} .qj-hint { margin: 0 0 12px; padding: 7px 12px; border-radius: 9px; background: rgba(240,170,70,.16); border: 1px solid rgba(170,95,20,.35); color: #7a4300; font-size: 14px; }
#${R} .qj-steps { list-style: none; margin: 4px 0 12px; padding: 0; }
#${R} .qj-steps li { display: flex; align-items: center; gap: 9px; padding: 6px 2px; border-top: 1px dashed rgba(111,90,70,.35); font-size: 15.5px; }
#${R} .qj-bx { width: 18px; height: 18px; flex: none; border-radius: 5px; border: 2px solid var(--qedge); background: #fffaf0; display: grid; place-items: center; font-size: 11px; color: var(--qgood); }
#${R} .qj-steps li.ok { color: var(--ink-dim); }
#${R} .qj-steps li.ok .qj-tx { text-decoration: line-through; }
#${R} .qj-steps li.now .qj-tx { font-weight: 700; }
#${R} .qj-steps li.q .qj-tx { letter-spacing: .2em; color: var(--ink-dim); }
#${R} .qj-steps li.no { color: #8b0000; }
#${R} .qj-steps li.no .qj-tx { text-decoration: line-through; }
#${R} .qj-steps li.no .qj-bx { color: #8b0000; border-color: #8b0000; }
#${R} .qj-ctr { font-variant-numeric: tabular-nums; white-space: nowrap; }
#${R} .qj-bar { width: 56px; height: 6px; flex: none; border-radius: 3px; background: rgba(59,42,25,.18); overflow: hidden; }
#${R} .qj-bar i { display: block; height: 100%; background: linear-gradient(90deg, #6fae4a, #2f7a2a); }
#${R} .qj-ds { margin-left: auto; font-size: 12px; color: var(--ink-soft); white-space: nowrap; }
#${R} .qj-rws { display: flex; flex-wrap: wrap; gap: 7px; margin: 6px 0 4px; }
#${R} .qj-rw { display: flex; align-items: center; gap: 7px; padding: 4px 11px 4px 6px; border-radius: 9px; background: rgba(255,255,255,.5); border: 1px solid rgba(90,60,34,.35); font-size: 14.5px; }
#${R} .qj-rw.got { opacity: .55; }
#${R} .qj-rw.gmh { border-style: dashed; opacity: .7; }
#${R} .qj-rimg { width: 24px; height: 24px; object-fit: contain; border: 0; image-rendering: pixelated; }
#${R} .qj-unk { width: 24px; text-align: center; color: #8a6a3a; }
#${R} .qj-last { margin: 8px 0 0; font-size: 13px; color: #4b5a2a; }
#${R} .qj-notes { width: 100%; min-height: 64px; margin-top: 4px; font: 14px "Signika", sans-serif; color: var(--ink); padding: 7px 9px; border-radius: 8px; border: 1px solid #9c8463; background: #fffaf0; resize: vertical; }
#${R} .qj-btns { display: flex; gap: 10px; margin-top: 10px; }
#${R} .qj-btn { width: auto; display: inline-flex; align-items: center; gap: 7px; padding: 5px 14px; border-radius: 9px; font: 600 14px "Signika", sans-serif; line-height: 1.4; cursor: pointer; color: var(--ink); background: linear-gradient(180deg, #fbf3e0, #ead8b4); border: 1px solid #9c8463; }
#${R} .qj-btn:hover { filter: brightness(1.05); box-shadow: 0 0 8px rgba(202,164,77,.6); }
#${R} .qj-btn.dk { background: #5b3a1e; color: #ffe2a0; border-color: #3b2410; }
#${R} .qj-btn.gm { border-style: dashed; }
#${R} .qj-btn.sm { padding: 2px 10px; font-size: 13px; }
`;
