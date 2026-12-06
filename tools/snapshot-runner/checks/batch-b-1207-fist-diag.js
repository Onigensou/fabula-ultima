// Diagnostic for batch-b-1207 #3: full log around a Missile Fist turn + director state at TURN_END.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { windows: [], probes: [], errors: [] };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const deva = game.actors.getName("Deva");
const party = ["Hina", "Blanche", "Keren", "Zarg"].map((n) => game.actors.getName(n));
const director = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();
const all = [];
globalThis.__bdLog = [];
// wrap nextTurn to see `current` at the moment of the call
let wrapped = false;
const drain = setInterval(() => {
  const d = director()?.dCombat;
  if (d && !wrapped) {
    wrapped = true;
    const orig = d.nextTurn.bind(d);
    d.nextTurn = function () {
      const c = this.current;
      out.probes.push({ id: this.currentCombatantId, cur: c?.name ?? null, side: this.currentSide, fo: c ? !!(c.tokenDoc?.actor ?? c.actorDoc)?.flags?.["fabula-ultima-companion"]?.fieldObject : null });
      return orig();
    };
  }
  const b = globalThis.__bdLog; if (!b?.length) return;
  globalThis.__bdLog = []; all.push(...b.map((l) => String(l).slice(0, 300)));
}, 20);
try {
  await Promise.race([wait(600000).then(() => { throw new Error("sim timeout"); }),
    FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: deva.uuid, quantity: 1 }], party: party.map((a) => a.uuid), maxRounds: 2, reactions: "apply", guests: false, startingZp: 0, pace: "fast" })]);
} catch (e) { out.errors.push("sim " + String(e?.stack ?? e).slice(0, 500)); }
clearInterval(drain); if (globalThis.__bdLog?.length) all.push(...globalThis.__bdLog.map((l) => String(l).slice(0, 300)));
for (let i = 0; i < all.length; i++) {
  if (/TURN_START — Missile Fist/.test(all[i])) {
    let j = i + 1; while (j < all.length && !/TURN_START — /.test(all[j])) j++;
    out.windows.push(all.slice(i, Math.min(j + 1, i + 120)));
    if (out.windows.length >= 2) break;
  }
}
out.total = all.length;
return out;
