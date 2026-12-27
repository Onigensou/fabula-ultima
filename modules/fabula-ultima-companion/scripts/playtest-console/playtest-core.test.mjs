// Tests for the Playtest Console pure core. No game required.
// Covers: the availability gate, the mode state machine, persist/revive,
// the restore-point ring, the log cap, the file-name guard, registries.
//
// Run: node <this file>
import * as C from "./playtest-core.js";

let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// ── gate ──
check("gate: mistilteinn GM", C.isAvailable({ profileId: "mistilteinn", isGM: true }));
check("gate: mistilteinn player", !C.isAvailable({ profileId: "mistilteinn", isGM: false }));
check("gate: dragonslayer GM", !C.isAvailable({ profileId: "dragonslayer", isGM: true }));
check("gate: unknown profile", !C.isAvailable({ profileId: "other", isGM: true }));
check("gate: truthy-but-not-true isGM refused", !C.isAvailable({ profileId: "mistilteinn", isGM: 1 }));
check("gate: no args", !C.isAvailable());

// isGmEarly: init hook has no game.user
check("isGmEarly: game.user wins", C.isGmEarly({ user: { isGM: true } }) && !C.isGmEarly({ user: { isGM: false } }));
check("isGmEarly: raw GM (4)", C.isGmEarly({ userId: "u1", data: { users: [{ _id: "u1", role: 4 }] } }));
check("isGmEarly: raw assistant (3)", C.isGmEarly({ userId: "u1", data: { users: [{ _id: "u1", role: 3 }] } }));
check("isGmEarly: raw player (1)", !C.isGmEarly({ userId: "u1", data: { users: [{ _id: "u1", role: 1 }] } }));
check("isGmEarly: unknown user", !C.isGmEarly({ userId: "zz", data: { users: [{ _id: "u1", role: 4 }] } }));
check("isGmEarly: nothing", !C.isGmEarly(undefined));

// ── state machine ──
let s = C.initialState();
check("starts off", s.phase === "off" && !C.isActive(s));
check("leave from off refused", throws(() => C.reduce(s, { type: "leave:begin" })));
check("enter:done from off refused", throws(() => C.reduce(s, { type: "enter:done" })));
check("unknown action refused", throws(() => C.reduce(s, { type: "boom" })));
s = C.reduce(s, { type: "enter:begin" });
check("entering", s.phase === "entering" && !C.isActive(s));
check("enter twice refused", throws(() => C.reduce(s, { type: "enter:begin" })));
const failed = C.reduce(s, { type: "enter:fail" });
check("enter:fail → off", failed.phase === "off");
s = { ...s, ring: [{ seq: 1, slot: 0 }] };
s = C.reduce(s, { type: "enter:done", at: "T1", by: "GM", origin: { file: "origin.json" } });
check("on", C.isActive(s) && s.enteredBy === "GM" && s.origin.file === "origin.json");
check("enter clears an old ring", s.ring.length === 0);
s = C.reduce(s, { type: "leave:begin" });
check("leaving", s.phase === "leaving" && !C.isActive(s));
check("leave:fail → on", C.reduce(s, { type: "leave:fail" }).phase === "on");
s = C.reduce(s, { type: "leave:done", at: "T2", by: "GM", restored: true });
check("leave:done → off + lastExit", s.phase === "off" && s.lastExit.restored === true && s.enteredAt === null);
check("canDo", C.canDo(s, "enter:begin") && !C.canDo(s, "leave:begin"));

// ── persist / revive ──
check("persist: entering written as off", C.persistable({ ...C.initialState(), phase: "entering" }).phase === "off");
check("persist: leaving written as on", C.persistable({ ...C.initialState(), phase: "leaving" }).phase === "on");
check("revive: null → off", C.revive(null).phase === "off");
check("revive: junk phase → off", C.revive({ phase: "banana" }).phase === "off");
check("revive: on stays on", C.revive({ phase: "on", origin: { file: "origin.json" } }).phase === "on");
check("revive: leaving → on", C.revive({ phase: "leaving" }).phase === "on");
check("revive: missing nextSeq rebuilt from ring", C.revive({ phase: "on", ring: [{ seq: 7, slot: 6 }], nextSeq: null }).nextSeq === 8);
check("revive: non-array ring/log repaired", Array.isArray(C.revive({ ring: 5, log: "x" }).ring));

