/**
 * Migration: 2026-12-05-deva-fury-power  (user, 2026-12-05 manual playtest: "too gentle for a finisher")
 * ---------------------------------------------------------------------------
 * Fists of Fury: accuracy bonus +6 → +13, base damage 93 → 132 (+HR). Priced on the live party before
 * Execute: one-shots Zarg (123) and Keren (65) every time, Hina (140) on about half the rolls, leaves
 * Blanche (193, Light RS cancelled by Crush) at ~51–59; hits Blanche's DEF 19 ~90%. Execute (×2 in Crisis)
 * stays a bonus on top. Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-fury-power";
export const description = "Deva: Fists of Fury accuracy +13 and base damage 132 (finisher one-shots DPS before Execute).";

const DEVA = "amxILxU7mqQ0jKhZ";
const FURY = "DvFistsOfFury001";
const SET = [["check_bonus", "6", "13"], ["damage_bonus", "93", "132"]];

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const fury = a.items.get(FURY) ?? a.items.find((i) => i.name === "Fists of Fury");
    if (!fury) { out.push(`= ${tag(a)}: no Fists of Fury`); continue; }
    const P = fury.system?.props ?? {}, upd = {};
    for (const [k, from, to] of SET) {
      const cur = String(P[k] ?? "");
      if (cur === from) upd[`system.props.${k}`] = to;
      else if (cur !== to) out.push(`= ${tag(a)} / Fists of Fury: ${k} ${cur} is not the expected ${from} — left`);
    }
    const keys = Object.keys(upd).map((x) => x.replace("system.props.", ""));
    if (keys.length) { await fury.update(upd); out.push(`~ ${tag(a)} / Fists of Fury: ${keys.join(", ")}`); }
  }
  for (const l of out) log(l);
  return out;
}
