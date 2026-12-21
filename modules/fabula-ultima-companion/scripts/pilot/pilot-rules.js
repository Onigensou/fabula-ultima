/**
 * Pilot (Techno Fantasy Atlas pp. 159–169) — the vehicle's book data and every loadout rule, ported from the approved
 * HUD mockup (class-design/tfa-classes/hud/pilot-hud.js r6: FRAMES, MOD, HINT, SKINS, HEART, rules, tryMove, SIL).
 * Pure: no Foundry calls except the actor readers at the bottom, so the rules run in node tests too.
 *
 * Vehicle state lives on the Pilot actor: flags["fabula-ultima-companion"].pilot (see blankVehicle). The module items
 * are the world's "Module: X" equipment items; a Pilot's own copies carry flags[NS].pilotModule = <module id>.
 */
export const NS = "fabula-ultima-companion";
export const FLAG = "pilot";

// ── frames
export const FRAMES = {
  exo: { n: "Exoskeleton", w: 2, a: 1, pass: 0, dist: "No modifier", icon: "power", rule: "If you use the Compression Tech Skill with this personal vehicle, ignore the IP cost." },
  mecha: { n: "Mecha", w: 2, a: 1, pass: 0, dist: "×2", icon: "secondary", rule: "" },
  steed: { n: "Steed", w: 1, a: 1, pass: 1, dist: "×2", icon: "turbo", rule: "If you use the Heart in the Engine Skill with this personal vehicle, ignore the MP cost." },
};
export const FRAME_IDS = ["exo", "mecha", "steed"];

