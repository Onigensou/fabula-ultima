// ============================================================================
// Conflict Event — Free the Carriage (Mystery of Mistilteinn, CS001 tutorial battle).
//
// The opening fight on Ravenfall Bridge: two ??? — Writhing Appendages rise out of
// the gorge while the coachman works the carriage wheel free. The party does not
// have to win by damage. The rule (CS001 mockup section F, approved r9/r10):
//
//   - A progress clock "Free the Carriage" (4 sections) opens with the battle.
//   - At the end of every round it gains 1 section on its own (the coachman's work).
//   - Help the Driver (Objective, a check): a success adds 1 section, at most 2
//     sections from Help in one round.
//   - When the clock is full the battle is WON, even with enemies standing.
//   - A party wipe is the normal defeat; the Start Battle row's storyLoss +
//     recoverOnDefeat turn it into "escape injured" (no game over).
//
// Tutorial cards (r10: the game's System Tutorial template, text only) teach a new
// player one idea at a time, at the moment it matters: the objective at the start,
// then actions / damage / defence / kit across round 1, the clock tick at
// the end of round 1, and the win card when the clock fills. Each card waits for
// the acting player (else the Main Controller), with a timeout so a missing player
// never stalls the fight. Sims skip the cards.
//
// In-battle lines (mockup T1–T3): the Coachman and Roland speak in the battle's speech
// box (FU.SystemMessage, a name plate with no battler), once each: T1 after the objective
// card, T2 just before the Help card, T3 after the round-1 tick. Text lives in LINES below.
// The Help card (with T2) follows the objective card at the start, before any PC acts (Oni 12-27:
// shown on the third PC turn, a player who already knew Help could spend the round's 2 Helps first,
// then the Coachman asked for a third that gained nothing). Once the round's Help cap is reached,
// Help the Driver is dimmed in the Objective list for the rest of the round (objectiveGate below).
//
// Mistilteinn only: registered on init in the "mistilteinn" game profile, so the
// Dragonslayer Scene Config dropdown and sim panel never list it.
//
// ── State ───────────────────────────────────────────────────────────────────
// The clock lives in the clock registry (a world setting, survives F5), found by
// its tag. Which cards were shown is a flag on the battle scene, keyed by combat
// id, so an F5 mid-fight never replays a card. Nothing is held in this module.
// ============================================================================

import { registerConflictEvent } from "../conflict-event-registry.js";
import { registerTutorial, showTutorialToEveryone, closeTutorialEverywhere } from "../../system-tutorial/system-tutorial.js";
import { SimMode } from "../../battle-director/sim/sim-mode.js";

const M = "fabula-ultima-companion";
export const EVENT_ID = "free-the-carriage";
export const CLOCK_TAG = "cs001-carriage";
export const CLOCK_NAME = "Free the Carriage";
const TUT_FLAG = "cs001Tutorial";

// [TUNE] mockup sliders, defaults Oni saw in r9/r10.
export const CLOCK_SECTIONS = 4;
export const HELP_CAP_PER_ROUND = 2;
export const HELP_DL = 7;            // the Help the Driver item carries the same DL (migration 2026-12-24-cs001-ravenfall-battle)
const CARD_TIMEOUT_MS = 180_000;     // a card nobody closes stops waiting after 3 minutes

const HELP_CAUSE = "help";
const TICK_CAUSE = "The coachman keeps working";

// ── Tutorial cards (CS001 mockup TUT table; **x** = highlighted words) ───────
const KICKER = "System tutorial";
const ACCENT = "#b3261e";
export const CARDS = Object.freeze({
  objective: ["Battle Objectives", [
    "This fight has a goal: fill the **Free the Carriage** clock.",
    "When the clock fills, the battle is **won**, even if enemies are still standing.",
  ]],
  actions: ["Taking a Turn", [
    "On your turn, pick an **action**, then a **target**.",
    "Attacks roll an **Accuracy Check** against the target's **Defense**.",
  ]],
  damage: ["Damage and HP", [
    "A hit deals damage to **HP**; at 0 HP a character is **down**.",
    "The appendages hit hard, so keep an eye on your HP.",
  ]],
  defence: ["Defense", [
    "Enemies roll against your **Defense** or **Magic Defense**.",
    "**Guard** halves the damage you take until your next turn.",
  ]],
  help: ["Help the Driver", [
    `**Help the Driver** is an Objective action: a check against **DL ${HELP_DL}**.`,
    `On a success, the clock gains **1 section**, at most ${HELP_CAP_PER_ROUND} from Help each round.`,
  ]],
  tick: ["Round End", [
    "The coachman keeps working: at the end of every **round**, the clock gains 1 section on its own.",
  ]],
  kit: ["Skills, Spells and Items", [
    "**Skills** and **spells** cost MP; **items** are shared by the party.",
    "Use them to stay standing until the clock fills.",
  ]],
  win: ["Clock Full", [
    "The carriage is free.",
    "You don't always have to defeat every enemy: sometimes **surviving** is the win.",
  ]],
});
const tutId = (key) => `cs001-battle-${key}`;

