// TFA take router: the plan soloSpec builds from the turn / the row, the action, the running action and the caster.
//   node modules/fabula-ultima-companion/scripts/tfa/tfa-anim.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";
const ae = (name, o = {}) => ({ name, disabled: false, statuses: new Set(o.statuses ?? []), flags: { [NS]: o.flags ?? {} }, _stats: { createdTime: o.t ?? 0 } });
const actor = (id, o = {}) => ({ id, uuid: "Actor." + id, name: id, flags: { [NS]: o.flags ?? {} }, effects: { contents: o.effects ?? [] }, items: { contents: (o.items ?? []).map((n) => ({ name: n })) },
  system: { props: { level: o.level ?? 10 } }, getActiveTokens: () => [{ uuid: "Tok." + id }] });
const esper = actor("esper", { level: 22, effects: [ae("Brainwave Clock", { flags: { charges: 3 } })] });
const ally = actor("ally");
const flyer = actor("flyer", { effects: [ae("Flying", { statuses: ["flying"] })] });
const orc = actor("orc", { effects: [ae("Dazed", { statuses: ["dazed"], t: 1 }), ae("Shaken", { statuses: ["shaken"], t: 5 })] });
const zarg = actor("zarg", { items: ["Greater Ecdysis"], effects: [ae("Pyrophora", { flags: { tfaForm: "pyrophora" } }), ae("Polypoda", { flags: { tfaForm: "polypoda" } })] });
const plain = actor("plain");
const pilot = actor("pilot", { flags: { tfaVehicle: { driving: true, frame: "mecha", look: { mecha: { img: "Char/m.png", size: 120 } } }, pilot: { heart: "guard", overloadType: "ice" } } });
const TOK = { "Tok.esper": esper, "Tok.ally": ally, "Tok.flyer": flyer, "Tok.orc": orc, "Tok.zarg": zarg, "Tok.plain": plain, "Tok.pilot": pilot };
globalThis.fromUuidSync = (u) => (TOK[u] ? { actor: TOK[u] } : Object.values(TOK).find((a) => a.uuid === u) ?? null);
let LIVE = null;
globalThis.FUCompanion = { api: { experimental: { battleDirector: { getActiveDirector: () => ({ ctx: { actionResult: LIVE } }) } } } };
const R = await import("./tfa-anim.js");
const item = (parent, name = "x") => ({ name, parent: { ...parent, documentName: "Actor" } });
const plan = (s) => JSON.parse(s.variant);

