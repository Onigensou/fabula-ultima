/**
 * Hunter (Low Fantasy Atlas) — the chain rows the Hunter skills run. ONE effect kind in skill-effects
 * EFFECT_KIND_DISPATCH (`hunter`), the op in `hunter_op`:
 *
 *  pre          a trap's first row. Reads what started this trap (Relentless Pursuit / Throw Trap, set by pursuit_trap /
 *               throw): VAR_HUNTER_NOCHECK = 1 for Pursuit's "no Opposed Check" (every target is caught, the Hunter
 *               still rolls DEX + INS once for the High Roll, pays the trap's IP and no MP: decision hn-pursuit);
 *               VAR_HUNTER_THROW = 1 for a stored trap (the throw look, no cost).
 *  anim         the trap's / skill's approved take (action_ref, else the item's flags.animSolo.move), GATED like
 *               play_animation: foes = every chosen target, caught = the contest losers (all with no check), flying =
 *               flyers among them, v = Sting Thing's type. The next rows land on the take's ◆ beat.
 *  split        seeds the refs hn_caught_flying / hn_caught_ground from the contest losers (Snare Net, Fly Trap).
 *  lose_action  "spend an action escaping" (decision hn-snare): one action fewer on the next turn. Before round 1 it
 *               becomes the round-1 debt (modify_turns would land it on round 0 and the round reset would undo it).
 *  ae           a code-built status (hunter_ae): smoked | jolted | moth | grounded1 | grounded2 | mirror | tracked.
 *  lock_bonus   Unerring Focus's pick: VAR_LOCK_BONUS = hunter_value (2 or 4).
 *  lock         Lock-On: "Locked On" on target_ref until the start of the Hunter's next turn (decision hn-lock), +bonus
 *               to Accuracy / Magic Checks of attacks and offensive spells against it (hn-lockon-scope acc).
 *  lock_end     the Hunter's turn start: at least one check against it and none missed → Weak; the mark ends.
 *  relock       the marked target fell to 0 HP: mark target_ref for free (same bonus, same window).
 *  throw        Throw Trap: the stored trap as a free action on target_ref, no cost; the store is spent.
 *  track_start  conflict start: "Tracked" on every token of the prey (VAR_PREY_HERE = how many).
 *  pursuit_lock / pursuit_trap   Relentless Pursuit's two options on the prey.
 *  track_end    the Track ends (the prey was attacked, the Hunter fell, a new prey).
 */
import * as R from "./hunter-rules.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Hunter]";
const FLAG = "hunter";
const PENDING_MS = 5 * 60 * 1000;

const skip = (op, reason) => ({ ok: true, kind: "hunter", op, applied: [], skipped: true, reason });
const tokUuid = (t) => t?.document?.uuid ?? t?.uuid ?? null;
const tokActor = (t) => t?.actor ?? t?.document?.actor ?? null;
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; return (ctx.payload._chainVars ??= {}); };
const director = (ctx) => ctx?.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
const se = () => import("../battle-director/skill-effects.js");

/** In-memory state on the client that runs the director (one GM): pending trap modes, the live Lock-On marks. */
const MEM = (globalThis.__FU_HUNTER ??= { pending: new Map(), locks: new Map(), log: [] });
const note = (e) => { MEM.log.push({ t: Date.now(), ...e }); if (MEM.log.length > 60) MEM.log.shift(); };
export const memory = () => MEM;

/** The world actor behind a battle actor (an unlinked token, a [SIM] clone): the Hunter's state lives there. */
export function worldActorOf(actor) {
  if (!actor) return null;
  if (actor.isToken && actor.token?.actorLink === false) return game.actors.get(actor.token?.actorId ?? "") ?? actor;
  if (/\s\[SIM\]$/.test(actor.name ?? "")) return game.actors.find((a) => a.name === actor.name.replace(/\s\[SIM\]$/, "") && a.type === "character") ?? actor;
  return actor;
}
export const stateOf = (actor) => {
  const raw = worldActorOf(actor)?.flags?.[NS]?.[FLAG] ?? {};
  return { stored: R.normStored(raw.stored), prey: R.normPrey(raw.prey) };
};

