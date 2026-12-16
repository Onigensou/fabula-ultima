// ═════════ Slayer (Dark Fantasy Atlas) · GAME ONLY: the approved moves (head.js + slayer.js = the mockup's anim files byte
// for byte, Dark/Low plan page WPgviRWzzYxhiWC2wKH3uh, Slayer anims approved r1-r5, 2026-12-16) as the game plays them.
// One module-borne script (scripts/slayer/slayer-anims.js, built by build/dl-slayer-anims.js); scripts/slayer/slayer-anim.js
// hands the plan over as the variant (JSON):
//   m      the take: sl_protect | sl_weakpt | sl_weakhit | sl_exploit | sl_harvest
//   L      the target lists, as [from, to) ranges into the game's targets: { allies, foes } → TF_GAME
//          sl_protect: allies = [the covered ally];  sl_weakpt / sl_exploit: foes = [the target];
//          sl_weakhit: foes = [the marked target] (the caster is the creature that cashed it in);
//          sl_harvest: foes = [the creature hit], allies = [who gets the IP] (empty = the Slayer himself)
//   st     sl_weakhit: the picked status (dazed | shaken | slow | weak) → the page's "Status picked"
//   cfg    any page tune by name: { lvl: 0 | 1 (+15 / +25), ... }
// The page's stand-in beats ("Stand-in · …": the attack, the ally's swing) never play here (ccSI drops them in the game).
const SL_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = SL_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  TF_GAME = { allies: cut(L.allies), foes: cut(L.foes), variant: SL_STATUS.includes(String(SL_GV.st || "")) ? String(SL_GV.st) : null }; }
const slBoard = () => ({ name: "the board", run: async (C) => { if (SL_GV.cfg && typeof SL_GV.cfg === "object") for (const [k, v] of Object.entries(SL_GV.cfg)) if (typeof v === "number" && Number.isFinite(v)) C.cfg[k] = v; } });
const slStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const slT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [slBoard(), ...slStrip(S.beats)] }; };
const SL_KEYS = ["sl_protect", "sl_weakpt", "sl_weakhit", "sl_exploit", "sl_harvest"];
// a take that draws on a creature it has not got plays nothing (a cover with no ally, a mark with no target)
const SL_NEEDS = { sl_protect: () => (TF_GAME.allies || []).length > 0, sl_weakpt: () => (TF_GAME.foes || TARGETS).length > 0,
  sl_weakhit: () => (TF_GAME.foes || TARGETS).length > 0, sl_exploit: () => (TF_GAME.foes || TARGETS).length > 0, sl_harvest: () => (TF_GAME.foes || []).length > 0 };
def("sl_play", (() => { const m = String(SL_GV.m || ""); return (SL_KEYS.includes(m) && SL_NEEDS[m]() && slT(m)) || { name: "nothing (game)", beats: [] }; })());
