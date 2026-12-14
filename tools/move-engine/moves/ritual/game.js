// ═════════ Rituals in battle · GAME ONLY: the approved moves (moves.js, mockup r1, all 3 approved 2026-12-14) as the game
// plays them. One module-borne script (scripts/ritual-system/ritual-anims.js, built by build/ritual-anims.js) for every take;
// scripts/ritual-system/ritual-anim.js reads the action and hands the plan over as the variant (JSON):
//   m     the take: begin · channel (the caster pushes her own clock) · channel_ally (someone else pushes it) · complete
//   disc  the ritual's discipline (moves.js RT_DISC index): the colour
//   res   0 = success · 1 = miss / twisted (the action's own roll against the clock's DL / the potency DL)
// Split (two cases in the game where the page had one switch):
//   channel_ally   the page's "An ally (Blanche)": the page acted as the CASTER with Blanche helping; in the game the actor is
//                  the helper and the ritual caster is the action's one target (her token), so the beats are moves.js
//                  "channel" with the two roles read the other way round: same circle, thread, timings and sounds.
const RT_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
const rtBoard = (o) => ({ name: "the board", run: async (C) => {
  C.cfg.disc = Math.max(0, Math.min(RT_DISC.length - 1, RT_GV.disc == null ? 4 : RT_GV.disc | 0)); C.cfg.res = RT_GV.res ? 1 : 0; Object.assign(C.cfg, o || {}); } });
const rtT = (key, pre) => { const S = SK[key]; return { ...S, name: S.name + " (game)", beats: [...pre, ...S.beats] }; };
// moves.js channel "The thread", timed the way the approved page played it. On the page the thread's flight runs on the
// wall clock while the beat clock keeps going: the landing (Saint1 / Miss) is heard when the thread lands (~520 / ~290 ms
// in), but the beat's closing wait(520) counted from 100 ms in, so "Settle" came 620 ms after the beat began, success or
// miss (traces: Saint1 real 854 / Miss real 614, Settle 940). The game's clocks agree, so the closing wait is the rest of
// those 620 ms. caster(C) = whose circle (the actor herself, or the ritual caster when an ally channels).
const RT_THREAD_MS = 620;
const rtThread = (S, caster) => ({ ...S.beats[1], run: async (C) => { const a = caster(C), rgb = rtHue(C)[1], ok = tv(C, "res") === 0, to = feet(a), from = C.h === a ? hand(a) : hand(C.h); markGate();
  sfx("Starlight", .35);
  const dest = ok ? to : { x: lerp(from.x, to.x, .55), y: lerp(from.y, to.y, .55) - tv(C, "arc") * .5 };
  const ms = ok ? tv(C, "fly") : tv(C, "fly") * .55;
  await fly(from, dest, { ms, arc: tv(C, "arc"), draw: (c) => { glow(c, 0, 0, 16, rgb, .8); c.fillStyle = "#fff"; c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.fill(); } });
  if (ok) { sfx("Saint1", .3); ring(to, { rgb, r0: 20, r1: 150 * a.s, ms: 480, w: 4, s: a.s }); bloom(center(a), 90 * a.s, rgb, 360); rtMotes(C, a, 10); }
  else { sfx("Miss", .3); for (let i = 0; i < 10; i++) ember("hit", dest.x + rnd(-14, 14), dest.y + rnd(-14, 14), rgb, { vy: rnd(.02, .08) }); }
  await wait(Math.max(0, RT_THREAD_MS - ms)); } });

const RT_TAKES = {
  begin: () => rtT("begin", [rtBoard()]),
  complete: () => rtT("complete", [rtBoard()]),
  channel: () => { const S = SK.channel; return { ...S, name: S.name + " (game)", beats: [rtBoard({ who: 1 }), S.beats[0], rtThread(S, () => WA()), S.beats[2]] }; },
  // moves.js "channel" with who = an ally: a = the ritual caster (the circle), h = the helper (the actor)
  channel_ally: () => { const S = SK.channel; if (!TARGETS.length) return RT_TAKES.channel();
    return { ...S, name: "Channel Ritual (game: an ally channels)", beats: [rtBoard({ who: 0 }),
      { ...S.beats[0], run: async (C) => { const a = ORC, h = WA(); C.h = h; sfx("Up2", .35);
        C.glow = rtPx(C, "aeg_circle", feet(a), hgt(a) * 1.8, { rate: 1.6 }); await lean(h, -6 * h.baseFlip, 160); flashActor(h, `rgb(${rtHue(C)[1]})`, 260).catch(() => {}); await wait(160); } },
      rtThread(S, () => ORC),
      S.beats[2]] }; },
  none: () => ({ name: "nothing (game)", beats: [] }),
};
def("rt_play", (RT_TAKES[RT_GV.m] || RT_TAKES.none)());