async function targetsOf(ref, ctx) {
  if (!String(ref ?? "").trim()) return [];
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const r = await resolveTargetRef(ref, ctx);
  return r?.ok ? (r.tokens ?? []) : [];
}
function seed(ctx, key, tokens) {
  if (!ctx.resolvedTargets) ctx.resolvedTargets = new Map();
  ctx.resolvedTargets.set(key, { ok: true, tokens: [...tokens] });
}
async function tokensFromUuids(uuids) {
  const out = [];
  for (const u of uuids ?? []) { try { const d = await fromUuid(u); if (d) out.push(d.object ?? d); } catch { /* gone */ } }
  return out;
}
async function isFlying(token) {
  try { const { targetIsFlying } = await import("../battle-director/snapshot.js"); return !!targetIsFlying(tokActor(token)); } catch { return false; }
}
const hasSkill = (actor, name) => !!actor?.items?.some?.((i) => String(i.name ?? "").trim().toLowerCase() === name.toLowerCase());
const skillItem = (actor, name) => actor?.items?.find?.((i) => String(i.name ?? "").trim().toLowerCase() === name.toLowerCase()) ?? null;
function slOf(actor, name) {
  const it = skillItem(actor, name);
  if (!it) return 0;
  return Math.max(1, Math.floor(Number(it.system?.props?.level ?? 1)) || 1);
}

// ── the pending mode of the Hunter's next trap (Relentless Pursuit / Throw Trap) ──
export function setPending(actor, mode, extra = {}) {
  if (!actor?.uuid) return;
  MEM.pending.set(worldActorOf(actor)?.uuid ?? actor.uuid, { mode, at: Date.now(), ...extra });
}
function takePending(actor) {
  const k = worldActorOf(actor)?.uuid ?? actor?.uuid;
  const p = k ? MEM.pending.get(k) : null;
  if (k) MEM.pending.delete(k);
  return p && Date.now() - p.at < PENDING_MS ? p : null;
}

