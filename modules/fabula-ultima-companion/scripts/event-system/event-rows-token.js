/**
 * [ONI] Event System — Set Token, Set Facing
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-token.js
 *
 * What this does:
 * - Registers the "Set Token" event action: show or hide a named token on this
 *   scene and change its tint, so a cutscene can bring characters on and take
 *   them off with nobody clicking anything.
 * - Registers "Set Facing": turn the party or a token to one of eight directions.
 * - Registers "Set Token Position": place the party or a token at once, on a
 *   marker token or a point, without moving anyone's camera.
 *
 * How it fits together:
 * - A GM writes the token document; every client sees it through Foundry. So
 *   the change stays after the event, unlike a camera pan or a screen effect.
 *   Author an event to leave its tokens how the next visitor should find them.
 * - Every token with a listed name changes at once, as Camera Pan finds names:
 *   the token's own name or its actor's. A name with no token is reported to
 *   the GM and the rest of the row and the event carry on, so a token a GM
 *   deleted by hand does not stop a cutscene.
 * - Jump away is two parts. Every client plays a squash-and-stretch copy of the
 *   sprite, drawn on its own: nothing fights the idle bounce or the depth system
 *   for the real mesh. The token itself never moves; it is just hidden, so a
 *   later Show finds it where it stood.
 * - The copy and its take-off smoke draw among the tokens (event-worldFx.js), so
 *   a tile at elevation 1, such as a cliff edge they stand behind, stays in front.
 * - Show can fade in: every client fades a copy in while it rises into place,
 *   then the GM shows the token. "Crouch" ends the copy squashed and holds it a
 *   moment, so a Jump To that leaps out next takes over from the crouch.
 * - A tint can fade: every client blends the mesh's tint over the time, then the
 *   GM writes the new tint, so it stays as before.
 * - Set Facing can turn toward the party or a named token, worked out when the
 *   row runs: one of eight directions, and a left or right mirror for a token
 *   with a single picture (straight up or down still mirrors to that side).
 * - Picture swaps the token's own image (a defeated boss kneeling) and Restore
 *   puts it back. The GM writes it, so it stays through reloads and a replay of
 *   the event until a Restore row runs. See poseUpdate.
 * - The Guilty Gear dust (ggDust) is shared with Jump To.
 * - Motion (Trip, Jolt, Slam): the picture tips over, bumps or rears back and
 *   crashes down for a moment while the token stays put; every client draws a
 *   copy that follows the token at its depth. Timings from the CS001 mockup.
 * - A token name can come from a variable when the row runs ({var:Dodge 1});
 *   nameWithVars is shared with Move Token and Jump To.
 * - Spread Party's Gather back can walk the members into party member 1.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsToken]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsToken?.installed) {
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

  const KIND_JUMP = "token.jump";
  const KIND_SHOW = "token.show";
  const KIND_TINT = "token.tint";

  const VISIBILITY = [
    ["keep", "Leave as it is"],
    ["show", "Show"],
    ["hide", "Hide"],
    ["jump", "Jump away, then hide"]
  ];

  // Jump away: crouch into a squash, then launch stretched and accelerating.
  const JUMP = {
    crouchMs: 190,
    launchMs: 520,
    risePx: 1200,
    squash: { x: 1.26, y: 0.68 },
    stretch: { x: 0.72, y: 1.46 },
    // Share of the launch spent going from squash to stretch.
    snap: 0.28,
    // Share of the launch left when the sprite starts to fade.
    fadeFrom: 0.72
  };
  const JUMP_TOTAL_MS = JUMP.crouchMs + JUMP.launchMs;

  const DIRECTIONS = [
    ["up", "Straight up"],
    ["upLeft", "Up and left"],
    ["upRight", "Up and right"]
  ];
  const SIDEWAYS = { up: 0, upLeft: -1, upRight: 1 };
  const JUMP_DRIFT_PX = 520;
  const pickDirection = (value) => (DIRECTIONS.some(([key]) => key === value) ? value : "up");

  // Guilty Gear white masks, in the same pair and colour as the Dreadwyrm's take-off.
  const SMOKE_DIR = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Animation/Guilty%20Gear%20Strive/webm/";
  const SMOKE = {
    plume: { src: `${SMOKE_DIR}smoke_anim14.webm`, width: 300 },
    kick: { src: `${SMOKE_DIR}dashsmoke_anim05.webm`, width: 230 },
    tint: 0xb9a9cc,
    alpha: 0.6,
    // Their baseline sits at 95% of the square clip.
    anchorY: 0.95,
    // A plume leans out to the side the character is not going.
    plumeOffsetPx: 28
  };

  // Dust for a leap or a landing, by the jumper's drawn height (map px). The
  // mockup's sizes: 150 and 175 for a 260 px Asura; the party, about 80.
  const DUST = {
    takeoff: 150 / 260,
    landing: 175 / 260,
    minPx: 80,
    // The mockup's puffs, as share of the size: [clip, dx, dy, width, mirror, alpha].
    // A landing adds two low spikes out to the sides.
    launch: [
      ["kick", 0, 0.06, 1.25, false, 0.6],
      ["plume", -0.42, 0.02, 0.95, true, 0.56],
      ["plume", 0.42, 0.02, 0.95, false, 0.56]
    ],
    land: [
      ["kick", -0.5, 0.08, 0.8, true, 0.42],
      ["kick", 0.5, 0.08, 0.8, false, 0.42]
    ]
  };

  const dustSize = (heightPx, landing) => Math.max(DUST.minPx, Math.round((Number(heightPx) || 0) * (landing ? DUST.landing : DUST.takeoff)));

  // The clips of one puff of dust at x, y (the jumper's feet), size from dustSize.
  function dustPuffs(x, y, size, landing) {
    return [...DUST.launch, ...(landing ? DUST.land : [])].map(([clip, dx, dy, w, mirror, alpha]) => ({
      src: SMOKE[clip].src, x: x + (dx * size), y: y + (dy * size), width: w * size, mirror, alpha
    }));
  }

  // Where a token's drawn feet are on this client (the bottom of its mesh, as Jump To
  // measures them) and its drawn height. Null when the token is not drawn here.
  // The feet: the art's bottom edge, or, for art anchored at its feet (anchor y 0.75 or more:
  // a big monster whose picture has room below the feet, Fafnir 0.91), the anchor itself.
  function tokenFeet(token) {
    const mesh = token?.mesh;
    if (!mesh || mesh.destroyed) return null;
    const heightPx = Math.abs(mesh.height);
    const ay = mesh.anchor.y;
    return { x: mesh.x, y: ay >= 0.75 ? mesh.y : mesh.y + heightPx * (1 - ay), heightPx };
  }

  // Jump To's dust at a token's feet, on every client (Move Token's "dust on arrival").
  const KIND_DUST = "token.ggDust";
  Client.register(KIND_DUST, (data, info) => {
    if (!canvas?.ready) return;
    const feet = tokenFeet(canvas.tokens?.get(data?.tokenId));
    if (!feet) return;
    const landing = data?.landing !== false;
    ggDust(feet.x, feet.y, dustSize(feet.heightPx, landing), landing, info?.sourceId ?? "");
  });

  // Plays on this client.
  function ggDust(x, y, size, landing, sourceId = "") {
    const worldFx = window.oni.EventSystem.WorldFx;
    if (!worldFx) return;
    for (const puff of dustPuffs(x, y, size, landing)) {
      worldFx.play({ ...puff, sourceId, anchorY: SMOKE.anchorY, sort: worldFx.SORT.OVER_TOKENS, tint: SMOKE.tint });
    }
  }

  const TINT = [
    ["keep", "Leave as it is"],
    ["clear", "Clear (no tint)"],
    ["set", "Set to a colour"]
  ];

  const DEFAULT_COLOR = "#16102a";
  const NO_TINT = "#ffffff";

  // Picture (a pose): the GM swaps the token's own image, so every client and a
  // reload see it. The first change keeps the image it replaced, and the facing
  // system's "never turns" mark as it was, in poseOriginal; Restore puts both
  // back. While posed the token is marked never turns, so walk, standing-direction
  // art and Set Facing leave the pose alone; it keeps the side it faced.
  const PICTURE = [
    ["keep", "Leave as it is"],
    ["set", "Change picture"],
    ["restore", "Restore picture"]
  ];
  const MODULE_ID = "fabula-ultima-companion";
  const POSE_ORIGINAL_FLAG = "poseOriginal";
  const LOCKED_FLAG = "facingLocked";   // sprite-facing-runtime.js LOCKED_FLAG

  /**
   * The token update fields (dotted keys) that put a picture on one token, or
   * take it off. doc: a token document (or its plain data). mode: keep, set or
   * restore. Plain, for the tests. {} when there is nothing to do.
   */
  function poseUpdate(doc, mode, src) {
    const flags = doc?.flags?.[MODULE_ID] ?? {};
    const original = flags[POSE_ORIGINAL_FLAG];
    const posed = !!original && typeof original === "object";
    const base = `flags.${MODULE_ID}`;

    if (mode === "set") {
      const file = String(src ?? "").trim();
      if (!file) return {};
      // Posed already: change the picture, keep the first original.
      if (posed) return { "texture.src": file };
      const locked = flags[LOCKED_FLAG];
      return {
        "texture.src": file,
        [`${base}.${POSE_ORIGINAL_FLAG}`]: {
          src: String(doc?.texture?.src ?? ""),
          facingLocked: locked === true || locked === false ? locked : null
        },
        [`${base}.${LOCKED_FLAG}`]: true
      };
    }

    if (mode === "restore") {
      if (!posed) return {};
      const out = { [`${base}.-=${POSE_ORIGINAL_FLAG}`]: null };
      if (String(original.src ?? "").trim()) out["texture.src"] = String(original.src);
      if (original.facingLocked === true || original.facingLocked === false) out[`${base}.${LOCKED_FLAG}`] = original.facingLocked;
      else out[`${base}.-=${LOCKED_FLAG}`] = null;
      return out;
    }

    return {};
  }

  // Show with a fade: the copy fades in while it rises into place, eased out.
  // Crouch: it goes from a deep squash to a crouch, as Asura behind the rubble.
  const SHOW = {
    crouchFrom: { x: 1.1, y: 0.6 },
    crouch: { x: 1.2, y: 0.72 },
    // A crouch no jump takes over stands back up after this.
    holdMs: 1500,
    standMs: 200,
    // A late token update: keep the real token hidden until it is shown (or give up).
    settleMs: 1500
  };
  const MAX_FADE_MS = 10000;
  const fadeMsOf = (v) => Math.min(MAX_FADE_MS, Math.max(0, Math.round(Number(v) || 0)));
  const risePxOf = (v) => Math.min(2000, Math.max(0, Math.round(Number(v) || 0)));

  const pick = (list, value) => (list.some(([key]) => key === value) ? value : "keep");

  function validColor(raw) {
    const s = String(raw ?? "").trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s : DEFAULT_COLOR;
  }

  const colorNumber = (hex) => parseInt(String(hex).slice(1), 16);

  // A colour part way from a to b (0xrrggbb numbers), each channel on its own.
  function mixColor(a, b, t) {
    const k = Math.min(1, Math.max(0, t));
    let out = 0;
    for (const shift of [16, 8, 0]) {
      const ca = (a >> shift) & 0xff;
      const cb = (b >> shift) & 0xff;
      out |= Math.round(ca + (cb - ca) * k) << shift;
    }
    return out;
  }

  const hiddenTab = () => document.visibilityState === "hidden";

  const namesIn = (raw) => String(raw ?? "").split(",").map(s => s.trim()).filter(Boolean);

  /**
   * A token name with its {var:Name} parts filled in from the game's variables,
   * when the row runs: "{var:Dodge 1}" -> the member's actor name a Pick Members
   * row stored. A plain name comes back as it is. Shared with Move Token and
   * Jump To (they find tokens by name the same way).
   */
  function nameWithVars(raw) {
    const text = String(raw ?? "");
    if (!/\{var:/i.test(text) || typeof Logic.substituteVars !== "function") return text;
    const state = window.oni.EventSystem.GameState ?? window.oni.GameState;
    const read = state?.getVariableText ?? state?.getVariable;
    return Logic.substituteVars(text, (n) => (read ? read(n) : ""));
  }

  // While the party is spread, the party token stands hidden and carries Member 1's actor: a row naming
  // that member means the member's copy, not the hidden party token too (Oni, port watch 3: Jump To
  // drew a second jumping Hina in the CS001 chase when the random pick chose Member 1).
  function dropHiddenParty(matches) {
    if (!Array.isArray(matches) || matches.length < 2) return matches;
    const shown = matches.filter((t) => !(t?.document ?? t)?.getFlag?.(MODULE_ID, "spreadPartyHome"));
    return shown.length ? shown : matches;
  }

  // The same for a lookup that takes the first match: the hidden party token goes last.
  function partyLast(list) {
    const all = Array.from(list ?? []);
    const home = (t) => !!(t?.document ?? t)?.getFlag?.(MODULE_ID, "spreadPartyHome");
    return [...all.filter((t) => !home(t)), ...all.filter(home)];
  }

  function tokensNamed(scene, name) {
    const wanted = nameWithVars(name).trim().toLowerCase();
    if (!wanted) return [];
    return dropHiddenParty((scene?.tokens?.contents ?? []).filter(t =>
      String(t.name ?? "").trim().toLowerCase() === wanted
      || String(t.actor?.name ?? "").trim().toLowerCase() === wanted
    ));
  }

  const mix = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  // A copy of a token's sprite standing where its feet are, among the tokens.
  // Not yet added to the canvas.
  function copyOf(mesh, name) {
    const sprite = new PrimarySpriteMesh({ texture: mesh.texture, name });
    sprite.anchor.set(0.5, 1);
    sprite.tint = mesh.tint;
    sprite.elevation = 0;
    sprite.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS;
    sprite.sort = window.oni.EventSystem.WorldFx?.SORT?.COPIES ?? 500000;
    const baseX = mesh.scale.x;
    const baseY = mesh.scale.y;
    const footX = mesh.x;
    const footY = mesh.y + Math.abs(mesh.height) * (1 - mesh.anchor.y);
    sprite.position.set(footX, footY);
    sprite.scale.set(baseX, baseY);
    return { sprite, baseX, baseY, footX, footY };
  }

  // Copies left crouching by a Show, by token id: a Jump To takes one over.
  const held = new Map();

  /**
   * Ends a crouching copy at once, on this client, and gives its squash
   * ({ sx, sy }), or null when there is none. The real mesh stays unrendered:
   * the caller draws its own copy from here.
   */
  function takeHeld(tokenId) {
    const h = held.get(tokenId);
    if (!h) return null;
    held.delete(tokenId);
    return h.take();
  }

  // One token's fade-in on this client: a copy fades in rising into place.
  function playShow(tokenId, { fadeMs, risePx = 0, crouch = false, sourceId = "" } = {}) {
    if (hiddenTab()) return;
    const token = canvas?.tokens?.get(tokenId);
    const mesh = token?.mesh;
    const host = canvas?.primary;
    if (!mesh?.texture?.valid || !host) return;

    takeHeld(tokenId);
    const { sprite, baseX, baseY, footX, footY } = copyOf(mesh, "oniEventShow");
    sprite.alpha = 0;
    host.addChild(sprite);
    mesh.renderable = false;

    const ticker = canvas.app.ticker;
    const startedAt = performance.now();
    let squash = { sx: 1, sy: 1 };
    let done = false;

    const stop = () => {
      done = true;
      ticker.remove(tick);
      if (held.get(tokenId)?.sprite === sprite) held.delete(tokenId);
      if (!sprite.destroyed) sprite.destroy();
    };
    const finish = () => {
      if (done) return;
      stop();
      // Show the real token once this client has it shown (or give up waiting).
      const reveal = () => { if (!mesh.destroyed) mesh.renderable = true; };
      if (!token.document?.hidden) return reveal();
      const giveUpAt = performance.now() + SHOW.settleMs;
      const wait = () => {
        try {
          if (!token.document?.hidden || performance.now() > giveUpAt || mesh.destroyed) { ticker.remove(wait); reveal(); }
        } catch (_) { ticker.remove(wait); reveal(); }
      };
      ticker.add(wait);
    };
    if (crouch) {
      held.set(tokenId, {
        sprite,
        take: () => { const s = { ...squash }; stop(); return s; }
      });
    }

    const tick = () => {
      try {
        if (sprite.destroyed || !sprite.parent) return finish();
        const t = performance.now() - startedAt;
        const u = Math.min(1, t / fadeMs);
        const e = easeOut(u);
        sprite.alpha = e;
        sprite.y = footY + (risePx * (1 - e));
        sprite.tint = mesh.tint;

        if (!crouch) {
          if (u >= 1) return finish();
          return;
        }
        if (t < fadeMs + SHOW.holdMs) {
          squash = { sx: mix(SHOW.crouchFrom.x, SHOW.crouch.x, e), sy: mix(SHOW.crouchFrom.y, SHOW.crouch.y, e) };
        } else {
          const s = (t - fadeMs - SHOW.holdMs) / SHOW.standMs;
          if (s >= 1) return finish();
          squash = { sx: mix(SHOW.crouch.x, 1, s), sy: mix(SHOW.crouch.y, 1, s) };
        }
        sprite.scale.set(baseX * squash.sx, baseY * squash.sy);
        sprite.x = footX;
      } catch (e) {
        console.warn(INSTALL_TAG, "Show frame failed; dropping the effect.", e);
        finish();
      }
    };
    tick();
    ticker.add(tick);
    Client.addCleanup(sourceId, `token.show.${tokenId}`, () => { if (!done) finish(); });
  }

  // One token's tint fade on this client. The target is held on the mesh until
  // the token's own tint arrives, so it does not blink back meanwhile.
  function playTint(tokenId, { to, ms, sourceId = "" } = {}) {
    const token = canvas?.tokens?.get(tokenId);
    const mesh = token?.mesh;
    if (!mesh || !Number.isFinite(to)) return;
    const was = Number(mesh.tint);
    const from = Number.isFinite(was) ? was : 0xffffff;

    const ticker = canvas.app.ticker;
    const startedAt = performance.now();
    let done = false;
    const finish = () => { done = true; ticker.remove(tick); };
    const arrived = () => Number(token.document?.texture?.tint ?? 0xffffff) === to;
    const tick = () => {
      try {
        if (mesh.destroyed) return finish();
        const t = performance.now() - startedAt;
        if (t >= ms && (arrived() || t >= ms + SHOW.settleMs)) {
          mesh.tint = to;
          return finish();
        }
        mesh.tint = mixColor(from, to, t / ms);
      } catch (e) {
        console.warn(INSTALL_TAG, "Tint frame failed; dropping the effect.", e);
        finish();
      }
    };
    ticker.add(tick);
    Client.addCleanup(sourceId, `token.tint.${tokenId}`, () => { if (!done) finish(); });
  }

  Client.register(KIND_SHOW, (data, info) => {
    for (const id of data.tokenIds ?? []) {
      playShow(id, { fadeMs: fadeMsOf(data.fadeMs) || 1, risePx: risePxOf(data.risePx), crouch: data.crouch === true, sourceId: info.sourceId });
    }
  });

  Client.register(KIND_TINT, (data, info) => {
    for (const id of data.tokenIds ?? []) {
      playTint(id, { to: Number(data.to), ms: fadeMsOf(data.ms) || 1, sourceId: info.sourceId });
    }
  });

  // One token's jump on this client. Each frame is guarded: a throw inside a
  // ticker callback would stop PIXI's whole frame loop.
  function playJump(tokenId, { direction = "up", smoke = false, sourceId = "" } = {}) {
    if (document.visibilityState === "hidden") return;
    const mesh = canvas?.tokens?.get(tokenId)?.mesh;
    const host = canvas?.primary;
    const worldFx = window.oni.EventSystem.WorldFx;
    if (!mesh?.texture?.valid || !host || !worldFx) return;

    takeHeld(tokenId);
    const { sprite, baseX, baseY, footX, footY } = copyOf(mesh, "oniEventJump");
    const drift = SIDEWAYS[direction] ?? 0;
    host.addChild(sprite);
    mesh.renderable = false;

    let smoked = !smoke;
    const puff = () => {
      smoked = true;
      const common = { y: footY, sourceId, anchorY: SMOKE.anchorY, sort: worldFx.SORT.OVER_TOKENS, alpha: SMOKE.alpha, tint: SMOKE.tint };
      worldFx.play({ ...common, src: SMOKE.plume.src, x: footX - (drift * SMOKE.plumeOffsetPx), width: SMOKE.plume.width, mirror: drift > 0 });
      worldFx.play({ ...common, src: SMOKE.kick.src, x: footX, width: SMOKE.kick.width, mirror: drift >= 0 });
    };

    const ticker = canvas.app.ticker;
    const startedAt = performance.now();
    const finish = () => {
      ticker.remove(tick);
      if (!mesh.destroyed) mesh.renderable = true;
      if (!sprite.destroyed) sprite.destroy();
    };
    const tick = () => {
      try {
        if (sprite.destroyed || !sprite.parent) return finish();
        const elapsed = performance.now() - startedAt;
        if (elapsed >= JUMP_TOTAL_MS) return finish();

        let sx, sy, rise = 0, alpha = 1;
        if (elapsed < JUMP.crouchMs) {
          const t = elapsed / JUMP.crouchMs;
          const e = 1 - (1 - t) * (1 - t);
          sx = mix(1, JUMP.squash.x, e);
          sy = mix(1, JUMP.squash.y, e);
        } else {
          if (!smoked) puff();
          const u = (elapsed - JUMP.crouchMs) / JUMP.launchMs;
          const k = Math.min(1, u / JUMP.snap);
          sx = mix(JUMP.squash.x, JUMP.stretch.x, k);
          sy = mix(JUMP.squash.y, JUMP.stretch.y, k);
          rise = JUMP.risePx * u * u;
          if (u > JUMP.fadeFrom) alpha = 1 - (u - JUMP.fadeFrom) / (1 - JUMP.fadeFrom);
        }

        sprite.scale.set(baseX * sx, baseY * sy);
        sprite.y = footY - rise;
        sprite.x = footX + (drift * JUMP_DRIFT_PX * (rise / JUMP.risePx));
        sprite.alpha = alpha;
      } catch (e) {
        console.warn(INSTALL_TAG, "Jump frame failed; dropping the effect.", e);
        finish();
      }
    };
    ticker.add(tick);
  }

  Client.register(KIND_JUMP, (data, info) => {
    for (const id of data.tokenIds ?? []) {
      playJump(id, { direction: pickDirection(data.direction), smoke: data.smoke === true, sourceId: info.sourceId });
    }
  });

  // ------------------------------------------------------------
  // Trip, Jolt and Slam: the picture moves, the token stays where it is
  // ------------------------------------------------------------
  // From the approved CS001 opening mockup (r6 trip: Roland goes flat on his
  // back on a bump; r3e jolt: the carriage takes a hit; r3c slam: an appendage
  // rears up and crashes down on the deck). Each is a list of steps, each from
  // where the last one ended: its time, easing, the tilt (radians, + = clockwise
  // on screen) and lift (map px, - = up) it ends on, a sound played as it
  // starts, and for a slam the impact as it starts. The picture turns about its
  // feet (the bottom centre of the drawn picture).
  // Every client draws a copy that follows the token each frame (a carriage
  // jolts while it rolls on) at the token's own depth; the real mesh is hidden
  // for the moment, as Jump away does. The copy's clock is the scene clock
  // (RowsMedia.sceneNow), which stands still while a freeze frame is on.
  const KIND_MOTION = "token.motion";
  const MOTIONS = [
    ["none", "None"],
    ["trip", "Trip and fall"],
    ["jolt", "Jolt"],
    ["slamWind", "Slam: wind up and hold"],
    ["slamStrike", "Slam: strike from the wind-up"],
    ["slamFull", "Slam: wind up and strike"]
  ];
  const SLAMS = { slamWind: "wind", slamStrike: "strike", slamFull: "full" };
  const pickSlam = (value) => (["wind", "strike", "full"].includes(value) ? value : "");
  const SFX_BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
  const MOTION_SFX = {
    move: `${SFX_BASE}Soundboard/Move1.ogg`,
    thud: `${SFX_BASE}collision_1.wav`,
    jump: `${SFX_BASE}Soundboard/Jump1.ogg`
  };
  // The mockup's easings: cubic in and out, and quadratic in-out (its tween default).
  const EASES = {
    in: (t) => t * t * t,
    out: (t) => 1 - Math.pow(1 - t, 3),
    inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
  };
  const MAX_DOWN_MS = 10000;
  const downMsOf = (v) => Math.min(MAX_DOWN_MS, Math.max(0, Math.round(Logic.toNumber(v, 1000))));
  const strengthOf = (v) => Math.min(3, Math.max(0.1, Logic.toNumber(v, 1)));
  // A slam's impact: a white flash over the screen, the mockup's .35 fading over 260 ms.
  const SLAM_FLASH = { alpha: 0.35, ms: 260 };

  /** The row's motion: "trip", "jolt", "slam" or null (old rows have none of the fields). */
  function motionOf(row) {
    if (row?.trip === true) return "trip";
    if (row?.jolt === true) return "jolt";
    if (pickSlam(row?.slam)) return "slam";
    return null;
  }

  // Tips over from the feet onto its back with a thud and a little bounce, lies
  // there downMs, then springs back up past upright and settles.
  function tripSteps(downMs) {
    return [
      { ms: 120, ease: "out", to: { r: -0.35, y: -6 }, sound: ["move", 0.5, 1.25] },
      { ms: 210, ease: "inOut", to: { r: -1.52, y: 0 } },
      { ms: 70, ease: "out", to: { y: -7 }, sound: ["thud", 0.7, 0.8] },
      { ms: 90, ease: "inOut", to: { y: 0 } },
      { ms: downMsOf(downMs), ease: "inOut", to: {} },
      { ms: 200, ease: "out", to: { r: 0.12, y: -10 }, sound: ["jump", 0.5, 1.15] },
      { ms: 160, ease: "inOut", to: { r: 0, y: 0 } }
    ];
  }

  // Bumps up and rocks to one side (side -1 or 1), back past level, then settles.
  function joltSteps(strength, side) {
    const k = strengthOf(strength);
    const s = Number(side) < 0 ? -1 : 1;
    return [
      { ms: 70, ease: "out", to: { y: -16 * k, r: 0.045 * k * s }, sound: ["thud", 0.45, 1] },
      { ms: 170, ease: "inOut", to: { y: 0, r: -0.025 * k * s } },
      { ms: 220, ease: "out", to: { r: 0 } }
    ];
  }

  // A slam. d: -1 for a picture as drawn (facing left), 1 when mirrored. Strength
  // scales the wind-up lean only; the strike always ends 1.05 rad over, on the
  // ground in front. wind: leans back and holds there (hold: true) until a strike.
  // strike: from where it leans now, down onto the ground, impact, a moment, back
  // up. full: both in one go, with the mockup's shorter lean.
  function slamSteps(kind, d, strength = 1) {
    const k = strengthOf(strength);
    const dir = Number(d) > 0 ? 1 : -1;
    const hit = 1.05 * dir;
    const down = [
      { ms: 260, ease: "inOut", to: {}, impact: hit },
      { ms: 700, ease: "inOut", to: { r: 0 } }
    ];
    if (kind === "wind") return [{ ms: 520, ease: "out", to: { r: -0.34 * k * dir } }];
    if (kind === "strike") return [{ ms: 200, ease: "in", to: { r: hit } }, ...down];
    if (kind === "full") return [{ ms: 380, ease: "out", to: { r: -0.22 * k * dir } }, { ms: 230, ease: "in", to: { r: hit } }, ...down];
    return [];
  }

  /** Where a slam's tip lands: the feet x, y, turned `angle` from upright by a picture h px tall. */
  function slamTip(x, y, h, angle) {
    return { x: x + Math.sin(angle) * h, y: y - Math.cos(angle) * h };
  }

  const stepsMs = (steps) => steps.reduce((n, s) => n + Math.max(0, Number(s.ms) || 0), 0);

  /** The steps for one token of a motion message (data from the GM). mirrored: the picture's drawn mirror on this client. */
  function motionSteps(data, tokenId, mirrored = false) {
    if (data?.motion === "trip") return tripSteps(data.downMs);
    if (data?.motion === "slam") return slamSteps(pickSlam(data.slam), mirrored ? 1 : -1, data.strength);
    return joltSteps(data?.strength, data?.sides?.[tokenId] ?? 1);
  }

  /**
   * How long the GM waits for a motion message, in ms: the whole motion, or for
   * a slam wind-up until it leans back (it then holds there).
   */
  function motionMs(data) {
    if (data?.motion === "trip") return stepsMs(tripSteps(data.downMs));
    if (data?.motion === "jolt") return stepsMs(joltSteps(data.strength, 1));
    if (data?.motion === "slam") return stepsMs(slamSteps(pickSlam(data.slam), -1, data.strength));
    return 0;
  }

  /**
   * The tilt and lift t ms in: { r, y }, plus done: true once it has ended. from:
   * the pose it starts in (a strike starts from a held wind-up). Plain, for the tests.
   */
  function motionPose(steps, t, from = { r: 0, y: 0 }) {
    let at = { r: Number(from?.r) || 0, y: Number(from?.y) || 0 };
    let start = 0;
    for (const step of steps) {
      const ms = Math.max(0, Number(step.ms) || 0);
      const to = { ...at, ...step.to };
      if (t < start + ms) {
        const e = (EASES[step.ease] ?? EASES.inOut)(Math.max(0, (t - start) / ms));
        return { r: mix(at.r, to.r, e), y: mix(at.y, to.y, e), done: false };
      }
      at = to;
      start += ms;
    }
    return { r: at.r, y: at.y, done: true };
  }

  // Screen Effect "Freeze frame" (event-rows-media.js): on a player's screen it
  // stops the canvas ticker; the motions time themselves on the scene clock,
  // which stands still while frozen, so they run on from where they stopped.
  const sceneNow = () => {
    const t = window.oni.EventSystem.RowsMedia?.sceneNow?.();
    return Number.isFinite(t) ? t : performance.now();
  };

  // The GM's wait for a motion: frozen time does not count (the motion stood
  // still on the players' screens), and the event's end stops it. False when ended.
  function motionWait(sourceId, ms) {
    const flow = window.oni.EventSystem.Flow;
    const sceneSleep = window.oni.EventSystem.RowsMedia?.sceneSleep;
    if (typeof sceneSleep !== "function") return flow?.wait?.(sourceId, ms) ?? Promise.resolve(true);
    return new Promise((resolve) => {
      let off = null;
      const done = (go) => { off?.(); resolve(go); };
      off = flow?.onAbort?.(sourceId, () => done(false)) ?? null;
      Promise.resolve(sceneSleep(sourceId, ms)).then(() => done(true), () => done(true));
    });
  }

  // The motion sounds, pitched as the mockup plays them. Each player's own
  // Interface volume slider applies, as Play Sound's does.
  const sfxBuffers = new Map();
  async function playSfx(src, volume, rate = 1) {
    try {
      const ctx = game.audio?.interface;
      if (!ctx || typeof ctx.decodeAudioData !== "function") {
        await window.oni.EventSystem.RowsMedia?.playSound?.(src, volume);
        return;
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      if (!sfxBuffers.has(src)) {
        const loading = fetch(src)
          .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.arrayBuffer(); })
          .then((bytes) => ctx.decodeAudioData(bytes));
        loading.catch(() => sfxBuffers.delete(src));
        sfxBuffers.set(src, loading);
      }
      const buffer = await sfxBuffers.get(src);
      let level = 1;
      try {
        const v = Number(game.settings.get("core", "globalInterfaceVolume"));
        if (Number.isFinite(v)) level = v;
      } catch (_) {}
      const node = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, volume)) * level;
      node.buffer = buffer;
      node.playbackRate.value = rate;
      node.connect(gain).connect(ctx.destination);
      node.onended = () => { try { node.disconnect(); gain.disconnect(); } catch (_) {} };
      node.start(0);
    } catch (e) {
      console.debug(INSTALL_TAG, "Motion sound failed.", src, e);
    }
  }

  // A white flash over the screen on this client, under the event's own fades.
  function impactFlash() {
    if (hiddenTab()) return;
    const el = document.createElement("div");
    el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:25;background:#ffffff;opacity:${SLAM_FLASH.alpha};`;
    document.body.appendChild(el);
    const startedAt = performance.now();
    const step = () => {
      const u = Math.min(1, (performance.now() - startedAt) / SLAM_FLASH.ms);
      el.style.opacity = String(SLAM_FLASH.alpha * (1 - EASES.inOut(u)));
      if (u < 1) requestAnimationFrame(step); else el.remove();
    };
    requestAnimationFrame(step);
  }

  // A slam's impact at the tip, on this client: dust as Jump To lands, the flash,
  // and the row's clip if it has one.
  function slamImpact(x, y, heightPx, fx, sourceId) {
    try { ggDust(x, y, dustSize(heightPx, true), true, sourceId); } catch (_) {}
    impactFlash();
    const worldFx = window.oni.EventSystem.WorldFx;
    if (fx && worldFx) {
      Promise.resolve(worldFx.play({ src: fx, x, y, sourceId, sort: worldFx.SORT.OVER_TOKENS })).catch(() => {});
    }
  }

  // The motion still playing (or held) on this client, by token id:
  // { finish, pose } — pose() is where it leans now, for a strike to take over.
  const motions = new Map();

  // One token's motion on this client. Each frame is guarded: a throw inside a
  // ticker callback would stop PIXI's whole frame loop.
  function playMotion(tokenId, data, sourceId = "") {
    if (hiddenTab()) return;
    const mesh = canvas?.tokens?.get(tokenId)?.mesh;
    const host = canvas?.primary;
    if (!mesh?.texture?.valid || !host) return;
    const steps = motionSteps(data, tokenId, mesh.scale.x < 0);
    if (!steps.length) return;
    const sound = data.sound !== false;
    const hold = data.motion === "slam" && pickSlam(data.slam) === "wind";

    // A strike takes over from where a held wind-up leans now.
    const before = motions.get(tokenId);
    const from = data.motion === "slam" && before ? before.pose() : { r: 0, y: 0 };
    before?.finish();
    takeHeld(tokenId);

    const sprite = new PrimarySpriteMesh({ texture: mesh.texture, name: "oniEventMotion" });
    sprite.anchor.set(0.5, 1);
    host.addChild(sprite);
    mesh.renderable = false;

    const starts = [];
    let sum = 0;
    for (const s of steps) { starts.push(sum); sum += Math.max(0, Number(s.ms) || 0); }
    let played = 0;
    const startedAt = sceneNow();
    let elapsed = 0;
    let pose = { ...from, done: false };

    const ticker = canvas.app.ticker;
    let done = false;
    const entry = { pose: () => ({ r: pose.r, y: pose.y }), finish: null };
    const finish = () => {
      if (done) return;
      done = true;
      ticker.remove(tick);
      if (motions.get(tokenId) === entry) motions.delete(tokenId);
      if (!mesh.destroyed) mesh.renderable = true;
      if (!sprite.destroyed) sprite.destroy();
    };
    entry.finish = finish;
    const feet = () => ({ x: mesh.x, y: mesh.y + Math.abs(mesh.height) * (1 - mesh.anchor.y) });
    // Where the token is drawn now: its feet, picture, size, colour and depth.
    const follow = () => {
      if (sprite.texture !== mesh.texture) sprite.texture = mesh.texture;
      const f = feet();
      sprite.position.set(f.x, f.y + pose.y);
      sprite.scale.set(mesh.scale.x, mesh.scale.y);
      sprite.rotation = (mesh.rotation || 0) + pose.r;
      sprite.tint = mesh.tint;
      sprite.alpha = mesh.alpha;
      sprite.visible = mesh.visible;
      if (sprite.elevation !== mesh.elevation) sprite.elevation = mesh.elevation;
      if (sprite.sortLayer !== mesh.sortLayer) sprite.sortLayer = mesh.sortLayer;
      if (sprite.sort !== mesh.sort) sprite.sort = mesh.sort;
      if (sprite.zIndex !== mesh.zIndex) sprite.zIndex = mesh.zIndex;
    };
    const tick = () => {
      try {
        if (done || sprite.destroyed || !sprite.parent || mesh.destroyed) return finish();
        elapsed = Math.max(0, sceneNow() - startedAt);
        while (played < steps.length && starts[played] <= elapsed) {
          const step = steps[played];
          played += 1;
          if (sound && step.sound && MOTION_SFX[step.sound[0]]) playSfx(MOTION_SFX[step.sound[0]], step.sound[1], step.sound[2]);
          if (Number.isFinite(step.impact)) {
            const f = feet();
            const tip = slamTip(f.x, f.y, Math.abs(mesh.height), step.impact);
            slamImpact(tip.x, tip.y, Math.abs(mesh.height), String(data.fx ?? "").trim(), sourceId);
          }
        }
        pose = motionPose(steps, elapsed, from);
        if (pose.done && !hold) return finish();
        follow();
      } catch (e) {
        console.warn(INSTALL_TAG, "Motion frame failed; dropping the effect.", e);
        finish();
      }
    };
    motions.set(tokenId, entry);
    tick();
    ticker.add(tick);
    Client.addCleanup(sourceId, `token.motion.${tokenId}`, finish);
  }

  Client.register(KIND_MOTION, (data, info) => {
    for (const id of data.tokenIds ?? []) playMotion(id, data, info.sourceId);
  });

  // The Motion menu's key for a row, and the row fields for a key.
  function motionKeyOf(row) {
    const motion = motionOf(row);
    if (motion === "slam") return { wind: "slamWind", strike: "slamStrike", full: "slamFull" }[pickSlam(row.slam)];
    return motion ?? "none";
  }
  function motionFields(key) {
    return { trip: key === "trip", jolt: key === "jolt", slam: SLAMS[key] ?? "" };
  }

  // What a row's motion plays, to warm up when the event starts.
  function motionMedia(row) {
    if (pick(VISIBILITY, row?.visibility) === "jump") return [];
    const motion = motionOf(row);
    if (motion === "trip" || motion === "jolt") {
      if (row?.motionSound === false) return [];
      return motion === "trip" ? [MOTION_SFX.move, MOTION_SFX.thud, MOTION_SFX.jump] : [MOTION_SFX.thud];
    }
    if (motion === "slam" && pickSlam(row?.slam) !== "wind") {
      const fx = String(row?.slamFx ?? "").trim();
      return [...new Set(dustPuffs(0, 0, 1, true).map(p => p.src)), ...(fx ? [fx] : [])];
    }
    return [];
  }

  // What the GM sends for a row's motion, or null. ids: the tokens that move.
  // A jolt's side is picked here, so every client rocks the same way.
  function motionMessage(row, ids, random = Math.random) {
    const motion = motionOf(row);
    if (!motion || !ids?.length) return null;
    const out = { motion, tokenIds: [...ids], sound: row?.motionSound !== false };
    if (motion === "trip") out.downMs = downMsOf(row?.downMs);
    if (motion === "jolt") {
      out.strength = strengthOf(row?.strength);
      out.sides = Object.fromEntries(ids.map(id => [id, random() < 0.5 ? -1 : 1]));
    }
    if (motion === "slam") {
      out.slam = pickSlam(row?.slam);
      out.strength = strengthOf(row?.strength);
      out.fx = String(row?.slamFx ?? "").trim();
    }
    return out;
  }

  EventRegistry.register({
    type: "setToken",
    label: "Set Token",
    category: "Token",
    defaultData: {
      type: "setToken", name: "", visibility: "show", tint: "keep", color: DEFAULT_COLOR, direction: "up", smoke: false, wait: true,
      fadeMs: 0, risePx: 0, crouch: false, tintFadeMs: 0,
      picture: "keep", pictureSrc: "",
      trip: false, downMs: 1000, jolt: false, slam: "", strength: 1, slamFx: "", motionSound: true
    },
    mediaOf: (row) => [
      ...motionMedia(row),
      ...(row?.visibility === "jump" && row?.smoke === true
        ? namesIn(row?.name).flatMap(() => [SMOKE.plume.src, SMOKE.kick.src])
        : []),
      // Warm a still picture up; a clip is left to Foundry (the shared pool's copies would go unused).
      ...(pick(PICTURE, row?.picture) === "set" && !/\.(webm|mp4|m4v|ogv)(\?.*)?$/i.test(String(row?.pictureSrc ?? "").trim())
        ? [String(row?.pictureSrc ?? "").trim()].filter(Boolean)
        : [])
    ],
    summary: (row) => {
      const parts = [String(row?.name ?? "").trim() || "(no token)"];
      const visibility = pick(VISIBILITY, row?.visibility);
      if (visibility !== "keep") parts.push(visibility === "jump" ? "jump away" : visibility);
      if (visibility === "show" && fadeMsOf(row?.fadeMs) > 0) {
        parts.push(`fade in ${fadeMsOf(row.fadeMs)} ms${risePxOf(row?.risePx) ? ` rising ${risePxOf(row.risePx)} px` : ""}${row?.crouch === true ? " into a crouch" : ""}`);
      }
      if (pick(TINT, row?.tint) !== "keep") {
        parts.push(row.tint === "set" ? `tint ${validColor(row.color)}` : "no tint");
        if (visibility !== "jump" && fadeMsOf(row?.tintFadeMs) > 0) parts.push(`tint fade ${fadeMsOf(row.tintFadeMs)} ms`);
      }
      const picture = pick(PICTURE, row?.picture);
      if (picture === "set") parts.push(`picture ${String(row?.pictureSrc ?? "").trim().split("/").pop() || "(no file)"}`);
      if (picture === "restore") parts.push("picture restored");
      const motion = visibility === "jump" ? null : motionOf(row);
      if (motion === "trip") parts.push(`trips, down ${downMsOf(row.downMs)} ms`);
      if (motion === "jolt") parts.push(`jolts${strengthOf(row.strength) !== 1 ? ` x${strengthOf(row.strength)}` : ""}`);
      if (motion === "slam") parts.push({ wind: "slam: winds up and holds", strike: "slam: strikes", full: "slam: winds up and strikes" }[pickSlam(row.slam)]);
      return parts.join(", ");
    },
    execute: async (row, context) => {
      const scene = game.scenes?.get(context?.sceneId) ?? canvas?.scene ?? null;
      const names = namesIn(row?.name);
      const found = [...new Set(names.flatMap(n => tokensNamed(scene, n)))];
      const missing = names.filter(n => !tokensNamed(scene, n).length).map(n => nameWithVars(n));
      if (missing.length) {
        console.warn(INSTALL_TAG, "Set Token: no token by that name on this scene.", missing);
        ui.notifications?.warn?.(`Event: no token named ${missing.join(", ")} on this scene. That part was skipped.`);
      }
      if (!found.length) return { ok: false, type: "setToken", reason: "notFound" };

      const change = {};
      const visibility = pick(VISIBILITY, row?.visibility);
      if (visibility === "show" || visibility === "hide") change.hidden = visibility === "hide";
      const tint = pick(TINT, row?.tint);
      if (tint !== "keep") change["texture.tint"] = tint === "set" ? validColor(row?.color) : NO_TINT;

      // The picture is each token's own (its own original to keep), and goes in
      // with the instant part.
      const picture = pick(PICTURE, row?.picture);
      if (picture === "set" && !String(row?.pictureSrc ?? "").trim()) {
        ui.notifications?.warn?.("Event: Set Token's Change picture has no file. That part was skipped.");
      }
      const posing = new Map(found.map(t => [t.id, poseUpdate(t, picture, row?.pictureSrc)]));
      const anyPose = [...posing.values()].some(p => Object.keys(p).length);
      const withPose = (t, fields) => ({ _id: t.id, ...fields, ...posing.get(t.id) });

      if (visibility === "jump") {
        // Only tokens that can be seen jump; the copy needs a drawn sprite.
        Client.run(context?.tileId, KIND_JUMP, {
          tokenIds: found.filter(t => !t.hidden).map(t => t.id),
          direction: pickDirection(row?.direction),
          smoke: row?.smoke === true
        });
        await scene.updateEmbeddedDocuments("Token", found.map(t => withPose(t, { hidden: true, ...change })));
        if (row?.wait !== false) await window.oni.EventSystem.Flow?.wait?.(context?.tileId, JUMP_TOTAL_MS);
        return { ok: true, type: "setToken", changed: found.length };
      }

      // Trip, Jolt or Slam: every client moves a copy of the picture while the
      // rest of the row goes on; "wait for it" waits for its end (a slam wind-up:
      // until it leans back). Only tokens that can be seen move.
      const message = motionMessage(row, found.filter(t => !t.hidden).map(t => t.id));
      const motionStart = Date.now();
      const motionWaitMs = message && row?.wait !== false ? motionMs(message) : 0;
      if (message) Client.run(context?.tileId, KIND_MOTION, message);
      const settle = async (result) => {
        const left = motionWaitMs - (Date.now() - motionStart);
        if (left > 0 && (await motionWait(context?.tileId, left)) === false) {
          return { ok: false, type: "setToken", reason: "ended" };
        }
        return result;
      };

      if (!Object.keys(change).length && !anyPose) return settle({ ok: true, type: "setToken", changed: message ? found.length : 0 });

      // Fades: every client plays them, then the GM writes what they faded to.
      // An instant part is written first, so a Show and a tint fade together
      // shows the token and then blends its tint.
      const fadeMs = visibility === "show" ? fadeMsOf(row?.fadeMs) : 0;
      const tintMs = tint !== "keep" ? fadeMsOf(row?.tintFadeMs) : 0;
      const later = {};
      if (fadeMs > 0) { later.hidden = false; delete change.hidden; }
      if (tintMs > 0) {
        later["texture.tint"] = change["texture.tint"];
        delete change["texture.tint"];
        // Hiding after a tint fade: hide at its end, not before it.
        if (visibility === "hide") { later.hidden = true; delete change.hidden; }
      }

      if (Object.keys(change).length || anyPose) {
        await scene.updateEmbeddedDocuments("Token", found.map(t => withPose(t, change)));
      }
      if (!Object.keys(later).length) return settle({ ok: true, type: "setToken", changed: found.length });

      const fading = found.filter(t => t.hidden).map(t => t.id);
      if (fadeMs > 0 && fading.length) {
        Client.run(context?.tileId, KIND_SHOW, { tokenIds: fading, fadeMs, risePx: risePxOf(row?.risePx), crouch: row?.crouch === true });
      }
      if (tintMs > 0) {
        Client.run(context?.tileId, KIND_TINT, { tokenIds: found.map(t => t.id), to: colorNumber(later["texture.tint"]), ms: tintMs });
      }
      const go = await window.oni.EventSystem.Flow?.wait?.(context?.tileId, Math.max(fading.length ? fadeMs : 0, tintMs));
      if (go === false) return { ok: false, type: "setToken", reason: "ended" };

      await scene.updateEmbeddedDocuments("Token", found.map(t => ({ _id: t.id, ...later })));
      return settle({ ok: true, type: "setToken", changed: found.length });
    },
    buildFields: (row, kit) => {
      const tint = pick(TINT, row.tint);
      const body = kit.fields(
        kit.field(
          "Token names",
          `<input type="text" class="oni-event-row-token-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Names of tokens on this scene, separated by commas" />`,
          "All of them change at the same moment. Matches a token's name or its actor's. Hidden tokens can be named here. A name with no token is skipped with a warning to the GM. A name can come from a variable when the row runs: {var:Dodge 1}."
        ),
        kit.field(
          "Visibility",
          `<select class="oni-event-row-token-visibility">${kit.options(VISIBILITY, pick(VISIBILITY, row.visibility))}</select>`,
          "Stays after the event ends. Leave tokens how the next visitor should find them."
        ),
        `<div class="oni-event-row-token-jump-wrap">${kit.field(
          "Jump",
          `<select class="oni-event-row-token-direction">${kit.options(DIRECTIONS, pickDirection(row.direction))}</select>
           <label><input type="checkbox" class="oni-event-row-token-smoke" ${row.smoke === true ? "checked" : ""} /> take-off smoke</label>`,
          "For several directions, use one row each with wait off, so they go together. The smoke sits in front of tokens and behind any tile at elevation 1."
        )}</div>`,
        `<div class="oni-event-row-token-motion-wrap">${kit.field(
          "Motion",
          `<select class="oni-event-row-token-motion">${kit.options(MOTIONS, motionKeyOf(row))}</select>`,
          "The picture moves for a moment; the token stays where it is. Trip: tips onto its back with a thud, stays down, springs back up. Jolt: bumps up and rocks back, for a hit or a bump in the road. Slam: rears back and crashes forward onto the ground in front (the way it faces), with dust, a white flash and the clip below where the tip lands. Wind up holds the lean until a Slam strike row on the same token."
        )}</div>`,
        `<div class="oni-event-row-token-down-wrap">${kit.field(
          "Down for (ms)",
          kit.numberInput("oni-event-row-token-down", downMsOf(row.downMs ?? 1000), { min: 0, max: MAX_DOWN_MS, step: 50 }),
          "How long it lies on its back. The whole trip takes this plus 0.85 s."
        )}</div>`,
        `<div class="oni-event-row-token-strength-wrap">${kit.field(
          "Strength",
          kit.numberInput("oni-event-row-token-strength", strengthOf(row.strength), { min: 0.1, max: 3, step: 0.1 }),
          "1 = as designed. A jolt bumps and rocks that much more; a slam leans back that much further (the strike always lands in front)."
        )}</div>`,
        `<div class="oni-event-row-token-slam-wrap">${kit.field(
          "Impact clip",
          kit.fileInput("oni-event-row-token-slam-fx", row.slamFx ?? "", "imagevideo", "Optional: path or URL (webm...)"),
          "Played once where the tip lands, in front of tokens, at its own size. Sounds go in Play Sound rows."
        )}</div>`,
        `<div class="oni-event-row-token-sound-wrap">${kit.field(
          "Sounds",
          `<label><input type="checkbox" class="oni-event-row-token-motion-sound" ${row.motionSound !== false ? "checked" : ""} /> play the motion's own sounds</label>`,
          "Trip: a scuffle, a thud and a hop up. Jolt: a knock."
        )}</div>`,
        `<div class="oni-event-row-token-wait-wrap">${kit.field(
          "Wait",
          `<label><input type="checkbox" class="oni-event-row-token-wait" ${row.wait !== false ? "checked" : ""} /> wait for it</label>`,
          "On: the next row starts when the jump or motion has ended (a slam wind-up: once it leans back). Off: the next row starts with it."
        )}</div>`,
        `<div class="oni-event-row-token-show-wrap">${kit.field(
          "Fade in (ms)",
          `${kit.numberInput("oni-event-row-token-fade", fadeMsOf(row.fadeMs), { min: 0, max: MAX_FADE_MS, step: 10 })}
           rising ${kit.numberInput("oni-event-row-token-rise", risePxOf(row.risePx), { min: 0, max: 2000, step: 5 })} px
           <label><input type="checkbox" class="oni-event-row-token-crouch" ${row.crouch === true ? "checked" : ""} /> into a crouch</label>`,
          "0 = shown at once. Otherwise it fades in while it rises into place from that far below, then the row goes on. Into a crouch: it ends squashed, ready for a Jump To that leaps out next (1.5 s, then it stands up)."
        )}</div>`,
        kit.field(
          "Tint",
          `<select class="oni-event-row-token-tint">${kit.options(TINT, tint)}</select>`,
          "A near-black tint makes a silhouette against a bright background."
        ),
        `<div class="oni-event-row-token-color-wrap">${kit.field(
          "Colour",
          `<input type="color" class="oni-event-row-token-color" value="${validColor(row.color)}" />`
        )}</div>`,
        `<div class="oni-event-row-token-tint-fade-wrap">${kit.field(
          "Tint fade (ms)",
          kit.numberInput("oni-event-row-token-tint-fade", fadeMsOf(row.tintFadeMs), { min: 0, max: MAX_FADE_MS, step: 10 }),
          "0 = at once. Otherwise the tint blends over this time, then the row goes on: a silhouette cleared over 1200 ms. Not with Jump away."
        )}</div>`,
        kit.field(
          "Picture",
          `<select class="oni-event-row-token-picture">${kit.options(PICTURE, pick(PICTURE, row.picture))}</select>`,
          "Stays after the event, and after a reload, until a Restore picture row puts the token's own image back (a second change keeps the first image to go back to). While changed, the token keeps the side it faces and does not walk, turn or wear direction art."
        ),
        `<div class="oni-event-row-token-picture-wrap">${kit.field(
          "Picture file",
          kit.fileInput("oni-event-row-token-picture-src", row.pictureSrc ?? "", "imagevideo", "Path or URL (png, webm...)"),
          "Shown in the token's box, as its own image would be. Drawn facing left, like the token's art."
        )}</div>`
      );

      const tintEl = body.querySelector(".oni-event-row-token-tint");
      const visibilityEl = body.querySelector(".oni-event-row-token-visibility");
      const pictureEl = body.querySelector(".oni-event-row-token-picture");
      const motionEl = body.querySelector(".oni-event-row-token-motion");
      const sync = () => {
        const jump = visibilityEl.value === "jump";
        const motion = jump ? "none" : motionEl.value;
        body.querySelector(".oni-event-row-token-motion-wrap").hidden = jump;
        body.querySelector(".oni-event-row-token-down-wrap").hidden = motion !== "trip";
        body.querySelector(".oni-event-row-token-strength-wrap").hidden = motion !== "jolt" && !SLAMS[motion];
        body.querySelector(".oni-event-row-token-slam-wrap").hidden = motion !== "slamStrike" && motion !== "slamFull";
        body.querySelector(".oni-event-row-token-sound-wrap").hidden = motion !== "trip" && motion !== "jolt";
        body.querySelector(".oni-event-row-token-wait-wrap").hidden = !jump && motion === "none";
        body.querySelector(".oni-event-row-token-picture-wrap").hidden = pictureEl.value !== "set";
        body.querySelector(".oni-event-row-token-color-wrap").hidden = tintEl.value !== "set";
        body.querySelector(".oni-event-row-token-tint-fade-wrap").hidden = tintEl.value === "keep" || visibilityEl.value === "jump";
        body.querySelector(".oni-event-row-token-jump-wrap").hidden = visibilityEl.value !== "jump";
        body.querySelector(".oni-event-row-token-show-wrap").hidden = visibilityEl.value !== "show";
      };
      tintEl.addEventListener("change", sync);
      visibilityEl.addEventListener("change", sync);
      pictureEl.addEventListener("change", sync);
      motionEl.addEventListener("change", sync);
      sync();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      ...motionFields(kit.readText(rowEl, ".oni-event-row-token-motion", "none")),
      downMs: downMsOf(kit.readNumber(rowEl, ".oni-event-row-token-down", 1000)),
      strength: strengthOf(kit.readNumber(rowEl, ".oni-event-row-token-strength", 1)),
      slamFx: kit.readText(rowEl, ".oni-event-row-token-slam-fx", "").trim(),
      motionSound: !!kit.own(rowEl, ".oni-event-row-token-motion-sound")?.checked,
      picture: pick(PICTURE, kit.readText(rowEl, ".oni-event-row-token-picture", "keep")),
      pictureSrc: kit.readText(rowEl, ".oni-event-row-token-picture-src", "").trim(),
      name: kit.readText(rowEl, ".oni-event-row-token-name", "").trim(),
      visibility: pick(VISIBILITY, kit.readText(rowEl, ".oni-event-row-token-visibility", "keep")),
      tint: pick(TINT, kit.readText(rowEl, ".oni-event-row-token-tint", "keep")),
      color: validColor(kit.readText(rowEl, ".oni-event-row-token-color", DEFAULT_COLOR)),
      direction: pickDirection(kit.readText(rowEl, ".oni-event-row-token-direction", "up")),
      smoke: !!kit.own(rowEl, ".oni-event-row-token-smoke")?.checked,
      wait: !!kit.own(rowEl, ".oni-event-row-token-wait")?.checked,
      fadeMs: fadeMsOf(kit.readNumber(rowEl, ".oni-event-row-token-fade", 0)),
      risePx: risePxOf(kit.readNumber(rowEl, ".oni-event-row-token-rise", 0)),
      crouch: !!kit.own(rowEl, ".oni-event-row-token-crouch")?.checked,
      tintFadeMs: fadeMsOf(kit.readNumber(rowEl, ".oni-event-row-token-tint-fade", 0))
    })
  });

  // ------------------------------------------------------------
  // Set Facing
  // ------------------------------------------------------------
  // Turns a token on every client through the facing system, which holds the
  // fallbacks: a direction the character has no art for shows the nearest one that
  // exists, and a character with no direction art keeps its image and mirrors.
  const KIND_FACING = "token.facing";

  const FACING_TARGETS = [
    ["party", "The party"],
    ["source", "This event's token"],
    ["token", "A named token"]
  ];
  // Set Facing only: while the party is spread, "The party" is the hidden party token; this is every member on screen.
  const FACING_WHO = [FACING_TARGETS[0], ["members", "Everybody in the party"], ...FACING_TARGETS.slice(1)];
  const FACINGS = [
    ["up", "Up (back to the screen)"],
    ["upRight", "Up and right"],
    ["right", "Right"],
    ["downRight", "Down and right"],
    ["down", "Down (facing the screen)"],
    ["downLeft", "Down and left"],
    ["left", "Left"],
    ["upLeft", "Up and left"],
    ["towardParty", "Toward the party"],
    ["towardToken", "Toward a named token"]
  ];
  const pickFacing = (value) => (FACINGS.some(([key]) => key === value) ? value : "up");
  const pickFacingTarget = (value) => (FACING_TARGETS.some(([key]) => key === value) ? value : "party");
  const pickFacingWho = (value) => (FACING_WHO.some(([key]) => key === value) ? value : "party");
  const facingApi = () => globalThis.__ONI_SPRITE_FACING_RUNTIME__ ?? null;

  // Toward a point: the eight slices, 0 = right, clockwise on screen (y down).
  const TOWARD_SLICES = ["right", "downRight", "down", "downLeft", "left", "upLeft", "up", "upRight"];
  // Straight up or down keeps the side a token had, so a single picture would
  // not turn at all: past this far to one side, it mirrors that way too.
  const TOWARD_SIDE_PX = 24;

  /** The named direction from a token toward a point dx, dy away, and a side for up or down; null when on top of it. */
  function towardFacing(dx, dy) {
    if (Math.hypot(dx, dy) < 1e-6) return null;
    const direction = TOWARD_SLICES[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
    const upright = direction === "up" || direction === "down";
    const side = upright && Math.abs(dx) > TOWARD_SIDE_PX ? (dx > 0 ? "right" : "left") : null;
    return { direction, side };
  }

  function docCenter(doc) {
    const grid = doc.parent?.grid?.size ?? 100;
    return { x: doc.x + (doc.width * grid) / 2, y: doc.y + (doc.height * grid) / 2 };
  }

  function facingDocs(row, scene, context) {
    const target = pickFacingWho(row?.target);
    if (target === "party" || target === "members") {
      const doc = scene?.tokens?.get(context?.tokenId);
      const copies = target === "members" ? spreadCopies(scene).filter(t => t.getFlag(MODULE_ID, SPREAD_FLAG).party === context?.tokenId) : [];
      return copies.length ? copies : doc ? [doc] : [];
    }
    if (target === "source") {
      return context?.sourceDoc?.documentName === "Token" ? [context.sourceDoc] : [];
    }
    return namesIn(row?.name).flatMap(n => tokensNamed(scene, n));
  }

  // data.turns: [{ tokenId, direction, side }], one per token (a toward row turns
  // each its own way); data.tokenIds + data.direction: all the same way.
  Client.register(KIND_FACING, (data) => {
    const turns = data.turns ?? (data.tokenIds ?? []).map(tokenId => ({ tokenId, direction: data.direction }));
    for (const turn of turns) {
      const token = canvas?.tokens?.get(turn.tokenId);
      if (!token) continue;
      const turned = facingApi()?.setDirection?.(token, turn.direction);
      if (turned && turn.side) facingApi()?.setFacing?.(token, turn.side, { instant: true });
    }
  });

  // Who a toward row turns, and what each looks at. Toward a named token: the
  // name field holds the token looked at, so the party or this event's token turn.
  function towardTurns(row, scene, context, direction) {
    const target = pickFacingWho(row?.target);
    let lookAt = null;
    let docs = [];
    if (direction === "towardParty") {
      lookAt = scene?.tokens?.get(context?.tokenId) ?? null;
      docs = facingDocs(row, scene, context);
    } else if (target !== "token") {
      lookAt = tokensNamed(scene, namesIn(row?.name)[0])[0] ?? null;
      docs = facingDocs(row, scene, context);
    }
    if (!lookAt) return [];
    const at = docCenter(lookAt);
    return docs.filter(d => d.id !== lookAt.id).map((doc) => {
      const from = docCenter(doc);
      const way = towardFacing(at.x - from.x, at.y - from.y);
      return way ? { doc, ...way } : null;
    }).filter(Boolean);
  }

  function facingWho(row) {
    const target = pickFacingWho(row?.target);
    if (target === "source") return "this token";
    if (target === "party") return "the party";
    if (target === "members") return "everybody in the party";
    return String(row?.name ?? "").trim() || "(no token)";
  }

  EventRegistry.register({
    type: "setFacing",
    label: "Set Facing",
    category: "Token",
    defaultData: { type: "setFacing", target: "party", name: "", direction: "up" },
    summary: (row) => {
      const direction = pickFacing(row?.direction);
      if (direction === "towardParty") return `${facingWho(row)}: toward the party`;
      if (direction === "towardToken") return `${facingWho(row)}: toward ${namesIn(row?.name)[0] ?? "(no token)"}`;
      return `${facingWho(row)}: ${direction}`;
    },
    execute: async (row, context) => {
      const scene = game.scenes?.get(context?.sceneId) ?? canvas?.scene ?? null;
      const direction = pickFacing(row?.direction);
      const toward = direction === "towardParty" || direction === "towardToken";
      const turns = toward
        ? towardTurns(row, scene, context, direction)
        : facingDocs(row, scene, context).map(doc => ({ doc, direction, side: null }));
      if (!turns.length) {
        console.warn(INSTALL_TAG, "Set Facing: no token to turn (or none to turn toward); passed over.", row);
        return { ok: false, type: "setFacing", reason: "notFound" };
      }

      Client.run(context?.tileId, KIND_FACING, {
        turns: turns.map(t => ({ tokenId: t.doc.id, direction: t.direction, side: t.side }))
      });

      // Saved like the end of a walk, so a reload and a late joiner see it.
      const named = facingApi()?.NAMED_DIRECTIONS ?? {};
      const updates = turns.filter(t => named[t.direction]).map((t) => {
        const update = { _id: t.doc.id, "flags.fabula-ultima-companion.facingDir": named[t.direction].dir };
        const side = named[t.direction].side ?? t.side;
        if (side) update["flags.fabula-ultima-companion.facing"] = side;
        return update;
      });
      if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);

      return { ok: true, type: "setFacing", changed: turns.length };
    },
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "Who",
          `<select class="oni-event-row-facing-target">${kit.options(FACING_WHO, pickFacingWho(row.target))}</select>`
        ),
        `<div class="oni-event-row-facing-name-wrap">${kit.field(
          "Token names",
          `<input type="text" class="oni-event-row-facing-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Names of tokens on this scene, separated by commas" />`
        )}</div>`,
        kit.field(
          "Direction",
          `<select class="oni-event-row-facing-direction">${kit.options(FACINGS, pickFacing(row.direction))}</select>`,
          "Stays after the event. If the character has no art for this direction, the nearest one it has is shown; with no direction art at all, it keeps its image and only mirrors left or right. Toward: worked out when the row runs, from where both stand. Toward a named token is for the party or this event's token: put the token to look at in Token names."
        )
      );

      const targetEl = body.querySelector(".oni-event-row-facing-target");
      const directionEl = body.querySelector(".oni-event-row-facing-direction");
      const sync = () => {
        body.querySelector(".oni-event-row-facing-name-wrap").hidden = targetEl.value !== "token" && directionEl.value !== "towardToken";
      };
      targetEl.addEventListener("change", sync);
      directionEl.addEventListener("change", sync);
      sync();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      target: pickFacingWho(kit.readText(rowEl, ".oni-event-row-facing-target", "party")),
      name: kit.readText(rowEl, ".oni-event-row-facing-name", "").trim(),
      direction: pickFacing(kit.readText(rowEl, ".oni-event-row-facing-direction", "up"))
    })
  });

  // ------------------------------------------------------------
  // Set Token Position
  // ------------------------------------------------------------
  // Places a token at once, with no walk, no footsteps and no turning. Foundry
  // pans a player's camera to a controlled token that lands offscreen, so the
  // move says not to: an event moving the party out of sight keeps its camera.
  const POSITION_MODES = [
    ["token", "On a marker token"],
    ["point", "At a point on the map"]
  ];
  const pickPositionMode = (value) => (POSITION_MODES.some(([key]) => key === value) ? value : "token");

  function positionTarget(row, scene) {
    if (pickPositionMode(row?.mode) === "point") {
      return { x: Logic.toNumber(row?.x, 0), y: Logic.toNumber(row?.y, 0) };
    }
    const mark = tokensNamed(scene, String(row?.mark ?? "").trim())[0];
    if (!mark) return null;
    const grid = scene.grid.size;
    return { x: mark.x + (mark.width * grid) / 2, y: mark.y + (mark.height * grid) / 2 };
  }

  EventRegistry.register({
    type: "setTokenPosition",
    label: "Set Token Position",
    category: "Token",
    defaultData: { type: "setTokenPosition", target: "party", name: "", mode: "token", mark: "", x: 0, y: 0 },
    summary: (row) => {
      const who = pickFacingTarget(row?.target) === "token" ? (String(row?.name ?? "").trim() || "(no token)")
        : (pickFacingTarget(row?.target) === "source" ? "this token" : "the party");
      const where = pickPositionMode(row?.mode) === "point" ? `${row?.x}, ${row?.y}` : (String(row?.mark ?? "").trim() || "(no marker)");
      return `${who} to ${where}`;
    },
    execute: async (row, context) => {
      const scene = game.scenes?.get(context?.sceneId) ?? canvas?.scene ?? null;
      const docs = facingDocs(row, scene, context);
      const at = positionTarget(row, scene);
      if (!docs.length || !at) {
        console.warn(INSTALL_TAG, "Set Token Position: no token or no marker; passed over.", row);
        return { ok: false, type: "setTokenPosition", reason: "notFound" };
      }

      const grid = scene.grid.size;
      await scene.updateEmbeddedDocuments("Token", docs.map(d => ({
        _id: d.id,
        x: at.x - (d.width * grid) / 2,
        y: at.y - (d.height * grid) / 2
      })), { animate: false, pan: false });

      return { ok: true, type: "setTokenPosition", changed: docs.length };
    },
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "Who",
          `<select class="oni-event-row-position-target">${kit.options(FACING_TARGETS, pickFacingTarget(row.target))}</select>`
        ),
        `<div class="oni-event-row-position-name-wrap">${kit.field(
          "Token names",
          `<input type="text" class="oni-event-row-position-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Names of tokens on this scene, separated by commas" />`
        )}</div>`,
        kit.field(
          "Where",
          `<select class="oni-event-row-position-mode">${kit.options(POSITION_MODES, pickPositionMode(row.mode))}</select>`,
          "The token's centre lands there at once. It doesn't move the camera: pan to where they'll be first if the player shouldn't see the jump."
        ),
        `<div class="oni-event-row-position-mark-wrap">${kit.field(
          "Marker token",
          `<input type="text" class="oni-event-row-position-mark" value="${kit.escapeHTML(row.mark ?? "")}" placeholder="Name of a token on this scene; a hidden one works" />`
        )}</div>`,
        `<div class="oni-event-row-position-point-wrap">${kit.field(
          "Point (x, y)",
          `${kit.numberInput("oni-event-row-position-x", Logic.toNumber(row.x, 0))} ${kit.numberInput("oni-event-row-position-y", Logic.toNumber(row.y, 0))}`
        )}</div>`
      );

      const targetEl = body.querySelector(".oni-event-row-position-target");
      const modeEl = body.querySelector(".oni-event-row-position-mode");
      const sync = () => {
        body.querySelector(".oni-event-row-position-name-wrap").hidden = targetEl.value !== "token";
        body.querySelector(".oni-event-row-position-mark-wrap").hidden = modeEl.value !== "token";
        body.querySelector(".oni-event-row-position-point-wrap").hidden = modeEl.value !== "point";
      };
      targetEl.addEventListener("change", sync);
      modeEl.addEventListener("change", sync);
      sync();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      target: pickFacingTarget(kit.readText(rowEl, ".oni-event-row-position-target", "party")),
      name: kit.readText(rowEl, ".oni-event-row-position-name", "").trim(),
      mode: pickPositionMode(kit.readText(rowEl, ".oni-event-row-position-mode", "token")),
      mark: kit.readText(rowEl, ".oni-event-row-position-mark", "").trim(),
      x: kit.readNumber(rowEl, ".oni-event-row-position-x", 0),
      y: kit.readNumber(rowEl, ".oni-event-row-position-y", 0)
    })
  });

  // ------------------------------------------------------------
  // Spread Party
  // ------------------------------------------------------------
  // On a map the party is one token. Spread puts each member out as their own
  // token, side by side across the party token's spot, and fades the party
  // token out; Gather deletes them again and fades the party token back. The
  // member tokens are named after their actors, so later rows (Jump To, Move
  // Token, Run Code) find them by name. Spread clears any left from an event
  // that ended before its Gather. Author a Gather before the event ends, or
  // before a Start Battle, so the map isn't left with copies on it. An event the GM ends halfway gathers
  // them by itself (tidyParty, called by event-executeCore.js).
  const SPREAD_FLAG = "spreadParty";          // on each member copy: { party: party token id, waiting?: true (made, not in yet) }
  const SPREAD_HOME_FLAG = "spreadPartyHome"; // on the party token while spread: { alpha } to restore
  const SPREAD_MODES = [
    ["spread", "Spread out"],
    ["enter", "Come in one by one from a point"],
    ["gather", "Gather back"],
    ["seat", "Sit down on the scene's sit spots"],
    ["hide", "Out of sight (the party token hides)"]
  ];
  const pickSpreadMode = (value) => (SPREAD_MODES.some(([key]) => key === value) ? value : "spread");
  const NAMED_FACINGS = ["up", "upRight", "right", "downRight", "down", "downLeft", "left", "upLeft"];
  const spreadFadeOf = (value) => Math.max(0, Math.min(3000, Logic.toNumber(value, 300)));

  /** Centres for n tokens side by side, `gap` px apart, centred on cx. */
  function spreadSlots(n, cx, cy, gap) {
    return Array.from({ length: n }, (_, i) => ({ x: cx + (i - (n - 1) / 2) * gap, y: cy }));
  }

  const spreadCopies = (scene) => (scene?.tokens?.contents ?? []).filter(t => t.getFlag?.(MODULE_ID, SPREAD_FLAG)?.party);

  // A spread party whose party token is made anew on its scene (a battle's return point or a
  // teleport: the old token is deleted, a fresh visible one made) would show its lead twice
  // (Oni, CS001 port watch 2026-12-24: two Hinas on the bridge after the battle). The new
  // party token takes the spread over: hidden like the old one, the copies point at it.
  Hooks.on("createToken", async (doc, _opts, userId) => {
    try {
      if (userId !== game.user?.id || !game.user?.isGM) return;
      const scene = doc.parent;
      const partyId = window.oni.EventSystem.GameState?.partyActor?.()?.id;
      if (!scene || !partyId || doc.actorId !== partyId) return;
      const copies = spreadCopies(scene).filter(t => !scene.tokens.get(t.getFlag(MODULE_ID, SPREAD_FLAG).party));
      if (!copies.length) return;
      await doc.update({ alpha: 0, [`flags.${MODULE_ID}.${SPREAD_HOME_FLAG}`]: { alpha: Logic.toNumber(doc.alpha, 1) || 1 } }, { animate: false });
      await scene.updateEmbeddedDocuments("Token", copies.map(t => ({ _id: t.id, [`flags.${MODULE_ID}.${SPREAD_FLAG}.party`]: doc.id })), { animate: false });
    } catch (e) { console.warn(INSTALL_TAG, "Spread Party: adopting a new party token threw.", e); }
  });

  async function fadeAlpha(scene, updates, ms) {
    if (!updates.length) return;
    await scene.updateEmbeddedDocuments("Token", updates, ms > 0 ? { animation: { duration: ms } } : { animate: false });
    if (ms > 0) await new Promise(r => setTimeout(r, ms));
  }

  async function gatherParty(scene, party, ms) {
    const copies = spreadCopies(scene);
    await fadeAlpha(scene, copies.map(t => ({ _id: t.id, alpha: 0 })), ms);
    if (copies.length) await scene.deleteEmbeddedDocuments("Token", copies.map(t => t.id));
    const keep = party?.getFlag?.(MODULE_ID, SPREAD_HOME_FLAG);
    if (party && keep) {
      await fadeAlpha(scene, [{ _id: party.id, alpha: Logic.toNumber(keep.alpha, 1) }], ms);
      await party.unsetFlag(MODULE_ID, SPREAD_HOME_FLAG);
    }
    return copies.length;
  }

  // An event that stops halfway (the GM's End, "Keep changes" after a reload): no copies left on the map and one
  // visible party token, standing where the event last had it. Nothing to do: nothing is written.
  async function tidyParty(scene) {
    if (!scene || !game.user?.isGM) return 0;
    const copies = spreadCopies(scene);
    const homed = (t) => t.getFlag?.(MODULE_ID, SPREAD_HOME_FLAG) !== undefined;
    const party = scene.tokens?.get(copies[0]?.getFlag?.(MODULE_ID, SPREAD_FLAG)?.party) ?? (scene.tokens?.contents ?? []).find(homed) ?? null;
    if (!copies.length && !(party && homed(party))) return 0;
    await gatherParty(scene, party, 0);
    return copies.length || 1;
  }

  // Gather back with a walk (the mockup's r12, PS1 Final Fantasy style): the
  // others walk into Member 1, each 90 ms after the last, and fade out as they
  // arrive; then the party token takes Member 1's place (put there and shown in
  // the same update as Member 1's copy goes, so nothing blinks) and faces down.
  const GATHER = { staggerMs: 90, sideOffsetPx: 6, dropPx: 2, minSpeed: 40, settleMs: 60 };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  /** Where a member walking in from `from` stops: beside Member 1 (`lead`), on the side it comes from. Plain, for the tests. */
  function gatherSpot(lead, from) {
    return { x: lead.x + (from.x < lead.x ? -GATHER.sideOffsetPx : GATHER.sideOffsetPx), y: lead.y + GATHER.dropPx };
  }

  async function gatherWalk(scene, party, row, sourceId) {
    const ms = spreadFadeOf(row?.fadeMs);
    const speed = Math.max(GATHER.minSpeed, spreadWalkOf(row?.walkSpeed));
    const copies = spreadCopies(scene);
    const leadId = window.oni.EventSystem.GameState?.partyMembers?.()?.[0]?.id;
    const lead = copies.find(t => leadId && t.actorId === leadId) ?? copies[0];
    if (!lead) return gatherParty(scene, party, ms);

    const grid = scene.grid.size;
    const centre = (d) => ({ x: d.x + (d.width * grid) / 2, y: d.y + (d.height * grid) / 2 });
    const at = centre(lead);
    const walkers = copies.filter(t => t !== lead && !t.hidden && Logic.toNumber(t.alpha, 1) > 0);
    await Promise.all(walkers.map(async (doc, i) => {
      if (i) await sleep(i * GATHER.staggerMs);
      const from = centre(doc);
      const to = gatherSpot(at, from);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      if (dist >= 1) {
        const duration = Math.max(1, Math.round(dist / speed * 1000));
        await doc.update({ x: Math.round(to.x - (doc.width * grid) / 2), y: Math.round(to.y - (doc.height * grid) / 2) },
          { animate: true, animation: { duration }, dungeonPathing: true, teleporter: true, oniEventMove: true, pan: false });
        await sleep(duration + GATHER.settleMs);
      }
      await fadeAlpha(scene, [{ _id: doc.id, alpha: 0 }], ms);
    }));

    if (party) {
      const keep = party.getFlag?.(MODULE_ID, SPREAD_HOME_FLAG);
      await scene.updateEmbeddedDocuments("Token", [
        {
          _id: party.id,
          x: Math.round(at.x - (party.width * grid) / 2),
          y: Math.round(at.y - (party.height * grid) / 2),
          alpha: keep ? Logic.toNumber(keep.alpha, 1) : (Logic.toNumber(party.alpha, 1) || 1)
        },
        { _id: lead.id, alpha: 0 }
      ], { animate: false, pan: false });
      if (keep) await party.unsetFlag(MODULE_ID, SPREAD_HOME_FLAG);
    }
    await scene.deleteEmbeddedDocuments("Token", copies.map(t => t.id));
    if (party) await faceAll(scene, [party], "down", sourceId);
    return copies.length;
  }

  // Come in one by one: how long after the last member the next one comes in, and the slowest walk.
  const ENTER = { staggerMs: 650, minSpeed: 40 };
  const staggerOf = (value) => Math.max(0, Math.min(5000, Logic.toNumber(value, ENTER.staggerMs)));
  const spreadWalkOf = (value) => Math.max(0, Math.min(600, Logic.toNumber(value, 0)));
  const NO_HUD = () => CONST.TOKEN_DISPLAY_MODES?.NONE ?? 0;

  // Turn tokens on every client (they become walkers there, so a walk plays
  // their walk art), then save the direction like Set Facing does.
  async function faceAll(scene, docs, direction, sourceId) {
    if (!docs.length) return;
    Client.run(sourceId, KIND_FACING, { turns: docs.map(d => ({ tokenId: d.id, direction, side: null })) });
    const named = facingApi()?.NAMED_DIRECTIONS?.[direction];
    if (!named) return;
    await scene.updateEmbeddedDocuments("Token", docs.map(d => {
      const u = { _id: d.id, [`flags.${MODULE_ID}.facingDir`]: named.dir };
      if (named.side) u[`flags.${MODULE_ID}.facing`] = named.side;
      return u;
    }));
  }

  // Seat mode (CS001: the rookies on the carriage bench): the scene's sit spots (pose spot tiles,
  // pose "sit", not hidden, place set), left to right then top to bottom. Member N takes spot N.
  function sitSpotsOf(scene) {
    const spots = window.oni.PoseSpots;
    if (!spots?.spotOf) return [];
    const out = [];
    for (const doc of scene?.tiles ?? []) {
      if (doc.hidden) continue;
      const spot = spots.spotOf(doc);
      if (spot?.pose === "sit" && spot.place) out.push({ doc, spot });
    }
    return out.sort((a, b) => (a.spot.place.x - b.spot.place.x) || (a.spot.place.y - b.spot.place.y));
  }

  async function spreadParty(scene, party, row, sourceId, opts = {}) {
    const ms = spreadFadeOf(row?.fadeMs);
    const seats = opts.seat ? sitSpotsOf(scene) : [];
    const speed = opts.seat ? 0 : opts.enter ? Math.max(ENTER.minSpeed, spreadWalkOf(row?.walkSpeed)) : spreadWalkOf(row?.walkSpeed);
    const direction = NAMED_FACINGS.includes(row?.facing) ? row.facing : "up";
    // Out of sight (mode "hide", e.g. the party still inside a carriage): the members come out
    // without the party sprite showing first; its home alpha stays the one kept when it hid.
    const waiting = spreadCopies(scene).filter(t => t.getFlag(MODULE_ID, SPREAD_FLAG).waiting);
    const outOfSight = spreadCopies(scene).length === waiting.length && !!party.getFlag?.(MODULE_ID, SPREAD_HOME_FLAG);
    if (!outOfSight) await gatherParty(scene, party, 0);
    const members = window.oni.EventSystem.GameState?.partyMembers?.() ?? [];
    if (!members.length) return 0;
    const grid = scene.grid.size;
    const cx = party.x + (party.width * grid) / 2;
    const cy = party.y + (party.height * grid) / 2;
    const gap = Math.max(16, Logic.toNumber(row?.gapPx, grid));
    const slots = spreadSlots(members.length, cx, cy, gap)
      .map((slot, i) => (seats[i] ? { x: seats[i].spot.place.x, y: seats[i].spot.place.y } : slot));
    const walk = speed > 0;
    // Already made behind a fade ("Out of sight" with "ready to come in")? Then those come in. Else they are made now.
    const ready = opts.enter && outOfSight ? members.map(m => waiting.find(t => t.actorId === m.id)).filter(Boolean) : [];
    const useReady = ready.length === members.length;
    if (outOfSight && waiting.length && !useReady) await scene.deleteEmbeddedDocuments("Token", waiting.map(t => t.id));
    const door = opts.enter || opts.prepare ? { x: Logic.toNumber(row?.fromX, cx), y: Logic.toNumber(row?.fromY, cy) } : null;
    // Copies that come in later are made below the map: a token's picture can show for a frame before its alpha counts.
    const outside = { x: cx, y: Logic.toNumber(scene.dimensions?.sceneY, 0) + Logic.toNumber(scene.dimensions?.sceneHeight, Logic.toNumber(scene.height, 0)) + grid * 4 };
    const data = [];
    for (let i = 0; i < members.length && !useReady; i += 1) {
      const actor = members[i];
      const t = (await actor.getTokenDocument({ hidden: false })).toObject();
      // Same size on the map as the party sprite they step out of (user 12-12: the members came out
      // bigger than the party token). Each copy keeps its own facing (the sign of its scale).
      t.width = party.width; t.height = party.height;
      const psx = Math.abs(Number(party.texture?.scaleX ?? 1)) || 1, psy = Math.abs(Number(party.texture?.scaleY ?? 1)) || 1;
      t.texture = { ...(t.texture ?? {}), scaleX: Math.sign(Number(t.texture?.scaleX ?? 1) || 1) * psx, scaleY: Math.sign(Number(t.texture?.scaleY ?? 1) || 1) * psy };
      // Walking out: every copy starts on the party sprite. Fading in: at its place.
      const at = door ? outside : (walk ? { x: cx, y: cy } : slots[i]);
      t.x = Math.round(at.x - (t.width * grid) / 2);
      t.y = Math.round(at.y - (t.height * grid) / 2);
      t.alpha = walk && !door ? 1 : 0;
      t.name = actor.name;
      // No name plate, bars or other token HUD on a map: they are sprites in a scene.
      t.displayName = NO_HUD();
      t.displayBars = NO_HUD();
      // Bar Brawl ignores displayBars: it draws each bar from its own visibility (user 12-12: Zarg's
      // shield bar showed under him in the Gate cutscene). 0 = Bar Brawl's NONE, for GM, owner and others.
      const bars = t.flags?.barbrawl?.resourceBars;
      if (bars && typeof bars === "object") {
        for (const b of Object.values(bars)) {
          if (!b || typeof b !== "object") continue;
          delete b.visibility;
          b.gmVisibility = 0; b.ownerVisibility = 0; b.otherVisibility = 0;
        }
      }
      t.flags = foundry.utils.mergeObject(t.flags ?? {}, { [MODULE_ID]: { [SPREAD_FLAG]: { party: party.id, ...(door ? { waiting: true } : {}) } } });
      data.push(t);
    }
    // An instant swap hides the party sprite at once, in the same update that keeps its alpha: making the
    // copies takes a round trip or two, and the party sprite stood there meanwhile (Oni, port watch 3:
    // a standing Hina showed for half a second before the seated rookies in CS001).
    if (!outOfSight && (door || (!walk && ms <= 0))) {
      await party.update({ alpha: 0, [`flags.${MODULE_ID}.${SPREAD_HOME_FLAG}`]: { alpha: party.alpha ?? 1 } }, { animate: false });
    } else if (!outOfSight) await party.setFlag(MODULE_ID, SPREAD_HOME_FLAG, { alpha: party.alpha ?? 1 });
    const made = useReady ? ready : await scene.createEmbeddedDocuments("Token", data);
    if (opts.prepare) return made.length;
    // Seated: each copy wears its spot's pose (sprite-facing-runtime draws sprite_sit), as if it had taken the seat.
    const seated = [];
    made.forEach((doc, i) => { if (seats[i]) seated.push({ _id: doc.id, ...window.oni.PoseSpots.poseUpdate(doc, seats[i].doc, seats[i].spot) }); });
    if (seated.length) await scene.updateEmbeddedDocuments("Token", seated, { animate: false });
    if (!walk) {
      await Promise.all([
        fadeAlpha(scene, [{ _id: party.id, alpha: 0 }], ms),
        fadeAlpha(scene, made.map(t => ({ _id: t.id, alpha: 1 })), ms)
      ]);
      if (!seated.length) await faceAll(scene, made, direction, sourceId);
      return made.length;
    }
    if (door) {
      // One by one through a door: each member shows there and walks to their place, the next one a moment later.
      // Stopped halfway (the GM's End): nobody else starts; tidyParty gathers whoever is out.
      const flow = window.oni.EventSystem.Flow;
      const pass = async (time) => (flow?.wait ? flow.wait(sourceId, time) : (await sleep(time), true));
      if (!useReady) await sleep(350);                       // every client has drawn the copies
      await scene.updateEmbeddedDocuments("Token", made.map(d => ({ _id: d.id, x: Math.round(door.x - (d.width * grid) / 2), y: Math.round(door.y - (d.height * grid) / 2),
        [`flags.${MODULE_ID}.${SPREAD_FLAG}.waiting`]: false })), { animate: false, pan: false });
      await faceAll(scene, made, direction, sourceId);
      const walks = [];
      for (let i = 0; i < made.length; i += 1) {
        if (flow?.isAborted?.(sourceId)) break;
        const doc = made[i], from = performance.now();
        await fadeAlpha(scene, [{ _id: doc.id, alpha: 1 }], ms);
        if (flow?.isAborted?.(sourceId)) break;
        const to = slots[i];
        const duration = Math.max(200, Math.round(Math.hypot(to.x - door.x, to.y - door.y) / speed * 1000));
        await doc.update({ x: Math.round(to.x - (doc.width * grid) / 2), y: Math.round(to.y - (doc.height * grid) / 2) },
          { animate: true, animation: { duration }, dungeonPathing: true, teleporter: true, oniEventMove: true, pan: false });
        walks.push(pass(duration + 60).then(async (on) => { if (on !== false) await faceAll(scene, [doc], direction, sourceId); }));
        // The next one a moment after this one showed, however long the writes took: never two on one spot.
        if (i < made.length - 1 && (await pass(Math.max(0, staggerOf(row?.staggerMs) - (performance.now() - from)))) === false) break;
      }
      await Promise.all(walks);
      return made.length;
    }
    // JRPG step-out: the party sprite becomes the members, who walk slowly to their places.
    await fadeAlpha(scene, [{ _id: party.id, alpha: 0 }], 0);
    await new Promise(r => setTimeout(r, 350));            // every client has drawn the copies
    await faceAll(scene, made, direction, sourceId);
    let longest = 0;
    await Promise.all(made.map(async (doc, i) => {
      const to = slots[i];
      const w = doc.width * grid, h = doc.height * grid;
      const dist = Math.hypot(to.x - cx, to.y - cy);
      if (dist < 2) return;
      const duration = Math.max(200, Math.round(dist / speed * 1000));
      longest = Math.max(longest, duration);
      await doc.update({ x: Math.round(to.x - w / 2), y: Math.round(to.y - h / 2) },
        { animate: true, animation: { duration }, dungeonPathing: true, teleporter: true, oniEventMove: true, pan: false });
      await new Promise(r => setTimeout(r, duration + 60));
    }));
    await new Promise(r => setTimeout(r, 200));            // the walk has ended on every client
    await faceAll(scene, made, direction, sourceId);
    return made.length;
  }

  EventRegistry.register({
    type: "spreadParty",
    label: "Spread Party",
    category: "Token",
    defaultData: { type: "spreadParty", mode: "spread", gapPx: 64, fadeMs: 300, walkSpeed: 0, facing: "up", fromX: 0, fromY: 0, staggerMs: ENTER.staggerMs, ready: false },
    summary: (row) => {
      if (pickSpreadMode(row?.mode) === "seat") return "each member sits on a sit spot, left to right";
      if (pickSpreadMode(row?.mode) === "enter") return `they come in one by one from ${Logic.toNumber(row?.fromX, 0)}, ${Logic.toNumber(row?.fromY, 0)}`;
      if (pickSpreadMode(row?.mode) === "hide") return "the party token goes out of sight";
      if (pickSpreadMode(row?.mode) !== "gather") return `spread out, ${Logic.toNumber(row?.gapPx, 64)} px apart`;
      const speed = spreadWalkOf(row?.walkSpeed);
      return speed > 0 ? `walk back into member 1 at ${Math.max(GATHER.minSpeed, speed)} px a second` : "gather back into the party token";
    },
    execute: async (row, context) => {
      const scene = game.scenes?.get(context?.sceneId) ?? canvas?.scene ?? null;
      const party = scene?.tokens?.get(context?.tokenId) ?? null;
      const mode = pickSpreadMode(row?.mode);
      if (mode === "gather") {
        // Walk 0 (every row saved before the walk-in): as before, at once.
        const n = spreadWalkOf(row?.walkSpeed) > 0
          ? await gatherWalk(scene, party, row, context?.tileId)
          : await gatherParty(scene, party, spreadFadeOf(row?.fadeMs));
        return { ok: true, type: "spreadParty", gathered: n };
      }
      if (!party) {
        console.warn(INSTALL_TAG, "Spread Party: no party token on this scene; passed over.", row);
        return { ok: false, type: "spreadParty", reason: "notFound" };
      }
      if (mode === "hide") {
        // Kept like a spread's home alpha: the next Spread or Gather back brings the party token back.
        if (!party.getFlag?.(MODULE_ID, SPREAD_HOME_FLAG)) await party.setFlag(MODULE_ID, SPREAD_HOME_FLAG, { alpha: party.alpha ?? 1 });
        await fadeAlpha(scene, [{ _id: party.id, alpha: 0 }], spreadFadeOf(row?.fadeMs));
        if (row?.ready === true) await spreadParty(scene, party, row, context?.tileId, { prepare: true });
        return { ok: true, type: "spreadParty", hidden: true };
      }
      const n = await spreadParty(scene, party, row, context?.tileId, { seat: mode === "seat", enter: mode === "enter" });
      return { ok: n > 0, type: "spreadParty", spread: n, seated: mode === "seat" };
    },
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "Do",
          `<select class="oni-event-row-spread-mode">${kit.options(SPREAD_MODES, pickSpreadMode(row.mode))}</select>`,
          "Spread out: each party member appears as their own token, named after them, side by side where the party stands, and the party token fades out. Gather back: those tokens go and the party token returns. Sit down: like Spread out, but member 1, 2, 3, 4 appear seated on the scene's sit spots (pose spot tiles), left to right; Gather back stands them up. Out of sight: the party token hides (the party is inside a carriage, say); the next Spread out brings the members out without the party sprite showing first, and Gather back brings the party token back. Come in one by one: each member shows at the point below (a door) and walks to their place beside the others, one after the last; hide the party token first (Out of sight) and put it where they should stand. Gather before the event ends or a battle starts."
        ),
        `<div class="oni-event-row-spread-ready-wrap">${kit.field(
          "Ready to come in",
          `<label><input type="checkbox" class="oni-event-row-spread-ready" ${row.ready === true ? "checked" : ""} /> make their tokens now, outside the picture</label>`,
          "For a later Come in one by one: behind a black screen, so the first one walks in with no delay."
        )}</div>`,
        `<div class="oni-event-row-spread-enter-wrap">${kit.field(
          "They come in at (x, y)",
          `${kit.numberInput("oni-event-row-spread-fromx", Logic.toNumber(row.fromX, 0))} ${kit.numberInput("oni-event-row-spread-fromy", Logic.toNumber(row.fromY, 0))}`,
          "Map pixels, as Set Token Position. Their places are side by side around the party token."
        )}${kit.field(
          "The next one after (ms)",
          kit.numberInput("oni-event-row-spread-stagger", staggerOf(row.staggerMs))
        )}</div>`,
        kit.field(
          "Walk (px a second)",
          kit.numberInput("oni-event-row-spread-walk", spreadWalkOf(row.walkSpeed)),
          "Spread out, above 0: they all start on the party sprite and walk to their places in their walk art, JRPG style (80 is a slow walk); 0: each fades in at its place. Gather back, above 0: the others walk into party member 1 and fade out as they arrive, then the party token stands where member 1 is, facing down; 0: the tokens fade out and the party token fades back where it stood."
        ),
        `<div class="oni-event-row-spread-gap-wrap">${kit.field(
          "Space between (px)",
          kit.numberInput("oni-event-row-spread-gap", Logic.toNumber(row.gapPx, 64))
        )}${kit.field(
          "Then face",
          `<select class="oni-event-row-spread-facing">${kit.options(FACINGS.filter(([k]) => NAMED_FACINGS.includes(k)), NAMED_FACINGS.includes(row.facing) ? row.facing : "up")}</select>`
        )}</div>`,
        kit.field("Fade (ms)", kit.numberInput("oni-event-row-spread-fade", spreadFadeOf(row.fadeMs)))
      );
      const modeEl = body.querySelector(".oni-event-row-spread-mode");
      const sync = () => {
        body.querySelector(".oni-event-row-spread-gap-wrap").hidden = modeEl.value !== "spread" && modeEl.value !== "enter";
        body.querySelector(".oni-event-row-spread-enter-wrap").hidden = modeEl.value !== "enter";
        body.querySelector(".oni-event-row-spread-ready-wrap").hidden = modeEl.value !== "hide";
      };
      modeEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      mode: pickSpreadMode(kit.readText(rowEl, ".oni-event-row-spread-mode", "spread")),
      gapPx: kit.readNumber(rowEl, ".oni-event-row-spread-gap", 64),
      fadeMs: spreadFadeOf(kit.readNumber(rowEl, ".oni-event-row-spread-fade", 300)),
      walkSpeed: spreadWalkOf(kit.readNumber(rowEl, ".oni-event-row-spread-walk", 0)),
      facing: kit.readText(rowEl, ".oni-event-row-spread-facing", "up"),
      fromX: kit.readNumber(rowEl, ".oni-event-row-spread-fromx", 0),
      fromY: kit.readNumber(rowEl, ".oni-event-row-spread-fromy", 0),
      staggerMs: staggerOf(kit.readNumber(rowEl, ".oni-event-row-spread-stagger", ENTER.staggerMs)),
      ready: !!kit.own(rowEl, ".oni-event-row-spread-ready")?.checked
    })
  });

  // Shared with Jump To (event-rows-jump.js) and the tests.
  window.oni.EventSystem.RowsToken = {
    installed: true,
    SMOKE,
    ggDust,
    KIND_DUST,
    tokenFeet,
    dustSize,
    dustPuffs,
    takeHeld,
    towardFacing,
    mixColor,
    poseUpdate,
    nameWithVars,
    dropHiddenParty,
    partyLast,
    motionOf,
    motionPose,
    motionSteps,
    motionMs,
    motionMessage,
    motionMedia,
    motionKeyOf,
    motionFields,
    tripSteps,
    joltSteps,
    slamSteps,
    slamTip,
    gatherSpot,
    tidyParty,
    GATHER,
    KIND_MOTION
  };
  console.debug(INSTALL_TAG, "Installed.");
})();
