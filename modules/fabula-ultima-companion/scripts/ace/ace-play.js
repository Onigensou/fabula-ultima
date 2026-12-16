/**
 * Ace of Cards — the battle side: the effect kinds the class's items use (wired in skill-effects.js EFFECT_KIND_DISPATCH).
 * ---------------------------------------------------------------------------
 *   ace_hand     (pre_activate CAPTURE, Magic Cards) opens the Card Hand on the Ace's client (remotePick ACE_HAND), stores
 *                the plan in chain vars: ac_plan (JSON), ac_mode, ac_mp. Cancel = back to the Action Menu.
 *                ac_mode: 1 damage to every enemy · 2 Double Trouble (up to 2 enemies, the ac_tgt row picks)
 *                         3 recover (you + every ally) · 4 Full Status · 5 Magic Pair (free attack) · 6 dig (no set)
 *                         7 Card Vanguard from the Magic Cards panel (the Vanguard shortcut: set a vanguard instead)
 *   ace_pay      (RESOLVE) the GM re-checks the plan against the live hand, discards + draws (store op "play"), stores the
 *                effect as ac_done (JSON). MP is the consume_resource row after it (VAR_AC_MP).
 *   ace_anim     (RESOLVE) the approved take for the set (ace-anim.js), its gate lands the effect rows after it.
 *   ace_resolve  (RESOLVE) the set's effect as ordinary rows (deal_damage / grant / apply_ae / remove_ae / free_action) via
 *                applyEffectByLabel with a runtime table: affinities, VFX, log and reactions all work as usual.
 *   ace_vanguard (pre_activate CAPTURE + RESOLVE, Card Vanguard) pick a hand card → face down as a vanguard, draw 1.
 *   ace_turn_end (turn_end force row on Magic Cards) Mulligan ask (every turn end, Keep on Enter).
 * Forbidden Monarch vs a Boss: 777 capped at 25% of its max HP (decision fm-cap); each foe gets its own deal_damage row.
 */
import * as R from "./ace-rules.js";
import { skillsOf, stateOf, levelOf, op as storeOp, skillItem, effectCtx, isAce } from "./ace-store.js";

const TAG = "[FU Ace]";
const SE = () => import("../battle-director/skill-effects.js");
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const curMp = (actor) => Number(actor?.system?.props?.current_mp ?? 0) || 0;
const dCombatOf = (ctx) => ctx?.dCombat ?? ctx?.director?.dCombat ?? null;

// ── who is who on the field ──────────────────────────────────────────────
const activeDirector = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
/** The battle's combatants: Battle Director's own list (no Foundry Combat needed), else game.combat.
 *  → [{ doc (TokenDocument), actor, side: "party"|"enemy", defeated, dc (DirectorCombatant|null) }] */
export function combatTokens() {
  const d = activeDirector(), list = d?.dCombat?.combatants ?? d?.combatants ?? null;
  if (Array.isArray(list) && list.length) return list.filter((c) => c?.tokenDoc && c?.actorDoc).map((c) => ({ doc: c.tokenDoc, actor: c.actorDoc, side: c.side ?? (Number(c.disposition) === -1 ? "enemy" : "party"), defeated: !!c.defeated, dc: c }));
  const out = [];
  for (const c of game.combat?.combatants ?? []) { const doc = c.token; if (doc && c.actor) out.push({ doc, actor: c.actor, side: Number(doc.disposition) === -1 ? "enemy" : "party", defeated: !!c.defeated, dc: null }); }
  return out;
}
const sideOf = (actor) => combatTokens().find((x) => x.actor === actor || x.actor?.id === actor?.id)?.side ?? (actor?.hasPlayerOwner ? "party" : "enemy");
const hpOf = (a) => Number(a?.system?.props?.current_hp ?? 1);
/** Enemies of the Ace on the field, not defeated. */
export function enemiesOf(actor) {
  const mine = sideOf(actor);
  return combatTokens().filter((x) => x.side !== mine && !x.defeated && hpOf(x.actor) > 0);
}
/** The Ace and every ally, KO'd ones included on request (Jackpot stands them up). */
export function partyOf(actor, { withKo = false } = {}) {
  const mine = sideOf(actor);
  return combatTokens().filter((x) => x.side === mine && (withKo || hpOf(x.actor) > 0));
}
/** Boss test (decision boss-def "wide"): champion, villain, the boss flag, or 2+ turns a round. */
export function isBossActor(actor, entry = null) {
  const dc = entry?.dc ?? null;
  if (dc) return R.isBossLike({ rank: dc.rank, villain: dc.isVillain, bossFlag: dc.isBoss, turns: dc.turnsPerRound });
  const p = actor?.system?.props ?? {};
  const turns = Number(p.activation ?? 1) + Number(p.bonus_activation ?? 0);
  const truthy = (v) => v === true || v === 1 || String(v).toLowerCase() === "true";
  return R.isBossLike({ rank: p.npc_rank, villain: truthy(p.isVillain) || truthy(p.villain), bossFlag: truthy(p.isBoss) || truthy(p.boss), turns: Number.isFinite(turns) ? turns : 1 });
}
const maxHpOf = (a) => Number(a?.system?.props?.max_hp ?? 0) || 0;

