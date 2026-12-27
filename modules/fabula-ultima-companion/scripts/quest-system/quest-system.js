// ============================================================================
// Quest system — Foundry side. API: globalThis.FU.Quests
// Games whose profile turns on feature "questLog" (Mistilteinn); in any other
// world the API exists but `enabled` is false and nothing is shown.
//
// Content:  worlds/<world>/content/quests.json   { quests: [ ...definitions ] }
//           (format: quest-core.js header). Scripts may add more with define().
// State:    party actor flags.fabula-ultima-companion.quests (saved with the game)
// Writes:   only the acting GM writes, through advancement-net (one socket,
//           one writer). Players may write their own quest notes, nothing else.
// Settings: profile config "questLog" (kinds, heard list, tracker pins).
//
// Hooks every client gets:
//   fuQuestsReady                 content loaded
//   fuQuestsChanged               the party's quest state changed (re-render)
//   fuQuestNotice  (notice)       a player-facing change: new / heard / objective /
//                                 progress / revealed / ready / done / failed / missed
//   fuQuestCompleted (notice)     a quest was completed
//
// Script use (any client; it relays to the acting GM):
//   await FU.Quests.give("fv-penny-herbs")
//   await FU.Quests.advance("fv-penny-herbs", "get", 1)
//   await FU.Quests.complete("fv-penny-herbs")             // pays the rewards
//   FU.Quests.status("fv-penny-herbs")                     // "active" | … | null
// Event rows (Quest category) and a Quest condition use the same calls.
// ============================================================================

import * as Core from "./quest-core.js";
import { registerHandler, request as netRequest, installNet, isActingGM } from "../advancement/advancement-net.js";

const MOD = "fabula-ultima-companion";
const FLAG = "quests";
const PIN_FLAG = "questPins";
const REQ = "FU_QUEST_REQ", RES = "FU_QUEST_RES";
const TAG = "[FU.Quests]";

const DEFAULT_KINDS = {
  main: { label: "Main Quest", plural: "Main Quest", c: "#e6b450", d: "#8a5a00", t: "#ffd56e", icon: "crest" },
  side: { label: "Side Quest", plural: "Side Quests", c: "#9ccf7a", d: "#2f5a1a", t: "#c6ecaa", icon: "fa-scroll" },
};

const S = {
  enabled: false,
  content: new Map(),   // from quests.json
  defined: new Map(),   // from define() (scripts / other modules)
  defs: new Map(),      // both, content first
  problems: [],
  triggers: new Map(),
  rewards: new Map(),
  faces: [],
  queue: Promise.resolve(),
  held: 0,             // hold(): a save load is replacing the flag
};

const GS = () => window.oni?.GameState ?? window.oni?.EventSystem?.GameState;
const partyActor = () => GS()?.partyActor?.() ?? null;
const cfg = () => globalThis.FU?.GameProfile?.config?.("questLog") ?? {};
const kinds = () => ({ ...DEFAULT_KINDS, ...(cfg().kinds ?? {}) });
const kindOf = (k) => kinds()[k] ?? kinds().side;
const nameKey = (s) => window.oni?.EventSystem?.Logic?.nameKey?.(s) ?? String(s ?? "").trim().toLowerCase();

function now() {
  const c = globalThis.FU?.Time?.context?.() ?? {};
  return { day: c.day ?? 1, period: c.period ?? "morning" };
}
function rebuildDefs() {
  S.defs = new Map([...S.content, ...S.defined]);
}
function readState() {
  return Core.normalizeState(partyActor()?.flags?.[MOD]?.[FLAG]);
}

// ── writes (acting GM) ───────────────────────────────────────────────────────
async function write(st) {
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no_party_actor" };
  // Replace, not merge: a removed quest must really leave the flag.
  await pa.update({ [`flags.${MOD}.-=${FLAG}`]: null }, { render: false, fuQuestInternal: true });
  await pa.update({ [`flags.${MOD}.${FLAG}`]: st }, { fuQuestWrite: true });
  return { ok: true };
}

