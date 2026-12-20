// Aenigma of Adaptation (Zarg's bow takes a keyword when HE is hit by an attack with keywords) vs a Pierce half-hit.
// Rending Fangs = "pierce, chain 2 pick": two strikes, each with its own Accuracy Check; strike 1 goes to the first target
// (Blanche or Hina), strike 2 to Zarg. A strike that MISSES Zarg still deals half damage under Pierce, but it is not a hit
// (chain-plan.js chainHitsView: hit = hitsLanded > 0, pierceMiss = landed > 0 && hitsLanded === 0), so the passive is not asked.
// Rule text (world item 9q3AhAOv7sHJ8sib, Pierce): "a miss still deals half damage".
// Strike 2 is pinned: __FU_CHAIN_FORCED_DICE__ = [{ rA: 6, rB: 5 }] lands on Zarg (DEF 14); [{ rA: 1, rB: 2 }] misses him.
// Four cases (strike 1 on Blanche | Hina) x (strike 2 lands | misses under Pierce). Expected: bow gains the keyword only when it lands.
// The preconditions read ar.chainPlan.perTarget for ZARG's token (NOT the card rows ar.perTargetResults, which carry strike 1's roll).
// Needs: soul-gifts-lib.js (tracked), the world's Rending Fangs on the "Nox Hound" actor, world item GrAuAenigmaPsv00, snapshot snap-gifts.
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC); const { NS } = G;
const src = game.actors.find((a) => a.items.some((i) => i.name === "Rending Fangs"))?.items.find((i) => i.name === "Rending Fangs");
SC.pre("boot: the world has a Rending Fangs item (Nox Hound)", !!src, src?.parent?.name ?? "none");
const aen = game.items.get("GrAuAenigmaPsv00");
SC.pre("boot: world item GrAuAenigmaPsv00 (Aenigma of Adaptation) exists", !!aen, aen?.name ?? "none");
if (!src || !aen) { delete globalThis.__FU_CHAIN_FORCED_DICE__; return await G.finish(); }
const fangs = src.toObject(); delete fangs._id; fangs.system.container = null; if (fangs.system.uniqueId) fangs.system.uniqueId = foundry.utils.randomID();
await game.actors.getName("Dire Orc").createEmbeddedDocuments("Item", [fangs]);
for (const n of ["Hina", "Blanche"]) for (const i of game.actors.getName(n).items.filter((x) => x.name === "Protect")) await i.delete();
const zarg = game.actors.get(G.ID.zarg.self), bow = () => zarg.items.getName("+7 Zarg's Bow");
const p = aen.toObject(); delete p._id; p.system.container = bow().id; if (p.system.uniqueId) p.system.uniqueId = foundry.utils.randomID();
await zarg.createEmbeddedDocuments("Item", [p]); await SC.realSleep(300);
const LAND = [{ rA: 6, rB: 5 }], MISS = [{ rA: 1, rB: 2 }];
const CASES = [ // round: A runs first, in rounds 1-3 the Zarg shots follow it (nothing else clears the keyword); B..D in rounds 4-6
  { id: "blanche-land", first: "Blanche", dice: LAND, round: 1, lands: true, shots: true },
  { id: "blanche-pierce", first: "Blanche", dice: MISS, round: 4, lands: false },
  { id: "hina-land", first: "Hina", dice: LAND, round: 5, lands: true },
  { id: "hina-pierce", first: "Hina", dice: MISS, round: 6, lands: false } ];
