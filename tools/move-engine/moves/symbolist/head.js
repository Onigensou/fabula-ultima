// ═════════ Symbolist (class) · Symbolism, the symbols' own beats — family head, HOST-NEUTRAL (move-engine)
// Runs in the mockup page AND the game. Art: pixelfx fu/symbol-glyph + fu/paint-strokes (calligraphy, rune rim, wet paint).
const GROUPS = { core: "Symbolism · placing a symbol", fire: "The symbols at work · Zarg's four", end: "A symbol ends", held: "Held marks + the 19 glyphs" };
const WA = () => moveCaster();
// in the game a move plays on the action's own target (a symbol's bearer); the stand-in attackers exist on the page only
const IN_GAME_SYM = typeof TARGETS !== "undefined";
const symT = (pageActor, i = 0) => (IN_GAME_SYM ? moveTarget(i) || moveCaster() : pageActor);
const ORC = moveTarget(0);
// symbol → pigment (the clip's colour family) and the rgb its small canvas accents use
const SYM = {
  truth: ["azure", "70,166,240"], forbiddance: ["vermilion", "240,88,46"], metamorphosis: ["violet", "174,102,238"], rebirth: ["gold", "246,188,48"],
  binding: ["indigo", "108,120,222"], creation: ["pearl", "220,210,218"], despair: ["slate", "128,144,176"], destiny: ["rose", "244,104,168"],
  elements: ["teal", "60,200,204"], enmity: ["vermilion", "240,88,46"], flux: ["teal", "60,200,204"], growth: ["verdant", "86,204,98"],
  prosperity: ["gold", "246,188,48"], protection: ["azure", "70,166,240"], rebellion: ["orange", "248,138,36"], revenge: ["vermilion", "240,88,46"],
  sacrifice: ["rose", "244,104,168"], sorcery: ["violet", "174,102,238"], weakness: ["indigo", "108,120,222"],
};
const SYM_KEYS = Object.keys(SYM);
const symName = (k) => "Symbol of " + k[0].toUpperCase() + k.slice(1);
const SYM_OPTS = SYM_KEYS.map((k) => k[0].toUpperCase() + k.slice(1));
// in the game the element symbols (Weakness, Protection, Elements) wear their element: cfg.symEl → "weakness_fire"
const symKey = (C) => { const k = SYM_KEYS[tv(C, "sym")] || "truth"; return C.cfg.symEl == null ? k : k + "_" + EL[C.cfg.symEl]; };
const symRgb = (k) => (SYM[k] ? SYM[k][1] : EL_RGB[k.split("_")[1]]), symPig = (k) => (SYM[k] ? SYM[k][0] : k.split("_")[1]);
// the body's middle (a 60 px pixelfx body, centre at 30), the spot over the head the mark is held at, the painting spot
const symChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .52 });
const symAir = (a, C) => ({ x: OX(a) + face(a) * hgt(a) * tv(C, "gx") / 100, y: OY(a) - (a.lift || 0) - hgt(a) * tv(C, "gy") / 100 });
// glyph clips are 120 px cells (glyph ≈ 50), stroke clips 180 px tall: both sized against a 60 px body
const symGlyph = (mode, k, pt, a, size, o) => pxfx("sym_" + mode + "_" + k, pt, hgt(a) * 2 * size / 100, o);
const symStroke = (mode, pig, a, size, o) => pxfx("sym_" + mode + "_" + pig, feet(a), hgt(a) * 3 * size / 100, o);
// pixel paint: a blob of square cells, dark rim, lit cap (u = cell size)
function paintBlob(c, x, y, r, u, rgb) { c.globalCompositeOperation = "source-over"; const q = Math.ceil(r / u);
  for (let j = -q; j <= q; j++) for (let i = -q; i <= q; i++) { const d = Math.hypot(i, j) * u; if (d > r) continue;
    c.fillStyle = d > r - u ? "rgba(20,12,24,.75)" : (i + j < -q * .5 ? "rgba(255,255,255,.92)" : `rgba(${rgb},1)`); c.fillRect(Math.round(x + i * u - u / 2), Math.round(y + j * u - u / 2), Math.ceil(u), Math.ceil(u)); } }
function paintFleck(x, y, rgb, s, o = {}) { addP("hit", { x, y, vx: rnd(-.06, .06), vy: rnd(-.05, .08), g: .0007, life: rnd(260, 520), r: rnd(2, 4.5) * s, ...o, draw: (c, p, t) => paintBlob(c, p.x, p.y, p.r * (1 - t * .8), Math.max(2, 2 * s), rgb) }); }
// the loaded drop travelling from the painter to the bearer, throwing flecks
const sendDrop = (from, to, rgb, s, { ms, arc }) => fly(from, to, { ms, arc, ease: EASE.in, trail: (x, y) => { paintFleck(x, y, rgb, s * .8); },
  draw: (c, p) => { c.rotate(-p.ang); paintBlob(c, 0, 0, 10 * s, 2.4 * s, rgb); glow(c, 0, 0, 34 * s, rgb, .5); } });
const PAINT_SND = ["Book1 (page / brush)", "Liquid", "Twine", "Water2", "None"], PAINT_KEY = ["book1", "liquid", "twine", "water2", null];
const STAMP_SND = ["Splash", "Water5", "SE_WATER", "Hammer", "None"], STAMP_KEY = ["splash", "water5", "sewater", "hammer", null];
const CHIME_SND = ["Magic1", "Skill2", "Bell3", "Starlight", "None"], CHIME_KEY = ["magic1", "skill2", "bell3", "starlight", null];
const SWEEP_SND = ["SE_manto", "Wind7", "SE_SWINGF", "None"], SWEEP_KEY = ["manto", "wind7", "swingf", null];
const snd = (C, key, list, vol) => { const s = list[tv(C, key)]; if (s) sfx(s, vol); };
// the stamp: the glyph slams on, the body answers, the held mark takes over (page: the badge layer; game: the brand mark)
async function symStamp(C, t, k) {
  symGlyph("stamp", k, symChest(t), t, tv(C, "ssize"));
  await wait(100); markGate(); snd(C, "stampsnd", STAMP_KEY, tv(C, "stampv")); snd(C, "chime", CHIME_KEY, tv(C, "chimev"));
  if (tv(C, "shake") > 0) shake(tv(C, "shake"), 180).catch(() => {});
  flashActor(t, `rgb(${symRgb(k)})`, 420).catch(() => {});
  squash(t, 1.07, .94, 70).then(() => squash(t, 1, 1, 220, EASE.sine)).catch(() => {});
  symMark(t, k);
}
// a stand-in attacker stepping up to its target (page demos of the symbols at work)
async function stepInFor(a, t) { sfx("move1", .4); const f = front(t, 92); dustBurst(feet(a), { n: 8, s: a.s * .8 }); await moveActor(a, f.x, f.y, 480, EASE.quad, { hop: 8, trail: 60 }); }
