// Playtest probe — Foundry wiring. Rules + report: playtest-probe-rules.js.
//
// OFF by default, and inert when off: every engine tap is one `globalThis.__fuProbe?.active`
// read. Two ways to turn it on:
//   • a test:  FUCompanion.api.test.probe.start()  … fight …  .report() / .text()
//     (snapshot-runner checks/coverage.js wraps a whole sim fight in this)
//   • dev mode: the client setting "Dev: playtest probe". The probe then arms at every
//     battle start and, when the battle stops, toasts each warning to this GM and logs
//     the coverage digest to the console. Never on during a real session unless asked.
//
// Engine taps (all additive, none can change a result):
//   skill-effects.js  findPassiveCandidates / firePreAcceptedCandidate wrappers,
//                     probeFiltered / probeItemGate at the silent `continue`s,
//                     fireResourceChangeTrigger (resource ledger)
//   actionReader-evaluateConditions.js  buildEvaluatedRow (action pattern rows)
// Hooks observed: fu-director-started/stopped/state/action/trigger, preUpdateActor.

import { warn } from "./logger.js";
import * as R from "./playtest-probe-rules.js";

const MODULE_ID = "fabula-ultima-companion";
export const PROBE_SETTING = "devPlaytestProbe";

// Out-of-conflict triggers: rows on them can never fire inside a fight, so they are
// left out of a battle's coverage instead of reading as "never-triggered" noise.
const OUT_OF_FIGHT_TRIGGERS = ["party_rested", "session_started"];

let _getActiveDirector = () => null;
let _store = R.createProbeStore();
const _declaredActors = new Set();
let _hooks = [];
let _auto = false;
let _lastState = null, _lastAction = null;   // context for ledger-gap samples

const probe = {
  active: false,
  rerun: false,

  // findPassiveCandidates result. A caller that left unavailable rows out hides
  // exactly the rows coverage needs, so the probe re-reads them (probe mode only).
  async tapScan(args, out, impl) {
    const actor = args?.casterActor;
    if (!actor || !args?.trigger) return;
    declareActor(actor);
    let cands = out;
    if (!args.includeUnavailable) {
      probe.rerun = true;
      try { cands = await impl({ ...args, includeUnavailable: true }); }
      finally { probe.rerun = false; }
    }
    R.recordScan(_store, { actorName: actor.name, trigger: args.trigger, candidates: cands ?? [] });
  },
  // findTargetOwnedCandidates (Condemn/Torment: rows on the ACTING skill, answered
  // by its target). Counted under the skill's owner, where declareActor put them.
  async tapTargetOwned(args, out, impl) {
    const owner = args?.skill?.parent;
    if (!owner || owner.documentName !== "Actor" || !args?.trigger) return;
    declareActor(owner);
    let cands = out;
    if (!args.includeUnavailable) {
      probe.rerun = true;
      try { cands = await impl({ ...args, includeUnavailable: true }); }
      finally { probe.rerun = false; }
    }
    R.recordScan(_store, { actorName: owner.name, trigger: args.trigger, candidates: cands ?? [] });
  },
  tapFiltered({ actor, carrierName, rowKey, filter }) {
    if (!actor) return;
    declareActor(actor);
    R.recordFiltered(_store, { actorName: actor.name, carrierName, rowKey, filter });
  },
  tapFire(args, r) {
    const c = args?.candidate;
    if (!c) return;
    // A target-owned row fires with the TARGET as casterActor; it is declared under
    // the carrier's owner, so count it there.
    let owner = null;
    try { owner = c.carrierUuid ? globalThis.fromUuidSync?.(c.carrierUuid)?.parent : null; } catch (_e) { owner = null; }
    const actorName = owner?.documentName === "Actor" ? owner.name : args.casterActor?.name;
    R.recordFire(_store, { actorName, carrierName: c.carrierName, rowKey: c.rowKey, ok: !!r?.ok, reason: r?.reason ?? null });
  },
  tapLedger({ actor, resource, direction, amount }) {
    R.recordLedger(_store, { actorKey: actor.uuid, resource: String(resource).toLowerCase(), direction, amount });
  },
  tapPattern(context, row, result) {
    const d = _getActiveDirector();
    const actorName = context?.actorData?.identity?.actorName ?? context?.performer?.actorName ?? context?.performer?.actor?.name ?? "?";
    R.recordPattern(_store, {
      actorName, row,
      passed: !!result?.passed,
      reason: result?.reason ?? null,
      conditionKey: result?.conditionKey ?? row?.conditionKey,
      // The round the condition itself tested (details.roundNumber), so a fixed
      // condition stops warning; core combat as the fallback for older code.
      ctxRound: Number.isFinite(result?.details?.roundNumber) ? result.details.roundNumber
        : (context?.combat?.round ?? context?.actorData?.combat?.round ?? null),
      bdRound: d?.dCombat?.round ?? null,
    });
  },
};

