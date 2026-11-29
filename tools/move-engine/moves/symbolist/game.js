// ═════════ Symbolist · GAME-ONLY part: the held mark is drawn by battle-director/symbol-mark.js, and the free attack's two halves
// (the approved "Symbolism · free attack" is one move on the page; in the game the weapon's own attack animation sits between them).
const symMark = () => {}, symUnmark = () => {}, symMarkPulse = () => {};
// first half: sweep + paint + load the weapon (beats 2-3 of inscribe_shot)
def("g_load", { status: "approved", boss: "core", name: "Symbolism · load the weapon", icon: "forbiddance", tag: "game half", tune: SK.inscribe_shot.tune, beats: SK.inscribe_shot.beats.slice(1, 3) });
// second half: the stamp on each enemy hit (beat 4's landing)
def("g_stamp", { status: "approved", boss: "core", name: "Symbolism · stamp", icon: "forbiddance", tag: "game half", tune: SK.inscribe_shot.tune,
  beats: [{ name: "Stamp", gate: true, run: async (C) => { const k = symKey(C); await Promise.all(TARGETS.map(async (_, i) => { await wait(i * tv(C, "gap")); await symStamp(C, moveTarget(i), k); })); await wait(tv(C, "tail")); } }] });
