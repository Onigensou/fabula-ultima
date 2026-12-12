// Nidhogg's Zero Trigger tick — Node checks for the pure plan (zero-tick.js; no Foundry, no PIXI).
//   node scripts/sealing-crystal/zero-tick.test.mjs
import {
  ZERO_TICK, GHOST_SLOTS, zeroTickPlan, zeroTickBeats, zeroTickGhostEvents, zeroTickGhosts, ghostsAliveAt, zeroTickFlame, zeroTickChainAlpha,
  zeroTickFlash, zeroTickPulses, pulseAt, chestFlare, coreFlash, zeroTickDim, zeroTickSfx, isServantToken, tickChainPath, tickEntry,
} from "./zero-tick.js";
import { makeCueTrack, cueStart } from "../shared/sfx-cues.js";

let pass = 0, fail = 0;
const ok = (c, msg, extra) => { if (c) pass++; else { fail++; console.log("FAIL", msg, extra !== undefined ? JSON.stringify(extra) : ""); } };
const steps = (a, b, dt = 1 / 60) => { const o = []; for (let t = a; t <= b + 1e-9; t += dt) o.push(+t.toFixed(5)); return o; };

for (const armed of [false, true]) {
  const tag = armed ? "armed 5->6" : "4->5", P = zeroTickPlan({ armed }), L = P.look, B = P.beats;
  // 1. the plan: lengths, the final beat, the beats accelerating
  ok(armed ? P.end === 4.0 && P.final === 3.4 : P.end === 3.6 && P.final === 3.0, `${tag}: length + final beat (3.6 / 3.0, 4.0 / 3.4)`, { end: P.end, final: P.final });
  ok(zeroTickBeats({ armed }).final === P.final && zeroTickBeats({ armed }).end === P.end, `${tag}: beats() = { final, end }`);
  const burst = B.filter((b) => b.kind === "burst");
  ok(burst.length === L.beats && B.length === L.beats + 2 && B.at(-1).kind === "final" && B.at(-2).kind === "lub", `${tag}: ${L.beats} quick beats, a lub, the final`, B.map((b) => b.kind));
  ok(B.every((b, i) => i === 0 || b.t > B[i - 1].t), `${tag}: beats in time order`);
  const gaps = burst.slice(1).map((b, i) => b.t - burst[i].t);
  ok(gaps.every((g, i) => i === 0 || g <= gaps[i - 1] + 1e-9) && gaps[0] > gaps.at(-1) + 0.1, `${tag}: the burst accelerates`, gaps);
  ok(Math.abs(gaps[0] - L.p0) < 1e-6 && Math.abs(gaps.at(-1) - L.p1) < 1e-3, `${tag}: periods ${L.p0} -> ${L.p1}`, gaps);
  ok(B.at(-2).t - burst.at(-1).t >= L.p1 - 1e-6 && Math.abs(B.at(-1).t - B.at(-2).t - L.lub) < 1e-6,`${tag}: a breath, then the hard lub-dub`, { breath: B.at(-2).t - burst.at(-1).t });
  ok(burst.at(-1).t < P.final - 0.3, `${tag}: the burst ends before the double`);
  ok(burst.every((b, i) => i === 0 || (b.vol >= burst[i - 1].vol && b.rate >= burst[i - 1].rate)) && burst.at(-1).vol > burst[0].vol && burst.at(-1).rate > burst[0].rate, `${tag}: volume + pitch rise across the burst`);

  // 2. the ghosts: never more than the host's slots alive; the final the biggest; none left at the end
  const ev = zeroTickGhostEvents(P);
  const maxAlive = Math.max(...steps(0, P.end).map((D) => ghostsAliveAt(P, D, ev)));
  ok(maxAlive <= GHOST_SLOTS, `${tag}: at most ${GHOST_SLOTS} ghosts alive at once`, maxAlive);
  ok(steps(0, P.end).every((D) => zeroTickGhosts(P, D, ev).length === GHOST_SLOTS), `${tag}: the hold always sends ${GHOST_SLOTS} entries`);
  ok(ev.every((e) => e.start + e.life <= P.end + 1e-9), `${tag}: every ghost is gone by the end (no pop at the release)`, ev.filter((e) => e.start + e.life > P.end));
  ok(zeroTickGhosts(P, P.end, ev).every((g) => g === null) && zeroTickGhosts(P, 0.2, ev).every((g) => g === null), `${tag}: no ghost before the first beat / at the end`);
  const peak = (lo, hi) => Math.max(...steps(lo, hi, 1 / 240).flatMap((D) => zeroTickGhosts(P, D, ev).filter(Boolean).map((g) => g.scale)));
  ok(peak(P.final, P.end) > peak(0, P.final - 0.25) + 0.15, `${tag}: the final beat's ghosts swell the furthest`, { final: peak(P.final, P.end), burst: peak(0, P.final - 0.25) });
  ok(steps(0, P.end).every((D) => zeroTickGhosts(P, D, ev).every((g) => !g || (g.alpha <= ZERO_TICK.A0 + 1e-9 && g.alpha >= 0 && g.scale >= 1))), `${tag}: ghost alpha <= ${ZERO_TICK.A0}, scale >= 1`);
  // a ghost appears on each beat's frame (within 2 frames)
  ok(B.every((b) => [0, 1, 2].some((f) => zeroTickGhosts(P, b.t + f / 60 + 1e-4, ev).some(Boolean))), `${tag}: a ghost on every beat`);

  // 3. the chains: in by 1.5 s, full in the drain, out at the end, staggered
  ok(zeroTickChainAlpha(P, 0.2, 0) === 0 && zeroTickChainAlpha(P, 1.6, 3) === 1 && zeroTickChainAlpha(P, 2.0, 0) === 1, `${tag}: chains 0 before 0.3, full by 1.6`);
  ok(zeroTickChainAlpha(P, P.final, 0) === 1 && zeroTickChainAlpha(P, P.end - 0.01, 0) < 0.02, `${tag}: full on the final beat, gone at the end`);
  ok(zeroTickChainAlpha(P, 0.6, 0) > zeroTickChainAlpha(P, 0.6, 3), `${tag}: rank-staggered`);
  ok(armed ? zeroTickFlash(P, P.final) === 1 && zeroTickFlash(P, P.final - 0.01) === 0 : steps(0, P.end).every((D) => zeroTickFlash(P, D) === 0), `${tag}: the white-green flash only on the armed final beat`);

  // 4. the pulses: each arrives ON a beat; none before the chains are in; the last on the final beat; toward the core (u grows)
  const pulses = zeroTickPulses(P, 4);
  ok(pulses.length >= 16 && pulses.every((p) => B.some((b) => b.t === p.arrive)), `${tag}: ${pulses.length} pulses, each arriving on a beat`);
  ok(pulses.every((p) => p.depart >= ZERO_TICK.DEPART_AFTER), `${tag}: none leaves before the chains are in`);
  ok([0, 1, 2, 3].every((h) => pulses.some((p) => p.hero === h && p.arrive === P.final && p.big)), `${tag}: every chain's last pulse lands on the final beat (big)`);
  ok(pulses.every((p) => { const a = pulseAt(p, p.depart + 0.1), b = pulseAt(p, p.depart + 0.5); return a && b && b.u > a.u && pulseAt(p, p.arrive) === null; }), `${tag}: pulses run chest -> core and are gone on arrival`);
  const onChain = Math.max(...[0, 1, 2, 3].map((h) => Math.max(...steps(0, P.end).map((D) => pulses.filter((p) => p.hero === h && pulseAt(p, D)).length))));
  ok(onChain <= 4, `${tag}: at most 4 pulses on a chain (the pool)`, onChain);
  ok(chestFlare(pulses, 1, pulses.find((p) => p.hero === 1).depart + 0.01) > 0.9 && chestFlare(pulses, 1, 0.1) === 0, `${tag}: a chest flare as a pulse leaves`);
  ok(coreFlash(P, P.final + 0.01).big && coreFlash(P, P.final + 0.01).a > 0.9 && coreFlash(P, 0.6).a === 0, `${tag}: the core flashes on arrivals (big on the final)`);
  ok(zeroTickFlame(P, P.final + 0.02) > zeroTickFlame(P, 2.0) && zeroTickFlame(P, 0.1) === 1, `${tag}: the soul flame kicks hardest on the final beat`);
  ok(zeroTickDim(P, 0.1) === 0 && zeroTickDim(P, P.final) > zeroTickDim(P, 1.5) && zeroTickDim(P, P.end) < 0.01, `${tag}: servants dimmed through the drain, deepest at the final, back by the end`);

  // 5. the sound: one file per beat, peak-aligned, each faded before the next starts (no overlap), rising
  const sfx = zeroTickSfx(P);
  ok(sfx.length === B.length && sfx.every((c) => c.url === ZERO_TICK.SOUND && /heartbeat-strong\.wav$/.test(c.url)), `${tag}: one heartbeat cue per beat, the one sample`);
  ok(sfx.every((c, j) => j === sfx.length - 1 ? c.fade === null : c.fade.until <= (sfx[j + 1].beat - c.beat) - 1e-6 + 0.0 && c.fade.at < c.fade.until), `${tag}: every voice faded out before the next starts`, sfx.map((c) => c.fade));
  ok(sfx.every((c, j) => j === 0 || cueStart(c) - cueStart(sfx[j - 1]) >= (sfx[j - 1].fade?.until ?? 0) - 1e-6), `${tag}: start-to-start >= the previous voice's length (one voice at a time)`);
  ok(sfx.every((c) => c.vol > 0 && c.vol <= 1), `${tag}: volume within 0..1`);
  const tr = makeCueTrack(sfx), heard = [];
  for (const D of steps(0, P.end)) tr.step(D, (c) => heard.push(+(c.beat).toFixed(3)));
  ok(heard.length === B.length, `${tag}: the cue track fires every beat once on a 60 Hz clock`, heard);
}

