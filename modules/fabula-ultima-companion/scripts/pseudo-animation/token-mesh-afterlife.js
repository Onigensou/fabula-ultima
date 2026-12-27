// ============================================================================
// Token mesh afterlife (every client)
//
// An animation script holds the token placeables it was given for its whole
// run. When one of those tokens is deleted while the show still plays (the
// killing blow landed before the show ended: a skipped animation, an early
// damage timing, a Boss Cycle form broken and removed at once), Foundry
// destroys the placeable AND its mesh, but `token.mesh` still points at the
// destroyed mesh. A later read such as `token.mesh.width` then throws
// "Cannot read properties of null (reading 'scale')" (the world's tokenShake
// / makeSprite helpers, 2026-12-27 Lane BT run D).
//
// After a token placeable is destroyed, its `mesh` is swapped for a detached,
// invisible stand-in with the old size, mirror and angle. Scripts that read the
// mesh get sane numbers and an empty texture (a clone of it draws nothing), and
// nothing is drawn where the token was. The live token on the canvas is never
// touched: only a placeable Foundry has already destroyed.
// ============================================================================

let _installed = false;

// The mesh's look, read while it is still alive (destroyToken fires before
// Foundry tears the placeable down).
export function readMeshLook(token) {
  try {
    const m = token?.mesh;
    if (!m || m.destroyed || !m.transform) return null;
    return {
      w: Math.abs(m.width) || token.w || 100,
      h: Math.abs(m.height) || token.h || 100,
      sx: Math.sign(m.scale?.x || 1) || 1,
      sy: Math.sign(m.scale?.y || 1) || 1,
      angle: Number(m.angle) || 0,
      x: Number(m.x) || 0,
      y: Number(m.y) || 0,
    };
  } catch { return null; }
}

// true when `token` is a destroyed placeable whose mesh is gone too.
export function needsStandIn(token) {
  if (!token?.destroyed) return false;
  const m = token.mesh;
  return !m || m.destroyed === true || !m.transform;
}

export function makeStandIn(PIXI, look, token = null) {
  const s = new PIXI.Sprite(PIXI.Texture.EMPTY);
  s.anchor.set(0.5, 0.5);
  s.width = look?.w ?? token?.w ?? 100;
  s.height = look?.h ?? token?.h ?? 100;
  s.scale.x = Math.abs(s.scale.x) * (look?.sx ?? 1);
  s.scale.y = Math.abs(s.scale.y) * (look?.sy ?? 1);
  s.angle = look?.angle ?? 0;
  s.position.set(look?.x ?? token?.center?.x ?? 0, look?.y ?? token?.center?.y ?? 0);
  s.alpha = 0;
  s.visible = false;
  s.renderable = false;
  s.eventMode = "none";
  s.fuMeshStandIn = true;
  return s;
}

// Swap a destroyed placeable's dead mesh for the stand-in. Returns true when swapped.
export function giveStandIn(token, look, PIXI = globalThis.PIXI) {
  if (!PIXI?.Sprite || !needsStandIn(token)) return false;
  try { token.mesh = makeStandIn(PIXI, look, token); return true; } catch { return false; }
}

export function installTokenMeshAfterlife() {
  if (_installed || typeof Hooks === "undefined") return;
  _installed = true;
  Hooks.on("destroyToken", (token) => {
    const look = readMeshLook(token);
    // destroy() runs on synchronously after this hook; the mesh is gone by the microtask
    queueMicrotask(() => giveStandIn(token, look));
  });
}
