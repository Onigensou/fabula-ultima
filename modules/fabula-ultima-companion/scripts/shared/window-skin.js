// Window color — the player's color for the Options screen and the story text box.
//
// windowSkin() turns a choice into the CSS variables of the Options screen
// (title-screen/title-options-ui.js). applyWindowSkin() puts the same color on
// the message box (dialog-system/dialog-ui.js, .fu-mbox) by adding rules over
// its own; with Parchment nothing is added, so the box is exactly as it ships.
//
// The colors are the approved mockup's (round 5,
// claude.ai/artifact/4Pfw9HBEk9TtUAWDYWPpyW). A custom color is moved a little
// lighter or darker when needed, so its text always reaches 4.5:1 contrast.

const PRESETS = {
  blue: { a: [42, 63, 184], b: [14, 22, 92], edge: "#eef1fb", orn: "#b9c6f7", rib: "#f3f5ff" },
  black: { a: [50, 50, 56], b: [22, 22, 25], edge: "#d4d4da", orn: "#a9a9b4", rib: "#f1f1f4" },
  crimson: { a: [138, 30, 44], b: [72, 12, 22], edge: "#f3d9cc", orn: "#eaa98f", rib: "#fff0e8" },
  forest: { a: [36, 94, 60], b: [15, 50, 31], edge: "#e0edd4", orn: "#a9cf94", rib: "#f1f8ea" },
};
export const MIX_MAX = 31;
export const DEFAULT_MIX = Object.freeze({ r: 12, g: 4, b: 18 });

export const luminance = (c) => {
  const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
};
const rgb = (c) => `rgb(${c.map(Math.round).join(",")})`;
const mixRgb = (mix) => ["r", "g", "b"].map((k) => Math.max(0, Math.min(MIX_MAX, Number(mix?.[k]) || 0)) / MIX_MAX * 255);

/** The small color sample beside a choice. */
export const swatch = (id, mix) => (id === "custom" ? rgb(mixRgb(mix)) : PRESETS[id] ? rgb(PRESETS[id].a) : "#efdfc3");

export function windowSkin(id, mix, { mistilteinn: mm = false } = {}) {
  const base = { gold: "#ffd873", r1: "#fff1cf", r2: "#fff1cf", onbg: "linear-gradient(#ffeaa6,#e0ab45)", onink: "#2a1708", onedge: "#7a4d12" };
  if (id !== "custom" && !PRESETS[id]) {
    return { ...base, light: true, o1: mm ? "#fbf4df" : "#fbf2de", o2: mm ? "#ece0bf" : "#ecdabb", w1: mm ? "#efe2bf" : "#ead7b0", w2: mm ? "#e2d0a2" : "#dcc394",
      edge: mm ? "#39401f" : "#43200f", in: mm ? "#4b5628" : "#5a2c18", orn: mm ? "#71863a" : "#8f5a2b", plate: mm ? "#333d1c" : "#3d1a10",
      rib: mm ? "#36411d" : "#42190f", ribe: mm ? "#c9d79a" : "#e6bd8c", kb: mm ? "#c9d79a" : "#e6bd8c", ink: "#35210f", soft: "#5a3913",
      rule: "rgba(70,42,16,.38)", band: "rgba(255,250,235,.42)", fill: mm ? "linear-gradient(#8aa04a,#56682a)" : "linear-gradient(#d8553f,#8e2219)",
      tsh: "none", stamp: mm ? "rgba(86,104,42,.2)" : "rgba(110,48,22,.17)",
      m1: "#ece2c6", m2: "#ece2c6", medge: "#6a4a26", mring: "#2a1a0a", mink: "#5b4f40", mname: "#7a2e18", mhint: "#a3231f" };
  }
  let a, b, edge, orn, rib, dark = true;   // dark window = white text
  if (id === "custom") {
    a = mixRgb(mix);
    if (luminance(a) <= 0.25) { while (luminance(a) > 0.14) a = a.map((v) => v * 0.97); b = a.map((v) => v * 0.52); }
    else { dark = false; b = a.map((v) => v * 0.88); while (luminance(b) < 0.21) { a = a.map((v) => v + (255 - v) * 0.06); b = a.map((v) => v * 0.88); } }
    edge = dark ? "#f2efe6" : "#2a2320";
    orn = dark ? rgb(a.map((v) => v + (255 - v) * 0.68)) : rgb(a.map((v) => v * 0.42));
    rib = dark ? "#fbf8f0" : "#2a211c";
  } else ({ a, b, edge, orn, rib } = PRESETS[id]);
  const dk = (k) => rgb(b.map((v) => v * k)), lt = (k) => rgb(a.map((v) => v + (255 - v) * k));
  const w1 = rgb(a), w2 = rgb(b);
  return { ...base, light: !dark, w1, w2, edge, orn, m1: w1, m2: w2, medge: edge, mring: dark ? dk(0.4) : "#8b857c", kb: dark ? orn : "#f2efe6",
    ...(dark
      ? { o1: dk(0.72), o2: dk(0.42), in: edge, plate: dk(0.4), rib, ribe: dk(0.5), r1: "#1b1a22", r2: "#33313c", ink: "#fff", soft: "#f0f0f6",
        rule: "rgba(255,255,255,.34)", band: "rgba(0,0,0,.17)", fill: "#fff", tsh: "1px 2px 0 rgba(0,0,0,.6)", mink: "#fff", mname: "#ffe7a3", mhint: "#ffe7a3", stamp: "rgba(255,255,255,.09)" }
      : { o1: lt(0.62), o2: lt(0.4), in: "#2a2320", plate: "#2a211c", rib, ribe: "#f2efe6", ink: "#17120f", soft: "#17120f",
        rule: "rgba(20,14,10,.4)", band: "rgba(255,255,255,.26)", fill: "#231b17", tsh: "none", mink: "#17120f", mname: "#17120f", mhint: "#17120f", stamp: "rgba(20,14,10,.12)" }) };
}

