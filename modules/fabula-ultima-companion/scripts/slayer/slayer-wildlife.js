/**
 * Wildlife Expert (Slayer, Dark Fantasy Atlas): "When you rest in the wilderness, you may ask the Game Master up to SL
 * questions about creatures in the area; the Game Master will answer truthfully."
 *
 * Automated (decisions sl-we-flow "reveal", sl-we-wild "camp"): a camp rest (RestAPI.perform → fabula.restPerformed;
 * camps only exist away from towns, the inn's rests never fire it) gives each Slayer with Wildlife Expert a pick of the
 * area's creatures, once the party is awake (the Set Out lobby): up to SL of them. Each picked creature's Monster
 * Encyclopedia page is raised to Details (13), credited to the Slayer. The GM gets one whispered line.
 * The area = where the party made camp (the camp's return point: its scene + Fabula Area), its Encounter Table rows and
 * Enemies Table rows (actor names). No table there: "No tracks here", nothing else changes.
 * The pick opens on the Slayer's player's screen (module socket); nobody online for them: the GM's own screen.
 *
 * Tests: FUCompanion.api.slayer.wildlife.run({ actors, names?, picks? }) runs one round without the camp
 * (picks = the answer, skips the dialog). globalThis.__FU_SLAYER_TEST.wildlifePicks answers the dialog in a run.
 */
import { areaCreatures, wildlifePicks, offerList } from "./slayer-rules.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Slayer][Wildlife]";
const CH = `module.${NS}`;
const ASK = "sly-wildlife-ask", REPLY = "sly-wildlife-reply";
const SKILL = "Wildlife Expert";
const DETAILS = 13;
const ASK_TIMEOUT_MS = 5 * 60 * 1000;
const WAKE_TIMEOUT_MS = 20 * 60 * 1000;
const CHIME = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Book1.ogg";

const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? game.user?.isGM ?? false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pending = new Map();   // reqId -> resolve

/** The Slayers among `actors`: [{ actor, sl }] (SL = the skill's level, 1-3). */
export function slayersOf(actors) {
  const out = [];
  for (const a of actors ?? []) {
    const it = a?.items?.find?.((i) => i.name === SKILL);
    const sl = wildlifePicks(it?.system?.props?.level ?? 0);
    if (sl > 0) out.push({ actor: a, sl });
  }
  return out;
}

const rowText = (r) => String(r?.text ?? r?.description ?? r?.name ?? "").trim();
async function tableRows(uuid) {
  if (!String(uuid ?? "").trim()) return [];
  try { const t = await fromUuid(uuid); return (t?.results?.contents ?? [...(t?.results ?? [])]).map(rowText).filter(Boolean); } catch { return []; }
}

/** Where the party made camp: the return point's scene + spot, else the current scene. → { scene, where } */
function campSpot() {
  const CAMP = globalThis.CampSystem;
  const rp = CAMP?.State?.getReturnPoint?.() ?? null;
  const scene = (rp?.sceneId ? game.scenes?.get(rp.sceneId) : null) ?? game.scenes?.active ?? null;
  const where = rp && Number.isFinite(Number(rp.x)) ? { point: { x: Number(rp.x), y: Number(rp.y) } } : null;
  return { scene, where };
}

/** The area's creatures (names of real world actors). */
export async function areaNames() {
  const { scene, where } = campSpot();
  if (!scene) return [];
  let cfg = null;
  try { cfg = globalThis.oni?.FabulaConfig?.readDungeon?.(scene, where) ?? null; } catch { cfg = null; }
  const encounterRows = await tableRows(cfg?.encounterTable);
  const enemyRows = await tableRows(cfg?.enemiesTable);
  return areaCreatures({ encounterRows, enemyRows, exists: (n) => !!game.actors?.getName?.(n) });
}

function bestOf(name) {
  const a = game.actors?.getName?.(name);
  const page = a ? globalThis.FUCompanion?.api?.encyclopedia?.getPageForActor?.(a.uuid) : null;
  return Number(page?.flags?.[NS]?.encyclopedia?.bestResult ?? 0) || 0;
}

/** The pick dialog (on this client): up to `sl` names → the picked names, or [] (skipped). */
export async function pickHere({ actorName, names, sl }) {
  const seam = globalThis.__FU_SLAYER_TEST?.wildlifePicks;
  if (Array.isArray(seam)) return seam.filter((n) => names.includes(n)).slice(0, sl);
  const offers = offerList(names, bestOf).filter((o) => !o.known);
  if (!offers.length) { ui.notifications?.info?.(`${SKILL}: you already know every creature around here.`); return []; }
  const { pickFromList } = await import("../battle-director/list-picker.js");
  const v = await pickFromList({
    title: `${SKILL} · ${actorName}`,
    subtitle: `You read the tracks around camp. Choose up to ${sl} creature${sl > 1 ? "s" : ""}: the Monster Encyclopedia fills in everything about them.`,
    options: offers.map((o) => ({ primary: o.name, value: o.name, imageUrl: game.actors?.getName?.(o.name)?.img ?? null, badge: o.best >= 7 ? "Seen" : null })),
    multiSelect: true, maxSelect: sl, confirmLabel: "Learn", cancelLabel: "Not now", dock: false, zIndex: 120,
  });
  return Array.isArray(v) ? v.slice(0, sl) : [];
}

function ownerUserId(actor) {
  const S = globalThis.FUCompanion?.api?.Spectator;
  try { if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor) ?? null; } catch { /* */ }
  const u = (game.users?.contents ?? []).filter((x) => !x.isGM && x.active && actor.testUserPermission?.(x, "OWNER")).sort((a, b) => a.id.localeCompare(b.id))[0];
  return u?.id ?? null;
}