// The reaction rows an actor carries (items + reaction-carrying AEs), declared once
// per actor so a row that is never even scanned still shows up as never-triggered.
function declareActor(actor) {
  const key = actor?.uuid;
  if (!key || _declaredActors.has(key)) return;
  _declaredActors.add(key);
  const rows = [];
  const pushTable = (carrierName, carrierKind, rc) => {
    for (const k of Object.keys(rc ?? {})) {
      const row = rc[k];
      if (!row || row.$deleted) continue;
      const trigger = String(row.reaction_trigger ?? "").trim();
      if (!trigger) continue;
      const mode = String(row.reaction_passive_mode ?? "").trim().toLowerCase();
      if (mode === "off") continue;
      rows.push({
        carrierName, rowKey: k, trigger, mode: mode || null, ref: String(row.reaction_effect_ref ?? "").trim(), carrierKind,
        sourceSkill: String(row.reaction_source_skill ?? "").trim() || null,
        responder: String(row.reaction_responder ?? "").trim().toLowerCase() || null,
      });
    }
  };
  try {
    for (const item of actor.items?.contents ?? []) {
      const rc = item.system?.props?.reaction_config_table;
      if (rc && typeof rc === "object") pushTable(item.name, "item", rc);
    }
    for (const ae of actor.effects?.contents ?? []) {
      const rc = ae.flags?.[MODULE_ID]?.reactionConfig?.reaction_config_table;
      if (rc && typeof rc === "object" && !ae.disabled) pushTable(ae.name, "ae", rc);
    }
  } catch (e) { warn("playtest-probe: declare threw", e); }
  R.declareReactionRows(_store, actor.name, rows);
}

function on(name, fn) { _hooks.push([name, Hooks.on(name, fn)]); }

function attachHooks() {
  detachHooks();
  on("fu-director-trigger", ({ casterActor, trigger }) => {
    if (!probe.active) return;
    if (casterActor) declareActor(casterActor);
    R.recordTrigger(_store, { trigger, reactorName: casterActor?.name });
  });
  on("fu-director-started", () => {
    if (probe.active) R.recordStarted(_store, { t: Date.now() });
  });
  on("fu-director-state", ({ state, prev }) => {
    _lastState = state;
    if (probe.active) R.recordState(_store, { state, prev, t: Date.now() });
  });
  on("fu-director-action", (p) => {
    if (!probe.active) return;
    const d = _getActiveDirector();
    _lastAction = `${p?.actorName ?? "?"}: ${p?.actionName ?? "?"}`;
    R.recordAction(_store, { by: p?.actorName, name: p?.actionName, kind: p?.actionKind, round: d?.dCombat?.round ?? null });
  });
  on("fu-director-stopped", () => {
    if (!probe.active) return;
    R.recordStopped(_store, { t: Date.now() });
    if (_auto) setTimeout(() => finishAuto(), 1500);   // let the stop's tail settle
  });
  // Resource changes. preUpdate runs on the client that writes, which in a fight is
  // the director host — the same client that queues the ledger lines.
  on("preUpdateActor", (actor, changes) => {
    if (!probe.active || _store.stoppedAt != null || !_getActiveDirector()) return;
    const props = changes?.system?.props;
    if (!props) return;
    for (const [prop, resource] of Object.entries(R.LEDGER_PROPS)) {
      if (!(prop in props)) continue;
      // A write that sets the max too is a re-stat (a summon spawning with its
      // summon_overrides, a level change), not a heal or a loss.
      if (R.isRestatWrite(props, prop)) continue;
      R.recordResourceDelta(_store, {
        actorKey: actor.uuid, actorName: actor.name, resource,
        before: Number(actor.system?.props?.[prop]), after: Number(props[prop]),
        context: { state: _lastState, round: _getActiveDirector()?.dCombat?.round ?? null, lastAction: _lastAction },
      });
    }
  });
}

