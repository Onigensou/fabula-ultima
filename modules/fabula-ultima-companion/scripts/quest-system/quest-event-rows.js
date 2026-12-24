// ============================================================================
// Quest system — event rows (category "Quest"), games with the quest log only.
//
//   Give Quest         the party takes a quest on (New quest banner)
//   Quest: Heard       a favour they turned down for now goes to Heard
//   Quest Objective    advance a counter / complete / fail / reveal / hide one task
//   Complete Quest     done; rewards handed out now, or held for the GM
//   End Quest          fail it, or mark it missed
//   Show / Hide Quest  for quests prepared hidden
//
// Rows run on the GM running the event, so they go straight to FU.Quests.
// Reading quest state in a condition: the Quest check (event-logic.js), or the
// switches the engine turns on: Q_<id>, Q_<id>_READY, Q_<id>_DONE, Q_<id>_<objective>.
// ============================================================================

const Q = () => globalThis.FU?.Quests;
const done = (r, type) => (r?.ok === false ? { ok: false, type, error: String(r.reason ?? "quest request refused") } : { ok: true, type });

function questOptions(kit, cur) {
  const known = new Map([...(Q()?.defs?.values?.() ?? [])].map((d) => [d.id, d.title]));
  for (const v of Q()?.list?.({ gm: true }) ?? []) if (!known.has(v.id)) known.set(v.id, v.title);
  if (cur && !known.has(cur)) known.set(cur, "(not in this world)");
  return `<select class="qr-id">${kit.options([["", "— pick a quest —"], ...[...known].map(([id, t]) => [id, `${t} (${id})`])], cur ?? "")}</select>`;
}
const titleOf = (id) => Q()?.defs?.get?.(id)?.title ?? Q()?.get?.(id, { gm: true })?.title ?? id ?? "?";
const pickId = (rowEl, kit) => kit.own(rowEl, ".qr-id")?.value ?? "";

