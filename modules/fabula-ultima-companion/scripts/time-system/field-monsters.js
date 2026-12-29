// ============================================================================
// Field monsters — runtime (games with "symbolEncounters": Mistilteinn).
//
// Authoring:
//   • content/field-groups.json (world; the M2 map builder writes its FG_M2_* groups here):
//       { "groups": { "FG_M2_01": { "name": "Grain Thieves", "level": 1, "pattern": "stalker",
//                                   "members": [{ "actor": "Wolf", "qty": 2 }],
//                                   "battleMap": "Training Ground", "bgm": "",
//                                   "when": { "weather": ["rain","storm"] } } } }   (optional: weather / periods / fog)
//       r3 group keys: "instant": true (chases the moment it sees you, no pause),
//                      "respawn": "ordinary" | "uncommon" | "elite" | "guardian",
//                      "hidden": true (never on the minimap), "leader": actor name for the map sprite.
//   • content/field-areas.json (world, r3; field monster session's own file):
//       { "groups": { <new groups, or keys merged onto field-groups.json groups> },
//         "tables": { "R05_WEST": [{ "group": "FG_R05_WOLVES", "w": 3, "when"?: {...} }] },
//         "areas":  { "<scene name>": { "zones": [{ "at": [x,y], "territory": 6, "detect": 4.5, "table": "R05_WEST", "label": "Western field" }],
//                                       "avoid": [[x,y], ...] } } }        (squares; avoid = entrances/exits)
//     A scene with an area gets groups that fade in around the walking party (Tales-style),
//     next to its fixed tokens ("spawn mode Both", Oni r2 pick).
//   • A token on an exploration map, showing the group's leader, with
//       flags.fabula-ultima-companion.fieldMonster = { group: "FG_M2_01",
//         territory: 8, detect: 5, pattern?: "charger", cone?: 100,
//         home?: {x,y}, route?: [{x,y},...] }   (squares; route/home in px centres)
//
// The primary GM runs every monster (M2_SYSTEMS §2.7): a 10 Hz think/move loop
// on the GM's current exploration scene, writing each moving token about five
// times a second with a matching animation so every client sees a smooth walk.
// Contact: a 120 ms hit-stop + flash, then that group's battle (no prompt).
// Win → a fixed token is gone until its respawn tier says so; an around-you group is gone for good.
// Escape → the monster is stunned for a moment. During the safety window (map load,
// after an event or a battle) monsters cannot see the party.
// While a monster is chasing, the Pocket Watch refuses to skip time.
// Every client: FU.Field.symbols() (minimap dots, read from the mirrored tokens).
// ============================================================================

import * as F from "./field-core.js";
import { replaceFlagData } from "./flag-write.js";
import { showTutorialToEveryone } from "../system-tutorial/system-tutorial.js";

const MOD = "fabula-ultima-companion";
const FLAG = "fieldMonsters";          // party actor: { defeated: { "<sceneId>|<tokenId>": { at, pending, day, tier } } }
const TUT_FLAG = "fieldTutorialSeen";  // party actor: the Field Monsters card was shown
const TUT_ID = "field-monsters";
const SETTING = "fieldEncounters";     // world: normal | fewer | none
const SOCKET = `module.${MOD}`;
const MSG = "FU_FIELD_V1";
const TICK_MS = 100;
const FLUSH_MS = 200;                  // how often a moving token is written
const GRACE_MS = 3000;                 // after an escaped battle the party can't be touched
const CONTACT_MS = 120;                // hit-stop before the shatter
const CUE_COOLDOWN_MS = 2000;
const TINK = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/SFX_TINK.wav"; // notice cue (Oni r1 pick)
const S = { on: false, groups: {}, tables: {}, areas: {}, brains: new Map(), sceneId: null, timer: null, battle: false, graceUntil: 0, lastP: null, partyAvg: NaN, partyAvgAt: 0, respawnBusy: false,
  stunNext: new Map(), // tokenId -> Date.now() expiry: an escaped group starts stunned when the field map loads again
  walkAcc: 0, ambBusy: false, fadeIn: new Map(), leaving: new Map(), cueAt: -1e9, tutBusy: false };

