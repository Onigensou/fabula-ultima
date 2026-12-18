// ============================================================================
// Camp Activity — Sewing Table (Tailor)
// Target: Yourself
// Effect: Tailor-Made, once per rest: opens the Party Menu's Tailor page on the
//         Sewing Table for the Tailor's player (scripts/tailor/tailor-classpage.js);
//         the activity ends when they close the menu.
// ============================================================================
(() => {
  const CAMP = globalThis.CampSystem ??= {};
  const TAG  = "[CampSystem][SewingTable]";
  Hooks.once("ready", () => {
    CAMP.ActivityRegistry?.register("sewing_table", {
      async execute(actor, _scene) {
        const run = globalThis.FUCompanion?.api?.tailor?.campSewingTable;
        if (typeof run !== "function") {
          console.warn(TAG, "Tailor page not loaded; skipping for", actor?.name);
          ui.notifications?.warn(`${actor?.name ?? "?"}: the Sewing Table isn't available right now.`);
          await new Promise(r => setTimeout(r, 1000));
          return;
        }
        await run(actor);
      },
    });
  });
})();
