// Quest core rules.   node scripts/quest-system/quest-core.test.mjs [path/to/quests.json]
// With a content file it also runs the content check on it.
import { readFileSync } from "node:fs";
import * as Q from "./quest-core.js";

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log(`FAIL  ${label}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);
};
const T1 = { day: 1, period: "morning" }, T2 = { day: 2, period: "evening" };

const { defs, problems } = Q.loadDefs({ quests: [
  { id: "main-1", kind: "main", title: "The Missing", giver: { name: "Matilda" },
    objectives: [{ text: "Talk to Mary" }, { id: "inn", text: "Search the inn", hidden: true }],
    rewards: [{ amount: 500 }, { item: "Guild Badge" }, { text: "The guild's trust", hidden: true }] },
  { id: "herbs", title: "Wild Herbs", giver: { name: "Penny" },
    objectives: [{ id: "get", text: "Gather Wild Herb", count: 5, auto: { item: "Wild Herb" } }, { id: "bonus", text: "Find a Moonbloom", optional: true }],
    rewards: [{ amount: 120 }], limit: { day: 3, period: "night" } },
  { id: "bread", title: "Morning Bread", completeBy: "auto", objectives: ["Carry the bread to the inn"], rewards: [{ item: "Honey Roll", qty: 2 }] },
  { id: "bad", title: "Broken", next: "nope", objectives: [{ text: "x", auto: { type: "fishing" } }], rewards: [{ type: "gem" }] },
] });
eq("no load problems", problems, []);
eq("ids filled", defs.get("main-1").objectives.map((o) => o.id), ["o1", "inn"]);
eq("lint", Q.lint(defs).length, 3);
eq("lint with registered types", Q.lint(defs, { triggers: ["item", "fishing"], rewards: ["zenit", "item", "text", "gem"] }).length, 1);

let s = Q.emptyState();
const run = (op, now = T1) => { const r = Q.apply(s, defs, op, now); if (r.ok) s = r.state; return r; };

// give
let r = run({ op: "give", id: "main-1" });
eq("give ok", [r.ok, s.quests["main-1"].status], [true, "active"]);
eq("give notice + switch", [r.notices.map((n) => n.type), r.switches], [["new"], ["Q_main-1"]]);
eq("give again is a no-op", run({ op: "give", id: "main-1" }).notices, []);
eq("unknown quest refused", run({ op: "give", id: "zzz" }).ok, false);

// player view hides hidden objective + reward
let v = Q.view(defs, "main-1", s.quests["main-1"]);
eq("hidden objective blank for players", v.objectives[1].text, "");
eq("hidden reward is ???", v.rewards[2].type, "hidden");
eq("current objective", v.current, "o1");
eq("GM sees hidden text", Q.view(defs, "main-1", s.quests["main-1"], { gm: true }).objectives[1].text, "Search the inn");

// complete objective, reveal, ready
r = run({ op: "completeObjective", id: "main-1", obj: "o1" });
eq("objective notice", r.notices[0].type, "objective");
eq("not ready while hidden one open", s.quests["main-1"].status, "active");
r = run({ op: "reveal", id: "main-1", obj: "inn" });
eq("reveal notice", r.notices[0].type, "revealed");
r = run({ op: "completeObjective", id: "main-1", obj: "inn" });
eq("ready after last", s.quests["main-1"].status, "ready");
eq("ready report line", Q.view(defs, "main-1", s.quests["main-1"]).report, "Report back to Matilda");
r = run({ op: "complete", id: "main-1" });
eq("complete pays zenit + item, not text", r.pay[0].rewards.map((x) => x.type), ["zenit", "item"]);
eq("done switch", r.switches, ["Q_main-1_DONE"]);
eq("complete twice pays once", run({ op: "complete", id: "main-1" }).pay, []);

// counter + optional + back from ready
run({ op: "give", id: "herbs" });
r = run({ op: "advance", id: "herbs", obj: "get", n: 2 });
eq("progress notice", [r.notices[0].type, r.notices[0].count], ["progress", 2]);
run({ op: "sync", id: "herbs", counts: { get: 5 } });
eq("count full → ready (optional ignored)", s.quests.herbs.status, "ready");
run({ op: "sync", id: "herbs", counts: { get: 3 } });
eq("bag count drops → active again", [s.quests.herbs.status, s.quests.herbs.obj.get.c], ["active", 3]);
eq("count clamps", (run({ op: "setCount", id: "herbs", obj: "get", n: 99 }), s.quests.herbs.obj.get.c), 5);

// time limit
run({ op: "reopenObjective", id: "herbs", obj: "get" });
r = run({ op: "tick" }, { day: 3, period: "night" });
eq("not missed on the last period", s.quests.herbs.status, "active");
r = run({ op: "tick" }, { day: 4, period: "morning" });
eq("missed after the limit", [s.quests.herbs.status, r.notices[0]?.type], ["missed", "missed"]);

// auto complete
r = run({ op: "give", id: "bread" });
r = run({ op: "completeObjective", id: "bread", obj: "o1" });
eq("completeBy auto → done + paid", [s.quests.bread.status, r.pay.length], ["done", 1]);

// hold rewards
s = Q.emptyState();
run({ op: "give", id: "main-1" });
r = run({ op: "complete", id: "main-1", rewards: "hold" });
eq("hold pays nothing", r.pay, []);
eq("then payRewards pays", run({ op: "payRewards", id: "main-1" }).pay.length, 1);

// hidden quest: no notices
r = run({ op: "create", def: { title: "Draft", objectives: ["A"] } });
const did = r.id;
eq("GM draft hidden, quiet", [s.quests[did].shown, r.notices.length], [false, 0]);
eq("draft progress quiet", run({ op: "completeObjective", id: did, obj: "o1" }).notices, []);
eq("players don't see draft", Q.visibleTo(s.quests[did], null), false);
r = run({ op: "show", id: did });
eq("show announces as new", r.notices[0]?.type, "new");

// editor ops fork content
s = Q.emptyState();
run({ op: "give", id: "herbs" });
run({ op: "edit", id: "herbs", patch: { title: "Herbs for Penny" } });
eq("fork keeps content untouched", [s.quests.herbs.def.title, defs.get("herbs").title], ["Herbs for Penny", "Wild Herbs"]);
run({ op: "addObjective", id: "herbs", obj: { text: "Bring them back" } });
eq("added objective id", s.quests.herbs.def.objectives.map((o) => o.id), ["get", "bonus", "o3"]);
run({ op: "moveObjective", id: "herbs", obj: "o3", to: 0 });
eq("moved", s.quests.herbs.def.objectives[0].id, "o3");
run({ op: "addReward", id: "herbs", reward: { type: "item", item: "Remedy", uuid: "Item.abc" } });
run({ op: "addReward", id: "herbs", reward: { type: "item", item: "Remedy", uuid: "Item.abc" } });
eq("same item stacks", s.quests.herbs.def.rewards.find((x) => x.item === "Remedy").qty, 2);
run({ op: "addReward", id: "herbs", reward: { amount: 50 } });
eq("zenit adds to zenit", s.quests.herbs.def.rewards.filter((x) => x.type === "zenit").map((x) => x.amount), [170]);
run({ op: "hideReward", id: "herbs", reward: "*" });
eq("hide all rewards", Q.view(defs, "herbs", s.quests.herbs).rewards.every((x) => x.type === "hidden"), true);
const before = JSON.parse(JSON.stringify(s.quests.herbs));
run({ op: "removeObjective", id: "herbs", obj: "o3" });
run({ op: "restore", id: "herbs", rec: before });
eq("undo restores", s.quests.herbs.def.objectives.length, 3);
eq("parse /5", Q.parseObjectiveText("Gather herbs /5"), { text: "Gather herbs", count: 5 });
eq("batch all-or-nothing", run({ op: "batch", ops: [{ op: "give", id: "bread" }, { op: "give", id: "nope" }] }).ok, false);
eq("batch left state alone", !!s.quests.bread, false);
eq("notes", (run({ op: "setNotes", id: "herbs", text: "ask Goldwyn" }), s.quests.herbs.notes.party), "ask Goldwyn");
eq("GM notes hidden from player view", Q.view(defs, "herbs", { ...s.quests.herbs, notes: { gm: "secret" } }).notes.gm, "");
eq("time stamps", [s.quests.herbs.at, Q.apply(s, defs, { op: "advance", id: "herbs", obj: "get" }, T2).state.quests.herbs.upd], [T1, T2]);

const file = process.argv[2];
if (file) {
  const { defs: d2, problems: p2 } = Q.loadDefs(JSON.parse(readFileSync(file, "utf8")));
  const all = [...p2, ...Q.lint(d2)];
  console.log(`content ${file}: ${d2.size} quests, ${all.length} problem(s)`);
  for (const p of all) console.log("  - " + p);
  if (all.length) fail++;
}
console.log(`quest-core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
