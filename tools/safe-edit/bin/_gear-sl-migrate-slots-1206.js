#!/usr/bin/env node
"use strict";
// 2026-12-06 gear skill level, Part 2b for the SAVE SLOTS: the same transform as _gear-sl-migrate-1206.js,
// applied to every item list a slot carries (partyData, partyActorData = the stash, npcData, shopInventoryData).
// A slot load writes these lists over the world's items, so an unpatched slot would bring back old-format items.
//   - gear with no "+N" for its stored skill → add the "<Skill> SL+L" effect (inline). When the same actor's
//     same gear in the WORLD already got one (Part 2b world run), that effect is reused (same id), so
//     slot and world agree; else a fresh one. disabled = the slot's own equip state.
//   - the stored copy's level → "0".
// Idempotent. Refuses a slot whose bytes changed since the 12-06 backup (save-backups/2026-12-06-gear-sl)
// unless a fresh backup is taken (it takes one: slot-N.pre-2b.json).
// GAME CLOSED.  node tools/safe-edit/bin/_gear-sl-migrate-slots-1206.js [--apply] [--slots 1,3]
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { openCollection } = require("../lib/db");
const { assertGameClosed } = require("../lib/lock");
const { newDocId } = require("../lib/edit");

const APPLY = process.argv.includes("--apply");
const si = process.argv.indexOf("--slots");
const SLOTS = si > 0 ? process.argv[si + 1].split(",").map(Number) : [1, 2, 3];
const NS = "fabula-ultima-companion";
const SLB_PREFIX = `flags.${NS}.skill_level_bonus_`;
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const DATA = path.join(__dirname, "..", "..", "..");
const SAVES = path.join(DATA, "worlds", "fabula-ultima-2", "fu-saves");
const BACKUP = path.join(DATA, "save-backups", "2026-12-06-gear-sl");

const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const isSkill = (d) => String(d?.system?.props?.skill_type ?? "").trim() !== "";
const isGear = (d) => GEAR.has(String(d?.system?.props?.item_type ?? "").trim().toLowerCase());
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function freshEffect(copy, L) {
  const now = Date.now();
  return {
    name: `${copy.name} SL+${L}`, img: copy.img ?? "icons/svg/upgrade.svg", description: "", type: "base", system: {},
    changes: [{ key: SLB_PREFIX + slugOf(copy.name), mode: 2, value: `\${isEquipped ? ${L} : 0}$`, priority: null }],
    disabled: false,
    duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
    origin: null, tint: "#ffffff", transfer: true, statuses: [],
    flags: { [NS]: { hidden: true, gearSkillGrant: true } },
    _id: newDocId(), sort: 0,
    _stats: { compendiumSource: null, duplicateSource: null, coreVersion: "12.343", systemId: "custom-system-builder", systemVersion: "4.8.5", createdTime: now, modifiedTime: now, lastModifiedBy: null },
  };
}