/** What the Card Hand draws (JSON-safe). */
export function handSpec(actor, mode = "play", extra = {}) {
  const st = stateOf(actor), sk = skillsOf(actor);
  return {
    actorUuid: actor.uuid, name: actor.name, img: actor.img, mode,
    hand: st.hand, deck: st.deck.slice().sort(), discard: st.discard, vanguard: st.vanguard, trapSuit: st.trapSuit, pairing: st.pairing,
    sl: sk.magic || 1, mullSl: sk.mull, mp: curMp(actor), level: levelOf(actor),
    has: { rite: sk.rite > 0, bw: sk.bw > 0, duel: sk.duel > 0, vanguard: sk.vanguard > 0, trap: sk.trap > 0, hol: sk.hol > 0 },
    foes: enemiesOf(actor).map((x) => ({ name: x.doc.name ?? x.actor.name, maxHp: maxHpOf(x.actor), boss: isBossActor(x.actor, x) })),
    drawn: [], combatId: st.combatId ?? null, ...extra,
  };
}

/** The computer's pick (sims / no human): the best playable set, else dig the two lowest cards. Test seam: __FU_ACE_TEST_PLAN. */
export function autoPlan(spec) {
  // Test seam (runner checks): a queue of fixed plays (play mode only), used one per Magic Cards.
  const forced = globalThis.__FU_ACE_TEST_PLAN;
  if (forced && spec.mode === "play") {
    const p = Array.isArray(forced) ? forced.shift() : forced;
    if (Array.isArray(forced) && !forced.length) delete globalThis.__FU_ACE_TEST_PLAN;
    if (p) return JSON.parse(JSON.stringify(p));
  }
  // Test seam: __FU_ACE_TEST_MODE = { mull: { ids: "all" }, hol: { draw: true } } pins the other asks.
  const pin = globalThis.__FU_ACE_TEST_MODE?.[spec.mode];
  if (pin) return pin.ids === "all" ? { ids: spec.hand.slice() } : JSON.parse(JSON.stringify(pin));
  if (spec.mode === "mull") return { ids: [] };
  if (spec.mode === "hol") return { draw: false };
  if (spec.mode === "trap") return { suit: spec.trapSuit || "H" };
  if (spec.mode === "holDrop") return { drop: spec.newCard };
  if (spec.mode === "reveal") { const id = spec.vanguard.find((v) => R.vanguardBlocks({ pairing: spec.pairing }, v, spec.damage?.element)); return { id: id ?? null }; }
  if (spec.mode === "vanguard") return { id: spec.hand.slice().sort((a, b) => (R.card(a).v || 9) - (R.card(b).v || 9))[0] ?? null };
  const ectx = { level: spec.level, pairing: spec.pairing, rite: spec.has.rite, bw: spec.has.bw, duel: spec.has.duel, discardJoker: spec.discard.some(R.isJoker) };
  const best = R.handSets(spec.hand, { rite: spec.has.rite }, ectx).find((x) => x.ids.length <= R.maxCards(spec.sl) && spec.mp >= R.mpCost(x.ids.length) && x.m.id !== "full");
  if (best) return { ids: best.ids, set: best.m.id, faces: best.m.faces, element: best.e.elements?.[0] ?? null, statuses: [] };
  const low = spec.hand.slice().sort((a, b) => (R.card(a).v || 9) - (R.card(b).v || 9)).slice(0, 2);
  return spec.mp >= 10 && low.length === 2 ? { ids: low, set: null, faces: {} } : null;
}

