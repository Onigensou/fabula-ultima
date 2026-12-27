// ============================================================================
// Title Screen — New Game party lobby: the screen (every client)
//
// Draws what the host broadcasts (title-lobby.js): four seat cards (portrait +
// map sprite, name, level, classes, identity, who brings it, Ready), the
// character picker, the ready dots, and the buttons. Same parchment look as the
// Load Game ready check (title-load-ui.js); cards pop in with a jelly bounce.
//
// Opens on every connected client when anyone presses New Game; a player who
// presses Leave hides it on their screen (New Game again brings it back).
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][LobbyUI]";
  const ID  = "ts-lobby-overlay";
  const CC_ROOT = "oni-cc";
  const R = () => TS.LobbyRules;

  const BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound";
  const SFX = {
    open:   `${BASE}/check_start.wav`,
    nav:    `${BASE}/BattleCursor_4.wav`,
    pick:   `${BASE}/file_selector_screen.wav`,
    cancel: `${BASE}/bond_cleared.wav`,
    ready:  `${BASE}/emotion_up.wav`,
    deny:   `${BASE}/Soundboard/Buzzer2.ogg`,
  };
  function sfx(k) { try { AudioHelper?.play({ src: SFX[k], volume: 0.45, loop: false }); } catch { /* */ } }

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? false;

  const DENY_TEXT = {
    seated: "That character already has a seat.",
    seatTaken: "That seat belongs to another player.",
    notOwner: "You can only bring characters you own.",
    noOwner: "That character has no player.",
    notSeated: "Take a seat first.",
    notYours: "That seat belongs to another player.",
    notGM: "Only the GM can do that.",
    empty: "Seat at least one character first.",
    closed: "The lobby is closed.",
    noOpening: "This game has no opening to start.",
    noneSeatable: "None of last time's party can be seated by you now.",
    starting: "The game is starting.",
  };

  const CSS = `
  #${ID} { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
    background: rgba(18, 8, 1, 0.72); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
    font-family: 'Lucida Console', 'Courier New', monospace; user-select: none; animation: tsl-fade .25s ease-out both; }
  #${ID}.is-hidden { display: none; }
  #${ID} .tsl-panel { position: relative; width: min(1180px, 94vw); max-height: 94vh; overflow: auto;
    background: linear-gradient(168deg, #f8f0d4 0%, #f0e3b8 45%, #e8d8a4 100%); border: 2px solid #c9a44a; border-radius: 4px;
    box-shadow: 0 0 0 3px #7a4e20, 0 0 0 6px #b8865a, 0 0 0 8px #5c3210, 0 0 80px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,245,200,.7);
    padding: 30px 34px 26px; display: flex; flex-direction: column; align-items: center; gap: 14px;
    animation: tsl-panel-in .42s cubic-bezier(.34,1.56,.64,1) both; }
  #${ID} .tsl-panel.is-shake { animation: tsl-shake .38s ease both; }
  #${ID} .tsl-title { font-size: 22px; letter-spacing: 8px; color: #3a1e06; }
  #${ID} .tsl-consent { font-size: 11px; letter-spacing: 2px; color: #7a5428; text-transform: uppercase; text-align: center; }
  #${ID} .tsl-seats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; width: 100%; }
  #${ID} .tsl-seat { position: relative; min-height: 318px; border-radius: 10px; padding: 10px 10px 12px;
    background: linear-gradient(180deg, rgba(255,250,232,.9), rgba(236,220,176,.9)); border: 2px solid #c4a260;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.7), 0 3px 0 #a88848; display: flex; flex-direction: column; gap: 6px;
    transition: transform .15s, box-shadow .15s, border-color .15s; }
  #${ID} .tsl-seat.is-mine { border-color: #8a6010; }
  #${ID} .tsl-seat.is-ready { border-color: #4f8a2a; box-shadow: inset 0 1px 0 rgba(255,255,255,.7), 0 3px 0 #3d6e1e, 0 0 18px rgba(110,170,60,.45); }
  #${ID} .tsl-seat.is-pop { animation: tsl-jelly .62s cubic-bezier(.34,1.56,.64,1) both; }
  #${ID} .tsl-seat.is-drop { transform: translateY(-4px) scale(1.02); border-color: #c98a1a; }
  #${ID} .tsl-seat.is-picking { border-color: #c98a1a; box-shadow: 0 0 0 3px rgba(201,138,26,.35), 0 3px 0 #a88848; }
  #${ID} img, #${ID} video { border: 0; max-width: none; }
  #${ID} button { width: auto; flex: 0 0 auto; margin: 0; }
  #${ID} .tsl-head { display: flex; align-items: center; gap: 4px; font-size: 10px; letter-spacing: 2px; color: #7a5428; }
  #${ID} .tsl-head b { color: #3a1e06; font-size: 13px; }
  #${ID} .tsl-head .tsl-lead { white-space: nowrap; }
  #${ID} .tsl-head .tsl-sp { flex: 1; }
  #${ID} .tsl-mini { border: 1px solid #b79c72; background: #f7edd5; color: #5c3a14; border-radius: 6px; font: inherit; font-size: 11px;
    padding: 1px 6px; cursor: pointer; line-height: 16px; }
  #${ID} .tsl-mini:hover:not(:disabled) { background: #f0d99a; transform: scale(1.08); }
  #${ID} .tsl-mini:disabled { opacity: .3; cursor: default; }
  #${ID} .tsl-port { position: relative; height: 170px; border-radius: 8px; overflow: hidden; background: #2a1a0a;
    box-shadow: inset 0 0 0 1px rgba(0,0,0,.4); }
  #${ID} .tsl-port > img.tsl-face { width: 100%; height: 100%; object-fit: cover; object-position: top; }
  #${ID} .tsl-sprite { position: absolute; right: 4px; bottom: 2px; width: 64px; height: 76px; object-fit: contain; object-position: bottom;
    image-rendering: pixelated; filter: drop-shadow(0 2px 2px rgba(0,0,0,.6)); }
  #${ID} .tsl-name { font-size: 15px; color: #3a1e06; letter-spacing: 1px; font-weight: bold; }
  #${ID} .tsl-meta { font-size: 11px; color: #5c3a14; letter-spacing: 1px; }
  #${ID} .tsl-ident { font-size: 10px; color: #8a6438; font-style: italic; min-height: 12px; }
  #${ID} .tsl-who { margin-top: auto; display: flex; align-items: center; gap: 6px; font-size: 10px; letter-spacing: 2px; color: #7a5428; text-transform: uppercase; }
  #${ID} .tsl-badge { margin-left: auto; font-size: 10px; letter-spacing: 2px; color: #fff; background: linear-gradient(180deg,#6cb154,#3f7a30);
    border-radius: 9px; padding: 1px 8px; animation: tsl-stamp .5s cubic-bezier(.34,1.56,.64,1) both; }
  #${ID} .tsl-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
    border: 2px dashed #c4a260; border-radius: 8px; color: #9b7040; font-size: 11px; letter-spacing: 2px; cursor: pointer; text-transform: uppercase; }
  #${ID} .tsl-empty:hover { background: rgba(240,217,154,.35); color: #5c3a14; }
  #${ID} .tsl-empty .tsl-plus { font-size: 40px; line-height: 40px; animation: tsl-breathe 2.2s ease-in-out infinite; }
  #${ID} .tsl-empty.is-locked { cursor: default; opacity: .55; }
  #${ID} .tsl-picker { width: 100%; border: 2px solid #c4a260; border-radius: 10px; background: rgba(255,250,232,.85); padding: 10px 12px;
    animation: tsl-panel-in .3s cubic-bezier(.34,1.56,.64,1) both; }
  #${ID} .tsl-picker-head { display: flex; align-items: center; font-size: 11px; letter-spacing: 3px; color: #3a1e06; margin-bottom: 8px; text-transform: uppercase; }
  #${ID} .tsl-picker-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; max-height: 230px; overflow: auto; }
  #${ID} .tsl-pick { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 8px; border: 1px solid #cbb890;
    background: #f7f0df; cursor: pointer; text-align: left; font: inherit; color: #3a1e06; }
  #${ID} .tsl-pick:hover:not(:disabled) { background: #f0d99a; transform: translateY(-1px) scale(1.02); }
  #${ID} .tsl-pick:disabled { opacity: .45; cursor: default; }
  #${ID} .tsl-pick img { width: 38px; height: 38px; border-radius: 6px; object-fit: cover; object-position: top; }
  #${ID} .tsl-pick .tsl-pn { font-size: 12px; font-weight: bold; }
  #${ID} .tsl-pick .tsl-pm { font-size: 10px; color: #7a5428; }
  #${ID} .tsl-pick.is-new { border-style: dashed; justify-content: center; color: #5c3a14; letter-spacing: 2px; font-size: 11px; text-transform: uppercase; }
  #${ID} .tsl-status { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  #${ID} .tsl-dots { display: flex; gap: 14px; align-items: flex-end; min-height: 26px; }
  #${ID} .tsl-dot-g { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  #${ID} .tsl-dot { width: 14px; height: 14px; border-radius: 50%; border: 1px solid #c4a260; background: linear-gradient(155deg,#fdf6e0,#e8d8a4); transition: all .25s; }
  #${ID} .tsl-dot.ready { background: linear-gradient(155deg,#c9a22a,#a07818); border-color: #8a6010; box-shadow: 0 0 8px rgba(201,162,42,.5); }
  #${ID} .tsl-dot-l { font-size: 8px; letter-spacing: 2px; color: #9b7040; text-transform: uppercase; }
  #${ID} .tsl-msg { font-size: 10px; letter-spacing: 3px; color: #9b7040; text-transform: uppercase; animation: tsl-breathe 2.4s ease-in-out infinite; }
  #${ID} .tsl-actions, #${ID} .tsl-gm { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; align-items: center; }
  #${ID} .tsl-btn { min-width: 170px; padding: 9px 18px; font: inherit; font-size: 12px; letter-spacing: 4px; text-transform: uppercase;
    color: #3a1e06; background: linear-gradient(180deg,#f7edd5,#e6d6b0); border: 1px solid #8a6c45; border-radius: 6px; cursor: pointer;
    box-shadow: 0 2px 0 #8a6c45; transition: transform .12s; }
  #${ID} .tsl-btn:hover:not(:disabled) { transform: translateY(-1px) scale(1.04); background: linear-gradient(180deg,#f0d99a,#e0c179); }
  #${ID} .tsl-btn:active:not(:disabled) { transform: translateY(1px) scale(.97); }
  #${ID} .tsl-btn:disabled { opacity: .4; cursor: default; }
  #${ID} .tsl-btn.is-ready { color: #fff; background: linear-gradient(180deg,#6cb154,#3f7a30); border-color: #2f6b2f; box-shadow: 0 2px 0 #2f6b2f; }
  #${ID} .tsl-gm { padding-top: 8px; border-top: 1px dashed #c4a260; width: 100%; }
  #${ID} .tsl-gm-l { font-size: 9px; letter-spacing: 3px; color: #8a3d0a; }
  #${ID} .tsl-force { border: 1px dashed #a35a1a; color: #8a3d0a; background: repeating-linear-gradient(45deg, rgba(163,90,26,.06), rgba(163,90,26,.06) 6px, transparent 6px, transparent 12px);
    font-size: 10px; letter-spacing: 3px; box-shadow: none; }
  #${ID} .tsl-chip { border: 1px solid #b79c72; background: #f7edd5; color: #5c3a14; border-radius: 9px; font: inherit; font-size: 10px; padding: 2px 9px; cursor: pointer; }
  #${ID} .tsl-chip.is-on { background: #8a6010; color: #fff; border-color: #5c3210; }
  @keyframes tsl-fade { from { opacity: 0 } to { opacity: 1 } }
  @keyframes tsl-panel-in { 0% { opacity: 0; transform: scale(.9) translateY(14px) } 100% { opacity: 1; transform: none } }
  @keyframes tsl-jelly { 0% { transform: scale(.82) } 38% { transform: scale(1.07,.93) } 62% { transform: scale(.96,1.05) } 82% { transform: scale(1.02,.98) } 100% { transform: scale(1) } }
  @keyframes tsl-stamp { 0% { transform: scale(2.2); opacity: 0 } 60% { transform: scale(.9); opacity: 1 } 100% { transform: scale(1) } }
  @keyframes tsl-breathe { 0%,100% { opacity: .55 } 50% { opacity: 1 } }
  @keyframes tsl-shake { 0%,100% { transform: none } 20% { transform: translateX(-8px) } 40% { transform: translateX(7px) } 60% { transform: translateX(-5px) } 80% { transform: translateX(3px) } }
  `;

  function injectCSS() {
    if (document.getElementById("ts-lobby-css")) return;
    const s = document.createElement("style");
    s.id = "ts-lobby-css";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function userCtx() {
    const users = {};
    for (const u of game.users) users[u.id] = { isGM: !!u.isGM, active: !!u.active, name: u.name };
    return { users, actors: {} };
  }

  const isVideo = (src) => /\.(webm|mp4|m4v)(\?|$)/i.test(String(src ?? ""));
  const media = (src, cls) => isVideo(src)
    ? `<video class="${cls}" src="${esc(src)}" autoplay loop muted playsinline></video>`
    : `<img class="${cls}" src="${esc(src)}" alt="">`;
  const classLine = (card) => {
    const cl = (card?.classes ?? []).map((c) => c.level ? `${c.name} ${c.level}` : c.name).join(" / ");
    return `LV ${card?.level || "?"}${cl ? ` · ${cl}` : ""}`;
  };

  class LobbyUI {
    constructor() {
      this._el = null;
      this._state = null;
      this._picking = null;      // seat index the picker is open for
      this._hidden = false;      // Create Character is up
      this._seen = [];           // actor ids last drawn per seat (jelly on change)
      this._readySeen = {};
      this._keyFn = (e) => this._onKey(e);
      this._wantOpen = false;
    }

    get isOpen() { return !!this._el; }

    showPending() { this._wantOpen = true; }

    // ── State from the host ─────────────────────────────────────────────────
    onState(p) {
      const prev = this._state;
      this._state = p;
      const me = game.user.id;
      const show = p?.open && p.phase === "open" && (p.viewers ?? []).includes(me);
      if (p?.phase === "starting") { if (this._el) sfx("ready"); this.close({ why: "starting" }); return; }
      if (!show) {
        if (this._el && prev?.open && !p?.open) ui.notifications?.info("The New Game lobby closed. Nothing changed.");
        this.close({ why: "state" });
        return;
      }
      if (!this._el) this._mount();
      this._render();
      this._wantOpen = false;
    }

    onDeny({ reason, skipped, detail } = {}) {
      sfx("deny");
      let text = DENY_TEXT[reason] ?? `Not possible (${reason}).`;
      if (reason === "skipped") text = `Not seated: ${(skipped ?? []).join(", ")} (another player's seat or character).`;
      if (reason === "notStarted") text = `New Game could not start (${detail ?? "error"}). The lobby is still open.`;
      ui.notifications?.warn(text);
      const panel = this._el?.querySelector(".tsl-panel");
      if (panel) { panel.classList.remove("is-shake"); void panel.offsetWidth; panel.classList.add("is-shake"); }
    }

    // ── Mount / close ───────────────────────────────────────────────────────
    _mount() {
      injectCSS();
      this._el = document.createElement("div");
      this._el.id = ID;
      document.body.appendChild(this._el);
      document.addEventListener("keydown", this._keyFn, { capture: true });
      this._seen = [];
      this._readySeen = {};
      this._picking = null;
      sfx("open");
    }

    close({ why = "" } = {}) {
      if (why === "gmLeft" && this._el) ui.notifications?.warn("The GM left: the New Game lobby closed. Nothing changed.");
      if (!this._el) return;
      this._el.remove();
      this._el = null;
      this._picking = null;
      this._hidden = false;
      document.removeEventListener("keydown", this._keyFn, { capture: true });
    }

    _onKey(e) {
      if (!this._el || this._hidden) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation(); e.preventDefault();
        if (this._picking !== null) { this._picking = null; sfx("cancel"); this._render(); }
      }
    }

    // ── What this user may pick ─────────────────────────────────────────────
    _pickable() {
      const me = game.user;
      const ctx = TS.Lobby.buildCtx();
      const out = [];
      for (const [id, a] of Object.entries(ctx.actors)) {
        if (!me.isGM && !a.owners.includes(me.id)) continue;
        const actor = game.actors.get(id);
        const p = actor?.system?.props ?? {};
        out.push({ id, name: a.name, img: actor?.img, level: Number(p.level) || 0,
          owner: me.isGM ? (game.users.get(a.owners[0])?.name ?? "") : "",
          folder: actor?.folder?.name ?? "" });
      }
      return out.sort((x, y) => (x.folder || "").localeCompare(y.folder || "") || x.name.localeCompare(y.name));
    }

    // ── Render ──────────────────────────────────────────────────────────────
    _render() {
      if (!this._el) return;
      const s = this._state;
      const me = game.user;
      const ctx = userCtx();
      const seated = R().seatedUsers(s).includes(me.id);
      const iAmReady = !!s.ready?.[me.id];
      const check = R().startCheck(s, ctx);
      const voters = R().voters(s, ctx);
      const filled = s.seats.filter(Boolean).length;

      const seatsHtml = s.seats.map((seat, i) => this._seatHtml(seat, i, s, ctx)).join("");

      let picker = "";
      if (this._picking !== null) {
        const list = this._pickable();
        const rows = list.map((c) => {
          const at = s.seats.findIndex((x) => x?.actorId === c.id);
          const taken = at >= 0 && at !== this._picking;
          const tag = taken ? `IN SEAT ${at + 1}` : (c.owner ? c.owner : (c.folder || ""));
          return `<button class="tsl-pick" data-pick="${c.id}" ${taken ? "disabled" : ""}>
            <img src="${esc(c.img || "icons/svg/mystery-man.svg")}" alt="">
            <span><div class="tsl-pn">${esc(c.name)}</div><div class="tsl-pm">LV ${c.level || "?"}${tag ? ` · ${esc(tag)}` : ""}</div></span></button>`;
        }).join("");
        const create = me.isGM ? "" : `<button class="tsl-pick is-new" data-act="create">+ Create a new character</button>`;
        picker = `<div class="tsl-picker">
          <div class="tsl-picker-head">Seat ${this._picking + 1}${this._picking === 0 ? " · leader" : ""} — ${me.isGM ? "fill with a player's character" : "who are you bringing?"}
            <span style="flex:1"></span><button class="tsl-mini" data-act="pick-cancel">✕ CLOSE</button></div>
          <div class="tsl-picker-list">${rows || `<div class="tsl-pm">You own no characters yet.</div>`}${create}</div></div>`;
      }

      const dots = voters.map((u) => `<div class="tsl-dot-g"><div class="tsl-dot${s.ready?.[u] ? " ready" : ""}"></div><div class="tsl-dot-l">${esc(game.users.get(u)?.name ?? "?")}</div></div>`).join("");
      let msg;
      if (check.ok) msg = "Everyone is ready!";
      else if (check.reason === "empty") msg = "Choose who you're bringing";
      else if (check.reason === "size") msg = `The GM asks for ${s.lock} characters (${filled} seated)`;
      else if (check.reason === "noVoters") msg = "Waiting for a player to take a seat";
      else if (check.reason === "waiting") msg = `Waiting for ${check.waiting.map((u) => game.users.get(u)?.name ?? "?").join(", ")}…`;
      else msg = "";

      const last = TS.Lobby.lastParty().filter(Boolean);
      const lastBtn = last.length ? `<button class="tsl-btn" data-act="last">↺ Same party as last time</button>` : "";
      const readyBtn = me.isGM ? "" : `<button class="tsl-btn${iAmReady ? " is-ready" : ""}" data-act="ready" ${seated ? "" : "disabled"}>${iAmReady ? "✔ Ready" : seated ? "Ready" : "Take a seat"}</button>`;
      const leaveBtn = me.isGM ? "" : `<button class="tsl-btn" data-act="leave">◄ Leave</button>`;

      let gm = "";
      if (me.isGM) {
        const chips = [0, 1, 2, 3, 4].map((n) => `<button class="tsl-chip${(s.lock || 0) === n ? " is-on" : ""}" data-lock="${n}">${n ? n : "ANY"}</button>`).join("");
        const force = isPrimaryGM() ? `<button class="tsl-btn tsl-force" data-act="force" ${filled ? "" : "disabled"}>⚡ Start anyway — GM</button>` : "";
        gm = `<div class="tsl-gm"><span class="tsl-gm-l">GM</span>${force}
          <span class="tsl-gm-l">PARTY SIZE</span>${chips}
          <button class="tsl-btn" data-act="leave" title="Hide it on this screen; New Game brings it back">◄ Hide</button>
          <button class="tsl-btn" data-act="close">✕ Close lobby</button></div>`;
      }

      this._el.innerHTML = `<div class="tsl-panel">
        <div class="tsl-title">✦  NEW GAME  ✦</div>
        <div class="tsl-consent">Story progress in this world starts over. Save slots are kept.<br>Ready = you agree to start.</div>
        <div class="tsl-seats">${seatsHtml}</div>
        ${picker}
        <div class="tsl-status"><div class="tsl-dots">${dots}</div><div class="tsl-msg">${esc(msg)}</div></div>
        <div class="tsl-actions">${readyBtn}${lastBtn}${leaveBtn}</div>
        ${gm}
      </div>`;
      this._el.classList.toggle("is-hidden", this._hidden);
      this._seen = s.seats.map((x) => x?.actorId ?? null);
      this._readySeen = { ...(s.ready ?? {}) };
      this._bind();
    }

    _seatHtml(seat, i, s, ctx) {
      const me = game.user;
      const label = `<b>${i + 1}</b>${i === 0 ? `<span class="tsl-lead">&nbsp;· LEADER</span>` : ""}`;
      const pop = (this._seen[i] ?? null) !== (seat?.actorId ?? null) ? " is-pop" : "";
      const picking = this._picking === i ? " is-picking" : "";
      if (!seat) {
        return `<div class="tsl-seat${picking}${pop}" data-seat="${i}">
          <div class="tsl-head">${label}</div>
          <div class="tsl-empty" data-act="open-pick" data-seat="${i}"><div class="tsl-plus">+</div>Choose a character</div></div>`;
      }
      const card = s.cards?.[seat.actorId] ?? TS.LobbyCard?.(seat.actorId) ?? { name: "?", img: "icons/svg/mystery-man.svg" };
      const mine = seat.userId === me.id;
      const ready = !!s.ready?.[seat.userId];
      const mayEdit = me.isGM || mine;
      const canMove = (to) => to >= 0 && to < R().SEATS && R().mayMove(s, ctx, me.id, i, to).ok;
      const owner = game.users.get(seat.userId);
      const away = owner && !owner.active ? " (away)" : "";
      const badge = ready ? `<span class="tsl-badge">READY</span>` : "";
      return `<div class="tsl-seat${mine ? " is-mine" : ""}${ready ? " is-ready" : ""}${picking}${pop}" data-seat="${i}" draggable="${[0, 1, 2, 3].some((t) => t !== i && canMove(t)) ? "true" : "false"}">
        <div class="tsl-head">${label}<span class="tsl-sp"></span>
          <button class="tsl-mini" data-move="${i}:${i - 1}" ${canMove(i - 1) ? "" : "disabled"} title="Move left">◄</button>
          <button class="tsl-mini" data-move="${i}:${i + 1}" ${canMove(i + 1) ? "" : "disabled"} title="Move right">►</button>
          ${mayEdit ? `<button class="tsl-mini" data-act="open-pick" data-seat="${i}" title="Change">⇄</button><button class="tsl-mini" data-clear="${i}" title="Clear seat">✕</button>` : ""}</div>
        <div class="tsl-port">${media(card.img, "tsl-face")}${card.sprite && card.sprite !== card.img ? media(card.sprite, "tsl-sprite") : ""}</div>
        <div class="tsl-name">${esc(card.name)}</div>
        <div class="tsl-meta">${esc(classLine(card))}</div>
        <div class="tsl-ident">${esc(card.identity ?? "")}</div>
        <div class="tsl-who">♦ ${esc(owner?.name ?? "—")}${esc(away)}${badge}</div></div>`;
    }

    _bind() {
      const el = this._el;
      const req = (a) => TS.Lobby.request(a);
      el.querySelectorAll("[data-act='open-pick']").forEach((b) => b.addEventListener("click", (ev) => {
        ev.stopPropagation(); sfx("nav"); this._picking = Number(b.dataset.seat); this._render();
      }));
      el.querySelector("[data-act='pick-cancel']")?.addEventListener("click", () => { sfx("cancel"); this._picking = null; this._render(); });
      el.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => {
        const seat = this._picking; this._picking = null; sfx("pick");
        req({ type: "pick", seat, actorId: b.dataset.pick });
        this._render();
      }));
      el.querySelector("[data-act='create']")?.addEventListener("click", () => this._createCharacter());
      el.querySelectorAll("[data-clear]").forEach((b) => b.addEventListener("click", () => { sfx("cancel"); req({ type: "clear", seat: Number(b.dataset.clear) }); }));
      el.querySelectorAll("[data-move]").forEach((b) => b.addEventListener("click", () => {
        const [from, to] = b.dataset.move.split(":").map(Number); sfx("nav"); req({ type: "move", from, to });
      }));
      el.querySelector("[data-act='ready']")?.addEventListener("click", () => {
        const on = !this._state.ready?.[game.user.id];
        sfx(on ? "ready" : "cancel");
        req({ type: "ready", on });
      });
      el.querySelector("[data-act='last']")?.addEventListener("click", () => { sfx("pick"); req({ type: "party", actorIds: TS.Lobby.lastParty() }); });
      el.querySelector("[data-act='leave']")?.addEventListener("click", () => { sfx("cancel"); req({ type: "leave" }); this.close({ why: "leave" }); });
      el.querySelector("[data-act='close']")?.addEventListener("click", () => { sfx("cancel"); req({ type: "close" }); });
      el.querySelector("[data-act='force']")?.addEventListener("click", () => { sfx("pick"); req({ type: "force" }); });
      el.querySelectorAll("[data-lock]").forEach((b) => b.addEventListener("click", () => { sfx("nav"); req({ type: "lock", n: Number(b.dataset.lock) }); }));
      // drag a seat onto another to swap them (seat 1 = leader)
      el.querySelectorAll(".tsl-seat").forEach((card) => {
        card.addEventListener("dragstart", (ev) => { ev.dataTransfer?.setData("text/plain", card.dataset.seat); });
        card.addEventListener("dragover", (ev) => { ev.preventDefault(); card.classList.add("is-drop"); });
        card.addEventListener("dragleave", () => card.classList.remove("is-drop"));
        card.addEventListener("drop", (ev) => {
          ev.preventDefault(); card.classList.remove("is-drop");
          const from = Number(ev.dataTransfer?.getData("text/plain")); const to = Number(card.dataset.seat);
          if (Number.isInteger(from) && from !== to) { sfx("nav"); req({ type: "move", from, to }); }
        });
      });
    }

    // ── Create Character, then back to the lobby ─────────────────────────────
    _createCharacter() {
      const cc = globalThis.FUCompanion?.api?.characterCreation;
      if (!cc) { ui.notifications?.error("Character creation is unavailable."); return; }
      const gate = cc.openable?.() ?? { ok: true };
      if (!gate.ok) { ui.notifications?.error(`Cannot create a character: ${gate.message ?? gate.reason}`); return; }
      const before = new Set(game.actors.map((a) => a.id));
      this._hidden = true;
      this._picking = null;
      this._el?.classList.add("is-hidden");
      sfx("pick");
      cc.open();
      const t0 = performance.now();
      const poll = setInterval(() => {
        if (document.getElementById(CC_ROOT) && performance.now() - t0 < 4 * 3600e3) return;
        clearInterval(poll);
        // the builder opens the new sheet after it closes: put it away, the lobby is where the player is
        setTimeout(() => {
          for (const a of game.actors) if (!before.has(a.id)) { try { a.sheet?.close?.(); } catch { /* */ } }
          this._hidden = false;
          if (this._el) { this._el.classList.remove("is-hidden"); this._render(); }
        }, 1200);
      }, 400);
      TS.LobbyUI._ccPoll = poll;
    }
  }

  TS.LobbyUI = new LobbyUI();
  console.debug(TAG, "Lobby UI loaded.");
})();
