/**
 * Tamer — the Tether Seal stock window (approved mockup: class-design/dark-low-classes/hud/tamer-hud.{html,css,js}, round 2,
 * teal accent, log tab dropped). Docked above this client's plate, CLOSED by default; the plate chip (tamer-gauge.js) opens it.
 * Views:
 *   stock    the Active strip (worn affinities, All-Out bonus) + the card grid (lent RS / VU / attack element icons, OUT / SPENT)
 *   detail   one creature's sheet + the mini grid; Rename / Release / Guard first (Interceptor's pick, see the deviation note)
 *   talks    the live Negotiation (clock, check pair vs DL, its price at the end)
 *   recruit  clock full + paid: keep one Resistance + one Vulnerability, release to make room (drag the newcomer onto a card or
 *            click the card) → Recruit                                     openPanelPick({ spec: { mode: "recruit", … } })
 *   fuse     two sockets (drag or click), the parent (attitude + affinities), the attacks, the name → Fuse
 *                                                                          openPanelPick({ spec: { mode: "fuse", … } })
 * The window is the Tamer's own, so the other players get a read-only live copy (house rule: class HUD in battle = battle
 * spectator): the owner's copy sends { op: open | state | close } over socketlib (FU_TAMER_PANEL_WATCH); GMs never get it.
 * Element icons: Forge "Buff Icon" set (the mockup's source). Tooltips: our own panel, never title=.
 */
import * as R from "./tamer-rules.js";
import { stateOf, liveView, op as storeOp, skillsOf, levelOf, MOD } from "./tamer-store.js";
import { inBattle, hostClassHud, gmRoute, dockBottomAbovePlate } from "../shared/class-hud-host.js";

