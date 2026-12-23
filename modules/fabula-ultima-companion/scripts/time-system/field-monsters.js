// ============================================================================
// Field monsters — runtime (games with "symbolEncounters": Mistilteinn).
//
// Authoring:
//   • content/field-groups.json (world):
//       { "groups": { "FG_M2_01": { "name": "Grain Thieves", "level": 1, "pattern": "stalker",
//                                   "members": [{ "actor": "Wolf", "qty": 2 }],
//                                   "battleMap": "Training Ground", "bgm": "",
//                                   "when": { "weather": ["rain","storm"] } } } }   (optional: weather / periods / fog)
//   • A token on an exploration map, showing the group's leader, with
//       flags.fabula-ultima-companion.fieldMonster = { group: "FG_M2_01",
//         territory: 8, detect: 5, pattern?: "charger", cone?: 100,
//         home?: {x,y}, route?: [{x,y},...] }   (squares; route/home in px centres)
//
// The primary GM runs every monster (M2_SYSTEMS §2.7): a 10 Hz think/move loop
// on the GM's current exploration scene, writing each moving token about five
// times a second with a matching animation so every client sees a smooth walk.
// Contact starts that group's battle at once (no prompt). Win → the token is
// gone until time next moves. Escape → the monster is stunned for a moment.
// While a monster is chasing, the Pocket Watch refuses to skip time.
// ============================================================================

import * as F from "./field-core.js";

const MOD = "fabula-ultima-companion";
const FLAG = "fieldMonsters";          // party actor: { defeated: { "<sceneId>.<tokenId>": { at, pending } } }
const TICK_MS = 100;
const FLUSH_MS = 200;                  // how often a moving token is written
const GRACE_MS = 3000;                 // after an escaped battle the party can't be touched
const S = { on: false, groups: {}, brains: new Map(), sceneId: null, timer: null, battle: false, graceUntil: 0, lastP: null, partyAvg: NaN, partyAvgAt: 0, respawnBusy: false,
  stunNext: new Map() }; // tokenId -> Date.now() expiry: an escaped group starts stunned when the field map loads again

const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user.isGM && game.users.activeGM?.id === game.user.id);
const sceneMode = (s) => s?.flags?.[MOD]?.oniFabula?.general?.sceneMode ?? "none";
const fm = (doc) => doc?.flags?.[MOD]?.fieldMonster ?? null;
const partyActor = () => window.oni?.GameState?.partyActor?.() ?? null;
const defeatedMap = () => partyActor()?.flags?.[MOD]?.[FLAG]?.defeated ?? {};
// "|" not ".": Foundry expands dotted keys inside flag updates into nested objects.
const key = (sceneId, tokenId) => `${sceneId}|${tokenId}`;
const drawnCenter = (t) => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 });
const docCenter = (t) => ({ x: t.document.x + t.w / 2, y: t.document.y + t.h / 2 });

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
    lastFlush: 0, flushFrom: c,
  };
  S.brains.set(t.id, b);
  return b;
}

async function emote(tokenId, id) {
  try { await globalThis.__ONI_EMOTE_API__?.playEmote?.({ emoteId: id, tokenId, requestSource: "FieldMonster", replaceExisting: true }); } catch { /* decoration */ }
}

async function flush(t, b, now, force = false) {
  const moved = Math.hypot(b.pos.x - b.flushFrom.x, b.pos.y - b.flushFrom.y);
  if (moved < 2 || (!force && now - b.lastFlush < FLUSH_MS)) return;
  const dur = Math.max(80, Math.min(400, now - b.lastFlush));
  b.lastFlush = now; b.flushFrom = { ...b.pos };
  const x = Math.round(b.pos.x - t.w / 2), y = Math.round(b.pos.y - t.h / 2);
  try { await t.document.update({ x, y }, { animate: true, animation: { duration: dur }, fuField: true }); } catch { /* token gone */ }
}

