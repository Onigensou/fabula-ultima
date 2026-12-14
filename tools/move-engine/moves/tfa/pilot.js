// ═════════ Pilot (Techno Fantasy Atlas) — personal vehicle animations, mockup r1. Loads after head.js (TF_* helpers).
// Design (pre-picked on the plan page): ONE generic art set per frame, layered with the pilot's own battler, so any PC who
// picks Pilot gets a vehicle with no per-character art:
//   Steed       = a hover bike (anim/img/pilot/steed.png) in FRONT of the pilot, who rides raised so the bike hides the legs;
//   Exoskeleton = a power-armour rig: exo_back.png behind the pilot + exo_front.png (forearms, shins) in front;
//   Mecha       = a combat robot (mecha.png) that REPLACES the battler while driving (the pilot fades into the cockpit glow).
// Art: PixelLab (pixflux for steed/exo, generate-image-v2 with Keren's sprite as the style image for the mecha), cleaned
// locally (Sprite Animation Experiment/8 - Pipeline runs/Pilot_Vehicles_20261214). Light motion (hover bob, thruster glow) is code.
// VFX: pixelfx exports pxfx_pi_* (scifi hologram / teleporter pad / energy core / jetpack / emp, plasma explosion, smg muzzle,
// bullet tracer, hit spark, plasma shot, solar cannon recoloured per element) + aeg_circle, bb_shield, gm_steam, bb_xslash.
// No floating text, no cut-ins. Numbers / MISS / statuses are the game's own (gameNum).
const PI_FRAMES = ["Steed (hover bike)", "Exoskeleton (power-armour rig)", "Mecha (combat robot)"];
const PI_FKEY = ["steed", "exo", "mecha"];
// the game's take (play_animation variant JSON): { frame: "steed"|"exo"|"mecha", opt: <index>, el: "fire"…, partner: 0|1, swaps: n }
const PI_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const piFrame = (C) => (PI_GV && PI_GV.frame ? Math.max(0, PI_FKEY.indexOf(PI_GV.frame)) : tv(C, "frame"));
const piOpt = (C, key = "opt") => (PI_GV && PI_GV[key] != null ? +PI_GV[key] : tv(C, key));
const PI_CYAN = "120,230,255", PI_RED = "255,90,80", PI_GOLD = "255,214,120", PI_WHITE = "240,250,255";
const PI_EL = ["bolt", "dark", "fire", "ice", "light"];
const PI_EL_RGB = { bolt: "195,142,224", dark: "160,128,255", fire: "255,154,58", ice: "151,216,238", light: "255,236,160" };
const PI_EL_HIT = { bolt: "005_hit_thunder", dark: "101_darkness_one_1", fire: "003_hit_fire", ice: "004_hit_ice", light: "097_light_one_2" };
const PI_EL_SFX = { bolt: "Thunder3", dark: "Darkness3", fire: "Fire3", ice: "Ice1", light: "Saint3" };
// size of each frame's art against the pilot's body (tuned on the page; the tune sliders scale it)
const PI_SIZE = { steed: .58, exo: 1.18, mecha: 1.5 };

// a pixelfx clip with flip / loop (the shared pxfx has neither): three layers, back under the battlers
function piFx(key, pt, h, { flip = false, rate = 1, loop = false, rot = 0, z = 3990 } = {}) { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const o = { scale: h / (c.h * .55), rate, flip, loop, rot };
  const L = [M.clips["px_" + key + "_back"] && clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }), clip("px_" + key + "_front", pt, { ...o, z }), M.clips["px_" + key + "_light"] && clip("px_" + key + "_light", pt, { ...o, z: z + 1, blend: "plus-lighter" })].filter(Boolean);
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }

// ───────── the vehicle: sprites that follow the pilot every frame
// V.a = opacity, V.k = size multiplier (unfold), V.white = 0..1 white-hot flash, V.kick = recoil px, V.bob = hover bob on/off, V.on = mounted
function piVehicle(C, a, f, { instant = true, at = null } = {}) {
  const key = PI_FKEY[f], s = M.sprites, zA = Math.round(a.y), hb = hgt(a) * PI_SIZE[key] * tv(C, "vsize") / 100;
  const V = { key, a: instant ? 1 : 0, k: 1, white: 0, kick: 0, bob: 1, on: instant, parked: at, h: hb, lift: 0, t0: 0, dead: false, rider: a, parts: [] };
  const mk = (src, z) => { const sp = sprite(src, $("factors"), { x: OX(a), y: OY(a), h: hb, z, opacity: V.a }); sp.dz = z - zA; V.parts.push(sp); return sp; };
  if (key === "steed") V.main = mk(s.pilot_steed, zA + 2);
  else if (key === "exo") { V.back = mk(s.pilot_exo_back, zA - 2); V.main = mk(s.pilot_exo_front, zA + 2); }
  else V.main = mk(s.pilot_mecha, zA + 2);
  // where the art stands: on the pilot, or parked at a spot (summon / leave)
  V.base = () => (V.on || !V.parked ? { x: OX(a), y: OY(a) } : V.parked);
  V.r0 = RUN;
  V.sync = (ms) => { if (RUN !== V.r0) { V.dead = true; return; } const b = V.base(), bob = V.bob ? Math.sin(ms / 260) * (key === "steed" ? 3.5 : key === "mecha" ? 2 : 0) : 0;
    const hov = key === "steed" ? 16 : key === "mecha" ? 6 : 0, kx = V.kick * -face(a);
    if (V.on || !V.parked) V.h = hgt(a) * PI_SIZE[key] * tv(C, "vsize") / 100; const zN = (+a.el.style.zIndex || zA);
    const fl = V.white > .01 ? `brightness(${1 + V.white * 2.4}) saturate(${1 - V.white * .6})` : "";
    for (const sp of V.parts) { sp.set({ x: b.x + kx, y: b.y - hov - bob - V.lift, h: V.h * V.k, opacity: V.a, z: V.on ? zN + sp.dz : sp.z }); if (sp.m && sp.m.style.filter !== fl && !sp._fl) sp.m.style.filter = fl; }
    // the rider: on the steed she rides raised so the bike hides her legs; in the rig she stands; in the mecha she is inside
    if (V.on && key === "steed") { a.lift = hov + bob + V.lift - V.h * tv(C, "seat") / 100; setPos(a, a.dx, a.dy); } };
  let ms = 0;
  addP("hit", { x: 0, y: 0, life: 1e9, update: (p, dt) => { if (V.dead) { p.dead = true; p.t = p.life; return; } ms += dt; V.sync(ms); },
    draw: (c) => { if (V.dead || V.a <= .02) return; const b = V.base(), H = V.h * V.k, al = V.a;
      // thruster / cockpit light (code accent): steed thrusters at the tail, rig core at the chest, mecha cockpit
      if (key === "steed") { const tx = b.x + H * 1.05, ty = b.y - 16 - H * .48; glow(c, tx, ty, H * .32, PI_CYAN, .45 * al); glow(c, b.x, b.y - 8, H * .9, PI_CYAN, .16 * al); }
      else if (key === "exo") glow(c, b.x, b.y - H * .62, H * .12, PI_CYAN, .35 * al * (.7 + .3 * Math.sin(ms / 180)));
      else glow(c, b.x - H * .03, b.y - 6 - H * .68, H * .09, PI_CYAN, .55 * al * (.7 + .3 * Math.sin(ms / 160))); } });
  V.sync(0);
  a._piV = V;
  V.remove = (fade = 0) => (fade ? tween(fade, EASE.sine, (u) => { V.a = 1 - u; }).catch(() => {}) : Promise.resolve()).then(() => { V.dead = true; if (a._piV === V) a._piV = null; V.parts.forEach((p) => p.remove()); if (key === "steed") { a.lift = 0; setPos(a, a.dx, a.dy); } });
  // mounted mecha = the robot stands in for the battler
  if (instant && key === "mecha") a.el.style.opacity = 0;
  if (instant && key === "steed") V.sync(0);
  C.pv = V; return V;
}
// a coloured flash on the vehicle art (flashActor wants a battler)
const piFlash = (V, color, ms) => { V.main._fl = 1; return flashActor({ media: V.main.m }, color, ms).then(() => { V.main._fl = 0; }); };
// thrusters: the plume leaves the steed's tail (pointing back, away from the foes), the rig / mecha back pack downward
const piThrust = (V, ms, k = 1) => { const st = V.key === "steed", h = piFx("pi_thrust", st ? piPt(V, 1.12, .52) : piPt(V, .22, .8), V.h * (st ? .62 : .32) * k, { rot: st ? -90 : 0, z: st ? 3990 : 3980 }); tfStopAfter(h, ms, 250); return h; };
// page: the vehicle follows every move of its pilot at once (setPos), so it never trails a frame behind the battler.
// The game draws the vehicle as part of the driving battler (its own layer), so this hook stays page-only.
if (TF_PAGE) { const _setPos = setPos; setPos = function (a, ...r) { _setPos(a, ...r); const V = a && a._piV; if (V && !V.dead && !V._in) { V._in = 1; try { V.sync(performance.now()); } finally { V._in = 0; } } }; }
// points on the vehicle (scaled with it): the gun, the core, the top
const piPt = (V, u, v) => { const b = V.base(), H = V.h * V.k; return { x: b.x + u * H, y: b.y - (V.key === "steed" ? 16 : V.key === "mecha" ? 6 : 0) - v * H }; };
const piGun = (V) => (V.key === "steed" ? piPt(V, -.95, .42) : V.key === "exo" ? piPt(V, -.33, .5) : piPt(V, -.32, .55));
const piCore = (V) => (V.key === "steed" ? piPt(V, .1, .55) : V.key === "exo" ? piPt(V, 0, .62) : piPt(V, -.03, .68));
const piTop = (V) => piPt(V, 0, V.key === "steed" ? 1.6 : 1.05);
// the white-hot reveal: the art fades in white and cools to its colours, growing from a squeeze
async function piReveal(V, ms) { V.white = 1; V.k = .2; await tween(ms, EASE.outBack, (u) => { V.a = Math.min(1, u * 2.2); V.k = lerp(.2, 1, u); });
  tween(ms * .9, EASE.sine, (u) => { V.white = 1 - u; }).catch(() => {}); }
// boarding: steed = hop up onto the deck; exo = the rig closes on her (plates lock); mecha = she leaps into the cockpit light
async function piBoardIn(C, V, a) {
  if (V.key === "steed") { sfx("jump1", .35); const b = V.parked || { x: OX(a), y: OY(a) }; await moveActor(a, b.x, b.y, tv(C, "hop"), EASE.quad, { hop: 60 * a.s });
    V.on = true; V.parked = null; sfx("SE_JUMPLANDA", .35); sfx("BattleCursor_2", .3); squash(a, 1.06, .94, 120).then(() => squash(a, 1, 1, 160)).catch(() => {}); }
  else if (V.key === "exo") { const b = V.parked; if (b) { sfx("DashA", .4); await tween(tv(C, "hop"), EASE.sine, (u) => { V.parked = { x: lerp(b.x, OX(a), u), y: lerp(b.y, OY(a), u) }; }); }
    V.on = true; V.parked = null; for (let i = 0; i < 2; i++) { sfx(i ? "Close2" : "Hammer", .4); sparks(piPt(V, i ? .3 : -.3, .45), nP(C, 8), PI_CYAN, .7); squash(a, .97, 1.02, 70).then(() => squash(a, 1, 1, 90)).catch(() => {}); await wait(150); } }
  else { const b = V.parked || { x: OX(a), y: OY(a) }; sfx("jump1", .35); const cp = piCore({ ...V, parked: b, on: false, base: () => b });
    moveActor(a, b.x, b.y, tv(C, "hop"), EASE.quad, { hop: 120 * a.s }).catch(() => {});
    await wait(tv(C, "hop") * .55); fadeActor(a, 0, tv(C, "hop") * .45).catch(() => {}); await wait(tv(C, "hop") * .45);
    homing("hit", head(a), cp, PI_CYAN, { ms: 200, arc: 10, r: 6 }); V.on = true; V.parked = null; setPos(a, b.x - a.x, b.y - a.y); sfx("Gundam", .4); }
  twinkles(piTop(V), { n: nP(C, 6), r: V.h * .35, rgb: PI_CYAN });
}
const piTune = () => [TO("frame", "Frame", PI_FRAMES, 0), T("vsize", "Vehicle size (%)", 100, 60, 150, 5), T("seat", "Steed: rider sinks in (% of bike)", 8, -40, 40, 1)];
const piTP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const piMountBeat = { name: "Already driving", note: "the vehicle is out and she is driving (in the game it is part of her battler while driving)", run: async (C) => { piVehicle(C, WA(), piFrame(C)); await wait(260); } };
const piSI = (name, run) => ({ name: "Stand-in · " + name, note: "not part of the animation", run });
// a stand-in enemy shot / slash at the pilot (page only)
async function piFoeShot(C, t, a, dmg) { const from = hand(t), to = C.pv ? piCore(C.pv) : center(a); sfx("GunshotA", .4); tracer(from, to, BB_GOLD, 140); await wait(120);
  piFx("pi_spark", to, hgt(a) * .5, { flip: false }); hitReact(C.pv && C.pv.main ? C.pv.main : a, "normal"); gameNum(a, dmg); await wait(260); }

