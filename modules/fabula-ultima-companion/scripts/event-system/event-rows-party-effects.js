/**
 * [ONI] Event System — Deal Damage / Apply Status
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-party-effects.js
 *
 * Two actions so an event can resolve its own consequences (built for the
 * Skill Check tile's preset events, usable in any event):
 *
 *   Deal Damage   amount + element to the chosen characters, through the same
 *                 damage pipeline as the Dirt tile's explosion (affinities,
 *                 resistances and damage mods all apply).
 *                 Options: "never below 1 HP" (the trap's floor, apply-damage-core
 *                 hpFloor), and "Look: hurt sprite" — the trap's outcome instead
 *                 of the damage card: the GM previews every hit (dryRun), sends
 *                 it to every client (DP_TRAP_FX, dp-trap-fx.js: hurt pose, face
 *                 + −N over the token, HUD pulse), then writes the HP quietly.
 *                 Members spread out on the map (Spread Party) each show their
 *                 own hit over their own sprite.
 *   Apply Status  one status, either
 *                   now        an ordinary status that counts down N dungeon
 *                              steps (the way a dungeon tile lands one), or
 *                   next battle carried into the actor's next battle, where it
 *                              counts down as usual (shared/held-status.js).
 *                 Immune characters are skipped.
 *
 * Who is picked with Run Check's target list (controller / party / slot /
 * table picks / by name / failed or passed the last Run Check). Runs on the
 * GM like every action. "Failed the last check" with nobody failed hits
 * nobody and the event carries on.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-rows-check.js
 * - scripts/apply-damage-core.js, scripts/shared/held-status.js (at run time)
 */