/** Ask the Ace's player (remotePick racer), or open locally (GM-run Ace / offline), or auto (sims). */
export async function askHand(spec, ctx, { timeoutValue = null } = {}) {
  const { noHumanToAsk } = await SE();
  // Reactions run with ctx.isPassive (no human by default), but Trap Card's suit and High or Low's draw/drop are the
  // Ace's own choices: ask the player (or the GM for an offline / GM-run Ace). Only sims / headless runs auto-pick.
  if (noHumanToAsk({ ...(ctx ?? {}), isPassive: false })) return autoPlan(spec);
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.ACE_HAND, onTimeoutValue: timeoutValue, spec,
    });
  }
  const { openHand } = await import("./ace-hand.js");
  return await openHand({ spec, mirror: true });
}

/** Validate a play plan against the live state. → { ok, error?, match?, effect?, n, mp } */
export function checkPlan(actor, plan, st = stateOf(actor)) {
  const ids = Array.isArray(plan?.ids) ? plan.ids.filter((x) => R.card(x)) : [];
  const sk = skillsOf(actor);
  if (ids.length < 1) return { ok: false, error: "Pick at least 1 card." };
  if (new Set(ids).size !== ids.length || ids.some((id) => !st.hand.includes(id))) return { ok: false, error: "Those cards aren't in your hand any more." };
  if (ids.length > R.maxCards(sk.magic || 1)) return { ok: false, error: `Magic Cards SL ${sk.magic || 1} resolves at most ${R.maxCards(sk.magic || 1)} cards.` };
  const mp = R.mpCost(ids.length);
  if (curMp(actor) < mp) return { ok: false, error: `Not enough MP (${mp} needed).` };
  if (!plan.set) return { ok: true, n: ids.length, mp, match: null, effect: null };
  const ms = R.detect(ids, { rite: sk.rite > 0, over: plan.faces || {} });
  const match = ms.find((m) => m.id === plan.set);
  if (!match) return { ok: false, error: `Those cards don't make ${R.NAME[plan.set] ?? "that set"}.` };
  const effect = R.effectOf(match, effectCtx(actor, st));
  return { ok: true, n: ids.length, mp, match, effect };
}
const MODE_OF = { damage: 1, recover: 3, status: 4, attack: 5 };

