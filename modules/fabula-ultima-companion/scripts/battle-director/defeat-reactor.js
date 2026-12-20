/**
 * Built-in defeat reactor — the BD-native replacement for the detached
 * `auto-defeat.js` hook. When a creature's HP hits 0 during director combat,
 * this runs the same removal pipeline the legacy hook used to (death animation
 * → drop combatant → delete token), behind the SAME gates:
 *
 *   - DB option `option_autoDefeat` enabled
 *   - token disposition is enemy (-1)
 *   - actor carries `npc_rank` and it is Soldier or Elite (never Champion,
 *     never a PC with no rank)
 *   - `token_option_persist` is false
 *
 * Creatures that fail any gate (PCs, bosses/Champions, allies, persist-flagged
 * tokens, or anything when the option is off) are NOT removed — they stay on
 * the scene at 0 HP and are skipped from turn order by `isDefeatedLive()`, exactly
 * as before.
 *
 * Runs INSIDE settleInstance (registered via registerBuiltinReactor) so it is
 * fully supervised by the FSM — fires on every `hp` resource-ledger event from
 * any commit path (attack/effect damage at the RESOLVE tail, Burn ticks at
 * Start-of-Turn). A one-time sweepDefeat() at conflict_start handles creatures
 * that begin combat already at 0 HP. While a battle is hosted the legacy
 * `auto-defeat.js` stands down on EVERY client (it checks the host itself; the
 * suppressor only reaches the host's own hook), so this is the single owner of
 * defeat removal — and a token is claimed once (_removing), so a repeat HP event
 * never deletes it twice.
 *
 * Removal goes through the GM-native `bd.removeCombatant({ tokenUuid })`, which
 * drops the director combatant AND deletes the token (mirrors destroy_summon).
 * The defeat itself (2026-11-04): the FF7 red fade timed by rank, a monster's own
 * Battle Defeat style, or its killing element's (world setting). A Champion is
 * not removed: it plays its fall and stays, knocked out. No chat card — a
 * "Defeated" row goes to the BD battle log. Several deaths from one action play
 * together, staggered (drainPendingDefeats); the last foe's plays slower.
 *
 * Scope note: this owns the physical-removal pipeline AND (since the on-death
 * reaction work) the `creature_defeated` emit for normal HP→0 deaths. The emit
 * fires the dying creature's own + observer reactions INLINE, before removal,
 * so a self-targeted on-death passive (Fire Slime's Flame Burst) reacts while
 * the token still exists — see emitCreatureDefeated below. The legacy detached
 * creature-defeated-emitter stays director-suppressed; destroy_summon keeps its
 * own explicit shatter-path emit (observer-only, summoner reacts).
 */
import { log, warn } from "./logger.js";
import { playDefeatPose } from "./battler-pose.js";
import { DEFEAT_STYLES, defeatStyleFromFlags, defeatStartsOnHit, ownsDefeatReaction, resolveDefeatStyle } from "./defeat-styles.js";
import { playDefeatFx, restoreDefeatFx } from "./defeat-fx.js";
import { isBattlefieldObject } from "./battlefield-object.js";
import { releaseGrappleOnDown } from "./grapple-hold.js";
import { KNOCKOUT_TRIGGER, holdsKnockoutRevive, markReviveTried, clearReviveTried, isKnockoutReviveEffect } from "./knockout-revive.js";
import { STAYS_DOWN_TRIGGER, hasStaysDownReactor, beginStaysDown, endStaysDown, markStaysDownSettled, clearStaysDownSettled, isStaysDownSettled } from "./stays-down.js";
import { bossRuleOwnsFall } from "./boss-rules/boss-rules.js";
import { isOutOfPlay } from "./out-of-play.js";
import { createRemovalGate } from "./defeat-removal-gate.js";
import { markBattleEndDecided, clearBattleEndDecided } from "./battle-end/end-decided.js";

// Property paths — kept identical to the legacy auto-defeat hook.
const PATH_DB_OPTION = "system.props.option_autoDefeat";
const PATH_HP = "system.props.current_hp";
const PATH_NPC_RANK = "system.props.npc_rank";
const PATH_TOKEN_PERSIST = "system.props.token_option_persist";
// Guest marker (Guest system) — a GM-owned, party-side NPC that has no HP and
// can never be defeated. A guest is skipped from BOTH removal (passesActorGates)
// and the Defeated-status applier (evaluateDefeatStatus), so it stays on the
// scene regardless of HP. Mirrors the token_option_persist opt-out.
const PATH_GUEST = "flags.fabula-ultima-companion.bdGuest";
function isGuest(actor) { return Boolean(get(actor, PATH_GUEST, false)); }

// How long a fallen creature with KO art lies on its last frame before fading.
const KO_HOLD_MS = 400;
// Several defeats from one action start this far apart instead of in lockstep
// (capped, so a wide AoE does not trickle on).
const STAGGER_MS = 120;
const STAGGER_MAX_STEPS = 4;

// World setting: the killing blow's element picks the defeat (fire chars, ice
// shatters, bolt flickers out) for monsters without a style of their own.
const NS = "fabula-ultima-companion";
const FOLLOW_ELEMENT_SETTING = "defeatFollowsElement";
globalThis.Hooks?.once?.("init", () => {
  try {
    game.settings.register(NS, FOLLOW_ELEMENT_SETTING, {
      name: "Battle: defeat style follows the killing element",
      hint: "A monster without its own Battle Defeat style chars on a Fire kill, shatters on Ice and flickers out on Bolt. Off: every monster gets the red fade for its rank. Champions always keep their own fall.",
      scope: "world",
      config: true,
      type: Boolean,
      default: false,
    });
  } catch (e) { warn("defeat-reactor: setting registration failed", e); }
});
function followElement() {
  try { return game.settings.get(NS, FOLLOW_ELEMENT_SETTING) === true; }
  catch { return false; }
}

// Which defeat this creature plays — see resolveDefeatStyle (defeat-styles.js).
function defeatStyleFor(actor, payload) {
  return resolveDefeatStyle({
    flagStyle: defeatStyleFromFlags(actor?.flags),
    rank: get(actor, PATH_NPC_RANK, ""),
    element: payload?.element ?? null,
    followElement: followElement(),
  });
}

function isChampion(actor) {
  return String(get(actor, PATH_NPC_RANK, "") ?? "").trim().toLowerCase() === "champion";
}

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

function get(obj, path, fallback = undefined) {
  try {
    const v = foundry.utils.getProperty(obj, path);
    return v ?? fallback;
  } catch { return fallback; }
}

function parseDbOption(value) {
  if (typeof value === "boolean") return value;
  if (value == null) return false;
  const s = String(value).trim().toLowerCase();
  return s === "on" || s === "true" || s === "1" || s === "yes" || s === "enabled";
}

// Actor-level live-defeat signal (mirrors DirectorCombatant.isDefeatedLive but
// takes a raw actor). The canonical gate for "this creature is DOWN": HP <= 0.
// A downed creature forfeits turns (isDefeatedLive), takes NO free action, and
// triggers NO reaction — EXCEPT its own `creature_defeated` on-death emit. Kept
// here (the defeat domain module) and imported by free-actions + skill-effects so
// all three read one definition. `num` returns null on a bad read → not defeated.
export function isActorDefeated(actor) {
  const hp = num(get(actor, PATH_HP));
  return hp != null && hp <= 0;
}

function isAllowedRank(v) {
  const r = String(v ?? "").trim().toLowerCase();
  if (!r || r === "champion") return false;
  return r === "soldier" || r === "elite";
}