const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user.isGM && game.users.activeGM?.id === game.user.id);
const sceneMode = (s) => s?.flags?.[MOD]?.oniFabula?.general?.sceneMode ?? "none";
const fm = (doc) => doc?.flags?.[MOD]?.fieldMonster ?? null;
const partyActor = () => window.oni?.GameState?.partyActor?.() ?? null;
const defeatedMap = () => partyActor()?.flags?.[MOD]?.[FLAG]?.defeated ?? {};
// "|" not ".": Foundry expands dotted keys inside flag updates into nested objects.
const key = (sceneId, tokenId) => `${sceneId}|${tokenId}`;
const drawnCenter = (t) => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 });
const docCenter = (t) => ({ x: t.document.x + t.w / 2, y: t.document.y + t.h / 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const encounters = () => { try { return game.settings.get(MOD, SETTING) ?? "normal"; } catch { return "normal"; } };
const areaFor = (scene) => (scene ? (S.areas[scene.name] ?? S.areas[scene.id] ?? null) : null);
const sqPx = (v, grid) => v * grid;

function partyToken() {
  const id = partyActor()?.id;
  const toks = canvas.tokens?.placeables ?? [];
  return (id ? toks.find((t) => t.document?.actorId === id) : null) ?? toks.find((t) => t.actor?.system?.props?.isParty_boolean === true) ?? null;
}

async function refreshPartyLevel(now) {
  if (now - S.partyAvgAt < 5000) return;
  S.partyAvgAt = now;
  try {
    const p = partyActor()?.system?.props ?? {};
    const lv = [1, 2, 3, 4].map((i) => {
      const id = String(p[`member_id_${i}`] ?? "").replace(/^Actor\./, "");
      return id ? (game.actors.get(id)?.system?.props?.level ?? p[`member_level_${i}`]) : null;
    });
    S.partyAvg = F.averageLevel(lv);
  } catch { S.partyAvg = NaN; }
}

const blockedSight = (a, b) => { try { return !!CONFIG.Canvas.polygonBackends.sight.testCollision(a, b, { type: "sight", mode: "any" }); } catch { return false; } };
const blockedMove = (a, b) => { try { return !!CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any" }); } catch { return false; } };

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const u = L ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}
function brainFor(t, now) {
  let b = S.brains.get(t.id);
  if (b) return b;
  const f = fm(t.document) ?? {};
  const g = S.groups[f.group] ?? {};
  const pattern = F.PATTERNS.includes(f.pattern) ? f.pattern : (F.PATTERNS.includes(g.pattern) ? g.pattern : "stalker");
  const c = docCenter(t);
  const stun = (S.stunNext.get(t.id) ?? 0) > Date.now();
  S.stunNext.delete(t.id);
  b = {
    id: t.id, group: f.group, pattern, state: stun ? "stunned" : (pattern === "patroller" ? "patrol" : "idle"), t: now,
    home: f.home ?? c, pos: c, facing: { x: 1, y: 0 }, route: Array.isArray(f.route) && f.route.length > 1 ? f.route : null, routeS: 0,
    territory: Number(f.territory) || 8, detect: Number(f.detect) || 5, cone: pattern === "patroller" ? (Number(f.cone) || F.TUNE.patroller.coneDeg) : 0,
    instant: !!(f.instant ?? g.instant), ambient: !!f.ambient,
    lastFlush: 0, flushFrom: c, mirrored: t.document.flags?.[MOD]?.fieldState ?? null,
  };
  S.brains.set(t.id, b);
  return b;
}

async function emote(tokenId, id) {
  try { await globalThis.__ONI_EMOTE_API__?.playEmote?.({ emoteId: id, tokenId, requestSource: "FieldMonster", replaceExisting: true }); } catch { /* decoration */ }
}

/** The notice sound (Tink), on every screen; at most once every 2 s however many groups notice. */
function noticeCue() {
  const now = performance.now();
  if (now - S.cueAt < CUE_COOLDOWN_MS) return;
  S.cueAt = now;
  try { foundry.audio.AudioHelper.play({ src: TINK, volume: 0.6, autoplay: true, loop: false }, true); } catch { /* audio locked */ }
}

/** Contact emphasis: a short white flash on every screen looking at the field. */
function flashLocal(sceneId) {
  if (sceneId && canvas?.scene?.id !== sceneId) return;
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;inset:0;background:#fff;opacity:.55;pointer-events:none;z-index:100000;transition:none";
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.transition = `opacity ${CONTACT_MS}ms`; el.style.opacity = "0"; });
  setTimeout(() => el.remove(), CONTACT_MS + 200);
}

async function flush(t, b, now, force = false) {
  const moved = Math.hypot(b.pos.x - b.flushFrom.x, b.pos.y - b.flushFrom.y);
  const stateDirty = b.mirrored !== b.state;
  if ((moved < 2 && !stateDirty) || (!force && !stateDirty && now - b.lastFlush < FLUSH_MS)) return;
  const upd = {};
  if (stateDirty) { upd[`flags.${MOD}.fieldState`] = b.state; b.mirrored = b.state; } // minimap: FU.Field.symbols() on every client
  if (moved >= 2) {
    const dur = Math.max(80, Math.min(400, now - b.lastFlush));
    b.lastFlush = now; b.flushFrom = { ...b.pos };
    upd.x = Math.round(b.pos.x - t.w / 2); upd.y = Math.round(b.pos.y - t.h / 2);
    try { await t.document.update(upd, { animate: true, animation: { duration: dur }, fuField: true }); } catch { /* token gone */ }
  } else {
    try { await t.document.update(upd, { animate: false, fuField: true }); } catch { /* token gone */ }
  }
}

async function tick() {
  if (!S.on || S.battle || S.tutBusy || !canvas?.ready) return;
  // Playtest Console "field encounters off" (Mistilteinn GM only; absent anywhere else): monsters stand still.
  if (window.oni?.PlaytestHooks?.encountersOff?.() === true) return;
  const scene = canvas.scene;
  if (sceneMode(scene) !== "exploration") return;
  if (scene.id !== S.sceneId) { S.sceneId = scene.id; S.brains.clear(); S.lastP = null; S.walkAcc = 0; }
  if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.isRunning?.()) return;
  // Everyone freezes while an event plays (talk, examine, cutscene); a short grace after it ends.
  if (window.oni?.EventSystem?.Flow?.state?.running?.size > 0) { S.inEvent = true; return; }
  if (S.inEvent) { S.inEvent = false; S.graceUntil = Math.max(S.graceUntil, performance.now() + GRACE_MS); S.lastP = null; }
  const area = areaFor(scene);
  const monsters = canvas.tokens.placeables.filter((t) => fm(t.document)?.group && !t.document.hidden);
  S.tickN = ((S.tickN ?? 0) + 1) % 20;
  if (S.tickN === 0) respawnCheck(); // every 2 s: groups due back once the party steps away
  if (!monsters.length && !area) return;
  const pt = partyToken(); if (!pt) return;
  // first field map with monsters: the one-time tutorial card (the field waits for it)
  const pa = partyActor();
  if (pa && !pa.getFlag?.(MOD, TUT_FLAG) && globalThis.FU?.GameProfile?.is?.("mistilteinn")) { showFieldTutorial(); return; }
  const now = performance.now();
  refreshPartyLevel(now);
  const grid = canvas.dimensions.size;
  const pPos = drawnCenter(pt);
  const partyMove = S.lastP ? { x: pPos.x - S.lastP.x, y: pPos.y - S.lastP.y } : { x: 0, y: 0 };
  S.lastP = pPos;
  const dt = TICK_MS / 1000;
  // r3: during the safety window (map load, after an event or a battle) monsters cannot see the party,
  // else a chaser parks on the party and the battle is certain the moment the window ends.
  const blind = now < S.graceUntil;

  if (area) ambientTick(scene, area, monsters, pPos, partyMove, now, dt, grid);

  for (const t of monsters) {
    if ((S.fadeIn.get(t.id) ?? 0) > now || S.leaving.has(t.id)) continue; // still fading in / out
    const b = brainFor(t, now);
    const g = S.groups[b.group] ?? {};
    const los = !blockedSight(b.pos, pPos);
    const see = !blind && F.canSee({ mPos: b.pos, facing: b.facing, pPos, radiusPx: b.detect * grid, coneDeg: b.state === "chase" ? 0 : b.cone, los });
    const inTerr = Math.hypot(pPos.x - b.home.x, pPos.y - b.home.y) <= b.territory * grid;
    const flee = F.shouldFlee(S.partyAvg, Number(g.level));
    const before = b.state, beforeCharge = b.charge?.phase;
    const wish = F.think(b, { now, pPos, see: see || (!blind && (b.state === "chase" || b.state === "flee") && los), partyInTerritory: inTerr, flee, dt }, grid);
    if (wish.emote) { emote(t.id, wish.emote); if (wish.emote === "Exc") noticeCue(); }
    if (b.charge?.phase === "windup" && beforeCharge !== "windup") emote(t.id, "Ang");

    // move with wall sliding
    b.blocked = false;
    const prev = { ...b.pos };
    const a = F.advance(b.pos, wish.goal, wish.speedSq, dt, grid);
    if (a.moved > 0) {
      let next = a.pos;
      if (blockedMove(b.pos, next)) {
        const tryX = { x: next.x, y: b.pos.y }, tryY = { x: b.pos.x, y: next.y };
        next = !blockedMove(b.pos, tryX) ? tryX : (!blockedMove(b.pos, tryY) ? tryY : null);
      }
      if (next) {
        // stay on the map: a fleeing group runs to the edge, not off it
        const r = canvas.dimensions.sceneRect, m = Math.min(t.w, t.h) / 2;
        next = { x: Math.min(Math.max(next.x, r.x + m), r.x + r.width - m), y: Math.min(Math.max(next.y, r.y + m), r.y + r.height - m) };
        if (next.x === b.pos.x && next.y === b.pos.y) b.blocked = true;
        b.pos = next; if (a.facing) b.facing = a.facing;
      } else b.blocked = true;
    }
    flush(t, b, now, before !== b.state);

    // contact
    if (now < S.graceUntil || b.state === "stunned") continue;
    const reach = (Math.min(t.w, t.h) + Math.min(pt.w, pt.h)) / 2 * 0.72;
    // swept: a dashing charger covers ~1 square per tick and must not skip through the party
    if (segDist(pPos, prev, b.pos) <= reach) {
      const engagement = F.engagementFor({ mPos: b.pos, mFacing: b.facing, mState: b.state, pPos, partyMove });
      contact(t, b, engagement);
      return;
    }
  }
}