// 6. the armed tick is stronger
{
  const N = zeroTickPlan({ armed: false }), A = zeroTickPlan({ armed: true });
  ok(A.beats.length > N.beats.length && A.look.finalS1 > N.look.finalS1 && A.look.finalVol >= N.look.finalVol && A.end > N.end && A.look.pulseD > N.look.pulseD, "armed: more beats, bigger final ghosts, louder, longer, bigger pulses");
}

// 8. the chain's path: chest -> entry, inside the frame's top, fanned entries, toward the core
{
  const core = { x: 1000, y: 600 }, dir = 1, r = 70, th = (62 * Math.PI) / 180, dep = { x: -Math.cos(th), y: -Math.sin(th) };
  const chests = [{ x: 2100, y: 760 }, { x: 2300, y: 820 }, { x: 2200, y: 900 }, { x: 2400, y: 700 }], top = 380;
  const paths = chests.map((a, i) => { const en = tickEntry(core, i, dir, r); return { en, p: tickChainPath(a, en.e, dep, en.into, { i, top }) }; });
  ok(paths.every(({ p, en }, i) => Math.hypot(p.at(0).x - chests[i].x, p.at(0).y - chests[i].y) < 1e-6 && Math.hypot(p.at(1).x - en.e.x, p.at(1).y - en.e.y) < 1e-6), "path: from the chest to its entry");
  ok(paths.every(({ p }) => Array.from({ length: 101 }, (_, j) => p.at(j / 100)).every((q) => q.y >= top - 1e-6)), "path: never above the frame's top line");
  ok(paths.every(({ en }) => Math.abs(Math.hypot(en.e.x - core.x, en.e.y - core.y) - r) < 1e-6 && en.e.x > core.x && en.e.y <= core.y), "entries: on the party side, above the core, r out");
  ok(paths.every(({ en }, i) => i === 0 || Math.atan2(core.y - en.e.y, en.e.x - core.x) > Math.atan2(core.y - paths[i - 1].en.e.y, paths[i - 1].en.e.x - core.x)), "entries: steeper by rank (fanned)");
  ok(paths.every(({ p, en }) => { const q = p.at(0.999); return Math.cos(q.ang) * en.into.x + Math.sin(q.ang) * en.into.y > 0.8; }), "path: arrives heading into the core");
  ok(paths.every(({ p }) => { const q = p.at(0.001); return Math.cos(q.ang) * dep.x + Math.sin(q.ang) * dep.y > 0.8; }), "path: leaves along the departure");
  ok(paths.every(({ p }) => p.pulseAt(0.5).x > p.at(0.5).x - 1e-9 && p.pulseAt(1).x === p.at(1).x), "pulse: lingers low, ends at the entry");
}