// Foundry-v12-safe disposition getter. tokenLike may be a TokenDocument or a
// placeable Token.
function getDisposition(tokenLike) {
  if (tokenLike?.documentName === "Token" && typeof tokenLike?.disposition !== "undefined") {
    return tokenLike.disposition;
  }
  if (tokenLike?.document && typeof tokenLike.document.disposition !== "undefined") {
    return tokenLike.document.disposition;
  }
  if (typeof tokenLike?.disposition !== "undefined") return tokenLike.disposition;
  return undefined;
}

// Resolve the option_autoDefeat flag off the current game's DB settings actor.
async function autoDefeatEnabled() {
  const api = globalThis?.FUCompanion?.api ?? window?.FUCompanion?.api;
  if (!api || typeof api.getCurrentGameDb !== "function") {
    warn("defeat-reactor: getCurrentGameDb() unavailable — treating option as OFF");
    return false;
  }
  try {
    const resolved = await api.getCurrentGameDb();
    const db = resolved?.db ?? null;
    if (!db) return false;
    return parseDbOption(get(db, PATH_DB_OPTION));
  } catch (e) {
    warn("defeat-reactor: getCurrentGameDb() failed", e);
    return false;
  }
}

// Gate check identical to legacy auto-defeat (minus the HP===0 test, done by
// the caller). Returns true only if this creature/token should be removed.
function passesActorGates(actor) {
  if (!actor) return false;
  if (isGuest(actor)) return false;               // guests are never removed
  if (Boolean(get(actor, PATH_TOKEN_PERSIST, false))) return false;
  const rank = get(actor, PATH_NPC_RANK, undefined);
  if (rank === undefined || rank === null || String(rank).trim() === "") return false;
  if (!isAllowedRank(rank)) return false;
  return true;
}

// ── Defeat on the killing blow ─────────────────────────────────────────────
//
// A defeat style with `startOnHit` (defeat-styles.js — "launched") begins the
// moment the killing blow's damage lands, alongside its damage number, rather
// than when the action has settled and this reactor runs. Measured in real
// battles, the settle came 0.15–1.9 s after the number: the KO freeze read as a
// second, unrelated hit. The REMOVAL still happens here, in performDefeat, which
// finds the playback running and waits for it.
//
// Only when nothing can change the outcome (defeatStartsOnHit): the removal
// gates pass now, a battle is running, and the creature has no reaction of its
// own to its defeat. If it is NOT removed after all (healed back above 0 before
// the settle; the battle went away), restoreDefeatFx shows the token again.

// tokenUuid -> { decided: Promise<boolean>, playing: Promise|null } — the slot
// is taken SYNCHRONOUSLY when the on-hit check starts, so a settle that races in
// while the check is still reading the world waits for its answer instead of
// starting a second playback. `decided` false = not begun on the hit.
const _defeatPlaying = new Map();
// The auto-defeat setting, read ahead of time. Reading it means resolving the
// current game's DB actor, measured at ~1 s on a loaded client — on the hit that
// is the difference between "with the blow" and "a beat late". It is a campaign
// setting that does not change mid-fight, so it is read at battle start and
// reused for a while; the settle-time removal still reads it fresh.
const AUTO_DEFEAT_TTL_MS = 60000;
let _autoDefeat = null;   // { value, at }
async function autoDefeatEnabledCached() {
  if (_autoDefeat && performance.now() - _autoDefeat.at < AUTO_DEFEAT_TTL_MS) return _autoDefeat.value;
  const value = await autoDefeatEnabled();
  _autoDefeat = { value, at: performance.now() };
  return value;
}
globalThis.Hooks?.on?.("fu-director-started", () => {
  if (!game.user?.isGM) return;
  _autoDefeat = null;
  autoDefeatEnabledCached().catch(() => {});
});

// Longest a begun-on-the-hit defeat may wait for its removal before the token is
// shown again (the action's settle has been measured at ~2 s; leave headroom).
const ON_HIT_REMOVAL_GRACE_MS = 8000;

/**
 * GM, from the damage write (skill-effects applyDamageToTarget, never awaited):
 * begin `actor`'s defeat style now if it starts on the hit. Returns true when it
 * did (or one was already playing). Never throws.
 */
export async function startDefeatOnHit({ tokenUuid, actor, hpAfter, causeTokenUuid = null } = {}) {
  try {
    if (!game.user?.isGM || !tokenUuid || !actor) return false;
    if (_defeatPlaying.has(tokenUuid)) return true;
    let decide;
    const entry = { decided: new Promise((r) => { decide = r; }), playing: null };
    _defeatPlaying.set(tokenUuid, entry);
    const no = () => { if (_defeatPlaying.get(tokenUuid) === entry) _defeatPlaying.delete(tokenUuid); decide(false); return false; };
    try {
      const t0 = performance.now();
      const style = defeatStyleFromFlags(actor.flags);
      // Cheapest refusal first: most killing blows are on creatures without the style.
      if (!defeatStartsOnHit({ style, hp: hpAfter, inBattle: true, willRemove: true, ownReaction: false })) return no();
      const tokenDoc = await resolveDefeatedToken(actor, { subjectTokenUuid: tokenUuid });
      if (!tokenDoc?.object) return no();
      const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
      const inBattle = !!(bd?.getActiveDirector?.() ?? (typeof bd?.isRunning === "function" ? bd.isRunning() : false));
      const willRemove = passesActorGates(actor) && [-1, 0, 1].includes(getDisposition(tokenDoc)) && (await autoDefeatEnabledCached());
      if (!defeatStartsOnHit({ style, hp: hpAfter, inBattle, willRemove, ownReaction: ownsDefeatReaction(actor) })) return no();

      // Does this blow empty the enemy side? Only an external player reads it (the
      // Sealing Crystal then ends on black); the pace stays the on-hit one.
      const director = bd?.getActiveDirector?.() ?? null;
      let lastFoe = false;
      try { lastFoe = !!director && isLastFoe(director, tokenUuid); } catch { lastFoe = false; }
      entry.style = style;
      entry.lastFoe = lastFoe;
      // The last foe's ending has begun (the Sealing Crystal ends on black): from
      // here no reaction menu opens and no new action starts (end-decided.js).
      if (lastFoe) { entry.director = director; markBattleEndDecided(director, `last foe ${actor.name}`); }
      // the music first: the playback's own start-up (a cinematic's) must not queue the cut behind it
      stopBgmForDefeat(director, style, tokenUuid);
      entry.playing = playDefeatFx({ tokenUuid, style, causeTokenUuid, lastFoe }).catch(() => {});
      decide(true);
      log(`defeat-reactor: ${actor.name} — "${style}" begun on the killing blow (checks took ${Math.round(performance.now() - t0)} ms${lastFoe ? ", last foe" : ""})`);
      // Safety net: if the removal never comes, the token must not stay hidden.
      entry.playing.then(() => setTimeout(() => {
        if (_defeatPlaying.get(tokenUuid) !== entry) return;   // performDefeat took it
        _defeatPlaying.delete(tokenUuid);
        if (fromUuidSync(tokenUuid)) {
          warn(`defeat-reactor: ${actor.name} — defeat begun on the hit was never followed by a removal; showing the token again`);
          restoreDefeatFx(tokenUuid);
          resumeBgmAfterUndoneDefeat(tokenUuid);
        }
      }, ON_HIT_REMOVAL_GRACE_MS));
      return true;
    } catch (e) {
      warn("defeat-reactor: startDefeatOnHit threw — the defeat will start at the settle instead", e);
      return no();
    }
  } catch (e) {
    warn("defeat-reactor: startDefeatOnHit threw", e);
    return false;
  }
}

