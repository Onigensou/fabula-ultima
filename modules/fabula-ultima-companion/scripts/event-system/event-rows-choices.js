/**
 * [ONI] Event System — Show Choices
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-choices.js
 *
 * What this does:
 * - Registers the "Show Choices" event action: a menu of 2 to 4 answers,
 *   each with its own list of events, and (this being a tabletop game) one
 *   more answer that means "we would rather roleplay this out".
 *
 * How it fits together:
 * - The GM running the event is the authority, as for dialogue. Everyone on
 *   the scene sees the menu and the highlight; the main controller and the
 *   GM move it and choose. A move or a pick on another client is sent to
 *   that GM, who tells every client.
 * - The roleplay answer does not pick a branch. The menu gives way to a
 *   "roleplaying" marker, the party stays where it is, and the GM resolves
 *   it from the status chip: as any of the written answers, with no branch,
 *   or by ending the event.
 * - The GM can also take any answer directly at any time, for a table that
 *   talked it out before anyone pressed a button.
 * - While the menu or the roleplay is open the event's safety timers are
 *   held (event-flow.js): the table may take as long as it likes.
 * - The GM gets no menu over the map and no keys taken: their side is the
 *   panel in the status chip. A GM viewing as a player sees the menu too.
 * - Party votes (a utility, never a rule): the other party members' players
 *   press an answer to show where they lean. Their portrait name tags sit on
 *   that answer's top-right corner on every screen, and the GM chip counts
 *   them. Nobody waits on them: the chooser picks whenever they like.
 *   Spectators and players outside the party only look on.
 * - Pass the choice: the one choosing (or the GM) can hand this one menu to
 *   another party member. Movement control is not touched; the pass ends
 *   with the menu or a roleplay, and goes back to the controller if the
 *   member it went to drops out.
 * - Every menu built on ask() gets both: Show Choices, Confirm (the
 *   teleporter's Yes / No box) and Run Check's "who attempts it?".
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 * - event-input.js, event-gmChip.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsChoices]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsChoices?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Client = window.oni.EventSystem.Client;
  if (!Logic || !EventRegistry || !Client) {
    console.error(INSTALL_TAG, "Missing Logic, EventRegistry or Client. Check load order.");
    return;
  }

  const KIND_OPEN = "choice.open";
  const KIND_HIGHLIGHT = "choice.highlight";
  const KIND_ROLEPLAY = "choice.roleplay";
  const KIND_CLOSE = "choice.close";
  const KIND_VOTES = "choice.votes";
  const KIND_CHOOSER = "choice.chooser";
  const REQUEST = "choice";

  const STYLE_ID = "oni-event-choice-style";
  const MENU_ID = "oni-event-choice";
  const BADGE_ID = "oni-event-choice-passed";
  const TAGS_CROWDED_AT = 3; // this many votes on one answer: portraits only, name on hover

  const MIN_OPTIONS = 2;
  // RPG Maker allows six; the King's question menu (Eisendrache prologue) needs them.
  const MAX_OPTIONS = 6;
  const DEFAULT_ROLEPLAY_LABEL = "Something else…";
  const MENU_OUT_MS = 280; // keep in step with #oni-event-choice.is-leaving

  // A menu takes no answer for this long after it opens. The press that
  // closed the line before it, or a player hammering Confirm through the
  // text, would otherwise pick the first answer before anyone has read it
  // (seen live, 2026-10-13). Moving the highlight is allowed at once.
  const settings = { pickGuardMs: 500 };

  const flow = () => window.oni.EventSystem.Flow;
  const chip = () => window.oni.EventSystem.GmChip;
  const gameState = () => window.oni.EventSystem.GameState;

  // GM, the menus this client is waiting on: sourceId -> { menu, row, highlight, roleplaying, resolve }
  const pending = new Map();
  // Every client, the menu on screen: sourceId -> { el, menu, highlight, stopInput, role, cursor, ... }
  const shown = new Map();
  // Every client, the table around each open menu (see tableData): sourceId -> table
  const tables = new Map();

  function withVariables(text) {
    const state = gameState();
    if (!state?.getVariable) return String(text ?? "");
    return Logic.substituteVars(text, (name) => (state.getVariableText ?? state.getVariable)(name));
  }

  // ------------------------------------------------------------
  // CSS — the Save / Load skin, as on the teleporter prompt
  // ------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
#${MENU_ID} {
  position: fixed;
  left: 50%;
  top: 44%;
  z-index: 9995;
  box-sizing: border-box;
  min-width: 380px;
  max-width: min(720px, 90vw);
  padding: 26px 34px 28px;
  border: 2px solid #c9a44a;
  border-radius: 14px;
  background: linear-gradient(168deg, #f8f0d4 0%, #ede0b0 100%);
  box-shadow: 0 0 0 2px #7a4e20, 0 0 0 4px #b8865a, 0 0 28px rgba(0,0,0,0.40), inset 0 1px 0 rgba(255,245,200,0.70);
  font-family: "Signika","Noto Sans","Segoe UI",sans-serif;
  color: #3a1e06;
  user-select: none;
  pointer-events: auto;
  opacity: 0;
  transform: translate(calc(-50% - 32px), -50%);   /* enters from the left */
  transition: opacity 360ms cubic-bezier(.25,.46,.45,.94),
              transform 360ms cubic-bezier(.25,.46,.45,.94);
}
#${MENU_ID}::before {
  content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: 12px;
  background: repeating-linear-gradient(0deg, transparent, transparent 23px, rgba(140,90,30,0.04) 23px, rgba(140,90,30,0.04) 24px);
}
#${MENU_ID}.is-visible {
  opacity: 1;
  transform: translate(-50%, -50%);
}
#${MENU_ID}.is-leaving {
  opacity: 0;
  transform: translate(calc(-50% + 32px), -50%);   /* leaves to the right */
  transition: opacity 280ms cubic-bezier(.55,.085,.68,.53),
              transform 280ms cubic-bezier(.55,.085,.68,.53);
  pointer-events: none;
}
/* Menu window (Theatre stage): a small window at the right, beside the
   speaker standing on stage. Enters from the right, leaves to the right. */
#${MENU_ID}.is-side {
  left: auto;
  right: 5vw;
  top: 36%;
  min-width: 240px;
  max-width: min(340px, 40vw);
  padding: 14px 16px 16px;
  transform: translate(32px, -50%);
}
#${MENU_ID}.is-side.is-visible { transform: translate(0, -50%); }
#${MENU_ID}.is-side.is-leaving { transform: translate(32px, -50%); }
#${MENU_ID}.is-side .oni-choice-msg { font-size: 16px; margin-bottom: 10px; }
#${MENU_ID}.is-side .oni-choice-list { gap: 6px; }
#${MENU_ID}.is-side .oni-choice-btn { min-height: 36px; padding: 6px 16px; text-align: left; }
#${MENU_ID} .oni-choice-msg {
  position: relative;
  margin: 0 0 18px;
  padding: 0;
  text-align: center;
  font-size: 20px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: .3px;
}
#${MENU_ID} .oni-choice-msg:empty { display: none; }
#${MENU_ID} .oni-choice-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${MENU_ID} .oni-choice-btn {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  min-height: 40px;
  margin: 0;
  padding: 8px 26px;
  border: 1px solid #9b7040;
  border-radius: 8px;
  background: linear-gradient(180deg, #7a5230 0%, #5c3818 100%);
  color: #f4e8c0;
  font-family: inherit;
  font-size: 16px;
  font-weight: 400;
  line-height: 1.3;
  letter-spacing: .4px;
  cursor: pointer;
  box-shadow: 0 2px 6px rgba(40,18,4,0.38), inset 0 1px 0 rgba(255,225,140,0.14);
  transition: border-color .12s, color .12s, background .12s, box-shadow .12s;
}
#${MENU_ID} .oni-choice-btn:focus { outline: none; }
#${MENU_ID} .oni-choice-btn.is-picked {
  border-color: #f4d488; color: #fff8e0;
  background: linear-gradient(180deg, #9b6840 0%, #7a4a22 100%);
  box-shadow: 0 0 0 2px #f4d488, 0 0 18px rgba(244,212,136,0.55), 0 2px 6px rgba(40,18,4,0.38), inset 0 1px 0 rgba(255,225,140,0.22);
}
/* The roleplay answer is a way out of the menu, not one more branch */
#${MENU_ID} .oni-choice-btn.is-roleplay {
  margin-top: 6px;
  font-style: italic;
  background: linear-gradient(180deg, #6a5a44 0%, #4c3e2c 100%);
}
#${MENU_ID} .oni-choice-btn.is-roleplay.is-picked {
  background: linear-gradient(180deg, #8a7658 0%, #6a5840 100%);
}
/* Not the main controller: the menu is shown, but it is not theirs to press */
#${MENU_ID}.is-readonly .oni-choice-btn {
  pointer-events: none;
  cursor: default;
}
#${MENU_ID} .oni-choice-roleplaying {
  position: relative;
  margin: 0;
  text-align: center;
  font-size: 18px;
  font-style: italic;
  line-height: 1.5;
}

