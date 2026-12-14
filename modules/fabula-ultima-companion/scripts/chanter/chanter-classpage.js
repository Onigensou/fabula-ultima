/**
 * Chanter — the Songbook page (Party Menu → Class; approved HUD mockup r2 songbook.js).
 *   Keys:  gems in a jewel case (book keys dimmed until learned, custom keys from the sheet), detail = the key's table
 *          and what each known tone does in it.
 *   Tones: sheet-music pages, detail = the book text.
 *   Theme Song (with the skill): the record sleeve; name, key and the track that plays while it does.
 * Learn picks owed by Magichant's SL (learnState) are made here by drag (onto the banner) or Enter: they add a row to
 * the character sheet's Chanter tab (chanter_key_list / chanter_tone_list), the same place a GM would type it.
 */
import * as R from "./chanter-rules.js";
import { gem, vinylSVG, TONE_SHORT, toneText, wheelKeys, ensureCss, play as playSfx, SND } from "./chanter-ui.js";
import { registerClassPage } from "../shared/class-pages.js";

const NS = R.NS;
const BOOK_TEXT_TONE = (t) => `<p>${toneText(t, null)}</p>`;

function page(api) {
  const actor = api.actor;
  const L = R.learnState(actor);
  const theme = R.themeOf(actor);
  return { actor, L, known: L.keys, tones: L.tones, all: wheelKeys(L.keys), theme, canEdit: actor.isOwner, esc: api.esc, kb: api.kbd };
}
const owedText = (L) => {
  if (!L.owedTotal) return "";
  if (L.needKey && L.needTone) return "learn 1 key and 1 tone";
  if (L.needKey) return "learn 1 key";
  if (L.needTone) return "learn 1 tone";
  return `learn ${L.owedTotal} key${L.owedTotal > 1 ? "s or tones" : " or tone"}`;
};
const canLearnKey = (P) => P.L.owedTotal > 0 && !(P.L.needTone && !P.L.needKey && P.L.owedTotal === 1);
const canLearnTone = (P) => P.L.owedTotal > 0 && !(P.L.needKey && !P.L.needTone && P.L.owedTotal === 1);

function pending(P) {
  if (!P.L.owedTotal || !P.canEdit) return "";
  return `<div class="sb-pend" data-sbdrop="learn"><img src="${P.esc(R.ICON.magichant)}" alt=""><span><b>Magichant SL ${P.L.sl}: ${owedText(P.L)}</b><small>Drag a dim gem or page onto this banner, or pick it and press Enter.</small></span></div>`;
}
function selOf(api, P) {
  const s = api.pv.sel ??= {};
  if (api.tab === "keys" && !P.all.some((k) => k.id === s.keys)) s.keys = (P.known[0] ?? P.all[0])?.id;
  if (api.tab === "tones" && !R.TONES.includes(s.tones)) s.tones = P.tones[0] ?? R.TONES[0];
  return s[api.tab];
}

