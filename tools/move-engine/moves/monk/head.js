// ═════════ Dark + Low Fantasy Atlas classes — shared family head. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover (WA, ORC, foeList, bbFx, bbShiver …), before hexer.js / slayer.js / tamer.js / hunter.js / monk.js.
// Prefixes: hx* = Hexer, sl* = Slayer, tm* = Tamer, hn* = Hunter, mk* = Monk, cc*/tf* = shared here.
// No floating text, no cut-ins (those stay for Zero Power + crits). Numbers, MISS and status icons are the game's own.
// Casts (stand-ins): Hina = Hexer, Zarg = Slayer + Hunter, Keren = Tamer, Blanche = Monk.
Object.assign(GROUPS, { hex: "Hexer · hexes and curses", sly: "Slayer · monster hunting", tam: "Tamer · creatures", hun: "Hunter · traps and tracking", mnk: "Monk · spirit arts" });
const TF_PAGE = typeof CASTER === "undefined";
const TF_PARTY = ["hina", "zarg", "keren", "blanche"];
// the game names its lists (each class's game.js sets TF_GAME from the action: { allies, foes, variant }); a list it leaves out is TARGETS
let TF_GAME = null;
const tfAllies = () => (TF_PAGE ? TF_PARTY.map((n) => ACT[n]).filter((a) => a && a !== WA()) : (TF_GAME && TF_GAME.allies) || TARGETS);
const tfFoes = () => (TF_PAGE ? foeList() : (TF_GAME && TF_GAME.foes) || TARGETS);
const tfMid = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const tfHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .9 });
const tfStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
// the move's targets on the page: "foes" slider (1-3) picks how many orcs; in the game TARGETS
const ccTargets = (C) => (TF_PAGE ? foeList().slice(0, Math.max(1, tv(C, "n") || 1)) : TARGETS);
// page stand-ins (what the game plays itself around a move): page only, the game build never sees them
const ccSI = (name, run) => (TF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);