// ── modules (book text quoted unchanged)
const W = (n, cat, dmg, o = {}) => ({ n, k: "w", cat, acc: o.wlp ? "DEX + WLP" : "DEX + INS", bon: o.bon || 0, dmg, ty: o.ty || "physical", rg: o.rg || "Melee", cum: !!o.cum, text: o.text || "" });
const CUMB = "A personal vehicle with this module enabled cannot have any other weapon modules enabled.";
export const MOD = {
  arcane: W("Arcane", "Arcane", 8, { wlp: 1 }), axe: W("Axe", "Heavy", 12), blade: W("Blade", "Dagger", 6, { bon: 1 }),
  bow: W("Bow", "Bow", 12, { bon: 1, rg: "Ranged", cum: 1, text: CUMB }), cannon: W("Cannon", "Firearm", 14, { rg: "Ranged", cum: 1, text: CUMB }),
  claw: W("Claw", "Brawling", 8, { text: "This weapon can be used to interact with the scene as if it were a free hand." }),
  claymore: W("Claymore", "Sword", 14, { bon: 1, cum: 1, text: CUMB }), esoteric: W("Esoteric", "Arcane", 12, { wlp: 1, cum: 1, text: CUMB }),
  flail: W("Flail", "Flail", 10), flamer: W("Flamer", "Firearm", 8, { ty: "fire" }),
  machinegun: W("Machine Gun", "Firearm", 10, { rg: "Ranged", cum: 1, text: CUMB + " Additionally, when you perform the Attack action and attack with this weapon module, you may perform two separate attacks instead of one (against the same target or against different targets). If you do, both attacks follow the rules for two-weapon fighting: each attack loses the multi property and cannot gain it, and you treat the High Roll of each Accuracy Check as being equal to 0 when determining damage." }),
  rifle: W("Rifle", "Firearm", 10, { rg: "Ranged" }), scythe: W("Scythe", "Heavy", 16, { cum: 1, text: CUMB }),
  shield: { n: "Shield", k: "w", cat: "Shield", shield: true, frames: ["exo", "mecha"], text: "(Exoskeleton and Mecha frames only) While driving this personal vehicle, you gain a +2 bonus to Defense and a +2 bonus to Magic Defense. Additionally, this weapon module does not count as a \"weapon\": instead, it counts as an equipped shield. This module cannot be equipped in your main hand slot, unless you have acquired the Dual Shieldbearer Skill." },
  spear: W("Spear", "Spear", 10), sword: W("Sword", "Sword", 8, { bon: 1 }), trident: W("Trident", "Spear", 14, { bon: 1, cum: 1, text: CUMB }),
  flexible: { n: "Flexible Plating", k: "a", def: "DEX die + 2", mdef: "INS die + 1", fd: (s) => s.dex + 2, fm: (s) => s.ins + 1 },
  heavy: { n: "Heavy Plating", k: "a", martial: true, def: 12, mdef: 8 },
  runic: { n: "Runic Plating", k: "a", martial: true, def: 10, mdef: 11 },
  standard: { n: "Standard Plating", k: "a", martial: true, def: 11, mdef: 10 },
  aerial: { n: "Aerial", k: "s", slots: 2, text: "(counts as two enabled modules) This personal vehicle can fly, and its distance becomes ×3. While you are driving this personal vehicle, your melee attacks can target flying creatures, and none of the creatures inside the personal vehicle can be targeted by melee attacks unless the attacker is flying or is somehow able to reach flying targets. These benefits do not apply while the personal vehicle is inactive or grounded, while you are in Crisis, or while you are covering another creature with the Guard action. Additionally, if a creature aboard this personal vehicle suffers air, bolt or ice damage during a conflict, the benefits of this module cease until the start of your next turn." },
  antielement: { n: "Anti-Element", k: "s", opts: ["air", "bolt", "earth", "fire", "ice"], text: "Each time you enable this module on your personal vehicle, choose a damage type: air, bolt, earth, fire or ice. Creatures aboard this personal vehicle are treated as being Resistant to the chosen damage type as long as this module remains enabled." },
  targeting: { n: "Advanced Targeting", k: "s", text: "While driving this personal vehicle, you gain a +2 bonus to your Accuracy Checks and to Magic Checks for offensive spells you cast." },
  counterstrike: { n: "Counterstrike", k: "s", text: "After a creature aboard this personal vehicle is hit by a ranged attack, if you are driving this vehicle, you may spend 1 Inventory Point. If you do, the attacker suffers 10 physical damage (after their attack has been resolved). This amount increases by 5 damage if you are level 20 or higher, or by 10 damage if you are level 40 or higher." },
  excavation: { n: "Excavation", k: "s", text: "This personal vehicle can burrow through the ground and is equipped with bright lights." },
  expanded: { n: "Expanded Plating", k: "s", frames: ["mecha", "steed"], text: "(Mecha and Steed frames only) While you are driving this personal vehicle, if it has a Heavy, Runic, or Standard Plating module enabled, all passengers aboard may treat their Defense and Magic Defense scores as being equal to those provided by the armor module in question (they may still use their normal scores if those are better)." },
  magistatic: { n: "Magistatic", k: "s", text: "After you pay the MP cost of an Arcanum, spell, or verse, if you are driving this personal vehicle and have an arcane weapon equipped, you recover 5 Mind Points, or 10 Mind Points if the cost was equal to or higher than 30 MP." },
  power: { n: "Power", k: "s", frames: ["exo", "mecha"], text: "(Exoskeleton and Mecha frames only) While driving this personal vehicle, you gain a +2 bonus to all Opposed Checks that rely on brute force or physical resistance." },
  rapid: { n: "Rapid Interface", k: "s", text: "When you enter this personal vehicle on your turn during a conflict, you may immediately perform an additional action." },
  seafarer: { n: "Seafarer", k: "s", text: "This personal vehicle can travel on water and underwater." },
  seat: { n: "Seat", k: "s", frames: ["mecha", "steed"], text: "(Mecha and Steed only) This personal vehicle can transport an additional human-sized passenger." },
  secondary: { n: "Secondary Offensive", k: "s", frames: ["exo", "mecha"], pickW: true, text: "(Exoskeleton and Mecha frames only) Each time you enable this module on your personal vehicle, choose one of its disabled weapon modules. As long as the chosen module is disabled and this module is enabled, you may use an action to perform a free attack with that weapon module." },
  sensor: { n: "Sensor", k: "s", text: "While driving this personal vehicle, you gain a +2 bonus to Open Checks made to examine nearby creatures, items and locations." },
  turbo: { n: "Turbo", k: "s", text: "While driving this personal vehicle, you gain a +2 bonus to all Opposed Checks that rely on speed and rapid maneuvers." },
};
for (const [id, m] of Object.entries(MOD)) m.id = id;
/** World item name of each module ("Module: X"). Advanced Targeting was authored "Module: Advance Targeting"; both match. */
export const itemNameOf = (id) => `Module: ${MOD[id]?.n ?? id}`;
const NAME_ALIAS = { "module: advance targeting": "targeting" };
export function moduleIdOfName(name) {
  const s = String(name ?? "").trim().toLowerCase();
  if (NAME_ALIAS[s]) return NAME_ALIAS[s];
  for (const m of Object.values(MOD)) if (`module: ${m.n.toLowerCase()}` === s) return m.id;
  return null;
}