// The creature is up again (HP > 0) before its removal: undo a defeat begun on
// the hit. Called from defeatReactor for every HP event that did not remove.
function cancelDefeatOnHit(actor, tokenUuid) {
  if (!tokenUuid || !_defeatPlaying.has(tokenUuid)) return;
  const hp = num(get(actor, PATH_HP));
  if (hp == null || hp <= 0) return;
  const entry = _defeatPlaying.get(tokenUuid);
  _defeatPlaying.delete(tokenUuid);
  if (entry?.lastFoe && entry.director) clearBattleEndDecided(entry.director);
  log(`defeat-reactor: ${actor?.name} is back up (HP ${hp}) — undoing the defeat begun on the hit`);
  restoreDefeatFx(tokenUuid);
  resumeBgmAfterUndoneDefeat(tokenUuid);
}

// ── Music on the killing blow ──────────────────────────────────────────────
//
// A style with `stopsBgm` (the Sealing Crystal) cuts the battle music the moment
// its defeat begins — on the hit when it starts there, the beat the last damage
// number pops (the user, 2026-11-11). Only once nothing can change the outcome
// (the same gates as the on-hit start), so the rare undo is the only way back:
// then the battle track is started again.
let _bgmStoppedBy = null;   // { tokenUuid, payload }
function directorPayload(director) {
  return director?.ctx?.payload ?? director?.payload ?? null;
}
function stopBgmForDefeat(director, style, tokenUuid) {
  if (!DEFEAT_STYLES[style]?.stopsBgm || !game.user?.isGM) return;
  const payload = directorPayload(director);
  const stopped = _bgmStoppedBy = { tokenUuid, payload };
  // BGM step 3b: an ADAPTIVE battle track is not cut: it plays its own victory on the death show's clock
  // (adaptive-bgm/nidhogg-music-director.js armVictory). Any other track is cut exactly as before.
  if (adaptiveBgmPlaying()) {
    import("../shared/adaptive-bgm/nidhogg-music-director.js")
      .then((d) => d.armVictory?.({ tokenUuid }) ?? { armed: false, reason: "no armVictory" })
      .catch((e) => { warn("defeat-reactor: arming the adaptive victory threw (cutting the music)", e); return { armed: false }; })
      .then((v) => {
        if (v?.armed) { stopped.adaptive = true; log(`defeat-reactor: adaptive battle music plays its victory ("${style}"${v.already ? ", already armed" : ""})`); }
        else cutBgmForDefeat(payload, style);
      });
    return;
  }
  cutBgmForDefeat(payload, style);
}
function cutBgmForDefeat(payload, style) {
  import("./director-vfx.js")
    .then((m) => m.stopBattleBgm?.(payload?.battleConfig?.bgm))
    .then(() => log(`defeat-reactor: battle music stopped on the defeat ("${style}")`))
    .catch((e) => warn("defeat-reactor: stopping the battle music threw", e));
}
// A playing battle track flagged adaptive (flags["fabula-ultima-companion"].adaptive, adaptive-bgm/playlist-adaptive.js).
function adaptiveBgmPlaying() {
  try { for (const pl of (game.playlists ?? [])) for (const s of (pl.sounds ?? [])) if (s?.playing && s.flags?.["fabula-ultima-companion"]?.adaptive) return true; }
  catch { /* none */ }
  return false;
}
function resumeBgmAfterUndoneDefeat(tokenUuid) {
  if (!_bgmStoppedBy || _bgmStoppedBy.tokenUuid !== tokenUuid) return;
  const { payload, adaptive } = _bgmStoppedBy;
  _bgmStoppedBy = null;
  if (adaptive) import("../shared/adaptive-bgm/nidhogg-music-director.js").then((d) => d.cancelVictory?.()).catch(() => {});
  if (!payload) return;
  // step 3b: an adaptive track that began its victory is still "playing" (silent once the victory ends): stop it at once,
  // so the restart plays it again instead of carrying the silent track on
  import("./director-vfx.js")
    .then((m) => (adaptive ? Promise.resolve(m.stopBattleBgm?.(payload?.battleConfig?.bgm, { immediate: true })) : null).then(() => m.playBattleBgm?.(payload)))
    .catch((e) => warn("defeat-reactor: restarting the battle music threw", e));
}

// The battle end that follows a style with `battleEnd` (the Sealing Crystal's
// quiet ending): read once by battle-end-orchestrator.js. GM-local, on the
// running director — a later battle never sees it.
function noteBattleEndStyle(director, style) {
  const be = DEFEAT_STYLES[style]?.battleEnd;
  if (!be || !director?.ctx) return;
  director.ctx.battleEndStyle = { style, label: DEFEAT_STYLES[style]?.label ?? style, ...be };
}

// Tokens whose removal is claimed — playing or about to. One defeat per token:
// a repeat HP event, a multi-hit's second strike or a sweep that lands while
// the first is still fading finds the claim and does nothing (the "Token ...
// does not exist!" double delete, 2026-11-04).
const _removing = new Set();
// Defeats scheduled by the reactor during a settle pass, awaited at the pass
// end (drainPendingDefeats) so several deaths from one action overlap.
const _pending = [];
// Their token deletes wait for the pass to finish writing (defeat-removal-gate.js):
// a rider that hits the dying creature after the kill (Muleta's Bleed) must land
// before the token goes, or the server answers "Token ... does not exist!".
const _removalGate = createRemovalGate();

function tokenExists(tokenUuid) {
  try { return !!fromUuidSync(tokenUuid); } catch { return false; }
}

// Is this the enemy side's last removable creature? Then its defeat is the
// finisher. Another downed enemy still waiting for its own removal later in the
// same action takes the finisher instead; a Champion kept on the field at 0 HP
// does not count as waiting.
function isLastFoe(director, tokenUuid) {
  const dc = director?.dCombat;
  const list = dc?.combatants ?? [];
  const me = list.find((c) => c.tokenUuid === tokenUuid);
  if (!me || me.side !== "enemy") return false;
  for (const c of list) {
    if (c === me || c.side !== "enemy") continue;
    if (isBattlefieldObject(c.actorDoc ?? c.actor)) continue;  // never holds the finisher back
    const down = typeof c.isDefeatedLive === "function" ? c.isDefeatedLive() : isActorDefeated(c.actorDoc ?? c.actor);
    if (!down) return false;                                // someone still standing
    if (c.tokenUuid && !_removing.has(c.tokenUuid) && tokenExists(c.tokenUuid)
        && passesActorGates(c.actorDoc ?? c.actor)) return false;   // its removal comes later
  }
  return true;
}

// A "Defeated" row in the BD battle log (the DB actor's table + Battle End
// summary) — no chat card, nothing on screen. Rank and totals ignore the mode.
async function logDefeat(name, disposition, payload) {
  try {
    let killer = null;
    try { killer = payload?.causeActorUuid ? fromUuidSync(payload.causeActorUuid)?.name ?? null : null; } catch { killer = null; }
    const { appendBattleLog, buildDefeatRow } = await import("./director-battle-log.js");
    await appendBattleLog([buildDefeatRow({ targetName: name, targetDisposition: disposition, killerName: killer })]);
  } catch (e) { warn("defeat-reactor: battle log row failed", e); }
}

// Play `actor`'s defeat on every client. KO art (sprite_ko) falls first, holds,
// then the style plays over the fallen frame. Resolves when it has finished.
async function playDefeatFor(tokenDoc, actor, payload, { finisher = false, director = null } = {}) {
  const tokenUuid = tokenDoc.uuid;
  const style = defeatStyleFor(actor, payload);
  if (director) stopBgmForDefeat(director, style, tokenUuid);
  if (style.startsWith("ff7_")) {
    let koMs = 0;
    try { koMs = playDefeatPose(tokenDoc); }
    catch (e) { warn("defeat-reactor: playDefeatPose threw — fading without the fall", e); }
    if (koMs > 0) await new Promise((r) => setTimeout(r, koMs + KO_HOLD_MS));
  }
  await playDefeatFx({ tokenUuid, style, causeTokenUuid: payload?.causeTokenUuid ?? null, finisher });
  return style;
}

