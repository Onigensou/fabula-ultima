// Door sound on map changes: an event's Change Scene between an indoor and an outdoor map plays the door sound once
// on every client as the curtain closes (Oni 12-27: "Add the door sfx as a teleporter sounds when entering from an
// outdoor map to indoor map too"). Plain logic here (node-testable); event-rows-story.js plays it.
//
// Indoor or outdoor, from what the scene already carries:
//   flags.fabula-ultima-companion.mapSpace = "indoor" | "outdoor" | "none"   explicit (none = never a door sound)
//   else flags.<mod>.paintedLook: interior: true -> indoor, otherwise outdoor (every Mistilteinn town / field map)
//   else flags.<mod>.sky = "indoor" | "outdoor" (time-system sky; "painted" says nothing)
//   else unknown -> no door sound (Dragonslayer, battle maps, title, theatre scenes)
//
// When (row field doorSound on Change Scene: "auto" default, "on", "off"):
//   on    always (a cutscene cut that should sound like a door)
//   off   never
//   auto  only a walk through a door: indoor <-> outdoor, the event is not staging the screen (no game HUD hidden,
//         fade, letterbox or freeze: those are cutscenes), not a theatre arrival, and the event did not just play its
//         own sound (the town doors' "Play Sound Door1" row before the move stays the one sound).
// Map-edge walks between two outdoor maps, and indoor rooms (a guest room, upstairs), stay silent.
(() => {
  const MOD = "fabula-ultima-companion";
  const DOOR_SFX = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Door1.ogg";
  const DOOR_VOLUME = 0.5;            // as the town / interior builders' door rows
  const RECENT_SOUND_MS = 3000;       // a Play Sound this close before the move is the door's own sound

  function spaceOf(scene) {
    const f = scene?.flags?.[MOD] ?? {};
    const own = String(f.mapSpace ?? "").trim().toLowerCase();
    if (own === "indoor" || own === "outdoor" || own === "none") return own;
    const look = f.paintedLook;
    if (look && look.v === 1 && Array.isArray(look.variants) && look.variants.length) return look.interior === true ? "indoor" : "outdoor";
    const sky = String(f.sky ?? "").trim();
    if (sky === "indoor" || sky === "outdoor") return sky;
    return null;
  }

  const modeOf = (row) => {
    const m = String(row?.doorSound ?? "auto").trim().toLowerCase();
    return m === "on" || m === "off" ? m : "auto";
  };

  /**
   * Should this Change Scene play the door sound? { play, why }.
   * from / to: the scenes; staged: the event has a screen effect up; recentSoundMs: ms since the event's last
   * Play Sound row (null = none).
   */
  function decide({ row, from, to, staged = false, recentSoundMs = null } = {}) {
    const mode = modeOf(row);
    if (mode === "off") return { play: false, why: "row: off" };
    if (mode === "on") return { play: true, why: "row: on" };
    if (row?.arrival === "theatre") return { play: false, why: "theatre arrival" };
    const a = spaceOf(from), b = spaceOf(to);
    if (!a || !b || a === "none" || b === "none") return { play: false, why: `not a door (${a ?? "?"} -> ${b ?? "?"})` };
    if (a === b) return { play: false, why: `${a} -> ${b}` };
    if (staged) return { play: false, why: "cutscene (screen staged)" };
    if (recentSoundMs != null && recentSoundMs >= 0 && recentSoundMs <= RECENT_SOUND_MS) return { play: false, why: "the event played its own sound" };
    return { play: true, why: `${a} -> ${b}` };
  }

  const api = { MOD, DOOR_SFX, DOOR_VOLUME, RECENT_SOUND_MS, spaceOf, modeOf, decide };
  globalThis.oni = globalThis.oni || {};
  globalThis.oni.DoorSound = api;
  if (typeof window !== "undefined") { window.oni = window.oni || globalThis.oni; window.oni.DoorSound = api; }
})();
