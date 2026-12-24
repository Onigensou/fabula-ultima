// Elemental Talismans (2026-12-25, feat/elemental-talismans): 8 Uncommon accessories,
// "You deal 10% more <Element> damage", stacking, accessory roulettes only. Runner only.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-talisman --port 30192 --code feat/elemental-talismans --eval <this> --dump <out>
// Dragonslayer only (the Training Ground fixtures and the "- Accessory" tables live there).
const NS = "fabula-ultima-companion";
const KEY = "2026-12-25-elemental-talismans";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const safe = async (name, fn) => { try { await fn(); } catch (e) { out.errors.push(`${name}: ${String(e?.stack ?? e).slice(0, 700)}`); ok(name, false, "threw"); } };
const EL = ["fire", "ice", "air", "earth", "bolt", "light", "dark", "poison"];
const ID = { fire: "ElemTalismFire01", ice: "ElemTalismIce001", air: "ElemTalismAir001", earth: "ElemTalismEarth1",
  bolt: "ElemTalismBolt01", light: "ElemTalismLight1", dark: "ElemTalismDark01", poison: "ElemTalismPoisn1" };
const ledger = () => JSON.stringify(game.settings.get(NS, "appliedMigrations") ?? []);
for (let i = 0; i < 600 && !ledger().includes(KEY); i++) await wait(500);
await wait(1000);
const strip = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ── 1. items ─────────────────────────────────────────────────────────────────
await safe("items", async () => {
  out.items = Object.fromEntries(EL.map((el) => {
    const d = game.items.get(ID[el]), p = d?.system?.props ?? {};
    return [el, { name: d?.name, type: p.item_type, rar: p.item_rarity, cost: p.item_cost, isSet: p.isSet, folder: d?.folder?.name,
      forge: /forge-vtt.*Ys\//.test(d?.img ?? ""), text: strip(p.description), flavor: strip(p.flavor_text),
      link: d ? fromUuidSync(p.description.match(/data-uuid="([^"]+)"/)?.[1] ?? "")?.name : null,
      aes: d?.effects?.map((e) => `${e.transfer}|${e.disabled}|${e.changes.map((c) => `${c.key}:${c.mode}:${c.value}`).join(",")}`),
      def: p.item_def_bonus, mdef: p.item_mdef_bonus }];
  }));
  const I = out.items;
  ok("8 items, named <Element> Talisman", EL.every((el) => I[el].name === `${cap(el)} Talisman`), EL.map((el) => I[el].name));
  ok("accessory, Uncommon, 1000z, no set, DEF/MDEF 0, Forge Ys icon, folder Accessories",
    EL.every((el) => { const x = I[el]; return x.type === "accessory" && x.rar === "Uncommon" && x.cost === "1000" && !x.isSet && x.def === "0" && x.mdef === "0" && x.forge && x.folder === "Accessories"; }), I);
  ok("one AE each: damage_outgoing_percentage_<el> ADD ${isEquipped ? 10 : 0}$, transfer",
    EL.every((el) => I[el].aes?.length === 1 && I[el].aes[0] === `true|false|damage_outgoing_percentage_${el}:2:\${isEquipped ? 10 : 0}$`), EL.map((el) => I[el].aes));
  ok("text + element link + flavor", EL.every((el) => I[el].text === `You deal 10% more ${cap(el)} damage.` && I[el].link === cap(el) && I[el].flavor.length > 10), EL.map((el) => I[el].text));
  ok("no shop sells them", !game.actors.some((a) => JSON.stringify(a.flags?.[NS]?.shopRoster ?? {}).includes("ElemTalism")));
});

