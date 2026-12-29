// ============================================================================
// Playtest Console — runtime (mode, safety, plug-in registries)
// ----------------------------------------------------------------------------
// createPlaytest(deps) builds the object published as window.oni.Playtest.
// Foundry is reached only through `deps` (wired in playtest-console.js), so
// node tests drive the real logic with fakes (playtest-runtime.test.mjs).
//
// Safety rules this file enforces (PM spec §10):
//  - every call re-checks the gate (Mistilteinn + GM) — deps.isAvailable()
//  - playtest mode is OFF until enter(); enter() first saves an ORIGIN
//    snapshot (the save system's own capture) to fu-saves/playtest/origin.json
//  - mutate(label, fn) refuses while OFF, takes a recovery snapshot into the
//    rolling ring (rp-0..rp-9) BEFORE running fn, then logs the change
//  - one operation at a time (enter / leave / mutate / capture): a second
//    call while one runs is refused with reason "busy", never queued silently
//  - leave({ restore: true }) puts the origin back; leave({ restore: false })
//    keeps the current state. Both end with the mode OFF.
// ============================================================================
import * as Core from "./playtest-core.js";

const SHELL_FILES = /^(state|origin|rp-\d+)\.json$/i;

export function createPlaytest(deps) {
  const {
    storage,                 // { writeJson(name, obj), readJson(name) }
    saves,                   // { capture(), restore(blob, name), blockedReason(op) }
    isAvailable,             // () => boolean (Mistilteinn profile AND GM)
    now = () => new Date().toISOString(),
    userName = () => null,
    sceneName = () => null,
    onChange = () => {},     // (why) => void : UI refresh, badge, other GMs
    ringSize = Core.RING_SIZE,
    stopActivity = async () => {},   // ends a running event / battle before a load (PT-QA)
    eventStale = () => false,        // (info) => true: an event start asked for during a load no longer fits the loaded state (PT-QA)
  } = deps;

  const R = {
    state: Core.initialState(),
    loaded: false,
    busy: null,
    loading: 0,                // > 0 while a console load (restoreSave) runs
    modeListeners: new Set(),
    tabs: new Map(Core.BUILTIN_TABS.map((t) => [t.id, { ...t }])),
    sections: new Map(),
    actions: new Map(),
    widgets: new Map(),
    logTimer: null,
  };

  // ── plumbing ──────────────────────────────────────────────────────────────
  const fail = (reason, error, extra = {}) => ({ ok: false, reason, error: String(error?.message ?? error ?? reason), ...extra });

  function changed(why) { try { onChange(why); } catch (e) { console.warn("[ONI][Playtest] onChange failed", e); } }

  function setPhase(next) {
    const prev = R.state.phase;
    R.state = next;
    if (prev !== next.phase) {
      const info = { phase: next.phase, active: Core.isActive(next), prev };
      for (const fn of [...R.modeListeners]) { try { fn(info); } catch (e) { console.warn("[ONI][Playtest] onModeChange listener failed", e); } }
      changed("mode");
    }
  }

  async function persist() {
    clearTimeout(R.logTimer); R.logTimer = null;
    await storage.writeJson(Core.STATE_FILE, Core.persistable(R.state));
  }

  function addLog(entry) { R.state = Core.appendLog(R.state, entry, now()); }

  function gate() { return isAvailable() ? null : "The playtest console is for the GM in Mystery of Mistilteinn only."; }

  async function guarded(op, fn) {
    const g = gate();
    if (g) return fail("unavailable", g);
    if (R.busy) return fail("busy", `${R.busy} in progress`);
    R.busy = op;
    changed("busy");
    try { return await fn(); }
    finally { R.busy = null; changed("busy"); }
  }

  async function captureBlob() {
    const blocked = saves.blockedReason?.("capture");
    if (blocked) throw new Error(blocked);
    const r = await saves.capture();
    if (!r?.ok || !r.blob) throw new Error(r?.error ?? "snapshot failed");
    return r.blob;
  }

  // A recovery snapshot into the ring. Throws when it cannot be made.
  async function writePoint(label, reason) {
    const blob = await captureBlob();
    const plan = Core.planPoint(R.state, ringSize);
    const savedAt = now();
    blob.playtest = { kind: "restore-point", seq: plan.seq, label: String(label ?? ""), reason, savedAt };
    await storage.writeJson(plan.file, blob);
    R.state = Core.addPoint(R.state, plan, { label, reason, savedAt, sceneName: sceneName() }, ringSize);
    await persist();
    return Core.findPoint(R.state, plan.seq);
  }

  // Every load the shell makes (leave with restore, Rewind, Start over, restoreBlob)
  // ends a running event or battle first: left running, it carries on over the
  // loaded state (PT-QA: leaving with "restore original" mid-event kept the First
  // Fog waiting on the GM, to play over the restored session). Best effort: a
  // failure to stop is logged, the load still runs.
  async function restoreSave(blob, name) {
    R.loading += 1;
    try {
      try { await stopActivity(); }
      catch (e) { addLog({ kind: "warn", ok: false, text: `Could not end the running event/battle before the load: ${e?.message ?? e}` }); }
      return await saves.restore(blob, name);
    } finally { R.loading -= 1; }
  }

  // ── loading ───────────────────────────────────────────────────────────────
  async function load() {
    R.state = Core.revive(await storage.readJson(Core.STATE_FILE));
    R.loaded = true;
    changed("load");
    return status();
  }

  // ── mode ──────────────────────────────────────────────────────────────────
  function enter() {
    return guarded("enter", async () => {
      if (!Core.canDo(R.state, "enter:begin")) return fail("already-on", "Playtest mode is already on.");
      const blocked = saves.blockedReason?.("capture");
      if (blocked) return fail("save-blocked", blocked);
      setPhase(Core.reduce(R.state, { type: "enter:begin" }));
      try {
        const blob = await captureBlob();
        const savedAt = now();
        blob.playtest = { kind: "origin", savedAt, by: userName() };
        await storage.writeJson(Core.ORIGIN_FILE, blob);
        let next = Core.reduce(R.state, { type: "enter:done", at: savedAt, by: userName(), origin: { file: Core.ORIGIN_FILE, savedAt, label: blob.label ?? "" } });
        next = Core.appendLog(next, { kind: "mode", text: "Entered playtest mode (original session saved)" }, now());
        await storage.writeJson(Core.STATE_FILE, Core.persistable(next));
        setPhase(next);
      } catch (e) {
        setPhase(Core.reduce(R.state, { type: "enter:fail" }));
        return fail("origin-failed", e);
      }
      return { ok: true, origin: { ...R.state.origin } };
    });
  }

  function leave({ restore = false } = {}) {
    return guarded("leave", async () => {
      if (!Core.canDo(R.state, "leave:begin")) return fail("not-on", "Playtest mode is not on.");
      let originBlob = null;
      if (restore) {
        if (!R.state.origin) return fail("no-origin", "No original session was saved for this playtest.");
        originBlob = await storage.readJson(Core.ORIGIN_FILE);
        if (!originBlob?.data) return fail("origin-unreadable", "The original session file could not be read.");
      }
      setPhase(Core.reduce(R.state, { type: "leave:begin" }));
      try {
        if (restore) {
          // Best effort: the way back to the origin must never depend on a
          // fresh snapshot succeeding, or a broken extractor would trap the GM.
          try { await writePoint("Before restoring the original session", "leave"); }
          catch (e) { addLog({ kind: "warn", ok: false, text: `No recovery point before restore: ${e.message ?? e}` }); }
          const r = await restoreSave(originBlob, "playtest original session");
          if (!r?.ok) throw new Error(r?.error ?? "restore failed");
        }
        let next = Core.reduce(R.state, { type: "leave:done", at: now(), by: userName(), restored: restore });
        next = Core.appendLog(next, { kind: "mode", text: restore ? "Left playtest mode: original session restored" : "Left playtest mode: current state kept" }, now());
        await storage.writeJson(Core.STATE_FILE, Core.persistable(next));
        setPhase(next);
        return { ok: true, restored: restore };
      } catch (e) {
        addLog({ kind: "mode", ok: false, text: `Leaving failed: ${e.message ?? e}` });
        setPhase(Core.reduce(R.state, { type: "leave:fail" }));
        try { await persist(); } catch { /* state file best effort */ }
        return fail("restore-failed", e);
      }
    });
  }

  // ── the one door for state changes ────────────────────────────────────────
  function mutate(label, fn, { reason = "mutate", source = null } = {}) {
    if (typeof fn !== "function") return Promise.resolve(fail("bad-call", "mutate(label, fn): fn must be a function"));
    return guarded("mutate", async () => {
      if (!Core.isActive(R.state)) return fail("mode-off", "Enter playtest mode first.");
      let point;
      try { point = await writePoint(label, reason); }
      catch (e) {
        addLog({ kind: "mutate", ok: false, text: `${label} — not run, no recovery point: ${e.message ?? e}`, source });
        changed("log");
        return fail("snapshot-failed", e);
      }
      let result;
      try { result = await fn({ label, point }); }
      catch (e) {
        addLog({ kind: "mutate", ok: false, text: `${label} — failed: ${e.message ?? e}`, point: point.seq, source });
        try { await persist(); } catch { /* best effort */ }
        changed("log");
        return fail("threw", e, { point });
      }
      const failed = !!result && typeof result === "object" && result.ok === false;
      addLog({ kind: "mutate", ok: !failed, text: failed ? `${label} — failed: ${result.error ?? result.reason ?? "?"}` : label, point: point.seq, source });
      try { await persist(); } catch { /* best effort */ }
      changed("log");
      return failed ? fail("failed", result.error ?? result.reason ?? "failed", { result, point }) : { ok: true, result, point };
    });
  }

  async function readBlob(file, check) {
    const blob = await storage.readJson(file);
    if (!blob?.data) return null;
    if (check && !check(blob)) return null;
    return blob;
  }

  /** Rewind to a ring point (a recovery point of NOW is taken first). */
  async function restorePoint(seq) {
    const g = gate(); if (g) return fail("unavailable", g);
    const p = Core.findPoint(R.state, seq);
    if (!p) return fail("no-point", `No restore point #${seq}.`);
    // Read BEFORE mutate: its own recovery point may reuse this ring file.
    const blob = await readBlob(p.file, (b) => b.playtest?.seq === p.seq);
    if (!blob) return fail("point-unreadable", `Restore point #${seq} is gone or was overwritten.`);
    return mutate(`Rewind to #${p.seq}: ${p.label}`, () => restoreSave(blob, `playtest restore point #${p.seq}`), { reason: "rewind" });
  }

  /** Back to the origin but STAY in playtest mode (start the test over). */
  async function restoreOrigin() {
    const g = gate(); if (g) return fail("unavailable", g);
    if (!R.state.origin) return fail("no-origin", "No original session saved.");
    const blob = await readBlob(Core.ORIGIN_FILE);
    if (!blob) return fail("origin-unreadable", "The original session file could not be read.");
    return mutate("Back to the original session (still in playtest)", () => restoreSave(blob, "playtest original session"), { reason: "rewind" });
  }

  /**
   * Load any save-shaped blob (PT-B checkpoints / quick saves) the safe way.
   * opts.after(ctx) (PT-B extension): runs inside the SAME mutate after a
   * successful load (checkpoint setup steps), so the load and its follow-up
   * writes cost one recovery point. An after() returning { ok:false } fails it.
   */
  function restoreBlob(blob, label = "Load snapshot", { after = null } = {}) {
    if (!blob?.data) return Promise.resolve(fail("bad-blob", "restoreBlob needs a save blob ({ version, data })."));
    return mutate(label, async (ctx) => {
      const r = await restoreSave(blob, `playtest: ${label}`);
      if (!r?.ok || typeof after !== "function") return r;
      const a = await after({ ...ctx, restored: r });
      return a && typeof a === "object" && a.ok === false ? a : r;
    }, { reason: "load" });
  }

  // ── PT-B extensions: automatic restore points (CONTRACT §8) ───────────────
  /** A restore point of NOW, changing nothing (automatic points before an event / battle / on a map change). */
  function markPoint(label, { reason = "auto" } = {}) {
    return guarded("point", async () => {
      if (!Core.isActive(R.state)) return fail("mode-off", "Enter playtest mode first.");
      try { return { ok: true, point: await writePoint(label, reason) }; }
      catch (e) { return fail("snapshot-failed", e); }
    });
  }

  const BEFORE_KINDS = new Set(["event", "battle"]);
  const befores = new Map();   // kind -> Set(fn)
  /** A lane's awaited callback before an event / battle starts (engine calls PT.before). */
  function registerBefore(kind, fn) {
    if (!BEFORE_KINDS.has(kind) || typeof fn !== "function") throw new Error(`playtest: registerBefore(${[...BEFORE_KINDS].join("|")}, fn)`);
    if (!befores.has(kind)) befores.set(kind, new Set());
    befores.get(kind).add(fn);
    return () => befores.get(kind)?.delete(fn);
  }
  /**
   * Called (awaited) by the engine's profile-gated hooks. Never throws.
   * Returns false to CANCEL an event start (PT-QA, additive): only (a) when the start was
   * asked for while a console load ran and, once that load is done, deps.eventStale(info)
   * says it belongs to the state the load replaced (its map is no longer the table's), or
   * (b) when a lane's callback returns false. Otherwise undefined, as before.
   * Does nothing else unless playtest mode is on.
   */
  async function before(kind, info = {}) {
    if (gate()) return;
    if (R.loading > 0) {
      // A step-in request sent while the load ended the running event (the walking client
      // stood in another eager tile): wait the load out, then judge it on the loaded state.
      const t0 = Date.now();
      while (R.loading > 0 && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 200));
      if (kind === "event") {
        let stale = false;
        try { stale = !!eventStale(info); } catch { /* unreadable: let it run */ }
        if (stale) { addLog({ kind: "warn", ok: false, text: `Event start dropped: asked for during a load, its map is no longer the table's (${info?.sourceId ?? "?"})` }); changed("log"); return false; }
      }
    }
    if (!Core.isActive(R.state)) return;
    let cancel = false;
    for (const fn of [...(befores.get(kind) ?? [])]) {
      try { if ((await fn(info)) === false && kind === "event") cancel = true; } catch (e) { console.warn(`[ONI][Playtest] before(${kind}) callback failed`, e); }
    }
    return cancel ? false : undefined;
  }

  /** A save blob of the current game, in memory (PT-B quick saves). Read-only. */
  function capture() {
    return guarded("capture", async () => {
      try { return { ok: true, blob: await captureBlob() }; }
      catch (e) { return fail("snapshot-failed", e); }
    });
  }

  // ── files in the namespace (other lanes' own files) ───────────────────────
  // Lane files may sit up to two sub-folders deep ("feedback/<session>/N-001.json", PT-C extension).
  const DEEP = { maxParts: 3 };
  const files = {
    async write(name, obj) {
      const g = gate(); if (g) throw new Error(g);
      const n = Core.safeFileName(name, DEEP);
      if (!n.includes("/") && SHELL_FILES.test(n)) throw new Error(`playtest: "${n}" belongs to the console shell`);
      return storage.writeJson(n, obj, DEEP);
    },
    async read(name) {
      const g = gate(); if (g) throw new Error(g);
      return storage.readJson(Core.safeFileName(name, DEEP), DEEP);
    },
    // PT-C extension: an image (Blob, .webp/.png/.jpg name) beside a lane's JSON files.
    async writeImage(name, blob) {
      const g = gate(); if (g) throw new Error(g);
      if (!storage.writeBlob) throw new Error("playtest: image writes not supported here");
      return storage.writeBlob(Core.safeFileName(name, { ...DEEP, binary: true }), blob, DEEP);
    },
    // Where a lane file lives, relative to the Foundry Data folder ("worlds/<id>/fu-saves/playtest/…").
    pathOf(name, { binary = false } = {}) {
      return storage.pathOf ? storage.pathOf(name, { ...DEEP, binary }) : null;
    },
  };

  // ── log ───────────────────────────────────────────────────────────────────
  function log(entry) {
    if (gate()) return false;
    addLog(entry);
    changed("log");
    // Batched: a burst of log lines is one small write.
    if (!R.logTimer) R.logTimer = setTimeout(() => { R.logTimer = null; persist().catch(() => {}); }, 1500);
    return true;
  }

  // ── registries ────────────────────────────────────────────────────────────
  const reg = (map, norm, why) => (def) => {
    const d = norm(def);
    map.set(d.id, d);
    changed(why);
    return () => { if (map.get(d.id) === d) { map.delete(d.id); changed(why); } };
  };

  function onModeChange(fn) {
    if (typeof fn !== "function") throw new Error("onModeChange(fn)");
    R.modeListeners.add(fn);
    return () => R.modeListeners.delete(fn);
  }

  function status() {
    const s = R.state;
    return {
      loaded: R.loaded,
      phase: s.phase,
      active: Core.isActive(s),
      busy: R.busy,
      enteredAt: s.enteredAt,
      enteredBy: s.enteredBy,
      origin: s.origin ? { ...s.origin } : null,
      points: [...s.ring].reverse().map((p) => ({ ...p })),
      lastExit: s.lastExit ? { ...s.lastExit } : null,
    };
  }

  const api = {
    version: 1,
    // state
    isActive: () => Core.isActive(R.state),
    status,
    getLog: (n = 50) => R.state.log.slice(-n).map((e) => ({ ...e })),
    onModeChange,
    // mode
    enter,
    leave,
    // safety
    mutate,
    log,
    capture,
    restorePoint,
    restoreOrigin,
    restoreBlob,
    files,
    // PT-B extensions (CONTRACT §8)
    markPoint,
    registerBefore,
    before,
    // registries
    registerTab: reg(R.tabs, Core.normalizeTab, "tabs"),
    registerSection: reg(R.sections, Core.normalizeSection, "sections"),
    registerQuickAction: reg(R.actions, Core.normalizeAction, "actions"),
    registerHomeWidget: reg(R.widgets, Core.normalizeWidget, "widgets"),
  };

  // Not part of the public contract: what the panel and the entry file use.
  const internal = {
    load,
    persist,
    get state() { return R.state; },
    tabs: () => Core.sorted(R.tabs),
    sections: (tab) => Core.sorted(R.sections).filter((s) => s.tab === tab),
    actions: () => Core.sorted(R.actions),
    widgets: () => Core.sorted(R.widgets),
  };

  return { api, internal };
}
