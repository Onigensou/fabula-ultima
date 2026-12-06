/**
 * Progression guard: a player's client cannot write Skill Points, level, EXP or
 * class levels; the GM gets a ledger line when SP stops matching.
 * Case: Keren's +1 Skill Point (11-21, 12-05), see progression-guard.js.
 * Run: node scripts/levelup-system/progression-guard.test.mjs
 */
import { stripProgression, touchesProgression, spDrift, installProgressionGuard, ALARM_SETTLE_MS } from "./progression-guard.js";

let pass = 0, fail = 0;
const ok = (cond, label, extra) => { if (cond) pass++; else { fail++; console.log("FAIL", label, extra ?? ""); } };
const clone = (o) => JSON.parse(JSON.stringify(o));

const source = { system: { props: {
  level: "49", skill_point: 0, skill_point_bonus: "0", experience: "12.5", current_hp: "100",
  class_list: { 0: { class_name: "Spell Fencer", level: "4" }, 1: { class_name: "Darkblade", level: "10" } },
} } };

// ── stripProgression ──
{
  const c = { system: { props: { skill_point: 1, current_hp: "90" } } };
  const d = stripProgression(c, source);
  ok(!("skill_point" in c.system.props) && c.system.props.current_hp === "90", "stale SP dropped, HP kept", JSON.stringify(c));
  ok(d.includes("skill_point"), "reports skill_point");
}
{
  const c = { "system.props.level": "50", "system.props.experience": "0", "system.props.notes": "x" };
  stripProgression(c, source);
  ok(Object.keys(c).join() === "system.props.notes", "dotted level/exp dropped, notes kept", JSON.stringify(c));
}
{ // the sheet sends the whole table: unchanged rows pass, a level edit is dropped, other columns kept
  const c = { system: { props: { class_list: { 0: { class_name: "Spell Fencer", level: "5", note: "hi" }, 1: { class_name: "Darkblade", level: "10" } } } } };
  stripProgression(c, source);
  const t = c.system.props.class_list;
  ok(!("level" in t[0]) && t[0].note === "hi" && t[1].level === "10", "class row level edit dropped, rest kept", JSON.stringify(t));
}
{ // number vs string of the same value is not a change
  const c = { system: { props: { class_list: { 0: { level: 4 } } } } };
  const d = stripProgression(c, source);
  ok(d.length === 0 && c.system.props.class_list[0].level === 4, "same level as number passes");
}
{ // new row / deleted row / dotted row level
  const c = { system: { props: { class_list: { 0: { $deleted: true }, 7: { class_name: "Elementalist", level: "1" } } } }, "system.props.class_list.1.level": "11" };
  stripProgression(c, source);
  ok(!("7" in c.system.props.class_list) && !("$deleted" in c.system.props.class_list[0]) && !("system.props.class_list.1.level" in c), "new row, row delete, dotted row level all dropped", JSON.stringify(c));
}
{ // plain update untouched
  const c = { system: { props: { current_hp: "5" } }, name: "Keren" };
  const before = clone(c);
  ok(stripProgression(c, source).length === 0 && JSON.stringify(c) === JSON.stringify(before), "unrelated update untouched");
}
ok(touchesProgression({ system: { props: { class_list: {} } } }) && touchesProgression({ "system.props.skill_point": 1 }) && !touchesProgression({ system: { props: { current_hp: 1 } } }), "touchesProgression");

// ── spDrift ──
{
  const d = spDrift(source.system.props);
  ok(d.drift === -35 && d.expected === 35, "drift math (49 - 14 = 35 expected, has 0 = -35)", JSON.stringify(d));
  const k = { level: "49", skill_point: 0, skill_point_bonus: "0", class_list: { 0: { level: "49" }, 1: { level: "1", $deleted: true } } };
  ok(spDrift(k).drift === 0, "deleted rows ignored");
  ok(spDrift({ ...k, skill_point: 1 }).drift === 1, "extra point = drift 1");
}

