// ============================================================================
// Quest system — pure rules (no Foundry). Tested by quest-core.test.mjs.
//
// A quest DEFINITION says what the quest is (content/quests.json, or made by
// the GM at the table). A quest RECORD says how far the party got (saved on
// the party actor). The record may carry its own copy of the definition
// ("fork"): that happens the first time the GM edits a content quest, and is
// how GM-made quests are stored. Otherwise the content file stays the truth,
// so a typo fixed in quests.json reaches saves that already took the quest.
//
// Definition (normalizeDef):
//   { id, kind, title, giver: { name, img, actor, npc } | null,
//     where, said, hint, hintHidden, summary, report,
//     objectives: [{ id, text, count, hidden, optional, auto }],
//     rewards:    [{ id, type: "zenit"|"item"|"text"|<registered>, amount, item, uuid, img, qty, text, hidden }],
//     readyWhen: "all" | [objective ids], completeBy: "report" | "auto",
//     next, offerWhen, audience, limit: { day, period } | null, order }
//
// Record:
//   { status: heard|active|ready|done|failed|missed, shown, seq,
//     at, upd, end: { day, period },
//     obj:  { <objective id>: { s: open|done|failed, c, hid, at } },
//     rhid: { <reward id>: bool }, hintShown, paid, def?,
//     last: { text, day, period }, notes: { party, gm } }
//
// apply(state, defs, op, now) never mutates its input; it returns the new
// state plus what the caller has to do on the Foundry side:
//   notices  [{ type, id, ... }]   for toasts / banners / the tracker peek
//   switches [name]                event switches to turn on
//   pay      [{ id, rewards }]     rewards to hand out now
// ============================================================================

export const SCHEMA = 1;
export const STATUSES = Object.freeze(["heard", "active", "ready", "done", "failed", "missed"]);
export const OPEN = new Set(["active", "ready"]);
export const CLOSED = new Set(["done", "failed", "missed"]);
export const OBJ_STATES = Object.freeze(["open", "done", "failed"]);
const LOG_MAX = 60;

const str = (v) => String(v ?? "").trim();
const int = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };
const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export function emptyState() { return { v: SCHEMA, seq: 0, quests: {}, log: [] }; }

export function normalizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== "object") return s;
  s.seq = int(raw.seq, 0);
  if (raw.quests && typeof raw.quests === "object") for (const [id, r] of Object.entries(raw.quests)) if (r && typeof r === "object") s.quests[id] = clone(r);
  if (Array.isArray(raw.log)) s.log = raw.log.slice(-LOG_MAX);
  return s;
}

// ── definitions ──────────────────────────────────────────────────────────────
function normGiver(g) {
  if (!g) return null;
  if (typeof g === "string") return { name: g, img: "", actor: g, npc: "" };
  const o = { name: str(g.name), img: str(g.img), actor: str(g.actor), npc: str(g.npc) };
  return o.name || o.img || o.actor || o.npc ? o : null;
}

function normAuto(a) {
  if (!a || typeof a !== "object") return null;
  const type = str(a.type) || (a.item ? "item" : a.switch ? "switch" : a.talk ? "talk" : a.defeat ? "defeat" : a.enter ? "enter" : "");
  if (!type) return null;
  return { ...clone(a), type };
}

export function normalizeObjective(o, i = 0) {
  const x = typeof o === "string" ? { text: o } : (o ?? {});
  const out = { id: str(x.id) || `o${i + 1}`, text: str(x.text) };
  const count = int(x.count, 0);
  if (count > 1) out.count = count;
  if (x.hidden) out.hidden = true;
  if (x.optional) out.optional = true;
  const auto = normAuto(x.auto);
  if (auto) out.auto = auto;
  return out;
}

