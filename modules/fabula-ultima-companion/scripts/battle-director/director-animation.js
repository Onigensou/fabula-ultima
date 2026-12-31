// Director-native animation runner.
//
// Ports the core gate + script-execution logic from the legacy
// ActionAnimationHandler macro into a director-owned ESM module so animations
// are managed by the FSM (ANIMATION state) rather than firing as a macro
// side-effect. All existing item `animation_script` field content works
// unchanged — same hook protocol (oni:animationStart / oni:animationEnd), same
// Function(payload, targets) call shape, same globalThis.__PAYLOAD/__TARGETS
// publishing convention.
//
// BD is GM-only in v1, so the non-GM GMExecutor path from the legacy
// ActionAnimationHandler is deliberately omitted — the animation always
// executes on the GM client.

import { log, warn } from "./logger.js";
import { INTENTS } from "./intents.js";
import { isBackgroundedFor, hasOtherViewers } from "./presentation-clock.js";
import { emitBattlerPose } from "./battler-pose.js";
import { skillPose } from "./battler-pose-rules.js";
import { resolveAttackTakeover, soloSpec, impactSpec } from "./attack-takeover.js";
import { stageScript, waitStaged, frameMeter } from "../action-animation/animation-stage.js";
import { createChainPresenter } from "./chain-presenter.js";
import { armImpactOffsetsCollector } from "./impact-offsets.js";
import { hpLossPlan, publishShowHpPlan, clearShowHpPlan } from "./show-hurt-rules.js";
import { SimMode } from "./sim/sim-mode.js";
import { beginAnimRun, closeAnimRun, endBelongsToRun, startBelongsToRun } from "./anim-run-scope.js";
import { moveRunsFor } from "../pseudo-animation/move-run-tracker.js";
import { CHAIN_MAX, fallbackBeatMs } from "./chain-strikes.js";
import {
  normalizeCategory, normalizeElement, summarizeOutcome, pickAttack,
  composeBeats, resolveBeats, attackImpactAt, beatsImpactAt, hasOwnAnimationRow,
} from "./action-anim-rules.js";
import { buildDefaultScript } from "./action-anim-script.js";
import { classifyActionIntent } from "./skill-intent.js";

// How long the window must be continuously hidden before we start discarding
// animations. On Windows `document.hidden` flips true for an ordinary alt-tab
// to a maximised app, so an instantaneous check would eat any animation that
// began during a one-second glance away — you would tab back to damage already
// applied and no cinematic. Waiting costs at most a few unseen animations at
// the head of a real tab-away; they still complete on their own timers.
const BACKGROUND_GRACE_MS = 4000;

// Animations are the ONE presentation surface this client runs on everyone
// else's behalf: BD executes the script GM-side and Sequencer's `.play()`
// broadcasts the result (verified: 0 of 126 authored scripts use `.locally()`
// or `.forUsers()`). So unlike the banner/card/loader surfaces — where the
// socket broadcast has already left before the local dwell — skipping playback
// here would strip the animation from the PLAYERS' screens too, and collapsing
// the damage gate would land damage early while they are still watching it.
//
// Therefore fast-forward only when nobody else is connected. With a table
// present we keep the original behaviour exactly: the script runs, the gate
// waits, the 35 s failsafe is the backstop. Slower, but never wrong.
const canFastForwardAnimation = () =>
  isBackgroundedFor(BACKGROUND_GRACE_MS) && !hasOtherViewers();

// Compiled function cache — avoids re-parsing the same animation script on
// every use. Keyed by script text (exact string), module-level singleton.
const _scriptCache = new Map();

// ── Spec resolution ─────────────────────────────────────────────────────
//
// Resolves animation parameters from an actionResult. Tries, in order:
//   1. Pre-stamped fields on ar (animationScriptRaw / animTimingMode / animTimingOffset)
//      — future-proofing: a COMPUTE handler that already fetched the item can
//        stamp these so the async fetch below is skipped entirely.
//   2. ar.skillUuid → skill item's system.props  (Skill / Spell / Item actions)
//   3. ar.weapon    → weapon item's system.props  (Attack actions)
//
// Returns { hasScript: bool, script: string, timingMode: string, timingOffset: number }.

// Values of the item's `animation_damage_timing_options` select. Exported so the
// boot dropdown sync can label them on the template. "resolve" is a PLAY-POINT,
// not a gate mode: the FSM's pre-resolve ANIMATION state skips such a script,
// and only a chain step (play_animation, action_ref = the skill) plays it — for
// a cinematic that needs something RESOLVE decides first (Element Gorge's
// random element is drawn by its apply_ae, and the drain is coloured by it).
export const ANIMATION_TIMING_OPTIONS = [
  { key: "default", value: "Default" },
  { key: "offset",  value: "Use Offset" },
  { key: "resolve", value: "Play at resolve (chain play_animation only)" },
];

// `allowDefault` — when the action has no authored script, build the default
// one (action-anim-rules.js + action-anim-script.js). Only the turn path asks
// for it (Animation.onEnter + the CONFIRM prestage, which must agree so the
// staged text matches). A `play_animation` chain step and the Anim Studio
// lookups name a skill whose OWN cinematic they want, so they never get one.
const _takeoverSpec = (t) => ({ hasScript: true, script: t.script, timingMode: "default", timingOffset: 0, playAt: "animation", claimsImpact: true,
  source: "takeover", variant: t.variant, takeover: t, casterTokenUuid: t.casterTokenUuid ?? null, targetTokenUuids: t.targetTokenUuids ?? null });

export async function resolveAnimationSpec(ar, { allowDefault = false } = {}) {
  const EMPTY = { hasScript: false, script: "", timingMode: "default", timingOffset: 0, playAt: "animation" };
  if (!ar) return EMPTY;

  // 1. Pre-stamped fields (COMPUTE handler already read the item).
  if (ar.animationScriptRaw !== undefined) {
    const spec = _buildSpec(ar.animationScriptRaw, ar.animTimingMode, ar.animTimingOffset);
    // a pre-stamped take (free_anim_ref: Gourmet Strike plays Cooking's strike take with the plan's dish)
    return ar.animVariant ? { ...spec, variant: ar.animVariant } : spec;
  }

  // 2. Skill / Spell / Item action — fetch the backing item by UUID.
  // A carrier attack (carrier-attack.js: Sonic Blow) is an Attack whose own
  // cinematic lives on the skill, not on the weapon it borrows.
  const skillUuid = ar.skillUuid ?? ar.weapon?.animationItemUuid ?? null;
  if (skillUuid) {
    try {
      const item = await fromUuid(skillUuid);
      if (item?.system?.props) {
        const p = item.system.props;
        const spec = _buildSpec(
          p.animation_script,
          p.animation_damage_timing_options,
          p.animation_damage_timing_offset,
          item.flags?.[ANIM_NS]?.animOwnsImpact === true,
        );
        if (spec.hasScript) return spec;
        // a module-borne move for the action itself (flags.animSolo.turn: Reaper's Dirges); "none" = no animation at all
        const turn = item.flags?.[ANIM_NS]?.animSolo?.turn ?? null;
        if (turn === "none") return spec;
        if (turn) {
          const borne = await soloSpec(item, turn, ar);
          // a take may name its own board (Gadgets' Alchemy: the potion's picked targets; a phantasm move: + the field's phantasms)
          if (borne) return { ...spec, hasScript: true, script: borne.script, claimsImpact: true, variant: borne.variant, ...(Array.isArray(borne.targetTokenUuids) ? { targetTokenUuids: borne.targetTokenUuids } : {}) };
        }
        if (!allowDefault) return spec;
        return (await _defaultSpec(ar, { skillItem: item })) ?? spec;
      }
    } catch (e) {
      warn("[BD Anim] resolveAnimationSpec: skill fromUuid threw", e);
    }
  }

  // 3. Attack action — try the weapon's backing item. The weapon snapshot
  //    on `ar` may carry `.uuid` (set by some TARGET paths) or `.weaponUuid`.
  //    The weapon's own script comes from its animation_script field, or —
  //    for a weapon whose template has no such field yet — the item flag
  //    `animationScript` (+ `animationTiming` / `animationOffset`).
  const weaponUuid = ar.weapon?.uuid ?? ar.weapon?.weaponUuid ?? null;
  if (weaponUuid) {
    try {
      const item = await fromUuid(weaponUuid);
      if (item?.system?.props) {
        const p = item.system.props;
        const f = item.flags?.[ANIM_NS] ?? {};
        const own = _stripHtml(p.animation_script).trim() ? p : null;
        const spec = _buildSpec(
          own ? p.animation_script : f.animationScript,
          own ? p.animation_damage_timing_options : f.animationTiming,
          own ? p.animation_damage_timing_offset : f.animationOffset,
          f.animOwnsImpact === true,
        );
        if (!allowDefault) return spec;
        // a module-borne move for the weapon's attack (flags.animSolo.turn: the Mutant's form strike, a Pilot's module);
        // the family says null when it has no take for this attacker → the takeover / default below as before
        if (!spec.hasScript && f.animSolo?.turn && f.animSolo.turn !== "none") {
          const borne = await soloSpec(item, f.animSolo.turn, ar);
          if (borne) return { ...spec, hasScript: true, script: borne.script, claimsImpact: true, variant: borne.variant, ...(Array.isArray(borne.targetTokenUuids) ? { targetTokenUuids: borne.targetTokenUuids } : {}) };
        }
        const took = await resolveAttackTakeover(ar, { ownCinematic: spec.hasScript });
        if (took && took.mode !== "impact") return _takeoverSpec(took);
        const keep = spec.hasScript ? spec : ((await _defaultSpec(ar, { weaponItem: item })) ?? spec);
        return took ? { ...keep, takeover: took } : keep;
      }
    } catch (e) {
      warn("[BD Anim] resolveAnimationSpec: weapon fromUuid threw", e);
    }
  }

  // 4. Nothing authored and no item to read (an unarmed attack): the default.
  if (allowDefault) {
    const took = await resolveAttackTakeover(ar);
    if (took && took.mode !== "impact") return _takeoverSpec(took);
    try { const keep = (await _defaultSpec(ar, {})) ?? EMPTY; return took ? { ...keep, takeover: took } : keep; }
    catch (e) { warn("[BD Anim] default animation failed", e); }
  }
  return EMPTY;
}

