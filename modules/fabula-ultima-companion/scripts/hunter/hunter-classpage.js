/**
 * Hunter — the Party Menu class page (port of the approved mockup, hud/hunter-hud.js pmHTML).
 *   Track     the prey you are tracking (what it pays off, what ends it), or the Bestiary (creatures the party has met)
 *             + a GM-named prey; "Ask the GM" runs the Track op (GM confirm, 10 MP, the opposed check).
 *   Trap kit  tiers 1-5 (IP per tier, Master Trapper's −1), known traps "n of 3" per open tier, and (Master Trapper)
 *             the stored trap: pick a known trap + a size (1-3 creatures, 5 MP each), Prepare at a rest; Replace / Discard.
 * Writes go through the GM op socket (hunter-store.js). Only the character's owner (or the GM) can act.
 */
import * as R from "./hunter-rules.js";
import { readState, skillItem, slOf, isHunter, knownTraps, atCamp, op } from "./hunter-store.js";
import { trapFx, trapColour } from "./hunter-hud.js";
import { registerClassPage } from "../shared/class-pages.js";

const NS = R.NS;
const ENTRY_NAME = "Monster Encyclopedia";
const pips = (n, max = 3) => `<span class="hn-pips">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
const img = (actor, name) => skillItem(actor, name)?.img ?? "icons/svg/target.svg";

/** Creatures the party has met: the Monster Encyclopedia's pages (one per actor). */
export function bestiary() {
  const entry = game.journal?.getName?.(ENTRY_NAME) ?? game.journal?.find?.((j) => j.pages?.some?.((p) => p.flags?.[NS]?.encyclopedia?.actorUuid)) ?? null;
  const out = [], seen = new Set();
  for (const page of entry?.pages ?? []) {
    const uuid = page.flags?.[NS]?.encyclopedia?.actorUuid;
    if (!uuid) continue;
    let a = null;
    try { a = fromUuidSync(uuid); } catch { a = null; }
    const name = String(a?.name ?? page.name ?? "").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ actorId: a?.id ?? null, name, img: a?.img ?? a?.prototypeToken?.texture?.src ?? "icons/svg/mystery-man.svg" });
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

// ── Track
function trackLeft(api) {
  const { actor, esc, pv } = api;
  const { prey } = readState(actor), sl = slOf(actor, "Track");
  if (prey && !pv.picking) {
    return `<div class="hn-pbig"><span class="hn-pframe"><img src="${esc(prey.img || "icons/svg/mystery-man.svg")}" alt=""></span><span class="hn-pinfo"><span class="pm-label">Tracking</span><b>${esc(prey.name)}</b><span class="pm-sub">Track SL ${prey.sl || sl}</span></span></div>
      <div class="hn-pay"><span class="pm-section">When a conflict starts with it</span>
        <div class="hn-payrow"><img src="${esc(img(actor, "Track"))}" alt=""><span>First Accuracy Check against it <span class="hn-k acc">+${sl}</span></span></div>
        <div class="hn-payrow"><img src="${esc(img(actor, "Vital Strike"))}" alt=""><span>If it hits: <span class="hn-k dmg">+【HR + 15】</span> damage</span></div>
        <span class="pm-section">The track ends when</span>
        <ul class="hn-ends"><li>you are reduced to 0 HP</li><li>you attack the prey (after that first attack)</li><li>you track another prey</li><li>the GM rules it lost</li></ul></div>
      ${actor.isOwner ? `<div class="hn-row"><button type="button" class="pm-btn pm-hit" data-action="hn-pick">Track another</button><button type="button" class="pm-btn pm-hit" data-action="hn-untrack">Stop tracking</button></div>` : ""}`;
  }
  const list = bestiary();
  const grid = list.map((b, i) => `<span class="hn-best pm-hit${pv.sel === i ? " sel" : ""}${prey && R.isPrey(prey, b) ? " cur" : ""}" data-action="hn-prey" data-i="${i}" role="button" tabindex="0"><img src="${esc(b.img)}" alt=""><b>${esc(b.name)}</b></span>`).join("");
  return `<span class="pm-section">Bestiary · creatures you have met</span><div class="hn-bgrid">${grid || `<div class="pm-empty">No creatures in the Bestiary yet.</div>`}</div>
    <span class="pm-section">Or name one</span><div class="hn-row"><input class="hn-in pm-search" type="text" maxlength="120" placeholder="e.g. the bandit who took the Lantern" value="${esc(pv.named ?? "")}" ${actor.isOwner ? "" : "disabled"}><button type="button" class="pm-btn pm-hit" data-action="hn-named" ${actor.isOwner ? "" : "disabled"}>Use</button></div>
    <p class="pm-hint">Click a creature, or name one. The GM decides whether its trail can be followed.</p>`;
}
function chosenPrey(api) {
  const { pv } = api;
  if (pv.namedPick) return { actorId: null, name: pv.namedPick, img: "icons/svg/mystery-man.svg" };
  const list = bestiary();
  return Number.isInteger(pv.sel) ? list[pv.sel] ?? null : null;
}
function trackRight(api) {
  const { actor, esc, pv, kbd } = api;
  const sl = slOf(actor, "Track"), { prey } = readState(actor), pursuit = !!skillItem(actor, "Relentless Pursuit");
  const rule = `<div class="hn-rule">Spend <span class="hn-k mp">10 MP</span> to track prey that is not in the scene. If its trail can be followed, it makes an Opposed <b>WLP + INS</b> Check against your <b>INS + WLP</b>; you add <b>${R.trackBonus(sl, pursuit)}</b> (Track SL ${sl}${pursuit ? ", +2 Relentless Pursuit" : ""}).</div>`;
  if (prey && !pv.picking) {
    return `<span class="pm-section">Track · SL ${sl}</span>${rule}
      <div class="hn-log"><span class="pm-label">Last track</span><span>${esc(pv.last ?? `${prey.name} · trail found`)}</span></div>
      <p class="pm-hint">Track works between fights. In battle the chip's paw badge shows the prey, and turns gold when it joins a fight.</p>`;
  }
  const c = chosenPrey(api);
  const mp = Number(actor.system?.props?.current_mp ?? 0) || 0;
  const can = actor.isOwner && !!c && mp >= 10 && !!skillItem(actor, "Track");
  return `<span class="pm-section">Track a prey</span>
    <div class="hn-slot${c ? " open" : ""}"><span class="hn-pframe"><img src="${esc(c?.img ?? img(actor, "Track"))}" alt=""></span><span><span class="pm-label">New prey</span><b>${esc(c?.name ?? "Pick one")}</b></span></div>
    <div class="hn-cost"><span class="hn-k mp">10 MP</span><span class="pm-sub">paid when the GM confirms</span></div>${rule}
    ${prey ? `<p class="pm-sub">Tracking it ends your track on <b>${esc(prey.name)}</b>.</p>` : ""}
    <div class="hn-row"><button type="button" class="pm-btn pm-hit" data-action="hn-track" ${can ? "" : "disabled"}>Ask the GM ${kbd("Enter")}</button>${prey ? `<button type="button" class="pm-btn pm-hit" data-action="hn-cancel">Cancel</button>` : ""}</div>
    ${mp < 10 ? `<p class="pm-sub">You need 10 MP.</p>` : ""}`;
}

