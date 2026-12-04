// essence-tell.js — Deva's Celestial Discipline tells in the game (approved on mockup v23, 2026-12-04; rules in
// essence-tell-rules.js).
//
// 1. LEAN GLOW (every client, display only): a GlowFilter on her token in the leading stack's colour (orange = Strike
//    Stack → Fury, blue = Magic Stack → Focus), breathing, brighter the further it leads, none on a tie. It follows the
//    stack AEs' charges, so it clears with them when she changes form. Drawn the way spell-fencer-glow.js draws its
//    outline: re-attached every tick (other systems replace mesh.filters wholesale), fading in / out, standing down on
//    the acting token (the turn glow wins) and while action cinematics hide the battle marks.
// 2. ESSENCE SHIFT (the director host only): each stack she gains plays Celestial Discipline's "#essence_light" /
//    "#essence_dark" take (the pixelfx fu/essence-shift clip + its sound) and broadcasts one System Message line —
//    AFTER the attack that added it (the stack lands at CONFIRM, before that attack's own animation), never awaited by
//    anything: playCarrierAnimation is a cosmetic play with no gate and no pose.
// Not a chain row on purpose: a play_animation row would hold the battle and play before the attacker's animation.

import { warn, log } from "./logger.js";
import { battleActive } from "./battle-focus.js";
import { turnGlowTokenId } from "./turn-glow.js";
import { amHost } from "./director-host.js";
import * as R from "./essence-tell-rules.js";

const NS = "fabula-ultima-companion";
const CARRIER = "Celestial Discipline";
const FADE_IN_MS = 600;     // the page's "Lean glow rises" beat
const FADE_OUT_MS = 500;    // the page's "Clears" beat
// the action in progress: the shift waits until the director is past these and the marks are back
const BUSY = new Set(["DECLARE", "TARGET", "COMPUTE", "CONFIRM", "ANIMATION", "RESOLVE", "REACTION_WINDOW"]);
const WAIT_MAX_MS = 45000;

const S = { want: new Map(), recs: new Map(), hidden: false, tickerOn: false, charges: new Map(), queue: [], running: false };

const isStack = (eff) => !!R.STACK_SIDE[eff?.name];
const chargesOf = (eff) => Number(eff?.flags?.[NS]?.charges ?? 1) || 0;
function actorOfEffect(eff) {
  const p = eff?.parent;
  return p?.documentName === "Actor" ? p : p?.parent?.documentName === "Actor" ? p.parent : null;
}
function leanOfActor(actor) {
  const t = R.stackTotals([...(actor?.effects ?? [])].map((e) => ({ name: e.name, charges: chargesOf(e), disabled: e.disabled })));
  return R.leanOf(t.strike, t.magic);
}
const sig = (l) => (l ? `${l.side}|${l.lead}` : "");

// ── 1. lean glow ─────────────────────────────────────────────────────────────

function refresh(token) {
  if (!token?.id) return;
  const l = battleActive() && token.actor && !token.destroyed ? leanOfActor(token.actor) : null;
  if (l) S.want.set(token.id, l); else S.want.delete(token.id);
  for (const e of token.actor?.effects ?? []) if (isStack(e)) S.charges.set(e.id, chargesOf(e));
  ensureTicker();
}
function refreshAll() {
  S.want.clear();
  for (const t of canvas?.tokens?.placeables ?? []) refresh(t);
}

function makeGlow(p) {
  const F = PIXI?.filters ?? {};
  try {
    if (typeof F.GlowFilter !== "function") return null;
    const g = new F.GlowFilter({ distance: p.distance, outerStrength: 0, innerStrength: 0, color: p.color, quality: 0.3 });
    g.padding = p.distance + 4;
    return g;
  } catch (e) { warn("essence-tell: GlowFilter failed", e); return null; }
}
globalThis.__fuShaderPrewarm?.register?.("essence-tell", () => [makeGlow(R.glowParams(R.leanOf(1, 0), 0))].filter(Boolean));

function attach(rec, mesh) {
  if (!rec.glow) return;
  const have = mesh.filters ?? [];
  if (have.includes(rec.glow)) return;
  mesh.filters = [...have, rec.glow];
}
function detach(rec, mesh) {
  if (!mesh?.filters || !rec.glow) return;
  const rest = mesh.filters.filter((f) => f !== rec.glow);
  mesh.filters = rest.length ? rest : null;
}
function drop(id) {
  const rec = S.recs.get(id); if (!rec) return;
  try { detach(rec, canvas?.tokens?.get?.(id)?.mesh); } catch { /* token gone */ }
  S.recs.delete(id);
}
function ensureTicker() {
  if (S.tickerOn) return;
  try { PIXI.Ticker.shared.add(tick); S.tickerOn = true; } catch (e) { warn("essence-tell: ticker add failed", e); }
}
function stopTicker() { if (!S.tickerOn) return; try { PIXI.Ticker.shared.remove(tick); } catch { /* */ } S.tickerOn = false; }

