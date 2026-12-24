// Minimap core rules (no DOM needed).   node scripts/minimap/minimap-core.test.mjs
import * as M from "./minimap-core.js";

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log(`FAIL  ${label}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);
};

// a 30x20-square street, 100 px a square, one building in the middle
const map = { id: "T", w: 3000, h: 2000, sq: 100, free: () => true, sight: [[1200, 800, 600, 400]] };
const model = (over = {}) => ({ map, party: { x: 500, y: 1000 }, people: [], monsters: [], pings: [], period: "afternoon", fog: false, reveal: null, ...over });

// ── defaults = Oni's approved config (D58) ──
eq("defaults", M.DEFAULTS, { look: "sepia", shape: "round", size: "S", cap: true, indoor: "show", people: "met", monsters: "near", reveal: "known" });
eq("ping lasts 4 s", M.TUNE.pingMs, 4000);

// ── sight ──
eq("clear line", M.sightBlocked(map, 500, 1000, 1000, 1000), false);
eq("through the building", M.sightBlocked(map, 500, 1000, 2500, 1000), true);
eq("past the building", M.sightBlocked(map, 500, 500, 2500, 500), false);
eq("someone touching the wall still shows (12 px shrink)", M.sightBlocked(map, 500, 1000, 1205, 1000), false);
eq("no sight list = never blocked", M.sightBlocked({ ...map, sight: undefined }, 500, 1000, 2500, 1000), false);

// ── people: met + in sight + range + fog + story hide ──
const P = (o) => ({ x: 1000, y: 1000, name: "Mabel", met: true, ...o });
const names = (m, mode = "met") => M.shownPeople(m, mode).map((p) => p.name);
eq("met + in sight", names(model({ people: [P()] })), ["Mabel"]);
eq("not met", names(model({ people: [P({ met: false })] })), []);
eq("behind a building", names(model({ people: [P({ x: 2500 })] })), []);
eq("too far (beyond sightSq)", names(model({ people: [P({ x: 500 + 1700, y: 300 })] })), []);
eq("fog hides everyone", names(model({ fog: true, people: [P()] })), []);
eq("story beat hides", names(model({ people: [P({ hidden: true })] })), []);
eq("mode none", names(model({ people: [P()] }), "none"), []);
eq("met+unknown shows named strangers", names(model({ people: [P({ met: false, name: "Edwin" })] }), "met+unknown"), ["Edwin"]);
eq("met+unknown never shows ambient", names(model({ people: [P({ met: false, ambient: true })] }), "met+unknown"), []);

// ── monsters: sense ring + sight + hidden + fog ──
const X = (o) => ({ x: 900, y: 1000, ...o });
const mons = (m, mode = "near") => M.shownMonsters(m, mode).length;
eq("monster near", mons(model({ monsters: [X()] })), 1);
eq("monster beyond sense ring", mons(model({ monsters: [X({ x: 500 + 900 })] })), 0);
eq("monster behind building", mons(model({ party: { x: 1100, y: 1000 }, monsters: [X({ x: 1900 })] })), 0);
eq("hidden (ambush) monster", mons(model({ monsters: [X({ hidden: true })] })), 0);
eq("monster in fog", mons(model({ fog: true, monsters: [X()] })), 0);
eq("mode all ignores range", mons(model({ monsters: [X({ x: 2900, y: 100 })] }), "all"), 1);

// ── shops ──
eq("shop open by day", M.isClosed({ shop: true }, "afternoon"), false);
eq("shop shut at night", M.isClosed({ shop: true }, "night"), true);
eq("locked lot is locked, not 'closed'", M.isClosed({ shop: true, locked: true }, "night"), false);
eq("non-shop never closed", M.isClosed({}, "night"), false);

// ── looks ──
eq("indoors keeps sepia", M.lookFor({ indoor: true }, { look: "sepia" }), "sepia");
eq("indoors drawn -> painting", M.lookFor({ indoor: true }, { look: "drawn" }), "painting");
eq("outdoors keeps the pick", M.lookFor({}, { look: "drawn" }), "drawn");
eq("variant for night", M.variantFor("night"), "night");
eq("variant for evening", M.variantFor("evening"), "eve");
eq("variant for morning", M.variantFor("morning"), "day");

// ── reveal ──
const rv = M.makeReveal(map);
eq("reveal grid size", [rv.cols, rv.rows], [30, 20]);
M.revealAt(rv, 500, 1000, 100);
eq("revealed under the party", rv.bits[10 * rv.cols + 5], 1);
eq("not revealed far away", rv.bits[10 * rv.cols + 20], 0);
eq("reveal radius", rv.bits[10 * rv.cols + 5 + M.TUNE.revealSq], 1);
const v = rv.ver; M.revealAt(rv, 500, 1000, 100);
eq("same spot = no new version", rv.ver, v);

console.log(`minimap-core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
