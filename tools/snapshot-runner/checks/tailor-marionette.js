// Tailor — Dance of the Marionette through the REAL battle FSM. Runner only.
//   cd tools/fvtt-playwright; FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tailor --port 30331 --eval ../snapshot-runner/checks/tailor-marionette.js --dump ../snapshot-runner/results/tailor-marionette.json
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /tailor|Marionette|summon|dm_|prompt_number|open_action_menu|scripted/;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 400) out.lines.push(l + " " + s.slice(0, 300)); if (l === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const cls = game.actors.get("xFvYvNVewhgbS1I2");
const hina = game.actors.getName("Hina"), zarg = game.actors.getName("Zarg");
for (const n of ["Taking Measurement", "Dance of the Marionette"]) {
  if (hina.items.getName(n)) continue;
  const src = cls.items.getName(n).toObject(); delete src._id; src.system.props.level = 1;
  await hina.createEmbeddedDocuments("Item", [src]);
}
await hina.update({ "system.props.current_ip": 8 });
await wait(300);
const lvl = Number(hina.system.props.level) || 0;
const impD = game.actors.getName("Imp").toObject(); delete impD._id; impD.name = "Tough Imp"; impD.system.props.max_hp = 3000; impD.system.props.current_hp = 3000;
const foe = await Actor.create(impD);
const created = [], ipW = [];
const h1 = Hooks.on("createToken", (t) => created.push({ name: t.name, actor: t.actor?.name, flag: !!t.actor?.flags?.[NS]?.tailorMarionette,
  level: t.actor?.system?.props?.level, maxHp: t.actor?.system?.props?.max_hp, hp: t.actor?.system?.props?.current_hp, uuid: t.uuid }));
const h2 = Hooks.on("updateActor", (a, c) => { const v = c.system?.props?.current_ip; if (v !== undefined && /^Hina/.test(a.name)) ipW.push(v); });
let vu = null; const pupW = [];
const h3 = Hooks.on("updateActor", (a, c) => { const p = c.system?.props ?? {}; for (const [k, v] of Object.entries(p)) if (/^affinity_/.test(k) && a.flags?.[NS]?.tailorMarionette) vu = `${k}=${v}`; if (a.flags?.[NS]?.tailorMarionette && (p.level !== undefined || p.max_hp !== undefined)) pupW.push({ level: a.system.props.level, maxHp: a.system.props.max_hp, hp: a.system.props.current_hp }); });
let res = null;
try {
  res = await Promise.race([FUCompanion.api.experimental.sim.run({
    enemies: [{ uuid: foe.uuid, quantity: 1 }], party: [hina.uuid, zarg.uuid], maxRounds: 2, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
    scripts: [{ caster: hina.uuid, skill: "Dance of the Marionette", targets: "self", once: true }],
  }), wait(200000).then(() => "TIMEOUT")]);
} catch (e) { out.simError = String(e?.stack ?? e).slice(0, 800); }
Hooks.off("createToken", h1); Hooks.off("updateActor", h2); Hooks.off("updateActor", h3);
out.created = created; out.ipW = ipW; out.vu = vu; out.lvl = lvl;
ok("sim ran", res && res !== "TIMEOUT" && !out.simError, out.simError ?? res);
const pup0 = created.find((c) => c.flag); const pup = pup0 ? { ...pup0, ...(pupW.at(-1) ?? {}) } : null; out.pupW = pupW;
ok("Marionette token summoned", !!pup, created);
ok("level = max(10, half the Tailor's level)", pup && Number(pup.level) === Math.max(10, Math.floor(lvl / 2)), { pup, lvl });
ok("HP = 8 × IP + level (IP from the prompt default = min(6, IP) = 6)", pup && Number(pup.maxHp) === 8 * 6 + lvl, { pup, lvl });
ok("IP spent (6 IP)", out.lines.some((l) => /dm_pay" debited 6 ip/.test(l)), ipW);
ok("a vulnerability was set", !!vu && /=VU$/.test(vu), vu);
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
out.summary = `${Object.values(out.steps).filter((s) => s.pass).length}/${Object.keys(out.steps).length}`;
return out;
