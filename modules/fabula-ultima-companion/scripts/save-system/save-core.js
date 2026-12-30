// ============================================================================
// Save System — Core Orchestrator
//
// Discovery chain (zero hardcoded IDs):
//   Current Game actor  →  self-referential props.uuid === actor.uuid
//   Party actor         →  fromUuid(currentGame.system.props.game_id)
//   Party members       →  partyActor.system.props.member_id_1..N + bench_id_1..N
//   Linked NPCs         →  system.template === npcTemplateId && prototypeToken.actorLink
// ============================================================================
(() => {
  const SS  = globalThis.SaveSystem ??= {};
  const TAG = "[SaveSystem][Core]";

  // ── Concurrency guards ─────────────────────────────────────────────────────
  //
  // save() and load() rewrite every party actor's embedded items with a
  // delete-all/recreate-all, and rewrite the shared fu-saves/index.json. Two
  // clients doing that at once corrupts both. The game runs two GM clients, and
  // these are reachable from the save menu on either of them, from the title
  // lobby, and from FUCompanion.api.saveSystem in the console — so the guard
  // lives here, on the dangerous function, rather than trusting every caller.
  //
  // The gate is identity-based (one designated client), not a lock: a
  // check-then-set lock across clients is not atomic and would still race.

  const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? false;

  let _inFlight = null; // "save" | "load" | null — this client, this tick

  // Set when an apply() timed out. That apply is still running and still
  // writing; we cannot cancel it, so no further save/load may start on this
  // client until a reload clears the page. Fail closed.
  let _poisoned = null;

  // Returns an error string if the operation must not run, else null.
  function _guard(op) {
    const Op = op === "save" ? "Save" : "Load";
    if (!game.user?.isGM) return "GM only";
    if (_poisoned) return `${Op} blocked — ${_poisoned}. Reload the client (F5).`;
    if (!isPrimaryGM()) {
      const gm = globalThis.FUCompanion?.primaryGM?.()?.name;
      return gm
        ? `${Op} must be run by the primary GM (${gm}).`
        : `${Op} must be run by the primary GM.`;
    }
    if (_inFlight) return `a ${_inFlight} is already in progress`;
    return null;
  }

  // ── A battle under the load ────────────────────────────────────────────────
  //
  // The battle runs on by itself, and it is stored so that a reload resumes it.
  // A load over one left both in place: the battle carried on above the loaded
  // world, and its own end pulled everyone back to the old map. So a load ends
  // the battle first (battle-director/battle-discard.js), and what is stored of
  // it is forgotten. That end has a time limit: the save always loads.

  const battleDiscard = () => globalThis.FUCompanion?.api?.experimental?.battleDirector?.discard ?? null;

  // { phase, here, hostName } when a load would run over a battle, else null.
  function runningBattle() {
    try { return battleDiscard()?.current?.() ?? null; }
    catch (e) { console.warn(TAG, "could not read the battle state:", e); return null; }
  }

  // A save does not hold the battle, only the heroes as they stand in it: loading one
  // would bring their battle effects back with no battle around them. So the GM cannot
  // save while one runs. capture() stays open: restore points and feedback notes use it.
  //
  // Only a battle that is really alive counts, never what is left over of one
  // (battle-discard.js live()). If the state cannot be read at all, saving is open:
  // a table that cannot save any more is worse than a save with battle effects in it.
  const IN_BATTLE = "You can't save during a battle.";
  function _battleHere() {
    try { const d = battleDiscard(); return !!(d?.live ? d.live() : d?.current?.())?.here; }
    catch (e) { console.warn(TAG, "could not read the battle state, saving is open:", e); return false; }
  }
  // The full answer, right now: a battle on another GM's client is asked for there.
  async function _battleAnywhere() {
    try { const d = battleDiscard(); return !!(d?.liveAnywhere ? await d.liveAnywhere() : d?.current?.()); }
    catch (e) { console.warn(TAG, "could not read the battle state, saving is open:", e); return false; }
  }
  const saveRefused = async () => _guard("save") ?? ((await _battleAnywhere()) ? IN_BATTLE : null);

  async function endBattleForLoad() {
    try { return await battleDiscard()?.end?.() ?? null; }
    catch (e) { console.warn(TAG, "ending the battle before the load failed, loading anyway:", e); return { ended: true, forced: true, forgot: false }; }
  }

  // ── A running event under the load ─────────────────────────────────────────
  //
  // An event that is still playing knows nothing of the load: its map goes away,
  // but its switches, quests and items carry on (rows that need no map run on
  // without one), so they were written into the loaded save, and the rest of the
  // scene waited for the GM to come back to its map. So a load ends every event
  // first. An event that runs on another GM's page is told, not waited for.

  const EVENTS_END_MS = 5000;

  async function endEventsForLoad() {
    const flow = globalThis.oni?.EventSystem?.Flow;
    if (!flow?.abort) return [];
    const mine = [...(flow.state?.running?.keys?.() ?? [])];
    const ids = [...new Set([...mine, ...(flow.state?.active?.keys?.() ?? [])])];
    for (const id of ids) {
      try { flow.abort(id, { reason: "load" }); }
      catch (e) { console.warn(TAG, "could not end an event before the load:", e); }
    }
    const until = Date.now() + EVENTS_END_MS;
    while (Date.now() < until && mine.some((id) => flow.state.running.has(id))) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return ids;
  }

  // ── Discovery helpers ──────────────────────────────────────────────────────

  function resolveActorUuid(id) {
    if (!id || typeof id !== "string" || !id.trim()) return null;
    return id.startsWith("Actor.") ? id : `Actor.${id}`;
  }

  function findCurrentGameActor() {
    // CSB auto-fills props.uuid on every actor, so self-referential props check
    // matches 700+ actors. The movementControlState flag is set exclusively on
    // the "Current Game" actor by the movement control system.
    return game.actors.find(a =>
      a.flags?.[SS.MODULE_ID]?.movementControlState?.currentGameActorId === a.id
    ) ?? null;
  }

  function findPartyActor(currentGame) {
    const gameId = currentGame?.system?.props?.game_id;
    if (!gameId) return null;
    const rawId = gameId.startsWith("Actor.") ? gameId.slice(6) : gameId;
    return game.actors.get(rawId) ?? null;
  }

  function gatherMemberUuids(partyProps) {
    const uuids = [];
    for (let i = 1; i <= 10; i++) {
      const mid = resolveActorUuid(partyProps[`member_id_${i}`]);
      const bid = resolveActorUuid(partyProps[`bench_id_${i}`]);
      if (mid) uuids.push(mid);
      if (bid) uuids.push(bid);
    }
    return [...new Set(uuids)];
  }

  async function buildContext() {
    // Route through SS.Core so the exported (hot-patchable) reference is used.
    // This also makes fresh reloads with correct cache work out of the box.
    const currentGame = SS.Core ? SS.Core.findCurrentGameActor() : findCurrentGameActor();
    const partyActor  = currentGame ? findPartyActor(currentGame) : null;
    const memberUuids = partyActor ? gatherMemberUuids(partyActor.system?.props ?? {}) : [];
    return { currentGame, partyActor, memberUuids };
  }

  // ── Save ───────────────────────────────────────────────────────────────────

  async function save(slotId) {
    const blocked = _guard("save");
    if (blocked) return { ok: false, error: blocked };
    if (slotId < 1 || slotId > SS.SLOT_COUNT) return { ok: false, error: "invalid slot" };

    _inFlight = "save";
    try {
      if (await _battleAnywhere()) return { ok: false, error: IN_BATTLE };
      console.log(TAG, `Saving to slot ${slotId}…`);
      const built = await _buildBlob();
      if (!built.ok) return built;
      if (_battleHere()) return { ok: false, error: IN_BATTLE };   // it began while the heroes were read
      const blob = built.blob;

      await SS.Storage.setSlot(slotId, blob);
      ui.notifications?.info?.(`[Save System] Saved to Slot ${slotId}: "${blob.label}"`);
      console.log(TAG, `Saved slot ${slotId}: "${blob.label}"`);
      return { ok: true, label: blob.label };
    } finally {
      _inFlight = null;
    }
  }

  // The same save, kept in memory instead of written to a slot. For callers
  // that store it elsewhere (the Mistilteinn playtest console's own snapshot
  // folder): same guard, same extractors, same blob shape as a slot file.
  async function capture() {
    const blocked = _guard("save");
    if (blocked) return { ok: false, error: blocked };

    _inFlight = "save";
    try {
      return await _buildBlob();
    } finally {
      _inFlight = null;
    }
  }

  // Runs every extractor; returns { ok: true, blob } or { ok: false, error, failed }.
  async function _buildBlob() {
    const ctx = await buildContext();
    console.debug(TAG, "context →", {
      currentGame: ctx.currentGame?.name ?? "none",
      partyActor:  ctx.partyActor?.name  ?? "none",
      members:     ctx.memberUuids,
    });

    const data   = {};
    const failed = [];
    for (const ext of SS.getExtractors()) {
      try {
        data[ext.key] = await ext.extract(ctx);
        console.debug(TAG, `  ✓ extracted [${ext.key}]`);
      } catch (e) {
        console.error(TAG, `  ✗ extract failed [${ext.key}]:`, e);
        data[ext.key] = null;
        failed.push(ext.key);
      }
    }

    // A save with a null domain silently restores nothing for that domain on
    // load. Refuse to write it rather than hand back a save that looks fine.
    if (failed.length) {
      const error = `extract failed: ${failed.join(", ")}`;
      console.error(TAG, `Save aborted — ${error}`);
      return { ok: false, error, failed };
    }

    const activeScene = game.scenes.active;
    const gameName    = ctx.partyActor?.system?.props?.game_name ?? "Unknown";
    const blob = {
      version:   SS.SAVE_VERSION,
      savedAt:   new Date().toISOString(),
      label:     `${gameName} — ${activeScene?.name ?? "?"}`,
      thumbnail: activeScene?.background?.src ?? "",
      data,
    };

    return { ok: true, blob };
  }

  // ── Load ───────────────────────────────────────────────────────────────────

  // An apply() that never settles hangs the whole load, leaving the title-screen
  // dimmer up over a half-restored world with no error anywhere. Bound it.
  //
  // Generous: partyData rewrites every embedded item on every party member, and
  // CSB's prepareData costs 300-600ms per PC. This is a deadlock tripwire, not
  // a performance budget.
  const APPLY_TIMEOUT_MS = 120_000;

  class ApplyTimeout extends Error {}

  function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new ApplyTimeout(`[${label}] timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  // opts.battle: what to do when a battle is running.
  //   "end" (default) — end it and load. Every scripted load (title screen, the
  //                     playtest console and launcher, macros) takes this one:
  //                     nothing may stand there waiting for an answer.
  //   "ask"           — load nothing, end nothing, and answer { ok: false,
  //                     battle }: the save menu then asks the GM and comes back
  //                     with "end".
  // opts.onPhase(text): what the load is doing, for the menu's status line.
  async function load(slotId, opts = {}) {
    return _load(slotId, () => SS.Storage.getSlotFull(slotId), { log: `slot ${slotId}`, ui: `Slot ${slotId}` }, opts);
  }

  // Load a blob the caller already holds (one made by capture()), through the
  // same guard, timeout, clamp hold and extractor apply as a slot load. `name`
  // stands in for "Slot N" in the log, the notification and _lastLoadReport.
  async function restore(blob, name = "snapshot") {
    return _load(name, async () => blob, { log: name, ui: name });
  }

  async function _load(reportId, getBlob, names, opts = {}) {
    const blocked = _guard("load");
    if (blocked) return { ok: false, error: blocked };

    _inFlight = "load";
    // Pools, items and effects come back in stages: no HP/MP clamp meanwhile.
    const releaseClamp = globalThis.FUCompanionMaxPoolClamp?.hold?.() ?? (() => {});
    try {
      const blob = await getBlob();
      if (!blob) return { ok: false, error: "empty slot" };
      if (blob.version > SS.SAVE_VERSION) {
        return { ok: false, error: `save version ${blob.version} not supported` };
      }

      // Only once the save is known to be readable: an empty slot ends no battle.
      const battle = runningBattle();
      if (battle && opts?.battle === "ask") return { ok: false, error: "a battle is running", battle };
      if (battle) { try { opts?.onPhase?.("battle"); } catch { /* status line only */ } }
      const ended = await endBattleForLoad();
      if (battle) {
        console.log(TAG, `The battle was ended for the load${ended?.forced ? " (by force)" : ""}.`);
        try { opts?.onPhase?.("load"); } catch { /* status line only */ }
      }

      const cut = await endEventsForLoad();
      if (cut.length) console.log(TAG, `Ended for the load: ${cut.length} running event(s).`);

      console.log(TAG, `Loading ${names.log}: "${blob.label}"…`);
      const ctx = await buildContext();
      SS._diffReport = []; // per-actor embed diff summaries, filled during apply
      SS._formsFromSave = new Set(); // Polymorphs the save holds: its own map change must not end them
      const loadStart = performance.now();

      // Load-wide suppression of "does not exist" delete errors. applyActorEmbeds
      // deletes each actor's items en masse; CSB's CustomItem._preDelete then
      // cascade-deletes contained children UNAWAITED, so the batch's own delete of
      // those children lands as "does not exist" — asynchronously, after any
      // per-call mute would have restored. The end state is correct (verified: no
      // orphans). Route the noise to the console for the whole load instead.
      const restoreNotify = _suppressMissingDocErrors();

      const failedCritical = [];
      const failedCosmetic = [];
      try {
        for (const ext of SS.getExtractors()) {
          const domainData = blob.data?.[ext.key];
          try {
            await withTimeout(ext.apply(ctx, domainData), APPLY_TIMEOUT_MS, ext.key);
            console.debug(TAG, `  ✓ applied [${ext.key}]`);
          } catch (e) {
            console.error(TAG, `  ✗ apply failed [${ext.key}]${ext.critical ? " (CRITICAL)" : ""}:`, e);
            (ext.critical ? failedCritical : failedCosmetic).push(ext.key);
            // A thrown apply has settled — the next one can safely run. A timed-out
            // apply is still running: continuing would put two extractors' writes
            // on the wire at once, which is the corruption we are here to prevent.
            if (e instanceof ApplyTimeout) {
              _poisoned = `a previous load timed out in [${ext.key}] and may still be writing`;
              console.error(TAG, "Aborting load — a timed-out apply is still in flight.");
              break;
            }
          }
        }
      } finally {
        restoreNotify();
      }

      // A last write of the ended battle can land during the load: forget it
      // again, or the next reload would resume that battle over this save.
      if (ended?.ended || ended?.forgot) {
        try { await battleDiscard()?.forget?.(); } catch (e) { console.warn(TAG, "forgetting the ended battle failed:", e); }
      }

      // Only a CRITICAL failure (actor/database data) fails the load and drives the
      // retry UI. A cosmetic miss (a scene layer, journal, shop) still loads — the
      // core state is intact — and comes back as a soft warning, not a scary error
      // that throws the table back to the picker over a working world.
      if (failedCritical.length) {
        const error = `apply failed: ${failedCritical.join(", ")}`;
        console.error(TAG, `Load FAILED — ${error}`);
        ui.notifications?.error?.(`[Save System] Load failed — ${error}`);
        return { ok: false, error, failed: failedCritical, label: blob.label };
      }

      if (failedCosmetic.length) {
        console.warn(TAG, `Loaded with cosmetic misses: ${failedCosmetic.join(", ")}`);
        ui.notifications?.warn?.(`[Save System] Loaded — some visuals didn't fully restore: ${failedCosmetic.join(", ")}`);
      } else {
        ui.notifications?.info?.(`[Save System] Loaded ${names.ui}: "${blob.label}"`);
      }
      _reportDiff(reportId, blob.label, Math.round(performance.now() - loadStart));
      console.log(TAG, `Loaded ${names.log}`);
      // Every load path (save menu, title lobby, console): systems that DERIVE scene state from the restored data
      // re-derive it now, after the last extractor. The token pass above puts back each token as it was saved, which
      // can be older than the rules that place it (NPC routines changed since the save) or race a re-derive that the
      // party-actor pass started mid-load. (fuSaveLoaded stays the title lobby's "a session starts" hook.)
      try { Hooks.callAll("fuSaveApplied", { slotId: reportId, label: blob.label }); } catch (e) { console.error(TAG, "fuSaveApplied hook failed:", e); }
      return { ok: true, label: blob.label, warnings: failedCosmetic };
    } finally {
      releaseClamp();
      SS._formsFromSave = null;
      _inFlight = null;
    }
  }

  // ── Load observability ──────────────────────────────────────────────────────
  // Print a readable per-actor embed-diff summary and stash the full report on
  // SS._lastLoadReport so it can be inspected programmatically (test bridge). This
  // is the debug surface for the diff-based apply: at a glance you see how many
  // items/effects were updated/created/deleted vs left untouched, and which ones.
  function _reportDiff(slotId, label, totalMs) {
    const report = SS._diffReport ?? [];
    const sum = (sel) => report.reduce((n, r) => n + sel(r), 0);
    const totals = {
      itemUpdate: sum(r => r.item.update),   itemCreate: sum(r => r.item.create),
      itemDelete: sum(r => r.item.delete),   itemSkip:   sum(r => r.item.skip),
      fxUpdate:   sum(r => r.effect.update), fxCreate:   sum(r => r.effect.create),
      fxDelete:   sum(r => r.effect.delete), fxSkip:     sum(r => r.effect.skip),
      // Documents the load-safety rule kept (no world master, or diverged from
      // it). Without this the programmatic surface reports `itemDelete` with no
      // sign that a larger delete set was declined — the console line had the
      // context and the object the test bridge reads did not.
      keptUnique: sum(r => r.item.keptUnique ?? 0),
      // Same argument for the rest of what the guard did: documents re-paired by
      // name (a delete+create collapsed into one state-only update), documents
      // kept but taken OFF the body, and hand-placed reaction-config effects the
      // actor-AE pass declined to clear.
      repaired:   sum(r => r.item.repaired   ?? 0),
      unequipped: sum(r => r.item.unequipped ?? 0),
      fxKept:     sum(r => r.effect.keptUnique ?? 0),
      // Renames observed, and equip slots actually re-pointed at them. Without
      // the second number the test bridge cannot assert the slot fixup RAN --
      // it existed only in a console line.
      renamed:        sum(r => r.item.renamed?.length ?? 0),
      slotsRepointed: sum(r => r.slotsRepointed ?? 0),
      fxSuperseded:   sum(r => r.effect.supersededCreates ?? 0),
      nestedFx:       sum(r => (r.item.nested?.update ?? 0) + (r.item.nested?.create ?? 0) + (r.item.nested?.delete ?? 0)),
    };
    SS._lastLoadReport = { slotId, label, totalMs, actors: report, totals };

    if (!SS.DEBUG_LOAD) return; // counts kept on _lastLoadReport; skip the console group

    try {
      console.groupCollapsed(
        `%c[SaveSystem][Diff] slot ${slotId} — ${totals.itemUpdate + totals.itemCreate + totals.itemDelete} item writes, ` +
        `${totals.fxUpdate + totals.fxCreate + totals.fxDelete} effect writes ` +
        `(${totals.itemSkip} items untouched) in ${totalMs}ms`,
        "color:#c9a22a;font-weight:bold"
      );
      for (const r of report) {
        const i = r.item, e = r.effect, n = i.nested ?? { update: 0, create: 0, delete: 0 };
        console.log(
          `%c${r.actor}%c  items: ${i.skip} skip / ${i.update} upd / ${i.create} new / ${i.delete} del` +
          `   item-fx: ${n.update} upd / ${n.create} new / ${n.delete} del` +
          `   actor-fx: ${e.skip} skip / ${e.update} upd / ${e.create} new / ${e.delete} del   (${r.ms}ms)`,
          "font-weight:bold", "color:inherit"
        );
        if (i.updated.length) console.log(`    item upd: ${i.updated.join(", ")}`);
        if (i.created.length) console.log(`    item new: ${i.created.join(", ")}`);
        if (i.deleted.length) console.log(`    item del: ${i.deleted.join(", ")}`);
        if (e.updated.length) console.log(`    actor-fx upd: ${e.updated.join(", ")}`);
        if (e.deleted.length) console.log(`    actor-fx del: ${e.deleted.join(", ")}`);
      }
      console.log("Full report → SaveSystem._lastLoadReport");
      console.groupEnd();
    } catch { /* console grouping is best-effort */ }
  }

  // Temporarily filter "does not exist" out of ui.notifications.error for the
  // duration of a load. Returns a restore fn. Everything else passes through, and
  // the suppressed messages are still logged (console.debug) so nothing is hidden.
  function _suppressMissingDocErrors() {
    const notif = ui?.notifications;
    if (!notif?.error) return () => {};
    const orig = notif.error.bind(notif);
    notif.error = (msg, ...rest) => {
      if (typeof msg === "string" && msg.includes("does not exist")) {
        console.debug(TAG, "(suppressed)", msg);
        return;
      }
      return orig(msg, ...rest);
    };
    return () => { notif.error = orig; };
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  SS.Core = {
    save,
    load,
    // Snapshot in memory / load from a held blob (the Mistilteinn playtest
    // console's snapshots; slots and index.json are never touched by these).
    capture,
    restore,
    buildContext,
    findCurrentGameActor,
    resolveActorUuid,
    // The battle a load would end first, or null.
    runningBattle,
    // Why save/load would refuse right now (null = it would run). Lets the UI
    // grey out a button instead of only reporting after the click. "capture" =
    // the snapshot in memory, which a running battle does not stop.
    // A battle on another GM's client is not in it; saveRefused() asks there.
    blockedReason: (op = "load") => _guard(op === "capture" ? "save" : op) ?? (op === "save" && _battleHere() ? IN_BATTLE : null),
    saveRefused,
  };

  console.debug(TAG, "Core loaded.");
})();
