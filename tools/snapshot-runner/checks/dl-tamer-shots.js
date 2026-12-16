// Tamer proof frames (1920x1080, sidebar collapsed): every tm_* take played in the real client (GPU) on Training Ground's 3D stage,
// the dl-hexer-shots way (tokens on the board, director-animation play). Shots land in <snapshot>/shots/tm-*.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-tamer --port 30392 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-tamer-shots.js --dump tamer-shots.json
// globalThis.__TMS = { only: ["allout", ...], shots: false } (shots false = play only, the headless no-error pass).
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const O = Object.assign({ only: null, shots: true }, globalThis.__TMS ?? {});
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 160 && !game.items.get("6KYKZzM1SB9qbGOi")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js"), PL = await import(`/modules/${NS}/scripts/tamer/tamer-play.js`);
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas?.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && (x.hasPlayerOwner || /Test|Imp/.test(name))) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object ?? t; };
const k = await mk("Keren"), b = await mk("Blanche"), e = await mk("Imp"), f = await mk("Imp");
const sr = canvas?.dimensions?.sceneRect, put = (t, fx, fy) => (sr ? t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false }) : null);
await put(k, .62, .46); await put(b, .66, .62); await put(e, .38, .46); await put(f, .34, .64); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const imp = game.actors.getName("Imp"), ip = imp.system.props;
const art = { src: ip.sprite_battle || imp.prototypeToken?.texture?.src || imp.img, nat: -1, hb: 202 };
const v = (plan) => JSON.stringify({ m: plan.m, cfg: plan.cfg ?? {}, ...(plan.L ? { L: plan.L } : {}), ...(plan.hold ? { hold: plan.hold } : {}), art: { a: art, b: art, fused: art }, name: "Imp" });
const tok = (t) => t.document?.uuid ?? t.uuid;
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [] };
// frame times are TAKE time (the move engine's __MOVE_SHOT_AT hook), not wall time: the director's pre-roll before a take varies
// 0-1.5 s, so wall-clock timers miss the beats. Times line up with the mockup strips (class-design/dark-low-classes/anim/shots/st_tm_*).
// negotiate: the talk target first, everyone else on the field rides along as extra targets so the take can fade them (as tamer-play does)
const CASES = {
  negotiate: { item: "yRQsyxvsol3UGPlO", variant: v({ m: "tm_negotiate", cfg: { att: 0, out: 0, before: 3, ans: 0 }, hold: "tmShotHold" }), hold: "tmShotHold", c: k, t: [e, f, b], at: [600, 1500, 2400, 3300, 4500, 5600, 7000, 8300, 9600, 10400, 11000, 11800] },
  recruit: { item: "yRQsyxvsol3UGPlO", variant: v({ m: "tm_recruit", cfg: { att: 0, out: 0 } }), c: k, t: [e], at: [300, 1300, 2000, 2700] },
  refused: { item: "yRQsyxvsol3UGPlO", variant: v({ m: "tm_recruit", cfg: { att: 1, out: 1 } }), c: k, t: [e], at: [500, 1300, 2000] },
  strike: { item: "yRQsyxvsol3UGPlO", variant: v({ m: "tm_strike", cfg: { att: 1, res: 0, el: 1, rs: 1 }, L: { foes: [0, 1] } }), c: k, t: [e], at: [500, 900, 1300, 1900, 2600] },
  allout: { item: "6KYKZzM1SB9qbGOi", variant: v({ m: "tm_allout", cfg: { n: 3 }, L: { foes: [0, 2] } }), c: k, t: [e, f], at: [700, 1300, 1800, 2400, 3000, 3500, 3900, 4500, 5200] },
  intercept: { item: "msqh4FjpgblLItfH", variant: v({ m: "tm_intercept", cfg: { att: 2, el: 0, x2: 1 }, L: { allies: [0, 1], foes: [1, 2] } }), c: k, t: [b, e], at: [600, 900, 1300, 1800, 2400] },
  rapidfuse: { item: "9zrcJqNtJtnU3SdY", variant: v({ m: "tm_rapidfuse", cfg: {} }), c: k, t: [], at: [900, 1400, 2100, 2900] },
  unleash: { item: "4YMpZKGyDjAKW6hG", variant: v({ m: "tm_unleash", cfg: {} }), c: k, t: [], at: [300, 900, 1400, 2200, 3300] },
};
// ONE frame per play (the dl-monk-shots way): a full-page capture takes ~0.9 s and they queue, so a second frame in the same play
// lands late. Each frame replays the take; frameT = the take time the hook fired at, capMs = how long the capture took.
const play1 = async (key, q, at) => {
  const spec = await T.soloSpec(game.items.get(q.item), q.variant);
  if (!spec?.script) return { none: true };
  globalThis.__MOVE_LAST = null; let shot = null;
  globalThis.__MOVE_SHOT_AT = (O.shots && at != null) ? [{ at, name: `tm-${key}-${at}` }] : null;
  globalThis.__MOVE_SHOT = (sh) => { const c0 = performance.now(); shot = Promise.resolve(window.__runnerShot?.(sh.name)).then((p) => ({ p, frameT: sh.frameT, capMs: Math.round(performance.now() - c0) })).catch((x) => String(x)); };
  const errs = []; const oe = console.error; console.error = (...x) => { errs.push(x.map((y) => (y instanceof Error ? y.stack : String(y))).join(" ").slice(0, 300)); return oe(...x); };
  // the clock-full take HOLDS at the Pay / Refuse rows until the answer: answer Pay 1.2 s after the rows show (as a click would)
  const api = FUCompanion.api.tamer, sm = api.stageMsg;
  if (q.hold) api.stageMsg = (op, d) => { if (op === "choice") setTimeout(() => PL.onRelease({ hook: q.hold, ans: "pay" }), 1200); return sm(op, d); };
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: tok(q.c), targetTokenUuids: q.t.map(tok) }), wait(30000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 150 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  if (shot) out.shots.push(await shot);
  globalThis.__MOVE_SHOT_AT = null; console.error = oe; api.stageMsg = sm;
  const r = globalThis.__MOVE_LAST;
  try { document.querySelector("#fu-tamer-msg")?.remove(); } catch { /* */ }
  await wait(900);
  return { at, err, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings, errors: errs.slice(0, 6) };
};
for (const [key, q] of Object.entries(CASES)) {
  if (O.only && !O.only.includes(key)) continue;
  out.moves[key] = [];
  for (const at of (O.shots ? q.at : [null])) out.moves[key].push(await play1(key, q, at));
}
// the Tether Seal stock window, the Pay / Refuse message window and the class page, with a seeded stock (restored after)
if (!O.only || O.only.includes("hud")) {
  const R = await import(`/modules/${NS}/scripts/tamer/tamer-rules.js`), CK = await import(`/modules/${NS}/scripts/tamer/tamer-check.js`);
  const ka = k.actor ?? game.actors.getName("Keren"), save = ka.getFlag(NS, "tamerStock") ?? null, api = FUCompanion.api.tamer;
  const made = await ka.createEmbeddedDocuments("Item", ["yRQsyxvsol3UGPlO", "DFPmC0P4Kz07z0kv", "msqh4FjpgblLItfH"].map((id) => { const x = game.items.get(id).toObject(); delete x._id; x.system.props.level = 3; foundry.utils.setProperty(x, `flags.${NS}.tmTest`, true); return x; }));
  const hud = { errors: [] }; const oe = console.error; console.error = (...x) => { hud.errors.push(x.map(String).join(" ").slice(0, 300)); return oe(...x); };
  try {
    await ka.unsetFlag(NS, "tamerStock");
    for (const [n, att, rs, vu] of [["Imp", "eager", "fire", "ice"], ["Gremlin", "sneaky", "dark", "light"], ["Bogey", "angry", "earth", "air"]])
      await api.op(ka, "recruit", { creature: { key: R.newKey(), name: n, species: "demon", rank: "soldier", level: 30, attitude: att, rs, vu, attacks: CK.basicAttacksOf(imp), img: imp.img, battler: art.src, sourceUuid: imp.uuid, spent: null, source: "negotiate" }, release: [] });
    await api.openPanel(ka, "stock"); await wait(1200); out.shots.push(await window.__runnerShot?.("tm-hud-stock"));
    hud.panel = !!document.querySelector("#fu-tamer-root.fu-tm");
    const c0 = (ka.getFlag(NS, "tamerStock")?.creatures ?? [])[0];
    if (c0) { await api.openPanel(ka, "detail"); await wait(800); out.shots.push(await window.__runnerShot?.("tm-hud-detail")); }
    (await import(`/modules/${NS}/scripts/tamer/tamer-panel.js`)).close();
    api.stageMsg("open", { name: "Imp", att: "angry", clock: 4 }); api.stageMsg("say", { text: "You want ME? Pay up first." });
    const ask = (await import(`/modules/${NS}/scripts/tamer/tamer-msg.js`)).askChoice({ spec: { tamer: "Keren", creature: "Imp", attitude: "angry", price: { res: "hp", amount: 60, label: "Hit Points" }, can: false, reason: "Paying 60 HP would drop you to 0.", opts: ["Pay", "Refuse"] } });
    api.stageMsg("choice", { opts: ["Pay", "Refuse"] });   // the move shows the rows at its choice beat
    await wait(1000); out.shots.push(await window.__runnerShot?.("tm-hud-pay-greyed"));
    const rowsEl = [...document.querySelectorAll("#fu-tamer-msg .tm-row")];
    hud.payDisabled = rowsEl[0]?.classList.contains("off") ?? null;
    rowsEl[0]?.click(); await wait(300); hud.afterPayClick = rowsEl[0]?.classList.contains("picked") ?? null;   // greyed: the click does nothing
    rowsEl[1]?.click();
    hud.ans = await Promise.race([ask, wait(3000).then(() => "timeout")]);
    api.stageMsg("close");
    api.openClassPage(ka); await wait(1500); out.shots.push(await window.__runnerShot?.("tm-classpage"));
    hud.classPage = !!document.querySelector(".fu-cls-tm");
  } catch (x) { hud.err = String(x?.stack ?? x).slice(0, 300); }
  console.error = oe;
  try { await ka.deleteEmbeddedDocuments("Item", ka.items.filter((i) => i.getFlag(NS, "tmTest") || i.flags?.[NS]?.tamerAttack).map((i) => i.id)); if (save) await ka.setFlag(NS, "tamerStock", save); else await ka.unsetFlag(NS, "tamerStock"); } catch { /* */ }
  out.hud = hud;
}
await sc.deleteEmbeddedDocuments("Token", [k, b, e, f].map((t) => t.document?.id ?? t.id));
clearInterval(hushIv);
return out;
