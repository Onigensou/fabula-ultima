// ============================================================================
// Playtest Console · Story, Travel, Inspect (lane PT-E) — GM user interface
// ----------------------------------------------------------------------------
// Called once from playtest-story.js after "oniPlaytestReady" (Mistilteinn GM).
// Sections only, through PT.registerSection (CONTRACT.md §2). Writes always
// run in ONE PT.mutate per click (restore point first).
// ============================================================================
import { SCENARIOS, SWITCH_GROUPS, SWITCH_LABELS, STORY_SWITCHES } from "./story-data.js";
import {
  resolveScenario, scenarioSwitchWrites, questSyncOps, exactInvestigation, checkConsistency, overlayOn,
  explainRoutine, explainEvent, explainDoor, arrivalSpots, groupScenes, changeSceneTargets,
} from "./story-core.js";

const STYLE_ID = "oni-pt-story-style";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const notify = (kind, msg) => globalThis.ui?.notifications?.[kind]?.(msg);
const PERIODS = ["morning", "afternoon", "evening", "night"];
const WEATHERS = ["", "clear", "cloudy", "rain", "storm", "snow", "fog"];
const MODE_OFF = "Enter playtest mode first (Play tab).";

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
#oni-playtest-console .pte-sc{border-top:1px solid #33363e;padding:4px 0}
#oni-playtest-console .pte-sc:first-child{border-top:0}
#oni-playtest-console .pte-sc .t{font-weight:700}
#oni-playtest-console .pte-sc details{margin-top:2px}
#oni-playtest-console .pte-sc summary,#oni-playtest-console details.pte-g>summary{cursor:pointer;color:#9ecbff}
#oni-playtest-console .pte-keys{font:11px/1.35 Consolas,monospace;color:#c8e1ff;word-break:break-word}
#oni-playtest-console .pte-sw{display:flex;gap:6px;align-items:flex-start;padding:1px 0}
#oni-playtest-console .pte-sw .n{font:10px/1.3 Consolas,monospace;color:#8b93a1}
#oni-playtest-console .pte-sw.staged{background:#3a3320}
#oni-playtest-console .pte-scroll{max-height:320px;overflow:auto}
#oni-playtest-console input.pte-in,#oni-playtest-console select.pte-in{background:#111317;color:#e4e6eb;border:1px solid #5a606c;border-radius:4px;height:22px;padding:0 4px;box-sizing:border-box}
#oni-playtest-console input.pte-in.num{width:54px}
#oni-playtest-console .pte-head{font-weight:700;margin:4px 0 2px}
#oni-playtest-console .pte-why{border-left:3px solid #6ea8fe;padding:3px 6px;background:#22252b;margin:3px 0}
#oni-playtest-console .pte-why.no{border-left-color:#f0c674}
#oni-playtest-console .pte-why .h{font-weight:700}
#oni-playtest-console .pte-why ul{margin:2px 0 0 14px;padding:0;color:#aab}
#oni-playtest-console .pte-scn{display:flex;gap:6px;align-items:center;padding:1px 0}
#oni-playtest-console .pte-scn .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#oni-playtest-console .pte-spots{display:flex;flex-wrap:wrap;gap:3px;padding:2px 0 4px 10px}
#oni-playtest-console .pte-cur{color:#7ee787}
`;
  document.head.appendChild(st);
}

export function installStoryUI(PT, A) {
  ensureStyle();
  const sections = [];
  const reg = (def) => { sections.push(`${def.tab}:${def.id}`); return PT.registerSection(def); };
  // Staged edits shared by the Story sections, applied together in one mutate.
  const stage = { sw: new Map(), ev: new Map(), lead: new Map(), quest: [], vars: new Map(), time: null };
  const staged = () => stage.sw.size + stage.ev.size + stage.lead.size + stage.quest.length + stage.vars.size + (stage.time ? 1 : 0);
  const clearStage = () => { stage.sw.clear(); stage.ev.clear(); stage.lead.clear(); stage.quest = []; stage.vars.clear(); stage.time = null; };
  let last = null;           // { kind, text, warn[] } last result line
  const ui = { exact: true, valuesFilter: "", rawFilter: "", evFilter: "", travelFilter: "", inspectPick: "", inspectOut: null, wherePick: "" };

  const lock = (b, ctx) => { if (!ctx.isActive) { b.disabled = true; b.title = MODE_OFF; } return b; };
  const btn = (label, cls, onClick) => { const b = document.createElement("button"); b.type = "button"; b.className = `pt-btn ${cls ?? ""}`; b.textContent = label; b.addEventListener("click", onClick); return b; };
  const pendingOn = () => { const sw = Object.fromEntries(stage.sw); for (const [id, v] of stage.ev) sw[id] = v; for (const [id, v] of stage.lead) sw[id] = v; return overlayOn(A.isOn, sw); };
  const nowCtx = () => A.ctx();
  const stagedCtx = () => (stage.time ? { ...nowCtx(), ...stage.time } : nowCtx());

  async function run(label, fn, ctx) {
    const r = await PT.mutate(label, fn, { source: "pt-e.story" });
    if (!r.ok) notify("warn", `Playtest: ${label} — ${r.reason}${r.error ? `: ${r.error}` : ""}`);
    ctx?.refresh?.();
    return r;
  }

  // ════════════════════════ STORY TAB ════════════════════════
  // ── 1. live check + staged bar ──
  reg({ id: "pt-e.check", tab: "story", title: "Story check", order: 5, render(el, ctx) {
    const c = nowCtx();
    const now = checkConsistency(A.isOn, c);
    const n = staged();
    const after = n ? checkConsistency(pendingOn(), stagedCtx()) : null;
    const fresh = after ? after.filter((w) => !now.some((x) => x.id === w.id)) : [];
    el.innerHTML = `
      <div class="pt-row"><span class="grow">${esc(A.T()?.enabled ? A.T().label() : "No clock")}</span></div>
      ${now.length ? `<div class="pt-warn"><b>The current state contradicts the story (${now.length}):</b><ul class="pt-list">${now.map((w) => `<li>⚠ ${esc(w.text)} <span class="pte-keys">${esc(w.keys.join(", "))}</span></li>`).join("")}</ul></div>` : `<div class="pt-muted">No story contradictions in the current state.</div>`}
      ${last ? `<div class="${last.kind === "err" ? "pt-err" : "pt-muted"}" data-pte="last">${esc(last.text)}</div>` : ""}
      ${n ? `<div class="pte-head">${n} staged change(s)</div><div class="pte-keys">${esc(stagedSummary())}</div>
        ${fresh.length ? `<div class="pt-warn" data-pte="stagewarn"><b>Applying this contradicts the story:</b><ul class="pt-list">${fresh.map((w) => `<li>⚠ ${esc(w.text)}</li>`).join("")}</ul></div>` : ""}
        <div class="pt-actions" data-pte="stagebar"></div>` : ""}`;
    if (n) {
      const bar = el.querySelector('[data-pte="stagebar"]');
      bar.append(lock(btn(fresh.length ? "Apply anyway" : "Apply staged changes", fresh.length ? "danger" : "primary", () => applyStaged(ctx)), ctx), btn("Discard", "", () => { clearStage(); ctx.refresh(); }));
    }
  } });

  function stagedSummary() {
    const p = [];
    if (stage.time) p.push(`time → Day ${stage.time.day} ${stage.time.period}`);
    for (const [k, v] of stage.sw) p.push(`${k}=${v ? "on" : "off"}`);
    for (const [k, v] of stage.ev) p.push(`${k} ${v ? "found" : "removed"}`);
    for (const [k, v] of stage.lead) p.push(`${k} ${v ? "known" : "removed"}`);
    for (const q of stage.quest) p.push(`${q.op} ${q.id}${q.obj ? `.${q.obj}` : ""}`);
    for (const [k, v] of stage.vars) p.push(`${k}:=${v}`);
    return p.join(" · ");
  }

  async function applyStaged(ctx) {
    const n = staged();
    const snap = { sw: Object.fromEntries(stage.sw), ev: Object.fromEntries(stage.ev), lead: Object.fromEntries(stage.lead), quest: [...stage.quest], vars: Object.fromEntries(stage.vars), time: stage.time };
    const r = await run(`Story: ${n} change(s)`, async () => {
      if (snap.time) await A.setTime(snap.time.day, snap.time.period);
      const sw = { ...snap.sw, ...snap.ev, ...snap.lead };
      const w = await A.writeSwitches(sw);
      const inv = await A.writeInvestigation({ evidence: snap.ev, leads: snap.lead });
      const q = await A.questOps(snap.quest);
      await A.writeVariables(snap.vars);
      return { ok: true, switches: w, inv, quests: q };
    }, null);
    if (r.ok) clearStage();
    setLast(r, `Applied ${n} change(s)`);
    ctx.refresh();
  }

  function setLast(r, what) {
    const warn = checkConsistency(A.isOn, nowCtx());
    if (!r.ok) last = { kind: "err", text: `${what} failed: ${r.reason}${r.error ? ` (${r.error})` : ""}` };
    else last = { kind: "ok", text: `${what}. Restore point #${r.point?.seq ?? "?"} taken first.${warn.length ? ` ${warn.length} contradiction(s) now.` : " Story consistent."}` };
  }

  // ── 2. scenarios ──
  reg({ id: "pt-e.scenarios", tab: "story", title: "Scenarios", order: 10, render(el, ctx) {
    el.innerHTML = `<div class="pt-row"><label><input type="checkbox" data-pte="exact" ${ui.exact ? "checked" : ""}> Exact: a clean moment (every other story switch off, evidence/leads and quests set to the scenario's only)</label></div>
      <div class="pt-muted">A scenario sets the switches, evidence, quest steps and time the real events set on the way there. A restore point is taken first.</div>
      <div data-pte="list"></div>`;
    el.querySelector('[data-pte="exact"]').addEventListener("change", (e) => { ui.exact = e.target.checked; });
    const host = el.querySelector('[data-pte="list"]');
    for (const sc of SCENARIOS) {
      const r = resolveScenario(sc.id);
      const box = document.createElement("div");
      box.className = "pte-sc"; box.dataset.scenario = sc.id;
      const writes = scenarioSwitchWrites(r, { exact: true, isOn: () => false });
      const check = r.overlay ? [] : checkConsistency(overlayOn(() => false, writes), r.time ?? nowCtx());
      box.innerHTML = `<div class="pt-row"><span class="grow t">${esc(sc.title)}</span></div>
        <div class="pt-muted">${esc(sc.desc)}</div>
        <details><summary>What it sets</summary><div class="pte-keys">
          ${r.time ? `Time: Day ${r.time.day}, ${esc(r.time.period)}<br>` : ""}
          ${r.on.length ? `On (${r.on.length}): ${esc(r.on.join(", "))}<br>` : ""}
          ${r.off.length ? `Off: ${esc(r.off.join(", "))}<br>` : ""}
          ${r.evidence.length ? `Evidence: ${esc(r.evidence.join(", "))}<br>` : ""}
          ${r.allEvidence ? "Evidence + leads: every id in investigation.json<br>" : ""}
          ${r.quests.length ? `Quests (given; objectives with an on switch completed): ${esc(r.quests.join(", "))}<br>` : ""}
          ${r.overlay ? "Adds to the current state." : (check.length ? `<span class="pt-warn">Check: ${esc(check.map((w) => w.text).join(" "))}</span>` : "Check: consistent.")}
        </div></details>`;
      const row = box.querySelector(".pt-row");
      row.appendChild(lock(btn("Apply", "primary", () => applyScenario(sc.id, ctx)), ctx));
      host.appendChild(box);
    }
  } });

  async function applyScenario(id, ctx) {
    const r = resolveScenario(id);
    const Inv = A.I();
    let evidence = r.evidence, leads = [];
    if (r.allEvidence) {
      evidence = (Inv?.content?.evidence ?? []).map((e) => e.id);
      leads = (Inv?.content?.leads ?? []).map((l) => l.id);
    }
    const res = await run(`Scenario: ${r.title}`, async () => {
      if (r.time && !r.overlay) await A.setTime(r.time.day, r.time.period);
      const exact = ui.exact && !r.overlay;
      const invPlan = exact ? exactInvestigation(Inv?.state?.(), { evidence, leads })
        : { evidence: Object.fromEntries(evidence.map((e) => [e, true])), leads: Object.fromEntries(leads.map((l) => [l, true])), switchesOff: [] };
      const writes = scenarioSwitchWrites(r, { exact: ui.exact, isOn: A.isOn, extraOn: [...evidence, ...leads], extraOff: invPlan.switchesOff });
      const w = await A.writeSwitches(writes);
      const inv = await A.writeInvestigation({ evidence: invPlan.evidence, leads: invPlan.leads });
      const Q = A.Q();
      const resets = exact ? [...(Q?.defs instanceof Map ? Q.defs.keys() : [])].filter((id) => Q.status(id)).map((id) => ({ op: "reset", id })) : [];
      const q = await A.questOps([...resets, ...questSyncOps(r.quests, Q?.defs, A.isOn)]);
      return { ok: true, switches: w, inv, quests: q.filter((x) => x.ok).length };
    }, null);
    setLast(res, `Scenario "${r.title}" applied${res.ok ? ` (${res.result?.switches ?? 0} switch writes, ${res.result?.inv ?? 0} evidence/leads, ${res.result?.quests ?? 0} quest steps)` : ""}`);
    ctx.refresh();
  }

  // ── 3. story values (plain names) ──
  reg({ id: "pt-e.values", tab: "story", title: "Story values", order: 20, render(el, ctx) {
    const c = nowCtx();
    const st = stage.time ?? { day: c.day ?? 1, period: c.period ?? "morning" };
    el.innerHTML = `
      <div class="pte-head">Day and time</div>
      <div class="pt-row">Day <input class="pte-in num" type="number" min="1" data-pte="day" value="${esc(st.day)}">
        <select class="pte-in" data-pte="period">${PERIODS.map((p) => `<option ${p === st.period ? "selected" : ""}>${p}</option>`).join("")}</select>
        <span data-pte="timebtn"></span></div>
      <div class="pt-row">Weather now <select class="pte-in" data-pte="weather">${WEATHERS.map((w) => `<option value="${w}">${w || "(natural)"}</option>`).join("")}</select>
        <span data-pte="wxbtn"></span><span class="pt-muted grow">now: ${esc(c.weather ?? "?")}${c.fog ? " (fog)" : ""}</span></div>
      <div class="pt-muted">Setting the day/time does not run the world events in between (S10A/S11A); scenarios set their results.</div>
      <div class="pte-head">Story switches <input class="pte-in" data-pte="filter" placeholder="search" value="${esc(ui.valuesFilter)}"></div>
      <div class="pte-scroll" data-pte="groups"></div>
      <div class="pte-head">Quests</div><div class="pte-scroll" data-pte="quests"></div>
      <div class="pte-head">Evidence and leads <input class="pte-in" data-pte="evfilter" placeholder="search" value="${esc(ui.evFilter)}"></div>
      <div class="pte-scroll" data-pte="ev"></div>`;
    el.querySelector('[data-pte="timebtn"]').appendChild(btn("Stage", "", () => {
      stage.time = { day: Math.max(1, Number(el.querySelector('[data-pte="day"]').value) || 1), period: el.querySelector('[data-pte="period"]').value };
      ctx.refresh();
    }));
    el.querySelector('[data-pte="wxbtn"]').appendChild(lock(btn("Set weather", "", async () => {
      const w = el.querySelector('[data-pte="weather"]').value;
      const r = await run(`Weather now: ${w || "natural"}`, async () => { await A.setWeather(w); return { ok: true }; }, null);
      setLast(r, `Weather set to ${w || "natural"}`); ctx.refresh();
    }), ctx));

    // switches by subject
    const gHost = el.querySelector('[data-pte="groups"]');
    const drawGroups = () => {
      const f = ui.valuesFilter.trim().toLowerCase();
      gHost.replaceChildren();
      for (const g of SWITCH_GROUPS) {
        const items = g.items.filter(([n, l]) => !f || n.toLowerCase().includes(f) || l.toLowerCase().includes(f));
        if (!items.length) continue;
        const d = document.createElement("details"); d.className = "pte-g"; if (f) d.open = true;
        const onCount = items.filter(([n]) => A.isOn(n)).length;
        d.innerHTML = `<summary>${esc(g.title)} <span class="pt-muted">(${onCount}/${items.length} on)</span></summary>`;
        for (const [n, l] of items) d.appendChild(switchRow(n, l, ctx));
        gHost.appendChild(d);
      }
    };
    drawGroups();
    el.querySelector('[data-pte="filter"]').addEventListener("input", (e) => { ui.valuesFilter = e.target.value; drawGroups(); });

    // quests
    const qHost = el.querySelector('[data-pte="quests"]');
    const Q = A.Q();
    if (!Q?.enabled) qHost.innerHTML = `<div class="pt-muted">Quest log is off.</div>`;
    else for (const [id, def] of (Q.defs instanceof Map ? Q.defs : new Map())) {
      const v = Q.get?.(id, { gm: true });
      const status = Q.status(id) ?? "not given";
      const box = document.createElement("div");
      box.innerHTML = `<div class="pt-row"><span class="grow"><b>${esc(def.title ?? id)}</b> <span class="pt-muted">${esc(id)} · ${esc(status)}</span></span></div>`;
      const row = box.querySelector(".pt-row");
      if (status === "not given") row.appendChild(btn("Give", "", () => { stage.quest.push({ op: "give", id }); ctx.refresh(); }));
      else row.appendChild(btn("Reset", "", () => { stage.quest.push({ op: "reset", id }); ctx.refresh(); }));
      for (const o of (v?.objectives ?? def.objectives ?? [])) {
        const state = o.state ?? "open";
        const r = document.createElement("div"); r.className = "pte-sw";
        r.innerHTML = `<input type="checkbox" ${state === "done" ? "checked" : ""} ${status === "not given" ? "disabled" : ""}><span>${esc(o.text ?? o.id)} <span class="n">${esc(o.id)}${o.auto?.switch ? ` · ${esc(o.auto.switch)}` : ""}${o.hidden ? " · hidden" : ""}</span></span>`;
        r.querySelector("input").addEventListener("change", (e) => {
          stage.quest.push(e.target.checked ? { op: "completeObjective", id, obj: o.id } : { op: "reopenObjective", id, obj: o.id, force: true });
          ctx.refresh();
        });
        box.appendChild(r);
      }
      qHost.appendChild(box);
    }

    // evidence + leads
    const eHost = el.querySelector('[data-pte="ev"]');
    const drawEv = () => {
      const Inv = A.I();
      const st = Inv?.state?.() ?? { evidence: {}, leads: {} };
      const f = ui.evFilter.trim().toLowerCase();
      eHost.replaceChildren();
      const add = (kind, id, title, have, map) => {
        if (f && !id.toLowerCase().includes(f) && !String(title).toLowerCase().includes(f)) return;
        const r = document.createElement("div"); r.className = `pte-sw${map.has(id) ? " staged" : ""}`;
        const v = map.has(id) ? map.get(id) : have;
        r.innerHTML = `<input type="checkbox" ${v ? "checked" : ""}><span>${esc(title)} <span class="n">${kind} ${esc(id)}</span></span>`;
        r.querySelector("input").addEventListener("change", (e) => { if (e.target.checked === have) map.delete(id); else map.set(id, e.target.checked); ctx.refresh(); });
        eHost.appendChild(r);
      };
      for (const l of Inv?.content?.leads ?? []) add("lead", l.id, l.title ?? l.id, !!st.leads?.[l.id], stage.lead);
      for (const e of Inv?.content?.evidence ?? []) add("evidence", e.id, e.title ?? e.id, !!st.evidence?.[e.id], stage.ev);
      if (!eHost.children.length) eHost.innerHTML = `<div class="pt-muted">${Inv?.enabled === false ? "Investigation is off." : "Nothing matches."}</div>`;
    };
    drawEv();
    el.querySelector('[data-pte="evfilter"]').addEventListener("input", (e) => { ui.evFilter = e.target.value; drawEv(); });
  } });

  function switchRow(name, label, ctx) {
    const have = A.isOn(name);
    const v = stage.sw.has(name) ? stage.sw.get(name) : have;
    const r = document.createElement("div");
    r.className = `pte-sw${stage.sw.has(name) ? " staged" : ""}`; r.dataset.sw = name;
    r.innerHTML = `<input type="checkbox" ${v ? "checked" : ""}><span>${esc(label ?? name)}${label ? ` <span class="n">${esc(name)}</span>` : ""}</span>`;
    r.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked === have) stage.sw.delete(name); else stage.sw.set(name, e.target.checked);
      ctx.refresh();
    });
    return r;
  }

  // ── 4. raw switches / variables ──
  reg({ id: "pt-e.raw", tab: "story", title: "Raw switches and variables", order: 30, render(el, ctx) {
    el.innerHTML = `<div class="pt-warn">Raw editor: any switch by name. The Story check above warns when a combination contradicts the story; nothing is repaired for you.</div>
      <div class="pt-row"><input class="pte-in" data-pte="rf" placeholder="search switches" value="${esc(ui.rawFilter)}">
        <input class="pte-in" data-pte="addname" placeholder="new switch name"><span data-pte="addbtn"></span></div>
      <div class="pte-scroll" data-pte="rawlist"></div>
      <div class="pte-head">Variables</div><div data-pte="vars"></div>`;
    const G = A.G();
    const names = () => [...new Set([...(G?.switchNames?.() ?? []), ...STORY_SWITCHES])].sort((a, b) => a.localeCompare(b));
    const host = el.querySelector('[data-pte="rawlist"]');
    const draw = () => {
      const f = ui.rawFilter.trim().toLowerCase();
      const all = names().filter((n) => !f || n.toLowerCase().includes(f));
      host.replaceChildren(...all.slice(0, 300).map((n) => switchRow(n, null, ctx)));
      if (all.length > 300) host.insertAdjacentHTML("beforeend", `<div class="pt-muted">${all.length - 300} more; narrow the search.</div>`);
    };
    draw();
    el.querySelector('[data-pte="rf"]').addEventListener("input", (e) => { ui.rawFilter = e.target.value; draw(); });
    el.querySelector('[data-pte="addbtn"]').appendChild(btn("Stage on", "", () => {
      const n = el.querySelector('[data-pte="addname"]').value.trim(); if (!n) return;
      stage.sw.set(n, true); ctx.refresh();
    }));
    const vHost = el.querySelector('[data-pte="vars"]');
    for (const n of G?.variableNames?.() ?? []) {
      const r = document.createElement("div"); r.className = "pt-row";
      const cur = stage.vars.has(n) ? stage.vars.get(n) : G.getVariable(n);
      r.innerHTML = `<span class="grow">${esc(n)}</span><input class="pte-in num" type="number" value="${esc(cur)}">`;
      r.querySelector("input").addEventListener("change", (e) => { stage.vars.set(n, Number(e.target.value) || 0); ctx.refresh(); });
      vHost.appendChild(r);
    }
    if (!vHost.children.length) vHost.innerHTML = `<div class="pt-muted">No variables.</div>`;
  } });

  // ════════════════════════ TRAVEL TAB ════════════════════════
  const MOD = A.MOD;
  function sceneData() {
    const folderPath = (f) => { const p = []; while (f) { p.unshift(f.name); f = f.folder; } return p.join(" / "); };
    const list = game.scenes.contents.map((s) => ({
      id: s.id, name: s.name, navName: s.navName, folder: folderPath(s.folder), code: String(s.flags?.[MOD]?.locationCode ?? "").trim() || null,
      spawn: s.flags?.[MOD]?.oniFabula?.general?.spawnPoint ?? null, width: s.width, height: s.height, grid: s.grid?.size ?? 100,
      tiles: s.tiles.contents.map((t) => ({ id: t.id, x: t.x, y: t.y, width: t.width, height: t.height,
        door: t.flags?.[MOD]?.teleporter ?? null, event: eventOf(t) ? { name: docName(t), startMode: eventOf(t).startMode } : null })),
      tokens: s.tokens.contents.map((k) => ({ id: k.id, name: k.name, x: k.x, y: k.y, width: k.width * (s.grid?.size ?? 100), height: k.height * (s.grid?.size ?? 100),
        hidden: k.hidden, actorId: k.actorId, routine: k.flags?.[MOD]?.routine ?? null })),
      incoming: [],
    }));
    // doors are events with a Change Scene row: name each arrival marker by the places that lead to it
    const byRef = new Map(); for (const s of list) { byRef.set(s.id, s); byRef.set(s.name, s); }
    for (const sc of game.scenes.contents) {
      if (/retired/i.test(sc.name) || /retired/i.test(sc.folder?.name ?? "")) continue;
      for (const d of [...sc.tiles.contents, ...sc.tokens.contents]) {
        const ev = eventOf(d); if (!ev?.eventRows) continue;
        for (const t of changeSceneTargets(ev.eventRows)) {
          const dest = byRef.get(t.scene); if (dest && t.mark) dest.incoming.push({ from: sc.navName || sc.name, mark: t.mark });
        }
      }
    }
    return list;
  }

  reg({ id: "pt-e.travel", tab: "travel", title: "Jump to a place", order: 10, render(el, ctx) {
    const scenes = sceneData();
    const spots = arrivalSpots(scenes);
    const cur = canvas?.scene?.id;
    el.innerHTML = `<div class="pt-muted">The party arrives the way a door's Change Scene row moves it (the teleporter's cross-scene move, then the map's own music, sky, routines and HUD), at a marker the doors use. A restore point is taken first.</div>
      <div class="pt-row"><input class="pte-in" data-pte="tf" placeholder="search places" value="${esc(ui.travelFilter)}"><span class="pt-muted grow">now: <span class="pte-cur">${esc(canvas?.scene?.navName || canvas?.scene?.name || "?")}</span></span></div>
      <div class="pte-scroll" data-pte="tl" style="max-height:420px"></div>`;
    const host = el.querySelector('[data-pte="tl"]');
    const draw = () => {
      const f = ui.travelFilter.trim().toLowerCase();
      host.replaceChildren();
      for (const g of groupScenes(scenes)) {
        const ss = g.scenes.filter((s) => !f || `${s.name} ${s.navName ?? ""} ${s.code ?? ""} ${g.title}`.toLowerCase().includes(f));
        if (!ss.length) continue;
        const d = document.createElement("details"); d.className = "pte-g"; if (f || ss.some((s) => s.id === cur)) d.open = true;
        d.innerHTML = `<summary>${esc(g.title)} <span class="pt-muted">(${ss.length})</span></summary>`;
        for (const s of ss) {
          const row = document.createElement("div"); row.className = "pte-scn"; row.dataset.scene = s.id;
          row.innerHTML = `<span class="grow ${s.id === cur ? "pte-cur" : ""}">${esc(s.navName || s.name)} <span class="pt-muted">${esc(s.code ?? "")}</span></span>`;
          const sp = document.createElement("div"); sp.className = "pte-spots"; sp.hidden = true;
          for (const a of spots.get(s.id) ?? []) {
            const b = lock(btn(a.label, a.kind === "door" || /^Door from/.test(a.label) ? "primary" : "", () => goTo(s, a, ctx)), ctx);
            b.dataset.kind = a.kind; sp.appendChild(b);
          }
          row.appendChild(btn("▸", "", () => { sp.hidden = !sp.hidden; }));
          d.append(row, sp);
        }
        host.appendChild(d);
      }
    };
    draw();
    el.querySelector('[data-pte="tf"]').addEventListener("input", (e) => { ui.travelFilter = e.target.value; draw(); });
  } });

  async function goTo(scene, spot, ctx) {
    // An event holds the GM's view on its own stage: travelling under it strands the GM on the old map.
    const running = window.oni?.EventSystem?.Flow?.state?.running?.size ?? 0;
    if (running) {
      last = { kind: "err", text: "Travel refused: an event is running. Finish it, or end it with the GM chip's End, then travel." };
      notify("warn", "Playtest: an event is running; travel after it ends.");
      ctx.refresh();
      return { ok: false, reason: "event-running" };
    }
    const r = await run(`Travel: ${scene.navName || scene.name} · ${spot.label}`, async () => { await A.travel(scene.id, spot); return { ok: true }; }, null);
    setLast(r, `Travelled to ${scene.navName || scene.name} (${spot.label})`);
    ctx.refresh();
    return r;
  }

  // ════════════════════════ INSPECT TAB ════════════════════════
  function eventOf(doc) {
    for (const [, scopeObj] of Object.entries(doc?.flags ?? {})) {
      if (!scopeObj || typeof scopeObj !== "object") continue;
      if ("isEventTile" in scopeObj) return scopeObj;
      for (const v of Object.values(scopeObj)) if (v && typeof v === "object" && "isEventTile" in v) return v;
    }
    return null;
  }
  function docName(doc) {
    const f = doc?.flags?.[MOD] ?? {};
    const label = f.examineLabel || f.townName || f.m2name || f.eventsName || f.examineName || f.trailName || f.eventName || eventOf(doc)?.name;
    return doc?.name || label || `${doc?.documentName ?? "Tile"} ${doc?.id}`;
  }

  function sceneItems(scene) {
    const out = [];
    if (!scene) return out;
    for (const t of scene.tokens) {
      const tag = t.flags?.[MOD]?.routine ?? null, ev = eventOf(t);
      if (tag?.npcId || (ev && ev.isEventTile !== false)) out.push({ key: `token:${t.id}`, kind: "npc", label: `NPC: ${t.name}${tag?.anchor ? ` [${tag.anchor}]` : ""}${t.hidden ? " (hidden)" : ""}`, doc: t });
    }
    for (const t of scene.tiles) {
      const ev = eventOf(t), door = t.flags?.[MOD]?.teleporter;
      if (ev?.isEventTile) out.push({ key: `tile:${t.id}`, kind: "event", label: `${ev.startMode === "stepIn" ? "Event" : "Examine"}: ${docName(t)}${t.hidden ? " (hidden)" : ""}`, doc: t });
      else if (door && (door.enabled === true || door.enabled === "true")) out.push({ key: `door:${t.id}`, kind: "door", label: `Door: ${door.promptName || docName(t)}`, doc: t });
    }
    return out;
  }

  function placeName(code) {
    const s = game.scenes.find((x) => String(x.flags?.[MOD]?.locationCode ?? "").trim() === code);
    const inv = A.I()?.place?.(code);
    return `${inv && inv !== code ? inv : (s?.navName || s?.name || code)} [${code}]`;
  }

  function explainEventDoc(doc, name) {
    const L = A.L(), G = A.G();
    const data = eventOf(doc) ?? {};
    const sceneId = doc.parent?.id ?? canvas?.scene?.id;
    const reader = G.readerFor(sceneId, doc.id);
    return explainEvent({
      name, data, mem: G.getMemory(sceneId, doc.id), hidden: doc.documentName === "Tile" ? !!doc.hidden : false,
      evalCond: (c) => L.evalCondition(c, reader), norm: (c) => L.normalizeCondition(c), describe: (c) => L.describeCondition(c),
      evalSet: (row) => L.evalConditionSet(row, reader),
    });
  }

  function explainItem(it) {
    const doc = it.doc;
    const T = A.T();
    if (it.kind === "door") return explainDoor({ name: it.label.replace(/^Door: /, "The door "), flags: doc.flags?.[MOD]?.teleporter ?? {}, isOn: A.isOn });
    if (it.kind === "event") return explainEventDoc(doc, docName(doc));
    // NPC token: routine (where) + talk event (what)
    const tag = doc.flags?.[MOD]?.routine ?? null;
    const name = doc.name;
    let out = { headline: "", lines: [] };
    if (tag?.npcId && T?.enabled) {
      const routine = (T.routines ?? []).find((r) => r.npcId === tag.npcId) ?? null;
      const tctx = T.context();
      const resolved = routine ? T.core.resolveRoutine(routine, tctx) : null;
      const code = String(doc.parent?.flags?.[MOD]?.locationCode ?? "").trim() || null;
      out = explainRoutine({ routine, resolved, sceneCode: code, tag, placeName, matches: (c) => T.core.matches(c, tctx), ctx: tctx, name });
      if (!code) out.lines.push("This map has no location code, so the clock never shows or hides tokens here.");
      out.lines.push(`The token is ${doc.hidden ? "hidden" : "visible"} right now.`);
      if (doc.flags?.[MOD]?.arrivalCast) out.lines.push("It belongs to the map's one-time arrival cast (hidden for good once the party leaves).");
    } else {
      out = { headline: `${name} is not moved by the clock (no routine): ${doc.hidden ? "hidden" : "visible"} because an event or the GM set it so.`, lines: [] };
    }
    if (eventOf(doc)?.isEventTile) {
      const ev = explainEventDoc(doc, `Talking to ${name}`);
      out.lines.push(`Talk: ${ev.headline}`, ...ev.lines.map((l) => `  ${l}`));
    }
    return out;
  }

  const whyHtml = (label, r) => `<div class="pte-why ${r.here === false || r.available === false || r.idle ? "no" : ""}" data-why="${esc(label)}">
    <div class="pt-muted">${esc(label)}</div><div class="h">${esc(r.headline)}</div>${r.lines?.length ? `<ul>${r.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div>`;

  reg({ id: "pt-e.inspect", tab: "inspect", title: "Why isn't this working?", order: 10, render(el, ctx) {
    const scene = canvas?.scene ?? game.scenes?.active;
    const items = sceneItems(scene);
    const T = A.T();
    const routines = T?.enabled ? [...(T.routines ?? [])].sort((a, b) => String(a.name ?? a.npcId).localeCompare(String(b.name ?? b.npcId))) : [];
    el.innerHTML = `<div class="pt-row"><span class="grow">${esc(scene?.navName || scene?.name || "No scene")} · ${esc(T?.enabled ? T.label() : "")}</span></div>
      <div class="pt-row"><select class="pte-in grow" data-pte="pick"><option value="">— pick an NPC, event or door on this map (${items.length}) —</option>${items.map((i) => `<option value="${esc(i.key)}" ${i.key === ui.inspectPick ? "selected" : ""}>${esc(i.label)}</option>`).join("")}</select></div>
      <div class="pt-row"><select class="pte-in grow" data-pte="where"><option value="">— where is…? (any NPC with a routine) —</option>${routines.map((r) => `<option value="${esc(r.npcId)}" ${r.npcId === ui.wherePick ? "selected" : ""}>${esc(r.name ?? r.npcId)}</option>`).join("")}</select></div>
      <div class="pt-actions" data-pte="acts"></div>
      <div data-pte="out">${ui.inspectOut ?? ""}</div>`;
    const out = el.querySelector('[data-pte="out"]');
    const show = (html) => { ui.inspectOut = html; out.innerHTML = html; };
    el.querySelector('[data-pte="pick"]').addEventListener("change", (e) => {
      ui.inspectPick = e.target.value;
      const it = items.find((i) => i.key === e.target.value);
      if (!it) return show("");
      try { show(whyHtml(it.label, explainItem(it))); }
      catch (err) { show(`<div class="pt-err">Could not be explained (${esc(it.key)}): ${esc(err?.message ?? err)}</div>`); }
    });
    el.querySelector('[data-pte="where"]').addEventListener("change", (e) => {
      ui.wherePick = e.target.value;
      const routine = routines.find((r) => r.npcId === e.target.value);
      if (!routine) return show("");
      const tctx = T.context();
      const resolved = T.core.resolveRoutine(routine, tctx);
      const code = String(scene?.flags?.[MOD]?.locationCode ?? "").trim() || null;
      show(whyHtml(`Where is ${routine.name ?? routine.npcId}?`, explainRoutine({ routine, resolved, sceneCode: code, placeName, matches: (c) => T.core.matches(c, tctx), ctx: tctx })));
    });
    el.querySelector('[data-pte="acts"]').appendChild(btn("Explain everything on this map", "", () => {
      show(items.map((it) => { try { return whyHtml(it.label, explainItem(it)); } catch (err) { return `<div class="pt-err">${esc(it.label)}: could not be explained (${esc(err?.message ?? err)})</div>`; } }).join("") || `<div class="pt-muted">Nothing to inspect on this map.</div>`);
    }));
  } });

  // test hook (headless + live harness): the pure explainers bound to the live game
  return { sections, stage, ui, sceneItems: () => sceneItems(canvas?.scene), explainItem, applyScenario, applyStaged, goTo, sceneData };
}
