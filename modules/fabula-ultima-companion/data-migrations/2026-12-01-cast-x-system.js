/**
 * Migration: 2026-12-01-cast-x-system
 * ---------------------------------------------------------------------------
 * The Cast X system's own documents (battle-director/cast-x.js). No skill, item
 * or class is touched: the carriers are converted in their own tasks.
 *
 *   1. _Skill Template: a `cast_time` field after Duration, so a Cast move can be
 *      authored (an undeclared prop is pruned by reloadTemplate).
 *   2. _Skill + _Item templates: `creature_starts_casting` in reaction_trigger.
 *   3. Keyword journal "Channel" -> "Cast" (same id, so every link still works).
 *   4. Debuff library status "Channeling" -> "Casting" (same id).
 *
 * Idempotent.
 */

export const key = "2026-12-01-cast-x-system";
export const description = "Cast X: cast_time field, creature_starts_casting trigger option, Channel → Cast keyword, Channeling → Casting status.";

const SKILL_TEMPLATE = "j0F5Msw5RZ8aIB3j";
const ITEM_TEMPLATE = "ZoiV53VaLzeRsEps";
const JOURNAL_ID = "1jxZfHZ3dh5grylN";
const DEBUFF_ITEM = "XVOWOq9oUmEECGrU";
const DEBUFF_AE = "LHEX0HGXQNLxQxTF";

const TRIGGER_OPTION = { key: "creature_starts_casting", value: "When a creature starts casting (Cast X)" };

export const KEYWORD_HTML = "<ul><li><p>This action starts a Cast and goes off when its bar fills.</p></li>"
  + "<li><p>Its cost is paid and its targets are chosen when it starts.</p></li>"
  + "<li><p>The bar gains <strong>10 points</strong> each round. A higher <strong>Cast Speed</strong> fills it faster.</p></li>"
  + "<li><p>Taking a turn while Casting spends that turn to add <strong>5 points</strong>.</p></li>"
  + "<li><p>Taking damage may break the Cast (<strong>MIG</strong> + <strong>WLP</strong>). Effects that prevent the action also break it.</p></li></ul>";

export const STATUS_HTML = "<p>This creature is Casting. The action goes off when its bar fills.</p>"
  + "<p>Taking damage may break the Cast. Effects that prevent the action also break it.</p>";

const CAST_FIELD = {
  key: "cast_time", colSpan: 2, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0,
  tooltip: "Cast X: the points this action needs before it goes off. A round is worth 10 points. Blank = not a Cast move. Highest: 30.",
  visibilityFormula: "or(equalText(skill_type, 'Active'), equalText(skill_type, 'Spell'))",
  type: "textField", size: "full-size", label: "Cast (points)", defaultValue: "", charList: "0123456789", maxLength: null, autocomplete: "",
};

function walk(node, fn, parent = null, depth = 0) {
  if (depth > 16 || !node || typeof node !== "object") return;
  fn(node, parent);
  for (const k of Object.keys(node)) walk(node[k], fn, node, depth + 1);
}

export function addTriggerOption(system) {
  let added = 0;
  walk(system, (n) => {
    if (n.key === "reaction_trigger" && Array.isArray(n.options) && !n.options.some((o) => o?.key === TRIGGER_OPTION.key)) {
      n.options.push({ ...TRIGGER_OPTION });
      added += 1;
    }
  });
  return added;
}

export function addCastField(system) {
  let has = false, list = null;
  walk(system, (n, parent) => {
    if (n.key === CAST_FIELD.key && n.type) has = true;
    if (n.key === "duration" && n.type === "textField" && Array.isArray(parent)) list ??= parent;
  });
  if (has) return 0;
  if (!list) throw new Error("the Duration field was not found in the _Skill Template");
  list.splice(list.findIndex((n) => n?.key === "duration") + 1, 0, { ...CAST_FIELD });
  return 1;
}

export async function migrate(game, log) {
  let changed = 0;
  for (const id of [SKILL_TEMPLATE, ITEM_TEMPLATE]) {
    const tmpl = game.items.get(id);
    if (!tmpl) { log(`template "${id}" not found, skipping.`); continue; }
    const system = foundry.utils.deepClone(tmpl.toObject(false).system ?? {});
    let n = addTriggerOption(system);
    if (id === SKILL_TEMPLATE) n += addCastField(system);
    if (!n) continue;
    // CSB caches the parsed template; drop it so the new field counts this session too.
    if (tmpl.templateSystem) { tmpl.templateSystem.customHeader = undefined; tmpl.templateSystem.customBody = undefined; }
    await tmpl.update({ system });
    changed += n;
    log(`  ${tmpl.name}: ${n} change(s).`);
  }

  const journal = game.journal.get(JOURNAL_ID);
  if (journal && journal.name !== "Cast") { await journal.update({ name: "Cast" }); changed += 1; }
  const page = journal?.pages?.contents?.[0];
  if (page && !String(page.text?.content ?? "").includes("goes off when its bar fills")) {
    const lead = (String(page.text?.content ?? "").match(/^[\s\S]*?<hr\s*\/?>/) ?? [""])[0];
    await page.update({ "text.content": lead + KEYWORD_HTML });
    changed += 1;
  }

  const ae = game.items.get(DEBUFF_ITEM)?.effects?.get(DEBUFF_AE);
  if (ae && (ae.name !== "Casting" || ae.description !== STATUS_HTML)) {
    await ae.update({ name: "Casting", description: STATUS_HTML });
    changed += 1;
  }
  return { applied: true, summary: changed ? `${changed} change(s)` : "already canon" };
}
