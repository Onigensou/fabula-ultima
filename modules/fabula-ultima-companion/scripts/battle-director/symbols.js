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
import { skillLevelOf } from "../shared/skill-level.js";

const FLAG_NS = "fabula-ultima-companion";
export const SYMBOL_FAMILY = "symbol";
export const SYMBOLISM_NAME = "Symbolism";
// The animation carrier (world item); a variant picks the move: "break:truth", "inscribe:rebirth"...
export const SYMBOL_FX_UUID = "Item.SymbolistFx00001";
// a symbol's own moment right after it lands (variant of the same carrier)
export const LANDED_FX = { metamorphosis: () => "metamorphosis", flux: (d) => "flux:" + (/not immune/.test(d.choice ?? "") ? "lose" : "gain") };
// the element a symbol's art wears (Weakness, Protection, Elements): "weakness_fire"; the plain glyph otherwise
export const TINTED = new Set(["weakness", "protection", "elements"]);
export const fxKey = (d) => (TINTED.has(d?.key) && d.choice ? d.key + "_" + String(d.choice).toLowerCase() : d?.key);

/* ── pure rules (symbols.test.mjs) ─────────────────────────────────────── */

export const symbolData = (eff) => {
  const d = eff?.flags?.[FLAG_NS]?.symbol;
  return d && typeof d === "object" && d.key ? d : null;
};
export const isSymbol = (eff) => !!symbolData(eff) && eff?.disabled !== true;
// Rune Bearer: the armor bears one symbol of its own (flags.symbol.slot), in force while it is worn; off, the symbol waits (disabled).
export const ARMOR_SLOT = "armor", ARMOR_FAMILY = "symbol-armor", RUNE_BEARER = "Rune Bearer";
export const slotOf = (eff) => symbolData(eff)?.slot ?? null;
export const bearerKey = (actor, slot = null) => (slot ? actor?.uuid + "#" + slot : actor?.uuid);
export const runeBearerOf = (actor, worn = true) => [...(actor?.items ?? [])].find((i) => String(i?.name ?? "").trim() === RUNE_BEARER && String(i?.system?.props?.item_type ?? "").toLowerCase() === "armor" && (!worn || i.system?.props?.isEquipped === true)) ?? null;
export const symbolOwnerUuid = (eff) => eff?.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? null;
export const symbolOwnerTokenUuid = (eff) => eff?.flags?.[FLAG_NS]?.directorAppliedBy?.reactorTokenUuid ?? null;

// Symbolism's SL on this actor; 0 = not a Symbolist.
export function symbolismLevel(actor) {
  const it = (actor?.items?.contents ?? [...(actor?.items ?? [])]).find((i) => String(i?.name ?? "").trim().toLowerCase() === SYMBOLISM_NAME.toLowerCase());
  if (!it) return 0;
  const n = Math.trunc(skillLevelOf(actor, it, { blankAs: 0 }));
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
      if ((isSymbol(eff) || slotOf(eff) === ARMOR_SLOT) && symbolOwnerUuid(eff) === ownerActorUuid) out.push({ eff, actor, bearerId: bearerKey(actor, slotOf(eff)), ...symbolData(eff), name: eff.name + (slotOf(eff) ? " (" + RUNE_BEARER + ")" : "") });
  return out;
}
/** Every symbol in force on this creature (its own, and its Rune Bearer's). */
export const symbolsBorne = (actor) => [...(actor?.effects ?? [])].filter(isSymbol);
/** The symbol in one place: slot null = the creature itself, "armor" = its Rune Bearer (worn or not); no slot given = whichever shows. */
export const symbolBorneBy = (actor, slot) => (slot === undefined
  ? symbolsBorne(actor).sort((a, b) => (slotOf(a) ? 1 : 0) - (slotOf(b) ? 1 : 0))[0] ?? null
  : [...(actor?.effects ?? [])].find((e) => symbolData(e) && slotOf(e) === slot && (slot === ARMOR_SLOT || e.disabled !== true)) ?? null);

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
    for (const s of live) { const u = tokenUuidOf(s.actor); if (!u) continue; const k = fxKey(symbolData(s.eff)); byKey.set(k, [...(byKey.get(k) ?? []), u]); }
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
  const targets = (ar.targets ?? []).map((t) => t?.tokenUuid).filter((u) => { const a = u ? fromUuidSync(u)?.actor : null; return bearsSymbol(a, "truth"); });
  const caster = ar.attacker?.tokenUuid;
  if (!targets.length || !caster) return;
  const { playSkillAnimation } = await import("./director-animation.js");
  const { emitMarksHidden } = await import("./brand-mark.js");
  try { emitMarksHidden(true); await playSkillAnimation({ skillUuid: SYMBOL_FX_UUID, casterTokenUuid: caster, targetTokenUuids: targets, variant: "truth" }); }
  finally { emitMarksHidden(false); }
}