// ── Default action animations ───────────────────────────────────────────
//
// An Attack or Skill with no authored script gets a short default (approved
// mockup 2026-11-04): step in, one RPG Maker MV clip on the target, step back —
// by weapon category for attacks, by the skill's own effects for skills. The
// world setting picks whose actions get it. See action-anim-rules.js.

const ANIM_NS = "fabula-ultima-companion";
const DEFAULT_ANIM_SETTING = "defaultActionAnimations";

Hooks.once("init", () => {
  try {
    game.settings.register(ANIM_NS, DEFAULT_ANIM_SETTING, {
      name: "Battle: default action animations",
      hint: "Attacks, skills and spells that have no animation of their own play a short default: the actor steps in, a hit effect plays on the target, the actor steps back. Choose whose actions get it.",
      scope: "world",
      config: true,
      type: String,
      choices: { everyone: "Everyone", party: "Party only", npc: "NPCs only", off: "Off" },
      default: "everyone",
    });
  } catch (e) { warn("[BD Anim] default-animation setting registration failed", e); }
});

function _defaultsFor(ar) {
  let mode = "everyone";
  try { mode = game.settings.get(ANIM_NS, DEFAULT_ANIM_SETTING) ?? "everyone"; } catch {}
  if (mode === "off") return false;
  if (mode === "everyone") return true;
  let disp = 1;
  try {
    const tok = ar?.attacker?.tokenUuid ? fromUuidSync(ar.attacker.tokenUuid) : null;
    disp = Number(tok?.disposition ?? ar?.attacker?.disposition ?? 1);
  } catch {}
  const enemy = disp === -1;
  return mode === "npc" ? enemy : !enemy;
}

// AE template name → "buff" | "debuff" | null, from the effect's tags: the
// item's own effects first (per-skill templates), then the world's status
// library (activeEffectContainer items) — the order apply_ae resolves names in.
function _aeTagLookup(item) {
  const memo = new Map();
  const tagOf = (eff) => {
    const raw = eff?.system?.tags;
    const list = Array.isArray(raw) ? raw : (raw && typeof raw.has === "function" ? Array.from(raw) : []);
    const l = list.map((x) => String(x).trim().toLowerCase());
    return l.includes("debuff") ? "debuff" : l.includes("buff") ? "buff" : null;
  };
  return (name) => {
    if (!name) return null;
    if (memo.has(name)) return memo.get(name);
    let found = null;
    for (const eff of item?.effects ?? []) if (eff.name === name || eff.id === name) { found = eff; break; }
    if (!found) {
      for (const it of game.items ?? []) {
        if (it.type !== "activeEffectContainer") continue;
        found = (it.effects ?? []).find((e) => e.name === name) ?? null;
        if (found) break;
      }
    }
    const tag = found ? tagOf(found) : null;
    memo.set(name, tag);
    return tag;
  };
}

function _defaultResult(plan, impactAt) {
  return {
    hasScript: true,
    script: buildDefaultScript(plan),
    timingMode: "timing_offset",
    timingOffset: Math.max(0, Math.round(impactAt)),
    playAt: "animation",
    source: "default",
    // every default plays its own weapon / element hit sound
    claimsImpact: true,
    defaultLabel: plan.label,
  };
}

async function _defaultSpec(ar, { skillItem = null, weaponItem = null } = {}) {
  if (!_defaultsFor(ar)) return null;
  const kind = String(ar?.kind ?? "");
  const outcome = summarizeOutcome(ar?.perTargetResults);
  const strikes = ar?.chainPlan && !ar.chainPlan.single ? (ar.chainPlan.strikes?.length ?? 1) : 1;

  if (kind === "Attack") {
    const w = ar.weapon ?? {};
    const wp = weaponItem?.system?.props ?? {};
    // animWeaponType (NPC pseudo-weapon): the family the CLIP uses, without an
    // action_weapon_category label, so tagging a monster attack never changes its look.
    const category = normalizeCategory(("animWeaponType" in w ? w.animWeaponType : w.weaponType) || wp.weapon_type || wp.category);
    const element = normalizeElement(w.damageType || wp.type_damage);
    const preset = String(wp.attack_anim_preset ?? weaponItem?.flags?.[ANIM_NS]?.attackAnimPreset ?? "").trim() || null;
    // An attack item that carries visible effects of its own (an NPC bite
    // that poisons) plays them as beats after the hit.
    if (weaponItem && !preset && strikes === 1) {
      const c = composeBeats({ ...wp, type_damage: element }, { aeTagOf: _aeTagLookup(weaponItem), intent: "harmful" });
      if (c.beats.length > 1) {
        const beats = resolveBeats(c.beats, { outcome, element, attackLike: true });
        const label = `Attack ${weaponItem.name}: ${beats.map((b) => b.k).join(" + ")} (${outcome})`;
        return _defaultResult({ mode: "beats", attackLike: true, beats, key: "atk-beats", label }, beatsImpactAt(beats, { attackLike: true }));
      }
    }
    // A Chain's strikes carry their own crits; its base clip is the plain one.
    const pickOutcome = strikes > 1 && outcome === "crit" ? "hit" : outcome;
    const attack = pickAttack({ category, element, outcome: pickOutcome, preset });
    const label = `Attack ${category} · ${element} · ${pickOutcome}${preset ? " · preset " + preset : ""}${strikes > 1 ? " · chain " + strikes : ""}`;
    return _defaultResult({ mode: "attack", attack, key: "atk", label }, attackImpactAt(attack, { strikes }));
  }

  // Item (approved mockup Item tab, 2026-11-04): FF style — a short step, a
  // use-glint at the hand, the effect on the target. Only an item that deals
  // damage is shown: its own icon is thrown, spinning, at the target.
  if (kind === "Item" && skillItem) {
    const p = skillItem.system?.props ?? {};
    if (hasOwnAnimationRow(p)) return null;   // Phoenix Feather plays "FX: Revive"
    // an item's effect lives in its rows; a rowless copy (a shop / folder stub)
    // must not read its default "Physical" type as a thrown damage item
    if (!Object.values(p.effect_table ?? {}).some((r) => r && !r.$deleted)) return null;
    const intent = ar.actionIntent ?? classifyActionIntent(skillItem);
    const c = composeBeats(p, { aeTagOf: _aeTagLookup(skillItem), intent });
    const element = normalizeElement(p.type_damage);
    const beats = resolveBeats(c.beats, { outcome, element, itemLike: true });
    if (!beats.length) return null;
    const thrown = beats.some((b) => b.k === "damage");
    const icon = ar.skillImg ?? skillItem.img ?? null;
    const label = `Item ${ar.skillName ?? skillItem.name}: ${beats.map((b) => `${b.k}→${b.to}`).join(" + ")}${thrown ? " (thrown)" : ""}`;
    return _defaultResult({ mode: "item", beats, item: { thrown, icon }, key: "item", label }, beatsImpactAt(beats, { item: { thrown } }));
  }

  if (kind === "Skill" && skillItem) {
    const p = skillItem.system?.props ?? {};
    const st = String(p.skill_type ?? "").trim().toLowerCase();
    if (!["attack", "spell", "active", "skill"].includes(st)) return null;
    if (hasOwnAnimationRow(p)) return null;   // its chain plays an animation of its own
    const intent = ar.actionIntent ?? classifyActionIntent(skillItem);
    const c = composeBeats(p, { aeTagOf: _aeTagLookup(skillItem), intent });
    const element = normalizeElement(p.type_damage);
    const attackLike = st === "attack";
    const beats = resolveBeats(c.beats, { outcome, element, attackLike });
    if (!beats.length) return null;   // a neutral action with nothing to show
    const label = `${skillItem.name}: ${beats.map((b) => `${b.k}→${b.to}`).join(" + ")} (${outcome})`;
    return _defaultResult({ mode: "beats", attackLike, beats, key: "skill", label }, beatsImpactAt(beats, { attackLike }));
  }
  return null;
}

