/**
 * Tailor (custom class) — Battle Director effect kinds + the Model link. Lazy-imported by skill-effects.js.
 * Plan: class-design/tailor (approved 2026-12-18). No class HUD in battle: everything is BD rows, reaction prompts,
 * menus and status chips.
 *
 *   tailor_model        Taking Measurement: the picked ally becomes your Model (link AEs on both, old link dropped)
 *   tailor_mark         (Model / Tailor AE row, creature_lose_resource) the enemy that just damaged you becomes Measured
 *   tailor_thread_pay   Shared Attribution: 1 IP for the Life Thread (the Tailor's, the Model's when the Tailor has none)
 *   life_thread         card mutation (card-mutations.js) — no-op here
 *   tailor_bond_pay     Our Bond Is Unbreakable: after the Model's item, give back the IP the Tailor picked to pay
 *   tailor_spindle      Extra Spindle: menu of your Spell effects → copies on the Model (10 MP each, ≤ 2)
 *   tailor_spindle_copy one option of that menu
 *   tailor_downsize     Down to Size: menu of Attributes (1 or 2 → 20 / 40 MP) on one creature, d6 floor
 *   tailor_downsize_pick one option of that menu
 *   tailor_noop         a "Not now" option
 */
import * as R from "./tailor-rules.js";

const NS = R.MOD;
const TAG = "[fu-tailor]";
const SE = () => import("../battle-director/skill-effects.js");
const done = (kind, extra = {}) => ({ ok: true, kind, applied: [], ...extra });
const sync = (u) => { if (!u) return null; try { return fromUuidSync(u) ?? null; } catch { return null; } };
const tokenOf = (a) => a?.token ?? a?.getActiveTokens?.()?.[0]?.document ?? null;
const rowT = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Granblue%20Fantasy/50px-Ability_Croquis_d%27Ete.png";

/** The bond aura ripples on both rings, every client (tailor-bond-aura.js); never blocks the rules. */
function bondPulse(tailor) { import("./tailor-bond-aura.js").then((A) => A.bondPulse(tailor?.uuid)).catch((e) => console.warn(TAG, "bond pulse", e)); }

/** Play a Tailor take if the anim port is loaded (scripts/tailor/tailor-anims.js); never blocks the rules. */
export function cue(plan, sourceToken) {
  const u = (t) => t?.uuid ?? t?.document?.uuid ?? t ?? null;
  const p = {}; for (const [k, v] of Object.entries(plan ?? {})) p[k] = (v && typeof v === "object" && !Array.isArray(v)) ? u(v) : v;
  return import("./tailor-anim.js").then((A) => A.play(p, { sourceTokenUuid: u(sourceToken) }))
    .catch((e) => { console.warn(TAG, `anim ${plan?.m}`, e); return { ok: false }; });
}

async function runRows(rows, labels, uuids, ctx, { sourceLabel = "Tailor" } = {}) {
  const table = {};
  for (const r of rows) table[r.effect_label] = r;
  const { applyEffectByLabel } = await SE();
  const out = [];
  for (const label of labels) {
    try {
      const res = await applyEffectByLabel(label, {
        director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null,
        reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill: ctx.skill ?? null,
        payload: { ...(ctx.payload ?? {}), _chainVars: { ...(ctx.payload?._chainVars ?? {}) } },
        runtimeEffectTable: table, effect_table: table,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: ctx.skill?.uuid ?? null,
        remotePrompt: ctx.remotePrompt ?? null, menuPicks: ctx.menuPicks ?? null,
      });
      out.push({ label, ok: !!res?.ok, res });
    } catch (e) { console.warn(TAG, `row ${label} threw`, e); out.push({ label, ok: false }); }
  }
  return out;
}

// ─────────────────────────────────────────── the Model link
// Rows both link AEs carry (the Tailor's and the Model's): the mark, the rider, and (Model only) Looking Fabulous!.
const LINK_ROWS = [
  { reaction_effect_ref: "tl_mark", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_source: "self",
    reaction_damage_source: "enemy", reaction_resource_filter: "hp", reaction_cause_filter: "damage" },
  { reaction_effect_ref: "tl_rider", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self",
    condition_formula: "DAMAGE_IS_HP == 1 && TAILOR_RIDER > 0 && (ACTION_IS_ATTACK == 1 || ACTION_IS_SPELL == 1)" },
  { reaction_effect_ref: "tl_rider_cue", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_source: "enemy",
    reaction_resource_filter: "hp", reaction_cause_filter: "damage" },
];
const LINK_EFFECTS = [
  { effect_label: "tl_mark", effect_kind: "tailor_mark" },
  { effect_label: "tl_rider", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: "TAILOR_RIDER" },
  { effect_label: "tl_rider_cue", effect_kind: "tailor_rider_cue" },
];
const FAB_ROW = { effect_label: "tl_fab", effect_kind: "check_buff", check_buff_action: "persuade,intimidation,dancing,appearance", check_buff_amount: "TAILOR_FAB" };

