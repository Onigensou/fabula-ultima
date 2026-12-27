// Tests for the Playtest Console runtime with a fake disk and a fake save
// system. No game required.
// Covers: enter/leave (origin snapshot, restore, keep), mutate (recovery
// point first, refusal while off, refusal without a snapshot, fn errors),
// ring rotation on disk (bounded files), rewind safety (an overwritten ring
// file is refused), busy guard, GM/profile gate on every call, the files API
// guard, registries and mode listeners.
//
// What this cannot check: real Foundry uploads, a real save-system capture or
// load, the panel DOM (see the live sandbox test in the lane report).
//
// Run: node <this file>
import { makeStorage } from "./playtest-storage.js";
import { createPlaytest } from "./playtest-runtime.js";

let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

function world(extra = {}) {
  const disk = new Map();                 // path → text
  const dirs = new Set();
  const game = { sw: false, n: 0 };       // the "game state" a snapshot captures
  const calls = { capture: 0, restore: [] };
  let gm = true, captureFails = false, restoreFails = false;
  const storage = makeStorage({
    worldId: () => "mystery-of-mistilteinn",
    createDirectory: async (d) => { if (dirs.has(d)) throw new Error("exists"); dirs.add(d); },
    upload: async (dir, leaf, text) => { disk.set(`${dir}/${leaf}`, text); return { status: "success", path: `${dir}/${leaf}` }; },
    fetchJson: async (p) => (disk.has(p) ? JSON.parse(disk.get(p)) : null),
  });
  const saves = {
    blockedReason: () => (gm ? null : "GM only"),
    capture: async () => { calls.capture++; return captureFails ? { ok: false, error: "extract failed: npcData" } : { ok: true, blob: { version: 1, label: `L${game.n}`, data: { ...game } } }; },
    restore: async (blob, name) => { calls.restore.push(name); if (restoreFails) return { ok: false, error: "apply failed: partyData" }; Object.assign(game, blob.data); return { ok: true }; },
  };
  let t = 0;
  const changes = [];
  const rt = createPlaytest({
    storage, saves,
    isAvailable: () => gm,
    now: () => `2026-12-27T00:00:${String(t++).padStart(2, "0")}Z`,
    userName: () => "Gamemaster",
    sceneName: () => "Sleeping Sheep Inn",
    onChange: (why) => changes.push(why),
    ...extra,
  });
  return {
    ...rt, disk, game, calls, changes,
    setGM: (v) => { gm = v; },
    setCaptureFails: (v) => { captureFails = v; },
    setRestoreFails: (v) => { restoreFails = v; },
    files: () => [...disk.keys()].sort(),
  };
}
const NS = "worlds/mystery-of-mistilteinn/fu-saves/playtest";

// ── 1. load on a fresh world: off, nothing written ──
{
  const w = world();
  await w.internal.load();
  check("fresh world: off", w.api.status().phase === "off" && !w.api.isActive());
  check("fresh world: no file written by load", w.disk.size === 0);
}

// ── 2. mutate refused while off ──
{
  const w = world();
  await w.internal.load();
  let ran = false;
  const r = await w.api.mutate("Flip test switch", () => { ran = true; });
  check("mutate while off: refused", !r.ok && r.reason === "mode-off" && !ran);
  check("mutate while off: no snapshot, no file", w.calls.capture === 0 && w.disk.size === 0);
}

// ── 3. enter: origin snapshot first, state persisted ──
const w = world();
await w.internal.load();
const modes = [];
w.api.onModeChange((m) => modes.push(m.phase));
w.game.n = 1;
const e1 = await w.api.enter();
check("enter ok", e1.ok && w.api.isActive(), JSON.stringify(e1));
check("enter: origin.json written in the namespace", w.disk.has(`${NS}/origin.json`));
check("enter: state.json says on", JSON.parse(w.disk.get(`${NS}/state.json`)).phase === "on");
check("enter: origin holds the game", JSON.parse(w.disk.get(`${NS}/origin.json`)).data.n === 1);
check("enter: mode listeners saw entering → on", modes.join() === "entering,on", modes.join());
check("enter twice refused", (await w.api.enter()).reason === "already-on");
check("only namespace files", w.files().every((f) => f.startsWith(NS + "/")));

