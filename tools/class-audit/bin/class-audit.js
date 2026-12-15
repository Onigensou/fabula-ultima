#!/usr/bin/env node
// class-audit — measures every class sheet in the world and writes the class tracker.
//
//   node tools/class-audit/bin/class-audit.js            # rewrite docs/class-tracker/TRACKER.md
//   node tools/class-audit/bin/class-audit.js --check    # exit 1 if TRACKER.md is stale
//   node tools/class-audit/bin/class-audit.js --json     # per-skill measurements to stdout
//   node tools/class-audit/bin/class-audit.js --class Reaper   # one class's skill rows
//
// Game CLOSED. Reads worlds/<world>/_authored-export (run world-export first if stale)
// and reuses carrier-scan for "does this skill carry any automation".
// Measured numbers come only from here. People edit docs/class-tracker/classes.json.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const WORLD = process.env.FU_WORLD || "fabula-ultima-2";
const EXPORT = path.join(ROOT, "worlds", WORLD, "_authored-export");
const SCRIPTS = path.join(ROOT, "modules", "fabula-ultima-companion", "scripts");
const DOCS = path.join(ROOT, "docs", "class-tracker");
const HAND_FILE = path.join(DOCS, "classes.json");
const OUT_FILE = path.join(DOCS, "TRACKER.md");
const args = process.argv.slice(2);

const rd = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const strip = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ").trim();
const live = (t) => Object.values(t || {}).filter((r) => r && !r.$deleted);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ── load world ───────────────────────────────────────────────────────────────
if (!fs.existsSync(EXPORT)) { console.error(`No export at ${EXPORT}. Run world-export first.`); process.exit(2); }
const folders = {};
for (const f of fs.readdirSync(path.join(EXPORT, "folders"))) { const o = rd(path.join(EXPORT, "folders", f)); folders[o._id] = o; }
const folderPath = (id) => { const p = []; while (id && folders[id]) { p.unshift(folders[id].name); id = folders[id].folder; } return p.join(" / "); };
const items = {};
for (const f of fs.readdirSync(path.join(EXPORT, "items"))) { const o = rd(path.join(EXPORT, "items", f)); items[o._id] = o; }
const actors = fs.readdirSync(path.join(EXPORT, "actors")).map((f) => rd(path.join(EXPORT, "actors", f)));
const exportStamp = (() => { try { return execFileSync("git", ["log", "-1", "--format=%h %cs", "--", path.relative(ROOT, EXPORT)], { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return "uncommitted"; } })();

// ── carrier-scan: docs with NO automation carrier ────────────────────────────
const sweep = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, "tools", "carrier-scan", "bin", "carrier-scan.js"), "sweep", "--kind", "skill", "--json"], { cwd: ROOT, maxBuffer: 1 << 28, encoding: "utf8" })).bare;
const bareWorld = new Set(sweep.filter((b) => b.owner === "(world)").map((b) => b.id));
const bareOwned = new Set(sweep.filter((b) => b.owner !== "(world)").map((b) => b.owner + "|" + b.id));

// ── engine code mentions a skill by its exact quoted name (code-backed) ─────
let code = "";
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) code += "\n" + fs.readFileSync(p, "latin1"); } })(SCRIPTS);
const codeMentions = (name) => [name, name.replace(/’/g, "'")].some((n) => new RegExp("[\"'`]" + esc(n) + "[\"'`]").test(code));

// ── own animation on a skill doc ─────────────────────────────────────────────
function ownAnim(doc) {
  const p = doc?.system?.props || {};
  if (strip(p.animation_script).length > 30) return "script";
  for (const t of ["effect_table", "reaction_effect_table"]) if (live(p[t]).some((r) => /anim/.test(r.effect_kind || ""))) return "row";
  if (/takeover|animSolo|moveEngine|move-engine|animKey|anim_key/i.test(JSON.stringify(doc?.flags || {}))) return "flag";
  return "";
}

// ── hand layer ───────────────────────────────────────────────────────────────
const hand = fs.existsSync(HAND_FILE) ? rd(HAND_FILE) : { notCounted: {}, spellListHolders: [], codeAnimations: {}, classes: {} };
const NOT_COUNTED = new Set(Object.keys(hand.notCounted || {}));
const HOLDERS = new Set(hand.spellListHolders || []);
const COUNT_ONLY_IN = hand.countOnlyIn || {}; // skill -> { class, why }: counted only under that class, "deferred" elsewhere
const CODE_ANIM = Object.fromEntries(Object.entries(hand.codeAnimations || {}).map(([k, v]) => [k, new RegExp(v.pattern)]));

// party PCs: who owns which master, and which party copies carry their own animation
const owners = {}, ownerAnim = {};
for (const a of actors) {
  if (a.type !== "character" || /^Classes/.test(folderPath(a.folder))) continue;
  for (const i of a.items || []) {
    const u = i.system?.uniqueId; if (!u) continue;
    (owners[u] ??= new Set()).add(a.name);
    if (ownAnim(i)) (ownerAnim[u] ??= new Set()).add(a.name);
  }
}

