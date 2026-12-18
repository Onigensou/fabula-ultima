/**
 * Chanter — Magichant's chain (effect kinds wired in skill-effects.js EFFECT_KIND_DISPATCH).
 * ---------------------------------------------------------------------------
 *   chanter_compose  (pre_activate CAPTURE) asks the singer for a verse (Verse composer, or the computer in a sim) and
 *                    stores it: mc_plan (JSON {volume,key,tone,chord}), mc_vol 1/2/3, mc_mp, mc_fp. One verse per turn.
 *                    Cancel = back to the Action Menu.
 *   chanter_sing     (RESOLVE, after the targeting + MP/FP rows) the verse on its targets, then the after-verse skills:
 *                    Sound Barrier, Power Chord, Theme Song (start / end), Resonance, Vibrato.
 *   chanter_theme_start / chanter_res_rally / chanter_res_echo / chanter_noop — the prompt options' rows.
 * Everything lands as ordinary rows through applyEffectByLabel with a runtime table (immunities, affinities, ticks, VFX,
 * the log all work as usual). Key-typed AEs are code-built templates (ctx.runtimeAeTemplates).
 */
import * as R from "./chanter-rules.js";

const TAG = "[FU Chanter]";
const NS = R.NS;
const SE = () => import("../battle-director/skill-effects.js");
const vars = (ctx) => { if (!ctx.payload) ctx.payload = {}; if (!ctx.payload._chainVars) ctx.payload._chainVars = {}; return ctx.payload._chainVars; };
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? null); } catch { return null; } };
const itemOf = (actor, name) => (actor?.items?.contents ?? [...(actor?.items ?? [])]).find((i) => i.name === name) ?? null;
const combatKey = (ctx) => String(ctx?.dCombat?.combatId ?? ctx?.director?.dCombat?.combatId ?? game.combat?.id ?? "scene");
export const TARGET_LABEL = { 1: "mc_low", 2: "mc_med", 3: "mc_high" };
/** The turn being played (round + who acts + which of their turns): "one verse per turn" counts per TURN, so a free
 *  verse on an ally's turn (Glowstick) still works after the singer sang on their own (user 2026-12-18). */
export function turnKey(ctx) {
  const dc = ctx?.dCombat ?? ctx?.director?.dCombat ?? null;
  if (dc) { const c = dc.current ?? null; return `${combatKey(ctx)}:${dc.round ?? 0}:${c?.actorId ?? c?.tokenUuid ?? c?.name ?? ""}:${c?.turnsRemaining ?? ""}`; }
  return `${game.combat?.id ?? "scene"}:${game.combat?.round ?? 0}:${game.combat?.turn ?? 0}`;
}

/** Themes playing on the singer's side (names of their keys), for the half-cost rule. */
export function sideThemeKeys(actor) {
  const tok = actor?.getActiveTokens?.()?.[0]?.document ?? null;
  const disp = tok?.disposition ?? 1;
  const out = [];
  for (const t of canvas?.scene?.tokens ?? []) {
    if (t.disposition !== disp || !t.actor) continue;
    const p = R.playingTheme(t.actor);
    if (p?.key) out.push(p.key);
  }
  return out;
}

