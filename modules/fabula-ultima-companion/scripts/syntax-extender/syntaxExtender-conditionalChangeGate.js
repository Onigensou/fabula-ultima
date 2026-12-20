/*:
 * @target Foundry VTT v12
 * @plugindesc [ONI] Adds conditional Active Effect change gates like aeWhen("Crisis", "RS").
 *
 * File:
 * modules/fabula-ultima-companion/scripts/syntaxExtender-conditionalChangeGate.js
 *
 * Version:
 * 6.0.0-apply-transform-source-fallback-2026-05-05
 *
 * What this script does:
 * - Allows Active Effect values like aeWhen("Crisis", "RS").
 * - If the condition is true, the real value is applied.
 * - If the condition is false, the change value becomes the actor's source/base value for that key.
 *
 * Recognized helpers:
 *   aeWhen(status_or_crisis, value)        — status effect on bearer (Crisis is special)
 *   aeUuidWhen(effect_uuid, value)         — specific effect by uuid
 *   aeStatusWhen(status_id, value)         — specific status id
 *   aeEquippedWhen(types, value)           — fires if ANY of comma-separated types are equipped
 *   aeNotEquippedWhen(types, value)        — fires if NONE of comma-separated types are equipped
 *                                            (gear-restricted passives: Dodge etc.)
 *   aeAffinityFloor(value)                 — single-arg. ALWAYS sets a value on an
 *                                            affinity_N key, but preserves the actor's
 *                                            current value if it's already "IM" or "AB"
 *                                            (so Bodyguard's RS-grant can't downgrade
 *                                            an Immune/Absorb ally). Use with mode 5
 *                                            (OVERRIDE) on affinity_1..affinity_9.
 *   aeAffinityStep(n)                      — single-arg. STEPS the affinity_N key being
 *                                            patched n rungs along the ladder
 *                                            VU < NA < RS < IM < AB, from whatever the
 *                                            bearer currently has (base + earlier AEs),
 *                                            clamped at both ends. "-1" = "reduce the
 *                                            target's resistance to that element by one
 *                                            level" (RS→NA, NA→VU, IM→RS); "+1" is the
 *                                            symmetric buff. Use with mode 5 (OVERRIDE).
 *                                            Unlike aeAffinityFloor it is relative, so it
 *                                            never needs to know the bearer's affinity
 *                                            at authoring time.
 *   aeAffinityCap(value)                   — single-arg. CAPS the affinity_N key being
 *                                            patched at `value` on the same ladder:
 *                                            anything above it drops to it, anything at
 *                                            or below it is kept. aeAffinityCap("NA") =
 *                                            "resistance reduced to Neutral" (AB/IM/RS→NA,
 *                                            NA and VU untouched) — the Anomaly status.
 *   aeAffinityStrip(value)                 — single-arg. REMOVES one affinity grade: when
 *                                            the resolved grants come to `value` (only "RS"
 *                                            today) it becomes NA; anything else is kept.
 *                                            The Chanter's Haunting tone: "loses Resistance
 *                                            (if they have it)" — IM / AB / VU untouched.
 *   aeAffinityBreak(value)                 — single-arg. A grade of VU, NA or RS becomes
 *                                            `value`; IM and AB are kept.
 *                                            aeAffinityBreak("VU") = "becomes Vulnerable,
 *                                            unless Immune or Absorbing". Judged on the
 *                                            FINISHED grade: after every grant, strip, step
 *                                            and cap, so a resistance buff can't cancel it
 *                                            and an IM lowered to RS / NA by another effect
 *                                            is broken too. Only aeAffinityLock beats it.
 *                                            Use with mode 5 (OVERRIDE).
 *
 *   aeChargesWhen("key>=n", value)       — active while the bearer has an effect whose charge counter
 *                                            (flags.fabula-ultima-companion.chargeKey = key) holds n+ charges
 *                                            (Grave Points: aeChargesWhen("grave>=1", "IM")).
 *   aeAffinityLock("key>=n", value)       — affinity_N only (mode 5): while the charge test passes, the key
 *                                            IS value: it beats every grant, step, cap and the native value
 *                                            (Pulse of the Maggots: "overwrite any other Affinity, cannot be
 *                                            altered"). Inactive = grants nothing.
 *   aeAttrCap(prop)                        — single-arg. CAPS the attribute number being
 *                                            patched (dex_current) at another prop of the
 *                                            same actor (dex_base): Symbol of Binding.
 *
 * Equipment type tokens (for aeEquippedWhen / aeNotEquippedWhen):
 *   shield         → item.props.item_type === "shield"
 *   armor          → item.props.item_type === "armor"
 *   martial_armor  → item.props.item_type === "armor" AND props.isMartial truthy
 *   weapon         → item.props.item_type === "weapon"
 *
 * Example for Dodge ("As long as you have no shields and no martial armor equipped,
 * Defense += SL"):
 *   { key: "bonus_defense", value: 'aeNotEquippedWhen("shield,martial_armor", "${level}$")', mode: 2 }
 *
 * Why V6:
 * - Patching ActiveEffect.apply is the path that actually affects CSB's final applied value.
 * - Returning null can break CustomActor recalculation.
 * - Changing the key to a dummy flag does not work because CSB still applies the result to the original key.
 * - So false gates now transform the value to the actor's base/source value, usually "NA" for affinities.
 */

