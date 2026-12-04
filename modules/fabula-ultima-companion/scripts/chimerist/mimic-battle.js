/**
 * Spell Mimic in battle (Wave 2) — the GM side and the wiring. Flow decided with the user 2026-12-03 (mimic-flow.js):
 *   RESOLVE end (after the animation tail) → a hostile creature cast a learnable action → each Chimerist in the battle
 *   who can learn it is asked, one after another, in their own plate drawer (the owner's client; the GM's when the
 *   owner is offline). Skip / fail / player away → Seen. "Do not remind again until the end of battle" → that spell
 *   stops asking this battle. A pass learns it (memory full: forget, or keep it in Seen) and the System Message says so.
 *   Already known, stashed or declined → canLearn() says no → no prompt at all.
 * The other players see a small "Learning…" panel on the learner's card (sent by the answering client).
 */
import { log, warn } from "../battle-director/logger.js";
import { INTENTS } from "../battle-director/intents.js";
import { getIntentChannel } from "../battle-director/intent-channel.js";
import { watchGone, trackWait } from "../battle-director/player-presence.js";
import { tabAlert, tabAlertClear } from "../battle-director/tab-alert.js";
import { notePlateAnswered } from "../battle-director/director-player-hud.js";
import { SimMode } from "../battle-director/sim/sim-mode.js";
import { isDownCombatant } from "../battle-director/massive-keyword.js";
import * as F from "./mimic-flow.js";
import { bookState, canLearn, learn, markSeen, decline } from "./mimic-grimoire.js";
import { runMimicSession } from "./mimic-drawer.js";
import { onRest } from "./mimic-rest.js";
import * as Anim from "./mimic-anim.js";

const MOD = "fabula-ultima-companion";
const TAG = "[FU Mimic]";
const KIND = "mimic";
const ANSWER_TIMEOUT_MS = 30 * 60 * 1000;
const asked = new Set();   // action instances already offered (a multi-pass RESOLVE asks once)

const cap1 = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1).toLowerCase() : "");

/** The prompt's data, JSON-safe (it crosses the socket to the owner). */
export function buildSpec({ actor, item, creature, check, combatId }) {
  const st = bookState(actor);
  const props = item.system?.props ?? {};
  const aprops = actor.system?.props ?? {};
  const attrs = st.attrs;
  const dice = { dA: F.dieOf(aprops, attrs.attr1), dB: F.dieOf(aprops, attrs.attr2) };
  const text = F.promptText({
    learner: actor.name, creature: { name: creature.creature, species: creature.species, level: creature.level },
    spell: { name: item.name, props }, verdict: check.verdict, dl: check.dl, attrs, dice, used: st.used, cap: st.cap,
  });
  return {
    kind: KIND, combatId, token: foundry.utils.randomID(),
    actorId: actor.id, actorUuid: actor.uuid, learner: actor.name,
    key: check.key, spellName: item.name, spellImg: item.img ?? "", skillType: props.skill_type ?? "",
    attrs, dice, dl: check.dl, text, full: check.needSlots > 0, needSlots: check.needSlots,
    known: st.known.map((k) => ({ key: k.key, name: k.name, img: k.img ?? "", tier: k.tier ?? "", slots: Number(k.slots) || 1, speciesLabel: cap1(k.source?.species) })),
  };
}

function ownerUserIdFor(actor) {
  const S = globalThis.FUCompanion?.api?.Spectator;
  if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor);
  const c = (game.users?.contents ?? []).filter((u) => !u.isGM && u.active && actor.testUserPermission?.(u, "OWNER"));
  c.sort((a, b) => a.id.localeCompare(b.id));
  return c[0]?.id ?? null;
}

/**
 * Ask one learner (GM). Owner online → ONLY the owner's drawer opens (a GM copy racing it would roll the dice twice);
 * the GM's "waiting on" list offers Skip. No owner online → the GM answers in its own drawer.
 * @returns {Promise<{ pick, quiet, roll?, forgetKeys?, keepSeen?, away? }>}
 */
