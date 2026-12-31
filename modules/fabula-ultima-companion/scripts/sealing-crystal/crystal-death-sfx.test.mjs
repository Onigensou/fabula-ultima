// node scripts/sealing-crystal/crystal-death-sfx.test.mjs
// The killing blow's echo cues, the rumble's fade, the other death cues unchanged, and playSfx's options (fake AudioContext).
import assert from "node:assert/strict";
import { DEATH, BLOW } from "./crystal-death.js";
import { DEATH_SFX, cueOpts } from "./crystal-death-sfx.js";

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("  ok", name); };
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

// ── fake AudioContext for playSfx ──
const made = [];
class Param {
  constructor(v = 0) { this.value = v; this.calls = []; }
  setValueAtTime(v, tt) { this.calls.push(["set", v, tt]); } exponentialRampToValueAtTime(v, tt) { this.calls.push(["exp", v, tt]); }
  linearRampToValueAtTime(v, tt) { this.calls.push(["lin", v, tt]); } cancelScheduledValues(tt) { this.calls.push(["cancel", tt]); }
}
class Node { constructor(kind) { this.kind = kind; this.disc = 0; made.push(this); } connect(x) { return x; } disconnect() { this.disc++; } }
class Ctx {
  constructor() { this.state = "running"; this.currentTime = 10; this.destination = new Node("dest"); }
  resume() { return Promise.resolve(); }
  decodeAudioData() { return Promise.resolve({ duration: 1 }); }
  createGain() { const n = new Node("gain"); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node("filter"); n.frequency = new Param(); n.Q = new Param(); return n; }
  createBufferSource() { const n = new Node("src"); n.playbackRate = new Param(1); n.starts = []; n.stops = []; n.start = (a) => n.starts.push(a); n.stop = (a) => n.stops.push(a); return n; }
}
globalThis.window = { AudioContext: Ctx };
globalThis.FUVolume = { out: (ctx) => ctx.destination };   // shared/volume-link.js, a classic script the page loads first
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
const { playSfx } = await import("../battle-director/director-sfx.js");
const flush = () => new Promise((r) => setTimeout(r, 5));
const kinds = () => made.filter((x) => x.kind !== "dest").map((x) => x.kind);

await t("the echo: four cues at the design's times, levels, rates, lowpass", () => {
  const e = DEATH_SFX.filter((c) => /^blow echo/.test(c.label));
  assert.equal(e.length, 4);
  const want = [[0.22, -6, 0.92, 6000], [0.50, -11, 0.85, 4000], [0.86, -16, 0.78, 2800], [1.30, -21, 0.72, 2000]];
  want.forEach(([dt, db, rate, lp], i) => {
    assert.equal(e[i].beat, dt); assert.equal(e[i].peak, 0); assert.equal(e[i].rate, rate);
    assert.equal(e[i].file, "Soundboard/SE_BTL_HitBlowS.ogg"); assert.equal(e[i].lowpass.from, lp);
    near(e[i].vol, 0.354 * Math.pow(10, db / 20), 1e-4);
  });
  [0.177, 0.099, 0.056, 0.031].forEach((v, i) => near(e[i].vol, v, 1.5e-3));
  assert.equal(BLOW.echoVol, 0.354);
});
await t("the echo: every repeat starts before 2.0 s and is silent by 2.0 s", () => {
  for (const c of DEATH_SFX.filter((x) => /^blow echo/.test(x.label))) {
    const start = c.beat - c.peak; assert.ok(start < 2.0);
    const o = cueOpts(c); near(start + o.fade.until, 1.98); assert.ok(o.fade.until > o.fade.at && o.fade.at >= 0 && start + o.fade.until <= 2.0);
  }
});
await t("the rumble fades 20.0 -> 24.0 D = 7.35 / 11.35 s from its source start", () => {
  const r = DEATH_SFX.find((c) => c.label === "the build-up rumble");
  assert.deepEqual(r.fade, { from: 20.0, to: 24.0 });
  const o = cueOpts(r); near(o.fade.at, 7.35); near(o.fade.until, 11.35);
});
await t("cueOpts: a plain cue has no options", () => { assert.deepEqual(cueOpts(DEATH_SFX[0]), {}); });
await t("every other death cue is unchanged versus HEAD", () => {
  const snap = [[2,"Soundboard/Flash1.ogg",0.32,0,"flash 1"],[4,"Soundboard/Flash1.ogg",0.38,0,"flash 2"],[5,"Soundboard/Flash1.ogg",0.44,0,"flash 3"],[7,"Soundboard/Flash1.ogg",0.5,0,"flash 4"],[10,"Soundboard/Crash.ogg",0.6,0.4,"the cracks spread"],[10.8,"Soundboard/Darkness4.ogg",0.42,0.2,"soul jet 1"],[12,"Soundboard/Darkness4.ogg",0.42,0.2,"soul jet 2"],[13.2,"Soundboard/Darkness4.ogg",0.42,0.2,"soul jet 3"],[17,"BGS/Darkness.ogg",0.55,4.35,"the build-up rumble"],[14.1,"Soundboard/Fire1.ogg",0.36,0.35,"pour 1"],[15,"Soundboard/Fire1.ogg",0.36,0.35,"pour 2"],[15.7,"Soundboard/Fire1.ogg",0.36,0.35,"pour 3"],[16.3,"Soundboard/Fire1.ogg",0.36,0.35,"pour 4"],[17,"Soundboard/Collapse4.ogg",0.7,0.05,"the shatter"],[17,"Soundboard/SE_EXPLODE3.wav",0.6,0.2,"the explosion"]];
  const rest = DEATH_SFX.filter((c) => !/^blow echo/.test(c.label));
  assert.equal(rest.length, snap.length);
  snap.forEach(([beat, file, vol, peak, label], i) => { const c = rest[i]; assert.equal(c.label, label); assert.equal(c.beat, beat); assert.equal(c.file, file); near(c.vol, vol, 1e-9); assert.equal(c.peak, peak); });
  assert.equal(DEATH.shatter, 17.0);
});

