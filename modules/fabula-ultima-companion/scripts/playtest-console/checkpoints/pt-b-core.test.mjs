// Tests for PT-B's pure rules (checkpoint registry, setup steps, variants,
// background fix, state diff, automatic-point policy, rewind journal) and for
// the PT-B contract extensions in playtest-runtime.js (restoreBlob after(),
// markPoint, registerBefore/before). No game required.
//
// What this cannot check: real fetches, the save system, the panel DOM, the
// engine hooks firing in a live event/battle (see the live sandbox run).
//
// Run: node <this file>
import * as C from "./pt-b-core.js";
import { makeStorage } from "../playtest-storage.js";
import { createPlaytest } from "../playtest-runtime.js";

let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

// ── setup steps ─────────────────────────────────────────────────────────────
{
  const ok = C.validateSetup([{ type: "switch", name: "firstFogSeen", on: false }, { type: "variable", name: "Story Phase", value: 2 }, { type: "time", day: 1, period: "evening" }]);
  check("setup: switch/variable/time accepted", ok.ok && ok.steps.length === 3 && ok.steps[2].period === "evening", JSON.stringify(ok.errors));
  check("setup: empty / missing is fine", C.validateSetup(undefined).ok && C.validateSetup([]).steps.length === 0);
  const bad = [
    [[{ type: "runCode", code: "x" }], "unknown step"],
    [[{ type: "switch", name: "a", on: "yes" }], "on must be boolean"],
    [[{ type: "switch", name: "a", on: true, extra: 1 }], "extra field"],
    [[{ type: "variable", name: "v", value: { a: 1 } }], "object value"],
    [[{ type: "variable", name: "v", value: "x".repeat(81) }], "long text"],
    [[{ type: "time", day: 1.5, period: "evening" }], "fractional day"],
    [[{ type: "time", day: 1, period: "dusk" }], "unknown period"],
    [[{ type: "time", day: 1, period: "evening" }, { type: "time", day: 2, period: "morning" }], "two time steps"],
    ["nope", "not a list"],
    [Array.from({ length: 21 }, () => ({ type: "switch", name: "a", on: true })), "too many"],
  ];
  for (const [steps, why] of bad) { const r = C.validateSetup(steps); check(`setup refused: ${why}`, !r.ok && r.steps.length === 0, r.errors[0] ?? ""); }
  check("setup: custom periods", C.validateSetup([{ type: "time", day: 2, period: "dusk" }], { periods: ["dusk"] }).ok);
  check("describeStep", C.describeStep({ type: "time", day: 3, period: "afternoon" }) === "Day 3 afternoon" && C.describeStep({ type: "switch", name: "x", on: false }) === "x off");
}

