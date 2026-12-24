// ============================================================================
// Arrival layout: a map that opens with a one-time cast.
//
// A cutscene can leave people standing on a map (Mystery of Mistilteinn: the
// CS001 arrival on the Southern Approach). They stay exactly where the player
// last saw them, talkable, until the party leaves the map for the first time.
// Then the map's normal (routine) people take over, off screen, and the cast
// never comes back. PM ruling + Oni, 2026-12-25.
//
//   Scene:  flags.fabula-ultima-companion.arrivalLayout =
//             { after: "explorationUnlocked", doneSwitch: "southArrivalLeft" }
//           after       story switch that must be on first (the cutscene is over);
//                       empty = from the start
//           doneSwitch  story switch this map turns on when the layout retires;
//                       the map's routine NPCs wait for it (notFlag in content/time.json)
//   Tokens: flags.fabula-ultima-companion.arrivalCast = true marks the cast
//
// The layout retires (cast hidden, doneSwitch on), primary GM only, when:
//   - another scene becomes the active scene while this one was active (the
//     party really left: a blocked exit or a cancelled change never activates
//     anything, and a reload or a loaded save starts from whatever is active
//     then, so neither counts);
//   - the clock advances while this map is the active scene (fuTimeAdvanced:
//     it fires as the clock changes, under the time-skip transition, the same
//     moment the routine NPCs swap).
// ============================================================================

const MOD = "fabula-ultima-companion";

/** The scene's layout, or null. Plain, for the tests. */
export function readLayout(scene) {
  const l = scene?.flags?.[MOD]?.arrivalLayout;
  const doneSwitch = String(l?.doneSwitch ?? "").trim();
  if (!doneSwitch) return null;
  return { after: String(l?.after ?? "").trim() || null, doneSwitch };
}

/** Is the layout still up (and so due to retire on a leave / time skip)? getSwitch(name) -> bool. */
export function layoutLive(layout, getSwitch) {
  if (!layout) return false;
  if (getSwitch(layout.doneSwitch)) return false;
  return layout.after ? !!getSwitch(layout.after) : true;
}

/** Which scene (if any) the party just left: the one active before, when it differs from the new one. */
export function leftSceneId(prevActiveId, nextActiveId) {
  return prevActiveId && nextActiveId && prevActiveId !== nextActiveId ? prevActiveId : null;
}

/** The cast tokens still shown on a scene. */
export const shownCast = (scene) =>
  (scene?.tokens?.contents ?? []).filter((t) => t?.flags?.[MOD]?.arrivalCast && !t.hidden);

// ── runtime ─────────────────────────────────────────────────────────────────
const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user?.isGM && game.users.activeGM?.id === game.user.id);
const state = () => globalThis.window?.oni?.EventSystem?.GameState ?? globalThis.window?.oni?.GameState ?? null;
const busy = new Set();
let lastActiveId = null;

async function retire(scene, why) {
  const GS = state();
  const layout = readLayout(scene);
  if (!GS || !layout || busy.has(scene.id)) return false;
  if (!layoutLive(layout, (n) => GS.getSwitch(n))) return false;
  busy.add(scene.id);
  try {
    const cast = shownCast(scene);
    if (cast.length) await scene.updateEmbeddedDocuments("Token", cast.map((t) => ({ _id: t.id, hidden: true })), { animate: false });
    await GS.setSwitch(layout.doneSwitch, true);   // the routine NPCs show on this
    console.log(`[ArrivalLayout] ${scene.name}: retired (${why}); ${cast.length} cast hidden, ${layout.doneSwitch} on`);
    return true;
  } finally { busy.delete(scene.id); }
}

if (globalThis.Hooks) {
  Hooks.once("ready", () => { lastActiveId = game.scenes?.active?.id ?? null; });

  Hooks.on("updateScene", (scene, change) => {
    if (change?.active !== true) return;
    const left = leftSceneId(lastActiveId, scene.id);
    lastActiveId = scene.id;
    if (!left || !isPrimary()) return;
    const from = game.scenes.get(left);
    if (from && readLayout(from)) retire(from, `left for ${scene.name}`).catch((e) => console.error("[ArrivalLayout]", e));
  });

  Hooks.on("fuTimeAdvanced", () => {
    if (!isPrimary()) return;
    const here = game.scenes?.active;
    if (here && readLayout(here)) retire(here, "time advanced").catch((e) => console.error("[ArrivalLayout]", e));
  });

  // Console: FU.ArrivalLayout.status()
  Hooks.once("ready", () => {
    globalThis.FU ??= {};
    FU.ArrivalLayout = {
      status: () => game.scenes.filter((s) => readLayout(s)).map((s) => {
        const l = readLayout(s), GS = state();
        return { scene: s.name, ...l, live: GS ? layoutLive(l, (n) => GS.getSwitch(n)) : null, castShown: shownCast(s).length };
      }),
      retire: (sceneName) => { const s = game.scenes.getName(sceneName); return s ? retire(s, "console") : false; },
    };
  });
}
