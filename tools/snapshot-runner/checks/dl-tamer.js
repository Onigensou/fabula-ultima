// Tamer (Dark Fantasy Atlas, 2026-12-16): the migration + every Tamer skill through the FSM. Runner only.
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile tamer --snapshot snap-tamer
//   cd tools/fvtt-playwright && FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tamer \
//     --port 30378 --fast --eval ../snapshot-runner/checks/dl-tamer.js --dump tamer-out.json
// globalThis.__TM = { only: ["negotiate", ...], anim: true } (anim: play the takes instead of the noAnim seam).
// Seams: __FU_TAMER_TEST (tamer-play: pay / die / rs / vu / noAnim / unleash), __FU_TAMER_ANIM_LOG (tamer-anim playTake),
// SimMode.takePickHint wrapped with a sticky label + the first live foe (menus + target picks).
const NS = "fabula-ultima-companion";
const O = Object.assign({ only: null, pace: "fast", anim: false }, globalThis.__TM ?? {});
const want = (k) => !O.only || O.only.includes(k);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
const sim = FUCompanion.api.experimental?.sim; if (game.paused) await game.togglePause(false, true);
const out = { migration: {}, units: {}, scenarios: {} };
const M = await import("/modules/fabula-ultima-companion/data-migrations/2026-12-16-dl-tamer.js");
const { SimMode } = await import("/modules/fabula-ultima-companion/scripts/battle-director/sim/sim-mode.js");
const R = await import("/modules/fabula-ultima-companion/scripts/tamer/tamer-rules.js");
const CK = await import("/modules/fabula-ultima-companion/scripts/tamer/tamer-check.js");
const SN = await import("/modules/fabula-ultima-companion/scripts/battle-director/snapshot.js");
const live = (t) => Object.values(t ?? {}).filter((r) => r && !r.$deleted);
const MASTER = { "Negotiate": "yRQsyxvsol3UGPlO", "All-Out Attack": "6KYKZzM1SB9qbGOi", "Hybridization": "DFPmC0P4Kz07z0kv", "Interceptor": "msqh4FjpgblLItfH",
  "Unleash": "4YMpZKGyDjAKW6hG", "Elite Recruitment": "Q3S4dLy0ZBu8k7CU", "Expanded Party": "ClVzoll6PFNX2g2l", "Rapid Hybridization": "9zrcJqNtJtnU3SdY" };
const item = (n) => game.items.get(MASTER[n]);
{
  const r1 = await M.migrate(game, (l) => (out.migration.lines ??= []).push(l));
  out.migration.first = r1.summary;
  const rows = (it) => live(it?.system?.props?.effect_table).map((r) => r.effect_label).join(",");
  const rx = (it) => live(it?.system?.props?.reaction_config_table).map((r) => `${r.reaction_trigger ?? r.trigger}/${r.reaction_mode ?? r.mode}`).join(",");
  out.migration.rows = Object.fromEntries(Object.keys(MASTER).map((n) => [n, rows(item(n)) + (rx(item(n)) ? " | " + rx(item(n)) : "")]));
  out.migration.solo = Object.fromEntries(Object.keys(MASTER).map((n) => [n, item(n)?.flags?.[NS]?.animSolo?.move ?? null]));
  out.migration.objectives = game.items.filter((i) => /^objective:tamer_/.test(i.flags?.[NS]?.coreAction ?? "")).map((i) => `${i.name}:${i.flags[NS].coreAction}:${rows(i)}`);
  const cls = game.actors.get("OUDsxqNtx0deG1z8");
  out.migration.classMIG = /\[MIG \+ WLP\]/.test(JSON.stringify(cls?.system?.props ?? {})) && !/\[MIT \+ WLP\]/.test(JSON.stringify(cls?.system?.props ?? {}));
  out.migration.copies = (cls?.items?.contents ?? []).filter((i) => MASTER[i.name]).map((i) => `${i.name}:${rows(i).split(",").length}:${i.flags?.[NS]?.animSolo?.move ?? "-"}`);
  out.migration.second = (await M.migrate(game, (l) => (out.migration.lines2 ??= []).push(l))).summary;
}

