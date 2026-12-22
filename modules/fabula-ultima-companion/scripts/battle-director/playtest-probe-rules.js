// Playtest probe — pure rules (no Foundry). See playtest-probe.js for the wiring.
//
// Why this exists (bug sort 2026-12-21): the most common bug that reached the real
// table was a SILENT NO-OP. A row, condition or trigger is declared, the engine
// checks it every turn, and it never passes. Nothing complains (Storm Gathering's
// cost debit sent no ledger event; the `round` pattern condition read the core round,
// which is 0 in a Battle Director fight; an Asura filter never matched). The probe
// records what the engine checked and what happened, and turns that into
//   1. a COVERAGE report: every declared row and whether it ever fired, and
//   2. WARNINGS: evidence-based checks for known silent no-op shapes.
//
// Everything here is a pure function over a plain store, so the unit tests run in node.

export const PROBE_VERSION = 1;

// Resources the ledger is meant to cover (fireResourceChangeTrigger's family).
// Actor prop -> ledger resource key.
export const LEDGER_PROPS = Object.freeze({
  current_hp: "hp",
  current_mp: "mp",
  current_ip: "ip",
});

export function createProbeStore() {
  return {
    v: PROBE_VERSION,
    startedAt: null,
    declared: new Map(),   // rowId -> declared reaction row
    rows: new Map(),       // rowId -> { reached, available, refused:{reason:n}, filtered, fired, fireFailed:{reason:n} }
    patterns: new Map(),   // patternId -> { actor, actionName, conditionKey, evaluated, passed, reasons:{}, used }
    triggers: new Map(),   // trigger -> { emitted, reactors:Set }
    ledger: new Map(),     // `${actorKey}|${resource}|${direction}` -> amount
    deltas: new Map(),     // same key -> { amount, events, samples[] }
    states: [],            // [{ state, prev, t }]
    actions: [],           // [{ by, name, kind, round }]
    warnings: [],          // [{ code, key, message, data }]
    warnKeys: new Set(),
    stoppedAt: null,
  };
}

// ── ids ─────────────────────────────────────────────────────────────────────
export function reactionRowId(actorName, carrierName, rowKey) {
  return `${actorName ?? "?"} / ${carrierName ?? "?"} #${rowKey ?? "?"}`;
}
export function patternRowId(actorName, row) {
  const idx = row?.rowIndex ?? row?.index ?? "?";
  return `${actorName ?? "?"} / ${row?.actionName ?? "?"} @${idx}`;
}

function bump(obj, key, n = 1) { obj[key] = (obj[key] ?? 0) + n; }

function rowEntry(store, id) {
  let e = store.rows.get(id);
  if (!e) {
    e = { reached: 0, available: 0, refused: {}, filtered: {}, inactive: {}, fired: 0, fireFailed: {} };
    store.rows.set(id, e);
  }
  return e;
}

// ── warnings ────────────────────────────────────────────────────────────────
// One warning per (code, key): the probe must stay readable in a 15-round fight.
export function addWarning(store, code, key, message, data = {}) {
  const k = `${code}|${key}`;
  if (store.warnKeys.has(k)) return null;
  store.warnKeys.add(k);
  const w = { code, key, message, data };
  store.warnings.push(w);
  return w;
}

// ── recorders ───────────────────────────────────────────────────────────────

// Reaction rows each combatant carries, read once at battle start.
// rows: [{ carrierName, rowKey, trigger, mode, ref, carrierKind }]
export function declareReactionRows(store, actorName, rows) {
  for (const r of rows ?? []) {
    const id = reactionRowId(actorName, r.carrierName, r.rowKey);
    if (!store.declared.has(id)) store.declared.set(id, { id, actor: actorName, ...r });
    rowEntry(store, id);
  }
}

// One findPassiveCandidates result (with unavailable rows included).
export function recordScan(store, { actorName, trigger, candidates }) {
  for (const c of candidates ?? []) {
    const id = reactionRowId(actorName, c.carrierName, c.rowKey);
    const e = rowEntry(store, id);
    e.reached++;
    if (!store.declared.has(id)) {
      store.declared.set(id, { id, actor: actorName, carrierName: c.carrierName, rowKey: c.rowKey, trigger, mode: c.mode, ref: c.ref, carrierKind: c.carrierKind, lateDeclared: true });
    }
    if (c.available === false) bump(e.refused, c.unavailableReason || c.unavailableKind || "unavailable");
    else e.available++;
  }
}

// A row whose trigger matched but a match filter (source skill, resource, cause,
// weapon used...) refused it. findPassiveCandidates drops these silently.
// Carrier-level gates that mean "this gear is not in play right now" (not equipped, the
// container not worn). Legitimate state, not a bug shape: kept apart as `inactive`.
export const INACTIVE_GATES = new Set(["weapon not in play", "container not in play"]);

