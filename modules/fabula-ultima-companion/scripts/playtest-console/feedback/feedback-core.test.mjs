// Headless tests for the PT-C feedback core: line index, history buffer,
// report (item) builder, package builder, sessions, and the PT-A storage
// extension it relies on (two sub-folders, images).
// Run: node <this file>
import * as FB from "./feedback-core.js";
import * as Core from "../playtest-core.js";
import { makeStorage } from "../playtest-storage.js";

let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// ── text + index ──
check("plainText strips tags/entities/space", FB.plainText("  <b>Hi</b>&nbsp;there<br>you &amp; me  ") === "Hi there you & me");
check("normText folds curly quotes, dashes, ellipsis, case", FB.normText("\u201CIt\u2019s\u2026 fine\u201D \u2014 OK") === "\"it's... fine\" - ok");

const raw = {
  v: 1, contentVersion: "9117b60 2026-12-27",
  entries: [
    ["WR_BN_MS1", "say", "Benedict", "We're not really open. I just couldn't sit upstairs.", "reacts-town.js"],
    ["WR_BN_MS3", "say", "Benedict", "...Habit, I suppose.", "reacts-town.js"],
    ["IN_01", "line", "Mary", "Oh! Oh, my dears, come in, come in. You're letting the cold in.", "first-visits.js"],
    ["DUP_A", "line", "Mary", "Good morning.", "a.js"],
    ["DUP_B", "line", "Benedict", "Good morning.", "b.js"],
    ["FF_N1", "narr", "", "A bell rings out from the church on the hill.", "first-fog.js"],
    ["BN_M1", "choice", "Player", "Did you know Cecilia?", "cecilia-trail.js"],
    ["BAD"],
    ["EMPTY", "say", "X", "   "],
  ],
};
const ix = FB.buildLineIndex(raw);
check("index: valid entries only", ix.size === 7 && ix.contentVersion === "9117b60 2026-12-27", String(ix.size));
check("lookup exact", FB.lookupLine(ix, "...Habit, I suppose.", "Benedict")?.id === "WR_BN_MS3");
check("lookup survives curly ellipsis + tags", FB.lookupLine(ix, "<b>\u2026Habit, I suppose.</b>")?.id === "WR_BN_MS3");
const dup = FB.lookupLine(ix, "Good morning.", "Benedict");
check("lookup duplicate text: speaker decides, all ids listed", dup?.id === "DUP_B" && dup.ids.join() === "DUP_A,DUP_B" && dup.match === "exact");
check("lookup duplicate text, unknown speaker: first id", FB.lookupLine(ix, "Good morning.", "Someone")?.id === "DUP_A");
check("lookup loose: joined text", FB.lookupLine(ix, "We're not really open. I just couldn't sit upstairs. Sorry.")?.match === "loose");
check("lookup: short unknown text → null", FB.lookupLine(ix, "Hm.") === null);
check("lookup: no index → null", FB.lookupLine(null, "...Habit, I suppose.") === null);

// ── rowToEntry ──
const ctx = { sourceId: "tok1", sourceName: "Benedict", sceneName: "The Golden Crumb" };
const say = FB.rowToEntry({ id: "ev000a1", type: "showText", speaker: "This", text: "...Habit, I suppose." }, "start", null, ctx);
check("showText: kind say, This → source name", say.kind === "say" && say.speaker === "Benedict" && say.rowId === "ev000a1" && say.sceneName === "The Golden Crumb");
check("floatingText: narr", FB.rowToEntry({ id: "r2", type: "floatingText", text: "A bell rings out from the church on the hill." }, "start", null, ctx).kind === "narr");
const ch = FB.rowToEntry({ id: "r3", type: "showChoices", prompt: "", options: [{ id: "o1", label: "Did you know Cecilia?" }, { id: "o2", label: "Bye." }] }, "start", null, ctx);
check("showChoices start: options as text", ch.kind === "choice" && ch.text === "Did you know Cecilia? / Bye." && ch.options.length === 2);
const pick = FB.rowToEntry({ id: "r3", type: "showChoices", options: [{ id: "o1", label: "Did you know Cecilia?" }] }, "done", { ok: true, picked: "o1" }, ctx);
check("showChoices done: the pick", pick.kind === "pick" && pick.text === "Did you know Cecilia?");
check("confirm done: Yes/No", FB.rowToEntry({ id: "r4", type: "confirm", text: "Go?" }, "done", { yes: false }, ctx).text === "No");
check("pauseForGM: gm note", FB.rowToEntry({ type: "pauseForGM", note: "Free narration" }, "start", null, ctx).kind === "gm");
check("other rows: null", FB.rowToEntry({ type: "setSwitch" }, "start") === null && FB.rowToEntry({ type: "showText", text: "x" }, "done", {}) === null);

