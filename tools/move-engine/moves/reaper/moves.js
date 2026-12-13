// ═════════ Reaper (custom class) — HOST-NEUTRAL (move-engine). Loads after core-martial head + takeover and core-heroic.
// Ten Reaper's Dirges, Keeper of the Dead's summon, and three cues: a Soul collected, Cross Reaping, Beyond Death.
// Palette: violet-black death; Collected Souls are red-violet (round 2: "use a purple, violet, or red purple colour scheme instead of white"); crimson for Execute.
// No floating text. Numbers, statuses (Doom, Frightened, Benign, Zombie) and the Soul clock are the game's own.
if (typeof GROUPS !== "undefined") Object.assign(GROUPS, { rpd: "Reaper's Dirges", rph: "Reaper · Heroic", rpc: "Reaper · passives (cues)" });
const RP_VIO = "150,90,255", RP_DEEP = "40,10,70", RP_SOUL = "205,95,255", RP_SOULC = "250,215,255", RP_BLOOD = "225,40,80", RP_ZOMB = "150,225,120", RP_DUSK = "255,150,110";
const RP_PAGE = typeof CASTER === "undefined";   // the page plays the KO itself; the game fades its own defeated tokens
const RP_TINT_SOUL = "hue-rotate(150deg) saturate(1.4) brightness(1.15)";
// a pixelfx effect, looped and/or tinted (same layers and size rule as pxfx)
function pxTint(key, pt, h, { filter = "", loop = false, rate = 1 } = {}) { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const o = { scale: h / (c.h * .55), rate, loop, filter }, L = [];
  if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", pt, { ...o, z: 3990 }));
  if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" }));
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }
const rpStop = (h, at, fade = 200) => bbStopAfter(h, at, fade);
const rpChest = (a) => ({ x: OX(a) + face(a) * wid(a) * .05, y: OY(a) - (a.lift || 0) - hgt(a) * .6 });
// one Soul as a small light (procedural accent): a pale-pink core in a red-violet halo
const soulDot = (s = 1) => (c) => { glow(c, 0, 0, 24 * s, RP_SOUL, .65); glow(c, 0, 0, 8 * s, RP_SOULC, 1); };
// THE PRICE: n Collected Souls leave the Reaper's chest, circle once and burn up in violet (every Dirge opens with it)
async function rpPrice(a, n, { ms = 760, dim = 0 } = {}) { if (dim) fdim(dim, 300, "#0b0414").catch(() => {}); const c0 = rpChest(a), R = wid(a) * .55;
  sfx("darkness1", .3); sfx("absorb1", .25);
  for (let i = 0; i < n; i++) { const a0 = i * Math.PI * 2 / n, d = i * 50;
    addP("hit", { x: c0.x, y: c0.y, life: ms + d, draw: (c, p, u) => { const k = Math.max(0, (u * (ms + d) - d) / ms); if (k <= 0) return; const an = a0 + k * 5, r = R * Math.sin(Math.min(1, k * 1.4) * Math.PI * .5) * (1 - k * .25);
      const x = p.x + Math.cos(an) * r, y = p.y - k * hgt(a) * .3 + Math.sin(an) * r * .35; if (k < .78) { glow(c, x, y, 22, RP_SOUL, .6); glow(c, x, y, 7, RP_SOULC, 1); }
      else { const e = (k - .78) / .22; glow(c, x, y, 30 * (1 + e), RP_VIO, .8 * (1 - e)); } } }); }
  await wait(ms * .78 + (n - 1) * 50); sfx("darkness3", .28); flashActor(a, "#b48cff", 240).catch(() => {}); ring(feet(a), { rgb: RP_VIO, r0: 10, r1: 120, ms: 420, w: 4, s: a.s }); await wait(ms * .22); }
// A SOUL COLLECTED: a pale soul lifts out of a fallen body, hangs, then streaks home into the Reaper
async function rpSoul(from, a, { n = 1, hang = 260, ms = 620, mp = 0 } = {}) { const c0 = { x: OX(from), y: OY(from) - hgt(from) * .55 }, to = rpChest(a);
  sfx("saint1", .22); twinkles(c0, { n: 6, r: 30, rgb: RP_SOUL });
  for (let i = 0; i < n; i++) { const st = { x: c0.x + (i - (n - 1) / 2) * 26, y: c0.y - 40 - i * 8 }; fly(c0, st, { ms: 300, ease: EASE.out, draw: soulDot(1) }).then(() => wait(hang)).then(() => fly(st, to, { ms, ease: EASE.in, arc: 90, draw: soulDot(1) })).catch(() => {}); await wait(90); }
  await wait(300 + hang + ms - 60); sfx("absorb1", .32); flashActor(a, "#e0a8ff", 280).catch(() => {}); twinkles(to, { n: 5 + 2 * n, r: 24, rgb: RP_SOUL });
  if (mp) gameNum(a, mp, { kind: "gain", resource: "mp" }); await wait(260); }
// THE KO (page only): the game fades its own defeated tokens
async function rpKO(t, ms = 520) { if (!RP_PAGE) return; hitReact(t, "strong"); dustBurst(feet(t), { n: 6, s: t.s * .7 }); await wait(160); fadeActor(t, 0, ms).catch(() => {}); await wait(ms * .6); }
const RP_KILL = ["No", "Yes, this is a kill"];

