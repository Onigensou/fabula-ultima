// ============================================================================
// Title Screen — New Game party lobby: host + socket (Foundry glue)
//
// New Game (title-newgame.js) opens this lobby when the title stage names an
// opening (Mystery of Mistilteinn) and a GM is connected. Dragonslayer names no
// opening, so New Game there stays the stub and this file is inert.
//
// ONE GM acts: the primary GM holds the lobby state and runs every change
// through TS.LobbyRules.apply(); every other client (players and a co-GM) sends
// LOBBY_REQ and draws what the host broadcasts (LOBBY_STATE). The host's own
// actions run locally (Foundry does not echo a socket emit to its sender).
//
//   open / join / leave / pick / clear / move / ready / lock / party / close
//   force (GM): start with the seats as they are
//
// Start (unanimous Ready, or force): the host marks the lobby "starting", then
// runs TS.NewGame.start({ party }) — zoom, white curtain, the seats written into
// the party database (member_id_1..4, leader first, rest cleared; each seated
// player's user.character = their first seat), clean start, opening cutscene.
// Nothing in the world changes before that. The started seats are remembered
// in a world setting for "Same party as last time".
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][Lobby]";
  const MOD = "fabula-ultima-companion";
  const LAST_KEY = "newGameLastParty";
  const OWNER = 3;
  const BLANK_PC_ID = "CCBlankPC000Seed";
  const R = () => TS.LobbyRules;

  const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? false;
  const gmConnected = () => (globalThis.game?.users?.some?.((u) => u.isGM && u.active) ?? false);

  let _state = null;          // host: the lobby; clients: the last broadcast
  let _starting = false;

  // ── Settings ────────────────────────────────────────────────────────────────
  Hooks.once("init", () => {
    try {
      game.settings.register(MOD, LAST_KEY, { scope: "world", config: false, type: Array, default: [] });
    } catch (e) { console.warn(TAG, "setting register failed", e); }
  });
  function lastParty() {
    try { const v = game.settings.get(MOD, LAST_KEY); return Array.isArray(v) ? v : []; } catch { return []; }
  }

  // ── Context (Foundry → plain data for the rules) ────────────────────────────
  function partyDbIds() {
    const ids = new Set([BLANK_PC_ID]);
    for (const a of game.actors ?? []) {
      const p = a.system?.props;
      if (p && "member_id_1" in p) ids.add(a.id);                                       // the party database
      if (a.flags?.[MOD]?.movementControlState?.currentGameActorId === a.id) ids.add(a.id); // the "Current Game" actor
    }
    return ids;
  }

  /** A character a player can bring: a CSB character actor with at least one non-GM OWNER. */
  function ownersOf(actor) {
    const own = actor?.ownership ?? {};
    return game.users.filter((u) => !u.isGM && (own[u.id] ?? -1) >= OWNER).map((u) => u.id);
  }

  function buildCtx() {
    const users = {};
    for (const u of game.users) users[u.id] = { isGM: !!u.isGM, active: !!u.active, name: u.name };
    const actors = {};
    const skip = partyDbIds();
    for (const a of game.actors ?? []) {
      if (a.type !== "character" || skip.has(a.id)) continue;
      const owners = ownersOf(a);
      if (owners.length) actors[a.id] = { name: a.name, owners };
    }
    return { users, actors };
  }

  /** What a seat card shows (the host sends it: a player may not see another player's actor). */
  function cardOf(actorId) {
    const a = game.actors.get(actorId);
    if (!a) return null;
    const p = a.system?.props ?? {};
    const str = (v) => String(v ?? "").trim();
    const classes = Object.values(p.class_list ?? {})
      .filter((r) => r && !r.$deleted && str(r.class_name))
      .map((r) => ({ name: str(r.class_name), level: Number(r.class_level ?? r.level ?? 0) || 0 }));
    const sprite = str(p.sprite_stand_down) || str(p.sprite_standard) || str(a.prototypeToken?.texture?.src) || a.img;
    return { name: a.name, img: a.img || "icons/svg/mystery-man.svg", sprite, level: Number(p.level) || 0, classes, identity: str(p.char_identity) };
  }
  TS.LobbyCard = cardOf;

  // ── Publishing (host) ───────────────────────────────────────────────────────
  function payload() {
    const cards = {};
    for (const s of _state.seats) if (s?.actorId) cards[s.actorId] = cardOf(s.actorId);
    return { ...JSON.parse(JSON.stringify(_state)), host: game.user.id, cards };
  }
  function publish() {
    const p = payload();
    try { game.socket.emit(TS.SOCKET_CH, { type: TS.MSG.LOBBY_STATE, payload: p }); } catch (e) { console.warn(TAG, "emit failed", e); }
    onState(p);
  }
  function deny(userId, reason, extra = {}) {
    if (userId === game.user.id) TS.LobbyUI?.onDeny?.({ reason, ...extra });
    else try { game.socket.emit(TS.SOCKET_CH, { type: TS.MSG.LOBBY_DENY, payload: { userId, reason, ...extra } }); } catch { /* */ }
  }

  // ── Host: one request ───────────────────────────────────────────────────────
  async function handle(userId, action = {}) {
    if (!isPrimaryGM()) return { ok: false, reason: "notHost" };
    if (_starting) return { ok: false, reason: "starting" };
    _state ??= R().emptyState();
    const ctx = buildCtx();

    if (action.type === "force") {
      const f = R().forceCheck(_state, ctx, userId);
      if (!f.ok) { deny(userId, f.reason); return f; }
      return begin("force");
    }
    if (action.type === "hello") {           // a client (re)loaded: send it the lobby
      if (_state.open) publish();
      return { ok: true };
    }
    if (action.type === "open") {
      if (!TS.NewGame?.opening?.()) { deny(userId, "noOpening"); return { ok: false, reason: "noOpening" }; }
      action = { ...action, viewers: game.users.filter((u) => u.active).map((u) => u.id) };
    }
    const r = R().apply(_state, ctx, userId, action);
    if (!r.ok) {
      if (r.reason !== "same") deny(userId, r.reason, { skipped: r.skipped });
      return r;
    }
    _state = r.state;
    if (r.skipped?.length) deny(userId, "skipped", { skipped: r.skipped.map((id) => game.actors.get(id)?.name ?? id) });
    if (_state.open && R().nobodyLeft(_state, ctx) && action.type === "leave") {
      console.log(TAG, "every player left: closing the lobby");
      _state = { ...R().emptyState(), rev: _state.rev + 1 };
    }
    publish();
    if (action.type === "ready" && action.on) {
      const c = R().startCheck(_state, ctx);
      if (c.ok) return begin("unanimous");
    }
    return { ok: true };
  }

  // ── Host: start ─────────────────────────────────────────────────────────────
  async function begin(why) {
    if (_starting) return { ok: false, reason: "starting" };
    _starting = true;
    const snapshot = JSON.parse(JSON.stringify(_state));
    console.log(TAG, `starting (${why}):`, snapshot.seats.map((s) => s ? game.actors.get(s.actorId)?.name : "-").join(", "));
    _state = { ..._state, phase: "starting" };
    publish();
    let res;
    try {
      res = await TS.NewGame.start({ party: snapshot });
    } catch (e) {
      res = { ok: false, reason: "error", error: e?.message ?? String(e) };
    } finally {
      _starting = false;
    }
    if (res?.ok) {
      _state = { ...R().emptyState(), rev: snapshot.rev + 2 };
      publish();
      return { ok: true, why };
    }
    // Not started. Checked before the zoom (scene / tile missing): back to the lobby as it was.
    // After the zoom New Game has already backed every client out: close the lobby.
    const before = ["noScene", "noTile", "notAvailable", "running"].includes(res?.reason);
    _state = before ? { ...snapshot, ready: {}, rev: snapshot.rev + 2 } : { ...R().emptyState(), rev: snapshot.rev + 2 };
    publish();
    if (before) deny(game.user.id, "notStarted", { detail: res?.reason });
    return { ok: false, reason: res?.reason ?? "error" };
  }

  /**
   * Under the white curtain (called by TS.NewGame.start): the seats become the party.
   * member_id_1..4 = seats (leader first, "" for an empty seat); a seated character
   * leaves the bench; each seated player's assigned character = their first seat.
   */
  async function applyParty(snapshot) {
    const ctx = buildCtx();
    const db = (await globalThis.FUCompanion?.api?.getCurrentGameDb?.())?.db ?? null;
    if (!db) throw new Error("the party database is missing");
    const props = db.system?.props ?? {};
    const upd = {};
    const seated = new Set(snapshot.seats.filter(Boolean).map((s) => s.actorId));
    for (const [k, v] of Object.entries(R().membersOf(snapshot))) upd[`system.props.${k}`] = v;
    for (let i = 5; i <= 10; i++) if (`member_id_${i}` in props && props[`member_id_${i}`]) upd[`system.props.member_id_${i}`] = "";
    for (let i = 1; i <= 10; i++) {
      const raw = String(props[`bench_id_${i}`] ?? "").replace(/^Actor\./, "").trim();
      if (raw && seated.has(raw)) upd[`system.props.bench_id_${i}`] = "";
    }
    await db.update(upd);
    for (const [uid, aid] of Object.entries(R().charactersOf(snapshot, ctx))) {
      const u = game.users.get(uid);
      if (u && u.character?.id !== aid) await u.update({ character: aid });
    }
    try { await game.settings.set(MOD, LAST_KEY, R().partyOf(snapshot)); } catch (e) { console.warn(TAG, "last party not remembered", e); }
    console.log(TAG, "party written:", Object.values(R().membersOf(snapshot)).join(", "));
    return { ok: true };
  }

  // ── Every client ────────────────────────────────────────────────────────────
  function onState(p) {
    _state = isPrimaryGM() ? _state : p;
    TS.LobbyUI?.onState?.(p);
  }

  /** Send one action to the host (locally when this client is the host). */
  function request(action) {
    if (isPrimaryGM()) return handle(game.user.id, action);
    try { game.socket.emit(TS.SOCKET_CH, { type: TS.MSG.LOBBY_REQ, payload: { userId: game.user.id, action } }); }
    catch (e) { console.warn(TAG, "request failed", e); }
    return Promise.resolve({ ok: true, sent: true });
  }

  TS.Lobby = {
    /** The lobby runs where New Game has an opening (Mistilteinn) and a GM is connected. */
    enabled: () => !!TS.NewGame?.opening?.() && !!R(),
    available: () => TS.Lobby.enabled() && gmConnected(),
    /** Title menu "New Game": open the lobby for everyone (or join the one already open). */
    openFromMenu() {
      if (!TS.Lobby.available()) { ui.notifications?.warn("New Game needs a GM connected."); return { ok: false }; }
      TS.LobbyUI?.showPending?.();
      return request({ type: "open" });
    },
    request,
    applyParty,
    lastParty,
    state: () => _state,
    buildCtx,
    _test: { cardOf, ownersOf },
    setup() {
      if (window.__ONI_TITLE_LOBBY__) return;
      window.__ONI_TITLE_LOBBY__ = true;
      game.socket.on(TS.SOCKET_CH, (msg, senderId) => {
        const type = msg?.type;
        if (type === TS.MSG.LOBBY_REQ) {
          if (!isPrimaryGM()) return;
          const from = senderId ?? msg.payload?.userId;
          handle(from, msg.payload?.action ?? {});
        } else if (type === TS.MSG.LOBBY_STATE) {
          if (!isPrimaryGM()) onState(msg.payload);
        } else if (type === TS.MSG.LOBBY_DENY) {
          if (msg.payload?.userId === game.user.id) TS.LobbyUI?.onDeny?.(msg.payload);
        }
      });
      // A reloaded client asks for the lobby that may be open.
      if (!isPrimaryGM()) request({ type: "hello" });
      console.log(TAG, "ready", isPrimaryGM() ? "(host)" : "(client)");
    },
  };

  // Connect / disconnect: the host drops absent players' Ready; a host that leaves closes the lobby everywhere.
  Hooks.on("userConnected", (user, connected) => {
    if (connected) { if (isPrimaryGM() && _state?.open) publish(); return; }
    if (isPrimaryGM()) {
      if (!_state?.open || _starting) return;
      const ctx = buildCtx();
      const r = R().prune(_state, ctx);
      _state = r.state;
      if (R().nobodyLeft(_state, ctx)) _state = { ...R().emptyState(), rev: _state.rev + 1 };
      publish();
      return;
    }
    // Not the host: the GM holding the lobby is gone (or no GM at all) → it closes, nothing changed.
    const host = _state?.host;
    if (_state?.open && user?.isGM && (user.id === host || !gmConnected())) {
      _state = null;
      TS.LobbyUI?.close?.({ why: "gmLeft" });
    }
  });

  Hooks.once("ready", () => TS.Lobby.setup());
  console.debug(TAG, "Lobby loaded.");
})();
