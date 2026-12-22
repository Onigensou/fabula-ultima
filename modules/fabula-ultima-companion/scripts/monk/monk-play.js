/**
 * Monk — the battle side: the effect kinds the class's items use (wired in skill-effects.js EFFECT_KIND_DISPATCH).
 * ---------------------------------------------------------------------------
 *   monk_split       (pre_activate CAPTURE) opens the Bead panel on the Monk's client (remotePick MONK_BEADS) and stores the
 *                    plan in chain vars: mk_plan (JSON), mk_n (beads), mk_mp (2 MP a bead). row.monk_mode:
 *                    "renewal" (Soul Renewal: beads per target, HP or MP), "shot" (Spirit Shot: beads per enemy, HP or MP;
 *                    also defense_by_target so the card shows MDEF for an all-MP target), "beaded" (Beaded Weapon: which weapon).
 *   monk_pay         (RESOLVE) the GM re-checks the plan against the live beads and spends them (store op spend / beaded).
 *                    MP is the consume_resource row after it (VAR_MK_MP).
 *   monk_anim        (RESOLVE) the approved take (monk-anim.js); its gate lands the rows after it.
 *   monk_resolve     (RESOLVE) renewal grants / Spirit Shot damage (typeless, ignores Resistances; HP beads vs DEF, MP beads
 *                    vs MDEF, one roll) / Beaded Weapon's weapon overlay + display effect.
 *   monk_fortress    Spiritual Fortress, one row three windows: the apply click (previewFortress: the split, stored as
 *                    mk_fort on the reaction's payload), the card mutation (card-mutations.js: a flat cut per target before
 *                    affinities), RESOLVE (here: spend the beads + MP, play the take).
 *   monk_turn_start  (turn_start force row on Soul Beads) +2 Resolve after the first release; the loadout unlocks.
 *   monk_turn_end    (turn_end force row on Soul Beads) the loadout locks.
 * The player picks which beads go (the spend panel returns pick { core, resolve }, user 12-22, replacing mk-order); sims and
 * auto paths spend Core first. Every bead costs 2 MP except Beaded Weapon (40 MP, the skill's cost).
 */
import * as R from "./monk-rules.js";
import { skillsOf, stateOf, levelOf, op as storeOp, skillItem, isMonk, viewOf, limitOf, curMp, MOD } from "./monk-store.js";

const TAG = "[FU Monk]";
const SE = () => import("../battle-director/skill-effects.js");
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
/** read-only view of the chain vars (a reaction's RESOLVE payload is a frozen snapshot) */
const peekVars = (ctx) => ctx?.payload?._chainVars ?? {};
const paidFortress = new WeakSet();   // one spend per accepted Spiritual Fortress, keyed on its (frozen) chain vars
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const dCombatOf = (ctx) => ctx?.dCombat ?? ctx?.director?.dCombat ?? null;
const num = (x, d = 0) => { const n = Number(x); return Number.isFinite(n) ? n : d; };
const tokDoc = (u) => { try { return u ? fromUuidSync(u) : null; } catch { return null; } };
const uuidOf = (t) => (typeof t === "string" ? t : t?.document?.uuid ?? t?.uuid ?? t?.tokenUuid ?? null);

// ── who is who on the field ──────────────────────────────────────────────
const activeDirector = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
/** The battle's combatants (Battle Director's own list, else game.combat) → [{ doc, actor, side, defeated }] */
export function combatTokens() {
  const d = activeDirector(), raw = d?.dCombat?.combatants ?? d?.combatants ?? null;
  const list = raw ? (Array.isArray(raw) ? raw : [...(raw.contents ?? raw)]) : [];
  if (list.length) return list.filter((c) => c?.tokenDoc && c?.actorDoc).map((c) => ({ doc: c.tokenDoc, actor: c.actorDoc, side: c.side ?? (Number(c.disposition) === -1 ? "enemy" : "party"), defeated: !!c.defeated }));
  const out = [];
  for (const c of game.combat?.combatants ?? []) { const doc = c.token; if (doc && c.actor) out.push({ doc, actor: c.actor, side: Number(doc.disposition) === -1 ? "enemy" : "party", defeated: !!c.defeated }); }
  return out;
}
const hpOf = (a) => num(a?.system?.props?.current_hp, 1);
const sideOf = (actor) => combatTokens().find((x) => x.actor === actor || x.actor?.uuid === actor?.uuid)?.side ?? (actor?.hasPlayerOwner ? "party" : "enemy");
/** The Monk's side, living (the Monk included). */
export function partyOf(actor) { const s = sideOf(actor); return combatTokens().filter((x) => x.side === s && !x.defeated && hpOf(x.actor) > 0); }
export function enemiesOf(actor) { const s = sideOf(actor); return combatTokens().filter((x) => x.side !== s && !x.defeated && hpOf(x.actor) > 0); }
export function tokenOf(actor) {
  const hit = combatTokens().find((x) => x.actor === actor || x.actor?.uuid === actor?.uuid);
  return hit?.doc ?? actor?.getActiveTokens?.(true, true)?.[0] ?? null;
}

