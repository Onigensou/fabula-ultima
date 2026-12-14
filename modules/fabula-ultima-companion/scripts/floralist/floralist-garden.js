/**
 * Floralist — the garden engine (effect kinds wired in skill-effects.js EFFECT_KIND_DISPATCH as floralist_*).
 * ---------------------------------------------------------------------------
 *   floralist_pick      (Chloromancy / Graft pre_activate CAPTURE) the Garden panel opens; the player clicks (or drags) a
 *                       seed. Stores fl_seed + fl_mode (plant | graft). Cancel = back to the Action Menu.
 *   floralist_plant     (RESOLVE) plants / grafts it. After a Chloromancy plant: the Battle Gardening ask.
 *   floralist_turn_end  (Chloromancy's turn_end force row) Wrathful Carnation's uproot ask, the fill (Green Thumb ask),
 *                       the full-Clock bloom, then the seed's row for the EXACT section count (its asks first).
 *   floralist_clear     (conflict_end) the scene ends: the seed leaves, the Clock empties.
 *   floralist_fill      (Brambleheart) +1 section after HP loss in Crisis.
 *   floralist_mark      (Hookleaf T 2-3) "first poison hit this turn" spent.
 *   floralist_anim      a take of the nfa family on target_ref (FUCompanion.api.nfaAnim).
 * When a seed leaves (bloom, Graft, uproot, scene end): Wrathful Carnation's taunt pick, Tree of Life, Greater Chloromancy.
 * State + auras are written by the GM (the director runs these). Asks go to the Floralist's player (remote pick kind
 * FLORALIST_GARDEN = the Garden panel), the computer answers in a sim.
 */
import * as R from "./floralist-rules.js";

const TAG = "[FU Floralist]";
const NS = R.NS;
const SE = () => import("../battle-director/skill-effects.js");
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
const sceneOf = () => game.combat?.scene ?? canvas?.scene ?? game.scenes?.viewed ?? game.scenes?.active ?? null;
/** The actor's token document on the battle scene (no canvas needed: sims and the GM desk run without one). */
const tokOf = (actor) => {
  const t = actor?.isToken ? actor.token : null;
  if (t) return t;
  const d = globalThis.__fudActiveDCombat;
  const inBattle = d && !d.ended ? (d.combatants ?? []).map((c) => c.tokenDoc).find((t) => t?.actor === actor || (t?.actorLink && t.actorId === actor?.id)) : null;
  if (inBattle) return inBattle;
  return (sceneOf()?.tokens?.contents ?? []).find((d) => d.actorId === actor?.id && (d.actorLink || d.actor === actor)) ?? actor?.getActiveTokens?.()?.[0]?.document ?? null;
};
const hpOf = (a) => Number(a?.system?.props?.current_hp) || 0;
const live = (a) => hpOf(a) > 0;

// ── who is on the field ──────────────────────────────────────────────────
function fieldTokens() {
  // the Battle Director's battle (its combatants are the field), else the scene's tokens in game.combat
  const d = globalThis.__fudActiveDCombat;
  if (d && !d.ended && Array.isArray(d.combatants) && d.combatants.length) return d.combatants.map((c) => c.tokenDoc).filter((t) => t?.actor && !t.hidden);
  const sc = sceneOf();
  const inCombat = new Set((game.combat?.combatants?.contents ?? []).map((c) => c.tokenId));
  return (sc?.tokens?.contents ?? []).filter((t) => t.actor && !t.hidden && (!inCombat.size || inCombat.has(t.id)));
}
export function sideOf(actor, { foes = false } = {}) {
  const me = tokOf(actor); const disp = me?.disposition ?? 1;
  return fieldTokens().filter((t) => (foes ? t.disposition !== disp && t.disposition !== 0 : t.disposition === disp) && live(t.actor));
}
const crisis = (a) => { const p = a?.system?.props ?? {}; const max = Number(p.max_hp) || 0; return max > 0 && hpOf(a) > 0 && hpOf(a) <= Math.floor(max / 2); };

