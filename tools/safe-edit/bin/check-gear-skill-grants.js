#!/usr/bin/env node
"use strict";
/**
 * check-gear-skill-grants — guard for the gear skill-level rule (2026-12-06, Part 3).
 *
 * A gear item (accessory / armor / weapon / shield) that gives or raises a skill holds:
 *   - a copy of the skill inside it (system.container = the gear) at level "0": the clickable
 *     vehicle (usable, a menu entry, a reaction card), never an amount;
 *   - ONE "+N" effect on the gear: ADD flags.fabula-ultima-companion.skill_level_bonus_<slug>
 *     `${isEquipped ? N : 0}$` (a hidden "<Skill> SL+N" effect; shape in _gear-sl-migrate-1206.js).
 * The AE gate reads only the "+N" (syntaxExtender-conditionalChangeGate.js, skillLevelParts), so a
 * copy whose gear has no "+N" adds NOTHING (its skill reads 0 / the SL floor), and a copy level
 * other than "0" is a leftover amount nobody reads. This check finds both.
 *
 * Reads the world Items folder, every actor, scene-token deltas and the save slots. Reads COPIES of
 * the stores (never opens the live LevelDB, so no MANIFEST rotation), safe with the game open
 * (an open game may hold unflushed writes: close it for a definitive answer).
 *
 *   node tools/safe-edit/bin/check-gear-skill-grants.js [--world fabula-ultima-2 | --world-dir <path>] [--no-slots] [--json out.json]
 *   exit 0 = clean, 1 = findings, 2 = error
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ClassicLevel } = require("classic-level");
const { WORLDS_DIR, DEFAULT_WORLD } = require("../lib/paths");

const NS = "fabula-ultima-companion";
const SLB_PREFIX = `flags.${NS}.skill_level_bonus_`;
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const WORLD = arg("--world", DEFAULT_WORLD);
const NO_SLOTS = process.argv.includes("--no-slots");
const JSON_OUT = arg("--json", null);

// Same slug as the AE gate's skillLevelSlug.
const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const isSkill = (d) => String(d?.system?.props?.skill_type ?? "").trim() !== "";
const isGear = (d) => GEAR.has(String(d?.system?.props?.item_type ?? "").trim().toLowerCase());

/** One scope (an item list that shares container ids): items Map(id → doc), effectsOf(gear) → AE docs. */
function checkScope(where, items, effectsOf, out) {
  for (const copy of items.values()) {
    if (!isSkill(copy)) continue;
    const cid = String(copy.system?.container ?? "").trim();
    const gear = cid && cid !== "-" ? items.get(cid) : null;
    if (!gear || !isGear(gear)) continue;
    out.copies++;
    const key = SLB_PREFIX + slugOf(copy.name);
    const states = effectsOf(gear).some((e) => (e?.changes ?? []).some((c) => String(c?.key ?? "") === key && Number(c?.mode) === 2));
    if (!states) out.findings.push({ where, gear: gear.name, gearId: gear._id, skill: copy.name, copyId: copy._id, problem: `gear has no "+N" (${key})` });
    if (String(copy.system?.props?.level ?? "").trim() !== "0") out.findings.push({ where, gear: gear.name, gearId: gear._id, skill: copy.name, copyId: copy._id, problem: `copy level ${JSON.stringify(copy.system?.props?.level ?? "")}, expected "0"` });
  }
}

async function readStore(dir) {
  const m = new Map();
  if (!fs.existsSync(dir)) return m;
  const db = new ClassicLevel(dir, { keyEncoding: "utf8", valueEncoding: "json" });
  try { for await (const [k, v] of db.iterator()) m.set(k, v); } finally { await db.close(); }
  return m;
}

/** Group "<prefix><parent ids…>.<id>" keys by their parent path. */
function groupByParent(store, prefix) {
  const g = new Map();
  for (const [k, v] of store) {
    if (!k.startsWith(prefix)) continue;
    const parts = k.slice(prefix.length).split(".");
    const parent = parts.slice(0, -1).join(".");
    if (!g.has(parent)) g.set(parent, new Map());
    g.get(parent).set(v._id, v);
  }
  return g;
}

