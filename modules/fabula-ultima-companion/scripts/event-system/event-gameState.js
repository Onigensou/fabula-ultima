/**
 * [ONI] Event System — Game State (switches, variables, event memory)
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-gameState.js
 *
 * What this does:
 * - Reads and writes the progress an event can test and change. All of it
 *   lives on the CURRENT PARTY's database actor, so each party keeps its own
 *   and the save system already carries it:
 *     switches    system.props.global_switch_table    (Name, State on/off)
 *     variables   system.props.global_variable_table  (Name, Value)
 *     memory      flags.fabula-ultima-companion.eventState.<scene>.<event>
 *                 { runs, erased, self: { A, B, C, D } }
 *   The two tables are the ones on the database sheet: a GM can read and fix
 *   them by hand. The memory is per event ("this chest was opened"), far too
 *   many entries for a sheet table, so it sits in a flag.
 * - Names are matched loosely: "Festival Score" and "festival_score" are one.
 * - Reading works on every client. Only a GM writes.
 * - Fires the hook "oniGameStateChanged" when any of it changes, so event
 *   prompts appear and disappear with it (a switch flipped, a save loaded).
 *
 * Exposes API to:
 *   window.oni.EventSystem.GameState   (also window.oni.GameState)
 *
 * Requires:
 * - event-constants.js, event-logic.js
 * - scripts/db-resolver.js (FUCompanion.api.getCurrentGameDb)
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][GameState]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.GameState?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const C = window.oni.EventSystem.Constants;
  const Logic = window.oni.EventSystem.Logic;
  if (!C || !Logic) {
    console.error(INSTALL_TAG, "Missing Constants or Logic. Check load order.");
    return;
  }

  const MODULE_ID = C.MODULE_ID || "fabula-ultima-companion";

  const SWITCH_TABLE = "global_switch_table";
  const SWITCH_NAME = "global_switch_name";
  const SWITCH_STATE = "global_switch_boolean";

  const VARIABLE_TABLE = "global_variable_table";
  const VARIABLE_NAME = "global_variable_name";
  const VARIABLE_VALUE = "global_variable_value";

  const MEMORY_FLAG = "eventState";

  const store = {
    partyActorId: null,
    changeTimer: null
  };

  // ------------------------------------------------------------
  // The current party's database actor
  // ------------------------------------------------------------
  async function refresh() {
    try {
      const cache = await globalThis.FUCompanion?.api?.getCurrentGameDb?.();
      const next = cache?.db?.id ?? null;
      if (next !== store.partyActorId) {
        store.partyActorId = next;
        announceChange();
      }
    } catch (e) {
      console.warn(INSTALL_TAG, "Could not resolve the current party actor.", e);
    }
    return partyActor();
  }

  function partyActor() {
    return store.partyActorId ? (game.actors?.get(store.partyActorId) ?? null) : null;
  }

  // ------------------------------------------------------------
  // The party's name
  // ------------------------------------------------------------
  // In a game whose party names itself (GameProfile feature "partyNaming") the
  // name belongs to the playthrough: the prototype token and the placed party
  // tokens follow the actor, saves carry it, and New Game puts back the name
  // from before the first renaming (PARTY_NAME_FLAG). In any other game only
  // the Name Input row's own actor rename happens, as it always did, and no
  // load or New Game ever touches the name.
  const PARTY_NAME_FLAG = "partyNameDefault";
  const partyNaming = () => globalThis.FU?.GameProfile?.feature?.("partyNaming", false) === true;

  // The placed party tokens carry the party's name, except one that wears its
  // controller's: Movement Control gives the walking token the name and picture
  // of the hero (or player) who leads it.
  async function syncPartyTokens(party = partyActor()) {
    if (!party || !partyNaming()) return 0;
    const led = new Set([...(game.actors?.contents ?? []).filter(a => a.id !== party.id), ...(game.users?.contents ?? [])].map(x => x.name));
    let changed = 0;
    for (const scene of game.scenes?.contents ?? []) {
      const updates = (scene.tokens?.contents ?? [])
        .filter(t => t.actorId === party.id && t.name !== party.name && !led.has(t.name))
        .map(t => ({ _id: t.id, name: party.name }));
      if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);
      changed += updates.length;
    }
    return changed;
  }

  async function renameParty(name, party = partyActor()) {
    if (!party || !String(name ?? "").trim()) return false;
    if (!partyNaming()) {
      await party.update({ name });
      return true;
    }
    const next = String(name).trim();
    const update = {};
    if (next !== party.name) {
      update.name = next;
      if (party.flags?.[MODULE_ID]?.[PARTY_NAME_FLAG] === undefined) update[`flags.${MODULE_ID}.${PARTY_NAME_FLAG}`] = party.name;
    }
    if (party.prototypeToken?.name !== next) update["prototypeToken.name"] = next;
    if (Object.keys(update).length) await party.update(update);
    await syncPartyTokens(party);
    return true;
  }

  // New Game: the name from before the first renaming.
  async function resetPartyName(party = partyActor()) {
    const base = party?.flags?.[MODULE_ID]?.[PARTY_NAME_FLAG];
    if (!partyNaming() || base === undefined) return false;
    await renameParty(base, party);
    await party.update({ [`flags.${MODULE_ID}.-=${PARTY_NAME_FLAG}`]: null });
    return true;
  }

  function table(name) {
    return partyActor()?.system?.props?.[name] ?? {};
  }

  function memoryRoot() {
    return partyActor()?.flags?.[MODULE_ID]?.[MEMORY_FLAG] ?? {};
  }

  // ------------------------------------------------------------
  // Reading (every client)
  // ------------------------------------------------------------
  function getSwitch(name) {
    const tbl = table(SWITCH_TABLE);
    const key = Logic.findTableKey(tbl, SWITCH_NAME, name);
    return key === null ? false : Logic.isOn(tbl[key]?.[SWITCH_STATE]);
  }

  function getVariable(name) {
    const tbl = table(VARIABLE_TABLE);
    const key = Logic.findTableKey(tbl, VARIABLE_NAME, name);
    return key === null ? 0 : Logic.toNumber(tbl[key]?.[VARIABLE_VALUE], 0);
  }

  function switchNames() {
    return Logic.tableNames(table(SWITCH_TABLE), SWITCH_NAME);
  }

  function variableNames() {
    return Logic.tableNames(table(VARIABLE_TABLE), VARIABLE_NAME);
  }

  function getMemory(sceneId, sourceId) {
    const entry = memoryRoot()?.[String(sceneId || "")]?.[String(sourceId || "")] ?? {};
    return {
      runs: Logic.toNumber(entry.runs, 0),
      erased: entry.erased === true,
      self: { ...(entry.self ?? {}) },
      // The last Offer Item result: { items: [{ name, type }], verdict, at }
      offering: entry.offering && typeof entry.offering === "object" ? Logic.clone(entry.offering) : null
    };
  }

  // What a condition reads, for one event.
  // extra.controllerActor: the controller's character, resolved by the caller
  // (it takes an async lookup) when a check needs it.
  function readerFor(sceneId, sourceId, extra = {}) {
    const controller = extra?.controllerActor ?? null;
    return {
      switch: (name) => getSwitch(name),
      variable: (name) => getVariable(name),
      self: (slot) => getMemory(sceneId, sourceId).self?.[slot] === true,
      runs: () => getMemory(sceneId, sourceId).runs,
      erased: () => getMemory(sceneId, sourceId).erased,
      fabula: () => Logic.toNumber(controller?.system?.props?.fabula_point, 0),
      itemCount: (name) => bagCount(name),
      offering: () => getMemory(sceneId, sourceId).offering,
      zenit: (source) => zenitOf(source, controller),
      member: (name) => isMember(name),
      formTag: (tag, who) => partyFormTag(tag, who),
      // Time / weather (only games with the time system have a clock).
      timeContext: () => (globalThis.FU?.Time?.enabled ? globalThis.FU.Time.context() : null),
      // Quest log (only games with it).
      questStatus: (id) => (globalThis.FU?.Quests?.enabled ? globalThis.FU.Quests.status(id) : null),
      questObjective: (id, obj) => (globalThis.FU?.Quests?.enabled ? globalThis.FU.Quests.objective(id, obj)?.state ?? null : null)
    };
  }

  // Polymorph: is any / every active party member in a form carrying `tag`?
  // Blank tag = any form at all. Read through FUCompanion.api.polymorph.
  function partyFormTag(tag, who = "any") {
    const poly = globalThis.FUCompanion?.api?.polymorph;
    if (!poly) return false;
    const props = partyActor()?.system?.props ?? {};
    const members = [];
    for (let i = 1; i <= 4; i += 1) {
      const id = String(props[`member_id_${i}`] ?? "").replace(/^Actor\./, "").trim();
      const a = id ? game.actors?.get(id) : null;
      if (a) members.push(a);
    }
    if (!members.length) return false;
    const t = String(tag ?? "").trim().toLowerCase();
    const has = (a) => (t ? poly.hasTag(a, t) : poly.isTransformed(a));
    return who === "all" ? members.every(has) : members.some(has);
  }

  // ------------------------------------------------------------
  // What the party carries: the shared stash (items on the party database
  // actor) and each member's own inventory.
  // ------------------------------------------------------------
  // The party's member characters, in slot order (member_id_1..4).
  function partyMembers() {
    const party = partyActor();
    const props = party?.system?.props ?? {};
    const out = [];
    for (let i = 1; i <= 4; i += 1) {
      const id = String(props[`member_id_${i}`] ?? "").replace(/^Actor\./, "").trim();
      const a = id ? game.actors?.get(id) : null;
      if (a && a.id !== party?.id && !out.includes(a)) out.push(a);
    }
    return out;
  }

  // Only real carried items: no recipes, no skills that live inside gear.
  // Each entry says who holds it: owner (actor id), ownerName, stash (true =
  // the shared stash), equipped (worn / wielded by a member).
  // key = "<owner id>.<item id>", unique across the whole party.
  function itemsOf(actor, stash) {
    const out = [];
    for (const item of actor?.items ?? []) {
      const type = String(item?.system?.props?.item_type ?? "").trim().toLowerCase();
      if (!Logic.ITEM_TYPES[type]) continue;
      // Blank quantity = one piece. A stored 0 (or less) = none left: the
      // transfer core refuses to take it, so it is not offered or counted.
      const raw = item.system?.props?.item_quantity;
      const blank = raw === undefined || raw === null || String(raw).trim() === "";
      if (!blank && !(Logic.toNumber(raw, 1) > 0)) continue;
      const qty = Math.max(1, Math.round(Logic.toNumber(raw, 1)));
      out.push({
        key:`${actor.id}.${item.id}`,
        id: item.id,
        uuid: item.uuid,
        name: item.name,
        type,
        qty,
        img: item.img,
        owner: actor.id,
        ownerUuid: actor.uuid,
        ownerName: stash ? "Party Stash" : actor.name,
        stash,
        equipped: !stash && item.system?.props?.isEquipped === true,
        item
      });
    }
    return out;
  }

  // The shared stash only.
  function bagItems() {
    return itemsOf(partyActor(), true);
  }

  // The stash, then each member in slot order. Equipped gear included unless
  // { equipped: false }.
  function partyItems({ equipped = true } = {}) {
    const all = [...bagItems(), ...partyMembers().flatMap(a => itemsOf(a, false))];
    return equipped ? all : all.filter(i => !i.equipped);
  }

  // "Has item": everything the party owns, stash and every member, worn gear too.
  function bagCount(name) {
    const want = Logic.nameKey(name);
    if (!want) return 0;
    return partyItems().filter(i => Logic.nameKey(i.name) === want).reduce((n, i) => n + i.qty, 0);
  }

  function zenitOf(source, controller) {
    const props = (source === "controller" ? controller : partyActor())?.system?.props ?? {};
    return source === "total" ? partyTotalZenit(props) : Logic.toNumber(props.zenit, 0);
  }

  // Party Total, summed live: active (member_id_1-4) + reserve (bench_id_1-6)
  // wallets + the stash — the Party Menu's sum (party-menu-core getPartyRoster).
  // The stored total_zenit used to be stale between GM sheet opens.
  function partyTotalZenit(props) {
    const seen = new Set();
    let sum = Logic.toNumber(props.zenit, 0);
    for (const key of ["member_id_1", "member_id_2", "member_id_3", "member_id_4",
      "bench_id_1", "bench_id_2", "bench_id_3", "bench_id_4", "bench_id_5", "bench_id_6"]) {
      const raw = String(props[key] ?? "").trim();
      if (!raw) continue;
      const id = raw.startsWith("Actor.") ? raw.slice(6) : raw;
      const a = game.actors?.get(id) ?? game.actors?.getName?.(raw) ?? null;
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      sum += Logic.toNumber(a.system?.props?.zenit, 0);
    }
    return sum;
  }

  function isMember(name) {
    const want = Logic.nameKey(name);
    const props = partyActor()?.system?.props ?? {};
    if (!want) return false;
    for (let i = 1; i <= 4; i += 1) {
      if (Logic.nameKey(props[`member_name_${i}`]) === want) return true;
    }
    return false;
  }

  // ------------------------------------------------------------
  // Writing (GM)
  // ------------------------------------------------------------
  async function writableActor() {
    if (!game.user?.isGM) return null;
    return (await refresh()) ?? null;
  }

  // Switch and variable writes go one at a time. A new name takes the table's
  // next free row, so two new names written at the same moment both took the
  // same row and the first one was gone for good (12-28: a night at the inn
  // lost M2_RECEIPT_LEFT to rolandCaptured, 42 ms apart). Each write reads the
  // table only when its turn comes. A failed write never holds up the next.
  let tableWrites = Promise.resolve();
  function oneAtATime(write) {
    const turn = tableWrites.then(write);
    tableWrites = turn.catch(() => {});
    return turn;
  }

  // value: true | false | "toggle". Returns the new state, or null.
  function setSwitch(name, value) {
    return oneAtATime(() => writeSwitch(name, value));
  }
  async function writeSwitch(name, value) {
    const label = String(name ?? "").trim();
    const actor = await writableActor();
    if (!actor || !label) return null;

    const tbl = table(SWITCH_TABLE);
    const key = Logic.findTableKey(tbl, SWITCH_NAME, label);
    const current = key === null ? false : Logic.isOn(tbl[key]?.[SWITCH_STATE]);
    const next = value === "toggle" ? !current : !!value;
    const stored = next ? "on" : "off";

    if (key === null) {
      await actor.update({
        [`system.props.${SWITCH_TABLE}.${Logic.nextTableKey(tbl)}`]: {
          $deleted: false,
          [SWITCH_NAME]: label,
          [SWITCH_STATE]: stored
        }
      });
    } else if (current !== next) {
      await actor.update({ [`system.props.${SWITCH_TABLE}.${key}.${SWITCH_STATE}`]: stored });
    }

    return next;
  }

  // op: "set" | "add" | "sub". Returns the new value, or null.
  function setVariable(name, op, value) {
    return oneAtATime(() => writeVariable(name, op, value));
  }
  async function writeVariable(name, op, value) {
    const label = String(name ?? "").trim();
    const actor = await writableActor();
    if (!actor || !label) return null;

    const tbl = table(VARIABLE_TABLE);
    const key = Logic.findTableKey(tbl, VARIABLE_NAME, label);
    const current = key === null ? 0 : Logic.toNumber(tbl[key]?.[VARIABLE_VALUE], 0);
    const amount = Logic.toNumber(value, 0);

    let next = amount;
    if (op === "add") next = current + amount;
    else if (op === "sub") next = current - amount;

    // The sheet keeps a number field's value as text.
    if (key === null) {
      await actor.update({
        [`system.props.${VARIABLE_TABLE}.${Logic.nextTableKey(tbl)}`]: {
          $deleted: false,
          [VARIABLE_NAME]: label,
          [VARIABLE_VALUE]: String(next)
        }
      });
    } else if (current !== next) {
      await actor.update({ [`system.props.${VARIABLE_TABLE}.${key}.${VARIABLE_VALUE}`]: String(next) });
    }

    return next;
  }

  // The value as written on the sheet, text included (a party name from Name
  // Input). getVariable still reads numbers for conditions and maths.
  function getVariableText(name) {
    const tbl = table(VARIABLE_TABLE);
    const key = Logic.findTableKey(tbl, VARIABLE_NAME, name);
    return key === null ? "" : String(tbl[key]?.[VARIABLE_VALUE] ?? "");
  }

  // Store text as it is. Returns the text, or null.
  function setVariableText(name, text) {
    return oneAtATime(() => writeVariableText(name, text));
  }
  async function writeVariableText(name, text) {
    const label = String(name ?? "").trim();
    const actor = await writableActor();
    if (!actor || !label) return null;
    const value = String(text ?? "");
    const tbl = table(VARIABLE_TABLE);
    const key = Logic.findTableKey(tbl, VARIABLE_NAME, label);
    if (key === null) {
      await actor.update({
        [`system.props.${VARIABLE_TABLE}.${Logic.nextTableKey(tbl)}`]: { $deleted: false, [VARIABLE_NAME]: label, [VARIABLE_VALUE]: value }
      });
    } else if (String(tbl[key]?.[VARIABLE_VALUE] ?? "") !== value) {
      await actor.update({ [`system.props.${VARIABLE_TABLE}.${key}.${VARIABLE_VALUE}`]: value });
    }
    return value;
  }

  function memoryPath(sceneId, sourceId) {
    return `flags.${MODULE_ID}.${MEMORY_FLAG}.${sceneId}.${sourceId}`;
  }

  async function updateMemory(sceneId, sourceId, changes) {
    const scene = String(sceneId || "");
    const source = String(sourceId || "");
    const actor = await writableActor();
    if (!actor || !scene || !source) return false;

    const update = {};
    for (const [key, value] of Object.entries(changes)) {
      update[`${memoryPath(scene, source)}.${key}`] = value;
    }
    await actor.update(update);
    return true;
  }

  async function markRun(sceneId, sourceId) {
    return updateMemory(sceneId, sourceId, { runs: getMemory(sceneId, sourceId).runs + 1 });
  }

  async function erase(sceneId, sourceId) {
    return updateMemory(sceneId, sourceId, { erased: true });
  }

  // value: true | false | "toggle"
  async function setSelf(sceneId, sourceId, slot, value) {
    const key = Logic.SELF_SLOTS.includes(slot) ? slot : "A";
    const current = getMemory(sceneId, sourceId).self?.[key] === true;
    const next = value === "toggle" ? !current : !!value;
    await updateMemory(sceneId, sourceId, { [`self.${key}`]: next });
    return next;
  }

  // offering: { items: [{ name, type }], verdict }
  async function setOffering(sceneId, sourceId, offering) {
    const items = (Array.isArray(offering?.items) ? offering.items : [])
      .map(i => ({
        name: String(i?.name ?? ""),
        type: String(i?.type ?? ""),
        // Who gave it: the member's actor id + name, or the stash.
        from: String(i?.from ?? ""),
        fromId: String(i?.fromId ?? "")
      }));
    return updateMemory(sceneId, sourceId, {
      offering: { items, verdict: String(offering?.verdict ?? ""), at: Date.now() }
    });
  }

  async function resetEvent(sceneId, sourceId) {
    const scene = String(sceneId || "");
    const source = String(sourceId || "");
    const actor = await writableActor();
    if (!actor || !scene || !source) return false;

    if (memoryRoot()?.[scene]?.[source] === undefined) return true;
    await actor.update({ [`flags.${MODULE_ID}.${MEMORY_FLAG}.${scene}.-=${source}`]: null });
    return true;
  }

  // ------------------------------------------------------------
  // Snapshot / restore
  // For play-testing: take a snapshot before walking the party through
  // events, restore it after, and no test progress is left in the world.
  // ------------------------------------------------------------
  function snapshot() {
    return Logic.clone({
      partyActorId: store.partyActorId,
      switches: table(SWITCH_TABLE),
      variables: table(VARIABLE_TABLE),
      memory: memoryRoot()
    });
  }

  function restore(snap) {
    return oneAtATime(() => writeSnapshot(snap));
  }
  async function writeSnapshot(snap) {
    const actor = await writableActor();
    if (!actor || !snap) return false;
    if (snap.partyActorId && snap.partyActorId !== actor.id) {
      console.warn(INSTALL_TAG, "restore() refused: the snapshot is from another party.", {
        snapshot: snap.partyActorId,
        current: actor.id
      });
      return false;
    }

    // An update merges, so anything added since the snapshot is removed first.
    const wipe = {};
    for (const [name, saved] of [[SWITCH_TABLE, snap.switches], [VARIABLE_TABLE, snap.variables]]) {
      for (const key of Object.keys(table(name))) {
        if (!(key in (saved ?? {}))) wipe[`system.props.${name}.-=${key}`] = null;
      }
    }
    if (actor.flags?.[MODULE_ID]?.[MEMORY_FLAG] !== undefined) {
      wipe[`flags.${MODULE_ID}.-=${MEMORY_FLAG}`] = null;
    }
    if (Object.keys(wipe).length) await actor.update(wipe);

    const put = {
      [`system.props.${SWITCH_TABLE}`]: snap.switches ?? {},
      [`system.props.${VARIABLE_TABLE}`]: snap.variables ?? {}
    };
    // No memory in the snapshot means no flag at all, as before any event ran.
    if (Object.keys(snap.memory ?? {}).length) put[`flags.${MODULE_ID}.${MEMORY_FLAG}`] = snap.memory;

    await actor.update(put);
    return true;
  }

  // ------------------------------------------------------------
  // Telling the rest of the module
  // ------------------------------------------------------------
  // Several writes land together (a save being loaded); one hook covers them.
  function announceChange() {
    if (store.changeTimer) return;
    store.changeTimer = setTimeout(() => {
      store.changeTimer = null;
      try { Hooks.callAll("oniGameStateChanged"); } catch (_) {}
    }, 50);
  }

  function touchesGameState(changes) {
    const props = changes?.system?.props;
    if (props && (SWITCH_TABLE in props || VARIABLE_TABLE in props
      || `-=${SWITCH_TABLE}` in props || `-=${VARIABLE_TABLE}` in props)) return true;

    const flags = changes?.flags?.[MODULE_ID];
    return !!flags && (MEMORY_FLAG in flags || `-=${MEMORY_FLAG}` in flags);
  }

  Hooks.on("updateActor", (actor, changes) => {
    // The Current Game sheet now points at another party.
    if (changes?.system?.props && "game_id" in changes.system.props) {
      refresh();
      return;
    }
    if (actor?.id === store.partyActorId && touchesGameState(changes)) announceChange();
  });

  Hooks.once("ready", () => { refresh(); });
  Hooks.on("canvasReady", () => { refresh(); });

  const GameState = {
    installed: true,
    SWITCH_TABLE,
    VARIABLE_TABLE,
    MEMORY_FLAG,

    refresh,
    partyActor,
    partyNaming,
    renameParty,
    resetPartyName,
    syncPartyTokens,

    getSwitch,
    getVariable,
    getVariableText,
    setVariableText,
    switchNames,
    variableNames,
    getMemory,
    readerFor,
    bagItems,
    partyItems,
    partyMembers,
    bagCount,

    setSwitch,
    setOffering,
    setVariable,
    setSelf,
    markRun,
    erase,
    resetEvent,

    snapshot,
    restore,

    // Console helper: everything this party's events can read.
    dump() {
      return {
        party: partyActor()?.name ?? null,
        switches: Object.fromEntries(switchNames().map(n => [n, getSwitch(n)])),
        variables: Object.fromEntries(variableNames().map(n => [n, getVariable(n)])),
        memory: Logic.clone(memoryRoot())
      };
    }
  };

  window.oni.EventSystem.GameState = GameState;
  window.oni.GameState = GameState;

  console.debug(INSTALL_TAG, "Installed. API: window.oni.GameState");
})();