// Run the death animation then remove the combatant + token via the director.
async function performDefeat(director, tokenDoc, actor, payload = null, { delayMs = 0, removalGate = null } = {}) {
  if (!game.user?.isGM) return;            // director removal is GM-only
  const tokenUuid = tokenDoc?.uuid;
  if (!tokenUuid) return;
  const placeable = tokenDoc?.object ?? null;
  const name = tokenDoc?.name ?? actor?.name ?? "Creature";
  const disposition = getDisposition(tokenDoc);

  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  // Clone-actor cleanup (summon_clone_target). Capture the flags BEFORE removal —
  // the token is gone afterward. A cloned summon (reanimated minion, captured
  // monster) carries the persisted clone-actor uuid + a delete-on-despawn flag;
  // delete that Actor whenever the token despawns for ANY reason (0-HP defeat,
  // battle-end, GM reap), so the clone never leaks into the world folder. This is
  // the general twin of destroy_summon's own clone cleanup — that path only
  // covers explicit shatter (Detonate / manual destroy), while a minion killed by
  // damage flows through here. Mirrors destroy_summon's capture semantics.
  const _cf = tokenDoc?.flags?.["fabula-ultima-companion"] ?? {};
  const _cloneUuid = _cf.cloneActorUuid ?? null;
  // Reaching performDefeat means a real 0-HP defeat (removal gates passed), so a
  // persistent summon (deleteCloneOnDeath) is genuinely destroyed here → reclaim its
  // clone Actor, same as a within-battle clone (deleteCloneOnDespawn). A persistent
  // summon that merely LEAVES at battle end never flows through here, so it survives.
  const _delClone = !!_cloneUuid && (
    _cf.deleteCloneOnDespawn === true || String(_cf.deleteCloneOnDespawn) === "true"
    || _cf.deleteCloneOnDeath === true || String(_cf.deleteCloneOnDeath) === "true"
  );
  // Each delete only if the token is still there: anything else that took it in
  // the meantime (battle end, a GM delete) must not turn into a server error.
  const remove = async () => {
    if (tokenExists(tokenUuid)) {
      const res = typeof bd?.removeCombatant === "function" ? await bd.removeCombatant({ tokenUuid }) : null;
      if (!res?.ok && tokenExists(tokenUuid)) {
        if (res) warn(`defeat-reactor: removeCombatant failed — ${res.error}`);
        try { await tokenDoc.delete(); } catch (e) { warn("defeat-reactor: token delete threw", e); }
      }
    }
    if (_delClone) {
      try {
        const ca = await fromUuid(_cloneUuid).catch(() => null);
        if (ca?.documentName === "Actor") await ca.delete();
      } catch (e) { warn("defeat-reactor: clone actor delete threw", e); }
    }
  };

  try {
    // Begun on the killing blow (startDefeatOnHit)? Then it is already playing on
    // every client: wait for it to finish rather than start a second one. A check
    // still in flight is waited for too.
    const entry = _defeatPlaying.get(tokenUuid);
    const begun = entry && (await entry.decided) ? entry : null;
    let style = null;
    if (begun) {
      style = begun.style ?? null;
      await begun.playing;
    } else if (placeable) {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      const finisher = isLastFoe(director, tokenUuid);
      // Held in the same slot as an on-hit start, so a late on-hit check for this
      // token sees it playing and stands down.
      const own = { decided: Promise.resolve(true), playing: null };
      _defeatPlaying.set(tokenUuid, own);
      own.playing = playDefeatFor(tokenDoc, actor, payload, { finisher, director }).then((s) => { style = s; });
      await own.playing;
    }
    _defeatPlaying.delete(tokenUuid);
    // A deferred defeat: the rest of its settle pass may still be writing to this
    // creature (an on-hit rider). The token goes once that pass is done.
    if (removalGate && !(await _removalGate.wait(removalGate))) {
      warn(`defeat-reactor: ${name} — settle pass never released its removals; removing anyway`);
    }
    // Back up before the removal landed (a heal later in the same action)?
    // Then it stays: show it again instead of deleting it.
    if (!isActorDefeated(actor)) {
      log(`defeat-reactor: ${name} is back up before its removal — kept`);
      restoreDefeatFx(tokenUuid);
      resumeBgmAfterUndoneDefeat(tokenUuid);
      return;
    }
    if (style) noteBattleEndStyle(director, style);
    if (_bgmStoppedBy?.tokenUuid === tokenUuid) _bgmStoppedBy = null;   // it stood: the music stays off
    await remove();
    await logDefeat(name, disposition, payload);
    log(`defeat-reactor: removed ${name} (HP 0, gates passed${style ? `, style "${style}"` : ""})`);
  } catch (e) {
    warn("defeat-reactor: performDefeat threw — removing without animation", e);
    _defeatPlaying.delete(tokenUuid);
    if (removalGate) await _removalGate.wait(removalGate);
    try { await remove(); } catch (e2) { warn("defeat-reactor: fallback remove threw", e2); }
  } finally {
    _removing.delete(tokenUuid);
  }
}

/**
 * Outside a Battle Director battle (auto-defeat.js): play this token's defeat —
 * the same style a battle would pick, minus the killing element, which only the
 * battle ledger knows — and resolve when it has finished. The caller removes it.
 */
export async function playDefeatOutsideBattle(tokenDoc) {
  try {
    const doc = tokenDoc?.document ?? tokenDoc;
    if (!doc?.uuid || !doc.object) return;
    await playDefeatFor(doc, doc.actor, null);
  } catch (e) { warn("defeat-reactor: playDefeatOutsideBattle threw", e); }
}

/**
 * Wait for every defeat the reactor scheduled during this settle pass. Called by
 * settleInstance at the end of each pass (as `defeatReactor.drain`), so the
 * removals are done before the action moves on, as when each was awaited in turn.
 */
export async function drainPendingDefeats() {
  while (_pending.length) {
    // The pass has finished its reactions: the removals it held may delete now.
    _removalGate.release();
    const batch = _pending.splice(0);
    await Promise.allSettled(batch);
  }
}

// Champion fall (2026-11-04): a Champion is never removed (passesActorGates),
// but its defeat still reads as an event — flash, shake, a slow red fall — and
// then it is shown again for the KO status + KO pose to take over. Only on the
// way down (no KO status yet), with auto-defeat on, in a running battle.
async function playChampionFall(actor, payload) {
  if (!isChampion(actor) || isGuest(actor) || findKoAEs(actor).length) return;
  if (!(await autoDefeatEnabledCached())) return;
  const tokenDoc = await resolveDefeatedToken(actor, payload);
  const tokenUuid = tokenDoc?.uuid;
  if (!tokenUuid || !tokenDoc.object || _defeatPlaying.has(tokenUuid)) return;
  if (![-1, 0, 1].includes(getDisposition(tokenDoc))) return;
  const style = defeatStyleFor(actor, payload);
  const own = { decided: Promise.resolve(true), playing: null };
  _defeatPlaying.set(tokenUuid, own);
  try {
    own.playing = playDefeatFx({ tokenUuid, style, causeTokenUuid: payload?.causeTokenUuid ?? null });
    await own.playing;
    // A Champion with a style of its own (not the `stays` fall) is shown again here.
    if (!DEFEAT_STYLES[style]?.stays) restoreDefeatFx(tokenUuid);
    await logDefeat(tokenDoc.name ?? actor.name, getDisposition(tokenDoc), payload);
  } catch (e) {
    warn(`defeat-reactor: Champion fall threw for ${actor?.name}`, e);
    restoreDefeatFx(tokenUuid);
  } finally {
    if (_defeatPlaying.get(tokenUuid) === own) _defeatPlaying.delete(tokenUuid);
  }
}

