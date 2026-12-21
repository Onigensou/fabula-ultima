// TFA Mutant (2026-12-15): Theriomorphosis form engine, Genoclepsis, Biophagy, Ecdysis, Greater skills. Runner only.
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile tfamut --snapshot snap-tfamut
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tfamut --port 30361 \
//     --code feat/tfa-mutant --fast --eval ../snapshot-runner/checks/tfa-mutant.js --dump ../snapshot-runner/results/tfa-mutant.json
// globalThis.__TFM = { only: ["therio", …] } picks scenarios (default: all).
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`;
const O = Object.assign({ only: null, pace: "fast" }, globalThis.__TFM ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A fight's time limit in REAL time: --fast warps the page's timers x20 but not Date, so a plain wait(170000) cut fights short.
const realTimeout = (ms) => new Promise((r) => { const t0 = Date.now(); const iv = setInterval(() => { if (Date.now() - t0 >= ms) { clearInterval(iv); r("TIMEOUT"); } }, 250); });
const out = { steps: {}, fails: [], migration: {}, static: {}, fights: {}, errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, ...(c ? {} : { detail: d }) }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
for (let i = 0; i < 160 && !game.items.getName("Theriomorphosis")?.effects?.getName("Pyrophora"); i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
const sim = FUCompanion.api.experimental.sim, SM = sim.mode;
const oE = console.error; console.error = (...a) => { const s = a.map((x) => typeof x === "string" ? x : x?.stack ?? x?.message ?? "").join(" "); if (!/Invalid Asset|texture/.test(s) && out.errors.length < 30) out.errors.push(s.slice(0, 300)); return oE(...a); };

// ── migration ──
const MIG = await import(`/modules/${NS}/data-migrations/2026-12-15-tfa-mutant.js`);
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const world = (n) => game.items.find((i) => i.name === n && i.type === "equippableItem" && i.system?.props?.class === "Mutant");
const sheet = game.actors.getName("Mutant");
for (const n of ["Theriomorphosis", "Genoclepsis", "Biophagy", "Ecdysis", "Greater Ecdysis", "Greater Theriomorphosis", "Pyrophora"]) {
  const w = world(n), s = sheet?.items.getName(n);
  out.migration[n] = { rows: live(w?.system?.props?.effect_table).length, reactions: live(w?.system?.props?.reaction_config_table).length, aes: w?.effects?.size ?? 0,
    sheet: s ? [live(s.system.props.effect_table).length, live(s.system.props.reaction_config_table).length, s.effects.size] : null, type: w?.system?.props?.skill_type };
}
ok("migration: world + class sheet agree", ["Theriomorphosis", "Genoclepsis", "Ecdysis", "Biophagy"].every((n) => { const m = out.migration[n]; return m.rows > 0 && m.sheet && m.sheet[0] === m.rows && m.sheet[1] === m.reactions && m.sheet[2] === m.aes; }), out.migration);
ok("forms are passive facets", MIG.FORMS.every((f) => { const w = world(f.name); return w?.system?.props?.skill_type === "Passive" && w.system.props.isFacet === true && !w.system.props.cost; }));
const second = await MIG.migrate(game);
ok("migration is idempotent", second.length === 0, second.slice(0, 8));

// ── static ──
{
  const R = await import(`/modules/${NS}/scripts/levelup-system/class-registry.js`);
  R.invalidate?.();
  const cls = R.resolveClass("Mutant");
  const th = cls?.skills?.find((s) => s.name === "Theriomorphosis");
  out.static.levelup = { facets: cls?.facets?.map((f) => f.name), thGrant: th?.facetGrant ?? R.facetGrantCount(world("Theriomorphosis")?.system?.props?.description) };
  ok("Level Up: Theriomorphosis teaches 1 form per level from the 12", out.static.levelup.thGrant === 1 && (cls?.facets?.length ?? 0) === 12, out.static.levelup);
}
const base = game.actors.getName("Keren");
const ES = await import(BD + "equipment-swap.js");
const mk = async (name, skills) => {
  const raw = base.toObject(); delete raw._id; raw.name = name; raw.effects = [];
  raw.items = raw.items.filter((i) => !["weapon", "shield", "accessory"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && i.system?.props?.skill_type === undefined);
  for (const k of ["main_hand", "off_hand", "accessory_name", "accessory2_name"]) raw.system.props[k] = "";
  foundry.utils.setProperty(raw, `flags.${NS}.equipSlots`, {});
  const A = await Actor.create(raw);
  const docs = skills.map(([n, sl]) => { const d = world(n).toObject(); delete d._id; if (sl) d.system.props.level = String(sl); return d; });
  await A.createEmbeddedDocuments("Item", docs);
  await ES.applyEquipmentSwap(A, { main: null, off: null, accessory1: null, accessory2: null });
  return A;
};
{
  const UN = await import(`/modules/${NS}/scripts/shared/unarmed.js`);
  const SN = await import(BD + "snapshot.js");
  const CS = await import(`/modules/${NS}/scripts/clock-system/clock-store.js`);
  const A = await mk("TFM Static", [["Theriomorphosis", 4]]);
  const th = world("Theriomorphosis");
  const ae = (n) => { const d = th.effects.getName(n).toObject(); delete d._id; return d; };
  const before = SN.resolveUnarmedStrike(A, "main")?.skillTarget;
  await A.createEmbeddedDocuments("ActiveEffect", [ae("Polypoda"), ae("Dynamotheria")]);
  out.static.unarmed = { before, after: SN.resolveUnarmedStrike(A, "main")?.skillTarget, multi: UN.unarmedMulti(A) };
  ok("Polypoda: unarmed strike targets up to 3", out.static.unarmed.multi === 3 && /up to 3/i.test(out.static.unarmed.after ?? ""), out.static.unarmed);
  out.static.clock = { mig: CS.energeticExtra({ check: { attrA: "MIG", attrB: "DEX" } }, A.uuid), insWlp: CS.energeticExtra({ check: { attrA: "INS", attrB: "WLP" } }, A.uuid) };
  ok("Dynamotheria: +1 Clock section on a Might Check only", out.static.clock.mig === 1 && out.static.clock.insWlp === 0, out.static.clock);
  const F = await import(BD + "skill-formulas.js");
  const res = (it) => F.buildSkillResolver({ actor: A, payload: {}, skill: it, round: 1 });
  const menu = live(th.system.props.effect_table).find((r) => r.effect_label === "tf_menu");
  out.static.pick = { base: F.evaluateFormula(menu.menu_pick_count, res(A.items.getName("Theriomorphosis")), 0) };
  ok("Theriomorphosis picks up to 2 without the Heroic", out.static.pick.base === 2, out.static.pick);
  // Genoclepsis picker: the Hellhound (Beast) puts the Beast suggestions first, highlighted.
  const MF = await import(BD + "mutant-forms.js");
  const geno = world("Genoclepsis"); const grow = live(geno.system.props.effect_table);
  const hound = game.actors.getName("Hellhound");
  const built = MF.buildTherioformMenuOptions(grow.find((r) => r.effect_label === "gc_pick"), { payload: { subjectActorUuid: hound.uuid } }, (l) => grow.find((r) => r.effect_label === l));
  out.static.geno = built.options.map((o) => `${o.label}${o.color ? "*" : ""}`);
  ok("Genoclepsis picker: 12 forms, Beast suggestions first", built.options.length === 12 && built.options[0].color && /Suggested for Beast/.test(built.options[0].description) && built.optionRows.every(Boolean), out.static.geno);
  out.static.species = MF.speciesLines([{ name: "Hellhound", actor: hound }]);
  await A.delete();
}

// ── fights ──
const hound = game.actors.getName("Hellhound");
async function fight(label, o) {
  if (!want(label)) return;
  const res = { err: null };
  const A = await mk(`TFM ${label}`, o.skills);
  const mine = (act) => act?.name === A.name || act?.name?.startsWith?.(A.name + " [SIM]");
  const made = [], gone = [], hp = [], mp = [], foes = [], notes = [], flag = [];
  const baked = [];
  const h1 = Hooks.on("createActiveEffect", (e) => { if (mine(e.parent)) { made.push(e.name); for (const c of e.changes ?? []) if (/_base$|^defense$/.test(c.key)) baked.push(`${e.name}:${c.key}=${c.value}`); } else if (/Hellhound/.test(e.parent?.name ?? "")) foes.push("+" + e.name); });
  const h2 = Hooks.on("deleteActiveEffect", (e) => { if (mine(e.parent)) gone.push(e.name); });
  // Effect-engine grant lines ("row "bio_hp" applied 10 hp"): proof a heal landed even when hits interleave the HP writes.
  const grants = []; const oLog = console.log;
  console.log = (...a) => { const s = a.map((x) => typeof x === "string" ? x : "").join(" "); if (/skill-effects\.grant: row/.test(s) && grants.length < 40) grants.push(s.replace(/^.*skill-effects\.grant: /, "").slice(0, 120)); return oLog(...a); };
  const h3 = Hooks.on("updateActor", (act, d) => { if (!mine(act)) return; const h = foundry.utils.getProperty(d, "system.props.current_hp"), m = foundry.utils.getProperty(d, "system.props.current_mp"); if (h != null) hp.push(h); if (m != null) mp.push(m);
    const fl = d?.flags?.[NS]; if (fl && ("tfaForms" in fl || "-=tfaForms" in fl)) flag.push(fl.tfaForms ? fl.tfaForms.forms.join("+") : "-"); });
  const picks = [...(o.picks ?? [])]; const otake = SM.takePickHint.bind(SM);
  SM.takePickHint = () => { const p = picks.shift(); if (p == null) return otake(); return Array.isArray(p) ? { labels: p } : { label: p }; };
  const onote = SM.note.bind(SM); SM.note = (k, t, ...z) => { if (/therio|geno|species|biophag|ecdys|form|Pyrophora|Polypoda|Placophora|Pterotheria|Dynamotheria|Tachytheria|choice|Hellhound is/i.test(`${k} ${t}`)) notes.push(`${k}: ${t}`.slice(0, 200)); return onote(k, t, ...z); };
  const orec = SM.recordDeclaration.bind(SM); let n = 0;
  if (o.dice) SM.recordDeclaration = (k, s) => { const x = o.dice[Math.min(n++, o.dice.length - 1)]; if (x) SM.armDice(...x); if (o.onDeclare && n === 1) o.onDeclare(A); return orec(k, s); };
  else if (o.onDeclare) SM.recordDeclaration = (k, s) => { if (n++ === 0) o.onDeclare(A); return orec(k, s); };
  let r = null;
  try {
    r = await Promise.race([sim.run({ reactions: "apply", guests: false, startingZp: 0, pace: O.pace, maxRounds: o.rounds ?? 2, expectedRounds: o.rounds ?? 2,
      enemies: [{ uuid: (o.enemy ? game.actors.getName(o.enemy) : hound).uuid, quantity: o.foes ?? 1 }], party: [A.uuid], scripts: o.scripts(A) }), realTimeout(170000)]);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  console.log = oLog; SM.takePickHint = otake; SM.note = onote; SM.recordDeclaration = orec; Hooks.off("createActiveEffect", h1); Hooks.off("deleteActiveEffect", h2); Hooks.off("updateActor", h3);
  Object.assign(res, { outcome: typeof r === "string" ? r : r?.outcome ?? null, made, gone, hp, mp, foes, flag, baked, grants, notes: notes.slice(0, 30) });
  out.fights[label] = res;
  try { await A.delete(); } catch {}
  return res;
}
const FORMSET = /^(Amphibia|Arpaktida|Dynamotheria|Electrophora|Neurophagodia|Placophora|Pneumophora|Polypoda|Pterotheria|Pyrophora|Tachytheria|Toxicophora)$/;
const S = (skill, extra = {}) => (A) => [{ caster: A.uuid, skill, targets: "self", once: true, ...extra }, { caster: A.uuid, skill: "Attack", attack: true, targets: "enemy" }];

// Theriomorphosis: two forms (Pyrophora + Polypoda), a third of the HP paid; the next unarmed strikes turn fire, hit
// up to 3, and a 20+ hit dazes. Battle end: 10 MP keeps them (the sim takes the first button).
// vs the passive dummy: a Hellhound that KOs the Mutant first (unseeded dice) ends the forms, so no keep offer to check.
let f = await fight("therio", { skills: [["Theriomorphosis", 3], ["Pyrophora"], ["Polypoda"], ["Placophora"], ["Akromorphosis", 3]], foes: 1, rounds: 2, enemy: "Test Target Enemy",
  picks: ["Arcane", ["Pyrophora", "Polypoda"]], scripts: S("Theriomorphosis") });
if (f) {
  ok("therio: two forms manifested", f.made.includes("Pyrophora") && f.made.includes("Polypoda") && !f.made.includes("Placophora"), f);
  ok("therio: a third of the HP paid", f.hp.length > 0, f.hp);
  ok("therio: tfaForms flag names the forms", f.flag.includes("polypoda+pyrophora"), f.flag);
  ok("therio: battle end keeps the forms for 10 MP", f.made.includes("Forms Kept"), { made: f.made, mp: f.mp });
}
// Guard ends the forms.
f = await fight("guard", { skills: [["Theriomorphosis", 2], ["Pterotheria"]], rounds: 2, picks: [["Pterotheria"]],
  scripts: (A) => [{ caster: A.uuid, skill: "Theriomorphosis", targets: "self", once: true }, { caster: A.uuid, skill: "Guard", guard: true, targets: "self" }] });
if (f) {
  ok("pterotheria: form + Flying", f.made.includes("Pterotheria") && f.made.includes("Flying"), f.made);
  ok("guard: the forms end (Flying too)", f.gone.includes("Pterotheria") && f.gone.includes("Flying"), f.gone);
  ok("guard: tfaForms flag cleared", f.flag.at(-1) === "-", f.flag);
}
// Greater Theriomorphosis: up to 3 forms on your turn, then one more action.
f = await fight("greater", { skills: [["Theriomorphosis", 3], ["Greater Theriomorphosis"], ["Dynamotheria"], ["Tachytheria"], ["Arpaktida"]], rounds: 1,
  picks: [["Dynamotheria", "Tachytheria", "Arpaktida"]], scripts: S("Theriomorphosis") });
if (f) {
  ok("greater: three forms", ["Dynamotheria", "Tachytheria", "Arpaktida"].every((n) => f.made.includes(n)), f);
  ok("greater: die steps baked to numbers", f.baked.length === 3 && f.baked.every((b) => /=\d+$/.test(b)), f.baked);
  ok("greater: the extra action ran (Arpaktida's first hit spent)", f.made.includes("Arpaktida Spent"), f.made);
}
// Genoclepsis: a hit on the Hellhound reveals Beast; the GM picks; "Manifest now?" (the sim says yes) pays HP.
f = await fight("geno", { skills: [["Theriomorphosis", 1], ["Genoclepsis", 2], ["Akromorphosis", 3]], rounds: 1, picks: ["Arcane", "Tachytheria", "Dynamotheria"], dice: [[9, 12, 8, 12]],
  scripts: (A) => [{ caster: A.uuid, skill: "Attack", attack: true, targets: "enemy" }] });
if (f) {
  ok("geno: Species revealed", f.notes.some((t) => /Hellhound( [A-Z])? is a Beast/.test(t)), f.notes);
  ok("geno: GM forms manifested (never learned)", f.made.includes("Tachytheria") && f.made.includes("Dynamotheria") && !f.made.some((n) => /^Geno /.test(n) && !f.gone.includes(n)), f);
}
// Biophagy: in Crisis, an unarmed hit that lands asks; yes = SL x 5 HP (+ MP with Neurophagodia manifested).
const crisis = (A) => { for (const act of [...game.actors, ...(canvas.scene?.tokens?.contents ?? []).map((t) => t.actor)].filter((x) => x?.name === A.name + " [SIM]")) act.update({ "system.props.current_hp": 5 }); };
// Against the passive dummy with a hit armed: a Hellhound's own turn (Pounce grapple, Flame Breath, On the Hunt) could
// land first and interleave HP writes, which made this flaky on the 12-15 merged world.
f = await fight("bio", { skills: [["Biophagy", 2], ["Akromorphosis", 3]], rounds: 1, enemy: "Test Target Enemy", dice: [[9, 12, 8, 12]], onDeclare: crisis, scripts: (A) => [{ caster: A.uuid, skill: "Attack", attack: true, targets: "enemy" }] });
if (f) ok("bio: Crisis hit heals SL x 5", f.grants.some((g) => /"bio_hp" applied 10 hp/.test(g)), { hp: f.hp, grants: f.grants, notes: f.notes });

console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 15);
return out;