export function normalizeReward(r, i = 0) {
  const x = r ?? {};
  const type = str(x.type) || (x.amount !== undefined ? "zenit" : x.item ? "item" : "text");
  const out = { id: str(x.id) || `r${i + 1}`, type };
  if (type === "zenit") out.amount = Math.max(0, int(x.amount, 0));
  else if (type === "item") { out.item = str(x.item ?? x.name); out.qty = Math.max(1, int(x.qty, 1)); if (x.uuid) out.uuid = str(x.uuid); if (x.img) out.img = str(x.img); }
  else if (type === "text") out.text = str(x.text);
  else Object.assign(out, clone(x), { id: out.id, type });
  if (x.hidden) out.hidden = true;
  return out;
}

/** Give every objective / reward a unique id (a later duplicate gets a suffix). */
function uniqueIds(list) {
  const seen = new Set();
  for (const o of list) { let id = o.id, k = 2; while (seen.has(id)) id = `${o.id}_${k++}`; o.id = id; seen.add(id); }
  return list;
}

export function normalizeDef(d) {
  const x = d ?? {};
  const def = {
    id: str(x.id),
    kind: str(x.kind) || "side",
    title: str(x.title) || "Untitled quest",
    giver: normGiver(x.giver),
    where: str(x.where), said: str(x.said), hint: str(x.hint), summary: str(x.summary), report: str(x.report),
    objectives: uniqueIds((Array.isArray(x.objectives) ? x.objectives : []).map(normalizeObjective)),
    rewards: uniqueIds((Array.isArray(x.rewards) ? x.rewards : []).map(normalizeReward)),
    readyWhen: Array.isArray(x.readyWhen) ? x.readyWhen.map(str).filter(Boolean) : "all",
    completeBy: x.completeBy === "auto" ? "auto" : "report",
    next: str(x.next), offerWhen: str(x.offerWhen), audience: str(x.audience),
    limit: x.limit && Number.isFinite(Number(x.limit.day)) ? { day: int(x.limit.day, 1), period: str(x.limit.period) || "night" } : null,
    order: int(x.order, 0),
  };
  if (x.hintHidden) def.hintHidden = true;
  return def;
}

/** Content file → Map(id → def), plus the problems a content check should show. */
export function loadDefs(json) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.quests) ? json.quests : [];
  const map = new Map();
  const problems = [];
  for (const raw of list) {
    const def = normalizeDef(raw);
    if (!def.id) { problems.push(`a quest without an id ("${def.title}")`); continue; }
    if (map.has(def.id)) problems.push(`duplicate quest id ${def.id}`);
    map.set(def.id, def);
  }
  return { defs: map, problems };
}

/** Content check: what would break at the table. `known` = { triggers, rewards } type names. */
export function lint(defs, known = {}) {
  const out = [];
  const trig = new Set(known.triggers ?? ["item", "switch", "talk", "defeat", "enter"]);
  const rew = new Set(known.rewards ?? ["zenit", "item", "text"]);
  for (const d of defs.values()) {
    const where = `quest ${d.id}`;
    if (d.next && !defs.has(d.next)) out.push(`${where}: next "${d.next}" is not a quest`);
    if (!d.objectives.length) out.push(`${where}: no objectives`);
    for (const o of d.objectives) {
      if (!o.text) out.push(`${where}: objective ${o.id} has no text`);
      if (o.auto && !trig.has(o.auto.type)) out.push(`${where}: objective ${o.id} uses unknown trigger "${o.auto.type}"`);
    }
    if (Array.isArray(d.readyWhen)) for (const id of d.readyWhen) if (!d.objectives.some((o) => o.id === id)) out.push(`${where}: readyWhen names missing objective ${id}`);
    for (const r of d.rewards) {
      if (!rew.has(r.type)) out.push(`${where}: reward ${r.id} has unknown type "${r.type}"`);
      if (r.type === "item" && !r.item && !r.uuid) out.push(`${where}: item reward ${r.id} names no item`);
    }
  }
  return out;
}

// ── reading a quest ──────────────────────────────────────────────────────────
export const defOf = (defs, id, rec) => rec?.def ?? defs.get(id) ?? null;

function objState(rec, o) {
  const r = rec?.obj?.[o.id] ?? {};
  const s = OBJ_STATES.includes(r.s) ? r.s : "open";
  return { s, c: Math.max(0, int(r.c, 0)), hid: r.hid ?? !!o.hidden, at: r.at ?? null };
}

