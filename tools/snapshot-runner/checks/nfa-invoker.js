// NFA Invoker (2026-12-15): Strength of the Five Wellsprings + Bend Magic through the FSM. Runner only.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-nfacls --port 30361 \
//     --fast --eval ../snapshot-runner/checks/nfa-invoker.js --dump out.json
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__NFI ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, scenarios: {} };
for (let i = 0; i < 200 && !game.items.getName("Bend Magic"); i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-15-nfa-invoker.js");
const all = () => [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
for (const n of ["Strength of the Five Wellsprings", "Bend Magic", "Invocation", "Linked Invocation"]) {
  const w = game.items.find((i) => i.name === n && i.type === "equippableItem");
  out.migration[n] = { copies: all().filter((i) => i.name === n).map((i) => i.parent?.name ?? "world"), rows: live(w?.system?.props?.effect_table).length,
    reactions: live(w?.system?.props?.reaction_config_table).length, aes: (w?.effects ?? []).map((e) => e.name) };
}
out.migration.oldName = all().filter((i) => i.name === "Strength of the Five Wellspring").length;
out.migration.invTags = String(game.items.getName("Invocation")?.system?.props?.skill_tags ?? "").slice(0, 120);
out.migration.hexGate = live(game.items.getName("Invocation")?.system?.props?.effect_table).filter((r) => /_hex$/.test(r.effect_label)).map((r) => /BENDING/.test(r.condition_formula)).join("");
out.migration.second = (await M.migrate(game)).slice(0, 6);

// static: scoped tags resolve per picked option
{
  const SI = await import("/modules/fabula-ultima-companion/scripts/battle-director/skill-intent.js");
  const inv = game.items.getName("Invocation");
  out.static = { aero: SI.resolveActionTags(inv, { menuPicks: { inv_menu: ["Aero Blast"] } }), geoHex: SI.resolveActionTags(inv, { menuPicks: { inv_menu: ["Geo Hex"] } }) };
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const FOE = "Test Target Enemy";
async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  try {
    if (!a.items.getName("Strength of the Five Wellsprings") && o.give) for (const n of o.give) { const d = game.items.getName(n).toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.nfiTest`, true); await a.createEmbeddedDocuments("Item", [d]); }
    await a.update({ "system.props.current_mp": a.system.props.max_mp });
    const SM = sim.mode;
    const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM); SM.takePickHint = () => { const p = picks.shift(); (res.pickLog ??= []).push(p ?? "-"); return p ? { label: p } : otake(); };
    const made = []; const hk = Hooks.on("createActiveEffect", (e) => { if (/Wellspring|Bending/.test(e.name)) made.push((e.parent?.name ?? "?") + ": " + e.name); });
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/NFADBG|s5_|bm_|Strength of the Five|Bend Magic|threw/i.test(t)) L.push(t.slice(0, 220)); } return push(...x); };
    let r = null;
    try { r = await sim.run({ enemies: [{ uuid: game.actors.getName(FOE).uuid, quantity: 1 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace, maxRounds: 1, expectedRounds: 1, guests: false,
      forceReactions: o.force ?? [], scripts: [{ caster: a.uuid, skill: o.action, attack: false, targets: o.targets ?? "enemy", once: true }] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.takePickHint = otake; Hooks.off("createActiveEffect", hk); if (lg) lg.push = push;
    res.simOk = !!r; res.made = made; res.log = L.slice(0, 30);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "nfiTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  out.scenarios[label] = res;
}
// Air → INS on Blanche (+ the ally she picks); Geo Blast (earth) → menu pick Might
await run("air", { who: "Blanche", give: ["Strength of the Five Wellsprings"], allies: ["Hina"], action: "Invocation", picks: ["Aero Blast"], force: ["Strength of the Five Wellsprings"] });
await run("earth", { who: "Blanche", give: ["Strength of the Five Wellsprings"], allies: ["Hina"], action: "Invocation", picks: ["Geo Blast", "Might"], force: ["Strength of the Five Wellsprings"] });
return out;
