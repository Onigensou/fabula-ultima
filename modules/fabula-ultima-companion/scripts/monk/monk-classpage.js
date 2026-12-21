/**
 * Monk — the Party Menu class page (decision mk-camp "yes": the Clarity loadout is set out of battle here).
 *   Clarity: the three rows (one benefit per kind; top row lights first), the value of each, Share ticks (Resonant Clarity)
 *            and the recipients (skipped when every ally is covered, decision mk-resonant "auto"). Drag ⋮⋮ or ▲▼ to reorder.
 *            In battle it locks outside the Monk's own turn (the store refuses "locked"), like the Bead panel.
 *   Beads:   a short "how the beads work" panel and the Monk's bead skills.
 * Read-only since 2026-12-22: Clarity benefits are chosen in battle when a pair forms (monk-clarity.js, the engine option menu).
 */
import * as R from "./monk-rules.js";
import { isMonk, viewOf, op as storeOp, skillItem } from "./monk-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { ICON, esc, KIND, optIcon, optName, optPool, ELCOL, ST_TEXT, stringHTML, ensureBeadCss, alliesOf, recipsShown } from "./monk-panel-shared.js";

const SKILL_ROWS = [["renewal", "Soul Renewal"], ["shot", "Spirit Shot"], ["fortress", "Spiritual Fortress"], ["clarity", "Clarity"], ["resonant", "Resonant Clarity"], ["crystal", "Crystal Clear"], ["beaded", "Beaded Weapon"]];

function page(api) {
  const a = api.actor, v = viewOf(a);
  const rows = R.normalizeLoad(v.load).map((p) => ({ ...p }));
  for (const k of R.KINDS) if (!rows.some((r) => r.k === k)) rows.push({ k, v: null, share: false });
  return { a, v, rows, sk: v.sk, canEdit: false,   // user 12-22: Clarity is chosen in battle when a pair forms (monk-clarity.js); this page only shows it
    allies: api.pv.allies ?? [] };
}
const loadOf = (rows) => rows.filter((r) => r.v).map((r) => ({ k: r.k, v: r.v, share: !!r.share }));
const opFn = () => globalThis.FUCompanion?.api?.monk?.op ?? storeOp;

async function save(api, P, { rows = P.rows, recips = P.v.recips } = {}) {
  api.busy(true);
  let r;
  try { r = await opFn()(P.a, "setLoadout", { load: loadOf(rows), recips }); } catch { r = { ok: false }; }
  api.busy(false);
  if (!r?.ok) api.toast(r?.reason === "locked" ? "Locked until the start of your next turn." : "That setup didn't save.");
  else api.play?.(api.SND?.move);
  api.render();
}
const sink = (rows) => [...rows.filter((r) => r.v), ...rows.filter((r) => !r.v)];

