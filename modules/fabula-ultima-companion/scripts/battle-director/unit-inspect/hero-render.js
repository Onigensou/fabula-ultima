// Player Study card — markup + styles for an ally's card and hover peek.
//
// Approved mockup: claude.ai/artifact/4U5SM4VGhnpdsZTXgEkzK9 (round 4, 2026-11-30).
// Same shell as the enemy card (frame, tabs, foot and the shared rows come in as
// `kit` from inspect-render.js); this file owns what differs: the hero header, the
// left column, five tabs, the violet guest frame. Never taller than FRAME_H.
// Pure string building. Interactive elements carry data-action, as elsewhere.

import { renderLinkedText, safeHtml } from "../../linked-text/lt-render.js";
import { LEVELUP_CURSOR_SRC } from "../../levelup-system/levelup-const.js";
import { BOND_ICON, BOND_POSITIVE } from "../../party-menu/party-menu-bond-data.js";
import { overflowGradient } from "../hp-overflow.js";
import { defenseSVG } from "./study-visuals.js";
import { fraction } from "./hero-rules.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plain = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const rich = (html) => safeHtml(renderLinkedText(html));
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const HIDE = `onerror="this.style.visibility='hidden'"`;
const tip = (t) => `data-tooltip="${esc(t)}" data-tooltip-direction="UP"`;

// ── pieces ──────────────────────────────────────────────────────────────────

const SHIELD = "M32 4 L56 12 V32 C56 46 45 55 32 60 C19 55 8 46 8 32 V12 Z";

/** The portrait in the rank crest's shield. `where` keeps the clip ids apart (and stable, so a live refresh sees no change). */
function portraitCrest(m, { size = 66, where = "card" } = {}) {
  const h = m.hero, plate = where === "card" && h.level > 0;
  const id = `fui-hero-clip-${where}`;
  const height = plate ? 72 : 64;
  return `<svg width="${size}" height="${(size * height) / 66}" viewBox="3 0 58 ${plate ? 68 : 62}" aria-hidden="true"><defs><clipPath id="${id}"><path d="${SHIELD}"/></clipPath></defs>
    <path d="${SHIELD}" fill="${h.pc ? "#123029" : "#2a1d4d"}"/><image href="${esc(h.img)}" x="6" y="3" width="52" height="58" preserveAspectRatio="xMidYMin slice" clip-path="url(#${id})"/>
    <path class="fuh-rim" d="${SHIELD}" fill="none" stroke="#f0c95a" stroke-width="4"/><path d="${SHIELD}" fill="none" stroke="#5a3b08" stroke-width="1" transform="translate(32 32) scale(1.085) translate(-32 -32)"/>
    ${plate ? `<rect x="14" y="51" width="36" height="16" rx="5" fill="#f0c95a" stroke="#5a3b08" stroke-width="1.4"/><text x="32" y="63.3" text-anchor="middle" font-size="12.5" font-weight="700" fill="#2f2208">Lv ${esc(h.level)}</text>` : ""}</svg>`;
}