// ── r3: groups that fade in around the walking party ─────────────────────────
function ambientTick(scene, area, monsters, pPos, partyMove, now, dt, grid) {
  const A = F.TUNE.ambient;
  const amb = monsters.filter((t) => fm(t.document)?.ambient);
  const calm = (t) => { const st = S.brains.get(t.id)?.state ?? "idle"; return st === "idle" || st === "patrol" || st === "giveup"; };
  // far behind and not after you → fade out; Encounters: None → every calm one fades out
  const none = encounters() === "none";
  for (const t of amb) {
    if (S.leaving.has(t.id) || (S.fadeIn.get(t.id) ?? 0) > now) continue;
    const far = Math.hypot(t.center.x - pPos.x, t.center.y - pPos.y) > A.despawnSq * grid;
    if (calm(t) && (far || none)) fadeOut(t.document);
  }
  const walking = Math.hypot(partyMove.x, partyMove.y) > 2;
  if (walking) S.walkAcc += dt;
  const rate = F.encounterRate(encounters());
  const live = amb.filter((t) => !S.leaving.has(t.id)).length;
  if (S.ambBusy || S.walkAcc < rate.everyS || live >= rate.cap) return;
  const zones = area.zones ?? [];
  if (!zones.length) return;
  const r = canvas.dimensions.sceneRect, pad = grid * 0.6;
  const avoid = (area.avoid ?? []).map(([x, y]) => ({ x: sqPx(x, grid), y: sqPx(y, grid) }));
  const ok = (x, y) => {
    if (x < r.x + pad || y < r.y + pad || x > r.x + r.width - pad || y > r.y + r.height - pad) return false;
    if (blockedMove(pPos, { x, y })) return false;                                              // behind a wall / inside a building
    if (monsters.some((m) => Math.hypot(m.center.x - x, m.center.y - y) < A.gapSq * grid)) return false;
    if (avoid.some((e) => Math.hypot(e.x - x, e.y - y) < A.entranceSq * grid)) return false;      // never on an entrance
    return true;
  };
  const spot = F.pickAmbientSpot({ pPos, heading: walking ? partyMove : null, grid, ok });
  if (!spot) return;
  let zone = zones[0], best = Infinity;
  for (const z of zones) { const d = Math.hypot(sqPx(z.at[0], grid) - spot.x, sqPx(z.at[1], grid) - spot.y); if (d < best) { best = d; zone = z; } }
  const group = F.rollTable(S.tables[zone.table], globalThis.FU?.Time?.context?.() ?? null);
  if (!group || !S.groups[group]) return;
  S.walkAcc = 0;
  S.ambBusy = true;
  spawnAmbient(scene, group, spot, zone, grid).catch((e) => console.warn("[FU.Field] spawn failed", e)).finally(() => { S.ambBusy = false; });
}

