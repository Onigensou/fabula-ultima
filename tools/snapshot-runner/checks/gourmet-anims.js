// Gourmet animations — every take through the REAL battle FSM: which move-engine take played, its variant, and the
// Strike split (Cooking's half + the free attack's half). Runner only, canvas ON (the animation must render).
//   FVTT_HEADLESS=true node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30321 --code <ref> --eval <this> --dump <out>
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
out.anMig = []; await (await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-anims.js`)).migrate(game, (l) => out.anMig.push(l));
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche"), ally = game.actors.getName("Zarg"), dummy = game.actors.getName("Test Target Enemy");
const master = game.items.get("0Vih9E0FXoykGEf7");
if (!cook.items.getName("Cooking")) { const d = master.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); await wait(800); }
// Knife and Fork, for the third fight
const knife = game.items.get("Ou5w7XHSNGb02T9y");
if (knife && !cook.items.getName("Knife and Fork")) { const d = knife.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); }
for (const n of ["Made with Love", "All You Can Eat", "Specialty of the House"]) { const w = game.items.find((i) => i.name === n && !i.parent); if (w && !cook.items.getName(n)) { const d = w.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); } else if (!w) out.lines.push("no world item " + n); }
await cook.update({ "system.props.current_mp": 99, "system.props.current_ip": 20 });
const cookItem = cook.items.getName("Cooking"); out.cookingProps = { timing: cookItem.system.props.animation_damage_timing_options, script: String(cookItem.system.props.animation_script || "").length, rows: Object.values(cookItem.system.props.effect_table || {}).map((r) => r.effect_label + (r.free_anim_ref ? "[" + r.free_anim_ref + "]" : "")).join(",") };
const base = { ...G.rules.emptyState(), started: true, pantry: { bitter: 3, salty: 3, sour: 3, sweet: 6, umami: 3, pick: 0 },
  book: { "bitter+sweet": { roll: 3, pick: "" }, "sour+sweet": { roll: 6, pick: "fire" }, "salty+umami": { roll: 7, pick: "" }, "bitter+salty": { roll: 4, pick: "" }, "sour+umami": { roll: 3, pick: "" },
    "salty+sweet": { roll: 4, pick: "" }, "bitter+sour": { roll: 3, pick: "" }, "bitter+umami": { roll: 4, pick: "" }, "sweet+umami": { roll: 3, pick: "" } },
  house: { tastes: ["bitter", "salty", "sweet"], effects: ["sheal", "scure1", "sseason"], type: "light" } };
const setState = async () => { await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(base) }); await wait(150); };
const P = (o) => ({ mode: "serve", counter: ["bitter", "sweet"], season: null, order: [], off: {}, spec: false, specOn: {}, extra: 0, knife: false, learned: [], pickTo: [], name: "Test Dish", icon: "", dishId: null, ...o });

const fight = async (label, plan, script) => {
  await setState();
  globalThis.__FU_GOURMET_TEST_PLAN = plan;
  const aes = [], hp = [], flagW = [];
  const h1 = Hooks.on("createActiveEffect", (e) => aes.push(`+${e.parent?.name}: ${e.name}`));
  const h2 = Hooks.on("updateActor", (a, c) => { const p = c.system?.props; if (p && (p.current_hp !== undefined || p.current_mp !== undefined || p.current_ip !== undefined)) hp.push(`${a.name} hp=${p.current_hp ?? "-"} mp=${p.current_mp ?? "-"} ip=${p.current_ip ?? "-"}`); if (foundry.utils.hasProperty(c, `flags.${NS}.gourmet`)) flagW.push(`${a.name} ${JSON.stringify(c.flags[NS].gourmet.pantry)}`); });
  const from = out.lines.length; let res = null, err = null; globalThis.__MOVE_RUNS = [];
  try {
    res = await Promise.race([FUCompanion.api.experimental.sim.run({
      enemies: [{ uuid: dummy.uuid, quantity: 1 }], party: [cook.uuid, ally.uuid], maxRounds: 1, reactions: "apply", guests: false, startingZp: 0, pace: "fast",
      scripts: [script],
    }), wait(150000).then(() => "TIMEOUT")]);
  } catch (e) { err = String(e?.stack ?? e).slice(0, 800); }
  Hooks.off("createActiveEffect", h1); Hooks.off("updateActor", h2);
  globalThis.__FU_GOURMET_TEST_PLAN = null;
  const runs = (globalThis.__MOVE_RUNS || []).map((r) => { let v = null; try { v = JSON.parse(r.variant || "null"); } catch {} return { key: r.key, take: v?.k ?? null, v: r.variant ? String(r.variant).slice(0, 160) : null, total: r.total, gate: r.gate, wallMs: r.wallMs ?? null, result: r.result?.kind ?? null, warn: (r.warnings || []).slice(0, 4) }; });
  out[label] = { runs, err, res: res === "TIMEOUT" ? "TIMEOUT" : { outcome: res?.outcome ?? null, rounds: res?.rounds ?? null }, aes: aes.slice(0, 40), hp: hp.slice(0, 40), flagW, lines: out.lines.slice(from).filter((l) => /ck_|Gourmet|gourmet|scripted|Cooking|pre_activate|TARGET_BACK/.test(l)).slice(0, 60) };
  return out[label];
};


const takes = (f) => f.runs.filter((r) => r.key === "gm_play").map((r) => r.take);
const f1 = await fight("serve", P({}), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true });
ok("serve: ran", !f1.err && f1.res !== "TIMEOUT", f1.err ?? f1.res);
ok("serve: the Serve take played once, fam heal", takes(f1).join() === "serve" && /\"f\":\[0\]/.test(f1.runs.find((r) => r.key === "gm_play")?.v ?? ""), f1.runs);
ok("serve: HP restored after the take", f1.hp.some((h) => /Zarg|Blanche/.test(h)), f1.hp);
const f2 = await fight("love", P({ extra: 1 }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true });
ok("love: Made with Love take", takes(f2).join() === "love", f2.runs);
const f3 = await fight("strike", P({ mode: "strike", counter: ["sour", "sweet"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true, force: "hit" });
ok("strike: cooking half then the free attack's half", takes(f3).join() === "strike_cook,strike", f3.runs);
ok("strike: the attack half saw a hit", f3.runs.filter((r) => r.key === "gm_play")[1]?.result === "hit", f3.runs);
ok("strike: Marinated (Fire) still lands", f3.aes.some((a) => /Marinated \(Fire\)/.test(a)), f3.aes);
const f4 = await fight("knife", P({ mode: "strike", knife: true, counter: ["salty", "umami"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true, force: "hit" });
ok("knife: knife_cook then knife", takes(f4).join() === "knife_cook,knife", f4.runs);
const f5 = await fight("spec", P({ spec: true, counter: ["bitter", "salty", "sweet"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true });
ok("spec: Specialty take, Light", takes(f5).join() === "spec" && /\"h\":0/.test(f5.runs.find((r) => r.key === "gm_play")?.v ?? ""), f5.runs);
const f6 = await fight("ayce", P({ counter: ["bitter", "sweet", "sour", "umami"] }), { caster: cook.uuid, skill: "Cooking", targets: "self", once: true });
ok("ayce: All You Can Eat take", takes(f6).join() === "ayce", f6.runs);
ok("no move-engine errors", !out.errors.some((e) => /move-engine|MOVE|gm_play/.test(e)), out.errors);
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.warn = oW; console.error = oE;
out.lines = out.lines.slice(0, 200); out.errors = [...new Set(out.errors)].slice(0, 25);
return out;
