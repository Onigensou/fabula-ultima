// Tailor class page — Party Menu → Class → Tailor: Model tab (UI pick → link + 20 MP), Sewing Table (UI sew → quality moves,
// donor gone, Rare, worth +80 × Tailor level, rename), once per rest (refused, then open after a rest). 1920x1080 shots.
//   cd tools/fvtt-playwright; FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-tailor --port 30332 --viewport 1920x1080 --eval ../snapshot-runner/checks/tailor-classpage.js --dump ../snapshot-runner/results/tailor-classpage.json
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [], shots: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error, oW = console.warn;
console.error = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.message ?? "")).join(" "); out.errors.push(s.slice(0, 300)); } catch {} return oE(...a); };
console.warn = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.message ?? "")).join(" "); if (/Tailor|tailor|ClassPages|Party Menu|Orbment/.test(s)) out.lines.push("W " + s.slice(0, 300)); } catch {} return oW(...a); };
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await wait(100); } return false; };
const $ = (s) => document.querySelector(s);
const click = async (sel) => { const el = typeof sel === "string" ? $(sel) : sel; if (!el) throw new Error("no element " + sel); el.click(); await wait(250); return el; };
const shot = async (name) => { await wait(900); if (typeof __runnerShot === "function") out.shots.push(await __runnerShot(name)); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
try { ui.sidebar?.collapse?.(); } catch { /* */ }

const T = FUCompanion.api.tailor, O = FUCompanion.api.orbment;
const store = await import(`/modules/${NS}/scripts/tailor/tailor-store.js`);
const cls = game.actors.get("xFvYvNVewhgbS1I2");
const hina = game.actors.getName("Hina"), zarg = game.actors.getName("Zarg");
const SL = { "Taking Measurement": 4, "Shared Attribution": 5, "Our Bond Is Unbreakable": 2, "Looking Fabulous!": 3, "Tailor-Made": 2, "Down to Size": 1, "Extra Spindle": 1 };
for (const [n, lv] of Object.entries(SL)) {
  if (hina.items.getName(n)) continue;
  const src = cls.items.getName(n).toObject(); delete src._id; src.system.props.level = lv;
  await hina.createEmbeddedDocuments("Item", [src]);
}
if (T.modelOf(hina)) await T.clearModel(hina);
if (hina.flags?.[NS]?.tailorSewn) await hina.unsetFlag(NS, "tailorSewn");
await hina.update({ "system.props.current_mp": 80 });
await wait(300);
ok("API: openSewingTable + campSewingTable", typeof T.openSewingTable === "function" && typeof T.campSewingTable === "function", Object.keys(T));
ok("camp def: sewing_table (Tailor)", CampSystem.ACTIVITY_DEFS?.some((d) => d.key === "sewing_table" && d.requiredClass === "Tailor") && !!CampSystem.ActivityRegistry?.get?.("sewing_table"), null);
ok("camp: a Tailor class row unlocks the activity", CampSystem.actorHasClass({ system: { props: { class_list: { a: { class_name: "Tailor" } } } } }, "Tailor"), null);
ok("Tailor level = basic SLs (4+5+2+3+2 = 16)", store.tailorLevel(hina) === 16, store.tailorLevel(hina));

// ── 1. open the page (Model tab, no Model yet)
await FUCompanion.api.partyMenu.open({ actorId: hina.id, view: "class" });
await until(() => $("#fud-party-menu .fu-tl .tl-sst"));
await until(() => document.querySelectorAll("#fud-party-menu .fu-tl .tl-pcard[data-slot]").length > 0, 5000);
ok("Model tab renders (status screen)", !!$("#fud-party-menu .fu-tl .tl-sstage .tl-diag") && !!$("#fud-party-menu .fu-tl .tl-mvs"), null);
ok("empty state: dressmaker's form", !!$("#fud-party-menu .fu-tl .tl-sfig.empty .tl-manq"), null);
const cards = [...document.querySelectorAll("#fud-party-menu .fu-tl .tl-pcard[data-slot]")].map((c) => c.getAttribute("aria-label"));
ok("party row lists the allies (not Hina)", cards.includes("Zarg") && !cards.includes("Hina") && !!$("#fud-party-menu .fu-tl .tl-pcard.me"), cards);
const tips = [...document.querySelectorAll("#fud-party-menu .fu-tl [data-tip]")];
await shot("tailor-model-empty");

// ── 2. pick Zarg through the UI: card → preview → Take measurements
await click(`#fud-party-menu .fu-tl .tl-pcard[data-slot="${zarg.id}"]`);
ok("click = preview (seal + stat window)", !!$("#fud-party-menu .fu-tl .tl-seal.pv") && /Zarg/.test($("#fud-party-menu .fu-tl .tl-swin .nm")?.textContent ?? ""), $("#fud-party-menu .fu-tl .tl-swin .nm")?.textContent);
ok("Take measurements enabled", !$("#fud-party-menu .fu-tl [data-action='tl-measure']").disabled, null);
const mp0 = Number(hina.system.props.current_mp);
await click("#fud-party-menu .fu-tl [data-action='tl-measure']");
await until(() => T.modelOf(hina)?.id === zarg.id, 8000);
await wait(500);
ok("Model link Hina → Zarg", T.modelOf(hina)?.id === zarg.id, T.modelOf(hina)?.name);
ok("costs 20 MP", Number(hina.system.props.current_mp) === mp0 - 20, { before: mp0, after: hina.system.props.current_mp });
ok("page shows Zarg as Model (seal, rosette, arrow)", !!$("#fud-party-menu .fu-tl .tl-seal:not(.pv)") && !!$(`#fud-party-menu .fu-tl .tl-pcard.on[data-slot="${zarg.id}"] .tl-rosette`), null);
const rider = $("#fud-party-menu .fu-tl .tl-mv.gold .v")?.textContent;
ok("rider shown = riderParts total", rider === `+${T.riderParts(hina).total}`, { rider, parts: T.riderParts(hina) });
ok("Life Thread −SL 5", $("#fud-party-menu .fu-tl .tl-mv.teal .v")?.textContent === "−5", $("#fud-party-menu .fu-tl .tl-mv.teal .v")?.textContent);
// tooltips: every data-tip has text
const tipKeys = [...document.querySelectorAll("#fud-party-menu .fu-tl [data-tip]")].map((e) => e.dataset.tip);
const empty = [];
for (const el of document.querySelectorAll("#fud-party-menu .fu-tl [data-tip]")) {
  el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  const tip = document.querySelector(".fu-tl-tip.on");
  if (!tip || !tip.textContent.trim()) empty.push(el.dataset.tip);
}
ok("tooltips: every data-tip explains itself", empty.length === 0 && tipKeys.length >= 20, { n: tipKeys.length, empty, keys: [...new Set(tipKeys)] });
document.querySelector("#fud-party-menu .fu-tl .tl-mv.gold").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
const cv = document.querySelector("#fud-party-menu .fu-tl .tl-sfig .tl-spr.big");
ok("sprite: borderless, fits the stage", cv && getComputedStyle(cv).borderTopWidth === "0px" && cv.getBoundingClientRect().top > document.querySelector("#fud-party-menu .fu-tl .tl-help").getBoundingClientRect().bottom, cv && { tag: cv.tagName, border: getComputedStyle(cv).borderTopWidth, h: cv.getBoundingClientRect().height });
await shot("tailor-model");
document.querySelector("#fud-party-menu .fu-tl .tl-help").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
// ← → preview by key
window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight", bubbles: true }));
await wait(300);
const pv = $("#fud-party-menu .fu-tl .tl-swin .nm")?.textContent;
ok("→ previews the next ally", !!$("#fud-party-menu .fu-tl .tl-seal.pv") && pv !== "Zarg", pv);
await shot("tailor-model-preview");
window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
await wait(300);
ok("Esc drops the preview (menu stays)", !$("#fud-party-menu .fu-tl .tl-seal.pv") && !!$("#fud-party-menu .fu-tl .tl-sst"), null);

// ── 3. Sewing Table: two test armors
const base = hina.items.find((i) => String(i.system?.props?.item_type).toLowerCase() === "armor") ?? game.items.find((i) => String(i.system?.props?.item_type).toLowerCase() === "armor");
const mk = (name, rarity, cost) => { const s = base.toObject(); delete s._id; s.name = name; s.flags = {}; s.system.props.name = name; s.system.props.item_rarity = rarity; s.system.props.item_cost = String(cost); s.system.props.isEquipped = false; return s; };
const [donor, recv] = await hina.createEmbeddedDocuments("Item", [mk("TL Donor Coat", "Uncommon", 200), mk("TL Plain Coat", "Common", 150)]);
let aug = null;
for (const a of O.listAugments("armor")) { try { await O.install(donor, 0, a.id, { source: "craft", deductZenit: false, quiet: true }); aug = a; break; } catch { /* needs a param or pending */ } }
const dq = (await O.list(donor))?.slots?.find(Boolean);
ok("test donor has a quality", !!dq, { aug: aug?.id, label: dq?.label });
await click("#fud-party-menu [data-action='cls-tab'][data-id='sew']");
await until(() => $(`#fud-party-menu .fu-tl .tl-item[data-id="${donor.id}"]`), 6000);
ok("Sewing Table tab renders (bag + table + badge)", !!$("#fud-party-menu .fu-tl .tl-bag") && !!$("#fud-party-menu .fu-tl .tl-table") && /1 use this rest/.test($("#fud-party-menu .fu-tl .tl-badge")?.textContent ?? ""), $("#fud-party-menu .fu-tl .tl-badge")?.textContent);
// a wrong drop is refused
await click(`#fud-party-menu .fu-tl .tl-item[data-id="${recv.id}"]`);
await click("#fud-party-menu .fu-tl [data-action='tl-slot'][data-id='donor']");
ok("no-quality item refused as donor", !$("#fud-party-menu .fu-tl .tl-tslot.full"), null);
await click(`#fud-party-menu .fu-tl .tl-item[data-id="${recv.id}"]`);   // drop the pick
if ($("#fud-party-menu .fu-tl .tl-item.sel")) await click(`#fud-party-menu .fu-tl .tl-item[data-id="${recv.id}"]`);
await click(`#fud-party-menu .fu-tl .tl-item[data-id="${donor.id}"]`);
await click("#fud-party-menu .fu-tl [data-action='tl-slot'][data-id='donor']");
await click(`#fud-party-menu .fu-tl .tl-item[data-id="${recv.id}"]`);
await click("#fud-party-menu .fu-tl [data-action='tl-slot'][data-id='recv']");
ok("both slots filled", document.querySelectorAll("#fud-party-menu .fu-tl .tl-tslot.full").length === 2 && !$("#fud-party-menu .fu-tl [data-action='tl-sew']").disabled, null);
await shot("tailor-sewing-table");
const lv = store.tailorLevel(hina);
await click("#fud-party-menu .fu-tl [data-action='tl-sew']");
await until(() => !hina.items.get(donor.id) && $("#fud-party-menu .fu-tl .tl-result"), 8000);
await wait(400);
const r2 = hina.items.get(recv.id), rq = (await O.list(r2))?.slots?.find(Boolean);
ok("donor unpicked (deleted)", !hina.items.get(donor.id), null);
ok("receiver gains the quality", rq?.id === dq?.id, { got: rq?.label, want: dq?.label });
ok("receiver is Rare", String(r2.system.props.item_rarity) === "Rare", r2.system.props.item_rarity);
ok("worth +80 × Tailor level", Number(r2.system.props.item_cost) === 150 + 80 * lv, { cost: r2.system.props.item_cost, lv });
ok("tailorMade flag", r2.flags?.[NS]?.tailorMade?.level === lv, r2.flags?.[NS]?.tailorMade);
ok("once-per-rest mark set", store.sewnThisRest(hina), hina.flags?.[NS]?.tailorSewn);
// name + icon
const inp = $("#tl-rename");
inp.value = "Frost-Lined Coat"; inp.dispatchEvent(new Event("input", { bubbles: true }));
const icons = document.querySelectorAll("#fud-party-menu .fu-tl [data-action='tl-icon']");
if (icons.length > 1) await click(icons[1]);
await shot("tailor-sewing-done");
await click("#fud-party-menu .fu-tl [data-action='tl-finish']");
await until(() => hina.items.get(recv.id)?.name === "Frost-Lined Coat", 6000);
ok("rename saved", hina.items.get(recv.id)?.name === "Frost-Lined Coat", hina.items.get(recv.id)?.name);
ok("badge: used this rest", /used this rest/.test($("#fud-party-menu .fu-tl .tl-badge")?.textContent ?? ""), $("#fud-party-menu .fu-tl .tl-badge")?.textContent);

// ── 4. once per rest
const [d2, r3] = await hina.createEmbeddedDocuments("Item", [mk("TL Donor Two", "Uncommon", 100), mk("TL Plain Two", "Common", 100)]);
await O.install(d2, 0, aug.id, { source: "craft", deductZenit: false, quiet: true });
const again = await store.op(hina, "sew", { donorUuid: d2.uuid, recvUuid: r3.uuid });
ok("second sew refused this rest", again?.ok === false && again.reason === "used", again);
Hooks.callAll("fabula.restPerformed", [hina]);
await until(() => !store.sewnThisRest(hina), 5000);
ok("rest reopens the table", !store.sewnThisRest(hina), hina.flags?.[NS]?.tailorSewn);
const after = await store.op(hina, "sew", { donorUuid: d2.uuid, recvUuid: r3.uuid });
ok("sew works again after a rest", after?.ok === true && !hina.items.get(d2.id), after);

// ── 5. camp entry opens on the Sewing Table
FUCompanion.api.partyMenu.close();
await wait(300);
await T.openSewingTable(hina);
await until(() => $("#fud-party-menu .fu-tl .tl-table"), 5000);
ok("openSewingTable lands on the Sewing Table tab", !!$("#fud-party-menu .fu-tl .tl-table"), null);
FUCompanion.api.partyMenu.close();

// tidy
for (const id of [recv.id, r3.id]) if (hina.items.get(id)) await hina.deleteEmbeddedDocuments("Item", [id]);
} catch (e) { out.fails.push("THREW: " + (e?.stack ?? e).toString().slice(0, 600)); }
out.errors = out.errors.filter((s) => !/favicon|ERR_|net::|Failed to load resource/.test(s)).slice(0, 40);
out.summary = `${Object.values(out.steps).filter((s) => s.pass).length}/${Object.keys(out.steps).length} pass`;
return out;