// ── ace_hand ─────────────────────────────────────────────────────────────
export async function runHand(row, ctx) {
  const v = vars(ctx);
  if (v.ac_plan) return { ok: true, kind: "ace_hand", applied: [], reused: true };
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "ace_hand", reason: "no-actor", abort: true };
  const st = stateOf(actor);
  if (!st.active) { ui.notifications?.warn("Your deck only exists in a battle."); return { ok: true, kind: "ace_hand", applied: [], reason: "no-deck", abort: true }; }
  const plan = await askHand(handSpec(actor, "play"), ctx);
  const clear = () => { for (const k of ["ac_plan", "ac_mode", "ac_mp", "ac_n", "card_title", "card_img", "card_desc", "card_targets", "card_fx", "card_cost"]) delete v[k]; };
  if (!plan) { clear(); return { ok: true, kind: "ace_hand", applied: [], reason: "cancelled", abort: true }; }
  if (plan.action === "vanguard") {
    if (!skillsOf(actor).vanguard || st.vanguard.length > 2 || !st.hand.includes(plan.id)) { clear(); return { ok: true, kind: "ace_hand", reason: "invalid", abort: true }; }
    v.ac_plan = JSON.stringify(plan); v.ac_mode = 7; v.ac_mp = 0; v.ac_n = 0;
    v.card_title = "Card Vanguard"; v.card_img = forgeUrl(VG_ICON);
    v.card_desc = `<p>Sets <strong>${R.label(plan.id)}</strong> face down as a vanguard, then draws <strong>1</strong> card.</p>`;
    return { ok: true, kind: "ace_hand", applied: [], value: 7 };
  }
  const chk = checkPlan(actor, plan, st);
  if (!chk.ok) { ui.notifications?.warn(chk.error); clear(); return { ok: true, kind: "ace_hand", applied: [], reason: "invalid", abort: true }; }
  if (chk.effect?.elements?.length > 1 && !chk.effect.elements.includes(plan.element)) plan.element = chk.effect.elements[0];
  if (chk.effect?.kind === "status") plan.statuses = (plan.statuses || []).filter((s) => R.STATUS_PICK.includes(s)).slice(0, 2);
  v.ac_plan = JSON.stringify(plan);
  v.ac_mode = !chk.effect ? 6 : chk.effect.id === "trouble" ? 2 : MODE_OF[chk.effect.kind];
  v.ac_mp = chk.mp; v.ac_n = chk.n;
  if (chk.mp > 0) v.card_cost = `${chk.mp} MP`;
  if (chk.effect) { v.card_title = R.NAME[chk.effect.id] ?? "Magic Cards"; if (R.SET_ICON[chk.effect.id]) v.card_img = forgeUrl(R.SET_ICON[chk.effect.id]); v.card_desc = cardText(chk.effect, plan, chk); const ct = cardTargets(chk.effect, actor); if (ct) v.card_targets = ct; const fx = cardFx(chk.effect, actor); if (fx) v.card_fx = fx; }
  else v.card_desc = `<p>No set: discards <strong>${plan.ids.map(R.label).join(" ")}</strong> and draws as many.</p>`;
  console.log(TAG, `${actor.name} plays ${plan.set ? R.NAME[plan.set] : "a dig"} (${plan.ids.map(R.label).join(" ")}, ${chk.mp} MP)`);
  return { ok: true, kind: "ace_hand", applied: [], value: v.ac_mode };
}

// ── the action card names the play (user 12-16: "show the set name and its effect, as if it were an action") ──
/** Engagement row (user 12-16: "show the real target"): every enemy, the party, or the Double Trouble pick. Magic Pair's
 *  free attack picks its own target later, so it keeps the caster. */
