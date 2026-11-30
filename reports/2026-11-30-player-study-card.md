# Player Study card: the ally's Inspect card matches the monster one (to-do 27)

For: sarunphat. Battle Inspect (`battle-director/unit-inspect/`) and the Party Menu Bonds view are yours;
this changes both. Approved mockup: claude.ai/artifact/4U5SM4VGhnpdsZTXgEkzK9 (round 4).

## What changed for the table
Alt-hover and Alt+Click on an ally open a card with the monster card's shell: a portrait crest, class
chips (gold = mastered) and Fabula Points in an evergreen header. Guests and summons get a violet frame
and read "Ally", even when a player owns them. Left column: IP and Zero Power gauges, weapon efficiency
and status rows join the old vitals, dice and affinities. Tabs: Effects, Passive, Equipment (an equip
list, click or Up / Down), Actions, Profile. The hover peek matches. Still 820 x 572.

Everyone sees each PC's actions, Fabula Points and bonds there (the host's call).

## Code (v1.0.714, branch feat/player-study-card)
- `hero-model.js` (new): the ally facts. It decides nothing itself: attacks come from snapshot.js
  (`resolveAttackerWeapon`, `resolveVirtualAttacks`, `resolveUnarmedStrike`, or the Attack items when
  `getActorKind` is not "pc"), skills from `skillsOf` + `skillAccess`, gear from `equipped-gear.js` with
  the item card's numbers and set tiers. The hover peek skips gear, actions and bonds (`peek: true`).
- `hero-render.js` (new): header, left column, tabs, peek, styles (`heroCss(root)`).
- `hero-rules.js` + test (new): the pure rules.
- `inspect-model.js`: adds `m.hero` for allies. A PC is a player-owned actor with class levels.
  **Rule change, allies only:** a non-temporary effect that lives on the unit's own item is never a
  Debuff (Ring of Magma's Ice Vulnerability now sits under Passive).
- `inspect-render.js`: `renderFrame`, `renderPeek` and `tabsOf` branch on `m.hero`; the old ally layout
  and its `.fui-stat*` styles are gone. The tab bar and foot are now shared helpers.
- `unit-inspect.js`: `S.ui.eq`, the `equip` action, Up / Down on the Equipment tab (eaten, so a target
  picker underneath does not move). A live refresh keeps an ally card's scroll.
- `party-menu-bond-data.js` (new): `bondsOf` and the portrait visibility rule, moved out of
  `party-menu-view-bonds.js` unchanged, so both views share them.

No world data, no migration, no new `module.json` script entry. A page reload picks it up.

## Verified
Sandbox copy of the world, GM plus a player client, in a battle (four PCs, Kalina, summons, Rakshasa):
- Enemy cards: 336 renders (7 creatures, GM and player, three Study caps, all tabs, peek, with and
  without a Study result) identical to v1.0.713, ignoring whitespace. Study reveal steps identical.
- 24 of 24 checks as GM and player: live HP / MP, Crisis, KO, HP over Max, guests, keys, Alt-hold, peek.
- Alt+Click pin, Tab through all nine units, an open target picker (Up / Down and Esc stay on the card),
  26 status resistances in 572 px, unequipping while open, and the Party Menu Bonds view.
- `hero-rules` and `live-details` tests pass. The skill-regression compute suite was not run: no engine
  file changed.

Not yet seen: a real session, and a real Study played through by a player (the reveal was driven by API).

## Seen, not changed
- `Grave Toll`'s icon path (`icons/magic/death/skull-humanoid-crown-white.webp`) does not exist, so its
  row has no image, and its chip reads "HP −43 +1".
