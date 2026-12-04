// Deva UI fixes (2026-12-04): quiet Missile Fist turns (no lineup icon / spotlight / turn banner / action card,
// name banner only for Detonate), Strike/Magic stack icons, Celestial Discipline witnessed into the Bestiary.
//   cd Data/tools/fvtt-playwright
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile full --snapshot snap-dui
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-dui --port 30197 --code feat/deva-ui-1204 --time-warp 8 --eval <this> --dump <out>
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [], spot: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);

const DEVA = "amxILxU7mqQ0jKhZ", DISC = "DvDisciplineP001";
const deva = game.actors.get(DEVA);
const hina = game.actors.getName("Hina"), bl = game.actors.getName("Blanche"), ke = game.actors.getName("Keren");

// ── item 4: stack icons ──
{
  const ae = (id) => deva.items.get(DISC)?.effects?.get(id)?.img ?? null;
  const s = ae("DvAeStrikeStack1"), m = ae("DvAeMagicStack01");
  ok("Strike Stack icon = Holy", /Buff%20Icon\/Holy\.png$/.test(s ?? ""), s);
  ok("Magic Stack icon = Dark", /Buff%20Icon\/Dark\.png$/.test(m ?? ""), m);
}

// ── items 2 + 5: one fight ──
globalThis.__FU_ENCYCLOPEDIA_RECORD_IN_TESTS__ = true;   // the sim gate off, so the real witness path writes
const cacheMod = await import(`/modules/${NS}/scripts/battle-director/turn-actions-cache.js`);
const isFist = (c) => /Missile Fist/i.test(c?.name ?? "");
const hk = Hooks.on("fu-director-turnactions", (dc) => {
  setTimeout(() => {
    try {
      const cur = (dc?.combatants ?? []).find((c) => c.id === dc?.currentCombatantId);
      const list = cacheMod.getTurnActionsCache() ?? [];
      out.spot.push({ cur: cur?.name ?? null, curFist: isFist(cur),
        spot: list.find((c) => c.spot)?.name ?? null,
        fists: list.filter(isFist).map((c) => ({ q: c.quiet, s: c.spot, n: c.turnsRemaining })) });
    } catch (e) { out.errors.push(`spot ${e}`); }
  }, 30);
});
const all = [];
globalThis.__bdLog = [];
const drain = setInterval(() => { const b = globalThis.__bdLog; if (b?.length) { all.push(...b.map((l) => l.slice(0, 260))); globalThis.__bdLog = []; } }, 40);
// 99-HP fists (dossier probe): the 1-damage cap means the party cannot break them, so they live to Hover + Detonate.
await game.actors.get("MsFistSummon0001").update({ "system.props.max_hp": 99, "system.props.current_hp": 99 });
const t0 = Date.now();
try {
  await Promise.race([wait(4 * 3600000).then(() => { throw new Error("sim timeout"); }),
    FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: deva.uuid, quantity: 1 }], party: [hina, bl, ke].map((a) => a.uuid), maxRounds: 4,
      reactions: "apply", guests: false, startingZp: 0, pace: "fast" })]);
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 500)); }
clearInterval(drain); if (globalThis.__bdLog?.length) all.push(...globalThis.__bdLog);
Hooks.off("fu-director-turnactions", hk);
out.ms = Date.now() - t0;
out.lines = all.filter((l) => /field object|quiet turn|Missile Fist|Detonate|Hover|action card spawned|Encyclopedia|Celestial|TURN_START/i.test(l)).slice(0, 400);
out.tail = all.slice(-30);

const quietCue = all.filter((l) => /turn cue: Missile Fist.*quiet turn/.test(l)).length;
const noCard = all.filter((l) => /field object Missile Fist.*no action card/.test(l)).length;
const silentHover = all.filter((l) => /field object Missile Fist.*"Hover" does nothing visible/.test(l)).length;
const fistCardSpawn = all.filter((l, i) => /action card spawned (Hover|Detonate)/.test(l)).length;
out.counts = { quietCue, noCard, silentHover, fistCardSpawn, fistTurnStarts: all.filter((l) => /TURN_START — Missile Fist/.test(l)).length,
  detonates: all.filter((l) => /Detonate/.test(l)).length };
ok("fists took turns", out.counts.fistTurnStarts >= 1, out.counts);
ok("every fist turn skipped the turn cue", quietCue === out.counts.fistTurnStarts, out.counts);
ok("fist actions posted no action card", noCard >= 1 && fistCardSpawn === 0, out.counts);
// A fist usually Detonates on its first turn (fuse 2), so Hover may not come up: then check the gate input instead.
const hoverTurns = all.filter((l) => /Missile Fist → Skill "Hover"/.test(l) && /autopilot/.test(l)).length;
const hoverRef = String(game.actors.get("MsFistSummon0001").items.get("MsFistHover00001")?.system.props.on_activate_effect_ref ?? "");
const boomRef = String(game.actors.get("MsFistSummon0001").items.get("MsFistDetonate01")?.system.props.on_activate_effect_ref ?? "");
out.hover = { hoverTurns, silentHover, hoverRef, boomRef };
ok("Hover is silent (no name banner), Detonate keeps it", (hoverTurns ? silentHover === hoverTurns : hoverRef.trim() === "") && boomRef.trim() !== "", out.hover);
const fistSpots = out.spot.filter((s) => s.curFist);
ok("no fist ever in the lineup or the spotlight", out.spot.length > 0 && out.spot.every((s) => s.fists.every((f) => f.q === true && !f.s)), out.spot.slice(0, 12));
// The bar clears the spotlight between turns, so during a fist turn it is the empty placeholder (or a creature): never the fist.
ok("during a fist turn the spotlight never shows the fist", fistSpots.length > 0 && fistSpots.every((s) => !s.spot || !/Missile Fist/.test(s.spot)), fistSpots.slice(0, 8));

// item 5: the page exists and Celestial Discipline is witnessed
const enc = FUCompanion.api.encyclopedia;
const page = enc?.getPageForActor?.(deva.uuid) ?? null;
const witnessed = foundry.utils.getProperty(page ?? {}, `flags.${NS}`) ? Object.values(page.flags[NS]).map((v) => v?.witnessedActions).find(Array.isArray) : null;
out.page = { name: page?.name ?? null, witnessed };
ok("Deva has a Bestiary page after a normal start", !!page, out.page);
ok("Celestial Discipline witnessed (readable on the Study card)", Array.isArray(witnessed) && witnessed.includes(DISC), out.page);
out.discFired = all.filter((l) => /Celestial Discipline/.test(l)).slice(0, 10);
return out;