/** What the composer needs (JSON-safe). */
export function verseSpec(actor) {
  const p = actor?.system?.props ?? {};
  const keys = R.keysOf(actor), tones = R.tonesOf(actor);
  return {
    title: "Sing a Verse", actorName: actor?.name ?? "", actorImg: actor?.img ?? "", actorUuid: actor?.uuid ?? null,
    keys, tones, allTones: [...R.TONES], bookKeys: Object.values(R.BOOK_KEYS),
    mp: Number(p.current_mp) || 0, fp: Number(p.current_fp) || 0,
    chord: !!itemOf(actor, "Power Chord"),
    chordText: String(itemOf(actor, "Power Chord")?.system?.props?.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    theme: R.themeOf(actor), playing: R.playingTheme(actor),
    themeKeys: sideThemeKeys(actor),
    calm: R.calmAmount(actor), frantic: R.franticAmount(actor),
    lv: Number(p.level) || 1,
    skills: {
      barrier: itemOf(actor, "Sound Barrier") ? Math.max(1, Number(itemOf(actor, "Sound Barrier").system?.props?.level) || 1) : 0,
      vibrato: !!itemOf(actor, "Vibrato"), resonance: !!itemOf(actor, "Resonance"), theme: !!itemOf(actor, "Theme Song"),
    },
    themeUsed: !!actor?.getFlag?.(NS, "chanter.themeUsed") && actor.getFlag(NS, "chanter.themeUsed") === String(game.combat?.id ?? "scene"),
    last: actor?.getFlag?.(NS, "chanter.lastVerse") ?? null,
  };
}

/** A verse the singer can't sing right now → reason, else "". */
export function verseProblem(spec, plan) {
  if (!plan) return "No verse.";
  if (!R.VOLUMES[plan.volume]) return "Pick a volume.";
  const key = spec.keys.find((k) => k.name === plan.key);
  if (!key) return "You don't know that key.";
  if (!spec.tones.includes(plan.tone)) return "You don't know that tone.";
  if (plan.chord && plan.chord !== "none" && (!spec.chord || plan.volume === "low")) return "Power Chord needs Medium or High volume.";
  const cost = R.verseCost({ volume: plan.volume, keyName: plan.key, chord: plan.chord ?? "none", themeKeys: spec.themeKeys });
  if (spec.mp < cost.mp) return `Not enough MP (${cost.mp}).`;
  if (spec.fp < cost.fp) return "No Fabula Point.";
  return "";
}

async function askVerse(spec, ctx) {
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk(ctx)) return R.autoVerse(spec);
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.CHANTER_VERSE, onTimeoutValue: null, spec,
    });
  }
  const { openComposer } = await import("./chanter-composer.js");
  return await openComposer({ spec, mirror: true });
}

// ── chanter_compose ──────────────────────────────────────────────────────
export async function runCompose(row, ctx) {
  const v = vars(ctx);
  if (v.mc_plan) return { ok: true, kind: "chanter_compose", applied: [], reused: true };
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "chanter_compose", reason: "no-actor", abort: true };
  const sungAe = (actor.effects?.contents ?? []).some((e) => !e.disabled && e.name === R.NAMES.sung);
  const sungTurn = actor.getFlag?.(NS, "chanter.lastVerse")?.turn ?? null;
  if (sungAe && (!sungTurn || sungTurn === turnKey(ctx))) {
    ui.notifications?.warn(`${actor.name} already sang a verse this turn.`);
    return { ok: true, kind: "chanter_compose", applied: [], reason: "one-per-turn", abort: true };
  }
  const spec = verseSpec(actor);
  if (!spec.keys.length || !spec.tones.length) {
    ui.notifications?.warn(`${actor.name} knows no ${spec.keys.length ? "tone" : "key"} yet. Learn one on the Songbook page.`);
    return { ok: true, kind: "chanter_compose", applied: [], reason: "nothing-known", abort: true };
  }
  const plan = await askVerse(spec, ctx);
  if (!plan) {
    for (const k of ["mc_plan", "mc_vol", "mc_mp", "mc_fp", ...CARD_VARS]) delete v[k];
    return { ok: true, kind: "chanter_compose", applied: [], reason: "cancelled", abort: true };
  }
  const bad = verseProblem(spec, plan);
  if (bad) { ui.notifications?.warn(bad); return { ok: true, kind: "chanter_compose", applied: [], reason: "invalid", abort: true }; }
  const cost = R.verseCost({ volume: plan.volume, keyName: plan.key, chord: plan.chord ?? "none", themeKeys: spec.themeKeys });
  v.mc_plan = JSON.stringify({ volume: plan.volume, key: plan.key, tone: plan.tone, chord: plan.chord ?? "none" });
  v.mc_vol = R.VOLUMES[plan.volume].n;
  v.mc_mp = cost.mp;
  v.mc_fp = cost.fp;
  fillCard(v, actor, plan, cost, spec);
  console.log(TAG, `${actor.name} composes ${plan.tone} ${plan.key} (${plan.volume}${plan.chord && plan.chord !== "none" ? `, Power Chord ${plan.chord}` : ""}) — ${cost.mp} MP${cost.half ? " (theme half)" : ""}`);
  return { ok: true, kind: "chanter_compose", applied: [], value: v.mc_vol };
}

