/**
 * Tamer — the Creature Box (house rule 2026-12-18, mockup r3 approved 12-19: https://claude.ai/artifact/Gn8jX4uHcsN1VpD81xJA82).
 * Storage for creatures the Tamer keeps but doesn't take along. Box creatures count for NOTHING in play (All-Out Attack,
 * Interceptor, Unleash, Creature Attack only read the Seal = tamerStock.creatures). Moving between the Seal and the Box only
 * while resting at camp (boxOpen); renaming, releasing and fusing (fusion is at rest anyway) work from the Box too.
 * Pure helpers (no Foundry): the store (tamer-store.js) runs them on the GM.
 *
 * tamerStock.box = { boxes: [{ name, wall, slots: [creature | null] × BOX_SLOTS }] }   (missing → defaultBox(), written on first move)
 * A location: { z: "seal", key? } (key = swap with that Seal creature; no key = into the Seal) | { z: "box", b, i }
 */
import * as R from "./tamer-rules.js";

export const BOX_SLOTS = 30;
export const BOX_COUNT = 8;
/** box wallpapers: [name, accent] (the dark field takes the accent as its glow) */
export const WALLS = Object.freeze([["Hollow Grove", "#3f8f6a"], ["Ember Den", "#b5583c"], ["Night Pond", "#4a5aa8"], ["Stone Hall", "#7a6a55"]]);

export function defaultBox() {
  return { boxes: Array.from({ length: BOX_COUNT }, (_, b) => ({ name: b < WALLS.length ? WALLS[b][0] : `Box ${b + 1}`, wall: b % WALLS.length, slots: Array(BOX_SLOTS).fill(null) })) };
}
export function normBox(raw) {
  const d = defaultBox();
  if (!raw || !Array.isArray(raw.boxes)) return d;
  return { boxes: d.boxes.map((def, b) => { const x = raw.boxes[b] ?? {}; const s = Array.isArray(x.slots) ? x.slots : [];
    return { name: String(x.name ?? def.name).slice(0, 24) || def.name, wall: Number.isInteger(x.wall) ? x.wall % WALLS.length : def.wall,
      slots: Array.from({ length: BOX_SLOTS }, (_, i) => (s[i] && s[i].key ? s[i] : null)) }; }) };
}
export const boxCount = (box, b) => (box?.boxes?.[b]?.slots ?? []).filter(Boolean).length;
export const allBoxed = (box) => (box?.boxes ?? []).flatMap((x) => x.slots.filter(Boolean));

/** where a creature is: { z: "seal", idx } | { z: "box", b, i } | null */
export function locate(st, key) {
  const idx = (st.creatures ?? []).findIndex((c) => c.key === key);
  if (idx >= 0) return { z: "seal", idx };
  const box = st.box ?? defaultBox();
  for (let b = 0; b < box.boxes.length; b++) { const i = box.boxes[b].slots.findIndex((c) => c?.key === key); if (i >= 0) return { z: "box", b, i }; }
  return null;
}
export const creatureAt = (st, key) => { const L = locate(st, key); return !L ? null : L.z === "seal" ? st.creatures[L.idx] : st.box.boxes[L.b].slots[L.i]; };
/** the first free Box slot, starting at box `from` */
export function firstFree(box, from = 0) {
  const n = box.boxes.length;
  for (let k = 0; k < n; k++) { const b = (from + k) % n; const i = box.boxes[b].slots.indexOf(null); if (i >= 0) return { b, i }; }
  return null;
}
const clone = (st) => ({ ...st, creatures: [...(st.creatures ?? [])], box: { boxes: normBox(st.box).boxes.map((x) => ({ ...x, slots: [...x.slots] })) } });
/** a creature going into the Box loses its scene marks and stops lending / guarding */
const stored = (c) => ({ ...c, spent: null });
const leaveSeal = (st, key) => { if (st.lend?.key === key) st.lend = null; if (st.guard === key) st.guard = null; };

/**
 * Move a creature: Seal ↔ Box, Box ↔ Box (swap when the spot is taken). Returns { state } or { error }.
 *   from: { z: "seal", key } | { z: "box", b, i }      to: { z: "seal", key? } | { z: "box", b, i }
 */