async function spawnAmbient(scene, groupId, spot, zone, grid) {
  const g = S.groups[groupId];
  const leader = actorByName(g.leader ?? g.members?.[0]?.actor);
  if (!leader) { console.warn("[FU.Field] no leader actor for", groupId); return; }
  const proto = (await leader.getTokenDocument()).toObject();
  const w = (Number(g.size) || proto.width || 1) * grid, h = (Number(g.size) || proto.height || 1) * grid;
  const pattern = F.PATTERNS.includes(g.pattern) ? g.pattern : "stalker";
  const k = 1.2 * grid;
  const route = pattern === "patroller" ? [[-k, -k], [k, -k], [k, k], [-k, k]].map(([dx, dy]) => ({ x: spot.x + dx, y: spot.y + dy })) : undefined;
  const doc = {
    ...proto, name: g.name ?? leader.name, actorId: leader.id, actorLink: false,
    x: Math.round(spot.x - w / 2), y: Math.round(spot.y - h / 2), width: w / grid, height: h / grid,
    alpha: 0, hidden: false, displayName: 0, appendNumber: false, prependAdjective: false,
    flags: { ...(proto.flags ?? {}), [MOD]: { ...(proto.flags?.[MOD] ?? {}), keepName: g.name ?? leader.name,
      fieldMonster: { group: groupId, territory: Number(zone.territory) || 6, detect: Number(zone.detect) || 4.5, ambient: true, zone: zone.label ?? zone.table, ...(route ? { route } : {}) },
      fieldBorn: Date.now() } },
  };
  delete doc._id;
  const [made] = await scene.createEmbeddedDocuments("Token", [doc], { fuField: true });
  if (!made) return;
  S.fadeIn.set(made.id, performance.now() + F.TUNE.ambient.fadeMs);
  await made.update({ alpha: 1 }, { animate: true, animation: { duration: F.TUNE.ambient.fadeMs }, fuField: true });
  console.log(`[FU.Field] ${g.name ?? groupId} fades in near the party (${zone.label ?? zone.table}, ${spot.distSq.toFixed(1)} sq)`);
}

