/**
 * [ONI] Event System — Sound and screen actions
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-media.js
 *
 * What this does:
 * - Registers these event actions:
 *     Play Sound       a one-shot sound effect on every client
 *     Play BGM         a playlist track, by default only until the event ends
 *     Stop BGM         stops it with a fade; music it moved aside comes back
 *     Screen Effect    fade out / fade in / flash / shake / tint / letterbox
 *                      bars in and out / clear / freeze frame / unfreeze
 *     Play Animation   an image or video, fullscreen or at a point on the map,
 *                      over everything or among the tokens (event-worldFx.js);
 *                      "hold the last frame" keeps it up until Stop Animation
 *     Stop Animation   removes held animations of the event, by hold name
 *
 * How it fits together:
 * - The row runs on the GM, which tells every client to play it
 *   (event-client.js) and times any "wait for completion" itself, so a
 *   hidden or slow client cannot hold the event up.
 * - Screen effects and fullscreen animations sit above the map and tokens
 *   and below dialogue bubbles and the interface, so a line can still be
 *   read over a black screen.
 * - A fade, tint or letterbox stays until a later row lifts it or the event
 *   ends; so does a held animation.
 * - Shake moves the canvas element, not the camera, so it cannot fight the
 *   follow camera.
 * - A hidden tab draws nothing: one-shots (flash, shake, animations) are
 *   dropped there, lasting states (fade, tint) are applied at once, so the
 *   screen is right when the player comes back.
 * - The GM is not shown screen effects or fullscreen animations (see
 *   event-client.js); the status chip says "screen faded" instead. Sounds
 *   and animations on the map play for the GM too: they block nothing.
 * - Freeze frame (the CS001 mockup's, r3c): on a player's screen the map stops
 *   where it is (Foundry's frame loop is stopped, so tokens mid-walk, weather,
 *   particles and clips on the map all hold; their videos and particle emitters
 *   are paused too, so they run on from the same spot), greys, darkens at the
 *   edges and marks the target token with a red ring and "!". Dialogue, panels
 *   and other screen effects keep running. Unfreeze lets it all run on. The GM
 *   keeps working (chip: "frozen"); a GM viewing as a player gets the look and
 *   Foundry's animations held, but not the stopped frame loop, so the GM's own
 *   rows can never stall on it. The event's end unfreezes.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsMedia]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsMedia?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Client = window.oni.EventSystem.Client;
  if (!Logic || !EventRegistry || !Client) {
    console.error(INSTALL_TAG, "Missing Logic, EventRegistry or Client. Check load order.");
    return;
  }

  const KIND_SOUND = "sound.play";
  const KIND_SCREEN = "screen.effect";
  const KIND_ANIMATION = "screen.animation";
  const KIND_BGM_FADE = "bgm.fade";
  const KIND_ANIMATION_STOP = "screen.animation.stop";

  const STYLE_ID = "oni-event-screen-style";
  const SCREEN_LAYER_ID = "oni-event-screen-layer";
  const WORLD_LAYER_ID = "oni-event-world-layer";
  const LETTERBOX_LAYER_ID = "oni-event-letterbox-layer";

  const SOUND_WAIT_CAP_MS = 15000;
  const ANIMATION_CAP_MS = 30000;
  const IMAGE_DEFAULT_MS = 2000;
  const METADATA_TIMEOUT_MS = 4000;
  const END_FADE_MS = 400;
  const STOP_DEFAULT_FADE_MS = 150;
  const BGM_END_FADE_MS = 1000;

  const flow = () => window.oni.EventSystem.Flow;
  const gameState = () => window.oni.EventSystem.GameState ?? window.oni.GameState ?? null;

  // {var:Name} in a token name, read on the GM when the row runs.
  function withVariables(text) {
    const raw = String(text ?? "");
    const state = gameState();
    if (!raw.includes("{") || !state?.getVariable || !Logic.substituteVars) return raw;
    return Logic.substituteVars(raw, (name) => (state.getVariableText ?? state.getVariable)(name));
  }

  function hiddenTab() {
    return globalThis.FUCompanion?.api?.vfxSuppressed?.() === true;
  }

  // True when the party token stands left of the named token (a marker), so a
  // picture drawn for one side can be mirrored for the other. Blank = never.
  function partyLeftOf(name, partyTokenId) {
    const wanted = String(name ?? "").trim().toLowerCase();
    if (!wanted || !canvas?.ready) return false;
    const ref = (canvas.tokens?.placeables ?? []).find(t => String(t.name ?? "").trim().toLowerCase() === wanted);
    const party = canvas.tokens?.get(partyTokenId)
      ?? window.oni?.EventSystem?.RowsCamera?.partyToken?.({ partyTokenId })
      ?? null;
    if (!ref || !party) return false;
    return party.center.x < ref.center.x;
  }

  function clampNumber(raw, low, high, fallback) {
    return Math.min(high, Math.max(low, Logic.toNumber(raw, fallback)));
  }

  function isVideo(src) {
    return /\.(webm|mp4|m4v|ogv)(\?.*)?$/i.test(String(src || ""));
  }

  // Play Animation's playback rate for a video: 0.5 = half speed. Still images ignore it.
  const SPEED_MIN = 0.25;
  const SPEED_MAX = 4;
  const speedOf = (raw) => clampNumber(raw, SPEED_MIN, SPEED_MAX, 1);

  /**
   * How long (real ms) a Play Animation's "wait for completion" waits. A set
   * duration is real time already; a video's own length is stretched by its
   * speed (0.8 s at 0.5 = 1.6 s). The 30 s cap is on real time; a held one has
   * no cap, as before. 0 = no wait.
   */
  function animationWaitMs({ durationMs = 0, mediaMs = 0, video = false, hold = false, speed = 1 } = {}) {
    const fixed = Math.max(0, Number(durationMs) || 0);
    const ms = fixed > 0 ? fixed
      : video ? Math.max(0, Number(mediaMs) || 0) / speedOf(speed)
      : (hold ? 0 : IMAGE_DEFAULT_MS);
    if (!(ms > 0)) return 0;
    return hold ? ms : Math.min(ANIMATION_CAP_MS, ms);
  }

  // The name Stop Animation finds a held animation by: the row's own name, or
  // else the file's, compared without case or extension ("Smoke" finds
  // ".../smoke.webm"). "" = no name, which Stop Animation reads as "all".
  function holdKey(name, src = "") {
    const raw = String(name ?? "").trim() || String(src ?? "").trim().split(/[?#]/)[0].split("/").pop();
    let key = String(raw || "").trim().toLowerCase();
    try { key = decodeURIComponent(key); } catch (_) {}
    return key.replace(/\.(webm|mp4|m4v|ogv|png|jpe?g|gif|webp|apng|avif|svg)$/i, "").trim();
  }

  // ------------------------------------------------------------
  // Sound: fetch + decode, on Foundry's interface audio context
  // ------------------------------------------------------------
  // Not Foundry's own player: it loads through an <audio> element, which
  // refuses some of the WAV files in the asset library that decode fine
  // (measured: Sound/switch_mode.wav, "Failed to load audio element"). The
  // battle SFX play this way for the same reason (director-sfx.js).
  const audioBuffers = new Map();   // src -> Promise<AudioBuffer>
  let ownContext = null;

  function audioContext() {
    const shared = game.audio?.interface;
    if (shared && typeof shared.decodeAudioData === "function") return shared;
    ownContext ??= new (window.AudioContext || window.webkitAudioContext)();
    return ownContext;
  }

  function loadSound(src) {
    if (!audioBuffers.has(src)) {
      const loading = fetch(src)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((bytes) => audioContext().decodeAudioData(bytes));

      // A failed load is not remembered: the file may be fixed and tried again.
      loading.catch(() => audioBuffers.delete(src));
      audioBuffers.set(src, loading);
    }
    return audioBuffers.get(src);
  }

  // Each player's own Interface volume slider still applies.
  function interfaceVolume() {
    try {
      const v = Number(game.settings.get("core", "globalInterfaceVolume"));
      return Number.isFinite(v) ? v : 1;
    } catch (_) {
      return 1;
    }
  }

  async function playSound(src, volume = 0.6) {
    const ctx = audioContext();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    const buffer = await loadSound(src);
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = clampNumber(volume, 0, 1, 0.6) * interfaceVolume();
    node.buffer = buffer;
    node.connect(gain).connect(ctx.destination);
    node.onended = () => { try { node.disconnect(); gain.disconnect(); } catch (_) {} };
    node.start(0);
    return buffer.duration * 1000;
  }

  async function soundDurationMs(src) {
    try {
      return (await loadSound(src)).duration * 1000;
    } catch (_) {
      return 0;
    }
  }

  // How long a video runs, in ms; 0 when it cannot be told in time.
  function mediaDurationMs(src, tag) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ms) => {
        if (settled) return;
        settled = true;
        resolve(Number.isFinite(ms) && ms > 0 ? ms : 0);
      };

      try {
        const el = document.createElement(tag);
        el.preload = "metadata";
        el.addEventListener("loadedmetadata", () => finish(el.duration * 1000), { once: true });
        el.addEventListener("error", () => finish(0), { once: true });
        el.src = src;
      } catch (_) {
        finish(0);
      }

      setTimeout(() => finish(0), METADATA_TIMEOUT_MS);
    });
  }

  // ------------------------------------------------------------
  // Layers
  // ------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    // Above the canvas and the token HUD, below Foundry's interface, our
    // overhead buttons and the dialogue bubbles. The letterbox bars sit just
    // over the screen layer (a fullscreen animation plays inside the frame)
    // and under Floating Text (60), the GM chip (95), the Fabula Point tab
    // (9000) and the dialogue boxes (100000).
    style.textContent = `
      #${SCREEN_LAYER_ID}, #${WORLD_LAYER_ID}, #${LETTERBOX_LAYER_ID} {
        position: fixed;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
      }
      #${WORLD_LAYER_ID} { z-index: 24; }
      #${SCREEN_LAYER_ID} { z-index: 25; }
      #${LETTERBOX_LAYER_ID} { z-index: 26; }

      #${LETTERBOX_LAYER_ID} > .oni-event-letterbox-bar {
        position: absolute;
        left: 0;
        right: 0;
        height: 0;
        background: #000;
      }
      #${LETTERBOX_LAYER_ID} > .oni-event-letterbox-bar.top { top: 0; }
      #${LETTERBOX_LAYER_ID} > .oni-event-letterbox-bar.bottom { bottom: 0; }

      #${SCREEN_LAYER_ID} > .oni-event-screen-fill {
        position: absolute;
        inset: 0;
        opacity: 0;
      }

      #${SCREEN_LAYER_ID} > .oni-event-screen-media,
      #${WORLD_LAYER_ID} > .oni-event-world-media {
        position: absolute;
        border: 0;
        outline: 0;
        background: none;
        opacity: 0;
      }

      #${SCREEN_LAYER_ID} > .oni-event-screen-media {
        inset: 0;
        width: 100%;
        height: 100%;
      }

      #${WORLD_LAYER_ID} > .oni-event-world-media {
        left: 0;
        top: 0;
        transform-origin: 0 0;
      }
    `;
    document.head.appendChild(style);
  }

  function layer(id) {
    ensureStyle();
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      document.body.appendChild(el);
    }
    return el;
  }

  // Opacity to a value over ms; then() once it is there. On a hidden tab, or
  // with no time given, it is simply set.
  function fadeTo(el, opacity, ms, then = null) {
    if (!el) return;
    const from = Number(getComputedStyle(el).opacity) || 0;
    el.style.opacity = String(opacity);

    if (ms <= 0 || hiddenTab()) {
      then?.();
      return;
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      then?.();
    };

    try {
      const anim = el.animate([{ opacity: from }, { opacity }], { duration: ms, easing: "ease-in-out" });
      anim.finished.then(finish, finish);
    } catch (_) { /* the style above already holds the end state */ }

    // An animation on a tab that gets hidden midway never reports back.
    setTimeout(finish, ms + 300);
  }

  // ------------------------------------------------------------
  // Play Sound
  // ------------------------------------------------------------
  const lastSoundAt = new Map();   // event source id -> when its last Play Sound row ran (this GM)

  Client.register(KIND_SOUND, (data) => {
    const src = String(data.src || "").trim();
    if (!src) return;

    playSound(src, data.volume).catch((e) => {
      console.warn(INSTALL_TAG, `Play Sound could not play "${src}".`, e);
    });
  });

  EventRegistry.register({
    type: "playSound",
    label: "Play Sound",
    category: "Audio",
    defaultData: { type: "playSound", src: "", volume: 0.6, wait: false },
    summary: (row) => String(row?.src ?? "").split("/").pop(),
    mediaOf: (row) => [row?.src],
    execute: async (row, context) => {
      const src = String(row?.src || "").trim();
      if (!src) return { ok: false, reason: "noSoundFile" };

      Client.run(context?.tileId, KIND_SOUND, { src, volume: clampNumber(row?.volume, 0, 1, 0.6) });
      // Change Scene's door sound (door-sound.js) stays quiet when the event just played its own
      lastSoundAt.set(String(context?.tileId || ""), Date.now());

      if (row?.wait === true) {
        const ms = Math.min(SOUND_WAIT_CAP_MS, await soundDurationMs(src));
        if (ms > 0) await flow()?.wait?.(context?.tileId, ms);
      }

      return { ok: true, type: "playSound" };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field("Sound file", kit.fileInput("oni-event-row-sound-src", row.src, "audio", "Path or URL of a sound")),
      kit.field(
        "Volume",
        kit.numberInput("oni-event-row-sound-volume", clampNumber(row.volume, 0, 1, 0.6), { min: 0, max: 1, step: 0.05 }),
        "0 to 1. Each player's own Interface volume slider still applies."
      ),
      kit.waitField(row, false, "On: the next event waits until the sound has finished (15 s at most). Off: it starts straight away.")
    ),
    collectFields: (rowEl, kit) => ({
      src: kit.readText(rowEl, ".oni-event-row-sound-src", "").trim(),
      volume: clampNumber(kit.readNumber(rowEl, ".oni-event-row-sound-volume", 0.6), 0, 1, 0.6),
      wait: kit.readWait(rowEl, false)
    })
  });

  // ------------------------------------------------------------
  // Play BGM, Stop BGM
  // ------------------------------------------------------------
  // Playlist playback is world state and reaches every client by itself, so
  // only the GM running the event touches it. Tracks are found by name in any
  // playlist, the way battle BGM is. Only the music channel is moved aside: an
  // ambience loop on the environment channel keeps playing under the track.
  let bgmNow = null;   // { playlistId, soundId, moved: [{ playlistId, soundId }] }

  function findTrack(name) {
    const wanted = String(name ?? "").trim();
    if (!wanted) return null;
    for (const playlist of game.playlists ?? []) {
      const sound = playlist.sounds?.getName?.(wanted);
      if (sound) return sound;
    }
    return null;
  }

  function trackById(ref) {
    return game.playlists?.get?.(ref?.playlistId)?.sounds?.get?.(ref?.soundId) ?? null;
  }

  function isMusic(sound) {
    return (sound.channel || sound.parent?.channel) === "music";
  }

  function playingMusic() {
    const out = [];
    for (const playlist of game.playlists ?? []) {
      for (const sound of playlist.sounds ?? []) if (sound.playing && isMusic(sound)) out.push(sound);
    }
    return out;
  }

  async function startBgm(sound) {
    const others = playingMusic().filter(s => s !== sound);
    await Promise.allSettled(others.map(s => s.parent.stopSound(s)));

    // Whatever the FIRST Play BGM moved aside is still what comes back after. An event track replaced by the next one is
    // never "the music from before": the user (2026-12-24, CS001) heard the cutscene's earlier track come back under the
    // battle's load, because a track that had moved nothing aside let the next one record its predecessor.
    const moved = bgmNow
      ? (bgmNow.moved ?? [])
      : others.map(s => ({ playlistId: s.parent.id, soundId: s.id }));

    bgmNow = { playlistId: sound.parent.id, soundId: sound.id, moved };
    if (!sound.playing) await sound.parent.playSound(sound);
  }

  async function stopBgm(sound, sourceId, fadeMs) {
    const mine = trackById(bgmNow);
    const isMine = !sound || sound === mine;
    const target = sound ?? mine;
    const moved = isMine ? (bgmNow?.moved ?? []) : [];
    if (isMine) bgmNow = null;

    if (target?.playing) {
      if (fadeMs > 0) {
        Client.run(sourceId, KIND_BGM_FADE, { playlistId: target.parent.id, soundId: target.id, ms: fadeMs });
        await new Promise((resolve) => setTimeout(resolve, fadeMs));
      }
      await target.parent.stopSound(target);
    }

    await Promise.allSettled(moved.map(trackById).filter(Boolean).map(s => s.parent.playSound(s)));
  }

  // The lowered volume ends with the track: the next play sets its own.
  Client.register(KIND_BGM_FADE, (data) => {
    const sound = trackById(data);
    sound?.sound?.fade?.(0, { duration: Math.max(0, Logic.toNumber(data.ms, 0)) });
  });

  EventRegistry.register({
    type: "playBGM",
    label: "Play BGM",
    category: "Audio",
    defaultData: { type: "playBGM", track: "", untilEnd: true, handOver: false },
    summary: (row) => String(row?.track ?? ""),
    mediaOf: (row) => [`bgm:${String(row?.track ?? "").trim()}`],
    execute: async (row, context) => {
      const sound = findTrack(row?.track);
      if (!sound) {
        ui.notifications?.warn?.(`Event: no playlist track named "${row?.track ?? ""}". That part was skipped.`);
        return { ok: false, type: "playBGM", reason: "notFound" };
      }

      await startBgm(sound);

      // The map's own music coming back after a Stop BGM by name (a held silence, then another track): from here on
      // it is the map's again. Kept as "the event's track", the next event's Play BGM would believe nothing was
      // playing before it and leave the map silent afterwards.
      if (row?.handOver === true) {
        bgmNow = null;
        Client.removeCleanup(context?.tileId, "bgm.track");
        return { ok: true, type: "playBGM", handedOver: true };
      }

      // Also covers the GM pressing End, so a track never outlives its event.
      if (row?.untilEnd !== false) {
        Client.addCleanup(context?.tileId, "bgm.track", ({ sceneGone } = {}) => {
          stopBgm(sound, context?.tileId, sceneGone ? 0 : BGM_END_FADE_MS).catch((e) => {
            console.warn(INSTALL_TAG, "Could not stop the BGM.", e);
          });
        });
      }

      return { ok: true, type: "playBGM" };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Track",
        `<input type="text" class="oni-event-row-bgm-track" value="${kit.escapeHTML(row.track ?? "")}" placeholder="Name of a playlist track" />`,
        "Found by name in any playlist. Other music stops and comes back after; ambience keeps playing."
      ),
      kit.field(
        "",
        `<label><input type="checkbox" class="oni-event-row-bgm-until-end" ${row.untilEnd !== false ? "checked" : ""} /> stop it when the event ends</label>
         <label><input type="checkbox" class="oni-event-row-bgm-hand-over" ${row.handOver === true ? "checked" : ""} /> this is the map's own music coming back</label>`,
        "The second: the event lets go of the track at once and it plays on. For a map track an earlier Stop BGM faded out."
      )
    ),
    collectFields: (rowEl, kit) => ({
      track: kit.readText(rowEl, ".oni-event-row-bgm-track", "").trim(),
      untilEnd: !!kit.own(rowEl, ".oni-event-row-bgm-until-end")?.checked,
      handOver: !!kit.own(rowEl, ".oni-event-row-bgm-hand-over")?.checked
    })
  });

  EventRegistry.register({
    type: "stopBGM",
    label: "Stop BGM",
    category: "Audio",
    defaultData: { type: "stopBGM", track: "", seconds: 1, wait: false },
    summary: (row) => String(row?.track ?? "") || "the current track",
    execute: async (row, context) => {
      const name = String(row?.track ?? "").trim();
      const sound = name ? findTrack(name) : null;
      if (name && !sound) return { ok: false, type: "stopBGM", reason: "notFound" };

      Client.removeCleanup(context?.tileId, "bgm.track");

      const ms = Math.max(0, Logic.toNumber(row?.seconds, 1)) * 1000;
      const stopping = stopBgm(sound, context?.tileId, ms);
      if (row?.wait === true) await stopping;
      else stopping.catch((e) => console.warn(INSTALL_TAG, "Could not stop the BGM.", e));

      return { ok: true, type: "stopBGM" };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Track",
        `<input type="text" class="oni-event-row-bgm-track" value="${kit.escapeHTML(row.track ?? "")}" placeholder="Empty: the one Play BGM started" />`
      ),
      kit.field("Fade out (seconds)", kit.numberInput("oni-event-row-bgm-seconds", Math.max(0, Logic.toNumber(row.seconds, 1)), { min: 0, step: 0.1 })),
      kit.waitField(row, false)
    ),
    collectFields: (rowEl, kit) => ({
      track: kit.readText(rowEl, ".oni-event-row-bgm-track", "").trim(),
      seconds: Math.max(0, kit.readNumber(rowEl, ".oni-event-row-bgm-seconds", 1)),
      wait: kit.readWait(rowEl, false)
    })
  });

  // ------------------------------------------------------------
  // Screen Effect
  // ------------------------------------------------------------
  const EFFECTS = [
    ["fadeOut", "Fade out"],
    ["fadeIn", "Fade in"],
    ["flash", "Flash"],
    ["shake", "Shake"],
    ["dim", "Dim"],
    ["tint", "Tint"],
    ["untint", "Lift the dim / tint"],
    ["letterboxIn", "Letterbox bars in"],
    ["letterboxOut", "Letterbox bars out"],
    ["clear", "Clear fade, dim, tint and letterbox"],
    ["freeze", "Freeze frame"],
    ["unfreeze", "Unfreeze"],
    ["hudOut", "Hide the game HUD"],
    ["hudIn", "Show the game HUD"]
  ];

  // Hide the game HUD (user 2026-12-24, CS001: "hide the game hud, controller and calendar, and action, during the
  // cutscene, we'll show it when gameplay resume"): the exploration HUD on a player's screen, faded out for a cutscene
  // and back when play resumes. Kept through Change Scene; the event's end brings it back. The battle HUD is not on the
  // list (a battle inside the cutscene shows its own). A panel added later: oni.EventSystem.RowsMedia.hudSelectors.add().
  //
  // The same panels, minus Foundry's own chrome, also hide on their own whenever the player cannot move (Oni 12-25:
  // "if player cannot move > hide hud"): the walk runtime puts LOCK_CLASS on the body while any movement lock is on
  // (an event, a camp phase, a menu), so they stay hidden for the whole event, never toggled per text box. The chat
  // and sidebar stay readable during a plain NPC talk, and so do the roleplay tools (check dice, Alter the Story
  // feather), which a held event's free roleplay may need; a cutscene hides them all with the Hide the game HUD row.
  const HUD = {
    bodyClass: "oni-event-hud-off",
    lockClass: "oni-move-locked",
    lockFadeMs: 200,
    keepWhenLocked: new Set(["#ui-left", "#ui-right", "#ui-top", "#ui-bottom", "#as-btn", "#oni-cr-button-root"]),
    fadingClass: "oni-event-hud-fading",
    styleId: "oni-event-hud-style",
    selectors: new Set([
      "#fu-time-hud", "#fu-time-cal", "#fu-time-fx",                  // calendar (time-system/time-hud.js)
      "#oni-movement-control-badge-root",                              // controller badge + Pass
      "#oni-dp-travel-btn", "#oni-dp-heal-btn", "#oni-dp-ritual-btn",  // the round mode buttons
      "#as-btn", "#oni-cr-button-root",                                // Alter the Story feather, check request dice
      "#fu-quest-hud",                                                 // quest tracker (quest-system/quest-tracker.js)
      "#ui-left", "#ui-right", "#ui-top", "#ui-bottom"                 // Foundry's own chrome (sidebar, hotbar, players)
    ])
  };
  let hudFadeTimer = 0;
  function hudStyle(ms) {
    let el = document.getElementById(HUD.styleId);
    if (!el) { el = document.createElement("style"); el.id = HUD.styleId; document.head.appendChild(el); }
    const list = [...HUD.selectors].join(", ");
    const explore = [...HUD.selectors].filter((s) => !HUD.keepWhenLocked.has(s)).join(", ");
    el.textContent = `body.${HUD.fadingClass} :is(${list}) { transition: opacity ${ms}ms ease !important; }
body.${HUD.bodyClass} :is(${list}), body.${HUD.lockClass} :is(${explore}) { opacity: 0 !important; pointer-events: none !important; }`;
  }
  // The walk runtime turned the movement lock on or off: write the rule (a panel may have joined the list since) and fade.
  function hudLockChanged() {
    if (typeof document === "undefined") return;
    hudStyle(HUD.lockFadeMs);
    const b = document.body;
    clearTimeout(hudFadeTimer);
    b.classList.add(HUD.fadingClass);
    hudFadeTimer = setTimeout(() => b.classList.remove(HUD.fadingClass), HUD.lockFadeMs + 50);
  }
  try { Hooks.on("oniMovementLock", hudLockChanged); } catch { /* no Hooks in tests */ }
  function hudSet(off, ms) {
    if (typeof document === "undefined") return;
    hudStyle(ms);
    const b = document.body;
    if (b.classList.contains(HUD.bodyClass) === off) return;
    clearTimeout(hudFadeTimer);
    if (ms > 0) { b.classList.add(HUD.fadingClass); hudFadeTimer = setTimeout(() => b.classList.remove(HUD.fadingClass), ms + 50); }
    else b.classList.remove(HUD.fadingClass);
    b.classList.toggle(HUD.bodyClass, off);
  }

  const EFFECT_DEFAULT_COLOR = { fadeOut: "#000000", flash: "#ffffff", tint: "#000000" };
  const TINT_DEFAULT_STRENGTH = 0.35;
  // Dim is Tint in black: one way of darkening the screen, under two names,
  // so that "dim the screen behind the text" can be found in the list.
  const DIM_COLOR = "#000000";
  const DIM_DEFAULT_STRENGTH = 0.5;
  const SHAKE_DEFAULT_STRENGTH = 8;
  // Letterbox: each bar's height as a share of the window (the mockup's 0.11),
  // and the row's duration when the effect is picked.
  const LETTERBOX_DEFAULT_STRENGTH = 0.11;
  const LETTERBOX_MAX_STRENGTH = 0.45;
  const EFFECT_DEFAULT_SECONDS = { letterboxIn: 0.5, letterboxOut: 0.4 };
  // Freeze frame and Unfreeze keep the mockup's own timing: the Duration field is not used.
  const FIXED_TIME_EFFECTS = new Set(["freeze", "unfreeze"]);

  // Freeze frame, from the CS001 opening mockup (r3c), numbers as there:
  // the look fades in over 220 ms and out over 160 ms (eased in and out); the
  // scene greys (a saturation blend in mid grey at 0.8), takes a cold cast
  // (rgb 30,45,90 at 0.1) and a vignette (clear to 30% of the screen height,
  // black at 0.42 by 90%). The target gets a red dashed ring at its feet
  // (radius 0.55 of its drawn height, 0.45 as tall as wide, breathing 10 px every ~1 s, the
  // dashes crawling 1 px per 30 ms) and a "!" over its head. Fixed screen sizes
  // were set on a 1080 px tall screen and scale with the window's height.
  const FREEZE = {
    inMs: 220,
    outMs: 160,
    grey: 0.8,
    cast: [30, 45, 90],
    castAlpha: 0.1,
    vignette: { inner: 0.3, outer: 0.9, alpha: 0.42 },
    marker: {
      color: "#ff4a3d",
      lineWidth: 5,
      dash: [16, 10],
      dashMsPerPx: 30,
      pulseMs: 160,
      ring: 0.55,
      ringPulse: 10,
      flat: 0.45,
      lift: 4,
      bangFont: "900 64px Signika, sans-serif",
      bangSize: 64,
      bangGap: 18,
      bangBob: 6
    },
    refHeight: 1080
  };

  // The lasting fills on this client: { fade, tint } elements, or null.
  const fills = { fade: null, tint: null };

  function fillElement(key, color) {
    if (!fills[key]) {
      fills[key] = document.createElement("div");
      fills[key].className = "oni-event-screen-fill";
      // The fade covers the tint, as a curtain over a colour grade.
      if (key === "tint") layer(SCREEN_LAYER_ID).prepend(fills[key]);
      else layer(SCREEN_LAYER_ID).appendChild(fills[key]);
    }
    if (color) fills[key].style.background = color;
    return fills[key];
  }

  // Change Scene under a full fade (a whiteout): the scene-change cover takes the
  // fade's colour, so the load shows the same white, not a flash of black.
  Hooks.on("oniEventTravel", () => {
    const el = fills.fade;
    if (!el || parseFloat(el.style.opacity || "0") < 0.99) return;
    window.oni?.ScreenTransition?.nextCover?.(el.style.background || el.style.backgroundColor || "");
  });

  function dropFill(key, ms) {
    const el = fills[key];
    if (!el) return;
    fills[key] = null;
    fadeTo(el, 0, ms, () => el.remove());
  }

  function flash(color, ms) {
    if (hiddenTab()) return;
    const el = document.createElement("div");
    el.className = "oni-event-screen-fill";
    el.style.background = color;
    layer(SCREEN_LAYER_ID).appendChild(el);

    // Up fast, down over the rest.
    const upMs = Math.min(120, ms * 0.25);
    fadeTo(el, 1, upMs, () => fadeTo(el, 0, Math.max(0, ms - upMs), () => el.remove()));
  }

  function shake(strengthPx, ms) {
    if (hiddenTab()) return;
    const board = document.getElementById("board");
    if (!board?.animate) return;

    const steps = Math.max(6, Math.round(ms / 45));
    const frames = [{ transform: "translate(0px, 0px)" }];
    for (let i = 1; i < steps; i += 1) {
      const fall = 1 - (i / steps);
      const x = (Math.random() * 2 - 1) * strengthPx * fall;
      const y = (Math.random() * 2 - 1) * strengthPx * fall;
      frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` });
    }
    frames.push({ transform: "translate(0px, 0px)" });

    try { board.animate(frames, { duration: ms, easing: "linear" }); } catch (_) {}
  }

  function clearScreen(ms) {
    dropFill("fade", ms);
    dropFill("tint", ms);
  }

  // The letterbox bars on this client: { top, bottom } elements, or null.
  let bars = null;

  // A bar's height to `vh` (a share of the window, 0-1) over ms, eased in
  // and out; then() once it is there. On a hidden tab it is simply set.
  function sizeBar(el, share, ms, then = null) {
    const from = el.getBoundingClientRect().height;
    const to = `${(share * 100).toFixed(3)}vh`;
    el.style.height = to;

    if (ms <= 0 || hiddenTab()) {
      then?.();
      return;
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      then?.();
    };

    try {
      const anim = el.animate([{ height: `${from}px` }, { height: to }], { duration: ms, easing: "ease-in-out" });
      anim.finished.then(finish, finish);
    } catch (_) { /* the style above already holds the end state */ }

    // An animation on a tab that gets hidden midway never reports back.
    setTimeout(finish, ms + 300);
  }

  function letterboxIn(share, ms) {
    if (!bars) {
      const host = layer(LETTERBOX_LAYER_ID);
      bars = {};
      for (const side of ["top", "bottom"]) {
        bars[side] = document.createElement("div");
        bars[side].className = `oni-event-letterbox-bar ${side}`;
        host.appendChild(bars[side]);
      }
    }
    sizeBar(bars.top, share, ms);
    sizeBar(bars.bottom, share, ms);
  }

  function letterboxOut(ms) {
    if (!bars) return;
    const { top, bottom } = bars;
    bars = null;
    sizeBar(top, 0, ms, () => top.remove());
    sizeBar(bottom, 0, ms, () => bottom.remove());
  }

  // ------------------------------------------------------------
  // Freeze frame
  // ------------------------------------------------------------
  // The scene's own clock: stands still while frozen. A camera glide reads it
  // (event-rows-camera.js), so a glide caught by a freeze runs on after it
  // instead of jumping to its end.
  let frozenTotalMs = 0;
  let frozenSince = null;
  function sceneNow() {
    const now = performance.now();
    return now - frozenTotalMs - (frozenSince === null ? 0 : now - frozenSince);
  }

  // Events with a Freeze frame up (and no Unfreeze yet), on every client, the GM
  // too: a row that moves things on a timer can ask.
  const frozenEvents = new Set();

  // Sleep ms of the event's unfrozen time: the time an event spends frozen
  // does not count (for a row that moves things on a timer, as Move Token's
  // legs: the walk on the players' screens stood still meanwhile).
  function sceneSleep(sourceId, ms, { stepMs = 50 } = {}) {
    const id = String(sourceId || "");
    let left = Math.max(0, Number(ms) || 0);
    return new Promise((resolve) => {
      let last = performance.now();
      const tick = () => {
        const now = performance.now();
        if (!frozenEvents.has(id)) left -= now - last;
        last = now;
        if (left <= 0) { resolve(true); return; }
        setTimeout(tick, Math.min(stepMs, Math.max(1, left)));
      };
      setTimeout(tick, Math.min(stepMs, Math.max(1, left)));
    });
  }

  // This client's freeze: { sourceId, paused } or null. The look (grey, marker)
  // lives on its own, as it fades out after the scene runs on.
  let freeze = null;
  let look = null;   // { els, from, to, startedAt, ms, tokenId, raf, done }

  // Plain helpers, also for tests.
  const easeInOutQuad = (t) => {
    const x = Math.min(1, Math.max(0, Number(t) || 0));
    return x < 0.5 ? 2 * x * x : 1 - (Math.pow(-2 * x + 2, 2) / 2);
  };

  // The look's strength (0-1) at now.
  function freezeAlpha(state, now) {
    if (!state) return 0;
    const t = state.ms > 0 ? (now - state.startedAt) / state.ms : 1;
    return state.from + ((state.to - state.from) * easeInOutQuad(t));
  }

  // The marker's ring and "!" on the screen. feet: { x, y } in screen px and
  // heightPx (the token's drawn height, map px); scale: the map's zoom; s: the
  // window's height over 1080.
  function markerGeometry(feet, scale, now, s = 1) {
    const M = FREEZE.marker;
    const p = 0.5 + (0.5 * Math.sin(now / M.pulseMs));
    const r = ((feet.heightPx * M.ring) + (M.ringPulse * p)) * scale;
    return {
      x: feet.x,
      y: feet.y - (M.lift * s),
      rx: r,
      ry: r * M.flat,
      bangX: feet.x,
      bangY: feet.y - (feet.heightPx * scale) - ((M.bangGap + (M.bangBob * p)) * s),
      dashOffset: -(now / M.dashMsPerPx) * s,
      pulse: p
    };
  }

  // What can be paused under a PIXI container: playing video textures, particle
  // emitters on their own update (Foundry's and FXMaster's weather), and
  // shader weather with a speed (Foundry's rain and fog).
  function collectFreezable(root) {
    const out = { videos: new Set(), emitters: [], shaders: [] };
    const seen = new Set();
    const stack = root ? [root] : [];
    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== "object" || seen.has(o)) continue;
      seen.add(o);
      try {
        const src = o.texture?.baseTexture?.resource?.source;
        if (src && src.tagName === "VIDEO" && typeof src.pause === "function") out.videos.add(src);
        if (Array.isArray(o.emitters)) for (const e of o.emitters) if (e && e.autoUpdate === true) out.emitters.push(e);
        const sh = o.shader;
        if (sh && typeof sh.speed === "number" && sh.speed !== 0 && sh.uniforms && "time" in sh.uniforms) out.shaders.push(sh);
        if (Array.isArray(o.children)) for (const c of o.children) stack.push(c);
      } catch (_) { /* a half-destroyed object: skip it */ }
    }
    return out;
  }

  // Holds Foundry's running animations (a token's walk, a fade): each frame
  // takes back the time the animation is about to add. The pan of the
  // camera is left alone (the camera has its own owner).
  function holdAnimationsStep(animations, ms, running) {
    let held = 0;
    for (const key of Reflect.ownKeys(animations ?? {})) {
      if (key === "canvas.animatePan") continue;
      const a = animations[key];
      if (!a || typeof a.time !== "number") continue;
      if (running !== undefined && a.state !== running) continue;
      a.time -= ms;
      held += 1;
    }
    return held;
  }

  function holdAnimations() {
    const CA = globalThis.CanvasAnimation;
    const ticker = canvas?.app?.ticker;
    if (!CA?.animations || !ticker) return null;
    const fn = () => {
      try { holdAnimationsStep(CA.animations, Number(ticker.elapsedMS) || 0, CA.STATES?.RUNNING); } catch (_) {}
    };
    // Before every animation's own frame.
    ticker.add(fn, null, (globalThis.PIXI?.UPDATE_PRIORITY?.INTERACTION ?? 50) + 1);
    return () => { try { ticker.remove(fn); } catch (_) {} };
  }

  function pauseMore(paused) {
    const found = collectFreezable(canvas?.stage);
    for (const id of [SCREEN_LAYER_ID, WORLD_LAYER_ID]) {
      document.getElementById(id)?.querySelectorAll?.("video")?.forEach?.(v => found.videos.add(v));
    }
    for (const v of found.videos) {
      if (v.paused || paused.videos.includes(v)) continue;
      try { v.pause(); paused.videos.push(v); } catch (_) {}
    }
    for (const e of found.emitters) {
      if (paused.emitters.includes(e)) continue;
      try { e.autoUpdate = false; paused.emitters.push(e); } catch (_) {}
    }
    for (const sh of found.shaders) {
      if (paused.shaders.some(x => x.shader === sh)) continue;
      paused.shaders.push({ shader: sh, speed: sh.speed });
      sh.speed = 0;
    }
  }

  function pauseScene({ stopLoop }) {
    const paused = { videos: [], emitters: [], shaders: [], release: null, loopStopped: false };
    // A shake stops where it is (the mockup drops it).
    try { document.getElementById("board")?.getAnimations?.().forEach(a => a.cancel()); } catch (_) {}
    try { pauseMore(paused); } catch (e) { console.warn(INSTALL_TAG, "Freeze frame: pausing clips failed.", e); }
    try { paused.release = holdAnimations(); } catch (_) {}
    if (stopLoop) {
      try {
        if (canvas?.app?.ticker?.started) { canvas.app.ticker.stop(); paused.loopStopped = true; }
      } catch (e) { console.warn(INSTALL_TAG, "Freeze frame: stopping the frame loop failed.", e); }
    }
    return paused;
  }

  function resumeScene(paused) {
    if (!paused) return;
    try { paused.release?.(); } catch (_) {}
    if (paused.loopStopped) { try { canvas?.app?.ticker?.start(); } catch (_) {} }
    for (const e of paused.emitters) { try { if (!e.destroyed) e.autoUpdate = true; } catch (_) {} }
    for (const { shader, speed } of paused.shaders) { try { shader.speed = speed; } catch (_) {} }
    for (const v of paused.videos) {
      try { if (v.paused && !v.ended && (v.currentSrc || v.src)) v.play()?.catch?.(() => {}); } catch (_) {}
    }
  }

  function findTokenId(name) {
    const wanted = String(name ?? "").trim().toLowerCase();
    if (!wanted || !canvas?.ready) return null;
    const token = (window.oni.EventSystem.RowsToken?.partyLast?.(canvas.tokens?.placeables ?? []) ?? canvas.tokens?.placeables ?? []).find(t =>
      String(t.name ?? "").trim().toLowerCase() === wanted
      || String(t.actor?.name ?? "").trim().toLowerCase() === wanted);
    return token?.id ?? null;
  }

  // The target's feet on the screen, its drawn height and the map's zoom.
  function markerFeet(tokenId) {
    const token = tokenId ? canvas?.tokens?.get?.(tokenId) : null;
    if (!token || token.destroyed) return null;
    const feet = window.oni.EventSystem.RowsToken?.tokenFeet?.(token)
      ?? { x: token.center.x, y: token.y + token.h, heightPx: token.h };
    const wt = canvas.stage?.worldTransform;
    if (!wt) return null;
    const box = canvas.app?.view?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    return {
      x: (feet.x * wt.a) + wt.tx + box.left,
      y: (feet.y * wt.d) + wt.ty + box.top,
      heightPx: Number(feet.heightPx) || token.h,
      scale: wt.a
    };
  }

  function lookElements() {
    const screen = layer(SCREEN_LAYER_ID);
    const base = { position: "fixed", inset: "0", zIndex: "25", pointerEvents: "none" };
    // A blend over everything drawn below it: the map, the clips on it.
    const grey = document.createElement("div");
    grey.className = "oni-event-freeze-grey";
    Object.assign(grey.style, base, { background: "#808080", mixBlendMode: "saturation", opacity: "0" });
    const paint = document.createElement("canvas");
    paint.className = "oni-event-freeze-paint";
    Object.assign(paint.style, base, { width: "100%", height: "100%" });
    // Under the fades, tints and bars, as in the mockup.
    screen.before(grey, paint);
    return { grey, paint };
  }

  function dropLook() {
    if (!look) return;
    try { cancelAnimationFrame(look.raf); } catch (_) {}
    look.els.grey.remove();
    look.els.paint.remove();
    look = null;
  }

  function drawLook() {
    if (!look) return;
    const now = performance.now();
    const a = Math.max(0, Math.min(1, freezeAlpha(look, now)));
    look.els.grey.style.opacity = String(FREEZE.grey * a);

    const c = look.els.paint;
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth, H = window.innerHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const g = c.getContext("2d");
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (a > 0) {
        const [r, gr, b] = FREEZE.cast;
        g.fillStyle = `rgba(${r},${gr},${b},${FREEZE.castAlpha * a})`;
        g.fillRect(0, 0, W, H);
        const V = FREEZE.vignette;
        const vg = g.createRadialGradient(W / 2, H / 2, H * V.inner, W / 2, H / 2, H * V.outer);
        vg.addColorStop(0, "rgba(0,0,0,0)");
        vg.addColorStop(1, `rgba(0,0,0,${V.alpha * a})`);
        g.fillStyle = vg;
        g.fillRect(0, 0, W, H);

        const feet = look.tokenId ? markerFeet(look.tokenId) : null;
        if (feet) {
          const s = H / FREEZE.refHeight;
          const M = FREEZE.marker;
          const m = markerGeometry(feet, feet.scale, now, s);
          g.save();
          g.globalAlpha = a;
          g.strokeStyle = M.color;
          g.lineWidth = M.lineWidth * s;
          g.setLineDash(M.dash.map(d => d * s));
          g.lineDashOffset = m.dashOffset;
          g.beginPath();
          g.ellipse(m.x, m.y, m.rx, m.ry, 0, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
          g.fillStyle = M.color;
          g.font = M.bangFont.replace(`${M.bangSize}px`, `${(M.bangSize * s).toFixed(1)}px`);
          g.textAlign = "center";
          g.fillText("!", m.bangX, m.bangY);
          g.restore();
        }
      }
    }

    if (look.to === 0 && now - look.startedAt >= look.ms) { dropLook(); return; }
    look.raf = requestAnimationFrame(drawLook);
  }

  function fadeLook(to, ms, tokenId) {
    const now = performance.now();
    if (!look) {
      if (to === 0) return;
      look = { els: lookElements(), from: 0, to, startedAt: now, ms, tokenId, raf: 0 };
    } else {
      // The mockup starts a second freeze from clear again; a fade out starts where it is.
      look.from = to === 0 ? Math.max(0, Math.min(1, freezeAlpha(look, now))) : 0;
      look.to = to;
      look.startedAt = now;
      look.ms = ms;
      look.tokenId = tokenId;
    }
    if (hiddenTab() || ms <= 0) {
      // Nothing is drawn on a hidden tab: land on the end state.
      look.from = to;
      look.startedAt = now - Math.max(0, ms);
      if (to === 0) { dropLook(); return; }
    }
    try { cancelAnimationFrame(look.raf); } catch (_) {}
    look.raf = requestAnimationFrame(drawLook);
    // A tab hidden midway draws no frames: the fade out still ends.
    if (to === 0) {
      const mine = look;
      setTimeout(() => { if (look === mine && look.to === 0) dropLook(); }, ms + 300);
    }
  }

  function freezeOn(sourceId, targetName, { stopLoop }) {
    if (!canvas?.ready) return;
    if (!freeze) {
      freeze = { sourceId, paused: pauseScene({ stopLoop }) };
      frozenSince = performance.now();
    } else {
      freeze.sourceId = sourceId;
      try { pauseMore(freeze.paused); } catch (_) {}
    }
    fadeLook(1, FREEZE.inMs, findTokenId(targetName));
  }

  function freezeOff(ms = FREEZE.outMs) {
    if (freeze) {
      const { paused } = freeze;
      freeze = null;
      if (frozenSince !== null) frozenTotalMs += performance.now() - frozenSince;
      frozenSince = null;
      resumeScene(paused);
    }
    // The marker goes at once; the grey fades out.
    if (look) look.tokenId = null;
    fadeLook(0, ms, null);
  }

  // The scene is going away: a stopped frame loop would leave the next map undrawn.
  Hooks.on("canvasTearDown", () => {
    frozenEvents.clear();
    freezeOff(0);
  });

  Client.register(KIND_SCREEN, (data, info) => {
    const effect = String(data.effect || "");
    const ms = Math.max(0, Logic.toNumber(data.durationMs, 800));
    const color = String(data.color || EFFECT_DEFAULT_COLOR[effect] || "#000000");

    // What the GM status chip says in place of the effect.
    if (effect === "fadeOut") Client.setMarker(info.sourceId, "fade", "screen faded");
    if (effect === "tint") Client.setMarker(info.sourceId, "tint", "screen tinted");
    if (effect === "dim") Client.setMarker(info.sourceId, "tint", "screen dimmed");
    if (effect === "letterboxIn") Client.setMarker(info.sourceId, "letterbox", "letterbox");
    if (effect === "fadeIn" || effect === "clear") Client.setMarker(info.sourceId, "fade", null);
    if (effect === "clear" || effect === "untint") Client.setMarker(info.sourceId, "tint", null);
    if (effect === "letterboxOut" || effect === "clear") Client.setMarker(info.sourceId, "letterbox", null);
    if (effect === "hudOut") Client.setMarker(info.sourceId, "hud", "game HUD hidden");
    if (effect === "hudIn") Client.setMarker(info.sourceId, "hud", null);
    if (effect === "freeze") {
      frozenEvents.add(info.sourceId);
      Client.setMarker(info.sourceId, "freeze", "frozen");
      // An event that ends frozen lets the scene run on.
      Client.addCleanup(info.sourceId, "freeze", ({ sceneGone } = {}) => {
        frozenEvents.delete(info.sourceId);
        if (freeze?.sourceId === info.sourceId) freezeOff(sceneGone ? 0 : FREEZE.outMs);
      });
    }
    if (effect === "unfreeze") {
      frozenEvents.delete(info.sourceId);
      Client.setMarker(info.sourceId, "freeze", null);
    }

    if (!info.presents) return;

    switch (effect) {
      case "fadeOut":
        fadeTo(fillElement("fade", color), 1, ms);
        break;
      case "fadeIn":
        dropFill("fade", ms);
        break;
      case "tint":
        fadeTo(fillElement("tint", color), clampNumber(data.strength, 0, 1, TINT_DEFAULT_STRENGTH), ms);
        break;
      case "dim":
        fadeTo(fillElement("tint", DIM_COLOR), clampNumber(data.strength, 0, 1, DIM_DEFAULT_STRENGTH), ms);
        break;
      case "letterboxIn":
        letterboxIn(clampNumber(data.strength, 0.01, LETTERBOX_MAX_STRENGTH, LETTERBOX_DEFAULT_STRENGTH), ms);
        Client.addCleanup(info.sourceId, "letterbox", ({ sceneGone } = {}) => letterboxOut(sceneGone ? 0 : END_FADE_MS), { keepOnTravel: true });
        break;
      case "letterboxOut":
        letterboxOut(ms);
        break;
      case "untint":
        // Lifts only a dim or tint: a fade and the letterbox bars stay.
        dropFill("tint", ms);
        break;
      case "clear":
        clearScreen(ms);
        letterboxOut(ms);
        break;
      case "flash":
        flash(color, ms);
        break;
      case "shake":
        shake(clampNumber(data.strength, 1, 60, SHAKE_DEFAULT_STRENGTH), ms);
        break;
      case "freeze":
        // A player's frame loop stops; a GM viewing as a player only gets the
        // animations held, so the GM's own rows never wait on a stopped loop.
        freezeOn(info.sourceId, String(data.target || ""), { stopLoop: globalThis.game?.user?.isGM !== true });
        break;
      case "unfreeze":
        freezeOff(FREEZE.outMs);
        break;
      case "hudOut":
        hudSet(true, ms);
        Client.addCleanup(info.sourceId, "hud", ({ sceneGone } = {}) => hudSet(false, sceneGone ? 0 : END_FADE_MS), { keepOnTravel: true });
        break;
      case "hudIn":
        hudSet(false, ms);
        break;
      default:
        return;
    }

    if (effect === "fadeOut" || effect === "tint" || effect === "dim") {
      Client.addCleanup(info.sourceId, "screen", ({ sceneGone } = {}) => clearScreen(sceneGone ? 0 : END_FADE_MS), { keepOnTravel: true });
    }
  });

  EventRegistry.register({
    type: "screenEffect",
    label: "Screen Effect",
    category: "Screen",
    defaultData: { type: "screenEffect", effect: "fadeOut", color: "#000000", strength: 0, seconds: 0.8, wait: true },
    summary: (row) => {
      const label = EFFECTS.find(([value]) => value === row?.effect)?.[1] ?? "";
      const target = String(row?.target ?? "").trim();
      return row?.effect === "freeze" && target ? `${label} · marks "${target}"` : label;
    },
    execute: async (row, context) => {
      const effect = EFFECTS.some(([value]) => value === row?.effect) ? row.effect : "fadeOut";

      if (FIXED_TIME_EFFECTS.has(effect)) {
        const durationMs = effect === "freeze" ? FREEZE.inMs : FREEZE.outMs;
        Client.run(context?.tileId, KIND_SCREEN, {
          effect,
          target: effect === "freeze" ? withVariables(row?.target).trim() : "",
          durationMs
        });
        // The mockup: a freeze waits for its look to come in; an unfreeze never waits.
        if (effect === "freeze" && row?.wait !== false) await flow()?.wait?.(context?.tileId, durationMs);
        return { ok: true, type: "screenEffect", effect };
      }

      const durationMs = clampNumber(row?.seconds, 0, 20, 0.8) * 1000;

      Client.run(context?.tileId, KIND_SCREEN, {
        effect,
        color: String(row?.color || ""),
        strength: Logic.toNumber(row?.strength, 0) > 0 ? Logic.toNumber(row.strength, 0) : undefined,
        durationMs
      });

      if (row?.wait !== false) await flow()?.wait?.(context?.tileId, durationMs);
      return { ok: true, type: "screenEffect", effect };
    },
    buildFields: (row, kit) => {
      const effect = EFFECTS.some(([value]) => value === row.effect) ? row.effect : "fadeOut";

      const body = kit.fields(
        kit.field(
          "Effect",
          `<select class="oni-event-row-fx-effect">${kit.options(EFFECTS, effect)}</select>`,
          `A fade, dim, tint, letterbox, freeze frame or hidden game HUD stays until a later row lifts it, or the event ends (a hidden HUD also stays through Change Scene). The GM is not shown screen effects.`
        ),
        `<div class="oni-event-row-fx-target-wrap">${kit.field(
          "Mark token",
          `<input type="text" class="oni-event-row-fx-target" value="${kit.escapeHTML(row.target ?? "")}" placeholder="Name of a token on this scene (optional)" />`,
          "Optional: a red ring and \"!\" on this token while frozen. {var:Name} uses a stored name. Everything on the map stops where it is and greys until an Unfreeze row or the event ends."
        )}</div>`,
        `<div class="oni-event-row-fx-color-wrap">${kit.field(
          "Colour",
          `<input type="color" class="oni-event-row-fx-color" value="${kit.escapeHTML(row.color || EFFECT_DEFAULT_COLOR[effect] || "#000000")}" />`
        )}</div>`,
        `<div class="oni-event-row-fx-strength-wrap">${kit.field(
          "Strength",
          kit.numberInput("oni-event-row-fx-strength", Logic.toNumber(row.strength, 0) > 0 ? row.strength : "", { min: 0, step: 0.05, placeholder: "default" }),
          `Dim and Tint: how strong, 0 to 1 (default ${DIM_DEFAULT_STRENGTH} and ${TINT_DEFAULT_STRENGTH}). Shake: how far, in pixels (default ${SHAKE_DEFAULT_STRENGTH}). Letterbox: each bar's height as a share of the window (default ${LETTERBOX_DEFAULT_STRENGTH}).`
        )}</div>`,
        `<div class="oni-event-row-fx-seconds-wrap">${kit.field(
          "Duration (s)",
          kit.numberInput("oni-event-row-fx-seconds", clampNumber(row.seconds, 0, 20, 0.8), { min: 0, max: 20, step: 0.1 })
        )}</div>`,
        kit.waitField(row, true)
      );

      const effectEl = body.querySelector(".oni-event-row-fx-effect");
      const colorEl = body.querySelector(".oni-event-row-fx-color");
      const secondsEl = body.querySelector(".oni-event-row-fx-seconds");
      const sync = () => {
        const value = effectEl.value;
        body.querySelector(".oni-event-row-fx-color-wrap").hidden = !(value in EFFECT_DEFAULT_COLOR);
        body.querySelector(".oni-event-row-fx-strength-wrap").hidden = !(value === "tint" || value === "dim" || value === "shake" || value === "letterboxIn");
        body.querySelector(".oni-event-row-fx-target-wrap").hidden = value !== "freeze";
        body.querySelector(".oni-event-row-fx-seconds-wrap").hidden = FIXED_TIME_EFFECTS.has(value);
      };
      effectEl.addEventListener("change", () => {
        // A flash starts white and a fade black; either can be recoloured after.
        if (effectEl.value in EFFECT_DEFAULT_COLOR) colorEl.value = EFFECT_DEFAULT_COLOR[effectEl.value];
        // The bars slide in over half a second and out a little faster.
        if (effectEl.value in EFFECT_DEFAULT_SECONDS && secondsEl) secondsEl.value = EFFECT_DEFAULT_SECONDS[effectEl.value];
        sync();
      });
      sync();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      effect: kit.readText(rowEl, ".oni-event-row-fx-effect", "fadeOut"),
      color: kit.readText(rowEl, ".oni-event-row-fx-color", "#000000"),
      strength: Math.max(0, kit.readNumber(rowEl, ".oni-event-row-fx-strength", 0)),
      seconds: clampNumber(kit.readNumber(rowEl, ".oni-event-row-fx-seconds", 0.8), 0, 20, 0.8),
      target: kit.readText(rowEl, ".oni-event-row-fx-target", "").trim(),
      wait: kit.readWait(rowEl, true)
    })
  });

  // ------------------------------------------------------------
  // Play Animation
  // ------------------------------------------------------------
  const PLACES = [
    ["screen", "Fullscreen"],
    ["source", "On this event's tile / token"],
    ["token", "On a named token"],
    ["party", "On the party"]
  ];

  // Where on the map it draws. "over" is a page element above the whole canvas.
  const LAYERS = [
    ["over", "Over everything"],
    ["behind", "Behind tokens"],
    ["front", "In front of tokens, behind raised tiles"]
  ];
  const pickLayer = (value) => (LAYERS.some(([key]) => key === value) ? value : "over");

  // Animations playing on this client: sourceId -> Set of stop functions.
  const playing = new Map();
  // The held ones among them (page elements only; WorldFx keeps its own):
  // sourceId -> Set of { key, stop }.
  const held = new Map();

  function trackAnimation(sourceId, stop) {
    if (!playing.has(sourceId)) playing.set(sourceId, new Set());
    playing.get(sourceId).add(stop);
    Client.addCleanup(sourceId, "animations", ({ sceneGone } = {}) => {
      for (const fn of [...(playing.get(sourceId) ?? [])]) fn(sceneGone ? 0 : 200);
      playing.delete(sourceId);
      held.delete(sourceId);
    });
  }

  function makeMedia(src, className, speed = 1) {
    const el = document.createElement(isVideo(src) ? "video" : "img");
    el.className = className;
    if (el.tagName === "VIDEO") {
      el.muted = true;
      el.autoplay = true;
      el.playsInline = true;
      // The default rate is what a (re)load resets playbackRate to, so both are
      // set before the file; play puts it back if anything changed it.
      const rate = speedOf(speed);
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      el.addEventListener("play", () => { if (el.playbackRate !== rate) el.playbackRate = rate; });
    }
    el.src = src;
    return el;
  }

  function worldToScreen(x, y) {
    const wt = canvas?.app?.stage?.worldTransform;
    if (!wt) return { x, y, scale: 1 };
    return { x: (x * wt.a) + wt.tx, y: (y * wt.d) + wt.ty, scale: wt.a };
  }

  // On a token: its centre, or its drawn feet (the bottom of its picture, as Jump To's dust).
  function tokenPoint(token, at) {
    if (at !== "feet") return () => token.center;
    return () => window.oni.EventSystem.RowsToken?.tokenFeet?.(token) ?? token.center;
  }

  function anchorFor(data, sourceId) {
    if (data.where === "token") {
      const wanted = String(data.name ?? "").trim().toLowerCase();
      const token = (window.oni.EventSystem.RowsToken?.partyLast?.(canvas.tokens?.placeables ?? []) ?? canvas.tokens?.placeables ?? []).find(t =>
        String(t.name ?? "").trim().toLowerCase() === wanted
        || String(t.actor?.name ?? "").trim().toLowerCase() === wanted);
      return token ? tokenPoint(token, data.at) : null;
    }

    const tokenId = data.where === "party" ? data.partyTokenId : sourceId;
    const token = canvas.tokens?.get(tokenId);
    // token.center follows the drawn token while it walks.
    if (token) return tokenPoint(token, data.at);

    const tile = canvas.scene?.tiles?.get(sourceId);
    if (data.where === "source" && tile) {
      const point = { x: tile.x + (tile.width / 2), y: tile.y + (tile.height / 2) };
      return () => point;
    }

    return null;
  }

  Client.register(KIND_ANIMATION, (data, info) => {
    const src = String(data.src || "").trim();
    if (!src || !canvas?.ready) return;
    if (hiddenTab()) return;

    const fullscreen = data.where === "screen";
    if (fullscreen && !info.presents) return;

    const opacity = clampNumber(data.opacity, 0, 1, 1);
    const scale = clampNumber(data.scalePct, 1, 1000, 100) / 100;
    const hold = data.hold === true;
    const key = holdKey(data.holdKey, src);

    const worldFx = window.oni.EventSystem.WorldFx;
    if (!fullscreen && pickLayer(data.layer) !== "over" && worldFx) {
      const point = anchorFor(data, info.sourceId)?.();
      if (!point) {
        console.warn(INSTALL_TAG, "Play Animation: nothing to play it on, on this scene.", data);
        return;
      }
      worldFx.play({
        src,
        x: point.x,
        y: point.y,
        sourceId: info.sourceId,
        scale,
        sort: data.layer === "behind" ? worldFx.SORT.BEHIND_TOKENS : worldFx.SORT.OVER_TOKENS,
        alpha: opacity,
        additive: data.additive === true,
        flat: clampNumber(data.flatPct, 5, 100, 100) / 100,
        hue: clampNumber(data.hue, -180, 180, 0),
        spawn: data.spawn === true,
        durationMs: Math.max(0, Logic.toNumber(data.durationMs, 0)),
        hold,
        holdKey: key,
        mirror: data.mirror === true,
        speed: speedOf(data.speed)
      });
      return;
    }

    const el = makeMedia(src, fullscreen ? "oni-event-screen-media" : "oni-event-world-media", data.speed);

    let ticker = null;
    let stopped = false;
    let endTimer = null;
    const entry = { key, stop: null };

    const stop = (fadeMs = 200) => {
      if (stopped) return;
      stopped = true;
      if (endTimer) clearTimeout(endTimer);
      if (ticker) { try { canvas.app.ticker.remove(ticker); } catch (_) {} }
      playing.get(info.sourceId)?.delete(stop);
      held.get(info.sourceId)?.delete(entry);
      fadeTo(el, 0, fadeMs, () => el.remove());
    };
    entry.stop = stop;

    if (fullscreen) {
      el.style.objectFit = data.fit === "cover" ? "cover" : "contain";
      layer(SCREEN_LAYER_ID).appendChild(el);
    } else {
      const anchor = anchorFor(data, info.sourceId);
      if (!anchor) {
        console.warn(INSTALL_TAG, "Play Animation: nothing to play it on, on this scene.", data);
        return;
      }

      layer(WORLD_LAYER_ID).appendChild(el);

      // Rides the map like a token effect: placed again every frame. Guarded:
      // a throw here stops PIXI's frame loop, and a held one can outlive its
      // token.
      ticker = () => {
        try {
          if (!canvas?.ready) return;
          const point = anchor();
          const at = worldToScreen(point.x, point.y);
          const w = (el.videoWidth || el.naturalWidth || 0) * scale * at.scale;
          const h = (el.videoHeight || el.naturalHeight || 0) * scale * at.scale;
          el.style.width = `${w}px`;
          el.style.height = `${h}px`;
          el.style.transform = `translate(${at.x - (w / 2)}px, ${at.y - (h / 2)}px)${data.mirror === true ? " scaleX(-1)" : ""}`;
        } catch (err) {
          console.warn(INSTALL_TAG, "Play Animation frame failed; it stays where it is.", err);
          try { canvas.app.ticker.remove(ticker); } catch (_) {}
        }
      };
      canvas.app.ticker.add(ticker);
    }

    trackAnimation(info.sourceId, stop);
    fadeTo(el, opacity, 200);

    const fixedMs = Math.max(0, Logic.toNumber(data.durationMs, 0));

    // Held: no time cap. A video stops on its last frame (or at the row's
    // duration) and stays, as an image does, until Stop Animation names it or
    // the event ends.
    if (hold) {
      if (!held.has(info.sourceId)) held.set(info.sourceId, new Set());
      held.get(info.sourceId).add(entry);
      if (el.tagName === "VIDEO") {
        const freeze = () => { if (!stopped) { try { el.pause(); } catch (_) {} } };
        el.addEventListener("ended", freeze, { once: true });
        el.addEventListener("error", () => stop(0), { once: true });
        if (fixedMs > 0) endTimer = setTimeout(freeze, fixedMs);
      }
      return;
    }

    if (el.tagName === "VIDEO" && fixedMs <= 0) {
      el.addEventListener("ended", () => stop(200), { once: true });
      el.addEventListener("error", () => stop(0), { once: true });
      endTimer = setTimeout(() => stop(200), ANIMATION_CAP_MS);
    } else {
      endTimer = setTimeout(() => stop(200), Math.min(ANIMATION_CAP_MS, fixedMs || IMAGE_DEFAULT_MS));
    }
  });

  EventRegistry.register({
    type: "playAnimation",
    label: "Play Animation",
    category: "Screen",
    defaultData: {
      type: "playAnimation",
      src: "",
      where: "screen",
      name: "",
      fit: "contain",
      at: "centre",
      scalePct: 100,
      opacity: 1,
      layer: "over",
      additive: false,
      flatPct: 100,
      hue: 0,
      spawn: false,
      seconds: 0,
      hold: false,
      holdName: "",
      mirrorLeftOf: "",
      speed: 1,
      wait: true
    },
    summary: (row) => {
      const file = String(row?.src ?? "").split("/").pop();
      const speed = speedOf(row?.speed);
      const shown = speed !== 1 ? `${file} · ×${speed}` : file;
      return row?.hold === true ? `${shown} · held as "${holdKey(row?.holdName, row?.src)}"` : shown;
    },
    mediaOf: (row) => [row?.src],
    execute: async (row, context) => {
      const src = String(row?.src || "").trim();
      if (!src) return { ok: false, reason: "noAnimationFile" };

      const hold = row?.hold === true;
      const durationMs = clampNumber(row?.seconds, 0, ANIMATION_CAP_MS / 1000, 0) * 1000;
      const speed = speedOf(row?.speed);

      Client.run(context?.tileId, KIND_ANIMATION, {
        src,
        mirror: partyLeftOf(row?.mirrorLeftOf, context?.tokenId),
        where: PLACES.some(([value]) => value === row?.where) ? row.where : "screen",
        name: String(row?.name ?? ""),
        partyTokenId: context?.tokenId ?? null,
        at: row?.at === "feet" ? "feet" : "centre",
        fit: row?.fit === "cover" ? "cover" : "contain",
        scalePct: clampNumber(row?.scalePct, 1, 1000, 100),
        opacity: clampNumber(row?.opacity, 0, 1, 1),
        layer: pickLayer(row?.layer),
        additive: row?.additive === true,
        flatPct: clampNumber(row?.flatPct, 5, 100, 100),
        hue: clampNumber(row?.hue, -180, 180, 0),
        spawn: row?.spawn === true,
        durationMs,
        hold,
        holdKey: holdKey(row?.holdName, src),
        speed
      });

      // Held: the wait ends on the last frame (no cap), not when it goes;
      // a held image is there at once. A video's length is stretched by its speed.
      if (row?.wait !== false) {
        const video = isVideo(src);
        const mediaMs = durationMs <= 0 && video ? await mediaDurationMs(src, "video") : 0;
        const ms = animationWaitMs({ durationMs, mediaMs, video, hold, speed });
        if (ms > 0) await flow()?.wait?.(context?.tileId, ms);
      }

      return { ok: true, type: "playAnimation" };
    },
    buildFields: (row, kit) => {
      const where = PLACES.some(([value]) => value === row.where) ? row.where : "screen";

      const body = kit.fields(
        kit.field("Image / video", kit.fileInput("oni-event-row-anim-src", row.src, "imagevideo", "Path or URL (webm, png, gif...)")),
        kit.field(
          "Where",
          `<select class="oni-event-row-anim-where">${kit.options(PLACES, where)}</select>`,
          "Fullscreen is not shown to the GM. On the map it plays for everyone."
        ),
        `<div class="oni-event-row-anim-name-wrap">${kit.field(
          "Token name",
          `<input type="text" class="oni-event-row-anim-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Name of a token on this scene" />`
        )}</div>`,
        `<div class="oni-event-row-anim-at-wrap">${kit.field(
          "On the token",
          `<select class="oni-event-row-anim-at">${kit.options([["centre", "Its centre"], ["feet", "Its feet"]], row.at === "feet" ? "feet" : "centre")}</select>`,
          "Feet: the bottom of its picture, for dust and anything on the ground. The clip's middle goes there."
        )}</div>`,
        `<div class="oni-event-row-anim-fit-wrap">${kit.field(
          "Fit",
          `<select class="oni-event-row-anim-fit">${kit.options([["contain", "Whole picture"], ["cover", "Fill the screen"]], row.fit === "cover" ? "cover" : "contain")}</select>`
        )}</div>`,
        `<div class="oni-event-row-anim-scale-wrap">${kit.field(
          "Size (%)",
          kit.numberInput("oni-event-row-anim-scale", clampNumber(row.scalePct, 1, 1000, 100), { min: 1, max: 1000, step: 5 }),
          "100 = the file's own size on the map."
        )}</div>`,
        kit.field(
          "Opacity",
          kit.numberInput("oni-event-row-anim-opacity", clampNumber(row.opacity, 0, 1, 1), { min: 0, max: 1, step: 0.05 })
        ),
        `<div class="oni-event-row-anim-layer-wrap">${kit.field(
          "Layer",
          `<select class="oni-event-row-anim-layer">${kit.options(LAYERS, pickLayer(row.layer))}</select>
           <label><input type="checkbox" class="oni-event-row-anim-additive" ${row.additive === true ? "checked" : ""} /> glowing light (additive)</label>`,
          "Over everything rides the map. The other two sit among the tokens and stay where they start."
        )}</div>`,
        `<div class="oni-event-row-anim-floor-wrap">${kit.field(
          "On the floor",
          `${kit.numberInput("oni-event-row-anim-flat", clampNumber(row.flatPct, 5, 100, 100), { min: 5, max: 100, step: 1 })} % height
           ${kit.numberInput("oni-event-row-anim-hue", clampNumber(row.hue, -180, 180, 0), { min: -180, max: 180, step: 5 })} ° colour turn
           <label><input type="checkbox" class="oni-event-row-anim-spawn" ${row.spawn === true ? "checked" : ""} /> spawn (grow in, fade out)</label>`,
          "Behind or in front of tokens only. Height below 100 lays a circle flat on the floor at the map's angle (66 for Maelstrom Confluence's sigils). The colour turn shifts every hue, e.g. 40 makes a blue circle violet."
        )}</div>`,
        kit.field(
          "Duration (s)",
          kit.numberInput("oni-event-row-anim-seconds", Logic.toNumber(row.seconds, 0) > 0 ? row.seconds : "", { min: 0, max: ANIMATION_CAP_MS / 1000, step: 0.1, placeholder: "auto" }),
          `Empty: a video plays to its end, a still image shows for ${IMAGE_DEFAULT_MS / 1000} s.`
        ),
        kit.field(
          "Speed (×)",
          kit.numberInput("oni-event-row-anim-speed", speedOf(row.speed), { min: SPEED_MIN, max: SPEED_MAX, step: 0.05 }),
          "Video playback rate; 0.5 = half speed"
        ),
        kit.field(
          "",
          `<label><input type="checkbox" class="oni-event-row-anim-hold" ${row.hold === true ? "checked" : ""} /> hold the last frame</label>`,
          "On: a video stops on its last frame (or at the duration above) and an image stays, with no time limit, until a Stop Animation row names it or the event ends. Wait then ends on the last frame."
        ),
        `<div class="oni-event-row-anim-hold-wrap">${kit.field(
          "Hold name",
          `<input type="text" class="oni-event-row-anim-hold-name" value="${kit.escapeHTML(row.holdName ?? "")}" placeholder="Empty: the file name" />`,
          "What Stop Animation calls it. Case and file extension do not matter."
        )}</div>`,
        kit.field(
          "Mirror",
          `<input type="text" class="oni-event-row-anim-mirror" value="${kit.escapeHTML(row.mirrorLeftOf ?? "")}" placeholder="Token name (empty: never)" />`,
          "Mirrored left to right when the party stands left of this token (a marker). Picks the side once, for everyone."
        ),
        kit.waitField(row, true)
      );

      const whereEl = body.querySelector(".oni-event-row-anim-where");
      const sync = () => {
        const fullscreen = whereEl.value === "screen";
        body.querySelector(".oni-event-row-anim-name-wrap").hidden = whereEl.value !== "token";
        body.querySelector(".oni-event-row-anim-at-wrap").hidden = fullscreen;
        body.querySelector(".oni-event-row-anim-fit-wrap").hidden = !fullscreen;
        body.querySelector(".oni-event-row-anim-scale-wrap").hidden = fullscreen;
        body.querySelector(".oni-event-row-anim-layer-wrap").hidden = fullscreen;
        body.querySelector(".oni-event-row-anim-floor-wrap").hidden = fullscreen;
      };
      whereEl.addEventListener("change", sync);
      const holdEl = body.querySelector(".oni-event-row-anim-hold");
      const syncHold = () => { body.querySelector(".oni-event-row-anim-hold-wrap").hidden = !holdEl.checked; };
      holdEl.addEventListener("change", syncHold);
      sync();
      syncHold();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      src: kit.readText(rowEl, ".oni-event-row-anim-src", "").trim(),
      where: kit.readText(rowEl, ".oni-event-row-anim-where", "screen"),
      name: kit.readText(rowEl, ".oni-event-row-anim-name", "").trim(),
      at: kit.readText(rowEl, ".oni-event-row-anim-at", "centre") === "feet" ? "feet" : "centre",
      fit: kit.readText(rowEl, ".oni-event-row-anim-fit", "contain"),
      scalePct: clampNumber(kit.readNumber(rowEl, ".oni-event-row-anim-scale", 100), 1, 1000, 100),
      opacity: clampNumber(kit.readNumber(rowEl, ".oni-event-row-anim-opacity", 1), 0, 1, 1),
      layer: pickLayer(kit.readText(rowEl, ".oni-event-row-anim-layer", "over")),
      additive: !!kit.own(rowEl, ".oni-event-row-anim-additive")?.checked,
      flatPct: clampNumber(kit.readNumber(rowEl, ".oni-event-row-anim-flat", 100), 5, 100, 100),
      hue: clampNumber(kit.readNumber(rowEl, ".oni-event-row-anim-hue", 0), -180, 180, 0),
      spawn: !!kit.own(rowEl, ".oni-event-row-anim-spawn")?.checked,
      seconds: Math.max(0, kit.readNumber(rowEl, ".oni-event-row-anim-seconds", 0)),
      hold: !!kit.own(rowEl, ".oni-event-row-anim-hold")?.checked,
      holdName: kit.readText(rowEl, ".oni-event-row-anim-hold-name", "").trim(),
      mirrorLeftOf: kit.readText(rowEl, ".oni-event-row-anim-mirror", "").trim(),
      speed: speedOf(kit.readNumber(rowEl, ".oni-event-row-anim-speed", 1)),
      wait: kit.readWait(rowEl, true)
    })
  });

  // ------------------------------------------------------------
  // Stop Animation
  // ------------------------------------------------------------
  // Removes held animations of this event, on every client: page elements
  // here, those among the tokens through WorldFx. key "" = all of them.
  Client.register(KIND_ANIMATION_STOP, (data, info) => {
    const key = String(data.key ?? "");
    const fadeMs = Math.max(0, Logic.toNumber(data.fadeMs, STOP_DEFAULT_FADE_MS));
    const ms = hiddenTab() ? 0 : fadeMs;

    for (const entry of [...(held.get(info.sourceId) ?? [])]) {
      if (key && entry.key !== key) continue;
      entry.stop(ms);
    }
    window.oni.EventSystem.WorldFx?.stopHeld?.(info.sourceId, key, ms);
  });

  EventRegistry.register({
    type: "stopAnimation",
    label: "Stop Animation",
    category: "Screen",
    defaultData: { type: "stopAnimation", name: "", fadeMs: STOP_DEFAULT_FADE_MS },
    summary: (row) => holdKey(row?.name) || "every held animation",
    execute: async (row, context) => {
      Client.run(context?.tileId, KIND_ANIMATION_STOP, {
        key: holdKey(row?.name),
        fadeMs: clampNumber(row?.fadeMs, 0, 10000, STOP_DEFAULT_FADE_MS)
      });
      return { ok: true, type: "stopAnimation" };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Name",
        `<input type="text" class="oni-event-row-anim-stop-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Empty: every held animation of this event" />`,
        "The hold name of a Play Animation with \"hold the last frame\" on (its file name unless one was given)."
      ),
      kit.field(
        "Fade out (ms)",
        kit.numberInput("oni-event-row-anim-stop-fade", clampNumber(row.fadeMs, 0, 10000, STOP_DEFAULT_FADE_MS), { min: 0, max: 10000, step: 50 })
      )
    ),
    collectFields: (rowEl, kit) => ({
      name: kit.readText(rowEl, ".oni-event-row-anim-stop-name", "").trim(),
      fadeMs: clampNumber(kit.readNumber(rowEl, ".oni-event-row-anim-stop-fade", STOP_DEFAULT_FADE_MS), 0, 10000, STOP_DEFAULT_FADE_MS)
    })
  });

  window.oni.EventSystem.RowsMedia = {
    installed: true,
    // Hide the game HUD: the panels it hides; a panel added later adds its selector here.
    hudSelectors: HUD.selectors,
    hudLockClass: HUD.lockClass,
    // Plain helper, also for tests: the name Stop Animation finds a hold by.
    holdKey,
    // Plain helpers, also for tests: Play Animation's speed and its wait.
    speedOf,
    animationWaitMs,
    // Also used by the config window's preview button.
    playSound,
    // ms since this event's last Play Sound row ran here, or null.
    msSinceSound: (sourceId) => { const t = lastSoundAt.get(String(sourceId || "")); return t ? Date.now() - t : null; },
    preloadSound: (src) => { loadSound(src).catch(() => {}); },
    // Through the track's own Sound: that is what the playlist will play, and a
    // long track streams instead of decoding into memory. Fails while audio is locked.
    preloadTrack: (name) => { Promise.resolve().then(() => findTrack(name)?.load?.()).catch(() => {}); },
    // Freeze frame: is this client frozen; the scene clock (stands still while
    // frozen); has an event a Freeze frame up (any client, the GM too).
    isFrozen: () => !!freeze,
    sceneNow,
    isEventFrozen: (sourceId) => frozenEvents.has(String(sourceId || "")),
    sceneSleep,
    // Plain helpers, also for tests.
    FREEZE,
    freezeAlpha,
    markerGeometry,
    collectFreezable,
    holdAnimationsStep,
    withVariables
  };

  console.debug(INSTALL_TAG, "Installed.");
})();