// ── the action card (display only; user 2026-12-18): the title stays "Magichant"; the Effect, targets, cost and the
// Result rows show the verse that was composed (state-handlers COMPUTE seam card_desc / card_targets / card_fx / card_cost,
// as Ace of Cards). Damage rows go through previewEffectDamage (affinities); Calm's recovery shows as + rows.
const CARD_VARS = ["card_desc", "card_targets", "card_fx", "card_cost"];
function fillCard(v, actor, plan, cost, spec) {
  for (const k of CARD_VARS) delete v[k];
  const key = spec.keys.find((k) => k.name === plan.key);
  const vol = R.VOLUMES[plan.volume];
  if (!key || !vol) return;
  const B = (s) => `<strong>${s}</strong>`;
  const line = R.describeVerse(actor, { volume: plan.volume, key, tone: plan.tone })
    .replace(/\b(\d+)\b/g, (m) => B(m))
    .replace(/\b(Dazed|Shaken|Slow|Weak)\b/g, "@Status[$1]")
    .replace(new RegExp(`\\b${key.type}\\b`, "g"), `@Dmg[${R.Cap(key.type)}]`);
  const who = { low: "One creature", medium: "Every ally (not you)", high: "Every enemy" }[plan.volume];
  const parts = [`<p>${B(`${vol.name} · ${key.name} · ${plan.tone}`)}</p>`, `<p>${who}: ${line}</p>`];
  if (plan.chord && plan.chord !== "none") parts.push(`<p>${B("Power Chord")}: until the start of your next turn, you and every ally who can hear you score a critical on any doubles on an Accuracy Check.</p>`);
  v.card_desc = parts.join("");
  v.card_targets = `@${TARGET_LABEL[vol.n]}`;
  v.card_cost = `${cost.mp} MP${cost.fp ? " + 1 FP" : ""}`;
  if (plan.tone === "Frantic") v.card_fx = JSON.stringify([{ effect_kind: "deal_damage", damage_amount: String(R.franticAmount(actor)), damage_element: key.type, damage_cause: "damage" }]);
  else if (plan.tone === "Calm") v.card_fx = JSON.stringify([{ effect_kind: "grant", grant_resource: key.rec, grant_amount: String(R.calmAmount(actor)) }]);
}

// ── helpers ──────────────────────────────────────────────────────────────
async function uuidsOfRef(ref, ctx) {
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const r = await resolveTargetRef(ref, ctx);
  return (r?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean);
}
const actorOfTokenUuid = (u) => { try { const d = fromUuidSync(u); return d?.actor ?? d ?? null; } catch { return null; } };
const tokenUuidOf = (actor) => actor?.getActiveTokens?.()?.[0]?.document?.uuid ?? null;

/** Run runtime rows on these token uuids (one applyEffectByLabel per top-level label). */
async function runRows(rows, labels, uuids, ctx, { skill = null, templates = null, sourceLabel = "Magichant" } = {}) {
  const table = {};
  for (const r of rows) table[r.effect_label] = r;
  const { applyEffectByLabel } = await SE();
  const out = [];
  for (const label of labels) {
    try {
      const res = await applyEffectByLabel(label, {
        director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null,
        reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill: skill ?? ctx.skill ?? null,
        payload: { _chainVars: { ...(ctx.payload?._chainVars ?? {}) }, ...(ctx.payload?.actionIsFreeCast ? { actionIsFreeCast: true } : {}) },
        runtimeEffectTable: table, effect_table: table, runtimeAeTemplates: templates ?? undefined,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: (skill ?? ctx.skill)?.uuid ?? null,
        remotePrompt: ctx.remotePrompt ?? null, menuPicks: ctx.menuPicks ?? null,
      });
      out.push({ label, ok: !!res?.ok });
    } catch (e) { console.warn(TAG, `row ${label} threw`, e); out.push({ label, ok: false }); }
  }
  return out;
}

