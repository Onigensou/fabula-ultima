// Orbment Stones (feat/orbment-stones): real-engine check, GM client, canvas off.
// Grant/stack/take, attune with stones (free, used up, source "stone"), mixed
// batch price, refusals, monster drops by rank / flag / setting, Alchemist DOM.
// Run: run.mjs --snapshot snap-orbstones --code feat/orbment-stones --canvas off --eval checks/orbment-stones.js --dump results/orbment-stones.json
const out = { pass: [], fail: [], info: {} };
const ok = (name, cond, detail) => (cond ? out.pass : out.fail).push(detail === undefined ? name : `${name} :: ${JSON.stringify(detail)}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NS = "fabula-ultima-companion";
const base = `/modules/${NS}/scripts/orbment/`;
const C = await import(base + "orbment-const.js");
const W = await import(base + "alchemist-window.js");
const api = globalThis.FUCompanion?.api?.orbment;

ok("api.stones present", !!api?.stones?.of && !!api?.stones?.grant && !!api?.stones?.take && !!api?.stones?.rollDrops);
ok("setting registered", game.settings.settings.has(`${NS}.orbStoneDrops`));

// A party character with a weapon of 2+ sockets and an armour/shield with sockets.
const party = ["Keren", "Hina", "Blanche", "Zarg"].map((n) => game.actors.getName(n)).filter(Boolean);
let pc = null, weapon = null, armor = null;
for (const a of party) {
  const w = a.items.find((i) => C.itemKindOf(i) === "weapon" && C.slotCountOf(i) >= 2);
  const r = a.items.find((i) => ["armor", "shield"].includes(C.itemKindOf(i)) && C.slotCountOf(i) >= 1);
  if (w) { pc = a; weapon = w; armor = r ?? null; break; }
}
out.info.pc = pc?.name; out.info.weapon = weapon?.name; out.info.weaponSockets = weapon ? C.slotCountOf(weapon) : 0; out.info.armor = armor?.name ?? null;
if (!pc) { out.fail.push("no party character with a 2-socket weapon"); return out; }

const stoneRows = (id) => pc.items.filter((i) => i.flags?.[NS]?.orbStone?.id === id);
const zenit = () => Number(pc.system.props.zenit ?? 0) || 0;
ok("starts with no stones", Object.keys(api.stones.of(pc)).length === 0, api.stones.of(pc));

// ── Grant / stack / take ──────────────────────────────────────────────────────
let g = await api.stones.grant(pc, "hunter", 2);
ok("grant ok", g?.ok, g);
await api.stones.grant(pc, "hunter", 1);
ok("hunter = 3", api.stones.of(pc).hunter === 3, api.stones.of(pc));
ok("one stacked row", stoneRows("hunter").length === 1, stoneRows("hunter").length);
const row = stoneRows("hunter")[0];
ok("row is a material", row?.system?.props?.item_type === "material", row?.system?.props?.item_type);
ok("row name", row?.name === "Hunter Stone", row?.name);
ok("row quantity 3", Number(row?.system?.props?.item_quantity) === 3, row?.system?.props?.item_quantity);
out.info.rowDescription = row?.system?.props?.description ?? row?.system?.description ?? null;
// A trade can leave a second row: counts add up, a grant folds them.
await pc.createEmbeddedDocuments("Item", [foundry.utils.duplicate(row.toObject())].map((d) => { delete d._id; d.system.props.item_quantity = 1; return d; }));
ok("two rows count 4", api.stones.of(pc).hunter === 4, api.stones.of(pc));
await api.stones.grant(pc, "hunter", 0 + 1);
ok("grant folds rows", stoneRows("hunter").length === 1 && api.stones.of(pc).hunter === 5, { rows: stoneRows("hunter").length, n: api.stones.of(pc).hunter });
let t = await api.stones.take(pc, { hunter: 99 });
ok("take too many refused", !t?.ok && api.stones.of(pc).hunter === 5, t);
t = await api.stones.take(pc, { hunter: 2 });
ok("take 2 → 3", t?.ok && api.stones.of(pc).hunter === 3, api.stones.of(pc));

// ── Attune with a stone ───────────────────────────────────────────────────────
const z0 = zenit();
let r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "hunter" }], mode: "shop" });
ok("stone attune ok", r?.ok, r);
const s0 = C.readOrbment(weapon).slots[0];
ok("slot 0 is Hunter from a stone", s0?.id === "hunter" && s0?.source === "stone" && !!s0?.param && [2, 3, 5].includes(s0?.value), s0);
ok("stone attune cost 0", r?.cost === 0 && zenit() === z0, { cost: r?.cost, z0, z: zenit() });
ok("stone used up", api.stones.of(pc).hunter === 2, api.stones.of(pc));
ok("result names the stone", r?.results?.[0]?.stone === "hunter", r?.results?.[0]);

// Mixed batch: stone on 0, Rough grade on 1 → only the Rough price.
await pc.update({ "system.props.zenit": Math.max(z0, 5000) });
const z1 = zenit();
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "hunter" }, { index: 1, grade: "rough" }], mode: "shop" });
ok("mixed attune ok", r?.ok, r);
ok("mixed charges grade only", r?.ok && r.cost > 0 && zenit() === z1 - r.cost, { cost: r?.cost, z1, z: zenit() });
ok("mixed stone used", api.stones.of(pc).hunter === 1, api.stones.of(pc));
const sl = C.readOrbment(weapon).slots;
ok("mixed: no duplicate result", !(sl[0] && sl[1] && sl[0].id === sl[1].id && sl[0].param === sl[1].param), sl);
out.info.mixedResults = r?.results?.map((x) => ({ i: x.index, stone: x.stone, grade: x.grade, now: x.now?.label }));

// ── Refusals (nothing spent) ──────────────────────────────────────────────────
const zr = zenit(), hr = api.stones.of(pc).hunter;
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "piercing" }], mode: "shop" });
ok("not_enough_stones", r?.reason === "not_enough_stones", r);
if (armor) {
  r = await api.attune({ itemUuid: armor.uuid, slots: [{ index: 0, stone: "hunter" }], mode: "shop" });
  ok("hunter on armour: stone_wrong_gear", r?.reason === "stone_wrong_gear", r);
}
await api.stones.grant(pc, "multi", 2);
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "multi" }, { index: 1, stone: "multi" }], mode: "shop" });
ok("two Multi on one weapon: stone_wont_fit", r?.reason === "stone_wont_fit", r);
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "no_such_orb" }], mode: "shop" });
ok("unknown stone: bad_stone", r?.reason === "bad_stone", r);
ok("refusals spent nothing", zenit() === zr && api.stones.of(pc).hunter === hr && api.stones.of(pc).multi === 2, { z: zenit(), zr, st: api.stones.of(pc) });
out.info.failTexts = ["not_enough_stones", "stone_wont_fit"].map((reason) => { try { return globalThis.FUCompanion?.api?.orbment?.attuneFailText?.({ reason, stone: "hunter" }) ?? null; } catch { return null; } });

// Multi on one socket works, and then Multi can't go on another socket.
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 0, stone: "multi" }], mode: "shop" });
ok("multi stone ok", r?.ok && C.readOrbment(weapon).slots[0]?.id === "multi", r);
r = await api.attune({ itemUuid: weapon.uuid, slots: [{ index: 1, stone: "multi" }], mode: "shop" });
ok("second Multi refused while one is kept", r?.reason === "stone_wont_fit", r);
ok("multi left 1", api.stones.of(pc).multi === 1, api.stones.of(pc));

// ── Monster drops ─────────────────────────────────────────────────────────────
const partyIds = new Set(party.map((a) => a.id));
const mons = game.actors.filter((a) => !partyIds.has(a.id) && !a.hasPlayerOwner && !/^(_|Current_Game|Global_Database)/.test(a.name) && Number(a.system?.props?.level ?? 0) > 0 && a.prototypeToken?.disposition === -1).slice(0, 3);
out.info.monsters = mons.map((m) => m.name);
if (mons.length >= 2) {
  const before = JSON.stringify(party.map((a) => api.stones.of(a)));
  const seq = (vals) => { let k = 0; return () => vals[k++ % vals.length]; };
  let d = await api.stones.rollDrops([{ actor: mons[0], rank: "soldier" }], party, { rng: () => 0.99 });
  ok("soldier with high roll drops nothing", Array.isArray(d) && d.length === 0, d);
  ok("no stone granted", JSON.stringify(party.map((a) => api.stones.of(a))) === before);
  d = await api.stones.rollDrops([{ actor: mons[0], rank: "elite" }, { actor: mons[1], rank: "elite" }], party, { rng: () => 0.99 });
  ok("two elites always drop 2 stones", d.reduce((n, x) => n + x.qty, 0) === 2, d);
  ok("elite drop rows carry name+img+uuid", d.every((x) => x.name?.endsWith("Stone") && x.img && x.uuid && x.actorId), d);
  out.info.eliteDrops = d.map((x) => `${game.actors.get(x.actorId)?.name}: ${x.qty}x ${x.name}`);
  d = await api.stones.rollDrops([{ actor: mons[0], rank: "champion" }], party, { rng: seq([0.0, 0.99, 0.5, 0.5]) });
  ok("champion drops 1", d.length === 1 && d[0].qty === 1, d);
  out.info.championTopTier = d.map((x) => x.name);
  await mons[0].setFlag(NS, "orbStoneDrop", false);
  d = await api.stones.rollDrops([{ actor: mons[0], rank: "champion" }], party);
  ok("flag false = no drop", d.length === 0, d);
  await mons[0].setFlag(NS, "orbStoneDrop", ["piercing"]);
  d = await api.stones.rollDrops([{ actor: mons[0], rank: "elite" }], party);
  ok("flag list = only that stone", d.length === 1 && d[0].id === "piercing", d);
  await mons[0].unsetFlag(NS, "orbStoneDrop");
  await game.settings.set(NS, "orbStoneDrops", false);
  d = await api.stones.rollDrops([{ actor: mons[1], rank: "elite" }], party);
  ok("setting off = no drop", d.length === 0, d);
  await game.settings.set(NS, "orbStoneDrops", true);
} else out.fail.push("no monsters in snapshot");

// ── Alchemist window DOM ──────────────────────────────────────────────────────
// Clear weapon sockets 0/1 picture: keep whatever is there; reset stones to a known set.
await api.stones.take(pc, api.stones.of(pc));
await api.stones.grant(pc, "hunter", 2);
await api.stones.grant(pc, "vitality_up", 1);         // armour-only → "fits other gear"
const win = W.AlchemistWindow.open(pc.uuid);
await wait(300);
win._actor = pc; win._cat = "weapon"; win._itemId = weapon.id; win._slot = 1; win._render();
await wait(100);
const root = document.getElementById(win._el?.id ?? "") ?? win._el;
const q = (s) => root?.querySelector(s);
const qa = (s) => [...(root?.querySelectorAll(s) ?? [])];
ok("window open", !!root);
ok("pouch header", /Your Orbment Stones/.test(root?.textContent ?? "") && /no fee · used up/.test(root?.textContent ?? ""));
const tiles = qa(".fu-aw-ostone");
out.info.tiles = tiles.map((b) => ({ g: b.dataset.grade, dis: b.disabled, txt: b.textContent.replace(/\s+/g, " ").trim() }));
ok("weapon pouch shows Hunter only", tiles.length === 1 && tiles[0].dataset.grade === "stone:hunter", out.info.tiles);
ok("hunter tile enabled ×2", tiles[0] && !tiles[0].disabled && /×2/.test(tiles[0].textContent), out.info.tiles);
ok("other-gear line", /1 more stone fits other gear\./.test(root?.textContent ?? ""), [...qa(".fu-aw-more")].map((e) => e.textContent));
tiles[0]?.click();
await wait(100);
ok("placed on slot 1", win._placedFor(weapon)[1] === "stone:hunter", win._placedFor(weapon));
// Selection moved on; go back to slot 1 to see the narrowed pool.
win._slot = 1; win._render(); await wait(50);
ok("pool narrowed to Hunter", /Always Hunter\. Which one and how strong are rolled\./.test(q(".fu-aw-pool-hint")?.textContent ?? ""), q(".fu-aw-pool-hint")?.textContent);
const entries = qa(".fu-aw-pool .fu-aw-entry").length;
out.info.hunterPoolRows = entries;
ok("pool rows = free species", entries >= 1 && entries <= 8, entries);
const btn = q(".fu-aw-attune");
ok("attune total 0 + enabled", btn && !btn.disabled && /\b0\b/.test(q(".fu-aw-attune .fu-aw-price")?.textContent ?? ""), btn?.textContent);
ok("tile now ×1", /×1/.test(q(".fu-aw-ostone")?.textContent ?? ""), q(".fu-aw-ostone")?.textContent);
const zw = zenit();
btn?.click();
await wait(2600);
const res = qa(".fu-aw-res");
out.info.resultRows = res.map((e) => e.textContent.replace(/\s+/g, " ").trim());
ok("result row names Hunter Stone", res.length === 1 && /Hunter Stone/.test(res[0].textContent), out.info.resultRows);
ok("window attune free + used stone", zenit() === zw && api.stones.of(pc).hunter === 1, { z: zenit(), zw, st: api.stones.of(pc) });
ok("slot 1 is Hunter", C.readOrbment(weapon).slots[1]?.id === "hunter" && C.readOrbment(weapon).slots[1]?.source === "stone", C.readOrbment(weapon).slots[1]);
// Last Hunter Stone: place it, then the tile shows ×0 and is disabled on another socket.
win._slot = 0; win._render(); await wait(50);
q(".fu-aw-ostone")?.click(); await wait(50);
const t2 = q(".fu-aw-ostone");
ok("last stone placed → tile disabled elsewhere", t2?.disabled && /×0/.test(t2?.textContent ?? ""), t2?.outerHTML?.slice(0, 200));
// Socket view shows the typed badge.
out.info.typedBadges = qa(".is-typed").length;
ok("socket has typed stone badge", qa(".has-stone").length >= 1, qa(".has-stone").length);
W.AlchemistWindow.close();
await wait(100);

// Empty pouch text.
await api.stones.take(pc, api.stones.of(pc));
const win2 = W.AlchemistWindow.open(pc.uuid); await wait(300);
win2._actor = pc; win2._itemId = weapon.id; win2._render(); await wait(50);
ok("empty pouch text", /None yet\. Monsters drop them\./.test(win2._el?.textContent ?? ""));
W.AlchemistWindow.close();

// ── Text: banner phrase + map line ────────────────────────────────────────────
const D = await import(base + "orbment-stone-drops.js");
out.info.mapLines = [
  D.stoneLine({ name: "Hunter Stone", qty: 1, uuid: "Actor.x.Item.y" }, "Keren"),
  D.stoneLine({ name: "Aegis Stone", qty: 1, uuid: null }, "Zarg"),
  D.stoneLine({ name: "Hunter Stone", qty: 2, uuid: "Actor.x.Item.y" }, "Hina"),
];
ok("map line a", out.info.mapLines[0] === "{w:Keren} obtained a {it:Actor.x.Item.y|Hunter Stone}!", out.info.mapLines[0]);
ok("map line an", out.info.mapLines[1] === "{w:Zarg} obtained an {w:Aegis Stone}!", out.info.mapLines[1]);
ok("map line plural", out.info.mapLines[2] === "{w:Hina} obtained 2 {it:Actor.x.Item.y|Hunter Stone}s!", out.info.mapLines[2]);
// The banner while the socket spins names the stone (shown on this client via announce).
{
  const texts = [];
  for (const grades of [["stone:hunter"], ["stone:hunter", "stone:hunter"], ["stone:hunter", "rough"], ["stone:hunter", "stone:multi"]]) {
    const opId = foundry.utils.randomID();
    api.feedback.announce({ kind: "attuning", opId, actorName: "Keren", itemName: "Dagger", itemUuid: "", itemRarity: "Rare", grades });
    await wait(200);
    texts.push([...document.querySelectorAll(".oni-ofb-card:not(.out)")].map((e) => e.textContent.replace(/\s+/g, " ").trim()).pop() ?? "");
    api.feedback.announce({ kind: "cancel", opId });
    await wait(900);
  }
  out.info.banners = texts;
  ok("banner: a Hunter Stone", /with a Hunter Stone/.test(texts[0]), texts[0]);
  ok("banner: 2 Hunter Stones", /with 2 Hunter Stones/.test(texts[1]), texts[1]);
  ok("banner: mixed mentions both", /Hunter/.test(texts[2]) && /Rough/i.test(texts[2]), texts[2]);
  ok("banner: two kinds", /Hunter and Multi/.test(texts[3]), texts[3]);
}

// ── Shop Sell window never lists a stone (0 z, can't be bought back) ──────────
{
  const { ShopSellApp } = await import(`/modules/${NS}/scripts/shop-system/shopSell-app.js`);
  await api.stones.grant(pc, "hunter", 1);
  const st = stoneRows("hunter")[0];
  const herb = pc.items.find((i) => !i.flags?.[NS]?.orbStone && ["consumable", "material"].includes(String(i.system?.props?.item_type)) && Number(i.system?.props?.item_quantity) > 0);
  ok("sell window hides stones", ShopSellApp._isShowable(st) === false);
  ok("sell window still lists other items", !herb || ShopSellApp._isShowable(herb) === true, herb?.name);
}

// ── Save / load rolls stones back (partyData extractor, as a slot load runs it) ──
{
  const SS = globalThis.SaveSystem;
  const ex = SS?.getExtractors?.().find((e) => e.key === "partyData");
  const ctx = await SS?.Core?.buildContext?.();
  out.info.saveMembers = (ctx?.memberUuids ?? []).map((u) => fromUuidSync(u)?.name);
  if (!ex || !ctx?.memberUuids?.includes(pc.uuid)) out.fail.push(`save test: no partyData extractor or ${pc.name} not a member`);
  else {
    await api.stones.take(pc, api.stones.of(pc));
    await api.stones.grant(pc, "hunter", 2);
    const otherBefore = pc.items.filter((i) => !i.flags?.[NS]?.orbStone).length;
    const snap = await ex.extract(ctx);
    await api.stones.take(pc, { hunter: 1 });                // used one after the save
    await api.stones.grant(pc, "piercing", 1);               // found one after the save
    ok("before load: hunter 1, piercing 1", api.stones.of(pc).hunter === 1 && api.stones.of(pc).piercing === 1, api.stones.of(pc));
    await ex.apply(ctx, snap);
    await wait(300);
    const now = api.stones.of(pc);
    ok("load: used stone comes back", now.hunter === 2, now);
    ok("load: stone found after save is gone", !now.piercing, now);
    ok("load: one hunter row", stoneRows("hunter").length === 1, stoneRows("hunter").length);
    ok("load: other items untouched", pc.items.filter((i) => !i.flags?.[NS]?.orbStone).length === otherBefore, { before: otherBefore, after: pc.items.filter((i) => !i.flags?.[NS]?.orbStone).length });
    // Used the LAST stone after the save (row deleted): it comes back too.
    const snap2 = await ex.extract(ctx);
    await api.stones.take(pc, { hunter: 2 });
    ok("row gone after using all", stoneRows("hunter").length === 0);
    await ex.apply(ctx, snap2); await wait(300);
    ok("load: deleted stone row restored", api.stones.of(pc).hunter === 2, api.stones.of(pc));
  }
}

out.summary = `${out.pass.length} pass, ${out.fail.length} fail`;
return out;