// ── history ──
const H = FB.createHistory({ size: 5, now: () => "2026-12-27T10:00:00.000Z" });
let changes = 0; H.onChange(() => changes++);
const a = H.add(say);
check("history: before index, no content id", a.contentId === null && a.seq === 1);
H.setIndex(ix);
check("history: setIndex fills earlier lines", H.get(1).contentId === "WR_BN_MS3" && H.get(1).match === "exact");
const c2 = H.add(ch);
check("history: a choice matches on its first option", c2.contentId === "BN_M1", String(c2.contentId));
for (let i = 0; i < 6; i++) H.add({ kind: "narr", text: `line ${i}`, speaker: "" });
check("history: bounded to size, newest last", H.size === 5 && H.list().at(-1).text === "line 5" && !H.get(1));
check("history: empty text ignored", H.add({ kind: "say", text: "" }) === null);
const last = H.list().at(-1);
H.patch(last.seq, { speaker: "Mary" });
check("history: patch", H.get(last.seq).speaker === "Mary");
check("history: list returns copies", (() => { const l = H.list(); l[0].text = "x"; return H.list()[0].text !== "x"; })());
check("history: change listeners fire", changes >= 9);
check("lineRef: content id, else runtime row", FB.lineRef({ contentId: "A" }) === "A" && FB.lineRef({ rowId: "ev1" }) === "row ev1" && FB.lineRef({}) === "(no id)");

// ── sessions + ids ──
const ent = new Date(2026, 11, 27, 15, 30);
check("sessionIdFor: playtest session", FB.sessionIdFor({ active: true, enteredAt: ent.toISOString() }) === "2026-12-27_1530");
check("sessionIdFor: mode off = the day", FB.sessionIdFor({ active: false, now: new Date(2026, 0, 5, 9) }) === "2026-01-05_table");
check("session id is a safe folder name", !throws(() => Core.safeFileName(FB.itemFile("2026-12-27_1530", "N-001"), { maxParts: 3 })));
check("localIdFor", FB.localIdFor(7) === "N-007" && FB.localIdFor(1234) === "N-1234");
check("image name is a safe image name", !throws(() => Core.safeFileName(FB.imageFile("2026-12-27_1530", "N-001", "gm"), { maxParts: 3, binary: true })));

// ── report item ──
const item = FB.buildItem({
  localId: "N-003", session: "2026-12-27_1530", createdAt: "2026-12-27T10:01:00.000Z", by: "Gamemaster",
  category: "dialogue", note: "  Benedict sounds too calm here.  ", suggestion: "", line: { ...say, contentId: "WR_BN_MS3", contentIds: ["WR_BN_MS3"], match: "exact" },
  context: {
    versions: { engine: "1.0.887", content: "9117b60" },
    chapter: { quest: "Missing", objective: "Ask around", switchesOn: Array.from({ length: 700 }, (_, i) => `s${i}`), variables: { gold: 5 } },
    scene: { id: "sc1", name: "The Golden Crumb" }, party: { x: 100, y: 200 }, time: { label: "Day 2 · Morning", day: 2, period: "morning", weather: "clear" },
    event: { running: [{ name: "Benedict", row: "3/5 Show Text", rowId: "ev000a1", contentId: "WR_BN_MS3" }] },
    dialogue: Array.from({ length: 30 }, (_, i) => ({ seq: i, text: `t${i}` })),
    log: Array.from({ length: 40 }, (_, i) => ({ text: `l${i}` })), overrides: [{ text: "Set switch x" }],
    playtest: { active: true, nearestPoint: { seq: 4, label: "Before Mary" } },
  },
  images: [{ role: "gm", file: "N-003-gm.webp" }],
  problems: ["player screenshot: Onigensou has not opted in"],
});
check("item: trimmed note, category kept", item.note === "Benedict sounds too calm here." && item.category === "dialogue" && !("suggestion" in item));
check("item: bounded lists", item.context.chapter.switchesOn.length === 600 && item.context.dialogue.length === 10 && item.context.log.length === 15);
check("item: line ref kept", item.line.contentId === "WR_BN_MS3" && item.line.rowId === "ev000a1");
check("item: never says played by Oni", !JSON.stringify(item).match(/playedBy|played_by|playtestedByOni/i));
check("item: unknown category → note", FB.buildItem({ category: "zzz" }).category === "note");
check("itemTitle", FB.itemTitle(item) === "N-003 · Dialogue · The Golden Crumb · Day 2 · Morning · WR_BN_MS3", FB.itemTitle(item));

