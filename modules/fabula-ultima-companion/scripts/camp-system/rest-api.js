// ============================================================================
// Camp System — Rest API
//
// Performs the full rest sequence: plays jingle on all clients, restores HP/MP
// for every party member, and clears non-permanent active effects.
//
// GM-only execution. Audio is broadcast via AudioHelper so all clients hear it.
// Active effects tagged "permanent" (via statuses) are preserved.
// ============================================================================
(() => {
  const CAMP      = globalThis.CampSystem ??= {};
  const TAG       = "[CampSystem][RestAPI]";

  // Jingle played during rest. Override CAMP.RestAPI.jingle before calling perform().
  const DEFAULT_JINGLE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Inn_A.mp3";

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Resolve all party actor IDs from the Database Actor via db-resolver.
   * The DB actor stores party members as member_id_1..member_id_4.
   * Returns an array of resolved Actor documents.
   */
  async function _getPartyActors() {
    const api = window.FUCompanion?.api;
    if (!api?.getCurrentGameDb) {
      console.warn(TAG, "db-resolver not available.");
      return [];
    }

    const { db, source } = await api.getCurrentGameDb();
    const dbActor = source ?? db;
    if (!dbActor) {
      console.warn(TAG, "Database actor not found.");
      return [];
    }

    const props = dbActor.system?.props ?? {};
    const actors = [];

    for (let i = 1; i <= 4; i++) {
      const raw = String(props[`member_id_${i}`] ?? "").trim();
      if (!raw) continue;

      let actor = game.actors?.get(raw) ?? null;
      if (!actor && raw.includes(".")) {
        actor = await fromUuid(raw).catch(() => null);
      }
      if (!actor) {
        actor = await fromUuid(`Actor.${raw}`).catch(() => null);
      }

      if (actor) {
        actors.push(actor);
      } else {
        console.warn(TAG, `member_id_${i} could not be resolved: "${raw}"`);
      }
    }

    return actors;
  }

  function isPermanent(effect) {
    // Survives the Rest sweep: director-permanent (equipment-managed, e.g. an
    // Equipment Set's "always Wet") or rest-bound (the "permanent" status /
    // a campRestCharges flag — food buffs, expired below by _tickCampRestEffects).
    // Shared with the dungeon turn tick — see scripts/shared/ae-lifetime.js.
    const AEL = globalThis.FUCompanion.AELifetime;
    return AEL.isDirectorPermanent(effect) || AEL.isRestBound(effect);
  }

  function getAudioHelper() {
    return foundry.audio?.AudioHelper ?? globalThis.AudioHelper ?? null;
  }

  // ---------------------------------------------------------------------------
  // Jingle preload cache
  // ---------------------------------------------------------------------------
  // Warm the jingle into the browser's audio cache as soon as possible so
  // AudioHelper.play() fires instantly on first use instead of stalling to fetch.
  function _preloadJingle(src) {
    const AH = getAudioHelper();
    if (!AH) return;
    try {
      if (typeof AH.preload === "function") {
        AH.preload(src).catch(() => {});
      } else {
        // Fallback: HTMLAudio preload hint (triggers HTTP fetch + cache)
        const a = new Audio();
        a.preload = "auto";
        a.src = src;
      }
    } catch (e) {
      console.warn(TAG, "Jingle preload failed:", e);
    }
  }

  // ---------------------------------------------------------------------------
  // BGM helpers
  // ---------------------------------------------------------------------------

  /** Snapshot whatever playlist + sound is currently playing. */
  function _captureBgm() {
    const playlist = [...game.playlists].find(pl => pl.sounds.some(s => s.playing)) ?? null;
    const sound    = playlist?.sounds.find(s => s.playing) ?? null;
    return { playlist, sound };
  }

  /** Stop all sounds in the captured playlist. */
  async function _stopBgm(playlist) {
    if (playlist) await playlist.stopAll();
  }

  /** Resume a specific sound in its playlist. */
  async function _resumeBgm(playlist, sound) {
    if (!playlist || !sound) return;
    try { await playlist.playSound(sound); }
    catch (e) { console.warn(TAG, "BGM resume failed:", e); }
  }

  // Pending camp-BGM resume from the last perform(). The rest ceremony can end
  // somewhere the camp playlist must NOT come back — returning to the title
  // screen — and the resume is scheduled up to 35s out on a path nobody is
  // watching. Keep a handle so that branch can cancel it.
  //   { cancelled: bool, timeoutId: number|null }
  let _pendingResume = null;

  /**
   * Schedule BGM resume once the jingle sound ends.
   * Falls back to a fixed timeout if the Sound object has no event API.
   * Cancellable via CAMP.RestAPI.cancelBgmResume().
   */
  function _scheduleResume(jingleSound, playlist, sound, fallbackMs = 35_000) {
    _pendingResume = null;
    if (!playlist || !sound) return;

    const token = { cancelled: false, timeoutId: null };
    _pendingResume = token;

    // The "end" listeners cannot be unregistered portably, so they check the
    // token instead — cancelling makes the callback a no-op.
    const resume = () => { if (!token.cancelled) _resumeBgm(playlist, sound); };

    if (typeof jingleSound?.once === "function") {
      jingleSound.once("end", resume);
    } else if (typeof jingleSound?.addEventListener === "function") {
      jingleSound.addEventListener("end", resume, { once: true });
    } else {
      token.timeoutId = setTimeout(resume, fallbackMs);
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  CAMP.RestAPI = {
    jingle: DEFAULT_JINGLE,

    /**
     * The party actors a rest applies to, resolved from the Database Actor.
     * Exposed so anything else that must act on "the party" (the Start Session
     * control in scripts/session-system/) dispatches to the EXACT same actor
     * set — a second, independently-written resolver is how the rest trigger
     * and the session trigger would silently drift onto different rosters.
     */
    getPartyActors() { return _getPartyActors(); },

    /**
     * The rest-contagion step on its own, for any actor list (perform() runs it
     * on the party). Exposed so it can be exercised on throwaway actors without
     * resting the real party.
     */
    spreadRestContagion(actors) { return _spreadRestContagion(actors ?? []); },

    /**
     * Cancel the camp-BGM resume scheduled by the last perform().
     * Call this on any branch that leaves the camp scene behind (return to
     * title), or the camp playlist starts up over the new scene's music when
     * the jingle ends — up to 35s after a transition that looked perfect.
     */
    cancelBgmResume() {
      if (!_pendingResume) return;
      _pendingResume.cancelled = true;
      if (_pendingResume.timeoutId) clearTimeout(_pendingResume.timeoutId);
      _pendingResume = null;
      console.debug(TAG, "Pending BGM resume cancelled.");
    },

    /**
     * Run the full rest sequence. Must be called from GM context.
     * 1. Stop current BGM.
     * 2. Broadcast jingle to all clients; schedule BGM resume for when it ends.
     * 3. Restore HP & MP for every party member.
     * 4. Delete all non-permanent active effects from party actors, then let
     *    contagious survivors (Virus) spread to at most one healthy member.
     * 5. Fire the director's `party_rested` trigger (forced-only) — awaited.
     * 6. Post a chat message.
     */
    async perform() {
      // A primary GM reloading during SLEEPING lands back here. Progress is kept
      // in RESOLVED (cleared on entering the phase), so nobody rests twice:
      // food buffs tick down per rest, and the reset-on-rest tiles would fire again.
      const inCamp   = CAMP.State?.getPhase?.() === CAMP.PHASE.SLEEPING;
      const restDone = (key) => inCamp && !!CAMP.State.getResolved()[key];
      const markRest = (key) => inCamp ? CAMP.State.markResolved(key) : null;
      if (restDone("rest:done")) return;

      // 1 — Snapshot & stop BGM
      const { playlist: bgmPlaylist, sound: bgmSound } = _captureBgm();
      await _stopBgm(bgmPlaylist);

      // 2 — Play jingle on all clients, schedule BGM resume
      const AH = getAudioHelper();
      let jingleSound = null;
      if (AH) {
        try {
          // Audio stays locked until a reloaded GM's first click, and play() waits
          // for that. The rest must not.
          jingleSound = await Promise.race([
            AH.play({ src: this.jingle, volume: 0.8, autoplay: true, loop: false }, true),
            new Promise(r => setTimeout(() => r(null), 3000)),
          ]);
        } catch (e) {
          console.warn(TAG, "AudioHelper.play failed:", e);
        }
      } else {
        console.warn(TAG, "AudioHelper not available; jingle skipped.");
      }
      _scheduleResume(jingleSound, bgmPlaylist, bgmSound);

      // Pause while the screen is black so the jingle plays before feedback appears.
      await new Promise(r => setTimeout(r, 5000));

      // 3 & 4 — Process each party member
      const actors = await _getPartyActors();
      if (!actors.length) {
        console.warn(TAG, "No party actors found in DB; skipping restore.");
        return;
      }

      for (const actor of actors) {
        if (restDone(`rest:${actor.id}`)) continue;
        await _restoreResources(actor);
        await _clearTemporaryEffects(actor);
        await _tickCampRestEffects(actor);
        await markRest(`rest:${actor.id}`);
      }

      // Contagious effects (Virus) may pass to a healthy member — silently.
      try { await _spreadRestContagion(actors); }
      catch (e) { console.warn(TAG, "rest contagion failed:", e); }

      // Clear exploration debuffs now that rest has applied them
      await CAMP.State?.clearExplorationDebuffs?.();

      // Notify other systems the rest finished (e.g. Dungeon Pathing restores
      // any tiles flagged "Reset on rest"). Decoupled via hook so camp-system
      // has no hard dependency on DP.
      Hooks.callAll("fabula.restPerformed", actors);

      // Roster shops (Hako) restock: equipment rerolls, consumables refill.
      // AWAITED here instead of riding the hook above (callAll doesn't wait):
      // the save ceremony right after this captures shop stock, so the new
      // roster must already be on the actor. The shop system guards its own
      // cooldown, lock and primary-GM checks.
      if (!restDone("rest:shopRoster")) {
        try { await globalThis.FUCompanion?.shopRoster?.onRest?.(); }
        catch (e) { console.warn(TAG, "shop roster restock failed:", e); }
        await markRest("rest:shopRoster");
      }

      // Time system (Mistilteinn only; a no-op where the profile has no clock):
      // a camp rest moves the calendar to the next morning. AWAITED so the save
      // right after holds the new day.
      if (!restDone("rest:time")) {
        try { await globalThis.FU?.Time?.onRest?.(); }
        catch (e) { console.warn(TAG, "time advance on rest failed:", e); }
        await markRest("rest:time");
      }

      // Spell Mimic: each Chimerist rolls once for every spell on their Seen
      // list (chimerist/mimic-rest.js). AWAITED for the same reason as the
      // restock: the save right after must hold what was learned.
      if (!restDone("rest:mimic")) {
        try { await globalThis.FUCompanion?.api?.mimic?.onRest?.(actors); }
        catch (e) { console.warn(TAG, "Spell Mimic rest retries failed:", e); }
        await markRest("rest:mimic");
      }
      // Tamer: Hybridization's fusion comes back (one per rest).
      if (!restDone("rest:tamer")) {
        try { await globalThis.FUCompanion?.api?.tamer?.onRest?.(actors); }
        catch (e) { console.warn(TAG, "Tamer rest failed:", e); }
        await markRest("rest:tamer");
      }

      // 5 — Battle Director: the `party_rested` reaction window.
      //
      // FORCED-only by necessity, not by choice: there is no conflict here, so
      // no director instance and no token to anchor a reaction menu to. Only
      // `on` / `force` rows fire; an `ask` row on this trigger never surfaces.
      //
      // AWAITED rather than left to the hook above. `Hooks.callAll` is
      // synchronous — it would not wait for an async subscriber, and perform()
      // returning is what lets SleepUI advance the camp phase into the save
      // ceremony. An un-awaited reaction chain would be racing an actor write
      // against a phase change and a possible save.
      //
      // ABSOLUTE specifier: this file is a classic (non-module) script, so a
      // relative import() would resolve against the PAGE url, not this file.
      try {
        const { dispatchForcedTriggerForActors } = await import(
          `/modules/${CAMP.MODULE_ID}/scripts/battle-director/standalone-reactions.js`
        );
        const fired = await dispatchForcedTriggerForActors({
          trigger: "party_rested",
          actors,
          payload: { partyActorUuids: actors.map(a => a.uuid) },
        });
        if (fired.length) {
          console.debug(TAG, `party_rested: ${fired.length} reaction(s) fired —`,
            fired.map(f => `${f.reactorName}: ${f.candidate?.carrierName}`).join(", "));
        }
      } catch (e) {
        console.warn(TAG, "party_rested dispatch failed:", e);
      }

      // 6 — Chat message
      await _postChatMessage();
      await markRest("rest:done");

      console.debug(TAG, "Rest complete.");
    },

    /**
     * Inn Short Rest — full HP & MP and status ailments cured, nothing else.
     * No effect sweep, no food-buff tick, no party_rested, no reset-on-rest
     * tiles, no save prompt: those belong to the full Rest (the camp loop).
     * Primary GM only; every client gets the black curtain + jingle.
     * Design: docs/inn-camp-set-out-design.md §3.
     */
    async shortRest() {
      if (!globalThis.FUCompanion?.isPrimaryGM?.()) return;

      CAMP.Socket?.broadcast?.(CAMP.MSG.SCREEN_FADE, { dark: true });
      const fading = CAMP.SleepUI?.fadeOut?.();

      const { playlist: bgmPlaylist, sound: bgmSound } = _captureBgm();
      await _stopBgm(bgmPlaylist);
      const AH = getAudioHelper();
      let jingleSound = null;
      try { jingleSound = await AH?.play({ src: this.jingle, volume: 0.8, autoplay: true, loop: false }, true); }
      catch (e) { console.warn(TAG, "AudioHelper.play failed:", e); }
      _scheduleResume(jingleSound, bgmPlaylist, bgmSound);

      await fading;
      await new Promise(r => setTimeout(r, 3500));

      try {
        // Same debuff rule as the Healing menu's Turbo Tonic: Virus
        // (uncleansable) and equipment-set effects stay.
        const { isDebuffEffect } = await import(
          `/modules/${CAMP.MODULE_ID}/scripts/healing-system/healing-cleanse.js`
        );
        const actors = await _getPartyActors();
        for (const actor of actors) {
          await _restoreResources(actor, { ignoreOuch: true });
          const cured = actor.effects.filter(e => isDebuffEffect(e)).map(e => e.id);
          if (cured.length) {
            try { await actor.deleteEmbeddedDocuments("ActiveEffect", cured); }
            catch (e) { console.warn(TAG, `Could not cure ${actor.name}:`, e.message); }
          }
        }
        await _postChatMessage({ cured: true });
        console.debug(TAG, `Short rest complete (${actors.length} member(s)).`);
      } catch (e) {
        console.error(TAG, "Short rest failed:", e);
      } finally {
        CAMP.Socket?.broadcast?.(CAMP.MSG.SCREEN_FADE, { dark: false });
        CAMP.SleepUI?.fadeIn?.();
      }
    },

    /**
     * Quiet recovery: full HP & MP and status ailments cured, like the inn's
     * Short Rest, with no curtain, jingle or chat card. For story events that
     * bring the party back after a scripted loss (Event System "Recover All",
     * Start Battle "recover after a defeat"). Primary GM only.
     */
    async recoverParty() {
      if (!globalThis.FUCompanion?.isPrimaryGM?.()) return 0;
      const { isDebuffEffect } = await import(
        `/modules/${CAMP.MODULE_ID}/scripts/healing-system/healing-cleanse.js`
      );
      const actors = await _getPartyActors();
      for (const actor of actors) {
        await _restoreResources(actor, { ignoreOuch: true, restIp: false });
        const cured = actor.effects.filter(e => isDebuffEffect(e)).map(e => e.id);
        if (cured.length) {
          try { await actor.deleteEmbeddedDocuments("ActiveEffect", cured); }
          catch (e) { console.warn(TAG, `Could not cure ${actor.name}:`, e.message); }
        }
      }
      return actors.length;
    },
  };

  // ---------------------------------------------------------------------------
  // Internal steps
  // ---------------------------------------------------------------------------
  // ignoreOuch: the Exploration "Ouch!" debuff belongs to a camp cycle — an inn
  // Short Rest neither applies nor consumes it.
  async function _restoreResources(actor, { ignoreOuch = false, restIp = true } = {}) {
    const props = actor.system?.props;
    if (!props) {
      console.warn(TAG, `No system.props on ${actor.name}; skipping restore.`);
      return;
    }
    if (props.max_hp === undefined || props.max_mp === undefined) {
      console.warn(TAG, `max_hp/max_mp undefined on ${actor.name}; skipping restore.`);
      return;
    }

    // Check for Exploration "Ouch!" debuff — recover only half the missing HP/MP
    const debuffs  = CAMP.State?.getExplorationDebuffs?.() ?? {};
    const halfRest = !ignoreOuch && !!debuffs[actor.id]?.halfRest;
    const curHp    = parseInt(props.current_hp) || 0;
    const curMp    = parseInt(props.current_mp) || 0;
    const newHp    = halfRest ? curHp + Math.floor((props.max_hp - curHp) / 2) : props.max_hp;
    const newMp    = halfRest ? curMp + Math.floor((props.max_mp - curMp) / 2) : props.max_mp;

    const update = {
      "system.props.current_hp": newHp,
      "system.props.current_mp": newMp,
    };
    // Gear-granted IP on rest (Eternal Traveler 2pc: "When you rest, recover 50%
    // of your max IP, even outside town"). ADD-mode AE flag, auto-seeded to 0 by
    // seedAeAccumulators. Rests only — story recovery (recoverParty) opts out.
    // The Ouch! debuff halves it like HP/MP.
    let ipNote = "";
    if (restIp) {
      const pct = Math.max(0, Math.min(100, Number(actor.flags?.["fabula-ultima-companion"]?.rest_ip_recover_pct) || 0));
      const maxIp = parseInt(props.max_ip) || 0;
      const curIp = parseInt(props.current_ip) || 0;
      if (pct > 0 && maxIp > 0 && curIp < maxIp) {
        let gain = Math.ceil(maxIp * pct / 100);
        if (halfRest) gain = Math.floor(gain / 2);
        const newIp = Math.min(maxIp, curIp + gain);
        update["system.props.current_ip"] = newIp;
        ipNote = ` IP=${newIp}`;
      }
    }
    await actor.update(update);
    console.debug(TAG, `Restored ${actor.name}: HP=${newHp} MP=${newMp}${ipNote}${halfRest ? " (Ouch! — halved)" : ""}`);
  }

  async function _clearTemporaryEffects(actor) {
    // Only delete effects that live directly on the actor (not transferred from
    // equipped items). Item-sourced effects have an origin pointing to an Item UUID.
    const toDelete = actor.effects.filter(e => {
      if (isPermanent(e)) return false;
      const origin = e.origin ?? "";
      return !origin || origin.startsWith("Actor.");
    });

    for (const effect of toDelete) {
      try {
        await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
      } catch (e) {
        console.warn(TAG, `Could not delete effect "${effect.name}" (${effect.id}) from ${actor.name}:`, e.message);
      }
    }

    if (toDelete.length) {
      console.debug(TAG, `Cleared ${toDelete.length} effect(s) from ${actor.name}.`);
    }
  }

  // Generic rest-charge tick.
  // Any AE with flags["fabula-ultima-companion"].campRestCharges: N is decremented
  // each rest. When the value is already 0 at tick time the AE is deleted.
  // Convention:
  //   campRestCharges: 0  → expires at the very next rest
  //   campRestCharges: 1  → survives 1 rest, expires at the following one
  //   campRestCharges: N  → survives N rests, expires at rest N+1
  // The flag alone protects the AE from the _clearTemporaryEffects pass above
  // and from the dungeon turn tick (both go through AELifetime.isRestBound).
  async function _tickCampRestEffects(actor) {
    const MODULE_ID = "fabula-ultima-companion";
    const snapshot  = Array.from(actor.effects);
    for (const effect of snapshot) {
      const charges = effect.flags?.[MODULE_ID]?.campRestCharges;
      if (charges === undefined || charges === null) continue;
      const n = Number(charges);
      if (!Number.isFinite(n)) continue;
      if (n <= 0) {
        try {
          await effect.delete();
          console.debug(TAG, `campRestCharges expired — deleted "${effect.name}" from ${actor.name}.`);
        } catch (e) {
          console.warn(TAG, `Could not delete rest-charge effect "${effect.name}":`, e.message);
        }
      } else {
        try {
          await effect.setFlag(MODULE_ID, "campRestCharges", n - 1);
          console.debug(TAG, `campRestCharges decremented to ${n - 1} on "${effect.name}" (${actor.name}).`);
        } catch (e) {
          console.warn(TAG, `Could not decrement rest charges on "${effect.name}":`, e.message);
        }
      }
    }
  }

  // Contagion at rest.
  // An AE with flags["fabula-ultima-companion"].restSpread: { chance: N } may pass
  // to a party member who lacks it: each carrier rolls N% in turn, and the FIRST
  // success infects one random healthy member — at most ONE new infection per
  // effect per rest, however many carriers there are. Silent by design (Virus:
  // the bearer notices the icon, nothing announces it). The copy is the carrier's
  // own AE, so its permanence and ticks come with it. Runs after the sweep, so
  // only effects that survive a rest can spread.
  async function _spreadRestContagion(actors) {
    const MODULE_ID = "fabula-ultima-companion";
    const nameKey = (e) => String(e?.name ?? "").trim().toLowerCase();
    const shuffle = (arr) => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };

    // name → [{ actor, effect, chance }]
    const byName = new Map();
    for (const actor of actors) {
      for (const effect of actor.effects ?? []) {
        const chance = Number(effect.flags?.[MODULE_ID]?.restSpread?.chance);
        if (effect.disabled || !Number.isFinite(chance) || chance <= 0) continue;
        const key = nameKey(effect);
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push({ actor, effect, chance });
      }
    }

    for (const [key, carriers] of byName) {
      const healthy = actors.filter(a => !(a.effects ?? []).some(e => nameKey(e) === key));
      if (!healthy.length) continue;
      for (const { actor, effect, chance } of shuffle(carriers)) {
        if (Math.random() * 100 >= chance) continue;
        const victim = healthy[Math.floor(Math.random() * healthy.length)];
        const data = effect.toObject();
        delete data._id;
        try {
          await victim.createEmbeddedDocuments("ActiveEffect", [data]);
          console.debug(TAG, `restSpread: "${effect.name}" passed from ${actor.name} to ${victim.name}.`);
        } catch (e) {
          console.warn(TAG, `restSpread: could not give "${effect.name}" to ${victim.name}:`, e.message);
        }
        break;
      }
    }
  }

  async function _postChatMessage({ cured = false } = {}) {
    const msg = await ChatMessage.create({
      content: `
        <div style="font-weight:700; line-height:1.25; padding:2px 0;">
          The Party fully recovers their
          <span style="color:#c62828; font-weight:800;">HP</span>
          and
          <span style="color:#1565c0; font-weight:800;">MP</span>${cured ? ", and shakes off every ailment" : ""}!
        </div>
      `,
    });

    // Hide the chat header on the local client for a clean system-message look.
    const styleId = `oni-rest-style-${msg.id}`;
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `
        .chat-message[data-message-id="${msg.id}"] .message-header { display: none !important; }
        .chat-message[data-message-id="${msg.id}"] { padding-top: 6px !important; }
        .chat-message[data-message-id="${msg.id}"] .message-content { margin: 0 !important; }
      `;
      document.head.appendChild(style);
    }
  }

  // Warm the jingle cache when the world is ready, and again when the party
  // reaches SLEEP_LOBBY (covers scene reloads that bypass the ready hook window).
  Hooks.once("ready", () => _preloadJingle(CAMP.RestAPI.jingle));

  Hooks.on("updateSetting", (setting) => {
    const key = `${CAMP.MODULE_ID}.${CAMP.SETTING?.PHASE}`;
    if (setting?.key === key && game.settings.get(CAMP.MODULE_ID, CAMP.SETTING.PHASE) === CAMP.PHASE.SLEEP_LOBBY) {
      _preloadJingle(CAMP.RestAPI.jingle);
    }
  });

  console.debug(TAG, "Rest API loaded.");
})();
