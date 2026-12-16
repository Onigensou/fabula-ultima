/**
 * Ace of Cards — the passives and the deck's life cycle (GM side).
 * ---------------------------------------------------------------------------
 *   ace_trap   (Trap Card, force row on creature_finishes_action, reaction_source "enemy", once a round): the bottom card of
 *              the deck flips face up into the discard; a joker or the armed suit → a free Spell action up to SL × 5 MP
 *              (you pay its MP). Decision trap "round" + trap-ask "armed" (no prompt; the suit is armed on the Card Hand).
 *   ace_hol    (High or Low, force row on creature_finishes_action, reaction_source "self", the check crit or fumbled):
 *              "Draw 1?" → the card slides in → pick 1 to drop (it can be the new one). Skip = no draw.
 *   vanguardFor (called by skill-effects resolveDamageReactions, after Daydream): "Reveal a vanguard?"; a joker or the
 *              damage's type → no damage, regain that much MP. Any other card just goes on top of the discard pile.
 *   battle start / end (fu-director-started / fu-director-stopped): shuffle + draw 5 (not on resume) / put the deck away.
 *   Forbidden Rite: one Active Effect whose Resistances follow the discard pile's top card (a joker: all four).
 */
import * as R from "./ace-rules.js";
import { skillsOf, stateOf, op as storeOp, skillItem, isAce, MOD, touchesState, combatKey } from "./ace-store.js";
import { askHand, handSpec, combatTokens } from "./ace-play.js";

const TAG = "[FU Ace]";
const SE = () => import("../battle-director/skill-effects.js");
const director = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
const isActingGM = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;
const tokOf = (actor) => { try { return actor?.getActiveTokens?.(true, true)?.[0] ?? null; } catch { return null; } };

/** route an ask to the Ace's player (remotePick still races a GM copy). */
function ownerPrompt(actor, ctx) {
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) return ctx.remotePrompt;
  const d = ctx?.director ?? director();
  const S = globalThis.FUCompanion?.api?.Spectator;
  let uid = null;
  try { uid = S?.deciderUserIdForActor ? (S.deciderUserIdForActor(actor) ?? S.deciderUserIdForActor(actor, { requireActive: false })) : null; } catch { uid = null; }
  if (!uid) uid = (game.users?.contents ?? []).find((u) => !u.isGM && u.active && actor.testUserPermission?.(u, "OWNER"))?.id ?? null;
  if (!d?.intentChannel || !uid || uid === game.user?.id || game.users?.get(uid)?.isGM) return null;
  return { channel: d.intentChannel, targetUserId: uid, combatId: d.combatId ?? null };
}
const withPrompt = (actor, ctx) => ({ ...(ctx ?? {}), director: ctx?.director ?? director(), remotePrompt: ownerPrompt(actor, ctx) });

async function playTake(actor, skillKey, take, targets = []) {
  try { const m = await import("./ace-anim.js"); return await m.playAceTake({ actor, plan: take, targets }); }
  catch (e) { console.warn(TAG, "take did not play", take?.m, e); return null; }
}