// ═════════ Executioner's Gallow (Dirge, 2 Souls): a free attack, Execute (×2 against a creature in Crisis), Dark.
def("gallow", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Executioner's Gallow", icon: "i_gallow", tag: "Dirge · 2 Souls · free attack, Execute, Dark",
  intro: "Two Souls burn up, the blade goes black. One run-up, then the executioner's chop from above: a black gallows-blade falls with the swing. Against a creature in Crisis the cut flares crimson (Execute).",
  rules: "Replaces the attack's animation (like a strike); the weapon's own hit sound and clip stay. Miss = the normal attack, missing. Execute doubles the number; the game decides it.",
  tune: [TW_M(), TO("res", "Result", RES_ONE, 0), TO("crisis", "Target in Crisis (Execute)", ["No", "Yes"], 1), T("run", "Run-up time (ms)", 320, 200, 600, 10), T("lift", "Blade height above the target (px)", 170, 60, 320, 10), T("stop", "Freeze on the hit (ms)", 150, 0, 400, 10), T("shk", "Shake (px)", 14, 0, 30, 1), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("dmg", "Weapon damage, example", 24, 5, 60, 1), TP()],
  beats: [
    { name: "The price", note: "2 Souls burn up, the blade blackens", run: async (C) => { const a = WA(); C.r = bbResults(C, [ORC])[0]; await rpPrice(a, 2, { dim: tv(C, "dim") / 100 }); if (C.r.hit) edgeGlint(a, { ms: 380, rgb: RP_VIO }); await wait(200); } },
    { name: "One run-up", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C); if (!C.r.hit) { await bbPlainMiss(a, [t], w, false); return; }
      sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, 92); await trailMove(a, f.x, f.y, tv(C, "run")); } },
    { name: "The gallows", gate: true, note: "a black blade drops with the swing; crimson on Execute", run: async (C) => { if (!C.r.hit) return; const a = WA(), t = ORC, w = bbMelee(C), c = center(t), ex = tv(C, "crisis") === 1;
      const top = { x: OX(t), y: OY(t) - hgt(t) - tv(C, "lift") };
      await liftTo(a, 26 * a.s, 140); sfx("darkness2", .35);
      addP("hit", { x: top.x, y: top.y, life: 360, draw: (cx, p, u) => { const y = lerp(p.y, c.y, EASE.in(u)), k = Math.sin(u * Math.PI) * .6 + .4; cx.fillStyle = `rgba(${RP_DEEP},${.9 * k})`; bladePoly(cx, p.x - 6, y - 150, p.x + 6, y + 10, 46); cx.fillStyle = `rgba(${ex ? RP_BLOOD : RP_VIO},${.85 * k})`; bladePoly(cx, p.x - 3, y - 140, p.x + 3, y + 6, 18); } });
      await wait(250); sfx(w.swing, .35); sfx("slashL", .45); lean(a, 20 * a.baseFlip, 80).catch(() => {}); liftTo(a, 0, 120).catch(() => {});
      slashSheet(c, -1.45, { L: hgt(t) * 1.25, w: 32 * t.s, rgb: ex ? RP_BLOOD : RP_VIO, ms: 380 }); rpStop(bbFx("dark_crescent", { x: c.x, y: c.y + hgt(t) * .3 }, t, 1.1), 480, 120); markGate();
      bbLand(t, C.r, w, tv(C, "dmg") * (ex ? 2 : 1), { tier: "strong" });
      if (ex) { flash("#ff2d55", .38, 25, 220).catch(() => {}); sfx("darkness5", .4); impactRays(c, nP(C, 16), 16, 240 * t.s, 340, RP_BLOOD); }
      else { flash("#b48cff", .25, 25, 180).catch(() => {}); impactRays(c, nP(C, 10), 12, 200 * t.s, 300, RP_VIO); }
      sparks(c, nP(C, 16), ex ? RP_BLOOD : RP_VIO, 1.1); rpStop(bbFx("dark_burst", { x: c.x, y: c.y + hgt(t) * .3 }, t, .8), 900, 300);
      npcBar(t, 240, ex ? 60 : 160, 240); shake(tv(C, "shk"), 340).catch(() => {}); await hitstop(tv(C, "stop")); await wait(480); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async (C) => { fdim(0, 360).catch(() => {}); if (C.r && C.r.hit) await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

// ═════════ Spirit Cleaver (Dirge, 3 Souls): a free attack with Multi 3, Dark, +13 damage.
def("cleaver", { status: "approved", who: "zarg", boss: "rpd", foes: 3, name: "Spirit Cleaver", icon: "i_cleaver", tag: "Dirge · 3 Souls · free attack, Multi 3, Dark",
  intro: "Three Souls are fed to the weapon: it burns with black spirit-fire. One run-up, then three cleaving arcs, one per target, each leaving a violet crescent.",
  rules: "Replaces the attack's animation. Multi 3: one swing per target, each with its own check and number. Each kill can set off Cross Reaping (its own cue).",
  tune: [TW_M(), TO("res", "Result", RES_MULTI, 0), T("gap", "Time between cuts (ms)", 190, 80, 450, 10), T("run", "Run-up time (ms)", 340, 200, 600, 10), T("fire", "Spirit-fire size (%)", 100, 40, 200, 10), T("stop", "Freeze on the last cut (ms)", 130, 0, 400, 10), T("shk", "Shake on the last cut (px)", 12, 0, 30, 1), T("dmg", "Damage per cut, example", 21, 5, 60, 1), TP()],
  beats: [
    { name: "The price", note: "3 Souls burn up and catch on the blade", run: async (C) => { const a = WA(); C.L = foeList(); C.R = bbResults(C, C.L, true); await rpPrice(a, 3, { dim: .35 });
      C.fire = pxTint("dark_flame", hand(a), hgt(a) * .7 * tv(C, "fire") / 100, { loop: true }); sfx("fire1", .3); edgeGlint(a, { ms: 380, rgb: RP_VIO }); await wait(380); } },
    { name: "One run-up", run: async (C) => { const a = WA(), w = bbMelee(C); if (!bbAnyHit(C.R)) { if (C.fire) C.fire.stop(150); await bbPlainMiss(a, C.L, w, false); return; } await bbRunTo(a, C.L, tv(C, "run")); } },
    { name: "Three cuts", gate: true, note: "one arc per target, a crescent each", run: async (C) => { if (!bbAnyHit(C.R)) return; const a = WA(), w = bbMelee(C), angs = [-.6, .55, -1.1];
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], c = center(t), last = i === C.L.length - 1; await lean(a, (i % 2 ? 16 : -14) * a.baseFlip, 70); sfx(last ? "slashL" : w.swing, .4); afterimage(a, { opacity: .35, ms: 220 });
        slashSheet(c, angs[i % 3], { L: hgt(t) * 1.05, w: (last ? 30 : 22) * t.s, rgb: RP_VIO, ms: 300 }); if (i === 0) markGate();
        if (C.R[i].hit) rpStop(bbFx("dark_crescent", { x: c.x, y: c.y + hgt(t) * .3 }, t, .9), 420, 120); bbLand(t, C.R[i], w, tv(C, "dmg") + 13, { tier: last ? "strong" : "normal" }); if (C.R[i].hit) sparks(c, nP(C, 8), RP_VIO, .9);
        if (last) { shake(tv(C, "shk"), 300).catch(() => {}); await hitstop(tv(C, "stop")); } await wait(tv(C, "gap")); }
      if (C.fire) C.fire.stop(300); await wait(380); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async (C) => { fdim(0, 360).catch(() => {}); if (bbAnyHit(C.R || [])) await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

// ═════════ Reaper's Scythe (Dirge, 3 Souls): Doom; on a Doomed target the countdown drops by 1. No check.
def("scythe", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Reaper's Scythe", icon: "i_scythe", tag: "Dirge · 3 Souls · Doom, no check",
  intro: "Three Souls burn up. Behind the target a great spectral scythe rises out of the dark and draws one slow arc through it: nothing bleeds, but its time has started. On a target already Doomed the scythe strikes the countdown instead: a hard bell and a ring snapping tight.",
  rules: "No check, no damage. The Doom status and its countdown are the game's own display. Elites, Champions and bosses are immune (the game shows its Immune).",
  tune: [TO("doomed", "The target", ["Not Doomed yet: Doom", "Already Doomed: countdown −1"], 0), T("size", "Scythe size (%)", 160, 80, 260, 10), T("hold", "Hold before the arc (ms)", 420, 100, 900, 20), T("dim", "Scene dim (%)", 60, 0, 85, 5)],
  beats: [
    { name: "The price", note: "3 Souls burn up", run: async (C) => { await rpPrice(WA(), 3, { dim: tv(C, "dim") / 100 }); } },
    { name: "The scythe rises", note: "a spectral scythe looms behind the target", run: async (C) => { const t = ORC; sfx("darkness2", .4); sfx("wind7", .25); lean(WA(), -8 * WA().baseFlip, 300).catch(() => {});
      C.h = pxTint("nox_reap", { x: OX(t) - face(t) * wid(t) * .15, y: OY(t) }, hgt(t) * tv(C, "size") / 100, { filter: "hue-rotate(110deg) saturate(1.2)" }); ring(feet(t), { rgb: RP_VIO, r0: 20, r1: 140, ms: 700, w: 4, s: t.s }); await wait(tv(C, "hold")); } },
    { name: "The arc", gate: true, note: "Doom, or the countdown drops", run: async (C) => { const t = ORC, again = tv(C, "doomed") === 1; markGate(); sfx("swingf", .35); await wait(160);
      if (!again) { sfx("bell1", .45); statusBeat(t); flashActor(t, "#9a6bff", 420).catch(() => {}); bbShiver(t, 420).catch(() => {}); ring(center(t), { rgb: RP_VIO, r0: 140, r1: 30, ms: 600, w: 5, sy: 1, layer: "hit", s: t.s }); }
      else { sfx("bell3", .5); sfx("crack", .3); flash("#b48cff", .25, 20, 160).catch(() => {}); for (let i = 0; i < 2; i++) ring(center(t), { rgb: i ? "255,255,255" : RP_VIO, r0: 170 - i * 30, r1: 26, ms: 360, w: 6 - i * 2, sy: 1, layer: "hit", s: t.s }); hitReact(t, "normal"); shake(6, 200).catch(() => {}); }
      await wait(900); rpStop(C.h, 0, 400); fdim(0, 500).catch(() => {}); lean(WA(), 0, 300).catch(() => {}); await wait(450); } },
  ] });

// ═════════ Harvest Moon (Dirge, 1 Soul): HR + 15 Dark (Lv.30 +20, Lv.40 +30); a kill on a non-undead creature fills 2 more sections.
def("harvest", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Harvest Moon", icon: "i_harvest", tag: "Dirge · 1 Soul · Dark spell-strike, a kill pays 3 Souls",
  intro: "One Soul burns up. A black moon rises over the target and eclipses, then its rim falls as a crescent blade. On a kill three Souls come home: the one you always earn, and the two the moon adds.",
  rules: "Its own check (MIG + WLP). Numbers are the game's. The extra Souls only come from a non-undead creature.",
  tune: [TO("res", "Result", RES_ONE, 0), TO("ko", "The hit is a kill", RP_KILL, 1), T("moon", "Moon size (%)", 120, 60, 220, 10), T("rise", "Moon rising (ms)", 900, 400, 1800, 20), T("dim", "Scene dim (%)", 60, 0, 85, 5), T("dmg", "Damage, example", 38, 10, 90, 1)],
  beats: [
    { name: "The price", note: "1 Soul burns up", run: async (C) => { C.r = bbResults(C, [ORC])[0]; await rpPrice(WA(), 1, { dim: tv(C, "dim") / 100 }); } },
    { name: "The moon rises", note: "an eclipse above the target", run: async (C) => { const t = ORC, a = WA(); sfx("magic3", .35); sfx("darkness2", .3); lean(a, -8 * a.baseFlip, 300).catch(() => {}); liftTo(a, 8 * a.s, 400).catch(() => {});
      C.mp = { x: OX(t), y: OY(t) - hgt(t) * 1.75 }; C.h = pxTint("dark_rahu_eclipse", { x: C.mp.x, y: C.mp.y + hgt(t) * .45 }, hgt(t) * tv(C, "moon") / 100); await wait(tv(C, "rise")); } },
    { name: "The harvest", gate: true, note: "the rim falls as a crescent blade", run: async (C) => { const t = ORC, a = WA(), c = center(t); sfx("swingd", .4);
      await fly(C.mp, c, { ms: 220, ease: EASE.in, draw: (cx, p) => { cx.rotate(p.ang + Math.PI / 2); cx.fillStyle = `rgba(${RP_VIO},.9)`; bladePoly(cx, 0, -70, 0, 70, 30); cx.fillStyle = "rgba(255,255,255,.95)"; bladePoly(cx, 0, -60, 0, 60, 8); } });
      markGate(); rpStop(C.h, 0, 300);
      if (C.r.hit) { sfx("slashL", .45); sfx("darkness5", .35); slashSheet(c, -.35, { L: hgt(t) * 1.2, w: 30 * t.s, rgb: RP_VIO, ms: 340 }); rpStop(bbFx("dark_crescent", { x: c.x, y: c.y + hgt(t) * .3 }, t, 1.1), 480, 120);
        gameNum(t, tv(C, "dmg"), { element: "dark", crit: C.r.crit }); hitReact(t, "strong"); flash("#b48cff", .25, 20, 180).catch(() => {}); shake(10, 300).catch(() => {}); npcBar(t, 240, tv(C, "ko") ? 0 : 200, 240); }
      else gameNum(t, 0, { kind: "miss" });
      await wait(420); lean(a, 0, 200).catch(() => {}); liftTo(a, 0, 300).catch(() => {}); } },
    { name: "Three Souls", note: "only on a kill", run: async (C) => { if (!C.r.hit || !tv(C, "ko")) { fdim(0, 400).catch(() => {}); await wait(300); return; } const t = ORC; await rpKO(t); await rpSoul(t, WA(), { n: 3 }); fdim(0, 500).catch(() => {}); await wait(300); } },
  ] });

// ═════════ Soul Strike (Dirge, 1 Soul): fires a departed soul, HR + 5 Dark (magic), then another Dirge as a free action.
// Round 2: Ragnarok Online's own Soul Strike: its ghost-head projectile (data.grf texture\effect\ghost01-03) and ef_soulstrike.wav.
const RP_GHOST = (typeof Image !== "undefined" && M.sprites.ro_ghost1) ? [1, 2, 3].map((n) => { const i = new Image(); i.src = M.sprites["ro_ghost" + n]; return i; }) : [];
const ghostShape = (s, born) => (c) => { const im = RP_GHOST[Math.floor((performance.now() - born) / 75) % 3]; if (!im || !im.complete) { glow(c, 0, 0, 20 * s, RP_SOUL, .8); return; }
  c.imageSmoothingEnabled = false; const w = 64 * s; glow(c, 0, 0, w * .55, RP_SOUL, .35); c.drawImage(im, -w / 2, -w / 2, w, w); };
function rpHitSfx(C, last) { const v = tv(C, "hitvol") / 100, k = tv(C, "hitsfx"); sfx(["ro_hit", "ro_enemyhit", "blowS"][k], .6 * v); if (last) sfx("darkness3", .3 * v); }
def("strike", { who: "zarg", boss: "rpd", foes: 1, name: "Soul Strike", icon: "i_strike", tag: "Dirge · 1 Soul · RO's ghost bolts, then a free Dirge",
  changes: [{ id: "r2-ro", re: "launch soul projectile at the target, check this reference from Ragnarok online … Can we grab the Ragnarok online vfx projectile and sfx directly", text: "Yes: both come straight from the RO client (data.grf). The projectile is RO's own Soul Strike ghost head (its three frames, cycling as it flies) and every bolt plays RO's ef_soulstrike.wav. Like in RO, the ghosts fly one after another; a slider sets how many (3 by default). The one number lands with the first bolt." },
  { id: "r3-hit", re: "good direction, can you add some impact sfx when the soul hit too", text: "Each ghost now plays an impact sound as it bursts on the target, and the last one adds a dark thud underneath. Two of the choices also come from the RO client: ef_hit2 (RO's hit-effect sound, the default) and _enemy_hit_normal1 (RO's sound for an enemy taking a hit). The third is our game's own blow. Pick one with the Impact sound switch; the volume has its own slider." }],
  intro: "Ragnarok Online's Soul Strike: screaming ghost heads fly from the Reaper's hand one after another and burst on the target. The Reaper stays lit for the free Dirge that follows.",
  rules: "Its own check (INS + WLP), magic damage, one number. The free Dirge plays its own animation right after. The ghost art and sound are RO rips: they upload to Forge with the build.",
  tune: [TO("res", "Result", RES_ONE, 0), T("n", "Ghost bolts", 3, 1, 5, 1), T("gap", "Time between bolts (ms)", 140, 60, 300, 10), T("fly", "Flight time (ms)", 420, 200, 800, 10), T("size", "Ghost size (%)", 130, 60, 250, 10), TO("hitsfx", "Impact sound", ["RO hit (ef_hit2)", "RO enemy hit", "Game blow"], 0), T("hitvol", "Impact volume (%)", 50, 10, 100, 5), T("dmg", "Damage, example", 18, 5, 50, 1)],
  beats: [
    { name: "The hand", note: "a violet glow gathers", run: async (C) => { const a = WA(); C.r = bbResults(C, [ORC])[0]; sfx("magic1", .3); lean(a, -10 * a.baseFlip, 260).catch(() => {}); twinkles(hand(a), { n: 8, r: 26, rgb: RP_SOUL }); await wait(380); } },
    { name: "Ghost bolts", gate: true, note: "RO's ghost heads, one after another", run: async (C) => { const a = WA(), t = ORC, c = center(t), s = tv(C, "size") / 100 * a.s, n = tv(C, "n"); lean(a, 12 * a.baseFlip, 90).catch(() => {});
      const shots = []; for (let i = 0; i < n; i++) { const from = { x: hand(a).x, y: hand(a).y + (i - (n - 1) / 2) * 14 }, to = C.r.hit ? { x: c.x + rnd(-14, 14), y: c.y + rnd(-18, 18) } : { x: c.x - 80, y: c.y - 70 - i * 10 };
        sfx("ro_soulstrike", .45); const born = performance.now();
        shots.push(fly(from, to, { ms: tv(C, "fly"), ease: EASE.quad, arc: 24 + i * 10, draw: ghostShape(s, born) }).then(() => { if (!C.r.hit) return; if (i === 0) { markGate(); gameNum(t, tv(C, "dmg"), { element: "dark", crit: C.r.crit }); npcBar(t, 240, 222, 240); }
          rpHitSfx(C, i === n - 1); hitReact(t, "normal"); flashActor(t, "#c58cff", 160).catch(() => {}); addP("hit", { x: to.x, y: to.y, life: 260, draw: (cx, p, u) => glow(cx, p.x, p.y, 46 * (1 + u), RP_SOUL, .8 * (1 - u)) }); }));
        await wait(tv(C, "gap")); }
      await Promise.all(shots); if (!C.r.hit) { markGate(); gameNum(t, 0, { kind: "miss" }); } await wait(400); lean(a, 0, 160).catch(() => {}); } },
    { name: "A free Dirge", note: "the Reaper stays lit; the next Dirge's own animation follows", run: async () => { const a = WA(); sfx("up2", .25); flashActor(a, "#b48cff", 420).catch(() => {}); ring(feet(a), { rgb: RP_VIO, r0: 20, r1: 110, ms: 500, w: 4, s: a.s }); await wait(600); } },
  ] });

// ═════════ Rest in Peace (Dirge, 3 Souls): HR + 40 Dark (Lv.30 +55, Lv.40 +75), Benign.
// Round 2: "doesn't look like a high damage move … the Reaper performs a power slash at the target, precise, as to free them of suffering".
def("rip", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Rest in Peace", icon: "i_rip", tag: "Dirge · 3 Souls · one precise killing cut, Benign",
  changes: [{ id: "r2-slash", re: "Doesn't look like a high damage moves, revise the concept like this instead: The Reapers performs a power slash at the target, precised, as to free them of suffering", text: "Rebuilt as one precise power slash. The field greys and goes still, one bell, the blade glints. The Reaper crosses in a blink and is already past the target. A beat of silence, then a thin bright line opens across it, a hard white flash, a long freeze and a heavy hit. A red-violet soul drifts up out of the target, freed, before the blade is sheathed." }],
  intro: "Mercy, delivered as one cut. The field greys and goes still; a bell; the blade glints. The Reaper crosses in a blink and stands past the target. A beat of silence, then the cut opens: a thin bright line, a white flash, a long freeze, a heavy number. A soul drifts up out of the target, freed, as the blade is sheathed.",
  rules: "Its own check (INS + WLP). Benign is the game's status display. Replaces nothing: it is the Dirge's own animation, so the weapon look comes from the first slider.",
  tune: [TW_M(), TO("res", "Result", RES_ONE, 0), T("still", "Stillness before the cut (ms)", 650, 200, 1400, 20), T("silence", "Silence before the cut opens (ms)", 420, 100, 900, 20), T("stop", "Freeze on the cut (ms)", 280, 0, 500, 10), T("shk", "Shake (px)", 18, 0, 40, 1), T("dim", "Scene grey (%)", 60, 0, 85, 5), T("dmg", "Damage, example", 74, 20, 160, 1), TP()],
  beats: [
    { name: "The price", note: "3 Souls burn up", run: async (C) => { C.r = bbResults(C, [ORC])[0]; await rpPrice(WA(), 3); } },
    { name: "Stillness", note: "the field greys, one bell, the blade glints", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 500, "#16161e").catch(() => {}); vignette(.6, 500).catch(() => {});
      sfx("bell1", .45); edgeGlint(a, { ms: 420, rgb: "235,225,255" }); lean(a, -6 * a.baseFlip, 400).catch(() => {}); await wait(tv(C, "still")); } },
    { name: "The crossing", note: "a blink: already past the target", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C); if (!C.r.hit) { await bbPlainMiss(a, [t], w, false); return; }
      sfx("dash", .4); sfx(w.swing, .35); afterimage(a, { opacity: .45, ms: 260 }); const past = { x: OX(t) - face(t) * wid(t) * 1.0 - 40, y: OY(t) + 6 };
      speedLines(true); await trailMove(a, past.x, past.y, 110); speedLines(false); lean(a, 14 * a.baseFlip, 120).catch(() => {}); C.cut = { x: center(t).x, y: center(t).y }; await wait(tv(C, "silence")); } },
    { name: "The cut opens", gate: true, note: "a bright line, a white flash, a long freeze", run: async (C) => { if (!C.r.hit) return; const t = ORC, w = bbMelee(C), c = C.cut;
      markGate(); sfx("slashL", .5); sfx("darkness3", .35); slashSheet(c, -.12, { L: hgt(t) * 2.4, w: 12 * t.s, rgb: "235,225,255", ms: 520, core: .6 }); slashSheet(c, -.12, { L: hgt(t) * 2.6, w: 34 * t.s, rgb: RP_VIO, ms: 420 });
      flash("#ffffff", .7, 20, 320).catch(() => {}); clip(w.clip, c, { scale: t.s * w.scale * 1.2, z: 4000 }); gameNum(t, tv(C, "dmg"), { element: "dark", crit: C.r.crit }); hitReact(t, "strong");
      impactRays(c, nP(C, 16), 16, 280 * t.s, 380, "235,225,255"); npcBar(t, 240, 240 - tv(C, "dmg"), 240); shake(tv(C, "shk"), 420).catch(() => {}); await hitstop(tv(C, "stop")); statusBeat(t);
      fly(c, { x: c.x, y: c.y - hgt(t) * .9 }, { ms: 1000, ease: EASE.out, draw: soulDot(1.2) }).catch(() => {}); await wait(700); } },
    { name: "Sheathed", note: "the blade is put away, colour returns", run: async (C) => { const a = WA(); if (C.r && C.r.hit) { sfx("shing", .45); lean(a, 0, 200).catch(() => {}); await wait(300); }
      vignette(0, 500).catch(() => {}); fdim(0, 600).catch(() => {}); if (C.r && C.r.hit) await backHome(a, { quiet: true }); await wait(300); } },
  ] });

