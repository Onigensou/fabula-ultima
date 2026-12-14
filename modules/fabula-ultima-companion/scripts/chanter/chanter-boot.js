/**
 * Chanter — boot: API, the theme song's end conditions that aren't rows, the music follow-up.
 *   - KO (HP 0) ends the singer's theme song ("die, or fall unconscious").
 *   - The theme's AE deleted (any reason: another key, a turn with no verse, conflict end, KO) → music restored.
 * Rows / lifetimes do the rest ("Verse Sung" ends at the singer's next turn start; Theme Song ends the song at turn end
 * with no verse).
 * API: FUCompanion.api.chanter
 */
import * as R from "./chanter-rules.js";
import * as V from "./chanter-verse.js";

const TAG = "[FU Chanter]";
const isPrimaryGM = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.chanter = {
    rules: R, verseSpec: V.verseSpec, verseProblem: V.verseProblem,
    startTheme: V.startTheme, endTheme: V.endTheme,
    openComposer: async (actor) => (await import("./chanter-composer.js")).openComposer({ spec: V.verseSpec(actor), mirror: false }),
    openClassPage: async (actor) => (await import("./chanter-classpage.js")).openClassPage(actor),
  };
}
Hooks.once("init", () => {
  registerApi();
  import("./chanter-gauge.js").then((m) => m.installGauge()).catch((e) => console.warn(TAG, "gauge", e));
  import("./chanter-watch.js").then((m) => m.installWatch()).catch((e) => console.warn(TAG, "watch", e));
});
Hooks.once("ready", () => {
  import("./chanter-classpage.js").catch((e) => console.warn(TAG, "class page", e));
});

Hooks.on("updateActor", (actor, diff) => {
  if (!isPrimaryGM()) return;
  const hp = foundry.utils.getProperty(diff, "system.props.current_hp");
  if (hp == null || Number(hp) > 0 || !R.playingTheme(actor)) return;
  V.endTheme(actor, "fell unconscious").catch((e) => console.warn(TAG, "theme end on KO", e));
});
Hooks.on("deleteActiveEffect", (effect) => {
  if (!isPrimaryGM() || effect?.name !== R.THEME_AE) return;
  import("./chanter-bgm.js").then((m) => m.themeEnded(effect)).catch((e) => console.warn(TAG, "theme music end", e));
  Hooks.callAll("fuChanterTheme", { op: "end", actorId: effect?.parent?.id ?? null });
});