function detachHooks() {
  for (const [n, id] of _hooks) Hooks.off(n, id);
  _hooks = [];
}

export function startProbe({ auto = false } = {}) {
  _store = R.createProbeStore();
  _store.startedAt = Date.now();
  _declaredActors.clear();
  _auto = auto;
  attachHooks();
  probe.active = true;
  return true;
}

export function stopProbe() {
  probe.active = false;
  detachHooks();
  return true;
}

export function probeReport(opts = {}) {
  return R.buildCoverageReport(_store, { ignoreTriggers: OUT_OF_FIGHT_TRIGGERS, ...opts });
}

export function probeText(opts = {}) {
  return R.formatCoverageText(probeReport(opts), opts);
}

function finishAuto() {
  try {
    const report = probeReport();
    console.groupCollapsed(`[FU-PROBE] battle coverage — ${report.summary.warnings} warning(s)`);
    console.log(R.formatCoverageText(report));
    console.groupEnd();
    if (game.user?.isGM) {
      for (const w of report.warnings.slice(0, 5)) ui.notifications?.warn(`Playtest probe: ${w.message}`, { permanent: true });
      if (report.warnings.length > 5) ui.notifications?.warn(`Playtest probe: ${report.warnings.length - 5} more warning(s) in the console.`);
    }
    globalThis.__fuProbeLast = report;
  } catch (e) { warn("playtest-probe: auto report threw", e); }
  stopProbe();
}

export function registerPlaytestProbeSetting() {
  game.settings.register(MODULE_ID, PROBE_SETTING, {
    name: "Dev: playtest probe",
    hint: "Developer tool. Watches each battle for rows that never fire and for known silent no-ops (resource changes with no ledger event, a round condition reading round 0...). At battle end it shows warnings and logs a coverage report to the console. Leave off for real sessions.",
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
  });
}

export function tryRegisterPlaytestProbeSetting() {
  try { registerPlaytestProbeSetting(); } catch (e) { warn("registerPlaytestProbeSetting threw", e); }
}

function settingOn() {
  try { return !!game.settings.get(MODULE_ID, PROBE_SETTING); } catch { return false; }
}

export function installPlaytestProbe({ getActiveDirector } = {}) {
  if (typeof getActiveDirector === "function") _getActiveDirector = getActiveDirector;
  globalThis.__fuProbe = probe;
  // Dev mode: arm at every battle start (a test-started probe is left alone).
  Hooks.on("fu-director-started", () => {
    if (probe.active || !settingOn()) return;
    startProbe({ auto: true });
  });
  const root = (globalThis.FUCompanion ??= {});
  root.api ??= {};
  root.api.test ??= {};
  root.api.test.probe = {
    start: (o) => startProbe(o),
    stop: () => stopProbe(),
    report: (o) => probeReport(o),
    text: (o) => probeText(o),
    get active() { return probe.active; },
    get warnings() { return _store.warnings.map((w) => ({ ...w })); },
    last: () => globalThis.__fuProbeLast ?? null,
  };
}