// ── 4. mutate: recovery point BEFORE fn, then fn, then log ──
let seenAtRun = null;
const m1 = await w.api.mutate("Flip test switch", ({ point }) => {
  seenAtRun = JSON.parse(w.disk.get(`${NS}/${point.file}`)).data.sw;
  w.game.sw = true; w.game.n = 2;
  return "done";
});
check("mutate ok", m1.ok && m1.result === "done" && m1.point.seq === 1, JSON.stringify(m1));
check("mutate: snapshot existed before fn ran and held the OLD state", seenAtRun === false);
check("mutate: point labelled + scene", m1.point.label === "Flip test switch" && m1.point.sceneName === "Sleeping Sheep Inn");
check("mutate: logged", w.api.getLog().some((e) => e.kind === "mutate" && e.text === "Flip test switch" && e.point === 1));
check("mutate: state.json has the ring entry", JSON.parse(w.disk.get(`${NS}/state.json`)).ring.length === 1);

// fn that throws: point kept, error reported
const m2 = await w.api.mutate("Broken action", () => { throw new Error("kaboom"); });
check("mutate fn throws: reported", !m2.ok && m2.reason === "threw" && /kaboom/.test(m2.error) && m2.point.seq === 2);
check("mutate fn throws: logged as failed", w.api.getLog().some((e) => e.ok === false && /kaboom/.test(e.text)));
// fn that returns { ok:false }
const m3 = await w.api.mutate("Soft fail", () => ({ ok: false, error: "nope" }));
check("mutate fn {ok:false}: reported", !m3.ok && m3.reason === "failed" && m3.error === "nope");

// no snapshot → fn never runs
w.setCaptureFails(true);
let ran = false;
const m4 = await w.api.mutate("Needs a snapshot", () => { ran = true; });
check("mutate without snapshot: refused, fn not run", !m4.ok && m4.reason === "snapshot-failed" && !ran);
w.setCaptureFails(false);

// ── 5. ring rotation on disk ──
for (let i = 0; i < 20; i++) await w.api.mutate(`step ${i}`, () => { w.game.n = 100 + i; });
const rp = w.files().filter((f) => /\/rp-\d+\.json$/.test(f));
check("ring files bounded (10)", rp.length === 10, rp.length + "");
check("namespace holds only state/origin/rp files", w.files().length === 12, w.files().join(","));
const pts = w.api.status().points;
check("status: 10 points newest first", pts.length === 10 && pts[0].seq > pts[9].seq);

// ── 6. rewind: refuses an overwritten ring file, restores a good one ──
const newest = pts[0];
const before = w.calls.capture;
w.game.n = 999;
const rw = await w.api.restorePoint(newest.seq);
check("rewind ok", rw.ok, JSON.stringify(rw));
check("rewind: recovery point of NOW taken first", w.calls.capture === before + 1);
check("rewind: game back to the point", w.game.n === 100 + 18, String(w.game.n));
// the oldest point is evicted by the next write → its seq no longer matches the file
const oldest = w.api.status().points.at(-1);
await w.api.mutate("evict", () => {});
const gone = await w.api.restorePoint(oldest.seq);
check("rewind to an evicted point refused", !gone.ok && (gone.reason === "no-point" || gone.reason === "point-unreadable"), gone.reason);
// a ring file overwritten under a still-listed entry
const victim = w.api.status().points[3];
w.disk.set(`${NS}/${victim.file}`, JSON.stringify({ version: 1, data: { n: -1 }, playtest: { seq: 12345 } }));
const bad = await w.api.restorePoint(victim.seq);
check("rewind to a mismatched file refused", !bad.ok && bad.reason === "point-unreadable");

// ── 7. busy guard ──
let release;
const slow = w.api.mutate("slow", () => new Promise((r) => { release = r; }));
await new Promise((r) => setTimeout(r, 0));
const clash = await w.api.mutate("clash", () => {});
check("second mutate while one runs: busy", !clash.ok && clash.reason === "busy");
check("status shows busy", w.api.status().busy === "mutate");
release(); await slow;
check("busy cleared", w.api.status().busy === null);

// ── 8. gate re-checked on every call ──
w.setGM(false);
check("non-GM: mutate refused", (await w.api.mutate("x", () => {})).reason === "unavailable");
check("non-GM: leave refused", (await w.api.leave({ restore: true })).reason === "unavailable");
check("non-GM: capture refused", (await w.api.capture()).reason === "unavailable");
check("non-GM: log refused", w.api.log("x") === false);
let threw = false; try { await w.api.files.write("x.json", {}); } catch { threw = true; }
check("non-GM: files.write refused", threw);
w.setGM(true);

// ── 9. files API guard ──
for (const n of ["state.json", "origin.json", "rp-0.json", "../slot-1.json", "slot-1.json", "index.json"]) {
  let t = false; try { await w.api.files.write(n, {}); } catch { t = true; }
  check(`files.write refuses "${n}"`, t);
}
await w.api.files.write("feedback/PT-0001.json", { note: "hi" });
check("files.write in a sub-folder", w.disk.has(`${NS}/feedback/PT-0001.json`));
check("files.read", (await w.api.files.read("feedback/PT-0001.json")).note === "hi");