// Strip HTML tags produced by Foundry's ProseMirror/TipTap rich-text editor.
// The animation_script CSB field is a rich-text area: each source line is
// wrapped in a <p>...</p>. We must convert </p> and <br> to newlines BEFORE
// stripping tags — otherwise textContent concatenates all lines into one,
// turning the leading // comment into a single-line comment that swallows the
// entire rest of the script.
function _stripHtml(html) {
  const raw = String(html ?? "")
    .replace(/<\/p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  if (typeof document !== "undefined") {
    const el = document.createElement("div");
    el.innerHTML = raw;
    return el.textContent ?? el.innerText ?? "";
  }
  // Fallback for non-browser environments (tests).
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/&gt;/g, ">").replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// claimsImpact: the script plays its own hit sound, so BD's damage number drops
// its impact + hit sound (hit-sound-rules.js). Authored scripts opt in with the
// item flag `animOwnsImpact`; every default animation claims.
function _buildSpec(rawScript, rawMode, rawOffset, claimsImpact = false) {
  const script = _stripHtml(rawScript).trim();
  // Reject empty strings and the legacy placeholder sentinel (same check as
  // ActionAnimationHandler's isPlaceholderScript).
  if (!script || /insert your sequencer animation here/i.test(script)) {
    return { hasScript: false, script: "", timingMode: "default", timingOffset: 0, playAt: "animation", claimsImpact: false };
  }
  return {
    hasScript: true,
    script,
    claimsImpact: !!claimsImpact,
    timingMode:   _parseTimingMode(rawMode),
    timingOffset: _parseTimingOffset(rawOffset),
    // "animation" = the FSM's ANIMATION state (default); "resolve" = only a
    // chain play_animation step plays it (see ANIMATION_TIMING_OPTIONS).
    playAt: String(rawMode ?? "").trim().toLowerCase() === "resolve" ? "resolve" : "animation",
  };
}

function _parseTimingMode(raw) {
  const s = String(raw ?? "default").trim().toLowerCase();
  return (s === "offset" || s === "timing_offset") ? "timing_offset" : "default";
}

function _parseTimingOffset(raw) {
  const n = Number(raw ?? 0);
  return (Number.isFinite(n) && n >= 0) ? n : 0;
}

// ── Preload URL extraction ──────────────────────────────────────────────
//
// Scans actor skill items for the `animation_preload_urls` template field
// (comma- or newline-separated URL list). Content authors list the Sequencer
// effect paths their animation script references here so they can be warmed
// during the PREP curtain, eliminating the first-use network hitch.
//
// TODO (future): Also parse `animation_script` fields via regex to extract
// .file("...") Sequencer calls automatically, removing the need for a
// separate URL list. Regex-scraping arbitrary JS is fragile, so it is
// deferred; `animation_preload_urls` is the stable explicit contract for now.
export function extractAnimationUrlsFromActors(actorDocs) {
  const urls = new Set();
  for (const actor of (actorDocs ?? [])) {
    for (const item of (actor?.items?.contents ?? [])) {
      const raw = String(item?.system?.props?.animation_preload_urls ?? "").trim();
      if (!raw) continue;
      for (const url of raw.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)) {
        urls.add(url);
      }
    }
  }
  return Array.from(urls);
}

// ── Damage gate ─────────────────────────────────────────────────────────
//
// Mirrors the timing logic from ActionAnimationHandler:
//   "default"       → await oni:animationEnd  (script fires this when done)
//   "timing_offset" → await oni:animationStart then wait offsetMs
// A wall-clock failsafe resolves the promise if neither hook arrives within
// timeoutMs (matching the 35 s ANIMATION state FSM timeout with some margin).

function waitForDamageMoment(timingMode, timingOffset, { timeoutMs = 35000, runId = null, casterTokenUuid = null } = {}) {
  const casterId = String(casterTokenUuid ?? "").split(".Token.").pop() || null;
  if (timingMode === "timing_offset") {
    return new Promise((resolve) => {
      let started = false;
      let offsetTimer = null;
      let failSafe = null;

      const cleanup = () => {
        Hooks.off("oni:animationStart", onStart);
        if (offsetTimer) clearTimeout(offsetTimer);
        if (failSafe)   clearTimeout(failSafe);
      };

      // Scoped to the run (anim-run-scope.js): a start from another run / concurrent cinematic must not
      // start this action's offset clock.
      const onStart = (evtPayload) => {
        if (started) return;
        if (!startBelongsToRun(evtPayload, runId)) return;
        started = true;
        if (timingOffset <= 0) { cleanup(); resolve(); return; }
        offsetTimer = setTimeout(() => { cleanup(); resolve(); }, timingOffset);
      };

      Hooks.on("oni:animationStart", onStart);
      failSafe = setTimeout(() => { cleanup(); resolve(); }, timeoutMs);
    });
  }

  // Default: oni:animationEnd
  return new Promise((resolve) => {
    let done = false;
    let timer;

    const cleanup = () => {
      Hooks.off("oni:animationEnd", onEnd);
      clearTimeout(timer);
    };

    // Scoped to the run that armed it (anim-run-scope.js): a stale end from an
    // earlier show must not resolve this action's gate.
    const onEnd = (evtPayload) => {
      if (done) return;
      const src = evtPayload?.sourceTokenId ?? null;
      if (casterId && src && src !== casterId) return; // another caster's end — ignore (id-less/legacy stays accepted)
      if (!endBelongsToRun(evtPayload, runId)) return;
      done = true;
      cleanup();
      resolve();
    };

    Hooks.on("oni:animationEnd", onEnd);
    timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    }, timeoutMs);
  });
}

// ── Script compiler ─────────────────────────────────────────────────────

function compileScript(script) {
  let fn = _scriptCache.get(script);
  if (!fn) {
    // `Audio` inside a script is the one that follows the player's volume (shared/volume-link.js).
    fn = new Function("payload", "targets", "Audio", '"use strict";\n' + script);
    _scriptCache.set(script, fn);
  }
  return fn;
}

