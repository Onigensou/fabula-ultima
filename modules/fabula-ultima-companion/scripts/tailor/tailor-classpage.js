/**
 * Tailor — the Party Menu class page (plan class-design/tailor, approved r4 mockup hud/status-model.js + tailor-hud.js).
 *   Model         a game status screen: the Model's stat window (left), their battle sprite on a chalk ring over a faint
 *                 tailor's pattern (centre), what the thread gives (right), the party row (below). Click an ally or ← → to
 *                 preview, Take measurements (Enter, 20 MP, no action outside battle), Esc back. Drag a card onto the centre.
 *   Sewing Table  Tailor-Made, once per rest: unpick a quality from one item and sew it onto a same-type item with none.
 * Writes go through tailor-store.js (the acting GM). Every number on the page explains itself on hover (data-tip).
 * Camp: FUCompanion.api.tailor.campSewingTable(actor) opens this page on the Sewing Table for the actor's player.
 */
import * as R from "./tailor-rules.js";
import { op, tailorLevel, sewnThisRest, qualitiesOf, MODEL_MP } from "./tailor-store.js";
import { CSS as PAGE_CSS } from "./tailor-classpage-css.js";
import { registerClassPage } from "../shared/class-pages.js";
import { getPartyRoster, vitalsOf } from "../party-menu/party-menu-core.js";
import { hydrateVideoCanvases } from "../battle-director/video-canvas.js";

