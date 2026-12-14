// ═════════ Floralist · Invoker · Merchant (Natural Fantasy Atlas) — shared family head. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover (WA, foeList, bbFx, bbShiver, bbStars …), before floralist.js / invoker.js / merchant.js.
// Prefixes: fl* = Floralist, iv* = Invoker, me* = Merchant, nf* = shared here. No floating text, no cut-ins (those stay for
// Zero Power + crits). Numbers, MISS and status icons are the game's own.
Object.assign(GROUPS, { flo: "Floralist · garden and magiseeds", inv: "Invoker · invocations", mer: "Merchant · trade" });
const NF_PAGE = typeof CASTER === "undefined";
const NF_PARTY = ["hina", "zarg", "keren", "blanche"];
// the game's take (play_animation variant JSON), parsed once; each class reads its own keys
const NF_GV = (() => { if (NF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
let NF_GAME = null;   // the game adapter may set { allies, foes }
const nfG = (C, key, gk = key) => (NF_GV && NF_GV[gk] != null ? +NF_GV[gk] : tv(C, key));
const nfAllies = () => (NF_PAGE ? NF_PARTY.map((n) => ACT[n]).filter((a) => a && a !== WA()) : (NF_GAME && NF_GAME.allies) || TARGETS);
const nfFoes = (n = 9) => (NF_PAGE ? foeList().slice(0, n) : (NF_GAME && NF_GAME.foes) || TARGETS);
const nfMid = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const nfHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .9 });
const nfHand = (a) => ({ x: OX(a) + face(a) * wid(a) * .32, y: OY(a) - (a.lift || 0) - hgt(a) * .58 });
const nfStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
// stand-ins (what the game plays itself around a rider): page only, the game build never sees them
const nfSI = (name, run) => (NF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);

// element palette (rgb strings) and the RPG Maker clip the game already plays for each element's hit
const NF_EL = { air: "150,245,200", earth: "214,160,90", fire: "255,120,50", bolt: "255,226,80", ice: "140,215,255", dark: "176,120,255", light: "255,244,170", poison: "196,96,236", physical: "236,226,206" };
const NF_HIT = { air: "091_wind_one_1", earth: "086_earth_one_1", fire: "003_hit_fire", bolt: "005_hit_thunder", ice: "004_hit_ice", dark: "101_darkness_one_1", light: "097_light_one_2", poison: "059_poison", physical: "001_hit_physical" };
const NF_SFX = { air: "Wind2", earth: "Earth2", fire: "Fire1", bolt: "Thunder3", ice: "Ice1", dark: "Darkness2", light: "Saint2", poison: "Poison", physical: "SE_BTL_HitBlowM" };
function nfElHit(t, el, k = 1) { clip(NF_HIT[el] || NF_HIT.physical, center(t), { scale: t.s * k }); sfx(NF_SFX[el] || "SE_BTL_HitBlowM", .38); flashActor(t, `rgb(${NF_EL[el] || NF_EL.physical})`, 260).catch(() => {}); }

// the game's status cues: a status lands on t (Dazed stars, Shaken shiver, Slow drag, Weak power-down, Poisoned bubbles)
async function nfStatus(t, st) {
  st = String(st || "").toLowerCase();
  if (st === "dazed") { statusBeat(t); sfx("Paralyze1", .3); bbStars(t, 900); await wait(420); return; }
  if (st === "shaken") { statusBeat(t); sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); return; }
  if (st === "slow") { statusBeat(t); sfx("Down2", .3); for (let i = 0; i < 10; i++) addP("hit", { x: OX(t) + rnd(-.35, .35) * wid(t), y: OY(t) - hgt(t) * rnd(.2, .9), vy: rnd(.06, .14), life: rnd(500, 800), draw: (c, p, u) => glow(c, p.x, p.y, 8 * t.s, "120,170,255", .8 * (1 - u)) }); await wait(460); return; }
  if (st === "weak") { statusBeat(t); sfx("Down2", .3); flashActor(t, "#ff9a9a", 380).catch(() => {}); await wait(440); return; }
  if (st === "poisoned") { clip("059_poison", feet(t), { scale: t.s * .9 }); sfx("Poison", .3); flashActor(t, "#c060ec", 420).catch(() => {}); await wait(460); return; }
  statusBeat(t); await wait(400);
}
// a heal / MP / cleanse beat on an ally (the game's own look: Gourmet's gm_heal / gm_mp + RPG Maker heal and cure)
function nfHeal(t, kind = "hp", n = 0) {
  if (kind === "mp") { bbFx("gm_mp", feet(t), t, 1.05); sfx("Recovery", .3); if (NF_PAGE && n) gameNum(t, n, { kind: "gain", resource: "mp" }); }
  else if (kind === "cure") { clip("045_cure_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .75 }); sfx("Saint1", .28); flashActor(t, "#ffffff", 320).catch(() => {}); }
  else { clip("041_heal_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .8 }); bbFx("gm_heal", feet(t), t, 1.05); sfx("Heal3", .3); if (NF_PAGE && n) gameNum(t, n, { kind: "gain" }); }
}
// a falling petal / leaf: tilted ellipse that tumbles and drifts
function nfPetal(pt, { rgb = "255,170,200", vx = 0, vy = -1, s = 1, life = 900, spin = 6, layer = "hit", g = .004, leaf = false } = {}) {
  addP(layer, { x: pt.x, y: pt.y, vx, vy, life, ph: rnd(0, 6.28), draw: (c, p, u) => { p.vy += g * 16; const a = (u < .15 ? u / .15 : 1) * (1 - Math.max(0, (u - .7) / .3)), an = p.ph + u * spin;
    c.save(); c.translate(p.x, p.y); c.rotate(an); c.scale(1, .45 + .4 * Math.abs(Math.sin(an * 1.3)));
    c.fillStyle = `rgba(${rgb},${a})`; c.beginPath(); if (leaf) { c.moveTo(-7 * s, 0); c.quadraticCurveTo(0, -5 * s, 7 * s, 0); c.quadraticCurveTo(0, 5 * s, -7 * s, 0); } else c.ellipse(0, 0, 6 * s, 3.6 * s, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = `rgba(255,255,255,${a * .5})`; c.beginPath(); c.ellipse(-1.5 * s, -.6 * s, 2.2 * s, 1 * s, 0, 0, Math.PI * 2); c.fill(); c.restore(); } });
}
function nfPetalBurst(pt, n, rgb, { s = 1, sp = 1.6, up = 1.4, leaf = false, life = 1000 } = {}) {
  for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), v = rnd(.4, sp); nfPetal({ x: pt.x + rnd(-8, 8) * s, y: pt.y + rnd(-6, 6) * s }, { rgb, vx: Math.cos(an) * v, vy: Math.sin(an) * v * .7 - up * rnd(.4, 1), s: s * rnd(.7, 1.2), life: rnd(life * .6, life), leaf }); }
}
// pollen motes rising (a soft additive glow drift)
function nfPollen(pt, n, rgb, { r = 40, s = 1, life = 900, rise = .5 } = {}) {
  for (let i = 0; i < n; i++) addP("hit", { x: pt.x + rnd(-r, r) * s, y: pt.y + rnd(-r * .4, r * .4) * s, vx: rnd(-.08, .08), vy: -rnd(rise * .4, rise), life: rnd(life * .6, life), draw: (c, p, u) => { const a = Math.sin(u * Math.PI); glow(c, p.x, p.y, 7 * s, rgb, .8 * a); glow(c, p.x, p.y, 2.2 * s, "255,255,240", a); } });
}
// a glowing mote flying on an arc (seed, pod, orb)
const nfFly = (from, to, { ms = 400, arc = 60, rgb = "255,255,255", r = 5 } = {}) => fly(from, to, { ms, arc, ease: EASE.sine, draw: (c) => { glow(c, 0, 0, r * 3.2, rgb, .8); glow(c, 0, 0, r, "255,255,240", 1); } });
