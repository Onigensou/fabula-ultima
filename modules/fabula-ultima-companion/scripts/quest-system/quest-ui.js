// Quest system — small UI pieces the Journal, the field tracker and the GM
// editor share: the guild crest, kind icons, giver faces, reward chips, dates.

export const QUESTS = () => globalThis.FU?.Quests;

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

// The Main Quest emblem (mockup r4.1): a gold shield, crossed blades, a red stone.
export const CREST = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3l14 5v10c0 9-6 15-14 19C12 33 6 27 6 18V8z" fill="#caa44d" stroke="#f4d488" stroke-width="1.5"/><path d="M13 27l14-14M27 27L13 13" stroke="#3b2410" stroke-width="3" stroke-linecap="round"/><circle cx="20" cy="20" r="3.4" fill="#8b0000" stroke="#3b2410" stroke-width="1.2"/></svg>';

const SOUND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound";
export const QSND = {
  bell: `${SOUND}/Soundboard/Bell3.ogg`,        // new quest
  tick: `${SOUND}/Success_1.wav`,               // a task done
  done: `${SOUND}/success_4.wav`,               // quest complete
  ready: `${SOUND}/success_3.wav`,              // ready to report
  move: `${SOUND}/BattleCursor_2.wav`,
  ok: `${SOUND}/BattleCursor_4.wav`,
  back: `${SOUND}/BattleCursor_1.wav`,
};
export function qplay(src, volume = 0.55) {
  try { foundry.audio.AudioHelper.play({ src, volume, loop: false }, false); } catch { /* decoration */ }
}

export const kindOf = (k) => QUESTS()?.kindOf?.(k) ?? { label: "Quest", plural: "Quests", c: "#9ccf7a", d: "#2f5a1a", t: "#c6ecaa", icon: "fa-scroll" };

/** The small type icon in front of a quest name. Ready side quests show the return arrow. */
export function kindIcon(q, cls = "qi") {
  const k = kindOf(q.kind);
  if (k.icon === "crest") return `<span class="${cls} crest" title="${esc(k.label)}">${CREST}</span>`;
  if (q.status === "ready") return `<span class="${cls} rep" title="Ready to report"><i class="fas fa-reply"></i></span>`;
  return `<span class="${cls}" title="${esc(k.label)}"><i class="fas ${esc(k.icon)}"></i></span>`;
}

/** A round giver face. No giver: the crest for a Main Quest, a person icon otherwise. */
export function faceHtml(q, { badge = "" } = {}) {
  const k = kindOf(q.kind);
  const url = q.giver ? QUESTS()?.face?.(q.giver) : "";
  if (url) return `<span class="qj-face" style="--rg:${k.c}"><img src="${esc(url)}" alt="" onerror="this.remove()">${badge}</span>`;
  if (k.icon === "crest") return `<span class="qj-face crest" style="--rg:${k.c}">${CREST}${badge}</span>`;
  return `<span class="qj-face none" style="--rg:${k.c}"><i class="fas fa-user"></i>${badge}</span>`;
}

/** Item image for a reward: what the GM dropped, else the world item of that name. */
export function rewardImg(r) {
  if (r.img) return r.img;
  if (r.type !== "item") return "";
  const want = String(r.item ?? "").trim().toLowerCase();
  const it = (game.items?.contents ?? []).find((i) => i.name.trim().toLowerCase() === want && !i.system?.container);
  return it?.img ?? "";
}

// The game's zenit coin (same art as the Party Menu's Party Total).
const ZENIT_ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/GP.png";
export function zenitGlyph() {
  return `<img class="qj-rimg" src="${ZENIT_ICON}" alt="">`;
}

/** { icon html, label } for one reward as players see it. */
export function rewardView(r) {
  if (r.type === "hidden") return { icon: '<i class="fas fa-question qj-unk"></i>', label: "???" };
  if (r.type === "zenit") return { icon: zenitGlyph(), label: `${Number(r.amount ?? 0).toLocaleString("en-US")} z` };
  if (r.type === "text") return { icon: '<i class="fas fa-handshake qj-unk"></i>', label: r.text || "(a promise)" };
  if (r.type === "item") {
    const img = rewardImg(r);
    return { icon: img ? `<img class="qj-rimg" src="${esc(img)}" alt="">` : '<i class="fas fa-box qj-unk"></i>', label: `${r.item}${r.qty > 1 ? ` ×${r.qty}` : ""}` };
  }
  const custom = QUESTS()?.rewardLabel?.(r);
  return { icon: '<i class="fas fa-gift qj-unk"></i>', label: custom ?? r.type };
}

/** "Day 3 · Afternoon" (the time system's calendar text when there is one). */
export function stampText(t) {
  if (!t) return "";
  const d = globalThis.FU?.Time?.dateOf?.(t.day);
  const p = String(t.period ?? "").replace(/^./, (c) => c.toUpperCase());
  return `${d?.text ?? `Day ${t.day}`}${p ? ` · ${p}` : ""}`;
}

export const STATUS_LABEL = { heard: "Heard, not taken", active: "Active", ready: "Ready to report", done: "Done", failed: "Failed", missed: "Missed" };
