/**
 * Pilot — the vehicle at runtime (GM side) and the Battle Director effect kinds (skill-effects.js EFFECT_KIND_DISPATCH).
 * ---------------------------------------------------------------------------
 * Board  (book p. 160): the weapon modules take the hand slots, the armor module the armor slot (applyEquipmentSwap,
 *        allowArmor); the gear worn before is saved on the vehicle and comes back on Leave. With no weapon module
 *        enabled the Pilot keeps their own weapons and shield; with no armor module, their own armor. Accessories stay.
 *        "Driving" (hidden marker AE) carries the support modules: Advanced Targeting (+2 Accuracy, which also covers
 *        offensive Magic Checks), Anti-Element (Resistant), Aerial (Flying), Counterstrike and Magistatic (reaction rows).
 *        Passengers get "Aboard" (Anti-Element, Aerial, Counterstrike, Expanded Plating's DEF/M.DEF if better).
 * Leave  free on your own turn (also a passenger's). Overload Burst ejects everyone.
 * Call   Compression Tech: 2 IP (free with an Exoskeleton; +1 FP after an Overload Burst), then you're aboard for free.
 * Stow   Compression Tech: the vehicle disappears (no one aboard).
 * Effect kinds: pilot_board, pilot_leave, pilot_call, pilot_ride (+ pilot_ride_to), pilot_battle_start, pilot_heart,
 *   pilot_flex, pilot_witch, pilot_witch_spent, pilot_overload, pilot_sync (+ pilot_sync_with, pilot_sync_next), pilot_noop.
 */
import * as R from "./pilot-rules.js";

const TAG = "[FU Pilot]";
const NS = R.NS;
const SE = () => import("../battle-director/skill-effects.js");
const EQ = () => import("../battle-director/equipment-swap.js");
const AFFINITY_SLOT = { physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 };
export const NAMES = { driving: R.DRIVING_AE, aboard: "Aboard", seat: "Seat Offer", flying: "Flying", stowed: "Vehicle Stowed",
  overdrive: "Overdrive", brace: "Brace", witchSpark: "Witch Spark", witchMend: "Witch Mend", witchTurn: "Steel Witch Used",
  overloadSpent: "Overload Spent", sync: "Synchronized" };
const MARK = { lifetimeMode: "persistent_counter", directorPermanent: true, hidden: true, uncleansable: true, category: "marker" };
const itemsOf = (a) => a?.items?.contents ?? [...(a?.items ?? [])];
const tokenOf = (a) => a?.getActiveTokens?.()?.[0]?.document ?? null;
const actorOfUuid = (u) => { try { const d = fromUuidSync(u); return d?.actor ?? d ?? null; } catch { return null; } };

// ── the TFA animation takes (scripts/tfa/tfa-anim.js, feat/tfa-anims): a no-op until that file is on the branch
const tokenUuidOf = (x) => x?.uuid ?? x?.document?.uuid ?? (typeof x === "string" ? x : null);
function anim(actor, skillName, take, targets = []) {
  return import("../tfa/tfa-anim.js")
    .then((m) => m.playTfaTake?.({ actor, skill: R.skillItem(actor, skillName), take, targets: targets.map(tokenUuidOf).filter(Boolean) }))
    .catch(() => {});
}

// ── state
export async function saveVehicle(actor, v) {
  const n = R.normVehicle(v);
  n.hands = { main: n.hands.main ?? null, off: n.hands.off ?? null };
  n.opt = { antielement: n.opt.antielement ?? null, secondary: n.opt.secondary ?? null };
  n.look = { exo: n.look.exo ?? null, mecha: n.look.mecha ?? null, steed: n.look.steed ?? null };
  await actor.update({ [`flags.${NS}.${R.FLAG}`]: n, [`flags.${NS}.${R.ANIM_FLAG}`]: R.animFlagOf(n) });
  return n;
}
/**
 * GM / test tool (api.pilot.save): set Personal Vehicle's frame and module picks straight to v.frame / v.owned, with no
 * Skill Point or Level Up. Players pick through Level Up (or the Garage's fallback, which sends the same request).
 */
export async function writePicks(actor, v) {
  const it = R.skillItem(actor, "Personal Vehicle");
  const effs = it?.effects?.contents ?? [];
  if (!effs.some((e) => String(e.name).startsWith(R.FRAME_PREFIX))) return 0;
  const n = R.normVehicle(v);
  const want = new Set([...(n.frame ? [R.frameAeName(n.frame)] : []), ...n.owned.map((id) => R.moduleAeName(id))]);
  const upd = effs.filter((e) => String(e.name).startsWith(R.FRAME_PREFIX) || String(e.name).startsWith(R.MODULE_PREFIX))
    .filter((e) => e.disabled === want.has(e.name)).map((e) => ({ _id: e.id, disabled: !want.has(e.name) }));
  if (upd.length) await it.updateEmbeddedDocuments("ActiveEffect", upd);
  return upd.length;
}
/** The animation side's flag (scripts/tfa/tfa-flags.js FLAG_VEHICLE), written ahead of a board / call so the take sees it. */
async function mirrorDriving(actor, v, driving) {
  await actor.update({ [`flags.${NS}.${R.ANIM_FLAG}`]: R.animFlagOf({ ...v, aboard: driving }) });
}

/** The Pilot's own copies of the module items (world "Module: X"), created on first need. */
export async function ensureModuleItems(actor, ids) {
  const want = ids.filter((id) => R.MOD[id] && !R.ownModuleItem(actor, id));
  if (!want.length) return [];
  const docs = [];
  for (const id of want) {
    const src = (game.items?.contents ?? []).find((i) => R.moduleIdOfName(i.name) === id && i.system?.props?.isModule);
    if (!src) { console.warn(TAG, `no world item for ${R.itemNameOf(id)}`); continue; }
    const o = src.toObject(); delete o._id; delete o.folder;
    foundry.utils.setProperty(o, `flags.${NS}.pilotModule`, id);
    foundry.utils.setProperty(o, "system.props.isEquipped", false);
    docs.push(o);
  }
  return docs.length ? actor.createEmbeddedDocuments("Item", docs) : [];
}

// ── the Driving / Aboard markers
const rowT = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));
function counterRows(level) {
  const amt = 10 + 5 * (level >= 20) + 5 * (level >= 40);
  return {
    // "after a creature aboard is hit by a ranged attack": the post-resolve hit trigger (creature_takes_damage AE rows are HP-write reducers only)
    reactions: [{ reaction_effect_ref: "pv_cs", reaction_trigger: "creature_hit_by_action", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: "ATTACK_IS_RANGED == 1" }],
    effects: [
      { effect_label: "pv_cs", effect_kind: "chain", chain_steps: "pv_cs_ip, pv_cs_anim, pv_cs_hit", menu_label: "Counterstrike", menu_description: `Spend 1 IP: the attacker suffers ${amt} physical damage.` },
      { effect_label: "pv_cs_ip", effect_kind: "consume_resource", consume_resource: "ip", consume_amount: "1", on_empty: "abort", target_ref: "ae_applier" },
      { effect_label: "pv_cs_anim", effect_kind: "pilot_anim", anim_take: "pi_counter", anim_skill: "Personal Vehicle" },
      { effect_label: "pv_cs_hit", effect_kind: "deal_damage", damage_amount: String(amt), damage_element: "physical", damage_cause: "damage", damage_resource: "hp", target_ref: "cause_actor" },
    ],
  };
}
/** Overload Burst rides the Driving marker: a lethal hit while driving → ask → the hit stops at 1 HP (the HP-write reducer path),
 *  then the burst runs as the chain's follow-up. Once per scene (Overload Spent). */
