// Event "Starts: GM only" (startMode "gm"): a red "!" on GM clients only, and a
// player's request is refused. Runner only (GM client; the player side is the
// scan rule, covered by event-kit.test.mjs canSeeStartButton):
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-a4-rest --port 30151 --eval checks/event-gm-button.js --dump results/event-gm-button.json
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const ES = window.oni.EventSystem;
const SCOPE = ES.Constants.FLAG_SCOPE;
const Core = ES.Core;
ok("core running", !!Core?.running);

// the party token = a token of the DB party actor (how a GM resolves the party)
const dbActor = (await globalThis.FUCompanion.api.getCurrentGameDb())?.db;
let party = canvas.tokens.placeables.find((t) => t.actor?.id === dbActor?.id);
if (!party) {
  const [td] = await canvas.scene.createEmbeddedDocuments("Token", [{ name: dbActor.name, actorId: dbActor.id, x: 400, y: 400 }]);
  await wait(300);
  party = canvas.tokens.get(td.id);
}
ok("party token", !!party, party?.name);

const rows = [{ type: "wait", seconds: 0.1, id: "gmbtnwait0000001" }];
const [tile] = await canvas.scene.createEmbeddedDocuments("Tile", [{
  x: party.document.x, y: party.document.y, width: 100, height: 100,
  texture: { src: "icons/svg/hazard.svg" },
  flags: { [SCOPE]: { isEventTile: true, startMode: "gm", onceOnly: false, lockMovement: false, proximityPx: 400, eventRows: rows } },
}]);
await wait(300);
ok("readEventData keeps gm", Core.readEventData(tile).startMode === "gm", Core.readEventData(tile).startMode);

await Core.scan("test");
await wait(300);
const btn = Core.ui?.examine?.el;
ok("GM sees the ! for it", Core.getActiveCandidate()?.tileId === tile.id, Core.getActiveCandidate());
ok("button is red (is-gm)", !!btn?.classList.contains("is-gm"), btn?.className);
ok("title says GM only", /^GM only/.test(btn?.title ?? ""), btn?.title);

// a player's request (forged / stale) is refused on the GM
const player = game.users.find((u) => !u.isGM);
const sent = [];
const origEmit = game.socket.emit.bind(game.socket);
game.socket.emit = (ch, msg, ...rest) => { sent.push(msg); return origEmit(ch, msg, ...rest); };
const origInteractor = ES.Flow?.isUserInteractor;
if (ES.Flow) ES.Flow.isUserInteractor = async () => true;   // the player holds the controller
await Core._socketFn({ type: "ONI_EVENT_EXECUTE_REQ_V1", payload: { sceneId: canvas.scene.id, tileId: tile.id, requesterId: player?.id } });
if (ES.Flow) ES.Flow.isUserInteractor = origInteractor;
game.socket.emit = origEmit;
const refused = sent.find((m) => m?.payload?.refused);
ok("player request refused gmOnly", refused?.payload?.refused === "gmOnly", sent.map((m) => m?.type + ":" + (m?.payload?.refused ?? "")));

// the GM's own press starts it
let started = false;
const hk = Hooks.on("oniEventStarted", () => { started = true; });
const before = ES.Flow?.state?.active?.size ?? 0;
const p = Core.requestExecute(tile.id);
for (let i = 0; i < 20 && !started && (ES.Flow?.state?.active?.size ?? 0) === before; i++) await wait(50);
ok("GM press starts it", started || (ES.Flow?.state?.active?.size ?? 0) > before);
await p; await wait(500);
Hooks.off("oniEventStarted", hk);

// a plain button event keeps the white "!"
await tile.update({ [`flags.${SCOPE}.startMode`]: "button" });
await wait(200);
await Core.scan("test2");
await wait(300);
ok("button event: not red", Core.getActiveCandidate()?.tileId === tile.id && !Core.ui?.examine?.el?.classList.contains("is-gm"), Core.ui?.examine?.el?.className);

await tile.delete();
out.pass = out.fails.length === 0;
return out;