function clarityLeft(api, P) {
  const clSl = Number(P.sk.clarity) || 0, resSl = Number(P.sk.resonant) || 0;
  if (!clSl) return `<div class="mkc"><div class="mkc-h"><img src="${ICON.clarity}" alt=""> Clarity</div><p class="mut">Learn <b>Clarity</b> to light benefits with your pairs of Resolve beads.</p></div>`;
  const nSet = P.rows.filter((r) => r.v).length, lit = Math.min(R.litCount(P.v.resolve, clSl), nSet);
  const rows = P.rows.map((L, i) => {
    const K = KIND[L.k], on = P.v.active && !!L.v && i < lit, need = i >= clSl;
    const state = !L.v ? (P.v.active ? "not chosen yet" : "chosen in battle") : need ? `needs Clarity SL ${i + 1}` : on ? `on · pair ${i + 1}` : `pair ${i + 1}`;
    const ed = P.canEdit;
    return `<div class="mkc-row${on ? " on" : ""}${need ? " need" : ""}${api.pv.sel === i ? " is-sel" : ""}" data-mkrow="${i}" style="--kc:${K.col}">
      <span class="mkc-grip${ed && L.v ? "" : " off"}"${ed && L.v ? ` data-mkgrip="${i}"` : ""}>⋮⋮</span><span class="mkc-num">${i + 1}</span>
      <button type="button" class="mkc-val pm-hit" data-action="mk-sel" data-id="${i}"><img src="${L.v ? optIcon(L.k, L.v) : ICON.clarity}" alt=""${L.v ? "" : ' class="none"'}><span><b>${K.n}</b><small>${esc(optName(L.k, L.v))} · ${state}</small></span></button>
      ${resSl ? `<button type="button" class="mkc-share pm-hit${L.share && L.v ? " on" : ""}" data-action="mk-share" data-id="${i}" ${ed && L.v ? "" : "disabled"} aria-pressed="${!!(L.share && L.v)}"><img src="${ICON.resonant}" alt="">Share</button>` : "<span></span>"}
      ${ed ? `<span class="mkc-ud"><button type="button" data-action="mk-up" data-id="${i}" aria-label="Move up"${i && L.v ? "" : " disabled"}>▲</button><button type="button" data-action="mk-down" data-id="${i}" aria-label="Move down"${i < nSet - 1 && L.v ? "" : " disabled"}>▼</button></span>` : "<span></span>"}
    </div>`;
  }).join("");
  const lock = "";
  return `<div class="mkc"><div class="mkc-h"><img src="${ICON.clarity}" alt=""> Clarity <small>SL ${clSl} · ${P.v.active ? `${lit} on` : "out of battle"}</small></div>
    <p class="mut">In battle, each new pair of Resolve beads asks you for one benefit at the start of your turn: one Immunity, one Ignore Resistances, one Resistance at most. Losing a pair turns off your newest benefit.</p>
    <div class="mkc-rows">${rows}</div>${lock}</div>`;
}
function clarityRight(api, P) {
  const i = api.pv.sel, L = Number.isInteger(i) ? P.rows[i] : null;
  if (L) {
    const K = KIND[L.k];
    const opts = optPool(L.k).map((v) => `<button type="button" class="mkc-opt pm-hit${v === L.v ? " on" : ""}" data-action="mk-opt" data-id="${i},${v}" ${P.canEdit ? "" : "disabled"}><img src="${optIcon(L.k, v)}" alt=""><span style="${K.pool === "el" ? `--ec:${ELCOL[v]}` : ""}" class="${K.pool === "el" ? "el" : "st"}">${esc(optName(L.k, v))}</span></button>`).join("");
    const what = L.v ? `<p>${esc(R.benefitLine(L))}.${K.pool === "st" ? ` <span class="mut">${esc(R.ST_LABEL[L.v])}: ${esc(ST_TEXT[L.v] ?? "")}</span>` : ""}</p>` : `<p class="mut">Pick a ${K.pool === "st" ? "status" : "damage type"}.</p>`;
    return `<div class="mkc"><div class="mkc-h" style="color:color-mix(in srgb, ${K.col} 55%, #3a3228)">${K.n} <small>${K.sub}</small></div>${what}<div class="mkc-opts">${opts}</div>${recipBlock(P)}</div>`;
  }
  return `<div class="mkc"><div class="mkc-h">Choosing in battle</div><p>When a pair of Resolve beads forms, a menu asks which benefit you want, then which status or damage type. Pick a row here to see the choices.</p>${recipBlock(P)}</div>`;
}
function recipBlock(P) {
  const resSl = Number(P.sk.resonant) || 0;
  if (!resSl) return "";
  const shares = P.rows.filter((r) => r.share && r.v).length, auto = P.allies.length <= 3, on = new Set(recipsShown(P.v.recips, P.allies));
  const faces = P.allies.map((x) => { const isOn = auto || on.has(x.actorUuid);
    return `<button type="button" class="mkc-rf pm-hit${isOn ? " on" : ""}" ${auto || !P.canEdit ? "disabled" : `data-action="mk-recip" data-id="${esc(x.actorUuid)}"`} aria-pressed="${isOn}"><img src="${esc(x.img ?? "")}" alt=""><span>${esc(x.name)}</span></button>`; }).join("");
  return `<div class="mkc-h sm"><img src="${ICON.resonant}" alt=""> Resonant Clarity <small>${shares} / ${resSl} share${resSl === 1 ? "" : "s"}</small></div>
    <p class="mut">${auto ? "Every ally is covered: your shared rows reach all of them." : "Up to 3 allies get your shared rows."}</p><div class="mkc-rfs">${faces || '<span class="mut">No allies found.</span>'}</div>`;
}
function beadsLeft(api, P) {
  const rows = SKILL_ROWS.filter(([k]) => P.sk[k]).map(([k, n]) => { const it = skillItem(P.a, k);
    return `<div class="mkc-sk"><img src="${esc(it?.img || ICON[k])}" alt=""><b>${n}</b><small>${P.sk[k] > 1 ? `SL ${P.sk[k]}` : ""}</small></div>`; }).join("");
  const str = stringHTML({ core: P.v.active ? P.v.core : P.v.limit, res: P.v.active ? P.v.resolve : 0, lim: P.v.limit, w: 260, size: 26, sag: 12, clarSl: Number(P.sk.clarity) || 0, pairs: P.v.active });
  return `<div class="mkc"><div class="mkc-h"><img src="${ICON.beads}" alt=""> Soul Beads <small>limit ${P.v.limit}</small></div>
    <div class="mkc-str">${str}<span class="mut">${P.v.active ? `<b class="c">${P.v.core} Core</b> · <b class="r">${P.v.resolve} Resolve</b>` : "Each battle starts with a full string of Core beads."}</span></div>
    <div class="mkc-sks">${rows || '<p class="mut">No bead skills yet.</p>'}</div></div>`;
}
function beadsRight() {
  return `<div class="mkc"><div class="mkc-h">How the beads play in battle</div><ol class="mkc-ol">
    <li>You start every battle with a <b>full string of Core beads</b> (half your WLP die, 3 to 6). Core beads never count for Clarity.</li>
    <li><b>Releasing beads</b> (Soul Renewal, Spirit Shot, Spiritual Fortress) costs <b class="mp">2 MP</b> per bead. Core beads always go first, so your Resolve beads last longer.</li>
    <li>After your first release, <b class="r">2 Resolve beads</b> land at the start of each of your turns, up to your limit.</li>
    <li><b>Clarity:</b> every new pair of Resolve beads asks you for a benefit at the start of your turn. Spending a bead that breaks a pair turns your newest benefit off at once.</li>
    <li><b>Crystal Clear</b> lights when every bead on your string is a Resolve bead.</li>
    <li><b>Beaded Weapon</b> takes the full string and <b class="mp">40 MP</b>, then you attack with the weapon for free.</li>
  </ol><p class="mut">In battle, your bead string sits on your control panel. Click it to see your Clarity benefits.</p></div>`;
}