// ── icons: each seed's icon is its "Magiseed: X" effect's (= the seed item's icon) ──
export function seedImg(actor, seed) {
  const c = R.chloroOf(actor) ?? game.items?.find?.((i) => i.name === R.CHLORO);
  const e = (c?.effects?.contents ?? []).find((x) => x.name === `${R.DISCOVER_PREFIX}${seed.name}`);
  return e?.img ?? game.items?.find?.((i) => i.name === seed.name)?.img ?? "";
}

// ── state ────────────────────────────────────────────────────────────────
export async function writeGarden(actor, g) {
  const next = { ...R.EMPTY, ...g, pick: { ...(g.pick ?? {}) } };
  await actor.update({ [`flags.${NS}.garden`]: next, [`flags.${NS}.garden_t`]: next.seed ? next.t : 0, [`flags.${NS}.garden_seeded`]: next.seed ? 1 : 0 });
  return next;
}

// ── auras: every "Garden: X" / "Garden Bloom: X" AE this Floralist put anywhere ──
function myGardenAes(actor, prefix) {
  const out = [];
  for (const t of fieldTokens()) for (const e of t.actor.effects?.contents ?? []) {
    if (String(e.name ?? "").startsWith(prefix) && e.flags?.[NS]?.gardenFrom === actor.uuid) out.push(e);
  }
  for (const e of actor.effects?.contents ?? []) if (String(e.name ?? "").startsWith(prefix) && e.flags?.[NS]?.gardenFrom === actor.uuid && !out.includes(e)) out.push(e);
  return out;
}
async function dropAes(list) {
  const byParent = new Map();
  for (const e of list) { const p = e.parent; if (!p) continue; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push(e.id); }
  for (const [p, ids] of byParent) { try { await p.deleteEmbeddedDocuments("ActiveEffect", ids); } catch (e) { console.warn(TAG, "drop AE", e); } }
}
function aeData(actor, seed, name, changes, react = null, extra = {}) {
  return { name, img: seedImg(actor, seed) || null, changes, origin: R.chloroOf(actor)?.uuid ?? null, disabled: false, duration: {},
    description: `<p>${seed.name} (${actor.name}'s garden).</p>`,
    flags: { [NS]: { gardenFrom: actor.uuid, directorPermanent: true, uncleansable: true, category: "buff", ...(react ? { reactionConfig: react } : {}), ...extra } } };
}
export async function syncAura(actor, g) {
  const seed = g.seed ? R.SEED[g.seed] : null;
  const want = R.auraFor(seed, g.t, actor);
  const have = myGardenAes(actor, R.AURA_PREFIX);
  const plan = want.map((a) => { const actors = a.who === "party" ? sideOf(actor).map((t) => t.actor) : [actor]; if (!actors.includes(actor)) actors.unshift(actor); return { a, actors }; });
  // unchanged (same holders, same name, same changes + reaction rows): leave them be
  const sig = (uuid, name, changes, react) => `${uuid}|${name}|${JSON.stringify((changes ?? []).map((c) => [c.key, Number(c.mode), String(c.value)]))}|${JSON.stringify(react ?? null)}`;
  const wantSig = plan.flatMap(({ a, actors }) => actors.map((x) => sig(x.uuid, a.name, a.changes, a.react ?? null))).sort();
  const haveSig = have.map((e) => sig(e.parent?.uuid, e.name, e.changes, e.flags?.[NS]?.reactionConfig ?? null)).sort();
  if (JSON.stringify(wantSig) === JSON.stringify(haveSig)) return;
  await dropAes(have);
  for (const { a, actors } of plan) {
    for (const x of actors) { try { await x.createEmbeddedDocuments("ActiveEffect", [aeData(actor, seed, a.name, a.changes, a.react ?? null)]); } catch (e) { console.warn(TAG, "aura", e); } }
  }
}
async function setRetype(actor, seed, el) {
  const have = myGardenAes(actor, R.RETYPE_PREFIX);
  const name = seed && el ? `${R.RETYPE_PREFIX}${R.TYPE_LABEL[el] ?? el}` : null;
  const holders = name ? sideOf(actor).map((t) => t.actor?.uuid).sort() : [];
  if (name && have.length && have.every((e) => e.name === name) && JSON.stringify(have.map((e) => e.parent?.uuid).sort()) === JSON.stringify(holders)) return;
  await dropAes(have);
  if (!name) return;
  for (const t of sideOf(actor)) { try { await t.actor.createEmbeddedDocuments("ActiveEffect", [aeData(actor, seed, name, [], R.retypeReaction(el))]); } catch (e) { console.warn(TAG, "retype", e); } }
}