/* ---- Who is choosing: the strip at the top of the menu (mockup r4) ---- */
.oni-choice-chooser {
  position: relative; display: flex; justify-content: center; align-items: center;
  gap: 8px; margin: -10px 0 14px; font-size: 14px;
}
.oni-choice-chooser:empty { display: none; }
#oni-tp-prompt .oni-choice-chooser { margin: -6px 0 10px; }
.oni-choice-who {
  display: inline-flex; align-items: center; gap: 7px; padding: 4px 12px; border-radius: 999px;
  background: linear-gradient(180deg, rgba(41,153,86,.98), rgba(23,112,60,.98));
  color: #f4fff7; font-weight: 700; font-size: 13px; text-shadow: 0 1px 1px rgba(0,0,0,.35);
  box-shadow: 0 2px 6px rgba(40,18,4,.3);
}
.oni-choice-who.is-passed { background: linear-gradient(180deg, rgba(168,120,40,.98), rgba(128,86,22,.98)); }
.oni-choice-by { font-size: 12px; opacity: .75; font-style: italic; }
.oni-choice-passwrap { position: relative; }
.oni-choice-passbtn {
  padding: 4px 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16);
  background: linear-gradient(180deg, rgba(94,88,46,.98), rgba(71,65,31,.98));
  color: #fff8dc; font: 700 12px "Signika","Noto Sans","Segoe UI",sans-serif; line-height: normal;
  cursor: pointer; box-shadow: 0 2px 6px rgba(40,18,4,.3);
}
.oni-choice-passbtn:hover { filter: brightness(1.08); }
.oni-choice-passbtn:focus { outline: none; }
.oni-choice-fan { position: absolute; left: 0; top: calc(100% + 6px); display: flex; flex-direction: column; gap: 6px; z-index: 3; }
.oni-choice-fan button {
  min-height: 30px; width: auto; margin: 0; padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16);
  background: linear-gradient(180deg, rgba(41,153,86,.98), rgba(23,112,60,.98));
  color: #f4fff7; font: 700 13px "Signika","Noto Sans","Segoe UI",sans-serif; line-height: normal;
  white-space: nowrap; text-align: left; text-shadow: 0 1px 1px rgba(0,0,0,.35);
  box-shadow: 0 6px 16px rgba(0,0,0,.28); cursor: pointer; animation: oni-choice-fan-in .17s ease both;
}
.oni-choice-fan button.is-back { background: linear-gradient(180deg, rgba(94,88,46,.98), rgba(71,65,31,.98)); }
.oni-choice-fan button:hover { filter: brightness(1.1); }
.oni-choice-fan button:focus { outline: none; }
@keyframes oni-choice-fan-in { from { opacity: 0; transform: translateY(-8px) scale(.985); } to { opacity: 1; transform: none; } }

/* Round portrait (actor.img), cropped toward the face like the party HUD */
.oni-choice-face {
  width: 26px; height: 26px; border-radius: 50%; object-fit: cover; object-position: 50% 20%;
  border: 1.5px solid rgba(200,160,80,.75); background: rgba(40,28,14,.9); display: block; flex: none;
}
.oni-choice-who .oni-choice-face { width: 20px; height: 20px; margin-left: -8px; border-color: rgba(255,255,255,.6); }