function keysLeft(api, P) {
  const sel = selOf(api, P), E = P.esc;
  const cells = P.all.map((k) => {
    const kn = P.known.some((x) => x.id === k.id);
    const star = P.theme?.key && P.theme.key.toLowerCase() === k.name.toLowerCase();
    return `<div class="sb-gem pm-hit${kn ? "" : " dim"}${sel === k.id ? " is-sel" : ""}${api.pv.landed === k.id ? " landed" : ""}" data-action="sb-sel" data-id="${E(k.id)}" ${!kn && P.canEdit && canLearnKey(P) ? `data-sbdrag="key:${E(k.id)}"` : ""} style="--kc:${E(k.col)}">${gem(k, 46)}<b>${E(k.name)}</b><small>${R.Cap(k.type)}</small>${star ? '<span class="kw-star">★</span>' : ""}${k.custom ? '<span class="sb-cust">custom</span>' : ""}</div>`;
  }).join("");
  return `${pending(P)}<div class="sb-case">${cells}</div><div class="pm-section"><span>Learned</span><b>${P.known.length}</b></div>`;
}
function keysRight(api, P) {
  const E = P.esc, k = P.all.find((x) => x.id === selOf(api, P));
  if (!k) return `<div class="pm-empty">No keys.</div>`;
  const kn = P.known.some((x) => x.id === k.id);
  const verses = P.tones.map((t) => `<li><b>${t}</b>: ${E(toneText(t, k))}</li>`).join("");
  const learn = !kn && P.canEdit && canLearnKey(P) ? `<div class="row"><button type="button" class="pm-btn pm-hit" data-action="sb-learn">Learn ${E(k.name)} ${P.kb("Enter")}</button></div>` : "";
  return `<div class="pm-detail-head">${gem(k, 56)}<div><div class="pm-detail-name">${E(k.name)}</div><div class="pm-sub">${kn ? "Key · learned" : "Key · not learned"}${k.custom ? " · custom (from the sheet)" : ""}</div></div></div>
    <div class="cp-detail"><table class="sb-tb"><tr><th>Damage type</th><td>${R.Cap(k.type)}</td></tr><tr><th>Status effect</th><td>${R.statusLabel(k.status)}</td></tr><tr><th>Attribute</th><td>${R.ATTR[k.attr]?.label ?? k.attr}</td></tr><tr><th>Recovery</th><td>${k.rec === "mp" ? "Mind Points" : "Hit Points"}</td></tr></table>
    ${kn ? (P.tones.length ? `<p><b>Your tones in this key</b></p><ul class="cp-ul">${verses}</ul>` : "") : `<p class="pm-sub">${P.L.owedTotal ? "Learn it with your pending Magichant pick." : "Take Magichant again at Level Up to learn a key or a tone."}</p>`}${learn}</div>`;
}
function tonesLeft(api, P) {
  const sel = selOf(api, P), E = P.esc;
  const cells = R.TONES.map((t) => {
    const kn = P.tones.includes(t);
    return `<div class="sb-sheet pm-hit${kn ? "" : " dim"}${sel === t ? " is-sel" : ""}${api.pv.landed === t ? " landed" : ""}" data-action="sb-sel" data-id="${t}" ${!kn && P.canEdit && canLearnTone(P) ? `data-sbdrag="tone:${t}"` : ""}><span class="sb-lines"></span><img src="${E(R.ICON[t])}" alt=""><b>${t}</b><small>${TONE_SHORT[t]}</small></div>`;
  }).join("");
  return `${pending(P)}<div class="sb-sheets">${cells}</div><div class="pm-section"><span>Learned</span><b>${P.tones.length} / 7</b></div>`;
}
function tonesRight(api, P) {
  const t = selOf(api, P), kn = P.tones.includes(t), E = P.esc;
  const learn = !kn && P.canEdit && canLearnTone(P) ? `<div class="row"><button type="button" class="pm-btn pm-hit" data-action="sb-learn">Learn ${t} ${P.kb("Enter")}</button></div>` : "";
  return `<div class="pm-detail-head"><img src="${E(R.ICON[t])}" alt=""><div><div class="pm-detail-name">${t}</div><div class="pm-sub">Tone · ${kn ? "learned" : "not learned"}</div></div></div>
    <div class="cp-detail"><p>${E(toneText(t, null))}</p><p class="pm-sub">The 【】 parts come from the key you sing it in.</p>${learn}</div>`;
}