// ── animation ────────────────────────────────────────────────────────────
export async function anim(actor, take, targets = [], variant = {}) {
  const api = globalThis.FUCompanion?.api?.nfaAnim;
  if (!api?.play) return null;
  try { return await api.play(take, { sourceTokenUuid: tokOf(actor)?.uuid ?? null, targetTokenUuids: targets, variant }); }
  catch (e) { console.warn(TAG, "anim", e); return null; }
}

// ── asking the Floralist ─────────────────────────────────────────────────
async function noHuman(ctx) { const { noHumanToAsk } = await SE(); return noHumanToAsk(ctx); }
/** Open the Garden panel on the Floralist's client. spec.auto = the computer's answer (sims / no human). */
export async function ask(actor, spec, ctx) {
  const full = { ...baseSpec(actor), ...spec };
  if (await noHuman(ctx)) return spec.auto ?? null;
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({ channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.FLORALIST_GARDEN, onTimeoutValue: spec.timeoutValue ?? null, spec: full });
  }
  const { openGarden } = await import("./floralist-hud.js");
  return await openGarden({ spec: full, mirror: true });
}
/** What the panel shows about this Floralist right now (JSON-safe). */
export function baseSpec(actor) {
  const g = R.gardenOf(actor);
  return {
    actorName: actor?.name ?? "", actorUuid: actor?.uuid ?? null, sl: R.chloroSL(actor), lv: R.levelOf(actor),
    mp: Number(actor?.system?.props?.current_mp) || 0,
    seeds: R.seedSpecs(actor, (s) => seedImg(actor, s)), known: R.knownSeeds(actor),
    garden: { seed: g.seed, t: g.t, thumbSpent: g.thumbSpent, pick: g.pick }, thumb: R.has(actor, "Green Thumb"),
    icons: { chloro: R.chloroOf(actor)?.img ?? "", graft: itemImg(actor, "Graft"), thumb: itemImg(actor, "Green Thumb"), tree: itemImg(actor, "Tree of Life"),
      bg: itemImg(actor, "Battle Gardening"), greater: itemImg(actor, "Greater Chloromancy") },
  };
}
const itemImg = (actor, n) => (actor?.items?.contents ?? []).find((i) => i.name === n)?.img ?? game.items?.find?.((i) => i.name === n)?.img ?? "";
const optOf = (tok, sub = "", extra = {}) => ({ id: tok.uuid, label: tok.name, sub, img: tok.texture?.src ?? tok.actor?.img ?? "", ...extra });

// ── runtime rows (one applyEffectByLabel per top-level label) ────────────
async function runRows(rows, labels, uuids, ctx, actor, sourceLabel = "Chloromancy") {
  if (!rows.length || !labels.length) return [];
  const table = {};
  for (const r of rows) table[r.effect_label] = r;
  const { applyEffectByLabel } = await SE();
  const skill = R.chloroOf(actor) ?? ctx.skill ?? null;
  const out = [];
  for (const label of labels) {
    try {
      const res = await applyEffectByLabel(label, {
        director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null,
        reactorActor: actor, reactorToken: tokOf(actor), skill,
        payload: { _chainVars: {} }, runtimeEffectTable: table, effect_table: table,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: skill?.uuid ?? null,
        remotePrompt: ctx.remotePrompt ?? null, isPassive: true,
      });
      out.push({ label, ok: !!res?.ok });
    } catch (e) { console.warn(TAG, `row ${label} threw`, e); out.push({ label, ok: false }); }
  }
  return out;
}