(async () => {
  assertGameClosed();
  const db = await openCollection("actors");
  const worldGrant = async (aid, gearId, key) => {
    for await (const [, v] of db.iterator({ gte: `!actors.items.effects!${aid}.${gearId}.`, lt: `!actors.items.effects!${aid}.${gearId}.~` })) {
      if (v?.flags?.[NS]?.gearSkillGrant && (v.changes ?? []).some((c) => c.key === key)) return v;
    }
    return null;
  };
  const summary = [];
  try {
    for (const n of SLOTS) {
      const F = path.join(SAVES, `slot-${n}.json`);
      const raw = fs.readFileSync(F);
      const j = JSON.parse(raw.toString("utf8"));
      const lists = [];
      for (const [k, a] of Object.entries(j.data?.partyData ?? {})) lists.push({ where: `partyData ${a.name ?? k}`, aid: k.replace(/^Actor\./, ""), items: a.items });
      if (j.data?.partyActorData?.items) lists.push({ where: "partyActorData (stash)", aid: String(j.data.partyActorData.uuid ?? "").replace(/^Actor\./, ""), items: j.data.partyActorData.items });
      for (const [k, a] of Object.entries(j.data?.npcData ?? {})) lists.push({ where: `npcData ${a.name ?? k}`, aid: k.replace(/^Actor\./, ""), items: a.items });
      for (const [k, a] of Object.entries(j.data?.shopInventoryData ?? {})) lists.push({ where: `shop ${a.name ?? k}`, aid: k.replace(/^Actor\./, ""), items: a.items });
      const s = { slot: n, added: 0, reused: 0, fresh: 0, zeroed: 0, already: 0, reordered: 0, lists: [] };
      for (const L0 of lists) {
        if (!Array.isArray(L0.items)) continue;
        const byId = new Map(L0.items.map((x) => [x?._id, x]));
        const groups = new Map();
        for (const x of L0.items) {
          if (!isSkill(x)) continue;
          const c = String(x.system?.container ?? "").trim();
          const g = byId.get(c);
          if (!c || !g || !isGear(g)) continue;
          const k = `${c}|${slugOf(x.name)}`;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(x);
        }
        const done = [];
        for (const [k, copies] of groups) {
          const [gid, slug] = k.split("|");
          const gear = byId.get(gid);
          const key = SLB_PREFIX + slug;
          if (!Array.isArray(gear.effects)) gear.effects = [];
          if (gear.effects.some((e) => typeof e === "object" && (e.changes ?? []).some((c) => c.key === key))) s.already++;
          else {
            const lv = Number(copies[0].system?.props?.level);
            const L = Number.isFinite(lv) && lv > 0 ? lv : 1;
            const w = await worldGrant(L0.aid, gid, key);
            const okReuse = w && (w.changes ?? []).some((c) => c.key === key && c.value === `\${isEquipped ? ${L} : 0}$`);
            const fx = okReuse ? JSON.parse(JSON.stringify(w)) : freshEffect(copies[0], L);
            fx.disabled = gear.system?.props?.isEquipped !== true;
            gear.effects.push(fx);
            s.added++; okReuse ? s.reused++ : s.fresh++;
            done.push(`${gear.name}/${copies[0].name} +${L}${okReuse ? "" : " (new id)"}`);
          }
          for (const c of copies) if (String(c.system?.props?.level ?? "").trim() !== "0") { c.system.props.level = "0"; s.zeroed++; }
        }
        if (done.length) s.lists.push(`${L0.where}: ${done.join(", ")}`);
        // effects in the world's order (a gear holding two skills got its two grants in doc order in the
        // world, list order here): same ids, so only the order is aligned — keeps slotdiff clean.
        for (const gid of new Set([...groups.keys()].map((k) => k.split("|")[0]))) {
          const gear = byId.get(gid);
          let wdoc = null;
          try { wdoc = await db.get(`!actors.items!${L0.aid}.${gid}`); } catch { /* not in the world */ }
          const order = wdoc?.effects ?? [];
          const ids = (gear.effects ?? []).map((e) => e?._id);
          if (!order.length || ids.length !== order.length || !ids.every((id) => order.includes(id))) continue;
          if (ids.every((id, i) => id === order[i])) continue;
          gear.effects.sort((a, b) => order.indexOf(a._id) - order.indexOf(b._id));
          s.reordered++;
        }
      }
      summary.push(s);
      console.log(`slot ${n}: +${s.added} effects (${s.reused} same id as world, ${s.fresh} new), ${s.zeroed} copies -> "0", ${s.already} already, ${s.reordered} reordered like the world`);
      for (const l of s.lists) console.log("   " + l.slice(0, 260));
      if (!APPLY || (!s.added && !s.zeroed && !s.reordered)) continue;
      // backup: the 12-06 copy if the slot is unchanged since, else a fresh one
      const bak = path.join(BACKUP, `slot-${n}.json`);
      if (!(fs.existsSync(bak) && sha(fs.readFileSync(bak)) === sha(raw))) {
        const fresh = path.join(BACKUP, `slot-${n}.pre-2b.json`);
        fs.writeFileSync(fresh, raw);
        console.log(`   slot ${n} changed since the 12-06 backup: fresh backup ${fresh}`);
      } else console.log(`   backup: ${bak} (byte-identical)`);
      const pretty = raw.slice(0, 3).toString().startsWith("{\n") || raw.slice(0, 4).toString().startsWith("{\r\n");
      fs.writeFileSync(F, pretty ? JSON.stringify(j, null, 2) : JSON.stringify(j));
      console.log(`   written slot-${n}.json`);
    }
  } finally { await db.close(); }
  fs.writeFileSync(path.join(BACKUP, APPLY ? "slots-applied.json" : "slots-dry-run.json"), JSON.stringify(summary, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
