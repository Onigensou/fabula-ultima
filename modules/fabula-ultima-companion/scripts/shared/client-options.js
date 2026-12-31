// Client options — each user's own choices, edited from the title screen's
// Options (title-screen/title-options-ui.js) and from the Party Menu's Config
// page (party-menu-view-config.js). Both read this list, so a change in one
// shows in the other.
//
// Every option is a CLIENT-scope Foundry setting: it lives in this browser,
// for this user, and changing it touches no world data. Options are grouped
// the way the menus show them (a group per tab, e.g. "Display").
//
// Most options are our own settings. Graphics quality and Frame rate are
// Foundry's own (`store`: display-control.js). Some keys other files read are
// no longer choices but follow one (DERIVED below).
//
// A system that reads an option listens for the hook below rather than
// polling: Hooks.on("fuClientOptionChanged", ({ key, value }) => …).
//
// Classic scripts reach it through FUCompanion.api.clientOptions.

import { readQuality, writeQuality, readFrameRate, writeFrameRate, enterFullScreen, leaveFullScreen, watchFullScreen } from "./display-control.js";
import { applyWindowSkin, DEFAULT_MIX, MIX_MAX } from "./window-skin.js";

export const MODULE_ID = "fabula-ultima-companion";

export const OPTION_GROUPS = [
  {
    id: "text",
    label: "Text",
    icon: "fa-font",
    options: [
      {
        key: "textSpeed",
        label: "Text speed",
        hint: "How fast story text types out.",
        default: "normal",
        choices: [
          { value: "normal", label: "Normal", hint: "Story text types out at the pace the scene was made for." },
          { value: "fast", label: "Fast", hint: "Story text types out twice as fast." },
          { value: "instant", label: "Instant", hint: "Story text appears all at once." },
        ],
      },
    ],
  },
  {
    id: "window",
    label: "Window",
    icon: "fa-palette",
    options: [
      {
        key: "windowColor",
        label: "Window color",
        hint: "The color of the story text box and the title screen's Options.",
        default: "parchment",
        choices: [
          { value: "parchment", label: "Parchment", hint: "The game's own paper windows." },
          { value: "blue", label: "Classic Blue", hint: "Deep blue with a white frame, like the RPGs of old." },
          { value: "black", label: "Black", hint: "Plain and dark. Easy on the eyes at night." },
          { value: "crimson", label: "Crimson", hint: "Dark red with a pale frame." },
          { value: "forest", label: "Forest", hint: "Dark green with a pale frame." },
          { value: "custom", label: "Custom", hint: "Your own color. Mix it on the title screen's Options with Red, Green and Blue." },
        ],
      },
    ],
  },
  {
    id: "display",
    label: "Display",
    icon: "fa-display",
    options: [
      {
        key: "screenMode",
        label: "Screen",
        hint: "Play in the browser window or on the whole screen.",
        default: "window",
        choices: [
          { value: "window", label: "Windowed", hint: "The game stays inside your browser window." },
          { value: "full", label: "Full screen",
            // Only a secure (https) address lets a page keep the Esc key.
            get hint() { return `The game fills your whole screen.${globalThis.isSecureContext === false ? " Esc leaves full screen first." : ""}`; } },
        ],
      },
      {
        key: "liteMode",
        label: "Lite mode",
        hint: "Sets the options below to their lightest, for slower computers.",
        default: "off",
        choices: [
          { value: "off", label: "Off", hint: "Use your own choices below." },
          { value: "on", label: "On", hint: "For slower computers. Sets quality, frame rate, battle depth and effects to their lightest." },
        ],
      },
      {
        key: "graphicsQuality",
        label: "Graphics quality",
        hint: "Foundry's own graphics quality. Changes after a reload.",
        default: "high",
        reload: true,
        store: { read: readQuality, write: writeQuality },
        choices: [
          { value: "low", label: "Low", hint: "Lightest. Edges look rougher and some weather is not drawn. Changes after a reload." },
          { value: "medium", label: "Medium", hint: "Smooth edges with simpler blur. Changes after a reload." },
          { value: "high", label: "High", hint: "The usual setting on most computers. Changes after a reload." },
          { value: "max", label: "Max", hint: "Finest blur, and no limit when Frame rate is 60. Heaviest. Changes after a reload." },
        ],
      },
      {
        key: "frameRate",
        label: "Frame rate",
        hint: "How often the screen is drawn.",
        default: "60",
        store: { read: readFrameRate, write: writeFrameRate },
        choices: [
          { value: "60", label: "60 fps", hint: "The screen is drawn up to 60 times a second. Smoothest." },
          { value: "30", label: "30 fps", hint: "The screen is drawn up to 30 times a second. Less smooth, but less work for your computer." },
        ],
      },
      {
        key: "battleStage3d",
        setting: "battleStage3d",   // keeps the setting name it had before it moved here
        label: "Battle depth",
        hint: "Depth on the painted battle backdrops (Training Ground, the Overworld and the Valley of the Dragon).",
        default: "camera",
        choices: [
          { value: "full", label: "Full", hint: "Battlers further back are drawn smaller, and the scenery shifts gently with the camera." },
          { value: "camera", label: "3D", hint: "Experimental: the battlefield becomes a real 3D set. Backdrops without a 3D model use Full." },
          { value: "scale", label: "Depth only", hint: "Battlers further back are drawn smaller; the scenery stays still. Lighter on slower machines." },
          { value: "off", label: "Off", hint: "The flat battle view, as before." },
        ],
      },
      {
        key: "walkParallax",
        label: "Walk-map parallax",
        hint: "Depth on painted walk maps that support it (map-system/exploration-parallax.js).",
        default: "on",
        choices: [
          { value: "on", label: "On", hint: "Far scenery scrolls slower and near rocks faster as the camera follows the party." },
          { value: "off", label: "Off", hint: "The painting scrolls flat, as before. Lighter on slower machines." },
        ],
      },
    ],
  },
  {
    id: "party",
    label: "Party",
    icon: "fa-comment-dots",
    options: [
      {
        key: "allyWatch",
        label: "Ally's turn",
        hint: "What you see while another player chooses their character's action.",
        default: "panel",
        choices: [
          { value: "panel", label: "Watch", hint: "A read-only panel above their card follows their menu live, and rings on the field show who they pick." },
          { value: "off", label: "Off", hint: "Only their card's glow, as before." },
        ],
      },
      {
        key: "partyTalkStyle",
        label: "Bubble style",
        hint: "How party lines (T to talk) look on the left of your screen.",
        default: "glass",
        choices: [
          { value: "glass", label: "Glass", hint: "A dark see-through band that fades out to the right, with light text. Covers the least of the map." },
          { value: "frost", label: "Frost", hint: "See-through paper with the map blurred behind it. A little heavier on slower machines." },
          { value: "subtitle", label: "Subtitle", hint: "No box at all: outlined text beside the portrait." },
          { value: "ribbon", label: "Ribbon", hint: "A slanted dark band with gold edges." },
          { value: "paper", label: "Paper", hint: "A solid bubble in the game's paper colours. Easiest to read, covers the most map." },
        ],
      },
      {
        key: "partyTalkBacking",
        label: "Bubble backing",
        hint: "How see-through the Glass, Frost and Ribbon backing is.",
        default: "70",
        choices: [
          { value: "40", label: "Light", hint: "40%: the map shows clearly through the band." },
          { value: "55", label: "Medium", hint: "55%: between Light and Standard." },
          { value: "70", label: "Standard", hint: "70%: readable over bright and dark maps alike." },
          { value: "85", label: "Strong", hint: "85%: nearly solid, for the busiest maps." },
        ],
      },
    ],
  },
];

