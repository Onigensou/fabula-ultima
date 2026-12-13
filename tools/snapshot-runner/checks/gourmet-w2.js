// Gourmet wave 2 — Traveling Cook: a REAL Travel Roll (TravelRoll.performRoll) gives [SL × 2] ingredients through the
// store's open "travel" op; a roll and its reroll count once; the gain toast renders. Runner only (GM client).
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30323 --code <ref> --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], lines: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oL = console.log, oE = console.error;
console.log = (...a) => { try { const s = a.map(String).join(" "); if (/Gourmet|TravelRoll|Travel Roll/.test(s)) out.lines.push(s.slice(0, 240)); } catch {} return oL(...a); };
console.error = (...a) => { try { out.errors.push(a.map(String).join(" ").slice(0, 240)); } catch {} return oE(...a); };
try {
for (let i = 0; i < 240 && !FUCompanion.api.gourmet; i++) await wait(250);
await wait(1500);
await (await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`)).migrate(game, () => {});
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche");
const master = game.items.get("0Vih9E0FXoykGEf7");
if (!cook.items.getName("Cooking")) { const d = master.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); await wait(800); }
const tc = game.items.find((i) => i.name === "Traveling Cook" && !i.parent);
ok("world has Traveling Cook", !!tc, null);
if (!cook.items.getName("Traveling Cook")) { const d = tc.toObject(); delete d._id; d.system.props.level = 2; await cook.createEmbeddedDocuments("Item", [d]); await wait(500); }
else await cook.items.getName("Traveling Cook").update({ "system.props.level": 2 });
out.skills = G.skillsOf(cook);
ok("Traveling Cook reads SL 2", out.skills.travel === 2, out.skills);
// the party: is the cook a member? (the hook asks for party members only)
const members = await TravelRoll.resolvePartyMembers();
out.members = members.map((a) => a.name);
ok("cook is in the party", members.some((a) => a.id === cook.id), out.members);

const base = { ...G.rules.emptyState(), started: true, pantry: { bitter: 1, salty: 1, sour: 1, sweet: 1, umami: 1, pick: 0 } };
await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(base) }); await wait(200);
const held = () => G.rules.heldOf(G.stateOf(cook));
const gains = [];
const h = Hooks.on("updateActor", (a, _d, o) => { if (a.id === cook.id && o?.fuGourmetGain) gains.push(o.fuGourmetGain); });

// 1. a real Travel Roll
const before = held();
await TravelRoll.performRoll(canvas?.scene ?? game.scenes.active);
for (let i = 0; i < 40 && !gains.length; i++) await wait(150);
ok("roll 1: +4 ingredients (SL 2 × 2)", held() - before === 4, { before, after: held(), gains });
ok("roll 1: gain carries why=travel for the toast", gains[0]?.why === "travel" && gains[0]?.got?.length === 4, gains[0]);
// 2. the same roll heard twice (a second client, a reroll) counts once
const r2 = await G.op(cook, "travel", {});
ok("a second ask right away is refused (one per roll)", r2?.ok === false && r2.reason === "already", r2);
// 3. the next roll, later, gives again
await wait(5200);
const b3 = held();
await TravelRoll.performRoll(canvas?.scene ?? game.scenes.active);
for (let i = 0; i < 40 && gains.length < 2; i++) await wait(150);
ok("roll 2 (5 s later): +4 again", held() - b3 === 4, { b3, after: held() });
// 4. no Traveling Cook = nothing
await cook.items.getName("Traveling Cook").update({ "system.props.level": 0 });
const r4 = await G.op(cook, "travel", {});
out.r4 = r4; out.skills0 = G.skillsOf(cook);
// 5. the toast draws (the hook shows it to owning players; render it here directly)
const el = G.showGainToast({ name: "Blanche", got: ["sweet", "sweet", "bitter", "pick"], lost: 1, why: "travel" });
await wait(700);
ok("toast drew 3 jars + lost note", el?.querySelectorAll(".jar").length === 3 && /1 lost/.test(el.textContent) && /Traveling Cook/.test(el.textContent), el?.outerHTML?.slice(0, 400));
Hooks.off("updateActor", h);
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
console.log = oL; console.error = oE;
out.errors = [...new Set(out.errors)].slice(0, 20); out.lines = out.lines.slice(0, 60);
return out;
