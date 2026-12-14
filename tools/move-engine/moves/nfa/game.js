// ═════════ Floralist · Invoker · Merchant · GAME ONLY: the approved moves (head.js + floralist.js + invoker.js + merchant.js,
// mockup r8 / anims r2, all 25 approved 2026-12-15) as the game plays them. One module-borne script
// (scripts/nfa/nfa-anims.js, built by build/nfa-anims.js) for every take; scripts/nfa/nfa-anim.js hands the take and its
// switches over as the variant (JSON, read by head.js NF_GV):
//   k      the take: one of the 25 mockup keys (fl_* / iv_* / me_*), or a game split below
//   every other key is the mockup's own switch (seed, t, el, st, ws, ally, mode, tree, greater, same, first, n, dish, wake…)
// Targets are the play's own targets, in order (TARGETS): the foes a foe take hits, the allies an ally take reaches. The
// caster is never in an ally list (the takes add her themselves).
// Game-only switches:
//   from   fl_graft: the old seed's id (the mockup's "Old seed" slider)
// Splits (more than one moment in the game where the page had one take):
//   me_nap        the nap: sit, snore, recovery, the Z's fade at the end (wake 0 unless the variant says wake: 1)
//   me_nap_wake   a hit wakes him later: only the Wake beat (the jolt, the Z's pop, the veil snaps off)
// Approved sliders = the move defaults.
const NF_TAKE = String((NF_GV && NF_GV.k) || "");
const nfBoard = (o) => ({ name: "the board", run: async (C) => { Object.assign(C.cfg, o || {}); } });
const nfT = (key, o, post) => { const S = SK[key]; return { ...S, name: S.name + " (game)", beats: [nfBoard(o), ...S.beats, ...(post || [])] }; };
// the takes that need a target on the board (a foe to hit or an ally to reach): without one the play is empty
const NF_NEEDS = new Set(["fl_iris", "fl_hook", "fl_ward", "fl_carn", "iv_blast", "iv_hex", "iv_restore", "iv_strike", "iv_drain", "iv_bend", "iv_ripples", "me_expire", "me_stock"]);
const nfNeeds = (k) => NF_NEEDS.has(k) || (k === "fl_status" && !((NF_GV && +NF_GV.t) >= 2)) || (k === "fl_gaz" && !((NF_GV && +NF_GV.t) >= 3))
  || (k === "fl_leave" && NF_GV && +NF_GV.tree === 1) || (k === "iv_five" && NF_GV && +NF_GV.ally === 1);

const NF_TAKES = {
  fl_graft: () => nfT("fl_graft", NF_GV && FL_SEEDS[NF_GV.from] ? { from: FL_IDS.indexOf(NF_GV.from) } : null),
  me_nap: () => nfT("me_nap", NF_GV && NF_GV.wake != null ? null : { wake: 0 }),
  me_nap_wake: () => { const S = SK.me_nap; return { ...S, name: "Power Nap (game: woken by a hit)", beats: [nfBoard({ wake: 1 }),
    { name: "asleep", run: async (C) => { C.veil = { on: 1 }; C.zOn = false; } }, S.beats[S.beats.length - 1]] }; },
  none: () => ({ name: "nothing (game)", beats: [] }),
};
def("nf_play", (() => {
  const k = NF_TAKE;
  if (!SK[k] && !NF_TAKES[k]) return NF_TAKES.none();
  if (nfNeeds(k === "me_nap_wake" ? "me_nap" : k) && !TARGETS.length) return NF_TAKES.none();
  return (NF_TAKES[k] || (() => nfT(k)))();
})());
