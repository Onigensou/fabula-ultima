// Party Menu Status page, Casting stats (feat/status-casting). Runner, --canvas off is enough.
// Per PC: CAST headline + Battle tab "Casting" rows must equal the engine's castSpeedOf / castFocusOf;
// hover card must show the dice line + Total. Then a test effect (+20% Cast Speed, +2 Focus) on one PC.
// The Equip view's defense line must NOT carry CAST.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], rows: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error; console.error = (...a) => { const s = a.map((x) => x?.stack ?? String(x)).join(" "); if (!/Invalid Asset|texture|Error when computing active effet|Access Unauthorized|file upload request/i.test(s)) out.errors.push(s.slice(0, 260)); return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.partyMenu; i++) await wait(250);
await wait(1000);
const CX = await import(`/modules/${NS}/scripts/battle-director/cast-x.js`);
const PM = FUCompanion.api.partyMenu;
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const root = () => document.getElementById("fud-party-menu");

async function statusBattle(actor) {
  if (PM.isOpen()) PM.close();
  await wait(300);
  await PM.open({ actorId: actor.id, view: "status" });
  await wait(600);
  root()?.querySelector('.pm-tab[data-tab="bt"]')?.click();
  await wait(500);
}
function castingBlock() {
  return [...(root()?.querySelectorAll(".pm-btblock") ?? [])].find((b) => /Casting/i.test(b.querySelector(".pm-btttl")?.textContent ?? ""));
}
// Re-query a live row by label: the first open re-renders once its async data lands, and a
// detached row's event never reaches the menu root.
function liveRow(label) { return [...(castingBlock()?.querySelectorAll(".pm-btrow") ?? [])].find((r) => r.textContent.includes(label)); }
function hover(el) {
  if (el && !el.isConnected) el = liveRow(el.textContent.includes("Focus") ? "Focus" : "Cast Speed") ?? el;
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
}

for (const name of ["Hina", "Keren", "Blanche", "Zarg"]) {
  const a = game.actors.getName(name);
  if (!a) { ok(`${name} exists`, false); continue; }
  await statusBattle(a);
  const want = CX.castSpeedOf(a), focus = CX.castFocusOf(a);
  const def = clean(root()?.querySelector(".pm-detail .pm-defline")?.textContent);
  const blk = castingBlock();
  const rows = [...(blk?.querySelectorAll(".pm-btrow") ?? [])];
  const rowTxt = rows.map((r) => clean(r.textContent));
  out.rows[name] = { want, focus, def, rowTxt };
  ok(`${name} headline`, def.includes(`CAST${want}%`) || def.includes(`CAST ${want}%`), def);
  ok(`${name} Casting block`, !!blk && rows.length === 2, rowTxt);
  ok(`${name} speed row`, rowTxt[0] === `Cast Speed${want}%`, rowTxt[0]);
  ok(`${name} focus row`, focus ? rowTxt[1]?.startsWith(`Focus+${focus}`) : /^Focus—/.test(rowTxt[1] ?? ""), rowTxt[1]);
  // The first open re-renders once its async data lands, which clears any card on screen until
  // the mouse moves again (menu behaviour for every Battle row): settle first, read right away.
  await wait(1200);
  if (rows[0]) {
    hover(rows[0]); await wait(30);
    const first = clean(root()?.querySelector(".pm-bttip")?.textContent);
    const tips = root()?.querySelectorAll(".pm-bttip").length;
    if (!first) { await wait(800); hover(rows[1]); await wait(100); hover(rows[0]); await wait(200); }
    const tip = clean(root()?.querySelector(".pm-bttip")?.textContent);
    out.rows[name].tip = tip; out.rows[name].firstHover = first ? "ok" : "EMPTY"; out.rows[name].tipEls = tips;
    ok(`${name} tip`, /Cast Speed/.test(tip) && /DEX d\d+ \+ INS d\d+/.test(tip) && tip.includes(`Total${want}%`), tip);
  }
  if (name === "Keren") await window.__runnerShot?.("status-casting-keren");
}

// Test effect on Zarg: +20% Cast Speed, +2 Focus.
const z = game.actors.getName("Zarg");
const before = CX.castSpeedOf(z);
const [ae] = await z.createEmbeddedDocuments("ActiveEffect", [{ name: "Test Ring", img: "icons/svg/aura.svg",
  changes: [{ key: "cast_speed", mode: 2, value: "20" }, { key: "cast_focus", mode: 2, value: "2" }] }]);
await wait(400);
await statusBattle(z);
const after = CX.castSpeedOf(z), focus = CX.castFocusOf(z);
const rowsZ = [...(castingBlock()?.querySelectorAll(".pm-btrow") ?? [])];
ok("effect raises engine speed", after === before + 20 && focus === 2, { before, after, focus });
ok("effect speed row", clean(rowsZ[0]?.textContent) === `Cast Speed${after}%`, clean(rowsZ[0]?.textContent));
ok("effect focus row", clean(rowsZ[1]?.textContent).startsWith("Focus+2"), clean(rowsZ[1]?.textContent));
if (rowsZ[0]) { hover(rowsZ[0]); await wait(200); }
const tipZ = clean(root()?.querySelector(".pm-bttip")?.textContent);
out.rows.zargEffect = { tip: tipZ };
ok("effect tip lists Test Ring", /Test Ring/.test(tipZ) && /\+20%/.test(tipZ), tipZ);
await window.__runnerShot?.("status-casting-zarg-effect");
if (rowsZ[1]) { hover(rowsZ[1]); await wait(200); }
const tipF = clean(root()?.querySelector(".pm-bttip")?.textContent);
out.rows.zargFocus = { tip: tipF };
ok("focus tip lists Test Ring", /Test Ring/.test(tipF) && /\+2/.test(tipF) && !/MIG dd|WLP dd/.test(tipF), tipF);
await window.__runnerShot?.("status-casting-zarg-focus");
await z.deleteEmbeddedDocuments("ActiveEffect", [ae.id]);

// Equip view: no CAST on its defense line.
PM.close(); await wait(300);
await PM.open({ actorId: z.id, view: "equip" });
await wait(600);
const eqDef = clean(root()?.querySelector(".pm-defline")?.textContent);
ok("equip line has no CAST", !!eqDef && !/CAST/.test(eqDef), eqDef);
PM.close();
ok("no console errors", out.errors.length === 0, out.errors.slice(0, 5));
return out;
