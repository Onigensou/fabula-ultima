// Battle rituals (2026-12-14): Begin / Channel / Complete Ritual Objectives + Fast Rituals, through the real FSM. Runner only.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-hfa --port 30342 \
//     --code feat/battle-rituals --fast --eval <this file> --dump out.json
// globalThis.__BR = { only: ["full", …], logN } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = "/modules/fabula-ultima-companion/scripts/battle-director/";
const O = Object.assign({ only: null, pace: "fast", logN: 60 }, globalThis.__BR ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
for (let i = 0; i < 160 && !game.items.find((i) => i.flags?.[NS]?.coreAction === "objective:ritual_complete"); i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, gates: {}, scenarios: {} };

// ── Migration + idempotency ──
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-14-battle-rituals.js");
out.migration.items = game.items.filter((i) => /^objective:ritual/.test(i.flags?.[NS]?.coreAction ?? "")).map((i) => i.name);
out.migration.second = (await M.migrate(game)).summary;
out.migration.count = game.items.filter((i) => /^objective:ritual/.test(i.flags?.[NS]?.coreAction ?? "")).length;

// ── Gates (formula identifiers, no battle) ──
const F = await import(BD + "skill-formulas.js");
const BR = await import(BD + "battle-ritual.js");
const RM = await import("/modules/fabula-ultima-companion/scripts/ritual-system/ritual-materials.js");
const val = (a, id) => F.evaluateFormula(id, F.buildSkillResolver({ actor: a }), NaN);
const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner);
for (const n of ["Keren", "Zarg", "Hina", "Elementalist"]) {
  const a = pc(n); if (!a) continue;
  out.gates[n] = { disciplines: val(a, "RITUAL_DISCIPLINE_COUNT"), inProgress: val(a, "RITUAL_IN_PROGRESS"), ready: val(a, "RITUAL_READY"),
    medium: BR.ritualSections(a, "medium"), extreme: BR.ritualSections(a, "extreme"), minor: BR.ritualSections(a, "minor") };
}

// ── Scenario runner ──
const D10 = ["dex", "ins", "mig", "wlp"].flatMap((k) => [[`system.props.${k}_base`, 10], [`system.props.${k}_current`, 10]]);
async function give(a, item) { const d = item.toObject(); delete d._id; foundry.utils.setProperty(d, `flags.${NS}.brTest`, true); return (await a.createEmbeddedDocuments("Item", [d]))[0]; }
async function strip(a) { const ids = a.items.filter((i) => i.getFlag(NS, "brTest")).map((i) => i.id); if (ids.length) await a.deleteEmbeddedDocuments("Item", ids); await a.unsetFlag(NS, "battleRitual"); }