(() => {
  "use strict";

  const MODULE_ID = "fabula-ultima-companion";
  const TAG = "[ONI][AE-Gate]";
  const TRACE_TAG = "[ONI][AE-Gate][TRACE]";
  const VERSION = "6.6.0-affinity-ladder-2026-11-26";

  const HELPERS = ["aeWhen", "aeUuidWhen", "aeStatusWhen", "aeEquippedWhen", "aeNotEquippedWhen", "aeSlotEquippedWhen", "aeAffinityFloor", "aeAffinityStep", "aeAffinityCap", "aeAffinityStrip", "aeAffinityBreak", "aeSceneSpellWhen", "aeClassCount", "aeBuffDebuffWhen", "aeAttrCap", "aeChargesWhen", "aeAffinityLock"];

  const PATCH_FLAGS = {
    actorPatched: "__oniAeConditionalGateActorPatched",
    actorOriginal: "__oniAeConditionalGateOriginalActorApply",
    actorVersion: "__oniAeConditionalGateActorPatchVersion",

    effectPatched: "__oniAeConditionalGateApplyPatched",
    effectOriginal: "__oniAeConditionalGateOriginalApply",
    effectVersion: "__oniAeConditionalGateApplyPatchVersion"
  };

  const DEFAULT_TRACE_KEYS = [
    "defense",
    "magic_defense",

    "base_defense",
    "bonus_defense",
    "override_defense",

    "base_magic_defense",
    "bonus_magic_defense",
    "override_magic_defense",

    "affinity_4",
    "affinity_9",

    "current_hp",
    "max_hp"
  ];

  const state = {
    settingsRegistered: false,
    debug: false,

    actorPatched: false,
    actorPatchTarget: null,
    actorPatchMode: null,

    effectPatched: false,
    effectPatchTarget: null,
    effectPatchMode: null,

    actorGuard: new WeakSet(),
    actorCache: new WeakMap(),
    actorPass: new WeakMap(),

    trace: {
      enabled: false,
      actorName: "Hina",
      maxEvents: 1500,
      seq: 0,
      events: [],
      keys: [...DEFAULT_TRACE_KEYS]
    }
  };

  // ------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------

  const settingDefs = {
    enabled: {
      name: "Enable AE Conditional Change Gate",
      hint: "Allows Active Effect changes like aeWhen(\"Crisis\", \"RS\") to conditionally apply.",
      scope: "world",
      config: true,
      type: Boolean,
      default: true
    },

    debug: {
      name: "AE Conditional Gate Debug Logs",
      hint: "Prints detailed logs when aeWhen / aeUuidWhen / aeStatusWhen are evaluated.",
      scope: "client",
      config: true,
      type: Boolean,
      default: false
    },

    useLibWrapper: {
      name: "AE Conditional Gate Prefer libWrapper",
      hint: "Usually leave this OFF. Direct patching is easier to inspect/debug for this script.",
      scope: "world",
      config: true,
      type: Boolean,
      default: false
    }
  };

  function registerSettings() {
    if (state.settingsRegistered) return;

    for (const [key, data] of Object.entries(settingDefs)) {
      try {
        game.settings.register(MODULE_ID, `activeEffectConditionalGate.${key}`, data);
      } catch (_err) {}
    }

    state.settingsRegistered = true;
  }

  // settings.get builds a Setting document per call, and these are read for every Active Effect
  // change applied: remember a value until the current task ends.
  const settingMemo = new Map();
  function getSetting(key, fallback = undefined) {
    if (settingMemo.has(key)) return settingMemo.get(key);
    try {
      const value = game.settings.get(MODULE_ID, `activeEffectConditionalGate.${key}`);
      if (!settingMemo.size) queueMicrotask(() => settingMemo.clear());
      settingMemo.set(key, value);
      return value;
    } catch (_err) {
      return fallback ?? settingDefs[key]?.default;
    }
  }

  async function setSetting(key, value) {
    settingMemo.delete(key);
    try {
      await game.settings.set(MODULE_ID, `activeEffectConditionalGate.${key}`, value);
    } catch (_err) {}
  }

  const isEnabled = () => !!getSetting("enabled", true);
  const isDebug = () => !!state.debug || !!getSetting("debug", false);
  const preferLibWrapper = () => !!getSetting("useLibWrapper", false);

  const log = (...args) => {
    if (isDebug()) console.log(TAG, ...args);
  };

  const warn = (...args) => {
    console.warn(TAG, ...args);
  };

  // ------------------------------------------------------------
  // Utilities
  // ------------------------------------------------------------

  function normalize(value) {
    return String(value ?? "").trim().toLowerCase();
  }

  function isActorDocument(doc) {
    return doc?.documentName === "Actor" || doc?.constructor?.name === "Actor";
  }

  function safeArrayFrom(value) {
    if (!value) return [];

    try {
      if (globalThis.Collection && value instanceof Collection) {
        return Array.from(value.values());
      }

      if (typeof value.values === "function") {
        return Array.from(value.values());
      }

      if (Array.isArray(value)) return value;

      if (Symbol.iterator in Object(value) && typeof value !== "string") {
        return Array.from(value);
      }
    } catch (_err) {}

    return [];
  }

  function clone(value) {
    try {
      if (foundry?.utils?.deepClone) return foundry.utils.deepClone(value);
    } catch (_err) {}

    try {
      return structuredClone(value);
    } catch (_err) {}

    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_err) {}

    if (Array.isArray(value)) return [...value];
    if (value && typeof value === "object") return { ...value };
    return value;
  }

  function stringifyActiveEffectValue(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);

    try {
      return JSON.stringify(value);
    } catch (_err) {
      return String(value);
    }
  }

  function isEffectUsable(effect) {
    if (!effect) return false;
    if (effect.disabled) return false;
    if (effect.isSuppressed) return false;
    return true;
  }

  function hasGateSyntax(value) {
    return typeof value === "string"
      && /\b(?:aeWhen|aeUuidWhen|aeStatusWhen|aeEquippedWhen|aeNotEquippedWhen|aeSlotEquippedWhen|aeAffinityFloor|aeAffinityStep|aeAffinityCap|aeAffinityStrip|aeAffinityBreak|aeSceneSpellWhen|aeClassCount|aeBuffDebuffWhen|aeAttrCap|aeChargesWhen|aeAffinityLock)\s*\(/i.test(value);
  }

  // Does the actor have any equipped item matching the requested type
  // tokens? Token grammar mirrors the director-side `HAS_SHIELD` /
  // `HAS_MARTIAL_ARMOR` formulas in skill-formulas.js so authoring stays
  // consistent across the two layers:
  //
  //   "shield"         → item_type === "shield"
  //   "armor"          → item_type === "armor"
  //   "martial_armor"  → item_type === "armor" AND props.isMartial truthy
  //   "weapon"         → item_type === "weapon"
  //
  // Multiple tokens may be comma-separated; the function returns true
  // on the FIRST equipped match. Unknown tokens silently miss (no
  // throw — keeps a stale formula from breaking the entire AE chain).
  // Slot-aware "X equipped in slot Y" check. Reads the CSB actor props
  // that equipment-swap.js stamps deterministically:
  //   main_hand / off_hand → equipped item name in that slot ("" = unarmed)
  //   main_attrib_1 / off_attrib_1 → "SHI" when slot holds a shield
  // RAW use case: Hoplite ("weapon in main AND shield in off"); pays
  // forward to any future slot-specific rule.
  function isSlotEquipped(actor, slot, type) {
    const props = actor?.system?.props ?? {};
    const handName = slot === "main"
      ? String(props.main_hand ?? "").trim()
      : slot === "off"
        ? String(props.off_hand ?? "").trim()
        : "";
    if (!handName) return false;
    const attr = slot === "main" ? props.main_attrib_1 : props.off_attrib_1;
    const isShield = String(attr ?? "").trim().toUpperCase() === "SHI";
    const t = String(type ?? "").trim().toLowerCase();
    if (t === "shield") return isShield;
    if (t === "weapon") return !isShield;
    if (t === "any") return true;
    return false;
  }

  // Evaluate a slot-spec string. Grammar:
  //   "main:weapon"            → main hand has a weapon
  //   "off:shield"             → off hand has a shield
  //   "main:weapon&off:shield" → BOTH (AND)
  //   "main:weapon,off:shield" → EITHER (OR)
  // First separator wins (AND if `&` appears, else OR with `,`).
  function isSlotSpecActive(actor, spec) {
    const trimmed = String(spec ?? "").trim();
    if (!trimmed) return false;
    const isAnd = trimmed.includes("&");
    const sep = isAnd ? "&" : ",";
    const parts = trimmed.split(sep).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return false;
    const results = parts.map(part => {
      const [slot, type] = part.split(":").map(s => s.trim());
      return isSlotEquipped(actor, String(slot ?? "").toLowerCase(), type);
    });
    return isAnd ? results.every(Boolean) : results.some(Boolean);
  }

  // Weapon CATEGORY tokens (2026-11-22, Blade Adept): "dagger" = an equipped weapon of that category, "melee_dagger" /
  // "ranged_bow" = of that range + category. A weapon also counts as every category a live `weapon_category_alias`
  // AE change gives it ("melee_dagger: brawling, sword, thrown"). Same rule as battle-director/weapon-alias.js — this
  // classic script cannot import it, so the parse below is a copy: keep the two in step.
  function weaponAliasCategories(actor, fam, range) {
    const extra = [];
    for (const ae of (actor?.appliedEffects ?? actor?.effects?.contents ?? [])) {
      if (!ae || ae.disabled) continue;
      const item = ae.parent?.documentName === "Item" ? ae.parent : null;
      const itype = String(item?.system?.props?.item_type ?? "").toLowerCase();
      if (["accessory", "armor", "weapon", "shield"].includes(itype) && item?.system?.props?.isEquipped !== true) continue;
      for (const ch of (ae.changes ?? [])) {
        if (ch?.key !== "weapon_category_alias") continue;
        for (const part of String(ch.value ?? "").split(";")) {
          const i = part.indexOf(":"); if (i < 0) continue;
          const src = part.slice(0, i).trim().toLowerCase().replace(/\s+/g, "_");
          if (src !== fam && src !== range + "_" + fam) continue;
          extra.push(...part.slice(i + 1).split(/[\s,]+/).map(s => s.trim().toLowerCase()).filter(Boolean));
        }
      }
    }
    return extra;
  }
  function weaponMatchesToken(actor, item, tok) {
    const p = item?.system?.props ?? {};
    const forms = item?.flags?.[MODULE_ID]?.weaponForms, fi = Number(item?.flags?.[MODULE_ID]?.activeForm ?? 0) || 0;
    const form = Array.isArray(forms) && fi > 0 ? (forms[fi] ?? {}) : {};
    const override = String(item?.flags?.[MODULE_ID]?.weaponTypeOverride ?? "").trim().toLowerCase();
    const fam = override || String(form.weapon_type || p.category || p.weapon_type || "").trim().toLowerCase();
    const range = String(form.weapon_range || p.weapon_range || "").trim().toLowerCase();
    if (!fam) return false;
    const cats = [fam, ...weaponAliasCategories(actor, fam, range)];
    const us = tok.indexOf("_");
    if (us > 0 && (tok.startsWith("melee_") || tok.startsWith("ranged_"))) return tok.slice(0, us) === range && cats.includes(tok.slice(us + 1));
    return cats.includes(tok);
  }

  function hasAnyItemTypeEquipped(actor, typeListStr) {
    if (!actor?.items?.contents) return false;
    const wanted = String(typeListStr ?? "")
      .split(/[,;]/g).map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!wanted.length) return false;
    for (const it of actor.items.contents) {
      // CSB stores isEquipped at system.props.isEquipped (NOT
      // system.isEquipped — that path stays undefined on CSB items).
      // Verified live 2026-06-01 by inspecting Blanche's Ignis Shield
      // post-update via both paths.
      const p = it.system?.props ?? {};
      if (!p.isEquipped) continue;
      const itemType = String(p.item_type ?? "").trim().toLowerCase();
      const isMartial = !!p.isMartial;
      for (const tok of wanted) {
        if (tok === "shield" && itemType === "shield") return true;
        if (tok === "armor"  && itemType === "armor")  return true;
        if (tok === "weapon" && itemType === "weapon") return true;
        if (tok === "martial_armor" && itemType === "armor" && isMartial) return true;
        if (itemType === "weapon" && !["shield", "armor", "weapon", "martial_armor"].includes(tok) && weaponMatchesToken(actor, it, tok)) return true;
      }
    }
    return false;
  }

  function resolveActorFromEffect(effect, explicitActor = null) {
    if (isActorDocument(explicitActor)) return explicitActor;
    if (explicitActor?.actor && isActorDocument(explicitActor.actor)) return explicitActor.actor;

    let parent = effect?.parent ?? null;

    for (let i = 0; parent && i < 10; i++) {
      if (isActorDocument(parent)) return parent;
      if (parent.actor && isActorDocument(parent.actor)) return parent.actor;
      parent = parent.parent ?? null;
    }

    return null;
  }

  function collectActorEffects(actor) {
    const results = [];
    const seenObjects = new WeakSet();
    const seenIds = new Set();

    const add = (effect, source = "unknown") => {
      if (!effect) return;

      if (typeof effect === "object") {
        if (seenObjects.has(effect)) return;
        seenObjects.add(effect);
      }

      const id =
        effect.uuid ??
        effect.id ??
        effect._id ??
        effect?.flags?.core?.sourceId ??
        null;

      if (id) {
        const fullId = `${source}:${id}`;
        if (seenIds.has(fullId)) return;
        seenIds.add(fullId);
      }

      try {
        if (!effect.__oniAeGateSource) {
          Object.defineProperty(effect, "__oniAeGateSource", {
            configurable: true,
            enumerable: false,
            writable: true,
            value: source
          });
        }
      } catch (_err) {}

      results.push(effect);
    };

    try {
      if (typeof actor?.allApplicableEffects === "function") {
        for (const effect of safeArrayFrom(actor.allApplicableEffects())) {
          add(effect, "actor.allApplicableEffects()");
        }
      }
    } catch (err) {
      console.warn(TAG, "collectActorEffects: actor.allApplicableEffects() failed.", err);
    }

    for (const effect of safeArrayFrom(actor?.effects)) {
      add(effect, "actor.effects");
    }

    try {
      for (const effect of safeArrayFrom(actor?.temporaryEffects)) {
        add(effect, "actor.temporaryEffects");
      }
    } catch (_err) {}

    for (const item of safeArrayFrom(actor?.items)) {
      const itemName = item?.name ?? "Item";

      for (const effect of safeArrayFrom(item?.effects)) {
        add(effect, `item.effects:${itemName}`);
      }

      try {
        if (typeof item?.transferredEffects === "function") {
          for (const effect of safeArrayFrom(item.transferredEffects())) {
            add(effect, `item.transferredEffects():${itemName}`);
          }
        }
      } catch (_err) {}
    }

    return results.filter(isEffectUsable);
  }

  // Every gate asks for the actor's condition effects (hasEffect, Crisis...). They cannot change
  // during one prepare of that actor (csb-derivation-perf.js opens __fuActorPrepScope around it),
  // so collect them once per prepare there; outside a prepare, every time as before.
  function collectActorConditionEffects(actor) {
    const scope = globalThis.__fuActorPrepScope;
    if (!actor || scope?.actor !== actor) return collectActorConditionEffectsNow(actor);
    const key = `${TAG} conditionEffects`;
    let list = scope.caches.get(key);
    if (!list) { list = collectActorConditionEffectsNow(actor); scope.caches.set(key, list); }
    return list;
  }

  function collectActorConditionEffectsNow(actor) {
  const results = [];
  const seenObjects = new WeakSet();
  const seenIds = new Set();

  const add = (effect, source = "unknown") => {
    if (!effect) return;
    if (!isEffectUsable(effect)) return;

    if (typeof effect === "object") {
      if (seenObjects.has(effect)) return;
      seenObjects.add(effect);
    }

    const id =
      effect.uuid ??
      effect.id ??
      effect._id ??
      effect?.flags?.core?.sourceId ??
      null;

    if (id) {
      const fullId = `${source}:${id}`;
      if (seenIds.has(fullId)) return;
      seenIds.add(fullId);
    }

    try {
      if (!effect.__oniAeGateConditionSource) {
        Object.defineProperty(effect, "__oniAeGateConditionSource", {
          configurable: true,
          enumerable: false,
          writable: true,
          value: source
        });
      }
    } catch (_err) {}

    results.push(effect);
  };

  // These are the effects actually attached to the actor/status layer.
  // This avoids accidentally treating item-origin text/effects as conditions.
  for (const effect of safeArrayFrom(actor?.effects)) {
    add(effect, "actor.effects");
  }

  try {
    for (const effect of safeArrayFrom(actor?.temporaryEffects)) {
      add(effect, "actor.temporaryEffects");
    }
  } catch (_err) {}

  // Some systems expose real actor-owned status effects through allApplicableEffects().
  // Only accept them if their parent is actually the actor.
  try {
    if (typeof actor?.allApplicableEffects === "function") {
      for (const effect of safeArrayFrom(actor.allApplicableEffects())) {
        const parent = effect?.parent ?? null;
        const parentIsActor =
          parent === actor ||
          parent?.uuid === actor?.uuid ||
          parent?.documentName === "Actor";

        if (parentIsActor) {
          add(effect, "actor.allApplicableEffects():actor-owned");
        }
      }
    }
  } catch (_err) {}

  return results;
}