// ── Shared script-execution core ─────────────────────────────────────────
//
// Compiles + runs an animation script the way BD does: publishes the
// ActionAnimationHandler-shape `payload`/`targets`, bridges BD's caster +
// targets onto Foundry's canvas selection / user targeting (legacy scripts read
// canvas.tokens.controlled[0] / game.user.targets), runs the script, restores
// selection, and awaits the damage gate.
//
// This is the single source of truth shared by:
//   - playDirectorAnimation (FSM path: adds the abort controller + INTERNAL_DONE)
//   - previewAnimation      (Anim Studio bench: no director, no damage, no FSM)
//
// `abortPromise` (optional) races the gate so the FSM's skipAnimation() can
// collapse it early. Returns nothing; resolves when the gate resolves.

async function executeAnimationScript({
  script,
  timingMode,
  timingOffset,
  casterTokenUuid,
  targetTokenUuids,
  outcomes = null,
  abortPromise = null,
  timeoutMs = 35000,
  stageJob = undefined,
  strikes = null,
  variant = null,
  runId = null,
  hpPlan = null,
  fragmentPlan = null,
}) {
  // Which run this is (anim-run-scope.js). A caller that armed an end-watch passes its id;
  // a caller with none (Anim Studio preview / bench) is UNSCOPED (null: legacy-accepting) —
  // never the "current" run, which may already be settled and would reject every id-less end.
  const animRunId = runId ?? null;
  // Backgrounded window with nobody else connected: don't run the script at
  // all. Sequencer would only queue effects that burst-replay on refocus — the
  // exact symptom this avoids — and the gate would stall on its failsafe
  // meanwhile. Return immediately so the caller advances to RESOLVE and the
  // damage still lands on time. See canFastForwardAnimation for why the
  // other-viewers check is not optional.
  if (canFastForwardAnimation()) {
    log("[BD Anim] window hidden + no other viewers — skipping playback, advancing straight through the gate");
    return { ran: false };
  }

  // Resolve token placeables for the `targets` argument. Scripts typically
  // call target.position, target.center, etc. on the placeable.
  const targets = (targetTokenUuids ?? []).map((u) => {
    const id = String(u ?? "").split(".Token.").pop();
    return id ? (canvas?.tokens?.get?.(id) ?? null) : null;
  }).filter(Boolean);

  // Payload shape that mirrors what ActionAnimationHandler publishes so
  // existing animation scripts' PAYLOAD references resolve correctly.
  const payload = {
    sourceTokenUuid:  casterTokenUuid ?? null,
    casterTokenUuid:  casterTokenUuid ?? null,
    targetTokenUuids: targetTokenUuids ?? [],
    // Legacy aliases — existing animation scripts use targetTokenIds / targets[].tokenUuid
    // via their pickTargetsFromPayload helpers. UUIDs are valid input to resolveToken.
    targetTokenIds: targetTokenUuids ?? [],
    targets: (targetTokenUuids ?? []).map((u) => ({
      tokenUuid: u,
      tokenId: String(u ?? "").split(".Token.").pop(),
    })),
    animationScriptRaw: script,
    animation_damage_timing_options: timingMode,
    animation_damage_timing_offset:  timingOffset,
    // Per-target accuracy outcome, [{ tokenUuid, hit, crit, total, fumble, amount, element, affinity }] (total / fumble = the card's one Accuracy Check; amount / element / affinity = the planned damage), when the caller
    // knows it. The accuracy roll is settled before ANIMATION runs, so the FSM
    // fills this from the action result; the Anim Studio bench fills it from its
    // Outcome selector, which is how a miss cinematic gets rehearsed outside
    // combat. `null` means "unknown" — a branching script should assume a hit,
    // which is what every script did before this field existed.
    outcomes: outcomes ?? null,
    // Chain N: the planned strikes, [{ index, roll, outcomes:[{ tokenUuid, kind,
    // amount, isCrit, … }] }], in order. Each `oni.hit()` reveals the next one.
    // Forward it into pseudo.play params (`params.strikes`) and the inner script
    // reads it as `oni.strikes` — e.g. whiff on a miss, gold flash on a crit.
    // null when the action is not a Chain.
    strikes: strikes ?? null,
    // Which take of a multi-take script to play: the `#variant` suffix of a
    // play_animation row's action_ref ("Bane Oils#slow:beast"). null = default take.
    variant: variant ?? null,
    // The run's id: an emitter that copies it onto oni:animationEnd as `animRunId`
    // is matched exactly; one that does not is matched while this run is current.
    animRunId,
    // Soul Confluence { recipientId, donorIds, remnantIds } / Soul Strike { fragmentId }: the host's plan (soul-tithe.js
    // fragmentPlanForAction), so every client shows the fragment the engine acts on. null = the show derives its own (studio recorder).
    fragmentPlan: fragmentPlan ?? null,
  };

  const fn = compileScript(script);

  // Everything the script names is made ready to draw on every client first
  // (animation-stage.js): uploaded to the GPU, webm decoders awake. A caller
  // that staged earlier (CONFIRM) passes its job; otherwise it starts now. The
  // wait is capped, so a slow client costs at most a short pause, never a stall.
  const staged = await waitStaged(stageJob !== undefined ? stageJob : stageScript(script));
  if (staged?.timedOut) log("[BD Anim] staging not acked by every client in time — playing anyway", staged);

  // Race the normal gate against the (optional) abort signal so skipAnimation()
  // resolves the gate immediately without needing a separate state transition.
  //
  // ⚠ Deliberately NOT raced against "window became hidden". An animation that
  // is ALREADY IN FLIGHT is left to finish on its own terms: tabbing away then
  // collapsing the gate would apply damage at the moment of the tab-away rather
  // than at the scripted impact frame, and on return you would watch a stale
  // cinematic play over a state that had already moved on.
  //
  // Letting it run costs far less than it looks like it should, because nothing
  // here is frozen — only unrendered. Measured on a genuinely hidden window:
  // `new Sequence().wait(500).play()` resolves in ~1965 ms (the 1 s setTimeout
  // clamp, ~4x), NOT never. So the 35 s failsafe is very nearly a dead path and
  // the real cost is a few seconds on the one animation that was mid-flight.
  // Every action AFTER it starts hidden and is skipped outright by
  // canFastForwardAnimation() above.
  const gate = waitForDamageMoment(timingMode, timingOffset, { timeoutMs, runId: animRunId, casterTokenUuid });
  const gatePromise = abortPromise ? Promise.race([gate, abortPromise]) : gate;

  // Publish globals for animation scripts that read __PAYLOAD / __TARGETS
  // (the convention the legacy ActionAnimationHandler established).
  const prevPayload = globalThis.__PAYLOAD;
  const prevTargets = globalThis.__TARGETS;
  globalThis.__PAYLOAD = payload;
  globalThis.__TARGETS = targets;
  // Bridge BD's caster + card targets onto Foundry's canvas selection / targeting
  // for the duration of the animation. Legacy animation scripts (written for the
  // pre-BD action system) read `canvas.tokens.controlled[0]` for the SOURCE and
  // `game.user.targets` for the TARGETS — neither of which BD sets (it drives the
  // caster/targets through its card, not the canvas selection). Without this they
  // bail ("select a token first" / "target at least 1 token first"). Saved + restored.
  const prevUserTargetIds = Array.from(game.user?.targets ?? []).map((t) => t.id);
  const prevControlledIds = (canvas?.tokens?.controlled ?? []).map((t) => t.id);
  const animTargetIds = targets.map((t) => t?.id).filter(Boolean);
  const casterId = String(casterTokenUuid ?? "").split(".Token.").pop();
  const casterTok = casterId ? (canvas?.tokens?.get?.(casterId) ?? null) : null;
  try { if (animTargetIds.length) game.user?.updateTokenTargets(animTargetIds); }
  catch (e) { warn("[BD Anim] target bridge (set) threw", e); }
  try { if (casterTok) casterTok.control({ releaseOthers: true }); }
  catch (e) { warn("[BD Anim] caster control bridge (set) threw", e); }
  const meter = frameMeter(`anim:${casterTok?.name ?? "?"}`);
  // The planned per-target HP loss (show-hurt-rules.js), read by pseudo.play
  // into the show's message until this run's gate: a show then poses a PC hurt
  // at the visible contact only when the hit takes HP. Cleared at the gate.
  const hpPlanSlot = hpPlan ? publishShowHpPlan(hpPlan, animRunId) : null;
  try {
    const result = fn(payload, targets, globalThis.FUVolume?.Audio ?? globalThis.Audio);
    if (result && typeof result.then === "function") await result;
  } catch (e) {
    warn("[BD Anim] animation script threw", e);
  } finally {
    globalThis.__PAYLOAD = prevPayload;
    globalThis.__TARGETS = prevTargets;
    try { game.user?.updateTokenTargets(prevUserTargetIds); }
    catch (e) { warn("[BD Anim] target bridge (restore) threw", e); }
    try {
      if (casterTok) {
        canvas?.tokens?.releaseAll?.();
        for (const id of prevControlledIds) canvas?.tokens?.get?.(id)?.control?.({ releaseOthers: false });
      }
    } catch (e) { warn("[BD Anim] caster control bridge (restore) threw", e); }
  }

  try { await gatePromise; }
  finally { clearShowHpPlan(hpPlanSlot); }
  // up to the damage moment: most scripts return at once and run on via the
  // per-client pseudo script, which is metered on its own (pseudo:<scriptId>)
  meter.stop({ staged });
  return { ran: true };
}