/** Result section (user 12-16: "show the damage preview"): the set's damage rows, ruled per target by the BD preview. */
function cardFx(e, actor) {
  if (e.kind !== "damage") return null;
  const base = { effect_kind: "deal_damage", damage_element: e.element, damage_cause: "damage", ...(e.ignoreAffinity ? IGNORE : {}) };
  if (e.monarch) return JSON.stringify(enemiesOf(actor).map((f) => ({ ...base, damage_amount: String(R.monarchDamageFor(isBossActor(f.actor, f), maxHpOf(f.actor))), _for: f.doc.uuid })));
  return JSON.stringify([{ ...base, damage_amount: String(e.amount) }]);
}
function cardTargets(e, actor) {
  const ids = (xs) => JSON.stringify(xs.map((x) => x.doc?.uuid).filter(Boolean));
  if (e.kind === "damage") return e.targets === "two" ? "@ac_tgt" : ids(enemiesOf(actor));
  if (e.kind === "status") return e.mode === "inflict" ? ids(enemiesOf(actor)) : ids(partyOf(actor));
  if (e.kind === "recover") return ids(partyOf(actor, { withKo: !!e.revive }));
  return null;
}
// Display only: the BD card header / Effect read chain vars card_title / card_img / card_desc (state-handlers.js);
// the skill stays "Magic Cards" for the log, reactions and passives.
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const forgeUrl = (rel) => FORGE + String(rel).split("/").map(encodeURIComponent).join("/");
const VG_ICON = "Skill Icon/CLOSERS/Harpy/Draw.webp";
const cap = (s) => String(s ?? "").replace(/^./, (c) => c.toUpperCase());
// House effect-text formatting (as the other skills' cards): numbers in <strong>, damage types @Dmg[…] and statuses
// @Status[…] short tags, which the action card turns into its coloured, hoverable chips (linked-text).
function cardText(e, plan, chk) {
  const Dmg = (x) => `@Dmg[${R.EL_LABEL[x] ?? cap(x)}]`, B = (n) => `<strong>${n}</strong>`;
  const el = plan.element && e.elements?.includes(plan.element) ? plan.element : e.elements?.[0];
  const ign = e.ignoreAffinity ? " It ignores <strong>Resistance</strong> and <strong>Immunity</strong>." : "";
  const st = (plan.statuses ?? []).map((s) => `@Status[${cap(s)}]`);
  const stTxt = st.length === 2 ? `${st[0]} and ${st[1]}` : st[0] ?? "<strong>2</strong> statuses";
  let line;
  switch (e.id) {
    case "monarch": line = `Deals ${B(777)} ${Dmg(el)} damage to every enemy (a <strong>Boss</strong> takes at most ${B("25%")} of its max HP).${ign}`; break;
    case "jackpot": line = `You and every ally recover ${B(777)} HP and ${B(777)} MP. KO'd allies get back up.`; break;
    case "mflush": case "bflush": line = `Deals ${B(e.amount)} ${Dmg(el)} damage to every enemy.${ign}`; break;
    case "full": line = e.mode === "inflict" ? `Every enemy suffers ${stTxt}.` : `You and every ally recover from ${stTxt}.`; break;
    case "triple": line = `You and every ally recover ${B(e.hp)} HP and ${B(e.mp)} MP.`; break;
    case "trouble": line = `Deals ${B(e.amount)} ${Dmg(el)} damage to up to ${B(2)} enemies.${ign}`; break;
    case "pair": line = `A free attack with your weapon, dealing ${Dmg(el)} damage.${e.duel ? ` <strong>Duel Master</strong>: ${B("+" + e.duel.dmg)} damage and ${B("+" + e.duel.mp)} MP.` : ""}`; break;
    default: line = "";
  }
  return `<p>${line}</p><p>Cards: <strong>${plan.ids.map(R.label).join(" ")}</strong></p>`;
}

// ── ace_pay ──────────────────────────────────────────────────────────────
export async function runPay(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.ac_plan), actor = ctx.reactorActor;
  if (!plan || !actor) return { ok: false, kind: "ace_pay", reason: "no-plan", abort: true };
  if (v.ac_done) return { ok: true, kind: "ace_pay", applied: [], reused: true };
  if (Number(v.ac_mode) === 7) {
    const res = await storeOp(actor, "vanguardSet", { id: plan.id });
    if (!res?.ok) return { ok: false, kind: "ace_pay", reason: res?.reason ?? "vanguard-failed", abort: true };
    v.ac_done = JSON.stringify({ vanguard: plan.id, drawn: res.drawn ?? [] });
    return { ok: true, kind: "ace_pay", applied: [] };
  }
  const chk = checkPlan(actor, plan);   // the effect reads the discard BEFORE these cards go in (book: resolve, then discard)
  if (!chk.ok) { ui.notifications?.warn(`Magic Cards: ${chk.error}`); return { ok: false, kind: "ace_pay", reason: "invalid", abort: true }; }
  const res = await storeOp(actor, "play", { ids: plan.ids, set: plan.set ?? null });
  if (!res?.ok) { ui.notifications?.warn(`Magic Cards failed: ${res?.reason ?? "the hand changed"}.`); return { ok: false, kind: "ace_pay", reason: res?.reason ?? "play-failed", abort: true }; }
  const effect = chk.effect ? { ...chk.effect, element: plan.element && chk.effect.elements?.includes(plan.element) ? plan.element : chk.effect.elements?.[0] ?? null, statuses: plan.statuses ?? [] } : null;
  // Duel Master: Magic Pair with an Arcane or Thrown weapon
  if (effect?.kind === "attack" && effect.duel && !duelWeapon(actor)) effect.duel = null;
  v.ac_done = JSON.stringify({ effect, ids: plan.ids, faces: plan.faces ?? {}, drawn: res.drawn ?? [] });
  v.ac_duel_dmg = effect?.duel?.dmg ?? 0; v.ac_duel_mp = effect?.duel?.mp ?? 0;
  return { ok: true, kind: "ace_pay", applied: [], set: plan.set ?? null };
}
/** the equipped main weapon is Arcane or Thrown (Duel Master) */
function duelWeapon(actor) {
  const items = actor?.items?.contents ?? [];
  // Only a real weapon counts: every CSB item carries category "Arcane" by default (armor and shields too).
  const w = items.find((i) => i.system?.props?.isEquipped && String(i.system?.props?.item_type ?? "").trim().toLowerCase() === "weapon");
  const cat = String(w?.system?.props?.category ?? w?.system?.props?.weapon_category ?? "").toLowerCase();
  return /arcane|thrown/.test(cat);
}