async function switchOn(names) {
  for (const n of names) { try { await GS()?.setSwitch?.(n, true); } catch (e) { console.warn(TAG, "switch", n, e); } }
}

/** Hand out rewards: zenit to the party stash, items into the party bag. */
async function pay(list) {
  const core = window["oni.ItemTransferCore"];
  const party = await GS()?.refresh?.() ?? partyActor();
  if (!party) return;
  const group = globalThis.FU?.Feedback?.group ?? ((f) => f());
  await group(async () => {
    for (const { id, rewards } of list) for (const r of rewards) {
      try {
        if (r.type === "zenit") {
          if (r.amount > 0) await core?.adjustZenit?.({ actorUuid: party.uuid, delta: r.amount, requestedByUserId: game.user.id, announce: true });
        } else if (r.type === "item") {
          const item = await itemFor(r);
          if (!item) { console.warn(TAG, `quest ${id}: no item "${r.item}" to give`); continue; }
          await core?.grantItemToActor?.({ itemUuid: item.uuid, quantity: r.qty ?? 1, receiverActorUuid: party.uuid, requestedByUserId: game.user.id });
        } else if (S.rewards.has(r.type)) {
          await S.rewards.get(r.type).grant?.(r, { questId: id, party });
        }
      } catch (e) { console.warn(TAG, `quest ${id}: reward failed`, r, e); }
    }
  });
}

/** The world item a reward names: its uuid if it still resolves, else by name. */
async function itemFor(r) {
  if (r.uuid) { try { const it = await fromUuid(r.uuid); if (it?.documentName === "Item") return it; } catch { /* by name */ } }
  const want = nameKey(r.item);
  const hits = (game.items?.contents ?? []).filter((i) => nameKey(i.name) === want);
  return hits.find((i) => !i.system?.container) ?? hits[0] ?? null;
}

async function handle(p = {}) {
  const user = game.users.get(p.requesterUserId ?? game.user.id);
  const op = p.op ?? {};
  if (!user?.isGM && !Core.PLAYER_OPS.has(op.op)) return { ok: false, reason: "gm_only" };
  if (!user?.isGM && op.op === "setNotes" && op.which === "gm") return { ok: false, reason: "gm_only" };
  // One at a time: every op reads the state the previous one wrote.
  const run = S.queue.then(async () => {
    const r = Core.apply(readState(), S.defs, op, now());
    if (!r.ok) return { ok: false, reason: r.reason };
    if (r.changed) {
      const w = await write(r.state);
      if (!w.ok) return w;
    }
    if (r.switches.length) await switchOn(r.switches);
    if (r.notices.length) broadcast(r.notices);
    if (r.pay.length) await pay(r.pay);
    return { ok: true, id: r.id, obj: r.obj, reward: r.reward, notices: r.notices.length };
  });
  S.queue = run.catch(() => {});
  return run;
}

/**
 * Hold the queue (a save load replacing the quest flag). Resolves, once every
 * op queued before it has finished writing, to a release function; ops that
 * arrive meanwhile wait and then read the state the holder wrote. Without it an
 * op in flight during a load could write the old quest log back over the
 * loaded one (QA2 12-27: an abandoned run's quests survived a load).
 */
function hold() {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const reached = S.queue.then(() => {});
  S.queue = S.queue.then(() => gate);
  S.held = (S.held ?? 0) + 1;
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    S.held -= 1;
    open();
    // a sweep skipped while held runs now, on the state the holder wrote
    if (!S.held) sweepSoon();
  };
  return reached.then(() => release);
}

function broadcast(notices) {
  game.socket?.emit(`module.${MOD}`, { type: "fuQuestNews", notices });
  announce(notices);
}

