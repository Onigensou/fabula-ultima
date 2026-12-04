// Step F-c item 6: does Requiem of Soul's FIRST cast list Nidhogg among its targets, and why?
// Lead: Hina's "Magic Mirror (Passive)" (creature_targeted_by_action, self, ACTION_IS_SPELL == 1 -> redirect_target to the
// caster + consume_item) reflects the first spell aimed at her. Requiem is a spell. Arms:
//   default:                    world as on disk (Hina keeps the Mirror)
//   globalThis.__NO_MIRROR = 1: Hina's "Magic Mirror (Passive)" item deleted before the battle (CONTROL)
// Run (tools/fvtt-playwright), also with --code HEAD:
//   node ../snapshot-runner/bin/run.mjs --snapshot <snap-p3f> --port 30152 --canvas off --time-warp 20 --eval <this or a prelude+this> --dump <out>
// Arranged: his MP is written to 400 at each DECLARE in round 1-2 and his first two picks are pinned to Requiem of Soul.
const NID = "🌟 Nidhogg, Dragon King", RQ = "Requiem of Soul";
const RW = globalThis.__timeWarp?.real ?? null;
const realNow = () => (RW?.pn ? RW.pn() : performance.now());
const T0 = realNow(); const ts = () => +((realNow() - T0) / 1000).toFixed(2);
const R = { arm: globalThis.__NO_MIRROR ? "no-mirror" : "default", aes: [], declares: [], errs: [] };
const hina = SC.actor("Hina");
R.mirrorItems = hina.items.filter((i) => /mirror/i.test(i.name)).map((i) => ({ id: i.id, name: i.name, type: i.type, qty: i.system?.props?.item_quantity ?? i.system?.props?.quantity ?? null }));
if (globalThis.__NO_MIRROR) { const ids = hina.items.filter((i) => /^Magic Mirror/i.test(i.name)).map((i) => i.id); await hina.deleteEmbeddedDocuments("Item", ids); R.deleted = ids; }
const hookId = Hooks.on("createActiveEffect", (e) => { try { if (/Poisoned|Envenomed/.test(e.name) && R.aes.length < 200) R.aes.push({ t: ts(), who: String(e.parent?.name ?? "").replace(/\s*\[SIM\]$/, ""), name: e.name }); } catch {} });
const logs = SC.captureLogs(["errors", { m: /mirror|redirect|reflect/i }], { limit: 2000 });
const acts = SC.recordActs({});
const pin = await SC.pinFirstPick(NID, RQ, { times: 2, optional: true });
SC.atBarrier("nid-declare", async (ctx) => {
  try { const a = SC.actor(NID); await a.update({ "system.props.current_mp": 400 }); R.declares.push({ t: ts(), round: ctx.round, mp: Number(a.system.props.current_mp) }); } catch (e) { R.errs.push(String(e)); }
  return null;
}, { caster: NID, repeat: true, when: () => true, optional: true });
const B = await SC.startBattle({ enemies: [NID], conflictEvent: "soul-tithe", guests: false, maxRounds: 2, expectedRounds: 2, seed: 11 });
try { await SC.until(() => B.finished || (acts.acts ?? []).filter((a) => a.skill === RQ).length >= 2 || (SC.director({ required: false })?.dCombat?.round ?? 0) > 2, 8 * 60000, { label: "two Requiem casts", quiet: true }); } catch (e) { SC.note("cap", String(e?.message ?? e)); }
await SC.realSleep?.(3000);
Hooks.off("createActiveEffect", hookId);
R.casts = (acts.acts ?? []).filter((a) => a.skill === RQ).map((a) => ({ t: a.t, round: a.round, performer: a.performer, targets: a.targets }));
R.mirrorLines = logs.lines("m").map((l) => ({ t: l.t, s: String(l.s).slice(0, 240) }));
R.pin = { hits: pin.hits?.length, misses: pin.misses?.length };
R.mirrorAfter = hina.items.filter((i) => /mirror/i.test(i.name)).map((i) => ({ id: i.id, name: i.name, qty: i.system?.props?.item_quantity ?? i.system?.props?.quantity ?? null }));
SC.note("R", R);
const first = R.casts[0];
const aes1 = R.aes.filter((x) => first && x.t >= first.t - 1 && x.t <= (R.casts[1]?.t ?? 1e9));
SC.pre("6 a first Requiem cast happened", !!first, R.casts);
SC.info("6 first cast: who got Poisoned/Envenomed", aes1.map((x) => `${x.who}:${x.name}`));
SC.info("6 mirror / redirect log lines", R.mirrorLines);
SC.info("6 Nidhogg got a Requiem status on the first cast", aes1.some((x) => x.who === NID));
SC.info("6 second cast: who got statuses", R.aes.filter((x) => R.casts[1] && x.t >= R.casts[1].t - 1).map((x) => `${x.who}:${x.name}`));
return await SC.end();
