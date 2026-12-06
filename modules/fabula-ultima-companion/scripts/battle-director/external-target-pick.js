// ============================================================================
// Battle Director target pick for systems outside the director (Opportunities).
//
// WHY (12-06): the Opportunity effects (Affliction, Advantage, Misfortune,
// Faux Pas, Lost Item, Scan, Unmask) were built before the Battle Director and
// picked targets with the old JRPG targeting overlay: every token on the canvas
// except the source, its own banner and rings, and a 30 s store-race
// workaround. In battle that is a second targeting standard next to the
// director's. Now, while a director battle runs, they pick the way a reaction
// does: the HOST GM builds the pool from the director's combat list (category
// by disposition, untargetable creatures dropped), and the picker opens on the
// owner's client through the director's remote pick, with the GM's own copy
// open too so the GM can answer for them. Outside battle nothing changes.
//
// Flow:
//   any client  pick({ sourceActorUuid, skillTarget, includeSource, title })
//     host GM   → resolve locally
//     other     → socket REQ to the host → host resolves with a remote prompt
//                 aimed at the asking user → socket RES back
//   returns { ok, cancelled, tokenUuid, reason }
//
// Messages (ns "bd-ext-pick" on the module socket; Foundry never echoes an
// emit to its sender):
//   REQ { requestId, fromUserId, hostUserId, args }
//   RES { requestId, toUserId, result }
// ============================================================================

import { hostUserId, probeHost, amHost } from "./director-host.js";
import { resolveTargetRef } from "./skill-targeting.js";
import { categoryOfSkillTarget, buildPickRow, effectNameOfTitle } from "./external-target-pick-rules.js";

const NS = "bd-ext-pick";
const CHANNEL = "module.fabula-ultima-companion";
const TAG = "[BD ext-pick]";
/** The remote pick itself waits up to 30 min; the asker waits a little longer. */
const REPLY_TIMEOUT_MS = 31 * 60 * 1000;

// ── client-side state ───────────────────────────────────────────────────────

const bdApi = () => globalThis.FUCompanion?.api?.experimental?.battleDirector ?? null;

/** Is a director battle running? Works on every client (players learn the host from its announcements). */
export function isLive() {
  try { if (bdApi()?.isRunning?.()) return true; } catch { /* fall through */ }
  try { return !!hostUserId(); } catch { return false; }
}

const _pending = new Map();   // requestId -> { resolve, timer, hostId }

function emit(event, payload) {
  try { game.socket?.emit(CHANNEL, { ns: NS, event, payload }); }
  catch (e) { console.warn(TAG, "emit failed", e); }
}

/**
 * Pick one target through the Battle Director. Resolves
 * { ok, cancelled, tokenUuid, reason }. ok:false with reason "no-host" means
 * no director battle is reachable: the caller uses its out-of-battle picker.
 */
export async function pick({ sourceActorUuid = null, skillTarget = "One Creature", includeSource = false, title = null } = {}) {
  const args = { sourceActorUuid, skillTarget, includeSource: !!includeSource, title };
  let hostId = hostUserId();
  if (!hostId) hostId = await probeHost(1500).catch(() => null);
  if (!hostId) return { ok: false, cancelled: false, tokenUuid: null, reason: "no-host" };
  if (hostId === game.user?.id && amHost()) return await hostPick({ ...args, requesterId: game.user.id });

  const requestId = foundry.utils.randomID();
  return await new Promise((resolve) => {
    const timer = setTimeout(() => settle(requestId, { ok: false, cancelled: false, tokenUuid: null, reason: "timeout" }), REPLY_TIMEOUT_MS);
    _pending.set(requestId, { resolve, timer, hostId });
    emit("REQ", { requestId, fromUserId: game.user.id, hostUserId: hostId, args });
  });
}

function settle(requestId, result) {
  const p = _pending.get(requestId);
  if (!p) return;
  _pending.delete(requestId);
  clearTimeout(p.timer);
  p.resolve(result);
}