export async function ask(spec, actor) {
  const channel = getIntentChannel();
  const ownerUserId = ownerUserIdFor(actor);
  if (!ownerUserId || !channel) return runMimicSession(spec, { signal: (s) => sendWatch(spec, s) });

  channel.broadcastMenuOpen({ targetUserId: ownerUserId, menuSpec: spec });
  const remote = channel.awaitIntent(INTENTS.MIMIC_ANSWERED, { fromUserId: ownerUserId, timeoutMs: ANSWER_TIMEOUT_MS });
  let stopGone = () => {}, stopWait = () => {};
  const gone = new Promise((res) => {
    const skip = () => res({ source: "gone" });
    stopGone = watchGone(ownerUserId, skip);
    stopWait = trackWait({ userId: ownerUserId, label: `Spell Mimic (${spec.spellName})`, actions: [{ id: "skip", label: "Skip", run: skip }] });
  });
  try {
    const r = await Promise.race([remote.then((i) => ({ source: "remote", token: i?.body?.token, answer: i?.body?.answer ?? null })), gone]);
    if (r.source === "remote" && r.answer && r.token === spec.token) return r.answer;
    if (r.source === "remote") warn(`${TAG} an answer for another prompt arrived: ${spec.spellName} goes to Seen`);
    log(`${TAG} ${spec.learner}'s player is away: ${spec.spellName} goes to Seen`);
    try { remote.abort?.("owner-gone"); } catch {}
    try { channel.broadcastMenuClose({ targetUserId: ownerUserId, kind: KIND, reason: "owner-gone" }); } catch {}
    return { pick: "skip", quiet: false, away: true };
  } catch (e) {
    warn(`${TAG} waiting for ${spec.learner}'s answer failed: kept in Seen`, e);
    try { channel.broadcastMenuClose({ targetUserId: ownerUserId, kind: KIND, reason: "error" }); } catch {}
    return { pick: "skip", quiet: false, away: true };
  } finally { stopGone(); stopWait(); }
}

/**
 * Put the answer into the book (GM). Returns what happened, for the log and the tests.
 * announce: false = the caller says "learned" in the System Message itself (after the learn animation, as on the mockup).
 */
export async function apply({ actor, item, creature, spec, answer, combatId, announce = true }) {
  const seenOpts = { creature: creature.creature, species: creature.species, level: creature.level, sourceUuid: creature.actorUuid, dl: spec.dl };
  const keepSeen = async () => {
    await markSeen(actor, item, seenOpts);
    if (answer?.quiet) await decline(actor, spec.key, combatId);
  };
  if (!answer || answer.pick !== "learn" || !answer.roll?.pass || answer.keepSeen) {
    await keepSeen();
    return answer?.pick === "learn" ? (answer.roll?.pass ? "kept" : "failed") : "skipped";
  }
  const res = await learn(actor, item, { ...creature, combatId: null }, { forgetKeys: answer.forgetKeys ?? [] });
  if (!res.ok) {
    warn(`${TAG} ${actor.name} passed but could not learn ${item.name} (${res.reason}): kept in Seen`);
    await keepSeen();
    return `refused:${res.reason}`;
  }
  if (announce) announceLearned(actor, item, spec);
  return "learned";
}
function announceLearned(actor, item, spec) {
  try { globalThis.FU?.SystemMessage?.broadcast?.(F.learnedLine(actor.name, item.name, spec.skillType)); } catch (e) { warn(`${TAG} System Message`, e); }
}

/** The candidates in this battle: party combatants that have Spell Mimic. */
function learnerCandidates(director, item, creature, combatId) {
  const out = [];
  const seen = new Set();
  for (const c of director?.dCombat?.combatants ?? []) {
    if (c?.side !== "party" || !c.actorDoc) continue;
    const actor = c.actorDoc;
    if (seen.has(actor.uuid)) continue;
    seen.add(actor.uuid);
    if (bookState(actor).sl < 1) continue;
    out.push({ id: actor.id, name: actor.name, actor, tokenUuid: c.tokenDoc?.uuid ?? null, ko: isDownCombatant(c), check: canLearn(actor, item, { ...creature, combatId }) });
  }
  return F.learnersOf(out);
}

