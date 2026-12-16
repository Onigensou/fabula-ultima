/**
 * Slayer (Dark Fantasy Atlas) — the chain rows the Slayer skills run (effect kinds in skill-effects EFFECT_KIND_DISPATCH).
 *
 *  slayer_cover  Protective Strike: "cover an ally as though you took the Guard action" (no other Guard benefit).
 *                target_ref = the ally. One cover per coverer (decision sl-ps-cover-count "one"): a cover this creature
 *                gave anyone else goes first. The "Covered" AE is Guard's own (ae_template_ref, default the Guard item's
 *                Covered), stamped guardCoverBy (ae_cover_marker) so Grappled ends it like a Guard cover; it ticks at
 *                the coverer's next turn start (the applier tick). Then `creature_covers` fires on the coverer
 *                (Paladin Armor's "When you Cover an ally" row; decision dl-paladin "yes"). creature_guards does NOT
 *                fire, so Bodyguard / Hawkeye / Withstand stay off, as the skill says.
 *  slayer_anim   one approved take (action_ref = sl_protect | sl_weakpt | sl_harvest), GATED like play_animation: the
 *                chain's next row lands on the take's ◆ beat. Foes = the trigger's subject / hit targets; allies =
 *                target_ref's tokens (sl_protect: the covered ally; sl_harvest: who gets the IP).
 *  slayer_trait  Exploit's Trait pick (the subject_traits menu): the System Message names it at RESOLVE.
 */
import { staleCovers } from "./slayer-rules.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Slayer]";
/** Guard's "Covered" (Item nNmdYuOvyNcBjpjb): cannot be targeted by melee, 1 round. */
export const COVERED_REF = "Item.nNmdYuOvyNcBjpjb.ActiveEffect.b5UkuU8tDqnj7TZG";

const skip = (kind, reason) => ({ ok: true, kind, applied: [], skipped: true, reason });
const director = (ctx) => ctx?.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
const tokUuid = (t) => t?.uuid ?? t?.document?.uuid ?? null;
const tokActor = (t) => t?.actor ?? t?.document?.actor ?? null;

async function targetsOf(ref, ctx) {
  if (!String(ref ?? "").trim()) return [];
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const r = await resolveTargetRef(ref, ctx);
  return r?.ok ? (r.tokens ?? []) : [];
}

/** Every creature on the battle board (the director's combatants; else the active scene's tokens). */
function boardActors(ctx) {
  const out = new Map();
  const d = director(ctx);
  const list = d?.dCombat?.combatants?.contents ?? d?.dCombat?.combatants ?? [];
  for (const c of [...(Array.isArray(list) ? list : Object.values(list ?? {}))]) {
    const a = c?.actorDoc ?? c?.tokenDoc?.actor ?? null;
    if (a?.uuid) out.set(a.uuid, a);
  }
  if (!out.size) for (const t of game.scenes?.active?.tokens?.contents ?? []) if (t.actor?.uuid) out.set(t.actor.uuid, t.actor);
  return [...out.values()];
}

export async function runCover(row, ctx) {
  const kind = "slayer_cover";
  if (ctx?.captureMode || ctx?.mode === "preview") return skip(kind, "preview");
  const me = ctx?.reactorActor ?? null;
  if (!me) return { ok: false, kind, reason: "no-reactor" };
  const tok = (await targetsOf(row.target_ref, ctx))[0] ?? null;
  const ally = tokActor(tok);
  if (!tok || !ally) return skip(kind, "no-ally");
  // one cover per coverer: the cover this creature gave anyone else goes (Guard's or an earlier strike's)
  const actors = boardActors(ctx);
  const byActor = {};
  for (const a of actors) byActor[a.uuid] = (a.effects?.contents ?? []).map((e) => ({ id: e.id, guardCoverBy: e.flags?.[NS]?.guardCoverBy ?? null }));
  const stale = staleCovers(byActor, me.uuid, ally.uuid);
  for (const s of stale) {
    const a = actors.find((x) => x.uuid === s.actorUuid);
    try { if (a?.effects?.get(s.id)) await a.deleteEmbeddedDocuments("ActiveEffect", [s.id]); }
    catch (e) { console.warn(TAG, "old cover delete failed", e); }
  }
  const se = await import("../battle-director/skill-effects.js");
  const res = await se.applyEffectRow({
    effect_kind: "apply_ae", effect_label: row.effect_label ?? "ps_cover", target_ref: row.target_ref,
    ae_template_ref: String(row.ae_template_ref ?? "").trim() || COVERED_REF, ae_duplicate_mode: "replace", ae_cover_marker: true,
  }, ctx);
  if (!res?.ok) return { ...res, kind };
  // When you Cover an ally (Paladin Armor): the coverer's own creature_covers rows, after this chain
  try {
    const d = director(ctx);
    if (d?.ctx) {
      if (!Array.isArray(d.ctx._postResolveTriggers)) d.ctx._postResolveTriggers = [];
      const covered = [tokUuid(tok)].filter(Boolean);
      d.ctx._postResolveTriggers.push({
        casterActor: me, trigger: "creature_covers",
        payload: {
          sourceActorUuid: me.uuid, sourceTokenUuid: ctx.reactorToken?.uuid ?? null,
          guarderActorUuid: me.uuid, guarderTokenUuid: ctx.reactorToken?.uuid ?? null,
          didCoverAlly: true, coveredAllyUuid: ally.uuid, coveredAllyTokenUuid: covered[0] ?? null,
          targets: covered, targetTokenUuids: covered, coverSource: ctx.skill?.name ?? "Protective Strike",
        },
      });
    }
  } catch (e) { console.warn(TAG, "creature_covers queue failed", e); }
  console.log(`${TAG} ${me.name} covers ${ally.name}${stale.length ? ` (moved from ${stale.length} earlier cover)` : ""}`);
  return { ...res, kind, covered: ally.uuid, moved: stale.length };
}