(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsPartyEffects]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsPartyEffects?.installed) return;

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Check = window.oni.EventSystem.RowsCheck;
  if (!Logic || !EventRegistry || !Check?.resolveTargets) {
    console.error(INSTALL_TAG, "Missing Logic, EventRegistry or RowsCheck. Check load order.");
    return;
  }

  const ELEMENTS = [
    ["physical", "Physical"], ["fire", "Fire"], ["ice", "Ice"], ["bolt", "Bolt"], ["earth", "Earth"],
    ["air", "Air"], ["light", "Light"], ["dark", "Dark"], ["poison", "Poison"], ["elementless", "No element"]
  ];
  const TIMINGS = [
    ["now", "Now (counts down while exploring)"],
    ["held", "Carried into their next battle"],
    ["remove", "Remove it (cleanse, held ones too)"]
  ];

  const readTargets = (rowEl, kit, fallback) => kit.ownAll(rowEl, ".oni-check-target").map((el) => ({
    kind: el.querySelector(".oni-check-target-kind")?.value ?? fallback,
    slot: Logic.toNumber(el.querySelector(".oni-check-target-slot")?.value, 1),
    name: String(el.querySelector(".oni-check-target-name")?.value ?? "").trim()
  }));

  // The shared "who" block: Run Check's target lines + an Add button.
  function targetsField(kit, row, cls, help) {
    const field = kit.field(
      "Who",
      `<div class="${cls} oni-event-row-body"></div>
       <div class="oni-event-list-actions"><button type="button" class="${cls}-add"><i class="fas fa-plus"></i> Add target</button></div>`,
      help
    );
    return field;
  }
  function wireTargets(body, kit, row, cls) {
    const host = body.querySelector(`.${cls}`);
    const addBtn = body.querySelector(`.${cls}-add`);
    const onChange = (el) => { addBtn.disabled = host.children.length >= Check.MAX_TARGETS; kit.notify(el ?? host); };
    for (const t of row.targets ?? []) host.appendChild(Check.buildTargetElement(t, kit, onChange));
    addBtn.disabled = host.children.length >= Check.MAX_TARGETS;
    addBtn.addEventListener("click", () => {
      if (host.children.length >= Check.MAX_TARGETS) return;
      host.appendChild(Check.buildTargetElement({ kind: "member", slot: 1, name: "" }, kit, onChange));
      onChange(host);
    });
  }
  function prepareTargets(row, fallbackKind) {
    row.targets = (Array.isArray(row.targets) ? row.targets : [])
      .filter(t => Check.isKind(t?.kind))
      .map(t => ({ kind: t.kind, slot: Logic.toNumber(t.slot, 1), name: String(t.name ?? "") }))
      .slice(0, Check.MAX_TARGETS);
    if (!row.targets.length) row.targets = [{ kind: fallbackKind, slot: 1, name: "" }];
  }

  // ------------------------------------------------------------
  // Deal Damage
  // ------------------------------------------------------------
  function prepareDamage(row) {
    prepareTargets(row, "party");
    row.amount = Math.max(0, Math.round(Logic.toNumber(row.amount, 10)));
    row.element = ELEMENTS.some(([k]) => k === row.element) ? row.element : "physical";
    row.source = String(row.source ?? "");
    // "+ N per point missed": a target that failed the last check takes amount + N x (points it
    // missed by; a fumble = the cap). Cap 0 = no cap.
    row.perMiss = Math.max(0, Math.round(Logic.toNumber(row.perMiss, 0)));
    row.cap = Math.max(0, Math.round(Logic.toNumber(row.cap, 0)));
    row.floor = row.floor === true;
    row.look = DAMAGE_LOOKS.some(([k]) => k === row.look) ? row.look : "card";
    row.sfx = String(row.sfx ?? "");
  }

  const DAMAGE_LOOKS = [["card", "Damage card"], ["hurt", "Hurt sprite (the trap look)"]];
  const MOD_ID = "fabula-ultima-companion";
  const MSG_TRAP_FX = "DP_TRAP_FX";   // dp-tile-effect-engine.js plays it on every client

  // The trap's row for one member: before / after / shown / resisted ... (dp-trap-rules.js).
  function describeHit(rec, max) {
    const rules = globalThis.DungeonPathing?.TrapRules;
    if (rules?.describeHit) return rules.describeHit(rec, max);
    const before = Math.max(0, Number(rec?.hp?.from) || 0);
    const after = Math.max(0, Number(rec?.hp?.to) || 0);
    return { before, after, max: Math.max(1, Number(max) || 1), shown: before - after, dr: 0, resisted: false, immune: false, held: false };
  }

  // Which token shows each member's hit: their own sprite when the party is
  // spread out on the map, else the party token. Returns [{ tokenId, actors }].
  function hurtGroups(actors, scene, partyTokenId) {
    const copies = (scene?.tokens?.contents ?? []).filter(t => t.getFlag?.(MOD_ID, "spreadParty")?.party);
    const groups = new Map();
    for (const actor of actors) {
      const own = copies.find(t => t.actorId === actor.id && !t.hidden);
      const tokenId = own?.id ?? partyTokenId ?? null;
      if (!groups.has(tokenId)) groups.set(tokenId, []);
      groups.get(tokenId).push(actor);
    }
    return [...groups].map(([tokenId, list]) => ({ tokenId, actors: list }));
  }

  // Ask each member's camp reaction once, so the preview and the write agree
  // (the trap does the same, dp-tile-effect-engine.js campDecisions).
  async function campDecisions(dmg, actors, optsFor) {
    const CB = globalThis.FUCompanion?.api?.campBuffs;
    const out = new Map();
    for (const actor of actors) {
      let decision = null;
      const opts = { ...optsFor(actor), targetActor: actor };
      try { if (CB?.mayReact?.(actor, opts)) decision = await CB.decideField(actor, await dmg({ ...opts, dryRun: true })); }
      catch (e) { console.warn(INSTALL_TAG, `camp reaction question failed for ${actor.name}`, e); }
      out.set(actor.id, decision);
    }
    return out;
  }

  async function executeHurtLook(row, context, actors, miss, dmg) {
    const optsFor = (actor) => ({
      baseDamage: amountFor(row, actor, miss),
      elementType: row.element,
      valueType: "hp",
      isRecovery: false,
      isHazard: true,
      attackerName: row.source || "Event",
      sourceType: "Tile",
      verbosity: "silent",
      ...(row.floor ? { hpFloor: 1 } : {})
    });
    const camp = await campDecisions(dmg, actors, optsFor);
    // 1. Preview (no writes): what every client shows.
    const rowsOf = new Map();
    for (const actor of actors) {
      try {
        const rec = await dmg({ ...optsFor(actor), targetActor: actor, dryRun: true, campDecision: camp.get(actor.id) });
        const max = Number(actor.system?.props?.max_hp ?? 0);
        rowsOf.set(actor.id, { actorId: actor.id, name: actor.name, face: actor.img ?? "", ...describeHit(rec, max) });
      } catch (e) {
        console.warn(INSTALL_TAG, `Deal Damage preview failed on ${actor.name}`, e);
      }
    }
    // 2. Show it everywhere: one trap outcome per token (the sound once).
    const scene = canvas?.scene;
    const groups = hurtGroups(actors, scene, context?.tokenId);
    groups.forEach((g, i) => {
      const payload = { sceneId: scene?.id ?? context?.sceneId ?? null, tokenId: g.tokenId, sfxUrl: i === 0 ? row.sfx : "",
        rows: g.actors.map(a => rowsOf.get(a.id)).filter(Boolean) };
      try { game.socket?.emit?.(`module.${MOD_ID}`, { type: MSG_TRAP_FX, payload }); } catch (e) { console.warn(INSTALL_TAG, "hurt look emit failed", e); }
      try { globalThis.DungeonPathing?.TrapFx?.play?.(payload); } catch (e) { console.warn(INSTALL_TAG, "hurt look failed", e); }
    });
    // 3. Write, quietly: the look above already told it.
    const hit = [];
    for (const actor of actors) {
      try {
        await dmg({ ...optsFor(actor), targetActor: actor, campDecision: camp.get(actor.id), feedback: "none" });
        hit.push(actor.name);
      } catch (e) {
        console.warn(INSTALL_TAG, `Deal Damage failed on ${actor.name}`, e);
      }
    }
    return { ok: true, type: "dealDamage", hit, look: "hurt", shown: [...rowsOf.values()] };
  }

  function amountFor(row, actor, miss) {
    let v = row.amount;
    const m = Number(miss?.[actor?.uuid]);
    if (row.perMiss > 0 && Number.isFinite(m) && m > 0) v += row.perMiss * m;
    return row.cap > 0 ? Math.min(row.cap, v) : v;
  }

  async function executeDamage(row, context) {
    const dmg = globalThis.FUCompanion?.api?.applyDamage?.applyToActor;
    if (!dmg) return { ok: false, reason: "noDamageApi" };
    if (!row.amount) return { ok: true, type: "dealDamage", skipped: true };
    const { actors, aborted } = await Check.resolveTargets(row, context);
    if (aborted) return { ok: true, type: "dealDamage", aborted: true };
    // "Failed the last check" and everyone passed: nobody is hit, which is fine.
    if (!actors.length && Check.onlyLastCheck?.(row)) return { ok: true, type: "dealDamage", hit: [] };
    if (!actors.length) return { ok: false, reason: "noTargets" };
    const hit = [];
    const miss = Check.lastCheck?.(context)?.miss ?? {};
    if (row.look === "hurt" && row.quiet !== true) return executeHurtLook(row, context, actors, miss, dmg);
    // One row = one batch: one flash, one sound, one Resource Panel for everyone hit.
    const asOneBatch = globalThis.FU?.Feedback?.group ?? ((f) => f());
    await asOneBatch(async () => { for (const actor of actors) {
      try {
        await dmg({
          baseDamage: amountFor(row, actor, miss),
          elementType: row.element,
          valueType: "hp",
          isRecovery: false,
          isHazard: true,
          targetActor: actor,
          attackerName: row.source || "Event",
          sourceType: "Tile",
          // Every screen: one element flash + one sound + the Resource Panel
          // for the whole row (FU.Feedback, shared/feedback.js).
          verbosity: "silent",
          // "Show no damage card": the hit lands with no numbers or panel (a
          // cutscene that lets the picture tell it).
          feedback: row.quiet === true ? "none" : "show",
          ...(row.floor ? { hpFloor: 1 } : {}),
        });
        hit.push(actor.name);
      } catch (e) {
        console.warn(INSTALL_TAG, `Deal Damage failed on ${actor.name}`, e);
      }
    } });
    return { ok: true, type: "dealDamage", hit };
  }

  EventRegistry.register({
    type: "dealDamage",
    label: "Deal Damage",
    category: "Party",
    defaultData: { type: "dealDamage", targets: [{ kind: "party", slot: 1, name: "" }], amount: 10, element: "physical", perMiss: 0, cap: 0, source: "", quiet: false, floor: false, look: "card", sfx: "" },
    prepare: prepareDamage,
    mediaOf: (row) => (row?.look === "hurt" && row?.sfx ? [row.sfx] : []),
    summary: (row) => `${row?.amount ?? 0} ${row?.element ?? ""} → ${Check.describeTargets(row ?? {})}`.slice(0, 60),
    execute: executeDamage,
    buildFields: (row, kit) => {
      const body = kit.fields(
        targetsField(kit, row, "oni-dmg-targets", "Worked out when the event runs. A character named twice is hit once."),
        kit.field("Damage", `<div class="oni-event-inline-row">
            ${kit.numberInput("oni-dmg-amount", row.amount, { min: 0, max: 999, step: 1 })}
            <select class="oni-dmg-element">${kit.options(ELEMENTS, row.element)}</select>
          </div>`, "Affinities, resistances and damage modifiers apply, as for a trap."),
        kit.field("Worse miss, more damage", `<div class="oni-event-inline-row">
            + ${kit.numberInput("oni-dmg-permiss", row.perMiss, { min: 0, max: 999, step: 1 })} per point missed, at most
            ${kit.numberInput("oni-dmg-cap", row.cap, { min: 0, max: 9999, step: 1 })}
          </div>`, "For whoever failed the last Run Check: each point they missed the DL by adds this much (a fumble hits the cap). 0 = off; cap 0 = no cap."),
        kit.field("Source", `<input type="text" class="oni-dmg-source oni-grow" value="${kit.escapeHTML(row.source)}" placeholder="Shown as the attacker, e.g. Rolling Boulder" />`),
        kit.field("Feedback", `<label><input type="checkbox" class="oni-dmg-quiet" ${row.quiet === true ? "checked" : ""} /> show no damage card or numbers</label>`,
          "For a cutscene where the picture tells it. HP still goes down."),
        kit.field("Never below 1 HP", `<label><input type="checkbox" class="oni-dmg-floor" ${row.floor === true ? "checked" : ""} /> leave them at 1 HP at worst</label>`,
          "Like a trap: the hit can bring someone down to 1 HP, never knock them out. A huge amount with this on = drop to 1 HP."),
        kit.field("Look", `<div class="oni-event-inline-row">
            <select class="oni-dmg-look">${kit.options(DAMAGE_LOOKS, row.look)}</select>
            <input type="text" class="oni-dmg-sfx oni-grow" value="${kit.escapeHTML(row.sfx ?? "")}" placeholder="Hit sound (hurt sprite only)" />
          </div>`, "Hurt sprite: the trap's hurt pose, faces and −N over the token (each member's own sprite when the party is spread out), no damage card.")
      );
      wireTargets(body, kit, row, "oni-dmg-targets");
      return body;
    },
    collectFields: (rowEl, kit) => ({
      targets: readTargets(rowEl, kit, "party"),
      amount: Math.max(0, Math.round(kit.readNumber(rowEl, ".oni-dmg-amount", 10))),
      element: kit.readText(rowEl, ".oni-dmg-element", "physical"),
      perMiss: Math.max(0, Math.round(kit.readNumber(rowEl, ".oni-dmg-permiss", 0))),
      cap: Math.max(0, Math.round(kit.readNumber(rowEl, ".oni-dmg-cap", 0))),
      source: kit.readText(rowEl, ".oni-dmg-source", "").trim(),
      quiet: !!rowEl.querySelector(".oni-dmg-quiet")?.checked,
      floor: !!rowEl.querySelector(".oni-dmg-floor")?.checked,
      look: kit.readText(rowEl, ".oni-dmg-look", "card"),
      sfx: kit.readText(rowEl, ".oni-dmg-sfx", "").trim()
    })
  });

  // ------------------------------------------------------------
  // Apply Status
  // ------------------------------------------------------------
  const held = () => globalThis.FUCompanion?.api?.heldStatus ?? null;

  function prepareStatus(row) {
    prepareTargets(row, "party");
    row.status = String(row.status ?? "");
    row.timing = TIMINGS.some(([k]) => k === row.timing) ? row.timing : "now";
    row.steps = Math.max(1, Math.round(Logic.toNumber(row.steps, 3)));
    row.turns = Math.max(0, Math.round(Logic.toNumber(row.turns, 0)));
    row.source = String(row.source ?? "");
  }

  async function executeStatus(row, context) {
    const api = held();
    if (!api) return { ok: false, reason: "noHeldStatusApi" };
    if (!row.status) return { ok: false, reason: "noStatus" };
    const { actors, aborted } = await Check.resolveTargets(row, context);
    if (aborted) return { ok: true, type: "applyStatus", aborted: true };
    if (!actors.length && Check.onlyLastCheck?.(row)) return { ok: true, type: "applyStatus", applied: [], skipped: [] };
    if (!actors.length) return { ok: false, reason: "noTargets" };
    // Each call reports to FU.Feedback: one batched System Message line on every screen.
    const res = row.timing === "remove"
      ? await api.remove({ actors, status: row.status })
      : row.timing === "held"
        ? await api.inflict({ actors, status: row.status, source: row.source, turns: row.turns || null })
        : await api.applyNow({ actors, status: row.status, steps: row.steps, source: row.source });
    if (res?.error) console.warn(INSTALL_TAG, `Apply Status: ${res.error}`, row.status);
    // Everyone immune (or nobody had it to remove) is not a broken event: carry on.
    return { ok: res?.error ? false : true, type: "applyStatus", applied: (res?.applied ?? res?.removed ?? []).map(a => a.name), skipped: res?.skipped ?? [] };
  }

  EventRegistry.register({
    type: "applyStatus",
    label: "Apply Status",
    category: "Party",
    defaultData: { type: "applyStatus", targets: [{ kind: "party", slot: 1, name: "" }], status: "", timing: "now", steps: 3, turns: 0, source: "" },
    prepare: prepareStatus,
    summary: (row) => `${row?.timing === "remove" ? "Remove " : ""}${row?.status || "(no status)"}${row?.timing === "held" ? " · next battle" : ""} → ${Check.describeTargets(row ?? {})}`.slice(0, 60),
    execute: executeStatus,
    buildFields: (row, kit) => {
      const names = held()?.statusNames?.() ?? [];
      if (row.status && !names.includes(row.status)) names.unshift(row.status);
      const body = kit.fields(
        targetsField(kit, row, "oni-st-targets", "Worked out when the event runs. Characters immune to the status are skipped."),
        kit.field("Status", `<select class="oni-st-status">${kit.options([["", "(pick one)"], ...names.map(n => [n, n])], row.status)}</select>`),
        kit.field("Lasts", `<div class="oni-event-inline-row">
            <select class="oni-st-timing">${kit.options(TIMINGS, row.timing)}</select>
            <span class="oni-st-steps-wrap">${kit.numberInput("oni-st-steps", row.steps, { min: 1, max: 20, step: 1 })} steps</span>
            <span class="oni-st-turns-wrap">${kit.numberInput("oni-st-turns", row.turns, { min: 0, max: 10, step: 1 })} battle turns (0 = usual)</span>
          </div>`,
          "Next battle: it does not count down while exploring; it starts counting on their turns in their next battle and is gone when that battle ends. A Rest cures it either way."),
        kit.field("Source", `<input type="text" class="oni-st-source oni-grow" value="${kit.escapeHTML(row.source)}" placeholder="For the GM's list, e.g. Collapsing Bridge" />`)
      );
      wireTargets(body, kit, row, "oni-st-targets");
      const timingEl = body.querySelector(".oni-st-timing");
      const sync = () => {
        body.querySelector(".oni-st-steps-wrap").hidden = timingEl.value !== "now";
        body.querySelector(".oni-st-turns-wrap").hidden = timingEl.value !== "held";
      };
      timingEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      targets: readTargets(rowEl, kit, "party"),
      status: kit.readText(rowEl, ".oni-st-status", ""),
      timing: kit.readText(rowEl, ".oni-st-timing", "now"),
      steps: Math.max(1, Math.round(kit.readNumber(rowEl, ".oni-st-steps", 3))),
      turns: Math.max(0, Math.round(kit.readNumber(rowEl, ".oni-st-turns", 0))),
      source: kit.readText(rowEl, ".oni-st-source", "").trim()
    })
  });

  window.oni.EventSystem.RowsPartyEffects = { installed: true, ELEMENTS, TIMINGS };
})();