/** Every client: pass notices on, only to who may see that quest. */
function announce(notices) {
  for (const n of notices) {
    const def = S.defs.get(n.id) ?? readState().quests[n.id]?.def;
    if (def?.audience && !game.user.isGM && !myActorIds().includes(def.audience)) continue;
    const k = kindOf(n.kind);
    const full = { ...n, kindLabel: k.label, giver: def?.giver ?? null, where: def?.where ?? "" };
    if (n.type === "new" && n.kind !== "main") autoPin(n.id);
    Hooks.callAll("fuQuestNotice", full);
    if (n.type === "done") Hooks.callAll("fuQuestCompleted", full);
  }
}

function myActorIds() {
  return (game.actors?.contents ?? []).filter((a) => a.isOwner && a.hasPlayerOwner).map((a) => a.id).concat(game.user.character?.id ?? []);
}

// ── pins (each user's own, on their user document) ──────────────────────────
const maxPins = () => Math.max(0, Number(cfg().tracker?.pins ?? 3));
function pins() {
  const raw = game.user?.getFlag?.(MOD, PIN_FLAG);
  return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
}
async function setPins(list) {
  const next = [...new Set(list)].slice(0, maxPins());
  await game.user.setFlag(MOD, PIN_FLAG, next);
  Hooks.callAll("fuQuestsChanged", { pins: true });
  return next;
}
async function togglePin(id) {
  const cur = pins();
  if (cur.includes(id)) return setPins(cur.filter((x) => x !== id));
  if (cur.length >= maxPins()) return { ok: false, reason: "full", max: maxPins() };
  return setPins([...cur, id]);
}
function autoPin(id) {
  const cur = pins();
  if (cur.includes(id) || cur.length >= maxPins()) return;
  setPins([...cur, id]).catch(() => {});
}

// ── reading ─────────────────────────────────────────────────────────────────
function getView(id, { gm = game.user?.isGM } = {}) {
  const st = readState();
  const rec = st.quests[id];
  if (!rec) return null;
  const def = Core.defOf(S.defs, id, rec);
  if (!Core.visibleTo(rec, def, { gm, actorIds: myActorIds() })) return null;
  return Core.view(S.defs, id, rec, { gm });
}

function list({ gm = game.user?.isGM } = {}) {
  const st = readState();
  return Object.keys(st.quests).map((id) => getView(id, { gm })).filter(Boolean)
    .sort((a, b) => (a.kind === "main" ? 0 : 1) - (b.kind === "main" ? 0 : 1) || (b.upd ? Core.stampNum(b.upd) : 0) - (a.upd ? Core.stampNum(a.upd) : 0) || b.seq - a.seq);
}

/** The giver's face for the journal: their own img, the actor's, or a resolver's. */
function face(giver) {
  if (!giver) return "";
  for (const f of S.faces) { try { const u = f(giver); if (u) return u; } catch { /* next */ } }
  if (giver.img) return giver.img;
  const a = actorOf(giver);
  return a?.img && !/mystery-man/.test(a.img) ? a.img : a?.prototypeToken?.texture?.src ?? "";
}
function actorOf(giver) {
  const k = giver?.actor;
  if (!k) return null;
  return game.actors?.get(k) ?? game.actors?.getName?.(k) ?? (k.includes(".") ? fromUuidSync?.(k) : null) ?? null;
}

/** Does this NPC token have something quest-related to say? (talk-button pip) */
function npcHasNews(tokenDoc) {
  if (!S.enabled || !tokenDoc) return false;
  const npcId = tokenDoc.flags?.[MOD]?.routine?.npcId ?? tokenDoc.actor?.flags?.[MOD]?.routine?.npcId ?? null;
  const actor = tokenDoc.actor;
  const isGiver = (g) => !!g && ((g.npc && npcId && g.npc === npcId) || (g.actor && actor && (g.actor === actor.id || g.actor === actor.name || g.actor === actor.uuid)) || (!g.actor && !g.npc && g.name && actor && nameKey(g.name) === nameKey(actor.name)));
  const st = readState();
  for (const [id, def] of S.defs) {
    if (!isGiver(def.giver) || def.offerPip === false) continue;
    const rec = st.quests[id];
    if (!rec) { if (!def.offerWhen || GS()?.getSwitch?.(def.offerWhen)) return true; continue; }
    if (rec.shown !== false && (rec.status === "ready" || rec.status === "heard")) return true;
  }
  for (const [id, rec] of Object.entries(st.quests)) {
    if (rec.def && rec.shown !== false && rec.status === "ready" && isGiver(rec.def.giver) && !S.defs.has(id)) return true;
  }
  return false;
}

