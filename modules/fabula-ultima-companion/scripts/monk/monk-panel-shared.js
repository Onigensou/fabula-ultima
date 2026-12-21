/**
 * Monk — what the Bead panel, the plate chip and the class page share: asset icons (Forge library), keyword colours,
 * the bead string drawing (approved mockup class-design/dark-low-classes/hud/monk-hud.js stringHTML), the allies list.
 * Pure helpers + one injected <style> for the beads (scoped under .fu-mkb, our own class).
 */
import * as R from "./monk-rules.js";

export const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
export const forge = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MNK = "Skill Icon/FFXIVIcons Battle(PvE)/07_MNK/";
/** skill icons (the mockup's page/img files, matched by bytes to the Forge mirror) */
export const ICON = {
  beads: forge(MNK + "anatman.png"), clarity: forge(MNK + "anatman.png"), resonant: forge(MNK + "meditation.png"),
  renewal: forge(MNK + "fists_of_wind.png"), shot: forge(MNK + "the_forbidden_chakra.png"), fortress: forge(MNK + "Elixir_Burst.png"),
  crystal: forge(MNK + "riddle_of_wind.png"), beaded: forge(MNK + "masterful_blitz.png"),
};
const EL_ICON = { physical: "Bludgeon", air: "Wind", bolt: "Shock", dark: "Dark", earth: "Earth", fire: "Burn", ice: "Freeze", light: "Holy", poison: "Poison" };
const ST_ICON = { dazed: "MAGICDEFENSE DOWN", shaken: "MAGIC ATTACK DOWN", slow: "DEF DOWN", weak: "ATK DOWN", enraged: "DEFENSE DOUBLE DOWN", poisoned: "ATK DOUBLE DOWN" };
export const elIcon = (el) => forge(`Buff Icon/${EL_ICON[el] ?? EL_ICON.physical}.png`);
export const stIcon = (st) => forge(`Buff Icon/${ST_ICON[st] ?? ST_ICON.dazed}.png`);
export const ELCOL = { physical: "#c9b79a", air: "#7fe0b0", bolt: "#ffd84a", dark: "#a07ae0", earth: "#c99a5a", fire: "#ff7a3c", ice: "#8fd8ff", light: "#fff0a0", poison: "#b4e05a" };
/** what each status does (hover text) */
export const ST_TEXT = { dazed: "Your INS die is one size smaller.", shaken: "Your WLP die is one size smaller.", slow: "Your DEX die is one size smaller.",
  weak: "Your MIG die is one size smaller.", enraged: "Your DEX and INS dice are one size smaller.", poisoned: "Your MIG and WLP dice are one size smaller." };
/** the three benefit kinds (Clarity rows) */
export const KIND = {
  imm: { n: "Immunity", sub: "to a status", pool: "st", col: "#e8b64a" },
  pierce: { n: "Ignore Resistances", sub: "your attacks and spells of a type", pool: "el", col: "#ff7a5c" },
  res: { n: "Resistance", sub: "to a damage type", pool: "el", col: "#6fa8ff" },
};
export const optIcon = (k, v) => (KIND[k]?.pool === "st" ? stIcon(v) : elIcon(v));
export const optName = (k, v) => (v == null ? "Choose…" : KIND[k]?.pool === "st" ? R.ST_LABEL[v] ?? v : R.EL_LABEL[v] ?? v);
export const optPool = (k) => (KIND[k]?.pool === "st" ? R.STATUSES : R.ELEMENTS);

/** the bead string: Resolve beads from the clasp (left), then Core, then empty places up to the limit. */
export function slotsOf(core, res, lim) {
  const c = Math.max(0, core | 0), r = Math.max(0, res | 0);
  return [...Array(r).fill("r"), ...Array(c).fill("c"), ...Array(Math.max(0, (lim | 0) - c - r)).fill("e")];
}
const ORB = { r: "Resolve bead", c: "Core bead", e: "Empty place" };
/**
 * One bead string (the mockup's drawing). o = { core, res, lim, w, size, sag, mini, lift (beads lifted off the right end),
 * pairs (draw the Resolve pair brackets), clarSl, land: [slot index…], grab (beads are draggable), next (mark the next bead) }
 */
