// ═════════ Ace of Cards (bonus class) · GAME ONLY: the approved moves (head.js + ace.js = the mockup's anim files byte for
// byte, plan page 0e108db6 anims.html r1-r10, all 13 approved) as the game plays them. One module-borne script
// (scripts/ace/ace-anims.js, built by build/ace-anims.js); scripts/ace/ace-anim.js turns a plan into the variant (JSON):
//   m       the take: ac_draw | ac_pair | ac_trouble | ac_triple | ac_bflush | ac_mflush | ac_full | ac_jackpot | ac_monarch |
//           ac_trap | ac_vg_set | ac_vg_block | ac_don, or a game split below (ac_don_coin, ac_don_hit)
//   cards   the real cards, deck ids in play order ("H5", "J1"; ace-anim.js orders them the way each take lays them out)
//   elem    the damage type: air | earth | fire | ice | light | dark (pair / trouble / bflush / mflush / monarch / vg_block)
//   mode    ac_full: "inflict" (odd high) | "cleanse" (even high);  st: the two picked statuses (dazed / shaken / slow / weak)
//   sprung  ac_trap: true = joker or the armed suit;  crit: ac_don true = critical (×2);  blocks: ac_vg_block false = no match
//   any page tune by its key, a number (deal, stag, gap, hold, slap, fly, …)
// The semantic keys never reuse the page's own switch keys (n, el, par, suit, res): this file turns them into those.
// Targets: the play's own (TARGETS): the foes a damage / trap / coin take reaches, the allies a heal / cleanse take reaches
// (never the caster: the takes add the Ace themselves).
// Game-only changes (all listed in the port report):
//   - the opener deals the REAL cards instead of the page's sample hand (acOpen wrapper, same motion)
//   - Full Status lands the two PICKED statuses (nfStatus wrapper) instead of the page's Dazed + Slow
//   - Trap Card / Card Vanguard show the real card face; Card Vanguard's shatter takes the blocked type's colour
//   - Magic Pair in Air or Earth: the page only had Fire / Ice; the same Wrap beat with that type's colour and hit sound
//   - Card Vanguard with no match: the book's "a non-matching reveal plays only the flip" (flip, then the card fades out)
//   - Double or Nothing split in two for the game's order: ac_don_coin (before the roll) + ac_don_hit (on the hit)
// The page's stand-in beats ("Stand-in · …") never play here (nfSI already drops them; acStrip is the belt and braces).
const AC_GV = NF_GV || {};
const AC_TAKE = String(AC_GV.m || "");
const AC_EL_OK = ["air", "earth", "fire", "ice", "light", "dark"];
const AC_ELEM = AC_EL_OK.includes(String(AC_GV.elem || "").toLowerCase()) ? String(AC_GV.elem).toLowerCase() : null;
const acGameFace = (id) => { const s = String(id || ""); if (/^J/.test(s)) return "J"; const m = /^([DCHS])([1-7])$/.exec(s); return m ? m[2] + m[1] : null; };
const AC_CARDS = Array.isArray(AC_GV.cards) ? AC_GV.cards.map(acGameFace).filter(Boolean) : null;
// the page's switches, from the semantic plan (nfG reads NF_GV first)
if (NF_GV) {
  const put = (k, v) => { if (v != null && NF_GV[k] == null) NF_GV[k] = v; };
  if (AC_TAKE === "ac_draw" && AC_CARDS) put("n", Math.max(0, Math.min(3, AC_CARDS.length - 2)));
  if (AC_TAKE === "ac_pair" && AC_ELEM) put("el", AC_ELEM === "ice" ? 1 : 0);
  if (AC_TAKE === "ac_trouble" && AC_ELEM) put("el", ["fire", "air", "ice", "earth", "light", "dark"].indexOf(AC_ELEM));
  if (AC_TAKE === "ac_bflush" && AC_ELEM) put("par", AC_ELEM === "dark" ? 1 : 0);
  if (AC_TAKE === "ac_mflush" && AC_ELEM) put("suit", Math.max(0, ["fire", "ice", "air", "earth"].indexOf(AC_ELEM)));
  if (AC_TAKE === "ac_full" && AC_GV.mode) put("par", AC_GV.mode === "cleanse" ? 1 : 0);
  if (AC_TAKE === "ac_monarch" && AC_ELEM) put("par", AC_ELEM === "light" ? 1 : 0);
  if (AC_TAKE === "ac_trap" && AC_GV.sprung != null) put("res", AC_GV.sprung ? 0 : 1);
  if (/^ac_don/.test(AC_TAKE) && AC_GV.crit != null) put("res", AC_GV.crit ? 0 : 1);
}
// the real cards: the opener deals them instead of the page's sample hand (same count; the draw takes any 1-5)
const AC_OPEN0 = acOpen;
acOpen = (C, faces, o) => AC_OPEN0(C, AC_CARDS && AC_CARDS.length && (AC_TAKE === "ac_draw" || AC_CARDS.length === faces.length) ? AC_CARDS : faces, o);
// Full Status: the two picked statuses land where the page showed Dazed + Slow
const AC_ST = Array.isArray(AC_GV.st) ? AC_GV.st.map((s) => String(s).toLowerCase()).filter(Boolean) : null;
if (AC_ST && AC_TAKE === "ac_full") { const AC_NS0 = nfStatus; nfStatus = (t, st) => AC_NS0(t, st === "dazed" ? (AC_ST[0] || st) : st === "slow" ? (AC_ST[1] || st) : st); }
// Card Vanguard: the shatter takes the blocked type's colour (the page's take was a Fire hit); one play = one fresh script
if (AC_TAKE === "ac_vg_block" && AC_ELEM && NF_EL[AC_ELEM]) NF_EL.fire = NF_EL[AC_ELEM];

