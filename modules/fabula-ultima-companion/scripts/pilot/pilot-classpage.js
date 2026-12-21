/**
 * Pilot — the Garage (Party Menu → Class → Garage; approved HUD r6: r2 three-window arrangement in the r1 skin).
 *   left   the frame window (art: Default class art or Custom from the asset library, per character per frame + size),
 *          Designation, colour, Frame / Passengers / Distance / Limits, the frame rule, Overload Burst's damage type
 *   centre the loadout on the frame silhouette (square slots on the body parts), the Disabled rack
 *   right  Weapon / Armor / Support tabs, the icon grid, the selected module (Enable / Disable / Main / Off, its option),
 *          System check (every rule, live)
 * The frame and the learned modules are Personal Vehicle's Level Up picks (user 12-21: frame once with the first level,
 * modules 3 then 2 per level; a refund gives them back). This page is the fallback for picks still owed (a skill granted
 * outside Level Up): the frame cards and Learn send the same "choose" request as Level Up's catch-up button, so they work
 * where Level Up does (camp, title screen). Out of battle the loadout is free to change (book p. 160); while driving it is
 * locked (Flexible Configuration changes it in battle).
 */
import * as R from "./pilot-rules.js";
import { ensureStyles, iconOf, artOf } from "./pilot-hud.js";
import { garageCols, framePickHTML, attachInteractions, hideTip } from "./pilot-hud-view.js";
import { registerClassPage } from "../shared/class-pages.js";

const TAG = "[FU Pilot]";
const PV_ICON = "modules/fabula-ultima-companion/assets/pilot/mecha.png";
const SND = { pick: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/BattleCursor_2.wav", bad: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Buzzer1.wav",
  learn: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Success_1.wav" };

function model(api) {
  const a = api.actor, v = R.readVehicle(a), p = a.system?.props ?? {};
  const pv = api.pv;
  if (!pv.tab) pv.tab = "w";
  if (!pv.sel || !R.MOD[pv.sel]) pv.sel = Object.values(R.MOD).find((m) => m.k === pv.tab).id;
  return {
    v, ctx: R.ctxOf(a), sl: { flex: R.skillSL(a, "Flexible Configuration"), heart: R.skillSL(a, "Heart in the Engine") },
    grip: R.hasSkill(a, "Strong Grip"), name: a.name, view: "garage", msg: pv.msg ?? "", bad: pv.bad ?? null, landed: pv.landed ?? null,
    icon: (id) => (R.MOD[id] ? iconOf(id) : iconOf(id)), art: (f) => artOf(v, f), pvIcon: PV_ICON,
    stats: { dex: Number(p.dex_current ?? p.dex) || 8, ins: Number(p.ins_current ?? p.ins) || 8 },
    tab: pv.tab, sel: pv.sel, owed: R.owedModules(v, R.pvSL(a)), canEdit: a.isOwner, overload: R.hasSkill(a, "Overload Burst"),
  };
}
const play = (src, volume = 0.45) => { try { foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false); } catch { /* no audio */ } };

async function save(api, v) {
  const V = await import("./pilot-vehicle.js");
  if (v.aboard) await V.setLoadout(api.actor, v);
  else await V.saveVehicle(api.actor, v);
}
async function move(api, id, dest) {
  const M = model(api);
  if (!M.canEdit || M.v.aboard) return;
  const r = R.tryMove(M.v, id, dest, M.ctx);
  if (r.why === "") return;
  if (r.why) { api.pv.bad = id; api.pv.msg = r.why; play(SND.bad, 0.35); api.render(); setTimeout(() => { api.pv.bad = null; }, 500); return; }
  api.pv.msg = ""; api.pv.landed = id; play(SND.pick, 0.4);
  await save(api, r.v);
  api.render(); setTimeout(() => { api.pv.landed = null; }, 700);
}
/** Level Up's "choose" request (a pick Personal Vehicle still owes). Returns true when it landed. */
const CHOOSE_WHY = { gate_closed: "Picks are made at camp (or the title screen), like Level Up.", choice_count: "Nothing left to pick at this level.",
  not_owner: "That isn't your character.", timeout: "The GM didn't respond — are they connected?" };
