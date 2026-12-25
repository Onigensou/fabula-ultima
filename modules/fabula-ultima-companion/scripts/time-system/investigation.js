// ============================================================================
// Investigation — Leads (what people said) + Evidence (what the party found).
// Games with the time system only (profile feature "evidenceJournal").
//
// Content: worlds/<world>/content/investigation.json
//   { places:   { "T05": "Merchant's Guild", ... },
//     leads:    [{ id, title, who, place, when, source?, met: { npcId, location?, when? } }],
//     evidence: [{ id, title, text, where? }] }
//   `met.when` is a time-core condition (period / weekday / fog / ...).
//
// State: party actor flags.fabula-ultima-companion.investigation (saved with the game)
//   { leads: { id: { day, period, source, met: { day, period } | null } },
//     evidence: { id: { day, period, source } },
//     meetings: [{ npcId, location, day, period, weekday, weather, fog }] }
//
// A meeting is recorded whenever an event starts on a token tagged with an
// NPC routine (time-npc-routines.js): talking to someone = meeting them.
// A lead gets its Met stamp from ANY recorded meeting that fits it, so a lead
// learned after the meeting is stamped at once (scenario §6 rules).
// Learning a lead / evidence also turns on a switch of the same id (Met adds
// "<id>_MET"), so ordinary Switch conditions and days-since checks can use them.
// The journal never deduces anything: it lists what was said and found.
// ============================================================================

import { registerHandler, request as netRequest, installNet, isActingGM } from "../advancement/advancement-net.js";
import { replaceFlagData, makeSerial } from "./flag-write.js";

const MOD = "fabula-ultima-companion";
const FLAG = "investigation";
const REQ = "FU_INV_REQ", RES = "FU_INV_RES";
const S = { enabled: false, content: { places: {}, leads: [], evidence: [] } };
const empty = () => ({ leads: {}, evidence: {}, meetings: [] });
const T = () => globalThis.FU?.Time;
const GS = () => window.oni?.GameState;
const partyActor = () => GS()?.partyActor?.() ?? null;

function readState() {
  const raw = partyActor()?.flags?.[MOD]?.[FLAG];
  const s = empty();
  if (raw && typeof raw === "object") {
    Object.assign(s.leads, raw.leads ?? {});
    Object.assign(s.evidence, raw.evidence ?? {});
    if (Array.isArray(raw.meetings)) s.meetings = raw.meetings.slice();
  }
  return s;
}

// ── pure rules (exported for tests) ───────────────────────────────────────────
/** Does a recorded meeting fit a lead's Met rule? */
export function meetingFits(lead, m, matches) {
  const r = lead?.met;
  if (!r?.npcId || m?.npcId !== r.npcId) return false;
  if (r.location && m.location !== r.location) return false;
  if (r.when && !matches(r.when, m)) return false;
  return true;
}
/** Stamp every learned lead that a meeting fits. Returns ids newly met. */
export function stampLeads(state, leadsById, matches) {
  const fresh = [];
  for (const [id, rec] of Object.entries(state.leads)) {
    if (rec.met) continue;
    const lead = leadsById.get(id);
    const m = lead && state.meetings.find((mm) => meetingFits(lead, mm, matches));
    if (m) { rec.met = { day: m.day, period: m.period }; fresh.push(id); }
  }
  return fresh;
}

const leadsById = () => new Map(S.content.leads.map((l) => [l.id, l]));
const ctxMatches = (cond, m) => T().core.matches(cond, { ...m, flags: {}, flagDays: {} });
const now = () => { const c = T()?.context?.() ?? {}; return { day: c.day ?? 1, period: c.period ?? "morning", weekday: c.weekday ?? null, weather: c.weather ?? null, sky: c.sky ?? null, fog: !!c.fog }; };

// ── writes (acting GM) ───────────────────────────────────────────────────────
// one gapless update (flag-write.js) and one request at a time: two evidence rows back to back could lose the first
const serial = makeSerial();
async function write(st, reason) {
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no_party_actor" };
  await pa.update(replaceFlagData(pa, MOD, FLAG, st), { fuInvReason: reason });
  return { ok: true };
}
async function switchOn(names) {
  for (const n of names) { try { await GS()?.setSwitch?.(n, true); } catch (e) { console.warn("[FU.Investigation] switch", n, e); } }
}