const pc = (n) => game.actors.find((a) => a.name === n && a.hasPlayerOwner) ?? game.actors.getName(n);
const IMP = "Imp";
const imp = game.actors.getName(IMP);
// unit checks against the live world (no battle)
{
  const info = CK.creatureInfo(imp);
  out.units.impInfo = info && { species: info.species, rank: info.rank, level: info.level, isPC: info.isPC, attacks: CK.basicAttacksOf(imp).map((a) => `${a.name}/${a.A1}+${a.A2}/${a.element}/${a.range}`) };
  out.units.kerenIsPC = CK.creatureInfo(pc("Keren"))?.isPC;
  out.units.canPayHp = [R.canPay(R.priceOf("angry", 6), { hp: 30 }), R.canPay(R.priceOf("angry", 6), { hp: 31 })].map((x) => x.ok);
  const U = await import("/modules/fabula-ultima-companion/scripts/tamer/tamer-unleash.js");
  const k = pc("Keren");
  const tmp = await k.createEmbeddedDocuments("Item", [(() => { const x = item("Unleash").toObject(); delete x._id; x.system.props.level = 2; foundry.utils.setProperty(x, `flags.${NS}.tmTest`, true); return x; })()]);
  const pool = U.poolFor(k); out.units.unleashPool = { cap: pool.cap, n: pool.actors.length, some: pool.actors.slice(0, 6).map((a) => `${a.name}(${a.system.props.species}/${a.system.props.level})`) };
  await k.deleteEmbeddedDocuments("Item", tmp.map((i) => i.id));
}

const D10 = ["dex", "ins", "mig", "wlp"].flatMap((k) => [[`system.props.${k}_base`, 10], [`system.props.${k}_current`, 10]]);
const origHint = SimMode.takePickHint.bind(SimMode);
const stockOf = (a) => a.getFlag(NS, "tamerStock") ?? {};
const brief = (a) => { const s = stockOf(a); return { creatures: (s.creatures ?? []).map((c) => `${c.name}:${c.attitude}:${c.rs ?? "-"}/${c.vu ?? "-"}:${c.spent ? "spent" : "ready"}:${(c.attacks ?? []).map((x) => x.name).join("+")}`),
  talk: s.talk ? `${s.talk.name}#${String(s.talk.targetTokenUuid ?? "").slice(-3)}:${s.talk.attitude}:${s.talk.filled}/${R.TALK_SECTIONS}:dl${s.talk.dl}` : null,
  // Negotiate r3: the last check's line (total, sections added, crit / fumble, the answer, haggle)
  last: s.talk?.log?.length ? JSON.stringify(s.talk.log[s.talk.log.length - 1]) : null,
  // the visible Negotiation clock must match the talk (12-18: the advance had no direction → stayed 0 while the talk said 3/4)
  clock: (() => { const c = s.talk?.clockId ? FUCompanion.api.clocks.get?.(s.talk.clockId) : null; return c ? `${c.value}/${c.sections}${c.value === s.talk.filled ? "" : " MISMATCH"}` : null; })(), fuse: s.fuseCharges ?? null, lend: s.lend ? `${s.lend.name}:${s.lend.rs}/${s.lend.vu}` : null,
  attackItems: a.items.filter((i) => i.flags?.[NS]?.tamerAttack).map((i) => `${i.name}[${i.flags[NS].animSolo?.move ?? "-"}]`) }; };
function creatureFrom(name, attitude, rs, vu, rank = "soldier") {
  return { key: R.newKey(), name, species: "demon", rank, level: 30, attitude, rs, vu, attacks: CK.basicAttacksOf(imp), img: imp.img, battler: imp.system.props.sprite_battle ?? null,
    sourceUuid: imp.uuid, spent: null, source: "negotiate" };
}

