// Fresh-frame gate for CrystalHost: after a hidden spell the buffers hold a stale picture (the whole idle crystal),
// so the root stays hidden until a frame ASKED AFTER it became visible arrives (or a short cap runs out).
// Pure state, no PIXI: tools/handoffs/crystal-first-transition-flash-diag.md.
export const FRESH_CAP_FRAMES = 6, FRESH_CAP_MS = 100;
export const makeFreshGate = () => ({ stale: false, waitSeq: 0, gotSeq: 0, waitN: 0, waitT: 0 });
/** The host is not drawn this display frame (hidden / out of play); `painted` = buffers hold a picture. */
export function gateHidden(g, painted) { if (painted) g.stale = true; }
/** Drawn this display frame: opens the wait if a hidden spell came before. seq = the host's last asked seq. */
export function gateVisible(g, seq, now) {
  if (!g.stale) return;
  g.stale = false; g.waitSeq = seq + 1; g.waitN = 0; g.waitT = now;
}
/** A frame arrived. */
export function gateFrame(g, seq) { if (seq > g.gotSeq) g.gotSeq = seq; }
/** May the buffers be shown now? (counts one display frame while waiting) */
export function gateOpen(g, now) {
  if (g.gotSeq >= g.waitSeq) return true;
  g.waitN++;
  return g.waitN > FRESH_CAP_FRAMES || now - g.waitT >= FRESH_CAP_MS;
}
