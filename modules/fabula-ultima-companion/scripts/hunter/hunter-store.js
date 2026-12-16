/**
 * Hunter — the state that lives outside a conflict: the trap stored at camp (Master Trapper) and the tracked prey (Track).
 * flags.fabula-ultima-companion.hunter = { stored: { key, size, at } | null, prey: { actorId, name, img, sl, at } | null }
 * on the WORLD actor. Reads are safe anywhere; every write goes through one GM-side handler (advancement-net socket, the
 * Merchant pattern), which re-reads the actor, checks the requester owns it (or is the GM) and writes the whole flag once.
 *  prepare  { key, size }  Master Trapper, at camp (a camp scene; the GM may do it anywhere): pay the trap's IP (Master
 *                          Trapper −1 on tier 2+) + 5 MP per creature; replaces a stored trap (decision hn-stored: it stays
 *                          until thrown, across scenes and sessions).
 *  discard                 the stored trap goes, nothing back.
 *  spend                   Throw Trap used it.
 *  track    { prey, sl }   the GM-side Track: GM confirm, 10 MP, the opposed check, then the prey is set.
 *  untrack  { why }        the Track ended.
 */
import * as R from "./hunter-rules.js";
import { registerHandler, request, installNet } from "../advancement/advancement-net.js";

const NS = R.NS;
const TAG = "[FU Hunter]";
const FLAG = "hunter";
const MSG_REQ = "hunter.op.req";
const MSG_RES = "hunter.op.res";

export const readState = (actor) => {
  const raw = actor?.flags?.[NS]?.[FLAG] ?? {};
  return { stored: R.normStored(raw.stored), prey: R.normPrey(raw.prey) };
};
const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
export const skillItem = (actor, name) => itemsOf(actor).find((i) => String(i.name ?? "").trim().toLowerCase() === String(name).toLowerCase()) ?? null;
export const slOf = (actor, name) => { const it = skillItem(actor, name); return it ? Math.max(1, Math.floor(Number(it.system?.props?.level ?? 1)) || 1) : 0; };
export const isHunter = (actor) => actor?.type === "character" && (!!skillItem(actor, "Set Trap") || !!skillItem(actor, "Track") || !!skillItem(actor, "Lock-On"));
export const knownTraps = (actor) => R.TRAPS.filter((t) => !!skillItem(actor, t.name));
export const atCamp = () => {
  const s = game.scenes?.active ?? canvas?.scene ?? null;
  return String(s?.flags?.[NS]?.oniFabula?.general?.sceneMode ?? "") === "camp";
};
const props = (a) => a?.system?.props ?? {};

async function pay(actor, { ip = 0, mp = 0 }) {
  const p = props(actor);
  const curIp = Number(p.current_ip ?? 0) || 0, curMp = Number(p.current_mp ?? 0) || 0;
  if (curIp < ip || curMp < mp) return false;
  const upd = {};
  if (ip) upd["system.props.current_ip"] = curIp - ip;
  if (mp) upd["system.props.current_mp"] = curMp - mp;
  if (Object.keys(upd).length) await actor.update(upd);
  return true;
}

