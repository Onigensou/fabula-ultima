/**
 * Gourmet — battle Cooking: the four effect kinds the Cooking skill's chain uses (wired in skill-effects.js).
 * ---------------------------------------------------------------------------
 *   gourmet_kitchen  (pre_activate CAPTURE) opens the Kitchen on the cook's client, stores the plan in chain vars:
 *                    ck_mode 1 serve / 2 strike / 3 strike with Knife and Fork, ck_n servings, ck_ip, ck_mp,
 *                    ck_plan (JSON string). Cancel = back to the Action Menu.
 *   gourmet_pay      (RESOLVE) the GM re-checks the plan against the live Pantry (planCook), takes the
 *                    ingredients, writes new Cookbook pairs + Pick tastes + All You Can Eat. Stores the cooked
 *                    effects as ck_cooked (JSON) for the rows after it. A plan that no longer fits = abort.
 *   gourmet_serve    (RESOLVE) the dish's effects on the served creatures (target_ref, normally ck_tgt).
 *   gourmet_dish     (free-attack on-hit rider) the dish's effects on each creature the Strike hit.
 * The effects run as ordinary rows (apply_ae / remove_ae / grant / deal_damage / remove_scene_spells) through
 * applyEffectByLabel with a runtime table, so immunities, affinities, ticks, VFX and the log all work as usual.
 */
import * as R from "./gourmet-rules.js";
import { skillsOf, stateOf, levelOf, op as storeOp, SKILL_NAMES, skillItem } from "./gourmet-store.js";

import { matsOf } from "./gourmet-mats.js";
const TAG = "[FU Gourmet]";
const Cap = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);

/** Status templates (hub containers, by name). The three "next turn" bans reuse the existing statuses. */
export const TEMPLATE = Object.freeze({
  marinate: (type) => `Marinated (${Cap(type)})`,
  season: (type) => `Seasoned (${Cap(type)})`,
  resist: (type) => `Resist (${Cap(type)})`,
  noGuard: "Stagger", noSpell: "Silence", noSkill: "Paralyzed", taunt: "Provoked",
  attr: { dex: "Swift", ins: "Awake", mig: "Strong", wlp: "Focus" },
});
const UNTIL_MY_NEXT_TURN_END = { ae_lifetime_mode: "applier_turn_end", ae_duration_rounds: "2" };
const THEIR_NEXT_TURN = { ae_lifetime_mode: "target_turn_end", ae_duration_rounds: "1" };

const SE = () => import("../battle-director/skill-effects.js");

const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const sceneKeyOf = (ctx) => String(ctx?.dCombat?.combatId ?? ctx?.director?.dCombat?.combatId ?? game.combat?.id ?? canvas?.scene?.id ?? "scene");
const inConflict = (ctx) => !!(ctx?.dCombat ?? ctx?.director?.dCombat ?? game.combat?.started);
const resOf = (actor, key) => Number(actor?.system?.props?.[key] ?? 0) || 0;

/** What the Kitchen needs to draw (JSON-safe). */
export function kitchenSpec(actor, { conflict = true, sceneKey = null } = {}) {
  return {
    title: "Kitchen", actorName: actor?.name ?? "", actorImg: actor?.img ?? "", actorUuid: actor?.uuid ?? null,
    state: stateOf(actor), skills: skillsOf(actor), lv: levelOf(actor), conflict,
    ip: resOf(actor, "current_ip"), mp: resOf(actor, "current_mp"), sceneKey,
    mats: matsOf(actor),   // r7: this character's bag materials
    icons: { cooking: skillItem(actor, "cooking")?.img ?? "", ayce: skillItem(actor, "ayce")?.img ?? "", specialty: skillItem(actor, "specialty")?.img ?? "" },
  };
}

