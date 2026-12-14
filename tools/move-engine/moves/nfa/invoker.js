// ═════════ Invoker (Natural Fantasy Atlas) — invocations. Loads after head.js. HOST-NEUTRAL (move-engine).
// Every invocation opens on the same "wellspring answers" beat: a pool of the wellspring's element opens under Blanche and
// motes rise into her raised hand. Then one of 5 shapes plays in that element: Blast, Hex, Restore, Strike + status,
// Drain + status. Linked Invocation: every shape plays on 1-4 targets (staggered). No text, no cut-ins.
// the game's take (variant JSON): { ws: "air"|"earth"|"fire"|"bolt"|"ice"|"dark"|"light", n: targets, st: "dazed"…, ally: 0|1, mode: 0|1 }
const IV_WS = [["air", "Air (Aero)"], ["earth", "Earth (Geo)"], ["fire", "Fire (Pyro)"], ["bolt", "Lightning (Electro)"], ["ice", "Water (Hydro)"], ["dark", "Moon (Blanche's)"], ["light", "Sun (Blanche's)"]];
const IV_HEX = { air: ["bolt", "fire"], earth: ["air", "ice"], fire: ["earth", "ice"], bolt: ["earth", "fire"], ice: ["air", "bolt"], dark: ["dark"], light: ["light"] };
const INV = () => WA();
const ivWs = (C, list) => { if (NF_GV && NF_GV.ws && list.includes(NF_GV.ws)) return NF_GV.ws; return list[tv(C, "ws")] || list[0]; };
const ivTargets = (C, side = "foe") => { if (!NF_PAGE) return TARGETS && TARGETS.length ? TARGETS : [moveTarget(0)]; const n = 1 + tv(C, "linked"); return side === "ally" ? [INV(), ...nfAllies()].slice(0, n) : foeList().slice(0, n); };
const ivWsTune = (list, d = 0) => TO("ws", "Wellspring", list.map((w) => IV_WS.find((x) => x[0] === w)[1]), d);
const ivLinkTune = (max = 3) => TO("linked", "Targets (Linked Invocation)", ["1", "2", "3", "4"].slice(0, max + 1), 0);

