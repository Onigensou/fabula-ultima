// Tests for the Theatre stage (event-rows-stage.js): field rules, auto size,
// feet placement, the motion steps, and what Enter / Motion / Leave send to
// the picture system. No game required.
// What this cannot check: how it looks on real clients (sprite crispness, the
// Stage box look over it) — that is the live check.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };
const load = (name) => vm.runInThisContext(readFileSync(resolve(HERE, name), "utf8"), { filename: name });

globalThis.window = globalThis;

// --- plain rules ------------------------------------------------------------
{
  const realError = console.error;
  console.error = () => {};
  window.oni = { EventSystem: {} };
  load("event-rows-stage.js");
  console.error = realError;
}
const L = window.oni.EventSystem.StageLogic;
check("StageLogic is published without the game", !!L);
check("Stage API is not claimed without the game", !window.oni.EventSystem.Stage);

const d = L.normRow({});
check("defaults: enter, slide, slot 19, auto size, centre", d.act === "enter" && d.entrance === "slide" && d.slot === 19 && d.size === "auto" && d.x === 50 && d.wait === true);
check("bad act/motion fall back", L.normRow({ act: "dance", motion: "moonwalk" }).act === "enter" && L.normRow({ motion: "x" }).motion === "hop");
check("size number clamps 50..1000", L.normRow({ size: 5000 }).size === 1000 && L.normRow({ size: "10" }).size === 50 && L.normRow({ size: "300" }).size === 300);
check("slot clamps 1..20", L.normRow({ slot: 99 }).slot === 20 && L.normRow({ slot: 0 }).slot === 1);

// Imp 154 px tall, Death Gazer 135 px, at 1080p
check("auto size: Imp 154px -> 300%", L.autoScale(154, 1080) === 300, String(L.autoScale(154, 1080)));
check("auto size: Death Gazer 135px -> 400%", L.autoScale(135, 1080) === 400, String(L.autoScale(135, 1080)));
check("auto size: Dragon Guard 222px -> 200%", L.autoScale(222, 1080) === 200, String(L.autoScale(222, 1080)));
check("auto size: never below 1x", L.autoScale(4000, 1080) === 100);
check("auto size: unknown height -> 300%", L.autoScale(0, 1080) === 300);

const y = L.centreY(154, 300, 1080); // 462px = 42.8% -> centre 82 - 21.4
check("feet stand on 82%: Imp centre ~60.6%", Math.abs(y - 60.6) < 0.11, String(y));

const base = { x: 50, y: 60, scale: 300 };
const hop = L.motionSteps("hop", base);
check("hop goes up then back", hop.length === 2 && hop[0].y < 60 && hop[1].y === 60);
const shake = L.motionSteps("shake", base);
check("shake ends where it started", shake.at(-1).x === 50);
check("closer grows 25%", L.motionSteps("closer", base)[0].scale === 375);
check("rush grows 2.2x and drops", L.motionSteps("rush", base)[0].scale === 660 && L.motionSteps("rush", base)[0].y > 60);
check("reveal tints to normal", L.motionSteps("reveal", base)[0].type === "tint" && L.motionSteps("reveal", base)[0].tint.tint === "normal");
check("silhouette tints to brightness 0", L.motionSteps("silhouette", base)[0].tint.brightness === 0);
check("back returns to base", JSON.stringify(L.motionSteps("back", base)[0]).includes('"x":50') && L.motionSteps("back", base)[0].scale === 300);
check("names match case-insensitively, not blank", L.sameName("Imp", " imp ") && !L.sameName("", "") && !L.sameName("Imp", "Death Gazer"));
check("summary reads", L.summary({ act: "enter", who: "Imp", entrance: "silhouette" }) === "Imp enters (as a silhouette)" && L.summary({ act: "motion", who: "Imp", motion: "hop" }) === "Imp: hop");

