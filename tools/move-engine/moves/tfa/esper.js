// ═════════ Esper (Techno Fantasy Atlas) — psychic gifts. Loads after head.js. HOST-NEUTRAL (move-engine).
// Palette + Brainwave sound from Keren's own Esper scripts (Life Transference #ff6fb4 / #b98cff, Brainwave Discharge Magic4).
// Every gift is a short rider on something the game already resolved (a hit, a check, a Guard): a Brainwave pulse from
// the Esper's head, then the gift's own beat. "Filled Brainwave sections" (0-4) scales the size and the number of pulse
// rings, like the gift's power does. No text, no cut-ins: numbers and status icons are the game's own.
// pixelfx (recoloured to the psychic palette, ids es_*): es_mind (arcane/mana-burst), es_shield (holy/divine-shield),
// es_gravity (explosions/implosion), es_spike (lightning/zap-hit), es_calm (fu/soul-motes). Element wraps use the
// RPG Maker MV hit clips the game already plays for each element, plus a small accent.
const ES_PINK = "255,111,180", ES_VIO = "185,140,255", ES_WHITE = "255,240,252", ES_MP = "90,170,255";
// the game's take (play_animation variant JSON): { el: "air"|"bolt"|…, sec: 0-4, ally: 0|1, land: 0|1, st: "Dazed"|"Shaken", lvl: 0|1|2, field: 0|1, focus: 0|1 }
const ES_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const esG = (C, key, gk = key) => (ES_GV && ES_GV[gk] != null ? +ES_GV[gk] : tv(C, key));
const esEl = (C, names) => { if (ES_GV && ES_GV.el && names.includes(ES_GV.el)) return ES_GV.el; return names[tv(C, "el")] || names[0]; };
const esSec = (C) => Math.max(0, Math.min(4, esG(C, "sec")));
const esK = (C) => 1 + .15 * esSec(C);
// the Esper (always the skill's owner) and who dealt the damage (an ally with Psychic Field)
const ESP = () => WA();
const esDealer = (C) => { if (TF_PAGE) return tv(C, "who") === 1 ? ACT.zarg : ESP(); return (TF_GAME && TF_GAME.dealer) || ESP(); };
const esFoe = () => (TF_PAGE ? ORC : moveTarget(0)) || ORC;
// stand-ins (what the game plays itself around a gift): page only, the game build never sees them
const esSI = (name, run) => (TF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);
const esEye = (a) => ({ x: OX(a) + face(a) * wid(a) * .07, y: OY(a) - (a.lift || 0) - hgt(a) * .84 });