// ── triggers ────────────────────────────────────────────────────────────────
// Two shapes:
//   evaluate(auto, ctx) → number   polled: the engine asks "how many now?"
//                                  (bag counts, switches) after the world changes
//   match(auto, data)   → number   pushed: signal(type, data) says something
//                                  happened (talked, defeated, entered); the
//                                  objective goes up by what match returns
function registerTrigger(type, t) {
  if (!type || !t || (typeof t.evaluate !== "function" && typeof t.match !== "function")) throw new Error("registerTrigger(type, { evaluate | match })");
  S.triggers.set(type, t);
}

function openObjectives() {
  const st = readState();
  const out = [];
  for (const [id, rec] of Object.entries(st.quests)) {
    if (!Core.OPEN.has(rec.status)) continue;
    const def = Core.defOf(S.defs, id, rec);
    for (const o of def?.objectives ?? []) if (o.auto && (rec.obj?.[o.id]?.s ?? "open") !== "failed") out.push({ id, rec, o });
  }
  return out;
}

let sweepTimer = null;
function sweepSoon() {
  if (!S.enabled || !isActingGM()) return;
  clearTimeout(sweepTimer);
  sweepTimer = setTimeout(sweep, 400);
}
async function sweep() {
  // a load is replacing the quest flag: counts read now would be the old run's (release sweeps again)
  if (S.held) return;
  const byQuest = new Map();
  for (const { id, rec, o } of openObjectives()) {
    const t = S.triggers.get(o.auto.type);
    if (!t?.evaluate) continue;
    let n;
    try { n = Number(t.evaluate(o.auto, { questId: id, objective: o })) || 0; } catch (e) { console.warn(TAG, "trigger", o.auto.type, e); continue; }
    const want = o.count ? Math.min(o.count, n) : (n > 0 ? 1 : 0);
    const cur = rec.obj?.[o.id] ?? {};
    const have = o.count ? Number(cur.c ?? 0) : (cur.s === "done" ? 1 : 0);
    if (want === have) continue;
    if (!byQuest.has(id)) byQuest.set(id, {});
    byQuest.get(id)[o.id] = want;
  }
  for (const [id, counts] of byQuest) await handle({ op: { op: "sync", id, counts } });
}

async function signal(type, data = {}) {
  if (!S.enabled || !isActingGM()) return;
  const t = S.triggers.get(type);
  if (!t?.match) return;
  for (const { id, rec, o } of openObjectives()) {
    if (o.auto.type !== type || (rec.obj?.[o.id]?.s ?? "open") === "done") continue;
    let n = 0;
    try { n = Number(t.match(o.auto, data)) || 0; } catch (e) { console.warn(TAG, "trigger", type, e); }
    if (n > 0) await handle({ op: { op: "advance", id, obj: o.id, n } });
  }
}

const has = (list, v) => (Array.isArray(list) ? list : [list]).some((x) => x && v && nameKey(x) === nameKey(v));
function builtInTriggers() {
  // Party holds N of an item (stash + every member, worn gear too).
  registerTrigger("item", { evaluate: (a) => GS()?.bagCount?.(a.item) ?? 0 });
  // An event switch is on.
  registerTrigger("switch", { evaluate: (a) => (GS()?.getSwitch?.(a.switch) ? 1 : 0) });
  // Talked to someone: an event started on their token.
  registerTrigger("talk", { match: (a, d) => (has(a.talk, d.npcId) || has(a.talk, d.actorName) || has(a.talk, d.actorId) ? 1 : 0) });
  // A creature of that name was defeated.
  registerTrigger("defeat", { match: (a, d) => (has(a.defeat, d.name) ? 1 : 0) });
  // The party arrived on a map (scene name, id, or its location code).
  registerTrigger("enter", { match: (a, d) => (has(a.enter, d.sceneName) || has(a.enter, d.sceneId) || has(a.enter, d.location) ? 1 : 0) });
}

