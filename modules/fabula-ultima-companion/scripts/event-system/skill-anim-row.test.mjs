// Tests for the Play Skill Animation event row (event-rows-skill-anim.js):
// which skill, caster and targets it hands to the Battle Director's player, and
// how long the event waits. No game required.
// What this cannot check: the animation itself on a map (a sandbox check).
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0, pass = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (ok) pass++; else fail++;
};

const registered = new Map();
globalThis.window = globalThis;
console.debug = () => {};
window.oni = { EventSystem: {
  Logic: { toNumber: (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d) },
  EventRegistry: { register: (def) => registered.set(def.type, def) }
} };

const knife = { name: "Chef's Knife", uuid: "Actor.roo.Item.knife" };
const tok = (id, name, extra = {}) => ({ id, name, uuid: `Scene.s1.Token.${id}`, hidden: false, actor: { name, items: { contents: [] } }, getFlag: () => null, ...extra });
const roo = tok("roo", "Roo", { actor: { name: "Roo", items: { contents: [knife] } } });
const party = tok("party", "Party");
const spreadFlag = { getFlag: (m, k) => (k === "spreadParty" ? { party: "party" } : null) };
let sceneTokens = [roo, party];
globalThis.canvas = { scene: { tokens: { get contents() { return sceneTokens; }, get: (id) => sceneTokens.find(t => t.id === id) } } };
globalThis.fromUuid = async (u) => (u === knife.uuid ? knife : null);

vm.runInThisContext(readFileSync(resolve(HERE, "event-rows-skill-anim.js"), "utf8"), { filename: "event-rows-skill-anim.js" });
const def = registered.get("playSkillAnimation");
const api = window.oni.EventSystem.RowsSkillAnim;
check("registers Play Skill Animation", !!def && !!api?.installed);

const calls = [];
let ended = false;
let endResolve;
api._setImporter(async () => ({
  playSkillAnimation: async (o) => {
    calls.push(o);
    if (o.skillUuid === "none") return { played: false, reason: "no-script" };
    return { played: true, endPromise: new Promise(r => { endResolve = () => { ended = true; r(); }; }) };
  }
}));
const ctx = { tokenId: "party", tileId: "t1" };
const row = (o = {}) => ({ ...def.defaultData, caster: "Roo", skill: "Chef's Knife", ...o });

// Continue at the hit: returns without waiting for the end.
let out = await def.execute(row(), ctx);
check("finds the skill by name on the caster's sheet, aims at the party token",
  out.ok && calls[0].skillUuid === knife.uuid && calls[0].casterTokenUuid === roo.uuid && calls[0].targetTokenUuids.join() === party.uuid, JSON.stringify(calls[0]));
check("Continue at the hit: the row ends at the damage moment, not the end", out.ok && ended === false);

// Wait for the end.
calls.length = 0;
const p = def.execute(row({ wait: "end" }), ctx);
await new Promise(r => setTimeout(r, 20));
let settled = false; p.then(() => { settled = true; });
await new Promise(r => setTimeout(r, 20));
check("Wait for the end: still waiting while the animation runs", settled === false);
endResolve();
out = await p;
check("Wait for the end: done once the animation ends", out.ok && ended === true);

// Spread party: each member's sprite.
calls.length = 0;
sceneTokens = [roo, party, tok("c1", "Hina", spreadFlag), tok("c2", "Keren", { ...spreadFlag, hidden: true }), tok("c3", "Zarg", spreadFlag)];
await def.execute(row(), ctx);
check("party spread out: aimed at each visible member sprite", calls[0].targetTokenUuids.join() === "Scene.s1.Token.c1,Scene.s1.Token.c3", calls[0].targetTokenUuids.join());
sceneTokens = [roo, party];

// Named target, nobody, missing caster / skill.
calls.length = 0;
await def.execute(row({ target: "token", targetName: "Party" }), ctx);
check("a named token target", calls[0].targetTokenUuids.join() === party.uuid);
calls.length = 0;
await def.execute(row({ target: "none" }), ctx);
check("Nobody: no targets", calls[0].targetTokenUuids.length === 0);
out = await def.execute(row({ caster: "Ghost" }), ctx);
check("no caster token: passed over, nothing played", !out.ok && out.reason === "noCaster");
out = await def.execute(row({ skill: "Fireball" }), ctx);
check("caster without that skill: passed over", !out.ok && out.reason === "noSkill");
calls.length = 0;
const weapon = { name: "Chef's Knife", uuid: "Actor.roo.Item.weapon", system: { props: {} } };
knife.system = { props: { animation_script: "await oni.play()" } };
roo.actor.items.contents = [weapon, knife];
await def.execute(row(), ctx);
check("a weapon and a skill share the name: the one with an animation is played", calls[0]?.skillUuid === knife.uuid, calls[0]?.skillUuid);
out = await def.execute(row({ skill: knife.uuid }), ctx);
check("a UUID works as the skill", out.ok);
calls.length = 0;
out = await def.execute(row({ variant: "slow" }), ctx);
check("the take (variant) is passed on", calls[0].variant === "slow");

console.log(fail ? `\n${fail} failed, ${pass} passed` : `\nall ${pass} passed`);
process.exit(fail ? 1 : 0);