const ROOT_ID = "fu-tamer-root";
const CSS_ID = "fu-tamer-panel-css";
const CSS_URL = "modules/fabula-ultima-companion/scripts/tamer/tamer-panel.css";
const TAG = "[FU Tamer]";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const EL_ICON = { physical: "Bludgeon", air: "Wind", bolt: "Shock", dark: "Dark", earth: "Earth", fire: "Burn", ice: "Freeze", light: "Holy", poison: "Poison" };
const EL_COL = { physical: "#d8d8e4", air: "#8ff0c0", bolt: "#ffe066", dark: "#a07aff", earth: "#d6a86e", fire: "#ff8a3c", ice: "#8fdcff", light: "#fff0a0", poison: "#c27aff" };
export const SEAL_ICON = `${FORGE}Skill%20Icon/Elsword/Lu/LuCielSkill22.png`;
const AO_ICON = `${FORGE}Skill%20Icon/Elsword/Lu/NBTrans5.png`;
const FUSE_ICON = `${FORGE}Skill%20Icon/Elsword/Lu/DemActive9.png`;
const RAPID_ICON = `${FORGE}Skill%20Icon/Elsword/Lu/LuCielSkill17.png`;
const ATT_C = { eager: "#f0ad3e", angry: "#e0574c", sneaky: "#a77ae6", scared: "#5fb2e0" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap1 = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);
export const elImg = (el, cls = "") => (EL_ICON[el] ? `<img class="tm-el${cls}" src="${FORGE}Buff%20Icon/${EL_ICON[el]}.png" alt="${el}">` : "");
const elW = (el) => `<span class="tm-elw" style="--ec:${EL_COL[el] ?? "#ccc"}">${esc(el)}</span>`;
const attTag = (a) => `<span class="tm-att" style="--ac:${ATT_C[a] ?? "#ccc"}">${esc(R.ATT_LABEL[a] ?? a)}</span>`;
const mp = (n) => `<span class="tm-mp">${n} MP</span>`;
const segs = (n, col, cls = "") => `<span class="tm-segs${cls}" style="--ac:${col}">${[0, 1, 2, 3].map((i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
const portOf = (c) => c?.img || c?.battler || SEAL_ICON;
const actorOf = (uuid) => { try { return uuid ? globalThis.fromUuidSync?.(uuid) ?? null : null; } catch { return null; } };

export function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const l = document.createElement("link"); l.id = CSS_ID; l.rel = "stylesheet"; l.href = CSS_URL; document.head.appendChild(l);
}

// ───────── state (one window per client)
const H = { root: null, actorUuid: null, view: "closed", tab: "stock", sel: null, ro: false, pick: null, msg: "", resolve: null, id: null, watchers: false, drag: null, hud: null, hudSig: "" };

// ───────── dock above this client's plate (the Ace / Monk rule)
function placeHost() {
  const host = H.root?.querySelector(".tm-dock"); if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  let left = window.innerWidth - 996, bottom = 186, s = 1;
  if (r && r.width) {
    const tr = getComputedStyle(unit.closest(".dhud-plate-root")).transform;
    const m = /matrix\(([^,]+)/.exec(tr ?? ""); s = m ? Number(m[1]) || 1 : 1;
    left = r.left + 66 * s; bottom = dockBottomAbovePlate(r, s);
  }
  left = Math.max(8, Math.min(left, window.innerWidth - (616 * s + 16)));
  host.style.left = `${Math.round(left)}px`; host.style.bottom = `${Math.round(bottom)}px`; host.style.scale = s === 1 ? "" : String(s);
}

// Where the open window sits (class-hud-host.js): the owner above their plate (placeHost), a watcher above the
// Tamer's party card, a GM docked in the desk (its pick follows the player's while the desk is on Watch).
function placeTm() {
  const host = H.root?.querySelector(".tm-dock"); if (!host) return;
  const sig = `${H.ro}|${H.actorUuid}`;
  if (!H.hud || H.hudSig !== sig) {
    H.hud?.release();
    H.hud = hostClassHud({ root: H.root, host, kind: "tamer", actorRef: H.actorUuid, watch: H.ro, ownerPlace: placeHost, apply: gmFollow, label: "Tamer", sfx: { sel: "[data-tmz],[data-tmtab],[data-tmc],[data-tmpick],[data-tmpar],[data-tmat]" } });
    H.hudSig = sig;
  }
  H.hud.place();
}
function releaseTm() { H.hud?.release(); H.hud = null; H.hudSig = ""; }
/** A GM's docked copy takes the player's live window state while the desk watches them. */
function gmFollow(s) {
  if (!s || H.ro || H.view === "closed") return;
  H.view = s.view ?? H.view; H.tab = s.tab ?? H.tab; H.sel = s.sel ?? null; H.msg = s.msg ?? "";
  if (s.pick && H.pick) H.pick = { ...s.pick, spec: H.pick.spec };
  paint();
}

// ───────── markup (the mockup's)
function card(c, o = {}) {
  if (!c) return "";
  const ov = o.overlay || (c.spentNow ? "SPENT" : "");
  const cls = ["tm-card", o.mini ? "mini" : "", R.slotsOf(c) === 2 ? "elite" : "", ov ? "covered" : "", o.sel ? "sel" : "", o.dim ? "dim" : "", o.mark ? "mark" : ""].filter(Boolean).join(" ");
  const drag = o.drag && !H.ro && !c.spentNow ? ` draggable="true" data-tmd="${esc(c.key)}"` : "";
  const affs = `<span class="tm-caff"><span class="rs"><em>RS</em>${c.rs ? elImg(c.rs) : '<i class="q">?</i>'}</span><span class="vu"><em>VU</em>${c.vu ? elImg(c.vu) : '<i class="q">?</i>'}</span>${o.mini ? "" : `<span class="at"><em>ATK</em>${(c.attacks ?? []).map((t) => elImg(t.element)).join("")}</span>`}</span>`;
  return `<button type="button" class="${cls}" style="--ac:${ATT_C[c.attitude] ?? "#ccc"}" data-tmc="${esc(c.key)}" data-tmtip="${esc(c.key)}"${drag}${H.ro ? ' tabindex="-1"' : ""}>
    <span class="tm-cport"><img src="${esc(portOf(c))}" alt=""></span>
    <span class="tm-catt">${esc(R.ATT_LABEL[c.attitude] ?? "")}</span>${R.slotsOf(c) === 2 ? '<span class="tm-celite">Elite · 2 slots</span>' : ""}
    ${affs}
    <span class="tm-clv">Lv<b>${Number(c.level) || 0}</b></span><span class="tm-crace">${esc(cap1(c.species))}</span>
    <b class="tm-cname">${esc(c.name)}</b>
    ${ov ? `<span class="tm-cover"><b>${ov}</b>${ov === "SPENT" ? "<small>until the scene ends</small>" : ""}</span>` : ""}
    ${o.guard ? '<em class="tm-guard">GUARD</em>' : ""}${o.mark ? `<em class="tm-mk">${esc(o.mark)}</em>` : ""}${o.isNew ? '<em class="tm-new">NEW</em>' : ""}
  </button>`;
}
const empties = (n, mini) => Array.from({ length: Math.max(0, n) }, () => `<span class="tm-card empty${mini ? " mini" : ""}"><span>Empty</span></span>`).join("");
const sec = (t, extra = "") => `<div class="tm-sec"><span>${t}</span><i></i>${extra}</div>`;
const help = (text, right = "", bad = false) => `<div class="tm-help"><b class="tm-helpk">Help</b><span class="tm-helpt${bad ? " bad" : ""}">${text}</span>${right}</div>`;
const ask = (icon, title, sub) => `<div class="tm-ask"><img src="${icon}" alt=""><span><b>${title}</b><small>${sub}</small></span></div>`;
function head(V, title, { tabs = false, x = true, sub = "" } = {}) {
  const tb = tabs ? `<span class="tm-tabs" role="tablist">${[["stock", "Stock"], ["detail", "Detail"]].map(([k, n]) => `<button type="button" role="tab" class="tm-tab${H.tab === k ? " on" : ""}" data-tmtab="${k}">${n}</button>`).join("")}${V.talk ? `<button type="button" role="tab" class="tm-tab${H.view === "talks" ? " on" : ""}" data-tmtab="talks">Talks</button>` : ""}</span>` : "";
  const watch = H.ro ? `<span class="tm-watch"><img src="${esc(V.actorImg)}" alt="">${H.peekRo ? "Looking" : "Watching"} · ${esc(V.actorName)}</span>${H.peekRo ? '<button type="button" class="tm-x" data-tmz="x" aria-label="Close">×</button>' : ""}` : x ? '<button type="button" class="tm-x" data-tmz="x" aria-label="Close">×</button>' : "";
  return `<div class="tm-head"><span class="tm-slab"><span class="tm-seal"><img src="${SEAL_ICON}" alt=""></span><b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</span>${tb}
    <span class="tm-count"><small>Stock</small><b>${V.used}<i>/</i>${V.cap}</b></span>${watch}</div>`;
}
function activeStrip(V) {
  const ao = { acc: R.attitudesCount(V.creatures, V.sceneKey), dmg: R.allOutDamage(V.creatures, V.sceneKey) }, L = V.lend;
  return `<div class="tm-active"><span class="tm-lbl">Active</span><span class="tm-me"><img src="${esc(V.actorImg)}" alt=""><b>${esc(V.actorName)}</b></span>
    ${L && (L.rs || L.vu) ? `${L.rs ? `<span class="tm-affnow rs">${elImg(L.rs)}<b>RS</b> ${elW(L.rs)}</span>` : ""}${L.vu ? `<span class="tm-affnow vu">${elImg(L.vu)}<b>VU</b> ${elW(L.vu)}</span>` : ""}<small class="tm-from">from <b>${esc(L.name)}</b> · till your next turn</small>`
      : '<small class="tm-from">Your own Affinities</small>'}
    <span class="tm-ao" data-tmtipx="ao"><img src="${AO_ICON}" alt=""><span>+${ao.acc} <small>Acc</small></span><span>+${ao.dmg} <small>dmg</small></span></span></div>`;
}
function detailPane(V, c) {
  if (!c) return `<div class="tm-detl empty"><span>Pick a creature.</span></div>`;
  const aff = R.ELEMENTS.map((el) => { const m = c.rs === el ? "rs" : c.vu === el ? "vu" : ""; return `<span class="tm-afc ${m}" data-tmtipx="aff:${el}:${m}">${elImg(el)}<b>${m ? m.toUpperCase() : "–"}</b></span>`; }).join("");
  const atks = (c.attacks ?? []).map((x) => `<div class="tm-atk" style="--ec:${EL_COL[x.element] ?? "#ccc"}">${elImg(x.element)}<span><b>${esc(x.name)}</b><small>【${esc(x.A1)} + ${esc(x.A2)}】 <span class="tm-dmg">HR + ${R.creatureDamageBonus(V.level)}</span> ${elW(x.element)} · ${esc(x.range)}</small></span></div>`).join("");
  const guard = V.guardKey === c.key;
  // Release / Rename ask inside the panel (user 12-17: no window in the middle of the screen)
  const ask = !H.ro && H.ask?.key === c.key ? H.ask.kind : null;
  const askRow = ask === "release" ? `<div class="tm-fo tm-confirm"><span class="tm-lbl">Release <b>${esc(c.name)}</b>? It leaves your stock for good.</span><button type="button" class="tm-btn" data-tmz="releaseok">Release</button><button type="button" class="tm-btn ghost" data-tmz="askno">Keep</button></div>`
    : ask === "rename" ? `<div class="tm-fo tm-confirm"><span class="tm-lbl">New name</span><input class="tm-name-in" data-tmrename maxlength="40" value="${esc(c.name)}"><button type="button" class="tm-btn" data-tmz="renameok">Save</button><button type="button" class="tm-btn ghost" data-tmz="askno">Cancel</button></div>`
    : "";
  const tools = H.ro ? "" : askRow || `<div class="tm-fo"><button type="button" class="tm-btn ghost" data-tmz="rename">Rename</button>${V.hasIntercept ? `<button type="button" class="tm-btn ghost${guard ? " on" : ""}" data-tmz="guard">${guard ? "Guarding first" : "Guard first"}</button>` : ""}<button type="button" class="tm-btn ghost" data-tmz="release">Release</button></div>`;
  return `<div class="tm-detl" style="--ac:${ATT_C[c.attitude] ?? "#ccc"}">
    <div class="tm-dport"><img src="${esc(portOf(c))}" alt=""><span class="tm-catt">${esc(R.ATT_LABEL[c.attitude] ?? "")}</span>${R.slotsOf(c) === 2 ? '<span class="tm-celite">Elite · 2 slots</span>' : ""}
      <span class="tm-dlv">Lv<b>${Number(c.level) || 0}</b></span><span class="tm-dname"><small>${esc(cap1(c.species))}${c.from ? ` · ${esc(c.from.join(" + "))}` : ""}</small><b>${esc(c.name)}</b></span>
      ${c.spentNow ? '<span class="tm-cover"><b>SPENT</b><small>until the scene ends</small></span>' : ""}</div>
    ${sec("Affinities", '<small class="tm-secn">kept when it joined</small>')}<div class="tm-affrow">${aff}</div>
    ${sec("Attacks", `<small class="tm-secn">${mp(R.CREATURE_ATTACK_MP)} each</small>`)}<div class="tm-atks">${atks}</div>${tools}</div>`;
}
function grid(V, each = () => ({})) { return `<div class="tm-grid">${V.creatures.map((c) => card(c, each(c))).join("")}${empties(V.cap - V.used, false)}</div>`; }
function miniGrid(V, each = () => ({})) { return `<div class="tm-mgrid">${V.creatures.map((c) => card(c, { mini: true, ...each(c) })).join("")}</div>`; }
function negBlock(V, t, full) {
  if (!t) return "";
  const col = ATT_C[t.attitude] ?? "#ccc", n = full ? 4 : Number(t.filled) || 0, pair = (R.PAIR[t.attitude] ?? []).join(" + "), cost = R.COST[t.attitude] ?? {};
  return `<div class="tm-neg" style="--ac:${col}">
    <div class="tm-negport"><img src="${esc(t.img || t.battler || SEAL_ICON)}" alt=""><span class="tm-catt">${esc(R.ATT_LABEL[t.attitude] ?? "")}</span><span class="tm-clv">Lv<b>${Number(t.level) || 0}</b></span><b class="tm-cname">${esc(t.name)}</b></div>
    <div class="tm-negmain"><div class="tm-clock"><span class="tm-lbl">${full ? "Clock full" : "Talks"}</span>${segs(n, col, " lg")}<b>${n}<i>/</i>4</b></div>
      <div class="tm-facts"><span><small>Check</small><b>${esc(pair)}</b> vs DL <b>${Number(t.dl) || 0}</b></span>
        <span><small>It wants</small><b class="tm-wantv">${t.price ? `${t.price.amount} ${esc(cost.label ?? "")}` : `1d6 × ${cost.mult ?? 1}${t.elite ? " × 2" : ""} ${esc(cost.label ?? "")}`}</b></span></div></div></div>`;
}

