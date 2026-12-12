// Unique boss names on director-spawned (UNLINKED) tokens.
//
// The spawner forces every enemy token unlinked (director-init.js shouldLinkSpawnedToken) so HP never persists on the
// world actor. Token Mold only leaves LINKED tokens alone, so it letters unlinked ones ("Fafnir A"). The rule for a
// "unique" creature is the prototype token's Link Actor Data box (`prototypeToken.actorLink`): when it is ON, the
// token keeps `proto.name` exactly, while staying unlinked.
//
// Pure helpers (no Foundry globals) so they can be tested in Node; director-init.js wires them.

export const KEEP_NAME_FLAG = "keepName";

/** The name a spawned token must keep, or null (normal naming, Token Mold may letter it). */
export function keepNameFor(proto, tokenLinked) {
  if (!proto?.actorLink || tokenLinked) return null; // linked tokens are never lettered anyway
  const n = String(proto.name ?? "").trim();
  return n || null;
}

/** Stamp the flag on token data (mutates and returns td). No-op when `name` is null. */
export function stampKeepName(td, ns, name) {
  if (!name) return td;
  td.flags = { ...(td.flags ?? {}), [ns]: { ...(td.flags?.[ns] ?? {}), [KEEP_NAME_FLAG]: name } };
  return td;
}

/** The kept name on a token document / data, or null. */
export function readKeepName(doc, ns) {
  const f = doc?.flags?.[ns]?.[KEEP_NAME_FLAG];
  return typeof f === "string" && f ? f : null;
}

/** preCreateToken body: restore the kept name before the token is created. */
export function applyKeepNamePre(doc, ns) {
  const keep = readKeepName(doc, ns);
  if (keep && doc.name !== keep && typeof doc.updateSource === "function") doc.updateSource({ name: keep });
  return keep;
}

/** Post-create safety net (covers hook order vs Token Mold): rename any created token whose name differs. */
export async function enforceKeptNames(created, ns) {
  let n = 0;
  for (const t of created ?? []) {
    const keep = readKeepName(t, ns);
    if (!keep || t.name === keep) continue;
    try { await t.update({ name: keep }); n++; } catch { /* gone */ }
  }
  return n;
}