// ═════════ Death's Shadow (Dirge, 6 Souls = the whole clock): HR + 100 Dark (Lv.30 +140, Lv.40 +190); a kill makes every other enemy Frightened.
// Round 2: "keep this sequence, but instead of a magical spell, have the reaper jump in, flip mid air and dive into a slash while the vfx sequence is playing".
def("shadow", { status: "approved", who: "zarg", boss: "rpd", foes: 2, name: "Death's Shadow", icon: "i_shadow", tag: "Dirge · 6 Souls · the ultimate: a diving slash, a kill Frightens the rest",
  changes: [{ id: "r2-dive", re: "I really like this, keep this sequence, but instead of a magical spell, have the reapers jumps in do a flip mid air and dive into a slash while the vfx sequence is playing as well", text: "The sequence is kept beat for beat (6 Souls, the dark, the towering aura, the vortex and hands, the eruption, Frightened). Now the Reaper acts in it: as the vortex opens he crouches and leaps high toward the target, flips once at the top of the arc while the hands reach up, then dives straight down into a slash that lands with the eruption. He walks back after the Frightened beat." }],
  intro: "The whole clock is spent. Six Souls spiral up and the world goes black; Death's aura towers over the Reaper. As a vortex opens under the target and hands reach out of it, the Reaper leaps, flips at the top of the arc and dives into a slash that lands with the eruption: a white-violet flash, a long freeze. If the target dies, every other enemy shudders, Frightened.",
  rules: "Its own check (MIG + WLP). Numbers and Frightened are the game's.",
  tune: [TW_M(), TO("res", "Result", RES_ONE, 0), TO("ko", "The target falls", RP_KILL, 1), T("build", "Darkness building (ms)", 1400, 600, 2400, 20), T("jump", "Jump height (px)", 260, 120, 420, 10), T("air", "Time in the air (ms)", 620, 300, 1100, 20), T("size", "Eruption size (%)", 150, 80, 260, 10), T("stop", "Freeze on the fall (ms)", 260, 0, 500, 10), T("shk", "Shake (px)", 28, 0, 50, 1), T("dim", "Scene dim (%)", 85, 0, 95, 5), T("dmg", "Damage, example", 168, 60, 300, 1), TP()],
  beats: [
    { name: "The whole clock", note: "6 Souls spiral up", run: async (C) => { C.L = foeList(); C.r = bbResults(C, [C.L[0]])[0]; await rpPrice(WA(), 6, { ms: 1000, dim: .5 }); } },
    { name: "Death itself", note: "the world goes black, an aura towers, the vortex opens", run: async (C) => { const a = WA(), t = C.L[0], ms = tv(C, "build"); fdim(tv(C, "dim") / 100, 500, "#06010c").catch(() => {});
      sfx("darkness5", .45); sfx("magic4", .3); rumble(true); lean(a, -10 * a.baseFlip, 400).catch(() => {});
      C.aura = pxTint("dark_aura_radtower", feet(a), hgt(a) * 1.7, { loop: true }); C.vort = bbFx("dark_vortex", feet(t), t, 1.6); for (let s = 2; s <= 6; s += 2) { shake(s, ms / 3).catch(() => {}); await wait(ms / 3); } } },
    { name: "The leap", note: "a crouch, a high arc, one flip while the hands reach up", run: async (C) => { const a = WA(), t = C.L[0], air = tv(C, "air");
      rpStop(C.aura, 0, 250); await squash(a, 1.1, .86, 120); sfx("jump1", .4); sfx("wind7", .3); dustBurst(feet(a), { n: 10, s: a.s }); squash(a, 1, 1, 120).catch(() => {});
      const f = front(t, 60); C.hands = bbFx("nox_hands", feet(t), t, 1.3); sfx("darkness2", .35); afterimage(a, { opacity: .35, ms: 300 });
      liftTo(a, tv(C, "jump") * a.s, air * .55, EASE.out).catch(() => {}); trailMove(a, f.x, f.y, air * .8).catch(() => {}); await wait(air * .3);
      sfx("swingf", .35); await lean(a, -360 * a.baseFlip, air * .45, EASE.inOut || EASE.sine); a.rot = 0; setPos(a, a.dx, a.dy); await wait(air * .1); } },
    { name: "The dive", gate: true, note: "straight down into the slash, the eruption lands with it", run: async (C) => { const a = WA(), t = C.L[0], c = center(t), w = bbMelee(C); rumble(false);
      lean(a, 24 * a.baseFlip, 120).catch(() => {}); sfx(w.swing, .4); await liftTo(a, 0, 150, EASE.in);
      slashSheet(c, -1.05, { L: hgt(t) * 1.8, w: 40 * t.s, rgb: RP_VIO, ms: 420 }); slashSheet(c, -1.05, { L: hgt(t) * 1.6, w: 12 * t.s, rgb: "245,230,255", ms: 360, core: .6 });
      sfx("explosion2", .5); sfx("darkness3", .45); sfx("slashL", .45); rpStop(bbFx("dark_eruption", feet(t), t, tv(C, "size") / 100 * 1.4), 1600, 400); markGate(); flash("#e6d6ff", .6, 30, 320).catch(() => {}); shake(tv(C, "shk"), 700).catch(() => {}); dustBurst(feet(a), { n: 12, s: a.s });
      if (C.r.hit) { gameNum(t, tv(C, "dmg"), { element: "dark", crit: C.r.crit }); hitReact(t, "strong"); npcBar(t, 240, tv(C, "ko") ? 0 : 60, 240); impactRays(c, nP(C, 18), 18, 300 * t.s, 420, RP_VIO); } else gameNum(t, 0, { kind: "miss" });
      await hitstop(tv(C, "stop")); rpStop(C.hands, 300, 300); rpStop(C.vort, 300, 300); await wait(700); lean(a, 0, 200).catch(() => {}); } },
    { name: "Frightened", note: "only on a kill: the others shudder", run: async (C) => { const a = WA(), t = C.L[0];
      if (C.r.hit && tv(C, "ko")) { await rpKO(t); sfx("stare", .4); for (const o of C.L.slice(1)) { statusBeat(o); bbShiver(o, 520).catch(() => {}); flashActor(o, "#9a6bff", 360).catch(() => {}); } await wait(500); await rpSoul(t, a); }
      fdim(0, 700).catch(() => {}); await backHome(a, { quiet: true }); await wait(300); } },
  ] });

