/**
 * Migration: 2026-12-05-deva-offense-pressure  (user, 2026-12-05 manual playtest)
 * ---------------------------------------------------------------------------
 * "Put the pressure budget into the Offense round": an Offense round should leave the party half-dead to
 * nearly dead; Guard rounds stay quiet (untouched). Base damage (+HR):
 *   Strike form  Ground Slam 49 → 55 (all; stays under Keren's 65 HP on most rolls), Surya Palm 82 → 100.
 *   Magic form   Kala Strike 42 → 60, Fists of Focus 8 → 20 (still + 75% of the target's missing MP).
 * Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-offense-pressure";
export const description = "Deva: Offense-round moves hit harder (Ground Slam 55, Surya Palm 100, Kala Strike 60, Fists of Focus 20).";

const DEVA = "amxILxU7mqQ0jKhZ";
const SET = [
  ["Ground Slam", "49", "55"],
  ["Surya Palm", "82", "100"],
  ["Kala Strike", "42", "60"],
  ["Fists of Focus", "8", "20"],
];

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    for (const [name, from, to] of SET) {
      const it = a.items.find((i) => i.name === name);
      if (!it) { out.push(`= ${tag(a)}: no ${name}`); continue; }
      const cur = String(it.system?.props?.damage_bonus ?? "");
      if (cur === from) { await it.update({ "system.props.damage_bonus": to }); out.push(`~ ${tag(a)} / ${name}: damage ${from} → ${to}`); }
      else if (cur !== to) out.push(`= ${tag(a)} / ${name}: damage ${cur} is not the expected ${from} — left`);
    }
  }
  for (const l of out) log(l);
  return out;
}