function overloadRows() {
  return {
    reactions: [{ reaction_effect_ref: "ob_go", reaction_trigger: "creature_takes_damage", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_damage_outcome: "would_reduce_to_zero", condition_formula: "AE_COUNT_OVERLOAD_SPENT == 0" }],
    effects: [
      { effect_label: "ob_go", effect_kind: "chain", chain_steps: "ob_cap, ob_burst", menu_label: "Overload Burst", menu_description: "Stay at 1 HP: eject, the vehicle disappears, Crisis-score damage to one creature." },
      { effect_label: "ob_cap", effect_kind: "adjust_damage", damage_stage: "incoming", damage_operation: "cap", damage_amount: "CUR_HP - 1" },
      { effect_label: "ob_burst", effect_kind: "pilot_overload" },
    ],
  };
}
function magistaticRows() {
  return {
    reactions: [{ reaction_effect_ref: "pv_mg", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
      condition_formula: "ACTION_COST_MP > 0 && ACTION_IS_SPELL == 1 && HAS_WEAPON_CATEGORY_ARCANE == 1" }],
    effects: [{ effect_label: "pv_mg", effect_kind: "grant", grant_resource: "mp", grant_amount: "5 + 5 * (ACTION_COST_MP >= 30)", target_ref: "self" }],
  };
}
function markerAe(name, changes, flags = {}, react = null, statuses = []) {
  const f = { ...MARK, pilotMarker: name, ...flags };
  if (react && react.reactions.length) f.reactionConfig = { name, reaction_config_table: rowT(react.reactions), effect_table: rowT(react.effects) };
  return { name, img: "icons/svg/wing.svg", transfer: false, disabled: false, changes, statuses, flags: { [NS]: f } };
}
function supportChanges(v) {
  const ch = [];
  if (v.en.includes("antielement") && v.opt.antielement && AFFINITY_SLOT[v.opt.antielement]) ch.push({ key: `affinity_${AFFINITY_SLOT[v.opt.antielement]}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' });
  return ch;
}
const merge = (...rs) => ({ reactions: rs.flatMap((r) => r?.reactions ?? []), effects: rs.flatMap((r) => r?.effects ?? []) });
/** The pilot as the markers' applier: AE-carried rows read it as ae_applier (Counterstrike pays the pilot's IP). */
const applierOf = (pilot) => ({ reactorActorUuid: pilot?.uuid ?? null, reactorTokenUuid: tokenOf(pilot)?.uuid ?? null });
function drivingAe(actor, v) {
  const ch = supportChanges(v);
  if (v.en.includes("targeting")) ch.push({ key: "check_mod_accuracy", mode: 2, priority: 20, value: "2" });
  const lvl = Number(actor.system?.props?.level) || 1;
  const react = merge(v.en.includes("counterstrike") ? counterRows(lvl) : null, v.en.includes("magistatic") ? magistaticRows() : null,
    R.hasSkill(actor, "Overload Burst") ? overloadRows() : null);
  return markerAe(NAMES.driving, ch, { pilotFrame: v.frame, directorAppliedBy: applierOf(actor), ...attackGrants(v) }, react);
}
const WEBP = new Set(["arcane", "axe", "blade", "bow", "claw", "claymore", "esoteric", "flail", "scythe", "shield", "spear", "sword", "trident"]);
/**
 * The engine's own attack seams, carried by the Driving marker:
 *  - Machine Gun → twoWeaponGrant soloWeapon (the Double Arrow path): the lone gun may make two separate attacks
 *    under the two-weapon rules (no multi, High Roll 0 for damage), picked in the weapon-mode menu. Cumbersome, so
 *    it is the only weapon module in hand.
 *  - Secondary Offensive → exposedVirtualAttack: the chosen DISABLED weapon module shows as a "Virtual" attack in the
 *    weapon-mode menu (an Attack action = "use an action to perform a free attack with that weapon module").
 */
function attackGrants(v) {
  const out = {};
  if (v.en.includes("machinegun")) out.twoWeaponGrant = [{ soloWeapon: true, category: "firearm" }];
  const sec = v.opt?.secondary, m = sec ? R.MOD[sec] : null;
  if (v.en.includes("secondary") && m && m.k === "w" && !m.shield && !v.en.includes(sec)) {
    const [A1, A2] = m.acc.split("+").map((s) => s.trim());
    out.exposedVirtualAttack = { profile: {
      name: `${m.n} (Secondary Offensive)`, A1, A2, checkBonus: m.bon || 0, damageBonus: m.dmg,
      damageType: m.ty.charAt(0).toUpperCase() + m.ty.slice(1), range: m.rg, weaponType: m.cat,
      imageUrl: `modules/fabula-ultima-companion/assets/pilot/icons/${sec}.${WEBP.has(sec) ? "webp" : "png"}`,
    } };
  }
  return out;
}
function aboardAe(pilot, v) {
  const ch = supportChanges(v);
  // Expanded Plating: passengers may use the plating's DEF / M.DEF when better (Heavy / Runic / Standard only).
  const arm = v.en.find((id) => R.MOD[id]?.k === "a" && R.MOD[id].martial);
  if (v.en.includes("expanded") && arm) {
    ch.push({ key: "defense", mode: 4, priority: 30, value: String(R.MOD[arm].def) }, { key: "magic_defense", mode: 4, priority: 30, value: String(R.MOD[arm].mdef) });
  }
  const lvl = Number(pilot.system?.props?.level) || 1;
  return markerAe(NAMES.aboard, ch, { pilotId: pilot.id, directorAppliedBy: applierOf(pilot) }, v.en.includes("counterstrike") ? counterRows(lvl) : null);
}
const flyingStatus = () => (CONFIG.statusEffects ?? []).find((s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "flying")?.id ?? null;
async function setMarkers(actor, list) {
  const names = new Set(list.map((a) => a.name));
  const old = (actor.effects?.contents ?? []).filter((e) => e.flags?.[NS]?.pilotMarker && (names.has(e.name) || list.length === 0));
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old.map((e) => e.id));
  if (list.length) await actor.createEmbeddedDocuments("ActiveEffect", list);
}
async function removeMarkers(actor, names) {
  const ids = (actor?.effects?.contents ?? []).filter((e) => names.includes(e.name) && e.flags?.[NS]?.pilotMarker).map((e) => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}
function flyingAe(on) {
  const st = flyingStatus();
  return on ? [markerAe(NAMES.flying, [], { hidden: false, category: "buff" }, null, st ? [st] : [])] : [];
}

// ── slot takeover
async function takeover(actor, v) {
  const { resolveWornItems, applyEquipmentSwap } = await EQ();
  const worn = resolveWornItems(actor);
  const isMod = (it) => !!it?.flags?.[NS]?.pilotModule;
  if (!v.saved) v.saved = { main: isMod(worn.main) ? null : worn.main?.id ?? null, off: isMod(worn.off) ? null : worn.off?.id ?? null,
    accessory1: worn.acc1?.id ?? null, accessory2: worn.acc2?.id ?? null, armor: isMod(worn.armorWorn) ? null : worn.armorWorn?.id ?? null };
  await ensureModuleItems(actor, v.en.filter((id) => R.MOD[id].k !== "s"));
  const id = (m) => (m ? R.ownModuleItem(actor, m)?.id ?? null : null);
  const weap = v.en.some((m) => R.MOD[m].k === "w"), arm = v.en.find((m) => R.MOD[m].k === "a");
  const sel = { main: weap ? id(v.hands.main) : v.saved.main, off: weap ? id(v.hands.off) : v.saved.off,
    accessory1: v.saved.accessory1, accessory2: v.saved.accessory2, armor: arm ? id(arm) : v.saved.armor };
  await applyEquipmentSwap(actor, sel, { allowArmor: true });
}
async function restore(actor, v) {
  if (!v.saved) return;
  const { applyEquipmentSwap } = await EQ();
  await applyEquipmentSwap(actor, { ...v.saved }, { allowArmor: true });
  v.saved = null;
}

// ── passengers
const pcsOnSide = (pilot) => {
  const disp = tokenOf(pilot)?.disposition ?? 1;
  return (canvas?.scene?.tokens?.contents ?? []).filter((t) => t.actor && t.disposition === disp && t.actor.id !== pilot.id && t.actor.type === "character").map((t) => t.actor);
};
async function offerSeats(pilot, v) {
  const open = v.aboard && v.present && v.passengers.length < R.passengerCap(v);
  for (const a of pcsOnSide(pilot)) {
    const has = (a.effects?.contents ?? []).some((e) => e.name === NAMES.seat && e.flags?.[NS]?.pilotId === pilot.id);
    const aboardElsewhere = (a.effects?.contents ?? []).some((e) => e.name === NAMES.aboard) || R.readVehicle(a).aboard;
    if (open && !has && !aboardElsewhere) await a.createEmbeddedDocuments("ActiveEffect", [markerAe(NAMES.seat, [{ key: "grant_objective", mode: 0, priority: 0, value: "pilot_ride" }], { pilotId: pilot.id })]);
    if ((!open || aboardElsewhere) && has) await removeMarkers(a, [NAMES.seat]);
  }
}
async function dropPassengers(pilot, v) {
  for (const p of v.passengers) {
    const a = game.actors?.get(p.id);
    if (a) await removeMarkers(a, [NAMES.aboard, NAMES.flying]);
  }
  v.passengers = [];
}

// ── the operations (GM)
export async function board(actor, { quiet = false } = {}) {
  let v = R.readVehicle(actor);
  if (!v.frame) return { ok: false, why: "No vehicle yet: choose its frame in Level Up (Personal Vehicle)." };
  if (v.aboard) return { ok: false, why: "Already aboard." };
  // a loadout a refund left over the limits (fewer modules allowed) is fixed in the Garage before anyone drives it
  const bad = R.firstBad(v, R.ctxOf(actor));
  if (bad) return { ok: false, why: `${v.name} can't run like this: ${bad.text}. Fix it in the Garage.` };
  if (!v.present) return { ok: false, why: "Your vehicle is stowed. Call it with Compression Tech." };
  await mirrorDriving(actor, v, true);
  await takeover(actor, v);
  v.aboard = true;
  await setMarkers(actor, [drivingAe(actor, v), ...flyingAe(v.en.includes("aerial"))]);
  await removeMarkers(actor, [NAMES.stowed]);
  v = await saveVehicle(actor, v);
  await offerSeats(actor, v);
  if (!quiet) console.log(TAG, `${actor.name} boards ${v.name}`);
  Hooks.callAll("fuPilotVehicle", { op: "board", actorId: actor.id });
  return { ok: true };
}
export async function leave(actor, { why = "" } = {}) {
  let v = R.readVehicle(actor);
  if (!v.aboard) {
    // a passenger leaving
    const ab = (actor.effects?.contents ?? []).find((e) => e.name === NAMES.aboard);
    if (!ab) return { ok: false, why: "Not aboard a vehicle." };
    const pilot = game.actors?.get(ab.flags?.[NS]?.pilotId);
    await removeMarkers(actor, [NAMES.aboard, NAMES.flying]);
    if (pilot) { const pv = R.readVehicle(pilot); pv.passengers = pv.passengers.filter((p) => p.id !== actor.id); await saveVehicle(pilot, pv); await offerSeats(pilot, R.readVehicle(pilot)); await endSyncIfGone(pilot); }
    await endSyncIfGone(actor);
    return { ok: true };
  }
  await restore(actor, v);
  await dropPassengers(actor, v);
  v.aboard = false; v.heart = null;
  await removeMarkers(actor, [NAMES.driving, NAMES.flying, NAMES.overdrive, NAMES.brace]);
  v = await saveVehicle(actor, v);
  await offerSeats(actor, v);
  await endSync(actor);
  console.log(TAG, `${actor.name} leaves ${v.name}${why ? ` (${why})` : ""}`);
  Hooks.callAll("fuPilotVehicle", { op: "leave", actorId: actor.id });
  return { ok: true };
}
export async function stow(actor) {
  const v = R.readVehicle(actor);
  if (!R.hasSkill(actor, "Compression Tech")) return { ok: false, why: "Needs Compression Tech." };
  if (v.aboard || v.passengers.length) return { ok: false, why: "Someone is aboard." };
  v.present = false;
  await saveVehicle(actor, v);
  await setMarkers(actor, [markerAe(NAMES.stowed, [{ key: "grant_objective", mode: 0, priority: 0, value: "pilot_call" }], { hidden: true })]);
  Hooks.callAll("fuPilotVehicle", { op: "stow", actorId: actor.id });
  return { ok: true };
}
/** Compression Tech's call: pays 2 IP (Exoskeleton: free) and the Overload Burst surcharge (1 FP), then boards. */
export async function call(actor, { pay = true } = {}) {
  const v = R.readVehicle(actor);
  if (v.present) return { ok: false, why: "Your vehicle is already here." };
  const p = actor.system?.props ?? {};
  const ip = v.frame === "exo" ? 0 : 2, fp = v.callFp ? 1 : 0;
  if (pay) {
    if ((Number(p.current_ip) || 0) < ip) return { ok: false, why: `Needs ${ip} IP.` };
    if ((Number(p.fabula_point) || 0) < fp) return { ok: false, why: "Needs 1 Fabula Point (Overload Burst)." };
    const upd = {};
    if (ip) upd["system.props.current_ip"] = (Number(p.current_ip) || 0) - ip;
    if (fp) upd["system.props.fabula_point"] = (Number(p.fabula_point) || 0) - fp;
    if (Object.keys(upd).length) await actor.update(upd);
  }
  v.present = true; v.callFp = 0;
  await saveVehicle(actor, v);
  await removeMarkers(actor, [NAMES.stowed]);
  return board(actor);
}
export async function ride(passenger, pilot) {
  const v = R.readVehicle(pilot);
  if (!v.aboard) return { ok: false, why: `${pilot.name} isn't driving.` };
  if (v.passengers.length >= R.passengerCap(v)) return { ok: false, why: `${v.name} has no free seat.` };
  if (v.passengers.some((p) => p.id === passenger.id)) return { ok: false, why: "Already aboard." };
  v.passengers.push({ id: passenger.id, name: passenger.name });
  await saveVehicle(pilot, v);
  await removeMarkers(passenger, [NAMES.seat]);
  await passenger.createEmbeddedDocuments("ActiveEffect", [{ ...aboardAe(pilot, v), changes: [...aboardAe(pilot, v).changes, { key: "grant_objective", mode: 0, priority: 0, value: "pilot_leave" }] }, ...flyingAe(v.en.includes("aerial"))]);
  await offerSeats(pilot, R.readVehicle(pilot));
  Hooks.callAll("fuPilotVehicle", { op: "ride", actorId: pilot.id, passengerId: passenger.id });
  return { ok: true };
}
/** A new loadout (Garage, Flexible Configuration, Steel Witch). Re-equips the modules if aboard. */
export async function setLoadout(actor, next) {
  const v = R.readVehicle(actor);
  const t = { ...v, en: next.en, hands: next.hands, opt: next.opt };
  const bad = R.firstBad(t, R.ctxOf(actor));
  if (bad) return { ok: false, why: bad.text };
  if (t.aboard) {
    await takeover(actor, t);
    await setMarkers(actor, [drivingAe(actor, t), ...flyingAe(t.en.includes("aerial"))]);
    if (!t.en.includes("aerial")) await removeMarkers(actor, [NAMES.flying]);
    for (const p of t.passengers) { const a = game.actors?.get(p.id); if (a) { await setMarkers(a, [{ ...aboardAe(actor, t), changes: [...aboardAe(actor, t).changes, { key: "grant_objective", mode: 0, priority: 0, value: "pilot_leave" }] }, ...flyingAe(t.en.includes("aerial"))]); if (!t.en.includes("aerial")) await removeMarkers(a, [NAMES.flying]); } }
  }
  await saveVehicle(actor, t);
  await offerSeats(actor, R.readVehicle(actor));
  Hooks.callAll("fuPilotVehicle", { op: "loadout", actorId: actor.id });
  return { ok: true };
}
/** Conflict / scene end: the per-scene pieces reset (the vehicle stays boarded or parked as it was). */
/**
 * Personal Vehicle's level-up picks changed (spend / refund / choose / swap; levelup-hooks, GM side, awaited).
 * level 0 (the skill is gone): out of the vehicle, its loadout and module items go; name, colour, looks and the Overload
 * Burst type stay for a re-buy. Otherwise: anyone aboard gets out if an enabled module went back, the loadout drops what
 * is no longer learned, and module items no longer learned are removed.
 */
export async function syncPicks(actor, { level = null } = {}) {
  if (!actor) return;
  const gone = !(Number(level ?? R.pvSL(actor)) > 0);
  const stored = R.storedVehicle(actor);
  if (gone) {
    if (stored.aboard) await leave(actor, { why: "Personal Vehicle refunded" });
    await removeMarkers(actor, [NAMES.driving, NAMES.flying, NAMES.stowed, NAMES.overloadSpent, NAMES.witchTurn, NAMES.overdrive, NAMES.brace]);
    const s = R.storedVehicle(actor);
    const keep = { ...R.blankVehicle(), name: "", skin: s.skin, look: s.look, overloadType: s.overloadType };
    await actor.update({ [`flags.${NS}.${R.FLAG}`]: keep, [`flags.${NS}.${R.ANIM_FLAG}`]: R.animFlagOf(keep) });
    const mods = R.ownModuleItems(actor).map((i) => i.id);
    if (mods.length) await actor.deleteEmbeddedDocuments("Item", mods);
    console.log(TAG, `${actor.name}: Personal Vehicle refunded, vehicle cleared`);
    return;
  }
  const v = R.readVehicle(actor);
  const lost = stored.en.filter((id) => !v.owned.includes(id));
  // out of the vehicle when an enabled module went back, or when the smaller allowance leaves the loadout over the limits
  if (stored.aboard && (lost.length || R.firstBad(v, R.ctxOf(actor)))) await leave(actor, { why: "Personal Vehicle refunded" });
  const now = R.readVehicle(actor);
  // a frame just chosen in Level Up: the vehicle gets its owner's name, as the Garage's pick gives it
  if (now.frame && !stored.name) now.name = `${actor.name}'s ${R.FRAMES[now.frame].n}`;
  await saveVehicle(actor, now);
  const stale = R.ownModuleItems(actor).filter((i) => !now.owned.includes(i.flags[NS].pilotModule) && !i.system?.props?.isEquipped).map((i) => i.id);
  if (stale.length) await actor.deleteEmbeddedDocuments("Item", stale);
  await ensureModuleItems(actor, now.owned);
}

export async function sceneReset(actor) {
  const v = R.readVehicle(actor);
  if (v.heart || v.sync) { v.heart = null; v.sync = null; await saveVehicle(actor, v); }
}

// ── Dynamic Synchronization helpers
async function endSync(actor) {
  const v = R.readVehicle(actor);
  const other = v.sync?.id ? game.actors?.get(v.sync.id) : null;
  await removeMarkers(actor, [NAMES.sync]);
  if (v.sync) { v.sync = null; await saveVehicle(actor, v); }
  if (other) { await removeMarkers(other, [NAMES.sync]); const ov = R.readVehicle(other); if (ov.sync) { ov.sync = null; await saveVehicle(other, ov); } }
}
async function endSyncIfGone(actor) {
  const sync = (actor.effects?.contents ?? []).find((e) => e.name === NAMES.sync);
  if (!sync) return;
  const aboard = R.readVehicle(actor).aboard || (actor.effects?.contents ?? []).some((e) => e.name === NAMES.aboard);
  if (!aboard) { const otherId = sync.flags?.[NS]?.syncWith; await removeMarkers(actor, [NAMES.sync]); const o = game.actors?.get(otherId); if (o) await removeMarkers(o, [NAMES.sync]); }
}

// ═════ effect kinds ═══════════════════════════════════════════════════════
const fail = (kind, why, abort = true) => { if (why) ui.notifications?.warn(why); return { ok: true, kind, applied: [], reason: why || "skip", abort }; };
const done = (kind, extra = {}) => ({ ok: true, kind, applied: [], ...extra });

async function runRows(rows, labels, uuids, ctx, { templates = null, sourceLabel = "Pilot" } = {}) {
  const table = {};
  for (const r of rows) table[r.effect_label] = r;
  const { applyEffectByLabel } = await SE();
  const out = [];
  for (const label of labels) {
    try {
      const res = await applyEffectByLabel(label, {
        director: ctx.director ?? null, dCombat: ctx.dCombat ?? ctx.director?.dCombat ?? null,
        reactorActor: ctx.reactorActor, reactorToken: ctx.reactorToken ?? null, skill: ctx.skill ?? null,
        payload: { _chainVars: { ...(ctx.payload?._chainVars ?? {}) } },
        runtimeEffectTable: table, effect_table: table, runtimeAeTemplates: templates ?? undefined,
        actionTargetUuids: uuids, hitActionTargetUuids: uuids, sourceLabel, sourceUuid: ctx.skill?.uuid ?? null,
        remotePrompt: ctx.remotePrompt ?? null, menuPicks: ctx.menuPicks ?? null,
      });
      out.push({ label, ok: !!res?.ok, res });
    } catch (e) { console.warn(TAG, `row ${label} threw`, e); out.push({ label, ok: false }); }
  }
  return out;
}

/** The Pilot's own panel pick (Heart in the Engine / Flexible Configuration): remote to the owner, auto in a sim. */
async function askPanel(spec, ctx, auto) {
  const { noHumanToAsk } = await SE();
  if (noHumanToAsk(ctx)) return auto();
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("../battle-director/remote-pick.js");
    return await remotePick({ channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId, combatId: ctx.remotePrompt.combatId ?? null,
      kind: REMOTE_PICK_KINDS.PILOT_PANEL, onTimeoutValue: null, spec });
  }
  const { openPanelPick } = await import("./pilot-hud.js");
  return await openPanelPick({ spec, mirror: true });
}

/** A sim / headless run of the flex swap: disable the last enabled support module (or the hint's "out>in" ids), enable the first disabled one that passes. */
async function simFlexPick(actor, v, sl) {
  const { SimMode } = await import("../battle-director/sim/sim-mode.js");
  const h = SimMode.active ? SimMode.takePickHint() : null;
  const [hOut, hIn] = String(h?.label ?? "").split(">").map((x) => x.trim());
  const ctx = { ...R.ctxOf(actor), flex: { base: v, sl } };
  const outs = hOut && v.en.includes(hOut) ? [hOut] : [...v.en].reverse();
  for (const o of outs) {
    let t = R.tryMove(v, o, "dis", ctx); if (!t.v) continue;
    const ins = hIn ? [hIn] : R.dis(v).filter((x) => x !== o);
    for (const i of ins) { const t2 = R.tryMove(t.v, i, "en", ctx); if (t2.v && !R.firstBad(t2.v, R.ctxOf(actor))) return { en: t2.v.en, hands: t2.v.hands, opt: t2.v.opt }; }
  }
  return null;
}
/** A sim / headless run: the brain's pick hint names a Heart in the Engine option (Overdrive / Brace / Purge or its id); none = skip. */
async function simHeartPick() {
  const { SimMode } = await import("../battle-director/sim/sim-mode.js");
  const h = SimMode.active ? SimMode.takePickHint() : null;
  const want = String(h?.label ?? "").toLowerCase();
  return R.HEART.find((o) => o.id === want || o.n.toLowerCase() === want)?.id ?? null;
}

export async function runBoard(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_board", "", true);
  const r = await board(a);
  if (!r.ok) return fail("pilot_board", r.why);
  // Rapid Interface: boarding on your own turn → an additional action at once.
  const v = R.readVehicle(a);
  if (v.en.includes("rapid") && ctx.dCombat && !row.no_rapid) {
    await runRows([{ effect_label: "pv_rapid", effect_kind: "open_action_menu", free_mode: true, allowed_types: "",
      menu_label: "Rapid Interface", menu_description: "Rapid Interface: perform an additional action." }], ["pv_rapid"], [], ctx, { sourceLabel: "Rapid Interface" });
  }
  return done("pilot_board");
}
export async function runLeave(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_leave", "");
  const r = await leave(a); return r.ok ? done("pilot_leave") : fail("pilot_leave", r.why);
}
export async function runCall(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_call", "");
  const r = await call(a); return r.ok ? done("pilot_call") : fail("pilot_call", r.why);
}
export async function runStow(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_stow", "");
  const r = await stow(a); return r.ok ? done("pilot_stow") : fail("pilot_stow", r.why);
}
export async function runRide(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_ride", "");
  const seats = (a.effects?.contents ?? []).filter((e) => e.name === NAMES.seat).map((e) => game.actors?.get(e.flags?.[NS]?.pilotId)).filter(Boolean);
  if (!seats.length) return fail("pilot_ride", "No vehicle has a free seat.");
  if (seats.length === 1) { const r = await ride(a, seats[0]); return r.ok ? done("pilot_ride") : fail("pilot_ride", r.why); }
  const refs = seats.map((p, i) => `pv_ride_${i}`);
  await runRows([{ effect_label: "pv_ride_pick", effect_kind: "open_action_menu", menu_title: "Board a vehicle", menu_pick_count: "1", menu_option_refs: refs.join(", "), menu_option_labels: seats.map((p) => R.readVehicle(p).name).join("|") },
    ...seats.map((p, i) => ({ effect_label: refs[i], effect_kind: "pilot_ride_to", pilot_pick: p.id, menu_label: R.readVehicle(p).name }))], ["pv_ride_pick"], [], ctx);
  return done("pilot_ride");
}
export async function runRideTo(row, ctx) {
  const a = ctx.reactorActor, pilot = game.actors?.get(row?.pilot_pick);
  if (!a || !pilot) return fail("pilot_ride_to", "");
  const r = await ride(a, pilot); return r.ok ? done("pilot_ride_to") : fail("pilot_ride_to", r.why);
}
/** conflict_start: "Board now?" before Initiative (book p. 160), the vehicle being present and nobody aboard yet. */
export async function runBattleStart(row, ctx) {
  const a = ctx.reactorActor; const v = R.readVehicle(a);
  for (const k of [NAMES.overloadSpent]) await removeMarkers(a, [k]);
  if (!v.frame || v.aboard || !v.present) return done("pilot_battle_start", { reason: "nothing-to-ask" });
  const res = await runRows([
    { effect_label: "pv_bs", effect_kind: "open_action_menu", menu_title: v.name, menu_subtitle: "Board before the Initiative Check?", menu_pick_count: "1",
      menu_option_refs: "pv_bs_go, pv_bs_no", menu_option_labels: "Board now|Stay out", skip_when_passive: false },
    { effect_label: "pv_bs_go", effect_kind: "pilot_board", no_rapid: true, menu_label: "Board now" },
    { effect_label: "pv_bs_no", effect_kind: "pilot_noop", menu_label: "Stay out" },
  ], ["pv_bs"], [], ctx, { sourceLabel: "Personal Vehicle" });
  if (R.readVehicle(a).aboard) await askSeats(a, ctx);
  return done("pilot_battle_start", { res: res.map((x) => x.ok) });
}
/**
 * Book p. 160: "characters may enter it immediately before the Initiative Check" — passengers too (user 12-21).
 * The Pilot boarded at conflict start: each ally offered a seat answers Ride now / Stay out on their own client (a
 * hero with no player online: the GM's menu). Stops asking once the seats are full.
 */
async function askSeats(pilot, ctx) {
  const channel = ctx.remotePrompt?.channel ?? ctx.director?.intentChannel ?? null;
  const combatId = ctx.remotePrompt?.combatId ?? ctx.director?.combatId ?? null;
  for (const a of pcsOnSide(pilot)) {
    const v = R.readVehicle(pilot);
    if (!v.aboard || v.passengers.length >= R.passengerCap(v)) return;
    if (!(a.effects?.contents ?? []).some((e) => e.name === NAMES.seat && e.flags?.[NS]?.pilotId === pilot.id)) continue;
    const owner = (game.users?.contents ?? []).find((u) => !u.isGM && u.active && a.testUserPermission?.(u, "OWNER"));
    const remotePrompt = owner && channel ? { channel, targetUserId: owner.id, combatId } : null;
    await runRows([
      { effect_label: "pv_rs", effect_kind: "open_action_menu", menu_title: `${a.name}: ride in ${v.name}?`, menu_subtitle: `${pilot.name} offers a seat before the Initiative Check.`, menu_pick_count: "1",
        menu_option_refs: "pv_rs_go, pv_rs_no", menu_option_labels: "Ride now|Stay out", skip_when_passive: false },
      { effect_label: "pv_rs_go", effect_kind: "pilot_ride_to", pilot_pick: pilot.id, menu_label: "Ride now" },
      { effect_label: "pv_rs_no", effect_kind: "pilot_noop", menu_label: "Stay out" },
    ], ["pv_rs"], [], { ...ctx, reactorActor: a, reactorToken: (ctx.reactorToken?.document ? a.getActiveTokens?.()?.[0] : tokenOf(a)) ?? null, remotePrompt, menuPicks: null }, { sourceLabel: "Personal Vehicle" });
  }
}

// Heart in the Engine: the panel's own ask (approved HUD r1 heart view). 10 MP (Steed free).
const overdriveTpl = (n) => ({ [NAMES.overdrive]: { name: NAMES.overdrive, img: "icons/svg/fire.svg", transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["buff"] },
  flags: { [NS]: { category: "buff", pilotMarker: NAMES.overdrive, reactionConfig: {
    reaction_config_table: rowT([
      { reaction_effect_ref: "od_add", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "DAMAGE_IS_HP == 1" },
      // creature_completes_action fires only after an action made someone lose HP
      { reaction_effect_ref: "od_end", reaction_trigger: "creature_completes_action", reaction_passive_mode: "force", reaction_source: "self" }]),
    effect_table: rowT([{ effect_label: "od_add", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: String(n) },
      { effect_label: "od_end", effect_kind: "remove_ae", ae_template_ref: NAMES.overdrive, count: "all", include_persistent: true, target_ref: "self" }]) } } } } });