// Resolve a TokenDocument for the defeated actor: prefer the ledger payload's
// token, fall back to the actor's first active enemy token.
async function resolveDefeatedToken(actor, payload) {
  const uuid = payload?.subjectTokenUuid ?? payload?.sourceTokenUuid ?? null;
  if (uuid) {
    const doc = await fromUuid(uuid).catch(() => null);
    if (doc) return doc?.document ?? doc;     // normalize Token → TokenDocument
  }
  const tokens = actor?.getActiveTokens?.(true, true) ?? [];
  return tokens[0]?.document ?? tokens[0] ?? null;
}

// Evaluate ONE actor at HP 0 and remove it if the gates pass. `defer` (the
// reactor's own path): start the defeat and return at once; the settle pass
// awaits it (drainPendingDefeats). Returns true when the creature is being or
// has been removed.
async function evaluateDefeat(director, actor, payload, { defer = false } = {}) {
  if (!actor) return false;
  if (num(get(actor, PATH_HP)) !== 0) return false;     // only at exactly 0
  if (!passesActorGates(actor)) return false;
  if (!(await autoDefeatEnabled())) return false;

  const tokenDoc = await resolveDefeatedToken(actor, payload);
  if (!tokenDoc) { warn(`defeat-reactor: ${actor.name} at HP 0 but no token found — skip`); return false; }

  // Disposition gate — a rank-eligible (Soldier/Elite) minion of ANY allegiance
  // is removed on death: enemy (-1), neutral (0), or ally/friendly (1). The
  // creature_defeated on-death emit already fired in defeatReactor before this,
  // so their death reactions still resolve. Secret (-2) tokens are left in place.
  const disposition = getDisposition(tokenDoc);
  if (![-1, 0, 1].includes(disposition)) return false;

  // One removal per token — claimed synchronously, before anything awaits.
  if (_removing.has(tokenDoc.uuid)) return true;
  _removing.add(tokenDoc.uuid);

  if (!defer) {
    await performDefeat(director, tokenDoc, actor, payload);
    return true;
  }
  const delayMs = Math.min(_pending.length, STAGGER_MAX_STEPS) * STAGGER_MS;
  _pending.push(performDefeat(director, tokenDoc, actor, payload, { delayMs, removalGate: _removalGate.current() }));
  return true;
}

// Fire the dying creature's OWN (and observers') `creature_defeated` reactions
// BEFORE the physical removal below, so a self-targeted on-death passive (e.g.
// Fire Slime's Flame Burst) can react while its token still exists. The settle
// loop's normal authored dispatch can't cover this case: the builtin defeat
// removal runs first and `collectReactors` skips the removed/defeated subject,
// so a self-reaction on the dying creature would never be collected. Deduped
// per actor via the settle's shared `firedKeys` set so a multi-event kill (e.g.
// a multi-hit attack) only fires the death reaction once. Observer reactions
// (creature_defeated is observer-aware) fan out to every live combatant.
// Which loss in this batch the defeat reports. All of an action's HP writes are done
// before the settle runs, so the FIRST queued event already reads 0 HP and is the one
// that emits, while the hit that matters can be another event in the batch (a hit
// into Crisis, then a rider). Queue order is not hit order either: a post_damage row
// queues its event ahead of the hit that set it off. So: damage taken while already in
// Crisis, if any of these losses was; otherwise the last one.
function lossBehindDefeat(actor, payload, batch) {
  const counts = (p) => !!(p?.isDamage && p?.subjectSnapshot?.inCrisis);
  let loss = payload;
  for (const cfg of batch ?? []) {
    const p = cfg?.payload;
    if (String(p?.resource ?? "").toLowerCase() !== "hp") continue;
    if (p?.direction !== "loss" || p?.subjectActorUuid !== actor.uuid) continue;
    if (counts(p) || !counts(loss)) loss = p;
  }
  return loss;
}

// The payload of a fall: creature_defeated and creature_stays_down share it (subject = the
// fallen creature; reaction_source self/ally/enemy keys off sourceActorUuid).
function buildDefeatPayload(trigger, actor, tokenDoc, payload, batch) {
  const NS = "fabula-ultima-companion";
  const tokenFlags = tokenDoc?.flags?.[NS] ?? {};
  const loss = lossBehindDefeat(actor, payload, batch);
  return {
    trigger,
    sourceActorUuid:  actor.uuid,
    sourceTokenUuid:  tokenDoc?.uuid ?? null,
    subjectActorUuid: actor.uuid,
    subjectTokenUuid: tokenDoc?.uuid ?? null,
    summonedBy:       tokenFlags.summonedBy ?? null,
    isPhantasm:       !!(actor?.system?.props?.isPhantasm || tokenFlags.isPhantasm),
    // Which persistent-summon role it held (Birth of the Cruel's Minion = "minion"),
    // and whether it was an engine clone: SUBJECT_IS_MY_MINION reads both.
    summonKind:       tokenFlags.persistentSummonKind ?? actor?.flags?.[NS]?.persistentSummonKind ?? null,
    isClone:          !!tokenFlags.cloneActorUuid,
    element:          payload?.element ?? null,
    cause:            payload?.cause ?? null,
    causeActorUuid:   payload?.causeActorUuid ?? null,
    causeTokenUuid:   payload?.causeTokenUuid ?? null,
    subjectSnapshot:  loss?.subjectSnapshot ?? null,
    isDamage:         !!loss?.isDamage,
    damageInstance:   loss?.damageInstance ?? null,
  };
}

async function emitCreatureDefeated(director, actor, payload, firedKeys, batch) {
  if (!actor) return;
  const key = `cdef:${actor.uuid}`;
  if (firedKeys?.has?.(key)) return;
  firedKeys?.add?.(key);

  const tokenDoc = await resolveDefeatedToken(actor, payload);
  // dispatchReactionMenu requires a live placeable token (menu anchor + owner
  // resolution). Prefer the ledger token's placeable, else find one by actor.
  const placeable =
    tokenDoc?.object
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid)
    ?? null;

  // creature_defeated payload: subject = the defeated creature (reaction_source
  // self/ally/enemy keys off sourceActorUuid). `element` carries the killing
  // damage's type so a `TRIGGER_DAMAGE_IS_<ELEMENT>` gate (Flame Burst's
  // "non-Ice" condition) resolves; `cause`/`causeActorUuid` forward the killer.
  // `summonedBy`/`isPhantasm` mirror destroy_summon's explicit-shatter payload so
  // SUBJECT_IS_MY_PHANTASM also matches a phantasm shattered by DAMAGE (PV→0 from
  // an attack), not just by destroy_summon — powers Phantasmal Echo / Zero
  // Trigger: Shattered Phantasm on the common "enemy killed my phantasm" case.
  // Read from token flags + actor props exactly as skill-effects.destroy_summon.
  const defeatedPayload = buildDefeatPayload("creature_defeated", actor, tokenDoc, payload, batch);

  try {
    const { collectReactors, dispatchReactionMenu } = await import("./standalone-reactions.js");
    const reactors = await collectReactors(director);   // observers (live combatants)
    // collectReactors skips `defeated` combatants — ensure the dying subject
    // ITSELF is in the list so its own creature_defeated reaction can fire.
    if (placeable && !reactors.some((r) => r.actor?.uuid === actor.uuid)) {
      reactors.push({ actor, token: placeable });
    }
    // Observers' automatic rows, then observers' prompts, then the dying creature's
    // own rows. A prompt's gate is read when it is offered, so it has to see what the
    // automatic rows changed: the Grave Point this kill earns (Beyond the Realms of
    // Death) can be the one that pays for raising the corpse (Birth of the Cruel).
    // The subject stays last, as it always was: everyone answers the death before a
    // bomb's Explosion goes off, so the blast cannot take a prompt away from them.
    //
    // The reactor list is read once, up front, so an observer's automatic row can
    // down someone already on it. Only the subject reacts from 0 HP; the scan's own
    // defeat guard exempts this trigger for ANY reactor, so it cannot catch this.
    const isSubject = (r) => r.actor?.uuid === actor.uuid;
    const observers = reactors.filter((r) => !isSubject(r));
    const subject = reactors.filter(isSubject);
    const passes = [[observers, "forced"], [observers, "ask"], [subject, "forced"], [subject, "ask"]];
    for (const [list, phase] of passes) {
      for (const { actor: ra, token } of list) {
        if (!ra || !token) continue;
        if (ra.uuid !== actor.uuid && isActorDefeated(ra)) continue;
        await dispatchReactionMenu({
          director, reactor: ra, token, phase, askPassFollows: true,
          trigger: "creature_defeated", payload: defeatedPayload,
        });
      }
    }
  } catch (e) {
    warn(`defeat-reactor: emitCreatureDefeated dispatch threw for ${actor?.name}`, e);
  }
}