async function tick() {
  if (!S.on || S.battle || !canvas?.ready) return;
  const scene = canvas.scene;
  if (sceneMode(scene) !== "exploration") return;
  if (scene.id !== S.sceneId) { S.sceneId = scene.id; S.brains.clear(); S.lastP = null; }
  if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.isRunning?.()) return;
  // Everyone freezes while an event plays (talk, examine, cutscene); a short grace after it ends.
  if (window.oni?.EventSystem?.Flow?.state?.running?.size > 0) { S.inEvent = true; return; }
  if (S.inEvent) { S.inEvent = false; S.graceUntil = Math.max(S.graceUntil, performance.now() + GRACE_MS); S.lastP = null; }
  const monsters = canvas.tokens.placeables.filter((t) => fm(t.document)?.group && !t.document.hidden);
  S.tickN = ((S.tickN ?? 0) + 1) % 20;
  if (S.tickN === 0) respawnCheck(); // every 2 s: groups due back once the party steps away
  if (!monsters.length) return;
  const pt = partyToken(); if (!pt) return;
  const now = performance.now();
  refreshPartyLevel(now);
  const grid = canvas.dimensions.size;
  const pPos = drawnCenter(pt);
  const partyMove = S.lastP ? { x: pPos.x - S.lastP.x, y: pPos.y - S.lastP.y } : { x: 0, y: 0 };
  S.lastP = pPos;
  const dt = TICK_MS / 1000;

  for (const t of monsters) {
    const b = brainFor(t, now);
    const g = S.groups[b.group] ?? {};
    const los = !blockedSight(b.pos, pPos);
    const see = F.canSee({ mPos: b.pos, facing: b.facing, pPos, radiusPx: b.detect * grid, coneDeg: b.state === "chase" ? 0 : b.cone, los });
    const inTerr = Math.hypot(pPos.x - b.home.x, pPos.y - b.home.y) <= b.territory * grid;
    const flee = F.shouldFlee(S.partyAvg, Number(g.level));
    const before = b.state, beforeCharge = b.charge?.phase;
    const wish = F.think(b, { now, pPos, see: see || ((b.state === "chase" || b.state === "flee") && los), partyInTerritory: inTerr, flee, dt }, grid);
    if (wish.emote) emote(t.id, wish.emote);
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
      startBattle(t, b, engagement);
      return;
    }
  }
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

async function startBattle(t, b, engagement) {
  const api = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const g = S.groups[b.group];
  if (!api?.start || !g) { console.warn("[FU.Field] cannot start battle", b.group); S.graceUntil = performance.now() + GRACE_MS; return; }
  S.battle = true;
  await flush(t, b, performance.now(), true);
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
  S.pendingTag = { tag, sceneId: scene.id, tokenId: t.id };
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
      await writeDefeated({ ...defeatedMap(), [key(p.sceneId, p.tokenId)]: { at: Date.now(), pending: false } });
      await game.scenes.get(p.sceneId)?.tokens?.get(p.tokenId)?.update({ hidden: true }, { fuField: true });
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

// ── respawn when time moves ──────────────────────────────────────────────────
async function writeDefeated(d) {
  const pa = partyActor(); if (!pa) return;
  await pa.update({ [`flags.${MOD}.-=${FLAG}`]: null }, { fuTimeInternal: true, render: false });
  if (Object.keys(d).length) await pa.update({ [`flags.${MOD}.${FLAG}`]: { defeated: d } }, { fuTimeInternal: true });
}
/** Time moved: every defeated group is due back (saved, so a reload keeps it). */
async function respawnAll() {
  if (!isPrimary()) return;
  const d = defeatedMap();
  if (!Object.keys(d).length) return;
  const next = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { ...(typeof v === "object" ? v : { at: v }), pending: true }]));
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
      await tok.update({ hidden: off, x: Math.round(home.x - w / 2), y: Math.round(home.y - h / 2), [`flags.${MOD}.fieldOff`]: off }, { animate: false, fuField: true });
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
    const f = fm(tok); if (!f?.group) continue;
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

// ── content + wiring ─────────────────────────────────────────────────────────
async function loadContent() {
  const url = `worlds/${game.world.id}/content/field-groups.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    S.groups = j.groups ?? {};
  } catch (e) { console.warn(`[FU.Field] no ${url} (${e.message})`); S.groups = {}; }
}

const chasing = () => [...S.brains.values()].some((b) => b.state === "chase" || b.state === "notice" && !b.fleeing);

Hooks.once("fuTimeReady", async () => {
  if (!globalThis.FU?.GameProfile?.feature?.("symbolEncounters")) return;
  await loadContent();
  S.on = true;
  setTimeout(() => gatedSync().catch(() => {}), 1500);
  globalThis.FU.Field = {
    get groups() { return S.groups; }, brains: () => [...S.brains.values()].map((b) => ({ id: b.id, group: b.group, state: b.state, pattern: b.pattern, pos: { ...b.pos } })),
    reloadContent: loadContent, respawnAll, gatedSync, tune: F.TUNE, pending: () => S.pendingTag ?? null, partyLevel: () => S.partyAvg,
  };
  if (game.user.isGM) S.timer = setInterval(() => { if (isPrimary()) tick().catch((e) => console.error("[FU.Field] tick", e)); }, TICK_MS);
});
Hooks.on("fuTimeAdvanced", () => { if (S.on) respawnAll(); });
Hooks.on("fuTimeChanged", () => { if (S.on) gatedSync().catch((e) => console.error("[FU.Field] gatedSync", e)); });
// a fresh map load gets a short grace, so nobody is caught the instant the scene appears
Hooks.on("canvasReady", () => { S.brains.clear(); S.lastP = null; S.graceUntil = Math.max(S.graceUntil, performance.now() + GRACE_MS);
  if (S.on) gatedSync().catch((e) => console.error("[FU.Field] gatedSync", e)); });
// No skipping time with monsters on your heels.
Hooks.on("fuTimeCanAdvance", (info) => { if (S.on && chasing()) { info.reason = "Not with monsters on your heels!"; return false; } return true; });
