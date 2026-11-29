// ============================================================================
// [TreasureRoulette] Flow • Foundry VTT v12
// ----------------------------------------------------------------------------
// The ONE orchestrator for a loot tile, start to finish. Runs on the primary GM
// and is AWAITED by the Dungeon Pathing controller, so the dungeon turn stays
// blocked until the whole reward sequence has played out:
//
//   1. resolve tile type -> RollTable + read the party's auto-route option
//   2. Skeletal Key?  (only when the party holds one)
//        no  -> Core.request({ award.mode: "deferred" })  -> winner locked, spin broadcast
//        yes -> Core.preparePool() -> spend 1 key -> PICKER screen
//               -> Core.lockPick() -> Core.playEverywhere() (reveal, no spin)
//   3. clear the tile through DP's own TileState   (reward is already committed)
//   4. await Net.waitBarrier(packet)               -> every client finished the reveal
//   5. RecipientUI  -> who gets it   (skipped when auto-route is ON)
//   6. AwardDispatcher.award()       -> grants, returns the granted instance uuid
//   7. EquipUI      -> equip now?    (equippable + a real party member only)
//   8. applyEquipmentSwap()
//   9. TR:COMPLETED
//
// AUTHORITY
// - Only the primary GM runs this (two GM clients are normal in a real session;
//   an ungated run rolls and awards twice).
// - Only the Movement Control MAIN CONTROLLER (or any GM) can touch the screens.
//   The picker is stricter: the controller alone (a hand-off mid-pick moves it),
//   and a GM only after pressing Take over. It also has no time limit.
//   Everyone else gets the same overlay in spectator state. The GM holds a
//   first-response-wins lock per screen so a GM click and a controller click
//   can't both resolve it.
//
// FAILURE POLICY
// Once a winner is locked the tile is consumed, and once a Skeletal Key is
// spent a winner WILL be locked — so from either point on the party MUST end up
// with the reward. Every await has a timeout and a safe default
// (the picker aside: it waits for the party), and the finally
// block locks a random pick (if a key was spent), clears the tile, and grants to
// Party Inventory if the flow died before awarding.
// ============================================================================