// ── host side ───────────────────────────────────────────────────────────────

/** The source's token in the director's combat list (token actors match by actor id). */
function findCombatToken(director, actor) {
  if (!actor) return null;
  for (const c of director?.dCombat?.combatants ?? []) {
    const td = c?.tokenDoc;
    if (!td) continue;
    if (td.actor?.uuid === actor.uuid || td.actorId === actor.id || td.actor?.id === actor.id) return td;
  }
  return null;
}

export async function hostPick({ sourceActorUuid, skillTarget, includeSource, title, requesterId }) {
  const director = bdApi()?.getActiveDirector?.() ?? null;
  if (!director) return { ok: false, cancelled: false, tokenUuid: null, reason: "no-director" };
  let actor = null;
  try {
    const doc = sourceActorUuid ? await fromUuid(sourceActorUuid) : null;
    actor = doc?.actor ?? (doc?.documentName === "Actor" ? doc : null);
  } catch { /* no source */ }
  const reactorToken = findCombatToken(director, actor);
  const row = buildPickRow({ category: categoryOfSkillTarget(skillTarget), includeSource, hasReactorToken: !!reactorToken });
  const name = effectNameOfTitle(title);
  const remote = requesterId && requesterId !== game.user?.id && director.intentChannel
    ? { channel: director.intentChannel, targetUserId: requesterId, combatId: director.combatId ?? null }
    : null;
  const ctx = {
    director,
    dCombat: director.dCombat,
    reactorToken,
    reactorActor: actor ?? reactorToken?.actor ?? null,
    payload: {},
    skill: name ? { name } : null,
    remotePrompt: remote,
  };
  try {
    const r = await resolveTargetRef(row, ctx);
    const tokenUuid = r?.tokens?.[0]?.uuid ?? null;
    console.debug(TAG, "hostPick", { name, category: row.category, ok: r?.ok, tokenUuid, requesterId });
    return { ok: !!(r?.ok && tokenUuid), cancelled: !!r?.cancelled, tokenUuid, reason: r?.reason ?? null, category: row.category, sourceTokenUuid: reactorToken?.uuid ?? null };
  } catch (e) {
    console.error(TAG, "hostPick threw", e);
    return { ok: false, cancelled: false, tokenUuid: null, reason: "threw" };
  }
}

function onSocket(data) {
  if (!data || data.ns !== NS) return;
  const p = data.payload ?? {};
  if (data.event === "REQ") {
    if (p.hostUserId !== game.user?.id || !amHost()) return;
    hostPick({ ...(p.args ?? {}), requesterId: p.fromUserId })
      .then((result) => emit("RES", { requestId: p.requestId, toUserId: p.fromUserId, result }));
    return;
  }
  if (data.event === "RES") {
    if (p.toUserId !== game.user?.id) return;
    settle(p.requestId, p.result ?? { ok: false, reason: "empty-reply" });
  }
}

function install() {
  if (globalThis.__FU_BD_EXT_PICK__?.installed) return;
  game.socket?.on(CHANNEL, onSocket);
  // The host left mid-pick: give up so the Opportunity can be cancelled cleanly.
  Hooks.on("userConnected", (user, connected) => {
    if (connected) return;
    for (const [id, p] of _pending) if (p.hostId === user?.id) settle(id, { ok: false, cancelled: false, tokenUuid: null, reason: "host-left" });
  });
  // Players learn the host only from its announcements; one that loaded
  // mid-battle asks once so isLive() is right before any Opportunity.
  if (!game.user?.isGM) setTimeout(() => { probeHost(1500).catch(() => {}); }, 2000);
  const api = { installed: true, isLive, pick, categoryOfSkillTarget };
  globalThis.__FU_BD_EXT_PICK__ = api;
  try { if (globalThis.FUCompanion?.api) globalThis.FUCompanion.api.battleTargeting = api; } catch { /* optional */ }
}

if (globalThis.Hooks && globalThis.game !== undefined) Hooks.once("ready", install);
