// ═════════ Tailor (custom class) — family head. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover, before tailor.js. Prefix tl*. No floating text, no cut-ins.
Object.assign(GROUPS, { tlr: "Tailor · the Model, Life Threads, the Heroics" });
const TF_PAGE = typeof CASTER === "undefined";
const tfStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
