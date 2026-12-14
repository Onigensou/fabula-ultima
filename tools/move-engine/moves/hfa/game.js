// ═════════ Commander · Dancer · Chanter · GAME ONLY: the approved moves (moves.js, mockup v4, all 25 approved 2026-12-14) as
// the game plays them. One module-borne script (scripts/hfa/hfa-anims.js, built by build/hfa-anims.js) for every take;
// scripts/hfa/hfa-anim.js reads the action and hands the plan over as the variant (JSON):
//   m      the take (below)
//   L      the target lists, as [from, to) ranges into the game's targets: { allies, foes, verse } → HF_GAME
//   the page's switches, from the action: br (Edict / Castle / Gambit branch), res / opt / fml (a dance), d (the dance),
//   k (dance speed: 1.3 while a Showstopper's Spotlight is up), sp (draw the spotlight around a Showstopper dance),
//   key { name, type, col, st, attr, rec, spot } (a Chanter key, the game's own), tone, vol (0 low · 1 medium · 2 high), chord
// Splits (more than one action in the game where the page had one take):
//   gambit_turn / gambit_heal / gambit_cmd   the queen on the weapon (the action) · the crown with the heal (qg_heal) ·
//                                            the hand-off glint (qg_cmd); the free attack plays the weapon's own animation
//   show_open / <dance> (sp) / show_close    Showstopper: the Fabula Point spark and the spotlight (yes at turn start) ·
//                                            each dance at 1.3× in its own spotlight · the curtain at the end of the turn
//   verse                                    Magichant: the verse (tone × key × volume), Power Chord inside it when on
//   theme                                    Theme Song: played when the theme starts (chanter-verse.js startTheme)
const HF_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = HF_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  HF_GAME = { allies: cut(L.allies), foes: cut(L.foes), verse: cut(L.verse), vol: Number.isInteger(HF_GV.vol) ? HF_GV.vol : null }; }
cmSwordImg();   // the sword icon (a data URI) starts loading now, not on its first frame
// a Chanter key from the game (keysOf + the page's spot colour), as the page's CH_KEYS row it plays as
const HF_KEY = (() => { const k = HF_GV.key; if (!k || !k.col) return -1;
  CH_KEYS.push([String(k.name || "Key"), String(k.type || "physical"), String(k.col), String(k.st || "Shaken"), String(k.attr || "Willpower"), String(k.rec || "HP"), String(k.spot || "pink")]);
  return CH_KEYS.length - 1; })();
const hfBoard = (o) => ({ name: "the board", run: async (C) => { Object.assign(C.cfg, o || {}); if (HF_KEY >= 0) C.cfg.key = HF_KEY; } });
const hfT = (key, pre, post) => { const S = SK[key]; return { ...S, name: S.name + " (game)", beats: [...pre, ...S.beats, ...(post || [])] }; };
const hfInt = (v, lo, hi) => Math.max(lo, Math.min(hi, v | 0));
const hfShow = (k) => { const t = SK.show.tune.find((x) => x.k === k); return t ? t.v : null; };   // Showstopper's approved sliders
const hfGate = (b) => ({ ...b, run: async (C) => { await b.run(C); markGate(); } });

// a dance as the page plays it (Hop-spins, then the motif), at speed k; sp = inside a Showstopper's spotlight
function hfDance(key) { const d = DN[key]; if (!d) return null; const k = Math.max(1, Math.min(2, Number(HF_GV.k) || 1)), sp = !!HF_GV.sp;
  return { ...SK[key], name: d.name + " (game)", beats: [hfBoard({ res: hfInt(HF_GV.res, 0, 1), opt: hfInt(HF_GV.opt, 0, 1), fml: hfInt(HF_GV.fml, 0, 1) }),
    ...(sp ? [{ name: "the spotlight", run: async (C) => { for (const k of ["dim", "spot"]) if (C.cfg[k] == null) C.cfg[k] = hfShow(k); fdim(tv(C, "dim") / 100, 160, "#0a0612").catch(() => {}); C.spot = hfSpot("amber", WA(), tv(C, "spot") / 100); } }] : []),
    { name: "Hop-spins", note: "the shipped dance base", run: async (C) => { await dnBase(C, WA(), d.hue, k); } },
    { name: d.name.replace(" Dance", ""), gate: true, run: async (C) => { await d.run(C, WA(), k); await wait(240); } },
    ...(sp ? [{ name: "spotlight off", run: async (C) => { if (C.spot) C.spot.stop(300); fdim(0, 300).catch(() => {}); await wait(300); } }] : [])] }; }

const HF_TAKES = {
  bishop: () => hfT("bishop", [hfBoard({ br: hfInt(HF_GV.br, 0, 1) })]),
  castle: () => hfT("castle", [hfBoard({ br: hfInt(HF_GV.br, 0, 1) })]),
  cavalry: () => hfT("cavalry", [hfBoard()]),
  gambit_turn: () => { const S = SK.gambit; return { ...S, name: "Queen's Gambit (game: the queen)", beats: [hfBoard(), hfGate(S.beats[0])] }; },
  gambit_heal: () => { const S = SK.gambit; return { ...S, name: "Queen's Gambit (game: the heal)", beats: !TARGETS.length ? [] : [hfBoard({ br: 0 }), S.beats[1]] }; },
  gambit_cmd: () => { const S = SK.gambit; return { ...S, name: "Queen's Gambit (game: a command)", beats: [hfBoard({ br: 1 }), S.beats[1]] }; },
  tabula: () => hfT("tabula", [hfBoard()]),
  show_open: () => { const S = SK.show; return { ...S, name: "Showstopper (game: the spotlight)", beats: [hfBoard(), hfGate(S.beats[0]),
    { name: "spotlight off", run: async (C) => { await wait(420); if (C.spot) C.spot.stop(400); fdim(0, 400).catch(() => {}); await wait(400); } }] }; },
  show_close: () => { const S = SK.show; return { ...S, name: "Showstopper (game: Curtain Call)", beats: [hfBoard(), hfGate(S.beats[S.beats.length - 1])] }; },
  // Magichant: the verse; Power Chord's strum and ring between the volume shape and the tone ending
  verse: () => { const tone = String(HF_GV.tone || ""), S = SK["v_" + tone.toLowerCase()]; if (!S) return null; const Ch = SK.chord;
    const chord = HF_GV.chord ? Object.fromEntries(Ch.tune.map((t) => [t.k, t.v])) : {};   // Power Chord's approved sliders
    return { ...S, name: "Verse · " + tone + " (game)", beats: [hfBoard(chord), S.beats[0], S.beats[1], ...(HF_GV.chord ? [Ch.beats[0], Ch.beats[1]] : []), S.beats[2]] }; },
  theme: () => hfT("theme", [hfBoard()]),
  none: () => ({ name: "nothing (game)", beats: [] }),
};
def("hf_play", (() => { const m = String(HF_GV.m || ""); const t = HF_TAKES[m] ? HF_TAKES[m]() : DN[m] ? hfDance(m) : null; return t || HF_TAKES.none(); })());
