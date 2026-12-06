import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { installBoards, boardParams } from "../boards.mjs";

test("boards source is self-contained and installs the documented API on a stub SC", () => {
  const install = vm.runInNewContext("(" + boardParams().boardsSrc + ")");
  const board = install({});
  for (const k of ["atR1", "battle", "noCrystalBattle", "noxBoard", "armyCast", "crystalAt", "crystalBroken", "heldWipe", "armEnd", "holdCutin", "releaseCutin", "f5At", "nox", "end"])
    assert.equal(typeof board[k], "function", k);
  assert.equal(typeof installBoards, "function");
});
test("releaseCutin without a hold is a no-op", () => {
  const board = vm.runInNewContext("(" + boardParams().boardsSrc + ")")({});
  assert.equal(JSON.stringify(board.releaseCutin()), JSON.stringify({ held: 0 }));
});
test("crystalAt / crystalBroken delegate to SC.core", () => {
  const calls = [];
  const board = vm.runInNewContext("(" + boardParams().boardsSrc + ")")({ core: (x) => { calls.push(x); return x; } });
  board.crystalAt(40); board.crystalBroken();
  assert.equal(JSON.stringify(calls), JSON.stringify([40, { hp: 0 }]));
});