const braceTpl = (n) => ({ [NAMES.brace]: { name: NAMES.brace, img: "icons/svg/shield.svg", transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["buff"] },
  flags: { [NS]: { category: "buff", pilotMarker: NAMES.brace, reactionConfig: {
    reaction_config_table: rowT([
      { reaction_effect_ref: "br_cut", reaction_trigger: "creature_targeted_by_action", reaction_passive_mode: "on", reaction_source: "self", reaction_action_intent: "harmful" },
      { reaction_effect_ref: "br_end", reaction_trigger: "creature_takes_damage", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "DAMAGE_IS_HP == 1" }]),
    effect_table: rowT([{ effect_label: "br_cut", effect_kind: "adjust_damage", damage_operation: "subtract", damage_stage: "incoming", damage_amount: String(n) },
      { effect_label: "br_end", effect_kind: "remove_ae", ae_template_ref: NAMES.brace, count: "all", include_persistent: true, target_ref: "self" }]) } } } } });
export function heartSpec(actor) {
  const v = R.readVehicle(actor), st = actor.statuses ?? new Set();
  return { mode: "heart", actorId: actor.id, heartSL: R.skillSL(actor, "Heart in the Engine"), steedFree: v.frame === "steed",
    mp: Number(actor.system?.props?.current_mp) || 0, canPurge: st.has?.("slow") || st.has?.("weak") };
}
export async function runHeart(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_heart", "", false);
  const v = R.readVehicle(a);
  if (!v.aboard) return done("pilot_heart", { reason: "not-driving" });
  const spec = heartSpec(a);
  if (!spec.steedFree && spec.mp < 10) return done("pilot_heart", { reason: "mp" });
  const pick = await askPanel(spec, ctx, simHeartPick);
  const id = typeof pick === "string" ? pick : pick?.pick ?? null;
  if (!id) return done("pilot_heart", { reason: "skipped" });
  const sl = spec.heartSL;
  const rows = [];
  if (!spec.steedFree) rows.push({ effect_label: "hie_mp", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "10", on_empty: "abort", target_ref: "self" });
  if (id === "dmg") rows.push({ effect_label: "hie_go", effect_kind: "apply_ae", ae_template_ref: NAMES.overdrive, ae_duplicate_mode: "replace", ae_lifetime_mode: "target_turn_end", ae_duration_rounds: "1", target_ref: "self" });
  if (id === "guard") rows.push({ effect_label: "hie_go", effect_kind: "apply_ae", ae_template_ref: NAMES.brace, ae_duplicate_mode: "replace", ae_lifetime_mode: "target_turn_start", ae_duration_rounds: "1", target_ref: "self" });
  if (id === "cure") {
    // slow or weak, your choice (asked only when both are on you)
    const st = a.statuses ?? new Set(), both = st.has?.("slow") && st.has?.("weak");
    if (both) rows.push({ effect_label: "hie_go", effect_kind: "open_action_menu", menu_title: "Purge", menu_subtitle: "Recover from", menu_pick_count: "1",
      menu_option_refs: "hie_slow, hie_weak", menu_option_labels: "Slow|Weak" },
      { effect_label: "hie_slow", effect_kind: "remove_tagged_ae", filter_tag: "slow", count: "all", target_ref: "self", menu_label: "Slow" },
      { effect_label: "hie_weak", effect_kind: "remove_tagged_ae", filter_tag: "weak", count: "all", target_ref: "self", menu_label: "Weak" });
    else rows.push({ effect_label: "hie_go", effect_kind: "remove_tagged_ae", filter_tag: st.has?.("slow") ? "slow" : "weak", count: "all", target_ref: "self" });
  }
  const res = await runRows(rows, rows.filter((r) => !/^hie_(slow|weak)$/.test(r.effect_label)).map((r) => r.effect_label), [], ctx, { templates: { ...overdriveTpl(sl * 2), ...braceTpl(sl * 2) }, sourceLabel: "Heart in the Engine" });
  if (res.some((r) => !r.ok || r.res?.abort)) return done("pilot_heart", { reason: "failed" });
  anim(a, "Heart in the Engine", `pi_heart:${{ dmg: 0, guard: 1, cure: 2 }[id]}`);
  v.heart = id === "cure" ? null : id;
  await saveVehicle(a, v);
  return done("pilot_heart", { pick: id });
}

