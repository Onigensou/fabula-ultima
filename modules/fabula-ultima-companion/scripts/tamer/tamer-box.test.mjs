/**
 * Tamer Creature Box (tamer-box.js). Run: node tamer-box.test.mjs
 */
import * as BX from "./tamer-box.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};
const C = (key, rank = "soldier") => ({ key, name: key.toUpperCase(), rank, spent: null });
const st0 = () => { const box = BX.defaultBox(); box.boxes[0].slots[0] = C("b1"); box.boxes[0].slots[3] = C("b2"); box.boxes[1].slots[0] = C("el", "elite");
  return { creatures: [C("s1"), { ...C("s2"), spent: "combat:x" }], lend: { key: "s2" }, guard: "s2", box }; };
const keys = (st) => st.creatures.map((c) => c.key);

eq("default: 8 boxes of 30", [BX.defaultBox().boxes.length, BX.defaultBox().boxes[0].slots.length], [8, 30]);
eq("norm keeps names, pads", BX.normBox({ boxes: [{ name: "Pals", slots: [C("x")] }] }).boxes[0].slots.length, 30);
eq("norm bad → default", BX.normBox(null).boxes[2].name, "Night Pond");
eq("locate seal", BX.locate(st0(), "s2"), { z: "seal", idx: 1 });
eq("locate box", BX.locate(st0(), "b2"), { z: "box", b: 0, i: 3 });

// Seal → empty Box slot: leaves the Seal, loses spent + lend + guard
let r = BX.move(st0(), { z: "seal", key: "s2" }, { z: "box", b: 0, i: 1 }, 2);
eq("seal→box seal", keys(r.state), ["s1"]);
eq("seal→box stored, unspent", r.state.box.boxes[0].slots[1], { ...C("s2"), spent: null });
eq("seal→box drops lend/guard", [r.state.lend, r.state.guard], [null, null]);
// Box → Seal with room
r = BX.move(st0(), { z: "box", b: 0, i: 0 }, { z: "seal" }, 3);
eq("box→seal room", keys(r.state), ["s1", "s2", "b1"]);
eq("box→seal slot empty", r.state.box.boxes[0].slots[0], null);
// Box → Seal without room
eq("box→seal full", BX.move(st0(), { z: "box", b: 0, i: 0 }, { z: "seal" }, 2).error, "full");
// Box → onto a Seal creature: swap in place
r = BX.move(st0(), { z: "box", b: 0, i: 0 }, { z: "seal", key: "s1" }, 2);
eq("swap seal order", keys(r.state), ["b1", "s2"]);
eq("swap boxed", r.state.box.boxes[0].slots[0].key, "s1");
// Seal onto an occupied Box slot: swap
r = BX.move(st0(), { z: "seal", key: "s1" }, { z: "box", b: 0, i: 3 }, 2);
eq("seal onto box creature", [keys(r.state), r.state.box.boxes[0].slots[3].key], [["b2", "s2"], "s1"]);
// an elite (2 slots) can't swap into a full Seal for a 1-slot creature
eq("elite swap blocked", BX.move(st0(), { z: "box", b: 1, i: 0 }, { z: "seal", key: "s1" }, 2).error, "full");
eq("elite swap fits cap 3", keys(BX.move(st0(), { z: "box", b: 1, i: 0 }, { z: "seal", key: "s1" }, 3).state), ["el", "s2"]);
// Box ↔ Box
r = BX.move(st0(), { z: "box", b: 0, i: 0 }, { z: "box", b: 1, i: 0 }, 2);
eq("box swap", [r.state.box.boxes[0].slots[0].key, r.state.box.boxes[1].slots[0].key], ["el", "b1"]);
eq("same spot", BX.move(st0(), { z: "box", b: 0, i: 0 }, { z: "box", b: 0, i: 0 }, 2).error, "same");
// the input state is untouched
const s = st0(); BX.move(s, { z: "seal", key: "s1" }, { z: "box", b: 0, i: 1 }, 2); eq("pure", keys(s), ["s1", "s2"]);

// send to box (recruit: Send to Box)
r = BX.sendToBox(st0(), ["s1"]);
eq("send: first free slot", [keys(r.state), r.state.box.boxes[0].slots[1].key], [["s2"], "s1"]);
// remove / patch anywhere
eq("remove box", BX.remove(st0(), "b2").state.box.boxes[0].slots[3], null);
eq("remove seal", keys(BX.remove(st0(), "s1").state), ["s2"]);
eq("patch box", BX.patch(st0(), "b1", (c) => ({ ...c, name: "Pip" })).state.box.boxes[0].slots[0].name, "Pip");
eq("remove missing", BX.remove(st0(), "zz").error, "no-creature");
// fusion with a Box parent: the result takes a's place
r = BX.fusePlace(st0(), "b1", "s1", C("fz"), 2);
eq("fuse a in box", [keys(r.state), r.state.box.boxes[0].slots[0].key], [["s2"], "fz"]);
r = BX.fusePlace(st0(), "s1", "b2", C("fz"), 2);
eq("fuse a in seal", [keys(r.state), r.state.box.boxes[0].slots[3]], [["fz", "s2"], null]);
eq("fuse elite into full seal", BX.fusePlace(st0(), "s1", "b2", C("fz", "elite"), 2).error, "full");
eq("rename box", BX.renameBox(st0(), 2, " Pals ").state.box.boxes[2].name, "Pals");

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