// The GM's client runs the director; a player's client only shows the battle HUD. battleRunning = this client can act (GM), inBattle = there is
// a battle on this client at all (what a player may be offered).
export const inBattle = () => battleRunning() || (typeof document !== "undefined" && document.querySelector(".dhud-root, .dhud-plate-root, .gmd-root") != null);
export function battleRunning() {
  try { return !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat; } catch { return false; }
}

/* ── the rules of single symbols (wave 2) ─────────────────────────────────── */

export const bearsSymbol = (actor, key) => [...(actor?.effects ?? [])].some((e) => isSymbol(e) && symbolData(e).key === key);

// Sorcery: 5 MP less for each bearer targeted, down to a total of 5. A spell that already costs 5 or less stays as it is.
export function sorceryTotal(mp, bearers) { return bearers > 0 && mp > 5 ? Math.max(5, mp - 5 * bearers) : mp; }
export function sorceryCost(mp, tokenUuids) {
  if (!(mp > 5)) return mp;
  const seen = new Set();
  for (const u of tokenUuids ?? []) { const a = u ? fromUuidSync(u)?.actor : null; if (a && bearsSymbol(a, "sorcery")) seen.add(u); }
  return sorceryTotal(mp, seen.size);
}

export const sorceryOnField = () => { try { return inBattle() && [...(globalThis.canvas?.scene?.tokens ?? [])].some((t) => bearsSymbol(t.actor, "sorcery")); } catch { return false; } };

// Prosperity: 100 zenit when the bearer pays a Fabula Point to invoke a Trait or Bond. Runs on the client that paid (it owns the actor).
export async function onInvokePaid(actor) {
  try {
    if (!actor || !bearsSymbol(actor, "prosperity")) return;
    await actor.update({ "system.props.zenit": (Number(actor.system?.props?.zenit) || 0) + 100 });
    log(`Symbol of Prosperity: ${actor.name} receives 100 zenit`);
    await playSymbolMoment("prosperity", tokenUuidOf(actor));
  } catch (e) { warn("Symbol of Prosperity threw", e); }
}

// Rebellion: is a Villain on the scene (in the battle, or on the active scene outside one)?
export function villainPresent() {
  try {
    const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
    if (dc) return (dc.combatants ?? []).some((c) => !c?.defeated && (c?.isVillain || c?.actorDoc?.system?.props?.isVillain === true));
    const sc = game.scenes?.active ?? globalThis.canvas?.scene;
    return [...(sc?.tokens ?? [])].some((t) => !t.hidden && t.actor?.system?.props?.isVillain === true);
  } catch { return false; }
}
export const rebellionActive = (actor) => bearsSymbol(actor, "rebellion") && villainPresent();

// Creation: the bearer may destroy it instead of paying IP (in a conflict). True = paid this way.
export async function payWithCreation(actor, amount) {
  if (!(amount > 0) || !battleRunning()) return false;
  const eff = [...(actor?.effects ?? [])].find((e) => isSymbol(e) && symbolData(e).key === "creation");
  if (!eff) return false;
  const short = (Number(actor.system?.props?.current_ip) || 0) < amount;
  let yes = short;   // no one to ask (simulation): only when the points are missing
  if (await someoneToAsk()) {
    const { promptOwnerOptIn } = await import("./skill-effects.js");
    yes = await promptOwnerOptIn({ target: actor, title: "Symbol of Creation", img: eff.img, yes: "Destroy the symbol: 0 IP", subtitle: `This costs ${amount} IP. Destroy the Symbol of Creation to spend none?` });
  }
  if (!yes) return false;
  await playSymbolMoment("creation", tokenUuidOf(actor));
  await destroySymbols([{ eff, actor, name: eff.name }], { animate: false, reason: "paid for IP" });
  return true;
}