// ── code-built statuses (runtimeAeTemplates) ─────────────────────────────────
function libraryAe(name) {
  for (const it of game.items ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    const e = (it.effects ?? []).find?.((x) => x.name === name);
    if (e) return e.toObject();
  }
  return null;
}
const ACC_ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/Blind.png";
function accDown(name, value, img, desc) {
  return { name, img, type: "base", transfer: false, disabled: false, statuses: [], system: { tags: ["debuff"] }, description: desc,
    changes: [{ key: "check_mod_accuracy", mode: 2, priority: 20, value: String(-Math.abs(value)) }],
    duration: { rounds: 1 },
    flags: { [NS]: { category: "debuff", lifetimeMode: "target_turn_end", charges: 1, chargesMax: 1 }, statuscounter: { value: 1, visible: false } } };
}
export function aeTemplate(key, { sl = 1, bonus = 2, img = null } = {}) {
  switch (key) {
    case "smoked": return accDown("Smoked", 2, img ?? ACC_ICON, "<p>Thick smoke: <strong>−2</strong> to Accuracy Checks until the end of its next turn.</p>");
    case "jolted": return accDown("Jolted", 2, img ?? ACC_ICON, "<p>Still twitching: <strong>−2</strong> to Accuracy Checks until the end of its next turn.</p>");
    case "moth": return accDown("Moth Glare", Math.max(1, sl), img ?? ACC_ICON, `<p>Seared eyes: <strong>−${Math.max(1, sl)}</strong> to Accuracy Checks until the end of its next turn.</p>`);
    case "grounded1": case "grounded2": {
      const t = libraryAe("Grounded");
      if (!t) return null;
      delete t._id;
      t.flags = t.flags ?? {}; t.flags[NS] = { ...(t.flags[NS] ?? {}), lifetimeMode: "round_end" };
      if (key === "grounded2") t.flags[NS].roundEndsLeft = 2;
      return t;
    }
    case "mirror": return { name: "Soul Mirror", img: img ?? R.trapByKey("mirror").icon, type: "base", transfer: false, disabled: false, statuses: [],
      system: { tags: ["debuff"] }, duration: { rounds: null },
      description: "<p>Its next offensive spell is turned back on itself (once, whatever it targeted).</p>",
      flags: { [NS]: { category: "debuff", directorPermanent: true, reactionConfig: { name: "Soul Mirror",
        effect_table: {
          0: { effect_label: "sm_do", effect_kind: "chain", chain_steps: "sm_reflect, sm_end" },
          1: { effect_label: "sm_reflect", effect_kind: "redirect_target", redirect_source: "all_targets", redirect_merge: true },
          2: { effect_label: "sm_end", effect_kind: "remove_ae", ae_template_ref: "Soul Mirror", target_ref: "self" },
        },
        reaction_config_table: { 0: { reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
          reaction_effect_ref: "sm_do", condition_formula: "ACTION_IS_OFFENSIVE_SPELL == 1" } } } }, statuscounter: { value: 1, visible: false } } };
    case "lock": return { name: "Locked On", img: img ?? ACC_ICON, type: "base", transfer: false, disabled: false, statuses: [],
      system: { tags: ["debuff"] }, duration: { rounds: 1 },
      description: `<p>Locked on: attacks and offensive spells against it get <strong>+${bonus}</strong> to their Check until the start of the Hunter's next turn. If every one of them hits, it suffers Weak.</p>`,
      flags: { [NS]: { category: "debuff", hunterLock: { bonus }, reactionConfig: { name: "Locked On",
        effect_table: { 0: { effect_label: "lo_acc", effect_kind: "adjust_accuracy", accuracy_amount: String(bonus), accuracy_operation: "add" },
          1: { effect_label: "lo_count", effect_kind: "hunter", hunter_op: "count" } },
        reaction_config_table: { 0: { reaction_trigger: "creature_targeted_by_action", reaction_passive_mode: "force", reaction_source: "self",
          reaction_effect_ref: "lo_acc", condition_formula: "ACTION_IS_ATTACK + ACTION_IS_OFFENSIVE_SPELL >= 1" },
          // the hit / miss count (creature_finishes_action is observer-dispatched, so the marked creature hears every action)
          1: { reaction_trigger: "creature_finishes_action", reaction_passive_mode: "force", reaction_source: "all", reaction_effect_ref: "lo_count" } } } }, statuscounter: { value: 1, visible: false } } };
    case "tracked": return { name: "Tracked", img: img ?? ACC_ICON, type: "base", transfer: false, disabled: false, statuses: [],
      system: { tags: ["marker"] }, duration: { rounds: null },
      description: "<p>The Hunter followed its trail here. The Hunter's first Accuracy Check against it gets a bonus; on a hit, extra damage.</p>",
      flags: { [NS]: { category: "marker", directorPermanent: true }, statuscounter: { value: 1, visible: false } } };
    default: return null;
  }
}
async function applyAe(ctx, key, targetRef, opts = {}) {
  const tpl = aeTemplate(key, opts);
  if (!tpl) return { ok: false, reason: `no-template:${key}` };
  const S = await se();
  const row = { effect_kind: "apply_ae", effect_label: `hn_${key}`, ae_template_ref: tpl.name, target_ref: targetRef, ae_duplicate_mode: "replace",
    ...(opts.rounds != null ? { ae_duration_rounds: String(opts.rounds) } : {}) };
  const c2 = Object.assign(Object.create(Object.getPrototypeOf(ctx)), ctx);
  c2.runtimeAeTemplates = { ...(ctx.runtimeAeTemplates ?? {}), [tpl.name]: tpl };
  return S.applyEffectRow(row, c2);
}