// ── effects → rows ───────────────────────────────────────────────────────
const IGNORE = { damage_ignore_affinity: true };
export function rowsFor(effect, actor) {
  const rows = [];
  const add = (r) => { const L = `acx${rows.length}`; rows.push({ effect_label: L, ...r }); };
  if (!effect) return rows;
  switch (effect.kind) {
    case "damage": {
      const foes = effect.targets === "two" ? null : enemiesOf(actor);
      if (effect.monarch) {
        for (const f of foes) add({ effect_kind: "deal_damage", damage_amount: String(R.monarchDamageFor(isBossActor(f.actor, f), maxHpOf(f.actor))), damage_element: effect.element, damage_cause: "damage", target_ref: "action_targets", _all: [f.doc.uuid], ...(effect.ignoreAffinity ? IGNORE : {}) });
      } else {
        add({ effect_kind: "deal_damage", damage_amount: String(effect.amount), damage_element: effect.element, damage_cause: "damage", target_ref: effect.targets === "two" ? "ac_tgt" : "action_targets", ...(effect.ignoreAffinity ? IGNORE : {}), _all: !foes ? null : foes.map((f) => f.doc.uuid) });
      }
      break;
    }
    case "recover":
      add({ effect_kind: "grant", grant_resource: "hp", grant_amount: String(effect.hp), target_ref: "action_targets", _party: true });
      add({ effect_kind: "grant", grant_resource: "mp", grant_amount: String(effect.mp), target_ref: "action_targets", _party: true });
      break;
    case "status": {
      const names = (effect.statuses?.length ? effect.statuses : R.STATUS_PICK.slice(0, 2)).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
      if (effect.mode === "inflict") for (const n of names) add({ effect_kind: "apply_ae", ae_template_ref: n, target_ref: "action_targets", _all: enemiesOf(actor).map((f) => f.doc.uuid) });
      else add({ effect_kind: "remove_ae", ae_template_ref: names.join(","), target_ref: "action_targets", _party: true });
      break;
    }
  }
  return rows;
}

async function applyRows(rows, ctx, { party = [], foes = [], skill = null, sourceLabel = "Magic Cards" } = {}) {
  const { applyEffectByLabel } = await SE();
  const table = {}; for (const r of rows) table[r.effect_label] = r;
  const out = [];
  for (const r of rows) {
    const uuids = r._party ? party : r._all ?? foes;
    try {
      const res = await applyEffectByLabel(r.effect_label, {
        director: ctx.director ?? null, dCombat: dCombatOf(ctx), reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill,
        payload: { _chainVars: { ...(ctx.payload?._chainVars ?? {}) } }, runtimeEffectTable: table, effect_table: table,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: skill?.uuid ?? null, remotePrompt: ctx.remotePrompt ?? null,
      });
      out.push({ label: r.effect_label, ok: !!res?.ok });
    } catch (e) { console.warn(TAG, `row ${r.effect_label} threw`, e); out.push({ label: r.effect_label, ok: false }); }
  }
  return out;
}