// ── True-end watch ──────────────────────────────────────────────────────
//
// The damage gate is NOT the end of a cinematic. Under "timing_offset" it
// resolves at the impact frame, and a script's return-home motion (Kalina's
// dives: ~1 s of jump-back + slide after a 1650 ms drop-stop) keeps playing
// after it. `oni:animationEnd` is the TRUE end — every offset-mode script in
// the corpus emits it at its last line (censused 2026-09-20; the one script
// that never emits is the Training Dummy's dev probe).
//
// Both runners arm this BEFORE the script runs so the emit is never missed,
// let the gate resolve so damage lands at impact, then hand the watch to their
// caller to await AFTER the damage is applied: the round_end reaction path via
// ctx.pendingAnimations (firePreAcceptedCandidate), the FSM turn path via
// director.ctx.animationEnd (RESOLVE). Under "default" timing the gate IS the
// end, so the watch has already settled by the time anyone awaits it.
//
// `oni:animationEnd` is a GLOBAL hook — a concurrent cinematic (undying /
// blackest night, another actor's animation) could fire one during the wait.
// The watch is scoped to THIS caster: a conforming outer script emits
// `sourceTokenId = caster token id`. A payload without that field (a
// non-conforming script) is accepted so nothing hangs; the failsafe (matching
// the 35 s ANIMATION timeout) is the final backstop.
//
// No hidden-window collapse: this promise gates the turn / round advance, so
// cutting it short on a tab-away would advance mid-cinematic. The script's own
// timers keep running while hidden (clamped), so the emit still arrives.
function armAnimationEndWatch(casterTokenUuid, { timeoutMs = 35000, actionId = null } = {}) {
  // Per-caster run (anim-run-scope.js): a nested run by ANOTHER caster must not steal this
  // run's id-less end; the run closes when the watch settles.
  const runId = beginAnimRun(actionId, casterTokenUuid);
  const casterId = String(casterTokenUuid ?? "").split(".Token.").pop() || null;
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  let settled = false;
  let failsafe = null;
  const settle = () => {
    if (settled) return;
    settled = true;
    Hooks.off("oni:animationEnd", onEnd);
    Hooks.off("oni:animationStart", onStart);
    if (failsafe) clearTimeout(failsafe);
    closeAnimRun(runId);
    resolve();
  };
  const onEnd = (evtPayload) => {
    const src = evtPayload?.sourceTokenId ?? null;
    if (casterId && src && src !== casterId) return; // a different animation's end — ignore
    if (!endBelongsToRun(evtPayload, runId)) return; // an earlier run's late end — ignore
    // A move-engine script ends its gate at the FIRST hit and plays on (a barrage, the return home): the action is over
    // when the caster's run here is (move-run-tracker.js). The failsafe above still caps the wait.
    const playing = moveRunsFor(casterTokenUuid);
    // Close this run NOW (not at settle): an open run with no listener keeps claiming every later id-less end of the
    // same caster (anim-run-scope.js endBelongsToRun), so an OUTER show's end (e.g. Create Phantasm: Strike while
    // Spellweave's nested move-engine play_animation runs) was swallowed and the outer watch hung to the 45 s failsafe
    // (run 7, 2026-12-13: 12 of 12 casts; tools/handoffs/phantasm-tail-hunt.md). settle() closing it again is a no-op.
    if (playing) { Hooks.off("oni:animationEnd", onEnd); closeAnimRun(runId); playing.then(settle, settle); return; }
    settle();
  };
  // Records which run an id-less start belongs to (anim-run-scope.js) even under "default"
  // timing, where no gate listens to starts: an id-less end only goes to a run that started.
  const onStart = (evtPayload) => {
    const src = evtPayload?.sourceTokenId ?? null;
    if (casterId && src && src !== casterId) return;
    startBelongsToRun(evtPayload, runId);
  };
  Hooks.on("oni:animationEnd", onEnd);
  Hooks.on("oni:animationStart", onStart);
  failsafe = setTimeout(settle, timeoutMs);
  return { promise, settle, settled: () => settled, runId };
}

// ── Main runner ─────────────────────────────────────────────────────────
//
// Called from AnimationState.onEnter. Runs the animation script, awaits the
// damage gate, then enqueues INTERNAL_DONE so the FSM advances to RESOLVE.
//
// Sets director.ctx.animationController = { playing: true, abort: fn } for the
// duration so `director.isAnimationPlaying` returns true and
// `director.skipAnimation()` can abort early.
//
// The script receives `payload` and `targets` matching the
// ActionAnimationHandler convention. globalThis.__PAYLOAD / __TARGETS are also
// published so animation scripts that reference those globals continue to work.

// The accuracy roll is settled by the time ANIMATION runs, so the per-target
// hit/miss is readable here and can ride the payload. A script that branches on
// the outcome (Crysta's Zero Power) then reads ONE field instead of reaching
// into the live director — which is also what lets the Anim Studio bench forge
// the branch without a per-script CFG switch. Returns null when there is nothing
// to report, so "unknown" stays distinguishable from "everything missed".
function outcomesFromDirector(director) {
  try {
    const ar = director?.ctx?.actionResult;
    const rows = ar?.perTargetResults;
    if (!Array.isArray(rows) || !rows.length) return null;
    // A separate Chain hits a target when ANY of its strikes landed — not just
    // strike 1. A one-roll Chain's verdict is the card's own.
    const chain = ar?.chainPlan && !ar.chainPlan.single ? (ar.chainPlan.perTarget ?? null) : null;
    // The card's Accuracy Check (one roll per action): a script whose look depends on
    // the roll itself (Gunblade's odd-total fire) reads total / fumble instead of
    // guessing. total is null when the action had no roll.
    const total = Number.isFinite(Number(ar?.roll?.total)) && ar?.roll?.total != null ? Number(ar.roll.total) : null;
    const fumble = !!ar?.roll?.isFumble;
    return rows.map((r) => {
      const t = chain ? chain[r?.tokenUuid] : null;
      return {
        tokenUuid: r?.tokenUuid ?? null,
        total,
        fumble,
        // The PLANNED damage as the action result holds it when ANIMATION starts: amount,
        // its element, the target's affinity code (VU / RS / IM / AB / NE). Reactions folded
        // in before ANIMATION are included (Gunblade's +10 Fire: 23 fire); anything RESOLVE
        // still changes is not. move-engine's RESULT shape reads these.
        amount: typeof r?.damage === "number" ? r.damage : null,
        element: String(r?.element ?? ar?.damageType ?? ar?.damage?.element ?? ar?.weapon?.damageType ?? "").toLowerCase() || null,
        affinity: r?.affinity ?? null,
        // A card target no strike went to (a seek / random / volley Chain keeps
        // every target on the card) was not hit — its row is strike 1's verdict
        // against it, which never happened.
        hit: t ? t.landed > 0 : (chain ? false : !!r?.hit),
        crit: t ? t.crits > 0 : (chain ? false : !!r?.crit),
      };
    });
  } catch (e) {
    warn("[BD Anim] could not read per-target outcomes", e);
    return null;
  }
}

