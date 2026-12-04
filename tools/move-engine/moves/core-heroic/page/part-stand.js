// ═════════ PAGE ONLY: what the game itself plays around these animations (the enemy's attack, the Guard, the HP cost)
function hudForm() { if (HUD[WIELD]) hudNoForm(); }
async function foeSwing(foe, v, hit) { await moveActor(foe, OX(v) + face(v) * 96 * v.s, OY(v), 420, EASE.quad, { hop: 8 }); await lean(foe, -10 * foe.baseFlip, 110); sfx("swingd", .4); await lean(foe, 16 * foe.baseFlip, 80);
  if (hit) { clip("001_hit_physical", center(v), { scale: v.s, z: 4000 }); sfx("blowS", .45); gameNum(v, 12, {}); hitReact(v, "normal"); } else { gameNum(v, 0, { kind: "miss" }); slide(v, -face(v) * 12 * v.s, 80, 0).then(() => slide(v, 0, 160, 0)).catch(() => {}); }
  await lean(foe, 0, 130); await wait(160); }
const SI = (name, run) => ({ name: "Stand-in · " + name, note: "not part of the animation", run });
SK.fleeting.beats.unshift(SI("the enemy attacks", async (C) => { await wait(250); await foeSwing(ORC, WA(), tv(C, "take") === 0); goHome(ORC, 420, { hop: 10 }).catch(() => {}); await wait(260); }));
SK.withstand.beats.unshift(SI("Guard (the game's)", async () => { const a = WA(); await lean(a, -7 * a.baseFlip, 160); flashActor(a, "#d8e4ff", 220).catch(() => {}); await wait(420); await lean(a, 0, 160); }));
SK.disarm.beats.unshift(SI("the soldier is Shaken", async () => { await wait(200); }));
