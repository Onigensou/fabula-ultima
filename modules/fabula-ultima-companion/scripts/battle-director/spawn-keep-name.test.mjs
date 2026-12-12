import assert from "node:assert/strict";
import { keepNameFor, stampKeepName, readKeepName, applyKeepNamePre, enforceKeptNames, KEEP_NAME_FLAG } from "./spawn-keep-name.js";

const NS = "fabula-ultima-companion";
let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; console.log("ok  ", m); };

ok(keepNameFor({ actorLink: true, name: "Fafnir" }, false) === "Fafnir", "unique proto keeps its name");
ok(keepNameFor({ actorLink: false, name: "Goblin" }, false) === null, "non-unique proto: normal naming");
ok(keepNameFor({ actorLink: true, name: "Fafnir" }, true) === null, "linked token needs no help");
ok(keepNameFor({ actorLink: true, name: "  " }, false) === null, "blank name: nothing to keep");
ok(keepNameFor(null, false) === null, "no proto");

const td = { name: "Fafnir", flags: { other: { a: 1 }, [NS]: { directorSpawned: true } } };
stampKeepName(td, NS, "Fafnir");
ok(td.flags[NS][KEEP_NAME_FLAG] === "Fafnir" && td.flags[NS].directorSpawned === true && td.flags.other.a === 1, "stamp merges into existing flags");
const td2 = stampKeepName({ name: "x" }, NS, null);
ok(td2.flags === undefined, "null name: no flag written");

const doc = { name: "Fafnir A", flags: td.flags, updateSource(d) { Object.assign(this, d); } };
ok(applyKeepNamePre(doc, NS) === "Fafnir" && doc.name === "Fafnir", "preCreate restores the name");
const plain = { name: "Goblin A", flags: {}, updateSource() { throw new Error("must not run"); } };
ok(applyKeepNamePre(plain, NS) === null && plain.name === "Goblin A", "preCreate leaves unflagged tokens alone");

const mk = (name, keep) => ({ name, flags: keep ? { [NS]: { [KEEP_NAME_FLAG]: keep } } : {}, async update(d) { Object.assign(this, d); } });
const made = [mk("Fafnir B", "Fafnir"), mk("Fafnir", "Fafnir"), mk("Goblin A", null)];
ok((await enforceKeptNames(made, NS)) === 1 && made[0].name === "Fafnir" && made[2].name === "Goblin A", "safety net renames only the mismatches");
console.log(`${pass} pass, 0 fail`);
