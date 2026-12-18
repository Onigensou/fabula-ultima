// ═════════ Tamer (Dark Fantasy Atlas) · GAME ONLY: the approved moves (head.js + tamer.js = the mockup's anim files byte for
// byte, class-design/dark-low-classes/anim, plan page WPgviRWzzYxhiWC2wKH3uh anims-tamer, approved 2026-12-16) as the game
// plays them. Built into scripts/tamer/tamer-anims.js by build/dl-tamer-anims.js: TM_SCRIPT on the live board (strike,
// intercept, rapid fusion, unleash, recruit), TM_CAM_SCRIPT = the same files with cfg.camera (negotiate, All-Out: FCAM).
// scripts/tamer/tamer-anim.js hands the plan over as the variant (JSON):
//   m       the take (TM_KEYS)
//   L       target lists as [from, to) ranges into TARGETS: { allies, foes } → TF_GAME (Interceptor: allies [0,1], foes [1,2])
//   art     { a, b, fused }: { src, nat, hb, bh? } the creature art (the Tamer Stock's battler) → TF_GAME.art; bh = its height
//           on the board at depth 1 (scene px, scripts/tamer/tamer-anim.js sizeArt): the art keeps the size it had as a monster
//   name    the creature's display name (the message window's name tab)
//   hold    Negotiate, clock full: the hook the Pay / Refuse answer releases (moveHold); the answer is read at playback from
//           globalThis.__FU_TAMER_ANS[hold] ("pay" | "refuse"), set on every client with the release
//   cfg     { key: number } any page tune by name (att, out, before, res, el, rs, x2, door, attB, n, splash …)
// The message window ops (open / say / clock / choice / close) go to the game's stage window at PLAYBACK time (meOnce):
// globalThis.FUCompanion.api.tamer.stageMsg(op, data). The page's stand-in beats ("Stand-in · …") never play here.
const TM_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = TM_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  const art = TM_GV.art && typeof TM_GV.art === "object" ? TM_GV.art : {}, ok = (x) => (x && x.src ? { src: x.src, nat: Number(x.nat) || -1, hb: Number(x.bh) > 0 && typeof KP === "number" && KP > 0 ? Number(x.bh) / KP : (Number(x.hb) || 202) } : null);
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
// All-Out's dust cloud keeps a LIVE state object S that the beats change while it plays (swell, off, popAt) and that its own
// draw writes back (R, ms; the stars / streaks read them to sit on its edge). The game runs every beat in the dry pass first
// and draws later, so a plain S would be read at playback already in its END state (off = true: the cloud never shows).
// Here S keeps a timeline: what a beat sets is logged at its virtual time and the draw reads the value as of the frame it paints;
// R / ms read during the dry pass are worked out from the clock with the mockup's own formula. The drawing code is untouched.
tmDustCloud = ((orig) => function (cx, cy, S) {
  if (TF_PAGE || !S || typeof S !== "object") return orig(cx, cy, S);
  const t0 = VT, cur = {}, log = {}, raw = {}, live = {}; let now = null;
  for (const k of ["off", "popAt", "swell"]) { cur[k] = S[k]; log[k] = [];
    Object.defineProperty(S, k, { configurable: true, enumerable: true,
      // a tween replayed at playback (swell) sets it live: that value wins from its first frame on
      get: () => { if (PHASE === "dry" || now == null || live[k]) return cur[k]; let v = init[k];
        for (const [t, x] of log[k]) { if (t <= now) v = x; else break; } return v; },
      set: (v) => { cur[k] = v; if (PHASE === "dry") log[k].push([VT, v]); else live[k] = true; } }); }
  const init = { off: cur.off, popAt: cur.popAt, swell: cur.swell };
  const dryMs = () => VT - t0;
  const dryR = () => { const ms = dryMs(), pop = cur.popAt != null ? Math.min(1, (ms - cur.popAt) / 280) : 0;
    return lerp(S.R0, S.R1, EASE.outCubic(Math.min(1, ms / S.grow))) * (1 + (cur.swell || 0)) * (1 + pop * .5); };
  Object.defineProperty(S, "ms", { configurable: true, enumerable: true, get: () => (PHASE === "dry" ? dryMs() : raw.ms), set: (v) => { raw.ms = v; } });
  Object.defineProperty(S, "R", { configurable: true, enumerable: true, get: () => (PHASE === "dry" ? dryR() : raw.R), set: (v) => { raw.R = v; } });
  const n0 = ME_PARTS.length; orig(cx, cy, S);
  const e = ME_PARTS[ME_PARTS.length - 1];
  if (ME_PARTS.length > n0 && e && e.p && typeof e.p.draw === "function") { const d = e.p.draw; e.p.draw = (c, p, u) => { now = e.t0 + p.t; return d(c, p, u); }; }
})(tmDustCloud);
const tmPick = (C) => { if (TM_GV.cfg && typeof TM_GV.cfg === "object") for (const [k, v] of Object.entries(TM_GV.cfg)) if (typeof v === "number") C.cfg[k] = v;
  if (C.cfg.n != null) C.cfg.n = Math.max(1, Math.min(4, C.cfg.n)); };