/**
 * RESOLVE end (state-handlers.js, after the animation tail, before INTERNAL_DONE). GM only; never throws.
 * @param {object} director  the Battle Director
 * @param {object} ar        the action result
 */
export async function afterResolve(director, ar) {
  try {
    if (game.user?.isGM && ar?.kind === "Study") return await cameraObscura(director, ar);
    if (!game.user?.isGM || !ar || !ar.skillUuid) return;
    const inst = ar._instanceId ?? `${ar.skillUuid}|${ar.cardId ?? ""}`;
    if (asked.has(inst)) return;
    const tokenUuid = ar.attacker?.tokenUuid ?? null;
    const tokenDoc = tokenUuid ? await fromUuid(tokenUuid) : null;
    const caster = tokenDoc?.actor ?? (ar.attacker?.actorUuid ? await fromUuid(ar.attacker.actorUuid) : null);
    if (!F.castOffers({ kind: ar.kind, disposition: tokenDoc?.disposition ?? 0, casterIsCharacter: !!caster?.hasPlayerOwner,
      sim: SimMode.active, dryRun: !!director?.ctx?.dryRun })) return;
    const item = await fromUuid(ar.skillUuid);
    if (!item || !caster) return;
    asked.add(inst);
    if (asked.size > 200) asked.delete(asked.values().next().value);
    const cp = caster.system?.props ?? {};
    // the creature's own name ("Hellhound"), not the battle label ("Hellhound A")
    const creature = { creature: game.actors?.get(caster.id)?.name ?? caster.name, species: cp.species ?? "", level: Number(cp.level) || 0, actorUuid: caster.uuid };
    const combatId = director?.combatId ?? game.combat?.id ?? null;
    const learners = learnerCandidates(director, item, creature, combatId);
    // the learn animation's essence also comes from the caster's side (the mockup's other foes)
    const sideOf = (director?.dCombat?.combatants ?? []).find((c) => c?.tokenDoc?.uuid === tokenUuid)?.side ?? null;
    const others = (director?.dCombat?.combatants ?? []).filter((c) => c?.tokenDoc?.uuid && c.tokenDoc.uuid !== tokenUuid && sideOf && c.side === sideOf && !isDownCombatant(c))
      .map((c) => c.tokenDoc.uuid);
    for (const l of learners) {
      // re-check: an earlier learner's answer can't change this one's book, but a player may have learned it elsewhere
      const check = canLearn(l.actor, item, { ...creature, combatId });
      if (!check.ok) continue;
      const spec = buildSpec({ actor: l.actor, item, creature, check, combatId });
      // Wave 3: her eye catches the spell as the prompt opens; the answer plays the learn (or its slip / Not now)
      const look = Anim.eye({ casterTokenUuid: l.tokenUuid, sourceTokenUuid: tokenUuid, species: creature.species });
      let answer = null, what = "skipped";
      try {
        answer = await ask(spec, l.actor);
        what = await apply({ actor: l.actor, item, creature, spec, answer, combatId, announce: false });
      } finally {
        await Anim.answer(look, { outcome: what === "learned" ? "pass" : what === "failed" ? "fail" : "skip",
          forgot: what === "learned" && (answer?.forgetKeys?.length ?? 0) > 0, element: item.system?.props?.type_damage, otherFoeTokenUuids: others });
      }
      if (what === "learned") announceLearned(l.actor, item, spec);
      log(`${TAG} ${l.actor.name} · ${item.name}: ${what}${answer?.quiet ? " (no more reminders this battle)" : ""}`);
    }
  } catch (e) {
    warn(`${TAG} after-RESOLVE learning step failed (the battle goes on)`, e);
  }
}

// ── Camera Obscura (wave 4) ────────────────────────────────────────────────
const hasCamera = (actor) => (actor?.items?.contents ?? []).some((i) => i.name === F.CAMERA_NAME && i.system?.props?.isEquipped === true);

