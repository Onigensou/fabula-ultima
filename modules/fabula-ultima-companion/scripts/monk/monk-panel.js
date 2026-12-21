/**
 * Monk — the Bead panel (approved mockup: class-design/dark-low-classes/hud/monk-hud.{html,css,js}, plan page WPgviRWzzYxhiWC2wKH3uh r2).
 * ---------------------------------------------------------------------------
 * Docked above this client's control plate (lower right, grows up from the plate), CLOSED by default. It opens for a bead
 * skill (remote-pick kind MONK_BEADS; the GM races an identical copy), by itself when a new Resolve pair forms (mk-autoopen
 * "pair", monk-gauge.js), and as a peek when the plate chip is clicked. Nothing is written to documents by the split modes:
 * the panel returns a CHOICE and the GM re-checks it. Clarity mode saves the loadout through the store's setLoadout op.
 *
 *   openBeadPanel({ spec, externalCancel, mirror }) → Promise<result | null>   (null = cancel / skip / × / Escape / externalCancel)
 *   spec = { mode, actorUuid, name, img, view (viewOf), mp, maxMp, level, … per mode (monk-build contract) }
 *   results: renewal / shot → { split: [{ tokenUuid, hp, mp }] }   fortress → { split: [{ tokenUuid, n }] }
 *            beaded → { weaponId }                                 clarity → null (edits are saved as they happen)
 *   watchPanel({ spec }) → { apply(state), close() }   the other players' read-only copy (monk-panel-watch.js)
 *   specFor(actor, mode, extra) → a clarity / peek spec from the live actor;  peekPanel(actor) toggles the peek
 *
 * Beads: drag one from the string onto a target (pointer events), or click / Enter on a target to add one, Backspace / the −
 * button to take one back; click a placed bead to switch HP / MP; drag a placed bead to another target or back to the string.
 * Clarity rows: ⋮⋮ drag or ▲▼, value picker, Share tick (Resonant Clarity), recipients (skipped when every ally is covered,
 * decision mk-resonant "auto"). Tooltips are our own panel (data-tip), never title=.
 */
import * as R from "./monk-rules.js";
import { hostClassHud, dockBottomAbovePlate } from "../shared/class-hud-host.js";
import { LAC, ensureLacCss, head as lacHead } from "./monk-lacquer.js";
import { ICON, esc, KIND, optIcon, optName, optPool, ELCOL, ST_TEXT, elIcon, stringHTML, slotsOf, ensureBeadCss, alliesOf, recipsShown, skillLines } from "./monk-panel-shared.js";
import { sendPanelWatch } from "./monk-panel-watch.js";

const ROOT_ID = "fu-monk-root";
const CSS_ID = "fu-monk-panel-css";
const CSS_URL = "modules/fabula-ultima-companion/scripts/monk/monk-panel.css";
const TAG = "[FU Monk]";
const SPLIT = { renewal: 1, shot: 1, fortress: 1 };
const SKILL = { beads: ["Soul Beads"], clarity: ["Clarity"], resonant: ["Resonant Clarity"], renewal: ["Soul Renewal"], shot: ["Spirit Shot"],
  fortress: ["Spiritual Fortress"], crystal: ["Crystal Clear"], beaded: ["Beaded Weapon"] };
const SKILL_NAME = { beads: "Soul Beads", clarity: "Clarity", resonant: "Resonant Clarity", renewal: "Soul Renewal", shot: "Spirit Shot", fortress: "Spiritual Fortress", crystal: "Crystal Clear", beaded: "Beaded Weapon" };
/** short fallback hover lines when the actor's own skill text can't be read */
const SKILL_SHORT = {
  beads: "Core beads come first. Resolve beads land 2 at a time after your first release, and every pair lights a Clarity benefit.",
  clarity: "Every pair of Resolve beads lights one benefit from your setup, top row first.",
  resonant: "Share your lit Clarity benefits with up to 3 allies.",
  renewal: "Release beads onto up to 3 creatures. Each bead restores HP or MP.",
  shot: "Release beads at foes in one 【DEX + WLP】 check. Damage ignores Resistances.",
  fortress: "Release beads to soften a hit on you or up to 3 creatures, before affinities.",
  crystal: "When every bead on your string is a Resolve bead: +2 DEF, M.DEF and Accuracy.",
  beaded: "Wind your whole string into a weapon: +3 Accuracy, its damage ignores Resistances, a melee weapon also strikes from afar.",
};
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

let _store = null;
const store = async () => { if (!_store) { try { _store = await import("./monk-store.js"); } catch (e) { console.warn(TAG, "store", e); _store = {}; } } return _store; };
const opCall = async (actorUuid, name, args) => {
  const api = globalThis.FUCompanion?.api?.monk;
  const fn = api?.op ?? (await store()).op;
  if (!fn) return { ok: false, reason: "no-store" };
  try { return await fn(actorUuid, name, args); } catch (e) { console.warn(TAG, name, e); return { ok: false, reason: "error" }; }
};
const actorOf = (uuid) => { try { return uuid ? globalThis.fromUuidSync?.(uuid) ?? null : null; } catch { return null; } };

function ensureStyles() {
  ensureBeadCss();
  ensureLacCss();
  if (document.getElementById(CSS_ID)) return;
  const l = document.createElement("link");
  l.id = CSS_ID; l.rel = "stylesheet"; l.href = CSS_URL;
  document.head.appendChild(l);
}