// ── the panel ask ────────────────────────────────────────────────────────
export function baseSpec(actor, mode, extra = {}) {
  const p = actor?.system?.props ?? {};
  return { mode, actorUuid: actor.uuid, name: actor.name, img: actor.img, view: viewOf(actor), mp: num(p.current_mp), maxMp: num(p.max_mp, num(p.current_mp)), level: levelOf(actor), ...extra };
}
const targetRow = (u, monk) => {
  const d = tokDoc(u), a = d?.actor ?? null, p = a?.system?.props ?? {};
  return { tokenUuid: u, actorUuid: a?.uuid ?? null, name: d?.name ?? a?.name ?? "?", img: d?.texture?.src ?? a?.img ?? "", face: a?.img ?? d?.texture?.src ?? "", hp: num(p.current_hp), maxHp: num(p.max_hp), mp: num(p.current_mp), maxMp: num(p.max_mp), self: !!a && !!monk && (a === monk || a.uuid === monk.uuid) };
};

const propNum = (a, keys) => { const p = a?.system?.props ?? {}; for (const k of keys) { const n = Number(p[k]); if (Number.isFinite(n)) return n; } return 0; };
/** A foe's DEF / M.DEF for the spend summary, only once the party has Studied it (the action card's own gate, heal-warning.js). */
async function defsOf(u, monk) {
  const d = tokDoc(u), a = d?.actor;
  if (!a) return { def: null, mdef: null };
  let known = true;
  try {
    const { speciesKnown } = await import("../battle-director/heal-warning.js");
    known = speciesKnown({ casterDisposition: Number(tokenOf(monk)?.disposition ?? 1), targetDisposition: Number(d.disposition),
      uuids: [d.actorId ? `Actor.${d.actorId}` : null, a.uuid].filter(Boolean), enc: globalThis.FUCompanion?.api?.encyclopedia });
  } catch { known = true; }
  return known ? { def: propNum(a, ["defense", "current_def", "def"]), mdef: propNum(a, ["magic_defense", "current_mdef", "mdef"]) } : { def: null, mdef: null };
}
/** The beads the panel says were clicked → { core, resolve } or null (auto: Core first). Refused when it no longer fits. */
function pickOf(res, st, beads) {
  const p = res?.pick;
  if (!p || typeof p !== "object") return { pick: null };
  const pick = { core: Math.max(0, Math.trunc(num(p.core))), resolve: Math.max(0, Math.trunc(num(p.resolve))) };
  if (pick.core + pick.resolve !== beads || pick.core > num(st.core) || pick.resolve > num(st.resolve)) return { bad: true };
  return { pick };
}