// ── 2. tables ────────────────────────────────────────────────────────────────
await safe("tables", async () => {
  const TAB = { "86Lj4WaVPFkt286A": 15.4, CRGj5HutohiPQnl1: 28.6, h2UugZ9iirGWux94: 36.4, jlDJQx6WUtsw7npK: 22.2, oDiuDJRoayGJwr1L: 20, uy9NYXCJlJftNUhl: 36.4 };
  const ids = Object.values(ID);
  out.tables = {};
  let good = true;
  for (const [tid, want] of Object.entries(TAB)) {
    const t = game.tables.get(tid);
    const nums = t.results.contents.flatMap((r) => { const a = []; for (let n = r.range[0]; n <= r.range[1]; n++) a.push(n); return a; });
    const max = Math.max(...nums);
    const full = nums.length === max && new Set(nums).size === max;
    const tal = t.results.filter((r) => ids.includes(r.documentId));
    const old = t.results.filter((r) => !ids.includes(r.documentId));
    const share = +(tal.reduce((s, r) => s + r.weight, 0) / max * 100).toFixed(1);
    const row = { formula: t.formula, rows: t.results.size, full, tal: tal.length, talW: [...new Set(tal.map((r) => r.weight))], oldW: [...new Set(old.map((r) => r.weight))], share, flag: t.getFlag(NS, "elementalTalismans") };
    out.tables[t.name] = row;
    if (!(t.formula === `1d${max}` && full && row.tal === 8 && ids.every((id) => tal.filter((r) => r.documentId === id).length === 1)
      && row.talW.join() === "1" && row.oldW.join() === "2" && share === want && row.flag === "doubled")) good = false;
  }
  ok("6 accessory tables: 8 rows weight 1, old rows weight 2, no gaps, formula 1d<total>", good, out.tables);
  const ow = game.tables.get("YrnoWmGa1FLR2PV0");
  ok("Overworld - Accessory untouched (empty)", ow && ow.results.size === 0 && !ow.getFlag(NS, "elementalTalismans"), ow?.formula);
  let hits = 0; const N = 1000; const t = game.tables.get("h2UugZ9iirGWux94");
  for (let i = 0; i < N; i++) { const r = await t.roll(); if (ids.includes(r.results[0]?.documentId)) hits++; }
  out.fafnirShare = hits / N * 100;
  ok("Fafnir Castle rolls: Talisman share near 36.4%", Math.abs(out.fafnirShare - 36.4) < 5, out.fafnirShare);
});