function register() {
  const R = window.oni?.EventSystem?.EventRegistry;
  if (!R || !Q()?.enabled) return;

  R.register({
    type: "questGive",
    label: "Give Quest",
    category: "Quest",
    defaultData: { type: "questGive", id: "" },
    summary: (row) => `Give quest: ${titleOf(row.id)}`,
    execute: async (row) => done(await Q().give(row.id), "questGive"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Quest", questOptions(kit, row.id)),
      kit.field("Note", "<span>Shows the New quest banner and puts it on everyone's tracker. Taking it again does nothing. Also turns on switch Q_&lt;id&gt;.</span>")
    ),
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit) }),
  });

  R.register({
    type: "questOffer",
    label: "Quest: Heard",
    category: "Quest",
    defaultData: { type: "questOffer", id: "" },
    summary: (row) => `Heard: ${titleOf(row.id)}`,
    execute: async (row) => done(await Q().offer(row.id), "questOffer"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Quest", questOptions(kit, row.id)),
      kit.field("Note", "<span>For \"Not right now\": the favour waits in the Journal's Heard list with who asked and where. A later Give Quest takes it on.</span>")
    ),
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit) }),
  });

  const OBJ_OPS = [["advance", "Count up by"], ["set", "Set the count to"], ["complete", "Complete it"], ["fail", "Fail it"], ["reveal", "Reveal it (hidden task)"], ["hide", "Hide it"]];
  R.register({
    type: "questObjective",
    label: "Quest Objective",
    category: "Quest",
    defaultData: { type: "questObjective", id: "", obj: "", op: "complete", n: 1 },
    summary: (row) => `${titleOf(row.id)} · ${row.obj || "?"}: ${OBJ_OPS.find((o) => o[0] === row.op)?.[1] ?? row.op}${["advance", "set"].includes(row.op) ? ` ${row.n ?? 1}` : ""}`,
    execute: async (row) => {
      const F = Q(), n = Math.max(0, Math.round(Number(row.n) || 0));
      const r = row.op === "advance" ? await F.advance(row.id, row.obj, n || 1)
        : row.op === "set" ? await F.setCount(row.id, row.obj, n)
        : row.op === "fail" ? await F.failObjective(row.id, row.obj)
        : row.op === "reveal" ? await F.reveal(row.id, row.obj)
        : row.op === "hide" ? await F.hideObjective(row.id, row.obj)
        : await F.completeObjective(row.id, row.obj);
      return done(r, "questObjective");
    },
    buildFields: (row, kit) => {
      const objs = Q()?.get?.(row.id, { gm: true })?.objectives ?? Q()?.defs?.get?.(row.id)?.objectives ?? [];
      const objSel = objs.length
        ? `<select class="qr-obj">${kit.options(objs.map((o) => [o.id, `${o.id} · ${o.text}`]), row.obj ?? objs[0]?.id)}</select>`
        : `<input type="text" class="qr-obj" value="${kit.escapeHTML(row.obj ?? "")}" placeholder="objective id (o1, get…)" />`;
      return kit.fields(
        kit.field("Quest", questOptions(kit, row.id)),
        kit.field("Objective", objSel),
        kit.field("Do", `<select class="qr-op">${kit.options(OBJ_OPS, row.op ?? "complete")}</select>`),
        kit.field("Amount", kit.numberInput("qr-n", row.n ?? 1, { min: 0, step: 1 })),
        kit.field("Note", "<span>Pick the quest, save, and reopen to get its objectives in a list. When the last needed task is done the quest turns Ready to report (or completes itself, if its quest says so).</span>")
      );
    },
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit), obj: kit.own(rowEl, ".qr-obj")?.value?.trim() ?? "", op: kit.own(rowEl, ".qr-op")?.value ?? "complete", n: kit.readNumber(rowEl, ".qr-n", 1) }),
  });

  R.register({
    type: "questComplete",
    label: "Complete Quest",
    category: "Quest",
    defaultData: { type: "questComplete", id: "", rewards: "auto" },
    summary: (row) => `Complete: ${titleOf(row.id)}${row.rewards === "hold" ? " (rewards held)" : ""}`,
    execute: async (row) => done(await Q().complete(row.id, { rewards: row.rewards === "hold" ? "hold" : "auto" }), "questComplete"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Quest", questOptions(kit, row.id)),
      kit.field("Rewards", `<select class="qr-rw">${kit.options([["auto", "Hand them out now (zenit to the stash, items to the bag)"], ["hold", "Hold them: the GM hands them out from the editor"]], row.rewards ?? "auto")}</select>`),
      kit.field("Note", "<span>Shows the quest-complete banner with what they got. Turns on switch Q_&lt;id&gt;_DONE.</span>")
    ),
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit), rewards: kit.own(rowEl, ".qr-rw")?.value === "hold" ? "hold" : "auto" }),
  });

  R.register({
    type: "questEnd",
    label: "End Quest (fail / missed)",
    category: "Quest",
    defaultData: { type: "questEnd", id: "", how: "fail" },
    summary: (row) => `${row.how === "miss" ? "Missed" : "Failed"}: ${titleOf(row.id)}`,
    execute: async (row) => done(await (row.how === "miss" ? Q().miss(row.id) : Q().fail(row.id)), "questEnd"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Quest", questOptions(kit, row.id)),
      kit.field("How", `<select class="qr-how">${kit.options([["fail", "Failed"], ["miss", "Missed (too late)"]], row.how ?? "fail")}</select>`)
    ),
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit), how: kit.own(rowEl, ".qr-how")?.value === "miss" ? "miss" : "fail" }),
  });

  R.register({
    type: "questShow",
    label: "Show / Hide Quest",
    category: "Quest",
    defaultData: { type: "questShow", id: "", show: "show" },
    summary: (row) => `${row.show === "hide" ? "Hide" : "Show"} quest: ${titleOf(row.id)}`,
    execute: async (row) => done(await (row.show === "hide" ? Q().hide(row.id) : Q().show(row.id)), "questShow"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Quest", questOptions(kit, row.id)),
      kit.field("Players", `<select class="qr-show">${kit.options([["show", "Show it to players"], ["hide", "Hide it from players"]], row.show ?? "show")}</select>`)
    ),
    collectFields: (rowEl, kit) => ({ id: pickId(rowEl, kit), show: kit.own(rowEl, ".qr-show")?.value === "hide" ? "hide" : "show" }),
  });
}

Hooks.once("fuQuestsReady", register);