/** The computer's pick (sims / no human). Test seam: __FU_MONK_TEST_PLAN = { renewal|shot|fortress|beaded: result | [results] }. */
export function autoPlan(spec) {
  const forced = globalThis.__FU_MONK_TEST_PLAN?.[spec.mode];
  if (forced !== undefined) {
    const p = Array.isArray(forced) ? forced.shift() : forced;
    if (p !== undefined) {
      const out = JSON.parse(JSON.stringify(p ?? null));
      // a forced split may name targets by index ("#0") so a check needs no token uuids
      if (out?.split) for (const s of out.split) if (/^#\d+$/.test(String(s.tokenUuid))) s.tokenUuid = spec.targets?.[Number(String(s.tokenUuid).slice(1))]?.tokenUuid ?? s.tokenUuid;
      return out;
    }
  }
  const v = spec.view ?? {}, avail = num(v.core) + num(v.resolve);
  const beads = Math.min(avail, Math.floor(num(spec.mp) / R.MP_PER_BEAD));
  const tg = spec.targets ?? [];
  if (spec.mode === "beaded") return spec.weapons?.[0] ? { weaponId: spec.weapons[0].id } : null;
  if (spec.mode === "clarity") return null;
  if (!beads || !tg.length) return null;
  if (spec.mode === "fortress") return { split: [{ tokenUuid: tg[0].tokenUuid, n: beads }] };
  if (spec.mode === "shot") return { split: [{ tokenUuid: tg[0].tokenUuid, hp: beads, mp: 0 }] };
  // renewal: round-robin over the hurt ones (HP), the first one alone if nobody is hurt
  const hurt = tg.filter((t) => t.hp < t.maxHp).slice(0, 3);
  const pool = hurt.length ? hurt : tg.slice(0, 1);
  const split = pool.map((t) => ({ tokenUuid: t.tokenUuid, hp: 0, mp: 0 }));
  for (let i = 0; i < beads; i++) split[i % split.length].hp += 1;
  return { split };
}

/** Ask the Monk's player (remotePick racer), or open locally (GM-run Monk), or auto (sims). */
export async function askPanel(spec, ctx) {
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk(ctx)) return autoPlan(spec);
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({ channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.MONK_BEADS, onTimeoutValue: null, spec });
  }
  const { openBeadPanel } = await import("./monk-panel.js");
  return await openBeadPanel({ spec, mirror: true });
}

/** Equipped weapons → [{ id, name, img, range, hand, category }] */
export function weaponsOf(actor) {
  const items = actor?.items?.contents ?? [...(actor?.items ?? [])];
  return items.filter((i) => String(i.system?.props?.item_type ?? "").toLowerCase() === "weapon" && i.system?.props?.isEquipped === true)
    .map((i, k) => ({ id: i.id, name: i.name, img: i.img, range: /rang/i.test(String(i.system?.props?.weapon_range ?? "Melee")) ? "Ranged" : "Melee",
      hand: k === 0 ? "main" : "off", category: String(i.system?.props?.category ?? i.system?.props?.weapon_type ?? "") }));
}