const acBoardCfg = () => ({ name: "the board", run: async (C) => { for (const [k, v] of Object.entries(AC_GV)) if (typeof v === "number" && Number.isFinite(v)) C.cfg[k] = v; } });
const acStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const acRealFace = () => ({ name: "the real card", run: async (C) => { if (C.k && AC_CARDS && AC_CARDS[0]) C.k.face = acFace(AC_CARDS[0]); } });
// Magic Pair in a type the page had no switch for (Air / Earth): the page's Wrap beat, that type's colour and hit sound
const acPairWrap = { name: "Wrap", gate: true, note: "the cards slap together over the hand; the weapon takes the colour", run: async (C) => { const a = ACE(), hd = nfHand(a), el = AC_ELEM, rgb = acRgb(el);
  await Promise.all(C.ks.map((k) => acTo(k, { x: hd.x, y: hd.y - 10, r: 0 }, tv(C, "slap"), EASE.inCubic)));
  markGate(); sfx(NF_SFX[el] || "Fire1", .35); sfx("passive_card", .3, .8); C.ks.forEach((k) => { k.a = 0; });
  bloom(hd, 40 * a.s, rgb, 360); sparks(hd, 12, rgb, 1); flashActor(a, `rgb(${rgb})`, 320).catch(() => {});
  addP("hit", { x: hd.x, y: hd.y, life: 1300, draw: (c, p, u) => glow(c, p.x, p.y, 26 * a.s, rgb, .7 * (1 - u)) }); acDone(C); await wait(tv(C, "hold")); } };
// Card Vanguard, no match: only the flip (the hit then lands as usual), the card fades to the discard pile
const acVgFlipOnly = { name: "Flip (no match)", gate: true, note: "it flips; no match, so it fades and the hit lands", run: async (C) => { const k = C.k; C.vgOn = false;
  sfx("passive_card", .35); await acTo(k, { f: 1 }, tv(C, "flip"), EASE.sine); markGate(); sfx("Book1", .3); await acTo(k, { a: 0, s: k.s * .8 }, 300); acDone(C); } };

