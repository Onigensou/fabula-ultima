/**
 * gone-doc-guard — skip writes aimed at documents that are already gone.
 *
 * A creature that leaves the board mid-chain (a Missile Fist that Detonates, any summon despawned) can still be
 * written to by something queued before it left: a reaction, a status safety net, a cleanup. Foundry then throws
 * "undefined id [<id>] does not exist in the EmbeddedCollection collection" and shows it as a red toast, though
 * nothing is wrong with the game state (user, 2026-12-05 playtest; the 11-28 derived-status fix covered one path).
 *
 * This is the general net (user pick): before Foundry runs the write, it drops
 *   - any write to a token actor whose token is no longer on its scene,
 *   - any update / delete of an embedded document that is no longer in its parent's collection,
 *   - ids in a batched embedded update / delete that are no longer in the collection.
 * Each skip is logged at debug level ("[FU][gone-doc-guard]"). Nothing that exists is ever touched.
 */

const TAG = "[FU][gone-doc-guard]";

// ── pure rules (tested in gone-doc-guard.test.mjs) ──────────────────────────

/** A token actor (synthetic) whose token has left its scene. */
export function isGoneTokenActor(actor) {
  if (!actor || actor.documentName !== "Actor" || !actor.isToken) return false;
  const td = actor.token;
  if (!td?.id) return true;
  const scene = td.parent;
  if (!scene?.tokens?.has) return false;            // can't tell: let Foundry decide
  return !scene.tokens.has(td.id);
}

/** An embedded document (not a token actor) that is no longer in its parent's collection. */
export function isGoneEmbedded(doc) {
  if (!doc?.id || !doc.parent) return false;
  if (doc.documentName === "Actor") return isGoneTokenActor(doc);
  if (isGoneTokenActor(doc.parent)) return true;
  const coll = doc.parent.getEmbeddedCollection?.(doc.documentName);
  if (!coll?.has) return false;
  return !coll.has(doc.id);
}

/** Split ids / update rows into the ones still present and the ones gone. */
export function presentOnly(parent, embeddedName, list, idOf) {
  const coll = parent?.getEmbeddedCollection?.(embeddedName);
  if (!coll?.has) return { keep: list ?? [], gone: [] };
  const keep = [], gone = [];
  for (const x of list ?? []) { const id = idOf(x); (id && !coll.has(id) ? gone : keep).push(x); }
  return { keep, gone };
}

// ── install ─────────────────────────────────────────────────────────────────

function skip(what, detail) {
  try { console.debug(`${TAG} skipped ${what}`, detail ?? ""); } catch { /* */ }
}

export function installGoneDocGuard() {
  const D = globalThis.foundry?.abstract?.Document?.prototype;
  if (!D || D.__fuGoneGuard) return false;
  const { update, delete: del, createEmbeddedDocuments, updateEmbeddedDocuments, deleteEmbeddedDocuments } = D;
  D.update = async function (data, ctx) {
    if (isGoneEmbedded(this) || isGoneTokenActor(this)) { skip(`update of ${this.documentName} ${this.id}`); return undefined; }
    return update.call(this, data, ctx);
  };
  D.delete = async function (ctx) {
    if (isGoneEmbedded(this) || isGoneTokenActor(this)) { skip(`delete of ${this.documentName} ${this.id}`); return undefined; }
    return del.call(this, ctx);
  };
  D.createEmbeddedDocuments = async function (name, data, ctx) {
    if (isGoneTokenActor(this)) { skip(`create ${name} on gone ${this.name}`); return []; }
    return createEmbeddedDocuments.call(this, name, data, ctx);
  };
  D.updateEmbeddedDocuments = async function (name, updates, ctx) {
    if (isGoneTokenActor(this)) { skip(`update ${name} on gone ${this.name}`); return []; }
    const { keep, gone } = presentOnly(this, name, updates, (u) => u?._id);
    if (gone.length) skip(`update of ${gone.length} gone ${name}`, gone.map((u) => u?._id));
    if (!keep.length && gone.length) return [];
    return updateEmbeddedDocuments.call(this, name, keep, ctx);
  };
  D.deleteEmbeddedDocuments = async function (name, ids, ctx) {
    if (isGoneTokenActor(this)) { skip(`delete ${name} on gone ${this.name}`); return []; }
    const { keep, gone } = presentOnly(this, name, ids, (id) => id);
    if (gone.length) skip(`delete of ${gone.length} gone ${name}`, gone);
    if (!keep.length && gone.length) return [];
    return deleteEmbeddedDocuments.call(this, name, keep, ctx);
  };
  Object.defineProperty(D, "__fuGoneGuard", { value: true });
  return true;
}

if (globalThis.Hooks?.once) Hooks.once("init", () => { try { installGoneDocGuard(); } catch (e) { console.warn(`${TAG} install failed`, e); } });
