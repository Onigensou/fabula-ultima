// Gourmet wave 1 — visual proof shots (Class page tabs, icon picker, battle HUD gauge). GPU window, 1920x1080.
//   FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30324 --code feat/gourmet --canvas full --viewport 1920x1080 --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { shots: [], notes: [] };
const shot = async (n) => { try { out.shots.push(await window.__runnerShot(`gourmet-${n}`)); } catch (e) { out.notes.push(`shot ${n}: ${e?.message ?? e}`); } };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(2500);
if (game.paused) await game.togglePause(false, true);
ui.sidebar?.collapse?.();
const mig = await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`);
await mig.migrate(game, () => {});
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche"), ally = game.actors.getName("Zarg"), dummy = game.actors.getName("Test Target Enemy");
for (const id of ["0Vih9E0FXoykGEf7", "Ou5w7XHSNGb02T9y"]) {
  const m = game.items.get(id);
  if (m && !cook.items.getName(m.name)) { const d = m.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); }
}
await wait(800);
const FOOD = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/Food/Ingredient/";
await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize({ started: true, pantry: { bitter: 3, salty: 1, sour: 2, sweet: 5, umami: 0, pick: 1 },
  book: { "bitter+sweet": { roll: 3, pick: "" }, "sour+sweet": { roll: 6, pick: "fire" }, "salty+umami": { roll: 7, pick: "" }, "bitter+salty": { roll: 1, pick: "Dazed" } },
  dishes: [{ id: "dA", tastes: ["bitter", "sweet"], name: "Grandma's Greens", icon: `${FOOD}cabbage_gph.webp` }, { id: "dB", tastes: ["sour", "sweet", "sweet"], name: "Fire Pickle Stew", icon: "" }],
  last: { tastes: ["salty", "umami"] }, house: { tastes: ["bitter", "sweet", "umami"], effects: ["sdmg", "sheal", "scure1"], type: "light" } }) });
const mat = game.items.find((i) => i.system?.props?.isIngredient && i.system.props.ingredient_taste);
if (mat && !cook.items.getName(mat.name)) { const d = mat.toObject(); delete d._id; d.system.props.item_quantity = "4"; await cook.createEmbeddedDocuments("Item", [d]); }

await FUCompanion.api.partyMenu.open({ view: "class", actorId: cook.id });
const q = (s) => document.querySelector(`#fud-party-menu ${s}`);
await wait(1200);
await shot("1-pantry");
const bagRow = q('[data-sel^="bag:"]'); bagRow?.click(); await wait(500); await shot("2-pantry-bag");
for (const [t, n] of [["book", "3-cookbook"], ["dish", "4-dishes"], ["house", "6-house"]]) {
  q(`[data-action="cls-tab"][data-id="${t}"]`)?.click(); await wait(700);
  if (t === "dish") { q('[data-sel="dA"]')?.click(); await wait(500); await shot(n); q('[data-action="gc-icon"]')?.click(); await wait(2500); await shot("5-icon-picker"); q('[data-action="gc-pick-cancel"]')?.click(); await wait(400); }
  else await shot(n);
}
FUCompanion.api.partyMenu.close(); await wait(500);

// Battle HUD gauge: catch the plate while the fight runs.
let caught = 0;
const watch = setInterval(async () => { if (caught < 2 && document.querySelector(".fu-gg, .fu-gg-ring")) { caught++; await shot(`7-hud-gauge-${caught}`); } }, 1500);
globalThis.__FU_GOURMET_TEST_PLAN = { mode: "serve", counter: ["bitter", "sweet"], season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: [], name: "Grandma's Greens", icon: "", dishId: "dA" };
const res = await Promise.race([FUCompanion.api.experimental.sim.run({
  enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [cook.uuid, ally.uuid], maxRounds: 2, reactions: "apply", guests: false, startingZp: 0, pace: "normal",
  scripts: [{ caster: cook.uuid, skill: "Cooking", targets: "self", once: true }],
}), wait(180000).then(() => "TIMEOUT")]);
clearInterval(watch);
globalThis.__FU_GOURMET_TEST_PLAN = null;
out.fight = res === "TIMEOUT" ? "TIMEOUT" : { outcome: res?.outcome, rounds: res?.rounds };
out.gaugeSeen = caught;
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
return out;