async function run(label, o) {
  if (!want(label)) return;
  const a = pc(o.who ?? "Keren"); const res = { err: null };
  const impSave = { hp: imp.system.props.current_hp, rank: imp.system.props.npc_rank, tamer: imp.flags?.[NS]?.tamer ?? null };
  const aSave = { props: Object.fromEntries([...D10.map(([k]) => [k, foundry.utils.getProperty(a, k)]), ["system.props.current_hp", a.system.props.current_hp], ["system.props.current_mp", a.system.props.current_mp], ["system.props.fabula_point", a.system.props.fabula_point]]),
    stock: a.getFlag(NS, "tamerStock") ?? null };
  try {
    const docs = (o.skills ?? []).map(([n, sl]) => { const x = item(n).toObject(); delete x._id; x.system.props.level = sl ?? 1; foundry.utils.setProperty(x, `flags.${NS}.tmTest`, true); return x; });
    res.clash = a.items.filter((i) => docs.some((d) => d.name === i.name) && !i.getFlag(NS, "tmTest")).map((i) => i.name);
    await a.createEmbeddedDocuments("Item", docs);
    await a.update({ ...Object.fromEntries(D10), "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.current_hp": o.hp ?? a.system.props.max_hp, "system.props.fabula_point": o.fp ?? 3 });
    await a.unsetFlag(NS, "tamerStock");
    const api = FUCompanion.api.tamer;
    for (const c of o.stock ?? []) await api.op(a, "recruit", { creature: creatureFrom(...c), release: [] });
    if (o.guard != null) { const s = stockOf(a); await api.op(a, "setGuard", { key: s.creatures?.[o.guard]?.key ?? null }); }
    await imp.update({ "system.props.current_hp": imp.system.props.max_hp, "system.props.npc_rank": o.impRank ?? impSave.rank, [`flags.${NS}.tamer`]: o.impFlag ?? { attitude: "eager" } });
    for (const [who, props] of Object.entries(o.allyProps ?? {})) await pc(who).update(props);
    res.pre = brief(a); res.mp0 = a.system.props.current_mp; res.hp0 = a.system.props.current_hp;
    globalThis.__FU_TAMER_TEST = { noAnim: !O.anim, ...(o.seam ?? {}) };
    globalThis.__FU_TAMER_ANIM_LOG = [];
    const hints = [...(o.hints ?? [])];
    const foeTok = () => { const d = FUCompanion.api.experimental.battleDirector?.getActiveDirector?.(); const c = (d?.dCombat?.combatants ?? []).find((x) => (x.side ?? (Number(x.disposition) === -1 ? "enemy" : "party")) === "enemy" && !x.defeated && Number(x.actorDoc?.system?.props?.current_hp ?? 0) > 0); return c?.tokenDoc?.uuid ?? null; };
    SimMode.takePickHint = () => origHint() ?? ((hints.length || o.hintFoe) ? { label: hints[0] ?? undefined, tokenUuid: o.hintFoe ? foeTok() : undefined } : null);
    const rnd0 = CONFIG.Dice.randomUniform; if (o.u != null) CONFIG.Dice.randomUniform = () => o.u;
    const hpLog = [], aeLog = [], mpLog = [], removed = [], stockLog = [];
    const simName = `${a.name} [SIM]`, isMe = (x) => x?.name === simName || x?.id === a.id;
    let simLast = null;
    // the sim battles a copy ("Keren [SIM]"): seed its HP / MP / FP as the scenario asks, follow its stock
    const hC = Hooks.on("preCreateActor", (doc) => { if (doc.name !== simName) return; doc.updateSource({ "system.props.current_hp": o.hp ?? a.system.props.max_hp, "system.props.current_mp": o.mp ?? a.system.props.max_mp, "system.props.fabula_point": o.fp ?? 3 }); });
    const hS = Hooks.on("updateActor", (x, diff) => { if (!isMe(x)) return; if (foundry.utils.hasProperty(diff, `flags.${NS}.tamerStock`)) { const b = brief(x); simLast = b; stockLog.push(`${b.creatures.join(" ; ")} | talk ${b.talk} | clock ${b.clock} | lend ${b.lend} | fuse ${b.fuse} | last ${b.last}`); } });
    const hI = Hooks.on("createItem", (it) => { if (isMe(it.parent) && it.flags?.[NS]?.tamerAttack) stockLog.push(`+item ${it.name}`); });
    const pre = new Map(); const h1p = Hooks.on("preUpdateActor", (x, diff) => { if (diff?.system?.props) pre.set(x.uuid, { hp: x.system.props.current_hp, mp: x.system.props.current_mp, fp: x.system.props.fabula_point }); });
    const h1 = Hooks.on("updateActor", (x, diff) => { const d = diff?.system?.props ?? {}; const p = pre.get(x.uuid) ?? {};
      if (d.current_hp !== undefined) hpLog.push(`${x.name}#${String(x.token?.id ?? x.id).slice(-3)}:${p.hp}→${d.current_hp}`);
      if (d.current_mp !== undefined && isMe(x)) mpLog.push(`mp ${p.mp}→${d.current_mp}`);
      if (d.fabula_point !== undefined && isMe(x)) mpLog.push(`fp ${p.fp}→${d.fabula_point}`); });
    const tag = (e) => `${e.parent?.name}#${String(e.parent?.token?.id ?? e.parent?.id).slice(-3)}`;
    const hA = Hooks.on("createActiveEffect", (e) => aeLog.push(`+${e.flags?.[NS]?.tamerLend ? "LEND " : ""}${tag(e)}:${e.name}${e.flags?.[NS]?.tamerLend ? "[" + e.changes.map((c) => c.key.replace("system.props.", "") + "=" + c.value).join(",") + "]" : ""}`));
    const hD = Hooks.on("deleteActiveEffect", (e) => aeLog.push(`-${e.flags?.[NS]?.tamerLend ? "LEND " : ""}${tag(e)}:${e.name}@r${FUCompanion.api.experimental.battleDirector?.getActiveDirector?.()?.dCombat?.round ?? "?"}`));
    const hT = Hooks.on("deleteToken", (t) => removed.push(t.name));
    const cons = []; const ow = console.warn, oe = console.error;
    const keep = (t) => /tamer|Tamer|tm_|ao_|ic_|rh_|tn_|th_|tu_|Negotiat|Unleash|Interceptor|All-Out|Hybrid|ritual/i.test(t);
    console.warn = (...x) => { const t = x.map((v) => { try { return typeof v === "object" ? (v instanceof Error ? v.stack : JSON.stringify(v)) : String(v); } catch { return String(v); } }).join(" "); if (keep(t)) cons.push("W " + t.slice(0, 300)); return ow(...x); };
    console.error = (...x) => { const t = x.map((v) => (v instanceof Error ? v.stack : String(v))).join(" "); if (keep(t) || /TypeError|ReferenceError/.test(t)) cons.push("E " + t.slice(0, 400)); return oe(...x); };
    const L = []; const lg = globalThis.__bdLog, push = lg?.push?.bind(lg); if (lg) lg.push = (...x) => { for (const e of x) { const t = typeof e === "string" ? e : e?.msg ?? e?.text ?? JSON.stringify(e);
      if (/tamer|Tamer|tm_|ao_|ic_|rh_|tn_|th_|tu_|Negotiat|Unleash|Interceptor|All-Out|Hybrid|ritual|reaction.*(fired|skip)|adjust_|consume_|summon|Objective|cost/i.test(t)) L.push(t.slice(0, 240)); } return push(...x); };
    const notes = []; const oNote = SimMode.note.bind(SimMode); SimMode.note = (k, s) => { if (/scripted|choice|ritual|reaction/.test(k)) notes.push(`${k}: ${s}`.slice(0, 200)); return oNote(k, s); };
    const vIdx = SN.resolveVirtualAttacks(a).length + SN.resolveVersatileWeapons(a).length;
    let r = null;
    const resolveCaster = (c) => (c === IMP ? imp.uuid : pc(c ?? "Keren").uuid);
    try { r = await sim.run({ enemies: [{ uuid: imp.uuid, quantity: o.imps ?? 2 }], party: [a.uuid, ...(o.allies ?? []).map((n) => pc(n).uuid)], pace: O.pace,
      maxRounds: o.rounds ?? 2, expectedRounds: o.rounds ?? 2, guests: false,
      scripts: (o.casts ?? []).map((s) => ({ caster: resolveCaster(s.caster), skill: s.skill ?? s.objective ?? "Attack", objective: s.objective ?? null, attack: !!s.attack,
        attackMode: s.creature != null ? `virtual:${vIdx + s.creature}` : s.attackMode ?? null, targets: s.targets ?? "enemy", once: s.once !== false, guard: !!s.guard })) }); }
    catch (e) { res.err = String(e?.stack ?? e).slice(0, 300); }
    CONFIG.Dice.randomUniform = rnd0; SimMode.takePickHint = origHint; SimMode.note = oNote;
    console.warn = ow; console.error = oe; Hooks.off("updateActor", h1); Hooks.off("preUpdateActor", h1p); Hooks.off("createActiveEffect", hA); Hooks.off("deleteActiveEffect", hD); Hooks.off("deleteToken", hT); Hooks.off("preCreateActor", hC); Hooks.off("updateActor", hS); Hooks.off("createItem", hI);
    if (lg) lg.push = push;
    res.simOk = !!r; res.rounds = r?.rounds ?? r?.summary?.rounds ?? null; res.outcome = r?.outcome ?? r?.summary?.outcome ?? null;
    res.post = simLast; res.stockLog = stockLog.slice(0, 30); res.mp = mpLog.slice(0, 30); res.hp = hpLog.slice(0, 40); res.removed = removed;
    res.ae = aeLog.filter((t) => /^[+-]LEND/.test(t) || !/Guard|Defend|Turn|Acted|Action|Battle|Stand|Focus|Brainwave|Grave|Realms|Resonance|Next |Advantage|Numen|Stripped|Fencer|Crisis|Poisoned|Gorge|Adoration|Counter|Protect|Oath/i.test(t)).slice(0, 60);
    res.anim = (globalThis.__FU_TAMER_ANIM_LOG ?? []).map((x) => (typeof x === "string" ? x : `${x.m ?? "?"}${x.skipped ? "(skip)" : ""}${x.plan ? "<" + String(x.plan).slice(0, 140) + ">" : ""}`));
    res.chat = game.messages.contents.slice(-8).map((m) => String(m.content).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter((t) => /stock|leaves|Unleash|joins|Tamer|talk with/i.test(t)).slice(-4);
    res.reward = (() => { try { const s = game.settings.get(NS, "bdRewardSnapshot"); return s?.expByActorId ? Object.values(s.expByActorId).slice(0, 4) : null; } catch { return null; } })();
    res.notes = notes.slice(0, 40); res.cons = cons.slice(0, 40); res.bd = L.slice(0, 120);
  } catch (e) { res.err = String(e?.stack ?? e).slice(0, 400); }
  try { const old = a.items.filter((i) => i.getFlag(NS, "tmTest") || i.flags?.[NS]?.tamerAttack).map((i) => i.id); if (old.length) await a.deleteEmbeddedDocuments("Item", old); } catch (_) {}
  try { const ae = a.effects.filter((e) => e.flags?.[NS]?.tamerLend).map((e) => e.id); if (ae.length) await a.deleteEmbeddedDocuments("ActiveEffect", ae); } catch (_) {}
  try { await a.update(aSave.props); if (aSave.stock) await a.setFlag(NS, "tamerStock", aSave.stock); else await a.unsetFlag(NS, "tamerStock"); a.unsetFlag(NS, "battleRitual").catch(() => {}); } catch (_) {}
  try { await imp.update({ "system.props.current_hp": impSave.hp, "system.props.npc_rank": impSave.rank, [`flags.${NS}.tamer`]: impSave.tamer ?? {} }); } catch (_) {}
  delete globalThis.__FU_TAMER_TEST;
  await wait(2000);
  out.scenarios[label] = res;
}

// Negotiate (crit dice → one action fills the clock), Eager imp, price die 2 → 10 MP; recruit, leaves battle, attack item made
await run("negotiate", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.0001, hintFoe: true, seam: { die: 2, pay: true } });
// Angry imp: 6 on the price die = 30 HP, paid from 60
await run("pay_hp", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.0001, hintFoe: true, impFlag: { attitude: "angry" }, seam: { die: 6, pay: true } });
// Angry ELITE imp (Elite Recruitment): 6 × 5 × 2 = 60 HP (the sim heals its copy to full, so "can't pay" is proven by the unit
// canPayHp check + the greyed Pay row in dl-tamer-shots.js; the refuse flow by "help")
await run("elite_pay", { skills: [["Negotiate", 2], ["Elite Recruitment", 1]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.0001, hintFoe: true, impRank: "elite", impFlag: { attitude: "angry" }, seam: { die: 6, pay: true } });
// a partial talk (d10s on 5: 10 vs DL 10 → 1 section), then Blanche helps (Help Negotiate) in the same round
await run("help", { skills: [["Negotiate", 2]], allies: ["Blanche"], allyProps: { Blanche: Object.fromEntries(D10) },
  casts: [{ objective: "tamer_negotiate" }, { caster: "Blanche", objective: "tamer_help" }], rounds: 2, u: 0.5, hintFoe: true, seam: { die: 1, pay: false } });
// ── Negotiate r3 (approved 2026-12-18): the question's answer on the check, the critical's choice, the fumble ──
// crit dice (both max), in tune (+2), +2 sections: 3 + 2 → full; price die 2, Pay → recruited
await run("r3_crit_plus2", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.0001, hintFoe: true, seam: { die: 2, pay: true, r3: { ans: 0, crit: 0 } } });
// crit dice, clash (−2), Haggle: 3 sections, no full clock, the talk says haggle
await run("r3_crit_haggle", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.0001, hintFoe: true, seam: { r3: { ans: 1, crit: 1 } } });
// fumble dice (both 1): no section, the creature is Provoked (at the Tamer) until the end of its next turn
await run("r3_fumble", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.9999, hintFoe: true, seam: { r3: { ans: 2 } } });
// a middle roll with the roleplay answer (±0): the check carries no answer part
await run("r3_roleplay", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, u: 0.5, hintFoe: true, seam: { r3: { ans: 2 } } });

