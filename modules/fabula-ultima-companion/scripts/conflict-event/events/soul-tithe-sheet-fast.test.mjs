// Bare-Node test: the Soul Tithe status-free sheet never stalls (2026-12-13 stall fix).
//   node scripts/conflict-event/events/soul-tithe-sheet-fast.test.mjs
// 1. Fast path: an owner with NO transient effect is read from its live props, no clone.
// 2. The memo signature ignores what cannot move the status-free value (statuses, HP, charge
//    counters, consumable counts) and still moves on what can (stats, gear, kept AEs), over the
//    REAL party actors from worlds/fabula-ultima-2/_authored-export.
// 3. A capture (the old "prime") never clones, during a show or not; the spawn path still can.
// The CSB-level claim (live props == the clone's props when nothing is dropped) needs the real
// engine: tools/snapshot-runner/checks/soul-tithe-sheet-equiv.js proves it in the Snapshot Runner.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hooks = new Map();
globalThis.Hooks = {
  on(name, fn) { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); return fn; },
  off() {}, callAll(name, ...a) { for (const fn of hooks.get(name) ?? []) fn(...a); },
};
globalThis.game = { user: { isGM: true } };
let clones = 0;
class SpyActor {
  constructor(d) { clones++; this.system = { props: { defense: 100, magic_defense: 100, ...(d.__clone ?? {}) } }; }
}
globalThis.CONFIG = { Actor: { documentClass: SpyActor } };

const st = await import("./soul-tithe.js");
const { ownerStatusFreeSheet, primeOwnerSheets, installSheetPrimeHooks, clearOwnerSheetMemo, ownerSheetMemoSize } = st;
let pass = 0, fail = 0;
const ok = (n, c, extra = "") => { if (c) pass++; else { fail++; console.error(`FAIL ${n}${extra ? `  ${extra}` : ""}`); } };
const NS = "fabula-ultima-companion";

// Mirrors of the engine predicates (skill-effects.js needs Foundry globals to import).
const isBuffOrDebuff = (e) => {
  if (!e || e.disabled === true) return false;
  if (String(e.flags?.[NS]?.lifetimeMode ?? "").toLowerCase() === "persistent_counter") return false;
  const t = e.system?.tags; return Array.isArray(t) && (t.includes("buff") || t.includes("debuff"));
};
const isTransient = (e) => {
  const f = e?.flags?.[NS] ?? {};
  if (f.conflictScoped === true) return true;
  if (f.crossScene === true || f.directorPermanent === true) return false;
  if (f.directorAppliedBy) return true;
  const d = e?.duration ?? {};
  if (d.rounds != null || d.turns != null || d.seconds != null) return true;
  return isBuffOrDebuff(e);
};
const preds = { isBuffOrDebuff, isTransient };

// ---- fake Foundry documents built from an export JSON (source = the export) ----
let stamp = 1;
function mkDoc(data, { live = {} } = {}) {
  const fx = (e) => ({ ...e, id: e._id, _source: e, _stats: { ...(e._stats ?? {}), modifiedTime: stamp++ } });
  const items = (data.items ?? []).map(({ __mt, ...i }) => ({
    id: i._id, uuid: `Actor.${data._id}.Item.${i._id}`, _source: i, _stats: { modifiedTime: __mt ?? 0 },
    effects: { contents: (i.effects ?? []).map(fx) },
  }));
  return {
    uuid: `Actor.${data._id}`, id: data._id, name: data.name, documentName: "Actor", _source: data,
    system: { props: { ...data.system.props, defense: 11, magic_defense: 9, ...live } },
    effects: { contents: (data.effects ?? []).map(fx) }, items: { contents: items },
    toObject: () => structuredClone(data),
  };
}
const slow = (id = "slowStatus000001") => ({ _id: id, name: "Slow", statuses: ["slow"], disabled: false, duration: { rounds: 3 },
  changes: [{ key: "bonus_dex", mode: 2, value: "-2" }], system: { tags: ["debuff"] }, flags: { [NS]: { directorAppliedBy: { skillUuid: "x" } } } });
const marker = { _id: "calledMarker0001", name: "Called", disabled: false, changes: [], flags: { [NS]: { soulCalledMark: true, directorAppliedBy: "x" } } };
const sigOf = (doc) => { clearOwnerSheetMemo(); clones = 0; ownerStatusFreeSheet(doc, { preds, fast: false }); return clones; };