// ── chanter_sing ─────────────────────────────────────────────────────────
export async function runSing(row, ctx) {
  const v = vars(ctx);
  const plan = parse(v.mc_plan);
  const actor = ctx.reactorActor;
  if (!plan || !actor) return { ok: false, kind: "chanter_sing", reason: "no-plan" };
  const key = R.keysOf(actor).find((k) => k.name === plan.key);
  if (!key) return { ok: false, kind: "chanter_sing", reason: "unknown-key" };
  const templates = R.templatesFor(key);
  const vol = R.VOLUMES[plan.volume];
  let uuids = await uuidsOfRef(TARGET_LABEL[vol.n], ctx);
  const selfTok = tokenUuidOf(actor);
  // Calm restoring MP "has no effect on the character who sings it".
  if (plan.tone === "Calm" && key.rec === "mp") uuids = uuids.filter((u) => u !== selfTok && actorOfTokenUuid(u)?.id !== actor.id);
  const rows = R.toneRows(actor, key, plan.tone);
  const applied = uuids.length ? await runRows(rows, rows.map((r) => r.effect_label), uuids, ctx, { templates }) : [];
  // one verse per turn (gone at the singer's next turn start)
  await runRows([{ effect_label: "vx_sung", effect_kind: "apply_ae", ae_template_ref: R.NAMES.sung, ae_duplicate_mode: "replace", ae_lifetime_mode: "target_turn_start", ae_duration_rounds: "1", target_ref: "self" }], ["vx_sung"], [], ctx, { templates });
  try { await actor.setFlag(NS, "chanter.lastVerse", { ...plan, combat: combatKey(ctx), round: ctx.dCombat?.round ?? game.combat?.round ?? 0, turn: turnKey(ctx) }); } catch (e) { console.warn(TAG, "lastVerse flag", e); }
  console.log(TAG, `${actor.name} sings ${plan.tone} ${key.name} (${plan.volume}) on ${uuids.length} target(s)`);

  const after = await afterVerse(actor, plan, key, uuids, ctx, templates);
  return { ok: true, kind: "chanter_sing", applied, after };
}

