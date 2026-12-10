// Tests for the Story Gate's planning. No game required.
//
// What this cannot check: the config fields, real document writes, walls
// actually stopping a token, or anything seen from a player client.
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

const hooks = {};
globalThis.Hooks = {
  on: (name, fn) => { (hooks[name] ??= []).push(fn); },
  once: (name, fn) => { (hooks[name] ??= []).push(fn); }
};
globalThis.game = { ready: true, scenes: [] };
globalThis.FUCompanion = { isPrimaryGM: () => true };
const switches = {};
globalThis.oni = { GameState: { getSwitch: (n) => switches[n] === true } };
vm.runInThisContext(readFileSync(resolve(HERE, "story-gate.js"), "utf8"), { filename: "story-gate.js" });
const SG = globalThis.oni.StoryGate;

const MOD = "fabula-ultima-companion";
const gated = (id, name, rest = {}) => ({ id, flags: { [MOD]: { storyGate: { openedBy: name } } }, ...rest });
const on = () => true, off = () => false;

// ── isClosed ─────────────────────────────────────────────────────────────────
check("blank name is not a gate", SG.isClosed("") === false && SG.isClosed("  ") === false && SG.isClosed(null) === false);
check("a switch nobody has set is closed", SG.isClosed("Great Seal Open") === true);
switches["Great Seal Open"] = true;
check("switch ON opens", SG.isClosed("Great Seal Open") === false);
check("name is trimmed", SG.isClosed("  Great Seal Open ") === false);
delete switches["Great Seal Open"];

const saved = globalThis.oni.GameState;
delete globalThis.oni.GameState;
check("no game state yet: stays closed", SG.isClosed("Great Seal Open") === true);
globalThis.oni.GameState = saved;

// ── planScene ────────────────────────────────────────────────────────────────
const scene = (over = {}) => ({
  tiles: [gated("glyph", "S", { hidden: false }), { id: "plain", hidden: false, flags: {} }],
  walls: [gated("wall", "S", { move: 20 }), { id: "stone", move: 20, flags: {} }],
  ...over
});

let p = SG.planScene(scene(), off);
check("closed and already shown: no writes", p.tiles.length === 0 && p.walls.length === 0);

p = SG.planScene(scene(), on);
check("ON hides the tile", p.tiles.length === 1 && p.tiles[0]._id === "glyph" && p.tiles[0].hidden === true);
check("ON opens the wall", p.walls.length === 1 && p.walls[0]._id === "wall" && p.walls[0].move === 0);
check("ungated documents are left alone", !p.tiles.some(t => t._id === "plain") && !p.walls.some(w => w._id === "stone"));

p = SG.planScene(scene({ tiles: [gated("glyph", "S", { hidden: true })], walls: [gated("wall", "S", { move: 0 })] }), off);
check("OFF again restores tile and wall", p.tiles[0]?.hidden === false && p.walls[0]?.move === 20);

p = SG.planScene(scene({ tiles: [gated("glyph", "S", { hidden: true })], walls: [gated("wall", "S", { move: 0 })] }), on);
check("already open: no writes", p.tiles.length === 0 && p.walls.length === 0);

p = SG.planScene(scene({ tiles: [gated("a", "A", { hidden: false }), gated("b", "B", { hidden: false })], walls: [] }), (n) => n === "A");
check("each document follows its own switch", p.tiles.length === 1 && p.tiles[0]._id === "a");

p = SG.planScene({}, on);
check("a scene with nothing gated is fine", p.tiles.length === 0 && p.walls.length === 0);

// ── tokens (shownWhen / hiddenWhen) ──────────────────────────────────────────
const npc = (id, gate, hidden) => ({ id, hidden, flags: { [MOD]: { storyGate: gate } } });
const only = (...names) => (n) => names.includes(n);
check("ungated token: left to the GM", SG.tokenHidden({ flags: {} }, on) === null);
check("crowd hidden while the ceremony switch is OFF", SG.tokenHidden(npc("c", { shownWhen: "Opening Ceremony" }), off) === true);
check("crowd shown while the ceremony switch is ON", SG.tokenHidden(npc("c", { shownWhen: "Opening Ceremony" }), on) === false);
check("guest hidden once the city burns", SG.tokenHidden(npc("g", { hiddenWhen: "Eisendrache Destroyed" }), on) === true);
check("guest shown before that", SG.tokenHidden(npc("g", { hiddenWhen: "Eisendrache Destroyed" }), off) === false);
check("both set: needs shown ON and hidden OFF",
  SG.tokenHidden(npc("b", { shownWhen: "A", hiddenWhen: "B" }), only("A")) === false &&
  SG.tokenHidden(npc("b", { shownWhen: "A", hiddenWhen: "B" }), only("A", "B")) === true);
p = SG.planScene({ tokens: [npc("c", { shownWhen: "Opening Ceremony" }, false), npc("k", { shownWhen: "Opening Ceremony" }, true), { id: "party", hidden: false, flags: {} }] }, off);
check("planScene hides only the gated token that is shown", p.tokens.length === 1 && p.tokens[0]._id === "c" && p.tokens[0].hidden === true);

// ── story tiles (shownWhen / hiddenWhen on a tile: Geist's letter) ──────────
const letter = (hidden) => npc("letter", { shownWhen: "Geist Rescued", hiddenWhen: "Geist Letter Read" }, hidden);
p = SG.planScene({ tiles: [letter(false)] }, off);
check("letter tile hidden before Geist is rescued", p.tiles.length === 1 && p.tiles[0].hidden === true);
p = SG.planScene({ tiles: [letter(true)] }, only("Geist Rescued"));
check("letter tile shown once Geist is rescued", p.tiles.length === 1 && p.tiles[0].hidden === false);
p = SG.planScene({ tiles: [letter(false)] }, only("Geist Rescued", "Geist Letter Read"));
check("letter tile hidden once read", p.tiles.length === 1 && p.tiles[0].hidden === true);
p = SG.planScene({ tiles: [{ id: "plain", hidden: false, flags: {} }, npc("both", { openedBy: "S", shownWhen: "X" }, false)] }, only("X"));
check("ungated tile untouched; openedBy wins over shownWhen", p.tiles.length === 0);

