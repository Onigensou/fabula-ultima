/**
 * New Game party lobby rules (title-lobby-rules.js): seats, ownership, duplicate
 * picks, reorder, Ready = consent (unanimous among connected seated players),
 * GM force / fill / clear / lock, "same party as last time", leave / disconnect,
 * and the party-database write. Spec: binder design/NEW_GAME_LOBBY.md (12-27).
 *
 *     node scripts/title-screen/title-lobby.test.mjs
 */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const eq = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};

const ctxG = {};
ctxG.globalThis = ctxG;
vm.runInNewContext(fs.readFileSync(path.join(here, "title-lobby-rules.js"), "utf8"), ctxG);
const L = ctxG.TitleScreen.LobbyRules;

// GM + Oni (owns Cherry, Nemu, Guy, Farin) + Pat (owns Hina) + Sam (offline, owns Zarg); Bob owns nothing.
const ctx = (over = {}) => ({
  users: {
    gm:  { isGM: true,  active: true, name: "GM" },
    oni: { isGM: false, active: true, name: "Onigensou" },
    pat: { isGM: false, active: true, name: "Pat" },
    bob: { isGM: false, active: true, name: "Bob" },
    sam: { isGM: false, active: false, name: "Sam" },
    ...(over.users ?? {}),
  },
  actors: {
    cherry: { name: "Cherry", owners: ["oni"] }, nemu: { name: "Nemu", owners: ["oni"] },
    guy: { name: "Guy", owners: ["oni"] }, farin: { name: "Farin", owners: ["oni"] },
    hina: { name: "Hina", owners: ["pat"] }, zarg: { name: "Zarg", owners: ["sam"] },
    shared: { name: "Shared", owners: ["oni", "pat"] },
  },
});
const C = ctx();
let s;
const act = (who, a, c = C) => { const r = L.apply(s, c, who, a); if (r.ok) s = r.state; return r; };
const open = (by = "oni", viewers = ["gm", "oni", "pat", "bob"]) => { s = L.emptyState(); return act(by, { type: "open", viewers }); };

// ── open ─────────────────────────────────────────────────────────────────────
eq("closed lobby refuses a pick", L.apply(L.emptyState(), C, "oni", { type: "pick", seat: 0, actorId: "cherry" }).reason, "closed");
open();
eq("open: every connected user sees it", s.viewers.sort(), ["bob", "gm", "oni", "pat"]);
eq("open: four empty seats", s.seats, [null, null, null, null]);
eq("opening again just joins", act("pat", { type: "open" }).ok && s.seats.length, 4);
eq("unknown user refused", L.apply(s, C, "ghost", { type: "join" }).reason, "unknownUser");
eq("unknown action refused", L.apply(s, C, "oni", { type: "nuke" }).reason, "badAction");

// ── SOLO: one player fills all four, Ready → starts (Oni's test case) ────────
open("oni", ["gm", "oni"]);
for (const [i, id] of ["cherry", "nemu", "guy", "farin"].entries()) eq(`solo pick ${id}`, act("oni", { type: "pick", seat: i, actorId: id }).ok, true);
eq("solo: not ready yet", L.startCheck(s, C).reason, "waiting");
act("oni", { type: "ready", on: true });
eq("solo: unanimous with one voter", L.startCheck(s, C).ok, true);
eq("solo: members in seat order", L.membersOf(s), { member_id_1: "Actor.cherry", member_id_2: "Actor.nemu", member_id_3: "Actor.guy", member_id_4: "Actor.farin" });
eq("solo: Oni's character = first seat", L.charactersOf(s, C), { oni: "cherry" });
eq("solo: party remembered in order", L.partyOf(s), ["cherry", "nemu", "guy", "farin"]);

