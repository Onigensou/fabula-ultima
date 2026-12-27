// ============================================================================
// Playtest Console · Story (lane PT-E) — pure logic
// ----------------------------------------------------------------------------
// No Foundry here (headless tests run it): scenario plans, consistency
// checks, plain-word condition text, the inspector's explanations and the
// travel spot list. The inspector never re-implements the game's rules: the
// caller passes the engine's own evaluators (FU.Time.core.matches /
// resolveRoutine, EventSystem.Logic.evalCondition / normalizeCondition), this
// file only puts their verdicts into words.
// ============================================================================
import { SCENARIO_BY_ID, STORY_SWITCHES, SWITCH_LABELS, RULES } from "./story-data.js";

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ── scenarios ───────────────────────────────────────────────────────────────
/** Flatten a scenario with its bases: { id, title, time, on[], off[], evidence[], quests[], overlay, allEvidence }. */
export function resolveScenario(id, seen = new Set()) {
  const sc = SCENARIO_BY_ID.get(id);
  if (!sc) throw new Error(`unknown scenario ${id}`);
  if (seen.has(id)) throw new Error(`scenario loop at ${id}`);
  seen.add(id);
  const val = new Map();          // switch → bool (later wins)
  const ev = new Set(), qs = new Set();
  let time = null;
  for (const b of sc.base ?? []) {
    const r = resolveScenario(b, new Set(seen));
    for (const n of r.on) val.set(n, true);
    for (const n of r.off) val.set(n, false);
    r.evidence.forEach((e) => ev.add(e)); r.quests.forEach((q) => qs.add(q));
    if (r.time) time = r.time;
  }
  for (const n of sc.off ?? []) val.set(n, false);
  for (const n of sc.on ?? []) val.set(n, true);
  (sc.evidence ?? []).forEach((e) => ev.add(e)); (sc.quests ?? []).forEach((q) => qs.add(q));
  if (sc.time) time = sc.time;
  return {
    id, title: sc.title, desc: sc.desc, time, overlay: !!sc.overlay, allEvidence: !!sc.allEvidence,
    on: [...val].filter(([, v]) => v).map(([n]) => n),
    off: [...val].filter(([, v]) => !v).map(([n]) => n),
    evidence: [...ev], quests: [...qs],
  };
}

/**
 * The switch writes for a scenario: { name: bool } (only real changes).
 * exact: every catalogued story switch the scenario does not turn on goes off.
 * isOn(name) reads the current state.
 */
export function scenarioSwitchWrites(r, { exact = true, isOn = () => false, extraOn = [], extraOff = [] } = {}) {
  const want = new Map();
  if (exact && !r.overlay) for (const n of STORY_SWITCHES) want.set(n, false);
  for (const n of r.off) want.set(n, false);
  for (const n of r.on) want.set(n, true);
  for (const n of extraOff) want.set(n, false);
  for (const n of extraOn) want.set(n, true);
  const out = {};
  for (const [n, v] of want) if (!!isOn(n) !== v) out[n] = v;
  return out;
}

/** Quest ops that mirror switches: give, then reveal + complete every objective whose auto switch is on. */
export function questSyncOps(questIds, defs, isOn) {
  const ops = [];
  for (const id of questIds) {
    const def = defs instanceof Map ? defs.get(id) : Array.isArray(defs) ? defs.find((d) => d.id === id) : defs?.[id];
    if (!def) continue;
    ops.push({ op: "give", id });
    for (const o of def.objectives ?? []) {
      if (o?.auto?.type === "switch" && o.auto.switch && isOn(o.auto.switch)) {
        if (o.hidden) ops.push({ op: "reveal", id, obj: o.id });
        ops.push({ op: "completeObjective", id, obj: o.id });
      }
    }
  }
  return ops;
}