// a small four-point glint (the eye catching the light)
function esGlint(pt, { r = 16, rgb = ES_PINK, ms = 320 } = {}) {
  addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const s = Math.sin(u * Math.PI), R = r * s; glow(c, p.x, p.y, R * 1.8, rgb, .8 * s);
    c.fillStyle = `rgba(255,255,255,${s})`; c.beginPath(); c.moveTo(p.x, p.y - R); c.lineTo(p.x + R * .18, p.y); c.lineTo(p.x, p.y + R); c.lineTo(p.x - R * .18, p.y); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(p.x - R, p.y); c.lineTo(p.x, p.y + R * .18); c.lineTo(p.x + R, p.y); c.lineTo(p.x, p.y - R * .18); c.closePath(); c.fill(); } });
}
// psychic rings rolling out of the head: one per filled section (+1), staggered
function esRings(pt, n, s, { r1 = 80, ms = 480, gap = 70, rgb = ES_VIO } = {}) {
  for (let i = 0; i < n; i++) addP("hit", { x: pt.x, y: pt.y, life: ms + i * gap, draw: (c, p, t) => { const L = ms + i * gap, u = Math.max(0, (t * L - i * gap) / ms); if (u <= 0) return;
    const r = (14 + r1 * EASE.outCubic(u)) * s; c.strokeStyle = `rgba(${i % 2 ? ES_PINK : rgb},${.85 * (1 - u)})`; c.lineWidth = Math.max(1.5, 5 * s * (1 - u));
    c.beginPath(); c.ellipse(p.x, p.y, r, r * .62, 0, 0, Math.PI * 2); c.stroke(); } });
}
// the Brainwave pulse every gift opens with: eye glint, the mind-burst at the head, the rings
async function esPulse(C, a, { quiet = false } = {}) {
  const k = esK(C), hp = tfHead(a);
  if (!quiet) sfx("Magic4", .22 + .03 * esSec(C));
  flashActor(a, "#e6c2ff", 260).catch(() => {}); esGlint(esEye(a), { r: 15 * a.s * k });
  const h = bbFx("es_mind", { x: hp.x, y: hp.y + hgt(a) * .2 }, a, .5 * k, { rate: 1.6 }); tfStopAfter(h, tv(C, "pulse") + 260, 240);
  esRings(hp, 1 + esSec(C), a.s * k);
  await wait(tv(C, "pulse"));
}
// the wave from the Esper to a point (used when an ally deals the damage, and by the spike)
async function esWave(a, to, ms, { n = 3, rgb = ES_PINK } = {}) {
  const from = tfHead(a);
  for (let i = 0; i < n; i++) homing("hit", from, to, i % 2 ? ES_VIO : rgb, { ms: ms - i * 30, arc: 40 + i * 30, r: 5 * a.s });
  addP("hit", { x: from.x, y: from.y, life: ms + 120, draw: (c, p, t) => { const u = EASE.sine(Math.min(1, t * (ms + 120) / ms)), x = lerp(from.x, to.x, u), y = lerp(from.y, to.y, u) - Math.sin(u * Math.PI) * 50;
    glow(c, x, y, 34 * a.s, rgb, .75 * (1 - t * .5)); glow(c, x, y, 12 * a.s, "255,255,255", .9 * (1 - t)); } });
  await wait(ms);
}
// the mind-lock: a pink ring tightens onto the target just before the element lands
function esLock(t, ms, k = 1) {
  const pt = center(t);
  addP("hit", { x: pt.x, y: pt.y, life: ms + 120, draw: (c, p, tt) => { const u = Math.min(1, tt * (ms + 120) / ms), r = lerp(hgt(t) * .62, hgt(t) * .2, EASE.inCubic(u)) * k, a = u < 1 ? .9 : (1 - tt) * 6;
    c.strokeStyle = `rgba(${ES_PINK},${a})`; c.lineWidth = 4; c.beginPath(); c.ellipse(p.x, p.y, r, r * .9, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${ES_VIO},${a * .7})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x, p.y, r * 1.25, r * 1.1, u * 2, 0, Math.PI * 1.2); c.stroke(); } });
  return wait(ms);
}
// the element wrap at the hit (the MV hit clip the game uses for that element + one accent), and the extra damage
const ES_EL_SFX = { air: [["Wind7", .35]], bolt: [["Thunder1", .3]], earth: [["Earth3", .35]], physical: [["Collapse1", .3], ["SE_BTL_HitBlowM", .35]], dark: [["Darkness4", .28]], light: [["Saint3", .3], ["Flash1", .2]], fire: [["SE_BTL_HitFire", .35]], ice: [["SE_BTL_HitIce_2", .35]] };
const ES_EL_RGB = { air: "160,255,200", bolt: "255,236,120", earth: "214,170,110", physical: ES_VIO, dark: "150,90,255", light: "255,240,170", fire: "255,140,60", ice: "150,220,255" };
function esWrap(C, t, el) {
  const k = esK(C), s = t.s * k, c0 = center(t), rgb = ES_EL_RGB[el];
  for (const [f, v] of ES_EL_SFX[el] || []) sfx(f, v);
  if (el === "air") { clip("091_wind_one_1", feet(t), { scale: s * .85 }); windWisps(c0, { n: 10 + 3 * esSec(C), r: 170 * t.s, rgb, ms: 600 }); }
  else if (el === "bolt") { clip("005_hit_thunder", c0, { scale: s }); sparks(c0, 10 + 3 * esSec(C), rgb, .9); }
  else if (el === "earth") { clip("086_earth_one_1", c0, { scale: s * .9 }); dustBurst(feet(t), { n: 10 + 2 * esSec(C), s: t.s, rgb: "170,140,100" }); }
  else if (el === "physical") { clip("001_hit_physical", c0, { scale: s * .8 }); }
  else if (el === "dark") { clip("101_darkness_one_1", c0, { scale: s }); const h = bbFx("dark_implosion", c0, t, .8 * k, { rate: 1.6 }); tfStopAfter(h, 700, 200); }
  else if (el === "light") { clip("097_light_one_2", c0, { scale: s }); twinkles(c0, { n: 8 + 2 * esSec(C), r: 90 * t.s, rgb }); }
  else if (el === "fire") { clip("003_hit_fire", c0, { scale: s }); for (let i = 0; i < 8 + 2 * esSec(C); i++) ember("hit", c0.x + rnd(-30, 30) * t.s, c0.y + rnd(-40, 30) * t.s, rgb, { life: rnd(500, 900) }); }
  else if (el === "ice") { clip("004_hit_ice", c0, { scale: s }); shards("hit", c0, "200,235,255", 10 + 2 * esSec(C), .6); }
  flashActor(t, "#" + rgb.split(",").map((x) => (+x).toString(16).padStart(2, "0")).join(""), 260).catch(() => {});
  hitReact(t, esSec(C) >= 3 ? "normal" : "light");
  if (typeof gameNum === "function" && TF_PAGE) gameNum(t, 2 + esSec(C), { element: el });
}
// statuses: the game shows the icon; the animation gives each one its own small cue (same as the HFA set)
async function esStatus(t, st) { statusBeat(t);
  if (st === "Shaken") { sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); }
  else { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); await wait(500); } }

