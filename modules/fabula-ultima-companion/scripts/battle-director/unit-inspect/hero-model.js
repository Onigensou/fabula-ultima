// Player Study card — the facts an ally's card shows on top of the shared inspect
// model (vitals, dice, affinities, effects): classes, Fabula Points, weapon
// efficiency, status resistances, worn gear, actions, Zero Power, bonds.
//
// Pure read, and nothing is decided here that the game already decides elsewhere:
//   attacks    snapshot.js, the battle's own attack resolvers (weapon forms, Twin
//              Shields, Unarmed Strike; a polymorphed PC or a guest uses its
//              Attack items)
//   skills     the Party Menu's list and its availability rule (skillAccess): a
//              skill of gear that is not worn is left out
//   gear       shared/equipped-gear.js + the item card's numbers and set tiers
//   bonds      party-menu-bond-data.js, portraits under its "may they see" rule

import { skillsOf, skillSummary, skillSource, skillAccess } from "../../party-menu/party-menu-core.js";
import { bondsOf, bondTarget } from "../../party-menu/party-menu-bond-data.js";
import { wornItem, wornArmorOf } from "../../shared/equipped-gear.js";
import { itemNumbers, descriptionOf } from "../../linked-text/lt-itemcard.js";
import { parseSetTiers, equippedPieceNames } from "../../linked-text/lt-setbonus.js";
import { renderLinkedText } from "../../linked-text/lt-render.js";
import { classIcon, idKey } from "../../levelup-system/levelup-const.js";
import { polymorphItemInPlay } from "../../polymorph/polymorph-gates.js";
import { resolveAttackerWeapon, resolveVirtualAttacks, resolveUnarmedStrike } from "../snapshot.js";
import { getActorKind, getNpcAttackItems, buildPseudoWeaponFromNpcAttack } from "../actor-shape.js";
import { lookupTerm } from "../keyword-registry.js";
import { WEAPON_ICON, costChip } from "./study-visuals.js";
import { liveWeapons, liveConditions } from "./live-details.js";
import { actionKind, classRows, cleanName, filled, titleCase } from "./hero-rules.js";

const str = (v) => String(v ?? "").trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const hasText = (html) => !!str(String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " "));
const safely = (fn, fallback) => { try { return fn() ?? fallback; } catch (e) { console.warn("[fu-inspect] hero", e); return fallback; } };

export const MASTERED = 10;
const NO_SET = "<set name>";

export const SLOTS = [
  { key: "main", label: "Main hand", icon: "fa-khanda" },
  { key: "off", label: "Off hand", icon: "fa-shield-halved" },
  { key: "armor", label: "Armor", icon: "fa-shirt" },
  { key: "acc1", label: "Accessory", icon: "fa-ring" },
  { key: "acc2", label: "Accessory", icon: "fa-ring" },
];

// ── gear ────────────────────────────────────────────────────────────────────

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const damageText = (w) => `【HR + ${w.damageBonus}】 ${w.damageType}`;
const checkText = (w) => `【${w.A1} + ${w.A2}】${w.checkBonus ? ` ${signed(w.checkBonus)}` : ""}`;

function setOf(actor, item) {
  const p = item.system?.props ?? {};
  const name = str(p.set_name);
  if (!p.isSet || !name || name.toLowerCase() === NO_SET) return null;
  const parsed = parseSetTiers(renderLinkedText(String(p.set_description ?? "")));
  if (!parsed) return null;
  const worn = equippedPieceNames(actor, name).size;
  return { name, worn, tiers: parsed.tiers.map((t) => ({ pieces: t.pieces, html: t.html, on: worn >= t.pieces })) };
}

function gearView(actor, slot, item) {
  if (!item) return { ...slot, item: null };
  const p = item.system?.props ?? {};
  const type = str(p.item_type).toLowerCase();
  const chips = [];
  if (type === "weapon") {
    const w = slot.key === "main" || slot.key === "off" ? resolveAttackerWeapon(actor, { which: slot.key }) : null;
    if (w) chips.push(checkText(w), damageText(w), w.weaponType, w.range);
    else chips.push(filled(p.category), filled(p.weapon_range));
  }
  const n = itemNumbers(item);
  for (const [k, v] of [["DEF", n.def], ["M.DEF", n.mdef]]) if (v) chips.push(`${k} ${n.martial ? v : signed(v)}`);
  return {
    ...slot,
    item: {
      name: item.name, img: item.img, rarity: filled(p.item_rarity), martial: p.isMartial === true || str(p.isMartial) === "true",
      chips: chips.map(cap).filter(Boolean), desc: descriptionOf({ kind: "item", doc: item }), set: safely(() => setOf(actor, item), null),
    },
  };
}

function gearOf(actor) {
  if (getActorKind(actor) !== "pc") return [];
  const worn = { main: wornItem(actor, "main"), off: wornItem(actor, "off"), armor: wornArmorOf(actor), acc1: wornItem(actor, "acc1"), acc2: wornItem(actor, "acc2") };
  return SLOTS.map((s) => gearView(actor, s, worn[s.key] ?? null));
}

// ── actions ─────────────────────────────────────────────────────────────────

function attackView(w, { img = "", desc = "" } = {}) {
  return { kind: "Attack", name: w.name, img: img || w.imageUrl || "icons/svg/sword.svg", meta: `${checkText(w)} · ${damageText(w)}`, desc, cost: null, level: 0, tags: [] };
}