const log = [], res = {}, hpOf = (n) => G.num(G.prop(n, "current_hp"));
SC.on("updateItem", (i, ch) => { const f = foundry.utils.getProperty(ch, `flags.${NS}`); if (f && Object.keys(f).some((k) => /adaptedKeyword/.test(k))) log.push({ t: "w", set: !!f.adaptedKeyword && typeof f.adaptedKeyword === "object", round: SC.dc({ required: false })?.round ?? null }); });
SC.on("fu-director-state", ({ state }) => {
  if (state === "ROUND_START") SC.setHp("Dire Orc", G.num(G.prop("Dire Orc", "max_hp"))).catch(() => {});   // Zarg's free shots must not kill the Orc before rounds 5-6
  const ar = SC.director()?.ctx?.actionResult; if (state !== "RESOLVE" || !ar || (SC.dc({ required: false })?.round ?? 0) < 1) return;
  const nm = ar.skillName ?? ar.weapon?.name ?? null;
  if (nm === "Rending Fangs") { const rows = Object.values(ar.chainPlan?.perTarget ?? {}); const z = rows.find((t) => /Zarg/.test(t.name ?? "")); log.push({ t: "fangs", round: SC.dc().round, zarg: z ? { hitsLanded: z.hitsLanded, landed: z.landed, damage: z.damage } : null, targets: rows.map((t) => t.name) }); }
  else if (/Bow/.test(nm ?? "")) log.push({ t: "shot", kw: ar.weapon?.actionKeywords ?? null, round: SC.dc().round });
});
for (const c of CASES) G.step({ label: c.id, caster: "Dire Orc", item: "Rending Fangs", targets: ["Zarg", c.first], force: { hit: true }, when: (ctx) => ctx.round === c.round,
  setup: async () => { globalThis.__FU_CHAIN_FORCED_DICE__ = c.dice; await bow().unsetFlag(NS, "adaptedKeyword"); await SC.realSleep(100);
    for (const n of ["Hina", "Blanche", "Zarg"]) await SC.setHp(n, G.num(G.prop(n, "max_hp"))); res[c.id] = { mark: log.length, hp0: hpOf("Zarg") }; },
  after: () => { res[c.id].end = log.length; res[c.id].hp1 = hpOf("Zarg"); } });
for (const l of ["shot 1", "shot 2", "shot 3"]) G.attackStep({ label: l, caster: "Zarg", mode: "main", targets: ["Dire Orc"], dice: { hit: true }, prep: async () => { await SC.setHp("Dire Orc", G.num(G.prop("Dire Orc", "max_hp"))); } });
await G.battle({ enemies: ["Dire Orc", "Training Dummy"], party: ["Hina", "Blanche", "Zarg"], idle: ["Hina", "Blanche"], maxRounds: 7, timeout: 420000 });
delete globalThis.__FU_CHAIN_FORCED_DICE__;
SC.note("log", log); SC.note("res", res);
for (const c of CASES) await SC.section(`${c.id}: strike 1 on ${c.first}, strike 2 on Zarg ${c.lands ? "lands" : "misses (Pierce half-hit)"}`, async () => {
  const r = res[c.id], seg = r ? log.slice(r.mark, r.end ?? log.length) : [], f = seg.find((x) => x.t === "fangs"), z = f?.zarg;
  SC.pre("Rending Fangs ran and its chain plan has Zarg's token", !!z, f ?? "no Fangs result in the window");
  if (!z) return;
  if (c.lands) SC.pre("precondition: Zarg's hitsLanded is 1 (strike 2 landed)", z.hitsLanded === 1, z);
  else { SC.pre("precondition: Zarg landed > 0 with hitsLanded 0 (Pierce half-hit, not a hit)", z.landed > 0 && z.hitsLanded === 0, z); SC.pre("precondition: Zarg really lost HP", r.hp1 < r.hp0, { hp0: r.hp0, hp1: r.hp1 }); }
  const gained = seg.some((x) => x.t === "w" && x.set);
  SC.expect(c.lands ? "the bow gains the adapted keyword" : "the bow gains nothing", gained, "eq", c.lands, { evidence: { seg, z } });
  if (c.shots) { const w = log.findIndex((x, i) => i >= r.mark && x.t === "w" && x.set), shots = w < 0 ? [] : log.slice(w + 1).filter((x) => x.t === "shot").map((x) => x.kw);
    SC.expect("the next bow shot carries the keyword and the one after does not", [shots.length > 1, /pierce|chain/.test(shots[0] ?? ""), shots.length > 1 && !/pierce|chain/.test(shots[1] ?? "")], "eq", [true, true, true], { evidence: { shots } }); }
});
return await G.finish();