// ───────── the four kinesis gifts (one family; the game plays it after the attack's own hit, before the next action)
const ES_TUNE = () => [T("sec", "Filled Brainwave sections", 2, 0, 4, 1), TO("who", "Who dealt the damage", ["Keren", "An ally (Psychic Field heroic)"], 0),
  T("pulse", "Brainwave pulse (ms)", 260, 120, 600, 10), T("wave", "Wave to an ally's target (ms)", 340, 180, 700, 10), T("lock", "Mind-lock (ms)", 180, 60, 400, 10), T("after", "Hold after the hit (ms)", 520, 200, 1200, 20)];
const esStandIn = () => esSI("the attack's own hit (the game's animation)", async (C) => { const d = esDealer(C);
  await stepIn(d, esFoe(), 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(esFoe()), { scale: esFoe().s }); hitReact(esFoe(), "normal"); gameNum(esFoe(), 18); await wait(240); await backHome(d, { quiet: true }); });
function esKinesis(key, name, icon, els, intro, extra = {}) {
  def(key, { status: "approved", who: "keren", boss: "esp", foes: 1, name, icon, tag: "Psychic gift · when you deal damage · " + els.join(" or "),
    intro, rules: "A gift costs (filled sections × 5) MP, at least 5, and fills 1 section after it resolves. The ◆ beat is where the game adds the extra damage (2 + filled sections) and turns the hit's type. With Psychic Field, the same gift rides an ally's hit: Keren's wave flies to their target first." + (extra.rules || ""),
    tune: [TO("el", "Damage becomes", els.map((e) => e[0].toUpperCase() + e.slice(1)), 0), ...(extra.tune || []), ...ES_TUNE()],
    beats: [
      ...(extra.pre || []),
      ...esStandIn(),
      { name: "Brainwave", note: "Keren's eyes catch the light, a mind-burst and rings at her head (one ring per filled section, +1)", run: async (C) => { const a = ESP(); C.el = esEl(C, els);
        if (esDealer(C) !== a) { esPulse(C, a); await wait(Math.min(140, tv(C, "pulse"))); await esWave(a, center(esFoe()), tv(C, "wave")); } else await esPulse(C, a); } },
      { name: "The gift", gate: true, note: "a pink ring locks onto the target, the element wraps it, the extra damage", run: async (C) => { const t = esFoe(); await esLock(t, tv(C, "lock"), esK(C)); markGate(); esWrap(C, t, C.el);
        if (extra.at) await extra.at(C, t); await wait(tv(C, "after")); } },
    ] });
}
esKinesis("es_atmo", "Atmokinesis", "ic_atmokinesis", ["air", "bolt"], "Right after the hit lands, Keren's eyes flash and a psychic ring rolls out of her head. A pink ring locks onto the target, and the hit turns into wind or lightning: the game's wind or thunder hit, with wisps or sparks.");
esKinesis("es_gravito", "Gravitokinesis", "ic_gravitokinesis", ["earth", "physical"], "Right after the hit lands, Keren's mind-burst flares, and a violet crush of gravity folds onto the target (it squashes down). Earth adds the game's earth hit and dust; physical, the plain blow. If the foe was flying, it is slammed onto the floor.", {
  rules: " Forced landing: the game ends Flying at the ◆ beat; the slam plays only when a flying creature was hit.",
  tune: [TO("land", "A flying foe is forced to land", ["No", "Yes"], 0)],
  pre: esSI("the foe is flying", async (C) => { C.fly = esG(C, "land") === 1; if (C.fly) await liftTo(esFoe(), 110 * esFoe().s, 260); else await wait(10); }),
  at: async (C, t) => { const k = esK(C); const h = bbFx("es_gravity", center(t), t, .9 * k, { rate: 2.2 }); tfStopAfter(h, 620, 200);
    sfx("Down2", .3); await squash(t, 1.12, .84, 160); squash(t, 1, 1, 260).catch(() => {});
    if (C.fly || (t.lift || 0) > 0) { sfx("SE_JUMPLANDA", .45); await liftTo(t, 0, 200, EASE.inCubic); ring(feet(t), { rgb: ES_VIO, r1: 150, ms: 520, s: t.s }); dustBurst(feet(t), { n: 14, s: t.s }); shake(10, 240); } } });
