// Title screen Options — ornaments, drawn as SVG at exact sizes.
//
// Carried over unchanged from the approved mockup (round 5, deco.js,
// claude.ai/artifact/4Pfw9HBEk9TtUAWDYWPpyW). Colors come from the window color
// through CSS variables (--orn, --o1, --w1 ...: shared/window-skin.js).
// Dragonslayer = claws and the logo's wing; Mistilteinn = mistletoe and the
// logo's town (its shapes come from title-stage.js).
export const DECO = (() => {
  const svg = (w, h, body, cls = "") => `<svg class="deco ${cls}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;
  let uid = 0;
  const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(${a})"/><stop offset="1" style="stop-color:var(${b})"/></linearGradient>`;
  // corner ornaments, drawn for the top-left corner
  const claw = `<path d="M0 0 L46 0 Q28 5 21 21 Q5 28 0 46Z" fill="var(--orn)"/><path d="M26 26 L38 16 L36 36 L16 38Z" fill="none" stroke="var(--orn)" stroke-width="3"/><circle cx="29" cy="29" r="3.5" fill="var(--orn)"/><path d="M50 3 Q74 4 84 15 Q68 11 58 14 Q66 20 64 28 Q58 14 46 12Z M3 50 Q4 74 15 84 Q11 68 14 58 Q20 66 28 64 Q14 58 12 46Z" fill="var(--orn)"/>`;
  const leaf = (x, y, r, s = 1) => `<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="M0 0 C8 -11 26 -12 36 -2 C26 8 9 9 0 0Z" fill="var(--orn)"/>`;
  const berry = (x, y, r = 6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fbf7ea" stroke="var(--orn)" stroke-width="2"/>`;
  const sprig = `<path d="M10 10 Q50 6 88 14 M10 10 Q6 50 14 88" fill="none" stroke="var(--orn)" stroke-width="3"/>${leaf(16, 12, 38, 1.1)}${leaf(44, 9, 24, .9)}${leaf(66, 11, -8, .8)}${leaf(9, 44, 66, .9)}${leaf(11, 66, 98, .8)}${berry(14, 14, 8)}${berry(29, 9, 5.5)}${berry(9, 29, 5.5)}`;
  const corners = (w, h, c) => [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]].map(([x, y, a, b]) => `<g transform="translate(${x} ${y}) scale(${a} ${b})"><g transform="translate(13 13)">${c}</g></g>`).join("");
  // a border that thins out away from the corners
  function teeth(len, n, vertical, mm) { let s = ""; for (let i = 0; i < n; i++) { const x = 104 + i * 15, k = 1 - i / n, r = 6.5 * k + .8;
      for (const p of [x, len - x]) { const [cx, cy] = vertical ? [0, p] : [p, 0]; s += mm ? `<circle cx="${cx}" cy="${cy}" r="${(r * .62).toFixed(1)}"/>` : `<path d="M${cx - r} ${cy} L${cx} ${cy - r} L${cx + r} ${cy} L${cx} ${cy + r}Z"/>`; } } return s; }
  // a whole window: outer plate, ornaments, inner panel
  function frame(game, w, h, m) { const id = "fr" + (++uid), mm = game === "mm", n = 13, [l, t, r, b] = m, iw = w - l - r, ih = h - t - b, c = Math.min(1, Math.min(w, h) / 430);
    const outer = `M${n} 1.5 H${w - n} L${w - 1.5} ${n} V${h - n} L${w - n} ${h - 1.5} H${n} L1.5 ${h - n} V${n}Z`;
    const nail = (x, y) => `<path d="M${x - 11} ${y} L${x} ${y - 11} L${x + 11} ${y} L${x} ${y + 11}Z" fill="var(--in)" stroke="var(--o1)" stroke-width="2"/>`;
    return svg(w, h, `<defs>${grad(id + "o", "--o1", "--o2")}${grad(id + "i", "--w1", "--w2")}</defs>
      <path d="${outer}" fill="url(#${id}o)" stroke="var(--edge)" stroke-width="3"/><rect x="8" y="8" width="${w - 16}" height="${h - 16}" fill="none" stroke="var(--orn)" stroke-width="1.5" opacity=".75"/>
      <g fill="var(--orn)"><g transform="translate(0 ${t / 2 - 1})">${teeth(w, w > 600 ? 17 : 4, false, mm)}</g><g transform="translate(0 ${h - b / 2 + 1})">${teeth(w, w > 600 ? 17 : 4, false, mm)}</g><g transform="translate(${l / 2} 0)">${teeth(h, 9, true, mm)}</g><g transform="translate(${w - r / 2} 0)">${teeth(h, 9, true, mm)}</g></g>
      <rect x="${l}" y="${t}" width="${iw}" height="${ih}" fill="url(#${id}i)" stroke="var(--in)" stroke-width="5"/><rect x="${l + 7}" y="${t + 7}" width="${iw - 14}" height="${ih - 14}" fill="none" stroke="var(--in)" stroke-width="1.5" opacity=".45"/>
      ${corners(w, h, `<g transform="scale(${c})">${mm ? sprig : claw}</g>`)}${mm ? "" : [[l, t], [w - r, t], [l, h - b], [w - r, h - b]].map((p) => nail(...p)).join("")}`, "fr"); }
  // plate over the panel's edge
  function plate(w, h) { const k = h / 2; return svg(w, h, `<path d="M${k} 2 H${w - k} L${w - 3} ${k} L${w - k} ${h - 2} H${k} L3 ${k}Z" fill="var(--plate)" stroke="var(--edge)" stroke-width="3"/><path d="M${k + 3} 7 H${w - k - 3} L${w - 11} ${k} L${w - k - 3} ${h - 7} H${k + 3} L11 ${k}Z" fill="none" stroke="var(--gold)" stroke-width="1.5" opacity=".8"/><path d="M20 ${k} l7 -7 7 7 -7 7Z M${w - 34} ${k} l7 -7 7 7 -7 7Z" fill="var(--gold)"/>`); }
  // the selected row
  function ribbon(w, h) { const k = h / 2, p = 22; return svg(w, h, `<path d="M${p} 2 H${w - p} L${w - 3} ${k} L${w - p} ${h - 2} H${p} L3 ${k}Z" fill="var(--rib)" stroke="var(--ribe)" stroke-width="3"/><path d="M14 ${k} l6 -6 6 6 -6 6Z M${w - 26} ${k} l6 -6 6 6 -6 6Z" fill="none" stroke="var(--ribe)" stroke-width="2"/>`, "rib"); }
  // explanation bar with ringed ends
  function bar(w, h) { const k = h / 2, id = "br" + (++uid), end = (x) => `<path d="M${x} ${k - 30} l24 12 v36 l-24 12 -24 -12 v-36Z" fill="var(--plate)" stroke="var(--edge)" stroke-width="3"/><circle cx="${x}" cy="${k}" r="10" fill="none" stroke="var(--gold)" stroke-width="4"/>`;
    return svg(w, h, `<defs>${grad(id, "--w1", "--w2")}</defs><path d="M34 7 H${w - 34} L${w - 14} ${k} L${w - 34} ${h - 7} H34 L14 ${k}Z" fill="url(#${id})" stroke="var(--in)" stroke-width="5"/>${end(28)}${end(w - 28)}`); }
  function chevron(w, h) { const k = h / 2; return svg(w, h, `<path d="M${w} 2 H26 L3 ${k} L26 ${h - 2} H${w}" fill="rgba(22,13,9,.9)" stroke="var(--kb)" stroke-width="2.5"/><path d="M12 ${k} l8 -8 8 8 -8 8Z" fill="var(--kb)"/>`); }
  // the wing from the Dragonslayer logo, inside its curled ring
  const WING = "M213 32 C170 36 118 52 90 84 Q80 96 76 108 C92 112 100 128 94 144 C86 164 62 166 46 154 C54 176 82 178 104 174 L130 192 C128 172 138 158 160 148 C150 128 168 104 184 92 C186 70 196 50 213 32Z";
  const ring = `<g fill="none" stroke="currentColor"><circle cx="117" cy="125" r="84" stroke-width="4"/><circle cx="117" cy="125" r="76" stroke-width="1.6"/>${Array.from({ length: 20 }, (_, i) => `<g transform="rotate(${i * 18} 117 125)"><path d="M106 36 q-3 -9 5 -10 q6 1 4 6 M106 36 q6 -4 11 0 q6 4 11 0 q3 -9 -5 -10 q-6 1 -4 6" stroke-width="2"/></g>`).join("")}</g>`;
  const emblem = (cls) => `<svg class="${cls}" viewBox="14 12 206 212" aria-hidden="true"><g class="spin">${ring}</g><path d="${WING}" fill="currentColor"/></svg>`;
  const town = (cls, shapes) => `<svg class="${cls}" viewBox="30 14 1064 334" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><g fill="currentColor">${shapes.map((x) => x[0] === "C" ? (([a, b, c]) => `<circle cx="${a}" cy="${b}" r="${c}"/>`)(x.slice(1).trim().split(/\s+/)) : `<path d="${x}"/>`).join("")}<g transform="translate(320 176)">${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a + 20})" d="M-5 0 L-9 -96 L9 -96 L5 0Z"/>`).join("")}</g></g></svg>`;
  // trim under the big title
  function trim(game) { let s = ""; if (game === "ds") { let d = "M0 0 H1040 "; const p = [0, 9, 3, 16, 5, 11, 2, 22, 6, 13, 4, 30, 9, 15, 5, 19, 3, 12, 6, 25, 8, 14, 3, 10, 5, 17, 2]; for (let i = p.length - 1; i >= 0; i--) d += `L${i * 38 + (i % 2 ? 6 : 0)} ${(p[i] * 1.5 + 6) * (1 - i / 34)} `; s = `<path d="${d}Z" fill="var(--trim)"/><path d="M0 1.5 H1040" stroke="var(--trimline)" stroke-width="3"/>`; }
    else { s = `<path d="M0 3 H1040" stroke="var(--trimline)" stroke-width="3"/>`; for (let i = 0; i < 7; i++) { const x = i * 145; s += `<path d="M${x} 3 Q${x + 72} 42 ${x + 145} 3" fill="none" stroke="#7d9148" stroke-width="3"/>`; for (let j = 1; j < 9; j++) { const u = j / 9, px = x + 145 * u, py = 3 + 4 * u * (1 - u) * 19.5; s += `<path transform="translate(${px} ${py}) rotate(${j % 2 ? 60 : 118})" d="M0 0 C5 -7 15 -7 20 -1 C14 5 5 5 0 0Z" fill="${j % 2 ? "#8aa04a" : "#6f8340"}"/>`; } s += `<circle cx="${x + 145}" cy="6" r="7" fill="#fbf7ea" stroke="#7d9148" stroke-width="2"/>`; } }
    return svg(1060, 50, s, "trim"); }
  return { frame, plate, ribbon, bar, chevron, emblem, town, trim };
})();
