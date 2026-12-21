/**
 * Monk — what runs by itself (acting GM only):
 *   battle start / end (fu-director-started / fu-director-stopped / deleteCombat): a full set of Core beads (not on a resume)
 *     / the beads go, every Monk effect goes, Beaded Weapon's overlay comes off the weapon.
 *   the bead-state sync (updateActor touching flags.<NS>.monkBeads, and any HP change of a Monk: KO drops the shares):
 *     Clarity  — the lit picks (one per pair of Resolve beads, up to SL) as effects on the Monk: Immunity (condition_<status> IM),
 *                Resistance (affinity RS), Ignore Resistances (outgoing_action_keywords "ignore_resistance@<element>").
 *     Resonant Clarity — each shared pick (up to SL of the lit ones) on the up-to-3 allies picked for it (pick.to), else the first 3 allies.
 *     Crystal Clear    — a full set of Resolve beads: +2 DEF / MDEF / Accuracy on the Monk, +1 on the Resonant recipients
 *                        (decision mk-cc: rides free, no share slot).
 *   Beaded Weapon: stampBeaded puts the overlay on the weapon (+3 Accuracy, ignores Resistances, a melee weapon becomes ranged)
 *     + a display effect on the Monk; unequipping that weapon or the battle's end clears both.
 * Every effect the sync writes carries flags.<NS>.monkAe = { src: <Monk actor uuid>, key } so it can always be found again.
 */
import * as R from "./monk-rules.js";
import { stateOf, skillsOf, limitOf, isMonk, skillItem, op as storeOp, touchesState, MOD } from "./monk-store.js";
import { combatTokens } from "./monk-play.js";

const TAG = "[FU Monk]";
const isActingGM = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;
const director = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };
const hpOf = (a) => Number(a?.system?.props?.current_hp ?? 1);
const effectsOf = (a) => a?.effects?.contents ?? [...(a?.effects ?? [])];
const monkAeOf = (e) => e?.flags?.[MOD]?.monkAe ?? null;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Every actor a Monk effect may sit on: the battle's combatants, world actors, the viewed scene's unlinked tokens. */
function reachableActors() {
  const seen = new Set(), out = [];
  const push = (a) => { if (a && !seen.has(a.uuid)) { seen.add(a.uuid); out.push(a); } };
  for (const x of combatTokens()) push(x.actor);
  for (const a of game.actors?.contents ?? []) push(a);
  for (const t of canvas?.scene?.tokens?.contents ?? []) if (!t.actorLink) push(t.actor);
  return out;
}

// ── what should be lit ───────────────────────────────────────────────────
const crystalChanges = (n) => ["bonus_defense", "bonus_magic_defense", "check_mod_accuracy"].map((key) => ({ key, mode: 2, priority: 20, value: String(n) }));
function benefitAe(monk, p, { shared = false } = {}) {
  const name = R.benefitAeName(p);
  return {
    key: `${shared ? "share" : "lit"}:${R.benefitKey(p)}`,
    data: { name, img: skillItem(monk, shared ? "resonant" : "clarity")?.img ?? "icons/svg/aura.svg", transfer: false, origin: skillItem(monk, "clarity")?.uuid ?? null,
      description: `${R.benefitLine(p)}.${shared ? ` Shared by ${monk.name} (Resonant Clarity).` : ""} Lasts while the pair of Resolve beads stays.`,
      changes: R.benefitChanges(p), statuses: [`fud-monk-${slug(R.benefitKey(p))}`] },
  };
}
function crystalAe(monk, n, shared) {
  return {
    key: shared ? "crystal:share" : "crystal",
    data: { name: "Crystal Clear", img: skillItem(monk, "crystal")?.img ?? "icons/svg/crystal-cluster.svg", transfer: false, origin: skillItem(monk, "crystal")?.uuid ?? null,
      description: `+${n} to Defense, Magic Defense and Accuracy Checks${shared ? ` (shared by ${monk.name})` : ""}. Lasts while the Resolve beads stay full.`,
      changes: crystalChanges(n), statuses: ["fud-monk-crystal-clear"] },
  };
}
/** Map actorUuid → [{ key, data }] the Monk's state asks for right now. */
export function desiredFor(monk) {
  const st = stateOf(monk), sk = skillsOf(monk), limit = limitOf(monk);
  const want = new Map();
  if (!st.active || hpOf(monk) <= 0) return want;
  const mine = [];
  if (sk.clarity) for (const p of R.litPicks(st, sk.clarity)) mine.push(benefitAe(monk, p));
  const crystal = sk.crystal > 0 && R.crystalOn(st, limit);
  if (crystal) mine.push(crystalAe(monk, 2, false));
  if (mine.length) want.set(monk.uuid, mine);
  if (!sk.resonant) return want;
  const shares = R.sharedPicks(st, sk.clarity, sk.resonant);
  if (!shares.length && !crystal) return want;
  // each shared pick goes to the allies chosen for it (pick.to, still alive and in the battle); no list = the auto three
  const allies = battleAllies(monk), auto = recipientsOf(monk, st);
  const toOf = (p) => (Array.isArray(p.to) ? allies.filter((a) => p.to.includes(a.uuid)) : auto);
  const add = (a, e) => { const l = want.get(a.uuid) ?? []; l.push(e); want.set(a.uuid, l); };
  const crystalTo = new Set();
  for (const p of shares) for (const a of toOf(p)) { add(a, benefitAe(monk, p, { shared: true })); crystalTo.add(a); }
  // Crystal Clear's +1 rides along (mk-cc): to everyone who holds a share, else the auto three
  if (crystal) for (const a of (shares.length ? [...crystalTo] : auto)) add(a, crystalAe(monk, 1, true));
  return want;
}
/** The Resonant Clarity recipients: the first 3 living allies in the battle (player characters first). */
export function recipientsOf(monk, st = stateOf(monk)) {
  return battleAllies(monk).slice(0, 3);
}
/** Every living ally of the Monk in this battle (player characters first). */
export function battleAllies(monk) {
  const allies = [];
  const mine = combatTokens().find((x) => x.actor === monk || x.actor?.uuid === monk.uuid)?.side ?? "party";
  for (const x of combatTokens()) if (x.side === mine && !x.defeated && hpOf(x.actor) > 0 && x.actor.uuid !== monk.uuid && !allies.includes(x.actor)) allies.push(x.actor);
  // the auto pick favours the player characters over summons, pets and guests
  const pcFirst = (a) => (a.type === "character" && a.hasPlayerOwner ? 0 : a.type === "character" ? 1 : 2);
  allies.sort((a, b) => pcFirst(a) - pcFirst(b));
  return allies;
}