function linkTpl(kind, tailor, model) {
  const isModel = kind === "model";
  const other = isModel ? tailor : model;
  return {
    name: isModel ? R.NAMES.model : R.NAMES.tailor, img: ICON, transfer: false, disabled: false, changes: [], statuses: [],
    system: { tags: [] },
    description: isModel
      ? `<p>${tailor.name}'s <strong>Model</strong>. You share their extra damage on the <strong>Measured</strong> foe, their Life Threads and Our Bond's IP.</p>`
      : `<p>Your Model: <strong>${model.name}</strong>. The last enemy that damages either of you is <strong>Measured</strong>.</p>`,
    flags: { [NS]: {
      category: "buff", directorPermanent: true, crossScene: true, uncleansable: true,
      tailorModel: isModel ? { tailorUuid: tailor.uuid } : { modelUuid: model.uuid },
      reactionConfig: linkReactionConfig(isModel),
    } },
    _otherName: other.name,
  };
}

/** The link AE's reaction config (used by setModel and by migrations that refresh live links). */
export function linkReactionConfig(isModel) {
  return { reaction_config_table: rowT(LINK_ROWS), effect_table: rowT(isModel ? [...LINK_EFFECTS, FAB_ROW] : LINK_EFFECTS) };
}

async function deleteAes(actor, pred) {
  const ids = (actor?.effects?.contents ?? []).filter(pred).map((e) => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids).catch((e) => console.warn(TAG, "delete AEs", e));
  return ids.length;
}

/** Drop this Tailor's link (both AEs + the actor flag). */
export async function clearModel(tailor) {
  const model = R.modelOf(tailor);
  await deleteAes(tailor, (e) => e.name === R.NAMES.tailor && e.flags?.[NS]?.tailorModel);
  if (model) await deleteAes(model, (e) => e.name === R.NAMES.model && e.flags?.[NS]?.tailorModel?.tailorUuid === tailor.uuid);
  if (tailor?.flags?.[NS]?.tailor) await tailor.unsetFlag(NS, "tailor").catch(() => {});
  return model;
}

/** Make `model` the Tailor's Model. Another Tailor's link on the same ally stays (each Tailor has one Model). */
export async function setModel(tailor, model) {
  if (!tailor || !model || tailor.uuid === model.uuid) return { ok: false, reason: "bad-pick" };
  if (!R.isModelPick(model)) { console.warn(TAG, `${model.name} can't be a Model (Player Characters only)`); return { ok: false, reason: "not-pc" }; }
  const old = R.modelOf(tailor);
  if (old?.uuid === model.uuid) return { ok: true, same: true };
  await clearModel(tailor);
  const mt = linkTpl("model", tailor, model), tt = linkTpl("tailor", tailor, model);
  delete mt._otherName; delete tt._otherName;
  await model.createEmbeddedDocuments("ActiveEffect", [mt]);
  await tailor.createEmbeddedDocuments("ActiveEffect", [tt]);
  await tailor.setFlag(NS, "tailor", { modelUuid: model.uuid, at: Date.now() });
  console.log(TAG, `${tailor.name} takes ${model.name}'s measurements${old ? ` (was ${old.name})` : ""}`);
  Hooks.callAll("fuTailorModel", { tailorUuid: tailor.uuid, modelUuid: model.uuid, oldUuid: old?.uuid ?? null });
  return { ok: true, old: old?.name ?? null };
}

export async function runModel(row, ctx) {
  const t = ctx.reactorActor;
  const tok = (ctx.actionTargetUuids ?? ctx.hitActionTargetUuids ?? [])[0];
  const m = tok ? (sync(tok)?.actor ?? sync(tok)) : null;
  if (!t || !m) return done("tailor_model", { reason: "no-target" });
  const r = await setModel(t, m);
  return done("tailor_model", { model: m.name, ...r });
}

