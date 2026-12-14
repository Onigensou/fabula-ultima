// TFA persistent layers: a driving Pilot gets the frame art (or its own look) on its feet, a Mutant its forms' looks;
// clearing the flag drops the layer; the mecha hides the body and gives it back; the cinematic hide fades them.
//   node modules/fabula-ultima-companion/scripts/tfa/tfa-layers.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";
const hooks = {};
globalThis.Hooks = { on(n, fn) { (hooks[n] ??= []).push(fn); }, callAll() {} };
const fire = (n, ...a) => { for (const fn of hooks[n] ?? []) fn(...a); };
const mkEl = (tag) => { const e = { tag, style: {}, children: [], className: "", classList: { s: new Set(), toggle(c, on) { on ? this.s.add(c) : this.s.delete(c); }, add(c) { this.s.add(c); } },
  appendChild(c) { this.children.push(c); c.parentEl = e; return c; }, replaceChildren() { this.children = []; }, remove() { e.removed = true; }, play: () => Promise.resolve(),
  getContext: () => new Proxy({}, { get: (t, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}) }) }; return e; };
globalThis.document = { getElementById: () => null, createElement: mkEl, head: { appendChild() {} }, body: { appendChild() {} } };
globalThis.Image = class { constructor() { this.complete = false; } };
globalThis.innerWidth = 1920; globalThis.innerHeight = 1080;
let tickFn = null;
globalThis.PIXI = { Ticker: { shared: { add: (f) => { tickFn = f; }, remove: () => { tickFn = null; } } }, Point: class { constructor() { this.x = 0; this.y = 0; } } };
const flags = {};
const actor = { flags: { [NS]: flags }, getFlag: (ns, k) => flags[k], getActiveTokens: () => [token] };
const mesh = { alpha: 1, getBounds: () => ({ x: 900, y: 300, width: 90, height: 130 }) };
const token = { id: "T1", actor, mesh, alpha: 1, visible: true, document: { disposition: 1, texture: { src: "me.png" } } };
globalThis.canvas = { ready: false, app: { view: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } }, tokens: { placeables: [token], get: (id) => (id === "T1" ? token : null) } };
globalThis.game = { modules: { get: () => null } };
const L = await import("./tfa-layers.js");
const A = await import("./tfa-anims.js");
L.initTfaLayers();
const settle = () => new Promise((r) => setTimeout(r, 20));
const root = () => L.__recs?.get?.("T1");

flags.tfaVehicle = { driving: true, frame: "steed", look: {} };
fire("updateActor", actor, { flags: { [NS]: { tfaVehicle: flags.tfaVehicle } } }); await settle();
ok("ticker on", typeof tickFn === "function");
tickFn?.();
const imgs = () => { const out = []; const walk = (e) => { for (const c of e.children ?? []) { if (c.tag === "img") out.push(c); walk(c); } }; for (const r of L._debugRecs()) walk(r.root); return out; };
ok("steed art drawn", imgs().length === 1 && imgs()[0].src === A.ART.pilot_steed, imgs().map((i) => i.src).join());
const im = imgs()[0];
ok("steed on the feet (bottom = feet - 16 hover ± bob)", Math.abs(parseFloat(im.style.top) + parseFloat(im.style.height) - (430 - 16)) <= 4, im.style.top + " " + im.style.height);
ok("steed height = body × .58", Math.abs(parseFloat(im.style.height) - 130 * .58) < .01, im.style.height);

flags.tfaVehicle = { driving: true, frame: "mecha", look: { mecha: { img: "Character/mine.png", size: 120 } } };
fire("updateActor", actor, { flags: { [NS]: { tfaVehicle: flags.tfaVehicle } } }); await settle(); tickFn?.();
ok("own look wins", imgs()[0]?.src === "Character/mine.png");
ok("own size", Math.abs(parseFloat(imgs()[0].style.height) - 130 * 1.5 * 1.2) < .01, imgs()[0].style.height);
ok("mecha hides the body", mesh.alpha === 0);
L.setTfaLayersHiddenLocal(true);
ok("cinematic hide gives the body back", mesh.alpha === 1);
ok("cinematic hide fades the layer", L._debugRecs()[0].root.classList.s.has("is-anim-hidden"));
L.setTfaLayersHiddenLocal(false); tickFn?.();
ok("after the cinematic the body hides again", mesh.alpha === 0);

flags.tfaVehicle = { driving: false, frame: "mecha" }; flags.tfaForms = { forms: ["pyrophora", "arpaktida", "nonsense"] };
fire("updateActor", actor, { flags: { [NS]: { tfaVehicle: flags.tfaVehicle, tfaForms: flags.tfaForms } } }); await settle(); tickFn?.();
ok("leaving the mecha gives the body back", mesh.alpha === 1);
const vids = () => { const out = []; for (const r of L._debugRecs()) for (const c of r.root.children) if (c.tag === "video") out.push(c); return out; };
ok("pyrophora: 2 firevents (their layers)", vids().length >= 2 && vids().every((v) => /mu_firevent/.test(v.src)), vids().map((v) => v.src).join());
ok("arpaktida: a canvas", L._debugRecs()[0].root.children.some((c) => c.tag === "canvas"));
ok("no vehicle img", imgs().length === 0);

flags.tfaForms = { forms: [] };
fire("updateActor", actor, { flags: { [NS]: { tfaForms: flags.tfaForms } } }); await settle();
ok("nothing left → dropped", L._debugRecs().length === 0);

console.log(`tfa-layers: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