// Registered like the others (client scope, fuClientOptionChanged) but NOT in OPTION_GROUPS, so the Config page does not
// list it. particleFlameTrial: which flames draw as the particle flame (tools/handoffs/particle-flame-port-plan.md B3);
// driven through globalThis.__FU_PARTICLE_FLAME__ (shared/particle-flame/trial-switch.js).
export const HIDDEN_OPTIONS = [
  {
    key: "particleFlameTrial",
    label: "Particle flame trial",
    hint: "Trial: draw the crystal core and/or the soul fragments with the particle flame.",
    default: "both",   // the user adopted the particle flame for both on 2026-12-12; "off" = the earlier flames
    choices: [
      { value: "off", label: "Off" },
      { value: "crystal", label: "Crystal" },
      { value: "fragments", label: "Fragments" },
      { value: "both", label: "Both" },
    ],
  },
];

// Keys the game still reads that stopped being choices of their own (Oni, 2027-01-01):
//   reactionUi        always the card hand (the button rows stay in the code: the GM and the fallback use them)
//   crystalHeartbeat  on, except in Lite mode
//   fxFrameRate       follows Frame rate
const DERIVED = {
  reactionUi: () => "card",
  crystalHeartbeat: () => (getClientOption("liteMode") === "on" ? "off" : "on"),
  fxFrameRate: () => getClientOption("frameRate"),
};
const FOLLOWERS = { liteMode: ["crystalHeartbeat"], frameRate: ["fxFrameRate"] };

/** What Lite mode sets. Turning it off brings back the choices it replaced. */
export const LITE = Object.freeze({ graphicsQuality: "low", frameRate: "30", battleStage3d: "off", walkParallax: "off" });

const ALL = [...OPTION_GROUPS.flatMap((g) => g.options), ...HIDDEN_OPTIONS];
const settingKey = (opt) => opt.setting ?? `clientOption_${opt.key}`;
const find = (key) => ALL.find((o) => o.key === key);

function changed(key, value) {
  Hooks.callAll("fuClientOptionChanged", { key, value });
  for (const k of FOLLOWERS[key] ?? []) Hooks.callAll("fuClientOptionChanged", { key: k, value: DERIVED[k]() });
}

