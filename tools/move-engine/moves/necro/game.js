// ═════════ Necromancer (Fabula Ultima Bonus 01) · GAME ONLY: the approved moves (head.js + necro.js = the mockup's anim files
// byte for byte, plan page 748dce6d anims.html r2-r3, all 6 approved 2026-12-15) as the game plays them. One module-borne
// script (scripts/necro/necro-anims.js, built by build/necro-anims.js); scripts/necro/necro-anim.js reads the action and hands
// the plan over as the variant (JSON):
//   m     the take: nc_raise | nc_save | nc_gain | nc_rondo | nc_bell | nc_pulse | nc_speak (r4, the action's own take)
//   any page tune by its key, a number: gp + sl (nc_save: Grave Points spent, Beyond the Realms SL), src (nc_gain: 0 Beyond,
//         1 Fear Is the Key), opt (nc_bell: 0 extra damage, 1 Shaken), mode (nc_pulse: 0 on, 1 off)
// Targets: the play's own (TARGETS): nc_raise the corpse, nc_gain the creature the wisp leaves, nc_rondo the first target then
// every other creature the spell spread to, nc_bell the creature the spell hit; nc_save / nc_pulse none.
// The page's stand-in beats ("Stand-in · …") never play here; the page-only resets sit behind TF_PAGE.
const NC_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
const ncBoard = () => ({ name: "the board", run: async (C) => { for (const [k, v] of Object.entries(NC_GV)) if (k !== "m" && typeof v === "number" && Number.isFinite(v)) C.cfg[k] = v; } });
const ncStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const ncT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [ncBoard(), ...ncStrip(S.beats)] }; };
const NC_KEYS = ["nc_raise", "nc_save", "nc_gain", "nc_rondo", "nc_bell", "nc_pulse", "nc_speak"];
def("nc_play", (() => { const m = String(NC_GV.m || ""); return (NC_KEYS.includes(m) && ncT(m)) || { name: "nothing (game)", beats: [] }; })());