// ═════════ 1. Compression Tech — summon + board
def("pi_summon", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Compression Tech · call the vehicle", icon: "ic_compression-tech", tag: "Inventory action · 2 IP (Exoskeleton free)",
  intro: "Blanche flicks a glowing capsule out beside her. A pad lights on the floor, a hologram of the vehicle draws itself, and the real thing unfolds from it, white-hot and cooling to its colours. Then she boards: a hop onto the bike, the rig closing on her, or a leap into the mecha's cockpit.",
  rules: "Compression Tech's own call. The game boards her for free at the ◆ beat. The same move plays without the capsule when the vehicle is put away (reversed) — that is a later round.",
  tune: [...piTune(), T("gap", "Call-out distance (%)", 100, 50, 160, 5), T("toss", "Capsule toss (ms)", 420, 200, 900, 10), T("holo", "Hologram (ms)", 650, 300, 1400, 10), T("unfold", "Unfold (ms)", 520, 250, 1100, 10), T("hop", "Boarding (ms)", 460, 250, 900, 10), T("home", "Glide home (ms)", 420, 200, 900, 10), piTP()],
  beats: [
    { name: "Capsule", note: "a capsule arcs out to the spot beside her and clicks open", run: async (C) => { const a = WA(), f = piFrame(C);
      C.spot = { x: OX(a) - hgt(a) * [.95, .62, .78][f] * tv(C, "gap") / 100, y: OY(a) + 6 * a.s }; lean(a, -8 * a.baseFlip, 180).catch(() => {}); sfx("Switch3", .35);
      const h0 = hand(a); await tween(tv(C, "toss"), EASE.lin, (u) => { const x = lerp(h0.x, C.spot.x, u), y = lerp(h0.y, C.spot.y - 10, u) - Math.sin(u * Math.PI) * 70 * a.s;
        addP("hit", { x, y, life: 140, draw: (c, p, t) => glow(c, p.x, p.y, 10 * a.s, PI_CYAN, .9 * (1 - t)) }); });
      sfx("Open4", .35); sfx("BattleCursor_2", .25); lean(a, 0, 200).catch(() => {}); C.pad = piFx("pi_pad", C.spot, hgt(a) * .5, { loop: true }); await wait(160); } },
    { name: "Hologram", note: "a wireframe of the vehicle draws itself in a cone of light", run: async (C) => { const a = WA(); sfx("Computer", .35);
      C.holo = piFx("pi_holo", C.spot, hgt(a) * [.75, 1.05, 1.35][piFrame(C)] * tv(C, "vsize") / 100, { loop: true }); await wait(tv(C, "holo")); } },
    { name: "Unfold", note: "the vehicle unfolds out of the light, white-hot, then cools to its colours", run: async (C) => { const a = WA(), f = piFrame(C);
      const V = piVehicle(C, a, f, { instant: false, at: C.spot }); sfx(f === 2 ? "Gundam" : "Machine", f === 2 ? .35 : .3); sfx("Up1", .3);
      if (C.holo) C.holo.stop(240); flash("#e8fbff", .35, 30, 220); await piReveal(V, tv(C, "unfold")); shards("hit", piCore(V), PI_CYAN, nP(C, 10), .5); if (C.pad) C.pad.stop(400); await wait(120); } },
    { name: "Board", gate: true, note: "she boards (◆ = she is driving), then the vehicle glides back to her place", run: async (C) => { const a = WA(), V = C.pv; await piBoardIn(C, V, a); markGate(); await wait(160);
      if (Math.abs(OX(a) - a.x) > 4) { sfx("DashA", .3); piThrust(V, tv(C, "home"), .7); await goHome(a, tv(C, "home"), { hop: 4 }); } await wait(120); } },
    { name: "Ready", note: "engine idle: the thrusters flare once", run: async (C) => { const V = C.pv; sfx("Overdrive", .2); piThrust(V, 650); await wait(900); } },
  ] });

// ═════════ 2. Board / Leave
def("pi_board", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Board / leave the vehicle", icon: "ic_personal-vehicle", tag: "Objective action (board) · free on her turn (leave)",
  intro: "The short version for a vehicle that is already out: she hops on, or hops off and the vehicle idles where it stands.",
  rules: "Boarding is the Objective action (or free before the Initiative Check); leaving is free on her turn. The game swaps her battler to driving at the ◆ beat.",
  tune: [...piTune(), TO("opt", "Which", ["Board", "Leave"], 0), T("hop", "Hop (ms)", 420, 250, 900, 10), piTP()],
  beats: [
    { name: "Set up", note: "the vehicle parked beside her (board) or her in it (leave)", run: async (C) => { const a = WA(), f = piFrame(C), leave = piOpt(C) === 1;
      const spot = { x: OX(a) - hgt(a) * [.95, .62, .78][f], y: OY(a) + 6 * a.s };
      if (leave) piVehicle(C, a, f); else { const V = piVehicle(C, a, f, { instant: true, at: spot }); V.on = false; } await wait(240); } },
    { name: "Hop", gate: true, note: "she boards or hops off (◆ = the swap)", run: async (C) => { const a = WA(), V = C.pv;
      if (piOpt(C) === 0) { await piBoardIn(C, V, a); markGate(); if (Math.abs(OX(a) - a.x) > 4) { sfx("DashA", .3); piThrust(V, 380, .7); await goHome(a, 380, { hop: 4 }); } }
      else { const b = { x: OX(a), y: OY(a) }; V.parked = b; V.on = false; if (V.key === "mecha") { setPos(a, b.x - a.x, b.y - a.y); fadeActor(a, 1, 160).catch(() => {}); sfx("Open4", .35); }
        if (V.key === "steed") { a.lift = 0; } if (V.key === "exo") { sfx("Open4", .35); sparks(piPt(V, 0, .5), nP(C, 6), PI_CYAN, .6); }
        sfx("jump1", .35); await moveActor(a, a.x, a.y, tv(C, "hop"), EASE.quad, { hop: 50 * a.s });
        if (V.key === "exo") tween(tv(C, "hop"), EASE.sine, (u) => { V.parked = { x: lerp(b.x, b.x - 130 * a.s, u), y: b.y }; }).catch(() => {});
        sfx("SE_JUMPLANDA", .3); markGate(); V.bob = V.key === "steed" ? 1 : 0; tween(400, EASE.sine, (u) => { V.white = 0; }).catch(() => {}); }
      await wait(520); } },
  ] });

