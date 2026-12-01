// ═════════ PAGE ONLY: what the game itself plays around these animations (the enemy's attack, the free attack after it)
function hudForm() { if (HUD[WIELD]) hudNoForm(); }
async function foeSwing(foe, v, hit) { await moveActor(foe, OX(v) + face(v) * 96 * v.s, OY(v), 420, EASE.quad, { hop: 8 }); await lean(foe, -10 * foe.baseFlip, 110); sfx("swingd", .4); await lean(foe, 16 * foe.baseFlip, 80);
  if (hit) { clip("001_hit_physical", center(v), { scale: v.s, z: 4000 }); sfx("blowS", .45); gameNum(v, 12, {}); hitReact(v, "normal"); } else { gameNum(v, 0, { kind: "miss" }); slide(v, -face(v) * 12 * v.s, 80, 0).then(() => slide(v, 0, 160, 0)).catch(() => {}); }
  await lean(foe, 0, 130); await wait(160); }
const SI = (name, run) => ({ name: "Stand-in · " + name, note: "not part of the animation", run });
SK.counter.beats.unshift(SI("the enemy attacks", async (C) => { await wait(250); await foeSwing(ORC, WA(), tv(C, "take") === 0); goHome(ORC, 420, { hop: 10 }).catch(() => {}); await wait(260); }));
SK.hawkeye.beats.push(SI("the free shot (snap shot only)", async (C) => { if (tv(C, "take") !== 1) { await wait(200); return; } const a = WA(), t = ORC, c = center(t); muzzle(a, 1.1); sfx("gunshot", .6); tracer(hand(a), c); slide(a, -face(a) * 12, 90, 0).then(() => slide(a, 0, 240, 0)).catch(() => {}); await wait(90); clip("011_pierce_physical", c, { scale: t.s * .8 }); gameNum(t, 9, {}); hitReact(t, "normal"); npcBar(t, 240, 231, 240); await wait(800); }));