// ─────────────────────────────────────────── Measured
const MARK_FLAGS = (tailor, tok) => ({
  category: "debuff", uncleansable: true, conflictScoped: true, lifetimeMode: "persistent_counter",
  tailorMark: { tailorUuid: tailor.uuid },
  directorAppliedBy: { reactorActorUuid: tailor.uuid, reactorTokenUuid: tok?.uuid ?? null, effectLabel: "tl_mark", lifetimeMode: "persistent_counter",
    skillUuid: R.skillItem(tailor, R.SKILLS.measure)?.uuid ?? null },
});
function combatActors(ctx) {
  const list = (ctx?.director?.dCombat?.combatants ?? []).map((c) => c?.actorDoc).filter(Boolean);
  if (list.length) return list;
  return (canvas?.tokens?.placeables ?? []).map((t) => t.actor).filter(Boolean);
}
/** Move this Tailor's Measured mark onto `foe` (one per Tailor on the field). */
export async function markFoe(tailor, foe, ctx = null) {
  if (!tailor || !foe) return false;
  if (R.measuredBy(foe, tailor)) return false;
  for (const a of combatActors(ctx)) if (a.uuid !== foe.uuid) await deleteAes(a, (e) => e.name === R.NAMES.measured && e.flags?.[NS]?.tailorMark?.tailorUuid === tailor.uuid);
  const p = R.riderParts(tailor);
  await foe.createEmbeddedDocuments("ActiveEffect", [{
    name: R.NAMES.measured, img: ICON, transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["mark"] },
    description: `<p>Measured by <strong>${tailor.name}</strong>: ${tailor.name} and their Model deal <strong>+${p.total}</strong> extra damage to it with Attacks and Spells.</p>`,
    flags: { [NS]: MARK_FLAGS(tailor, tokenOf(tailor)) },
  }]);
  return true;
}
export async function runMark(row, ctx) {
  const me = ctx.reactorActor, p = ctx.payload ?? {};
  const t = R.linkedTailor(me);
  const atkUuid = p.causeActorUuid ?? null;
  const atk = sync(atkUuid);
  if (!t || !atk || atk.uuid === t.uuid || atk.uuid === R.modelOf(t)?.uuid) return done("tailor_mark", { reason: "no-attacker" });
  if (!R.hostileTo(atk.uuid, me.uuid)) return done("tailor_mark", { reason: "not-enemy" });
  const moved = await markFoe(t, atk, ctx);
  if (moved) cue({ m: "tl_mark", model: me.uuid === t.uuid ? undefined : tokenOf(me), foe: tokenOf(atk) }, tokenOf(t));
  return done("tailor_mark", { foe: atk.name, moved });
}

// ─────────────────────────────────────────── Shared Attribution: pay the Life Thread
export async function runThreadPay(row, ctx) {
  const t = ctx.reactorActor, m = R.modelOf(t);
  if (!t || !m) return { ok: false, kind: "tailor_thread_pay", abort: true, applied: [] };
  const ip = (a) => Number(a?.system?.props?.current_ip) || 0;
  const can = [t, m].filter((a) => ip(a) >= 1);
  if (!can.length) { ui.notifications?.warn?.("Life Thread: no IP left"); return { ok: false, kind: "tailor_thread_pay", abort: true, applied: [] }; }
  const before = ip(t) + ip(m), t0 = ip(t);
  let payer = can[0];
  if (can.length === 2) {
    await runRows([
      { effect_label: "lt_who", effect_kind: "open_action_menu", menu_title: "Life Thread", menu_subtitle: "Who spends 1 Inventory Point?",
        menu_pick_count: "1", menu_option_refs: "lt_t, lt_m", menu_option_labels: `${t.name} (${ip(t)} IP)|${m.name} (${ip(m)} IP)` },
      { effect_label: "lt_t", effect_kind: "tailor_thread_payer", menu_label: t.name, tl_payer: t.uuid },
      { effect_label: "lt_m", effect_kind: "tailor_thread_payer", menu_label: m.name, tl_payer: m.uuid },
    ], ["lt_who"], [], ctx, { sourceLabel: "Shared Attribution" });
    if (ip(t) + ip(m) >= before) return { ok: false, kind: "tailor_thread_pay", abort: true, applied: [], reason: "no-payer" };
    payer = ip(t) < t0 ? t : m;
  } else {
    await payer.update({ "system.props.current_ip": ip(payer) - 1 });
  }
  cue({ m: "tl_thread", model: tokenOf(m), foe: ctx.payload?.attackerTokenUuid ?? undefined }, tokenOf(t));
  bondPulse(t);
  return done("tailor_thread_pay", { payer: payer.name });
}

