// Necromancer take router: the plan soloSpec builds from the row, the running action and the caster; the Pulse switch.
//   node modules/fabula-ultima-companion/scripts/necro/necro-anim.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";
const ae = (name, o = {}) => ({ name, disabled: false, statuses: new Set(o.statuses ?? []), flags: { [NS]: o.flags ?? {} } });
const actor = (id, o = {}) => ({ id, uuid: "Actor." + id, name: id, effects: { contents: o.effects ?? [] },
  items: { contents: (o.items ?? []).map(([n, lv]) => ({ name: n, system: { props: { level: lv } } })) }, getActiveTokens: () => [{ uuid: "Tok." + id }] });
const keren = actor("keren", { items: [["Beyond the Realms of Death", 3]], effects: [ae("Grave Points", { flags: { charges: 4 } })] });
const empty = actor("empty", { items: [["Beyond the Realms of Death", 2]] });
const orc = actor("orc"), weak = actor("weak", { effects: [ae("Weak", { statuses: ["weak"] })] });
const TOK = { "Tok.keren": keren, "Tok.orc": orc, "Tok.weak": weak };
globalThis.fromUuidSync = (u) => (TOK[u] ? { actor: TOK[u] } : Object.values(TOK).find((a) => a.uuid === u) ?? null);
let LIVE = null;
globalThis.FUCompanion = { api: { experimental: { battleDirector: { getActiveDirector: () => ({ ctx: { actionResult: LIVE } }) } } } };
const R = await import("./necro-anim.js");
const P = await import("./necro-pulse-cue.js");
const item = (parent) => ({ name: "x", parent: { ...parent, documentName: "Actor" } });
const plan = (s) => JSON.parse(s.variant);
const F = (move) => ({ family: "necro", move, turn: "none" });

let s = await R.soloSpec(F("nc_save"), "nc_save", null, item(keren)), p = plan(s);
ok("save gp = Grave Points", p.gp === 4, JSON.stringify(p)); ok("save sl = Beyond SL", p.sl === 3); ok("save keeps row targets", !s.targetTokenUuids);
ok("script present", typeof s.script === "string" && s.script.length > 1000);
p = plan(await R.soloSpec(F("nc_save"), "nc_save", null, item(empty))); ok("save gp floor 1", p.gp === 1 && p.sl === 2);
p = plan(await R.soloSpec(F("nc_bell"), "nc_bell:1", null, item(keren))); ok("bell opt 1", p.opt === 1 && p.m === "nc_bell");
p = plan(await R.soloSpec(F("nc_bell"), "nc_bell:0", null, item(keren))); ok("bell opt 0", p.opt === 0);
p = plan(await R.soloSpec(F("nc_pulse"), "nc_pulse:off", null, item(keren))); ok("pulse off", p.mode === 1);
p = plan(await R.soloSpec(F("nc_pulse"), "nc_pulse:on", null, item(keren))); ok("pulse on", p.mode === 0);
p = plan(await R.soloSpec({ family: "necro", move: "nc_speak", turn: "nc_speak" }, "nc_speak", null, item(keren))); ok("speak take", p.m === "nc_speak");
p = plan(await R.soloSpec(F("nc_gain"), "nc_gain", null, item(keren))); ok("gain beyond", p.src == null);
LIVE = { attacker: { tokenUuid: "Tok.keren", actorUuid: "Actor.keren" }, hitTokenUuids: ["Tok.orc", "Tok.weak"] };
s = await R.soloSpec(F("nc_gain"), "nc_gain:fear", null, item(keren)); p = plan(s);
ok("gain fear src", p.src === 1); ok("fear wisp from the Weak one", JSON.stringify(s.targetTokenUuids) === '["Tok.weak"]', JSON.stringify(s.targetTokenUuids));
LIVE = { attacker: { tokenUuid: "Tok.keren" }, hitTokenUuids: ["Tok.orc"] };
s = await R.soloSpec(F("nc_gain"), "nc_gain:fear", null, item(keren)); ok("fear falls back to the first hit", JSON.stringify(s.targetTokenUuids) === '["Tok.orc"]');
p = plan(await R.soloSpec(F("nc_rondo"), "nc_rondo", null, item(keren))); ok("rondo", p.m === "nc_rondo");
p = plan(await R.soloSpec(F("nc_raise"), null, null, item(keren))); ok("move from the flag", p.m === "nc_raise");
ok("unknown move → null", (await R.soloSpec({ family: "necro", move: "zz" }, "zz", null, item(keren))) === null);
ok("pulse 0→1 on", P.pulseSwitch(0, 1) === "nc_pulse:on"); ok("pulse 2→0 off", P.pulseSwitch(2, 0) === "nc_pulse:off");
ok("pulse 1→3 none", P.pulseSwitch(1, 3) === null); ok("pulse 0→0 none", P.pulseSwitch(0, 0) === null);
console.log(`necro-anim: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