const segs = (v, max, zp) => `<div class="fuh-seg${zp ? " zp" : ""}${zp && v >= max ? " rdy" : ""}">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? "on" : ""}"></i>`).join("")}</div>`;

function barRow(r, cls) {
  const over = r.over > 0 ? `<i class="is-over" style="left:${r.pct.toFixed(1)}%;width:${r.over.toFixed(1)}%"></i>` : "";
  return `<div class="${cls}"><span class="fui-vk">${esc(r.k)}</span><div class="fui-bar"><i class="${esc(r.cls)}" style="width:${r.pct.toFixed(1)}%"></i>${over}</div><span class="fui-vv">${esc(r.text)}</span></div>`;
}

const segRow = (k, { v, m: max }, cls, zp) => `<div class="${cls}"><span class="fui-vk">${k}</span>${segs(v, max, zp)}<span class="fui-vv${zp && v >= max ? " fuh-rdy" : ""}">${zp && v >= max ? "Ready" : `${v} / ${max}`}</span></div>`;

function vitalsRows(m, cls) {
  const h = m.hero;
  return m.vitals.filter((r) => r.k === "HP" || r.k === "MP").map((r) => barRow(r, cls)).join("")
    + (h.ip ? segRow("IP", h.ip, cls, false) : "") + (h.zp ? segRow("ZP", h.zp, cls, true) : "");
}

const stateOf = (m) => (m.vitals.some((r) => r.cls === "is-ko") ? "ko" : m.crisis ? "crisis" : "");

// ── header ──────────────────────────────────────────────────────────────────

function head(m) {
  const h = m.hero, st = stateOf(m);
  const chips = h.classes.map((c) => (c.mastered
    ? `<span class="fuh-c ms" ${tip(`${c.name}: level ${c.level}, mastered`)}><i class="fas ${esc(c.icon)}"></i>${esc(c.name)}</span>`
    : `<span class="fuh-c" ${tip(`${c.name}: level ${c.level}`)}><i class="fas ${esc(c.icon)}"></i>${c.level}</span>`)).join("");
  return `<div class="fui-head">
    <div class="fuh-crest">${portraitCrest(m)}</div>
    <div class="fui-headtext">${h.identity ? `<div class="fui-rankword">${esc(h.identity)}</div>` : ""}
      <div class="fui-titleline"><div class="fui-name">${esc(m.name)}</div><span class="fui-side">${esc(m.sideLabel)}</span>${st ? `<span class="fuh-st ${st}">${st === "ko" ? "KO" : "Crisis"}</span>` : ""}</div>
      ${chips ? `<div class="fuh-cls">${chips}</div>` : h.kindLine ? `<div class="fui-sub">${esc(h.kindLine)}</div>` : ""}</div>
    ${h.fp != null ? `<div class="fuh-fp" ${tip(`Fabula Points: ${h.fp}`)}><div class="d"><b>${esc(h.fp)}</b></div>Fabula</div>` : ""}
    ${m.gm ? `<span class="fui-gm" title="Items players can't see yet have a dashed purple outline">GM view</span>` : ""}
    <button type="button" class="fui-x" data-action="close" aria-label="Close inspect"><i class="fas fa-xmark"></i></button>
  </div>`;
}

// ── left column ─────────────────────────────────────────────────────────────

const STATUS_LABEL = { im: "Immune", rs: "Resist", ab: "Absorb", vu: "Weak" };

function left(m) {
  const h = m.hero;
  const stat = (k) => m.stats.find((s) => s.k === k);
  const badge = (kind, k, name) => { const s = stat(k); return `<div class="fui-sb${kind === "mdef" ? " is-mag" : ""}" ${tip(`${name}: ${s?.v ?? "unknown"}`)}>${defenseSVG(kind)}<b>${esc(s?.v ?? "–")}</b><em>${k}</em></div>`; };
  const wpn = h.weapons.map((w) => {
    const bar = w.pct === 100 ? "" : `<i style="${w.pct > 100 ? "left" : "right"}:50%;width:${Math.min(50, Math.abs(w.pct - 100) / 2)}%"></i>`;
    return `<div class="fui-wg ${w.cls}" ${tip(w.tip)}><span class="fui-wgi"><i class="fas ${esc(w.icon)}"></i></span><div class="fui-wgb">${bar}</div><b>${w.pct}%</b></div>`;
  }).join("");
  const status = !h.statuses.length ? `<div class="fui-note">No special status resistances.</div>` : Object.keys(STATUS_LABEL).map((code) => {
    const row = h.statuses.filter((s) => s.cls === code);
    return row.length ? `<div class="fui-strow"><span class="fui-sttag ${code}">${STATUS_LABEL[code]}</span><div class="fui-sts">${row.map((s) => `<span class="fui-stp" ${tip(s.tip)}>${s.img ? `<img src="${esc(s.img)}" alt="${esc(s.name)}">` : `<i class="fas fa-circle-question"></i>`}</span>`).join("")}</div></div>` : "";
  }).join("");
  return `<div class="fui-label">Vitals</div><div class="fui-vw"><div class="fui-vwrows">${vitalsRows(m, "fui-vrow")}</div><div class="fui-sbs">${badge("def", "DEF", "Defense")}${badge("mdef", "M.DEF", "Magic Defense")}</div></div>
    <div class="fui-label">Attributes</div><div class="fui-dcs">${m.stats.filter((s) => s.kind === "attr").map((s) => `<div class="fui-dc ${esc(s.cls)}" ${tip(s.tip)}><img src="${esc(s.icon)}" alt="${esc(s.k)}"><b>${esc(s.v)}</b></div>`).join("")}</div>
    <div class="fui-label">Affinities</div><div class="fui-affs">${m.affs.map((a) => `<div class="fui-aff ${esc(a.cls)}" ${tip(a.title)}><i class="fas ${esc(a.icon)}"></i><b>${esc(a.text)}</b></div>`).join("")}</div>
    <div class="fui-label">Weapon efficiency</div><div class="fui-wgs">${wpn}</div>
    <div class="fui-label">Status</div>${status}`;
}

// ── tabs ────────────────────────────────────────────────────────────────────

const filters = (list, on) => `<div class="fui-filters">${list.map(([k, label]) => `<button type="button" class="fui-fchip${on === k ? " on" : ""}" data-action="filter" data-key="${esc(k)}" aria-pressed="${on === k}">${esc(label)}</button>`).join("")}</div>`;

function counterRow(e) {
  const f = fraction(e.chip);
  return `<div class="fuh-ctr" data-eff="${esc(e.id)}"><img class="fui-ico" src="${esc(e.img)}" alt="" ${HIDE}><div><b>${esc(e.name)}</b>${f ? `<div class="t"><i style="width:${Math.max(0, Math.min(100, (f.v / f.m) * 100)).toFixed(1)}%"></i></div>` : ""}</div><strong>${esc(e.chip)}</strong></div>`;
}

const EFF_GROUPS = [["buffs", "Buffs", "g-good"], ["debuffs", "Debuffs", "g-bad"], ["other", "Counters", ""]];

function effectsPane(m, ui, kit) {
  const present = EFF_GROUPS.filter(([k]) => m.groups[k].length);
  if (!present.length) return `<div class="fui-note fui-note-top">No timed effects or counters. Always-on effects are under Passive.</div>`;
  const on = present.some(([k]) => k === ui.filter) ? ui.filter : "all";
  return filters([["all", "All"], ...present.map(([k, l]) => [k, `${l} ${m.groups[k].length}`])], on)
    + `<div class="fui-grid">${present.filter(([k]) => on === "all" || on === k).map(([k, l, cls]) =>
      `<div class="fui-grp ${cls}">${l} · ${m.groups[k].length}</div>${m.groups[k].map((e) => (k === "other" ? counterRow(e) : `<div class="fuh-e ${cls}">${kit.effRow(e)}</div>`)).join("")}`).join("")}</div>`;
}

const PASSIVE = [["gear", "From gear", "fa-shirt"], ["skill", "From skills", "fa-burst"], ["other", "Other", "fa-star"]];

function passivePane(m, ui, kit) {
  const rows = m.groups.passive;
  if (!rows.length) return `<div class="fui-note fui-note-top">Nothing always-on.</div>`;
  const present = PASSIVE.map(([k, l, i]) => [k, l, i, rows.filter((r) => r.from === k)]).filter((x) => x[3].length);
  const on = present.some(([k]) => k === ui.filter) ? ui.filter : "all";
  return filters([["all", `All ${rows.length}`], ...present.map(([k, l, , r]) => [k, `${l} ${r.length}`])], on)
    + present.filter(([k]) => on === "all" || on === k).map(([, l, i, r]) => `<div class="fui-label fui-actlabel"><i class="fas ${i}"></i>${l}</div><div class="fui-grid">${r.map(kit.effRow).join("")}</div>`).join("");
}

function equipDetail(slot) {
  const it = slot.item;
  if (!it) return `<div class="fuq-none"><i class="fas ${esc(slot.icon)}"></i>Nothing equipped here.</div>`;
  const set = it.set ? `<div class="fuq-sh"><i class="fas fa-gem"></i>${esc(it.set.name)} set<span>${it.set.worn} worn</span></div>`
    + it.set.tiers.map((t) => `<div class="fuq-set${t.on ? " on" : ""}"><b>${t.pieces} pieces</b><div>${safeHtml(t.html)}</div></div>`).join("") : "";
  return `<div class="fuq-top"><div class="fuq-big"><img src="${esc(it.img)}" alt="" ${HIDE}></div><div><div class="fuq-n">${esc(it.name)}</div>
      <div class="fuq-chips">${it.rarity ? `<span class="fuq-rar r-${esc(it.rarity.toLowerCase().replace(/[^a-z]/g, ""))}">${esc(it.rarity)}</span>` : ""}${it.martial ? "<span>Martial</span>" : ""}${it.chips.map((c) => `<span>${esc(c)}</span>`).join("")}</div></div></div>
    <div class="fuq-txt">${plain(it.desc) ? `<div class="fui-actd">${rich(it.desc)}</div>` : `<div class="fui-actd is-none">No special effect.</div>`}${set}</div>`;
}

/** The slot the Equipment tab shows; the first one when the picked key is gone. */
export const equipSlot = (m, ui) => m.hero.gear.find((g) => g.key === ui.eq) ?? m.hero.gear[0] ?? null;

function equipPane(m, ui) {
  const sel = equipSlot(m, ui);
  return `<div class="fuq-list">${m.hero.gear.map((g) => `<button type="button" class="fuq-row${g === sel ? " on" : ""}${g.item ? "" : " empty"}" data-action="equip" data-key="${esc(g.key)}" aria-pressed="${g === sel}" aria-label="${esc(g.label)}: ${esc(g.item?.name ?? "Empty")}">
      <i class="fas ${esc(g.icon)} fuq-sl"></i>${g.item ? `<img class="fuq-ic" src="${esc(g.item.img)}" alt="" ${HIDE}>` : `<span class="fuq-ic"></span>`}<span class="fuq-nm">${esc(g.item?.name ?? "Empty")}</span><img class="fuq-cur" src="${LEVELUP_CURSOR_SRC}" alt=""></button>`).join("")}</div>
    <div class="fuq-det">${sel ? equipDetail(sel) : ""}</div>`;
}

const KINDS = [["Attack", "fa-khanda"], ["Skill", "fa-burst"], ["Spell", "fa-wand-sparkles"], ["Passive", "fa-shield-halved"]];

function zeroBox(m, withTrigger) {
  const z = m.hero.zp;
  if (!z) return "";
  return `<div class="fuh-z"><div class="top">${segs(z.v, z.m, true)}<b>${esc(z.name)}</b><span class="s">${z.v >= z.m ? "Zero Power ready" : `Zero Power ${z.v} / ${z.m}`}</span></div>
    ${plain(z.desc) ? `<div class="tx">${rich(z.desc)}</div>` : ""}${withTrigger && m.hero.zpTrigger ? `<div class="tx tg"><b>Trigger</b>${rich(m.hero.zpTrigger)}</div>` : ""}</div>`;
}

function actionRow(a) {
  const cost = a.cost ? `<span class="fui-cost c-${esc(a.cost.cls)}"${a.cost.tip ? ` ${tip(a.cost.tip)}` : ""}>${esc(a.cost.text)}</span>` : "";
  return `<div class="fui-act"><img class="fui-acti" src="${esc(a.img)}" alt="" ${HIDE}><div class="fui-actb">
    <div class="fui-acttop"><span class="fui-actn">${esc(a.name)}</span>${cost}${a.tags.map((t) => `<span class="fuh-tag">${esc(t)}</span>`).join("")}${a.level ? `<span class="fui-dice">SL ${a.level}</span>` : ""}${a.meta ? `<span class="fui-dice">${esc(a.meta)}</span>` : ""}</div>
    ${plain(a.desc) ? `<div class="fui-actd">${rich(a.desc)}</div>` : a.kind === "Attack" ? "" : `<div class="fui-actd is-none">No description written.</div>`}</div></div>`;
}

function actionsPane(m, ui) {
  const all = m.hero.actions;
  const kinds = KINDS.filter(([k]) => all.some((a) => a.kind === k));
  if (!kinds.length) return zeroBox(m) || `<div class="fui-note fui-note-top">No actions recorded.</div>`;
  const on = kinds.some(([k]) => k === ui.filter) ? ui.filter : "all";
  const count = (k) => all.filter((a) => a.kind === k).length;
  return filters([["all", `All ${all.length}`], ...kinds.map(([k]) => [k, `${k}s ${count(k)}`])], on)
    + (on === "all" ? zeroBox(m) : "")
    + kinds.filter(([k]) => on === "all" || on === k).map(([k, icon]) => `<div class="fui-label fui-actlabel"><i class="fas ${icon}"></i>${k}s</div>${all.filter((a) => a.kind === k).map(actionRow).join("")}`).join("");
}

function bondCard(b) {
  const letter = b.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "?";
  return `<div class="fuh-b"><div class="p">${esc(letter)}${b.img ? `<img src="${esc(b.img)}" alt="" ${HIDE}>` : ""}</div><div>
    <div class="n"><b>${esc(b.name)}</b><span class="f">${b.feelings.map((f) => `<i class="fas ${esc(BOND_ICON[f] ?? "fa-circle")}${BOND_POSITIVE.has(f) ? "" : " ng"}" ${tip(cap(f))}></i>`).join("")}</span></div>
    <div class="r">${esc(b.rel) || "&nbsp;"}</div></div></div>`;
}

function profilePane(m) {
  const h = m.hero;
  return `${h.facts.length ? `<div class="fuh-id" style="grid-template-columns:repeat(${h.facts.length},minmax(0,1fr))">${h.facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}${zeroBox(m, true)}
    ${h.bonds.length ? `<div class="fui-label">Bonds · ${h.bonds.length}</div><div class="fuh-bd">${h.bonds.map(bondCard).join("")}</div>` : ""}`;
}