// ── switch references ────────────────────────────────────────────────────────
check("switchName: string trimmed", SG.switchName("  A ") === "A");
check("switchName: { scope: story, name }", SG.switchName({ scope: "story", name: " A " }) === "A");
check("switchName: scope omitted = story", SG.switchName({ name: "A" }) === "A");
check("switchName: other scope is no gate", SG.switchName({ scope: "self", name: "A" }) === "");
check("switchName: junk is no gate", SG.switchName(null) === "" && SG.switchName(5) === "" && SG.switchName({}) === "");
check("token hiddenWhen accepts { scope, name }", SG.tokenHidden(npc("g", { hiddenWhen: { scope: "story", name: "B" } }), only("B")) === true);

// ── the Great Seal arch: hidden + disabled once "Nidhogg Battle Done" is ON ──
const DONE = "Nidhogg Battle Done";
const arch = (flags = {}, hidden = false) => ({ id: "WMExuzmV2SGf5q1k", hidden, flags: { [MOD]: { teleporter: { enabled: true, requiresSwitch: "Great Seal Open", ...(flags.teleporter ?? {}) }, ...(flags.storyGate ? { storyGate: flags.storyGate } : {}) } } });
const nether = (rules, tiles) => ({ id: "sEaLbRiDgEvM0250", flags: rules ? { [MOD]: { storyGate: { tiles: rules } } } : {}, tiles });

// on the tile itself
let t = arch({ teleporter: { disabledWhen: DONE }, storyGate: { hiddenWhen: DONE } });
check("tile flags: teleporter works while the switch is OFF", SG.teleporterDisabled(t, only("Great Seal Open"), null) === false);
check("tile flags: teleporter disabled once ON", SG.teleporterDisabled(t, only("Great Seal Open", DONE), null) === true);
p = SG.planScene(nether(null, [t]), only("Great Seal Open", DONE));
check("tile flags: hidden once ON", p.tiles.length === 1 && p.tiles[0]._id === "WMExuzmV2SGf5q1k" && p.tiles[0].hidden === true);
p = SG.planScene(nether(null, [arch({ teleporter: { disabledWhen: DONE }, storyGate: { hiddenWhen: DONE } }, true)]), only("Great Seal Open"));
check("tile flags: an older save (switch OFF) shows it again", p.tiles.length === 1 && p.tiles[0].hidden === false);

// on the scene (survives a save load that restores the tile without the flags)
const rules = { WMExuzmV2SGf5q1k: { hiddenWhen: DONE, disabledWhen: { scope: "story", name: DONE } } };
const bare = arch();
const sc = nether(rules, [bare]);
check("scene rule: teleporter disabled once ON (tile has no flag)", SG.teleporterDisabled(bare, only(DONE), sc) === true);
check("scene rule: works while OFF", SG.teleporterDisabled(bare, only(), sc) === false);
check("scene rule: tile.parent is the default scene", SG.teleporterDisabled({ ...bare, parent: sc }, only(DONE)) === true);
p = SG.planScene(sc, only(DONE));
check("scene rule: hidden once ON", p.tiles.length === 1 && p.tiles[0].hidden === true);
p = SG.planScene(sc, only());
check("scene rule: OFF and shown: no write", p.tiles.length === 0);
check("scene rule for another tile does not leak", SG.teleporterDisabled({ id: "other", flags: {} }, only(DONE), sc) === false
  && SG.planScene(nether(rules, [{ id: "other", hidden: false, flags: {} }]), only(DONE)).tiles.length === 0);
check("tile's own rule wins over the scene's", SG.tileRules(arch({ storyGate: { hiddenWhen: "X" } }), nether({ WMExuzmV2SGf5q1k: { hiddenWhen: "Y" } }, [])).hiddenWhen === "X");
check("no rule anywhere: not disabled", SG.teleporterDisabled(bare, () => true, nether(null, [])) === false);
check("disabledWhen alone does not hide (hide is its own rule)", SG.planScene(nether(null, [arch({ teleporter: { disabledWhen: DONE } })]), only(DONE)).tiles.length === 0);
check("scene rules malformed: ignored", SG.teleporterDisabled(bare, only(DONE), { flags: { [MOD]: { storyGate: { tiles: "junk" } } } }) === false);
check("scene rule changes trigger a reconcile", !!hooks.updateScene?.length);

// ── reconcile ────────────────────────────────────────────────────────────────
const writes = [];
const live = {
  ...scene(),
  updateEmbeddedDocuments: async (type, rows) => { writes.push([type, rows.length]); }
};
globalThis.game.scenes = [live];

await SG.reconcile();
check("reconcile with the switch off writes nothing", writes.length === 0);

switches.S = true;
await SG.reconcile();
check("reconcile with the switch on writes both", writes.length === 2 && writes[0][0] === "Tile" && writes[1][0] === "Wall");

writes.length = 0;
globalThis.FUCompanion.isPrimaryGM = () => false;
await SG.reconcile();
check("only the primary GM writes", writes.length === 0);
globalThis.FUCompanion.isPrimaryGM = () => true;

check("switch changes, load and arrival all trigger it",
  !!hooks.oniGameStateChanged?.length && !!hooks.canvasReady?.length && !!hooks.ready?.length);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