// ══ floralist_pick ════════════════════════════════════════════════════════
async function runPick(row, ctx) {
  const v = vars(ctx);
  if (v.fl_seed) return { ok: true, kind: "floralist_pick", applied: [], reused: true };
  const actor = ctx.reactorActor;
  const mode = String(row.fl_mode ?? "plant").trim().toLowerCase() === "graft" ? "graft" : "plant";
  const g = R.gardenOf(actor);
  const known = R.knownSeeds(actor);
  const refuse = (msg) => { ui.notifications?.warn(msg); return { ok: true, kind: "floralist_pick", applied: [], reason: "refused", abort: true }; };
  if (!known.length) return refuse(`${actor.name} hasn't discovered a magiseed yet (Level Up: Chloromancy).`);
  if (mode === "plant" && g.seed) return refuse(`${R.SEED[g.seed]?.name ?? "A magiseed"} is already in the garden. Graft swaps it.`);
  if (mode === "graft" && !g.seed) return refuse("The garden is empty: plant with Chloromancy first.");
  if (mode === "graft" && g.t < 1) return refuse("Graft needs 1 filled section of the Growth Clock.");
  const choices = known.filter((id) => mode === "plant" || id !== g.seed);
  if (!choices.length) return refuse("No other discovered magiseed to graft.");
  const res = await ask(actor, { mode, auto: { seed: choices[0] } }, ctx);
  const id = res?.seed ?? null;
  if (!id || !choices.includes(id)) { delete v.fl_seed; return { ok: true, kind: "floralist_pick", applied: [], reason: "cancelled", abort: true }; }
  v.fl_seed = id; v.fl_mode = mode;
  return { ok: true, kind: "floralist_pick", applied: [], value: id };
}

// ══ floralist_plant ══════════════════════════════════════════════════════
async function runPlant(row, ctx) {
  const v = vars(ctx);
  const actor = ctx.reactorActor;
  const seed = R.SEED[v.fl_seed];
  if (!actor || !seed) return { ok: false, kind: "floralist_plant", reason: "no-seed" };
  const g = R.gardenOf(actor);
  if (v.fl_mode === "graft") {
    if (!g.seed || g.t < 1) return { ok: false, kind: "floralist_plant", reason: "graft-not-ready" };
    const from = R.SEED[g.seed];
    await anim(actor, "fl_graft", [], { seed: seed.id, from: from.id, t: g.t });
    await seedLeaves(actor, { ...g }, "graft", ctx, { keepClock: true });
    const now = await writeGarden(actor, { ...R.gardenOf(actor), seed: seed.id, t: g.t, combatId: game.combat?.id ?? null });
    await syncAura(actor, now);
    console.log(TAG, `${actor.name} grafts ${from.name} → ${seed.name} (Clock ${g.t}/4)`);
    return { ok: true, kind: "floralist_plant", applied: [seed.id] };
  }
  if (g.seed) return { ok: false, kind: "floralist_plant", reason: "garden-full" };
  const now = await writeGarden(actor, { ...g, seed: seed.id, t: 0, combatId: game.combat?.id ?? null });
  await anim(actor, "fl_plant", [], { seed: seed.id });
  await syncAura(actor, now);
  console.log(TAG, `${actor.name} plants ${seed.name}`);
  if (R.has(actor, "Battle Gardening")) await battleGardening(actor, seed, ctx);
  return { ok: true, kind: "floralist_plant", applied: [seed.id] };
}

async function battleGardening(actor, seed, ctx) {
  const sl = R.slOf(actor, "Battle Gardening"), cap = 5 + sl * 5;
  const res = await ask(actor, { mode: "ask", ask: { kind: "bg", icon: "bg", title: "Battle Gardening", sub: `You planted ${seed.name} · free action · High Roll counts as 0`,
    options: [{ id: "attack", label: "Free attack", sub: "an equipped weapon", pre: true }, { id: "spell", label: "Free spell", sub: `up to ${cap} MP · you pay it` }], skip: true },
    auto: { pick: null } }, ctx);
  const pick = res?.pick;
  if (pick !== "attack" && pick !== "spell") return;
  const rows = [{ effect_kind: "free_action", effect_label: "bg_free", action_ref: pick === "attack" ? "Attack" : "Spell", free_hr_as_zero: true,
    ...(pick === "spell" ? { max_mp_cost: String(cap) } : {}), source_label: "Battle Gardening",
    menu_label: "Battle Gardening", menu_description: pick === "attack" ? "Battle Gardening: a free attack (HR counts as 0)." : `Battle Gardening: a free spell up to ${cap} MP (HR counts as 0).` }];
  await runRows(rows, ["bg_free"], [], ctx, actor, "Battle Gardening");
}

