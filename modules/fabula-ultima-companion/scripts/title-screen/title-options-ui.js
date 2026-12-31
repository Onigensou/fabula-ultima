// ============================================================================
// Title Screen — Options
//
// The console-JRPG Config screen behind the title menu's "Options". Each player
// sets up their own screen; nothing here touches the world or another player.
//
// SPEC = the approved mockup, round 5 (claude.ai/artifact/4Pfw9HBEk9TtUAWDYWPpyW,
// source session-mode/mockups/title-options-r5). Layout, sizes and styles are
// carried over from it. Change the look there first, then here.
//
// Both games share this file. Mystery of Mistilteinn (a title stage is active)
// gets mistletoe, the logo's town and falling leaves; The Legend of Dragonslayer
// gets claws, the logo's wing and embers.
//
//   Sound     Foundry's own three volume sliders (Playlists tab), in ten steps
//   Text … Party   shared/client-options.js, the same list as the Party Menu's Config
//   Window    + Red / Green / Blue while the color is Custom
//
// Leaving after a Graphics quality change asks to reload; "Later" keeps the
// choice for the next load.
//
// Keys are read in the document CAPTURE phase and stopped there, so nothing
// typed here reaches the title menu or Foundry's keybindings.
//
// API: globalThis.TitleScreen.OptionsUI { open, close, isOpen }
// ============================================================================
import { OPTION_GROUPS, LITE, getClientOption, setClientOption, getWindowMix, setWindowMix, resetClientOptions, textRate } from "../shared/client-options.js";
import { qualityNeedsReload } from "../shared/display-control.js";
import { windowSkin, swatch, DEFAULT_MIX, MIX_MAX } from "../shared/window-skin.js";
import { DECO } from "./title-options-deco.js";

const TS = (globalThis.TitleScreen ??= {});
const TAG = "[TitleScreen][Options]";
const ID = "fu-options";
const W = 1920, H = 1080;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── what the menu lists ──────────────────────────────────────────────────────
const VOLUME = { music: "globalPlaylistVolume", amb: "globalAmbientVolume", sfx: "globalInterfaceVolume" };
const VOLUME_DEFAULT = 0.5;   // Foundry's
const SOUND = { id: "sound", label: "Sound", hint: "Set how loud each kind of sound is.", options: [
  { key: "music", type: "step", label: "Music", hint: "How loud the music is." },
  { key: "amb", type: "step", label: "Ambience", hint: "How loud the background is: wind, rain, crowds." },
  { key: "sfx", type: "step", label: "Sound effects", hint: "How loud the menus, attacks and text sounds are." },
] };
const MIX = [
  { key: "r", type: "mix", label: "Red", hint: "How much red is in your window color.", color: "#e0483c" },
  { key: "g", type: "mix", label: "Green", hint: "How much green is in your window color.", color: "#46a857" },
  { key: "b", type: "mix", label: "Blue", hint: "How much blue is in your window color.", color: "#4a72ea" },
];
const TAB_HINT = { text: "Set how story text appears.", window: "Choose the color of your windows.",
  display: "Full screen, and options for slower computers.", party: "Choose how you see your allies' turns and party lines." };
const MENU = [SOUND, ...OPTION_GROUPS.map((g) => ({ id: g.id, label: g.label, hint: TAB_HINT[g.id] ?? "", options: g.options })),
  { id: "reset", label: "Defaults", hint: "Put every option back to how it was at the start." },
  { id: "back", label: "Back", hint: "Return to the title screen." }];
const ASK = {
  reset: { text: "Put every option back to default?", a: ["Yes", "No"], hint: "Put every option back to how it was at the start." },
  reload: { text: "Graphics quality changes after a reload. Reload the game now?", a: ["Yes", "Later"], hint: "Later keeps your choice. It starts the next time the game loads." },
};

const volume = (key) => { try { return Number(game.settings.get("core", VOLUME[key])) || 0; } catch { return VOLUME_DEFAULT; } };
/** 0-10; a volume that is on but very low still shows as 1. */
const volumeStep = (key) => { const v = volume(key); return v > 0 ? Math.max(1, Math.min(10, Math.round(v * 10))) : 0; };
const read = (o) => (o.type === "step" ? volumeStep(o.key) : o.type === "mix" ? getWindowMix()[o.key] : getClientOption(o.key));

// ── sound: the title menu's own files and levels ─────────────────────────────
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const SFX = { move: ["BattleCursor_4.wav", 0.45], ok: ["file_selector_screen.wav", 0.45], back: ["bond_cleared.wav", 0.45],
  set: ["BattleCursor_2.wav", 0.6], done: ["success_4.wav", 0.6], blip: ["Soundboard/Cursor1.ogg", 0.55] };