const CSS = `
.fu-cls-monk .mkc { display: grid; gap: 7px; }
.fu-cls-monk .mkc-h { display: flex; align-items: center; gap: 7px; font: 800 15px var(--pm-ui, Inter, sans-serif); }
.fu-cls-monk .mkc-h.sm { font-size: 13px; margin-top: 8px; }
.fu-cls-monk .mkc-h small { font: 700 11.5px var(--pm-ui, Inter, sans-serif); opacity: .7; }
.fu-cls-monk .mkc-h img, .fu-cls-monk .mkc-sk img { width: 26px; height: 26px; border-radius: 6px; border: 0; }
.fu-cls-monk .mut { opacity: .72; font-size: 12px; margin: 0; }
.fu-cls-monk .mut.lock { color: #8a3a2a; opacity: 1; }
.fu-cls-monk .mkc-rows { display: grid; gap: 6px; }
.fu-cls-monk .mkc-row { display: grid; grid-template-columns: 14px 22px minmax(0, 1fr) auto 26px; align-items: center; gap: 7px; padding: 5px 7px; border-radius: 10px;
  background: rgba(255,255,255,.42); box-shadow: inset 0 0 0 1px rgba(58,50,40,.16); }
.fu-cls-monk .mkc-row.on { background: #fffaf0; box-shadow: inset 0 0 0 2px var(--kc), 0 0 10px color-mix(in srgb, var(--kc) 30%, transparent); }
.fu-cls-monk .mkc-row.need { opacity: .5; }
.fu-cls-monk .mkc-row.is-sel { box-shadow: inset 0 0 0 2px #c99a3c, 0 0 10px rgba(201,154,60,.4); }
.fu-cls-monk .mkc-row.hot { box-shadow: inset 0 0 0 3px #e8a43a; }
.fu-cls-monk .mkc-row.pop { animation: fuMkcPop .45s cubic-bezier(.3,1.6,.5,1); }
@keyframes fuMkcPop { 0% { transform: scale(.96); } 50% { transform: scale(1.02, .96); } 100% { transform: none; } }
.fu-cls-monk .mkc-grip { font: 900 13px Inter, sans-serif; color: #a8987c; cursor: grab; letter-spacing: -3px; user-select: none; touch-action: none; }
.fu-cls-monk .mkc-grip.off { visibility: hidden; }
.fu-cls-monk .mkc-num { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #a89a84; color: #fff; font: 800 11px Inter, sans-serif; }
.fu-cls-monk .mkc-row.on .mkc-num { background: #3a78d8; }
.fu-cls-monk .mkc-val { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 3px 6px 3px 3px; border-radius: 8px; border: 0; background: transparent; text-align: left; cursor: pointer; }
.fu-cls-monk .mkc-val img { width: 28px; height: 28px; border-radius: 6px; image-rendering: pixelated; background: #2a2440; border: 0; flex: none; }
.fu-cls-monk .mkc-val img.none { opacity: .25; }
.fu-cls-monk .mkc-val span { display: flex; flex-direction: column; line-height: 1.15; min-width: 0; }
.fu-cls-monk .mkc-val b { font: 800 14px Signika, sans-serif; color: color-mix(in srgb, var(--kc) 55%, #3a3228); }
.fu-cls-monk .mkc-val small { font: 600 11.5px Inter, sans-serif; color: #7a6a55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fu-cls-monk .mkc-share { display: flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px 0 3px; border-radius: 13px; border: 0; font: 700 11.5px Inter, sans-serif; background: #e6dcc6; color: #8a7a60; cursor: pointer; }
.fu-cls-monk .mkc-share img { width: 18px; height: 18px; border-radius: 50%; border: 0; filter: grayscale(1); opacity: .6; }
.fu-cls-monk .mkc-share.on { background: #d8e8fb; color: #1d4f9a; box-shadow: inset 0 0 0 1px #6fa8ff; } .fu-cls-monk .mkc-share.on img { filter: none; opacity: 1; }
.fu-cls-monk .mkc-share:active:not([disabled]), .fu-cls-monk .mkc-opt:active:not([disabled]), .fu-cls-monk .mkc-rf:active:not([disabled]) { transform: scale(1.08, .9); }
.fu-cls-monk .mkc-ud { display: flex; flex-direction: column; gap: 1px; }
.fu-cls-monk .mkc-ud button { height: 13px; width: 24px; padding: 0; border: 0; border-radius: 3px; font-size: 8px; line-height: 13px; background: #e6dcc6; color: #6b5a3c; cursor: pointer; }
.fu-cls-monk .mkc-ud button:disabled { opacity: .3; cursor: default; }
.fu-cls-monk .mkc-opts { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 5px; }
.fu-cls-monk .mkc-opt { display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 8px 0 3px; border-radius: 8px; border: 0; background: #3b3660; color: #eceaff; font: 700 12px Inter, sans-serif; cursor: pointer; }
.fu-cls-monk .mkc-opt img { width: 24px; height: 24px; image-rendering: pixelated; border: 0; }
.fu-cls-monk .mkc-opt span.el { color: var(--ec, #eceaff); } .fu-cls-monk .mkc-opt span.st { color: #dcaaff; }
.fu-cls-monk .mkc-opt.on { box-shadow: 0 0 0 2px #e8a43a; background: #4b4580; }
.fu-cls-monk .mkc-rfs { display: flex; flex-wrap: wrap; gap: 6px; }
.fu-cls-monk .mkc-rf { display: flex; align-items: center; gap: 5px; height: 30px; padding: 0 9px 0 2px; border-radius: 15px; border: 0; background: #e6dcc6; color: #8a7a60; font: 700 12px Inter, sans-serif; cursor: pointer; }
.fu-cls-monk .mkc-rf img { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; object-position: 50% 10%; border: 0; filter: grayscale(.8); opacity: .6; }
.fu-cls-monk .mkc-rf.on { background: #d8e8fb; color: #1d4f9a; box-shadow: inset 0 0 0 1px #6fa8ff; } .fu-cls-monk .mkc-rf.on img { filter: none; opacity: 1; }
.fu-cls-monk .mkc-rf:disabled { cursor: default; }
.fu-cls-monk .mkc-str { display: flex; align-items: center; gap: 12px; }
.fu-cls-monk b.c { color: #b4862a; } .fu-cls-monk b.r { color: #3a78d8; } .fu-cls-monk b.mp { color: #2f7fd6; }
.fu-cls-monk .mkc-sks { display: grid; gap: 4px; }
.fu-cls-monk .mkc-sk { display: grid; grid-template-columns: 28px 1fr auto; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 8px; background: rgba(255,255,255,.35); }
.fu-cls-monk .mkc-ol { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 13px; line-height: 1.4; }
.fu-mkc-ghost { position: fixed; z-index: 10000; pointer-events: none; display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 10px; transform: translate(-20px, -50%);
  background: #fffaf0; box-shadow: 0 0 0 2px var(--kc, #c99a3c), 0 8px 20px rgba(0,0,0,.35); font: 700 13px Inter, sans-serif; color: #3a3228; }
.fu-mkc-ghost img { width: 22px; height: 22px; border-radius: 5px; image-rendering: pixelated; background: #2a2440; }
@media (prefers-reduced-motion: reduce) { .fu-cls-monk * { animation: none !important; } }
`;