async function fadeOut(doc) {
  if (!doc || S.leaving.has(doc.id)) return;
  S.leaving.set(doc.id, performance.now());
  S.brains.delete(doc.id);
  try { await doc.update({ alpha: 0, [`flags.${MOD}.fieldFading`]: true }, { animate: true, animation: { duration: F.TUNE.ambient.fadeMs }, fuField: true }); } catch { /* gone */ }
  await sleep(F.TUNE.ambient.fadeMs + 50);
  try { if (doc.parent?.tokens?.get(doc.id)) await doc.delete({ fuField: true }); } catch { /* gone */ }
  S.leaving.delete(doc.id); S.fadeIn.delete(doc.id);
}

/** Around-you groups belong to one visit: clear them from every scene but `keepSceneId` (and a field scene with a battle out). */
async function clearAmbient(keepSceneId) {
  if (!S.on || !isPrimary()) return;
  const keep = new Set([keepSceneId, S.pendingTag?.sceneId].filter(Boolean));
  for (const sc of game.scenes) {
    if (keep.has(sc.id)) continue;
    const ids = sc.tokens.filter((t) => fm(t)?.ambient).map((t) => t.id);
    if (!ids.length) continue;
    for (const id of ids) { S.brains.delete(id); S.fadeIn.delete(id); S.leaving.delete(id); }
    try { await sc.deleteEmbeddedDocuments("Token", ids, { fuField: true }); } catch (e) { console.warn("[FU.Field] clear around-you groups", e); }
  }
}

// ── tutorial ─────────────────────────────────────────────────────────────────
async function showFieldTutorial() {
  if (S.tutBusy) return;
  S.tutBusy = true;
  try {
    let waitFor = null;
    try { const ctl = await globalThis.FUCompanion?.api?.MovementControl?.getCurrentControllerUser?.(); waitFor = ctl?.id ?? ctl?.userId ?? null; } catch { /* GM's card counts */ }
    const shown = showTutorialToEveryone(TUT_ID, { waitFor });
    await Promise.race([shown, sleep(10 * 60 * 1000)]);
    await partyActor()?.setFlag?.(MOD, TUT_FLAG, true);
  } catch (e) { console.warn("[FU.Field] tutorial", e); }
  finally { S.tutBusy = false; S.graceUntil = performance.now() + GRACE_MS; S.lastP = null; }
}

// ── battle ───────────────────────────────────────────────────────────────────
function actorByName(name) {
  const want = String(name ?? "").trim().toLowerCase().replace(/^⭐️\s*/, "");
  return game.actors.find((a) => String(a.name ?? "").trim().toLowerCase().replace(/^⭐️\s*/, "") === want) ?? null;
}
function sceneByRef(ref) {
  const raw = String(ref ?? "").trim(); if (!raw) return null;
  return game.scenes.get(raw.replace(/^Scene\./, "")) ?? game.scenes.getName(raw) ?? null;
}

/** Contact: everything stops, a 120 ms hit-stop + flash on every screen, then the battle. */
async function contact(t, b, engagement) {
  S.battle = true;
  await flush(t, b, performance.now(), true);
  const sceneId = canvas.scene?.id;
  try { game.socket.emit(SOCKET, { type: MSG, kind: "flash", sceneId }); } catch { /* local only */ }
  flashLocal(sceneId);
  await sleep(CONTACT_MS);
  return startBattle(t, b, engagement);
}

