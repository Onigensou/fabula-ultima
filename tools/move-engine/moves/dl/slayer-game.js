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
// The Weak Point notch keeps a LIVE control object (a = fade, fl = flare, dead) that the beats change while it plays (end() fades it
// and then sets dead; kill() sets dead). The game runs every beat in the dry pass first and draws later, so a plain object would be
// read at playback in its END state (dead = true, a = 0: the notch never shows). Here those keys keep a timeline: a beat's write is
// logged at its virtual ms and the draw reads the value as of the frame it paints; a tween replayed at playback (end / flare) sets
// its key live from its first frame on. The mockup's drawing code is untouched (slayer.js stays byte-identical).
slNotch = ((orig) => function (t, o) {
  if (TF_PAGE) return orig(t, o);
  const n0 = ME_PARTS.length, ctl = orig(t, o), e = ME_PARTS.length > n0 ? ME_PARTS[ME_PARTS.length - 1] : null;
  if (!ctl || !e || !e.p || typeof e.p.draw !== "function") return ctl;
  const cur = {}, init = {}, log = {}, live = {}; let now = null;
  for (const k of ["a", "fl", "dead"]) { cur[k] = init[k] = ctl[k]; log[k] = [];
    Object.defineProperty(ctl, k, { configurable: true, enumerable: true,
      get: () => { if (PHASE === "dry" || now == null || live[k]) return cur[k]; let v = init[k]; for (const [at, x] of log[k]) { if (at <= now) v = x; else break; } return v; },
      set: (v) => { cur[k] = v; if (PHASE === "dry") { log[k].push([VT, v]);
        // the notch is a 600 s particle that ends on this flag: its life ends here, so the take is not held open for nothing
        if (k === "dead" && v) e.p.life = Math.max(1, VT - e.t0); } else live[k] = true; } }); }
  const d = e.p.draw; e.p.draw = (c, p, u) => { now = e.t0 + p.t; return d(c, p, u); };
  return ctl; })(slNotch);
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
