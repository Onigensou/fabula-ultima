/**
 * New Game on the title menu: live only where the title stage names an opening
 * (Mystery of Mistilteinn) and only for the primary GM; the opening's event tile
 * is the one the cutscene port tagged. Dragonslayer (no stage) keeps the stub.
 *
 * Runs title-newgame.js and title-stage.js in a small fake Foundry global.
 *     node scripts/title-screen/title-newgame.test.mjs
 */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const eq = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};

function load(profile, primaryGM, { lobby = false, users = null } = {}) {
  const ctx = {
    console: { log() {}, debug() {}, warn() {}, error() {} },
    Hooks: { once() {}, on() {} },
    performance, Math, setTimeout, clearTimeout, setInterval, clearInterval,
    FU: { GameProfile: { id: () => profile } },
    FUCompanion: { isPrimaryGM: () => primaryGM },
  };
  ctx.globalThis = ctx; ctx.window = ctx;
  if (users) ctx.game = { users: Object.assign(users, { some: (f) => users.list.some(f), filter: (f) => users.list.filter(f) }), user: users.me };
  const files = ["title-stage.js", "title-newgame.js", ...(lobby ? ["title-lobby-rules.js", "title-lobby.js"] : [])];
  for (const f of files) vm.runInNewContext(fs.readFileSync(path.join(here, f), "utf8"), ctx);
  return ctx.TitleScreen;
}

// Mistilteinn names its opening: the CS001 event on R00
const mist = load("mistilteinn", true);
eq("mistilteinn opening", mist.NewGame._test.openingOf(mist.Stage.spec()), { scene: "R00 Ravenfall Bridge", event: "cs001-opening" });
eq("primary GM may start", mist.NewGame.available(), true);
eq("player with no GM connected may not start", load("mistilteinn", false).NewGame.available(), false);

// Dragonslayer: no stage, no opening, New Game stays the stub
const ds = load("dragonslayer", true);
eq("dragonslayer stage", ds.Stage.spec(), null);
eq("dragonslayer New Game", ds.NewGame.available(), false);

// plain helpers
const { openingOf, mayStart, findEventTile } = mist.NewGame._test;
eq("no newGame", openingOf({}), null);
eq("half an opening", openingOf({ newGame: { scene: "R00" } }), null);
eq("mayStart needs an opening", mayStart(null, true), false);
eq("mayStart needs primary GM === true", mayStart({ scene: "a", event: "b" }, "yes"), false);
const scene = { tiles: [
  { id: "t1", flags: {} },
  { id: "t2", flags: { "fabula-ultima-companion": { cutscenePort: "other" } } },
  { id: "t3", flags: { "fabula-ultima-companion": { cutscenePort: "cs001-opening" } } },
] };
eq("tile by port tag", findEventTile(scene, "cs001-opening")?.id, "t3");
eq("no tagged tile", findEventTile(scene, "nope"), null);
eq("no scene", findEventTile(null, "cs001-opening"), null);
// a player's New Game asks the primary GM (Oni 12-27)
const { mayRequest } = mist.NewGame._test;
const op = { scene: "a", event: "b" };
eq("player + GM connected may request", mayRequest(op, false, true), true);
eq("player, no GM connected: greyed", mayRequest(op, false, false), false);
eq("a GM never requests (runs or stays greyed)", mayRequest(op, true, true), false);
eq("no opening: no request", mayRequest(null, false, true), false);
eq("another player connected: greyed until the party vote exists", mayRequest(op, false, true, 1), false);

// the party lobby (12-27): anyone may open it while a GM is connected; Dragonslayer stays the stub
const { mayOpenLobby } = mist.NewGame._test;
eq("lobby: player + GM connected", mayOpenLobby(op, true, true), true);
eq("lobby: no GM connected", mayOpenLobby(op, true, false), false);
eq("lobby: no opening", mayOpenLobby(null, true, true), false);
const team = (meGM) => { const list = [{ id: "g", isGM: true, active: true }, { id: "p1", isGM: false, active: true }, { id: "p2", isGM: false, active: true }]; return { list, me: list.find((u) => u.isGM === meGM) }; };
const lob = load("mistilteinn", false, { lobby: true, users: team(false) });
eq("lobby on in Mistilteinn", lob.Lobby.enabled(), true);
eq("lobby: a player with another player connected may press New Game", lob.NewGame.available(), true);
const lobNoGM = load("mistilteinn", false, { lobby: true, users: { list: [{ id: "p1", isGM: false, active: true }], me: { id: "p1", isGM: false } } });
eq("lobby: no GM connected, greyed", lobNoGM.NewGame.available(), false);
const dsLob = load("dragonslayer", true, { lobby: true, users: team(true) });
eq("dragonslayer: lobby inert", dsLob.Lobby.enabled(), false);
eq("dragonslayer: New Game stays the stub", dsLob.NewGame.available(), false);

console.log(`title-newgame: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
