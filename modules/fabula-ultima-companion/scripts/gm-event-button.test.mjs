// Tests for the GM Event Button's plain logic, and the battle-end prompt's
// return-point line. No game required.
//
// What this cannot check: the toolbar really drawing the button, the confirm
// box, runPreset starting a battle, or a player client (Staging checks).
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

// No Hooks / game: the file stops after publishing its plain logic.
vm.runInThisContext(readFileSync(resolve(HERE, "gm-event-button.js"), "utf8"), { filename: "gm-event-button.js" });
const B = globalThis.oni.GmEventButton;
const MOD = "fabula-ultima-companion";
const J = JSON.stringify;

// ── parseConfig ──────────────────────────────────────────────────────────────
check("no flag: no config, no error", B.parseConfig(undefined).config === null && B.parseConfig(undefined).errors.length === 0);
check("not an object: error", B.parseConfig("x").config === null && B.parseConfig("x").errors.length === 1);
check("array: error", B.parseConfig([]).config === null);
check("missing tileId: no config, says why", (() => { const r = B.parseConfig({ label: "A" }); return r.config === null && r.errors.includes("tileId is missing"); })());
const full = B.parseConfig({
  label: " Awaken Nidhogg ", icon: "fas fa-dragon", confirmTitle: "The Great Seal",
  confirmText: "Break the seal?", tileId: " abc ", hideWhenSwitch: { scope: "story", name: "Nidhogg Battle Done" }
});
check("full config parsed and trimmed", full.errors.length === 0 && J(full.config) === J({
  tileId: "abc", eventSceneId: "", label: "Awaken Nidhogg", icon: "fas fa-dragon",
  confirmTitle: "The Great Seal", confirmText: "Break the seal?", hideWhen: "Nidhogg Battle Done"
}));
const min = B.parseConfig({ tileId: "abc" }).config;
check("defaults: label, icon, title = label, text names the label", min.label === "Run Event" && min.icon === "fas fa-play" && min.confirmTitle === "Run Event" && min.confirmText.includes("Run Event") && min.hideWhen === "");
check("hideWhenSwitch as a plain string", B.parseConfig({ tileId: "a", hideWhenSwitch: " Done " }).config.hideWhen === "Done");
check("hideWhenSwitch scope omitted = story", B.parseConfig({ tileId: "a", hideWhenSwitch: { name: "Done" } }).config.hideWhen === "Done");
check("hideWhenSwitch scope is case-insensitive", B.parseConfig({ tileId: "a", hideWhenSwitch: { scope: "Story", name: "Done" } }).config.hideWhen === "Done");
const self = B.parseConfig({ tileId: "a", hideWhenSwitch: { scope: "self", name: "A" } });
check("non-story scope: reported, button kept (no hide rule)", self.config?.hideWhen === "" && self.errors.length === 1);
check("hideWhenSwitch number: reported", B.parseConfig({ tileId: "a", hideWhenSwitch: 5 }).errors.length === 1);
check("eventSceneId accepts Scene.<id>", B.parseConfig({ tileId: "a", eventSceneId: "Scene.q5y2KZtTg7k9CCi8" }).config.eventSceneId === "q5y2KZtTg7k9CCi8");
check("non-string fields ignored", B.parseConfig({ tileId: "a", label: 7, icon: null }).config.label === "Run Event");

// ── shouldShow ───────────────────────────────────────────────────────────────
const sceneWith = (flag) => ({ id: "MWQBX1ZnbjcFkvq2", flags: { [MOD]: { gmEventButton: flag } } });
const seal = sceneWith({ tileId: "t1", label: "Awaken Nidhogg", hideWhenSwitch: "Nidhogg Battle Done" });
const other = { id: "other", flags: {} };
const on = (...names) => (n) => names.includes(n);
check("GM viewing the seal scene, switch off: shown", B.shouldShow({ isGM: true, scene: seal, isOn: on() }) === true);
check("GM viewing the seal scene but it is not the active scene: hidden", B.shouldShow({ isGM: true, scene: { ...seal, active: false }, isOn: on() }) === false);
check("GM viewing the active seal scene: shown", B.shouldShow({ isGM: true, scene: { ...seal, active: true }, isOn: on() }) === true);
check("player viewing the seal scene: hidden", B.shouldShow({ isGM: false, scene: seal, isOn: on() }) === false);
check("GM viewing another scene: hidden", B.shouldShow({ isGM: true, scene: other, isOn: on() }) === false);
check("GM with no scene (no canvas): hidden", B.shouldShow({ isGM: true, scene: null, isOn: on() }) === false);
check("switch ON: hidden (gone after the battle)", B.shouldShow({ isGM: true, scene: seal, isOn: on("Nidhogg Battle Done") }) === false);
check("an unrelated switch ON: still shown", B.shouldShow({ isGM: true, scene: seal, isOn: on("Great Seal Open") }) === true);
check("no hide rule: shown whatever the switches", B.shouldShow({ isGM: true, scene: sceneWith({ tileId: "t1" }), isOn: () => true }) === true);
check("broken flag (no tileId): hidden", B.shouldShow({ isGM: true, scene: sceneWith({ label: "x" }), isOn: on() }) === false);
check("no switch reader yet: shown", B.shouldShow({ isGM: true, scene: seal }) === true);

// ── makeRunGuard (double press) ──────────────────────────────────────────────
{
  const g = B.makeRunGuard();
  let release, runs = 0;
  const first = g.run(() => { runs++; return new Promise((r) => { release = r; }); });
  check("busy while the first run is in flight", g.busy() === true);
  const second = await g.run(() => { runs++; return "x"; });
  check("second press refused, not run", second?.reason === "busy" && runs === 1);
  release("done");
  check("first run's result passes through", (await first) === "done");
  check("free again afterwards", g.busy() === false);
  check("a later press runs", (await g.run(() => 42)) === 42);
  let threw = false;
  try { await g.run(() => { throw new Error("boom"); }); } catch { threw = true; }
  check("a throwing run frees the guard", threw && g.busy() === false);
}

// ── battle-end prompt: the return-point line ─────────────────────────────────
// The prompt module imports the logger only; stub what the logger may touch.
globalThis.game ??= {};
const { returnLabel } = await import(pathToFileURL(resolve(HERE, "battle-director/battle-end/battle-end-prompt.js")).href);
const rt = { sceneId: "sEaLbRiDgEvM0250", point: { x: 1036, y: 830 } };
check("prompt: row's scene kept -> party is moved", /party is moved there/.test(returnLabel("sEaLbRiDgEvM0250", "Valley_Map025", rt)));
check("prompt: another scene picked -> says the party will NOT be moved", /NOT this battle's return scene/.test(returnLabel("MWQBX1ZnbjcFkvq2", "Valley_Map011", rt)));
check("prompt: no return point -> plain line", returnLabel("x", "X", null) === "Selected: X");
check("prompt: none selected", returnLabel("", null, rt) === "Selected: (None)");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
