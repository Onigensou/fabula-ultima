// ============================================================================
// Mystery of Mistilteinn system tutorials (Mistilteinn worlds only).
//
// "skill-check": the first Check of the game, CS001 section G (the dodge from the
// tentacle). Text exactly as the approved CS001 mockup r17 (opening.js TUTS), card
// look as the tutorial battle's (free-the-carriage.js: text-only, System tutorial).
// Opened by the event row Show Tutorial { tutorial: "skill-check" }.
//
// "contest-check": the first Contest of the game (pressing Mary at the inn, spec
// 2026-12-27 inn + Mayor r2). Opened by the Run Contest row's own Tutorial field, so the
// Contest window is already up and each page can spotlight the part it explains. The card
// sits low and above the window (cr-contest-hud.js z-index 100010).
// ============================================================================

import { registerTutorial } from "./system-tutorial.js";

const KICKER = "System tutorial";
const ACCENT = "#b3261e";

export const MISTILTEINN_TUTORIALS = {
  "skill-check": ["Skill Checks", [
    "Sometimes the story asks you for a **Check**. Here: dodge the tentacle with **DEX + INS**.",
    "Roll both dice. If the total reaches the **Difficulty Level (DL)**, you succeed.",
    "Not good enough? Spend a **Fabula Point** to **Invoke** a Trait (reroll) or a Bond (add to the total), then **Confirm**.",
  ]],
  "contest-check": ["Contest Checks", [
    "Sometimes it's you against somebody else. That's a **Contest Check**: both sides roll, and the higher total wins.",
    "Here, you and Mary both roll **INS + WLP**.",
    "Falling short? You can still spend a **Fabula Point** to **Invoke** a Trait or a Bond before you **Accept** the result.",
  ], { place: "bottom", zIndex: 100020, spotlight: ["contest-sides", "contest-attributes", "contest-points"] }],
  // The first field map with monsters (time-system/field-monsters.js shows it once per party).
  // Text exactly as the approved field monster mockup r1-r3 (binder qa/mockups/field-r1, TUT).
  "field-monsters": ["Field Monsters", [
    "Monsters roam the field. **Touch one** to begin a battle.",
    "Approach an unsuspecting monster **from behind** to gain the advantage.",
    "Watch your back! A monster chasing you can **ambush** you.",
  ]],
};

/** The card for one entry: [title, page texts, { spotlight: one per page, ...card options }?]. */
export function tutorialDef(id) {
  const [title, pages, { spotlight = [], ...card } = {}] = MISTILTEINN_TUTORIALS[id];
  return { kicker: KICKER, title, accent: ACCENT, textOnly: true, ...card,
    pages: pages.map((text, i) => ({ text, ...(spotlight[i] ? { spotlight: spotlight[i] } : {}) })) };
}

globalThis.Hooks?.once?.("init", () => {
  try {
    if (!globalThis.FU?.GameProfile?.is?.("mistilteinn")) return;
    for (const id of Object.keys(MISTILTEINN_TUTORIALS)) registerTutorial(id, tutorialDef(id));
  } catch (e) { console.warn("[FU][SystemTutorial] Mistilteinn tutorials failed to register", e); }
});
