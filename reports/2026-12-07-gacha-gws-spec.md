# Gun / Whip / Spear gacha sets — approved build spec (12-07)

Source of truth: review page https://claude.ai/artifact/3WmkWVoGKCnM4ko1y5q9cd (round gw-r8, db `reviews` gw-r1..r6) + user calls 12-07 after the balance pass.
All pieces **Rare**. 2pc on the Rare budget, 3pc on the Legendary budget. Branch `feat/gacha-gws` (worktree `worktrees/gacha-gws`).
Text: Genshin style, exact formulas, statuses/keywords only LINKED (rules live in their journal + keyword-registry DESC hover tooltip).

## Gearwright — epithet "The Barrel Never Cools", filler **Arm of the Law** (author + raise to Rare)

**Arquebus Mk. II** — Firearm · Two-handed · Ranged · Martial · Accuracy 【DEX + INS】 +1 · Damage 【HR + 10】 Physical · 3200z
Icon `Item Icon/Weapon/FF Brave Exvius Weapon/Gun/Icon-Romandan_Pistol.webp`. Flavor: "Every screw hand-turned. Every shot a little hotter than the last."
- When you hit with an attack using this weapon, gain 1 [Heat]. Max 3. You can't gain Heat while [Overheated].
- You may perform the skill 【Heat Blast】.
- **Heat Blast** — Cost 1 Heat · One creature · Skill · not while Overheated. "Attack with this weapon. It deals **135%** damage. Then you are [Overheated] until the end of the next round." (user call 12-07: 125 → 135)
- **Overheated** (NEW status): your attacks with firearms deal 5 extra damage; you can't gain Heat or perform Heat Blast. Full new-status checklist (feedback_new_status_update_huds).
- **Heat** = gauge, max 3 (persistent counter, Veil / Moondew pattern). Tooltip: "Gained when you hit with the Arquebus. Max 3. Spent by Heat Blast."

**Gunsmith's Coat** — Armor · Non-martial · DEF +1 · MDEF +1 · 2600z · icon `Item Icon/Armor/FF Brave Exvius/Icon-Laguna%27s_Jacket_%28FFVIII%29.webp`
Flavor: "Pockets for bolts, pockets for powder, and one pocket nobody is allowed to open."
- After you perform the 【⚗️Inventory】 action, your first firearm attack before the end of your next turn gains +3 Accuracy, and the first creature it hits takes 【5 + ¼ level】 extra damage. (user call 12-07: +5 → 5 + ¼ level)

**Calibration Goggles** — Accessory · 1800z · icon `Item Icon/Armor/FF Brave Exvius/Icon-Sniper_Goggles.webp`
Flavor: "The left lens reads wind. The right lens reads regret."
- Your attacks gain [Conquer] 5: learn the target's Affinities.
- Once per turn, when you hit a creature [Vulnerable] to the hit, it takes 5 extra damage.

**2pc Primed:** Start each conflict with 1 Heat. Critical successes with a firearm give 1 extra Heat.
**3pc Overdrive:** Your [Overheated] status gives 15 extra damage instead of 5.

## Velvet Tyrant (whip) — epithet "Pain Is the Lesson", filler **Midnight Mistress** (author + Rare)

**Discipline** — Flail (whip) · One-handed · Melee · Accuracy 【DEX + WLP】 · Damage 【HR + 8】 Physical · 3000z
Icon `Item Icon/Weapon/FF Brave Exvius Weapon/Whip/Icon-Serpentbone_Whip_of_the_Crimson_Lily.webp`. Flavor: "She only hurts the ones she believes in."
- Attacks with this weapon against an ally hit automatically.
- After an ally takes damage from this weapon, they recover HP equal to 50% of it. An ally the hit reduced to 0 HP doesn't recover.
- Once per round, when you hit an ally with this weapon, they may immediately perform a free 【Attack】 with a weapon they have equipped. (keeps HR)

**Velvet Corset** — Armor · Non-martial · DEF +1 · MDEF +1 · 2600z · icon `Item Icon/Armor/FF Brave Exvius/Icon-Black_Leather.webp`
Flavor: "Tight-laced, iron-boned, and not for your comfort."
- When you hit an ally with a Flail, they gain [Energized] and [Clarity] until the end of their next turn.

**Velvet Choker** — Accessory · 2000z · icon `Item Icon/Valkyrie Connect/Kitty_Collar_(Sp.)_icon.webp`
Flavor: "Say the word and it stops. Nobody has ever said the word."
- Your Flail attacks can't reduce an ally below 1 HP and deal no damage to an ally in [Crisis].
- When you hit an ally with a Flail, recover 5 MP.

**2pc Shared Pain:** When an ally you hit with a Flail this round hits a creature, that creature takes extra damage equal to the HP your whip took from that ally, after any HP they recovered from it (once per round).
**3pc Queen's Command:** Once per scene, you may perform the skill 【Queen's Command】: attack every ally with a Flail (automatic hit). Each ally hit recovers HP equal to 50% of the damage, then may immediately perform a free 【Attack】.

## Valkyrie's Descent (spear) — epithet "Feathers and Falling Stars", filler **Last Hope** (author + Rare)

**Valkyrie Pike** — Spear · Two-handed · Melee · Martial · Accuracy 【DEX + MIG】 +1 · Damage 【HR + 12】 Physical · 3200z
Icon `Item Icon/Valkyrie Connect/Valkyrie_Spear_(Sp.)_icon.webp`. Flavor: "Point it at the sky, and the sky remembers you."
- You may perform the skill 【Jump】.
- **Jump** — 10 MP · Skill · until the start of your next turn. "You leap and gain [Flying] until the start of your next turn. Then you land: you stop Flying and perform a free 【Attack】 with this weapon against one creature. It gains [Pierce] and deals **125%** damage. If you were already Flying, this Flying replaces it. If your Flying ends before then, you don't land this way. You can't Jump on the turn you land." (Pike L20 18.5 accepted by user 12-07)

**Valkyrie Plate** — Armor · Martial · DEF 11 · MDEF +1 · 2800z · icon `Item Icon/Armor/FF Brave Exvius/Icon-Kain's_Armor_(FFIV).webp`
Flavor: "Silver wings that never learned to fold."
- Once per round, while you are [Flying], when an ally in [Crisis] is targeted by an attack, you may stop Flying to become the target instead. Then perform a free 【Attack】 against the attacker.

**Valkyrie Circlet** — Accessory · 2000z · icon `Item Icon/Fantasy Life I/Armor/Valkyrie_Helm.webp`
Flavor: "The wings are for show. The fall is not."
- Your attacks with [Pierce] deal 75% damage on a miss instead of 50%.
- Your spear attacks gain +1 Accuracy.

**2pc Lance Mastery:** All your spear attacks gain [Pierce].
**3pc Valkyrie's Choice:** When you land from Jump, one ally in [Crisis] recovers HP equal to the damage you dealt.

## Banners
Code-built (gacha-banners.js): RollTable per banner, title = main set, lead = main weapon icon, epithet = RollTable description `<p>…</p>`. Clone the Caster banner tables (CasterBnrSage001 pattern), folder QGWhvmRAHt4ibvnG.

## Build order
0. Engine checks (ally-target attack, affinity reveal = api.recordLearnedAffinities, Pierce miss %).
1. Gearwright + Arm of the Law + Overheated status/HUDs + banner.
2. Valkyrie's Descent + Last Hope + banner.
3. Velvet Tyrant + Midnight Mistress + banner (after ally-attack engine).
Each: migration in data-migrations/, snapshot-runner check, parity/census, report; then push gate, world export, ALL save slots patched (slotdiff), feature-ledger row.