export function recordFiltered(store, { actorName, carrierName, rowKey, filter }) {
  const e = rowEntry(store, reactionRowId(actorName, carrierName, rowKey));
  if (INACTIVE_GATES.has(filter)) bump(e.inactive, filter);
  else bump(e.filtered, filter || "match-filter");
}

export function recordFire(store, { actorName, carrierName, rowKey, ok, reason }) {
  const e = rowEntry(store, reactionRowId(actorName, carrierName, rowKey));
  if (ok) e.fired++;
  else bump(e.fireFailed, reason || "failed");
  if (!ok && reason === "no-ref") {
    addWarning(store, "fire-no-ref", reactionRowId(actorName, carrierName, rowKey),
      `${carrierName} (${actorName}) was offered and accepted, but has no effect to run (no-ref): it does nothing.`);
  }
}

export function recordTrigger(store, { trigger, reactorName }) {
  let t = store.triggers.get(trigger);
  if (!t) { t = { emitted: 0, reactors: new Set(), byReactor: {} }; store.triggers.set(trigger, t); }
  t.emitted++;
  if (reactorName) { t.reactors.add(reactorName); bump(t.byReactor, reactorName); }
}

// One evaluated action-pattern row (enemy autopilot / ActionReader).
// bdRound = the Battle Director's own round when the probe could read it.
export function recordPattern(store, { actorName, row, passed, reason, conditionKey, ctxRound, bdRound }) {
  const id = patternRowId(actorName, row);
  let p = store.patterns.get(id);
  if (!p) {
    p = { id, actor: actorName, actionName: row?.actionName ?? "?", conditionKey: conditionKey ?? row?.conditionKey ?? "?", evaluated: 0, passed: 0, reasons: {}, used: 0 };
    store.patterns.set(id, p);
  }
  p.evaluated++;
  if (passed) p.passed++;
  else if (reason) bump(p.reasons, String(reason).slice(0, 120));

  const key = p.conditionKey;
  if (key === "round" && Number(bdRound) >= 1 && !(Number(ctxRound) >= 1)) {
    addWarning(store, "round-reads-core-combat", id,
      `${actorName} / ${p.actionName}: a "round" condition was evaluated with round ${Number(ctxRound) || 0}, but the battle is on round ${bdRound}. The condition reads the core combat round, which a Battle Director fight leaves at 0, so the row can never pass.`,
      { ctxRound, bdRound });
  }
  if (typeof reason === "string" && reason.startsWith("Unknown condition key")) {
    addWarning(store, "unknown-condition", id, `${actorName} / ${p.actionName}: ${reason} The row can never pass.`);
  }
}

export function recordAction(store, { by, name, kind, round }) {
  store.actions.push({ by, name, kind, round });
  for (const p of store.patterns.values()) {
    if (p.actor === by && p.actionName === name) p.used++;
  }
}

// current_hp + max_hp in one write = a re-stat (summon spawn, level change), not a
// heal or a loss: the probe leaves it out of the ledger-gap count.
export function isRestatWrite(props, currentProp) {
  const maxProp = String(currentProp).replace(/^current_/, "max_");
  return maxProp !== currentProp && props != null && maxProp in props;
}

// Ledger line queued by fireResourceChangeTrigger.
export function recordLedger(store, { actorKey, resource, direction, amount }) {
  const k = `${actorKey}|${resource}|${direction}`;
  store.ledger.set(k, (store.ledger.get(k) ?? 0) + (Number(amount) || 0));
}

// A resource value changed on an actor (updateActor).
export function recordResourceDelta(store, { actorKey, actorName, resource, before, after, context }) {
  const d = Number(after) - Number(before);
  if (!Number.isFinite(d) || d === 0) return;
  const direction = d < 0 ? "loss" : "recover";
  const k = `${actorKey}|${resource}|${direction}`;
  let e = store.deltas.get(k);
  if (!e) { e = { actorKey, actorName, resource, direction, amount: 0, events: 0, samples: [] }; store.deltas.set(k, e); }
  e.amount += Math.abs(d);
  e.events++;
  if (e.samples.length < 5) e.samples.push({ before, after, context: context ?? null });
}

export function recordState(store, { state, prev, t }) {
  store.states.push({ state, prev, t });
  if (store.stoppedAt != null && t >= store.stoppedAt && isActingState(state)) {
    addWarning(store, "state-after-stop", `${prev}->${state}@${t}`,
      `The battle entered ${state} after the director stopped. Something kept the turn loop running past the end of the fight.`,
      { state, prev, t, stoppedAt: store.stoppedAt });
  }
}

export function recordStopped(store, { t }) { store.stoppedAt = t; }
// A new battle (several fights can share one probe for wider coverage).
export function recordStarted(store, { t }) { store.stoppedAt = null; store.battles = (store.battles ?? 0) + 1; store.lastStartAt = t; }