// ══ a seed leaves the garden ══════════════════════════════════════════════
/** why: bloom | graft | uproot | scene. keepClock (Graft) leaves the sections alone. */
export async function seedLeaves(actor, g, why, ctx, { keepClock = false } = {}) {
  const seed = R.SEED[g.seed];
  if (!seed) return;
  // Carnation: choose up to one enemy → Provoked (must include you) until the end of your next turn
  if (seed.id === "s-carn" && why !== "scene") {
    const foes = sideOf(actor, { foes: true });
    if (foes.length) {
      const res = await ask(actor, { mode: "ask", ask: { kind: "carn", seed: seed.id, title: seed.name, sub: "Left your garden · choose up to one enemy: it must include you among its targets until the end of your next turn",
        options: foes.map((t, i) => optOf(t, "", { pre: i === 0 })), skip: true }, auto: { pick: foes[0].uuid } }, ctx);
      if (res?.pick) {
        await runRows([{ effect_kind: "targeting", effect_label: "cn_one", candidate_source: "action_targets", mode: "all", auto_target: "skip", allow_empty: true },
          { effect_kind: "apply_ae", effect_label: "cn_taunt", ae_template_ref: "Provoked", ae_duplicate_mode: "replace", ae_lifetime_mode: "applier_turn_end", ae_duration_rounds: "2", target_ref: "cn_one" }],
          ["cn_taunt"], [res.pick], ctx, actor, seed.name);
        await anim(actor, "fl_carn", [res.pick], {});
      }
    }
  }
  // the seed is gone: auras + retype end, the Clock empties (not on Graft)
  await dropAes([...myGardenAes(actor, R.AURA_PREFIX), ...myGardenAes(actor, R.RETYPE_PREFIX)]);
  const cur = R.gardenOf(actor);
  const pick = { ...cur.pick }; delete pick[seed.id];
  await writeGarden(actor, keepClock ? { ...cur, pick } : { ...cur, seed: null, t: 0, thumbSpent: false, pick });
  let treeTo = null, greater = false;
  // Tree of Life: one creature in Crisis you can see recovers 5 + SL × 5 HP
  if (R.has(actor, "Tree of Life")) {
    const hurt = fieldTokens().filter((t) => crisis(t.actor));
    if (hurt.length) {
      const sl = R.slOf(actor, "Tree of Life"), n = 5 + sl * 5;
      const res = await ask(actor, { mode: "ask", ask: { kind: "tree", icon: "tree", title: "Tree of Life", sub: `${seed.name} left your garden · one creature in Crisis recovers ${n} HP`,
        options: hurt.map((t, i) => optOf(t, "in Crisis", { pre: i === 0 })), skip: true }, auto: { pick: hurt.find((t) => t.disposition === tokOf(actor)?.disposition)?.uuid ?? null } }, ctx);
      if (res?.pick) {
        treeTo = res.pick;
        await runRows([{ effect_kind: "targeting", effect_label: "tl_one", candidate_source: "action_targets", mode: "all", auto_target: "skip", allow_empty: true },
          { effect_kind: "grant", effect_label: "tl_heal", grant_resource: "hp", grant_amount: String(n), target_ref: "tl_one" }], ["tl_heal"], [res.pick], ctx, actor, "Tree of Life");
      }
    }
  }
  // Greater Chloromancy: once per turn, 20 MP, replay one of its turn-end rows (any section)
  if (R.has(actor, "Greater Chloromancy") && R.hasEndRows(seed) && why !== "scene") {
    const turnKey = `${game.combat?.id ?? "x"}:${game.combat?.round ?? 0}:${game.combat?.turn ?? 0}`;
    const mp = Number(actor.system?.props?.current_mp) || 0;
    if (R.gardenOf(actor).greaterTurn !== turnKey && mp >= 20) {
      const ends = seed.rows.filter((r) => r.end);
      const res = await ask(actor, { mode: "ask", ask: { kind: "greater", icon: "greater", title: "Greater Chloromancy", sub: `${seed.name} left your garden · spend 20 MP to reproduce one of its effects`,
        options: ends.map((r, i) => ({ id: String(r.lo), label: `T ${r.lo}${r.hi !== r.lo ? "-" + r.hi : ""}`, sub: r.text, pre: i === ends.length - 1 })), skip: true }, auto: { pick: null } }, ctx);
      if (res?.pick != null && res.pick !== "") {
        greater = true;
        await actor.update({ "system.props.current_mp": mp - 20 });
        await writeGarden(actor, { ...R.gardenOf(actor), greaterTurn: turnKey });
        await fireRow(actor, seed, Number(res.pick), ctx, { greater: true });
      }
    }
  }
  if (why === "bloom" || why === "uproot") await anim(actor, "fl_leave", treeTo ? [treeTo] : [], { seed: seed.id, tree: treeTo ? 1 : 0, greater: greater ? 1 : 0 });
  console.log(TAG, `${actor.name}: ${seed.name} leaves the garden (${why})`);
}