async function startBattle(t, b, engagement) {
  const api = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const g = S.groups[b.group];
  if (!api?.start || !g) { console.warn("[FU.Field] cannot start battle", b.group); S.battle = false; S.graceUntil = performance.now() + GRACE_MS; return; }
  S.battle = true;
  const picks = (g.members ?? []).map((m) => ({ a: actorByName(m.actor), q: Math.max(1, Number(m.qty) || 1) }))
    .filter((x) => x.a).map((x) => ({ actorUuid: x.a.uuid, name: x.a.name, quantity: x.q, isNew: false }));
  const scene = canvas.scene;
  const battleScene = sceneByRef(g.battleMap) ?? sceneByRef(scene.flags?.[MOD]?.fieldBattleMap) ?? sceneByRef("Training Ground");
  const members = (await globalThis.DungeonPathing?.RandomBattle?._internals?.resolvePartyMembers?.()) ?? [];
  if (!picks.length || !battleScene || !members.length) {
    console.warn("[FU.Field] battle not started", { group: b.group, picks: picks.length, battleScene: !!battleScene, members: members.length });
    S.battle = false; S.graceUntil = performance.now() + GRACE_MS; return;
  }
  const tag = `field-${scene.id}-${t.id}-${Date.now()}`;
  S.pendingTag = { tag, sceneId: scene.id, tokenId: t.id, ambient: !!b.ambient, group: b.group };
  const payload = {
    context: { battleSceneUuid: battleScene.uuid, sourceSceneId: scene.id, sourceSceneUuid: scene.uuid, return: { enabled: true } },
    encounterPlan: { mode: "manual", manualPicks: picks },
    party: { members },
    battlePlan: { type: "default", isBoss: false, initiativeMode: "rolled", engagement },
    battleConfig: { bgm: g.bgm ?? "", battleSceneUuid: battleScene.uuid },
    options: { battleSystem: "director" },
    meta: { source: "field-monster", tag, sceneId: scene.id, group: b.group, engagement },
  };
  console.log(`[FU.Field] contact: ${g.name ?? b.group} (${engagement})`);
  try {
    const started = await api.start({ payload });
    if (!started) throw new Error("director refused");
  } catch (e) {
    console.warn("[FU.Field] battle start failed", e);
    S.battle = false; S.pendingTag = null; S.graceUntil = performance.now() + GRACE_MS;
  }
}

Hooks.on("fu.battleEnd", async (info) => {
  const p = S.pendingTag;
  if (!p || info?.meta?.tag !== p.tag) return;
  S.pendingTag = null;
  const now = performance.now();
  if (info.outcome === "victory") {
    const pa = partyActor();
    if (pa && isPrimary()) {
      const tok = game.scenes.get(p.sceneId)?.tokens?.get(p.tokenId);
      if (p.ambient) { try { await tok?.delete({ fuField: true }); } catch { /* gone */ } } // an around-you group is simply gone
      else {
        const day = globalThis.FU?.Time?.context?.()?.day ?? null;
        await writeDefeated({ ...defeatedMap(), [key(p.sceneId, p.tokenId)]: { at: Date.now(), pending: false, day, tier: S.groups[p.group]?.respawn ?? "ordinary" } });
        await tok?.update({ hidden: true }, { fuField: true });
      }
    }
  } else if (info.outcome === "escaped") {
    const b = S.brains.get(p.tokenId);
    if (b) { b.state = "stunned"; b.t = now; }
    S.stunNext.set(p.tokenId, Date.now() + 60000); // the return to the field map rebuilds every brain
  }
  S.graceUntil = now + GRACE_MS;
  S.lastP = null;
  setTimeout(() => { S.battle = false; }, 800);
});

// The battle was dropped because a save is being loaded: there is no result to wait for, and the
// monsters of the loaded map must be able to start a battle again. The monster itself comes from the save.
Hooks.on("fu-director-stopped", ({ reason } = {}) => {
  if (reason !== "save-load" || !(S.battle || S.pendingTag)) return;
  S.pendingTag = null; S.battle = false; S.lastP = null; S.graceUntil = performance.now() + GRACE_MS;
});

// ── respawn when time moves ──────────────────────────────────────────────────
async function writeDefeated(d) {
  const pa = partyActor(); if (!pa) return;
  await pa.update(replaceFlagData(pa, MOD, FLAG, Object.keys(d).length ? { defeated: d } : null), { fuTimeInternal: true });   // one gapless write (flag-write.js)
}
/** Time moved: every beaten group whose respawn tier allows it is due back (saved, so a reload keeps it).
 *  ordinary = next time move · uncommon = a later day · elite = two days later · guardian = never. */
