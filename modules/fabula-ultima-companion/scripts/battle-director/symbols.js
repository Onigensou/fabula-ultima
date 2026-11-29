// symbols.js — the Symbolist's symbols: who bears whose symbol, the limit, and how one ends.
//
// A symbol IS an Active Effect on its bearer (no registry store of its own): the template carries
//   flags.fabula-ultima-companion.symbol = { key, choice }   which symbol, and the choice made when it was created
//   aeFamily "symbol" + familyEvictsOtherCasters             a creature bears one symbol, whoever made it
//   crossScene + directorPermanent                           unlimited duration: never ticked, never swept at battle end
// and no buff / debuff tag, so Cleanse, Dispel and the on-KO cleanse leave it alone (High Fantasy Atlas p.148).
// The symbolist is the AE's director stamp (flags.directorAppliedBy).
//
// Limit: the symbolist's Symbolism SL + 1 active symbols. Creating more means choosing some to destroy first
// (place_symbol in skill-effects.js asks through pickSymbolsToDestroy). Destroying your own is free at any time
// (the plate's Symbols item, director-player-hud.js). An NPC at 0 HP counts as dead: what it bears and what it made go.
// A PC at 0 HP keeps both (user ruling 2026-11-29).

import { log, warn } from "./logger.js";

const FLAG_NS = "fabula-ultima-companion";
export const SYMBOL_FAMILY = "symbol";
export const SYMBOLISM_NAME = "Symbolism";
// The animation carrier (world item); a variant picks the move: "break:truth", "inscribe:rebirth"...
export const SYMBOL_FX_UUID = "Item.SymbolistFx00001";
// a symbol's own moment right after it lands (variant of the same carrier)
export const LANDED_FX = { metamorphosis: "metamorphosis" };

/* ── pure rules (symbols.test.mjs) ─────────────────────────────────────── */

export const symbolData = (eff) => {
  const d = eff?.flags?.[FLAG_NS]?.symbol;
  return d && typeof d === "object" && d.key ? d : null;
};
export const isSymbol = (eff) => !!symbolData(eff) && eff?.disabled !== true;
export const symbolOwnerUuid = (eff) => eff?.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? null;
export const symbolOwnerTokenUuid = (eff) => eff?.flags?.[FLAG_NS]?.directorAppliedBy?.reactorTokenUuid ?? null;

// Symbolism's SL on this actor; 0 = not a Symbolist.
export function symbolismLevel(actor) {
  const it = (actor?.items?.contents ?? [...(actor?.items ?? [])]).find((i) => String(i?.name ?? "").trim().toLowerCase() === SYMBOLISM_NAME.toLowerCase());
  if (!it) return 0;
  const n = Math.trunc(Number(it.system?.props?.level));
  return Number.isFinite(n) && n > 0 ? n : 1;
}
export const symbolLimit = (actor) => { const sl = symbolismLevel(actor); return sl > 0 ? sl + 1 : 0; };

/**
 * How many of the owner's symbols must go so `targetIds` can each get one.
 * active: [{ bearerId }] the owner's symbols now. A target that already bears one of the owner's symbols frees that slot
 * itself (the new symbol replaces it). Returns { need, candidates } — candidates are the symbols that may be chosen.
 */
export function roomNeeded({ active, targetIds, limit }) {
  const targets = new Set(targetIds);
  const candidates = active.filter((s) => !targets.has(s.bearerId));
  return { need: Math.max(0, candidates.length + targets.size - Math.max(0, limit)), candidates };
}

/** The AE template of one symbol choice, by its code (flags.symbol.code). Templates sit on the world's "Symbol of ..." items. */
export function symbolTemplate(code) {
  if (!code) return null;
  for (const it of game.items ?? []) for (const e of it.effects ?? []) if (Number(symbolData(e)?.code) === Number(code)) return e;
  return null;
}

/* ── live state ────────────────────────────────────────────────────────── */

// Every actor that can bear a symbol right now: world actors, plus the synthetic actor of unlinked tokens on the scenes in play.
export function symbolBearers() {
  const out = new Map();
  const add = (a) => { if (a?.uuid && !out.has(a.uuid)) out.set(a.uuid, a); };
  for (const a of game.actors ?? []) add(a);
  const scenes = new Set();
  if (globalThis.canvas?.scene) scenes.add(canvas.scene);
  if (game.scenes?.active) scenes.add(game.scenes.active);
  for (const c of game.combats ?? []) if (c?.scene) scenes.add(c.scene);
  for (const sc of scenes) for (const t of sc.tokens ?? []) if (!t.actorLink) add(t.actor);
  return [...out.values()];
}

