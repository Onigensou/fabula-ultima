/**
 * Spell Mimic audit: every creature MP action in the world export with its Learnable verdict (Rule 2).
 * Prints the review list: what is learnable as what, the MP Skills that could be opted in, and the spells that
 * need a hand profile. The flag itself is set in-game with FUCompanion.api.mimic.setLearnable (or the migration).
 * Run: node mimic-audit.mjs [--md out.md]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "./mimic-rules.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXPORT = path.resolve(here, "../../../../worlds/fabula-ultima-2/_authored-export/actors");
if (!fs.existsSync(EXPORT)) { console.error(`no export at ${EXPORT}`); process.exit(1); }

const rows = [];
for (const f of fs.readdirSync(EXPORT).filter((x) => x.endsWith(".json"))) {
  const a = JSON.parse(fs.readFileSync(path.join(EXPORT, f), "utf8"));
  const p = a.system?.props ?? {};
  if (p.npc_rank === undefined) continue;
  for (const it of a.items ?? []) {
    const q = it.system?.props ?? {};
    if (!/\bMP\b/i.test(String(q.cost ?? "")) && q.skill_type !== "Spell") continue;
    const v = R.classify(it, p.species);
    rows.push({ actor: a.name, species: String(p.species ?? ""), level: Number(p.level) || 0, action: it.name, type: q.skill_type ?? "",
      cost: q.cost ?? "", target: q.skill_target ?? "", mode: R.mimicFlagOf(it).mode, v });
  }
}

const by = (pred) => rows.filter(pred).sort((x, y) => x.actor.localeCompare(y.actor) || x.action.localeCompare(y.action));
const line = (r) => `- ${r.actor} (${r.species} ${r.level}) — **${r.action}** [${r.type}, ${r.cost}, ${r.target}]` +
  (r.v.learnable ? ` → ${r.v.tier} ${r.v.cost}${r.v.hr ? ` HR+${r.v.hr}` : ""}${r.v.status ? ` + ${r.v.status}` : ""}` : "") +
  (r.mode !== "auto" ? ` _(flag: ${r.mode})_` : "");
const sections = [
  ["Learnable", by((r) => r.v.learnable)],
  ["Flagged Not", by((r) => r.v.reason === "flag_not")],
  ["MP Skills (opt-in candidates, Auto = not learnable)", by((r) => r.v.reason === "not_a_spell" && r.v.group !== "never")],
  ["Spells that need a profile", by((r) => r.v.reason === "needs_profile")],
  ["Self-only", by((r) => r.v.reason === "self_only")],
];
const out = [`# Spell Mimic audit (${rows.length} creature MP actions; ${rows.filter((r) => r.v.reason === "humanoid").length} Humanoid skipped)`, ""];
for (const [title, list] of sections) { out.push(`## ${title} (${list.length})`, "", ...list.map(line), ""); }
const md = out.join("\n");
const i = process.argv.indexOf("--md");
if (i > 0) { fs.writeFileSync(process.argv[i + 1], md); console.log(`wrote ${process.argv[i + 1]}`); }
else console.log(md);