/** drag a row by its ⋮⋮ grip onto another row (pointer events) */
function mountDrag(api) {
  const root = api.root();
  const host = root?.querySelector?.(".fu-cls-monk .mkc-rows");
  if (!host || host.__mkd) return;
  host.__mkd = true;
  host.addEventListener("pointerdown", (e) => {
    const gEl = e.target.closest("[data-mkgrip]");
    if (!gEl || e.button > 0) return;
    e.preventDefault();
    const from = +gEl.dataset.mkgrip, x0 = e.clientX, y0 = e.clientY;
    let g = null;
    const move = (ev) => {
      if (!g) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        const P = page(api), L = P.rows[from];
        if (!L?.v) return;
        g = document.createElement("div"); g.className = "fu-mkc-ghost"; g.style.setProperty("--kc", KIND[L.k].col);
        g.innerHTML = `<img src="${optIcon(L.k, L.v)}" alt=""><b>${KIND[L.k].n}</b> ${esc(optName(L.k, L.v))}`;
        document.body.appendChild(g);
      }
      g.style.left = `${ev.clientX}px`; g.style.top = `${ev.clientY}px`;
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.("[data-mkrow]");
      host.querySelectorAll(".mkc-row").forEach((r) => r.classList.toggle("hot", r === over && +r.dataset.mkrow !== from));
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      if (!g) return;
      g.remove();
      host.querySelectorAll(".hot").forEach((r) => r.classList.remove("hot"));
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", eat, true), 0);
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.("[data-mkrow]");
      if (over) moveRow(api, from, +over.dataset.mkrow);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
  });
}
function moveRow(api, i, j) {
  const P = page(api), n = P.rows.filter((r) => r.v).length;
  if (!P.canEdit || i === j || i < 0 || j < 0 || i >= n || j >= n) return;
  const rows = P.rows.slice(); const [r] = rows.splice(i, 1); rows.splice(j, 0, r);
  api.pv.sel = j; api.pv.pop = j;
  save(api, P, { rows: sink(rows) });
}