// ══ a seed row fires (turn end, or Greater Chloromancy) ═══════════════════
export async function fireRow(actor, seed, t, ctx, { greater = false } = {}) {
  const plan = R.endRowsFor(seed, t, actor);
  if (plan.need === "type") {
    const g = R.gardenOf(actor);
    const last = g.pick[seed.id] ?? null;
    const res = await ask(actor, { mode: "ask", ask: { kind: "type", seed: seed.id, title: seed.name, sub: "End of your turn · the party's damage becomes this type and ignores Resistances",
      options: seed.types.map((el) => ({ id: el, label: R.TYPE_LABEL[el], sub: el === last ? "last turn's pick" : "", pre: el === last, sw: el })) }, auto: { pick: last ?? seed.types[0] } }, ctx);
    const el = seed.types.includes(res?.pick) ? res.pick : (last ?? seed.types[0]);
    if (!greater || R.gardenOf(actor).seed === seed.id) await writeGarden(actor, { ...R.gardenOf(actor), pick: { ...R.gardenOf(actor).pick, [seed.id]: el } });
    await setRetype(actor, seed, el);
    await anim(actor, "fl_retype", sideOf(actor).map((t) => t.uuid), { seed: seed.id, t, el, same: el === last ? 1 : 0 });
    return;
  }
  let uuids = [];
  if (plan.need === "foe") {
    const foes = sideOf(actor, { foes: true });
    if (!foes.length) return;
    const st = seed.status ?? null;
    const has = (tok) => !!st && (tok.actor.effects?.contents ?? []).some((e) => !e.disabled && e.name === st);
    const res = await ask(actor, { mode: "ask", ask: { kind: "foe", seed: seed.id, title: seed.name, sub: seed.kind === "iris" ? "End of your turn · choose an enemy to study" : `End of your turn · choose an enemy · it suffers ${st}`,
      options: foes.map((tk) => optOf(tk, has(tk) ? `already ${st}` : "", { dim: has(tk) })), pre: (foes.find((tk) => !has(tk)) ?? foes[0]).uuid, skip: seed.kind !== "iris" },
      auto: { pick: (foes.find((tk) => !has(tk)) ?? foes[0]).uuid } }, ctx);
    if (!res?.pick) return;
    uuids = [res.pick];
    if (seed.kind === "iris") {
      const a = fromUuidSync(res.pick)?.actor;
      try { await globalThis.FUCompanion?.api?.encyclopedia?.recordResult?.({ actorUuid: a?.uuid, total: plan.iris, studierActorId: actor.id }); } catch (e) { console.warn(TAG, "Hermit Iris study", e); }
      await anim(actor, "fl_iris", uuids, plan.variant);
      return;
    }
  }
  if (plan.need === "pc") {
    const pcs = sideOf(actor).filter((t) => t.actor?.type === "character" && t.actor.hasPlayerOwner);
    if (!pcs.length) return;
    const ipOf = (a) => Number(a?.system?.props?.current_ip) || 0;
    const low = [...pcs].sort((a, b) => ipOf(a.actor) - ipOf(b.actor))[0];
    const res = await ask(actor, { mode: "ask", ask: { kind: "pc", seed: seed.id, title: seed.name, sub: "End of your turn · one Player Character regains 2 IP",
      options: pcs.map((tk) => optOf(tk, `IP ${ipOf(tk.actor)}/${Number(tk.actor.system?.props?.max_ip) || 0}`, { pre: tk === low })) }, auto: { pick: low.uuid } }, ctx);
    uuids = [res?.pick ?? low.uuid];
  }
  if (!plan.rows.length) return;
  // the take first for bloom (it shows the eruption under the afflicted foes), the rows land on its beat
  let targets = uuids;
  if (plan.take === "fl_bloom") targets = sideOf(actor, { foes: true }).filter((tk) => (tk.actor.effects?.contents ?? []).some((e) => !e.disabled && e.name === seed.status)).map((tk) => tk.uuid);
  else if (plan.take === "fl_status" && t === 2) targets = sideOf(actor, { foes: true }).map((tk) => tk.uuid);
  else if (plan.take === "fl_heal" || (plan.take === "fl_gaz" && t >= 3)) targets = sideOf(actor).map((tk) => tk.uuid);
  const animP = anim(actor, plan.take, targets, plan.variant ?? {});
  await runRows(plan.rows, plan.labels, uuids, ctx, actor, seed.name);
  await animP;
}

