"use strict";
// Tailor: the game-only source transform of the approved moves/tailor/tailor.js (the file itself stays byte for byte the
// mockup's, class-design/tailor/anim/tailor.js). Every edit must match exactly the count given, else the build stops (tailor.js
// changed: recheck the edit). The game side of each hook lives in moves/tailor/game.js (tlg*).
//  1. `TL` (the Tailor) is the game runtime's own timeline handle (game/runtime.js `const TL = oni.timeline(…)`): renamed tlTL.
//  2. tlModel / tlFoe pick from the page's named actors; the game picks from the plan's lists (game.js tlgModel / tlgFoe:
//     the Model, else the caster itself; the foes).
//  3. Dance of the Marionette:
//     - the spot is between the page's Zarg and Keren; the game: the puppet token's feet, else the plan's spot, else in front of
//       the Tailor (tlgSpot). The puppet's height: the puppet token's, else 0.95 x the Tailor's (tlgPupH).
//     - the puppet still is the summoned Marionette's own art: the plan's img URL, else a still of the puppet token's board art
//       (tlgPuppetArt: its current frame, image or video, mirrored like the token), else the RO still on Forge. A URL loads
//       crossOrigin so the board canvas stays clean.
//     - the puppet's state object C.P is changed by tweens and read by a long-lived particle: the game runs the beats as a dry
//       run first, so at playback it would read the END state. tlgObj records its creation values at their virtual ms (as the
//       Hunter's hnObj does); the tweens replay on their own. strFade joins the creation values (the page reads it as ?? 1).
//     - `C.done = true` (the page's "puppet gone") would be set before playback starts and hide the puppet for the whole take:
//       the game ends the puppet particle's life at that ms instead (tlgDone; its 99999 ms life would hold the take 4 s open),
//       and shows the real Marionette token there when one was passed in (hidden for the take until then).
const EDITS = [
  [/const TL = \(\) => WA\(\);/g, () => "const tlTL = () => WA();", 1],
  [/\bTL\(\)/g, () => "tlTL()", 14],
  [/: moveTarget\(0\)\) \|\| ACT\.zarg;/g, () => ": tlgModel()) || ACT.zarg;", 1],
  [/: moveTarget\(i\)\) \|\| ORC;/g, () => ": tlgFoe(i)) || ORC;", 1],
  [/im = new Image\(\); im\.src = M\.sprites\.tailor_puppet;/g, () => "im = TF_PAGE ? null : tlgPuppetArt(); if (!im) { im = new Image(); if (!TF_PAGE) im.crossOrigin = \"anonymous\"; im.src = M.sprites.tailor_puppet; }", 1],
  [/const tlSpot = \(\) => \{ /g, () => "const tlSpot = () => { if (!TF_PAGE) return tlgSpot(); ", 1],
  [/C\.P = (\{ al: 0, rot: -70, kx: 1, ky: 1, lift: 0, str: 0) \};/g, (m0, lit) => "C.P = tlgObj(" + lit + ", strFade: 1 });", 1],
  [/const H = hgt\(ACT\.zarg\) \* \.95;/g, () => "const H = TF_PAGE ? hgt(ACT.zarg) * .95 : tlgPupH();", 1],
  [/addP\("hit", \{ x: S\.x, y: S\.y, life: 99999, /g, () => "tlgPup(C, \"hit\", { x: S.x, y: S.y, life: 99999, ", 1],
  [/C\.done = true; \} \},/g, () => "tlgDone(C); } },", 1],
];
function tailorGameText(text) { let out = text;
  for (const [re, fn, want] of EDITS) { let n = 0; out = out.replace(re, (...a) => { n++; return fn(...a); });
    if (n !== want) throw new Error("tailor-xform: " + re + " matched " + n + " times, expected " + want + " (tailor.js changed: recheck the edit)"); }
  return out; }
module.exports = { tailorGameText, EDITS };