async function choose(api, key) {
  const lu = globalThis.FUCompanion?.api?.levelUp;
  if (!lu?.chooseOptions) { api.toast("Level Up isn't ready."); return false; }
  const res = await lu.chooseOptions({ actorUuid: api.actor.uuid, skillKey: "personalvehicle", choiceKeys: [key] });
  if (!res?.ok) { play(SND.bad, 0.35); api.toast(CHOOSE_WHY[res?.reason] ?? res?.message ?? "That didn't work."); return false; }
  return true;
}
async function learn(api, id) {
  const M = model(api);
  if (!M.canEdit) return;
  const r = R.learn(M.v, id, R.pvSL(api.actor));
  if (r.why === "") return;
  if (r.why) { api.toast(r.why); return; }
  if (!(await choose(api, R.moduleChoiceKey(id)))) return;
  api.pv.landed = id; api.pv.sel = id; play(SND.learn, 0.5);
  api.toast(`Learned ${R.MOD[id].n}`);
  api.render(); setTimeout(() => { api.pv.landed = null; }, 700);
}
async function confirmFrame(F) {
  const D = foundry.applications?.api?.DialogV2;
  const content = `<p>Choose the <b>${F.n}</b> frame?</p><p>It stays for the rest of the game. Only refunding Personal Vehicle back to level 0 lets you choose again.</p>`;
  try {
    if (D?.confirm) return !!(await D.confirm({ window: { title: "Personal Vehicle" }, content, rejectClose: false }));
    return !!(await Dialog.confirm({ title: "Personal Vehicle", content }));
  } catch { return false; }
}
async function pickFrame(api, f) {
  const v = R.readVehicle(api.actor);
  if (v.frame || !R.FRAMES[f] || !api.actor.isOwner) return;
  if (!(await confirmFrame(R.FRAMES[f]))) return;
  if (!(await choose(api, R.frameChoiceKey(f)))) return;
  const n = R.readVehicle(api.actor);
  if (!R.storedVehicle(api.actor).name) { n.name = `${api.actor.name}'s ${R.FRAMES[f].n}`; await save(api, n); }
  play(SND.learn, 0.5); api.toast(`${R.FRAMES[f].n} frame chosen`);
  api.render();
}
function pickLook(api) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return;
  const v = R.readVehicle(api.actor);
  new FP({ type: "image", current: v.look?.[v.frame]?.img ?? "", callback: async (path) => {
    const n = R.readVehicle(api.actor);
    n.look = { ...n.look, [n.frame]: { img: path, size: Number(n.look?.[n.frame]?.size) || 1 } };
    await save(api, n); api.toast("Vehicle look saved for this frame"); api.render();
  } }).render(true);
}

const CSS = `
#fud-party-menu .pm-ability-body.pvs-hangar { display: grid; gap: 14px; min-height: 0; }
#fud-party-menu .pm-ability-body.pvs-frames { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
#fud-party-menu .pv-fpick { align-items: stretch; cursor: pointer; } #fud-party-menu .pv-fpick .pv-art.big { width: 100%; height: 190px; }
#fud-party-menu .pv-fpick:hover { box-shadow: 0 0 0 3px #e8a43a; } #fud-party-menu .pv-fpick:hover .pv-art img { animation: pvWob .55s ease; }
#fud-party-menu .pv-looksize { display: flex; align-items: center; gap: 6px; flex: 1; } #fud-party-menu .pv-looksize input { flex: 1; }
#fud-party-menu .pvs-gc .pv-hint { font: 600 12px Inter, sans-serif; color: #6a5d4c; }
`;

