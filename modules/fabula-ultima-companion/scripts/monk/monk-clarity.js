/**
 * Monk — choices made through the Battle Director's own option menu (open_action_menu, the Warning Shot / Akromorphosis
 * look), never the Bead panel (user 2026-12-22):
 *   Clarity, "choose when a pair forms": at the Monk's turn start (after +2 Resolve), for each pair waiting for a benefit:
 *     1. the kind (Immunity / Ignore Resistances / Resistance; a kind already lit is greyed: one of each, mk-same)
 *     2. its value (a status for Immunity, a damage type for the other two)
 *     3. with Resonant Clarity and a share left: "Share with allies?" → BD targeting mode, up to 3 allies (cancel = back)
 *     Cancelling a menu leaves the pair waiting; it asks again at the next turn start. Losing a pair drops the newest pick
 *     (monk-rules.js dropUnpaired, no prompt).
 *   Beaded Weapon: which equipped weapon (one equipped → that one, no menu).
 * The menus are synthetic open_action_menu rows run through skill-effects applyEffectByLabel, so they route like any
 * engine menu (owner's client via ctx.remotePrompt, GM-local otherwise). Sims / no human: the auto pick below.
 * Test seam: __FU_MONK_TEST_PLAN.clarity = [{ k, v, share }] (one per pick, shifted).
 */
import * as R from "./monk-rules.js";
import { stateOf, skillsOf, skillItem, op as storeOp } from "./monk-store.js";
import { ICON, KIND, ST_TEXT, stIcon, elIcon } from "./monk-panel-shared.js";

const TAG = "[FU Monk]";
const SE = () => import("../battle-director/skill-effects.js");
const KIND_TEXT = {
  imm: "Immune to one status effect of your choice.",
  pierce: "Your attacks and spells of one damage type ignore Resistances.",
  res: "Resistance to one damage type of your choice.",
};
const EL_TEXT = (k, el) => (k === "pierce" ? `${R.EL_LABEL[el]} attacks and spells ignore Resistances.` : `Resistance to ${R.EL_LABEL[el]} damage.`);

/**
 * Open one engine option menu. options = [{ label, description, icon, disabled, badge }] → the chosen index, or null (cancel).
 * The option rows are inert (an empty chain): only the pick matters.
 */
export async function askMenu(ctx, { title, subtitle, options, skill = null }) {
  const opts = options.map((o) => ({ label: o.label, description: o.description ?? null, icon: o.icon ?? null,
    effect_kind: "chain", chain_steps: "", ...(o.disabled ? { condition_formula: "0", disable_ui_type: "dim", disabled_reason: o.badge ?? "Taken" } : {}) }));
  const table = { mkmenu: { effect_label: "mkmenu", effect_kind: "open_action_menu", menu_title: title, menu_subtitle: subtitle ?? "", menu_pick_count: "1", menu_options: opts } };
  const { applyEffectByLabel } = await SE();
  const inner = { director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null, reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null,
    skill: skill ?? ctx.skill ?? null, payload: { _chainVars: {} }, runtimeEffectTable: table, effect_table: table,
    remotePrompt: ctx.remotePrompt ?? null, isPassive: false, harnessPicks: ctx.harnessPicks ?? null, menuPicks: ctx.menuPicks ?? null,
    _harnessPicksCursor: ctx._harnessPicksCursor ?? 0, sourceLabel: skill?.name ?? title, sourceUuid: skill?.uuid ?? null };
  try {
    const res = await applyEffectByLabel("mkmenu", inner);
    if (inner._harnessPicksCursor !== undefined) ctx._harnessPicksCursor = inner._harnessPicksCursor;
    const i = Array.isArray(res?.selectedIndices) ? res.selectedIndices[0] : res?.selectedIndex;
    return Number.isInteger(i) && i >= 0 ? i : null;
  } catch (e) { console.warn(TAG, "option menu threw", e); return null; }
}

// A force reaction (Soul Beads' turn-start row) runs with ctx.isPassive = true, which noHumanToAsk reads as "nobody to
// ask": these menus are the player's own choice, so only sims / the headless harness count here.
async function noHuman(ctx) { try { return (await SE()).noHumanToAsk({ ...(ctx ?? {}), isPassive: false }); } catch { return false; } }