// The HP-loss plan for this action's show (show-hurt-rules.js hpLossPlan, the
// same per-target reads as outcomesFromDirector above). Never in a balance sim: it
// holds no pose (a watched sim plans, as real play does). null = no plan = the
// hurt pose stays at the number.
function showHpPlanFor(director) {
  if (SimMode.stripsPresentation) return null;
  try { return hpLossPlan(director?.ctx?.actionResult); }
  catch (e) { warn("[BD Anim] could not plan show HP loss", e); return null; }
}

// ── Staging ahead of ANIMATION ──────────────────────────────────────────
//
// CONFIRM starts staging the action's animation on every client while the
// card is up (the player reading it hides the work); ANIMATION then usually
// finds it done. Kept off director.ctx on purpose: ctx is persisted.
const _prestaged = new WeakMap();   // director -> { script, job, at }
// past this the decoders a stage woke may be idle again: stage afresh
const PRESTAGE_FRESH_MS = 20000;

export function prestageAnimation(director, ar) {
  if (!director || !ar) return;
  const entry = { script: null, job: null, at: Date.now() };
  entry.job = resolveAnimationSpec(ar, { allowDefault: true }).then((spec) => {
    if (!spec.hasScript || spec.playAt === "resolve") return null;
    entry.script = spec.script;
    return stageScript(spec.script);
  }).catch((e) => { warn("[BD Anim] prestage threw", e); return null; });
  _prestaged.set(director, entry);
}

function takePrestaged(director, script) {
  const pre = _prestaged.get(director);
  _prestaged.delete(director);
  if (!pre || pre.script !== script || Date.now() - pre.at > PRESTAGE_FRESH_MS) return undefined;
  return pre.job;
}

export async function playDirectorAnimation({ spec, director, casterTokenUuid, targetTokenUuids }) {
  const { script, timingMode, timingOffset, variant = null } = spec;

  // True-end watch, armed before the script runs (see armAnimationEndWatch).
  // Skip Animation is the GM saying "get on with it": it collapses the gate
  // AND settles this, so RESOLVE never waits on a cinematic the GM skipped.
  // Which action this run belongs to — the closing INTERNAL_DONE only advances
  // the ANIMATION of the SAME action.
  const _actionId = director.ctx?.actionResult?._instanceId ?? null;
  const endWatch = armAnimationEndWatch(casterTokenUuid, { timeoutMs: 45000, actionId: _actionId });

  // Chain N: the strikes are revealed one by one on the script's `oni.hit()`
  // cues, so the presenter listens from before the script starts. A script
  // without cues falls back to a beat from the damage moment (chain-presenter).
  const chainPlan = director.ctx.actionResult?.chainPlan ?? null;
  const presenter = chainPlan ? createChainPresenter(chainPlan, {
    causeTokenUuid: casterTokenUuid,
    // read live: a script that never ran (fast-forward) drops the claim below
    impactClaimed: () => !!director.ctx?.animClaimsImpact,
  }) : null;
  presenter?.arm();

  // Per-target impact offsets (impact-offsets.js): a script whose hits land one
  // after another reports, before its gate, how long after the gate each
  // target's impact lands (oni.impactOffsets). Heard from the acting GM's own run
  // of the script, like the Chain cues; handed to RESOLVE below. A Chain is
  // presented strike by strike instead, so it does not listen.
  const offsetCollector = chainPlan ? null : armImpactOffsetsCollector({ casterTokenUuid });

  // Abort mechanism: calling abortResolve() collapses the gate Promise.race.
  let abortResolve;
  const abortPromise = new Promise((res) => { abortResolve = res; });
  let aborted = false;
  const abort = () => {
    aborted = true; endWatch.settle(); presenter?.flush(); abortResolve();
    // Skip Animation: the show-hurt controller starts no new contact holds for this run (GM-local; players
    // are covered by its "number already landed" refusal).
    try { Hooks.callAll("oni:showAborted", { runId: endWatch.runId }); } catch (_e) { /* cosmetic only */ }
  };

  director.ctx.animationController = { playing: true, abort };

  // A learned spell (Spell Mimic): the source creature's ghost rises behind the Chimerist first, and fades at the monster
  // animation's hit (chimerist/mimic-anim.js). Its own start / end carry its own run id: this run's gate never takes them.
  let echo = null;
  if (!canFastForwardAnimation()) {
    try {
      const su = director.ctx?.actionResult?.skillUuid ?? null;
      const item = su ? await fromUuid(su).catch(() => null) : null;
      if (item?.flags?.[ANIM_NS]?.mimic?.learned) {
        const M = await import("../chimerist/mimic-anim.js");
        const starting = M.echoStart({ item, casterTokenUuid, targetTokenUuids });
        echo = await Promise.race([starting, abortPromise.then(() => null)]);
        if (!echo) starting.then((h) => h?.release?.()).catch(() => {});   // Skip Animation while it rose: let it go at once
      }
    } catch (e) { warn("[BD Anim] Spell Mimic echo failed (the spell plays without it)", e); echo = null; }
  }

  let ran = false;
  try {
    let fragmentPlan = null;
    if (/soul-confluence|soul-strike/.test(String(script))) {
      try { fragmentPlan = await (await import("../conflict-event/events/soul-tithe.js")).fragmentPlanForAction(director); }
      catch (e) { warn("[BD Anim] fragment plan failed (the show derives its own)", e); }
    }
    const r = await executeAnimationScript({
      script, timingMode, timingOffset,
      casterTokenUuid, targetTokenUuids,
      outcomes: outcomesFromDirector(director),
      abortPromise, timeoutMs: 35000, runId: endWatch.runId,
      stageJob: takePrestaged(director, script),
      strikes: chainPlan?.strikes ?? null,
      variant,
      hpPlan: showHpPlanFor(director),
      fragmentPlan,
    });
    ran = !!r?.ran;
    // Nothing played (hidden window, no viewers): nothing owns the hit sound.
    if (!ran && director.ctx) director.ctx.animClaimsImpact = false;
    log("[BD Anim] gate resolved — advancing to RESOLVE");
  } catch (e) {
    warn("[BD Anim] playDirectorAnimation threw", e);
  } finally {
    director.ctx.animationController = null;
    try { echo?.release?.(); } catch (e) { warn("[BD Anim] Spell Mimic echo release threw", e); }
    // The gate has resolved: what the script reported by now is this action's
    // staggered impact plan. Nothing played (fast-forward) or Skip Animation =
    // present every target at once, as before.
    const heard = offsetCollector?.stop() ?? null;
    if (director.ctx) {
      director.ctx.animImpactOffsets = (heard && ran && !aborted && _actionId != null)
        ? { actionId: _actionId, offsets: heard } : null;
      if (director.ctx.animImpactOffsets) log(`[BD Anim] staggered impacts reported: ${JSON.stringify(heard)}`);
    }
  }

  // Chain N: the damage moment has come. Strikes the cues have not revealed yet
  // go out on the beat; the TRUE end flushes whatever is still hidden; nobody
  // watching (hidden window, no viewers) means nothing is shown at all. RESOLVE
  // writes HP only after the last strike is out, so the HUD never runs ahead.
  if (presenter) {
    try {
      if (!ran && canFastForwardAnimation()) {
        presenter.skip();
      } else {
        const endAlreadyPassed = endWatch.settled();
        presenter.startFallback();
        if (!endAlreadyPassed) endWatch.promise.then(() => presenter.flush()).catch(() => {});
      }
      const cap = (chainPlan.strikes?.length ?? 1) * ((Number(chainPlan.beatMs) || 550) + 200) + 8000;
      await Promise.race([presenter.done, new Promise((r) => setTimeout(r, cap))]);
      if (!presenter.finished) {
        presenter.flush();
        await Promise.race([presenter.done, new Promise((r) => setTimeout(r, 2000))]);
      }
      if (ran && !aborted) warnUncuedChain(script, chainPlan, presenter, director.ctx.actionResult);
    } catch (e) { warn("[BD Anim] Chain presenter threw", e); }
  }

  // Hand the tail to the FSM. RESOLVE applies damage at the gate moment (as
  // before), then awaits ctx.animationEnd so the reaction window / TURN_END /
  // the next round's banner never start while the return-home motion is still
  // on screen. Nothing to wait for when the script never ran (fast-forward)
  // or has already ended (default timing, skip, failsafe).
  if (ran && !endWatch.settled()) director.ctx.animationEnd = endWatch;
  else endWatch.settle();

  // Always advance — even on error or abort, RESOLVE must run to apply damage.
  // But only out of THIS action's ANIMATION: when the state was already left
  // (its 35 s timeout on a script that never ends, a STOP), the FSM is past it,
  // and a late INTERNAL_DONE would advance whatever state it is in now —
  // RESOLVE mid-write, or the reaction window. (A Chain's presenter can hold
  // this call past the gate, which makes the window wider; the race predates it.)
  if (director.state === "ANIMATION" && director.ctx?.actionResult?._instanceId === _actionId) {
    director.enqueue({ type: INTENTS.INTERNAL_DONE });
  } else {
    log(`[BD Anim] ANIMATION already left (now ${director.state}) — not advancing again`);
  }
}