// ═════════ Corpse Explosion (Dirge, 1 Soul): a free action on a kill, 15 Dark to every enemy (Lv.30 25, Lv.40 35). Once per turn.
def("corpse", { status: "approved", who: "zarg", boss: "rpd", foes: 3, name: "Corpse Explosion", icon: "i_corpse", tag: "Dirge · 1 Soul · on a kill: Dark to every enemy",
  intro: "Plays right after a kill (the first beat on this page is the kill, a stand-in). One Soul is spent into the body: it swells with violet light, pulses three times, and bursts. The shockwave rolls over every other enemy.",
  rules: "A free action, only right after you reduce an enemy to 0 HP, once per turn. No check. Port: the burst sits where the fallen creature stood.",
  tune: [T("pulses", "Pulses before the burst", 3, 1, 5, 1), T("pulse", "Time between pulses (ms)", 230, 120, 400, 10), T("size", "Burst size (%)", 140, 60, 240, 10), T("shk", "Shake (px)", 20, 0, 40, 1), T("dmg", "Damage, example", 25, 10, 50, 1), TP()],
  beats: [
    { name: "Into the body", note: "1 Soul flies into the corpse", run: async (C) => { const a = WA(), L = foeList(); C.body = L[0]; C.L = L.slice(1); C.pt = { x: OX(C.body), y: OY(C.body) };
      sfx("absorb1", .3); await fly(rpChest(a), { x: C.pt.x, y: C.pt.y - 40 }, { ms: 420, ease: EASE.quad, arc: 80, draw: soulDot(1) }); } },
    { name: "Swelling", note: "violet pulses", run: async (C) => { const n = tv(C, "pulses"), g = tv(C, "pulse");
      for (let i = 0; i < n; i++) { sfx("darkness1", .25 + i * .06); const r = 40 + i * 22; addP("hit", { x: C.pt.x, y: C.pt.y - 30, life: g * 1.4, draw: (cx, p, u) => glow(cx, p.x, p.y, r * (1 + u * .5), RP_VIO, .8 * (1 - u)) }); ring(C.pt, { rgb: RP_VIO, r0: 10, r1: r * 1.6, ms: g * 1.3, w: 3, s: 1 }); shake(1 + i, g * .6).catch(() => {}); await wait(g * (1 - i * .12)); } } },
    { name: "The burst", gate: true, note: "every other enemy is hit", run: async (C) => { sfx("explosion1", .5); sfx("darkness3", .4); rpStop(bbFx("dark_explosion", C.pt, C.body, tv(C, "size") / 100), 1300, 400); markGate();
      flash("#c9a6ff", .4, 25, 220).catch(() => {}); shake(tv(C, "shk"), 500).catch(() => {}); ring(C.pt, { rgb: RP_VIO, r0: 30, r1: 520, ms: 520, w: 8, s: 1 }); dustBurst(C.pt, { n: nP(C, 14), s: 1.2 });
      for (let i = 0; i < nP(C, 10); i++) { const q = { x: C.pt.x + rnd(-260, 260), y: C.pt.y + rnd(-40, 60) }; fly({ x: C.pt.x, y: C.pt.y - 40 }, q, { ms: rnd(400, 650), arc: rnd(60, 140), draw: (cx) => glow(cx, 0, 0, 10, RP_VIO, .9) }).catch(() => {}); }
      await wait(160); for (const t of C.L) { gameNum(t, tv(C, "dmg"), { element: "dark" }); hitReact(t, "normal"); await wait(70); } await wait(800); } },
  ] });

