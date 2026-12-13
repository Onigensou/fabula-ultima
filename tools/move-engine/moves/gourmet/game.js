// ═════════ Gourmet · GAME ONLY: the approved moves (moves.js, mockup r3, approved 2026-12-13) as the game plays them.
// One script on the Cooking skill. scripts/gourmet/gourmet-cook.js (gourmet_anim, RESOLVE after the Pantry is paid) plays
// it through play_animation with the plan as the variant (GM_GV, moves.js): k = serve | love | ayce | spec play whole on
// the served creatures; a Strike is two actions in the game (Cooking, then the free attack), so it is split:
//   strike_cook / knife_cook   Cooking's action: the quick toss, then the pan and dish fade (target: none)
//   strike / knife             the free attack (free_anim_ref "self#{ck_anim_hit}"): the dish is back in hand, the
//                              dash and slash, the splat on a hit (the attack's own outcome), back home
// Approved sliders = the defaults; the dish, tastes, effect families and the House type come from the plan.
const GM_SPLIT_FADE = 220;
const gmHitBack = (C) => {   // the dish back in the cook's hand where the cooking half left it
  const a = WA(), P = gmPan(a), sz = 86 * a.s * tv(C, "dsize") / 100 * .9;
  C.pan = Object.assign(GM_REC({}), { on: false, a: 0, tilt: 0, heat: 0 });
  const d = sprite(M.sprites[gmDish(C)[1]], $("factors"), { x: P.x, y: P.y, h: sz, z: 4410, opacity: 0 }); C.d = d;
  return tween(160, EASE.out, (u) => { d.set({ opacity: u, sx: .8 + .2 * u, sy: .8 + .2 * u }); });
};
const gmMissed = (t) => { const r = typeof moveResult === "function" ? moveResult(t) : null; return !!(r && r.hit === false); };
function gmSplitHit(base) {
  const S = SK[base];
  return { ...S, name: S.name + " (the free attack)", beats: [
    { name: "Dish in hand", run: async (C) => { await gmHitBack(C); } },
    S.beats[1],
    { name: S.beats[2].name, run: async (C) => { if (!gmMissed(C.t)) return S.beats[2].run(C);
      // a miss: the dish sails past and is gone, no splat
      const d = C.d, x0 = d.x, y0 = d.y, t = C.t, x1 = OX(t) + face(WA()) * 160 * (t.s || 1);
      await tween(260, EASE.in, (u) => { d.set({ x: lerp(x0, x1, u), y: lerp(y0, y0 - 40, u), rot: u * 540, opacity: 1 - u }); }); d.remove(); await wait(200); } },
    S.beats[3],
  ] };
}
function gmSplitCook(base) {
  const S = SK[base];
  return { ...S, name: S.name + " (cooking)", beats: [S.beats[0],
    { name: "Ready", run: async (C) => { const d = C.d; await wait(120);
      tween(GM_SPLIT_FADE, EASE.sine, (u) => { C.pan.a = 1 - u; if (d) d.set({ opacity: 1 - u }); }).then(() => { C.pan.on = false; if (d) d.remove(); }).catch(() => {});
      await wait(GM_SPLIT_FADE); } },
  ] };
}
{
  const k = (GM_GV && GM_GV.k) || "serve";
  const take = k === "strike" ? gmSplitHit("g_strike") : k === "knife" ? gmSplitHit("g_knife")
    : k === "strike_cook" ? gmSplitCook("g_strike") : k === "knife_cook" ? gmSplitCook("g_knife")
    : SK[{ serve: "g_serve", love: "g_love", ayce: "g_ayce", spec: "g_spec" }[k] || "g_serve"];
  // the House type from the plan; the House is served to the plan's targets
  const pre = { name: "the plan", run: async (C) => { if (GM_GV) { C.cfg.type = GM_GV.h ? 1 : 0; C.cfg.on = 0; } } };
  def("gm_play", { ...take, beats: [pre, ...take.beats] });
}
