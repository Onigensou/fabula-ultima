/**
 * local-walk.js
 * Fabula Ultima Companion - the walking player's own screen moves the party first
 * Foundry VTT v12
 *
 * The client that walks a token draws it itself, every frame, straight from
 * the held keys or the clicked point (walls: walk-core.js). The server is told
 * where the token is a few times a second; every other client glides to those
 * positions, a moment behind.
 *
 * Why: a walk used to be a chain of one-square moves, each played only when
 * the server answered. Any delay then showed: a late step played after the key
 * was let go, a stop landed behind the party and pulled it back, and two moves
 * in the air merged into a fast diagonal nobody pressed (Oni, 2027-01-01).
 *
 * Rules that keep this safe:
 * - One report is in the air at a time; the newest position goes next. A stop
 *   made because something takes over (an event, a lock) is sent at once.
 * - This client ignores the echo of its own reports: they describe the past.
 * - Anybody else moving the token (an event, the GM, a door) ends the walk and
 *   is shown as it always was.
 * - Who may walk, and when, is not decided here: movementControl-cameraRuntime.js
 *   hands in a host with those answers.
 *
 * World setting "Walking" (walkEngine): "local", or "classic" for the old way.
 *
 * Globals:
 *   globalThis.__ONI_LOCAL_WALK__   { create(host), walker }
 */
