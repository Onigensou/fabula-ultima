/**
 * Migration: 2026-12-21-pilot-level-picks  (Pilot: the frame and the modules become Level Up picks)
 * ---------------------------------------------------------------------------
 * User 12-21 (Pilot UX demo): the frame is a build choice, so Level Up asks it with Personal Vehicle's first level
 * (once; it goes back only when that level is refunded) and the modules with every level (3, then 2). The picks live on
 * the skill as effects, like Chloromancy's magiseeds: "Frame: X" (3) and "Module: X" (35), disabled = not chosen.
 * levelup-choices.js (personalvehicle, two groups) asks and gives them back; pilot-rules.js reads them as the frame and
 * the learned modules. The Garage's frame cards and Learn stay as the fallback for picks still owed.
 *
 * Every Personal Vehicle copy (class sheet, world item, characters, unlinked tokens) gets the 38 effects. A character
 * who already had a vehicle (the flag's frame / owned) gets those switched on, so nothing is lost. Idempotent: an
 * existing effect keeps its on/off state; only img / description / flags are brought up to date.
 */
import { FRAMES, FRAME_IDS, MOD, KIND, HINT, normVehicle, frameAeName, moduleAeName } from "../scripts/pilot/pilot-rules.js";

export const key = "2026-12-21-pilot-level-picks";
export const description = "Pilot: Personal Vehicle carries its frame (once) and module picks as Level Up choices (38 effects); existing vehicles keep theirs.";

const M = "fabula-ultima-companion";
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}

const ART = "modules/fabula-ultima-companion/assets/pilot";
const FRAME_IMG = { exo: `${ART}/exo_front.png`, mecha: `${ART}/mecha.png`, steed: `${ART}/steed.png` };
const ICON_WEBP = new Set(["arcane", "axe", "blade", "bow", "claw", "claymore", "esoteric", "flail", "scythe", "shield", "spear", "sword", "trident", "flexible", "heavy", "runic", "standard"]);
const moduleImg = (id) => `${ART}/icons/${id}.${ICON_WEBP.has(id) ? "webp" : "png"}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function frameDesc(F) {
  return `<p>Passengers ${F.pass} · Distance ${esc(F.dist)} · ${F.w} weapon, ${F.a} armor, any support modules.</p>${F.rule ? `<p>${esc(F.rule)}</p>` : ""}`
    + `<p>Chosen once: it stays until Personal Vehicle is refunded to level 0.</p>`;
}
function moduleDesc(m) {
  let line;
  if (m.k === "w" && !m.shield) line = `Weapon module · ${m.cat}, ${m.rg} · Accuracy ${m.acc}${m.bon ? ` +${m.bon}` : ""} · Damage HR + ${m.dmg} ${m.ty}${m.cum ? " · cumbersome" : ""}`;
  else if (m.shield) line = "Weapon module · counts as a shield (+2 DEF, +2 M.DEF)";
  else if (m.k === "a") line = `Armor module · DEF ${m.def} · M.DEF ${m.mdef}${m.martial ? " · martial" : ""}`;
  else line = `${KIND[m.k]} module · ${HINT[m.id] ?? ""}${m.slots ? " · counts as two" : ""}`;
  const frames = m.frames ? ` (${m.frames.map((f) => FRAMES[f].n).join(" and ")} only)` : "";
  return `<p>${esc(line)}${esc(frames)}</p>${m.text ? `<p>${esc(m.text)}</p>` : ""}`;
}
const FLAGS = { [M]: { hidden: true, levelChoice: "personalvehicle" } };
const AES = [
  ...FRAME_IDS.map((f) => ({ name: frameAeName(f), img: FRAME_IMG[f], description: frameDesc(FRAMES[f]) })),
  ...Object.values(MOD).map((m) => ({ name: moduleAeName(m.id), img: moduleImg(m.id), description: moduleDesc(m) })),
];

/** Create missing effects (disabled); bring img / description / flags of existing ones up to date (on/off untouched). */
async function syncAes(it) {
  const create = [];
  let n = 0;
  for (const ae of AES) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img, changes: [], transfer: false, disabled: true, flags: FLAGS, description: ae.description }); continue; }
    const u = {};
    if (have.img !== ae.img) u.img = ae.img;
    if (have.description !== ae.description) u.description = ae.description;
    if (have.transfer !== false) u.transfer = false;
    for (const [k, v] of Object.entries(FLAGS[M])) if (have.flags?.[M]?.[k] !== v) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

/** A character's existing vehicle (the flag) becomes its picks, when the skill has none on yet. */
async function carryOver(it) {
  const actor = it.parent;
  if (!actor || actor.documentName !== "Actor") return 0;
  const v = normVehicle(actor.flags?.[M]?.pilot ?? null);
  if (!v.frame && !v.owned.length) return 0;
  const isPick = (e) => e.name.startsWith("Frame: ") || e.name.startsWith("Module: ");
  if (it.effects.some((e) => isPick(e) && !e.disabled)) return 0;
  const want = new Set([...(v.frame ? [frameAeName(v.frame)] : []), ...v.owned.map((id) => moduleAeName(id))]);
  const upd = it.effects.filter((e) => isPick(e) && want.has(e.name)).map((e) => ({ _id: e.id, disabled: false }));
  if (upd.length) await it.updateEmbeddedDocuments("ActiveEffect", upd);
  return upd.length;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies("Personal Vehicle")) {
    try {
      const n = await syncAes(it);
      const c = await carryOver(it);
      if (n || c) out.push(`~ ${where(it)}: ${n} effect(s)${c ? `, ${c} pick(s) carried over from the vehicle` : ""}`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