// ── the sync ─────────────────────────────────────────────────────────────
const busy = new Map();
/** Bring every effect of this Monk in line with her state (create / update / delete, nothing else). GM only. */
export async function syncMonk(monk) {
  if (!monk || !isActingGM()) return;
  const prev = busy.get(monk.uuid) ?? Promise.resolve();
  const run = async () => {
    const want = desiredFor(monk);
    const actors = reachableActors();
    for (const u of want.keys()) if (!actors.some((a) => a.uuid === u)) { const a = fromUuidSync(u); if (a) actors.push(a); }
    for (const a of actors) {
      const have = effectsOf(a).filter((e) => monkAeOf(e)?.src === monk.uuid && monkAeOf(e)?.key !== "beaded");
      const need = want.get(a.uuid) ?? [];
      const drop = have.filter((e) => !need.some((n) => n.key === monkAeOf(e).key && n.data.name === e.name && JSON.stringify(n.data.changes) === JSON.stringify(e.changes?.map?.((c) => ({ key: c.key, mode: c.mode, priority: c.priority, value: c.value })) ?? [])));
      const add = need.filter((n) => !have.some((e) => !drop.includes(e) && monkAeOf(e).key === n.key));
      try {
        if (drop.length) await a.deleteEmbeddedDocuments("ActiveEffect", drop.map((e) => e.id));
        if (add.length) await a.createEmbeddedDocuments("ActiveEffect", add.map((n) => ({ ...n.data, flags: { [MOD]: { monkAe: { src: monk.uuid, key: n.key } } } })));
      } catch (e) { console.warn(TAG, "effect sync", a.name, e); }
    }
  };
  const next = prev.then(run, run);
  busy.set(monk.uuid, next.catch(() => {}));
  return next;
}

