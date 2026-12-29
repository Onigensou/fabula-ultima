// title-load-ui.js close(): only the file picker this screen opened. No game required.
// Run: node <this file>
import { readFileSync } from "node:fs"; import { dirname, resolve } from "node:path"; import { fileURLToPath } from "node:url"; import vm from "node:vm";
let fail = 0, pass = 0; const check = (n, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${n}`); ok ? pass++ : fail++; };
const node = () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, remove() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
globalThis.window = globalThis; globalThis.cancelAnimationFrame = () => {}; globalThis.document = { createElement: node, getElementById: () => null, head: node(), body: node() };
globalThis.game = { user: { id: "u1" }, users: { get: () => null } }; globalThis.Hooks = { on() {}, once() {} };
const UI = { _el: null, closed: 0, openInMode() { this._el = node(); }, open() { this._el = node(); }, close() { if (this._el) { this.closed++; this._el = null; } } };
globalThis.SaveSystem = { UI };
globalThis.TitleScreen = { Socket: { refreshRoster() {}, emitVote() {} }, REQUIRED_PLAYERS: 1, MSG: {} };
vm.runInThisContext(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "title-load-ui.js"), "utf8"));
const L = globalThis.TitleScreen.LoadUI;
L.open(); L.close(); check("the title's own picker closes", UI.closed === 1 && UI._el === null);
UI.open(); L.close(); check("a save menu the GM opened stays (a map update in a battle)", UI.closed === 1 && UI._el !== null);
UI.close(); UI.closed = 0; L.open(); UI.close(); UI.open(); L.close(); check("the picker was closed by hand, the GM's menu opened after it: stays", UI._el !== null);
console.log(fail ? `${fail} failed, ${pass} passed` : `all ${pass} passed`); process.exit(fail ? 1 : 0);
