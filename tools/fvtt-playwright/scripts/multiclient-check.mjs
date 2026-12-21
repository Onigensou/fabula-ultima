#!/usr/bin/env node
// multiclient-check — run a scenario on the GM with real player (and spectator) clients connected, and
// report who saw what: every window / dialog / overlay / menu / notification that opened on each client,
// plus wrong-client warnings (playtest kit tool 4, 2026-12-21; analysis in lib/surface-census.js).
//
// STAGING ONLY: the Staging World on :30001 (tools/staging-world: build + start first). Never the live world.
//
//   FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node scripts/multiclient-check.mjs \
//     --players Rinri,Trinio [--spectator Spectator] --scenario scenarios/<file>.js [--settle 4000] [--out out.json]
//   --self-test     run the built-in control scenario instead (proves both rules can fire and stay quiet)
//
// A scenario is a JS body evaluated on the GM page (`return` a value if you like). It receives
// `globalThis.__MC = { players: [{name, id}], owners: {actorName: [userName]} }`.
// Players answer prompts like a person would only if the scenario says so (prompt-answerer `extra`);
// by default nothing is clicked, so a surface stays open and its duration is measured.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { connect, loadConfig } from "../lib/foundry.js";
import { installCensus, collectCensus, analyseCensus, formatCensus } from "../lib/surface-census.js";

// Self-test scenario (GM page): a correct player prompt (RemoteChoice to the first player), a GM-only
// decision naming that player's character (must warn), and a 4 s GM-only wait with no player feedback
// (must warn). Every dialog is closed again; nothing is written to the world.
const SELF_TEST = `
const RC = game.modules.get("fabula-ultima-companion")?.api?.RemoteChoice;
const p = __MC.players[0];
const pc = Object.entries(__MC.owners).find(([, os]) => os.includes(p.name))?.[0] ?? null;
if (!RC || !p) return { error: "RemoteChoice or player missing" };
// 1. correct: ask the player on their own client (answered by timeout, nothing chosen)
const asked = RC.requestChoice({ userId: p.id, title: "Census self-test: player prompt", choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }], timeoutMs: 3000 });
await new Promise((r) => setTimeout(r, 3500));
await asked.catch(() => null);
// 2. wrong client: a decision about the player's character opened on the GM only
const d1 = new Dialog({ title: "Census self-test: " + (pc ?? "PC") + " orbment", content: "<p>" + (pc ?? "PC") + ": choose</p>", buttons: { a: { label: "One" }, b: { label: "Two" } } });
d1.render(true);
await new Promise((r) => setTimeout(r, 1500));
await d1.close();
// 3. silent wait: the GM decides for 4 s, players get nothing
const d2 = new Dialog({ title: "Census self-test: GM picks a status", content: "<p>pick</p>", buttons: { a: { label: "Dazed" } } });
d2.render(true);
await new Promise((r) => setTimeout(r, 4200));
await d2.close();
return { pc, player: p.name };
`;

const argv = process.argv.slice(2);
const val = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cfg = loadConfig();
if (!/:30001\b/.test(cfg.baseURL ?? "") && !has("--allow-non-staging")) {
  console.error(`multiclient-check runs on the Staging World only (got ${cfg.baseURL}). Set FVTT_STAGING=1.`);
  process.exit(2);
}
const players = String(val("--players", "")).split(",").map((s) => s.trim()).filter(Boolean);
const spectator = val("--spectator");
const settle = Number(val("--settle", 4000));
const selfTest = has("--self-test");
if (!players.length) { console.error("pass --players <name,name>"); process.exit(2); }
const scenarioSrc = selfTest ? SELF_TEST : readFileSync(resolve(process.cwd(), val("--scenario") ?? ""), "utf8");

const handles = [];
let code = 0;
try {
  console.log(`[mc] GM ${cfg.user} …`);
  const gm = await connect({ user: cfg.user, autoStartServer: false });
  handles.push({ user: cfg.user, isGM: true, h: gm });
  for (const u of [...players, ...(spectator ? [spectator] : [])]) {
    console.log(`[mc] ${u} …`);   // sequential on purpose: each join pulls the whole world
    handles.push({ user: u, isGM: false, spectator: u === spectator, h: await connect({ user: u, autoStartServer: false }) });
  }
  // Who owns which player character (for the wrong-client rule), read on the GM.
  const meta = await gm.page.evaluate((names) => {
    const users = game.users.filter((u) => names.includes(u.name));
    const owners = {};
    for (const a of game.actors.filter((x) => x.hasPlayerOwner)) {
      const os = users.filter((u) => !u.isGM && a.testUserPermission(u, "OWNER")).map((u) => u.name);
      if (os.length) owners[a.name] = os;
    }
    return { players: users.filter((u) => !u.isGM).map((u) => ({ name: u.name, id: u.id, active: u.active })), owners };
  }, handles.map((x) => x.user));
  const notActive = meta.players.filter((p) => !p.active).map((p) => p.name);
  if (notActive.length) console.warn(`[mc] not active on the GM's side yet: ${notActive.join(", ")}`);
  for (const c of handles) await installCensus(c.h.page);
  console.log(`[mc] census on ${handles.length} clients; running scenario${selfTest ? " (self-test)" : ""} …`);
  const t0 = Date.now();
  let scenarioResult = null, scenarioError = null;
  try {
    scenarioResult = await gm.page.evaluate(`(async () => { globalThis.__MC = ${JSON.stringify(meta)};\n${scenarioSrc}\n})()`);
  } catch (e) { scenarioError = String(e?.message ?? e).slice(0, 800); }
  await sleep(settle);
  const clients = [];
  for (const c of handles) clients.push({ user: c.user, isGM: c.isGM, spectator: !!c.spectator, events: (await collectCensus(c.h.page)) ?? [] });
  const report = analyseCensus({ clients, owners: meta.owners });
  console.log("");
  console.log(formatCensus(report, clients.map((c) => c.user)));
  if (scenarioError) console.log(`\nSCENARIO ERROR: ${scenarioError}`);
  if (selfTest) {
    const codes = report.warnings.map((w) => w.code).sort();
    const ok = codes.includes("gm-only-decision") && codes.includes("silent-wait")
      && report.matrix.some((r) => /Census self-test: player prompt/.test(r.surface) && meta.players.some((p) => r[p.name] > 0));
    console.log(`\nSELF-TEST ${ok ? "PASS" : "FAIL"}: expected one gm-only-decision + one silent-wait warning, and the player prompt on the player's client (got ${codes.join(", ") || "none"})`);
    if (!ok) code = 1;
  } else if (report.warnings.length || scenarioError) code = 1;
  const out = val("--out");
  if (out) writeFileSync(resolve(process.cwd(), out), JSON.stringify({ ms: Date.now() - t0, meta, scenarioResult, scenarioError, clients, report }, null, 1));
} catch (e) {
  console.error(`[mc] ${e?.stack ?? e}`);
  code = 2;
} finally {
  for (const c of handles.reverse()) { try { await c.h.browser?.close?.(); } catch {} }
}
process.exit(code);