// ─────────────────────────────────────────── Our Bond Is Unbreakable: the Tailor pays some of the Model's item IP
export async function runBondPay(row, ctx) {
  const t = ctx.reactorActor, m = R.modelOf(t);
  const user = sync(ctx.payload?.subjectActorUuid ?? ctx.payload?.sourceActorUuid);
  if (!t || !m || !user || user.uuid !== m.uuid) return done("tailor_bond_pay", { reason: "not-model" });
  const want = Math.max(0, Math.trunc(Number(ctx.payload?._chainVars?.tl_bond ?? 0) || 0));
  const cap = R.slOf(t, R.SKILLS.bond) + 1;
  const spent = Math.max(0, Number(ctx.payload?.effectiveCostIp ?? ctx.payload?.costIp ?? 0) || 0);
  const ipOf = (a) => Number(a?.system?.props?.current_ip) || 0;
  const maxOf = (a) => Number(a?.system?.props?.max_ip) || 99;
  const n = Math.min(want, cap, spent, ipOf(t), Math.max(0, maxOf(m) - ipOf(m)));
  if (n <= 0) return done("tailor_bond_pay", { paid: 0 });
  await t.update({ "system.props.current_ip": ipOf(t) - n });
  await m.update({ "system.props.current_ip": ipOf(m) + n });
  bondPulse(t);
  await cue({ m: "tl_bondpay", model: tokenOf(m) }, tokenOf(t));
  return done("tailor_bond_pay", { paid: n });
}

// ─────────────────────────────────────────── Extra Spindle
async function spellOrigin(eff) {
  const su = eff?.flags?.[NS]?.directorAppliedBy?.skillUuid;
  if (!su) return false;
  const sk = await fromUuid(su).catch(() => null);
  return String(sk?.system?.props?.skill_type ?? "").trim().toLowerCase() === "spell";
}
export async function spindleCandidates(tailor) {
  const out = [];
  for (const e of tailor?.effects?.contents ?? []) {
    if (e.disabled || e.flags?.[NS]?.tailorModel || e.flags?.[NS]?.spindleOf) continue;
    if (await spellOrigin(e)) out.push(e);
  }
  return out;
}
export async function runSpindle(row, ctx) {
  const t = ctx.reactorActor, m = R.modelOf(t);
  if (!t || !m) { ui.notifications?.warn?.("Extra Spindle: you have no Model"); return done("tailor_spindle", { reason: "no-model" }); }
  const mp = Number(t.system?.props?.current_mp) || 0;
  const have = new Set((m.effects?.contents ?? []).map((e) => e.flags?.[NS]?.spindleOf).filter(Boolean));
  const list = (await spindleCandidates(t)).filter((e) => !have.has(e.uuid));
  const can = Math.min(2, Math.floor(mp / 10), list.length);
  if (!can) { ui.notifications?.info?.(list.length ? "Extra Spindle: not enough MP (10 MP per effect)" : "Extra Spindle: no Spell effect on you to copy"); return done("tailor_spindle", { reason: "nothing" }); }
  const refs = list.map((e, i) => `sp_pick_${i}`);
  await runRows([
    { effect_label: "sp_ask", effect_kind: "open_action_menu", menu_title: "Extra Spindle", menu_subtitle: `Copy onto ${m.name} · 10 MP each (up to ${can})`,
      menu_pick_count: String(can), menu_option_refs: [...refs, "sp_no"].join(", "),
      menu_option_labels: [...list.map((e) => e.name), "Not now"].join("|") },
    ...list.map((e, i) => ({ effect_label: refs[i], effect_kind: "tailor_spindle_copy", menu_label: e.name, tl_ae: e.uuid })),
    { effect_label: "sp_no", effect_kind: "tailor_noop", menu_label: "Not now" },
  ], ["sp_ask"], [], ctx, { sourceLabel: "Extra Spindle" });
  return done("tailor_spindle");
}
export async function runSpindleCopy(row, ctx) {
  const t = ctx.reactorActor, m = R.modelOf(t);
  const src = row?.tl_ae ? await fromUuid(row.tl_ae).catch(() => null) : null;
  if (!t || !m || !src) return done("tailor_spindle_copy", { reason: "gone" });
  const mp = Number(t.system?.props?.current_mp) || 0;
  if (mp < 10) { ui.notifications?.warn?.("Extra Spindle: not enough MP"); return done("tailor_spindle_copy", { reason: "mp" }); }
  const data = src.toObject(); delete data._id;
  foundry.utils.setProperty(data, `flags.${NS}.spindleOf`, src.uuid);
  data.origin = src.origin ?? null;
  await m.createEmbeddedDocuments("ActiveEffect", [data]);
  await t.update({ "system.props.current_mp": mp - 10 });
  cue({ m: "tl_spindle", model: tokenOf(m), copies: 1 }, tokenOf(t));
  return done("tailor_spindle_copy", { copied: src.name });
}

