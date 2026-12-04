// _deva-polish-1204 — Deva playtest fixes (user go 2026-12-04, items 8–13).
//   8.  Fairy (FeyWndFairyAct01) battle/cut-in art: Spirit Hawk (hunter_falcon) → Sylph_Standard.png
//       (no animated Sylph set: walk/hurt/ko/attack cleared so they fall back to the standard art).
//   9.  Fairy's Flying trait + traits line say "Spirit Hawk"/"hawk" → the Fairy's own text (rule unchanged).
//   10. Fey Light split: Fey Light = heal only, every round; NEW Purifying Glow = remove 1 debuff from the
//       ally with the most debuffs (target_sort most_debuffs, needs code ≥ feat/deva-polish-1204), every round.
//       Both auto-pick → the AI Fairy never prompts the GM.
//   11. NEW universal passive Elusive (world item, folder "Passive Item"): 50% damage from actions that
//       target two or more creatures. The Fairy gets a copy; the old fl_ward row leaves Fey Light.
//       Glimmerwing Robe (+ Passive) text: every copy (world + actors).
//   12. hex-size-support hideBorder = true on every actor prototype token + every placed token.
//   13. Bond typos: Hina "King Gourger", Blanche "King Geoger" → "King Gorger".
// Game CLOSED. Dry run by default; --apply writes (snapshots actors/items/scenes first). Idempotent.
const { openCollection } = require("../lib/db");
const { snapshotCollection } = require("../lib/backup");
const APPLY = process.argv.includes("--apply");

const FAIRY = "FeyWndFairyAct01";
const SYLPH = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Beastiary/Sylph_Standard.png";
const FEY_LIGHT = "FeyWndFeyLight01", GLOW = "FeyWndPurGlow001", ELUSIVE = "ElusivePassive01";
const PASSIVE_FOLDER = "kMUk901tczu8hwhi";
const IMG_GLOW = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/FFXIVIcons%20Battle(PvE)/SGE/pepsis.png";
const IMG_ELUSIVE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Rena/WindSneakerPassive3.png";
const TRAITS = "A tiny forest spirit, playful and quick to mend.";
const ul = (...lines) => `<ul>${lines.map((l) => `<li><p>${l}</p></li>`).join("")}</ul>`;
const TXT_LIGHT = ul("At the end of your summoner's turn, restores <strong>【10 + ½ their level】</strong> HP to the ally with the lowest HP %.");
const TXT_GLOW = ul("At the end of your summoner's turn, removes 1 debuff from the ally with the most debuffs.");
const TXT_ELUSIVE = ul("Takes <strong>50%</strong> damage from actions that target two or more creatures.");
const ROBE_OLD = [
  "<li><p><strong>Fairy</strong>: has <strong>【20 + ½ your level】</strong> HP and takes <strong>50%</strong> damage from multi-target attacks.</p></li>",
  "<li><p><strong>Fairy</strong>: every <strong>2</strong> rounds, removes 1 debuff from an ally instead, if any ally has one.</p></li>",
];
const ROBE_NEW = [
  "<li><p><strong>Fairy</strong>: has <strong>【20 + ½ your level】</strong> HP and <strong>Elusive</strong>.</p></li>",
  "<li><p><strong>Fairy</strong>: at the end of your turn, removes 1 debuff from the ally with the most debuffs.</p></li>",
];
const BONDS = { "King Gourger": "King Gorger", "King Geoger": "King Gorger" };

const log = (m) => console.log(`${APPLY ? "write" : "would"}  ${m}`);
const clone = (o) => JSON.parse(JSON.stringify(o));
const robeText = (s) => (typeof s === "string" && ROBE_OLD.some((o) => s.includes(o))) ? ROBE_OLD.reduce((acc, o, i) => acc.split(o).join(ROBE_NEW[i]), s) : null;

// Fey Light → heal only. Returns the rewritten item, or null if already done.
function splitFeyLight(it) {
  const p = it.system.props;
  const et = Object.values(p.effect_table ?? {}), rc = Object.values(p.reaction_config_table ?? {});
  if (!et.some((r) => /^fl_(clean|dpick|ward)/.test(r?.effect_label ?? "")) && rc.length === 1) return null;
  const keep = ["fl_heal_do", "fl_pick", "fl_heal"].map((l) => et.find((r) => r?.effect_label === l));
  if (keep.some((r) => !r)) throw new Error("Fey Light: heal rows missing");
  const heal = rc.find((r) => r?.reaction_effect_ref === "fl_heal_do");
  if (!heal || heal.reaction_trigger !== "turn_end") throw new Error("Fey Light: heal reaction row missing");
  const out = clone(it);
  Object.assign(out.system.props, {
    description: TXT_LIGHT, skill_description: TXT_LIGHT,
    effect_table: Object.fromEntries(keep.map((r, i) => [String(i), clone(r)])),
    reaction_config_table: { 0: { ...clone(heal), condition_formula: "SUBJECT_IS_MY_SUMMONER == 1" } },
  });
  return out;
}