export function stringHTML(o) {
  const { core = 0, res = 0, lim = 3, w, size, sag, mini = false, lift = 0, pairs = false, clarSl = 0, land = [], grab = false, next = false, sel = false } = o;
  // the spend panel (approved mockup spend r4): picks = the slot indexes the player clicked (those exact beads rise), tag(i) = the
  // A/B/C letter with several targets, anim = { i, dir } the bead sliding up (1) or back down (-1), click = beads are buttons
  const { picks = null, tag = null, anim = null, click = false } = o;
  const s = slotsOf(core, res, lim), n = Math.max(1, s.length), filled = core + res, pad = mini ? size * 0.7 : size * 1.25, x0 = pad, x1 = w - size * 0.7;
  const y0 = mini ? size * 0.55 : size * 0.62, h = y0 + sag + size * (mini ? 0.55 : pairs ? 1.55 : 0.9);
  const pt = (t) => ({ x: x0 + (x1 - x0) * t, y: y0 + 4 * sag * t * (1 - t) });
  const at = (i) => pt((i + 0.5) / n);
  const f = (x) => Math.round(x * 10) / 10;
  let out = `<svg class="mk-cord" width="${f(w)}" height="${f(h)}" viewBox="0 0 ${f(w)} ${f(h)}" aria-hidden="true"><path d="M ${f(x0 - pad * 0.55)} ${f(y0 - 1)} Q ${f((x0 + x1) / 2)} ${f(y0 + 2 * sag)} ${f(x1)} ${f(y0)}" fill="none" style="stroke:var(--mk-cord, #6b4a2c)" stroke-width="${mini ? 1.6 : 2.4}" stroke-linecap="round"/>`;
  if (!mini) out += `<path d="M ${f(x0 - pad * 0.55)} ${f(y0)} l -3 ${f(size * 0.9)} M ${f(x0 - pad * 0.55)} ${f(y0)} l 2 ${f(size * 0.95)} M ${f(x0 - pad * 0.55)} ${f(y0)} l 6 ${f(size * 0.85)}" style="stroke:var(--mk-tassel, #b8862f)" stroke-width="2" stroke-linecap="round"/>`;
  out += "</svg>";
  out += `<i class="mk-guru" style="left:${f(x0 - pad * 0.55 - size * 0.3)}px;top:${f(y0 - size * 0.3)}px;width:${f(size * 0.6)}px;height:${f(size * 0.6)}px"></i>`;
  s.forEach((k, i) => {
    if (picks) {
      const p = at(i), on = k !== "e" && picks.includes(i), an = anim && anim.i === i ? (anim.dir > 0 ? " rise" : " fall") : "";
      out += `<span class="mk-bead ${k}${on ? " picked" : ""}${an}" style="left:${f(p.x - size / 2)}px;top:${f(p.y - size / 2)}px;width:${f(size)}px;height:${f(size)}px;"`
        + (click && k !== "e" ? ` data-mkp="${i}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${ORB[k]}: ${on ? "marked to spend, click to keep it" : "click to spend it"}"` : "")
        + `>${on && tag ? `<b class="mk-badge">${tag(i)}</b>` : ""}</span>`;
      return;
    }
    const p = at(i), lifted = k !== "e" && i >= filled - lift, ld = land.indexOf(i), isNext = next && i === filled - lift - 1;
    const drag = grab && k !== "e" && !lifted;
    out += `<span class="mk-bead ${k}${lifted ? " lifted" : ""}${ld >= 0 ? " land" : ""}${isNext ? (sel ? " next sel" : " next") : ""}" style="left:${f(p.x - size / 2)}px;top:${f(p.y - size / 2)}px;width:${f(size)}px;height:${f(size)}px;${ld >= 0 ? `animation-delay:${ld * 0.18}s` : ""}"${drag ? ` data-mkbead="${i}" tabindex="0" role="button" aria-label="${ORB[k]}: drag onto a target"` : ""}${mini ? "" : ` data-tip="bead:${k}"`}></span>`;
  });
  if (pairs) for (let p = 0; p * 2 + 1 < res; p++) {
    const a = at(p * 2), b = at(p * 2 + 1), broken = p * 2 + 1 >= filled - lift, spare = p >= clarSl;
    out += `<span class="mk-pair${broken ? " drop" : spare ? " spare" : ""}" style="left:${f(a.x - 4)}px;top:${f(Math.max(a.y, b.y) + size * 0.58)}px;width:${f(b.x - a.x + 8)}px" data-tip="pair:${p}"><b>${spare ? "+" : p + 1}</b></span>`;
  }
  return `<div class="fu-mkb mk-string${mini ? " mini" : ""}" data-mkstring="1" style="width:${f(w)}px;height:${f(h)}px">${out}</div>`;
}