export const HINT = { aerial: "Flies · counts as two", targeting: "+2 Accuracy and Magic", counterstrike: "1 IP: damage back", excavation: "Burrows · bright lights", expanded: "Passengers use the plating", magistatic: "MP back after spells", power: "+2 brute-force checks", rapid: "Act again on boarding", seafarer: "Water and underwater", seat: "+1 passenger", sensor: "+2 to examine", turbo: "+2 speed checks" };
export const KIND = { w: "Weapon", a: "Armor", s: "Support" };
export const SKINS = [["Crimson", "#c8463a"], ["Cobalt", "#3a6fc8"], ["Verdant", "#3f9a5a"], ["Amber", "#d89a2a"], ["Violet", "#7a4fc0"], ["Steel", "#7d8790"]];
export const HEART = [
  { id: "dmg", n: "Overdrive", line: (sl) => `The next time you deal damage this turn, deal <b>${sl * 2}</b> extra damage.`, chip: (sl) => `Next damage +${sl * 2}` },
  { id: "guard", n: "Brace", line: (sl) => `The next time you suffer damage before your next turn, it is reduced by <b>${sl * 2}</b> (before Affinities).`, chip: (sl) => `Next damage taken −${sl * 2}` },
  { id: "cure", n: "Purge", line: () => `Recover from <span class="pv-st">slow</span> or <span class="pv-st">weak</span> (your choice).`, chip: () => "Cured" },
];
export const OVERLOAD_TYPES = ["bolt", "dark", "fire", "ice", "light"];

// ── vehicle state
export function blankVehicle() {
  return { frame: null, name: "", skin: 1, owned: [], en: [], hands: { main: null, off: null }, opt: {}, look: {},
    present: true, aboard: false, saved: null, heart: null, overloadScene: "", callFp: 0, overloadType: "fire", passengers: [], sync: null };
}
export function normVehicle(raw) {
  const v = { ...blankVehicle(), ...(raw && typeof raw === "object" ? JSON.parse(JSON.stringify(raw)) : {}) };
  v.owned = [...new Set((v.owned ?? []).filter((id) => MOD[id]))];
  v.en = [...new Set((v.en ?? []).filter((id) => v.owned.includes(id)))];
  v.hands = { main: v.hands?.main ?? null, off: v.hands?.off ?? null };
  for (const h of ["main", "off"]) if (v.hands[h] && !v.en.includes(v.hands[h])) v.hands[h] = null;
  if (!FRAMES[v.frame]) v.frame = null;
  if (!v.name) v.name = v.frame ? `${FRAMES[v.frame].n}` : "";
  v.skin = Math.max(0, Math.min(SKINS.length - 1, Number(v.skin) || 0));
  v.opt = v.opt && typeof v.opt === "object" ? v.opt : {};
  v.look = v.look && typeof v.look === "object" ? v.look : {};
  v.passengers = Array.isArray(v.passengers) ? v.passengers : [];
  if (!OVERLOAD_TYPES.includes(v.overloadType)) v.overloadType = "fire";
  return v;
}
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const dis = (v) => v.owned.filter((id) => !v.en.includes(id));
export const slotsOf = (list) => list.reduce((n, id) => n + (MOD[id]?.slots || 1), 0);
export const capOf = (pvSL) => 3 + Math.max(1, Number(pvSL) || 1);
/** Modules the Pilot has learned the right to: 3 at SL 1, 2 more per later SL. */
export const moduleAllowance = (pvSL) => { const sl = Number(pvSL) || 0; return sl <= 0 ? 0 : 3 + 2 * (sl - 1); };
export const owedModules = (v, pvSL) => Math.max(0, moduleAllowance(pvSL) - v.owned.length);
export const passengerCap = (v) => (FRAMES[v.frame]?.pass ?? 0) + (v.en.includes("seat") ? 1 : 0);