// ── ace_resolve ──────────────────────────────────────────────────────────
export async function runResolve(row, ctx) {
  const v = vars(ctx);
  const done = parse(v.ac_done), actor = ctx.reactorActor;
  if (!done || !actor) return { ok: false, kind: "ace_resolve", reason: "not-paid" };
  // The replacement draw after the play's animation: every client sees the new cards dealt in on the table (ace-callout.js).
  if (!v.ac_drawShown && !done.vanguard && (done.drawn ?? []).length) {
    v.ac_drawShown = 1;
    try { (await import("./ace-callout.js")).showDrawResult({ actor, st: stateOf(actor), returned: done.ids ?? [], drawn: done.drawn }); }
    catch (e) { console.warn(TAG, "Magic Cards draw result failed", e); }
  }
  const e = done.effect;
  if (!e || e.kind === "attack") return { ok: true, kind: "ace_resolve", applied: [], reason: e ? "free-attack-row" : "dig" };
  const skill = skillItem(actor, "magic") ?? ctx.skill ?? null;
  const rows = rowsFor(e, actor);
  // Double Trouble: its targets are the ac_tgt pick (the chain's targeting row), already in ctx as a chain target
  let foes = enemiesOf(actor).map((f) => f.doc.uuid);
  if (e.targets === "two") {
    const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
    const r = await resolveTargetRef("ac_tgt", ctx);
    foes = (r?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean).slice(0, 2);
    for (const x of rows) { x.target_ref = "action_targets"; x._all = foes; }
  }
  const party = partyOf(actor, { withKo: !!e.revive }).map((x) => x.doc.uuid);
  const applied = await applyRows(rows, ctx, { party, foes, skill, sourceLabel: R.NAME[e.id] ?? "Magic Cards" });
  return { ok: true, kind: "ace_resolve", applied, set: e.id };
}

/** chain var helpers the item's rows read (Magic Pair's free attack element literal is written per play) */
export function pairElement(ctx) { const d = parse(vars(ctx).ac_done); return d?.effect?.kind === "attack" ? d.effect.element : null; }

// ── ace_pair: Magic Pair's free attack (a runtime free_action row, the element is a literal per play) ───────────
export async function runPair(row, ctx) {
  const v = vars(ctx);
  const done = parse(v.ac_done), actor = ctx.reactorActor;
  if (done?.effect?.kind !== "attack") return { ok: true, kind: "ace_pair", skipped: true };
  const e = done.effect, skill = skillItem(actor, "magic") ?? ctx.skill ?? null;
  const table = {
    acpair: { effect_label: "acpair", effect_kind: "free_action", action_ref: "Attack", element_override: e.element || "", menu_label: "Magic Pair",
      menu_description: `A free attack with your weapon, as ${R.EL_LABEL[e.element] ?? e.element}.`,
      // Duel Master MP: the stored "ac_duel" row on Magic Cards (on-hit riders read the source skill's own table)
      ...(e.duel ? { damage_bonus_formula: String(e.duel.dmg), on_hit_effect_refs: "ac_duel" } : {}) },
  };
  const { applyEffectByLabel } = await SE();
  try {
    const res = await applyEffectByLabel("acpair", { ...ctx, skill, runtimeEffectTable: table, effect_table: table, sourceLabel: "Magic Pair", sourceUuid: skill?.uuid ?? null });
    return { ok: true, kind: "ace_pair", applied: [{ ok: !!res?.ok }] };
  } catch (err) { console.warn(TAG, "Magic Pair free attack threw", err); return { ok: false, kind: "ace_pair", reason: "threw" }; }
}

