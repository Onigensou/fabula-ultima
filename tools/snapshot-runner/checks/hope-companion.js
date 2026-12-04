// Hope + Heroic Companion (2026-12-03): the migration, Hope reviving a fallen ally, Heroic Companion on King Gorger.
//   node run.mjs --snapshot <snap> --port <n> --code <sha> --fast --eval <this file> --dump out.json
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental.sim; if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 160 && game.items.getName("Hope")?.system?.props?.on_activate_effect_ref !== "hope_use"; i++) await wait(250);
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-03-hope-companion.js");
const out = { migration: {}, scenarios: {} };
for (const n of ["Hope", "Comet", "Volcano", "Heroic Companion"]) out.migration[n] = [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)].filter((i) => i.name === n)
  .map((i) => `${i.parent?.name ?? "world"}:${i.system.props.skill_type}/${i.system.props.action_command ?? ""}/${(i.effects?.contents ?? []).filter((e) => /^Heroic Companion: /.test(e.name)).map((e) => e.disabled ? 0 : 1).join("")}`);
out.migration.second = (await M.migrate(game)).slice(0, 5);
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner && String(a.system?.props?.main_hand ?? "").trim());
async function give(a, item, extra = {}) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.hcTest`, true); foundry.utils.mergeObject(d, extra); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
async function strip(a) { const old = a.items.filter((i) => i.getFlag(NS, "hcTest")).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); }
async function run(label, o) {
  const res = { err: null }; const party = o.party.map(pc);
  try {
    if (o.before) await o.before(party, res);
    globalThis.__HC_ON = false; const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg);
    if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e); if (/Hope|hope_|KO|defeat/i.test(t)) globalThis.__HC_ON = true; if ((o.logAfter && globalThis.__HC_ON && !/Suppressed|watcher|pushToHistory|banner|PassiveCard|Moondew|bake/.test(t)) || /hope_|hc_|Heroic Companion|revive|set_resource|IS_MY_COMPANION|KO|Hope|threw|persistent/i.test(t)) L.push(t.slice(0, 200)); } return push(...x); };
    const made = []; const hk = Hooks.on("createActiveEffect", (e) => { if (/Heroic Companion/.test(e.name)) setTimeout(() => made.push(`${e.parent?.name}: ${e.name} ${JSON.stringify(e.changes.map((c) => c.key + "=" + c.value))} → max_hp ${e.parent?.system?.props?.max_hp} mig ${e.parent?.system?.props?.mig_base}/${e.parent?.system?.props?.mig_current}`), 400); });
    const nums = []; const hk2 = Hooks.on("fuDamageNumberEmitted", (d) => nums.push(`${d?.kind ?? ""}:${d?.amount ?? d?.value ?? ""}`));
    let r = null;
    try { r = await sim.run({ enemies: o.enemies ?? [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: 1 }], party: party.map((a) => a.uuid), pace: "fast", maxRounds: o.rounds ?? 1, expectedRounds: o.rounds ?? 1, guests: false, forceReactions: [],
      scripts: o.scripts ? o.scripts(party) : [] }); } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    await wait(600); Hooks.off("createActiveEffect", hk); Hooks.off("fuDamageNumberEmitted", hk2); if (lg) lg.push = push;
    res.simOk = !!r; res.made = made; res.nums = nums; res.log = L.slice(0, 600); globalThis.__HC_ON = false;
    if (o.after) await o.after(party, res);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  out.scenarios[label] = res;
}
// Heroic Companion: Blanche (King Gorger's owner) learns it, picks Might
await run("companion", { party: ["Blanche"],
  before: async ([b], res) => { await strip(b); const it = await give(b, game.items.find((i) => i.name === "Heroic Companion" && i.type === "equippableItem"));
    const mk = it.effects.find((e) => e.name === "Heroic Companion: Might"); if (mk) await mk.update({ disabled: false });
    const kg = game.actors.getName("King Gorger"); res.kgBefore = [kg?.system?.props?.max_hp, kg?.system?.props?.mig_base]; res.flag = b.flags?.[NS]?.heroic_companion_mig ?? null; },
  after: async ([b]) => strip(b) });
// Without the Heroic: nothing changes on King Gorger
await run("companion-none", { party: ["Blanche"], before: async ([b]) => strip(b) });
// Hope: Hina revives Blanche (down at 0 HP)
await run("hope", { party: ["Hina", "Blanche"],
  before: async ([h, b], res) => { await strip(h); if (!h.items.getName("Hope")) await give(h, game.items.find((i) => i.name === "Hope" && i.type === "equippableItem"));
    await h.update({ "system.props.current_mp": h.system.props.max_mp });
    // a frail Blanche (max HP 5, the clone starts full) so the Orcs drop her in round 1
    await b.createEmbeddedDocuments("ActiveEffect", [{ name: "hcTest frail", changes: [{ key: "max_hp", mode: 5, value: "5", priority: 99 }], transfer: false, disabled: false }]); res.blancheMax = b.system.props.max_hp; },
  enemies: [{ uuid: game.actors.getName("Dire Orc").uuid, quantity: 3 }], rounds: 3,
  logAfter: true, scripts: ([h, b]) => {
    // Hope aims at Blanche's battle clone (a KO ally is not a "living" name match, so the token uuid is set once it spawns)
    const hope = { caster: h.uuid, skill: "Hope", attack: false, targets: [], once: false };
    globalThis.__HC_HOOK = Hooks.on("createToken", (td) => { if (!/^Blanche/.test(td.name ?? td.actor?.name ?? "")) return;
      const d = sim.mode.scriptFor({ name: "Hina" }); if (d) d.targets = [td.uuid]; globalThis.__HC_SET = !!d;
      setTimeout(() => td.actor?.update({ "system.props.current_hp": 0 }).then(() => { globalThis.__HC_KO = td.actor?.system?.props?.current_hp; }), 300); });
    const orc = game.actors.getName("Dire Orc").uuid;
    return [hope]; },
  after: async ([h, b], res) => { res.hookSet = globalThis.__HC_SET ?? null; res.koSet = globalThis.__HC_KO ?? null; Hooks.off("createToken", globalThis.__HC_HOOK); const f = b.effects.filter((e) => e.name === "hcTest frail").map((e) => e.id); if (f.length) await b.deleteEmbeddedDocuments("ActiveEffect", f); await strip(h); } });
return out;