// ── Trap Card ────────────────────────────────────────────────────────────
/** The Trap Card copy's own reaction mode (Passive Manager): "ask" (default) | "on" | "off". */
function trapMode(actor) {
  const it = skillItem(actor, "trap"); const rc = it?.system?.props?.reaction_config_table ?? {};
  const row = Object.values(rc).find((r) => r && !r.$deleted && String(r.reaction_effect_ref ?? "") === "ac_trap");
  return String(row?.reaction_passive_mode ?? "ask").trim().toLowerCase();
}
export async function runTrap(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor || !isAce(actor)) return { ok: true, kind: "ace_trap", skipped: true };
  const sk = skillsOf(actor), st = stateOf(actor);
  if (!sk.trap || !st.active) return { ok: true, kind: "ace_trap", skipped: true };
  // Passive mode "ask" (the book's "you may declare", the default): the Card Hand asks for a suit; "on" (Auto, set in the
  // Passive Manager) flips with the armed suit, no prompt.
  if (trapMode(actor) !== "on") {
    const key = combatKey();
    if (key && st.trapUsedRound === key) return { ok: true, kind: "ace_trap", skipped: true, reason: "used" };
    console.log(TAG, `${actor.name} Trap Card: asking for a suit`);
    const pick = await askHand(handSpec(actor, "trap", { trapCap: sk.trap * 5, trapSl: sk.trap }), withPrompt(actor, ctx), { timeoutValue: { suit: null } });
    if (!pick?.suit || !R.SUITS.includes(pick.suit)) return { ok: true, kind: "ace_trap", skipped: true, reason: "passed" };
    if (pick.suit !== stateOf(actor).trapSuit) await storeOp(actor, "setTrapSuit", { suit: pick.suit });
  }
  const armed = stateOf(actor);   // the suit the flip is checked against, for the callout
  const res = await storeOp(actor, "trap", {});
  if (!res?.ok) return { ok: true, kind: "ace_trap", skipped: true, reason: res?.reason };
  const subject = ctx.payload?.sourceTokenUuid ?? ctx.payload?.casterTokenUuid ?? null;
  await playTake(actor, "trap", { m: "ac_trap", cards: [res.cardId], sprung: !!res.sprung }, subject ? [subject] : []);
  console.log(TAG, `${actor.name} Trap Card: ${R.label(res.cardId)} → ${res.sprung ? "sprung" : "miss"}`);
  // Every client sees it on the Card Hand table: declared suit, the card flying from the deck and flipping, the result (ace-callout.js).
  try { (await import("./ace-callout.js")).showTrapResult({ actor, st: stateOf(actor), suit: armed.trapSuit, cardId: res.cardId, sprung: !!res.sprung, cap: sk.trap * 5 }); }
  catch (e) { console.warn(TAG, "Trap Card result failed", e); }
  // a sprung trap: let the table show it before the free spell's menu opens
  if (res.sprung) await new Promise((r) => setTimeout(r, 2600));
  if (!res.sprung) return { ok: true, kind: "ace_trap", applied: [], sprung: false };
  const cap = sk.trap * 5;
  const table = { ac_trapfree: { effect_label: "ac_trapfree", effect_kind: "free_action", action_ref: "Spell", max_mp_cost: String(cap), source_label: "Trap Card",
    menu_label: "Trap Card", menu_description: `Trap Card sprang (${R.label(res.cardId)}): a free spell up to ${cap} MP. You pay its MP.` } };
  const skill = skillItem(actor, "trap");
  const { applyEffectByLabel } = await SE();
  const c = withPrompt(actor, ctx);
  try {
    await applyEffectByLabel("ac_trapfree", { director: c.director, dCombat: c.dCombat ?? c.director?.dCombat ?? null, reactorActor: actor, reactorToken: ctx.reactorToken ?? combatTokens().find((x) => x.actor === actor || x.actor?.uuid === actor.uuid)?.doc ?? tokOf(actor)?.document ?? null, skill,
      payload: { _chainVars: {} }, runtimeEffectTable: table, effect_table: table, actionTargetUuids: [], hitActionTargetUuids: [], sourceLabel: "Trap Card", sourceUuid: skill?.uuid ?? null, remotePrompt: c.remotePrompt });
  } catch (e) { console.warn(TAG, "Trap Card free spell threw", e); }
  return { ok: true, kind: "ace_trap", applied: [res.cardId], sprung: true };
}

// ── High or Low ──────────────────────────────────────────────────────────
export async function runHighLow(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor || !isAce(actor)) return { ok: true, kind: "ace_hol", skipped: true };
  const sk = skillsOf(actor), st = stateOf(actor);
  if (!sk.hol || !st.active || (!st.deck.length && !st.discard.length)) return { ok: true, kind: "ace_hol", skipped: true };
  const c = withPrompt(actor, ctx);
  const why = ctx.payload?.isFumble ? "fumble" : "crit";
  const ask = await askHand(handSpec(actor, "hol", { why }), c, { timeoutValue: { draw: false } });
  if (!ask?.draw) return { ok: true, kind: "ace_hol", applied: [], skipped: true };
  const d = await storeOp(actor, "holDraw", {});
  if (!d?.ok || !d.drawn?.length) return { ok: true, kind: "ace_hol", applied: [] };
  const nid = d.drawn[0];
  const drop = await askHand(handSpec(actor, "holDrop", { newCard: nid, drawn: [nid], why }), c, { timeoutValue: { drop: nid } });
  const id = stateOf(actor).hand.includes(drop?.drop) ? drop.drop : nid;
  await storeOp(actor, "holDrop", { id });
  return { ok: true, kind: "ace_hol", applied: [nid, id] };
}

