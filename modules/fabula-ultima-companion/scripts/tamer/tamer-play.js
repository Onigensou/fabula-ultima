/**
 * Tamer — the battle side (effect kinds wired in skill-effects.js EFFECT_KIND_DISPATCH + code hooks).
 * ---------------------------------------------------------------------------
 *   tamer_talk      (on_activate of the Objective options "Negotiate" / "Help Negotiate", row.tamer_op negotiate|help)
 *                   the check (attitude pair vs DL, state-handlers tamerCheckOverride) fills the 4-section Negotiation Clock
 *                   (clock system, tag tamer-talk) by the clock rule; tm_negotiate plays (walk-up, camera on the creature, its
 *                   lines in the stage message window). A full clock rolls the price (1d6 × the attitude's cost, × 2 elite);
 *                   the Tamer answers Pay / Refuse in the message window (remote pick TAMER_PAY on the Tamer's owner, the GM
 *                   answers for an offline owner); Pay → keep one Resistance + one Vulnerability, make room (docked panel,
 *                   TAMER_PANEL), the creature joins the stock and leaves the battle (tm-leave: counts as defeated, EXP yes,
 *                   loot no); Refuse / can't pay → it leaves the scene, no EXP, no loot.
 *   tamer_intercept (Interceptor's chain, RESOLVE) the guard creature (tamer-formulas guardFor: the one resisting the hit's
 *                   element first) is spent for the scene; tm_intercept plays. The reduction itself is the chain's
 *                   adjust_damage row (TAMER_INTERCEPT, applied at CONFIRM by card-mutations).
 *   tamer_rapid     (Rapid Hybridization, action or "when you would take damage") pick two creatures + the parent + the
 *                   attacks (docked panel), fuse them, your affinities match the new creature until your next turn starts.
 *   afterCreatureAttack (state-handlers, after an Attack made with a creature's attack, hit or miss): the affinity swap.
 * Unleash: battle-ritual.js castRitual → tamer-unleash.js.
 */
import * as R from "./tamer-rules.js";
import { stateOf, skillsOf, skillItem, levelOf, op as storeOp, MOD } from "./tamer-store.js";
import { creatureInfo, attitudeFor, basicAttacksOf, liveTalk } from "./tamer-check.js";
import { guardFor, incomingElement, readyCreatures, sceneKeyNow, tamerFormula, RECENT_INTERCEPT } from "./tamer-formulas.js";

const TAG = "[FU Tamer]";
const SE = () => import("../battle-director/skill-effects.js");
// chain-local vars (pre_activate pick → on_activate fuse); a reaction payload can be frozen → a side table keyed by it
const SIDE_VARS = new WeakMap();
const vars = (ctx) => {
  const P = ctx.payload && typeof ctx.payload === "object" ? ctx.payload : null;
  if (P && Object.isExtensible(P) && !P._chainVars) P._chainVars = {};
  if (P?._chainVars && Object.isExtensible(P._chainVars)) return P._chainVars;
  const key = P ?? ctx;
  if (!SIDE_VARS.has(key)) SIDE_VARS.set(key, { ...(P?._chainVars ?? {}) });
  return SIDE_VARS.get(key);
};
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const props = (a) => a?.system?.props ?? {};
const activeDirector = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
const uuidOf = (t) => (typeof t === "string" ? t : t?.document?.uuid ?? t?.uuid ?? t?.tokenUuid ?? null);

/** the actor's token on the field (Battle Director's roster first: sim clones / unlinked copies) */
export function tokenOf(actor) {
  try {
    const d = activeDirector(), list = d?.dCombat?.combatants ?? [];
    const c = list.find((x) => x?.actorDoc === actor || (x?.actorDoc?.id && x.actorDoc.id === actor?.id && x.actorDoc.uuid === actor?.uuid));
    if (c?.tokenDoc) return c.tokenDoc.uuid;
    return (actor?.getActiveTokens?.(true, true) ?? [])[0]?.uuid ?? actor?.token?.uuid ?? null;
  } catch { return null; }
}
/** the player who answers for this actor (an active non-GM owner), else null (the GM answers) */
export function ownerUserOf(actor) {
  return (game.users?.contents ?? []).find((u) => u.active && !u.isGM && actor?.testUserPermission?.(u, "OWNER"))?.id ?? null;
}

