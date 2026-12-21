/**
 * Monk (Low Fantasy Atlas, p.99-103) — the Soul Bead rules, pure (no Foundry). Plan page WPgviRWzzYxhiWC2wKH3uh, all
 * decisions approved as recommended (2026-12-16):
 *   - limit = half the current WLP die, 3 to 6; it caps the TOTAL (Core + Resolve) (mk-cap "a")
 *   - a conflict starts with a full set of Core beads; Core never feeds Clarity
 *   - spends take Core first, automatically (mk-order "a"); 2 MP per bead
 *   - after the first release this conflict: +2 Resolve at the start of each of the Monk's turns, up to the limit (mk-tick "a")
 *   - Clarity: one benefit per PAIR of Resolve beads, up to SL, one of each kind (mk-same "a"). CHOSEN WHEN A PAIR FORMS
 *     (user 2026-12-22, replaces the preset loadout of mk-pick "a"): the engine option menu at the Monk's turn start, kind
 *     then value (monk-clarity.js). `load` = the benefits picked this conflict, oldest first; losing a pair drops the NEWEST
 *     (no prompt). Nothing carries over to the next conflict.
 *   - Resonant Clarity: up to SL of the lit benefits shared (asked right after the pick), each with up to 3 allies the Monk
 *     picks in BD targeting mode (pick.to; user 12-22);
 *     Crystal Clear's +1 rides free (mk-cc "a")
 *   - Crystal Clear: Resolve = limit → +2 DEF / MDEF / Accuracy
 *   - Beaded Weapon: only with a full set (Core + Resolve = limit); empties both pools
 * State (flags.<module>.monkBeads, monk-store.js):
 *   { active, combatId, core, resolve, released, beaded: { weaponId, weaponName } | null, editable, pairPing, turnKey,
 *     load: [{ k: "imm"|"pierce"|"res", v, share }], recips: [actorUuid] | null, log: [] }
 */
export const STATUSES = Object.freeze(["dazed", "shaken", "slow", "weak", "enraged", "poisoned"]);
export const ELEMENTS = Object.freeze(["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"]);
export const KINDS = Object.freeze(["imm", "pierce", "res"]);
export const ST_LABEL = Object.freeze({ dazed: "Dazed", shaken: "Shaken", slow: "Slow", weak: "Weak", enraged: "Enraged", poisoned: "Poisoned" });
export const EL_LABEL = Object.freeze({ physical: "Physical", air: "Air", bolt: "Bolt", dark: "Dark", earth: "Earth", fire: "Fire", ice: "Ice", light: "Light", poison: "Poison" });
export const KIND_LABEL = Object.freeze({ imm: "Immunity", pierce: "Ignore Resistances", res: "Resistance" });
/** affinity_<n> AE keys by element (the sheet's affinity columns) */
export const AFF_KEY = Object.freeze({ physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 });
export const MP_PER_BEAD = 2;
export const BEADED_MP = 40;
export const TICK = 2;

const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };

/** Soul Bead limit: half the WLP die size, min 3, max 6 (d6 = 3, d8 = 4, d10 = 5, d12 = 6). */
export function limitFor(wlpDie) {
  const d = int(wlpDie, 6);
  return Math.max(3, Math.min(6, Math.floor(d / 2)));
}

/** Resonant Clarity recipients of one shared pick: actor uuids, no repeats, at most 3. */
export const normalizeTo = (to) => [...new Set((Array.isArray(to) ? to : []).map((u) => String(u ?? "")).filter(Boolean))].slice(0, 3);
/** A clean loadout: up to 3 picks, one per kind, valid values; share flags as booleans. */
export function normalizeLoad(load) {
  const out = [], seen = new Set();
  for (const p of Array.isArray(load) ? load : []) {
    const k = String(p?.k ?? ""), v = String(p?.v ?? "").toLowerCase();
    if (!KINDS.includes(k) || seen.has(k)) continue;
    if (k === "imm" ? !STATUSES.includes(v) : !ELEMENTS.includes(v)) continue;
    seen.add(k); out.push({ k, v, share: !!p.share, ...(p.share && Array.isArray(p.to) ? { to: normalizeTo(p.to) } : {}) });
    if (out.length >= 3) break;
  }
  return out;
}
export function normalizeRecips(r) {
  if (r == null) return null;
  const list = (Array.isArray(r) ? r : []).map(String).filter(Boolean);
  return [...new Set(list)].slice(0, 3);
}