// ── Card Vanguard reveal (from resolveDamageReactions) ───────────────────
/** → { blocked, cardId, mp } | null. GM side; asks the Ace's player. */
export async function vanguardFor({ target, damage, element } = {}) {
  if (!target || !(damage > 0) || !isAce(target)) return null;
  const st = stateOf(target);
  if (!st.active || !st.vanguard.length || !skillsOf(target).vanguard) return null;
  const el = String(element ?? "physical").toLowerCase();
  const spec = handSpec(target, "reveal", { damage: { amount: damage, element: el } });
  const pick = await askHand(spec, withPrompt(target, {}), { timeoutValue: { id: null } });
  if (!pick?.id || !st.vanguard.includes(pick.id)) return null;
  const res = await storeOp(target, "vanguardReveal", { id: pick.id, element: el });
  if (!res?.ok) return null;
  const att = null;
  await playTake(target, "vanguard", { m: "ac_vg_block", cards: [pick.id], elem: el, blocks: !!res.blocks }, att ? [att] : []);
  if (!res.blocks) return { blocked: false, cardId: pick.id, mp: 0 };
  const p = target.system?.props ?? {}, cur = Number(p.current_mp ?? 0) || 0, max = Number(p.max_mp ?? cur) || cur;
  const to = Math.min(max, cur + damage);
  if (to > cur) await target.update({ "system.props.current_mp": to });
  console.log(TAG, `${target.name} Card Vanguard ${R.label(pick.id)} blocks ${damage} ${el} → +${to - cur} MP`);
  return { blocked: true, cardId: pick.id, mp: to - cur };
}

// ── Double or Nothing (armed on the plate chip; spent by the next Attack, offensive spell or Clock check roll) ──
/** "a Check to advance or turn back a Clock": an action whose check pushes a clock (Objective, Begin Ritual). */
function isClockCheck(sk) {
  // Objective options that push a clock (Clock Interaction builds its clock row at runtime from the live clocks).
  const core = String(sk?.flags?.[MOD]?.coreAction ?? "");
  if (["objective:clock", "objective:ritual_begin", "objective:ritual_channel"].includes(core)) return true;
  const t = sk?.system?.props?.effect_table ?? {};
  return Object.values(t).some((r) => r && r.$deleted !== true && (
    (String(r.effect_kind ?? "") === "clock_advance" && String(r.clock_mode ?? "roll").trim().toLowerCase() !== "fixed")
    || (String(r.effect_kind ?? "") === "battle_ritual" && String(r.ritual_op ?? "").trim().toLowerCase() === "begin")));
}
/** COMPUTE, before the roll: true = this roll is declared double or nothing (the arm is spent). */
export async function spendDoubleOrNothing(actor, { kind = "Attack", skillUuid = null, targets = [] } = {}) {
  if (!actor || !isAce(actor)) return false;
  const st = stateOf(actor);
  if (!st.active || !st.donArmed || !skillsOf(actor).don) return false;
  if (kind !== "Attack") {
    let sk = null; try { sk = skillUuid ? await fromUuid(skillUuid) : null; } catch { sk = null; }
    const off = sk?.system?.props?.isOffensiveSpell;
    if (!(off === true || String(off).toLowerCase() === "true") && !isClockCheck(sk)) return false;
  }
  await storeOp(actor, "setDon", { on: false });
  console.log(TAG, `${actor.name} declares Double or Nothing`);
  await playTake(actor, "don", { m: "ac_don_coin" }, (targets ?? []).filter(Boolean));
  return true;
}