/** The owner's active symbols: [{ eff, actor, bearerId, key, choice, name }]. */
export function symbolsOf(ownerActorUuid) {
  if (!ownerActorUuid) return [];
  const out = [];
  for (const actor of symbolBearers())
    for (const eff of actor.effects ?? [])
      if (isSymbol(eff) && symbolOwnerUuid(eff) === ownerActorUuid) out.push({ eff, actor, bearerId: actor.uuid, ...symbolData(eff), name: eff.name });
  return out;
}
export const symbolBorneBy = (actor) => [...(actor?.effects ?? [])].find(isSymbol) ?? null;

/** What a list picker shows for one symbol. The index is the value (a remote pick must carry plain data). */
export const symbolRow = (s, i) => ({ value: i, primary: `${s.name} · ${bearerName(s.actor)}`, imageUrl: s.eff.img, cardHtml: String(s.eff.description ?? ""), secondary: bearerName(s.actor) });
function bearerName(actor) { return actor?.token?.name ?? actor?.getActiveTokens?.()?.[0]?.name ?? actor?.name ?? "?"; }

const tokenUuidOf = (actor) => actor?.token?.uuid ?? actor?.getActiveTokens?.()?.[0]?.document?.uuid ?? null;

/** Break these symbols: the animation on each bearer (battle only), then the effect goes. GM client. */
export async function destroySymbols(list, { animate = true, reason = "" } = {}) {
  const live = (list ?? []).filter((s) => s?.eff && s.actor?.effects?.get?.(s.eff.id));
  if (!live.length) return 0;
  if (animate && battleRunning()) {
    // one play per symbol key: several bearers of the same symbol break together
    const byKey = new Map();
    for (const s of live) { const u = tokenUuidOf(s.actor); if (!u) continue; const k = symbolData(s.eff).key; byKey.set(k, [...(byKey.get(k) ?? []), u]); }
    try {
      const { playSkillAnimation } = await import("./director-animation.js");
      await Promise.all([...byKey].map(([key, targets]) => playSkillAnimation({ skillUuid: SYMBOL_FX_UUID, casterTokenUuid: targets[0], targetTokenUuids: targets, variant: `destroy:${key}` })));
    } catch (e) { warn("symbols: break animation failed (the symbol is destroyed all the same)", e); }
  }
  let n = 0;
  for (const s of live) {
    try { await s.actor.deleteEmbeddedDocuments("ActiveEffect", [s.eff.id], { fuNoFollowup: true }); n += 1; }
    catch (e) { warn(`symbols: could not destroy "${s.name ?? s.eff.name}" on ${s.actor?.name}`, e); }
  }
  log(`symbols: destroyed ${n} symbol(s)${reason ? ` (${reason})` : ""}: ${live.map((s) => `${s.eff.name} on ${s.actor.name}`).join(", ")}`);
  return n;
}

/** Is this reaction candidate (CONFIRM scan / accepted list) a Symbol of Forbiddance? */
export function isForbiddanceCandidate(c) {
  try { return !!c && c.carrierKind !== "item" && !!c.carrierUuid && symbolData(fromUuidSync(c.carrierUuid))?.key === "forbiddance"; }
  catch { return false; }
}

/**
 * Symbol of Forbiddance: the bearer loses HP and MP BEFORE the action (Atlas p.149). Accepted card reactions normally fire at RESOLVE,
 * after the action's damage, so this one fires here (ANIMATION, before the animation) and leaves the list.
 * Returns the action result to go on with; a bearer the loss defeated never acts (negated).
 */
export async function fireForbiddance(director, ar) {
  const accepted = Array.isArray(ar?.acceptedCardReactions) ? ar.acceptedCardReactions : [];
  const mine = accepted.filter(isForbiddanceCandidate);
  if (!mine.length) return ar;
  const { firePreAcceptedCandidate } = await import("./skill-effects.js");
  const { isActorDefeated } = await import("./defeat-reactor.js");
  const actor = await fromUuid(ar.attackerActorRef ?? ar.attacker?.actorUuid);
  if (!actor) return ar;
  for (const cand of mine) {
    const payload = cand.payloadAtFire ?? { sourceActorUuid: actor.uuid, sourceTokenUuid: ar.attacker?.tokenUuid ?? null, targetTokenUuids: [], targets: [], actionKind: ar.kind ?? null };
    try { await firePreAcceptedCandidate({ director, casterActor: actor, candidate: cand, payload }); }
    catch (e) { warn("Forbiddance: the loss before the action threw", e); }
  }
  const defeated = isActorDefeated(actor);
  if (defeated) log(`Forbiddance: ${actor.name} was defeated before acting`);
  return Object.freeze({ ...ar, acceptedCardReactions: accepted.filter((c) => !mine.includes(c)), ...(defeated ? { negated: true } : {}) });
}