(() => {
  const KEY = "oni.TreasureRoulette.Flow";
  if (window[KEY]) {
    console.warn(`[TreasureRoulette][Flow] Already installed as window["${KEY}"].`);
    return;
  }

  const MODULE_ID = "fabula-ultima-companion";
  const SOCKET_CHANNEL = `module.${MODULE_ID}`;
  const TAG = "[TreasureRoulette][Flow]";

  // Screens are broadcast so spectators see the decision happen.
  const MSG_SHOW  = "ONI_TRF_SHOW";   // GM     -> all    { screen, requestId, payload, controllerUserId }
  const MSG_PICK  = "ONI_TRF_PICK";   // client -> GM     { screen, requestId, choice, userId }
  const MSG_AUTH  = "ONI_TRF_AUTH";   // GM     -> all    picker: { requestId, authority }
  const MSG_CONSIDER = "ONI_TRF_CONSIDER"; // picker -> all  { requestId, userId, tableResultId }
  const MSG_TAKE  = "ONI_TRF_TAKE";   // any GM -> GM     picker: { requestId, userId, take }
  const MSG_FAIL  = "ONI_TRF_FAIL";   // client -> GM     picker could not open
  const MSG_SYNC  = "ONI_TRF_SYNC";   // client -> GM     just loaded: is a picker open?
  const MSG_CLOSE = "ONI_TRF_CLOSE";  // GM     -> all    { screen, requestId, keep }
  const MSG_END   = "ONI_TRF_END";    // GM     -> all    { requestId }  sequence over: drop stage + dim

  // Screen budgets. On timeout we take the safe default rather than stall the turn.
  const RECIPIENT_TIMEOUT_MS  = 60000;
  const EQUIP_TIMEOUT_MS      = 45000;
  const KEY_PROMPT_TIMEOUT_MS = 30000;   // default: spin, key kept
  // The picker has no budget: it once ran out at 90 s while the party was still
  // talking, and took an item at random (session 2026-11-28).
  const PICKER_AUTHORITY_POLL_MS = 1500; // how soon a controller hand-off reaches an open picker

  const DEFAULT_POOL_SIZE = 8;
  const DEFAULT_SPIN_MS   = 6000;

  // Party option (Main Party actor, CSB select ON/OFF). ON = send everything
  // straight to Party Inventory and show no screens.
  const OPT_AUTO_ROUTE = "option_lootAutoRoute";

  // DP tile type key -> roulette config. lootKey indexes the scene's dungeon
  // config: flags.<MODULE_ID>.oniDungeon.loot.<lootKey>
  const DP_TYPE_CONFIG = Object.freeze({
    treasure:   { rouletteType: "Treasure",    lootKey: "treasure",   label: "Treasure"   },
    gold:       { rouletteType: "Zenit",       lootKey: "zenit",      label: "Zenit"      },
    weapon:     { rouletteType: "Weapon",      lootKey: "weapon",     label: "Weapon"     },
    armor:      { rouletteType: "Armor",       lootKey: "armor",      label: "Armor"      },
    accessory:  { rouletteType: "Accessories", lootKey: "accessory",  label: "Accessory"  },
    consumable: { rouletteType: "Consumable",  lootKey: "consumable", label: "Consumable" },
    item:       { rouletteType: "IP",          lootKey: "item",       label: "Item (IP)"  },
  });

  // Which slots an item type can occupy. Shields are off-hand only here — the
  // Dual Shieldbearer main-hand exception is a combat-card concern and would
  // just add a dead option to a loot prompt.
  const SLOTS_BY_ITEM_TYPE = Object.freeze({
    weapon:    ["main", "off"],
    shield:    ["off"],
    accessory: ["accessory1", "accessory2"],
    armor:     ["armor"],
  });

  // Short by design: these are tab labels in a narrow two-column grid, and
  // "Hand" is redundant next to a hand icon's worth of context.
  const SLOT_LABELS = Object.freeze({
    main: "Main",
    off: "Off",
    accessory1: "Acc 1",
    accessory2: "Acc 2",
    armor: "Armor",
  });

  const log  = (...a) => console.log(TAG, ...a);
  const warn = (...a) => console.warn(TAG, ...a);

  const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? false;

  const newRequestId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

  // Tiles with a flow in progress (GM-side re-entry guard).
  const _busy = new Set();

  // Open screens awaiting a decision: `${requestId}:${screen}` -> entry
  //   { screen, requestId, payload, fallback, finish(choice, reason), controllerUserId }
  // and for the picker also { authority, failed, poll }.
  const _pending = new Map();

  // --------------------------------------------------------------------------
  // Small helpers
  // --------------------------------------------------------------------------
  const emit = (type, payload) => {
    try { game.socket?.emit(SOCKET_CHANNEL, { type, payload }); }
    catch (e) { warn("socket emit failed:", type, e); }
  };

  const readDungeonData = (scene) => {
    try {
      const mod = scene?.flags?.[MODULE_ID]?.oniDungeon;
      if (mod && typeof mod === "object" && Object.keys(mod).length) return mod;
      const world = scene?.flags?.world?.oniDungeon;
      if (world && typeof world === "object" && Object.keys(world).length) return world;
      const legacy = scene?.flags?.oniDungeon;
      if (legacy && typeof legacy === "object" && Object.keys(legacy).length) return legacy;
    } catch {}
    return {};
  };

  // tileDoc: a Fabula Area painted under the tile overrides the scene's loot
  // (dungeon-pathing-system/dp-regions.js, via oni.FabulaConfig.readDungeon).
  // The local reader stays as the fallback for when that UI file is absent.
  function getLootTableUuid(dpTypeKey, scene, tileDoc = null) {
    const cfg = DP_TYPE_CONFIG[dpTypeKey];
    if (!cfg) return "";
    const shared = window.oni?.FabulaConfig?.readDungeon;
    const data = shared ? shared(scene, tileDoc ? { tile: tileDoc } : null) : readDungeonData(scene);
    const uuid = data?.loot?.[cfg.lootKey];
    return (typeof uuid === "string" && uuid.trim()) ? uuid.trim() : "";
  }

  async function getDb() {
    try {
      const api = window.FUCompanion?.api;
      if (!api?.getCurrentGameDb) return { db: null, dbUuid: null };
      const { db, dbUuid } = await api.getCurrentGameDb();
      return { db: db ?? null, dbUuid: dbUuid ?? db?.uuid ?? null };
    } catch (e) {
      warn("getCurrentGameDb failed:", e);
      return { db: null, dbUuid: null };
    }
  }

  // ON/OFF CSB select -> boolean. Mirrors defeat-reactor's parseDbOption.
  function optionIsOn(raw) {
    if (raw === true) return true;
    const s = String(raw ?? "").trim().toLowerCase();
    return s === "on" || s === "true" || s === "1" || s === "yes";
  }

  async function readAutoRouteOption(db) {
    const props = db?.system?.props ?? db?.system?.actor?.props ?? {};
    return optionIsOn(props[OPT_AUTO_ROUTE]);
  }

  async function resolvePartyMembers(db) {
    const props = db?.system?.props ?? {};
    const out = [];
    for (let i = 1; i <= 4; i++) {
      const rawId = String(props[`member_id_${i}`] ?? "").trim();
      if (!rawId) continue;
      let actor = null;
      try {
        actor = /^Actor\./i.test(rawId)
          ? await fromUuid(rawId)
          : (game.actors.get(rawId) ?? await fromUuid(`Actor.${rawId}`).catch(() => null));
      } catch {}
      if (actor) out.push(actor);
    }
    return out;
  }

  function portraitOf(actor) {
    const std = String(actor?.system?.props?.sprite_standard ?? "").trim();
    const proto = String(actor?.prototypeToken?.texture?.src ?? "").trim();
    return std || proto || actor?.img || "icons/svg/mystery-man.svg";
  }

  function ipOf(actor) {
    const p = actor?.system?.actor?.props ?? actor?.system?.props ?? {};
    const cur = Number(p.current_ip ?? 0) || 0;
    const max = Number(p.max_ip ?? 0) || 0;
    return { cur, max };
  }

  // The Movement Control main controller, read the way Movement Control itself
  // answers it (its stored controller), so it always agrees with who may move the
  // party. Null when nobody is eligible.
  async function liveControllerUserId() {
    try {
      const api = globalThis.__ONI_MOVEMENT_CONTROL_API__
        ?? globalThis.FUCompanion?.api?.MovementControl
        ?? null;
      const live = await api?.getCurrentControllerUser?.();
      return live?.userId ?? api?.getLastSnapshot?.()?.resolvedController?.userId ?? null;
    } catch { return null; }
  }

  // The only player allowed to drive the screens. GMs are eligible on top of
  // this (on the picker, after Take over).
  async function resolveControllerUserId(explicit) {
    return (await liveControllerUserId()) ?? explicit ?? null;
  }

  // --------------------------------------------------------------------------
  // Gear description — shares BD's builders so the comparison window and the
  // Equipment card describe an item identically.
  // --------------------------------------------------------------------------
  let _equipModPromise = null;
  function equipMod() {
    _equipModPromise ??= import(
      `/modules/${MODULE_ID}/scripts/battle-director/equipment-swap.js`
    ).catch((e) => {
      warn("equipment-swap import failed — equip step will be skipped:", e);
      return null;
    });
    return _equipModPromise;
  }

  async function describeGear(item) {
    if (!item) return null;
    const mod = await equipMod();
    if (!mod) return null;
    const type = String(item?.system?.props?.item_type ?? "").trim().toLowerCase();
    try {
      if (type === "accessory") return mod.buildAccCandidate(item);
      if (type === "armor")     return mod.buildArmorCandidate(item);
      return mod.buildHandCandidate(item);   // weapon + shield
    } catch (e) {
      warn("describeGear failed:", e);
      return null;
    }
  }

  // The winner's stat block, for the recipient screen's card. Only items have
  // one — Zenit and IP resolve to null and the screen falls back to the small
  // reward panel.
  async function describeWinner(packet) {
    const uuid = packet?.winner?.uuid;
    if (!uuid || !String(uuid).startsWith("Item.")) return null;
    try {
      const doc = await fromUuid(uuid);
      return doc ? await describeGear(doc) : null;
    } catch {
      return null;
    }
  }

  function itemTypeOf(item) {
    return String(item?.system?.props?.item_type ?? "").trim().toLowerCase();
  }

  function isEquippable(item) {
    return Object.prototype.hasOwnProperty.call(SLOTS_BY_ITEM_TYPE, itemTypeOf(item));
  }

  // Build the equip screen payload: the incoming item plus what currently sits in
  // each slot it could occupy. Slot preference is "first empty, else slot 1".
  async function buildEquipPayload(actor, templateItem) {
    const mod = await equipMod();
    if (!mod?.gatherEquipmentSlots) return null;

    const type = itemTypeOf(templateItem);
    const slotKeys = SLOTS_BY_ITEM_TYPE[type] ?? [];
    if (!slotKeys.length) return null;

    let gathered;
    try {
      gathered = mod.gatherEquipmentSlots(actor, { includeArmor: true });
    } catch (e) {
      warn("gatherEquipmentSlots failed:", e);
      return null;
    }

    const slots = [];
    for (const key of slotKeys) {
      const slot = (gathered?.slots ?? []).find((s) => s.key === key) ?? null;
      const currentId = slot?.currentItemId ?? null;
      const current = currentId
        ? (slot.candidates ?? []).find((c) => c.id === currentId) ?? null
        : null;

      // Legality travels WITH the slot so the screen can disable it and say why.
      // canEquip is the shared predicate (martial proficiency from classes, hand
      // slots, Dual Shieldbearer) — the UI never re-derives those rules.
      let legal = true;
      let reason = null;
      try {
        const verdict = mod.canEquip?.(actor, templateItem, key);
        if (verdict) { legal = verdict.ok !== false; reason = verdict.reason ?? null; }
      } catch (e) {
        warn("canEquip failed; treating slot as legal:", e);
      }

      slots.push({
        key,
        label: SLOT_LABELS[key] ?? key,
        current,                       // null => empty slot, rendered as "(Empty)" / "-"
        occupied: !!current,
        legal,
        reason,
      });
    }

    // Auto-pick: first EMPTY legal slot, else first legal slot, else nothing.
    const preferred =
      slots.find((s) => s.legal && !s.occupied)?.key
      ?? slots.find((s) => s.legal)?.key
      ?? null;

    return {
      actorUuid: actor.uuid,
      actorName: actor.name,
      portrait: portraitOf(actor),
      incoming: await describeGear(templateItem),
      slots,
      preferredSlotKey: preferred,
    };
  }

  // --------------------------------------------------------------------------
  // Screen driver — broadcast, gate input, first-response-wins, timeout default
  // --------------------------------------------------------------------------
  const SCREEN_UI = Object.freeze({
    keyPrompt: "KeyPromptUI",
    picker:    "PickerUI",
    recipient: "RecipientUI",
    equip:     "EquipUI",
  });
  const ALL_SCREENS = Object.keys(SCREEN_UI);

  function localUiFor(screen) {
    const ns = globalThis.ONI?.TreasureRoulette ?? {};
    return ns[SCREEN_UI[screen]] ?? null;
  }

  /**
   * Show a screen on every client, accept exactly one answer, close everywhere.
   * @param {number|null} [timeoutMs]  null waits for an answer (the picker)
   * @param {boolean} [keepOnClose]  tell the screen to stay up when it resolves
   *   (the picker's ring, which the reveal adopts). A flow teardown still closes it.
   * @returns {Promise<{choice:any, reason:string}>}
   */
  function askScreen({ screen, requestId, payload, controllerUserId, timeoutMs, fallback, keepOnClose = false }) {
    const key = `${requestId}:${screen}`;

    // Spectators name who they're waiting on, so a table watching a frozen
    // screen knows whose turn it is to click.
    const shown = {
      ...payload,
      controllerName: (controllerUserId && game.users?.get?.(controllerUserId)?.name) || null,
    };

    return new Promise((resolve) => {
      let done = false;
      let timer = null;

      const finish = (choice, reason) => {
        if (done) return;                    // first response wins
        done = true;
        _pending.delete(key);
        try { clearTimeout(timer); clearInterval(entry.poll); } catch {}

        const keep = !!keepOnClose && reason !== "flow-ended";
        emit(MSG_CLOSE, { screen, requestId, keep });
        try { localUiFor(screen)?.hide?.({ keep }); } catch {}

        log(`screen "${screen}" resolved by ${reason}:`, choice);
        resolve({ choice: choice ?? fallback, reason });
      };

      const entry = { screen, requestId, payload: shown, fallback, finish, controllerUserId };
      _pending.set(key, entry);
      if (timeoutMs != null) timer = setTimeout(() => finish(fallback, "timeout"), timeoutMs);

      if (screen === "picker") { openPicker(entry); return; }

      // Spectators + the controller.
      emit(MSG_SHOW, { screen, requestId, payload: shown, controllerUserId });

      // The GM's own copy is always interactive (GM override).
      try {
        const ui = localUiFor(screen);
        if (ui?.show) {
          Promise.resolve(ui.show({ payload: shown, interactive: true, requestId }))
            .then((choice) => { if (choice != null) finish(choice, "gm"); })
            .catch((e) => warn(`local ${screen} UI threw:`, e));
        } else {
          warn(`${screen} UI not installed on this client — falling back to default.`);
          finish(fallback, "ui-missing");
        }
      } catch (e) {
        warn(`local ${screen} UI failed:`, e);
        finish(fallback, "ui-error");
      }
    });
  }

  // --------------------------------------------------------------------------
  // Picker — one user's clicks count, and it waits for them
  // --------------------------------------------------------------------------
  const userName = (id) => (id && game.users?.get?.(id)?.name) || null;

  function authorityFor(userId, takenOver = false) {
    // Nobody eligible (a GM running the dungeon alone): the host picks.
    const id = userId ?? game.user?.id ?? null;
    return { userId: id, name: userName(id), takenOver };
  }

  // Host side of a picker message: the entry it is about, if it is open.
  const pickerEntry = (requestId) => _pending.get(`${requestId}:picker`) ?? null;

  function setPickerAuthority(entry, authority) {
    const prev = entry.authority;
    if (prev?.userId === authority.userId && prev?.takenOver === authority.takenOver) return;
    log("picker authority:", prev?.name, "→", authority.name, authority.takenOver ? "(GM took over)" : "");
    entry.authority = authority;
    entry.payload.authority = authority;
    if (prev?.userId !== authority.userId) entry.payload.considering = null;
    emit(MSG_AUTH, { requestId: entry.requestId, authority });
    try { localUiFor("picker")?.setAuthority?.(entry.requestId, authority); }
    catch (e) { warn("setAuthority failed:", e); }
  }

  function pickerTake(requestId, userId, take) {
    const entry = pickerEntry(requestId);
    if (!entry || !game.users?.get?.(userId)?.isGM) return;
    if (take) setPickerAuthority(entry, authorityFor(userId, true));
    else if (entry.authority?.userId === userId) setPickerAuthority(entry, authorityFor(entry.controllerUserId));
  }

  function pickerConsider(requestId, userId, tableResultId) {
    const entry = pickerEntry(requestId);
    if (entry && entry.authority?.userId === userId) entry.payload.considering = tableResultId ?? null;
  }

  function pickerChoice(requestId, userId, choice) {
    const entry = pickerEntry(requestId);
    if (!entry) return;
    const known = entry.payload.displayPool?.some((r) => r.tableResultId && r.tableResultId === choice?.tableResultId);
    if (entry.authority?.userId !== userId || !known) {
      warn("rejected picker choice", { from: userName(userId), pickIsWith: entry.authority?.name, choice });
      return;   // that client's screen unlocks itself
    }
    entry.finish(choice, `client:${userName(userId) ?? userId}`);
  }

  function pickerFailed(requestId, userId) {
    const entry = pickerEntry(requestId);
    if (!entry) return;
    warn("picker could not open for", userName(userId));
    entry.failed.add(userId);
    const hostFailed = entry.failed.has(game.user?.id);
    const pickerIsOut = entry.failed.has(entry.authority?.userId);
    if (hostFailed && pickerIsOut) {
      // Nobody can pick, and the host has no screen to take over with: the spent
      // key still has to become a reward.
      entry.finish(entry.fallback, "ui-missing");
    } else if (pickerIsOut) {
      ui.notifications?.warn?.(`The reward picker could not open for ${entry.authority?.name ?? "the controller"}. Use Take over to pick for them.`);
    }
  }

  // Callbacks for this client's own copy of the picker. The host acts directly;
  // every other client goes through the socket.
  function pickerHandlers(requestId) {
    const me = game.user?.id;
    const toHost = (type, data, onHost) => {
      if (isPrimaryGM()) onHost();
      else emit(type, { requestId, userId: me, ...data });
    };
    return {
      onChoice: (choice) => toHost(MSG_PICK, { screen: "picker", choice }, () => pickerChoice(requestId, me, choice)),
      onTakeOver: (take) => toHost(MSG_TAKE, { take }, () => pickerTake(requestId, me, take)),
      onFail: () => toHost(MSG_FAIL, {}, () => pickerFailed(requestId, me)),
      onConsider: (tableResultId) => {
        emit(MSG_CONSIDER, { requestId, userId: me, tableResultId });   // watchers + host
        if (isPrimaryGM()) pickerConsider(requestId, me, tableResultId);
      },
    };
  }

  function showPickerLocal(requestId, payload) {
    const handlers = pickerHandlers(requestId);
    const picker = localUiFor("picker");
    if (!picker?.show) { handlers.onFail(); return; }
    try {
      Promise.resolve(picker.show({ payload, requestId, ...handlers }))
        .catch((e) => { warn("picker UI threw:", e); handlers.onFail(); });
    } catch (e) {
      warn("picker UI failed:", e);
      handlers.onFail();
    }
  }

  function openPicker(entry) {
    entry.failed = new Set();
    entry.authority = authorityFor(entry.controllerUserId);
    entry.payload.authority = entry.authority;
    entry.payload.considering = null;

    emit(MSG_SHOW, { screen: "picker", requestId: entry.requestId, payload: entry.payload });
    showPickerLocal(entry.requestId, entry.payload);

    // Movement Control can hand the party to somebody else while the picker is
    // open (the controller leaves, or passes it on); the pick goes with it.
    let busy = false;
    entry.poll = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const live = await liveControllerUserId();
        if (pickerEntry(entry.requestId) !== entry) return;
        if (live) entry.controllerUserId = live;
        const a = entry.authority;
        // A GM who took over keeps it until they give it back, or leave.
        if (a.takenOver && game.users?.get?.(a.userId)?.active) return;
        setPickerAuthority(entry, authorityFor(entry.controllerUserId));
      } finally { busy = false; }
    }, PICKER_AUTHORITY_POLL_MS);
  }

  // --------------------------------------------------------------------------
  // Skeletal Key
  // --------------------------------------------------------------------------
  const skeletalKey = () => window["oni.TreasureRoulette.SkeletalKey"] ?? null;

  /**
   * Ask the controller whether to spend a Skeletal Key on this roulette. Only
   * asked when the party holds one. The prompt names the roulette type and the
   * key count and nothing else — the pool does not exist yet.
   * @returns {Promise<boolean>} true = use a key
   */
  async function askUseSkeletalKey({ db, members, decider, requestId, cfg }) {
    const SK = skeletalKey();
    if (!SK?.count) return false;

    const held = SK.count(db, members);
    if (held <= 0) return false;

    const { choice } = await askScreen({
      screen: "keyPrompt",
      requestId,
      controllerUserId: decider,
      timeoutMs: KEY_PROMPT_TIMEOUT_MS,
      fallback: { use: false },
      payload: {
        name: SK.NAME,
        icon: SK.ICON,
        count: held,
        rouletteLabel: cfg.label,
      },
    });
    return choice?.use === true;
  }

  // Tooltip content for every panel in the picker, keyed by tableResultId.
  // Built here on the GM because a player client may not be allowed to read the
  // world items the table links to.
  async function describePool(rows) {
    const out = {};
    for (const row of rows ?? []) {
      const id = row?.tableResultId;
      if (!id) continue;
      const asText = { kind: "text", name: row.name, img: row.img };
      try {
        const doc = String(row.uuid ?? "").startsWith("Item.") ? await fromUuid(row.uuid) : null;
        if (!doc) { out[id] = asText; continue; }

        if (isEquippable(doc)) {
          const cand = await describeGear(doc);
          if (cand) { out[id] = { kind: "gear", cand }; continue; }
        }

        const p = doc.system?.props ?? {};
        out[id] = {
          kind: "item",
          name: doc.name,
          img: doc.img,
          rarity: p.item_rarity ?? "",
          itemType: p.item_type ?? "",
          description: p.description ?? "",
        };
      } catch (e) {
        warn("describePool: row failed, showing its name only:", row, e);
        out[id] = asText;
      }
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // Main flow
  // --------------------------------------------------------------------------
  /**
   * @param {object} opts
   * @param {TileDocument}  opts.tileDoc
   * @param {TokenDocument} opts.tokenDoc
   * @param {Scene}         opts.scene
   * @param {string}        opts.dpTypeKey        DP tile type ("treasure", "weapon", …)
   * @param {string|null}   [opts.controllerUserId] who may drive the screens
   * @param {boolean}       [opts.allowSkeletalKey=true] offer the Skeletal Key
   *   prompt when the party holds one. A scripted/story roulette can turn it off.
   * @param {"use"|"decline"|null} [opts.keyDecision=null] the key choice already
   *   made elsewhere — the Dungeon Pathing confirm panel offers it on the loot
   *   tile itself. "use" / "decline" skip the prompt; null asks with the prompt.
   * @returns {Promise<{ok:boolean, reason?:string, requestId?:string}>}
   */
  // consumeTile:false rolls the scene's loot table without spending the tile —
  // a world-map travel Discovery runs on a Travel tile that must stay live.
  async function run({ tileDoc, tokenDoc, scene, dpTypeKey, controllerUserId = null, allowSkeletalKey = true, keyDecision = null, consumeTile = true } = {}) {
    if (!isPrimaryGM()) return { ok: false, reason: "not-primary-gm" };
    if (!tileDoc || !scene) return { ok: false, reason: "missing-tile-or-scene" };

    const cfg = DP_TYPE_CONFIG[dpTypeKey];
    if (!cfg) return { ok: false, reason: `unknown tile type "${dpTypeKey}"` };

    if (_busy.has(tileDoc.id)) {
      log("flow already running for this tile; ignoring re-entry.");
      return { ok: false, reason: "busy" };
    }
    _busy.add(tileDoc.id);

    const tableUuid = getLootTableUuid(dpTypeKey, scene, tileDoc);
    if (!tableUuid) {
      _busy.delete(tileDoc.id);
      ui.notifications?.warn?.(
        `[TreasureRoulette] No RollTable configured for "${cfg.label}" on this scene (Dungeon Configuration → Loot).`
      );
      return { ok: false, reason: "no-table" };
    }

    const core = window["oni.TreasureRoulette.Core"];
    const net  = window["oni.TreasureRoulette.Net"];
    const dispatcher = window["oni.TreasureRoulette.AwardDispatcher"];
    if (!core?.request || !dispatcher?.award) {
      _busy.delete(tileDoc.id);
      ui.notifications?.error?.("[TreasureRoulette] Core/AwardDispatcher missing.");
      return { ok: false, reason: "core-missing" };
    }

    const decider = await resolveControllerUserId(controllerUserId);
    const { db, dbUuid } = await getDb();
    const autoRoute = await readAutoRouteOption(db);
    const members = await resolvePartyMembers(db);

    // Generated here rather than by Core: the key prompt is a screen, and
    // screens are keyed by requestId, but it runs before any packet exists.
    const requestId = newRequestId();

    let packet = null;
    let awarded = false;
    let tileCleared = false;
    let recipientActorUuid = null;
    let keyUse = null;   // { remaining } once a Skeletal Key has been spent

    // A picker that died still spent the key; say so rather than claim a choice.
    const chatNote = () => !keyUse ? ""
      : packet?.chosen === false
        ? `Skeletal Key used, picked at random (${keyUse.remaining} left)`
        : `chosen with a Skeletal Key (${keyUse.remaining} left)`;

    try {
      const baseReq = {
        requestId,
        tableUuid,
        rouletteType: cfg.rouletteType,
        pool: { poolSize: DEFAULT_POOL_SIZE },
        ui: { spinMs: DEFAULT_SPIN_MS },
        authorityMode: "gmOnly",
        visibility: "all",
        award: { mode: "deferred" },
        roller: { userId: decider ?? game.user?.id, actorUuid: null },
        meta: {
          source: "TR.Flow",
          tileUuid: tileDoc.uuid,
          tileId: tileDoc.id,
          sceneId: scene.id,
          tileType: dpTypeKey,
        },
      };

      // ── 2a. Skeletal Key: pick instead of spin ────────────────────────────
      let pooled = false;

      // The choice was either made on the Dungeon Pathing confirm panel
      // (keyDecision), or it is asked here with the prompt.
      let wantsKey = false;
      if (allowSkeletalKey && core.preparePool) {
        if (keyDecision === "use") {
          wantsKey = (skeletalKey()?.count?.(db, members) ?? 0) > 0;
          if (!wantsKey) {
            // The key moved or was spent between the panel and now.
            warn('keyDecision "use" but no Skeletal Key is left — spinning instead.');
            ui.notifications?.warn?.("No Skeletal Key left — spinning the roulette instead.");
          }
        } else if (keyDecision !== "decline") {
          wantsKey = await askUseSkeletalKey({ db, members, decider, requestId, cfg });
        }
      }

      if (wantsKey) {
        const prep = await core.preparePool(baseReq);
        pooled = !!prep?.ok;

        // Spend only once the pool exists (a broken table must not eat a key),
        // and before it is shown (no peeking at the pool, then backing out).
        const spend = pooled ? await skeletalKey()?.spendOne?.(db, members) : null;

        if (!prep?.ok) {
          warn("preparePool failed — spinning instead, no key spent:", prep);
        } else if (!spend?.ok) {
          warn("Skeletal Key spend failed — spinning instead:", spend);
        } else {
          keyUse = { remaining: spend.remaining, fromActorName: spend.fromActorName };
          for (const hook of ["TR:KEY_USED", "oni.TR:KEY_USED"]) {
            try {
              Hooks.callAll(hook, {
                requestId, ...keyUse, tileType: dpTypeKey,
                source: keyDecision === "use" ? "dungeon-confirm" : "prompt",
              });
            }
            catch (e) { warn(`Hooks.callAll(${hook}) failed:`, e); }
          }

          const { choice } = await askScreen({
            screen: "picker",
            requestId,
            controllerUserId: decider,
            timeoutMs: null,   // the party decides in its own time
            fallback: { tableResultId: null },
            keepOnClose: true,
            payload: {
              requestId,
              title: cfg.label,
              displayPool: prep.packet.displayPool,
              details: await describePool(prep.packet.displayPool),
              keysRemaining: spend.remaining,
              keyIcon: skeletalKey()?.ICON ?? null,
            },
          });

          const lock = core.lockPick(requestId, choice?.tableResultId ?? null);
          if (!lock?.ok) throw new Error(`lockPick failed: ${lock?.error}`);
          packet = lock.packet;
          core.playEverywhere(packet);
        }
      }

      // ── 2b. Lock the winner and start the spin everywhere ─────────────────
      if (!packet) {
        // A prepared-but-unused pool already owns this requestId in Core.
        const res = await core.request(pooled ? { ...baseReq, requestId: newRequestId() } : baseReq);

        if (!res?.ok || !res.packet) {
          warn("Core.request rejected:", res);
          return { ok: false, reason: "core-rejected" };
        }
        packet = res.packet;
      }

      // ── 3. Consume the tile. The winner is already locked, so a crash from
      //       here on must not hand out a second, better roll. ───────────────
      if (consumeTile) await DP_clearTile(scene, tileDoc.id);
      tileCleared = true;

      // ── 4. Wait for every client to finish the spin + reveal ───────────────
      if (net?.waitBarrier) {
        await net.waitBarrier(packet).catch((e) => warn("waitBarrier failed:", e));
      } else {
        warn("Net not installed — awarding without the animation barrier.");
      }

      // ── 5. Who gets it ────────────────────────────────────────────────────
      const kind = String(packet?.reward?.kind ?? "").toLowerCase();
      const isIp = kind === "itempoint";

      if (autoRoute && !isIp) {
        recipientActorUuid = dbUuid;
        log("auto-route ON — sending straight to Party Inventory.");
      } else if (!members.length && !isIp) {
        recipientActorUuid = dbUuid;
        warn("no party members resolved — defaulting to Party Inventory.");
      } else {
        const fallbackUuid = isIp ? (members[0]?.uuid ?? null) : dbUuid;

        // Auto-route can't apply to IP (it cannot live on the DB actor), so an
        // IP reward still prompts even when the option is ON.
        const { choice } = await askScreen({
          screen: "recipient",
          requestId: packet.requestId,
          controllerUserId: decider,
          timeoutMs: RECIPIENT_TIMEOUT_MS,
          fallback: { kind: isIp ? "member" : "party", actorUuid: fallbackUuid },
          payload: {
            title: cfg.label,
            reward: {
              name: packet?.winner?.name ?? "Reward",
              img: packet?.winner?.img ?? "icons/svg/chest.svg",
              kind,
            },
            // The full stat block, so the player can see what the item DOES
            // before deciding who should carry it. Null for Zenit/IP, which
            // have no card to show.
            incoming: await describeWinner(packet),
            // IP can never be stored on the Party Inventory actor (game rule).
            allowParty: !isIp,
            partyInventory: dbUuid ? { actorUuid: dbUuid, name: db?.name ?? "Party Inventory" } : null,
            members: members.map((m) => ({
              actorUuid: m.uuid,
              name: m.name,
              portrait: portraitOf(m),
              ip: ipOf(m),
            })),
          },
        });

        recipientActorUuid = choice?.actorUuid ?? fallbackUuid;
      }

      // ── 6. Grant ──────────────────────────────────────────────────────────
      const awardRes = await dispatcher.award({
        packet,
        recipientActorUuid,
        postChat: true,
        showTransferCard: false,
        note: chatNote(),
      });
      awarded = !!awardRes?.ok;

      if (!awarded) {
        warn("award() failed:", awardRes?.reason);
        return { ok: false, reason: awardRes?.reason ?? "award-failed", requestId: packet.requestId };
      }

      // ── 7-8. Equip now? ───────────────────────────────────────────────────
      const isPartyInventory = !!(dbUuid && recipientActorUuid === dbUuid);
      const grantedUuid = awardRes.receiverItemUuid ?? null;

      if (!autoRoute && !isPartyInventory && grantedUuid) {
        await maybeEquip({
          packet,
          recipientActorUuid,
          grantedUuid,
          decider,
        });
      }

      return { ok: true, requestId: packet.requestId };

    } catch (e) {
      console.error(TAG, "flow threw:", e);
      return { ok: false, reason: String(e?.message ?? e) };

    } finally {
      // A spent key is a promise of a reward. If the flow died before the pick
      // was locked, lock a random pick from the same pool now.
      if (!packet && keyUse) {
        try {
          const lock = core.lockPick?.(requestId, null);
          if (lock?.ok) {
            packet = lock.packet;
            warn("flow ended after a Skeletal Key was spent — locked a random pick:", packet?.winner?.name);
          }
        } catch (e) {
          console.error(TAG, "fallback lockPick failed — key spent, reward LOST:", e);
        }
      }

      // A locked winner means the tile is spent, whichever path locked it.
      if (packet && !tileCleared && consumeTile) {
        try { await DP_clearTile(scene, tileDoc.id); } catch (e) { warn("fallback tile clear failed:", e); }
      }

      // If we died before granting, the party still gets the reward — into Party
      // Inventory, which is always a legal target for everything except IP.
      if (packet && !awarded) {
        try {
          const fallbackUuid = recipientActorUuid ?? dbUuid;
          if (fallbackUuid) {
            warn("flow ended without awarding — granting to fallback recipient.");
            await dispatcher.award({
              packet,
              recipientActorUuid: fallbackUuid,
              postChat: true,
              showTransferCard: false,
              note: chatNote(),
            });
          }
        } catch (e) {
          console.error(TAG, "fallback award failed — reward LOST:", e, packet);
        }
      }

      // Make sure nothing is left on screen if we bailed mid-screen.
      const ids = new Set([requestId, packet?.requestId].filter(Boolean));
      for (const id of ids) {
        for (const screen of ALL_SCREENS) {
          const k = `${id}:${screen}`;
          if (_pending.has(k)) {
            try { _pending.get(k).finish(null, "flow-ended"); } catch {}
          }
        }
      }

      // The reward panel travelled from the reveal and sat on the loot stage
      // across both screens. This is the only place that knows the whole
      // sequence is over, so this is where it gets torn down.
      try { globalThis.ONI?.TreasureRoulette?.UIKit?.stage?.clear?.(); }
      catch (e) { warn("stage clear failed:", e); }

      // Every spectator built the same stage and dim from its own reveal, and
      // nothing else ever tears theirs down — measured: a player client kept the
      // parked reward and the 0.72 dim over the scene after the flow ended. Tell
      // every client the sequence is over.
      emit(MSG_END, { requestId: packet?.requestId ?? requestId });

      _busy.delete(tileDoc.id);

      if (packet) {
        for (const hook of ["TR:COMPLETED", "oni.TR:COMPLETED"]) {
          try { Hooks.callAll(hook, { requestId: packet.requestId, packet, reason: "flow" }); }
          catch (e) { warn(`Hooks.callAll(${hook}) failed:`, e); }
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Fixed reward (no roll): a placed treasure chest on an exploration map.
  // Same screens as a loot tile from step 5 on — who carries it, equip now? —
  // with no table, no spin and no tile to clear. The caller has already
  // consumed its source, so this always ends with the item granted: a failed
  // or timed-out screen falls back to Party Inventory.
  // --------------------------------------------------------------------------
  /**
   * @param {object} opts
   * @param {string} opts.itemUuid
   * @param {number} [opts.quantity=1]
   * @param {string} [opts.title="Treasure"]   screen heading
   * @param {string|null} [opts.controllerUserId]
   * @param {object} [opts.meta]               carried on the packet for hooks/logs
   * @returns {Promise<{ok:boolean, reason?:string, requestId?:string}>}
   */
  async function awardFixed({ itemUuid, quantity = 1, title = "Treasure", controllerUserId = null, meta = {} } = {}) {
    if (!isPrimaryGM()) return { ok: false, reason: "not-primary-gm" };

    const dispatcher = window["oni.TreasureRoulette.AwardDispatcher"];
    if (!dispatcher?.award) return { ok: false, reason: "dispatcher-missing" };

    let item = null;
    try { item = await fromUuid(itemUuid); } catch {}
    if (!item) return { ok: false, reason: "item-not-found" };

    const decider = await resolveControllerUserId(controllerUserId);
    const { db, dbUuid } = await getDb();
    if (!dbUuid) return { ok: false, reason: "no-db" };
    const autoRoute = await readAutoRouteOption(db);
    const members = await resolvePartyMembers(db);

    const packet = {
      requestId: newRequestId(),
      reward: { kind: "item", itemUuid, quantity: Math.max(1, Number(quantity) || 1) },
      winner: { uuid: itemUuid, name: item.name, img: item.img },
      roller: { userId: decider ?? game.user?.id, actorUuid: null },
      meta: { source: "TR.Flow.awardFixed", ...meta },
    };

    let recipientActorUuid = dbUuid;
    let awarded = false;

    try {
      if (!autoRoute && members.length) {
        const { choice } = await askScreen({
          screen: "recipient",
          requestId: packet.requestId,
          controllerUserId: decider,
          timeoutMs: RECIPIENT_TIMEOUT_MS,
          fallback: { kind: "party", actorUuid: dbUuid },
          payload: {
            title,
            reward: { name: item.name, img: item.img, kind: "item" },
            incoming: await describeWinner(packet),
            allowParty: true,
            partyInventory: { actorUuid: dbUuid, name: db?.name ?? "Party Inventory" },
            members: members.map((m) => ({
              actorUuid: m.uuid,
              name: m.name,
              portrait: portraitOf(m),
              ip: ipOf(m),
            })),
          },
        });
        recipientActorUuid = choice?.actorUuid ?? dbUuid;
      }

      const awardRes = await dispatcher.award({
        packet,
        recipientActorUuid,
        postChat: true,
        showTransferCard: false,
      });
      awarded = !!awardRes?.ok;

      const grantedUuid = awardRes?.receiverItemUuid ?? null;
      if (awarded && !autoRoute && recipientActorUuid !== dbUuid && grantedUuid) {
        await maybeEquip({ packet, recipientActorUuid, grantedUuid, decider });
      }
    } catch (e) {
      console.error(TAG, "awardFixed threw:", e);
    }

    // The source is already spent: if the chosen recipient could not take it,
    // Party Inventory does. The result says whether the item reached anyone,
    // so the caller never grants it a second time.
    if (!awarded) {
      try {
        warn("awardFixed did not award to the chosen recipient — granting to Party Inventory.");
        const res = await dispatcher.award({ packet, recipientActorUuid: dbUuid, postChat: true, showTransferCard: false });
        awarded = !!res?.ok;
      } catch (e) {
        console.error(TAG, "awardFixed fallback award failed:", e, packet);
      }
    }

    try {
      for (const screen of ALL_SCREENS) {
        const k = `${packet.requestId}:${screen}`;
        if (_pending.has(k)) {
          try { _pending.get(k).finish(null, "flow-ended"); } catch {}
        }
      }
      globalThis.ONI?.TreasureRoulette?.UIKit?.stage?.clear?.();
    } catch (e) {
      warn("awardFixed teardown failed:", e);
    }
    emit(MSG_END, { requestId: packet.requestId });

    // ok:false only when nothing was granted at all (the caller may then try
    // its own route). Anything else counts as handled.
    return awarded
      ? { ok: true, requestId: packet.requestId }
      : { ok: false, reason: "award-failed", requestId: packet.requestId };
  }

  // Clear through DP's own state machine so `tileStates.currentType` becomes
  // BLANK. The old roulette path only swapped the texture, which left DP still
  // believing the tile was a loot tile (stale-tileState class of bug).
  async function DP_clearTile(scene, tileId) {
    const DP = globalThis.DungeonPathing;
    try {
      if (DP?.TileState?.clearTile) {
        await DP.TileState.clearTile(scene, tileId);
      } else {
        warn("DP.TileState.clearTile unavailable — tile not cleared.");
      }
    } catch (e) {
      warn("clearTile failed:", e);
    }

    // Keep the smoke puff + door sound the tile has always played when consumed.
    try {
      window["oni.TreasureRoulette.TileFrontEnd"]?.playClearFx?.(scene?.id, tileId);
    } catch (e) {
      warn("clear FX failed:", e);
    }
  }

  // --------------------------------------------------------------------------
  // Equip step
  // --------------------------------------------------------------------------
  async function maybeEquip({ packet, recipientActorUuid, grantedUuid, decider }) {
    let actor = null;
    let granted = null;
    try {
      actor = await fromUuid(recipientActorUuid);
      granted = await fromUuid(grantedUuid);
    } catch {}
    if (!actor || !granted) return;

    if (!isEquippable(granted)) return;    // consumables/materials stop at one screen

    const payload = await buildEquipPayload(actor, granted);
    if (!payload) return;

    const { choice } = await askScreen({
      screen: "equip",
      requestId: packet.requestId,
      controllerUserId: decider,
      timeoutMs: EQUIP_TIMEOUT_MS,
      fallback: { equip: false, slotKey: payload.preferredSlotKey },   // default is No
      payload,
    });

    if (!choice?.equip) return;

    const slotKey = choice.slotKey ?? payload.preferredSlotKey;
    if (!slotKey) return;

    // Authoritative legality re-check. applyEquipmentSwap does NOT reject on
    // martial grounds, so the UI gate is the only thing standing between a
    // stale or bypassed submission and an illegal loadout. Re-verify here
    // rather than trusting what came back from the screen.
    const chosen = (payload.slots ?? []).find((s) => s.key === slotKey);
    if (chosen && chosen.legal === false) {
      warn(`refusing illegal equip: ${granted.name} → ${slotKey} (${chosen.reason})`);
      ui.notifications?.warn?.(`Cannot equip ${granted.name}: ${chosen.reason}`);
      return;
    }

    const mod = await equipMod();
    if (!mod?.applyEquipmentSwap) {
      warn("applyEquipmentSwap unavailable — equip skipped.");
      return;
    }

    // applyEquipmentSwap reads `selections` as the COMPLETE desired loadout —
    // any slot it doesn't find an id for is treated as "nothing equipped". BD's
    // Equipment card always submits all four slots, so submitting only the
    // target slot silently STRIPS the others (measured: equipping a main-hand
    // weapon cleared Keren's off-hand shield). Send the current loadout with
    // just the one slot overridden.
    const selections = {};
    for (const s of payload.slots ?? []) selections[s.key] = s.current?.id ?? null;
    try {
      const gathered = mod.gatherEquipmentSlots(actor, { includeArmor: true });
      for (const s of gathered?.slots ?? []) {
        if (!(s.key in selections)) selections[s.key] = s.currentItemId ?? null;
      }
    } catch (e) {
      warn("could not read current loadout; equipping conservatively:", e);
    }
    selections[slotKey] = granted.id;

    try {
      await mod.applyEquipmentSwap(actor, selections, { allowArmor: true });
      log(`equipped ${granted.name} to ${actor.name} (${slotKey}).`, selections);
    } catch (e) {
      warn("applyEquipmentSwap failed:", e);
      ui.notifications?.warn?.(`[TreasureRoulette] Could not equip ${granted.name}.`);
    }
  }

  // --------------------------------------------------------------------------
  // Socket
  // --------------------------------------------------------------------------
  function installSocket() {
    const GUARD = "__ONI_TR_FLOW_SOCKET__";
    if (window[GUARD]) return;
    window[GUARD] = true;

    game.socket.on(SOCKET_CHANNEL, async (msg) => {
      try {
        if (!msg?.type) return;

        // ── Everyone: render the screen ────────────────────────────────────
        if (msg.type === MSG_SHOW) {
          const { screen, requestId, payload, controllerUserId } = msg.payload ?? {};
          // The PRIMARY GM already opened its own interactive copy in askScreen().
          // A secondary GM (Co-DM) must still see the screen — and can override,
          // same as the primary.
          if (isPrimaryGM()) return;

          if (screen === "picker") {
            // A re-send (see MSG_SYNC) is for the client that just loaded.
            const { onlyUserId } = msg.payload;
            if (onlyUserId && onlyUserId !== game.user?.id) return;
            if (localUiFor("picker")?.openRequestId?.() === requestId) return;
            showPickerLocal(requestId, payload);
            return;
          }

          const interactive = !!game.user?.isGM || (!!controllerUserId && game.user?.id === controllerUserId);
          const uiApi = localUiFor(screen);
          if (!uiApi?.show) return;

          const choice = await Promise.resolve(
            uiApi.show({ payload, interactive, requestId })
          ).catch((e) => { warn(`${screen} UI threw:`, e); return null; });

          if (choice != null && interactive) {
            emit(MSG_PICK, { screen, requestId, choice, userId: game.user?.id });
          }
          return;
        }

        // ── Everyone: dismiss ──────────────────────────────────────────────
        if (msg.type === MSG_END) {
          if (isPrimaryGM()) return;   // run()'s own finally already cleared this client
          const id = String(msg.payload?.requestId ?? "");
          const ns = ((globalThis.ONI ??= {}).TreasureRoulette ??= {});
          // Remembered so a reveal still running here (throttled tab) can clean
          // up after itself when it finally ends — see UI.play().
          ns.endedRequests ??= new Set();
          if (id) ns.endedRequests.add(id);
          try { ns.UIKit?.stage?.clear?.(); } catch {}
          return;
        }

        // ── Picker: whose pick it is, and what they are looking at ─────────
        if (msg.type === MSG_AUTH) {
          const { requestId, authority } = msg.payload ?? {};
          localUiFor("picker")?.setAuthority?.(requestId, authority ?? {});
          return;
        }
        if (msg.type === MSG_CONSIDER) {
          const { requestId, userId, tableResultId } = msg.payload ?? {};
          if (isPrimaryGM()) pickerConsider(requestId, userId, tableResultId);
          localUiFor("picker")?.setConsidering?.(requestId, tableResultId ?? null, userId);
          return;
        }
        if (msg.type === MSG_TAKE) {
          if (isPrimaryGM()) pickerTake(msg.payload?.requestId, msg.payload?.userId, !!msg.payload?.take);
          return;
        }
        if (msg.type === MSG_FAIL) {
          if (isPrimaryGM()) pickerFailed(msg.payload?.requestId, msg.payload?.userId);
          return;
        }
        if (msg.type === MSG_SYNC) {
          if (!isPrimaryGM()) return;
          for (const e of _pending.values()) {
            if (e.screen !== "picker") continue;
            emit(MSG_SHOW, { screen: "picker", requestId: e.requestId, payload: e.payload, onlyUserId: msg.payload?.userId });
          }
          return;
        }

        if (msg.type === MSG_CLOSE) {
          const { screen, keep } = msg.payload ?? {};
          try { localUiFor(screen)?.hide?.({ keep: !!keep }); } catch {}
          return;
        }

        // ── Primary GM: accept a decision ──────────────────────────────────
        if (msg.type === MSG_PICK) {
          if (!isPrimaryGM()) return;
          const { screen, requestId, choice, userId } = msg.payload ?? {};

          const entry = _pending.get(`${requestId}:${screen}`);
          if (!entry) return;   // already resolved, or never ours

          if (screen === "picker") { pickerChoice(requestId, userId, choice); return; }

          // Only the main controller (or a GM) may decide — the same user whose
          // screen was opened interactive, or a legitimate answer would be lost.
          const decider = entry.controllerUserId;
          const user = game.users?.get?.(userId) ?? null;
          if (!user?.isGM && userId !== decider) {
            warn(`rejected ${screen} pick from non-controller`, { userId, decider });
            return;
          }

          entry.finish(choice, `client:${user?.name ?? userId}`);
          return;
        }
      } catch (e) {
        console.error(TAG, "socket handler error:", e);
      }
    });

    console.debug(TAG, "socket listener installed.");
  }

  // --------------------------------------------------------------------------
  // Install
  // --------------------------------------------------------------------------
  Hooks.once("ready", () => {
    installSocket();
    // Loaded (or reloaded) while the party is choosing: ask for the open picker.
    if (!isPrimaryGM()) emit(MSG_SYNC, { userId: game.user?.id });
  });

  const api = {
    run,
    awardFixed,
    DP_TYPE_CONFIG,
    SLOTS_BY_ITEM_TYPE,
    _debug: { getLootTableUuid, buildEquipPayload, describeGear, describePool, _pending, _busy },
  };

  window[KEY] = api;
  globalThis.ONI ??= {};
  globalThis.ONI.TreasureRoulette ??= {};
  globalThis.ONI.TreasureRoulette.Flow = api;

  console.debug(`${TAG} Installed as window["${KEY}"].`);
})();