// A Chain whose script never called oni.hit() played its strikes on the fixed
// beat, not on its contact frames. Say so once per script per session, so the
// author knows which animation wants cues (Anim Studio: verify --chain N).
const _uncuedWarned = new Set();
function warnUncuedChain(script, plan, presenter, ar) {
  const n = plan?.strikes?.length ?? 0;
  if (n < 2 || presenter.cues > 0 || _uncuedWarned.has(script)) return;
  _uncuedWarned.add(script);
  const name = ar?.skillName ?? ar?.weapon?.name ?? "this action";
  warn(`[BD Anim] Chain ${n}: "${name}" has no oni.hit() cues — its strikes played on the fixed `
    + `${Number(plan.beatMs) || 550} ms beat. Call oni.hit() on each contact frame of the inner script.`);
}

// ── Reaction-path play (round_end guest actions, etc.) ───────────────────
//
// Play a skill ITEM's authored animation_script for a caster→targets, awaiting
// the SAME damage-timing gate the FSM ANIMATION state uses, then return. Unlike
// playDirectorAnimation there is NO director / FSM / INTERNAL_DONE — this is for
// effect-engine callers (the `play_animation` effect_kind) that run OUTSIDE a
// turn, e.g. a round_end reaction. Chaining a deal_damage AFTER this makes the
// hit land at the script's impact moment, exactly like a turn action. Reuses
// resolveAnimationSpec (spec from the item's props) + executeAnimationScript
// (script run + selection bridge + gate). Returns { played: bool, reason? }.
// stageJob (optional, adaptive BGM step 4b): the caller staged this item's script
// itself BEFORE the call (soul-tithe.js playArmyShow stages the Army show, then
// times the music on the call): null = already staged, play without staging
// again; a stageScript() job = wait for that one. undefined (every other caller)
// = stage now, as before.
export async function playSkillAnimation({ skillUuid, casterTokenUuid, targetTokenUuids = [], variant = null, impactPicks = undefined, stageJob = undefined } = {}) {
  if (!skillUuid) return { played: false, reason: "no-skill" };
  let spec = await resolveAnimationSpec({ skillUuid });
  // module-borne moves (attack-takeover-anims.js): a takeover's effect-only play, or a move that plays alone
  {
    const it = await fromUuid(skillUuid).catch(() => null);
    const borne = impactPicks !== undefined ? await impactSpec(it, impactPicks) : spec.hasScript ? null : await soloSpec(it, variant);
    if (impactPicks !== undefined && !borne) return { played: false, reason: "no-impact" };
    if (borne) { spec = { hasScript: true, script: borne.script, timingMode: "default", timingOffset: 0 }; variant = borne.variant;
      // a take may name its own board (TFA kinesis: the creatures hit + the ally who dealt the damage)
      if (Array.isArray(borne.targetTokenUuids)) targetTokenUuids = borne.targetTokenUuids; }
  }
  if (!spec.hasScript) return { played: false, reason: "no-script" };

  // Attack / cast pose on the caster (the FSM path poses in Animation.onEnter).
  // Item-type animations pose nobody, like the Item action itself (the shared
  // revive cinematic plays on a fallen Life Charm holder and a Phoenix Feather user).
  try {
    const skill = await fromUuid(skillUuid);
    const type = String(skill?.system?.props?.skill_type ?? "").toLowerCase();
    if (casterTokenUuid && type !== "item") emitBattlerPose({ tokenUuid: casterTokenUuid, pose: skillPose(type) });
  } catch (e) { warn("[BD Anim] battler pose threw", e); }

  // True-end watch (see armAnimationEndWatch). executeAnimationScript below
  // returns at the GATE (drop-stop) so a chained deal_damage lands at impact;
  // the reaction/round_end caller wants the WHOLE animation before advancing,
  // so it stashes endPromise on ctx and awaits it after the chain (see
  // applyPlayAnimationEffect / firePreAcceptedCandidate).
  const endWatch = armAnimationEndWatch(casterTokenUuid, { timeoutMs: 45000 });

  const r = await executeAnimationScript({
    script: spec.script,
    timingMode: spec.timingMode,
    timingOffset: spec.timingOffset,
    casterTokenUuid,
    targetTokenUuids,
    abortPromise: null,
    timeoutMs: 35000,
    variant,
    runId: endWatch.runId,
    stageJob,
  });
  // Fast-forwarded (hidden window, nobody else watching): the script never ran,
  // so no emit is coming — settle now instead of holding round_end on the
  // 35 s failsafe.
  if (!r?.ran) endWatch.settle();
  return { played: true, endPromise: endWatch.promise };
}

// ── Carrier animation (a passive's own cosmetic shot) ─────────────────────
//
// Play the animation authored on a reaction's CARRIER item — first user: Ninja
// Log's substitution trick at the BLOCK moment (director-vfx playBlockVfx). The
// script lives in the item's animation_script field, or — for an item whose
// template has no such field (accessories) — the item flag `animationScript`,
// the same fallback the weapon path reads. Cosmetic only: nothing waits on it,
// no battler pose, the wearer is the "caster". Returns { played, reason? }.
const CARRIER_STAGE_CAP_MS = 250;
// Optional (rider cosmetics, rider-cosmetic.js): `targetTokenUuids` for the
// creature the rider struck, `variant` (which take) and `amount` (the rider's
// own number, e.g. Giant Killer's +4) reach the script's payload.
export async function playCarrierAnimation({ item, casterTokenUuid, targetTokenUuids = [], variant = null, amount = null } = {}) {
  try {
    if (!item || !casterTokenUuid) return { played: false, reason: "no-item" };
    const p = item.system?.props ?? {};
    const f = item.flags?.[ANIM_NS] ?? {};
    const own = _stripHtml(p.animation_script).trim() ? p : null;
    const spec = _buildSpec(
      own ? p.animation_script : f.animationScript,
      own ? p.animation_damage_timing_options : f.animationTiming,
      own ? p.animation_damage_timing_offset : f.animationOffset,
    );
    if (!spec.hasScript) return { played: false, reason: "no-script" };
    return await playScriptNoGate({ script: spec.script, casterTokenUuid, targetTokenUuids, variant, extra: { amount: amount ?? null } });
  } catch (e) {
    warn("[BD Anim] playCarrierAnimation threw", e);
    return { played: false, reason: "error" };
  }
}