function viewModel() {
  const actor = actorOf(H.actorUuid);
  if (!actor) return null;
  const v = liveView(actor), sk = skillsOf(actor);
  return { ...v, actorName: actor.name, actorImg: actor.img, level: levelOf(actor), guardKey: v.guard ?? null, hasIntercept: (sk.intercept ?? 0) > 0, talk: v.talk ?? null };
}
function panelHTML(V) {
  const ro = H.ro ? " ro" : "", sel = V.creatures.find((c) => c.key === H.sel) ?? V.creatures[0] ?? null;
  if (H.view === "detail") return `<div class="tm-panel${ro}">${head(V, "Tether Seal", { tabs: true })}<div class="tm-det">${detailPane(V, sel)}<div class="tm-detr">${sec("Stock")}${miniGrid(V, (x) => ({ sel: x.key === sel?.key, guard: V.guardKey === x.key }))}</div></div>${help(esc(H.msg || "Pick a card to see its sheet."))}</div>`;
  if (H.view === "talks") return `<div class="tm-panel slim${ro}">${head(V, "Negotiation", { tabs: true })}${negBlock(V, V.talk, false)}${help("Talks play on the battlefield. Allies can <b>Help Negotiate</b> (Objective).")}</div>`;
  if (H.view === "recruit") return recruitHTML(V);
  if (H.view === "fuse") return fuseHTML(V);
  const spent = V.creatures.filter((c) => c.spentNow).map((c) => esc(c.name));
  return `<div class="tm-panel${ro}">${head(V, "Tether Seal", { tabs: true })}${activeStrip(V)}${sec("Stock", spent.length ? `<small class="tm-secn">${spent.join(", ")} spent until the scene ends</small>` : "")}${grid(V, (c) => ({ sel: H.sel === c.key, guard: V.guardKey === c.key }))}${help(esc(H.msg || "Click a card for its sheet."))}</div>`;
}
function recruitHTML(V) {
  const P = H.pick, c = { ...P.spec.creature, rs: P.rs, vu: P.vu };
  const rel = P.release ?? [], after = V.used - V.creatures.filter((x) => rel.includes(x.key)).reduce((n, x) => n + R.slotsOf(x), 0) + R.slotsOf(c);
  const ready = (!P.spec.rsOpts.length || P.rs) && (!P.spec.vuOpts.length || P.vu) && after <= V.cap;
  const chips = (kind, all) => all.map((el) => `<button type="button" class="tm-elpick ${kind}${P[kind] === el ? " on" : ""}" data-tmpick="${kind}:${el}" style="--ec:${EL_COL[el]}"${H.ro ? " disabled" : ""}>${elImg(el)}${el}${all.length === 1 ? "<small>only one</small>" : ""}</button>`).join("") || '<small class="tm-secn">none</small>';
  const pr = P.spec.price;
  return `<div class="tm-panel${H.ro ? " ro" : ""}">${head(V, "Negotiation", { x: false, sub: "clock full" })}${negBlock(V, { ...(P.spec.talk ?? {}), price: pr }, true)}
    <div class="tm-step done"><span class="tm-stepn">1</span><span class="tm-steph">Price</span><span class="tm-stepb"><span class="tm-paid">Paid on the stage: ${pr?.amount ?? 0} ${esc(pr?.label ?? "")}</span></span></div>
    <div class="tm-step${P.rs && P.vu ? " done" : ""}"><span class="tm-stepn">2</span><span class="tm-steph">Keep one of each</span>
      <span class="tm-stepb"><span class="tm-pickl rs">RS</span>${chips("rs", P.spec.rsOpts)}<span class="tm-pickl vu">VU</span>${chips("vu", P.spec.vuOpts)}</span></div>
    ${P.spec.needRoom ? `<div class="tm-step col${after <= V.cap ? " done" : ""}"><span class="tm-stepn">3</span><span class="tm-steph">Stock full · ${P.keep === false ? "release" : "send to Box"}</span>
      ${H.ro ? "" : `<span class="tm-stepb"><button type="button" class="tm-btn ghost" data-tmz="keepmode">${P.keep === false ? "Send to Box instead" : "Release instead"}</button><button type="button" class="tm-btn ghost" data-tmz="newtobox">Newcomer to Box</button></span>`}
      <div class="tm-relrow"><span class="tm-newc">${card({ ...c, key: "__new" }, { mini: true, drag: true })}<small>newcomer</small></span><span class="tm-arrowr"></span>
      ${miniGrid(V, (x) => ({ mark: rel.includes(x.key) ? (P.keep === false ? "Release" : "To Box") : "", dim: rel.length && !rel.includes(x.key) }))}</div>
      ${H.ro ? "" : `<div class="tm-boxrow"><button type="button" class="tm-btn ghost" data-tmz="keepmode">${P.keep === false ? "Send to Box instead" : "Release instead"}</button><button type="button" class="tm-btn ghost" data-tmz="newtobox">Newcomer to Box</button></div>`}</div>` : ""}
    ${help(esc(H.msg || (after > V.cap ? (P.keep === false ? "Drag the newcomer onto a creature to release it, or click that creature." : "Drag the newcomer onto a creature to send it to your Box, or click that creature.") : `Ready: ${esc(c.name)} joins.`)),
      H.ro ? "" : `<button type="button" class="tm-btn ghost" data-tmz="back">Let it go</button><button type="button" class="tm-btn go" data-tmz="recruit"${ready ? "" : " disabled"}>Recruit</button>`, !!H.msg)}</div>`;
}
function fuseHTML(V) {
  const P = H.pick, find = (k) => V.creatures.find((x) => x.key === k) ?? null, a = find(P.sock[0]), b = find(P.sock[1]), full = a && b;
  const elite = full && P.spec.eliteRecruitment && (R.slotsOf(a) === 2 || R.slotsOf(b) === 2), max = elite ? 3 : 2;
  const pool = full ? [...(a.attacks ?? []).map((t, i) => ({ t, k: [0, i] })), ...(b.attacks ?? []).map((t, i) => ({ t, k: [1, i] }))] : [];
  const res = full ? R.fuse(a, b, { parent: P.parent, attacks: P.atks, name: P.name, eliteRecruitment: P.spec.eliteRecruitment, key: "__res" }) : null;
  const sock = (i, c) => `<div role="button" class="tm-sock${c ? " full" : ""}${full && P.parent === i ? " parent" : ""}" data-tmdrop="sock:${i}">${c ? card(c, { mini: true }) : `<span class="tm-sockph">Drop creature ${i + 1}</span>`}</div>`;
  const opts = full ? `<div class="tm-fopts">
      <div class="tm-fo"><span class="tm-lbl">Attitude + Affinities from</span>${[a, b].map((p, i) => `<button type="button" class="tm-par${P.parent === i ? " on" : ""}" data-tmpar="${i}" style="--ac:${ATT_C[p.attitude]}"${H.ro ? " disabled" : ""}>${attTag(p.attitude)}<span>${elImg(p.rs)}RS</span><span>${elImg(p.vu)}VU</span><small>${esc(p.name)}</small></button>`).join("")}</div>
      <div class="tm-fo"><span class="tm-lbl">Attacks <b>${P.atks.length}/${max}</b>${elite ? " <i>elite parent: +1, result is elite</i>" : ""}</span>${pool.map(({ t, k }) => { const on = P.atks.some((x) => x[0] === k[0] && x[1] === k[1]);
        return `<button type="button" class="tm-atpick${on ? " on" : ""}" data-tmat="${k.join(":")}" style="--ec:${EL_COL[t.element]}"${(!on && P.atks.length >= max) || H.ro ? " disabled" : ""}>${elImg(t.element)}${esc(t.name)}</button>`; }).join("")}</div>
      <div class="tm-fo"><span class="tm-lbl">Name</span><input class="tm-name-in" data-tmname maxlength="40" value="${esc(P.name || R.defaultFuseName(P.parent ? b : a, P.parent ? a : b))}"${H.ro ? " disabled" : ""}></div></div>` : "";
  const rapid = P.spec.rapid;
  return `<div class="tm-panel${H.ro ? " ro" : ""}">${rapid ? ask(RAPID_ICON, "Rapid Hybridization", "1 FP · fuse now and wear the new Affinities until your next turn") : ask(FUSE_ICON, "Hybridization", "once per rest · two creatures become one")}${head(V, "Fusion", { x: false })}
    <div class="tm-fuse">${sock(0, a)}<span class="tm-plus">+</span>${sock(1, b)}<span class="tm-arrowr big"></span>
      <div class="tm-fres">${res?.ok ? card({ ...res.creature, spentNow: false }, {}) : '<span class="tm-unknown"><b>?</b><small>Result</small></span>'}<span class="tm-flash"></span></div></div>
    ${opts}${sec("Stock", '<small class="tm-secn">spent creatures can\'t be fused</small>')}<div class="tm-strip">${V.creatures.map((c) => card(c, { mini: true, drag: !P.sock.includes(c.key), sel: H.sel === c.key, dim: P.sock.includes(c.key) })).join("")}</div>
    ${help(esc(H.msg || (full ? (res?.ok ? `${res.creature.name}: RS ${res.creature.rs ?? "–"} · VU ${res.creature.vu ?? "–"}` : res?.reason ?? "") : "Drag two creatures into the sockets, or click a card, then a socket.")),
      H.ro ? "" : `<button type="button" class="tm-btn ghost" data-tmz="back">Cancel</button><button type="button" class="tm-btn go" data-tmz="fuse"${res?.ok ? "" : " disabled"}>Fuse${rapid ? " <small>1 FP</small>" : ""}</button>`, !!H.msg)}</div>`;
}