async function afterVerse(actor, plan, key, uuids, ctx, templates) {
  const done = [];
  const selfTok = tokenUuidOf(actor);
  // Sound Barrier: after a Medium / High verse — physical damage you suffer −SL (before Affinities) until your next turn.
  if (plan.volume !== "low" && itemOf(actor, "Sound Barrier")) {
    await runRows([{ effect_label: "vx_barrier", effect_kind: "apply_ae", ae_template_ref: R.NAMES.barrier, ...R.UNTIL_MY_NEXT_TURN, target_ref: "self" }],
      ["vx_barrier"], [], ctx, { templates, skill: itemOf(actor, "Sound Barrier"), sourceLabel: "Sound Barrier" });
    done.push("barrier");
  }
  // Power Chord (paid in compose): you and every ally — any doubles on an Accuracy Check is a critical.
  if (plan.chord && plan.chord !== "none" && plan.volume !== "low") {
    await runRows([
      { effect_label: "vx_chord_team", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_self: false, mode: "all", auto_target: "skip", allow_empty: true, target_filter: "CUR_HP > 0" },
      { effect_label: "vx_chord", effect_kind: "apply_ae", ae_template_ref: R.NAMES.chord, ...R.UNTIL_MY_NEXT_TURN, target_ref: "vx_chord_team" },
    ], ["vx_chord"], [], ctx, { templates, skill: itemOf(actor, "Power Chord"), sourceLabel: "Power Chord" });
    done.push("chord");
  }
  // Theme Song: a verse in another key ends yours; a verse in its key may start it (once per conflict).
  const playing = R.playingTheme(actor);
  if (playing && playing.key.toLowerCase() !== key.name.toLowerCase()) { await endTheme(actor, "a verse in another key"); done.push("theme-end"); }
  const theme = R.themeOf(actor);
  const used = actor.getFlag(NS, "chanter.themeUsed") === combatKey(ctx);
  if (theme?.key && !R.playingTheme(actor) && !used && theme.key.toLowerCase() === key.name.toLowerCase()) {
    const r = await runRows([
      { effect_label: "th_ask", effect_kind: "open_action_menu", menu_title: "Theme Song", menu_subtitle: `Start "${theme.name}"?`, menu_pick_count: "1",
        menu_option_refs: "th_go, th_no", menu_option_labels: `Start ${theme.name}|Not now` },
      { effect_label: "th_go", effect_kind: "chanter_theme_start", menu_label: `Start ${theme.name}` },
      { effect_label: "th_no", effect_kind: "chanter_noop", menu_label: "Not now" },
    ], ["th_ask"], [], ctx, { skill: itemOf(actor, "Theme Song"), sourceLabel: "Theme Song" });
    done.push(`theme-ask:${r.map((x) => x.ok).join("")}`);
  }
  // Resonance: the verse touched an enemy, an arcane weapon is equipped → Rally or Echo (or neither).
  const res = itemOf(actor, "Resonance");
  if (res && uuids.length) {
    const myDisp = actor.getActiveTokens?.()?.[0]?.document?.disposition ?? 1;
    const foes = uuids.filter((u) => { const d = fromUuidSync(u); return d?.disposition != null && d.disposition !== myDisp && d.disposition !== 0; });
    const F = await import("../battle-director/skill-formulas.js");
    const arcane = Number(F.evaluateFormula("HAS_WEAPON_CATEGORY_ARCANE", F.buildSkillResolver({ actor, payload: {}, skill: res, round: 0 }), 0)) || 0;
    if (foes.length && arcane) {
      const sl = Math.max(1, Number(res.system?.props?.level) || 1);
      const r = await runRows([
        { effect_label: "rz_ask", effect_kind: "open_action_menu", menu_title: "Resonance", menu_subtitle: `${foes.length} enem${foes.length === 1 ? "y" : "ies"}, until your next turn`, menu_pick_count: "1",
          menu_option_refs: "rz_rally, rz_echo, rz_no", menu_option_labels: "Rally|Echo|Neither",
          menu_option_descriptions: `Your allies deal ${sl} extra damage to them.|You recover ${sl} MP each time one of them suffers damage.|` },
        { effect_label: "rz_rally", effect_kind: "chanter_res_rally", menu_label: "Rally" },
        { effect_label: "rz_echo", effect_kind: "chanter_res_echo", menu_label: "Echo" },
        { effect_label: "rz_no", effect_kind: "chanter_noop", menu_label: "Neither" },
      ], ["rz_ask"], foes, ctx, { skill: res, sourceLabel: "Resonance" });
      done.push(`resonance:${r.map((x) => x.ok).join("")}`);
    }
  }
  // Vibrato: after a Low / Medium verse, a free attack with an equipped weapon (HR 0).
  if (plan.volume !== "high" && itemOf(actor, "Vibrato")) {
    await runRows([{ effect_label: "vx_vibrato", effect_kind: "free_action", action_ref: "Attack", free_hr_as_zero: true,
      menu_label: "Vibrato", menu_description: "Vibrato: a free attack (High Roll counts as 0)." }], ["vx_vibrato"], [], ctx,
    { skill: itemOf(actor, "Vibrato"), sourceLabel: "Vibrato" });
    done.push("vibrato");
  }
  return done;
}