const tmBoard = () => ({ name: "the board", run: async (C) => { tmPick(C); } });
const tmStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const tmT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [tmBoard(), ...tmStrip(S.beats)] }; };
const TM_NEED_ART = ["tm_strike", "tm_allout", "tm_intercept", "tm_rapidfuse", "tm_unleash"];   // tmArt falls back to the page sprites otherwise
const TM_KEYS = ["tm_talk", "tm_negotiate", "tm_recruit", "tm_strike", "tm_allout", "tm_intercept", "tm_rapidfuse", "tm_unleash"];
// ── Negotiate r3 = tn_flow (moves/dl/tamer-talk.js, byte copy of the approved page's tamer-talk.js) as tm_talk. Every wait for a
// person is a moveAsk (engine 1.5.0): the move plays up to it and waits; the game (scripts/tamer/tamer-play.js) releases the hook on
// every client with data in globalThis.__FU_TAMER_DATA[hook], and the rest of the move is planned from that answer.
//   hooks.ask   the question's row   { pick }             hooks.gm   "Do Something Else...": the GM's Continue
//   hooks.card  the card's roll       { roll, before, pd, pmul } | { cancel }  (Confirm → RESOLVE; an abort pulls back)
//   hooks.crit  +2 sections / Haggle  { pick }             hooks.pay  Pay / Refuse { pick }
const TN_H = TM_GV.hooks && typeof TM_GV.hooks === "object" ? TM_GV.hooks : {};
const tnData = (h) => (h && globalThis.__FU_TAMER_DATA && globalThis.__FU_TAMER_DATA[h]) || null;
// the GM's side waits for the move to reach the card before it shows the card (the window has closed by then)
const tnAt = (h) => { if (h) meOnce(() => { try { Hooks.callAll("fuTamerTalkAt." + h); } catch (e) {} }); };
tnRows = async function (C, S, att, opts, pick, dwell, o = {}) {
  const pay = !!(o && o.sub), crit = !pay && opts[0] === TN_CRIT_OPTS[0], kind = pay ? "pay" : crit ? "crit" : "ask", h = TN_H[kind] || null;
  tnHook(pay ? "choice" : "ask", { opts, kind, hook: h });
  sfx("BattleCursor_2", .22); await wait(160);
  await moveAsk(h, { maxMs: 1800000 });
  const d = tnData(h), p = d && Number.isFinite(+d.pick) ? +d.pick : pay ? 1 : crit ? 0 : 2;
  tnHook("picked", { pick: p, ans: pay ? (p === 0 ? "pay" : "refuse") : null }); sfx("BattleCursor_4", .3); await wait(480);
  return p; };
tnCard = async function (C, att, r, before) {
  tnAt(TN_H.card);
  await moveAsk(TN_H.card || null, { maxMs: 1800000 });
  const d = tnData(TN_H.card);
  if (!d || d.cancel || !d.roll) { C.cancel = true; return r; }
  if (Array.isArray(d.pd)) C.pd = d.pd; if (d.pmul) C.pmul = d.pmul; if (d.before != null) C.before = d.before;
  return d.roll; };
tnGmPause = async function (C) { tnHook("gm", { hook: TN_H.gm || null }); sfx("Bell3", .3); await moveAsk(TN_H.gm || null, { maxMs: 600000 }); };
// a card that never resolved (rewind / abort): no roll, no verdict; the window is closed, the camera pulls back
const tmTalkT = () => { const T = tmT("tn_flow"); if (!T) return null;
  // the wrapper's "done" is the ◆ (the verdict); the game waits for the real end (fuTamerTalkEnd.<card hook>) before the turn goes on
  const end = { name: "the end (game)", run: async () => { if (TN_H.card) meOnce(() => { try { Hooks.callAll("fuTamerTalkEnd." + TN_H.card); } catch (e) {} }); } };
  return { ...T, name: "Negotiate · the talk (game)", beats: [...T.beats.map((b) => (/^The (roll|verdict)$/.test(String(b.name)) ? { ...b, run: async (C) => { if (!C.cancel) return b.run(C); } } : b)), end] }; };
def("tm_play", (() => { const m = String(TM_GV.m || ""); return (TM_KEYS.includes(m) && (TF_GAME.art || !TM_NEED_ART.includes(m)) && (m === "tm_talk" ? tmTalkT() : tmT(m))) || { name: "nothing (game)", beats: [] }; })());