async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who); const res = { err: null };
  const dice0 = Object.fromEntries(D10.map(([k]) => [k, foundry.utils.getProperty(a, k)]));
  const isMe = (x) => new RegExp(`^${o.who} \\[SIM\\]$`).test(x?.name ?? "");
  const hooks = [];
  try {
    await strip(a);
    await a.update(Object.fromEntries(D10));
    for (const n of o.skills ?? []) await give(a, game.items.find((i) => i.name === n && i.type === "equippableItem"));
    for (const [n, props] of Object.entries(o.skillProps ?? {})) await a.items.find((i) => i.name === n && i.getFlag(NS, "brTest"))?.update(props);
    const mat = o.material ? a.items.find((i) => i.name === o.material) : null;
    res.mat0 = mat ? RM.quantityOf(mat) : null;

    res.discMenu = BR.buildRitualMenuOptions("ritual_discipline", { effect_label: "rb_disc" }, { reactorActor: a }).options.map((x) => `${x.label} [${x.description}]`);
    const SM = sim.mode;
    const oRec = SM.recordDeclaration.bind(SM); let n = 0; res.decl = [];
    // Dice per declaration of THIS caster only (foes keep their own).
    SM.recordDeclaration = (k, s) => {
      if (String(k).includes(":scripted") && String(s).startsWith("scripted:ritual_")) {
        const x = o.dice[Math.min(n, o.dice.length - 1)]; n++; SM.armDice(x[0], x[1], x[2], x[3]); res.decl.push(String(s));
      }
      return oRec(k, s);
    };
    const picks = [...(o.picks ?? [])]; const oTake = SM.takePickHint.bind(SM); res.pickLog = [];
    SM.takePickHint = () => { const p = picks.shift(); res.pickLog.push(p ?? "-"); return p ? { label: p } : oTake(); };
    const L = []; const oNote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (/ritual|Objective|scripted/i.test(t) || /ritual|scripted/.test(k)) L.push((k + ": " + t).slice(0, 220)); return oNote(k, t, ...z); };
    const lg = globalThis.__bdLog, push = lg?.push?.bind(lg);
    if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/battle_ritual|Ritual|clock_advance|open_action_menu.*r[bcx]_|pre_activate|Objective/i.test(t) && !/Snapshot computed|watcher/.test(t)) L.push(t.slice(0, 220)); } return push(...x); };
    res.clocks = []; res.cards = []; res.mp = [];
    hooks.push(["fu-clock-created", Hooks.on("fu-clock-created", ({ clock }) => res.clocks.push(`created ${clock.name} 0/${clock.sections} tags=${clock.tags.join(",")} check=${clock.check?.attrA}+${clock.check?.attrB}`))]);
    hooks.push(["fu-clock-changed", Hooks.on("fu-clock-changed", ({ clock }) => {
      res.clocks.push(`${clock.value}/${clock.sections} ${clock.state}`);
      if (o.drainAtFull && clock.value >= clock.sections) for (const t of canvas.scene.tokens) if (isMe(t.actor)) t.actor.update({ "system.props.current_mp": o.drainAtFull });
      if (o.weakAtFull && clock.value >= clock.sections) for (const t of canvas.scene.tokens) if (isMe(t.actor)) t.actor.update({ "system.props.ins_current": 6, "system.props.wlp_current": 6, "system.props.ins_base": 6, "system.props.wlp_base": 6 });
    })]);
    res.chimPick = [];
    hooks.push(["updateItem", Hooks.on("updateItem", (it, d) => { const v = foundry.utils.getProperty(d, "system.props.rolled_atr1"); if (v != null && it.name === "Ritual Chimerism" && isMe(it.parent)) res.chimPick.push(`${v}+${foundry.utils.getProperty(d, "system.props.rolled_atr2")}`); })]);
    hooks.push(["createChatMessage", Hooks.on("createChatMessage", (m) => { const c = String(m.content ?? ""); if (/oni-ritual-card/.test(c)) res.cards.push(c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)); })]);
    hooks.push(["updateActor", Hooks.on("updateActor", (act, d) => { const v = foundry.utils.getProperty(d, "system.props.current_mp"); if (v != null && isMe(act)) res.mp.push(Number(v)); })]);

    let r = null;
    try {
      r = await sim.run({ enemies: [{ uuid: game.actors.getName("Test Target Enemy").uuid, quantity: 1 }], party: [a.uuid], pace: O.pace,
        maxRounds: o.rounds ?? 3, expectedRounds: o.rounds ?? 3, guests: false,
        scripts: (o.steps ?? ["ritual_begin", "ritual_channel", "ritual_complete"]).map((id) => ({ caster: a.uuid, skill: id, objective: id, once: true })) });
    } catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    SM.recordDeclaration = oRec; SM.takePickHint = oTake; SM.note = oNote; if (lg) lg.push = push;
    res.outcome = r?.outcome ?? null; res.log = L.slice(0, O.logN);
    res.mat1 = mat ? (a.items.get(mat.id) ? RM.quantityOf(a.items.get(mat.id)) : 0) : null;
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  for (const [h, id] of hooks) Hooks.off(h, id);
  try { await strip(a); await a.update(dice0); } catch (e) { res.restoreErr = String(e); }
  out.scenarios[label] = res;
}

// 17 vs DL 10 → margin 7 → 3 sections, no crit (not doubles).
const GOOD = [9, 10, 8, 10], BAD = [2, 10, 1, 10];
await run("full", { who: "Keren", picks: ["(free action)", "Ritualism", "Medium", "Individual"], dice: [GOOD, GOOD, GOOD] });
await run("fast", { who: "Keren", skills: ["Fast Ritual"], picks: ["(free action)", "Ritualism", "Medium", "Individual"], dice: [GOOD, GOOD, GOOD] });
await run("fail", { who: "Keren", skills: ["Fast Ritual"], picks: ["(free action)", "Ritualism", "Extreme", "Individual"], dice: [GOOD, GOOD, BAD], weakAtFull: true, mp: 999 });
const mat = pc("Keren").items.find((i) => RM.isMaterial(i) && i.name !== "(Empty)");
out.static = { kerenMaterial: mat ? `${mat.name} (${RM.rarityOf(mat)}) x${RM.quantityOf(mat)}` : null };
if (mat) await run("material", { who: "Keren", material: mat.name, picks: ["(free action)", "Ritualism", "Medium", "Individual", "-", mat.name], dice: [GOOD, GOOD, GOOD] });
await run("broke", { who: "Keren", picks: ["(free action)", "Ritualism", "Major", "Individual"], dice: [GOOD, GOOD, GOOD], drainAtFull: 5, rounds: 3 });
// Roll pairs (user 12-14): Arcanism pushes WLP + WLP; Chimerism follows Ritual Chimerism's pick (asked once, then kept).
const RP = ["(free action)"];
await run("arcanism", { who: "Keren", skills: ["Ritual Arcanism"], picks: [...RP, "Arcanism", "Medium", "Individual"], dice: [GOOD, GOOD, GOOD] });
await run("chim-first", { who: "Keren", skills: ["Ritual Chimerism"], skillProps: { "Ritual Chimerism": { "system.props.rolled_atr1": "-", "system.props.rolled_atr2": "-" } },
  picks: [...RP, "Chimerism (MIG + WLP)", "Medium", "Individual"], dice: [GOOD, GOOD, GOOD] });
await run("chim-kept", { who: "Keren", skills: ["Ritual Chimerism"], skillProps: { "Ritual Chimerism": { "system.props.rolled_atr1": "MIG", "system.props.rolled_atr2": "WLP" } },
  picks: [...RP, "Chimerism", "Medium", "Individual"], dice: [GOOD, GOOD, GOOD] });
return out;