// ═════════ Soul Conversion (Dirge, 3 Souls): 40 Shield (Lv.30 60, Lv.40 90).
def("convert", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Soul Conversion", icon: "i_convert", tag: "Dirge · 3 Souls · a Shield",
  intro: "Three Souls leave the clock but don't burn: they circle the Reaper, faster and tighter, then fold into a dark ward around the body.",
  rules: "No check. The Shield's amount and bar are the game's own display; a number stands in here.",
  tune: [T("orbit", "Circling time (ms)", 900, 400, 1600, 20), T("size", "Ward size (%)", 120, 70, 200, 10), T("shield", "Shield, example", 60, 20, 120, 5)],
  beats: [
    { name: "Three Souls circle", note: "they don't burn: they orbit", run: async (C) => { const a = WA(), c0 = rpChest(a), R = wid(a) * .9, ms = tv(C, "orbit"); sfx("absorb1", .3); sfx("wind7", .2);
      for (let i = 0; i < 3; i++) addP("hit", { x: c0.x, y: c0.y, life: ms, draw: (cx, p, u) => { const an = i * Math.PI * 2 / 3 + u * u * 14, r = R * (1 - u * .55); const x = p.x + Math.cos(an) * r, y = p.y + Math.sin(an) * r * .4;
        glow(cx, x, y, 24, RP_SOUL, .65); glow(cx, x, y, 8, RP_SOULC, 1); } });
      await wait(ms); } },
    { name: "The ward", gate: true, note: "they fold into a dark shield", run: async (C) => { const a = WA(); markGate(); sfx("guard", .4); sfx("saint2", .25); flashActor(a, "#d6c4ff", 300).catch(() => {});
      rpStop(bbFx("sym_shield_dark", { x: OX(a), y: OY(a) - 4 }, a, tv(C, "size") / 100), 1300, 300); ring(feet(a), { rgb: RP_VIO, r0: 30, r1: 150, ms: 500, w: 5, s: a.s });
      gameNum(a, tv(C, "shield"), { kind: "gain" }); await wait(1300); } },
  ] });

