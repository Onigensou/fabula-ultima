// The REAL menus for Rocket Punch (GM composing for a PC no player owns). Runner, --canvas low.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], runs: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let trace = [];
const oE = console.error; console.error = (...a) => { const s = a.map((x) => x?.stack ?? String(x)).join(" "); if (!/Invalid Asset|texture/i.test(s)) out.errors.push(s.slice(0, 260)); return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.battleDirector; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const E = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
const DOCS = globalThis.__UG_DOCS ?? null;
if (DOCS) for (const d of DOCS.world) { const cur = game.items.get(d._id); if (cur) await cur.delete(); await Item.create(d, { keepId: true }); }
const base = game.actors.getName("Keren");
const raw = base.toObject(); delete raw._id; raw.name = "UG Rocket"; raw.effects = []; raw.ownership = { default: 0 };
raw.items = raw.items.filter((i) => !["weapon", "shield", "accessory"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && i.system?.props?.skill_type === undefined);
for (const k of ["main_hand", "off_hand", "accessory_name", "accessory2_name"]) raw.system.props[k] = "";
foundry.utils.setProperty(raw, `flags.${NS}.equipSlots`, {});
const A = await Actor.create(raw);
const add = async (id) => {
  const t0 = game.items.get(id).toObject(); delete t0._id;
  const [top] = await A.createEmbeddedDocuments("Item", [t0]);
  const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; d.system.container = top.id; return d; });
  if (kids.length) await A.createEmbeddedDocuments("Item", kids);
  return top;
};
const r1 = await add("5CjAC78JMmlcO744"), th = await add("7Qc6YoHblezkuamj"); await add("Bu3U5MhkxzFhZjRa");
const foe = game.actors.getName("Test Target Enemy");
const bd = FUCompanion.api.experimental.battleDirector;
const $ = (s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length);
const key = (k) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k === " " ? "Space" : k, bubbles: true, cancelable: true }));
const note = (s) => { if (trace.at(-1) !== s && trace.length < 200) trace.push(s); };
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
Hooks.on("updateItem", (i, c) => { const h = c?.flags?.[NS]?.hiddenUntilBattleEnd; if (h !== undefined) note(`hidden ${i.name}=${h}`); if (c?.system?.props?.isEquipped !== undefined) note(`equipped ${i.name}=${c.system.props.isEquipped}`); });
Hooks.on("fu-director-action", (p) => note(`ACT ${p.actorName}: ${p.actionName ?? p.actionKind}`));