// ── installed hooks ──
const mkHooks = () => { const h = {}; return { h, on: (n, f) => (h[n] ??= []).push(f), once: (n, f) => (h[n] ??= []).push(f) }; };
const mkActor = (props) => ({ id: "K", name: "Keren", uuid: "Actor.K", hasPlayerOwner: true, _source: { system: { props } } });

{ // player client: guard strips; GM client: guard does nothing
  const H = mkHooks();
  const player = { user: { id: "P", isGM: false }, users: { get: () => null, filter: () => [] }, actors: [] };
  globalThis.ui = { notifications: { info() {} } };
  installProgressionGuard({ Hooks: H, game: player });
  const c = { system: { props: { skill_point: 2 } } };
  H.h.preUpdateActor[0](mkActor(clone(source.system.props)), c, {}, "P");
  ok(!("skill_point" in c.system.props), "player client: preUpdate strips SP");

  const H2 = mkHooks();
  installProgressionGuard({ Hooks: H2, game: { user: { id: "G", isGM: true }, users: { activeGM: { id: "G" } }, actors: [] } });
  const c2 = { system: { props: { skill_point: 2 } } };
  H2.h.preUpdateActor[0](mkActor(clone(source.system.props)), c2, {}, "G");
  ok(c2.system.props.skill_point === 2, "GM client: untouched");
}

{ // alarm: settled drift change -> one whispered ledger line; transient mid-spend gap -> none
  const H = mkHooks();
  const props = { level: "49", skill_point: 0, skill_point_bonus: "0", class_list: { 0: { level: "49" } } };
  const actor = mkActor(props);
  const msgs = [];
  globalThis.ChatMessage = { create: async (m) => msgs.push(m) };
  const users = [{ id: "G", isGM: true, name: "Gamemaster" }, { id: "P", isGM: false, name: "Blumairwen" }];
  const game = { user: users[0], users: Object.assign([...users], { activeGM: users[0], get: (id) => users.find((u) => u.id === id) }), actors: Object.assign([actor], { get: () => actor }) };
  const api = installProgressionGuard({ Hooks: H, game });
  H.h.ready[0]();
  ok(api.lastDrift.get("K") === 0, "baseline drift 0");

  // a spend: class row first (gap +1), debit 50 ms later (gap 0) -> no line
  props.level = "50"; props.skill_point = 1;   // EXP level-up mints level + point together
  H.h.updateActor[0](actor, { system: { props: { level: "50", skill_point: 1 } } }, {}, "G");
  props.class_list[0].level = "50";
  H.h.updateActor[0](actor, { system: { props: { class_list: {} } } }, {}, "G");
  props.skill_point = 0;
  H.h.updateActor[0](actor, { system: { props: { skill_point: 0 } } }, {}, "G");
  await new Promise((r) => setTimeout(r, ALARM_SETTLE_MS + 200));
  ok(msgs.length === 0, "normal level-up + spend: no ledger line", JSON.stringify(msgs));

  // the Keren case: SP comes back up by one with no level
  props.skill_point = 1;
  H.h.updateActor[0](actor, { system: { props: { skill_point: 1 } } }, {}, "P");
  await new Promise((r) => setTimeout(r, ALARM_SETTLE_MS + 200));
  ok(msgs.length === 1 && /has 1, should have 0/.test(msgs[0].flags["fabula-ultima-companion"].levelupLedger.text) && /Blumairwen/.test(msgs[0].content), "extra point: one ledger line naming the sender", JSON.stringify(msgs));
  ok(JSON.stringify(msgs[0]?.whisper) === '["G"]', "whispered to GM");

  // same gap again: no repeat
  H.h.updateActor[0](actor, { system: { props: { skill_point: 1 } } }, {}, "P");
  await new Promise((r) => setTimeout(r, ALARM_SETTLE_MS + 200));
  ok(msgs.length === 1, "unchanged gap: no repeat line");
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
