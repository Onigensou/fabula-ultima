// Party Menu — Leads view (games with the evidence journal: Mistilteinn).
//
// Two pages, switched with ←/→ or the tabs:
//   Leads     what people told the party: who, where, when, who said it,
//             with a red "Met" stamp once the party met them there and then.
//   Evidence  what the party found, in their own words, with where and when.
// The journal lists; it never deduces (M2_SYSTEMS §1.3). Data: FU.Investigation.
//
// Also owns the small "New lead / Met" toast every client shows.

import { esc, play, SND } from "./party-menu-ui.js";

const INV = () => globalThis.FU?.Investigation;
const TIME = () => globalThis.FU?.Time;
const PAGES = [{ id: "leads", label: "Leads", icon: "fa-user-clock" }, { id: "evidence", label: "Evidence", icon: "fa-magnifying-glass" }];

function stamp(rec) {
  if (!rec) return "";
  const d = TIME()?.dateOf?.(rec.day);
  return `${esc(d?.text ?? `Day ${rec.day}`)} · ${esc(String(rec.period ?? "").replace(/^./, (c) => c.toUpperCase()))}`;
}

function entries(page) {
  const inv = INV(); if (!inv?.enabled) return [];
  const st = inv.state();
  if (page === "leads") {
    // newest first, met ones after the open ones
    return inv.content.leads.filter((l) => st.leads[l.id]).map((l) => ({ ...l, rec: st.leads[l.id] }))
      .sort((a, b) => (!!a.rec.met - !!b.rec.met) || (b.rec.day - a.rec.day));
  }
  return inv.content.evidence.filter((e) => st.evidence[e.id]).map((e) => ({ ...e, rec: st.evidence[e.id] }))
    .sort((a, b) => b.rec.day - a.rec.day);
}

export const leadsView = {
  id: "leads",
  title: "Leads",

  enter(ctx) { ctx.S.v = { page: 0, i: 0 }; },

  nav(ctx) {
    const v = ctx.S.v;
    return { crumbs: [PAGES[v.page].label], actions: [{ key: "ArrowRight", label: "Page", icon: "fa-arrows-left-right" }] };
  },

  render(ctx) {
    const v = ctx.S.v;
    const page = PAGES[v.page].id;
    const tabs = PAGES.map((p, k) => `<span class="pm-cfval pm-hit ${k === v.page ? "is-on" : ""}" data-action="ld-page" data-index="${k}"><i class="fas ${p.icon}"></i> ${p.label}</span>`).join("");
    const { rows, detail } = leadsParts(v);
    return `
      <div class="pm-ability">
        ${ctx.nav()}
        <div class="pm-ability-top">
          <div class="pm-win pm-title"><span class="pm-pill">Leads</span></div>
          <div class="pm-win pm-who pm-who-plain"><div class="pm-who-body">
            <div class="pm-member-top"><span class="pm-cfvals" style="margin:0">${tabs}</span></div>
            <div class="pm-sub">${page === "leads" ? "What people told you. Go there at that time to meet them." : "What you have seen for yourselves."}</div>
          </div></div>
        </div>
        <div class="pm-ability-body">
          <div class="pm-win pm-skills"><div class="pm-label">${PAGES[v.page].label}</div><div class="pm-skill-list pm-onecol pm-sulist">${rows}</div></div>
          <div class="pm-win pm-detail"><div class="pm-scroll pm-sulist">${detail}</div></div>
        </div>
      </div>`;
  },

  key(ctx, k) {
    const v = ctx.S.v;
    if (k === "Escape") return ctx.back();
    if (k === "ArrowLeft" || k === "ArrowRight") { v.page = (v.page + 1) % PAGES.length; v.i = 0; play(SND.move, 0.4); return ctx.render(); }
    leadsKey(ctx, v, k);
  },

  click(ctx, a, el) {
    const v = ctx.S.v; const i = Number(el.dataset.index);
    if (a === "ld-page" && v.page !== i) { v.page = i; v.i = 0; play(SND.ok); ctx.render(); }
    if (a === "ld-pick") { v.i = i; play(SND.move, 0.4); ctx.render(); }
  },

  hover(ctx, a, i) {
    const v = ctx.S.v;
    if (a === "ld-pick" && v.i !== i) { v.i = i; return true; }
    return false;
  },
};

