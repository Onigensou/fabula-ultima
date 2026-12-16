/**
 * Hexer (Dark Fantasy Atlas): the battle side.
 *
 *  hexer_hex_rec    (Encroaching Hex burst loop, one per instance) records the instance: the creature picked by hex_pick +
 *                   the row's damage_element (dark / poison) → chain var hex_hits (JSON).
 *  hexer_hex_burst  (after the loop) plays the burst take once for every instance (hx_hexburst, one geyser per instance,
 *                   violet dark / green poison), then lands each instance through the authored rows hex_dmg_dark /
 *                   hex_dmg_poison (target "hex_cur"), so affinities, damage cards and reactions work as usual.
 *                   The take's play_animation row is hex_anim ("self#{hex_variant}", target "hex_all").
 *  Deteriorate keep-one (installDeteriorateHold): a creature marked by Deteriorate that would recover from one or more
 *                   statuses (cleanse, remove, transfer, Plague / Seething Blight consume, the turn countdown running out)
 *                   keeps one of them, chosen by the Hexer who cast it; the mark then ends.
 */
import { hexBurstPlan, detHoldFor, detChoices, isDetMark, isLiveBattleState } from "./hexer-rules.js";

const TAG = "[FU Hexer]";
const NS = "fabula-ultima-companion";
const SE = () => import("../battle-director/skill-effects.js");
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const activeDirector = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
const tokUuid = (t) => t?.uuid ?? t?.document?.uuid ?? null;

// ── Encroaching Hex ───────────────────────────────────────────────────────
export async function runHexRec(row, ctx) {
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const r = await resolveTargetRef(String(row.target_ref ?? "").trim() || "hex_pick", ctx);
  const u = tokUuid(r?.tokens?.[0]);
  if (!u) return { ok: true, kind: "hexer_hex_rec", skipped: true, reason: "no-target" };
  const el = /poison/i.test(String(row.damage_element ?? "")) ? "p" : "d";
  const v = vars(ctx);
  const hits = parse(v.hex_hits) ?? [];
  hits.push({ tokenUuid: u, el });
  v.hex_hits = JSON.stringify(hits);
  return { ok: true, kind: "hexer_hex_rec", hits: hits.length };
}