esKinesis("es_photo", "Photokinesis", "ic_photokinesis", ["dark", "light"], "Right after the hit lands, Keren's mind-burst flares, a pink ring locks on, and the hit turns to darkness (an implosion) or light (a flash of stars).");
esKinesis("es_thermo", "Thermokinesis", "ic_thermokinesis", ["fire", "ice"], "Already runs in the game without its own look. Same set as the other three: the mind-burst, the lock, then the game's fire or ice hit with embers or shards.");

// ───────── Clairvoyance: when an NPC becomes her focus, or she makes a Bond towards one
def("es_clair", { status: "approved", who: "keren", boss: "esp", foes: 1, name: "Clairvoyance", icon: "ic_clairvoyance", tag: "Psychic gift · an NPC becomes your focus · ask the GM one question",
  intro: "Keren's eyes glow, a fine pink thread runs from her to the creature, and a band of light scans it from head to feet while it glimmers. The question and the answer happen at the table; the animation draws no text.",
  rules: "Once per NPC. The ◆ beat is where the game opens the GM's answer prompt. The thread fades when the scan ends.",
  tune: [T("sec", "Filled Brainwave sections", 1, 0, 4, 1), T("pulse", "Brainwave pulse (ms)", 300, 120, 600, 10), T("thread", "Thread reaches the foe (ms)", 380, 200, 800, 10), T("scan", "Scan sweep (ms)", 620, 300, 1200, 20), T("hold", "Hold after the scan (ms)", 260, 0, 800, 20)],
  beats: [
    { name: "Eyes", note: "the eyes glow, the mind-burst", run: async (C) => { const a = ESP(); sfx("Stare", .3); await esPulse(C, a, { quiet: true }); } },
    { name: "Thread", note: "a pink thread runs out to the creature", run: async (C) => { const a = ESP(), t = esFoe(), A = esEye(a), B = { x: OX(t), y: OY(t) - hgt(t) * .7 }, L = tv(C, "thread"), Tot = L + tv(C, "scan") + tv(C, "hold") + 300;
      sfx("Magic1", .25);
      addP("hit", { x: A.x, y: A.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / L)), fade = ms > Tot - 300 ? (Tot - ms) / 300 : 1;
        const ex = lerp(A.x, B.x, g), ey = lerp(A.y, B.y, g); c.lineWidth = 2.5; c.strokeStyle = `rgba(${ES_PINK},${.85 * fade})`; c.beginPath(); c.moveTo(A.x, A.y);
        for (let i = 1; i <= 24; i++) { const v = i / 24, x = lerp(A.x, ex, v), y = lerp(A.y, ey, v) - Math.sin(v * Math.PI) * 30 + Math.sin(v * 18 + ms / 70) * 3 * (1 - v * .5); c.lineTo(x, y); } c.stroke();
        glow(c, ex, ey, 22, ES_PINK, .8 * fade); glow(c, A.x, A.y, 14, ES_WHITE, .7 * fade); } });
      await wait(L); } },
    { name: "Reading", gate: true, note: "a band of light scans the creature head to feet; it glimmers", run: async (C) => { const t = esFoe(), S = tv(C, "scan"), top = OY(t) - hgt(t) * 1.02, w = wid(t) * .75;
      markGate(); sfx("Skill2", .28); flashActor(t, "#f0d0ff", 300).catch(() => {});
      addP("hit", { x: OX(t), y: top, life: S, draw: (c, p, u) => { const y = lerp(top, OY(t), EASE.sine(u)), a = Math.sin(u * Math.PI);
        const g = c.createLinearGradient(0, y - 26, 0, y + 6); g.addColorStop(0, `rgba(${ES_VIO},0)`); g.addColorStop(.8, `rgba(${ES_PINK},${.45 * a})`); g.addColorStop(1, `rgba(255,255,255,${.9 * a})`);
        c.fillStyle = g; c.fillRect(p.x - w, y - 26, w * 2, 32); glow(c, p.x - w, y, 14, ES_WHITE, a); glow(c, p.x + w, y, 14, ES_WHITE, a); } });
      for (let i = 0; i < 3; i++) { await wait(S / 3); twinkles({ x: OX(t) + rnd(-w * .5, w * .5), y: lerp(top, OY(t), (i + .5) / 3) }, { n: 4, r: 40 * t.s, rgb: ES_PINK }); }
      sfx("BattleCursor_2", .3); await wait(tv(C, "hold")); } },
  ] });