export function move(st0, from, to, cap) {
  const st = clone(st0), box = st.box;
  const a = from?.z === "seal" ? st.creatures.find((c) => c.key === from.key) : box.boxes[from?.b]?.slots?.[from?.i];
  if (!a) return { error: "no-creature" };
  if (to?.z === "box") {
    const slot = box.boxes[to.b]?.slots; if (!slot || !(to.i >= 0 && to.i < BOX_SLOTS)) return { error: "bad-spot" };
    const b = slot[to.i];
    if (from.z === "box") { if (from.b === to.b && from.i === to.i) return { error: "same" }; box.boxes[from.b].slots[from.i] = b; slot[to.i] = a; return { state: st }; }
    // Seal → Box: a swap brings the boxed creature into the Seal in a's place (it must fit)
    if (b && !R.roomFor(st.creatures, b, cap, [a.key])) return { error: "full" };
    const idx = st.creatures.findIndex((c) => c.key === a.key);
    if (b) st.creatures.splice(idx, 1, { ...b, spent: null }); else st.creatures.splice(idx, 1);
    leaveSeal(st, a.key); slot[to.i] = stored(a);
    return { state: st };
  }
  if (to?.z === "seal") {
    if (from.z === "seal") return { error: "same" };
    const other = to.key ? st.creatures.find((c) => c.key === to.key) : null;
    if (to.key && !other) return { error: "no-creature" };
    if (!R.roomFor(st.creatures, a, cap, other ? [other.key] : [])) return { error: "full" };
    if (other) { const idx = st.creatures.indexOf(other); st.creatures.splice(idx, 1, { ...a, spent: null }); leaveSeal(st, other.key); box.boxes[from.b].slots[from.i] = stored(other); }
    else { st.creatures.push({ ...a, spent: null }); box.boxes[from.b].slots[from.i] = null; }
    return { state: st };
  }
  return { error: "bad-spot" };
}
/** put Seal creatures into the first free Box slots (recruit with a full Seal: "Send to Box") */
export function sendToBox(st0, keys = [], from = 0) {
  const st = clone(st0);
  for (const k of keys) {
    const idx = st.creatures.findIndex((c) => c.key === k); if (idx < 0) continue;
    const spot = firstFree(st.box, from); if (!spot) return { error: "box-full" };
    st.box.boxes[spot.b].slots[spot.i] = stored(st.creatures[idx]); st.creatures.splice(idx, 1); leaveSeal(st, k);
  }
  return { state: st };
}
/** take a creature out of wherever it is (release / fusion parent) */
export function remove(st0, key) {
  const st = clone(st0), L = locate(st, key);
  if (!L) return { error: "no-creature" };
  if (L.z === "seal") { st.creatures.splice(L.idx, 1); leaveSeal(st, key); } else st.box.boxes[L.b].slots[L.i] = null;
  return { state: st, at: L };
}
/** replace a creature wherever it is (rename) */
export function patch(st0, key, fn) {
  const st = clone(st0), L = locate(st, key);
  if (!L) return { error: "no-creature" };
  if (L.z === "seal") st.creatures[L.idx] = fn(st.creatures[L.idx]); else st.box.boxes[L.b].slots[L.i] = fn(st.box.boxes[L.b].slots[L.i]);
  return { state: st };
}
/**
 * Hybridization with Box creatures (fusion is at rest): both parents leave, the result takes parent a's place.
 * If a sat in the Seal the result must fit there (an elite result takes 2 slots).
 */
export function fusePlace(st0, aKey, bKey, result, cap) {
  const La = locate(st0, aKey);
  if (!La || !locate(st0, bKey)) return { error: "no-creature" };
  let st = remove(st0, aKey).state; st = remove(st, bKey).state;
  if (La.z === "seal") {
    if (!R.roomFor(st.creatures, result, cap)) return { error: "full" };
    st.creatures.splice(Math.min(La.idx, st.creatures.length), 0, result);
  } else st.box.boxes[La.b].slots[La.i] = stored(result);
  return { state: st };
}
export function renameBox(st0, b, name) {
  const st = clone(st0), nm = String(name ?? "").trim().slice(0, 24);
  if (!nm || !st.box.boxes[b]) return { error: "bad-name" };
  st.box.boxes[b].name = nm; return { state: st };
}