function handle(p = {}) { return serial(() => handleNow(p)); }
async function handleNow(p = {}) {
  const isGM = !!game.users.get(p.requesterUserId ?? game.user.id)?.isGM;
  if (!isGM) return { ok: false, reason: "gm_only" }; // rows run on the GM; players only read
  const st = readState();
  const t = now();
  const switches = [];
  const news = { leads: [], met: [], evidence: [] };
  if (p.op === "addLead") {
    if (!leadsById().has(p.id)) return { ok: false, reason: `unknown lead ${p.id}` };
    if (!st.leads[p.id]) { st.leads[p.id] = { day: t.day, period: t.period, source: p.source ?? null, met: null }; news.leads.push(p.id); switches.push(p.id); }
  } else if (p.op === "addEvidence") {
    if (!S.content.evidence.some((e) => e.id === p.id)) return { ok: false, reason: `unknown evidence ${p.id}` };
    if (!st.evidence[p.id]) { st.evidence[p.id] = { day: t.day, period: t.period, source: p.source ?? null }; news.evidence.push(p.id); switches.push(p.id); }
  } else if (p.op === "meet") {
    if (!p.npcId) return { ok: false, reason: "no npc" };
    const m = { npcId: p.npcId, location: p.location ?? null, ...t };
    const dup = st.meetings.some((x) => x.npcId === m.npcId && x.location === m.location && x.day === m.day && x.period === m.period);
    if (!dup) st.meetings.push(m);
  } else if (p.op === "reset") {
    return write(empty(), "reset");
  } else return { ok: false, reason: `unknown op ${p.op}` };
  news.met = stampLeads(st, leadsById(), ctxMatches);
  for (const id of news.met) switches.push(`${id}_MET`);
  const r = await write(st, p.op);
  await switchOn(switches);
  if (news.leads.length || news.met.length || news.evidence.length) game.socket?.emit(`module.${MOD}`, { type: "fuInvNews", news });
  if (news.leads.length || news.met.length || news.evidence.length) Hooks.callAll("fuInvestigationNews", news);
  return { ...r, news };
}

// ── auto-meet: an event started on a routine-tagged NPC token ────────────────
Hooks.on("oniEventExecuteStart", ({ sceneId, sourceId } = {}) => {
  if (!S.enabled || !isActingGM()) return;
  const scene = game.scenes.get(sceneId);
  const tok = scene?.tokens?.get(sourceId);
  const tag = tok?.flags?.[MOD]?.routine ?? tok?.actor?.flags?.[MOD]?.routine;
  if (!tag?.npcId) return;
  const location = String(scene.flags?.[MOD]?.locationCode ?? "").trim() || null;
  handle({ op: "meet", npcId: String(tag.npcId), location });
});

// ── content ──────────────────────────────────────────────────────────────────
async function loadContent() {
  const url = `worlds/${game.world.id}/content/investigation.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    S.content = { places: j.places ?? {}, leads: j.leads ?? [], evidence: j.evidence ?? [] };
  } catch (e) {
    console.warn(`[FU.Investigation] no ${url} (${e.message})`);
  }
}

// ── news toast + Met jingle (every client) ───────────────────────────────────
function announce(news) {
  const L = leadsById();
  const E = new Map(S.content.evidence.map((e) => [e.id, e]));
  const h = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  const lines = [
    ...news.met.map((id) => `<b>Met</b> · ${h(L.get(id)?.title ?? id)}`),
    ...news.leads.map((id) => `New lead · ${h(L.get(id)?.title ?? id)}`),
    ...news.evidence.map((id) => `New evidence · ${h(E.get(id)?.title ?? id)}`),
  ];
  if (!lines.length) return;
  Hooks.callAll("fuInvestigationToast", { lines, met: news.met.length > 0 });
}
Hooks.on("fuInvestigationNews", announce);

const API = {
  get enabled() { return S.enabled; },
  get content() { return S.content; },
  state: readState,
  place: (code) => S.content.places?.[code] ?? code ?? "",
  /** Rows / GM console: addLead(id, source), addEvidence(id, source), meet(npcId, location) */
  addLead: (id, source) => netRequest(REQ, { op: "addLead", id, source }),
  addEvidence: (id, source) => netRequest(REQ, { op: "addEvidence", id, source }),
  meet: (npcId, location) => netRequest(REQ, { op: "meet", npcId, location }),
  reset: () => netRequest(REQ, { op: "reset" }),
  reloadContent: loadContent,
};

Hooks.once("init", () => { globalThis.FU = globalThis.FU ?? {}; globalThis.FU.Investigation = API; });
Hooks.once("fuTimeReady", async () => {
  S.enabled = !!globalThis.FU?.GameProfile?.feature?.("evidenceJournal");
  if (!S.enabled) return;
  installNet();
  registerHandler(REQ, RES, handle);
  await loadContent();
  game.socket?.on(`module.${MOD}`, (msg) => { if (msg?.type === "fuInvNews") announce(msg.news); });
  Hooks.callAll("fuInvestigationReady");
});