// --- with mocked deps: what the row sends -----------------------------------
const registered = [];
const runs = [];
const hooks = new Map();
globalThis.Hooks = { on: (n, fn) => { if (!hooks.has(n)) hooks.set(n, []); hooks.get(n).push(fn); return 0; } };
globalThis.ui = { notifications: { warn: () => {} } };
globalThis.Image = class { set src(v) { this._s = v; setTimeout(() => (v.includes("missing") ? this.onerror() : (this.naturalHeight = 154, this.onload())), 1); } };
globalThis.innerHeight = 1080;
globalThis.game = { actors: { getName: (n) => (n === "Imp" ? { img: "imp.png", system: { props: { sprite_standard: "Imp_Standard.png" } } } : null) } };
window.oni = { EventSystem: {
  EventRegistry: { register: (def) => registered.push(def) },
  Flow: { wait: () => Promise.resolve() },
  Pictures: {
    run: (sourceId, action, ms, easing) => runs.push({ sourceId, action, ms, easing }),
    pictureFrom: (show, owner, rev) => ({ ...show, owner, rev })
  }
} };
load("event-rows-stage.js");
const def = registered.find(r => r.type === "standee");
const Stage = window.oni.EventSystem.Stage;
check("row registered", !!def && def.category === "Screen");

let res = await def.execute({ act: "enter", who: "Imp" }, { tileId: "T1" });
check("enter: ok", res.ok === true);
const show = runs.find(r => r.action.type === "show");
check("enter: shows the actor's sprite_standard", show?.action.picture.src === "Imp_Standard.png");
check("enter: native fit, crisp, 300%, starts transparent", show.action.picture.fit === "native" && show.action.picture.crisp === true && show.action.picture.scale === 300 && show.action.picture.opacity === 0);
check("enter: slides in from the right to x 50", show.action.picture.x === 68 && runs.at(-1).action.x === 50 && runs.at(-1).action.opacity === 100);
check("enter: owned by the event (goes when it ends)", show.action.owner === "T1");
check("stage is on", Stage.isOn("T1") && !Stage.isOn("T2"));

runs.length = 0;
Stage.onSpeak("T1", "imp", "normal");
await new Promise(r => setTimeout(r, 5));
check("its own line makes it hop", runs.length === 2 && runs[0].action.type === "move");
runs.length = 0;
Stage.onSpeak("T1", "Imp", "think");
Stage.onSpeak("T1", "Blanche", "normal");
await new Promise(r => setTimeout(r, 5));
check("a thought or another speaker: no hop", runs.length === 0);

runs.length = 0;
await def.execute({ act: "enter", who: "Imp", entrance: "silhouette" }, { tileId: "T3" });
const sil = runs.find(r => r.action.type === "show").action.picture;
check("silhouette entrance: black (custom brightness 0)", sil.tint === "custom" && sil.brightness === 0);
Stage.onSpeak("T3", "Imp", "normal");
check("a silhouette does not hop", runs.filter(r => r.action.type === "move").length === 1);
await def.execute({ act: "motion", motion: "reveal" }, { tileId: "T3" });
const tint = runs.find(r => r.action.type === "tint");
check("reveal: tint to normal over 1s", tint?.action.tint.preset === "normal" && tint.ms === 1000);

runs.length = 0;
res = await def.execute({ act: "leave" }, { tileId: "T1" });
check("leave: fades out then erases", runs[0].action.opacity === 0 && runs[1].action.type === "erase" && !Stage.isOn("T1"));

res = await def.execute({ act: "motion", motion: "hop" }, { tileId: "nobody" });
check("motion with no standee: skipped, not an error", res.ok === true && res.skipped === "noStandee");

res = await def.execute({ act: "enter", who: "Nobody" }, { tileId: "T4" });
check("unknown actor, no image: skipped", res.ok === false && res.reason === "noSprite");
res = await def.execute({ act: "enter", src: "missing.png" }, { tileId: "T4" });
check("image that does not load: skipped", res.ok === false && res.reason === "notFound");

hooks.get("oniEventExecuteDone")?.forEach(fn => fn({ sourceId: "T3" }));
check("event end forgets its stage", !Stage.isOn("T3"));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
