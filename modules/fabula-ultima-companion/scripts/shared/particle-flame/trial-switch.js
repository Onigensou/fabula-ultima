// The particle flame A/B switch (P4 of tools/handoffs/particle-flame-port-plan.md, B3).
//   mode: "off" (default) | "crystal" | "fragments" | "both"   (hidden client setting particleFlameTrial)
//   per-token override: "particle" | "current"; it wins over the mode
// Pure enough for Node: it reads Foundry only through guarded globals, and without them it holds the mode in memory.
// The crystal's host (sealing-crystal/crystal-runtime.js) and the fragment wiring (P5) import the same lookups.

const MODULE_ID = "fabula-ultima-companion", SETTING = "clientOption_particleFlameTrial", KEY = "particleFlameTrial";
export const MODES = Object.freeze(["off", "crystal", "fragments", "both"]);
const overrides = new Map();
let mem = null;   // the mode last set or heard from the hook (null = read the setting once, then keep it; the hook below keeps it current)

const valid = (m) => (MODES.includes(m) ? m : null);

/** The trial mode now. */
export function trialMode() {
  if (mem) return mem;
  try { const v = valid(globalThis.game?.settings?.get?.(MODULE_ID, SETTING)); if (v) return (mem = v); } catch { /* not registered yet */ }
  return "off";
}
/** "particle" | "current" | null (no override) for a token id. */
export function tokenOverride(tokenId) { return overrides.get(String(tokenId)) ?? null; }
/** Should this token's flame of this kind ("crystal" | "fragments") be the particle flame? An override wins over the mode. */
export function wantsParticle(kind, tokenId) {
  const o = tokenId == null ? null : tokenOverride(tokenId);
  if (o === "particle") return true;
  if (o === "current") return false;
  const m = trialMode();
  return m === "both" || m === kind;
}
function setMode(mode) {
  const m = valid(mode); if (!m) return false;
  mem = m;
  try { const st = globalThis.game?.settings; if (st?.set) Promise.resolve(st.set(MODULE_ID, SETTING, m)).catch(() => {}); } catch { /* memory only */ }
  return true;
}
function setToken(tokenId, v) {
  if (tokenId == null) return false;
  if (v === "particle" || v === "current") overrides.set(String(tokenId), v);
  else if (v == null) overrides.delete(String(tokenId));
  else return false;
  try { globalThis.Hooks?.callAll?.("fuClientOptionChanged", { key: KEY, value: trialMode() }); } catch { /* ignore */ }
  return true;
}
try { globalThis.Hooks?.on?.("fuClientOptionChanged", ({ key, value } = {}) => { if (key === KEY) mem = valid(value) ?? mem; }); } catch { /* no hooks (Node, Worker) */ }

/** For tests: forget the memory and every override. */
export function _resetTrial() { mem = null; overrides.clear(); }

globalThis.__FU_PARTICLE_FLAME__ = {
  get: trialMode,
  set: setMode,
  setToken,
  status: () => ({ mode: trialMode(), overrides: Object.fromEntries(overrides) }),
};
