/**
 * Esper — Clairvoyance (TFA p152): "When an NPC becomes your focus or when you create a Bond towards an NPC: ask the
 * Game Master a single question about that NPC, which the Game Master must answer truthfully. You may use this gift
 * only once on each NPC."
 *
 * Two events, one flow:
 *  - Focus (in battle): the Clairvoyance item's reaction row (creature_status_applied, Cognitive Focus) runs its chain
 *    cv_pay → cv_ask → cv_fill; cv_ask is effect kind `clairvoyance_ask` (runAsk below).
 *  - Bond (any time): a Bond slot on the Esper's sheet gets a new name that matches an NPC. The client that made the
 *    edit is asked (a yes/no box); yes pays the gift (max(5, 5 × filled sections) MP), marks the NPC, posts the question
 *    box and fills 1 Brainwave section (after the gift resolves, as the gift rules say).
 *
 * The question box: a chat card whispered to the Esper's owners with a text field. Sending it whispers the question to
 * the GM (a card with an answer field); the GM's answer is whispered back to the Esper's owners.
 * Once per NPC: the NPC's actor id goes into flags.fabula-ultima-companion.subjectMarks.clairvoyance on the Esper
 * (read by SUBJECT_MARKED_CLAIRVOYANCE). Unlinked tokens of one NPC share its actor id, so they count as that NPC.
 * API: FUCompanion.api.clairvoyance
 */
const NS = "fabula-ultima-companion";
const TAG = "[FU Esper]";
const KEY = "clairvoyance";
const CLOCK = "Brainwave Clock";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isNpc = (a) => { const p = a?.system?.props ?? {}; return !!(String(p.npc_rank ?? "").trim() || String(p.species ?? "").trim()); };
const owns = (a, name) => !!(a?.items?.contents ?? [...(a?.items ?? [])]).find((i) => i.name === name);
const npcKey = (npc) => String(npc?.id ?? "");
const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
const ownerIds = (actor) => (game.users?.contents ?? []).filter((u) => !u.isGM && actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);

export function usedOn(esper, npc) {
  const list = esper?.flags?.[NS]?.subjectMarks?.[KEY];
  return Array.isArray(list) && list.includes(npcKey(npc));
}
async function markUsed(esper, npc) {
  const list = [...(esper?.flags?.[NS]?.subjectMarks?.[KEY] ?? [])];
  const k = npcKey(npc);
  if (!k || list.includes(k)) return;
  list.push(k);
  await esper.update({ [`flags.${NS}.subjectMarks.${KEY}`]: list });
}

const clockAe = (a) => (a?.effects?.contents ?? [...(a?.effects ?? [])]).find((e) => e.name === CLOCK && !e.disabled);
const clockOf = (a) => Number(clockAe(a)?.flags?.[NS]?.charges ?? 0) || 0;
const giftCost = (a) => Math.max(5, clockOf(a) * 5);
async function fillClock(a) {
  const ae = clockAe(a);
  if (!ae) return;
  const max = Number(ae.flags?.[NS]?.chargesMax ?? 4) || 4;
  const now = clockOf(a);
  if (now < max) await ae.update({ [`flags.${NS}.charges`]: now + 1 });
}

/**
 * The question box, whispered to the asker's owners (and the GM). Shared: Clairvoyance (default) and the Necromancer's
 * Speak with the Dead (o.title / o.intro / o.voice: the answer is spoken as the NPC / o.hint / o.source).
 */
export async function postPrompt(esper, npc, o = {}) {
  const whisper = [...new Set([...ownerIds(esper), ...gmIds()])];
  const title = o.title ?? `Clairvoyance: ${npc?.name ?? ""}`;
  const intro = o.intro ?? `Ask the GM one question about ${npc?.name ?? ""}. They must answer truthfully.`;
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: esper }),
    whisper,
    content: `<div class="fu-cv-card"><h3>${esc(title)}</h3><p>${esc(intro)}</p><div class="fu-cv-slot"></div></div>`,
    flags: { [NS]: { clairvoyance: { kind: "prompt", esperUuid: esper.uuid, esperName: esper.name, npcUuid: npc?.uuid ?? null, npcName: npc?.name ?? "",
      title, voice: !!o.voice, hint: o.hint ?? null, source: o.source ?? "Clairvoyance" } } },
  });
}

