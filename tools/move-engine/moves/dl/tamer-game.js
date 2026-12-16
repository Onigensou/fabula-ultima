// ═════════ Tamer (Dark Fantasy Atlas) · GAME ONLY: the approved moves (head.js + tamer.js = the mockup's anim files byte for
// byte, class-design/dark-low-classes/anim, plan page WPgviRWzzYxhiWC2wKH3uh anims-tamer, approved 2026-12-16) as the game
// plays them. Built into scripts/tamer/tamer-anims.js by build/dl-tamer-anims.js: TM_SCRIPT on the live board (strike,
// intercept, rapid fusion, unleash, recruit), TM_CAM_SCRIPT = the same files with cfg.camera (negotiate, All-Out: FCAM).
// scripts/tamer/tamer-anim.js hands the plan over as the variant (JSON):
//   m       the take (TM_KEYS)
//   L       target lists as [from, to) ranges into TARGETS: { allies, foes } → TF_GAME (Interceptor: allies [0,1], foes [1,2])
//   art     { a, b, fused }: { src, nat, hb } the creature art (the Tamer Stock's battler) → TF_GAME.art
//   name    the creature's display name (the message window's name tab)
//   hold    Negotiate, clock full: the hook the Pay / Refuse answer releases (moveHold); the answer is read at playback from
//           globalThis.__FU_TAMER_ANS[hold] ("pay" | "refuse"), set on every client with the release
//   cfg     { key: number } any page tune by name (att, out, before, res, el, rs, x2, door, attB, n, splash …)
// The message window ops (open / say / clock / choice / close) go to the game's stage window at PLAYBACK time (meOnce):
// globalThis.FUCompanion.api.tamer.stageMsg(op, data). The page's stand-in beats ("Stand-in · …") never play here.
const TM_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = TM_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  const art = TM_GV.art && typeof TM_GV.art === "object" ? TM_GV.art : {}, ok = (x) => (x && x.src ? { src: x.src, nat: Number(x.nat) || -1, hb: Number(x.hb) || 202 } : null);
  const A = ok(art.a), B = ok(art.b) || A, F = ok(art.fused) || A;
  TF_GAME = { allies: cut(L.allies), foes: cut(L.foes), art: A ? { a: A, b: B, fused: F } : null, name: TM_GV.name ? String(TM_GV.name) : null, host: null,
    msg: (op, d) => { const data = JSON.parse(JSON.stringify(d || {})); meOnce(() => { try { const api = globalThis.FUCompanion && globalThis.FUCompanion.api && globalThis.FUCompanion.api.tamer; if (api && api.stageMsg) api.stageMsg(op, data); } catch (e) {} }); } }; }
// the game's choice: the rows show, then the move HOLDS until the Tamer answers (Pay / Refuse in the stage window); the answer's
// sound + the picked row play from the release on (read at playback, so every client plays the real answer)
tmMsg = ((orig) => function (name, att, clock = 0) { const S = orig(name, att, clock);
  S.choose = async (opts, pick, dwell) => { traceEv("msg", { op: "choice", opts });
    if (TF_GAME && TF_GAME.msg) TF_GAME.msg("choice", { opts, hold: TM_GV.hold || null });
    sfx("BattleCursor_2", .22); await wait(160);
    await moveHold(TM_GV.hold || null, { maxMs: 600000 });
    await wait(dwell * .4);
    meOnce(() => { const ans = (globalThis.__FU_TAMER_ANS || {})[TM_GV.hold] === "pay" ? "pay" : "refuse", u = M.sfx[ans === "pay" ? "Coin" : "Cancel1"];
      try { const api = globalThis.FUCompanion && globalThis.FUCompanion.api && globalThis.FUCompanion.api.tamer; if (api && api.stageMsg) api.stageMsg("picked", { ans }); } catch (e) {}
      if (u) try { oni.sfx(u, { volume: .225 }); } catch (e) {} });
    await wait(480); };
  return S; })(tmMsg);
const tmPick = (C) => { if (TM_GV.cfg && typeof TM_GV.cfg === "object") for (const [k, v] of Object.entries(TM_GV.cfg)) if (typeof v === "number") C.cfg[k] = v;
  if (C.cfg.n != null) C.cfg.n = Math.max(1, Math.min(4, C.cfg.n)); };
const tmBoard = () => ({ name: "the board", run: async (C) => { tmPick(C); } });
const tmStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const tmT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [tmBoard(), ...tmStrip(S.beats)] }; };
const TM_NEED_ART = ["tm_strike", "tm_allout", "tm_intercept", "tm_rapidfuse", "tm_unleash"];   // tmArt falls back to the page sprites otherwise
const TM_KEYS = ["tm_negotiate", "tm_recruit", "tm_strike", "tm_allout", "tm_intercept", "tm_rapidfuse", "tm_unleash"];
def("tm_play", (() => { const m = String(TM_GV.m || ""); return (TM_KEYS.includes(m) && (TF_GAME.art || !TM_NEED_ART.includes(m)) && tmT(m)) || { name: "nothing (game)", beats: [] }; })());