// Flexible Configuration (Equipment / Guard while driving) and Steel Witch's swap: the panel's flex view.
export async function runFlex(row, ctx) {
  const a = ctx.reactorActor; if (!a) return fail("pilot_flex", "", false);
  const v = R.readVehicle(a);
  if (!v.aboard) return done("pilot_flex", { reason: "not-driving" });
  const sl = row.flex_sl ? Number(row.flex_sl) || 1 : R.skillSL(a, "Flexible Configuration");
  if (!sl || !R.dis(v).length) return done("pilot_flex", { reason: "nothing-to-swap" });
  const spec = { mode: "flex", actorId: a.id, flexSL: sl, label: row.flex_label ?? "Flexible Configuration" };
  const res = await askPanel(spec, ctx, () => simFlexPick(a, v, sl));
  if (!res?.en) return done("pilot_flex", { reason: "skipped" });
  // re-check the swap on the GM: out ≤ SL, in ≤ out, every loadout rule
  const f = R.flexCount(v, res);
  if (f.out > sl || f.in > f.out) return fail("pilot_flex", "That swap breaks Flexible Configuration's limits.", false);
  const r = await setLoadout(a, res);
  // Steel Witch's swap plays its own take (pi_witch:0, runWitch)
  if (r.ok && row.flex_label !== "Steel Witch") anim(a, "Flexible Configuration", "pi_config");
  return r.ok ? done("pilot_flex", { out: f.out, in: f.in }) : fail("pilot_flex", r.why, false);
}

