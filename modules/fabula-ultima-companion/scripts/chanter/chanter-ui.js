/**
 * Chanter — shared UI pieces (approved HUD mockup r2, class-design/hfa-classes hud.js / hud.css):
 * key gems, the vinyl record, the music staff, sounds, the "now playing" card, and the CSS the composer, the
 * gauge and the Songbook share. Jelly motion lives in this CSS only (Chanter UI).
 */
import * as R from "./chanter-rules.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
export const SND = Object.freeze({
  open: `${FORGE}Sound/BattleCursor_1.wav`,          // the composer opens (user 2026-12-18)
  pick: `${FORGE}Sound/BattleCursor_2.wav`,          // each pick (jelly pop)
  sing: `${FORGE}Sound/Success_1.wav`,               // Sing (the library has no "Musical1"; cute list chime)
  theme: `${FORGE}Sound/Soundboard/Bell3.ogg`,       // a theme song starts
});
export function play(src, volume = 0.6) {
  try {
    const AH = foundry?.audio?.AudioHelper ?? globalThis.AudioHelper;
    if (AH) { AH.play({ src, volume, autoplay: true, loop: false }, false); return; }
  } catch { /* fall through */ }
  try { const a = new FUVolume.Audio(src); a.volume = volume; a.play().catch(() => {}); } catch { /* no audio */ }
}

// the game's element icons (unit-inspect ELEMENTS)
export const TYPE_ICON = Object.freeze({ physical: "fa-hand-fist", air: "fa-wind", bolt: "fa-bolt", dark: "fa-moon", earth: "fa-mountain", fire: "fa-fire", ice: "fa-snowflake", light: "fa-sun", poison: "fa-skull-crossbones" });
export const DYN = Object.freeze({ low: "p", medium: "mf", high: "ff" });
export const TONE_SHORT = Object.freeze({ Calm: "Heal", Energetic: "Clock +1", Frantic: "Damage", Haunting: "Status", Lively: "Die up", Menacing: "Retype", Solemn: "Cleanse" });
// HFA p.139, verbatim; 【】 = filled in from the key
export const TONE_BOOK = Object.freeze({
  Calm: "Each target recovers 【key recovery】 equal to 10 + twice your current Willpower die size. This amount increases by 10 if you are level 20 or higher, or by 20 if you are level 40 or higher. If this tone causes MP recovery, it has no effect on the character who sings it.",
  Energetic: "Until the start of your next turn, when a target succeeds on a Check that includes 【key Attribute】 and that Check allows them to advance or turn back a Clock, they may fill or erase an additional section of that Clock.",
  Frantic: "Each target suffers 【key type】 damage equal to twice your current Willpower die size. This tone deals 10 extra damage if you are level 20 or higher, or 20 extra damage if you are level 40 or higher.",
  Haunting: "Each target suffers 【key status effect】. Each target also loses Resistance to 【key type】 damage (if they have it) until the start of your next turn.",
  Lively: "Each target treats their 【key Attribute】 as being one die size higher (up to a maximum of d12) until the start of your next turn.",
  Menacing: "The first time each target suffers damage before the start of your next turn, that damage becomes 【key type】. This can trigger once for each target of the verse, separately.",
  Solemn: "Each target recovers from 【key status effect】. Each target also gains Resistance to 【key type】 damage until the start of your next turn.",
});
/** Book text with the key's words filled in. */
export function toneText(tone, key) {
  const t = TONE_BOOK[tone] ?? "";
  if (!key) return t;
  return t.replace(/【key recovery】/g, key.rec === "mp" ? "Mind Points" : "Hit Points")
    .replace(/【key type】/g, key.type).replace(/【key status effect】/g, R.statusLabel(key.status).toLowerCase())
    .replace(/【key Attribute】/g, R.ATTR[key.attr]?.label ?? key.attr);
}

