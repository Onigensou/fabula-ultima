// The Soul Fragment's foot ring, merged into a baked particle loop in ONE pure pass (2026-12-12, oath-particle-flame).
//
// The same steps as soul-fx-runtime.js FragmentFire.pfRingPump (the fragments on the field), slot by slot: the current
// flame's own FRONT draw (makeSoulFlame(sil, { gpuGlow: true }), seed 4, at slot / hz) merged low on the body by
// bake.js ringIntoFront. The runtime does it on the main thread a few slots a frame; the Oath show's hero loops ask the
// bake Worker to do it there (flame-bake-worker.js opts.ring), so the show's main thread does none of it.
// Pure: no DOM, no Foundry (Worker and Node). Loaded only by a bake that asks for the ring.
import { makeSil, makeSoulFlame } from "../../conflict-event/soul-fx/soul-fx-lib.js";
import { createFrame, clearFrame, painterFor } from "../../battle-director/pixel-entrance/pixelfx/core/index.js";
import { ringIntoFront, rlePack, rleUnpack } from "./bake.js";

/**
 * sil: the PLACED silhouette { x, y, w, h, mask } (feet at the origin, as the bake got it); r: a PACKED
 * bakeFragmentLoop result. Each slot's front colour (fcolor) gets the ring, in place. Returns the ring px added.
 * Throws when the bake's frame is not the current flame's extent round this silhouette (the runtime's pfInstall check).
 */
export function ringSlots(sil, r) {
  const S = makeSil({ x: sil.x, y: sil.y, w: sil.w, h: sil.h, mask: sil.mask });
  const flame = makeSoulFlame(S, { gpuGlow: true });
  const e = flame.extent, f = r.frame;
  if (e.x1 - e.x0 !== f.w || e.y1 - e.y0 !== f.h || S.x + e.x0 !== f.ox || S.y + e.y0 !== f.oy) throw new Error("ring: the bake frame does not match the flame's frame");
  const scratch = createFrame(f.w, f.h, f.ox, f.oy), tmp = new Uint32Array(f.w * f.h), zero = () => 0;
  let n = 0;
  for (let i = 0; i < r.slots.length; i++) {
    const sl = r.slots[i];
    clearFrame(scratch);
    flame.draw(painterFor(scratch), i / r.hz, zero, 1, 0, 1);
    if (sl.fcolor) rleUnpack(sl.fcolor, tmp); else tmp.fill(0);
    n += ringIntoFront(S, f, scratch.color, tmp);
    sl.fcolor = rlePack(tmp);
    if (!sl.flight) sl.flight = rlePack(new Uint32Array(f.w * f.h));
  }
  return n;
}
