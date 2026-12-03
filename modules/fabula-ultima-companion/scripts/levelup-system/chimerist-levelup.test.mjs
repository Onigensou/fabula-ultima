/**
 * Chimerist level-up: Spell Mimic's attribute pair (once), the memory limit under Forget me Nut (stash + wake),
 * Chimeric Mastery taken twice (two Species a take) and unlearned one take at a time. Real GM handlers on a fake
 * world, like levelup-choices.test.mjs. Run: node chimerist-levelup.test.mjs
 */

const clone = (o) => JSON.parse(JSON.stringify(o));
const setPath = (obj, path, value) => {
  const parts = path.split(".");
  let at = obj;
  for (const p of parts.slice(0, -1)) at = at[p] ??= {};
  at[parts.at(-1)] = value;
};

let nextId = 1;

function makeItem(parent, data) {
  const item = {
    ...clone(data),
    id: data._id ?? `i${nextId++}`,
    parent,
    get uuid() { return `Actor.${parent.id}.Item.${this.id}`; },
    toObject() {
      const { id, parent: _p, uuid: _u, toObject: _t, update: _a, delete: _d, updateEmbeddedDocuments: _e, ...rest } = this;
      return clone({ ...rest, _id: id });
    },
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(this, k, v); },
    async delete() { await parent.deleteEmbeddedDocuments("Item", [this.id]); },
    async updateEmbeddedDocuments(type, list) {
      if (type !== "ActiveEffect") throw new Error("only effects");
      for (const u of list) {
        const e = this.effects.find((x) => x._id === u._id);
        if (!e) throw new Error("no effect " + u._id);
        Object.assign(e, u);
      }
    },
  };
  // Fresh effect ids per copy, as Foundry gives an embedded copy new ids.
  item.effects = (item.effects ?? []).map((e) => ({ ...e, _id: `e${nextId++}` }));
  return item;
}

function makeActor(id, name, { props = {}, items = [], folder = null, owners = [] } = {}) {
  const actor = {
    id, name, type: "character", folder, img: "", uuid: `Actor.${id}`, documentName: "Actor",
    flags: {}, system: { props: clone(props) }, items: { contents: [] },
    testUserPermission: (user) => owners.includes(user.id),
    async update(u) {
      for (const [k, v] of Object.entries(u)) {
        const m = k.match(/^(.*)\.-=(.+)$/);
        if (m) { const at = m[1].split(".").reduce((o, p) => o?.[p], actor); if (at) delete at[m[2]]; }
        else setPath(actor, k, clone(v));
      }
    },
    async createEmbeddedDocuments(_t, list) {
      const made = list.map((d) => makeItem(actor, d));
      actor.items.contents.push(...made);
      return made;
    },
    async deleteEmbeddedDocuments(_t, ids) {
      actor.items.contents = actor.items.contents.filter((i) => !ids.includes(i.id));
    },
  };
  actor.items.contents = items.map((d) => makeItem(actor, d));
  return actor;
}

const ATTRS = ["INS + WLP", "MIG + WLP"];
const MSPEC = ["Construct", "Demon", "Elemental", "Undead"];
const spellMimic = (props = {}, pair = null) => ({
  name: "Spell Mimic", img: "",
  system: { props: { skill_type: "Other", level: 1, max_level: 10, description: "", ...props } },
  effects: ATTRS.map((x) => ({ name: `Spell Mimic: ${x}`, disabled: x !== pair })),
});
const mastery = (props = {}, on = []) => ({
  name: "Chimeric Mastery", img: "",
  system: { props: { skill_type: "Passive", level: 1, max_level: 2, isHeroic: true, heroic_requirement: "", description: "", ...props } },
  effects: MSPEC.map((sp) => ({ name: `Chimeric Mastery: ${sp}`, disabled: !on.includes(sp) })),
});
const plain = (name, props = {}) => ({ name, img: "", system: { props: { skill_type: "Passive", level: 1, max_level: 5, description: "", ...props } }, effects: [] });

const rootFolder = { id: "root", name: "Classes", type: "Actor", folder: null };
const classicFolder = { id: "classic", name: "Classic Classes", type: "Actor", folder: rootFolder };
const docs = new Map();
function classActor(id, name, items) {
  const a = makeActor(id, name, { folder: classicFolder, items, props: { benefit_dropdown: "hp_benefit" } });
  docs.set(a.uuid, a);
  for (const i of a.items.contents) docs.set(i.uuid, i);
  return a;
}
const chim = classActor("chimerist", "Chimerist", [spellMimic(), plain("Pathogenesis"), mastery()]);
const slayer = classActor("slayer", "Slayer", [plain("Giant Killer")]);