// ── ops ────────────────────────────────────────────────────────────────────
async function opPre(row, ctx) {
  const me = ctx?.reactorActor ?? null;
  if (!me) return skip("pre", "no-reactor");
  const p = takePending(me);
  const v = vars(ctx);
  v.hunter_nocheck = p?.mode === "pursuit" ? 1 : 0;
  v.hunter_throw = p?.mode === "throw" ? 1 : 0;
  if (p?.mode !== "pursuit") return { ok: true, kind: "hunter", op: "pre", mode: p?.mode ?? "set" };
  // Relentless Pursuit: no Opposed Check. Every target is caught; the HR still comes from the Hunter's DEX + INS.
  const toks = await targetsOf("action_targets", ctx);
  ctx.contestLostTargetUuids = toks.map((t) => tokActor(t)?.uuid).filter(Boolean);
  ctx.contestLostTokenUuids = toks.map(tokUuid).filter(Boolean);
  ctx.contestWonTargetUuids = []; ctx.contestWonTokenUuids = [];
  let hr = 0;
  try {
    const CR = globalThis.ONI?.CheckRequester;
    const res = CR?.request ? await CR.request([me.uuid], { attrA: "DEX", attrB: "INS", dl: 0, label: `${ctx.skill?.name ?? "Trap"} (no check)`,
      mode: "silent", allowInvokes: false, postChat: true, hiddenDl: true }) : null;
    hr = Number(res?.[0]?.hr) || 0;
  } catch (e) { console.warn(TAG, "pursuit HR roll threw", e); }
  const inj = ctx?.harnessNumbers?.contest_hr;
  v.contest_hr = inj != null && Number.isFinite(Number(inj)) ? Math.floor(Number(inj)) : hr;
  // the IP stays (decision hn-pursuit): the trap's tier, Master Trapper −1 on tier 2+; no MP
  const trap = R.trapByName(ctx.skill?.name);
  const ip = trap ? R.trapIp(trap.tier, hasSkill(me, "Master Trapper")) : 1;
  try {
    const S = await se();
    await S.applyEffectRow({ effect_kind: "consume_resource", effect_label: "hn_pursuit_ip", consume_resource: "ip", consume_amount: String(ip), target_ref: "self" }, ctx);
  } catch (e) { console.warn(TAG, "pursuit IP threw", e); }
  note({ op: "pre", mode: "pursuit", trap: trap?.key, ip, hr: v.contest_hr });
  return { ok: true, kind: "hunter", op: "pre", mode: "pursuit", ip };
}

async function opAnim(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return skip("anim", "preview");
  const me = ctx?.reactorActor ?? null;
  const A = await import("./hunter-anim.js");
  const take = String(row.action_ref ?? "").trim() || String(ctx?.skill?.flags?.[NS]?.animSolo?.move ?? "").trim();
  if (!A.TAKES.includes(take) || !me || !ctx?.skill) return skip("anim", "no-take");
  const caster = ctx.reactorToken?.uuid ?? A.tokenOf(me);
  if (!caster) return skip("anim", "no-token");
  const foes = (await targetsOf(String(row.target_ref ?? "").trim() || "action_targets", ctx)).map(tokUuid).filter(Boolean);
  if (!foes.length) return skip("anim", "nobody");
  const v = vars(ctx);
  const trap = A.TRAP_TAKES.includes(take);
  const plan = { m: take, foes };
  if (trap) {
    plan.caught = v.hunter_nocheck ? null : [...(ctx.contestLostTokenUuids ?? [])];
    const fly = [];
    for (const u of foes) { const t = (await tokensFromUuids([u]))[0]; if (t && await isFlying(t)) fly.push(u); }
    plan.flying = fly;
    if (take === "hn_sting") plan.v = String(v.element ?? "physical").toLowerCase();
    if (v.hunter_throw) plan.cfg = { var: 1 };
  }
  try {
    const res = await A.playGated({ skill: ctx.skill, casterTokenUuid: caster, plan });
    if (res?.endPromise) { if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = []; ctx.pendingAnimations.push(res.endPromise); }
    note({ op: "anim", take, foes: foes.length, caught: plan.caught?.length ?? "all", played: !!res?.played });
    return { ok: true, kind: "hunter", op: "anim", played: !!res?.played, take };
  } catch (e) {
    console.warn(TAG, "take threw", take, e);
    return { ok: true, kind: "hunter", op: "anim", played: false, reason: "threw" };
  }
}

async function opSplit(row, ctx) {
  const lost = await tokensFromUuids(ctx.contestLostTokenUuids ?? []);
  const fly = [], ground = [];
  for (const t of lost) (await isFlying(t) ? fly : ground).push(t);
  seed(ctx, "hn_caught_flying", fly);
  seed(ctx, "hn_caught_ground", ground);
  return { ok: true, kind: "hunter", op: "split", flying: fly.length, ground: ground.length };
}