(() => {
  const GLOBAL_KEY = "__ONI_LOCAL_WALK__";
  if (globalThis[GLOBAL_KEY]) return;

  const MODULE_ID = "fabula-ultima-companion";
  const SETTING = "walkEngine";

  // Feel. Read live, so a test copy can tune them while walking.
  const TUNE = {
    radiusPx: 4,           // how near a wall the token's centre may come
    slideMaxDeg: 70,       // slide along a wall this far off the key's way; steeper: stand still
    sendEveryMs: 200,      // how often a walk is reported to the server
    firstSendMs: 50,       // the first report of a walk, so watchers see it start
    watcherSlack: 1.15,    // watchers glide a little longer than the gap, so a late report does not stop them
    cornerGrid: [0.08, 0.16, 0.24],   // step round a corner caught by this much of a square
    cornerAheadGrid: 0.5,
    cornerPace: 0.8,
    arrivePx: 1.5,
    stuckMs: 150           // a click walk that gets no nearer for this long is over
  };

  // A freeze must not become a leap: a frame much longer than the ones before it
  // counts as a normal one, and the walk goes on from where it was seen last.
  // A screen that is slow all the time keeps its full walking pace.
  const MAX_FRAME_MS = 100;
  const MIN_FRAME_CAP_MS = 34;

  function create(host) {
    const core = globalThis.__ONI_WALK_CORE__;
    const W = {
      tokenId: null,
      owned: false,        // the drawn position is ours (walking, or stopped and not moved by anyone since)
      active: false,
      x: 0, y: 0,          // the token's top-left, with fractions while it walks
      target: null,        // a clicked point (token centre), or null: the keys lead
      best: Infinity, bestAt: 0,
      lastSendAt: 0, sentDir: null,
      inFlight: false, dirty: false, final: false,
      interrupted: false,  // cut short with the keys still held, by something that may be over in a moment
      ended: null,         // { why, at }: for the walk test's recorder
      taken: null,         // where somebody else put the token while a report of ours was in the air
      waiters: [],
      endedAt: -Infinity,
      pose: { busy: false, freeUntil: 0 },
      last: { dir: null, rate: 1, speed: 3 },
      tickFn: null,
      frameMs: 16.7,
      stats: { frames: 0, sent: 0, yields: 0, restored: 0, errors: 0 }
    };

    const now = () => performance.now();
    const tokenOf = () => (W.tokenId ? canvas?.tokens?.get(W.tokenId) ?? null : null);
    const half = (t) => ({ x: t.w / 2, y: t.h / 2 });

    function enabled() {
      if (!core) return false;
      if (api.force !== null) return api.force;
      try { return game.settings.get(MODULE_ID, SETTING) !== "classic"; } catch { return true; }
    }

    // ---------------------------------------------------------------- drawing
    // A zero-length animation puts the token there now and goes through
    // everything Foundry does for a moving token (sight, sounds, its document's
    // live x / y), so whatever follows a walking token follows this one too.
    const drawAt = (token, x, y) => Object.getPrototypeOf(token).animate.call(token, { x, y }, { duration: 0 });

    // The echo of our own reports would glide the token back to where it was.
    function adopt(token) {
      if (token.__oniLocalWalk) return;
      token.__oniLocalWalk = true;
      token.animate = function (to, options) {
        if (W.tokenId === this.id && options?.oniWalker === game.user?.id) {
          if (W.owned) return drawAt(this, W.x, W.y);
          if (W.taken) return Promise.resolve();   // overtaken by somebody else's move; see report()
        }
        return Object.getPrototypeOf(this).animate.call(this, to, options);
      };
    }

    function begin(token) {
      if (W.tokenId !== token.id || !W.owned) {
        W.tokenId = token.id;
        W.x = token.x;
        W.y = token.y;
      }
      adopt(token);
      W.interrupted = false;
      W.owned = true;
      W.taken = null;
      if (!W.active) {
        W.active = true;
        W.final = false;
        W.sentDir = null;
        W.lastSendAt = now() - TUNE.sendEveryMs + TUNE.firstSendMs;
      }
      attach();
    }

    // Somebody else moved the token: theirs counts from here.
    function giveUp(why = "moved by something else") {
      if (W.active || W.owned) W.stats.yields++;
      if (W.active) { W.interrupted = !W.target; W.ended = { why, at: now() }; }
      W.active = false;
      W.owned = false;
      W.target = null;
      W.dirty = false;
      W.final = false;
      W.endedAt = now();
      settleWaiters();
    }

    // ---------------------------------------------------------------- walls
    function wallsFor(token, centre) {
      const out = [];
      for (const e of canvas.edges?.values?.() ?? []) {
        if (!e?.move || e.type === "innerBounds" || e.type === "outerBounds") continue;
        out.push({ ax: e.a.x, ay: e.a.y, bx: e.b.x, by: e.b.y, side: e.direction || 0 });
      }
      for (const e of host.solidEdges(token, centre)) out.push({ ax: e.a.x, ay: e.a.y, bx: e.b.x, by: e.b.y, r: 1 });
      return out;
    }

    function boundsFor(token) {
      const r = canvas.dimensions?.sceneRect, h = half(token);
      return r ? { x0: r.x + h.x, y0: r.y + h.y, x1: r.x + r.width - h.x, y1: r.y + r.height - h.y } : null;
    }

    const stepOptions = (token) => ({ radius: TUNE.radiusPx, slideMaxDeg: TUNE.slideMaxDeg, bounds: boundsFor(token) });

    // ---------------------------------------------------------------- telling the server
    function report({ now: atOnce = false } = {}) {
      const token = tokenOf(), doc = token?.document;
      if (!doc?.isOwner) { W.dirty = W.final = false; settleWaiters(); return; }
      if (W.inFlight && !atOnce) return;

      const final = W.final, t = now();
      const x = Math.round(W.x), y = Math.round(W.y);
      W.dirty = false;
      W.final = false;
      if (!W.inFlight && x === doc._source.x && y === doc._source.y) { settleWaiters(); return; }

      const gap = Math.min(400, Math.max(50, (t - W.lastSendAt) * (final ? 1 : TUNE.watcherSlack)));
      W.lastSendAt = t;
      W.sentDir = W.last.dir;
      W.stats.sent++;
      const options = {
        animate: true,
        // oniWalker: whose own screen already shows this.
        animation: { duration: Math.round(gap), movementSpeed: W.last.speed, oniWalker: game.user.id },
        oniWalk: true,
        oniWalkRate: W.last.rate
      };
      if (W.last.dir) options.oniWalkFacing = { x: W.last.dir.x, y: W.last.dir.y };
      if (final) options.oniBypassGate = true;   // where it stopped must be saved even when a lock is why it stopped
      if (atOnce) options.diff = false;          // compared with a position that is about to change, half of it could be left out

      W.inFlight = true;
      const mine = (W.flight = (W.flight ?? 0) + 1);
      let saved = true;
      doc.update({ x, y }, options)
        .catch((err) => { saved = false; W.stats.errors++; console.warn("[LocalWalk] the position was not saved", err?.message ?? err); })
        .finally(() => {
          if (mine !== W.flight) return;         // a later one is in the air
          W.inFlight = false;
          const theirs = W.taken;
          W.taken = null;
          // Our report reached the server after somebody else's move and undid
          // it there: put the token back where they wanted it.
          if (theirs && saved && (doc._source.x !== theirs.x || doc._source.y !== theirs.y)) {
            W.stats.restored++;
            doc.update(theirs, { diff: false, oniBypassGate: true }).catch(() => {});
          }
          if (W.final || (W.dirty && !W.active)) report();
          else if (!W.active) settleWaiters();
        });
    }

    function settleWaiters() {
      if (W.inFlight || W.final) return;
      for (const done of W.waiters.splice(0)) done();
    }

    // ---------------------------------------------------------------- stopping
    /**
     * Stop where the token is drawn. Resolves when the server knows. now: do
     * not wait for a report already in the air (an event is taking over).
     */
    function stop({ now: atOnce = false } = {}) {
      W.target = null;
      const token = tokenOf();
      if (W.active) {
        W.active = false;
        W.endedAt = now();
        if (token) {
          const h = half(token), c = { x: W.x + h.x, y: W.y + h.y };
          const s = core.settle(c, wallsFor(token, c), { radius: TUNE.radiusPx, offset: { x: -h.x, y: -h.y } });
          W.x = Math.round(s.x - h.x);
          W.y = Math.round(s.y - h.y);
          drawAt(token, W.x, W.y);
          host.restAt?.(token, W.x, W.y);
          W.final = true;
        }
      } else if (!(atOnce && W.owned && (W.inFlight || W.dirty))) {
        return waitSaved();
      } else {
        W.final = true;
      }
      report({ now: atOnce });
      return waitSaved();
    }

    function waitSaved() {
      if (!W.inFlight && !W.final) return Promise.resolve();
      return new Promise((done) => W.waiters.push(done));
    }

    // ---------------------------------------------------------------- walking
    function heading(token) {
      if (!W.target) return host.keyVector();
      const h = half(token), dx = W.target.x - (W.x + h.x), dy = W.target.y - (W.y + h.y), d = Math.hypot(dx, dy);
      if (d < TUNE.arrivePx) return null;
      if (d < W.best - 0.5) { W.best = d; W.bestAt = now(); }
      else if (now() - W.bestAt > TUNE.stuckMs) return null;
      return { x: dx / d, y: dy / d, left: d };
    }

    // Seated, asleep or bathing: pose-spots stands the character up, or takes a
    // bather ashore, before it walks on. Returns false while that is going on.
    function poseAllows(token, centre, u) {
      if (!host.isPosed(token)) return true;
      const P = W.pose;
      if (P.busy) return false;
      if (now() < P.freeUntil) return true;
      const g = canvas.dimensions?.size || 100;
      P.busy = true;
      Promise.resolve(host.beforeWalk(token, { x: centre.x + u.x * g, y: centre.y + u.y * g }))
        .catch(() => false)
        .then((moved) => {
          P.busy = false;
          P.freeUntil = now() + 100;
          const t = tokenOf();
          if (moved && t) { W.x = t.document._source.x; W.y = t.document._source.y; }
        });
      return false;
    }

    // Any other change to the token (its facing, a status) makes Foundry put it
    // back at the saved position, which is behind ours until the last report is
    // answered: a stopped party jumped back for a moment (sandbox, 2027-01-01).
    function holdStill() {
      const token = W.owned ? tokenOf() : null;
      if (!token || token.destroyed) return;
      const doc = token.document;
      if (Math.abs(doc.x - W.x) > 0.01 || Math.abs(doc.y - W.y) > 0.01) drawAt(token, W.x, W.y);
    }

    // The keys are still held and what cut the walk short is over: walk on.
    function goOn() {
      if (!W.interrupted) return;
      if (!host.keyVector()) { W.interrupted = false; return; }
      if (now() - W.endedAt < 150 || game.paused || !host.canMove()) return;
      const token = host.getToken(), src = token?.document?._source;
      if (!src || token.destroyed || (!W.owned && (Math.abs(token.x - src.x) > 0.5 || Math.abs(token.y - src.y) > 0.5))) return;
      api.walkKeys();
    }

    function tick() {
      if (!W.active) { holdStill(); goOn(); return; }
      const token = tokenOf();
      if (!token || token.destroyed || host.getToken()?.id !== W.tokenId) { giveUp("party token changed"); return; }
      if (game.paused || !host.canMove()) {
        stop();
        W.interrupted = !game.paused;
        W.ended = { why: game.paused ? "paused" : "may not move now", at: now() };
        return;
      }

      const u = heading(token);
      if (!u) { stop(); return; }

      W.stats.frames++;
      const real = Math.min(MAX_FRAME_MS, canvas.app.ticker.elapsedMS || 16.7);
      const ms = Math.min(real, Math.max(MIN_FRAME_CAP_MS, W.frameMs * 1.5));
      W.frameMs += (real - W.frameMs) * 0.1;
      const h = half(token), c = { x: W.x + h.x, y: W.y + h.y };
      if (!poseAllows(token, c, u)) return;

      const g = canvas.dimensions?.size || 100;
      const art = host.pace(token, c, u);        // squares a second, and how fast the walk art plays
      let dist = g * art.speed * ms / 1000;
      if (u.left !== undefined) dist = Math.min(dist, u.left);

      const walls = wallsFor(token, c), options = stepOptions(token);
      let r = core.step(c, u, dist, walls, options);

      if (!W.target && r.touched && r.moved < dist * 0.3 && (u.x === 0 || u.y === 0)) {
        const v = core.roundCorner(c, u, walls, { ...options, offsets: TUNE.cornerGrid.map((k) => k * g), ahead: TUNE.cornerAheadGrid * g });
        if (v) r = core.step(c, v, dist * TUNE.cornerPace, walls, options);
      }

      // Less than a tenth of a step is a wall, not a walk (the last half pixel of a stop on whole pixels).
      const moved = r.moved > Math.max(0.05, Math.min(dist, h.x) * 0.1);
      const dir = { x: u.x, y: u.y };
      // A walk that slides plays its steps slower; never so slow that it looks frozen.
      const rate = art.rate * (moved ? Math.max(0.6, Math.min(1, r.moved / Math.max(0.01, dist))) : 1);
      const facing = W.target ? null : dir;
      W.last = { dir: facing, rate, speed: art.speed };
      host.showFacing(token, facing, rate, moved);

      if (moved) {
        W.x = r.x - h.x;
        W.y = r.y - h.y;
        W.dirty = true;
      }
      drawAt(token, W.x, W.y);

      const t = now();
      const turned = !!W.sentDir && !!facing && (W.sentDir.x !== facing.x || W.sentDir.y !== facing.y);
      if (W.dirty && (t - W.lastSendAt >= TUNE.sendEveryMs || (turned && t - W.lastSendAt >= TUNE.firstSendMs))) report();
    }

    // Just before Foundry applies the frame's token changes.
    function attach() {
      if (W.tickFn || !canvas?.app?.ticker) return;
      W.tickFn = () => { try { tick(); } catch (err) { console.error("[LocalWalk]", err); giveUp("error"); } };
      canvas.app.ticker.add(W.tickFn, null, PIXI.UPDATE_PRIORITY.OBJECTS + 1);
    }

    function reset() {
      if (W.tickFn) canvas?.app?.ticker?.remove(W.tickFn);
      W.tickFn = null;
      W.tokenId = null;
      W.interrupted = W.active = W.owned = W.inFlight = W.dirty = W.final = false;
      W.flight = (W.flight ?? 0) + 1;
      W.target = null;
      W.taken = null;
      W.pose = { busy: false, freeUntil: 0 };
      for (const done of W.waiters.splice(0)) done();
    }

    // ---------------------------------------------------------------- outside moves
    Hooks.on("updateToken", (doc, change, options, userId) => {
      if (doc.id !== W.tokenId || !W.owned) return;
      if (!("x" in change) && !("y" in change)) return;
      if (options?.animation?.oniWalker === game.user?.id) return;
      // Put somewhere in one go while the keys are held (stepping out of a bath): walk on from there.
      if (options?.animate === false && userId === game.user?.id && W.active) {
        W.x = doc._source.x;
        W.y = doc._source.y;
        W.dirty = false;
        return;
      }
      const overtaken = W.inFlight ? { x: doc._source.x, y: doc._source.y } : null;
      giveUp();
      W.taken = overtaken;
      // A move along one axis only says nothing about the other, where our own
      // steps had already gone further than the server knew.
      const token = doc.object;
      if (token && options?.animate !== false) Object.getPrototypeOf(token).animate.call(token, { x: doc._source.x, y: doc._source.y }, { ...(options?.animation ?? {}) });
    });
    Hooks.on("canvasTearDown", () => { if (W.active) stop({ now: true }); reset(); });

    const api = {
      state: W,
      TUNE,
      force: null,         // true / false overrides the setting on this client (tests)
      enabled,
      isWalking: () => W.active,
      /** Milliseconds since the last walk ended. */
      restedFor: () => (W.active ? 0 : now() - W.endedAt),
      /** The held keys changed: walk their way, or stop when none are left. */
      walkKeys() {
        const token = host.getToken();
        if (!host.keyVector()) { if (W.active && !W.target) stop(); return; }
        if (game.paused || !token?.document?.isOwner || !host.canMove()) return;
        W.target = null;
        begin(token);
      },
      /** Walk toward a point of the map (where the token's centre should go). */
      walkTo(point) {
        const token = host.getToken();
        if (game.paused || !token?.document?.isOwner || !host.canMove()) return;
        begin(token);
        W.target = { x: point.x, y: point.y };
        W.best = Infinity;
        W.bestAt = now();
      },
      stop,
      reset
    };
    globalThis[GLOBAL_KEY].walker = api;
    return api;
  }

  globalThis[GLOBAL_KEY] = { installed: true, SETTING, TUNE, create, walker: null };

  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING, {
      name: "Walking",
      hint: "How the party walks on exploration maps and in camp. New: the walking player's own screen moves first, without waiting for the server. Classic: the older way, every step waits for the server.",
      scope: "world",
      config: true,
      type: String,
      choices: { local: "New", classic: "Classic" },
      default: "local"
    });
  });
})();