/* ---- Party votes: name tags on each answer's top-right corner (mockup r4) ---- */
@keyframes oni-choice-tag-in { from { transform: translateX(-8px) scale(.6); opacity: 0; } to { transform: none; opacity: 1; } }
.oni-choice-tags {
  position: absolute; right: 10px; top: -10px; z-index: 2;
  display: flex; gap: 3px; white-space: nowrap; pointer-events: none;
  font-style: normal; letter-spacing: normal; line-height: normal;
}
.oni-choice-tag {
  display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px 0 2px; border-radius: 999px;
  background: linear-gradient(180deg, #3a2410, #24140a); color: #fff;
  font: 600 11.5px "Signika","Noto Sans","Segoe UI",sans-serif; letter-spacing: .2px;
  box-shadow: 0 0 0 1px #c9a44a, 0 2px 4px rgba(0,0,0,.45); text-shadow: 0 1px 1px rgba(0,0,0,.5);
}
.oni-choice-tag.is-new { animation: oni-choice-tag-in .22s cubic-bezier(.3,1.6,.5,1) both; }
.oni-choice-tag .oni-choice-face { width: 18px; height: 18px; border-width: 1px; }
.oni-choice-tag.is-mine { box-shadow: 0 0 0 1.5px #f4d488, 0 0 6px rgba(244,212,136,.7); }
.oni-choice-tags.is-crowded { gap: 0; }
.oni-choice-tags.is-crowded .oni-choice-tag { padding: 0; margin-left: -6px; border-radius: 50%; background: none; box-shadow: none; }
.oni-choice-tags.is-crowded .oni-choice-tag span { display: none; }
.oni-choice-tags.is-crowded .oni-choice-tag .oni-choice-face { width: 22px; height: 22px; border: 1.5px solid #c9a44a; box-shadow: 0 2px 4px rgba(0,0,0,.45); }
.oni-choice-tags.is-crowded .oni-choice-tag.is-mine .oni-choice-face { border-color: #f4d488; box-shadow: 0 0 0 1.5px #f4d488; }
/* a voter's own cursor: dashed, so it never reads as the chooser's highlight */
#${MENU_ID} .oni-choice-btn.is-my-cursor,
#oni-tp-prompt .oni-tp-choice.is-my-cursor { outline: 2px dashed #f4d488; outline-offset: 3px; }
#${MENU_ID} .oni-choice-btn.is-my-vote:not(.is-picked),
#oni-tp-prompt .oni-tp-choice.is-my-vote:not(.is-picked) { border-color: #e6c575; }
#${MENU_ID} .oni-choice-hint {
  position: relative; margin: 14px 0 -8px; text-align: center; font-size: 13px; font-style: italic; opacity: .72;
}
#${MENU_ID} .oni-choice-hint:empty { display: none; }

/* ---- The controller badge, while this menu's choice is passed ---- */
#${BADGE_ID} {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 6px 12px; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.18);
  background: linear-gradient(180deg, rgba(168,120,40,.98) 0%, rgba(128,86,22,.98) 100%);
  color: #fff6de; font-size: 13px; font-weight: 700; line-height: 1; white-space: nowrap;
  box-shadow: 0 6px 16px rgba(0,0,0,.28); text-shadow: 0 1px 1px rgba(0,0,0,.35);
}
#${BADGE_ID} .oni-choice-face { width: 20px; height: 20px; margin-left: -6px; }

/* ---- The GM's status chip: counts, leans and who is choosing ---- */
.oni-choice-count {
  display: inline-block; min-width: 16px; margin-left: 6px; padding: 0 4px; border-radius: 8px;
  background: rgba(244,212,136,.25); color: #fff3c4; font-weight: 700; line-height: 16px;
}
.oni-choice-count:empty { display: none; }
.oni-choice-leans { margin-top: 5px; font-size: 12px; opacity: .9; }
.oni-choice-leans .oni-choice-face, .oni-choice-crow .oni-choice-face { width: 18px; height: 18px; display: inline-block; vertical-align: -4px; margin-right: 3px; }
.oni-choice-crow { margin-top: 7px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; }
.oni-choice-crow select {
  width: auto; font: 12px "Signika","Noto Sans","Segoe UI",sans-serif; height: 24px;
  border: 1px solid #9b7040; border-radius: 5px; background: #fbf3da; color: #3a1e06;
}
.oni-choice-crow .oni-choice-by { opacity: .7; }
    `;
    document.head.appendChild(style);
  }

  // ------------------------------------------------------------
  // The menu on a player's screen
  // ------------------------------------------------------------
  function entryCount(menu) {
    return menu.options.length + (menu.roleplay ? 1 : 0);
  }

  // ------------------------------------------------------------
  // The table around a menu: who chooses, who leans where
  // ------------------------------------------------------------
  // Sent by the GM with every change:
  //   roster: [{ userId, actorId, name, img }] (the party members' players)
  //   controllerId: the main controller's user when the menu opened
  //   chooserId: set while the choice is passed to another member (null = the controller)
  //   passedBy, votes: { userId: index }, order: [userId] (oldest vote first)
  function tableData(source) {
    return {
      roster: source.roster ?? [],
      controllerId: source.controllerId ?? null,
      chooserId: source.chooserId ?? null,
      passedBy: source.passedBy ?? null,
      votes: { ...(source.votes ?? {}) },
      order: [...(source.order ?? [])]
    };
  }

  const spectatorApi = () => globalThis.FUCompanion?.api?.Spectator;
  const isSpectatorUser = (user) => !!spectatorApi()?.isSpectator?.(user);
  const memberOf = (table, userId) => table?.roster?.find(r => r.userId === userId) ?? null;
  const chooserOf = (table) => table?.chooserId || table?.controllerId || null;
  function displayName(table, userId) {
    return memberOf(table, userId)?.name || game.users?.get(userId)?.name || "Someone";
  }

  // "chooser" moves the highlight and picks; "voter" (a party member's player who is
  // not choosing) shows where they lean; "watch" only looks on (spectators, others).
  function localRole(table) {
    const me = game.user;
    if (!me) return "watch";
    if (me.isGM) return "chooser";
    if (spectatorApi()?.isSpectator?.()) return "watch";
    if (table?.chooserId) {
      if (table.chooserId === me.id) return "chooser";
    } else if (flow()?.isLocalUserInteractor?.() ?? true) {
      return "chooser";
    }
    return memberOf(table, me.id) ? "voter" : "watch";
  }

  function faceEl(member) {
    if (!member?.img) return null;
    const img = document.createElement("img");
    img.className = "oni-choice-face";
    img.src = member.img;
    img.alt = "";
    return img;
  }

  // Party members the choice can go to: online, not choosing it now, and not the
  // controller (who gets their own "Back to" button).
  function passTargets(table) {
    const chooser = chooserOf(table);
    return (table?.roster ?? []).filter((r) => {
      const user = game.users?.get(r.userId);
      return user?.active && !user.isGM && !isSpectatorUser(user)
        && r.userId !== chooser && r.userId !== table.controllerId;
    });
  }

  // Hover, keys and votes repaint the buttons that are there; the menu is never
  // rebuilt for them (a rebuild replays the animations: the flicker in mockup r1).
  function paint(view) {
    if (!view?.btns) return;
    const table = tables.get(view.sourceId);
    const votes = table?.votes ?? {};
    const order = table?.order ?? [];
    const me = game.user?.id;

    view.btns.forEach((btn, index) => {
      if (!btn) return;
      btn.classList.toggle("is-picked", index === view.highlight);
      btn.classList.toggle("is-my-cursor", view.role === "voter" && view.cursor === index);
      btn.classList.toggle("is-my-vote", votes[me] === index);

      let host = btn.querySelector(":scope > .oni-choice-tags");
      if (!host) {
        host = document.createElement("span");
        host.className = "oni-choice-tags";
        btn.appendChild(host);
      }
      const want = order.filter(uid => votes[uid] === index);
      for (const el of [...host.children]) if (!want.includes(el.dataset.userId)) el.remove();
      for (const uid of want) {
        let el = [...host.children].find(c => c.dataset.userId === uid);
        if (!el) {
          el = document.createElement("span");
          el.className = "oni-choice-tag is-new";
          el.dataset.userId = uid;
          const face = faceEl(memberOf(table, uid));
          if (face) el.appendChild(face);
          const name = document.createElement("span");
          name.textContent = displayName(table, uid);
          el.appendChild(name);
          el.addEventListener("animationend", () => el.classList.remove("is-new"), { once: true });
        }
        host.appendChild(el); // appending an existing tag keeps it in vote order, unanimated
        el.classList.toggle("is-mine", uid === me);
        el.title = displayName(table, uid);
      }
      // The Yes / No buttons are narrow (112px): two name tags would spill onto the
      // other button there, so that box folds to portraits from two votes.
      host.classList.toggle("is-crowded", want.length >= (view.confirm ? 2 : TAGS_CROWDED_AT));
    });
  }

  // Kept for the callers that only move the highlight.
  function paintHighlight(view) {
    paint(view);
  }

  function renderStrip(view) {
    const strip = view.stripEl;
    if (!strip) return;
    strip.replaceChildren();

    const table = tables.get(view.sourceId);
    const chooser = chooserOf(table);
    if (!table || !chooser) return;
    const meChoosing = chooser === game.user?.id;

    const pill = document.createElement("span");
    pill.className = "oni-choice-who";
    pill.classList.toggle("is-passed", !!table.chooserId);
    const face = faceEl(memberOf(table, chooser));
    if (face) pill.appendChild(face);
    pill.append(meChoosing ? "You are choosing" : `${displayName(table, chooser)} is choosing`);
    strip.appendChild(pill);

    if (table.passedBy) {
      const by = document.createElement("span");
      by.className = "oni-choice-by";
      by.textContent = `passed by ${displayName(table, table.passedBy)}`;
      strip.appendChild(by);
    }

    if (!meChoosing || table.roleplaying) return;
    const targets = passTargets(table);
    const canGoBack = !!table.chooserId && !!game.users?.get(table.controllerId)?.active;
    if (!targets.length && !canGoBack) return;

    const wrap = document.createElement("span");
    wrap.className = "oni-choice-passwrap";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "oni-choice-passbtn";
    btn.textContent = "Pass";
    btn.title = "Hand this choice to another party member (this menu only)";
    btn.addEventListener("click", () => { view.fanOpen = !view.fanOpen; renderStrip(view); });
    wrap.appendChild(btn);

    if (view.fanOpen) {
      const fan = document.createElement("div");
      fan.className = "oni-choice-fan";
      const add = (userId, label, back = false, delay = 0) => {
        const b = document.createElement("button");
        b.type = "button";
        if (back) b.classList.add("is-back");
        b.textContent = label;
        b.style.animationDelay = `${delay}ms`;
        b.addEventListener("click", () => {
          view.fanOpen = false;
          renderStrip(view);
          flow()?.request?.(REQUEST, { sourceId: view.sourceId, op: "pass", userId });
        });
        fan.appendChild(b);
      };
      if (canGoBack) add(table.controllerId, `Back to ${displayName(table, table.controllerId)}`, true);
      targets.forEach((r, i) => add(r.userId, r.name || displayName(table, r.userId), false, (i + 1) * 26));
      wrap.appendChild(fan);
    }
    strip.appendChild(wrap);
  }

  // Who this client is now, after an open or a pass: pressable or not, the hint, the keys.
  function syncRole(view) {
    const table = tables.get(view.sourceId);
    const role = view.roleplaying ? "watch" : localRole(table);
    const changed = role !== view.role;
    view.role = role;
    if (changed) { view.cursor = null; view.fanOpen = false; }

    const leanHint = `Press an answer to show where you lean. ${displayName(table, chooserOf(table))} makes the call.`;
    if (view.confirm) {
      view.el.classList.toggle("is-watching", role !== "chooser");
      view.el.classList.toggle("can-override", role === "voter");
      const waitEl = view.el.querySelector(".oni-tp-wait");
      if (waitEl) waitEl.textContent = role === "voter" ? leanHint : "Waiting for the party's answer…";
    } else {
      view.el.classList.toggle("is-readonly", role === "watch");
      if (view.hintEl) view.hintEl.textContent = role === "voter" ? leanHint : "";
    }

    if (role === "watch") { view.stopInput?.(); view.stopInput = null; }
    else startInput(view);

    renderStrip(view);
    paint(view);
  }

  // The controller badge carries "Choice → Hina" while this menu is passed.
  function paintBadge(sourceId) {
    const table = tables.get(sourceId);
    let el = document.getElementById(BADGE_ID);
    const row = (globalThis.__ONI_MOVEMENT_CONTROL_CONTROLLER_BADGE__
      ?? globalThis.FUCompanion?.api?.MovementControlControllerBadge)?.getRowElement?.() ?? null;
    if (!table?.chooserId || table.roleplaying || !row) {
      if (el && (!table || el.dataset.sourceId === sourceId)) el.remove();
      return;
    }
    ensureStyle();
    if (!el || el.parentElement !== row) {
      el?.remove();
      el = document.createElement("span");
      el.id = BADGE_ID;
      row.appendChild(el);
    }
    el.dataset.sourceId = sourceId;
    el.replaceChildren();
    const face = faceEl(memberOf(table, table.chooserId));
    if (face) el.appendChild(face);
    el.append(`Choice → ${displayName(table, table.chooserId)}`);
  }

  // A vote shows here at once; the GM then tells everyone (and corrects it if refused).
  function castVote(sourceId, index) {
    const table = tables.get(sourceId);
    const me = game.user?.id;
    if (!table || !me) return;
    const next = table.votes?.[me] === index ? null : index;
    table.votes = { ...(table.votes ?? {}) };
    table.order = (table.order ?? []).filter(uid => uid !== me);
    if (next === null) delete table.votes[me];
    else { table.votes[me] = next; table.order.push(me); }
    paint(shown.get(sourceId));
    flow()?.request?.(REQUEST, { sourceId, op: "vote", index: next });
  }

  // A voter's own cursor: on this screen only, never sent.
  function moveCursor(view, index) {
    const count = view.btns?.length ?? 0;
    if (!count) return;
    const next = ((index % count) + count) % count;
    if (next === view.cursor) return;
    view.cursor = next;
    paint(view);
  }

  // "Go to <b>Fafnir Castle - Entrance</b>?" -> ["Go to ", "Fafnir Castle - Entrance", "?"]
  // (the teleporter box takes one bold name); plain text stays a string.
  function confirmParts(text) {
    const m = /^([\s\S]*?)<b>([\s\S]*?)<\/b>([\s\S]*)$/i.exec(String(text ?? ""));
    return m ? [m[1], m[2], m[3].replace(/<\/?b>/gi, "")] : String(text ?? "");
  }

  function move(sourceId, index) {
    const view = shown.get(sourceId);
    if (!view) return;

    const count = entryCount(view.menu);
    const next = ((index % count) + count) % count;
    if (next === view.highlight) return;

    // Shown here at once; the GM then tells everyone else.
    view.highlight = next;
    paintHighlight(view);
    flow()?.request?.(REQUEST, { sourceId, op: "move", index: next });
  }

  function pick(sourceId, index) {
    if (game.paused) return; // nothing is chosen during a pause
    flow()?.request?.(REQUEST, { sourceId, op: "pick", index });
  }

  function closeMenu(sourceId, { immediate = false } = {}) {
    const view = shown.get(sourceId);
    if (!view) return;
    shown.delete(sourceId);

    view.stopInput?.();
    const el = view.el;
    if (!el) return;

    if (immediate) {
      el.remove();
      return;
    }
    if (view.confirm) {
      const box = globalThis.TeleporterSystem?.promptBox;
      if (box) box.dismiss(el); else el.remove();
      return;
    }
    el.classList.remove("is-visible");
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), MENU_OUT_MS + 40);
  }

  // One key handler per menu, for the chooser and for a voter; what a key does is
  // decided by the role at the moment it is pressed (a pass changes it live).
  function startInput(view) {
    if (view.stopInput) return;
    const sourceId = view.sourceId;
    const A = window.oni.Input?.ACTIONS ?? {};
    const count = () => view.btns?.length ?? 0;
    const myVote = () => tables.get(sourceId)?.votes?.[game.user?.id];
    const voterAt = () => view.cursor ?? myVote() ?? 0;

    const stopListen = window.oni.Input?.listen?.(({ action }) => {
      if (!shown.has(sourceId) || view.roleplaying) return false;
      if (view.role === "chooser") {
        if (view.confirm && (action === A.UP || action === A.DOWN)) move(sourceId, view.highlight === 0 ? 1 : 0);
        else if (action === A.UP) move(sourceId, view.highlight - 1);
        else if (action === A.DOWN) move(sourceId, view.highlight + 1);
        else if (action === A.CONFIRM) pick(sourceId, view.highlight);
        else if (action === A.CANCEL) flow()?.request?.(REQUEST, { sourceId, op: "cancel" });
        else return false;
        return true;
      }
      if (view.role === "voter") {
        if (view.confirm && (action === A.UP || action === A.DOWN)) moveCursor(view, voterAt() === 0 ? 1 : 0);
        else if (action === A.UP) moveCursor(view, voterAt() - 1);
        else if (action === A.DOWN) moveCursor(view, voterAt() + 1);
        else if (action === A.CONFIRM && count()) castVote(sourceId, voterAt());
        else return false;
        return true;
      }
      return false;
    }) ?? null;

    // The teleporter box is laid out left / right: the arrow keys follow it.
    let onKey = null;
    if (view.confirm) {
      onKey = (ev) => {
        if (!shown.has(sourceId) || ev.repeat) return;
        const index = ev.key === "ArrowLeft" ? 0 : ev.key === "ArrowRight" ? 1 : -1;
        if (index < 0) return;
        if (view.role === "chooser") move(sourceId, index);
        else if (view.role === "voter") moveCursor(view, index);
        else return;
        ev.preventDefault();
      };
      document.addEventListener("keydown", onKey, true);
    }

    view.stopInput = () => {
      stopListen?.();
      if (onKey) document.removeEventListener("keydown", onKey, true);
    };
  }

  // A button press or hover, by role: the chooser moves the shared highlight and
  // picks; a voter moves their own cursor and leans.
  function wireButton(view, btn, index) {
    // Only a cursor that actually moves takes the highlight. A cursor that
    // was merely resting where a button appeared also gets "enter" events
    // (the browser re-tests what is under it), and then stole the highlight
    // from the keyboard: Enter picked the wrong answer (seen live, 2026-10-13).
    btn.addEventListener("pointermove", (ev) => {
      if (!(ev.movementX || ev.movementY)) return;
      if (view.role === "chooser") move(view.sourceId, index);
      else if (view.role === "voter") moveCursor(view, index);
    });
    btn.addEventListener("click", () => {
      if (view.role === "chooser") pick(view.sourceId, index);
      else if (view.role === "voter") castVote(view.sourceId, index);
    });
  }

  // The Confirm row's look: the teleporter's parchment Yes / No box (tp-bootstrap.js),
  // driven by this file's answer plumbing. Left / up and right / down move the pick.
  function openConfirm(sourceId, menu, highlight, box) {
    const { el, yesBtn, noBtn } = box.build(confirmParts(menu.prompt));
    const strip = document.createElement("div");
    strip.className = "oni-choice-chooser";
    el.querySelector(".oni-tp-msg")?.before(strip);
    const btns = [yesBtn, noBtn];
    el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    const view = {
      sourceId, el, menu, highlight: Number(highlight) || 0, stopInput: null, btns, confirm: true,
      stripEl: strip, role: null, cursor: null, fanOpen: false, roleplaying: false
    };
    btns.forEach((btn, index) => wireButton(view, btn, index));
    shown.set(sourceId, view);
    syncRole(view);
    box.reveal(el, () => shown.get(sourceId) === view);
  }

  function openMenu(sourceId, menu, highlight) {
    closeMenu(sourceId, { immediate: true });
    ensureStyle();

    const box = menu.look === "confirm" ? globalThis.TeleporterSystem?.promptBox : null;
    if (box) return openConfirm(sourceId, menu, highlight, box);

    const el = document.createElement("div");
    el.id = MENU_ID;
    if (menu.place === "side") el.classList.add("is-side");
    el.setAttribute("role", "dialog");
    el.innerHTML = `<div class="oni-choice-chooser"></div><p class="oni-choice-msg"></p><div class="oni-choice-list"></div><p class="oni-choice-hint"></p>`;
    el.querySelector(".oni-choice-msg").textContent = menu.prompt || "";

    const list = el.querySelector(".oni-choice-list");
    const labels = [
      ...menu.options.map(o => o.label),
      ...(menu.roleplay ? [menu.roleplayLabel || DEFAULT_ROLEPLAY_LABEL] : [])
    ];

    const view = {
      sourceId, el, menu, highlight: Number(highlight) || 0, stopInput: null, btns: [],
      stripEl: el.querySelector(".oni-choice-chooser"), hintEl: el.querySelector(".oni-choice-hint"),
      role: null, cursor: null, fanOpen: false, roleplaying: false
    };

    labels.forEach((label, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "oni-choice-btn";
      if (menu.roleplay && index === labels.length - 1) btn.classList.add("is-roleplay");
      btn.textContent = label;
      wireButton(view, btn, index);
      list.appendChild(btn);
      view.btns.push(btn);
    });

    // pointerdown is swallowed so the click never reaches the canvas underneath
    el.addEventListener("pointerdown", (ev) => ev.stopPropagation());

    shown.set(sourceId, view);
    syncRole(view);

    document.body.appendChild(el);
    // Two frames so the starting (hidden, offset) state is painted before the transition.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (shown.get(sourceId) === view) el.classList.add("is-visible");
    }));
  }

  function showRoleplaying(sourceId) {
    const view = shown.get(sourceId);
    if (!view?.el) return;

    view.roleplaying = true;
    view.stopInput?.();
    view.stopInput = null;
    view.role = "watch";
    view.fanOpen = false;
    if (view.hintEl) view.hintEl.textContent = "";

    const note = document.createElement("p");
    note.className = "oni-choice-roleplaying";
    note.textContent = "Roleplaying…";
    view.el.querySelector(".oni-choice-list")?.replaceWith(note);
    if (!view.confirm) view.btns = [];
    renderStrip(view);
  }

  // ------------------------------------------------------------
  // The GM's side, in the status chip
  // ------------------------------------------------------------
  // GM, the live parts of each chip panel: sourceId -> { counts, leans, select, by }
  const gmPanels = new Map();

  function buildGmPanel(sourceId, menu, roleplaying) {
    const wrap = document.createElement("div");

    const title = document.createElement("div");
    title.className = "oni-chip-panel-title";
    title.textContent = roleplaying
      ? "The table is roleplaying. Resolve as:"
      : `Choice${menu.prompt ? `: ${String(menu.prompt).replace(/<\/?b>/gi, "")}` : ""} — answer for them:`;
    wrap.appendChild(title);

    const buttons = document.createElement("div");
    buttons.className = "oni-chip-panel-buttons";
    const counts = [];

    const add = (label, how, optionId = null, tip = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "oni-chip-btn";
      btn.textContent = label;
      if (tip) btn.title = tip;
      btn.addEventListener("click", () => {
        flow()?.request?.(REQUEST, { sourceId, op: "resolve", how, optionId });
      });
      buttons.appendChild(btn);
      return btn;
    };

    for (const option of menu.options) {
      const btn = add(option.label, "option", option.id);
      const count = document.createElement("b");
      count.className = "oni-choice-count";
      btn.appendChild(count);
      counts.push(count);
    }
    add("No branch", "none", null, "Close the menu and carry on with the event, taking none of the answers");
    wrap.appendChild(buttons);

    if (roleplaying) {
      gmPanels.delete(sourceId);
      return wrap;
    }

    // Where the party leans, and who is choosing (the GM can hand it on, too).
    const leans = document.createElement("div");
    leans.className = "oni-choice-leans";
    wrap.appendChild(leans);

    const row = document.createElement("div");
    row.className = "oni-choice-crow";
    row.append("Choosing:");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Who is choosing");
    select.addEventListener("change", () => {
      if (select.value) flow()?.request?.(REQUEST, { sourceId, op: "pass", userId: select.value });
    });
    row.appendChild(select);
    const by = document.createElement("span");
    by.className = "oni-choice-by";
    row.appendChild(by);
    wrap.appendChild(row);

    gmPanels.set(sourceId, { menu, counts, leans, select, by, row });
    updateGmPanel(sourceId);
    return wrap;
  }

  function updateGmPanel(sourceId) {
    const panel = gmPanels.get(sourceId);
    const table = tables.get(sourceId);
    if (!panel || !table) return;
    ensureStyle();

    const votes = table.votes ?? {};
    panel.counts.forEach((el, index) => {
      const n = Object.values(votes).filter(v => v === index).length;
      el.textContent = n ? String(n) : "";
    });

    const labels = [
      ...panel.menu.options.map(o => o.label),
      ...(panel.menu.roleplay ? [panel.menu.roleplayLabel || DEFAULT_ROLEPLAY_LABEL] : [])
    ];
    panel.leans.replaceChildren();
    const order = (table.order ?? []).filter(uid => Number.isInteger(votes[uid]));
    if (!order.length) panel.leans.textContent = "No one has leaned yet.";
    for (const uid of order) {
      const line = document.createElement("div");
      const face = faceEl(memberOf(table, uid));
      if (face) line.appendChild(face);
      line.append(`${displayName(table, uid)} → ${labels[votes[uid]] ?? "?"}`);
      panel.leans.appendChild(line);
    }

    // Only rebuilt when it changes, so an open dropdown is not snapped shut by a vote.
    const chooser = chooserOf(table) ?? "";
    const optionsKey = JSON.stringify([chooser, (table.roster ?? []).map(r => [r.userId, !!game.users?.get(r.userId)?.active])]);
    if (panel.optionsKey !== optionsKey) {
      panel.optionsKey = optionsKey;
      panel.select.replaceChildren();
      if (!chooser) {
        const none = document.createElement("option");
        none.value = "";
        none.textContent = "Anyone (no controller)";
        panel.select.appendChild(none);
      }
      for (const r of table.roster ?? []) {
        const opt = document.createElement("option");
        opt.value = r.userId;
        opt.textContent = `${r.name || displayName(table, r.userId)}${r.userId === table.controllerId ? " (controller)" : ""}`;
        opt.disabled = !game.users?.get(r.userId)?.active;
        panel.select.appendChild(opt);
      }
      panel.select.value = chooser;
    }
    panel.row.hidden = !(table.roster ?? []).length;
    panel.by.textContent = table.passedBy ? `passed by ${displayName(table, table.passedBy)}` : "";
  }

  // ------------------------------------------------------------
  // On every client
  // ------------------------------------------------------------
  Client.register(KIND_OPEN, (data, info) => {
    const menu = data.menu;
    if (!menu?.options?.length) return;

    tables.set(info.sourceId, { ...tableData(data), roleplaying: false });
    if (game.user?.isGM) chip()?.setPanel?.(info.sourceId, buildGmPanel(info.sourceId, menu, false));
    Client.setMarker(info.sourceId, "choice", "choosing");

    if (info.presents) openMenu(info.sourceId, menu, data.highlight);
    paintBadge(info.sourceId);

    Client.addCleanup(info.sourceId, "choice", () => {
      closeMenu(info.sourceId, { immediate: true });
      chip()?.setPanel?.(info.sourceId, null);
      gmPanels.delete(info.sourceId);
      tables.delete(info.sourceId);
      paintBadge(info.sourceId);
    }, { keepOnLeave: true });
  });

  Client.register(KIND_HIGHLIGHT, (data, info) => {
    const view = shown.get(info.sourceId);
    if (!view) return;
    view.highlight = Number(data.index) || 0;
    paintHighlight(view);
  });

  Client.register(KIND_VOTES, (data, info) => {
    const table = tables.get(info.sourceId);
    if (!table) return;
    table.votes = { ...(data.votes ?? {}) };
    table.order = [...(data.order ?? [])];
    paint(shown.get(info.sourceId));
    updateGmPanel(info.sourceId);
  });

  Client.register(KIND_CHOOSER, (data, info) => {
    const table = tables.get(info.sourceId);
    if (!table) return;
    Object.assign(table, tableData(data));
    const view = shown.get(info.sourceId);
    if (view) syncRole(view);
    paintBadge(info.sourceId);
    updateGmPanel(info.sourceId);
  });

  Client.register(KIND_ROLEPLAY, (data, info) => {
    const table = tables.get(info.sourceId);
    if (table) Object.assign(table, { roleplaying: true, chooserId: null, passedBy: null, votes: {}, order: [] });
    if (game.user?.isGM && data.menu) chip()?.setPanel?.(info.sourceId, buildGmPanel(info.sourceId, data.menu, true));
    Client.setMarker(info.sourceId, "choice", "roleplaying");
    showRoleplaying(info.sourceId);
    paintBadge(info.sourceId);
  });

  Client.register(KIND_CLOSE, (data, info) => {
    const view = shown.get(info.sourceId);
    if (view && Number.isInteger(data.index)) {
      view.highlight = data.index;
      paintHighlight(view);
    }

    closeMenu(info.sourceId);
    chip()?.setPanel?.(info.sourceId, null);
    gmPanels.delete(info.sourceId);
    tables.delete(info.sourceId);
    paintBadge(info.sourceId);
    Client.setMarker(info.sourceId, "choice", null);
  });

  // ------------------------------------------------------------
  // On the GM running the event
  // ------------------------------------------------------------
  // A passed choice belongs to the member it was passed to; otherwise to the main
  // controller, as before (event-flow.js).
  async function mayChoose(userId, wait = null) {
    const user = game.users?.get(userId);
    if (!user) return false;
    if (user.isGM) return true;
    if (wait?.chooserId) return wait.chooserId === userId;
    return !!(await flow()?.isUserInteractor?.(userId));
  }

  // Party members' players, with the character each one plays: who may vote, and
  // the names and portraits every screen shows. Asked once, when the menu opens.
  async function gatherTable() {
    let roster = [];
    try {
      const entries = (await globalThis.CampSystem?.Party?.resolve?.()) ?? [];
      const seen = new Set();
      for (const e of entries) {
        if (!e?.userId || seen.has(e.userId)) continue;
        seen.add(e.userId);
        roster.push({ userId: e.userId, actorId: e.actorId ?? null, name: String(e.actor?.name ?? e.userName ?? ""), img: String(e.actor?.img ?? "") });
      }
    } catch (err) {
      console.warn(INSTALL_TAG, "Could not read the party; no votes for this menu.", err);
      roster = [];
    }
    return { roster, controllerId: await currentControllerId() };
  }

  async function currentControllerId() {
    try {
      return (await globalThis.FUCompanion?.api?.MovementControl?.getCurrentControllerUser?.())?.userId ?? null;
    } catch {
      return null;
    }
  }

  // Votes, a pass, or the controller changing under the menu: tell every client.
  function sendTable(sourceId, wait, kind = KIND_CHOOSER) {
    Client.run(sourceId, kind, kind === KIND_VOTES ? { votes: { ...wait.votes }, order: [...wait.order] } : tableData(wait));
  }

  function dropVote(wait, userId) {
    if (!(userId in wait.votes)) return false;
    delete wait.votes[userId];
    wait.order = wait.order.filter(uid => uid !== userId);
    return true;
  }

  // The main controller can change while a menu is open (Pass control): keep the
  // "is choosing" strip honest. Asked on each vote and pass, which is cheap enough.
  async function refreshController(sourceId, wait) {
    const now = await currentControllerId();
    if (now === wait.controllerId || !pending.has(sourceId)) return;
    wait.controllerId = now;
    if (wait.chooserId === now) { wait.chooserId = null; wait.passedBy = null; }
    if (now) dropVote(wait, now);
    sendTable(sourceId, wait);
  }

  // A party member who is not choosing shows where they lean. Never blocks the pick.
  async function onVote(sourceId, wait, userId, rawIndex) {
    const user = game.users?.get(userId);
    const count = entryCount(wait.menu);
    const index = rawIndex === null || rawIndex === undefined ? null : Number(rawIndex);
    const refuse = () => sendTable(sourceId, wait, KIND_VOTES); // puts the voter's own screen right
    if (!user || user.isGM || isSpectatorUser(user)) return refuse();
    if (!wait.roster.some(r => r.userId === userId)) return refuse();
    if (index !== null && (!Number.isInteger(index) || index < 0 || index >= count)) return refuse();
    await refreshController(sourceId, wait);
    if (await mayChoose(userId, wait)) return refuse(); // the one choosing picks; they do not lean
    if (!pending.has(sourceId) || wait.roleplaying) return;

    dropVote(wait, userId);
    if (index !== null) {
      wait.votes[userId] = index;
      wait.order.push(userId);
    }
    sendTable(sourceId, wait, KIND_VOTES);
  }

  // Hand this menu's choice to another party member. Movement control is not touched,
  // and the pass ends with the menu (or with a roleplay).
  async function onPass(sourceId, wait, userId, targetId) {
    const isGM = game.users?.get(userId)?.isGM === true;
    await refreshController(sourceId, wait);
    if (!isGM && !(await mayChoose(userId, wait))) return;
    if (!pending.has(sourceId) || wait.roleplaying) return;

    const target = game.users?.get(String(targetId || ""));
    if (!target || target.isGM || isSpectatorUser(target) || target.active === false) return;
    if (!wait.roster.some(r => r.userId === target.id)) return;

    const next = target.id === wait.controllerId ? null : target.id;
    if (next === wait.chooserId) return;
    wait.chooserId = next;
    wait.passedBy = next ? userId : null;
    dropVote(wait, target.id);
    sendTable(sourceId, wait);
  }

  // A member holding a passed choice drops out: it goes back to the main controller.
  // One who leaned drops out: their tag goes.
  // A member back from a dropped connection still has the menu up, but missed
  // what changed meanwhile (seen live: "You are choosing" after the choice went
  // back): send the table again so their screen catches up.
  Hooks.on("userConnected", (user, connected) => {
    if (!user?.id) return;
    if (connected) {
      for (const [sourceId, wait] of pending) if (!wait.roleplaying) sendTable(sourceId, wait);
      return;
    }
    for (const [sourceId, wait] of pending) {
      let changed = dropVote(wait, user.id);
      if (wait.chooserId === user.id) {
        wait.chooserId = null;
        wait.passedBy = null;
        if (wait.controllerId) dropVote(wait, wait.controllerId); // choosing again, not leaning
        changed = true;
      }
      if (changed) sendTable(sourceId, wait);
    }
  });

  async function onRequest(data, userId) {
    const sourceId = String(data?.sourceId || "");
    const wait = pending.get(sourceId);
    if (!wait) return;

    const isGM = game.users?.get(userId)?.isGM === true;
    const count = entryCount(wait.menu);

    if (data.op === "resolve") {
      if (!isGM) return;
      if (data.how === "option") {
        const index = wait.menu.options.findIndex(o => o.id === data.optionId);
        if (index >= 0) wait.resolve({ kind: "option", index });
      } else if (data.how === "none") {
        wait.resolve({ kind: "none" });
      }
      return;
    }

    // Once the table is roleplaying, only the GM resolves it.
    if (wait.roleplaying) return;
    if (data.op === "vote") return onVote(sourceId, wait, userId, data.index);
    if (data.op === "pass") return onPass(sourceId, wait, userId, data.userId);
    if (!(await mayChoose(userId, wait))) return;
    if (!pending.has(sourceId)) return;

    const tooSoon = (Date.now() - wait.openedAt) < settings.pickGuardMs;

    if (data.op === "move") {
      const index = Number(data.index);
      if (!Number.isInteger(index) || index < 0 || index >= count) return;
      wait.highlight = index;
      Client.run(sourceId, KIND_HIGHLIGHT, { index });
      return;
    }

    if (data.op === "cancel") {
      if (tooSoon) return;
      const index = wait.menu.options.findIndex(o => o.cancel);
      if (index >= 0) wait.resolve({ kind: "option", index });
      return;
    }

    if (data.op === "pick") {
      const index = Number(data.index);
      if (!Number.isInteger(index) || index < 0 || index >= count) return;
      if (tooSoon) return;

      if (wait.menu.roleplay && index === count - 1) {
        wait.roleplaying = true;
        // The pass and the votes end here; the GM resolves the roleplay.
        wait.chooserId = null;
        wait.passedBy = null;
        wait.votes = {};
        wait.order = [];
        Client.run(sourceId, KIND_ROLEPLAY, { menu: wait.menu });
        return;
      }

      wait.resolve({ kind: "option", index });
    }
  }

  // event-flow.js loads first, but the handler is only needed once an event runs.
  Hooks.once("ready", () => flow()?.onRequest?.(REQUEST, onRequest));

  // ------------------------------------------------------------
  // The action
  // ------------------------------------------------------------
  function prepare(row) {
    let options = Array.isArray(row.options) ? row.options : [];
    options = options.slice(0, MAX_OPTIONS).map((raw) => ({
      id: String(raw?.id || Logic.makeId()),
      label: String(raw?.label ?? ""),
      cancel: raw?.cancel === true,
      rows: Array.isArray(raw?.rows) ? raw.rows : []
    }));

    while (options.length < MIN_OPTIONS) {
      options.push({ id: Logic.makeId(), label: options.length ? "No" : "Yes", cancel: false, rows: [] });
    }

    // One answer at most stands for Cancel.
    let seenCancel = false;
    for (const option of options) {
      if (option.cancel && seenCancel) option.cancel = false;
      if (option.cancel) seenCancel = true;
    }

    row.options = options;
    row.prompt = String(row.prompt ?? "");
    row.roleplay = row.roleplay !== false;
    row.roleplayLabel = String(row.roleplayLabel ?? "").trim() || DEFAULT_ROLEPLAY_LABEL;
    // Where the menu stands: "centre" (default) or "side" (the Theatre stage's
    // menu window beside the speaker).
    row.place = row.place === "side" ? "side" : "centre";
  }

  // Show a menu on every screen and wait for its answer. For the GM running an
  // event; also used by other actions that need the table to pick something
  // (Run Check: "who attempts it?").
  //   menu: { prompt, options: [{ id, label, cancel? }], roleplay, roleplayLabel }
  // Resolves { kind: "option", index } | { kind: "none" } | { kind: "abort" }.
  async function ask(sourceId, menu) {
    const f = flow();
    const id = String(sourceId || "");
    if (!id || !f) return { kind: "abort" };

    let resolveAnswer;
    const answered = new Promise((resolve) => { resolveAnswer = resolve; });

    f.hold(id);
    const offAbort = f.onAbort(id, () => resolveAnswer({ kind: "abort" }));

    const { roster, controllerId } = await gatherTable();
    const wait = {
      menu,
      highlight: 0,
      roleplaying: false,
      openedAt: Date.now(),
      resolve: (answer) => resolveAnswer(answer),
      roster,
      controllerId,
      chooserId: null,
      passedBy: null,
      votes: {},
      order: []
    };
    pending.set(id, wait);
    Client.run(id, KIND_OPEN, { menu, highlight: 0, ...tableData(wait) });

    const answer = await answered;

    offAbort();
    pending.delete(id);
    f.release(id);
    Client.run(id, KIND_CLOSE, { index: answer.kind === "option" ? answer.index : null });

    // Let the menu leave before whatever the answer starts.
    if (answer.kind !== "abort") await f.wait(id, MENU_OUT_MS + 80);

    return answer;
  }

  async function execute(row, context) {
    const sourceId = String(context?.tileId || "");
    if (!sourceId || !flow()) return { ok: false, reason: "noFlow" };

    const answer = await ask(sourceId, {
      prompt: withVariables(row.prompt),
      options: row.options.map(o => ({ id: o.id, label: withVariables(o.label) || "…", cancel: !!o.cancel })),
      roleplay: row.roleplay !== false,
      roleplayLabel: withVariables(row.roleplayLabel) || DEFAULT_ROLEPLAY_LABEL,
      place: row.place === "side" ? "side" : "centre"
    });

    if (answer.kind === "abort") return { ok: true, type: "showChoices", aborted: true };
    if (answer.kind !== "option") return { ok: true, type: "showChoices", picked: null };

    const option = row.options[answer.index];
    const result = await context.runRows(option?.rows ?? []);
    return { ...result, type: "showChoices", picked: option?.id ?? null };
  }

  // One answer in the config window: label, "Cancel picks this", its events.
  function buildOptionElement(option, kit, onChange) {
    const el = document.createElement("div");
    el.className = "oni-event-option";
    el.dataset.optionId = option.id;
    el.innerHTML = `
      <div class="oni-event-inline-row">
        <input type="text" class="oni-choice-label oni-grow" value="${kit.escapeHTML(option.label)}" placeholder="Answer text" />
        <label title="Pressing Cancel (X) picks this answer">
          <input type="checkbox" class="oni-choice-cancel" ${option.cancel ? "checked" : ""} /> Cancel picks this
        </label>
        <button type="button" class="oni-choice-remove" title="Remove this answer"><i class="fas fa-trash"></i></button>
      </div>
    `;
    el.appendChild(kit.subList(`option:${option.id}`, "", option.rows));

    el.querySelector(".oni-choice-remove").addEventListener("click", () => {
      const host = el.parentElement;
      if (host && host.children.length <= MIN_OPTIONS) return;
      el.remove();
      onChange(host);
    });

    // One answer at most stands for Cancel.
    const cancelEl = el.querySelector(".oni-choice-cancel");
    cancelEl.addEventListener("change", () => {
      if (!cancelEl.checked) return;
      for (const other of el.parentElement?.querySelectorAll(":scope > .oni-event-option > .oni-event-inline-row .oni-choice-cancel") ?? []) {
        if (other !== cancelEl) other.checked = false;
      }
    });

    return el;
  }

  EventRegistry.register({
    type: "showChoices",
    label: "Show Choices",
    category: "Dialogue",
    defaultData: {
      type: "showChoices",
      prompt: "",
      options: [
        { label: "Yes", cancel: false, rows: [] },
        { label: "No", cancel: true, rows: [] }
      ],
      roleplay: true,
      roleplayLabel: DEFAULT_ROLEPLAY_LABEL,
      place: "centre"
    },
    prepare,
    childLists: (row) => (row.options ?? []).map(o => ({ label: o.label, rows: o.rows })),
    summary: (row) => String(row?.prompt || (row?.options ?? []).map(o => o.label).join(" / ")).slice(0, 40),
    execute,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "Question",
          `<input type="text" class="oni-choice-prompt" value="${kit.escapeHTML(row.prompt ?? "")}" placeholder="Optional. Shown above the answers." />`
        ),
        kit.field(
          "Answers",
          `<div class="oni-choice-options oni-event-row-body"></div>
           <div class="oni-event-list-actions">
             <button type="button" class="oni-choice-add"><i class="fas fa-plus"></i> Add answer</button>
           </div>`,
          `${MIN_OPTIONS} to ${MAX_OPTIONS} answers. The events under an answer run when it is chosen.`
        ),
        kit.field(
          "Roleplay answer",
          `<div class="oni-event-inline-row">
             <input type="checkbox" class="oni-choice-roleplay" ${row.roleplay !== false ? "checked" : ""} />
             <input type="text" class="oni-choice-roleplay-label oni-grow" value="${kit.escapeHTML(row.roleplayLabel ?? DEFAULT_ROLEPLAY_LABEL)}" />
           </div>`,
          `One more answer, for a table that would rather play it out. It picks no branch:
           the GM resolves it from the event's status chip.`
        ),
        kit.field(
          "Place",
          `<select class="oni-choice-place">${kit.options([["centre", "Centre of the screen"], ["side", "Menu window (beside a speaker on stage)"]], row.place === "side" ? "side" : "centre")}</select>`,
          "Menu window: a small window at the right, for the Theatre stage."
        )
      );

      const host = body.querySelector(".oni-choice-options");
      const addBtn = body.querySelector(".oni-choice-add");
      const onChange = (el) => {
        addBtn.disabled = host.children.length >= MAX_OPTIONS;
        kit.notify(el ?? host);
      };

      for (const option of row.options ?? []) host.appendChild(buildOptionElement(option, kit, onChange));
      addBtn.disabled = host.children.length >= MAX_OPTIONS;

      addBtn.addEventListener("click", () => {
        if (host.children.length >= MAX_OPTIONS) return;
        host.appendChild(buildOptionElement({ id: Logic.makeId(), label: "", cancel: false, rows: [] }, kit, onChange));
        onChange(host);
      });

      return body;
    },
    collectFields: (rowEl, kit) => ({
      prompt: kit.readText(rowEl, ".oni-choice-prompt", "").trim(),
      options: kit.ownAll(rowEl, ".oni-event-option").map((optionEl) => {
        const id = String(optionEl.dataset.optionId || Logic.makeId());
        const head = optionEl.querySelector(":scope > .oni-event-inline-row");
        return {
          id,
          label: String(head?.querySelector(".oni-choice-label")?.value ?? "").trim(),
          cancel: !!head?.querySelector(".oni-choice-cancel")?.checked,
          rows: kit.readSubList(rowEl, `option:${id}`)
        };
      }),
      roleplay: !!kit.own(rowEl, ".oni-choice-roleplay")?.checked,
      roleplayLabel: kit.readText(rowEl, ".oni-choice-roleplay-label", DEFAULT_ROLEPLAY_LABEL).trim() || DEFAULT_ROLEPLAY_LABEL,
      place: kit.readText(rowEl, ".oni-choice-place", "centre") === "side" ? "side" : "centre"
    })
  });

  // ------------------------------------------------------------
  // Confirm: a Yes / No question in the teleporter's own box
  // (Sacrificial Altar's return trip: "Go to Fafnir Castle - Entrance?").
  // Same answering as Show Choices: the main controller answers, the GM can
  // answer for them from the status chip, every screen sees it. No = Cancel.
  // ------------------------------------------------------------
  EventRegistry.register({
    type: "confirm",
    label: "Confirm (Yes / No)",
    category: "Dialogue",
    defaultData: { type: "confirm", text: "Go to <b>somewhere</b>?", yesRows: [], noRows: [] },
    prepare: (row) => {
      row.text = String(row.text ?? "");
      if (!Array.isArray(row.yesRows)) row.yesRows = [];
      if (!Array.isArray(row.noRows)) row.noRows = [];
    },
    childLists: (row) => [{ label: "Yes", rows: row.yesRows }, { label: "No", rows: row.noRows }],
    summary: (row) => String(row?.text ?? "").replace(/<\/?b>/gi, "").slice(0, 48),
    execute: async (row, context) => {
      const sourceId = String(context?.tileId || "");
      if (!sourceId || !flow()) return { ok: false, reason: "noFlow" };
      const answer = await ask(sourceId, {
        prompt: withVariables(row.text),
        look: "confirm",
        options: [{ id: "yes", label: "Yes", cancel: false }, { id: "no", label: "No", cancel: true }],
        roleplay: false
      });
      if (answer.kind === "abort") return { ok: true, type: "confirm", aborted: true };
      const yes = answer.kind === "option" && answer.index === 0;
      const result = answer.kind === "option" ? await context.runRows(yes ? row.yesRows : row.noRows) : { ok: true };
      return { ...result, type: "confirm", yes };
    },
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field(
          "Question",
          `<input type="text" class="oni-confirm-text oni-grow" value="${kit.escapeHTML(row.text ?? "")}" placeholder="Go to <b>Fafnir Castle - Entrance</b>?" />`,
          "Shown in the teleporter's Yes / No box. One <b>…</b> part is printed bold (a place name). {var:name} prints a variable. Cancel answers No."
        )
      );
      body.appendChild(kit.subList("yes", "Yes", row.yesRows));
      body.appendChild(kit.subList("no", "No", row.noRows));
      return body;
    },
    collectFields: (rowEl, kit) => ({
      text: kit.readText(rowEl, ".oni-confirm-text", "").trim(),
      yesRows: kit.readSubList(rowEl, "yes"),
      noRows: kit.readSubList(rowEl, "no")
    })
  });

  window.oni.EventSystem.RowsChoices = { installed: true, settings, ask, confirmParts };

  console.debug(INSTALL_TAG, "Installed.");
})();
