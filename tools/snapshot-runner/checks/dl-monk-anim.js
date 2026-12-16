// Monk takes (2026-12-16): each approved take plays on the board with no errors; proof frames mid-take. Runner only, canvas full.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true node ../snapshot-runner/bin/run.mjs --snapshot snap-monk --port 30377 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-monk-anim.js --dump monk-anim.json
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { canvasReady: !!canvas?.ready, takes: {} };
try { ui.sidebar?.collapse?.(); } catch (_) {}
await wait(500);
const A = await import("/modules/fabula-ultima-companion/scripts/monk/monk-anim.js");
const mk = async (n, x, y) => (await canvas.scene.createEmbeddedDocuments("Token", [(await game.actors.getName(n).getTokenDocument({ x, y })).toObject()]))[0];
const g = canvas.grid?.size ?? 100;
const made = [await mk("Hina", g * 8, g * 6), await mk("Blanche", g * 7, g * 8), await mk("Imp", g * 14, g * 5), await mk("Imp", g * 14, g * 8)];
await wait(1500);
const [me, ally, f1, f2] = made.map((d) => d.uuid);
try { canvas.animatePan({ x: g * 11, y: g * 7, scale: 1, duration: 0 }); } catch (_) {}
await wait(500);
const plans = [
  ["mk_renewal", { m: "mk_renewal", n: 3, lim: 5, kinds: "ccr", split: [{ hp: 2, mp: 0 }, { hp: 0, mp: 1 }] }, [me, ally], [900, 1700]],
  ["mk_shot", { m: "mk_shot", n: 4, lim: 5, kinds: "ccrr", sl: 2, split: [{ hp: 2, mp: 0, hpHit: true, mpHit: false }, { hp: 0, mp: 2, hpHit: false, mpHit: true }] }, [f1, f2], [900, 1700]],
  ["mk_fortress", { m: "mk_fortress", n: 3, lim: 5, kinds: "ccr", split: [{ n: 2 }, { n: 1 }] }, [me, ally], [700, 1300]],
  ["mk_beaded", { m: "mk_beaded", n: 5, lim: 5, kinds: "ccrrr", wpn: "Sword", atk: false }, [], [800, 1250]],
  ["mk_beaded_atk", { m: "mk_beaded", n: 5, lim: 5, kinds: "ccrrr", wpn: "Sword", atk: true, hit: true }, [f1], [1250, 2400]],
];
for (const [name, plan, tg, shots] of plans) {
  const errs = []; const oe = console.error, ow = console.warn;
  console.error = (...x) => { errs.push("E " + x.map((v) => (v instanceof Error ? v.stack : String(v))).join(" ").slice(0, 300)); return oe(...x); };
  console.warn = (...x) => { const t = x.map(String).join(" "); if (/Monk|monk|Move|pseudo|anim|clip|texture/i.test(t)) errs.push("W " + t.slice(0, 300)); return ow(...x); };
  const t0 = performance.now(); const files = [];
  const shooting = (async () => { for (const ms of shots) { await wait(Math.max(0, ms - (performance.now() - t0))); try { files.push(await window.__runnerShot?.(`monk-${name}-${ms}`)); } catch (e) { files.push(String(e)); } } })();
  let r; try { r = await A.play(plan, { sourceTokenUuid: me, targetTokenUuids: tg }); } catch (e) { r = { err: String(e) }; }
  await shooting;
  console.error = oe; console.warn = ow;
  out.takes[name] = { r, ms: Math.round(performance.now() - t0), errs: errs.slice(0, 10), files };
  await wait(400);
}
await canvas.scene.deleteEmbeddedDocuments("Token", made.map((d) => d.id));
return out;