// ── Trap kit
function kitLeft(api) {
  const { actor, esc, pv } = api;
  const set = slOf(actor, "Set Trap"), master = !!skillItem(actor, "Master Trapper"), known = new Set(knownTraps(actor).map((t) => t.key));
  const { stored } = readState(actor);
  const rows = [1, 2, 3, 4, 5].map((tier) => {
    const open = tier <= set, ts = R.trapsOfTier(tier), kn = ts.filter((t) => known.has(t.key)).length, ip = R.trapIp(tier, master);
    const head = `<span class="hn-tier${open ? "" : " lock"}"><b>Tier ${tier}</b><small>${master && tier >= 2 ? `<s>${tier}</s> ` : ""}${ip} IP</small></span>`;
    const tiles = ts.map((t) => { const k = known.has(t.key);
      return `<span style="--tc:${trapColour(t.key)}" class="hn-trap pm-hit${k ? " known" : open ? " unk" : " locked"}${pv.trap === t.key ? " sel" : ""}${stored?.key === t.key ? " stored" : ""}" data-action="hn-trap" data-k="${t.key}" role="button" tabindex="0"><img src="${esc(t.icon)}" alt=""><b>${esc(t.name.replace(/ Trap$/, ""))}</b></span>`; }).join("");
    const tag = !open ? `<span class="hn-ttag">Set Trap SL ${tier}</span>` : kn < 2 ? `<span class="hn-ttag new">Learn ${2 - kn} at Level Up</span>` : `<span class="hn-ttag ok">${kn} of 3</span>`;
    return `<div class="hn-trow${open ? "" : " lock"}">${head}<div class="hn-ttiles">${tiles}</div>${tag}</div>`;
  }).join("");
  return `<span class="pm-section">Known traps <b>${known.size} of 15</b></span><div class="hn-kit">${rows}</div>
    <p class="pm-hint">Each Set Trap level opens a tier: learn two of its three traps.${master ? " Master Trapper: tier 2+ cost 1 IP less." : ""}</p>`;
}
function kitRight(api) {
  const { actor, esc, pv } = api;
  const master = !!skillItem(actor, "Master Trapper"), { stored } = readState(actor);
  const t = R.trapByKey(pv.trap) ?? knownTraps(actor)[0] ?? R.TRAPS[0];
  const k = !!skillItem(actor, t.name), set = slOf(actor, "Set Trap");
  const sel = `<span class="pm-section">${esc(t.name)} <b>tier ${t.tier}</b></span>
    <div class="hn-sel" style="--tc:${trapColour(t.key)}"><img src="${esc(t.icon)}" alt=""><span class="hn-fx">${trapFx(t.key)}</span></div>
    ${!k ? `<p class="pm-hint">${t.tier > set ? `Tier ${t.tier} opens at Set Trap SL ${t.tier}.` : "You have not learned this trap."}</p>` : ""}`;
  if (!master) return `${sel}<p class="pm-hint">Set Trap lays these in battle (an action: the trap's IP + 5 MP per creature). Master Trapper lets you prepare one at a rest and throw it later for free.</p>`;
  const camp = atCamp() || game.user?.isGM, size = pv.size ?? 1, cost = R.trapCost(t.tier, size, { masterTrapper: true });
  const can = actor.isOwner && camp && k;
  const pouch = `<div style="--tc:${stored ? trapColour(stored.key) : "transparent"}" class="hn-pouch${stored ? " full" : ""}">${stored ? `<img src="${esc(R.trapByKey(stored.key)?.icon ?? "")}" alt="">${pips(stored.size)}` : '<span class="hn-pe">empty</span>'}</div>`;
  return `<span class="pm-section">Master Trapper · stored trap</span>
    <div class="hn-store">${pouch}<span class="hn-sinfo"><span class="pm-label">${stored ? "Ready to throw" : "Nothing stored"}</span><b>${stored ? esc(R.trapByKey(stored.key)?.name ?? "") : "Prepare one at a rest"}</b><span class="pm-sub">${stored ? `${stored.size} creature${stored.size > 1 ? "s" : ""} · Throw Trap in battle, no cost` : "Pick a known trap and a size, then Prepare"}</span></span></div>
    ${sel}
    <div class="hn-sizes"><span class="pm-label">Size</span>${[1, 2, 3].map((n) => `<button type="button" class="hn-sz pm-hit${size === n ? " on" : ""}" data-action="hn-size" data-n="${n}">${pips(n, n)}<small>${n} · ${5 * n} MP</small></button>`).join("")}</div>
    <div class="hn-cost"><span class="hn-k ip">${cost.ip} IP</span><span class="hn-k mp">${cost.mp} MP</span><span class="pm-sub">${camp ? "paid now; the trap waits until you throw it" : "Prepare a trap only at a rest"}</span></div>
    <div class="hn-row"><button type="button" class="pm-btn pm-hit" data-action="hn-prepare" ${can ? "" : "disabled"}>${stored ? "Replace stored trap" : "Prepare Trap"}</button>${stored && actor.isOwner ? `<button type="button" class="pm-btn pm-hit" data-action="hn-discard">Discard</button>` : ""}</div>`;
}