// ── measure ──────────────────────────────────────────────────────────────────
const classes = [];
for (const a of actors) {
  const fp = folderPath(a.folder); if (!/^Classes \/ /.test(fp)) continue;
  const tier = fp.split(" / ")[1];
  const skills = [];
  for (const i of a.items || []) {
    const p = i.system?.props || {}; if (!("skill_type" in p)) continue;
    const mid = i.system?.uniqueId; const m = mid && items[mid] ? items[mid] : null;
    const s = {
      name: i.name, type: p.skill_type || "", heroic: p.isHeroic === true || p.isHeroic === "true",
      copyId: i._id, masterId: m ? mid : null,
      automated: !bareOwned.has(a.name + "|" + i._id) || (m ? !bareWorld.has(mid) : false) || codeMentions(i.name),
      anim: ownAnim(i) || (m ? ownAnim(m) : "") || (CODE_ANIM[a.name]?.test(i.name) ? "code" : ""),
      partyOwners: m && owners[mid] ? [...owners[mid]] : [],
      partyAnimOnly: m && ownerAnim[mid] ? [...ownerAnim[mid]] : [],
    };
    s.bucket = HOLDERS.has(s.name) ? "holder" : NOT_COUNTED.has(s.name) ? "notCounted" : (COUNT_ONLY_IN[s.name] && COUNT_ONLY_IN[s.name].class !== a.name) ? "deferred" : "counted";
    s.needsAnim = s.bucket === "counted" && /Active|Spell/.test(s.type);
    skills.push(s);
  }
  skills.sort((x, y) => x.name.localeCompare(y.name));
  classes.push({ name: a.name, id: a._id, tier, skills });
}
classes.sort((x, y) => x.name.localeCompare(y.name));

if (args.includes("--json")) { process.stdout.write(JSON.stringify({ export: exportStamp, classes }, null, 1)); process.exit(0); }
const one = args.indexOf("--class");
if (one >= 0) {
  const c = classes.find((k) => k.name.toLowerCase() === String(args[one + 1] || "").toLowerCase());
  if (!c) { console.error("No class named " + args[one + 1]); process.exit(2); }
  for (const s of c.skills) console.log(`${s.name.padEnd(30)} ${s.type.padEnd(8)} ${s.heroic ? "H" : " "} logic=${s.automated ? "yes" : "NO "} anim=${s.needsAnim ? (s.anim || "NO") : "n/a"} ${s.bucket !== "counted" ? "[" + s.bucket + "]" : ""}`);
  process.exit(0);
}

// ── stage ────────────────────────────────────────────────────────────────────
const STAGES = ["Verified", "Complete", "Anims owed", "In progress", "Partial", "Mostly text-only", "Design", "Idea", "Empty shell"];
const ICON = { Verified: "✅", Complete: "🟢", "Anims owed": "🔵", "In progress": "🟣", Partial: "🟡", "Mostly text-only": "🔴", Design: "🟣", Idea: "⚪", "Empty shell": "⚪" };
const SHARED = new Map(); // heroic name -> classes where it is a logic gap
const rows = classes.map((c) => {
  const counted = c.skills.filter((s) => s.bucket === "counted");
  const logicGap = counted.filter((s) => !s.automated);
  const needsAnim = counted.filter((s) => s.needsAnim);
  const animGap = needsAnim.filter((s) => !s.anim);
  for (const s of logicGap) if (s.heroic) { if (!SHARED.has(s.name)) SHARED.set(s.name, new Set()); SHARED.get(s.name).add(c.name); }
  const h = (hand.classes || {})[c.name] || {};
  let measured;
  if (!counted.length) measured = "Empty shell";
  else if (!logicGap.length && !animGap.length) measured = "Complete";
  else if (!logicGap.length) measured = "Anims owed";
  else if ((counted.length - logicGap.length) / counted.length >= 0.5) measured = "Partial";
  else measured = "Mostly text-only";
  let stage = h.stage || measured;
  if (measured === "Complete" && h.verified) stage = "Verified";
  return { c, h, stage, measured, counted, logicGap, needsAnim, animGap };
});
const sharedRows = [...SHARED].filter(([, v]) => v.size > 1).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
const sharedNames = new Set(sharedRows.map(([n]) => n));

