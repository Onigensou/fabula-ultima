// ═════════ Core book martial classes (Weaponmaster + Sharpshooter) — family head, HOST-NEUTRAL (move-engine)
// Actors come from the host: the skill's owner (moveCaster) and its targets (moveTarget). Page-only stand-ins (the enemy's
// swing, the follow-up attack) live in page/part-stand.js and never reach the game.
const GROUPS = { wm: "Weaponmaster", wh: "Weaponmaster · Heroic", ss: "Sharpshooter", combo: "Two moves on one attack" };
// the game's plan for this attack (attack-takeover-rules.js, JSON in the play's variant); null on a page
const BB_PLAN = (() => { const v = moveVariant(); if (typeof v !== "string" || v[0] !== "{") return null; try { return JSON.parse(v); } catch (e) { return null; } })();
// the choice a move shows: the plan's (names in the menu's order), else the page slider
const bbTake = (move, names, C) => { const t = BB_PLAN && BB_PLAN.takes && BB_PLAN.takes[move]; return t && t.length ? Math.max(0, names.indexOf(t[0])) : tv(C, "take"); };
const ORC = moveTarget();
const WA = () => moveCaster();
const foeList = () => { const out = []; for (let i = 0; i < 4; i++) { const t = moveTarget(i); if (t && !out.includes(t)) out.push(t); } return out.length ? out : [ORC]; };
const BB_STEEL = "170,210,255", BB_GOLD = "255,214,120", BB_RED = "255,96,72", BB_VIOLET = "176,132,255", BB_BLUE = "90,170,255";
// a pixelfx clip set on a body, sized against the body it sits on (clip height ≈ k × the body)
const bbFx = (key, pt, a, k = 1, o = {}) => pxfx(key, pt, hgt(a) * k, o);
const weaponTip = (a) => ({ x: OX(a) + face(a) * wid(a) * .46, y: OY(a) - (a.lift || 0) - hgt(a) * .66 });
// a glint that runs along a short line (a blade edge catching the light)
function edgeGlint(a, { ms = 340, rgb = BB_STEEL } = {}) { const h = hand(a), t = weaponTip(a), dx = (t.x - h.x) * 1.9, dy = (t.y - h.y) * 2.4;
  addP("hit", { x: h.x, y: h.y, life: ms, draw: (c, p, u) => { const k = EASE.sine(u), x = p.x + dx * k, y = p.y + dy * k, s = Math.sin(u * Math.PI);
    c.strokeStyle = `rgba(${rgb},${.8 * s})`; c.lineWidth = 2.5; c.beginPath(); c.moveTo(p.x + dx * Math.max(0, k - .35), p.y + dy * Math.max(0, k - .35)); c.lineTo(x, y); c.stroke();
    glow(c, x, y, 26 * s, rgb, .9); c.fillStyle = `rgba(255,255,255,${s})`; c.beginPath(); c.moveTo(x, y - 18 * s); c.lineTo(x + 3, y); c.lineTo(x, y + 18 * s); c.lineTo(x - 3, y); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x - 18 * s, y); c.lineTo(x, y + 3); c.lineTo(x + 18 * s, y); c.lineTo(x, y - 3); c.closePath(); c.fill(); } }); }
// a shot's streak, muzzle to point
function tracer(p, q, rgb = BB_GOLD, ms = 150) { addP("hit", { x: p.x, y: p.y, life: ms, draw: (c, _, t) => { c.strokeStyle = `rgba(${rgb},${1 - t})`; c.lineWidth = 4 * (1 - t * .5); c.beginPath(); c.moveTo(lerp(p.x, q.x, t * .7), lerp(p.y, q.y, t * .7)); c.lineTo(q.x, q.y); c.stroke(); } }); }
// the closing reticle: an outer ring and four ticks tighten onto a point
function reticle(pt, { r0 = 120, r1 = 34, ms = 700, rgb = BB_RED, hold = 160 } = {}) { const L = ms + hold;
  addP("hit", { x: pt.x, y: pt.y, life: L, draw: (c, p, t) => { const u = EASE.quad(Math.min(1, t * L / ms)), r = lerp(r0, r1, u), a = t < .9 ? Math.min(1, t * 5) : (1 - t) / .1, rot = (1 - u) * 1.4;
    c.strokeStyle = `rgba(${rgb},${a})`; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 4; for (let i = 0; i < 4; i++) { const an = rot + i * Math.PI / 2; c.beginPath(); c.moveTo(p.x + Math.cos(an) * r * .72, p.y + Math.sin(an) * r * .72); c.lineTo(p.x + Math.cos(an) * r * 1.25, p.y + Math.sin(an) * r * 1.25); c.stroke(); }
    if (u >= 1) glow(c, p.x, p.y, r * .9, rgb, .5 * a); } }); }
// the guard that gives way: a shield = the pixelfx guard dome in front of the body; armour = the body flashes pale. Hairline
// cracks run over it; the returned function throws the shards.
function guardBreak(t, { rgb = "200,214,232", shield = false, n = 18 } = {}) { const c0 = center(t), R = hgt(t) * .26, at = { x: c0.x + (shield ? face(t) * wid(t) * .3 : 0), y: c0.y };
  let dome = null; if (shield) dome = bbFx("bb_shield", { x: OX(t), y: OY(t) - 4 }, t, 1.25); else flashActor(t, "#ffe7bd", 360).catch(() => {});
  const segs = Array.from({ length: 6 }, () => [rnd(0, Math.PI * 2), rnd(.5, 1), rnd(-.5, .5)]);
  addP("hit", { x: at.x, y: at.y, life: 420, draw: (c, p, u) => { const k = Math.min(1, u * 2.4); c.strokeStyle = `rgba(255,255,255,${u > .7 ? (1 - u) / .3 : 1})`; c.lineWidth = 2.5;
    for (const [an, L, b] of segs) { const r = R * L * k; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(an) * r * .5, p.y + Math.sin(an) * r * .5); c.lineTo(p.x + Math.cos(an + b) * r, p.y + Math.sin(an + b) * r); c.stroke(); } } });
  return () => { if (dome) dome.stop(90); shards("hit", at, rgb, n, .75); }; }
// a standing tapered blade of wind (the approved tapered stroke), for fly()
const windBlade = (L, w, rgb) => (c, p) => { c.rotate(-p.ang); for (let k = 2; k >= 0; k--) { const ox = -k * 16 * Math.sign(Math.cos(p.ang) || 1), a = 1 - k * .33; c.fillStyle = `rgba(${rgb},${.22 * a})`; bladePoly(c, ox - L * .12, -L / 2, ox + L * .06, L / 2, w * 2.4); c.fillStyle = `rgba(${rgb},${.85 * a})`; bladePoly(c, ox - L * .12, -L / 2, ox + L * .06, L / 2, w); if (!k) { c.fillStyle = "rgba(255,255,255,.95)"; bladePoly(c, ox - L * .12, -L / 2, ox + L * .06, L / 2, w * .3); } } };
