/**
 * File the Tamer's Objective options (Negotiate, Help Negotiate, Unleash) under
 * "💥 Skill / Class Skill / Tamer", next to the Tamer's class skills.
 *
 * 2026-12-16-dl-tamer created them through ensureCoreActionSkill, whose default
 * "Battle Director / Common" folder path is refused since that tree was retired
 * (_folder-tree.js), so they landed at the Items root. Matched by their
 * coreAction flag, so it also works on a world where the ids differ.
 * Idempotent: an item already in the folder is left alone.
 */
export const key = "2026-12-16-dl-tamer-folder";
export const description = "File the Tamer Objective options (Negotiate, Help Negotiate, Unleash) in 💥 Skill / Class Skill / Tamer.";

const NS = "fabula-ultima-companion";
const ACTIONS = ["objective:tamer_negotiate", "objective:tamer_help", "objective:tamer_unleash"];
const PATH = ["💥 Skill", "Class Skill", "Tamer"];

function findFolder(game) {
  let parent = null, f = null;
  for (const name of PATH) {
    f = game.folders.find((x) => x.type === "Item" && x.name === name && (x.folder?.id ?? null) === parent);
    if (!f) return null;
    parent = f.id;
  }
  return f;
}

export async function migrate(game, log = () => {}) {
  const folder = findFolder(game);
  if (!folder) {
    log(`  folder "${PATH.join(" / ")}" not found; nothing moved`);
    return { applied: true, summary: "folder missing, skipped" };
  }
  let moved = 0;
  for (const item of game.items) {
    const ca = item.flags?.[NS]?.coreAction;
    if (!ACTIONS.includes(ca)) continue;
    if (item.folder?.id === folder.id) continue;
    await item.update({ folder: folder.id });
    log(`  moved ${item.name} (${item.id}) → ${PATH.join(" / ")}`);
    moved++;
  }
  return { applied: true, summary: `${moved} item(s) filed` };
}
