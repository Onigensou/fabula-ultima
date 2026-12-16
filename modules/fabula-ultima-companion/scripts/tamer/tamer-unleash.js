/**
 * Tamer — Unleash (approved tm-unleash): a fixed Medium potency, Individual area Chimerism Ritual (30 MP, DL 10, Ritual Clock)
 * begun with the Objective option "Unleash" (objective:tamer_unleash → battle_ritual begin with rit_disc "chimerism||unleash").
 * When Complete Ritual succeeds (battle-ritual.js castRitual), a random eligible creature from the bestiary joins the Tamer's
 * side until the scene ends (summon row, GM-driven autopilot): a soldier demon / elemental / monster / undead, level ≤ your
 * level − 20 + SL × 5 (at least SL × 5), never a boss, villain or a creature flagged tamer.never. tm_unleash plays first, the
 * real token appears at its ◆ beat. The GM gets a whispered card with a Reroll button (GM Desk reroll: the summon is replaced
 * by another random pick, no new cost).
 */
import * as R from "./tamer-rules.js";
import { levelOf, MOD } from "./tamer-store.js";
import { skillLevelOf } from "../shared/skill-level.js";

const TAG = "[FU Tamer]";
const props = (a) => a?.system?.props ?? {};
const truthy = (v) => v === true || /^(true|1|yes)$/i.test(String(v ?? "").trim());
const slOf = (actor) => { const it = (actor?.items?.contents ?? []).find((i) => i.name === "Unleash"); return it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0; };

/** the world bestiary entries this Tamer can call (world actors, NPCs, not party, not summons) */
export function poolFor(actor) {
  const cap = R.unleashCap(levelOf(actor), slOf(actor));
  const out = [];
  for (const a of game.actors?.contents ?? []) {
    if (a.hasPlayerOwner || !(String(props(a).npc_rank ?? "").trim() || String(props(a).species ?? "").trim())) continue;   // NPCs only (CSB: one actor type)
    const p = props(a), tf = a.flags?.[MOD]?.tamer ?? {};
    if (a.flags?.[MOD]?.isSummon || a.flags?.[MOD]?.tamerUnleashed) continue;
    const e = { species: p.species, rank: p.npc_rank, level: p.level, never: truthy(tf.never), isBoss: truthy(p.isBoss), isVillain: truthy(p.isVillain) };
    if (R.unleashEligible(e, cap)) out.push(a);
  }
  return { cap, actors: out };
}
const pick = (list, not = null) => { const l = list.filter((a) => a.uuid !== not); return l.length ? l[Math.floor(Math.random() * l.length)] : list[0] ?? null; };

/** castRitual hook (pass + an Unleash ritual) → { ok, actor, tokenUuid } */
export async function unleash(tamer, ctx, { not = null } = {}) {
  const { cap, actors } = poolFor(tamer);
  const forced = globalThis.__FU_TAMER_TEST?.unleash ? actors.find((a) => a.name === globalThis.__FU_TAMER_TEST.unleash || a.uuid === globalThis.__FU_TAMER_TEST.unleash) : null;
  const src = forced ?? pick(actors, not);
  if (!src) { ui.notifications?.warn(`Unleash: no demon, elemental, monster or undead soldier of level ${cap} or lower in the bestiary.`); return { ok: false, reason: "empty-pool" }; }
  // the move first (seal, circle, the creature rises); the real token appears at its ◆ beat
  let anim = null;
  try {
    const { tokenOf } = await import("./tamer-play.js");
    const p = props(src);
    const art = { src: p.sprite_battle || src.prototypeToken?.texture?.src || src.img, nat: -1, hb: 202 };
    anim = await (await import("./tamer-anim.js")).playTake({ actor: tamer, plan: { m: "tm_unleash", art: { a: art, b: art, fused: art } }, casterTokenUuid: tokenOf(tamer), targets: [] });
  } catch (e) { console.warn(TAG, "unleash anim", e); }
  const { applyEffectRow } = await import("../battle-director/skill-effects.js");
  const res = await applyEffectRow({ effect_label: "tm_unleash_spawn", effect_kind: "summon", summon_actor: src.uuid, summon_count: "1", summon_kind: "tamer-unleash", summon_max: "1", summon_act_this_round: false }, { ...ctx, reactorActor: tamer, mode: "resolve" });
  const tokUuid = res?.applied?.[0]?.tokenUuid ?? ctx?.lastSummonedTokenUuids?.[0] ?? null;
  if (tokUuid) { try { const t = await fromUuid(tokUuid); await t?.setFlag(MOD, "tamerNoTalk", true); } catch { /* */ } }
  await anim?.endPromise?.catch?.(() => {});
  try {
    await ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id), speaker: ChatMessage.getSpeaker({ actor: tamer }),
      content: `<div class="fu-tamer-chat"><p><b>Unleash</b>: ${tamer.name} calls <b>${src.name}</b> (level ${props(src).level}, cap ${cap}). It fights on their side until the scene ends; you drive it.</p>
        <button type="button" data-fu-tamer-reroll="${tamer.uuid}|${tokUuid ?? ""}|${src.uuid}">Reroll the creature</button></div>` });
  } catch { /* */ }
  return { ok: !!res?.ok, actor: src.uuid, tokenUuid: tokUuid };
}

/** GM Desk reroll: remove the called creature, call another (no cost) */
export async function reroll(tamerUuid, tokenUuid, notUuid) {
  if (!game.user?.isGM) return;
  const tamer = await fromUuid(tamerUuid).catch(() => null); if (!tamer) return;
  try { if (tokenUuid) await globalThis.FUCompanion?.api?.experimental?.battleDirector?.removeCombatant?.({ tokenUuid }); } catch (e) { console.warn(TAG, "reroll remove", e); }
  return unleash(tamer, {}, { not: notUuid });
}
export function installUnleash() {
  Hooks.on("renderChatMessageHTML", (_m, html) => {
    html?.querySelectorAll?.("[data-fu-tamer-reroll]")?.forEach((b) => b.addEventListener("click", (ev) => {
      ev.preventDefault(); const [t, k, n] = String(b.dataset.fuTamerReroll).split("|"); b.disabled = true; reroll(t, k || null, n).catch((e) => console.warn(TAG, e));
    }));
  });
}
