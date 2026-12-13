// servant-look-state.js: LEAF (zero imports). Per-client registry + pure rules for the
// "servant look" (heroes keep the soul-fragment look after Nidhogg's Oath).
// Design: tools/handoffs/ascension-hero-look-design.md §1/§2. The owner module
// (sealing-crystal/servant-look.js) writes the registry; restore sites only CONSULT it.
// Nothing here draws, writes a document, or touches PIXI.

const _looks = new Map();    // tokenId -> frozen { tint, alpha, matrix20, k }
const _standIn = new Map();  // tokenId -> expiry (ms, injected clock)
const FILTER_ID = "fud-servant-look";
const EPS = 0.01;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const idOf = (t) => (t && typeof t === "object" ? (t.id ?? t.document?.id ?? null) : t ?? null);

/** "#rrggbb" | "rrggbb" | number -> 0xRRGGBB. */
export function tintToInt(t) {
  if (typeof t === "number") return t & 0xFFFFFF;
  const n = parseInt(String(t ?? "ffffff").replace("#", ""), 16);
  return Number.isFinite(n) ? n & 0xFFFFFF : 0xFFFFFF;
}
export const intToRgb = (n) => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
export const rgbToInt = (c) => {
  const f = (v) => Math.round(clamp01(v) * 255);
  return (f(c[0]) << 16) | (f(c[1]) << 8) | f(c[2]);
};

/* ── Registry ───────────────────────────────────────────────────────────── */

/** look = { tint (hex string|number), alpha (mesh alpha multiplier at k=1), matrix20 (ColorMatrix lift), k (0..1 ramp, default 1) }. */
export function setLook(tokenId, look) {
  if (tokenId == null || !look) return;
  _looks.set(String(tokenId), Object.freeze({
    tint: tintToInt(look.tint),
    alpha: Number.isFinite(Number(look.alpha)) ? Number(look.alpha) : 1,
    matrix20: Array.isArray(look.matrix20) ? look.matrix20.slice(0, 20) : null,
    k: clamp01(Number.isFinite(Number(look.k)) ? Number(look.k) : 1),
  }));
}
export function clearLook(tokenId) { const id = String(tokenId); _looks.delete(id); _standIn.delete(id); }
export function clearAllLooks() { _looks.clear(); _standIn.clear(); }
/** -> { tint:int, alpha, matrix20, k } or null. */
export function lookOf(tokenId) { return _looks.get(String(idOf(tokenId))) ?? null; }

/* ── Colour (pure) ──────────────────────────────────────────────────────── */