function effectMatchesQuery(effect, query) {
  const wanted = normalize(query);
  if (!wanted) return false;

  const names = [
    effect?.name,
    effect?.id,
    effect?._id,
    effect?.uuid,
    effect?._source?.name
  ];

  for (const name of names) {
    if (normalize(name) === wanted) return true;
  }

  for (const status of safeArrayFrom(effect?.statuses)) {
    if (normalize(status) === wanted) return true;
  }

  return false;
}

  function buildActorCache(actor) {
    const effects = collectActorEffects(actor);

    const names = new Set();
    const uuids = new Set();
    const statuses = new Set();

    const addName = (raw) => {
      const key = normalize(raw);
      if (key) names.add(key);
    };

    for (const effect of effects) {
      addName(effect?.name);
      addName(effect?.id);
      addName(effect?._id);
      addName(effect?.uuid);
      addName(effect?._source?.name);

      const uuid = normalize(effect?.uuid);
      if (uuid) uuids.add(uuid);

      for (const status of safeArrayFrom(effect?.statuses)) {
        const key = normalize(status);
        if (key) statuses.add(key);
      }
    }

    return {
      actor,
      effects,
      names,
      uuids,
      statuses,
      createdAt: Date.now()
    };
  }

  function getActorCache(actor) {
    if (!actor) return null;

    let cache = state.actorCache.get(actor);
    if (!cache) {
      cache = buildActorCache(actor);
      state.actorCache.set(actor, cache);
    }

    return cache;
  }

  function withActorCache(actor, callback) {
    if (!actor) return callback();

    const alreadyHadCache = state.actorCache.has(actor);

    // During one actor's prepare (csb-derivation-perf.js opens __fuActorPrepScope around it) its
    // effects do not change, but every Active Effect change applied in it used to rebuild this
    // cache (all effects, items' transfer effects, uuids): ~1/5 of an HP write (2026-11-03).
    // Build it once per prepare instead; outside a prepare, as before.
    if (!alreadyHadCache) {
      const scope = globalThis.__fuActorPrepScope;
      const inScope = scope?.actor === actor;
      let cache = inScope ? scope.caches.get(TAG) : null;
      if (!cache) {
        cache = buildActorCache(actor);
        if (inScope) scope.caches.set(TAG, cache);
      }
      state.actorCache.set(actor, cache);
    }

    try {
      return callback();
    } finally {
      if (!alreadyHadCache) {
        state.actorCache.delete(actor);
      }
    }
  }

  function resolveMaybePromise(value, onSuccess, onError) {
    try {
      if (value && typeof value.then === "function") {
        return value.then(onSuccess).catch((err) => {
          if (onError) return onError(err);
          throw err;
        });
      }

      return onSuccess(value);
    } catch (err) {
      if (onError) return onError(err);
      throw err;
    }
  }

  // ------------------------------------------------------------
  // Trace debugger
  // ------------------------------------------------------------

  function traceEnabledFor(actor = null) {
    if (!state.trace?.enabled) return false;
    if (!actor) return true;

    const wanted = String(state.trace.actorName ?? "").trim().toLowerCase();
    if (!wanted || wanted === "*") return true;

    return String(actor?.name ?? "").trim().toLowerCase() === wanted;
  }

  function actorTraceSnapshot(actor) {
    const props = actor?.system?.props ?? {};
    const out = {
      actor: actor?.name ?? null,
      actorId: actor?.id ?? null,
      actorUuid: actor?.uuid ?? null,
      timestamp: Date.now(),
      keys: {}
    };

    for (const key of state.trace.keys) {
      out.keys[key] = props[key];
    }

    return out;
  }

  function diffSnapshots(before, after) {
    const diff = {};
    const b = before?.keys ?? {};
    const a = after?.keys ?? {};

    for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
      const bv = b[key];
      const av = a[key];

      if (String(bv) !== String(av)) {
        diff[key] = { before: bv, after: av };
      }
    }

    return diff;
  }

  function summarizeEffect(effect) {
    return {
      name: effect?.name ?? null,
      id: effect?.id ?? effect?._id ?? null,
      uuid: effect?.uuid ?? null,

      collectorSource: effect?.__oniAeGateSource ?? null,

      disabled: !!effect?.disabled,
      suppressed: !!effect?.isSuppressed,

      parentName: effect?.parent?.name ?? null,
      parentType: effect?.parent?.documentName ?? effect?.parent?.constructor?.name ?? null,

      origin: effect?.origin ?? null,
      statuses: safeArrayFrom(effect?.statuses),

      changesCount: Array.isArray(effect?.changes) ? effect.changes.length : null,
      sourceChangesCount: Array.isArray(effect?._source?.changes) ? effect._source.changes.length : null
    };
  }

  function summarizeChange(change) {
    if (!change) return null;

    return {
      key: change.key ?? null,
      mode: change.mode ?? null,
      value: change.value ?? null,
      priority: change.priority ?? null,
      hasGateSyntax: hasGateSyntax(change.value)
    };
  }

  function summarizeArgs(args = []) {
    return Array.from(args).map((arg, i) => {
      if (isActorDocument(arg)) {
        return {
          index: i,
          kind: "Actor",
          name: arg.name,
          id: arg.id,
          uuid: arg.uuid
        };
      }

      if (arg?.actor && isActorDocument(arg.actor)) {
        return {
          index: i,
          kind: "ActorLike",
          actor: arg.actor.name,
          actorUuid: arg.actor.uuid
        };
      }

      if (arg && typeof arg === "object") {
        return {
          index: i,
          kind: "Object",
          change: summarizeChange(arg)
        };
      }

      return {
        index: i,
        kind: typeof arg,
        value: arg
      };
    });
  }

  function pushTrace(label, actor = null, data = {}) {
    if (!traceEnabledFor(actor)) return null;

    const event = {
      seq: ++state.trace.seq,
      label,
      actor: actor?.name ?? null,
      time: new Date().toISOString(),
      data
    };

    state.trace.events.push(event);

    if (state.trace.events.length > state.trace.maxEvents) {
      state.trace.events.splice(0, state.trace.events.length - state.trace.maxEvents);
    }

    console.warn(TRACE_TAG, `#${event.seq}`, label, event);

    return event;
  }

  // ------------------------------------------------------------
  // Effect checks
  // ------------------------------------------------------------

function hasEffect(actor, effectName, currentEffect = null) {
  const wanted = normalize(effectName);
  if (!actor || !wanted) return false;

  for (const effect of collectActorConditionEffects(actor)) {
    // Avoid self-matching. Example: an effect should not count itself as its own condition.
    if (currentEffect && effect === currentEffect) continue;
    if (effectMatchesQuery(effect, wanted)) return true;
  }

  return false;
}

function hasEffectUuid(actor, uuid, currentEffect = null) {
  const wanted = normalize(uuid);
  if (!actor || !wanted) return false;

  for (const effect of collectActorConditionEffects(actor)) {
    if (currentEffect && effect === currentEffect) continue;

    if (normalize(effect?.uuid) === wanted) return true;
    if (normalize(effect?.id) === wanted) return true;
    if (normalize(effect?._id) === wanted) return true;
  }

  return false;
}

