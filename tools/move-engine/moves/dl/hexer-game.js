// ═════════ Hexer (Dark Fantasy Atlas) · GAME ONLY: the approved moves (head.js + hexer.js = the mockup's anim files byte for
// byte, class-design/dark-low-classes/anim, plan page WPgviRWzzYxhiWC2wKH3uh anims-hexer r1-r5, all approved 2026-12-16) as the
// game plays them. One module-borne script per carrier (scripts/hexer/hexer-anims.js, built by build/dl-hexer-anims.js:
// HEX_SCRIPT on the live board, HEX_CAM_SCRIPT = the same files with cfg.camera for Abyss); scripts/hexer/hexer-anim.js reads
// the action and hands the plan over as the variant (JSON):
//   m       the take: a move key of the page (HX_KEYS below)
//   L       the target lists, as [from, to) ranges into the game's targets: { allies, foes } → TF_GAME
//   opt     Abyss 0 Disease / 1 Dread          st   Deteriorate 0 Slow 1 Dazed 2 Weak 3 Shaken
//   used    Plague 0 Weak 1 Shaken; Seething Blight 0 Slow 1 Dazed
//   who/atk Venomous Weapon (0 own weapon / 1 an ally's; free attack 0/1)
//   hits    Encroaching Hex burst: [[target index | "c" (the caster), "d" | "p", amount], …] in pick order → TF_GAME.hexHits; mp → hexMp
//   self    Transfer Life: "d" the caster is the donor / "r" the receiver (the runtime keeps the caster out of TARGETS)
//   wpn     (the free attack) the weapon look attack-takeover-rules.weaponLook gives → core-martial's BB_PLAN.wpn
//   cfg     { key: number } any page tune by name
// The page's stand-in beats ("Stand-in · …": what the game plays itself) never play here.
const HX_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = HX_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  // Transfer Life with Hina as one of the two: put her back where the plan has her (moveTarget(0) donor, moveTarget(1) receiver)
  if (HX_GV.m === "hx_life" && HX_GV.self === "d") TARGETS.unshift(CASTER);
  else if (HX_GV.m === "hx_life" && HX_GV.self === "r") TARGETS.splice(1, 0, CASTER);
  TF_GAME = { allies: cut(L.allies), foes: cut(L.foes) };
  for (const k of ["opt", "st", "used", "who", "atk"]) if (typeof HX_GV[k] === "number") TF_GAME[k] = HX_GV[k];
  if (Array.isArray(HX_GV.hits) && HX_GV.hits.length) {
    TF_GAME.hexHits = HX_GV.hits.map((h) => ({ target: h[0] === "c" ? CASTER : TARGETS[Math.max(0, h[0] | 0)] || TARGETS[0] || CASTER, element: h[1] === "p" ? "poison" : "dark", amount: Number(h[2]) || 0 }));
    if (Number(HX_GV.mp) > 0) TF_GAME.hexMp = Number(HX_GV.mp);
  } }
const hxPick = (C) => { if (HX_GV.cfg && typeof HX_GV.cfg === "object") for (const [k, v] of Object.entries(HX_GV.cfg)) if (typeof v === "number") C.cfg[k] = v;
  if (TARGETS.length && C.cfg.n != null) C.cfg.n = Math.max(1, Math.min(TARGETS.length, C.cfg.n)); };
const hxBoard = () => ({ name: "the board", run: async (C) => { hxPick(C); } });
const hxStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
// The game runs every beat in a silent dry pass first and draws afterwards, so the move's own context C (and the Deteriorate
// rune C.ru) would be read by the particles at its END state: Abyss's clock and rift draw nothing (C.ckDone / C.rdone are
// already true), the rune is branded from its first frame. hxRec records C like the runtime records an actor: a write outside
// a tween becomes a timed step (replayed at its virtual ms), tweens replay themselves, and each key goes back to the value it
// had before its first write when playback starts (an ME_PROPS entry that is never drawn: t0 = Infinity). hexer.js is untouched.
const HX_REC = new WeakMap(), HX_REC_NEST = new Set(["ru"]);
const hxRec = (o) => { if (TF_PAGE || !o || typeof o !== "object") return o; const had = HX_REC.get(o); if (had) return had;
  const init = {}, seen = new Set(); ME_PROPS.push({ t0: Infinity, raw: o, init });
  const p = new Proxy(o, { set(r, k, v) { if (HX_REC_NEST.has(k)) v = hxRec(v);
    if (PHASE === "dry") { if (!seen.has(k)) { seen.add(k); init[k] = r[k]; } if (REC_ON && !IN_TW) STEPS.push({ at: VT, o: r, k, v }); }
    r[k] = v; return true; } });
  HX_REC.set(o, p); HX_REC.set(p, p); return p; };
const hxT = (key) => { const S = SK[key]; if (!S) return null;
  return { ...S, name: S.name + " (game)", beats: [hxBoard(), ...hxStrip(S.beats)].map((b) => ({ ...b, run: (C) => b.run(hxRec(C)) })) }; };
const HX_KEYS = ["hx_acid", "hx_decay", "hx_blind", "hx_det", "hx_muddle", "hx_plague", "hx_press", "hx_blight", "hx_mask", "hx_life", "hx_venom",
  "hx_abyss", "hx_contagion", "hx_lethal", "hx_hexfill", "hx_hexburst"];
def("hx_play", (() => { const m = String(HX_GV.m || ""); return (HX_KEYS.includes(m) && hxT(m)) || { name: "nothing (game)", beats: [] }; })());