// Elements: the offer on the bearer's damage belongs to the Symbolist (they pay). False = it can't be offered at all.
export function routeElements(cand, attackerActor) {
  const ae = cand?.carrierKind !== "item" && cand?.carrierUuid ? fromUuidSync(cand.carrierUuid) : null;
  if (symbolData(ae)?.key !== "elements") return true;
  const owner = fromUuidSync(String(symbolOwnerUuid(ae) ?? ""));
  const cost = Math.floor((Number(cand.payloadAtFire?.actionTotalDamage) || 0) / 3);
  if (!owner || cost < 1 || !(cand.appliesToTargetUuids ?? []).length || (Number(owner.system?.props?.current_hp) || 0) <= 0) return false;
  const mp = Number(owner.system?.props?.current_mp) || 0;
  cand.available = mp >= cost;
  cand.unavailableKind = cand.available ? null : "resource";
  cand.unavailableReason = cand.available ? null : `Need ${cost} MP`;
  // also when the Symbolist bears it: the routed form is what carries this payload (the total) to the firing
  Object.assign(cand, { reactorActorUuid: owner.uuid, reactorActorName: owner.name, reactorActorImg: owner.img ?? cand.carrierImg, reactorIsPlayer: !!owner.hasPlayerOwner, subjectActorUuid: attackerActor?.uuid ?? null });
  return true;
}

// Sacrifice: ask the Symbolist's player. Yes → the rows that move the hit: the cinematic, then the same amount on the Symbolist.
export async function sacrificeFor({ target, damage, curHp }) {
  const ae = [...(target?.effects ?? [])].find((e) => isSymbol(e) && symbolData(e).key === "sacrifice");
  if (!ae || !battleRunning()) return null;
  const owner = fromUuidSync(String(symbolOwnerUuid(ae) ?? ""));
  if (!owner || owner.uuid === target.uuid) return null;
  const ownHp = Number(owner.system?.props?.current_hp) || 0;
  const { isActorDefeated } = await import("./defeat-reactor.js");
  if (ownHp <= 0 || isActorDefeated(owner)) return null;
  const tu = symbolOwnerTokenUuid(ae), ownerTok = (tu ? fromUuidSync(tu) : null) ?? owner.getActiveTokens?.()?.[0]?.document ?? null;
  if (!ownerTok) return null;
  let yes = damage >= curHp && ownHp > damage;   // no one to ask (simulation): only to save the bearer, and only if it can be survived
  if (await someoneToAsk()) {
    const { promptOwnerOptIn } = await import("./skill-effects.js");
    yes = await promptOwnerOptIn({ target: owner, title: "Symbol of Sacrifice", img: ae.img, yes: `Take ${damage} damage instead`, subtitle: `${bearerName(target)} is about to take ${damage} damage. Destroy the symbol to take it instead?` });
  }
  if (!yes) return null;
  log(`Symbol of Sacrifice: ${owner.name} takes ${damage} for ${target.name}`);
  const bearerTok = target.token ?? target.getActiveTokens?.()?.[0]?.document ?? null;
  return { ae, owner,
    resolvedTargets: new Map([["__sac_owner", { ok: true, tokens: [ownerTok] }], ["__sac_both", { ok: true, tokens: [bearerTok, ownerTok].filter(Boolean) }]]),
    rows: [
      { effect_kind: "play_animation", effect_label: "sy_sac_fx", action_ref: "Item.SymbolistFx00002#sacrifice", target_ref: "__sac_both" },
      { effect_kind: "deal_damage", effect_label: "sy_sac_dmg", damage_amount: String(damage), damage_element: "elementless", damage_cause: "damage", damage_ignore_affinity: true, damage_skip_outgoing: true, damage_keywords: "crush", attacker_name: "Symbol of Sacrifice", target_ref: "__sac_owner" },
    ] };
}

const someoneToAsk = async () => !((await import("./sim/sim-mode.js").catch(() => null))?.SimMode?.active) && globalThis.__FU_HARNESS_HEADLESS__ !== true;