// A battlefield object's own trigger, to every combatant's reactions. An object
// raises no creature_defeated (it is not a creature: no on-kill farming), so an
// event that wants monsters to hear about it names its own trigger. First user:
// Soul Tithe's `soul_fragment_destroyed` (Fragment Eater, 2026-11-19; the Nox
// Priest's Soul Siphon). The caller owns the once-only rule; this only fans out.
//
// Subject = the object (reaction_source "hostile"/"enemy" etc. key off it; blank
// or "all" hears every one). `extra` is merged into the payload; each reactor gets
// its own copy, so a chain writing VAR_* (_chainVars) cannot leak into the next.
// Observers' automatic rows first, then their prompts, as for creature_defeated.
export async function emitBattlefieldObjectTrigger(director, { trigger, actor, tokenDoc = null, payload: extra = {} } = {}) {
  if (!game.user?.isGM || !director || !trigger || !actor) return;
  const base = {
    trigger,
    sourceActorUuid:  actor.uuid,
    sourceTokenUuid:  tokenDoc?.uuid ?? null,
    subjectActorUuid: actor.uuid,
    subjectTokenUuid: tokenDoc?.uuid ?? null,
    ...extra,
  };
  const copy = () => ({ ...base, ...(base._chainVars ? { _chainVars: { ...base._chainVars } } : {}) });
  try {
    const { collectReactors, dispatchReactionMenu } = await import("./standalone-reactions.js");
    const reactors = (await collectReactors(director)).filter((r) => r.actor?.uuid !== actor.uuid);
    for (const phase of ["forced", "ask"]) {
      for (const { actor: ra, token } of reactors) {
        if (!ra || !token || isActorDefeated(ra)) continue;
        await dispatchReactionMenu({ director, reactor: ra, token, phase, askPassFollows: true, trigger, payload: copy() });
      }
    }
  } catch (e) {
    warn(`defeat-reactor: ${trigger} dispatch threw for ${actor?.name}`, e);
  }
}

// ── KO / Defeated status (survivors kept on the scene at 0 HP) ────────────
// A visible, reversible marker for creatures that hit 0 HP but are NOT physically
// removed (PCs, Champions/bosses, persist tokens, and anything when auto-defeat is
// off). Mirrors the crisis-reactor reconcile: apply at HP ≤ 0, remove at HP > 0
// (revive). Carries `preventFreeAttack` so the existing free-action suppression
// also recognizes it, plus a `bdDefeated` marker other systems can gate on. The
// system's canonical "KO" status supplies the token overlay. Removed creatures
// never get it — the caller skips this when evaluateDefeat took the token.
//
// KO status (CONFIG.statusEffects id, name "KO", Incapacitate icon) is referenced
// by id, exactly as the Crisis AE references its own status id. This world has no
// core "dead" status.
const KO_STATUS_ID = "4g2B0rdJ3SiUQvUv";
const KO_STATUS_IMG = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/Incapacitate.png";
function isKoAE(e) {
  if (!e || e.disabled === true) return false;
  return e.flags?.["fabula-ultima-companion"]?.bdDefeated === true;
}
function findKoAEs(actor) {
  return (actor?.effects?.contents ?? []).filter(isKoAE);
}
function buildKoData() {
  return {
    name: "KO",
    img: KO_STATUS_IMG,
    statuses: [KO_STATUS_ID],            // renders the KO token overlay
    duration: {},                        // indefinite until HP recovers
    changes: [],                         // marker only — no computable changes
    flags: { "fabula-ultima-companion": { bdDefeated: true, preventFreeAttack: true } },
  };
}
// Canonical PC test in this codebase: absence of `npc_rank` → player character
// (mirrors invoke-core.getInvokeCapability, "no npc_rank → player character").
// Excludes bosses/Champions, Soldier/Elite monsters, and companion/ally NPCs —
// all of which carry a rank. Used to scope the on-KO cleanse to PCs (v1).
function isPlayerCharacter(actor) {
  return !String(get(actor, PATH_NPC_RANK, "") ?? "").trim();
}

// On-KO cleanse (v1: Player Characters only). When a PC reaches 0 HP, every
// buff/debuff AE on them is removed. Uses the shared `isBuffOrDebuffAE`
// classifier (skill-effects.js) — the SAME predicate as remove_tagged_ae — so
// only opt-in `system.tags` buff/debuff effects go, while resource trackers
// (persistent_counter clocks / point-pools), passive/equipment AEs, the Crisis
// AE (tags []), and the KO marker are all preserved. Imported dynamically to
// avoid a static circular import (skill-effects already imports this module's
// isActorDefeated), matching the emitCreatureDefeated dynamic-import pattern.
// GM-only, mirroring performDefeat. The caller fires this only on the KO
// transition edge (no existing KO AE yet), so it runs once per KO.
export async function cleanseBuffsDebuffsOnKO(actor) {
  if (!game.user?.isGM || !actor) return;
  let isBuffOrDebuffAE;
  try {
    ({ isBuffOrDebuffAE } = await import("./skill-effects.js"));
  } catch (e) {
    warn("defeat-reactor: could not load isBuffOrDebuffAE for on-KO cleanse", e);
    return;
  }
  // A revive riding a buff (Auto-Life / Reraise) is what this KO is waiting
  // for — it must survive the cleanse to fire (knockout-revive.js).
  const doomed = (actor.effects?.contents ?? []).filter((e) => isBuffOrDebuffAE(e) && !isKnockoutReviveEffect(e));
  if (!doomed.length) return;
  const ids = doomed.map((e) => e.id).filter(Boolean);
  try {
    // KO wipes statuses outright — no onRemoveApply follow-up (Crystal High).
    await actor.deleteEmbeddedDocuments("ActiveEffect", ids, { fuNoFollowup: true });
    log(`defeat-reactor: on-KO cleanse removed ${doomed.length} buff/debuff AE(s) from ${actor.name} — ${doomed.map((e) => e.name).join(", ")}`);
  } catch (e) {
    warn(`defeat-reactor: on-KO cleanse delete failed on ${actor.name}`, e);
  }
}

