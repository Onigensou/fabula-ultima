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
    "Sometimes the story asks you for a <em>Check</em>. Here: dodge the tentacle with <em>DEX + INS</em>.",
    "Roll both dice. If the total reaches the <em>Difficulty Level (DL)</em>, you succeed.",
    "Not good enough? Spend a <em>Fabula Point</em> to <em>Invoke</em> a Trait (reroll) or a Bond (add to the total), then <em>Confirm</em>.",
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