/**
 * Exact mode for the investigation and the quest log: evidence and leads become exactly the scenario's
 * (others removed, their switches and the leads' _MET switches off), and every quest is reset before the
 * scenario's quests are given again. cur = FU.Investigation.state(); questIds = ids with a record now.
 */
export function exactInvestigation(cur, { evidence = [], leads = [] } = {}) {
  const ev = {}, ld = {}, off = [];
  for (const id of Object.keys(cur?.evidence ?? {})) if (!evidence.includes(id)) { ev[id] = false; off.push(id); }
  for (const id of evidence) ev[id] = true;
  for (const id of Object.keys(cur?.leads ?? {})) if (!leads.includes(id)) { ld[id] = false; off.push(id, `${id}_MET`); }
  for (const id of leads) ld[id] = true;
  return { evidence: ev, leads: ld, switchesOff: off };
}

// ── consistency ─────────────────────────────────────────────────────────────
/** Rules the state breaks: [{ id, text, keys }]. on(name) → bool; ctx = { day, period }. */
export function checkConsistency(on, ctx = {}) {
  const c = { day: Number(ctx.day) || 1, period: ctx.period ?? "morning" };
  return RULES.filter((r) => { try { return r.test(on, c); } catch { return false; } }).map(({ id, text, keys }) => ({ id, text, keys }));
}

/** The state after staged writes: base on(), then { name: bool } patches. */
export const overlayOn = (on, patch) => (n) => (patch && n in patch ? !!patch[n] : !!on(n));

// ── plain words ─────────────────────────────────────────────────────────────
export function switchPhrase(name, want = true) {
  const label = SWITCH_LABELS.get(name);
  if (label) return want ? label : `not yet: ${label}`;
  return `story switch "${name}" is ${want ? "on" : "off"}`;
}

const WEATHER_WORD = { clear: "the sky is clear", cloudy: "it's cloudy", rain: "it's raining", storm: "there's a storm", snow: "it's snowing", fog: "it's foggy" };
const weatherWords = (ws) => {
  const l = list(ws);
  if (l.length === 1) return WEATHER_WORD[l[0]] ?? `the weather is ${l[0]}`;
  const ADJ = { clear: "clear", cloudy: "cloudy", rain: "raining", storm: "stormy", snow: "snowing", fog: "foggy" };
  return `it's ${orList(l.map((w) => ADJ[w] ?? w))}`;
};
const orList = (l) => (l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} or ${l[l.length - 1]}`);
const andList = (l) => (l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

/** A routine `when` (FU.Time.core.matches shape) in plain words: "it's raining and it's evening". */
export function plainWhen(cond) {
  if (!cond || typeof cond !== "object") return "always";
  const parts = [];
  if (cond.period != null) parts.push(`it's ${orList(list(cond.period))}`);
  if (cond.weekday != null) parts.push(`it's ${orList(list(cond.weekday))}`);
  if (cond.fog != null) parts.push(cond.fog ? "the fog is out" : "there's no fog");
  if (cond.weather != null) parts.push(weatherWords(cond.weather));
  if (cond.badWeather != null) parts.push(cond.badWeather ? "the weather is bad (rain or storm)" : "the weather is fine");
  if (cond.sky != null) parts.push(`the sky is ${orList(list(cond.sky))}`);
  if (cond.day != null) parts.push(`it's Day ${cond.day}`);
  if (cond.dayMin != null) parts.push(`it's Day ${cond.dayMin} or later`);
  if (cond.dayMax != null) parts.push(`it's Day ${cond.dayMax} or earlier`);
  for (const f of list(cond.flag)) parts.push(switchPhrase(f, true));
  for (const f of list(cond.notFlag)) parts.push(switchPhrase(f, false));
  if (cond.daysSinceFlag) {
    const d = cond.daysSinceFlag; const what = SWITCH_LABELS.get(d.flag) ?? d.flag;
    if (d.min != null && d.max != null && d.min === d.max) parts.push(d.min === 0 ? `${what} today` : `${what} ${d.min} day(s) ago`);
    else parts.push(`${what} ${d.min != null ? `at least ${d.min}` : ""}${d.min != null && d.max != null ? " and " : ""}${d.max != null ? `at most ${d.max}` : ""} day(s) ago`.replace(/\s+/g, " "));
  }
  if (Array.isArray(cond.any) && cond.any.length) parts.push(`(${cond.any.map(plainWhen).join(" or ")})`);
  if (cond.not) parts.push(`not (${plainWhen(cond.not)})`);
  return parts.length ? andList(parts) : "always";
}