const MODES = new Set(["renewal", "shot", "beaded"]);
// ── monk_split (capture) ─────────────────────────────────────────────────
export async function runSplit(row, ctx) {
  const v = vars(ctx);
  if (v.mk_plan) return { ok: true, kind: "monk_split", applied: [], reused: true };
  const mode = String(row.monk_mode ?? "").trim().toLowerCase();
  const actor = ctx.reactorActor;
  const clear = () => { for (const k of ["mk_plan", "mk_n", "mk_mp", "defense_by_target"]) delete v[k]; };
  const no = (msg, reason) => { if (msg) ui.notifications?.warn(msg); clear(); return { ok: true, kind: "monk_split", applied: [], reason, abort: true }; };
  if (!actor || !MODES.has(mode)) return { ok: false, kind: "monk_split", reason: "bad-row", abort: true };
  const st = stateOf(actor);
  if (!st.active) return no("Soul Beads only exist in a battle.", "no-beads");
  const view = viewOf(actor), avail = R.total(st), mp = curMp(actor);
  if (mode === "beaded") {
    if (!view.full) return no(`Beaded Weapon needs a full set of Soul Beads (${avail} / ${view.limit}).`, "not-full");
    const weapons = weaponsOf(actor);
    if (!weapons.length) return no("Beaded Weapon: equip a weapon first.", "no-weapon");
    // one equipped weapon → that one; more → the engine option menu (monk-clarity.js), never the Bead panel
    const pickId = await (await import("./monk-clarity.js")).pickBeadedWeapon(actor, weapons, ctx);
    const w = weapons.find((x) => x.id === pickId);
    if (!w) return no(null, "cancelled");
    v.mk_plan = JSON.stringify({ mode, weaponId: w.id, weaponName: w.name, range: w.range, category: w.category });
    v.mk_n = view.limit; v.mk_mp = 0;
    return { ok: true, kind: "monk_split", applied: [], value: w.id };
  }
  if (avail < 1) return no("You have no Soul Beads to release.", "empty");
  if (mp < R.MP_PER_BEAD) return no(`Not enough MP (${R.MP_PER_BEAD} a bead).`, "no-mp");
  const uuids = [...new Set((ctx.actionTargetUuids ?? []).map(uuidOf).filter(Boolean))];
  if (!uuids.length) return no("Pick a target first.", "no-targets");
  const sk = skillsOf(actor);
  const targets = uuids.map((u) => targetRow(u, actor));
  const perBead = mode === "renewal" ? R.renewalPerBead(levelOf(actor)) : R.shotPerBead(sk.shot);
  const maxTargets = mode === "renewal" ? 3 : 99;
  // enemies: no numbers for players (spec contract)
  // (the spend summary shows a foe's DEF / M.DEF only once it is Studied, like the action card)
  const specTargets = mode === "shot" ? await Promise.all(targets.map(async ({ tokenUuid, actorUuid, name, img, face }) => ({ tokenUuid, actorUuid, name, img, face, ...(await defsOf(tokenUuid, actor)) }))) : targets;
  const res = await askPanel(baseSpec(actor, mode, { perBead, maxTargets, targets: specTargets }), ctx);
  if (!res) return no(null, "cancelled");
  const chk = R.checkSplit(res.split, { avail, mp, allowed: uuids, maxTargets, kind: "hpmp" });
  if (!chk.ok) return no(`${mode === "renewal" ? "Soul Renewal" : "Spirit Shot"}: ${chk.error}`, "invalid");
  const pk = pickOf(res, st, chk.beads);
  if (pk.bad) return no("Your Soul Beads changed. Pick the beads again.", "invalid");
  v.mk_plan = JSON.stringify({ mode, split: chk.split, beads: chk.beads, perBead, ...(pk.pick ? { pick: pk.pick } : {}) });
  v.mk_n = chk.beads; v.mk_mp = chk.mp;
  // The action card's standard Damage / Restore panel + Result rows (action-card.js applyCardDamagePreview; display only).
  v.card_damage_preview = JSON.stringify({
    kind: mode === "renewal" ? "restore" : "damage", perUnit: perBead, unitLabel: "per Bead", element: "elementless", fixedBy: "Soul Beads",
    rows: chk.split.map((s) => {
      const t = targets.find((x) => x.tokenUuid === s.tokenUuid) ?? {};
      const mpRow = !(num(s.hp) > 0) && num(s.mp) > 0;
      return { tokenUuid: s.tokenUuid, actorUuid: t.actorUuid ?? null, name: t.name ?? "?", img: t.img ?? "",
        amount: (mpRow ? num(s.mp) : num(s.hp)) * perBead, resource: mpRow ? "mp" : "hp",
        resourceCur: mpRow ? t.mp : t.hp, resourceMax: mpRow ? t.maxMp : t.maxHp };
    }),
  });
  if (mode === "shot") {
    // the card's hit line per target: an all-MP target is rolled against its Magic Defense
    const by = {};
    for (const s of chk.split) by[s.tokenUuid] = s.hp > 0 ? "def" : "mdef";
    v.defense_by_target = JSON.stringify(by);
  }
  console.log(TAG, `${actor.name}: ${mode} — ${chk.beads} bead(s), ${chk.mp} MP`, chk.split.map((s) => `${targets.find((t) => t.tokenUuid === s.tokenUuid)?.name}:${s.hp}hp/${s.mp}mp`).join(" "));
  return { ok: true, kind: "monk_split", applied: [], value: chk.beads };
}

/** one token uuid per bead (the orbit flies each bead to its target) */
const beadTargets = (split) => (Array.isArray(split) ? split.flatMap((s) => Array(Math.max(0, num(s?.hp) + num(s?.mp) + num(s?.n))).fill(String(s?.tokenUuid ?? ""))).filter(Boolean) : []);