// Tutorial spotlight (Oni 12-27: a HUD element a card talks about glows while the card is up;
// system-tutorial/tutorial-spotlight.js ids). One entry per page of CARDS, null = no spotlight.
export const SPOTLIGHT = Object.freeze({
  objective: ["objective-clock", "objective-clock"],
  actions: ["take-turn", null],
  damage: ["hp", "hp"],
  defence: ["defense", null],
  help: [null, "objective-clock"],
  tick: ["objective-clock"],
  kit: ["mp", null],
  win: ["objective-clock", null],
});

// ── In-battle lines (mockup T1–T3) ──────────────────────────────────────────
// Said in the battle's own speech box (FU.SystemMessage kind "speech": a name plate, no
// battler needed: the Coachman is not in the fight and Roland stays inside the carriage).
// Each line is said once per fight. `at` places it, as in the mockup's battle:
//   "start"         right after the objective card
//   "before:<card>" just before that tutorial card (T2 leads into the Help card)
//   "round1-end"    after the round-1 clock tick
// The opening's dialogue pass changes `who` / `text` here only; ids match opening-lines.json.
export const LINES = Object.freeze({
  T1: Object.freeze({ who: "Coachman", text: "Buy me time! A few more pulls and she's free!", at: "start" }),
  T2: Object.freeze({ who: "Coachman", text: "Lend me a shoulder if you can spare one!", at: "before:help" }),
  T3: Object.freeze({ who: "Roland", text: "Good form! Er— keep it up!", at: "round1-end" }),
});
const LINE_WAIT_MS = 9000;           // the box closes on its own; never hold the fight longer than this

/** Line ids due at `at` that were not said yet this fight. */
export function linesAt(at, said = []) {
  return Object.entries(LINES).filter(([id, l]) => l.at === at && !said.includes(id)).map(([id]) => id);
}

/** The System Message payload for a line id, or null. */
export function lineMessage(id) {
  const l = LINES[id];
  return l ? { kind: "speech", speaker: l.who, text: l.text } : null;
}

// ── The board (mockup renderBattle, r9 framing) ─────────────────────────────
// The mockup draws the map into BT_CAM (the game's 1920x1080 battle camera: scene 2560x1270 at
// zoom 1.1415) and stands the two appendages with their feet at these screen points, both
// mirrored: A at the back {430, 430}, B in front {300, 705}. prepareLayout puts them there.
export const BOARD = Object.freeze({
  cam: { x: -501.12, y: -184.85, w: 2922.24 }, sceneW: 2560,
  foes: [{ x: 430, y: 430 }, { x: 300, y: 705 }],
});

/** A foot point on the mockup screen -> scene coordinates. */
export function footToScene({ x, y }) {
  const k = BOARD.cam.w / BOARD.sceneW;
  return { x: (x - BOARD.cam.x) / k, y: (y - BOARD.cam.y) / k };
}

// ── Pure rules (exported for the bare-Node harness) ─────────────────────────

/** Why Help the Driver is unusable right now, or null: the round's Help cap is reached. */
export const HELP_CAP_REASON = "The wheel won't budge any further this round.";
export function helpGateReason(history, round) {
  return helpGainedInRound(history, round) >= HELP_CAP_PER_ROUND ? HELP_CAP_REASON : null;
}