// ═════════ 3. Heart in the Engine
const PI_HEART = ["Overdrive · next damage +SL×2", "Brace · next damage taken −SL×2", "Purge · recover from slow or weak"];
def("pi_heart", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Heart in the Engine", icon: "ic_heart-in-the-engine", tag: "Start of her turn · 10 MP (Steed: free)",
  intro: "At the top of her turn the engine core beats hard and the vehicle shudders, then the surge takes the shape she picked: a red-hot overdrive, a blue bracing shield, or a cloud of steam venting slow or weak out of the frame.",
  rules: "The choice comes from the turn-start prompt; the game applies it at the ◆ beat. The Overdrive / Brace bonus is a buff icon until it is used.",
  tune: [...piTune(), TO("opt", "Choice", PI_HEART, 0), T("rev", "Engine rev (ms)", 700, 300, 1400, 10), T("shake", "Rev shake (px)", 4, 0, 12, 1), piTP()],
  beats: [
    piMountBeat,
    { name: "Rev", note: "the engine core beats, the frame shudders", run: async (C) => { const V = C.pv, a = WA(); sfx("ChargingA", .3); const core = piFx("pi_core", piPt(V, 0, .15), V.h * (V.key === "steed" ? 1.1 : .55));
      shake(tv(C, "shake"), tv(C, "rev")); const kick = tween(tv(C, "rev"), EASE.lin, (u) => { V.kick = Math.sin(u * 60) * 2 * (1 - u); }); await kick; V.kick = 0; tfStopAfter(core, 100, 300); } },
    { name: "Surge", gate: true, note: "the chosen surge (◆ = the effect)", run: async (C) => { const V = C.pv, a = WA(), o = piOpt(C); markGate();
      if (o === 0) { sfx("Overdrive", .4); sfx("Fire1", .2); piFlash(V, "#ff7a50", 520).catch(() => {}); piThrust(V, 700);
        for (let i = 0; i < nP(C, 14); i++) ember("hit", piCore(V).x + rnd(-40, 40) * a.s, piCore(V).y + rnd(-30, 30) * a.s, "255,120,70"); buffBeat(a); }
      else if (o === 1) { sfx("Shield1", .4); const sh = bbFx("bb_shield", { x: V.base().x, y: V.base().y - 4 }, a, V.key === "mecha" ? 1.55 : 1.25); tfStopAfter(sh, 900, 300); buffBeat(a); }
      else { sfx("Steam", .3); const st = bbFx("gm_steam", piCore(V), a, .9); tfStopAfter(st, 900, 400); clip("045_cure_one_1", feet(a), { scale: a.s }); sfx("Recovery", .3); }
      await wait(1100); } },
  ] });

// ═════════ 4. Flexible Configuration — module swap
const PI_MODS_OUT = ["pilot_mod_gun", "pilot_mod_plating", "pilot_mod_sensor"], PI_MODS_IN = ["pilot_mod_axe", "pilot_mod_shield", "pilot_mod_wrench"];
def("pi_config", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Flexible Configuration · swap modules", icon: "ic_flexible-configuration", tag: "With the Equipment or Guard action · up to SL modules",
  intro: "A hologram opens over the vehicle. The modules she disables pop out as their icons, flip like cards and come back as the modules she enables, which slot in with a clank and a spark.",
  rules: "The swap itself is chosen on the vehicle panel (the Garage HUD). In the game the icons are the real module icons; this page shows a gun, plating and a sensor going out for an axe, a shield and a support module.",
  tune: [...piTune(), T("swaps", "Modules swapped", 2, 1, 3, 1), T("icon", "Module icon size (% of pilot)", 42, 20, 80, 2), T("rise", "Icons rise above the core (% of pilot)", 70, 30, 140, 5), T("flip", "Card flip (ms)", 320, 150, 700, 10), T("gap", "Between modules (ms)", 160, 0, 500, 10), piTP()],
  beats: [
    piMountBeat,
    { name: "Open", note: "a hologram over the vehicle", run: async (C) => { const V = C.pv; sfx("Computer", .35); C.holo = piFx("pi_holo", V.base(), V.h * (V.key === "steed" ? 1.4 : .8), { loop: true }); await wait(420); } },
    { name: "Swap", gate: true, note: "out, flip, in (◆ = the new set is live)", run: async (C) => { const V = C.pv, a = WA(), n = PI_GV && PI_GV.swaps ? PI_GV.swaps : tv(C, "swaps");
      const jobs = []; for (let i = 0; i < n; i++) { const sz = hgt(a) * tv(C, "icon") / 100, x0 = piCore(V).x + (i - (n - 1) / 2) * sz * 1.3, y0 = piCore(V).y, top = y0 - hgt(a) * tv(C, "rise") / 100;
        jobs.push((async () => { await wait(i * tv(C, "gap")); const ic = sprite(M.sprites[PI_MODS_OUT[i]], $("factors"), { x: x0, y: y0, h: sz, z: 4400, opacity: 0 }); sfx("Switch1", .35);
          await tween(260, EASE.out, (u) => { ic.set({ y: lerp(y0, top, u), opacity: Math.min(1, u * 3) }); });
          await tween(tv(C, "flip") / 2, EASE.inCubic, (u) => { ic.set({ sx: 1 - u }); }); ic.swap ? ic.swap(M.sprites[PI_MODS_IN[i]]) : (ic.m.src = M.sprites[PI_MODS_IN[i]]); sfx("BattleCursor_2", .3);
          await tween(tv(C, "flip") / 2, EASE.out, (u) => { ic.set({ sx: u }); }); twinkles({ x: x0, y: top }, { n: nP(C, 4), r: 20, rgb: PI_GOLD });
          await tween(240, EASE.inCubic, (u) => { ic.set({ y: lerp(top, y0, u), sx: 1 - u * .5, sy: 1 - u * .5 }); }); ic.remove(); sfx("Equip2", .35); sparks({ x: x0, y: y0 }, nP(C, 7), PI_CYAN, .6); })()); }
      await Promise.all(jobs); markGate(); sfx("Hammer", .35); ring(V.base(), { rgb: PI_CYAN, r1: 150 * a.s, ms: 500, s: a.s }); if (C.holo) C.holo.stop(300); await wait(700); } },
  ] });