async function askOwner(actor, names, sl) {
  const uid = ownerUserId(actor);
  if (!uid || uid === game.user.id || globalThis.__FU_SLAYER_TEST?.wildlifePicks) return pickHere({ actorName: actor.name, names, sl });
  const reqId = foundry.utils.randomID(10);
  const p = new Promise((resolve) => { pending.set(reqId, resolve); });
  game.socket.emit(CH, { type: ASK, reqId, userId: uid, actorName: actor.name, names, sl });
  const r = await Promise.race([p, wait(ASK_TIMEOUT_MS).then(() => null)]);
  pending.delete(reqId);
  return Array.isArray(r) ? r.filter((n) => names.includes(n)).slice(0, sl) : [];
}

/** One round: every Slayer in `actors` picks; the picks are written to the Encyclopedia. GM. → [{ actor, picked, reason? }] */
export async function run({ actors, names = null, picks = null } = {}) {
  const out = [];
  if (!game.user?.isGM) return out;
  const list = slayersOf(actors);
  if (!list.length) return out;
  const area = Array.isArray(names) ? names : await areaNames();
  const enc = globalThis.FUCompanion?.api?.encyclopedia;
  for (const { actor, sl } of list) {
    if (!area.length) {
      out.push({ actor: actor.name, picked: [], reason: "no-tracks" });
      notify(actor, `${SKILL}: no tracks here.`);
      continue;
    }
    const chosen = Array.isArray(picks) ? picks.filter((n) => area.includes(n)).slice(0, sl) : await askOwner(actor, area, sl);
    const done = [];
    for (const n of chosen) {
      const w = game.actors?.getName?.(n);
      if (!w || !enc?.recordResult) continue;
      try { const r = await enc.recordResult({ actorUuid: w.uuid, total: DETAILS, studierActorId: actor.id }); if (r) done.push(n); }
      catch (e) { console.warn(TAG, "recordResult failed", n, e); }
    }
    out.push({ actor: actor.name, picked: done });
    if (done.length) {
      gmLine(`${SKILL}: ${actor.name} learned ${done.join(", ")} (Monster Encyclopedia, Details).`);
      chime(actor);
    }
  }
  globalThis.__FU_SLAYER_LOG = [...(globalThis.__FU_SLAYER_LOG ?? []).slice(-40), { kind: "wildlife", out }];
  return out;
}

function gmLine(text) {
  try { ChatMessage.create({ content: `<p>${foundry.utils.escapeHTML?.(text) ?? text}</p>`, whisper: ChatMessage.getWhisperRecipients?.("GM")?.map((u) => u.id) ?? [] }); }
  catch (e) { console.log(TAG, text); }
}
function notify(actor, text) {
  const uid = ownerUserId(actor);
  if (!uid || uid === game.user.id) { ui.notifications?.info?.(text); return; }
  game.socket.emit(CH, { type: ASK, userId: uid, note: text });
}
function chime(actor) {
  const uid = ownerUserId(actor);
  try { foundry.audio?.AudioHelper?.play?.({ src: CHIME, volume: 0.5, autoplay: true, loop: false }, false); } catch { /* */ }
  if (uid && uid !== game.user.id) game.socket.emit(CH, { type: ASK, userId: uid, chime: true });
}

// ── the camp: after a rest, once the party is up (not sleeping, not in the save ceremony) ────────────────
let _restKey = null;
async function afterRest(actors) {
  if (!isPrimaryGM()) return;
  if (!slayersOf(actors).length) return;
  const key = `${Date.now()}`;
  _restKey = key;
  const CAMP = globalThis.CampSystem;
  const busy = () => { const ph = CAMP?.State?.getPhase?.(); const P = CAMP?.PHASE ?? {}; return [P.SLEEPING, P.REST_SAVE_PROMPT, P.REST_SAVING, P.REST_TITLE_PROMPT].includes(ph); };
  const t0 = Date.now();
  await wait(1500);
  while (busy() && Date.now() - t0 < WAKE_TIMEOUT_MS) await wait(1000);
  if (_restKey !== key) return;
  const ph = CAMP?.State?.getPhase?.();
  if (ph && CAMP?.PHASE && ph !== CAMP.PHASE.SET_OUT_LOBBY) return;   // left camp (title screen) meanwhile: no pick
  try { await run({ actors }); } catch (e) { console.warn(TAG, "run failed", e); }
}

function onSocket(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === ASK && msg.userId === game.user?.id) {
    if (msg.note) { ui.notifications?.info?.(msg.note); return; }
    if (msg.chime) { try { foundry.audio?.AudioHelper?.play?.({ src: CHIME, volume: 0.5, autoplay: true, loop: false }, false); } catch { /* */ } return; }
    pickHere({ actorName: msg.actorName, names: msg.names ?? [], sl: Number(msg.sl) || 1 })
      .then((picks) => game.socket.emit(CH, { type: REPLY, reqId: msg.reqId, picks }))
      .catch(() => game.socket.emit(CH, { type: REPLY, reqId: msg.reqId, picks: [] }));
    return;
  }
  if (msg.type === REPLY && game.user?.isGM) { const r = pending.get(msg.reqId); if (r) r(msg.picks ?? []); }
}

export function installWildlife() {
  Hooks.on("fabula.restPerformed", (actors) => { afterRest(actors).catch((e) => console.warn(TAG, e)); });
  Hooks.once("ready", () => { try { game.socket.on(CH, onSocket); } catch (e) { console.warn(TAG, "socket", e); } });
}