async function run(label, plan, until) {
  trace = []; const cmds = [...plan.cmd], rows = [...plan.rows]; let done = false;
  await A.update({ "system.props.current_hp": A.system.props.max_hp });
  const scene = canvas.scene;
  bd.start({ payload: { context: { battleSceneUuid: scene.uuid, sourceSceneId: scene.id, lean: true }, encounterPlan: { mode: "manual", manualPicks: [{ name: foe.name, actorUuid: foe.uuid, quantity: 1 }] },
    party: { members: [{ actorUuid: A.uuid, actorId: A.id, name: A.name, slot: 1, img: A.img }] }, battlePlan: { engagement: "advantage" } }, local: true }).catch((e) => note("START THROW " + e));
  const t0 = Date.now();
  while (Date.now() - t0 < 100000 && !done) {
    await wait(250);
    const ar = bd.getActiveDirector?.()?.ctx?.actionResult;
    if (ar?.weapon?.name) note(`CARD ${ar.weapon.name} range=${ar.weapon.range} hand=${ar.weapon.hand}`);
    const list = $("[data-dhv-list]").at(-1), view = list?.closest(".dhv-view");
    if (view) {
      const els = [...view.querySelectorAll(".dhv-row, .dhv-tile")];
      const opts = els.map((e) => clean(e.querySelector(".nm")?.textContent) + (e.classList.contains("is-dis") ? " [off]" : ""));
      note(`LIST ${[...view.querySelectorAll(".dhv-sec")].map((e) => clean(e.textContent)).join("/")} :: ${opts.join(" ; ")}`);
      if (!rows.length) continue;
      const el = els.find((e) => clean(e.querySelector(".nm")?.textContent).includes(rows[0]));
      if (el) { rows.shift(); el.click(); await wait(250); if (el.isConnected && view.isConnected) { view.querySelector("[data-dhv=go]")?.click(); } await wait(500); } else { note("NO ROW " + rows[0]); await wait(300); }
      continue;
    }
    const trows = $(".dhv-trow");
    if (trows.length) {
      note("TARGET " + trows.map((e) => clean(e.textContent).slice(0, 50)).join(" | "));
      if (!trows.some((e) => e.classList.contains("is-sel"))) { trows[0].click(); await wait(250); }
      $(".dhv-view [data-dhv=go]").at(-1)?.click(); await wait(600); continue;
    }
    const asks = $(".gmd-crx-b, .rxh-play, .rxh-pass, .rxh-card");
    if (asks.length) {
      note("ASK " + asks.map((e) => e.className + ":" + clean(e.textContent).slice(0, 40)).join(" / ").slice(0, 300));
      const el = plan.ask ? (asks.find((e) => /apply|use|accept/i.test(e.className + e.textContent) && !/pass|skip/i.test(e.className)) ?? asks[0]) : asks.find((e) => /pass|skip/i.test(e.className));
      el?.click(); await wait(400);
    }
    const eq = $(".fud-bf-equip-row[data-fud-equip-slot]");
    if (eq.length) note("EQUIP " + eq.map((row) => row.dataset.fudEquipSlot + "=[" + [...row.querySelectorAll("[data-fud-equip-value]")].map((o) => A.items.get(o.dataset.fudEquipValue)?.name ?? "-").join(",") + "]").join(" "));
    const cf = $("[data-fud-action='confirm']")[0];
    if (cf && !cf.classList.contains("is-disabled")) { note("CONFIRM"); cf.click(); await wait(500); continue; }
    const oct = $("[id^='fud-octopath-'] .item");
    if (oct.length && cmds.length) {
      const want = cmds[0]; const el = oct.find((e) => e.textContent.includes(want) && !e.classList.contains("is-disabled"));
      note(`MENU ${oct.map((e) => clean(e.textContent).slice(0, 12) + (e.classList.contains("is-disabled") ? "-" : "+")).join(" ")}`);
      if (el) { cmds.shift(); (el.querySelector("button, .cmd, [role=button]") ?? el.firstElementChild ?? el).click(); await wait(500); }
    }
    if (until(trace)) { await wait(1500); done = true; }
  }
  out.runs[label] = [...trace, done ? "DONE" : "TIMEOUT " + (bd.getActiveDirector?.()?.state ?? "")];
  if (!done) out.runs[label].push(...(globalThis.__bdLog ?? []).slice(-25).map((l) => String(typeof l === "string" ? l : JSON.stringify(l)).slice(0, 200)));
  try { await bd.stop(); } catch {}
  await wait(1500);
  return out.runs[label];
}
try {
  await E.applyEquipmentSwap(A, { main: r1.id, off: th.id, accessory1: null, accessory2: null });
  const t = await run("two-weapon", { cmd: ["Attack", "Equipment"], rows: ["Rocket Punch Therion Ripper", "Ranged"], ask: true }, (tr) => tr.some((x) => /^EQUIP/.test(x)) && tr.some((x) => x === "hidden Rocket Punch=false"));
  ok("range list opens for Rocket Punch", t.some((x) => /LIST Rocket Punch ?Swing 1 of 2 :: Melee ; Ranged/.test(x)), t);
  ok("swing 1 Ranged, swing 2 Melee", t.some((x) => /CARD Rocket Punch range=Ranged/.test(x)) && t.some((x) => /CARD Therion Ripper range=Melee/.test(x)));
  ok("unequip after the last swing", t.indexOf("hidden Rocket Punch=action") > t.findIndex((x) => /CARD Therion Ripper/.test(x)));
  ok("the free Equipment card has no Rocket Punch", t.some((x) => /^EQUIP/.test(x)) && !t.some((x) => /^EQUIP.*Rocket Punch/.test(x)));
  ok("then it is back in the inventory", t.includes("hidden Rocket Punch=false"));
  await A.update({ [`flags.${NS}.-=x`]: null });
  await E.applyEquipmentSwap(A, { main: r1.id, off: null, accessory1: null, accessory2: null });
  const t2 = await run("skip", { cmd: ["Attack"], rows: ["Rocket Punch", "Melee"], ask: false }, (tr) => tr.some((x) => /^ASK/.test(x)));
  ok("one hand + empty hand: unarmed row and a pair offered", t2.some((x) => /LIST.*Rocket Punch ; Unarmed Strike ; Rocket Punch Unarmed Strike/.test(x)), t2);
  ok("Melee pick stays Melee", t2.some((x) => /CARD Rocket Punch range=Melee/.test(x)));
  ok("Skip keeps it on", !t2.includes("hidden Rocket Punch=action") && A.items.get(r1.id).system.props.isEquipped === true);
} catch (e) { out.fails.push("THROW"); out.throw = String(e?.stack ?? e).slice(0, 600); }
console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 10);
return out;