async function main() {
  const worldDir = arg("--world-dir", null) ?? path.join(WORLDS_DIR, WORLD);
  if (!fs.existsSync(worldDir)) throw new Error(`world not found: ${worldDir}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gear-grants-"));
  const out = { world: WORLD, copies: 0, findings: [] };
  try {
    const store = {};
    for (const c of ["items", "actors", "scenes"]) {
      const src = path.join(worldDir, "data", c);
      const dst = path.join(tmp, c);
      if (fs.existsSync(src)) fs.cpSync(src, dst, { recursive: true });
      for (const lock of ["LOCK"]) fs.rmSync(path.join(dst, lock), { force: true });
      store[c] = await readStore(dst);
    }
    // world Items folder
    const items = new Map();
    for (const [k, v] of store.items) if (k.startsWith("!items!")) items.set(v._id, v);
    const itemFx = (g) => (g.effects ?? []).map((id) => store.items.get(`!items.effects!${g._id}.${id}`)).filter(Boolean);
    checkScope("Items folder", items, itemFx, out);
    // actors
    const names = new Map();
    for (const [k, v] of store.actors) if (k.startsWith("!actors!")) names.set(v._id, v.name);
    for (const [aid, list] of groupByParent(store.actors, "!actors.items!")) {
      const fx = (g) => (g.effects ?? []).map((id) => store.actors.get(`!actors.items.effects!${aid}.${g._id}.${id}`)).filter(Boolean);
      checkScope(`Actor ${names.get(aid) ?? "?"} (${aid})`, list, fx, out);
    }
    // scene-token deltas (unlinked tokens' own items)
    for (const [tok, list] of groupByParent(store.scenes, "!scenes.tokens.delta.items!")) {
      const fx = (g) => (g.effects ?? []).map((id) => typeof id === "object" ? id : store.scenes.get(`!scenes.tokens.delta.items.effects!${tok}.${g._id}.${id}`)).filter(Boolean);
      checkScope(`Token delta ${tok}`, list, fx, out);
    }
    // save slots: item lists with effects inline
    if (!NO_SLOTS) {
      const saves = path.join(worldDir, "fu-saves");
      for (const f of fs.existsSync(saves) ? fs.readdirSync(saves).filter((x) => /^slot-\d+\.json$/.test(x)).sort() : []) {
        const d = JSON.parse(fs.readFileSync(path.join(saves, f), "utf8")).data ?? {};
        const lists = [];
        for (const [k, a] of Object.entries(d.partyData ?? {})) lists.push([`${f} party ${a?.name ?? k}`, a?.items]);
        if (d.partyActorData) lists.push([`${f} stash`, d.partyActorData.items]);
        for (const [k, a] of Object.entries(d.npcData ?? {})) lists.push([`${f} npc ${a?.name ?? k}`, a?.items]);
        for (const [k, a] of Object.entries(d.shopInventoryData ?? {})) lists.push([`${f} shop ${a?.name ?? k}`, a?.items]);
        for (const [where, arr] of lists) {
          if (!Array.isArray(arr)) continue;
          checkScope(where, new Map(arr.filter((x) => x?._id).map((x) => [x._id, x])), (g) => (g.effects ?? []).filter((e) => typeof e === "object"), out);
        }
      }
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  console.log(`gear skill grants (${out.world}): ${out.copies} gear-held skill copies, ${out.findings.length} finding(s)${NO_SLOTS ? " (slots skipped)" : ""}`);
  for (const f of out.findings.slice(0, 60)) console.log(`  ✗ ${f.where}: ${f.gear} / ${f.skill} — ${f.problem}`);
  if (out.findings.length > 60) console.log(`  … ${out.findings.length - 60} more (--json for all)`);
  if (out.findings.length) console.log(`Fix: give the gear ONE "<Skill> SL+N" effect (shape: tools/safe-edit/bin/_gear-sl-migrate-1206.js grantEffect) and set the copy's level to "0".`);
  else console.log("✓ every gear-held skill copy is a level-0 vehicle and its gear states the \"+N\".");
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
  return out.findings.length ? 1 : 0;
}

main().then((code) => process.exit(code)).catch((e) => { console.error(e); process.exit(2); });