// ── card ────────────────────────────────────────────────────────────────────

export function heroTabs(m) {
  const h = m.hero, g = m.groups;
  return [
    { key: "effects", label: "Effects", count: String(g.buffs.length + g.debuffs.length + g.other.length), bad: g.debuffs.length > 0 },
    { key: "passive", label: "Passive", count: String(g.passive.length) },
    ...(h.gear.length ? [{ key: "equip", label: "Equipment", count: "" }] : []),
    ...(h.actions.length || h.zp ? [{ key: "actions", label: "Actions", count: String(h.actions.length) }] : []),
    ...(h.facts.length || h.bonds.length || h.zp ? [{ key: "profile", label: "Profile", count: "" }] : []),
  ];
}

export function heroPane(m, tab, ui, kit) {
  if (tab === "passive") return passivePane(m, ui, kit);
  if (tab === "equip") return equipPane(m, ui);
  if (tab === "actions") return actionsPane(m, ui);
  if (tab === "profile") return profilePane(m);
  return effectsPane(m, ui, kit);
}

/** The card's own class list. `is-enemy` = the shared tight left column. */
export function heroCardClass(m) {
  const st = stateOf(m);
  return `is-enemy is-hero${m.hero.pc ? "" : " is-guest"}${st ? ` is-${st}-card` : ""}${m.hero.statuses.length > 8 ? " is-manystatus" : ""}`;
}

