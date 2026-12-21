// Coverage check: one or more hands-free fights with the playtest probe on, then a report of
// every reaction row / action-pattern row that never fired, and the probe's silent-no-op warnings.
// Tool 1 of the playtest kit (2026-12-21). Probe: modules/.../battle-director/playtest-probe.js.
//
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-fafnirfight --port 30131 \
//     --eval checks/coverage.js --param enemies='["⭐️ Fafnir"]' --param party='["Hina","Zarg","Keren","Blanche"]' \
//     --param scene=FafnirCastle_Battlemap002 --param conflictEvent=draconic-presence --param fights=3 \
//     --dump results/coverage-fafnir.json
//   node bin/coverage-text.mjs results/coverage-fafnir.json        # readable digest
//
// Params (all optional except enemies): enemies (names, or [{name, quantity}]), party (names; omit =
// DB party), scene, conflictEvent, conflictEventOptions, maxRounds (15), expectedRounds (6),
// fights (1), seed (1; fight N uses seed+N-1; null = unseeded), guests (true), enemyZp, startingZp,
// focus (substring: only rows/patterns whose id contains it are reported in `focus`).
const P = Object.assign({
  enemies: null, party: null, scene: null, conflictEvent: null, conflictEventOptions: null,
  maxRounds: 15, expectedRounds: 6, fights: 1, seed: 1, guests: true, enemyZp: null, startingZp: 0, focus: null,
}, globalThis.__SC_PARAMS ?? {}, globalThis.__COV_OPTS ?? {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !(FUCompanion.api.experimental?.sim?.run && FUCompanion.api.test?.probe); i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim, probe = FUCompanion.api.test?.probe;
if (!sim?.run) return { error: "sim runner not registered" };
if (!probe) return { error: "playtest probe not installed (code older than the playtest kit? pass --code)" };
if (!P.enemies) return { error: "pass --param enemies='[\"Name\"]'" };
if (game.paused) await game.togglePause(false, true);

const enemies = [];
for (const e of [].concat(P.enemies)) {
  const name = typeof e === "string" ? e : e.name;
  const a = game.actors.getName(name);
  if (!a) return { error: `no enemy actor "${name}"` };
  enemies.push({ uuid: a.uuid, quantity: (typeof e === "object" && e.quantity) || 1 });
}
const party = P.party ? P.party.map((n) => game.actors.getName(n)).filter(Boolean).map((a) => a.uuid) : null;

// Seeded randomness for the battle logic; visual code keeps its own stream (see sim-battle.js
// for why one shared stream drifts). Coverage does not need bit-exact replays, only repeatability.
const mulberry = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const real = { random: Math.random, uniform: CONFIG.Dice.randomUniform };
const VISUAL = /themes\/|sequencer|pixi|pseudo-animation|runDynamicScript|damage-numbers|anim-studio|action-animation|three-r\d+|assets\/vendor\/|battle-stage/;
function seedAll(seed) {
  if (seed == null) { Math.random = real.random; CONFIG.Dice.randomUniform = real.uniform; return; }
  const r = mulberry(seed), d = mulberry(seed + 7919);
  Math.random = () => (VISUAL.test(String(new Error().stack)) ? real.random() : r());
  CONFIG.Dice.randomUniform = () => d();
}

const fights = [];
const t0 = Date.now();
probe.start();
try {
  for (let i = 0; i < P.fights; i++) {
    const seed = P.seed == null ? null : P.seed + i;
    seedAll(seed);
    const f0 = Date.now();
    let r = null, error = null;
    try {
      r = await sim.run({
        enemies, party, scene: P.scene, conflictEvent: P.conflictEvent, conflictEventOptions: P.conflictEventOptions,
        maxRounds: P.maxRounds, expectedRounds: P.expectedRounds, guests: P.guests, enemyZp: P.enemyZp,
        startingZp: P.startingZp, reactions: "apply", pace: "fast",
      });
    } catch (e) { error = String(e?.stack ?? e).slice(0, 600); }
    fights.push({ seed, ms: Date.now() - f0, outcome: r?.outcome ?? null, verdict: r?.verdict ?? null, rounds: r?.rounds ?? null, error });
    await wait(1500);   // let the stop's tail (ledger drain, sweeps) land inside the probe
  }
} finally {
  seedAll(null);
}
const report = probe.report();
probe.stop();
const out = { params: P, ms: Date.now() - t0, fights, report };
if (P.focus) {
  const f = String(P.focus);
  out.focus = {
    reactions: report.reactions.filter((r) => r.id.includes(f)),
    patterns: report.patterns.filter((p) => p.id.includes(f)),
    warnings: report.warnings.filter((w) => w.key.includes(f) || w.message.includes(f)),
  };
}
out.runner = globalThis.__runner ? { errors: (__runner.errors ?? []).slice(0, 20), unknown: __runner.unknown } : null;
return out;