// ── Forbidden Rite: Resistance from the discard top ──────────────────────
const RITE_AE = "Forbidden Rite";
const AFF_KEY = { physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 };
export async function syncRite(actor) {
  if (!actor || !isActingGM()) return;
  const st = stateOf(actor), on = st.active && skillsOf(actor).rite > 0;
  const els = on ? R.riteResistances(st) : [];
  const want = els.slice().sort().join(",");
  const cur = (actor.effects?.contents ?? []).filter((e) => e.flags?.[MOD]?.aceRite);
  if (cur.length === 1 && String(cur[0].flags[MOD].aceRite) === want && want) return;
  if (cur.length) await actor.deleteEmbeddedDocuments("ActiveEffect", cur.map((e) => e.id));
  if (!want) return;
  const img = skillItem(actor, "rite")?.img ?? "icons/svg/card-joker.svg";
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: RITE_AE, img, origin: skillItem(actor, "rite")?.uuid ?? null, transfer: false,
    description: `Resistance to ${els.map((e) => R.EL_LABEL[e]).join(", ")} (the top card of your discard pile).`,
    changes: els.map((e) => ({ key: `affinity_${AFF_KEY[e]}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' })),
    flags: { [MOD]: { aceRite: want } },
  }]);
}

// ── the deck's life cycle ────────────────────────────────────────────────
function aceActorsInCombat() {
  const seen = new Set(), out = [];
  for (const { actor: a } of combatTokens()) if (a && !seen.has(a.uuid) && isAce(a)) { seen.add(a.uuid); out.push(a); }
  return out;
}
export async function battleStart(d = null) {
  if (!isActingGM()) return;
  const combatId = d?.combatId ?? director()?.combatId ?? game.combat?.id ?? null;
  for (const a of aceActorsInCombat()) {
    try { const r = await storeOp(a, "start", { combatId }); if (r?.ok && !r.resumed) console.log(TAG, `${a.name} shuffles the deck and draws 5`); await syncRite(a); }
    catch (e) { console.warn(TAG, "battle start", a.name, e); }
  }
}
export async function battleEnd() {
  if (!isActingGM()) return;
  for (const a of game.actors?.contents ?? []) {
    if (!a?.flags?.[MOD]?.aceDeck?.active) continue;
    try { await storeOp(a, "end", {}); await syncRite(a); } catch (e) { console.warn(TAG, "battle end", a.name, e); }
  }
}

let installed = false;
export function installAcePassives() {
  if (installed) return; installed = true;
  Hooks.on("fu-director-started", (d) => { battleStart(d).catch((e) => console.warn(TAG, e)); });
  Hooks.on("fu-director-stopped", () => { battleEnd().catch((e) => console.warn(TAG, e)); });
  Hooks.on("deleteCombat", () => { battleEnd().catch((e) => console.warn(TAG, e)); });
  Hooks.on("updateActor", (actor, diff) => { if (touchesState(diff) && isActingGM()) syncRite(actor).catch((e) => console.warn(TAG, "rite sync", e)); });
  // High or Low on the checks the Battle Director's own action roll doesn't cover (that one rides the
  // creature_finishes_action row): Check Requester checks (saves, Open / Group checks, clock rolls) and contests.
  Hooks.on("oni:checkResolved", (p) => { for (const r of p?.results ?? []) holFromCheck(r, "check"); });
  Hooks.on("oni:contestResolved", (res) => { for (const r of res?.sides ?? []) holFromCheck(r, "contest"); });
}

// "Your deck, your hand, and your discard pile are only available during conflict scenes": a live battle only.
let holQueue = Promise.resolve();
const holSeen = new Set();
function holFromCheck(r, src) {
  if (!r || !(r.isCrit || r.isFumble) || !r.actorUuid || !isActingGM()) return;
  const d = director(); if (!d) return;
  let actor = null; try { actor = fromUuidSync(r.actorUuid); } catch { actor = null; }
  if (actor?.actor) actor = actor.actor;
  if (!actor || !isAce(actor)) return;
  const k = `${src}:${r.slotId ?? r.index ?? ""}:${actor.uuid}:${r.total ?? ""}:${Math.floor(Date.now() / 2000)}`;
  if (holSeen.has(k)) return; holSeen.add(k); if (holSeen.size > 64) holSeen.delete(holSeen.values().next().value);
  console.log(TAG, `${actor.name} High or Low from a ${src} (${r.isFumble ? "fumble" : "critical"})`);
  holQueue = holQueue.then(() => runHighLow(null, { reactorActor: actor, director: d, dCombat: d.dCombat ?? null, payload: { isCrit: !!r.isCrit, isFumble: !!r.isFumble } }))
    .catch((e) => console.warn(TAG, "High or Low (check) threw", e));
}
