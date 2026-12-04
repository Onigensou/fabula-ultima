// token-border-default — every new token hides Foundry's token border (hex-size-support).
//
// The game reads as a JRPG, so the square selection/disposition border is always off
// (user 2026-12-04). Actor prototypes carry flags["hex-size-support"].hideBorder = true,
// but a template that misses it (172 of them did) spawned a bordered token in battle.
// This hook is the safety net: any token created without the flag gets it, whatever
// path created it (battle spawn, summons, scene setup, drag-drop). A token that sets
// hideBorder explicitly (true OR false) is left alone.
Hooks.on("preCreateToken", (doc, data) => {
  try {
    const cur = foundry.utils.getProperty(data, "flags.hex-size-support.hideBorder");
    if (cur !== undefined) return;
    doc.updateSource({ "flags.hex-size-support.hideBorder": true });
  } catch (e) {
    console.warn("token-border-default: could not set hideBorder", e);
  }
});