// Not touched: a shout (its own bright jagged box) and the dark see-through box over a picture.
const BOX = "html[data-fu-window] .fu-mbox:not(.look-over):not(.mode-shout)";
const BOX_CSS = `
${BOX} { background:linear-gradient(180deg,var(--fuw-m1),var(--fuw-m2)); color:var(--fuw-mink); border-color:var(--fuw-medge);
  box-shadow:0 0 0 2px var(--fuw-mring); text-shadow:var(--fuw-tsh); }
${BOX} .fu-mbox-text, ${BOX}.look-stage.mode-think .fu-mbox-text { color:var(--fuw-mink); }
${BOX} .fu-mbox-name, ${BOX} .fu-mbox-next { color:var(--fuw-mname); }
${BOX} .fu-mbox-portrait { border-color:var(--fuw-medge); background:var(--fuw-m2); }
${BOX} .fu-hint { color:var(--fuw-mhint); }
${BOX}.look-stage .fu-mbox-name { background:var(--fuw-m1); border-color:var(--fuw-medge);
  box-shadow:-2px -2px 0 0 var(--fuw-mring), 2px -2px 0 0 var(--fuw-mring); }
${BOX}.mode-think { background:color-mix(in srgb, var(--fuw-m2) 88%, transparent); box-shadow:none; }
${BOX}.look-stage.mode-think .fu-mbox-name { background:color-mix(in srgb, var(--fuw-m2) 88%, transparent); box-shadow:none; }
`;
export function applyWindowSkin(id, mix) {
  const root = document.documentElement;
  if (id !== "custom" && !PRESETS[id]) { delete root.dataset.fuWindow; return; }
  if (!document.getElementById("fu-window-skin-css")) {
    const s = document.createElement("style"); s.id = "fu-window-skin-css"; s.textContent = BOX_CSS; document.head.appendChild(s);
  }
  const v = windowSkin(id, mix);
  for (const k of ["m1", "m2", "medge", "mring", "mink", "mname", "mhint", "tsh"]) root.style.setProperty(`--fuw-${k}`, v[k]);
  root.dataset.fuWindow = id;
}