/** Help sections already gained in `round`, read from the clock's history. */
export function helpGainedInRound(history, round) {
  const pre = `${HELP_CAUSE}:r${round}:`;
  return (history ?? []).filter((h) => String(h?.cause ?? "").startsWith(pre) && Number(h?.delta ?? 1) !== 0).length;
}

/** True when the clock is full (or already resolved at its high pole). */
export function clockIsFull(clock) {
  if (!clock) return false;
  if (clock.state === "resolved") return true;
  return Number(clock.value) >= Number(clock.sections);
}

/**
 * The card a turn start shows, or null. `shown` = keys already shown; `pcTurns` = how
 * many PC turns started before this one (this fight). Round 1 teaching order, as in
 * the mockup: actions before the first PC acts, damage before the first enemy acts,
 * then defence / help / kit before the 2nd / 3rd / 4th PC turn.
 */
export function cardForTurn({ side, pcTurns = 0, shown = [] } = {}) {
  const has = (k) => shown.includes(k);
  if (side === "enemy") return has("damage") ? null : "damage";
  if (side !== "party") return null;
  const order = ["actions", "defence", "kit"];   // "help" is shown at the start, after the objective card
  const want = order[pcTurns] ?? null;
  return want && !has(want) ? want : null;
}

// ── Battlefield helpers ─────────────────────────────────────────────────────

const clocks = () => globalThis.FUCompanion?.api?.clocks ?? null;