// ═════════ 5. Overload Burst (Heroic)
// the overloaded vehicle hurtles at the foe on its own: Steed = a low skidding charge, Exoskeleton = the empty rig flung in an arc,
// Mecha = a thruster ramming dash. It glows white-hot on the way and blows up ON the foe (pixelfx big-explosion, pxfx_pi_blast).
async function piRam(C, V, t) { const b = { ...V.base() }, to = { x: feet(t).x + hgt(t) * .25, y: feet(t).y }, L = tv(C, "fly");
  V.parked = b; V.on = false; const arc = V.key === "exo" ? hgt(t) * .9 : V.key === "mecha" ? hgt(t) * .25 : 0;
  sfx("DashA", .5); if (V.key !== "exo") sfx("Overdrive", .3); else sfx("jump1", .4);
  if (V.key !== "exo") { const th = piThrust(V, 160, 1.3); tfStopAfter(th, 120, 120); }
  await tween(L, V.key === "exo" ? EASE.lin : EASE.in, (u) => { const e = u;
    V.parked = { x: lerp(b.x, to.x, e), y: lerp(b.y, to.y, e) - Math.sin(Math.PI * u) * arc };
    V.white = .25 + .55 * u; V.kick = Math.sin(u * 70) * 2.5;
    if (Math.random() < .55) sparks(piPt(V, rnd(.1, .6), rnd(.2, .8)), 1, Math.random() < .5 ? PI_RED : PI_GOLD, .7);
    if (V.key === "steed" && Math.random() < .3) dustBurst({ x: V.parked.x + V.h * .6, y: lerp(b.y, to.y, e) }, { s: t.s * .6, n: 2 }); });
  V.kick = 0; return to; }

