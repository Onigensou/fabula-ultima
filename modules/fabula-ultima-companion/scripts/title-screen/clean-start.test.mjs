// node clean-start.test.mjs
import { bakeFrom, planApply, skipToken, STORY_PROPS, VERSION } from "./clean-start.js";

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };
const MOD = "fabula-ultima-companion";

const tok = (id, o = {}) => ({ id, hidden: false, x: 100, y: 100, texture: { src: "a.png", scaleX: 1 }, flags: {}, ...o });
const fresh = {
  props: { zenit: 500, key_list: { 0: { name: "Letter" } }, member_name_1: "Hina", global_variable_table: {} },
  scenes: [{
    id: "S1", name: "T01", background: { src: "bg1.webp" },
    tokens: [tok("mary"), tok("roland", { hidden: true }), tok("baker", { flags: { [MOD]: { routine: { npcId: "NPC05" } } } }),
      tok("wolf", { flags: { [MOD]: { fieldMonster: { group: "g" } } } }), tok("party", { actorId: "PA" }), tok("hero", { _routine: true })],
    tiles: [{ id: "crate", hidden: false, alpha: 1, texture: { src: "c.png" } }],
    walls: [{ id: "door", door: 1, ds: 0 }, { id: "wall", door: 0, ds: 0 }],
  }],
};
const file = bakeFrom({ ...fresh, world: "w", at: "t", skipActorIds: ["PA"] });

// bake
ok(file.version === VERSION, "version");
ok(file.props.zenit === 500 && file.props.key_list[0].name === "Letter", "story props baked");
ok(!("member_name_1" in file.props), "party members not baked");
ok(STORY_PROPS.includes("key_list"), "key items are a story prop");
const s1 = file.scenes.S1;
ok(s1.bg === "bg1.webp", "background baked");
ok(Object.keys(s1.tokens).sort().join() === "mary,roland", "routine, field, party and routine-actor tokens skipped");
ok(s1.tokens.roland.hidden === true && s1.tokens.mary.x === 100, "token state baked");
ok(s1.tiles.crate.hidden === false, "tile baked");
ok(Object.keys(s1.doors).join() === "door", "only doors baked");
ok(skipToken({ flags: {} }) === null && skipToken({ actorId: "PA" }, ["PA"]) === "party", "skipToken");

// nothing changed -> empty plan
let p = planApply(file, { props: fresh.props, scenes: fresh.scenes, skipActorIds: ["PA"] });
ok(!p.error && p.scenes.length === 0 && p.changed.props === 0, "fresh world: nothing to do");

// played world
const played = JSON.parse(JSON.stringify(fresh));
played.props.zenit = 20; played.props.key_list = {};
const T = played.scenes[0];
T.background.src = "bg-fog.webp";
T.tokens[0].hidden = true; T.tokens[0].x = 900;          // Mary hidden + moved by an event
T.tokens[1].hidden = false;                              // Roland shown
T.tokens[2].hidden = true;                               // routine NPC: not ours
T.tokens[4].x = 5;                                       // party moved: not ours
T.tiles[0].hidden = true; T.tiles[0].alpha = 0.5;
T.walls[0].ds = 1;
T.tokens.push(tok("newGuy"));                            // built after the bake
p = planApply(file, { props: played.props, scenes: played.scenes, skipActorIds: ["PA"] });
ok(p.props.zenit === 500 && p.props.key_list[0].name === "Letter" && p.changed.props === 2, "props back to baked");
ok(!("global_variable_table" in p.props), "variables go through GameState");
const r = p.scenes[0];
ok(r.bg === "bg1.webp", "background back");
const mary = r.tokens.find((u) => u._id === "mary");
ok(mary && mary.hidden === false && mary.x === 100 && !("y" in mary), "Mary shown + moved back, only changed keys");
ok(r.tokens.find((u) => u._id === "roland")?.hidden === true, "Roland hidden again");
ok(!r.tokens.some((u) => ["baker", "party", "newGuy", "wolf"].includes(u._id)), "routine / party / new / field tokens untouched");
ok(r.tiles[0].hidden === false && r.tiles[0].alpha === 1, "tile back");
ok(r.walls.length === 1 && r.walls[0].ds === 0, "door closed again");
ok(p.changed.tokens === 2 && p.changed.doors === 1 && p.changed.backgrounds === 1, "counts");

// stale file: a token / scene that no longer exists is skipped and counted
const gone = JSON.parse(JSON.stringify(played)); gone.scenes[0].tokens = gone.scenes[0].tokens.filter((t) => t.id !== "roland");
const f2 = JSON.parse(JSON.stringify(file)); f2.scenes.GONE = { name: "x", bg: null, tokens: {}, tiles: {}, doors: {} };
p = planApply(f2, { props: gone.props, scenes: gone.scenes, skipActorIds: ["PA"] });
ok(p.missing.tokens === 1 && p.missing.scenes === 1, "missing counted");
ok(p.scenes[0].tokens.some((u) => u._id === "mary"), "rest still applied");

// no file
ok(planApply(null, {}).error, "no file -> error");
ok(planApply({ version: 99 }, {}).error, "wrong version -> error");

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