// ── rules: every check the game makes on a loadout (book pp. 160–169). ctx = { pvSL, dualShield }
export function rules(v, ctx = {}) {
  const F = FRAMES[v.frame] ?? FRAMES.mecha, cap = capOf(ctx.pvSL);
  const en = v.en.map((id) => MOD[id]).filter(Boolean), weap = en.filter((m) => m.k === "w"), arm = en.filter((m) => m.k === "a"), sup = en.filter((m) => m.k === "s");
  const out = [], R = (id, ok, text) => out.push({ id, ok, text });
  const n = slotsOf(v.en);
  R("cap", n <= cap, `Enabled modules ${n} / ${cap} (3 + Personal Vehicle SL ${Math.max(1, Number(ctx.pvSL) || 1)})${v.en.includes("aerial") ? " · Aerial counts as two" : ""}`);
  R("weap", weap.length <= F.w, `Weapon modules ${weap.length} / ${F.w} (${F.n})`);
  R("arm", arm.length <= F.a, `Armor modules ${arm.length} / ${F.a}`);
  const cum = weap.find((m) => m.cum);
  R("cum", !cum || weap.length === 1, cum ? `${cum.n} is cumbersome: no other weapon module` : "No cumbersome weapon module enabled");
  for (const m of en) if (m.frames && !m.frames.includes(v.frame)) R("frame-" + m.id, false, `${m.n}: ${m.frames.map((f) => FRAMES[f].n).join(" and ")} frames only`);
  if (v.en.includes("shield")) {
    const ok = v.hands.main !== "shield" || !!ctx.dualShield;
    R("shieldhand", ok, v.hands.main === "shield" ? (ok ? "Shield in the main hand (Dual Shieldbearer)" : "Shield can't sit in the main hand (Dual Shieldbearer)") : "Shield sits in the off hand");
  }
  const names = sup.map((m) => m.n), dup = names.find((x, i) => names.indexOf(x) !== i);
  R("dup", !dup, dup ? `Two ${dup} modules enabled` : "No support module enabled twice");
  const hw = weap.filter((m) => v.hands.main !== m.id && v.hands.off !== m.id);
  R("hands", !hw.length, hw.length ? `${hw.map((m) => m.n).join(", ")} needs a hand` : "Every weapon module has a hand");
  return out;
}
export const firstBad = (v, ctx) => rules(v, ctx).find((r) => !r.ok);

export function flexCount(base, t) { return { out: base.en.filter((x) => !t.en.includes(x)).length, in: t.en.filter((x) => !base.en.includes(x)).length }; }

/**
 * Move a module: dest = "en" | "dis" | "main" | "off". Returns { v: next, why: null } if fine, else { v: null, why }.
 * why "" = nothing to do. ctx = { pvSL, dualShield, flex: { base, sl } | null }.
 */