export function blank(prev = {}) {
  return {
    active: false, combatId: null, core: 0, resolve: 0, released: false, beaded: null, editable: true, pairPing: 0, turnKey: null,
    load: normalizeLoad(prev.load), recips: normalizeRecips(prev.recips ?? null), log: Array.isArray(prev.log) ? prev.log.slice(-20) : [],
  };
}
/** Read any stored shape into a full, valid state. */
export function readState(raw) {
  const b = blank(raw || {});
  if (!raw) return b;
  const beaded = raw.beaded && typeof raw.beaded === "object" && raw.beaded.weaponId ? { weaponId: String(raw.beaded.weaponId), weaponName: String(raw.beaded.weaponName ?? "") } : null;
  return { ...b, active: !!raw.active, combatId: raw.combatId ?? null, core: Math.max(0, int(raw.core)), resolve: Math.max(0, int(raw.resolve)),
    released: !!raw.released, beaded, editable: raw.editable !== false, pairPing: int(raw.pairPing), turnKey: raw.turnKey ?? null };
}

export const total = (st) => (st?.core ?? 0) + (st?.resolve ?? 0);
export const pairs = (resolve) => Math.floor(Math.max(0, int(resolve)) / 2);

/** Battle start: a full set of Core beads, no Resolve, nothing released yet, no Clarity picks. */
export function freshBattle(st, limit, combatId = null) {
  return { ...readState(st), active: true, combatId, core: limit, resolve: 0, released: false, beaded: null, editable: true, turnKey: null, load: [] };
}
/** A pair gone → its benefit goes, newest first (the picks past the pairs left). */
export const dropUnpaired = (st) => ({ ...st, load: (st.load ?? []).slice(0, pairs(st.resolve)) });

/**
 * Release n beads. → { ok, state, core, resolve } (how many of each kind went) or { ok:false, error }.
 * pick = { core, resolve }: the exact beads the player clicked (spend panel, user 12-22: the player picks which beads go,
 * replacing mk-order). No pick → Core first (sims and auto paths only).
 * Marks the conflict as released (regen starts on the next turn).
 */
export function spend(st, n, pick = null) {
  const s = readState(st), want = Math.max(0, int(n));
  if (!want) return { ok: true, state: s, core: 0, resolve: 0 };
  if (want > total(s)) return { ok: false, error: `Only ${total(s)} Soul Bead${total(s) === 1 ? "" : "s"} left.` };
  let c = Math.min(s.core, want), r = want - c;
  if (pick && (pick.core != null || pick.resolve != null)) {
    const pc = Math.max(0, int(pick.core)), pr = Math.max(0, int(pick.resolve));
    if (pc + pr !== want) return { ok: false, error: `The beads you picked (${pc + pr}) do not match the ${want} to release.` };
    if (pc > s.core) return { ok: false, error: `Only ${s.core} Core bead${s.core === 1 ? "" : "s"} left.` };
    if (pr > s.resolve) return { ok: false, error: `Only ${s.resolve} Resolve bead${s.resolve === 1 ? "" : "s"} left.` };
    c = pc; r = pr;
  }
  return { ok: true, state: dropUnpaired({ ...s, core: s.core - c, resolve: s.resolve - r, released: true }), core: c, resolve: r };
}

/** Which kinds n beads would take: "ccr…" (for the take's kinds and the HUD preview). pick as in spend, else Core first. */
export function spendKinds(st, n, pick = null) {
  if (pick && (pick.core != null || pick.resolve != null)) return "c".repeat(Math.max(0, int(pick.core))) + "r".repeat(Math.max(0, int(pick.resolve)));
  const s = readState(st), c = Math.min(s.core, n);
  return "c".repeat(Math.max(0, c)) + "r".repeat(Math.max(0, Math.min(s.resolve, n - c)));
}

