// Dragon's Gate side scaling (damage-ruleset.js sidePlatingMult): Back Plating from Behind, Front bonus from Front.
// node scripts/battle-director/side-plating.test.mjs
import { sidePlatingMult } from "./damage-ruleset.js";

let fail = 0;
const check = (name, ok) => { console.log(`  ${ok ? "ok " : "FAIL"} ${name}`); if (!ok) fail += 1; };
const actor = (uuid, changes) => ({ uuid, effects: [{ disabled: false, changes }] });
const gate = (extra = []) => actor("Actor.gate", [{ key: "back_plating", value: "0.5" }, { key: "gate_front", value: "right" }, ...extra]);
const hero = (side) => actor(`Actor.${side}`, [{ key: "battle_side", value: side }]);

check("Behind: Back Plating 0.5", sidePlatingMult(gate(), hero("left")) === 0.5);
check("Front, no bonus: 1", sidePlatingMult(gate(), hero("right")) === 1);
const g = gate([{ key: "front_bonus", value: "1.2" }]);
check("Front with bonus: 1.2", sidePlatingMult(g, hero("right")) === 1.2);
check("Behind with bonus set: still 0.5", sidePlatingMult(g, hero("left")) === 0.5);
check("side both: 1", sidePlatingMult(g, hero("both")) === 1);
check("no side: 1", sidePlatingMult(g, actor("Actor.x", [])) === 1);
check("bonus only (no plating): Front 1.2, Behind 1",
  sidePlatingMult(actor("Actor.g2", [{ key: "front_bonus", value: "1.2" }, { key: "gate_front", value: "left" }]), hero("left")) === 1.2
  && sidePlatingMult(actor("Actor.g2", [{ key: "front_bonus", value: "1.2" }, { key: "gate_front", value: "left" }]), hero("right")) === 1);
check("self: 1", sidePlatingMult(g, g) === 1);

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