/** Every key the singer could show: book keys + their own custom keys. id = lowercase name. */
export function wheelKeys(known) {
  const out = Object.values(R.BOOK_KEYS).map((b) => ({ id: b.name.toLowerCase(), ...b, custom: false }));
  for (const k of known ?? []) if (!out.some((x) => x.id === k.id)) out.push(k);
  return out;
}

export const gem = (k, size, cls = "") => `<span class="fu-ch-gem ${cls}" style="--kc:${esc(k?.col ?? "#e07ab8")};--gs:${size}px"><i class="fas ${TYPE_ICON[k?.type] ?? "fa-music"}"></i></span>`;

export function staffSVG(w, h, notes = "") {
  const gap = h / 6, lines = [1, 2, 3, 4, 5].map((i) => `<line x1="0" x2="${w}" y1="${i * gap}" y2="${i * gap}"/>`).join("");
  return `<svg class="fu-ch-staff" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><g class="lines">${lines}</g>${notes}</svg>`;
}
let _vid = 0;
export function vinylSVG(col, size) {
  const r = size / 2, id = `fuchv${++_vid}`;
  const grooves = [0.92, 0.82, 0.72, 0.62, 0.52].map((f) => `<circle cx="${r}" cy="${r}" r="${r * f}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1"/>`).join("");
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><defs><radialGradient id="${id}" cx="35%" cy="30%"><stop offset="0" stop-color="#3a3a44"/><stop offset=".6" stop-color="#121216"/><stop offset="1" stop-color="#050507"/></radialGradient></defs>
    <circle cx="${r}" cy="${r}" r="${r - 1}" fill="url(#${id})" stroke="#000"/>${grooves}
    <path d="M ${r} ${r * 0.12} A ${r * 0.88} ${r * 0.88} 0 0 1 ${r * 1.7} ${r * 0.6}" stroke="rgba(255,255,255,.25)" stroke-width="3" fill="none" stroke-linecap="round"/>
    <circle cx="${r}" cy="${r}" r="${r * 0.36}" fill="${esc(col)}" stroke="rgba(0,0,0,.4)"/>
    <text x="${r}" y="${r + r * 0.12}" text-anchor="middle" font-family="Noto Music, serif" font-size="${r * 0.36}" fill="#fff">♪</text>
    <circle cx="${r}" cy="${r}" r="${r * 0.06}" fill="#111"/></svg>`;
}

/** The theme's key colour (book colour, custom pink). */
export function themeColour(actor, keyName) {
  const k = R.keysOf(actor).find((x) => x.name.toLowerCase() === String(keyName ?? "").toLowerCase());
  return k?.col ?? R.BOOK_KEYS[String(keyName ?? "").toLowerCase()]?.col ?? "#e07ab8";
}

// ── "Now playing" card (decision h-banner: every client, 4 s) ─────────────
export function showNowPlaying({ singer = "", name = "", track = "", col = "#e07ab8" } = {}) {
  ensureCss();
  document.getElementById("fu-ch-np")?.remove();
  const el = document.createElement("div");
  el.id = "fu-ch-np"; el.className = "fu-ch-np"; el.style.setProperty("--kc", col);
  el.innerHTML = `<span class="d">${vinylSVG(col, 44)}</span><span><small>♪ Now playing · ${esc(singer)}'s theme</small><b>${esc(name)}</b>${track ? `<em>${esc(track)}</em>` : ""}</span>`;
  document.body.appendChild(el);
  play(SND.theme, 0.55);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 500); }, 4000);
}