// ── registry ────────────────────────────────────────────────────────────────
const RAW = {
  version: 1,
  supersededBackgrounds: ["https://x/old-south.webp"],
  chapters: [{ id: "I", title: "Chapter I" }, { id: "III", title: "Chapter III" }],
  checkpoints: [
    { id: "CP06", chapter: "I", title: "Before the First Fog", test: "Walk the town on Day 1 afternoon", source: { kind: "checkpoint", file: "CP06.json" } },
    { id: "CP07", chapter: "I", title: "First Fog", source: { kind: "checkpoint", file: "CP06.json" }, setup: [{ type: "time", day: 1, period: "evening" }] },
    { id: "CP20", chapter: "III", title: "Silas", source: { kind: "review", file: "underground-B.json" }, setup: [{ type: "time", day: 3, period: "afternoon" }],
      variants: [{ id: "fog", label: "Fog out", setup: [{ type: "time", day: 3, period: "evening" }] }, { id: "alt", label: "Other base", source: { kind: "review", file: "underground-A.json" } }] },
    { id: "CP99", chapter: "IX", title: "Broken", source: { kind: "slot", file: "slot-1.json" }, setup: [{ type: "runCode" }] },
    { id: "CP06", chapter: "I", title: "Dup", source: { kind: "checkpoint", file: "x.json" } },
    { id: "../evil", chapter: "I", title: "Bad id", source: { kind: "review", file: "a.json" } },
    { id: "CP98", chapter: "I", title: "Path escape", source: { kind: "review", file: "../slot-1.json" } },
  ],
};
{
  const reg = C.normalizeRegistry(RAW);
  check("registry: chapters kept in order", reg.chapters.map((c) => c.id).join() === "I,III");
  check("registry: 5 entries (dup + bad id dropped)", reg.entries.length === 5, reg.entries.map((e) => e.id).join());
  check("registry: duplicate and bad id reported", reg.errors.some((e) => /CP06 twice/.test(e)) && reg.errors.some((e) => /bad checkpoint id/.test(e)));
  const cp7 = reg.entries.find((e) => e.id === "CP07");
  check("registry: setup normalized", cp7.setup.length === 1 && cp7.setup[0].type === "time" && !cp7.error);
  const broken = reg.entries.find((e) => e.id === "CP99");
  check("registry: broken entry listed with error, no source", !!broken.error && broken.source === null && /unknown chapter/.test(broken.error) && /source.kind/.test(broken.error) && /unknown step type/.test(broken.error), broken.error);
  check("registry: slot files can never be a source", reg.entries.find((e) => e.id === "CP98").error?.includes("bad source file"));
  check("registry: superseded list", reg.superseded.length === 1);
  const cp20 = reg.entries.find((e) => e.id === "CP20");
  const d = C.resolveVariant(cp20, "default"), f = C.resolveVariant(cp20, "fog"), a = C.resolveVariant(cp20, "alt");
  check("variant default = entry source + setup", d.source.file === "underground-B.json" && d.setup[0].period === "afternoon");
  check("variant fog: same base, own setup", f.source.file === "underground-B.json" && f.setup[0].period === "evening" && f.label === "Fog out");
  check("variant alt: own base, inherits setup", a.source.file === "underground-A.json" && a.setup[0].period === "afternoon");
  check("variant unknown → null", C.resolveVariant(cp20, "nope") === null);
  check("registry: wrong version flagged", C.normalizeRegistry({ ...RAW, version: 2 }).errors.some((e) => /version 2/.test(e)));
  check("registry: none → error, no entries", C.normalizeRegistry(null).entries.length === 0 && C.normalizeRegistry(null).errors.length === 1);
}

// ── backgrounds ─────────────────────────────────────────────────────────────
{
  const scenes = new Map([
    ["t01", { name: "T01", src: "https://x/T01_day.webp", painted: true, storyBg: false }],
    ["rs", { name: "R-SOUTH", src: "https://x/new-south.webp", painted: true, storyBg: false }],
    ["ch", { name: "Church", src: "https://x/church_b.webp", painted: true, storyBg: true }],
    ["grey", { name: "Unpainted", src: "worlds/m/assets/blockout/u9.webp", painted: false, storyBg: false }],
    ["inn", { name: "Inn", src: "https://x/inn.webp", painted: true, storyBg: false }],
    ["poll", { name: "Polluted", src: "worlds/m/assets/blockout/p.webp", painted: true, storyBg: false, fallback: "https://x/p_day.webp" }],
    ["poll2", { name: "Polluted, no variant", src: "worlds/m/assets/blockout/q.webp", painted: true, storyBg: false }],
  ]);
  const blob = { data: { sceneBackgrounds: {
    t01: "worlds/m/assets/blockout/t01.webp", rs: "https://x/old-south.webp", ch: "worlds/m/assets/blockout/ch.webp",
    grey: "worlds/m/assets/blockout/other.webp", inn: "https://x/inn_old_but_painted.webp", gone: "worlds/m/assets/blockout/z.webp",
    poll: "worlds/m/assets/blockout/p.webp", poll2: "worlds/m/assets/blockout/q.webp" } } };
  const r = C.fixBackgrounds(blob, scenes, ["https://x/old-south.webp"]);
  const bg = blob.data.sceneBackgrounds;
  check("bg: grey-box on a painted map → painted", bg.t01 === "https://x/T01_day.webp");
  check("bg: superseded R-SOUTH file → new", bg.rs === "https://x/new-south.webp");
  check("bg: story background kept", bg.ch === "worlds/m/assets/blockout/ch.webp");
  check("bg: unpainted map kept", bg.grey === "worlds/m/assets/blockout/other.webp");
  check("bg: other painted picture kept (not superseded)", bg.inn === "https://x/inn_old_but_painted.webp");
  check("bg: unknown scene untouched", bg.gone === "worlds/m/assets/blockout/z.webp");
  check("bg: world scene itself grey-boxed → its painted day variant", bg.poll === "https://x/p_day.webp");
  check("bg: grey world scene without a variant → left alone", bg.poll2 === "worlds/m/assets/blockout/q.webp");
  check("bg: report", r.fixed.join() === "T01,R-SOUTH,Polluted" && r.kept.join() === "Church,Inn", JSON.stringify(r));
  check("bg: no data is a no-op", C.fixBackgrounds({}, scenes).fixed.length === 0);
}