function tick() {
  try {
    const now = performance.now(), turnId = turnGlowTokenId();
    for (const [id, rec] of S.recs) {
      const l = S.want.get(id), off = !l || S.hidden || id === turnId || sig(l) !== rec.sig;
      if (off && !rec.fadeOutAt) rec.fadeOutAt = now;
      if (!off && rec.fadeOutAt) { rec.fadeOutAt = null; rec.start = now - FADE_IN_MS; }
    }
    for (const [id, l] of S.want) {
      if (S.hidden || id === turnId || S.recs.has(id)) continue;
      S.recs.set(id, { sig: sig(l), lean: l, start: now, fadeOutAt: null, glow: makeGlow(R.glowParams(l, 0)) });
    }
    for (const [id, rec] of S.recs) {
      const token = canvas?.tokens?.get?.(id), mesh = token?.mesh;
      if (!token || token.destroyed || !mesh || mesh.destroyed) { if (rec.fadeOutAt) S.recs.delete(id); continue; }
      let k = Math.min(1, (now - rec.start) / FADE_IN_MS);
      if (rec.fadeOutAt) { k = Math.min(k, Math.max(0, 1 - (now - rec.fadeOutAt) / FADE_OUT_MS)); if (k <= 0) { drop(id); continue; } }
      const p = R.glowParams(rec.lean, now - rec.start, k);
      attach(rec, mesh);
      if (rec.glow) { rec.glow.outerStrength = p.outerStrength; try { rec.glow.alpha = p.alpha; } catch { /* older pixi-filters */ } }
    }
    if (!S.recs.size && !S.want.size) stopTicker();
  } catch (e) {
    warn("essence-tell: tick threw — dropping every glow", e);
    for (const id of [...S.recs.keys()]) drop(id);
  }
}

// ── 2. essence shift (host only) ─────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const director = () => globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;

async function waitQuiet() {
  const t0 = Date.now();
  await sleep(150);
  while (Date.now() - t0 < WAIT_MAX_MS) {
    const st = String(director()?.state ?? "");
    if (!BUSY.has(st) && !S.hidden) break;
    await sleep(120);
  }
  await sleep(200);
}
function tokenDocOf(actor) {
  if (actor?.isToken) return actor.token ?? null;
  return actor?.getActiveTokens?.(false, true)?.[0] ?? null;
}

async function playShift({ actor, side }) {
  await waitQuiet();
  if (!battleActive()) return;
  const tok = tokenDocOf(actor);
  if (!tok) return;
  const name = tok.name ?? actor.name;
  try { globalThis.FU?.SystemMessage?.broadcast?.(R.essenceLine(name, side)); } catch (e) { warn("essence-tell: System Message threw", e); }
  const item = actor.items?.find?.((i) => i.name === CARRIER) ?? null;
  if (!item) return;
  try {
    const { playCarrierAnimation } = await import("./director-animation.js");
    const r = await playCarrierAnimation({ item, casterTokenUuid: tok.uuid, variant: R.shiftVariant(side) });
    log(`[EssenceTell] ${name}: shift towards ${side} — ${r?.played ? "played" : r?.reason ?? "not played"}`);
  } catch (e) { warn("essence-tell: shift play threw", e); }
}
async function drain() {
  if (S.running) return;
  S.running = true;
  try { while (S.queue.length) await playShift(S.queue.shift()); }
  finally { S.running = false; }
}

function onStackChange(eff, gained) {
  if (!gained || !isStack(eff) || !amHost() || !battleActive()) return;
  const actor = actorOfEffect(eff);
  if (!actor) return;
  const side = R.STACK_SIDE[eff.name];
  // one shift per gain; a burst of gains from one action (multi-target, Chain) still plays each, back to back
  for (let i = 0; i < Math.min(gained, 3); i++) S.queue.push({ actor, side });
  drain();
}

export function initEssenceTell() {
  const refreshActorOf = (eff) => { const a = actorOfEffect(eff); if (!a) return; for (const t of a.getActiveTokens?.(false, false) ?? []) refresh(t); };
  Hooks.on("createActiveEffect", (eff) => {
    if (!isStack(eff)) return;
    const n = chargesOf(eff);
    onStackChange(eff, R.chargesGained(S.charges.get(eff.id), n));
    S.charges.set(eff.id, n);
    refreshActorOf(eff);
  });
  Hooks.on("updateActiveEffect", (eff, changes) => {
    if (!isStack(eff)) return;
    const n = chargesOf(eff);
    if (changes?.flags?.[NS]?.charges !== undefined) onStackChange(eff, R.chargesGained(S.charges.get(eff.id), n));
    S.charges.set(eff.id, n);
    refreshActorOf(eff);
  });
  Hooks.on("deleteActiveEffect", (eff) => { if (!isStack(eff)) return; S.charges.delete(eff.id); refreshActorOf(eff); });
  Hooks.on("createToken", (doc) => setTimeout(() => refresh(doc?.object), 0));
  Hooks.on("deleteToken", (doc) => { S.want.delete(doc?.id); drop(doc?.id); });
  Hooks.on("canvasTearDown", () => { S.recs.clear(); S.want.clear(); });
  Hooks.on("canvasReady", () => refreshAll());
  Hooks.on("fuBattleFocusChanged", () => refreshAll());
  Hooks.on("fuBattleMarksHidden", (hidden) => { S.hidden = !!hidden; ensureTicker(); });
  if (canvas?.ready) refreshAll();
  globalThis.FUCompanion = globalThis.FUCompanion || {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
  globalThis.FUCompanion.api.essenceTell = {
    refreshAll,
    wanted: () => [...S.want].map(([id, l]) => ({ id, ...l })),
    active: () => [...S.recs.keys()],
    queued: () => S.queue.length,
  };
  log("[EssenceTell] ready");
}