// The game runs every beat in a silent dry pass first and draws afterwards (runtime.js), so the card board (acBoard: one
// particle that reads C.cards / C.cdone every frame) saw only the END state: every card already faded (a = 0) and the board
// already done, so no card was ever drawn (user 12-16: "the used cards over the caster's head never show"). acRec records C
// and every plain object / array reached from it like the runtime records an actor: a write outside a tween becomes a timed
// step (replayed at its virtual ms), tweens replay themselves, and when playback starts each object goes back to its state
// when acRec first saw it (a card: the moment it is put on the board), keys written later to their value before that first
// write (an ME_PROPS entry that is never drawn: t0 = Infinity); a key first set to an object keeps it. ace.js is untouched
// (the Hexer fix, hexer-game.js hxRec).
const AC_REC = new WeakMap();
const acPlain = (v) => v && typeof v === "object" && !ME_RAW.has(v) && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
const acRec = (o) => { if (NF_PAGE || !acPlain(o)) return o; const had = AC_REC.get(o); if (had) return had;
  const init = {}, seen = new Set();
  if (PHASE === "dry") { for (const [k, v] of Object.entries(o)) if (typeof v !== "function" && (v === null || typeof v !== "object")) { init[k] = v; seen.add(k); }
    if (Array.isArray(o)) { init.length = o.length; seen.add("length"); }
    ME_PROPS.push({ t0: Infinity, raw: o, init }); }
  const p = new Proxy(o, {
    get(r, k) { const v = r[k]; return typeof k === "string" && acPlain(v) ? acRec(v) : v; },
    set(r, k, v) { if (acPlain(v)) v = acRec(v);
      // a key that holds an object (C.cards, C.ks, C.seal) keeps it: only plain values rewind (a late setTimeout reads C.seal)
      if (PHASE === "dry") { if (!seen.has(k)) { seen.add(k); if (!(v && typeof v === "object")) init[k] = r[k]; } if (REC_ON && !IN_TW) STEPS.push({ at: VT, o: r, k, v }); }
      r[k] = v; return true; } });
  AC_REC.set(o, p); AC_REC.set(p, p); return p; };
const acT = (key, edit) => { const S = SK[key]; if (!S) return null; let beats = acStrip(S.beats); if (edit) beats = edit(beats);
  return { ...S, name: S.name + " (game)", beats: [acBoardCfg(), ...beats].map((b) => ({ ...b, run: (C) => b.run(acRec(C)) })) }; };
const acAfter = (beats, name, add) => { const i = beats.findIndex((b) => b.name === name); return i < 0 ? beats : [...beats.slice(0, i + 1), add, ...beats.slice(i + 1)]; };
const AC_TAKES = {
  ac_pair: () => acT("ac_pair", AC_ELEM && !["fire", "ice"].includes(AC_ELEM) ? (b) => b.map((x) => (x.name === "Wrap" ? acPairWrap : x)) : null),
  ac_trap: () => acT("ac_trap", (b) => acAfter(b, "Snap up", acRealFace())),
  ac_vg_block: () => acT("ac_vg_block", (b) => { b = acAfter(b, "Vanguard", acRealFace()); return AC_GV.blocks === false ? b.filter((x) => x.name === "the board" || x.name === "Vanguard" || x.name === "the real card").concat([acVgFlipOnly]) : b; }),
  ac_don_coin: () => { const S = acT("ac_don"); return S && { ...S, name: "Double or Nothing · the coin (game)", beats: S.beats.filter((b) => b.name !== "Result") }; },
  ac_don_hit: () => { const S = acT("ac_don"); return S && { ...S, name: "Double or Nothing · the result (game)", beats: S.beats.filter((b) => b.name !== "Coin") }; },
  none: () => ({ name: "nothing (game)", beats: [] }),
};
const AC_KEYS = ["ac_draw", "ac_pair", "ac_trouble", "ac_triple", "ac_bflush", "ac_mflush", "ac_full", "ac_jackpot", "ac_monarch", "ac_trap", "ac_vg_set", "ac_vg_block", "ac_don", "ac_don_coin", "ac_don_hit"];
// the takes that need a creature on the board (the foes a set hits, the foe that acted, the foe the coin's hit lands on)
const AC_NEEDS = new Set(["ac_trouble", "ac_bflush", "ac_mflush", "ac_monarch", "ac_trap", "ac_don", "ac_don_hit"]);
def("ac_play", (() => {
  const k = AC_TAKE;
  if (!AC_KEYS.includes(k)) return AC_TAKES.none();
  if ((AC_NEEDS.has(k) || (k === "ac_full" && AC_GV.mode !== "cleanse")) && !TARGETS.length) return AC_TAKES.none();
  return (AC_TAKES[k] || (() => acT(k)))() || AC_TAKES.none();
})());