// ── asks ─────────────────────────────────────────────────────────────────
/** ask the actor's player (remote pick), else open it here (GM-run actor), else auto (sims) */
async function ask(kind, spec, ctx, actor, auto) {
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk(ctx)) return auto(spec);
  const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
  const K = REMOTE_PICK_KINDS[kind];
  const user = ownerUserOf(actor);
  const channel = ctx?.remotePrompt?.channel ?? null;
  if (channel && user && user !== game.user?.id) {
    return await remotePick({ channel, targetUserId: user, combatId: ctx.remotePrompt.combatId ?? null, kind: K, onTimeoutValue: auto(spec), spec });
  }
  if (kind === "TAMER_PAY") return (await import("./tamer-msg.js")).askChoice({ spec });
  return (await import("./tamer-panel.js")).openPanelPick({ spec, mirror: true });
}
// test seam (runner checks): __FU_TAMER_TEST = { pay: true|false, rs, vu, release: [keys], fuse: {...} }
const seam = () => globalThis.__FU_TAMER_TEST ?? {};
const autoPay = (spec) => ({ pay: seam().pay !== undefined ? !!seam().pay && spec.can : !!spec.can });
function autoRecruit(spec) {
  const s = seam();
  const rs = s.rs && spec.rsOpts.includes(s.rs) ? s.rs : spec.rsOpts[0] ?? null, vu = s.vu && spec.vuOpts.includes(s.vu) ? s.vu : spec.vuOpts[0] ?? null;
  let release = Array.isArray(s.release) ? s.release.slice() : [];
  if (!release.length && spec.needRoom) {   // release the lowest-level creatures until it fits
    const pool = spec.stock.slice().sort((a, b) => (a.level || 0) - (b.level || 0));
    while (!R.roomFor(spec.stock, spec.creature, spec.cap, release) && pool.length) release.push(pool.shift().key);
  }
  return { ok: true, rs, vu, release };
}
function autoFuse(spec) {
  const s = seam().fuse;
  if (s) return s;
  const ready = spec.stock.filter((c) => !c.spentNow);
  if (ready.length < 2) return null;
  return { a: ready[0].key, b: ready[1].key, parent: 0, attacks: [[0, 0], [1, 0]].filter(([p, i]) => (p ? ready[1] : ready[0]).attacks?.[i]), name: "" };
}

// ── animations (tamer-anim.js) ───────────────────────────────────────────
async function play(actor, plan, { caster = null, targets = [], gated = true } = {}) {
  try { const A = await import("./tamer-anim.js"); return await A.playTake({ actor, plan, casterTokenUuid: caster ?? tokenOf(actor), targets, gated }); }
  catch (e) { console.warn(TAG, "anim", e); return { played: false }; }
}
const artOf = (c) => (c && (c.battler || c.img) ? { src: c.battler || c.img, nat: -1, hb: 202 } : null);
const TM_EL = ["physical", "fire", "ice", "bolt", "earth", "air", "light", "dark", "poison"];   // the page's element order
const elIdx = (e) => Math.max(0, TM_EL.indexOf(R.normElement(e) || "physical"));

// ── Negotiate / Help Negotiate ───────────────────────────────────────────
const clocks = () => globalThis.FUCompanion?.api?.clocks ?? game.modules.get(MOD)?.api?.clocks ?? null;
async function newClock(tamer, info) {
  const C = clocks(); if (!C) return null;
  try {
    const c = await C.create(C.preset.progress({ name: `Negotiation · ${info.name}`, sections: R.TALK_SECTIONS, lifecycle: C.LIFECYCLE.COMBAT, requiresAction: false,
      tags: ["tamer-talk", `tamer-talk:${tamer.uuid}`], description: `${tamer.name} is talking to ${info.name}.` }));
    return c?.id ?? null;
  } catch (e) { console.warn(TAG, "clock", e); return null; }
}
async function dropClock(id) { const C = clocks(); if (C && id) { try { await C.discard(id, { cause: "tamer-talk" }); } catch { /* gone */ } } }
// The clock store needs a direction: with neither side nor direction, signFor() is 0 and the
// advance is a silent no-op (the talk counted 3/4 while the clock showed 0/4, Tamer demo 12-18).
async function fillClock(id, n) { const C = clocks(); if (C && id && n > 0) { try { await C.advance(id, { direction: C.POLE?.HIGH ?? "high", sections: n, cause: "Negotiate" }); } catch (e) { console.warn(TAG, e); } } }

