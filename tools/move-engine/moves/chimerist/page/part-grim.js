// ═════════ PAGE ONLY: the gameplay sandbox — Keren's Mimic Grimoire on the real catalog (115 learnable monster spells),
// the Mimic Tiers, Chimeric Mastery, the Seen list and the Forget me Nut level refund (the level-up stash).
(() => {
  const DATA = window.MIMIC || [], BASE = ["beast", "monster", "plant"], MAST = ["construct", "demon", "elemental", "undead"];
  const G = { sl: 5, nuts: 97, pts: 0, mast: [], book: [], seen: [], stash: [], pending: null, log: [], filter: "learnable", q: "", attr: "INS + WLP" };
  const id = (r) => r.a + "|" + r.n, byId = new Map(DATA.map((r) => [id(r), r]));
  const slots = (r) => (r.m.tier === "Ultimate" ? 2 : 1);
  const cap = () => (G.sl > 0 ? G.sl + 2 + 2 * G.mast.length : 0), used = () => G.book.reduce((s, k) => s + slots(byId.get(k)), 0);
  const allowed = (r) => BASE.includes(r.sp) || G.mast.some((m) => m.includes(r.sp));
  const why = (r) => (r.nl ? "Not learnable (boss / story)" : r.k === "support" ? "Needs a mimic profile (Rule 6)" : !allowed(r) ? "Needs Chimeric Mastery: " + r.sp : G.sl < 1 ? "No Spell Mimic" : G.book.includes(id(r)) ? "Known" : "");
  const say = (t) => { G.log.unshift(t); G.log.length = Math.min(G.log.length, 6); };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // starting grimoire: four real spells
  for (const n of ["Volt Stinger", "Arc Volt", "Spore Belch", "Flame Breath"]) { const r = DATA.find((x) => x.n === n && allowed(x)); if (r) G.book.push(id(r)); }
  // the learning check (Round 2): Keren INS d12 + WLP d10 against a DL by the creature's level vs hers (48); doubles of 6+ always pass
  const KL = 48, dlOf = (r) => { const g = r.L - KL; return g <= 0 ? 10 : g < 10 ? 13 : g < 20 ? 16 : 19; };
  function learn(k, rolled) { const r = byId.get(k); if (why(r)) return;
    if (!rolled) { const a = 1 + Math.floor(Math.random() * 12), b = 1 + Math.floor(Math.random() * 10), crit = a === b && a >= 6, dl = dlOf(r);
      if (!crit && a + b < dl) { if (!G.seen.includes(k)) G.seen.push(k); say(`${r.n}: rolled ${a} + ${b} = ${a + b} vs DL ${dl}. Not learned; kept in Seen (roll again at a rest).`); return render(); }
      say(`${r.n}: rolled ${a} + ${b} = ${a + b} vs DL ${dl}${crit ? " (critical)" : ""}. Pass.`); }
    const need = used() + slots(r) - cap();
    if (need > 0) { G.pending = { kind: "forget", k, need }; return render(); }
    G.book.push(k); G.seen = G.seen.filter((x) => x !== k); say(`Learned ${r.n} (${r.m.tier}).`); render(); }
  function forget(k) { const r = byId.get(k); G.book = G.book.filter((x) => x !== k); if (!G.seen.includes(k)) G.seen.push(k); say(`Forgot ${r.n}: back on the Seen list (free).`); }
  function pick(k) { const P = G.pending; if (!P) return; if (P.kind === "forget") { forget(k); P.need -= slots(byId.get(k)); if (P.need <= 0) { const nk = P.k; G.pending = null; return learn(nk, true); } }
    else { G.book = G.book.filter((x) => x !== k); G.stash.push(k); P.need -= slots(byId.get(k)); say(`${byId.get(k).n} goes to the stash (dormant).`); if (P.need <= 0) G.pending = null; }
    render(); }
  function overCapToStash() { const need = used() - cap(); if (need > 0) G.pending = { kind: "stash", need }; }
  function refund() { if (G.sl < 1 || G.nuts < 1 || G.pending) return; G.nuts--; G.pts++; G.sl--; say(`Refunded Spell Mimic → SL ${G.sl} (1 Forget me Nut).`);
    if (G.sl === 0) { G.stash.push(...G.book); G.book = []; say("SL 0: every learned spell is stashed; the INS/MIG choice can be picked again."); } else overCapToStash(); render(); }
  function buy() { if (G.sl >= 10 || G.pts < 1 || G.pending) return; G.pts--; G.sl++; say(`Bought Spell Mimic → SL ${G.sl}.`); wake(); render(); }
  function wake() { const back = []; for (const k of G.stash.slice()) { if (used() + slots(byId.get(k)) > cap() || !allowed(byId.get(k))) continue; G.book.push(k); G.stash = G.stash.filter((x) => x !== k); back.push(byId.get(k).n); } if (back.length) say("Back from the stash: " + back.join(", ") + "."); }
  function addMastery(pair) { if (G.mast.length >= 2) return; G.mast.push(pair); say(`Chimeric Mastery: ${pair.join(" + ")} (limit +2).`); wake(); render(); }
  function unlearnMastery() { if (!G.mast.length || G.nuts < 1 || G.pending) return; G.nuts--; const pair = G.mast.pop();
    const gone = G.book.filter((k) => pair.includes(byId.get(k).sp)); G.book = G.book.filter((k) => !gone.includes(k)); G.stash.push(...gone);
    say(`Unlearned Chimeric Mastery (${pair.join(" + ")}, 1 nut): ${gone.length} spell(s) of those Species stashed.`); overCapToStash(); render(); }
  function see(k) { if (!G.seen.includes(k) && !G.book.includes(k)) { G.seen.push(k); say(`Seen: ${byId.get(k).n} (roll for it at a camp or inn rest).`); render(); } }
  const tierCls = (t) => ({ Lesser: "t1", Standard: "t2", Greater: "t3", Ultimate: "t4", Curse: "t5" }[t] || "t0");
  const row = (r, extra = "") => `<tr${r.nl || r.k === "support" ? ' class="dim"' : ""}><td><b>${esc(r.n)}</b><small>${esc(r.a)} · L${r.L} ${esc(r.rk || "")} · ${esc(r.sp)}</small></td>
    <td><small>${esc(r.c)} · ${esc(r.t)}</small>${r.d ? `<small>${esc(r.d)} ${esc(r.e)}${r.ck ? " · " + esc(r.ck) : ""}${r.df === "def" ? " · vs DEF" : ""}</small>` : ""}${r.st ? `<small>${esc(r.st)}</small>` : ""}</td>
    <td>${r.k === "support" ? `<small>${r.nl ? "Not learnable" : "hand-made profile"}</small>` : `<span class="tier ${tierCls(r.m.tier)}">${r.m.tier}</span><small>${esc(r.m.cost)}${r.m.dmg ? " · " + esc(r.m.dmg) + " " + esc(r.e) : ""}${r.m.status ? " · " + esc(r.m.status) : ""}${r.m.tier === "Ultimate" ? " · 2 slots" : ""}</small>`}</td><td>${extra}</td></tr>`;
  function render() { const el = document.getElementById("grim"); if (!el) return; const q = G.q.toLowerCase();
    const list = DATA.filter((r) => (G.filter === "all" || (G.filter === "learnable" ? !why(r) || G.book.includes(id(r)) : G.filter === "mastery" ? r.g === "mastery" : r.k === "support")) && (!q || (r.n + " " + r.a + " " + r.e).toLowerCase().includes(q)));
    const P = G.pending;
    el.innerHTML = `<div class="gm-top">
      <div class="gm-stat"><b>Spell Mimic SL ${G.sl}</b><small>limit ${cap()} = SL + 2${G.mast.length ? ` + ${2 * G.mast.length} (Mastery)` : ""} · used ${used()}</small></div>
      <div class="gm-stat"><b>${G.nuts}</b><small>Forget me Nuts</small></div><div class="gm-stat"><b>${G.pts}</b><small>Skill Points</small></div>
      <div class="gm-act"><button data-a="refund" ${G.sl < 1 || P ? "disabled" : ""}>Refund a level (1 nut)</button><button data-a="buy" ${G.pts < 1 || G.sl >= 10 || P ? "disabled" : ""}>Buy the level back</button>
        <button data-a="m1" ${G.mast.length >= 2 ? "disabled" : ""} title="Heroic: needs the Chimerist class mastered">+ Mastery: Construct + Undead</button><button data-a="m2" ${G.mast.length >= 2 ? "disabled" : ""}>+ Mastery: Demon + Elemental</button><button data-a="unm" ${!G.mast.length || P ? "disabled" : ""}>Unlearn a Mastery (1 nut)</button></div></div>
      ${P ? `<div class="gm-pend">${P.kind === "forget" ? `Memory full: pick spell(s) to <b>forget</b> for ${esc(byId.get(P.k).n)} (free; they go back to Seen). Still to free: ${P.need} slot(s). <button data-a="cancel">Not now</button>` : `The refunded level can no longer hold every spell: pick ${P.need} slot(s) to <b>stash</b>. They come back when you buy the level again.`}</div>` : ""}
      <div class="gm-cols"><div><h3>Keren's grimoire</h3><table class="gm-t">${G.book.map((k) => row(byId.get(k), P ? `<button data-p="${esc(k)}">${P.kind === "forget" ? "Forget" : "Stash"}</button>` : `<button data-f="${esc(k)}">Forget</button>`)).join("") || '<tr><td class="muted">Empty</td></tr>'}</table>
        <h3>Stash (dormant, from refunds)</h3><table class="gm-t">${G.stash.map((k) => row(byId.get(k), "")).join("") || '<tr><td class="muted">Empty</td></tr>'}</table>
        <h3>Seen (roll again at a camp or inn rest)</h3><table class="gm-t">${G.seen.map((k) => row(byId.get(k), P ? "" : `<button data-l="${esc(k)}" ${why(byId.get(k)) ? "disabled" : ""}>Learn</button>`)).join("") || '<tr><td class="muted">Empty</td></tr>'}</table>
        <h3>What happened</h3><ol class="gm-log">${G.log.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>
      <div><h3>Our monster spells (${list.length} shown)</h3><div class="gm-filt"><select data-a="filter"><option value="learnable"${G.filter === "learnable" ? " selected" : ""}>Learnable now</option><option value="all"${G.filter === "all" ? " selected" : ""}>All 115</option><option value="mastery"${G.filter === "mastery" ? " selected" : ""}>Chimeric Mastery Species</option><option value="support"${G.filter === "support" ? " selected" : ""}>No damage (hand-made or not learnable)</option></select><input data-a="q" placeholder="search spell, monster, element" value="${esc(G.q)}"></div>
        <table class="gm-t gm-cat"><tr><th>Spell · caster</th><th>The monster's</th><th>Yours</th><th></th></tr>${list.map((r) => { const k = id(r), w = why(r);
          return row(r, P ? "" : `<button data-l="${esc(k)}" ${w ? `disabled title="${esc(w)}"` : ""}>${w === "Known" ? "Known" : "Learn"}</button>${!w || w.startsWith("Needs Chimeric") ? `<button class="ghost" data-s="${esc(k)}" title="the party saw it, nobody learned it">Seen</button>` : ""}`); }).join("")}</table></div></div>`;
    el.querySelectorAll("[data-l]").forEach((b) => b.onclick = () => learn(b.dataset.l));
    el.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { forget(b.dataset.f); render(); });
    el.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => pick(b.dataset.p));
    el.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => see(b.dataset.s));
    const A = (k) => el.querySelector(`[data-a="${k}"]`);
    A("refund").onclick = refund; A("buy").onclick = buy; A("m1").onclick = () => addMastery(["construct", "undead"]); A("m2").onclick = () => addMastery(["demon", "elemental"]); A("unm").onclick = unlearnMastery;
    if (A("cancel")) A("cancel").onclick = () => { G.pending = null; render(); };
    A("filter").onchange = (e) => { G.filter = e.target.value; render(); };
    const qi = A("q"); qi.oninput = (e) => { G.q = e.target.value; const pos = e.target.selectionStart; render(); const n = document.querySelector('#grim [data-a="q"]'); n.focus(); n.setSelectionRange(pos, pos); };
  }
  window.__GRIM = { G, render }; setTimeout(render, 50);
})();
