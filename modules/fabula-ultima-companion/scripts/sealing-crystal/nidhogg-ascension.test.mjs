// node --test nidhogg-ascension.test.mjs — the Ascension show's clock + beat table (pure).
import test from "node:test";
import assert from "node:assert/strict";
import { ascState, ascBeats, ascBeatAt, ASC_T, ASC_END, ascHoldReleases } from "./nidhogg-ascension.js";
import { ASC_CHAR_BURN } from "./ascension-text.js";

test("the table is in order and ends at 28.0 s", () => {
  const w = [ASC_T.hudOut, ASC_T.move, ASC_T.push, ASC_T.partyCut, ASC_T.toWhite, ASC_T.white, ASC_T.toBlack];
  for (let i = 1; i < w.length; i++) assert.ok(w[i][0] >= w[i - 1][0] && w[i][1] > w[i][0], `window ${i}`);
  assert.equal(ASC_END, 28.0);
  const c = ASC_T.cuts;
  assert.equal(+(c.start + c.len * c.n).toFixed(6), ASC_T.partyCut[0], "the party cut follows the fourth face cut directly (no hold)");
  assert.equal(ASC_T.partyCut[1], ASC_T.toWhite[0], "the white fills FROM the party cut");
  assert.ok(ASC_T.partyCut[1] - ASC_T.partyCut[0] >= 0.6, "the party cut is held long enough to read");
  assert.equal(ASC_T.white[0], ASC_T.toWhite[1]);
  // text v2: the lines one at a time (in order, gaps between), the burn after the last line's hold, black after the burn
  const L = ASC_T.lines;
  assert.equal(L.length, 3, "three fading lines (the spacer has none)");
  assert.equal(L[0][0], 14.8, "the first line comes in where the old text did");
  assert.ok(L[0][0] >= ASC_T.toBlack[1], "no text before the black");
  for (let i = 0; i < L.length; i++) assert.ok(L[i][1] > L[i][0], `line ${i} window`);
  for (let i = 1; i < L.length; i++) assert.ok(L[i][0] - L[i - 1][1] >= 1, `a gap before line ${i}`);
  const last = L[L.length - 1][1];
  assert.ok(ASC_T.burn[0] - last >= 1.8 + 2, "the hold after the last line = the old 1.8 s reading hold + a few seconds");
  assert.ok(ASC_T.burn[1] > ASC_T.burn[0] && ASC_T.burn[1] - ASC_T.burn[0] <= 2, "the burn is quick");
  // per-character burn: the window = the ignition spread + one glyph's burn (the jitter is clamped inside the spread)
  const CB = ASC_CHAR_BURN;
  assert.ok(Object.isFrozen(CB));
  assert.deepEqual({ ...CB }, { spread: 1.0, charBurn: 0.7, jitter: 0.06 });
  assert.equal(+(ASC_T.burn[1] - ASC_T.burn[0]).toFixed(6), +(CB.spread + CB.charBurn).toFixed(6), "the burn window = spread + charBurn");
  assert.ok(ASC_T.burn[1] < ASC_END, "the burn ends before the end (black after it)");
  assert.ok(ASC_T.move[1] <= ASC_T.glow[0], "the camera has landed behind the party before the white spreads");
});

test("HUD out by 0.6, camera travel eased 0 -> 1 over 0.6-4.2, push after the eyes", () => {
  assert.equal(ascState(0).hud, 1);
  assert.equal(ascState(0.6).hud, 0);
  assert.equal(ascState(0.6).move, 0);
  assert.equal(ascState(4.2).move, 1);
  assert.ok(ascState(2.4).move > 0.45 && ascState(2.4).move < 0.55);
  assert.equal(ascState(5.8).push, 0);
  assert.equal(ascState(7.4).push, 1);
  // smooth: no step bigger than an eased 1/60 s would give
  let last = 0;
  for (let t = 0.6; t <= 4.2; t += 1 / 60) { const m = ascState(t).move; assert.ok(m - last < 0.03 && m >= last - 1e-12); last = m; }
});

test("backs: the silhouette ramps in mid-swing, the flip only once fully black, the rim after the flip", () => {
  assert.equal(ascState(0.6).backs, 0);
  assert.equal(ascState(0.6).flip, false);
  assert.equal(ascState(4.2).backs, 1);
  assert.equal(ascState(4.2).rim, 1);
  for (let t = 0.6; t <= 4.2; t += 1 / 60) {
    const s = ascState(t);
    if (s.flip) assert.equal(s.backs, 1, `flipped at ${t.toFixed(2)} while not fully black`);
    if (!s.flip) assert.equal(s.rim, 0, `rim before the flip at ${t.toFixed(2)}`);
  }
  // the tint ramp lasts long enough not to pop (>= 0.4 s of real time)
  let a = null, b = null;
  for (let t = 0.6; t <= 4.2; t += 1 / 120) { const k = ascState(t).backs; if (a == null && k > 0) a = t; if (b == null && k >= 1) b = t; }
  assert.ok(b - a >= 0.4, `ramp ${a}..${b}`);
});