const folders = [rootFolder, classicFolder];
globalThis.Hooks = { once() {}, on() {}, off() {}, callAll() {} };
globalThis.game = {
  actors: { contents: [chim, slayer], get: (id) => docs.get(`Actor.${id}`) ?? null },
  items: { getName: () => null },
  journal: { getName: () => null },
  folders: Object.assign(folders, { get: (id) => folders.find((f) => f.id === id) }),
  users: new Map([["gm", { id: "gm", isGM: true }], ["p1", { id: "p1", isGM: false }]]),
  user: { id: "gm", isGM: true },
  settings: { get: () => "" },
  socket: { emit() {}, on() {} },
  data: {}, world: { id: "w" },
  scenes: { active: { flags: { "fabula-ultima-companion": { oniFabula: { general: { sceneMode: "title" } } } } } },
};
game.users.activeGM = game.users.get("gm");
game.users.filter = () => [game.users.get("gm")];
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OWNER: 3 } };
globalThis.foundry = { utils: { duplicate: clone, deepClone: clone, setProperty: setPath, randomID: () => "r", mergeObject: (a, b) => ({ ...a, ...b }) } };
globalThis.fromUuidSync = (u) => docs.get(u) ?? null;
globalThis.fromUuid = async (u) => docs.get(u) ?? null;
globalThis.FUCompanion = { isPrimaryGM: () => true, api: {} };
globalThis.ChatMessage = { create: async () => null };