export async function runTalk(row, ctx) {
  const performer = ctx.reactorActor;
  const help = String(row.tamer_op ?? "").toLowerCase() === "help";
  const P = ctx.payload ?? {};
  const total = Number(P.total ?? P.checkTotal ?? 0) || 0, crit = !!P.isCrit, fumble = !!P.isFumble;
  let tamer = performer, talk = null, info = null;
  if (help) {
    const live = liveTalk();
    if (!live) return { ok: true, kind: "tamer_talk", reason: "no-talk" };
    tamer = live.tamer; talk = live.talk; info = creatureInfo(talk.targetTokenUuid);
  } else {
    const tok = (ctx.actionTargetUuids ?? []).map(uuidOf).find(Boolean);
    info = creatureInfo(tok);
    if (!info) return { ok: false, kind: "tamer_talk", reason: "no-target" };
    const st = stateOf(tamer);
    talk = st.talk;
    if (!talk || talk.targetTokenUuid !== info.tokenUuid) {
      // one clock at a time: talking to another creature erases the old one; the starting action already rolls
      if (talk?.clockId) await dropClock(talk.clockId);
      const a = attitudeFor(info);
      talk = { targetTokenUuid: info.tokenUuid, targetActorUuid: info.actorUuid, name: info.name, attitude: a.attitude, why: a.why,
        dl: R.negotiationDL(info.level, levelOf(tamer)), level: info.level, elite: info.rank === "elite", img: info.img, battler: info.battler, filled: 0, log: [] };
      talk.clockId = await newClock(tamer, info);
      await storeOp(tamer, "talkStart", { talk });
    }
  }
  if (!info || info.defeated) { await storeOp(tamer, "talkClear"); if (talk?.clockId) await dropClock(talk.clockId); return { ok: true, kind: "tamer_talk", reason: "gone" }; }
  const before = Number(talk.filled) || 0;
  const add = R.talkSections({ total, dl: talk.dl, crit, fumble });
  const filled = Math.min(R.TALK_SECTIONS, before + add), full = filled >= R.TALK_SECTIONS;
  const verdict = R.verdictOf({ sections: add, fumble });
  await fillClock(talk.clockId, filled - before);
  const logLine = { who: performer.name, total, dl: talk.dl, add, crit, fumble };
  let price = null;
  if (full) { const die = await rollD6(); price = R.priceOf(talk.attitude, die, { elite: talk.elite }); }
  await storeOp(tamer, "talkSet", { patch: { filled, logLine, ...(price ? { price } : {}) } });

  // the talk on the stage: walk-up, the creature's lines in the message window, the verdict; a full clock asks there
  const hold = full ? `fuTamerPay.${foundry.utils.randomID(8)}` : null;
  const plan = { m: "tm_negotiate", att: R.ATTITUDES.indexOf(talk.attitude), out: ["recruit", "refuse", "angry"].indexOf(verdict),
    before: full ? 3 : add > 0 ? Math.max(0, Math.min(3, filled - 1)) : Math.min(3, before), name: talk.name, art: { a: artOf(talk) }, hold,
    price: price ? { res: price.res, amount: price.amount, label: price.label } : null };
  const caster = tokenOf(performer);
  // the camera isolates the talk: everyone else on the field rides along as extra targets so the move can fade them (tmDimOthers)
  const anim = await play(tamer, plan, { caster, targets: [talk.targetTokenUuid, ...fieldOthers([caster, talk.targetTokenUuid])] });
  if (!full) { await anim?.endPromise?.catch?.(() => {}); return { ok: true, kind: "tamer_talk", add, filled }; }

  // clock full: the price is asked in the message window (the Tamer pays, even when a helper filled it)
  const have = { hp: Number(props(tamer).current_hp) || 0, mp: Number(props(tamer).current_mp) || 0, ip: Number(props(tamer).current_ip) || 0, zenit: Number(props(tamer).zenit) || 0 };
  const can = R.canPay(price, have);
  const spec = { actorUuid: tamer.uuid, tamer: tamer.name, creature: talk.name, attitude: talk.attitude, price, can: can.ok, reason: can.reason ?? null, hold, opts: ["Pay", "Refuse"] };
  let ans = null;
  try { ans = await ask("TAMER_PAY", spec, ctx, tamer, autoPay); } catch (e) { console.warn(TAG, "pay ask", e); }
  await release(hold, ans?.pay && can.ok ? "pay" : "refuse");
  await anim?.endPromise?.catch?.(() => {});
  const pay = !!ans?.pay && can.ok;
  if (pay) return await recruitFlow(tamer, talk, info, price, ctx);
  return await refuseFlow(tamer, talk, info, ctx, can.ok ? "refused" : "cannot-pay");
}
/** every other battler token on the field (the director's roster), for the moves that fade the rest of the field */
function fieldOthers(skip = []) {
  try { return (activeDirector()?.dCombat?.combatants ?? []).filter((c) => !c?.defeated).map((c) => c?.tokenDoc?.uuid ?? c?.tokenUuid ?? null).filter((u) => u && !skip.includes(u)); }
  catch { return []; }
}
async function rollD6() {
  const forced = Number(seam().die); if (forced >= 1 && forced <= 6) return forced;
  try { const r = await new Roll("1d6").evaluate(); return Number(r.total) || 1; } catch { return 1 + Math.floor(Math.random() * 6); }
}
/** release a held move on every client (its hook fires everywhere; the GM fires it here too) */
export async function release(hook, ans = "refuse") {
  if (!hook) return;
  onRelease({ hook, ans });
  try { game.socket?.emit?.(`module.${MOD}`, { type: "FU_TAMER_RELEASE", hook, ans }); } catch { /* */ }
}
/** every client: note the answer (the held move reads it at playback), then release the hold */
export function onRelease({ hook, ans } = {}) {
  if (!hook) return;
  (globalThis.__FU_TAMER_ANS ??= {})[hook] = ans === "pay" ? "pay" : "refuse";
  try { Hooks.callAll(hook); } catch { /* */ }
}
async function pay(tamer, price) {
  if (price.res === "hp") { await tamer.update({ "system.props.current_hp": Math.max(1, (Number(props(tamer).current_hp) || 0) - price.amount) }); return; }
  const { debitCost } = await import("../battle-director/skill-cost.js");
  await debitCost(tamer, new Map([[price.res, price.amount]]));
}
async function recruitFlow(tamer, talk, info, price, ctx) {
  const st = stateOf(tamer);
  const src = info.actorUuid ? await fromUuid(info.actorUuid).catch(() => null) : null;
  const tokDoc = info.tokenUuid ? await fromUuid(info.tokenUuid).catch(() => null) : null;
  const actor = tokDoc?.actor ?? src;
  const ch = R.affinityChoices(info.affinities);
  const creature = { key: R.newKey(), name: info.name, species: info.species, rank: info.rank, level: info.level, attitude: talk.attitude, rs: null, vu: null,
    attacks: basicAttacksOf(actor), img: info.img, battler: info.battler, sourceUuid: info.actorUuid, spent: null, source: "negotiate" };
  const cap = R.capOf({ negotiate: skillsOf(tamer).negotiate, expanded: (await import("./tamer-store.js")).expandedOf(tamer).length });
  const needRoom = !R.roomFor(st.creatures, creature, cap);
  let pick = { ok: true, rs: ch.rs[0] ?? null, vu: ch.vu[0] ?? null, release: [] };
  if (ch.rs.length > 1 || ch.vu.length > 1 || needRoom) {
    const spec = { mode: "recruit", actorUuid: tamer.uuid, creature, rsOpts: ch.rs, vuOpts: ch.vu, stock: st.creatures, cap, needRoom, price, attitude: talk.attitude, talk };
    try { pick = await ask("TAMER_PANEL", spec, ctx, tamer, autoRecruit); } catch (e) { console.warn(TAG, "recruit ask", e); pick = null; }
  }
  if (!pick?.ok) return await refuseFlow(tamer, talk, info, ctx, "backed-out");   // backing out of the release = refuse
  creature.rs = ch.rs.includes(pick.rs) ? pick.rs : ch.rs[0] ?? null;
  creature.vu = ch.vu.includes(pick.vu) ? pick.vu : ch.vu[0] ?? null;
  const rel = Array.isArray(pick.release) ? pick.release : [];
  if (!R.roomFor(st.creatures, creature, cap, rel)) return await refuseFlow(tamer, talk, info, ctx, "no-room");
  await pay(tamer, price);
  const res = await storeOp(tamer, "recruit", { creature, release: rel });
  if (!res?.ok) { console.warn(TAG, "recruit op", res); return { ok: false, kind: "tamer_talk", reason: res?.reason }; }
  if (talk.clockId) await dropClock(talk.clockId);
  const anim = await play(tamer, { m: "tm_recruit", att: R.ATTITUDES.indexOf(talk.attitude), out: 0, art: { a: artOf(creature) } }, { targets: [talk.targetTokenUuid] });
  await anim?.endPromise?.catch?.(() => {});
  await leaveBattle(info, { exp: true });
  chat(tamer, `<b>${esc(creature.name)}</b> joins ${esc(tamer.name)}'s stock (${R.ATT_LABEL[creature.attitude]}). Paid ${price.amount} ${price.label}.`);
  return { ok: true, kind: "tamer_talk", recruited: creature.key, released: rel };
}
async function refuseFlow(tamer, talk, info, ctx, why) {
  await storeOp(tamer, "talkClear");
  if (talk.clockId) await dropClock(talk.clockId);
  const anim = await play(tamer, { m: "tm_recruit", att: R.ATTITUDES.indexOf(talk.attitude), out: 1, art: { a: artOf(talk) } }, { targets: [talk.targetTokenUuid] });
  await anim?.endPromise?.catch?.(() => {});
  await leaveBattle(info, { exp: false });
  chat(tamer, `${esc(talk.name)} loses patience and leaves the scene.`);
  return { ok: true, kind: "tamer_talk", refused: why };
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function chat(actor, html) { try { ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="fu-tamer-chat">${html}</div>` }); } catch { /* */ } }

/**
 * The creature leaves the battle (tm-leave). Recruited: counts as defeated for the victory, EXP yes (the PREP snapshot already
 * holds it), loot no (it is out of the roster at battle end: no Fabula Arcana drop). Refused: no EXP either (the EXP part of the
 * snapshot is recomputed without it; its Zenit share stays, the roll is not redone).
 */
export async function leaveBattle(info, { exp = true } = {}) {
  const d = activeDirector();
  const api = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  if (exp && d?.ctx) (d.ctx.tamerKeepExp ??= []).push(info.actorUuid ? (await fromUuid(info.tokenUuid).catch(() => null))?.actor ?? null : null);
  try { if (api?.removeCombatant && info.tokenUuid) await api.removeCombatant({ tokenUuid: info.tokenUuid }); } catch (e) { console.warn(TAG, "remove", e); }
  if (!exp && d) { try { await recomputeExp(d); } catch (e) { console.warn(TAG, "exp", e); } }
}
async function recomputeExp(d) {
  const { rewardEnemyCombatants, isRewardRecipient } = await import("../battle-director/battle-end/battle-end-rewards.js");
  const { computeExpAward } = await import("../shared/exp-core.js");
  const dc = d.dCombat; if (!dc) return;
  const party = dc.combatants.filter(isRewardRecipient).map((c) => c.actorDoc);
  const foes = [...rewardEnemyCombatants(dc).map((c) => c.actorDoc), ...(d.ctx.tamerKeepExp ?? []).filter(Boolean)];
  const isBoss = !!(d.ctx.payload?.battlePlan?.isBoss) || String(d.ctx.payload?.battlePlan?.type ?? "").toLowerCase() === "boss";
  const { expByActorId } = await computeExpAward({ partyActors: party, enemyActors: foes, isBoss });
  const snap = game.settings.get(MOD, "bdRewardSnapshot") ?? {};
  await game.settings.set(MOD, "bdRewardSnapshot", { ...snap, expByActorId });
}

// ── Creature Attack: the affinity swap ───────────────────────────────────
const AE_FLAG = "tamerLend";
/** the Tamer's Resistance/Vulnerability become the creature's two picked elements until the start of its next turn
 *  (OVERRIDE above every other affinity effect for those two elements; they resume when it ends) */
export async function applyLend(actor, { key = null, name = "", rs = null, vu = null, why = "attack" } = {}) {
  const old = actor.effects.filter((e) => e.flags?.[MOD]?.[AE_FLAG]).map((e) => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const changes = [];
  if (rs && R.AFF_SLOT[rs]) changes.push({ key: `system.props.affinity_${R.AFF_SLOT[rs]}`, mode: 5, priority: 250, value: "RS" });
  if (vu && R.AFF_SLOT[vu]) changes.push({ key: `system.props.affinity_${R.AFF_SLOT[vu]}`, mode: 5, priority: 250, value: "VU" });
  if (!changes.length) { await storeOp(actor, "lend", { lend: null }); return null; }
  const d = activeDirector();
  const label = why === "rapid" ? "Rapid Hybridization" : "Creature Guard";
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: `${label}: ${name}`, img: "icons/svg/aura.svg", transfer: false, disabled: false,
    description: `<p>Your affinities match ${esc(name)}'s until the start of your next turn${rs ? `: Resistance to ${R.EL_LABEL[rs]}` : ""}${vu ? `${rs ? "," : ":"} Vulnerability to ${R.EL_LABEL[vu]}` : ""}.</p>`,
    changes,
    flags: { [MOD]: { [AE_FLAG]: { key, rs, vu, why }, category: "buff", charges: 1, chargesMax: 1,
      directorAppliedBy: { reactorActorUuid: actor.uuid, lifetimeMode: "target_turn_start", appliedAtRound: d?.dCombat?.round ?? 0, effectLabel: "tamer_lend" } } },
  }]);
  await storeOp(actor, "lend", { lend: { key, name, rs, vu, why } });
  return ae ?? null;
}
export async function afterCreatureAttack(actor, tca) {
  if (!actor || !tca) return;
  if (tca.actorUuid && tca.actorUuid !== actor.uuid) return;
  await applyLend(actor, { key: tca.key, name: tca.name, rs: tca.rs, vu: tca.vu, why: "attack" });
}
/** the lend AE is gone (turn start tick / scene sweep) → clear the HUD's Active strip */
export function installLendWatch() {
  Hooks.on("deleteActiveEffect", (ae) => {
    if (!ae?.flags?.[MOD]?.[AE_FLAG] || !game.user?.isGM) return;
    const a = ae.parent; if (a && stateOf(a).lend) storeOp(a, "lend", { lend: null }).catch(() => {});
  });
}

