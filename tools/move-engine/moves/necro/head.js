// ═════════ Necromancer (Fabula Ultima Bonus 01) — family head. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover, before necro.js. Prefix nc*. No floating text, no cut-ins.
Object.assign(GROUPS, { nec: "Necromancer · Grave Points, the Minion, the Heroics" });
const TF_PAGE = typeof CASTER === "undefined";
const tfStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