// ── Resonance options ────────────────────────────────────────────────────
const RES_DUR = { combat: null, rounds: 1, seconds: null, startRound: null, startTime: null, startTurn: null, turns: null };
const resTemplates = () => ({
  "Resonance Rally": { name: "Resonance Rally", img: R.ICON.resonance, transfer: false, disabled: false, changes: [], duration: { ...RES_DUR }, statuses: [], system: { tags: ["debuff"] },
    flags: { [NS]: { charges: 1, chargesMax: 1, category: "debuff" } } },
  "Rally Spotter": { name: "Rally Spotter", img: R.ICON.resonance, transfer: false, disabled: false, changes: [], duration: { ...RES_DUR }, statuses: [], system: { tags: [] },
    flags: { [NS]: { charges: 1, chargesMax: 1, category: "marker", hidden: true, uncleansable: true,
      reactionConfig: {
        reaction_config_table: { 0: { $deleted: false, reaction_effect_ref: "rly_dmg", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self",
          condition_formula: "TARGET_AE_COUNT_RESONANCE_RALLY > 0" } },
        effect_table: { 0: { $deleted: false, effect_label: "rly_dmg", effect_kind: "adjust_damage", damage_operation: "add", damage_amount: "SL", damage_stage: "outgoing" } },
      } } } },
  "Resonance Echo": { name: "Resonance Echo", img: R.ICON.resonance, transfer: false, disabled: false, changes: [], duration: { ...RES_DUR }, statuses: [], system: { tags: ["debuff"] },
    flags: { [NS]: { charges: 1, chargesMax: 1, category: "debuff",
      reactionConfig: {
        reaction_config_table: { 0: { $deleted: false, reaction_effect_ref: "ech_mp", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_source: "self",
          reaction_resource_filter: "hp", reaction_cause_filter: "damage" } },
        effect_table: { 0: { $deleted: false, effect_label: "ech_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: "SL", target_ref: "ae_applier" } },
      } } } },
});
const UNTIL = { ae_lifetime_mode: "", ae_duration_rounds: "1", ae_duplicate_mode: "replace" };
export async function runResRally(row, ctx) {
  // the marked enemies = this inner call's action targets; the spotters go on the singer's allies (not the singer)
  const foes = [...(ctx.actionTargetUuids ?? [])];
  const res = await runRows([
    { effect_label: "rly_mark", effect_kind: "apply_ae", ae_template_ref: "Resonance Rally", ...UNTIL, target_ref: "action_targets" },
    { effect_label: "rly_team", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_self: true, mode: "all", auto_target: "skip", allow_empty: true, target_filter: "CUR_HP > 0" },
    { effect_label: "rly_spot", effect_kind: "apply_ae", ae_template_ref: "Rally Spotter", ...UNTIL, target_ref: "rly_team" },
  ], ["rly_mark", "rly_spot"], foes, ctx, { templates: resTemplates(), skill: ctx.skill, sourceLabel: "Resonance" });
  return { ok: true, kind: "chanter_res_rally", applied: res };
}
export async function runResEcho(row, ctx) {
  const foes = [...(ctx.actionTargetUuids ?? [])];
  const res = await runRows([{ effect_label: "ech_mark", effect_kind: "apply_ae", ae_template_ref: "Resonance Echo", ...UNTIL, target_ref: "action_targets" }],
    ["ech_mark"], foes, ctx, { templates: resTemplates(), skill: ctx.skill, sourceLabel: "Resonance" });
  return { ok: true, kind: "chanter_res_echo", applied: res };
}
export async function runNoop() { return { ok: true, kind: "chanter_noop", applied: [] }; }

// ── chanter_hypercog ─────────────────────────────────────────────────────
// Esper's Hypercognition (TFA p151): "The total MP cost of your spells and verses that include your focus among their
// targets is reduced by SL, or by SL × 2 if your focus is the only target (to a minimum cost of 0)." Runs after the
// volume's targeting row and before mc_mp, so it lowers VAR_MC_MP, the amount mc_mp bills.
export async function runHypercog(row, ctx) {
  const v = vars(ctx);
  const actor = ctx.reactorActor;
  const hc = itemOf(actor, "Hypercognition");
  const mp = Number(v.mc_mp) || 0;
  if (!hc || mp <= 0) return { ok: true, kind: "chanter_hypercog", applied: [] };
  const ref = ({ 1: "mc_low", 2: "mc_med", 3: "mc_high" })[Number(v.mc_vol)] ?? null;
  if (!ref) return { ok: true, kind: "chanter_hypercog", applied: [] };
  const uuids = await uuidsOfRef(ref, ctx);
  const { actorHasNamedStatusFromApplier } = await import("../battle-director/skill-formulas.js");
  const selfTok = tokenUuidOf(actor);
  const focus = uuidsOfFocus(uuids, (a) => actorHasNamedStatusFromApplier(a, "focus", selfTok, actor.uuid));
  if (!focus) return { ok: true, kind: "chanter_hypercog", applied: [] };
  const sl = Math.max(1, Number(hc.system?.props?.level) || 1);
  const cut = uuids.length === 1 ? sl * 2 : sl;
  v.mc_mp = Math.max(0, mp - cut);
  console.log(TAG, `Hypercognition: ${actor.name}'s verse ${mp} → ${v.mc_mp} MP (focus among ${uuids.length} target(s))`);
  return { ok: true, kind: "chanter_hypercog", applied: [], value: v.mc_mp };
}
function uuidsOfFocus(uuids, isFocus) {
  for (const u of uuids) { const a = actorOfTokenUuid(u); if (a && isFocus(a)) return true; }
  return false;
}

// ── Theme Song ───────────────────────────────────────────────────────────
export async function runThemeStart(row, ctx) {
  const actor = ctx.reactorActor;
  const theme = R.themeOf(actor);
  const key = theme && R.keysOf(actor).find((k) => k.name.toLowerCase() === theme.key.toLowerCase());
  if (!actor || !key) return { ok: false, kind: "chanter_theme_start", reason: "no-theme" };
  // the approved Theme Song start (hfa anims "theme"): the lights dip, and the track crossfades in with the spotlight (420 ms)
  let shown = null;
  try { const H = await import("../hfa/hfa-anim.js"); shown = H.playTheme(actor, key); } catch (e) { console.warn(TAG, "theme animation", e); }
  if (shown) await new Promise((r) => setTimeout(r, 420));
  await startTheme(actor, theme, key, combatKey(ctx));
  if (shown) await shown.catch?.(() => {});
  return { ok: true, kind: "chanter_theme_start", applied: [actor.uuid] };
}

/** GM: start a theme song (ends any other singer's). */
export async function startTheme(actor, theme, key, combat) {
  // "if another character starts their theme song" → theirs ends
  for (const t of canvas?.scene?.tokens ?? []) if (t.actor && t.actor.id !== actor.id && R.playingTheme(t.actor)) await endTheme(t.actor, `${actor.name} started a theme song`);
  const slot = R.AFFINITY_SLOT[key.type];
  const changes = [
    ...(slot ? [{ key: `affinity_${slot}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }] : []),
    { key: `extra_damage_mod_${key.type}`, mode: 2, priority: 20, value: "5" },
  ];
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: R.THEME_AE, img: R.ICON.theme, transfer: false, disabled: false, changes, statuses: [], system: { tags: ["buff"] },
    description: `<p>${theme.name}</p>`,
    flags: { [NS]: { category: "buff", lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true, uncleansable: true,
      chanterThemeKey: key.name, chanterThemeType: key.type, chanterThemeName: theme.name, chanterThemeTrack: theme.track ?? "" } },
  }]);
  await actor.setFlag(NS, "chanter.themeUsed", combat);
  console.log(TAG, `${actor.name} starts "${theme.name}" (${key.name}, ${key.type})`);
  try { const B = await import("./chanter-bgm.js"); await B.themeStarted(actor, theme); } catch (e) { console.warn(TAG, "theme music", e); }
  Hooks.callAll("fuChanterTheme", { op: "start", actorId: actor.id, actorUuid: actor.uuid, name: theme.name, key: key.name, type: key.type, col: key.col });
}

/** GM: end a theme song (removing its AE; the music follows the AE's deletion). */
export async function endTheme(actor, why = "") {
  const ids = (actor?.effects?.contents ?? []).filter((e) => e.name === R.THEME_AE).map((e) => e.id);
  if (!ids.length) return false;
  await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  console.log(TAG, `${actor.name}'s theme song ends${why ? ` (${why})` : ""}`);
  return true;
}