// kinesis row, Keren's own hit on a flyer: land, sec 3, no ally
LIVE = { attacker: { tokenUuid: "Tok.esper" }, hitTokenUuids: ["Tok.flyer", "Tok.orc"] };
let s = await R.soloSpec({ family: "tfa", move: "es_gravito" }, "es_gravito:earth", null, item(esper));
let p = plan(s);
ok("gravito el from the row", p.el === "earth"); ok("gravito land (a flyer hit)", p.land === 1); ok("sec from the Brainwave Clock", p.sec === 3);
ok("lvl 20+", p.lvl === 1); ok("no ally", !p.ally); ok("targets = the hits", JSON.stringify(s.targetTokenUuids) === '["Tok.flyer","Tok.orc"]');
// kinesis row, an ally dealt it (Psychic Field)
LIVE = { attacker: { tokenUuid: "Tok.ally" }, hitTokenUuids: ["Tok.orc"] };
s = await R.soloSpec({ family: "tfa", move: "es_thermo" }, "es_thermo:ice", null, item(esper)); p = plan(s);
ok("ally dealer", p.ally === 1 && JSON.stringify(p.L) === '{"foes":[0,1],"dealer":[1,2]}' && s.targetTokenUuids[1] === "Tok.ally", JSON.stringify(p));
ok("no land off Gravitokinesis", p.land == null);
// Psychic Shield: an ally targeted → Field
LIVE = { attacker: { tokenUuid: "Tok.orc" }, targets: [{ tokenUuid: "Tok.ally" }] };
s = await R.soloSpec({ family: "tfa", move: "es_shield" }, "es_shield", null, item(esper)); p = plan(s);
ok("shield field", p.field === 1 && s.targetTokenUuids[0] === "Tok.ally");
LIVE = { attacker: { tokenUuid: "Tok.orc" }, targets: [{ tokenUuid: "Tok.esper" }] };
s = await R.soloSpec({ family: "tfa", move: "es_shield" }, "es_shield", null, item(esper)); p = plan(s);
ok("shield self: the row's targets", !p.field && !s.targetTokenUuids && JSON.stringify(p.L) === '{"foes":[0,99]}');
// Backlash: the newest of Dazed / Shaken on the cause
LIVE = { attacker: { tokenUuid: "Tok.orc" } };
p = plan(await R.soloSpec({ family: "tfa", move: "es_backlash" }, "es_backlash", null, item(esper)));
ok("backlash st = newest", p.st === "Shaken", p.st);
// Theriomorphosis: the tf_menu pick
p = plan(await R.soloSpec({ family: "tfa", move: "mu_therio" }, "mu_therio", { attacker: { tokenUuid: "Tok.zarg" }, preActivateMenuPicks: { tf_menu: ["Pterotheria", "Amphibia", "Arpaktida"] }, targets: [] }, null));
ok("therio forms from the pick", JSON.stringify(p.forms) === '["pterotheria","amphibia","arpaktida"]' && p.greater === true, JSON.stringify(p));
// Ecdysis row: el + Greater owned
p = plan(await R.soloSpec({ family: "tfa", move: "mu_ecdysis" }, "mu_ecdysis:poison", null, item(zarg)));
ok("ecdysis el + greater", p.el === "poison" && p.greater === true);
// the strike: the form matches the damage type; no damaging form = null
s = await R.soloSpec({ family: "tfa", move: "mu_strike" }, "mu_strike", { attacker: { tokenUuid: "Tok.zarg" }, damageType: "Fire", targets: [{ tokenUuid: "Tok.orc" }] }, { name: "Unarmed Strike", parent: null });
ok("strike form", plan(s).form === "pyrophora" && s.targetTokenUuids[0] === "Tok.orc");
s = await R.soloSpec({ family: "tfa", move: "mu_strike" }, "mu_strike", { attacker: { tokenUuid: "Tok.plain" }, targets: [{ tokenUuid: "Tok.orc" }] }, { name: "Unarmed Strike", parent: null });
ok("plain unarmed strike → the game's own attack", s === null);
// Pilot: leave, the vehicle look, Heart pick, Overload type
p = plan(await R.soloSpec({ family: "tfa", move: "pi_board" }, "pi_board:1", { attacker: { tokenUuid: "Tok.pilot" }, targets: [] }, null));
ok("leave opt 1 + frame + look", p.opt === 1 && p.frame === "mecha" && p.look === "Char/m.png" && p.lk === 120, JSON.stringify(p));
p = plan(await R.soloSpec({ family: "tfa", move: "pi_heart" }, "pi_heart", null, item(pilot)));
ok("heart from the vehicle pick", p.opt === 1);
p = plan(await R.soloSpec({ family: "tfa", move: "pi_overload" }, "pi_overload", null, item(pilot)));
ok("overload type", p.el === "ice");
// tfa_plan wins
p = plan(await R.soloSpec({ family: "tfa", move: "pi_witch" }, "pi_witch", { attacker: { tokenUuid: "Tok.pilot" }, targets: [], preActivateVars: { tfa_plan: '{"opt":2}' } }, null));
ok("tfa_plan wins", p.opt === 2);
ok("unknown take → null", (await R.soloSpec({ family: "tfa", move: "zzz" }, "zzz", null, null)) === null);

console.log(`tfa-anim: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