// ───────── dock above this client's plate (the Ace / Floralist rule)
function placeHost(root) {
  const host = root.querySelector(".host");
  if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  let left = window.innerWidth - 996, bottom = 186, s = 1;
  if (r && r.width) {
    const tr = getComputedStyle(unit.closest(".dhud-plate-root")).transform;
    const m = /matrix\(([^,]+)/.exec(tr ?? "");
    s = m ? Number(m[1]) || 1 : 1;
    left = r.left + 66 * s;
    bottom = dockBottomAbovePlate(r, s);
  }
  const w = 600 * s + 16;
  left = Math.max(8, Math.min(left, window.innerWidth - w));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}

// ───────── a small DOM morph (keeps focus, hover and running animations between paints; the mockup's)
function morphNode(o, n) {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
  if (o.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  if (o.nodeType !== 1) return;
  for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
  for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
  morphKids(o, n);
}
function morphKids(o, n) { const nk = [...n.childNodes]; nk.forEach((c, i) => { const oc = o.childNodes[i]; if (!oc) o.appendChild(c); else morphNode(oc, c); }); while (o.childNodes.length > nk.length) o.lastChild.remove(); }
function morphInto(el, html) { const t = document.createElement("div"); t.innerHTML = html; morphKids(el, t); }

const normView = (v = {}) => ({
  active: !!v.active, core: Math.max(0, num(v.core)), resolve: Math.max(0, num(v.resolve)), limit: Math.max(1, num(v.limit, 3)), released: !!v.released,
  beaded: v.beaded ?? null, editable: v.editable !== false, pairPing: num(v.pairPing), load: Array.isArray(v.load) ? v.load : [], recips: v.recips ?? null,
  sk: v.sk ?? {}, lit: Array.isArray(v.lit) ? v.lit : [], shared: Array.isArray(v.shared) ? v.shared : [], crystal: !!v.crystal, full: !!v.full,
});
/** Resonant Clarity: who holds this shared row (its chosen allies, else the auto three). */
function toOf(L, allies) { return Array.isArray(L?.to) ? L.to : recipsShown(null, allies); }
function rowsFrom(load) {
  const rows = R.normalizeLoad(load).map((p) => ({ k: p.k, v: p.v, share: !!p.share, ...(p.to ? { to: p.to } : {}) }));
  for (const k of R.KINDS) if (!rows.some((r) => r.k === k)) rows.push({ k, v: null, share: false });
  return rows.slice(0, 3);
}

// ───────── the one open panel on this client
let _cur = null;
// Clarity section open/closed (user 12-22: collapsed by default to save height; remembered until reload)
let _clOpen = false;
export const isPanelOpen = () => !!_cur && !_cur.watch;
export const openPanelMode = () => (_cur && !_cur.watch ? _cur.mode : null);
export function closePanel() { _cur?.cancel?.(); }

/** A clarity spec (peek / auto-open / class page) from the live actor. */
export async function specFor(actor, mode = "clarity", extra = {}) {
  const S = await store();
  const view = S.viewOf ? S.viewOf(actor) : {};
  const p = actor?.system?.props ?? {};
  return { mode, actorUuid: actor?.uuid ?? null, name: actor?.name ?? "", img: actor?.img ?? "", view, mp: num(p.current_mp), maxMp: num(p.max_mp, num(p.current_mp)),
    level: num(p.level), ...extra };
}
/** The plate chip: open the Clarity peek, or close it when it is already open. */
export async function peekPanel(actor, { readOnly = false } = {}) {
  if (_cur && _cur.peek && _cur.actorUuid === actor?.uuid) { _cur.cancel(); return null; }   // second click closes the look
  if (_cur && !_cur.watch && _cur.mode === "clarity" && _cur.actorUuid === actor?.uuid) { _cur.cancel(); return null; }
  if (_cur && !_cur.watch && _cur.mode !== "clarity") return null;   // a bead skill is being placed: never replace it
  if (_cur && _cur.watch && !_cur.peek) return null;                  // someone's live panel is being watched: leave it
  const spec = await specFor(actor, "clarity");
  // class gauge peek rule (user 12-17): an ally's chip = a read-only look above their card (GM: the desk), not mirrored
  if (readOnly) { const h = await mount({ spec, watch: true }); if (_cur) _cur.peek = true; return h.result; }
  return openBeadPanel({ spec, mirror: !game.user?.isGM && !!actor?.isOwner });
}

/** Open the Bead panel. Resolves with the result, or null. */
export async function openBeadPanel({ spec = {}, externalCancel = null, mirror = false } = {}) {
  return (await mount({ spec, externalCancel, mirror })).result;
}
/** The other players' read-only copy, fed the owner's live state. → { apply(state), close() } */
export async function watchPanel({ spec = {} } = {}) {
  const h = await mount({ spec, watch: true });
  return { apply: h.apply, close: h.close };
}

async function mount({ spec = {}, externalCancel = null, mirror = false, watch = false } = {}) {
  ensureStyles();
  // a watcher's copy never replaces a panel this client is using
  if (watch && _cur && !_cur.watch) return { result: Promise.resolve(null), apply: () => {}, close: () => {} };
  _cur?.cancel?.();
  document.getElementById(ROOT_ID)?.remove();
  const mid = mirror ? (foundry.utils?.randomID?.() ?? `mk-${Date.now()}`) : null;
  const send = (msg) => { if (mid) sendPanelWatch({ ...msg, id: mid }); };
  let lastSig = "";

  const actor = actorOf(spec.actorUuid);
  const v0 = normView(spec.view);
  const H = {
    mode: SPLIT[spec.mode] || spec.mode === "beaded" ? spec.mode : "clarity", watch: !!watch,
    name: spec.name || actor?.name || "The Monk", actorUuid: spec.actorUuid ?? null,
    v: v0, mp: num(spec.mp), maxMp: num(spec.maxMp), level: num(spec.level),
    perBead: num(spec.perBead), maxTargets: num(spec.maxTargets) || 3,
    targets: Array.isArray(spec.targets) ? spec.targets : [], incoming: spec.incoming ?? null, weapons: Array.isArray(spec.weapons) ? spec.weapons : [],
    picks: [], sel: false, wpn: null, rows: rowsFrom(v0.load), recips: v0.recips ?? null, picker: -1,
    allies: Array.isArray(spec.allies) ? spec.allies : [], toast: "", landBeads: [], landPick: -1, popRow: -1,
    landed: Math.max(0, num(spec.landed)), reason: spec.reason ?? null, hover: null,
  };
  if (H.landed) H.landBeads = Array.from({ length: Math.min(H.landed, v0.resolve) }, (_, i) => v0.resolve - Math.min(H.landed, v0.resolve) + i);
  const sk = () => H.v.sk ?? {};
  const core = () => H.v.core, res = () => H.v.resolve, lim = () => H.v.limit, total = () => H.v.core + H.v.resolve;
  const isSplit = () => !!SPLIT[H.mode];
  const owner = () => (actor ? !!actor.isOwner : true);
  // Clarity is a LOOK only (user 12-22): benefits are chosen when a pair forms, in the engine option menu (monk-clarity.js)
  const ro = () => H.watch || H.mode === "clarity";
  const litN = (r) => R.litCount(r, sk().clarity);
  const setRows = () => H.rows.filter((r) => r.v);
  const litRows = (r) => setRows().slice(0, litN(r));
  const ccOn = (r) => num(sk().crystal) > 0 && H.v.active && r >= lim();
  const after = (n) => { const c = Math.min(core(), n); return { core: core() - c, res: Math.max(0, res() - (n - c)) }; };
  const cost = () => (isSplit() ? R.mpFor(H.picks.length) : H.mode === "beaded" && H.wpn ? R.BEADED_MP : 0);

  // ───────── panel parts
  const head = (icon, title, sub, pill, tip) => `<div class="mk-top"><img src="${icon}" alt="" data-tip="${tip}"><span class="mk-title"><b>${title}</b><small>${sub}</small></span>${pill}${H.watch ? "" : '<button type="button" class="mk-x" data-mkz="close" aria-label="Close the Bead panel">×</button>'}</div>`;
  const watchPill = () => `<span class="mk-pill watch">Watching · ${esc(H.name)}</span>`;
  const counts = (n = 0) => { const a = after(n);
    return `<span class="mk-cnt"><span><i class="mk-dot c"></i>Core <b>${n ? `${core()} → ${a.core}` : core()}</b></span><span><i class="mk-dot r"></i>Resolve <b>${n ? `${res()} → ${a.res}` : res()}</b></span><span class="mk-lim">limit ${lim()} · WLP d${lim() * 2}${H.v.active ? "" : " · out of battle"}</span></span>`; };
  const strip = (o = {}) => `<div class="mk-strip">${stringHTML({ core: core(), res: res(), lim: lim(), w: 300, size: 30, sag: 14, clarSl: num(sk().clarity), land: H.landBeads, ...o })}${counts(o.lift && isSplit() ? o.lift : 0)}</div>`;

  /** which Clarity rows / Crystal Clear go dark if n beads leave (all = Beaded Weapon) */
  function afterLine(n, all = false) {
    const a = all ? { core: 0, res: 0 } : after(n), lit = litRows(res()), then = litN(a.res), ccNow = ccOn(res()), ccThen = !all && ccOn(a.res);
    const parts = lit.map((L, i) => `<span class="mk-af${i >= then ? " off" : ""}" data-tip="row:${i}"><img src="${optIcon(L.k, L.v)}" alt="">${esc(optName(L.k, L.v))}</span>`);
    if (ccNow) parts.push(`<span class="mk-af${ccThen ? "" : " off"}" data-tip="crystal"><img src="${ICON.crystal}" alt="">Crystal Clear</span>`);
    const lost = Math.max(0, lit.length - then) + (ccNow && !ccThen ? 1 : 0);
    return `<div class="mk-after"><span class="mk-afh">${n || all ? (lost ? `Goes dark: <b>${lost}</b>` : "Clarity stays lit") : "Lit now"}</span>${parts.join("") || '<span class="mk-af none">No Clarity benefit lit</span>'}</div>`;
  }

  const tgName = (t) => (t.self ? `${t.name} (you)` : t.name);
  function portrait(t, foe) {
    return `<span class="mk-face${foe ? " foe" : ""}">${t.img ? `<img src="${esc(t.img)}" alt="">` : ""}</span>`;
  }
  function targetHTML(t) {
    const id = t.tokenUuid, mode = H.mode, per = H.perBead;
    const mine = H.picks.map((p, i) => ({ ...p, i })).filter((p) => p.t === id), n = mine.length;
    const distinct = new Set(H.picks.map((p) => p.t)), full = !distinct.has(id) && distinct.size >= H.maxTargets;
    const nm = tgName(t);
    let stat = "", prev = "";
    if (mode === "renewal") {
      const hpM = Math.max(1, num(t.maxHp, 1)), mpM = Math.max(1, num(t.maxMp, 1)), hpV = num(t.hp), mpV = num(t.mp);
      const hp = mine.filter((p) => p.r === "hp").length * per, mp = mine.filter((p) => p.r === "mp").length * per;
      const w = (x, m) => Math.max(0, Math.min(100, (x / m) * 100)).toFixed(1);
      stat = `<span class="mk-bars"><i class="hp" style="width:${w(hpV, hpM)}%"></i>${hp ? `<i class="hp gain" style="left:${w(hpV, hpM)}%;width:${w(Math.min(hp, hpM - hpV), hpM)}%"></i>` : ""}</span>`
        + `<span class="mk-bars mp"><i class="mp" style="width:${w(mpV, mpM)}%"></i>${mp ? `<i class="mp gain" style="left:${w(mpV, mpM)}%;width:${w(Math.min(mp, mpM - mpV), mpM)}%"></i>` : ""}</span>`;
      prev = [hp ? `<b class="k-hp">+${hp} HP</b>` : "", mp ? `<b class="k-mp">+${mp} MP</b>` : ""].filter(Boolean).join(" ") || `<span class="mk-dim">HP ${hpV}/${num(t.maxHp)} · MP ${mpV}/${num(t.maxMp)}</span>`;
    } else if (mode === "shot") {
      const hp = mine.filter((p) => p.r === "hp").length, mp = mine.filter((p) => p.r === "mp").length;
      stat = `<span class="mk-def"><span class="${hp ? "on" : ""}" data-tip="def">DEF</span><span class="${mp ? "on m" : "m"}" data-tip="mdef">M.DEF</span></span>`;
      prev = [hp ? `<b class="k-dmg">−${hp * per} HP</b>` : "", mp ? `<b class="k-mp">−${mp * per} MP</b>` : ""].filter(Boolean).join(" ") || '<span class="mk-dim">no beads</span>';
    } else if (mode === "fortress") {
      const dmg = t.damage == null ? null : num(t.damage), red = n * per, d = dmg == null ? null : Math.max(0, dmg - red), el = H.incoming?.element || "physical";
      stat = `<span class="mk-inc"><img src="${elIcon(el)}" alt="">${dmg == null ? `<b style="color:${ELCOL[el] ?? "#7a4ac8"}">?</b>` : n ? `<s>${dmg}</s> <b class="k-el" style="color:${darkerEl(el)}">${d}</b>` : `<b style="color:${darkerEl(el)}">${dmg}</b>`}</span>`;
      prev = n ? `<b class="k-shield">−${red} before affinities</b>` : '<span class="mk-dim">no beads</span>';
    }
    const orbs = mine.map((p) => `<span class="mk-orb ${mode === "fortress" ? "" : p.r}${p.i === H.landPick ? " land" : ""} ${p.i < core() ? "c" : "r"}"${ro() ? "" : ` data-mkpick="${p.i}" role="button" tabindex="0"`} data-tip="pick:${mode}:${p.r}"><i>${mode === "fortress" ? "" : p.r.toUpperCase()}</i></span>`).join("");
    return `<div class="mk-tg${n ? " has" : ""}${full ? " full" : ""}" data-mkdrop="${esc(id)}"${ro() ? "" : ` tabindex="0" role="button" aria-label="${esc(nm)}: add a bead (Enter), take one back (Backspace)"`} data-tip="tg:${esc(id)}">
      ${portrait(t, mode === "shot")}<span class="mk-tn">${esc(nm)}</span>${stat}<span class="mk-orbs">${orbs || '<span class="mk-slot">drop beads</span>'}</span><span class="mk-prev">${prev}</span>
      ${n && !ro() ? `<button type="button" class="mk-minus" data-mkminus="${esc(id)}" aria-label="Take one bead back from ${esc(nm)}">−</button>` : ""}</div>`;
  }
  // element colour on the light card face (the mockup's dark purple for Dark; a readable shade for the pale ones)
  function darkerEl(el) { return { dark: "#7a4ac8", light: "#b08a1c", ice: "#2f74c4", air: "#1f9b78", bolt: "#a88a10", fire: "#d23a2e", earth: "#a06a22", poison: "#6a9a1c", physical: "#6b5a3c" }[el] ?? "#7a4ac8"; }

  function splitHTML() {
    const mode = H.mode, n = H.picks.length, c = R.mpFor(n), per = H.perBead, maxT = H.maxTargets;
    const titles = {
      renewal: [SKILL_NAME.renewal, `Up to ${maxT} creatures · each bead restores <b class="k-hp">${per} HP</b> or <b class="k-mp">${per} MP</b>`],
      shot: [SKILL_NAME.shot, `【<b>DEX + WLP</b>】 check · each bead deals <b class="k-dmg">${per}</b>, ignores Resistances · HP beads vs DEF, MP beads vs M.DEF`],
      fortress: [SKILL_NAME.fortress, `Reaction · up to ${maxT} of the targets · each bead: <b class="k-shield">−${per} damage</b> before affinities`],
    }[mode];
    const pill = H.watch ? watchPill() : `<span class="mk-pill${n ? " go" : ""}">${n} bead${n === 1 ? "" : "s"} · <b class="k-mp">${c} MP</b></span>`;
    let ask = "";
    if (mode === "fortress" && H.incoming) {
      const inc = H.incoming, el = inc.element || "physical", dm = [...new Set(H.targets.map((t) => t.damage).filter((x) => x != null))];
      const elName = (R.EL_LABEL[el] ?? el).toLowerCase();
      ask = `<div class="mk-ask"><img src="${elIcon(el)}" alt=""><span><b>${esc(inc.attackerName ?? "A foe")}</b> uses <b>${esc(inc.actionName ?? "an attack")}</b> → ${H.targets.map((t) => esc(t.name)).join(", ")} · <b style="color:${ELCOL[el] ?? "#d6b0ff"}">${dm.length === 1 ? `${num(dm[0])} ${esc(elName)} each` : `${esc(elName)} damage`}</b></span></div>`;
    }
    const nT = H.targets.length, cols = Math.max(1, Math.min(nT, 5));
    const hint = H.watch ? `<span class="mk-hint">${esc(H.name)} is placing beads…</span>`
      : `<span class="mk-hint">Drag a bead onto a ${mode === "shot" ? "foe" : "portrait"} · or click / Enter on a target to add one${mode === "fortress" ? "" : " · click a placed bead to switch HP / MP"}</span>`;
    const over = c > H.mp;
    const btns = H.watch ? "" : `<span class="mk-btns"><button type="button" class="mk-btn" data-mkz="${mode === "fortress" ? "skip" : "cancel"}">${mode === "fortress" ? "Let it hit" : "Cancel"}</button><button type="button" class="mk-btn go" data-mkz="go"${n && !over ? "" : " disabled"}>Release ${n} · <b class="k-mp">${c} MP</b></button></span>`;
    return `<div class="mk-card${H.watch ? " ro" : ""}">${ask}${head(ICON[mode], titles[0], titles[1], pill, "sk:" + mode)}
      ${strip({ lift: n, grab: !ro(), next: !ro(), sel: H.sel })}
      <div class="mk-tgs${nT > 4 ? " many" : ""}" style="--cols:${cols}">${H.targets.map(targetHTML).join("") || '<span class="mk-hint">No one to choose.</span>'}</div>
      <div class="mk-foot">${afterLine(n)}${btns}</div>${hint}</div>`;
  }

  // ───────── the bead tracker (the Clarity look): lacquer + gold, approved mockup mk-hud-r2 (monk-lacquer.js). Read-only:
  // benefits are chosen in the engine option menu when a pair forms; shares pick their allies in BD targeting (monk-clarity.js).
  const DESC = {
    c: "<b>Core bead.</b> Your string starts every battle full of these. Releasing beads spends Core beads first. Core beads never count toward Clarity.",
    r: "<b>Resolve bead.</b> After your first release, 2 land at the start of each of your turns, up to your limit. Every pair lights one Clarity benefit.",
    e: "<b>Empty place.</b> Your limit is half your WLP die. Empty places fill with Resolve beads at the start of your turns.",
    string: "<b>Soul Beads.</b> White-gold beads are Core, blue beads are Resolve. Releasing beads costs <span class='mp'>2 MP</span> per bead.",
    clfold: "<b>Clarity.</b> Click to show or hide your Clarity benefits. The small icons are the benefits on now; a gold ring means it is shared.",
    slotReady: "<b>Pair ready.</b> A menu asks for this benefit at the start of your turn: first the kind, then the status or damage type.",
    slotNeed: "<b>Needs a pair.</b> Gather two more Resolve beads to light another benefit, up to your Clarity SL.",
    cc: "<b>Crystal Clear.</b> When every bead on your string is a Resolve bead: +2 to Defense, Magic Defense and Accuracy Checks.",
    bw: "<b>Beaded Weapon.</b> Spends a full string and 40 MP: your weapon is threaded with beads and strikes from range.",
    share: "<b>Resonant Clarity.</b> The allies on this row share this benefit with you. You pick up to 3 for each share, in targeting mode.",
    pair: "<b>Resolve pair.</b> Each pair under the string lights one Clarity benefit. A grey + means a spare pair beyond your Clarity SL.",
  };
  const rowFaces = (L) => {
    if (!L?.share || !num(sk().resonant)) return [];
    const to = toOf(L, H.allies);
    return H.allies.filter((a) => to.includes(a.actorUuid)).slice(0, 3);
  };
  function benDesc(L) {
    const v = esc(optName(L.k, L.v)), lo = String(optName(L.k, L.v)).toLowerCase();
    return L.k === "imm" ? `<b>Immunity · ${v}.</b> You can't be ${esc(lo)}. (${esc(ST_TEXT[L.v] ?? "")})`
      : L.k === "pierce" ? `<b>${KIND.pierce.n} · ${v}.</b> Your ${esc(lo)} attacks and spells ignore Resistances.`
      : `<b>Resistance · ${v}.</b> You take half damage from ${esc(lo)}.`;
  }
  function descFor(key) {
    const [a, b] = String(key ?? "").split(":");
    if (!a) return "";
    if (a === "ben") { const L = setRows()[+b]; return L ? benDesc(L) : ""; }
    if (a === "bead") return DESC[b] ?? "";
    if (a === "share") { const A = rowFaces(setRows()[+b]); return DESC.share + (A.length ? ` Shared with ${A.map((x) => esc(x.name)).join(" and ")}.` : ""); }
    if (a === "pair") return DESC.pair;
    return DESC[a] ?? "";
  }
  // collapsed Clarity header: the lit benefits as small icons (+ a dot when shared)
  function litMini(picks, lit) {
    const ic = picks.slice(0, lit).map((L) => `<img class="mkl-mini${rowFaces(L).length ? " sh" : ""}" src="${optIcon(L.k, L.v)}" alt="${esc(optName(L.k, L.v))}">`).join("");
    return ic ? `<span class="mkl-minis">${ic}</span>` : "";
  }
  function clarityHTML() {
    const clSl = num(sk().clarity), lit = Math.min(litN(res()), setRows().length), picks = setRows(), pairsNow = Math.floor(res() / 2);
    const rows = [];
    for (let i = 0; i < clSl; i++) {
      const L = picks[i] ?? null;
      if (L && i < lit) {
        const A = rowFaces(L);
        rows.push(`<div class="mkl-barx on" data-mkd="ben:${i}"><img class="ic" src="${optIcon(L.k, L.v)}" alt=""><span class="t"><b>${KIND[L.k].n} · ${esc(optName(L.k, L.v))}</b><small>pair ${i + 1}</small></span>`
          + (A.length ? `<span class="mkl-share" data-mkd="share:${i}"><small>Shared</small>${A.map((x) => `<img src="${esc(x.img ?? "")}" alt="${esc(x.name)}">`).join("")}</span>` : "") + `</div>`);
      } else {
        const ready = H.v.active && pairsNow > i;
        rows.push(`<div class="mkl-barx dim" data-mkd="${ready ? "slotReady" : "slotNeed"}"><img class="ic" src="${ICON.clarity}" alt="" style="opacity:.5"><span class="t"><b>${ready ? "Pair ready" : `Needs pair ${i + 1}`}</b><small>${ready ? "chosen at the start of your turn" : `${Math.max(1, (i + 1) * 2 - res())} more Resolve`}</small></span></div>`);
      }
    }
    const hasCc = num(sk().crystal) > 0, hasBw = num(sk().beaded) > 0, cc = ccOn(res()), bw = H.v.beaded;
    const boxes = [
      hasCc ? `<div class="mkl-barx ${cc ? "on" : "dim"}" data-mkd="cc"><img class="ic" src="${ICON.crystal}" alt=""><span class="t"><b>Crystal Clear</b><small>${cc ? "on · string full of Resolve" : "off"}</small></span></div>` : "",
      hasBw ? `<div class="mkl-barx ${bw ? "on" : "dim"}" data-mkd="bw"><img class="ic" src="${ICON.beaded}" alt=""><span class="t"><b>Beaded Weapon</b><small>${bw ? `on · ${esc(bw.weaponName || "weapon")}` : total() >= lim() ? "ready · full string" : "needs a full string"}</small></span></div>` : "",
    ].filter(Boolean);
    const who = owner() && !H.watch ? "" : esc(H.name);
    const extra = "";   // the mockup has no close button: the plate chip toggles the panel, Esc closes it
    const str = stringHTML({ core: core(), res: res(), lim: lim(), ...LAC.panelString, clarSl: clSl, pairs: true, land: H.landBeads });
    return `<div class="fu-mklac mkl-card${H.watch ? " ro" : ""}">${lacHead("Soul Beads", who ? `${who} · Monk` : "Monk", extra)}
      <div class="mkl-sec"><div class="mkl-string${res() < 2 ? " nopair" : ""}" style="--mk-drop:${LAC.noPairDrop}px" data-mkd="string">${str}<span class="mkl-cnt"><b class="c">${core()}</b> Core · <b class="r">${res()}</b> Resolve · limit ${lim()}${H.v.active ? "" : " · out of battle"}</span></div></div>
      ${clSl ? `<div class="mkl-rule"></div><div class="mkl-sec mkl-fold${_clOpen ? " open" : ""}"><button type="button" class="mkl-lbl mkl-foldh" data-mkfold="1" aria-expanded="${_clOpen}" data-mkd="clfold"><i class="mkl-chev">▸</i><img class="mkl-foldic" src="${ICON.clarity}" alt=""><span class="mkl-foldt">Clarity</span> <b>SL ${clSl}</b> · ${lit} on${litMini(picks, lit)}</button><div class="mkl-foldb"><div class="mkl-foldi">${rows.join("")}</div></div></div>`
        : `<div class="mkl-rule"></div><div class="mkl-sec"><div class="mkl-nocl">Learn <b>Clarity</b> to gain benefits from your pairs of Resolve beads.</div></div>`}
      ${boxes.length ? `<div class="mkl-rule"></div><div class="mkl-sec mkl-duo">${boxes.join("")}</div>` : ""}
      <div class="mkl-desc" data-mkdesc="1">${descFor(H.hover) || DESC.string}</div></div>`;
  }

  function beadedHTML() {
    const full = total() >= lim(), mpOk = H.mp >= R.BEADED_MP;
    const pill = H.watch ? watchPill() : `<span class="mk-pill${full ? " go" : ""}">${full ? "Full string" : `${total()} / ${lim()} beads`} · <b class="k-mp">${R.BEADED_MP} MP</b></span>`;
    const sub = "Imbue one equipped weapon with your whole string · +3 Accuracy, its damage ignores Resistances, a melee weapon also strikes from afar";
    const wp = H.weapons.map((w) => { const on = H.wpn === w.id, melee = String(w.range ?? "").toLowerCase() !== "ranged";
      return `<div class="mk-wp${on ? " on" : ""}${full ? "" : " dim"}" data-mkdrop="w:${esc(w.id)}" ${full && !ro() ? `tabindex="0" role="button" aria-label="Imbue ${esc(w.name)}"` : ""} data-tip="wpn:${esc(w.id)}">
      <span class="mk-wi">${w.img ? `<img src="${esc(w.img)}" alt="">` : ""}${on ? `<span class="mk-ring">${slotsOf(core(), res(), lim()).map((s, i) => `<i style="--a:${((i / lim()) * 360).toFixed(1)}deg" class="${s}"></i>`).join("")}</span>` : ""}</span>
      <span class="mk-wt"><b>${esc(w.name)}</b><small>${w.hand === "off" ? "Off hand" : "Main hand"} · ${esc(w.range ?? "Melee")}</small>${on ? `<em class="k-shield">+3 Accuracy · ignores Resistances${melee ? " · strikes from afar" : ""}</em>` : ""}</span></div>`; }).join("");
    const btns = H.watch ? "" : `<span class="mk-btns"><button type="button" class="mk-btn" data-mkz="cancel">Cancel</button><button type="button" class="mk-btn go" data-mkz="imbue"${full && H.wpn && mpOk ? "" : " disabled"}>Imbue · <b class="k-mp">${R.BEADED_MP} MP</b> · free attack ▶</button></span>`;
    const hint = H.watch ? `<span class="mk-hint">${esc(H.name)} is choosing a weapon…</span>`
      : full ? `<span class="mk-hint">${mpOk ? "Drag any bead onto a weapon (the whole string goes) · or click / Enter on the weapon" : `Not enough MP (<b class="k-mp">${R.BEADED_MP} MP</b> needed)`}</span>` : "";
    return `<div class="mk-card${H.watch ? " ro" : ""}">${head(ICON.beaded, SKILL_NAME.beaded, sub, pill, "sk:beaded")}
      ${strip({ lift: H.wpn ? total() : 0, grab: !ro() && full })}
      ${full ? `<div class="mk-wps">${wp || '<span class="mk-hint">No weapon equipped.</span>'}</div>` : `<div class="mk-lock"><img src="${ICON.beaded}" alt=""><span><b>Needs a full string</b>You have ${total()} of ${lim()} beads. Wait for your Resolve beads to fill the string.</span></div>`}
      <div class="mk-foot">${full ? afterLine(0, !!H.wpn) : ""}${btns}</div>${hint}</div>`;
  }

  const panelHTML = () => (H.mode === "beaded" ? beadedHTML() : isSplit() ? splitHTML() : clarityHTML());

  // ───────── tooltips (our own panel, never title)
  function tipHTML(key) {
    const [a, b, c] = String(key).split(":");
    const L = (x) => `<p>${x}</p>`;
    const book = (id) => {
      const { lines } = skillLines(actor, SKILL[id]);
      const sl = num(sk()[id]);
      return `<img class="ti" src="${ICON[id]}" alt=""><b>${SKILL_NAME[id]}</b><small>${sl > 1 ? `Skill · SL ${sl}` : "Skill"}</small>${(lines.length ? lines.map(esc) : [esc(SKILL_SHORT[id])]).map(L).join("")}`;
    };
    const el = (v) => `<span class="el" style="color:${ELCOL[v] ?? "#fff"}">${esc(R.EL_LABEL[v] ?? v)}</span>`;
    const st = (v) => `<span class="st">${esc(R.ST_LABEL[v] ?? v)}</span>`;
    const line = (p) => (p.k === "imm" ? `Immune to ${st(p.v)}` : p.k === "pierce" ? `${el(p.v)} attacks and spells ignore Resistances` : `Resistance to ${el(p.v)}`);
    if (a === "sk") return SKILL_NAME[b] ? book(b) : "";
    if (a === "bead") return { r: `<b class="k-res">Resolve bead</b>${L("2 land at the start of each of your turns after your first release, up to your limit. Every pair lights one Clarity row.")}`,
      c: `<b class="k-core">Core bead</b>${L("You start each battle with a full string. Core beads never count for Clarity, and they are spent first.")}`,
      e: `<b>Empty place</b>${L(`Your limit is half your WLP die (${lim()}). Resolve beads fill these.`)}` }[b] ?? "";
    if (a === "pair") { const p = +b, r = setRows()[p]; return p >= num(sk().clarity) ? `<b>Spare pair</b>${L(`Your Clarity SL is ${num(sk().clarity)}, so this pair lights nothing.`)}` : `<b>Pair ${p + 1}</b>${L(r ? `Lights Clarity row ${p + 1}: ${line(r)}.` : `Lights Clarity row ${p + 1} (not set yet).`)}`; }
    if (a === "row") { const r = setRows()[+b]; if (!r) return ""; const to = H.allies.filter((x) => toOf(r, H.allies).includes(x.actorUuid)).map((x) => esc(x.name));
      return `<b>${KIND[r.k].n}</b>${L(`${line(r)}${r.share && num(sk().resonant) && to.length ? `, shared with ${to.join(", ")}` : ""}.`)}`; }
    if (a === "lit") return `<b>${KIND[b]?.n ?? ""}</b>${L(`${line({ k: b, v: c })}.`)}`;
    if (a === "st") return `<b class="st">${esc(R.ST_LABEL[b] ?? b)}</b>${L(esc(ST_TEXT[b] ?? ""))}`;
    if (a === "el") return `<b style="color:${ELCOL[b] ?? "#fff"}">${esc(R.EL_LABEL[b] ?? b)}</b>${L("A damage type.")}`;
    if (a === "crystal") return book("crystal") + `<p class="mk-tnow">${ccOn(res()) ? "Lit now." : `Needs ${lim()} Resolve beads (you have ${res()}).`}</p>`;
    if (a === "share") return book("resonant") + `<p class="mk-tnow">Tick up to ${num(sk().resonant)} row${num(sk().resonant) === 1 ? "" : "s"} to share.</p>`;
    if (a === "recip") { const x = H.allies.find((y) => y.actorUuid === b); if (!x) return ""; const on = H.allies.length <= 3 || recipsShown(H.recips, H.allies).includes(b);
      return `<b>${esc(x.name)}</b>${L(H.allies.length <= 3 ? "Gets your shared rows (every ally is covered)." : on ? "Gets your shared rows." : "Not sharing. Click to add (up to 3).")}`; }
    if (a === "def") return `<b>HP beads</b>${L("Your check is compared with this foe's DEF.")}`;
    if (a === "mdef") return `<b>MP beads</b>${L("Your check is compared with this foe's M.DEF.")}`;
    if (a === "pick") return b === "fortress" ? `<b>Fortress bead</b>${L(`<span class="k-shield">−${H.perBead} damage</span> on this creature. Drag it back to the string to undo.`)}`
      : `<b>${c === "hp" ? '<span class="k-hp">HP</span>' : '<span class="k-mp">MP</span>'} bead</b>${L(`Click to switch to ${c === "hp" ? '<span class="k-mp">MP</span>' : '<span class="k-hp">HP</span>'}. Drag it to another target, or back to the string.`)}`;
    if (a === "tg") { const t = H.targets.find((x) => x.tokenUuid === key.slice(3)); if (!t) return "";
      if (H.mode === "shot") return `<b>${esc(t.name)}</b>${L(`Each bead: <span class="k-dmg">${H.perBead}</span> HP or MP, ignores Resistances.`)}`;
      if (H.mode === "fortress") return `<b>${esc(tgName(t))}</b>${L(t.damage == null ? "Incoming damage." : `About to take <span class="k-dmg">${num(t.damage)}</span> damage. Each bead takes ${H.perBead} off before affinities.`)}`;
      return `<b>${esc(tgName(t))}</b>${L(`<span class="k-hp">HP ${num(t.hp)}/${num(t.maxHp)}</span> · <span class="k-mp">MP ${num(t.mp)}/${num(t.maxMp)}</span>`)}`; }
    if (a === "wpn") { const w = H.weapons.find((x) => x.id === key.slice(4)); if (!w) return ""; const melee = String(w.range ?? "").toLowerCase() !== "ranged";
      return `<b>${esc(w.name)}</b>${L(`${w.hand === "off" ? "Off hand" : "Main hand"} · ${esc(w.range ?? "Melee")}. Imbued: +3 Accuracy, its damage ignores Resistances${melee ? ", attacks from afar" : ""}. Then a free attack with it.`)}`; }
    return "";
  }

  // ───────── the window
  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.classList.add("jelly");
  if (watch) root.classList.add("is-watch");
  root.innerHTML = `<div class="host"><div class="mk-in"></div><div class="mk-tip" role="tooltip"></div></div>`;
  document.body.appendChild(root);
  const host = root.querySelector(".host"), inEl = root.querySelector(".mk-in"), tipEl = root.querySelector(".mk-tip");
  // Owner: above the plate. Watchers: above the Monk's party card. GM: docked in the desk (class-hud-host.js).
  const hudHost = hostClassHud({ root, host, kind: "monk", actorRef: spec.actorUuid, watch, ownerPlace: placeHost, apply: (st) => apply(st), label: "Soul Beads", sfx: { sel: "[data-mkz],[data-mkpick],[data-mkopt],[data-mkminus],[data-mkbead],button" } });

  function showTip(el) {
    const html = tipHTML(el.dataset.tip);
    if (!html) return hideTip();
    tipEl.innerHTML = html; tipEl.classList.add("on");
    const hr = host.getBoundingClientRect(), k = hr.width / (host.offsetWidth || 1) || 1, r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let x = (r.left - hr.left) / k + r.width / k / 2 - w / 2, y = (r.top - hr.top) / k - h - 10;
    if (hr.top + y * k < 4) y = (r.bottom - hr.top) / k + 10;
    const minX = -(hr.left / k) + 8, maxX = (window.innerWidth - hr.left) / k - w - 8;
    x = Math.max(minX, Math.min(maxX, x));
    tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
  }
  function hideTip() { tipEl.classList.remove("on"); }

  let toastT = null, previewed = false;
  const stateOut = () => ({ picks: H.picks, wpn: H.wpn, rows: H.rows, recips: H.recips, picker: H.picker, sel: H.sel, v: H.v, mp: H.mp, allies: H.allies });
  function paint() {
    if (done) return;
    morphInto(inEl, `${panelHTML()}${H.toast ? `<div class="mk-toast">${H.toast}</div>` : ""}`);
    H.landPick = -1; H.landBeads = []; H.popRow = -1;
    if (!H.watch) {
      const c = cost(), aid = actor?.id;
      if (aid && (c || previewed)) { previewed = !!c; import("../battle-director/director-player-hud.js").then((m) => m.previewPlateCost?.(aid, c ? { mp: c } : null)).catch(() => {}); }
    }
    if (mid) { const st = stateOut(), sig = JSON.stringify(st); if (sig !== lastSig) { lastSig = sig; send({ op: "state", state: st }); } }
  }
  function toast(msg) {
    H.toast = msg; paint();
    clearTimeout(toastT);
    toastT = setTimeout(() => { if (H.toast === msg) { H.toast = ""; paint(); } }, 1800);
  }
  function bounce(t, msg) {
    toast(msg);
    const el = host.querySelector(`[data-mkdrop="${CSS.escape(t)}"]`);
    if (el) { el.classList.remove("no"); void el.offsetWidth; el.classList.add("no"); }
  }

  // ───────── the result
  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  let hookId = null;
  function teardown() {
    window.removeEventListener("keydown", onKey, true);
    hudHost.release();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancelDrag);
    if (hookId != null) globalThis.Hooks?.off?.("updateActor", hookId);
    clearTimeout(toastT);
    if (drag?.ghost) drag.ghost.remove();
    if (previewed && actor?.id) import("../battle-director/director-player-hud.js").then((m) => m.previewPlateCost?.(actor.id, null)).catch(() => {});
    root.remove();
    if (_cur === handle) _cur = null;
  }
  const finish = (val) => {
    if (done) return;
    if (saveT) { clearTimeout(saveT); saveT = null; save(); }
    done = true;
    teardown();
    send({ op: "close", played: !!val });
    resolveFn(val);
  };
  const handle = { watch: !!watch, mode: H.mode, actorUuid: H.actorUuid, cancel: () => finish(null) };
  _cur = handle;
  if (externalCancel?.then) externalCancel.then(() => finish(null), () => {});
  else if (externalCancel?.addEventListener) externalCancel.addEventListener("abort", () => finish(null), { once: true });

  // ───────── Clarity edits: saved through the store (debounced); refused while locked
  let saveT = null;
  const scheduleSave = () => { clearTimeout(saveT); saveT = setTimeout(save, 350); };
  async function save() {
    saveT = null;
    if (!H.actorUuid || ro()) return;
    const load = setRows().map((r) => ({ k: r.k, v: r.v, share: !!r.share }));
    const r = await opCall(H.actorUuid, "setLoadout", { load, recips: H.recips });
    if (r?.ok) return;
    if (!done) {
      if (r?.reason === "locked") H.v = { ...H.v, editable: false };
      const a = actorOf(H.actorUuid), S = await store();
      if (a && S.viewOf) { H.v = normView(S.viewOf(a)); H.rows = rowsFrom(H.v.load); H.recips = H.v.recips; }
      toast(r?.reason === "locked" ? "Locked until the start of your next turn." : "That setup didn't save.");
    }
  }
  const sinkUnset = () => { H.rows = [...H.rows.filter((r) => r.v), ...H.rows.filter((r) => !r.v)]; };

  // ───────── the live actor (bead counts, MP, editability) while open
  if (!watch && actor && globalThis.Hooks?.on) {
    hookId = Hooks.on("updateActor", async (a, diff) => {
      if (done || (a.uuid !== actor.uuid && a.id !== actor.id)) return;
      const S = await store();
      if (!S.viewOf || done) return;
      const nv = normView(S.viewOf(a)), prevRes = H.v.resolve;
      H.v = nv; H.mp = num(a.system?.props?.current_mp, H.mp); H.maxMp = num(a.system?.props?.max_mp, H.maxMp);
      if (nv.resolve > prevRes) H.landBeads = Array.from({ length: nv.resolve - prevRes }, (_, i) => prevRes + i);
      if (H.mode === "clarity" && !saveT) { H.rows = rowsFrom(nv.load); H.recips = nv.recips; }
      if (H.picks.length > total()) H.picks.length = total();
      paint();
    });
  }
  if (H.mode === "clarity" && !watch && !Array.isArray(spec.allies) && num(H.v.sk?.resonant) > 0 && actor) {
    alliesOf(actor).then((list) => { if (done) return; H.allies = list; paint(); }).catch(() => {});
  }

  // ───────── actions
  function addPick(t) {
    if (!isSplit() || ro()) return;
    if (H.picks.length >= total()) { bounce(t, "No beads left on your string"); return; }
    if (R.mpFor(H.picks.length + 1) > H.mp) { bounce(t, "Not enough MP (2 per bead)"); return; }
    const d = new Set(H.picks.map((p) => p.t));
    if (!d.has(t) && d.size >= H.maxTargets) { bounce(t, `Up to ${H.maxTargets} creatures`); return; }
    H.picks.push({ t, r: "hp" }); H.landPick = H.picks.length - 1; H.sel = false; paint();
  }
  function removeLast(t) { for (let i = H.picks.length - 1; i >= 0; i--) if (H.picks[i].t === t) { H.picks.splice(i, 1); break; } paint(); }
  function togglePick(i) { const p = H.picks[i]; if (!p || H.mode !== "renewal" && H.mode !== "shot") return; p.r = p.r === "hp" ? "mp" : "hp"; H.landPick = i; paint(); }
  function release() {
    const n = H.picks.length; if (!n) return;
    const kind = H.mode === "fortress" ? "n" : "hpmp", by = new Map();
    for (const p of H.picks) {
      const row = by.get(p.t) ?? (kind === "n" ? { tokenUuid: p.t, n: 0 } : { tokenUuid: p.t, hp: 0, mp: 0 });
      if (kind === "n") row.n++; else row[p.r === "mp" ? "mp" : "hp"]++;
      by.set(p.t, row);
    }
    const chk = R.checkSplit([...by.values()], { avail: total(), mp: H.mp, allowed: H.targets.map((t) => t.tokenUuid), maxTargets: H.maxTargets, kind });
    if (!chk.ok) { toast(esc(chk.error)); return; }
    finish({ split: chk.split });
  }
  function imbue() {
    if (!(total() >= lim() && H.wpn && H.mp >= R.BEADED_MP)) return;
    finish({ weaponId: H.wpn });
  }
  function pickWeapon(id) { if (H.mode !== "beaded" || total() < lim() || ro()) return; H.wpn = H.wpn === id ? null : id; paint(); }
  function moveRow(i, j) {
    const n = setRows().length;
    if (ro() || j < 0 || j >= n || i >= n || i === j) return;
    const [r] = H.rows.splice(i, 1); H.rows.splice(j, 0, r); H.picker = -1; sinkUnset(); scheduleSave(); paint();
  }

  host.addEventListener("click", (e) => {
    // the Clarity fold works on every copy (owner, ally watch, GM): it only changes this screen
    // toggled on the live node (no repaint) so the CSS slide plays; later paints read _clOpen
    const fh = e.target.closest("[data-mkfold]");
    if (fh) { _clOpen = !_clOpen; const sec = fh.closest(".mkl-fold"); sec?.classList.toggle("open", _clOpen); fh.setAttribute("aria-expanded", String(_clOpen)); return; }
    if (H.watch || done) return;
    if (Date.now() - lastDrag < 80) return;
    const opt = e.target.closest("[data-mkopt]");
    if (opt) { if (ro()) return; const [i, val] = opt.dataset.mkopt.split(","); const row = H.rows[+i]; if (!row) return; row.v = val; H.picker = -1; sinkUnset(); scheduleSave(); paint(); return; }
    const mi = e.target.closest("[data-mkminus]"); if (mi) { removeLast(mi.dataset.mkminus); return; }
    const z = e.target.closest("[data-mkz]");
    if (z) {
      const k = z.dataset.mkz, i = +z.dataset.i;
      if (k === "close" || k === "cancel" || k === "skip" || k === "done") { finish(null); return; }
      if (k === "go") { release(); return; }
      if (k === "imbue") { imbue(); return; }
      if (ro()) return;
      if (k === "pick") { H.picker = H.picker === i ? -1 : i; paint(); return; }
      if (k === "share") {
        const L = H.rows[i]; if (!L?.v) return;
        const n = H.rows.filter((x) => x.share && x.v).length, max = num(sk().resonant);
        if (!L.share && n >= max) { toast(`Resonant Clarity SL ${max}: ${max} share${max === 1 ? "" : "s"} at most`); return; }
        L.share = !L.share; scheduleSave(); paint(); return;
      }
      if (k === "up" || k === "down") { moveRow(i, k === "up" ? i - 1 : i + 1); return; }
      if (k === "recip") {
        const id = z.dataset.id, list = recipsShown(H.recips, H.allies).slice();
        if (list.includes(id)) list.splice(list.indexOf(id), 1); else if (list.length < 3) list.push(id); else { toast("Up to 3 allies"); return; }
        H.recips = list; scheduleSave(); paint(); return;
      }
      return;
    }
    const w = e.target.closest('[data-mkdrop^="w:"]'); if (w) { pickWeapon(w.dataset.mkdrop.slice(2)); return; }
    const t = e.target.closest("[data-mkdrop]"); if (t && !e.target.closest("[data-mkpick]")) { addPick(t.dataset.mkdrop); return; }
  });
  host.addEventListener("keydown", (e) => {
    if (H.watch || done || hudHost.locked) return;
    const t = e.target;
    if (t.dataset?.mkdrop) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (t.dataset.mkdrop.startsWith("w:")) pickWeapon(t.dataset.mkdrop.slice(2)); else addPick(t.dataset.mkdrop); }
      else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); e.stopPropagation(); removeLast(t.dataset.mkdrop); }
      return;
    }
    if (t.dataset?.mkbead && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); H.sel = !H.sel; paint(); return; }
    if (t.dataset?.mkpick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); togglePick(+t.dataset.mkpick); }
  });
  function onKey(e) {
    if (H.watch || done || hudHost.locked) return;
    if (e.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
    if (e.key === "Escape") {
      if (H.picker >= 0) { H.picker = -1; paint(); } else finish(null);
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (e.key === "Enter" && H.mode === "clarity" && !host.contains(e.target?.closest?.("button, [tabindex]") ?? null)) { e.preventDefault(); e.stopPropagation(); finish(null); }
  }
  if (!watch) window.addEventListener("keydown", onKey, true);

  // ───────── drag: a bead from the string onto a target / weapon; a placed bead to another target or back to the string; a Clarity row by its grip
  let drag = null, lastDrag = 0;
  const hostScale = () => host.getBoundingClientRect().width / (host.offsetWidth || 1) || 1;
  host.addEventListener("pointerdown", (e) => {
    if (ro() || done || e.button > 0) return;
    const b = e.target.closest("[data-mkbead]"), p = e.target.closest("[data-mkpick]"), g = e.target.closest("[data-mkgrip]");
    if (!b && !p && !g) return;
    e.preventDefault();
    const nb = b && H.mode !== "beaded" ? host.querySelector(".mk-bead.next") || b : b;   // the outermost bead is the one that leaves (Core first)
    drag = { kind: b ? "bead" : p ? "pick" : "row", i: +(b ? nb.dataset.mkbead : p ? p.dataset.mkpick : g.dataset.mkgrip), x0: e.clientX, y0: e.clientY, ghost: null, src: nb || p || g };
  });
  function onMove(e) {
    if (!drag) return;
    if (!drag.ghost && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) {
      const k = hostScale(), g = document.createElement("div");
      if (drag.kind === "row") {
        const L = H.rows[drag.i]; if (!L?.v) { drag = null; return; }
        g.className = "mk-ghostrow"; g.innerHTML = `<img src="${optIcon(L.k, L.v)}" alt=""><b>${KIND[L.k].n}</b> ${esc(optName(L.k, L.v))}`; g.style.transform = `translate(-20px,-50%) scale(${k})`; g.style.setProperty("--kc", KIND[L.k].col);
      } else {
        const all = drag.kind === "bead" && H.mode === "beaded", kind = drag.kind === "pick" ? (drag.i < core() ? "c" : "r") : (H.picks.length < core() ? "c" : "r");
        g.className = "mk-ghost"; g.innerHTML = all ? slotsOf(core(), res(), lim()).filter((s) => s !== "e").map((s) => `<i class="${s}"></i>`).join("") : `<i class="${kind}"></i>`;
        g.style.transform = `translate(-50%,-50%) scale(${k})`;
      }
      root.appendChild(g); drag.ghost = g; drag.src.classList.add("dragging"); hideTip();
    }
    if (!drag.ghost) return;
    drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`;
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (drag.kind === "row") { const r = over?.closest?.("[data-mkrow]"); host.querySelectorAll(".mk-row").forEach((el) => el.classList.toggle("hot", el === r && +r.dataset.mkrow !== drag.i)); return; }
    const t = over?.closest?.("[data-mkdrop]"), s = drag.kind === "pick" ? over?.closest?.("[data-mkstring]") : null;
    host.querySelectorAll("[data-mkdrop],[data-mkstring]").forEach((el) => el.classList.toggle("hot", (el === t && host.contains(t)) || el === s));
  }
  function onCancelDrag() { if (!drag) return; drag.ghost?.remove(); drag.src?.classList.remove("dragging"); host.querySelectorAll(".hot").forEach((el) => el.classList.remove("hot")); drag = null; }
  function onUp(e) {
    if (!drag) return;
    const d = drag; drag = null; d.src.classList.remove("dragging");
    if (!d.ghost) { if (d.kind === "pick") togglePick(d.i); else if (d.kind === "bead") { H.sel = !H.sel; paint(); } lastDrag = Date.now(); return; }
    d.ghost.remove(); lastDrag = Date.now(); host.querySelectorAll(".hot").forEach((el) => el.classList.remove("hot"));
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (over && !host.contains(over)) return;
    if (d.kind === "row") { const r = over?.closest?.("[data-mkrow]"); if (r) moveRow(d.i, +r.dataset.mkrow); return; }
    const t = over?.closest?.("[data-mkdrop]");
    if (d.kind === "bead") { if (!t) return; if (t.dataset.mkdrop.startsWith("w:")) { if (H.wpn !== t.dataset.mkdrop.slice(2)) pickWeapon(t.dataset.mkdrop.slice(2)); } else addPick(t.dataset.mkdrop); return; }
    // a placed bead: onto another target = move it; onto the string = take it back
    if (over?.closest?.("[data-mkstring]")) { H.picks.splice(d.i, 1); paint(); return; }
    const p = H.picks[d.i];
    if (p && t && !t.dataset.mkdrop.startsWith("w:") && t.dataset.mkdrop !== p.t) {
      const tg = t.dataset.mkdrop, dd = new Set(H.picks.filter((_, j) => j !== d.i).map((x) => x.t));
      if (!dd.has(tg) && dd.size >= H.maxTargets) { bounce(tg, `Up to ${H.maxTargets} creatures`); return; }
      H.picks.splice(d.i, 1); p.t = tg; H.picks.push(p); H.landPick = H.picks.length - 1; paint();
    }
  }
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancelDrag);

  // tooltips on hover / focus
  host.addEventListener("pointerover", (e) => {
    if (drag) return;
    if (H.mode === "clarity") {   // the tracker reads hovers into its description box (mockup mk-hud-r2), no floating tip
      const el = e.target.closest("[data-mkd],[data-tip^='bead:'],[data-tip^='pair:']");
      const key = el && host.contains(el) ? (el.dataset.mkd ?? el.dataset.tip) : null;
      if (key !== H.hover) { H.hover = key; const d = host.querySelector("[data-mkdesc]"); if (d) d.innerHTML = descFor(key) || DESC.string; }
      host.querySelectorAll(".mkl-barx.hov").forEach((x) => x.classList.remove("hov"));
      if (el?.classList?.contains("mkl-barx")) el.classList.add("hov");
      return;
    }
    const el = e.target.closest("[data-tip]"); if (el && host.contains(el)) showTip(el); else hideTip(); });
  host.addEventListener("pointerleave", hideTip);
  host.addEventListener("focusin", (e) => { const el = e.target.closest("[data-tip]"); if (el) showTip(el); });
  host.addEventListener("focusout", hideTip);

  // the watcher's copy follows the owner's state
  function apply(st = {}) {
    if (done) return;
    if (Array.isArray(st.picks)) H.picks = st.picks.map((p) => ({ t: String(p.t), r: p.r === "mp" ? "mp" : "hp" }));
    if ("wpn" in st) H.wpn = st.wpn ?? null;
    if (Array.isArray(st.rows)) H.rows = st.rows.map((r) => ({ k: r.k, v: r.v ?? null, share: !!r.share }));
    if ("recips" in st) H.recips = st.recips ?? null;
    if (st.v) { const pr = H.v.resolve; H.v = normView(st.v); if (H.v.resolve > pr) H.landBeads = Array.from({ length: H.v.resolve - pr }, (_, i) => pr + i); }
    if (st.mp != null) H.mp = num(st.mp);
    if (Array.isArray(st.allies)) H.allies = st.allies;
    paint();
  }
  const close = () => { if (done) return; done = true; teardown(); resolveFn(null); };

  if (mid) send({ op: "open", spec: { ...spec, allies: H.allies, landed: 0 } });
  paint();
  return { result, apply, close };
}