const WIND = "Soundboard/Wind4.ogg";
const helper = () => foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
function sfx(key) { try { helper().play({ src: FORGE + SFX[key][0], volume: SFX[key][1], loop: false }, false); } catch { /* no sound */ } }
let wind = null, windTimer = 0;
async function testWind() {
  clearTimeout(windTimer);
  windTimer = setTimeout(stopWind, 2600);
  if (wind) return;
  try { wind = Promise.resolve(helper().play({ src: FORGE + WIND, volume: 0.6, loop: true, channel: "environment" }, false)); await wind; } catch { wind = null; }
}
function stopWind() { clearTimeout(windTimer); const w = wind; wind = null; w?.then((s) => s?.stop?.()).catch(() => {}); }

// ── state ────────────────────────────────────────────────────────────────────
let root = null, stage = null, S = null;
const mistilteinn = () => !!TS.Stage?.active?.();
const theme = () => (mistilteinn() ? "mm" : "ds");
const townShapes = () => TS.Stage?.spec?.()?.logo?.shapes ?? [];
const rows = () => {
  const list = MENU[S.m].options ?? [];
  return MENU[S.m].id === "window" && getClientOption("windowColor") === "custom" ? [...list, ...MIX] : list;
};

// ── drawing ──────────────────────────────────────────────────────────────────
const HAND = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2040%2024%22%3E%0D%0A%3Cpath%20d%3D%22M2%209.5c0-1.6%201.2-2.6%202.8-2.6h9.6l-1.6-2.4c-.8-1.3.3-3%201.9-2.6.6.1%201%20.5%201.4%201l3.6%204h16.1c1.5%200%202.6%201.1%202.6%202.4s-1.1%202.4-2.6%202.4H26.5%0D%0Ac1.3%200%202.2%201%202.2%202.2s-.9%202.1-2.2%202.1h-1c1.2%200%202.1.9%202.1%202.1%200%201.1-.9%202-2.1%202h-1.3c1.1%200%201.9.8%201.9%201.9%200%201-.8%201.9-1.9%201.9H11.6%0D%0AC6%2022%202%2018.4%202%2013.6z%22%20fill%3D%22%23fff%22%20stroke%3D%22%2322242e%22%20stroke-width%3D%221.6%22%20stroke-linejoin%3D%22round%22%2F%3E%0D%0A%3Cpath%20d%3D%22M25.6%2014.5h-6M24.6%2018.6h-5.6M23.4%2011.1h-6.1%22%20stroke%3D%22%239aa0b4%22%20stroke-width%3D%221.2%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E";
const MISTLE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 30 20'%3E%3Cpath d='M2 10 C9 9 14 10 18 10' stroke='%236f7f3a' stroke-width='1.8' fill='none'/%3E%3Cellipse cx='10' cy='5' rx='7' ry='2.6' transform='rotate(-20 10 5)' fill='%238aa04a'/%3E%3Cellipse cx='10' cy='15' rx='7' ry='2.6' transform='rotate(20 10 15)' fill='%23768d3c'/%3E%3Ccircle cx='22' cy='10' r='4' fill='%23f6f1e2'/%3E%3Ccircle cx='21' cy='9' r='1.2' fill='%23fff'/%3E%3C/svg%3E";