async function opLoseAction(row, ctx) {
  if (ctx?.mode === "preview") return skip("lose_action", "preview");
  const toks = await targetsOf(String(row.target_ref ?? "").trim() || "contest_lost_targets", ctx);
  if (!toks.length) return skip("lose_action", "nobody");
  const dc = director(ctx)?.dCombat ?? ctx.dCombat ?? null;
  if (dc && Number(dc.round ?? 0) < 1) {
    // before round 1 (the traps of the conflict start): the loss is round 1's
    const out = [];
    for (const t of toks) {
      const c = dc.combatants?.find?.((x) => x.tokenId === (t.id ?? t.document?.id) || x.tokenDoc?.uuid === tokUuid(t));
      if (!c) continue;
      if (tokActor(t)?.flags?.[NS]?.immuneTurnLoss === true) { out.push({ id: c.id, immune: true }); continue; }
      c.flags = c.flags ?? {};
      c.flags.pendingTurnDebt = Math.min(0, Number(c.flags.pendingTurnDebt ?? 0) - 1);
      out.push({ id: c.id, debt: c.flags.pendingTurnDebt });
    }
    note({ op: "lose_action", early: true, n: out.length });
    return { ok: true, kind: "hunter", op: "lose_action", applied: out, early: true };
  }
  const S = await se();
  return S.applyEffectRow({ effect_kind: "modify_turns", effect_label: "hn_lose_action", turns_delta: "-1", turns_floor: "0", target_ref: row.target_ref || "contest_lost_targets" }, ctx);
}

async function opAe(row, ctx) {
  if (ctx?.mode === "preview") return skip("ae", "preview");
  const key = String(row.hunter_ae ?? "").trim();
  const me = ctx?.reactorActor ?? null;
  const ref = String(row.target_ref ?? "").trim() || "contest_lost_targets";
  if (!(await targetsOf(ref, ctx)).length) return skip("ae", "nobody");
  const res = await applyAe(ctx, key, ref, { sl: slOf(me, "Set Trap"), img: ctx.skill?.img ?? null });
  note({ op: "ae", key, ok: !!res?.ok });
  return { ...res, kind: "hunter", op: "ae" };
}

/** The HUD's copy of the mark (the count itself lives on the GM, in MEM.locks). */
function lockView(st, tok = null) {
  if (!st) return null;
  return { name: st.name, img: tok?.document?.texture?.src ?? tok?.texture?.src ?? st.img ?? null, bonus: st.bonus, hits: st.hits, misses: st.misses };
}
function mirrorLock(hunterUuid, st) {
  fromUuid(hunterUuid).then((a) => a?.update({ [`flags.${NS}.hunter_lock`]: lockView(st) })).catch(() => {});
}
function lockIcon(me) { return skillItem(me, "Lock-On")?.img ?? null; }
async function markLock(ctx, me, tokens, bonus, { keepWindow = false } = {}) {
  const tok = tokens[0];
  if (!tok) return { ok: false, reason: "no-target" };
  const hunter = worldActorOf(me);
  // one mark per Hunter: an older one goes
  const old = MEM.locks.get(hunter.uuid);
  if (old?.tokenUuid && old.tokenUuid !== tokUuid(tok)) await removeLockAe(old.tokenUuid, hunter.uuid);
  seed(ctx, "hn_lock_target", [tok]);
  const res = await applyAe(ctx, "lock", "hn_lock_target", { bonus, img: lockIcon(me), rounds: 1 });
  const target = tokActor(tok);
  MEM.locks.set(hunter.uuid, { img: tok?.document?.texture?.src ?? tok?.texture?.src ?? null, tokenUuid: tokUuid(tok), actorUuid: target?.uuid ?? null, actorId: target?.id ?? null, name: target?.name ?? "",
    bonus, hits: 0, misses: 0, at: keepWindow && old ? old.at : Date.now(), round: director(ctx)?.dCombat?.round ?? 0 });
  // Lock-On's re-mark offer reads SUBJECT_MARKED_LOCKON (the marked creature's actor id on the Hunter)
  try { await me.update({ [`flags.${NS}.subjectMarks.lockon`]: target?.id ? [target.id] : [], [`flags.${NS}.hunter_lock`]: lockView(MEM.locks.get(hunter.uuid), tok) }); } catch (e) { console.warn(TAG, "mark flag", e); }
  note({ op: "lock", target: target?.name, bonus });
  return res;
}
async function removeLockAe(tokenUuid, hunterUuid) {
  try {
    const d = await fromUuid(tokenUuid);
    const a = d?.actor ?? null;
    const ids = (a?.effects?.contents ?? []).filter((e) => e.name === "Locked On"
      && (!hunterUuid || [e.flags?.[NS]?.directorAppliedBy?.reactorActorUuid].includes(hunterUuid) || !e.flags?.[NS]?.directorAppliedBy)).map((e) => e.id);
    if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  } catch (e) { console.warn(TAG, "lock remove", e); }
}