export function tryMove(v, id, dest, ctx = {}) {
  const m = MOD[id];
  if (!m || !v.owned.includes(id)) return { v: null, why: "" };
  const t = clone(v);
  const wasEn = t.en.includes(id);
  if (dest === "dis") { if (!wasEn) return { v: null, why: "" }; t.en = t.en.filter((x) => x !== id); if (t.hands.main === id) t.hands.main = null; if (t.hands.off === id) t.hands.off = null; }
  else {
    if (m.k !== "w" && (dest === "main" || dest === "off")) return { v: null, why: `${m.n} is not a weapon module` };
    if (!wasEn) t.en.push(id);
    if (m.k === "w") {
      let hand = dest === "main" || dest === "off" ? dest : (t.hands.main === id || t.hands.off === id) ? null : (m.shield && !ctx.dualShield ? "off" : !t.hands.main ? "main" : "off");
      if (FRAMES[t.frame]?.w === 1 && hand === "off") hand = "main"; // a Steed has one weapon module: a new one takes the main hand
      if (hand) {
        const other = t.hands[hand];
        if (t.hands.main === id) t.hands.main = null; if (t.hands.off === id) t.hands.off = null;
        if (other && other !== id) { // the hand's module moves to the other hand if free, else back to the tray
          const o2 = hand === "main" ? "off" : "main";
          if (wasEn && !t.hands[o2]) t.hands[o2] = other; else { t.en = t.en.filter((x) => x !== other); }
        }
        t.hands[hand] = id;
      }
    }
    if (m.pickW && !t.opt[id]) t.opt[id] = dis(t).find((x) => MOD[x].k === "w") || null;
    if (m.opts && !t.opt[id]) t.opt[id] = m.opts[0];
  }
  if (FRAMES[t.frame]?.w === 1 && t.hands.off) { t.en = t.en.filter((x) => x !== t.hands.off); t.hands.off = null; }
  const bad = firstBad(t, ctx); if (bad) return { v: null, why: bad.text };
  if (ctx.flex) {
    const f = flexCount(ctx.flex.base, t);
    if (f.out > ctx.flex.sl) return { v: null, why: `Flexible Configuration: up to ${ctx.flex.sl} module${ctx.flex.sl === 1 ? "" : "s"} out` };
    if (f.in > f.out) return { v: null, why: `Flexible Configuration: enable no more than you disabled (${f.out})` };
  }
  return { v: t, why: null };
}

/** Learn a module (the Garage pick owed by Personal Vehicle's SL). Never auto-enables. */
export function learn(v, id, pvSL) {
  if (!MOD[id] || v.owned.includes(id)) return { v: null, why: "" };
  if (owedModules(v, pvSL) <= 0) return { v: null, why: "No module pick waiting. Take Personal Vehicle again at Level Up." };
  const t = clone(v); t.owned.push(id);
  return { v: t, why: null };
}

export const optLine = (v, id) => { const m = MOD[id], o = v.opt[id]; if (!m) return ""; if (m.opts) return o ? `vs ${o}` : ""; if (m.pickW) return o ? `fires ${MOD[o]?.n ?? o}` : "pick a disabled weapon"; return ""; };
export const twoWeapon = (v) => { const a = MOD[v.hands.main], b = MOD[v.hands.off]; return !!(a && b && !a.shield && !b.shield && a.cat === b.cat); };