// ── monk_pay ─────────────────────────────────────────────────────────────
export async function runPay(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.mk_plan), actor = ctx.reactorActor;
  if (!plan || !actor) return { ok: false, kind: "monk_pay", reason: "no-plan", abort: true };
  if (v.mk_done) return { ok: true, kind: "monk_pay", applied: [], reused: true };
  const before = stateOf(actor);
  if (plan.mode === "beaded") {
    const res = await storeOp(actor, "beaded", { weaponId: plan.weaponId, weaponName: plan.weaponName });
    if (!res?.ok) { ui.notifications?.warn(`Beaded Weapon: ${res?.reason === "not-full" ? "your bead string is no longer full" : res?.reason ?? "failed"}.`); return { ok: false, kind: "monk_pay", reason: res?.reason ?? "failed", abort: true }; }
    v.mk_done = JSON.stringify({ kinds: "c".repeat(before.core) + "r".repeat(before.resolve), n: R.total(before) });
    return { ok: true, kind: "monk_pay", applied: [] };
  }
  if (curMp(actor) < num(v.mk_mp)) { ui.notifications?.warn(`Not enough MP (${v.mk_mp} needed).`); return { ok: false, kind: "monk_pay", reason: "no-mp", abort: true }; }
  const res = await storeOp(actor, "spend", { n: plan.beads, why: plan.mode, to: beadTargets(plan.split), pick: plan.pick ?? null });
  if (!res?.ok) { ui.notifications?.warn(`Your Soul Beads changed (${res?.reason ?? "failed"}).`); return { ok: false, kind: "monk_pay", reason: res?.reason ?? "failed", abort: true }; }
  v.mk_done = JSON.stringify({ kinds: res.kinds ?? "", n: plan.beads });
  return { ok: true, kind: "monk_pay", applied: [] };
}

// ── Spirit Shot: which bead groups land (one roll, DEF for HP beads, MDEF for MP beads) ─────────
function shotVerdicts(ctx, plan) {
  const ar = ctx.actionResult ?? ctx.payload?.actionResult ?? null;
  const roll = ar?.roll ?? null;
  const targets = Array.isArray(ar?.targets) ? ar.targets : [];
  const per = Array.isArray(ar?.perTargetResults) ? ar.perTargetResults : [];
  const out = {};
  for (const s of plan.split ?? []) {
    const i = targets.findIndex((t) => t?.tokenUuid === s.tokenUuid);
    const t = i >= 0 ? targets[i] : null;
    if (!roll || !t) { out[s.tokenUuid] = { hpHit: true, mpHit: true }; continue; }   // no check data (a free cast): every bead lands
    const h = R.shotHits({ total: num(roll.total), isCrit: !!roll.isCrit, isFumble: !!roll.isFumble, def: num(t.defense), mdef: num(t.magicDefense) });
    // the Battle Director's own verdict for the defense this target was rolled against wins (Invoke, reactions that move the roll)
    const bd = per[i]?.hit;
    if (typeof bd === "boolean") { if (s.hp > 0) h.hpHit = bd; else h.mpHit = bd; }
    out[s.tokenUuid] = h;
  }
  return out;
}

// ── monk_anim ────────────────────────────────────────────────────────────
const TAKE_OF = { renewal: "mk_renewal", shot: "mk_shot", beaded: "mk_beaded" };
function wpnOf(plan) { const c = `${plan.category ?? ""} ${plan.weaponName ?? ""}`.toLowerCase(); return /bow|firearm|gun|thrown|arrow/.test(c) ? "Bow" : /heavy|axe|hammer|mace|flail/.test(c) ? "Heavy" : /spear|lance|polearm|pike/.test(c) ? "Spear" : "Sword"; }
export async function runAnim(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.mk_plan), done = parse(v.mk_done), actor = ctx.reactorActor;
  if (!plan || !done || !actor) return { ok: true, kind: "monk_anim", skipped: true };
  const m = TAKE_OF[plan.mode];
  const skill = skillItem(actor, plan.mode) ?? ctx.skill ?? null;
  if (!skill?.flags?.[MOD]?.animSolo && !skill?.system?.props?.animation_script) return { ok: true, kind: "monk_anim", skipped: true, reason: "no-script" };
  const lim = limitOf(actor), sk = skillsOf(actor);
  let take, uuids = [];
  if (plan.mode === "beaded") {
    // the free attack after it is a real Attack with its own animation: the take is the bead lock only (atk false)
    take = { m, n: done.n, lim, kinds: done.kinds, wpn: wpnOf(plan), atk: false };
  } else {
    uuids = plan.split.map((s) => s.tokenUuid);
    const hits = plan.mode === "shot" ? shotVerdicts(ctx, plan) : null;
    v.mk_hits = hits ? JSON.stringify(hits) : "";
    take = { m, n: plan.beads, lim, kinds: done.kinds, sl: plan.mode === "shot" ? sk.shot : undefined, targets: uuids,
      split: plan.split.map((s) => (hits ? { hp: s.hp, mp: s.mp, hpHit: !!hits[s.tokenUuid]?.hpHit, mpHit: !!hits[s.tokenUuid]?.mpHit } : { hp: s.hp, mp: s.mp })) };
  }
  return playTake(take, skill, uuids, ctx, "monk_anim");
}
async function playTake(take, skill, uuids, ctx, kind) {
  const table = { mkanimx: { effect_label: "mkanimx", effect_kind: "play_animation", action_ref: `${skill.uuid}#${JSON.stringify(take)}`, target_ref: "action_targets" } };
  const { applyEffectByLabel } = await SE();
  const inner = { director: ctx.director ?? null, dCombat: dCombatOf(ctx), reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill,
    payload: { _chainVars: { ...peekVars(ctx) } }, runtimeEffectTable: table, effect_table: table, actionTargetUuids: uuids, hitActionTargetUuids: uuids,
    sourceLabel: skill.name, sourceUuid: skill.uuid, menuPicks: ctx.menuPicks ?? null };
  try {
    const res = await applyEffectByLabel("mkanimx", inner);
    if (inner.pendingAnimations?.length) { if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = []; ctx.pendingAnimations.push(...inner.pendingAnimations); }
    return { ok: true, kind, take: take.m, played: !!res?.played };
  } catch (err) { console.warn(TAG, "animation threw (the effect still lands)", err); return { ok: true, kind, played: false }; }
}