function hasEffectStatus(actor, statusId, currentEffect = null) {
  const wanted = normalize(statusId);
  if (!actor || !wanted) return false;

  for (const effect of collectActorConditionEffects(actor)) {
    if (currentEffect && effect === currentEffect) continue;

    for (const status of safeArrayFrom(effect?.statuses)) {
      if (normalize(status) === wanted) return true;
    }

    // Some condition systems use the effect name instead of statuses.
    if (normalize(effect?.name) === wanted) return true;
    if (normalize(effect?._source?.name) === wanted) return true;
  }

  return false;
}

  // ------------------------------------------------------------
  // Gate parser / evaluator
  // ------------------------------------------------------------

  function parseGateSyntax(rawValue) {
    const text = String(rawValue ?? "").trim();

    // Two-arg helpers: (query, value).
    const match2 = text.match(
      /^\s*(?:\$\{\s*)?(aeWhen|aeUuidWhen|aeStatusWhen|aeEquippedWhen|aeNotEquippedWhen|aeSlotEquippedWhen|aeChargesWhen|aeAffinityLock)\s*\(\s*(['"])(.*?)\2\s*,\s*(?:(['"])(.*?)\4|([^)]*?))\s*\)\s*(?:\}\$)?\s*$/i
    );

    if (match2) {
      const helper = String(match2[1] ?? "").trim();
      const query = String(match2[3] ?? "").trim();

      const quotedValue = match2[5];
      const unquotedValue = match2[6];

      const trueValue = String(
        quotedValue !== undefined
          ? quotedValue
          : unquotedValue ?? ""
      ).trim();

      if (!helper || !query) {
        return { ok: false, reason: "missing_helper_or_query", rawValue };
      }

      return { ok: true, helper, query, trueValue, rawValue };
    }

    // Single-arg helpers: (value). The "value" doubles as the query slot —
    // the affinity floor takes only the floor value to apply when the gate
    // is active (i.e. current affinity isn't IM/AB); the affinity step takes
    // the signed rung count, quotes optional (aeAffinityStep(-1) parses too).
    const match1 = text.match(
      /^\s*(?:\$\{\s*)?(aeAffinityFloor|aeAffinityStep|aeAffinityCap|aeAffinityStrip|aeAffinityBreak|aeSceneSpellWhen|aeClassCount|aeBuffDebuffWhen|aeAttrCap)\s*\(\s*(?:(['"])(.*?)\2|([-+]?\d+(?:\.\d+)?))\s*\)\s*(?:\}\$)?\s*$/i
    );

    if (match1) {
      const helper = String(match1[1] ?? "").trim();
      const trueValue = String(match1[3] ?? match1[4] ?? "").trim();
      if (!helper || !trueValue) {
        return { ok: false, reason: "missing_helper_or_query", rawValue };
      }
      // For 1-arg helpers, query mirrors trueValue so downstream logging
      // and debugging see a non-empty `query` field.
      return { ok: true, helper, query: trueValue, trueValue, rawValue };
    }

    return { ok: false, reason: "not_gate_syntax", rawValue };
  }

// Distinct classes on the bearer (class_list rows, case-insensitive) — same
// read as skill-formulas countDistinctClasses (CLASS_COUNT).
function countDistinctClasses(actor) {
  const list = actor?.system?.props?.class_list;
  if (!list || typeof list !== "object") return 0;
  const seen = new Set();
  for (const row of Object.values(list)) {
    if (!row || row.$deleted) continue;
    const name = String(row.class_name ?? "").trim().toLowerCase();
    if (name) seen.add(name);
  }
  return seen.size;
}

// Does the bearer carry an effect applied by a Spell whose duration is Scene?
// Duration rank mirrors skill-formulas actionDurationRank ("scene"/"rest"/"session").
function hasBuffOrDebuff(actor) {
  const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
  return effects.some((ae) => {
    if (!ae || ae.disabled) return false;
    const tags = (Array.isArray(ae.system?.tags) ? ae.system.tags : []).map((t) => String(t).toLowerCase());
    const cat = String(ae.flags?.[MODULE_ID]?.category ?? "").toLowerCase();
    // "ready" markers (Heart of Darkness Ready, Rampart Ready) are bookkeeping, not statuses.
    if (tags.includes("ready")) return false;
    return tags.includes("buff") || tags.includes("debuff") || cat === "buff" || cat === "debuff";
  });
}

function hasSceneSpellEffect(actor) {
  const effects = actor?.effects?.contents ?? Array.from(actor?.effects ?? []);
  for (const ae of effects) {
    if (!ae || ae.disabled) continue;
    const uuid = ae.flags?.[MODULE_ID]?.directorAppliedBy?.skillUuid;
    if (!uuid) continue;
    let skill = null;
    try { skill = fromUuidSync(uuid); } catch (_) { skill = null; }
    const p = skill?.system?.props ?? {};
    if (String(p.skill_type ?? "").trim().toLowerCase() !== "spell") continue;
    const d = String(p.duration ?? "").toLowerCase();
    if (d.includes("scene") || d.includes("rest") || d.includes("session")) return true;
  }
  return false;
}

// "key>=n" (or just "key", = 1+) against the bearer's charge-counter effects (Grave Points, Brainwave Clock...).
function chargesPass(actor, query) {
  const m = /^\s*([\w-]+)\s*(?:>=\s*(\d+))?\s*$/.exec(String(query ?? ""));
  if (!m || !actor) return false;
  const key = m[1].toLowerCase(), min = m[2] != null ? Number(m[2]) : 1;
  let total = 0;
  for (const e of (actor.effects?.contents ?? Array.from(actor.effects ?? []))) {
    if (e?.disabled) continue;
    const fl = e?.flags?.["fabula-ultima-companion"] ?? {};
    if (String(fl.chargeKey ?? "").toLowerCase() !== key) continue;
    total += Number(fl.charges ?? 0) || 0;
  }
  return total >= min;
}

function evaluateGate(rawValue, actor, effect = null, change = null) {
  const parsed = parseGateSyntax(rawValue);

  if (!parsed.ok) {
    return {
      recognized: false,
      active: false,
      skipped: false,
      value: rawValue,
      reason: parsed.reason
    };
  }

  let active = false;
  const helperNorm = normalize(parsed.helper);
  const queryNorm = normalize(parsed.query);

// `computedValue` may be set by a helper that handles its own value derivation
// (e.g. aeAffinityFloor returns the preserved current value, not parsed.trueValue).
let computedValue = null;

if (helperNorm === "aewhen") {
  if (queryNorm === "crisis") {
    active = isActorInCrisis(actor, effect);
  } else {
    active = hasEffect(actor, parsed.query, effect);
  }
} else if (helperNorm === "aeuuidwhen") {
  active = hasEffectUuid(actor, parsed.query, effect);
} else if (helperNorm === "aestatuswhen") {
  active = hasEffectStatus(actor, parsed.query, effect);
} else if (helperNorm === "aeequippedwhen") {
  // ANY of the listed types is equipped → active
  active = hasAnyItemTypeEquipped(actor, parsed.query);
} else if (helperNorm === "aenotequippedwhen") {
  // NONE of the listed types is equipped → active
  // Pattern: gear-restricted passives (Dodge: no shield + no martial armor).
  active = !hasAnyItemTypeEquipped(actor, parsed.query);
} else if (helperNorm === "aeslotequippedwhen") {
  // Slot-aware equipment check with AND/OR conjunction.
  // Grammar: "slot:type" pairs joined by `&` (AND) or `,` (OR).
  // RAW use: Hoplite's "weapon in main AND shield in off".
  active = isSlotSpecActive(actor, parsed.query);
} else if (helperNorm === "aechargeswhen" || helperNorm === "aeaffinitylock") {
  active = chargesPass(actor, parsed.query);
} else if (helperNorm === "aeaffinityfloor") {
  // ALWAYS apply a value on the affinity_N key being patched. Preserve the
  // current value if it's already "IM" or "AB" (immune / absorb) so a
  // Bodyguard-style "RS to all" grant can't downgrade an already-Immune
  // ally. Set `active=true` so the apply path skips the fallback-to-base
  // branch — the value we return IS the final value to write.
  const k = String(change?.key ?? "").trim();
  const props = actor?.system?.props ?? {};
  const currentVal = String(props[k] ?? "NA").trim().toUpperCase();
  const preserve = currentVal === "IM" || currentVal === "AB";
  active = true;
  computedValue = preserve ? currentVal : parsed.trueValue;
} else if (helperNorm === "aeaffinitystep") {
  // RELATIVE affinity change: move the affinity_N key being patched n rungs
  // along VU < NA < RS < IM < AB from what the bearer has RIGHT NOW (base
  // props plus any AE applied earlier in this derivation pass — Foundry
  // rebuilds prepared data from _source every pass, so this never compounds
  // across passes; two step AEs on the same key compound by design, which is
  // "reduced by one level, twice"). Clamped at both ends; a blank/unknown
  // value counts as NA. `active=true` so the apply path writes computedValue.
  const k = String(change?.key ?? "").trim().replace(/^system\.props\./, "");
  const props = actor?.system?.props ?? {};
  const ladder = ["VU", "NA", "RS", "IM", "AB"];
  const currentVal = String(props[k] ?? "NA").trim().toUpperCase();
  const idx = ladder.indexOf(currentVal);
  const from = idx >= 0 ? idx : 1;
  const n = Number.parseInt(parsed.trueValue, 10);
  const step = Number.isFinite(n) ? n : 0;
  const to = Math.max(0, Math.min(ladder.length - 1, from + step));
  active = true;
  computedValue = ladder[to];
} else if (helperNorm === "aeaffinitystrip") {
  const k = String(change?.key ?? "").trim().replace(/^system\.props\./, "");
  const props = actor?.system?.props ?? {};
  const currentVal = String(props[k] ?? "NA").trim().toUpperCase();
  active = true;
  computedValue = currentVal === String(parsed.trueValue ?? "").trim().toUpperCase() ? "NA" : currentVal;
} else if (helperNorm === "aeaffinitybreak") {
  // VU / NA / RS (or a blank) become the value; IM and AB are kept.
  const k = String(change?.key ?? "").trim().replace(/^system\.props\./, "");
  const props = actor?.system?.props ?? {};
  const currentVal = String(props[k] ?? "NA").trim().toUpperCase();
  active = true;
  computedValue = (currentVal === "IM" || currentVal === "AB") ? currentVal : String(parsed.trueValue ?? "").trim().toUpperCase();
} else if (helperNorm === "aeaffinitycap") {
  // CEILING on the same ladder: anything above the cap drops to it, anything at
  // or below it is kept (Anomaly = cap "NA": AB/IM/RS→NA, NA/VU untouched). Reads
  // the bearer's current value like aeAffinityStep, so it also caps gear/skill
  // setters that ran earlier in the pass (author it at a high priority).
  const k = String(change?.key ?? "").trim().replace(/^system\.props\./, "");
  const props = actor?.system?.props ?? {};
  const ladder = ["VU", "NA", "RS", "IM", "AB"];
  const currentVal = String(props[k] ?? "NA").trim().toUpperCase();
  const cur = ladder.indexOf(currentVal);
  const cap = ladder.indexOf(String(parsed.trueValue ?? "").trim().toUpperCase());
  active = true;
  computedValue = (cap >= 0 && (cur < 0 ? 1 : cur) > cap) ? ladder[cap] : (cur >= 0 ? currentVal : "NA");
} else if (helperNorm === "aeattrcap") {
  // Symbol of Binding: the number being patched (dex_current...) can't be higher than the named prop (dex_base). Reads both live,
  // so author it at a high priority (it must run after every boost).
  const k = String(change?.key ?? "").trim().replace(/^system\.props\./, "");
  const props = actor?.system?.props ?? {};
  const cur = Number.parseInt(props[k], 10), cap = Number.parseInt(props[parsed.trueValue], 10);
  active = true;
  computedValue = String(Number.isFinite(cur) && Number.isFinite(cap) ? Math.min(cur, cap) : (props[k] ?? ""));
} else if (helperNorm === "aescenespellwhen") {
  // Fairy Tunic: active while the bearer carries an effect a SPELL with a
  // "Scene" duration applied (the director stamps directorAppliedBy.skillUuid
  // on every effect it applies). False → the ADD identity like every gate.
  active = hasSceneSpellEffect(actor);
} else if (helperNorm === "aebuffdebuffwhen") {
  // Fairy Tunic (balance pass 2026-11-25): active while the bearer has any buff or
  // debuff — an actor-owned effect tagged buff/debuff (gear effects live on items,
  // so the tunic's own effect never counts itself).
  active = hasBuffOrDebuff(actor);
} else if (helperNorm === "aeclasscount") {
  // Ring of Onions: value × the bearer's distinct classes (class_list rows).
  const n = Number(parsed.trueValue);
  active = true;
  computedValue = String((Number.isFinite(n) ? n : 0) * countDistinctClasses(actor));
}

  const result = {
    recognized: true,
    active,
    skipped: !active,
    helper: parsed.helper,
    query: parsed.query,
    value: computedValue !== null
      ? computedValue
      : (active ? parsed.trueValue : rawValue),
    rawValue,
    actorName: actor?.name ?? null,
    effectName: effect?.name ?? effect?.id ?? null,
    key: change?.key ?? null,

    // computed when read (debug logs, the API): it re-collects the actor's effects
    get debug() { return {
      helperNorm,
      queryNorm,
      crisisDetected: queryNorm === "crisis" ? isActorInCrisis(actor, effect) : null,
conditionEffects: queryNorm === "crisis"
  ? collectActorConditionEffects(actor).map(e => ({
      name: e.name,
      id: e.id,
      uuid: e.uuid,
      parentName: e.parent?.name ?? null,
      parentType: e.parent?.documentName ?? e.parent?.constructor?.name ?? null,
      source: e.__oniAeGateConditionSource ?? null,
      statuses: safeArrayFrom(e.statuses)
    }))
  : null
    }; }
  };

  log("Gate evaluated.", result);
  return result;
}

  function listAllGateChanges(actor) {
    const rows = [];

    for (const effect of collectActorEffects(actor)) {
      const scans = [
        {
          source: "effect.changes",
          changes: Array.isArray(effect?.changes) ? effect.changes : []
        },
        {
          source: "effect._source.changes",
          changes: Array.isArray(effect?._source?.changes) ? effect._source.changes : []
        }
      ];

      for (const scan of scans) {
        for (let i = 0; i < scan.changes.length; i++) {
          const change = scan.changes[i];
          if (!hasGateSyntax(change?.value)) continue;

          let decision = null;
          try {
            decision = evaluateGate(change.value, actor, effect, change);
          } catch (err) {
            decision = { error: String(err?.message ?? err) };
          }

          rows.push({
            source: scan.source,
            effect: summarizeEffect(effect),
            index: i,
            change: summarizeChange(change),
            decision
          });
        }
      }
    }

    return rows;
  }

  // ------------------------------------------------------------
  // Baseline / false gate fallback
  // ------------------------------------------------------------

  function isBlankish(value) {
  return value === undefined || value === null || value === "";
}

function isBrokenGateValue(value) {
  return hasGateSyntax(value);
}

function isAffinityKey(key) {
  return /^affinity_\d+$/i.test(String(key ?? "").trim());
}

function getActorNumberProp(actor, key) {
  const props = actor?.system?.props ?? {};
  const value = Number(props[key]);
  return Number.isFinite(value) ? value : NaN;
}

function isActorInCrisis(actor, currentEffect = null) {
  if (!actor) return false;

  // Strict behavior:
  // Crisis is true ONLY when an actual active Crisis condition/effect exists.
  // No HP fallback here, because Dark Blood specifically requires the Crisis effect.
  return hasEffect(actor, "Crisis", currentEffect);
}

  function getActorSourceProps(actor) {
    return (
      actor?._source?.system?.props ??
      actor?.system?._source?.props ??
      actor?.system?.props ??
      {}
    );
  }

  function makeActorPassData(actor) {
    // getBaseValueForChange reads only top-level keys of these, so a top-level copy holds the
    // values as they were when the pass began; a deep copy of both was ~1.5 ms per prepare.
    const sourceProps = { ...(getActorSourceProps(actor) ?? {}) };
    const currentProps = { ...(actor?.system?.props ?? {}) };

    return {
      actor,
      startedAt: Date.now(),
      sourceProps,
      currentProps
    };
  }

  function getActorPassData(actor) {
    if (!actor) return null;

    let data = state.actorPass.get(actor);

    if (!data) {
      data = makeActorPassData(actor);
      state.actorPass.set(actor, data);
    }

    return data;
  }

  function clearActorPassData(actor) {
    if (!actor) return;
    state.actorPass.delete(actor);
  }

function getBaseValueForChange(actor, change) {
  const key = String(change?.key ?? "").trim();
  if (!actor || !key) return "";

  // Mode-aware identity values. The legacy source-fallback was
  // designed for OVERRIDE-mode affinity gates (Dark Blood: when Crisis
  // ends, affinity "RS" falls back to "NA"). For ADD/MULTIPLY-mode
  // numeric gates like Dodge's bonus_defense ADD, the source-fallback
  // returns the actor's STORED prop value (potentially huge from a
  // prior cached derive) and ADDs it to the running total — a
  // runaway. The author intent for a false ADD-mode gate is
  // "contribute nothing," i.e. identity = 0; for MULTIPLY identity = 1.
  // Verified live 2026-06-01: Zarg's bonus_defense climbed to 33 after
  // equipping Bronze Shield because Dodge's ADD-mode change fell back
  // to source (~30) instead of 0.
  //
  // Foundry CONST.ACTIVE_EFFECT_MODES: ADD=2, MULTIPLY=1.
  const mode = Number(change?.mode);
  if (mode === 2) return "0";  // ADD identity
  if (mode === 1) return "1";  // MULTIPLY identity

  const pass = getActorPassData(actor);
  const sourceProps = pass?.sourceProps ?? {};
  const currentProps = pass?.currentProps ?? {};

  const cleanCandidate = (...values) => {
    for (const value of values) {
      if (isBlankish(value)) continue;
      if (isBrokenGateValue(value)) continue;
      return value;
    }

    return undefined;
  };

  // ------------------------------------------------------------
  // Important rule:
  // Gated affinity effects should always fall back to NA when false.
  //
  // Reason:
  // If Dark Blood was previously true, the actor may currently store RS.
  // When Crisis turns off, preserving the current value would preserve RS.
  // But false Dark Blood means "do not modify affinity", and the normal
  // default affinity value is NA.
  // ------------------------------------------------------------

  if (!key.includes(".")) {
    if (isAffinityKey(key)) return "NA";

    const clean = cleanCandidate(sourceProps[key], currentProps[key]);
    if (clean !== undefined) return clean;

    return "";
  }

  if (key.startsWith("system.props.")) {
    const shortKey = key.slice("system.props.".length);

    if (isAffinityKey(shortKey)) return "NA";

    const clean = cleanCandidate(sourceProps[shortKey], currentProps[shortKey]);
    if (clean !== undefined) return clean;

    return "";
  }

  return "";
}

  // ------------------------------------------------------------
  // Affinity ladder (2026-11-26) — affinity_N is RESOLVED, not "last override wins"
  // ------------------------------------------------------------
  //
  // Every OVERRIDE / CUSTOM change on affinity_1..9 used to write straight over the
  // slot, so the effect with the highest priority decided the result — and a false
  // gate wrote "NA" (Dark Blood out of Crisis erased Hina's Emerald Pendant RS).
  // Now each change is collected into a per-derivation bucket and EVERY write is the
  // full resolution of that bucket, so order and priority no longer matter:
  //
  //   1. grants  = the creature's base value + every change's own value (plain, CSB
  //      `${…}$` formula, aeWhen-style gate when true, aeAffinityFloor(X) = grant X).
  //      Combined per Fabula Ultima core p.92: any AB → AB; else any IM → IM; else RS
  //      and VU together → NA; else RS; else VU; else NA. Duplicates don't stack.
  //   2. modifiers on that result, on the ladder VU < NA < RS < IM < AB:
  //      raising steps (aeAffinityStep(+n)) → caps (aeAffinityCap(X): Anomaly, Bane
  //      Oils, Soul Master) → lowering steps (aeAffinityStep(-n): Element Gorge).
  //      Cap before the lowering step: Gorge on an Anomaly'd Immune creature reads
  //      the NA the cap left and worsens it to VU — both debuffs count.
  //   3. break (aeAffinityBreak(X)), on the finished grade: VU / NA / RS → X, IM / AB kept.
  //      Last, so it answers "what is this creature right now": a raise to IM saves the
  //      bearer, and an IM that a cap or a lowering step brought to RS or below does not.
  //      Several breaks on one element: the lowest X wins. aeAffinityLock beats everything.
  //
  // A false gate grants nothing (it no longer writes "NA"). The bucket is keyed per
  // effect + change, so a change applied twice in one pass can't count twice, and it
  // lives for one synchronous derivation (reset at applyActiveEffects + a microtask).

  const AFF_LADDER = ["VU", "NA", "RS", "IM", "AB"];
  const ladderState = new WeakMap(); // actor → { base: {}, keys: Map(key → Map(id → entry)) }

  function affinityShortKey(key) {
    const k = String(key ?? "").trim().replace(/^target\./, "").replace(/^system\.props\./, "").replace(/^props\./, "");
    return /^affinity_\d+$/i.test(k) ? k.toLowerCase() : null;
  }

  function affinityCode(value) {
    const v = String(value ?? "").trim().toUpperCase();
    if (v === "NE" || v === "") return "NA";
    return AFF_LADDER.includes(v) ? v : null;
  }

  function resetLadder(actor) {
    if (actor) ladderState.delete(actor);
  }

  function getLadder(actor) {
    let s = ladderState.get(actor);
    if (!s) {
      s = { base: { ...(getActorSourceProps(actor) ?? {}) }, keys: new Map() };
      ladderState.set(actor, s);
      // One derivation is synchronous: drop the bucket once it's over.
      queueMicrotask(() => { if (ladderState.get(actor) === s) ladderState.delete(actor); });
    }
    return s;
  }

  // Combine grants per core p.92, then apply the modifiers. Exported for tests.
  function resolveAffinityLadder(base, entries) {
    const grants = [affinityCode(base) ?? "NA"];
    let up = 0, down = 0, cap = null, brk = null, lock = null;
    const strip = new Set();
    for (const e of entries) {
      if (e.kind === "lock") { const c = affinityCode(e.value); if (c) lock = c; continue; }
      if (e.kind === "grant") { const c = affinityCode(e.value); if (c) grants.push(c); }
      else if (e.kind === "step") { if (e.n > 0) up += e.n; else down += e.n; }
      else if (e.kind === "strip") { const c = affinityCode(e.value); if (c) strip.add(c); }
      else if (e.kind === "cap") { const i = AFF_LADDER.indexOf(affinityCode(e.value) ?? ""); if (i >= 0) cap = cap === null ? i : Math.min(cap, i); }
      else if (e.kind === "break") { const i = AFF_LADDER.indexOf(affinityCode(e.value) ?? ""); if (i >= 0) brk = brk === null ? i : Math.min(brk, i); }
    }
    const has = (c) => grants.includes(c);
    let code = has("AB") ? "AB" : has("IM") ? "IM" : (has("RS") && has("VU")) ? "NA" : has("RS") ? "RS" : has("VU") ? "VU" : "NA";
    if (strip.has(code)) code = "NA";   // aeAffinityStrip: that grade is lost before any modifier
    let i = AFF_LADDER.indexOf(code);
    const clamp = (n) => Math.max(0, Math.min(AFF_LADDER.length - 1, n));
    i = clamp(i + up);
    if (cap !== null) i = Math.min(i, cap);
    i = clamp(i + down);
    if (brk !== null && i <= AFF_LADDER.indexOf("RS")) i = brk;   // IM / AB are kept
    return lock ?? AFF_LADDER[i];
  }

  // Handles an affinity OVERRIDE / CUSTOM change; returns { handled, result }.
  function applyAffinityLadder(effect, args, callOriginal) {
    const changeIdx = args.findIndex((a) => a && typeof a === "object" && !isActorDocument(a) && "key" in a && "value" in a);
    if (changeIdx < 0) return { handled: false };
    const change = args[changeIdx];
    const short = affinityShortKey(change.key);
    const mode = Number(change.mode);
    if (!short || (mode !== 5 && mode !== 0)) return { handled: false };
    const actor = resolveActorFromEffect(effect, args.find((a) => isActorDocument(a)) ?? null);
    if (!actor) return { handled: false };

    const pristine = clone(change);       // CSB's apply rewrites change.key / change.value in place
    const raw = String(pristine.value ?? "");
    let entry = null;
    const parsed = hasGateSyntax(raw) ? parseGateSyntax(raw) : null;
    const helper = parsed?.ok ? normalize(parsed.helper) : null;
    if (helper === "aeaffinitystep") {
      const n = Number.parseInt(parsed.trueValue, 10);
      entry = { kind: "step", n: Number.isFinite(n) ? n : 0 };
    } else if (helper === "aeaffinitycap") {
      entry = { kind: "cap", value: parsed.trueValue };
    } else if (helper === "aeaffinitystrip") {
      entry = { kind: "strip", value: parsed.trueValue };
    } else if (helper === "aeaffinitybreak") {
      entry = { kind: "break", value: parsed.trueValue };
    } else if (helper === "aeaffinityfloor") {
      entry = { kind: "grant", value: parsed.trueValue };
    } else if (helper === "aeaffinitylock") {
      // Pulse of the Maggots: while the charge test passes the value wins outright; off = grants nothing.
      entry = chargesPass(actor, parsed.query) ? { kind: "lock", value: parsed.trueValue } : { kind: "grant", value: "NA" };
    } else if (parsed?.ok) {
      const d = withActorCache(actor, () => evaluateGate(raw, actor, effect, pristine));
      entry = { kind: "grant", value: d.recognized && d.active ? d.value : "NA" };
    } else {
      // Plain value or a CSB `${…}$` formula: let the original apply evaluate it.
      let evaluated;
      try {
        const ret = callOriginal(args.map((a, i) => (i === changeIdx ? clone(pristine) : a)));
        evaluated = ret && typeof ret === "object" ? Object.values(ret)[0] : undefined;
      } catch (err) {
        warn("Affinity ladder: evaluating a change failed; it grants nothing.", { effect: effect?.name, change: pristine, err });
      }
      entry = { kind: "grant", value: evaluated };
    }

    const lad = getLadder(actor);
    let bucket = lad.keys.get(short);
    if (!bucket) { bucket = new Map(); lad.keys.set(short, bucket); }
    bucket.set(`${effect?.uuid ?? effect?.id ?? effect?.name}|${short}|${raw}|${mode}`, entry);

    const resolved = resolveAffinityLadder(lad.base[short], [...bucket.values()]);
    const out = clone(pristine);
    out.value = resolved;
    out.mode = 5; // the write is the resolved value, whatever mode the change was authored in
    const result = callOriginal(args.map((a, i) => (i === changeIdx ? out : a)));

    traceEnabledFor(actor) && pushTrace("ActiveEffect.apply AFFINITY LADDER", actor, {
      effect: summarizeEffect(effect), key: short, entry, base: lad.base[short],
      bucket: [...bucket.values()], resolved
    });
    return { handled: true, result };
  }

  // ------------------------------------------------------------
  // Patch 1: ActiveEffect.apply
  // ------------------------------------------------------------

  function transformApplyArgs(effect, args) {
    const explicitActor = args.find((arg) => isActorDocument(arg)) ?? null;
    const actor = resolveActorFromEffect(effect, explicitActor);

    traceEnabledFor(actor) && pushTrace("ActiveEffect.apply ENTER", actor, {
      effect: summarizeEffect(effect),
      args: summarizeArgs(args),
      actorBefore: actor ? actorTraceSnapshot(actor) : null
    });

    if (!actor) {
      return {
        changed: false,
        args,
        reason: "no_actor"
      };
    }

    return withActorCache(actor, () => {
      let changed = false;
      const nextArgs = [...args];

      for (let i = 0; i < nextArgs.length; i++) {
        const arg = nextArgs[i];

        if (!arg || typeof arg.value !== "string") continue;

        traceEnabledFor(actor) && pushTrace("ActiveEffect.apply CHANGE SEEN", actor, {
          effect: summarizeEffect(effect),
          argIndex: i,
          change: summarizeChange(arg),
          actorSnapshot: actorTraceSnapshot(actor)
        });

        if (!hasGateSyntax(arg.value)) continue;

        const decision = evaluateGate(arg.value, actor, effect, arg);

        traceEnabledFor(actor) && pushTrace("ActiveEffect.apply GATE DECISION", actor, {
          effect: summarizeEffect(effect),
          argIndex: i,
          change: summarizeChange(arg),
          decision,
          actorSnapshot: actorTraceSnapshot(actor)
        });

        if (!decision.recognized) continue;

        const cloned = clone(arg);

        if (decision.active) {
          cloned.value = decision.value;

          traceEnabledFor(actor) && pushTrace("ActiveEffect.apply TRANSFORM TRUE", actor, {
            effect: summarizeEffect(effect),
            before: summarizeChange(arg),
            after: summarizeChange(cloned),
            decision
          });
        } else {
          const fallbackRaw = getBaseValueForChange(actor, arg);
          const fallbackValue = stringifyActiveEffectValue(fallbackRaw);

          cloned.value = fallbackValue;

          traceEnabledFor(actor) && pushTrace("ActiveEffect.apply TRANSFORM FALSE TO BASE", actor, {
            effect: summarizeEffect(effect),
            before: summarizeChange(arg),
            after: summarizeChange(cloned),
            fallbackRaw,
            fallbackValue,
            decision,
            actorSnapshot: actorTraceSnapshot(actor)
          });
        }

        nextArgs[i] = cloned;
        changed = true;
      }

      return {
        changed,
        args: changed ? nextArgs : args,
        reason: changed ? "gate_transformed" : "no_gate_change"
      };
    });
  }

  function getActiveEffectPatchTarget() {
    const candidates = [
      CONFIG?.ActiveEffect?.documentClass,
      globalThis.CustomActiveEffect,
      globalThis.ActiveEffect?.implementation,
      globalThis.ActiveEffect
    ].filter(Boolean);

    const uniqueCandidates = [...new Set(candidates)];

    for (const cls of uniqueCandidates) {
      const proto = cls?.prototype;
      if (proto && typeof proto.apply === "function") {
        return { cls, proto };
      }
    }

    return null;
  }

  function restoreExistingEffectPatch(proto) {
    if (!proto) return false;

    if (proto[PATCH_FLAGS.effectPatched] && typeof proto[PATCH_FLAGS.effectOriginal] === "function") {
      proto.apply = proto[PATCH_FLAGS.effectOriginal];
      delete proto[PATCH_FLAGS.effectPatched];
      delete proto[PATCH_FLAGS.effectOriginal];
      delete proto[PATCH_FLAGS.effectVersion];
      return true;
    }

    return false;
  }

  function patchActiveEffectDirect({ force = false } = {}) {
    const target = getActiveEffectPatchTarget();

    if (!target) {
      warn("Could not patch ActiveEffect.apply(). Patch target not found.");
      return false;
    }

    const { cls, proto } = target;

    if (proto[PATCH_FLAGS.effectPatched]) {
      const oldVersion = proto[PATCH_FLAGS.effectVersion] ?? "unknown";

      if (!force && oldVersion === VERSION) {
        state.effectPatched = true;
        state.effectPatchTarget = cls?.name ?? "ActiveEffect";
        state.effectPatchMode = "direct-existing-current";
        return true;
      }

      const restored = restoreExistingEffectPatch(proto);
      console.warn(TAG, "Restored previous ActiveEffect.apply patch before repatching.", {
        oldVersion,
        restored
      });
    }

    const original = proto.apply;

    proto.apply = function oniAeConditionalGateApply(...args) {
      return withBoostedSkillLevel(this, () => {
        if (!isEnabled()) {
          return original.apply(this, args);
        }

        const ladder = applyAffinityLadder(this, args, (a) => original.apply(this, a));
        if (ladder.handled) return ladder.result;
        const result = transformApplyArgs(this, args);
        return original.apply(this, result.args);
      });
    };

    proto[PATCH_FLAGS.effectPatched] = true;
    proto[PATCH_FLAGS.effectOriginal] = original;
    proto[PATCH_FLAGS.effectVersion] = VERSION;

    state.effectPatched = true;
    state.effectPatchTarget = cls?.name ?? "ActiveEffect";
    state.effectPatchMode = "direct";

    console.log(TAG, `Patched ${state.effectPatchTarget}.prototype.apply() directly.`, { version: VERSION });
    return true;
  }

  function patchActiveEffectLibWrapper() {
    if (!globalThis.libWrapper || !preferLibWrapper()) return false;

    try {
      libWrapper.register(
        MODULE_ID,
        "CONFIG.ActiveEffect.documentClass.prototype.apply",
        function oniAeConditionalGateApplyWrapper(wrapped, ...args) {
          return withBoostedSkillLevel(this, () => {
            if (!isEnabled()) {
              return wrapped(...args);
            }

            const ladder = applyAffinityLadder(this, args, (a) => wrapped(...a));
            if (ladder.handled) return ladder.result;
            const result = transformApplyArgs(this, args);
            return wrapped(...result.args);
          });
        },
        "WRAPPER"
      );

      state.effectPatched = true;
      state.effectPatchTarget = CONFIG?.ActiveEffect?.documentClass?.name ?? "CONFIG.ActiveEffect.documentClass";
      state.effectPatchMode = "libWrapper";

      console.log(TAG, `Patched ${state.effectPatchTarget}.prototype.apply() with libWrapper.`, { version: VERSION });
      return true;
    } catch (err) {
      warn("libWrapper ActiveEffect.apply patch failed. Falling back to direct patch.", err);
      return false;
    }
  }

  function patchActiveEffectApply({ force = false } = {}) {
    if (state.effectPatched && !force) return true;
    return patchActiveEffectLibWrapper() || patchActiveEffectDirect({ force });
  }

  // ------------------------------------------------------------
  // Gear-granted skill levels for a skill's OWN effects
  // ------------------------------------------------------------
  //
  // Gear raises a skill's level with an ADD change on
  // flags.fabula-ultima-companion.skill_level_bonus_<slug> (or _all). The SL /
  // SL_<NAME> formula identifiers read that flag when a skill is used, but a
  // passive built as an always-on effect (Fortress `max_hp + ${level * 5}$`,
  // Defensive Mastery, Dodge, Adrenaline) is computed by CSB from the skill
  // item's own props, so it only ever saw the stored level. Measured 2026-11-23:
  // Blanche's +4 Royal Shield granted Fortress +2 / Defensive Mastery +1 and
  // neither changed her max HP or damage reduction.
  //
  // Fix: while a skill's own effect is computed, its `level` prop reads
  // stored + bonus (no max-level cap, by house rule), then is restored. The
  // bonus is summed straight from the actor's active effects, not read from the
  // flag, because the flag is written by the same pass and might not have
  // landed yet when the skill's effect runs.
  //
  // The table is cached per actor for one effect pass and dropped when the
  // next pass starts (seedAeAccumulators). The party menu reads the same table
  // for its hover breakdown, so the panel and the rules cannot disagree.

  const SLB_PREFIX = `flags.${MODULE_ID}.skill_level_bonus_`;
  const skillBonusCache = new WeakMap();

  function skillLevelSlug(name) {
    return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  }

  function isOwnedSkillItem(item) {
    if (item?.documentName !== "Item") return false;
    if (item.parent?.documentName !== "Actor") return false;
    return String(item.system?.props?.skill_type ?? "").trim() !== "";
  }

  // propsOverride: read the value as if the item's props were different
  // ({ isEquipped: true } = "what this unworn item would add if worn").
  function evalSkillBonusValue(effect, actor, raw, propsOverride = null) {
    const text = String(raw ?? "").trim();
    if (!text.includes("${")) return Number(text) || 0;
    const CP = game?.CustomSystemBuilder?.API?.Formulas?.ComputablePhrase;
    if (!CP) return 0;
    const parent = effect?.parent;
    const props = { ...(parent?.system?.props ?? {}), ...(propsOverride ?? {}), target: actor?.system?.props ?? {} };
    try {
      const out = CP.computeMessageStatic(text, props, {
        source: `activeEffect.${effect?.name}.value`,
        triggerEntity: parent?.templateSystem
      });
      return Number(out?.result) || 0;
    } catch (_) {
      return 0;
    }
  }

  function skillBonusSourceLabel(effect) {
    const parent = effect?.parent;
    if (parent?.documentName === "Item") return parent.name;
    try {
      const origin = effect?.origin ? fromUuidSync(effect.origin) : null;
      if (origin?.name) return origin.name;
    } catch (_) { /* origin may be a dead uuid */ }
    return effect?.name ?? "Effect";
  }

  /** slug ("fortress", "all") -> [{ source, amount }] for every active grant. */
  function collectSkillLevelBonuses(actor) {
    const table = new Map();
    for (const effect of actor?.allApplicableEffects?.() ?? []) {
      if (!effect?.active) continue;
      for (const change of effect.changes ?? []) {
        const key = String(change?.key ?? "");
        if (Number(change?.mode) !== 2 || !key.startsWith(SLB_PREFIX)) continue;
        const slug = key.slice(SLB_PREFIX.length);
        if (!slug || slug.includes(".")) continue;
        const amount = evalSkillBonusValue(effect, actor, change.value);
        if (!amount) continue;
        if (!table.has(slug)) table.set(slug, []);
        table.get(slug).push({ source: skillBonusSourceLabel(effect), amount });
      }
    }
    return table;
  }

  function skillLevelBonusTable(actor) {
    let table = skillBonusCache.get(actor);
    if (!table) {
      table = collectSkillLevelBonuses(actor);
      skillBonusCache.set(actor, table);
    }
    return table;
  }

  /** Every grant lifting this skill (its own slug + _all), with source names. */
  function skillLevelBonusSources(actor, skill) {
    if (!actor || !skill) return [];
    const table = skillLevelBonusTable(actor);
    const slug = skillLevelSlug(skill.name);
    return [...(slug ? table.get(slug) ?? [] : []), ...(table.get("all") ?? [])];
  }

  // ------------------------------------------------------------
  // ONE skill-level rule (gear grants), 2026-12-06
  // ------------------------------------------------------------
  //
  // User rule (HRPG/MMO convention): a skill's level = the character's LEARNED
  // level (their own, uncontained copy; 0 if never learned) + what every worn
  // item adds. Items never "give" a separate skill: an item that grants Sonic
  // Blow is "+1 Sonic Blow" on a character at 0, so 0 + 1 = 1. One copy of the
  // skill is active (skill menu, reaction deck): the learned one, else the
  // first worn gear copy.
  //
  // An item states its amount ONE way: a "+N" change on skill_level_bonus_<slug>
  // (a hidden "<Skill> SL+N" effect, `${isEquipped ? N : 0}$`). Its stored copy
  // of the skill (a `_skill` whose system.container is the gear, level "0") is
  // only the clickable vehicle: usable, a menu entry, a reaction card. The copy's
  // own level is never an amount (12-06 Part 3; every item was migrated in Part 2,
  // tools/safe-edit/bin/_gear-sl-migrate-1206.js), so a copy whose gear has no
  // "+N" adds nothing: tools/safe-edit/bin/check-gear-skill-grants.js flags it.
  //
  // Every reader goes through skillLevelParts: SL / SL_<NAME> / SUMMONER_SKILL_LEVEL
  // (shared/skill-level.js), the reaction SL, the passive `${level}$` below, the
  // party menu.
  const GEAR_ITEM_TYPES = new Set(["accessory", "armor", "weapon", "shield"]);

  function isSkillDoc(item) {
    return String(item?.system?.props?.skill_type ?? "").trim() !== "";
  }

  /** The gear item holding this stored skill copy, or null (own skill, Arcanum child, …). */
  function gearHolderOf(actor, item) {
    const id = String(item?.system?.container ?? "").trim();
    if (!id || id === "-") return null;
    const holder = actor?.items?.get?.(id);
    if (!holder) return null;
    return GEAR_ITEM_TYPES.has(String(holder.system?.props?.item_type ?? "").trim().toLowerCase()) ? holder : null;
  }

  // Same reader as battle-director/snapshot.js skillDeclaresVersatile (this classic script cannot import it).
  function isVersatileSkill(item) {
    return item?.system?.props?.versatile === true || item?.flags?.[MODULE_ID]?.versatile === true;
  }

  function holderIsWorn(holder) {
    return holder?.system?.props?.isEquipped === true;
  }

  /** A stored copy is USABLE while its gear is worn, or unworn when it is Versatile. Only worn gear ADDS levels. */
  function storedCopyIsLive(holder, copy) {
    return holderIsWorn(holder) || isVersatileSkill(copy);
  }

  /** The "+N" an UNWORN item states for this skill, read as if it were worn. */
  function plusNIfWorn(actor, holder, slug) {
    const want = SLB_PREFIX + slug;
    let n = 0;
    for (const effect of holder?.effects ?? []) {
      for (const change of effect?.changes ?? []) {
        if (String(change?.key ?? "") !== want || Number(change?.mode) !== 2) continue;
        n += evalSkillBonusValue(effect, actor, change.value, { isEquipped: true });
      }
    }
    return n;
  }

  /** A stored level as a number, or null when blank / missing (callers keep their own default). */
  function storedLevelOrNull(item) {
    const raw = item?.system?.props?.level;
    if (raw === undefined || raw === null || String(raw).trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  /** The character's own (uncontained) copy of the named skill, or null. */
  function learnedCopyOf(actor, name) {
    const want = String(name ?? "").trim().toLowerCase();
    if (!want) return null;
    for (const it of actor?.items ?? []) {
      if (!isSkillDoc(it)) continue;
      const c = String(it.system?.container ?? "").trim();
      if (c && c !== "-") continue;
      if (String(it.name ?? "").trim().toLowerCase() === want) return it;
    }
    return null;
  }

  /**
   * The level of `item` on `actor`, in parts:
   *   base    — the learned level (null = blank stored level; the caller keeps its default)
   *   bonus   — every live grant: "+N" changes, _all
   *   sources — [{ source, amount, self?, unworn? }] behind `bonus`
   *   gear    — true when `item` is a gear's stored copy (its base is the learned level or 0)
   * `self` marks the grant of the item's OWN gear on a gear copy nobody learned, so
   * a display can show "Sonic Blow 1" rather than "0 + Sonic Katar 1".
   */
  function skillLevelParts(actor, item) {
    const sources = skillLevelBonusSources(actor, item).map((s) => ({ ...s }));
    let bonus = sources.reduce((n, s) => n + s.amount, 0);
    const holder = gearHolderOf(actor, item);
    // own copy / Arcanum child / anything not held by gear: its own level, as before
    if (!holder) return { base: storedLevelOrNull(item), bonus, sources, gear: false };
    const learned = learnedCopyOf(actor, item.name);
    if (learned) return { base: storedLevelOrNull(learned), bonus, sources, gear: true };
    // Nobody learned it: the gear is the whole level.
    const slug = skillLevelSlug(item.name);
    for (const s of sources) if (s.source === holder.name) s.self = true;
    // An unworn item's own copy reads the item's "+N" as if worn (a preview, a
    // Versatile use, its own unequip trigger): its effect is off while unworn, so
    // the table above has none of it.
    if (slug && !holderIsWorn(holder)) {
      const amount = plusNIfWorn(actor, holder, slug);
      if (amount) {
        bonus += amount;
        sources.push({ source: holder.name, amount, unworn: true, self: true });
      }
    }
    return { base: 0, bonus, sources, gear: true };
  }

  /**
   * Menus and the reaction deck offer ONE copy of a skill: the learned one, else
   * the first worn gear copy (actor item order). An unworn copy is left to the
   * equip gates (Versatile, weapon used, own unequip trigger).
   */
  function isActiveSkillCopy(actor, item) {
    const holder = gearHolderOf(actor, item);
    if (!holder) return true;
    if (learnedCopyOf(actor, item.name)) return false;
    if (!storedCopyIsLive(holder, item)) return true;
    const want = String(item.name ?? "").trim().toLowerCase();
    for (const it of actor?.items ?? []) {
      if (!isSkillDoc(it) || String(it.name ?? "").trim().toLowerCase() !== want) continue;
      const h = gearHolderOf(actor, it);
      if (h && storedCopyIsLive(h, it)) return it.id === item.id;
    }
    return true;
  }

  function withBoostedSkillLevel(effect, run) {
    const item = effect?.parent;
    if (!isOwnedSkillItem(item)) return run();
    const props = item.system.props;
    const stored = props.level;
    const { base, bonus } = skillLevelParts(item.parent, item);
    const level = Math.max(0, (base ?? (Number(stored) || 0)) + bonus);
    if (level === (Number(stored) || 0)) return run();
    props.level = level;
    try {
      return run();
    } finally {
      props.level = stored;
    }
  }

  // ------------------------------------------------------------
  // Patch 2: Actor.applyActiveEffects
  // This creates the source baseline used by false gates.
  // ------------------------------------------------------------

  // Seed AE multiply-accumulator flags to their identity (1) BEFORE every change
  // application pass. Two reasons: (a) Foundry's MULTIPLY mode over an undefined
  // value yields NaN (which is then dropped), so a stacking ×N flag needs a numeric
  // base of 1 to exist first; (b) applyActiveEffects re-applies all changes over the
  // CURRENT prepared data each pass, so the base must reset to 1 every pass or the
  // multiplier would compound across passes. This is what lets multiple items each
  // carrying a `damage_taken_mult` ×N MULTIPLY change compose (two ×2 → ×4). Read by
  // the incoming-damage ruleset (damage-ruleset.js / apply-damage-core.js).
  function seedAeAccumulators(actor) {
    // A new effect pass: the gear skill-level table is rebuilt on first use.
    skillBonusCache.delete(actor);
    try {
      foundry.utils.setProperty(actor, "flags.fabula-ultima-companion.damage_taken_mult", 1);
      // Attacker-side OUTGOING damage multiplier FAMILY, scoped by action kind
      // (Bane writes _attack ×0.5). Read by action-profile.buildPerTarget as
      // `damage_dealt_mult_all × damage_dealt_mult_<kind>`. Same seed-to-1 rationale
      // so MULTIPLY-mode AEs compose instead of NaN-ing over undefined. Seeds the
      // universal key + the damage-dealing kinds; supporting a NEW kind only needs
      // its name added to this list.
      for (const k of ["all", "attack", "spell", "skill"]) {
        foundry.utils.setProperty(actor, `flags.fabula-ultima-companion.damage_dealt_mult_${k}`, 1);
      }
      // Additive incoming-damage bumps, per element/type (e.g. Invoker "Hex":
      // target suffers +5 damage from a given element until start of caster's next
      // turn). Seeded to 0 — the IDENTITY for ADD-mode — for the same two reasons as
      // the ×N seeds above: (a) Foundry's ADD over an undefined value would drop, so a
      // stacking +N flag needs a numeric base of 0 to exist first; (b) the base must
      // reset every pass or it would compound across passes. This is what lets multiple
      // AEs each carrying a `damage_taken_increased_<type>` +N ADD change COMPOSE (two
      // Hexes on fire → +10) instead of overriding. Read PRE-affinity by the
      // incoming-damage ruleset (damage-ruleset.js) so VU/RS + class + mult scale it.
      // Supporting a NEW type only needs its name added to this list.
      for (const t of ["air", "bolt", "earth", "fire", "ice", "light", "dark", "poison", "physical"]) {
        foundry.utils.setProperty(actor, `flags.fabula-ultima-companion.damage_taken_increased_${t}`, 0);
      }
      // Check-modifier family (Cat Ears +1 DEX checks, Swimsuit +2 while Wet).
      // Bounded set — the four rolled attributes.
      for (const a of ["dex", "ins", "mig", "wlp"]) {
        foundry.utils.setProperty(actor, `flags.fabula-ultima-companion.check_mod_${a}`, 0);
      }
      // Opportunity-luck toggle, written by a mode-5 change. Seeded so that
      // DISABLING its effect actually clears it instead of leaving the last
      // value stranded on the actor forever.
      // Same for every gear-granted opportunity (charm accessories 2026-11-28).
      for (const o of ["lucky", "misfortune", "calamity", "succor", "calm", "sooth"]) {
        foundry.utils.setProperty(actor, `flags.fabula-ultima-companion.opp_${o}`, 0);
      }
      // Damage-class affinities (Ghostly Sheet: immune to Strike). Same mode-5
      // stranding as opp_lucky, and worse on equip-gated gear: `equipment-swap`
      // syncs an item's AE `disabled` to its own isEquipped, so on UNEQUIP the
      // effect stops applying entirely and the `'NA'` branch of its own
      // `${isEquipped ? 'IM' : 'NA'}$` guard can never run. Nothing un-writes the
      // last equipped value. Measured 2026-08-19: Hina kept affinity_class_strike
      // "IM" with the Sheet unequipped and took 0 from every weapon attack
      // (rawDamage 23 -> damage 0) while Hina (Backup), same item, same unequipped
      // state, read null. "NA" is the identity — classAffinityCode only honours
      // RS/VU/IM/AB, so a seeded "NA" is inert.
      for (const c of ["strike", "magic"]) {
        foundry.utils.setProperty(actor, `flags.fabula-ultima-companion.affinity_class_${c}`, "NA");
      }

      // Open-ended ADD-mode families. `skill_level_bonus_<slug>` cannot be
      // enumerated the way the lists above can — the slug is whatever skill the
      // effect names — so the base is derived from the effects themselves:
      // every ADD-mode change this actor carries against a fu flag gets a 0
      // base, unless one of the explicit seeds above already claimed the key
      // (those encode a specific identity: 1 for MULTIPLY, 0 for ADD).
      //
      // Without this, Blanche's "Provoke SL+1" compounded once per derivation:
      // measured 12 -> 13 -> 14 across three prepareData() calls, and the value
      // stored on disk climbed 1 -> 11 over five weeks as successive sessions
      // captured the inflated number. `system` never had this problem because
      // Foundry rebuilds it from _source every pass; `flags` is cloned once at
      // _initialize and reused, so it is the one place a base must be re-seeded
      // by hand.
      const NS = "fabula-ultima-companion";
      const PREFIX = `flags.${NS}.`;
      for (const effect of actor?.allApplicableEffects?.() ?? []) {
        for (const change of effect?.changes ?? []) {
          const key = String(change?.key ?? "");
          if (Number(change?.mode) !== 2) continue;      // ADD only
          if (!key.startsWith(PREFIX)) continue;
          const leaf = key.slice(PREFIX.length);
          if (!leaf || leaf.includes(".")) continue;
          if (leaf === "damage_taken_mult") continue;
          if (leaf.startsWith("damage_dealt_mult_")) continue;
          if (leaf.startsWith("damage_taken_increased_")) continue;
          // Only the four seeded above. Every other check_mod_* ADD flag
          // (check_mod_anyof_dex_ins, check_mod_opposed_anyof_dex, …) needs
          // this 0 base, or it compounds per prepareData() exactly like the
          // check_mod_dex 6 -> 9 -> 12 that 911f48b1 measured.
          if (/^check_mod_(dex|ins|mig|wlp)$/.test(leaf)) continue;
          foundry.utils.setProperty(actor, key, 0);
        }
      }
    } catch (_) { /* non-fatal: ruleset defaults to 1/0 on read */ }
  }

  function withGatedActorChanges(actor, callback) {
    if (actor) seedAeAccumulators(actor);
    if (!isEnabled()) return callback();
    if (!actor) return callback();

    if (state.actorGuard.has(actor)) {
      traceEnabledFor(actor) && pushTrace("Actor.applyActiveEffects REENTRY BYPASS", actor, {
        actorBefore: actorTraceSnapshot(actor)
      });

      return callback();
    }

    // Snapshots and the gate listing exist only for the trace; building them on every prepare cost
    // ~3 ms of an HP write (2026-11-03), so only when tracing this actor.
    const tracing = traceEnabledFor(actor);
    const before = tracing ? actorTraceSnapshot(actor) : null;
    const gateChangesBefore = tracing ? listAllGateChanges(actor) : null;

    traceEnabledFor(actor) && pushTrace("Actor.applyActiveEffects BEFORE", actor, {
      actorBefore: before,
      gateChangesBefore,
      sourceProps: clone(getActorSourceProps(actor) ?? {})
    });

    state.actorGuard.add(actor);
    state.actorPass.set(actor, makeActorPassData(actor));
    resetLadder(actor);

    const finish = (result = undefined, error = null) => {
      const after = tracing ? actorTraceSnapshot(actor) : null;
      const diff = tracing ? diffSnapshots(before, after) : null;
      const gateChangesAfter = tracing ? listAllGateChanges(actor) : null;

      traceEnabledFor(actor) && pushTrace(error ? "Actor.applyActiveEffects ERROR/AFTER" : "Actor.applyActiveEffects AFTER", actor, {
        actorBefore: before,
        actorAfter: after,
        diff,
        gateChangesBefore,
        gateChangesAfter,
        error: error ? String(error?.stack ?? error?.message ?? error) : null
      });

      clearActorPassData(actor);
      state.actorGuard.delete(actor);

      return result;
    };

    try {
      const result = withActorCache(actor, () => callback());

      return resolveMaybePromise(
        result,
        (value) => finish(value, null),
        (err) => {
          finish(undefined, err);
          throw err;
        }
      );
    } catch (err) {
      finish(undefined, err);
      throw err;
    }
  }

  function getActorPatchTarget() {
    const candidates = [
      CONFIG?.Actor?.documentClass,
      globalThis.CustomActor,
      globalThis.Actor
    ].filter(Boolean);

    const uniqueCandidates = [...new Set(candidates)];

    for (const cls of uniqueCandidates) {
      const proto = cls?.prototype;
      if (proto && typeof proto.applyActiveEffects === "function") {
        return { cls, proto };
      }
    }

    return null;
  }

  function restoreExistingActorPatch(proto) {
    if (!proto) return false;

    if (proto[PATCH_FLAGS.actorPatched] && typeof proto[PATCH_FLAGS.actorOriginal] === "function") {
      proto.applyActiveEffects = proto[PATCH_FLAGS.actorOriginal];
      delete proto[PATCH_FLAGS.actorPatched];
      delete proto[PATCH_FLAGS.actorOriginal];
      delete proto[PATCH_FLAGS.actorVersion];
      return true;
    }

    return false;
  }

  function patchActorDirect({ force = false } = {}) {
    const target = getActorPatchTarget();

    if (!target) {
      warn("Could not patch Actor.applyActiveEffects(). Patch target not found.");
      return false;
    }

    const { cls, proto } = target;

    if (proto[PATCH_FLAGS.actorPatched]) {
      const oldVersion = proto[PATCH_FLAGS.actorVersion] ?? "unknown";

      if (!force && oldVersion === VERSION) {
        state.actorPatched = true;
        state.actorPatchTarget = cls?.name ?? "Actor";
        state.actorPatchMode = "direct-existing-current";
        return true;
      }

      const restored = restoreExistingActorPatch(proto);
      console.warn(TAG, "Restored previous Actor.applyActiveEffects patch before repatching.", {
        oldVersion,
        restored
      });
    }

    const original = proto.applyActiveEffects;

    proto.applyActiveEffects = function oniAeConditionalGateActorApply(...args) {
      return withGatedActorChanges(this, () => {
        return original.apply(this, args);
      });
    };

    proto[PATCH_FLAGS.actorPatched] = true;
    proto[PATCH_FLAGS.actorOriginal] = original;
    proto[PATCH_FLAGS.actorVersion] = VERSION;

    state.actorPatched = true;
    state.actorPatchTarget = cls?.name ?? "Actor";
    state.actorPatchMode = "direct";

    console.log(TAG, `Patched ${state.actorPatchTarget}.prototype.applyActiveEffects() directly.`, { version: VERSION });
    return true;
  }

  function patchActorLibWrapper() {
    if (!globalThis.libWrapper || !preferLibWrapper()) return false;

    try {
      libWrapper.register(
        MODULE_ID,
        "CONFIG.Actor.documentClass.prototype.applyActiveEffects",
        function oniAeConditionalGateActorWrapper(wrapped, ...args) {
          return withGatedActorChanges(this, () => {
            return wrapped(...args);
          });
        },
        "WRAPPER"
      );

      state.actorPatched = true;
      state.actorPatchTarget = CONFIG?.Actor?.documentClass?.name ?? "CONFIG.Actor.documentClass";
      state.actorPatchMode = "libWrapper";

      console.log(TAG, `Patched ${state.actorPatchTarget}.prototype.applyActiveEffects() with libWrapper.`, { version: VERSION });
      return true;
    } catch (err) {
      warn("libWrapper Actor.applyActiveEffects patch failed. Falling back to direct patch.", err);
      return false;
    }
  }

  function patchActorApplyActiveEffects({ force = false } = {}) {
    if (state.actorPatched && !force) return true;
    return patchActorLibWrapper() || patchActorDirect({ force });
  }

  // ------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------

  function getActorFromInput(actorOrName) {
    if (typeof actorOrName === "string") {
      return game.actors.getName(actorOrName) ?? game.actors.get(actorOrName);
    }

    return actorOrName;
  }

  function getPatchStatusDetails() {
    const actorTarget = getActorPatchTarget();
    const effectTarget = getActiveEffectPatchTarget();

    return {
      actorPrototype: actorTarget?.cls?.name ?? null,
      actorPrototypePatched: !!actorTarget?.proto?.[PATCH_FLAGS.actorPatched],
      actorPrototypeVersion: actorTarget?.proto?.[PATCH_FLAGS.actorVersion] ?? null,
      actorHasOriginal: typeof actorTarget?.proto?.[PATCH_FLAGS.actorOriginal] === "function",

      effectPrototype: effectTarget?.cls?.name ?? null,
      effectPrototypePatched: !!effectTarget?.proto?.[PATCH_FLAGS.effectPatched],
      effectPrototypeVersion: effectTarget?.proto?.[PATCH_FLAGS.effectVersion] ?? null,
      effectHasOriginal: typeof effectTarget?.proto?.[PATCH_FLAGS.effectOriginal] === "function"
    };
  }

  function installApi() {
    globalThis.FUCompanion ??= {};
    globalThis.FUCompanion.api ??= {};

    globalThis.FUCompanion.api.activeEffectConditionalGate = {
      // Pure affinity-ladder resolution (tests): base code + entries
      // [{kind:"grant",value}|{kind:"step",n}|{kind:"cap",value}|{kind:"break",value}] → final code.
      resolveAffinityLadder(base, entries = []) {
        return resolveAffinityLadder(base, entries);
      },

      // [{ source, amount }] of gear/effects lifting this skill's level.
      skillLevelBonusSources(actor, skill) {
        return skillLevelBonusSources(actor, skill).map((s) => ({ ...s }));
      },

      // The ONE skill-level rule (see "ONE skill-level rule"): { base, bonus, sources, gear }.
      skillLevelParts(actor, skill) {
        return skillLevelParts(actor, skill);
      },

      // Is this the copy of the skill that menus / the reaction deck should offer?
      isActiveSkillCopy(actor, skill) {
        return isActiveSkillCopy(actor, skill);
      },

      status() {
        const enabled = isEnabled();
        const ok = enabled && !!state.actorPatched && !!state.effectPatched;

        return {
          ok,
          version: VERSION,
          enabled,

          strategy: "active-effect-apply-transform-source-fallback",
          falseGateBehavior: "transform-to-source-base-value",
          neverReturnsNull: true,

          actorPatched: !!state.actorPatched,
          actorPatchTarget: state.actorPatchTarget,
          actorPatchMode: state.actorPatchMode,

          effectPatched: !!state.effectPatched,
          effectPatchTarget: state.effectPatchTarget,
          effectPatchMode: state.effectPatchMode,

          debug: isDebug(),
          trace: {
            enabled: !!state.trace.enabled,
            actorName: state.trace.actorName,
            events: state.trace.events.length,
            maxEvents: state.trace.maxEvents,
            keys: [...state.trace.keys]
          },

          patchDetails: getPatchStatusDetails(),

          libWrapperAvailable: !!globalThis.libWrapper,
          preferLibWrapper: preferLibWrapper(),

          helpers: HELPERS
        };
      },

      async setEnabled(value = true) {
        await setSetting("enabled", Boolean(value));
        return this.status();
      },

      async setDebug(value = true) {
        state.debug = Boolean(value);
        await setSetting("debug", Boolean(value));
        console.log(TAG, "Debug mode:", isDebug());
        return isDebug();
      },

      setTrace(enabled = true, options = {}) {
        state.trace.enabled = !!enabled;

        if (options.actorName !== undefined) {
          state.trace.actorName = String(options.actorName ?? "").trim();
        }

        if (Array.isArray(options.keys) && options.keys.length) {
          state.trace.keys = Array.from(new Set(options.keys.filter(Boolean).map(String)));
        }

        if (Number.isFinite(Number(options.maxEvents))) {
          state.trace.maxEvents = Math.max(20, Number(options.maxEvents));
        }

        console.warn(TRACE_TAG, "Trace mode updated.", this.status().trace);
        return this.status().trace;
      },

      clearTrace() {
        state.trace.events = [];
        state.trace.seq = 0;
        console.warn(TRACE_TAG, "Trace buffer cleared.");
        return true;
      },

      getTrace() {
        return clone(state.trace.events);
      },

      getTraceTable() {
        return state.trace.events.map(e => ({
          seq: e.seq,
          label: e.label,
          actor: e.actor,

          effect:
            e.data?.effect?.name ??
            e.data?.decision?.effectName ??
            null,

          collectorSource:
            e.data?.effect?.collectorSource ??
            null,

          key:
            e.data?.change?.key ??
            e.data?.decision?.key ??
            e.data?.before?.key ??
            e.data?.after?.key ??
            null,

          gateActive: e.data?.decision?.active ?? null,
          gateValue: e.data?.decision?.value ?? null,

          fallbackValue: e.data?.fallbackValue ?? null,

          defenseBefore: e.data?.actorBefore?.keys?.defense,
          defenseAfter: e.data?.actorAfter?.keys?.defense,

          baseDefBefore: e.data?.actorBefore?.keys?.base_defense,
          baseDefAfter: e.data?.actorAfter?.keys?.base_defense,

          mdefBefore: e.data?.actorBefore?.keys?.magic_defense,
          mdefAfter: e.data?.actorAfter?.keys?.magic_defense,

          baseMdefBefore: e.data?.actorBefore?.keys?.base_magic_defense,
          baseMdefAfter: e.data?.actorAfter?.keys?.base_magic_defense,

          affinity4Before: e.data?.actorBefore?.keys?.affinity_4,
          affinity4After: e.data?.actorAfter?.keys?.affinity_4,

          affinity9Before: e.data?.actorBefore?.keys?.affinity_9,
          affinity9After: e.data?.actorAfter?.keys?.affinity_9,

          diff: JSON.stringify(e.data?.diff ?? {})
        }));
      },

      dumpActor(actorOrName = "Hina") {
        const actor = getActorFromInput(actorOrName);

        if (!actor) {
          return {
            ok: false,
            reason: "Actor not found.",
            actor: actorOrName
          };
        }

        const result = withActorCache(actor, () => ({
          ok: true,
          version: VERSION,
          actor: actor.name,
          snapshot: actorTraceSnapshot(actor),
          sourceProps: clone(getActorSourceProps(actor) ?? {}),
          gateChanges: listAllGateChanges(actor),
          effects: collectActorEffects(actor).map(effect => ({
            effect: summarizeEffect(effect),
            changes: Array.isArray(effect?.changes)
              ? effect.changes.map(summarizeChange)
              : [],
            sourceChanges: Array.isArray(effect?._source?.changes)
              ? effect._source.changes.map(summarizeChange)
              : []
          })),
          status: this.status()
        }));

        console.warn(TRACE_TAG, "Actor dump.", result);
        return result;
      },

      parse(value) {
        return parseGateSyntax(value);
      },

      test(actorOrName, value) {
        const actor = getActorFromInput(actorOrName);

        if (!actor) {
          return {
            ok: false,
            reason: "Actor not found.",
            actor: actorOrName,
            value
          };
        }

        return withActorCache(actor, () => {
          const result = evaluateGate(value, actor);

          return {
            ok: true,
            actor: actor.name,
            input: value,
            result,
            detectedEffects: collectActorEffects(actor).map(e => ({
              name: e.name,
              id: e.id,
              uuid: e.uuid,
              disabled: e.disabled,
              source: e.__oniAeGateSource ?? null,
              statuses: safeArrayFrom(e.statuses)
            })),
            status: this.status()
          };
        });
      },

      forcePatch() {
        state.actorPatched = false;
        state.effectPatched = false;

        const actorPatch = patchActorApplyActiveEffects({ force: true });
        const effectPatch = patchActiveEffectApply({ force: true });

        return {
          actorPatch,
          effectPatch,
          status: this.status()
        };
      },

      restorePatches() {
        const actorTarget = getActorPatchTarget();
        const effectTarget = getActiveEffectPatchTarget();

        const actorRestored = restoreExistingActorPatch(actorTarget?.proto);
        const effectRestored = restoreExistingEffectPatch(effectTarget?.proto);

        state.actorPatched = false;
        state.actorPatchTarget = null;
        state.actorPatchMode = null;

        state.effectPatched = false;
        state.effectPatchTarget = null;
        state.effectPatchMode = null;

        return {
          actorRestored,
          effectRestored,
          status: this.status()
        };
      },

      async selfTest(actorOrName = "Hina") {
        const actor = getActorFromInput(actorOrName);
        if (!actor) {
          return { ok: false, reason: "actor_not_found", actor: actorOrName };
        }

        this.clearTrace();
        this.setTrace(true, { actorName: actor.name, maxEvents: 1500 });

        const before = actorTraceSnapshot(actor);
        const dumpBefore = this.dumpActor(actor);

        try {
          actor.applyActiveEffects();
        } catch (err) {
          return {
            ok: false,
            reason: "applyActiveEffects_failed",
            error: String(err?.stack ?? err?.message ?? err),
            before,
            trace: this.getTrace()
          };
        }

        const after = actorTraceSnapshot(actor);
        const dumpAfter = this.dumpActor(actor);

        return {
          ok: true,
          actor: actor.name,
          before,
          after,
          diff: diffSnapshots(before, after),
          dumpBefore,
          dumpAfter,
          traceTable: this.getTraceTable(),
          status: this.status()
        };
      }
    };
  }

  // ------------------------------------------------------------
  // Startup
  // ------------------------------------------------------------

  Hooks.once("init", () => {
    registerSettings();
    state.debug = !!getSetting("debug", false);

    installApi();
    patchActorApplyActiveEffects({ force: true });
    patchActiveEffectApply({ force: true });
  });

  Hooks.once("ready", () => {
    registerSettings();
    state.debug = !!getSetting("debug", false);

    installApi();

    if (!state.actorPatched) {
      patchActorApplyActiveEffects({ force: true });
    }

    if (!state.effectPatched) {
      patchActiveEffectApply({ force: true });
    }

    console.debug(TAG, "Ready.", globalThis.FUCompanion.api.activeEffectConditionalGate.status());
  });
})();