// ── silhouettes (r3 outline, r4 shadow fill): parts [class, points, mirror?] + slot spots { main, off, armor, sup[] }
export const SIL = {
  mecha: { w: 300, h: 360, parts: [
    ["dk", "84,36 108,48 106,80 74,80 70,56", 1], ["gl", "76,80 92,80 90,92 78,92", 1],
    ["sh", "46,76 100,72 104,112 58,120 40,100", 1], ["sh", "54,120 82,118 80,170 52,172", 1], ["sh", "44,172 86,170 90,226 42,228", 1], ["dk", "50,230 82,230 78,254 54,254", 1],
    ["sh", "100,224 142,224 138,282 106,282", 1], ["dk", "104,282 140,282 138,292 106,292", 1], ["sh", "98,292 142,292 146,338 94,338", 1], ["dk", "86,338 148,338 152,354 82,354", 1],
    ["ac", "50,82 98,78 99,88 48,92", 1], ["ac", "44,198 88,196 88,205 44,207", 1], ["dk", "126,40 112,22 117,20 132,36", 1],
    ["dk", "146,12 154,12 157,26 143,26"], ["sh", "132,26 168,26 176,44 170,64 130,64 124,44"], ["dk", "140,64 160,64 158,76 142,76"],
    ["sh", "104,76 196,76 214,108 200,166 100,166 86,108"], ["dk", "94,112 112,112 108,150 100,150", 1],
    ["dk", "114,166 186,166 180,194 120,194"], ["sh", "96,194 204,194 212,224 88,224"],
  ], sk: { main: [64, 204, "R.arm"], off: [236, 204, "L.arm"], armor: [150, 122, "Core"],
    sup: [[94, 46, "Back R"], [206, 46, "Back L"], [120, 314, "Leg R"], [180, 314, "Leg L"], [50, 104, "Shoulder R"], [250, 104, "Shoulder L"], [150, 40, "Head"], [150, 208, "Waist"]] } },
  exo: { w: 300, h: 360, parts: [
    ["dk", "92,52 112,58 110,110 86,110 82,70", 1], ["gl", "88,110 104,110 102,118 90,118", 1],
    ["sh", "72,74 112,72 110,100 78,106 66,92", 1], ["sh", "74,106 96,104 94,156 72,158", 1], ["dk", "62,110 68,110 66,204 60,204", 1], ["sh", "68,160 98,158 100,212 66,214", 1], ["dk", "72,216 96,216 94,236 74,236", 1],
    ["dk", "106,182 112,182 112,304 106,304", 1], ["sh", "114,178 146,178 144,250 118,250", 1], ["sh", "116,254 146,254 148,328 114,328", 1], ["dk", "106,328 150,328 154,344 102,344", 1],
    ["sh", "134,20 166,20 174,40 168,62 132,62 126,40"], ["dk", "142,62 158,62 157,72 143,72"],
    ["sh", "112,72 188,72 198,104 190,160 110,160 102,104"], ["ac", "114,160 186,160 182,178 118,178"],
  ], sk: { main: [82, 194, "R.arm"], off: [218, 194, "L.arm"], armor: [150, 114, "Chest"],
    sup: [[92, 46, "Pack R"], [208, 46, "Pack L"], [124, 296, "Leg R"], [176, 296, "Leg L"], [48, 130, "Strut R"], [252, 130, "Strut L"], [150, 28, "Helm"], [150, 176, "Belt"]] } },
  steed: { w: 400, h: 230, dy: 10, parts: [
    ["dk", "64,86 44,34 78,34 104,80"],
    ["sh", "24,112 76,82 196,70 300,76 372,102 390,116 364,130 250,142 92,142 36,130"], ["gs", "172,74 210,48 268,50 300,76"],
    ["dk", "360,112 398,112 398,121 360,121"], ["dk", "74,142 156,142 150,160 80,160"], ["dk", "236,140 318,138 312,158 242,158"],
  ], sk: { main: [356, 122, "Nose mount"], off: null, armor: [205, 120, "Hull"],
    sup: [[74, 44, "Fin"], [250, 60, "Canopy"], [138, 112, "Seat"], [115, 176, "Rear pod"], [277, 176, "Front pod"], [40, 120, "Engine"], [312, 110, "Intake"], [196, 182, "Keel"]] } },
};