// ═════════ Twilight Requiem (Dirge, 6 Souls): every KO'd ally returns at full HP as a Zombie until the end of the scene.
def("requiem", { status: "approved", who: "zarg", boss: "rpd", foes: 1, name: "Twilight Requiem", icon: "i_requiem", tag: "Dirge · 6 Souls · fallen allies rise as Zombies",
  intro: "The whole clock again, for the comeback. The field turns to dusk and a slow bell tolls. A black column rises on each fallen ally, a Soul sinks into each, and they stand up, sickly green: back, but not quite alive.",
  rules: "No check. Full HP and the Zombie status are the game's own display. Hina and Blanche are down on this page (a stand-in).",
  tune: [T("tolls", "Bell tolls", 3, 1, 4, 1), T("toll", "Time between tolls (ms)", 560, 300, 900, 20), T("gap", "Time between allies (ms)", 380, 120, 800, 20), T("dim", "Dusk (%)", 60, 0, 85, 5), T("hp", "HP restored, example", 412, 100, 700, 1)],
  beats: [
    { name: "The whole clock", note: "6 Souls burn up", run: async () => { await rpPrice(WA(), 6, { ms: 1000 }); } },
    { name: "Twilight", note: "dusk falls, the bell", run: async (C) => { fdim(tv(C, "dim") / 100, 700, "#2a0c26").catch(() => {});
      addP("screen", { x: 0, y: 0, life: 6000, draw: (cx, p, u) => { const k = Math.min(1, u * 6) * (u > .85 ? (1 - u) / .15 : 1), g = cx.createLinearGradient(0, H, 0, H * .3); g.addColorStop(0, `rgba(${RP_DUSK},${.22 * k})`); g.addColorStop(1, `rgba(${RP_DUSK},0)`); cx.fillStyle = g; cx.fillRect(0, 0, W, H); } });
      for (let i = 0; i < tv(C, "tolls"); i++) { sfx("bell3", .42); await wait(tv(C, "toll")); } } },
    { name: "They rise", gate: true, note: "a column, a Soul, a sickly green rise", run: async (C) => { const a = WA(), L = [moveTarget(0), moveTarget(1)].filter(Boolean); let first = true;
      for (const t of L) { sfx("darkness1", .35); const col = bbFx("dark_column", feet(t), t, 1.1); await fly(rpChest(a), center(t), { ms: 360, ease: EASE.quad, arc: 90, draw: soulDot(1) });
        if (first) { markGate(); first = false; } sfx("saint1", .3); sfx("poison", .25); fadeActor(t, 1, 420).catch(() => {}); liftTo(t, 18 * t.s, 160).then(() => liftTo(t, 0, 220)).catch(() => {});
        flashActor(t, "#8fe07a", 520).catch(() => {}); statusBeat(t); gameNum(t, tv(C, "hp"), { kind: "gain" }); rpStop(col, 700, 400); await wait(tv(C, "gap")); }
      await wait(700); fdim(0, 700).catch(() => {}); await wait(500); } },
  ] });

