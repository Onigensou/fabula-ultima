/**
 * Ace of Cards rules (ace-rules.js): detector, effects, costs, boss cap, deck transforms.
 * Run: node ace-rules.test.mjs
 */
import * as R from "./ace-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};
const ids = (ms) => ms.map((m) => m.id);

// ── detector
eq("pair", ids(R.detect(["D3", "H3"])), ["pair"]);
eq("no pair", ids(R.detect(["D3", "H4"])), []);
eq("triple", ids(R.detect(["D3", "H3", "S3"])), ["triple"]);
eq("two pairs", ids(R.detect(["D3", "H3", "S5", "C5"])), ["trouble"]);
eq("four of a kind = jackpot + trouble", ids(R.detect(["D3", "H3", "S3", "C3"])), ["jackpot", "trouble"]);
eq("straight", ids(R.detect(["D3", "H4", "S5", "C6"])), ["bflush"]);
eq("suited straight", ids(R.detect(["H3", "H4", "H5", "H6"])), ["mflush", "bflush"]);
eq("full house", ids(R.detect(["H3", "D3", "S3", "C6", "D6"])), ["full"]);
eq("joker pair", ids(R.detect(["J1", "H6"])), ["pair"]);
eq("joker can't make jackpot", ids(R.detect(["J1", "H6", "D6", "S6"])).includes("jackpot"), false);
eq("monarch needs rite", ids(R.detect(["D7", "C7", "H7", "S7", "J1"])), []);
eq("monarch with rite", ids(R.detect(["D7", "C7", "H7", "S7", "J1"], { rite: true })), ["monarch"]);
eq("joker best straight fill", R.detect(["J1", "H5", "H6", "H7"]).find((m) => m.id === "bflush").sc, 22);
eq("pinned joker face", R.detect(["J1", "H5", "H6", "H7"], { over: { J1: { v: 4, s: "D" } } }).map((m) => m.id), ["bflush"]);

// ── effects (level 50, default pairing)
const ctx = { level: 50 };
const one = (cards, o = {}, c = ctx) => R.effectOf(R.detect(cards, o)[0], c);
eq("bflush odd hi dark", [one(["D3", "H4", "S5", "C6"]).amount, one(["D4", "H5", "S6", "C7"]).elements], [15 + 18 + 20, ["dark"]]);
eq("mflush suit element", one(["H3", "H4", "H5", "H6"]).elements, ["fire"]);
eq("trouble choices", one(["D3", "H3", "S5", "C5"]).elements.sort(), ["air", "earth", "fire", "ice"]);
eq("trouble B&W adds light/dark", one(["D3", "H3", "S5", "C5"], {}, { level: 50, bw: true }).elements.length, 6);
eq("triple 3x3x3", one(["D3", "H3", "S3"]).hp, 27);
eq("full hi 6 cleanses", one(["H3", "D3", "S3", "C6", "D6"]).mode, "cleanse");
eq("full hi 3 inflicts", one(["H3", "D3", "S3", "C2", "D2"]).mode, "inflict");
eq("full hi even", one(["H4", "D4", "S4", "C2", "D2"]).mode, "cleanse");
eq("pair duel", one(["D5", "H5"], {}, { duel: true }).duel, { dmg: 5, mp: 10 });
eq("monarch odd dark", one(["D7", "C7", "H7", "S7", "J1"], { rite: true }).elements, ["dark"]);
eq("monarch ignores with joker discard", one(["D6", "C6", "H6", "S6", "J1"], { rite: true }, { discardJoker: true }).ignoreAffinity, true);
eq("B&W ignore needs discard joker", one(["D3", "H4", "S5", "C6"], {}, { bw: true }).ignoreAffinity, false);
eq("level bonus", [R.levelBonus(19), R.levelBonus(20), R.levelBonus(40)], [0, 10, 20]);

// ── costs + bosses
eq("max cards", [R.maxCards(1), R.maxCards(2), R.maxCards(3)], [3, 4, 5]);
eq("mp cost", [R.mpCost(1), R.mpCost(2), R.mpCost(3), R.mpCost(5)], [10, 10, 15, 25]);
eq("boss wide", [R.isBossLike({ rank: "champion" }), R.isBossLike({ rank: "elite", turns: 4 }), R.isBossLike({ rank: "elite", turns: 1 }), R.isBossLike({ villain: true }), R.isBossLike({ bossFlag: true })], [true, true, false, true, true]);
eq("monarch cap", [R.monarchDamageFor(true, 1824), R.monarchDamageFor(true, 4000), R.monarchDamageFor(false, 1824), R.monarchDamageFor(true, 423)], [456, 777, 777, 106]);

// ── deck
let rng = (() => { let x = 7; return () => ((x = (x * 9301 + 49297) % 233280) / 233280); })();
const s0 = R.freshBattle({}, rng);
eq("fresh 30 = 25 + 5", [s0.deck.length, s0.hand.length, s0.discard.length], [25, 5, 0]);
eq("fresh unique", new Set(s0.deck.concat(s0.hand)).size, 30);
const s1 = R.discardDraw(s0, s0.hand.slice(0, 2), rng);
eq("discard 2 draw 2", [s1.state.hand.length, s1.state.discard.length, s1.state.deck.length, s1.drawn.length], [5, 2, 23, 2]);
eq("discard top = last", R.discardTop(s1.state), s0.hand[1]);
const low = { ...s0, deck: ["D1"], hand: [], discard: ["H2", "H3"] };
const d = R.draw(low, 3, rng);
eq("reshuffle when empty", [d.drawn.length, d.state.deck.length, d.state.discard.length], [3, 0, 0]);
eq("rite res suit", R.riteResistances({ discard: ["H3"] }), ["fire"]);
eq("rite res joker", R.riteResistances({ discard: ["H3", "J2"] }).length, 4);
eq("rite res empty", R.riteResistances({ discard: [] }), []);
eq("vanguard joker", R.vanguardBlocks({}, "J1", "dark"), true);
eq("vanguard match", [R.vanguardBlocks({}, "S2", "ice"), R.vanguardBlocks({}, "S2", "fire")], [true, false]);
const t = R.trapFlip({ ...s0, deck: ["D1", "H5"], discard: [], trapSuit: "H" }, rng);
eq("trap flips bottom", [t.cardId, t.sprung, t.state.discard], ["H5", true, ["H5"]]);
eq("hand sets", R.handSets(["D3", "H3", "S3", "C4", "J1"]).map((x) => x.m.id).slice(0, 3), ["full", "triple", "trouble"]);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