/** Start of the Monk's turn: +2 Resolve after the first release, total capped at the limit. → { state, gained, newPair } */
export function tick(st, limit) {
  const s = readState(st);
  if (!s.active || !s.released) return { state: s, gained: 0, newPair: false };
  const gained = Math.max(0, Math.min(TICK, int(limit) - total(s)));
  const resolve = s.resolve + gained;
  const newPair = pairs(resolve) > pairs(s.resolve);
  return { state: { ...s, resolve, pairPing: newPair ? s.pairPing + 1 : s.pairPing }, gained, newPair };
}

/** Clarity: how many benefits are lit (one per Resolve pair, up to SL). */
export const litCount = (resolve, sl) => (int(sl) > 0 ? Math.min(int(sl), pairs(resolve)) : 0);
/** The lit picks, oldest first. */
export const litPicks = (st, sl) => readState(st).load.slice(0, litCount(readState(st).resolve, sl));
/** Clarity: pairs waiting for a benefit (the pick menu opens while this is above 0). */
export const openSlots = (st, sl) => { const s = readState(st); return s.active ? Math.max(0, litCount(s.resolve, sl) - s.load.length) : 0; };
/** The kinds still free to pick (one of each, mk-same). */
export const freeKinds = (st) => { const used = new Set(readState(st).load.map((p) => p.k)); return KINDS.filter((k) => !used.has(k)); };
/** Pick a benefit for a waiting pair. → { ok, state, pick } | { ok:false, error } */
export function pickBenefit(st, sl, k, v) {
  const s = readState(st), val = String(v ?? "").toLowerCase();
  if (!s.active) return { ok: false, error: "no-beads" };
  if (!KINDS.includes(k) || (k === "imm" ? !STATUSES.includes(val) : !ELEMENTS.includes(val))) return { ok: false, error: "bad-pick" };
  if (openSlots(s, sl) < 1) return { ok: false, error: "no-pair" };
  if (s.load.some((p) => p.k === k)) return { ok: false, error: "same-kind" };
  const pick = { k, v: val, share: false };
  return { ok: true, state: { ...s, load: s.load.concat([pick]) }, pick };
}
/** Resonant Clarity: can the newest lit pick still be shared? */
export function shareOpen(st, clarSl, resSl) {
  const lit = litPicks(st, clarSl), last = lit[lit.length - 1];
  return int(resSl) > 0 && !!last && !last.share && lit.filter((p) => p.share).length < int(resSl);
}
/** Share the newest lit pick with the chosen allies (to = actor uuids, up to 3; absent = the auto list). → { ok, state } | { ok:false, error } */
export function shareNewest(st, clarSl, resSl, to) {
  const s = readState(st);
  if (!shareOpen(s, clarSl, resSl)) return { ok: false, error: "no-share" };
  const n = litPicks(s, clarSl).length - 1;
  return { ok: true, state: { ...s, load: s.load.map((p, i) => (i === n ? { ...p, share: true, ...(Array.isArray(to) ? { to: normalizeTo(to) } : {}) } : p)) } };
}
/** Resonant Clarity: the lit picks marked share, at most SL of them. */
export const sharedPicks = (st, clarSl, resSl) => (int(resSl) > 0 ? litPicks(st, clarSl).filter((p) => p.share).slice(0, int(resSl)) : []);
/** Crystal Clear: a full set of Resolve beads. */
export const crystalOn = (st, limit) => { const s = readState(st); return s.active && int(limit) > 0 && s.resolve >= int(limit); };
/** Beaded Weapon: a full set of beads (any kind). */
export const fullString = (st, limit) => { const s = readState(st); return s.active && int(limit) > 0 && total(s) >= int(limit); };

// ── per-bead numbers ─────────────────────────────────────────────────────
export const renewalPerBead = (level) => (int(level) >= 40 ? 15 : int(level) >= 20 ? 12 : 10);
export const shotPerBead = (sl) => Math.max(1, int(sl, 1)) * 4;
export const fortressPerBead = (sl) => Math.max(1, int(sl, 1)) * 2;
export const mpFor = (beads) => Math.max(0, int(beads)) * MP_PER_BEAD;