// ── the wellspring answers: a pool of light opens under Blanche, motes rise into her raised hand
async function ivWell(C, ws) {
  const a = INV(), f = feet(a), h = nfHand(a), rgb = NF_EL[ws], L = tv(C, "well");
  sfx("Saint1", .22); sfx(NF_SFX[ws], .2); lean(a, -5 * a.baseFlip, 200).catch(() => {});
  addP("ground", { x: f.x, y: f.y, life: L + 500, draw: (c, p, u) => { const ms = u * (L + 500), g = EASE.outCubic(Math.min(1, ms / (L * .6))), al = ms > L ? 1 - (ms - L) / 500 : 1, R = wid(a) * .85 * g;
    c.save(); c.translate(p.x, p.y); c.scale(1, .32); glow(c, 0, 0, R * 1.4, rgb, .55 * al); c.strokeStyle = `rgba(${rgb},${.9 * al})`; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(255,255,255,${.6 * al})`; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, R * .72, u * 4, u * 4 + Math.PI * 1.3); c.stroke(); c.restore(); } });
  for (let i = 0; i < 16; i++) { const d = rnd(0, L * .6); (async () => { await wait(d); homing("hit", { x: f.x + rnd(-.45, .45) * wid(a), y: f.y }, h, rgb, { ms: L * .55, arc: 20, r: 3.5 * a.s }); })().catch(() => {}); }
  await wait(L * .7);
  addP("hit", { x: h.x, y: h.y, life: 420, draw: (c, p, u) => { glow(c, p.x, p.y, 26 * a.s * (1 - u * .3), rgb, .9 * (1 - u * .6)); glow(c, p.x, p.y, 8 * a.s, "255,255,245", 1 - u * .5); } });
  flashActor(a, `rgb(${rgb})`, 220).catch(() => {}); await wait(L * .3); lean(a, 0, 160).catch(() => {});
}
// the element's payoff on a target, full (blast) or small (strike) size
function ivImpact(t, ws, k = 1) {
  const f = feet(t), m = center(t);
  if (ws === "air") { bbFx("air_tornado", f, t, 1.05 * k); clip("091_wind_one_1", f, { scale: tokenScaleAt(OY(t)) * .9 * k }); }
  else if (ws === "earth") { clip("086_earth_one_1", f, { scale: t.s * 1.05 * k }); dustBurst(f, { n: 14, s: t.s * k, rgb: "170,130,90" }); for (let i = 0; i < 6; i++) nfPetal({ x: f.x + rnd(-20, 20), y: f.y - 6 }, { rgb: "150,110,70", vx: rnd(-1.2, 1.2), vy: -rnd(1.6, 3), s: t.s * 1.4 * k, life: 700, leaf: true }); }
  else if (ws === "fire") { bbFx("fire_pillar", f, t, 1.1 * k); clip("003_hit_fire", m, { scale: t.s * k }); }
  else if (ws === "bolt") { bbFx("bolt_strike", f, t, 1.15 * k); clip("005_hit_thunder", m, { scale: t.s * k }); }
  else if (ws === "ice") { bbFx("ice_nova", f, t, 1.0 * k); clip("004_hit_ice", m, { scale: t.s * k }); }
  else if (ws === "dark") { bbFx("dark_implosion", m, t, .9 * k); clip("101_darkness_one_1", m, { scale: t.s * k }); }
  else { bbFx("light_smite", f, t, 1.0 * k); clip("097_light_one_2", m, { scale: t.s * k }); }
  sfx(NF_SFX[ws], .38); flashActor(t, `rgb(${NF_EL[ws]})`, 260).catch(() => {});
}
// the orb leaves her hand for each target (staggered), resolves `onHit(t, i)` on arrival
async function ivSend(C, ws, targets, onHit, { orb = true } = {}) {
  const a = INV(), h = nfHand(a), rgb = NF_EL[ws], F = tv(C, "fly");
  sfx("Magic2", .25);
  const jobs = targets.map((t, i) => (async () => { await wait(i * 90); if (orb && t !== a) await nfFly(h, nfMid(t), { ms: F, arc: 50 + i * 20, rgb, r: 6 * a.s }); await onHit(t, i); })());
  await Promise.all(jobs);
}
const ivPage = (fn) => (NF_PAGE ? fn() : null);

// ───────── Blast: 20 damage
const IV_ALL = IV_WS.map((x) => x[0]);
def("iv_blast", { status: "approved", who: "blanche", boss: "inv", foes: 4, name: "Blast (Aero · Geo · Pyro · Electro · Hydro · Moon · Sun)", icon: "ic_aero-blast", tag: "Invocation · 5 MP · 20 damage of the wellspring's type",
  intro: "The wellspring answers under Blanche and gathers in her hand; an orb of it flies to each target and bursts in the element's own way: a tornado (air), a rock eruption (earth), a fire pillar (fire), a lightning strike (lightning), an ice nova (water), an implosion (moon), a smite of light (sun).",
  rules: "The ◆ beat is the first impact (the game's damage cue). Linked Invocation: each extra target gets its own orb, 90 ms apart.",
  tune: [ivWsTune(IV_ALL, 0), ivLinkTune(3), T("well", "Wellspring rises (ms)", 520, 250, 1000, 10), T("fly", "Orb flight (ms)", 300, 150, 700, 10), T("hold", "Hold after (ms)", 520, 100, 1200, 20)],
  beats: [
    { name: "Wellspring", note: "a pool of the element under Blanche; motes rise into her hand", run: async (C) => { await ivWell(C, ivWs(C, IV_ALL)); } },
    { name: "Blast", gate: true, note: "an orb to each target; the element bursts on it", run: async (C) => { const ws = ivWs(C, IV_ALL); let first = true;
      await ivSend(C, ws, ivTargets(C), async (t) => { if (first) { markGate(); first = false; } ivImpact(t, ws, 1); hitReact(t, "normal"); ivPage(() => gameNum(t, 20, { element: ws })); await wait(200); });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Hex: +5 damage from two types until the start of her next turn (Moon / Sun: Whisper / Laughter on an ally)
def("iv_hex", { status: "approved", who: "blanche", boss: "inv", foes: 4, name: "Hex (Aero · Geo · Pyro · Electro · Hydro · Moon · Sun)", icon: "ic_aero-hex", tag: "Invocation · the target suffers 5 extra damage from two types",
  intro: "The wellspring answers, then Blanche draws a sigil in the air and stamps it onto the target in the wellspring's colour. Two small motes in the colours of the two weak types keep orbiting the sigil for a moment. With the \"On an ally\" option (Moon's Whisper, Sun's Laughter), the sigil is a blessing instead: it pulses up from the ally's feet.",
  rules: "The ◆ beat is the stamp (the game's hex icon appears there). The hex has no lasting overlay; the status icon carries it.",
  tune: [ivWsTune(IV_ALL, 0), ivLinkTune(3), TO("ally", "Target", ["A foe (hex)", "An ally (Whisper / Laughter)"], 0), T("well", "Wellspring rises (ms)", 480, 250, 1000, 10), T("fly", "Sigil flight (ms)", 280, 150, 700, 10), T("hold", "Hold after (ms)", 520, 100, 1200, 20)],
  beats: [
    { name: "Wellspring", note: "the pool and the motes", run: async (C) => { await ivWell(C, ivWs(C, IV_ALL)); } },
    { name: "Stamp", gate: true, note: "the sigil stamps onto the target; two weak-type motes orbit it", run: async (C) => { const ws = ivWs(C, IV_ALL), ally = nfG(C, "ally") === 1; let first = true;
      const tg = ally ? ivTargets(C, "ally") : ivTargets(C);
      await ivSend(C, ws, tg, async (t) => { if (first) { markGate(); first = false; }
        if (ally) { bbFx("sym_pulse_elements_" + ws, feet(t), t, .95); buffBeat(t); sfx("Saint2", .3); await wait(220); return; }
        bbFx("sym_stamp_weakness_" + ws, center(t), t, .75); sfx("Magic1", .32); sfx("SE_BTL_HitBlowS", .25); flashActor(t, `rgb(${NF_EL[ws]})`, 260).catch(() => {});
        const m = center(t); IV_HEX[ws].forEach((el, j) => addP("hit", { x: m.x, y: m.y, life: 1000, j, draw: (c, p, u) => { const an = u * 9 + p.j * Math.PI, r = wid(t) * .45, al = Math.sin(u * Math.PI);
          glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .35, 12 * t.s, NF_EL[el], .9 * al); glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .35, 4 * t.s, "255,255,245", al); } }));
        await wait(240); });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Restore: Breeze (air), Growth (earth) 30 HP · Midnight (moon) / Midday (sun) cleanse
def("iv_restore", { status: "approved", who: "blanche", boss: "inv", side: "ally", foes: 1, name: "Restore (Breeze · Growth · Midnight · Midday)", icon: "ic_invoke-breeze", tag: "Invocation · the target recovers 30 HP (Moon / Sun: a cleanse)",
  intro: "The wellspring answers, and its element wraps the ally: Breeze is a spiral of green wind lifting from their feet, Growth sprouts leaves round them, then the heal beat. Midnight and Midday wash a dark or bright veil over the ally and the effects come off (the cure beat).",
  rules: "The ◆ beat is the recovery (+10 at level 20, +20 at level 40; Elemental Harmony +SL × 5 with an elemental on the scene: the game's number).",
  tune: [ivWsTune(["air", "earth", "dark", "light"], 0), ivLinkTune(3), T("well", "Wellspring rises (ms)", 480, 250, 1000, 10), T("wrap", "Element wraps the ally (ms)", 460, 200, 900, 10), T("hold", "Hold after (ms)", 480, 100, 1200, 20)],
  beats: [
    { name: "Wellspring", note: "the pool and the motes", run: async (C) => { await ivWell(C, ivWs(C, ["air", "earth", "dark", "light"])); } },
    { name: "Restore", gate: true, note: "the element wraps the ally; the heal (or cure) beat", run: async (C) => { const ws = ivWs(C, ["air", "earth", "dark", "light"]), rgb = NF_EL[ws], W = tv(C, "wrap"); let first = true;
      await ivSend(C, ws, ivTargets(C, "ally"), async (t) => { const f = feet(t);
        if (ws === "air") { sfx("Wind7", .3); for (let i = 0; i < 3; i++) addP("hit", { x: f.x, y: f.y, life: W + 200, i, draw: (c, p, u) => { const al = Math.sin(u * Math.PI); c.strokeStyle = `rgba(${rgb},${.8 * al})`; c.lineWidth = 3 * t.s; c.beginPath();
            for (let k = 0; k <= 24; k++) { const v = k / 24, an = v * Math.PI * 4 + u * 8 + p.i * 2.1, y = p.y - v * hgt(t) * 1.1 * Math.min(1, u * 1.6), r = wid(t) * (.5 - v * .2); k ? c.lineTo(p.x + Math.cos(an) * r, y + Math.sin(an) * r * .3) : c.moveTo(p.x + Math.cos(an) * r, y + Math.sin(an) * r * .3); } c.stroke(); } }); }
        else if (ws === "earth") { sfx("SE_BTL_FootStepGrass_1", .35); for (let i = 0; i < 14; i++) nfPetal({ x: f.x + rnd(-.5, .5) * wid(t), y: f.y }, { rgb: "120,196,92", vx: rnd(-.4, .4), vy: -rnd(1, 2.2), s: t.s * 1.3, life: W + 300, leaf: true, g: .002 }); }
        else { sfx(ws === "dark" ? "Darkness1" : "Saint2", .3); addP("hit", { x: f.x, y: f.y, life: W + 200, draw: (c, p, u) => { const al = Math.sin(u * Math.PI), y = p.y - hgt(t) * 1.2 * u; const g = c.createLinearGradient(0, y - 30, 0, y + 10); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},${.55 * al})`); c.fillStyle = g; c.fillRect(p.x - wid(t) * .6, y - 30, wid(t) * 1.2, 40); } }); }
        await wait(W * .75); if (first) { markGate(); first = false; }
        nfHeal(t, ws === "air" || ws === "earth" ? "hp" : "cure", 30); await wait(200); }, { orb: true });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Strike + status: Twister (air, Dazed), Quicksand (earth, Slow), Burst (fire, Shaken), Static (bolt, Slow), Frostbite (ice, Weak)