// ── Interceptor (RESOLVE: spend the guard, play the move) ────────────────
export async function runIntercept(row, ctx) {
  const actor = ctx.reactorActor, P = ctx.payload ?? {};
  const el = incomingElement(P), g = guardFor(actor, el);
  if (!g) return { ok: true, kind: "tamer_intercept", reason: "none-ready" };
  const amount = Number(tamerFormula("TAMER_INTERCEPT", actor, P)) || 0;
  RECENT_INTERCEPT.set(actor.uuid, { amount, at: Date.now() });
  setTimeout(() => { if (RECENT_INTERCEPT.get(actor.uuid)?.amount === amount) RECENT_INTERCEPT.delete(actor.uuid); }, 20000);
  await storeOp(actor, "spend", { key: g.key, sceneKey: sceneKeyNow() });
  const ally = P.subjectTokenUuid ?? null, foe = P.attackerTokenUuid ?? null;
  const x2 = !!(g.rs && R.normElement(el) === g.rs);
  if (ally) { const a = await play(actor, { m: "tm_intercept", att: R.ATTITUDES.indexOf(g.attitude), x2: x2 ? 1 : 0, art: { a: artOf(g) }, L: { allies: [0, 1], foes: [1, 2] } },
    { targets: [ally, foe].filter(Boolean) }); void a; }
  return { ok: true, kind: "tamer_intercept", spent: g.key, x2 };
}