// ── 10. restoreBlob / capture for PT-B ──
const cap = await w.api.capture();
check("capture returns a blob, writes nothing", cap.ok && cap.blob.data && !w.files().some((f) => /quick/.test(f)));
w.game.n = 5;
const rb = await w.api.restoreBlob({ version: 1, data: { n: 77, sw: false } }, "Checkpoint CP06");
check("restoreBlob goes through mutate", rb.ok && w.game.n === 77 && rb.point.label === "Checkpoint CP06");
check("restoreBlob refuses junk", (await w.api.restoreBlob({ nope: 1 })).reason === "bad-blob");

// ── 11. leave + restore original ──
w.game.n = 4242; w.game.sw = true;
const capBefore = w.calls.capture;
const lv = await w.api.leave({ restore: true });
check("leave(restore) ok", lv.ok && lv.restored && !w.api.isActive(), JSON.stringify(lv));
check("leave(restore): game is the origin again", w.game.n === 1 && w.game.sw === false);
check("leave(restore): recovery point taken first", w.calls.capture === capBefore + 1);
check("leave(restore): state.json off", JSON.parse(w.disk.get(`${NS}/state.json`)).phase === "off");
check("after leave: mutate refused", (await w.api.mutate("x", () => {})).reason === "mode-off");

// ── 12. leave + keep ──
{
  const k = world();
  await k.internal.load();
  await k.api.enter();
  await k.api.mutate("change", () => { k.game.n = 9; });
  const r = await k.api.leave({ restore: false });
  check("leave(keep) ok, game kept", r.ok && !r.restored && k.game.n === 9 && k.calls.restore.length === 0);
}

// ── 13. restore must work even when a fresh snapshot cannot be made ──
{
  const k = world();
  await k.internal.load();
  k.game.n = 1; await k.api.enter();
  k.game.n = 50;
  k.setCaptureFails(true);
  const r = await k.api.leave({ restore: true });
  check("leave(restore) with a broken capture still restores", r.ok && k.game.n === 1);
  check("…and logs the missing recovery point", k.api.getLog().some((e) => e.kind === "warn"));
}

// ── 14. restore fails → mode stays on ──
{
  const k = world();
  await k.internal.load();
  await k.api.enter();
  k.setRestoreFails(true);
  const r = await k.api.leave({ restore: true });
  check("leave(restore) failure: still on", !r.ok && r.reason === "restore-failed" && k.api.isActive());
}

// ── 15. enter fails when the origin cannot be saved → stays off, nothing persisted ──
{
  const k = world();
  await k.internal.load();
  k.setCaptureFails(true);
  const r = await k.api.enter();
  check("enter without origin: refused, off", !r.ok && r.reason === "origin-failed" && !k.api.isActive());
  check("enter without origin: no state file", !k.disk.has(`${NS}/state.json`));
}

// ── 16. reload: mode survives, ring survives ──
{
  const k = world();
  await k.internal.load();
  await k.api.enter();
  await k.api.mutate("a", () => {});
  const k2 = createPlaytest({ storage: makeStorage({ worldId: () => "mystery-of-mistilteinn", createDirectory: async () => {}, upload: async (d, l, t) => { k.disk.set(`${d}/${l}`, t); return { path: `${d}/${l}` }; }, fetchJson: async (p) => (k.disk.has(p) ? JSON.parse(k.disk.get(p)) : null) }), saves: {}, isAvailable: () => true });
  await k2.internal.load();
  check("reload: still on", k2.api.isActive());
  check("reload: ring kept", k2.api.status().points.length === 1);
}

// ── 17. registries ──
{
  const k = world();
  const off = k.api.registerSection({ id: "pt-e.switches", tab: "story", title: "Switches", render() {} });
  k.api.registerQuickAction({ id: "pt-c.feedback", label: "Record feedback", mutates: false, run() {} });
  k.api.registerHomeWidget({ id: "pt-b.checkpoints", title: "Checkpoints", render() {} });
  k.api.registerTab({ id: "debug", label: "Debug", order: 80 });
  check("section registered", k.internal.sections("story").length === 1);
  check("action registered (non-mutating)", k.internal.actions()[0].mutates === false);
  check("widget registered", k.internal.widgets().length === 1);
  check("extra tab after the 7", k.internal.tabs().map((t) => t.id).join() === "play,travel,events,story,party,inspect,feedback,debug");
  off();
  check("unregister", k.internal.sections("story").length === 0);
  check("registry changes announced", ["sections", "actions", "widgets", "tabs"].every((x) => k.changes.includes(x)));
}

