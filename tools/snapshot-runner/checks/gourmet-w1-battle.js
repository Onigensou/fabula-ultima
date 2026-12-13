// Gourmet wave 1 — Cooking through the REAL battle FSM (sim runner + scripted directive). Runner only.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30321 --code <ref> --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const KEYS = /Gourmet|gourmet|ck_|Kitchen|Marinated|Seasoned|free_action|consume_resource|Cooking|scripted|pre_activate|TARGET_BACK/;
const oL = console.log, oW = console.warn, oE = console.error;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && out.lines.length < 800) out.lines.push(l + " " + s.slice(0, 300)); if (l === "E") out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const mig = await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`);
await mig.migrate(game, () => {});
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche"), ally = game.actors.getName("Zarg"), dummy = game.actors.getName("Test Target Enemy");
const master = game.items.get("0Vih9E0FXoykGEf7");
if (!cook.items.getName("Cooking")) { const d = master.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); await wait(800); }
// Knife and Fork, for the third fight
const knife = game.items.get("Ou5w7XHSNGb02T9y");
if (knife && !cook.items.getName("Knife and Fork")) { const d = knife.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); }
const base = { ...G.rules.emptyState(), started: true, pantry: { bitter: 3, salty: 3, sour: 3, sweet: 6, umami: 3, pick: 0 },
  book: { "bitter+sweet": { roll: 3, pick: "" }, "sour+sweet": { roll: 6, pick: "fire" }, "salty+umami": { roll: 7, pick: "" } } };
const setState = async () => { await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(base) }); await wait(150); };
const P = (o) => ({ mode: "serve", counter: ["bitter", "sweet"], season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: [], name: "Test Dish", icon: "", dishId: null, ...o });

const fight = async (label, plan, script) => {
  await setState();
  globalThis.__FU_GOURMET_TEST_PLAN = plan;
  const aes = [], hp = [], flagW = [];
  const h1 = Hooks.on("createActiveEffect", (e) => aes.push(`+${e.parent?.name}: ${e.name}`));
  const h2 = Hooks.on("updateActor", (a, c) => { const p = c.system?.props; if (p && (p.current_hp !== undefined || p.current_mp !== undefined || p.current_ip !== undefined)) hp.push(`${a.name} hp=${p.current_hp ?? "-"} mp=${p.current_mp ?? "-"} ip=${p.current_ip ?? "-"}`); if (foundry.utils.hasProperty(c, `flags.${NS}.gourmet`)) flagW.push(`${a.name} ${JSON.stringify(c.flags[NS].gourmet.pantry)}`); });
  const from = out.lines.length; let res = null, err = null;
  try {
    res = await Promise.race([FUCompanion.api.experimental.sim.run({
      enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [cook.uuid, ally.uuid], maxRounds: 1, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
      scripts: [script],
    }), wait(150000).then(() => "TIMEOUT")]);
  } catch (e) { err = String(e?.stack ?? e).slice(0, 800); }
  Hooks.off("createActiveEffect", h1); Hooks.off("updateActor", h2);
  globalThis.__FU_GOURMET_TEST_PLAN = null;
  out[label] = { err, res: res === "TIMEOUT" ? "TIMEOUT" : { outcome: res?.outcome ?? null, rounds: res?.rounds ?? null }, aes: aes.slice(0, 40), hp: hp.slice(0, 40), flagW, lines: out.lines.slice(from).filter((l) => /ck_|Gourmet|gourmet|scripted|Cooking|pre_activate|TARGET_BACK/.test(l)).slice(0, 60) };
  return out[label];
};

// 1. Serve: Bitter + Sweet (Restore HP) to an ally
const f1 = await fight("serve", P({}), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true });
ok("serve: fight ran", !f1.err && f1.res !== "TIMEOUT", f1.err ?? f1.res);
ok("serve: Pantry written (bitter -1, sweet -1)", f1.flagW.some((w) => /"bitter":2/.test(w) && /"sweet":5/.test(w)), f1.flagW);
ok("serve: gourmet_pay + gourmet_serve ran", f1.lines.some((l) => /plans Test Dish/.test(l)), f1.lines);
// 2. Strike: Sour + Sweet (Marinated fire) on each enemy hit
const f2 = await fight("strike", P({ mode: "strike", counter: ["sour", "sweet"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true, force: "hit" });
ok("strike: fight ran", !f2.err && f2.res !== "TIMEOUT", f2.err ?? f2.res);
ok("strike: Marinated (Fire) on the enemy", f2.aes.some((a) => /Marinated \(Fire\)/.test(a)), f2.aes);
// 3. Knife and Fork: Salty + Umami (No Guard), the attack deals damage
const f3 = await fight("knife", P({ mode: "strike", knife: true, counter: ["salty", "umami"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true, force: "hit" });
ok("knife: fight ran", !f3.err && f3.res !== "TIMEOUT", f3.err ?? f3.res);
ok("knife: Stagger on the enemy", f3.aes.some((a) => /Stagger/.test(a)), f3.aes);
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.warn = oW; console.error = oE;
out.lines = out.lines.slice(0, 200); out.errors = [...new Set(out.errors)].slice(0, 25);
return out;