// Reconcile ONE surviving actor's Defeated AE against current HP. Idempotent:
// applies once at HP ≤ 0, removes at HP > 0, collapses accidental duplicates.
async function evaluateDefeatStatus(actor) {
  if (!actor) return null;
  if (isGuest(actor)) return null;                // guests never show Defeated
  const hp = num(get(actor, PATH_HP));
  if (hp == null) return null;
  const down = hp <= 0;
  const existing = findKoAEs(actor);
  if (down && existing.length === 0) {
    // On KO, a Player Character loses every buff/debuff (v1: PCs only — monsters
    // are already removed by evaluateDefeat before this, and bosses/Champions
    // survive but intentionally keep their effects). Cleanse BEFORE creating the
    // KO marker so the marker itself is never a cleanse candidate.
    if (isPlayerCharacter(actor)) await cleanseBuffsDebuffsOnKO(actor);
    await actor.createEmbeddedDocuments("ActiveEffect", [buildKoData()]);
    log(`defeat-reactor: applied Defeated status to ${actor.name} (hp ${hp})`);
    return "applied";
  }
  if (!down && existing.length > 0) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", existing.map((e) => e.id).filter(Boolean));
    log(`defeat-reactor: removed Defeated status from ${actor.name} (hp ${hp} > 0 — revived)`);
    return "removed";
  }
  if (down && existing.length > 1) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", existing.slice(1).map((e) => e.id).filter(Boolean));
  }
  return null;
}

// A revive written straight to HP (set_resource's restore-revive: Phoenix
// Feather) never reaches the ledger this reactor runs on, so the KO status, and
// the KO pose that keys on it, would hold until the creature's next HP event.
// Stand it up now, as the knockout-revive branch in defeatReactor does.
export async function settleRevive(actor) {
  if (!game.user?.isGM || !actor || isActorDefeated(actor)) return null;
  clearReviveTried(actor);
  clearStaysDownSettled(actor);   // back up: a later fall is a new one (stays-down.js)
  return evaluateDefeatStatus(actor);
}

// Built-in reactor — settleInstance invokes this per ledger event, passing the
// shared `firedKeys` dedup set as the third arg.
export async function defeatReactor(director, cfg, extra) {
  if (!director?.ctx) return;
  const payload = cfg?.payload ?? {};
  if (String(payload.resource ?? "").toLowerCase() !== "hp") return;   // defeat is HP-only
  const actor = cfg.casterActor;
  // On-death reactions fire FIRST (token still present), removal SECOND. Gated
  // on HP ≤ 0 (independent of the removal gates, so bosses/PCs that stay on the
  // scene still fire their on-death passives). `num` returns null on a bad read
  // — guard so a null doesn't coerce to 0 and false-trigger.
  const hp = num(get(actor, PATH_HP));
  const down = !!actor && hp != null && hp <= 0;
  // Stays down (stays-down.js): from here until the emit below has run, the side wipe
  // holds for this creature if an onlooker carries a creature_stays_down row. Sync,
  // before any await, so the hold never has a gap. Released in the finally, always.
  if (down) beginStaysDown(actor);
  else { clearReviveTried(actor); clearStaysDownSettled(actor); }
  try {
    await defeatReactorBody(director, actor, payload, extra, down);
  } finally {
    if (down) {
      endStaysDown(actor);
      // The watcher's check at the HP write was held (stays-down / Auto-Life): decide now.
      // Idempotent (no-op once ended), so running it on every fall is cheap.
      try {
        const { checkSideWipe } = await import("./state-handlers.js");
        checkSideWipe(director);
      } catch (e) { warn("defeat-reactor: side-wipe re-check after the fall threw", e); }
    }
  }
}

async function defeatReactorBody(director, actor, payload, extra, down) {
  // A battlefield object is not a creature: destroying one is not a kill, so no
  // on-defeat or on-kill reaction reads it (a Soul Fragment must not farm them).
  if (down && !isBattlefieldObject(actor)) {
    await emitCreatureDefeated(director, actor, payload, extra?.firedKeys, extra?.batch);
    // Grappled (rulings 2026-11-10): a creature that goes down is released, and
    // a grappler that goes down releases everyone it holds (grapple-hold.js).
    try { await releaseGrappleOnDown(actor); }
    catch (e) { warn("defeat-reactor: grapple release threw", e); }
    // Symbols: an NPC at 0 HP is dead, so what it bears and what it made are destroyed (symbols.js).
    try { const { onCreatureDefeated } = await import("./symbols.js"); await onCreatureDefeated(actor); }
    catch (e) { warn("defeat-reactor: symbols on defeat threw", e); }
  }
  // Its event hears about it here, ahead of the removal below, which can land at
  // once on a path with nothing to animate.
  if (down && isBattlefieldObject(actor)) {
    try {
      const { dispatchConflictEventObjectDestroyed } = await import("../conflict-event/conflict-event-runtime.js");
      const tokenDoc = await resolveDefeatedToken(actor, payload);
      await dispatchConflictEventObjectDestroyed(director, { actor, tokenDoc, firedKeys: extra?.firedKeys });
    } catch (e) { warn("defeat-reactor: object-destroyed dispatch threw", e); }
  }
  // Auto-Life / Reraise (knockout-revive.js): a creature holding a revive is
  // knocked out like any survivor — KO status, cleanse, KO pose — and NOT removed
  // yet, so its creature_knocked_out reaction can raise it.
  const reviving = down && holdsKnockoutRevive(actor);
  // A boss rule that plays this creature's fall itself (boss-rules.js ownsFall: Nidhogg's dragon turns into smoke):
  // no removal, no Champion fall, no Defeated status here. The on-defeat emit above still fired (the fall is a real 0).
  const ruleFall = down && !reviving && bossRuleOwnsFall(actor, director);
  // The removal is scheduled, not awaited: several deaths from one action play
  // together (staggered) and the settle pass waits for them at its end.
  let removed = reviving || ruleFall ? false : await evaluateDefeat(director, actor, payload, { defer: true });
  if (!removed) {
    try { cancelDefeatOnHit(actor, (await resolveDefeatedToken(actor, payload))?.uuid ?? null); }
    catch (e) { warn("defeat-reactor: cancelDefeatOnHit threw", e); }
  }
  // A Champion stays on the field, but falls first — before its KO status lands.
  if (!removed && down && !reviving && !ruleFall) await playChampionFall(actor, payload);
  // Survivors (not physically removed) get the visible, reversible Defeated
  // status; recovery (HP > 0) reconciles it off on the same reactor. Removed
  // creatures are gone — skip. (A rule-owned fall: the rule handles it.)
  if (!removed && !ruleFall) await evaluateDefeatStatus(actor);

  if (reviving) {
    await emitKnockedOut(director, actor, payload, extra?.firedKeys);
    if (isActorDefeated(actor)) {
      // The revive did not raise it (condition false, declined, no HP): it is
      // down for good this time. Stop holding the side wipe, and let the removal
      // gates decide as they would have without the revive.
      markReviveTried(actor);
      log(`defeat-reactor: ${actor.name} — knockout revive did not raise it; defeat proceeds`);
      removed = await evaluateDefeat(director, actor, payload);
    } else {
      // Raised: take the KO status off now, so it stands up with the revive
      // instead of at the next HP event.
      clearReviveTried(actor);
      await evaluateDefeatStatus(actor);
    }
    // (The side-wipe re-check runs for every fall, in defeatReactor's finally.)
  }

  // Stays down: every immediate revive has had its say (an onlooker's creature_defeated
  // heal, the knockout revive). Still at 0 → onlookers react to a fall that stuck. Once
  // per fall: the settled mark survives into later settles until the creature is back up
  // (a second HP event at 0 is not a second fall). Runs for a rule-owned fall too, and
  // for a removed Soldier (its removal is deferred; the emit needs only the onlookers).
  const dc = director?.dCombat ?? null;
  if (down && isActorDefeated(actor) && !isStaysDownSettled(actor, dc)) {
    try {
      // Ordinary battles pay nothing: dispatch only while a stays-down reactor stands (the same
      // structural test holdsStaysDown / the side-wipe hold use).
      const cmb = combatantOfActor(dc, actor);
      if (!isBattlefieldObject(actor) && !isGuest(actor) && cmb && hasStaysDownReactor(dc, cmb)) {
        await emitStaysDown(director, actor, payload, extra?.firedKeys, extra?.batch);
      }
    } catch (e) { warn("defeat-reactor: stays-down emit threw", e); }
    // A revive inside the emit (settleRevive) leaves it up: nothing to settle.
    if (isActorDefeated(actor)) markStaysDownSettled(actor, dc);
  }
}