/** A computer-made plan (sims / no human): the first legal 2-ingredient serve that knows a healing pair, else any 2. */
export function autoPlan(spec) {
  // Test seam (runner checks): a fixed plan instead of the computer's choice.
  const forced = globalThis.__FU_GOURMET_TEST_PLAN;
  if (forced) return JSON.parse(JSON.stringify(forced));
  const st = R.normalize(spec.state);
  const have = R.TASTES.filter((t) => st.pantry[t] > 0);
  const tries = [];
  for (const a of have) for (const b of have) if (R.TASTES.indexOf(a) <= R.TASTES.indexOf(b) && (a !== b || st.pantry[a] > 1)) tries.push([a, b]);
  const score = (c) => { const e = st.book[R.pairKey(c[0], c[1])]; return e ? (e.roll === 3 || e.roll === 4 ? 3 : 1) : 0; };
  tries.sort((x, y) => score(y) - score(x));
  for (const counter of tries) {
    const p = R.planCook({ state: st, counter, skills: spec.skills, lv: spec.lv, conflict: spec.conflict, mode: "serve", sceneKey: spec.sceneKey, ip: spec.ip, mp: spec.mp });
    if (p.ok && !p.unknown.length) return { mode: "serve", counter, season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: [], name: R.autoName(counter), icon: "", dishId: null };
  }
  return null;
}

async function askKitchen(spec, ctx) {
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk(ctx)) return autoPlan(spec);
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.GOURMET_KITCHEN, onTimeoutValue: null, spec,
    });
  }
  const { openCookingMenu } = await import("./gourmet-menu.js");
  // No player to route to (the GM cooks for an NPC or an offline cook): the Cooking menu on the GM desk; a Free
  // cooking from it opens the Kitchen, which the players watch.
  return await openCookingMenu({ spec, mirror: true });
}

/** Who a Serve dish can go to, for the Cooking menu's own ally step (same pool as ck_tgt: the combat's allies). */
async function servePool(ctx, actor) {
  try {
    // The Director's own pool (it runs its own combat, not game.combat): ck_tgt's row as "all", resolved on a scratch ctx.
    const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
    const scratch = Object.create(ctx);
    scratch.resolvedTargets = new Map();
    scratch.payload = { ...(ctx.payload ?? {}), _capturedTargets: {} };
    const r = await resolveTargetRef({ candidate_source: "combat", category: "ally", mode: "all", auto_target: "skip", exclude_defeated: true, allow_empty: true }, scratch);
    const out = [], seen = new Set();
    for (const tk of r?.tokens ?? []) {
      const t = tk?.document ?? tk;
      if (!t?.actor || !t.uuid || seen.has(t.uuid)) continue;
      seen.add(t.uuid);
      out.push({ uuid: t.uuid, name: t.name ?? t.actor.name, img: t.actor.img ?? t.texture?.src ?? "", hp: resOf(t.actor, "current_hp"), max: resOf(t.actor, "max_hp") });
    }
    const me = out.findIndex((u) => fromUuidSync(u.uuid)?.actor?.id === actor.id);   // the cook first
    if (me > 0) out.unshift(out.splice(me, 1)[0]);
    return out;
  } catch (e) { console.warn(TAG, "serve pool failed; the skill's own picker will ask", e); return []; }
}

