// Tests for what a load does to effects that play put on a hero and that no battle
// sweeps (crossScene / directorPermanent): after the load the hero's effects are the
// saved ones. Mutant forms (in the save, not in it, another form in it), the forms
// flag their looks read, the "Forms Kept" receipt, no keep-form question, class
// state on the actor, Polymorph, and the effects that stay on purpose.
// Real files under test: save-constants, save-extractors, mutant-forms.
// What this cannot check: tokens and looks in a running world.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url)), SCRIPTS = resolve(HERE, "..");
const NS = "fabula-ultima-companion";
let pass = 0, fail = 0;
const J = JSON.stringify, clone = (x) => (x === undefined ? undefined : structuredClone(x));
const say = console.log;
const check = (name, ok, detail = "") => { say(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? "  " + detail : ""}`); if (ok) pass++; else fail++; };
const is = (name, got, want) => check(name, J(got) === J(want), `got ${J(got)}, want ${J(want)}`);

globalThis.window = globalThis;
console.log = () => {}; console.debug = () => {}; console.info = () => {};
const hooks = {};
globalThis.Hooks = { on: (n, f) => ((hooks[n] ??= []).push(f), 0), once() {}, off() {}, callAll: (n, ...a) => { for (const f of hooks[n] ?? []) f(...a); } };
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };
globalThis.canvas = { scene: null };
const merge = (t, s) => { for (const [k, v] of Object.entries(s ?? {})) { if (k.startsWith("-=")) delete t[k.slice(2)]; else if (v && typeof v === "object" && !Array.isArray(v)) t[k] = merge(t[k] && typeof t[k] === "object" ? t[k] : {}, v); else t[k] = clone(v); } return t; };
const setPath = (o, path, v) => { const k = path.split("."), last = k.pop(); let t = o; for (const x of k) t = t[x] ??= {}; if (last.startsWith("-=")) delete t[last.slice(2)]; else if (v && typeof v === "object" && !Array.isArray(v)) t[last] = merge(t[last] ?? {}, v); else t[last] = clone(v); };
globalThis.foundry = { utils: { deepClone: clone, objectsEqual: (a, b) => J(a) === J(b) } };
globalThis.fromUuidSync = (u) => { const m = /^Actor\.(\w+)\.Item\.(\w+)$/.exec(u ?? ""); return m ? game.actors.get(m[1])?.items.find((i) => i.id === m[2]) ?? null : null; };
const tick = (n = 3) => new Promise((r) => setTimeout(r, n));   // a write takes a moment, as on the server

class Coll extends Map { find(f) { for (const x of this.values()) if (f(x)) return x; } filter(f) { return [...this.values()].filter(f); } some(f) { return !!this.find(f); } *[Symbol.iterator]() { yield* this.values(); } get contents() { return [...this.values()]; } }
const effectDoc = (d, parent) => ({ disabled: false, ...clone(d), id: d._id, parent, toObject() { const { id, parent: _p, toObject, ...r } = this; return clone(r); } });
const itemDoc = (d, parent) => { const it = { type: "equippableItem", system: { props: {} }, flags: {}, ...clone(d), id: d._id, parent, uuid: `${parent.uuid}.Item.${d._id}` };
  it.effects = new Coll((d.effects ?? []).map((e) => [e._id, effectDoc(e, it)])); it.getEmbeddedCollection = () => it.effects;
  it.toObject = () => ({ _id: d._id, name: it.name, type: it.type, system: clone(it.system), flags: clone(it.flags), effects: it.effects.contents.map((e) => e.toObject()) }); return it; };
function hero({ id = "nemu", name = "Nemu", flags = {}, effects = [], items = [], hp = 30, mp = 40 } = {}) {
  const a = { id, name, uuid: `Actor.${id}`, documentName: "Actor", system: { props: { current_hp: hp, current_mp: mp } }, flags: { [NS]: clone(flags) }, asked: 0 };
  a.items = new Coll(); a.effects = new Coll();
  for (const i of items) a.items.set(i._id, itemDoc(i, a));
  for (const e of effects) a.effects.set(e._id, effectDoc(e, a));
  Object.defineProperty(a, "_source", { configurable: true, get: () => ({ system: a.system, items: a.items.contents.map((i) => i.toObject()), effects: a.effects.contents.map((e) => e.toObject()) }) });
  a.getEmbeddedCollection = (t) => (t === "Item" ? a.items : a.effects);
  a.update = async (ch) => { await tick(); for (const [k, v] of Object.entries(ch)) setPath(a, k, v); return a; };
  a.setFlag = (ns, k, v) => a.update({ [`flags.${ns}.${k}`]: v }); a.unsetFlag = (ns, k) => a.update({ [`flags.${ns}.-=${k}`]: null });
  a.createEmbeddedDocuments = async (t, list) => { await tick(); for (const d of list) { const doc = (t === "Item" ? itemDoc : effectDoc)({ _id: d._id ?? Math.random().toString(36).slice(2), ...d }, a); a.getEmbeddedCollection(t).set(doc.id, doc); Hooks.callAll(`create${t}`, doc, {}, "gm"); } return list; };
  a.updateEmbeddedDocuments = async (t, list) => { await tick(); for (const u of list) { const d = a.getEmbeddedCollection(t).get(u._id); if (!d) throw new Error("does not exist"); merge(d, u); Hooks.callAll(`update${t}`, d, u, {}, "gm"); } return list; };
  a.deleteEmbeddedDocuments = async (t, ids) => { await tick(); for (const i of ids) { const c = a.getEmbeddedCollection(t), d = c.get(i); if (!d) throw new Error("does not exist"); c.delete(i); Hooks.callAll(`delete${t}`, d, {}, "gm"); } return ids; };
  return a;
}
let actors = new Map(), asked = 0, reverted = [];
globalThis.game = { user: { id: "gm", isGM: true }, users: Object.assign([], { activeGM: { isSelf: true } }), items: new Coll(), scenes: { contents: [], get: () => null }, socket: { emit() {}, on() {} }, settings: { get() { return ""; } },
  actors: { get: (i) => actors.get(i), get contents() { return [...actors.values()]; }, [Symbol.iterator]: () => actors.values() },
  modules: { get: () => ({ api: { RemoteChoice: { requestChoice: async () => { asked++; return { id: "keep" }; } } } }) } };
globalThis.FUCompanion = { api: { polymorph: { revert: async (a, o) => { reverted.push([a.name, o.reason, o.noFx]); await a.update({ [`flags.${NS}.-=polymorph`]: null }); const ids = a.effects.filter((e) => e.flags?.[NS]?.polymorph).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids); } } } };

for (const f of ["save-system/save-constants.js", "save-system/save-extractors.js"]) vm.runInThisContext(readFileSync(resolve(SCRIPTS, f), "utf8"), { filename: f });
const { battleEndForms } = await import("../battle-director/mutant-forms.js");
const part = SaveSystem.getExtractors().find((e) => e.key === "partyData");
const settle = () => tick(60);
const names = (a) => a.effects.contents.map((e) => e.name).sort();
const save = async (a) => JSON.parse(J(await part.extract({ memberUuids: [a.uuid] })));
const load = async (a, data) => { await part.apply({}, data); await battleEndForms({ reason: "save-load" }); await settle(); };
const put = (...list) => { actors = new Map(list.map((a) => [a.id, a])); asked = 0; reverted = []; return list[0]; };

const PC = { directorPermanent: true, crossScene: true };
const stamp = (item = "theri", id = "nemu") => ({ directorAppliedBy: { skillUuid: `Actor.${id}.Item.${item}` } });
const fx = (_id, name, flags = {}, more = {}) => ({ _id, name, changes: [], flags: { [NS]: flags }, ...more });
const form = (_id, id) => fx(_id, id[0].toUpperCase() + id.slice(1), { tfaForm: id, ...PC, ...stamp() });
const theri = { _id: "theri", name: "Theriomorphosis", effects: [fx("t1", "Amphibia", { tfaForm: "amphibia", ...PC }), fx("t2", "Arpaktida", { tfaForm: "arpaktida", ...PC }), fx("t9", "Forms Kept", PC)] };
const forms = (a) => a.flags[NS].tfaForms?.forms ?? null;

// 1 not in the save
{
  const a = put(hero({ items: [theri] })), s = await save(a);
  await a.createEmbeddedDocuments("ActiveEffect", [form("f1", "amphibia"), form("f2", "arpaktida"), fx("k1", "Forms Kept", PC)]);
  await a.update({ "system.props.current_mp": 10 }); await settle();
  is("a form put on: the looks flag has it", forms(a), ["amphibia", "arpaktida"]);
  await load(a, s);
  is("forms the save does not hold are gone, the receipt too", names(a), []);
  is("the looks flag is gone with them", a.flags[NS].tfaForms, undefined);
  is("nobody was asked to keep a form", asked, 0);
  is("MP as saved", a.system.props.current_mp, 40);
}
// 2 in the save, still on
{
  const a = put(hero({ items: [theri], effects: [form("f1", "amphibia"), fx("k1", "Forms Kept", PC)], flags: { tfaForms: { forms: ["amphibia"] } } })), s = await save(a);
  await load(a, s);
  is("a form the save holds stays", names(a), ["Amphibia", "Forms Kept"]);
  is("and is the same effect", !!a.effects.get("f1"), true);
  is("the looks flag stays", forms(a), ["amphibia"]);
}
// 3 in the save, ended since
{
  const a = put(hero({ items: [theri], effects: [form("f1", "amphibia"), fx("k1", "Forms Kept", PC)], flags: { tfaForms: { forms: ["amphibia"] } } })), s = await save(a);
  await a.deleteEmbeddedDocuments("ActiveEffect", ["f1", "k1"]); await settle();
  is("ended: no flag", forms(a), null);
  await load(a, s);
  is("a form the save holds comes back, with its receipt", names(a), ["Amphibia", "Forms Kept"]);
  is("the looks flag comes back", forms(a), ["amphibia"]);
  is("nobody was asked", asked, 0);
}
// 4 another form in the save; the same form taken again since
{
  const a = put(hero({ items: [theri], effects: [form("f1", "amphibia")], flags: { tfaForms: { forms: ["amphibia"] } } })), s = await save(a);
  await a.deleteEmbeddedDocuments("ActiveEffect", ["f1"]);
  await a.createEmbeddedDocuments("ActiveEffect", [form("f2", "arpaktida"), form("f3", "pyrophora"), form("f4", "amphibia")]); await settle();
  await load(a, s);
  is("two other forms and a second Amphibia give way to the saved one", [names(a), !!a.effects.get("f1")], [["Amphibia"], true]);
  is("the looks flag is the saved one, whatever order the writes had", forms(a), ["amphibia"]);
}
// 5 what stays on purpose, and what goes with it
{
  const bag = { _id: "bag", name: "Dance", effects: [fx("d0", "Dance", { directorPermanent: true })] };
  const a = put(hero({ items: [bag] })), s = await save(a);
  await a.createEmbeddedDocuments("ActiveEffect", [
    fx("w", "Wet", { ...PC, setBonus: "aquatic:2" }), fx("l", "Lucky Number", { ...PC, ...stamp("bag"), reactionConfig: {} }), fx("i", "Instability", { ...PC, reactionConfig: {} }),
    fx("d", "Dance", { directorPermanent: true, ...stamp("bag") }), fx("m", "Model", { ...PC, tailorModel: { tailorUuid: "Actor.x" } }), fx("g", "Rose Aura", { directorPermanent: true, gardenFrom: "Actor.x" }),
    fx("h", "Slow", { crossScene: true, heldUntilBattle: true }), fx("c", "Curse", {}, { statuses: ["permanent"] }), fx("v", "Virus", { crossScene: true, runState: true })]);
  await load(a, s);
  is("set bonus and effects nothing can put back stay; play's own go", names(a), ["Instability", "Lucky Number", "Wet"]);
}
// 6 the template sits on a skill the load takes off, or on another hero, or on a world item
{
  const a = hero({}), b = hero({ id: "b", name: "Zarg", items: [{ _id: "song", name: "Song", effects: [fx("x", "Inspired", {})] }] });
  put(a, b);
  game.items.set("oil", itemDoc({ _id: "oil", name: "Oil", effects: [fx("o", "Bane Oil", {})] }, { uuid: "W" }));
  const s = await save(a);
  await a.createEmbeddedDocuments("ActiveEffect", [fx("e1", "Inspired", { ...PC, ...stamp("song", "b") }), fx("e2", "Bane Oil", { ...PC, ...stamp("nothing") }), fx("e3", "Boon of the Old King", { ...PC, ...stamp("nothing") })]);
  await load(a, s);
  is("an ally's effect and an oil go; one without any template stays", names(a), ["Boon of the Old King"]);
}
// 7 class state on the actor
{
  const a = put(hero({ flags: { innerWellspring: { current: "fire", tonight: null }, keepMe: 1 } })), s = await save(a);
  await a.update({ [`flags.${NS}.tailor`]: { modelUuid: "Actor.b", at: 5 }, [`flags.${NS}.innerWellspring`]: { current: "bolt", tonight: "ice", setAt: 9 }, [`flags.${NS}.battleRitual`]: { clockId: "c" }, [`flags.${NS}.other`]: 2 });
  await load(a, s);
  is("Model, Wellspring and an open ritual are the save's; other flags are left alone", a.flags[NS], { keepMe: 1, other: 2, innerWellspring: { current: "fire", tonight: null } });
}
// 8 Polymorph
{
  const state = (effectId) => ({ formName: "Slime", effectId, tokenArt: [] });
  const a = put(hero()), clean = await save(a);
  await a.createEmbeddedDocuments("ActiveEffect", [fx("p1", "Polymorph: Slime", { polymorph: true, directorPermanent: true })]); await a.update({ [`flags.${NS}.polymorph`]: state("p1"), "system.props.current_hp": 3 });
  const formed = await save(a);
  await load(a, formed);
  is("a Polymorph the save holds is left alone", [names(a), reverted], [["Polymorph: Slime"], []]);
  is("and the load's own map change does not end it", [...SaveSystem._formsFromSave], ["Actor.nemu"]);
  await load(a, clean);
  is("one it does not hold ends its own way, without a show", reverted, [["Nemu", "save-load", true]]);
  is("nothing of it is left, HP as saved", [names(a), a.flags[NS].polymorph, a.system.props.current_hp], [[], undefined, 30]);
  await load(a, formed);
  is("it comes back from the save", [names(a), a.flags[NS].polymorph.effectId, a.system.props.current_hp], [["Polymorph: Slime"], "p1", 3]);
}
// 9 the normal battle end still asks
{
  const a = put(hero({ items: [theri], effects: [form("f1", "amphibia")], flags: { tfaForms: { forms: ["amphibia"] } } }));
  globalThis.game.users.find = () => null;
  await battleEndForms({ reason: "battle-end" }); await settle();
  is("a battle's own end asks, takes 10 MP and leaves the receipt", [asked, a.system.props.current_mp, names(a)], [1, 30, ["Amphibia", "Forms Kept"]]);
}
// 10 a save made in a form holds the hero's own dice
{
  const a = put(hero({ items: [theri], effects: [form("f1", "arpaktida")], flags: { tfaForms: { forms: ["arpaktida"] } } }));
  a.effects.get("f1").changes = [{ key: "ins_base", mode: 5, value: "min(12, INS_BASE_DIE + 2)" }, { key: "defense", mode: 4, value: "13" }];
  Object.assign(a.system.props, { ins_base: "8", mig_base: "10", defense: 8 });
  const own = clone(a.system);
  Object.defineProperty(a, "_source", { get: () => ({ system: own, items: a.items.contents.map((i) => i.toObject()), effects: a.effects.contents.map((e) => e.toObject()) }) });
  Object.assign(a.system.props, { ins_base: 10, defense: 13 });   // as the sheet shows it, form worked in
  const p = (await save(a))[a.uuid].system.props;
  is("the die the form raises is saved as the hero's own, the rest as shown", [p.ins_base, p.mig_base, p.defense], ["8", "10", 13]);
  is("saving changed nothing on the hero", a.system.props.ins_base, 10);
}

say(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