/** One event condition (EventSystem.Logic normalized shape) in plain words. describe = Logic.describeCondition. */
export function plainEventCond(c, describe) {
  if (!c) return "always";
  switch (c.kind) {
    case "switch": return switchPhrase(c.name, c.want !== "off");
    case "time": {
      const v = list(c.values);
      if (c.test === "period") return `it's ${orList(v)}`;
      if (c.test === "weekday") return `it's ${orList(v)}`;
      if (c.test === "weather") return weatherWords(v);
      if (c.test === "fog") return c.want === "no" ? "there's no fog" : "the fog is out";
      if (c.test === "badWeather") return c.want === "no" ? "the weather is fine" : "the weather is bad";
      if (c.test === "day") return c.op === "=" ? `it's Day ${c.value}` : c.op === ">=" ? `it's Day ${c.value} or later` : c.op === "<=" ? `it's Day ${c.value} or earlier` : `the day is ${c.op} ${c.value}`;
      if (c.test === "daysSince") return `${SWITCH_LABELS.get(c.name) ?? c.name}: days since ${c.op} ${c.value}`;
      break;
    }
    case "hasRun": return c.want === "no" ? "this event has not run yet" : "this event has run before";
    default: break;
  }
  try { return typeof describe === "function" ? describe(c) : String(c.kind); } catch { return String(c.kind); }
}

// ── inspector: NPCs ─────────────────────────────────────────────────────────
/**
 * Why is this routine NPC (not) on this map right now?
 * In: routine (time.json), resolved (FU.Time.core.resolveRoutine result), sceneCode, tag { anchor },
 *     placeName(code) → text, matches(cond) → bool (FU.Time.core.matches with the live context), ctx (FU.Time.context()).
 * Out: { here, headline, lines[] }.
 */