function makeGlow(feyLightOriginal) {
  const src = clone(feyLightOriginal);
  const et = Object.values(src.system.props.effect_table);
  const dpick = et.find((r) => r?.effect_label === "fl_dpick"), clean = et.find((r) => r?.effect_label === "fl_clean");
  if (!dpick || !clean) throw new Error("Fey Light: cleanse rows missing (already split?)");
  const rcClean = Object.values(src.system.props.reaction_config_table).find((r) => r?.reaction_effect_ref === "fl_clean_do");
  src._id = GLOW; src.name = "Purifying Glow"; src.img = IMG_GLOW;
  delete src._stats; src.flags = { "custom-system-builder": src.flags?.["custom-system-builder"] ?? {} };
  src.sort = (src.sort ?? 0) + 1;
  Object.assign(src.system.props, {
    name: "Purifying Glow", id: GLOW, uuid: `Item.${GLOW}`, img: IMG_GLOW,
    description: TXT_GLOW, skill_description: TXT_GLOW,
    effect_table: {
      0: { effect_kind: "chain", effect_label: "pg_do", chain_steps: "pg_pick, pg_clean" },
      1: { ...clone(dpick), effect_label: "pg_pick", target_sort: "most_debuffs" },
      2: { ...clone(clean), effect_label: "pg_clean", target_ref: "pg_pick" },
    },
    reaction_config_table: { 0: { ...clone(rcClean), reaction_effect_ref: "pg_do", condition_formula: "SUBJECT_IS_MY_SUMMONER == 1 && ANY_ALLY_HAS_DEBUFF == 1" } },
  });
  return src;
}

function makeElusive(feyLightOriginal, { world }) {
  const src = clone(feyLightOriginal);
  const ward = Object.values(src.system.props.effect_table).find((r) => r?.effect_label === "fl_ward");
  const rcWard = Object.values(src.system.props.reaction_config_table).find((r) => r?.reaction_effect_ref === "fl_ward");
  if (!ward || !rcWard) throw new Error("Fey Light: fl_ward rows missing");
  src._id = ELUSIVE; src.name = "Elusive"; src.img = IMG_ELUSIVE; delete src._stats;
  src.flags = { "custom-system-builder": src.flags?.["custom-system-builder"] ?? {} };
  src.folder = world ? PASSIVE_FOLDER : null; src.sort = (src.sort ?? 0) + 2;
  if (world) src.ownership = { default: 0 };
  Object.assign(src.system.props, {
    name: "Elusive", id: ELUSIVE, uuid: `Item.${ELUSIVE}`, img: IMG_ELUSIVE,
    description: TXT_ELUSIVE, skill_description: TXT_ELUSIVE,
    effect_table: { 0: { ...clone(ward), effect_label: "el_ward" } },
    reaction_config_table: { 0: { ...clone(rcWard), reaction_effect_ref: "el_ward" } },
  });
  return src;
}