const API = await import("./levelup-api.js");
const { getRegistry, invalidate } = await import("./class-registry.js");
const M = await import("../chimerist/mimic-grimoire.js");

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}\n         got  ${g}\n         want ${w}`); }
};

const MOD = "fabula-ultima-companion";
const nut = (qty) => ({ name: "Forget me Nut", system: { props: { item_quantity: qty } }, effects: [] });
let clock = 1000;
/** a learned spell as mimic-grimoire makes it */
const learned = (name, { species = "beast", tier = "Standard", slots = 1 } = {}) => ({
  name, img: "", system: { props: { skill_type: "Spell", cost: "10 MP", level: 1, max_level: 1 }, uniqueId: "" }, effects: [],
  flags: { [MOD]: { mimic: { learned: { key: name.toLowerCase().replace(/[^a-z0-9]/g, ""), tier, slots, kind: "damage", at: clock++,
    source: { name, creature: "x", species, level: 10 } } } } },
});
/** a Chimerist PC: chimLevel in the class, sl in Spell Mimic (0 = not held), extra items */
function pc(id, { chimLevel = 3, slayerLevel = 0, sl = 1, pair = "INS + WLP", sp = 0, items = [], nuts = 5 } = {}) {
  const class_list = { 0: { class_name: "Chimerist", level: chimLevel, benefit: "hp" } };
  if (slayerLevel) class_list[1] = { class_name: "Slayer", level: slayerLevel, benefit: "hp" };
  const list = [nut(nuts), ...items];
  if (sl) list.push(spellMimic({ level: sl }, pair));
  const a = makeActor(id, id, { owners: ["p1"], props: { level: chimLevel + slayerLevel + sp, skill_point: sp, skill_point_bonus: 0, class_list } });
  a.items.contents = list.map((d) => makeItem(a, d));
  docs.set(a.uuid, a);
  return a;
}
const smUuid = chim.items.contents.find((i) => i.name === "Spell Mimic").uuid;
const cmUuid = chim.items.contents.find((i) => i.name === "Chimeric Mastery").uuid;
const spend = (a, choiceKeys) => API.spendPoint({ actorUuid: a.uuid, classKey: "chimerist", skillUuid: smUuid, benefit: "hp", choiceKeys });
const refund = (a, choiceKeys) => API.refundPoint({ actorUuid: a.uuid, classKey: "chimerist", skillUuid: smUuid, choiceKeys });
const known = (a) => M.bookState(a).known.map((k) => k.name).sort();
const stashed = (a) => Object.keys(M.readBook(a).stash).sort();

invalidate();
getRegistry();

console.log("Spell Mimic: the attribute pair, once");
{
  const a = pc("A1", { sl: 0, sp: 1 });
  eq("first level ok with MIG + WLP", (await spend(a, ["migwlp"])).ok, true);
  eq("pair read from the effect", M.attrPairOf(a), { attr1: "MIG", attr2: "WLP" });
  eq("SL 1 → cap 3", [M.bookState(a).sl, M.bookState(a).cap], [1, 3]);
  a.system.props.skill_point = 1;
  eq("SL 2 asks nothing more", (await spend(a, ["inswlp"])).reason, "choice_count");
  eq("SL 2 with no pick ok", (await spend(a)).ok, true);
  const v = API.getState(a.uuid).classes.find((c) => c.key === "chimerist").skills.find((s) => s.key === "spellmimic").choice;
  eq("window: once, nothing owed", [v.once, v.held, v.owed], [true, 1, 0]);
  eq("SL 2 → 1 gives nothing back", (await refund(a, [])).ok, true);
  eq("SL 1 → 0 must give the pair back", (await refund(a, [])).reason, "choice_count");
  eq("SL 1 → 0 with the pair", (await refund(a, ["migwlp"])).ok, true);
  a.system.props.skill_point = 1;
  eq("re-buy asks again", (await spend(a, ["inswlp"])).ok, true);
  eq("now INS + WLP", M.attrPairOf(a), { attr1: "INS", attr2: "WLP" });
}

console.log("Forget me Nut: spells over the limit are stashed, a re-buy wakes them");
{
  // SL 2 → cap 4: four spells, the newest is Volt Stinger
  const a = pc("B1", { sl: 2, items: [learned("Flame Breath"), learned("Frost Bite"), learned("Spore Cloud"), learned("Volt Stinger")] });
  eq("full: 4 of 4", [M.bookState(a).used, M.bookState(a).cap], [4, 4]);
  eq("refund SL 2 → 1", (await refund(a, [])).ok, true);
  eq("newest stashed", [known(a), stashed(a)], [["Flame Breath", "Frost Bite", "Spore Cloud"], ["voltstinger"]]);
  a.system.props.skill_point = 1;
  eq("re-buy SL 2", (await spend(a)).ok, true);
  eq("Volt Stinger back, stash empty", [known(a).length, stashed(a)], [4, []]);
  eq("its learned flag survived", M.bookState(a).known.find((k) => k.name === "Volt Stinger")?.key, "voltstinger");
  eq("refund to SL 1, then to 0", [(await refund(a, [])).ok, (await refund(a, ["inswlp"])).ok], [true, true]);
  eq("SL 0: all stashed", [known(a), stashed(a).length], [[], 4]);
  a.system.props.skill_point = 1;
  await spend(a, ["inswlp"]);
  eq("SL 1 (cap 3): three back", [known(a).length, stashed(a).length], [3, 1]);
}

console.log("Ultimate takes 2 slots");
{
  const a = pc("C1", { sl: 1, items: [learned("Meteor", { tier: "Ultimate", slots: 2 }), learned("Breath")] });
  eq("3 of 3", [M.bookState(a).used, M.bookState(a).cap], [3, 3]);
  eq("canLearn wants room", M.canLearn(a, { name: "Lash", system: { props: { skill_type: "Spell", cost: "10 MP", skill_target: "One creature", damage_bonus: "20", type_damage: "fire" } } }, { species: "Beast", level: 1 }).needSlots, 1);
}

console.log("Chimeric Mastery: two takes, two Species each");
{
  // two mastered classes → two Heroic slots
  const a = pc("D1", { chimLevel: 10, slayerLevel: 10, sl: 3, items: [learned("Grave Chill", { species: "undead" }), learned("Flame Breath")] });
  eq("2 slots open", API.heroicSlots(a).open, 2);
  eq("undead spell locked before Mastery", M.overflowAfter(a, {}).locked, ["gravechill"]);
  const take = (keys) => API.pickHeroic({ actorUuid: a.uuid, skillUuid: cmUuid, choiceKeys: keys });
  eq("three Species refused", (await take(["demon", "undead", "construct"])).reason, "choice_count");
  eq("take 1: Demon + Undead", (await take(["demon", "undead"])).ok, true);
  eq("mastery 1, species", [M.masteryOf(a).count, M.masteryOf(a).species], [1, ["demon", "undead"]]);
  eq("cap SL 3 + 2 + 2 = 7", M.bookState(a).cap, 7);
  eq("1 slot left", API.heroicSlots(a).open, 1);
  const offer = API.getState(a.uuid).heroic.available.find((o) => o.skill.key === "chimericmastery");
  eq("offered again (take 2), owes 2 new", [offer?.retake, offer?.heldLevel, offer?.choice?.owed], [true, 1, 0]);
  eq("an already-held Species refused", (await take(["demon", "construct"])).reason, "choice_already_held");
  eq("take 2: Construct + Elemental", (await take(["construct", "elemental"])).ok, true);
  eq("mastery 2, cap 9, slots full", [M.masteryOf(a).count, M.bookState(a).cap, API.heroicSlots(a).open], [2, 9, 0]);
  eq("not offered a third time", API.getState(a.uuid).heroic.available.some((o) => o.skill.key === "chimericmastery"), false);
  const owned = API.getState(a.uuid).heroic.owned.find((h) => h.key === "chimericmastery");
  eq("window: ×2", [owned.takes, owned.level], [2, 2]);

  // a Construct spell learned with the second take
  await a.createEmbeddedDocuments("Item", [learned("Iron Hail", { species: "construct" })]);
  const nutsBefore = a.items.contents.find((i) => i.name === "Forget me Nut").system.props.item_quantity;
  const r = await API.unlearnHeroic({ actorUuid: a.uuid, skillKey: "chimericmastery" });
  eq("unlearn one take", r.ok, true);
  eq("back to take 1, last pair off", [M.masteryOf(a).count, M.masteryOf(a).species], [1, ["demon", "undead"]]);
  eq("Construct spell stashed, Undead kept", [known(a), stashed(a)], [["Flame Breath", "Grave Chill"], ["ironhail"]]);
  eq("1 nut paid, a slot back", [a.items.contents.find((i) => i.name === "Forget me Nut").system.props.item_quantity, API.heroicSlots(a).open], [nutsBefore - 1, 1]);
  eq("take 2 again with Construct + Demon refused (Demon held)", (await take(["construct", "demon"])).reason, "choice_already_held");
  eq("take 2 again: Construct + Elemental", (await take(["construct", "elemental"])).ok, true);
  eq("Iron Hail woke", [known(a), stashed(a)], [["Flame Breath", "Grave Chill", "Iron Hail"], []]);
  eq("unlearn take 2 then take 1", [(await API.unlearnHeroic({ actorUuid: a.uuid, skillKey: "chimericmastery" })).ok,
    (await API.unlearnHeroic({ actorUuid: a.uuid, skillKey: "chimericmastery" })).ok], [true, true]);
  eq("no Mastery: Undead + Construct stashed", [known(a), stashed(a)], [["Flame Breath"], ["gravechill", "ironhail"]]);
  eq("2 slots open", API.heroicSlots(a).open, 2);
}

console.log("Forget me Nut: the player picks what goes aside");
{
  const a = pc("E1", { sl: 2, items: [learned("Flame Breath"), learned("Frost Bite"), learned("Spore Cloud"), learned("Volt Stinger")] });
  const need = M.asideNeeded(a, { mimicRefunds: 1 });
  eq("window asks: 1 slot, cap 3, all 4 offered", [need?.over, need?.cap, need?.pool.length, need?.locked.length], [1, 3, 4, 0]);
  eq("nothing to ask with room", M.asideNeeded(pc("E2", { sl: 3, items: [learned("Flame Breath")] }), { mimicRefunds: 1 }), null);
  eq("nothing to ask at SL 0 (all go)", M.asideNeeded(pc("E3", { sl: 1, items: [learned("Flame Breath")] }), { mimicRefunds: 1 }), null);
  const r = await API.refundPoint({ actorUuid: a.uuid, classKey: "chimerist", skillUuid: smUuid, asideKeys: ["frostbite"] });
  eq("refund with a pick", r.ok, true);
  eq("the picked spell went, not the newest", [known(a), stashed(a)], [["Flame Breath", "Spore Cloud", "Volt Stinger"], ["frostbite"]]);
  const b = pc("E4", { sl: 3, items: [learned("Meteor", { tier: "Ultimate", slots: 2 }), learned("Breath"), learned("Lash"), learned("Gust")] });
  eq("Ultimate: 5 of 5, a refund needs 1 slot", M.asideNeeded(b, { mimicRefunds: 1 })?.over, 1);
  await API.refundPoint({ actorUuid: b.uuid, classKey: "chimerist", skillUuid: smUuid, asideKeys: ["meteor"] });
  eq("picking the Ultimate frees 2", [known(b), stashed(b)], [["Breath", "Gust", "Lash"], ["meteor"]]);
  const c = pc("E5", { sl: 2, items: [learned("Flame Breath"), learned("Frost Bite"), learned("Spore Cloud"), learned("Volt Stinger")] });
  await API.refundPoint({ actorUuid: c.uuid, classKey: "chimerist", skillUuid: smUuid });
  eq("no pick (macro / old client): newest first as before", stashed(c), ["voltstinger"]);
}

console.log("repeatable Heroics: Chimeric Mastery and Expanded Party only");
{
  const { heroicTakes } = await import("./levelup-const.js");
  eq("Expanded Party at level 2 fills two (book: up to twice)", heroicTakes("expandedparty", 2), 2);
  const { choiceSpecFor } = await import("./levelup-choices.js");
  eq("Expanded Party asks one Species per take", [choiceSpecFor("Expanded Party")?.perLevel, choiceSpecFor("Expanded Party")?.noun], [1, "species"]);
  eq("another max-level-2 Heroic stays single", heroicTakes("someotherheroic", 2), 1);
  eq("Chimeric Mastery at 2 fills two", heroicTakes("chimericmastery", 2), 2);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