// ── write ────────────────────────────────────────────────────────────────────
const tierShort = (t) => ({ "Classic Classes": "Book", "Custom Classes": "Custom", "Universal Heroics": "Universal", "Prototype Classes": "Prototype" })[t] || t;
const frac = (a, b) => (b ? `${a}/${b}` : "–");
const cell = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const isProto = (r) => r.c.tier === "Prototype Classes";
const byStage = (a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || a.c.name.localeCompare(b.c.name);
const liveRows = rows.filter((r) => !isProto(r)).sort(byStage);
const protoRows = rows.filter(isProto).sort(byStage);
const out = [];
const L = (s = "") => out.push(s);
L("# Class Tracker");
L();
L("<!-- GENERATED by tools/class-audit/bin/class-audit.js. Do not edit by hand: edit classes.json, then rerun. -->");
L(`Measured from \`worlds/${WORLD}/_authored-export\` (last export commit ${exportStamp}). How to work a class: [PIPELINE.md](PIPELINE.md). Claims and notes: [classes.json](classes.json).`);
L();
L("**Logic** = counted skills that carry automation (carrier-scan or code-backed), not proof that every line of the text works. **Anims** = Active skills and spells with their own animation; the rest play the generic default.");
L();
const working = [...liveRows, ...protoRows].filter((r) => r.stage === "In progress");
L("## Currently working on");
L();
if (!working.length) L("Nothing claimed right now. See PIPELINE.md to claim a class.");
for (const r of working) L(`- 🟣 **${r.c.name}**${r.h.owner ? ` (${r.h.owner}${r.h.branch ? `, \`${r.h.branch}\`` : ""})` : ""}${r.h.note ? `: ${r.h.note}` : ""}`);
L();
L("## Summary");
L();
for (const st of STAGES) { const n = liveRows.filter((r) => r.stage === st); if (n.length) L(`- ${ICON[st]} **${st}** (${n.length}): ${n.map((r) => r.c.name).join(", ")}`); }
L();
L("## Live classes");
L();
L("| | Class | Tier | Stage | Logic | Anims | Party copies | Owner | Branch | Notes |");
L("|---|---|---|---|---|---|---|---|---|---|");
for (const r of liveRows) {
  const party = r.c.skills.filter((s) => s.partyOwners.length).length;
  L(`| ${ICON[r.stage]} | ${r.c.name} | ${tierShort(r.c.tier)} | ${r.stage} | ${frac(r.counted.length - r.logicGap.length, r.counted.length)} | ${frac(r.needsAnim.length - r.animGap.length, r.needsAnim.length)} | ${party} | ${cell(r.h.owner)} | ${cell(r.h.branch)} | ${cell(r.h.note)} |`);
}
L();
L("## Prototype classes");
L();
L("Not published to players. Balance pass first; claiming one needs the project lead's OK.");
L();
L("| | Class | Stage | Logic | Anims | Owner | Branch | Notes |");
L("|---|---|---|---|---|---|---|---|");
for (const r of protoRows) L(`| ${ICON[r.stage]} | ${r.c.name} | ${r.stage} | ${frac(r.counted.length - r.logicGap.length, r.counted.length)} | ${frac(r.needsAnim.length - r.animGap.length, r.needsAnim.length)} | ${cell(r.h.owner)} | ${cell(r.h.branch)} | ${cell(r.h.note)} |`);
L();
L("## Shared Heroics");
L();
L("Heroics that are text-only on more than one class sheet. One fix ticks every class listed.");
L();
L("| Heroic | Blocks | Owner |");
L("|---|---|---|");
for (const [n, v] of sharedRows) L(`| ${n} | ${[...v].sort().join(", ")} | ${cell((hand.sharedHeroics || {})[n]?.owner)} |`);
L();
L("## Per-class gaps");
L();
for (const r of [...liveRows, ...protoRows]) {
  const notCounted = r.c.skills.filter((s) => s.bucket === "notCounted");
  const deferred = r.c.skills.filter((s) => s.bucket === "deferred");
  if (!r.logicGap.length && !r.animGap.length && !notCounted.length && !deferred.length) continue;
  const nm = (s) => s.name + (s.heroic ? " (H)" : "") + (sharedNames.has(s.name) ? " *(shared)*" : "");
  L(`### ${r.c.name} · ${r.stage}`);
  if (r.logicGap.length) L(`- [ ] Logic: ${r.logicGap.map(nm).join(", ")}`);
  if (r.animGap.length) L(`- [ ] Anims: ${r.animGap.map((s) => nm(s) + (s.partyAnimOnly.length ? ` *(only ${s.partyAnimOnly.join("/")}'s copy has one)*` : "")).join(", ")}`);
  if (notCounted.length) L(`- Not counted (narrative/GM): ${notCounted.map(nm).join(", ")}`);
  if (deferred.length) L(`- Counted under another class: ${deferred.map((s) => nm(s) + " → " + COUNT_ONLY_IN[s.name].class).join(", ")}`);
  L();
}
const md = out.join("\n");

if (args.includes("--check")) {
  // a CRLF checkout of TRACKER.md is not "stale"
  const cur = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, "utf8") : "";
  if (cur.replace(/\r\n/g, "\n") !== md) { console.error("TRACKER.md is stale: run node tools/class-audit/bin/class-audit.js"); process.exit(1); }
  console.log("TRACKER.md is current."); process.exit(0);
}
fs.mkdirSync(DOCS, { recursive: true });
fs.writeFileSync(OUT_FILE, md);
const count = (st) => liveRows.filter((r) => r.stage === st).length;
console.log(`Wrote ${path.relative(ROOT, OUT_FILE)}: ${liveRows.length} live classes (${STAGES.map((s) => count(s) ? `${s} ${count(s)}` : "").filter(Boolean).join(", ")}), ${protoRows.length} prototypes, ${sharedRows.length} shared Heroics.`);
