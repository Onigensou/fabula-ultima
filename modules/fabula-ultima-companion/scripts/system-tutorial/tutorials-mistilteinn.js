// ============================================================================
// Mystery of Mistilteinn system tutorials (Mistilteinn worlds only).
//
// "skill-check": the first Check of the game, CS001 section G (the dodge from the
// tentacle). Text exactly as the approved CS001 mockup r17 (opening.js TUTS), card
// look as the tutorial battle's (free-the-carriage.js: text-only, System tutorial).
// Opened by the event row Show Tutorial { tutorial: "skill-check" }.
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
  // The first field map with monsters (time-system/field-monsters.js shows it once per party).
  // Text exactly as the approved field monster mockup r1-r3 (binder qa/mockups/field-r1, TUT).
  "field-monsters": ["Field Monsters", [
    "Monsters roam the field. **Touch one** to begin a battle.",
    "Approach an unsuspecting monster **from behind** to gain the advantage.",
    "Watch your back! A monster chasing you can **ambush** you.",
  ]],
};

globalThis.Hooks?.once?.("init", () => {
  try {
    if (!globalThis.FU?.GameProfile?.is?.("mistilteinn")) return;
    for (const [id, [title, pages]] of Object.entries(MISTILTEINN_TUTORIALS)) {
      registerTutorial(id, { kicker: KICKER, title, accent: ACCENT, textOnly: true, pages: pages.map((text) => ({ text })) });
    }
  } catch (e) { console.warn("[FU][SystemTutorial] Mistilteinn tutorials failed to register", e); }
});
