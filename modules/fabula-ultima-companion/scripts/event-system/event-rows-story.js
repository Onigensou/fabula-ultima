/**
 * [ONI] Event System — story actions
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-story.js
 *
 * What this does (built for the Eisendrache prologue, all generic):
 * - Start Battle   a fight from inside an event. The Battle Director runs it on
 *                  its battle map; the event waits, comes back with the party
 *                  and runs Victory or Defeat. "Story loss": a defeat does not
 *                  end the event (the tournament, Fafnir). "Recover after a
 *                  defeat": the party is back to full HP and MP. "Return to":
 *                  the party comes back somewhere else (a door tile, a marker
 *                  or a point on another scene) instead of where it stood —
 *                  Nidhogg's fight sends it out of the Great Seal.
 * - Change Scene   move the party to another scene, at a marker token or a
 *                  point, and carry on with the rest of this event there. A
 *                  theatre scene (no party token) is fine.
 * - Move Token     walk the party or a named token through markers / points (a spread party walks as its members, in formation),
 *                  animated, at a set speed, and wait until it arrives.
 * - Name Input     the main controller types a name in a JRPG name panel (or,
 *                  for one party member, that member's player types); it is
 *                  stored as a text variable, and can rename the party (or
 *                  that character).
 * - Recover All    whole party to full HP and MP, ailments cured, quietly.
 *
 * How it fits together:
 * - Start Battle and Change Scene move the GM's canvas. An event normally ends
 *   when its GM leaves the scene; these mark it travelling (Flow.travel) and
 *   hand it to the new scene once the GM's canvas is there (Flow.arrive).
 * - Start Battle waits on the Director's own "fu.battleEnd" hook, fired once the
 *   fight is over and the party is back on the scene it came from.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js,
 *   event-gameState.js, event-rows-token.js (marker lookup copy below)
 * - Battle Director API, camp-system/rest-api.js, teleporter-system/tp-api.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsStory]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsStory?.installed) {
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

  const MODULE_ID = "fabula-ultima-companion";
  const flow = () => window.oni.EventSystem.Flow;
  const gameState = () => window.oni.EventSystem.GameState;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // ------------------------------------------------------------
  // Plain helpers (node-testable through RowsStory)
  // ------------------------------------------------------------
  // An actor reference by id: "Actor.<id>" (the UUID of a world actor) or a
  // compendium UUID "Compendium.<pack>.Actor.<id>". Lets a row name an actor
  // whose name holds a comma (e.g. "Nidhogg, Dragon King").
  const ACTOR_REF = /^(?:Actor\.[A-Za-z0-9]{16}|Compendium\.\S+?\.Actor\.[A-Za-z0-9]{16})$/;

  // "Ape, Wolf x2, Voidog ×3, Actor.<id> x2" -> [{ name, quantity }], and for an
  // id entry { name: <the ref>, id: <the ref>, quantity }. Names are split on
  // commas as ever; an id entry has no comma, so it mixes freely.
  function parseEnemyList(text) {
    const out = [];
    for (const part of String(text ?? "").split(/[,\n]/)) {
      const raw = part.trim();
      if (!raw) continue;
      const m = raw.match(/^(.*?)\s*[x×*]\s*(\d+)$/i);
      const name = (m ? m[1] : raw).trim();
      const quantity = m ? Math.max(1, Math.min(9, Number(m[2]))) : 1;
      if (!name) continue;
      const isRef = ACTOR_REF.test(name);
      const same = out.find(e => e.name.toLowerCase() === name.toLowerCase() && !!e.id === isRef);
      if (same) same.quantity += quantity; else out.push(isRef ? { name, id: name, quantity } : { name, quantity });
    }
    return out;
  }

  // "Kid Start; 1030, 900; Crowd Spot; @Carriage -74 45" -> [{ mark } | { x, y } | { mark, dx, dy }]
  // "@Carriage -74 45": that token's centre moved by -74, 45 map px, read when
  // the row starts (the door of a carriage that is still rolling); "@Carriage"
  // alone is its centre.
  function parseWaypoints(text) {
    const out = [];
    for (const part of String(text ?? "").split(/[;\n]/)) {
      const raw = part.trim();
      if (!raw) continue;
      const off = raw.match(/^@\s*(.+?)(?:\s+([+-]?\d+(?:\.\d+)?)\s*[\s,]\s*([+-]?\d+(?:\.\d+)?))?$/);
      if (off) {
        out.push({ mark: off[1].trim(), dx: off[2] === undefined ? 0 : Number(off[2]), dy: off[3] === undefined ? 0 : Number(off[3]) });
        continue;
      }
      const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      out.push(m ? { x: Number(m[1]), y: Number(m[2]) } : { mark: raw });
    }
    return out;
  }

  // Where "Return to" puts the party on `scene`: "x, y", a tile id on that scene
  // (its centre; on a dungeon map a node is landed on as a walk does, with the
  // party token offset, so the map finds the node), a marker token's name, or
  // blank for the scene's spawn point (else its centre). null: nothing matched.
  function returnPoint(scene, at) {
    if (!scene) return null;
    const raw = String(at ?? "").trim();
    const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (m) return { x: Number(m[1]), y: Number(m[2]) };
    if (raw) {
      const tile = scene.tiles?.get?.(raw);
      if (tile) {
        const dungeon = scene.flags?.[MODULE_ID]?.oniFabula?.general?.sceneMode === "dungeon";
        const off = dungeon ? (globalThis.DungeonPathing?.UI?.TOKEN_OFFSET ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
        return { x: tile.x + tile.width / 2 + Number(off.x ?? 0), y: tile.y + tile.height / 2 + Number(off.y ?? 0) };
      }
      const mark = tokensNamed(scene, raw)[0];
      return mark ? centerOf(mark, scene) : null;
    }
    const sp = scene.flags?.[MODULE_ID]?.oniFabula?.general?.spawnPoint;
    if (sp && Number.isFinite(Number(sp.x)) && Number.isFinite(Number(sp.y))) return { x: Number(sp.x), y: Number(sp.y) };
    return { x: (scene.width ?? 1000) / 2, y: (scene.height ?? 1000) / 2 };
  }

  // Which list runs after a fight.
  // routeAs "victory" (an ending's own routing, e.g. the Dragon King's Ascension): a defeat that runs the Victory rows.
  function battleBranch(outcome, storyLoss, routeAs) {
    if (outcome === "victory" || routeAs === "victory") return { key: "victory", stop: false };
    if (outcome === "escaped") return { key: "defeat", stop: !storyLoss };
    return { key: "defeat", stop: !storyLoss };
  }

  // ------------------------------------------------------------
  // Shared lookups
  // ------------------------------------------------------------
  // A name may come from a variable when the row runs ({var:Dodge 1}); Set
  // Token's resolver (event-rows-token.js), or the name as it is without it.
  const nameWithVars = (raw) => window.oni.EventSystem.RowsToken?.nameWithVars?.(raw) ?? String(raw ?? "");

  function tokensNamed(scene, name) {
    const wanted = nameWithVars(name).trim().toLowerCase();
    if (!wanted) return [];
    const found = (scene?.tokens?.contents ?? []).filter(t =>
      String(t.name ?? "").trim().toLowerCase() === wanted
      || String(t.actor?.name ?? "").trim().toLowerCase() === wanted);
    return window.oni.EventSystem.RowsToken?.dropHiddenParty?.(found) ?? found;   // a spread member, not the hidden party token too
  }

  function centerOf(doc, scene) {
    const g = scene?.grid?.size ?? 100;
    return { x: doc.x + (doc.width * g) / 2, y: doc.y + (doc.height * g) / 2 };
  }

  function sceneByRef(ref) {
    const raw = String(ref ?? "").trim();
    if (!raw) return null;
    const id = raw.startsWith("Scene.") ? raw.slice(6) : raw;
    return game.scenes?.get(id)
      ?? game.scenes?.find(s => s.name === raw)
      ?? game.scenes?.find(s => String(s.flags?.[MODULE_ID]?.oniFabula?.general?.navigationName ?? "") === raw)
      ?? null;
  }

  function worldActorByName(name) {
    const want = String(name ?? "").trim().toLowerCase().replace(/^⭐️\s*/, "");
    if (!want) return null;
    const plain = (a) => String(a.name ?? "").trim().toLowerCase().replace(/^⭐️\s*/, "");
    return game.actors?.find(a => plain(a) === want) ?? null;
  }

  // An entry from parseEnemyList -> an actor. An id entry resolves by id only
  // (never by name); a name entry by name as before.
  function resolveEnemyActor(entry) {
    if (!entry?.id) return worldActorByName(entry?.name);
    if (entry.id.startsWith("Actor.")) return game.actors?.get(entry.id.slice(6)) ?? null;
    try { const doc = globalThis.fromUuidSync?.(entry.id); return doc?.documentName === "Actor" ? doc : null; }
    catch { return null; }
  }

  async function partyMembers() {
    const fromDp = globalThis.DungeonPathing?.RandomBattle?._internals?.resolvePartyMembers;
    if (fromDp) return fromDp();
    return [];
  }

  // The GM's canvas has finished drawing this scene (or the time is up).
  function waitForCanvas(sceneId, ms = 20000) {
    if (canvas?.ready && canvas.scene?.id === sceneId) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok) => { Hooks.off("canvasReady", hookId); clearTimeout(timer); resolve(ok); };
      const hookId = Hooks.on("canvasReady", (c) => { if (c?.scene?.id === sceneId) done(true); });
      const timer = setTimeout(() => done(canvas?.scene?.id === sceneId), ms);
    });
  }

  async function recoverParty() {
    try { return await globalThis.CampSystem?.RestAPI?.recoverParty?.(); }
    catch (e) { console.warn(INSTALL_TAG, "Recover failed.", e); return 0; }
  }

  // ------------------------------------------------------------
  // Start Battle
  // ------------------------------------------------------------
  // "preemptive" is kept as the saved key (existing rows use it); the Battle
  // Director reads it as "advantage".
  const ENGAGEMENTS = [["normal", "Normal"], ["ambush", "Ambush: enemies get a Free Round"], ["preemptive", "Advantage: party gets a Free Round"]];
  let battleSeq = 0;

  function prepareBattle(row) {
    row.enemies = String(row.enemies ?? "");
    row.battleMap = String(row.battleMap ?? "");
    row.bgm = String(row.bgm ?? "");
    row.isBoss = row.isBoss === true;
    row.engagement = ENGAGEMENTS.some(([k]) => k === row.engagement) ? row.engagement : "normal";
    row.storyLoss = row.storyLoss === true;
    row.recoverOnDefeat = row.recoverOnDefeat === true;
    row.returnScene = String(row.returnScene ?? "");
    row.returnAt = String(row.returnAt ?? "");
    row.quietReturn = row.quietReturn === true;
    if (!Array.isArray(row.victoryRows)) row.victoryRows = [];
    if (!Array.isArray(row.defeatRows)) row.defeatRows = [];
  }

  async function executeBattle(row, context) {
    const id = String(context?.tileId || "");
    const f = flow();
    const api = globalThis.FUCompanion?.api?.experimental?.battleDirector;
    if (!api?.start) return { ok: false, reason: "noBattleDirector" };

    const list = parseEnemyList(row.enemies);
    const picks = [];
    for (const e of list) {
      const actor = resolveEnemyActor(e);
      if (!actor) { console.warn(INSTALL_TAG, e.id ? `Start Battle: no actor with id "${e.id}".` : `Start Battle: no actor named "${e.name}".`); continue; }
      picks.push({ actorUuid: actor.uuid, name: actor.name, quantity: e.quantity, isNew: false });
    }
    if (!picks.length) return { ok: false, reason: "noEnemies" };

    const battleScene = sceneByRef(row.battleMap);
    if (!battleScene) return { ok: false, reason: "noBattleMap" };

    const source = canvas?.scene;
    const members = await partyMembers();
    if (!members.length) return { ok: false, reason: "noParty" };

    // "Return to": the battle end's default return scene, and where the party is put there.
    const ret = { enabled: true };
    if (row.returnScene) {
      const to = sceneByRef(row.returnScene);
      const at = to ? returnPoint(to, row.returnAt) : null;
      if (!to) console.warn(INSTALL_TAG, `Start Battle: no return scene "${row.returnScene}" — the party comes back where it was.`);
      else if (!at) console.warn(INSTALL_TAG, `Start Battle: nothing called "${row.returnAt}" on ${to.name} — the party comes back where it was.`);
      else Object.assign(ret, { sceneId: to.id, x: at.x, y: at.y });
    }

    const tag = `event-battle-${id}-${++battleSeq}-${Date.now()}`;
    const payload = {
      context: { battleSceneUuid: battleScene.uuid, sourceSceneId: source?.id, sourceSceneUuid: source?.uuid, return: ret },
      encounterPlan: { mode: "manual", manualPicks: picks },
      party: { members },
      battlePlan: { type: "default", isBoss: row.isBoss, initiativeMode: "rolled", engagement: row.engagement },
      battleConfig: { bgm: row.bgm, battleSceneUuid: battleScene.uuid },
      options: { battleSystem: "director" },
      meta: { source: "event-start-battle", tag, sceneId: source?.id, eventId: id, quietReturn: row.quietReturn === true }
    };

    f?.hold?.(id);
    f?.travel?.(id);
    Client.setMarker(id, "battle", "in battle");
    let hookId = null, offAbort = null, resumeMusic = false;
    try {
      const ended = new Promise((resolve) => {
        hookId = Hooks.on("fu.battleEnd", (info) => { if (info?.meta?.tag === tag) resolve(info); });
        offAbort = f?.onAbort?.(id, () => resolve(null));
      });

      const before = api.getActiveDirector?.() ?? null;
      const started = await api.start({ payload });
      if (!started || started === before) {
        console.warn(INSTALL_TAG, "Start Battle: the Battle Director refused (a battle is already running).");
        return { ok: false, reason: "directorBusy" };
      }

      const info = await ended;
      if (!info) return { ok: true, type: "startBattle", aborted: true };

      // fu.battleEnd fires after the transition home (or to the return point); wait for the GM's canvas.
      const home = info.returnSceneId || source?.id;
      if (home) await waitForCanvas(home);
      await f?.arrive?.(id);

      const branch = battleBranch(info.outcome, row.storyLoss, info.routeAs);
      // "Quiet return": the Director silenced the field scene's autoplay on the
      // way back; its music comes back when the event is done with this battle.
      resumeMusic = row.quietReturn === true && branch.key === "victory";
      if (branch.key === "defeat" && row.recoverOnDefeat) await recoverParty();

      const rows = branch.key === "victory" ? row.victoryRows : row.defeatRows;
      const result = await context.runRows(rows ?? []);
      if (branch.stop && !result?.stop) return { ok: true, type: "startBattle", outcome: info.outcome, stop: true };
      return { ...result, type: "startBattle", outcome: info.outcome };
    } finally {
      if (hookId !== null) Hooks.off("fu.battleEnd", hookId);
      offAbort?.();
      Client.setMarker(id, "battle", null);
      f?.release?.(id);
      if (resumeMusic) resumeSceneMusic();
    }
  }

  // The scene's own playlist / sound (what Foundry autoplays on activation),
  // brought back after a quiet return. Skipped if music is already playing.
  async function resumeSceneMusic() {
    try {
      const scene = canvas?.scene;
      if (!scene || game.playlists?.playing?.length) return;
      const playlist = scene.playlist;
      if (!playlist) return;
      const sound = scene.playlistSound ?? null;
      if (sound) await playlist.playSound(sound);
      else await playlist.playAll();
    } catch (e) {
      console.warn(INSTALL_TAG, "Start Battle: could not resume the scene music after a quiet return.", e);
    }
  }

  EventRegistry.register({
    type: "startBattle",
    label: "Start Battle",
    category: "Story",
    defaultData: { type: "startBattle", enemies: "", battleMap: "", bgm: "", isBoss: false, engagement: "normal", storyLoss: false, recoverOnDefeat: false, returnScene: "", returnAt: "", quietReturn: false, victoryRows: [], defeatRows: [] },
    prepare: prepareBattle,
    childLists: (row) => [{ label: "Victory", rows: row.victoryRows }, { label: "Defeat", rows: row.defeatRows }],
    summary: (row) => `${String(row?.enemies || "(no enemies)").slice(0, 40)}${row?.storyLoss ? " · story loss" : ""}`,
    execute: executeBattle,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field("Enemies", `<input type="text" class="oni-sb-enemies oni-grow" value="${kit.escapeHTML(row.enemies)}" placeholder="Ape, Wolf x2" />`,
          "World actors by name, comma separated; \"x2\" for several of one. An actor by id works too: Actor.<id> (needed when its name has a comma), mixed freely with names."),
        kit.field("Battle map", `<input type="text" class="oni-sb-map oni-grow" value="${kit.escapeHTML(row.battleMap)}" placeholder="Scene name or id, e.g. Eisendrache_Battlemap001" />`),
        kit.field("BGM", `<input type="text" class="oni-sb-bgm oni-grow" value="${kit.escapeHTML(row.bgm)}" placeholder="Battle BGM name (blank = the map's default)" />`),
        kit.field("Fight", `<div class="oni-event-inline-row">
            <select class="oni-sb-engagement">${kit.options(ENGAGEMENTS, row.engagement)}</select>
            <label><input type="checkbox" class="oni-sb-boss" ${row.isBoss ? "checked" : ""} /> boss fight</label>
          </div>`),
        kit.field("If the party loses", `<div class="oni-event-inline-row">
            <label><input type="checkbox" class="oni-sb-storyloss" ${row.storyLoss ? "checked" : ""} /> story loss: carry on with Defeat</label>
            <label><input type="checkbox" class="oni-sb-recover" ${row.recoverOnDefeat ? "checked" : ""} /> recover the party (full HP / MP)</label>
          </div>`, "Without story loss a defeat ends the event after the Defeat rows."),
        kit.field("Return to", `<input type="text" class="oni-sb-retscene oni-grow" value="${kit.escapeHTML(row.returnScene)}" placeholder="Scene name or id (blank = back where the party was)" />`,
          "After the battle the party is put here instead (the GM's prompt still shows it and can change it)."),
        kit.field("After victory", `<label><input type="checkbox" class="oni-sb-quiet" ${row.quietReturn ? "checked" : ""} /> no music until the event ends</label>`,
          "JRPG style: after the victory fanfare the map stays silent through the Victory rows; the scene's own music returns when the event is done."),
        kit.field("Arrive at", `<input type="text" class="oni-sb-retat oni-grow" value="${kit.escapeHTML(row.returnAt)}" placeholder="Door tile id, marker token name, or x, y (blank = spawn point)" />`)
      );
      body.appendChild(kit.subList("victory", "Victory", row.victoryRows));
      body.appendChild(kit.subList("defeat", "Defeat", row.defeatRows));
      return body;
    },
    collectFields: (rowEl, kit) => ({
      enemies: kit.readText(rowEl, ".oni-sb-enemies", "").trim(),
      battleMap: kit.readText(rowEl, ".oni-sb-map", "").trim(),
      bgm: kit.readText(rowEl, ".oni-sb-bgm", "").trim(),
      engagement: kit.readText(rowEl, ".oni-sb-engagement", "normal"),
      isBoss: !!kit.own(rowEl, ".oni-sb-boss")?.checked,
      storyLoss: !!kit.own(rowEl, ".oni-sb-storyloss")?.checked,
      recoverOnDefeat: !!kit.own(rowEl, ".oni-sb-recover")?.checked,
      returnScene: kit.readText(rowEl, ".oni-sb-retscene", "").trim(),
      returnAt: kit.readText(rowEl, ".oni-sb-retat", "").trim(),
      quietReturn: !!kit.own(rowEl, ".oni-sb-quiet")?.checked,
      victoryRows: kit.readSubList(rowEl, "victory"),
      defeatRows: kit.readSubList(rowEl, "defeat")
    })
  });

  // ------------------------------------------------------------
  // Change Scene
  // ------------------------------------------------------------
  const ARRIVALS = [["token", "On a marker token"], ["point", "At a point"], ["spawn", "The scene's spawn point"], ["theatre", "Theatre scene (no party token)"]];
  const DOOR_SOUNDS = [["auto", "Auto: indoor <-> outdoor walks"], ["on", "Always"], ["off", "Never"]];

  function prepareScene(row) {
    row.scene = String(row.scene ?? "");
    row.arrival = ARRIVALS.some(([k]) => k === row.arrival) ? row.arrival : "token";
    row.mark = String(row.mark ?? "");
    row.x = Logic.toNumber(row.x, 0);
    row.y = Logic.toNumber(row.y, 0);
    row.doorSound = DOOR_SOUNDS.some(([k]) => k === row.doorSound) ? row.doorSound : "auto";
  }

  function arrivalPoint(row, dest) {
    if (row.arrival === "point") return { x: row.x, y: row.y };
    if (row.arrival === "token") {
      const mark = tokensNamed(dest, row.mark)[0];
      return mark ? centerOf(mark, dest) : null;
    }
    const sp = dest.flags?.[MODULE_ID]?.oniFabula?.general?.spawnPoint;
    if (sp && Number.isFinite(sp.x)) return { x: sp.x, y: sp.y };
    return { x: (dest.width ?? 1000) / 2, y: (dest.height ?? 1000) / 2 };
  }

  // Door sound (door-sound.js decides, on the GM running the event). Every client on the scene is told once (the
  // event client channel) and plays it itself as ITS curtain closes (its canvasTearDown): the party move before the
  // activation can take a couple of seconds, and the door should creak as the screen goes black, not before.
  const KIND_DOOR = "scene.doorSound";
  const DOOR_ARM_MS = 15000;   // no scene change by then (the move failed): stay quiet
  Client.register(KIND_DOOR, (data) => {
    const media = window.oni?.EventSystem?.RowsMedia;
    const src = String(data?.src || "");
    if (!src || !media?.playSound) return;
    media.preloadSound?.(src);
    let hookId = null, timer = null;
    const fire = () => {
      clearTimeout(timer);
      media.playSound(src, data.volume).catch((e) => console.warn(INSTALL_TAG, "door sound could not play", e));
    };
    hookId = Hooks.once("canvasTearDown", fire);
    timer = setTimeout(() => Hooks.off("canvasTearDown", hookId), DOOR_ARM_MS);
  });

  function playDoorSound(row, sourceId, from, to) {
    try {
      const DS = window.oni?.DoorSound, media = window.oni?.EventSystem?.RowsMedia;
      if (!DS) return;
      const staged = (Client.getMarkers?.(sourceId) ?? []).length > 0;
      const d = DS.decide({ row, from, to, staged, recentSoundMs: media?.msSinceSound?.(sourceId) ?? null });
      if (d.play) Client.run(sourceId, KIND_DOOR, { src: DS.DOOR_SFX, volume: DS.DOOR_VOLUME });
      console.debug(INSTALL_TAG, `Change Scene door sound: ${d.play ? "play" : "none"} (${d.why})`);
    } catch (e) { console.warn(INSTALL_TAG, "door sound failed", e); }
  }

  async function executeScene(row, context) {
    const id = String(context?.tileId || "");
    const f = flow();
    const dest = sceneByRef(row.scene);
    if (!dest) return { ok: false, reason: "noScene" };
    if (dest.id === canvas?.scene?.id) return { ok: true, type: "changeScene", same: true };

    const at = arrivalPoint(row, dest);
    if (!at) return { ok: false, reason: "noMarker" };

    const party = context?.partyToken?.document ?? canvas?.scene?.tokens?.get(context?.tokenId) ?? null;
    // Leaving a theatre scene there is no party token: the party is the
    // database actor, whose prototype token the teleporter places.
    const actorId = party?.actorId ?? context?.actorId ?? gameState()?.partyActor?.()?.id ?? null;
    const fromId = canvas?.scene?.id ?? null;

    // The screen as it stands (a whiteout, the letterbox) carries over to the new map.
    f?.travel?.(id, { keepScreen: true });
    // A walk through a door (indoor <-> outdoor) sounds like one, on every client once, as the curtain closes.
    playDoorSound(row, id, game.scenes.get(fromId) ?? null, dest);
    try {
      const TP = globalThis.TeleporterSystem?.api;
      if (row.arrival === "theatre" || !actorId || !TP?.executeCrossSceneTeleport) {
        // No token on a theatre scene: take the party token off the old one.
        if (actorId && fromId) {
          const old = game.scenes.get(fromId)?.tokens?.filter?.(t => t.actorId === actorId) ?? [];
          if (old.length) await game.scenes.get(fromId).deleteEmbeddedDocuments("Token", old.map(t => t.id)).catch(() => {});
        }
        await dest.activate();
      } else {
        await TP.executeCrossSceneTeleport(actorId, fromId, dest.id, at.x, at.y);
      }
      const ok = await waitForCanvas(dest.id);
      if (!ok) return { ok: false, reason: "sceneNotReady" };
      // The curtain waits for the map's set-up (painted-look art...): the rest of the event waits with it, so its
      // first beats never play behind the curtain. At once on a map with nothing to wait for (as before).
      try { await window.oni?.ScreenTransition?.whenReady?.(); } catch (_) { /* optional */ }
      await f?.arrive?.(id);
      return { ok: true, type: "changeScene", sceneId: dest.id };
    } catch (e) {
      console.warn(INSTALL_TAG, "Change Scene failed.", e);
      return { ok: false, reason: "changeSceneError", error: e };
    }
  }

  EventRegistry.register({
    type: "changeScene",
    label: "Change Scene",
    category: "Story",
    critical: true,
    defaultData: { type: "changeScene", scene: "", arrival: "token", mark: "", x: 0, y: 0, doorSound: "auto" },
    prepare: prepareScene,
    summary: (row) => `→ ${row?.scene || "(no scene)"}${row?.arrival === "token" && row?.mark ? ` at ${row.mark}` : ""}`,
    execute: executeScene,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field("Scene", `<input type="text" class="oni-cs-scene oni-grow" value="${kit.escapeHTML(row.scene)}" placeholder="Scene name or id" />`,
          "The rest of this event carries on there."),
        kit.field("Arrive", `<select class="oni-cs-arrival">${kit.options(ARRIVALS, row.arrival)}</select>`),
        kit.field("Marker token", `<input type="text" class="oni-cs-mark oni-grow" value="${kit.escapeHTML(row.mark)}" placeholder="Name of a (hidden) token on that scene" />`),
        kit.field("Point", `<div class="oni-event-inline-row">${kit.numberInput("oni-cs-x", row.x, { step: 1 })}${kit.numberInput("oni-cs-y", row.y, { step: 1 })}</div>`),
        kit.field("Door sound", `<select class="oni-cs-door">${kit.options(DOOR_SOUNDS, row.doorSound ?? "auto")}</select>`,
          "Auto: a walk between an indoor and an outdoor map plays the door sound, unless this event plays its own sound just before or has the screen staged (a cutscene).")
      );
      const sel = body.querySelector(".oni-cs-arrival");
      const markF = body.querySelector(".oni-cs-mark").closest(".oni-event-inline-grid");
      const ptF = body.querySelector(".oni-cs-x").closest(".oni-event-inline-grid");
      const sync = () => { if (markF) markF.hidden = sel.value !== "token"; if (ptF) ptF.hidden = sel.value !== "point"; };
      sel.addEventListener("change", sync); sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      scene: kit.readText(rowEl, ".oni-cs-scene", "").trim(),
      arrival: kit.readText(rowEl, ".oni-cs-arrival", "token"),
      mark: kit.readText(rowEl, ".oni-cs-mark", "").trim(),
      x: kit.readNumber(rowEl, ".oni-cs-x", 0),
      y: kit.readNumber(rowEl, ".oni-cs-y", 0),
      doorSound: kit.readText(rowEl, ".oni-cs-door", "auto")
    })
  });

  // ------------------------------------------------------------
  // Move Token
  // ------------------------------------------------------------
  const MOVE_TARGETS = [["party", "The party"], ["source", "This event's token"], ["token", "A named token"]];
  const MOVE_DUST = [["none", "None"], ["landing", "Guilty Gear landing dust (as Jump To)"]];

  function prepareMove(row) {
    row.target = MOVE_TARGETS.some(([k]) => k === row.target) ? row.target : "token";
    row.name = String(row.name ?? "");
    row.path = String(row.path ?? "");
    row.speed = Math.max(40, Math.min(2000, Logic.toNumber(row.speed, 240)));
    row.repeat = row.repeat === true;
    row.wait = row.wait !== false;
    row.dust = row.dust === "landing" ? "landing" : "none";
  }

  function moveDoc(row, scene, context) {
    if (row.target === "party") return scene?.tokens?.get(context?.tokenId) ?? null;
    if (row.target === "source") return context?.sourceDoc?.documentName === "Token" ? context.sourceDoc : null;
    return tokensNamed(scene, row.name)[0] ?? null;
  }

  // "Again and again" (an NPC pacing while they talk): token uuid -> the walk that is on, on the GM running the
  // event. The next Move Token for the same token stops it where it is; the event's end puts the token back.
  const PACES = new Map();
  const drawnCenterOf = (doc, scene) => {
    const o = doc.object;
    if (!o || o.destroyed || !Number.isFinite(o.x)) return centerOf(doc, scene);
    return { x: o.x + (doc.width * scene.grid.size) / 2, y: o.y + (doc.height * scene.grid.size) / 2 };
  };
  function stopPace(doc) {
    const p = PACES.get(doc?.uuid);
    if (!p) return null;
    PACES.delete(doc.uuid);
    p.stop();
    return p;
  }

  async function executeMove(row, context) {
    const scene = canvas?.scene;
    const doc = moveDoc(row, scene, context);
    if (!doc) {
      if (row.target === "token") console.warn(INSTALL_TAG, `Move Token: no token named "${nameWithVars(row.name)}".`);
      return { ok: false, reason: "noToken" };
    }
    const g = scene.grid.size;
    const w = doc.width * g, h = doc.height * g;

    // Halfway along a repeated walk the document already stands at the leg's end: measure from the drawn sprite.
    const paced = stopPace(doc);
    let cur = paced ? drawnCenterOf(doc, scene) : centerOf(doc, scene);
    const steps = [];
    for (const wp of parseWaypoints(row.path)) {
      let to = null;
      if (wp.mark) {
        const m = tokensNamed(scene, wp.mark).find(t => t.id !== doc.id);
        const c = m ? centerOf(m, scene) : null;
        to = c ? { x: c.x + (wp.dx ?? 0), y: c.y + (wp.dy ?? 0) } : null;
      }
      else to = { x: wp.x, y: wp.y };
      if (!to) { console.warn(INSTALL_TAG, `Move Token: no marker "${wp.mark}".`); continue; }
      steps.push(to);
    }
    if (!steps.length) return { ok: false, reason: "noPath" };

    // The party while Spread Party has it out as its members: the members walk the path in their formation (each keeps
    // its place around the party token), and the hidden party token goes with them, so a later gather finds them.
    const crew = row.target === "party"
      ? (scene.tokens?.contents ?? []).filter(t => t.getFlag?.(MODULE_ID, "spreadParty")?.party === doc.id)
      : [];
    const home = centerOf(doc, scene);
    const crewOff = crew.map(t => { const c = centerOf(t, scene); return { t, dx: c.x - home.x, dy: c.y - home.y }; });

    // A token with turn pictures (a coach: rear, three-quarter rear and side art) wears the one for each leg's heading,
    // mirrored for the east, and keeps its wheels where they are when it turns. Path points are its centre at baseH.
    const turn = crewOff.length ? null : turnArtOf(doc);
    const baseLift = turn ? (turn.baseH * g) / 2 : 0;
    let feet = turn ? { x: cur.x, y: doc.y + doc.height * g } : null;

    let pace = null;
    const run = async () => {
      for (const to of steps) {
        if (pace && !pace.on) return;
        const dist = Math.hypot(to.x - cur.x, to.y - cur.y);
        const duration = Math.max(80, Math.round(dist / row.speed * 1000));
        const opts = { animate: true, animation: { duration }, dungeonPathing: true, teleporter: true, oniEventMove: true, pan: false };
        if (turn) {
          const goal = { x: to.x, y: to.y + baseLift };
          const pose = turnPose(turn, goal.x - feet.x, goal.y - feet.y);
          const pw = pose.w * g, ph = pose.h * g;
          const sx = Math.abs(Number(doc.texture?.scaleX ?? 1)) || 1;
          if (doc.texture?.src !== pose.src || Math.sign(Number(doc.texture?.scaleX ?? 1)) !== (pose.mirror ? -1 : 1) || doc.width !== pose.w) {
            await doc.update({ "texture.src": pose.src, "texture.scaleX": pose.mirror ? -sx : sx, width: pose.w, height: pose.h,
              x: Math.round(feet.x - pw / 2), y: Math.round(feet.y - ph) }, { animate: false, oniEventMove: true, pan: false });
          }
          await doc.update({ x: Math.round(goal.x - pw / 2), y: Math.round(goal.y - ph) }, opts);
          feet = goal;
        } else if (crewOff.length) {
          await scene.updateEmbeddedDocuments("Token", [
            { _id: doc.id, x: Math.round(to.x - w / 2), y: Math.round(to.y - h / 2) },
            ...crewOff.map(({ t, dx, dy }) => ({ _id: t.id, x: Math.round(to.x + dx - (t.width * g) / 2), y: Math.round(to.y + dy - (t.height * g) / 2) }))
          ], opts);
        } else await doc.update({ x: Math.round(to.x - w / 2), y: Math.round(to.y - h / 2) }, opts);
        // The players' walk stands still during a freeze frame: the next leg waits for it.
        const leg = window.oni.EventSystem.RowsMedia?.sceneSleep?.(context?.tileId, duration + 40) ?? sleep(duration + 40);
        await (pace ? Promise.race([leg, pace.stopped]) : leg);
        cur = to;
      }
      // A heavy landing: Jump To's dust at its feet, on every screen.
      if (row.dust === "landing") {
        const kind = window.oni.EventSystem.RowsToken?.KIND_DUST;
        if (kind) Client.run(context?.tileId, kind, { tokenId: doc.id, landing: true });
      }
    };
    if (row.repeat && row.target !== "party") {
      const start = paced?.start ?? { x: doc.x, y: doc.y };
      let release = null;
      pace = { start, on: true, stopped: new Promise(r => { release = r; }), stop() { this.on = false; release(); } };
      PACES.set(doc.uuid, pace);
      const mine = pace;
      const over = () => {
        if (PACES.get(doc.uuid) !== mine) return;      // another Move Token has it
        stopPace(doc);
        if (scene.tokens?.get(doc.id)) doc.update(start, { animate: false, pan: false }).catch(() => {});
      };
      Client.addCleanup?.(context?.tileId, `pace:${doc.id}`, over);
      (async () => { while (mine.on) await run(); })().catch(e => { stopPace(doc); console.warn(INSTALL_TAG, "Move Token (again and again) failed.", e); });
      return { ok: true, type: "moveToken", steps: steps.length, repeat: true };
    }
    if (row.wait) await run(); else run().catch(e => console.warn(INSTALL_TAG, "Move Token failed.", e));
    return { ok: true, type: "moveToken", steps: steps.length };
  }

  // Turn pictures on a token (flag turnArt: { baseH, up, upLeft, left }, each { src, w, h } in grid units).
  function turnArtOf(doc) {
    const t = doc?.getFlag?.(MODULE_ID, "turnArt");
    return t && t.up?.src ? t : null;
  }
  // The heading as the CS001 mockup reads it (faceFor): up / up-left / left, the east mirrored; heading down shows the rear.
  function turnPose(turn, dx, dy) {
    const a = Math.atan2(dy, dx) * 180 / Math.PI;
    const pick = (k, mirror) => ({ ...(turn[k]?.src ? turn[k] : turn.up), mirror });
    if (a > -112 && a < -68) return pick("up", false);
    if (a >= -68 && a < -22) return pick("upLeft", true);
    if (a <= -112 && a > -158) return pick("upLeft", false);
    if (Math.abs(a) >= 158) return pick("left", false);
    if (Math.abs(a) <= 22) return pick("left", true);
    return pick("up", false);
  }

  EventRegistry.register({
    type: "moveToken",
    label: "Move Token",
    category: "Token",
    defaultData: { type: "moveToken", target: "token", name: "", path: "", speed: 240, dust: "none", repeat: false, wait: true },
    prepare: prepareMove,
    summary: (row) => `${row?.target === "party" ? "the party" : row?.target === "source" ? "this token" : (row?.name || "(no token)")} → ${String(row?.path || "").slice(0, 40)}${row?.repeat && row?.target !== "party" ? ", again and again" : ""}`,
    execute: executeMove,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field("Who", `<div class="oni-event-inline-row">
            <select class="oni-mt-target">${kit.options(MOVE_TARGETS, row.target)}</select>
            <input type="text" class="oni-mt-name oni-grow" value="${kit.escapeHTML(row.name)}" placeholder="Token name" />
          </div>`, "A name can come from a variable when the row runs: {var:Dodge 1}."),
        kit.field("Path", `<input type="text" class="oni-mt-path oni-grow" value="${kit.escapeHTML(row.path)}" placeholder="Kid Start; 1030, 900; Crowd Spot" />`,
          "Marker token names or x, y points, separated by ;. Walks them in order. @Carriage -74 45 is that token's centre moved by that many map px, read when the row starts (the door of a carriage still rolling)."),
        kit.field("Speed", `<div class="oni-event-inline-row">${kit.numberInput("oni-mt-speed", row.speed, { min: 40, max: 2000, step: 10 })}
            <span>px per second (240 walk, 600+ run)</span>
            <label><input type="checkbox" class="oni-mt-wait" ${row.wait ? "checked" : ""} /> wait until it arrives</label></div>`),
        `<div class="oni-mt-repeat-wrap">${kit.field("Again and again", `<label><input type="checkbox" class="oni-mt-repeat" ${row.repeat ? "checked" : ""} /> walks the path over and over while the event goes on</label>`,
          "For someone pacing up and down. The next Move Token for the same token stops them where they are; if none comes, the event's end puts them back where they started. It never waits.")}</div>`,
        kit.field("Dust on arrival", `<select class="oni-mt-dust">${kit.options(MOVE_DUST, row.dust === "landing" ? "landing" : "none")}</select>`,
          "Guilty Gear dust at its feet when it gets there, sized to the token, as Jump To's landing.")
      );
      const sel = body.querySelector(".oni-mt-target"), nm = body.querySelector(".oni-mt-name");
      const sync = () => { nm.hidden = sel.value !== "token"; body.querySelector(".oni-mt-repeat-wrap").hidden = sel.value === "party"; };
      sel.addEventListener("change", sync); sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      target: kit.readText(rowEl, ".oni-mt-target", "token"),
      name: kit.readText(rowEl, ".oni-mt-name", "").trim(),
      path: kit.readText(rowEl, ".oni-mt-path", "").trim(),
      speed: kit.readNumber(rowEl, ".oni-mt-speed", 240),
      dust: kit.readText(rowEl, ".oni-mt-dust", "none") === "landing" ? "landing" : "none",
      repeat: !!kit.own(rowEl, ".oni-mt-repeat")?.checked,
      wait: !!kit.own(rowEl, ".oni-mt-wait")?.checked
    })
  });

  // ------------------------------------------------------------
  // Name Input
  // ------------------------------------------------------------
  // Two kinds. The party (as it always was): the main controller types, and the
  // name can rename the party database actor (event-gameState.js renameParty: in
  // a game whose party names itself, its tokens follow). "An empty name keeps
  // the current one" lets the typer clear the box and still press OK. One party member: that member's
  // player types on their own client (the others watch the panel; the GM types
  // for a player who is not online, or takes over with "Type for them"), it
  // starts from the character's current name, and can rename that character.
  const KIND_NAME_OPEN = "story.name.open";
  const KIND_NAME_CLOSE = "story.name.close";
  const REQUEST_NAME = "story.name";
  const STYLE_ID = "oni-story-name-style-v2";
  const KIND_NAME_TYPE = "story.name.type";
  const FORGE_SFX = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
  const pendingNames = new Map();   // sourceId -> { resolve, member, typerId }
  const NAME_TARGETS = [["party", "The party (the main controller types)"], ["member", "One party member (their player types)"]];
  const MAX_MEMBERS = 4;

  function injectNameStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    // The approved CS001 mockup's naming window (Oni 2026-12-24: "please use the mockup version"): a dimmed
    // full-screen backdrop, the parchment panel of Character Creation's name screen, a big portrait (the
    // character's cut-in art), the letter board and Default / Del / OK. Scaled to the window like a 1080p screen.
    s.textContent = `
#oni-story-name { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center;
  background: radial-gradient(ellipse at center, rgba(20,14,8,.55), rgba(0,0,0,.82)); opacity: 0; transition: opacity .25s; }
#oni-story-name.on { opacity: 1; }
#oni-story-name * { box-sizing: border-box; }
#oni-story-name .nw { width: 1180px; flex: 0 0 auto; transform-origin: 50% 50%; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: #efe4cd; border: 2px solid #6b543a; box-shadow: 0 18px 60px rgba(0,0,0,.55); font-family: Signika, sans-serif; color: #2f2618;
  transform: scale(var(--s,1)) translateY(14px); transition: transform .3s cubic-bezier(.2,1.4,.4,1); }
#oni-story-name.on .nw { transform: scale(var(--s,1)); }
#oni-story-name .hd { display: flex; align-items: center; gap: 12px; padding: 12px 18px; background: linear-gradient(180deg,#5d4630,#4a371f); color: #f6ecd8; }
#oni-story-name .hd .t { font-size: 21px; font-weight: 800; flex: 1 1 auto; }
#oni-story-name .hd .s { font-size: 14px; opacity: .8; font-weight: 400; margin-left: 10px; }
#oni-story-name .chip { padding: 4px 13px; border-radius: 12px; font-size: 14px; font-weight: 700; background: linear-gradient(180deg,#f0d99a,#e0c179);
  color: #4b3517; border: 1px solid #8a6c45; white-space: nowrap; }
#oni-story-name .bd { padding: 22px 24px 18px; display: flex; flex-direction: column; gap: 18px; }
#oni-story-name .hero { display: flex; gap: 22px; align-items: center; padding: 18px 22px; border-radius: 10px;
  background: linear-gradient(180deg,#f7f0df,#efe4cd); border: 1px solid #cbb890; }
#oni-story-name .pt { width: 250px; height: 250px; flex: 0 0 auto; border-radius: 10px; border: 1px solid #b79c72; overflow: hidden; background: #e6dabd; position: relative; }
#oni-story-name .pt img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 12%; display: block; }
#oni-story-name .ask { flex: 1 1 auto; min-width: 0; }
#oni-story-name .pr { font-size: 22px; font-weight: 800; margin-bottom: 12px; }
#oni-story-name input { width: 100%; font-family: inherit; font-size: 40px; font-weight: 700; color: #2f2618; padding: 12px 18px; border-radius: 9px;
  background: #fdf6e4; border: 2px solid #cbb890; letter-spacing: .03em; outline: none; }
#oni-story-name input:focus { border-color: #8a6c45; box-shadow: 0 0 0 3px rgba(240,217,154,.55); }
#oni-story-name .hint { font-size: 15px; color: #6b5a3e; margin-top: 10px; }
#oni-story-name .g { display: grid; grid-template-columns: repeat(13, 1fr); gap: 6px; }
#oni-story-name .g button { font-family: inherit; font-size: 22px; font-weight: 700; color: #3b2a17; padding: 10px 0; border-radius: 7px; cursor: pointer;
  background: #f7f0df; border: 1px solid #cbb890; line-height: 1.1; }
#oni-story-name .g button:hover, #oni-story-name .g button.hit { background: linear-gradient(180deg,#f0d99a,#e0c179); border-color: #8a6c45; }
#oni-story-name .ft { display: flex; align-items: center; gap: 10px; padding: 11px 18px; background: #e6dabd; border-top: 2px solid #b79c72; }
#oni-story-name .ft .who { font-size: 15px; opacity: .8; flex: 1 1 auto; }
#oni-story-name .btn { padding: 8px 22px; border-radius: 7px; cursor: pointer; font-weight: 700; font-family: inherit; font-size: 16px;
  border: 1px solid #8a6c45; background: linear-gradient(180deg,#f7edd5,#e6d6b0); color: #3b2a17; }
#oni-story-name .btn:hover { background: linear-gradient(180deg,#f0d99a,#e0c179); }
#oni-story-name .btn.ok { background: linear-gradient(180deg,#5f9e4a,#3f7a30); color: #fff; border-color: #2f6b2f; }
#oni-story-name .btn.ok:hover { background: linear-gradient(180deg,#6cb154,#478a37); }
#oni-story-name .btn:disabled { opacity: .35; cursor: default; }
#oni-story-name.watch .g, #oni-story-name.watch .btn, #oni-story-name.watch input { pointer-events: none; }
#oni-story-name.watch .g, #oni-story-name.watch .btn { opacity: .55; }
#oni-story-name.watch .btn[data-take] { pointer-events: auto; opacity: 1; }
#oni-story-name button { height: auto; min-height: 0; margin: 0; box-shadow: none; text-shadow: none; flex: 0 0 auto; }
#oni-story-name .g button { width: 100%; }
#oni-story-name .ft .btn { width: auto; }
#oni-story-name input { height: auto; line-height: 1.2; box-shadow: none; }
#oni-story-name .chip:empty { display: none; }`;
    document.head.appendChild(s);
  }

  // The window's sounds: Character Creation's typewriter cues, the game's cursor / decide / bell.
  const NAME_SFX = {
    type: [FORGE_SFX + "Sound/CursorMove.mp3", 0.45],
    erase: [FORGE_SFX + "Sound/Cursor_Cancel.mp3", 0.45],
    decide: [FORGE_SFX + "Sound/Soundboard/Decision1.ogg", 0.45],
    open: [FORGE_SFX + "Sound/Soundboard/Bell3.ogg", 0.3],
    cursor: [FORGE_SFX + "Sound/Soundboard/Cursor1.ogg", 0.3]
  };
  function nameSfx(key) {
    const [src, volume] = NAME_SFX[key] ?? [];
    if (!src) return;
    try { foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false); } catch (_) {}
  }

  function closeNamePanel(fade = false) {
    const el = document.getElementById("oni-story-name");
    if (!el) return;
    el.id = "";
    if (!fade) { el.remove(); return; }
    el.classList.remove("on");
    setTimeout(() => el.remove(), 260);
  }

  /**
   * Who types for one member: the user id of the online player who decides for
   * that character (the shared Spectator rule: the player whose character it
   * is, else an explicit owner; spectators never), or null when none is online
   * (the GM types). users: game.users' list. Plain, for the tests.
   */
  function memberTyperId(actor, users, spectator = globalThis.FUCompanion?.api?.Spectator) {
    if (!actor) return null;
    if (spectator?.deciderUserIdForActor) return spectator.deciderUserIdForActor(actor, { requireActive: true }) ?? null;
    const pool = (users ?? []).filter(u => u && !u.isGM && u.active);
    const linked = pool.find(u => u.character?.id === actor.id);
    if (linked) return linked.id;
    const owner = pool.filter(u => (actor.ownership?.[u.id] ?? 0) >= 3).sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
    return owner?.id ?? null;
  }

  /** Who may type in the panel on this client. member: the open message's member part, or null for the party panel. */
  function mayTypeName(member, user, localInteractor) {
    if (!member) return !!user?.isGM || !!localInteractor;
    if (member.typerId) return user?.id === member.typerId;
    return !!user?.isGM;
  }

  /** Whether a name sent by userId is taken for this pending panel. isInteractor: the party panel's rule. */
  async function nameSenderAllowed(entry, userId, user, isInteractor) {
    if (!entry) return false;
    if (!entry.member) return !!(await isInteractor?.(userId));
    if (user?.isGM) return true;
    return !!entry.typerId && userId === entry.typerId;
  }

  // The typer's keystrokes, so everyone else watches the name fill in.
  function nameTick(el, value, { echo = false, sourceId = "" } = {}) {
    const inp = el.querySelector("input"), okB = el.querySelector("[data-ok]");
    const prev = el.__prev ?? "";
    if (value.length > prev.length) nameSfx("type"); else if (value.length < prev.length) nameSfx("erase");
    el.__prev = value;
    if (inp.value !== value) inp.value = value;
    okB.disabled = !value.trim() && !el.__emptyKeeps;
    const b = value.length ? el.querySelector(`.g [data-l="${CSS.escape(value.slice(-1))}"]`) : null;
    if (b) { b.classList.add("hit"); setTimeout(() => b.classList.remove("hit"), 160); }
    if (echo && sourceId) Client.run(sourceId, KIND_NAME_TYPE, { text: value, from: game.user?.id ?? "" });
  }

  Client.register(KIND_NAME_OPEN, (data, info) => {
    injectNameStyle();
    closeNamePanel();
    const member = data.member && typeof data.member === "object" ? data.member : null;
    let mayType = mayTypeName(member, game.user, flow()?.isLocalUserInteractor?.());
    const max = data.max ?? 16, initial = String(data.initial ?? "");
    const el = document.createElement("div");
    el.id = "oni-story-name";
    el.__emptyKeeps = data.emptyKeeps === true;
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".split("");
    el.innerHTML = `<div class="nw">
      <div class="hd"><div class="t">Name Entry<span class="s"></span></div><span class="chip"></span></div>
      <div class="bd">
        <div class="hero">${member?.img ? `<div class="pt"><img alt=""></div>` : ""}
          <div class="ask"><div class="pr"></div><input type="text" maxlength="${max}" autocomplete="off" spellcheck="false"><div class="hint"></div></div></div>
        <div class="g">${letters.map((l) => `<button type="button" data-l="${l}">${l}</button>`).join("")}</div>
      </div>
      <div class="ft"><span class="who"></span><button type="button" class="btn" data-take hidden>Type for them</button><button type="button" class="btn" data-def>Default</button><button type="button" class="btn" data-del>Del</button><button type="button" class="btn ok" data-ok>OK</button></div>
    </div>`;
    el.querySelector(".s").textContent = member ? `· ${member.name}'s player` : "";
    el.querySelector(".chip").textContent = member ? `Party member ${member.slot} / ${member.of}` : "";
    if (member?.img) el.querySelector(".pt img").src = member.img;
    el.querySelector(".pr").textContent = member ? "Please enter your name." : (data.prompt || "Please enter a name.");
    el.querySelector(".hint").textContent = (initial ? `Default: ${initial}. Type with the keyboard or pick letters below.` : "Type with the keyboard or pick letters below.")
      + (el.__emptyKeeps && initial ? " Leave it empty to keep the default." : "");
    const who = el.querySelector(".who"), take = el.querySelector("[data-take]"), inp = el.querySelector("input");
    const whoName = member ? member.name : "the main controller";
    const setMode = () => {
      el.classList.toggle("watch", !mayType);
      take.hidden = mayType || !(member && game.user?.isGM);
      if (mayType) {
        who.textContent = member && !member.typerId && game.user?.isGM
          ? `${member.name}'s player is not online: type it for them.`
          : (member ? `Only ${member.name}'s player can type here. Everyone else watches this window.` : "Only the main controller can type here. Everyone else watches this window.");
      } else {
        who.textContent = member ? `${member.name}'s player is choosing a name…` : `${whoName[0].toUpperCase()}${whoName.slice(1)} is choosing a name…`;
      }
    };
    setMode();
    el.querySelector("[data-def]").hidden = !initial;   // nothing to go back to
    el.__prev = mayType ? initial : "";
    inp.value = el.__prev;
    el.querySelector("[data-ok]").disabled = !inp.value.trim() && !el.__emptyKeeps;
    // The mockup's size on a 1080p screen, never past 96% of the window (Oni, port watch 2: cropped in a 1600 x 917 window).
    const fit = () => {
      const nw = el.querySelector(".nw"); if (!nw) return;
      const want = Math.min(window.innerWidth / 1920, window.innerHeight / 1080) * 1.42;
      const room = Math.min(window.innerWidth * 0.96 / (nw.offsetWidth || 1180), window.innerHeight * 0.96 / (nw.offsetHeight || 760));
      nw.style.setProperty("--s", String(Math.min(want, room)));
    };
    fit();
    window.addEventListener("resize", fit);
    let sent = false;
    const send = () => {
      if (!mayType || sent) return;
      const v = inp.value.trim();
      if (!v && !el.__emptyKeeps) return;
      sent = true;
      nameSfx("decide");
      flow()?.request?.(REQUEST_NAME, { sourceId: info.sourceId, name: v });
    };
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest?.("button");
      if (b?.hasAttribute("data-take")) { mayType = true; setMode(); inp.focus(); return; }
      if (!mayType) return;
      if (!b) { inp.focus(); return; }
      if (b.dataset.l && inp.value.length < max) nameTick(el, inp.value + b.dataset.l, { echo: true, sourceId: info.sourceId });
      else if (b.hasAttribute("data-del")) nameTick(el, inp.value.slice(0, -1), { echo: true, sourceId: info.sourceId });
      else if (b.hasAttribute("data-def")) { el.__prev = initial; inp.value = initial; nameSfx("cursor"); el.querySelector("[data-ok]").disabled = !initial.trim() && !el.__emptyKeeps; Client.run(info.sourceId, KIND_NAME_TYPE, { text: initial, from: game.user?.id ?? "", quiet: true }); }
      else if (b.hasAttribute("data-ok")) send();
      inp.focus();
    });
    inp.addEventListener("input", () => { if (mayType) nameTick(el, inp.value, { echo: true, sourceId: info.sourceId }); else inp.value = el.__prev; });
    inp.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") send(); });
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("on"));
    nameSfx("open");
    if (mayType) setTimeout(() => { inp.focus(); inp.select(); }, 80);
    Client.addCleanup(info.sourceId, "story.name", () => { window.removeEventListener("resize", fit); closeNamePanel(); }, { keepOnLeave: true });
  });

  Client.register(KIND_NAME_TYPE, (data) => {
    const el = document.getElementById("oni-story-name");
    if (!el || data.from === game.user?.id) return;
    const text = String(data.text ?? "");
    if (data.quiet) { el.__prev = text; el.querySelector("input").value = text; el.querySelector("[data-ok]").disabled = !text.trim() && !el.__emptyKeeps; return; }
    nameTick(el, text);
  });

  Client.register(KIND_NAME_CLOSE, (data, info) => {
    const el = document.getElementById("oni-story-name");
    if (el?.classList.contains("watch")) nameSfx("decide");
    closeNamePanel(true);
    Client.removeCleanup(info.sourceId, "story.name");
  });

  Hooks.once("ready", () => flow()?.onRequest?.(REQUEST_NAME, async (data, userId) => {
    const entry = pendingNames.get(String(data?.sourceId || ""));
    if (!(await nameSenderAllowed(entry, userId, game.users?.get(userId), flow()?.isUserInteractor))) return;
    // The name is printed inside event lines, which read <b> and {var:...}: those characters never make it into a name.
    entry.resolve(String(data?.name ?? "").replace(/[<>{}]/g, "").trim().slice(0, 32));
  }));

  function prepareName(row) {
    row.prompt = String(row.prompt ?? "Please enter your party's name");
    row.variable = String(row.variable ?? "Party Name");
    row.initialFrom = ["blank", "empty"].includes(row.initialFrom) ? row.initialFrom : "party";
    row.renameParty = row.renameParty === true;
    row.suffix = String(row.suffix ?? " Party");
    row.max = Math.max(1, Math.min(32, Math.round(Logic.toNumber(row.max, 16))));
    row.target = row.target === "member" ? "member" : "party";
    row.member = Math.max(1, Math.min(MAX_MEMBERS, Math.round(Logic.toNumber(row.member, 1))));
    row.renameMember = row.renameMember !== false;
    row.emptyKeeps = row.emptyKeeps === true;
  }

  function currentPartyName(suffix) {
    const name = String(gameState()?.partyActor?.()?.name ?? "");
    return suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  }

  // Renames a member's character, its prototype token when it carried the old
  // name, and its tokens on this scene that carry the old name (Spread Party's
  // copies), so later rows find it by either name.
  async function renameMember(actor, name, scene) {
    const old = String(actor.name ?? "");
    if (!name || name === old) return;
    const update = { name };
    if (String(actor.prototypeToken?.name ?? "") === old) update["prototypeToken.name"] = name;
    await actor.update(update);
    const toks = (scene?.tokens?.contents ?? []).filter(t => t.actorId === actor.id && String(t.name ?? "") === old);
    if (toks.length) await scene.updateEmbeddedDocuments("Token", toks.map(t => ({ _id: t.id, name })));
  }

  async function executeName(row, context) {
    const id = String(context?.tileId || "");
    const f = flow();
    if (!id || !f) return { ok: false, reason: "noFlow" };

    let member = null;
    let memberInfo = null;
    if (row.target === "member") {
      const members = gameState()?.partyMembers?.() ?? [];
      member = members[row.member - 1] ?? null;
      if (!member) {
        console.warn(INSTALL_TAG, `Name Input: no party member ${row.member}; passed over.`);
        ui.notifications?.warn?.(`Event: Name Input has no party member ${row.member}. That row was skipped.`);
        return { ok: false, type: "nameInput", reason: "noMember" };
      }
      const typerId = memberTyperId(member, game.users?.contents ?? []);
      memberInfo = {
        slot: row.member, of: members.length, name: String(member.name ?? ""), img: String(member.system?.props?.cut_in_critical || member.img || ""),
        typerId, typerName: typerId ? String(game.users?.get(typerId)?.name ?? "") : ""
      };
    }

    const stored = String(gameState()?.getVariableText?.(row.variable) ?? "").trim();
    const current = member ? String(member.name ?? "") : currentPartyName(row.suffix);
    // "empty": they have to type one, whatever is stored or on the sheet (OK stays off until they do).
    const initial = row.initialFrom === "empty" ? "" : stored || (row.initialFrom === "party" ? current : "");

    f.hold(id);
    let offAbort = null;
    const typed = await new Promise((resolve) => {
      pendingNames.set(id, { resolve, member: !!member, typerId: memberInfo?.typerId ?? null });
      offAbort = f.onAbort(id, () => resolve(null));
      Client.run(id, KIND_NAME_OPEN, { prompt: row.prompt, initial, max: row.max, member: memberInfo, emptyKeeps: row.emptyKeeps === true });
    });
    offAbort?.();
    pendingNames.delete(id);
    f.release(id);
    Client.run(id, KIND_NAME_CLOSE);
    if (typed === null) return { ok: true, type: "nameInput", aborted: true };
    // Emptied: the name they already have stays, and the variable still holds it for the lines after.
    const name = typed || (row.emptyKeeps === true ? (stored || current) : "");
    if (!name) return { ok: true, type: "nameInput", name: "" };

    await gameState()?.setVariableText?.(row.variable, name);
    if (member) {
      if (row.renameMember) await renameMember(member, name, game.scenes?.get(context?.sceneId) ?? canvas?.scene ?? null);
    } else if (row.renameParty) {
      await gameState()?.renameParty?.(`${name}${row.suffix}`);
    }
    return { ok: true, type: "nameInput", name };
  }

  EventRegistry.register({
    type: "nameInput",
    label: "Name Input",
    category: "Party",
    defaultData: {
      type: "nameInput", prompt: "Please enter your party's name", variable: "Party Name", initialFrom: "party", renameParty: true, suffix: " Party", max: 16,
      target: "party", member: 1, renameMember: true, emptyKeeps: false
    },
    prepare: prepareName,
    summary: (row) => {
      if (row?.target === "member") {
        const n = Math.max(1, Math.min(MAX_MEMBERS, Math.round(Logic.toNumber(row?.member, 1))));
        return `party member ${n} → {var:${row?.variable || "?"}}${row?.renameMember !== false ? " + rename them" : ""}`;
      }
      return `→ {var:${row?.variable || "?"}}${row?.renameParty ? " + rename party" : ""}`;
    },
    execute: executeName,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field("Who names", `<div class="oni-event-inline-row">
            <select class="oni-ni-target">${kit.options(NAME_TARGETS, row.target === "member" ? "member" : "party")}</select>
            <span class="oni-ni-member-wrap">number ${kit.numberInput("oni-ni-member", Math.max(1, Math.min(MAX_MEMBERS, Math.round(Logic.toNumber(row.member, 1)))), { min: 1, max: MAX_MEMBERS, step: 1 })}</span></div>`,
          "One party member: the panel opens for that character's player (the party sheet's member slot); everyone else watches it. If that player is not online, the GM types; the GM can also take over with Type for them."),
        kit.field("Prompt", `<input type="text" class="oni-ni-prompt oni-grow" value="${kit.escapeHTML(row.prompt)}" />`),
        kit.field("Store in", kit.nameInput("oni-ni-var", row.variable, "variable"), "A text variable; print it in any line with {var:Party Name}."),
        kit.field("Start from", `<select class="oni-ni-initial">${kit.options([["party", "The current name (the party's, or the member's)"], ["blank", "Blank"], ["empty", "Always an empty box"]], row.initialFrom)}</select>`,
          "A name already stored in the variable comes first, except with Always an empty box."),
        `<div class="oni-ni-party-wrap">${kit.field("Party", `<div class="oni-event-inline-row">
          <label><input type="checkbox" class="oni-ni-rename" ${row.renameParty ? "checked" : ""} /> rename the party database actor to the name +</label>
          <input type="text" class="oni-ni-suffix" value="${kit.escapeHTML(row.suffix)}" style="max-width:8em" /></div>`)}</div>`,
        `<div class="oni-ni-rename-member-wrap">${kit.field("Character",
          `<label><input type="checkbox" class="oni-ni-rename-member" ${row.renameMember !== false ? "checked" : ""} /> rename the character to the name</label>`,
          "Its tokens on this scene that carry the old name are renamed too.")}</div>`,
        kit.field("Empty box", `<label><input type="checkbox" class="oni-ni-empty" ${row.emptyKeeps ? "checked" : ""} /> OK works on an empty box and keeps the current name</label>`),
        kit.field("Max letters", kit.numberInput("oni-ni-max", row.max, { min: 1, max: 32, step: 1 }))
      );
      const targetEl = body.querySelector(".oni-ni-target");
      const sync = () => {
        const one = targetEl.value === "member";
        body.querySelector(".oni-ni-member-wrap").hidden = !one;
        body.querySelector(".oni-ni-party-wrap").hidden = one;
        body.querySelector(".oni-ni-rename-member-wrap").hidden = !one;
      };
      targetEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      target: kit.readText(rowEl, ".oni-ni-target", "party") === "member" ? "member" : "party",
      member: Math.max(1, Math.min(MAX_MEMBERS, Math.round(kit.readNumber(rowEl, ".oni-ni-member", 1)))),
      renameMember: !!kit.own(rowEl, ".oni-ni-rename-member")?.checked,
      prompt: kit.readText(rowEl, ".oni-ni-prompt", "").trim(),
      variable: kit.readText(rowEl, ".oni-ni-var", "Party Name").trim(),
      initialFrom: kit.readText(rowEl, ".oni-ni-initial", "party"),
      renameParty: !!kit.own(rowEl, ".oni-ni-rename")?.checked,
      suffix: kit.readText(rowEl, ".oni-ni-suffix", " Party"),
      emptyKeeps: !!kit.own(rowEl, ".oni-ni-empty")?.checked,
      max: kit.readNumber(rowEl, ".oni-ni-max", 16)
    })
  });

  // ------------------------------------------------------------
  // Recover All
  // ------------------------------------------------------------
  EventRegistry.register({
    type: "recoverAll",
    label: "Recover All",
    category: "Party",
    defaultData: { type: "recoverAll" },
    summary: () => "Full HP / MP, ailments cured",
    execute: async () => {
      const n = await recoverParty();
      return { ok: true, type: "recoverAll", members: n };
    },
    buildFields: (row, kit) => kit.fields(`<div class="oni-event-row-notes">Every party member back to full HP and MP, status ailments cured. No curtain or sound: put a Screen Effect around it if you want one.</div>`),
    collectFields: () => ({})
  });

  // ------------------------------------------------------------
  // Loop / Break Loop (RPG Maker style): a question menu that comes back
  // until the player picks "No more questions".
  // ------------------------------------------------------------
  const LOOP_MAX = 60;

  // One pass's result -> what the loop does next.
  function loopStep(result) {
    if (!result?.stop) return "again";
    if (result.breakLoop) return "break";
    return "stop";
  }

  EventRegistry.register({
    type: "loop",
    offStage: true,
    label: "Loop",
    category: "Flow",
    defaultData: { type: "loop", rows: [] },
    prepare: (row) => { if (!Array.isArray(row.rows)) row.rows = []; },
    childLists: (row) => [{ label: "Repeat", rows: row.rows }],
    summary: (row) => `${(row?.rows ?? []).length} row(s), until Break Loop`,
    execute: async (row, context) => {
      for (let i = 0; i < LOOP_MAX; i += 1) {
        const result = await context.runRows(row.rows ?? []);
        const next = loopStep(result);
        if (next === "break") return { ok: true, type: "loop", passes: i + 1 };
        if (next === "stop") return { ...result, type: "loop" };
      }
      console.warn(INSTALL_TAG, `Loop: stopped after ${LOOP_MAX} passes (no Break Loop ran).`);
      return { ok: true, type: "loop", passes: LOOP_MAX };
    },
    buildFields: (row, kit) => {
      const body = kit.fields(`<div class="oni-event-row-notes">The rows below repeat until a Break Loop row runs (put one under a choice). End Event still ends everything.</div>`);
      body.appendChild(kit.subList("loop", "Repeat", row.rows));
      return body;
    },
    collectFields: (rowEl, kit) => ({ rows: kit.readSubList(rowEl, "loop") })
  });

  EventRegistry.register({
    type: "breakLoop",
    offStage: true,
    label: "Break Loop",
    category: "Flow",
    defaultData: { type: "breakLoop" },
    summary: () => "leave the loop",
    execute: async () => ({ ok: true, type: "breakLoop", stop: true, breakLoop: true }),
    buildFields: (row, kit) => kit.fields(`<div class="oni-event-row-notes">Leaves the nearest Loop; the event carries on after it. Outside a loop it ends the event.</div>`),
    collectFields: () => ({})
  });

  window.oni.EventSystem.RowsStory = { installed: true, parseEnemyList, resolveEnemyActor, parseWaypoints, battleBranch, loopStep, returnPoint, memberTyperId, mayTypeName, nameSenderAllowed };
  console.debug(INSTALL_TAG, "Installed.");
})();