// ── 3. real Battle Director damage ───────────────────────────────────────────
await safe("damage", async () => {
  const T = FUCompanion.api.test;
  const fx = await T.getDirectorTestFixtures();
  const scene = game.scenes.get(fx.scene.id);
  const src = (await fromUuid(fx.caster.actorUuid)).toObject(); delete src._id; src.name = "Talisman Check Caster";
  const caster = await Actor.create(src);
  const enemy = await fromUuid(fx.enemy.actorUuid);
  const madeTok = [];
  const tok = async (a, x) => { const td = await a.getTokenDocument({ x, y: 500 }); const [d] = await scene.createEmbeddedDocuments("Token", [td.toObject()]); madeTok.push(d); return d; };
  const ct = await tok(caster, 400), et = await tok(enemy, 800);
  const borrow = async (uuid) => { const s = (await fromUuid(uuid)).toObject(); const [d] = await caster.createEmbeddedDocuments("Item", [s]); return d; };
  const fireBolt = await borrow("Item.C6FXZJQz0HqM6ASo");
  const thunder = await borrow("Item.eMFnmNlwEks944Vk");
  const { applyEquipmentSwap } = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
  const EG = await import(`/modules/${NS}/scripts/shared/equipped-gear.js`);
  const base = { main: EG.wornItem(caster, "main")?.id ?? null, off: EG.wornItem(caster, "off")?.id ?? null };
  const equip = (a1, a2) => applyEquipmentSwap(caster, { main: base.main, off: base.off, accessory1: a1?.id ?? null, accessory2: a2?.id ?? null });
  // new gear is quieted by armor-equip-gate a moment after it lands: let it settle before equipping
  const add = async (el) => { const s = game.items.get(ID[el]).toObject(); delete s._id; const [d] = await caster.createEmbeddedDocuments("Item", [s]); await wait(800); return d; };
  const pct = (el) => Number(caster.system.props[`damage_outgoing_percentage_${el}`]) || 0;
  const cast = async (item, el) => {
    const r = await T.runDirectorSkillCompute({ skillUuid: item.uuid, casterTokenUuid: ct.uuid, targetTokenUuids: [et.uuid], force: { rA: 6, rB: 6 } });
    const d = r?.summary?.damaged?.[0]; return { pct: pct(el), dmg: d?.amount ?? null, aff: d?.affinity ?? null };
  };
  const atk = async () => {
    const r = await T.runDirectorAttackCompute({ attackerTokenUuid: ct.uuid, targetTokenUuids: [et.uuid], force: { rA: 6, rB: 6 } });
    const d = r?.summary?.damaged?.[0]; return { dmg: d?.amount ?? null, aff: d?.affinity ?? null, el: d?.element ?? null };
  };
  const D = out.damage = {};
  D.none = await cast(fireBolt, "fire");
  const f1 = await add("fire"), f2 = await add("fire");
  D.carried = await cast(fireBolt, "fire");
  await equip(f1, null); D.one = await cast(fireBolt, "fire");
  await equip(f1, f2); D.two = await cast(fireBolt, "fire");
  await equip(null, null); D.off = await cast(fireBolt, "fire");
  await equip(f1, null);
  const [allAe] = await caster.createEmbeddedDocuments("ActiveEffect", [{ name: "CHECK all +10%", changes: [{ key: "damage_outgoing_percentage_all", mode: 2, value: "10" }] }]);
  D.withAll = await cast(fireBolt, "fire");
  await allAe.delete();
  const ice = await add("ice"); await equip(ice, null); D.wrong = await cast(fireBolt, "fire");
  D.vuNone = await cast(thunder, "bolt");
  const b1 = await add("bolt"); await equip(b1, null); D.vuOne = await cast(thunder, "bolt");
  await equip(null, null); D.atkNone = await atk();
  await equip(b1, null); D.atkBoltTal = await atk();
  const [ov] = await caster.createEmbeddedDocuments("ActiveEffect", [{ name: "CHECK attack becomes Bolt", changes: [{ key: "override_attack_damage_type", mode: 5, value: "bolt" }] }]);
  await equip(null, null); D.boltAtkNone = await atk();
  await equip(b1, null); D.boltAtkOne = await atk();
  await ov.delete();
  const f = (n, p) => Math.floor(n * (1 + p / 100));
  const b = D.none.dmg;
  ok("carried but not worn: no bonus", D.carried.pct === 0 && D.carried.dmg === b, D.carried);
  ok("1 worn: +10%", D.one.pct === 10 && D.one.dmg === f(b, 10), { base: b, ...D.one });
  ok("2 worn stack: +20%", D.two.pct === 20 && D.two.dmg === f(b, 20), D.two);
  ok("unequipped again: back to base", D.off.pct === 0 && D.off.dmg === b, D.off);
  ok("adds to other damage %: +20%", D.withAll.dmg === f(b, 20), D.withAll);
  ok("wrong element: no bonus", D.wrong.pct === 0 && D.wrong.dmg === b, D.wrong);
  ok("weakness doubles the boosted hit", D.vuNone.aff === "VU" && D.vuOne.pct === 10 && D.vuOne.dmg === f(D.vuNone.dmg / 2, 10) * 2, { none: D.vuNone, one: D.vuOne });
  ok("Physical attack ignores the Talisman", D.atkNone.dmg === D.atkBoltTal.dmg && D.atkNone.el === "Physical", { none: D.atkNone, tal: D.atkBoltTal });
  ok("attack turned Bolt gets +10%", D.boltAtkOne.dmg === f(D.boltAtkNone.dmg / 2, 10) * 2, { none: D.boltAtkNone, one: D.boltAtkOne });
  try { await scene.deleteEmbeddedDocuments("Token", madeTok.map((t) => t.id)); } catch {}
  try { await caster.delete(); } catch {}
});

out.passed = Object.values(out.steps).filter((s) => s.pass).length;
out.total = Object.keys(out.steps).length;
return out;