function wireTriggers() {
  for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item) => { if (item?.parent?.documentName === "Actor") sweepSoon(); });
  Hooks.on("updateActor", (actor, change, opts) => {
    if (opts?.fuQuestWrite || opts?.fuQuestInternal) return;
    if (actor?.id === partyActor()?.id) sweepSoon();
  });
  Hooks.on("oniEventExecuteStart", ({ sceneId, sourceId } = {}) => {
    if (!S.enabled || !isActingGM()) return;
    const tok = game.scenes.get(sceneId)?.tokens?.get(sourceId);
    if (!tok) return;
    const npcId = tok.flags?.[MOD]?.routine?.npcId ?? tok.actor?.flags?.[MOD]?.routine?.npcId ?? null;
    signal("talk", { npcId, actorId: tok.actor?.id ?? null, actorName: tok.actor?.name ?? tok.name, tokenId: tok.id, sceneId });
  });
  Hooks.on("oni:reactionPhase", async (p) => {
    if (p?.trigger !== "creature_defeated" || !isActingGM()) return;
    const a = p.defeatedActorUuid ? await fromUuid(p.defeatedActorUuid).catch(() => null) : null;
    if (a) signal("defeat", { name: a.name, actorId: a.id });
  });
  Hooks.on("updateScene", (scene, change) => {
    if (change?.active !== true) return;
    signal("enter", { sceneId: scene.id, sceneName: scene.name, location: String(scene.flags?.[MOD]?.locationCode ?? "") || null });
  });
  Hooks.on("fuTimeChanged", () => { if (S.enabled && isActingGM()) handle({ op: { op: "tick" } }); });
}