function ourClock() {
  const api = clocks();
  if (!api) return null;
  return (api.list({ tags: [CLOCK_TAG] }) ?? []).filter((c) => (c.tags ?? []).includes(CLOCK_TAG))
    .sort((a, b) => (a.state === api.CLOCK_STATE.ACTIVE ? -1 : 0) - (b.state === api.CLOCK_STATE.ACTIVE ? -1 : 0) || (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
}

const combatIdOf = (ctx) => ctx.director?.combatId ?? ctx.dCombat?.id ?? "?";

function readTut(ctx) {
  const st = ctx.scene?.getFlag?.(M, TUT_FLAG) ?? ctx.scene?.flags?.[M]?.[TUT_FLAG] ?? null;
  if (!st || st.combatId !== combatIdOf(ctx)) return { combatId: combatIdOf(ctx), shown: [], said: [], pcTurns: 0 };
  return { combatId: st.combatId, shown: [...(st.shown ?? [])], said: [...(st.said ?? [])], pcTurns: Number(st.pcTurns) || 0 };
}

async function writeTut(ctx, st) {
  try { await ctx.scene?.setFlag?.(M, TUT_FLAG, st); } catch (e) { ctx.warn("tutorial state write failed", e); }
}

async function waitForUser(ctx, actorUuid = null) {
  try {
    const actor = actorUuid ? await fromUuid(actorUuid) : null;
    const owner = actor ? game.users.find((u) => !u.isGM && u.active && actor.testUserPermission?.(u, "OWNER")) : null;
    if (owner) return owner.id;
    const ctl = await globalThis.FUCompanion?.api?.MovementControl?.getCurrentControllerUser?.();
    return ctl?.id ?? ctl?.userId ?? null;
  } catch { return null; }
}

/** Show one card to the table and wait for it (or the timeout). Sims and a dead battle skip it. */
async function showCard(ctx, key, actorUuid = null) {
  const st = readTut(ctx);
  if (st.shown.includes(key)) return;
  st.shown.push(key);
  await writeTut(ctx, st);
  await sayLines(ctx, `before:${key}`);
  if (SimMode.active) return;
  if (ctx.dCombat?.ended && key !== "win") return;
  const waitFor = await waitForUser(ctx, actorUuid);
  let timer = null;
  const timeout = new Promise((res) => { timer = setTimeout(() => res({ reason: "timeout" }), CARD_TIMEOUT_MS); });
  try {
    const r = await Promise.race([showTutorialToEveryone(tutId(key), { waitFor }), timeout]);
    if (r?.reason === "timeout") { ctx.warn(`card "${key}" timed out, closing it`); closeTutorialEverywhere(); }
  } catch (e) {
    ctx.warn(`card "${key}" failed`, e);
  } finally { clearTimeout(timer); }
}

/** Say the lines due at `at` (once per fight) in the speech box on every client; waits until they close (capped). */
async function sayLines(ctx, at) {
  const st = readTut(ctx);
  const ids = linesAt(at, st.said);
  if (!ids.length) return;
  st.said.push(...ids);
  await writeTut(ctx, st);
  if (SimMode.active || ctx.dCombat?.ended) return;
  const SM = globalThis.FU?.SystemMessage;
  if (!SM?.broadcast) { ctx.warn("System Message missing: lines skipped", ids); return; }
  let timer = null;
  try {
    await Promise.race([SM.broadcast(ids.map(lineMessage)), new Promise((res) => { timer = setTimeout(res, LINE_WAIT_MS); })]);
    ctx.log(`said ${ids.join(", ")}`);
  } catch (e) { ctx.warn(`lines ${ids.join(", ")} failed`, e); }
  finally { clearTimeout(timer); }
}

/** The clock is full: the win card, then a victory with enemies still standing. */
async function winIfFull(ctx, clock = ourClock()) {
  const dc = ctx.dCombat ?? ctx.director?.dCombat ?? null;
  if (!dc || dc.ended || !clockIsFull(clock)) return false;
  await showCard(ctx, "win");
  if (dc.ended) return true;
  dc.outcomeOverride = "victory";
  // The story goes straight on (mockup section F/G): no GM prompt, no victory fanfare or result screen.
  if (ctx.director?.ctx) ctx.director.ctx.battleEndStyle = { style: "story", label: "Free the Carriage", quiet: true, skipPrompt: true, skipCinematic: true };
  dc.end();
  ctx.log("clock full: victory");
  return true;
}

async function advance(ctx, cause) {
  const api = clocks(), clock = ourClock();
  if (!api || !clock || clock.state !== api.CLOCK_STATE.ACTIVE) return null;
  await api.advance(clock.id, { side: api.SIDE.PLAYERS, sections: 1, cause });
  return api.get(clock.id) ?? ourClock();
}

// ── Registration (Mistilteinn worlds only) ──────────────────────────────────

function register() {
  for (const [key, [title, pages]] of Object.entries(CARDS)) {
    registerTutorial(tutId(key), { kicker: KICKER, title, accent: ACCENT, textOnly: true, pages: pages.map((text, i) => ({ text, spotlight: SPOTLIGHT[key]?.[i] ?? null })) });
  }

  registerConflictEvent({
    id: EVENT_ID,
    label: "Free the Carriage",
    description:
      "A 4-section clock fills by 1 at every round end and by 1 per successful Help the Driver (2 per round at most). Full clock = victory.",

    objectives: { grant: ["help_driver"], deny: ["clock", "run"] },

    // Dims Help the Driver in the Objective list once this round's Help cap is reached, so nobody
    // spends a turn on a Help that can't gain anything (read by battle-director/objectives.js).
    objectiveGate(item, _actor, director) {
      const isHelp = item?.flags?.[M]?.coreAction === "objective:help_driver" || /help the driver/i.test(String(item?.name ?? ""));
      if (!isHelp) return null;
      const clock = ourClock();
      if (!clock) return null;
      return helpGateReason(clock.history, Number(director?.dCombat?.round) || 0);
    },

    ruling: {
      color: "#8a6d3b",
      line: "Fill the Free the Carriage clock to win.",
      pages: [
        { text: CARDS.objective[1][0] + " " + CARDS.objective[1][1], spotlight: "objective-clock" },
        { text: CARDS.help[1][0] + " " + CARDS.help[1][1], spotlight: "objective-clock" },
        { text: CARDS.tick[1][0], spotlight: "objective-clock" },
      ],
    },

    // Behind the curtain: the appendages stand where the mockup put them (a token's foot = its box's bottom edge).
    async prepareLayout(ctx) {
      const grid = ctx.scene?.grid?.size ?? 100;
      const foes = (await ctx.combatants()).filter((e) => e.actor?.flags?.[M]?.cs001Battle === "actor")
        .sort((a, b) => String(a.token?.name ?? "").localeCompare(String(b.token?.name ?? "")));
      for (const [i, e] of foes.entries()) {
        const spot = BOARD.foes[i];
        const doc = e.token?.document ?? e.token;
        if (!spot || !doc?.update) continue;
        const f = footToScene(spot);
        const x = Math.round(f.x - (Number(doc.width) || 1) * grid / 2), y = Math.round(f.y - (Number(doc.height) || 1) * grid);
        await doc.update({ x, y }, { oniBypassGate: true, animate: false, animation: { duration: 0 } });
      }
    },

    async onConflictStart(ctx) {
      const api = clocks();
      if (!api) { ctx.warn("clock API missing: no objective clock"); return; }
      // A clock left by an earlier run of this fight (a sim skips teardown; a crash) goes first.
      for (const c of api.list({ state: api.CLOCK_STATE.ACTIVE }) ?? []) {
        if ((c.tags ?? []).includes(CLOCK_TAG)) await api.discard(c.id, { cause: "a new carriage fight" });
      }
      await api.create(api.preset.progress({
        name: CLOCK_NAME, sections: CLOCK_SECTIONS, lifecycle: api.LIFECYCLE.COMBAT,
        requiresAction: true, tags: [CLOCK_TAG], successLabel: "The carriage is free",
      }));
      await writeTut(ctx, { combatId: combatIdOf(ctx), shown: [], said: [], pcTurns: 0 });
      await showCard(ctx, "objective");
      await sayLines(ctx, "start");
      await showCard(ctx, "help");   // T2 + the Help card, before any PC acts
    },

    async onTurnStart(ctx) {
      // A clock filled outside our own paths (an Opportunity spent on it) still wins.
      if (await winIfFull(ctx)) return;
      const uuid = ctx.payload?.actingActorUuid ?? null;
      const c = (ctx.dCombat?.combatants ?? []).find((x) => x.actorUuid === uuid) ?? null;
      const side = c?.side ?? null;
      const st = readTut(ctx);
      const key = cardForTurn({ side, pcTurns: st.pcTurns, shown: st.shown });
      if (side === "party") { st.pcTurns += 1; await writeTut(ctx, st); }
      if (key) await showCard(ctx, key, side === "party" ? uuid : null);
    },

    async onRoundEnd(ctx) {
      const round = Number(ctx.dCombat?.round) || 0;
      if (round === 1) await showCard(ctx, "tick");
      const clock = await advance(ctx, TICK_CAUSE);
      if (clock) ctx.log(`round ${round} end: clock ${clock.value}/${clock.sections}`);
      if (round === 1) await sayLines(ctx, "round1-end");
      await winIfFull(ctx, clock ?? undefined);
    },

    actions: {
      // Help the Driver's success row (its own condition already checked the DL).
      async help_driver(ctx) {
        const api = clocks(), clock = ourClock();
        if (!api || !clock || clock.state !== api.CLOCK_STATE.ACTIVE) return false;
        const round = Number(ctx.dCombat?.round) || 0;
        const n = helpGainedInRound(clock.history, round);
        if (n >= HELP_CAP_PER_ROUND) {
          ctx.log(`help cap reached in round ${round}`);
          try {
            await ChatMessage.create({ content: `<p>The wheel won't budge any further this round.</p>`, speaker: { alias: CLOCK_NAME } });
          } catch { /* no chat */ }
          return false;
        }
        const after = await advance(ctx, `${HELP_CAUSE}:r${round}:${n + 1}`);
        if (after) ctx.log(`help: clock ${after.value}/${after.sections}`);
        await winIfFull(ctx, after ?? undefined);
        return true;
      },
    },

    async onConflictEnd(ctx) {
      try { await ctx.scene?.unsetFlag?.(M, TUT_FLAG); } catch { /* scene gone */ }
      // The clock goes with the battle, before the return transition: the combat-lifecycle sweep only
      // runs after the cutscene has resumed (Oni, port watch 2: the bar sat over the coachman's line).
      try {
        const api = clocks(), clock = ourClock();
        if (api && clock && clock.state !== api.CLOCK_STATE.DISCARDED) await api.discard(clock.id, { cause: "battle ended" });
      } catch (e) { ctx.warn("clock discard failed", e); }
    },
  });
}

globalThis.Hooks?.once?.("init", () => {   // guarded: the bare-Node harness imports the pure rules
  try {
    if (globalThis.FU?.GameProfile?.is?.("mistilteinn")) register();
  } catch (e) { console.warn("[FU][ConflictEvent] free-the-carriage registration failed", e); }
});
