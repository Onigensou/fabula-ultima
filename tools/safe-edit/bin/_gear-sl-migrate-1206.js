#!/usr/bin/env node
"use strict";
// 2026-12-06 gear skill level, Part 2b (user: "proper fix ... backend logic first, then item migration,
// keep a clean backup"). ONE source of truth for what an item adds to a skill: its "+N" effect.
//
// For every skill copy stored INSIDE a gear item (accessory / armor / weapon / shield), in the world
// Items folder AND on every actor:
//   - the gear has no "+N" for that skill → add one effect "<Skill> SL+L", L = the copy's stored level
//     when it is a number above 0, else 1 (blank / 0 → +1, user decision 12-06). Same shape as the
//     Matador Cape's "Provoke SL+1": transfer, ADD flags.fabula-ultima-companion.skill_level_bonus_<slug>
//     `${isEquipped ? L : 0}$`. Flagged hidden (no new party Status page row) + gearSkillGrant.
//   - the copy's own level becomes "0" (a vehicle: usable, but the item's "+N" is the whole amount).
// Idempotent: a gear that already states the "+N" gets no second effect; a copy already at "0" is skipped.
// Scene-token deltas are scanned and reported (never written).
//
// GAME CLOSED.  node tools/safe-edit/bin/_gear-sl-migrate-1206.js            (dry run, prints + report)
//               node tools/safe-edit/bin/_gear-sl-migrate-1206.js --apply    (backs up items + actors, writes)
const fs = require("fs");
const path = require("path");
const { openCollection } = require("../lib/db");
const { assertGameClosed } = require("../lib/lock");
const { snapshotCollection } = require("../lib/backup");
const { newDocId } = require("../lib/edit");

const APPLY = process.argv.includes("--apply");
const NS = "fabula-ultima-companion";
const SLB_PREFIX = `flags.${NS}.skill_level_bonus_`;
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const REPORT_DIR = path.join(__dirname, "..", "..", "..", "save-backups", "2026-12-06-gear-sl");