// ── A cosmetic play with no gate (carrier animations, the Chimerist's moves) ──
// No gate and no canvas-selection bridge: it plays alongside an action (or
// between its steps), so it must not touch the GM's selection / targets or
// wait on (or fire into) a damage gate. The scripts read their caster from the
// payload; __PAYLOAD is set only for the synchronous start of the call (where
// the outer script reads it), then put back. Resolves when the script does.
//   animRunId: the play's own run id (anim-run-scope.js): a script that copies it
//   onto its oni:animationStart / End is never taken for another run's.
//   extra: more payload fields (a carrier's amount, a Chimerist play's mimicCfg).
export async function playScriptNoGate({ script, casterTokenUuid, targetTokenUuids = [], variant = null, animRunId = null, extra = {}, stageCapMs = CARRIER_STAGE_CAP_MS } = {}) {
  try {
    if (!script || !casterTokenUuid) return { played: false, reason: "no-script" };
    if (canFastForwardAnimation()) return { played: false, reason: "hidden" };
    const fn = compileScript(script);
    // A carrier has to land WITH the BLOCK float, so staging gets a short head start
    // only (the full cap is seconds); a cold client catches up in the shot's own load.
    const staged = await Promise.race([waitStaged(stageScript(script)), new Promise((r) => setTimeout(() => r({ capped: true }), stageCapMs))]);
    if (staged?.capped || staged?.timedOut) log("[BD Anim] cosmetic animation: playing before every client acked staging");
    const tUuids = Array.isArray(targetTokenUuids) ? targetTokenUuids.filter(Boolean) : [];
    const tTokens = tUuids.map((u) => canvas?.tokens?.get?.(String(u).split(".Token.").pop()) ?? null).filter(Boolean);
    const payload = {
      ...extra,
      sourceTokenUuid: casterTokenUuid, casterTokenUuid,
      targetTokenUuids: tUuids, targetTokenIds: tUuids,
      targets: tUuids.map((u) => ({ tokenUuid: u, tokenId: String(u).split(".Token.").pop() })),
      animationScriptRaw: script, outcomes: null, strikes: null,
      variant: variant ?? null, animRunId: animRunId ?? null,
    };
    const prevPayload = globalThis.__PAYLOAD, prevTargets = globalThis.__TARGETS;
    globalThis.__PAYLOAD = payload; globalThis.__TARGETS = tTokens;
    let result;
    try { result = fn(payload, tTokens, globalThis.FUVolume?.Audio ?? globalThis.Audio); }
    finally { globalThis.__PAYLOAD = prevPayload; globalThis.__TARGETS = prevTargets; }
    if (result && typeof result.then === "function") await result;
    return { played: true };
  } catch (e) {
    warn("[BD Anim] playScriptNoGate threw", e);
    return { played: false, reason: "error" };
  }
}

// ── Anim Studio preview entry ────────────────────────────────────────────
//
// Runs an animation exactly like the FSM would — same payload shape, same
// selection bridging, same damage gate — but with NO director, NO combat, and
// NO damage (RESOLVE never runs). This is what the Preview Bench calls so an
// animation can be seen/tuned outside of combat.
//
// Accepts either a resolved `spec` ({ script, timingMode, timingOffset }) or a
// raw plain-JS `script` string (+ optional timingMode/timingOffset). A scratch
// script typed into the bench is plain JS (no HTML round-trip); a stored skill's
// script should be passed via `spec` from resolveAnimationSpec (already
// _stripHtml'd).
//
// `outcomes` ([{ tokenUuid, hit, crit }]) is forged, not rolled: the bench's
// Outcome selector puts it on the payload so a script that branches on hit/miss
// can have either ending rehearsed. Leave it null to mean "unknown". `strikes`
// is a forged Chain plan's strikes, read by the script as `payload.strikes`.
//
// Returns { ok, ms } so the bench can report duration / loop.
export async function previewAnimation({
  spec = null,
  script = null,
  timingMode = "default",
  timingOffset = 0,
  casterTokenUuid = null,
  targetTokenUuids = [],
  outcomes = null,
  strikes = null,
  timeoutMs = 35000,
} = {}) {
  const s = spec?.script ?? script;
  if (!s || !String(s).trim()) {
    ui.notifications?.warn?.("Anim Studio: no animation script to preview.");
    return { ok: false, ms: 0, error: "empty script" };
  }
  const mode   = spec ? spec.timingMode   : _parseTimingMode(timingMode);
  const offset = spec ? spec.timingOffset : _parseTimingOffset(timingOffset);

  const t0 = performance.now();
  try {
    await executeAnimationScript({
      script: String(s),
      timingMode: mode,
      timingOffset: offset,
      casterTokenUuid,
      targetTokenUuids,
      outcomes,
      abortPromise: null,
      timeoutMs,
      strikes,
    });
    return { ok: true, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    warn("[BD Anim] previewAnimation threw", e);
    return { ok: false, ms: Math.round(performance.now() - t0), error: String(e?.message ?? e) };
  }
}

// Anim Studio: rehearse a Chain animation. Forges a plan of `strikes` strikes
// on the targets (the caster when none) — every strike a hit of `damage.amount`,
// or every strike a miss — and runs the REAL presenter against the script's
// oni.hit() cues, exactly as ANIMATION does: cues reveal strikes, the damage
// moment starts the beat for any the cues have not reached, the true end
// flushes the rest. Nothing is rolled or written; no HP bar moves.
//
// Returns preview's { ok, ms } plus { strikes, cued, cueCalls, beatMs }: `cued`
// = strikes the cues revealed (0 → in battle they all go out on the beat),
// `cueCalls` = every oni.hit() the script made (more than `strikes` means the
// extras do nothing).
export async function previewChainAnimation({
  strikes = 2,
  miss = false,
  damage = null,
  showNumbers = true,
  ...preview
} = {}) {
  const count = Math.max(1, Math.min(CHAIN_MAX, Math.floor(Number(strikes) || 1)));
  const { casterTokenUuid = null, targetTokenUuids = [] } = preview;
  const tokens = targetTokenUuids.length ? targetTokenUuids : (casterTokenUuid ? [casterTokenUuid] : []);
  const hit = {
    hpLoss: Math.max(0, Number(damage?.amount) || 0), shieldLoss: 0,
    element: damage?.element || "elementless", affinity: damage?.affinity || "NE", isCrit: !!damage?.isCrit,
  };
  const plan = {
    instanceId: `anim-studio-${foundry.utils.randomID()}`,
    count,
    beatMs: fallbackBeatMs(count),
    // 1-based, as in a real plan: strike 1 is index 1 (and its cascade slot).
    strikes: Array.from({ length: count }, (_, i) => ({
      index: i + 1,
      roll: null,
      outcomes: tokens.map((tokenUuid) => (miss ? { tokenUuid, kind: "miss" } : { tokenUuid, kind: "hit", ...hit })),
    })),
  };

  let cueCalls = 0;
  const cueHook = Hooks.on("oni:hit", () => { cueCalls++; });
  const presenter = createChainPresenter(plan, { causeTokenUuid: casterTokenUuid, bars: false, reveal: !!showNumbers });
  const endWatch = armAnimationEndWatch(casterTokenUuid, { timeoutMs: 45000 });
  presenter.arm();
  let res;
  try {
    res = await previewAnimation({ ...preview, strikes: plan.strikes });
    if (res.ok) {
      presenter.startFallback();
      if (!endWatch.settled()) endWatch.promise.then(() => presenter.flush()).catch(() => {});
    } else {
      presenter.flush();
    }
    const cap = (count + 1) * (plan.beatMs + 200) + 8000;
    await Promise.race([presenter.done, new Promise((r) => setTimeout(r, cap))]);
    if (!presenter.finished) {
      presenter.flush();
      await Promise.race([presenter.done, new Promise((r) => setTimeout(r, 2000))]);
    }
  } finally {
    Hooks.off("oni:hit", cueHook);
    endWatch.settle();
  }
  return { ...res, strikes: count, cued: presenter.cues, cueCalls, beatMs: plan.beatMs };
}