function requiredIds(def) {
  if (Array.isArray(def.readyWhen)) return def.readyWhen;
  return def.objectives.filter((o) => !o.optional).map((o) => o.id);
}

/** Are all objectives the quest needs done? (A quest with none is never ready by itself.) */
export function allRequiredDone(def, rec) {
  const ids = requiredIds(def);
  if (!ids.length) return false;
  return ids.every((id) => { const o = def.objectives.find((x) => x.id === id); return o && objState(rec, o).s === "done"; });
}

/**
 * Everything a screen needs, already merged. `gm` decides what hidden things
 * look like: players get "???" stand-ins, the GM gets the real text + flags.
 */
export function view(defs, id, rec, { gm = false } = {}) {
  const def = defOf(defs, id, rec);
  if (!def || !rec) return null;
  let current = null;
  const objectives = def.objectives.map((o) => {
    const st = objState(rec, o);
    const v = { id: o.id, text: o.text, state: st.s, count: o.count ? Math.min(st.c, o.count) : 0, need: o.count ?? 0, hidden: st.hid, optional: !!o.optional, auto: o.auto ?? null, at: st.at };
    if (st.hid && !gm) { v.text = ""; v.count = 0; v.need = 0; v.auto = null; }
    if (!current && st.s === "open" && !st.hid && !o.optional) current = o.id;
    return v;
  });
  for (const v of objectives) v.current = v.id === current;
  const rewards = def.rewards.map((r) => {
    const hid = rec.rhid?.[r.id] ?? !!r.hidden;
    return hid && !gm ? { id: r.id, type: "hidden", hidden: true } : { ...r, hidden: hid };
  });
  const hintShown = rec.hintShown ?? !def.hintHidden;
  return {
    id, def, rec, kind: def.kind, title: def.title, giver: def.giver, where: def.where, said: def.said, summary: def.summary,
    hint: hintShown || gm ? def.hint : "", hintShown,
    status: rec.status, shown: rec.shown !== false, seq: rec.seq ?? 0,
    at: rec.at ?? null, upd: rec.upd ?? null, end: rec.end ?? null,
    report: rec.status === "ready" ? (def.report || (def.giver?.name ? `Report back to ${def.giver.name}` : "Report back")) : "",
    objectives, rewards, current, paid: !!rec.paid,
    last: rec.last ?? null, notes: { party: rec.notes?.party ?? "", gm: gm ? rec.notes?.gm ?? "" : "" },
    next: def.next, audience: def.audience, limit: def.limit, forked: !!rec.def,
  };
}

/** What players may see at all: shown quests, and only for the right character. */
export function visibleTo(rec, def, { gm = false, actorIds = [] } = {}) {
  if (gm) return true;
  if (!rec || rec.shown === false) return false;
  if (def?.audience && !actorIds.includes(def.audience)) return false;
  return true;
}

// ── ops ──────────────────────────────────────────────────────────────────────
const stampOf = (now) => ({ day: int(now?.day, 1), period: str(now?.period) || "morning" });
/** Time order of two { day, period } stamps; period order is the time system's. */
const PERIODS = ["morning", "afternoon", "evening", "night"];
export const stampNum = (t) => (int(t?.day, 1) - 1) * 4 + Math.max(0, PERIODS.indexOf(t?.period));

/** Ops only the GM's own screen sends (editor + overrides). Players may only write notes. */
export const PLAYER_OPS = new Set(["setNotes"]);