(async () => {
  if (APPLY) for (const c of ["actors", "items", "scenes"]) console.log("snapshot", snapshotCollection(c));
  const writes = [];   // [collection, key, doc]
  // ── actors ──
  const A = await openCollection("actors");
  try {
    const flKey = `!actors.items!${FAIRY}.${FEY_LIGHT}`;
    const fl = await A.get(flKey);
    const glowKey = `!actors.items!${FAIRY}.${GLOW}`, elKey = `!actors.items!${FAIRY}.${ELUSIVE}`;
    const has = async (k) => !!(await A.get(k).catch(() => undefined));
    let elusiveWorld = null; let borders = 0;
    if (!(await has(glowKey))) { writes.push(["actors", glowKey, makeGlow(fl)]); log("Fairy: + Purifying Glow"); }
    if (!(await has(elKey))) { const e = makeElusive(fl, { world: false }); writes.push(["actors", elKey, e]); log("Fairy: + Elusive"); }
    // Second run: Fey Light no longer carries fl_ward; the Fairy's Elusive copy is the source.
    elusiveWorld = (await has(elKey)) ? { ...clone(await A.get(elKey)), folder: PASSIVE_FOLDER, ownership: { default: 0 } } : makeElusive(fl, { world: true });
    const flNew = splitFeyLight(fl);
    if (flNew) { writes.push(["actors", flKey, flNew]); log("Fairy: Fey Light → heal only, every round"); }

    const flyKey = `!actors.items!${FAIRY}.HkWdHawkFlight01`;
    const fly = await A.get(flyKey);
    if (/Spirit Hawk/.test(fly.system.props.description + fly.system.props.skill_description)) {
      for (const f of ["description", "skill_description"]) fly.system.props[f] = String(fly.system.props[f]).split("The Spirit Hawk").join("The Fairy");
      if (/Hawk/i.test(fly.system.props.description)) throw new Error("Flying text still mentions a hawk");
      writes.push(["actors", flyKey, fly]); log("Fairy: Flying text → The Fairy");
    }

    for await (const [k, v] of A.iterator()) {
      if (k.startsWith("!actors!")) {
        let changed = false; const notes = [];
        if (v.prototypeToken && v.prototypeToken.flags?.["hex-size-support"]?.hideBorder !== true) {
          v.prototypeToken.flags = v.prototypeToken.flags ?? {};
          v.prototypeToken.flags["hex-size-support"] = { ...(v.prototypeToken.flags["hex-size-support"] ?? {}), hideBorder: true };
          changed = true; notes.push("hideBorder"); borders++;
        }
        const p = v.system?.props ?? {};
        // Sheet mirrors of equipped gear text (armor_details, itemContainerN.<id>.armor_description).
        const mirror = (o) => { for (const [mk, mv] of Object.entries(o ?? {})) { if (typeof mv === "string") { const n = robeText(mv); if (n) { o[mk] = n; notes.push(`robe mirror ${mk}`); changed = true; } } else if (mv && typeof mv === "object") mirror(mv); } };
        mirror(p);
        for (const [pk, pv] of Object.entries(p)) if (typeof pv === "string" && BONDS[pv]) { notes.push(`${pk} ${pv} → ${BONDS[pv]}`); p[pk] = BONDS[pv]; changed = true; }
        if (v._id === FAIRY) {
          for (const [pk, pv] of Object.entries(p)) {
            if (typeof pv !== "string" || !pv.includes("hunter_falcon")) continue;
            p[pk] = /^(img|sprite_battle|sprite_standard|cut_in_.*)$/.test(pk) ? SYLPH : "";
            notes.push(`${pk} → ${p[pk] ? "Sylph" : "(blank)"}`); changed = true;
          }
          if (p.traits !== TRAITS) { p.traits = TRAITS; notes.push("traits"); changed = true; }
          const ids = new Set(v.items ?? []);
          for (const id of [GLOW, ELUSIVE]) if (!ids.has(id)) { v.items.push(id); notes.push(`items += ${id}`); changed = true; }
        }
        if (changed) { writes.push(["actors", k, v]); if (notes.some((n) => n !== "hideBorder")) log(`${v.name}: ${notes.join(", ")}`); }
      } else if (k.startsWith("!actors.items!")) {
        let changed = false;
        for (const f of ["description", "skill_description"]) { const n = robeText(v.system?.props?.[f]); if (n) { v.system.props[f] = n; changed = true; } }
        if (changed) { writes.push(["actors", k, v]); log(`robe text: ${k} ${v.name}`); }
      }
    }
    console.log(`  actor prototypes needing hideBorder: ${borders}`);
    // ── items ──
    const I = await openCollection("items");
    try {
      const wk = `!items!${ELUSIVE}`;
      const hasW = !!(await I.get(wk).catch(() => undefined));
      if (!hasW) { writes.push(["items", wk, elusiveWorld]); log("world item: + Elusive (folder Passive Item)"); }
      for await (const [k, v] of I.iterator()) {
        if (!k.startsWith("!items!")) continue;
        let changed = false;
        for (const f of ["description", "skill_description"]) { const n = robeText(v.system?.props?.[f]); if (n) { v.system.props[f] = n; changed = true; } }
        if (changed) { writes.push(["items", k, v]); log(`robe text: ${k} ${v.name}`); }
        const s = JSON.stringify(v.system?.props ?? {});
        if (/Fairy/.test(s) && /multi-target|every <strong>2<\/strong> rounds/.test(s) && !changed) console.log(`  NOTE other Fairy text: ${k} ${v.name}`);
      }
      // ── scenes ──
      const S = await openCollection("scenes");
      try {
        for await (const [k, v] of S.iterator()) {
          if (!k.startsWith("!scenes.tokens!") || v.flags?.["hex-size-support"]?.hideBorder === true) continue;
          v.flags = v.flags ?? {}; v.flags["hex-size-support"] = { ...(v.flags["hex-size-support"] ?? {}), hideBorder: true };
          writes.push(["scenes", k, v]); log(`token hideBorder: ${k} ${v.name}`);
        }
        console.log(`${writes.length} document(s) to write`);
        if (!APPLY) return;
        const dbs = { actors: A, items: I, scenes: S };
        for (const [c, k, d] of writes) await dbs[c].put(k, d);
        // read-back
        const flB = (await A.get(flKey)).system.props;
        const gB = (await A.get(glowKey)).system.props, eB = (await A.get(elKey)).system.props;
        const ok = Object.keys(flB.effect_table).length === 3 && Object.keys(flB.reaction_config_table).length === 1
          && gB.effect_table[1].target_sort === "most_debuffs" && eB.reaction_config_table[0].condition_formula === "ACTION_TARGET_COUNT >= 2"
          && (await A.get(`!actors!${FAIRY}`)).items.includes(GLOW) && (await I.get(wk)).name === "Elusive";
        if (!ok) throw new Error("read-back failed");
        console.log("done, read-back ok");
      } finally { await S.close(); }
    } finally { await I.close(); }
  } finally { await A.close(); }
})().catch((e) => { console.error(e.stack ?? e.message); process.exit(1); });