/** The computer's Clarity pick (sims): the test plan, else the first free kind with a plain value. */
function autoPick(st) {
  const forced = globalThis.__FU_MONK_TEST_PLAN?.clarity;
  if (Array.isArray(forced) && forced.length) return forced.shift();
  const k = R.freeKinds(st)[0];
  return k ? { k, v: k === "imm" ? "dazed" : "physical", share: true } : null;
}

/** Resonant Clarity: pick up to 3 allies in BD targeting mode (on the Monk's client). → actor uuids, or null (cancel / none) */
async function pickAllies(ctx, actor, skill, line) {
  try {
    const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
    const row = { effect_label: "mk_share_to", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "up_to", count: "3",
      exclude_self: true, exclude_defeated: true, auto_target: "confirm", target_prompt: `Share ${line}: choose up to 3 allies` };
    const tctx = { director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null, reactorActor: actor, reactorToken: ctx.reactorToken ?? null,
      skill, payload: { _chainVars: {} }, remotePrompt: ctx.remotePrompt ?? null, isPassive: false, resolvedTargets: new Map() };
    const r = await resolveTargetRef(row, tctx);
    if (!r?.ok || !r.tokens?.length) return null;
    return [...new Set(r.tokens.map((t) => t?.actor?.uuid).filter(Boolean))].slice(0, 3);
  } catch (e) { console.warn(TAG, "ally pick threw", e); return null; }
}

/** Clarity: ask for every pair waiting for a benefit (turn start, after the tick). → number of picks made */
export async function runClarityPicks(actor, ctx) {
  const sk = skillsOf(actor);
  if (!sk.clarity) return 0;
  const skill = skillItem(actor, "clarity");
  const auto = await noHuman(ctx);
  let made = 0;
  for (let guard = 0; guard < 3; guard++) {
    const st = stateOf(actor);
    if (R.openSlots(st, sk.clarity) < 1) break;
    let k, v, share;
    if (auto) {
      const p = autoPick(st);
      if (!p) break;
      ({ k, v, share } = p);
    } else {
      const free = new Set(R.freeKinds(st));
      const lit = R.litPicks(st, sk.clarity);
      const kinds = R.KINDS;
      const ki = await askMenu(ctx, {
        skill, title: "Clarity",
        subtitle: `A pair of Resolve beads is ready${lit.length ? ` (${lit.length} benefit${lit.length === 1 ? "" : "s"} already on)` : ""}. Choose a benefit: it lasts while the pair stays.`,
        options: kinds.map((x) => ({ label: R.KIND_LABEL[x], description: KIND_TEXT[x], icon: ICON[x === "res" ? "fortress" : x === "pierce" ? "shot" : "clarity"],
          disabled: !free.has(x), badge: "Already on" })),
      });
      if (ki == null) break;
      k = kinds[ki];
      const pool = KIND[k]?.pool === "st" ? R.STATUSES : R.ELEMENTS;
      const vi = await askMenu(ctx, {
        skill, title: `Clarity: ${R.KIND_LABEL[k]}`,
        subtitle: k === "imm" ? "Choose the status effect you become immune to." : k === "pierce" ? "Choose the damage type that ignores Resistances." : "Choose the damage type you resist.",
        options: pool.map((x) => (k === "imm"
          ? { label: R.ST_LABEL[x], description: ST_TEXT[x] ?? null, icon: stIcon(x) }
          : { label: R.EL_LABEL[x], description: EL_TEXT(k, x), icon: elIcon(x) })),
      });
      if (vi == null) break;
      v = pool[vi];
    }
    const res = await storeOp(actor, "pick", { k, v });
    if (!res?.ok) { console.warn(TAG, `${actor.name}: Clarity pick refused (${res?.reason})`); break; }
    made++;
    console.log(TAG, `${actor.name}: Clarity → ${R.benefitLine({ k, v })}`);
    // Resonant Clarity: share this one?
    let holders = [];
    const after = skillsOf(actor);
    if (R.shareOpen(stateOf(actor), after.clarity, after.resonant)) {
      let yes = share, to;
      if (!auto) {
        const { battleAllies } = await import("./monk-passives.js");
        const resSkill = skillItem(actor, "resonant") ?? skill;
        yes = false;
        // Share → BD targeting mode on the allies (up to 3); cancelling the pick comes back to this question
        while (battleAllies(actor).length) {
          const si = await askMenu(ctx, {
            skill: resSkill, title: "Resonant Clarity",
            subtitle: `${R.benefitLine({ k, v })}. Share it?`,
            options: [
              { label: "Share with allies", description: "Choose up to 3 allies: they also get it while the pair stays.", icon: ICON.resonant },
              { label: "Keep it to myself", description: "Only you get this benefit.", icon: ICON.clarity },
            ],
          });
          if (si !== 0) break;
          const picked = await pickAllies(ctx, actor, resSkill, R.benefitLine({ k, v }));
          if (picked?.length) { yes = true; to = picked; break; }
        }
      }
      if (yes) {
        const sh = await storeOp(actor, "share", to ? { to } : {});
        if (sh?.ok !== false) holders = to ?? (await import("./monk-passives.js")).battleAllies(actor).slice(0, 3).map((a) => a.uuid);
      }
    }
    // the benefit goes on: the engine's rising buff lines on the Monk, then on each ally holding the share, + the chime
    await playClarityBuff(actor, holders);
  }
  return made;
}

