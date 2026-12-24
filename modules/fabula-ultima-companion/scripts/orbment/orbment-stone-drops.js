// scripts/orbment/orbment-stone-drops.js
//
// ORBMENT STONE DROPS at battle end (GM side). Rules: orbment-stones-core.js.
// Called by the battle-end orchestrator on a victory, next to the Fabula Arcana
// card drops; the Victory screen lists them on its Drops page (icon · name · ×N)
// and, once the map is back, everyone reads "Hina obtained a Hunter Stone!".
//
// Per monster (actor flags, dev knobs):
//   flags.fabula-ultima-companion.orbStoneDrop = false      → drops no stones
//                                              = ["resistance", "guard"] (or "resistance,guard") → only these
//   flags.fabula-ultima-companion.orbStoneRate = 2          → × a soldier's chance (elite+ always drop)
// World setting "Orbment Stone drops" switches the whole thing off.

import { rollableAugments } from "./augment-registry.js";
import { DROP_FLAG, RATE_FLAG, normRank, decideStoneDrops, foldDrops } from "./orbment-stones-core.js";
import { grantStones, stoneName, stoneIcon } from "./orbment-stone-items.js";

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[Orbment][StoneDrops]";
export const SETTING = "orbStoneDrops";
const LINE_DELAY_MS = 1600;            // after fu.battleEnd: the card lines go first (1.5 s)
const LINE_HOLD_MS = 3500;
const MAX_AGE_MS = 10 * 60 * 1000;

export function registerStoneDropSetting() {
  if (game.settings.settings.has(`${MODULE_ID}.${SETTING}`)) return;
  game.settings.register(MODULE_ID, SETTING, {
    name: "Orbment Stone drops",
    hint: "Monsters drop Orbment Stones after a won battle (soldiers sometimes, elites and bosses always).",
    scope: "world", config: true, type: Boolean, default: true,
  });
}
const dropsOn = () => { try { return game.settings.get(MODULE_ID, SETTING) !== false; } catch { return true; } };

// Every rollable Orbment, once (weapon / armor / shield pools overlap).
export const stonePool = () => [...new Map(["weapon", "armor", "shield"].flatMap((k) => rollableAugments(k)).map((a) => [a.id, a])).values()];

/** A monster's drop settings from its flags. */
export function enemyEntry(actor, rank = null) {
  const f = actor?.flags?.[MODULE_ID] ?? {};
  const raw = f[DROP_FLAG];
  const off = raw === false || raw === "none" || raw === "false";
  const only = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" && !off && raw.trim() ? raw.split(",").map((s) => s.trim()).filter(Boolean) : null;
  return { rank: normRank(rank ?? actor?.system?.props?.npc_rank), off, only, rate: f[RATE_FLAG] ?? 1 };
}

/**
 * Roll and grant this battle's stones.
 * @param {{actor:Actor, rank?:string}[]} enemies  the fallen enemies
 * @param {Actor[]} recipients                      the party's characters
 * @returns {Promise<{actorId, id, name, img, qty, uuid}[]>}  what the Victory screen shows
 */
export async function rollStoneDrops(enemies, recipients, { rng = Math.random } = {}) {
  if (!dropsOn()) return [];
  const who = (recipients ?? []).filter(Boolean);
  const list = (enemies ?? []).filter((e) => e?.actor).map((e) => enemyEntry(e.actor, e.rank));
  if (!list.length || !who.length) return [];
  const drops = foldDrops(decideStoneDrops(list, who.map((a) => a.id), stonePool(), rng));
  const out = [];
  for (const d of drops) {
    const a = game.actors.get(d.actorId); if (!a) continue;
    try {
      const g = await grantStones(a, d.id, d.qty);
      if (!g.ok) continue;
      out.push({ actorId: a.id, id: d.id, name: stoneName(d.id), img: stoneIcon(d.id), qty: d.qty, uuid: g.uuid ?? null });
      console.log(TAG, `${a.name} got ${d.qty}× ${stoneName(d.id)}`);
    } catch (err) { console.warn(TAG, "stone grant failed", a.name, d.id, err); }
  }
  noteStoneDrops(out);
  return out;
}

// ── "Hina obtained a Hunter Stone!" after the return to the map ──────────────
const clean = (s) => String(s ?? "").replace(/[{}|]/g, "").trim();
export function stoneLine(d, actorName) {
  const name = clean(d.name);
  const what = d.uuid ? `{it:${d.uuid}|${name}}` : `{w:${name}}`;
  const count = d.qty > 1 ? `${d.qty} ` : /^[AEIOU]/i.test(name) ? "an " : "a ";
  return `{w:${clean(actorName) || "The party"}} obtained ${count}${what}${d.qty > 1 ? "s" : ""}!`;
}

let lastDrops = null;
export function noteStoneDrops(list) { lastDrops = Array.isArray(list) && list.length ? { at: Date.now(), list } : null; }

let installed = false;
export function installStoneDropFeedback() {
  if (installed) return; installed = true;
  Hooks.on("fu.battleEnd", (info) => {
    const d = lastDrops; lastDrops = null;
    if (!d || info?.outcome !== "victory" || Date.now() - d.at > MAX_AGE_MS) return;
    const lines = d.list.map((x) => ({ text: stoneLine(x, game.actors.get(x.actorId)?.name ?? ""), hold: LINE_HOLD_MS }));
    setTimeout(() => { try { globalThis.FU?.SystemMessage?.broadcast?.(lines); } catch (e) { console.warn(TAG, "system message", e); } }, LINE_DELAY_MS);
  });
}