// ── actor readers (Foundry)
const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
export const skillItem = (actor, name) => itemsOf(actor).find((i) => i.name === name && !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase())) ?? null;
export const skillSL = (actor, name) => { const it = skillItem(actor, name); return it ? Math.max(1, Number(it.system?.props?.level ?? it.system?.props?.skill_level ?? 1) || 1) : 0; };
export const pvSL = (actor) => skillSL(actor, "Personal Vehicle");
export const isPilot = (actor) => actor?.type === "character" && pvSL(actor) > 0;
export const hasSkill = (actor, name) => !!skillItem(actor, name);
/**
 * The frame and the learned modules are Personal Vehicle's level-up picks (levelup-choices.js "personalvehicle"): its
 * "Frame: X" / "Module: X" effects, enabled = chosen (user 12-21: the frame is picked in Level Up, once, and goes back
 * only with the skill's first level). The vehicle flag keeps the rest (loadout, hands, look, aboard...). A copy without
 * the effects (before migration 2026-12-21-pilot-level-picks) still reads the flag.
 */
export const FRAME_PREFIX = "Frame: ", MODULE_PREFIX = "Module: ";
export const frameAeName = (f) => `${FRAME_PREFIX}${FRAMES[f]?.n ?? f}`;
export const moduleAeName = (id) => `${MODULE_PREFIX}${MOD[id]?.n ?? id}`;
const idk = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** The level-up choice keys (levelup-choices.js optionOf: "<group>-<idKey of the label>"). */
export const frameChoiceKey = (f) => `frame-${idk(FRAMES[f]?.n)}`;
export const moduleChoiceKey = (id) => `module-${idk(MOD[id]?.n)}`;
export function pickedOf(actor) {
  const it = skillItem(actor, "Personal Vehicle");
  const effs = it?.effects?.contents ?? (it?.effects ? [...it.effects] : []);
  if (!effs.some((e) => String(e.name ?? "").startsWith(FRAME_PREFIX))) return null;
  const on = effs.filter((e) => !e.disabled).map((e) => String(e.name ?? ""));
  const frame = FRAME_IDS.find((f) => on.includes(frameAeName(f))) ?? null;
  const owned = on.filter((n) => n.startsWith(MODULE_PREFIX)).map((n) => moduleIdOfName(n)).filter(Boolean);
  return { frame, owned };
}
/** The flag as stored (no level-up picks laid over it). */
export const storedVehicle = (actor) => normVehicle(actor?.getFlag?.(NS, FLAG) ?? actor?.flags?.[NS]?.[FLAG] ?? null);
export function readVehicle(actor) {
  const v = storedVehicle(actor);
  const p = pickedOf(actor);
  return p ? normVehicle({ ...v, frame: p.frame, owned: p.owned }) : v;
}
export const ctxOf = (actor) => ({ pvSL: pvSL(actor), dualShield: hasSkill(actor, "Dual Shieldbearer") });
export const ownModuleItems = (actor) => itemsOf(actor).filter((i) => i.flags?.[NS]?.pilotModule);
export const ownModuleItem = (actor, id) => ownModuleItems(actor).find((i) => i.flags[NS].pilotModule === id) ?? null;
export const DRIVING_AE = "Driving";
/**
 * The animation port's mirror (scripts/tfa/tfa-flags.js FLAG_VEHICLE, feat/tfa-anims): actor.flags[NS].tfaVehicle =
 * { driving, frame, look: { [frame]: { img, size } } }, img "" = the class art, size in % (100 = as drawn).
 * Written with every vehicle save (pilot-vehicle.saveVehicle); the source of truth stays flags[NS].pilot.
 */
export const ANIM_FLAG = "tfaVehicle";
export function animFlagOf(v) {
  const look = {};
  for (const f of FRAME_IDS) { const l = v.look?.[f]; look[f] = { img: l?.img ?? "", size: Math.round((Number(l?.size) || 1) * 100) }; }
  return { driving: !!(v.aboard && v.frame), frame: v.frame ?? null, look };
}
export const isDriving = (actor) => !!readVehicle(actor).aboard;