// 7. who is drained: player characters who are Nox Servants; never a guest, a summon, a fragment, an NPC
{
  const NS = "fabula-ultima-companion";
  const servantAe = { disabled: false, flags: { [NS]: { noxServant: true } } };
  const mk = ({ type = "character", owner = true, aes = [servantAe], aflags = {}, tflags = {}, rank = "" } = {}) => ({
    actor: { type, hasPlayerOwner: owner, flags: { [NS]: aflags }, system: { props: { npc_rank: rank } }, effects: { contents: aes } },
    document: { flags: { [NS]: tflags } },
  });
  ok(isServantToken(mk()), "a PC with the Nox Servant AE -> drained");
  ok(!isServantToken(mk({ aes: [] })) && !isServantToken(mk({ aes: [{ disabled: true, flags: { [NS]: { noxServant: true } } }] })), "no AE / a disabled AE -> not");
  ok(!isServantToken(mk({ aflags: { bdGuest: true } })), "a guest (Kalina) -> not");
  ok(!isServantToken(mk({ aflags: { isPersistentSummon: true } })) && !isServantToken(mk({ tflags: { isSummon: true } })) && !isServantToken(mk({ tflags: { summonedBy: "x" } })), "summons -> not");
  ok(!isServantToken(mk({ tflags: { soulFragment: true } })) && !isServantToken(mk({ aflags: { conflictObject: "soul-fragment" } })), "Soul Fragments -> not");
  ok(!isServantToken(mk({ owner: false })) && !isServantToken(mk({ type: "npc" })) && !isServantToken(mk({ rank: "elite" })), "no player owner / an NPC -> not");
  ok(!isServantToken(null) && !isServantToken({ actor: null }), "no actor -> not");
}

console.log(`${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