const NS = R.MOD;
const TAG = "[FU Tailor]";
const SK = R.SKILLS;
const GEAR = new Set(["weapon", "armor", "shield"]);
const RAR = { common: 0, uncommon: 1, rare: 2, legendary: 3 };
const CHANNEL = "module.fabula-ultima-companion";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
const kindOf = (it) => String(it?.system?.props?.item_type ?? "").trim().toLowerCase();
const rarOf = (it) => String(it?.system?.props?.item_rarity ?? "").trim() || "Common";
const isVideo = (src) => /\.(webm|mp4|m4v|ogv)(\?|#|$)/i.test(String(src ?? ""));
const T = (tip) => `data-tip="${esc(tip)}" tabindex="0"`;

// ───────── the mockup's art (verbatim)
const DIAGRAM = `<svg class="tl-diag" viewBox="0 0 900 470" aria-hidden="true">
    <g class="ink">
      <circle cx="450" cy="235" r="196"/><circle cx="450" cy="235" r="150" class="dash"/><circle cx="450" cy="235" r="62" class="dash"/>
      <path d="M450 18 V452 M232 235 H668" class="dash"/>
      <path d="M302 110 C 330 96, 370 92, 396 104 L 410 160 C 404 210, 410 260, 420 330 L 300 342 C 292 280, 284 200, 302 110 Z"/>
      <path d="M296 104 C 326 88, 372 84, 402 98 L 418 160 C 412 210, 418 260, 428 338 L 292 350 C 282 282, 276 200, 296 104 Z" class="dash"/>
      <path d="M598 110 C 570 96, 530 92, 504 104 L 490 160 C 496 210, 490 260, 480 330 L 600 342 C 608 280, 616 200, 598 110 Z"/>
      <path d="M355 180 V300 M350 186 l5 -10 l5 10 M350 294 l5 10 l5 -10" class="thin"/>
      <path d="M545 180 V300 M540 186 l5 -10 l5 10 M540 294 l5 10 l5 -10" class="thin"/>
      <path d="M120 70 H230 M120 64 V76 M230 64 V76 M130 70 v-4 M140 70 v-4 M150 70 v-6 M160 70 v-4 M170 70 v-4 M180 70 v-6 M190 70 v-4 M200 70 v-4 M210 70 v-6 M220 70 v-4" class="thin"/>
      <path d="M680 400 H790 M680 394 V406 M790 394 V406 M690 400 v-4 M700 400 v-4 M710 400 v-6 M720 400 v-4 M730 400 v-4 M740 400 v-6 M750 400 v-4 M760 400 v-4 M770 400 v-6 M780 400 v-4" class="thin"/>
      <path d="M90 300 q 40 -60 90 -20 t 80 10" class="dash"/><path d="M700 120 q 50 -30 110 10" class="dash"/>
      <path d="M640 210 l 90 -40 M640 210 l 90 40 M730 170 a 45 45 0 0 1 0 80" class="thin"/>
      <path d="M150 380 l 30 -52 l 30 52 z M180 328 v 52" class="thin"/>
      <circle cx="760" cy="300" r="26" class="thin"/><path d="M760 274 v52 M734 300 h52" class="thin"/>
    </g>
    <g class="ink txt">
      <text x="122" y="56">lõg · xiiij ⅜</text><text x="684" y="390">þe hem · vij</text><text x="300" y="98">brest · xxij</text>
      <text x="508" y="98">bak · xix ½</text><text x="96" y="276">sleue · ix</text><text x="704" y="108">coller ¶ iij</text>
      <text x="636" y="198">ꝑ · ʒ iiij</text><text x="140" y="398">gusset</text><text x="732" y="344">grayne ↕</text>
      <text x="418" y="470">ffor þe Modell · cut ij</text>
    </g></svg>`;
const ROSETTE = `<svg class="tl-rosette" viewBox="0 0 40 52" aria-hidden="true"><path d="M12 30 L6 50 L14 45 L18 52 L20 33 Z" fill="#8a1d40"/><path d="M28 30 L34 50 L26 45 L22 52 L20 33 Z" fill="#b8325a"/>
    <g fill="#f2cc60" stroke="#8a5a10" stroke-width="1.2">${Array.from({ length: 12 }, (_, i) => `<ellipse cx="20" cy="7" rx="4.2" ry="7" transform="rotate(${i * 30} 20 20)"/>`).join("")}</g>
    <circle cx="20" cy="20" r="10" fill="#d25070" stroke="#fff2c2" stroke-width="1.6"/><path d="M14 26 L26 14" stroke="#f4f0e6" stroke-width="2" stroke-linecap="round"/><circle cx="25" cy="15" r="1.4" fill="#d25070" stroke="#3a2614" stroke-width=".8"/><path d="M14 26 C 13 20, 20 21, 18 16" fill="none" stroke="#fff2c2" stroke-width="1.2"/></svg>`;
const heart = (c) => `<svg class="tl-heart" viewBox="0 0 20 18" aria-hidden="true"><path d="M10 17 C 3 11, 0 8, 0 5 A 5 5 0 0 1 10 3 A 5 5 0 0 1 20 5 C 20 8, 17 11, 10 17 Z" fill="${c}"/></svg>`;
const BAR = (cur, max, cls) => `<span class="tl-sbar ${cls}"><i style="width:${max > 0 ? Math.max(0, Math.min(100, Math.round(100 * cur / max))) : 0}%"></i></span>`;

// ───────── data
function allyOf(a) {
  const v = vitalsOf(a);
  return { id: a.id, uuid: a.uuid, n: a.name, lv: v.level, hp: [v.hp, v.maxHp], mp: [v.mp, v.maxMp], ip: [v.ip, v.maxIp],
    cls: v.classes.slice(0, 2), spr: a.prototypeToken?.texture?.src || a.img, face: a.img };
}
function data(api) {
  const t = api.actor, pv = api.pv;
  const sl = { measure: R.slOf(t, SK.measure), shared: R.slOf(t, SK.shared), bond: R.slOf(t, SK.bond), fab: R.slOf(t, SK.fab), made: R.slOf(t, SK.made) };
  const model = R.modelOf(t);
  const allies = (pv.party ?? []).map((id) => game.actors?.get(id)).filter((a) => a && a.id !== t.id).map(allyOf);
  if (model && !allies.some((x) => x.id === model.id)) allies.push(allyOf(model));   // a Model outside the active party still shows
  const tv = vitalsOf(t), lvb = R.levelLine(tv.level);
  const style = R.styleOf(t), fab = R.fabOf(t);
  const gear = R.equippedGear(t).map((i) => ({ n: i.name, r: rarOf(i), pts: R.rarityStyle(i) }));
  const icon = (name) => R.skillItem(t, name)?.img || "icons/svg/item-bag.svg";
  const bondTo = (a) => (a ? R.bondToward(t, game.actors?.get(a.id)) : 0);
  const riderFor = (a) => (!a ? R.riderOf(t) : sl.measure ? sl.measure + bondTo(a) + sl.bond + lvb : 0);
  return { t, tv, sl, lvb, model: model ? model.id : null, allies, ally: (id) => allies.find((x) => x.id === id) ?? null,
    style, fab, gear, icon, bondTo, riderFor, tlv: tailorLevel(t), ipcap: sl.bond + 1, used: sewnThisRest(t) };
}

// ───────── tooltips (the mockup's 26 + the header and Sewing Table ones), real numbers
function tipHTML(D, key) {
  const [k, a] = String(key).split(":");
  const N = esc(D.t.name), x = a ? D.ally(a) : null, xn = x ? esc(x.n) : "";
  const SKT = {
    measure: `<b>Taking Measurement</b> (SL ${D.sl.measure}) · <span class='k-mp'>${MODEL_MP} MP</span>. Your <span class='tl-kw'>Model</span> stays until you pick another or rest; free to pick outside battle; in battle it takes the Equipment action, your action for that turn. The last foe that damaged you or your Model takes <span class='k-thread'>SL + bond + 1 per 10 levels</span> extra damage from your and your Model's attacks and spells.`,
    shared: `<b>Shared Attribution</b> (SL ${D.sl.shared}). When a foe's damage is about to hit you or your <span class='tl-kw'>Model</span>, either of you may spend <span class='k-ip'>1 IP</span>: take <span class='k-dmg'>SL</span> off before affinities, then the two of you split the rest. Both count as damaged.`,
    bond: `<b>Our Bond Is Unbreakable</b> (SL ${D.sl.bond}). Your bond toward your <span class='tl-kw'>Model</span> gains +SL. When your Model spends IP on an item, you may pay up to <span class='k-ip'>SL + 1</span> of it.`,
    fab: `<b>Looking Fabulous!</b> (SL ${D.sl.fab}). Your equipped gear gives Style by rarity. Every 3 Style gives you and your <span class="tl-kw">Model</span> +1 on style and appearance checks, up to SL.`,
  };
  if (k === "sk") return SKT[a] ?? "";
  if (k === "rail" && x) return `<b>${xn}</b> · Lv ${x.lv}${x.cls.length ? ` · ${esc(x.cls.join(" · "))}` : ""}. Click to preview, then Take measurements (<span class='k-mp'>${MODEL_MP} MP</span>) to make ${xn} your <span class='tl-kw'>Model</span>. You can also drag the card onto the centre.`;
  if (k === "mlv" && x) return `<b>Level ${x.lv}.</b> ${xn}'s character level.`;
  if (k === "mip" && x) return `<b>${xn}'s IP ${x.ip[0]}/${x.ip[1]}.</b> Inventory Points for items.${D.sl.bond ? ` With Our Bond, ${N} can pay up to <span class='k-ip'>${D.ipcap} IP</span> of an item ${xn} uses.` : ""}`;
  if (k === "plaque" && x) return `<b>${xn}</b> is ${N}'s <span class='tl-kw'>Model</span>: they share the extra damage on the <span class='tl-kw'>Measured</span> foe, the Life Threads and Our Bond's IP.`;
  if (k === "hpmp" && x) return `<b>${xn}'s</b> <span class='k-hp'>HP ${x.hp[0]}/${x.hp[1]}</span> and <span class='k-mp'>MP ${x.mp[0]}/${x.mp[1]}</span> right now. Life Threads split hits between ${xn} and you, so watch both.`;
  if (k === "cls") { const [id, i] = String(a).split("."), y = D.ally(id); return y ? `<b>${esc(y.cls[+i] ?? "")}</b> · one of ${esc(y.n)}'s classes. Any ally can be your <span class='tl-kw'>Model</span>, whatever their classes.` : ""; }
  if (k === "ribbon" && x) { const b = D.bondTo(x); return `<b>Bond toward ${xn}: ${b + D.sl.bond}.</b> ${N}'s own bond with ${xn} (${b}) + Our Bond Is Unbreakable (SL ${D.sl.bond}). The whole bond is added to the extra damage on the <span class='tl-kw'>Measured</span> foe.`; }
  if (k === "pin") { const m = D.ally(a) ?? null, b = m ? D.bondTo(m) : 0, r = D.riderFor(m);
    return `<b>Measured foe +${r}</b> · extra damage you and your <span class='tl-kw'>Model</span> deal to the <span class='tl-kw'>Measured</span> foe with Attacks and Spells.<br>Taking Measurement SL ${D.sl.measure} + bond ${b} + Our Bond ${D.sl.bond} + level ${D.lvb} (1 per 10 levels from level 20) = +${r}. It is added before affinities, so a weakness doubles it.`; }
  if (k === "item") return itemTip(D, a);
  return ({
    kwmodel: "<b class='tl-kw'>Model</b> · the ally you chose with Taking Measurement. They share your Rider on the <span class='tl-kw'>Measured</span> foe, your Life Threads and Our Bond's IP. You have one; it stays until you choose another or rest.",
    kwmeasured: "<b class='tl-kw'>Measured</b> · the last foe that damaged you or your <span class='tl-kw'>Model</span>. You both deal it the Rider as extra damage. The mark moves to the next foe that damages either of you.",
    htlv: `<b>Tailor level ${D.tlv}.</b> How many Tailor skill levels ${N} has. The Sewing Table adds 80 z × this to the item it makes.`,
    hlv: `<b>Level ${D.tv.level}.</b> ${N}'s character level. Every 10 levels from level 20 add +1 to the Rider (+${D.lvb} now).`,
    hip: `<b>IP ${D.tv.ip}/${D.tv.maxIp}.</b> Inventory Points. Life Threads (1 IP), the Marionette (2–6 IP) and Our Bond's payments come from here.`,
    hmp: `<b>MP ${D.tv.mp}/${D.tv.maxMp}.</b> Choosing a <span class='tl-kw'>Model</span> costs ${MODEL_MP} MP. Extra Spindle costs 10 MP per copied effect.`,
    help: "Hover or focus anything on this screen to see what it means.",
    preview: `<b>Preview.</b> This ally is not your <span class='tl-kw'>Model</span> yet. Take measurements (<span class='k-mp'>${MODEL_MP} MP</span>) to choose them, or Esc to go back.`,
    podium: "Your <span class='tl-kw'>Model</span>. Pick another ally in the row below to preview them.",
    mannequin: "No <span class='tl-kw'>Model</span> yet. Pick an ally in the row below, then Take measurements.",
    tailor: `<b>${N}, the Tailor.</b> A Tailor can't be their own <span class='tl-kw'>Model</span>.`,
    cost: `Taking measurements costs <span class='k-mp'>${MODEL_MP} MP</span>. Outside battle it takes no action. In battle it takes the Equipment action, which is your action for that turn.`,
    kwstyle: "<b class='tl-kw'>Style</b> · the total rarity of your equipped gear (Common 0, Uncommon 1, Rare 2, Legendary 3 per item). With Looking Fabulous!, every 3 Style gives you and your <span class='tl-kw'>Model</span> +1 (up to SL) on persuading, intimidating, dancing and other checks about how you look or carry yourself. Better gear and Tailor-Made items raise it.",
    line: "Your party. Click an ally (or ← →) to preview, then Take measurements.",
    gone: "Your current <span class='tl-kw'>Model</span>.",
    style: `<b>Style ${D.style} → +${D.fab}</b> (Looking Fabulous! SL ${D.sl.fab}). ${N}'s gear: ${D.gear.length ? D.gear.map((g) => `<span class="tl-r-${esc(g.r.toLowerCase())}">${esc(g.r)}</span> ${g.pts}`).join(" · ") : "nothing equipped"}. Every 3 Style = +1 for ${N} and their <span class='tl-kw'>Model</span> on persuading, intimidating, dancing and other checks about looks and manner, up to SL.`,
    made: `<b>Tailor-Made</b> · once per rest. Unpick a quality from one item (it is destroyed) and sew it onto an item of the same type with no quality. The new item becomes Rare and is worth <b>80 × Tailor level</b> more (+${80 * D.tlv} z now). You name it and pick its icon.`,
    badge: D.used ? "The Sewing Table is used for this rest. It opens again after your next rest." : "One use this rest. It opens again after every rest.",
    donor: "<b>Unpick from</b> · an item with a quality. It is destroyed; its first quality moves across.",
    recv: "<b>Sew onto</b> · an item of the same type with no quality. It keeps its own stats and gains the quality.",
  })[k] ?? "";
}
function itemTip(D, id) {
  const it = D.bag?.find((b) => b.id === id);
  if (!it) return "";
  return `<b>${esc(it.n)}</b> · <span class="tl-r-${esc(it.rar.toLowerCase())}">${esc(it.rar)}</span> ${esc(it.t)}${it.q ? ` · <span class='k-thread'>${esc(it.q)}</span>${it.qn > 1 ? ` (+${it.qn - 1} more; only the first moves)` : ""}` : " · no quality"} · worth ${it.z} z${it.eq ? " · equipped" : ""}.`;
}

// ───────── Model tab
const spr = (x, cls) => (isVideo(x.spr)
  ? `<video class="tl-spr ${cls}" src="${esc(x.spr)}" autoplay loop muted playsinline aria-hidden="true"></video>`
  : `<img class="tl-spr ${cls}" src="${esc(x.spr)}" alt="" draggable="false">`);
function hdr(api, D) {
  return `<span class="tl-hdr"><span ${T("htlv")}>Tailor ${D.tlv}</span><span ${T("sk:measure")}>Taking Measurement SL ${D.sl.measure}</span><span ${T("sk:shared")}>Shared Attribution SL ${D.sl.shared}</span><span ${T("sk:bond")}>Our Bond SL ${D.sl.bond}</span><span ${T("sk:fab")}>Looking Fabulous! SL ${D.sl.fab}</span><span class="k-ip" ${T("hip")}>IP ${D.tv.ip}/${D.tv.maxIp}</span><span class="k-mp" ${T("hmp")}>MP ${D.tv.mp}/${D.tv.maxMp}</span></span>`;
}
const TABS = [{ id: "model", label: "Model" }, { id: "sew", label: "Sewing Table" }];
function tabRow(api, D) {
  return `<div class="pm-tabs">${TABS.map((t) => `<span class="pm-tab pm-hit ${t.id === api.tab ? "is-on" : ""}" data-action="cls-tab" data-id="${t.id}">${t.label}</span>`).join("")}${api.kbd("Tab")}${api.tab === "sew" ? `<span class="tl-hdr"><span ${T("htlv")}>Tailor ${D.tlv}</span></span>` : hdr(api, D)}</div>`;
}
function modelTab(api, D) {
  const P = api.pv, kb = api.kbd;
  const id = P.pick || D.model, m = id ? D.ally(id) : null, preview = !!(P.pick && P.pick !== D.model);
  const land = P.swap && !P.swap.drawn;
  const stats = m ? `<div class="tl-swin" ${T(preview ? "preview" : "plaque:" + m.id)}>
        <div class="tl-shead"><b class="nm">${esc(m.n)}</b>${preview ? `<span class="tl-seal pv">Preview</span>` : `<span class="tl-seal" ${T("kwmodel")}>Model</span>`}<span class="tl-lvring" ${T("mlv:" + m.id)}><em>Lv</em>${m.lv}</span></div>
        <div class="tl-srow" ${T("hpmp:" + m.id)}><span class="lb k-hp">HP</span><b>${m.hp[0]}<small>/${m.hp[1]}</small></b>${BAR(m.hp[0], m.hp[1], "hp")}</div>
        <div class="tl-srow" ${T("hpmp:" + m.id)}><span class="lb k-mp">MP</span><b>${m.mp[0]}<small>/${m.mp[1]}</small></b>${BAR(m.mp[0], m.mp[1], "mp")}</div>
        <div class="tl-srow" ${T("mip:" + m.id)}><span class="lb k-ip">IP</span><b>${m.ip[0]}<small>/${m.ip[1]}</small></b><span class="tl-pips">${Array.from({ length: Math.min(12, m.ip[1]) }, (_, i) => `<i class="${i < m.ip[0] ? "on" : ""}"></i>`).join("")}</span></div>
        <div class="tl-scls">${m.cls.map((c, i) => `<span ${T("cls:" + m.id + "." + i)}>${esc(c)}</span>`).join("")}</div>
      </div>`
    : `<div class="tl-swin none" ${T("mannequin")}><div class="tl-shead"><b class="nm">No Model</b></div><p>Pick an ally in the row below to take their measurements.</p></div>`;
  const sk = (ic, n, v, tip, cls = "") => `<div class="tl-mv ${cls}" ${T(tip)}><span class="ic"><img src="${esc(ic)}" alt="" draggable="false"></span><span class="n">${n}</span><b class="v">${v}</b></div>`;
  const bond = m ? D.bondTo(m) + D.sl.bond : D.sl.bond;
  const moves = `<div class="tl-mvs"><span class="tl-mvhd">Tailor's thread</span>
        ${sk(D.icon(SK.measure), "Measured foe", `+${D.riderFor(m)}`, "pin" + (m ? ":" + m.id : ""), "gold")}
        ${sk(D.icon(SK.bond), "Bond", `${heart("#de4870")}${bond}`, m ? "ribbon:" + m.id : "kwmodel", "rose")}
        ${sk(D.icon(SK.shared), "Life Thread", `−${D.sl.shared}`, "sk:shared", "teal")}
        ${sk(D.icon(SK.fab), `<span class="tl-kw" ${T("kwstyle")}>Style</span> ${D.style}`, `+${D.fab}`, "style", "violet")}</div>`;
  const centre = m ? `<div class="tl-sfig${land ? " land" : ""}${preview ? " pv" : ""}" data-action="tl-podium" data-tldrop="podium" ${T(preview ? "preview" : "podium")} role="button" aria-label="${esc(m.n)}">${spr(m, "big")}<i class="tl-chalk"></i></div>`
    : `<div class="tl-sfig empty" data-action="tl-podium" data-tldrop="podium" ${T("mannequin")} role="button" aria-label="No Model yet"><span class="tl-manq"><i class="neck"></i><i class="torso"></i><i class="pole"></i><i class="feet"></i></span><i class="tl-chalk"></i></div>`;
  const me = `<div class="tl-pcard me" ${T("tailor")}><img src="${esc(D.t.img)}" alt="" draggable="false"><span class="nm">${esc(D.t.name)}</span><span class="tg">Tailor</span></div>`;
  const cards = D.allies.map((x) => {
    const on = D.model === x.id, sel = P.pick === x.id;
    return `<div class="tl-pcard${on ? " on" : ""}${sel ? " sel" : ""}" data-action="tl-ally" data-id="${x.id}" data-slot="${x.id}" data-tldrag="ally:${x.id}" ${T(on ? "gone" : "rail:" + x.id)} role="button" aria-pressed="${sel}" aria-label="${esc(x.n)}">${on ? '<i class="tl-arrow"></i>' : ""}<img src="${esc(x.face)}" alt="" draggable="false"><span class="nm">${esc(x.n)}</span>${on ? '<span class="tg">Model</span>' + ROSETTE : ""}</div>`;
  }).join("");
  const can = !!(P.pick && P.pick !== D.model);
  return `<div class="tl-sst${P.swap ? " swapping" : ""}">
      <div class="tl-sstage">${DIAGRAM}
        <span class="tl-help" ${T("help")} aria-label="Help: hover anything">?</span>
        ${stats}${centre}${moves}
      </div>
      <div class="tl-sfoot"><div class="tl-party" ${T("line")}>${me}${cards}</div>
        <div class="tl-keys"><button type="button" class="pm-btn pm-hit" data-action="tl-measure"${can ? "" : " disabled"}>${kb("Enter")} Take measurements <b class="k-mp" ${T("cost")}>${MODEL_MP} MP</b></button>
          <span class="tl-khint">${kb("←→")} Pick ally ${kb("Esc")} Back</span></div></div>
    </div>`;
}

// ───────── Sewing Table tab
const bagItem = (P, id) => P.bag?.find((b) => b.id === id) ?? null;
const canDonor = (it) => !!it?.q;
function canRecv(P, it) { const d = P.dItem; return !it.q && (!d || d.t === it.t); }
function sewLeft(api, D) {
  const P = api.pv;
  if (!D.sl.made) return `<div class="tl-rule"><b>Tailor-Made</b> · learn this Tailor skill to use the Sewing Table.</div>`;
  const items = P.bag ?? [];
  const grid = items.length ? `<div class="tl-bag">${items.map((it) => {
    const usedHere = P.dItem?.id === it.id || P.rItem?.id === it.id, bad = !canDonor(it) && !canRecv(P, it);
    const drag = usedHere || P.done ? "" : `data-action="tl-item" data-id="${it.id}" data-tldrag="item:${it.id}" role="button"`;
    return `<div class="tl-item${usedHere ? " used" : ""}${bad && !usedHere ? " no" : ""}${P.sel === it.id ? " sel" : ""}" ${drag} ${T("item:" + it.id)} aria-label="${esc(it.n)}">${RAR[it.rar.toLowerCase()] >= 2 ? `<span class="rare">${esc(it.rar)}</span>` : ""}<img src="${esc(it.img)}" alt="" draggable="false"><b>${esc(it.n)}</b><small>${esc(it.t)}${it.q ? `<br><span class="q">${esc(it.q)}</span>` : " · no quality"}</small></div>`;
  }).join("")}</div>` : `<div class="tl-bagempty">${P.loaded ? "No weapons, armor or shields in your bag." : "Opening your bag…"}</div>`;
  return `<span class="pm-section">Your bag <b>${P.sel ? "pick a slot" : "drag onto the table"}</b></span><div class="tl-sewscroll">${grid}
    <p class="tl-sewhint">Drop an <b>item with a quality</b> on the left slot and an item of the <b>same type with no quality</b> on the right. Click an item, then a slot, works too.</p>
    <div class="tl-rule" style="margin-top:6px" ${T("made")}><b>Tailor-Made</b> · once per rest. The donor is unpicked for good. The new Rare item keeps its own stats, gains the quality and is worth <b class="k-z">80 × Tailor level</b> more (Tailor ${D.tlv}: <b class="k-z">+${80 * D.tlv} z</b>, so <b class="k-z">+${40 * D.tlv} z</b> at the shop's 50% sell rate). You name it and pick its icon.</div></div>`;
}
function sewRight(api, D) {
  const P = api.pv, d = P.dItem, r = P.rItem, done = P.done;
  const slot = (k, it, lb) => `<div class="tl-tslot${it ? " full" : ""}${done && k === "donor" ? " gone" : ""}" data-action="tl-slot" data-id="${k}" data-tldrop="${k}" ${T(k)} role="button" aria-label="${lb}">
      <span class="lb">${lb}</span>${it ? `<img src="${esc(it.img)}" alt="" draggable="false"><b>${esc(it.n)}</b><small>${it.q ? esc(it.q) : "no quality"}</small>` : "<small>drop here</small>"}</div>`;
  const thread = `<div class="tl-tmid"><svg viewBox="0 0 70 60" aria-hidden="true"><path class="${done ? "st live" : "ghost"}" d="M0 30 C 15 0, 30 60, 45 30 S 62 18, 70 30" stroke="#de4870" stroke-width="3" fill="none" stroke-dasharray="${done ? 160 : "4 6"}" ${done ? 'style="stroke-dashoffset:160;animation:tlSew 1s ease-out forwards"' : ""}/></svg></div>`;
  const res = done ? `<span class="pm-section">Tailor-made</span><div class="tl-result"><img src="${esc(done.icon)}" alt="" draggable="false"><div><input class="tl-name pm-search" id="tl-rename" value="${esc(done.name)}" maxlength="28" aria-label="Name your item"${done.saved ? " disabled" : ""}>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px"><span class="tl-icons">${done.icons.map((ic) => `<button type="button" data-action="tl-icon" data-id="${esc(ic)}" aria-pressed="${done.icon === ic}"${done.saved ? " disabled" : ""}><img src="${esc(ic)}" alt="" draggable="false"></button>`).join("")}</span>
        <span class="tl-worth">Rare ${esc(done.type)} · <span class="q" style="color:#8a1d40">${esc(done.quality)}</span><br>worth ${done.base} + <span class="k-z">${done.bonus} z</span></span></div></div></div>
      <div class="tl-sewrow">${done.saved ? `<span class="tl-sewhint">${esc(done.name)} is in your bag.</span>` : `<button type="button" class="pm-btn pm-hit" data-action="tl-finish">${api.kbd("Enter")} Keep it</button><span class="tl-sewhint">Name it and pick its icon.</span>`}</div>` : "";
  const ready = d && r && !D.used && D.sl.made;
  return `<span class="pm-section">Sewing Table <span class="tl-badge${D.used ? " spent" : ""}" ${T("badge")}>${D.used ? "used this rest" : "1 use this rest"}</span></span>
      <div class="tl-table">${slot("donor", d, "Unpick from")}${thread}${slot("recv", r, "Sew onto")}</div>
      ${done ? res : `<div class="tl-sewrow"><button type="button" class="pm-btn pm-hit" data-action="tl-sew"${ready ? "" : " disabled"}>Sew the quality across</button><span class="tl-sewhint">${d && r ? `${esc(d.n)} is unpicked (destroyed). ${esc(r.n)} becomes Rare, worth <b class="k-z">+${80 * D.tlv} z</b> more (Tailor level ${D.tlv}).` : D.used ? "Used this rest. It opens again after your next rest." : "Fill both slots."}</span></div>`}`;
}

// ───────── state + actions
let LAST = null;   // { api, D } of the latest render: tooltips and drags read it
async function load(api) {
  const P = api.pv, t = api.actor;
  try { const r = await getPartyRoster(); P.party = (r.active ?? []).filter((a) => a?.type === "character").map((a) => a.id); }
  catch (e) { console.warn(TAG, "roster", e); P.party = []; }
  const bag = [];
  for (const it of t.items?.contents ?? []) {
    const type = kindOf(it);
    if (!GEAR.has(type)) continue;
    const orb = await qualitiesOf(it), s = orb?.slots?.filter(Boolean) ?? [];
    bag.push({ id: it.id, uuid: it.uuid, n: it.name, img: it.img, t: type, rar: rarOf(it), q: s[0]?.label ?? null, qn: s.length,
      z: num(it.system?.props?.item_cost), eq: it.system?.props?.isEquipped === true });
  }
  P.bag = bag;
  // keep the table's picks fresh (an item may have changed or gone)
  if (!P.done) { if (P.dItem) P.dItem = bagItem(P, P.dItem.id); if (P.rItem) P.rItem = bagItem(P, P.rItem.id); if (P.dItem && !canDonor(P.dItem)) P.dItem = null; if (P.rItem && (P.rItem.q || (P.dItem && P.dItem.t !== P.rItem.t))) P.rItem = null; }
  P.loaded = true;
}
const REASON = { mp: `Not enough MP (${MODEL_MP}).`, "in-battle": "In battle, use Taking Measurement on your turn.", "not-tailor": "Only a Tailor can take measurements.",
  "bad-model": "That ally can't be your Model.", used: "The Sewing Table is used for this rest.", "no-skill": "Learn Tailor-Made to use the Sewing Table.",
  type: "Same type only.", "donor-empty": "That item has no quality to unpick.", "recv-has": "It already has a quality.", "bad-items": "Those items aren't in your bag any more.",
  "not-owner": "That isn't your character.", "no-orbment": "Qualities aren't available right now." };
const why = (r, what) => REASON[r?.reason] ?? `${what} (${r?.reason ?? "no answer from the GM"}).`;

async function measure(api) {
  const P = api.pv, id = P.pick;
  if (!id || api.pv.working) return;
  const m = game.actors?.get(id);
  if (!m) return;
  P.working = true; api.busy(true);
  let r = null;
  try { r = await op(api.actor, "setModel", { modelUuid: m.uuid }); } catch (e) { console.warn(TAG, "setModel", e); }
  finally { P.working = false; api.busy(false); }
  if (!r?.ok) { api.play(api.SND.buzz, 0.5); api.toast(why(r, "Couldn't take measurements")); api.render(); return; }
  P.pick = null;
  const sw = P.swap = { to: id, drawn: false };
  setTimeout(() => { if (P.swap === sw) P.swap = null; }, 1400);
  api.play(api.SND.done, 0.6);
  api.toast(r.same ? `${m.name} is already your Model` : `${m.name} is your Model · −${MODEL_MP} MP`);
  api.render();
}
function pickNext(api, D, dir) {
  const ids = D.allies.map((x) => x.id);
  if (!ids.length) return;
  const cur = ids.indexOf(api.pv.pick || D.model);
  const n = cur < 0 ? ids[0] : ids[(cur + dir + ids.length) % ids.length];
  api.pv.pick = n === D.model ? null : n;
  api.pv.focusSlot = n;
  api.play(api.SND.move, 0.4); api.render();
}
function place(api, kind, id, zone) {
  const P = api.pv, D = data(api);
  if (kind === "ally" && zone === "podium") { P.pick = id === D.model ? null : id; if (P.pick) return measure(api); return api.render(); }
  if (kind !== "item" || (zone !== "donor" && zone !== "recv") || P.done) return;
  const it = bagItem(P, id);
  if (!it) return;
  const no = (msg) => { api.play(api.SND.buzz, 0.5); api.toast(msg); api.render(); };
  if (!D.sl.made) return no(REASON["no-skill"]);
  if (D.used) return no("The Sewing Table is used for this rest");
  if (zone === "donor") {
    if (!canDonor(it)) return no("Unpick from an item with a quality");
    if (P.rItem?.id === it.id) P.rItem = null;
    P.dItem = it; if (P.rItem && P.rItem.t !== it.t) P.rItem = null;
  } else {
    if (it.q) return no("It already has a quality");
    if (P.dItem && P.dItem.t !== it.t) return no(`Same type only: ${P.dItem.t}`);
    P.rItem = it;
  }
  P.sel = null; api.play(api.SND.ok, 0.45); api.render();
}
async function sew(api) {
  const P = api.pv, D = data(api), d = P.dItem, r = P.rItem;
  if (!d || !r || D.used || P.done || P.working) return;
  P.working = true; api.busy(true);
  let res = null;
  try { res = await op(api.actor, "sew", { donorUuid: d.uuid, recvUuid: r.uuid }); } catch (e) { console.warn(TAG, "sew", e); }
  finally { P.working = false; api.busy(false); }
  if (!res?.ok) { api.play(api.SND.buzz, 0.5); api.toast(why(res, "The thread snapped")); await load(api); api.render(); return; }
  const icons = [r.img, d.img, ...(P.bag ?? []).filter((b) => b.t === r.t && b.id !== d.id && b.id !== r.id).map((b) => b.img)].filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 4);
  P.rItem = { ...r, q: res.quality ?? d.q, rar: "Rare" };
  P.done = { itemUuid: res.itemUuid, name: r.n, icon: r.img, icons, type: r.t, quality: res.quality ?? d.q, base: r.z, bonus: res.bonus ?? 80 * D.tlv, saved: false };
  api.play(api.SND.done, 0.6);
  api.toast(`${d.n} unpicked · ${P.done.quality} sewn onto ${r.n}`);
  await load(api);
  api.render();
}
async function finish(api) {
  const P = api.pv, done = P.done;
  if (!done || done.saved || P.working) return;
  const name = String(done.name ?? "").trim() || null;
  P.working = true; api.busy(true);
  let res = null;
  try { res = await op(api.actor, "finish", { itemUuid: done.itemUuid, name, img: done.icon }); } catch (e) { console.warn(TAG, "finish", e); }
  finally { P.working = false; api.busy(false); }
  if (!res?.ok) { api.play(api.SND.buzz, 0.5); api.toast(why(res, "Couldn't name it")); api.render(); return; }
  done.saved = true; done.name = res.item ?? done.name;
  api.play(api.SND.ok, 0.5); api.toast(`${done.name} is ready`);
  await load(api);
  api.render();
}