/** Beads in a split: [{ hp, mp } | { n }] → count */
export const beadsOf = (x) => (x ? Math.max(0, int(x.hp)) + Math.max(0, int(x.mp)) + Math.max(0, int(x.n)) : 0);
export const splitTotal = (split) => (Array.isArray(split) ? split.reduce((s, x) => s + beadsOf(x), 0) : 0);

/**
 * Check a bead split (Soul Renewal / Spirit Shot: { tokenUuid, hp, mp }; Spiritual Fortress: { tokenUuid, n }).
 * opts: { avail, mp (current MP), allowed: Set|array of tokenUuids, maxTargets (3 or Infinity), kind: "hpmp"|"n" }
 * → { ok, error?, split (cleaned, only targets with beads), beads, mp }
 */
export function checkSplit(split, { avail = 0, mp = Infinity, allowed = null, maxTargets = 3, kind = "hpmp" } = {}) {
  const ok = allowed ? new Set(allowed) : null;
  const clean = [], seen = new Set();
  for (const x of Array.isArray(split) ? split : []) {
    const u = String(x?.tokenUuid ?? "");
    if (!u || seen.has(u) || (ok && !ok.has(u))) continue;
    const row = kind === "n" ? { tokenUuid: u, n: Math.max(0, int(x.n)) } : { tokenUuid: u, hp: Math.max(0, int(x.hp)), mp: Math.max(0, int(x.mp)) };
    if (!beadsOf(row)) continue;
    seen.add(u); clean.push(row);
  }
  const beads = splitTotal(clean);
  if (!beads) return { ok: false, error: "Place at least 1 bead." };
  if (clean.length > maxTargets) return { ok: false, error: `At most ${maxTargets} creatures.` };
  if (beads > avail) return { ok: false, error: `You only have ${avail} Soul Bead${avail === 1 ? "" : "s"}.` };
  if (mpFor(beads) > mp) return { ok: false, error: `Not enough MP (${mpFor(beads)} needed).` };
  return { ok: true, split: clean, beads, mp: mpFor(beads) };
}

/**
 * Spirit Shot, per target: which bead groups land. One roll (total, crit, fumble) vs DEF for HP beads and vs MDEF for MP beads.
 * → { hpHit, mpHit }. A critical success always hits; a fumble always misses.
 */
export function shotHits({ total = 0, isCrit = false, isFumble = false, def = 0, mdef = 0 } = {}) {
  if (isFumble) return { hpHit: false, mpHit: false };
  if (isCrit) return { hpHit: true, mpHit: true };
  return { hpHit: int(total) >= int(def), mpHit: int(total) >= int(mdef) };
}

/** The line a benefit reads (HUD, AE descriptions). */
export function benefitLine(p) {
  if (!p) return "";
  if (p.k === "imm") return `Immune to ${ST_LABEL[p.v] ?? p.v}`;
  if (p.k === "pierce") return `${EL_LABEL[p.v] ?? p.v} attacks and spells ignore Resistances`;
  return `Resistance to ${EL_LABEL[p.v] ?? p.v}`;
}
/** AE name for a benefit (guideline D3: "Skill (Option)"). */
export const benefitAeName = (p) => `Clarity (${p.k === "imm" ? `${ST_LABEL[p.v]} Immunity` : p.k === "pierce" ? `${EL_LABEL[p.v]} Pierce` : `${EL_LABEL[p.v]} Resistance`})`;
/** AE changes for a benefit. */
export function benefitChanges(p) {
  if (p.k === "imm") return [{ key: `condition_${p.v}`, mode: 5, priority: 20, value: 'aeAffinityFloor("IM")' }];
  if (p.k === "res") return [{ key: `affinity_${AFF_KEY[p.v]}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }];
  // read off the AE itself (damage-ruleset aeOutgoingActionKeywords); "@<element>" scopes it to hits of that type
  return [{ key: "outgoing_action_keywords", mode: 0, priority: 20, value: `ignore_resistance@${p.v}` }];
}
export const benefitKey = (p) => `${p.k}:${p.v}`;