// ── ownership + duplicates ───────────────────────────────────────────────────
open();
eq("may not bring someone else's character", act("pat", { type: "pick", seat: 0, actorId: "cherry" }).reason, "notOwner");
eq("unknown character refused", act("oni", { type: "pick", seat: 0, actorId: "nope" }).reason, "unknownActor");
eq("bad seat refused", act("oni", { type: "pick", seat: 4, actorId: "cherry" }).reason, "badSeat");
act("oni", { type: "pick", seat: 0, actorId: "shared" });
eq("duplicate pick refused (co-owned character already seated)", act("pat", { type: "pick", seat: 1, actorId: "shared" }).reason, "seated");
eq("own character to another seat refused while seated", act("oni", { type: "pick", seat: 2, actorId: "shared" }).reason, "seated");
eq("may not overwrite another player's seat", act("pat", { type: "pick", seat: 0, actorId: "hina" }).reason, "seatTaken");
eq("re-picking the same character in the same seat is fine", act("oni", { type: "pick", seat: 0, actorId: "shared" }).ok, true);
eq("may swap own seat's character", act("oni", { type: "pick", seat: 0, actorId: "cherry" }).ok && s.seats[0].actorId, "cherry");
eq("player may fill several seats", act("oni", { type: "pick", seat: 1, actorId: "nemu" }).ok, true);

// ── two players: unanimity ───────────────────────────────────────────────────
open();
act("oni", { type: "pick", seat: 0, actorId: "cherry" });
act("pat", { type: "pick", seat: 1, actorId: "hina" });
eq("voters = seated connected players", L.voters(s, C).sort(), ["oni", "pat"]);
act("oni", { type: "ready", on: true });
eq("one of two ready: waiting for Pat", L.startCheck(s, C), { ok: false, reason: "waiting", waiting: ["pat"] });
act("pat", { type: "ready", on: true });
eq("both ready: starts", L.startCheck(s, C).ok, true);
act("pat", { type: "ready", on: false });
eq("one un-readies: doesn't start", L.startCheck(s, C).ok, false);
act("pat", { type: "ready", on: true });
act("oni", { type: "pick", seat: 2, actorId: "nemu" });
eq("a party change un-readies everyone", s.ready, {});
eq("spectator may not ready", act("bob", { type: "ready", on: true }).reason, "notSeated");
eq("GM is never a voter", L.voters(s, C).includes("gm"), false);

// one seated + one spectating
open();
act("oni", { type: "pick", seat: 0, actorId: "cherry" });
act("oni", { type: "ready", on: true });
eq("one seated + spectators: starts on the seated player's Ready", L.startCheck(s, C).ok, true);

// ── reorder ──────────────────────────────────────────────────────────────────
open();
act("oni", { type: "pick", seat: 0, actorId: "cherry" });
act("oni", { type: "pick", seat: 1, actorId: "nemu" });
act("pat", { type: "pick", seat: 2, actorId: "hina" });
eq("own seats swap", act("oni", { type: "move", from: 1, to: 0 }).ok && L.partyOf(s), ["nemu", "cherry", "hina", null]);
eq("move into an empty seat", act("pat", { type: "move", from: 2, to: 3 }).ok && L.partyOf(s), ["nemu", "cherry", null, "hina"]);
eq("spectator may not reorder", act("bob", { type: "move", from: 0, to: 1 }).reason, "notYours");
eq("a player holding one of the two seats may swap (leader talk)", act("pat", { type: "move", from: 3, to: 0 }).ok && s.seats[0].actorId, "hina");
eq("two empty seats: nothing to move", L.mayMove({ seats: [null, null, null, null] }, C, "gm", 0, 1).reason, "emptySeat");
eq("same seat: refused", act("gm", { type: "move", from: 1, to: 1 }).reason, "badSeat");

// ── clear ────────────────────────────────────────────────────────────────────
eq("may not clear another player's seat", act("oni", { type: "clear", seat: 0 }).reason, "notYours");
eq("clears own seat", act("oni", { type: "clear", seat: 1 }).ok && s.seats[1], null);
eq("GM clears any seat", act("gm", { type: "clear", seat: 0 }).ok && s.seats[0], null);
eq("clear an empty seat refused", act("gm", { type: "clear", seat: 0 }).reason, "emptySeat");

