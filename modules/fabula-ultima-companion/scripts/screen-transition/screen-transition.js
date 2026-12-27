// Screen Transition System — PS1/PS2-era fade between scene changes
// Pure client-side DOM/CSS. No sockets. Each client runs independently.
(() => {
  const OVERLAY_ID  = "fu-screen-transition";
  const HOLD_MS     = 180;   // dark hold after canvasReady before revealing
  const FADE_OUT_MS = 700;   // ease-out reveal duration
  const POLL_MS     = 500;   // held-for-draw check (a failed draw fires no canvasReady)
  const STUCK_MS    = 90000; // a draw that never ends: reveal anyway rather than stay black
  const READY_MAX_MS = 7000; // the longest a reveal waits for this client's map set-up (reveal-gate.js)

  // IDLE | COVERED | PREPARING (drawn, waiting for the map's set-up) | FADING_OUT | SHATTER (the battle shatter hides the swap)
  let state   = "IDLE";
  // The map's set-up holds the reveal (painted-look story/time art, walk-behind overlays): reveal-gate.js.
  // Oni 12-27: the town square showed its day art, then the Day 1 storm art popped in after the reveal.
  const gate = window.oni?.RevealGate?.makeRevealGate?.({ maxMs: READY_MAX_MS }) ?? null;
  let lastReveal = null;     // the last gate wait: { ms, timedOut, holds, pending } (console, tests)
  let readyWaiters = [];     // whenReady() callers, answered when the gate opens
  function flushReady() {
    const w = readyWaiters; readyWaiters = [];
    for (const r of w) { try { r(lastReveal); } catch { /* a caller's own problem */ } }
  }
  let overlay = null;
  let glassBroken     = false;  // the shatter is past its cut: the scene shows through
  let blackUnderGlass = false;  // went black beneath the breaking glass
  let drawPoll = null;
  // Bumped whenever something takes the overlay over (cover, blackout, the
  // shatter taking it down). A fade only finishes if no one took the overlay
  // since it began: a cancelled fade's fallback timer once marked a fresh cover
  // IDLE while it was still black, so the next reveal returned early and the
  // screen stayed black until reload.
  let gen = 0;
  // The next cover's colour, once (window.oni.ScreenTransition.nextCover): an event
  // that changes scene under a whiteout (Change Scene) keeps it white through the load.
  let nextColor = null;

  // ── Overlay — created eagerly on ready so first transition has no cold cost ──

  function buildOverlay() {
    const el = document.createElement("div");
    el.id = OVERLAY_ID;
    Object.assign(el.style, {
      position:      "fixed",
      inset:         "0",
      zIndex:        "99999",
      background:    "#000",
      opacity:       "0",
      pointerEvents: "none",
      willChange:    "opacity",   // promote to compositor layer; transitions are GPU-only
    });
    document.body.appendChild(el);
    return el;
  }

  // Reading a layout property forces the browser to flush pending style changes
  // synchronously. Without this, opacity:1 is batched and may not paint before
  // Foundry's own DOM work in the same task queue.
  function forceReflow() { void overlay.offsetHeight; }

  // ── cover: instant-to-black ──────────────────────────────────────────────────
  // We do NOT use a CSS transition here. Any non-zero fade-in duration means the
  // overlay is semi-transparent when Foundry snaps the scene behind it. Going
  // black instantly (then revealing slowly) gives the same PS1/PS2 feel while
  // guaranteeing the snap is always hidden.
  // Accepts from any state so rapid double-switches are handled correctly.

  function cover() {
    gen++;
    // The battle shatter (battle-transition/shatter-transition.js) already
    // hides the scene swap behind its frozen, cracked frame: going black here
    // would cover the glass. Still announce the cover; the matching reveal
    // fires when the glass has cleared (fuc:shatterDone).
    if (document.body.classList.contains("fuc-shatter-active")) {
      if (glassBroken) {
        // the swap began after the glass broke: the shards are flying off a
        // scene being torn down, so black it out beneath them
        blackout();
        blackUnderGlass = true;
      } else {
        // a cover still up from an earlier scene change would sit behind the
        // glass and black out the battlefield it opens onto: take it down
        overlay.style.transition    = "none";
        overlay.style.opacity       = "0";
        overlay.style.pointerEvents = "none";
      }
      state = "SHATTER";
      gate?.close();
      flushReady();
      Hooks.callAll("oni:screenCovered");
      return;
    }
    overlay.style.transition    = "none";
    overlay.style.background    = nextColor || "#000";
    nextColor = null;
    overlay.style.opacity       = "1";
    overlay.style.pointerEvents = "all";
    forceReflow();   // commit to the GPU before this task continues
    state = "COVERED";
    gate?.reset();   // the new map's set-up may hold the reveal from here on
    // canvasReady normally reveals; a failed or hung draw never fires it
    watchDraw();
    // Anything that should not animate behind the black — badge entrances, etc.
    // — listens for this and waits for the matching reveal.
    Hooks.callAll("oni:screenCovered");
  }

  function blackout() {
    gen++;
    overlay.style.transition    = "none";
    overlay.style.background    = "#000";
    overlay.style.opacity       = "1";
    overlay.style.pointerEvents = "all";
    forceReflow();
  }

  // Foundry sets canvas.loading for the whole of Canvas#draw and clears it just
  // after canvasReady — or when a draw fails / draws blank, with no canvasReady.
  const canvasDrawing = () => globalThis.canvas?.loading === true;

  // ── holdUntilDrawn: the glass cleared before this client's scene drew ───────
  // The shatter gives up waiting on a slow client (a big asset holds Foundry's
  // loader at 99%). Stay black instead of showing the half-drawn scene:
  // canvasReady reveals it, and the poll covers a draw that ends without one.

  function holdUntilDrawn() {
    blackout();
    state = "COVERED";
    gate?.reset();
    watchDraw();
  }

  // ── watchDraw: never stay black on a draw that ends without canvasReady ─────
  // Foundry's texture-load and group-draw failures (and a blank draw) clear
  // canvas.loading and return with no canvasReady, so the cover would hold
  // forever and the player F5s — re-downloading the whole world. Reveal once the
  // draw is over, or after STUCK_MS on a draw that never ends.

  function watchDraw() {
    const t0 = Date.now();
    clearInterval(drawPoll);
    drawPoll = setInterval(() => {
      if (state !== "COVERED") { clearInterval(drawPoll); return; }
      if (canvasDrawing() && Date.now() - t0 < STUCK_MS) return;
      clearInterval(drawPoll);
      reveal();
    }, POLL_MS);
  }

  // ── Flag check — read the destination scene's disableTransition flag ─────────

  function isTransitionDisabled() {
    try {
      return !!canvas?.scene?.flags?.["fabula-ultima-companion"]?.oniFabula?.general?.disableTransition;
    } catch { return false; }
  }

  // ── reveal: rAF-gated ease-out ───────────────────────────────────────────────
  // canvasReady fires when Foundry's canvas data is ready, but PIXI may not have
  // painted its first frame yet. Two requestAnimationFrame calls step past that
  // rendering boundary so we never reveal a blank scene.

  function reveal() {
    // Heal: marked IDLE but still black (whatever left it so) — a scene that
    // finished drawing must never stay hidden.
    if (state === "IDLE" && parseFloat(overlay.style.opacity || "0") > 0.01
        && !document.body.classList.contains("fuc-shatter-active")) {
      state = "COVERED";
    }
    if (state !== "COVERED") return;

    // Drawn; now wait for the map's set-up on THIS client (reveal-gate.js), at most READY_MAX_MS.
    // One task first, so every canvasReady handler (some register after this one) has handed in its hold.
    state = "PREPARING";
    const mine = gen;
    setTimeout(async () => {
      let r = null;
      try { r = gate ? await gate.wait() : null; }
      catch (e) { console.warn("[ScreenTransition] reveal gate failed; revealing", e); }
      if (mine !== gen || state !== "PREPARING") return;   // covered again (or the shatter took it) meanwhile
      if (r && !r.stale) {
        lastReveal = { scene: canvas?.scene?.name ?? null, at: Date.now(), ...r };
        const msg = window.oni?.RevealGate?.describeWait?.(r);
        if (msg) console[msg.level === "warn" ? "warn" : "info"](`[ScreenTransition] ${canvas?.scene?.name ?? "scene"}: ${msg.text}`);
      }
      state = "COVERED";
      fadeOff();
    }, 0);
  }

  function fadeOff() {
    if (state !== "COVERED") return;
    flushReady();   // the map is set up: event rows waiting on whenReady() carry on as the fade starts

    // If the destination scene has disableTransition set, skip the animation
    // entirely and snap the overlay off immediately.
    if (isTransitionDisabled()) {
      overlay.style.transition    = "none";
      overlay.style.opacity       = "0";
      overlay.style.pointerEvents = "none";
      forceReflow();
      state = "IDLE";
      Hooks.callAll("oni:screenRevealed");   // snapped, but still "now visible"
      return;
    }

    state = "FADING_OUT";
    const mine = gen;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (mine !== gen) return;   // covered again before the fade began
          overlay.style.transition = `opacity ${FADE_OUT_MS}ms ease-out`;
          overlay.style.opacity    = "0";

          // Primary cleanup via transitionend.
          // Fallback timer guards against transitionend not firing (e.g. if
          // opacity was already 0, or the element was briefly detached).
          const cleanup = () => {
            if (mine !== gen) return;   // covered mid-fade: that cover owns it now
            overlay.style.pointerEvents = "none";
            state = "IDLE";
            // The scene image is now fully visible — safe to play entrances.
            Hooks.callAll("oni:screenRevealed");
          };

          const fallback = setTimeout(cleanup, FADE_OUT_MS + 100);

          overlay.addEventListener("transitionend", () => {
            clearTimeout(fallback);
            cleanup();
          }, { once: true });

        }, HOLD_MS);
      });
    });
  }

  // ── Boot ─────────────────────────────────────────────────────────────────────

  window.oni = window.oni || {};
  window.oni.ScreenTransition = {
    /** The next scene-change cover in this colour instead of black (once). */
    nextCover(color) { nextColor = typeof color === "string" && color.trim() ? color.trim() : null; },
    /**
     * Keep the scene-change curtain up until `work` (a promise, or a function returning one) settles, at most
     * READY_MAX_MS for all holds together. Only while a curtain is up (canvasTearDown .. reveal): call it from a
     * canvasInit / canvasReady handler. Returns false (and does nothing) when there is no curtain to hold.
     */
    hold(label, work) {
      if (!gate || (state !== "COVERED" && state !== "PREPARING")) return false;
      return gate.hold(label, work);
    },
    /** True while a scene-change curtain is up and has not started to fade. */
    get preparing() { return state === "COVERED" || state === "PREPARING"; },
    /** Resolves once this client's map is set up and the curtain starts to lift (at once when no curtain is up). */
    whenReady(maxMs = READY_MAX_MS + 2000) {
      if (state !== "COVERED" && state !== "PREPARING") return Promise.resolve(lastReveal);
      return new Promise((resolve) => {
        const t = setTimeout(() => resolve(lastReveal), maxMs);
        readyWaiters.push((r) => { clearTimeout(t); resolve(r); });
      });
    },
    /** The last reveal's gate wait (console / tests): { scene, ms, timedOut, holds, pending }. */
    lastReveal: () => lastReveal,
    state: () => state,
  };

  Hooks.once("ready", () => {
    overlay = buildOverlay();

    Hooks.on("canvasTearDown", cover);
    Hooks.on("canvasReady",    reveal);
    // the shatter is up: any black cover still showing would sit behind the glass
    Hooks.on("fuc:shatterStart", () => {
      glassBroken = blackUnderGlass = false;
      if (state !== "COVERED" && state !== "PREPARING" && state !== "FADING_OUT") return;
      gen++;
      overlay.style.transition    = "none";
      overlay.style.opacity       = "0";
      overlay.style.pointerEvents = "none";
      state = "SHATTER";
      gate?.close();
      flushReady();
    });
    // the glass breaks on a scene still drawing: go black beneath it (z 99999,
    // under the glass) so the shards fly off black, not a half-drawn scene
    Hooks.on("fuc:shatterBreak", () => {
      glassBroken = true;
      if (state !== "SHATTER" || !canvasDrawing()) return;
      blackout();
      blackUnderGlass = true;
    });
    Hooks.on("fuc:shatterDone", () => {
      const wasBlack = blackUnderGlass;
      glassBroken = blackUnderGlass = false;
      if (state !== "SHATTER") return;
      if (canvasDrawing()) { holdUntilDrawn(); return; }
      // drew while the shards were flying: fade the black off as usual
      if (wasBlack) { state = "COVERED"; reveal(); return; }
      state = "IDLE";
      Hooks.callAll("oni:screenRevealed");
    });
  });
})();