// ── ring ──
let r = { ...C.initialState(), phase: "on" };
const files = new Set();
for (let i = 0; i < 25; i++) {
  const plan = C.planPoint(r, 10);
  files.add(plan.file);
  if (i >= 10) check(`ring ${i}: evicts the oldest (#${i - 9})`, plan.evicts?.seq === i - 9, `got ${plan.evicts?.seq}`);
  r = C.addPoint(r, plan, { label: `step ${i + 1}`, savedAt: `t${i}` }, 10);
}
check("ring holds 10", r.ring.length === 10);
check("ring is the newest 10, oldest first", r.ring[0].seq === 16 && r.ring[9].seq === 25);
check("ring files bounded to rp-0..rp-9", files.size === 10 && [...files].every((f) => /^rp-\d\.json$/.test(f)));
check("ring slots unique", new Set(r.ring.map((p) => p.slot)).size === 10);
check("nextSeq advances", r.nextSeq === 26);
check("findPoint", C.findPoint(r, 20)?.label === "step 20" && C.findPoint(r, 3) === null);
// a smaller ring after a bigger one drops out-of-range slots
const small = C.addPoint(r, C.planPoint(r, 3), { label: "x" }, 3);
check("ring shrink drops out-of-range slots", small.ring.length <= 3 && small.ring.every((p) => p.slot < 3));
check("label clipped", C.addPoint(C.initialState(), C.planPoint(C.initialState()), { label: "y".repeat(500) }).ring[0].label.length === 120);

// ── log ──
let l = C.initialState();
for (let i = 0; i < 150; i++) l = C.appendLog(l, { kind: "mutate", text: `#${i}` }, "T");
check("log capped", l.log.length === C.LOG_KEEP && l.log[0].text === "#50");
check("log normalizes strings", C.normalizeLog("hello", "T").text === "hello" && C.normalizeLog("hello").kind === "note");
check("log keeps ok=false", C.normalizeLog({ ok: false, text: "x" }).ok === false);
check("persist trims log", C.persistable({ ...C.initialState(), log: new Array(300).fill({ text: "x" }) }).log.length === C.LOG_KEEP);

// ── file names ──
for (const bad of ["../slot-1.json", "slot-1.json", "slot-2.json", "index.json", "SLOT-3.JSON", "slot-1.json.bak", "a/b/c.json", "/abs.json", "x.txt", "", "review/../slot-1.json", ".hidden.json", "a b.json"]) {
  check(`file name refused: "${bad}"`, throws(() => C.safeFileName(bad)));
}
for (const good of ["state.json", "origin.json", "rp-3.json", "quick-1.json", "feedback/PT-0001.json", "review.json"]) {
  check(`file name ok: "${good}"`, !throws(() => C.safeFileName(good)));
}
check("nsPath stays in fu-saves/playtest", C.nsPath("mystery-of-mistilteinn", "rp-0.json") === "worlds/mystery-of-mistilteinn/fu-saves/playtest/rp-0.json");
check("sub-folder slot-1 allowed only inside a sub-folder (not the real slot)", C.nsPath("w", "qs/slot-1.json") === "worlds/w/fu-saves/playtest/qs/slot-1.json");

// ── registries ──
check("7 built-in tabs in order", C.BUILTIN_TABS.map((t) => t.id).join() === "play,travel,events,story,party,inspect,feedback");
check("tab needs id/label", throws(() => C.normalizeTab({ id: "X Y", label: "a" })) && throws(() => C.normalizeTab({ id: "x" })));
check("section needs tab + render", throws(() => C.normalizeSection({ id: "s", tab: "story" })) && !throws(() => C.normalizeSection({ id: "s", tab: "story", render() {} })));
const act = C.normalizeAction({ id: "qs", label: "Quick save", run() {} });
check("action mutates by default", act.mutates === true);
check("action can opt out", C.normalizeAction({ id: "fb", label: "Feedback", mutates: false, run() {} }).mutates === false);
check("widget needs render", throws(() => C.normalizeWidget({ id: "w" })));
const m = new Map([["b", { id: "b", order: 5 }], ["a", { id: "a", order: 5 }], ["c", { id: "c", order: 1 }]]);
check("sorted by order then id", C.sorted(m).map((x) => x.id).join() === "c,a,b");
check("placeholder names the lane", /PT-E/.test(C.placeholderFor("story")) && /PT-C/.test(C.placeholderFor("feedback")));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