// Revenge: noted before the action (a killing hit ends the symbol), paid after it. One recovery per bearer hit.
const offensive = (ar) => ar && ar.roll && (ar.kind === "Attack" || ar.kind === "Spell" || String(ar.skillType ?? "").toLowerCase() === "spell");
const actorOfToken = (u) => (u ? fromUuidSync(u)?.actor ?? null : null);
export async function beforeAction(ar) {
  if (!ar) return [];
  await spendMagicSymbol(ar);
  const spell = ar.kind === "Spell" || String(ar.skillType ?? "").toLowerCase() === "spell";
  const uuids = (ar.targets ?? []).map((t) => t?.tokenUuid).filter(Boolean), caster = ar.attacker?.tokenUuid;
  if (spell && caster) {
    const moons = uuids.filter((u) => bearsSymbol(actorOfToken(u), "sorcery"));
    if (moons.length && Number(ar.costSerialized?.mp ?? 0) > 0) await playSymbolMoment("sorcery", caster, { targets: moons });
    if (uuids.length >= 4 && bearsSymbol(actorOfToken(caster), "growth")) await playSymbolMoment("growth", caster, { targets: [uuids[3]] });
  }
  return offensive(ar) ? uuids.filter((u) => bearsSymbol(actorOfToken(u), "revenge")) : [];
}
export async function fireRevenge({ director, ar, casterActor, hits, bearers }) {
  if (!offensive(ar) || !casterActor) return;
  const { crisisThreshold } = await import("./crisis-reactor.js");
  const hp = Number(casterActor.system?.props?.current_hp) || 0, line = crisisThreshold(casterActor);
  const mine = [...new Set(hits.filter((r) => r?.hit && bearers.includes(r.tokenUuid)).map((r) => r.tokenUuid))];
  if (!mine.length || hp <= 0 || line == null || hp > line) return;
  const { applyEffectRow } = await import("./skill-effects.js");
  const token = ar.attacker?.tokenUuid ? fromUuidSync(ar.attacker.tokenUuid) : null;
  const ctx = { director, reactorActor: casterActor, reactorToken: token, skill: null, payload: {}, effect_table: {}, runtimeEffectTable: {}, dCombat: director?.dCombat ?? null };
  for (const u of mine) {
    await playSymbolMoment("revenge", u, { targets: [u, ar.attacker?.tokenUuid].filter(Boolean) });
    for (const res of ["hp", "mp"]) await applyEffectRow({ effect_kind: "grant", effect_label: "sy_rv_" + res, grant_resource: res, grant_amount: "5", target_ref: "self" }, ctx);
    log(`Symbol of Revenge: ${casterActor.name} recovers 5 HP and 5 MP`);
  }
}

// Weakness and Protection answer with the damage number; each in its element's colour. Nothing waits for them.
export function onDamageShown({ target, tokenUuid, element, affinity }) {
  const el = String(element ?? "").toLowerCase();
  const mine = symbolsBorne(target).map(symbolData).find((d) => (d.key === "weakness" || (d.key === "protection" && String(affinity ?? "").toUpperCase() === "RS")) && String(d.choice ?? "").toLowerCase() === el);
  if (!tokenUuid) return;
  if (mine) return playSymbolMoment(mine.key + ":" + el, tokenUuid);
  return playTouch(target, tokenUuid, "damage");
}
export const onRecovery = (actor, tokenUuid) => { const u = tokenUuid ?? tokenUuidOf(actor); if (bearsSymbol(actor, "despair")) return playSymbolMoment("despair", u); return playTouch(actor, u, "recovery"); };
export function onStatusBlocked(actor, statusName) {
  if (symbolsBorne(actor).map(symbolData).some((d) => d.key === "flux" && String(d.choice ?? "").toLowerCase() === String(statusName ?? "").toLowerCase() + ": immune")) return playSymbolMoment("flux:gain", tokenUuidOf(actor));
}
export const momentFor = (key, actor) => playSymbolMoment(key, tokenUuidOf(actor));

/* ── class and Heroic Skills (wave 3) ──────────────────────────────────────── */

const skillLevel = (actor, name) => { const it = [...(actor?.items ?? [])].find((i) => String(i?.name ?? "").trim() === name); if (!it) return 0; const n = Math.trunc(skillLevelOf(actor, it, { blankAs: 0 })); return Number.isFinite(n) && n > 0 ? n : 1; };
const dispositionOf = (actor) => actor?.token?.disposition ?? actor?.getActiveTokens?.()?.[0]?.document?.disposition ?? actor?.prototypeToken?.disposition ?? (isNpc(actor) ? -1 : 1);
const sameSide = (a, b) => Math.sign(dispositionOf(a)) === Math.sign(dispositionOf(b));
const ownersOn = (actor) => [...new Set(symbolsBorne(actor).map(symbolOwnerUuid).filter(Boolean))].map((u) => { try { return fromUuidSync(u); } catch { return null; } }).filter(Boolean);