function tracks() {
  const out = [];
  for (const pl of game.playlists ?? []) for (const s of pl.sounds) out.push({ name: s.name, from: pl.name });
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
function themeLeft(api, P) {
  const E = P.esc, t = P.theme ?? { name: "Theme Song", key: "" };
  const k = P.known.find((x) => x.name.toLowerCase() === String(t.key).toLowerCase()) ?? { col: "#9a8f7c", type: "" };
  return `<div class="sb-sleeve" style="--kc:${E(k.col)}"><div class="sb-cover"><span class="sb-cover-art"></span>${k.name ? gem(k, 52) : ""}<b>${E(t.name)}</b><small>${k.name ? `${E(k.name)} key` : "no key yet"}</small></div><div class="sb-disc">${vinylSVG(k.col, 210)}</div></div>
    <p class="sb-note">${k.name ? `Once per battle, after a verse in the ${E(k.name)} key, you're asked to start it.` : "Pick the key it plays in."}</p>`;
}
function themeRight(api, P) {
  const E = P.esc, t = P.theme ?? { name: "Theme Song", key: "", track: "" };
  if (!P.canEdit) return `<div class="cp-detail"><div class="pm-detail-name">${E(t.name)}</div><p>${t.key ? `${E(t.key)} key` : ""}${t.track ? ` · ${E(t.track)}` : ""}</p></div>`;
  const draft = api.pv.themeName ?? t.name;
  const list = tracks();
  const q = String(api.pv.trackQ ?? "").toLowerCase();
  const shown = [{ name: "", from: "" }, ...list.filter((x) => !q || x.name.toLowerCase().includes(q) || x.from.toLowerCase().includes(q)).slice(0, 40)];
  return `<div class="cp-detail"><span class="pm-label">Name</span><input type="text" class="pm-search sb-name" maxlength="40" value="${E(draft)}">
    <p><span class="pm-label">Key</span></p><div class="row">${P.known.map((k) => `<span class="sb-kpick pm-hit${t.key.toLowerCase() === k.name.toLowerCase() ? " is-on" : ""}" data-action="sb-tkey" data-id="${E(k.name)}" style="--kc:${E(k.col)}">${gem(k, 30)}${E(k.name)}</span>`).join("") || `<span class="pm-sub">Learn a key first.</span>`}</div>
    <p><span class="pm-label">Music while it plays</span></p><input type="text" class="pm-search sb-trackq" placeholder="Search tracks" value="${E(api.pv.trackQ ?? "")}">
    <div class="sb-tracks">${shown.map((x) => `<div class="sb-track pm-hit${(t.track || "") === x.name ? " is-on" : ""}" data-action="sb-track" data-id="${E(x.name)}"><span>${x.name ? "▶" : ""}</span><b>${x.name ? E(x.name) : "No track (keep the battle music)"}</b>${x.from ? `<small>${E(x.from)}</small>` : ""}</div>`).join("")}</div>
    <p class="pm-sub">Tracks come from the world's playlists. The choice applies on every client.</p></div>`;
}

async function saveTheme(api, patch) {
  const cur = api.actor.getFlag(NS, "chanter.theme") ?? {};
  const t = R.themeOf(api.actor) ?? {};
  await api.actor.setFlag(NS, "chanter.theme", { name: t.name ?? "Theme Song", key: t.key ?? "", track: t.track ?? "", ...cur, ...patch });
}
async function learn(api, P, id) {
  if (!P.canEdit || !P.L.owedTotal) return;
  const nextKey = (tbl) => { const ks = Object.keys(tbl ?? {}).map(Number).filter(Number.isFinite); return String(ks.length ? Math.max(...ks) + 1 : 0); };
  const props = api.actor.system?.props ?? {};
  if (api.tab === "keys") {
    const k = P.all.find((x) => x.id === id);
    if (!k || P.known.some((x) => x.id === k.id) || !canLearnKey(P)) return;
    const row = { $deleted: false, chanter_key_name: k.name, chanter_key_type: k.type, chanter_key_status_effect: k.status, chanter_key_attribute: k.attr, chanter_key_recovery: k.rec };
    await api.actor.update({ [`system.props.chanter_key_list.${nextKey(props.chanter_key_list)}`]: row });
    api.pv.landed = k.id; api.pv.sel.keys = k.id;
    api.toast(`Learned the ${k.name} key`);
  } else if (api.tab === "tones") {
    if (!R.TONES.includes(id) || P.tones.includes(id) || !canLearnTone(P)) return;
    await api.actor.update({ [`system.props.chanter_tone_list.${nextKey(props.chanter_tone_list)}`]: { $deleted: false, chanter_tone_name: id, chanter_tone_effect: BOOK_TEXT_TONE(id) } });
    api.pv.landed = id; api.pv.sel.tones = id;
    api.toast(`Learned the ${id} tone`);
  } else return;
  playSfx(SND.theme, 0.5);
  api.render();
  setTimeout(() => { api.pv.landed = ""; }, 700);
}

const CSS = `
.fu-cls-chanter .sb-pend { display: flex; gap: 10px; align-items: center; margin: 0 4px 10px; padding: 8px 12px; border-radius: 12px; background: #fff1c8; border: 2px dashed #c99a3a; }
.fu-cls-chanter .sb-pend.want { box-shadow: 0 0 0 3px #e8b44c, 0 0 14px rgba(232,180,76,.8); }
.fu-cls-chanter .sb-pend img { width: 36px; height: 36px; border-radius: 8px; border: 0; } .fu-cls-chanter .sb-pend b { display: block; font-size: 15px; } .fu-cls-chanter .sb-pend small { color: var(--ink-soft); font-size: 12.5px; }
.fu-cls-chanter .sb-case { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; padding: 12px; border-radius: 14px; background: linear-gradient(180deg, #2a1f33, #1c1424); box-shadow: inset 0 0 0 2px #b7935a, inset 0 6px 14px rgba(0,0,0,.5); }
.fu-cls-chanter .sb-gem { position: relative; display: grid; justify-items: center; gap: 2px; padding: 8px 2px 6px; border-radius: 12px; background: rgba(255,255,255,.06); cursor: pointer; color: #f6ebd3; touch-action: none; }
.fu-cls-chanter .sb-gem b { font-size: 13px; } .fu-cls-chanter .sb-gem small { font-size: 11px; color: #cdbb98; }
.fu-cls-chanter .sb-gem.dim .fu-ch-gem { filter: grayscale(1) brightness(.55); } .fu-cls-chanter .sb-gem.dim { color: #8a7d96; }
.fu-cls-chanter .sb-gem.is-sel { background: rgba(255,255,255,.14); box-shadow: 0 0 0 2px var(--kc), 0 0 14px var(--kc); }
.fu-cls-chanter .sb-gem:not(.dim):hover .fu-ch-gem { animation: fuChWob .55s ease; }
.fu-cls-chanter .sb-cust { position: absolute; top: 2px; left: 4px; font-size: 9.5px; font-weight: 800; padding: 0 5px; border-radius: 99px; background: #e07ab8; color: #1b1020; }
.fu-cls-chanter .kw-star { position: absolute; top: 2px; right: 8px; color: #e8b44c; font-size: 16px; }
.fu-cls-chanter .sb-sheets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; padding: 6px 4px; }
.fu-cls-chanter .sb-sheet { position: relative; display: grid; justify-items: center; gap: 3px; padding: 16px 6px 10px; border-radius: 4px 14px 4px 4px; background: #fffdf6; box-shadow: 0 0 0 1px #c9b28a, 3px 4px 0 #e6d9bd; cursor: pointer; overflow: hidden; touch-action: none; }
.fu-cls-chanter .sb-lines { position: absolute; left: 8px; right: 8px; top: 8px; height: 26px; background: repeating-linear-gradient(#cdbb98 0 1px, transparent 1px 6px); opacity: .7; }
.fu-cls-chanter .sb-sheet img { position: relative; width: 44px; height: 44px; border-radius: 9px; box-shadow: 0 0 0 1px #6a5a44; border: 0; }
.fu-cls-chanter .sb-sheet b { font-size: 15px; } .fu-cls-chanter .sb-sheet small { font-size: 12px; color: var(--ink-soft); }
.fu-cls-chanter .sb-sheet.dim { filter: grayscale(1) opacity(.5); } .fu-cls-chanter .sb-sheet.is-sel { box-shadow: 0 0 0 3px var(--gold-2), 3px 4px 0 #e6d9bd, 0 0 14px var(--glow); }
.fu-cls-chanter .sb-gem.landed, .fu-cls-chanter .sb-sheet.landed { animation: fuChLand .6s cubic-bezier(.3,1.5,.5,1); }
.fu-cls-chanter .sb-sleeve { position: relative; height: 300px; margin: 6px 4px; }
.fu-cls-chanter .sb-cover { position: absolute; left: 10px; top: 20px; z-index: 2; width: 250px; height: 250px; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; padding-bottom: 22px; box-sizing: border-box; overflow: hidden;
  background: linear-gradient(160deg, #2a1f33, #120c18); border: 3px solid #b7935a; box-shadow: 0 10px 24px rgba(0,0,0,.45); color: #f6ebd3; }
.fu-cls-chanter .sb-cover-art { position: absolute; inset: 20px 20px 90px; border-radius: 50%; background: var(--kc); filter: blur(22px); opacity: .6; }
.fu-cls-chanter .sb-cover b { position: relative; font: italic 900 24px Signika, sans-serif; } .fu-cls-chanter .sb-cover small { position: relative; color: #cdbb98; }
.fu-cls-chanter .sb-disc { position: absolute; left: 150px; top: 40px; z-index: 1; } .fu-cls-chanter .sb-disc svg { animation: fuChSpin 6s linear infinite; }
.fu-cls-chanter .sb-note { margin: 0 6px; color: var(--ink-soft); font-size: 14px; }
.fu-cls-chanter .sb-tb { border-collapse: collapse; width: 100%; margin-top: 6px; font-size: 15px; } .fu-cls-chanter .sb-tb th { text-align: left; color: var(--ink-soft); font-weight: 700; padding: 4px 10px 4px 0; width: 40%; background: none; }
.fu-cls-chanter .sb-tb td { padding: 4px 0; font-weight: 700; } .fu-cls-chanter .sb-tb tr + tr { border-top: 1px dashed rgba(112,74,29,.3); }
.fu-cls-chanter .sb-kpick { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 3px; border-radius: 99px; border: 2px solid transparent; background: #fffaf0; font-weight: 700; cursor: pointer; }
.fu-cls-chanter .sb-kpick.is-on { border-color: var(--kc); box-shadow: 0 0 10px var(--kc); }
.fu-cls-chanter .sb-tracks { display: grid; gap: 4px; margin-top: 6px; max-height: 260px; overflow: auto; }
.fu-cls-chanter .sb-track { display: grid; grid-template-columns: 18px 1fr; align-items: center; gap: 2px 8px; padding: 6px 10px; border-radius: 10px; background: #fffaf0; border: 1px solid #d6c4a2; cursor: pointer; }
.fu-cls-chanter .sb-track small { grid-column: 2; color: var(--ink-soft); font-size: 12px; } .fu-cls-chanter .sb-track.is-on { border-color: var(--gold-2); box-shadow: 0 0 0 2px var(--gold-1); }
.fu-ch-ghost .fu-ch-gem { --gs: 46px; }
@media (prefers-reduced-motion: reduce) { .fu-cls-chanter * { animation: none !important; } }
`;

function mountDrag(api) {
  const root = api.root();
  const host = root?.querySelector?.(".fu-cls-chanter");
  if (!host || host.__sbd) return;
  host.__sbd = true;
  host.addEventListener("pointerdown", (e) => {
    const d = e.target.closest("[data-sbdrag]");
    if (!d || e.button > 0) return;
    const [kind, id] = d.dataset.sbdrag.split(":");
    let g = null;
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev) => {
      if (!g) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
        g = document.createElement("div"); g.className = "fu-ch-ghost";
        const P = page(api);
        g.innerHTML = kind === "key" ? gem(P.all.find((k) => k.id === id), 46) : `<img src="${api.esc(R.ICON[id])}" alt="">`;
        document.body.appendChild(g);
        root.querySelector(".sb-pend")?.classList.add("want");
      }
      g.style.left = `${ev.clientX}px`; g.style.top = `${ev.clientY}px`;
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      if (!g) return;
      g.remove();
      root.querySelector(".sb-pend")?.classList.remove("want");
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", eat, true), 0);
      if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".sb-pend")) learn(api, page(api), id);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
  });
}

