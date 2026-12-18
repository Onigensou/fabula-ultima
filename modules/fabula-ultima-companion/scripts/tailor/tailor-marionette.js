/**
 * Tailor — Dance of the Marionette: "one vulnerability of your choice". Runs after the summon row: a menu of damage
 * types (earth and poison are left out: the construct resists earth and is immune to poison), then the pick is
 * written onto the newest Marionette token's actor (unlinked → its own delta; the template is never touched).
 *   tailor_marionette_vuln       opens the menu
 *   tailor_marionette_vuln_pick  one option (row.tl_aff = affinity_N)
 */
const NS = "fabula-ultima-companion";
const TAG = "[fu-tailor]";
const done = (kind, extra = {}) => ({ ok: true, kind, applied: [], ...extra });
const CHOICES = [["affinity_1", "Physical"], ["affinity_2", "Air"], ["affinity_3", "Bolt"], ["affinity_4", "Dark"],
  ["affinity_6", "Fire"], ["affinity_7", "Ice"], ["affinity_8", "Light"]];

export function newestMarionette() {
  const toks = (canvas?.tokens?.placeables ?? []).filter((p) => p.actor?.flags?.[NS]?.tailorMarionette);
  return toks.at(-1)?.actor ?? null;
}

export async function runVuln(row, ctx) {
  const pup = newestMarionette();
  if (!pup) return done("tailor_marionette_vuln", { reason: "no-marionette" });
  const refs = CHOICES.map(([k]) => `mv_${k}`);
  const table = {
    mv_ask: { effect_label: "mv_ask", effect_kind: "open_action_menu", menu_title: "Dance of the Marionette",
      menu_subtitle: "Choose your Marionette's vulnerability", menu_pick_count: "1",
      menu_option_refs: refs.join(", "), menu_option_labels: CHOICES.map(([, n]) => n).join("|") },
  };
  CHOICES.forEach(([k, n], i) => { table[refs[i]] = { effect_label: refs[i], effect_kind: "tailor_marionette_vuln_pick", menu_label: n, tl_aff: k }; });
  const { applyEffectByLabel } = await import("../battle-director/skill-effects.js");
  try {
    await applyEffectByLabel("mv_ask", {
      director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null,
      reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill: ctx.skill ?? null,
      payload: { ...(ctx.payload ?? {}), _chainVars: { ...(ctx.payload?._chainVars ?? {}) } },
      runtimeEffectTable: table, effect_table: table, actionTargetUuids: [], hitActionTargetUuids: [],
      sourceLabel: "Dance of the Marionette", sourceUuid: ctx.skill?.uuid ?? null,
      remotePrompt: ctx.remotePrompt ?? null, menuPicks: ctx.menuPicks ?? null,
    });
  } catch (e) { console.warn(TAG, "marionette vulnerability menu", e); }
  return done("tailor_marionette_vuln", { marionette: pup.name });
}

export async function runVulnPick(row) {
  const pup = newestMarionette(), key = String(row?.tl_aff ?? "");
  if (!pup || !CHOICES.some(([k]) => k === key)) return done("tailor_marionette_vuln_pick", { reason: "gone" });
  await pup.update({ [`system.props.${key}`]: "VU" });
  return done("tailor_marionette_vuln_pick", { affinity: key });
}
