// ============================================================================
// Attack takeovers — the pure rules (approved 2026-12-02).
//
// One attack = one run-up. A move accepted on an Attack (Bone Crusher, Barrage,
// Counterattack's free attack, …) REPLACES the weapon's normal animation instead
// of playing a second one around it.
//
// A skill opts in with data only, the item flag
//   flags["fabula-ultima-companion"].attackTakeover = {
//     slot:  "windup" | "strike" | "interrupt",
//     move:  "bone",              // the animation (attack-takeover-anims.js)
//     rank:  20,                  // the fixed list: lower wins inside a slot
//     takes: ["dazed","weak","mp"], // the menu options, in menu order (optional)
//     needsTake: true,            // no option picked = no takeover (Breach)
//     needsHit: true,             // nothing hit = the normal attack misses
//     single: true,               // only when the attack has one target
//     range: "melee" | "ranged",
//   }
//
// Slots play in order: windup, strike. Two moves in one slot: the lower rank
// plays; the other shows only its impact effect after the hit. `interrupt` takes
// over the whole attack (Crossfire: the enemy's shot is stopped in the air).
//
// Tested by attack-takeover-rules.test.mjs.
// ============================================================================

const lc = (v) => String(v ?? "").trim().toLowerCase();
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** A carrier's flag, validated. null = this item takes nothing over. */
export function readTakeover(flag) {
  if (!flag || typeof flag !== "object") return null;
  const slot = lc(flag.slot), move = lc(flag.move);
  if (!["windup", "strike", "interrupt"].includes(slot) || !move) return null;
  return { slot, move, rank: num(flag.rank, 50), takes: Array.isArray(flag.takes) ? flag.takes.map(lc) : [],
    needsTake: flag.needsTake === true, needsHit: flag.needsHit === true, single: flag.single === true, range: lc(flag.range) || null };
}

/** The option names a candidate's menu picks stand for (picks = option indexes, possibly nested). */
export function takeNames(takes, picks) {
  const flat = (Array.isArray(picks) ? picks : []).flat(3).map((p) => (p && typeof p === "object" ? p.index : p)).filter((p) => p !== null && p !== undefined && p !== "").map(Number);
  return flat.filter((i) => Number.isInteger(i) && takes[i]).map((i) => takes[i]);
}

/**
 * carriers: [{ id, takeover, picks, hits, asked, reactorTokenUuid }] — asked: the player accepted a pill; hits: how many targets
 *   the candidate applies to (null = not hit-gated). The same id may appear twice
 *   (Breach: a force row and a menu row); they merge.
 * attack: { targetCount, range, anyHit, chain, ownCinematic }
 * → null, or { mode: "takeover", windup, windup2, strike, losers, takes }
 *           or { mode: "interrupt", move, reactorTokenUuid }
 *           or { mode: "impact" }   (the weapon keeps its own animation)
 */
export function planTakeover(carriers, attack = {}) {
  const by = new Map();
  for (const c of carriers ?? []) {
    const t = c?.takeover; if (!t) continue;
    const have = by.get(c.id);
    if (!have) { by.set(c.id, { t, names: takeNames(t.takes, c.picks), hits: c.hits ?? null, asked: c.asked === true, reactorTokenUuid: c.reactorTokenUuid ?? null, n: by.size }); continue; }
    have.asked = have.asked || c.asked === true;
    have.names = [...have.names, ...takeNames(t.takes, c.picks)];
    have.hits = have.hits == null ? c.hits ?? null : c.hits == null ? have.hits : Math.max(have.hits, c.hits);
  }
  // an accepted menu move with no recorded pick (autopilot, sim): RESOLVE takes the first option, so does the show
  for (const e of by.values()) if (e.asked && e.t.takes.length && !e.names.length) e.names = [e.t.takes[0]];
  const ok = [...by.values()].filter(({ t, names, hits }) => {
    if (t.range && attack.range && t.slot !== "interrupt" && !lc(attack.range).startsWith(t.range.slice(0, 4))) return false;
    if (t.single && attack.targetCount !== 1) return false;
    if (t.needsHit && (hits === 0 || attack.anyHit === false)) return false;
    if (t.needsTake && !names.length) return false;
    return true;
  }).sort((a, b) => a.t.rank - b.t.rank || a.n - b.n);
  if (!ok.length) return null;
  // the weapon's own show is the attack: a Chain reveals its strikes, a cinematic is authored
  if (attack.chain || attack.ownCinematic) return { mode: "impact" };
  const inter = ok.find(({ t }) => t.slot === "interrupt");
  if (inter) return { mode: "interrupt", move: inter.t.move, reactorTokenUuid: inter.reactorTokenUuid };
  const wind = ok.filter(({ t }) => t.slot === "windup"), strikes = ok.filter(({ t }) => t.slot === "strike");
  const takes = {};
  for (const { t, names } of ok) if (names.length) takes[t.move] = names;
  return { mode: "takeover", windup: wind[0]?.t.move ?? null, windup2: wind[1]?.t.move ?? null,
    strike: strikes[0]?.t.move ?? null, losers: strikes.slice(1).map(({ t }) => t.move), takes };
}

/** The weapon's look for the animation, from action-anim-rules' pickAttack. */
export function weaponLook(pick) {
  if (!pick) return null;
  const tint = pick.tint ? `hue-rotate(${pick.tint.hue}deg) saturate(${pick.tint.sat}) brightness(${pick.tint.bright})` : "";
  const sfx = { slash: "wslash", blow: "wblow", blowM: "wblowm", pierce: "wpierce" };
  return { clip: pick.clip, scale: pick.scale, tint, hit: sfx[pick.sfx?.hit] ?? "wblow", el: pick.sfx?.element ?? null,
    heavy: pick.category === "Heavy", thrust: pick.category === "Spear", cut: ["Sword", "Dagger", "Spear", "Flail"].includes(pick.category),
    bow: pick.motion === "arrow", thrown: pick.motion === "throw", shot: pick.motion === "gun" ? "gunshot" : pick.motion === "arrow" ? "crossbow" : "wswing", swing: "wswing" };
}

/** How many targets the weapon's own targeting text allows ("Up to two creatures" → 2, a formula is evaluated by the caller's resolver). */
const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6 };
export function multiFromText(text, evalCount = null) {
  const m = /up\s+to\s+(\([^]*\)|\d+|[a-z]+)/i.exec(String(text ?? "")) ?? /multi\s*\(?\s*(\d+)/i.exec(String(text ?? ""));
  if (!m) return 1;
  const raw = m[1].trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  if (WORDS[raw.toLowerCase()]) return WORDS[raw.toLowerCase()];
  if (raw.startsWith("(") && evalCount) { const n = Number(evalCount(raw)); return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1; }
  return 1;
}