/** Before an attack or offensive spell plays: one ink circle on every target bearing Truth (approved mockup: the circle, then the attack). */
export async function playTruthCircles(ar) {
  if (!ar || !ar.roll || !(ar.kind === "Attack" || ar.kind === "Spell" || String(ar.skillType ?? "").toLowerCase() === "spell")) return;
  const targets = (ar.targets ?? []).map((t) => t?.tokenUuid).filter((u) => { const a = u ? fromUuidSync(u)?.actor : null; return symbolData(symbolBorneBy(a))?.key === "truth"; });
  const caster = ar.attacker?.tokenUuid;
  if (!targets.length || !caster) return;
  const { playSkillAnimation } = await import("./director-animation.js");
  const { emitMarksHidden } = await import("./brand-mark.js");
  try { emitMarksHidden(true); await playSkillAnimation({ skillUuid: SYMBOL_FX_UUID, casterTokenUuid: caster, targetTokenUuids: targets, variant: "truth" }); }
  finally { emitMarksHidden(false); }
}

function battleRunning() {
  try { return !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat; } catch { return false; }
}

/* ── deaths ────────────────────────────────────────────────────────────── */

const isNpc = (actor) => !!String(actor?.system?.props?.npc_rank ?? "").trim();

// An NPC at 0 HP is dead for symbols: the one it bears and the ones it made. A PC keeps both.
export async function onCreatureDefeated(actor) {
  if (!actor || !isNpc(actor)) return;
  const borne = symbolBorneBy(actor);
  const list = [...symbolsOf(actor.uuid)];
  if (borne && !list.some((s) => s.eff.id === borne.id)) list.push({ eff: borne, actor, bearerId: actor.uuid, ...symbolData(borne), name: borne.name });
  if (list.length) await destroySymbols(list, { animate: false, reason: `${actor.name} fell` });
}

/* ── the plate's "My symbols": destroy from any client ─────────────────── */

const ACTION_DESTROY = "FU_SYMBOLS_DESTROY";
let _socket = null;

// GM side: only the owner of the symbolist (or a GM) may ask, and only for that symbolist's own symbols.
async function destroyRequested({ ownerActorUuid, effectUuids, userId }) {
  if (!(globalThis.FUCompanion?.isPrimaryGM?.() ?? game.user?.isGM)) return 0;
  const owner = await fromUuid(String(ownerActorUuid ?? "")).catch(() => null);
  const user = game.users?.get?.(userId);
  if (!owner || !user || !(user.isGM || owner.testUserPermission?.(user, "OWNER"))) { warn("symbols: destroy request refused", ownerActorUuid, userId); return 0; }
  const want = new Set(effectUuids ?? []);
  return destroySymbols(symbolsOf(owner.uuid).filter((s) => want.has(s.eff.uuid)), { reason: "by choice" });
}
export async function requestDestroySymbols(ownerActorUuid, effectUuids) {
  const msg = { ownerActorUuid, effectUuids, userId: game.user?.id };
  if (game.user?.isGM && (globalThis.FUCompanion?.isPrimaryGM?.() ?? true)) return destroyRequested(msg);
  if (!_socket) { ui.notifications?.warn("Symbols: no connection to the GM."); return 0; }
  return _socket.executeAsGM(ACTION_DESTROY, msg);
}

// a row's hover list for the plate: "Symbol of Truth · Dire Orc"
export const symbolTip = (list) => list.map((s) => `${s.name} · ${bearerName(s.actor)}`).join("<br>");

let _on = false;
export function initSymbols() {
  if (_on) return;
  _on = true;
  try {
    if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
      _socket = socketlib.registerModule(FLAG_NS);
      _socket.register(ACTION_DESTROY, destroyRequested);
    }
  } catch (e) { warn("symbols: socket init failed", e); }
  try {
    globalThis.FUCompanion = globalThis.FUCompanion ?? {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
    globalThis.FUCompanion.api.symbols = { symbolsOf, symbolLimit, symbolBorneBy, destroySymbols, requestDestroySymbols };
  } catch { /* non-fatal */ }
}