// ───────── Psychic Backlash: after an enemy wins an Opposed Check against you or makes you lose HP
def("es_backlash", { status: "approved", who: "keren", boss: "esp", foes: 1, name: "Psychic Backlash", icon: "ic_psychic-backlash", tag: "Psychic gift · an enemy beat your check or hurt you · it loses MP, then Dazed or Shaken",
  intro: "The foe's hit lands on Keren. Her eyes flash, and a pink mind-spike snaps back into the foe's head. Blue mind motes pour out of it (its MP), then its status cue plays: stars for Dazed, a cold shiver for Shaken.",
  rules: "MP lost = 5 + filled sections × 5 (+10 at level 20, +20 at level 40). The ◆ beat is the MP loss; the status lands right after.",
  tune: [TO("st", "Status", ["Dazed", "Shaken"], 0), T("sec", "Filled Brainwave sections", 2, 0, 4, 1), TO("lvl", "Keren's level", ["below 20", "20 or higher", "40 or higher"], 0),
    T("pulse", "Brainwave pulse (ms)", 220, 120, 600, 10), T("spike", "Mind-spike flight (ms)", 200, 90, 500, 10), T("drain", "MP motes (ms)", 520, 250, 1000, 10)],
  beats: [
    ...esSI("the enemy's attack hits Keren (its own animation)", async (C) => { const t = esFoe(), a = ESP(); await stepIn(t, a, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(a), { scale: a.s }); hitReact(a, "normal"); gameNum(a, 14); await wait(240); await backHome(t, { quiet: true }); }),
    { name: "Recoil", note: "Keren's eyes flash, the mind-burst", run: async (C) => { await esPulse(C, ESP()); } },
    { name: "Mind-spike", gate: true, note: "a pink spike snaps into the foe's head, the MP motes pour out", run: async (C) => { const a = ESP(), t = esFoe(), to = { x: OX(t), y: OY(t) - hgt(t) * .78 }, k = esK(C);
      sfx("Paralyze2", .3); await esWave(a, to, tv(C, "spike"), { n: 2 });
      markGate(); const h = bbFx("es_spike", to, t, .65 * k); tfStopAfter(h, 600, 200); sfx("Absorb1", .3); flashActor(t, "#ffb0dc", 280).catch(() => {}); hitReact(t, "light");
      const n = 5 + esSec(C) * 5 + [0, 10, 20][esG(C, "lvl")]; if (TF_PAGE) gameNum(t, n, { resource: "mp" });
      const D = tv(C, "drain"); for (let i = 0; i < 14 + 3 * esSec(C); i++) addP("hit", { x: OX(t) + rnd(-20, 20) * t.s, y: OY(t) - hgt(t) * rnd(.45, .85), vx: rnd(-.8, .8), vy: rnd(-2.4, -1.1), life: rnd(D * .6, D), draw: (c, p, u) => { glow(c, p.x, p.y, 9 * t.s, ES_MP, 1 - u); glow(c, p.x, p.y, 3 * t.s, "220,240,255", 1 - u); } });
      await wait(D * .7); } },
    { name: "Status", note: "Dazed (stars) or Shaken (a cold shiver)", run: async (C) => { const st = ES_GV && ES_GV.st ? ES_GV.st : ["Dazed", "Shaken"][tv(C, "st")]; await esStatus(esFoe(), st); await wait(200); } },
  ] });