// ─────────────────────────────────────────── Down to Size
const ATTRS = [["dex", "Dexterity"], ["ins", "Insight"], ["mig", "Might"], ["wlp", "Willpower"]];
const dieOf = (a, k) => Number(a?.system?.props?.[`${k}_current`]) || Number(a?.system?.props?.[`${k}_base`]) || 0;
export async function runDownsize(row, ctx) {
  const t = ctx.reactorActor;
  const tok = (ctx.actionTargetUuids ?? ctx.hitActionTargetUuids ?? [])[0];
  const foe = tok ? (sync(tok)?.actor ?? sync(tok)) : null;
  if (!t || !foe) return done("tailor_downsize", { reason: "no-target" });
  const mp = Number(t.system?.props?.current_mp) || 0;
  const open = ATTRS.filter(([k]) => dieOf(foe, k) > 6);
  const can = Math.min(2, Math.floor(mp / 20), open.length);
  if (!can) { ui.notifications?.info?.(open.length ? "Down to Size: not enough MP (20 MP per Attribute)" : `Down to Size: ${foe.name}'s dice are all d6 or less`); return done("tailor_downsize", { reason: "nothing" }); }
  const refs = open.map(([k]) => `ds_${k}`);
  const res = await runRows([
    { effect_label: "ds_ask", effect_kind: "open_action_menu", menu_title: "Down to Size", menu_subtitle: `${foe.name} · 20 MP per Attribute (up to ${can})`,
      menu_pick_count: String(can), menu_option_refs: refs.join(", "),
      menu_option_labels: open.map(([k, n]) => `${n} (d${dieOf(foe, k)} → d${dieOf(foe, k) - 2})`).join("|") },
    ...open.map(([k, n], i) => ({ effect_label: refs[i], effect_kind: "tailor_downsize_pick", menu_label: n, tl_attr: k, tl_foe: foe.uuid })),
  ], ["ds_ask"], [tok], ctx, { sourceLabel: "Down to Size" });
  const steps = Math.max(0, Math.round((mp - (Number(t.system?.props?.current_mp) || 0)) / 20));
  if (steps) cue({ m: "tl_downsize", foe: tok, steps }, tokenOf(t));
  return done("tailor_downsize", { res: res.map((x) => x.ok), steps });
}
export async function runDownsizePick(row, ctx) {
  const t = ctx.reactorActor, foe = row?.tl_foe ? await fromUuid(row.tl_foe).catch(() => null) : null, k = row?.tl_attr;
  if (!t || !foe || !k) return done("tailor_downsize_pick", { reason: "gone" });
  const mp = Number(t.system?.props?.current_mp) || 0;
  if (mp < 20 || dieOf(foe, k) <= 6) return done("tailor_downsize_pick", { reason: mp < 20 ? "mp" : "floor" });
  const name = "Down to Size";
  const have = (foe.effects?.contents ?? []).find((e) => e.name === name && e.flags?.[NS]?.tailorDownsize);
  const changes = [...(have?.changes ?? []).filter((c) => c.key !== `bonus_${k}`), { key: `bonus_${k}`, mode: 2, priority: 2, value: "-2" }];
  const attrs = changes.map((c) => c.key.replace("bonus_", "").toUpperCase()).join(", ");
  const data = { changes, description: `<p>${attrs} die one size smaller (not below d6). Lasts the scene; a Villain may Recover to end it.</p>` };
  if (have) await have.update(data);
  else await foe.createEmbeddedDocuments("ActiveEffect", [{ name, img: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Tree%20of%20Savior/Wizard/icon_wizar_thurisaz.png",
    transfer: false, disabled: false, statuses: [], system: { tags: ["debuff"] }, ...data,
    flags: { [NS]: { category: "debuff", tailorDownsize: true, crossScene: false,
      directorAppliedBy: { reactorActorUuid: t.uuid, reactorTokenUuid: tokenOf(t)?.uuid ?? null, effectLabel: "tl_downsize", lifetimeMode: "persistent_counter",
        skillUuid: R.skillItem(t, R.SKILLS.downsize)?.uuid ?? null } } } }]);
  await t.update({ "system.props.current_mp": mp - 20 });
  return done("tailor_downsize_pick", { attr: k });
}

