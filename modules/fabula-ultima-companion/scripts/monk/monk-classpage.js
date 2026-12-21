/**
 * Monk — the Party Menu class page, read-only (Clarity benefits are chosen in battle when a pair forms: monk-clarity.js).
 * Lacquer + gold (approved mockup mk-hud-r2, monk-lacquer.js): row menu (Soul Beads / How the beads play / Clarity) on the left,
 * the Monk's sprite with its bead ring in the centre, the themed window on the right, a description box at the bottom.
 */
import * as R from "./monk-rules.js";
import { isMonk, viewOf, op as storeOp, skillItem } from "./monk-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { ICON, esc, KIND, optIcon, optName, stringHTML, ensureBeadCss, alliesOf, recipsShown } from "./monk-panel-shared.js";
import { LAC, ensureLacCss, swoosh, seal, head as lacHead, spinOrbit } from "./monk-lacquer.js";

const SKILL_ROWS = [["shot", "Spirit Shot"], ["renewal", "Soul Renewal"], ["fortress", "Spiritual Fortress"], ["clarity", "Clarity"], ["resonant", "Resonant Clarity"], ["crystal", "Crystal Clear"], ["beaded", "Beaded Weapon"]];

function page(api) {
  const a = api.actor, v = viewOf(a);
  const rows = R.normalizeLoad(v.load).map((p) => ({ ...p }));
  for (const k of R.KINDS) if (!rows.some((r) => r.k === k)) rows.push({ k, v: null, share: false });
  return { a, v, rows, sk: v.sk, canEdit: false,   // user 12-22: Clarity is chosen in battle when a pair forms (monk-clarity.js); this page only shows it
    allies: api.pv.allies ?? [] };
}
const CSS = `
.pm-ability-body.fu-mkl-body { display: block; }
.fu-cls-monk .mkl-menu button.mkl-barx { font: 600 18px var(--ui); color: var(--txt); }
`;

// ───────── the page (approved mockup mk-hud-r2, Party Menu · Monk page, lacquer + gold: monk-lacquer.js)
const PM_ROWS = [["beads", "Soul Beads", "beads"], ["how", "How the beads play", "shot"], ["clarity", "Clarity", "clarity"]];
const DESC = {
  beads: "<b>Soul Beads.</b> White-gold beads are Core, blue beads are Resolve. Releasing beads costs <span class='mp'>2 MP</span> per bead.",
  how: "<b>How the beads play.</b> A short guide for your first battles as a Monk.",
  clarity: "<b>Clarity.</b> Your benefits are picked in battle, never here. This page shows what is on.",
  share: "<b>Resonant Clarity.</b> The allies on this row share this benefit with you. You pick up to 3 for each share, in targeting mode.",
};
const SKILL_TEXT = { renewal: "Release beads onto allies; each bead restores HP or MP.", shot: "Release beads at foes. HP beads roll against DEF, MP beads against M.DEF.",
  fortress: "A reaction: spread beads over up to 3 targets to cut the damage they take.", clarity: "Each pair of Resolve beads lights one benefit, up to your SL.",
  resonant: "Share your Clarity benefits with allies.", crystal: "Fill your whole string with Resolve beads.", beaded: "A full string and 40 MP: your weapon strikes from range." };
