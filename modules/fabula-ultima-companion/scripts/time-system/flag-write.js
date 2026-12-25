// Gapless "replace this flag" writes for the party actor (time, investigation, field monsters).
//
// The old pattern was two updates: delete flags.<mod>.<key>, then set it. Anything that read the flag between the two
// (another write's read-modify-write, a condition check, the HUD) saw it missing and fell back to the default. The
// time system's default is Day 1 morning, so two switches set back to back could rewind the clock to Day 1
// (Mistilteinn sandbox 12-26: a talk that set two switches in a row; trackSwitchDays runs on every switch change).
//
// Foundry v12 has no one-step replace (v13's "==" key), so replaceFlagData() builds ONE update: the new object, plus a
// "-=" deletion for every key the stored object has and the new one does not, at any depth (update() merges nested
// objects, which is why the old code deleted first). Arrays are replaced whole by update(), so they need nothing.

const isPlain = (v) => v != null && typeof v === "object" && !Array.isArray(v);

function deletions(prefix, from, to, out) {
  for (const k of Object.keys(from)) {
    if (!(k in to)) out[`${prefix}.-=${k}`] = null;
    else if (isPlain(from[k]) && isPlain(to[k])) deletions(`${prefix}.${k}`, from[k], to[k], out);
  }
  return out;
}

/** Update data that replaces doc.flags[mod][key] with next (a plain object) in one write; null/undefined removes it. */
export function replaceFlagData(doc, mod, key, next) {
  const path = `flags.${mod}.${key}`;
  if (next == null) return { [`flags.${mod}.-=${key}`]: null };
  const stored = doc?.flags?.[mod]?.[key];
  const value = foundry.utils.deepClone(next);
  if (!isPlain(stored) || !isPlain(value)) return { [path]: value };
  // the base key first: expandObject() then nests the deletions inside the new object
  return { [path]: value, ...deletions(path, stored, value, {}) };
}

/** A one-at-a-time queue: serial(fn) runs fn after every earlier fn has settled (read-modify-write stays whole). */
export function makeSerial() {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
}