test("four hard face cuts in party order, 0.45 s each, then the party cut (no hold on the last face)", () => {
  assert.equal(ascState(7.39).cut, -1);
  assert.deepEqual([7.4, 7.85, 8.3, 8.75].map((t) => ascState(t + 0.01).cut), [0, 1, 2, 3]);
  assert.equal(ascState(9.19).cut, 3);
  assert.equal(ascState(9.19).party, false);
  for (const t of [9.2, 9.6, 9.99, 10.5, 11.1]) { const s = ascState(t); assert.equal(s.cut, -1, `no face at ${t}`); assert.equal(s.party, true, `party cut at ${t}`); }
  assert.equal(ascState(11.3).party, false);
  assert.deepEqual(ascBeats().cutTimes, [7.4, 7.85, 8.3, 8.75]);
  assert.equal(ascBeats().partyCut, 9.2);
  assert.equal(ascBeats().white, 11.2);
  assert.equal(ascBeatAt(8.0), "cuts");
  assert.equal(ascBeatAt(9.5), "party-cut");
  assert.equal(ascBeatAt(10.5), "to-white");
  assert.equal(ascBeatAt(12), "white");
});

test("party cut: silhouettes ON again (black, rim, mirrored), the Crystal full white, no plate; the white then fills from it", () => {
  for (let t = 7.4; t < 9.2; t += 1 / 60) assert.equal(ascState(t).sil, false, `silhouette under a face card at ${t.toFixed(2)}`);
  for (let t = 9.2; t < 11.15; t += 1 / 60) {
    const s = ascState(t);
    assert.equal(s.sil, true, `silhouette off on the party cut at ${t.toFixed(2)}`);
    assert.equal(s.backs, 1); assert.equal(s.flip, true); assert.equal(s.rim, 1); assert.equal(s.glow, 1); assert.equal(s.push, 1);
    assert.equal(s.rays, 0); assert.equal(s.eyes, 0);
  }
  for (let t = 9.2; t < 10.0; t += 1 / 60) { const s = ascState(t); assert.equal(s.plate.alpha, 0); assert.equal(s.fill, 0); }
  // the fill grows monotonically 0 -> 1 over 10.0-11.2; the plate only finishes it (none before its last 20 %)
  let last = -1;
  for (let t = 10.0; t <= 11.2001; t += 1 / 60) { const f = ascState(t).fill; assert.ok(f >= last - 1e-12); last = f; }
  assert.equal(ascState(11.2).fill, 1);
  assert.equal(ascState(11.2).sil, false);
  assert.ok(ascState(10.9).fill > 0.6);
  assert.equal(ascState(10.9).plate.alpha, 0, "a flat fade would lift the whole screen before the disc reaches the corners");
  assert.ok(ascState(11.15).plate.alpha > 0.5);
  assert.equal(ascState(9.5).partyAge.toFixed(2), "0.30");
});

test("eyes: open after the landing, held while the Crystal is only faintly lit, gone by the cuts", () => {
  assert.equal(ascState(4.2).eyes, 0);
  assert.ok(ASC_T.eyesIn[0] >= ASC_T.move[1], "the eyes open after the camera has landed");
  assert.equal(ascState(5.0).eyes, 1);
  assert.equal(ascState(5.7).eyes, 1);
  assert.ok(ascState(5.7).glow <= 0.15, "the white has not spread while the eyes hold");
  assert.ok(ASC_T.glow[0] - ASC_T.eyesIn[1] >= 1.0, "at least 1 s of open eyes before the white spreads");
  assert.equal(ascState(7.2).eyes, 0);
  assert.equal(ascState(4.2).eyeS, -1);
  assert.ok(ascState(9).eyeS <= 1.5, "never reaches drawEyes' recede (1.75 s)");
  assert.equal(ascState(7.4).glow, 1);
});

