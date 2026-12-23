/**
 * [ONI] Event System — Pick Party Members, Scene Sound
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-party-pick.js
 *
 * What this does:
 * - Registers two event actions:
 *     Pick Party Members   picks party members at random (no repeats) and
 *                          stores each one's name in a variable, so later
 *                          rows can name them: {var:Dodge 1} in Run Check /
 *                          Deal Damage targets, and in token rows that read
 *                          variables. The members not picked can be stored
 *                          too ("the rest").
 *     Scene Sound          pauses or resumes the scene's own ambience (the
 *                          playlist set on the scene, e.g. the storm), with
 *                          a fade on every client. First use: CS001, where the
 *                          storm goes quiet for a flashback.
 *
 * How it fits together:
 * - The stored name is the member's actor name: the name the party sheet
 *   shows and the name Spread Party gives each member's copy on the map, so
 *   the same variable finds the character and their token.
 * - Scene Sound pause: every client fades the scene's playing sound to
 *   silence; then the GM stops it (world state, so a reload stays quiet).
 *   Foundry plays a scene's playlist again when that scene is activated, so
 *   a Change Scene back to it brings the sound back by itself. Resume plays
 *   it again and every client fades it in. If the event ends on the paused
 *   scene without a resume, the sound comes back then.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 * - event-gameState.js (partyMembers, setVariableText)
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsPartyPick]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsPartyPick?.installed) {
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

  const flow = () => window.oni.EventSystem.Flow;
  const gameState = () => window.oni.EventSystem.GameState;

  const PARTY_SLOTS = 4;

  // ------------------------------------------------------------
  // Pick Party Members
  // ------------------------------------------------------------
  // Tests set their own random source (a function returning 0 <= n < 1).
  let random = Math.random;
  function setRandom(fn) { random = typeof fn === "function" ? fn : Math.random; }

  // A shuffled copy (Fisher-Yates): every order equally likely, nobody twice.
  function shuffle(list, rng = random) {
    const out = [...(Array.isArray(list) ? list : [])];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.min(i, Math.floor(Number(rng()) * (i + 1)) || 0);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  const countOf = (value) => Math.min(PARTY_SLOTS, Math.max(1, Math.round(Logic.toNumber(value, 2))));
  const namesOf = (value) => (Array.isArray(value) ? value : []).map(v => String(v ?? "").trim());

  // names: the party's member names. -> { picked: [name], rest: [name] }
  // The first `count` of a shuffle are picked; the others, in the same shuffled
  // order, are the rest (a party smaller than count: everyone is picked).
  function pickFrom(names, count, rng = random) {
    const order = shuffle(names, rng);
    const n = countOf(count);
    return { picked: order.slice(0, n), rest: order.slice(n) };
  }

  // Which variable gets which name. A variable with nobody for it is cleared
  // (""), so a row naming it finds nobody instead of last time's member.
  // -> [[variable, name]]
  function assignments(row, result) {
    const out = [];
    const n = countOf(row?.count);
    namesOf(row?.store).slice(0, n).forEach((v, i) => { if (v) out.push([v, result.picked[i] ?? ""]); });
    namesOf(row?.rest).slice(0, PARTY_SLOTS - n).forEach((v, i) => { if (v) out.push([v, result.rest[i] ?? ""]); });
    return out;
  }

  function preparePick(row) {
    row.count = countOf(row.count);
    row.store = namesOf(row.store).slice(0, PARTY_SLOTS);
    row.rest = namesOf(row.rest).slice(0, PARTY_SLOTS);
  }

  async function executePick(row) {
    const state = gameState();
    if (!state?.setVariableText) return { ok: false, reason: "noGameState" };
    await state.refresh?.();
    const members = state.partyMembers?.() ?? [];
    const names = members.map(a => String(a?.name ?? "").trim()).filter(Boolean);
    if (!names.length) {
      console.warn(INSTALL_TAG, "Pick Party Members: the party sheet has no members.");
      return { ok: false, type: "pickMembers", reason: "noMembers" };
    }
    const result = pickFrom(names, row.count);
    for (const [variable, name] of assignments(row, result)) await state.setVariableText(variable, name);
    return { ok: true, type: "pickMembers", picked: result.picked, rest: result.rest };
  }

  // One variable box per member slot; the count says how many are "picked".
  function varBoxes(kit, cls, values) {
    return `<div class="oni-event-inline-row">${[0, 1, 2, 3].map(i =>
      kit.nameInput(`${cls} ${cls}-${i}`, values?.[i] ?? "", "variable")).join("")}</div>`;
  }
  const readBoxes = (rowEl, kit, cls) => [0, 1, 2, 3].map(i => kit.readText(rowEl, `.${cls}-${i}`, "").trim());

  EventRegistry.register({
    type: "pickMembers",
    label: "Pick Party Members",
    category: "Party",
    defaultData: { type: "pickMembers", count: 2, store: [], rest: [] },
    prepare: preparePick,
    summary: (row) => {
      const n = countOf(row?.count);
      const into = namesOf(row?.store).slice(0, n).filter(Boolean);
      return `${n} at random${into.length ? ` → ${into.join(", ")}` : ""}`.slice(0, 60);
    },
    execute: executePick,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "How many",
          `<select class="oni-pick-count">${kit.options([1, 2, 3, 4].map(n => [String(n), String(n)]), String(countOf(row.count)))}</select>`,
          "Picked at random from the party sheet, nobody twice."
        ),
        kit.field(
          "Store the picked in",
          varBoxes(kit, "oni-pick-store", row.store),
          "One variable per picked member. Each gets that member's name; later rows name them with {var:Name}."
        ),
        kit.field(
          "Store the rest in",
          varBoxes(kit, "oni-pick-rest", row.rest),
          "Optional. The members not picked, in random order. A variable with nobody left for it is cleared."
        )
      );
      const countEl = body.querySelector(".oni-pick-count");
      const sync = () => {
        const n = countOf(countEl.value);
        for (let i = 0; i < PARTY_SLOTS; i += 1) {
          const s = body.querySelector(`.oni-pick-store-${i}`); if (s) s.hidden = i >= n;
          const r = body.querySelector(`.oni-pick-rest-${i}`); if (r) r.hidden = i >= PARTY_SLOTS - n;
        }
      };
      countEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => {
      const count = countOf(kit.readText(rowEl, ".oni-pick-count", "2"));
      const trimEnd = (list) => { const out = [...list]; while (out.length && !out[out.length - 1]) out.pop(); return out; };
      return {
        count,
        store: trimEnd(readBoxes(rowEl, kit, "oni-pick-store").slice(0, count)),
        rest: trimEnd(readBoxes(rowEl, kit, "oni-pick-rest").slice(0, PARTY_SLOTS - count))
      };
    }
  });

  // ------------------------------------------------------------
  // Scene Sound
  // ------------------------------------------------------------
  const KIND_FADE_OUT = "sceneSound.fadeOut";
  const KIND_FADE_IN = "sceneSound.fadeIn";
  const ACTIONS = [["pause", "Pause (fade out)"], ["resume", "Resume (fade in)"]];
  const actionOf = (value) => (value === "resume" ? "resume" : "pause");
  // No value = 1 s (the mockup's fallback); 0 = at once.
  const secondsOf = (value) => Math.max(0, Math.min(30, Logic.toNumber(value, 1)));
  // A client that has not built the sound yet (joined during the pause) waits this long for it.
  const ARM_MS = 5000;

  const refOf = (ps) => ({ playlistId: ps?.parent?.id ?? null, soundId: ps?.id ?? null });
  const soundByRef = (ref) => game.playlists?.get?.(ref?.playlistId)?.sounds?.get?.(ref?.soundId) ?? null;

  // The scene's own sound: its Playlist Sound if one is set, else every sound of
  // its playlist (what Foundry plays when the scene is activated).
  function sceneOwnSounds(scene) {
    if (!scene) return [];
    if (scene.playlistSound) return [scene.playlistSound];
    return [...(scene.playlist?.sounds ?? [])];
  }

  // Paused by this GM, per scene id: [{ playlistId, soundId }], so Resume plays
  // back what was playing (one track of a whole-playlist scene).
  const paused = new Map();

  // Every client: fade these sounds to silence. If the scene changed meanwhile
  // and the sound still plays (the next scene uses it too), bring it back.
  Client.register(KIND_FADE_OUT, (data) => {
    const ms = Math.max(0, Logic.toNumber(data?.ms, 0));
    const sceneId = canvas?.scene?.id ?? null;
    for (const ref of data?.refs ?? []) {
      const ps = soundByRef(ref);
      const s = ps?.sound;
      if (!s?.playing) continue;
      try { s.fade(0, { duration: ms, type: "linear" }); } catch (e) { console.warn(INSTALL_TAG, "Scene Sound: fade out failed.", e); }
      setTimeout(() => {
        if ((canvas?.scene?.id ?? null) === sceneId || !ps.playing || !ps.sound?.playing) return;
        try { ps.sound.fade(ps.volume, { duration: 500 }); } catch (_) { /* cosmetic */ }
      }, ms + 200);
    }
  });

  // Every client: fade these sounds in from silence as they start. One already
  // playing (Resume during a pause's fade) fades back from where it is.
  function fadeIn(ps, ms) {
    const s = ps?.sound;
    if (!s) return false;
    if (s.playing) {
      try { s.fade(ps.volume, { duration: ms, type: "linear" }); } catch (_) { /* cosmetic */ }
      return true;
    }
    let done = false;
    const onPlay = () => {
      if (done) return;
      done = true;
      try { s.removeEventListener?.("play", onPlay); } catch (_) { /* gone */ }
      try { s.fade(ps.volume, { duration: ms, from: 0, type: "linear" }); } catch (_) { /* cosmetic */ }
    };
    s.addEventListener?.("play", onPlay);
    setTimeout(() => { if (!done) { done = true; try { s.removeEventListener?.("play", onPlay); } catch (_) { /* gone */ } } }, ARM_MS);
    return true;
  }

  Client.register(KIND_FADE_IN, (data) => {
    const ms = Math.max(0, Logic.toNumber(data?.ms, 0));
    for (const ref of data?.refs ?? []) {
      const ps = soundByRef(ref);
      if (!ps || fadeIn(ps, ms)) continue;
      // No Sound object yet on this client: wait for Foundry to build it.
      const until = Date.now() + ARM_MS;
      const poll = setInterval(() => {
        if (fadeIn(ps, ms) || Date.now() > until) clearInterval(poll);
      }, 50);
    }
  });

  async function pauseSound(scene, sourceId, ms) {
    const playing = sceneOwnSounds(scene).filter(ps => ps?.playing);
    if (!playing.length) return { sounds: 0, done: Promise.resolve() };
    const refs = playing.map(refOf);
    paused.set(scene.id, refs);
    Client.run(sourceId, KIND_FADE_OUT, { refs, ms });

    // If the event ends on this scene without a Resume, the sound comes back.
    // A scene change drops this (Foundry plays the scene's sound on its return).
    Client.addCleanup(sourceId, `sceneSound.${scene.id}`, ({ sceneGone } = {}) => {
      if (sceneGone || canvas?.scene?.id !== scene.id) return;
      resumeSound(scene, sourceId, 1000).catch((e) => console.warn(INSTALL_TAG, "Scene Sound: could not bring the sound back.", e));
    });

    const done = (async () => {
      const f = flow();
      const ok = ms > 0 ? (f?.wait ? await f.wait(sourceId, ms) : await new Promise(r => setTimeout(() => r(true), ms))) : true;
      // Not if the event ended, the scene changed or a Resume came first.
      if (!ok || canvas?.scene?.id !== scene.id || paused.get(scene.id) !== refs) return;
      for (const ref of refs) {
        const ps = soundByRef(ref);
        if (ps?.playing) await ps.parent.stopSound(ps);
      }
    })().catch((e) => console.warn(INSTALL_TAG, "Scene Sound: could not stop the sound.", e));

    return { sounds: refs.length, done };
  }

  async function resumeSound(scene, sourceId, ms) {
    Client.removeCleanup?.(sourceId, `sceneSound.${scene.id}`);
    const own = sceneOwnSounds(scene);
    if (!own.length) return { sounds: 0 };
    const kept = (paused.get(scene.id) ?? []).map(soundByRef).filter(ps => ps && own.includes(ps));
    paused.delete(scene.id);
    const targets = scene.playlistSound ? [scene.playlistSound] : kept;

    Client.run(sourceId, KIND_FADE_IN, { refs: (targets.length ? targets : own).map(refOf), ms });
    if (targets.length) {
      for (const ps of targets) if (!ps.playing) await ps.parent.playSound(ps);
    } else if (!own.some(ps => ps.playing)) {
      await scene.playlist?.playAll?.();
    }
    return { sounds: targets.length || own.length };
  }

  EventRegistry.register({
    type: "sceneSound",
    label: "Scene Sound",
    category: "Audio",
    defaultData: { type: "sceneSound", action: "pause", seconds: 1.5, wait: false },
    summary: (row) => `${actionOf(row?.action)}, ${secondsOf(row?.seconds)} s fade`,
    execute: async (row, context) => {
      const scene = canvas?.scene;
      if (!scene) return { ok: false, type: "sceneSound", reason: "noScene" };
      if (!game.user?.isGM) return { ok: false, type: "sceneSound", reason: "notGM" };
      const action = actionOf(row?.action);
      const ms = Math.round(secondsOf(row?.seconds) * 1000);
      const sourceId = String(context?.tileId || "");
      if (action === "pause") {
        const out = await pauseSound(scene, sourceId, ms);
        if (row?.wait === true) await out.done;
        return { ok: true, type: "sceneSound", action, sounds: out.sounds };
      }
      const out = await resumeSound(scene, sourceId, ms);
      if (row?.wait === true && ms > 0 && out.sounds) await flow()?.wait?.(sourceId, ms);
      return { ok: true, type: "sceneSound", action, sounds: out.sounds };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Sound",
        `<select class="oni-scene-sound-action">${kit.options(ACTIONS, actionOf(row.action))}</select>`,
        `The scene's own sound: the playlist (or playlist sound) set in its Scene Config. It plays again
         by itself when the event changes back to this scene, or when the event ends here.`
      ),
      kit.field("Fade (seconds)", kit.numberInput("oni-scene-sound-seconds", secondsOf(row.seconds), { min: 0, max: 30, step: 0.1 })),
      kit.waitField(row, false)
    ),
    collectFields: (rowEl, kit) => ({
      action: actionOf(kit.readText(rowEl, ".oni-scene-sound-action", "pause")),
      seconds: secondsOf(kit.readNumber(rowEl, ".oni-scene-sound-seconds", 1)),
      wait: kit.readWait(rowEl, false)
    })
  });

  window.oni.EventSystem.RowsPartyPick = {
    installed: true,
    // For tests and the console.
    shuffle,
    pickFrom,
    assignments,
    setRandom,
    sceneOwnSounds,
    KIND_FADE_OUT,
    KIND_FADE_IN
  };

  console.debug(INSTALL_TAG, "Installed.");
})();
