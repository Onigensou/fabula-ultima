"use strict";
// Hunter: the game-only source transform of the approved moves/dl/hunter.js (the file itself stays byte for byte the mockup's).
// The game plays a move as a dry run + a recording (game/runtime.js). Its particles read plain closure objects (a trap device
// `m`, a net `n`, a jack `j`, …) and stop drawing once `X.dead = true`; the dry run sets those flags long before playback, so on
// the live board every device / net / jaws / pane was dead on its first frame. Each direct flag write becomes
// hnStep(obj, key, value) (moves/dl/hunter-game.js): recorded at its virtual ms and replayed by the timeline like an actor's
// direct state change. The tweens replay on their own, but before a tween starts the object would show the dry run end state
// (a net faded to 0, a pane folded away): hnObj records each state object's creation values at its creation ms.
const EDITS = [
  // the state objects the particles read start each play from their creation values (not the dry run end state): hnObj records them
  [/\b(n|j|s|st|g|C\.ret) = (\{ [^{}]*\})/g, (m0, o, lit) => o + " = hnObj(" + lit + ")", 10],
  [/\b(m|n|j|s|st|g|C\.ret)\.dead = true\b/g, (m0, o) => "hnStep(" + o + ", \"dead\", true)", 10],
  [/\bm\.open = ([01])\b/g, (m0, v) => "hnStep(m, \"open\", " + v + ")", 2],
  [/\bm\.lamp = (\.4|1\.4);/g, (m0, v) => "hnStep(m, \"lamp\", " + v + ");", 2],
];
function hunterGameText(text) { let out = text;
  for (const [re, fn, want] of EDITS) { let n = 0; out = out.replace(re, (...a) => { n++; return fn(...a); });
    if (n !== want) throw new Error("dl-hunter-xform: " + re + " matched " + n + " times, expected " + want + " (hunter.js changed: recheck the closure flags)"); }
  return out; }
module.exports = { hunterGameText };
