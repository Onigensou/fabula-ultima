// Gourmet wave 1: the Party Menu Class page (feat/gourmet). Runner only. From Data/tools/fvtt-playwright:
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30321 --code feat/gourmet --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error;
console.error = (...a) => { try { out.errors.push(a.map((x) => (typeof x === "string" ? x : x?.message ?? "")).join(" ").slice(0, 300)); } catch {} return oE(...a); };
const until = async (fn, ms = 4000) => { for (let i = 0; i < ms / 100; i++) { try { if (fn()) return true; } catch {} await wait(100); } return false; };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);

const mig = await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`);
const m1 = await mig.migrate(game, () => {});
out.mig = m1.summary.slice(0, 600);
ok("Class command granted to players", game.settings.get(NS, "partyMenuPlayerCommands").includes("class"), game.settings.get(NS, "partyMenuPlayerCommands"));

const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche");
if (!cook.items.some((i) => i.name === "Cooking")) {
  const data = game.items.get("0Vih9E0FXoykGEf7").toObject(); delete data._id;
  await cook.createEmbeddedDocuments("Item", [data]);
}
await until(() => G.stateOf(cook).started);
await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize({ started: true, pantry: { bitter: 1, salty: 1, sour: 1, sweet: 1, umami: 1, pick: 1 },
  book: { "bitter+sweet": { roll: 3, pick: "" } }, last: { tastes: ["sweet", "bitter"] } }) });
// A bag ingredient (a world material with a taste).
const mat = game.items.find((i) => i.system?.props?.isIngredient && ["bitter", "salty", "sour", "sweet", "umami"].includes(String(i.system.props.ingredient_taste ?? "").toLowerCase()));
ok("a world ingredient exists", !!mat, null);
let bagItem = null;
if (mat) {
  const d = mat.toObject(); delete d._id; d.system.props.item_quantity = "3";
  [bagItem] = await cook.createEmbeddedDocuments("Item", [d]);
}
const taste = String(mat?.system?.props?.ingredient_taste ?? "").toLowerCase();

// ── open the menu straight on the Class page
await FUCompanion.api.partyMenu.open({ view: "class", actorId: cook.id });
const root = () => document.getElementById("fud-party-menu");
const q = (s) => root()?.querySelector(s);
const qa = (s) => [...(root()?.querySelectorAll(s) ?? [])];
await until(() => q(".fu-cls-gourmet"));
ok("Class page open on the Gourmet", !!q(".fu-cls-gourmet"), root()?.innerText?.slice(0, 300));
ok("tabs Pantry / Cookbook / Dishes", ["Pantry", "Cookbook", "Dishes"].every((t) => qa('[data-action="cls-tab"]').some((e) => e.textContent.trim() === t)), qa('[data-action="cls-tab"]').map((e) => e.textContent));
ok("six jars", qa(".cpj").length === 6, qa(".cpj").length);
ok("style injected", !!document.getElementById("fu-class-page-gourmet"));

// ── put from the bag: select, then the detail's button
if (bagItem) {
  const row = q(`[data-sel="bag:${bagItem.id}"]`);
  ok("bag ingredient listed", !!row, null);
  row?.click(); await wait(150);
  const before = G.stateOf(cook).pantry[taste];
  q(`[data-action="gc-put"]`)?.click();
  await until(() => G.stateOf(cook).pantry[taste] === before + 1);
  ok("Put in Pantry: +1 taste, bag -1", G.stateOf(cook).pantry[taste] === before + 1 && Number(cook.items.get(bagItem.id)?.system?.props?.item_quantity) === 2, { before, now: G.stateOf(cook).pantry[taste], q: cook.items.get(bagItem.id)?.system?.props?.item_quantity });
  await wait(300);
  q(`[data-sel="bag:${bagItem.id}"]`)?.click(); await wait(150);
  q(`[data-action="gc-putall"]`)?.click();
  await until(() => !cook.items.get(bagItem.id));
  ok("Put all: the item is used up", !cook.items.get(bagItem.id) && G.stateOf(cook).pantry[taste] === before + 3, G.stateOf(cook).pantry);
}

// ── Cookbook
q('[data-action="cls-tab"][data-id="book"]')?.click(); await wait(200);
ok("Cookbook: 15 pairs, 1 found", qa('.fu-cls-gourmet [data-sel*="+"]').length === 15 && /1 \/ 15/.test(q(".pm-section")?.textContent ?? ""), q(".pm-section")?.textContent);
ok("Cookbook detail shows the effect", /HP/.test(q(".pm-detail")?.textContent ?? ""), q(".pm-detail")?.textContent?.slice(0, 200));

// ── Dishes: save the last cook, rename, delete (two presses)
q('[data-action="cls-tab"][data-id="dish"]')?.click(); await wait(200);
ok("last cook offered", !!q('[data-sel="last"]'), null);
q('[data-sel="last"]')?.click(); await wait(100);
q('[data-action="gc-save"]')?.click();
await until(() => G.stateOf(cook).dishes.length === 1);
const st2 = G.stateOf(cook);
ok("Save as dish: saved, last cleared", st2.dishes.length === 1 && st2.dishes[0].name === "Bitter-Sweet Bite" && !st2.last, st2);
await until(() => q("input.gc-name"));
const inp = q("input.gc-name");
ok("name box shown", !!inp);
if (inp) {
  inp.value = "Grandma's Greens"; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => G.stateOf(cook).dishes[0]?.name === "Grandma's Greens");
  ok("rename", G.stateOf(cook).dishes[0]?.name === "Grandma's Greens", G.stateOf(cook).dishes);
}
// icon picker opens (the library may be unreachable in the runner; it must still open and close)
q('[data-action="gc-icon"]')?.click(); await wait(1500);
ok("icon picker opens", !!q(".cp-pick"), null);
ok("icon picker always offers icons", !!q('[data-action="gc-ic"]'), q(".cp-pick")?.innerText?.slice(0, 200));
out.iconLib = q(".cp-pick")?.innerText?.slice(0, 200);
const firstIcon = q('[data-action="gc-ic"]');
if (firstIcon) {
  firstIcon.click(); await wait(150);
  q('[data-action="gc-pick-use"]')?.click();
  await until(() => !!G.stateOf(cook).dishes[0]?.icon);
  ok("icon chosen", !!G.stateOf(cook).dishes[0]?.icon, G.stateOf(cook).dishes[0]);
} else q('[data-action="gc-pick-cancel"]')?.click();
await wait(200);
ok("picker closed", !q(".cp-pick"));
const key = (k) => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, bubbles: true }));
q('[data-sel]')?.click(); await wait(100);
const dishRow = qa(".fu-cls-gourmet [data-sel]").find((e) => e.dataset.sel !== "last");
dishRow?.click(); await wait(100);
key("Delete"); await wait(200);
ok("first Delete only asks", G.stateOf(cook).dishes.length === 1 && /Press Delete again/.test(q(".pm-detail")?.textContent ?? ""), q(".pm-detail")?.textContent?.slice(0, 200));
key("Delete");
await until(() => G.stateOf(cook).dishes.length === 0);
ok("second Delete deletes", G.stateOf(cook).dishes.length === 0);

// ── House tab appears once a House is set
await G.op(cook, "setHouse", { tastes: ["bitter", "sweet", "umami"], effects: ["sdmg", "sheal", "scure1"], type: "dark" });
await wait(500);
ok("House tab once set", qa('[data-action="cls-tab"]').some((e) => e.dataset.id === "house"));
q('[data-action="cls-tab"][data-id="house"]')?.click(); await wait(200);
ok("House shows Dark damage", /Dark damage/.test(q(".pm-skills")?.textContent ?? ""), q(".pm-skills")?.textContent?.slice(0, 300));

// ── a non-Gourmet gets the note
FUCompanion.api.partyMenu.close(); await wait(300);
const other = game.actors.getName("Zarg");
await FUCompanion.api.partyMenu.open({ view: "class", actorId: other.id });
await until(() => /no class page/.test(root()?.textContent ?? ""));
ok("non-Gourmet: no class page note", /no class page/.test(root()?.textContent ?? ""));
FUCompanion.api.partyMenu.close();
ok("no console errors", !out.errors.filter((e) => /gourmet|class-page|PartyMenu|ClassPages/i.test(e)).length, out.errors.slice(0, 10));
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
out.summary = out.fails.length ? `FAIL ${out.fails.length}: ${out.fails.join(" | ")}` : `ALL ${Object.keys(out.steps).length} PASS`;
return out;
