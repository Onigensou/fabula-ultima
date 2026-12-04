// ============================================================================
// Dungeon Pathing System — Active Effect Lifecycle
//
// Ticks down per-turn AEs on every party member each dungeon turn.
//
// Why party-wide: the party moves as a single token representing all members.
// One step = one turn for everyone in the party, so all members' AEs advance
// together. Individual actors can still be ticked via tickAEsOnActor().
//
// Party resolution: CampSystem.Party.resolve() reads member_id_1..4 from the
// DB actor, the same source used by the camp and rest systems.
//
// Two AE categories handled:
//   Director-stamped  — has `directorAppliedBy` and a `charges` counter.
//                       Decrement that field so the AE stays consistent
//                       if the member re-enters battle.
//   Non-stamped       — no `directorAppliedBy` (manual, camp, tile effects).
//                       `flags.<MODULE>.dungeonTurnsRemaining` is pre-stamped
//                       by dp-tile-effect-engine.buildEffectRefs() so the HUD
//                       counter is correct from the moment the AE lands.
//                       tickAEsOnActor falls back to lazy-init only for AEs
//                       applied outside the tile engine (camp events, macros).
//
// WHAT is tickable is decided by FUCompanion.AELifetime.isDungeonTickable() —
// permanent, rest-bound (food buffs), item-transferred and charge-governed AEs
// are all left alone. See scripts/shared/ae-lifetime.js for the four classes.
// Do not re-inline that rule here; the food-buff bug was two copies disagreeing.
//
// Only the GM client executes writes. Because Hooks.callAll is local-only,
// the TURN_END hook fires on the player's client; dp-socket tickPartyAEs()
// routes the write to the GM via raw game.socket (same pattern as markVisited).
// ============================================================================
(() => {
  const DP        = globalThis.DungeonPathing ??= {};
  const MODULE_ID = "fabula-ultima-companion";
  const FLAG_NS   = MODULE_ID;
  const TAG       = "[DungeonPathing][AELifecycle]";
  const DEFAULT_DURATION = 3;

  const isDungeonTickable = (eff) => globalThis.FUCompanion.AELifetime.isDungeonTickable(eff);

  // ── Single-actor tick ──────────────────────────────────────────────────────
  // Can also be called manually for testing or custom scenarios.

  async function tickAEsOnActor(actor) {
    if (!actor) return { ticked: 0, expired: [] };

    const toDelete = [];
    const toUpdate = [];
    const expired  = [];
    let   ticked   = 0;

    for (const eff of actor.effects ?? []) {
      if (!isDungeonTickable(eff)) continue;

      const flags = eff.flags?.[FLAG_NS] ?? {};

      // One-shot grace, stamped by dp-tile-effect-engine when a TILE applies the
      // effect. The tick fires at TURN_END, after the tile handler has run, so the
      // very turn a debuff lands would otherwise consume one of its turns — a
      // 5-turn Blind was live for 4 (caught in the Vertigo live test). Spend the
      // grace instead of a turn, and never again for this effect.
      if (flags.dungeonTickGrace === true) {
        toUpdate.push({ _id: eff.id, [`flags.${FLAG_NS}.dungeonTickGrace`]: false });
        continue;
      }
      const stamp = flags.directorAppliedBy;
      let turnsRemaining;
      let updatePath;

      if (stamp && flags.charges != null) {
        // Director-stamped: reuse the AE's single counter (`charges`) so battle
        // + dungeon stay consistent if the actor transitions between modes.
        // BD retired the parallel `directorAppliedBy.turnsRemaining` — charges
        // is now the only number an AE carries.
        turnsRemaining = Number(flags.charges);
        updatePath = `flags.${FLAG_NS}.charges`;
      } else {
        // Non-stamped: lazy-init our dungeon-specific counter.
        if (flags.dungeonTurnsRemaining != null) {
          turnsRemaining = Number(flags.dungeonTurnsRemaining);
        } else {
          const explicit = Number(eff.duration?.rounds);
          turnsRemaining = (Number.isFinite(explicit) && explicit > 0)
            ? explicit
            : DEFAULT_DURATION;
        }
        updatePath = `flags.${FLAG_NS}.dungeonTurnsRemaining`;
      }

      ticked++;
      const next = turnsRemaining - 1;

      if (next <= 0) {
        toDelete.push(eff.id);
        expired.push(eff.name);
      } else {
        toUpdate.push({ _id: eff.id, [updatePath]: next });
      }
    }

    if (toUpdate.length) {
      try { await actor.updateEmbeddedDocuments("ActiveEffect", toUpdate, { render: false }); }
      catch (e) { console.warn(TAG, "update failed for", actor.name, e); }
    }
    if (toDelete.length) {
      try { await actor.deleteEmbeddedDocuments("ActiveEffect", toDelete, { render: false }); }
      catch (e) { console.warn(TAG, "delete failed for", actor.name, e); }
    }

    if (ticked) {
      console.log(TAG, `ticked ${ticked} AE(s) on "${actor.name}"; expired: [${expired.join(", ")}]`);
    }
    return { ticked, expired };
  }

  // ── Dungeon-map damage over time ───────────────────────────────────────────
  // An AE carrying `flags.<NS>.dungeonDot = { maxHpPercent, minHp }` costs its
  // bearer `ceil(max_hp × maxHpPercent / 100)` HP per dungeon turn, never taking
  // them below `minHp` (default 1 — map damage cannot kill). Independent of the
  // countdown above: a DoT that must outlive Rest and the step tick (Virus) is
  // rest-bound / persistent and so never reaches tickAEsOnActor at all. Its
  // battle twin is the AE's own turn_start reaction row; this is the map half.
  // Several DoT AEs on one actor sum into ONE write.

  function dungeonDotOf(eff) {
    if (!eff || eff.disabled) return null;
    const dot = eff.flags?.[FLAG_NS]?.dungeonDot;
    const pct = Number(dot?.maxHpPercent);
    if (!dot || !Number.isFinite(pct) || pct <= 0) return null;
    const minHp = Number(dot.minHp);
    return { pct, minHp: Number.isFinite(minHp) ? Math.max(0, minHp) : 1 };
  }

  async function applyDungeonDotOnActor(actor) {
    const dots = Array.from(actor?.effects ?? []).map(dungeonDotOf).filter(Boolean);
    if (!dots.length) return 0;
    const props = actor.system?.props ?? {};
    const maxHp = Number(props.max_hp) || 0;
    const curHp = Number(props.current_hp) || 0;
    const floor = Math.max(...dots.map((d) => d.minHp));
    if (maxHp <= 0 || curHp <= floor) return 0;
    const dmg = dots.reduce((sum, d) => sum + Math.ceil(maxHp * d.pct / 100), 0);
    let newHp = Math.max(floor, curHp - dmg);
    // Daydream (camp buff). It comes with every step, so the holder can say "not on this map".
    const CB = globalThis.FUCompanion?.api?.campBuffs;
    if (CB?.findCampBuff?.(actor, "daydream")) {
      try {
        const names = Array.from(actor.effects ?? []).filter(dungeonDotOf).map((e) => e.name).join(", ");
        const to = await CB.askDaydream(actor, curHp - newHp, { repeats: true, source: names });
        // HP may have moved while the player was asked.
        const live = Number(actor.system?.props?.current_hp) || 0;
        newHp = Math.max(Math.min(floor, live), live - to);
      } catch (e) { console.warn(TAG, "Daydream question failed", e); }
    }
    try { await actor.update({ "system.props.current_hp": newHp }); }
    catch (e) { console.warn(TAG, "dungeon DoT write failed for", actor.name, e); return 0; }
    console.log(TAG, `dungeon DoT: "${actor.name}" ${curHp} → ${newHp}`);
    return curHp - newHp;
  }

  // ── Party-wide tick ────────────────────────────────────────────────────────
  // Default entry point: resolves all party members and ticks each in parallel.

  async function tickPartyAEs() {
    let members;
    try {
      members = await CampSystem?.Party?.resolve?.() ?? [];
    } catch (e) {
      console.warn(TAG, "party resolve failed", e);
      members = [];
    }

    if (!members.length) {
      console.warn(TAG, "no party members found — skipping AE tick");
      return;
    }

    // Damage first, so an AE that both deals map damage and counts down deals
    // its last tick before the countdown removes it.
    if (members.some(({ actor }) => (actor?.effects ?? []).some(dungeonDotOf))) {
      await Promise.all(members.map(({ actor }) => applyDungeonDotOnActor(actor)));
    }

    // Short-circuit: if no actor has a tickable AE, skip all DB roundtrips.
    // This is the common case when walking through dungeon without active debuffs.
    const anyTickable = members.some(({ actor }) =>
      (actor?.effects ?? []).some(isDungeonTickable)
    );
    if (!anyTickable) return;

    const results = await Promise.all(members.map(({ actor }) => tickAEsOnActor(actor)));
    const totals = results.reduce(
      (acc, r) => { acc.ticked += r.ticked; acc.expired.push(...r.expired); return acc; },
      { ticked: 0, expired: [] }
    );

    if (totals.ticked) {
      console.log(TAG, `dungeon turn: ticked ${totals.ticked} AE(s) across ${members.length} member(s); expired: [${totals.expired.join(", ")}]`);
    }
    return totals;
  }

  // ── Hook registration ──────────────────────────────────────────────────────
  // Hooks.callAll is LOCAL — turnEnd only fires on the client running the turn
  // loop (the player who owns the dungeon UI, not the GM). We must not guard
  // with isGM here; instead, delegate to DP.Socket.tickPartyAEs() which calls
  // directly if GM and emits a raw socket message to the GM if not.

  //
  // World maps tick once per TRAVEL DAY, not per step: a step onto a location
  // or waypoint is a walk between nodes, and only a Travel tile spends a day.
  // Read the LIVE tile state: the graph node's tileType is null on the first
  // build after a scene's tileStates are initialised, though dispatch already
  // treated the tile as Travel.
  Hooks.on(DP.HOOKS.TURN_END, async ({ node } = {}) => {
    const type = DP.TileState?.getCurrentType?.(canvas?.scene, node?.nodeId) || node?.tileType;
    if (DP.isWorldMap?.() && type !== DP.TILE_TYPES.TRAVEL) return;
    await DP.Socket.tickPartyAEs();
  });

  // Expose for manual testing via evalGM / test bridge
  DP.AELifecycle = { tickAEsOnActor, tickPartyAEs, applyDungeonDotOnActor };

  console.debug(TAG, "Installed; listening on", DP.HOOKS.TURN_END);
})();