// Personal Touch: SL more damage on a foe that bears your symbol, SL more recovery on an ally that does ("you may": never the other way round).
export function personalTouch(actor, way) {
  if (!actor?.effects) return 0;
  let n = 0;
  for (const owner of ownersOn(actor)) {
    const sl = skillLevel(owner, "Personal Touch");
    if (sl > 0 && (Number(owner.system?.props?.current_hp) || 0) > 0 && sameSide(owner, actor) === (way === "recovery")) n += sl;
  }
  return n;
}
function playTouch(actor, tokenUuid, way) {
  const owner = ownersOn(actor).find((o) => skillLevel(o, "Personal Touch") > 0 && sameSide(o, actor) === (way === "recovery"));
  const from = owner ? tokenUuidOf(owner) : null;
  if (!from) return;
  return playSymbolMoment("touch:" + symbolData(symbolsBorne(actor).find((e) => symbolOwnerUuid(e) === owner.uuid)).key, from, { targets: [tokenUuid] });
}

// Magic Symbols: an ally who bears your symbol may spend it to cast one of your spells (total cost up to SL × 10; they pay it).
const magicOwner = (actor) => symbolsBorne(actor).map((eff) => { try { return { eff, owner: fromUuidSync(String(symbolOwnerUuid(eff) ?? "")) }; } catch { return null; } })
  .filter((x) => x?.owner && x.owner.uuid !== actor.uuid && skillLevel(x.owner, "Magic Symbols") > 0 && sameSide(x.owner, actor));
const mpOf = (spell) => { const m = /(\d+)\s*(?:[x×*]\s*T)?\s*MP/i.exec(String(spell?.system?.props?.cost ?? "")); return m ? Number(m[1]) : 0; };
export function borrowedSpells(actor) {
  if (!inBattle()) return [];
  const out = [];
  for (const { eff, owner } of magicOwner(actor)) {
    const cap = skillLevel(owner, "Magic Symbols") * 10;
    for (const it of owner.items ?? []) {
      const p = it.system?.props ?? {}, box = String(it.system?.container ?? "").trim();
      if (String(p.skill_type ?? "").trim().toLowerCase() !== "spell" || (box && box !== "-") || mpOf(it) > cap) continue;
      out.push({ spell: it, owner, eff });
    }
  }
  return out;
}
const borrowedFrom = (caster, skill) => (skill?.parent && caster && skill.parent.uuid !== caster.uuid ? magicOwner(caster).find((x) => x.owner.uuid === skill.parent.uuid) ?? null : null);
export const borrowedSpellCap = (caster, skill) => { const b = borrowedFrom(caster, skill); return b ? skillLevel(b.owner, "Magic Symbols") * 10 : null; };
async function spendMagicSymbol(ar) {
  if (!ar?.skillUuid) return;
  const caster = fromUuidSync(String(ar.attackerActorRef ?? ar.attacker?.actorUuid ?? "")), b = borrowedFrom(caster, fromUuidSync(ar.skillUuid));
  if (!b) return;
  const from = ar.attacker?.tokenUuid, to = tokenUuidOf(b.owner);
  if (from) await playSymbolMoment("magic:" + symbolData(b.eff).key, from, { targets: to ? [to] : [from] });
  await destroySymbols([{ eff: b.eff, actor: caster, name: b.eff.name }], { animate: false, reason: "Magic Symbols: " + ar.skillName });
}

// Arcane Mark: an effect on the chosen creature, stamped with its Symbolist. One offensive spell at that creature alone crits on doubles.
const MARK = "arcaneMark";
const markOn = (actor, casterUuid) => [...(actor?.effects ?? [])].find((e) => e.flags?.[FLAG_NS]?.[MARK] && e.disabled !== true && symbolOwnerUuid(e) === casterUuid) ?? null;
export function arcaneMarkApplies({ caster, offensiveSpell, targets }) {
  if (!caster || !offensiveSpell || (targets ?? []).length !== 1) return false;
  return !!markOn(actorOfToken(targets[0]?.tokenUuid), caster.uuid);
}
export async function spendArcaneMark(ar, caster) {
  const spell = ar?.kind === "Spell" || String(ar?.skillType ?? "").toLowerCase() === "spell";
  if (!caster || !spell || !ar.roll) return;
  for (const a of symbolBearers()) { const m = markOn(a, caster.uuid); if (m) { await m.delete(); log(`Arcane Mark: spent on ${a.name}`); } }
}