export const heroHead = head;
export const heroLeft = left;

export function renderHeroPeek(m, hint, kit) {
  const h = m.hero;
  const top = h.classes.filter((c) => c.mastered).slice(0, 2).map((c) => c.name).join(", ") || h.classes[0]?.name || "";
  const sub = [h.level ? `Lv ${h.level}` : "", top || h.kindLine].filter(Boolean).join(" · ");
  const shown = m.affs.filter((a) => a.code !== "NA");
  return `<div class="fui-peek fuh-peek${h.pc ? "" : " is-guest"}${stateOf(m) ? ` is-${stateOf(m)}-card` : ""}">
    <div class="ph"><span class="fuh-crest sm">${portraitCrest(m, { size: 38, where: "peek" })}</span><div class="pt"><div class="fui-titleline"><div class="fui-pn">${esc(m.name)}</div><span class="fui-side ${esc(m.sideCls)}">${esc(m.sideLabel)}</span></div>${sub ? `<div class="fui-sub">${esc(sub)}</div>` : ""}</div></div>
    ${vitalsRows(m, "fui-prow")}
    ${shown.length ? `<div class="fui-pmini">${shown.map((a) => `<span class="fui-pa ${esc(a.cls)}"><i class="fas ${esc(a.icon)}"></i>${esc(a.text)}</span>`).join("")}</div>` : ""}
    ${m.peekIcons.length ? `<div class="fui-picons">${m.peekIcons.map((i) => `<img src="${esc(i.img)}" alt="${esc(i.name)}" title="${esc(i.name)}" ${HIDE}>`).join("")}</div>` : ""}
    <div class="fui-phint">${kit.kbd(hint.key)}${esc(hint.text)}</div>
  </div>`;
}

