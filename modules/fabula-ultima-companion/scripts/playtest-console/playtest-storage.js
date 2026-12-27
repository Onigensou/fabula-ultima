// ============================================================================
// Playtest Console — namespace storage (fu-saves/playtest/ in the world folder)
// ----------------------------------------------------------------------------
// The only place the console writes files. Every name goes through
// Core.safeFileName, so nothing can reach slot-1..3.json, index.json or
// fu-saves/review/*. The folder is covered by the world's `fu-saves/` ignore
// line, so snapshots never enter git.
//
// Disk use is bounded by design: restore points reuse ring files rp-0..rp-9,
// the origin is one file (origin.json), the mode state is one small file
// (state.json). Nothing here ever creates a new file name per call.
//
// Dependencies are injected (makeStorage) so node tests can use a fake disk.
// ============================================================================
import { NS_DIR, safeFileName } from "./playtest-core.js";

export function makeStorage({ worldId, upload, createDirectory, fetchJson }) {
  const base = () => `worlds/${worldId()}`;
  // opts: safeFileName options (PT-C extension: { maxParts: 3 } = two sub-folders, { binary: true } = images).
  const dirOf = (name, opts) => {
    const parts = safeFileName(name, opts).split("/");
    return parts.length > 1 ? `${base()}/${NS_DIR}/${parts.slice(0, -1).join("/")}` : `${base()}/${NS_DIR}`;
  };
  const leafOf = (name, opts) => safeFileName(name, opts).split("/").pop();

  const made = new Set();
  async function ensureDir(dir) {
    if (made.has(dir)) return;
    // Parents first: fu-saves may not exist yet in a fresh world.
    const rel = dir.slice(base().length + 1).split("/");
    let cur = base();
    for (const seg of rel) {
      cur = `${cur}/${seg}`;
      if (made.has(cur)) continue;
      try { await createDirectory(cur); } catch { /* exists */ }
      made.add(cur);
    }
  }

  async function writeJson(name, obj, opts) {
    const dir = dirOf(name, opts);
    await ensureDir(dir);
    const res = await upload(dir, leafOf(name, opts), JSON.stringify(obj));
    if (!res || res.error || !res.path) throw new Error(`playtest: could not write ${name}`);
    return res.path;
  }

  async function readJson(name, opts) {
    return fetchJson(`${dirOf(name, opts)}/${leafOf(name, opts)}`);
  }

  // PT-C extension: an image (Blob) in the namespace; the name must be
  // .webp/.png/.jpg (safeFileName with { binary: true }).
  async function writeBlob(name, blob, opts = {}) {
    const o = { ...opts, binary: true };
    const dir = dirOf(name, o);
    await ensureDir(dir);
    const res = await upload(dir, leafOf(name, o), blob);
    if (!res || res.error || !res.path) throw new Error(`playtest: could not write ${name}`);
    return res.path;
  }

  return { writeJson, readJson, writeBlob, pathOf: (name, opts) => `${dirOf(name, opts)}/${leafOf(name, opts)}` };
}

/** The real thing, on a Foundry client. */
export function foundryStorage() {
  return makeStorage({
    worldId: () => game.world.id,
    createDirectory: (dir) => FilePicker.createDirectory("data", dir, {}),
    upload: (dir, leaf, body) => {
      // A string is a JSON file; a Blob (PT-C screenshots) keeps its own type.
      const type = typeof body === "string" ? "application/json" : (body?.type || "application/octet-stream");
      const file = new File([body], leaf, { type });
      return FilePicker.upload("data", dir, file, {}, { notify: false });
    },
    fetchJson: async (path) => {
      try {
        const resp = await fetch(`${foundry.utils.getRoute(path)}?t=${Date.now()}`, { cache: "no-store" });
        if (!resp.ok) return null;
        return await resp.json();
      } catch { return null; }
    },
  });
}