def("pi_overload", { status: "approved", changes: [{"id":"r2-blast","re":"Show an actual fiery explosion vfx here, have the pilot crash their vehicle into the enemy causing an explosion, or them jumping off at the start and use their vehicle as a projectile to explode at the target","text":"Reworked: after the overload she bails out (lands on 1 HP) and the white-hot vehicle hurtles into the foe on its own (Steed: a skidding charge, Exoskeleton: the empty rig flung in an arc, Mecha: a thruster ramming dash), then blows up ON the foe in a big fireball that climbs into a smoke column. The chosen element is the accent on the blast (the element's hit clip + a coloured shock ring); the fire is the main read. The old element beam is gone."}], who: "blanche", boss: "pil", foes: 1, name: "Overload Burst", icon: "ic_overload-burst", tag: "Heroic · once a scene, at 0 HP while driving",
  intro: "A blow drops her to 0 HP inside the vehicle. Instead of going down, the vehicle overloads: alarms, red flashes, an EMP pulse. She bails out (landing on 1 HP) and the white-hot vehicle hurtles into a foe on its own, blowing up on it in a huge fireball.",
  rules: "The game asks at 0 HP (the heroic's prompt). She is set to 1 HP at the bail-out; the vehicle leaves the scene in the blast (next Compression Tech costs 1 Fabula Point). The blast's damage = her Crisis score, of the chosen type, at the ◆ beat.",
  tune: [...piTune(), TO("el", "Damage type", PI_EL.map((e) => e[0].toUpperCase() + e.slice(1)), 2), T("alarm", "Overload build-up (ms)", 900, 400, 1800, 10), T("fly", "Vehicle flight (ms)", 520, 250, 1200, 10), T("blast", "Blast size (% of foe)", 460, 200, 800, 10), T("smoke", "Smoke hold after the blast (ms)", 1800, 600, 4000, 50), T("dmg", "Crisis score shown", 27, 5, 60, 1), piTP()],
  beats: [
    piMountBeat,
    piSI("the blow that drops her to 0", async (C) => { const a = WA(), t = ORC; await stepIn(t, a, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", piCore(C.pv), { scale: a.s }); hitReact(C.pv.main, "heavy"); gameNum(a, 31); await wait(240); await backHome(t, { quiet: true }); }),
    { name: "Overload", note: "alarms, red flashes, the frame shakes, an EMP pulse", run: async (C) => { const V = C.pv, a = WA(), L = tv(C, "alarm"); sfx("Buzzer1", .3); sfx("ChargingA", .3);
      const emp = piFx("pi_emp", { x: V.base().x, y: V.base().y }, V.h * (V.key === "steed" ? 1.6 : .9)); tfStopAfter(emp, L, 300); rumble && rumble(true);
      await tween(L, EASE.lin, (u) => { V.kick = Math.sin(u * 90) * 3 * u; V.white = Math.max(0, Math.sin(u * Math.PI * 6)) * .35 * u; });
      for (let i = 0; i < nP(C, 10); i++) sparks(piPt(V, rnd(-.4, .4), rnd(.2, .9)), 2, PI_RED, .8); rumble && rumble(false); } },
    { name: "Bail out", note: "she jumps clear backwards and lands on 1 HP; the vehicle stays, glowing", run: async (C) => { const V = C.pv, a = WA(), b = { ...V.base() };
      V.parked = b; V.on = false; V.kick = 0; if (V.key === "mecha") { setPos(a, b.x - a.x, b.y - a.y); a.el.style.opacity = 1; sfx("Open4", .35); } a.lift = 0; setPos(a, a.dx, a.dy);
      sfx("jump1", .4); await moveActor(a, a.x + 110 * a.s, a.y, 480, EASE.quad, { hop: 120 * a.s }); sfx("SE_JUMPLANDA", .4); dustBurst(feet(a), { s: a.s }); hitReact(a, "light");
      V.white = .3; await wait(160); } },
    { name: "Ram", note: "the white-hot vehicle hurtles into the foe on its own", run: async (C) => { C.blastAt = await piRam(C, C.pv, ORC); } },
    { name: "Blast", gate: true, note: "it blows up ON the foe: a huge fireball (◆ = Crisis-score damage of the chosen type)", run: async (C) => { const a = WA(), t = ORC, V = C.pv, el = PI_GV && PI_GV.el ? PI_GV.el : PI_EL[tv(C, "el")], P = C.blastAt || feet(t);
      markGate(); flash("#ffffff", .9, 30, 320); sfx("SE_EXPLODE", .5); sfx("Explosion1", .45); shake(16, 650); V.remove(0);
      const bl = piFx("pi_blast", P, hgt(t) * tv(C, "blast") / 100, { z: 4100 }); tfStopAfter(bl, 900 + tv(C, "smoke"), 700);
      ring({ x: P.x, y: P.y - 6 }, { rgb: PI_EL_RGB[el], r1: 210 * t.s, ms: 520, s: t.s }); impactRays(center(t), nP(C, 12), 40, 300 * t.s, 260, PI_GOLD);
      hitReact(t, "heavy"); gameNum(t, PI_GV && PI_GV.dmg ? PI_GV.dmg : tv(C, "dmg"), { element: el });
      await wait(140); if (el !== "fire") { sfx(PI_EL_SFX[el], .35); clip(PI_EL_HIT[el], center(t), { scale: t.s * 1.2 }); } else sfx("Fire3", .35);
      for (let i = 0; i < nP(C, 14); i++) sparks({ x: P.x + rnd(-40, 40) * t.s, y: P.y - rnd(10, 90) * t.s }, 2, Math.random() < .5 ? PI_RED : PI_GOLD, 1);
      await wait(900 + tv(C, "smoke")); sfx("jump1", .3); await goHome(a, 480, { hop: 30 * a.s }); await wait(300); } },
  ] });

// ═════════ 6. Steel Witch (Heroic)
const PI_WITCH = ["Swap a module", "Next damaging spell +5", "Next healing spell +10"];
def("pi_witch", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Steel Witch", icon: "ic_steel-witch", tag: "Heroic · after her first spell each turn, while driving",
  intro: "After her first spell of the turn, the spell's circle spins on under the vehicle and its leftover magic streams into the frame: a module swap, a violet charge for the next attack spell, or green light for the next healing spell.",
  rules: "The game offers the three options after the spell resolves; the swap uses Flexible Configuration's card flip, the two charges stay as buff icons until used.",
  tune: [...piTune(), TO("opt", "Choice", PI_WITCH, 1), T("feed", "Magic feed (ms)", 700, 300, 1400, 10), piTP()],
  beats: [
    piMountBeat,
    piSI("her spell", async (C) => { const a = WA(), t = ORC; sfx("Magic1", .35); clip("097_light_one_2", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 22, { element: "light" }); await wait(500); }),
    { name: "Circle", note: "the spell's circle turns under the vehicle", run: async (C) => { const V = C.pv, a = WA(); sfx("Magic2", .3); C.circ = bbFx("aeg_circle", { x: V.base().x, y: V.base().y }, a, V.key === "mecha" ? 1.2 : .9); await wait(420); } },
    { name: "Feed", gate: true, note: "the magic streams into the frame (◆ = the option applies)", run: async (C) => { const V = C.pv, a = WA(), o = piOpt(C), rgb = o === 2 ? "120,240,150" : o === 1 ? "190,140,255" : PI_CYAN, L = tv(C, "feed");
      for (let i = 0; i < nP(C, 12); i++) { const st = { x: V.base().x + rnd(-110, 110) * a.s, y: V.base().y - rnd(0, 20) }; wait(i * L / 16).then(() => homing("hit", st, piCore(V), rgb, { ms: 420, arc: 60, r: 5 })).catch(() => {}); }
      sfx("Up1", .3); await wait(L); markGate(); if (C.circ) C.circ.stop(300);
      if (o === 0) { const ic = sprite(M.sprites.pilot_mod_gun, $("factors"), { x: piCore(V).x, y: piTop(V).y, h: 52 * a.s, z: 4400 }); sfx("Switch1", .35);
        await tween(160, EASE.sine, (u) => ic.set({ sx: 1 - u })); ic.swap ? ic.swap(M.sprites.pilot_mod_axe) : (ic.m.src = M.sprites.pilot_mod_axe); sfx("BattleCursor_2", .3); await tween(160, EASE.out, (u) => ic.set({ sx: u }));
        await tween(220, EASE.sine, (u) => ic.set({ y: lerp(piTop(V).y, piCore(V).y, u), opacity: 1 - u })); ic.remove(); sfx("Equip2", .35); sparks(piCore(V), nP(C, 7), PI_CYAN, .6); }
      else if (o === 1) { sfx("Powerup", .35); piFlash(V, "#b48cff", 520).catch(() => {}); const c = piFx("pi_core", piPt(V, 0, .15), V.h * (V.key === "steed" ? .9 : .45)); tfStopAfter(c, 700, 300); buffBeat(a); }
      else { sfx("Heal3", .35); const h = bbFx("gm_heal", feet(a), a, .9); tfStopAfter(h, 900, 300); buffBeat(a); }
      await wait(900); } },
  ] });

// ═════════ 7. Dynamic Synchronization (Heroic)
def("pi_sync", { status: "approved", changes: [{"id":"r2-sfx","re":"That's fine but update SE_SYS_Upgrade_New_success2 sfx with this sfx instead: Sound/Gundam.mp3","text":"Swapped: the sync moment (◆) now plays Gundam.mp3 instead of SE_SYS_Upgrade_New_success2."}], who: "blanche", boss: "pil", foes: 1, name: "Dynamic Synchronization", icon: "ic_dynamic-synchronization", tag: "Heroic · start of her turn, with a passenger or another driver",
  intro: "Blanche and Hina sync up: both engine cores light, a twin strand of light links the two pilots, and a ring runs over both as the bond locks in. With Hina as a passenger she rides on the bike; driving her own vehicle, both machines rev together.",
  rules: "The game asks at the start of her turn. From the ◆ beat both get the sync benefits (borrowed Attribute dice, Bond damage, the shared module attack, Hina acting next). Only the Steed carries a passenger (or a Seat module), so on Exoskeleton the page uses 'her own vehicle'.",
  tune: [...piTune(), TO("partner", "Partner", ["Hina aboard as a passenger", "Hina driving her own vehicle"], 0), T("link", "Link (ms)", 800, 400, 1600, 10), piTP()],
  beats: [
    piMountBeat,
    { name: "Partner", note: "Hina comes aboard, or her own vehicle is already out", run: async (C) => { const a = WA(), h = tfAllies()[0], V = C.pv; let pas = piOpt(C, "partner") === 0; if (V.key === "exo") pas = false; C.pas = pas;
      if (pas && V.key === "steed") { sfx("jump1", .35); await moveActor(h, OX(a) + 46 * a.s, OY(a) - 2, 460, EASE.quad, { hop: 60 * h.s }); h.el.style.zIndex = Math.round(a.y) + 1; h.lift = a.lift; setPos(h, h.dx, h.dy);
        addP("hit", { life: 1e9, update: (p) => { if (V.dead) { p.dead = true; return; } h.lift = a.lift; setPos(h, h.dx, h.dy); }, draw: () => {} }); sfx("BattleCursor_2", .3); }
      else if (pas) { sfx("jump1", .35); await moveActor(h, OX(a), OY(a), 420, EASE.quad, { hop: 90 * h.s }); fadeActor(h, 0, 160).catch(() => {}); }
      else { C.v2 = piVehicle(C, h, V.key === "exo" ? 1 : V.key === "mecha" ? 2 : 0); C.pv = V; }
      await wait(260); } },
    { name: "Link", gate: true, note: "two cores light, a twin strand links the pilots (◆ = synced)", run: async (C) => { const a = WA(), h = tfAllies()[0], V = C.pv, L = tv(C, "link");
      const p1 = () => piCore(V), p2 = () => (C.v2 ? piCore(C.v2) : C.pas ? (V.key === "steed" ? center(h) : piTop(V)) : center(h));
      sfx("Computer", .3); sfx("ChargingA", .25); const c1 = piFx("pi_core", piPt(V, 0, .15), V.h * (V.key === "steed" ? .8 : .4)); tfStopAfter(c1, L + 300, 300);
      if (C.v2) { const c2 = piFx("pi_core", piPt(C.v2, 0, .15), C.v2.h * (C.v2.key === "steed" ? .8 : .4)); tfStopAfter(c2, L + 300, 300); }
      addP("hit", { x: 0, y: 0, life: L + 600, draw: (c, p, t) => { const A = p1(), B = p2(), k = Math.min(1, t * (L + 600) / (L * .6)), al = t > .85 ? (1 - t) / .15 : 1;
        for (let s = 0; s < 2; s++) { c.strokeStyle = `rgba(${s ? PI_GOLD : PI_CYAN},${.85 * al})`; c.lineWidth = 3; c.beginPath();
          for (let i = 0; i <= 30 * k; i++) { const u = i / 30, x = lerp(A.x, B.x, u), y = lerp(A.y, B.y, u) + Math.sin(u * Math.PI * 4 + t * 14 + s * Math.PI) * 12 * Math.sin(u * Math.PI); i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
        glow(c, A.x, A.y, 26, PI_CYAN, .6 * al); glow(c, B.x, B.y, 26, PI_GOLD, .6 * al); } });
      await wait(L * .65); markGate(); sfx("Gundam", .4); sfx("Success_1", .3); /* r2: Gundam.mp3 replaces SE_SYS_Upgrade */ ring(V.base(), { rgb: PI_CYAN, r1: 170 * a.s, ms: 600, s: a.s }); ring(feet(h), { rgb: PI_GOLD, r1: 150 * h.s, ms: 600, s: h.s });
      buffBeat(a); buffBeat(h); await wait(L * .35 + 700); } },
  ] });

// ═════════ 8. Counterstrike (support module)
def("pi_counter", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Counterstrike module", icon: "ic_personal-vehicle", tag: "Support module · after a ranged hit on the vehicle · 1 IP",
  intro: "A foe's shot lands on the vehicle; a hidden turret answers at once with one quick return shot.",
  rules: "The game offers it after the ranged attack resolves (1 IP); 10 damage (15 at level 20, 20 at level 40) at the ◆ beat.",
  tune: [...piTune(), T("delay", "Answer delay (ms)", 260, 0, 700, 10), T("dmg", "Damage shown", 10, 5, 20, 5), piTP()],
  beats: [
    piMountBeat,
    piSI("the foe's ranged attack", async (C) => { await piFoeShot(C, ORC, WA(), 14); }),
    { name: "Return fire", gate: true, note: "the turret snaps round and fires back (◆ = the damage)", run: async (C) => { const V = C.pv, t = ORC; await wait(tv(C, "delay"));
      const g = piGun(V); sfx("Switch3", .3); await wait(90); sfx("Shot2", .45); piFx("pi_smg", { x: g.x, y: g.y + 30 * V.rider.s }, V.h * .35 * (V.key === "steed" ? 2 : 1), { flip: true }); tracer(g, center(t), PI_CYAN, 120);
      await wait(110); markGate(); piFx("pi_spark", center(t), hgt(t) * .55, { flip: true }); hitReact(t, "light"); gameNum(t, PI_GV && PI_GV.dmg ? PI_GV.dmg : tv(C, "dmg")); await wait(800); } },
  ] });

// ═════════ 9. Module attacks (the vehicle performs her Attack action)
def("pi_atk_mg", { status: "approved", changes: [{"id":"r2-sfx","re":"replace gun sfx use with this: Sound/Gun2.ogg, it's already a machine gun sound by itself","text":"Each burst now plays Gun2.ogg (from Sound/) once instead of the per-shot Shot1/Shot3 clicks. If you raise the Burst slider past about 1.1 s, it plays again so the sound covers the whole burst."}], who: "blanche", boss: "pil", foes: 2, name: "Machine Gun module · two attacks", icon: "ic_personal-vehicle", tag: "Attack action · two separate attacks, High Roll 0",
  intro: "The Machine Gun module's double attack: a burst at the first target, the barrel swings, a burst at the second (or the same one again).",
  rules: "Each burst is its own Accuracy Check (two-weapon rules: no multi, HR 0). The game plays one burst per attack with its own hit or miss.",
  tune: [...piTune(), TO("tg", "Targets", ["Two different foes", "The same foe twice"], 0), T("burst", "Burst (ms)", 520, 250, 1000, 10), T("gap", "Swing between (ms)", 260, 80, 700, 10), T("dmg", "Damage per burst", 11, 1, 40, 1), piTP()],
  beats: [
    piMountBeat,
    ...[0, 1].map((i) => ({ name: i ? "Second burst" : "First burst", gate: i === 0, note: i ? "the barrel swings, a second burst" : "a burst of tracers (◆ = first hit)", run: async (C) => { const V = C.pv, foes = tfFoes(), t = i && tv(C, "tg") === 0 && foes[1] ? foes[1] : foes[0];
      if (i) await wait(tv(C, "gap")); const g = piGun(V), L = tv(C, "burst"); const mz = piFx("pi_smg", { x: g.x, y: g.y + 30 * V.rider.s }, V.h * .35 * (V.key === "steed" ? 2 : 1), { flip: true, loop: true });
      const shots = Math.round(L / 75); for (let k = 0; k < shots; k++) { if (k % 15 === 0) sfx("Gun2", .45); /* r2: Gun2 is a full ~1.2 s machine-gun burst, once per 15 shots */ tracer(g, { x: center(t).x + rnd(-14, 14), y: center(t).y + rnd(-20, 20) }, PI_GOLD, 110); V.kick = 2; wait(40).then(() => { V.kick = 0; }).catch(() => {}); if (k === 2) { if (!i) markGate(); hitReact(t, "light"); gameNum(t, tv(C, "dmg")); } if (k % 2 === 0) piFx("pi_spark", center(t), hgt(t) * .4, { flip: true }); await wait(75); }
      mz.stop(120); await wait(i ? 700 : 120); } })),
  ] });
def("pi_atk_cannon", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Cannon module", icon: "ic_personal-vehicle", tag: "Attack action · ranged, HR + 14",
  intro: "The Cannon module charges for a breath, fires a plasma shell with a heavy recoil, and the shell bursts on the foe.",
  rules: "One Accuracy Check; the game plays the burst on a hit and a shell flying past on a miss.",
  tune: [...piTune(), T("charge", "Charge (ms)", 520, 200, 1200, 10), T("fly", "Shell flight (ms)", 300, 120, 700, 10), T("recoil", "Recoil (px)", 14, 0, 30, 1), T("dmg", "Damage shown", 24, 1, 60, 1), piTP()],
  beats: [
    piMountBeat,
    { name: "Charge", note: "light gathers at the barrel", run: async (C) => { const V = C.pv, g = piGun(V); sfx("ChargingA", .3); const ch = piFx("pi_core", { x: g.x, y: g.y + 40 * V.rider.s }, V.h * (V.key === "steed" ? .55 : .3)); await wait(tv(C, "charge")); ch.stop(120); } },
    { name: "Fire", gate: true, note: "recoil, the shell flies, the burst (◆ = the hit)", run: async (C) => { const V = C.pv, t = ORC, g = piGun(V), P = center(t);
      sfx("Gun2", .45); flash("#fff3d8", .25, 20, 120); tween(260, EASE.out, (u) => { V.kick = tv(C, "recoil") * (1 - u) * Math.min(1, u * 8); }).catch(() => {});
      const sh = { x: g.x, y: g.y }; addP("hit", { x: g.x, y: g.y, life: tv(C, "fly"), draw: (c, p, u) => { const x = lerp(g.x, P.x, u), y = lerp(g.y, P.y, u); glow(c, x, y, 26, PI_CYAN, .9); glow(c, x, y, 9, PI_WHITE, 1); } });
      dustBurst(feet(V.rider), { s: V.rider.s, n: 8 }); await wait(tv(C, "fly")); markGate(); sfx("SE_EXPLODE", .4); piFx("pi_pexp", P, hgt(t) * 1.5); impactRays(P, nP(C, 10), 30, 260 * t.s, 240, PI_CYAN); shake(9, 320); hitReact(t, "heavy"); gameNum(t, tv(C, "dmg")); await wait(1000); } },
  ] });
def("pi_atk_blade", { status: "approved", who: "blanche", boss: "pil", foes: 1, name: "Melee module · Claymore / Axe", icon: "ic_personal-vehicle", tag: "Attack action · melee",
  intro: "The vehicle closes in under thrust and the melee module comes down in one heavy cut, then it boosts back home.",
  rules: "The weapon category's usual hit or miss applies; the game plays this in place of her own weapon animation while she drives.",
  tune: [...piTune(), TO("mod", "Module", ["Claymore (sword)", "Axe (heavy)"], 0), T("dash", "Boost in (ms)", 380, 200, 800, 10), T("dmg", "Damage shown", 20, 1, 60, 1), piTP()],
  beats: [
    piMountBeat,
    { name: "Boost in", note: "thrusters flare, it closes in", run: async (C) => { const V = C.pv, a = WA(), t = ORC; sfx("DashA", .45); sfx("Overdrive", .2);
      piThrust(V, tv(C, "dash"));
      const f = front(t, 92 + (V.key === "steed" ? 40 : 10)); dustBurst(feet(a), { n: 8, s: a.s * .8 }); await moveActor(a, f.x, f.y, tv(C, "dash"), EASE.quad); } },
    { name: "Cut", gate: true, note: "one heavy cut (◆ = the hit)", run: async (C) => { const V = C.pv, t = ORC, axe = tv(C, "mod") === 1; lean(V.rider, 10 * V.rider.baseFlip, 120).catch(() => {});
      sfx(axe ? "Hammer" : "wslash", .5); bbFx(axe ? "bb_blunt" : "bb_xslash", center(t), t, axe ? 1.5 : 1.7); impactRays(center(t), nP(C, 10), 30, 220 * t.s, 220, axe ? "255,220,160" : BB_STEEL); sparks(center(t), nP(C, 12), PI_GOLD, .9); markGate(); hitReact(t, axe ? "heavy" : "normal"); shake(axe ? 9 : 5, 260); gameNum(t, tv(C, "dmg")); await wait(320); } },
    { name: "Boost back", note: "back home", run: async (C) => { const a = WA(), V = C.pv; lean(a, 0, 160).catch(() => {}); sfx("DashA", .3); piThrust(V, 420, .8); await goHome(a, 480, { hop: 6 }); await wait(300); } },
  ] });