async function opLockBonus(row, ctx) {
  let bonus = Math.max(1, Math.floor(Number(row.hunter_value ?? 2)) || 2);
  // Unerring Focus's 20 MP option pays its extra 10 here; short of MP → the usual +2
  const extra = Math.max(0, Math.floor(Number(row.hunter_pay_mp ?? 0)) || 0);
  const me = ctx?.reactorActor ?? null;
  if (extra && ctx?.mode !== "preview") {
    if ((Number(me?.system?.props?.current_mp ?? 0) || 0) >= extra) {
      const S = await se();
      await S.applyEffectRow({ effect_kind: "consume_resource", effect_label: "hn_focus_mp", consume_resource: "mp", consume_amount: String(extra), target_ref: "self" }, ctx);
    } else {
      bonus = 2;
      try { ui.notifications?.info?.(`${me?.name ?? "Hunter"}: not enough MP for Unerring Focus. The lock gives +2.`); } catch { /* no ui */ }
    }
  }
  vars(ctx).lock_bonus = bonus;
  return { ok: true, kind: "hunter", op: "lock_bonus", bonus };
}
async function opLock(row, ctx) {
  if (ctx?.mode === "preview") return skip("lock", "preview");
  const me = ctx?.reactorActor ?? null;
  const toks = await targetsOf(String(row.target_ref ?? "").trim() || "action_targets", ctx);
  if (!me || !toks.length) return skip("lock", "no-target");
  const bonus = Number(vars(ctx).lock_bonus) || 2;
  const res = await markLock(ctx, me, toks, bonus);
  return { ...res, kind: "hunter", op: "lock", bonus };
}
async function opRelock(row, ctx) {
  if (ctx?.mode === "preview") return skip("relock", "preview");
  const me = ctx?.reactorActor ?? null;
  const toks = await targetsOf(String(row.target_ref ?? "").trim(), ctx);
  if (!me || !toks.length) return skip("relock", "no-target");
  const old = MEM.locks.get(worldActorOf(me).uuid);
  const A = await import("./hunter-anim.js");
  const caster = ctx.reactorToken?.uuid ?? A.tokenOf(me);
  if (caster) { try { await A.play({ m: "hn_lockon", foes: [tokUuid(toks[0])] }, { sourceTokenUuid: caster }); } catch { /* look only */ } }
  const res = await markLock(ctx, me, toks, old?.bonus ?? 2, { keepWindow: true });
  return { ...res, kind: "hunter", op: "relock" };
}
/** Count the checks made against a marked creature (creature_finishes_action; onlyToken = the marked creature hearing it). */
export function countLockChecks(trigger, payload, onlyToken = null) {
  if (trigger !== "creature_finishes_action" || !MEM.locks.size || !payload?.actionCanMiss) return 0;
  const targets = payload.targetTokenUuids ?? payload.targets ?? [];
  const hit = new Set(payload.hitTargetTokenUuids ?? payload.hitTargets ?? []);
  let n = 0;
  for (const [hunterUuid, st] of MEM.locks.entries()) {
    if (onlyToken && st.tokenUuid !== onlyToken) continue;
    if (!targets.includes(st.tokenUuid)) continue;
    n += 1;
    if (hit.has(st.tokenUuid)) st.hits += 1; else st.misses += 1;
    mirrorLock(hunterUuid, st);
    note({ op: "count", target: st.name, hits: st.hits, misses: st.misses });
  }
  return n;
}
function opCount(row, ctx) {
  const tok = ctx?.reactorToken ? tokUuid(ctx.reactorToken) : null;
  const n = tok ? countLockChecks("creature_finishes_action", ctx?.payload, tok) : 0;
  return { ok: true, kind: "hunter", op: "count", n };
}
async function opLockEnd(row, ctx) {
  if (ctx?.mode === "preview") return skip("lock_end", "preview");
  const me = ctx?.reactorActor ?? null;
  const hunter = worldActorOf(me);
  const st = hunter ? MEM.locks.get(hunter.uuid) : null;
  if (!st) return skip("lock_end", "no-lock");
  MEM.locks.delete(hunter.uuid);
  const weak = R.lockEndsWeak(st.hits, st.misses);
  await removeLockAe(st.tokenUuid, hunter.uuid);
  try { await me.update({ [`flags.${NS}.subjectMarks.lockon`]: [], [`flags.${NS}.hunter_lock`]: null }); } catch { /* not ours */ }
  let alive = false;
  try { const d = await fromUuid(st.tokenUuid); alive = Number(d?.actor?.system?.props?.current_hp ?? 0) > 0; } catch { alive = false; }
  if (weak && alive) {
    const S = await se();
    seed(ctx, "hn_lock_target", await tokensFromUuids([st.tokenUuid]));
    await S.applyEffectRow({ effect_kind: "apply_ae", effect_label: "hn_lock_weak", ae_template_ref: "Weak", target_ref: "hn_lock_target", ae_duplicate_mode: "replace" }, ctx);
  }
  note({ op: "lock_end", target: st.name, hits: st.hits, misses: st.misses, weak: weak && alive });
  return { ok: true, kind: "hunter", op: "lock_end", weak: weak && alive, hits: st.hits, misses: st.misses };
}