// ── state + diff ────────────────────────────────────────────────────────────
const MOD = "fabula-ultima-companion";
const actor = (sw, vars, day, period, evid = []) => ({
  system: { props: {
    global_switch_table: Object.fromEntries(Object.entries(sw).map(([n, v], i) => [i, { $deleted: false, global_switch_name: n, global_switch_boolean: v ? "on" : "off" }])),
    global_variable_table: Object.fromEntries(Object.entries(vars).map(([n, v], i) => [i, { $deleted: false, global_variable_name: n, global_variable_value: v }])),
  } },
  flags: { [MOD]: { timeState: { day, period }, investigation: { evidence: Object.fromEntries(evid.map((e) => [e, { at: 1 }])), leads: {} } } },
});
{
  const blob = { data: { partyActorData: actor({ a: true, b: false, gone: true }, { "Story Phase": "0" }, 1, "afternoon", ["EV1"]), activeScene: { sceneName: "T01 Market Square" } } };
  const base = C.stateFromBlob(blob);
  check("state: switches/vars/time/evidence/scene", base.switches.a === true && base.switches.b === false && base.variables["Story Phase"] === "0" && base.time.day === 1 && base.evidence.join() === "EV1" && base.scene === "T01 Market Square");
  const deleted = actor({ x: true }, {}, 1, "morning"); deleted.system.props.global_switch_table[0].$deleted = true;
  check("state: deleted table rows ignored", !("x" in C.stateOf(deleted).switches));
  const set = C.applySetupToState(base, [{ type: "time", day: 1, period: "evening" }, { type: "switch", name: "b", on: true }]);
  check("state: setup applied to a copy", set.time.period === "evening" && set.switches.b === true && base.switches.b === false);
  const cur = C.stateOf(actor({ a: true, b: true, c: true }, { "Story Phase": "1" }, 1, "evening", ["EV1", "EV2"]), "R-SOUTH");
  const d = C.diffStates(base, cur);
  const k = d.map((x) => `${x.kind}:${x.name}:${x.from}>${x.to}`);
  check("diff: time, scene, switches, variable, evidence", k.includes("time:Time:Day 1 afternoon>Day 1 evening") && k.includes("scene:Scene:T01 Market Square>R-SOUTH")
    && k.includes("switch:b:off>on") && k.includes("switch:c:off>on") && k.includes("switch:gone:on>off") && k.includes("variable:Story Phase:0>1") && k.includes("evidence:EV2:->held") && !k.some((x) => x.startsWith("switch:a")), k.join(" | "));
  check("diff: equal states → nothing", C.diffStates(base, base).length === 0);
}