/** The trigger's foes: the subject (a per-target trigger) or the hit targets (completes_attack), first one. */
function foesOf(payload) {
  const p = payload ?? {};
  const l = [p.subjectTokenUuid, ...(p.hitTargetTokenUuids ?? p.hitTargets ?? []), ...(p.targetTokenUuids ?? [])].filter((u) => typeof u === "string" && u);
  return l.length ? [l[0]] : [];
}

export async function runAnim(row, ctx) {
  const kind = "slayer_anim";
  if (ctx?.captureMode || ctx?.mode === "preview") return skip(kind, "preview");
  const take = String(row.action_ref ?? "").trim();
  const me = ctx?.reactorActor ?? null;
  const A = await import("./slayer-anim.js");
  if (!A.TAKES.includes(take) || !me || !ctx?.skill) return skip(kind, "no-take");
  const caster = ctx.reactorToken?.uuid ?? A.tokenOf(me);
  if (!caster) return skip(kind, "no-token");
  const allies = (await targetsOf(row.target_ref, ctx)).map(tokUuid).filter(Boolean);
  // a take about someone who got nothing plays nothing (Harvester with everyone's IP full; a cover with no ally)
  if ((take === "sl_harvest" || take === "sl_protect") && String(row.target_ref ?? "").trim() && !allies.length) return skip(kind, "nobody");
  const plan = { m: take, foes: take === "sl_protect" ? [] : foesOf(ctx.payload), allies };
  try {
    const res = await A.playGated({ skill: ctx.skill, casterTokenUuid: caster, plan });
    if (res?.endPromise) { if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = []; ctx.pendingAnimations.push(res.endPromise); }
    return { ok: true, kind, played: !!res?.played, take };
  } catch (e) {
    console.warn(TAG, "take threw", take, e);
    return { ok: true, kind, played: false, reason: "threw" };
  }
}

export async function runTrait(row, ctx) {
  const kind = "slayer_trait";
  if (ctx?.captureMode || ctx?.mode === "preview") return skip(kind, "preview");
  const me = ctx?.reactorActor ?? null;
  const p = ctx?.payload ?? {};
  let target = null;
  try { const u = (p.targetTokenUuids ?? p.targets ?? [])[0]; target = u ? fromUuidSync(u) : null; } catch { target = null; }
  const trait = String(row.trait_name ?? "").trim();
  const who = String(me?.name ?? "The Slayer").replace(/[{}]/g, "");
  const tname = String(target?.name ?? "the target").replace(/[{}]/g, "");
  const line = trait ? `{w:${who}} exploits {w:${tname}}'s Trait: ${trait.replace(/[{}]/g, "")}.` : `{w:${who}} exploits a Trait {w:${tname}} shows.`;
  try { const SM = globalThis.FU?.SystemMessage; if (SM?.broadcast) SM.broadcast([line]); } catch (e) { console.warn(TAG, "system message failed", e); }
  globalThis.__FU_SLAYER_LOG = [...(globalThis.__FU_SLAYER_LOG ?? []).slice(-40), { kind: "trait", trait, target: tname }];
  return { ok: true, kind, applied: [], trait };
}