// ═════════ Keeper of the Dead (Heroic): 1 Lost Soul at conflict start; as an action, 30 MP for Lost Souls equal to Keeper's SL (up to 3).
// Round 2: the white wisp is out; a placeholder from our assets stands in for the Lost Soul (Beastiary/Dark_Soul_Standard.png).
def("keeper", { status: "approved", who: "zarg", boss: "rph", foes: 2, name: "Keeper of the Dead", icon: "i_keeper", tag: "Heroic · Lost Souls rise on the enemy side",
  changes: [{ id: "r2-sprite", re: "Good, but need an official lost soul sprite, the white wisp is not good, pick a placeholder from asset for now", text: "The placeholder is now Dark_Soul_Standard from our Beastiary (a violet shade, no baked shadow, already on Forge). It rises out of each circle and bobs in place. The official Lost Soul sprite is still owed; it drops in by changing one file. The action count follows Keeper's own SL (your class-page note)." }],
  intro: "The Reaper calls, and the dead answer on the enemy's side of the field: violet circles open on the ground and Lost Souls rise out of them. They count as enemies, and each one that falls is a kill.",
  rules: "Conflict start: 1, no cost. As an action: 30 MP, as many as Keeper's own SL (up to 3). Lost Soul art = a placeholder (Dark Soul); the official sprite is owed.",
  tune: [TO("when", "When", ["Conflict start · 1 Lost Soul", "Action · 30 MP"], 1), T("n", "Lost Souls (action = Keeper SL)", 3, 1, 3, 1), T("gap", "Time between them (ms)", 280, 100, 600, 20), T("size", "Lost Soul size (%)", 100, 60, 160, 10), T("rise", "Rising out of the circle (ms)", 520, 200, 1000, 20), T("hold", "Hold at the end (ms)", 1200, 400, 2400, 50)],
  beats: [
    { name: "The call", note: "the Reaper raises a hand (the action pays 30 MP)", run: async (C) => { const a = WA(), act = tv(C, "when") === 1; sfx("darkness2", .35); lean(a, -10 * a.baseFlip, 300).catch(() => {}); liftTo(a, 10 * a.s, 400).catch(() => {});
      ring(feet(a), { rgb: RP_VIO, r0: 20, r1: 140, ms: 700, w: 4, s: a.s }); twinkles(hand(a), { n: 8, r: 30, rgb: RP_SOUL }); if (act && RP_PAGE) gameNum(a, 30, { kind: "spend", resource: "mp" }); await wait(600); } },
    { name: "They rise", gate: true, note: "circles open on the enemy side, Lost Souls rise", run: async (C) => { const L = foeList(), n = tv(C, "when") === 1 ? tv(C, "n") : 1, s = tv(C, "size") / 100, ref = L[0];
      const spots = [{ x: OX(ref) + 150, y: OY(ref) + 60 }, { x: OX(ref) - 120, y: OY(ref) - 40 }, { x: (OX(ref) + OX(L[L.length - 1])) / 2 + 120, y: (OY(ref) + OY(L[L.length - 1])) / 2 + 30 }];
      C.ls = []; for (let i = 0; i < n; i++) { const p = spots[i], k = tokenScaleAt(p.y) / tokenScaleAt(OY(ref)), h = hgt(ref) * .85 * k * s; if (i === 0) markGate(); sfx("darkness1", .3); sfx("saint1", .2);
        ring(p, { rgb: RP_VIO, r0: 10, r1: 90 * k, ms: 600, w: 4, s: 1 }); rpStop(bbFx("dark_smoke", p, ref, .5 * k), 900, 300);
        if (RP_PAGE) { const sp = sprite(M.sprites.lost_soul, $("factors"), { x: p.x, y: p.y, h, z: Math.round(p.y), opacity: 0, flip: -1, filter: "drop-shadow(0 0 6px rgba(205,95,255,.9)) brightness(1.25)" }); sp.set({ oy: h * .35 }); C.ls.push(sp);
          tween(tv(C, "rise"), EASE.out, (u) => sp.set({ opacity: u, oy: h * .35 * (1 - u) })).then(() => { const t0 = performance.now(); (async () => { while (sp.el.isConnected && !FAST) { sp.set({ oy: -Math.sin((performance.now() - t0) / 420) * 6 }); await wait(30); } })().catch(() => {}); }).catch(() => {}); }
        twinkles({ x: p.x, y: p.y - h * .5 }, { n: 6, r: 30, rgb: RP_SOUL }); await wait(tv(C, "gap")); }
      await wait(tv(C, "rise") + tv(C, "hold")); } },
    { name: "Settle", run: async (C) => { const a = WA(); liftTo(a, 0, 300).catch(() => {}); lean(a, 0, 300).catch(() => {}); for (const sp of C.ls || []) sp.fade(0, 400).then(() => sp.remove()).catch(() => {}); await wait(450); } },
  ] });

// ═════════ CUE · A Soul collected (Soulkeeper's Rite: a kill fills 1 section; Soul Eater: + SL × 5 MP).
def("soulgain", { status: "approved", who: "zarg", boss: "rpc", foes: 1, name: "A Soul collected", icon: "i_rite", tag: "Cue · on every kill you make",
  changes: [{ id: "r2-violet", re: "Good, but when regarding soul, use a purple, violet, or red purple color scheme instead of white", text: "Souls are red-violet now, with a pale-pink core, everywhere a Soul appears: this cue, the price at the start of every Dirge, Soul Conversion's orbit, Corpse Explosion, Twilight Requiem, Death's Shadow, Beyond Death and the twinkles around them. The Reaper's flash on catching one is violet too." }],
  intro: "Plays after any kill the Reaper makes, whatever killed it. A red-violet soul lifts out of the fallen body, hangs for a moment, then streaks home into the Reaper. Short, so it never slows a turn. With Soul Eater the MP number rides on it.",
  rules: "The clock badge on the token fills by the game's own display (like Matador's Adoration). The first beat here is the kill, a stand-in.",
  tune: [T("eater", "Soul Eater SL (0 = none)", 3, 0, 5, 1), T("hang", "Hang before it flies (ms)", 260, 0, 700, 20), T("fly", "Flight time (ms)", 620, 300, 1100, 20)],
  beats: [
    { name: "A Soul", gate: true, note: "lifts, hangs, streaks home", run: async (C) => { markGate(); await rpSoul(ORC, WA(), { hang: tv(C, "hang"), ms: tv(C, "fly"), mp: tv(C, "eater") * 5 }); await wait(300); } },
  ] });

// ═════════ CUE · Cross Reaping (passive): on a kill, a free attack (no Multi, HR 0), up to SL times per turn.
def("crossreap", { status: "approved", who: "zarg", boss: "rpc", foes: 2, name: "Cross Reaping", icon: "i_cross", tag: "Cue · a kill grants a free attack",
  intro: "A crossed violet flash on the Reaper the moment a kill lands: the signal that a free attack is coming. Then the weapon's normal attack plays on the next target (a stand-in here).",
  rules: "The free attack is the weapon's own attack animation, never a Dirge. It cannot gain Multi from any source.",
  tune: [T("size", "Cross size (%)", 100, 50, 180, 10), T("hold", "Hold before the attack (ms)", 260, 0, 600, 20)],
  beats: [
    { name: "The cross", gate: true, note: "two crescents cross on the Reaper", run: async (C) => { const a = WA(), c = rpChest(a), s = tv(C, "size") / 100; markGate(); sfx("swingf", .3); sfx("darkness3", .3);
      crescent(c, { ang: -.75, len: 150 * a.s * s, w: 22 * s, rgb: RP_VIO, ms: 320 }); await wait(70); crescent(c, { ang: .75, len: 150 * a.s * s, w: 22 * s, rgb: RP_VIO, ms: 320 });
      flashActor(a, "#b48cff", 300).catch(() => {}); ring(feet(a), { rgb: RP_VIO, r0: 20, r1: 120, ms: 420, w: 4, s: a.s }); await wait(tv(C, "hold")); } },
  ] });