function attacksOf(actor) {
  if (getActorKind(actor) !== "pc") {
    return getNpcAttackItems(actor)
      .filter((it) => str(it.system?.props?.skill_type).toLowerCase() === "attack")
      .map((it) => ({ it, w: buildPseudoWeaponFromNpcAttack(it) })).filter((x) => x.w)
      .map(({ it, w }) => attackView({ ...w, name: it.name }, { img: it.img, desc: it.system?.props?.description ?? "" }));
  }
  const out = [];
  for (const which of ["main", "off"]) {
    const w = resolveAttackerWeapon(actor, { which });
    if (!w?.A1) continue;
    const item = wornItem(actor, which);
    out.push(attackView({ ...w, name: w.name || item?.name }, { img: item?.img, desc: item ? descriptionOf({ kind: "item", doc: item }) : "" }));
  }
  for (const w of resolveVirtualAttacks(actor)) if (w?.A1) out.push(attackView(w));
  const bare = resolveUnarmedStrike(actor, "main") ?? resolveUnarmedStrike(actor, "off");
  if (bare) out.push(attackView(bare));
  return out;
}

function skillsView(actor, mpNow) {
  const seen = new Set();
  const out = [];
  for (const it of skillsOf(actor)) {
    const s = skillSummary(it);
    const src = skillSource(actor, it);
    const kind = actionKind({ bucket: s.bucket, sourceKind: src.kind });
    if (!kind || !skillAccess(actor, it).ok || !polymorphItemInPlay(it, actor)) continue;
    const name = cleanName(s.name);
    const key = `${kind}|${name}`;
    if (seen.has(key)) continue;   // the same passive granted twice (Mana Return)
    seen.add(key);
    const level = s.level + (s.levelBonuses ?? []).reduce((t, b) => t + (Number(b?.amount) || 0), 0);
    const cost = filled(s.cost);
    out.push({
      kind, name, img: s.img, desc: s.description,
      cost: cost ? costChip(cost, mpNow) : null,
      level: s.maxLevel > 1 ? level : 0,
      tags: [s.isHeroic ? "Heroic" : "", src.kind === "gear" ? "Gear" : ""].filter(Boolean),
      meta: [kind !== "Passive" ? filled(s.target) : "", kind === "Spell" ? filled(s.duration) : ""].filter(Boolean).join(" · "),
    });
  }
  return out;
}

// ── the model ───────────────────────────────────────────────────────────────

/**
 * @param {Actor} actor  an ally's actor
 * @param {object} o
 * @param {object} o.info      readUnitInfo(actor)
 * @param {Actor[]|null} o.party  actors in the battle, for bond portraits; null = the hover
 *   peek, which shows no gear, actions or bonds (they cost a scan of every item)
 * @returns the hero half of the inspect model
 */
export function buildHero(actor, { info = {}, party = [] } = {}) {
  const full = party !== null;
  const p = actor.system?.props ?? {};
  const classes = safely(() => classRows(p.class_list).map((c) => ({ ...c, icon: classIcon(idKey(c.name)), mastered: c.level >= MASTERED })), []);
  // A PC is a player-owned character with class levels; guests and summons are
  // often player-owned too, but have none.
  const pc = !!actor.hasPlayerOwner && classes.length > 0;
  const mpNow = info?.mp?.v ?? null;
  const zp = info?.zp && info.zpName ? { v: Math.min(info.zp.v, info.zp.m), m: info.zp.m, name: info.zpName, desc: p.zero_power_description ?? "", trigger: p.zero_trigger_description ?? "" } : null;
  const STATUS_ORDER = { IM: 0, RS: 1, AB: 2, VU: 3 };
  return {
    pc, img: actor.img, level: Number(p.level) || 0, classes,
    identity: filled(p.char_identity),
    kindLine: pc ? "" : [cap(str(p.species).toLowerCase()), filled(p.traits)].filter(Boolean).join(" · "),
    fp: pc && str(p.fabula_point) !== "" && Number.isFinite(Number(p.fabula_point)) ? Number(p.fabula_point) : null,
    ip: pc && info?.ip?.m ? info.ip : null,
    zp,
    weapons: liveWeapons(p).map((w) => ({ ...w, icon: WEAPON_ICON[w.type] ?? "fa-khanda", cls: w.pct > 100 ? "up" : w.pct < 100 ? "down" : "", tip: `${cap(w.type)}: ${w.pct}% damage`, key: w.type })),
    statuses: liveConditions(p)
      .map((c) => ({ name: cap(c.name), code: c.code, cls: c.code.toLowerCase(), img: lookupTerm(cap(c.name))?.icon ?? "", tip: cap(c.name) }))
      .sort((a, b) => (STATUS_ORDER[a.code] ?? 9) - (STATUS_ORDER[b.code] ?? 9)),
    gear: full ? safely(() => gearOf(actor), []) : [],
    actions: full ? [...safely(() => attacksOf(actor), []), ...safely(() => skillsView(actor, mpNow), [])] : [],
    facts: [["Theme", filled(p.theme)], ["Origin", filled(p.origin)], ["Quirk", titleCase(filled(p.quirk_name))]].filter(([, v]) => v),
    zpTrigger: zp && hasText(zp.trigger) ? zp.trigger : "",
    bonds: !full ? [] : safely(() => bondsOf(actor).map((b) => ({ ...b, img: bondTarget(b.name, party)?.actor?.img ?? "" })), []),
  };
}