export function apply(stateIn, defs, op, now = {}) {
  const state = normalizeState(stateIn);
  const out = { ok: true, state, notices: [], switches: [], pay: [], changed: false };
  const t = stampOf(now);
  const fail = (reason) => ({ ...out, ok: false, reason, state: stateIn });
  const id = str(op?.id);
  const rec = id ? state.quests[id] : null;
  const def = id ? defOf(defs, id, rec) : null;
  const touch = (r) => { r.upd = t; out.changed = true; };
  const last = (r, text) => { r.last = { text, ...t }; };
  const log = (text) => { state.log.push({ id, op: op.op, text, ...t }); if (state.log.length > LOG_MAX) state.log.splice(0, state.log.length - LOG_MAX); };
  const shown = (r) => r && r.shown !== false;
  const notice = (r, n) => { if (shown(r)) out.notices.push({ id, kind: defOf(defs, id, r)?.kind ?? "side", title: defOf(defs, id, r)?.title ?? id, ...n }); };
  const needQuest = () => (def ? null : fail(`unknown quest ${id || "(no id)"}`));
  const needRec = () => (rec ? null : fail(`quest ${id} has not been given`));
  const findObj = (d, oid) => d.objectives.find((o) => o.id === str(oid)) ?? null;
  const objRec = (r, oid) => { r.obj = r.obj ?? {}; return (r.obj[oid] = r.obj[oid] ?? {}); };
  // Fork: the record keeps its own copy of the definition from now on.
  const fork = (r) => { if (!r.def) r.def = clone(defOf(defs, id, r)); return r.def; };

  // After objective changes: ready / done / back to active.
  const settle = (r) => {
    const d = defOf(defs, id, r);
    if (!d || !OPEN.has(r.status)) return;
    const all = allRequiredDone(d, r);
    if (all && r.status === "active") {
      if (d.completeBy === "auto") return finish(r, "done", { rewards: "auto" });
      r.status = "ready"; last(r, d.report || (d.giver?.name ? `Report back to ${d.giver.name}` : "Report back"));
      notice(r, { type: "ready" }); out.switches.push(`Q_${id}_READY`); log("ready");
    } else if (!all && r.status === "ready") {
      r.status = "active"; log("back to active");
    }
  };
  const finish = (r, status, { rewards = "auto" } = {}) => {
    const d = defOf(defs, id, r);
    r.status = status; r.end = t; touch(r);
    if (status === "done") {
      out.switches.push(`Q_${id}_DONE`);
      if (rewards !== "hold" && !r.paid) { out.pay.push({ id, rewards: payable(d, r) }); r.paid = true; }
      last(r, "Completed"); notice(r, { type: "done", rewards: r.paid ? payable(d, r).map(publicReward) : [] });
    } else {
      out.switches.push(`Q_${id}_${status.toUpperCase()}`);
      last(r, status === "failed" ? "Failed" : "Missed"); notice(r, { type: status });
    }
    log(status);
  };
  const markObj = (r, o, s) => {
    const or = objRec(r, o.id);
    if ((or.s ?? "open") === s) return false;
    or.s = s; or.at = t;
    if (s === "done" && o.count) or.c = o.count;
    touch(r);
    const hid = or.hid ?? !!o.hidden;
    if (s === "done") {
      last(r, hid ? "A task was done" : o.text);
      notice(r, { type: "objective", obj: o.id, text: hid ? "" : o.text });
      out.switches.push(`Q_${id}_${o.id}`);
    } else if (s === "failed") {
      last(r, hid ? "A task failed" : `${o.text} (failed)`);
      notice(r, { type: "objectiveFailed", obj: o.id, text: hid ? "" : o.text });
    }
    log(`${o.id} ${s}`);
    return true;
  };
  const setCount = (r, o, n, { quiet = false } = {}) => {
    if (!o.count) return n > 0 ? markObj(r, o, "done") : markObj(r, o, "open");
    const or = objRec(r, o.id);
    const before = int(or.c, 0);
    const c = Math.max(0, Math.min(o.count, int(n, 0)));
    if (c === before && (c < o.count || or.s === "done")) return false;
    or.c = c; touch(r);
    if (c >= o.count) return markObj(r, o, "done");
    if (or.s === "done") { or.s = "open"; or.at = t; }
    const hid = or.hid ?? !!o.hidden;
    if (!quiet && c > before) { last(r, hid ? "Progress made" : `${o.text} ${c} / ${o.count}`); notice(r, { type: "progress", obj: o.id, text: hid ? "" : o.text, count: c, need: o.count }); }
    log(`${o.id} ${c}/${o.count}`);
    return true;
  };

  switch (op?.op) {
    // ── story path (scripts, event rows, triggers) ──
    case "give": {
      if (needQuest()) return needQuest();
      if (rec && rec.status !== "heard") return out; // idempotent: already taken
      const r = rec ?? (state.quests[id] = { obj: {}, notes: {} });
      r.status = "active"; r.shown = true; r.seq = ++state.seq; r.at = t; touch(r);
      if (op.source) r.source = str(op.source);
      last(r, "Taken on");
      out.switches.push(`Q_${id}`);
      notice(r, { type: "new" }); log("given");
      settle(r);
      return out;
    }
    case "offer": {
      if (needQuest()) return needQuest();
      if (rec) return out;
      const r = state.quests[id] = { status: "heard", shown: true, seq: ++state.seq, at: t, obj: {}, notes: {} };
      touch(r); out.switches.push(`Q_${id}_HEARD`); notice(r, { type: "heard" }); log("heard");
      return out;
    }
    case "advance": case "setCount": case "completeObjective": case "failObjective": case "reopenObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      if (!OPEN.has(rec.status) && !op.force) return fail(`quest ${id} is ${rec.status}`);
      const o = findObj(def, op.obj);
      if (!o) return fail(`quest ${id} has no objective ${op.obj}`);
      if (op.op === "advance") setCount(rec, o, int(objRec(rec, o.id).c, 0) + int(op.n ?? 1, 1));
      else if (op.op === "setCount") setCount(rec, o, op.n, { quiet: !!op.quiet });
      else markObj(rec, o, op.op === "completeObjective" ? "done" : op.op === "failObjective" ? "failed" : "open");
      settle(rec);
      return out;
    }
    case "sync": { // trigger sweep: { counts: { objId: n } }, quiet unless it went up
      if (!rec || !def || !OPEN.has(rec.status)) return out;
      for (const [oid, n] of Object.entries(op.counts ?? {})) { const o = findObj(def, oid); if (o) setCount(rec, o, n); }
      settle(rec);
      return out;
    }
    case "reveal": case "hideObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const o = findObj(def, op.obj);
      if (!o) return fail(`quest ${id} has no objective ${op.obj}`);
      const or = objRec(rec, o.id); const hid = op.op === "hideObjective";
      if ((or.hid ?? !!o.hidden) === hid) return out;
      or.hid = hid; touch(rec); log(`${o.id} ${hid ? "hidden" : "revealed"}`);
      if (!hid && OPEN.has(rec.status)) notice(rec, { type: "revealed", obj: o.id, text: o.text });
      settle(rec);
      return out;
    }
    case "revealReward": case "hideReward": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const hid = op.op === "hideReward";
      const ids = op.reward === "*" ? def.rewards.map((r) => r.id) : [str(op.reward)];
      rec.rhid = rec.rhid ?? {};
      for (const rid of ids) if (def.rewards.some((r) => r.id === rid)) rec.rhid[rid] = hid;
      touch(rec); log(`reward ${op.reward} ${hid ? "hidden" : "revealed"}`);
      return out;
    }
    case "revealHint": case "hideHint": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      rec.hintShown = op.op === "revealHint"; touch(rec); return out;
    }
    case "complete": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      if (rec.status === "done") return out;
      finish(rec, "done", { rewards: op.rewards === "hold" ? "hold" : "auto" });
      return out;
    }
    case "fail": case "miss": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const st = op.op === "fail" ? "failed" : "missed";
      if (rec.status === st) return out;
      finish(rec, st);
      return out;
    }
    case "payRewards": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      if (rec.paid) return out;
      out.pay.push({ id, rewards: payable(def, rec) }); rec.paid = true; touch(rec); log("rewards paid");
      return out;
    }
    case "reopen": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      if (OPEN.has(rec.status)) return out;
      rec.status = "active"; rec.shown = rec.shown ?? true; delete rec.end; touch(rec); log("reopened");
      settle(rec);
      return out;
    }
    case "show": case "hide": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const sh = op.op === "show";
      if (shown(rec) === sh) return out;
      rec.shown = sh; touch(rec); log(sh ? "shown to players" : "hidden from players");
      if (sh) notice(rec, { type: rec.status === "heard" ? "heard" : OPEN.has(rec.status) ? "new" : "updated" });
      return out;
    }
    case "reset": case "remove": {
      if (!rec) return out;
      delete state.quests[id]; out.changed = true; log(op.op === "reset" ? "progress reset" : "removed");
      return out;
    }
    case "restore": { // GM undo: put a whole record back (null = it did not exist)
      if (!id) return fail("no id");
      if (op.rec) state.quests[id] = clone(op.rec); else delete state.quests[id];
      out.changed = true; log("undo");
      return out;
    }
    case "setNotes": {
      if (needRec()) return needRec();
      const which = op.which === "gm" ? "gm" : "party";
      rec.notes = rec.notes ?? {};
      rec.notes[which] = String(op.text ?? "").slice(0, 4000);
      touch(rec);
      return out;
    }
    case "tick": { // time moved: quests past their limit are missed
      const at = stampNum(t);
      for (const [qid, r] of Object.entries(state.quests)) {
        const d = defOf(defs, qid, r);
        if (!d?.limit || !OPEN.has(r.status) || at <= stampNum(d.limit)) continue;
        const sub = apply(state, defs, { op: "miss", id: qid }, now);
        Object.assign(state, sub.state); out.notices.push(...sub.notices); out.switches.push(...sub.switches); out.changed = true;
      }
      return out;
    }

    // ── GM editor ──
    case "create": {
      const d = normalizeDef({ ...op.def, id: str(op.def?.id) || id || `q-${Date.now().toString(36)}` });
      if (state.quests[d.id] || defs.has(d.id)) return fail(`quest id ${d.id} is taken`);
      state.quests[d.id] = { status: op.status && STATUSES.includes(op.status) ? op.status : "active", shown: !!op.shown, seq: ++state.seq, at: t, upd: t, obj: {}, notes: {}, def: d };
      out.changed = true; out.id = d.id;
      state.log.push({ id: d.id, op: "create", text: "made by the GM", ...t });
      return out;
    }
    case "edit": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const p = op.patch ?? {};
      for (const k of ["title", "kind", "where", "said", "hint", "summary", "report", "next", "audience", "offerWhen"]) if (k in p) d[k] = str(p[k]);
      if ("giver" in p) d.giver = normGiver(p.giver);
      if ("completeBy" in p) d.completeBy = p.completeBy === "auto" ? "auto" : "report";
      if ("limit" in p) d.limit = p.limit ? normalizeDef({ limit: p.limit }).limit : null;
      if (!d.title) d.title = "Untitled quest";
      touch(rec);
      return out;
    }
    case "addObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const o = normalizeObjective(op.obj ?? {}, d.objectives.length);
      if (d.objectives.some((x) => x.id === o.id)) { let k = d.objectives.length + 1; while (d.objectives.some((x) => x.id === `o${k}`)) k++; o.id = `o${k}`; }
      const at = Number.isInteger(op.at) ? Math.max(0, Math.min(d.objectives.length, op.at)) : d.objectives.length;
      d.objectives.splice(at, 0, o); touch(rec); out.obj = o.id;
      if (OPEN.has(rec.status) && !o.hidden) { last(rec, `New task: ${o.text}`); notice(rec, { type: "revealed", obj: o.id, text: o.text }); }
      settle(rec);
      return out;
    }
    case "editObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const o = findObj(d, op.obj);
      if (!o) return fail(`quest ${id} has no objective ${op.obj}`);
      const p = op.patch ?? {};
      if ("text" in p) o.text = str(p.text);
      if ("count" in p) { const n = int(p.count, 0); if (n > 1) o.count = n; else delete o.count; }
      if ("optional" in p) { if (p.optional) o.optional = true; else delete o.optional; }
      if ("auto" in p) { const a = normAuto(p.auto); if (a) o.auto = a; else delete o.auto; }
      touch(rec); settle(rec);
      return out;
    }
    case "moveObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const from = d.objectives.findIndex((o) => o.id === str(op.obj));
      if (from < 0) return fail(`quest ${id} has no objective ${op.obj}`);
      const [o] = d.objectives.splice(from, 1);
      d.objectives.splice(Math.max(0, Math.min(d.objectives.length, int(op.to, from))), 0, o);
      touch(rec);
      return out;
    }
    case "removeObjective": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const i = d.objectives.findIndex((o) => o.id === str(op.obj));
      if (i < 0) return out;
      d.objectives.splice(i, 1); if (rec.obj) delete rec.obj[str(op.obj)];
      if (Array.isArray(d.readyWhen)) d.readyWhen = d.readyWhen.filter((x) => x !== str(op.obj));
      touch(rec); settle(rec);
      return out;
    }
    case "addReward": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const r = normalizeReward(op.reward ?? {}, d.rewards.length);
      // the same item again adds to it (a second drop = one more)
      const same = r.type === "item" ? d.rewards.find((x) => x.type === "item" && ((r.uuid && x.uuid === r.uuid) || (!r.uuid && x.item === r.item))) : r.type === "zenit" ? d.rewards.find((x) => x.type === "zenit") : null;
      if (same) { if (r.type === "item") same.qty += r.qty; else same.amount += r.amount; out.reward = same.id; }
      else { while (d.rewards.some((x) => x.id === r.id)) r.id = `${r.id}_`; d.rewards.push(r); out.reward = r.id; }
      touch(rec);
      return out;
    }
    case "setReward": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      const r = d.rewards.find((x) => x.id === str(op.reward));
      if (!r) return fail(`quest ${id} has no reward ${op.reward}`);
      const p = op.patch ?? {};
      if ("amount" in p) r.amount = Math.max(0, int(p.amount, 0));
      if ("qty" in p) r.qty = Math.max(1, int(p.qty, 1));
      if ("text" in p) r.text = str(p.text);
      touch(rec);
      return out;
    }
    case "removeReward": {
      if (needQuest() || needRec()) return needQuest() || needRec();
      const d = fork(rec);
      d.rewards = d.rewards.filter((x) => x.id !== str(op.reward));
      if (rec.rhid) delete rec.rhid[str(op.reward)];
      touch(rec);
      return out;
    }
    case "batch": {
      let cur = state;
      for (const sub of Array.isArray(op.ops) ? op.ops : []) {
        const r = apply(cur, defs, sub, now);
        if (!r.ok) return { ...fail(r.reason), failedOp: sub };
        cur = r.state; out.notices.push(...r.notices); out.switches.push(...r.switches); out.pay.push(...r.pay); out.changed = out.changed || r.changed;
      }
      out.state = cur;
      return out;
    }
    default:
      return fail(`unknown op ${op?.op}`);
  }
}