// "in talks" (house rule 2026-12-18): the Tamer's own Attack on the creature in talks breaks the talk off (talk null, chat line);
// AI party members skip it (the pool), so its HP only drops from the Tamer's hit
await run("r3_breakoff", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }, { attack: true, targets: "enemy" }], rounds: 2, u: 0.5, hintFoe: true, seam: { r3: { ans: 2 } } });

// tamer.never (boss / story flag): Negotiate is refused at the target pick
await run("never", { skills: [["Negotiate", 2]], casts: [{ objective: "tamer_negotiate" }], rounds: 1, hintFoe: true, impFlag: { never: true } });
// Creature attack: the Pitchfork of a stocked imp (RS fire, VU ice) — 10 MP, Keren lends fire RS / ice VU until her next turn
await run("creature_attack", { skills: [["Negotiate", 2]], stock: [["Imp", "eager", "fire", "ice"]], casts: [{ attack: true, creature: 0 }], rounds: 2, imps: 1 });
// All-Out Attack: 3 ready (eager, eager, angry): +2 accuracy or +4 damage, 10 MP
await run("allout_acc", { skills: [["Negotiate", 3], ["All-Out Attack", 1]], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "eager", "dark", "light"], ["Imp C", "angry", "earth", "air"]],
  casts: [{ attack: true, attackMode: "main" }], rounds: 1, imps: 1, u: 0.5, hints: ["Accuracy"] });