// ── gourmet_kitchen ──────────────────────────────────────────────────────
export async function runKitchen(row, ctx) {
  const v = vars(ctx);
  if (v.ck_plan) return { ok: true, kind: "gourmet_kitchen", applied: [], reused: true };
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "gourmet_kitchen", reason: "no-actor", abort: true };
  const spec = kitchenSpec(actor, { conflict: inConflict(ctx), sceneKey: sceneKeyOf(ctx) });
  if (spec.conflict) spec.allies = await servePool(ctx, actor);
  const plan = await askKitchen(spec, ctx);
  if (!plan || !Array.isArray(plan.counter)) {
    for (const k of ["ck_plan", "ck_mode", "ck_n", "ck_ip", "ck_mp", "card_targets", "card_title", "card_img"]) delete v[k];
    return { ok: true, kind: "gourmet_kitchen", applied: [], reason: "cancelled", abort: true };
  }
  const check = R.planCook({ ...planArgs(plan, spec), state: stateAfter(spec.state, plan) });
  if (!check.ok) {
    ui.notifications?.warn(check.errors[0] ?? "That dish can't be cooked.");
    return { ok: true, kind: "gourmet_kitchen", applied: [], reason: "invalid", abort: true };
  }
  // A Serve dish from the Cooking menu already picked who eats it: hand those to ck_tgt (replayed, no second picker).
  // (one eater: more allies are Made with Love's card reaction, 2026-12-17-gourmet-made-with-love)
  const picked = check.mode === "serve" && Array.isArray(plan.targets) ? plan.targets.filter((u) => (spec.allies ?? []).some((a) => a.uuid === u)).slice(0, 1) : null;
  if (picked?.length) {
    if (!ctx.payload._capturedTargets) ctx.payload._capturedTargets = {};
    ctx.payload._capturedTargets.ck_tgt = picked;
  }
  // The action card names the dish and, on a Serve, who eats it (the skill itself targets the cook).
  v.card_title = String(plan.name || "Cooking");
  if (plan.icon) v.card_img = String(plan.icon); else delete v.card_img;
  if (check.mode === "serve") v.card_targets = "@ck_tgt"; else delete v.card_targets;
  v.ck_plan = JSON.stringify(plan);
  v.ck_mode = check.mode === "serve" ? 1 : check.knife ? 3 : 2;
  v.ck_n = 1;
  v.ck_ip = check.cost.ip;
  v.ck_mp = check.cost.mp;
  console.log(TAG, `${actor.name} plans ${plan.name} (${check.mode}, ${plan.counter.join("+")})`);
  return { ok: true, kind: "gourmet_kitchen", applied: [], value: v.ck_mode };
}

/** The Pantry/Cookbook as they will be once the plan's Pick tastes and new pairs are written. */
function stateAfter(raw, plan) {
  let st = R.normalize(raw);
  for (const t of plan.pickTo ?? []) st = R.setPick(st, t).state;
  for (const l of plan.learned ?? []) { const r = R.learnPair(st, l.key, l.roll, l.pick); if (r.ok) st = r.state; }
  return st;
}
function planArgs(plan, spec) {
  return {
    counter: plan.counter, src: plan.src, season: plan.season, order: plan.order, off: plan.off, spec: plan.spec, specOn: plan.specOn,
    skills: spec.skills, lv: spec.lv, conflict: spec.conflict, mode: plan.mode, knife: plan.knife, extra: plan.extra,
    ip: spec.ip, mp: spec.mp, sceneKey: spec.sceneKey,
  };
}

// ── gourmet_pay ──────────────────────────────────────────────────────────
export async function runPay(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.ck_plan);
  const actor = ctx.reactorActor;
  if (!plan || !actor) return { ok: false, kind: "gourmet_pay", reason: "no-plan", abort: true };
  if (v.ck_cooked) return { ok: true, kind: "gourmet_pay", applied: [], reused: true };
  // Runs BEFORE the IP / MP rows (ck_ip, ck_mp), so a dish that no longer fits costs nothing.
  const spec = kitchenSpec(actor, { conflict: inConflict(ctx), sceneKey: sceneKeyOf(ctx) });
  const res = await storeOp(actor, "cook", { plan, lv: spec.lv, conflict: spec.conflict, sceneKey: spec.sceneKey, ip: spec.ip, mp: spec.mp });
  if (!res?.ok) {
    ui.notifications?.warn(`Cooking failed: ${res?.reason ?? "the Pantry changed"}.`);
    return { ok: false, kind: "gourmet_pay", reason: res?.reason ?? "cook-failed", abort: true };
  }
  v.ck_cooked = JSON.stringify({ name: plan.name, icon: plan.icon, specs: res.specs, lv: spec.lv });
  return { ok: true, kind: "gourmet_pay", applied: [], cooked: res.specs.length };
}

