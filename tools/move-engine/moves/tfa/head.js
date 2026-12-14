// ═════════ Esper · Mutant · Pilot (Techno Fantasy Atlas) — shared family head. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover (WA, ORC, foeList, bbFx, bbShiver …), before esper.js / mutant.js / pilot.js.
// Prefixes: es* = Esper (esper.js), mu* = Mutant (mutant.js), pi* = Pilot (pilot.js), tf* = shared here. No floating text,
// no cut-ins (those stay for Zero Power + crits). Numbers, MISS and status icons are the game's own.
Object.assign(GROUPS, { esp: "Esper · psychic gifts", mut: "Mutant · Theriomorphosis and therioforms", pil: "Pilot · personal vehicle" });
const TF_PAGE = typeof CASTER === "undefined";
const TF_PARTY = ["hina", "zarg", "keren", "blanche"];
// the game names its lists (each class's game.js sets TF_GAME from the action: { allies, foes, variant }); a list it leaves out is TARGETS
let TF_GAME = null;
const tfAllies = () => (TF_PAGE ? TF_PARTY.map((n) => ACT[n]).filter((a) => a && a !== WA()) : (TF_GAME && TF_GAME.allies) || TARGETS);
const tfFoes = () => (TF_PAGE ? foeList() : (TF_GAME && TF_GAME.foes) || TARGETS);
const tfMid = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const tfHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .9 });
const tfStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