registerClassPage({
  id: "chanter",
  label: "Songbook",
  css: CSS,
  applies: (actor) => actor?.type === "character" && R.magichantSl(actor) > 0,
  tabs: (actor) => [{ id: "keys", label: "Keys" }, { id: "tones", label: "Tones" }, ...(R.themeOf(actor) ? [{ id: "theme", label: "Theme Song" }] : [])],
  enter(api) { ensureCss(); api.pv.sel = {}; api.pv.landed = ""; },
  detailKey: (api) => String(api.pv.sel?.[api.tab] ?? ""),
  left(api) { const P = page(api); return api.tab === "tones" ? tonesLeft(api, P) : api.tab === "theme" ? themeLeft(api, P) : keysLeft(api, P); },
  right(api) { const P = page(api); return api.tab === "tones" ? tonesRight(api, P) : api.tab === "theme" ? themeRight(api, P) : keysRight(api, P); },
  actions(api) {
    const P = page(api);
    if (!P.canEdit || api.tab === "theme") return [];
    const sel = selOf(api, P);
    const can = api.tab === "keys" ? canLearnKey(P) && !P.known.some((k) => k.id === sel) : canLearnTone(P) && !P.tones.includes(sel);
    return can ? [{ key: "Enter", label: "Learn", icon: "fa-music" }] : [];
  },
  mount(api) {
    mountDrag(api);
    const root = api.root();
    const nameInp = root?.querySelector?.(".fu-cls-chanter input.sb-name");
    if (nameInp && !nameInp.__sb) { nameInp.__sb = true; nameInp.addEventListener("change", async () => { const v = nameInp.value.trim(); if (v) { await saveTheme(api, { name: v }); delete api.pv.themeName; api.toast("Theme renamed"); api.render(); } }); }
    const q = root?.querySelector?.(".fu-cls-chanter input.sb-trackq");
    if (q && !q.__sb) { q.__sb = true; q.addEventListener("input", () => { api.pv.trackQ = q.value; clearTimeout(q.__t); q.__t = setTimeout(() => { api.render(); setTimeout(() => { const n = api.root()?.querySelector?.(".fu-cls-chanter input.sb-trackq"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 0); }, 250); }); }
  },
  input(api, ev) { if (ev.target?.classList?.contains("sb-name")) api.pv.themeName = ev.target.value; },
  key(api, k, ev) {
    const t = ev?.target;
    if (t?.classList?.contains("sb-name") || t?.classList?.contains("sb-trackq")) {
      if (k === "Enter" || k === "Escape") { if (k === "Escape") delete api.pv.themeName; t.blur(); if (k === "Escape") api.render(); }
      return true;
    }
    const P = page(api);
    if (api.tab !== "theme" && (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown")) {
      const list = api.tab === "keys" ? P.all.map((x) => x.id) : [...R.TONES];
      const cols = api.tab === "keys" ? 5 : 4;
      const i = Math.max(0, list.indexOf(selOf(api, P)));
      const d = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : k === "ArrowUp" ? -cols : cols;
      api.pv.sel[api.tab] = list[(i + d + list.length * 4) % list.length];
      api.play(api.SND.move, 0.4); api.render();
      return true;
    }
    if (k === "Enter" && api.tab !== "theme") { learn(api, P, selOf(api, P)); return true; }
    return false;
  },
  async click(api, a, el) {
    const P = page(api);
    switch (a) {
      case "sb-sel": if (api.pv.sel[api.tab] !== el.dataset.id) { api.pv.sel[api.tab] = el.dataset.id; playSfx(SND.pick, 0.4); api.render(); } return;
      case "sb-learn": return learn(api, P, selOf(api, P));
      case "sb-tkey": if (P.canEdit) { await saveTheme(api, { key: el.dataset.id }); playSfx(SND.pick, 0.4); api.render(); } return;
      case "sb-track": if (P.canEdit) { await saveTheme(api, { track: el.dataset.id }); playSfx(SND.pick, 0.4); api.render(); } return;
    }
  },
});

/** Open the Party Menu on this character's Songbook (the HUD gauge's click). */
export function openClassPage(actor) {
  const open = globalThis.FUCompanion?.api?.partyMenu?.open;
  if (typeof open === "function") return open({ view: "class", actorId: actor?.id });
  return null;
}