/** bead + string CSS, shared by the panel (#fu-monk-root), the plate chip and the party card (.fu-mkg), the class page */
const BEAD_CSS = `
.fu-mkb.mk-string { position: relative; flex: none; }
.fu-mkb .mk-cord { position: absolute; left: 0; top: 0; overflow: visible; }
.fu-mkb .mk-guru { position: absolute; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #c99a62, #6b4a2c 70%); box-shadow: 0 1px 2px rgba(0,0,0,.4); }
.fu-mkb .mk-bead { position: absolute; box-sizing: border-box; border-radius: 50%; transition: transform .25s, opacity .25s; }
.fu-mkb .mk-bead.c { background: radial-gradient(circle at 34% 28%, #fffef6 0 14%, #fbe7ad 38%, #e2b85a 70%, #a77a26 100%); box-shadow: 0 0 0 1px rgba(110,74,20,.55), 0 0 10px rgba(255,214,120,.55); }
.fu-mkb .mk-bead.r { background: radial-gradient(circle at 34% 28%, #f4fbff 0 14%, #a9d4ff 38%, #4f95e8 70%, #24509e 100%); box-shadow: 0 0 0 1px rgba(20,50,110,.55), 0 0 10px rgba(110,170,255,.6); }
.fu-mkb .mk-bead.e { border: 2px dashed var(--mk-empty, rgba(107,74,44,.5)); background: var(--mk-emptybg, rgba(255,255,255,.25)); }
.fu-mkb.mini .mk-bead.e { border-width: 1px; }
.fu-mkb.mini .mk-bead.c { box-shadow: 0 0 0 1px rgba(110,74,20,.55), 0 0 5px rgba(255,214,120,.5); }
.fu-mkb.mini .mk-bead.r { box-shadow: 0 0 0 1px rgba(20,50,110,.55), 0 0 5px rgba(110,170,255,.55); }
.fu-mkb .mk-bead[data-mkbead] { cursor: grab; }
.fu-mkb .mk-bead[data-mkbead]:hover, .fu-mkb .mk-bead[data-mkbead]:focus-visible { transform: translateY(-3px) scale(1.08); outline: none; }
.fu-mkb .mk-bead.sel { transform: translateY(-5px) scale(1.12); box-shadow: 0 0 0 3px #e8a43a, 0 0 14px rgba(232,164,58,.8); }
.fu-mkb .mk-bead.lifted { opacity: .22; transform: translateY(-6px) scale(.86); filter: grayscale(.4); }
.fu-mkb .mk-bead.dragging { opacity: .35; }
.fu-mkb .mk-bead.c, .fu-mkb .mk-bead.r { animation: fuMkBreath 4.8s ease-in-out infinite; }
.fu-mkb .mk-bead.r { animation-delay: -2.4s; }
@keyframes fuMkBreath { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.1); } }
.fu-mkb .mk-bead.land { animation: fuMkLand .75s cubic-bezier(.3,1.5,.5,1) both; }
@keyframes fuMkLand { 0% { transform: translateY(-34px) scale(.6); opacity: 0; } 55% { transform: translateY(2px) scale(1.12, .88); opacity: 1; } 78% { transform: translateY(-2px) scale(.96, 1.04); } 100% { transform: none; } }
.fu-mkb .mk-pair { position: absolute; height: 7px; box-sizing: border-box; border: 2px solid #4f95e8; border-top: 0; border-radius: 0 0 8px 8px; }
.fu-mkb .mk-pair b { position: absolute; left: 50%; top: 4px; transform: translateX(-50%); display: grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: #3a78d8; color: #fff; font: 800 10px Inter, sans-serif; }
.fu-mkb .mk-pair.spare { border-color: rgba(107,74,44,.4); } .fu-mkb .mk-pair.spare b { background: #a89a84; }
.fu-mkb .mk-pair.drop { border-color: #c8402c; border-style: dashed; } .fu-mkb .mk-pair.drop b { background: #c8402c; }
.fu-mkb.mk-string.hot { border-radius: 14px; background: rgba(232,164,58,.18); box-shadow: 0 0 0 2px #e8a43a; }
.fu-mkb .mk-bead.next { box-shadow: 0 0 0 2px rgba(232,164,58,.85), 0 0 12px rgba(255,214,120,.6); }
.fu-mkb .mk-bead.next::after { content: ""; position: absolute; left: 50%; top: -9px; width: 0; height: 0; margin-left: -4px; border: 4px solid transparent; border-top-color: #e8a43a; }
@media (prefers-reduced-motion: reduce) { .fu-mkb .mk-bead { animation: none !important; } }
`;
export function ensureBeadCss() {
  if (typeof document === "undefined" || document.getElementById("fu-monk-beads-css")) return;
  const s = document.createElement("style");
  s.id = "fu-monk-beads-css";
  s.textContent = BEAD_CSS;
  document.head.appendChild(s);
}

