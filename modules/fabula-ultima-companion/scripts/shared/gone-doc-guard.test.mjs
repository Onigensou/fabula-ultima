// node --test scripts/shared/gone-doc-guard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isGoneTokenActor, isGoneEmbedded, presentOnly } from "./gone-doc-guard.js";

const coll = (ids) => ({ has: (id) => ids.includes(id) });
const scene = (tokenIds) => ({ tokens: coll(tokenIds) });
const tokenActor = (tokenId, sc, effectIds = []) => {
  const a = { documentName: "Actor", isToken: true, token: { id: tokenId, parent: sc }, name: "Missile Fist" };
  a.getEmbeddedCollection = (n) => (n === "ActiveEffect" ? coll(effectIds) : null);
  return a;
};

test("token actor: gone only when its token left the scene", () => {
  assert.equal(isGoneTokenActor(tokenActor("t1", scene(["t1"]))), false);
  assert.equal(isGoneTokenActor(tokenActor("t1", scene(["t2"]))), true);
  assert.equal(isGoneTokenActor({ documentName: "Actor", isToken: false }), false);   // world actor
  assert.equal(isGoneTokenActor({ documentName: "Actor", isToken: true, token: { id: "t1", parent: null } }), false); // can't tell
  assert.equal(isGoneTokenActor(null), false);
});

test("embedded doc: gone when missing from its parent, or its token actor is gone", () => {
  const sc = scene(["t1"]);
  const live = tokenActor("t1", sc, ["e1"]);
  assert.equal(isGoneEmbedded({ id: "e1", documentName: "ActiveEffect", parent: live }), false);
  assert.equal(isGoneEmbedded({ id: "e9", documentName: "ActiveEffect", parent: live }), true);
  const dead = tokenActor("t1", scene([]), ["e1"]);
  assert.equal(isGoneEmbedded({ id: "e1", documentName: "ActiveEffect", parent: dead }), true);
  assert.equal(isGoneEmbedded({ id: null, documentName: "ActiveEffect", parent: live }), false);   // unsaved
  assert.equal(isGoneEmbedded({ id: "x", documentName: "Item", parent: null }), false);            // world doc
  assert.equal(isGoneEmbedded({ id: "t1", documentName: "Token", parent: { getEmbeddedCollection: () => coll([]) } }), true);
});

test("batched ids: keeps the present ones only", () => {
  const parent = { getEmbeddedCollection: () => coll(["a", "b"]) };
  assert.deepEqual(presentOnly(parent, "ActiveEffect", ["a", "z", "b"], (x) => x), { keep: ["a", "b"], gone: ["z"] });
  assert.deepEqual(presentOnly(parent, "ActiveEffect", [{ _id: "z" }], (u) => u._id), { keep: [], gone: [{ _id: "z" }] });
  assert.deepEqual(presentOnly({}, "ActiveEffect", ["z"], (x) => x), { keep: ["z"], gone: [] });             // unknown collection: untouched
});