// ── styles (R = the inspect root's selector) ────────────────────────────────

export const heroCss = (R) => `
/* The hero card: evergreen + gold; a guest or summon is violet. */
${R} .is-hero{border-color:#1d4a40;box-shadow:0 0 0 1px rgba(255,255,255,.65) inset,0 0 0 3px #d7ad45,0 0 0 5px #123029,0 0 26px rgba(88,190,150,.28),0 10px 28px rgba(0,0,0,.5)}
${R} .is-hero .fui-corner{display:block}
${R} .is-hero .fui-head{background:radial-gradient(120% 180% at 0 0,rgba(255,231,160,.16),transparent 46%),linear-gradient(180deg,#2a6a58,#153f36);border-bottom:2px solid #e2b64a;padding:9px 18px 9px 14px;min-height:88px}
${R} .is-hero.is-guest{border-color:#43316e;box-shadow:0 0 0 1px rgba(255,255,255,.65) inset,0 0 0 2px #c9a44a,0 10px 28px rgba(0,0,0,.5)}
${R} .is-hero.is-guest .fui-corner{display:none}
${R} .is-hero.is-guest .fui-head{background:linear-gradient(180deg,#5b4692,#35265f);border-bottom-color:#c9a44a}
${R} .is-hero .fui-name{color:#fbf1d8;font-size:27px}
${R} .is-hero .fui-sub{color:#e0d3b4}
${R} .is-hero .fui-rankword{color:#f3d98c;letter-spacing:.14em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2}
${R} .is-hero .fui-side{background:rgba(255,255,255,.16);color:#e6f5dc}
${R} .is-hero .fui-head .fui-gm{color:#e9dcff}
${R} .fuh-crest{flex:none;line-height:0;width:66px;height:72px}
${R} .fuh-crest.sm{width:38px;height:auto}
${R} .fuh-crest svg{display:block;filter:drop-shadow(0 2px 2px rgba(0,0,0,.45));overflow:visible}
${R} .is-ko-card .fuh-crest image{filter:grayscale(1) brightness(.7)}
${R} .is-crisis-card .fuh-rim{stroke:#ffb347;animation:fuh-crisis 1.5s ease-in-out infinite}
@keyframes fuh-crisis{50%{stroke:#ff6a3a}}
${R} .fuh-cls{display:flex;gap:5px;margin-top:5px;overflow:hidden}
${R} .fuh-c{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;font-size:11.5px;font-weight:700;background:rgba(0,0,0,.22);color:#dbe6d6;white-space:nowrap;flex:none}
${R} .fuh-c.ms{background:linear-gradient(180deg,#f0d284,#c99a37);color:#2f2208}
${R} .fuh-c i{font-size:10.5px}
${R} .fuh-fp{flex:none;display:grid;justify-items:center;gap:1px;color:#f1e5c8;font-size:10.5px;line-height:1.1}
${R} .fuh-fp .d{position:relative;width:36px;height:36px;display:grid;place-items:center}
${R} .fuh-fp .d::before{content:"";position:absolute;inset:5px;transform:rotate(45deg);background:linear-gradient(135deg,#ffe9a8,#d39b2a);border:1.5px solid #5a3b08;box-shadow:0 0 0 1px #ffe9a8}
${R} .fuh-fp b{position:relative;font-size:15px;font-weight:800;color:#2f2208}
${R} .fuh-st{flex:none;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:3px 10px;border-radius:6px}
${R} .fuh-st.crisis{background:#f0a33a;color:#3a1c02}
${R} .fuh-st.ko{background:#2c2620;color:#d8ccb6}
${R} .is-hero .fui-left{padding-top:3px}
${R} .is-hero .fui-left .fui-label{margin:5px 0 3px}
${R} .is-hero .fui-vw .fui-vrow{margin:2px 0;height:18px}
${R} .is-hero .fui-bar{height:10px;box-shadow:0 0 0 1px rgba(58,50,40,.12) inset}
${R} .is-hero .fui-bar>i.is-over{background:${overflowGradient("90deg")}}
${R} .is-hero .fui-sbs{gap:4px}
${R} .is-hero .fui-sb{width:40px}
${R} .is-hero .fui-sb svg{width:40px;height:47px}
${R} .is-hero .fui-sb b{top:13px;font-size:17px}
${R} .fuh-seg{display:flex;gap:2px;height:10px}
${R} .fuh-seg i{flex:1;border-radius:2px;background:rgba(58,50,40,.15)}
${R} .fuh-seg i.on{background:linear-gradient(180deg,#f5c266,#d58a1f)}
${R} .fuh-seg.zp{gap:4px;align-items:center;height:14px}
${R} .fuh-seg.zp i{flex:none;width:9px;height:9px;transform:rotate(45deg);border-radius:1px;border:1.5px solid #b7935a;background:transparent;margin:0 1px}
${R} .fuh-seg.zp i.on{background:linear-gradient(135deg,#ffd95a,#f07b18);border-color:#b7560a}
${R} .fuh-seg.zp.rdy i{box-shadow:0 0 6px rgba(255,160,40,.9)}
${R} .fuh-rdy{color:#b8560a}
${R} .is-hero .fui-dc.is-down::after,${R} .is-hero .fui-dc.is-up::after{content:"";border:4px solid transparent;margin-left:-2px}
${R} .is-hero .fui-dc.is-down{background:#f6d9d3}
${R} .is-hero .fui-dc.is-down::after{border-top-color:#a3261b;border-bottom:0}
${R} .is-hero .fui-dc.is-up{background:#dcebd7}
${R} .is-hero .fui-dc.is-up::after{border-bottom-color:#24692c;border-top:0}
${R} .is-hero .aff-ab{background:#dcebd7}
/* Many resistances: the column tightens instead of growing. */
${R} .is-manystatus .fui-aff{height:21px}
${R} .is-manystatus .fui-wg{height:15px}
${R} .is-manystatus .fui-left .fui-label{margin:3px 0 1px}
${R} .is-hero .fui-tabs{padding-left:10px;padding-right:10px}
${R} .is-hero .fui-tab{padding:0 8px;font-size:11.5px;letter-spacing:.04em;gap:5px}
${R} .is-hero .fui-tabkeys{gap:2px}
${R} .fuh-e{min-width:0;border-radius:8px}
${R} .fuh-e.g-bad{background:#f6e3dd}
${R} .fuh-e.g-good{background:#e8f0e0}
${R} .fuh-e .fui-eff{background:none}
${R} .fuh-ctr{grid-column:1/-1;display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:9px;align-items:center;padding:5px 8px;border-radius:8px;background:rgba(213,182,122,.2);cursor:help}
${R} .fuh-ctr b{font-size:12.5px;font-weight:700}
${R} .fuh-ctr .t{height:7px;border-radius:4px;background:rgba(59,42,25,.13);margin-top:4px;overflow:hidden}
${R} .fuh-ctr .t i{display:block;height:100%;background:linear-gradient(90deg,#e0a23a,#ffd06a)}
${R} .fuh-ctr>strong{font-size:15px;font-weight:800;font-variant-numeric:tabular-nums}
${R} .fuh-tag{font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:4px;background:#efe0b4;color:#7a4e08}
${R} .is-hero .fui-acti{object-fit:contain}
${R} .fuh-z{border:1.5px solid #d7a63c;border-radius:10px;background:linear-gradient(100deg,#fff3cf,#f6dda4);padding:9px 12px;margin-bottom:9px}
${R} .fuh-z .top{display:flex;align-items:center;gap:9px}
${R} .fuh-z .top b{font-size:15px;font-weight:800}
${R} .fuh-z .top .s{margin-left:auto;font-size:12px;font-weight:800;color:#8a4a05;white-space:nowrap}
${R} .fuh-z .tx{font-size:12.5px;line-height:1.42;color:#4a3a1c;margin-top:4px}
${R} .fuh-z .tx p{margin:0;text-align:left!important}
${R} .fuh-z .tg{margin-top:6px;padding-top:6px;border-top:1px solid rgba(160,112,30,.35)}
${R} .fuh-z .tg>b{font-size:11px;letter-spacing:.06em;color:#8a4a05;margin-right:6px}
${R} .fuh-z .tg p{display:inline}
${R} .fuh-id{display:grid;gap:6px;margin-bottom:10px}
${R} .fuh-id div{padding:7px 10px;border-radius:8px;background:rgba(59,42,25,.055)}
${R} .fuh-id span{display:block;font-size:11px;color:var(--ink-soft);font-weight:700}
${R} .fuh-id b{font-size:13.5px;line-height:1.25;display:block}
${R} .fuh-bd{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
${R} .fuh-b{display:grid;grid-template-columns:42px minmax(0,1fr);gap:9px;padding:6px 8px;border-radius:8px;background:rgba(59,42,25,.05);align-items:center}
${R} .fuh-b>div{min-width:0}
${R} .fuh-b .p{position:relative;width:42px;height:42px;border-radius:8px;overflow:hidden;background:#ddd0b4;display:grid;place-items:center;font-weight:800;color:#6a5d4c;font-size:18px;box-shadow:0 0 0 1.5px #b7935a}
${R} .fuh-b .p img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top;display:block;border:0}
${R} .fuh-b .n{display:flex;align-items:center;gap:6px}
${R} .fuh-b .n b{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
${R} .fuh-b .r{font-size:11.5px;color:var(--ink-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${R} .fuh-b .f{display:flex;gap:3px;margin-left:auto;flex:none}
${R} .fuh-b .f i{width:18px;height:18px;border-radius:4px;display:grid;place-items:center;font-size:10px;background:#dcebd7;color:#24692c}
${R} .fuh-b .f i.ng{background:#f6d9d3;color:#a3261b}
/* Equipment: a JRPG equip list, icon + name only; the picked slot reads below. */
${R} .fui-pane.is-equip{display:flex;flex-direction:column;overflow:hidden;gap:9px}
${R} .fuq-list{flex:none;padding:4px 24px 4px 4px}
${R} .fuq-row{position:relative;display:grid;grid-template-columns:20px 26px minmax(0,1fr);gap:9px;align-items:center;width:100%;height:32px;min-height:0;padding:0 10px 0 8px;border:0;border-bottom:1px solid rgba(122,106,85,.32);border-radius:0;background:transparent;font:inherit;line-height:1.2;color:var(--ink);text-align:left;cursor:pointer}
${R} .fuq-row:not(.on):hover{background:rgba(240,196,92,.18)}
${R} .fuq-row.on{background:linear-gradient(90deg,rgba(240,196,92,.28),rgba(240,196,92,.75))}
${R} .fuq-row.on::before{content:"";position:absolute;left:0;right:0;top:0;bottom:-1px;border-top:1px solid #d7a63c;border-bottom:1px solid #d7a63c}
${R} .fuq-cur{position:absolute;right:-24px;top:50%;width:32px;height:32px;object-fit:contain;transform:translateY(-50%);visibility:hidden;border:0}
${R} .fuq-row.on .fuq-cur{visibility:visible;animation:fuq-bob 900ms ease-in-out infinite}
@keyframes fuq-bob{50%{transform:translate(-4px,-50%)}}
${R} .fuq-sl{font-size:12.5px;text-align:center;color:#9a8a70}
${R} .fuq-row.on .fuq-sl{color:#7a4e08}
${R} .fuq-ic{width:26px;height:26px;object-fit:contain;display:block;border:0}
${R} .fuq-nm{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${R} .fuq-row.empty .fuq-nm{color:#9a8a70;font-weight:500}
${R} .fuq-det{flex:1;min-height:0;overflow-y:auto;padding:11px 13px 10px;border:2px solid #7a6a55;border-radius:9px;background:linear-gradient(180deg,#fbf6ea,#efe5cd);box-shadow:0 0 0 1px #d5b67a inset;scrollbar-width:thin;scrollbar-color:rgba(58,50,40,.35) transparent}
${R} .fuq-det.in>*{animation:fui-cutin 160ms ease-out}
${R} .fuq-top{display:grid;grid-template-columns:46px minmax(0,1fr);gap:11px;align-items:center;padding-bottom:8px;border-bottom:1px solid rgba(122,106,85,.3)}
${R} .fuq-big{width:46px;height:46px;border-radius:8px;border:2px solid #a89a84;display:grid;place-items:center;background:rgba(59,42,25,.07)}
${R} .fuq-big img{width:38px;height:38px;object-fit:contain;display:block;border:0}
${R} .fuq-n{font-size:16px;font-weight:800;line-height:1.15}
${R} .fuq-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
${R} .fuq-chips span{font-size:11.5px;font-weight:700;padding:1px 7px;border-radius:5px;background:rgba(59,42,25,.09);color:#4b3517}
${R} .fuq-chips .fuq-rar{color:#fff;background:#857963;font-size:11px;font-weight:800}
${R} .fuq-chips .r-uncommon{background:#357a41}
${R} .fuq-chips .r-rare{background:#2f6fc4}
${R} .fuq-chips .r-epic{background:#8746b8}
${R} .fuq-chips .r-legendary{background:#a5670a}
${R} .fuq-txt{padding-top:6px}
${R} .fuq-txt .fui-actd{font-size:13px;margin:0}
${R} .fuq-sh{display:flex;align-items:center;gap:7px;margin:9px 0 5px;font-size:12px;font-weight:800;color:#6a5d4c}
${R} .fuq-sh i{color:#8a6a2c}
${R} .fuq-sh span{margin-left:auto}
${R} .fuq-set{display:grid;grid-template-columns:66px minmax(0,1fr);gap:8px;padding:7px 10px;border-radius:8px;margin-bottom:5px;background:rgba(59,42,25,.04);font-size:12.5px;line-height:1.42;color:#7d715e}
${R} .fuq-set.on{background:#e8f0e0;color:#3a4a32}
${R} .fuq-set>b{font-size:11.5px}
${R} .fuq-set.on>b{color:#24692c}
${R} .fuq-set ul{margin:0;padding:0;list-style:none}
${R} .fuq-set p{margin:0}
${R} .fuq-none{display:grid;place-items:center;align-content:center;gap:8px;height:100%;color:#8a7d6a;font-size:13px}
${R} .fuq-none i{font-size:22px}
${R} .fuh-peek{border-color:#1d4a40;box-shadow:0 0 0 1px rgba(255,255,255,.7) inset,0 0 0 2px #d7ad45,0 10px 28px rgba(0,0,0,.5)}
${R} .fuh-peek.is-guest{border-color:#43316e}
${R} .fuh-peek .ph{display:flex;align-items:center;gap:9px}
${R} .fuh-peek .pt{flex:1;min-width:0}
${R} .fuh-peek .fui-sub{font-size:11.5px;margin:0}
${R} .fuh-peek .fui-prow{grid-template-columns:22px minmax(0,1fr) 62px}
@media (prefers-reduced-motion: reduce){${R} .fuh-rim,${R} .fuq-row.on .fuq-cur,${R} .fuq-det.in>*{animation:none!important}}
`;