/** Lit Clarity benefits as small icons (chip / card / panel). */
export const litIconsHTML = (view, cls = "mk-lit") => (view?.lit ?? []).map((p) =>
  `<img class="${cls}" src="${optIcon(p.k, p.v)}" alt="" style="--kc:${KIND[p.k]?.col ?? "#8a7457"}" data-tip="lit:${p.k}:${p.v}">`).join("");

/**
 * The Monk's allies (Resonant Clarity recipients): in a running battle the other player characters in it; otherwise
 * the party (database actor's member list), falling back to every player-owned character.
 * → [{ actorUuid, name, img }]
 */
export async function alliesOf(actor) {
  const out = [], seen = new Set([actor?.id]);
  const push = (a) => { if (!a || seen.has(a.id)) return; seen.add(a.id); out.push({ actorUuid: a.uuid, name: a.name, img: a.img }); };
  // In a Battle Director battle `game.combat` is empty: read the director's combatants, the same list and order the
  // engine shares to (monk-passives.js recipientsOf). Was: game.combat → fell through to the whole party (Hina listed
  // while not in the fight, user 12-22).
  try {
    const { battleAllies } = await import("./monk-passives.js");
    const { combatTokens } = await import("./monk-play.js");
    if (actor && combatTokens().some((x) => x.actor === actor || x.actor?.uuid === actor.uuid || x.actor?.id === actor.id)) {
      // every living ally (each shared Clarity row lists the ones picked for it, any of them)
      for (const a of battleAllies(actor)) push(a);
      return out;
    }
  } catch (e) { console.warn("[FU Monk] allies from the battle failed", e); }
  const combat = game.combat;
  const inFight = combat?.combatants?.some?.((c) => c.actor?.id === actor?.id);
  if (inFight) {
    for (const c of combat.combatants) { const a = c.actor; if (a && a.type === "character" && !c.defeated) push(a); }
    return out;
  }
  try {
    const db = (await globalThis.FUCompanion?.api?.getCurrentGameDb?.())?.db ?? null;
    const props = db?.system?.props ?? {};
    for (let i = 1; i <= 8; i++) {
      const raw = String(props[`member_id_${i}`] ?? "").trim();
      if (raw) push(game.actors?.get(raw.startsWith("Actor.") ? raw.slice(6) : raw));
    }
  } catch { /* no party actor */ }
  if (!out.length) for (const a of game.actors ?? []) if (a.type === "character" && a.hasPlayerOwner) push(a);
  return out;
}

/** The recipients that share: recips (picked) or the first 3 allies (null = auto). */
export const recipsShown = (recips, allies) => (Array.isArray(recips) ? recips : allies.slice(0, 3).map((a) => a.actorUuid));

/** A skill item's description as plain lines (hover text reads the world's own skill text). */
export function skillLines(actor, names) {
  const want = new Set((names ?? []).map((n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, "")));
  const items = actor?.items?.contents ?? [...(actor?.items ?? [])];
  const it = items.find((i) => want.has(String(i.name).toLowerCase().replace(/[^a-z0-9]/g, "")));
  const html = String(it?.system?.props?.description ?? it?.system?.description ?? "");
  const txt = html.replace(/<\/(p|li|div)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/@UUID\[[^\]]+\]\{([^}]+)\}/g, "$1")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return { item: it ?? null, lines: txt.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6) };
}