/** Up / Down through the list of the page `v.page` (0 = Leads, 1 = Evidence). The Journal uses it too. */
export function leadsKey(ctx, v, k) {
  const n = entries(PAGES[v.page].id).length;
  if (!n) return;
  if (k === "ArrowUp") { v.i = (v.i - 1 + n) % n; play(SND.move, 0.4); ctx.render(); }
  else if (k === "ArrowDown") { v.i = (v.i + 1) % n; play(SND.move, 0.4); ctx.render(); }
}

/** The list rows and the detail pane of one page; `v` = { page, i }. The Journal uses it too. */
export function leadsParts(v) {
    const page = PAGES[v.page].id;
    const list = entries(page);
    if (v.i >= list.length) v.i = Math.max(0, list.length - 1);
    const sel = list[v.i];
    const inv = INV();
    const rows = list.map((e, k) => `
      <div class="pm-surow pm-hit ld-row ${k === v.i ? "is-cursor" : ""}" data-action="ld-pick" data-index="${k}">
        <span class="pm-suname">${esc(e.title)}</span>${page === "leads" && e.rec.met ? `<span class="ld-met">Met</span>` : ""}
      </div>`).join("") || `<div class="pm-sub" style="padding:10px">${page === "leads" ? "Nobody has told you anything useful yet." : "Nothing found yet."}</div>`;
    let detail = "";
    if (sel && page === "leads") {
      detail = `
        <div class="pm-label">${esc(sel.title)}</div>
        <div class="ld-grid">
          <span>Who</span><b>${esc(sel.who ?? "")}</b>
          <span>Where</span><b>${esc(sel.place ?? inv.place(sel.met?.location))}</b>
          <span>When</span><b>${esc(sel.when ?? "")}</b>
          <span>Heard from</span><b>${esc(sel.rec.source ?? sel.source ?? "—")}</b>
          <span>Noted</span><b>${stamp(sel.rec)}</b>
        </div>
        ${sel.rec.met ? `<div class="ld-stamp">Met<small>${stamp(sel.rec.met)}</small></div>` : `<div class="pm-sub">Not met there yet.</div>`}`;
    } else if (sel) {
      detail = `
        <div class="pm-label">${esc(sel.title)}</div>
        <div class="ld-text">${esc(sel.text ?? "")}</div>
        <div class="ld-grid">${sel.where ? `<span>Where</span><b>${esc(sel.where)}</b>` : ""}<span>Found</span><b>${stamp(sel.rec)}</b></div>`;
    }
    return { rows, detail };
}

export const LEADS_CSS = (ROOT_ID) => `
#${ROOT_ID} .ld-row { display: flex; align-items: center; gap: 8px; }
#${ROOT_ID} .ld-met { margin-left: auto; padding: 0 8px; border: 2px solid #a3261b; color: #a3261b; border-radius: 4px; font-weight: 800; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; transform: rotate(-6deg); }
#${ROOT_ID} .ld-grid { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; margin: 10px 0 14px; }
#${ROOT_ID} .ld-grid > span { opacity: .7; }
#${ROOT_ID} .ld-text { margin: 8px 0 10px; line-height: 1.45; }
#${ROOT_ID} .ld-stamp { display: inline-flex; flex-direction: column; align-items: center; padding: 4px 18px; border: 3px solid #a3261b; color: #a3261b; border-radius: 6px; font-size: 26px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase; transform: rotate(-8deg); margin: 6px 0 0 8px; }
#${ROOT_ID} .ld-stamp small { font-size: 11px; letter-spacing: .02em; font-weight: 700; text-transform: none; }
`;

// ── toast: "New lead · …" / "Met · …" on every client ─────────────────────────
let toastEl = null, toastTimer = null;
Hooks.on("fuInvestigationToast", ({ lines, met }) => {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.id = "fu-inv-toast";
    toastEl.style.cssText = "position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:95;display:flex;flex-direction:column;gap:6px;pointer-events:none";
    document.body.appendChild(toastEl);
  }
  toastEl.innerHTML = lines.map((l) => `<div style="padding:8px 18px;border-radius:10px;background:linear-gradient(180deg,#fbf3e0,#ead8b4);border:1px solid #b89458;color:#3b2a14;font:600 15px/1.3 'Signika',sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.35)">${l}</div>`).join("");
  toastEl.style.opacity = "1"; toastEl.style.transition = "opacity .4s";
  play(met ? SND.done : SND.ok, 0.6);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (toastEl) toastEl.style.opacity = "0"; }, 3800);
});
