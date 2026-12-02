// ═════════ PAGE ONLY: what the game itself plays around these animations (the enemy's spell, the spell after Mathemagic)
function hudForm() { if (HUD[WIELD]) hudNoForm(); }
const SI = (name, run) => ({ name: "Stand-in · " + name, note: "not part of the animation", run });
// the enemy starts casting: a circle at its feet, a gathering orb in its hand
SK.magicguard.beats.unshift(SI("the enemy casts a spell", async () => { const t = ORC, o = { x: OX(t) + face(t) * wid(t) * .3, y: OY(t) - hgt(t) * .8 };
  sfx("magic1", .35); ring(feet(t), { rgb: "220,90,90", r0: 20, r1: 110, ms: 900, w: 4, s: t.s }); lean(t, -6 * t.baseFlip, 300).catch(() => {});
  addP("hit", { x: o.x, y: o.y, life: 1500, draw: (c, p, u) => { const k = Math.min(1, u * 3); glow(c, p.x, p.y, 34 * k * t.s, "255,110,110", .8); glow(c, p.x, p.y, 12 * k * t.s, "255,255,255", .9); } });
  await wait(700); }));
// the spell Mathemagic spreads: a spark on every lit creature (the spell's own animation in the game)
SK.mathemagic.beats.push(SI("the spell itself", async () => { const list = [...foeList(), ACT.blanche]; sfx("magic2", .35);
  for (const t of list) { sparks(center(t), 10, "200,230,255", .9); flashActor(t, "#dff0ff", 260).catch(() => {}); } await wait(700); }));