/** The look tint at ramp k as rgb floats (white at k=0). */
export function lookTintAt(look, k = look?.k ?? 1) {
  const t = intToRgb(look.tint), q = clamp01(k);
  return [lerp(1, t[0], q), lerp(1, t[1], q), lerp(1, t[2], q)];
}
/** token-tint's base: the doc tint (rgb floats) times the look tint at k. No look: the doc tint, unchanged. */
export function baseTintFor(token, docTint) {
  const look = lookOf(token);
  if (!look || look.k <= 0) return docTint;
  const m = lookTintAt(look);
  return [docTint[0] * m[0], docTint[1] * m[1], docTint[2] * m[2]];
}
/** The int the mesh should carry for this doc tint (int) at ramp k. */
export function wantedTint(look, docTintInt, k = look?.k ?? 1) {
  const d = intToRgb(docTintInt), m = lookTintAt(look, k);
  return rgbToInt([d[0] * m[0], d[1] * m[1], d[2] * m[2]]);
}
/** Tint and lift folded into ONE 4x5 matrix (20 numbers): row i = g_i*t_i at col i, offset o_i. Exact: tint-then-lift is linear. */
export function svgMatrixFor(tint, matrix20) {
  const t = intToRgb(tintToInt(tint)), m = matrix20 ?? [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  const out = [];
  for (let i = 0; i < 3; i++) {
    const row = [0, 0, 0, 0, m[i * 5 + 4]];
    row[i] = m[i * 5 + i] * t[i];
    out.push(...row);
  }
  out.push(0, 0, 0, m[18] ?? 1, 0);
  return out;
}

/* ── Hold rules (pure; "fill in the default, never fight a writer") ─────── */

/** Does hero token `h` get the look? Every field must be present and passing: a missing one FAILS CLOSED (look off). */
export function servantLookWanted(s = {}) {
  return s.canvasReady === true && s.shouldRender === true && s.hasCore === true
    && s.permanent === true && s.ascended !== true && s.ascended !== undefined
    && (s.phase === "down" || s.phase === "exposed")
    && Number(s.coreHp) > 0
    && s.isServant === true
    && s.oathShowRunning === false && s.ascensionShowRunning === false;
}

/** Tint to write, or null. `want` = the look-tinted value (wantedTint). Writes only when the mesh holds the doc tint or our last write. */
export function holdTint(meshTint, docTint, lastWritten, want) {
  if (meshTint === want) return null;
  return meshTint === docTint || (lastWritten != null && meshTint === lastWritten) ? want : null;
}

/** Alpha to write, or null. base = token.alpha*doc.alpha. Never raises a hidden/fading mesh; never exceeds base. */
export function holdAlpha(meshAlpha, base, lastWritten, k, lookAlpha = 0.9) {
  const target = base * lerp(1, lookAlpha, clamp01(k));
  if (Math.abs(meshAlpha - target) < 1e-6) return null;
  const ours = lastWritten != null && Math.abs(meshAlpha - lastWritten) < 1e-6;
  return ours || Math.abs(meshAlpha - base) < EPS ? target : null;
}

/* ── The fire's art (ascension-flame-pose) ──────────────────────────────── */

/**
 * Is a hero's baked fire shaped from OTHER art than the mesh shows? loopArt: the art URL the loop was captured from
 * (loop.art); shownArt: the art the mesh shows now (soul-fx-runtime tokenArtKey); settled: the hero rests in its pose
 * (oath-fragment-fire poseSettled). True only when both are known and differ while settled: a one-shot flinch passes
 * without a re-bake, and a loop with no recorded art (older bake) is left alone.
 */
export function fireArtStale(loopArt, shownArt, settled = true) {
  return settled !== false && !!loopArt && !!shownArt && loopArt !== shownArt;
}

/* ── Hurt-copy consult ──────────────────────────────────────────────────── */

/** { filter, opacity } for a plain-art DOM copy, or null. Lazily injects one hidden <svg><filter id="fud-servant-look">. */
export function cssLookFor(tokenId) {
  const look = lookOf(tokenId);
  if (!look || look.k <= 0.02 || typeof document === "undefined") return null;
  try {
    const vals = svgMatrixFor(look.tint, look.matrix20).map((v) => +v.toFixed(4)).join(" ");
    let svg = document.getElementById(`${FILTER_ID}-svg`);
    if (!svg) {
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.id = `${FILTER_ID}-svg`;
      svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
      svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
      svg.innerHTML = `<filter id="${FILTER_ID}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${vals}"/></filter>`;
      document.body.appendChild(svg);
    } else {
      svg.querySelector("feColorMatrix")?.setAttribute("values", vals);
    }
    return { filter: `url(#${FILTER_ID})`, opacity: lerp(1, look.alpha, look.k) };
  } catch { return null; }
}

/* ── Stand-in (a copy is drawn while the mesh is at alpha 0: keep the fire) ─ */

export function noteStandIn(tokenId, ms, now = Date.now()) { _standIn.set(String(tokenId), now + Math.max(0, Number(ms) || 0)); }
export function standInUp(tokenId, now = Date.now()) {
  const id = String(tokenId), until = _standIn.get(id);
  if (until == null) return false;
  if (now >= until) { _standIn.delete(id); return false; }
  return true;
}