const ACTING_STATES = new Set(["DECLARE", "CONFIRM", "RESOLVE", "TURN_START", "ACTION_SELECT"]);
export function isActingState(state) { return ACTING_STATES.has(String(state ?? "").toUpperCase()); }

// ── end-of-battle checks ────────────────────────────────────────────────────

// A resource moved but the ledger never heard about it, for that actor, resource
// and direction. Rows listening on creature_lose_resource / creature_gain_resource
// (Storm Gathering, Ignition, Tailor marks...) then silently never fire.
// Only whole gaps are flagged: a partial mismatch is normal (overkill is capped,
// rest/regen paths write directly), and would drown the real signal.
export function checkLedgerGaps(store, { minAmount = 1 } = {}) {
  const out = [];
  for (const [k, e] of store.deltas) {
    if (e.amount < minAmount) continue;
    const ledgered = store.ledger.get(k) ?? 0;
    if (ledgered > 0) continue;
    const verb = e.direction === "loss" ? "lost" : "recovered";
    const trig = e.direction === "loss" ? "creature_lose_resource" : "creature_gain_resource";
    const at = e.samples.map((x) => x.context).filter(Boolean).slice(0, 2)
      .map((c) => `R${c.round ?? "?"} ${c.state ?? "?"}${c.lastAction ? ` after "${c.lastAction}"` : ""}`).join("; ");
    const w = addWarning(store, "ledger-gap", k,
      `${e.actorName} ${verb} ${e.amount} ${e.resource.toUpperCase()} over ${e.events} change(s), but no ${trig} {resource:"${e.resource}"} event was queued. Reactions on that trigger cannot see these changes.${at ? ` Seen at: ${at}.` : ""}`,
      { ...e, ledgered });
    if (w) out.push(w);
  }
  return out;
}

// Verdict per declared reaction row.
//   fired            — fired at least once
//   offered-unused   — available at least once, never fired (ask rows the AI passed, or a fire that failed)
//   always-refused   — reached its trigger, every time refused (cost / condition / cap)
//   filtered-out     — trigger matched, a match filter always dropped it
//   dropped-silently — its trigger reached this reactor, yet the row was never scanned,
//                      filtered or refused: something upstream skipped it without a trace
//   inactive         — its carrier was never in play (gear not equipped / worn)
//   skill-unused     — only its source-skill filter refused it, and that skill was
//                      never used in the fight: waiting, not broken
//   target-choice    — a target-answered row (reaction_responder "target") that was
//                      offered to the target; the target declined or it resolved as a
//                      card mutation the probe does not count as a fire
//   never-triggered  — its trigger never reached this reactor
export function reactionVerdict(e, sentToReactor = 0) {
  if (e.fired > 0) return "fired";
  if (e.available > 0) return "offered-unused";
  if (e.reached > 0) return "always-refused";
  if (Object.keys(e.filtered).length) return "filtered-out";
  if (Object.keys(e.inactive ?? {}).length) return "inactive";
  if (sentToReactor > 0) return "dropped-silently";
  return "never-triggered";
}

export function patternVerdict(p) {
  if (p.used > 0) return "used";
  if (p.passed > 0) return "passed-never-picked";
  if (p.evaluated > 0) return "never-passed";
  return "never-evaluated";
}

function topReasons(obj, n = 3) {
  return Object.entries(obj ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([r, c]) => `${r} ×${c}`);
}

// Refine a verdict with what the row declares and what the fight did.
export function refineVerdict(verdict, d, e, usedNames) {
  if (d?.responder === "target") {
    // A bystander scan of the OWNER also walks these rows and its source-skill
    // filter drops them: noise, not this row's story.
    if (e.fired > 0) return "fired";
    if (e.available > 0) return "target-choice";
    if (e.reached > 0) return "always-refused";
    return "never-triggered";
  }
  if (verdict === "filtered-out" && d?.sourceSkill) {
    const keys = Object.keys(e.filtered ?? {});
    const onlySkill = keys.length > 0 && keys.every((k) => k.startsWith("source_skill"));
    const wanted = d.sourceSkill.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (onlySkill && !wanted.some((w) => usedNames.has(w))) return "skill-unused";
  }
  return verdict;
}