export function explainRoutine({ routine, resolved, sceneCode, tag = {}, placeName = (c) => c, matches = () => false, ctx = {}, name }) {
  const who = name || routine?.name || routine?.npcId || "This NPC";
  const lines = [];
  if (!routine) return { here: null, headline: `${who} has no routine: the clock does not move this token (an event or the GM shows/hides it).`, lines };
  const src = String(resolved?.source ?? "");
  let reason = "";
  if (src.startsWith("override:")) {
    const oid = src.slice(9);
    const ov = (routine.overrides ?? []).find((o, i) => String(o.id ?? i) === oid);
    reason = `because ${plainWhen(ov?.when)}`;
    lines.push(`Rule "${oid}" (priority ${ov?.priority ?? 0}) is in force: ${plainWhen(ov?.when)}.`);
  } else if (src === "schedule" || src.startsWith("schedule")) {
    reason = `because of the ${ctx.period ?? "current"} schedule`;
    lines.push(`No special rule applies; the ${ctx.period ?? ""} schedule is used.`);
  } else if (src) {
    reason = "by default";
    lines.push("No special rule or period schedule applies; the default is used.");
  }
  // the higher rules that did not apply, in priority order (top 4), so "why not" is visible too
  const ovs = [...(routine.overrides ?? [])].map((o, i) => ({ o, i })).sort((a, b) => (b.o.priority ?? 0) - (a.o.priority ?? 0) || a.i - b.i);
  const skipped = [];
  for (const { o, i } of ovs) {
    if (src === `override:${o.id ?? i}`) break;
    if (!matches(o.when)) skipped.push(`"${o.id ?? i}" (${plainWhen(o.when)}) does not apply now`);
  }
  if (skipped.length) lines.push(`Higher rules not in force: ${skipped.slice(0, 4).join("; ")}${skipped.length > 4 ? `; +${skipped.length - 4} more` : ""}.`);

  if (!resolved?.present) {
    return { here: false, headline: `${who} isn't here ${reason} (not out anywhere right now).`.replace(/\s+\(/, " ("), lines };
  }
  const where = `${placeName(resolved.location)}${resolved.anchor ? ` (${resolved.anchor})` : ""}`;
  if (resolved.location !== sceneCode) {
    return { here: false, headline: `${who} isn't here: ${who} is at ${where} ${reason}.`.replace(/\s+\./, "."), lines };
  }
  if (tag.anchor && resolved.anchor && tag.anchor !== resolved.anchor) {
    return { here: false, headline: `${who} is on this map but at the "${resolved.anchor}" spot, not this "${tag.anchor}" one, ${reason}.`.replace(/,\s+\./, "."), lines };
  }
  if (resolved.activity) lines.push(`Activity: ${resolved.activity}.`);
  return { here: true, headline: `${who} is here (${where}) ${reason}.`.replace(/\s+\./, "."), lines };
}

// ── inspector: events ───────────────────────────────────────────────────────
/**
 * Why does this event tile / NPC talk (not) run, and what will it do?
 * In: data (oni-event-system flags), mem { runs, erased }, hidden (tile hidden), evalCond(cond) → bool,
 *     norm(cond) → normalized, describe(cond) → text, evalSet(row) → bool. All from EventSystem.Logic + GameState.readerFor.
 * Out: { available, headline, lines[] }.
 */
export function explainEvent({ name, data = {}, mem = {}, hidden = false, evalCond, norm = (c) => c, describe, evalSet }) {
  const what = name || "This event";
  const lines = [];
  const runs = Number(mem.runs) || 0;
  lines.push(runs ? `It has run ${runs} time(s).` : "It has never run.");
  const startMode = data.startMode === "stepIn" ? "starts when the party steps in" : data.startMode === "gm" ? "starts from a GM-only button" : "starts from its \"!\" button";
  lines.push(`It ${startMode}.`);
  if (hidden) lines.push("The tile itself is hidden.");
  if (mem.erased) return { available: false, headline: `${what} is switched off for good: it erased itself after running.`, lines };
  if (data.onceOnly && runs > 0) return { available: false, headline: `${what} is not offered: it runs once and has already run.`, lines };
  const aw = data.availableWhen ? norm(data.availableWhen) : null;
  const gateOk = aw && aw.kind !== "none" ? !!evalCond(data.availableWhen) : true;
  if (aw && aw.kind !== "none") lines.push(`Offered only when ${plainEventCond(aw, describe)} — now ${gateOk ? "TRUE" : "FALSE"}.`);
  if (!gateOk) return { available: false, headline: `${what} is not offered because it needs: ${plainEventCond(aw, describe)}.`, lines };

  // offered: look at the top-level checks (the builders' "already seen" / stage guards)
  const rows = Array.isArray(data.eventRows) ? data.eventRows : [];
  const top = rows.filter((r) => r && r.type === "condition");
  const verdicts = [];
  for (const r of top.slice(0, 6)) {
    const set = [r.condition, ...(Array.isArray(r.moreConditions) ? r.moreConditions : [])].filter(Boolean).map(norm);
    const ok = typeof evalSet === "function" ? !!evalSet(r) : set.every((c) => evalCond(c));
    const text = set.map((c) => plainEventCond(c, describe)).join(r.combine === "any" ? " or " : " and ");
    const thenN = Array.isArray(r.thenRows) ? r.thenRows.length : 0, elseN = Array.isArray(r.elseRows) ? r.elseRows.length : 0;
    verdicts.push({ ok, text, thenN, elseN });
    lines.push(`Check "${text}": ${ok ? "TRUE" : "FALSE"} → runs ${ok ? `its ${thenN} step(s)` : elseN ? `the other ${elseN} step(s)` : "nothing"}.`);
  }
  const allGuard = top.length && top.length === rows.length;
  if (allGuard && verdicts.every((v) => (v.ok ? v.thenN === 0 : v.elseN === 0))) {
    const v = verdicts[0];
    return { available: true, idle: true, headline: `${what} is offered but does nothing now: ${v.ok ? "" : "it needs "}${v.text}${v.ok ? " (nothing to do)" : ""}.`, lines };
  }
  if (verdicts.length === 1 && rows.length === 1 && !verdicts[0].ok && verdicts[0].elseN > 0) {
    return { available: true, headline: `${what} is offered; its main part needs ${verdicts[0].text}, so it plays its other branch.`, lines };
  }
  return { available: true, headline: `${what} is offered right now${aw && aw.kind !== "none" ? ` (${plainEventCond(aw, describe)})` : ""}.`, lines };
}

/** Door / teleporter gate: { requiresSwitch, disabledWhen } (tp-tile-config.js). */
export function explainDoor({ name, flags = {}, isOn }) {
  const what = name || "This door";
  const lines = [];
  const req = String(flags.requiresSwitch ?? "").trim(), off = String(flags.disabledWhen ?? "").trim();
  if (!(flags.enabled === true || flags.enabled === "true")) return { available: false, headline: `${what} is not an active door (teleporter disabled).`, lines };
  if (req) lines.push(`Needs ${switchPhrase(req, true)} — now ${isOn(req) ? "TRUE" : "FALSE"}.`);
  if (off) lines.push(`Closed while ${switchPhrase(off, true)} — now ${isOn(off) ? "TRUE" : "FALSE"}.`);
  if (req && !isOn(req)) return { available: false, headline: `${what} is closed because it needs: ${switchPhrase(req, true)}.`, lines };
  if (off && isOn(off)) return { available: false, headline: `${what} is closed because ${switchPhrase(off, true)}.`, lines };
  return { available: true, headline: `${what} is open.`, lines };
}

// ── travel ──────────────────────────────────────────────────────────────────
/**
 * Arrival spots per scene, from plain scene data.
 * scenes: [{ id, name, navName, folder, code, spawn:{x,y}|null, width, height, grid,
 *            tiles:[{ id, x, y, width, height, door:{enabled, destination, promptName}|null, event:{name, startMode}|null }],
 *            tokens:[{ id, name, x, y, width, height, hidden, actorId, routine:{npcId}|null }] }]
 * Returns Map sceneId → [{ kind, label, x, y, tileId? }]
 */
export function arrivalSpots(scenes) {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const out = new Map(scenes.map((s) => [s.id, []]));
  const centre = (d, g) => ({ x: Math.round(d.x + (d.width ?? g) / 2), y: Math.round(d.y + (d.height ?? g) / 2) });
  for (const s of scenes) {
    for (const t of s.tiles ?? []) {
      const dst = t.door?.enabled ? t.door.destination : null;
      if (!dst || dst.type !== "tile" || !dst.sceneId || !byId.has(dst.sceneId)) continue;
      const ds = byId.get(dst.sceneId);
      const dt = (ds.tiles ?? []).find((x) => x.id === dst.tileId);
      if (!dt) continue;
      out.get(ds.id).push({ kind: "door", label: `Door from ${s.navName || s.name}${t.door.promptName ? ` (${t.door.promptName})` : ""}`, tileId: dt.id, ...centre(dt, ds.grid) });
    }
  }
  for (const s of scenes) {
    const arr = out.get(s.id);
    for (const k of s.tokens ?? []) {
      if (/^from[_ -]/i.test(k.name ?? "") || (k.hidden && !k.actorId && !k.routine)) {
        const via = (s.incoming ?? []).filter((x) => x.mark === k.name).map((x) => x.from);
        arr.push({ kind: "mark", label: via.length ? `Door from ${[...new Set(via)].slice(0, 2).join(", ")} (${k.name})` : `Marker ${k.name}`, ...centre(k, s.grid) });
      }
    }
    if (s.spawn && Number.isFinite(s.spawn.x)) arr.push({ kind: "spawn", label: "Spawn point", x: s.spawn.x, y: s.spawn.y });
    for (const t of s.tiles ?? []) if (t.event && t.event.startMode !== "stepIn" && t.event.name) {
      const c = centre(t, s.grid); arr.push({ kind: "examine", label: `Next to: ${t.event.name}`, x: c.x, y: c.y + (s.grid ?? 100) });
    }
    for (const k of s.tokens ?? []) if (k.routine?.npcId && !k.hidden) {
      const c = centre(k, s.grid); arr.push({ kind: "npc", label: `Next to: ${k.name}`, x: c.x, y: c.y + (s.grid ?? 100) });
    }
    // de-duplicate by label
    const seen = new Set();
    out.set(s.id, arr.filter((a) => (seen.has(a.label) ? false : (seen.add(a.label), true))));
    if (!out.get(s.id).length) out.get(s.id).push({ kind: "centre", label: "Map centre", x: Math.round((s.width ?? 1000) / 2), y: Math.round((s.height ?? 1000) / 2) });
  }
  return out;
}

/** Group scenes for the travel list: by folder; scenes with a location code first. */
const AREA_ORDER = ["Town", "Town · interiors", "Outskirts", "Waterways", "Catacombs", "Sanctuary"];
/** The area a scene belongs to: from its location code (T = town, R = outskirts, U01/U02/U03 = below), else its folder. */
export function areaOf(s) {
  const c = String(s.code ?? "");
  if (/^T/i.test(c)) return /interior/i.test(s.folder ?? "") || /-/.test(c) ? "Town · interiors" : "Town";
  if (/^R/i.test(c)) return "Outskirts";
  if (/^U01/i.test(c)) return "Waterways";
  if (/^U02/i.test(c)) return "Catacombs";
  if (/^U03/i.test(c)) return "Sanctuary";
  if (c) return s.folder || "Other places";
  return `Other: ${s.folder || "no folder"}`;
}

/** Group scenes for the travel list by area (Town, interiors, Outskirts, Waterways, Catacombs, Sanctuary, then the rest). */
export function groupScenes(scenes) {
  const groups = new Map();
  for (const s of scenes) {
    const g = areaOf(s);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  const rank = (t) => { const i = AREA_ORDER.indexOf(t); return i < 0 ? (t.startsWith("Other: ") ? 200 : 100) : i; };
  const sorted = [...groups].map(([title, ss]) => ({ title, scenes: ss.sort((a, b) => String(a.code ?? "~").localeCompare(String(b.code ?? "~")) || String(a.name).localeCompare(String(b.name))) }));
  return sorted.sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title));
}

/** Change Scene rows anywhere in an event's rows: [{ scene, mark }] (doors are events with a Change Scene row). */
export function changeSceneTargets(rows, out = [], depth = 0) {
  if (depth > 40 || rows == null) return out;
  if (Array.isArray(rows)) { for (const r of rows) changeSceneTargets(r, out, depth + 1); return out; }
  if (typeof rows !== "object") return out;
  if (rows.type === "changeScene" && rows.scene) out.push({ scene: String(rows.scene), mark: String(rows.mark ?? ""), arrival: rows.arrival ?? "token" });
  for (const v of Object.values(rows)) if (v && typeof v === "object") changeSceneTargets(v, out, depth + 1);
  return out;
}

export { cap };