async function respawnAll() {
  if (!isPrimary()) return;
  const d = defeatedMap();
  if (!Object.keys(d).length) return;
  const ctx = globalThis.FU?.Time?.context?.() ?? null;
  const next = Object.fromEntries(Object.entries(d).map(([k, v]) => {
    const o = typeof v === "object" ? v : { at: v };
    return [k, { ...o, pending: o.pending || F.respawnDue(o.tier, o, ctx) }];
  }));
  await writeDefeated(next);
  respawnCheck();
}
/** Bring back due groups at home, unless the party is standing near it. */
async function respawnCheck() {
  if (S.respawnBusy || !isPrimary()) return;
  const d = defeatedMap();
  const due = Object.entries(d).filter(([, v]) => v?.pending);
  if (!due.length) return;
  S.respawnBusy = true;
  try {
    const left = { ...d };
    const pt = canvas?.ready ? partyToken() : null;
    for (const [k] of due) {
      const [sid, tid] = k.split("|");
      const scene = game.scenes.get(sid);
      const tok = scene?.tokens?.get(tid);
      if (!tok) { delete left[k]; continue; }
      const grid = scene.grid?.size ?? 100;
      const f = fm(tok) ?? {};
      const w = (tok.width ?? 1) * grid, h = (tok.height ?? 1) * grid;
      const home = f.home ?? { x: tok.x + w / 2, y: tok.y + h / 2 };
      if (pt && canvas.scene?.id === sid) { const c = drawnCenter(pt); if (Math.hypot(c.x - home.x, c.y - home.y) < 3 * grid) continue; }
      delete left[k];
      S.brains.delete(tid);
      // a weather/time-gated group that is not out right now comes back "off" (gatedSync shows it later)
      const off = !F.groupActive(S.groups[f.group]?.when, globalThis.FU?.Time?.context?.());
      await tok.update({ hidden: off, x: Math.round(home.x - w / 2), y: Math.round(home.y - h / 2), [`flags.${MOD}.fieldOff`]: off, [`flags.${MOD}.fieldState`]: null }, { animate: false, fuField: true });
    }
    if (Object.keys(left).length !== Object.keys(d).length) await writeDefeated(left);
  } finally { S.respawnBusy = false; }
}

/** Groups with a `when` (field-groups.json) leave the map when it stops matching and walk back on when it matches again. */
async function gatedSync(scene = canvas?.scene) {
  if (!S.on || !isPrimary() || !scene) return;
  const ctx = globalThis.FU?.Time?.context?.(); if (!ctx) return;
  const d = defeatedMap(), updates = [];
  for (const tok of scene.tokens) {
    const f = fm(tok); if (!f?.group || f.ambient) continue;
    const when = S.groups[f.group]?.when; if (!when) continue;
    const on = F.groupActive(when, ctx), wasOff = tok.flags?.[MOD]?.fieldOff === true;
    if (d[key(scene.id, tok.id)]) continue; // beaten: the respawn decides
    if (!on && !tok.hidden) updates.push({ _id: tok.id, hidden: true, [`flags.${MOD}.fieldOff`]: true });
    else if (on && wasOff) {
      const grid = scene.grid?.size ?? 100, w = (tok.width ?? 1) * grid, h = (tok.height ?? 1) * grid;
      const home = f.home ?? { x: tok.x + w / 2, y: tok.y + h / 2 };
      updates.push({ _id: tok.id, hidden: false, x: Math.round(home.x - w / 2), y: Math.round(home.y - h / 2), [`flags.${MOD}.fieldOff`]: false });
    }
  }
  if (!updates.length) return;
  for (const u of updates) S.brains.delete(u._id);
  await scene.updateEmbeddedDocuments("Token", updates, { animate: false, fuField: true });
  console.log(`[FU.Field] gated groups: ${updates.map((u) => (u.hidden ? "-" : "+") + u._id).join(" ")}`);
}