// ---- 1. Fast path on a stub (plumbing) ----
{
  clearOwnerSheetMemo(); clones = 0;
  const base = { _id: "fastA", name: "A", system: { props: { dex_base: 8 } }, effects: [], items: [] };
  const r = ownerStatusFreeSheet(mkDoc(base, { live: { defense: 14.6, magic_defense: 9.4 } }), { preds });
  ok("fast: status-free owner read live, no clone", clones === 0 && r?.def === 15 && r?.mdef === 9, JSON.stringify(r));
  // Negative control: one dropped effect (a CHANGELESS marker even) forces the clone, because AE
  // gates read effect presence (aeWhen / aeBuffDebuffWhen).
  clearOwnerSheetMemo(); clones = 0;
  const r2 = ownerStatusFreeSheet(mkDoc({ ...base, effects: [marker] }, { live: { defense: 14, magic_defense: 9 } }), { preds });
  ok("neg control: a dropped changeless marker takes the clone", clones === 1 && r2?.def === 100, JSON.stringify(r2));
  clearOwnerSheetMemo(); clones = 0;
  const r3 = ownerStatusFreeSheet(mkDoc(base, { live: { defense: "", magic_defense: 9 } }), { preds });
  ok("fast: unreadable live value falls back to the clone", clones === 1 && r3?.def === 100);
  clearOwnerSheetMemo(); clones = 0;
  ownerStatusFreeSheet(mkDoc(base, { live: { defense: 14, magic_defense: 9 } }), { preds, fast: false });
  ok("fast:false always clones (the reference path)", clones === 1);
}

// ---- 2. Real party actors: what moves the signature and what does not ----
const here = path.dirname(fileURLToPath(import.meta.url));
const exportDir = path.resolve(here, "../../../../../worlds/fabula-ultima-2/_authored-export/actors");
const heroes = ["Hina", "Keren", "Blanche", "Zarg"];
const found = {};
for (const f of fs.existsSync(exportDir) ? fs.readdirSync(exportDir) : []) {
  if (!f.endsWith(".json")) continue;
  const raw = fs.readFileSync(path.join(exportDir, f), "utf8");
  if (!raw.includes('"type": "character"')) continue;
  const d = JSON.parse(raw);
  if (d.type === "character" && heroes.includes(d.name) && (d.items?.length ?? 0) > 20) found[d.name] = d;
}
ok("export: all four party heroes found", heroes.every((h) => found[h]), Object.keys(found).join(","));
for (const name of heroes) {
  const src = found[name]; if (!src) continue;
  const fresh = () => structuredClone(src);
  // Memo-driven probe: compute once (clone counted), then ask again with a variant doc.
  const hitAfter = (variant, base = fresh()) => {
    clearOwnerSheetMemo(); clones = 0;
    ownerStatusFreeSheet(mkDoc(base), { preds, fast: false });
    const before = clones;
    ownerStatusFreeSheet(mkDoc(variant), { preds, fast: false });
    return before === 1 && clones === 1;   // true = the variant hit the memo
  };
  const drop0 = st.transientEffectIds(mkDoc(fresh()).effects.contents, preds);
  ok(`${name}: nothing transient at rest (fast path applies)`, drop0.size === 0, [...drop0].join(","));
  ok(`${name}: same doc twice hits`, hitAfter(fresh()));

  { const v = fresh(); v.system.props.current_hp = 1; v.system.props.current_mp = 0; ok(`${name}: HP/MP loss hits`, hitAfter(v)); }
  { const v = fresh(); v.effects.push(slow()); ok(`${name}: a status coming hits`, hitAfter(v)); }
  { const b = fresh(); b.effects.push(slow()); const v = fresh(); v.effects.push(slow("slowStatus000002"), marker);
    ok(`${name}: statuses swapping hits`, hitAfter(v, b)); }
  { const v = fresh(); const e = v.effects.find((x) => !isTransient(x)) ?? null;
    if (e) { e.flags = { ...(e.flags ?? {}), [NS]: { ...(e.flags?.[NS] ?? {}), charges: 99, luckySevenUsedScene: "s" } }; ok(`${name}: a kept AE's charge counter ticking hits`, hitAfter(v)); } }
  { const v = fresh(); const it = v.items.find((i) => "item_quantity" in (i.system?.props ?? {}));
    if (it) { it.system.props.item_quantity = 0; it.__mt = 777; ok(`${name}: a consumable count change hits`, hitAfter(v)); } }
  // Negative controls: real inputs of DEF/MDEF must invalidate.
  { const v = fresh(); v.system.props.dex_base = String(Number(v.system.props.dex_base ?? 8) + 2); ok(`${name}: dex_base change recomputes`, !hitAfter(v)); }
  { const v = fresh(); const it = v.items.find((i) => i.system?.props?.isEquipped === true);
    if (it) { it.system.props.isEquipped = false; it.__mt = 778; ok(`${name}: unequipping gear recomputes`, !hitAfter(v)); } }
  { const v = fresh(); const e = v.effects.find((x) => !isTransient(x));
    if (e) { e.changes = [...(e.changes ?? []), { key: "bonus_defense", mode: 2, value: "1" }]; ok(`${name}: a kept AE change edit recomputes`, !hitAfter(v)); }
    const w = fresh(); const e2 = w.effects.find((x) => !isTransient(x));
    if (e2) { e2.flags = { ...(e2.flags ?? {}), [NS]: { ...(e2.flags?.[NS] ?? {}), roundUp: ["defense"] } }; ok(`${name}: a kept AE roundUp flag recomputes`, !hitAfter(w)); } }
  { const v = fresh(); const it = v.items.find((i) => (i.effects ?? []).some((e) => (e.changes ?? []).length));
    if (it) { const e = it.effects.find((x) => (x.changes ?? []).length); e.disabled = !e.disabled; ok(`${name}: toggling a gear AE recomputes`, !hitAfter(v)); } }
  { const v = fresh(); v.items.pop(); ok(`${name}: losing an item recomputes`, !hitAfter(v)); }

  // Fast path on the real shape: status-free hero -> live read, no clone; then a status -> memo hit.
  clearOwnerSheetMemo(); clones = 0;
  const a = ownerStatusFreeSheet(mkDoc(fresh()), { preds });
  const withSlow = fresh(); withSlow.effects.push(slow());
  const b = ownerStatusFreeSheet(mkDoc(withSlow, { live: { defense: 9, magic_defense: 9 } }), { preds });
  ok(`${name}: status-free read live, then Slowed spawn hits it (0 clones)`, clones === 0 && a?.def === 11 && b?.def === 11 && b?.mdef === 9);
  // Signature cost on the real shape (items cached after the first build).
  const doc = mkDoc(fresh());
  ownerStatusFreeSheet(doc, { preds });
  const t0 = performance.now(); for (let k = 0; k < 20; k++) ownerStatusFreeSheet(doc, { preds }); const per = (performance.now() - t0) / 20;
  ok(`${name}: a steady memo lookup costs < 4 ms (${per.toFixed(2)} ms)`, per < 4);
  console.log(`  ${name}: steady memo lookup ${per.toFixed(2)} ms (${src.items.length} items)`);
}

