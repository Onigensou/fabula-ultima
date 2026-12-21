/**
 * Ace of Cards — the Card Hand table (approved mockup: class-design/ace-of-cards/hud/card-hud.js, plan page 0e108db6 r1-r10).
 * ---------------------------------------------------------------------------
 * Docked above this client's control plate (lower right, grows up from the plate). Opens on the Ace's client (remote-pick
 * kind ACE_HAND; the GM races an identical copy). Nothing is written to documents: the window returns a CHOICE and the
 * GM re-checks it. The one exception is arming the Trap suit (Draw odds panel), which calls the store's setTrapSuit op.
 *
 *   openHand({ spec, externalCancel, mirror }) → Promise<result | null>   (null = Escape / × / externalCancel)
 *   spec = { actorUuid, name, img, mode: "play"|"mull"|"hol"|"holDrop"|"vanguard"|"reveal", hand, deck (unseen), discard
 *            (last = top), vanguard, trapSuit, pairing {D,C,H,S → element}, sl, mullSl, mp, level, has { rite, bw, duel,
 *            vanguard, trap, hol }, foes [{ name, maxHp, boss }], drawn (deal-in), damage { amount, element } (reveal),
 *            newCard (holDrop), why ("crit"|"fumble", hol) }
 *   results: play     → { ids, set, faces, element, statuses }  |  { action: "vanguard", id }
 *            mull     → { ids }  ([] = keep hand)
 *            hol      → { draw: true|false }
 *            holDrop  → { drop }
 *            vanguard → { id }
 *            reveal   → { id }  ({ id: null } = take the hit)
 *   watchHand({ spec }) → { apply(state), close({ played }) }   (ace-hand-watch.js: the other players' read-only copy)
 *
 * Everything the mockup approved stays: click-only picks, live set hints on the cards (gold = completes now, plain = on
 * the way, faded = leads nowhere), the set-shortcut row (assembles with a staggered lift) with Vanguard at its right end,
 * the Draw odds button + docked panel, our own tooltip panel (never title=), colour-coded keywords, the calm casino Play
 * button, Book1 / BattleCursor_2 / bond chimes, the deck-to-hand deal, and the launch before the battle animation.
 */
import * as R from "./ace-rules.js";
import { sendHandWatch } from "./ace-hand-watch.js";
import { hostClassHud, dockBottomAbovePlate } from "../shared/class-hud-host.js";

const ROOT_ID = "fu-ace-root";
const CSS_ID = "fu-ace-css";
const CSS_URL = "modules/fabula-ultima-companion/scripts/ace/ace-hand.css";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const forge = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");
/** skill icons (the world items' own img) */
const ICON = {
  magic: forge("Skill Icon/FFXIVIcons Battle(PvE)/06_AST/play.png"),
  mull: forge("Skill Icon/FFXIVIcons Battle(PvE)/06_AST/spread.png"),
  vanguard: forge("Skill Icon/CLOSERS/Harpy/Draw.webp"),
  trap: forge("Skill Icon/FFXIVIcons Battle(PvE)/06_AST/royal_road.png"),
  hol: forge("Skill Icon/FFXIVIcons Battle(PvE)/06_AST/neutral_sect.png"),
  rite: forge("Skill Icon/Elsword/Lithia/CynicalSneerSkill4.png"),
};
const SND_SRC = {
  book1: forge("Sound/Soundboard/Book1.ogg"), cursor: forge("Sound/BattleCursor_2.wav"),
  hover: forge("Sound/BattleCursor_4.wav"),   // hover cycling between cards, no click (user 12-17)
  bond1: forge("Sound/bond_level_1.wav"), bond2: forge("Sound/bond_level_2.wav"), bond3: forge("Sound/bond_level_3.wav"),
  bell3: forge("Sound/Soundboard/Bell3.ogg"),
};
/** result views (read-only, close by themselves): the table shows what a deck mechanic just did (user 12-16). */
const RESULT_VIEWS = new Set(["redrew", "drew", "trapflip"]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const setIcon = (id) => `<img class="ac-ic" src="${forge(R.SET_ICON[id])}" alt="">`;
const NAME = R.NAME, ORDER = R.ORDER;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const l = document.createElement("link");
  l.id = CSS_ID; l.rel = "stylesheet"; l.href = CSS_URL;
  document.head.appendChild(l);
}

// ───────── sounds: local only (WebAudio so Book1 can rise in pitch; AudioHelper as the fallback)
let actx = null; const SND = {}; let sndLoading = null;
function sndInit() {
  if (sndLoading) return sndLoading;
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; }
  sndLoading = Promise.all(Object.entries(SND_SRC).map(([k, u]) => (actx ? fetch(u).then((r) => r.arrayBuffer()).then((b) => actx.decodeAudioData(b)).then((d) => { SND[k] = d; }) : Promise.resolve()).catch(() => {})));
  return sndLoading;
}
const uiVol = () => { try { return Number(game.settings.get("core", "globalInterfaceVolume")) || 0.5; } catch { return 0.5; } };
function sfx(k, { vol = .5, rate = 1 } = {}) {
  const v = vol * uiVol() * 1.6;
  if (actx && SND[k]) {
    try {
      if (actx.state === "suspended") actx.resume().catch(() => {});
      const src = actx.createBufferSource(), g = actx.createGain(); src.buffer = SND[k]; src.playbackRate.value = rate; g.gain.value = v;
      src.connect(g).connect(actx.destination); src.start(actx.currentTime + .02);
      return;
    } catch { /* fall back */ }
  }
  try { foundry.audio.AudioHelper.play({ src: SND_SRC[k], volume: Math.min(1, v), loop: false }, false); } catch { /* no sound */ }
}

// ───────── dock above this client's plate (the Floralist / Chanter rule)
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

/** Open the table. Resolves with the result, or null on Escape / × / externalCancel. */
export async function openHand({ spec = {}, externalCancel = null, mirror = false } = {}) {
  return (await mountHand({ spec, externalCancel, mirror })).result;
}
/**
 * After a Mulligan (user 12-16: "should I be able to see which card was redrawn?"): every client shows the hand once
 * more, read-only. The sent-back cards slide to the discard pile, the new ones deal in from the deck with Book1 and a
 * gold outline, a line names both, and the table closes by itself (or on a click). spec = handSpec after the redraw,
 * plus returned / drawn. watch = not this client's own Ace (placement: above the Ace's party card; GM: the desk).
 */
export async function showRedraw({ spec = {}, watch = true, holdMs = null } = {}) {
  return showResult({ spec, kind: "redrew", watch, holdMs });
}
/**
 * Every deck result plays out on the table itself, never in a window of its own (user 12-16: "think of the HUD like a
 * poker table"). kind: "redrew" (Mulligan) | "drew" (Magic Cards' replacement draw: spec.returned = the played cards) |
 * "trapflip" (Trap Card: spec.trap = { cardId, sprung, cap }; spec.hand / deck / discard are AFTER the flip).
 */
export async function showResult({ spec = {}, kind = "redrew", watch = true, holdMs = null } = {}) {
  // the draws hold ~4 s so the new hand can be read (user 12-16: "hold the menu a bit longer after redraw"); a click closes early
  const hold = holdMs ?? (kind === "trapflip" ? 2200 : 4000);
  const h = await mountHand({ spec: { ...spec, mode: kind }, watch, result: true, holdMs: hold });
  return h.result;
}
/** The other players' read-only table, fed the Ace's live state. → { apply(state), close({ played }) } */
export async function watchHand({ spec = {} } = {}) {
  const h = await mountHand({ spec, watch: true });
  return { apply: h.apply, close: h.close };
}

// The battle's first look at the hand deals it in (user 12-16): the 5 opening cards slide from the deck with Book1, like any
// draw. Once per Ace per battle on this client; the Ace's copy sends the same deal to its watchers.
const _firstDealt = new Set();

/**
 * Between turns (user 12-17: "player should be able to view their hand in between turns so they can plan"): the plate
 * chip toggles a read-only look at this player's own hand: the "In hand" set tags (hover lights their cards), Draw odds,
 * the Trap Card suit, a Deck page button. A party member's card chip shows that Ace's hand the same way (read-only;
 * GM: docked in the desk). Not mirrored to anyone (a planning look, not a play). Any real table replaces it.
 */
let _peek = null;   // { actorId, close }
export const peekOpenFor = (actorId) => !!_peek && _peek.actorId === actorId;
export async function peekHand(actor, { readOnly = false } = {}) {
  if (!actor) return null;
  if (_peek?.actorId === actor.id) { const p = _peek; _peek = null; p.close(); return null; }
  if (!_peek && document.getElementById(ROOT_ID)) return null;   // a real table (or a watched one) is up: leave it
  if (_peek) { const p = _peek; _peek = null; p.close(); }
  const { handSpec } = await import("./ace-play.js");
  const h = await mountHand({ spec: handSpec(actor, "peek"), watch: !!readOnly });
  const me = { actorId: actor.id, close: () => h.close() };
  _peek = me;
  const r = await h.result;
  if (_peek === me) _peek = null;
  if (r?.deckpage) globalThis.FUCompanion?.api?.ace?.openClassPage?.(actor);
  return r;
}