/** The Esper's owner sends the question: whispered to the GM with an answer field. */
export async function ask(promptMsgId, text) {
  const pm = game.messages?.get(promptMsgId);
  const f = pm?.flags?.[NS]?.clairvoyance;
  const q = String(text ?? "").trim();
  if (!f || f.kind !== "prompt" || !q) return null;
  if (findBy("question", promptMsgId)) return null;   // one question per use
  return ChatMessage.create({
    speaker: { alias: f.esperName },
    whisper: [...new Set([...gmIds(), game.user.id])],
    content: `<div class="fu-cv-card"><h3>${esc(f.title ?? `Clairvoyance: ${f.npcName}`)}</h3><p><b>${esc(f.esperName)} asks:</b> ${esc(q)}</p><div class="fu-cv-slot"></div></div>`,
    flags: { [NS]: { clairvoyance: { ...f, kind: "question", promptId: promptMsgId, question: q, askerId: game.user.id } } },
  });
}

/** The GM answers: whispered back to the Esper's owners (and the asker). */
export async function answer(questionMsgId, text) {
  const qm = game.messages?.get(questionMsgId);
  const f = qm?.flags?.[NS]?.clairvoyance;
  const a = String(text ?? "").trim();
  if (!f || f.kind !== "question" || !a || !game.user?.isGM) return null;
  if (findBy("answer", questionMsgId)) return null;
  const esper = await fromUuid(f.esperUuid).catch(() => null);
  const whisper = [...new Set([...ownerIds(esper), f.askerId, ...gmIds()].filter(Boolean))];
  return ChatMessage.create({
    speaker: { alias: f.voice ? f.npcName : (f.source ?? "Clairvoyance") },
    whisper,
    content: f.voice
      ? `<div class="fu-cv-card fu-cv-voice"><h3>${esc(f.title ?? f.npcName)}</h3><p><b>Q:</b> ${esc(f.question)}</p><p class="fu-cv-line"><b>${esc(f.npcName)}:</b> “${esc(a)}”</p>${f.hint ? `<p class="fu-cv-hint">${esc(f.hint)}</p>` : ""}</div>`
      : `<div class="fu-cv-card"><h3>${esc(f.title ?? `Clairvoyance: ${f.npcName}`)}</h3><p><b>Q:</b> ${esc(f.question)}</p><p><b>A:</b> ${esc(a)}</p><p class="fu-cv-hint">${esc(f.hint ?? "Describe the sensation that revealed this to you.")}</p></div>`,
    flags: { [NS]: { clairvoyance: { ...f, kind: "answer", questionId: questionMsgId, answer: a } } },
  });
}

function findBy(kind, parentId) {
  const field = kind === "question" ? "promptId" : "questionId";
  return (game.messages?.contents ?? []).find((m) => m.flags?.[NS]?.clairvoyance?.kind === kind && m.flags[NS].clairvoyance[field] === parentId) ?? null;
}

/** Effect kind `clairvoyance_ask` (the focus path): mark the subject NPC and post the question box. */
export async function runAsk(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "clairvoyance_ask", skipped: true };
  const esper = ctx?.reactorActor ?? null;
  const subjUuid = ctx?.payload?.subjectActorUuid ?? null;
  const npc = subjUuid ? await fromUuid(subjUuid).catch(() => null) : null;
  const npcActor = npc?.actor ?? npc;
  if (!esper || !npcActor) return { ok: false, kind: "clairvoyance_ask", reason: "no-subject" };
  await markUsed(esper, npcActor);
  const msg = await postPrompt(esper, npcActor);
  return { ok: true, kind: "clairvoyance_ask", applied: [npcActor.uuid], messageId: msg?.id ?? null };
}