/** The Camera Obscura prompt's data: every spell of the studied enemy this Chimerist can learn. JSON-safe. */
export function buildCameraSpec({ actor, creature, picks, total, combatId }) {
  const st = bookState(actor);
  return {
    kind: KIND, mode: "camera", combatId, token: foundry.utils.randomID(),
    actorId: actor.id, actorUuid: actor.uuid, learner: actor.name, creature: creature.creature, total,
    spellName: `${creature.creature}'s spells`, spellImg: "", attrs: st.attrs,
    choices: picks.map(({ item, check }) => {
      const t = F.promptText({ learner: actor.name, creature: { name: creature.creature, species: creature.species, level: creature.level },
        spell: { name: item.name, props: item.system?.props ?? {} }, verdict: check.verdict, dl: 0, attrs: st.attrs, dice: { dA: 8, dB: 8 }, used: st.used, cap: st.cap });
      return { key: check.key, spellName: item.name, spellImg: item.img ?? "", skillType: item.system?.props?.skill_type ?? "",
        line: `${check.verdict.tier}${check.needSlots > 0 ? " · memory full" : ""}`, needSlots: check.needSlots,
        card: `<p>${t.theirs}</p><p><b>${t.yours}</b></p><p>${t.memory}</p>` };
    }),
    known: st.known.map((k) => ({ key: k.key, name: k.name, img: k.img ?? "", tier: k.tier ?? "", slots: Number(k.slots) || 1, speciesLabel: cap1(k.source?.species) })),
  };
}

/**
 * A Study of 13+ by a Chimerist with Camera Obscura equipped: learn one of the studied enemy's spells, no check
 * (decided 12-03), within Spell Mimic's Species limits (canLearn). Skip changes nothing (the spells are not "seen cast").
 */
async function cameraObscura(director, ar) {
  const inst = ar._instanceId ?? `study|${ar.attacker?.tokenUuid ?? ""}|${ar.target?.tokenUuid ?? ""}|${ar.roll?.total ?? ""}`;
  if (asked.has(inst)) return;
  const sTok = ar.attacker?.tokenUuid ? await fromUuid(ar.attacker.tokenUuid).catch(() => null) : null;
  const tTok = ar.target?.tokenUuid ? await fromUuid(ar.target.tokenUuid).catch(() => null) : null;
  const actor = sTok?.actor ?? (ar.attacker?.actorUuid ? await fromUuid(ar.attacker.actorUuid).catch(() => null) : null);
  const target = tTok?.actor ?? null;
  if (!actor || !target) return;
  if (!F.cameraOffers({ kind: ar.kind, total: ar.roll?.total, isFumble: !!ar.roll?.isFumble, hasCamera: hasCamera(actor), sl: bookState(actor).sl,
    targetDisposition: tTok?.disposition, studierDisposition: sTok?.disposition ?? 1, sim: SimMode.active, dryRun: !!director?.ctx?.dryRun })) return;
  asked.add(inst);
  const cp = target.system?.props ?? {};
  const creature = { creature: game.actors?.get(target.id)?.name ?? target.name, species: cp.species ?? "", level: Number(cp.level) || 0, actorUuid: target.uuid };
  const picks = (target.items?.contents ?? []).map((item) => ({ item, check: canLearn(actor, item, { ...creature, combatId: null }) })).filter((p) => p.check.ok);
  if (!picks.length) { log(`${TAG} Camera Obscura: ${creature.creature} knows no spell ${actor.name} can learn`); return; }
  const combatId = director?.combatId ?? game.combat?.id ?? null;
  const spec = buildCameraSpec({ actor, creature, picks, total: Number(ar.roll?.total) || 0, combatId });
  const learnerTok = sTok?.uuid ?? null;
  const look = Anim.eye({ casterTokenUuid: learnerTok, sourceTokenUuid: tTok.uuid, species: creature.species });
  let answer = null, what = "skipped", item = null;
  try {
    answer = await ask(spec, actor);
    item = answer?.pick === "learn" ? picks.find((p) => p.check.key === answer.choiceKey)?.item ?? null : null;
    if (item) {
      const res = await learn(actor, item, { ...creature, combatId: null }, { forgetKeys: answer.forgetKeys ?? [] });
      what = res.ok ? "learned" : `refused:${res.reason}`;
    }
  } finally {
    await Anim.answer(look, { outcome: what === "learned" ? "pass" : "skip", forgot: what === "learned" && (answer?.forgetKeys?.length ?? 0) > 0,
      element: item?.system?.props?.type_damage });
  }
  if (what === "learned") announceLearned(actor, item, { skillType: item.system?.props?.skill_type ?? "" });
  log(`${TAG} Camera Obscura · ${actor.name} · ${creature.creature}: ${what}${item ? ` (${item.name})` : ""}`);
}