// ───────── tooltip + drag (listeners once per menu root; they read LAST)
let tipEl = null, tipFor = null, tipWatch = 0;
function hideTip() { tipEl?.classList.remove("on"); tipFor = null; if (tipWatch) { clearInterval(tipWatch); tipWatch = 0; } }
function showTip(el) {
  const html = LAST ? tipHTML({ ...LAST.D, bag: LAST.api.pv.bag }, el.dataset.tip) : "";
  if (!html) return hideTip();
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "fu-tl-tip"; tipEl.setAttribute("role", "tooltip"); }
  if (!tipEl.isConnected) document.body.appendChild(tipEl);
  tipEl.innerHTML = html; tipEl.classList.add("on"); tipFor = el;
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  let x = r.left + r.width / 2 - w / 2, y = r.top - h - 10;
  if (y < 8) y = r.bottom + 10;
  x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
  tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
  if (!tipWatch) tipWatch = setInterval(() => { if (!tipFor?.isConnected) hideTip(); }, 250);
}
let drag = null, lastDrag = 0;
function bindRoot(root) {
  if (!root || root._fuTl) return;
  root._fuTl = true;
  root.addEventListener("pointerover", (e) => { if (drag?.ghost) return; const el = e.target.closest?.(".fu-tl [data-tip]"); if (el) { if (el !== tipFor) showTip(el); } else if (tipFor) hideTip(); });
  root.addEventListener("pointerleave", hideTip);
  root.addEventListener("focusin", (e) => { const el = e.target.closest?.(".fu-tl [data-tip]"); if (el) showTip(el); });
  root.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || !LAST) return;
    const d = e.target.closest?.(".fu-tl [data-tldrag]");
    if (!d) return;
    e.preventDefault();
    drag = { el: d, spec: d.dataset.tldrag, x0: e.clientX, y0: e.clientY, ghost: null, root };
  });
}
function onMove(e) {
  if (!drag) return;
  if (!drag.ghost && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) {
    const g = document.createElement("div");
    g.className = "fu-tl-ghost"; g.appendChild(drag.el.cloneNode(true)); g.style.transform = "translate(-50%,-50%)";
    document.body.appendChild(g); drag.ghost = g; drag.el.classList.add("dragging"); hideTip();
  }
  if (!drag.ghost) return;
  drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`;
  const over = document.elementFromPoint(e.clientX, e.clientY), t = over?.closest?.(".fu-tl [data-tldrop]");
  drag.root.querySelectorAll(".fu-tl [data-tldrop]").forEach((el) => el.classList.toggle("hot", el === t));
}
function onUp(e) {
  if (!drag) return;
  const d = drag; drag = null;
  d.el.classList.remove("dragging");
  if (!d.ghost) return;
  d.ghost.remove(); lastDrag = Date.now();
  d.root.querySelectorAll(".fu-tl .hot").forEach((el) => el.classList.remove("hot"));
  const over = document.elementFromPoint(e.clientX, e.clientY), t = over?.closest?.(".fu-tl [data-tldrop]");
  if (!t || !LAST) return;
  const [kind, id] = d.spec.split(":");
  place(LAST.api, kind, id, t.dataset.tldrop);
}
if (typeof window !== "undefined" && !globalThis.__fuTailorDrag) {
  globalThis.__fuTailorDrag = true;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

// ───────── the page
const PENDING = { actorId: null, tab: null };   // camp: open straight on the Sewing Table
registerClassPage({
  id: "tailor",
  label: "Tailor",
  css: PAGE_CSS,
  applies: (actor) => actor?.type === "character" && R.isTailor(actor),
  tabs: () => TABS,
  enter(api) {
    Object.assign(api.pv, { pick: null, swap: null, sel: null, dItem: null, rItem: null, done: null, bag: [], party: [], loaded: false, working: false });
    if (PENDING.actorId === api.actor.id && PENDING.tab) { api.setTab(PENDING.tab); PENDING.actorId = null; PENDING.tab = null; }
    load(api).then(() => api.render()).catch((e) => console.warn(TAG, "load", e));
  },
  body(api) {
    const D = data(api);
    LAST = { api, D };
    if (api.tab === "sew") return `<div class="pm-win fu-tl l">${tabRow(api, D)}${sewLeft(api, D)}</div><div class="pm-win fu-tl">${sewRight(api, D)}</div>`;
    return `<div class="pm-win fu-tl l">${tabRow(api, D)}${modelTab(api, D)}</div>`;
  },
  bodyClass: (api) => (api.tab === "sew" ? "fu-tl-sewbody" : "fu-tl-body"),
  key(api, k, ev) {
    const P = api.pv;
    if (ev?.target?.id === "tl-rename") {
      if (k === "Enter") { finish(api); return true; }
      if (k === "Escape") { ev.target.blur(); return true; }
      return true;
    }
    if (api.tab === "sew") {
      if (k === "Escape" && P.sel) { P.sel = null; api.play(api.SND.back, 0.4); api.render(); return true; }
      if (k === "Enter") { if (P.done && !P.done.saved) finish(api); else if (P.dItem && P.rItem) sew(api); return true; }
      return false;
    }
    const D = data(api);
    if (k === "ArrowLeft" || k === "ArrowRight") { pickNext(api, D, k === "ArrowRight" ? 1 : -1); return true; }
    if (k === "Enter") { if (P.pick) measure(api); return true; }
    if (k === "Escape" && P.pick) { P.pick = null; api.play(api.SND.back, 0.4); api.render(); return true; }
    return false;
  },
  async click(api, action, el) {
    if (Date.now() - lastDrag < 80) return;
    const P = api.pv, id = el?.dataset?.id;
    switch (action) {
      case "tl-ally": { const D = data(api); P.pick = P.pick === id || id === D.model ? null : id; api.play(api.SND.move, 0.4); api.render(); return; }
      case "tl-podium": if (P.pick) await measure(api); return;
      case "tl-measure": await measure(api); return;
      case "tl-item": if (P.done) return; P.sel = P.sel === id ? null : id; api.play(api.SND.move, 0.4); api.render(); return;
      case "tl-slot":
        if (P.done) return;
        if (P.sel) return place(api, "item", P.sel, id);
        if (id === "donor" && P.dItem) { P.dItem = null; P.rItem = P.rItem && !P.rItem.q ? P.rItem : null; api.play(api.SND.back, 0.4); api.render(); }
        else if (id === "recv" && P.rItem) { P.rItem = null; api.play(api.SND.back, 0.4); api.render(); }
        return;
      case "tl-sew": await sew(api); return;
      case "tl-icon": if (P.done && !P.done.saved) { P.done.icon = id; api.play(api.SND.move, 0.4); api.render(); } return;
      case "tl-finish": await finish(api); return;
    }
  },
  input(api, ev) { if (ev.target?.id === "tl-rename" && api.pv.done) api.pv.done.name = ev.target.value; },
  mount(api) {
    const root = api.root();
    if (!root) return;
    bindRoot(root);
    if (api.pv.swap) api.pv.swap.drawn = true;
    if (tipFor && !tipFor.isConnected) hideTip();
    hydrateVideoCanvases(root, ".fu-tl video.tl-spr");
    if (api.pv.focusSlot) { root.querySelector(`.fu-tl .tl-pcard[data-slot="${CSS.escape(api.pv.focusSlot)}"]`)?.focus({ preventScroll: true }); api.pv.focusSlot = null; }
  },
});

// Live refresh: an HP/MP change, a Model pick from elsewhere, an item made or lost.
let refreshT = 0;
function refresh(actor, reload) {
  const L = LAST;
  if (!L || !actor || !globalThis.FUCompanion?.api?.partyMenu?.isOpen?.()) return;
  const root = L.api.root?.();
  if (!root?.querySelector?.(".fu-tl")) return;
  const ids = new Set([L.api.actor.id, ...(L.api.pv.party ?? [])]);
  if (!ids.has(actor.id)) return;
  clearTimeout(refreshT);
  refreshT = setTimeout(async () => {
    if (reload && actor.id === L.api.actor.id) await load(L.api).catch(() => {});
    if (L.api.root?.()?.querySelector?.(".fu-tl")) L.api.render();
  }, 120);
}
Hooks.on("updateActor", (a) => refresh(a, false));
for (const h of ["createActiveEffect", "deleteActiveEffect"]) Hooks.on(h, (e) => refresh(e?.parent, false));
for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (it) => refresh(it?.parent, true));

// ───────── camp: the Sewing Table activity (camp-system/activities/activity-sewing-table.js)
const WAIT_MS = 10 * 60 * 1000;
const isOpen = () => !!globalThis.FUCompanion?.api?.partyMenu?.isOpen?.();
async function openSewingTable(actorOrId) {
  const actor = typeof actorOrId === "string" ? game.actors?.get(actorOrId) : actorOrId;
  if (!actor) return false;
  PENDING.actorId = actor.id; PENDING.tab = "sew";
  await globalThis.FUCompanion?.api?.partyMenu?.open?.({ actorId: actor.id, view: "class" });
  // a character with several class pages lands on the first: switch to ours (its enter reads PENDING)
  if (PENDING.actorId) document.querySelector(`#fud-party-menu [data-action="cls-page"][data-id="tailor"]`)?.click();
  return isOpen();
}
async function untilClosed(ms = WAIT_MS) {
  const end = Date.now() + ms;
  await new Promise((r) => setTimeout(r, 400));
  while (isOpen() && Date.now() < end) await new Promise((r) => setTimeout(r, 500));
}
function ownerUserIdOf(actor) {
  return Object.entries(actor?.ownership ?? {}).find(([id, lvl]) => { const u = game.users?.get(id); return id !== "default" && lvl === 3 && u && !u.isGM && u.active; })?.[0] ?? null;
}
const waiters = new Map();
/** Camp activity body (run on the primary GM): open the Sewing Table for the actor's player and wait until they close it. */
async function campSewingTable(actor) {
  if (!actor) return;
  const owner = ownerUserIdOf(actor);
  if (!owner || owner === game.user?.id) { if (await openSewingTable(actor)) await untilClosed(); return; }
  const opId = foundry.utils.randomID();
  const done = new Promise((resolve) => {
    const t = setTimeout(() => { waiters.delete(opId); resolve(); }, WAIT_MS + 30000);
    waiters.set(opId, () => { clearTimeout(t); waiters.delete(opId); resolve(); });
  });
  game.socket.emit(CHANNEL, { type: "tailor:sewtable:open", payload: { opId, actorId: actor.id, userId: owner } });
  await done;
}
Hooks.once("ready", () => {
  game.socket?.on(CHANNEL, async (msg) => {
    if (msg?.type === "tailor:sewtable:done") { waiters.get(msg.payload?.opId)?.(); return; }
    if (msg?.type !== "tailor:sewtable:open" || msg.payload?.userId !== game.user?.id) return;
    const { opId, actorId } = msg.payload;
    try { if (await openSewingTable(actorId)) await untilClosed(); }
    catch (e) { console.warn(TAG, "sewing table", e); }
    game.socket.emit(CHANNEL, { type: "tailor:sewtable:done", payload: { opId } });
  });
  const api = globalThis.FUCompanion?.api?.tailor;
  if (api) Object.assign(api, { openSewingTable, campSewingTable });
});

export { openSewingTable, campSewingTable };