export async function runNoop() { return done("tailor_noop"); }

/** Shared Attribution: one payer option of the "who spends 1 IP" menu. */
export async function runThreadPayer(row) {
  const a = row?.tl_payer ? sync(row.tl_payer) : null;
  const n = Number(a?.system?.props?.current_ip) || 0;
  if (!a || n < 1) return done("tailor_thread_payer", { reason: "no-ip" });
  await a.update({ "system.props.current_ip": n - 1 });
  return done("tailor_thread_payer", { payer: a.name });
}

/** The rider's chalk flare: the first hit by the Tailor or Model on this link's Measured foe since the mark moved there. */
export async function runRiderCue(row, ctx) {
  const me = ctx.reactorActor, p = ctx.payload ?? {};
  const t = R.linkedTailor(me);
  const foe = sync(p.subjectActorUuid ?? p.sourceActorUuid);
  if (!t || !foe || p.causeActorUuid !== me?.uuid) return done("tailor_rider_cue", { reason: "not-mine" });
  const mark = R.measuredBy(foe, t);
  if (!mark || mark.flags?.[NS]?.tailorMark?.riderShown) return done("tailor_rider_cue", { reason: mark ? "shown" : "not-measured" });
  await mark.update({ [`flags.${NS}.tailorMark.riderShown`]: true }).catch(() => {});
  cue({ m: "tl_rider", foe: p.subjectTokenUuid ?? tokenOf(foe)?.uuid ?? null }, tokenOf(me));
  return done("tailor_rider_cue", { foe: foe.name });
}

// ─────────────────────────────────────────── Dance of the Marionette: the bow (after the summon row)
export async function runMarionetteAnim(row, ctx) {
  const t = ctx.reactorActor;
  const toks = (canvas?.tokens?.placeables ?? []).filter((p) => p.actor?.flags?.[NS]?.tailorMarionette);
  const puppet = toks.at(-1)?.document ?? null;
  const ip = Math.max(2, Math.min(6, Math.trunc(Number(ctx.payload?._chainVars?.tl_mar ?? 2) || 2)));
  await cue({ m: "tl_marionette", ip, ...(puppet ? { puppet } : {}) }, tokenOf(t));
  return done("tailor_marionette_anim", { puppet: puppet?.name ?? null });
}

// ─────────────────────────────────────────── hooks (primary GM)
const isPrimaryGM = () => game.user?.isGM && (!game.users?.activeGM || game.users.activeGM.id === game.user.id);
let hooked = false;
export function installTailorHooks() {
  if (hooked) return; hooked = true;
  // Extra Spindle: a copy ends together with the Tailor's own effect.
  Hooks.on("deleteActiveEffect", async (eff) => {
    if (!isPrimaryGM()) return;
    const uuid = eff?.uuid; if (!uuid) return;
    for (const a of game.actors ?? []) {
      const ids = (a.effects?.contents ?? []).filter((e) => e.flags?.[NS]?.spindleOf === uuid).map((e) => e.id);
      if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids).catch(() => {});
    }
    for (const s of game.scenes ?? []) for (const tk of s.tokens ?? []) {
      if (tk.actorLink || !tk.actor) continue;
      const ids = (tk.actor.effects?.contents ?? []).filter((e) => e.flags?.[NS]?.spindleOf === uuid).map((e) => e.id);
      if (ids.length) await tk.actor.deleteEmbeddedDocuments("ActiveEffect", ids).catch(() => {});
    }
  });
  // "Your Model stays until … you rest."
  Hooks.on("fabula.restPerformed", async (actors) => {
    if (!isPrimaryGM()) return;
    for (const a of actors ?? []) {
      if (R.modelOf(a)) await clearModel(a);
      // Tailor-Made: the Sewing Table is open again after a rest (tailor-store.js SEW_FLAG).
      if (a?.flags?.[NS]?.tailorSewn) await a.unsetFlag(NS, "tailorSewn").catch(() => {});
    }
  });
}