// ── package ──
const pkg = FB.buildPackage({ session: "2026-12-27_1530", items: [{ ...item, localId: "N-004", images: [] }, item, null], exportedAt: "x", versions: { engine: "1" }, folder: "worlds/w/fu-saves/playtest/feedback/2026-12-27_1530" });
check("package: kind, sorted, images listed", pkg.kind === FB.PACKAGE_KIND && pkg.count === 2 && pkg.items[0].localId === "N-003" && pkg.images.join() === "N-003-gm.webp");
const sl = FB.addSession(FB.addSession([], "A", "t1"), "B", "t2");
check("addSession: newest first, keeps firstAt", FB.addSession(sl, "A", "t3")[0].session === "A" && FB.addSession(sl, "A", "t3")[0].firstAt === "t1");

// ── PT-A storage extension ──
check("core default unchanged: a/b/c.json refused", throws(() => Core.safeFileName("a/b/c.json")));
check("core: maxParts 3 allows two sub-folders", Core.safeFileName("feedback/s1/N-001.json", { maxParts: 3 }) === "feedback/s1/N-001.json");
check("core: four parts refused even with maxParts 9", throws(() => Core.safeFileName("a/b/c/d.json", { maxParts: 9 })));
check("core: binary takes images only", !throws(() => Core.safeFileName("feedback/s/x.webp", { maxParts: 3, binary: true })) && throws(() => Core.safeFileName("feedback/s/x.json", { maxParts: 3, binary: true })) && throws(() => Core.safeFileName("feedback/x.webp")));
check("core: traversal still refused", throws(() => Core.safeFileName("feedback/../slot-1.json", { maxParts: 3 })) && throws(() => Core.safeFileName("../x.webp", { maxParts: 3, binary: true })));
const disk = { dirs: [], files: new Map() };
const st = makeStorage({
  worldId: () => "mystery-of-mistilteinn",
  createDirectory: async (d) => { disk.dirs.push(d); },
  upload: async (dir, leaf, body) => { disk.files.set(`${dir}/${leaf}`, body); return { path: `${dir}/${leaf}` }; },
  fetchJson: async (p) => (disk.files.has(p) ? JSON.parse(disk.files.get(p)) : null),
});
const p1 = await st.writeJson("feedback/s1/N-001.json", { a: 1 }, { maxParts: 3 });
check("storage: nested json path + parent folders made", p1 === "worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/s1/N-001.json" && disk.dirs.includes("worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/s1"), p1);
check("storage: nested read", (await st.readJson("feedback/s1/N-001.json", { maxParts: 3 }))?.a === 1);
const blob = { type: "image/webp", size: 3 };
const p2 = await st.writeBlob("feedback/s1/N-001-gm.webp", blob, { maxParts: 3 });
check("storage: blob written as is", disk.files.get(p2) === blob);
let refused = false; try { await st.writeBlob("feedback/s1/N-001.json", blob, { maxParts: 3 }); } catch { refused = true; }
check("storage: blob with a .json name refused", refused);
let refused2 = false; try { await st.writeJson("a/b/c.json", {}); } catch { refused2 = true; }
check("storage: default depth unchanged", refused2);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