/** The Bond path: pay, mark, ask, fill. Returns the prompt message, or null (declined / can't pay / used). */
export async function useFromBond(esper, npc, { confirm = true } = {}) {
  if (!esper || !npc || !owns(esper, "Clairvoyance") || usedOn(esper, npc)) return null;
  const cost = giftCost(esper);
  const mp = Number(esper.system?.props?.current_mp) || 0;
  if (mp < cost) { ui.notifications?.warn?.(`Clairvoyance: ${esper.name} needs ${cost} MP.`); return null; }
  if (confirm) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Clairvoyance" },
      content: `<p>${esc(esper.name)} created a Bond towards <b>${esc(npc.name)}</b>.</p><p>Use Clairvoyance: ask the GM one question about them for ${cost} MP?</p>`,
      rejectClose: false,
    }).catch(() => false);
    if (!ok) return null;
  }
  await esper.update({ "system.props.current_mp": mp - cost });
  await markUsed(esper, npc);
  const msg = await postPrompt(esper, npc);
  await fillClock(esper);
  console.log(TAG, `Clairvoyance (Bond): ${esper.name} → ${npc.name}, ${cost} MP`);
  return msg;
}

// ── Bond watch: a new Bond name on an Esper who owns Clairvoyance ──────────
function findNpcByName(name) {
  const n = String(name ?? "").trim().toLowerCase();
  if (!n) return null;
  const hit = (game.actors?.contents ?? []).find((a) => a.name.trim().toLowerCase() === n && isNpc(a));
  if (hit) return hit;
  for (const t of canvas?.scene?.tokens?.contents ?? []) if (t.name?.trim().toLowerCase() === n && isNpc(t.actor)) return t.actor;
  return null;
}
function installBondWatch() {
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const p = changes?.system?.props;
    if (!p || !owns(actor, "Clairvoyance")) return;
    const old = {};
    for (const k of Object.keys(p)) if (/^bond_[1-6]$/.test(k)) old[k] = String(actor.system?.props?.[k] ?? "").trim();
    if (Object.keys(old).length) options.fuCvOldBonds = old;
  });
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (userId !== game.user?.id || !options?.fuCvOldBonds) return;
    for (const [k, was] of Object.entries(options.fuCvOldBonds)) {
      const now = String(actor.system?.props?.[k] ?? "").trim();
      if (!now || now.toLowerCase() === was.toLowerCase()) continue;
      const npc = findNpcByName(now);
      if (!npc || usedOn(actor, npc)) continue;
      useFromBond(actor, npc).catch((e) => console.warn(TAG, "Clairvoyance (Bond) failed", e));
      break;   // one gift per event
    }
  });
}

// ── Chat cards: the text fields ───────────────────────────────────────────
function installCards() {
  Hooks.on("renderChatMessage", (msg, html) => {
    const f = msg.flags?.[NS]?.clairvoyance;
    if (!f || f.kind === "answer") return;
    const root = html?.[0] ?? html;
    const slot = root?.querySelector?.(".fu-cv-slot");
    if (!slot) return;
    const done = f.kind === "prompt" ? findBy("question", msg.id) : findBy("answer", msg.id);
    if (done) { slot.innerHTML = `<p class="fu-cv-hint">${f.kind === "prompt" ? "Question sent." : "Answered."}</p>`; return; }
    if (f.kind === "question" && !game.user.isGM) return;   // only the GM answers
    const label = f.kind === "prompt" ? "Ask" : "Answer";
    slot.innerHTML = `<textarea rows="2" style="width:100%" placeholder="${f.kind === "prompt" ? "Your question…" : "Your answer (truthful)…"}"></textarea><button type="button">${label}</button>`;
    slot.querySelector("button").addEventListener("click", async (ev) => {
      ev.preventDefault();
      const text = slot.querySelector("textarea").value;
      if (!String(text).trim()) return;
      ev.currentTarget.disabled = true;
      if (f.kind === "prompt") await ask(msg.id, text); else await answer(msg.id, text);
      ui.chat?.updateMessage?.(msg);
    });
  });
}

Hooks.once("init", () => {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.clairvoyance = { usedOn, postPrompt, ask, answer, useFromBond, runAsk, giftCost };
  installBondWatch();
  installCards();
});
