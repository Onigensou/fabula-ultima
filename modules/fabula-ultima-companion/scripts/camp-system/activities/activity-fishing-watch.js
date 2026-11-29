// ============================================================================
// Camp Activity — Fishing: who sees it (CAMP.FishingWatch)
//
// FISHING_START used to open the panel for the angler AND every GM, over
// whatever they had open (a Fabula Arcana duel, 2026-11-28). Watching is now
// opt-in (user 2026-11-29). Per client, when a session starts:
//
//   the angler            the panel opens, always
//   the stream Spectator  the panel opens, once nothing else is on its screen
//   a GM                  a call-out: "Keren is fishing. Watch / Not now"
//   a player, camp spot   the same call-out (the others keep roaming)
//   a player, elsewhere   the panel opens (camp activity, dungeon tile: the party
//                         is waiting on it), or the call-out if another window
//                         is already up
//
// Watch joins the live round through the late-join sync (camp-minigame-sync.js).
// A watcher who opted in can stop watching; a GM keeps following the next angler
// of the same event without being asked again.
//
// Nothing here drives the session: the GM-side resolvers in activity-fishing.js
// run the same with or without a panel on the GM's screen.
// ============================================================================
(() => {
  const CAMP = globalThis.CampSystem ??= {};
  const TAG = "[CampSystem][FishingWatch]";

  const FISH_ID    = "oni-camp-fish-ovl";
  const CALLOUT_ID = "oni-fish-callout";
  const LEAVE_ID   = "oni-fish-stop-watching";
  const STYLE_ID   = "oni-fish-watch-style";
  const LOCK_ID    = "fishing-watch";
  const KEEP_WATCHING_MS = 8000;   // next angler this soon after: same event

  const running = new Set();       // actor ids with a session (GM: the bait refund asks)
  let pending = null;              // START payload not open on this client
  let optedIn = false;             // the open panel was joined through the call-out
  let watchedUntil = 0;            // when the session this client opted into ended
  let waitTimer = null;

  const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
  const isStream = () => !!CAMP.MG?.isStreamSpectator?.();
  const runtime = () => globalThis.FUCompanion?.api?.MovementControlCameraRuntime ?? null;
  const lockMove = (on) => { try { on ? runtime()?.lockMovement?.(LOCK_ID) : runtime()?.unlockMovement?.(LOCK_ID); } catch {} };

  /** Another full-screen window is up on this client (its name, or null). */
  function otherWindow() {
    if (document.getElementById("fabula-arcana-window")) return "duel";
    if (globalThis.FUCompanion?.api?.gacha?.isOpen?.() || document.getElementById("gacha-fx")) return "gacha";
    for (const el of document.querySelectorAll('[id^="oni-camp-"][id$="-ovl"], #oni-curse-overlay')) {
      if (el.id !== FISH_ID) return "minigame";
    }
    return null;
  }

  function openPanel(payload) {
    removeCallout();
    pending = null;
    CAMP.FishingUI?.show(payload.actorId, payload.actorName, payload.stats, payload);
  }

  // ── session start ─────────────────────────────────────────────────────────
  function start(payload = {}) {
    if (!payload.actorId) return;
    running.add(payload.actorId);
    clearInterval(waitTimer);
    pending = null;

    const audience = Array.isArray(payload.audience) ? payload.audience : null;
    const invited  = !audience || audience.includes(game.user?.id);

    if (CAMP.MG?.isOwner?.(payload.actorId)) { optedIn = false; openPanel(payload); return; }

    if (isStream()) {
      optedIn = false;
      if (!otherWindow()) { openPanel(payload); return; }
      pending = payload;
      waitTimer = setInterval(() => {
        if (!pending) { clearInterval(waitTimer); return; }
        if (otherWindow()) return;
        clearInterval(waitTimer);
        join();
      }, 1000);
      return;
    }

    const autoPlayer = !game.user?.isGM && invited && !otherWindow();
    if (autoPlayer) { optedIn = false; openPanel(payload); return; }

    pending = payload;
    if (Date.now() - watchedUntil < KEEP_WATCHING_MS && !otherWindow()) { watch(); return; }
    showCallout(payload);
  }

  /** Open a session that is already running, at the point it has reached. */
  function join() {
    const p = pending;
    if (!p) return;
    openPanel(p);
    CAMP.MG?.requestSync?.("FISHING");
  }

  function watch() {
    if (!pending) { removeCallout(); return; }
    optedIn = true;
    join();
    lockMove(true);
    addLeaveButton();
  }

  /** Stop watching: closes this client's panel only. */
  function leave() {
    if (!optedIn) return;
    watchedUntil = 0;
    CAMP.FishingUI?.hide();
  }

  // FishingUI.hide() calls this: the panel on this client closed.
  function closed() {
    removeCallout();
    clearInterval(waitTimer);
    pending = null;
    if (optedIn) lockMove(false);
    optedIn = false;
    document.getElementById(LEAVE_ID)?.remove();
  }

  /** The session is over, on every client (FISHING_DONE). */
  function done(actorId) {
    if (actorId) running.delete(actorId); else running.clear();
    if (optedIn) watchedUntil = Date.now();
    closed();
  }

  // ── UI ────────────────────────────────────────────────────────────────────
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
#${CALLOUT_ID} { position: fixed; z-index: 10001; left: 50%; top: 70px; transform: translate(-50%, -220%);
  transition: transform .35s cubic-bezier(.2,.9,.3,1.15); min-width: 420px; padding: 10px 14px 10px 10px;
  display: flex; align-items: center; gap: 14px; user-select: none; border-radius: 14px;
  font-family: "Signika", "Segoe UI", sans-serif; color: #3a1e06; border: 2px solid #c9a44a;
  background: linear-gradient(168deg, #f8f0d4 0%, #ede0b0 100%);
  box-shadow: 0 0 0 2px #7a4e20, 0 0 0 4px #b8865a, 0 16px 40px rgba(0,0,0,.55); }
#${CALLOUT_ID}.is-on { transform: translate(-50%, 0); }
#${CALLOUT_ID} img { width: 52px; height: 52px; border-radius: 50%; object-fit: cover; object-position: 50% 12%;
  border: 3px solid #c9a44a; background: #fff; flex: 0 0 auto; }
#${CALLOUT_ID} .t1 { font-size: 19px; } #${CALLOUT_ID} .t1 b { color: #5c1f2e; }
#${CALLOUT_ID} .t2 { font-size: 13px; color: #6b4c2a; }
#${CALLOUT_ID} .acts { margin-left: auto; display: flex; gap: 8px; }
#${CALLOUT_ID} button, #${LEAVE_ID} { width: auto; padding: 7px 14px; border: 1px solid #9b7040; border-radius: 8px;
  cursor: pointer; background: linear-gradient(180deg, #7a5230, #5c3818); color: #f4e8c0; font: 15px "Signika", sans-serif; }
#${CALLOUT_ID} button:hover, #${LEAVE_ID}:hover { border-color: #f4d488; }
#${CALLOUT_ID} button.is-main { border-color: #f4d488; box-shadow: 0 0 0 2px #f4d488; }
#${LEAVE_ID} { position: fixed; z-index: 10002; right: 24px; top: 16px; }`;
    document.head.appendChild(s);
  }

  function showCallout(payload) {
    ensureStyle();
    removeCallout();
    const img = game.actors?.get(payload.actorId)?.img ?? "";
    const el = document.createElement("div");
    el.id = CALLOUT_ID;
    el.innerHTML = `${img ? `<img src="${esc(img)}" alt="">` : ""}
      <div><div class="t1"><b>${esc(payload.actorName)}</b> is fishing!</div>
           <div class="t2">${esc(canvas?.scene?.navName || canvas?.scene?.name || "")}</div></div>
      <div class="acts"><button type="button" class="is-main" data-watch>Watch</button>
        <button type="button" data-skip>Not now</button></div>`;
    document.body.appendChild(el);
    // Mouse only: the walker underneath keeps its keys.
    el.querySelector("[data-watch]").addEventListener("click", watch);
    el.querySelector("[data-skip]").addEventListener("click", () => { pending = null; removeCallout(); });
    requestAnimationFrame(() => el.classList.add("is-on"));
  }

  function removeCallout() { document.getElementById(CALLOUT_ID)?.remove(); }

  function addLeaveButton() {
    ensureStyle();
    document.getElementById(LEAVE_ID)?.remove();
    const b = document.createElement("button");
    b.id = LEAVE_ID;
    b.type = "button";
    b.textContent = "Stop watching";
    b.addEventListener("click", leave);
    document.body.appendChild(b);
  }

  CAMP.FishingWatch = {
    start, watch, leave, closed, done, otherWindow,
    isRunning: (actorId) => running.has(actorId),
    forget: (actorId) => running.delete(actorId),
    _debug: () => ({ pending: pending?.actorId ?? null, optedIn, running: [...running], other: otherWindow() }),
  };

  // The map changed under a call-out or a watched session.
  Hooks.on("canvasTearDown", () => { if (pending) { pending = null; clearInterval(waitTimer); removeCallout(); } });

  console.debug(TAG, "Fishing watch loaded.");
})();
