/**
 * Tamer — what a creature on the field is to a Tamer (species, rank, attitude, affinities, basic attacks) and the Negotiate /
 * Help Negotiate check (state-handlers' Objective TARGET branch: tamerCheckOverride → the attitude pair + DL, or an error that
 * sends the player back to the target pick).
 * Monster author flags (actor): flags.<module>.tamer = { never: true (bosses / story actors, tm-never), attitude: "eager"|…,
 * attack: "not" on an attack item = never copied }. Token flag tamerNoTalk = summoned by Unleash this scene.
 */
import * as R from "./tamer-rules.js";
import { stateOf, skillsOf, expandedOf, levelOf, MOD } from "./tamer-store.js";

export const OBJ_NEGOTIATE = "tamer_negotiate";
export const OBJ_HELP = "tamer_help";

// CSB makes every actor the same type: an NPC carries npc_rank or species (status-classifier isNpcActor)
export const isNpcProps = (p) => !!(String(p?.npc_rank ?? "").trim() || String(p?.species ?? "").trim());
const truthy = (v) => v === true || v === 1 || String(v).toLowerCase() === "true";
const docOf = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const actorOfTok = (doc) => doc?.actor ?? (doc?.documentName === "Actor" ? doc : null);

/** the basic attacks a creature can lend (NPC attack items, not contained, not opted out) */
export function basicAttacksOf(actor) {
  const out = [];
  for (const it of actor?.items?.contents ?? []) {
    const p = it.system?.props ?? {};
    if (String(p.skill_type ?? "").trim().toLowerCase() !== "attack") continue;
    if (String(p.container ?? it.system?.container ?? "").trim() && String(p.container ?? it.system?.container ?? "").trim() !== "-") continue;
    if (String(it.flags?.[MOD]?.tamer?.attack ?? "").toLowerCase() === "not") continue;
    out.push({ name: it.name, A1: String(p.rolled_atr1 || "DEX").toUpperCase(), A2: String(p.rolled_atr2 || "MIG").toUpperCase(),
      element: R.normElement(p.type_damage) ?? "physical", range: /ranged/i.test(String(p.skill_range ?? p.weapon_range ?? "")) ? "Ranged" : "Melee", img: it.img ?? null });
  }
  return out;
}
/** everything the rules need about a creature token (or an actor) */
export function creatureInfo(tokOrUuid) {
  const doc = typeof tokOrUuid === "string" ? docOf(tokOrUuid) : tokOrUuid;
  const actor = actorOfTok(doc);
  if (!actor) return null;
  const p = actor.system?.props ?? {}, tf = actor.flags?.[MOD]?.tamer ?? {}, tokF = doc?.flags?.[MOD] ?? {};
  return {
    tokenUuid: doc?.documentName === "Token" ? doc.uuid : null, actorUuid: actor.uuid, name: doc?.name ?? actor.name,
    species: R.normSpecies(p.species), rank: R.normRank(p.npc_rank), level: Number(p.level ?? 0) || 0, traits: String(p.traits ?? ""),
    never: truthy(tf.never), flagAttitude: tf.attitude ?? null, unleashed: !!tokF.tamerNoTalk,
    summon: !!(tokF.isSummon || tokF.summonedBy || tokF.isPhantasm), isBoss: truthy(p.isBoss), isVillain: truthy(p.isVillain),
    defeated: (Number(p.current_hp ?? 1) || 0) <= 0, affinities: R.affinitiesFromProps(p),
    img: p.sprite_standard || actor.img || null, battler: p.sprite_battle || doc?.texture?.src || actor.prototypeToken?.texture?.src || null,
    isPC: !isNpcProps(p),
  };
}
/** the Tamer's side of the eligibility test */
export const tamerSide = (actor) => { const sk = skillsOf(actor); return { negotiate: sk.negotiate, elite: sk.elite > 0, extra: expandedOf(actor) }; };
/** attitude for a creature, the same answer every time for one token */
export function attitudeFor(info) { return R.attitudeOf({ flag: info.flagAttitude, traits: info.traits, seed: info.tokenUuid ?? info.actorUuid }); }

/** the live talk on the field: the first Tamer in battle with a talk → { tamer, talk } */
export function liveTalk() {
  const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
  const list = d?.dCombat?.combatants ?? [];
  for (const c of list) { const a = c?.actorDoc; const t = a && stateOf(a).talk; if (t) return { tamer: a, talk: t }; }
  return null;
}

// the action card's Negotiation block (action-card.js buildNegotiationResultHTML): the check's legend + the Result row
const PRICE_LABEL = { mp: "MP", hp: "HP", zenit: "zenit", ip: "IP" };
function negotiationCard(att, dl, before, elite) {
  const c = R.COST[att] ?? R.COST.eager;
  return { attitude: att, label: R.ATT_LABEL[att] ?? "", dl, before, price: { label: PRICE_LABEL[c.res] ?? c.label, mult: c.mult, elite: !!elite } };
}
/** state-handlers hook → null (not ours) | { rolledA1, rolledA2, dl, negotiation } | { error } */
export function tamerCheckOverride(id, actor, targetUuids = []) {
  try {
    if (id === OBJ_NEGOTIATE) {
      const info = creatureInfo(targetUuids?.[0]);
      if (!info || info.isPC) return { error: "Negotiate: pick one enemy creature." };
      const ok = R.canNegotiate(info, tamerSide(actor));
      if (!ok.ok) return { error: `Negotiate: ${ok.reason}` };
      const st = stateOf(actor);
      const att = st.talk && st.talk.targetTokenUuid === info.tokenUuid ? st.talk.attitude : attitudeFor(info).attitude;
      const [a1, a2] = R.PAIR[att];
      const dl = R.negotiationDL(info.level, levelOf(actor));
      const before = st.talk && st.talk.targetTokenUuid === info.tokenUuid ? Number(st.talk.filled) || 0 : 0;
      return { rolledA1: a1, rolledA2: a2, dl, negotiation: negotiationCard(att, dl, before, info.rank === "elite") };
    }
    if (id === OBJ_HELP) {
      const live = liveTalk();
      if (!live) return { error: "There are no talks to help with." };
      if (live.tamer === actor || live.tamer?.id === actor?.id) return { error: "Use Negotiate to keep your own talks going." };
      const [a1, a2] = R.PAIR[live.talk.attitude] ?? R.PAIR.eager;
      const dl = Number(live.talk.dl) || 10;
      return { rolledA1: a1, rolledA2: a2, dl, negotiation: { ...negotiationCard(live.talk.attitude, dl, Number(live.talk.filled) || 0, !!live.talk.elite), help: true } };
    }
  } catch (e) { console.warn("[FU Tamer] check override", e); }
  return null;
}
