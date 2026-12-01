// ============================================================================
// Dungeon Pathing — Tile Effect Engine
//
// Generic runtime for damage / healing / resource-drain / Active Effect tiles.
// Config per tile at: flags.fabula-ultima-companion.dungeonPathing.effectConfig.*
//
// VFX/SFX sync: triggered client plays locally; GM also broadcasts MSG_VFX so
// all OTHER clients play in sync (covering both the player-trigger and
// GM-trigger cases).
//
// GM routing: resource updates and AE application require actor ownership.
// Player clients send MSG_APPLY to GM (fire-and-forget).  GM applies and then
// emits MSG_VFX so the triggering player also sees the VFX.
//
// Multiple Active Effects: stored as JSON array in activeEffectsJson flag.
//   [ { source: "registry"|"custom", id?: string, json?: string, label: string } ]
// ============================================================================
(() => {
  const DP        = globalThis.DungeonPathing ??= {};
  const MODULE_ID = "fabula-ultima-companion";
  const TAG       = "[DungeonPathing][TileEffectEngine]";
  const PATHING   = DP.PATHING_ROOT_KEY ?? "dungeonPathing";
  const SOCKET_CH = `module.${MODULE_ID}`;
  const MSG_APPLY = "DP_TILE_EFFECT_APPLY";
  const MSG_VFX   = "DP_TILE_EFFECT_VFX";

  // ── Resource type map ──────────────────────────────────────────────────────
  const RESOURCE_TYPES = Object.freeze({
    damage:   { prop: "current_hp",       maxProp: "max_hp",   sign: -1, label: "HP", gainVerb: null,       lossVerb: "takes"   },
    healing:  { prop: "current_hp",       maxProp: "max_hp",   sign: +1, label: "HP", gainVerb: "heals",    lossVerb: null      },
    mp_drain: { prop: "current_mp",       maxProp: "max_mp",   sign: -1, label: "MP", gainVerb: null,       lossVerb: "burns"   },
    mp_gain:  { prop: "current_mp",       maxProp: "max_mp",   sign: +1, label: "MP", gainVerb: "gains",    lossVerb: null      },
    ip_drain: { prop: "current_ip",       maxProp: "max_ip",   sign: -1, label: "IP", gainVerb: null,       lossVerb: "spends"  },
    ip_gain:  { prop: "current_ip",       maxProp: "max_ip",   sign: +1, label: "IP", gainVerb: "gains",    lossVerb: null      },
    zp_drain: { prop: "zero_power_value", maxProp: "max_zero", sign: -1, label: "ZP", gainVerb: null,       lossVerb: "loses"   },
    zp_gain:  { prop: "zero_power_value", maxProp: "max_zero", sign: +1, label: "ZP", gainVerb: "gains",    lossVerb: null      },
  });

  // ── Config reader ──────────────────────────────────────────────────────────
  function readConfig(tileDoc) {
    const raw  = tileDoc?.flags?.[MODULE_ID]?.[PATHING]?.effectConfig ?? {};
    const bool = v => v === true || v === "true" || v === 1;

    // Parse multi-AE array; fall back to migrating old single-AE fields.
    let activeEffects = [];
    if (raw.activeEffectsJson) {
      try { activeEffects = JSON.parse(raw.activeEffectsJson); } catch {}
    }
    if (!activeEffects.length && raw.activeEffectId) {
      activeEffects.push({ source: "registry", id: raw.activeEffectId, label: raw.activeEffectId });
    }
    if (!activeEffects.length && raw.customEffectJson) {
      try {
        const d = JSON.parse(raw.customEffectJson);
        activeEffects.push({ source: "custom", json: raw.customEffectJson, label: d.name ?? "Custom" });
      } catch {}
    }

    let removeEffects = [];
    if (raw.removeEffectsJson) {
      try { removeEffects = JSON.parse(raw.removeEffectsJson); } catch {}
    }

    return {
      enabled:           bool(raw.enabled),
      useResourceChange: bool(raw.useResourceChange),
      resourceType:      String(raw.resourceType      ?? "damage"),
      resourceValue:     Number(raw.resourceValue      ?? 0),
      elementType:       String(raw.elementType        ?? "elementless"),
      weaponType:        String(raw.weaponType         ?? "none_ef"),
      ignoreReduction:   bool(raw.ignoreReduction),
      useActiveEffect:   bool(raw.useActiveEffect),
      activeEffects,
      useRemoveEffect:   bool(raw.useRemoveEffect),
      removeEffects,
      targetMode:        String(raw.targetMode         ?? "all"),
      silent:            bool(raw.silent),
      vfxType:           String(raw.vfxType            ?? "none"),
      vfxFile:           String(raw.vfxFile            ?? ""),
      vfxFlashTint:      String(raw.vfxFlashTint       ?? "#ff0000"),
      vfxFlashAlpha:     Number(raw.vfxFlashAlpha      ?? 0.5),
      sfxUrl:            String(raw.sfxUrl             ?? ""),
      // Trap tiles only: "minor" (default) or "heavy" (×1.5). See dp-trap-rules.js.
      trapTier:          String(raw.trapTier           ?? "minor"),
    };
  }

  // ── Trap tiles (2026-11-10 rework) ─────────────────────────────────────────
  // A Trap tile's damage no longer uses the tile's resourceValue: it is
  // 5 + floor(Party Level / 4) physical (×1.5 on a Heavy tile), through the
  // normal damage pipeline, never below 1 HP. The GM previews every member
  // (applyDamage dryRun), sends the outcome to every client at once
  // (dp-trap-fx.js: hurt pose, face + −N numbers, HUD pulse), THEN writes the
  // HP one member at a time. No chat card and no screen flash on traps.
  const MSG_TRAP_FX = "DP_TRAP_FX";
  const Rules = () => DP.TrapRules;
  const Fx    = () => DP.TrapFx;

  function isTrap(cfg, ctx) {
    return ctx?.typeKey === "trap" && cfg.useResourceChange && cfg.resourceType === "damage";
  }

  async function runTrapGM(actors, cfg, { tokenId = null, sceneId = null, triggerUserId = null } = {}) {
    const R = Rules();
    const dmgApi = globalThis.FUCompanion?.api?.applyDamage?.applyToActor;
    if (!R || !dmgApi) {
      console.warn(TAG, "Trap: rules or applyDamage missing; falling back to the plain tile path.");
      return applyToActors(actors, cfg);
    }

    const level = R.partyLevel(actors.map(a => a.system?.props?.level));
    const opts = {
      baseDamage:   R.trapBase(level, cfg.trapTier),
      elementType:  R.TRAP_ELEMENT,
      weaponType:   cfg.weaponType || "none_ef",
      valueType:    "hp",
      ignoreDR:     cfg.ignoreReduction,
      attackerName: "Trap",
      sourceType:   "Tile",
      isHazard:     true,
      verbosity:    "silent",
      hpFloor:      R.TRAP_HP_FLOOR,
    };

    const camp = await campDecisions(dmgApi, actors, () => opts);

    // 1. Preview (no writes): what every client shows.
    const rows = [];
    for (const actor of actors) {
      try {
        const rec = await dmgApi({ ...opts, targetActor: actor, dryRun: true, campDecision: camp.get(actor.id) });
        const max = Number(actor.system?.props?.max_hp ?? 0);
        rows.push({ actorId: actor.id, name: actor.name, face: actor.img ?? "", ...R.describeHit(rec, max) });
      } catch (e) {
        console.error(TAG, `Trap preview failed for ${actor.name}:`, e);
      }
    }

    // 2. Show it everywhere.
    if (!cfg.silent) {
      const payload = { sceneId, tokenId, sfxUrl: cfg.sfxUrl, rows, triggerUserId };
      try { game.socket.emit(SOCKET_CH, { type: MSG_TRAP_FX, payload }); } catch (e) { console.warn(TAG, "Trap FX emit failed:", e); }
      try { Fx()?.play(payload); } catch (e) { console.warn(TAG, "Trap FX failed:", e); }
    }

    // 3. Write, one member at a time (see applyToActors on why it yields).
    for (let i = 0; i < actors.length; i++) {
      await dmgApi({ ...opts, targetActor: actors[i], campDecision: camp.get(actors[i].id) })
        .catch(e => console.error(TAG, `Trap damage failed for ${actors[i].name}:`, e));
      if (i < actors.length - 1) await new Promise(r => setTimeout(r, 0));
    }
    console.debug(TAG, `Trap: Lv ${level} ${R.normalizeTier(cfg.trapTier)} base ${opts.baseDamage}`, rows);
    return rows;
  }

  // ── Healing tiles (2026-11-12 rework) ──────────────────────────────────────
  // Same pipeline as the Trap: the tile's resourceValue is ignored; each member
  // heals 35% of their own max HP (dp-heal-rules.js), a member at 0 HP is
  // skipped. The GM previews, sends the outcome to every client at once
  // (dp-trap-fx.js kind "heal": green numbers, heal clip, HUD fill), THEN
  // writes. No chat card and no screen flash.
  const HealRules = () => DP.HealRules;

  function isHeal(cfg, ctx) {
    return ctx?.typeKey === "healing" && cfg.useResourceChange && cfg.resourceType === "healing";
  }

  async function runHealGM(actors, cfg, { tokenId = null, sceneId = null, triggerUserId = null } = {}) {
    const R = HealRules();
    const dmgApi = globalThis.FUCompanion?.api?.applyDamage?.applyToActor;
    if (!R || !dmgApi) {
      console.warn(TAG, "Heal: rules or applyDamage missing; falling back to the plain tile path.");
      return applyToActors(actors, cfg);
    }
    const optsFor = (actor) => ({
      baseDamage:   R.healAmount(actor.system?.props?.max_hp),
      valueType:    "hp",
      isRecovery:   true,
      targetActor:  actor,
      attackerName: "Healing",
      sourceType:   "Tile",
      verbosity:    "silent",
    });

    const camp = await campDecisions(dmgApi, actors.filter((a) => Number(a.system?.props?.current_hp ?? 0) > 0), optsFor);

    // 1. Preview (no writes).
    const rows = [];
    for (const actor of actors) {
      const props = actor.system?.props ?? {};
      const before = Number(props.current_hp ?? 0), max = Number(props.max_hp ?? 0);
      let rec = null;
      if (before > 0) {
        try { rec = await dmgApi({ ...optsFor(actor), dryRun: true, campDecision: camp.get(actor.id) ?? null }); }
        catch (e) { console.error(TAG, `Heal preview failed for ${actor.name}:`, e); }
      }
      rows.push({ actorId: actor.id, name: actor.name, face: actor.img ?? "", ...R.describeHeal(before, max, rec) });
    }

    // 2. Show it everywhere.
    if (!cfg.silent) {
      const payload = { kind: "heal", sceneId, tokenId, sfxUrl: cfg.sfxUrl, rows, triggerUserId };
      try { game.socket.emit(SOCKET_CH, { type: MSG_TRAP_FX, payload }); } catch (e) { console.warn(TAG, "Heal FX emit failed:", e); }
      try { Fx()?.play(payload); } catch (e) { console.warn(TAG, "Heal FX failed:", e); }
    }

    // 3. Write, one member at a time; KO'd and full members are left alone.
    for (let i = 0; i < actors.length; i++) {
      if (!rows[i] || rows[i].ko || rows[i].gain <= 0) continue;
      await dmgApi({ ...optsFor(actors[i]), campDecision: camp.get(actors[i].id) ?? null })
        .catch(e => console.error(TAG, `Heal failed for ${actors[i].name}:`, e));
      if (i < actors.length - 1) await new Promise(r => setTimeout(r, 0));
    }
    console.debug(TAG, "Heal:", rows);
    return rows;
  }

  // Camp buffs on a Trap / Healing tile: every holder is asked at once, before
  // the outcome is shown. Returns actorId → decision (null = nothing changes).
  async function campDecisions(dmgApi, actors, optsFor) {
    const CB = globalThis.FUCompanion?.api?.campBuffs;
    const out = new Map();
    await Promise.all(actors.map(async (actor) => {
      let decision = null;
      const opts = { ...optsFor(actor), targetActor: actor };
      try { if (CB?.mayReact?.(actor, opts)) decision = await CB.decideField(actor, await dmgApi({ ...opts, dryRun: true })); }
      catch (e) { console.warn(TAG, `camp buff question failed for ${actor.name}:`, e); }
      out.set(actor.id, decision);
    }));
    return out;
  }

  // ── Party member resolution ────────────────────────────────────────────────
  async function resolvePartyMembers() {
    const api = window.FUCompanion?.api;
    let partyActor = null;
    if (api?.getCurrentGameDb) {
      const res = await api.getCurrentGameDb().catch(() => null);
      partyActor = res?.db ?? null;
    }
    if (!partyActor) { console.warn(TAG, "Party actor not resolved."); return []; }

    const props   = partyActor.system?.props ?? {};
    const members = [];
    for (let i = 1; i <= 4; i++) {
      const rawId = String(props[`member_id_${i}`] ?? "").trim();
      if (!rawId) continue;
      let actor = null;
      try {
        actor = /^Actor\./i.test(rawId)
          ? await fromUuid(rawId)
          : (game.actors.get(rawId) ?? await fromUuid(`Actor.${rawId}`).catch(() => null));
      } catch {}
      if (actor) members.push(actor);
    }
    return members;
  }

  // ── Target selection ───────────────────────────────────────────────────────
  function selectTargets(members, mode) {
    if (!members.length) return [];
    switch (String(mode)) {
      case "one": return [members[Math.floor(Math.random() * members.length)]];
      case "random": {
        const n       = Math.max(1, Math.ceil(Math.random() * members.length));
        const shuffled = [...members].sort(() => Math.random() - 0.5);
        return shuffled.slice(0, n);
      }
      default: return [...members];
    }
  }

  // ── Resource delta (one actor) ─────────────────────────────────────────────
  // HP and MP types route through FUCompanion.api.applyDamage (verbosity: silent —
  // tile system handles its own VFX/chat).  IP/ZP use the legacy direct-update path
  // since the API does not model those resources.
  async function applyResourceDelta(actor, cfg) {
    const rt = RESOURCE_TYPES[cfg.resourceType];
    if (!rt || !(cfg.resourceValue > 0)) return null;

    const dmgApi = globalThis.FUCompanion?.api?.applyDamage?.applyToActor;

    // ── HP damage / healing via new API ──────────────────────────────────────
    if (dmgApi && (cfg.resourceType === "damage" || cfg.resourceType === "healing")) {
      const result = await dmgApi({
        baseDamage:   cfg.resourceValue,
        elementType:  cfg.elementType,
        weaponType:   cfg.weaponType,
        valueType:    "hp",
        isRecovery:   cfg.resourceType === "healing",
        ignoreDR:     cfg.ignoreReduction,
        targetActor:  actor,
        attackerName: "Tile",
        sourceType:   "Tile",
        isHazard:     cfg.resourceType === "damage",
        verbosity:    "silent",
      });
      const max = Number(actor.system?.props?.[rt.maxProp] ?? 0);
      return { rt, previous: result.hp.from, delta: result.hp.to - result.hp.from, newValue: result.hp.to, max };
    }

    // ── MP drain / gain via new API ───────────────────────────────────────────
    if (dmgApi && (cfg.resourceType === "mp_drain" || cfg.resourceType === "mp_gain")) {
      const result = await dmgApi({
        baseDamage:   cfg.resourceValue,
        valueType:    "mp",
        isRecovery:   cfg.resourceType === "mp_gain",
        targetActor:  actor,
        attackerName: "Tile",
        sourceType:   "Tile",
        verbosity:    "silent",
      });
      const max = Number(actor.system?.props?.[rt.maxProp] ?? 0);
      return { rt, previous: result.mp.from, delta: result.mp.to - result.mp.from, newValue: result.mp.to, max };
    }

    // ── Legacy path: IP / ZP (and fallback if API unavailable) ───────────────
    const props   = actor.system?.props ?? {};
    const current = Number(props[rt.prop]    ?? 0);
    const max     = Number(props[rt.maxProp] ?? 0);
    const newVal  = Math.max(0, Math.min(max, current + rt.sign * Number(cfg.resourceValue)));
    const actual  = newVal - current;
    await actor.update({ [`system.props.${rt.prop}`]: newVal }, { render: false });
    return { rt, previous: current, delta: actual, newValue: newVal, max };
  }

  // ── Effect ref builder ─────────────────────────────────────────────────────
  // Pre-stamps dungeonTurnsRemaining into each AE's flags so the HUD counter
  // shows the correct value immediately on application — no extra setFlag
  // roundtrip needed.  AEM merges overrides.flags into the AE data before
  // createEmbeddedDocuments, so the stamp arrives in the initial DB write.
  //
  // Default duration mirrors dp-ae-lifecycle.js DEFAULT_DURATION = 3.
  // Each entry may carry its own `turns` (set per AE row in the tile config);
  // custom AEs may also declare duration.rounds. Precedence:
  //   entry.turns  →  duration.rounds (custom only)  →  DUNGEON_DEFAULT_DURATION
  //
  // Before this, registry-sourced effects were HARD-pinned to 3 turns with no
  // way to say otherwise — which is wrong for any tile whose debuff is meant to
  // outlast (or undercut) the default, e.g. Vertigo's 5-step Blind.
  const DUNGEON_DEFAULT_DURATION = 3;

  function entryTurns(entry) {
    const n = Number(entry?.turns);
    return (Number.isFinite(n) && n > 0) ? Math.floor(n) : null;
  }

  function buildEffectRefs(entries) {
    const refs = [];
    for (const entry of entries) {
      const turns = entryTurns(entry);
      if (entry.source === "registry" && entry.id) {
        refs.push({
          registryId: entry.id,
          overrides: {
            flags: { [MODULE_ID]: {
              dungeonTurnsRemaining: turns ?? DUNGEON_DEFAULT_DURATION,
              // One-shot grace: the turn an AE LANDS must not also spend one of
              // its turns. dp-ae-lifecycle ticks at TURN_END, which is after the
              // tile handler ran, so without this a 5-turn debuff was live for 4.
              dungeonTickGrace: true,
            } },
          },
        });
      } else if (entry.source === "custom" && entry.json) {
        try {
          const data = JSON.parse(entry.json);
          data.flags ??= {};
          data.flags[MODULE_ID] ??= {};
          if (turns != null) {
            data.flags[MODULE_ID].dungeonTurnsRemaining = turns;
          } else if (data.flags[MODULE_ID].dungeonTurnsRemaining == null) {
            const explicit = Number(data.duration?.rounds);
            data.flags[MODULE_ID].dungeonTurnsRemaining =
              (Number.isFinite(explicit) && explicit > 0) ? explicit : DUNGEON_DEFAULT_DURATION;
          }
          // Same one-shot grace as the registry branch above.
          if (data.flags[MODULE_ID].dungeonTickGrace == null) {
            data.flags[MODULE_ID].dungeonTickGrace = true;
          }
          refs.push(data);
        } catch {}
      }
    }
    return refs;
  }

  // The actors that still take a tile's effects (Training asks its holder).
  async function trainingTakers(actors, entries) {
    const CB = globalThis.FUCompanion?.api?.campBuffs;
    if (!CB?.trainingFilter) return actors;
    const effects = entries.map((entry) => {
      if (entry?.source === "custom" && entry.json) { try { return JSON.parse(entry.json); } catch { return null; } }
      let doc = null;
      try { doc = /ActiveEffect/.test(String(entry?.id ?? "")) ? fromUuidSync(entry.id) : null; } catch {}
      return doc ?? { name: entry?.label ?? entry?.id ?? "", statuses: [entry?.id].filter(Boolean) };
    }).filter(Boolean);
    try { return await CB.trainingFilter(actors, effects, { sourceName: "this tile" }); }
    catch (e) { console.warn(TAG, "Training question failed:", e); return actors; }
  }

  // ── Apply to a list of actors ──────────────────────────────────────────────
  // AE operations are batched: one applyEffects / removeEffects call for ALL
  // actors instead of N separate calls. This cuts AEM event emissions (and
  // associated socket traffic) from N×2 down to 2, preventing socket floods
  // when all 4 party members are targeted simultaneously.
  //
  // Resource changes remain per-actor because each is an independent HP/MP/IP
  // operation on a different actor; there is no batch API for those.
  async function applyToActors(actors, cfg) {
    const rowMap = new Map(actors.map(a => [
      a.uuid, { actorName: a.name, resource: null, ae: [], aeRemoved: [] }
    ]));

    if (cfg.useResourceChange) {
      // Each actor.update triggers a full CSB prepareData recompute (~300-600ms,
      // synchronous, scales with item count — it re-prepares the actor AND every
      // embedded item). On a targetMode:"all" tile that is 4 back-to-back blocking
      // recomputes; under real multiplayer load the resulting memory spike was the
      // likely OOM/host-reboot trigger (see project_scorched_tile_lag_rootcause).
      // Yield a macrotask BETWEEN members so the browser can paint and GC can run
      // between recomputes, smoothing the freeze and lowering peak memory. This is
      // tile-path-only; the shared applyToActor (used by combat reactions / Battle
      // Director's own engine does NOT touch it) is left untouched.
      for (let i = 0; i < actors.length; i++) {
        const actor = actors[i];
        const row   = rowMap.get(actor.uuid);
        row.resource = await applyResourceDelta(actor, cfg).catch(e => {
          console.error(TAG, `resource delta failed for ${actor.name}:`, e); return null;
        });
        if (i < actors.length - 1) await new Promise(r => setTimeout(r, 0));
      }
    }

    const aeApi = window.FUCompanion?.api?.activeEffectManager;

    if (cfg.useActiveEffect && cfg.activeEffects?.length) {
      const effectRefs = buildEffectRefs(cfg.activeEffects);
      // Training (camp buff): whoever blocks this tile takes none of its effects.
      const takers = await trainingTakers(actors, cfg.activeEffects);
      if (effectRefs.length && takers.length) {
        if (!aeApi?.applyEffects) {
          console.warn(TAG, "AEM applyEffects not available.");
        } else {
          try {
            const report = await aeApi.applyEffects({
              actorUuids: takers.map(a => a.uuid).filter(Boolean),
              effects: effectRefs,
              silent: true,
            });
            for (const r of report?.results ?? []) {
              const row = rowMap.get(r.actor?.uuid);
              if (row) row.ae.push({ label: r.effect?.name ?? "Effect", ok: r.ok === true });
            }
            // Re-landing a tile debuff RESETS its duration. AEM leaves an existing
            // same-named effect alone, so without this a party that steps back onto
            // a hazard keeps the old, already-counted-down timer while the tile's own
            // state refreshes to full — live test: Vertigo refreshed to 5 while its
            // Blind carried on down to 3. Re-stamp the intended duration, and the
            // landing-turn grace with it, so the AE and the tile agree.
            for (const actor of takers) {
              const updates = [];
              for (const entry of cfg.activeEffects) {
                const want = String(entry?.label ?? "").trim().toLowerCase();
                if (!want) continue;
                const turns = entryTurns(entry) ?? DUNGEON_DEFAULT_DURATION;
                for (const eff of actor.effects ?? []) {
                  if (String(eff.name ?? "").trim().toLowerCase() !== want) continue;
                  updates.push({
                    _id: eff.id,
                    [`flags.${MODULE_ID}.dungeonTurnsRemaining`]: turns,
                    [`flags.${MODULE_ID}.dungeonTickGrace`]: true,
                  });
                }
              }
              if (updates.length) {
                await actor.updateEmbeddedDocuments("ActiveEffect", updates, { render: false })
                  .catch(e => console.warn(TAG, `duration re-stamp failed for ${actor.name}:`, e));
              }
            }
          } catch (e) {
            console.error(TAG, "AE batch apply failed:", e);
            for (const row of rowMap.values())
              row.ae = cfg.activeEffects.map(e => ({ label: e.label ?? "Effect", ok: false }));
          }
        }
      }
    }

    if (cfg.useRemoveEffect && cfg.removeEffects?.length) {
      const effectRefs = buildEffectRefs(cfg.removeEffects);
      if (effectRefs.length) {
        if (!aeApi?.removeEffects) {
          console.warn(TAG, "AEM removeEffects not available.");
        } else {
          try {
            const report = await aeApi.removeEffects({
              actorUuids: actors.map(a => a.uuid).filter(Boolean),
              effects: effectRefs,
              silent: true,
            });
            for (const r of report?.results ?? []) {
              const row = rowMap.get(r.actor?.uuid);
              if (row) {
                const ok = r.ok === true && r.status !== "failed";
                row.aeRemoved = cfg.removeEffects.map(e => ({ label: e.label ?? "Effect", ok }));
              }
            }
          } catch (e) {
            console.error(TAG, "AE batch remove failed:", e);
            for (const row of rowMap.values())
              row.aeRemoved = cfg.removeEffects.map(e => ({ label: e.label ?? "Effect", ok: false }));
          }
        }
      }
    }

    return actors.map(a => rowMap.get(a.uuid));
  }

  // ── Chat card ──────────────────────────────────────────────────────────────
  async function createChatCard(results, cfg, tileLabel) {
    const lines = results.map(({ actorName, resource, ae, aeRemoved }) => {
      const parts = [];
      if (resource) {
        const { rt, delta, newValue, max } = resource;
        if (delta === 0) {
          parts.push(`${rt.label} unchanged (already at limit)`);
        } else if (delta > 0) {
          parts.push(`${rt.gainVerb ?? "gains"} <b>${Math.abs(delta)} ${rt.label}</b> <span style="opacity:.65">(${newValue}/${max})</span>`);
        } else {
          parts.push(`${rt.lossVerb ?? "loses"} <b>${Math.abs(delta)} ${rt.label}</b> <span style="opacity:.65">(${newValue}/${max})</span>`);
        }
      }
      for (const { label, ok } of ae) {
        parts.push(ok ? `afflicted by <b>${label}</b>` : `could not apply <b>${label}</b>`);
      }
      for (const { label, ok } of (aeRemoved ?? [])) {
        parts.push(ok ? `lost <b>${label}</b>` : `could not remove <b>${label}</b>`);
      }
      if (!parts.length) parts.push("is unaffected");
      return `<li style="margin-bottom:3px"><b>${actorName}</b> ${parts.join("; ")}.</li>`;
    });

    const header = tileLabel
      ? `<div style="font-weight:bold;font-size:1.05rem;border-bottom:1px solid rgba(255,255,255,0.2);margin-bottom:6px;padding-bottom:4px;">${tileLabel}</div>`
      : "";

    await ChatMessage.create({
      speaker: { alias: "Tile Event" },
      content: `<div style="padding:6px 10px;">${header}<ul style="margin:0;padding-left:16px;">${lines.join("")}</ul></div>`,
    }).catch(e => console.warn(TAG, "ChatMessage.create failed:", e));
  }

  // ── VFX ───────────────────────────────────────────────────────────────────
  function playVfx(cfg, tokenDoc) {
    if (cfg.vfxType === "file" && cfg.vfxFile) {
      if (game.modules.get("sequencer")?.active) {
        try { new Sequence().effect().file(cfg.vfxFile).atLocation(tokenDoc).play(); return; }
        catch {}
      }
      const tokenObj = canvas.tokens.get(tokenDoc?.id);
      if (!tokenObj) return;
      PIXI.Assets.load(cfg.vfxFile).then(texture => {
        const gSize  = canvas.grid.size ?? 100;
        const w      = Number(tokenDoc?.width  ?? 1) * gSize;
        const h      = Number(tokenDoc?.height ?? 1) * gSize;
        const sprite = new PIXI.Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.x      = Number(tokenDoc.x) + w / 2;
        sprite.y      = Number(tokenDoc.y) + h / 2;
        sprite.width  = w; sprite.height = h;
        sprite.zIndex = 999998; sprite.alpha = 0;
        canvas.stage.addChild(sprite);
        canvas.stage.sortChildren?.();
        const start = performance.now(), DUR = 1500;
        const tick  = () => {
          const t = (performance.now() - start) / DUR;
          sprite.alpha = t < 0.15 ? t / 0.15 : t > 0.8 ? Math.max(0, 1 - (t - 0.8) / 0.2) : 1;
          if (t >= 1) {
            canvas.app.ticker.remove(tick);
            canvas.stage.removeChild(sprite);
            sprite.destroy({ texture: false });
          }
        };
        canvas.app.ticker.add(tick);
      }).catch(() => {});
    }

    if (cfg.vfxType === "screenflash") {
      const el = document.createElement("div");
      el.style.cssText = `position:fixed;inset:0;z-index:99999;pointer-events:none;`
        + `background:${cfg.vfxFlashTint ?? "#ff0000"};opacity:${Number(cfg.vfxFlashAlpha ?? 0.5)};`
        + `transition:opacity 600ms ease-out;`;
      document.body.appendChild(el);
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = "0"; }));
      setTimeout(() => el.remove(), 700);
    }
  }

  // ── SFX ───────────────────────────────────────────────────────────────────
  function playSfx(cfg) {
    if (!cfg.sfxUrl) return;
    try {
      if (game.modules.get("sequencer")?.active) new Sequence().sound(cfg.sfxUrl).play();
      else AudioHelper.play({ src: cfg.sfxUrl, volume: 0.8, autoplay: true });
    } catch (e) { console.warn(TAG, "SFX error:", e); }
  }

  // ── Broadcast VFX/SFX to all other clients ────────────────────────────────
  // Only send VFX-relevant fields — not the full cfg (which embeds AE JSON blobs).
  function broadcastVfx(cfg, tokenDoc, sceneId) {
    if (cfg.silent) return;
    if (cfg.vfxType === "none" && !cfg.sfxUrl) return;
    const vfx = {
      silent:       cfg.silent,
      vfxType:      cfg.vfxType,
      vfxFile:      cfg.vfxFile,
      vfxFlashTint: cfg.vfxFlashTint,
      vfxFlashAlpha: cfg.vfxFlashAlpha,
      sfxUrl:       cfg.sfxUrl,
    };
    game.socket.emit(SOCKET_CH, {
      type: MSG_VFX,
      payload: { vfx, tokenId: tokenDoc?.id ?? null, sceneId: sceneId ?? null },
    });
  }

  // ── Socket handler (all clients) ───────────────────────────────────────────
  const SOCKET_GUARD = "__ONI_DP_EFFECT_ENGINE_SOCKET__";

  function setupSocket() {
    if (window[SOCKET_GUARD]) return;
    window[SOCKET_GUARD] = true;

    game.socket.on(SOCKET_CH, async (msg) => {
      // ── GM: apply resource/AE changes, create chat card, re-broadcast VFX ──
      if (msg?.type === MSG_APPLY && game.user?.isGM) {
        // Multi-GM dedupe: both GMs receive this. Gate to the primary GM so the
        // resource/AE mutation + chat card don't apply twice. (VFX below still
        // plays on every client.)
        if (DP.isPrimaryGM && !DP.isPrimaryGM()) return;
        // Ordered against the AE-lifecycle tick and the Vertigo writes: without
        // this the tick could run BEFORE this apply and the landing-turn grace
        // would survive into the next turn (see DP.gmSerialize).
        await (DP.gmSerialize ?? (fn => fn()))(async () => {
        try {
          const { actorUuids, cfg, tileLabel, tokenId, sceneId, trap, heal, triggerUserId } = msg.payload ?? {};
          const actors = [];
          for (const uuid of (actorUuids ?? [])) {
            const a = await fromUuid(uuid).catch(() => null);
            if (a) actors.push(a);
          }
          if (!actors.length) { console.warn(TAG, "GM: no actors resolved."); return; }

          if (trap) {
            await runTrapGM(actors, cfg, { tokenId, sceneId, triggerUserId });
            return;
          }
          if (heal) {
            await runHealGM(actors, cfg, { tokenId, sceneId, triggerUserId });
            return;
          }

          const results = await applyToActors(actors, cfg);
          if (!cfg.silent) await createChatCard(results, cfg, tileLabel);

          // Broadcast VFX so the triggering player (and any spectators) all see it.
          // The player who emitted MSG_APPLY already played VFX locally, but other
          // clients haven't — this covers everyone else.
          broadcastVfx(cfg, { id: tokenId }, sceneId);
        } catch (e) {
          console.error(TAG, "MSG_APPLY handler failed:", e);
        }
        });
        return;
      }

      // ── All clients: a trap's outcome (numbers, HUD pulse, hurt pose) ──────
      if (msg?.type === MSG_TRAP_FX) {
        try { Fx()?.play(msg.payload ?? {}); } catch (e) { console.warn(TAG, "Trap FX failed:", e); }
        return;
      }

      // ── All clients: play VFX/SFX ──────────────────────────────────────────
      if (msg?.type === MSG_VFX) {
        const { vfx, tokenId, sceneId } = msg.payload ?? {};
        if (sceneId && canvas.scene?.id !== sceneId) return;
        const tokenDoc = canvas.tokens.get(tokenId)?.document ?? { id: tokenId };
        if (!vfx?.silent) { playVfx(vfx, tokenDoc); playSfx(vfx); }
      }
    });

    console.debug(TAG, "Socket listeners installed.");
  }

  // ── Main run() ─────────────────────────────────────────────────────────────
  async function run(cfg, tileDoc, tokenDoc, scene, ctx = {}) {
    if (!cfg.enabled) return;
    if (!cfg.useResourceChange && !cfg.useActiveEffect && !cfg.useRemoveEffect
        && cfg.vfxType === "none" && !cfg.sfxUrl) return;

    const allMembers = await resolvePartyMembers();
    const targets    = selectTargets(allMembers, cfg.targetMode);
    const tileLabel  = tileDoc?.name ?? "Tile Event";
    const sceneId    = scene?.id ?? canvas.scene?.id ?? null;

    // Trap tile: the hit plays here at once (sound + hurt pose); the numbers
    // and HUD pulse follow from the GM's preview. Its own AE rows, if any,
    // still apply through the plain path below.
    if (isTrap(cfg, ctx)) {
      const tokenId = tokenDoc?.id ?? null;
      if (!cfg.silent) {
        try { Fx()?.impact({ tokenId, sfxUrl: cfg.sfxUrl }); } catch (e) { console.warn(TAG, "Trap impact failed:", e); }
      }
      if (!targets.length) { console.warn(TAG, "Trap: no party members resolved."); return; }
      if (game.user?.isGM) {
        await runTrapGM(targets, cfg, { tokenId, sceneId, triggerUserId: game.user.id });
      } else {
        game.socket.emit(SOCKET_CH, {
          type: MSG_APPLY,
          payload: { actorUuids: targets.map(a => a.uuid).filter(Boolean), cfg, tileLabel, tokenId, sceneId, trap: true, triggerUserId: game.user?.id ?? null },
        });
      }
      if (cfg.useActiveEffect || cfg.useRemoveEffect) {
        return run({ ...cfg, useResourceChange: false, vfxType: "none", sfxUrl: "" }, tileDoc, tokenDoc, scene);
      }
      return;
    }

    // Healing tile: heal sound + clip here at once; numbers and HUD fill follow
    // from the GM's preview. Its own AE rows, if any, use the plain path.
    if (isHeal(cfg, ctx)) {
      const tokenId = tokenDoc?.id ?? null;
      if (!cfg.silent) {
        try { Fx()?.impact({ kind: "heal", tokenId, sfxUrl: cfg.sfxUrl }); } catch (e) { console.warn(TAG, "Heal impact failed:", e); }
      }
      if (!targets.length) { console.warn(TAG, "Heal: no party members resolved."); return; }
      if (game.user?.isGM) {
        await runHealGM(targets, cfg, { tokenId, sceneId, triggerUserId: game.user.id });
      } else {
        game.socket.emit(SOCKET_CH, {
          type: MSG_APPLY,
          payload: { actorUuids: targets.map(a => a.uuid).filter(Boolean), cfg, tileLabel, tokenId, sceneId, heal: true, triggerUserId: game.user?.id ?? null },
        });
      }
      if (cfg.useActiveEffect || cfg.useRemoveEffect) {
        return run({ ...cfg, useResourceChange: false, vfxType: "none", sfxUrl: "" }, tileDoc, tokenDoc, scene);
      }
      return;
    }

    // VFX/SFX plays locally on the triggering client immediately.
    if (!cfg.silent) { playVfx(cfg, tokenDoc); playSfx(cfg); }

    if (!cfg.useResourceChange && !cfg.useActiveEffect && !cfg.useRemoveEffect) return;

    if (!targets.length) {
      console.warn(TAG, "No party members resolved; skipping resource/AE application.");
      return;
    }

    if (game.user?.isGM) {
      const results = await applyToActors(targets, cfg);
      if (!cfg.silent) {
        await createChatCard(results, cfg, tileLabel);
        // Broadcast VFX so non-triggering clients also see it.
        broadcastVfx(cfg, tokenDoc, sceneId);
      }
    } else {
      // Player → fire-and-forget to GM.  GM will broadcast VFX back to all
      // OTHER clients after applying (triggering player already played above).
      game.socket.emit(SOCKET_CH, {
        type: MSG_APPLY,
        payload: {
          actorUuids: targets.map(a => a.uuid).filter(Boolean),
          cfg,
          tileLabel,
          tokenId: tokenDoc?.id ?? null,
          sceneId,
        },
      });
    }
  }

  // ── Patch TileEventRegistry.dispatch ──────────────────────────────────────
  function patchDispatch() {
    const reg = DP.TileEventRegistry;
    if (!reg?.dispatch) { console.warn(TAG, "TileEventRegistry.dispatch not found."); return; }
    const _orig = reg.dispatch.bind(reg);
    // Forward the dispatch context (the confirm panel's choices, e.g. the
    // Skeletal Key decision). Dropping it here silently turned every "Use Key"
    // press back into the loot flow's fallback prompt.
    reg.dispatch = async function (typeKey, tileDoc, tokenDoc, scene, context = {}) {
      const result = await _orig(typeKey, tileDoc, tokenDoc, scene, context);
      const cfg    = readConfig(tileDoc);
      if (cfg.enabled) {
        await run(cfg, tileDoc, tokenDoc, scene, { typeKey })
          .catch(e => console.error(TAG, "post-dispatch run() error:", e));
      }
      return result;
    };
    console.debug(TAG, "TileEventRegistry.dispatch patched.");
  }

  // ── Trap from a macro (older tiles that run the "Trap Damage" macro via
  // Monk's Active Tiles instead of an effectConfig) ──────────────────────────
  async function runTrap({ sfxUrl = "", tier = "minor", tokenId = null } = {}) {
    const st = globalThis.__ONI_DUNGEON_PATHING__?.state;
    const id = tokenId ?? st?.partyToken?.id ?? st?.partyTokenId ?? null;
    const tokenDoc = (id ? canvas.tokens?.get(id)?.document : null) ?? { id };
    const cfg = {
      enabled: true, useResourceChange: true, resourceType: "damage", resourceValue: 0,
      elementType: "physical", weaponType: "none_ef", ignoreReduction: false,
      useActiveEffect: false, activeEffects: [], useRemoveEffect: false, removeEffects: [],
      targetMode: "all", silent: false, vfxType: "none", vfxFile: "", sfxUrl, trapTier: tier,
    };
    return run(cfg, null, tokenDoc, canvas.scene, { typeKey: "trap" });
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  DP.TileEffectEngine = { run, runTrap, readConfig, resolvePartyMembers, selectTargets, RESOURCE_TYPES };

  Hooks.once("ready", () => {
    setupSocket();
    patchDispatch();
    console.debug(TAG, "Tile Effect Engine ready.");
  });
})();
