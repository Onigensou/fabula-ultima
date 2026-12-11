/**
 * [ONI] Event System — Theatre stage: the Standee action
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-stage.js
 *
 * What this does:
 * - Registers "Standee": a character stands on screen above the message box,
 *   retro JRPG style (approved in the Fafnir skill check events review,
 *   rounds 3-8, 2026-12-11). One action, three uses:
 *     Enter    the character's standard sprite comes on (slide in, fade in,
 *              or as a black silhouette), scaled up with crisp pixels
 *     Motion   hop, shake, flinch, creep closer, rush the screen, reveal
 *              (silhouette lifts), silhouette, back to place
 *     Leave    slides out and is erased
 * - While a standee is up, Show Text lines in the message box take the
 *   "Stage" look (name on a tab, no portrait) when their look is Auto, and
 *   the standee hops when its own name speaks (event-showText-execute.js).
 *
 * How it fits together:
 * - A standee IS a Show Picture (event-rows-picture.js) on one picture
 *   number (19 by default), so every client, a reload, a late join and a
 *   hidden tab already work the way pictures do, and it goes when the event
 *   ends. This file only works out the sprite, size and place, and turns
 *   each motion into picture moves and tints.
 * - The sprite: the "Image" field if set, else the named actor's
 *   sprite_standard, else its portrait.
 * - Size "auto": the nearest whole multiple that makes the sprite about 44%
 *   of the screen tall (whole multiples keep pixel art even), measured on the
 *   GM's screen. Its feet sit just above the message box.
 *
 * Exposes API to:
 *   window.oni.EventSystem.StageLogic   plain helpers (tests)
 *   window.oni.EventSystem.Stage        { isOn(tileId), onSpeak(tileId, name, mode), state }
 *
 * Requires:
 * - event-eventRegistry.js, event-rows-picture.js, event-flow.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsStage]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.Stage?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  // ------------------------------------------------------------
  // Plain helpers (no game needed)
  // ------------------------------------------------------------
  const DEFAULT_SLOT = 19;
  const FEET_Y = 82;          // % of the screen height where the feet stand (just above the box)
  const TARGET_HEIGHT = 0.44; // auto size: about this share of the screen tall

  const ACTS = [["enter", "Enter"], ["motion", "Motion"], ["leave", "Leave"]];
  const ENTRANCES = [["slide", "Slide in"], ["fade", "Fade in"], ["silhouette", "As a silhouette"]];
  const MOTIONS = [
    ["hop", "Hop"],
    ["shake", "Shake"],
    ["flinch", "Flinch (small shake back)"],
    ["closer", "Creep closer"],
    ["rush", "Rush the screen"],
    ["reveal", "Reveal (the silhouette lifts)"],
    ["silhouette", "Turn into a silhouette"],
    ["back", "Back to place"]
  ];

  const SILHOUETTE = { tint: "custom", sepia: 0, grayscale: 0, brightness: 0, saturate: 1 };
  const NORMAL = { tint: "normal" };

  const pick = (pairs, value, fallback) => (pairs.some(([key]) => key === value) ? value : fallback);
  function num(raw, fallback) {
    if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }
  const clamp = (raw, low, high, fallback) => Math.min(high, Math.max(low, num(raw, fallback)));

  function normRow(row) {
    const size = String(row?.size ?? "auto").trim().toLowerCase();
    return {
      act: pick(ACTS, row?.act, "enter"),
      who: String(row?.who ?? "").trim(),
      src: String(row?.src ?? "").trim(),
      entrance: pick(ENTRANCES, row?.entrance, "slide"),
      motion: pick(MOTIONS, row?.motion, "hop"),
      slot: Math.round(clamp(row?.slot, 1, 20, DEFAULT_SLOT)),
      size: size === "auto" || size === "" ? "auto" : clamp(size, 50, 1000, 300),
      x: clamp(row?.x, 0, 100, 50),
      wait: row?.wait !== false
    };
  }

  // Auto size: whole multiples of the sprite, about TARGET_HEIGHT of the screen.
  function autoScale(naturalHeight, screenHeight) {
    const h = num(naturalHeight, 0);
    const s = num(screenHeight, 1080);
    if (h <= 0) return 300;
    return Math.max(1, Math.round((TARGET_HEIGHT * s) / h)) * 100;
  }

  // Centre y (% of the screen) so the feet stand on FEET_Y.
  function centreY(naturalHeight, scale, screenHeight) {
    const h = num(naturalHeight, 0);
    const s = num(screenHeight, 1080);
    if (h <= 0) return 58;
    const tall = (h * scale / 100) / s * 100;
    return Math.round((FEET_Y - tall / 2) * 10) / 10;
  }

  // A motion -> the picture steps it is made of: [{ move|tint, ms, easing }].
  // base = where the standee stands ({ x, y, scale }).
  function motionSteps(motion, base) {
    const { x, y, scale } = base;
    const mv = (o, ms, easing = "easeInOut") => ({ type: "move", ...o, ms, easing });
    switch (motion) {
      case "hop": return [mv({ y: y - 3 }, 110, "easeOut"), mv({ y }, 170, "easeIn")];
      case "shake": return [mv({ x: x - 1.6 }, 60), mv({ x: x + 1.6 }, 80), mv({ x: x - 1.2 }, 80), mv({ x: x + 1 }, 80), mv({ x }, 60)];
      case "flinch": return [mv({ x: x + 1.2, y: y + 0.6 }, 70, "easeOut"), mv({ x: x - 0.6 }, 90), mv({ x, y }, 140)];
      case "closer": return [mv({ scale: Math.round(scale * 1.25), y: y + 2 }, 1200, "easeIn")];
      case "rush": return [mv({ scale: Math.round(scale * 2.2), y: y + 9 }, 350, "easeIn")];
      case "reveal": return [{ type: "tint", tint: NORMAL, ms: 1000 }];
      case "silhouette": return [{ type: "tint", tint: SILHOUETTE, ms: 600 }];
      case "back": return [mv({ x, y, scale }, 400)];
      default: return [];
    }
  }

  const sameName = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase() && String(a ?? "").trim() !== "";

  function summary(row) {
    const r = normRow(row);
    const who = r.who || (r.src ? r.src.split("/").pop() : "?");
    if (r.act === "enter") return `${who} enters (${ENTRANCES.find(([k]) => k === r.entrance)[1].toLowerCase()})`;
    if (r.act === "leave") return `${who || "standee"} leaves`;
    return `${who || "standee"}: ${MOTIONS.find(([k]) => k === r.motion)[1].toLowerCase()}`;
  }

  const StageLogic = { DEFAULT_SLOT, FEET_Y, ACTS, ENTRANCES, MOTIONS, SILHOUETTE, normRow, autoScale, centreY, motionSteps, sameName, summary };
  window.oni.EventSystem.StageLogic = StageLogic;

  // ------------------------------------------------------------
  // Game wiring
  // ------------------------------------------------------------
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Pictures = () => window.oni.EventSystem.Pictures;
  if (!EventRegistry) {
    console.error(INSTALL_TAG, "Missing EventRegistry. Check load order.");
    return;
  }
  const flow = () => window.oni.EventSystem.Flow;

  // tileId -> { slot, name, x, y, scale, silhouette, busy }  (on the GM running the event)
  const stages = new Map();

  function spriteOf(r) {
    if (r.src) return r.src;
    const actor = r.who ? game.actors?.getName?.(r.who) : null;
    const props = actor?.system?.props ?? {};
    return String(props.sprite_standard || actor?.img || "").trim();
  }

  function measure(src) {
    return new Promise((resolve) => {
      const img = new Image();
      const done = (h) => resolve(h);
      img.onload = () => done(img.naturalHeight || 0);
      img.onerror = () => done(-1);
      setTimeout(() => done(0), 2500);
      img.src = src;
    });
  }

  const sleep = (tileId, ms) => (flow()?.wait ? flow().wait(tileId, ms) : new Promise(r => setTimeout(r, ms)));

  async function runSteps(tileId, st, steps, wait) {
    const P = Pictures();
    let total = 0;
    for (const step of steps) {
      if (step.type === "tint") {
        P.run(tileId, { type: "tint", slot: st.slot, tint: { preset: step.tint.tint, ...step.tint }, vignette: false, grain: false, rev: Date.now() }, step.ms, "easeInOut");
        st.silhouette = step.tint.tint !== "normal";
      } else {
        const action = { type: "move", slot: st.slot, rev: Date.now(), x: step.x ?? null, y: step.y ?? null, scale: step.scale ?? null, opacity: null, rotation: null };
        P.run(tileId, action, step.ms, step.easing);
        if (step.x !== undefined) st.cx = step.x;
        if (step.y !== undefined) st.cy = step.y;
        if (step.scale !== undefined) st.cscale = step.scale;
      }
      total += step.ms;
      // Multi-step motions always wait between their own steps; the last one only if asked.
      if (steps.length > 1 || wait) await sleep(tileId, step.ms);
    }
    return total;
  }

  function warn(message) {
    ui.notifications?.warn?.(message);
    console.warn(INSTALL_TAG, message);
  }

  async function execute(rawRow, context) {
    const r = normRow(rawRow);
    const tileId = String(context?.tileId ?? "");
    const P = Pictures();
    if (!P?.run) return { ok: false, type: "standee", reason: "noPictures" };

    if (r.act === "enter") {
      const src = spriteOf(r);
      if (!src) { warn(`Event: Standee found no sprite for "${r.who || "?"}". That row was skipped.`); return { ok: false, type: "standee", reason: "noSprite" }; }
      const h = await measure(src);
      if (h < 0) { warn(`Event: Standee could not load "${src.split("/").pop()}". That row was skipped.`); return { ok: false, type: "standee", reason: "notFound" }; }
      const screenH = window.innerHeight || 1080;
      const scale = r.size === "auto" ? autoScale(h, screenH) : r.size;
      const y = centreY(h, scale, screenH);
      const sil = r.entrance === "silhouette";
      const startX = r.entrance === "slide" ? r.x + 18 : r.x;
      const picture = P.pictureFrom({
        slot: r.slot, src, fit: "native", x: startX, y, scale, opacity: 0, crisp: true,
        ...(sil ? SILHOUETTE : { tint: "normal" })
      }, tileId, Date.now());
      P.run(tileId, { type: "show", owner: tileId, rev: Date.now(), picture }, 0);
      const st = { slot: r.slot, name: r.who, x: r.x, y, scale, cx: startX, cy: y, cscale: scale, silhouette: sil };
      stages.set(tileId, st);
      const ms = r.entrance === "slide" ? 450 : 600;
      P.run(tileId, { type: "move", slot: r.slot, rev: Date.now(), x: r.x, y: null, scale: null, opacity: 100, rotation: null }, ms, r.entrance === "slide" ? "easeOut" : "easeInOut");
      st.cx = r.x;
      if (r.wait) await sleep(tileId, ms);
      return { ok: true, type: "standee", act: "enter", slot: r.slot };
    }

    const st = stages.get(tileId);
    if (!st) return { ok: true, type: "standee", act: r.act, skipped: "noStandee" };

    if (r.act === "leave") {
      P.run(tileId, { type: "move", slot: st.slot, rev: Date.now(), x: st.cx - 14, y: null, scale: null, opacity: 0, rotation: null }, 400, "easeIn");
      await sleep(tileId, 400);
      P.run(tileId, { type: "erase", slot: st.slot }, 0);
      stages.delete(tileId);
      return { ok: true, type: "standee", act: "leave" };
    }

    await runSteps(tileId, st, motionSteps(r.motion, { x: st.x, y: st.y, scale: st.scale }), r.wait);
    return { ok: true, type: "standee", act: "motion", motion: r.motion };
  }

  // Show Text calls this as a line starts (no wait: the line types meanwhile).
  function onSpeak(tileId, speakerName, mode) {
    const st = stages.get(String(tileId ?? ""));
    if (!st || st.silhouette || st.busy) return;
    if (mode === "think" || !sameName(st.name, speakerName)) return;
    st.busy = true;
    runSteps(String(tileId), st, motionSteps("hop", { x: st.cx, y: st.cy, scale: st.cscale }), false)
      .catch(() => {})
      .finally(() => { st.busy = false; });
  }

  Hooks.on("oniEventExecuteDone", ({ sourceId } = {}) => { stages.delete(String(sourceId || "")); });

  // ------------------------------------------------------------
  // The row
  // ------------------------------------------------------------
  EventRegistry.register({
    type: "standee",
    label: "Standee (Theatre stage)",
    category: "Screen",
    defaultData: { type: "standee", act: "enter", who: "", src: "", entrance: "slide", motion: "hop", slot: DEFAULT_SLOT, size: "auto", x: 50, wait: true },
    summary,
    mediaOf: (row) => [String(row?.src ?? "").trim()].filter(Boolean),
    execute,
    buildFields: (row, kit) => {
      const r = normRow(row);
      const body = kit.fields(
        kit.field("Action", `<select class="oni-stage-act">${kit.options(ACTS, r.act)}</select>`,
          "Enter puts the character on stage; Motion moves the one on stage; Leave takes it off. It also leaves when the event ends."),
        kit.field("Who", `<input type="text" class="oni-stage-who" value="${kit.escapeHTML(r.who)}" placeholder="Actor name, e.g. Imp" />`,
          "Their standard sprite is used. Show Text lines by this name make it hop."),
        `<div class="oni-stage-enter">${[
          kit.field("Image", kit.fileInput("oni-stage-src", r.src, "image", "Optional: a sprite in place of the actor's")),
          kit.field("Entrance", `<select class="oni-stage-entrance">${kit.options(ENTRANCES, r.entrance)}</select>`,
            "As a silhouette: solid black until a Motion: Reveal."),
          kit.field("Size", `<input type="text" class="oni-stage-size" value="${kit.escapeHTML(String(r.size))}" placeholder="auto" />`,
            "auto = about half the screen tall, in whole steps so pixels stay even. Or a % (300 = 3×)."),
          kit.field("Across", `${kit.numberInput("oni-stage-x", r.x, { min: 0, max: 100, step: 1 })} %`, "50 = the middle.")
        ].join("")}</div>`,
        `<div class="oni-stage-motion">${kit.field("Motion", `<select class="oni-stage-motion-pick">${kit.options(MOTIONS, r.motion)}</select>`)}</div>`,
        kit.field("Picture number", kit.numberInput("oni-stage-slot", r.slot, { min: 1, max: 20, step: 1 }),
          "The standee is a picture on this number (19 unless something else uses it)."),
        kit.waitField(row, true, "On: the next event waits until the move has finished.")
      );
      const actEl = body.querySelector(".oni-stage-act");
      const sync = () => {
        body.querySelector(".oni-stage-enter").hidden = actEl.value !== "enter";
        body.querySelector(".oni-stage-motion").hidden = actEl.value !== "motion";
      };
      actEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      act: pick(ACTS, kit.readText(rowEl, ".oni-stage-act", "enter"), "enter"),
      who: kit.readText(rowEl, ".oni-stage-who", "").trim(),
      src: kit.readText(rowEl, ".oni-stage-src", "").trim(),
      entrance: pick(ENTRANCES, kit.readText(rowEl, ".oni-stage-entrance", "slide"), "slide"),
      motion: pick(MOTIONS, kit.readText(rowEl, ".oni-stage-motion-pick", "hop"), "hop"),
      size: kit.readText(rowEl, ".oni-stage-size", "auto").trim() || "auto",
      x: clamp(kit.readNumber(rowEl, ".oni-stage-x", 50), 0, 100, 50),
      slot: Math.round(clamp(kit.readNumber(rowEl, ".oni-stage-slot", DEFAULT_SLOT), 1, 20, DEFAULT_SLOT)),
      wait: kit.readWait(rowEl, true)
    })
  });

  window.oni.EventSystem.Stage = {
    installed: true,
    isOn: (tileId) => stages.has(String(tileId ?? "")),
    onSpeak,
    state: (tileId) => ({ ...(stages.get(String(tileId ?? "")) ?? {}) })
  };

  console.debug(INSTALL_TAG, "Installed. API: window.oni.EventSystem.Stage");
})();