// Rune Bearer: the symbol just placed belongs to the armor; taking the armor off puts it to sleep, wearing it wakes it.
export async function moveToArmor(actor, ownerUuid, code) {
  const eff = [...(actor?.effects ?? [])].filter((e) => symbolData(e) && !slotOf(e) && symbolOwnerUuid(e) === ownerUuid && Number(symbolData(e).code) === Number(code)).pop();
  const item = runeBearerOf(actor);
  if (!eff || !item) return;
  await eff.update({ name: `${eff.name} (${RUNE_BEARER})`, [`flags.${FLAG_NS}.symbol.slot`]: ARMOR_SLOT, [`flags.${FLAG_NS}.symbol.itemId`]: item.id, [`flags.${FLAG_NS}.aeFamily`]: ARMOR_FAMILY });
}
async function onArmorChanged(item, gone = false) {
  try {
    const actor = item?.parent;
    if (actor?.documentName !== "Actor" || !(globalThis.FUCompanion?.isPrimaryGM?.() ?? game.user?.isGM)) return;
    for (const eff of [...(actor.effects ?? [])].filter((e) => symbolData(e)?.slot === ARMOR_SLOT && symbolData(e).itemId === item.id)) {
      if (gone) { await eff.delete(); continue; }
      const off = item.system?.props?.isEquipped !== true;
      if (eff.disabled !== off) await eff.update({ disabled: off });
    }
  } catch (e) { warn("symbols: Rune Bearer threw", e); }
}

// Binding answers a boost it cancels; Enmity answers the bearer's Crisis. One GM plays them (the animation itself is broadcast).
function onEffectCreated(eff) {
  try {
    if (!(globalThis.FUCompanion?.isPrimaryGM?.() ?? game.user?.isGM) || !battleRunning()) return;
    const actor = eff?.parent?.documentName === "Actor" ? eff.parent : null;
    if (!actor || symbolData(eff)) return;
    if (bearsSymbol(actor, "binding") && (eff.changes ?? []).some((c) => /^(system\.props\.)?(dex|ins|mig|wlp)_current$/.test(c.key) && Number(c.value) > 0)) momentFor("binding", actor);
    if (bearsSymbol(actor, "enmity") && (eff.name === "Crisis" || eff.flags?.[FLAG_NS]?.bdCrisis)) momentFor("enmity", actor);
  } catch (e) { warn("symbols: effect hook threw", e); }
}

/** One symbol's own moment on its bearer (battle only). Never blocks the rules: a missing animation is only logged. */
export async function playSymbolMoment(variant, tokenUuid, { targets = null, camera = false } = {}) {
  if (!tokenUuid || !battleRunning()) return;
  try {
    const { playSkillAnimation } = await import("./director-animation.js");
    await playSkillAnimation({ skillUuid: camera ? "Item.SymbolistFx00002" : SYMBOL_FX_UUID, casterTokenUuid: tokenUuid, targetTokenUuids: targets ?? [tokenUuid], variant });
  } catch (e) { warn(`symbols: the "${variant}" moment failed`, e); }
}

/* ── deaths ────────────────────────────────────────────────────────────── */

const isNpc = (actor) => !!String(actor?.system?.props?.npc_rank ?? "").trim();

// An NPC at 0 HP is dead for symbols: the one it bears and the ones it made. A PC keeps both.
export async function onCreatureDefeated(actor) {
  if (!actor || !isNpc(actor)) return;
  const list = [...symbolsOf(actor.uuid)];
  for (const borne of symbolsBorne(actor)) if (!list.some((s) => s.eff.id === borne.id)) list.push({ eff: borne, actor, bearerId: actor.uuid, ...symbolData(borne), name: borne.name });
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
    Hooks.on("createActiveEffect", onEffectCreated);
    Hooks.on("updateItem", (item, ch) => { if (foundry.utils.hasProperty(ch, "system.props.isEquipped")) onArmorChanged(item); });
    Hooks.on("deleteItem", (item) => onArmorChanged(item, true));
  } catch { /* no Foundry */ }
  try {
    globalThis.FUCompanion = globalThis.FUCompanion ?? {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
    globalThis.FUCompanion.api.symbols = { symbolsOf, symbolLimit, symbolBorneBy, destroySymbols, requestDestroySymbols, onInvokePaid, rebellionActive, momentFor };
  } catch { /* non-fatal */ }
}