// ───────── Psychic Shield: after an enemy you can see performs an Accuracy or Magic Check
def("es_shield", { status: "approved", who: "keren", boss: "esp", foes: 1, name: "Psychic Shield", icon: "ic_psychic-shield", tag: "Psychic gift · an enemy rolls to hit · DEF and MDEF become WLP die + sections × 2",
  intro: "As the foe winds up, Keren's eyes flash and a pink psychic bubble closes round her. With the Psychic Field heroic, a bubble also closes round every ally who can hear her. The attack then plays as the game rolls it; the bubble flares when it reaches it.",
  rules: "The ◆ beat is where the game swaps in the shield's DEF/MDEF for that one check. The bubble stays until the attack resolves (the game ends it with the attack). Hit or miss is the game's roll.",
  tune: [TO("field", "Psychic Field heroic (every ally who can hear her)", ["No", "Yes"], 0), T("sec", "Filled Brainwave sections", 2, 0, 4, 1), T("pulse", "Brainwave pulse (ms)", 220, 120, 600, 10),
    T("form", "Bubble forms (ms)", 360, 150, 800, 10), T("size", "Bubble size (%)", 115, 70, 180, 5), TO("res", "The attack (stand-in)", ["Misses", "Hits"], 0)],
  beats: [
    ...esSI("the enemy winds up (its own animation)", async (C) => { const t = esFoe(); sfx("SE_footstamp2", .35); await lean(t, -10 * t.baseFlip, 220); esGlint({ x: OX(t) + face(t) * wid(t) * .3, y: OY(t) - hgt(t) * .6 }, { rgb: "255,90,70", r: 18 * t.s }); await wait(160); }),
    { name: "Brainwave", note: "Keren's eyes flash, the mind-burst", run: async (C) => { await esPulse(C, ESP()); } },
    { name: "Bubble", gate: true, note: "a pink bubble closes round Keren (and each ally with Psychic Field)", run: async (C) => { const a = ESP(), who = esG(C, "field") === 1 ? [a, ...tfAllies()] : [a];
      markGate(); sfx("Reflection", .35); C.sh = [];
      for (const b of who) { if (b !== a) await wait(60); const h = bbFx("es_shield", feet(b), b, tv(C, "size") / 100 * esK(C) * .95); C.sh.push(h); flashActor(b, "#ffd0ec", 260).catch(() => {}); twinkles(center(b), { n: 5, r: 60 * b.s, rgb: ES_PINK }); }
      await wait(tv(C, "form")); } },
    ...esSI("the attack (the game's own animation and roll)", async (C) => { const t = esFoe(), a = ESP(); lean(t, 0, 120).catch(() => {}); await stepIn(t, a, 380, "DashA"); sfx("wslash", .4);
      const sp = { x: OX(a) + face(a) * wid(a) * .45, y: OY(a) - hgt(a) * .55 }; sparks(sp, 14, ES_PINK, .9); ring(sp, { rgb: ES_PINK, r1: 90, ms: 380, sy: 1, layer: "hit", w: 4, s: a.s });
      if (tv(C, "res") === 0) { sfx("Evasion1", .35); gameNum(a, 0, { kind: "miss" }); } else { hitReact(a, "light"); gameNum(a, 9); }
      await wait(260); for (const h of C.sh || []) h.stop(260); await backHome(t, { quiet: true }); }),
  ] });