// ── rows ─────────────────────────────────────────────────────────────────
async function applyRows(rows, ctx, { skill = null, sourceLabel = "Soul Beads" } = {}) {
  const { applyEffectByLabel } = await SE();
  const table = {}; for (const r of rows) table[r.effect_label] = r;
  const out = [];
  for (const r of rows) {
    const uuids = r._to ?? [];
    try {
      const res = await applyEffectByLabel(r.effect_label, {
        director: ctx.director ?? null, dCombat: dCombatOf(ctx), reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill,
        payload: { _chainVars: { ...(ctx.payload?._chainVars ?? {}) } }, runtimeEffectTable: table, effect_table: table,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: skill?.uuid ?? null, remotePrompt: ctx.remotePrompt ?? null,
      });
      out.push({ label: r.effect_label, ok: !!res?.ok });
    } catch (e) { console.warn(TAG, `row ${r.effect_label} threw`, e); out.push({ label: r.effect_label, ok: false }); }
  }
  return out;
}
/** Soul Renewal / Spirit Shot as ordinary rows (grant / deal_damage): affinities, VFX, ledger and reactions work as usual. */
export function rowsFor(plan, { sl = 1, hits = null } = {}) {
  const rows = [];
  const add = (r) => rows.push({ effect_label: `mkx${rows.length}`, target_ref: "action_targets", ...r });
  for (const s of plan.split ?? []) {
    if (plan.mode === "renewal") {
      if (s.hp > 0) add({ effect_kind: "grant", grant_resource: "hp", grant_amount: String(s.hp * plan.perBead), _to: [s.tokenUuid] });
      if (s.mp > 0) add({ effect_kind: "grant", grant_resource: "mp", grant_amount: String(s.mp * plan.perBead), _to: [s.tokenUuid] });
    } else if (plan.mode === "shot") {
      const h = hits?.[s.tokenUuid] ?? { hpHit: true, mpHit: true };
      // typeless (decision mk-element), ignores Resistances: no affinity step at all
      const base = { effect_kind: "deal_damage", damage_element: "elementless", damage_ignore_affinity: true, damage_cause: "damage", _to: [s.tokenUuid] };
      if (s.hp > 0 && h.hpHit) add({ ...base, damage_amount: String(s.hp * R.shotPerBead(sl)) });
      if (s.mp > 0 && h.mpHit) add({ ...base, damage_amount: String(s.mp * R.shotPerBead(sl)), damage_resource: "mp" });
    }
  }
  return rows;
}