async function mountHand({ spec = {}, externalCancel = null, mirror = false, watch = false, result: isResult = false, holdMs = 2200 } = {}) {
  ensureStyles();
  sndInit();
  // a real table (a prompt, a result, someone's play) replaces an open peek cleanly
  if (_peek && spec.mode !== "peek") { const p = _peek; _peek = null; try { p.close(); } catch { /* gone */ } }
  // a watcher's copy never replaces a table this client is playing at
  if (watch && document.querySelector(`#${ROOT_ID}:not(.is-watch)`)) return { result: Promise.resolve(null), apply: () => {}, close: () => {} };
  document.getElementById(ROOT_ID)?.remove();
  const mid = mirror ? (foundry.utils?.randomID?.() ?? `ah-${Date.now()}`) : null;
  const send = (msg) => { if (mid) sendHandWatch({ ...msg, id: mid }); };
  let lastSig = "";
  let firstDeal = [];

  const dealKey = spec.combatId && spec.actorUuid ? `${spec.actorUuid}|${spec.combatId}` : null;
  // only the first Magic Cards table deals; reaction prompts (Trap Card, High or Low) and Mulligan show the hand as it is (user 12-17)
  if (!watch && !isResult && dealKey && (spec.mode || "play") === "play" && !_firstDealt.has(dealKey)) {
    _firstDealt.add(dealKey);
    if (!(spec.drawn || []).length && (spec.hand || []).length) { spec = { ...spec, drawn: spec.hand.slice() }; firstDeal = spec.drawn.slice(); }
  }

  const VIEW_OF = { redrew: "redrew", drew: "drew", trapflip: "trapflip", play: "play", mull: "mull", hol: "hol", holDrop: "holDrop", vanguard: "vg", reveal: "block", trap: "trap", peek: "peek" };
  const pairing = { ...R.DEFAULT_PAIRING, ...(spec.pairing || {}) };
  const has = spec.has || {};
  const H = {
    mode: spec.mode || "play", view: VIEW_OF[spec.mode] || "play", ro: !!watch || isResult,
    returned: (spec.returned || []).slice(), newIds: (spec.drawn || []).slice(), trap: spec.trap || null, trapStage: 0, trapAfter: null,
    sl: Number(spec.sl) || 1, mullSl: Number(spec.mullSl) || 0, lv: Number(spec.level) || 0, mp: Number(spec.mp) || 0,
    deck: (spec.deck || []).slice(), hand: (spec.hand || []).slice(), disc: (spec.discard || []).slice(), vg: (spec.vanguard || []).slice(),
    trapSuit: spec.trapSuit || "H", trapCap: Number(spec.trapCap) || 0, trapSl: Number(spec.trapSl) || 0, foes: spec.foes || [], damage: spec.damage || null, name: spec.name || "The Ace", why: spec.why || "crit",
    sel: [], drops: [], fresh: new Set(spec.mode === "redrew" ? [] : spec.drawn || []), jsel: null, jdrop: null, choice: null, jover: {}, oddsOpen: false, sideRise: false,
    busy: false, readyPop: false, bannerPop: false, rise: true, newId: spec.mode === "holDrop" ? spec.newCard || null : null, element: null, statuses: null, curMatch: null,
  };
  // Trap Card result: the table starts as it was BEFORE the flip (the card still on the deck), then lands it in the discard.
  if (H.view === "trapflip" && H.trap?.cardId) {
    H.trapAfter = { deck: H.deck.slice(), disc: H.disc.slice() };
    const i = H.disc.lastIndexOf(H.trap.cardId); if (i >= 0) H.disc.splice(i, 1);
    H.deck = H.deck.concat([H.trap.cardId]);
  }
  const SUIT = (s) => ({ g: R.GLYPH[s], c: pairing[s], el: R.EL_LABEL[pairing[s]] });
  const lbl = (id) => R.label(id);
  const cl = (ids) => ids.map(lbl).join(" ");
  const maxCards = () => R.maxCards(H.sl);
  const ectx = () => ({ level: H.lv, pairing, bw: !!has.bw, duel: !!has.duel, discardJoker: H.disc.some(R.isJoker) });
  const dopt = () => ({ rite: !!has.rite, over: H.jover });
  const det = (ids) => R.detect(ids, dopt());
  const discJoker = () => H.disc.some(R.isJoker);
  const topDisc = () => H.disc[H.disc.length - 1];

  // what a set does, in words (the mockup's lines), from the rules' plan
  function effect(m) {
    const e = R.effectOf(m, ectx()); if (!e) return null;
    const El = (x) => R.EL_LABEL[x] || x, ign = e.ignoreAffinity ? (e.monarch ? " · ignores RS / IM" : " · ignores RS / IM (joker in discard)") : "";
    const parts = (e.parts || []).filter((x, i) => i < 2 || x).join(" + ");
    let line = "", cap = "";
    switch (e.id) {
      case "monarch":
        line = `777 ${El(e.elements[0])} to every enemy${ign}`;
        cap = H.foes.map((f) => { const d = R.monarchDamageFor(!!f.boss, f.maxHp); return `${esc(f.name)} <b>${d}</b>${f.boss && d < 777 ? ` <small>(boss, 25% of ${f.maxHp})</small>` : ""}`; }).join(" · ");
        break;
      case "jackpot": line = "777 HP and 777 MP to you and every ally · KO'd PCs stand up"; break;
      case "mflush": case "bflush": line = `${e.amount} ${El(e.elements[0])} damage to every enemy (${parts})${ign}`; break;
      case "full": line = e.mode === "inflict" ? "Odd: every enemy suffers 2 of Dazed / Shaken / Slow / Weak (you pick)" : "Even: you and every ally recover 2 of Dazed / Shaken / Slow / Weak (you pick)"; break;
      case "triple": line = `You and every ally regain ${e.hp} HP and ${e.mp} MP`; break;
      case "trouble": line = `${e.amount} damage to up to 2 enemies · ${e.elements.map(El).join(" / ")}${ign}`; break;
      case "pair": line = `A free attack with your weapon, as ${e.elements.map(El).join(" or ")}${e.duel ? ` · Duel Master (thrown / arcane): +${e.duel.dmg} damage, +${e.duel.mp} MP` : ""}`; break;
    }
    return { ...e, line, cap, big: e.id === "monarch" || e.id === "jackpot" };
  }

  // ───────── per-paint memo (the hand-wide searches are the heavy part)
  let memoKey = "", memo = {};
  const memoOf = (name, fn) => { const k = H.hand.join() + "|" + H.deck.length + "|" + JSON.stringify(H.jover) + "|" + H.disc.length; if (k !== memoKey) { memoKey = k; memo = {}; } return name in memo ? memo[name] : (memo[name] = fn()); };
  const handSets = () => memoOf("sets", () => {
    const best = {};
    for (let mask = 3; mask < 1 << H.hand.length; mask++) {
      const sub = H.hand.filter((_, i) => mask & (1 << i)); if (sub.length < 2) continue;
      for (const m of det(sub)) { const e = effect(m); if (!best[m.id] || e.num > best[m.id].e.num) best[m.id] = { m, e, ids: sub }; }
    }
    return ORDER.filter((k) => best[k]).map((k) => best[k]);
  });
  const pct = (x) => (x >= .995 ? "99%" : x < .005 ? "<1%" : Math.round(x * 100) + "%");
  const pAny = (outs, D, k) => { let miss = 1; for (let i = 0; i < k; i++) miss *= Math.max(0, D - outs - i) / Math.max(1, D - i); return 1 - miss; };
  const chases = () => memoOf("chases", () => {
    const hand = H.hand, have = new Set(handSets().map((x) => x.m.id)), rec = {}, D = H.deck.length;
    for (const did of new Set(H.deck)) { const seen = new Set();
      for (let mask = 1; mask < 1 << hand.length; mask++) { const sub = hand.filter((_, i) => mask & (1 << i)).concat([did]); if (sub.length < 2 || sub.length > 5) continue;
        for (const m of det(sub)) { if (have.has(m.id) || m.id === "pair" || seen.has(m.id)) continue; seen.add(m.id);
          const r = (rec[m.id] = rec[m.id] || { id: m.id, outs: 0, keep: null, need: [] }); r.outs++; r.need.push(did);
          if (!r.keep || sub.length - 1 < r.keep.length) { r.keep = sub.filter((x) => x !== did); r.m = m; } } } }
    return ORDER.filter((k) => rec[k]).map((k) => Object.assign(rec[k], { D }));
  });
  const outsTxt = (ids) => { const u = [...new Set(ids)], j = u.filter(R.isJoker).length, n = u.filter((id) => !R.isJoker(id)); return (n.length > 8 ? cl(n.slice(0, 8)) + " …" : cl(n)) + (j ? (n.length ? ", " : "") + (j > 1 ? "Joker ×" + j : "Joker") : ""); };
  const bestPlay = () => handSets().find((x) => x.ids.length <= maxCards() && H.mp >= R.mpCost(x.ids.length));
  const spareCard = (best, ch) => H.hand.filter((id) => !(best ? best.ids : []).includes(id) && !(ch || []).some((c) => c.keep.includes(id)) && !R.isJoker(id)).sort((x, y) => R.card(x).v - R.card(y).v)[0];
  const oddsViews = () => H.view === "play" || H.view === "mull" || H.view === "peek";
  const chaseList = () => { const best = bestPlay(); return chases().filter((c) => !best || ORDER.indexOf(c.id) < ORDER.indexOf(best.m.id)).slice(0, 3); };
  const vgMatch = (id) => !!H.damage && R.vanguardBlocks({ pairing }, id, H.damage.element);

  // ───────── keyword colouring (text between tags only)
  const KW_EL = "Fire|Ice|Air|Earth|Light|Dark|Bolt|Poison|Physical";
  const KW = new RegExp([`(\\d+)(?=(?: (?:${KW_EL}))? damage| (?:${KW_EL})\\b)`, "(\\d+) (HP)", "(\\d+) (MP)", `\\b(${KW_EL})\\b`, "\\b(Dazed|Shaken|Slow|Weak)\\b",
    "\\b(every enemy|up to 2 enemies|you and every ally|every ally|the whole party)\\b", "(ignores RS / IM|ignore Resistance and Immunity|no damage)", "\\b([1-7])([♦♣♥♠])", "\\b(Joker|joker|jokers)\\b"].join("|"), "g");
  const SUITC = { "♦": pairing.D, "♣": pairing.C, "♥": pairing.H, "♠": pairing.S };
  const kw = (html) => String(html).split(/(<[^>]+>)/).map((part) => (part[0] === "<" ? part : part.replace(KW, (m, dmg, hp, _h, mp, _m, el, st, tg, ign, cv, cs, jk) =>
    dmg ? `<span class="kw kw-dmg">${dmg}</span>` : hp ? `<span class="kw kw-hp">${hp} HP</span>` : mp ? `<span class="kw kw-mp">${mp} MP</span>`
      : el ? `<span class="kw kw-el el-${el.toLowerCase()}">${el}</span>` : st ? `<span class="kw kw-st">${st}</span>` : tg ? `<span class="kw kw-tg">${tg}</span>`
        : ign ? `<span class="kw kw-ign">${ign}</span>` : cv ? `<span class="kw kw-card el-${SUITC[cs]}">${cv}${cs}</span>` : jk ? `<span class="kw kw-jk">${jk}</span>` : m))).join("");
  const tipA = (title, lines = [], img = "") => ` data-tip="${(`${img ? `<img src="${img}" alt="">` : ""}<b class="h">${title}</b>` + lines.filter(Boolean).map((l) => `<span>${kw(l)}</span>`).join("")).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
  const setImg = (id) => forge(R.SET_ICON[id]);

  // ───────── cards
  const FACES = []; for (const s of R.SUITS) for (let v = 1; v <= 7; v++) FACES.push({ v, s });
  function cardHTML(id, { i = 0, n = 5, back = false, cls = "", tab = true, extra = "" } = {}) {
    const rot = ((i - (n - 1) / 2) * 4).toFixed(1), c = R.card(id);
    const slot = (inner, label) => `<div class="ac-slot${tab ? "" : " ro"}" data-c="${id}" style="--rot:${rot}deg"${tab ? ' tabindex="0" role="button"' : ""} aria-label="${esc(label)}">${inner}${extra}</div>`;
    if (back) return slot(`<div class="ac-card back${cls}"></div>`, "Face-down card");
    if (!c.v) {
      const m = H.curMatch && H.curMatch.faces[id], f = H.jover[id] || m;
      const pick = H.sel.includes(id) && H.view === "play" && !H.ro && !(H.curMatch && H.curMatch.id === "monarch");
      return slot(`<div class="ac-card jk${cls}"><span class="jkst">★</span><span class="jkn">JOKER</span>${
        pick ? `<span class="as"><select data-jover="${id}" aria-label="Joker stands in as"><option value="">${m && !H.jover[id] ? "as " + m.v + R.GLYPH[m.s] + " (auto)" : "auto"}</option>${FACES.map((x) => `<option value="${x.v}${x.s}"${H.jover[id] && H.jover[id].v === x.v && H.jover[id].s === x.s ? " selected" : ""}>${x.v}${R.GLYPH[x.s]} ${SUIT(x.s).el}</option>`).join("")}</select></span>` : f ? `<span class="as">as ${f.v}${R.GLYPH[f.s]}</span>` : ""}</div>`, "Joker" + (f ? ", as " + f.v + " " + SUIT(f.s).el : ""));
    }
    const S = SUIT(c.s);
    return slot(`<div class="ac-card e-${S.c}${cls}"><span class="ix">${c.v}<i>${S.g}</i></span><span class="pip">${S.g}</span><span class="el">${S.el}</span><span class="ix b">${c.v}<i>${S.g}</i></span></div>`, c.v + " of " + S.el);
  }
  const resChip = () => { const t = topDisc(); if (!has.rite || !t) return ""; const c = R.card(t), el = c.v ? SUIT(c.s).el : "all 4"; return `<span class="ac-res"${tipA("Forbidden Rite: Resistance", [`You have Resistance to <b>${c.v ? el : "all 4 suit types"}</b>, from the top card of your discard pile.`], ICON.rite)}>RS ${el}</span>`; };

  // ───────── the panel parts
  const TITLE = {
    play: ["Magic Cards", "Pick cards that make a set · 5 MP a card"],
    mull: ["Mulligan", `End of turn · send back up to ${H.mullSl} card${H.mullSl === 1 ? "" : "s"}`],
    hol: ["High or Low", (H.why === "fumble" ? "Fumble!" : "Critical!") + " Draw 1, then drop 1"],
    holDrop: ["High or Low", "Pick 1 card to drop"],
    vg: ["Card Vanguard", "Set a card face down as a shield"],
    block: ["Card Vanguard", "Damage incoming · reveal a vanguard?"],
    trap: ["Trap Card", "An enemy acted · declare a suit?"],
    redrew: ["Mulligan", `End of turn · redrew ${H.newIds.length} card${H.newIds.length === 1 ? "" : "s"}`],
    drew: ["Magic Cards", `Replacement draw · ${H.newIds.length} card${H.newIds.length === 1 ? "" : "s"}`],
    trapflip: ["Trap Card", "An enemy acted · the bottom card flips"],
    peek: [H.ro ? `${esc(H.name)}'s hand` : "Your hand", "Between turns · plan your next play"],
  };
  const ICON_OF = { peek: ICON.magic, play: ICON.magic, mull: ICON.mull, hol: ICON.hol, holDrop: ICON.hol, vg: ICON.vanguard, block: ICON.vanguard, trap: ICON.trap, redrew: ICON.mull, drew: ICON.magic, trapflip: ICON.trap };
  function topHTML() {
    const ro = H.ro, [t, sub] = TITLE[H.view] || TITLE.play;
    const odds = oddsViews() && !ro ? (() => { const n = chaseList().length; return `<button type="button" class="ac-oddsb" data-acz="odds" aria-pressed="${!!H.oddsOpen}" aria-label="Draw odds"${tipA("Draw odds", [n ? `You're one card away from <b>${n}</b> better set${n > 1 ? "s" : ""}.` : "No better set is one card away.", "Opens a panel with the odds on your next draw and with a Mulligan, and the best suit for Trap Card."], ICON.mull)}><img src="${ICON.mull}" alt="">${n ? `<b>${n}</b>` : ""}</button>`; })() : "";
    const vgs = H.vg.length || H.view === "vg" || H.view === "block" ? `<div class="ac-vgs"${tipA("Vanguards", [`${H.vg.length}/3 in play, face down.${H.vg.length ? " " + H.vg.map(lbl).join(", ") + "." : ""}`, "Each one blocks a hit of its suit's type (a joker blocks any) and gives you that much MP."], ICON.vanguard)}>${[0, 1, 2].map((i) => { const id = H.vg[i]; const lit = H.view === "block" && id && vgMatch(id); return `<span class="vs${id ? " on" : ""}${lit ? " lit" : ""}">${id ? lbl(id).replace("Joker", "★") : ""}</span>`; }).join("")}</div>` : "";
    const td = topDisc(), tc = td && R.card(td);
    return `<div class="ac-top"><img src="${ICON_OF[H.view] || ICON.magic}" alt="">
      <div class="ac-title"><b>${t}</b><small>${esc(sub)}</small></div>
      ${ro && !RESULT_VIEWS.has(H.view) && H.view !== "peek" ? `<span class="ac-pill">${esc(H.name)} is choosing…</span>` : ""}
      ${odds}
      <div class="ac-piles">${vgs}
        <div class="ac-pile"${tipA("Deck", [`<b>${H.deck.length}</b> cards left. When it runs out, your discard pile is shuffled back in.`])}><span class="pc back">${H.deck.length}</span>Deck</div>
        <div class="ac-pile${has.bw && discJoker() ? " jkglow" : ""}"${tipA("Discard pile", [`<b>${H.disc.length}</b> cards. Top: ${td ? lbl(td) : "none"}.`, (has.bw || has.rite) && discJoker() ? "A joker is in here: Black &amp; White and Forbidden Monarch ignore Resistance and Immunity." : ""])}>${td ? (tc.v ? `<span class="pc face" style="color:var(--${SUIT(tc.s).c})">${lbl(td)}</span>` : '<span class="pc face jk">★</span>') : '<span class="pc empty"></span>'}${resChip()}Discard ${H.disc.length}</div>
      </div>
      ${ro ? "" : '<button type="button" class="ac-x" data-acz="close" aria-label="Close">×</button>'}</div>`;
  }
  const bannerHTML = () => kw(bannerRaw());
  function bannerRaw() {
    const ro = H.ro; H.curMatch = null;
    if (H.view === "mull") { const n = H.drops.length; return `<div class="ac-banner"><div class="bn"><b class="${n ? "" : "none"}">${n ? "Send back " + n + " card" + (n > 1 ? "s" : "") : "Click the cards you don't want"}</b><span>Up to ${H.mullSl} (Mulligan SL ${H.mullSl}). You draw the same number. Enter keeps your hand.</span></div></div>`; }
    if (H.view === "drew") return `<div class="ac-banner"><div class="bn"><b>Played ${cl(H.returned)} → drew ${cl(H.newIds)}</b><span>${esc(H.name)}'s new hand.</span></div></div>`;
    if (H.view === "trapflip") return trapBanner();
    if (H.view === "peek") return "";
    if (H.view === "redrew") return `<div class="ac-banner"><div class="bn"><b>Sent back ${cl(H.returned)} → drew ${cl(H.newIds)}</b><span>${esc(H.name)}'s new hand.</span></div></div>`;
    if (H.view === "hol") return `<div class="ac-banner"><div class="bn"><b>Draw 1 card?</b><span>${H.why === "fumble" ? "Your check came up a fumble." : "Your check came up a critical."} High or Low lets you draw 1, then you drop 1 (it can be the new card).</span></div></div>`;
    if (H.view === "trap") { const S = SUIT(H.trapSuit), D = H.deck.length, n = H.deck.filter((id) => R.isJoker(id) || R.card(id).s === H.trapSuit).length;
      return `<div class="ac-banner"><div class="bn"><b>Trap armed: ${S.g} ${S.el}</b><span>Springs on a ${S.el} card or a joker: ${n} of ${D}${D ? " (" + pct(n / D) + ")" : ""}. Then a free spell of up to ${H.trapCap} MP (Trap Card SL ${H.trapSl}). Once per round.</span></div></div>`; }
    if (H.view === "holDrop") return `<div class="ac-banner"><div class="bn"><b>${H.drops.length ? "Drop " + lbl(H.drops[0]) : "Now pick 1 card to drop"}</b><span>The new card is marked NEW.</span></div></div>`;
    if (H.view === "vg") { const id = H.sel[0]; const c = id && R.card(id); return `<div class="ac-banner"><div class="bn"><b class="${id ? "" : "none"}">${id ? "Set " + lbl(id) + " face down" : "Pick 1 card to set as a vanguard"}</b><span>${id ? (c.v ? `It will block ${SUIT(c.s).el} damage` : "A joker blocks any type") + " (you gain that much MP). Then you draw 1." : "It blocks damage of its suit's type. You can hold 3."} ${H.vg.length}/3 in play.</span></div></div>`; }
    if (H.view === "block") { const d = H.damage || {}; return `<div class="ac-banner big"><div class="bn"><b>${d.amount ?? "?"} ${R.EL_LABEL[d.element] || ""} damage incoming</b><span>A lit vanguard matches: reveal it and take no damage, gain ${d.amount ?? 0} MP.</span></div></div>`; }
    const ids = H.sel, ms = ids.length >= 2 ? det(ids) : [], n = ids.length, cost = R.mpCost(n), over = n > maxCards();
    H.curMatch = ms.find((m) => m.id === H.choice) || ms[0] || null;
    if (!n) return `<div class="ac-banner"><div class="bn"><b class="none">${ro ? esc(H.name) + " is looking at their hand" : "Pick cards, or a set from the list"}</b><span>${ro ? "Their hand is open to the party (" + H.hand.length + " cards)." : "SL " + H.sl + ": up to " + maxCards() + " cards (" + R.mpCost(maxCards()) + " MP)."}</span></div></div>`;
    if (n === 1) return `<div class="ac-banner"><div class="bn"><b class="none">${lbl(ids[0])}</b><span>Pick at least 2 cards (10 MP is the least you can spend).</span></div><div class="ac-mp">10<small>MP</small></div></div>`;
    if (!ms.length) return `<div class="ac-banner"><div class="bn"><b class="none">No set</b><span>Playing these just digs: they're discarded and you draw ${n} new cards.</span></div><div class="ac-mp${over || H.mp < cost ? " bad" : ""}">${cost}<small>MP</small></div></div>`;
    const m = H.curMatch, e = effect(m);
    const choose = ms.length > 1 && !ro ? `<div class="ac-choose" style="margin-top:4px">${ms.map((x) => `<button type="button" class="ac-set${x.id === m.id ? " big" : ""}" data-acchoice="${x.id}">${setIcon(x.id)}${NAME[x.id]}</button>`).join("")}</div>` : "";
    return `<div class="ac-banner${e.big ? " big" : ""}${H.bannerPop ? " pop" : ""}"><div class="bn"><b>${setIcon(m.id)}${NAME[m.id]}</b><span>${esc(e.line)}</span>${e.cap ? `<em>${e.cap}</em>` : ""}${pickHTML(e)}${choose}${over ? `<em>Needs Magic Cards SL ${n - 2} (${n} cards)</em>` : ""}${H.mp < cost ? `<em>Not enough MP (${H.mp})</em>` : ""}</div><div class="ac-mp${over || H.mp < cost ? " bad" : ""}">${cost}<small>MP</small></div></div>`;
  }
  // the set's own choice: a damage type (Double Trouble, Magic Pair) or 2 statuses (Full Status)
  const curElement = (e) => (e.elements.includes(H.element) ? H.element : e.elements[0]);
  const curStatuses = () => (H.statuses && H.statuses.length === 2 ? H.statuses : ["dazed", "shaken"]);
  function pickHTML(e) {
    if (!e || H.ro) return "";
    if ((e.id === "trouble" || e.id === "pair") && e.elements.length > 1) {
      const cur = curElement(e);
      return `<div class="ac-pick"><span class="lbl">Type</span>${e.elements.map((x) => `<button type="button" class="ac-set el" data-acel="${x}" aria-pressed="${x === cur}"><span class="kw kw-el el-${x}">${R.EL_LABEL[x]}</span></button>`).join("")}</div>`;
    }
    if (e.id === "full") {
      const cur = curStatuses();
      return `<div class="ac-pick"><span class="lbl">Pick 2</span>${R.STATUS_PICK.map((x) => `<button type="button" class="ac-set" data-acst="${x}" aria-pressed="${cur.includes(x)}"><span class="kw kw-st">${x[0].toUpperCase() + x.slice(1)}</span></button>`).join("")}</div>`;
    }
    return "";
  }
  function handHTML() {
    const ro = H.ro, n = H.hand.length;
    const live = H.view === "play" && !ro && H.sel.length >= 1 && H.sel.length < 5;
    const hint = (id) => { if (!live || H.sel.includes(id)) return null;
      const base = H.sel.concat([id]), rest = H.hand.filter((x) => x !== id && !H.sel.includes(x)), got = {};
      for (let mask = 0; mask < 1 << rest.length; mask++) { const more = rest.filter((_, i) => mask & (1 << i)), sub = base.concat(more); if (sub.length < 2 || sub.length > 5) continue;
        for (const m of det(sub)) { const now = mask === 0, e = effect(m), g = got[m.id]; if (!g || (now && !g.now) || (now === g.now && (more.length < g.more.length || (more.length === g.more.length && e.num > g.e.num)))) got[m.id] = { id: m.id, e, now, more, n: sub.length }; } }
      return ORDER.filter((k) => got[k]).map((k) => got[k]).sort((x, y) => y.now - x.now); };
    const hintTip = (id, x) => tipA(NAME[x.id], [esc(x.e.line),
      x.now ? `Add <b>${lbl(id)}</b> to your pick and the set is complete.` : `Add <b>${lbl(id)}</b>, then <b>${cl(x.more)}</b> from your hand, to complete it.`,
      `${x.n} cards · ${R.mpCost(x.n)} MP${x.n > maxCards() ? ` · needs Magic Cards SL ${x.n - 2}` : ""}`], setImg(x.id));
    const setok = H.sel.length >= 2 && H.view === "play" && det(H.sel).length;
    const dropMode = H.view === "mull" || H.view === "holDrop";
    return `<div class="ac-hand${live ? " live" : ""}${setok ? " setok" : ""}" data-hand="1">${H.hand.map((id, i) => { const h = hint(id);
      const cmb = h && h.length ? `<span class="ac-cmb">${h.slice(0, 3).map((x) => `<span class="${x.now ? "now" : "way"}"${hintTip(id, x)}>${setIcon(x.id)}</span>`).join("")}</span>` : "";
      return cardHTML(id, { extra: cmb, i, n, tab: !ro && H.view !== "block" && H.view !== "hol" && H.view !== "trap" && H.view !== "peek", cls: (h && !h.length ? " nomatch" : "") + (H.sel.includes(id) ? " sel" : "") + (H.jsel === id ? " jsel" : "") + (H.jdrop === id ? " jdrop" : "") + (dropMode && H.drops.includes(id) ? " drop" : "") + (H.newId === id ? " new" : "") + (H.view === "block" || H.view === "hol" || H.view === "trap" ? " dim" : "") }); }).join("")}</div>`;
  }
  const VG_TEXT = [
    "During a conflict, if you have two or fewer vanguard cards in play, you can use an action to choose 1 card from your hand and place it face down as a vanguard card; if you do, draw 1 card from your deck.",
    "When you suffer damage, if you have one or more vanguard cards in play, you may reveal one of them and place it on top of your discard pile: if you do and that card is a joker or its suit matches the type of the damage you suffered, you instead suffer no damage and regain an equal amount of Mind Points.",
    "At the end of each conflict, if you have one or more vanguard cards in play, shuffle them back into your deck.",
  ];
  const vgTip = (sp) => tipA("Card Vanguard", ["<i>Heroic Skill</i>", ...VG_TEXT.map(esc), `<em>${H.vg.length}/3 in play.${sp ? ` Suggested: <b>${lbl(sp)}</b> (${SUIT(R.card(sp).s).el}), a card your sets don't need.` : ""}</em>`], ICON.vanguard);
  const setTip = (x, off) => tipA(NAME[x.m.id], [esc(x.e.line), `Cards: <b>${cl(x.ids)}</b> · ${R.mpCost(x.ids.length)} MP`, off ? `Needs Magic Cards SL ${x.ids.length - 2}.` : "", H.view === "mull" ? "Click to send back every other card." : "Click to pick these cards; click again to clear."], setImg(x.m.id));
  function setsHTML() {
    // set shortcuts only where a set can be played (user 12-16: at Mulligan they read as a play you can't make)
    if (H.view === "mull" || H.view === "peek") return mullSetsHTML();   // watchers see them too (information only)
    if (H.view !== "play" || H.ro) return "";
    const list = handSets(), mull = H.view === "mull", key = H.sel.slice().sort().join(",");
    const vgOk = !mull && has.vanguard && H.vg.length <= 2;
    const vgb = vgOk ? (() => { const sp = spareCard(bestPlay(), chaseList()); return `<button type="button" class="ac-set vgb" data-acvgpick="${sp || ""}"${vgTip(sp)}><img src="${ICON.vanguard}" alt="">Vanguard</button>`; })() : "";
    if (!list.length) return `<div class="ac-sets"><div class="ls"><span class="ac-set off">No set in this hand · ${mull ? "send back what you won't use" : "Mulligan or dig"}</span></div>${vgb}</div>`;
    return `<div class="ac-sets" aria-label="Sets in your hand: click one to assemble it"><div class="ls">${list.map((x) => { const off = x.ids.length > maxCards(), on = !mull && x.ids.slice().sort().join(",") === key; return `<button type="button" class="ac-set${x.e.big ? " big" : ""}${off ? " off" : ""}${on ? " on" : ""}" aria-pressed="${on}" data-acset="${x.ids.join(",")}" data-acid="${x.m.id}"${setTip(x, off)}>${setIcon(x.m.id)}${NAME[x.m.id]}${x.e.num ? ` <small>${x.e.num}</small>` : ""}${off ? " <small>SL " + (x.ids.length - 2) + "</small>" : ""}</button>`; }).join("")}</div>${vgb}</div>`;
  }
  // Mulligan (user 12-16: "I do want to know what sets are in my hand, but not as a clickable quick path"): read-only tags,
  // no button look; a set that a picked card would break turns grey and struck through.
  function mullSetsHTML() {
    const list = handSets(), drops = new Set(H.drops ?? []);
    const head = `<span class="ac-intag-h"><i class="fa-solid fa-eye" aria-hidden="true"></i>In hand</span>`;
    if (!list.length) return `<div class="ac-intags" aria-label="Sets in your hand">${head}<span class="ac-intag none">No set yet</span></div>`;
    return `<div class="ac-intags" aria-label="Sets in your hand (information only)">${head}${list.map((x) => {
      const lost = x.ids.some((id) => drops.has(id)), off = x.ids.length > maxCards();
      const tip = tipA(NAME[x.m.id], [esc(x.e.line), `Cards: <b>${cl(x.ids)}</b>`, off ? `Needs Magic Cards SL ${x.ids.length - 2}.` : "",
        lost ? "<em>Sending back a card you picked breaks this set.</em>" : "<em>In your hand now. Keep its cards to play it next turn.</em>"].filter(Boolean));
      return `<span class="ac-intag${lost ? " lost" : ""}${off ? " off" : ""}" tabindex="0" data-acids="${x.ids.join(",")}"${tip}>${setIcon(x.m.id)}${NAME[x.m.id]}</span>`;
    }).join("")}</div>`;
  }
  const playOk = () => { const n = H.sel.length; return n >= 2 && n <= maxCards() && H.mp >= R.mpCost(n); };
  function footHTML() {
    if (RESULT_VIEWS.has(H.view)) return `<div class="ac-foot"><span class="ac-hint">Click to close.</span></div>`;
    if (H.view === "peek") return `<div class="ac-foot"><span class="ac-hint">${H.ro ? `${esc(H.name)}'s hand between turns.` : "Sets light up on hover. Your turn plays them."}</span>${H.ro ? "" : '<button type="button" class="ac-btn" data-acz="deckpage">Deck page</button>'}<button type="button" class="ac-btn" data-acz="close">Close</button></div>`;
    if (H.ro) return `<div class="ac-foot"><span class="ac-hint">The party sees ${esc(H.name)}'s hand: plan your turn around it.</span></div>`;
    if (H.view === "mull") return `<div class="ac-foot"><span class="ac-hint">Tab + Enter works too.</span><button type="button" class="ac-btn" data-acz="keep">Keep hand</button><button type="button" class="ac-btn go" data-acz="redraw"${H.drops.length ? "" : " disabled"}>Redraw ${H.drops.length || ""}</button></div>`;
    if (H.view === "hol") return `<div class="ac-foot"><span class="ac-hint"></span><button type="button" class="ac-btn" data-acz="skip">Skip</button><button type="button" class="ac-btn go" data-acz="holdraw">Draw 1</button></div>`;
    if (H.view === "trap") return `<div class="ac-foot"><span class="ac-hint">Declare:</span>${R.SUITS.map((x) => { const S = SUIT(x); return `<button type="button" class="ac-btn suit" data-acsuit="${x}" aria-pressed="${H.trapSuit === x}" style="color:var(--${S.c})"${tipA(`Declare ${S.g} ${S.el}`, [`Trap Card springs on a ${S.el} card or a joker.`], ICON.trap)}>${S.g}</button>`; }).join("")}<span style="flex:1"></span><button type="button" class="ac-btn" data-acz="trappass">Pass</button><button type="button" class="ac-btn go" data-acz="trapflip">Flip ▶</button></div>`;
    if (H.view === "holDrop") return `<div class="ac-foot"><span class="ac-hint">Click a card to pick it.</span><button type="button" class="ac-btn go" data-acz="holdrop"${H.drops.length ? "" : " disabled"}>Drop it</button></div>`;
    if (H.view === "vg") return `<div class="ac-foot"><button type="button" class="ac-btn back" data-acz="back"${tipA("Back", [H.mode === "play" ? "Return to your sets without setting a vanguard." : "Close without setting a vanguard."])}>◂ Back</button><span class="ac-hint">Click a card to pick it.</span><button type="button" class="ac-btn go" data-acz="vgset"${H.sel.length === 1 && H.vg.length <= 2 ? "" : " disabled"}>Set face down</button></div>`;
    if (H.view === "block") return `<div class="ac-foot"><span class="ac-spells">${H.vg.map((id) => `<button type="button" class="ac-btn${vgMatch(id) ? " go" : ""}" data-acvg="${id}">Reveal ${lbl(id)}${vgMatch(id) ? " · blocks" : ""}</button>`).join("") || '<span class="ac-hint">No vanguards in play.</span>'}</span><span style="flex:1"></span><button type="button" class="ac-btn" data-acz="take">Take the hit</button></div>`;
    const n = H.sel.length, ms = n >= 2 ? det(H.sel) : [], ok = playOk(), cur = H.curMatch || ms[0];
    return `<div class="ac-foot"><span class="ac-hint">${n ? "" : "Click a card to add it, click again to take it out. Tab + Enter works too."}</span>${n ? '<button type="button" class="ac-btn" data-acz="clear">Clear</button>' : ""}<button type="button" class="ac-btn go${ok && ms.length ? " ready" + (cur.id === "monarch" || cur.id === "jackpot" ? " jackpot" : "") + (H.readyPop ? " pop" : "") : ""}" data-acz="play"${ok ? "" : " disabled"}><span class="lb">${ok && ms.length ? "Play" : (n >= 2 ? "Dig" : "Play") + " · " + R.mpCost(Math.max(2, n)) + " MP"}</span></button></div>`;
  }
  // ───────── Draw odds: the header button opens this panel, docked to the table's left edge
  function sideHTML() {
    if (!H.oddsOpen || !oddsViews() || H.ro) return "";
    const best = bestPlay(), ch = chaseList(), D = H.deck.length, mull = H.view === "mull";
    const rows = ch.map((c) => {
      const drops = H.hand.filter((id) => !c.keep.includes(id)), k = Math.min(mull ? H.mullSl : 5, drops.length), e = c.m ? effect(c.m) : null, over = c.keep.length + 1 > maxCards(), click = mull && drops.length && drops.length <= H.mullSl;
      const tt = [`<b>One card away from ${NAME[c.id]}</b>`, e ? `If it lands: ${esc(e.line)}` : "",
        `Keep ${cl(c.keep)}. Any of these finishes it: ${outsTxt(c.need)} (${c.outs} of the ${c.D} cards you haven't seen).`,
        `<span class="odds"><i>Next draw <b>${pct(c.outs / c.D)}</b></i>${k ? `<i>Mulligan ${cl(drops)} <b>${pct(pAny(c.outs, c.D, k))}</b></i>` : ""}</span>`,
        best ? `Or play ${NAME[best.m.id]} now${best.e.num ? " (" + best.e.num + ")" : ""}. Chasing pays when the odds are good and the fight isn't urgent.` : "Nothing to play right now, so chasing costs you little.",
        over ? `Needs Magic Cards SL ${c.keep.length - 1} to play all ${c.keep.length + 1} cards.` : "", click ? "Click to pick those cards for the Mulligan." : ""].filter(Boolean);
      const open = click ? `button type="button" data-acdrops="${drops.join(",")}"` : 'div tabindex="0"', close = click ? "button" : "div";
      return `<${open} class="sr">${setIcon(c.id)}<span class="nm"><b>${NAME[c.id]}</b><small>keep ${kw(cl(c.keep))}</small></span><span class="pc"><i>${pct(c.outs / c.D)}</i><i class="m">${k ? pct(pAny(c.outs, c.D, k)) : "–"}</i></span><span class="tt" role="tooltip">${tt.map((x) => `<span>${kw(x)}</span>`).join("")}</span></${close}>`;
    }).join("");
    let trap = "";
    if (D && has.trap) {
      const left = (x) => H.deck.filter((id) => R.isJoker(id) || R.card(id).s === x).length, bestS = R.SUITS.slice().sort((x, y) => left(y) - left(x) || (y === H.trapSuit) - (x === H.trapSuit))[0], same = bestS === H.trapSuit, B = SUIT(bestS), A = SUIT(H.trapSuit);
      trap = `<div class="sh">Trap Card suit</div><${same ? 'div tabindex="0"' : `button type="button" data-acsuit="${bestS}"`} class="sr"><img class="si" src="${ICON.trap}" alt=""><span class="nm"><b>${same ? "Keep" : "Arm"} ${B.g} ${kw(B.el)}</b><small>${left(bestS)} of ${D} unseen spring it</small></span><span class="pc"><i>${pct(left(bestS) / D)}</i></span><span class="tt" role="tooltip"><span><b>Trap Card suit</b></span><span>${kw(`After the next enemy acts, the bottom card of your deck flips. ${B.el} or a joker springs it: ${left(bestS)} of ${D}.`)}</span><span>${kw(`Armed now: ${A.g} ${A.el}, ${pct(left(H.trapSuit) / D)}.`)}</span>${same ? "" : "<span>Click to arm it.</span>"}</span></${same ? "div" : "button"}>`;
    }
    return `<div class="ac-side${H.sideRise ? " rise" : ""}" aria-label="Draw odds"><div class="st"><img src="${ICON.mull}" alt=""><span><b>Draw odds</b><small>${D} cards unseen</small></span><button type="button" class="ac-x" data-acz="odds" aria-label="Close">×</button></div>
      <div class="sh">One card away<span><i>Next draw</i><i class="m">Mulligan</i></span></div>${rows || `<div class="none">No better set is one card away. ${mull ? "Send back" : "Mulligan"} the cards you won't use.</div>`}${trap}</div>`;
  }
  const monarchView = () => H.view === "play" && H.curMatch && H.curMatch.id === "monarch";
  function panelHTML() {
    const body = `${topHTML()}${bannerHTML()}${handHTML()}${setsHTML()}${footHTML()}`;
    return `${sideHTML()}<div class="ac-panel${H.rise ? " rise" : ""}${H.ro ? " ro" : ""}${monarchView() ? " monarch" : ""}">${body}</div>`;
  }

  // ───────── the window
  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.classList.add("jelly");
  if (watch) root.classList.add("is-watch");
  root.innerHTML = `<div class="host"></div>`;
  document.body.appendChild(root);
  const host = root.querySelector(".host");
  // Owner: above this client's plate. Watchers: above the Ace's party card. GM: docked in the desk (class-hud-host.js).
  const hudHost = hostClassHud({ root, host, kind: "ace", actorRef: spec.actorUuid, watch, ownerPlace: placeHost, apply: (st) => apply(st), label: "Card Hand" });

  function stateOut() {
    return { view: H.view, sel: H.sel, drops: H.drops, jover: H.jover, choice: H.choice, hand: H.hand, deck: H.deck, disc: H.disc, vg: H.vg, trapSuit: H.trapSuit, newId: H.newId, element: H.element, statuses: H.statuses };
  }
  function paint() {
    hideTip();
    host.innerHTML = panelHTML();
    if (H.fresh.size) { sfx("book1", { vol: .45 }); dealIn([...H.fresh]); }
    H.rise = false; H.fresh.clear(); H.jsel = null; H.jdrop = null; H.readyPop = false; H.bannerPop = false; H.sideRise = false;
    if (mid) { const st = stateOut(), sig = JSON.stringify(st); if (sig !== lastSig) { lastSig = sig; send({ op: "state", state: st }); } }
  }

  // ───────── the draw: each new card leaves the deck pile face down, slides into its place in the hand, and flips face up
  const hostScale = () => host.getBoundingClientRect().width / (host.offsetWidth || 1) || 1;
  function dealIn(ids) {
    if (reduced()) return;
    const deck = host.querySelector(".ac-pile .pc.back"); if (!deck) return;
    const k = hostScale(), d = deck.getBoundingClientRect(), dc = { x: d.left + d.width / 2, y: d.top + d.height / 2 };
    ids.forEach((id, i) => {
      const slot = host.querySelector(`.ac-hand .ac-slot[data-c="${id}"]`), card = slot && slot.querySelector(".ac-card"); if (!card) return;
      const r = slot.getBoundingClientRect(), rot = parseFloat(slot.style.getPropertyValue("--rot")) || 0, a = (-rot * Math.PI) / 180;
      const vx = (dc.x - (r.left + r.width / 2)) / k, vy = (dc.y - (r.top + r.height / 2)) / k;
      const dx = vx * Math.cos(a) - vy * Math.sin(a), dy = vx * Math.sin(a) + vy * Math.cos(a);
      const frames = [
        { transform: `translate(${dx}px, ${dy}px) rotate(-24deg) scale(.36)`, offset: 0 },
        { transform: `translate(${dx * .08}px, ${dy * .08 - 34}px) rotate(5deg) scale(1.04)`, offset: .58 },
        { transform: "translateY(-14px) rotate(1deg) scale(.06, 1.04)", offset: .74 },
        { transform: "translateY(-4px) scale(1.07, .95)", offset: .88 },
        { transform: "none", offset: 1 }];
      const opt = { duration: 680, delay: i * 140, easing: "cubic-bezier(.3,.75,.35,1)", fill: "backwards" };
      card.animate(frames, opt);
      const back = document.createElement("div"); back.className = "ac-card back ac-fb"; slot.appendChild(back);
      back.animate(frames, opt);
      back.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: .74 }, { opacity: 0, offset: .75 }, { opacity: 0, offset: 1 }], opt).onfinish = () => back.remove();
    });
  }

  // ───────── our own tooltip panel (one at a time, inside the host, at the host's scale)
  let tipEl = null;
  function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }
  function showTip(el) {
    hideTip();
    const hr = host.getBoundingClientRect(), k = hr.width / (host.offsetWidth || 1) || 1, r = el.getBoundingClientRect();
    tipEl = document.createElement("div"); tipEl.className = "ac-ttip"; tipEl.setAttribute("role", "tooltip"); tipEl.innerHTML = el.dataset.tip; host.appendChild(tipEl);
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight, cx = (r.left + r.width / 2 - hr.left) / k, top = (r.top - hr.top) / k;
    const minX = -((hr.left) / k) + 8, maxX = (window.innerWidth - hr.left) / k - w - 8;
    let x = Math.max(minX, Math.min(maxX, cx - w / 2)), y = top - h - 10, below = false;
    // a Mulligan set tag lights cards ABOVE it: its tooltip opens below, so it never covers them
    if (hr.top + y * k < 4 || el.matches(".ac-intag, .ac-set[data-acset]")) { y = (r.bottom - hr.top) / k + 10; below = true; }
    tipEl.style.left = x + "px"; tipEl.style.top = y + "px"; tipEl.style.setProperty("--ax", Math.max(14, Math.min(w - 14, cx - x)) + "px"); if (below) tipEl.classList.add("below");
  }
  host.addEventListener("mouseover", (e) => { const t = e.target.closest("[data-tip]"); if (t && t.dataset.tip) { if (!tipEl || tipEl._for !== t) { showTip(t); if (tipEl) tipEl._for = t; } } else hideTip(); });
  host.addEventListener("mouseleave", hideTip);
  // Mulligan set tags (user 12-16): hovering / focusing one lights its cards in the hand (gold; red = a card picked to send
  // back, it breaks the set) and dims the rest. Local only: a reading aid, never sent to other screens.
  const tagLight = (tag) => {
    const hand = host.querySelector(".ac-hand"); if (!hand) return;
    const ids = new Set(tag ? String(tag.dataset.acids || tag.dataset.acset || "").split(",").filter(Boolean) : []);
    hand.classList.toggle("ac-hl-on", ids.size > 0);
    for (const s of hand.querySelectorAll(".ac-slot[data-c]")) { const on = ids.has(s.dataset.c), c = s.querySelector(".ac-card");
      s.classList.toggle("ac-hl", on); s.classList.toggle("ac-hl-bad", on && !!c?.classList.contains("drop")); } };
  const HL_TAG = ".ac-intag[data-acids], .ac-set[data-acset]";   // Mulligan tags + the Magic Cards set shortcuts (user 12-17)
  host.addEventListener("mouseover", (e) => { const t = e.target.closest?.(HL_TAG); if (t) tagLight(t); });
  // BattleCursor_4 as the cursor moves from card to card (mouse or keyboard focus); playable copies only, once per new item.
  // The Trap Card prompt uses the same scheme on its suit chips and Pass / Flip (user 12-17).
  let hoverCard = null, hoverAt = 0;
  const cardCursor = (e) => {
    if (H.ro) return;
    const s = e.target.closest?.(".ac-hand .ac-slot[data-c]");
    const b = !s && H.view === "trap" ? e.target.closest?.(".ac-foot [data-acsuit], .ac-foot [data-acz]") : null;
    const key = s && (!s.classList.contains("ro") || H.view === "peek") ? "c:" + s.dataset.c : b && !b.disabled ? "b:" + (b.dataset.acsuit || b.dataset.acz) : null;
    if (!key || key === hoverCard) return;
    hoverCard = key;
    const now = performance.now(); if (now - hoverAt < 45) return; hoverAt = now;
    sfx("hover", { vol: .35 });
  };
  host.addEventListener("mouseover", cardCursor);
  host.addEventListener("focusin", cardCursor);
  host.addEventListener("mouseleave", () => { hoverCard = null; });
  host.addEventListener("mouseout", (e) => { const t = e.target.closest?.(HL_TAG); if (t && !t.contains(e.relatedTarget)) tagLight(null); });
  host.addEventListener("focusout", (e) => { if (e.target.closest?.(HL_TAG)) tagLight(null); });
  host.addEventListener("focusin", (e) => { const tg = e.target.closest?.(HL_TAG); if (tg) tagLight(tg); });
  host.addEventListener("focusin", (e) => { const t = e.target.closest("[data-tip]"); if (t) { showTip(t); if (tipEl) tipEl._for = t; } });
  host.addEventListener("focusout", hideTip);

  // ───────── the result
  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  function teardown() {
    window.removeEventListener("keydown", onKey, true);
    hudHost.release();
    hideTip(); root.remove();
  }
  const finish = (val) => {
    if (done) return;
    done = true;
    teardown();
    send({ op: "close", played: !!val });
    resolveFn(val);
  };
  externalCancel?.then?.(() => finish(null));
  if (mid) send({ op: "open", spec: { ...spec, drawn: firstDeal } });

  // ───────── actions
  const formed = () => { if (H.sel.length < 2) return null; const ms = det(H.sel); return ms.length ? (ms.find((m) => m.id === H.choice) || ms[0]).id : null; };
  const pickSound = (before, rate) => { const now = formed(); if (now && now !== before) sfx("bond" + R.SET_TIER[now], { vol: .5 }); else sfx("book1", { vol: .45, rate }); return now; };
  function toggleSel(id) {
    if (H.view === "mull" || H.view === "holDrop") {
      const lim = H.view === "mull" ? H.mullSl : 1;
      if (H.drops.includes(id)) H.drops = H.drops.filter((x) => x !== id);
      else { if (H.view === "holDrop") H.drops = []; if (H.drops.length < lim) H.drops.push(id); }
      sfx("book1", { vol: .35 }); paint(); return;
    }
    if (H.view === "vg") { H.sel = H.sel[0] === id ? [] : [id]; H.jsel = id; sfx("book1", { vol: .4 }); paint(); return; }
    if (H.view !== "play" || H.busy) return;
    if (H.sel.includes(id)) { H.sel = H.sel.filter((x) => x !== id); delete H.jover[id]; H.jdrop = id; sfx("cursor", { vol: .55 }); }
    else { if (H.sel.length >= 5) return; const was = formed(); H.sel.push(id); H.jsel = id; H.choice = null; const now = pickSound(was, 1 + H.sel.length * .04); if (now && now !== was) H.readyPop = true; }
    H.choice = null; H.element = null; H.bannerPop = true; paint();
  }
  // the set shortcut walks the manual path: the cards lift one after another (each with its own Book1), then the button lights up
  async function assemble(ids, setId) {
    if (H.busy) return; H.busy = true;
    try {
      const out = H.sel.filter((x) => !ids.includes(x));
      for (const id of out) { H.sel = H.sel.filter((x) => x !== id); H.jdrop = id; sfx("cursor", { vol: .4 }); paint(); await wait(70); if (done) return; }
      const todo = H.hand.filter((id) => ids.includes(id) && !H.sel.includes(id));
      for (const [j, id] of todo.entries()) {
        H.sel.push(id); H.jsel = id; H.choice = setId; H.jover = {}; H.element = null; const last = j === todo.length - 1;
        const f = last ? formed() : null;
        if (f) sfx("bond" + R.SET_TIER[f], { vol: .5 }); else sfx("book1", { vol: .45, rate: 1 + H.sel.length * .05 });
        H.bannerPop = last; paint(); await wait(115); if (done) return;
      }
      H.choice = setId; H.readyPop = true;
    } finally { H.busy = false; }
    paint();
  }
  // play: the set's cards fly up and out of the table toward the enemies (ease out), the table folds, then the result goes back
  async function launch(ids) {
    if (reduced()) return;
    hideTip();
    const k = hostScale(), target = { x: window.innerWidth * .32, y: window.innerHeight * .36 }, n = ids.length;
    sfx("book1", { vol: .55, rate: .9 });
    ids.forEach((id, i) => { const slot = host.querySelector(`.ac-hand .ac-slot[data-c="${id}"]`), card = slot && slot.querySelector(".ac-card"); if (!card) return;
      const r = card.getBoundingClientRect(), dx = (target.x - (r.left + r.width / 2)) / k + (i - (n - 1) / 2) * 60, dy = (target.y - (r.top + r.height / 2)) / k;
      card.classList.add("launch");
      card.animate([{ transform: "translateY(-26px)", offset: 0 }, { transform: "translateY(-58px) scale(1.12) rotate(-4deg)", offset: .22 },
        { transform: `translate(${dx}px, ${dy}px) scale(.42) rotate(${18 + i * 9}deg)`, opacity: 0, offset: 1 }],
      { duration: 760, delay: i * 70, easing: "cubic-bezier(.2,.75,.25,1)", fill: "forwards" }); });
    const panel = host.querySelector(".ac-panel"), side = host.querySelector(".ac-side");
    [panel, side].forEach((el) => el && el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(26px) scale(.94)" }], { duration: 380, delay: 520 + n * 70, easing: "cubic-bezier(.4,0,.8,.6)", fill: "forwards" }));
    await wait(960 + n * 70);
  }
  async function play() {
    if (H.busy || !playOk()) return;
    H.busy = true;
    const ids = H.sel.slice(), ms = det(ids), m = ms.find((x) => x.id === H.choice) || ms[0] || null;
    const e = m ? effect(m) : null;
    const out = { ids, set: m ? m.id : null, faces: m ? { ...m.faces, ...H.jover } : {}, element: e && e.elements ? (e.id === "trouble" || e.id === "pair" ? curElement(e) : e.elements[0]) : null, statuses: e && e.id === "full" ? curStatuses().slice() : null };
    await launch(ids);
    finish(out);
  }

  host.addEventListener("click", (e) => {
    if (RESULT_VIEWS.has(H.view) && !done) { finish(null); return; }
    if (H.view === "peek" && !done && e.target.closest('[data-acz="close"]')) { finish(null); return; }   // a watcher's peek closes too
    if (H.ro || done || hudHost.locked) return;
    if (e.target.closest("select")) return;
    const setb = e.target.closest("[data-acset]");
    if (setb) { const ids = setb.dataset.acset.split(",");
      if (H.view === "mull") { const drops = H.hand.filter((id) => !ids.includes(id)).slice(0, H.mullSl); H.drops = H.drops.join() === drops.join() ? [] : drops; sfx("book1", { vol: .35 }); paint(); return; }
      if (setb.classList.contains("on")) { if (H.busy) return; H.sel = []; H.choice = null; H.jover = {}; H.element = null; sfx("cursor", { vol: .5 }); H.bannerPop = true; paint(); }
      else assemble(ids, setb.dataset.acid);
      return; }
    const dr = e.target.closest("[data-acdrops]"); if (dr) { H.drops = dr.dataset.acdrops.split(",").slice(0, H.mullSl); paint(); return; }
    const vp = e.target.closest("[data-acvgpick]"); if (vp) { if (H.busy) return; const id = vp.dataset.acvgpick; H.view = "vg"; H.sel = id ? [id] : []; H.jsel = id || null; H.jover = {}; H.choice = null; paint(); return; }
    const ch = e.target.closest("[data-acchoice]"); if (ch) { H.choice = ch.dataset.acchoice; H.element = null; paint(); return; }
    const el = e.target.closest("[data-acel]"); if (el) { H.element = el.dataset.acel; sfx("book1", { vol: .3 }); paint(); return; }
    const st = e.target.closest("[data-acst]"); if (st) { const x = st.dataset.acst, cur = curStatuses().slice(); H.statuses = cur.includes(x) ? cur : [cur[1], x]; sfx("book1", { vol: .3 }); paint(); return; }
    const su = e.target.closest("[data-acsuit]"); if (su) { const s = su.dataset.acsuit; H.trapSuit = s; paint();
      import("./ace-store.js").then((S) => S.op(spec.actorUuid, "setTrapSuit", { suit: s })).catch((err) => console.warn("[FU Ace] trap suit", err)); return; }
    const vgb = e.target.closest("[data-acvg]"); if (vgb) { finish({ id: vgb.dataset.acvg }); return; }
    const card = e.target.closest(".ac-slot[data-c]"); if (card && !card.classList.contains("ro")) { toggleSel(card.dataset.c); return; }
    const z = e.target.closest("[data-acz]"); if (!z) return; const k = z.dataset.acz;
    if (k === "close") { finish(H.view === "mull" ? { ids: [] } : null); return; }
    if (k === "deckpage") { finish({ deckpage: true }); return; }
    if (k === "odds") { H.oddsOpen = !H.oddsOpen; H.sideRise = H.oddsOpen; paint(); return; }
    if (k === "clear") { if (H.busy) return; if (H.sel.length) sfx("cursor", { vol: .5 }); H.sel = []; H.jover = {}; H.choice = null; H.element = null; paint(); return; }
    if (k === "play") { play(); return; }
    if (k === "keep") { finish({ ids: [] }); return; }
    if (k === "redraw") { finish({ ids: H.drops.slice(0, H.mullSl) }); return; }
    if (k === "skip") { finish({ draw: false }); return; }
    if (k === "trappass") { finish({ suit: null }); return; }
    if (k === "trapflip") { finish({ suit: H.trapSuit }); return; }
    if (k === "holdraw") { finish({ draw: true }); return; }
    if (k === "holdrop") { if (H.drops[0]) finish({ drop: H.drops[0] }); return; }
    if (k === "vgset") { const id = H.sel[0]; if (!id || H.vg.length > 2) return; finish(H.mode === "play" ? { action: "vanguard", id } : { id }); return; }
    if (k === "back") { if (H.mode === "play") { H.view = "play"; H.sel = []; H.jsel = null; paint(); } else finish(null); return; }
    if (k === "take") { finish({ id: null }); return; }
  });
  host.addEventListener("change", (e) => { if (H.ro) return; const s = e.target.closest("[data-jover]"); if (!s) return; const id = s.dataset.jover, v = s.value; if (!v) delete H.jover[id]; else H.jover[id] = { v: +v[0], s: v[1] }; H.choice = null; H.element = null; paint(); });
  host.addEventListener("keydown", (e) => {
    if (H.ro) return;
    const c = e.target.closest?.(".ac-slot[data-c]");
    if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); const id = c.dataset.c; toggleSel(id); host.querySelector(`.ac-hand .ac-slot[data-c="${id}"]`)?.focus(); }
  });
  function onKey(e) {
    if (H.ro || done || hudHost.locked) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(H.view === "mull" ? { ids: [] } : H.view === "trap" ? { suit: null } : null); return; }
    if (e.key === "Enter" && H.view === "trap" && !e.target.closest?.("button")) { e.preventDefault(); e.stopPropagation(); finish({ suit: H.trapSuit }); return; }
    if (e.key === "Enter" && H.view === "mull" && !e.target.closest?.(".ac-slot[data-c], button")) { e.preventDefault(); e.stopPropagation(); finish({ ids: [] }); }
  }
  if (!watch) window.addEventListener("keydown", onKey, true);

  // the watcher's copy follows the Ace's state
  function apply(st = {}) {
    if (done) return;
    for (const k of ["view", "sel", "drops", "jover", "choice", "hand", "deck", "disc", "vg", "trapSuit", "newId", "element", "statuses"]) if (st[k] !== undefined) H[k] = st[k];
    paint();
  }
  const close = () => { if (done) return; done = true; teardown(); resolveFn(null); };

  paint();
  if (H.view === "redrew" || H.view === "drew") redrewShow();
  if (H.view === "trapflip") trapShow();
  return { result, apply, close };

  // ── Trap Card on the table: the bottom card leaves the deck, flies to the middle of the felt over a dimmed table, flips,
  //    the banner names it, then it goes to the discard pile.
  function trapBanner() {
    const S = SUIT(H.trapSuit), t = H.trap || {}, c = R.card(t.cardId);
    const flipped = !H.trapStage ? "" : c ? (c.v ? `${c.v}${R.GLYPH[c.s]}` : "Joker") : "?";
    const head = !H.trapStage ? `Declared ${S.g} ${S.el}` : t.sprung ? `${flipped} · ${R.isJoker(t.cardId) ? "Joker!" : "Sprung!"}` : `${flipped} · no match`;
    const sub = !H.trapStage ? "Flipping the bottom card of the deck…"
      : t.sprung ? `Cast a spell for free (up to ${Number(t.cap) || 0} MP).` : `Declared ${S.g} ${S.el}. It goes to the discard.`;
    return `<div class="ac-banner ac-trapbn${H.trapStage && t.sprung ? " hit" : ""}"><div class="bn"><b>${head}</b><span>${sub}</span></div></div>`;
  }
  function trapShow() {
    const t = H.trap || {}; if (!t.cardId) { setTimeout(() => finish(null), 600); return; }
    const panel = host.querySelector(".ac-panel"); if (!panel) return;
    // layout boxes inside the host (offsets, not screen rects: the table is still rising in when this starts)
    const local = (el) => { let x = 0, y = 0, e = el; while (e && e !== host) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    const piles = host.querySelectorAll(".ac-piles .ac-pile .pc"), deckEl = piles[0], discEl = piles[piles.length - 1];
    const sample = host.querySelector(".ac-hand .ac-card");
    const cw = sample?.offsetWidth || 86, ch = sample?.offsetHeight || 120;
    const P = local(panel), D = deckEl ? local(deckEl) : { x: P.x + P.w - 60, y: P.y + 10, w: 30, h: 40 };
    const X = discEl ? local(discEl) : D;
    const g = document.createElement("div"); g.innerHTML = cardHTML(t.cardId, { i: 0, n: 1, tab: false });
    const face = g.querySelector(".ac-card")?.outerHTML ?? "";
    const fly = document.createElement("div"); fly.className = "ac-tfly" + (t.sprung ? " hit" : "");
    fly.style.width = cw + "px"; fly.style.height = ch + "px";
    fly.innerHTML = `<div class="ac-tin"><div class="ac-tface ac-tb"><div class="ac-card back"></div></div><div class="ac-tface ac-tf">${face}</div></div>`;
    const cx = P.x + P.w / 2 - cw / 2, cy = P.y + P.h / 2 - ch / 2 - 6;
    fly.style.left = cx + "px"; fly.style.top = cy + "px";
    panel.classList.add("trapping");
    const dim = document.createElement("div"); dim.className = "ac-dim"; panel.appendChild(dim);
    host.appendChild(fly);
    const inn = fly.querySelector(".ac-tin");
    const from = `translate(${D.x + D.w / 2 - (cx + cw / 2)}px, ${D.y + D.h / 2 - (cy + ch / 2)}px) scale(.32) rotate(-12deg)`;
    const to = `translate(${X.x + X.w / 2 - (cx + cw / 2)}px, ${X.y + X.h / 2 - (cy + ch / 2)}px) scale(.3) rotate(18deg)`;
    const still = reduced();
    sfx("book1", { vol: .45 });
    if (!still) fly.animate([{ transform: from, offset: 0 }, { transform: "translateY(-18px) scale(1.42)", offset: .7 }, { transform: "scale(1.34)", offset: 1 }],
      { duration: 650, easing: "cubic-bezier(.3,.8,.4,1)", fill: "forwards" });
    else fly.style.transform = "scale(1.34)";
    setTimeout(() => {
      if (done) return;
      if (!still) inn.animate([{ transform: "rotateY(0)" }, { transform: "rotateY(200deg) scale(1.08)", offset: .7 }, { transform: "rotateY(180deg)" }], { duration: 480, easing: "cubic-bezier(.3,1.3,.5,1)", fill: "forwards" });
      else inn.style.transform = "rotateY(180deg)";
      setTimeout(() => {
        if (done) return;
        H.trapStage = 1;
        const bn = host.querySelector(".ac-trapbn"); if (bn) { bn.outerHTML = kw(trapBanner()); host.querySelector(".ac-trapbn")?.classList.add("pop"); }
        if (t.sprung) { sfx("bell3", { vol: .55 }); fly.classList.add("glow"); }
      }, still ? 0 : 420);
    }, still ? 0 : 680);
    setTimeout(() => {
      if (done) return;
      const leave = still ? null : fly.animate([{ transform: "scale(1.34)" }, { transform: to, opacity: .2 }], { duration: 560, easing: "cubic-bezier(.5,0,.6,1)", fill: "forwards" });
      dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" });
      const land = () => { if (done) return; fly.remove(); dim.remove(); panel.classList.remove("trapping"); H.deck = (H.trapAfter?.deck ?? H.deck); H.disc = (H.trapAfter?.disc ?? H.disc); paint(); };
      if (leave) leave.onfinish = land; else land();
    }, still ? 1800 : 3000);
    setTimeout(() => finish(null), (still ? 1800 : 3000) + holdMs);
  }

  // the Mulligan result: gold outline on the new cards, the sent-back cards fly to the discard, then close by itself
  function redrewShow() {
    for (const id of H.newIds) host.querySelector(`.ac-hand .ac-slot[data-c="${id}"] .ac-card`)?.classList.add("acnew");
    const piles = host.querySelectorAll(".ac-piles .ac-pile"), disc = piles[piles.length - 1], hand = host.querySelector(".ac-hand");
    if (disc && hand && !reduced()) {
      const k = hostScale(), hr = host.getBoundingClientRect(), dr = disc.getBoundingClientRect(), ar = hand.getBoundingClientRect();
      H.returned.forEach((id, i) => {
        const g = document.createElement("div"); g.innerHTML = cardHTML(id, { i: 0, n: 1, tab: false }); const el = g.firstElementChild; if (!el) return;
        el.classList.add("ac-ghost"); host.appendChild(el);
        const x0 = (ar.left + ar.width / 2 - hr.left) / k - 40 + i * 26, y0 = (ar.top - hr.top) / k + 6;
        const x1 = (dr.left + dr.width / 2 - hr.left) / k - 40, y1 = (dr.top - hr.top) / k - 10;
        el.style.left = x0 + "px"; el.style.top = y0 + "px";
        el.animate([{ transform: "none", opacity: 1, offset: 0 }, { transform: `translate(${(x1 - x0) * .5}px, ${(y1 - y0) * .5 - 30}px) rotate(14deg) scale(.8)`, opacity: 1, offset: .55 },
          { transform: `translate(${x1 - x0}px, ${y1 - y0}px) rotate(24deg) scale(.42)`, opacity: 0, offset: 1 }],
          { duration: 720, delay: i * 120, easing: "cubic-bezier(.4,.1,.5,1)", fill: "both" }).onfinish = () => el.remove();
      });
    }
    if (H.view === "redrew" && !reduced() && H.newIds.length) { revealNew(); return; }
    if (H.view === "redrew") dealIn(H.newIds.slice());
    setTimeout(() => finish(null), holdMs + H.newIds.length * 140);
  }

  // ── Mulligan: the redraw first (user 12-16): the new cards fly from the deck to the middle of the dimmed felt, flip
  //    face up over everything and hold, then slide into their places in the hand. The Trap Card flight, reused.
  function revealNew() {
    const boxIn = (el) => { let x = 0, y = 0, e = el; while (e && e !== host) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    const panel = host.querySelector(".ac-panel"); if (!panel) return;
    const piles = host.querySelectorAll(".ac-piles .ac-pile .pc"), deckEl = piles[0];
    const sample = host.querySelector(".ac-hand .ac-card"), cw = sample?.offsetWidth || 86, ch = sample?.offsetHeight || 120;
    const P = boxIn(panel), D = deckEl ? boxIn(deckEl) : { x: P.x + P.w - 60, y: P.y + 10, w: 30, h: 40 };
    const S = 1.3, n = H.newIds.length, step = cw * S + 18;
    panel.classList.add("trapping");
    const dim = document.createElement("div"); dim.className = "ac-dim"; panel.appendChild(dim);
    const T0 = 420, HOLD_AT = T0 + 680 + n * 120 + 1100;
    const flights = H.newIds.map((id, i) => {
      const slotCard = host.querySelector(`.ac-hand .ac-slot[data-c="${id}"] .ac-card`);
      if (slotCard) slotCard.style.visibility = "hidden";
      const g = document.createElement("div"); g.innerHTML = cardHTML(id, { i: 0, n: 1, tab: false });
      const fly = document.createElement("div"); fly.className = "ac-tfly";
      fly.style.width = cw + "px"; fly.style.height = ch + "px";
      fly.innerHTML = `<div class="ac-tin"><div class="ac-tface ac-tb"><div class="ac-card back"></div></div><div class="ac-tface ac-tf">${g.querySelector(".ac-card")?.outerHTML ?? ""}</div></div>`;
      const cx = P.x + P.w / 2 - cw / 2 + (i - (n - 1) / 2) * step, cy = P.y + P.h / 2 - ch / 2 - 6;
      fly.style.left = cx + "px"; fly.style.top = cy + "px"; fly.style.opacity = "0";
      host.appendChild(fly);
      const delay = T0 + i * 120;
      fly.animate([{ opacity: 1, transform: `translate(${D.x + D.w / 2 - (cx + cw / 2)}px, ${D.y + D.h / 2 - (cy + ch / 2)}px) scale(.32) rotate(-12deg)`, offset: 0 },
        { opacity: 1, transform: `translateY(-16px) scale(${S + .08})`, offset: .7 }, { opacity: 1, transform: `scale(${S})`, offset: 1 }],
        { duration: 650, delay, easing: "cubic-bezier(.3,.8,.4,1)", fill: "forwards" });
      fly.querySelector(".ac-tin").animate([{ transform: "rotateY(0)" }, { transform: "rotateY(200deg) scale(1.08)", offset: .7 }, { transform: "rotateY(180deg)" }],
        { duration: 480, delay: delay + 680, easing: "cubic-bezier(.3,1.3,.5,1)", fill: "forwards" });
      return { fly, slotCard, cx, cy };
    });
    setTimeout(() => { if (!done) sfx("book1", { vol: .45 }); }, T0);
    setTimeout(() => {
      if (done) return;
      dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, fill: "forwards" }).onfinish = () => { dim.remove(); panel.classList.remove("trapping"); };
      flights.forEach(({ fly, slotCard, cx, cy }, i) => {
        const B = slotCard ? boxIn(slotCard.closest(".ac-slot") ?? slotCard) : null;
        const rot = parseFloat(slotCard?.closest(".ac-slot")?.style.getPropertyValue("--rot")) || 0;
        const to = B ? `translate(${B.x + B.w / 2 - (cx + cw / 2)}px, ${B.y + B.h / 2 - (cy + ch / 2)}px) rotate(${rot}deg) scale(1)` : "scale(.4)";
        fly.animate([{ transform: `scale(${S})`, opacity: 1 }, { transform: to, opacity: 1 }], { duration: 520, delay: i * 90, easing: "cubic-bezier(.5,0,.4,1)", fill: "forwards" })
          .onfinish = () => { if (slotCard) { slotCard.style.visibility = ""; slotCard.animate([{ transform: "scale(1.08,.94)" }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.3,1.6,.5,1)" }); } fly.remove(); };
      });
      setTimeout(() => { if (!done) sfx("cursor", { vol: .45 }); }, 520);
    }, HOLD_AT);
    setTimeout(() => finish(null), HOLD_AT + 600 + 2600);
  }
}