// ── the player side ────────────────────────────────────────────────────────
export function registerPlayerMimicHandler(channel, isActiveDirector = () => false) {
  let closeFn = null;
  const handled = new Set();   // tokens already shown: a reconnect replays recent MENU_OPENs
  const offOpen = channel.onMenuOpen(async (spec) => {
    if (!spec || spec.kind !== KIND) return;
    if (isActiveDirector()) return;   // the GM answers its own copy in ask()
    if (handled.has(spec.token)) return;
    handled.add(spec.token);
    if (!game.user?.isGM) tabAlert(KIND, "★ Spell Mimic");
    let closedByGm = false;
    const closed = new Promise((r) => { closeFn = () => { closedByGm = true; r(); }; });
    let answer;
    try { answer = await runMimicSession(spec, { signal: (s) => sendWatch(spec, s), externalCancel: closed }); }
    catch (e) { warn(`${TAG} the prompt failed: answered Skip`, e); answer = { pick: "skip", quiet: false }; }
    closeFn = null;
    tabAlertClear(KIND);
    // The GM closed it (Skip for an away player): it has its answer already. Sending this one could be taken as
    // the answer to the NEXT prompt, which waits on the same player and intent.
    if (closedByGm) return;
    channel.emit({ type: INTENTS.MIMIC_ANSWERED, body: { token: spec.token, answer }, combatId: spec.combatId });
  });
  const offClose = channel.onMenuClose((payload) => {
    if (payload?.kind && payload.kind !== KIND) return;
    try { closeFn?.(); } catch {}
    tabAlertClear(KIND);
    if (payload?.reason === "local-won" && payload?.data?.answeredBy) notePlateAnswered({ byUserId: payload.data.answeredBy, text: "answered Spell Mimic" });
  });
  return () => { try { offOpen?.(); } catch {} try { offClose?.(); } catch {} };
}

// ── the "Learning…" panel for everyone else ────────────────────────────────
const ACTION_WATCH = "mimicWatch";
let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MOD);
    _socket.register(ACTION_WATCH, (p) => { try { showWatch(p); } catch (e) { warn(`${TAG} watch panel`, e); } });
  } catch (e) { warn(`${TAG} socket registration failed`, e); _socket = null; }
  return _socket;
}
function sendWatch(spec, s) {
  const to = (game.users?.contents ?? []).filter((u) => u.active && u.id !== game.user.id).map((u) => u.id);
  if (!to.length) return;
  ensureSocket()?.executeForUsers(ACTION_WATCH, to, { actorId: spec.actorId, learner: spec.learner, spell: spec.spellName, img: spec.spellImg, dl: spec.dl, attrs: spec.attrs, ...s });
}