/** Rewards that are really handed out (custom text rewards are a promise, not an item). */
export function payable(def, rec) {
  return (def?.rewards ?? []).filter((r) => r.type !== "text").map((r) => clone(r));
}
const publicReward = (r) => ({ type: r.type, amount: r.amount, item: r.item, qty: r.qty, img: r.img, text: r.text });

// ── objective text helper for the GM editor: "Gather herbs /5" → count 5 ────
export function parseObjectiveText(s) {
  const m = String(s ?? "").match(/^(.*?)\s*\/\s*(\d{1,4})\s*$/);
  if (m && Number(m[2]) > 1) return { text: m[1].trim(), count: Number(m[2]) };
  return { text: String(s ?? "").trim() };
}

// ── content → quests.json, for a quest made at the table ───────────────────
export function toContentJSON(def) {
  const d = clone(def);
  const o = { id: d.id, kind: d.kind, title: d.title };
  if (d.giver) o.giver = d.giver;
  for (const k of ["where", "said", "hint", "summary", "report", "next", "offerWhen", "audience"]) if (d[k]) o[k] = d[k];
  o.objectives = d.objectives;
  o.rewards = d.rewards;
  if (Array.isArray(d.readyWhen)) o.readyWhen = d.readyWhen;
  if (d.completeBy === "auto") o.completeBy = "auto";
  if (d.limit) o.limit = d.limit;
  return JSON.stringify(o, null, 2);
}
