// Real sim fights for unarmed-gear.js: Rocket Punch's unequip + free Equipment, unarmed attack, Akromorphosis menu + expiry.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], fights: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
let log = [];
const oL = console.log, oW = console.warn, oE = console.error;
const KEYS = /Rocket Punch|hide_item|restoreActionHidden|free_action|FREE_ACTION|Unarmed|Akromorph|ak_|equip_swap|TARGET \(Attack|DECLARE|expire|no usable weapon|threw/i;
const grab = (l) => (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (x?.stack ?? x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })()))).join(" "); if (KEYS.test(s) && log.length < 700) log.push(l + " " + s.slice(0, 260)); if (l === "E" && !/Invalid Asset|texture/.test(s)) out.errors.push(s.slice(0, 300)); };
console.log = (...a) => { try { grab("L")(...a); } catch {} return oL(...a); }; console.warn = (...a) => { try { grab("W")(...a); } catch {} return oW(...a); }; console.error = (...a) => { try { grab("E")(...a); } catch {} return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const sim = FUCompanion.api.experimental.sim;
const E = await import(`/modules/${NS}/scripts/battle-director/equipment-swap.js`);
const DOCS = globalThis.__UG_DOCS ?? null;
if (DOCS) for (const d of DOCS.world) { const cur = game.items.get(d._id); if (cur) await cur.delete(); await Item.create(d, { keepId: true }); }
const base = game.actors.getName("Keren"), hound = game.actors.getName("Hellhound");
const mk = async (name) => {
  const raw = base.toObject(); delete raw._id; raw.name = name; raw.effects = [];
  raw.items = raw.items.filter((i) => !["weapon", "shield", "accessory"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && i.system?.props?.skill_type === undefined);
  for (const k of ["main_hand", "off_hand", "accessory_name", "accessory2_name"]) raw.system.props[k] = "";
  foundry.utils.setProperty(raw, `flags.${NS}.equipSlots`, {});
  return Actor.create(raw);
};
const add = async (A, id, level) => {
  const t0 = game.items.get(id).toObject(); delete t0._id; if (level) t0.system.props.level = String(level);
  const [top] = await A.createEmbeddedDocuments("Item", [t0]);
  const kids = game.items.filter((i) => i.system?.container === id).map((k) => { const d = k.toObject(); delete d._id; d.system.container = top.id; return d; });
  if (kids.length) await A.createEmbeddedDocuments("Item", kids);
  return top;
};
const equip = (A, main, off) => E.applyEquipmentSwap(A, { main: main?.id ?? null, off: off?.id ?? null, accessory1: null, accessory2: null });
let ev = [];
Hooks.on("updateItem", (i, c) => { const h = c?.flags?.[NS]?.hiddenUntilBattleEnd; if (h !== undefined) ev.push(`hidden ${i.name}=${h}`); if (c?.system?.props?.isEquipped !== undefined) ev.push(`equipped ${i.name}=${c.system.props.isEquipped}`); });
Hooks.on("createActiveEffect", (e) => { if (/Akromorph/.test(e.name)) ev.push("+ " + e.name); });
Hooks.on("deleteActiveEffect", (e) => { if (/Akromorph/.test(e.name)) ev.push("- " + e.name); });
Hooks.on("fu-director-action", (p) => ev.push(`act ${p.actorName}: ${p.actionName ?? p.actionKind}`));
const fight = async (label, A, extra = {}) => { log = []; ev = []; let r;
  try { r = await Promise.race([sim.run({ reactions: "apply", guests: false, startingZp: 0, pace: "fast", maxRounds: 2, expectedRounds: 2, enemies: [{ uuid: hound.uuid, quantity: 1 }], party: [A.uuid], ...extra }), wait(150000).then(() => "TIMEOUT")]); } catch (e) { log.push("THROW " + String(e?.stack ?? e).slice(0, 500)); }
  return (out.fights[label] = { res: typeof r === "string" ? r : r?.outcome, ev: [...ev], log: [...log] }); };
const att = (A) => [{ caster: A.uuid, skill: "Attack", targets: "enemy" }];

const U = await mk("UG Bare");
let f = await fight("unarmed", U, { scripts: att(U) });
ok("bare hands attack in a fight", f.ev.some((e) => /Unarmed Strike/.test(e)), f);
const R = await mk("UG Rocket"); const rk = await add(R, "5CjAC78JMmlcO744"); await equip(R, rk, null);
f = await fight("rocket", R, { scripts: att(R) });
ok("Rocket Punch attack", f.ev.some((e) => /act UG Rocket.*Rocket Punch/.test(e)), f);
ok("unequipped, hidden for the action, then back", f.ev.includes("hidden Rocket Punch=action") && f.ev.includes("hidden Rocket Punch=false") && f.ev.includes("equipped Rocket Punch=false"), f.ev);
const T = await mk("UG Mutant"); const th = await add(T, "7Qc6YoHblezkuamj"); await add(T, "Usk1AJGhBbHVbEVf", 3); await add(T, "QKEsByx8YcbNIhlE"); await equip(T, th, null);
f = await fight("mutant", T, { scripts: att(T) });
ok("Akromorphosis offered at turn start and applied", f.ev.some((e) => /^\+ Akromorphosis: /.test(e)), f);
ok("it ends by the next turn", f.ev.some((e) => /^- Akromorphosis: /.test(e)), f.ev);
console.log = oL; console.warn = oW; console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 12);
return out;
