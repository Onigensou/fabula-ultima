// Vertigo is cleansed by a camp Rest on EVERY scene (12-19: it survived a Rest,
// because the party rests on the camp scene and the old clear only looked at
// the viewed scene). Runner only:
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-a4-rest --port 30151 --eval checks/vertigo-rest.js --dump results/vertigo-rest.json
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const DP = globalThis.DungeonPathing;
const V = DP?.Vertigo;
ok("api present", !!V?.clearEverywhereAsGM && !!V?.readState);

const flag = { movesRemaining: 4, maxMoves: 5, sourceTileId: null, sawBlind: true };
const viewed = canvas?.scene ?? game.scenes.contents[0];
const dungeon = await Scene.create({ name: "Vertigo Test Dungeon", width: 1000, height: 1000 });
for (const s of [viewed, dungeon]) await s.setFlag(NS, "dungeonPathing.vertigo", flag);
ok("setup: both scenes afflicted", !!V.readState(viewed) && !!V.readState(game.scenes.get(dungeon.id)));

// 1. the rest hook clears every scene
Hooks.callAll("fabula.restPerformed", []);
for (let i = 0; i < 40 && (V.readState(viewed) || V.readState(game.scenes.get(dungeon.id))); i++) await wait(100);
ok("rest: viewed scene cleared", !V.readState(viewed));
ok("rest: off-screen dungeon cleared", !V.readState(game.scenes.get(dungeon.id)));

// 2. a cleanse on another scene: Blind leaves the last party member → cleared everywhere
await dungeon.setFlag(NS, "dungeonPathing.vertigo", flag);
const party = await DP.TileEffectEngine?.resolvePartyMembers?.() ?? [];
ok("party resolved", party.length > 0, party.map((a) => a.name));
const m = party[0];
if (m) {
  const [eff] = await m.createEmbeddedDocuments("ActiveEffect", [{ name: "Blind", statuses: ["7FLtIUvENcYDAJKC"] }]);
  await wait(200);
  ok("cleanse: still afflicted while Blind", !!V.readState(game.scenes.get(dungeon.id)));
  await eff.delete();
  for (let i = 0; i < 40 && V.readState(game.scenes.get(dungeon.id)); i++) await wait(100);
  ok("cleanse: off-screen dungeon cleared", !V.readState(game.scenes.get(dungeon.id)));
}

// 3. the real Rest path fires the hook (RestAPI.perform)
await dungeon.setFlag(NS, "dungeonPathing.vertigo", flag);
try { await CampSystem.RestAPI.perform(); } catch (e) { out.errors.push(String(e)); }
for (let i = 0; i < 40 && V.readState(game.scenes.get(dungeon.id)); i++) await wait(100);
ok("RestAPI.perform clears Vertigo", !V.readState(game.scenes.get(dungeon.id)));

out.pass = out.fails.length === 0;
return out;