// ── GM: fill, lock, force ────────────────────────────────────────────────────
open();
eq("GM fills a seat with an absent player's character", act("gm", { type: "pick", seat: 0, actorId: "zarg" }).ok && s.seats[0], { actorId: "zarg", userId: "sam" });
eq("an absent player's seat does not vote", L.voters(s, C), []);
eq("nobody to be ready: no unanimous start", L.startCheck(s, C).reason, "noVoters");
eq("GM may overwrite a player's seat", act("oni", { type: "pick", seat: 1, actorId: "cherry" }).ok && act("gm", { type: "pick", seat: 1, actorId: "nemu" }).ok && s.seats[1], { actorId: "nemu", userId: "oni" });
eq("players may not lock", act("oni", { type: "lock", n: 4 }).reason, "notGM");
eq("bad lock refused", act("gm", { type: "lock", n: 5 }).reason, "badLock");
act("gm", { type: "lock", n: 4 });
act("oni", { type: "ready", on: true });
eq("locked to 4 with 2 seated: no start", L.startCheck(s, C).reason, "size");
eq("players may not force", L.forceCheck(s, C, "oni").reason, "notGM");
eq("GM force ignores Ready and the lock", L.forceCheck(s, C, "gm").ok, true);
open();
eq("force with nobody seated refused", L.forceCheck(s, C, "gm").reason, "empty");
act("oni", { type: "pick", seat: 0, actorId: "cherry" });
act("oni", { type: "pick", seat: 1, actorId: "nemu" });
act("oni", { type: "pick", seat: 3, actorId: "guy" });
eq("force with an empty seat: three, the gap stays empty", L.forceCheck(s, C, "gm").ok && L.membersOf(s), { member_id_1: "Actor.cherry", member_id_2: "Actor.nemu", member_id_3: "", member_id_4: "Actor.guy" });
eq("GM may not fill with a character nobody plays", L.canPick(s, { ...C, actors: { ...C.actors, npc: { name: "NPC", owners: [] } } }, "gm", 2, "npc").reason, "noOwner");

// ── same party as last time ──────────────────────────────────────────────────
open();
eq("re-seats the last party in order", act("oni", { type: "party", actorIds: ["cherry", "nemu", "guy", "farin"] }).ok && L.partyOf(s), ["cherry", "nemu", "guy", "farin"]);
eq("again: nothing to change", act("oni", { type: "party", actorIds: ["cherry", "nemu", "guy", "farin"] }).reason, "same");
open();
act("pat", { type: "pick", seat: 1, actorId: "hina" });
const r1 = act("oni", { type: "party", actorIds: ["cherry", "nemu", "guy", "zarg"] });
eq("skips another player's seat and characters this player can't seat", [r1.ok, L.partyOf(s), r1.skipped], [true, ["cherry", "hina", "guy", null], ["nemu", "zarg"]]);
open();
eq("GM re-seats for everyone, owners kept", act("gm", { type: "party", actorIds: ["cherry", "hina"] }).ok && s.seats.slice(0, 2), [{ actorId: "cherry", userId: "oni" }, { actorId: "hina", userId: "pat" }]);

// ── leave / disconnect / close ───────────────────────────────────────────────
open();
act("oni", { type: "pick", seat: 0, actorId: "cherry" });
act("pat", { type: "pick", seat: 1, actorId: "hina" });
act("pat", { type: "ready", on: true });
act("oni", { type: "leave" });
eq("leaving takes the player's characters and view", [L.partyOf(s), s.viewers.includes("oni")], [[null, "hina", null, null], false]);
eq("Pat's Ready cleared by the party change", s.ready, {});
const gone = ctx({ users: { pat: { isGM: false, active: false, name: "Pat" } } });
act("pat", { type: "ready", on: true });
const pr = L.prune(s, gone);
eq("a disconnected player's Ready drops, seat stays", [pr.changed, pr.state.ready, L.partyOf(pr.state)], [true, {}, [null, "hina", null, null]]);
eq("nobodyLeft: players still viewing", L.nobodyLeft(s, C), false);
eq("nobodyLeft: only the GM left", L.nobodyLeft({ ...s, viewers: ["gm"] }, C), true);
eq("players may not close", act("oni", { type: "close" }).reason, "notGM");
eq("GM closes: back to empty", act("gm", { type: "close" }).ok && [s.open, s.seats], [false, [null, null, null, null]]);
eq("closed lobby refuses Ready", act("oni", { type: "ready", on: true }).reason, "closed");

// ── charactersOf: first seat per player; absent owners too, GMs never ─────────
open();
act("oni", { type: "pick", seat: 0, actorId: "nemu" });
act("pat", { type: "pick", seat: 1, actorId: "hina" });
act("oni", { type: "pick", seat: 2, actorId: "cherry" });
act("gm", { type: "pick", seat: 3, actorId: "zarg" });
eq("assigned characters", L.charactersOf(s, C), { oni: "nemu", pat: "hina", sam: "zarg" });
eq("rev counts every change", typeof s.rev === "number" && s.rev > 0, true);

console.log(`title-lobby: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