// ── "Clarity goes on" (approved spend mockup r4, user 12-22): passive-fallback's buff beat (lines up, #ffb347, Up1),
// the Monk first and the share holders 110 ms apart, plus the Bell3 chime. One pseudo play from the acting client
// (the Battle Director's), so every client sees it.
const CLARITY_BUFF = { chime: "Soundboard/Bell3.ogg", vol: 0.35 };
export async function playClarityBuff(actor, holderActorUuids = []) {
  try {
    if (game.settings.get("fabula-ultima-companion", "defaultActionAnimations") === "off") return false;
  } catch { /* setting missing: play */ }
  try {
    const { tokenOf } = await import("./monk-play.js");
    const own = tokenOf(actor);
    if (!own?.uuid) return false;
    const toks = [own.uuid];
    for (const u of holderActorUuids ?? []) {
      let a = null; try { a = fromUuidSync(u); } catch { a = null; }
      const d = a ? tokenOf(a) : null;
      if (d?.uuid && !toks.includes(d.uuid)) toks.push(d.uuid);
    }
    const { buildPassiveCfg, passiveInnerBody } = await import("../battle-director/passive-anim.js");
    const cfg = buildPassiveCfg({ beats: [{ k: "buff", recipients: toks }], ownerTokenUuid: own.uuid });
    const chime = cfg.sfxBase + CLARITY_BUFF.chime;
    // not awaited: the next menu opens while the lines rise (passive-fallback does the same)
    const p = game.ONI?.pseudo?.play?.({
      scriptId: "fu.monk.clarity-buff",
      scriptSource: `oni.sfx(ctx.params.chime, { volume: ${CLARITY_BUFF.vol} });\n${passiveInnerBody()}`,
      casterTokenUuid: own.uuid, targetTokenUuids: toks, params: { cfg, chime }, meta: { source: "monk:clarity-buff" },
    });
    Promise.resolve(p).catch((e) => console.warn(TAG, "Clarity buff lines", e));
    return true;
  } catch (e) { console.warn(TAG, "Clarity buff lines", e); return false; }
}

/** Beaded Weapon: which equipped weapon. weapons = monk-play weaponsOf(). → weapon id or null (cancel) */
export async function pickBeadedWeapon(actor, weapons, ctx) {
  if (weapons.length === 1) return weapons[0].id;
  const forced = globalThis.__FU_MONK_TEST_PLAN?.beaded;
  if (await noHuman(ctx)) return (forced && !Array.isArray(forced) ? forced.weaponId : null) ?? weapons[0]?.id ?? null;
  const i = await askMenu(ctx, {
    skill: skillItem(actor, "beaded"), title: "Beaded Weapon",
    subtitle: "Choose the weapon your Soul Beads go into.",
    options: weapons.map((w) => ({ label: w.name, description: `${w.range}${w.category ? ` · ${w.category}` : ""}. +3 Accuracy, ignores Resistances${w.range === "Melee" ? ", becomes a ranged weapon" : ""}.`, icon: w.img })),
  });
  return i == null ? null : weapons[i]?.id ?? null;
}
