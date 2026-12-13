// Particle flame: an on-demand module Worker that bakes a fragment's idle loop off the main thread (P3 of
// tools/handoffs/particle-flame-port-plan.md). NOT the crystal's lane-0 Worker: that one paints the crystal at 60 Hz.
//
//   const w = new Worker(new URL("./flame-bake-worker.js", import.meta.url), { type: "module" });
//   w.postMessage({ id, sil: { x, y, w, h, mask: Uint8Array }, opts: { seed, strength, hz, loop, ring? } });
//   w.onmessage = ({ data }) => data.error ? fail(data.error) : use(data.slots, data.frame, data.stats);   // terminate when idle
//
// sil = the PLACED silhouette (feet at the origin), as FragmentFire.assemble builds it (placeSil(a.sil, -round(w/2), -h));
// only x, y, w, h and mask are sent (makeSil's functions do not cross a postMessage). Reply: { id, slots: [{ color, light, fcolor, flight }]
// (RLE, soul-fx-runtime's rlePack format), frame: { w, h, ox, oy }, stats }; the slot buffers are transferred.
// opts.ring (2026-12-12, the Oath show's hero loops): the foot ring is merged here too (bake-ring.js, the runtime's
// pfRingPump steps), so the reply is the finished loop; stats.ringMs / stats.ringPx. Without it: exactly as before.
// Runs in a browser module Worker (self) and in a Node worker_threads Worker (parentPort), for the unit test.
import { bakeFragmentLoop } from "./bake.js";

async function handle(msg) {
  const { id, sil, opts } = msg ?? {};
  try {
    // (2026-12-13) the round-banner scroll: { kind: "scroll-flame" | "scroll-sheet", ... } (battle-director/scroll-banner-bake.js)
    if (msg?.kind === "scroll-flame" || msg?.kind === "scroll-sheet") return (await import("../../battle-director/scroll-banner-bake.js")).scrollBannerWork(msg);
    if (!sil?.mask || !(sil.w > 0) || !(sil.h > 0)) throw new Error("flame-bake-worker: sil { x, y, w, h, mask } required");
    const mask = sil.mask instanceof Uint8Array ? sil.mask : new Uint8Array(sil.mask);
    const { ring, ...bakeOpts } = opts ?? {};
    const S = { x: sil.x ?? 0, y: sil.y ?? 0, w: sil.w, h: sil.h, mask };
    const r = bakeFragmentLoop(S, { ...bakeOpts, onFrame: undefined, pack: true });
    if (ring) {
      const a = globalThis.performance?.now?.() ?? Date.now();
      const { ringSlots } = await import("./bake-ring.js");
      r.stats.ringPx = ringSlots(S, r);
      r.stats.ringMs = (globalThis.performance?.now?.() ?? Date.now()) - a;
    }
    const transfer = [];
    for (const s of r.slots) { transfer.push(s.color.buffer, s.light.buffer); if (s.fcolor) transfer.push(s.fcolor.buffer, s.flight.buffer); }
    return { reply: { id, slots: r.slots, frame: r.frame, N: r.N, hz: r.hz, loop: r.loop, stats: r.stats, ring: !!ring }, transfer };
  } catch (e) {
    return { reply: { id, error: String(e?.message ?? e) }, transfer: [] };
  }
}

if (typeof globalThis.WorkerGlobalScope !== "undefined" && typeof self !== "undefined") {
  self.onmessage = (ev) => { handle(ev.data).then(({ reply, transfer }) => self.postMessage(reply, transfer)); };
} else if (typeof process !== "undefined" && process.versions?.node) {
  const { parentPort } = await import("node:worker_threads");
  if (parentPort) parentPort.on("message", (m) => { handle(m).then(({ reply, transfer }) => parentPort.postMessage(reply, transfer)); });
}