// ═════════ Beyond Death (Heroic): at 0 HP, spend 6 Souls to keep fighting in the Beyond Death state.
// Round 2: "improve the animation budget to epic: study Geist's Zero Power: The Blackest Night sequence; a full-screen bloodied red edge for the
// Reaper's local client while under this status". The Blackest Night beats, kept: the fall, a heartbeat vigil in the dark, energy gathering
// in, the rise in an aura explosion with the death blur. Then the state: aura on the token + a red edge on the Reaper's own screen.
// Round 3: one heartbeat, no cut-in (cut-ins are reserved for Zero Power + critical successes).
function rpBloodEdge(ms, { pulse = 950 } = {}) { const t0 = performance.now();
  addP("screen", { x: 0, y: 0, life: ms, draw: (c, p, u) => { const k = Math.min(1, u * ms / 500) * (u > .92 ? (1 - u) / .08 : 1), beat = Math.pow(Math.max(0, Math.sin(((performance.now() - t0) / pulse) * Math.PI * 2)), 8);
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .32, W / 2, H / 2, Math.hypot(W, H) * .55); g.addColorStop(0, "rgba(120,0,16,0)"); g.addColorStop(.62, `rgba(120,0,16,${.28 * k})`); g.addColorStop(1, `rgba(90,0,10,${(.78 + .15 * beat) * k})`);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = `rgba(150,0,20,${(.35 + .25 * beat) * k})`; for (let i = 0; i < 26; i++) { const x = (i * 97.3) % W, L = 30 + ((i * 53) % 90); c.fillRect(x, 0, 3 + (i % 3), L * (1 + .3 * beat)); c.fillRect((x * 1.7) % W, H - L * .6, 3, L * .6); } } }); }
// Round 4: at 0 HP the Reaper shows its own KO art (sheet prop sprite_ko; game cfg.casterPoses { ko: "sprite_ko" }) until the rise; no KO art wired → the old lean + fade.
const rpHasKo = (a) => (RP_PAGE ? typeof rpPagePose === "function" && rpPagePose(a, "ko", true) : !!(typeof TL !== "undefined" && TL.POSE && TL.POSE[a.key] && TL.POSE[a.key].ko && TL.POSE[a.key].ko.img));
const rpPose = (a, pose) => { if (typeof FAST !== "undefined" && FAST) return; if (RP_PAGE) rpPagePose(a, pose); else a.pose = pose; };
def("beyond", { who: "zarg", boss: "rph", foes: 1, name: "Beyond Death", icon: "i_beyond", tag: "Heroic · at 0 HP, the whole clock keeps you up",
  changes: [{ id: "r2-epic", re: "Improve animation budget here to epic: study Geist's Zero Power: The Blackest Night sequence, implement a full screen bloodied red edge for the reaper local client while under the effects of this status", text: "Rebuilt on The Blackest Night's beats: the fall (SE_DOWNC), the world drains to black with a heartbeat vigil (each beat pulses a red screen edge), six red-violet Souls spiral in from every side of the screen, the Reaper's full cut-in with the Overdrive sting, then the rise: Flash1, a black aura explosion and eruption, MG_DEATH_BLUR, a hard flash and shake. After that the state shows: the aura on the token for everyone, and a bloodied red screen edge that beats like a heart, on the Reaper's own screen only (other players never see it). About 9 s, up from 4." },
  { id: "r3-trim", re: "Good drection, keep it, however, instead of three pulse, do only one pulse, and remove cut-in sequence, again cut-in are reserve for Zero Power skill and critical success only", text: "Done: the vigil is one heartbeat now (one thud, one red pulse), and the cut-in is gone. The Souls land straight into the rise. Everything else is kept as it was. My mistake on the cut-in: they stay reserved for Zero Power and critical successes." },
  { id: "r4-ko", re: "Good direction, one addition, when actor is reduce to 0 HP, if they have a ko sprite wired in, please use their KO Sprite before revive, otherwise you can go with what you have here as fallback", text: "Done. At 0 HP the Reaper drops into its own KO sprite (the sheet's sprite_ko, the same art Symbol of Rebirth and Fists of Fury use; Zarg_KO here) and lies there through the heartbeat and the Souls. On the rise flash it snaps back to the standing sprite. An actor with no KO art wired gets the lean-and-fade from round 3. Use the Defeat sprite switch to see both." }],
  intro: "An epic comeback, on The Blackest Night's beats. The Reaper falls into its own KO sprite; the world drains to black and a single heartbeat thuds in the dark. Six Souls spiral in from every edge of the screen, and the Reaper rises in a black aura explosion. While the state lasts, the aura stays on the token, and the Reaper's own screen gets a bloodied red edge that beats like a heart.",
  rules: "The game asks first (spend 6 Souls?). The red edge plays only on the Reaper's own player's screen; everyone sees the token aura.",
  tune: [TO("ko", "Defeat sprite", ["Wired (KO art)", "None (fallback: lean and fade)"], 0), T("down", "Lies down before the vigil (ms)", 700, 200, 1600, 50), T("beat", "Heartbeat time (ms)", 900, 600, 1300, 20), T("pour", "Souls spiralling in (ms)", 1300, 600, 2200, 20), T("size", "Aura explosion size (%)", 150, 80, 260, 10), T("shk", "Shake on the rise (px)", 26, 0, 50, 1), T("hold", "Show the state (ms)", 3200, 1200, 6000, 100)],
  beats: [
    { name: "Down", note: "the Reaper's own KO sprite, or the fallback lean and fade", run: async (C) => { const a = WA(); C.ko = tv(C, "ko") === 0 && rpHasKo(a); sfx("downc", .45);
      if (C.ko) { rpPose(a, "ko"); dustBurst(feet(a), { n: 8, s: a.s * .7 }); } else { lean(a, -18 * a.baseFlip, 300).catch(() => {}); fadeActor(a, .35, 400).catch(() => {}); } await wait(tv(C, "down")); } },
    { name: "The vigil", note: "black, one heartbeat, the red edge pulses once", run: async (C) => { const a = WA(), n = 1, b = tv(C, "beat"); fdim(.82, 700, "#050008").catch(() => {}); vignette(1, 900).catch(() => {});
      for (let i = 0; i < n; i++) { sfx("blowS", .3); sfx("darkness1", .2); shake(2 + i, 120).catch(() => {}); flashActor(a, "#5a0010", 260).catch(() => {});
        addP("screen", { x: 0, y: 0, life: b * .7, draw: (c, p, u) => { const k = Math.sin(u * Math.PI); const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.hypot(W, H) * .55); g.addColorStop(0, "rgba(140,0,20,0)"); g.addColorStop(1, `rgba(140,0,20,${.55 * k * (i + 1) / n})`); c.fillStyle = g; c.fillRect(0, 0, W, H); } });
        await wait(b); } } },
    { name: "Six Souls", note: "they spiral in from every edge of the screen", run: async (C) => { const a = WA(), to = rpChest(a), ms = tv(C, "pour"); sfx("darkness2", .4); sfx("absorb1", .3);
      for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + .4, from = { x: W / 2 + Math.cos(an) * W * .6, y: H / 2 + Math.sin(an) * H * .6 }; fly(from, to, { ms: ms * .75, ease: EASE.in, arc: 120, draw: soulDot(1.6) }).catch(() => {}); await wait(ms * .04); }
      for (let i = 0; i < 40; i++) homing("hit", { x: to.x + rnd(-500, 500), y: to.y + rnd(-320, 220) }, to, RP_SOUL, { ms: ms * rnd(.5, .9), arc: 80, r: 2.5 });
      await wait(ms * .76); sfx("absorb1", .45); flashActor(a, "#d07bff", 300).catch(() => {}); } },
    { name: "Beyond Death", gate: true, note: "the rise: aura explosion, eruption, death blur", run: async (C) => { const a = WA(); markGate(); sfx("flash1", .5); sfx("deathblur", .5); sfx("darkness5", .45); sfx("explosion2", .35);
      flash("#f0d8ff", .75, 25, 380).catch(() => {}); shake(tv(C, "shk"), 650).catch(() => {}); vignette(.3, 400).catch(() => {}); fdim(.45, 500, "#0b0414").catch(() => {});
      rpStop(bbFx("dark_aura_burst", feet(a), a, 1.3 * tv(C, "size") / 100), 900, 300); rpStop(bbFx("dark_eruption", feet(a), a, 1.1 * tv(C, "size") / 100), 1400, 400);
      impactRays(center(a), 22, 18, 380 * a.s, 520, RP_SOUL); ring(feet(a), { rgb: RP_VIO, r0: 30, r1: 520, ms: 600, w: 8, s: 1 });
      if (C.ko) rpPose(a, null); fadeActor(a, 1, 300).catch(() => {}); lean(a, 0, 200).catch(() => {}); liftTo(a, 22 * a.s, 220).then(() => liftTo(a, 0, 320)).catch(() => {}); await wait(900); } },
    { name: "The state", note: "the aura stays; the red edge on the Reaper's own screen", run: async (C) => { const a = WA(), ms = tv(C, "hold"); fdim(0, 700).catch(() => {}); vignette(0, 600).catch(() => {});
      C.aura = pxTint("dark_aura", feet(a), hgt(a) * 1.15, { loop: true }); if (RP_PAGE) rpBloodEdge(ms + 600); await wait(ms); rpStop(C.aura, 0, 500); await wait(500); } },
  ] });