/** The panel's words for one step. */
export function watchLine(p) {
  if (p.step === "prompt") return `${p.learner} is deciding: learn it? (DL ${p.dl})`;
  if (p.step === "camera") return `Camera Obscura: ${p.learner} is choosing a spell to learn.`;
  if (p.step === "roll") {
    const verdict = p.fumble ? "Fumble" : p.crit ? "Critical!" : p.pass ? "Pass" : "Fail";
    return `${p.attrs?.attr1 ?? "INS"} ${p.a} + ${p.attrs?.attr2 ?? "WLP"} ${p.b}${p.bonus ? ` + ${p.bonus}` : ""} = ${p.total} vs DL ${p.dl} · ${verdict}`;
  }
  if (p.step === "forget") return `Memory full: ${p.learner} is choosing what to forget.`;
  if (p.step === "done") {
    if (p.pick !== "learn") return `${p.learner} skipped it.`;
    if (p.learned) return `${p.learner} learns it!`;
    return p.keepSeen ? "Kept in Seen." : "Not learned. Kept in Seen.";
  }
  return "";
}
const WATCH_ID = "fu-mimic-watch";
let _hideT = null;
function showWatch(p) {
  if (!document.getElementById(`${WATCH_ID}-css`)) {
    const st = document.createElement("style");
    st.id = `${WATCH_ID}-css`;
    st.textContent = `
#${WATCH_ID} { position: fixed; z-index: 95; min-width: 260px; max-width: 360px; padding: 8px 12px; border-radius: 10px; pointer-events: none;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); border: 2px solid #7a6a55; box-shadow: 0 8px 24px rgba(0,0,0,.45);
  font: 600 13px var(--dhud-ui, "Signika", sans-serif); color: #3a3228; opacity: 0; transition: opacity 160ms ease; }
#${WATCH_ID}.in { opacity: 1; }
#${WATCH_ID} .h { display: flex; align-items: center; gap: 8px; font-weight: 800; letter-spacing: .04em; }
#${WATCH_ID} .h img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; }
#${WATCH_ID} .h small { font-weight: 700; color: #7a6a55; text-transform: uppercase; letter-spacing: .1em; font-size: 10px; }
#${WATCH_ID} .l { margin-top: 4px; } #${WATCH_ID}.pass .l { color: #2f7a43; } #${WATCH_ID}.fail .l { color: #a3313b; }`;
    document.head.appendChild(st);
  }
  let el = document.getElementById(WATCH_ID);
  if (!el) { el = document.createElement("div"); el.id = WATCH_ID; document.body.appendChild(el); }
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  el.innerHTML = `<div class="h">${p.img ? `<img src="${esc(p.img)}" alt="">` : "🧬"}<span>${esc(p.spell)}<br><small>Spell Mimic · ${esc(p.learner)}</small></span></div><div class="l">${esc(watchLine(p))}</div>`;
  const good = (p.step === "roll" && p.pass) || (p.step === "done" && p.learned);
  const bad = (p.step === "roll" && !p.pass) || (p.step === "done" && !p.learned);
  el.classList.toggle("pass", good); el.classList.toggle("fail", bad && !good);
  // On the learner's compact card when it is on screen, else top centre.
  const card = document.querySelector(`.dhud-root .dhud-card[data-actor-id="${p.actorId}"]`);
  const r = card?.getBoundingClientRect?.();
  if (r && r.width) { el.style.left = `${Math.round(r.left + r.width / 2)}px`; el.style.top = `${Math.round(r.top - 8)}px`; el.style.transform = "translate(-50%, -100%)"; }
  else { el.style.left = "50%"; el.style.top = "9%"; el.style.transform = "translateX(-50%)"; }
  requestAnimationFrame(() => el.classList.add("in"));
  clearTimeout(_hideT);
  if (p.step === "done") _hideT = setTimeout(() => { el.classList.remove("in"); setTimeout(() => { if (!el.classList.contains("in")) el.remove(); }, 200); }, 1800);
}

Hooks.once("ready", () => {
  ensureSocket();
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.mimicBattle = Object.freeze({ afterResolve, ask, apply, buildSpec, buildCameraSpec, watchLine, showWatch, onRest, _asked: asked });
  // the rest calls api.mimic.onRest (camp-system/rest-api.js, a classic script)
  if (globalThis.FUCompanion.api.mimic) globalThis.FUCompanion.api.mimic.onRest = onRest;
});