// Item edit WITHOUT a modifiedTime bump (the runner's stand-in server): the updateItem hook drops
// the cached item signature, so the change is still seen.
if (found.Hina) {
  clearOwnerSheetMemo(); clones = 0;
  const doc = mkDoc(structuredClone(found.Hina));
  ownerStatusFreeSheet(doc, { preds, fast: false });
  const it = doc.items.contents.find((i) => i._source.system?.props?.isEquipped === true);
  it._source.system.props.isEquipped = false;   // in place, same stamp
  Hooks.callAll("updateItem", { ...it, documentName: "Item" });
  ownerStatusFreeSheet(doc, { preds, fast: false });
  ok("stamp-less item edit + updateItem hook recomputes", clones === 2, `clones=${clones}`);
}

// ---- 3. Captures never clone, during a show or not ----
{
  clearOwnerSheetMemo(); clones = 0;
  const src = { _id: "heroC", name: "C", system: { props: { dex_base: 8 } }, effects: [slow()], items: [] };
  const hero = mkDoc(src);
  ok("capture: a status-bearing hero is skipped, no clone", primeOwnerSheets([hero], { preds }) === 0 && clones === 0 && ownerSheetMemoSize() === 0);
  const freeHero = mkDoc({ ...src, _id: "heroD", effects: [] });
  ok("capture: a status-free hero is recorded, no clone", primeOwnerSheets([freeHero], { preds }) === 1 && clones === 0 && ownerSheetMemoSize() === 1);

  // Hooks during a show: AE / item churn on heroes -> debounced captures -> still 0 clones.
  st.setSheetPredicatesForTest(preds);   // what onConflictStart's engineAePredicates() load leaves behind
  installSheetPrimeHooks(() => new Set([hero.uuid, freeHero.uuid]));
  clearOwnerSheetMemo();
  Hooks.callAll("oni:animationStart", { runId: "show" });   // a show starts and never ends here
  for (let k = 0; k < 10; k++) {
    Hooks.callAll("updateActiveEffect", { parent: hero });
    Hooks.callAll("createItem", { parent: freeHero });
    Hooks.callAll("preCreateActiveEffect", { parent: hero });
  }
  await new Promise((r) => setTimeout(r, 600));
  ok("show: 30 hero changes during a show -> 0 clones", clones === 0, `clones=${clones}`);
  ok("show: the captures did run (status-free hero recorded by a hook)", ownerSheetMemoSize() === 1);
  // Negative control: the spawn path for the status-bearing hero with an empty memo DOES clone,
  // so the spy above could have seen one.
  clearOwnerSheetMemo(); clones = 0;
  ownerStatusFreeSheet(hero, { preds });
  ok("neg control: spawn path on a Slowed hero with no memo clones once", clones === 1);
}

console.log(`soul-tithe-sheet-fast: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