// ── Rapid Hybridization ───────────────────────────────────────────────────
export async function runRapid(row, ctx) {
  const actor = ctx.reactorActor, v = vars(ctx);
  let plan = parse(v.tm_fuse);
  if (!plan) {
    const view = (await import("./tamer-store.js")).liveView(actor);
    if (view.creatures.filter((c) => !c.spentNow).length < 2) { ui.notifications?.warn("Rapid Hybridization needs two creatures you can still use."); return { ok: true, kind: "tamer_rapid", reason: "too-few", abort: true }; }
    const spec = { mode: "fuse", actorUuid: actor.uuid, stock: view.creatures, eliteRecruitment: skillsOf(actor).elite > 0 };
    try { plan = await ask("TAMER_PANEL", spec, ctx, actor, autoFuse); } catch (e) { console.warn(TAG, e); plan = null; }
    if (!plan) return { ok: true, kind: "tamer_rapid", reason: "cancelled", abort: true };
    v.tm_fuse = JSON.stringify(plan);
    if (String(row.tamer_op ?? "") === "pick") return { ok: true, kind: "tamer_rapid", picked: true };
  }
  const st = stateOf(actor);
  const A = st.creatures.find((c) => c.key === plan.a), B = st.creatures.find((c) => c.key === plan.b);
  const res = await storeOp(actor, "fuse", { a: plan.a, b: plan.b, parent: plan.parent ?? 0, attacks: plan.attacks ?? [], name: plan.name ?? "", rapid: true });
  if (!res?.ok) { ui.notifications?.warn(`Rapid Hybridization: ${res?.reason ?? "failed"}`); return { ok: true, kind: "tamer_rapid", reason: res?.reason, abort: true }; }
  const c = res.creature;
  const anim = await play(actor, { m: "tm_rapidfuse", att: R.ATTITUDES.indexOf(A?.attitude), attB: R.ATTITUDES.indexOf(B?.attitude), rs: elIdx(c.rs),
    door: ctx.payload?.subjectActorUuid ? 1 : 0, art: { a: artOf(A), b: artOf(B), fused: artOf(c) } }, {});
  await applyLend(actor, { key: c.key, name: c.name, rs: c.rs, vu: c.vu, why: "rapid" });
  await anim?.endPromise?.catch?.(() => {});
  chat(actor, `${esc(A?.name)} + ${esc(B?.name)} → <b>${esc(c.name)}</b> (Rapid Hybridization).`);
  return { ok: true, kind: "tamer_rapid", creature: c.key };
}

// ── rest: one fusion charge (tm-fuse-count) ───────────────────────────────
export async function onRest(actors = []) {
  for (const a of actors ?? []) {
    try { if (a && skillsOf(a).hybrid > 0) await storeOp(a, "setCharge", { n: 1 }); } catch (e) { console.warn(TAG, "rest", e); }
  }
}
/** battle end: talks are swept (nothing paid); the scene's spent marks die with the scene key */
export function installBattleEnd() {
  Hooks.on("fu-director-stopped", async () => {
    if (!game.user?.isGM) return;
    for (const a of game.actors?.contents ?? []) { if (stateOf(a).talk) { try { await storeOp(a, "talkClear"); } catch { /* */ } } }
  });
}
export { readyCreatures };