export function buildCoverageReport(store, { ignoreTriggers = [] } = {}) {
  checkLedgerGaps(store);
  const ignore = new Set(ignoreTriggers);
  const usedNames = new Set(store.actions.map((a) => String(a.name ?? "").trim().toLowerCase()).filter(Boolean));
  const reactions = [];
  for (const [id, d] of store.declared) {
    if (ignore.has(d.trigger)) continue;
    const e = store.rows.get(id) ?? rowEntry(store, id);
    const sent = d.trigger ? (store.triggers.get(d.trigger)?.byReactor?.[d.actor] ?? 0) : 0;
    reactions.push({
      id, actor: d.actor, carrier: d.carrierName, trigger: d.trigger ?? null, mode: d.mode ?? null,
      verdict: refineVerdict(reactionVerdict(e, sent), d, e, usedNames), sentToReactor: sent,
      ...(d.sourceSkill ? { sourceSkill: d.sourceSkill } : {}),
      reached: e.reached, available: e.available, fired: e.fired,
      refused: topReasons(e.refused), filtered: topReasons(e.filtered), inactive: topReasons(e.inactive), fireFailed: topReasons(e.fireFailed),
      triggerEmitted: d.trigger ? (store.triggers.get(d.trigger)?.emitted ?? 0) : null,
    });
  }
  const patterns = [...store.patterns.values()].map((p) => ({
    id: p.id, actor: p.actor, action: p.actionName, condition: p.conditionKey,
    verdict: patternVerdict(p), evaluated: p.evaluated, passed: p.passed, used: p.used,
    failReasons: topReasons(p.reasons),
  }));
  const count = (arr) => arr.reduce((m, r) => (bump(m, r.verdict), m), {});
  return {
    v: PROBE_VERSION,
    summary: {
      reactions: count(reactions),
      patterns: count(patterns),
      warnings: store.warnings.length,
      actions: store.actions.length,
      battles: store.battles ?? 0,
    },
    warnings: store.warnings.map(({ code, key, message }) => ({ code, key, message })),
    reactions: reactions.sort(sortByVerdict(REACTION_ORDER)),
    patterns: patterns.sort(sortByVerdict(PATTERN_ORDER)),
    triggers: Object.fromEntries([...store.triggers].map(([k, t]) => [k, { emitted: t.emitted, reactors: t.reactors.size }])),
    // Resource movement seen on actors vs what the ledger was told, per actor/resource/direction.
    resources: [...store.deltas].map(([k, e]) => ({ actor: e.actorName, resource: e.resource, direction: e.direction, amount: e.amount, events: e.events, ledgered: store.ledger.get(k) ?? 0 })),
  };
}

const REACTION_ORDER = ["dropped-silently", "filtered-out", "always-refused", "never-triggered", "offered-unused", "target-choice", "skill-unused", "inactive", "fired"];
const PATTERN_ORDER = ["never-passed", "passed-never-picked", "never-evaluated", "used"];
function sortByVerdict(order) {
  return (a, b) => (order.indexOf(a.verdict) - order.indexOf(b.verdict)) || String(a.id).localeCompare(String(b.id));
}

// Plain-text digest for a terminal / report file.
export function formatCoverageText(report, { maxRows = 60, showInactive = false } = {}) {
  const L = [];
  L.push(`Playtest probe — coverage`);
  L.push(`reactions: ${JSON.stringify(report.summary.reactions)}  patterns: ${JSON.stringify(report.summary.patterns)}  warnings: ${report.summary.warnings}`);
  if (report.warnings.length) {
    L.push(``, `WARNINGS`);
    for (const w of report.warnings) L.push(`  [${w.code}] ${w.message}`);
  }
  // Quiet verdicts: gear never in play, or a row whose source skill was never used.
  const quiet = new Set(["inactive", "skill-unused"]);
  const bad = report.reactions.filter((r) => r.verdict !== "fired" && (showInactive || !quiet.has(r.verdict)));
  const inactive = report.reactions.filter((r) => quiet.has(r.verdict)).length;
  if (bad.length) {
    L.push(``, `REACTION ROWS THAT NEVER FIRED`);
    for (const r of bad.slice(0, maxRows)) {
      const why = [...r.filtered, ...r.refused, ...r.fireFailed].join("; ");
      L.push(`  ${r.verdict.padEnd(16)} ${r.id}  [${r.trigger ?? "?"}${r.triggerEmitted != null ? ` sent ${r.sentToReactor ?? 0}/${r.triggerEmitted}` : ""}]${why ? `  — ${why}` : ""}`);
    }
    if (bad.length > maxRows) L.push(`  … ${bad.length - maxRows} more`);
    if (inactive && !showInactive) L.push(`  (${inactive} row(s) on gear never in play or waiting on a skill nobody used hidden: --inactive to list)`);
  }
  const pbad = report.patterns.filter((p) => p.verdict !== "used");
  if (pbad.length) {
    L.push(``, `ACTION PATTERN ROWS NEVER USED`);
    for (const p of pbad.slice(0, maxRows)) {
      L.push(`  ${p.verdict.padEnd(20)} ${p.id}  [${p.condition}] eval ${p.evaluated} pass ${p.passed}${p.failReasons.length ? `  — ${p.failReasons.join("; ")}` : ""}`);
    }
  }
  return L.join("\n");
}
