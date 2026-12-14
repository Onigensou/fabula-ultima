// ═════════ Illusionist · Orator · Tinkerer · GAME ONLY: the approved moves (moves.js, mockup r2, all 17 approved 2026-12-14)
// as the game plays them. One module-borne script (scripts/ilt/ilt-anims.js, built by build/ilt-anims.js) for every take;
// scripts/ilt/ilt-anim.js reads the action and hands the plan over as the variant (JSON):
//   m    the take: a mockup move, or one of the game splits below
//   nt   how many targets are the action's own; the rest are the caster's Phantasm tokens on the field
//   the page's options, from the action's picks: st (Dread / Spectral / Condemn status), ex / again (an existing Phantasm),
//   ess (Numen), attr (Encourage), tier / tgt / eff / self (Alchemy), inf (Infusion)
// The class phantasm is always the ghostly copy of the caster (skin 0; Keren's copies never play these). A Phantasm token the
// move uses is hidden while its copy is drawn on its spot; the game destroys the spent ones (destroy_summon at RESOLVE).
// Splits (two actions in the game where the page had one):
//   condemn_turn / condemn_won     the accusation (the action) · the hit after the Opposed Check is won (play_animation on
//                                  contest_lost_targets; a lost check shows nothing more)
//   override_turn / override_end   the clamp and the circuits (Gadgets' action) · the ending after the Opposed Check: won
//                                  = the target now carries Magitech Override (play_animation, last in the chain)
//   cannon_ready                   Gadgets → Magicannon (the cannon readied for the scene): the hoist, then stowed; the
//                                  shot itself is the Magicannon attack (m: "magicannon")
//   magicsphere                    the sphere's release only: the stored spell is a free action with its own animation
//   infusion                       the cartridge and the infused hit, on the attack's hit targets (the attack's own
//                                  animation has played: no stand-in shot, no second weapon clip)
const IL_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
IL_NT = Number.isInteger(IL_GV.nt) ? Math.max(0, Math.min(IL_GV.nt, TARGETS.length)) : TARGETS.length;
const IL_PHT = TARGETS.slice(IL_NT);
const ilBoard = (o) => ({ name: "the board", run: async (C) => { C.cfg.skin = 0; Object.assign(C.cfg, o || {}); } });
// the field's phantasms: each token hidden, the class phantasm drawn where it stands
const ilField = { name: "the field's phantasms", run: async (C) => { const a = WA(); C.PH = [];
  for (const t of IL_PHT) { C.PH.push(ilMake(C, a, OX(t), OY(t), { op: 1 })); fadeActor(t, 0, 60).catch(() => {}); } } };
// an existing phantasm the action commands: its token hides, the move's copy settles back on its spot (ilHome)
const ilExisting = (make) => ({ name: "the existing phantasm", run: async (C) => { const t = IL_PHT[0]; if (!t) return; C.home = { x: OX(t), y: OY(t) };
  if (make) C.P = ilMake(C, WA(), C.home.x, C.home.y, { op: 1 }); fadeActor(t, 0, make ? 60 : 300).catch(() => {}); } });
// the drawn copy leaves; a commanded phantasm's token is back (a new one is the game's summoned token)
const ilDone = { name: "the token's turn", run: async (C) => { if (C.P) { C.P.fade(0, 220).then(() => C.P.remove()).catch(() => {}); }
  for (const t of IL_PHT) fadeActor(t, 1, 220).catch(() => {}); await wait(240); } };
const ilT = (key, pre, post) => { const S = SK[key]; return { ...S, name: S.name + " (game)", beats: [...pre, ...S.beats, ...(post || [])] }; };