// ══ floralist_turn_end ═══════════════════════════════════════════════════
async function runTurnEnd(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "floralist_turn_end", reason: "no-actor" };
  let g = R.gardenOf(actor);
  // Hookleaf's "first poison hit this turn" resets
  if (actor.flags?.[NS]?.garden_bit) await actor.update({ [`flags.${NS}.garden_bit`]: 0 });
  if (!g.seed) return { ok: true, kind: "floralist_turn_end", applied: [] };
  const seed = R.SEED[g.seed];
  // Wrathful Carnation: "At the end of your turn, you may remove this magiseed"
  if (seed.id === "s-carn") {
    const res = await ask(actor, { mode: "ask", ask: { kind: "uproot", seed: seed.id, title: "Uproot Wrathful Carnation?", sub: "End of your turn · erases the Growth Clock · then you pick the foe it taunts",
      options: [{ id: "uproot", label: "Uproot now", sub: "it leaves the garden" }], skip: true }, auto: { pick: null } }, ctx);
    if (res?.pick === "uproot") { await seedLeaves(actor, g, "uproot", ctx); return { ok: true, kind: "floralist_turn_end", applied: ["uproot"] }; }
  }
  const t = await fill(actor, g, 1, ctx);
  g = R.gardenOf(actor);
  if (!g.seed) return { ok: true, kind: "floralist_turn_end", applied: ["bloom"] };
  await syncAura(actor, g);
  if (R.SEED[g.seed]?.kind === "aura" || R.SEED[g.seed]?.kind === "dice" || R.SEED[g.seed]?.kind === "ward") {
    const a = R.auraFor(R.SEED[g.seed], t, actor)[0];
    if (a) await anim(actor, "fl_aura", a.who === "party" ? sideOf(actor).map((x) => x.uuid) : [], { seed: g.seed, t });
  }
  await fireRow(actor, R.SEED[g.seed], t, ctx);
  return { ok: true, kind: "floralist_turn_end", applied: [g.seed, t] };
}

/** Fill n sections (Green Thumb may change it), bloom at 4. → the new section count (4 = it left). */
async function fill(actor, g, n, ctx, { bramble = false } = {}) {
  let add = n, mode = bramble ? 3 : 0;
  if (R.has(actor, "Green Thumb") && !g.thumbSpent) {
    const res = await ask(actor, { mode: "ask", ask: { kind: "thumb", icon: "thumb", title: "Green Thumb", sub: `${R.SEED[g.seed].name} · the Clock fills ${n} · once until the Clock empties`,
      options: [{ id: "more", label: "+1 more", sub: `fill ${n + 1}` }, { id: "less", label: "1 fewer", sub: `fill ${Math.max(0, n - 1)}` }, { id: "as", label: "As is", sub: `fill ${n}`, pre: true }] }, auto: { pick: "as" } }, ctx);
    if (res?.pick === "more") { add = n + 1; mode = 1; g.thumbSpent = true; }
    else if (res?.pick === "less") { add = Math.max(0, n - 1); mode = 2; g.thumbSpent = true; }
  }
  const from = g.t;
  const t = Math.min(4, g.t + add);
  await anim(actor, "fl_grow", [], { seed: g.seed, t: from, mode });
  if (t >= 4) {
    await writeGarden(actor, { ...g, t: 4 });
    await seedLeaves(actor, { ...g, t: 4 }, "bloom", ctx);
    return 4;
  }
  await writeGarden(actor, { ...g, t });
  return t;
}

