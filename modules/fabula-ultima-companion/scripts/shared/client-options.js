// Client options — each user's own display choices, edited from the Party
// Menu's Config page (party-menu-view-config.js).
//
// Every option is a CLIENT-scope Foundry setting: it lives in this browser,
// for this user, and changing it touches no world data. Options are grouped
// the way Config shows them (a group per tab, e.g. "Graphic").
//
// A system that reads an option listens for the hook below rather than
// polling: Hooks.on("fuClientOptionChanged", ({ key, value }) => …).

export const MODULE_ID = "fabula-ultima-companion";

export const OPTION_GROUPS = [
  {
    id: "graphic",
    label: "Graphic",
    icon: "fa-palette",
    options: [
      {
        key: "reactionUi",
        label: "Reaction UI",
        hint: "How your reactions show up during battle.",
        default: "card",
        choices: [
          { value: "card", label: "Card", hint: "Each reaction you can use is a card in your hand, behind your plate. Use plays it; one Pass answers the rest." },
          { value: "button", label: "Button", hint: "Each reaction is a row on the action card, with its own Apply and Skip." },
        ],
      },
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
        key: "fxFrameRate",
        label: "Effects frame rate",
        hint: "How often the Soul Tithe effects redraw (the Soul Tithe, the Calling, a fragment destroyed, and the burning HP bar when it changes). A fragment's idle fire and a bar that is only burning always run at 30 fps.",
        default: "60",
        choices: [
          { value: "60", label: "60 fps", hint: "The Soul Tithe effects redraw 60 times a second: smoother, a little heavier while one plays. A fragment's idle fire stays at 30." },
          { value: "30", label: "30 fps", hint: "The Soul Tithe effects redraw 30 times a second. Lighter on slower machines." },
        ],
      },
      {
        key: "crystalHeartbeat",
        label: "Crystal heartbeat pulse",
        hint: "During the Ascension rounds (after the Dragon's Oath), the Sealing Crystal pulses like a heartbeat, faster each round. Silent.",
        default: "on",
        choices: [
          { value: "on", label: "On", hint: "A soft copy of the crystal swells out and fades on each beat." },
          { value: "off", label: "Off", hint: "The crystal stays still. A little lighter on slower machines." },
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
    id: "partyTalk",
    label: "Party Talk",
    icon: "fa-comment-dots",
    options: [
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

const ALL = [...OPTION_GROUPS.flatMap((g) => g.options), ...HIDDEN_OPTIONS];
const settingKey = (opt) => opt.setting ?? `clientOption_${opt.key}`;

Hooks.once("init", () => {
  for (const opt of ALL) {
    game.settings.register(MODULE_ID, settingKey(opt), {
      name: opt.label,
      hint: opt.hint,
      scope: "client",
      config: false,
      type: String,
      default: opt.default,
      choices: Object.fromEntries(opt.choices.map((c) => [c.value, c.label])),
      onChange: (value) => Hooks.callAll("fuClientOptionChanged", { key: opt.key, value }),
    });
  }
});

/** This user's value for option `key` (its default when unset or unknown). */
export function getClientOption(key) {
  const opt = ALL.find((o) => o.key === key);
  if (!opt) return undefined;
  let v;
  try { v = game.settings.get(MODULE_ID, settingKey(opt)); } catch { v = opt.default; }
  return opt.choices.some((c) => c.value === v) ? v : opt.default;
}

/** Set this user's value for option `key`. Unknown keys or values are refused. */
export async function setClientOption(key, value) {
  const opt = ALL.find((o) => o.key === key);
  if (!opt || !opt.choices.some((c) => c.value === value)) return false;
  await game.settings.set(MODULE_ID, settingKey(opt), value);
  return true;
}