// Steel Witch: after the first spell of your turn while driving → swap 1 module, or +5 next damaging spell, or +10 next healing spell.
const witchTpls = () => ({
  // Witch Spark is granted DURING the first spell (pre-resolve), so it sleeps through that spell: charges 0 → that spell's
  // completion arms it (charges 1) → the next damaging spell gets +5 and spends it.
  [NAMES.witchSpark]: { name: NAMES.witchSpark, img: "icons/svg/lightning.svg", transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["buff"] },
    flags: { [NS]: { category: "buff", lifetimeMode: "persistent_counter", conflictScoped: true, charges: 0, pilotMarker: NAMES.witchSpark, reactionConfig: {
      reaction_config_table: rowT([
        { reaction_effect_ref: "ws_add", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ACTION_IS_SPELL == 1 && DAMAGE_IS_HP == 1 && AE_CHARGES_WITCH_SPARK >= 1" },
        { reaction_effect_ref: "ws_end", reaction_trigger: "creature_completes_action", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ACTION_IS_SPELL == 1 && AE_CHARGES_WITCH_SPARK >= 1" },
        { reaction_effect_ref: "ws_arm", reaction_trigger: "creature_completes_action", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "AE_CHARGES_WITCH_SPARK == 0" }]),
      effect_table: rowT([{ effect_label: "ws_add", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: "5" },
        { effect_label: "ws_end", effect_kind: "remove_ae", ae_template_ref: NAMES.witchSpark, count: "all", include_persistent: true, target_ref: "self" },
        { effect_label: "ws_arm", effect_kind: "pilot_witch_arm" }]) } } } },
  [NAMES.witchMend]: { name: NAMES.witchMend, img: "icons/svg/heal.svg", transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["buff"] },
    flags: { [NS]: { category: "buff", lifetimeMode: "persistent_counter", conflictScoped: true, pilotMarker: NAMES.witchMend, reactionConfig: {
      reaction_config_table: rowT([
        { reaction_effect_ref: "wm_add", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ACTION_IS_SPELL == 1" },
        { reaction_effect_ref: "wm_end", reaction_trigger: "creature_completes_spell", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ACTION_IS_SPELL == 1" }]),
      effect_table: rowT([{ effect_label: "wm_add", effect_kind: "adjust_grant", grant_operation: "add", grant_amount: "10", grant_scope: "per_action", grant_resource: "hp" },
        { effect_label: "wm_end", effect_kind: "pilot_witch_spent" }]) } } } },
  [NAMES.witchTurn]: { name: NAMES.witchTurn, img: null, transfer: false, disabled: false, changes: [], statuses: [], system: { tags: [] },
    flags: { [NS]: { ...MARK, conflictScoped: true, pilotMarker: NAMES.witchTurn } } },
});
export async function runWitch(row, ctx) {
  const a = ctx.reactorActor; if (!a) return done("pilot_witch");
  const v = R.readVehicle(a);
  if (!v.aboard) return done("pilot_witch", { reason: "not-driving" });
  if ((a.effects?.contents ?? []).some((e) => e.name === NAMES.witchTurn)) return done("pilot_witch", { reason: "not-first-spell" });
  const T = witchTpls();
  const hadSpark = (a.effects?.contents ?? []).some((e) => e.name === NAMES.witchSpark), hadMend = (a.effects?.contents ?? []).some((e) => e.name === NAMES.witchMend);
  await runRows([{ effect_label: "sw_mark", effect_kind: "apply_ae", ae_template_ref: NAMES.witchTurn, ae_duplicate_mode: "replace", ae_lifetime_mode: "target_turn_end", ae_duration_rounds: "1", target_ref: "self" }], ["sw_mark"], [], ctx, { templates: T, sourceLabel: "Steel Witch" });
  const canSwap = v.en.length && R.dis(v).length;
  const refs = [...(canSwap ? ["sw_swap"] : []), "sw_spark", "sw_mend", "sw_no"];
  const labels = [...(canSwap ? ["Swap a module"] : []), "+5 damage", "+10 healing", "Not now"];
  const descs = [...(canSwap ? ["Disable one enabled module, then enable one disabled module."] : []), "The next spell you cast this scene that deals damage deals 5 extra damage.", "The next spell you cast this scene that restores HP restores 10 more to each creature.", ""];
  await runRows([
    { effect_label: "sw_ask", effect_kind: "open_action_menu", menu_title: "Steel Witch", menu_subtitle: "After your first spell this turn", menu_pick_count: "1",
      menu_option_refs: refs.join(", "), menu_option_labels: labels.join("|"), menu_option_descriptions: descs.join("|") },
    { effect_label: "sw_swap", effect_kind: "pilot_flex", flex_sl: "1", flex_label: "Steel Witch", menu_label: "Swap a module" },
    { effect_label: "sw_spark", effect_kind: "apply_ae", ae_template_ref: NAMES.witchSpark, ae_duplicate_mode: "replace", target_ref: "self", menu_label: "+5 damage" },
    { effect_label: "sw_mend", effect_kind: "apply_ae", ae_template_ref: NAMES.witchMend, ae_duplicate_mode: "replace", target_ref: "self", menu_label: "+10 healing" },
    { effect_label: "sw_no", effect_kind: "pilot_noop", menu_label: "Not now" },
  ], ["sw_ask"], [], ctx, { templates: T, sourceLabel: "Steel Witch" });
  const has = (n) => (a.effects?.contents ?? []).some((e) => e.name === n);
  const swapped = R.readVehicle(a).en.join() !== v.en.join();
  const take = swapped ? 0 : has(NAMES.witchSpark) && !hadSpark ? 1 : has(NAMES.witchMend) && !hadMend ? 2 : null;
  if (take != null) anim(a, "Steel Witch", `pi_witch:${take}`);
  return done("pilot_witch");
}
/** Witch Mend ends after the next spell that restores HP (one whose effect rows grant HP). */
/** A take from an authored row (Counterstrike): played by the pilot (the marker's applier) at the attacker. Awaited: it lands before the damage. */
export async function runAnim(row, ctx) {
  let pilot = ctx.reactorActor;
  try { if (ctx.appliedByActorUuid) pilot = (await fromUuid(ctx.appliedByActorUuid)) ?? pilot; } catch { /* keep the reactor */ }
  const at = ctx.payload?.causeTokenUuid ?? ctx.payload?.attackerUuid ?? null;
  await anim(pilot, row.anim_skill ?? "Personal Vehicle", row.anim_take, at ? [at] : []);
  return done("pilot_anim");
}
export async function runWitchArm(row, ctx) {
  const a = ctx.reactorActor;
  const ae = (a?.effects?.contents ?? []).find((e) => e.name === NAMES.witchSpark);
  if (ae && !(Number(ae.flags?.[NS]?.charges) > 0)) await ae.update({ [`flags.${NS}.charges`]: 1 });
  return done("pilot_witch_arm");
}
export async function runWitchSpent(row, ctx) {
  const a = ctx.reactorActor; if (!a) return done("pilot_witch_spent");
  const name = String(ctx.payload?.sourceSkillName ?? "");
  const spell = itemsOf(a).find((i) => i.name === name);
  const rows = Object.values(spell?.system?.props?.effect_table ?? {}).filter((r) => r && r.$deleted !== true);
  const heals = rows.some((r) => String(r.effect_kind) === "grant" && String(r.grant_resource ?? "hp").toLowerCase() === "hp" && !String(r.grant_amount ?? "").trim().startsWith("-"));
  const ids = (a.effects?.contents ?? []).filter((e) => e.name === NAMES.witchMend).map((e) => e.id);
  if (heals && ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids);
  return done("pilot_witch_spent", { heals });
}

// Overload Burst: at 0 HP the first time this scene while driving → 1 HP, everyone out, the vehicle disappears, then
// Crisis-score damage (the chosen type) to one creature you can see; the next Compression Tech call costs +1 FP.
export async function runOverload(row, ctx) {
  const a = ctx.reactorActor; if (!a) return done("pilot_overload");
  const v = R.readVehicle(a);
  if (!v.aboard) return done("pilot_overload", { reason: "not-driving" });
  await runRows([{ effect_label: "ob_mark", effect_kind: "apply_ae", ae_template_ref: NAMES.overloadSpent, ae_duplicate_mode: "replace", target_ref: "self" }], ["ob_mark"], [], ctx,
    { templates: { [NAMES.overloadSpent]: { name: NAMES.overloadSpent, img: null, transfer: false, disabled: false, changes: [], statuses: [], system: { tags: [] }, flags: { [NS]: { ...MARK, conflictScoped: true, pilotMarker: NAMES.overloadSpent } } } }, sourceLabel: "Overload Burst" });
  await leave(a, { why: "Overload Burst" });
  const nv = R.readVehicle(a); nv.present = false; nv.callFp = 1; await saveVehicle(a, nv);
  await setMarkers(a, [markerAe(NAMES.stowed, [{ key: "grant_objective", mode: 0, priority: 0, value: "pilot_call" }], {})]);
  const crisis = Math.floor((Number(a.system?.props?.max_hp) || 0) / 2);
  const pickRow = { effect_label: "ob_pick", effect_kind: "targeting", candidate_source: "combat", category: "any", mode: "single", allow_empty: true, exclude_self: true, target_filter: "CUR_HP > 0",
    menu_label: "Overload Burst", menu_description: `${crisis} ${v.overloadType} damage to one creature you can see.` };
  const [pick] = await runRows([pickRow], ["ob_pick"], [], ctx, { sourceLabel: "Overload Burst" });
  const picked = (pick?.res?.applied ?? []).map(tokenUuidOf).filter(Boolean);
  let res = [];
  if (picked.length) {
    await anim(a, "Overload Burst", "pi_overload", picked); // the burst plays before its damage lands
    res = await runRows([{ effect_label: "ob_dmg", effect_kind: "deal_damage", damage_amount: String(crisis), damage_element: v.overloadType, damage_cause: "damage", damage_resource: "hp", target_ref: "action_targets" }],
      ["ob_dmg"], picked, ctx, { sourceLabel: "Overload Burst" });
  }
  Hooks.callAll("fuPilotVehicle", { op: "overload", actorId: a.id });
  return done("pilot_overload", { res: res.map((x) => x.ok) });
}

// Dynamic Synchronization: at turn start while driving, sync with a PC driving their own vehicle or riding yours.
const bondStrength = (from, to) => {
  try {
    const bonds = Object.values(from?.system?.props?.bond_table ?? from?.system?.props?.bonds ?? {}).filter((b) => b && b.$deleted !== true);
    const b = bonds.find((x) => String(x.bond_name ?? x.name ?? "").trim().toLowerCase() === String(to?.name ?? "").toLowerCase());
    if (!b) return 0;
    return ["bond_emotion_1", "bond_emotion_2", "bond_emotion_3", "emotion1", "emotion2", "emotion3"].filter((k) => String(b[k] ?? "").trim()).length;
  } catch { return 0; }
};
const syncTpl = (n, withId, name, owner = true) => ({ name: NAMES.sync, img: "icons/svg/circle.svg", transfer: false, disabled: false, changes: [], statuses: [], system: { tags: ["buff"] },
  description: `<p>Synchronized with ${name}.</p>`,
  flags: { [NS]: { category: "buff", lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true, uncleansable: true, pilotMarker: NAMES.sync, syncWith: withId,
    reactionConfig: { reaction_config_table: rowT([
      ...(n > 0 ? [{ reaction_effect_ref: "sy_add", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "DAMAGE_IS_HP == 1" }] : []),
      // the hand-off is the skill owner's ("at the end of your turn"); the partner only gets the damage bonus
      ...(owner ? [{ reaction_effect_ref: "sy_next", reaction_trigger: "turn_end", reaction_passive_mode: "ask", reaction_source: "self" }] : [])]),
    effect_table: rowT([{ effect_label: "sy_add", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: String(n) },
      { effect_label: "sy_next", effect_kind: "pilot_sync_next", menu_label: `${name} acts next`, menu_description: `Dynamic Synchronization: ${name} may take their turn right after yours.` }]) } } } });
export function syncCandidates(actor) {
  const v = R.readVehicle(actor);
  if (!v.aboard) return [];
  const mine = new Set(v.passengers.map((p) => p.id));
  return pcsOnSide(actor).filter((o) => mine.has(o.id) || R.readVehicle(o).aboard);
}
export async function runSync(row, ctx) {
  const a = ctx.reactorActor; if (!a) return done("pilot_sync");
  const list = syncCandidates(a).filter((o) => (Number(o.system?.props?.current_hp) || 0) > 0);
  if (!list.length) return done("pilot_sync", { reason: "nobody" });
  const refs = list.map((o, i) => `sy_pick_${i}`);
  await runRows([
    { effect_label: "sy_ask", effect_kind: "open_action_menu", menu_title: "Dynamic Synchronization", menu_subtitle: "Synchronize with", menu_pick_count: "1",
      menu_option_refs: [...refs, "sy_no"].join(", "), menu_option_labels: [...list.map((o) => o.name), "Not now"].join("|") },
    ...list.map((o, i) => ({ effect_label: refs[i], effect_kind: "pilot_sync_with", menu_label: o.name, pilot_pick: o.id })),
    { effect_label: "sy_no", effect_kind: "pilot_noop", menu_label: "Not now" },
  ], ["sy_ask"], [], ctx, { sourceLabel: "Dynamic Synchronization" });
  return done("pilot_sync");
}
/** The picked partner (an option row of pilot_sync's menu). */
export async function runSyncWith(row, ctx) {
  const a = ctx.reactorActor, other = game.actors?.get(row?.pilot_pick);
  if (!a || !other) return done("pilot_sync_with", { reason: "gone" });
  // "synchronize with someone else" ends any earlier sync on either side
  await endSync(a); await endSync(other);
  const n = bondStrength(a, other) + bondStrength(other, a);
  await a.createEmbeddedDocuments("ActiveEffect", [syncTpl(n, other.id, other.name)]);
  await other.createEmbeddedDocuments("ActiveEffect", [syncTpl(n, a.id, a.name, false)]);
  const va = R.readVehicle(a); va.sync = { id: other.id, name: other.name, bonus: n }; await saveVehicle(a, va);
  if (R.isPilot(other)) { const vo = R.readVehicle(other); vo.sync = { id: a.id, name: a.name, bonus: n }; await saveVehicle(other, vo); }
  console.log(TAG, `${a.name} synchronizes with ${other.name} (+${n} damage)`);
  anim(a, "Dynamic Synchronization", "pi_sync", [tokenOf(other)]);
  return done("pilot_sync_with", { with: other.name, bonus: n });
}
/** Turn end while synchronized: the partner may act right after you (take_turn_next refuses one who already acted). */
export async function runSyncNext(row, ctx) {
  const a = ctx.reactorActor;
  const ae = (a?.effects?.contents ?? []).find((e) => e.name === NAMES.sync);
  const other = game.actors?.get(ae?.flags?.[NS]?.syncWith);
  const tok = other?.getActiveTokens?.()?.[0]?.document?.uuid;
  if (!tok) return done("pilot_sync_next", { reason: "no-partner" });
  const r = await runRows([{ effect_label: "sy_go", effect_kind: "take_turn_next", target_ref: "action_targets" }], ["sy_go"], [tok], ctx, { sourceLabel: "Dynamic Synchronization" });
  return done("pilot_sync_next", { res: r.map((x) => x.ok) });
}
export async function runNoop() { return done("pilot_noop"); }

/** Read for the anim port + tests: where the vehicle is (layer data). */
export function vehicleLayer(actor) {
  const v = R.readVehicle(actor);
  const look = v.frame ? v.look?.[v.frame] ?? null : null;
  return { frame: v.frame, name: v.name, skin: R.SKINS[v.skin]?.[1] ?? null, present: v.present, aboard: v.aboard,
    passengers: v.passengers.map((p) => p.id), img: look?.img ?? null, size: Number(look?.size) || 1, custom: !!look?.img };
}