// Same slug as the AE gate's skillLevelSlug (syntaxExtender-conditionalChangeGate.js).
const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const isSkill = (d) => String(d?.system?.props?.skill_type ?? "").trim() !== "";
const isGear = (d) => GEAR.has(String(d?.system?.props?.item_type ?? "").trim().toLowerCase());
const storedLevel = (d) => {
  const v = d?.system?.props?.level;
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const isZeroLevel = (d) => String(d?.system?.props?.level ?? "").trim() === "0";

function grantEffect(copy, L, { onActor, worn }) {
  const now = Date.now();
  return {
    _id: newDocId(),
    name: `${copy.name} SL+${L}`,
    img: copy.img ?? "icons/svg/upgrade.svg",
    type: "base",
    system: {},
    changes: [{ key: SLB_PREFIX + slugOf(copy.name), mode: 2, value: `\${isEquipped ? ${L} : 0}$`, priority: null }],
    // World masters keep every effect on (like the cape's); on an actor it follows equip state, as
    // equipment-swap / the save loader keep it (transfer = equip-linked).
    disabled: onActor ? !worn : false,
    duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
    description: "",
    origin: null,
    tint: "#ffffff",
    transfer: true,
    statuses: [],
    sort: 0,
    flags: { [NS]: { hidden: true, gearSkillGrant: true } },
    _stats: { compendiumSource: null, duplicateSource: null, coreVersion: "12.343", systemId: "custom-system-builder", systemVersion: "4.8.5", createdTime: now, modifiedTime: now, lastModifiedBy: null },
  };
}

/** Plan one "scope" (the world Items folder, or one actor): docs = Map(id → item doc), aeOf(itemId, aeId) → AE doc. */
async function planScope(where, docs, aeOf) {
  const out = { adds: [], zero: [], dupes: [], already: [] };
  const groups = new Map(); // holderId|slug → [copy]
  for (const d of docs.values()) {
    if (!isSkill(d)) continue;
    const cid = String(d.system?.container ?? "").trim();
    if (!cid || cid === "-") continue;
    const holder = docs.get(cid);
    if (!holder || !isGear(holder)) continue;
    const k = `${cid}|${slugOf(d.name)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d);
  }
  for (const [k, copies] of groups) {
    const [hid, slug] = k.split("|");
    const holder = docs.get(hid);
    // Two copies of one skill in one gear (Adept Fire Wand master: an accidental duplicate) = ONE grant;
    // only one copy is ever active. Blocks the run only if the copies disagree on level.
    if (copies.length > 1) out.dupes.push({ where, gear: holder.name, skill: copies[0].name, n: copies.length, levels: copies.map((c) => c.system?.props?.level ?? ""), same: new Set(copies.map((c) => String(c.system?.props?.level ?? ""))).size === 1 });
    let states = null;
    for (const aeId of holder.effects ?? []) {
      const ae = await aeOf(hid, aeId);
      for (const c of ae?.changes ?? []) if (String(c?.key ?? "") === SLB_PREFIX + slug) states = { effect: ae.name, value: c.value };
    }
    const worn = holder.system?.props?.isEquipped === true;
    if (states) out.already.push({ where, gear: holder.name, skill: copies[0].name, plusN: states.value, stored: copies.map((c) => c.system?.props?.level ?? "") });
    else {
      const n = storedLevel(copies[0]);
      const L = n !== null && n > 0 ? n : 1;
      out.adds.push({ where, holderId: hid, gear: holder.name, worn, skill: copies[0].name, stored: copies[0].system?.props?.level ?? "", L, copyIds: copies.map((c) => c._id) });
    }
    for (const c of copies) if (!isZeroLevel(c)) out.zero.push({ where, id: c._id, gear: holder.name, skill: c.name, from: c.system?.props?.level ?? "" });
  }
  return out;
}

(async () => {
  assertGameClosed();
  const report = { when: new Date().toISOString(), apply: APPLY, items: null, actors: [], deltas: [], totals: {} };

  // ── world Items folder ──
  const itemsDb = await openCollection("items");
  const itemDocs = new Map();
  for await (const [, v] of itemsDb.iterator({ gte: "!items!", lt: "!items!~" })) itemDocs.set(v._id, v);
  const itemAe = async (iid, aeId) => { try { return await itemsDb.get(`!items.effects!${iid}.${aeId}`); } catch { return null; } };
  report.items = await planScope("Items folder", itemDocs, itemAe);
  await itemsDb.close();

  // ── actors ──
  const actorsDb = await openCollection("actors");
  const names = new Map();
  for await (const [, v] of actorsDb.iterator({ gte: "!actors!", lt: "!actors!~" })) names.set(v._id, v.name);
  const byActor = new Map();
  for await (const [k, v] of actorsDb.iterator({ gte: "!actors.items!", lt: "!actors.items!~" })) {
    const aid = k.slice("!actors.items!".length).split(".")[0];
    if (!byActor.has(aid)) byActor.set(aid, new Map());
    byActor.get(aid).set(v._id, v);
  }
  for (const [aid, docs] of byActor) {
    const aeOf = async (iid, aeId) => { try { return await actorsDb.get(`!actors.items.effects!${aid}.${iid}.${aeId}`); } catch { return null; } };
    const p = await planScope(`Actor:${names.get(aid) ?? "?"}#${aid}`, docs, aeOf);
    if (p.adds.length || p.zero.length || p.already.length || p.dupes.length) report.actors.push({ aid, name: names.get(aid), ...p });
  }
  await actorsDb.close();

  // ── scene-token deltas (report only) ──
  const scenesDb = await openCollection("scenes");
  const deltaDocs = new Map();
  for await (const [k, v] of scenesDb.iterator({ gte: "!scenes.tokens.delta.items!", lt: "!scenes.tokens.delta.items!~" })) {
    const tok = k.slice("!scenes.tokens.delta.items!".length).split(".").slice(0, 2).join(".");
    if (!deltaDocs.has(tok)) deltaDocs.set(tok, new Map());
    deltaDocs.get(tok).set(v._id, v);
  }
  await scenesDb.close();
  for (const [tok, docs] of deltaDocs) {
    const p = await planScope(`Token:${tok}`, docs, async () => null);
    if (p.adds.length || p.zero.length) report.deltas.push({ tok, adds: p.adds.length, zero: p.zero.length, list: p.adds.map((a) => `${a.gear}/${a.skill}`) });
  }

  // ── totals ──
  const all = [report.items, ...report.actors];
  const sum = (f) => all.reduce((n, p) => n + p[f].length, 0);
  report.totals = { effectsToAdd: sum("adds"), copiesToZero: sum("zero"), alreadyPlusN: sum("already"), dupes: sum("dupes"), tokenDeltasWithGearSkills: report.deltas.length };
  const byL = {};
  for (const p of all) for (const a of p.adds) byL[`stored ${JSON.stringify(a.stored)} -> +${a.L}`] = (byL[`stored ${JSON.stringify(a.stored)} -> +${a.L}`] ?? 0) + 1;
  report.totals.byLevel = byL;
  console.log(`${APPLY ? "APPLY" : "DRY RUN"}: ${JSON.stringify(report.totals)}`);
  console.log("already stated +N (copy only zeroed):", all.flatMap((p) => p.already).map((a) => `${a.where.replace(/#.*/, "")} / ${a.gear} / ${a.skill} (${a.plusN}, stored ${JSON.stringify(a.stored)})`).join("; "));
  if (sum("dupes")) console.log("duplicate copies of one skill in one gear (one grant, extra copy left in place):", JSON.stringify(all.flatMap((p) => p.dupes)));
  if (report.deltas.length) console.log("TOKEN DELTAS holding gear skills (not written):", JSON.stringify(report.deltas));
  const party = report.actors.filter((a) => a.adds.length || a.zero.length).map((a) => `${a.name}: ${a.adds.map((x) => `${x.gear}/${x.skill} +${x.L}${x.worn ? " (worn)" : ""}`).join(", ") || "-"}`);
  console.log("actors:", party.length);
  for (const line of party) console.log("  " + line);
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const reportPath = path.join(REPORT_DIR, APPLY ? "migration-applied.json" : "migration-dry-run.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 1));
  console.log("report:", reportPath);
  if (!APPLY) return;
  if (all.some((p) => p.dupes.some((d) => !d.same))) throw new Error("duplicate copies disagree on level: decide their amount before applying");

  // ── backups, then write ──
  const bItems = snapshotCollection("items"), bActors = snapshotCollection("actors");
  console.log("backup items:", bItems); console.log("backup actors:", bActors);
  fs.appendFileSync(path.join(REPORT_DIR, "README.md"), `\n## Part 2b migration ${report.when}\nCollection backups (restore with tools/safe-edit lib restoreCollection, game closed):\n- items: ${bItems}\n- actors: ${bActors}\n`);

  async function write(db, plan, keys) {
    const ops = [];
    const holderEdits = new Map(); // holderId → doc
    for (const a of plan.adds) {
      const holder = holderEdits.get(a.holderId) ?? JSON.parse(JSON.stringify(await db.get(keys.item(a.holderId))));
      const copy = await db.get(keys.item(a.copyIds[0]));
      const fx = grantEffect(copy, a.L, { onActor: keys.onActor, worn: a.worn });
      holder.effects = [...(holder.effects ?? []), fx._id];
      holderEdits.set(a.holderId, holder);
      ops.push({ type: "put", key: keys.effect(a.holderId, fx._id), value: fx });
    }
    for (const [hid, holder] of holderEdits) ops.push({ type: "put", key: keys.item(hid), value: holder });
    for (const z of plan.zero) {
      const copy = await db.get(keys.item(z.id));
      copy.system.props.level = "0";
      ops.push({ type: "put", key: keys.item(z.id), value: copy });
    }
    if (ops.length) await db.batch(ops);
    return ops.length;
  }
  const iDb = await openCollection("items");
  try {
    const n = await write(iDb, report.items, { onActor: false, item: (id) => `!items!${id}`, effect: (iid, ae) => `!items.effects!${iid}.${ae}` });
    console.log(`items: ${n} writes`);
  } finally { await iDb.close(); }
  const aDb = await openCollection("actors");
  try {
    let n = 0;
    for (const a of report.actors) n += await write(aDb, a, { onActor: true, item: (id) => `!actors.items!${a.aid}.${id}`, effect: (iid, ae) => `!actors.items.effects!${a.aid}.${iid}.${ae}` });
    console.log(`actors: ${n} writes`);
  } finally { await aDb.close(); }
  console.log("done");
})().catch((e) => { console.error(e); process.exit(1); });