test("plate: white by 11.2, held, to black 12.8-14.6; the text lines come in one at a time, then BURN away before the end", () => {
  assert.equal(ascState(9.3).plate.alpha, 0);
  assert.deepEqual(ascState(11.2).plate, { alpha: 1, lum: 255 });
  assert.deepEqual(ascState(12.7).plate, { alpha: 1, lum: 255 });
  assert.deepEqual(ascState(14.6).plate, { alpha: 1, lum: 0 });
  assert.equal(ascState(14.7).text, 0);
  assert.deepEqual(ascState(14.7).lines, [0, 0, 0]);
  assert.equal(ascState(14.7).burn, 0);
  assert.equal(ascState(16).lines[0], 1); assert.equal(ascState(16).lines[1], 0);
  assert.equal(ascState(17).text, 1, "line 1 alone holds the text on");
  assert.equal(ascState(17.2).lines[1], 0); assert.equal(ascState(18.4).lines[1], 1);
  assert.ok(ascState(17.8).lines[1] > 0 && ascState(17.8).lines[1] < 1, "a soft fade-in");
  assert.equal(ascState(20.2).lines[2], 0); assert.equal(ascState(21.3).lines[2], 1);
  assert.deepEqual(ascState(25).lines, [1, 1, 1]); assert.equal(ascState(25).burn, 0); assert.equal(ascState(25).text, 1);
  assert.equal(ascState(25.7).burn, 0);
  assert.ok(ascState(26.65).burn > 0.45 && ascState(26.65).burn < 0.55, "linear clock");
  assert.equal(ascState(27.55).burn, 1);
  assert.equal(ascState(27.55).text, 0, "nothing left after the burn");
  assert.equal(ascState(27.9).text, 0);
  assert.equal(ascBeatAt(27.9), "text");
  assert.equal(ascBeatAt(28.0), "end");
  assert.ok(ascBeats().end === ASC_END);
});

test("shake builds 5.0 -> 7.4, none before, small through the cuts + the party cut, decays into the white", () => {
  assert.equal(ascState(4.9).shake, 0);
  assert.ok(ascState(6).shake < ascState(7).shake);
  assert.equal(ascState(8).shake, ascState(9.6).shake);
  assert.ok(ascState(9.6).shake > 0 && ascState(9.6).shake < ascState(7.3).shake);
  assert.ok(ascState(10.6).shake < ascState(9.6).shake && ascState(10.6).shake > 0);
  assert.equal(ascState(11.2).shake, 0);
  assert.equal(ascState(11.3).shake, 0);
  assert.equal(ascBeatAt(5), "eyes");
  assert.equal(ascBeatAt(6.5), "white-spreads");
  assert.equal(ascBeatAt(19), "text");
  assert.equal(ascBeatAt(26.5), "text");
});

import { hideTokenChrome, restoreTokenChrome, TOKEN_CHROME } from "./nidhogg-ascension.js";
test("hiding a faded token's chrome: bars and the rest go invisible, restore asks for a redraw", () => {
  const mk = () => ({ visible: true, destroyed: false });
  const t = { destroyed: false, renderFlags: { got: null, set(f) { this.got = f; } } };
  for (const k of TOKEN_CHROME) t[k] = mk();
  assert.ok(TOKEN_CHROME.includes("bars"));
  assert.equal(hideTokenChrome(t), true);
  for (const k of TOKEN_CHROME) assert.equal(t[k].visible, false, k);
  assert.equal(hideTokenChrome(t), false, "nothing left to hide");
  restoreTokenChrome(t);
  assert.equal(t.renderFlags.got.refreshBars, true);
  assert.doesNotThrow(() => { hideTokenChrome({}); hideTokenChrome(null); restoreTokenChrome(null); });
});

// ── gate 4 (detail) ──────────────────────────────────────────────────────────
import { ascSfx, ASC_LIGHT, SILHOUETTE_FRAG, SIL_BODY_A } from "./nidhogg-ascension.js";
test("the light never resets across the cuts: one halo growth 4.2 -> 11.2, bigger on the party cut than at the end of the spread", () => {
  let last = -1;
  for (let t = 4.2; t <= 11.2001; t += 1 / 120) { const r = ascState(t).haloR; assert.ok(r >= last - 1e-12, `halo shrank at ${t.toFixed(3)}`); last = r; }
  assert.ok(ascState(9.25).haloR >= ascState(7.35).haloR, "the party cut picks the white up where the spread left it");
  assert.ok(ascState(9.25).haloR > ascState(7.399).haloR, "and it has kept growing under the face cuts");
  assert.ok(Math.abs(ascState(7.4).haloR - ascState(7.3999).haloR) < 0.01, "no jump at the first face cut");
  assert.ok(Math.abs(ascState(10.0).haloR - ascState(9.9999).haloR) < 0.01, "no jump where the flood starts");
  assert.equal(+ascState(7.4).haloR.toFixed(3), ASC_LIGHT.haloEnd, "the spread ends where v3 ended it (0.95 H)");
  assert.ok(ascState(5.0).haloR < 0.08, "faint before the spread (the eyes hold)");
});

