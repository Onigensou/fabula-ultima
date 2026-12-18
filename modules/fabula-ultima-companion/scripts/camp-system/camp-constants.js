// ============================================================================
// Camp System — Constants
// ============================================================================
(() => {
  const CAMP = globalThis.CampSystem ??= {};

  CAMP.MODULE_ID = "fabula-ultima-companion";
  CAMP.TAG       = "[CampSystem]";

  // ---------------------------------------------------------------------------
  // Phase state machine
  // ---------------------------------------------------------------------------
  CAMP.PHASE = Object.freeze({
    FREE_ROAM:        "free_roam",        // "Camp Activity" button; players roam freely
    ACTIVITY_SELECT:  "activity_select",  // dimmed screen, JRPG activity picker
    ACTIVITY_RESOLVE: "activity_resolve", // activities run in sequence
    BOND_UPDATE:      "bond_update",      // each player edits bonds locally
    BOND_SUMMARY:     "bond_summary",     // animated group bond reveal
    SLEEP_LOBBY:      "sleep_lobby",      // "Sleep" button with ready lobby
    SLEEPING:         "sleeping",         // sleep animation + macro
    // ── Rest-time save ceremony (screen stays black through all three) ──────
    REST_SAVE_PROMPT: "rest_save_prompt", // "Save your journey?"  YES / no
    REST_SAVING:      "rest_saving",      // GM drives the slot picker; others watch
    REST_TITLE_PROMPT:"rest_title_prompt",// "Return to the title screen?"  YES / no
    SET_OUT_LOBBY:    "set_out_lobby",    // "Set Out" button with ready lobby
    SETTING_OUT:      "setting_out",      // fade out; primary GM returns the party to campReturnPoint
  });

  // ---------------------------------------------------------------------------
  // Landing phase — where a LOADED save resumes.
  //
  // campState (save-extractors.js) snapshots campPhase verbatim, so a save taken
  // mid-ceremony would restore a phase whose UI is a one-shot animation. Replayed
  // on load that is at best a dead panel and at worst — for `sleeping` — a SECOND
  // full rest: another jingle, another resource restore, another AE sweep.
  //
  // Every unreplayable phase therefore maps to the phase the party should wake up
  // in. Anything absent maps to itself.
  // ---------------------------------------------------------------------------
  CAMP.LANDING_PHASE = Object.freeze({
    [CAMP.PHASE.ACTIVITY_RESOLVE]:  CAMP.PHASE.FREE_ROAM,
    [CAMP.PHASE.SLEEPING]:          CAMP.PHASE.SET_OUT_LOBBY,
    [CAMP.PHASE.REST_SAVE_PROMPT]:  CAMP.PHASE.SET_OUT_LOBBY,
    [CAMP.PHASE.REST_SAVING]:       CAMP.PHASE.SET_OUT_LOBBY,
    [CAMP.PHASE.REST_TITLE_PROMPT]: CAMP.PHASE.SET_OUT_LOBBY,
    [CAMP.PHASE.SETTING_OUT]:       CAMP.PHASE.SET_OUT_LOBBY,
  });

  // Ready/selection maps that belong to the camp cycle being wrapped up. A save
  // taken mid-ceremony must not restore an all-ready lobby, or the Set Out phase
  // can auto-advance the moment the last player connects.
  CAMP.TRANSIENT_SETTINGS = Object.freeze([
    "READY", "SELECTIONS", "RESOLVED", "BOND_CONFIRMED", "SLEEP_READY", "SET_OUT_READY",
  ]);

  // ---------------------------------------------------------------------------
  // World setting keys  (registered under MODULE_ID scope)
  // ---------------------------------------------------------------------------
  CAMP.SETTING = Object.freeze({
    PHASE:                "campPhase",
    READY:                "campReady",                // JSON { [userId]: true }
    SELECTIONS:           "campSelections",           // JSON { [actorId]: { locked: key|null, lockedAt: ms|null } }
    RESOLVED:             "campResolved",             // JSON { [actorId]: true }
    BOND_CONFIRMED:       "campBondConfirmed",        // JSON { [userId]: true }
    BOND_SUMMARY:         "campBondSummary",          // JSON { [actorId]: BondSummaryEntry }
    SLEEP_READY:          "campSleepReady",           // JSON { [userId]: true }
    SET_OUT_READY:        "campSetOutReady",          // JSON { [userId]: true }
    EXPLORATION_DEBUFFS:  "campExplorationDebuffs",   // JSON { [actorId]: { halfRest: true } }
    SAVE_CHOICE:          "campSaveChoice",           // JSON RestSaveChoice (below)
    RETURN_POINT:         "campReturnPoint",          // JSON ReturnPoint (below) — where Set Out goes
  });

  // RETURN_POINT shape — where the party entered camp from. Recorded on entry
  // (dungeon camp tile, or a teleport into a camp-mode scene), consumed by Set
  // Out. Saved with campState, so it survives Save → title → Load.
  //   { sceneId, x, y, actorId, via, campSceneId, at }
  //   x, y = CENTRE of the party token where it stood.

  // SAVE_CHOICE shape — the outcome of the rest-time save leg. Written by the
  // primary GM, read by every client's spectator panel and by the title prompt
  // (which warns when the session was never written to a slot).
  //   { asked: bool, save: bool|null, slotId: int|null,
  //     ok: bool|null, label: string|null, error: string|null }
  CAMP.SAVE_CHOICE_EMPTY = Object.freeze({
    asked: false, save: null, slotId: null, ok: null, label: null, error: null,
  });

  // ---------------------------------------------------------------------------
  // Socket
  // ---------------------------------------------------------------------------
  CAMP.SOCKET_CH = `module.${CAMP.MODULE_ID}`;
  CAMP.MSG = Object.freeze({
    // Client → GM requests
    TOGGLE_READY:       "CAMP_TOGGLE_READY",
    LOCK_ACTIVITY:      "CAMP_LOCK_ACTIVITY",
    UNLOCK_ACTIVITY:    "CAMP_UNLOCK_ACTIVITY",
    CONFIRM_BOND:       "CAMP_CONFIRM_BOND",
    UNCONFIRM_BOND:     "CAMP_UNCONFIRM_BOND",
    ACTIVITY_DONE:      "CAMP_ACTIVITY_DONE",
    RESOLVE_RESYNC:     "CAMP_RESOLVE_RESYNC",        // reloaded client → primary GM
    RESOLVE_REPLAY:     "CAMP_RESOLVE_REPLAY",        // primary GM → that client
    TOGGLE_SLEEP:       "CAMP_TOGGLE_SLEEP",
    TOGGLE_SET_OUT:     "CAMP_TOGGLE_SET_OUT",
    RECORD_RETURN:      "CAMP_RECORD_RETURN",         // any → GM { point } (entry hook ran off the GM)
    SCREEN_FADE:        "CAMP_SCREEN_FADE",           // primary GM → all { dark: bool } (Short Rest)
    // Ephemeral broadcast (any → all)
    HOVER_ACTIVITY:     "CAMP_HOVER_ACTIVITY",
    // Rest-time save ceremony — the primary GM drives, everyone else watches.
    // Phase changes and SAVE_CHOICE carry the state; this only mirrors the
    // cursor so the spectator panel feels alive while the GM decides.
    REST_FOCUS:         "CAMP_REST_FOCUS",            // primary GM → all { choice: "yes"|"no" }
    // Minigame spectator channel (camp-minigame-sync.js, CAMP.MG)
    MG_EVENT:           "CAMP_MG_EVENT",              // player → all { g, a, k, d } live game event
    MG_SYNC_REQ:        "CAMP_MG_SYNC_REQ",           // reloaded client → all { userId }
    MG_SYNC:            "CAMP_MG_SYNC",               // player → that client { userId, g, a, start, snap }
    // Exploration roulette (GM → all, owner → GM)
    EXPLORATION_START:   "CAMP_EXPLORATION_START",
    EXPLORATION_RESULT:  "CAMP_EXPLORATION_RESULT",
    EXPLORATION_PROCEED: "CAMP_EXPLORATION_PROCEED",
    EXPLORATION_DONE:    "CAMP_EXPLORATION_DONE",
    // Cartography Snake minigame
    CARTOGRAPHY_START:   "CAMP_CARTOGRAPHY_START",    // GM → all
    CARTOGRAPHY_RESULT:  "CAMP_CARTOGRAPHY_RESULT",   // owner → GM (score+hits) / GM → all (charges)
    CARTOGRAPHY_PROCEED: "CAMP_CARTOGRAPHY_PROCEED",  // owner → GM
    CARTOGRAPHY_DONE:    "CAMP_CARTOGRAPHY_DONE",     // GM → all
    CARTOGRAPHY_BEGIN:   "CAMP_CARTOGRAPHY_BEGIN",    // owner → all (Click to Begin)
    CARTOGRAPHY_TICK:    "CAMP_CARTOGRAPHY_TICK",     // owner → all (spectator grid sync)
    // Combat Lesson minigame
    COMBAT_LESSON_START:   "CAMP_COMBAT_LESSON_START",
    COMBAT_LESSON_TARGET:  "CAMP_COMBAT_LESSON_TARGET",   // owner → GM (ally chosen)
    COMBAT_LESSON_RESULT:  "CAMP_COMBAT_LESSON_RESULT",   // GM → all (roll totals + bonus)
    COMBAT_LESSON_PROCEED: "CAMP_COMBAT_LESSON_PROCEED",  // owner → GM
    COMBAT_LESSON_DONE:    "CAMP_COMBAT_LESSON_DONE",
    // Daydream minigame (Counting Sheep)
    DAYDREAM_START:           "CAMP_DAYDREAM_START",
    DAYDREAM_BEGIN:           "CAMP_DAYDREAM_BEGIN",           // owner → all clients (begin trigger; starts spectator countdown)
    DAYDREAM_HIT:             "CAMP_DAYDREAM_HIT",             // owner → all clients (SPACE result: success/fail flash on spectators)
    DAYDREAM_RESULT:          "CAMP_DAYDREAM_RESULT",          // owner → GM (score) / GM → all (score+reduction)
    DAYDREAM_PROCEED:         "CAMP_DAYDREAM_PROCEED",         // owner → GM
    DAYDREAM_DONE:            "CAMP_DAYDREAM_DONE",
    // Double Portion minigame
    DOUBLE_PORTION_START:            "CAMP_DOUBLE_PORTION_START",            // GM → all
    DOUBLE_PORTION_TARGET:           "CAMP_DOUBLE_PORTION_TARGET",           // owner → GM (ally chosen)
    DOUBLE_PORTION_MINIGAME:         "CAMP_DOUBLE_PORTION_MINIGAME",         // GM → all (arena phase)
    DOUBLE_PORTION_RESULT:           "CAMP_DOUBLE_PORTION_RESULT",           // owner → GM (score) / GM → all (grade)
    DOUBLE_PORTION_PROCEED:          "CAMP_DOUBLE_PORTION_PROCEED",          // owner → GM
    DOUBLE_PORTION_DONE:             "CAMP_DOUBLE_PORTION_DONE",             // GM → all
    DOUBLE_PORTION_GAME_STATE:       "CAMP_DOUBLE_PORTION_GAME_STATE",       // owner → all clients (grid+order sync on start + each drop)
    // Massage minigame (Hot-and-Cold grid)
    MASSAGE_START:    "CAMP_MASSAGE_START",    // GM → all (show ally-picker)
    MASSAGE_TARGET:   "CAMP_MASSAGE_TARGET",   // owner → GM (ally chosen)
    MASSAGE_MINIGAME: "CAMP_MASSAGE_MINIGAME", // GM → all (show arena)
    MASSAGE_BEGIN:    "CAMP_MASSAGE_BEGIN",    // owner → all (Click to Begin; starts spectator countdown)
    MASSAGE_HIT:      "CAMP_MASSAGE_HIT",      // owner → all (per-click: cell + proximity + score + newSpot)
    MASSAGE_RESULT:   "CAMP_MASSAGE_RESULT",   // owner → GM (score) / GM → all (score + reduction)
    MASSAGE_PROCEED:  "CAMP_MASSAGE_PROCEED",  // owner → GM
    MASSAGE_DONE:     "CAMP_MASSAGE_DONE",     // GM → all
    // Training minigame (Timing Gauge)
    TRAINING_START:            "CAMP_TRAINING_START",            // GM → all clients
    TRAINING_BEGIN:            "CAMP_TRAINING_BEGIN",            // owner → all (Click to Begin; starts spectator countdown)
    TRAINING_HIT:              "CAMP_TRAINING_HIT",              // owner → all (SPACE result: { hit, perfect, miss, pointerPx, sweetSpotPx, combo, score })
    TRAINING_RESULT:           "CAMP_TRAINING_RESULT",           // owner → GM (score) / GM → all (score + charges)
    TRAINING_PROCEED:          "CAMP_TRAINING_PROCEED",          // owner → GM
    TRAINING_DONE:             "CAMP_TRAINING_DONE",             // GM → all
    // Sleep Soundly minigame (Radial Dream Protector)
    SLEEP_SOUNDLY_START:   "CAMP_SLEEP_SOUNDLY_START",   // GM → all clients
    SLEEP_SOUNDLY_BEGIN:   "CAMP_SLEEP_SOUNDLY_BEGIN",   // owner → all (Click to Begin; broadcasts RNG seed)
    SLEEP_SOUNDLY_HIT:     "CAMP_SLEEP_SOUNDLY_HIT",     // owner → all (object clicked: { actorId, objId, hitType })
    SLEEP_SOUNDLY_RESULT:  "CAMP_SLEEP_SOUNDLY_RESULT",  // owner → GM (score) / GM → all (score + charges)
    SLEEP_SOUNDLY_PROCEED: "CAMP_SLEEP_SOUNDLY_PROCEED", // owner → GM
    SLEEP_SOUNDLY_DONE:    "CAMP_SLEEP_SOUNDLY_DONE",    // GM → all
    // Gathering minigame (4×4 grid ingredient collector)
    GATHERING_START:      "CAMP_GATHERING_START",       // GM → all
    GATHERING_BEGIN:      "CAMP_GATHERING_BEGIN",        // owner → all (Click to Begin; syncs countdown)
    GATHERING_GAME_STATE: "CAMP_GATHERING_GAME_STATE",  // owner → all (per-move: playerPos + ingredients + score)
    GATHERING_RESULT:     "CAMP_GATHERING_RESULT",       // owner → GM (score+taste) / GM → all (grade+taste)
    GATHERING_PROCEED:    "CAMP_GATHERING_PROCEED",      // owner → GM
    GATHERING_DONE:       "CAMP_GATHERING_DONE",         // GM → all
    // Magic Lesson minigame
    MAGIC_LESSON_START:    "CAMP_MAGIC_LESSON_START",    // GM → all (show ally picker)
    MAGIC_LESSON_TARGET:   "CAMP_MAGIC_LESSON_TARGET",   // owner → GM (ally chosen)
    MAGIC_LESSON_SPELL:    "CAMP_MAGIC_LESSON_SPELL",    // owner → GM (spell chosen)
    MAGIC_LESSON_RESULT:   "CAMP_MAGIC_LESSON_RESULT",   // GM → all (3 payload shapes: spell-pick / rolling / reveal)
    MAGIC_LESSON_PROCEED:  "CAMP_MAGIC_LESSON_PROCEED",  // owner → GM
    MAGIC_LESSON_DONE:     "CAMP_MAGIC_LESSON_DONE",     // GM → all
    // Midnight Oil minigame (Lamp Keeper)
    MIDNIGHT_OIL_START:   "CAMP_MIDNIGHT_OIL_START",   // GM → all
    MIDNIGHT_OIL_BEGIN:   "CAMP_MIDNIGHT_OIL_BEGIN",   // owner → all (Click to Begin; starts spectator countdown)
    MIDNIGHT_OIL_STATE:   "CAMP_MIDNIGHT_OIL_STATE",   // owner → all (lamp state change: bright/flickering/relighting/extinguished)
    MIDNIGHT_OIL_RESULT:  "CAMP_MIDNIGHT_OIL_RESULT",  // owner → GM (score data) / GM → all (score + label)
    MIDNIGHT_OIL_PROCEED: "CAMP_MIDNIGHT_OIL_PROCEED", // owner → GM
    MIDNIGHT_OIL_DONE:    "CAMP_MIDNIGHT_OIL_DONE",    // GM → all
    // Pep Talk minigame (Pop Quiz)
    PEP_TALK_START:               "CAMP_PEP_TALK_START",               // GM → all (show ally picker)
    PEP_TALK_TARGET:              "CAMP_PEP_TALK_TARGET",               // owner → GM (ally chosen)
    PEP_TALK_QUIZ_BUILD:          "CAMP_PEP_TALK_QUIZ_BUILD",           // GM → all (quiz-builder phase)
    PEP_TALK_QUIZ_READY:          "CAMP_PEP_TALK_QUIZ_READY",           // target's owner → GM (3 topics submitted)
    PEP_TALK_QUESTION:            "CAMP_PEP_TALK_QUESTION",             // GM → all (reveal one question)
    PEP_TALK_ANSWER:              "CAMP_PEP_TALK_ANSWER",               // owner → all (choice index; spectator sync)
    PEP_TALK_Q_RESULT:            "CAMP_PEP_TALK_Q_RESULT",             // GM → all (pts + reaction tier)
    PEP_TALK_RESULT:              "CAMP_PEP_TALK_RESULT",               // GM → all (final score + grade)
    PEP_TALK_PROCEED:             "CAMP_PEP_TALK_PROCEED",              // owner → GM
    PEP_TALK_DONE:                "CAMP_PEP_TALK_DONE",                 // GM → all
    // Martial Practice minigame (Fruit Ninja)
    MARTIAL_PRACTICE_START:   "CAMP_MARTIAL_PRACTICE_START",   // GM → all clients
    MARTIAL_PRACTICE_BEGIN:   "CAMP_MARTIAL_PRACTICE_BEGIN",   // owner → all (Click to Begin; broadcasts RNG seed)
    MARTIAL_PRACTICE_SLASH:   "CAMP_MARTIAL_PRACTICE_SLASH",   // owner → all (slash event: { actorId, hitIds, isBomb, slashScore })
    MARTIAL_PRACTICE_RESULT:  "CAMP_MARTIAL_PRACTICE_RESULT",  // owner → GM (score) / GM → all (score + uses)
    MARTIAL_PRACTICE_PROCEED: "CAMP_MARTIAL_PRACTICE_PROCEED", // owner → GM
    MARTIAL_PRACTICE_DONE:    "CAMP_MARTIAL_PRACTICE_DONE",    // GM → all
    // Fishing minigame (Stardew-style two-phase)
    FISHING_START:   "CAMP_FISHING_START",   // GM → all (show UI; payload: actorId, actorName)
    FISHING_BEGIN:   "CAMP_FISHING_BEGIN",   // owner → all (Click to Begin; spectator gauge starts)
    FISHING_CAST:    "CAMP_FISHING_CAST",    // owner → all (cast result: { actorId, strength, perfect })
    FISHING_HIT:     "CAMP_FISHING_HIT",     // owner → all (battle heartbeat: { actorId, fishY, barY, fishHp, inZone })
    FISHING_RESULT:  "CAMP_FISHING_RESULT",  // owner → GM (round done) / GM → all (round+fishName+round#)
    FISHING_NEXT_ROUND: "CAMP_FISHING_NEXT_ROUND", // GM → all (start cast for round 2/3: { actorId, round, totalRounds })
    FISHING_LURE:    "CAMP_FISHING_LURE",    // owner → all (v2 lure + end-animation events: { actorId, ev, … })
    FISHING_CONTINUE: "CAMP_FISHING_CONTINUE", // owner → GM (v2: next round after the result window)
    FISHING_PROCEED: "CAMP_FISHING_PROCEED", // owner → GM
    FISHING_DONE:    "CAMP_FISHING_DONE",    // GM → all
    // Planning minigame (Pairing Quiz)
    PLANNING_START:        "CAMP_PLANNING_START",        // GM → all (ally picker)
    PLANNING_TARGET:       "CAMP_PLANNING_TARGET",       // owner → GM (ally chosen)
    PLANNING_ARENA:        "CAMP_PLANNING_ARENA",        // GM → all (show arena frame)
    PLANNING_QUESTION:     "CAMP_PLANNING_QUESTION",     // GM → all (show question q)
    PLANNING_PICK_OWNER:   "CAMP_PLANNING_PICK_OWNER",   // owner → GM (hidden pick for q)
    PLANNING_PICK_TARGET:  "CAMP_PLANNING_PICK_TARGET",  // target's owner → GM (hidden pick for q)
    PLANNING_REVEAL:       "CAMP_PLANNING_REVEAL",       // GM → all (reveal q: both picks + match + score)
    PLANNING_RESULT:       "CAMP_PLANNING_RESULT",       // GM → all (final matchCount + bonus)
    PLANNING_PROCEED:      "CAMP_PLANNING_PROCEED",      // owner → GM
    PLANNING_DONE:         "CAMP_PLANNING_DONE",         // GM → all
    // Curse minigame (Straw Doll Hex)
    CURSE_START:   "CAMP_CURSE_START",   // GM → all clients
    CURSE_BEGIN:   "CAMP_CURSE_BEGIN",   // owner → all (Click to Begin; starts spectator countdown)
    CURSE_HIT:     "CAMP_CURSE_HIT",     // owner → all (per-key press: { actorId, success, perfect })
    CURSE_RESULT:  "CAMP_CURSE_RESULT",  // owner → GM (score) / GM → all (score + tier)
    CURSE_PROCEED: "CAMP_CURSE_PROCEED", // owner → GM
    CURSE_DONE:    "CAMP_CURSE_DONE",    // GM → all
  });

  // ---------------------------------------------------------------------------
  // Activity definitions  (metadata only — execute() lives in each activity file)
  //
  // requiredClass: "any"              → available to everyone
  //               "Foo"               → single class (case-insensitive)
  //               ["Foo", "Bar", …]  → available if actor has ANY of these classes
  // ---------------------------------------------------------------------------
  CAMP.ACTIVITY_DEFS = [
    {
      key:           "camp_forge",
      name:          "Camp Forge",
      target:        "Yourself",
      icon:          "fas fa-hammer",
      requiredClass: ["Merchant", "Tinkerer", "Pilot"],
      desc:          "Attune any number of sockets on one piece of your own gear for free, or craft one item from your camp Blueprints.",
    },
    {
      key:           "cartography",
      name:          "Cartography",
      target:        "Yourself",
      icon:          "fas fa-map",
      requiredClass: ["Wayfarer", "Rogue", "Merchant", "Pirate", "Hunter", "Loremaster"],
      desc:          "Before the next rest, after your group makes a travel roll, you may reroll the die and keep the new result. You can do this 1 to 3 times, based on your score.",
    },
    {
      key:           "combat_lesson",
      name:          "Combat Lesson",
      target:        "One ally",
      icon:          "fas fa-fist-raised",
      requiredClass: ["Commander", "Weaponmaster", "Sharpshooter", "Guardian", "Darkblade", "Spell Fencer", "Loremaster"],
      desc:          "Once before the next rest, after the target makes an Accuracy Check or Magic Check for an offensive spell, they may add +1 to +5 to the Result. The closer your rolls, the higher the bonus.",
    },
    {
      key:           "curse",
      name:          "Curse",
      target:        "One Villain",
      icon:          "fas fa-skull",
      requiredClass: ["Hexer", "Necromancer"],
      desc:          "Perform dark magic to curse your enemy. The next time a Villain appears before you, in a conflict or not, they are inflicted with a random debuff, or two with a perfect score. This effect lasts until it triggers or until your next rest.",
    },
    {
      key:           "cooking",
      name:          "Cooking",
      target:        "Yourself + up to 3 allies",
      icon:          "fas fa-fire",
      requiredClass: "any",
      desc:          "Cook a delicious meal with your friends whom you share precious bonds with. Meals grant benefits until your next rest.",
    },
    {
      key:           "daydream",
      name:          "Daydream",
      target:        "Yourself",
      icon:          "fas fa-cloud",
      requiredClass: "any",
      desc:          "Once before the next rest, when you take damage or lose Hit Points to an effect, you may reduce that HP loss by 25% to 75%, based on your score.",
    },
    {
      key:           "double_portion",
      name:          "Double Portion",
      target:        "One ally",
      icon:          "fas fa-utensils",
      requiredClass: ["Wayfarer", "Gourmet", "Merchant"],
      desc:          "Once before the next rest, if the target is about to recover Hit Points, they may double the amount recovered, or triple it with a perfect score.",
    },
    {
      key:           "exploration",
      name:          "Exploration",
      target:        "Yourself",
      icon:          "fas fa-search",
      requiredClass: ["Wayfarer", "Rogue", "Pirate", "Hunter", "Floralist"],
      desc:          "Spend your time looking for useful items; describe how, then roll 1d6 to determine what you find.",
    },
    {
      key:           "fishing",
      name:          "Fishing",
      target:        "Yourself",
      icon:          "fas fa-fish",
      requiredClass: "any",
      desc:          "Cast your line into the nearest body of water and wait for a bite. Describe where you fish and how, then roll 1d6 to see what you catch.",
    },
    {
      key:           "gathering",
      name:          "Gathering",
      target:        "Yourself",
      icon:          "fas fa-leaf",
      requiredClass: ["Gourmet", "Merchant", "Hunter", "Floralist"],
      desc:          "Look for ingredients in the area. You find 2 or 3 of them, and choose their taste with an exceptional score.",
    },
    {
      key:           "magic_lesson",
      name:          "Magic Lesson",
      target:        "One ally",
      icon:          "fas fa-magic",
      requiredClass: ["Elementalist", "Entropist", "Spiritist", "Illusionist", "Necromancer", "Spell Fencer", "Loremaster", "Chimerist", "Arcanist", "Symbolist"],
      desc:          "Choose a single spell you know. Before the next rest, the target may cast that spell 1 to 3 times (still paying MP cost and performing checks). The closer your rolls, the more uses.",
    },
    {
      key:           "martial_practice",
      name:          "Martial Practice",
      target:        "Yourself",
      icon:          "fas fa-dumbbell",
      requiredClass: ["Weaponmaster", "Sharpshooter", "Darkblade", "Guardian", "Fury"],
      desc:          "Once before the next rest, when you perform an attack, you may grant that attack multi (2) to multi (4), based on your score.",
    },
    {
      key:           "massage",
      name:          "Massage",
      target:        "One ally",
      icon:          "fas fa-hand-paper",
      requiredClass: "any",
      desc:          "Once before the next rest, if the target is about to pay a Mind Point cost, they may reduce it by 25% to 75%, based on your score. Cannot apply to a Ritual's MP cost.",
    },
    {
      key:           "meditate",
      name:          "Meditate",
      target:        "Yourself",
      icon:          "fas fa-yin-yang",
      requiredClass: ["Monk", "Invoker"],
      desc:          "Still your mind and calm your spirit through quiet contemplation. Once before the next rest, when you spend MP, you may reduce that cost by 30 (to a minimum of 0).",
    },
    {
      key:           "sewing_table",
      name:          "Sewing Table",
      target:        "Yourself",
      icon:          "fas fa-cut",
      requiredClass: "Tailor",
      desc:          "Tailor-Made: unpick a quality from one of your items and sew it onto another of the same type with none. The new item becomes Rare and is worth more. Once per rest.",
    },
    {
      key:           "mending",
      name:          "Mending",
      target:        "One ally",
      icon:          "fas fa-band-aid",
      requiredClass: ["Spiritist", "Tailor", "Wayfarer"],
      desc:          "Tend to your ally's wounds with careful hands. They gain Shield equal to half their level (rounded down).",
    },
    {
      key:           "midnight_oil",
      name:          "Midnight Oil",
      target:        "Yourself",
      icon:          "fas fa-scroll",
      requiredClass: ["Tinkerer", "Merchant", "Pilot"],
      desc:          "Generate 3 points of progress for a single Project of your choice.",
    },
    {
      key:           "pep_talk",
      name:          "Pep Talk",
      target:        "One ally",
      icon:          "fas fa-comment",
      requiredClass: ["Orator", "Dancer", "Loremaster", "Chanter", "Commander"],
      desc:          "Once before the next rest, if the target is about to recover Mind Points, they may multiply the amount recovered by 1.5 to 3, based on your answers.",
    },
    {
      key:           "planning",
      name:          "Planning",
      target:        "One ally",
      icon:          "fas fa-chess",
      requiredClass: ["Commander", "Loremaster"],
      desc:          "Once before the next rest, after the target performs a Group Check as leader or a Check to examine someone/something, they may add +3 to +6 to the Result, based on how many choices you share.",
    },
    {
      key:           "sing",
      name:          "Sing",
      target:        "One ally",
      icon:          "fas fa-music",
      requiredClass: ["Chanter", "Dancer"],
      desc:          "Sing an inspiring song for an ally. Choose one attribute (DEX, INS, MIG, or WLP); the target's chosen attribute increases by one stage until the end of their next rest.",
    },
    {
      key:           "sleep_soundly",
      name:          "Sleep Soundly",
      target:        "Yourself",
      icon:          "fas fa-bed",
      requiredClass: "any",
      desc:          "Before the next rest, you may perform an additional action on your turn during a conflict scene. This action must be Equipment, Hinder, or Inventory. You can do this 1 to 3 times, based on your score.",
    },
    {
      key:           "training",
      name:          "Training",
      target:        "Yourself",
      icon:          "fas fa-shield-alt",
      requiredClass: "any",
      desc:          "Before the next rest, if you are about to suffer one or more status effects from the same source, you may instead choose to suffer none of them. You can do this 1 to 3 times, based on your score. Does not work on status effects you cause yourself.",
    },
  ];

  // ---------------------------------------------------------------------------
  // Class gate utility
  // requiredClass can be "any", a single string, or an array of strings.
  // Returns true if the actor has ANY of the required classes.
  // Reads class_list from actor.system.props (CSB dynamic table).
  // Each row: { $deleted: bool, class_name: string, level: string, benefit: string }
  // ---------------------------------------------------------------------------
  // Sheets write some names as two words ("Dark Blade", "Weapon Master").
  const className = (v) => String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  CAMP.actorHasClass = function(actor, requiredClass) {
    if (!requiredClass) return true;
    const classes = Array.isArray(requiredClass) ? requiredClass : [requiredClass];
    if (classes.every(c => !c || c === "any")) return true;
    const classList = actor?.system?.props?.class_list ?? {};
    const actorClasses = Object.values(classList)
      .filter(row => !row?.$deleted)
      .map(row => className(row.class_name));
    return classes.some(req => actorClasses.includes(className(req)));
  };

  // ---------------------------------------------------------------------------
  // Bond emotion options
  // ---------------------------------------------------------------------------
  CAMP.EMOTIONS = ["", "Admiration", "Inferiority", "Affection", "Mistrust", "Loyalty", "Hatred"];

  console.debug(CAMP.TAG, "Constants loaded.");
})();
