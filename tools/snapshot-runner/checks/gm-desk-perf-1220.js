// Run: FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30160 --eval ../snapshot-runner/checks/gm-desk-perf-1220.js --dump <out>
// GM desk perf fixes (12-20, perf-read-2026-12-19): sidebar folds while the desk is up and
// reopens after (no flicker on rebuild); description auto-scroll still drifts; loop idles.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
try {
  for (let i = 0; i < 240 && !game?.ready; i++) await wait(250);
  await wait(1500);
  const GD = await import(`/modules/${NS}/scripts/battle-director/gm-desk.js`);
  ok("deskEnabled", GD.deskEnabled(), GD.deskEnabled());
  const party = game.actors.filter((a) => a.type === "character").slice(0, 4).map((a) => a.id);
  if (ui.sidebar._collapsed) ui.sidebar.expand();
  await wait(900);
  ok("sidebar open before", !ui.sidebar._collapsed);
  const series = [];
  GD.buildDesk(party);
  for (let i = 0; i < 10; i++) { series.push(ui.sidebar._collapsed ? 1 : 0); await wait(150); }
  out.series = series.join("");
  ok("desk built", GD.deskActive());
  ok("sidebar folded with desk", ui.sidebar._collapsed === true || series.includes(1), out.series);
  // rebuild: destroy + build quickly -> stays folded
  GD.destroyDesk(); GD.buildDesk(party);
  await wait(900);
  ok("rebuild keeps sidebar folded", ui.sidebar._collapsed === true);
  // auto-scroll still drifts a long description
  const step = document.querySelector('#' + (document.querySelector(".gmd")?.id ?? "x") + ' .gmd-layer[data-layer="step"]');
  step?.classList.remove("is-off");
  const det = step?.querySelector(".gmd-detail");
  const dd = document.createElement("div");
  dd.className = "dd"; dd.style.cssText = "height:40px;overflow:auto;display:block";
  dd.textContent = "Long text. ".repeat(400);
  det?.appendChild(dd);
  let layerOff = 0;
  for (let i = 0; i < 52; i++) { if (step.classList.contains("is-off")) { layerOff++; step.classList.remove("is-off"); } await wait(100); }
  out.notes = { layerReOffCount: layerOff, scrollH: dd.scrollHeight, clientH: dd.clientHeight };
  ok("description drifted", dd.scrollTop > 2, dd.scrollTop);
  GD.destroyDesk();
  await wait(1400);
  ok("sidebar reopened after the battle", ui.sidebar._collapsed === false);
  // a sidebar the GM had folded stays folded
  ui.sidebar.collapse(); await wait(900);
  GD.buildDesk(party); await wait(600); GD.destroyDesk(); await wait(1400);
  ok("folded-before stays folded", ui.sidebar._collapsed === true);
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 500)); out.fails.push("exception"); }
return out;