Hooks.once("init", () => {
  for (const opt of ALL) {
    if (opt.store) continue;   // Foundry registers its own
    game.settings.register(MODULE_ID, settingKey(opt), {
      name: opt.label,
      hint: opt.hint,
      scope: "client",
      config: false,
      type: String,
      default: opt.default,
      choices: Object.fromEntries(opt.choices.map((c) => [c.value, c.label])),
      onChange: (value) => changed(opt.key, value),
    });
  }
  // The custom window color ("r,g,b", each 0-31), and the choices Lite mode replaced (JSON, "" = none).
  const text = (key, name, onChange) => game.settings.register(MODULE_ID, key, { name, scope: "client", config: false, type: String, default: "", onChange });
  text("windowMix", "Custom window color", () => skin());
  text("liteBefore", "Choices before Lite mode");
  skin();
  Hooks.on("fuClientOptionChanged", ({ key }) => { if (key === "windowColor") skin(); });
  watchFullScreen({
    wanted: () => getClientOption("screenMode") === "full",
    left: () => { if (getClientOption("screenMode") === "full") write(find("screenMode"), "window"); },
  });
});

const skin = () => { try { applyWindowSkin(getClientOption("windowColor"), getWindowMix()); } catch (e) { console.warn("[FU Options] window color", e); } };

/** This user's value for option `key` (its default when unset or unknown). */
export function getClientOption(key) {
  if (DERIVED[key]) return DERIVED[key]();
  const opt = find(key);
  if (!opt) return undefined;
  let v;
  try { v = opt.store ? opt.store.read() : game.settings.get(MODULE_ID, settingKey(opt)); } catch { v = opt.default; }
  return opt.choices.some((c) => c.value === v) ? v : opt.default;
}

async function write(opt, value) {
  if (!opt.store) { await game.settings.set(MODULE_ID, settingKey(opt), value); return true; }
  if (opt.store.read() === value) return true;
  if (!opt.store.write(value)) return false;
  changed(opt.key, value);
  return true;
}

function choicesBeforeLite() {
  try { return JSON.parse(game.settings.get(MODULE_ID, "liteBefore") || "null") ?? {}; } catch { return {}; }
}

/** Set this user's value for option `key`. Unknown keys or values are refused. */
export async function setClientOption(key, value) {
  const opt = find(key);
  if (!opt || !opt.choices.some((c) => c.value === value)) return false;

  if (key === "screenMode") {
    // Full screen first: the browser only allows it right after the player's press.
    if (value === "full" && !(await enterFullScreen())) return false;
    if (value === "window") await leaveFullScreen();
    return write(opt, value);
  }

  if (key === "liteMode" && value !== getClientOption("liteMode")) {
    const next = value === "on" ? LITE : choicesBeforeLite();
    if (value === "on") {
      const before = Object.fromEntries(Object.keys(LITE).map((k) => [k, getClientOption(k)]));
      await game.settings.set(MODULE_ID, "liteBefore", JSON.stringify(before));
    }
    for (const k of Object.keys(LITE)) {
      const o = find(k);
      if (o.choices.some((c) => c.value === next[k])) await write(o, next[k]);
    }
    if (value === "off") await game.settings.set(MODULE_ID, "liteBefore", "");
    return write(opt, value);
  }

  // Changing one of Lite mode's options by hand ends Lite mode; the others stay as they are.
  if (key in LITE && value !== getClientOption(key) && getClientOption("liteMode") === "on") {
    await game.settings.set(MODULE_ID, "liteBefore", "");
    await write(find("liteMode"), "off");
  }
  return write(opt, value);
}

/** The custom window color: { r, g, b }, each 0-31. */
export function getWindowMix() {
  let parts = [];
  try { parts = String(game.settings.get(MODULE_ID, "windowMix") || "").split(",").map(Number); } catch { /* not registered yet */ }
  return parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0 && n <= MIX_MAX)
    ? { r: parts[0], g: parts[1], b: parts[2] } : { ...DEFAULT_MIX };
}
export async function setWindowMix(mix) {
  await game.settings.set(MODULE_ID, "windowMix", ["r", "g", "b"].map((k) => Math.max(0, Math.min(MIX_MAX, Math.round(Number(mix?.[k]) || 0)))).join(","));
}

/** Every option back to its default (volumes are the caller's: they are Foundry's). */
export async function resetClientOptions() {
  await game.settings.set(MODULE_ID, "liteBefore", "");
  await write(find("liteMode"), "off");
  for (const opt of OPTION_GROUPS.flatMap((g) => g.options)) if (opt.key !== "liteMode") await setClientOption(opt.key, opt.default);
  await setWindowMix(DEFAULT_MIX);
}

/** How many times faster than written story text types on this screen (Infinity = at once). */
export const textRate = () => ({ fast: 2, instant: Infinity })[getClientOption("textSpeed")] ?? 1;

const FUC = (globalThis.FUCompanion = globalThis.FUCompanion || {});
FUC.api = FUC.api || {};
FUC.api.clientOptions = Object.freeze({ get: getClientOption, set: setClientOption, textRate });
