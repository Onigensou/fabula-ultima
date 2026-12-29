/**
 * [ONI] Event System — Recovery (an event cut off by a GM reload or disconnect)
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-recovery.js
 *
 * What this does:
 * - When the GM running an event reloads the page, loses the connection or
 *   closes the browser, the event dies halfway. Some of its changes are kept
 *   (switches, evidence, an NPC moved, the party taken to another map) and a
 *   step-in event cannot start again: the players' clients still count the
 *   party as standing in it.
 * - So, on the GM running an event (no Playtest Mode needed):
 *     at the start: a small note of what the event can change, kept in this
 *       browser (localStorage, never sent anywhere): switches, variables,
 *       event memory, quests, evidence, the clock, the party's place, and the
 *       tokens / tiles of the event's scenes (position, shown, facing, pose)
 *     at a GM pause (Pause for GM): the rows still to come, a safe place to
 *       carry on from
 *     at a normal end: the note is dropped. A finished event is never offered.
 * - On the next GM load, an unfinished note means the event was cut off:
 *     nothing persistent changed yet: the trigger is re-armed on every client,
 *       silently (it can start again)
 *     something changed: a GM-only panel (top left, with the event chip) offers
 *       Continue from the GM pause (when one was reached), Undo (put the noted
 *       state back; a step-in event plays again) or Keep changes.
 *       While it waits for an answer the same event does not start again.
 * - The GM's own End (the chip, the Playtest Console's Emergency End) is the
 *   GM's decision: nothing is offered on the next load. If the event had
 *   changed something, a small note offers to undo it (manual, dismissible,
 *   gone after a minute; Recovery.reopen() shows it again).
 * - A save load or a New Game replaces the state: every note is dropped.
 *
 * Exposes API to:
 *   window.oni.EventSystem.Recovery
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-gameState.js, event-flow.js,
 *   event-gmChip.js, event-executeCore.js (rearm, resume)
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][Recovery]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.Recovery?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const MOD = "fabula-ultima-companion";
  const SWITCH_TABLE = "global_switch_table";
  const VARIABLE_TABLE = "global_variable_table";
  const SWITCH_NAME = "global_switch_name";
  const SWITCH_STATE = "global_switch_boolean";
  const VARIABLE_NAME = "global_variable_name";
  const VARIABLE_VALUE = "global_variable_value";
  // Party database flags that hold story state (the rest, the minimap or the
  // field monsters, move on their own and are left alone).
  const STORY_FLAGS = ["eventState", "investigation", "quests", "timeState"];
  // Token flags event rows write (facing, pose, a spread party).
  const TOKEN_FLAGS = ["facingDir", "facing", "facingLocked", "poseOriginal", "spreadPartyHome"];
  // Rows that are a safe place to carry on from.
  const RESTART_TYPES = new Set(["pauseForGM"]);
  const STORE_PREFIX = "oni.eventRecovery.v1";
  const ENDED_NOTICE_MS = 60000;
  const STYLE_ID = "oni-event-recovery-style";

  const ES = () => window.oni.EventSystem;
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // ------------------------------------------------------------
  // Plain helpers (no Foundry): the tests use these
  // ------------------------------------------------------------
  function stable(v) {
    if (v === undefined) return "u";
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  }

  const nameKey = (raw) => String(raw ?? "").trim().toLowerCase().replace(/[\s_\-]+/g, "");

  // A sheet table (switches / variables) as name -> value, deleted rows left out.
  function tableMap(table, nameField, valueField) {
    const out = {};
    for (const row of Object.values(table && typeof table === "object" ? table : {})) {
      if (!row || typeof row !== "object" || row.$deleted === true) continue;
      const key = nameKey(row[nameField]);
      if (key) out[key] = { name: String(row[nameField]).trim(), value: row[valueField] };
    }
    return out;
  }

  const isOn = (raw) => {
    if (raw === true) return true;
    const s = String(raw ?? "").trim().toLowerCase();
    return s === "on" || s === "true" || s === "1" || s === "yes";
  };

  // What differs between two notes of the same event. Party movement on the
  // same map is not a change (the players walk once the event is gone); the
  // party on another map is. extras (zenit, items) cannot be undone: reported.
  function compare(a, b) {
    const out = { switches: [], variables: [], flags: [], evidence: 0, quests: [], party: false, tokens: 0, tiles: 0, extras: [] };
    if (!a || !b) return out;

    const sa = tableMap(a.switches, SWITCH_NAME, SWITCH_STATE);
    const sb = tableMap(b.switches, SWITCH_NAME, SWITCH_STATE);
    for (const k of new Set([...Object.keys(sa), ...Object.keys(sb)])) {
      if (isOn(sa[k]?.value) !== isOn(sb[k]?.value)) out.switches.push(sa[k]?.name ?? sb[k]?.name);
    }
    const va = tableMap(a.variables, VARIABLE_NAME, VARIABLE_VALUE);
    const vb = tableMap(b.variables, VARIABLE_NAME, VARIABLE_VALUE);
    for (const k of new Set([...Object.keys(va), ...Object.keys(vb)])) {
      if (String(va[k]?.value ?? "") !== String(vb[k]?.value ?? "")) out.variables.push(va[k]?.name ?? vb[k]?.name);
    }

    for (const k of STORY_FLAGS) {
      if (stable(a.flags?.[k]) !== stable(b.flags?.[k])) out.flags.push(k);
    }
    const ea = Object.keys(a.flags?.investigation?.evidence ?? {});
    const eb = new Set(Object.keys(b.flags?.investigation?.evidence ?? {}));
    out.evidence = ea.filter((k) => !eb.has(k)).length + [...eb].filter((k) => !ea.includes(k)).length;
    const qa = a.flags?.quests?.quests ?? {};
    const qb = b.flags?.quests?.quests ?? {};
    for (const k of new Set([...Object.keys(qa), ...Object.keys(qb)])) {
      if (stable(qa[k]) !== stable(qb[k])) out.quests.push(k);
    }

    out.party = !!a.party && !!b.party && a.party.sceneId !== b.party.sceneId;

    for (const [sceneId, sa2] of Object.entries(a.scenes ?? {})) {
      const sb2 = b.scenes?.[sceneId];
      if (!sb2) continue;
      for (const [id, t] of Object.entries(sa2.tokens ?? {})) {
        if (sb2.tokens?.[id] && stable(t) !== stable(sb2.tokens[id])) out.tokens += 1;
      }
      const sp = new Set(sa2.spread ?? []);
      out.tokens += (sb2.spread ?? []).filter((id) => !sp.has(id)).length;
      for (const [id, t] of Object.entries(sa2.tiles ?? {})) {
        if (sb2.tiles?.[id] && stable(t) !== stable(sb2.tiles[id])) out.tiles += 1;
      }
    }

    if (stable(a.extras?.zenit) !== stable(b.extras?.zenit)) out.extras.push("zenit");
    if (stable(a.extras?.items) !== stable(b.extras?.items)) out.extras.push("items");
    return out;
  }

  // Anything the Undo puts back?
  function hasChanges(d) {
    return !!d && (d.switches.length > 0 || d.variables.length > 0 || d.flags.length > 0 || d.party || d.tokens > 0 || d.tiles > 0);
  }

  // "3 switches, 2 evidence entries, the party moved to another map" (GM panel).
  function describe(d) {
    if (!d) return "";
    const parts = [];
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    if (d.switches.length) parts.push(n(d.switches.length, "switch", "switches"));
    if (d.variables.length) parts.push(n(d.variables.length, "variable", "variables"));
    if (d.evidence) parts.push(n(d.evidence, "evidence entry", "evidence entries"));
    if (d.quests.length) parts.push(n(d.quests.length, "quest", "quests"));
    if (d.flags.includes("timeState")) parts.push("the clock");
    if (d.flags.includes("eventState")) parts.push("event memory");
    if (d.party) parts.push("the party moved to another map");
    if (d.tokens) parts.push(n(d.tokens, "token", "tokens"));
    if (d.tiles) parts.push(n(d.tiles, "tile", "tiles"));
    return parts.join(", ");
  }

  // The rows still to come from the row now running (included), innermost
  // list first. frames = [{ rows, index }] from the top list down.
  function continuationOf(frames) {
    const out = [];
    for (let i = frames.length - 1; i >= 0; i -= 1) {
      const f = frames[i];
      const from = i === frames.length - 1 ? f.index : f.index + 1;
      for (const row of (f.rows ?? []).slice(Math.max(0, from))) out.push(row);
    }
    return clone(out);
  }

  // ------------------------------------------------------------
  // Store: this browser only, per world and GM user
  // ------------------------------------------------------------
  const mem = {
    pending: new Map(),      // sourceId -> record (events this GM started and has not seen end)
    prompted: new Set(),     // sourceIds waiting for the GM's answer (they do not start meanwhile)
    restoring: new Set(),    // sourceIds being undone right now
    ended: null,             // the last event this GM ended with End, if it changed something
    notices: new Map(),      // notice id -> element
    loaded: false
  };

  function storeKey() {
    return `${STORE_PREFIX}.${game.world?.id ?? "world"}.${game.user?.id ?? "user"}`;
  }

  function storage() {
    try { return globalThis.localStorage ?? null; } catch (_) { return null; }
  }

  function persist() {
    const ls = storage();
    if (!ls || !game.user?.isGM) return;
    try {
      if (!mem.pending.size) { ls.removeItem(storeKey()); return; }
      ls.setItem(storeKey(), JSON.stringify({ v: 1, pending: Object.fromEntries(mem.pending) }));
    } catch (e) {
      console.warn(INSTALL_TAG, "Could not keep the event note in this browser.", e);
    }
  }

  function readStore() {
    const ls = storage();
    if (!ls) return {};
    try {
      const raw = ls.getItem(storeKey());
      const data = raw ? JSON.parse(raw) : null;
      return data?.v === 1 && data.pending && typeof data.pending === "object" ? data.pending : {};
    } catch (_) {
      return {};
    }
  }

  // ------------------------------------------------------------
  // Noting the state (GM)
  // ------------------------------------------------------------
  function gameState() { return ES().GameState ?? null; }

  function sceneByRef(ref) {
    const raw = String(ref ?? "").trim();
    if (!raw) return null;
    const id = raw.startsWith("Scene.") ? raw.slice(6) : raw;
    return game.scenes?.get(id)
      ?? game.scenes?.find((s) => s.name === raw)
      ?? game.scenes?.find((s) => String(s.flags?.[MOD]?.oniFabula?.general?.navigationName ?? "") === raw)
      ?? null;
  }

  // The event's own scene, the scene it plays on, and every scene a Change
  // Scene row of it goes to.
  function involvedScenes(rows, ...sceneIds) {
    const ids = new Set(sceneIds.filter(Boolean).map(String));
    try {
      ES().EventRegistry?.walkRows?.(rows, (row) => {
        if (row?.type !== "changeScene") return;
        const s = sceneByRef(row.scene);
        if (s) ids.add(s.id);
      });
    } catch (_) { /* rows the registry cannot walk: the scenes above */ }
    return [...ids];
  }

  function partyActorIds() {
    const GS = gameState();
    const ids = new Set();
    const pa = GS?.partyActor?.();
    if (pa) ids.add(pa.id);
    try { for (const a of GS?.partyMembers?.() ?? []) ids.add(a.id); } catch (_) {}
    try { for (const id of globalThis.FUCompanion?.api?.Spectator?.partyActorIds?.() ?? []) ids.add(id); } catch (_) {}
    return ids;
  }

  function tokenState(t) {
    const f = t.flags?.[MOD] ?? {};
    const out = {
      x: Math.round(Number(t.x) || 0), y: Math.round(Number(t.y) || 0), hidden: !!t.hidden,
      alpha: Number(t.alpha ?? 1), rotation: Number(t.rotation ?? 0), elevation: Number(t.elevation ?? 0),
      src: String(t.texture?.src ?? ""), sx: Number(t.texture?.scaleX ?? 1), sy: Number(t.texture?.scaleY ?? 1),
      f: {}
    };
    for (const k of TOKEN_FLAGS) if (f[k] !== undefined) out.f[k] = clone(f[k]);
    return out;
  }

  function sceneState(scene, partyIds) {
    const tokens = {};
    const spread = [];
    for (const t of scene.tokens ?? []) {
      const f = t.flags?.[MOD] ?? {};
      if (f.spreadParty?.party) { spread.push(t.id); continue; }
      if (t.actorId && partyIds.has(t.actorId)) continue;   // the party: noted on its own
      if (f.fieldMonster) continue;                          // field monsters move on their own
      tokens[t.id] = tokenState(t);
    }
    const tiles = {};
    for (const t of scene.tiles ?? []) {
      tiles[t.id] = { hidden: !!t.hidden, alpha: Number(t.alpha ?? 1), src: String(t.texture?.src ?? "") };
    }
    return { tokens, tiles, spread };
  }

  // Where the party token stands: on the event's scenes if it is there, else
  // the active scene, else anywhere.
  function partyPlace(pa, preferIds) {
    const scenes = [...(preferIds ?? []).map((id) => game.scenes?.get(id)), game.scenes?.active, ...(game.scenes ?? [])].filter(Boolean);
    for (const s of scenes) {
      const t = s.tokens?.find?.((d) => d.actorId === pa.id && !d.flags?.[MOD]?.spreadParty);
      if (!t) continue;
      const g = Number(s.grid?.size ?? 100) || 100;
      return {
        sceneId: s.id, x: Math.round(t.x), y: Math.round(t.y),
        cx: Math.round(t.x + (Number(t.width ?? 1) * g) / 2), cy: Math.round(t.y + (Number(t.height ?? 1) * g) / 2),
        hidden: !!t.hidden, alpha: Number(t.alpha ?? 1), home: t.flags?.[MOD]?.spreadPartyHome !== undefined
      };
    }
    return null;
  }

  // Cheap prints of what the Undo does not put back, to say so.
  function extrasOf(pa) {
    const GS = gameState();
    let zenit = null;
    let items = null;
    try { zenit = Number(pa.system?.props?.zenit ?? 0); } catch (_) {}
    try { items = (GS?.partyItems?.() ?? []).map((i) => `${i.key}:${i.qty}`).sort().join("|"); } catch (_) {}
    return { zenit, items };
  }

  function capture(sceneIds) {
    const pa = gameState()?.partyActor?.();
    if (!pa) return null;
    const props = pa.system?.props ?? {};
    const fu = pa.flags?.[MOD] ?? {};
    const partyIds = partyActorIds();
    const scenes = {};
    for (const id of sceneIds) {
      const s = game.scenes?.get(id);
      if (s) scenes[id] = sceneState(s, partyIds);
    }
    const flags = {};
    for (const k of STORY_FLAGS) if (fu[k] !== undefined) flags[k] = clone(fu[k]);
    return {
      partyActorId: pa.id,
      switches: clone(props[SWITCH_TABLE] ?? {}),
      variables: clone(props[VARIABLE_TABLE] ?? {}),
      flags,
      party: partyPlace(pa, sceneIds),
      scenes,
      extras: extrasOf(pa)
    };
  }

  function liveFor(rec) {
    return capture(Object.keys(rec?.snap?.scenes ?? {}));
  }

  function sourceName(doc) {
    const f = doc?.flags?.[MOD] ?? {};
    return String(doc?.name || f.townName || f.m2name || f.eventsName || f.draftName
      || doc?.flags?.["monks-active-tiles"]?.name || "").trim() || (doc?.documentName === "Token" ? "NPC" : "Event tile");
  }

  // ------------------------------------------------------------
  // The engine's calls (event-executeCore.js, GM running an event)
  // ------------------------------------------------------------
  // At the start of a run. carry: the record of the run this one carries on
  // (Continue from a GM pause): its note from before the first start stays.
  function begin({ sceneId, playSceneId, sourceId, doc, data, carry = null } = {}) {
    try {
      if (!game.user?.isGM) return;
      const id = String(sourceId || "");
      if (!id) return;
      let rec = carry ? clone(carry) : null;
      if (!rec) {
        const snap = capture(involvedScenes(data?.eventRows ?? [], sceneId, playSceneId, canvas?.scene?.id));
        if (!snap) return;   // no party: nothing an Undo could put back
        rec = {
          v: 1, sourceId: id, sceneId: String(sceneId || ""), name: sourceName(doc),
          startMode: String(data?.startMode ?? ""), userId: game.user.id,
          startedAt: Date.now(), snap, restart: null
        };
      }
      rec.runAt = Date.now();
      rec.progress = null;
      mem.pending.set(id, rec);
      persist();
    } catch (e) {
      console.warn(INSTALL_TAG, "Could not note the event's state; it runs without recovery.", e);
    }
  }

  function isRestartRow(row) {
    return RESTART_TYPES.has(String(row?.type ?? ""));
  }

  // A GM pause was reached: from here the event can carry on.
  function restartPoint(sourceId, rows, stageId, label = "") {
    const rec = mem.pending.get(String(sourceId || ""));
    if (!rec || !Array.isArray(rows) || !rows.length) return;
    rec.restart = { rows, stageId: String(stageId || ""), label: String(label || ""), at: Date.now() };
    persist();
  }

  function progress(sourceId, info) {
    const rec = mem.pending.get(String(sourceId || ""));
    if (!rec || !info) return;
    const place = Number.isFinite(info.index) && Number.isFinite(info.total) ? `${info.index + 1}/${info.total} ` : "";
    rec.progress = `${place}${info.label ?? ""}`.trim() || null;
  }

  // At the end of a run.
  //   outcome "done"      finished (or a row failed): nothing to recover
  //   outcome "ended"     ended early. reason "timeout" (the lock's safety
  //                       limit, nobody chose it): offered now. Anything else
  //                       is the GM's End: kept as the GM left it.
  function finish(sourceId, { outcome = "done", reason = null } = {}) {
    const id = String(sourceId || "");
    const rec = mem.pending.get(id);
    if (!rec) return;
    if (outcome === "ended" && reason === "timeout") {
      persist();
      showPrompt(rec);
      return;
    }
    mem.pending.delete(id);
    persist();
    if (outcome !== "ended") return;
    let diff = null;
    try { diff = compare(rec.snap, liveFor(rec)); } catch (_) {}
    if (!hasChanges(diff)) return;
    mem.ended = { ...rec, diff };
    showEnded(mem.ended);
  }

  // Not while the GM has not answered for it, or while it is being undone.
  function blocks(sourceId) {
    const id = String(sourceId || "");
    return mem.prompted.has(id) || mem.restoring.has(id);
  }

  // ------------------------------------------------------------
  // Putting the state back (GM)
  // ------------------------------------------------------------
  async function restoreStory(pa, snap) {
    const GS = gameState();
    // Switches, variables and event memory, as GameState.restore does them.
    if (GS?.restore) {
      const ok = await GS.restore({ partyActorId: snap.partyActorId, switches: snap.switches, variables: snap.variables, memory: snap.flags?.eventState ?? {} });
      if (!ok) throw new Error("switches could not be put back");
    } else {
      await pa.update({ [`system.props.${SWITCH_TABLE}`]: snap.switches ?? {}, [`system.props.${VARIABLE_TABLE}`]: snap.variables ?? {} });
    }

    // Quests, evidence, the clock: replaced, as a save load does (an update merges).
    const holdQuests = globalThis.FU?.Quests?.hold;
    const held = typeof holdQuests === "function" ? Promise.resolve(holdQuests()).catch(() => null) : null;
    const release = held ? await Promise.race([held, new Promise((r) => setTimeout(() => r(null), 5000))]) : null;
    if (held && typeof release !== "function") held.then((r) => { if (typeof r === "function") r(); });
    try {
      for (const k of STORY_FLAGS) {
        if (k === "eventState") continue;
        const now = pa.flags?.[MOD]?.[k];
        if (now === undefined || stable(now) === stable(snap.flags?.[k])) continue;
        await pa.update({ [`flags.${MOD}.-=${k}`]: null }, { fuTimeInternal: true });
      }
      const put = {};
      for (const k of STORY_FLAGS) {
        if (k === "eventState" || snap.flags?.[k] === undefined) continue;
        if (stable(pa.flags?.[MOD]?.[k]) === stable(snap.flags[k])) continue;
        put[`flags.${MOD}.${k}`] = snap.flags[k];
      }
      if (Object.keys(put).length) await pa.update(put);
    } finally {
      if (typeof release === "function") release();
    }
  }

  async function restoreScene(scene, st) {
    const updates = [];
    for (const [id, want] of Object.entries(st.tokens ?? {})) {
      const doc = scene.tokens?.get(id);
      if (!doc) continue;
      const now = tokenState(doc);
      const u = {};
      for (const k of ["x", "y", "hidden", "alpha", "rotation", "elevation"]) if (stable(now[k]) !== stable(want[k])) u[k] = want[k];
      if (now.src !== want.src && want.src) u["texture.src"] = want.src;
      if (now.sx !== want.sx) u["texture.scaleX"] = want.sx;
      if (now.sy !== want.sy) u["texture.scaleY"] = want.sy;
      for (const k of TOKEN_FLAGS) {
        if (want.f?.[k] !== undefined) { if (stable(now.f?.[k]) !== stable(want.f[k])) u[`flags.${MOD}.${k}`] = want.f[k]; }
        else if (now.f?.[k] !== undefined) u[`flags.${MOD}.-=${k}`] = null;
      }
      if (Object.keys(u).length) updates.push({ _id: id, ...u });
    }
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates, { animate: false });

    // Party members the event spread out on the map go.
    const keep = new Set(st.spread ?? []);
    const copies = (scene.tokens?.contents ?? []).filter((t) => t.flags?.[MOD]?.spreadParty?.party && !keep.has(t.id)).map((t) => t.id);
    if (copies.length) await scene.deleteEmbeddedDocuments("Token", copies).catch(() => {});

    const tiles = [];
    for (const [id, want] of Object.entries(st.tiles ?? {})) {
      const doc = scene.tiles?.get(id);
      if (!doc) continue;
      const u = {};
      if (!!doc.hidden !== want.hidden) u.hidden = want.hidden;
      if (Number(doc.alpha ?? 1) !== want.alpha) u.alpha = want.alpha;
      if (want.src && String(doc.texture?.src ?? "") !== want.src) u["texture.src"] = want.src;
      if (Object.keys(u).length) tiles.push({ _id: id, ...u });
    }
    if (tiles.length) await scene.updateEmbeddedDocuments("Tile", tiles, { animate: false });
  }

  async function waitForCanvas(sceneId, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (canvas?.ready && canvas.scene?.id === sceneId) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  async function restoreParty(pa, place) {
    if (!place) return;
    const dest = game.scenes?.get(place.sceneId);
    if (!dest) return;
    const here = dest.tokens?.find?.((t) => t.actorId === pa.id && !t.flags?.[MOD]?.spreadParty) ?? null;
    if (here) {
      const u = { x: place.x, y: place.y, hidden: place.hidden, alpha: place.alpha };
      if (!place.home && here.flags?.[MOD]?.spreadPartyHome !== undefined) u[`flags.${MOD}.-=spreadPartyHome`] = null;
      await here.update(u, { animate: false });
      for (const s of game.scenes ?? []) {
        if (s.id === dest.id) continue;
        const stray = s.tokens?.filter?.((t) => t.actorId === pa.id) ?? [];
        if (stray.length) await s.deleteEmbeddedDocuments("Token", stray.map((t) => t.id)).catch(() => {});
      }
      if (game.scenes.active?.id !== dest.id) await dest.activate();
    } else {
      const from = (game.scenes?.contents ?? []).find((s) => s.tokens?.some?.((t) => t.actorId === pa.id)) ?? game.scenes?.active ?? null;
      const TP = globalThis.TeleporterSystem?.api;
      if (TP?.executeCrossSceneTeleport) {
        await TP.executeCrossSceneTeleport(pa.id, from?.id ?? null, dest.id, place.cx, place.cy);
      } else {
        if (from) {
          const old = from.tokens.filter((t) => t.actorId === pa.id);
          if (old.length) await from.deleteEmbeddedDocuments("Token", old.map((t) => t.id)).catch(() => {});
        }
        const proto = (await pa.getTokenDocument({ x: place.x, y: place.y })).toObject();
        await dest.createEmbeddedDocuments("Token", [{ ...proto, x: place.x, y: place.y }]);
        await dest.activate();
      }
    }
    // The GM's own view follows, so what comes next acts on this map.
    if (canvas?.scene?.id !== dest.id) { try { await dest.view(); } catch (_) {} }
    await waitForCanvas(dest.id);
  }

  // Put back what the record noted, then let the event start again.
  async function undo(rec, { rearm = true } = {}) {
    const id = String(rec?.sourceId || "");
    const snap = rec?.snap;
    if (!id || !snap) return { ok: false, error: "nothing noted" };
    const pa = game.actors?.get(snap.partyActorId);
    if (!pa) return { ok: false, error: "the party it noted is gone" };
    if (gameState()?.partyActor?.()?.id !== pa.id) return { ok: false, error: "another party is playing now" };
    if (ES().Flow?.state?.running?.has?.(id)) return { ok: false, error: "it is running again" };

    mem.restoring.add(id);
    let out = { ok: true };
    try {
      await restoreStory(pa, snap);
      for (const [sceneId, st] of Object.entries(snap.scenes ?? {})) {
        const scene = game.scenes?.get(sceneId);
        if (scene) await restoreScene(scene, st);
      }
      await restoreParty(pa, snap.party);
      try { await globalThis.FU?.Time?.applyRoutines?.("event-recovery"); } catch (_) {}
    } catch (e) {
      console.error(INSTALL_TAG, "Undo failed.", e);
      out = { ok: false, error: String(e?.message ?? e) };
    } finally {
      mem.pending.delete(id);
      mem.prompted.delete(id);
      mem.restoring.delete(id);
      persist();
    }
    if (rearm) ES().Core?.rearm?.(id, rec.sceneId);
    return out;
  }

  // Carry on from the GM pause it reached.
  async function carryOn(rec) {
    const id = String(rec?.sourceId || "");
    const r = rec?.restart;
    if (!id || !r?.rows?.length) return { ok: false, error: "no GM pause was reached" };
    const stage = game.scenes?.get(r.stageId) ?? null;
    if (stage && canvas?.scene?.id !== stage.id) {
      try { await stage.view(); } catch (_) {}
      await waitForCanvas(stage.id);
    }
    mem.prompted.delete(id);
    const core = ES().Core;
    if (!core?.resume) return { ok: false, error: "engine without resume" };
    // The resumed run notes itself (begin with carry): the note from before
    // the first start stays, so an Undo later still goes all the way back.
    const result = await core.resume({ sceneId: rec.sceneId, tileId: id, rows: r.rows, stageId: r.stageId, carry: rec });
    return result?.ok ? { ok: true } : { ok: false, error: result?.reason ?? "it did not start" };
  }

  // No undo: whatever was out of a spread party goes back into one party token.
  async function tidyParties(rec) {
    for (const sceneId of Object.keys(rec?.snap?.scenes ?? {})) {
      try { await ES().RowsToken?.tidyParty?.(game.scenes?.get(sceneId)); } catch (e) { console.warn(INSTALL_TAG, "Could not gather the party.", e); }
    }
  }

  // The players' clients still count a cut-off event as running (the GM who ran it never said "done"), and
  // would not start it again before their own reload. Its story is over here: let go of it on every client.
  function release(rec) {
    try { ES().Core?.rearm?.(String(rec?.sourceId || ""), rec?.sceneId ?? null, { keepStep: true }); }
    catch (e) { console.warn(INSTALL_TAG, "Could not release the event on the clients.", e); }
  }

  function keep(rec) {
    const id = String(rec?.sourceId || "");
    tidyParties(rec);
    mem.pending.delete(id);
    mem.prompted.delete(id);
    persist();
    release(rec);
  }

  // ------------------------------------------------------------
  // GM panels (in the event chip's corner)
  // ------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .oni-recovery .oni-recovery-buttons { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .oni-recovery .oni-recovery-line { margin-top: 3px; font-size: 12px; opacity: .85; white-space: normal; }
      .oni-recovery button.oni-rec-btn {
        width: auto; flex: 0 0 auto; margin: 0; padding: 0 10px; height: 26px; line-height: 24px;
        border: 1px solid #9b7040; border-radius: 6px; background: linear-gradient(180deg, #7a5230 0%, #5c3818 100%);
        color: #f4e8c0; font-family: inherit; font-size: 12px; cursor: pointer;
      }
      .oni-recovery button.oni-rec-btn:hover { border-color: #f4d488; box-shadow: 0 0 0 1px #f4d488; }
      .oni-recovery button.oni-rec-btn.is-main { background: linear-gradient(180deg, #2f6a3a 0%, #1d4a25 100%); }
      .oni-recovery button.oni-rec-btn:disabled { opacity: .5; cursor: default; }
    `;
    document.head.appendChild(style);
  }

  function notice(id, el) {
    const old = mem.notices.get(id);
    if (old) { old.remove(); mem.notices.delete(id); }
    if (!el) return;
    ensureStyle();
    const chip = ES().GmChip;
    if (chip?.notice) chip.notice(el);
    else document.body.appendChild(el);
    mem.notices.set(id, el);
  }

  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  }

  function panel({ cls, title, name, lines, buttons }) {
    const el = document.createElement("div");
    el.className = `oni-chip oni-recovery ${cls}`;
    const head = document.createElement("div");
    head.className = "oni-chip-title";
    head.append(document.createTextNode(`${title}: `));
    const strong = document.createElement("strong");
    strong.textContent = name;
    head.appendChild(strong);
    el.appendChild(head);
    for (const text of lines.filter(Boolean)) {
      const line = document.createElement("div");
      line.className = "oni-recovery-line";
      line.textContent = text;
      el.appendChild(line);
    }
    const row = document.createElement("div");
    row.className = "oni-recovery-buttons";
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `oni-rec-btn${b.main ? " is-main" : ""}`;
      btn.dataset.action = b.action;
      btn.textContent = b.label;
      if (b.hint) btn.title = b.hint;
      btn.addEventListener("click", async () => {
        for (const x of row.querySelectorAll("button")) x.disabled = true;
        try { await b.run(); } catch (e) { console.error(INSTALL_TAG, `${b.label} failed.`, e); }
      });
      row.appendChild(btn);
    }
    el.appendChild(row);
    el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    return el;
  }

  function report(label, r) {
    if (r?.ok) return;
    ui.notifications?.warn?.(`Event recovery: ${label} did not work (${r?.error ?? "unknown"}).`);
  }

  function showPrompt(rec) {
    const id = rec.sourceId;
    let diff = null;
    try { diff = compare(rec.snap, liveFor(rec)); } catch (_) {}
    mem.prompted.add(id);
    const stepIn = rec.startMode === "stepIn";
    const buttons = [];
    if (rec.restart?.rows?.length) {
      buttons.push({ action: "continue", label: "Continue from the GM pause", main: true,
        hint: "Plays the event on from its GM pause, with everything it did up to there kept.",
        run: async () => { notice(`rec:${id}`, null); const r = await carryOn(rec); report("Continue", r); if (!r?.ok && mem.pending.has(id)) showPrompt(rec); } });
    }
    buttons.push({ action: "undo", label: stepIn ? "Undo and play again" : "Undo it", main: !rec.restart,
      hint: "Puts back what it changed: switches, variables, quests, evidence, the clock, NPCs and the party's place, as just before it started."
        + (stepIn ? " Then it plays again from the start." : ""),
      run: async () => { notice(`rec:${id}`, null); const r = await undo(rec); report("Undo", r); } });
    buttons.push({ action: "keep", label: "Keep changes",
      hint: "Nothing is undone. It plays again only by its own rules (a step-in event: once the party leaves its area and comes back).",
      run: async () => { notice(`rec:${id}`, null); keep(rec); } });
    const where = rec.progress ? `Cut off at row ${rec.progress}` : "Cut off while running";
    notice(`rec:${id}`, panel({
      cls: "oni-recovery-prompt",
      title: "Interrupted event",
      name: rec.name,
      lines: [`${where}, ${ago(rec.runAt ?? rec.startedAt)}.`,
        diff && hasChanges(diff) ? `Changed so far: ${describe(diff)}.` : "",
        diff?.extras?.length ? `Not undone: ${diff.extras.join(" and ")} (check the party).` : "",
        rec.restart ? "It had reached its GM pause." : ""],
      buttons
    }));
  }

  function showEnded(rec) {
    const id = `ended:${rec.sourceId}`;
    let timer = null;
    const close = () => { clearTimeout(timer); notice(id, null); };
    notice(id, panel({
      cls: "oni-recovery-ended",
      title: "Ended early",
      name: rec.name,
      lines: [`It had changed: ${describe(rec.diff)}.`, rec.diff?.extras?.length ? `Not undone: ${rec.diff.extras.join(" and ")}.` : ""],
      buttons: [
        { action: "undo", label: "Undo it",
          hint: "Puts back what it changed, as just before it started." + (rec.startMode === "stepIn" ? " A step-in event can then play again." : ""),
          run: async () => { close(); mem.ended = null; const r = await undo(rec); report("Undo", r); } },
        { action: "keep", label: "OK", main: true, run: async () => close() }
      ]
    }));
    timer = setTimeout(close, ENDED_NOTICE_MS);
  }

  // ------------------------------------------------------------
  // The next GM load
  // ------------------------------------------------------------
  async function settle() {
    for (let i = 0; i < 100; i += 1) {
      try { await gameState()?.refresh?.(); } catch (_) {}
      if (canvas?.ready && gameState()?.partyActor?.()) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  async function checkOnLoad() {
    if (!game.user?.isGM || mem.loaded) return;
    mem.loaded = true;
    const stored = readStore();
    const mine = Object.values(stored).filter((r) => r?.userId === game.user.id && r?.sourceId && r?.snap);
    if (!mine.length) return;
    await settle();
    for (const rec of mine) {
      const id = rec.sourceId;
      if (ES().Flow?.state?.running?.has?.(id) || mem.pending.has(id)) continue;
      const scene = game.scenes?.get(rec.sceneId);
      const source = scene?.tiles?.get(id) ?? scene?.tokens?.get(id) ?? null;
      if (!source || gameState()?.partyActor?.()?.id !== rec.snap.partyActorId) {
        console.info(INSTALL_TAG, "An interrupted event's note no longer fits this world; dropped.", { id, name: rec.name });
        continue;
      }
      mem.pending.set(id, rec);
      let diff = null;
      try { diff = compare(rec.snap, liveFor(rec)); } catch (_) {}
      if (diff && !hasChanges(diff)) {
        mem.pending.delete(id);
        await tidyParties(rec);
        ES().Core?.rearm?.(id, rec.sceneId);
        ui.notifications?.info?.(`"${rec.name}" was cut off before it changed anything. It can start again.`);
        continue;
      }
      showPrompt(rec);
    }
    persist();
  }

  // A load or a New Game replaces the state: nothing to recover any more.
  function dropAll(why) {
    if (!mem.pending.size && !mem.ended && !mem.notices.size && !mem.prompted.size) return;
    console.info(INSTALL_TAG, `Event notes dropped (${why}).`);
    for (const [id, rec] of [...mem.pending]) {
      // A run still going after a load (an eager step-in tile the load made
      // available started halfway through it): what stood before it is gone;
      // its Undo goes back to the state as loaded.
      if (ES().Flow?.state?.running?.has?.(id)) {
        try { rec.snap = capture(Object.keys(rec.snap?.scenes ?? {})) ?? rec.snap; } catch (_) {}
        continue;
      }
      mem.pending.delete(id);
      release(rec);
    }
    mem.prompted.clear();
    mem.ended = null;
    for (const id of [...mem.notices.keys()]) notice(id, null);
    persist();
  }

  Hooks.on("fuSaveApplied", () => dropAll("a save was loaded"));
  Hooks.on("fuCleanStart", () => dropAll("New Game"));
  Hooks.on("oniEventProgress", (info = {}) => progress(info.sourceId, info));
  Hooks.once("ready", () => { if (game.user?.isGM) checkOnLoad(); });
  // A reload keeps the latest row reached (a crash keeps the last write).
  globalThis.addEventListener?.("pagehide", () => { if (mem.pending.size) persist(); });

  window.oni.EventSystem.Recovery = {
    installed: true,
    begin,
    finish,
    blocks,
    isRestartRow,
    restartPoint,
    continuationOf,
    undo,
    carryOn,
    keep,
    // Shows the last "Ended early" note again (it goes after a minute).
    reopen() { if (mem.ended) { showEnded(mem.ended); return true; } return false; },
    // Read-only, for the console and tests.
    state() {
      return {
        pending: [...mem.pending.values()].map((r) => ({ sourceId: r.sourceId, name: r.name, startedAt: r.startedAt, progress: r.progress ?? null, restart: !!r.restart })),
        prompted: [...mem.prompted], restoring: [...mem.restoring], ended: mem.ended ? { sourceId: mem.ended.sourceId, name: mem.ended.name } : null,
        notices: [...mem.notices.keys()]
      };
    },
    check(sourceId) {
      const rec = mem.pending.get(String(sourceId || "")) ?? mem.ended;
      return rec ? compare(rec.snap, liveFor(rec)) : null;
    },
    _pure: { stable, tableMap, compare, hasChanges, describe, continuationOf },
    _mem: mem,
    _checkOnLoad: checkOnLoad,
    _readStore: readStore
  };

  console.debug(INSTALL_TAG, "Installed. API: window.oni.EventSystem.Recovery");
})();
