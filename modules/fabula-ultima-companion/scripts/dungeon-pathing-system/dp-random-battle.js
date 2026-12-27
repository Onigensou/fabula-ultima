// ============================================================================
// Dungeon Pathing — Random Battle Resolver (GM-side)
// ----------------------------------------------------------------------------
// Turns a Random Battle tile landing into an actual battle, end to end:
//
//   roll encounter chance → roll engagement → pick the group (novelty-biased)
//   → GM override window → build a Battle Director payload → launch
//
// Everything here runs on ONE GM client. The tile handler
// (tile-events/tile-event-random-battle.js) is a thin request that routes into
// `run()` via DP.Socket, because:
//   - the rolls decide real combat and must be authoritative, not per-client
//     (they used to be plain Math.random() on whichever client walked the turn);
//   - FUCompanion.api.experimental.battleDirector.start() is GM-only.
//
// socketlib's executeAsGM auto-routes to a single GM, and the GM-direct path in
// DP.Socket runs locally — so exactly one client resolves, either way. No
// primary-GM gate is needed here (unlike the raw game.socket channel, which
// broadcasts to every GM).
//
// See docs/dungeon-random-encounter-design.md.
// ============================================================================
(() => {
  const DP  = globalThis.DungeonPathing ??= {};
  const TAG = "[DungeonPathing][RandomBattle]";
  const MOD = DP.MODULE_ID ?? "fabula-ultima-companion";

  // "Customize Next Battle" — GM-only sticky toggle: when ON, the next random
  // battle skips the auto-launch and hands the GM the standard Battle Prompt
  // instead. Cleared once it fires. The stored key predates the rename (the
  // toggle used to be called "curate next encounter") and is kept so the world
  // setting is not orphaned.
  const CUSTOMIZE_SETTING = "dpCurateNextEncounter";
  const CUSTOMIZE_TOOL_ID = "customize-next-battle";

  const BATTLE_INIT_MACRO = "BattleInit — BattleInit Manager";

  // No encounter sound and no "Nothing appears…" card (removed 2026-11-04, host
  // decision): the players must not learn the outcome before the GM has had the
  // override window. The screen shatter is the only sign that a battle started;
  // a miss is hidden behind the tile handler's silent hold, then the next turn
  // simply begins.

  // How long the GM gets to intercept, in ms. Deliberately short. The tile
  // handler's silent miss hold (DP.UI.RANDOM_BATTLE_HOLD) is sized against it.
  const OVERRIDE_WINDOW_MS = 2500;

  const log  = (...a) => console.debug(TAG, ...a);
  const warn = (...a) => console.warn(TAG, ...a);

  // ── Settings ───────────────────────────────────────────────────────────────
  Hooks.once("init", () => {
    try {
      game.settings.register(MOD, CUSTOMIZE_SETTING, {
        scope: "world", config: false, default: false, type: Boolean,
        // Fires on every client, so the dev-tools button stays truthful when
        // run() consumes the one-shot and when the other GM flips it.
        onChange: () => { registerCustomizeDevTool(); },
      });
    } catch (e) { warn("settings.register failed", e); }
  });

  function getCustomizeNext() {
    try { return !!game.settings.get(MOD, CUSTOMIZE_SETTING); } catch { return false; }
  }
  async function setCustomizeNext(on) {
    try { await game.settings.set(MOD, CUSTOMIZE_SETTING, !!on); } catch (e) { warn("settings.set failed", e); }
  }

  // ── Dev-tools toggle button ────────────────────────────────────────────────
  // GM-only, so it lives in the Developer Tools speed-dial (beside the AI
  // Autopilot toggle) rather than the player-facing dungeon command dock. The
  // icon + label reflect the live state; re-registering refreshes them.
  //
  // ABSOLUTE specifier: this is a classic (non-module) script, so a relative
  // import() would resolve against the PAGE url, not against this file.
  async function registerCustomizeDevTool() {
    if (!game.user?.isGM) return;
    try {
      const { registerDevTool } = await import(
        `/modules/${MOD}/scripts/battle-director/dev-tools-menu.js`
      );
      const on = getCustomizeNext();
      registerDevTool({
        id: CUSTOMIZE_TOOL_ID,
        icon: on ? "📝" : "🎲",
        active: on,
        label: on
          ? "Customize Next Battle: ON — the next random battle opens the Battle Prompt instead of auto-launching (click to cancel)"
          : "Customize Next Battle: OFF — random battles launch automatically (click to arm)",
        onClick: async () => {
          const next = !getCustomizeNext();
          await setCustomizeNext(next);
          ui.notifications?.info?.(`Customize Next Battle ${next
            ? "ON — the next random battle will open the Battle Prompt."
            : "OFF — random battles will launch automatically."}`);
        },
      });
    } catch (e) { warn("could not register in the dev-tools menu", e); }
  }

  Hooks.once("ready", () => { registerCustomizeDevTool(); });

  // ── Weighted pick (borrowed from ActionReader) ─────────────────────────────
  // AR is an ES module and this file is a classic script, so it is pulled in
  // once via dynamic import and cached. If the import ever fails we fall back to
  // an equivalent local sweep rather than losing the bias silently.
  let _arPromise = null;
  function getAR() {
    if (!_arPromise) {
      _arPromise = import(`/modules/${MOD}/scripts/action-reader/actionReader-core.js`)
        .then(m => m.ActionReaderCore)
        .catch(e => { warn("ActionReaderCore import failed — using local weighted pick", e); return null; });
    }
    return _arPromise;
  }

  function localWeightedPick(entries, weightGetter) {
    const prepared = (entries ?? [])
      .map(entry => ({ entry, weight: Math.max(0, Number(weightGetter(entry)) || 0) }))
      .filter(x => x.weight > 0);
    if (!prepared.length) return null;
    let roll = Math.random() * prepared.reduce((s, x) => s + x.weight, 0);
    for (const part of prepared) { roll -= part.weight; if (roll < 0) return part.entry; }
    return prepared.at(-1)?.entry ?? null;
  }

  async function weightedPick(entries, weightGetter) {
    const AR = await getAR();
    return AR?.weightedPick
      ? AR.weightedPick(entries, weightGetter)
      : localWeightedPick(entries, weightGetter);
  }

  // ── Current Game DB (encounter rates live on its props) ────────────────────
  // Lifted from the old tile handler. A same-named canvas token overrides the
  // world actor so a per-session token copy can carry its own rates.
  async function resolveDb() {
    const CURRENT_GAME_UUID = "Actor.DMpK5Bi119jIrCFZ";

    const api = window.FUCompanion?.api;
    if (api?.getCurrentGameDb) {
      try {
        const res = await api.getCurrentGameDb();
        if (res?.db) return { dbSource: res.db, dbWriteTarget: res.db };
      } catch { /* fall through to the legacy lookup */ }
    }

    const cg = await fromUuid(CURRENT_GAME_UUID).catch(() => null);
    if (!cg) {
      ui.notifications?.error?.("Random Battle | 'Current Game' sheet not found.");
      return {};
    }
    const raw = foundry.utils.getProperty(cg, "system.props.game_id")?.trim();
    if (!raw) {
      ui.notifications?.error?.("Random Battle | Set the Current Game Database ID on the 'Current Game' sheet.");
      return {};
    }

    let dbActor = null;
    if (/^\s*Actor\./i.test(raw)) {
      dbActor = await fromUuid(raw).catch(() => null);
    } else {
      dbActor = game.actors?.get(raw) ?? await fromUuid(`Actor.${raw}`).catch(() => null);
    }
    if (!dbActor) {
      ui.notifications?.error?.(`Random Battle | Database actor not found: ${raw}`);
      return {};
    }

    const dbToken  = canvas.tokens?.placeables.find(t => t.name === dbActor.name);
    const dbSource = dbToken?.actor ?? dbActor;
    return { dbSource, dbWriteTarget: dbSource };
  }

  const toPct = (v, dflt = 0) => {
    const n = parseFloat(v);
    if (isNaN(n)) return dflt;
    return n > 1 ? Math.min(n, 100) : n * 100;
  };

  async function readRates() {
    const { dbSource, dbWriteTarget } = await resolveDb();
    if (!dbSource) return null;
    const props = dbSource.system?.props ?? {};
    return {
      writeTarget: dbWriteTarget,
      encounter: toPct(props.random_battle_percentage, 0),
      ambush:    toPct(props.ambush_percentage, 0),
      advantage: toPct(props.advantage_percentage, 0),
      normal:    toPct(props.normal_percentage, 100),
      minimum:   toPct(props.minimum_encounter_percentage, 5),
    };
  }

  // ── Pity scaling ───────────────────────────────────────────────────────────
  // Miss → the rate climbs 20–30 points. Hit → it halves, floored at the
  // configured minimum. Kept exactly as the tile handler had it.
  function nextRate(rates, appear) {
    return appear
      ? Math.max(rates.minimum, Math.round(rates.encounter * 0.5))
      : Math.min(100, rates.encounter + 20 + Math.random() * 10);
  }

  /**
   * Write the new encounter rate back to the DB actor.
   *
   * `defer` exists for the MISS path: the player's dungeon turn is still in
   * flight on their client, and a document update mid-turn contends with the
   * turn's own socket traffic. We wait for the graph rebuild that ends the turn,
   * with a 30s fallback in case the party leaves the dungeon and it never fires.
   * On the HIT path there is nothing to defer past — the scene is about to be
   * torn down — so the write is awaited immediately.
   */
  function applyRateUpdate(rates, appear, { defer } = { defer: true }) {
    const target = rates.writeTarget;
    const newPct = nextRate(rates, appear);
    if (!target || Math.round(newPct) === Math.round(rates.encounter)) return Promise.resolve();

    const patch = { "system.props.random_battle_percentage": String(Math.round(newPct)) };
    log(appear ? "Encounter!" : "No encounter", `${rates.encounter}% → ${Math.round(newPct)}%`);

    const write = () => target.update(patch, { render: false })
      .catch(e => warn("encounter % update failed:", e));

    if (!defer) return write();

    let done = false;
    const apply = () => {
      if (done) return;
      if (globalThis.__ONI_DUNGEON_PATHING__?.state?.busy) {
        Hooks.once(DP.HOOKS.GRAPH_REBUILT, () => setTimeout(apply, 0));
        return;
      }
      done = true;
      write();
    };
    Hooks.once(DP.HOOKS.GRAPH_REBUILT, () => setTimeout(apply, 0));
    setTimeout(() => { if (!done) apply(); }, 30_000);
    return Promise.resolve();
  }

  // ── Encounter selection ────────────────────────────────────────────────────

  async function resolveTable(ref) {
    const s = String(ref ?? "").trim();
    if (!s) return null;
    const direct = game.tables?.get?.(s);
    if (direct) return direct;
    const doc = await fromUuid(s).catch(() => null);
    return doc?.documentName === "RollTable" ? doc : null;
  }

  // tileDoc: the tile that triggered the encounter — a Fabula Area painted
  // under it overrides the scene's tables / battle map / BGM (dp-regions.js).
  function readDungeonCfg(scene, tileDoc = null) {
    try { return window.oni?.FabulaConfig?.readDungeon?.(scene, tileDoc ? { tile: tileDoc } : null) ?? {}; }
    catch (e) { warn("readDungeon failed", e); return {}; }
  }

  function rowText(result) {
    return String(result?.text ?? result?.name ?? "").trim();
  }

  /** Authored odds: a row spanning 3 numbers stays 3× as likely as a 1-wide row. */
  function baseWeight(result) {
    const a = Number(result?.range?.[0]);
    const b = Number(result?.range?.[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
    return Math.max(1, b - a + 1);
  }

  /**
   * Highest number the table's formula can roll, or null if it cannot be read.
   *
   * Asks Foundry rather than guessing, so this stays in parity with what
   * `table.roll()` would actually accept — any formula Roll understands works,
   * not just the house `1dN`. The regex is a fallback for environments without
   * Roll (the offline harness in tools/), and covers the house style exactly.
   */
  function formulaMax(table) {
    const f = String(table?.formula ?? "").trim();
    if (!f) return null;
    try {
      const r = new Roll(f);
      if (typeof r.evaluateSync === "function") {
        const total = Number(r.evaluateSync({ maximize: true })?.total);
        if (Number.isFinite(total)) return total;
      }
    } catch { /* fall through to the regex */ }
    const m = /^(\d*)\s*d\s*(\d+)$/i.exec(f);
    return m ? Number(m[1] || 1) * Number(m[2]) : null;
  }

  /**
   * Rows the table's own formula can actually reach.
   *
   * ⚠ LOAD-BEARING. Reading `table.results` directly is what lets us weight the
   * draw, but it also bypasses the die — and a row parked ABOVE the die maximum
   * is the house idiom for "list this monster in the bestiary but never roll
   * it". `Ancient Temple - Enemies` is `1d8` with ⭐️ Geist at row 9 for exactly
   * that reason. Without this filter a random encounter could spawn a boss.
   *
   * A formula neither Roll nor the regex can read means Foundry could not roll
   * this table either, so it is treated as unusable rather than as "no ceiling".
   * The caller then falls back to the Enemies table, and failing that to a
   * graceful miss — never to an unbounded draw.
   */
  function rollableRows(table) {
    const rows = [...(table?.results ?? [])].filter(r => rowText(r));
    if (!rows.length) return rows;

    const max = formulaMax(table);
    if (max === null) {
      warn(`table "${table?.name}" has an unreadable formula (${JSON.stringify(table?.formula)}) — skipping it; Foundry could not roll it either`);
      return [];
    }

    const keep = rows.filter(r => Number(r?.range?.[0]) <= max);
    const dropped = rows.length - keep.length;
    if (dropped) log(`table "${table?.name}": ${dropped} row(s) above the ${max} maximum excluded (deliberately unrollable)`);
    return keep;
  }

  /**
   * "Has the party ever fought this monster?"
   *
   * The Monster Encyclopedia creates a placeholder page the moment a monster is
   * first spawned into a battle (ensurePlaceholderPagesForTokens, called from
   * the Director's init). So "no page" is exactly "never encountered" — there is
   * no separate seen-list to maintain.
   *
   * Fails CLOSED (treats everything as seen) if the encyclopedia is unavailable,
   * so a missing API degrades to an unbiased draw rather than an all-novel one.
   */
  function isUnseen(actor) {
    const enc = globalThis.FUCompanion?.api?.encyclopedia;
    if (!enc?.getPageForActor || !actor?.uuid) return false;
    try { return !enc.getPageForActor(actor.uuid); }
    catch (e) { warn("getPageForActor threw", e); return false; }
  }

  function readNoveltyBias(scene) {
    const raw = readDungeonCfg(scene)?.encounterNoveltyBias;
    if (raw === undefined || raw === null || String(raw).trim() === "") return 1;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  }

  /** Resolve one Encounter-row slot name to an Actor, honouring the `Random` keyword. */
  async function resolveSlot(slot, enemiesTable) {
    if (String(slot).trim().toLowerCase() === "random") {
      if (!enemiesTable) { warn(`slot "Random" but the dungeon has no Enemies table`); return null; }
      const draw = await enemiesTable.draw({ displayChat: false }).catch(() => null);
      const sub  = rowText(draw?.results?.[0]);
      const a    = sub ? game.actors?.getName?.(sub) : null;
      if (!a) warn(`"Random" slot drew "${sub}" — no such actor`);
      return a ?? null;
    }
    const a = game.actors?.getName?.(slot);
    // Encounter rows are plain text with no referential integrity — a renamed or
    // deleted monster breaks them silently, so say so loudly here.
    if (!a) warn(`encounter slot "${slot}" — no such actor (renamed or deleted?)`);
    return a ?? null;
  }

  /**
   * Pick an encounter group, biased toward monsters the party has not met.
   *
   * We read the table's rows directly rather than calling table.roll(), so our
   * novelty weight can be layered ON TOP of the author's own range widths
   * instead of replacing them. Once every monster has been seen, every
   * multiplier collapses to 1 and this is exactly the authored table.
   *
   * @returns {Promise<Array<{actorUuid, name, quantity}>>}
   */
  async function pickEncounter(scene, tileDoc = null) {
    const cfg          = readDungeonCfg(scene, tileDoc);
    const bias         = readNoveltyBias(scene);
    const encTable     = await resolveTable(cfg.encounterTable);
    const enemiesTable = await resolveTable(cfg.enemiesTable);

    const encRows = rollableRows(encTable);
    if (encRows.length) {
      // Pre-resolve every row once so novelty can be counted per row.
      const scored = [];
      for (const r of encRows) {
        const slots  = rowText(r).split(",").map(s => s.trim()).filter(Boolean);
        const actors = [];
        for (const s of slots) {
          // `Random` slots are resolved at spawn time, not here — a row is not
          // more novel just because it contains a wildcard.
          if (String(s).toLowerCase() === "random") continue;
          const a = game.actors?.getName?.(s);
          if (a) actors.push(a);
        }
        const unseen = new Set(actors.filter(isUnseen).map(a => a.id)).size;
        scored.push({ result: r, slots, weight: baseWeight(r) * (1 + bias * unseen), unseen });
      }

      const chosen = await weightedPick(scored, e => e.weight);
      if (chosen) {
        log(`encounter row "${rowText(chosen.result)}" (weight ${chosen.weight.toFixed(2)}, ${chosen.unseen} unseen, bias ${bias})`);
        const picks = [];
        for (const slot of chosen.slots) {
          const actor = await resolveSlot(slot, enemiesTable);
          if (actor) picks.push({ actorUuid: actor.uuid, name: actor.name, quantity: 1, isNew: isUnseen(actor) });
        }
        if (picks.length) return picks;
        warn("chosen encounter row resolved to zero actors — falling back to the Enemies table");
      }
    }

    // Fallback: no Encounter table, no rows, or every row unresolvable.
    // Mirrors the Director's own "random" branch — 3-5 draws from the bestiary.
    const eneRows = rollableRows(enemiesTable);
    if (!eneRows.length) return [];

    const scoredEnemies = eneRows.map(r => {
      const actor = game.actors?.getName?.(rowText(r));
      return { result: r, actor, weight: baseWeight(r) * (1 + bias * (actor && isUnseen(actor) ? 1 : 0)) };
    }).filter(e => e.actor);

    const count = 3 + Math.floor(Math.random() * 3);
    const picks = [];
    for (let i = 0; i < count; i++) {
      const e = await weightedPick(scoredEnemies, x => x.weight);
      if (e?.actor) picks.push({ actorUuid: e.actor.uuid, name: e.actor.name, quantity: 1, isNew: isUnseen(e.actor) });
    }
    if (picks.length) log(`fallback draw from the Enemies table: ${picks.map(p => p.name).join(", ")}`);
    return picks;
  }

  // ── Fixed battle (per tile) ────────────────────────────────────────────────
  // A Random Battle tile can carry its own enemy group (Tile Config → Battle).
  // Then the fight always happens with exactly that group — no pity roll, no
  // Encounter table — like a placed enemy in a JRPG dungeon. Slots use the
  // Encounter-row syntax, so `Random` still draws from the Enemies table.
  const ENGAGEMENTS = new Set(["normal", "ambush", "advantage"]);

  const switchOn = (name) => {
    try { return globalThis.oni?.GameState?.getSwitch?.(name) === true; } catch { return false; }
  };

  function readFixed(tileDoc) {
    const f = tileDoc?.flags?.[MOD]?.[DP.PATHING_ROOT_KEY ?? "dungeonPathing"] ?? {};
    const slots = String(f.fixedEncounter ?? "").split(",").map(s => s.trim()).filter(Boolean);
    if (!slots.length) return null;
    const eng = String(f.fixedEngagement ?? "").trim();
    return {
      slots,
      engagement:    ENGAGEMENTS.has(eng) ? eng : null,   // null = roll it as usual
      victorySwitch: String(f.fixedVictorySwitch ?? "").trim(),
    };
  }

  // No fallback to the Enemies table: a fixed fight that cannot resolve its
  // group must say so, not quietly become a random one.
  async function resolveFixed(fixed, scene, tileDoc) {
    const enemiesTable = await resolveTable(readDungeonCfg(scene, tileDoc).enemiesTable);
    const picks = [];
    for (const slot of fixed.slots) {
      const actor = await resolveSlot(slot, enemiesTable);
      if (actor) picks.push({ actorUuid: actor.uuid, name: actor.name, quantity: 1, isNew: isUnseen(actor) });
    }
    return picks;
  }

  // Winning a fixed fight can turn a switch ON — the same switch then stops the
  // tile from fighting again (and can drive a world-map ✓ Cleared stamp).
  // fu.battleEnd fires on the Director host, which is a GM.
  Hooks.on("fu.battleEnd", (info) => {
    const m = info?.meta;
    if (m?.source !== "dungeon-random-battle" || !m.victorySwitch) return;
    if (info?.outcome !== "victory" || !game.user?.isGM) return;
    Promise.resolve(globalThis.oni?.GameState?.setSwitch?.(m.victorySwitch, true))
      .then(() => log(`fixed battle won — switch "${m.victorySwitch}" ON`))
      .catch(e => warn("victory switch failed", e));
  });

  // ── Party ──────────────────────────────────────────────────────────────────
  // CampSystem.Party.resolve() is the shared reader for the game DB's
  // member_id_1..4. `slot` is only ever used to ORDER the spawn line
  // (director-init resolveParty sorts by it and nothing else reads the value),
  // so the roster's own order is all we need to preserve. Guests are merged in
  // downstream by resolveParty — do NOT add them here or they arrive twice.
  async function resolvePartyMembers() {
    const entries = await globalThis.CampSystem?.Party?.resolve?.() ?? [];
    return entries.map((e, i) => ({
      actorUuid: e.actor?.uuid,
      actorId:   e.actorId,
      name:      e.actor?.name,
      slot:      i + 1,
      img:       e.actor?.img ?? null,
    })).filter(m => m.actorUuid);
  }

  // ── Presentation ───────────────────────────────────────────────────────────

  const TOAST_ID    = "oni-dp-encounter-toast";
  const TOAST_STYLE = "oni-dp-encounter-toast-styles";

  function injectToastStyles() {
    if (document.getElementById(TOAST_STYLE)) return;
    const s = document.createElement("style");
    s.id = TOAST_STYLE;
    s.textContent = `
#${TOAST_ID} {
  position: fixed; z-index: 100000; top: 72px; right: 24px; width: 340px;
  padding: 14px 16px 12px; border-radius: 10px;
  border: 2px solid rgba(200,160,80,0.65);
  background: radial-gradient(circle at 40% 0%, rgba(60,44,20,0.97) 0%, rgba(28,20,9,0.98) 100%);
  box-shadow: 0 0 18px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.10);
  color: #f0dfb0; font-family: var(--font-primary, sans-serif);
  opacity: 0; transform: translateY(-8px);
  transition: opacity 160ms ease, transform 160ms ease;
}
#${TOAST_ID}.visible { opacity: 1; transform: translateY(0); }
#${TOAST_ID} .dp-enc-kind {
  font-size: 0.72rem; letter-spacing: 0.12em; text-transform: uppercase;
  color: #e8c870; margin-bottom: 4px;
}
#${TOAST_ID} .dp-enc-group { font-size: 1.02rem; font-weight: 600; line-height: 1.3; color: #fff6df; }
#${TOAST_ID} .dp-enc-new { color: #8fe08f; font-size: 0.78rem; margin-top: 4px; }
#${TOAST_ID} .dp-enc-actions { display: flex; gap: 8px; margin-top: 10px; }
#${TOAST_ID} button {
  flex: 1; padding: 5px 8px; font-size: 0.82rem; cursor: pointer;
  border-radius: 6px; border: 1px solid rgba(200,160,80,0.5);
  background: rgba(0,0,0,0.35); color: #f0dfb0; line-height: 1.2;
}
#${TOAST_ID} button:hover { background: rgba(200,160,80,0.22); }
#${TOAST_ID} .dp-enc-bar { height: 3px; margin-top: 10px; background: rgba(255,255,255,0.12); border-radius: 2px; overflow: hidden; }
#${TOAST_ID} .dp-enc-bar > i { display: block; height: 100%; width: 100%; background: #e8c870; transform-origin: left center; }
    `;
    document.head.appendChild(s);
  }

  /**
   * GM-only interception window. Resolves "auto" | "customize" | "now".
   *
   * The players see nothing during it: the turn is held silently on their
   * side, the same as a miss is held, so the wait itself gives nothing away.
   */
  function showOverrideToast(picks, engagement, ms) {
    injectToastStyles();
    document.getElementById(TOAST_ID)?.remove();

    const kind = engagement === "ambush" ? "Enemy Ambush"
               : engagement === "advantage" ? "Player Advantage"
               : "Random Battle";
    const group  = picks.map(p => p.name).join(", ");
    // `isNew` was captured when the group was resolved — do not re-derive it
    // here, the encyclopedia may already have been written to by then.
    const unseen = [...new Map(picks.filter(p => p.isNew).map(p => [p.name, p])).values()];

    const el = document.createElement("div");
    el.id = TOAST_ID;
    // Only fixed markup goes through innerHTML. Every monster name is authored
    // data and is written with textContent below — never interpolated here.
    el.innerHTML = `
      <div class="dp-enc-kind"></div>
      <div class="dp-enc-group"></div>
      ${unseen.length ? `<div class="dp-enc-new"></div>` : ""}
      <div class="dp-enc-actions">
        <button data-act="now">Fight now</button>
        <button data-act="customize">Customize…</button>
      </div>
      <div class="dp-enc-bar"><i></i></div>`;
    el.querySelector(".dp-enc-kind").textContent  = kind;
    el.querySelector(".dp-enc-group").textContent = group;
    if (unseen.length) {
      el.querySelector(".dp-enc-new").textContent = `✦ first encounter: ${unseen.map(u => u.name).join(", ")}`;
    }
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("visible"));

    const bar = el.querySelector(".dp-enc-bar > i");
    if (bar) {
      bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
                  { duration: ms, easing: "linear", fill: "forwards" });
    }

    return new Promise(resolve => {
      let settled = false;
      const finish = (verdict) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        el.classList.remove("visible");
        setTimeout(() => el.remove(), 200);
        resolve(verdict);
      };
      el.querySelectorAll("button").forEach(b => {
        b.addEventListener("click", () => finish(b.dataset.act));
      });
      const timer = setTimeout(() => finish("auto"), ms);
    });
  }

  function openBattlePrompt() {
    const m = game.macros?.getName?.(BATTLE_INIT_MACRO);
    if (!m) {
      ui.notifications?.error?.(`Random Battle | Macro not found: "${BATTLE_INIT_MACRO}"`);
      return false;
    }
    // execute() resolves at once: the Manager is a fire-and-forget async IIFE,
    // so its progress is read from the Prompt marker instead (watchPrompt).
    m.execute().catch(e => warn("BattleInit Manager threw", e));
    return true;
  }

  // ── Holding the player while the GM customizes ─────────────────────────────
  // Host decision 2026-11-04 (B2): the walking player stays frozen until the GM
  // starts or cancels the Battle Prompt. The reply to the player's socket call
  // is simply withheld until then; their dungeon turn stays busy meanwhile.
  //
  // The Prompt writes `world` flag "battleInit.promptMarker" on the GM's
  // CURRENT canvas scene: "running" when it opens, then "ok" / "cancelled" /
  // "blocked" (the close-X writes "cancelled" too). Watched via updateScene,
  // which also fires for this client's own writes. Polling would miss "ok":
  // the Manager unsets the marker as soon as it reads it.
  //
  // The cap mirrors the Manager's own PROMPT_TIMEOUT_MS (10 min): past it the
  // Manager has given up and nothing would launch, so holding longer only
  // strands the player. A GM disconnect is handled on the player's side
  // (tile-event-random-battle.js), since this client would be gone.
  const PROMPT_MARKER_SCOPE = "world";
  const PROMPT_MARKER_KEY   = "battleInit.promptMarker";
  const PROMPT_OPEN_MS      = 20_000;          // no "running" by then → it never opened
  const PROMPT_HOLD_MAX_MS  = 10.5 * 60_000;
  const LAUNCH_WAIT_MS      = 60_000;          // "ok" → battle scene active

  function watchPrompt() {
    let hookId = null, openTimer = null, capTimer = null, runId = null, markerSceneId = null, settle;
    const startedAt = Date.now();
    const done = new Promise(r => { settle = r; });
    const finish = (outcome) => {
      if (hookId !== null) Hooks.off("updateScene", hookId);
      clearTimeout(openTimer); clearTimeout(capTimer);
      hookId = null;
      settle(outcome);
    };
    hookId = Hooks.on("updateScene", (scene) => {
      // Every scene update lands here; only the scene the Prompt opened on counts.
      if (markerSceneId && scene.id !== markerSceneId) return;
      let m = null;
      try { m = scene.getFlag(PROMPT_MARKER_SCOPE, PROMPT_MARKER_KEY) ?? null; } catch { m = null; }
      const st = String(m?.status ?? "").toLowerCase();
      if (st === "running") {
        // A stale "running" left by an earlier Prompt is older than this watch.
        const at = Date.parse(m.at ?? "") || 0;
        if (!runId && at >= startedAt - 2000) { runId = m.runId ?? "?"; markerSceneId = scene.id; clearTimeout(openTimer); }
        return;
      }
      if (!runId) return;                         // not opened yet, or someone else's marker
      if (!m) return finish("ok");                // the Manager unset it after "ok"
      if (m.runId && runId !== "?" && m.runId !== runId) return;
      if (st === "ok" || st === "cancelled" || st === "blocked") finish(st);
    });
    openTimer = setTimeout(() => finish("none"), PROMPT_OPEN_MS);
    capTimer  = setTimeout(() => finish("timeout"), PROMPT_HOLD_MAX_MS);
    return { done, stop: () => finish("none") };
  }

  // After "ok" the Manager runs the init pipeline, which activates the battle
  // scene. Keep the player held until that happens so they cannot step off in
  // the gap; a blocked pipeline releases them after LAUNCH_WAIT_MS.
  async function waitForBattleScene(sceneId) {
    const t0 = Date.now();
    while (Date.now() - t0 < LAUNCH_WAIT_MS) {
      if ((game.scenes?.active?.id ?? sceneId) !== sceneId) return true;
      await new Promise(r => setTimeout(r, 250));
    }
    return false;
  }

  // ── Launch ─────────────────────────────────────────────────────────────────

  function buildPayload({ scene, picks, engagement, cfg, tileId, victorySwitch = "" }) {
    return {
      context: {
        battleSceneUuid: cfg.battleMap,
        sourceSceneId:   scene.id,
        sourceSceneUuid: scene.uuid,
        return:          { enabled: true },
      },
      // We already resolved the group ourselves (novelty-biased), so hand the
      // Director the deterministic manual branch rather than letting it re-roll.
      encounterPlan: { mode: "manual", manualPicks: picks },
      party:         { members: [] },   // filled by the caller
      battlePlan:    { type: "default", isBoss: false, initiativeMode: "rolled", engagement },
      battleConfig:  { bgm: String(cfg.battleBGM ?? ""), battleSceneUuid: cfg.battleMap },
      options:       { battleSystem: "director" },
      meta:          { source: "dungeon-random-battle", sceneId: scene.id, tileId, victorySwitch },
    };
  }

  // ── Entry point ────────────────────────────────────────────────────────────

  /**
   * Resolve a Random Battle tile landing. GM-only; called from DP.Socket.
   * Never throws — a tile handler is inside the player's turn loop, and an
   * exception there would strand the turn.
   *
   * @returns {Promise<{ok:boolean, appear?:boolean, launched?:boolean, error?:string}>}
   */
  async function run(args = {}) {
    try {
      return await resolveLanding(args);
    } catch (e) {
      // The GM-direct path in DP.Socket calls straight into here, so this is the
      // only thing standing between an unexpected throw and the player's turn.
      console.error(TAG, "run() threw", e);
      ui.notifications?.error?.(`Random Battle | Unexpected error: ${e?.message ?? e}`);
      return { ok: false, launched: false, error: String(e?.message ?? e) };
    }
  }

  // forced: the caller already decided a battle happens — a world-map travel
  // Danger (dp-travel.js), where the FU travel die replaces the pity d100. The
  // pity rate is neither rolled nor moved, a failure is a plain miss (the
  // caller falls back to something else), and `verdict`
  // ("auto" | "customize") is the GM's pick, so the override toast is skipped.
  // A tile with fixed enemies forces itself the same way (readFixed below).
  async function resolveLanding({ sceneId, tileId, forced = false, verdict: forcedVerdict = "auto" } = {}) {
    if (!game.user?.isGM) return { ok: false, error: "Not GM" };

    const scene = game.scenes?.get?.(sceneId);
    if (!scene) return { ok: false, error: "Scene not found" };

    // A fixed battle is forced by the tile itself. Read here, on the GM, rather
    // than in the tile handler: the GM's copy of the tile is the authority.
    const tileDoc = scene.tiles?.get?.(tileId) ?? null;
    const fixed   = readFixed(tileDoc);
    if (fixed) {
      if (fixed.victorySwitch && switchOn(fixed.victorySwitch)) {
        log(`fixed battle skipped — switch "${fixed.victorySwitch}" is already ON`);
        return { ok: true, appear: false, launched: false };
      }
      forced = true;
    }

    // Playtest Console "field encounters off" (Mistilteinn GM only; absent
    // anywhere else): a clean miss for random rolls and travel danger. Fixed
    // story battles above still happen.
    if (!fixed && window.oni?.PlaytestHooks?.encountersOff?.() === true) {
      log("playtest: field encounters are off — no battle");
      return { ok: true, appear: false, launched: false };
    }

    const rates = await readRates();
    if (!rates) return { ok: false, error: "Current Game DB not resolved" };

    // 1. Does anything happen at all?
    const d100 = Math.floor(Math.random() * 100) + 1;
    if (!forced && d100 > rates.encounter) {
      applyRateUpdate(rates, false);
      // `rolled`: the pity die really ran, so the tile handler hides this miss
      // behind its silent hold. Forced and fixed battles never set it.
      return { ok: true, appear: false, launched: false, rolled: true };
    }

    // 2. Resolve the group BEFORE committing to the encounter, so a misconfigured
    //    dungeon degrades into a clean "nothing happened" instead of a dead turn.
    const cfg   = readDungeonCfg(scene, tileDoc);
    const picks = fixed ? await resolveFixed(fixed, scene, tileDoc) : await pickEncounter(scene, tileDoc);
    if (cfg.areaName) log(`area "${cfg.areaName}" overrides the scene config`);

    if (!picks.length || !cfg.battleMap) {
      const why = !picks.length
        ? (fixed
            ? `the fixed enemies on tile "${tileDoc?.name || tileId}" matched no actor — check the names in its Tile Config`
            : `no encounter could be resolved on "${scene.name}" — check its Encounter/Enemies tables`)
        : `no Battle Map is configured on "${scene.name}"`;
      warn("degrading to a miss:", why);
      ui.notifications?.warn?.(`Random Battle | ${why}`);   // GM-only: this runs on the GM
      if (!forced) applyRateUpdate(rates, false);
      return { ok: true, appear: false, launched: false, rolled: !forced, error: why };
    }

    // 3. Engagement — the same flat percentages the tile has always rolled,
    //    now actually carried through to the Director instead of discarded.
    const pool = rates.ambush + rates.advantage + rates.normal || 1;
    const roll = Math.random() * pool;
    const engagement = fixed?.engagement
                     ?? (roll < rates.ambush ? "ambush"
                       : roll < rates.ambush + rates.advantage ? "advantage"
                       : "normal");

    log(`encounter: ${picks.map(p => p.name).join(", ")} | engagement=${engagement}`);

    // 4. GM interception.
    let verdict = "auto";
    if (forced) {
      verdict = forcedVerdict === "customize" ? "customize" : "auto";
      // The 🎬 Customize-next toggle still applies to a forced (travel) battle,
      // exactly as on a Random Battle tile — and is consumed by it.
      if (verdict !== "customize" && getCustomizeNext()) {
        verdict = "customize";
        await setCustomizeNext(false);
      }
    } else if (getCustomizeNext()) {
      verdict = "customize";
      await setCustomizeNext(false);   // one-shot: consumed by this encounter
    } else if (OVERRIDE_WINDOW_MS > 0) {
      verdict = await showOverrideToast(picks, engagement, OVERRIDE_WINDOW_MS);
    }

    // The rate drop is owed either way — the encounter happened. A forced
    // battle never rolled the pity rate, so it does not move it either.
    if (!forced) await applyRateUpdate(rates, true, { defer: false });

    if (verdict === "customize") {
      // The Battle Prompt (world macro) reads this to default to the Fabula
      // Area of the tile that triggered the fight, not wherever the party
      // marker happens to sit on this client.
      DP.RandomBattle.lastTrigger = { sceneId, tileId, at: Date.now() };
      const watch = watchPrompt();               // listen BEFORE the Prompt writes "running"
      if (!openBattlePrompt()) {
        watch.stop();
        return { ok: true, appear: true, launched: false };
      }
      const prompt = await watch.done;
      log(`Battle Prompt → ${prompt}`);
      if (prompt !== "ok") return { ok: true, appear: true, launched: false, prompt };
      const launched = await waitForBattleScene(sceneId);
      if (!launched) warn("Battle Prompt confirmed but no battle scene activated — releasing the party");
      return { ok: true, appear: true, launched, prompt };
    }

    // 5. Launch.
    const api = globalThis.FUCompanion?.api?.experimental?.battleDirector;
    if (!api?.start) {
      ui.notifications?.error?.("Random Battle | Battle Director API not loaded (Setup-relaunch needed).");
      return { ok: false, appear: true, launched: false, error: "Director API missing" };
    }

    const payload = buildPayload({ scene, picks, engagement, cfg, tileId, victorySwitch: fixed?.victorySwitch ?? "" });
    payload.party.members = await resolvePartyMembers();
    if (!payload.party.members.length) {
      warn("no party members resolved from the game DB — the battle would be enemy-only");
      ui.notifications?.error?.("Random Battle | No party members in the game DB (member_id_1..4).");
      return { ok: false, appear: true, launched: false, error: "No party members" };
    }

    try {
      // Don't pre-check isRunning() — it is a bare `!!_instance` and reports
      // true for a WEDGED director that start()'s own preflightCleanup would
      // have recovered, so it would refuse launches that are actually fine.
      // start() is the single authority; we just read its verdict, which is
      // legible by identity: it returns a NEW director on success and the
      // EXISTING one when it refuses to clobber a live battle.
      const before  = api.getActiveDirector?.() ?? null;
      // start() awaits only IDLE → PREP; the transition, curtain and spawn run
      // asynchronously after this resolves. That is what lets the player's turn
      // loop finish promptly instead of blocking on the whole cinematic.
      const started = await api.start({ payload });

      if (!started || started === before) {
        warn("Director refused the launch (a battle is already running)");
        ui.notifications?.warn?.("Random Battle | A battle is already running — skipping the auto-launch.");
        return { ok: false, appear: true, launched: false, error: "Director already running" };
      }
      return { ok: true, appear: true, launched: true };
    } catch (e) {
      console.error(TAG, "battleDirector.start threw", e);
      ui.notifications?.error?.(`Random Battle | Failed to start: ${e?.message ?? e}`);
      return { ok: false, appear: true, launched: false, error: String(e?.message ?? e) };
    }
  }

  DP.RandomBattle = {
    run,
    getCustomizeNext,
    setCustomizeNext,
    /** Exposed for the offline weighting sanity-check and for live debugging. */
    _internals: { pickEncounter, readFixed, resolveFixed, isUnseen, baseWeight, readNoveltyBias, resolvePartyMembers, buildPayload },
    /** Shared look for the GM choice toast — dp-travel.js reuses it. */
    injectToastStyles,
    TOAST_ID,
  };
})();
