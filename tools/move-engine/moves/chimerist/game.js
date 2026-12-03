// ═════════ Chimerist · GAME ONLY: the approved moves (moves.js, mockup round 3, approved 2026-12-03) as the game plays them.
// The play's variant picks one (build/chimerist-anims.js byVariant):
//   eye           the Spell Mimic prompt opens: learn's "The eye" beat, then the board HOLDS (dim, lean) until the answer
//   result        the answer: learn's beats 1-4 (forget one, slips away, helix + essence, imprint), or the page's Not now fade
//   echo          a learned spell is cast: echoIn, then the board holds the ghost while the monster's OWN animation plays from
//                 the Chimerist (BD runs it, unchanged), until that animation reaches its hit; then echoOut
//   consume / pathogenesis   the class skills, without their page stand-in beat (the spell's hit is the game's own)
// The play's cfg (ME_CFG), set by scripts/chimerist/mimic-anim.js:
//   tune        the move's options (learn: sp, el, cap; echo: the ECHO_TUNE defaults)
//   outcome     result: "pass" | "fail" | "skip"
//   elRgb       result: the motes' colour for an element the page has none for (its species colour)
//   holdHook    the hook that releases the hold (eye: the result's first frame; echo: the monster animation's hit)
//   releaseHook result: fired on its first frame, releases the eye
//   readyHook   echo: fired when the ghost is up (the monster's animation starts there)
//   echoSrc, echoRgb, echoNative   echo: the source creature's token art, its species colour, the art's own facing (-1 = left)
const mmCfg = () => ME_CFG || {};
const mmHold = (maxMs) => ({ name: "hold (until the game says)", run: async () => { await moveHold(mmCfg().holdHook || null, { maxMs }); } });

// the prompt opens: her gaze locks on the creature, the board stays dimmed while the drawer is up
def("mm_eye", { boss: "mimic", name: "Spell Mimic · the eye (game)", tag: "", tune: SK.learn.tune, beats: [SK.learn.beats[0], mmHold(31 * 60 * 1000)] });

// the answer. Starts where the eye left the board (dim, lean), and releases the eye on its first frame.
def("mm_result", { boss: "mimic", name: "Spell Mimic · the answer (game)", tag: "", tune: SK.learn.tune, beats: [
  { name: "from the prompt", run: async (C) => { const K = mmCfg(), o = K.outcome, a = WA();
    C.fail = o === "fail" ? "fail" : o === "skip" ? "skip" : null;
    if (K.elRgb) { CH_EL.fire[1] = K.elRgb; C.cfg.el = 0; }
    SCR.dimC = "#06040a"; SCR.dim = tv(C, "dim") / 100; a.rot = 5 * a.baseFlip;
    if (K.releaseHook) meOnce(() => { try { Hooks.callAll(K.releaseHook); } catch (e) {} }); } },
  // Not now / away / kept in Seen: the page's Not now (its caption wait is the drawer's, not the board's)
  { name: "Not now", run: async (C) => { if (C.fail !== "skip") return; fdim(0, 500).catch(() => {}); lean(WA(), 0, 260).catch(() => {}); await wait(500); } },
  ...SK.learn.beats.slice(1),
] });

// a learned spell's cast: the ghost, held through the monster's own animation
def("mm_echo", { boss: "cast", name: "Spell Mimic · chimeric echo (game)", tag: "", tune: ECHO_TUNE, beats: [
  { name: "Chimeric echo", run: async (C) => { const K = mmCfg(); if (K.echoSrc) M.sprites.echo = K.echoSrc; await echoIn(C, { id: "echo", nativeDir: K.echoNative || -1 }, K.echoRgb || CH_SPECIES.beast[1]);
    if (K.readyHook) meOnce(() => { try { Hooks.callAll(K.readyHook); } catch (e) {} }); } },
  mmHold(40000),
  { name: "echo out", run: async (C) => { await echoOut(C); } },
] });

// the class skills: no stand-in hit (the spell's numbers are the game's own); nothing to draw without a creature
def("g_consume", { boss: "cls", name: "Consume (game)", tag: "", tune: SK.consume.tune, beats: TARGETS.length ? SK.consume.beats.slice(1) : [] });
def("g_pathogenesis", { boss: "cls", name: "Pathogenesis (game)", tag: "", tune: SK.pathogenesis.tune, beats: TARGETS.length ? SK.pathogenesis.beats.slice(1) : [] });