const REASONS = { short: "Not enough IP or MP.", denied: "The GM found no trail here.", timeout: "No GM answered. A GM must be online.", "not-camp": "Prepare a trap only at a rest.",
  "not-owner": "Only this character's player or the GM can do that.", "unknown-trap": "You have not learned that trap.", "no-skill": "You need the skill first.", "no-prey": "Pick a prey first." };
async function run(api, fn, okMsg) {
  api.busy(true);
  let res;
  try { res = await fn(); } finally { api.busy(false); }
  if (!res?.ok) { api.play(api.SND.buzz, 0.5); api.toast(REASONS[res?.reason] ?? `Could not do that (${res?.reason ?? "unknown"}).`); }
  else { api.play(api.SND.ok, 0.5); const m = typeof okMsg === "function" ? okMsg(res) : okMsg; if (m) api.toast(m); }
  api.render();
  return res;
}

const P = ".fu-cls-hunter";
const CSS = `
${P} .hn-k { font-weight: 800; white-space: nowrap; }
${P} .hn-k.dmg { color: #c8352b; } ${P} .hn-k.stt { color: #8a4fc4; } ${P} .hn-k.acc { color: #2f6fb8; } ${P} .hn-k.mp { color: #1f5fd1; } ${P} .hn-k.ip { color: #c4612f; }
${P} .hn-k.el-physical { color: #7a6650; } ${P} .hn-k.el-fire { color: #e2531c; } ${P} .hn-k.el-bolt { color: #b88a00; } ${P} .hn-k.el-poison { color: #3f9a3a; } ${P} .hn-k.el-light { color: #c09a1a; }
${P} .hn-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin: 6px 0; }
${P} .hn-pips { display: inline-flex; gap: 3px; padding: 2px 4px; border-radius: 8px; background: #2a2620; }
${P} .hn-pips i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,.18); }
${P} .hn-pips i.on { background: #e8a43a; box-shadow: 0 0 4px rgba(232,164,58,.8); }
${P} .hn-pbig { display: flex; gap: 12px; align-items: center; margin: 4px 0 8px; }
${P} .hn-pframe { width: 72px; height: 72px; flex: none; border-radius: 50%; overflow: hidden; background: radial-gradient(circle at 50% 70%, #d9caa8, #a89470); box-shadow: 0 0 0 3px #b7935a; display: grid; place-items: center; }
${P} .hn-pframe img { width: 84px; height: 84px; object-fit: contain; border: 0; }
${P} .hn-pinfo { display: grid; line-height: 1.2; } ${P} .hn-pinfo b { font: 800 20px Signika, sans-serif; }
${P} .hn-pay { display: grid; gap: 4px; }
${P} .hn-payrow { display: flex; gap: 8px; align-items: center; } ${P} .hn-payrow img { width: 26px; height: 26px; border: 0; border-radius: 6px; }
${P} .hn-ends { margin: 0; padding-left: 18px; display: grid; gap: 2px; }
${P} .hn-bgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; max-height: 330px; overflow: auto; padding: 2px; }
${P} .hn-best { display: grid; justify-items: center; gap: 2px; padding: 6px 4px; border-radius: 10px; background: rgba(255,255,255,.45); border: 1px solid rgba(58,50,40,.18); cursor: pointer; text-align: center; }
${P} .hn-best img { width: 52px; height: 52px; object-fit: contain; border: 0; }
${P} .hn-best b { font: 700 11.5px Inter, sans-serif; line-height: 1.1; }
${P} .hn-best.sel { border: 2px solid #e8a43a; background: #fff6e2; animation: hnPop .45s cubic-bezier(.3,1.6,.5,1); }
${P} .hn-best.cur { box-shadow: inset 0 0 0 2px #4f6b3a; }
${P} .hn-in { flex: 1; min-width: 180px; }
${P} .hn-rule { padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.45); border: 1px solid rgba(58,50,40,.15); }
${P} .hn-log { display: grid; gap: 2px; margin: 8px 0; }
${P} .hn-slot { display: flex; gap: 10px; align-items: center; padding: 6px; border-radius: 12px; border: 2px dashed rgba(58,50,40,.3); margin: 4px 0 8px; }
${P} .hn-slot.open { border-color: #e8a43a; border-style: solid; background: #fff6e2; }
${P} .hn-slot .hn-pframe { width: 56px; height: 56px; } ${P} .hn-slot .hn-pframe img { width: 64px; height: 64px; }
${P} .hn-cost { display: flex; gap: 8px; align-items: center; margin: 6px 0; flex-wrap: wrap; }
${P} .hn-kit { display: grid; gap: 6px; }
${P} .hn-trow { display: grid; grid-template-columns: 64px 1fr auto; gap: 8px; align-items: center; padding: 4px 6px; border-radius: 10px; background: rgba(255,255,255,.35); }
${P} .hn-trow.lock { opacity: .5; }
${P} .hn-tier { display: grid; line-height: 1.1; } ${P} .hn-tier b { font: 800 13px Signika, sans-serif; } ${P} .hn-tier small { font: 700 11px Inter, sans-serif; color: #c4612f; }
${P} .hn-ttiles { display: flex; gap: 6px; }
${P} .hn-trap { display: grid; justify-items: center; gap: 1px; width: 72px; padding: 4px 2px; border-radius: 9px; cursor: pointer; text-align: center; border: 1px solid transparent; }
${P} .hn-trap img { width: 36px; height: 36px; border-radius: 7px; border: 0; box-shadow: 0 0 0 2px var(--tc); }
${P} .hn-trap b { font: 700 10.5px Inter, sans-serif; line-height: 1.1; }
${P} .hn-trap.unk img, ${P} .hn-trap.locked img { filter: grayscale(1); opacity: .45; box-shadow: none; }
${P} .hn-trap.unk b, ${P} .hn-trap.locked b { opacity: .55; }
${P} .hn-trap.sel { border-color: #e8a43a; background: #fff6e2; animation: hnPop .45s cubic-bezier(.3,1.6,.5,1); }
${P} .hn-trap.stored::after { content: "stored"; font: 800 9px Inter, sans-serif; color: #2a1a08; background: #e8a43a; border-radius: 6px; padding: 0 4px; }
${P} .hn-ttag { font: 800 10.5px Inter, sans-serif; padding: 2px 7px; border-radius: 8px; background: #e3dccb; color: #5b4a30; white-space: nowrap; }
${P} .hn-ttag.new { background: #e8a43a; color: #2a1a08; } ${P} .hn-ttag.ok { background: #cfe0bd; color: #2f4a22; }
${P} .hn-store { display: flex; gap: 10px; align-items: center; margin: 4px 0 8px; }
${P} .hn-pouch { position: relative; width: 70px; height: 70px; flex: none; border-radius: 14px; display: grid; place-items: center; border: 2px dashed rgba(58,50,40,.35); background: rgba(255,255,255,.4); }
${P} .hn-pouch.full { border: 2px solid var(--tc); background: #fffaf0; }
${P} .hn-pouch img { width: 52px; height: 52px; border: 0; border-radius: 8px; }
${P} .hn-pouch .hn-pips { position: absolute; bottom: -6px; }
${P} .hn-pe { font: 700 11px Inter, sans-serif; color: #8a7d68; }
${P} .hn-sinfo { display: grid; line-height: 1.2; } ${P} .hn-sinfo b { font: 800 16px Signika, sans-serif; }
${P} .hn-sel { display: flex; gap: 10px; align-items: center; padding: 6px; border-radius: 10px; background: rgba(255,255,255,.45); border-left: 4px solid var(--tc); }
${P} .hn-sel img { width: 44px; height: 44px; border: 0; border-radius: 8px; }
${P} .hn-sizes { display: flex; gap: 6px; align-items: center; margin: 8px 0 2px; }
${P} .hn-sz { display: grid; justify-items: center; gap: 2px; padding: 4px 8px; border-radius: 9px; cursor: pointer; border: 1px solid rgba(58,50,40,.25); background: rgba(255,255,255,.45); }
${P} .hn-sz.on { border: 2px solid #e8a43a; background: #fff6e2; }
${P} .hn-sz small { font: 700 10.5px Inter, sans-serif; }
@keyframes hnPop { 0% { transform: scale(.9, 1.08); } 45% { transform: scale(1.06, .95); } 100% { transform: none; } }
@media (prefers-reduced-motion: reduce) { ${P} * { animation: none !important; } }
`;

