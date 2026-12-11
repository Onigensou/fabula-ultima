/**
 * [ONI] Event System — Play Skill Animation
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-skill-anim.js
 *
 * What this does:
 * - Registers the "Play Skill Animation" event action: a token on the map
 *   plays one of its skills' battle animation (the one authored on the skill,
 *   the same the Battle Director plays) at a target, outside battle. First use:
 *   Roo's Chef's Knife in the Sealed Cavern's "A Lantern in the Gas".
 *
 * How it fits together:
 * - The GM runs it through the Battle Director's own player
 *   (battle-director/director-animation.js playSkillAnimation), which sends the
 *   script to every client. That file is an ES module, so this classic script
 *   imports it at run time.
 * - The skill is found by name on the caster's actor (or given as a UUID).
 * - "Continue at the hit": the event goes on at the animation's damage moment,
 *   so a Deal Damage row right after lands on the impact frame, as in battle.
 *   "Wait for the end": the whole animation. "Don't wait": straight on.
 * - Target "the party": each member's own sprite when the party is spread out
 *   on the map (Spread Party), else the party token.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-flow.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsSkillAnim]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsSkillAnim?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  if (!Logic || !EventRegistry) {
    console.error(INSTALL_TAG, "Missing Logic or EventRegistry. Check load order.");
    return;
  }

  const TYPE = "playSkillAnimation";
  const MOD_ID = "fabula-ultima-companion";
  const ANIM_URL = `/modules/${MOD_ID}/scripts/battle-director/director-animation.js`;
  const END_CAP_MS = 45000;

  const TARGETS = [
    ["party", "The party"],
    ["token", "A named token"],
    ["none", "Nobody (the caster alone)"]
  ];
  const WAITS = [
    ["hit", "Continue at the hit"],
    ["end", "Wait for the end"],
    ["none", "Don't wait"]
  ];
  const pick = (list, value, fallback) => (list.some(([key]) => key === value) ? value : fallback);

  const norm = (s) => String(s ?? "").trim().toLowerCase();

  function tokensNamed(scene, name) {
    const wanted = norm(name);
    if (!wanted) return [];
    return (scene?.tokens?.contents ?? []).filter(t => norm(t.name) === wanted || norm(t.actor?.name) === wanted);
  }

  // The skill: a UUID as written, else an item of that name on the caster's actor.
  async function findSkill(row, casterDoc) {
    const raw = String(row?.skill ?? "").trim();
    if (!raw) return null;
    if (/^(Actor|Item|Compendium|Scene)\./.test(raw)) {
      try { return await fromUuid(raw); } catch (_) { return null; }
    }
    const items = (casterDoc?.actor?.items?.contents ?? []).filter(i => norm(i.name) === norm(raw));
    // A weapon and its skill can share a name (Roo's Chef's Knife): the one with an animation wins.
    return items.find(i => String(i.system?.props?.animation_script ?? "").trim()) ?? items[0] ?? null;
  }

  // Who it is aimed at, as token documents.
  function targetDocs(row, scene, context) {
    const kind = pick(TARGETS, row?.target, "party");
    if (kind === "none") return [];
    if (kind === "token") return String(row?.targetName ?? "").split(",").flatMap(n => tokensNamed(scene, n)).filter(t => !t.hidden);
    const copies = (scene?.tokens?.contents ?? []).filter(t => t.getFlag?.(MOD_ID, "spreadParty")?.party && !t.hidden);
    if (copies.length) return copies;
    const party = scene?.tokens?.get?.(context?.tokenId);
    return party ? [party] : [];
  }

  let importer = (url) => import(url);

  async function execute(row, context) {
    const scene = canvas?.scene;
    const caster = tokensNamed(scene, row?.caster)[0] ?? null;
    if (!caster) {
      console.warn(INSTALL_TAG, `Play Skill Animation: no token "${row?.caster}" on this scene; passed over.`);
      return { ok: false, type: TYPE, reason: "noCaster" };
    }
    const skill = await findSkill(row, caster);
    if (!skill) {
      console.warn(INSTALL_TAG, `Play Skill Animation: "${caster.name}" has no skill "${row?.skill}"; passed over.`);
      return { ok: false, type: TYPE, reason: "noSkill" };
    }
    const targets = targetDocs(row, scene, context);
    let mod;
    try { mod = await importer(ANIM_URL); }
    catch (e) { console.warn(INSTALL_TAG, "Battle animation player missing.", e); return { ok: false, type: TYPE, reason: "noPlayer" }; }

    const variant = String(row?.variant ?? "").trim() || null;
    const play = mod.playSkillAnimation({
      skillUuid: skill.uuid,
      casterTokenUuid: caster.uuid,
      targetTokenUuids: targets.map(t => t.uuid),
      variant
    });
    const wait = pick(WAITS, row?.wait, "hit");
    if (wait === "none") {
      play.catch(e => console.warn(INSTALL_TAG, "Skill animation failed.", e));
      return { ok: true, type: TYPE, skill: skill.name, targets: targets.length };
    }
    let r;
    try { r = await play; }
    catch (e) { console.warn(INSTALL_TAG, "Skill animation failed.", e); return { ok: false, type: TYPE, reason: "threw" }; }
    if (!r?.played) {
      console.warn(INSTALL_TAG, `Play Skill Animation: "${skill.name}" has no animation (${r?.reason ?? "?"}).`);
      return { ok: false, type: TYPE, reason: r?.reason ?? "notPlayed" };
    }
    if (wait === "end" && r.endPromise) {
      await Promise.race([r.endPromise, new Promise(res => setTimeout(res, END_CAP_MS))]);
    }
    return { ok: true, type: TYPE, skill: skill.name, targets: targets.length };
  }

  EventRegistry.register({
    type: TYPE,
    label: "Play Skill Animation",
    category: "Token",
    defaultData: { type: TYPE, caster: "", skill: "", target: "party", targetName: "", variant: "", wait: "hit" },
    summary: (row) => `${row?.caster || "(no caster)"}: ${row?.skill || "(no skill)"} → ${
      pick(TARGETS, row?.target, "party") === "token" ? (row?.targetName || "(no token)") : pick(TARGETS, row?.target, "party") === "none" ? "nobody" : "the party"}`.slice(0, 60),
    execute,
    buildFields: (row, kit) => {
      const body = kit.fields(
        kit.field("Caster", `<input type="text" class="oni-ska-caster oni-grow" value="${kit.escapeHTML(row.caster ?? "")}" placeholder="Name of a token on this scene, e.g. Roo" />`),
        kit.field("Skill", `<input type="text" class="oni-ska-skill oni-grow" value="${kit.escapeHTML(row.skill ?? "")}" placeholder="A skill on the caster's sheet, e.g. Chef's Knife (or a UUID)" />`,
          "Plays the battle animation authored on that skill. Nothing is rolled and no damage is dealt: add a Deal Damage row after it."),
        kit.field("Aimed at", `<div class="oni-event-inline-row">
            <select class="oni-ska-target">${kit.options(TARGETS, pick(TARGETS, row.target, "party"))}</select>
            <input type="text" class="oni-ska-target-name oni-grow" value="${kit.escapeHTML(row.targetName ?? "")}" placeholder="Token name(s), comma separated" />
          </div>`, "The party: each member's own sprite when spread out on the map, else the party token."),
        kit.field("Take", `<input type="text" class="oni-ska-variant" value="${kit.escapeHTML(row.variant ?? "")}" placeholder="default" />`,
          "Only for a skill whose script has several takes (the #variant of a play_animation row)."),
        kit.field("Then", `<select class="oni-ska-wait">${kit.options(WAITS, pick(WAITS, row.wait, "hit"))}</select>`,
          "Continue at the hit: the next row starts at the damage moment, so a Deal Damage after it lands on impact.")
      );
      const targetEl = body.querySelector(".oni-ska-target");
      const sync = () => { body.querySelector(".oni-ska-target-name").hidden = targetEl.value !== "token"; };
      targetEl.addEventListener("change", sync);
      sync();
      return body;
    },
    collectFields: (rowEl, kit) => ({
      caster: kit.readText(rowEl, ".oni-ska-caster", "").trim(),
      skill: kit.readText(rowEl, ".oni-ska-skill", "").trim(),
      target: pick(TARGETS, kit.readText(rowEl, ".oni-ska-target", "party"), "party"),
      targetName: kit.readText(rowEl, ".oni-ska-target-name", "").trim(),
      variant: kit.readText(rowEl, ".oni-ska-variant", "").trim(),
      wait: pick(WAITS, kit.readText(rowEl, ".oni-ska-wait", "hit"), "hit")
    })
  });

  window.oni.EventSystem.RowsSkillAnim = {
    installed: true,
    // For tests.
    findSkill, targetDocs, execute,
    _setImporter: (fn) => { importer = fn; }
  };
  console.debug(INSTALL_TAG, "Installed.");
})();