export const CSS = `
.fu-ch-gem { position: relative; display: inline-grid; place-items: center; width: var(--gs); height: var(--gs); border-radius: 50%; flex: none; box-sizing: border-box;
  background: radial-gradient(circle at 34% 28%, rgba(255,255,255,.85) 0 8%, transparent 26%), conic-gradient(from 20deg, color-mix(in srgb, var(--kc) 70%, #fff), var(--kc), color-mix(in srgb, var(--kc) 60%, #000), var(--kc), color-mix(in srgb, var(--kc) 75%, #fff));
  box-shadow: inset 0 -3px 6px rgba(0,0,0,.35), 0 0 0 2px #fff8e6, 0 0 0 3px #8a6a3a, 0 3px 6px rgba(0,0,0,.35); }
.fu-ch-gem i { font-size: calc(var(--gs) * .42); color: #fff; filter: drop-shadow(0 1px 0 rgba(0,0,0,.6)); }
.fu-ch-gem.big { box-shadow: inset 0 -4px 8px rgba(0,0,0,.35), 0 0 0 3px #fff8e6, 0 0 0 4px #8a6a3a, 0 0 22px var(--kc); }
.fu-ch-staff .lines line { stroke: #8a7457; stroke-width: 1; }
.fu-ch-staff .rest { font: 22px "Noto Music", serif; fill: #a08a6a; }
.fu-ch-staff .dyn { font: italic 900 17px Georgia, serif; fill: #6a1f4a; }
.fu-ch-staff .clef { font: 64px "Noto Music", serif; fill: #6a4a1e; }
.fu-ch-np { position: fixed; left: 175px; top: 110px; z-index: 96; display: flex; align-items: center; gap: 12px; padding: 8px 22px 8px 10px; border-radius: 10px 40px 40px 10px;
  background: linear-gradient(90deg, rgba(20,14,26,.92), rgba(42,31,51,.85)); border-left: 5px solid var(--kc); color: #f6ebd3; box-shadow: 0 8px 24px rgba(0,0,0,.5);
  animation: fuChNpIn .8s cubic-bezier(.3,1.3,.5,1) both; pointer-events: none; font-family: Inter, Signika, sans-serif; }
.fu-ch-np.out { transition: opacity .45s, transform .45s; opacity: 0; transform: translateX(-30px); }
.fu-ch-np svg { animation: fuChSpin 2.4s linear infinite; display: block; }
.fu-ch-np small { display: block; font: 700 12px Inter, sans-serif; color: #cdbb98; } .fu-ch-np b { display: block; font: italic 900 24px Signika, sans-serif; }
.fu-ch-np em { font: 600 12px Inter, sans-serif; color: #cdbb98; font-style: normal; }
.fu-ch-ghost { position: fixed; z-index: 1000; pointer-events: none; transform: translate(-50%, -50%) scale(1.15); filter: drop-shadow(0 6px 10px rgba(0,0,0,.45)); }
.fu-ch-ghost img { width: 40px; height: 40px; border-radius: 8px; }
.fu-ch-ghost .dynm { font: italic 900 30px/1 Georgia, serif; color: #6a1f4a; }
@keyframes fuChNpIn { from { transform: translateX(-40px); opacity: 0; } }
@keyframes fuChSpin { to { transform: rotate(360deg); } }
@keyframes fuChPulse { 50% { transform: scale(1.08); opacity: .75; } }
@keyframes fuChBreathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.06,.95); } }
@keyframes fuChWob { 0% { transform: scale(1); } 30% { transform: scale(1.18,.84); } 55% { transform: scale(.92,1.1); } 78% { transform: scale(1.04,.97); } 100% { transform: none; } }
@keyframes fuChLand { 0% { transform: scale(.4); } 45% { transform: scale(1.25,.8); } 70% { transform: scale(.92,1.08); } 100% { transform: none; } }
@keyframes fuChIn { 0% { transform: scale(.6); opacity: 0; } 55% { transform: scale(1.04,.97); opacity: 1; } 80% { transform: scale(.99,1.01); } 100% { transform: none; } }
@media (prefers-reduced-motion: reduce) { .fu-ch-np, .fu-ch-np svg { animation: none !important; } }
`;
export function ensureCss() {
  if (typeof document === "undefined" || document.getElementById("fu-ch-shared")) return;
  const s = document.createElement("style");
  s.id = "fu-ch-shared"; s.textContent = CSS;
  document.head.appendChild(s);
}