registerClassPage({
  id: "pilot",
  label: "Pilot",
  css: CSS,
  applies: (actor) => R.isPilot(actor),
  tabs: () => [{ id: "garage", label: "Garage" }],
  enter(api) { ensureStyles(); api.pv.tab = "w"; api.pv.sel = null; api.pv.msg = ""; },
  detailKey: (api) => String(api.pv.sel ?? ""),
  // three windows (the class view draws body() in place of left/right when a page has it)
  bodyClass: (api) => (R.readVehicle(api.actor).frame ? "pvs-hangar pvs-garage" : "pvs-frames"),
  body(api) { const M = model(api); return M.v.frame ? garageCols(M) : framePickHTML(M); },
  left: () => "", right: () => "",
  actions(api) {
    const M = model(api);
    if (!M.v.frame || !M.canEdit) return [];
    return M.owed > 0 && !M.v.owned.includes(M.sel) ? [{ key: "Enter", label: "Learn", icon: "fa-wrench" }] : [];
  },
  mount(api) {
    const root = api.root()?.querySelector?.(".pvs-hangar, .pvs-frames");
    if (!root) return;
    root.__pvApi = api;
    attachInteractions(root, {
      model: () => model(api),
      canDrag: (el) => { const M = model(api); return M.canEdit && (!M.v.aboard || !!el.dataset.pvlearn); },
      drop: (id, dest, isLearn) => (isLearn ? learn(api, id) : move(api, id, dest)),
      onTap: (id) => { if (api.pv.sel !== id) { api.pv.sel = id; api.pv.tab = R.MOD[id].k; play(SND.pick, 0.35); api.render(); } },
    });
    const name = root.querySelector("#pv-name");
    if (name && !name.__pv) { name.__pv = true; name.addEventListener("change", async () => { const s = name.value.trim(); if (s) { const v = R.readVehicle(api.actor); v.name = s; await save(api, v); api.toast("Vehicle renamed"); api.render(); } }); }
    const size = root.querySelector("[data-pvlooksize]");
    if (size && !size.__pv) { size.__pv = true; size.addEventListener("change", async () => { const v = R.readVehicle(api.actor); const l = v.look?.[v.frame]; if (!l?.img) return; v.look = { ...v.look, [v.frame]: { ...l, size: Number(size.value) || 1 } }; await save(api, v); api.render(); }); }
  },
  key(api, k, ev) {
    if (ev?.target?.id === "pv-name") { if (k === "Enter" || k === "Escape") ev.target.blur(); return true; }
    const M = model(api);
    if (!M.v.frame) return false;
    if (k === "Tab") { const order = ["w", "a", "s"]; api.pv.tab = order[(order.indexOf(api.pv.tab) + (ev?.shiftKey ? 2 : 1)) % 3]; api.pv.sel = Object.values(R.MOD).find((m) => m.k === api.pv.tab).id; api.play(api.SND.move, 0.45); api.render(); return true; }
    if (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown") {
      const list = Object.values(R.MOD).filter((m) => m.k === api.pv.tab).map((m) => m.id);
      const i = Math.max(0, list.indexOf(api.pv.sel)), d = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : k === "ArrowUp" ? -6 : 6;
      api.pv.sel = list[(i + d + list.length * 6) % list.length]; api.play(api.SND.move, 0.4); api.render(); return true;
    }
    if (k === "Enter") { if (!M.v.owned.includes(M.sel)) learn(api, M.sel); else move(api, M.sel, M.v.en.includes(M.sel) ? "dis" : "en"); return true; }
    return false;
  },
});

// The Garage's own buttons carry data-pv* attributes (the mockup's markup), not data-action: one delegated listener.
async function handleClick(api, t) {
  if (!t?.closest) return;
  const M = model(api);
  const fr = t.closest("[data-pvframe]"); if (fr) return pickFrame(api, fr.dataset.pvframe);
  const tb = t.closest("[data-pvtab]"); if (tb) { api.pv.tab = tb.dataset.pvtab; api.pv.sel = Object.values(R.MOD).find((m) => m.k === api.pv.tab).id; api.play(api.SND.move, 0.45); return api.render(); }
  if (!M.canEdit) return;
  const sk = t.closest("[data-pvskin]"); if (sk) { const v = R.readVehicle(api.actor); v.skin = Number(sk.dataset.pvskin) || 0; await save(api, v); play(SND.pick, 0.35); return api.render(); }
  const lk = t.closest("[data-pvlook]"); if (lk) { if (lk.dataset.pvlook === "custom") return pickLook(api); const v = R.readVehicle(api.actor); v.look = { ...v.look, [v.frame]: null }; await save(api, v); return api.render(); }
  const ob = t.closest("[data-pvob]"); if (ob) { const v = R.readVehicle(api.actor); v.overloadType = ob.dataset.pvob; await save(api, v); play(SND.pick, 0.35); return api.render(); }
  const op = t.closest("[data-pvopt]"); if (op) { if (M.v.aboard) return; const [id, o] = op.dataset.pvopt.split(":"); const v = R.readVehicle(api.actor); v.opt = { ...v.opt, [id]: o }; await save(api, v); play(SND.pick, 0.35); return api.render(); }
  const ac = t.closest("[data-pvact]");
  if (ac) {
    const a = ac.dataset.pvact;
    if (a === "learn") return learn(api, M.sel);
    if (["en", "dis", "main", "off"].includes(a)) return move(api, M.sel, a);
  }
}
let _wired = false;
export function wireGarageClicks() {
  if (_wired) return; _wired = true;
  document.addEventListener("click", (e) => {
    const host = e.target?.closest?.("#fud-party-menu .pvs-hangar, #fud-party-menu .pvs-frames");
    if (!host || !e.target.closest("[data-pvframe],[data-pvtab],[data-pvskin],[data-pvlook],[data-pvob],[data-pvopt],[data-pvact]")) return;
    const api = host.__pvApi; if (!api) return;
    e.preventDefault(); e.stopPropagation(); hideTip();
    handleClick(api, e.target);
  }, true);
}
export { handleClick };
wireGarageClicks();