// ══ floralist_clear (scene end) ══════════════════════════════════════════
export async function clearGarden(actor, ctx = {}) {
  const g = R.gardenOf(actor);
  if (g.seed) await seedLeaves(actor, g, "scene", ctx);
  await dropAes([...myGardenAes(actor, R.AURA_PREFIX), ...myGardenAes(actor, R.RETYPE_PREFIX)]);
  await writeGarden(actor, { ...R.EMPTY, pick: {} });
}

// ══ floralist_fill (Brambleheart) ════════════════════════════════════════
async function runFill(row, ctx) {
  const actor = ctx.reactorActor;
  const g = R.gardenOf(actor);
  if (!g.seed || g.t >= 4 || !crisis(actor)) return { ok: true, kind: "floralist_fill", applied: [] };
  const seed = R.SEED[g.seed];
  const res = await ask(actor, { mode: "ask", ask: { kind: "bramble", seed: seed.id, title: "Brambleheart", sub: `You lost Hit Points in Crisis · fill 1 section of the Growth Clock (${g.t}/4 → ${g.t + 1}/4)?`,
    options: [{ id: "fill", label: "Fill 1 section", sub: seed.name, pre: true }], skip: true }, auto: { pick: "fill" } }, ctx);
  if (res?.pick !== "fill") return { ok: true, kind: "floralist_fill", applied: [] };
  const t = await fill(actor, g, 1, ctx, { bramble: true });
  const now = R.gardenOf(actor);
  if (now.seed) await syncAura(actor, now);
  return { ok: true, kind: "floralist_fill", applied: [t] };
}

async function runAnim(row, ctx) {
  let uuids = [];
  if (String(row.target_ref ?? "").trim()) {
    try { const { resolveTargetRef } = await import("../battle-director/skill-targeting.js"); const r = await resolveTargetRef(row.target_ref, ctx);
      uuids = (r?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean); } catch (_) { uuids = []; }
  }
  let variant = {};
  try { variant = JSON.parse(String(row.anim_variant ?? "{}")); } catch (_) { variant = {}; }
  // an aura / bloom AE carrier has no seed in its variant: add the planted one
  const g = R.gardenOf(ctx.reactorActor);
  if (g.seed && variant.seed == null && String(row.anim_take ?? "").startsWith("fl_")) variant.seed = g.seed;
  // "auto" = 1 when the row's target_ref found someone (Strength of the Five Wellsprings: the strand to the ally)
  for (const [k, v] of Object.entries(variant)) if (v === "auto") variant[k] = uuids.length ? 1 : 0;
  anim(ctx.reactorActor, String(row.anim_take ?? ""), uuids, variant);
  return { ok: true, kind: "floralist_anim", applied: [] };
}

export async function run(kind, row, ctx) {
  try {
    switch (kind) {
      case "floralist_pick": return await runPick(row, ctx);
      case "floralist_plant": return await runPlant(row, ctx);
      case "floralist_turn_end": return await runTurnEnd(row, ctx);
      case "floralist_clear": await clearGarden(ctx.reactorActor, ctx); return { ok: true, kind, applied: [] };
      case "floralist_fill": return await runFill(row, ctx);
      case "floralist_mark": await ctx.reactorActor?.update({ [`flags.${NS}.garden_bit`]: 1 }); return { ok: true, kind, applied: [] };
      case "floralist_anim": return await runAnim(row, ctx);
      default: return { ok: false, kind, reason: "unknown" };
    }
  } catch (e) {
    console.error(TAG, `${kind} threw`, e);
    return { ok: false, kind, reason: String(e?.message ?? e) };
  }
}