const IV_STRIKE = { air: "dazed", earth: "slow", fire: "shaken", bolt: "slow", ice: "weak" };
def("iv_strike", { status: "approved", who: "blanche", boss: "inv", foes: 4, name: "Strike + status (Twister · Quicksand · Burst · Static · Frostbite)", icon: "ic_invoke-twister", tag: "Invocation · 10 damage + a status",
  intro: "The wellspring answers; a smaller version of the element's Blast hits the target, then the status cue lands right after: Twister's stars (Dazed), Quicksand's drag (Slow), Burst's shiver (Shaken), Static's drag (Slow), Frostbite's power-down (Weak).",
  rules: "The ◆ beat is the damage; the status lands 120 ms later (the game's status icon there).",
  tune: [ivWsTune(Object.keys(IV_STRIKE), 0), ivLinkTune(3), T("well", "Wellspring rises (ms)", 460, 250, 1000, 10), T("fly", "Orb flight (ms)", 280, 150, 700, 10), T("hold", "Hold after (ms)", 480, 100, 1200, 20)],
  beats: [
    { name: "Wellspring", note: "the pool and the motes", run: async (C) => { await ivWell(C, ivWs(C, Object.keys(IV_STRIKE))); } },
    { name: "Strike", gate: true, note: "a smaller burst of the element; then the status", run: async (C) => { const ws = ivWs(C, Object.keys(IV_STRIKE)), st = NF_GV && NF_GV.st ? NF_GV.st : IV_STRIKE[ws]; let first = true;
      await ivSend(C, ws, ivTargets(C), async (t) => { if (first) { markGate(); first = false; } ivImpact(t, ws, .72); hitReact(t, "light"); ivPage(() => gameNum(t, 10, { element: ws })); await wait(120); await nfStatus(t, st); });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Drain + status: Smoke (fire, Weak), Thunder (bolt, Dazed), Chill (ice, Shaken): the target loses 20 MP
const IV_DRAIN = { fire: "weak", bolt: "dazed", ice: "shaken" };
def("iv_drain", { status: "approved", who: "blanche", boss: "inv", foes: 4, name: "Drain + status (Smoke · Thunder · Chill)", icon: "ic_invoke-smoke", tag: "Invocation · the target loses 20 MP + a status",
  intro: "The wellspring answers; a haze of the element engulfs the target (black smoke, a crackling thundercloud, a freezing mist). Blue MP motes pour out of it and drift back towards Blanche's wellspring, then the status cue.",
  rules: "The ◆ beat is the MP loss (+10 at level 20, +20 at level 40). The motes are a look only: Blanche gains no MP.",
  tune: [ivWsTune(Object.keys(IV_DRAIN), 0), ivLinkTune(3), T("well", "Wellspring rises (ms)", 460, 250, 1000, 10), T("haze", "Haze (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 480, 100, 1200, 20)],
  beats: [
    { name: "Wellspring", note: "the pool and the motes", run: async (C) => { await ivWell(C, ivWs(C, Object.keys(IV_DRAIN))); } },
    { name: "Drain", gate: true, note: "the haze engulfs the target; MP motes pour out; the status", run: async (C) => { const ws = ivWs(C, Object.keys(IV_DRAIN)), st = NF_GV && NF_GV.st ? NF_GV.st : IV_DRAIN[ws], H = tv(C, "haze"), rgb = ws === "fire" ? "70,60,70" : NF_EL[ws]; let first = true;
      await ivSend(C, ws, ivTargets(C), async (t) => { const m = center(t);
        sfx(ws === "fire" ? "SmokeBomb" : ws === "bolt" ? "Thunder1" : "Ice2", .3); if (ws === "fire") bbFx("dark_smoke", feet(t), t, 1);
        for (let i = 0; i < 14; i++) addP("hit", { x: m.x + rnd(-.4, .4) * wid(t), y: m.y + rnd(-.35, .35) * hgt(t), vx: rnd(-.05, .05), vy: -rnd(.02, .08), life: H + rnd(0, 200), draw: (c, p, u) => glow(c, p.x, p.y, 26 * t.s * (.6 + u * .6), rgb, .5 * Math.sin(u * Math.PI)) });
        if (ws === "bolt") sparks(m, 10, NF_EL.bolt, .7);
        await wait(H * .5); if (first) { markGate(); first = false; } hitReact(t, "light"); ivPage(() => gameNum(t, 20, { resource: "mp" }));
        for (let i = 0; i < 12; i++) addP("hit", { x: m.x + rnd(-14, 14), y: m.y - hgt(t) * .2, vx: rnd(-.6, .6), vy: rnd(-2.2, -1), life: rnd(400, 700), draw: (c, p, u) => { glow(c, p.x, p.y, 9 * t.s, "90,170,255", 1 - u); glow(c, p.x, p.y, 3 * t.s, "220,240,255", 1 - u); } });
        await wait(H * .5); await nfStatus(t, st); });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Bend Magic (Heroic): a foe's spell lands on her with an even Result; she invokes back for free
def("iv_bend", { status: "approved", who: "blanche", boss: "inv", foes: 1, name: "Bend Magic (Heroic)", icon: "ic_invocation", tag: "After an even Magic Check against you · a free invocation back at that foe",
  intro: "The foe's spell lands on Blanche (its own animation). A white glint flickers on her (the even Result), she plants her feet, and the spell's leftover light swirls into her wellspring. The invocation she picks then plays at once against that foe (shown here as a Blast, any non-hex shape can follow).",
  rules: "The ◆ beat is the counter's start. No MP. The follow-up shape is the normal invocation take, with the wellspring opener shortened to 60%.",
  tune: [ivWsTune(IV_ALL, 3), T("well", "Wellspring rises (ms)", 320, 150, 800, 10), T("fly", "Orb flight (ms)", 260, 150, 700, 10), T("hold", "Hold after (ms)", 480, 100, 1200, 20)],
  beats: [
    ...nfSI("the foe's offensive spell on Blanche (its own animation)", async (C) => { const t = foeList()[0], a = INV(); sfx("Magic1", .3); await nfFly(nfMid(t), nfMid(a), { ms: 380, arc: 40, rgb: "200,120,255", r: 7 }); clip("101_darkness_one_1", center(a), { scale: a.s }); hitReact(a, "normal"); gameNum(a, 16, { element: "dark" }); await wait(200); }),
    { name: "Bend", gate: true, note: "a white glint on Blanche; the spell's light swirls into her wellspring", run: async (C) => { const a = INV(), m = center(a), ws = ivWs(C, IV_ALL);
      markGate(); sfx("Counterspell2", .35); flashActor(a, "#ffffff", 220).catch(() => {}); sparks(nfHead(a), 8, "255,255,255", .6);
      for (let i = 0; i < 12; i++) addP("hit", { x: m.x, y: m.y, life: 520, i, draw: (c, p, u) => { const an = p.i / 12 * Math.PI * 2 + u * 6, r = wid(a) * .8 * (1 - u); glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .4 + u * hgt(a) * .5, 8 * a.s, NF_EL[ws], 1 - u * .5); } });
      await wait(420); } },
    { name: "Invoke back", note: "the free invocation at that foe (a Blast here)", run: async (C) => { const ws = ivWs(C, IV_ALL), t = foeList()[0], a = INV(); C.__w = tv(C, "well");
      await ivWell(C, ws); await nfFly(nfHand(a), nfMid(t), { ms: tv(C, "fly"), arc: 50, rgb: NF_EL[ws], r: 6 * a.s }); ivImpact(t, ws, 1); hitReact(t, "normal"); ivPage(() => gameNum(t, 20, { element: ws })); await wait(tv(C, "hold")); } },
  ] });

// ───────── Ripples: after an ally's hit on a hexed foe, Blanche's free attack; the hexes shatter
def("iv_ripples", { status: "approved", who: "blanche", boss: "inv", foes: 1, name: "Ripples (the hexes shatter)", icon: "ic_ripples", tag: "After an ally's hit on a hexed foe · Blanche's free attack · its hexes end",
  intro: "An ally's hit lands on a hexed foe; Blanche's free attack follows (both the game's own animations). As her attack resolves, the hex sigil on the foe cracks and shatters into motes of its colours.",
  rules: "Only the shatter is new; it plays after the free attack's own hit. The ◆ beat is the hexes ending.",
  tune: [ivWsTune(Object.keys(IV_STRIKE), 0), T("crack", "Sigil cracks (ms)", 300, 120, 700, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    ...nfSI("an ally's hit, then Blanche's free attack (the game's own animations)", async (C) => { const t = foeList()[0], z = ACT.zarg, a = INV();
      await stepIn(z, t, 360, "DashA"); sfx("wslash", .4); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 17); await wait(160); backHome(z, { quiet: true }).catch(() => {});
      await stepIn(a, t, 360, "DashA"); sfx("wslash", .4); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 12); await wait(140); }),
    { name: "Shatter", gate: true, note: "the hex sigil cracks and shatters", run: async (C) => { const t = foeList()[0], ws = ivWs(C, Object.keys(IV_STRIKE));
      bbFx("sym_draw_weakness_" + ws, center(t), t, .7); await wait(tv(C, "crack")); markGate(); bbFx("sym_break_weakness_" + ws, center(t), t, .8); sfx("Break", .35);
      IV_HEX[ws].concat([ws]).forEach((el) => sparks(center(t), 6, NF_EL[el], .9)); await wait(260); if (NF_PAGE) backHome(INV(), { quiet: true }).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── Strength of the Five Wellsprings (Heroic): after an invocation, Blanche + up to one ally step up one Attribute
const IV_ATTR = { air: ["INS", "180,240,210"], earth: ["MIG / DEX / INS / WLP (her pick)", "214,160,90"], fire: ["DEX", "255,130,60"], bolt: ["MIG", "255,226,80"], ice: ["WLP", "140,215,255"], dark: ["her pick", "176,120,255"], light: ["her pick", "255,244,170"] };
def("iv_five", { status: "approved", who: "blanche", boss: "inv", side: "ally", foes: 1, name: "Strength of the Five Wellsprings (Heroic)", icon: "ic_strength-of-the-five-wellspring", tag: "After an invocation · Blanche + up to one ally: one Attribute die up",
  intro: "After her invocation resolves, the wellspring under Blanche flares once more and splits: one strand rises through her, one arcs to the ally she picked, and the power-up lands on both in the wellspring's colour (air: Insight, fire: Dexterity, lightning: Might, water: Willpower, earth: her pick).",
  rules: "The ◆ beat is the step (the plate's attribute badge changes there). It replaces the last step from this skill.",
  tune: [ivWsTune(IV_ALL, 2), TO("ally", "With an ally", ["No", "Yes"], 1), T("rise", "Strands (ms)", 460, 200, 900, 10), T("hold", "Hold after (ms)", 480, 100, 1000, 20)],
  beats: [
    { name: "Flare", note: "the wellspring flares under Blanche", run: async (C) => { const a = INV(), ws = ivWs(C, IV_ALL); sfx("Saint1", .25); bbFx("sym_pulse_elements_" + ws, feet(a), a, .9); await wait(260); } },
    { name: "Strength", gate: true, note: "a strand through Blanche and one to the ally; the power-up on both", run: async (C) => { const a = INV(), ws = ivWs(C, IV_ALL), rgb = IV_ATTR[ws][1], R = tv(C, "rise");
      const who = nfG(C, "ally") === 1 ? [a, moveTarget(0) || nfAllies()[0]] : [a];
      for (const t of who) { if (t !== a) nfFly(feet(a), nfMid(t), { ms: R, arc: 70, rgb, r: 6 * a.s }).catch(() => {});
        addP("hit", { x: OX(t), y: OY(t), life: R + 300, draw: (c, p, u) => { const y = p.y - hgt(t) * 1.1 * EASE.outCubic(u); glow(c, p.x, y, 20 * t.s, rgb, .8 * Math.sin(u * Math.PI)); } }); }
      await wait(R); markGate(); for (const t of who) { buffBeat(t); flashActor(t, `rgb(${rgb})`, 300).catch(() => {}); twinkles(center(t), { n: 6, r: 50 * t.s, rgb }); }
      await wait(tv(C, "hold")); } },
  ] });