export async function runHexBurst(row, ctx) {
  const v = vars(ctx);
  const hits = parse(v.hex_hits) ?? [];
  delete v.hex_hits;
  if (!hits.length) return { ok: true, kind: "hexer_hex_burst", skipped: true, reason: "no-hits" };
  const SEm = await SE();
  const actor = ctx.reactorActor ?? null;
  const casterTokenUuid = ctx.reactorToken?.uuid ?? actor?.getActiveTokens?.()?.[0]?.document?.uuid ?? null;
  // the number each geyser shows: the damage row's own formula (SL × 2)
  let amount = 0;
  try {
    const { buildSkillResolver, evaluateFormula } = await import("../battle-director/skill-formulas.js");
    const dmgRow = (Object.values(ctx.skill?.system?.props?.effect_table ?? {})).find((r) => r?.effect_label === "hex_dmg_dark");
    const resolver = buildSkillResolver({ actor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    amount = Math.max(0, Math.floor(Number(evaluateFormula(String(dmgRow?.damage_amount ?? "SL * 2"), resolver, 0)) || 0));
  } catch (e) { console.warn(TAG, "burst amount", e); }
  const mp = Number(v.hex_mp ?? v.HEX_MP ?? hits.length * 5) || hits.length * 5;
  const plan = hexBurstPlan(hits, { casterTokenUuid, mp, amount });
  if (!(ctx.resolvedTargets instanceof Map)) ctx.resolvedTargets = new Map();
  const docs = new Map();
  for (const h of hits) if (!docs.has(h.tokenUuid)) docs.set(h.tokenUuid, await fromUuid(h.tokenUuid).catch(() => null));
  ctx.resolvedTargets.set("hex_all", { ok: true, tokens: plan.targetTokenUuids.map((u) => docs.get(u)).filter(Boolean) });
  v.hex_variant = plan.variant;
  try { await SEm.applyEffectByLabel("hex_anim", ctx); }
  catch (e) { console.warn(TAG, "burst animation threw (the damage still lands)", e); }
  const landed = [];
  for (const h of hits) {
    const doc = docs.get(h.tokenUuid);
    const hp = Number(doc?.actor?.system?.props?.current_hp ?? 1);
    if (!doc || !(hp > 0)) { landed.push({ tokenUuid: h.tokenUuid, skipped: true }); continue; }
    ctx.resolvedTargets.set("hex_cur", { ok: true, tokens: [doc] });
    const res = await SEm.applyEffectByLabel(h.el === "p" ? "hex_dmg_poison" : "hex_dmg_dark", ctx);
    landed.push({ tokenUuid: h.tokenUuid, el: h.el, ok: !!res?.ok });
  }
  ctx.resolvedTargets.delete("hex_cur");
  return { ok: true, kind: "hexer_hex_burst", variant: plan.variant, landed };
}

// ── Deteriorate: keep one ────────────────────────────────────────────────
// actorUuid → { ids: Set, timer, busy }
const _held = new Map();

/** Ask the Hexer which status the creature keeps (her player, the GM racing a copy). → effect id or null (none kept). */
async function askKeep(applier, bearer, choices) {
  if (choices.length === 1) return choices[0].id;
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk({}) || globalThis.__FU_HEXER_TEST_KEEP !== undefined) {
    const forced = globalThis.__FU_HEXER_TEST_KEEP;
    const hit = forced ? choices.find((c) => c.name.toLowerCase() === String(forced).toLowerCase()) : null;
    return (hit ?? choices[0]).id;
  }
  const listArgs = {
    title: "Deteriorate",
    subtitle: `${bearer?.name ?? "The target"} is recovering. Keep one status on them (the spell then ends).`,
    options: choices.map((c) => ({ primary: c.name, value: c.id, imageUrl: c.img ?? null })),
    cancelLabel: "Let them all go",
  };
  try {
    const { ownerUserIdForActor } = await import("../battle-director/action-card.js");
    const { getIntentChannel } = await import("../battle-director/intent-channel.js");
    const ownerUserId = game.user?.isGM && applier ? ownerUserIdForActor(applier) : null;
    const channel = ownerUserId && ownerUserId !== game.user?.id ? getIntentChannel() : null;
    if (channel) {
      const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
      return await remotePick({ channel, targetUserId: ownerUserId, combatId: activeDirector()?.combatId ?? null,
        kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null, spec: listArgs });
    }
    const { pickFromList } = await import("../battle-director/list-picker.js");
    return await pickFromList(listArgs);
  } catch (e) { console.warn(TAG, "keep pick threw (keeping the first)", e); return choices[0].id; }
}

async function flushHeld(actorUuid) {
  const slot = _held.get(actorUuid);
  if (!slot || slot.busy) return;
  slot.busy = true;
  try {
    const actor = await fromUuid(actorUuid).catch(() => null);
    const ids = [...slot.ids];
    slot.ids.clear();
    if (!actor) return;
    const live = ids.map((id) => actor.effects?.get?.(id)).filter(Boolean);
    if (!live.length) return;
    const mark = (actor.effects?.contents ?? [...(actor.effects ?? [])]).find((e) => isDetMark(e));
    // the mark went in the meantime (clean-up batch, or another recovery already ended it): they all recover
    if (!mark) { await actor.deleteEmbeddedDocuments("ActiveEffect", live.map((e) => e.id), { fuDetBypass: true }); return; }
    const applierUuid = mark.flags?.[NS]?.directorAppliedBy?.reactorActorUuid ?? null;
    const applier = applierUuid ? await fromUuid(applierUuid).catch(() => null) : null;
    const keepId = await askKeep(applier, actor, detChoices(live));
    const kept = keepId ? live.find((e) => e.id === keepId) ?? null : null;
    const go = live.filter((e) => e !== kept).map((e) => e.id);
    if (kept) go.push(mark.id);
    const still = go.filter((id) => actor.effects?.has?.(id));
    if (still.length) await actor.deleteEmbeddedDocuments("ActiveEffect", still, { fuDetBypass: true });
    if (kept) {
      console.log(TAG, `Deteriorate: ${actor.name} keeps ${kept.name}; the spell ends`);
      try { ui.notifications?.info?.(`Deteriorate: ${actor.name} keeps ${kept.name}. The spell ends.`); } catch { /* headless */ }
    }
    globalThis.__FU_HEXER_DET_LOG?.push?.({ actor: actor.name, recovered: live.map((e) => e.name), kept: kept?.name ?? null });
  } catch (e) { console.warn(TAG, "Deteriorate keep-one threw", e); }
  finally {
    slot.busy = false;
    if (slot.ids.size) slot.timer = setTimeout(() => flushHeld(actorUuid), 0);
    else _held.delete(actorUuid);
  }
}

/** preDeleteActiveEffect: hold a recovering status on a Deteriorate-marked creature (returns false = not deleted now). */
export function onPreDeleteEffect(eff, options, userId) {
  try {
    if (options?.fuDetBypass || options?.fuReplace || options?.fuNoFollowup) return;
    if (userId && userId !== game.user?.id) return;
    const actor = eff?.parent;
    if (!actor || actor.documentName !== "Actor") return;
    const d = activeDirector();
    if (!d || !isLiveBattleState(d.state)) return;
    const effects = actor.effects?.contents ?? [...(actor.effects ?? [])];
    const hp = Number(actor.system?.props?.current_hp ?? 1);
    if (!detHoldFor({ effects, deletingIds: [], eff, hp })) return;
    let slot = _held.get(actor.uuid);
    if (!slot) { slot = { ids: new Set(), timer: null, busy: false }; _held.set(actor.uuid, slot); }
    slot.ids.add(eff.id);
    if (!slot.busy) { clearTimeout(slot.timer); slot.timer = setTimeout(() => flushHeld(actor.uuid), 0); }
    return false;
  } catch (e) { console.warn(TAG, "preDelete hold threw (deleting as usual)", e); }
}

let _installed = false;
export function installDeteriorateHold() {
  if (_installed) return;
  _installed = true;
  Hooks.on("preDeleteActiveEffect", onPreDeleteEffect);
}