// ── ace_anim ─────────────────────────────────────────────────────────────
export async function runAnim(row, ctx) {
  const v = vars(ctx);
  const done = parse(v.ac_done), actor = ctx.reactorActor;
  if (!done) return { ok: true, kind: "ace_anim", skipped: true };
  const e = done.effect;
  // the plan ace-anim.js reads (tools/move-engine/moves/ace/game.js): m, cards, faces, elem, mode, st
  const take = done.vanguard ? { m: "ac_vg_set", cards: [done.vanguard] }
    : !e ? { m: "ac_draw", cards: done.ids }
    : { m: "ac_" + e.id, cards: done.ids, faces: done.faces ?? {}, elem: e.element ?? null, ...(e.kind === "status" ? { mode: e.mode, st: e.statuses ?? [] } : {}) };
  const skill = skillItem(actor, done.vanguard ? "vanguard" : "magic") ?? ctx.skill ?? null;
  if (!skill?.system?.props?.animation_script && !skill?.flags?.["fabula-ultima-companion"]?.animSolo) return { ok: true, kind: "ace_anim", skipped: true, reason: "no-script" };
  const foes = e?.targets === "two" ? (await (async () => { const { resolveTargetRef } = await import("../battle-director/skill-targeting.js"); const r = await resolveTargetRef("ac_tgt", ctx); return (r?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean); })())
    : enemiesOf(actor).map((f) => f.doc.uuid);
  const uuids = !e || e.kind === "attack" ? [] : e.kind === "recover" || e.mode === "cleanse" ? partyOf(actor, { withKo: !!e.revive }).map((x) => x.doc.uuid) : foes;
  const table = { acanimx: { effect_label: "acanimx", effect_kind: "play_animation", action_ref: `${skill.uuid}#${JSON.stringify(take)}`, target_ref: "action_targets" } };
  const { applyEffectByLabel } = await SE();
  const inner = { director: ctx.director ?? null, dCombat: dCombatOf(ctx), reactorActor: actor, reactorToken: ctx.reactorToken ?? null, skill,
    payload: { _chainVars: { ...v } }, runtimeEffectTable: table, effect_table: table, actionTargetUuids: uuids, hitActionTargetUuids: uuids,
    sourceLabel: "Magic Cards", sourceUuid: skill.uuid, menuPicks: ctx.menuPicks ?? null };
  try {
    const res = await applyEffectByLabel("acanimx", inner);
    if (inner.pendingAnimations?.length) { if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = []; ctx.pendingAnimations.push(...inner.pendingAnimations); }
    return { ok: true, kind: "ace_anim", take: take.m, played: !!res?.played };
  } catch (err) { console.warn(TAG, "animation threw (the set still lands)", err); return { ok: true, kind: "ace_anim", played: false }; }
}

// ── Card Vanguard (its own action) ───────────────────────────────────────
export async function runVanguardPick(row, ctx) {
  const v = vars(ctx);
  if (v.ac_plan) return { ok: true, kind: "ace_vanguard", reused: true };
  const actor = ctx.reactorActor, st = stateOf(actor);
  if (!st.active) { ui.notifications?.warn("Your deck only exists in a battle."); return { ok: true, kind: "ace_vanguard", reason: "no-deck", abort: true }; }
  if (st.vanguard.length > 2) { ui.notifications?.warn("You already have 3 vanguard cards in play."); return { ok: true, kind: "ace_vanguard", reason: "full", abort: true }; }
  const pick = await askHand(handSpec(actor, "vanguard"), ctx);
  if (!pick?.id || !st.hand.includes(pick.id)) { delete v.ac_plan; return { ok: true, kind: "ace_vanguard", reason: "cancelled", abort: true }; }
  v.ac_plan = JSON.stringify({ action: "vanguard", id: pick.id }); v.ac_mode = 7; v.ac_mp = 0;
  return { ok: true, kind: "ace_vanguard", value: 7 };
}

// ── Mulligan at the end of the Ace's turn ────────────────────────────────
export async function runTurnEnd(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor || !isAce(actor)) return { ok: true, kind: "ace_turn_end", skipped: true };
  const st = stateOf(actor), sk = skillsOf(actor);
  if (!st.active || !sk.mull || !st.hand.length) return { ok: true, kind: "ace_turn_end", skipped: true };
  const pick = await askHand(handSpec(actor, "mull"), ctx, { timeoutValue: { ids: [] } });
  const ids = (pick?.ids ?? []).filter((id) => st.hand.includes(id)).slice(0, sk.mull);
  if (!ids.length) return { ok: true, kind: "ace_turn_end", applied: [], kept: true };
  const res = await storeOp(actor, "mulligan", { ids });
  // Nobody wonders what came in: every client sees the callout and the hand replay the redraw (ace-callout.js).
  if (res?.ok && (res.drawn ?? []).length) {
    try { (await import("./ace-callout.js")).showMullResult({ actor, st: stateOf(actor), returned: ids, drawn: res.drawn }); }
    catch (e) { console.warn("[FU Ace] Mulligan result failed", e); }
  }
  return { ok: !!res?.ok, kind: "ace_turn_end", applied: [], redrew: ids.length };
}