// ── minimap (every client) ───────────────────────────────────────────────────
/** Read-only monster dots for the current scene, from the mirrored tokens (works on player screens). */
function symbols() {
  if (!canvas?.ready) return [];
  const now = Date.now(), fadeMs = F.TUNE.ambient.fadeMs;
  return canvas.tokens.placeables.filter((t) => fm(t.document)?.group).map((t) => {
    const f = fm(t.document), d = t.document, g = S.groups[f.group] ?? {};
    const pattern = F.PATTERNS.includes(f.pattern) ? f.pattern : (g.pattern ?? "stalker");
    const state = d.flags?.[MOD]?.fieldState ?? (pattern === "patroller" ? "patrol" : "idle");
    const born = Number(d.flags?.[MOD]?.fieldBorn) || 0;
    return {
      id: d.id, groupId: f.group, x: t.x + t.w / 2, y: t.y + t.h / 2, state, alert: F.isAlert(state),
      hidden: !!d.hidden || !!g.hidden || d.flags?.[MOD]?.fieldOff === true, ambient: !!f.ambient,
      fading: d.flags?.[MOD]?.fieldFading === true || (born > 0 && now - born < fadeMs) || (!!f.ambient && (d.alpha ?? 1) < 1),
    };
  });
}

// ── content + wiring ─────────────────────────────────────────────────────────
async function fetchJson(url) {
  const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function loadContent() {
  const base = `worlds/${game.world.id}/content`;
  try { S.groups = (await fetchJson(`${base}/field-groups.json`)).groups ?? {}; }
  catch (e) { console.warn(`[FU.Field] no ${base}/field-groups.json (${e.message})`); S.groups = {}; }
  try {
    const a = await fetchJson(`${base}/field-areas.json`);
    for (const [id, g] of Object.entries(a.groups ?? {})) S.groups[id] = { ...(S.groups[id] ?? {}), ...g };
    S.tables = a.tables ?? {}; S.areas = a.areas ?? {};
  } catch { S.tables = {}; S.areas = {}; } // optional: no around-you spawning
}

const chasing = () => [...S.brains.values()].some((b) => b.state === "chase" || b.state === "tired" || b.state === "notice" && !b.fleeing);

Hooks.once("init", () => {
  game.settings.register(MOD, SETTING, {
    name: "Field monsters: encounters",
    hint: "How many monsters appear around the party as it walks a field map (Mystery of Mistilteinn). Fixed monsters on the map stay either way.",
    scope: "world", config: true, type: String, default: "normal",
    choices: { normal: "Normal", fewer: "Fewer", none: "None (no monsters appear around you)" },
  });
});

Hooks.once("fuTimeReady", async () => {
  if (!globalThis.FU?.GameProfile?.feature?.("symbolEncounters")) return;
  await loadContent();
  S.on = true;
  setTimeout(() => gatedSync().catch(() => {}), 1500);
  globalThis.FU.Field = {
    get groups() { return S.groups; }, get tables() { return S.tables; }, get areas() { return S.areas; },
    brains: () => [...S.brains.values()].map((b) => ({ id: b.id, group: b.group, state: b.state, pattern: b.pattern, pos: { ...b.pos }, ambient: b.ambient })),
    symbols, encounters,
    /** GM / tests: fade in an around-you group at a canvas point (px) on the current scene. */
    spawnAt: (groupId, x, y, zone = {}) => spawnAmbient(canvas.scene, groupId, { x, y, distSq: 0 }, { territory: 6, detect: 4.5, label: "GM", ...zone }, canvas.dimensions.size),
    reloadContent: loadContent, respawnAll, gatedSync, clearAmbient, tune: F.TUNE, pending: () => S.pendingTag ?? null, partyLevel: () => S.partyAvg,
  };
  try { game.socket.on(SOCKET, (m) => { if (m?.type === MSG && m.kind === "flash") flashLocal(m.sceneId); }); } catch { /* no socket */ }
  if (game.user.isGM) S.timer = setInterval(() => { if (isPrimary()) tick().catch((e) => console.error("[FU.Field] tick", e)); }, TICK_MS);
  if (isPrimary() && canvas?.ready) clearAmbient(canvas.scene?.id).catch(() => {});
});
Hooks.on("fuTimeAdvanced", () => { if (S.on) respawnAll(); });
Hooks.on("fuTimeChanged", () => { if (S.on) gatedSync().catch((e) => console.error("[FU.Field] gatedSync", e)); });
// a fresh map load gets a short grace, so nobody is caught the instant the scene appears;
// around-you groups left on other maps are cleared (a battle's field map keeps its own)
Hooks.on("canvasReady", () => { S.brains.clear(); S.lastP = null; S.walkAcc = 0; S.graceUntil = Math.max(S.graceUntil, performance.now() + GRACE_MS);
  if (S.on) { gatedSync().catch((e) => console.error("[FU.Field] gatedSync", e)); clearAmbient(canvas.scene?.id).catch(() => {}); } });
// No skipping time with monsters on your heels.
Hooks.on("fuTimeCanAdvance", (info) => { if (S.on && chasing()) { info.reason = "Not with monsters on your heels!"; return false; } return true; });