// ── effects → rows ───────────────────────────────────────────────────────
/** One effect spec → runtime rows (all aimed at "action_targets", which the caller fills). */
export function rowsFor(spec, i) {
  const L = `ckx${i}`;
  const T = "action_targets";
  switch (spec?.kind) {
    case "cure": return [{ effect_label: L, effect_kind: "remove_ae", ae_template_ref: spec.statuses.join(","), target_ref: T }];
    case "cureOne": return [{ effect_label: L, effect_kind: "remove_ae", ae_template_ref: spec.statuses.join(","), count: "1", target_ref: T }];
    case "inflict": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: spec.status, target_ref: T }];
    case "hp": case "mp": return [{ effect_label: L, effect_kind: "grant", grant_resource: spec.kind, grant_amount: String(spec.amount), target_ref: T }];
    case "hpmp": return [
      { effect_label: L, effect_kind: "grant", grant_resource: "hp", grant_amount: String(spec.amount), target_ref: T },
      { effect_label: `${L}b`, effect_kind: "grant", grant_resource: "mp", grant_amount: String(spec.amount), target_ref: T },
    ];
    case "damage": return [{ effect_label: L, effect_kind: "deal_damage", damage_amount: String(spec.amount), damage_element: spec.type, damage_cause: "damage", target_ref: T }];
    case "marinate": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE.marinate(spec.type), ...UNTIL_MY_NEXT_TURN_END, target_ref: T }];
    case "resist": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE.resist(spec.type), ...UNTIL_MY_NEXT_TURN_END, target_ref: T }];
    case "attr": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE.attr[spec.attr], ...UNTIL_MY_NEXT_TURN_END, target_ref: T }];
    case "season": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE.season(spec.type), ...THEIR_NEXT_TURN, target_ref: T }];
    case "noGuard": case "noSpell": case "noSkill":
      return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE[spec.kind], ...THEIR_NEXT_TURN, target_ref: T }];
    case "taunt": return [{ effect_label: L, effect_kind: "apply_ae", ae_template_ref: TEMPLATE.taunt, ...THEIR_NEXT_TURN, target_ref: T }];
    case "dispelScene": return [{ effect_label: L, effect_kind: "remove_scene_spells", target_ref: T }];
  }
  return [];
}

/** Run the cooked effects on these token uuids. */
export async function applyCooked(cooked, tokenUuids, ctx) {
  const uuids = (tokenUuids ?? []).filter(Boolean);
  if (!cooked?.specs?.length || !uuids.length) return [];
  const table = {};
  const labels = [];
  cooked.specs.forEach((s, i) => { for (const r of rowsFor(s, i)) { table[r.effect_label] = r; labels.push(r.effect_label); } });
  const { applyEffectByLabel } = await SE();
  const actor = ctx.reactorActor;
  const skill = skillItem(actor, "cooking") ?? ctx.skill ?? null;
  const dCombat = ctx.dCombat ?? ctx.director?.dCombat ?? null;
  const out = [];
  for (const label of labels) {
    try {
      const res = await applyEffectByLabel(label, {
        director: ctx.director ?? null, dCombat, reactorActor: actor, reactorToken: ctx.reactorToken ?? null, skill,
        payload: { _chainVars: { ...(ctx.payload?._chainVars ?? {}) } }, runtimeEffectTable: table, effect_table: table,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel: cooked.name || SKILL_NAMES.cooking, sourceUuid: skill?.uuid ?? null,
        remotePrompt: ctx.remotePrompt ?? null,
      });
      out.push({ label, ok: !!res?.ok });
    } catch (e) { console.warn(TAG, `effect ${label} threw`, e); out.push({ label, ok: false }); }
  }
  return out;
}

async function tokenUuidsOf(row, ctx) {
  const ref = String(row.target_ref ?? "").trim();
  if (!ref) return [];
  if (ref === "hit_action_targets") return [...(ctx.hitActionTargetUuids ?? ctx.payload?.hitTargets ?? [])];
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const r = await resolveTargetRef(ref, ctx);
  return (r?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean);
}

// ── gourmet_serve / gourmet_dish ─────────────────────────────────────────
export async function runServe(row, ctx) {
  const cooked = parse(vars(ctx).ck_cooked);
  if (!cooked) return { ok: false, kind: "gourmet_serve", reason: "not-cooked" };
  const uuids = await tokenUuidsOf(row, ctx);
  const applied = await applyCooked(cooked, uuids, ctx);
  return { ok: true, kind: "gourmet_serve", applied };
}
export async function runDish(row, ctx) {
  const cooked = parse(vars(ctx).ck_cooked);
  if (!cooked) return { ok: false, kind: "gourmet_dish", reason: "not-cooked" };
  const uuids = await tokenUuidsOf({ target_ref: row.target_ref || "hit_action_targets" }, ctx);
  const applied = await applyCooked(cooked, uuids, ctx);
  return { ok: true, kind: "gourmet_dish", applied };
}

