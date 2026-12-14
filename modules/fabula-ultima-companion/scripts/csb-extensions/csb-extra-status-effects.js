/**
 * [ONI] CSB extra status effects — fabula-ultima-companion
 * ---------------------------------------------------------------------------
 * Adds status effects to CONFIG.statusEffects from module code, next to the
 * ones CSB loads from its `customStatusEffects` world setting.
 *
 * Why code and not the setting: the setting lives in the world's `settings`
 * LevelDB store, which also holds per-session churn (users, scene state…) that
 * world commits deliberately leave out. A status registered here ships with
 * the module like any other code change.
 *
 * Each entry has the same shape CSB uses: { id, name, img, linkedEffectId }.
 * `linkedEffectId` is the template Active Effect's id on the Debuff library
 * item (Item.XVOWOq9oUmEECGrU); with Convenient Effects active CSB resolves it
 * through CE, exactly like Bane. An id already present (e.g. someone later
 * adds the same status in CSB's Status Effects dialog) is skipped, never
 * duplicated.
 *
 * Runs on `setup`: CSB assigns CONFIG.statusEffects synchronously in its own
 * `init`, so by `setup` the list is final.
 *
 * ⚠ IIFE-wrapped: module.json scripts are CLASSIC scripts sharing one global
 * lexical scope (see csb-template-layout-dedup.js).
 */

(() => {
    const TAG = '[CSB-ExtraStatus]';
    const ICON = 'https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/FFXIVIcons%20Battle(PvE)/';
    const BUFF = 'https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/';

    // Added 2026-11-10: Armor Break / Magic Break (DEF / M.DEF x0.75, rounded up).
    const EXTRA = [
        { id: 'ArmrBreakStatId1', name: 'Armor Break', img: ICON + '07_MNK/rockbreaker.png',       linkedEffectId: 'ArmrBreakAE00001' },
        { id: 'MagcBreakStatId1', name: 'Magic Break', img: ICON + '17_PCT/Role_Actions/Addle.png', linkedEffectId: 'MagcBreakAE00001' },
        // Added 2026-11-20: Corroded (Nox Viper, −2 DEF a stack; AE seeded by
        // data-migrations/2026-11-20-nox-legion-author.js).
        { id: 'CorrodedStatId01', name: 'Corroded',    img: ICON + '14_SMN/bio.png',              linkedEffectId: 'CorrodedAE000001' },
        // Added 2026-11-27: Stunned (turn-start MIG+WLP DL 10 recovery check; AE
        // seeded by data-migrations/2026-11-27-stunned-sleep.js).
        { id: 'StunnedStatId001', name: 'Stunned',     img: BUFF + 'Stun.png',                    linkedEffectId: 'StunnedAE0000001' },
        // Added 2026-12-15: Napping (Power Nap, NFA Heroic; AE seeded by
        // data-migrations/2026-12-15-nfa-merchant.js).
        { id: 'NappingStatId001', name: 'Napping',     img: BUFF + 'Sleep.png',                   linkedEffectId: 'NappingAE0000001' },
    ];

    Hooks.once('setup', () => {
        if (!Array.isArray(CONFIG.statusEffects)) return;
        const have = new Set(CONFIG.statusEffects.map((s) => s?.id));
        let added = 0;
        for (const s of EXTRA) {
            if (have.has(s.id)) continue;
            CONFIG.statusEffects.push({ ...s });
            added++;
        }
        // 2026-11-27: Panic gave Stun.png to Stunned. Its status comes from CSB's own
        // list (world setting), so swap the icon here rather than rewrite the setting.
        const panic = CONFIG.statusEffects.find((s) => s?.id === '8LN8tDQjON508Rqm');
        if (panic && String(panic.img ?? panic.icon ?? '').endsWith('Stun.png')) {
            const img = ICON + 'BLU/eerie_soundwave.png';
            if ('img' in panic || !('icon' in panic)) panic.img = img;
            if ('icon' in panic) panic.icon = img;
        }
        console.info(`${TAG} added ${added} status effect(s).`);
    });

    // 2026-12-15: a seeded AE can land on the Debuff library under a re-rolled id
    // (the v1.0.806 boot stored Napping as e4JRde9d1KqEyb0b even though the
    // migration created it with keepId). CSB passes linkedEffectId as the ONLY
    // key to Convenient Effects' findEffect, which then matches on id or
    // ceEffectId: neither hits, and the status toggles on as a bare icon without
    // the AE's changes. So once documents exist, point any of OUR entries whose id
    // is missing at the library AE with the same name. Status ids are untouched.
    // Exposed for the snapshot check (checks/nfa-merchant.js); returns the names repointed.
    const repairLinks = () => {
        const fixed = [];
        try {
            const box = game.items?.get('XVOWOq9oUmEECGrU');
            if (!box) return fixed;
            const ours = new Set(EXTRA.map((s) => s.id));
            for (const s of CONFIG.statusEffects ?? []) {
                if (!ours.has(s?.id) || !s.linkedEffectId || box.effects.get(s.linkedEffectId)) continue;
                const ae = box.effects.find((e) => e.name === s.name);
                if (!ae) continue;
                console.info(`${TAG} ${s.name}: linked AE ${s.linkedEffectId} not on the Debuff library; using ${ae.id} (same name).`);
                s.linkedEffectId = ae.id;
                fixed.push(s.name);
            }
        } catch (e) {
            console.warn(`${TAG} linked-AE repair failed`, e);
        }
        return fixed;
    };
    globalThis.__fuRepairExtraStatusLinks = repairLinks;
    Hooks.once('ready', repairLinks);
})();