async function opThrow(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return skip("throw", "preview");
  const me = ctx?.reactorActor ?? null;
  const st = stateOf(me);
  const trap = st.stored ? R.trapByKey(st.stored.key) : null;
  if (!me || !trap) return skip("throw", "nothing-stored");
  const known = skillItem(me, trap.name);
  if (!known) return skip("throw", "trap-not-known");
  const toks = await targetsOf(String(row.target_ref ?? "").trim(), ctx);
  if (!toks.length) return skip("throw", "no-targets");
  const { op } = await import("./hunter-store.js");
  const spent = await op(worldActorOf(me), "spend");
  if (!spent?.ok) return { ok: false, kind: "hunter", op: "throw", reason: spent?.reason ?? "store" };
  setPending(me, "throw");
  seed(ctx, "hn_throw_targets", toks.slice(0, st.stored.size));
  const S = await se();
  const res = await S.applyEffectRow({ effect_kind: "free_action", effect_label: "hn_throw_free", action_ref: trap.name, free_of_cost: true,
    target_ref: "hn_throw_targets", source_label: "Throw Trap" }, ctx);
  note({ op: "throw", trap: trap.key, n: Math.min(toks.length, st.stored.size), queued: !!res?.queued });
  return { ...res, kind: "hunter", op: "throw", trap: trap.key };
}