registerClassPage({
  id: "monk",
  label: "Monk",
  css: CSS,
  applies: (actor) => actor?.type === "character" && isMonk(actor),
  tabs: () => [{ id: "clarity", label: "Clarity" }, { id: "beads", label: "Beads" }],
  enter(api) {
    ensureBeadCss();
    api.pv.sel = null; api.pv.allies = [];
    alliesOf(api.actor).then((list) => { api.pv.allies = list; api.render(); }).catch(() => {});
  },
  detailKey: (api) => String(api.pv.sel ?? ""),
  left(api) { const P = page(api); return api.tab === "beads" ? beadsLeft(api, P) : clarityLeft(api, P); },
  right(api) { const P = page(api); return api.tab === "beads" ? beadsRight(api, P) : clarityRight(api, P); },
  mount(api) {
    mountDrag(api);
    const pop = api.pv.pop;
    if (Number.isInteger(pop)) { api.pv.pop = null; api.root()?.querySelector?.(`.fu-cls-monk [data-mkrow="${pop}"]`)?.classList.add("pop"); }
  },
  async click(api, action, el) {
    const id = el?.dataset?.id, P = page(api);
    if (action === "mk-sel") { const i = +id; api.pv.sel = api.pv.sel === i ? null : i; api.play?.(api.SND?.move); api.render(); return; }
    if (!P.canEdit) { if (action.startsWith("mk-")) api.toast(P.a.isOwner ? "Locked until the start of your next turn." : "Only the Monk's player changes this."); return; }
    if (action === "mk-opt") {
      const [i, v] = String(id).split(","); const rows = P.rows.map((r) => ({ ...r })); const row = rows[+i]; if (!row) return;
      row.v = v; const s = sink(rows); api.pv.sel = s.indexOf(row); api.pv.pop = api.pv.sel; return save(api, P, { rows: s });
    }
    if (action === "mk-share") {
      const rows = P.rows.map((r) => ({ ...r })), row = rows[+id]; if (!row?.v) return;
      const max = Number(P.sk.resonant) || 0, n = rows.filter((r) => r.share && r.v).length;
      if (!row.share && n >= max) { api.toast(`Resonant Clarity SL ${max}: ${max} share${max === 1 ? "" : "s"} at most`); return; }
      row.share = !row.share; return save(api, P, { rows });
    }
    if (action === "mk-up" || action === "mk-down") { const i = +id; return moveRow(api, i, action === "mk-up" ? i - 1 : i + 1); }
    if (action === "mk-recip") {
      const list = recipsShown(P.v.recips, P.allies).slice();
      if (list.includes(id)) list.splice(list.indexOf(id), 1); else if (list.length < 3) list.push(id); else { api.toast("Up to 3 allies"); return; }
      return save(api, P, { recips: list });
    }
  },
});

export function openClassPage(actor) {
  return globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id });
}