// ── content ─────────────────────────────────────────────────────────────────
async function loadContent() {
  const url = `worlds/${game.world.id}/content/quests.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (r.status === 404) { S.content = new Map(); }
    else {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { defs, problems } = Core.loadDefs(await r.json());
      S.content = defs; S.problems = problems;
    }
  } catch (e) {
    console.warn(TAG, `could not read ${url} (${e.message})`);
  }
  rebuildDefs();
  const lint = check();
  if (lint.length && game.user.isGM) console.warn(TAG, `${lint.length} content problem(s):\n - ${lint.join("\n - ")}`);
}
function check() {
  return [...S.problems, ...Core.lint(S.defs, { triggers: [...S.triggers.keys()], rewards: ["zenit", "item", "text", ...S.rewards.keys()] })];
}

// ── API ─────────────────────────────────────────────────────────────────────
const send = (op) => (S.enabled ? netRequest(REQ, { op }) : Promise.resolve({ ok: false, reason: "quest log is off in this game" }));
const API = {
  get enabled() { return S.enabled; },
  get defs() { return S.defs; },
  kinds, kindOf,
  config: cfg,

  // story path
  give: (id, { source } = {}) => send({ op: "give", id, source }),
  offer: (id) => send({ op: "offer", id }),
  advance: (id, obj, n = 1) => send({ op: "advance", id, obj, n }),
  setCount: (id, obj, n) => send({ op: "setCount", id, obj, n }),
  completeObjective: (id, obj) => send({ op: "completeObjective", id, obj }),
  failObjective: (id, obj) => send({ op: "failObjective", id, obj }),
  reopenObjective: (id, obj) => send({ op: "reopenObjective", id, obj, force: true }),
  reveal: (id, obj) => send({ op: "reveal", id, obj }),
  hideObjective: (id, obj) => send({ op: "hideObjective", id, obj }),
  revealReward: (id, reward = "*") => send({ op: "revealReward", id, reward }),
  hideReward: (id, reward = "*") => send({ op: "hideReward", id, reward }),
  revealHint: (id) => send({ op: "revealHint", id }),
  hideHint: (id) => send({ op: "hideHint", id }),
  complete: (id, { rewards = "auto" } = {}) => send({ op: "complete", id, rewards }),
  payRewards: (id) => send({ op: "payRewards", id }),
  fail: (id) => send({ op: "fail", id }),
  miss: (id) => send({ op: "miss", id }),
  reopen: (id) => send({ op: "reopen", id }),
  show: (id) => send({ op: "show", id }),
  hide: (id) => send({ op: "hide", id }),
  reset: (id) => send({ op: "reset", id }),
  remove: (id) => send({ op: "remove", id }),
  batch: (ops) => send({ op: "batch", ops }),

  // GM editor (same rules; the editor sends these)
  create: (def, { shown = false, status = "active" } = {}) => send({ op: "create", def, shown, status }),
  edit: (id, patch) => send({ op: "edit", id, patch }),
  addObjective: (id, obj, at) => send({ op: "addObjective", id, obj, at }),
  editObjective: (id, obj, patch) => send({ op: "editObjective", id, obj, patch }),
  moveObjective: (id, obj, to) => send({ op: "moveObjective", id, obj, to }),
  removeObjective: (id, obj) => send({ op: "removeObjective", id, obj }),
  addReward: (id, reward) => send({ op: "addReward", id, reward }),
  setReward: (id, reward, patch) => send({ op: "setReward", id, reward, patch }),
  removeReward: (id, reward) => send({ op: "removeReward", id, reward }),
  setNotes: (id, text, which = "party") => send({ op: "setNotes", id, text, which }),
  restore: (id, rec) => send({ op: "restore", id, rec }),
  op: (raw) => send(raw),

  // reading
  state: readState,
  get: getView,
  list,
  status: (id) => readState().quests[id]?.status ?? null,
  is: (id, status) => (readState().quests[id]?.status ?? null) === status,
  objective: (id, obj) => getView(id, { gm: true })?.objectives.find((o) => o.id === obj) ?? null,
  face,
  npcHasNews,
  check,
  toJSON: (id) => { const v = getView(id, { gm: true }); return v ? Core.toContentJSON(v.def) : null; },
  parseObjectiveText: Core.parseObjectiveText,

  // pins (this user's tracker)
  pins, setPins, togglePin, get maxPins() { return maxPins(); },

  // extension points
  registerTrigger,
  signal: (type, data) => signal(type, data),
  registerReward: (type, r) => { if (!type || typeof r?.grant !== "function") throw new Error("registerReward(type, { grant, label? })"); S.rewards.set(type, r); },
  rewardLabel: (r) => S.rewards.get(r?.type)?.label?.(r) ?? null,
  registerFaceResolver: (fn) => { if (typeof fn === "function") S.faces.unshift(fn); },
  define: (def) => { const d = Core.normalizeDef(def); if (!d.id) throw new Error("define(): quest needs an id"); S.defined.set(d.id, d); rebuildDefs(); return d; },
  reloadContent: loadContent,
  sweep: () => sweep(),
  // save system: hold quest writes while a load replaces the flag
  hold,
};

Hooks.once("init", () => { globalThis.FU = globalThis.FU ?? {}; globalThis.FU.Quests = API; });
Hooks.once("ready", async () => {
  S.enabled = !!globalThis.FU?.GameProfile?.feature?.("questLog");
  if (!S.enabled) return;
  installNet();
  registerHandler(REQ, RES, handle);
  builtInTriggers();
  wireTriggers();
  await loadContent();
  game.socket?.on(`module.${MOD}`, (msg) => { if (msg?.type === "fuQuestNews") announce(msg.notices ?? []); });
  Hooks.on("updateActor", (actor, change) => {
    if (actor?.id !== partyActor()?.id) return;
    // The write clears the flag, then sets it: only the second step is news
    // (reacting to the first would flash an empty journal).
    if (foundry.utils.hasProperty(change, `flags.${MOD}.${FLAG}`)) Hooks.callAll("fuQuestsChanged", {});
  });
  Hooks.callAll("fuQuestsReady");
  sweepSoon();
});