async function preyTokens(me) {
  const prey = stateOf(me).prey;
  if (!prey) return [];
  const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
  const list = d?.dCombat?.combatants?.contents ?? d?.dCombat?.combatants ?? [];
  const toks = [];
  for (const c of [...(Array.isArray(list) ? list : Object.values(list ?? {}))]) {
    const tok = c?.tokenDoc ?? null, a = c?.actorDoc ?? tok?.actor ?? null;
    if (!tok || !a) continue;
    if (R.isPrey(prey, { actorId: a.id, baseActorId: tok.actorId ?? null, name: a.name })) toks.push(tok.object ?? tok);
  }
  if (!toks.length) for (const tok of game.scenes?.active?.tokens?.contents ?? []) {
    const a = tok.actor;
    if (a && R.isPrey(prey, { actorId: a.id, baseActorId: tok.actorId, name: a.name })) toks.push(tok.object ?? tok);
  }
  return toks;
}
async function opTrackStart(row, ctx) {
  if (ctx?.mode === "preview") return skip("track_start", "preview");
  const me = ctx?.reactorActor ?? null;
  const toks = await preyTokens(me);
  vars(ctx).prey_here = toks.length;
  if (!toks.length) return skip("track_start", "prey-not-here");
  seed(ctx, "hunter_prey", toks);
  const res = await applyAe(ctx, "tracked", "hunter_prey", { img: skillItem(me, "Track")?.img ?? null, rounds: "scene" });
  note({ op: "track_start", n: toks.length });
  return { ...res, kind: "hunter", op: "track_start", n: toks.length };
}
async function opPursuitLock(row, ctx) {
  const me = ctx?.reactorActor ?? null;
  const toks = await preyTokens(me);
  if (!me || !toks.length) return skip("pursuit_lock", "prey-not-here");
  const A = await import("./hunter-anim.js");
  const caster = ctx.reactorToken?.uuid ?? A.tokenOf(me);
  if (caster) { try { await A.play({ m: "hn_lockon", foes: [tokUuid(toks[0])] }, { sourceTokenUuid: caster }); } catch { /* look only */ } }
  const res = await markLock(ctx, me, [toks[0]], 2);
  return { ...res, kind: "hunter", op: "pursuit_lock" };
}
async function opPursuitTrap(row, ctx) {
  const me = ctx?.reactorActor ?? null;
  const toks = await preyTokens(me);
  if (!me || !toks.length) return skip("pursuit_trap", "prey-not-here");
  setPending(me, "pursuit");
  seed(ctx, "hunter_prey", [toks[0]]);
  const S = await se();
  const res = await S.applyEffectRow({ effect_kind: "free_action", effect_label: "hn_pursuit_free", action_ref: "Skill", allowed_skill_refs: "tag:trap",
    free_of_cost: true, target_ref: "hunter_prey", source_label: "Relentless Pursuit" }, ctx);
  note({ op: "pursuit_trap", queued: !!res?.queued });
  return { ...res, kind: "hunter", op: "pursuit_trap" };
}
async function opTrackEnd(row, ctx) {
  if (ctx?.mode === "preview") return skip("track_end", "preview");
  const me = ctx?.reactorActor ?? null;
  if (!me) return skip("track_end", "no-reactor");
  const hunter = worldActorOf(me);
  // the marks this Hunter put on the prey go
  for (const tok of game.scenes?.active?.tokens?.contents ?? []) {
    const a = tok.actor;
    const ids = (a?.effects?.contents ?? []).filter((e) => e.name === "Tracked" && [hunter.uuid, me.uuid].includes(e.flags?.[NS]?.directorAppliedBy?.reactorActorUuid)).map((e) => e.id);
    if (ids.length) { try { await a.deleteEmbeddedDocuments("ActiveEffect", ids); } catch (e) { console.warn(TAG, "tracked remove", e); } }
  }
  const { op } = await import("./hunter-store.js");
  const res = await op(hunter, "untrack", { why: String(row.hunter_value ?? "attacked") });
  note({ op: "track_end", why: row.hunter_value ?? "attacked", ok: !!res?.ok });
  return { ok: true, kind: "hunter", op: "track_end" };
}

const OPS = {
  pre: opPre, anim: opAnim, split: opSplit, lose_action: opLoseAction, ae: opAe,
  lock_bonus: opLockBonus, lock: opLock, relock: opRelock, lock_end: opLockEnd, count: opCount,
  throw: opThrow,
  track_start: opTrackStart, pursuit_lock: opPursuitLock, pursuit_trap: opPursuitTrap, track_end: opTrackEnd,
  noop: async () => ({ ok: true, kind: "hunter", op: "noop", applied: [] }),
};
export async function run(row, ctx) {
  const op = String(row?.hunter_op ?? "").trim().toLowerCase();
  const fn = OPS[op];
  if (!fn) { console.warn(TAG, `unknown hunter_op "${op}"`); return { ok: false, kind: "hunter", reason: "unknown-op" }; }
  try { return await fn(row, ctx); }
  catch (e) { console.warn(TAG, op, e); return { ok: false, kind: "hunter", op, reason: "threw" }; }
}