// ── Beaded Weapon ────────────────────────────────────────────────────────
/** The overlay on the chosen weapon + the display effect on the Monk. → true when stamped. */
export async function stampBeaded(monk, plan) {
  const w = monk?.items?.get?.(plan?.weaponId) ?? null;
  if (!w) { console.warn(TAG, "Beaded Weapon: the weapon is gone"); return false; }
  const melee = !/rang/i.test(String(w.system?.props?.weapon_range ?? "Melee"));
  await w.update({ [`flags.${MOD}.weaponOverlay`]: { checkBonus: 3, keywords: "ignore_resistance", ...(melee ? { range: "Ranged" } : {}), source: "Beaded Weapon" } });
  for (const e of effectsOf(monk).filter((x) => monkAeOf(x)?.key === "beaded")) await e.delete();
  await monk.createEmbeddedDocuments("ActiveEffect", [{
    name: `Beaded Weapon (${w.name})`, img: skillItem(monk, "beaded")?.img ?? w.img, transfer: false, origin: skillItem(monk, "beaded")?.uuid ?? null,
    description: `${w.name}: +3 to Accuracy Checks and its damage ignores Resistances${melee ? "; it attacks as a ranged weapon" : ""}. Until the end of the battle or until you unequip it.`,
    changes: [], statuses: ["fud-monk-beaded-weapon"], flags: { [MOD]: { monkAe: { src: monk.uuid, key: "beaded", weaponId: w.id } } },
  }]);
  return true;
}
/** Take Beaded Weapon off (the weapon's overlay + the effect + the store's mark). */
export async function clearBeaded(monk, { store = true } = {}) {
  if (!monk) return;
  for (const it of monk.items?.contents ?? []) if (it.flags?.[MOD]?.weaponOverlay?.source === "Beaded Weapon") { try { await it.update({ [`flags.${MOD}.-=weaponOverlay`]: null }); } catch (e) { console.warn(TAG, e); } }
  const aes = effectsOf(monk).filter((x) => monkAeOf(x)?.key === "beaded");
  if (aes.length) try { await monk.deleteEmbeddedDocuments("ActiveEffect", aes.map((e) => e.id)); } catch (e) { console.warn(TAG, e); }
  if (store && stateOf(monk).beaded) await storeOp(monk, "clearBeaded", {});
}

// ── the battle's life cycle ──────────────────────────────────────────────
function monksInCombat() {
  const seen = new Set(), out = [];
  for (const { actor: a } of combatTokens()) if (a && !seen.has(a.uuid) && isMonk(a)) { seen.add(a.uuid); out.push(a); }
  return out;
}
export async function battleStart(d = null) {
  if (!isActingGM()) return;
  const combatId = d?.combatId ?? director()?.combatId ?? director()?.dCombat?.id ?? game.combat?.id ?? null;
  for (const a of monksInCombat()) {
    try { const r = await storeOp(a, "start", { combatId }); if (r?.ok && !r.resumed) console.log(TAG, `${a.name}: ${R.total(stateOf(a))} Core Soul Beads`); }
    catch (e) { console.warn(TAG, "battle start", a.name, e); }
  }
}
export async function battleEnd() {
  if (!isActingGM()) return;
  for (const a of reachableActors()) {
    try {
      const st = a.flags?.[MOD]?.monkBeads;
      if (st?.active) await storeOp(a, "end", {});
      if (st?.active || st?.beaded || (a.items?.contents ?? []).some((i) => i.flags?.[MOD]?.weaponOverlay?.source === "Beaded Weapon")) await clearBeaded(a, { store: false });
      const left = effectsOf(a).filter((e) => monkAeOf(e));
      if (left.length) await a.deleteEmbeddedDocuments("ActiveEffect", left.map((e) => e.id));
    } catch (e) { console.warn(TAG, "battle end", a.name, e); }
  }
}

let installed = false;
export function installMonkPassives() {
  if (installed) return; installed = true;
  Hooks.on("fu-director-started", (d) => { battleStart(d).catch((e) => console.warn(TAG, e)); });
  Hooks.on("fu-director-stopped", () => { battleEnd().catch((e) => console.warn(TAG, e)); });
  Hooks.on("deleteCombat", () => { battleEnd().catch((e) => console.warn(TAG, e)); });
  Hooks.on("updateActor", (actor, diff) => {
    if (!isActingGM()) return;
    const hp = foundry.utils.hasProperty(diff ?? {}, "system.props.current_hp");
    if (touchesState(diff) || (hp && actor.flags?.[MOD]?.monkBeads?.active)) syncMonk(actor).catch((e) => console.warn(TAG, "sync", e));
    // the beads left the weapon (Beaded Weapon's mark cleared in the store) → the overlay goes too
    if (touchesState(diff) && !stateOf(actor).beaded && (actor.items?.contents ?? []).some((i) => i.flags?.[MOD]?.weaponOverlay?.source === "Beaded Weapon")) clearBeaded(actor, { store: false }).catch(() => {});
  });
  // unequipping the beaded weapon ends it
  Hooks.on("updateItem", (item, diff) => {
    if (!isActingGM() || item.flags?.[MOD]?.weaponOverlay?.source !== "Beaded Weapon") return;
    if (foundry.utils.getProperty(diff ?? {}, "system.props.isEquipped") === false && item.parent) clearBeaded(item.parent).catch((e) => console.warn(TAG, e));
  });
}