registerClassPage({
  id: "hunter",
  label: "Hunter",
  css: CSS,
  applies: (actor) => isHunter(actor),
  tabs: (actor) => [skillItem(actor, "Track") ? { id: "track", label: "Track" } : null, { id: "kit", label: "Trap kit" }].filter(Boolean),
  enter(api) { api.pv.sel = null; api.pv.named = ""; api.pv.namedPick = null; api.pv.picking = false; api.pv.trap = knownTraps(api.actor)[0]?.key ?? "tripwire"; api.pv.size = 1; },
  detailKey: (api) => `${api.pv.sel ?? ""}|${api.pv.namedPick ?? ""}|${api.pv.trap ?? ""}|${api.pv.size ?? 1}|${api.pv.picking ? 1 : 0}`,
  left: (api) => (api.tab === "kit" ? kitLeft(api) : trackLeft(api)),
  right: (api) => (api.tab === "kit" ? kitRight(api) : trackRight(api)),
  actions(api) {
    if (api.tab !== "kit" && api.actor.isOwner && chosenPrey(api) && (api.pv.picking || !readState(api.actor).prey)) return [{ key: "Enter", label: "Ask the GM", icon: "fa-paw" }];
    return [];
  },
  input(api, ev) { if (ev.target?.classList?.contains("hn-in")) api.pv.named = ev.target.value; },
  key(api, k, ev) {
    if (ev?.target?.classList?.contains("hn-in")) { if (k === "Enter") { this.click(api, "hn-named"); return true; } return k !== "Escape"; }
    if (api.tab !== "kit" && k === "Enter" && chosenPrey(api)) { this.click(api, "hn-track"); return true; }
    return false;
  },
  async click(api, a, el) {
    const actor = api.actor, pv = api.pv;
    switch (a) {
      case "hn-pick": pv.picking = true; pv.sel = null; pv.namedPick = null; api.play(api.SND.move, 0.4); api.render(); return;
      case "hn-cancel": pv.picking = false; api.render(); return;
      case "hn-prey": pv.sel = Number(el.dataset.i); pv.namedPick = null; api.play(api.SND.move, 0.4); api.render(); return;
      case "hn-named": { const n = String(pv.named ?? "").trim(); if (!n) return; pv.namedPick = n; pv.sel = null; api.render(); return; }
      case "hn-track": {
        const c = chosenPrey(api);
        if (!c || !actor.isOwner) return;
        const r = await run(api, () => op(actor, "track", { prey: c }), (res) => (res.won ? `Now tracking ${c.name} (−10 MP)` : `The trail went cold (−10 MP)${res.how ? ` · ${res.how}` : ""}`));
        if (r?.ok) { pv.last = `${c.name} · ${r.won ? "trail found" : "trail lost"}${r.how ? ` · ${r.how}` : ""}`; if (r.won) { pv.picking = false; pv.sel = null; pv.namedPick = null; } api.render(); }
        return;
      }
      case "hn-untrack": await run(api, () => op(actor, "untrack", { why: "stop" }), "Track ended"); return;
      case "hn-trap": pv.trap = el.dataset.k; api.play(api.SND.move, 0.4); api.render(); return;
      case "hn-size": pv.size = Math.max(1, Math.min(3, Number(el.dataset.n) || 1)); api.play(api.SND.move, 0.4); api.render(); return;
      case "hn-prepare": { const t = R.trapByKey(pv.trap); if (t) await run(api, () => op(actor, "prepare", { key: t.key, size: pv.size ?? 1 }), `${t.name} stored (${pv.size ?? 1})`); return; }
      case "hn-discard": await run(api, () => op(actor, "discard"), "Stored trap discarded"); return;
    }
  },
});

/** Open the Party Menu on this character's Hunter page. */
export function openClassPage(actor) {
  const open = globalThis.FUCompanion?.api?.partyMenu?.open;
  if (typeof open === "function") return open({ view: "class", actorId: actor?.id });
  return null;
}