const CSS = `
  #${ID}{position:fixed;inset:0;z-index:900;overflow:hidden;background:#15110e;user-select:none;outline:0;font-family:Signika,sans-serif;font-variant-ligatures:none;line-height:1.4;font-size:16px;color:#fff}
  #${ID} *{box-sizing:border-box}
  #${ID} .behind{position:absolute;display:block;max-width:none;border:0;border-radius:0}
  #${ID} .dim{position:absolute;inset:0}
  #${ID} .dim.ds{background:radial-gradient(ellipse 80% 70% at 62% 40%,rgba(74,22,14,.62),rgba(16,6,5,.93))}
  #${ID} .dim.mm{background:radial-gradient(ellipse 80% 70% at 62% 40%,rgba(44,60,40,.6),rgba(12,20,16,.92))}
  #${ID}.mm{background:none}
  #${ID} .stage{position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
  #${ID} .options{position:absolute;inset:0}
  /* a window wider than 16:9: the two bars that run off the screen's edge still reach it */
  #${ID} .bigtitle::before{content:"";position:absolute;right:100%;top:120px;width:var(--side);height:3px;background:var(--trimline)}
  #${ID} .keys::after{content:"";position:absolute;left:calc(100% - 1px);top:1px;width:calc(var(--side) + 1px);height:48px;background:rgba(22,13,9,.9);border:solid var(--kb);border-width:2.5px 0}
  /* the title underneath waits, unseen */
  body.fu-options-on #ts-overlay,body.fu-options-on #tsx-logo,body.fu-options-on #tsx-any,body.fu-options-on #tsx-copy{opacity:0!important;pointer-events:none!important}
  /* ═════ the Options screen ═════ */
  #${ID} .deco{position:absolute;left:0;top:0;display:block;overflow:visible;pointer-events:none}
  #${ID} .win{position:absolute;color:var(--ink);text-shadow:var(--tsh)}
  #${ID} .fr{filter:drop-shadow(0 12px 16px rgba(0,0,0,.5))}
  #${ID} .open .win,#${ID} .open .w-plate{animation:fuo-winopen .19s ease-out both}
  @keyframes fuo-winopen{from{transform:scaleY(.06);opacity:.3}to{transform:none;opacity:1}}
  /* backdrop */
  #${ID} .back-emblem{position:absolute;left:1130px;top:470px;width:820px;height:844px;color:#d8623f;opacity:.34}
  #${ID} .back-town{position:absolute;right:20px;bottom:18px;width:880px;height:276px;color:#0b160f}
  #${ID} .spin{transform-origin:117px 125px;animation:fuo-spin 90s linear infinite}@keyframes fuo-spin{to{transform:rotate(360deg)}}
  #${ID} .motes i{position:absolute;pointer-events:none}
  #${ID} .ds .motes i{bottom:-20px;width:7px;height:7px;transform:rotate(45deg);background:#ffb15c;box-shadow:0 0 14px 4px rgba(255,96,36,.65);animation:fuo-ember 10s linear infinite}
  #${ID} .mm .motes i{top:-30px;width:20px;height:12px;border-radius:0 100% 0 100%;background:#e0913a;animation:fuo-fall 11s linear infinite}#${ID} .mm .motes i:nth-child(3n){background:#c4522f}#${ID} .mm .motes i:nth-child(3n+1){background:#f0bd45}
  @keyframes fuo-ember{0%{transform:translate(0,0) rotate(45deg);opacity:0}12%{opacity:.9}100%{transform:translate(90px,-1120px) rotate(45deg) scale(.3);opacity:0}}
  @keyframes fuo-fall{0%{transform:translate(0,0) rotate(0)}100%{transform:translate(-190px,1140px) rotate(640deg)}}
  /* title */
  #${ID} .bigtitle{position:absolute;left:0;top:0;width:1060px;height:150px;--trim:#8f2a19;--trimline:#d98a4e}#${ID} .mm .bigtitle{--trimline:#a9ba6c}
  #${ID} .trim{top:120px}
  #${ID} .bigtitle b{position:absolute;left:112px;top:8px;font:italic 800 84px/1.2 "Noto Serif",serif;color:#fff8e6;letter-spacing:1px;text-shadow:0 0 10px #ffb45e,0 0 26px #ff7a2e,0 0 54px rgba(255,90,30,.7),0 4px 3px rgba(0,0,0,.6)}
  #${ID} .bigtitle b::first-letter{font-size:112px}
  #${ID} .mm .bigtitle b{font:900 76px/1.35 "Cinzel Decorative",serif;text-shadow:0 0 10px #f3d46f,0 0 26px #c79a2e,0 0 54px rgba(214,190,90,.6),0 4px 3px rgba(0,0,0,.6)}#${ID} .mm .bigtitle b::first-letter{font-size:100px}
  /* windows */
  #${ID} .w-cats-w{left:90px;top:184px;width:340px;height:606px}#${ID} .w-opts-w{left:480px;top:184px;width:1330px;height:606px}
  #${ID} .w-cats{position:absolute;left:48px;top:58px;width:244px;height:492px;display:flex;flex-direction:column;gap:6px}
  #${ID} .nm{position:relative;display:flex;align-items:center;gap:12px}
  #${ID} .cat{position:relative;height:50px;padding:0 10px 0 40px;display:flex;align-items:center;font-size:24px;font-weight:600;cursor:pointer;white-space:nowrap}
  #${ID} .mm .cat{font:700 19px Cinzel,serif}
  #${ID} .cat.gap{margin-top:auto}
  #${ID} .cat.held .rib{opacity:.86}
  #${ID} .w-plate{position:absolute;left:965px;top:200px;width:360px;height:62px;display:grid;place-items:center}
  #${ID} .w-plate span{position:relative;font:800 29px/1 "Noto Serif",serif;letter-spacing:1px;padding-bottom:4px;background:linear-gradient(#fff3bd 20%,#ffb43d 80%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 2px 0 #000) drop-shadow(0 0 1px #000)}
  #${ID} .mm .w-plate span{font-family:Cinzel,serif;font-weight:700}
  #${ID} .w-opts{position:absolute;left:92px;top:94px;width:1164px}
  #${ID} .opt{position:relative;display:flex;align-items:center;gap:16px;height:72px;padding:2px 40px 2px 46px;cursor:pointer}
  #${ID} .opt:nth-child(odd):not(.cur){background:linear-gradient(90deg,transparent,var(--band) 6%,var(--band) 94%,transparent)}
  #${ID} .opt::after{content:"";position:absolute;left:24px;right:24px;bottom:0;height:2px;background:linear-gradient(90deg,transparent,var(--rule) 8%,var(--rule) 92%,transparent)}
  #${ID} .opt.cur::after{display:none}
  #${ID} .opt .rib{top:2px}
  #${ID} .opt .nm{flex:0 0 300px;font-size:24px;font-weight:600;white-space:nowrap}
  #${ID} .rl{padding:1px 10px;font-size:16px;font-weight:600;border:2px solid currentColor;border-radius:999px}
  #${ID} .vals{position:relative;flex:1;display:flex;justify-content:flex-end;gap:6px;align-items:center}
  #${ID} .v{flex:none;padding:5px 14px;font-size:20px;font-weight:600;border-radius:999px;border:2px solid transparent;color:var(--soft);cursor:pointer;white-space:nowrap}
  #${ID} .v.on{text-shadow:none;color:var(--onink);background:var(--onbg);border-color:var(--onedge);box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 2px 3px rgba(0,0,0,.35)}
  #${ID} .v:hover:not(.on){border-color:var(--rule)}
  #${ID} .sw{display:inline-block;width:16px;height:16px;transform:rotate(45deg);border:2px solid #fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.7);vertical-align:-1px;margin:0 11px 0 2px}
  #${ID} .ar{width:42px;height:48px;display:grid;place-items:center;font-size:21px;cursor:pointer;color:var(--soft)}
  #${ID} .pips{display:flex;gap:4px;height:42px;align-items:flex-end}
  #${ID} .pip{width:36px;cursor:pointer;transform:skewX(-14deg);border:2px solid var(--rule);background:rgba(0,0,0,.08)}#${ID} .pip.on{background:var(--fill);border-color:var(--in)}
  #${ID} .track{position:relative;width:420px;height:28px;transform:skewX(-14deg);border:2px solid var(--rule);background:rgba(0,0,0,.18);cursor:pointer;overflow:hidden}#${ID} .track i{position:absolute;left:0;top:0;bottom:0}
  #${ID} .num{width:58px;text-align:right;font-size:26px;font-weight:700;font-variant-numeric:tabular-nums}
  /* inside a ribbon the text takes the ribbon's own colors */
  #${ID} .opt.cur,#${ID} .cat.cur,#${ID} .cat.held,#${ID} .ask span.cur{color:var(--r1);text-shadow:none}
  #${ID} .opt.cur .v:not(.on),#${ID} .opt.cur .ar{color:var(--r2)}
  #${ID} .opt.cur .pip:not(.on){border-color:var(--r2);opacity:.45}#${ID} .opt.cur .pip.on{background:linear-gradient(#ffe28e,#d98f2b);border-color:#7a4d12}#${ID} .opt.cur .track{border-color:var(--r2)}
  #${ID} .cur::before,#${ID} .held::before{content:"";position:absolute;z-index:2;left:-38px;top:50%;width:52px;height:34px;margin-top:-15px;background:var(--cur) no-repeat center/contain;filter:drop-shadow(1px 3px 1px rgba(0,0,0,.55))}
  #${ID} .cat::before{left:-32px!important}
  #${ID} .cur::before{animation:fuo-bob .7s ease-in-out infinite}#${ID} .held::before{display:none}
  @keyframes fuo-bob{0%,100%{transform:translateX(0)}50%{transform:translateX(-5px)}}
  #${ID} .stamp{position:absolute;right:80px;bottom:66px;width:270px;height:270px;color:var(--stamp);transform:rotate(-9deg)}#${ID} .stamp.town{width:560px;height:176px;transform:none;bottom:54px;color:var(--orn);opacity:.26}
  #${ID} .many .stamp{display:none}
  /* keys, sample, explanation */
  #${ID} .keys{position:absolute;right:0;top:812px;width:640px;height:50px}#${ID} .keys div{position:absolute;inset:0 44px 0 48px;display:flex;justify-content:flex-end;align-items:center;gap:26px;font-size:21px;color:#fbf1da}
  #${ID} .keys b{display:inline-block;min-width:30px;padding:1px 9px;margin-right:9px;border-radius:6px;background:#fbf1da;color:#2a160c;text-align:center;font-weight:700;font-size:18px}
  #${ID} .mbox{position:absolute;left:90px;top:836px;width:900px;padding:19px 31px;border:3px solid var(--medge);background:linear-gradient(180deg,var(--m1),var(--m2));color:var(--mink);box-shadow:0 0 0 2px var(--mring),0 8px 14px rgba(0,0,0,.4);font:500 21px/1.4 Signika,sans-serif;text-shadow:var(--tsh);cursor:pointer}
  #${ID} .mbox b{display:block;color:var(--mname);font-weight:700;margin-bottom:2px}
  #${ID} .mbox p{margin:0;min-height:2.8em}
  #${ID} .mbox i{position:absolute;right:10px;bottom:6px;font-size:17px;font-style:normal;color:var(--mname);visibility:hidden}
  #${ID} .mbox.done i{visibility:visible;animation:fuo-mb .8s ease-in-out infinite alternate}@keyframes fuo-mb{to{transform:translateY(3px)}}
  #${ID} .w-help{left:90px;top:1000px;width:1720px;height:64px}#${ID} .w-help span{position:absolute;inset:0 70px;display:flex;align-items:center;font-size:25px;font-weight:500;line-height:1.1}
  /* question */
  #${ID} .shade{position:absolute;inset:0;background:rgba(10,5,3,.5)}
  #${ID} .ask{left:660px;top:370px;width:600px;height:230px;text-align:center;font-size:26px;font-weight:600}
  #${ID} .ask p{position:relative;height:76px;margin:38px 60px 0;display:grid;place-items:center;line-height:1.3;text-wrap:balance}#${ID} .ask div{position:relative;display:flex;justify-content:center;gap:70px;margin-top:22px}
  #${ID} .ask span{position:relative;width:150px;height:50px;display:grid;place-items:center;cursor:pointer}#${ID} .ask em{position:relative;font-style:normal}
  #${ID} .toast{position:absolute;left:50%;top:26px;transform:translateX(-50%);padding:8px 24px;border-radius:999px;background:rgba(20,14,10,.92);border:1px solid rgba(246,234,208,.6);color:#f6ead0;font-size:22px;opacity:0;transition:opacity .2s;pointer-events:none;white-space:nowrap}#${ID} .toast.show{opacity:1}
  @media(prefers-reduced-motion:reduce){#${ID} *,#${ID} *::before{animation:none!important;transition:none!important}#${ID} .motes{display:none}}
`;

const FONT_LINK = "https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@900&family=Cinzel:wght@700&family=Noto+Serif:ital,wght@0,800;1,800&family=Signika:wght@400;500;600;700&display=swap";
function prepare() {
  if (document.getElementById(`${ID}-css`)) return;
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = FONT_LINK; document.head.appendChild(l);
  const s = document.createElement("style"); s.id = `${ID}-css`; s.textContent = CSS; document.head.appendChild(s);
  // the title fonts are fetched before the first open, so the big title never changes shape on screen
  l.addEventListener("load", () => { for (const f of ['italic 800 84px "Noto Serif"', '800 29px "Noto Serif"', '900 76px "Cinzel Decorative"', "700 19px Cinzel"]) document.fonts?.load?.(f, "Options").catch(() => {}); });
}

const chosen = (o) => o.choices?.find((c) => c.value === read(o));
function helpText() {
  if (S.ask) return ASK[S.ask.kind].hint;
  if (S.col === "opts") { const o = rows()[S.o]; return o ? chosen(o)?.hint ?? o.hint : ""; }
  return MENU[S.m].hint;
}
function optHtml(o, i) {
  const cur = S.col === "opts" && S.o === i, v = read(o); let vals;
  const arrows = (mid) => `<span class="ar" data-step="-1" data-i="${i}">◀</span>${mid}<span class="ar" data-step="1" data-i="${i}">▶</span>`;
  if (o.type === "step") vals = arrows(`<span class="pips">${Array.from({ length: 10 }, (_, n) => `<span class="pip ${n < v ? "on" : ""}" style="height:${12 + n * 2.4}px" data-set="${n + 1}" data-i="${i}"></span>`).join("")}</span>`) + `<span class="num">${v || "Off"}</span>`;
  else if (o.type === "mix") vals = arrows(`<span class="track" data-track data-i="${i}"><i style="width:${v / MIX_MAX * 100}%;background:${o.color}"></i></span>`) + `<span class="num">${v}</span>`;
  else vals = o.choices.map((c) => `<span class="v ${c.value === v ? "on" : ""}" data-set="${esc(c.value)}" data-i="${i}">${o.key === "windowColor" ? `<i class="sw" style="background:${swatch(c.value, getWindowMix())}"></i>` : ""}${esc(c.label)}</span>`).join("");
  return `<div class="opt ${cur ? "cur" : ""}" data-opt="${i}">${cur ? DECO.ribbon(1164, 68) : ""}<span class="nm">${esc(o.label)}${o.reload && qualityNeedsReload() ? '<small class="rl">After reload</small>' : ""}</span><span class="vals">${vals}</span></div>`;
}
function draw() {   // only the parts that change: the sample box keeps typing
  if (!root) return;
  const v = windowSkin(getClientOption("windowColor"), getWindowMix(), { mistilteinn: mistilteinn() });
  for (const k in v) root.style.setProperty(`--${k}`, v[k]);
  const s = stage.querySelector(".options"), q = (c) => s.querySelector(c);
  S.o = Math.max(0, Math.min(S.o, rows().length - 1));
  q(".w-help span").textContent = helpText();
  q(".w-plate span").textContent = MENU[S.m].label;
  q(".w-cats").innerHTML = MENU.map((m, i) => `<div class="cat ${m.id === "reset" ? "gap" : ""} ${S.m === i ? (S.col === "menu" && !S.ask ? "cur" : "held") : ""}" data-cat="${i}">${S.m === i ? DECO.ribbon(244, 50) : ""}<span class="nm">${esc(m.label)}</span></div>`).join("");
  q(".w-opts").innerHTML = rows().map(optHtml).join("");
  s.classList.toggle("many", rows().length > 4);
  q(".askhost").innerHTML = S.ask ? `<div class="shade"></div><div class="win ask">${DECO.frame(theme(), 600, 230, [26, 26, 26, 26])}<p>${ASK[S.ask.kind].text}</p><div>${ASK[S.ask.kind].a.map((t, i) => `<span class="${S.ask.i === i ? "cur" : ""}" data-ask="${i}">${S.ask.i === i ? DECO.ribbon(150, 50) : ""}<em>${t}</em></span>`).join("")}</div></div>` : "";
  q(".keys div").innerHTML = (S.col === "opts" ? [["▲▼", "Choose"], ["◀▶", "Change"], ["Esc", "Back"]] : [["▲▼", "Choose"], ["Enter", "Select"], ["Esc", "Title screen"]]).map(([k, t]) => `<span><b>${k}</b>${t}</span>`).join("");
}
function build() {
  const g = theme(), ds = g === "ds";
  root = document.createElement("div");
  root.id = ID; root.className = g; root.tabIndex = -1;
  root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Options");
  root.style.setProperty("--cur", `url("${ds ? HAND : MISTLE}")`);
  const town = townShapes();
  root.innerHTML = `<img class="behind" alt="" hidden><div class="dim ${g}"></div>
    <div class="stage ${g} open"><div class="options ${g}">${ds ? DECO.emblem("back-emblem") : DECO.town("back-town", town)}
      <div class="motes">${Array.from({ length: 16 }, (_, i) => `<i style="left:${(i * 617) % 1900}px;animation-delay:${-(i * 1.37) % 11}s;animation-duration:${8 + (i * 7) % 6}s"></i>`).join("")}</div>
      <div class="bigtitle">${DECO.trim(g)}<b>Options</b></div>
      <div class="win w-cats-w">${DECO.frame(g, 340, 606, [30, 34, 30, 34])}<div class="w-cats"></div></div>
      <div class="win w-opts-w">${DECO.frame(g, 1330, 606, [44, 48, 44, 44])}${ds ? DECO.emblem("stamp") : DECO.town("stamp town", town)}<div class="w-opts"></div></div>
      <div class="w-plate">${DECO.plate(360, 62)}<span></span></div>
      <div class="keys">${DECO.chevron(640, 50)}<div></div></div>
      <div class="mbox" data-sample><b>Sample</b><p></p><i>▼</i></div>
      <div class="win w-help" aria-live="polite">${DECO.bar(1720, 64)}<span></span></div>
      <div class="askhost"></div></div><div class="toast" role="status"></div></div>`;
  stage = root.querySelector(".stage");
  document.body.appendChild(root);
  document.body.classList.add("fu-options-on");
}

/** Fits the 1920x1080 screen into the window, and lays the title scene's own painting under it (Dragonslayer:
 *  its logo is a tile on the map, so the map itself is covered). */
function layout() {
  if (!root) return;
  const w = window.innerWidth, h = window.innerHeight, k = Math.min(w / W, h / H);
  stage.style.transform = `translate(${((w - W * k) / 2).toFixed(1)}px,${((h - H * k) / 2).toFixed(1)}px) scale(${k.toFixed(5)})`;
  root.style.setProperty("--side", `${Math.max(0, (w - W * k) / 2 / k).toFixed(1)}px`);
  const img = root.querySelector(".behind"), src = canvas?.scene?.background?.src;
  const show = !mistilteinn() && !!src && !/\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src);
  img.hidden = !show;
  if (!show) return;
  try {
    const r = canvas.dimensions.sceneRect, m = canvas.stage.worldTransform;
    const a = m.apply({ x: r.x, y: r.y }), b = m.apply({ x: r.x + r.width, y: r.y + r.height });
    Object.assign(img.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px` });
    if (img.getAttribute("src") !== src) img.src = src;
  } catch { img.hidden = true; }
}

// ── the sample text box ──────────────────────────────────────────────────────
const SAMPLE = "This is how story text looks and types with your options. Change something above and it plays again.";
let typing = 0;
function typeSample() {
  cancelAnimationFrame(typing);
  const box = stage?.querySelector(".mbox"); if (!box) return;
  const p = box.querySelector("p"), rate = textRate(), cps = 28 * rate, t0 = performance.now();   // 28 = dialog-ui.js DEFAULT_CPS
  let shown = -1, beep = 0; box.classList.remove("done");
  const step = (t) => {
    if (!box.isConnected) return;
    const n = rate === Infinity ? SAMPLE.length : Math.max(0, Math.min(SAMPLE.length, Math.floor((t - t0) / 1000 * cps)));
    if (n !== shown) { if (rate !== Infinity && n > 0 && SAMPLE[n - 1] !== " " && t - beep >= 55) { beep = t; sfx("blip"); } shown = n; p.textContent = SAMPLE.slice(0, n); }
    if (n < SAMPLE.length) typing = requestAnimationFrame(step); else box.classList.add("done");
  };
  step(t0);
}

let toastTimer = 0;
function toast(t) {
  const e = stage?.querySelector(".toast"); if (!e) return;
  e.textContent = t; e.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove("show"), Math.max(1600, t.length * 60));
}

// ── actions ──────────────────────────────────────────────────────────────────
async function setOpt(o, val) {
  if (!o) return;
  if (o.type) val = Math.max(0, Math.min(o.type === "mix" ? MIX_MAX : 10, val));
  if (read(o) === val) return;
  if (o.type === "step") {
    await game.settings.set("core", VOLUME[o.key], val / 10);
    if (o.key === "amb") testWind(); else if (o.key === "sfx") sfx("set");
  } else if (o.type === "mix") { await setWindowMix({ ...getWindowMix(), [o.key]: val }); sfx("set"); }
  else {
    const lite = getClientOption("liteMode");
    const ok = await setClientOption(o.key, val);
    if (!ok) { toast(o.key === "screenMode" ? "This browser did not allow full screen" : `Could not change ${o.label}`); return draw(); }
    sfx("set");
    if (lite === "on" && o.key in LITE && getClientOption("liteMode") === "off") toast("Lite mode is now off, because you changed one of its options");
  }
  draw();
  if (o.key === "textSpeed" || o.key === "windowColor") typeSample();
}
function stepOpt(i, d) {
  const o = rows()[i]; if (!o) return;
  if (o.type) return setOpt(o, read(o) + d);
  const n = o.choices.length, at = o.choices.findIndex((c) => c.value === read(o));
  return setOpt(o, o.choices[(at + d + n) % n].value);
}
function enterMenu(i) {
  S.m = i; const m = MENU[i];
  if (m.id === "back") return leave();
  sfx("ok");
  if (m.id === "reset") S.ask = { kind: "reset", i: 1 }; else { S.col = "opts"; S.o = 0; }
  draw();
}
function leave() {
  if (!S.ask && qualityNeedsReload()) { sfx("ok"); S.ask = { kind: "reload", i: 0 }; return draw(); }
  sfx("back"); close();
}
async function answer(i) {
  const kind = S.ask.kind;
  if (kind === "reload") {
    if (i !== 0) return leave();
    sfx("ok");
    return setTimeout(() => (foundry.utils.debouncedReload ? foundry.utils.debouncedReload() : location.reload()), 150);
  }
  S.ask = null;
  if (i !== 0) { sfx("back"); return draw(); }
  await resetClientOptions();
  for (const k of Object.values(VOLUME)) await game.settings.set("core", k, VOLUME_DEFAULT);
  if (!root) return;
  sfx("done"); draw(); typeSample(); toast("All options are back to default");
}

// ── keys and mouse ───────────────────────────────────────────────────────────
const elsewhere = () => !!(TS.LoadUI?._el || TS.QuitUI?._el || TS.LobbyUI?.isOpen);   // another title window opened over this one
function onKey(e) {
  if (!root || elsewhere()) return;
  const k = e.key;
  if (e.ctrlKey || e.altKey || e.metaKey || ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(k) || /^F\d+$/.test(k)) return;
  if (e.target?.closest?.("input,textarea,select,[contenteditable=true]")) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const enter = k === "Enter" && !e.repeat, d = { ArrowDown: 1, ArrowUp: -1 }[k];
  if (S.ask) {
    if (/^Arrow/.test(k)) { S.ask.i ^= 1; sfx("move"); draw(); } else if (enter) answer(S.ask.i); else if (k === "Escape") answer(1);
    return;
  }
  if (S.col === "menu") {
    if (d) { S.m = (S.m + d + MENU.length) % MENU.length; sfx("move"); draw(); }
    else if (enter || (k === "ArrowRight" && MENU[S.m].options)) enterMenu(S.m);
    else if (k === "Escape") leave();
    return;
  }
  if (d) { const n = rows().length; if (n > 1) { S.o = (S.o + d + n) % n; sfx("move"); draw(); } }
  else if (k === "ArrowLeft") stepOpt(S.o, -1);
  else if (k === "ArrowRight" || k === "Enter") stepOpt(S.o, 1);
  else if (k === "Escape") { S.col = "menu"; sfx("back"); draw(); }
}
const at = (e, a) => e.target.closest?.(`[data-${a}]`);
function onClick(e) {
  let t; e.stopPropagation();
  if (S.ask) { if ((t = at(e, "ask"))) answer(+t.dataset.ask); return; }
  if (at(e, "sample")) return typeSample();
  if ((t = at(e, "cat"))) return enterMenu(+t.dataset.cat);
  if ((t = at(e, "step"))) { S.col = "opts"; S.o = +t.dataset.i; draw(); return stepOpt(S.o, +t.dataset.step); }
  if ((t = at(e, "set"))) { S.col = "opts"; S.o = +t.dataset.i; const o = rows()[S.o], v = t.dataset.set; draw(); return setOpt(o, o.type ? +v : v); }
  if ((t = at(e, "opt"))) { S.col = "opts"; S.o = +t.dataset.opt; sfx("move"); draw(); }
}
let drag = null;   // along a color bar
const dragTo = (e) => setOpt(rows()[drag.i], Math.round((e.clientX - drag.box.left) / drag.box.width * MIX_MAX));
function onDown(e) {
  const t = at(e, "track"); if (!t || S.ask) return;
  e.preventDefault(); S.col = "opts"; S.o = +t.dataset.i;
  drag = { i: S.o, box: t.getBoundingClientRect() };
  root.setPointerCapture(e.pointerId); draw(); dragTo(e);
}
function onMove(e) {
  if (drag) return dragTo(e);
  if (e.pointerType !== "mouse") return;
  let t;
  if (S.ask) { if ((t = at(e, "ask")) && +t.dataset.ask !== S.ask.i) { S.ask.i = +t.dataset.ask; sfx("move"); draw(); } return; }
  if (S.col === "menu" && (t = at(e, "cat")) && +t.dataset.cat !== S.m) { S.m = +t.dataset.cat; sfx("move"); draw(); }
  else if (S.col === "opts" && (t = at(e, "opt")) && +t.dataset.opt !== S.o) { S.o = +t.dataset.opt; sfx("move"); draw(); }
}

// ── open / close ─────────────────────────────────────────────────────────────
const refresh = () => draw();   // a value changed elsewhere: Foundry's own sliders, Esc out of full screen
const HOOKS = ["fuClientOptionChanged", "globalPlaylistVolumeChanged", "globalAmbientVolumeChanged", "globalInterfaceVolumeChanged"];
let hookIds = [];
export function open() {
  if (root) return;
  try {
    prepare();
    S = { col: "menu", m: 0, o: 0, ask: null };
    build(); layout(); draw(); typeSample();
  } catch (e) { console.error(TAG, "could not open", e); close(); return; }
  setTimeout(() => stage?.classList.remove("open"), 220);
  document.addEventListener("keydown", onKey, true);
  root.addEventListener("click", onClick);
  root.addEventListener("pointerdown", onDown);
  root.addEventListener("pointermove", onMove);
  for (const n of ["pointerup", "pointercancel"]) root.addEventListener(n, () => { drag = null; });
  window.addEventListener("resize", layout);
  hookIds = [...HOOKS.map((h) => [h, Hooks.on(h, refresh)]), ["canvasPan", Hooks.on("canvasPan", layout)]];
  root.focus({ preventScroll: true });
}
export function close() {
  document.body.classList.remove("fu-options-on");
  if (!root) return;
  cancelAnimationFrame(typing); clearTimeout(toastTimer); stopWind();
  document.removeEventListener("keydown", onKey, true);
  window.removeEventListener("resize", layout);
  for (const [h, id] of hookIds) Hooks.off(h, id);
  hookIds = []; drag = null;
  root.remove(); root = stage = S = null;
}

TS.OptionsUI = { open, close, get isOpen() { return !!root; } };
Hooks.on("canvasReady", () => { if (canvas?.scene?.flags?.["fabula-ultima-companion"]?.oniFabula?.general?.sceneMode === TS.SCENE_MODE) prepare(); });
console.debug(TAG, "loaded.");