await run("allout_dmg", { skills: [["Negotiate", 3], ["All-Out Attack", 1]], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "eager", "dark", "light"], ["Imp C", "angry", "earth", "air"]],
  casts: [{ attack: true, attackMode: "main" }], rounds: 1, imps: 1, u: 0.5, hints: ["damage"] });
// the same swing without All-Out (the damage baseline for allout_dmg)
await run("allout_none", { skills: [["Negotiate", 3]], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "eager", "dark", "light"], ["Imp C", "angry", "earth", "air"]],
  casts: [{ attack: true, attackMode: "main" }], rounds: 1, imps: 1, u: 0.5 });
// Interceptor SL 2: an imp's Pitchfork (physical) at Blanche; guard = the physical-RS creature → 16 off, it is spent
await run("intercept", { skills: [["Negotiate", 2], ["Interceptor", 2]], allies: ["Blanche"], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "scared", "physical", "dark"]],
  casts: [{ caster: IMP, skill: "Pitchfork", targets: ["Blanche"] }], rounds: 1, imps: 1 });
// Rapid Hybridization as an action, then as a reaction (1 FP) when an imp swings at Keren
await run("rapid_action", { skills: [["Negotiate", 2], ["Rapid Hybridization", 1]], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "scared", "physical", "dark"]],
  casts: [{ skill: "Rapid Hybridization", targets: "self" }], rounds: 2, imps: 1 });