// ── automatic points ────────────────────────────────────────────────────────
{
  check("classify: ambient talk is minor", !C.classifyEvent({ types: ["showText", "showText", "wait"] }).major);
  check("classify: a choice is a decision", C.classifyEvent({ types: ["showText", "showChoices"] }).why === "decision");
  check("classify: a battle", C.classifyEvent({ types: ["startBattle"] }).why === "battle");
  check("classify: once-only story", C.classifyEvent({ types: ["showText"], usesRunMemory: true }).why === "once");
  check("classify: long scene writing state", C.classifyEvent({ types: ["showText", "showText", "setSwitch", "showText", "wait", "showText"] }).why === "story");
  check("classify: short switch write is minor", !C.classifyEvent({ types: ["showText", "setSwitch"] }).major);
  check("classify: presets never", !C.classifyEvent({ types: ["showChoices"], preset: true }).major);
  const base = { enabled: true, active: true, busy: false, now: 100000, lastAutoAt: 0, lastConsoleAt: 0, eventRunning: false };
  check("auto: event takes a point", C.autoDecision("event", base).take);
  check("auto: off / mode off / busy refuse", !C.autoDecision("event", { ...base, enabled: false }).take && !C.autoDecision("event", { ...base, active: false }).take && !C.autoDecision("event", { ...base, busy: true }).take);
  check("auto: replay suppressed", !C.autoDecision("event", { ...base, suppressed: true }).take);
  check("auto: map just after a console change refused", !C.autoDecision("map", { ...base, lastConsoleAt: 95000 }).take);
  check("auto: an event right after a console load still gets its point", C.autoDecision("event", { ...base, lastConsoleAt: 99000 }).take);
  check("auto: inside an event never (battle, map, nested event)", !C.autoDecision("battle", { ...base, eventRunning: true }).take && !C.autoDecision("map", { ...base, eventRunning: true }).take && !C.autoDecision("event", { ...base, eventRunning: true }).take);
  check("auto: battle outside an event", C.autoDecision("battle", base).take);
  check("auto: map same scene refused", !C.autoDecision("map", { ...base, sameScene: true }).take);
  check("auto: map gap 60 s", !C.autoDecision("map", { ...base, lastAutoAt: 50000 }).take && C.autoDecision("map", { ...base, lastAutoAt: 30000 }).take);
  check("auto: event gap 8 s", !C.autoDecision("event", { ...base, lastAutoAt: 95000 }).take && C.autoDecision("event", { ...base, lastAutoAt: 90000 }).take);
}

// ── journal + targets ───────────────────────────────────────────────────────
{
  let j = [];
  j = C.journalAdd(j, { seq: 1, kind: "map", sceneId: "A", name: "Inn" });
  j = C.journalAdd(j, { seq: 2, kind: "event", sourceId: "e1", sceneId: "A", name: "Breakfast" });
  j = C.journalAdd(j, { seq: 3, kind: "map", sceneId: "B", name: "Street" });
  j = C.journalAdd(j, { seq: 4, kind: "event", sourceId: "e2", sceneId: "B", name: "Fog" });
  check("journal: decisions start empty", j.every((e) => Array.isArray(e.decisions) && !e.decisions.length));
  const dd = C.journalDecision(j, "e1", { label: "Show Choices" });
  check("journal: decision noted on its event", dd.hit && dd.journal.find((e) => e.seq === 2).decisions.length === 1);
  { const once = C.journalDecision(j, "e1", { label: "Show Choices", row: 3, summary: "A / B" }).journal;
    const twice = C.journalDecision(once, "e1", { label: "Show Choices", row: 3, summary: "A / B", at: 9 }).journal;
    const e = twice.find((x) => x.sourceId === "e1");
    check("journal: the same choice menu reached again (replay) is recorded once", e.decisions.filter((d) => d.row === 3).length === 1 && e.decisions.at(-1).at === 9); }
  check("journal: decision for an event without a point is ignored", !C.journalDecision(j, "zz", { label: "x" }).hit);
  j = dd.journal;
  const live = new Set([1, 2, 3, 4]);
  check("target current = running event", C.pickTarget(j, live, "current", { runningSourceId: "e2" })?.seq === 4);
  check("target current needs a running event", C.pickTarget(j, live, "current", {}) === null);
  check("target previous (running e2) = e1", C.pickTarget(j, live, "previous", { runningSourceId: "e2" })?.seq === 2);
  check("target previous (nothing running) = newest event", C.pickTarget(j, live, "previous", {})?.seq === 4);
  check("target decision = event with a decision", C.pickTarget(j, live, "decision", {})?.seq === 2);
  check("target map = newest other map", C.pickTarget(j, live, "map", { currentSceneId: "B" })?.seq === 1 && C.pickTarget(j, live, "map", { currentSceneId: "C" })?.seq === 3);
  check("target: evicted ring points are skipped", C.pickTarget(j, new Set([3, 4]), "decision", {}) === null && C.journalPrune(j, new Set([3, 4])).length === 2);
  let big = [];
  for (let i = 1; i <= 40; i++) big = C.journalAdd(big, { seq: i, kind: "map" });
  check("journal bounded", big.length === C.JOURNAL_MAX && big[0].seq === 11);
  check("journal: same seq replaces", C.journalAdd(j, { seq: 4, kind: "event", sourceId: "e9" }).filter((e) => e.seq === 4).length === 1);
}