// ── 18. PT-QA regression: every shell load ends the running event / battle FIRST ──
// Live bug (sbx8, 12-27): leave({ restore: true }) while the First Fog ran left the event
// alive ("Waiting for the GM") over the restored original session, mode OFF.
{
  const order = [];
  let running = true;                     // a fake running event
  const k = world({ stopActivity: async () => { order.push("stop"); running = false; } });
  await k.internal.load();
  await k.api.enter();
  const restoreOrig = k.calls.restore.push.bind(k.calls.restore);
  k.calls.restore.push = (name) => { order.push(`restore:${running ? "event-still-running" : "clean"}`); return restoreOrig(name); };
  await k.api.mutate("a", () => {});
  const seq = k.api.status().points[0].seq;
  running = true; await k.api.restorePoint(seq);
  running = true; await k.api.restoreOrigin();
  running = true; await k.api.restoreBlob({ version: 1, data: { sw: true } }, "checkpoint");
  running = true; await k.api.leave({ restore: true });
  check("stop before every load (rewind, start over, restoreBlob, leave+restore)", order.join() === "stop,restore:clean,stop,restore:clean,stop,restore:clean,stop,restore:clean", order.join());
  // leave(keep) changes nothing: no stop, no load
  const k2 = world({ stopActivity: async () => { order.push("stop2"); } });
  await k2.internal.load(); await k2.api.enter(); await k2.api.leave({ restore: false });
  check("leave(keep) does not end the running event", !order.includes("stop2"));
  // a stop that throws: logged, the load still runs
  const k3 = world({ stopActivity: async () => { throw new Error("abort failed"); } });
  await k3.internal.load(); await k3.api.enter();
  const r3 = await k3.api.leave({ restore: true });
  check("stop throws: the restore still runs", r3.ok && k3.calls.restore.length === 1);
  check("stop throws: logged", k3.api.getLog(10).some((e) => /Could not end the running event/.test(e.text)));
}

// ── 19. PT-QA regression: an event start asked for during a load is judged on the loaded state ──
// Live bug (PT-B cell 10, sbx8 12-27): the rewind aborted the First Fog on R-SOUTH; the walking client,
// standing in the R-SOUTH fog tile, asked for it at once; the GM started it AFTER the restore had put
// the table back on T01. It ran beside the replayed event and pulled the GM off the replay's Change Scene.
{
  let releaseLoad; const loadGate = new Promise((r) => { releaseLoad = r; });
  let activeScene = "R-SOUTH";
  // the fake save system's restore is instant: the load is held open through stopActivity, and moves the table to T01
  const k2 = world({ eventStale: (i) => !i.preset && i.sceneId !== activeScene, stopActivity: async () => { await loadGate; activeScene = "T01"; } });
  await k2.internal.load(); await k2.api.enter(); await k2.api.mutate("a", () => {});
  const p2 = k2.api.status().points[0].seq;
  const rewinding = k2.api.restorePoint(p2);
  await new Promise((r) => setTimeout(r, 30));
  const staleAsk = k2.api.before("event", { sceneId: "R-SOUTH", sourceId: "sdqe8" });
  const freshAsk = k2.api.before("event", { sceneId: "T01", sourceId: "Ruai3" });
  const presetAsk = k2.api.before("event", { sceneId: "THEATRE", sourceId: "slate", preset: true });
  const battleAsk = k2.api.before("battle", { sceneId: "R-SOUTH" });
  setTimeout(() => releaseLoad(), 300);
  const [stale, fresh, preset, battle] = await Promise.all([staleAsk, freshAsk, presetAsk, battleAsk]);
  await rewinding;
  check("start asked during a load, map left by the load → cancelled (false)", stale === false, String(stale));
  check("start asked during a load, on the loaded map → runs", fresh === undefined, String(fresh));
  check("preset during a load → runs", preset === undefined, String(preset));
  check("battle is never cancelled", battle === undefined, String(battle));
  check("dropped start logged", k2.api.getLog(10).some((e) => /Event start dropped/.test(e.text)));
  // no load running: never cancelled, even off-map (the engine's own rules decide)
  check("no load: off-map start not judged here", (await k2.api.before("event", { sceneId: "ELSEWHERE", sourceId: "x" })) === undefined);
  // a lane callback returning false cancels an event (CONTRACT §8 extension)
  const off = k2.api.registerBefore("event", async () => false);
  check("lane callback false → cancelled", (await k2.api.before("event", { sceneId: "T01", sourceId: "y" })) === false);
  off();
  // mode off, no load: inert as before
  await k2.api.leave({ restore: false });
  check("mode off, no load → inert", (await k2.api.before("event", { sceneId: "ELSEWHERE", sourceId: "z" })) === undefined);

}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