// ───────── tooltip (own panel)
let tipEl = null;
function tipHTML(V, key) {
  if (key === "ao") return "<b>All-Out Attack</b> (10 MP, on any attack): +1 Accuracy per different attitude in your stock, or +2 damage per creature of your biggest attitude group. Spent creatures don't count.";
  if (key.startsWith("aff:")) { const [, el, m] = key.split(":"); return `<b>${esc(cap1(el))}</b>: ${m === "rs" ? '<span class="rs">Resistance</span> (half damage)' : m === "vu" ? '<span class="vu">Vulnerability</span> (double damage)' : "normal"}`; }
  const c = V.creatures.find((x) => x.key === key) ?? (H.pick?.spec?.creature?.key === key ? H.pick.spec.creature : null);
  if (!c) return "";
  return `<b>${esc(c.name)}</b> · Lv ${Number(c.level) || 0} · ${esc(cap1(c.species))}<br>${attTag(c.attitude)} talks with ${esc((R.PAIR[c.attitude] ?? []).join(" + "))}<br>
    <span class="rs">RS</span> ${c.rs ? esc(c.rs) : "–"} · <span class="vu">VU</span> ${c.vu ? esc(c.vu) : "–"}<br>${(c.attacks ?? []).map((t) => `${esc(t.name)} (${esc(t.element)}, ${esc(t.range)})`).join("<br>")}
    ${c.spentNow ? "<br>Spent by Interceptor: no attacks, no fusion, not counted for All-Out Attack until the scene ends." : ""}`;
}
function bindTips(root) {
  root.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest?.("[data-tmtip],[data-tmtipx]"); if (!t) return;
    const V = viewModel(); if (!V) return;
    const html = tipHTML(V, t.dataset.tmtipx ?? t.dataset.tmtip); if (!html) return;
    tipEl?.remove(); tipEl = document.createElement("div"); tipEl.className = "fu-tm-tip2"; tipEl.innerHTML = html; document.body.appendChild(tipEl);
    const r = t.getBoundingClientRect(); tipEl.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - tipEl.offsetWidth - 8))}px`; tipEl.style.top = `${Math.max(8, r.top - tipEl.offsetHeight - 8)}px`;
  });
  root.addEventListener("mouseout", (ev) => { if (ev.target.closest?.("[data-tmtip],[data-tmtipx]")) { tipEl?.remove(); tipEl = null; } });
}

// ───────── paint + input
function ensureRoot() {
  ensureStyles();
  let root = document.getElementById(ROOT_ID);
  if (!root) {
    root = document.createElement("div"); root.id = ROOT_ID; root.className = "fu-tm";
    root.innerHTML = '<div class="tm-dock"></div>'; document.body.appendChild(root);
    root.addEventListener("click", onClick); root.addEventListener("change", onChange);
    root.addEventListener("keydown", (ev) => {   // inline Rename: Enter saves, Esc cancels
      if (!ev.target.closest?.("[data-tmrename]")) return;
      if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); saveRename(actorOf(H.actorUuid), viewModel()); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); H.ask = null; paint(); }
    });
    root.addEventListener("dragstart", (ev) => { const k = ev.target.closest?.("[data-tmd]")?.dataset.tmd; if (!k || H.ro) return; H.drag = k; ev.dataTransfer?.setData("text/plain", k); });
    root.addEventListener("dragover", (ev) => { if (H.drag && ev.target.closest?.("[data-tmdrop],[data-tmc]")) ev.preventDefault(); });
    root.addEventListener("drop", (ev) => { ev.preventDefault(); const k = H.drag; H.drag = null; if (!k) return; const t = ev.target.closest?.("[data-tmdrop]")?.dataset.tmdrop ?? (ev.target.closest?.("[data-tmc]") ? `card:${ev.target.closest("[data-tmc]").dataset.tmc}` : null); if (t) dropOn(k, t); });
    bindTips(root);
    window.addEventListener("resize", () => { if (!H.hud) placeHost(); });
    H.root = root;
  }
  return root;
}
export function paint() {
  if (H.view === "closed") { releaseTm(); H.root?.querySelector(".tm-dock")?.replaceChildren(); tipEl?.remove(); return; }
  const V = viewModel(); if (!V) { close(); return; }
  ensureRoot();
  H.root.querySelector(".tm-dock").innerHTML = panelHTML(V);
  placeTm(); sendWatch("state");
}
function dropOn(k, target) {
  const P = H.pick;
  if (H.view === "fuse" && target.startsWith("sock:")) { const i = Number(target.slice(5)); const other = P.sock[1 - i]; if (other === k) P.sock[1 - i] = null; P.sock[i] = k; P.atks = []; P.name = ""; H.msg = ""; paint(); return; }
  if (H.view === "recruit" && k === "__new" && target.startsWith("card:")) toggleRelease(target.slice(5));
}
function toggleRelease(key) { const P = H.pick; const r = new Set(P.release ?? []); if (r.has(key)) r.delete(key); else r.add(key); P.release = [...r]; H.msg = ""; paint(); }
async function onClick(ev) {
  // a read-only PEEK (an ally's chip) can browse and close; a mirrored watch copy follows its owner and takes no clicks
  if (H.peekRo && !H.hud?.locked) {
    const e = ev.target.closest?.("[data-tmz],[data-tmtab],[data-tmc]"); if (!e) return;
    const d = e.dataset;
    if (d.tmz === "x") { close(); return; }
    if (d.tmtab) { H.view = d.tmtab === "talks" ? "talks" : d.tmtab === "detail" ? "detail" : "stock"; H.tab = d.tmtab; paint(); return; }
    if (d.tmc && d.tmc !== "__new") { H.sel = d.tmc; H.view = "detail"; H.tab = "detail"; paint(); }
    return;
  }
  if (H.ro || H.hud?.locked) return;
  const el = ev.target.closest?.("[data-tmz],[data-tmtab],[data-tmc],[data-tmpick],[data-tmpar],[data-tmat],[data-tmdrop]"); if (!el) return;
  const d = el.dataset, actor = actorOf(H.actorUuid), V = viewModel();
  if (d.tmtab) { H.view = d.tmtab === "talks" ? "talks" : d.tmtab === "detail" ? "detail" : "stock"; H.tab = d.tmtab; paint(); return; }
  if (d.tmpick) { const [k, e] = d.tmpick.split(":"); H.pick[k] = e; paint(); return; }
  if (d.tmpar) { H.pick.parent = Number(d.tmpar); H.pick.name = ""; paint(); return; }
  if (d.tmat) { const [p, i] = d.tmat.split(":").map(Number); const L = H.pick.atks; const j = L.findIndex((x) => x[0] === p && x[1] === i); if (j >= 0) L.splice(j, 1); else L.push([p, i]); paint(); return; }
  if (d.tmdrop) { if (H.sel) { dropOn(H.sel, d.tmdrop); H.sel = null; } return; }
  if (d.tmc) {
    if (H.view === "recruit") { if (d.tmc !== "__new" && V?.creatures.some((c) => c.key === d.tmc)) toggleRelease(d.tmc); return; }
    if (H.view === "fuse") { const c = V?.creatures.find((x) => x.key === d.tmc); if (c?.spentNow) { H.msg = "Spent creatures can't be fused."; paint(); return; }
      const P = H.pick; if (!P.sock[0]) dropOn(d.tmc, "sock:0"); else if (!P.sock[1] && P.sock[0] !== d.tmc) dropOn(d.tmc, "sock:1"); else { H.sel = d.tmc; paint(); } return; }
    H.sel = d.tmc; H.ask = null; if (H.view === "stock") { H.view = "detail"; H.tab = "detail"; } paint(); return;
  }
  const z = d.tmz;
  if (z === "x") { close(); return; }
  if (z === "back") { finish(null); return; }
  if (z === "recruit") { const P = H.pick, rel = P.release ?? [], boxing = P.keep !== false; finish({ ok: true, rs: P.rs, vu: P.vu, release: boxing ? [] : rel, box: boxing ? rel : [] }); return; }
  // house rule (the Creature Box): a full Seal sends the picked creature to the Box by default; "Release instead" flips it
  if (z === "keepmode") { H.pick.keep = H.pick.keep === false; H.msg = ""; paint(); return; }
  if (z === "newtobox") { const P = H.pick; if ((P.spec.rsOpts.length && !P.rs) || (P.spec.vuOpts.length && !P.vu)) { H.msg = "Keep one Resistance and one Vulnerability first."; paint(); return; }
    finish({ ok: true, rs: P.rs, vu: P.vu, release: [], box: [], toBox: true }); return; }
  if (z === "fuse") { const P = H.pick; finish({ a: P.sock[0], b: P.sock[1], parent: P.parent, attacks: P.atks, name: (H.root.querySelector("[data-tmname]")?.value ?? P.name ?? "").trim() }); return; }
  if (!actor || !H.sel) return;
  if (z === "guard") { const on = V.guardKey === H.sel; await storeOp(actor, "setGuard", { key: on ? null : H.sel }); paint(); return; }
  // Release / Rename: asked inside the panel's detail pane (no centred dialog)
  if (z === "release" || z === "rename") { if (!V.creatures.some((x) => x.key === H.sel)) return; H.ask = { kind: z, key: H.sel }; paint();
    if (z === "rename") { const i = H.root?.querySelector("[data-tmrename]"); i?.focus(); i?.select(); } return; }
  if (z === "askno") { H.ask = null; paint(); return; }
  if (z === "releaseok") { const c = V.creatures.find((x) => x.key === H.ask?.key); H.ask = null; if (!c) { paint(); return; }
    await storeOp(actor, "release", { key: c.key }); H.sel = null; paint(); return; }
  if (z === "renameok") { await saveRename(actor, V); return; }
}
async function saveRename(actor, V) {
  const c = V?.creatures.find((x) => x.key === H.ask?.key);
  const nm = String(H.root?.querySelector("[data-tmrename]")?.value ?? "").trim();
  H.ask = null;
  if (c && nm) await storeOp(actor, "rename", { key: c.key, name: nm });
  paint();
}
function onChange(ev) { const i = ev.target.closest?.("[data-tmname]"); if (i && H.pick) H.pick.name = i.value; }
function finish(val) { const r = H.resolve; H.resolve = null; H.pick = null; H.msg = ""; H.view = "stock"; close(); r?.(val); }

// ───────── open / close
// readOnly (class gauge peek rule, user 12-17): an ally's chip / a GM = a look at that Tamer's stock above their card
// (GM: the desk); nothing can be released, renamed or guarded from it, and it isn't mirrored.
export function open({ actorUuid, view = "stock", readOnly = false } = {}) {
  if (!actorUuid) return;
  if (H.resolve) return;   // a pick is up
  H.actorUuid = actorUuid; H.view = view; H.tab = view === "detail" ? "detail" : "stock"; H.ro = !!readOnly; H.peekRo = !!readOnly; H.ask = null; H.msg = "";
  H.id = foundry.utils.randomID(8); if (!H.ro) sendWatch("open"); paint(); Hooks.callAll("fuTamerPanel", { open: true, actorUuid });
}
export function close() {
  if (H.resolve) { const r = H.resolve; H.resolve = null; H.pick = null; r(null); }
  const was = H.view !== "closed"; H.view = "closed"; paint(); if (was && !H.ro) sendWatch("close");
  Hooks.callAll("fuTamerPanel", { open: false, actorUuid: H.actorUuid });
}
export const isOpen = () => H.view !== "closed";
export const openActor = () => (H.view !== "closed" ? H.actorUuid : null);
export function toggle(actorUuid, { readOnly = false } = {}) { if (isOpen() && H.actorUuid === actorUuid && !H.resolve) close(); else open({ actorUuid, readOnly }); }
/** a pick in the window (TAMER_PANEL remote pick or local): resolves the pick object or null */
export function openPanelPick({ spec = {}, externalCancel = null } = {}) {
  return new Promise((resolve) => {
    if (H.resolve) { const r = H.resolve; H.resolve = null; r(null); }
    H.actorUuid = spec.actorUuid; H.ro = false; H.peekRo = false; H.msg = ""; H.id = foundry.utils.randomID(8);
    if (spec.mode === "recruit") { H.view = "recruit"; H.pick = { spec, rs: spec.rsOpts?.length === 1 ? spec.rsOpts[0] : null, vu: spec.vuOpts?.length === 1 ? spec.vuOpts[0] : null, release: [] }; }
    else { H.view = "fuse"; H.pick = { spec, sock: [null, null], parent: 0, atks: [], name: "" }; }
    H.resolve = resolve;
    try { externalCancel?.(() => finish(null)); } catch { /* */ }
    sendWatch("open"); paint();
  });
}

// ───────── spectator mirror (read-only copy on the other players)
const ACTION = "FU_TAMER_PANEL_WATCH";
let _sock = null;
function sock() {
  if (_sock) return _sock;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try { _sock = window.socketlib.registerModule(MOD); _sock.register(ACTION, (m) => receiveWatch(m)); } catch (e) { console.warn(TAG, "watch socket", e); _sock = null; }
  return _sock;
}
function snapshot() { const P = H.pick ? { ...H.pick, spec: H.pick.spec } : null; return { actorUuid: H.actorUuid, view: H.view, tab: H.tab, sel: H.sel, msg: H.msg, pick: P }; }
function sendWatch(op) {
  // The GM's racing copy stays quiet (as every class HUD's): the players watch the Tamer's own window.
  if (H.ro || game.user?.isGM || !inBattle()) return;
  const to = (game.users?.contents ?? []).filter((u) => u.active && u.id !== game.user?.id).map((u) => u.id);
  if (!to.length) return;
  try { sock()?.executeForUsers(ACTION, to, { op, id: H.id, state: op === "close" ? null : snapshot() }); } catch (e) { console.warn(TAG, "watch send", e); }
}
export function receiveWatch(m = {}, { force = false } = {}) {
  // GM: a docked racing copy follows the Tamer's window (Watch); otherwise the watch copy docks in the desk.
  if (!force && m.op !== "close" && gmRoute("tamer", { op: "state", state: m.state })) return;
  if (!force && m.op === "close" && game.user?.isGM && H.hud && !H.ro) return;
  if (!H.ro && H.view !== "closed") return;   // this client has its own window up: keep it
  if (m.op === "close") { if (H.ro && H.id === m.id) { H.view = "closed"; paint(); H.ro = false; } return; }
  const s = m.state ?? {}; if (!s.actorUuid) return;
  H.ro = true; H.peekRo = false; H.id = m.id; H.actorUuid = s.actorUuid; H.view = s.view; H.tab = s.tab; H.sel = s.sel; H.msg = s.msg ?? ""; H.pick = s.pick ?? null;
  const V = viewModel(); if (!V) return; ensureRoot(); H.root.querySelector(".tm-dock").innerHTML = panelHTML(V); placeTm();
}
export function installPanel() {
  Hooks.once("ready", () => {
    sock();
    // warm the element icons (a card painted before they load shows an empty RS / VU slot)
    try { for (const n of Object.values(EL_ICON)) { const i = new Image(); i.src = `${FORGE}Buff%20Icon/${n}.png`; } } catch { /* */ }
  });
  // the stock / talk changed: repaint an open window (the owner's and a watcher's)
  Hooks.on("updateActor", (a, diff) => { if (H.view !== "closed" && a?.uuid === H.actorUuid && foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.tamerStock`)) { if (H.ro) receiveWatch({ op: "state", id: H.id, state: snapshot() }, { force: true }); else paint(); } });
  // The battle stopped: close the window, a pending pick too (it answers null: the recruit / fusion backs out). A pick
  // left waiting kept its caller (RESOLVE) waiting with the battle gone (bug 12-19 #21).
  Hooks.on("fu-director-stopped", () => { if (H.view !== "closed" || H.resolve) close(); });
}
export const _test = { H, viewModel, panelHTML, snapshot };
void stateOf;