// ── monk_resolve ─────────────────────────────────────────────────────────
export async function runResolve(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.mk_plan), done = parse(v.mk_done), actor = ctx.reactorActor;
  if (!plan || !done || !actor) return { ok: false, kind: "monk_resolve", reason: "not-paid" };
  const skill = skillItem(actor, plan.mode) ?? ctx.skill ?? null;
  if (plan.mode === "beaded") {
    const { stampBeaded } = await import("./monk-passives.js");
    const ok = await stampBeaded(actor, plan);
    return { ok, kind: "monk_resolve", applied: [], weapon: plan.weaponName };
  }
  const hits = plan.mode === "shot" ? (parse(v.mk_hits) || shotVerdicts(ctx, plan)) : null;
  const rows = rowsFor(plan, { sl: skillsOf(actor).shot, hits });
  const applied = await applyRows(rows, ctx, { skill, sourceLabel: skill?.name ?? "Soul Beads" });
  return { ok: true, kind: "monk_resolve", applied, hits };
}

// ── Spiritual Fortress ───────────────────────────────────────────────────
/** The apply click (skill-effects previewReactionMenu): the split. → { ok, abort?, split } and mk_fort in the chain vars. */
export async function previewFortress(row, ctx) {
  const v = vars(ctx), actor = ctx.reactorActor;
  if (v.mk_fort) return { ok: true, reused: true };
  const st = stateOf(actor);
  if (!actor || !st.active || R.total(st) < 1) { ui.notifications?.warn("You have no Soul Beads to release."); return { ok: false, abort: true }; }
  const mp = curMp(actor);
  if (mp < R.MP_PER_BEAD) { ui.notifications?.warn(`Not enough MP (${R.MP_PER_BEAD} a bead).`); return { ok: false, abort: true }; }
  const p = ctx.payload ?? {};
  const mine = sideOf(actor);
  const raw = [...new Set((p.targetTokenUuids ?? p.targets ?? ctx.actionTargetUuids ?? []).map(uuidOf).filter(Boolean))];
  // The live card (director actionResult): who is really hit and for how much. A missed creature takes nothing, so it is
  // not offered. Payload `sourceActorUuid` on this trigger is the SUBJECT (the Monk), never the attacker.
  const ar = arOf(ctx);
  const rowOf = (u) => (Array.isArray(ar?.perTargetResults) ? ar.perTargetResults.find((r) => r?.tokenUuid === u) : null) ?? null;
  const uuids = raw.filter((u) => { const a = tokDoc(u)?.actor; const r = rowOf(u); return a && (sideOf(a) === mine) && !(r && r.hit === false); });
  if (!uuids.length) return { ok: false, abort: true };
  const sk = skillsOf(actor), perBead = R.fortressPerBead(sk.fortress);
  let attackerName = ar?.attacker?.name ?? "";
  if (!attackerName) { try { attackerName = (p.attackerActorUuid ? fromUuidSync(p.attackerActorUuid)?.name : null) ?? p.attackerActor?.name ?? ""; } catch { attackerName = ""; } }
  const incoming = { attackerName, actionName: ar?.skillName ?? p.sourceSkillName ?? p.actionName ?? "", element: ar?.damageType ?? p.damageType ?? p.element ?? null };
  const targets = uuids.map((u) => {
    const r = rowOf(u);
    if (r) return { ...targetRow(u, actor), damage: Math.max(0, Number(r.damage) || 0), raw: Math.max(0, Number(r.rawDamage ?? r.damage) || 0), aff: r.affinity ?? null };
    const d = u === uuidOf(p.subjectTokenUuid) ? Number(p.incomingDamage) : NaN;
    return { ...targetRow(u, actor), damage: Number.isFinite(d) ? Math.max(0, d) : incomingOf(p, u) };
  });
  const res = await askPanel(baseSpec(actor, "fortress", { perBead, maxTargets: 3, incoming, targets }), ctx);
  if (!res) return { ok: false, abort: true };
  const chk = R.checkSplit(res.split, { avail: R.total(st), mp, allowed: uuids, maxTargets: 3, kind: "n" });
  if (!chk.ok) { ui.notifications?.warn(`Spiritual Fortress: ${chk.error}`); return { ok: false, abort: true }; }
  const pk = pickOf(res, st, chk.beads);
  if (pk.bad) { ui.notifications?.warn("Spiritual Fortress: your Soul Beads changed. Pick the beads again."); return { ok: false, abort: true }; }
  v.mk_fort = JSON.stringify(chk.split); v.mk_per = perBead; v.mk_n = chk.beads; v.mk_mp = chk.mp;
  if (pk.pick) v.mk_pick = JSON.stringify(pk.pick);
  return { ok: true, split: chk.split, beads: chk.beads, perBead };
}
/** The action on the card right now (the director's actionResult), or null. */
function arOf(ctx) {
  try { return ctx?.director?.ctx?.actionResult ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.ctx?.actionResult ?? null; } catch { return null; }
}
/** The damage a creature is about to take from the incoming action (the reaction payload's per-target rows), or null. */
function incomingOf(p, u) {
  const lists = [p?.perTargetResults, p?.actionResult?.perTargetResults, p?.perTargets, p?.targetResults];
  const tg = [p?.targets, p?.actionResult?.targets];
  for (let li = 0; li < lists.length; li++) {
    const L = lists[li];
    if (!Array.isArray(L)) continue;
    for (let i = 0; i < L.length; i++) {
      const r = L[i], id = r?.tokenUuid ?? (Array.isArray(tg[li > 1 ? 0 : li]) ? uuidOf(tg[li > 1 ? 0 : li][i]) : null);
      if (id !== u) continue;
      const d = Number(r?.damage ?? r?.amount ?? r?.finalDamage);
      if (Number.isFinite(d)) return Math.max(0, d);
    }
  }
  return null;
}
/** RESOLVE: spend the beads + MP, play the take. The cut itself is the card mutation (card-mutations.js). */
export async function runFortress(row, ctx) {
  const v = peekVars(ctx), actor = ctx.reactorActor;
  const split = parse(v.mk_fort);
  if (!actor || !Array.isArray(split) || !split.length) return { ok: true, kind: "monk_fortress", skipped: true, reason: "no-split" };
  if (paidFortress.has(v)) return { ok: true, kind: "monk_fortress", reused: true };
  paidFortress.add(v);
  const beads = R.splitTotal(split), mp = R.mpFor(beads);
  const res = await storeOp(actor, "spend", { n: beads, why: "fortress", to: beadTargets(split), pick: parse(v.mk_pick) });
  if (!res?.ok) { console.warn(TAG, `Spiritual Fortress: the beads changed (${res?.reason})`); return { ok: false, kind: "monk_fortress", reason: res?.reason ?? "spend-failed" }; }
  try { await actor.update({ "system.props.current_mp": Math.max(0, curMp(actor) - mp) }); } catch (e) { console.warn(TAG, "Spiritual Fortress MP", e); }
  const skill = skillItem(actor, "fortress") ?? ctx.skill ?? null;
  if (skill?.flags?.[MOD]?.animSolo) {
    const uuids = split.map((s) => s.tokenUuid);
    await playTake({ m: "mk_fortress", n: beads, lim: limitOf(actor), kinds: res.kinds ?? "", targets: uuids, split: split.map((s) => ({ n: s.n })) }, skill, uuids, ctx, "monk_fortress");
  }
  return { ok: true, kind: "monk_fortress", applied: [], beads, mp };
}