const IL_TAKES = {
  dread: () => ilT("dread", [ilBoard({ st: IL_GV.st ? 1 : 0 }), ...(IL_GV.ex ? [ilExisting(false)] : [])], [ilDone]),
  mockery: () => ilT("mockery", [ilBoard({ again: IL_GV.again ? 1 : 0 }), ...(IL_GV.again ? [ilExisting(true)] : [])], [ilDone]),
  numen: () => ilT("numen", [ilBoard({ ess: Math.max(0, Math.min(2, IL_GV.ess | 0)) })], [ilDone]),
  // Mirage Blitz spends nothing: the tokens are back when it ends
  blitz: () => ilT("blitz", [ilBoard(), ilField], [ilDone]),
  spectral: () => ilT("spectral", [ilBoard({ st: IL_GV.st ? 1 : 0 }), ilField]),
  vital: () => ilT("vital", [ilBoard(), ilField]),
  essence: () => ilT("essence", [ilBoard(), ilField]),
  precover: () => ilT("precover", [ilBoard(), ilField]),
  placebo: () => ilT("placebo", [ilBoard()]),
  encourage: () => ilT("encourage", [ilBoard({ attr: Math.max(0, Math.min(3, IL_GV.attr | 0)) })]),
  ally: () => ilT("ally", [ilBoard()]),
  condemn_turn: () => { const S = SK.condemn; return { ...S, name: "Condemn (game: the accusation)", beats: [ilBoard({ st: IL_GV.st ? 1 : 0 }), S.beats[0],
    { name: "The rings", gate: true, note: "the Opposed Check comes after", run: async (C) => { const a = WA(), t = ORC; if (!t) { markGate(); return; }
      sfx("Bell1", .45); orWaves(a, center(t), { n: tv(C, "rings") }); await wait(380); markGate(); await wait(260); } }, S.beats[2]] }; },
  // the won half of Condemn's "Condemned" beat (moves.js), on the creature that lost the Opposed Check
  condemn_won: () => { const S = SK.condemn; return { ...S, name: "Condemn (game: the check won)", beats: !TARGETS.length ? [] : [ilBoard({ st: IL_GV.st ? 1 : 0 }),
    { name: "Condemned", gate: true, run: async (C) => { const t = ORC, c = center(t); markGate();
      sfx("SE_BTL_HitBlowM", .4); flash("#ff4a3a", .25, 20, 200).catch(() => {}); shake(tv(C, "shk"), 260).catch(() => {});
      if (tv(C, "punch")) FCAM.to({ x: c.x, y: c.y, z: 1 + tv(C, "punch") / 100, r: 0 }, 140, EASE.out).catch(() => {});
      hitReact(t, "strong"); slide(t, -face(t) * 18 * t.s, 120, t.dy).then(() => slide(t, 0, 220, t.dy)).catch(() => {});
      for (let i = 0; i < 10; i++) { const an = rnd(-2.6, -.5); fly(c, { x: c.x + Math.cos(an) * 90, y: c.y + Math.sin(an) * 90 }, { ms: 420, ease: EASE.out, draw: (cx) => { cx.fillStyle = `rgba(${IL_MANA},.9)`; cx.fillRect(-4, -4, 8, 8); } }).catch(() => {}); }
      gameNum(t, tv(C, "mp"), { resource: "mp" }); await wait(420);
      statusBeat(t); if (tv(C, "st") === 0) { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); }
      else { sfx("down1", .3); bbShiver(t, 520).catch(() => {}); flashActor(t, "#8fb4ff", 420).catch(() => {}); }
      await wait(600); if (tv(C, "punch")) await camHome(260); } }] }; },
  alchemy: () => ilT("alchemy", [ilBoard({ tier: Math.max(0, Math.min(2, IL_GV.tier | 0)), tgt: Math.max(0, Math.min(3, IL_GV.tgt | 0)), eff: Math.max(0, Math.min(8, IL_GV.eff | 0)) }),
    { name: "the potion's targets", run: async (C) => { C.self = !!IL_GV.self || !IL_NT; } }]),
  infusion: () => { const S = SK.infusion; return { ...S, name: "Infusion (game: on the attack's hit)", beats: !TARGETS.length ? [] : [ilBoard({ inf: Math.max(0, Math.min(8, IL_GV.inf | 0)) }), S.beats[0],
    // moves.js "Infused hit", less the stand-in weapon clip (the attack's own animation already hit)
    { name: "Infused hit", gate: true, run: async (C) => { const a = WA(), t = ORC, e = TK_INF[tv(C, "inf")], c = center(t), s = tv(C, "size") / 100; markGate();
      sfx(e[3], .4); hitReact(t, "normal"); gameNum(t, tv(C, "dmg"), { element: e[2] });
      const px = { ice: "ice_nova", fire: "fire_pillar", bolt: "bolt_static_burst", air: "air_tornado", light: "light_smite", earth: "dg_dirt", dark: "dark_burst", poison: "nox_miasma" }[e[2]];
      if (px) { const h = bbFx(px, feet(t), t, .9 * s); wait(1100).then(() => h.stop(300)).catch(() => {}); } bloom(c, 110 * s, e[1], 380); sparks(c, 10, e[1], .9);
      if (e[2] === "poison") { tkSmoke(c, { n: 10, s: t.s * 1.2, rgb: "110,200,80" }); addP("hit", { x: c.x, y: c.y, life: 1100, draw: (cx, p, u) => glow(cx, p.x, p.y, 50 * t.s, "170,90,230", .5 * Math.sin(u * Math.PI)) }); }
      if (tv(C, "inf") === 8) { await wait(240); for (let i = 0; i < 7; i++) fly({ x: c.x + rnd(-20, 20), y: c.y + rnd(-20, 20) }, center(a), { ms: rnd(420, 620), ease: EASE.in, arc: rnd(-60, 60), draw: (cx) => glow(cx, 0, 0, 8, e[1], .9) }).catch(() => {});
        await wait(560); sfx("Heal3", .3); flashActor(a, "#ff8aa0", 300).catch(() => {}); gameNum(a, Math.round(tv(C, "dmg") / 2), { kind: "gain" }); }
      await wait(900); } }] }; },
  magicannon: () => ilT("magicannon", [ilBoard()]),
  // moves.js Magicannon "Hoist" (no target to read a result from), a beat on the shoulder, then "Stow"
  cannon_ready: () => { const S = SK.magicannon; return { ...S, name: "Magicannon (game: readied)", beats: [ilBoard(),
    { name: "Hoist", run: async (C) => { const a = WA(); sfx("Equip2", .35); const h = tv(C, "csize") / 100 * hgt(a) * .62, L = face(a) < 0;
      C.can = sprite(M.sprites.magicannon, $("ffx"), { x: OX(a) + face(a) * tv(C, "cx") * a.s, y: OY(a) - hgt(a) * tv(C, "cy") / 100 + h * .5, h, flip: L ? 1 : -1, opacity: 0, z: 4050, filter: "drop-shadow(0 0 6px rgba(120,225,255,.7))" });
      C.can.set({ rot: L ? -42 : 42, sx: .6, sy: .6 }); C.can.fade(1, 200).catch(() => {}); await tween(240, EASE.out, (u) => C.can.set({ sx: lerp(.6, 1, u), sy: lerp(.6, 1, u) })); await lean(a, -6 * a.baseFlip, 120);
      markGate(); await wait(520); lean(a, 0, 160).catch(() => {}); } }, S.beats[3]] }; },
  magicsphere: () => { const S = SK.magicsphere; return { ...S, name: "Magicsphere (game: the release)", beats: [ilBoard(), S.beats[0], S.beats[1]] }; },
  override_turn: () => { const S = SK.override; return { ...S, name: "Magitech Override (game: the clamp)", beats: !TARGETS.length ? [] : [ilBoard(), S.beats[0],
    { ...S.beats[1], gate: true, run: async (C) => { await S.beats[1].run(C); markGate(); } }] }; },
  override_end: () => { const S = SK.override; return { ...S, name: "Magitech Override (game: the check)", beats: !TARGETS.length ? [] : [ilBoard(),
    { name: "the check", run: async (C) => { const tok = ME_TARGET_TOKS[0], ac = tok && tok.actor;
      C.won = !!(ac && ac.effects && ac.effects.some((e) => !e.disabled && /^magitech override$/i.test(String(e.name || "").trim()))); } },
    { ...S.beats[2], run: async (C) => { const won = C.won; C.cfg.res = won ? 0 : 1; await S.beats[2].run(C); } }] }; },
  none: () => ({ name: "nothing (game)", beats: [] }),
};
def("il_play", (IL_TAKES[IL_GV.m] || IL_TAKES.none)());
