/**
 * Migration: 2026-12-05-deva-kala-accuracy  (user, 2026-12-05 after the manual playtest)
 * ---------------------------------------------------------------------------
 * 1. Kala Strike no longer inflicts Bleed (doesn't fit; healing is fine now that Offense rounds hit harder).
 *    The ks_bleed step leaves the ks_wipe chain, its row is deleted, and the text drops "and Bleed".
 * 2. Offense-round moves accuracy +6 → +8 (a middle way: more of a threat to Blanche, still near-certain on the
 *    rest of the party): Ground Slam, Surya Palm, Kala Strike, Fists of Focus.
 * Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-kala-accuracy";
export const description = "Deva: Kala Strike drops Bleed; Ground Slam, Surya Palm, Kala Strike and Fists of Focus accuracy +8.";

const DEVA = "amxILxU7mqQ0jKhZ";
const ACC = ["Ground Slam", "Surya Palm", "Kala Strike", "Fists of Focus"];
const BLEED_TXT = ` and <a class="content-link" data-uuid="JournalEntry.GePNxftPupElcCWp" data-id="GePNxftPupElcCWp" data-type="JournalEntry" data-tooltip="Journal Entry"><strong>Bleed</strong></a>`;

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    // 1. Kala Strike: no Bleed
    const kala = a.items.find((i) => i.name === "Kala Strike");
    if (kala) {
      const P = kala.system?.props ?? {}, upd = {};
      for (const [k, r] of Object.entries(P.effect_table ?? {})) {
        if (!r || r.$deleted) continue;
        if (r.effect_label === "ks_bleed") upd[`system.props.effect_table.${k}.$deleted`] = true;
        if (r.effect_label === "ks_wipe") {
          const steps = String(r.chain_steps ?? "").split(",").map((x) => x.trim()).filter((x) => x && x !== "ks_bleed").join(",");
          if (steps !== r.chain_steps) upd[`system.props.effect_table.${k}.chain_steps`] = steps;
        }
      }
      if (String(P.description ?? "").includes(BLEED_TXT)) upd["system.props.description"] = String(P.description).replace(BLEED_TXT, "");
      const keys = Object.keys(upd);
      if (keys.length) { await kala.update(upd); out.push(`~ ${tag(a)} / Kala Strike: ${keys.length} field(s)`); }
      for (const [list, field] of [["attack_list", "attack_description"], ["skill_active_list", "active_description"]]) {
        const e = a.system?.props?.[list]?.[kala.id];
        if (e && String(e[field] ?? "").includes(BLEED_TXT)) {
          await a.update({ [`system.props.${list}.${kala.id}.${field}`]: String(e[field]).replace(BLEED_TXT, "") });
          out.push(`~ ${tag(a)}: ${list} Kala Strike text`);
        }
      }
    } else out.push(`= ${tag(a)}: no Kala Strike`);
    // 2. accuracy +6 → +8
    for (const name of ACC) {
      const it = a.items.find((i) => i.name === name);
      if (!it) { out.push(`= ${tag(a)}: no ${name}`); continue; }
      const cur = String(it.system?.props?.check_bonus ?? "");
      if (cur === "6") { await it.update({ "system.props.check_bonus": "8" }); out.push(`~ ${tag(a)} / ${name}: accuracy 6 → 8`); }
      else if (cur !== "8") out.push(`= ${tag(a)} / ${name}: accuracy ${cur} is not the expected 6 — left`);
    }
  }
  for (const l of out) log(l);
  return out;
}