// ── gourmet_anim ─────────────────────────────────────────────────────────
// (RESOLVE, after gourmet_pay) The approved Gourmet move for this plan (tools/move-engine/moves/gourmet, mockup r3):
// serve / love / ayce / spec play here on the served creatures (target_ref, normally ck_tgt), and the dish effects land
// at its gate (the rows after it). A Strike plays its cooking half here (target: the cook) and leaves the hit half to the
// free attack (ck_strike / ck_knife free_anim_ref "self#{ck_anim_hit}" — the attack's own outcome picks splat or miss).
// The take rides the play_animation variant as JSON: { k, t: tastes, d: dish icon, f: [effect families], h: 1 = Dark House, n }.
const FAM = (k) => (k === "hp" ? [0] : k === "mp" ? [1] : k === "hpmp" ? [0, 1] : k === "cure" || k === "cureOne" ? [3] : [2]);
export function animTake(plan, cooked) {
  const specs = cooked?.specs ?? [];
  const f = [...new Set(specs.flatMap((s) => FAM(s?.kind)))].slice(0, 2);
  const n = (plan?.counter ?? []).length;
  const k = plan?.spec ? "spec" : plan?.mode !== "serve" ? (plan?.knife ? "knife" : "strike") : n === 4 ? "ayce" : (Number(plan?.extra) || 0) > 0 ? "love" : "serve";
  return { k, t: [...(plan?.counter ?? [])], d: String(plan?.icon ?? ""), f: f.length ? f : [2], h: cooked?.house === "dark" ? 1 : 0, n: 1 + (Number(plan?.extra) || 0) };
}
export async function runAnim(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.ck_plan), cooked = parse(v.ck_cooked);
  if (!plan || !cooked) return { ok: true, kind: "gourmet_anim", skipped: true, reason: "not-cooked" };
  const take = animTake(plan, { ...cooked, house: stateOf(ctx.reactorActor)?.house?.type ?? null });
  const strike = take.k === "strike" || take.k === "knife";
  // the free attack's half (read by its free_anim_ref)
  if (strike) v.ck_anim_hit = JSON.stringify(take);
  const skill = skillItem(ctx.reactorActor, "cooking") ?? ctx.skill ?? null;
  if (!skill?.system?.props?.animation_script) return { ok: true, kind: "gourmet_anim", skipped: true, reason: "no-script" };
  const play = { ...take, k: strike ? take.k + "_cook" : take.k };
  const uuids = strike ? [] : await tokenUuidsOf(row, ctx);
  const table = { ck_animx: { effect_label: "ck_animx", effect_kind: "play_animation", action_ref: `${skill.uuid}#${JSON.stringify(play)}`, target_ref: "action_targets" } };
  const { applyEffectByLabel } = await SE();
  const inner = {
    director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null, reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill,
    payload: { _chainVars: { ...v } }, runtimeEffectTable: table, effect_table: table, actionTargetUuids: uuids, hitActionTargetUuids: uuids,
    sourceLabel: SKILL_NAMES.cooking, sourceUuid: skill.uuid, menuPicks: ctx.menuPicks ?? null,
  };
  try {
    const res = await applyEffectByLabel("ck_animx", inner);
    // the chain's caller waits for the whole cinematic (play_animation returned at the gate)
    if (inner.pendingAnimations?.length) { if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = []; ctx.pendingAnimations.push(...inner.pendingAnimations); }
    return { ok: true, kind: "gourmet_anim", take: play.k, played: !!res?.played };
  } catch (e) { console.warn(TAG, "animation threw (the dish still lands)", e); return { ok: true, kind: "gourmet_anim", played: false }; }
}
