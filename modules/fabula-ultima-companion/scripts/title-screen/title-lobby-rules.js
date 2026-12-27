// ============================================================================
// Title Screen — New Game party lobby: the rules (plain, no Foundry)
//
// New Game opens a party lobby on every connected client (title-lobby.js).
// Seats 1-4; each player seats characters they own; Ready = consent ("story
// progress in this world starts over"); the game starts when every connected
// seated player is Ready. The GM may fill / clear seats, lock the party size
// and start anyway. Spec: binder design/NEW_GAME_LOBBY.md (12-27 update).
//
// Everything here is a pure function of a plain state and a plain context, so
// the tests run it without Foundry, and the primary GM (the one client that
// holds the lobby) runs every change through the same reducer.
//
//   state = { open, phase, seats: [ {actorId, userId} | null ] x4, ready: {userId: true},
//             lock: 0..4 (0 = any size), viewers: [userId], rev }
//   ctx   = { users:  { [id]: { isGM, active, name } },
//             actors: { [id]: { name, owners: [userId] } } }   // owners = non-GM users with OWNER
// ============================================================================
(() => {
  const TS = globalThis.TitleScreen ??= {};

  const SEATS = 4;
  const ACTIONS = ["open", "join", "leave", "pick", "clear", "move", "ready", "lock", "party", "close"];

  function emptyState() {
    return { open: false, phase: "closed", seats: Array(SEATS).fill(null), ready: {}, lock: 0, viewers: [], rev: 0 };
  }

  const clone = (s) => JSON.parse(JSON.stringify(s));
  const userOf = (ctx, id) => ctx?.users?.[id] ?? null;
  const isGM = (ctx, id) => userOf(ctx, id)?.isGM === true;
  const active = (ctx, id) => userOf(ctx, id)?.active === true;
  const validSeat = (i) => Number.isInteger(i) && i >= 0 && i < SEATS;
  const seatOf = (state, actorId) => state.seats.findIndex((s) => s?.actorId === actorId);
  const filled = (state) => state.seats.filter(Boolean).length;
  const no = (reason) => ({ ok: false, reason });

  /** The player a GM-filled seat belongs to: the character's first owner (a non-GM user). */
  function ownerOf(ctx, actorId) {
    return ctx?.actors?.[actorId]?.owners?.[0] ?? null;
  }

  /** Whether this user owns this character (explicit OWNER, not a GM's implicit rights). */
  function owns(ctx, userId, actorId) {
    return (ctx?.actors?.[actorId]?.owners ?? []).includes(userId);
  }

  /** Users who hold at least one seat. */
  function seatedUsers(state) {
    return [...new Set(state.seats.filter(Boolean).map((s) => s.userId).filter(Boolean))];
  }

  /** Who must be Ready: connected, non-GM users holding a seat. Absent players' seats (GM-filled) don't vote. */
  function voters(state, ctx) {
    return seatedUsers(state).filter((u) => active(ctx, u) && !isGM(ctx, u));
  }

  /** Whether the party is complete enough for the lock (0 = any size, at least one seat). */
  function sizeOk(state) {
    const n = filled(state);
    return n >= 1 && n >= (state.lock || 0);
  }

  /** Unanimous start: every voter Ready, at least one voter, party size met. */
  function startCheck(state, ctx) {
    if (!state.open || state.phase !== "open") return no("closed");
    if (!sizeOk(state)) return no(filled(state) ? "size" : "empty");
    const v = voters(state, ctx);
    if (!v.length) return no("noVoters");
    const waiting = v.filter((u) => !state.ready[u]);
    if (waiting.length) return { ok: false, reason: "waiting", waiting };
    return { ok: true, voters: v };
  }

  /** GM force: any GM, with at least one seat filled (ignores Ready and the size lock). */
  function forceCheck(state, ctx, userId) {
    if (!state.open || state.phase !== "open") return no("closed");
    if (!isGM(ctx, userId)) return no("notGM");
    if (!filled(state)) return no("empty");
    return { ok: true };
  }

  /** Whether this user may seat this character in this seat. */
  function canPick(state, ctx, userId, seat, actorId) {
    if (!validSeat(seat)) return no("badSeat");
    if (!ctx?.actors?.[actorId]) return no("unknownActor");
    const gm = isGM(ctx, userId);
    if (!gm && !owns(ctx, userId, actorId)) return no("notOwner");
    if (gm && !ownerOf(ctx, actorId)) return no("noOwner");
    const at = seatOf(state, actorId);
    if (at >= 0 && at !== seat) return no("seated");
    const cur = state.seats[seat];
    if (cur && !gm && cur.userId !== userId) return no("seatTaken");
    return { ok: true };
  }

  function mayClear(state, ctx, userId, seat) {
    if (!validSeat(seat) || !state.seats[seat]) return no("emptySeat");
    if (isGM(ctx, userId) || state.seats[seat].userId === userId) return { ok: true };
    return no("notYours");
  }

  /** Reorder: a GM, or a player holding one of the two seats. Seat 1 = leader. */
  function mayMove(state, ctx, userId, from, to) {
    if (!validSeat(from) || !validSeat(to) || from === to) return no("badSeat");
    if (!state.seats[from] && !state.seats[to]) return no("emptySeat");
    if (isGM(ctx, userId)) return { ok: true };
    if (state.seats[from]?.userId === userId || state.seats[to]?.userId === userId) return { ok: true };
    return no("notYours");
  }

  /**
   * Apply one action. Returns { ok, state, reason, changedParty }.
   * Any change to the party (pick, clear, move, party) un-readies everyone: Ready
   * is consent to THIS party.
   */
  function apply(state0, ctx, userId, action = {}) {
    const type = action?.type;
    if (!ACTIONS.includes(type)) return { ...no("badAction"), state: state0 };
    if (!userOf(ctx, userId)) return { ...no("unknownUser"), state: state0 };
    if (type !== "open" && (!state0.open || state0.phase !== "open")) return { ...no("closed"), state: state0 };
    const s = clone(state0);
    const fail = (r) => ({ ok: false, reason: r.reason ?? r, state: state0 });
    let changedParty = false;
    const addViewer = (u) => { if (!s.viewers.includes(u)) s.viewers.push(u); };

    switch (type) {
      case "open": {
        if (s.open && s.phase === "open") { addViewer(userId); break; }
        const fresh = emptyState();
        Object.assign(s, fresh, { open: true, phase: "open", rev: state0.rev ?? 0 });
        s.viewers = (action.viewers ?? []).filter((u) => active(ctx, u));
        addViewer(userId);
        break;
      }
      case "join": addViewer(userId); break;
      case "leave": {
        s.viewers = s.viewers.filter((u) => u !== userId);
        delete s.ready[userId];
        // a player who leaves takes their characters with them
        for (let i = 0; i < SEATS; i++) if (s.seats[i]?.userId === userId && !isGM(ctx, userId)) { s.seats[i] = null; changedParty = true; }
        break;
      }
      case "pick": {
        const r = canPick(s, ctx, userId, action.seat, action.actorId);
        if (!r.ok) return fail(r);
        const owner = isGM(ctx, userId) ? ownerOf(ctx, action.actorId) : userId;
        s.seats[action.seat] = { actorId: action.actorId, userId: owner };
        changedParty = true;
        break;
      }
      case "clear": {
        const r = mayClear(s, ctx, userId, action.seat);
        if (!r.ok) return fail(r);
        s.seats[action.seat] = null;
        changedParty = true;
        break;
      }
      case "move": {
        const r = mayMove(s, ctx, userId, action.from, action.to);
        if (!r.ok) return fail(r);
        [s.seats[action.from], s.seats[action.to]] = [s.seats[action.to], s.seats[action.from]];
        changedParty = true;
        break;
      }
      case "ready": {
        if (action.on && !seatedUsers(s).includes(userId)) return fail("notSeated");
        if (action.on) s.ready[userId] = true; else delete s.ready[userId];
        break;
      }
      case "lock": {
        if (!isGM(ctx, userId)) return fail("notGM");
        const n = Number(action.n);
        if (!Number.isInteger(n) || n < 0 || n > SEATS) return fail("badLock");
        s.lock = n;
        break;
      }
      case "party": {
        // "Same party as last time": seat the remembered characters this user may seat,
        // in their old order; a seat someone else holds, or a character this user may
        // not seat, is skipped (reported back).
        const want = (action.actorIds ?? []).slice(0, SEATS);
        const skipped = [];
        const gm = isGM(ctx, userId);
        for (let i = 0; i < SEATS; i++) {
          const id = want[i];
          if (!id) continue;
          const cur = s.seats[i];
          if (cur?.actorId === id) continue;
          if (cur && !gm && cur.userId !== userId) { skipped.push(id); continue; }
          if (!ctx?.actors?.[id] || (gm ? !ownerOf(ctx, id) : !owns(ctx, userId, id))) { skipped.push(id); continue; }
          const at = seatOf(s, id);
          if (at >= 0) { if (!gm && s.seats[at].userId !== userId) { skipped.push(id); continue; } s.seats[at] = null; }
          s.seats[i] = { actorId: id, userId: gm ? ownerOf(ctx, id) : userId };
          changedParty = true;
        }
        if (!changedParty) return { ...fail(skipped.length ? "noneSeatable" : "same"), skipped };
        s.skipped = skipped;
        break;
      }
      case "close": {
        if (!isGM(ctx, userId)) return fail("notGM");
        Object.assign(s, emptyState(), { rev: s.rev });
        break;
      }
    }
    if (changedParty) s.ready = {};
    // ready can only be held by someone still seated
    const seated = new Set(seatedUsers(s));
    for (const u of Object.keys(s.ready)) if (!seated.has(u)) delete s.ready[u];
    s.rev = (state0.rev ?? 0) + 1;
    const skipped = s.skipped; delete s.skipped;
    return { ok: true, state: s, changedParty, skipped };
  }

  /** Players gone or disconnected: their Ready drops (their seats stay, for when they come back). */
  function prune(state0, ctx) {
    const s = clone(state0);
    let changed = false;
    for (const u of Object.keys(s.ready)) if (!active(ctx, u)) { delete s.ready[u]; changed = true; }
    const v = s.viewers.filter((u) => active(ctx, u));
    if (v.length !== s.viewers.length) { s.viewers = v; changed = true; }
    if (changed) s.rev = (state0.rev ?? 0) + 1;
    return { changed, state: s };
  }

  /** Whether the lobby should close itself: no connected player is looking at it any more. */
  function nobodyLeft(state, ctx) {
    return state.open && !state.viewers.some((u) => active(ctx, u) && !isGM(ctx, u));
  }

  /** The party database write: member_id_1..4 in seat order ("" for an empty seat), leader first. */
  function membersOf(state) {
    const out = {};
    for (let i = 0; i < SEATS; i++) out[`member_id_${i + 1}`] = state.seats[i]?.actorId ? `Actor.${state.seats[i].actorId}` : "";
    return out;
  }

  /** Each seated player's assigned character = their first (lowest) seat. */
  function charactersOf(state, ctx) {
    const out = {};
    for (const s of state.seats) if (s?.userId && !(s.userId in out) && userOf(ctx, s.userId) && !isGM(ctx, s.userId)) out[s.userId] = s.actorId;
    return out;
  }

  /** Seat order as actor ids, for "same party as last time". */
  function partyOf(state) {
    return state.seats.map((s) => s?.actorId ?? null);
  }

  TS.LobbyRules = Object.freeze({
    SEATS, emptyState, apply, prune, nobodyLeft, startCheck, forceCheck, voters, seatedUsers,
    canPick, mayClear, mayMove, membersOf, charactersOf, partyOf, ownerOf, owns,
  });
})();