const benLine = (L) => `${KIND[L.k].n} · ${optName(L.k, L.v)}`;
function litOf(P) { const clSl = Number(P.sk.clarity) || 0; return P.v.active ? P.rows.filter((r) => r.v).slice(0, Math.min(R.litCount(P.v.resolve, clSl), 3)) : []; }
function facesOf(P, L) {
  if (!L?.share || !(Number(P.sk.resonant) || 0)) return "";
  const to = Array.isArray(L.to) ? L.to : recipsShown(null, P.allies);
  const A = P.allies.filter((a) => to.includes(a.actorUuid)).slice(0, 3);
  return A.length ? `<span class="mkl-share" data-mkd="share:${L.k}"><small>Shared</small>${A.map((x) => `<img src="${esc(x.img ?? "")}" alt="${esc(x.name)}">`).join("")}</span>` : "";
}
function panelBody(api, P) {
  const tab = api.tab ?? "beads", lim = P.v.limit, core = P.v.active ? P.v.core : lim, res = P.v.active ? P.v.resolve : 0, clSl = Number(P.sk.clarity) || 0;
  if (tab === "beads") {
    const sks = SKILL_ROWS.filter(([k]) => P.sk[k]).map(([k, n]) => { const it = skillItem(P.a, k);
      return `<div class="mkl-barx" data-mkd="sk:${k}"><img class="ic" src="${esc(it?.img || ICON[k])}" alt=""><span class="t"><b>${n}</b><small>${esc(SKILL_TEXT[k])}</small></span></div>`; }).join("");
    return `<div class="mkl-sec"><div class="mkl-lbl">Your string <b>limit ${lim}</b> · half your WLP die</div><div class="mkl-string" data-mkd="beads">${stringHTML({ core, res, lim, ...LAC.pageString, clarSl: clSl, pairs: P.v.active })}<span class="mkl-cnt"><b class="c">${core}</b> Core · <b class="r">${res}</b> Resolve</span></div></div><div class="mkl-rule"></div>
      <div class="mkl-sec"><div class="mkl-lbl">Bead skills</div><div class="mkl-grid2">${sks || '<p class="mkl-nocl">No bead skills yet.</p>'}</div></div>`;
  }
  if (tab === "how") return `<div class="mkl-sec"><div class="mkl-lbl">How the beads play in battle</div><ol>
    <li>You start every battle with a <b class="cr">full string of Core beads</b> (half your WLP die, 3 to 6). Core beads never count for Clarity.</li>
    <li><b>Releasing beads</b> (Soul Renewal, Spirit Shot, Spiritual Fortress) costs <b class="mp">2 MP</b> per bead. Core beads always go first, so your Resolve beads last longer.</li>
    <li>After your first release, <b class="rs">2 Resolve beads</b> land at the start of each of your turns, up to your limit.</li>
    <li>Each <b class="rs">pair of Resolve beads</b> lights one Clarity benefit. Spend a pair and your newest benefit turns off.</li></ol>
    <p style="color:var(--mut)">In battle the beads circle you on the board, and the chip on your plate opens the Bead panel.</p></div>`;
  const lit = litOf(P);
  return `<div class="mkl-sec"><div class="mkl-lbl">Clarity <b>SL ${clSl}</b> · chosen in battle</div><p>When a pair of Resolve beads forms, a menu at the start of your turn asks which benefit you want, then which status or damage type. One Immunity, one Ignore Resistances and one Resistance at most. Losing a pair turns off your newest benefit.</p></div><div class="mkl-rule"></div>
    <div class="mkl-sec"><div class="mkl-lbl">On right now <b>${lit.length ? `${lit.length} on` : "none"}</b></div>${lit.length
      ? lit.map((L, i) => `<div class="mkl-barx on" data-mkd="ben:${L.k}"><img class="ic" src="${optIcon(L.k, L.v)}" alt=""><span class="t"><b>${esc(benLine(L))}</b><small>pair ${i + 1}</small></span>${facesOf(P, L)}</div>`).join("")
      : `<div class="mkl-barx dim"><span class="t"><b>Nothing on</b><small>out of battle, or no pair yet</small></span></div>`}</div>`;
}
function descOf(api, P, key) {
  const [a, b] = String(key ?? "").split(":");
  if (a === "sk") { const n = SKILL_ROWS.find((r) => r[0] === b)?.[1]; return n ? `<b>${n}.</b> ${esc(SKILL_TEXT[b] ?? "")}` : ""; }
  if (a === "ben") { const L = litOf(P).find((x) => x.k === b); return L ? `<b>${esc(benLine(L))}.</b> ${esc(R.benefitLine(L))}.` : ""; }
  if (a === "share") { const L = litOf(P).find((x) => x.k === b); const to = L ? (Array.isArray(L.to) ? L.to : recipsShown(null, P.allies)) : [];
    const A = P.allies.filter((x) => to.includes(x.actorUuid)); return DESC.share + (A.length ? ` Shared with ${A.map((x) => esc(x.name)).join(" and ")}.` : ""); }
  if (a === "tab") return DESC[b] ?? "";
  return DESC[a] ?? "";
}
/** the Monk's battler (the mockup's sprite is the battle idle): a token of this actor on the scene (the battle board's), else its prototype art */
function spriteOf(a) {
  const toks = (globalThis.canvas?.tokens?.placeables ?? []).filter((t) => t.document?.actorId === a?.id || t.actor?.id === a?.id).map((t) => t.document?.texture?.src).filter(Boolean);
  const src = toks.find((x) => /\.(webm|mp4|m4v|ogv)(\?|#|$)/i.test(x)) || toks[0] || a?.prototypeToken?.texture?.src || a?.img || "";
  return /\.(webm|mp4|m4v|ogv)(\?|#|$)/i.test(src) ? `<video class="mkl-spr mkl-spr-v" src="${esc(src)}" autoplay loop muted playsinline></video>` : `<img class="mkl-spr" src="${esc(src)}" alt="">`;
}
const fitK = () => (typeof window === "undefined" ? 1 : Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
function body(api) {
  const P = page(api), tab = api.tab ?? "beads", n = Math.min(P.v.limit, (P.v.active ? P.v.core + P.v.resolve : P.v.limit));
  const res = P.v.active ? Math.min(P.v.resolve, P.v.limit) : 0;
  const orb = Array.from({ length: n }, (_, j) => (j < res ? "r" : "c"));
  const row = PM_ROWS.find((r) => r[0] === tab) ?? PM_ROWS[0];
  // the mockup's full status screen (1920x1080 stage, scaled to the window); the party row reuses the menu's own pick-char action
  return `<div class="fu-mklac mkl-page fu-cls-monk"><div class="mkl-stage" style="--k:${fitK()}">
    <div class="mkl-wash">${swoosh(900, 760, LAC.ink, 0.35, "")}</div>
    <div class="mkl-party"><span class="mkl-ttl">Party Menu<small>Class</small></span><span class="mkl-pfs" data-mkpfs="1"></span><span class="mkl-crumb">Class · Monk</span>${seal()}</div>
    <div class="mkl-menu">${PM_ROWS.map(([k, label, ic]) => `<button type="button" class="mkl-barx pm-hit${k === tab ? " on" : ""}" data-action="cls-tab" data-id="${k}" data-mkd="tab:${k}"><img class="ic" src="${ICON[ic]}" alt="">${label}</button>`).join("")}</div>
    <div class="mkl-hero"><div class="mkl-floor"></div>${spriteOf(P.a)}<div class="mkl-orb back"></div><div class="mkl-orb front">${orb.map((k, j) => `<span class="mkl-ob" data-j="${j}" data-n="${orb.length}"><span class="mkl-dot ${k}"></span></span>`).join("")}</div></div>
    <div class="mkl-stat">${esc(P.a.name)}<small>Monk · Clarity SL ${Number(P.sk.clarity) || 0}${P.sk.resonant ? ` · Resonant SL ${P.sk.resonant}` : ""}</small></div>
    <div class="fu-mklac mkl-panel">${lacHead(row[1], "", "", { withSeal: false })}${panelBody(api, P)}</div>
    <div class="mkl-desc" data-mkdesc="1">${descOf(api, P, api.pv.hover) || DESC[tab]}</div></div></div>`;
}
/** the party row: the menu's own portrait strip (same pick-char action, same faces), restyled as the mockup's party row */
function fillParty(root) {
  const box = root.querySelector("[data-mkpfs]");
  const menu = root.closest(".pm-ability") ?? document;
  if (!box || box.childElementCount) return;
  const faces = [...menu.querySelectorAll(".pm-ability-top [data-action='pick-char']")];
  box.innerHTML = faces.map((el) => { const img = el.querySelector("img")?.getAttribute("src") ?? "";
    const on = el.classList.contains("is-on") || el.classList.contains("is-sel") || el.classList.contains("is-cursor") || el.getAttribute("aria-current") === "true";
    return `<span class="mkl-pf pm-hit${on ? " sel" : ""}" data-action="pick-char" data-id="${esc(el.dataset.id)}" title="${esc(el.getAttribute("title") ?? "")}"><img src="${esc(img)}" alt=""></span>`; }).join("");
}

registerClassPage({
  id: "monk",
  label: "Monk",
  css: CSS,
  applies: (actor) => actor?.type === "character" && isMonk(actor),
  tabs: () => PM_ROWS.map(([id, label]) => ({ id, label })),
  enter(api) {
    ensureBeadCss(); ensureLacCss();
    api.pv.hover = null; api.pv.allies = [];
    alliesOf(api.actor).then((list) => { api.pv.allies = list; api.render(); }).catch(() => {});
  },
  bodyClass: () => "fu-mkl-body",
  body,
  mount(api) {
    const root = api.root()?.querySelector?.(".mkl-page");
    if (!root) return;
    fillParty(root);
    root.querySelectorAll(".mkl-pf").forEach((x) => x.classList.toggle("sel", x.dataset.id === api.actor?.id));
    spinOrbit(root);
    if (!globalThis.__fuMklResize) { globalThis.__fuMklResize = true; window.addEventListener("resize", () => document.querySelectorAll(".mkl-page .mkl-stage").forEach((st) => st.style.setProperty("--k", String(fitK())))); }
    import("../battle-director/video-canvas.js").then((m) => m.hydrateVideoCanvases?.(root, "video.mkl-spr-v")).catch(() => {});
    if (root.__mkl) return;
    root.__mkl = true;
    root.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-mkd],[data-tip^='bead:'],[data-tip^='pair:']"), key = el ? (el.dataset.mkd ?? el.dataset.tip) : null;
      if (key === api.pv.hover) return;
      api.pv.hover = key;
      const d = root.querySelector("[data-mkdesc]"), P = page(api);
      if (d) d.innerHTML = descOf(api, P, key) || DESC[api.tab ?? "beads"];
    });
  },
});

export function openClassPage(actor) {
  return globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id });
}