// ── turn start / end (Soul Beads force rows) ─────────────────────────────
export async function runTurnStart(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor || !isMonk(actor)) return { ok: true, kind: "monk_turn_start", skipped: true };
  const dc = dCombatOf(ctx);
  if (!stateOf(actor).active) await storeOp(actor, "start", { combatId: dc?.id ?? game.combat?.id ?? null });
  const turnKey = `${dc?.id ?? game.combat?.id ?? "x"}:${dc?.round ?? game.combat?.round ?? 0}:${dc?.turn ?? dc?.turnIndex ?? game.combat?.turn ?? 0}`;
  const res = await storeOp(actor, "tick", { turnKey });
  if (res?.gained) console.log(TAG, `${actor.name}: +${res.gained} Resolve bead(s)${res.newPair ? " (a new pair)" : ""}`);
  // Clarity: choose a benefit for each pair waiting for one (the engine option menu, monk-clarity.js)
  let picks = 0;
  try { picks = await (await import("./monk-clarity.js")).runClarityPicks(actor, ctx); } catch (e) { console.warn(TAG, "Clarity pick failed", e); }
  return { ok: !!res?.ok, kind: "monk_turn_start", applied: [], gained: res?.gained ?? 0, picks };
}
export async function runTurnEnd(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor || !isMonk(actor) || !stateOf(actor).active) return { ok: true, kind: "monk_turn_end", skipped: true };
  const res = await storeOp(actor, "turnEnd", {});
  return { ok: !!res?.ok, kind: "monk_turn_end", applied: [] };
}
