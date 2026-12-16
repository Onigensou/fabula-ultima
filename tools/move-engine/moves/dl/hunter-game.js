// ═════════ Hunter (Low Fantasy Atlas) · GAME ONLY: the approved moves (head.js + hunter.js = the mockup's anim files byte for
// byte, Dark/Low plan page WPgviRWzzYxhiWC2wKH3uh, Hunter anims approved r1-r5, 2026-12-16) as the game plays them.
// One module-borne script (scripts/hunter/hunter-anims.js, built by build/dl-hunter-anims.js); scripts/hunter/hunter-anim.js
// hands the plan over as the variant (JSON):
//   m      the take: hn_set | hn_<trap> (hn_tripwire … hn_mirror) | hn_lockon | hn_track
//   L      { foes: [from, to) } into the game's targets = every chosen target, in order
//   c      indexes into foes that LOST the contest (caught); absent = all caught (Relentless Pursuit: no check)
//   f      indexes into foes that are flying (Snare Net / Fly Trap pull them down)
//   v      Sting Thing's chosen type: physical | bolt | poison
//   cfg    any page tune by name ({ var: 1 } = the Throw Trap variant: no crouch)
// Decision hn-anim-legacy (b): Siren's approved toss is the shared set beat (hn_set, with the Ragnarok Online trap sprite) and
// every trap opens with it here; Tripwire and Siren keep only their shipped trigger half (zarg-tripwire-trap /
// zarg-siren-trap v8, re-authored below on the move engine from the shipped timings).
const HN_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = HN_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  const foes = cut(L.foes) || TARGETS, pick = (ix) => (Array.isArray(ix) ? ix.map((i) => foes[i | 0]).filter(Boolean) : null);
  TF_GAME = { allies: null, foes, caught: pick(HN_GV.c), flying: pick(HN_GV.f) || [], variant: typeof HN_GV.v === "string" ? HN_GV.v : null, trapArt: null }; }
const hnBoard = () => ({ name: "the board", run: async (C) => { if (HN_GV.cfg && typeof HN_GV.cfg === "object") for (const [k, v] of Object.entries(HN_GV.cfg)) if (typeof v === "number" && Number.isFinite(v)) C.cfg[k] = v; } });
// every trap opens with hn_set's Ragnarok Online trap sprite (its approved defaults: Basic, 180 %, crisp, armed glow 60 %)
// The game's beat clock is virtual: a beat may only await wait/tween, so the mockup's `await im.decode()` (hnRoPick) stalled the
// driver at 0 ms. The sprites decode before the clock starts (ME_PRELOAD, MOVE_PLAY awaits it; 4 s cap, never hangs) and their
// decode() then answers at once (a microtask), so hnRoPick runs unchanged in every take, hn_set included.
if (typeof Image !== "undefined") for (const k of HN_RO_TRAPS) { const im = hnRoImg(k); if (!im || typeof im.decode !== "function") continue; const dec = im.decode.bind(im); im.decode = () => Promise.resolve();
  ME_PRELOAD.push(Promise.race([dec().catch(() => {}), new Promise((r) => setTimeout(r, 4000))])); }
const hnRoBoard = () => ({ name: "the RO trap", run: async (C) => { for (const [k, v] of Object.entries({ trap: 0, trapsz: 180, smooth: 0, glow: 60 })) if (C.cfg[k] === undefined) C.cfg[k] = v; await hnRoPick(C); } });
// A direct write to a closure object a particle reads (the device `m`, a net, jaws, a pane: build/dl-hunter-xform.js turns
// hunter.js's flag writes into this): recorded at its virtual ms like an actor's state change and replayed by the timeline.
// A death flag is NOT set during the dry run (the playback would start with it set); the timeline sets it at its ms.
function hnStep(o, k, v) { if (PHASE === "dry" && REC_ON && !IN_TW) STEPS.push({ at: VT, o: ME_RAW.get(o) || o, k, v }); if (PHASE !== "dry" || k !== "dead") o[k] = v; }
function hnObj(o) { for (const [k, v] of Object.entries(o)) if (typeof v !== "function") hnStep(o, k, v); return o; }
// The device's flight runs in its particle (playback only): the dry run never saw it land, so a trigger read the device where it
// left Zarg's hand. Here it lands in the dry run too, at the particle's own ms (delay + toss), with its dust + thud, and the
// device's starting state is recorded so the playback starts from it, not from the dry run's end state.
{ const hnMarkerPage = hnMarker;
  hnMarker = function (C, a, t, delay) { const u = hnU(t), fp = feet(t), to = { x: fp.x + face(t) * wid(t) * .42, y: fp.y + 8 * u }, m = hnMarkerPage(C, a, t, delay);
    for (const [k, v] of Object.entries({ x: m.x, y: m.y, a: 1, lamp: 0, open: 0, landed: false, hide: true, dead: false })) hnStep(m, k, v);
    (async () => { await wait(delay + tv(C, "toss")); if (m.landed) return; hnStep(m, "x", to.x); hnStep(m, "y", to.y); hnStep(m, "landed", true); hnStep(m, "hide", false);
      dustBurst(to, { n: 4, s: u * .5 }); sfx("SE_footstamp2", .22); })().catch(() => {});
    return m; }; }
const hnStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const HN_TRAPS = ["hn_tripwire", "hn_siren", "hn_smoke", "hn_snare", "hn_blind", "hn_mocking", "hn_dart", "hn_snap", "hn_sting", "hn_bear", "hn_moth", "hn_fly", "hn_explosive", "hn_venom", "hn_mirror"];

// ───────── Tripwire Trap (shipped v8 trigger half): a wire draws taut across the caught target's feet from its far side (280 px,
// 18 px above the feet, 400 ms), glints, the target tips 14° toward the Hunter (700 → 920 ms), SE_BTL_HitBlowS, 001_hit_physical
// + the number at 920 ms (◆), holds 250 ms, rights itself in 350 ms. SE_SWINGA .245 at the start.
hnTrap("hn_tripwire", { name: "Tripwire Trap", icon: "ic_tripwire-trap", tag: "Trap · tier 1 · caught targets: HR + 10 physical",
  intro: "shipped v8 trigger half", tune: [T("dmg", "Damage shown (page)", 18, 1, 99, 1)],
  note: "a wire draws taut across the caught target's feet, glints, snaps: the target tips toward the Hunter, hit, rights itself",
  fn: async (C, m) => { const t = m.t, u = hnU(t), fp = feet(t), side = Math.sign(OX(WA()) - fp.x) || 1, y = fp.y - 18 * u, x0 = fp.x - side * 140 * u, x1 = fp.x + side * 140 * u, w = hnObj({ k: 0, a: 1, dead: false });
    sfx("wswing", .245); m.fade(260);
    addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (w.dead) { p.dead = true; return; } if (w.a <= 0) return; c.save(); c.strokeStyle = `rgba(233,242,255,${w.a})`; c.lineWidth = 3 * u; c.beginPath(); c.moveTo(x0, y); c.lineTo(lerp(x0, x1, w.k), y); c.stroke(); c.restore(); } });
    await tween(400, EASE.out, (v) => { w.k = v; }); sparks({ x: fp.x + side * 100 * u, y }, 3, "255,248,210", .35);
    await wait(300); sfx("SE_BTL_HitBlowS", .42); await lean(t, 14 * t.baseFlip, 220, EASE.in);
    hnStep(w, "dead", true); C.hit(); clip("001_hit_physical", hnBody(t, .5), { scale: t.s * .85 }); hnDmg(C, t, "physical");
    await wait(250); await lean(t, 0, 350, EASE.quad); } });
// ───────── Siren Trap (shipped v8 trigger half): the device blares (Bell3 .42 + 034_sonic_wave, additive) and every caught target
// sways 26 px toward it and back (900 ms). No number.
hnTrap("hn_siren", { name: "Siren Trap", icon: "ic_siren-trap", tag: "Trap · tier 1 · caught targets: Dazed",
  intro: "shipped v8 trigger half", tune: [],
  note: "the device blares, the caught target sways toward it and back (Dazed)",
  fn: async (C, m) => { const t = m.t, u = hnU(t), side = Math.sign(m.x - OX(t)) || -face(t), x0 = t.dx || 0;
    sfx("Bell3", .42); clip("034_sonic_wave", { x: m.x, y: m.y - 30 * u }, { scale: .4675 * u, blend: "plus-lighter" });
    C.hit(); statusBeat(t);
    await tween(900, EASE.lin, (v) => { setPos(t, x0 + side * Math.sin(EASE.sine(v) * Math.PI) * 26 * u, t.dy); }); setPos(t, x0, t.dy); m.fade(220); } });

const hnT = (key) => { const S = SK[key]; if (!S) return null; const trap = HN_TRAPS.includes(key);
  return { ...S, name: S.name + " (game)", beats: [hnBoard(), ...(trap ? [hnRoBoard()] : []), ...hnStrip(S.beats)] }; };
const HN_KEYS = ["hn_set", ...HN_TRAPS, "hn_lockon", "hn_track"];
// a take with nobody to draw on plays nothing
def("hn_play", (() => { const m = String(HN_GV.m || ""); return (HN_KEYS.includes(m) && (TF_GAME.foes || []).length && hnT(m)) || { name: "nothing (game)", beats: [] }; })());
