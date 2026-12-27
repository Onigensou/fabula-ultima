// Tests for Show Emote "Everybody in the party": one bubble over each member while the party is spread out,
// one over the party token otherwise, and the older targets as before. No game required.
// What this cannot check: the bubbles themselves (a sandbox check).
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0, pass = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (ok) pass++; else fail++; };

const registered = new Map();
const played = [];
const waits = [];
globalThis.window = globalThis;
console.debug = () => {};
console.warn = () => {};
globalThis.innerWidth = 1920;
globalThis.__ONI_EMOTE_API__ = { playEmote: async (o) => { played.push(o); return { ok: true }; } };
window.oni = { EventSystem: {
  EventRegistry: { register: (d) => registered.set(d.type, d) },
  Flow: { wait: async (id, ms) => { waits.push(ms); return true; } },
  GameState: { partyMembers: () => [{ id: "aZarg" }] }
} };
const MOD = "fabula-ultima-companion";
const tok = (id, o = {}) => ({ id, center: { x: 100, y: 100 }, actor: null, document: { id, uuid: "T." + id, name: id, actorId: "a" + id, hidden: false, alpha: 1, flags: {}, getFlag: (m, k) => (o.spread && m === MOD && k === "spreadParty" ? { party: "party" } : undefined), ...o } });
const party = tok("party");
let all = [];
globalThis.canvas = { stage: { scale: { x: 1 } }, scene: { initial: { scale: 1 } }, tokens: { get: (id) => all.find((t) => t.id === id) ?? null, get placeables() { return all; } } };
for (const f of ["event-logic.js", "event-rows-emote.js"]) vm.runInThisContext(readFileSync(resolve(HERE, f), "utf8"), { filename: f });
const row = registered.get("showEmote");
const run = async (o) => { played.length = 0; waits.length = 0; return row.execute({ emote: "gif", seconds: 1, wait: true, ...o }, { tokenId: "party", tileId: "tile1" }); };
const over = () => played.map((p) => p.tokenUuid).join(" ");

all = [party, tok("Hina", { spread: true }), tok("Zarg", { spread: true }), tok("Keren", { spread: true }), tok("Mary")];
let r = await run({ target: "members" });
check("spread out: one bubble over each member, none over the hidden party token or an NPC", r.ok && over() === "T.Hina T.Zarg T.Keren", over());
check("the row waits once, not once per bubble", waits.length === 1 && waits[0] >= 1000, String(waits));
all[2].document.alpha = 0;
await run({ target: "members" });
check("a member who is out of sight gets none", over() === "T.Hina T.Keren", over());
all[2].document.alpha = 1;
await run({ target: "party" });
check("\"The party\" is still one bubble, over member 1", over() === "T.Zarg", over());
await run({ target: "token", name: "mary" });
check("a named token as before", over() === "T.Mary", over());
all = [party, tok("Mary")];
await run({ target: "members" });
check("not spread out: over the party token", over() === "T.party", over());
r = await run({ target: "token", name: "Nobody" });
check("nobody there: passed over", r.ok === false && r.reason === "notFound" && !played.length);
check("summary", row.summary({ emote: "gif", target: "members" }) === "gif on everybody in the party" && row.summary({ emote: "gif", target: "party" }) === "gif on the party");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