function combatantOfActor(dc, actor) {
  const all = Array.isArray(dc?.combatants) ? dc.combatants : Object.values(dc?.combatants ?? {});
  const c = all.find((o) => o?.actorDoc?.uuid && o.actorDoc.uuid === actor?.uuid);
  return c ? { ...c, actorDoc: c.actorDoc ?? actor } : null;
}

/**
 * Fire `creature_stays_down` for `actor` (subject = the fallen creature): the ONLOOKERS'
 * rows only, never its own. Exported for a caller that turns an existing fall into one
 * that stuck later (B13: the boss-cycle return calls it for each player still at 0 HP).
 * Deduped by `csd:<uuid>` in `firedKeys` (pass a fresh Set from a non-settle caller).
 * collectReactors skips downed reactors, so a fallen Nidhogg never answers.
 */
export async function emitStaysDown(director, actor, payload, firedKeys, batch) {
  if (!actor) return;
  const key = `csd:${actor.uuid}`;
  if (firedKeys?.has?.(key)) return;
  firedKeys?.add?.(key);
  const tokenDoc = await resolveDefeatedToken(actor, payload ?? {});
  const staysPayload = buildDefeatPayload(STAYS_DOWN_TRIGGER, actor, tokenDoc, payload ?? {}, batch);
  try {
    const { collectReactors, dispatchReactionMenu } = await import("./standalone-reactions.js");
    const observers = (await collectReactors(director)).filter((r) => r.actor?.uuid !== actor.uuid);
    for (const phase of ["forced", "ask"]) {
      for (const { actor: ra, token } of observers) {
        if (!ra || !token) continue;
        if (isActorDefeated(ra)) continue;   // the list is read once; a forced row may have downed it
        await dispatchReactionMenu({
          director, reactor: ra, token, phase, askPassFollows: true,
          trigger: STAYS_DOWN_TRIGGER, payload: staysPayload,
        });
      }
    }
  } catch (e) {
    warn(`defeat-reactor: emitStaysDown dispatch threw for ${actor?.name}`, e);
  }
}
// settleInstance calls a builtin reactor's `drain` at the end of each pass.
defeatReactor.drain = drainPendingDefeats;

// Fire the knocked-out creature's OWN `creature_knocked_out` reactions — after
// the KO is applied, so a revive plays out over a real KO (status, pose). Self
// only: an onlooker reacting to a KO uses creature_defeated. Deduped per actor
// in the settle like the on-death emit, so a multi-strike kill revives once.
async function emitKnockedOut(director, actor, payload, firedKeys) {
  const key = `cko:${actor.uuid}`;
  if (firedKeys?.has?.(key)) return;
  firedKeys?.add?.(key);
  const tokenDoc = await resolveDefeatedToken(actor, payload);
  const placeable = tokenDoc?.object
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid)
    ?? null;
  if (!placeable) { warn(`defeat-reactor: ${actor.name} knocked out with no token — revive skipped`); return; }
  const koPayload = {
    trigger:          KNOCKOUT_TRIGGER,
    sourceActorUuid:  actor.uuid,
    sourceTokenUuid:  tokenDoc?.uuid ?? null,
    subjectActorUuid: actor.uuid,
    subjectTokenUuid: tokenDoc?.uuid ?? null,
    element:          payload?.element ?? null,
    cause:            payload?.cause ?? null,
    causeActorUuid:   payload?.causeActorUuid ?? null,
    causeTokenUuid:   payload?.causeTokenUuid ?? null,
  };
  try {
    const { dispatchReactionMenu } = await import("./standalone-reactions.js");
    await dispatchReactionMenu({ director, reactor: actor, token: placeable, trigger: KNOCKOUT_TRIGGER, payload: koPayload });
  } catch (e) {
    warn(`defeat-reactor: emitKnockedOut dispatch threw for ${actor?.name}`, e);
  }
}

// Emit `creature_stays_down` for a PC at 0 HP that is not settled, not a Nox Servant, while a
// stays-down reactor stands. Returns true when the emit ran (a revive inside it, or the KO it
// settles, changes the side-wipe picture, so the caller re-checks the wipe).
async function sweepStaysDown(director, c, actor) {
  try {
    const dc = director?.dCombat ?? null;
    if (c?.side !== "party" || isBattlefieldObject(actor) || isGuest(actor)) return false;
    const fl = actor.flags?.[NS] ?? {};
    if (fl.isPersistentSummon || c.tokenDoc?.flags?.[NS]?.isSummon || c.tokenDoc?.flags?.[NS]?.isPhantasm) return false;
    const hp = num(get(actor, PATH_HP));
    if (hp == null || hp > 0) return false;
    if (isStaysDownSettled(actor, dc)) return false;
    let servant = false;
    try { servant = (await import("./nox-servant.js")).isNoxServant(actor); } catch { /* module absent: not a servant */ }
    if (servant) return false;
    if (!hasStaysDownReactor(dc, { ...c, actorDoc: c.actorDoc ?? actor })) return false;
    await emitStaysDown(director, actor, { subjectTokenUuid: c.tokenUuid ?? null }, new Set());
    if (isActorDefeated(actor)) markStaysDownSettled(actor, dc);
    else await evaluateDefeatStatus(actor);
    return true;
  } catch (e) { warn("defeat-reactor: stays-down sweep threw", e); return false; }
}

// One-time sweep over all combatants — removes creatures that begin combat
// already at 0 HP (the event-driven reactor only fires on HP changes).
export async function sweepDefeat(director) {
  const combatants = director?.dCombat?.combatants ?? director?.dCombat?.turns ?? [];
  let applied = false;
  for (const c of combatants) {
    const actor = c.actor ?? (c.actorUuid ? await fromUuid(c.actorUuid).catch(() => null) : null);
    if (!actor) continue;
    // Not on the field (out-of-play.js), or a boss rule plays this creature's fall (boss-rules.js ownsFall — a Boss
    // Cycle boss down for its core's round): no removal and no Defeated status from a sweep either. This sweep runs
    // at every turn_start, so without this it put "KO" on Nidhogg's dragon in each Crystal Round.
    if (isOutOfPlay(actor) || bossRuleOwnsFall(actor, director)) continue;
    const removed = await evaluateDefeat(director, actor, { subjectTokenUuid: c.tokenUuid ?? null });
    if (!removed && (await evaluateDefeatStatus(actor)) === "applied") applied = true;
    // A PC at 0 off the ledger (a GM sheet edit, a raw actor.update, or an F5 between the tear and
    // the conversion) never went through defeatReactor, so its stays-down reaction never ran:
    // emit it here while a stays-down reactor stands (Nidhogg's Nox Servant).
    if (!removed && (await sweepStaysDown(director, c, actor))) applied = true;
  }
  // A creature set to 0 off the ledger was held only until its KO landed (stays-down.js),
  // and nothing else re-checks the side wipe after that.
  if (applied) {
    try {
      const { checkSideWipe } = await import("./state-handlers.js");
      checkSideWipe(director);
    } catch (e) { warn("defeat-reactor: side-wipe re-check after the sweep threw", e); }
  }
}