// tests answer the GM confirm through globalThis.__FU_HUNTER_TEST__.answer(kind, info) → id
async function askGm({ kind, title, body, choices, fallback = null, info = {} }) {
  const T = globalThis.__FU_HUNTER_TEST__;
  if (typeof T?.answer === "function") { const v = await T.answer(kind, { ...info, title, choices }); (T.log ??= []).push({ kind, title, v }); return v ?? fallback; }
  if (globalThis.__FU_HARNESS_HEADLESS__ === true) return fallback;
  const RC = game.modules?.get(NS)?.api?.RemoteChoice;
  const gm = game.users?.activeGM?.id ?? game.user.id;
  if (!RC?.requestChoice) return fallback;
  const res = await RC.requestChoice({ userId: gm, title, bodyHtml: body, choices: choices.map((c) => ({ id: c.id, label: c.label, value: c.id })), cancelLabel: "Not now", timeoutMs: 180000 }).catch(() => null);
  return res?.id ?? fallback;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** The opposed check: the Hunter's INS + WLP + SL (+2 Relentless Pursuit) against the prey's WLP + INS. → { won, how } */
async function trackCheck(actor, prey, bonus) {
  const T = globalThis.__FU_HUNTER_TEST__;
  if (typeof T?.trackRoll === "function") return T.trackRoll({ actor, prey, bonus });
  const mods = bonus ? [{ label: "Track", value: bonus }] : [];
  const preyActor = prey.actorId ? game.actors.get(prey.actorId) : null;
  const CT = globalThis.ONI?.Contest;
  if (preyActor && CT?.request) {
    const r = await CT.request({ sides: [{ actor, attrA: "INS", attrB: "WLP", modifiers: mods }, { actor: preyActor, attrA: "WLP", attrB: "INS" }],
      label: `Track: ${prey.name}`, autoRoll: "npc", allowInvokes: true, postChat: true, context: { source: "hunter-track" } }).catch(() => null);
    if (!r?.winner) return { won: false, how: "no-contest" };
    return { won: r.winner.index === 0, how: "contest", hunter: r.sides?.[0]?.total, prey: r.sides?.[1]?.total };
  }
  // a prey the GM named (no Bestiary page): the Hunter rolls, the GM rolls the prey at the table and says how it went
  const CR = globalThis.ONI?.CheckRequester;
  let total = null;
  if (CR?.request) {
    const res = await CR.request([actor.uuid], { attrA: "INS", attrB: "WLP", dl: 0, hiddenDl: true, label: `Track: ${prey.name}`, mode: "interactive",
      allowInvokes: true, postChat: true, modifiers: mods, context: { checkContext: "opposed" } }).catch(() => null);
    total = Number(res?.[0]?.total);
  }
  const pick = await askGm({ kind: "track-result", title: `Track: ${prey.name}`, fallback: "lost",
    body: `<p>${esc(actor.name)} rolled <b>${Number.isFinite(total) ? total : "?"}</b> (INS + WLP + ${bonus}). Roll ${esc(prey.name)}'s WLP + INS: who wins?</p>`,
    choices: [{ id: "won", label: "The trail holds" }, { id: "lost", label: "The trail goes cold" }], info: { total } });
  return { won: pick === "won", how: "gm", hunter: total };
}

const OPS = {
  async prepare(actor, st, { key, size }, { user }) {
    const trap = R.trapByKey(key);
    if (!trap || !skillItem(actor, trap.name)) return { error: "unknown-trap" };
    if (!skillItem(actor, "Master Trapper")) return { error: "no-skill" };
    if (!atCamp() && !user?.isGM) return { error: "not-camp" };
    const cost = R.trapCost(trap.tier, size, { masterTrapper: true });
    if (!(await pay(actor, cost))) return { error: "short" };
    st.stored = { key: trap.key, size: Math.max(1, Math.min(3, Math.floor(Number(size) || 1))), at: Date.now() };
    return { state: st, result: { stored: st.stored, paid: cost } };
  },
  discard(actor, st) {
    if (!st.stored) return { state: null, result: { skipped: true } };
    st.stored = null;
    return { state: st, result: {} };
  },
  spend(actor, st) {
    if (!st.stored) return { error: "nothing-stored" };
    const was = st.stored;
    st.stored = null;
    return { state: st, result: { spent: was } };
  },
  async track(actor, st, { prey }, { user }) {
    const p = R.normPrey({ ...(prey ?? {}), sl: slOf(actor, "Track"), at: Date.now() });
    if (!p) return { error: "no-prey" };
    if (!skillItem(actor, "Track")) return { error: "no-skill" };
    if ((Number(props(actor).current_mp ?? 0) || 0) < 10) return { error: "short" };
    // the GM says whether the leads can be followed through hunter-related means (book); the GM's own click is the yes
    if (!user?.isGM) {
      const ok = await askGm({ kind: "track-leads", title: "Track", fallback: "no", info: { prey: p.name },
        body: `<p><b>${esc(actor.name)}</b> wants to track <b>${esc(p.name)}</b>. Can its trail be followed with a hunter's means here?</p>`,
        choices: [{ id: "yes", label: "Yes, roll" }, { id: "no", label: "No trail here" }] });
      if (ok !== "yes") return { error: "denied" };
    }
    if (!(await pay(actor, { mp: 10 }))) return { error: "short" };
    const bonus = R.trackBonus(p.sl, !!skillItem(actor, "Relentless Pursuit"));
    const res = await trackCheck(actor, p, bonus);
    if (!res?.won) return { state: null, result: { won: false, how: res?.how ?? "" } };
    st.prey = p;
    return { state: st, result: { won: true, prey: p, how: res.how } };
  },
  untrack(actor, st) {
    if (!st.prey) return { state: null, result: { skipped: true } };
    st.prey = null;
    return { state: st, result: {} };
  },
};

const chains = new Map();
async function handle(payload) {
  const { op, actorUuid, args = {}, requesterUserId } = payload ?? {};
  const fn = OPS[op];
  if (!fn) return { ok: false, reason: "unknown-op" };
  const actor = await fromUuid(actorUuid);
  if (!actor) return { ok: false, reason: "no-actor" };
  const user = requesterUserId ? game.users.get(requesterUserId) : game.user;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) return { ok: false, reason: "not-owner" };
  const run = async () => {
    const out = await fn(actor, readState(actor), args, { user });
    if (out?.error) return { ok: false, reason: out.error };
    // + two plain numbers the battle formulas read (FLAG_HUNTER_STORED_SIZE: Throw Trap's availability and pick count;
    // FLAG_HUNTER_TRACKING: Relentless Pursuit's offer)
    if (out?.state) await actor.update({ [`flags.${NS}.${FLAG}`]: { stored: out.state.stored ?? null, prey: out.state.prey ?? null },
      [`flags.${NS}.hunter_stored_size`]: out.state.stored?.size ?? 0, [`flags.${NS}.hunter_tracking`]: out.state.prey ? 1 : 0 }, { fuHunter: op });
    return { ok: true, ...(out?.result ?? {}) };
  };
  const prev = chains.get(actor.id) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(actor.id, next.catch(() => {}));
  try { return await next; }
  catch (e) { console.error(TAG, op, e); return { ok: false, reason: "error" }; }
}

/** Run a state op as the acting GM (directly on the GM, over the socket for a player). */
export function op(actor, name, args = {}) {
  const actorUuid = typeof actor === "string" ? actor : actor?.uuid;
  return request(MSG_REQ, { op: name, actorUuid, args }, { timeoutMs: name === "track" ? 600000 : 15000 });
}
registerHandler(MSG_REQ, MSG_RES, handle);
Hooks.once("ready", () => installNet());

export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${NS}.${FLAG}`);