await t("playSfx without opts: the plain graph (no filter), start(0), stop works", async () => {
  made.length = 0;
  const h = playSfx("u1", 0.5); await flush();
  assert.deepEqual(kinds(), ["src", "gain"]);
  const src = made.find((x) => x.kind === "src"), gain = made.find((x) => x.kind === "gain");
  assert.deepEqual(src.starts, [0]); assert.equal(gain.gain.value, 0.5); assert.equal(src.playbackRate.value, 1); assert.deepEqual(gain.gain.calls, []);
  src.onended(); assert.equal(src.disc, 1); assert.equal(gain.disc, 1);
  assert.equal(typeof h.fadeOut, "function");
});
await t("playSfx with rate / lowpass / fade: filter node, rate, scheduled ramps, cleanup", async () => {
  made.length = 0;
  playSfx("u1", 0.2, { rate: 0.8, lowpass: { from: 6000, to: 2000, over: 1 }, fade: { at: 0.5, until: 1.5 } }); await flush();
  const src = made.find((x) => x.kind === "src"), gain = made.find((x) => x.kind === "gain"), f = made.find((x) => x.kind === "filter");
  assert.ok(f); assert.equal(f.type, "lowpass"); assert.equal(f.Q.value, 0.7); assert.equal(src.playbackRate.value, 0.8);
  assert.equal(f.frequency.value, 6000); assert.deepEqual(f.frequency.calls.at(-1), ["exp", 2000, 11]);
  assert.deepEqual(gain.gain.calls[0], ["set", 0.2, 10.5]); assert.equal(gain.gain.calls[1][0], "exp"); assert.equal(gain.gain.calls[1][2], 11.5); assert.deepEqual(gain.gain.calls[2], ["set", 0, 11.5]);
  src.onended(); assert.equal(f.disc, 1);
});
await t("playSfx handle.fadeOut ramps the gain down and stops the source; before start it just cancels", async () => {
  made.length = 0;
  const h = playSfx("u1", 0.4); await flush();
  const src = made.find((x) => x.kind === "src"), gain = made.find((x) => x.kind === "gain");
  h.fadeOut(0.15);
  assert.ok(gain.gain.calls.some((c) => c[0] === "lin" && c[1] === 0 && Math.abs(c[2] - 10.15) < 1e-9)); assert.equal(src.stops.length, 1);
  made.length = 0;
  const h2 = playSfx("u2", 0.4); h2.fadeOut(0.1); await flush();
  assert.equal(made.filter((x) => x.kind === "src").length, 0);
});

console.log(`${n} pass`);
process.exit(0);
