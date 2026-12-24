// node scripts/map-system/arrival-layout.test.mjs
// Arrival layout: the cast stays until the party first leaves the map (or the clock advances there),
// then retires for good. Blocked exits, reloads and loads never count as leaving.
const { readLayout, layoutLive, leftSceneId, shownCast } = await import("./arrival-layout.js");
const M = "fabula-ultima-companion";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const sw = (on) => (n) => on.includes(n);

const south = { flags: { [M]: { arrivalLayout: { after: "explorationUnlocked", doneSwitch: "southArrivalLeft" } } } };
const L = readLayout(south);
ok(L && L.after === "explorationUnlocked" && L.doneSwitch === "southArrivalLeft", "reads the layout");
ok(readLayout({ flags: { [M]: { arrivalLayout: { after: "x" } } } }) === null, "no doneSwitch = no layout");
ok(readLayout({ flags: {} }) === null && readLayout(null) === null, "plain map / no scene");
ok(readLayout({ flags: { [M]: { arrivalLayout: { doneSwitch: "d" } } } }).after === null, "after is optional");

ok(layoutLive(L, sw([])) === false, "during the cutscene (after off): not live, a scene change in the opening never retires it");
ok(layoutLive(L, sw(["explorationUnlocked"])) === true, "control returned: live");
ok(layoutLive(L, sw(["explorationUnlocked", "southArrivalLeft"])) === false, "retired once: never again");
ok(layoutLive(readLayout({ flags: { [M]: { arrivalLayout: { doneSwitch: "d" } } } }), sw([])) === true, "no after: live from the start");
ok(layoutLive(null, sw(["explorationUnlocked"])) === false, "no layout");

ok(leftSceneId("south", "bakery") === "south", "real leave");
ok(leftSceneId("south", "south") === null, "re-activating the same map is not a leave");
ok(leftSceneId(null, "south") === null, "first activation after a reload / load: nothing was left");
ok(leftSceneId("title", "south") === "title", "the title (no layout) can be 'left', retire then ignores it");

const tok = (name, cast, hidden) => ({ id: name, name, hidden, flags: cast ? { [M]: { arrivalCast: true } } : {} });
const scene = { tokens: { contents: [tok("Millie", true, false), tok("Roland", true, true), tok("Carriage", false, false), tok("Oswin", false, true)] } };
ok(JSON.stringify(shownCast(scene).map((t) => t.name)) === '["Millie"]', "only shown cast tokens retire (carriage and townsfolk untouched)");

console.log(fail ? `${pass} passed, ${fail} failed` : `all ${pass} passed`);
process.exit(fail ? 1 : 0);