await run("rapid_react", { skills: [["Negotiate", 2], ["Rapid Hybridization", 1]], stock: [["Imp A", "eager", "fire", "ice"], ["Imp B", "scared", "physical", "dark"]],
  casts: [{ caster: IMP, skill: "Pitchfork", targets: ["Keren"] }], rounds: 1, imps: 1 });
// Unleash SL 2: begin the ritual (crit push), then Complete Ritual → a creature from the bestiary joins Keren's side
await run("unleash", { skills: [["Unleash", 2]], casts: [{ objective: "tamer_unleash" }, { objective: "ritual_channel" }, { objective: "ritual_complete" }], rounds: 4, u: 0.0001, imps: 3 });
// rest: one fusion charge per rest (Hybridization)
if (want("rest")) {
  const k = pc("Keren"); const save = k.getFlag(NS, "tamerStock") ?? null; const res = {};
  const [h] = await k.createEmbeddedDocuments("Item", [(() => { const x = item("Hybridization").toObject(); delete x._id; foundry.utils.setProperty(x, `flags.${NS}.tmTest`, true); return x; })()]);
  const n = await k.createEmbeddedDocuments("Item", [(() => { const x = item("Negotiate").toObject(); delete x._id; foundry.utils.setProperty(x, `flags.${NS}.tmTest`, true); return x; })()]);
  await FUCompanion.api.tamer.op(k, "setCharge", { n: 0 }); res.before = stockOf(k).fuseCharges;
  await FUCompanion.api.tamer.onRest([k]); res.after = stockOf(k).fuseCharges;
  await k.deleteEmbeddedDocuments("Item", [h.id, ...n.map((i) => i.id)]);
  if (save) await k.setFlag(NS, "tamerStock", save); else await k.unsetFlag(NS, "tamerStock");
  out.scenarios.rest = res;
}
return out;