// ── runtime extensions (PT-B, CONTRACT §8) ──────────────────────────────────
{
  const disk = new Map();
  const storage = makeStorage({
    worldId: () => "mystery-of-mistilteinn",
    createDirectory: async () => {},
    upload: async (dir, leaf, text) => { disk.set(`${dir}/${leaf}`, text); return { path: `${dir}/${leaf}` }; },
    fetchJson: async (p) => (disk.has(p) ? JSON.parse(disk.get(p)) : null),
  });
  const game = { sw: false, n: 0 };
  const calls = { capture: 0, restore: [] };
  const saves = {
    blockedReason: () => null,
    capture: async () => { calls.capture++; return { ok: true, blob: { version: 1, label: `L${game.n}`, data: { ...game } } }; },
    restore: async (blob, name) => { calls.restore.push(name); Object.assign(game, blob.data); return { ok: true }; },
  };
  let avail = true;
  const { api } = createPlaytest({ storage, saves, isAvailable: () => avail });
  const before0 = [];
  api.registerBefore("event", async (i) => { before0.push(i.sourceId); });
  await api.before("event", { sourceId: "x" });
  check("before(): does nothing while the mode is off", before0.length === 0);
  check("markPoint refused while off", (await api.markPoint("p")).reason === "mode-off" && calls.capture === 0);
  await api.enter();
  const capAfterEnter = calls.capture;
  await api.before("event", { sourceId: "e1" });
  check("before(): runs the lane callback while on", before0.join() === "e1");
  api.registerBefore("battle", async () => { throw new Error("boom"); });
  let threw = false; try { await api.before("battle", {}); } catch { threw = true; }
  check("before(): a failing callback never throws into the engine", !threw);
  let bad = false; try { api.registerBefore("chat", () => {}); } catch { bad = true; }
  check("registerBefore: unknown kind refused", bad);
  const mp = await api.markPoint("Before event: Breakfast", { reason: "auto-event" });
  check("markPoint: a ring point, nothing changed", mp.ok && mp.point.label === "Before event: Breakfast" && mp.point.reason === "auto-event" && calls.capture === capAfterEnter + 1 && calls.restore.length === 0);
  check("markPoint: on disk", disk.has(`worlds/mystery-of-mistilteinn/fu-saves/playtest/${mp.point.file}`));
  game.sw = true; game.n = 5;
  const order = [];
  const rb = await api.restoreBlob({ version: 1, data: { sw: false, n: 1 } }, "Checkpoint CP07", { after: async ({ point }) => { order.push(`after:${game.n}:${!!point}`); game.n = 7; return { ok: true }; } });
  check("restoreBlob after(): runs after the load, inside the same mutate", rb.ok && order.join() === "after:1:true" && game.n === 7 && calls.restore.at(-1) === "playtest: Checkpoint CP07");
  const pointsBefore = api.status().points.length;
  const rb2 = await api.restoreBlob({ version: 1, data: { n: 2 } }, "Checkpoint bad", { after: async () => ({ ok: false, error: "setup: switch x could not be set" }) });
  check("restoreBlob after(): failure reported, one recovery point", !rb2.ok && rb2.reason === "failed" && /switch x/.test(rb2.error) && api.status().points.length === Math.min(10, pointsBefore + 1));
  const rb3 = await api.restoreBlob({ version: 1, data: { n: 3 } }, "Plain");
  check("restoreBlob without after(): as before", rb3.ok && game.n === 3);
  avail = false;
  check("markPoint: gate", (await api.markPoint("x")).reason === "unavailable");
  const b2 = []; api.registerBefore("event", () => b2.push(1)); await api.before("event", {});
  check("before(): gate (not a Mistilteinn GM) → nothing", b2.length === 0);
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
