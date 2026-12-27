// PT-D battle shortcuts with a fake Foundry: one mutate per action, and
// Restart encounter releases the console lock once the rewound director
// mounts even though the real rewindTo keeps waiting for the players.
// Run: node <this file>
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

// ── fake Foundry ──
const hooks = new Map(); let hid = 0;
globalThis.Hooks = {
  on(name, fn) { const id = ++hid; hooks.set(id, { name, fn }); return id; },
  off(name, id) { hooks.delete(id); },
  callAll(name, ...a) { for (const h of [...hooks.values()]) if (h.name === name) h.fn(...a); },
};
const listeners = (name) => [...hooks.values()].filter((h) => h.name === name).length;
globalThis.ui = { notifications: { info() {}, warn() {} } };

let director = { state: "STANDALONE_REACTION_WINDOW", dCombat: { started: true, ended: false, round: 0, combatants: [] } };
let rewindMode = "hangs";
const calls = [];
globalThis.FUCompanion = { api: { experimental: { battleDirector: {
  getActiveDirector: () => director,
  history: () => [{ id: "h2", label: "Hina · Turn Start", round: 1 }, { id: "h1", label: "Battle Start", round: 0 }],
  rewindTo(id) {
    calls.push(id);
    if (rewindMode === "fails") return Promise.resolve({ ok: false, error: "snapshot not found" });
    const fresh = { state: "STANDALONE_REACTION_WINDOW", dCombat: { started: true, ended: false, round: 0, combatants: [] } };
    return new Promise((resolve) => {
      setTimeout(() => { director = fresh; Hooks.callAll("fu-director-started", fresh); }, 20);
      if (rewindMode === "resolves") setTimeout(() => resolve({ ok: true }), 40);
      // "hangs": the conflict-start reaction window waits for the players forever.
    });
  },
} } } };

// ── fake PT ──
const muts = [], logs = [];
let busy = null;
const PT = {
  isActive: () => true,
  status: () => ({ busy }),
  async mutate(label, fn, opts) { busy = "mutate"; try { const r = await fn(); muts.push({ label, r, source: opts?.source }); return r?.ok === false ? { ok: false, reason: r.error } : { ok: true, result: r }; } finally { busy = null; } },
  log: (e) => { logs.push(e); return true; },
  onModeChange: () => () => {},
  registerSection: () => () => {},
};

const { installBattle } = await import("./pt-d-battle.js");
const api = installBattle(PT, {});
const timeout = (ms) => new Promise((r) => setTimeout(() => r("TIMEOUT"), ms));

{
  rewindMode = "hangs";
  const r = await Promise.race([api.restartEncounter(), timeout(1500)]);
  check("restart: returns while rewindTo still waits on the players", r !== "TIMEOUT" && r.ok === true, JSON.stringify(r));
  check("restart: rewinds to Battle Start (round 0), not the newest point", calls.at(-1) === "h1");
  check("restart: lock released", busy === null);
  check("restart: one mutate, labelled", muts.length === 1 && muts[0].label === "Restart encounter (Battle Start)" && muts[0].source === "pt-d.battle");
  check("restart: hook listener removed", listeners("fu-director-started") === 1, `listeners=${listeners("fu-director-started")}`); // pt-d's own redraw listener stays
}
{
  rewindMode = "resolves";
  const r = await api.restartEncounter();
  check("restart: normal resolve still ok", r.ok === true && muts.length === 2);
}
{
  rewindMode = "fails";
  const r = await api.restartEncounter();
  check("restart: rewind failure reported as a failed mutate", r.ok === false && muts.length === 3 && muts[2].r.ok === false);
  check("restart: hook listener removed after failure", listeners("fu-director-started") === 1);
}
{
  director = { state: "BATTLE_ENDING", dCombat: { started: true, ended: true, round: 2, combatants: [] } };
  const r = await api.restartEncounter();
  check("restart: refused while the battle is ending, no mutate", r.ok === false && muts.length === 3);
  director = null;
  const r2 = await api.restartEncounter();
  check("restart: refused with no battle", r2.ok === false && muts.length === 3);
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