test("the flood: none before 10.0, monotonic, at the far corner by floodFull of the fill; the rims flare before the white swallows them", () => {
  for (let t = 4; t < 10; t += 1 / 60) assert.equal(ascState(t).flood, 0);
  let last = -1;
  for (let t = 10; t <= 11.2001; t += 1 / 60) { const f = ascState(t).flood; assert.ok(f >= last - 1e-12); last = f; }
  assert.equal(ascState(11.0).flood, 1, "the screen is white behind the heroes before the plate");
  assert.ok(ascState(10.6).flood > 0.3 && ascState(10.6).flood < 1);
  assert.ok(ASC_LIGHT.rimFlare[0] < ASC_LIGHT.heroWhite[0] && ASC_LIGHT.rimFlare[1] <= ASC_LIGHT.heroWhite[1], "flare first, swallow after");
  assert.equal(ascState(11.15).heroWhite, 1, "every hero white before the plate is full");
  assert.equal(ascState(10.2).heroWhite, 0);
  assert.equal(ascState(9.6).rimFlare, 0, "no flare on the party cut's hold");
});

test("cracks: more crack sets as the white spreads, none extra before it, capped", () => {
  assert.equal(ascState(5.0).cracks, 0);
  assert.ok(ascState(6.6).cracks > 0 && ascState(6.6).cracks < ascState(7.3).cracks);
  assert.equal(ascState(9.6).cracks, ASC_LIGHT.crackMax);
  assert.ok(ASC_LIGHT.crackMax <= 4);
});

test("sound: the roar ONLY (Monster5 + Growl at 0.85), 0.15 s into the full white; no laugh, no cut hits, no swell", () => {
  const c = ascSfx();
  assert.deepEqual(c.map((q) => q.file).sort(), ["Soundboard/Growl.ogg", "Soundboard/Monster5.ogg"]);
  for (const q of c) { assert.equal(q.rate, 0.85); assert.equal(+q.beat.toFixed(3), +(ASC_T.white[0] + 0.15).toFixed(3)); assert.ok(q.vol > 0 && q.vol <= 1); }
  assert.ok(c.find((q) => /Monster5/.test(q.file)).vol > c.find((q) => /Growl/.test(q.file)).vol, "the growl under the roar");
  assert.ok(!c.some((q) => /Devil|Magic4|Starlight|Saint4|Close1/.test(q.file)));
  assert.equal(ascBeats().roar, +(ASC_T.white[0] + 0.15).toFixed(3));
  assert.equal(ascBeats().white, ASC_T.toWhite[1]);
  const src = readFileSync(new URL("./nidhogg-ascension-show.js", import.meta.url), "utf8");
  assert.ok(!/Devil|Magic4|Starlight|Saint4|createOscillator/.test(src), "the show plays nothing else");
});

test("silhouette shader: body-only rim (the painted ground shadow is never rimmed), white swallow, highp inputSize kept", () => {
  assert.ok(/uniform highp vec4 inputSize;/.test(SILHOUETTE_FRAG), "highp inputSize (a mediump one failed the LINK in v2)");
  assert.ok(/uniform float uWhite;/.test(SILHOUETTE_FRAG) && /uniform float uRimW;/.test(SILHOUETTE_FRAG));
  assert.ok(SIL_BODY_A[0] > 0.37 && SIL_BODY_A[1] <= 0.8, "the shadow's alpha (~0.24-0.37) sits below the body threshold");
  // a CPU model of the rim term: a shadow pixel (a 0.3) beside nothing gets no rim; a body pixel beside the shadow does
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const B = (x) => ss(SIL_BODY_A[0], SIL_BODY_A[1], x), rim = (a, nb) => Math.min(1, Math.max(0, B(a) - Math.min(...nb.map(B))) * 0.45) * B(a);
  assert.equal(rim(0.3, [0, 0, 0.3, 0.3]), 0, "shadow edge: no rim");
  assert.ok(rim(1, [0.3, 1, 1, 1]) > 0.4, "body over the shadow: rimmed");
});
import { readFileSync } from "node:fs";

test("the black hold ends only on another scene's canvasReady", () => {
  assert.equal(ascHoldReleases("A", "A"), false);
  assert.equal(ascHoldReleases("A", null), false);
  assert.equal(ascHoldReleases("A", "B"), true);
  assert.equal(ascHoldReleases(null, "B"), true);
});
