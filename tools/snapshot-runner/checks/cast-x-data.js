// Cast X migration and the creature_starts_casting hook.
const NS = "fabula-ultima-companion"; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 400 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(20000);
const M = await import(`/modules/${NS}/data-migrations/2026-12-01-cast-x-system.js`);
const before = game.journal.get("1jxZfHZ3dh5grylN")?.name;
const r1 = await M.migrate(game, () => {}); const r2 = await M.migrate(game, () => {});
ok("second run changes nothing", r2.summary === "already canon", { before, r1, r2 });
ok("journal", game.journal.get("1jxZfHZ3dh5grylN").name === "Cast" && /goes off when its bar fills/.test(game.journal.get("1jxZfHZ3dh5grylN").pages.contents[0].text.content) && /<img/.test(game.journal.get("1jxZfHZ3dh5grylN").pages.contents[0].text.content));
ok("status", game.items.get("XVOWOq9oUmEECGrU").effects.get("LHEX0HGXQNLxQxTF").name === "Casting");
const find = (n, t, o = []) => { if (n && typeof n === "object") { if (t(n)) o.push(n); Object.values(n).forEach((v) => find(v, t, o)); } return o; };
const tp = game.items.get("j0F5Msw5RZ8aIB3j").toObject(false).system;
ok("one cast_time field", find(tp, (n) => n.key === "cast_time" && n.type).length === 1);
ok("trigger option in both templates", ["j0F5Msw5RZ8aIB3j", "ZoiV53VaLzeRsEps"].every((id) => find(game.items.get(id).toObject(false).system, (n) => n.key === "reaction_trigger" && Array.isArray(n.options)).every((n) => n.options.filter((o) => o.key === "creature_starts_casting").length === 1)));
const T = await import(`/modules/${NS}/scripts/battle-director/director-triggers.js`);
ok("phase declared", T.phaseOf?.("creature_starts_casting") === "post-resolve", T.phaseOf?.("creature_starts_casting"));
// template survives a reload with cast_time kept
const hina = game.actors.getName("Hina"); const sp = [...hina.items].find((i) => String(i.system.props.skill_type).toLowerCase() === "spell");
await sp.update({ "system.props.cast_time": "10" });
try { await sp.templateSystem?.reloadTemplate?.(); } catch (e) { out.errors.push(String(e).slice(0, 200)); }
ok("cast_time kept on template reload", String(hina.items.get(sp.id).system.props.cast_time) === "10", hina.items.get(sp.id).system.props.cast_time);
// an enemy-side observer reacts to the declare: grant MP via a reaction row on Blanche
return out;
