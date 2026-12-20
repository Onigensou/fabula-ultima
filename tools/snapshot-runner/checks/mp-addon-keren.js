// Keren casts a spell through the REAL compose chain and answers the REAL action card (pill, menu, Confirm clicked).
// Wanted: the Psychic Gifts offer counts the MP the spell itself will take. Short = cost + gift - 1, control = cost + gift.
const G = await (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC);
const { num } = G, NS = "fabula-ultima-companion", D = "Training Dummy", K = G.ID.keren, CLOCK = "Brainwave Clock";
const keren = game.actors.get(K.self), gifts = keren.items.get(K.gifts);
const SKC = await SC.mod("battle-director/skill-cost.js"), { freeActions } = await SC.mod("battle-director/free-actions.js");
for (const [m, ns] of [["Imp", ["Strip Weapon", "Strip Armor"]]]) for (const n of ns) await game.actors.getName(m).items.getName(n)?.delete();
const strike = keren.items.getName("Create Phantasm: Strike"), det = keren.items.getName("Detonate Phantasm");
const COST = { strike: num(G.rowOf(strike, "cps_cost")?.consume_amount), det: Number(Object.fromEntries(SKC.resolveCost(SKC.parseSkillCost(det.system.props.cost), { actor: keren, targetCount: 1 })).mp) };
SC.pre("costs read from the spells", COST.strike > 0 && COST.det > 0, COST);
SC.pre("Soulkinesis + Psychic Gifts owned", !!keren.items.getName("Soulkinesis") && !!gifts, null);
const GIFT = 5, zarg = game.actors.get(G.ID.zarg.self), DANCE = zarg.items.getName("Bat Dance"), WHO = ["Keren"];
SC.pre("Zarg owns Bat Dance + Follow my lead", !!DANCE && !!zarg.items.getName("Follow my lead"), null);
const Z = { who: "Zarg", menu: /Skill/i, pill: /Follow my lead/, spell: DANCE, cost: 10, gift: 10 };
const CASES = [
  { label: "strike short", spell: strike, cost: COST.strike, mp: COST.strike + GIFT - 1 },
  { label: "detonate short", spell: det, cost: COST.det, mp: COST.det + GIFT - 1 },
  { label: "strike exact", spell: strike, cost: COST.strike, mp: COST.strike + GIFT },
  { label: "detonate exact", spell: det, cost: COST.det, mp: COST.det + GIFT },
].map((c) => ({ who: "Keren", menu: /Spell|Magic/i, pill: /Psychic Gifts/, gift: GIFT, ...c }));
SC.log.capture("cost", /consume_resource|pg_pay|insufficient|settled/i, { limit: 400 });
const clock = () => { const e = G.actor("Keren").effects.find((x) => x.name === CLOCK); return e ? num(e.flags?.[NS]?.charges) : null; };
const mpNow = () => num(G.prop(cur?.c.who ?? "Keren", "current_mp"));
const setup = async (c) => {
  if (c.who === "Zarg") { await G.dropAes(G.actor("Zarg"), /^Dancing$/); await SC.setHp("Zarg", num(G.prop("Zarg", "max_hp"))); await G.set("Zarg", { mp: c.mp }); return; }
  const a = G.actor("Keren");
  await G.dropAes(a, /^Brainwave Clock$/); const d = G.tpl(gifts, CLOCK); d.flags[NS].charges = 0; await a.createEmbeddedDocuments("ActiveEffect", [d]);
  await SC.setHp("Keren", num(G.prop("Keren", "max_hp"))); await SC.setHp(D, num(G.prop(D, "max_hp"))); await G.set("Keren", { mp: c.mp });
};
const log = []; let cur = null; const left = [...CASES], lastRound = {};
const FRAMES = /isAiControlled|autopilotDecideAction|decideViaActionReader|composeAction|list-picker\.js|weapon-mode-picker\.js|target-picker\.js|postActionCard|action-card\.js/;
const desc = Object.getOwnPropertyDescriptor(G.SimMode, "active");
Object.defineProperty(G.SimMode, "active", { configurable: true, get() { return cur && SC.turn() === cur.c.who && FRAMES.test(new Error().stack ?? "") ? false : desc.get.call(this); } });
SC.stub(ui.notifications, "warn", function (orig, m, ...r) { cur?.rec.warns.push(String(m).slice(0, 200)); return orig.call(this, m, ...r); });
SC.on("fu-director-state", ({ state }) => {
  const round = SC.dc({ required: false })?.round ?? 0;
  const t = SC.turn(); if (cur && t !== cur.c.who) cur = null; if (round < 1 || !WHO.includes(t)) return;
  if (state === "DECLARE" && !cur && round !== lastRound[t] && !freeActions.get?.(SC.actor(t).id)) {
    const k = left.findIndex((x) => x.who === t); if (k < 0) return; const c = left.splice(k, 1)[0]; lastRound[t] = round;
    const rec = { case: c.label, round, states: [], warns: [], lists: [], targets: [], pills: [], clicks: [] }; log.push(rec);
    cur = { c, rec, ready: setup(c).then(() => { rec.mpAtDeclare = mpNow(); rec.clockAtDeclare = clock(); }) };
  }
  if (!cur) return; cur.rec.states.push(`${state}:${mpNow()}`); cur.state = state;
  const ar = SC.director()?.ctx?.actionResult;
  if (state === "DECLARE" && cur.rec.states.filter((x) => /^DECLARE/.test(x)).length > 3) { cur.rec.bounced = true; cur = null; return; }
  if (state === "CONFIRM" && ar) cur.rec.arConfirm = SC.J({ skill: ar.skillName, costSerialized: ar.costSerialized, costOverride: ar.costOverride, hits: (ar.perTargetResults ?? []).map((r) => [r.name, r.hit, r.damage]) });
  if (state === "RESOLVE" && ar) cur.rec.arResolve = SC.J({ skill: ar.skillName, costSerialized: ar.costSerialized, costOverride: ar.costOverride, rows: (ar.perTargetResults ?? []).map((r) => ({ n: r.name, hit: r.hit, dmg: r.damage, el: r.element, mods: r.damageModParts, ops: r.bonusBreakdown?.ops })), targets: (ar.targets ?? []).map((x) => x.name), accepted: [...(ar.acceptedCardReactions ?? []), ...(ar.acceptedAddTargets ?? [])].map((x) => [x.carrierName, x.chosenMenuPicks, x.available]) });
});
let stop = false;
const txt = (e) => (e?.textContent ?? "").trim().replace(/\s+/g, " ");
const driver = (async () => {
  const live = (sel) => [...document.querySelectorAll(".dhv-view")].find((v) => !v.inert && v.querySelector(sel));
  while (!stop) {
    await SC.realSleep(50); const me = cur; if (!me) continue; await me.ready; const { c, rec } = me;
    const tv = live(".dhv-trow");
    if (tv) {
      const rows = [...tv.querySelectorAll(".dhv-trow")]; rec.targets.push([me.state, rows.map((r) => txt(r).slice(0, 40) + (r.classList.contains("is-excl") ? " [X]" : ""))]);
      const r = rows.find((x) => x.dataset.uuid === G.uuid(D)) ?? rows.find((x) => !x.classList.contains("is-excl")); if (r && !r.classList.contains("is-sel")) { r.click(); await SC.realSleep(120); }
      tv.querySelector('[data-dhv="go"]')?.click(); await SC.until(() => live(".dhv-trow") !== tv, 2500, { label: "target closed", quiet: true }); continue;
    }
    const lv = live(".dhv-row, .dhv-tile");
    if (lv) {
      const rows = [...lv.querySelectorAll(".dhv-row, .dhv-tile")], off = (r) => /is-dis|is-off/.test(r.className);
      rec.lists.push([me.state, rows.map((r) => txt(r).slice(0, 70) + (off(r) ? " [off]" : ""))]);
      const want = [c.spell.name, "Create a new Phantasm", "Poison"]; let r = null; for (const w of want) { r = rows.find((x) => txt(x).includes(w) && !off(x)); if (r) break; }
      r ??= rows.find((x) => !off(x)); r?.click(); rec.clicks.push(`list:${txt(r).slice(0, 40)}`); await SC.realSleep(200);
      if (lv.isConnected && live(".dhv-row, .dhv-tile") === lv) lv.querySelector('[data-dhv="go"]')?.click();
      await SC.until(() => live(".dhv-row, .dhv-tile") !== lv, 2000, { label: "list closed", quiet: true }); continue;
    }
    const pill = [...document.querySelectorAll(".fud-bf-reaction-pill")].find((p) => c.pill.test(p.textContent + (p.dataset.tooltip ?? "") + (p.title ?? "")));
    const card = document.querySelector("[data-fud-action='confirm']");
    if (card && me.state === "CONFIRM" && !me.confirmed) {
      const all = () => [...document.querySelectorAll(".fud-bf-reaction-pill")].map((p) => ({ t: txt(p).slice(0, 80), cls: p.className.replace(/fud-bf-/g, ""), pend: p.dataset.fudReactionPending }));
      rec.pills.push(all()); rec.gmd ??= [...document.querySelectorAll(".gmd-crx-row")].map((r) => txt(r) + (r.classList.contains("is-off") ? " [off]" : "")); rec.costText ??= txt(document.querySelector(".fud-bf-card")).slice(0, 400);
      if (pill && !me.asked) {
        me.asked = true; rec.offer = { cls: pill.className.replace(/fud-bf-/g, ""), text: txt(pill).slice(0, 120), payable: !!pill.querySelector("[data-fud-reaction-action='apply']") };
        const row = [...document.querySelectorAll(".gmd-crx-row")].find((r) => c.pill.test(txt(r)) && r.querySelector("[data-a=apply]"));
        const b = row?.querySelector("[data-a=apply]") ?? pill.querySelector("[data-fud-reaction-action='apply']"); rec.clicks.push(b ? (row ? "apply via GM desk" : "apply via card pill") : "no apply button");
        if (b) { b.click(); await SC.until(() => live(".dhv-row, .dhv-tile, .dhv-trow"), 4000, { label: "gift menu", quiet: true }); continue; }
      }
      await SC.realSleep(700); rec.pills.push(all()); rec.costAfter = txt(document.querySelector(".fud-bf-card")).slice(0, 400);
      me.confirmed = true; rec.clicks.push("confirm"); document.querySelector("[data-fud-action='confirm']")?.click(); await SC.realSleep(300); continue;
    }
    if (me.state !== "DECLARE") continue;
    const items = [...document.querySelectorAll(".fud-octopath .item")].filter((i) => !i.closest(".fud-octopath").dataset.mpUsed);
    if (items.length) { rec.menu ??= items.map((i) => txt(i).slice(0, 20) + (i.classList.contains("is-disabled") ? "-" : ""));
      const it = items.find((i) => c.menu.test(txt(i)) && !i.classList.contains("is-disabled")); if (it) { it.closest(".fud-octopath").dataset.mpUsed = "1"; (it.querySelector(".blade") ?? it).click(); await SC.realSleep(150); } }
  }
})();
for (const c of CASES) G.attackStep({ label: c.label, caster: c.who, mode: "main", targets: [D], dice: { hit: true } });
await G.battle({ enemies: [D], idle: ["Hina", "Zarg", "Blanche"], maxRounds: 8, timeout: 200000 });
stop = true; SC.note("driverError", await driver.then(() => null, (e) => String(e?.stack ?? e))); Object.defineProperty(G.SimMode, "active", desc);
SC.note("costLog", SC.log.lines("cost"));
for (const r of log) { const c0 = CASES.find((x) => x.label === r.case), w = G.windows[r.case]; r.mpWrites = (w?.ev ?? []).filter((e) => e.k === "mp" && e.who === c0.who).map((e) => [e.from, e.to]); r.paid = r.mpWrites.filter(([f, t]) => f !== null && t < f && f <= r.mpAtDeclare).map(([f, t]) => f - t).filter((x) => x > 0); r.after = { mp: w?.after?.[c0.who]?.mp, clock: (w?.ev ?? []).filter((e) => e.name === CLOCK) }; SC.note(`case ${r.case}`, r); }
for (const c of CASES) {
  const r = log.find((x) => x.case === c.label) ?? {}, short = /short/.test(c.label);
  SC.pre(`${c.label}: ${c.mp} MP, clock 0, the spell was composed by hand and hit`, r.mpAtDeclare === c.mp && (c.who !== "Keren" || (r.clockAtDeclare === 0 && r.arResolve?.rows.some((x) => x.hit))) && r.arResolve?.skill === c.spell.name, { mp: r.mpAtDeclare, clock: r.clockAtDeclare, ar: r.arResolve });
  if (short) {
    SC.expect(`${c.label}: the gift is shown but not payable, reason Low MP`, [r.offer?.payable, /Low MP/.test(r.offer?.text ?? "")], "eq", [false, true], { evidence: r.offer });
    SC.expect(`${c.label}: no gift bonus, only the spell is charged`, [(r.arResolve?.accepted ?? []).some((a) => c.pill.test(a[0])), r.paid], "eq", [false, [c.cost]], { evidence: r });
  } else {
    SC.expect(`${c.label}: the gift is payable, accepted, both are charged (MP 0)`, [r.offer?.payable, (r.arResolve?.accepted ?? []).some((a) => c.pill.test(a[0])), r.paid], "eq", [true, true, c.who === "Zarg" ? [c.cost + c.gift] : [c.cost, GIFT]], { evidence: r });
  }
}
return await G.finish();
