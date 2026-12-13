// ═════════ Reaper · GAME ONLY: the approved moves (moves.js, mockup v4, all 14 approved 2026-12-14) as the game plays them.
// One module-borne script (scripts/reaper/reaper-anims.js, built by build/reaper-anims.js); the play's variant picks the move
// (byVariant). The page's options that stand in for the game's state are read from the board here:
//   gallow    Execute flare = the target is in Crisis (HP at or below half its max)
//   scythe    the countdown take = the target already has the Doomed status
//   harvest / shadow   the kill beats = the planned damage (BD outcomes) reaches the target's current HP
//   keeper    "keeper_start" = the conflict-start Lost Soul (1, no MP), "keeper" = the action (Keeper's SL, up to 3)
//   requiem   every target is a fallen ally rising (the page's two stand-ins → all of them)
//   corpse    the target at 0 HP = the fallen creature (the burst sits there), the others = every enemy it hits
// Approved sliders = the move defaults. The page-only pieces (the KO fade, the HP bar, the Lost Soul stand-in sprite, the
// red screen edge) are the game's own: the defeated fade, the HUD, the summoned token, scripts/reaper/reaper-edge.js.
const RG_TOK = (t) => { const i = TARGETS.indexOf(t); return i >= 0 ? ME_TARGET_TOKS[i] : null; };
const RG_ACTOR = (t) => { const tok = RG_TOK(t); return (tok && tok.actor) || null; };
const RG_HP = (t) => { const a = RG_ACTOR(t), h = a && a.system && a.system.props; if (!h) return null; const cur = Number(h.current_hp), max = Number(h.max_hp); return { cur: Number.isFinite(cur) ? cur : null, max: Number.isFinite(max) ? max : null }; };
const rgCrisis = (t) => { const h = RG_HP(t); return !!(h && h.cur != null && h.max && h.cur <= Math.floor(h.max / 2)); };
const rgDoomed = (t) => { const a = RG_ACTOR(t); return !!(a && a.effects && a.effects.some((e) => !e.disabled && /^doomed$/i.test(String(e.name || "").trim()))); };
const rgKill = (t) => { const r = moveResult(t), h = RG_HP(t); return !!(r && r.hit && r.amount != null && h && h.cur != null && r.amount >= h.cur); };
// the HP bar replica is the mockup's (sonic-katar part-hud); the game's own HUD shows the real one
function npcBar() {}
const bbStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
const rgSet = (o) => ({ name: "the board", run: async (C) => { Object.assign(C.cfg, o(C) || {}); } });
// a move that needs its target: nothing to draw without one
const rgDef = (key, base, pre) => { const S = SK[base]; def(key, { ...S, name: S.name + " (game)", beats: TARGETS.length ? [...(pre ? [pre] : []), ...S.beats] : [] }); };
// Keeper of the Dead's own SL on the caster's sheet (its action raises that many Lost Souls, up to 3)
const rgKeeperSL = () => { const a = ME_CASTER_TOK && ME_CASTER_TOK.actor, it = a && a.items && a.items.find((i) => /^keeper of the dead$/i.test(String(i.name || "").trim()));
  const n = Number(it && it.system && it.system.props && it.system.props.level); return Math.max(1, Math.min(3, Number.isFinite(n) && n > 0 ? n : 1)); };

rgDef("rg_gallow", "gallow", rgSet(() => ({ crisis: rgCrisis(moveTarget(0)) ? 1 : 0 })));
rgDef("rg_cleaver", "cleaver");
rgDef("rg_scythe", "scythe", rgSet(() => ({ doomed: rgDoomed(moveTarget(0)) ? 1 : 0 })));
rgDef("rg_harvest", "harvest", rgSet(() => ({ ko: rgKill(moveTarget(0)) ? 1 : 0 })));
rgDef("rg_strike", "strike");
rgDef("rg_rip", "rip");
rgDef("rg_shadow", "shadow", rgSet(() => ({ ko: rgKill(moveTarget(0)) ? 1 : 0 })));
// Corpse Explosion: the fallen body = the target at 0 HP (else target 0), every other target takes the burst (the page took foeList's first four)
{ const S = SK.corpse;
  def("rg_corpse", { ...S, name: S.name + " (game)", beats: TARGETS.length ? [{ ...S.beats[0], run: async (C) => { const a = WA(); C.body = TARGETS.find((t) => { const h = RG_HP(t); return h && h.cur != null && h.cur <= 0; }) || TARGETS[0]; C.L = TARGETS.filter((t) => t !== C.body); C.pt = { x: OX(C.body), y: OY(C.body) };
    sfx("absorb1", .3); await fly(rpChest(a), { x: C.pt.x, y: C.pt.y - 40 }, { ms: 420, ease: EASE.quad, arc: 80, draw: soulDot(1) }); } }, S.beats[1], S.beats[2]] : [] }); }
// the Reaper alone: no target needed
def("rg_convert", { ...SK.convert, name: "Soul Conversion (game)" });
def("rg_crossreap", { ...SK.crossreap, name: "Cross Reaping (game)" });
def("rg_beyond", { ...SK.beyond, name: "Beyond Death (game)" });
// Keeper: the circles open beside the enemy line; the Lost Souls themselves are the summoned tokens (the page's sprite is a stand-in)
{ const S = SK.keeper;
  const kp = (when) => ({ ...S, name: S.name + " (game)", beats: [rgSet(() => ({ when, n: when ? rgKeeperSL() : 1 })), ...(TARGETS.length ? S.beats : [S.beats[0], S.beats[2]])] });
  def("rg_keeper", kp(1)); def("rg_keeper_start", kp(0)); }
// a Soul collected: the fallen creature is target 0; Soul Eater's MP is the game's own number
rgDef("rg_soulgain", "soulgain", rgSet(() => ({ eater: 0 })));
// Twilight Requiem: every target rises (the page has two stand-ins)
{ const S = SK.requiem, b = S.beats;
  def("rg_requiem", { ...S, name: S.name + " (game)", beats: [b[0], b[1], { ...b[2], run: async (C) => { const a = WA(); let first = true;
    for (const t of TARGETS) { sfx("darkness1", .35); const col = bbFx("dark_column", feet(t), t, 1.1); await fly(rpChest(a), center(t), { ms: 360, ease: EASE.quad, arc: 90, draw: soulDot(1) });
      if (first) { markGate(); first = false; } sfx("saint1", .3); sfx("poison", .25); fadeActor(t, 1, 420).catch(() => {}); liftTo(t, 18 * t.s, 160).then(() => liftTo(t, 0, 220)).catch(() => {});
      flashActor(t, "#8fe07a", 520).catch(() => {}); statusBeat(t); rpStop(col, 700, 400); await wait(tv(C, "gap")); }
    if (first) markGate(); await wait(700); fdim(0, 700).catch(() => {}); await wait(500); } }] }); }