// ───────── Reassuring Presence: after you cover an ally with the Guard action
def("es_reassure", { status: "approved", who: "keren", boss: "esp", side: "ally", foes: 1, name: "Reassuring Presence", icon: "ic_reassuring-presence", tag: "Psychic gift · you Guard an ally · they recover MP (focus: a status heals too)",
  intro: "Keren steps in front of the ally she covers. Soft pink motes lift off her, a warm ribbon of light links the two of them, and the ally gets the game's MP-restore beat. If that ally is her focus, the cure beat follows.",
  rules: "MP recovered = 10 + filled sections × 5 (+10 at level 20, +20 at level 40). The ◆ beat is the MP gain; with the focus option, one of Dazed, Enraged or Shaken heals on the cure beat.",
  tune: [TO("focus", "The ally is her focus", ["No", "Yes"], 1), T("sec", "Filled Brainwave sections", 1, 0, 4, 1), TO("lvl", "Keren's level", ["below 20", "20 or higher", "40 or higher"], 0),
    T("pulse", "Brainwave pulse (ms)", 240, 120, 600, 10), T("link", "Ribbon link (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    ...esSI("Guard: Keren covers the ally (the game's Guard)", async (C) => { const a = ESP(), t = moveTarget(0) || tfAllies()[0];
      sfx("DashA", .35); await moveActor(a, OX(t) + face(t) * wid(t) * .6, OY(t) + 14, 300); sfx("SE_footstamp2", .3); lean(a, -6 * a.baseFlip, 160).catch(() => {}); await wait(180); }),
    { name: "Calm", note: "pink motes lift off Keren", run: async (C) => { const a = ESP(); const h = bbFx("es_calm", feet(a), a, 1.05); tfStopAfter(h, tv(C, "link") + tv(C, "pulse") + 400, 300); await esPulse(C, a); } },
    { name: "Ribbon", gate: true, note: "a warm ribbon links them, the MP beat", run: async (C) => { const a = ESP(), t = moveTarget(0) || tfAllies()[0], L = tv(C, "link");
      const A = center(a), B = center(t), Tot = L + 500; sfx("Heal3", .3);
      addP("hit", { x: A.x, y: A.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / L)), fade = ms > L ? 1 - (ms - L) / 500 : 1;
        c.lineCap = "round"; for (const [w, col, al] of [[14, ES_PINK, .28], [5, ES_PINK, .7], [2, "255,255,255", .9]]) { c.lineWidth = w; c.strokeStyle = `rgba(${col},${al * fade})`; c.beginPath();
          for (let i = 0; i <= 30; i++) { const v = i / 30 * g, x = lerp(A.x, B.x, v), y = lerp(A.y, B.y, v) - Math.sin(v * Math.PI) * 40 + Math.sin(v * 12 + ms / 90) * 4; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
        const hx = lerp(A.x, B.x, g), hy = lerp(A.y, B.y, g) - Math.sin(g * Math.PI) * 40; glow(c, hx, hy, 26, ES_PINK, .7 * fade); } });
      await wait(L); markGate();
      bbFx("gm_mp", feet(t), t, 1.05); sfx("Recovery", .35); flashActor(t, "#b8dcff", 380).catch(() => {});
      if (TF_PAGE) gameNum(t, 10 + esSec(C) * 5 + [0, 10, 20][esG(C, "lvl")], { kind: "gain", resource: "mp" }); await wait(380); } },
    { name: "Cure (focus only)", note: "one of Dazed, Enraged or Shaken heals: the cure beat", run: async (C) => { if (esG(C, "focus") !== 1) { await wait(10); return; } const t = moveTarget(0) || tfAllies()[0];
      clip("045_cure_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .75 }); sfx("Saint1", .3); flashActor(t, "#ffffff", 380).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });
