/**
 * Chanter — the Stave gauge on the battle HUD (approved HUD mockup r2: plate row 3 + compact card).
 * Plate: a treble clef and a mini staff with the last verse (dynamic mark + a note in the key's colour), the tone icon,
 * the Verse pip (Ready / Sung this turn), chips for Sound Barrier / Power Chord / Resonance (lit while active), and the
 * Theme Song record (spins in the key's colour while it plays, grey once used this battle).
 * Compact card: a tiny record + the verse pip. Click: the Party Menu's Songbook page.
 * Redraws: AE create/update/delete (HUD hook) and chanter flag writes (touches).
 */
import * as R from "./chanter-rules.js";
import { esc, staffSVG, vinylSVG, DYN, ensureCss } from "./chanter-ui.js";
import { registerClassGauge } from "../shared/class-gauges.js";

const NS = R.NS;
const fxs = (actor) => actor?.effects?.contents ?? [...(actor?.effects ?? [])];
const hasAe = (actor, name) => fxs(actor).some((e) => !e.disabled && e.name === name);
const itemOf = (actor, name) => (actor?.items?.contents ?? [...(actor?.items ?? [])]).find((i) => i.name === name) ?? null;
const combatId = () => String(globalThis.__fudActiveDCombat?.combatId ?? game.combat?.id ?? "scene");

function state(actor) {
  const keys = R.keysOf(actor);
  const last = actor.getFlag?.(NS, "chanter.lastVerse") ?? null;
  const lastFresh = last && String(last.combat ?? "") === combatId() ? last : null;
  const theme = R.themeOf(actor);
  const playing = R.playingTheme(actor);
  const used = actor.getFlag?.(NS, "chanter.themeUsed") === combatId();
  const tKey = keys.find((k) => k.name.toLowerCase() === String(playing?.key || theme?.key || "").toLowerCase());
  return {
    last: lastFresh, lastKey: lastFresh ? keys.find((k) => k.name === lastFresh.key) ?? null : null,
    sung: hasAe(actor, R.NAMES.sung),
    barrier: itemOf(actor, "Sound Barrier") ? { sl: Math.max(1, Number(itemOf(actor, "Sound Barrier").system?.props?.level) || 1), on: hasAe(actor, R.NAMES.barrier) } : null,
    chord: itemOf(actor, "Power Chord") ? { on: hasAe(actor, R.NAMES.chord) } : null,
    resonance: itemOf(actor, "Resonance") ? { on: !!lastFresh && lastFresh.volume !== "medium" } : null,
    theme: theme ? { name: theme.name, key: theme.key, col: tKey?.col ?? "#e07ab8", st: playing ? "playing" : used ? "spent" : "ready" } : null,
  };
}

function plate(actor) {
  const S = state(actor);
  const L = S.last;
  const y = L ? { low: 20, medium: 15, high: 10 }[L.volume] ?? 15 : 15;
  const notes = L
    ? `<text class="dyn" x="4" y="22">${DYN[L.volume] ?? ""}</text><circle cx="60" cy="${y}" r="6" fill="${esc(S.lastKey?.col ?? "#e07ab8")}" stroke="#2a2016" stroke-width="1.5"/><line x1="66" x2="66" y1="${y}" y2="-4" stroke="#2a2016" stroke-width="1.5"/>`
    : `<text class="rest" x="22" y="21">𝄽</text><text class="rest" x="62" y="21">𝄽</text>`;
  const tip = L ? `Last verse: ${R.VOLUMES[L.volume]?.name ?? ""} · ${L.key} · ${L.tone}` : "No verse yet this battle";
  const pip = S.sung ? `<span class="fu-chg-pip sung" data-tooltip="Verse sung this turn">♪<i>Sung</i></span>` : `<span class="fu-chg-pip ready" data-tooltip="You can sing a verse this turn">♪<i>Ready</i></span>`;
  const chips = [];
  if (S.barrier) chips.push(`<span class="fu-chg-chip${S.barrier.on ? " on" : ""}" data-tooltip="Sound Barrier: −${S.barrier.sl} physical damage until your next turn (after a Medium or High verse)"><img src="${esc(R.ICON.magichant)}" alt=""><b>${S.barrier.sl}</b></span>`);
  if (S.chord) chips.push(`<span class="fu-chg-chip${S.chord.on ? " on" : ""}" data-tooltip="Power Chord: any doubles on an Accuracy Check is a critical"><img src="${esc(R.ICON.chord)}" alt=""></span>`);
  if (S.resonance) chips.push(`<span class="fu-chg-chip${S.resonance.on ? " on" : ""}" data-tooltip="Resonance (arcane weapon): Rally or Echo after a verse that touches an enemy"><img src="${esc(R.ICON.resonance)}" alt=""></span>`);
  const T = S.theme;
  const vinyl = T ? `<span class="fu-chg-vinyl ${T.st}" style="--kc:${esc(T.col)}" data-tooltip="Theme Song: ${esc(T.name)}${T.key ? ` (${esc(T.key)})` : ""} · ${{ ready: "ready", playing: "now playing", spent: "played this battle" }[T.st]}">
      <span class="disc">${vinylSVG(T.col, 30)}</span><span class="sleeve"><span class="art"></span></span></span>` : "";
  return `<div class="dhud-ritem fu-chg" data-chanter-gauge role="button">
    <span class="fu-chg-clef">𝄞</span><span class="fu-chg-staff" data-tooltip="${esc(tip)}">${staffSVG(84, 30, notes)}</span>
    ${L ? `<img class="fu-chg-tone" src="${esc(R.ICON[L.tone] ?? R.ICON.magichant)}" alt="" data-tooltip="${esc(L.tone)}">` : ""}${pip}
    ${chips.length || vinyl ? `<span class="fu-chg-sep"></span>${chips.join("")}${vinyl}` : ""}</div>`;
}

function card(actor) {
  const S = state(actor);
  const T = S.theme;
  return `<span class="fu-chg-card" data-chanter-gauge>${T ? `<span class="fu-chg-cv ${T.st}" data-tooltip="Theme Song: ${esc(T.name)}">${vinylSVG(T.col, 26)}</span>` : ""}`
    + `<span class="fu-chg-cp ${S.sung ? "sung" : "ready"}" data-tooltip="${S.sung ? "Sang this turn" : "Can sing this turn"}">♪</span></span>`;
}

const CSS = `
.fu-chg { display: flex; align-items: center; gap: 6px; pointer-events: auto; cursor: pointer; }
.fu-chg-clef { font: 28px/1 "Noto Music", serif; color: #6a4a1e; margin: -6px -2px 0 0; }
.fu-chg-staff { display: inline-block; padding: 0 3px; border-radius: 6px; background: rgba(255,250,235,.7); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); line-height: 0; }
.fu-chg-tone { width: 24px; height: 24px; border-radius: 6px; box-shadow: 0 0 0 1px #6a5a44; border: 0; }
.fu-chg-pip { display: inline-flex; align-items: center; gap: 3px; height: 24px; padding: 0 8px; border-radius: 99px; font: 900 15px/1 "Noto Music", Inter, sans-serif; }
.fu-chg-pip i { font: 800 10px Inter, sans-serif; font-style: normal; letter-spacing: .06em; text-transform: uppercase; }
.fu-chg-pip.ready { background: linear-gradient(#ffe7a6, #e8b44c); color: #5a3606; box-shadow: 0 0 0 1px #9a6c1e, 0 0 10px rgba(232,180,76,.7); animation: fuChBreathe 2.2s ease-in-out infinite; }
.fu-chg-pip.sung { background: #d9d0bf; color: #7d705d; box-shadow: 0 0 0 1px #a89a82; }
.fu-chg-sep { width: 1px; height: 22px; background: rgba(122,106,85,.45); }
.fu-chg-chip { position: relative; width: 24px; height: 24px; border-radius: 6px; filter: grayscale(1) opacity(.45); }
.fu-chg-chip.on { filter: none; box-shadow: 0 0 0 2px #e8b44c, 0 0 8px rgba(232,180,76,.8); }
.fu-chg-chip img { width: 100%; height: 100%; border-radius: 6px; display: block; border: 0; }
.fu-chg-chip b { position: absolute; right: -5px; bottom: -6px; min-width: 14px; padding: 0 3px; border-radius: 7px; font: 800 10px/14px Inter, sans-serif; background: #3a3228; color: #fff; text-align: center; }
.fu-chg-vinyl { position: relative; width: 50px; height: 30px; flex: none; }
.fu-chg-vinyl .sleeve { position: absolute; right: 0; top: 0; width: 30px; height: 30px; border-radius: 4px; background: linear-gradient(135deg, #2a1f33, #120c18); border: 1.5px solid #b7935a; overflow: hidden; z-index: 2; box-sizing: border-box; }
.fu-chg-vinyl .art { position: absolute; inset: 5px; border-radius: 50%; background: var(--kc); opacity: .55; filter: blur(4px); }
.fu-chg-vinyl .disc { position: absolute; right: 12px; top: 0; z-index: 1; transition: right .5s cubic-bezier(.3,1.5,.5,1); line-height: 0; }
.fu-chg-vinyl.playing .disc { right: 20px; filter: drop-shadow(0 0 6px var(--kc)); }
.fu-chg-vinyl.playing .disc svg { animation: fuChSpin 2.4s linear infinite; }
.fu-chg-vinyl.spent { filter: grayscale(1) brightness(.8); } .fu-chg-vinyl.spent .disc { right: 6px; }
.fu-chg-card { display: inline-flex; align-items: center; gap: 3px; pointer-events: auto; }
.fu-chg-cv { display: grid; place-items: center; line-height: 0; }
.fu-chg-cv.playing svg { animation: fuChSpin 2.4s linear infinite; filter: drop-shadow(0 0 4px #e07ab8); }
.fu-chg-cv.spent { filter: grayscale(1) opacity(.5); }
.fu-chg-cp { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; font: 900 13px "Noto Music", serif; }
.fu-chg-cp.ready { background: linear-gradient(#ffe7a6, #e8b44c); color: #5a3606; box-shadow: 0 0 0 1px #9a6c1e; }
.fu-chg-cp.sung { background: #d9d0bf; color: #7d705d; }
.fu-chg:active { transform: scale(1.04,.94); transition: transform .07s; }
@media (prefers-reduced-motion: reduce) { .fu-chg-pip, .fu-chg-vinyl svg, .fu-chg-cv svg { animation: none !important; } }
`;

export function installGauge() {
  ensureCss();
  registerClassGauge({
    id: "chanter",
    applies: (actor) => !!itemOf(actor, "Magichant"),
    sig: (actor) => { const S = state(actor); return [S.last, S.sung, S.barrier, S.chord, S.resonance, S.theme]; },
    plate, card, css: CSS,
    touches: (diff) => !!foundry.utils.getProperty(diff, `flags.${NS}.chanter`) || !!foundry.utils.getProperty(diff, `flags.${NS}.-=chanter`),
    mount(host, actor) {
      host.querySelectorAll("[data-chanter-gauge]").forEach((el) => el.addEventListener("click", (e) => {
        e.stopPropagation();
        globalThis.FUCompanion?.api?.chanter?.openClassPage?.(actor);
      }));
    },
  });
}
