# Techno Fantasy Atlas classes: Esper, Mutant, Pilot (v1.0.807, 2026-12-15)

Plan and review page: https://claude.ai/artifact/GnBjtmzuCSVT1QLV65DRqA (rounds r1 to r6; all 44 skills, every decision and all 24 animations approved).
Tiers: Esper Intermediate, Mutant Intermediate, Pilot Complex (own HUD).

## Esper (migration 2026-12-15-tfa-esper)
- Atmokinesis, Gravitokinesis, Photokinesis and Psychic Shield were always-on effects (both elements at once, no prompt, no MP, no Brainwave Clock). All four are rebuilt on the Thermokinesis pattern:
  - a damage offer with an element pick;
  - 5 MP, +2 damage of that element, and one Brainwave Clock section;
  - Gravitokinesis grounds flying targets.
  - The old always-on effects are switched off, not deleted.
- Psychic Field: the gifts and Psychic Shield also trigger on any ally's hit or on an attack against an ally (a new observer scan for bystanders).
- Psychic Shield: raises DEF to WLP die + clock × 2 when the roll lands between the two, so the hit misses.
- Psychic Backlash: triggers when the Esper loses an Opposed Check (new trigger `creature_loses_opposed_check`).
- Clairvoyance:
  - a question box whispered to the GM, with the GM's answer whispered back;
  - once per NPC;
  - the Bond route works too.
- Hypercognition also applies to Chanter verses.
- Fjord gained the Psychic Gifts skill (SL 2) that his gifts were missing.

## Mutant (migration 2026-12-15-tfa-mutant)
- Theriomorphosis:
  - pays a third of current HP, then a "choose up to 2" menu of learned forms (3 with Greater, plus one extra action);
  - forms end on Guard, knock-out or re-use.
- All 12 therioforms automated:
  - die steps for Arpaktida, Dynamotheria and Tachytheria;
  - Placophora's Defense floor;
  - Polypoda strikes up to 3 creatures;
  - Pterotheria flies and is grounded by air, bolt or ice damage;
  - Arpaktida +5 against a target in Crisis;
  - Amphibia +5 on recovery and a cleanse;
  - element forms retype damage, and hits of 20+ HP inflict their status;
  - Dynamotheria and Tachytheria add +1 clock section on Might or Dexterity clock checks (rituals and events).
- Level Up teaches one form per Theriomorphosis level.
- Battle end asks whether to keep the forms for 10 MP.
- Genoclepsis:
  - reveals the NPC's Species to everyone;
  - the GM picks SL forms, with the book's suggestions highlighted;
  - the player can then manifest them at once.
- Biophagy: recovers SL × 5 HP (plus MP with Neurophagodia) after making a foe lose HP while in Crisis.
- Ecdysis and Greater Ecdysis: pay 10 HP for Resistance to non-physical damage; Greater adds "clear statuses" and "end Scene spells".
- The `tfaForms` flag mirrors the active forms for the battler look.

## Pilot (migration 2026-12-15-tfa-pilot)
- Vehicles (Steed, Exoskeleton, Mecha):
  - the 35 modules are real weapon, armor and support items (book stats);
  - the frame is picked on the first Garage visit;
  - modules are learned in the Garage: 3, then 2 more per SL.
- The book's rules are enforced:
  - enabled cap 3 + SL, with Aerial counting as two;
  - cumbersome weapons are refused with the reason;
  - frame-only modules, no duplicate support modules;
  - main and off hand, shield set aside.
- Boarding and leaving:
  - Board is an Objective action: modules take the hands and the armor slot, and your own gear comes back on Leave (free).
  - Battle start asks "Board now?".
  - Passengers ride with the Seat module.
- Compression Tech: Stow (free) and Call (2 IP, free with an Exoskeleton, +1 FP after an Overload Burst).
- Skills:
  - Heart in the Engine: Overdrive, Brace or Purge at turn start, 10 MP (free with a Steed).
  - Flexible Configuration: a swap on Guard or the Equipment action.
  - Strong Grip: may use Might for the check.
  - Counterstrike: a ranged hit on someone aboard costs the Pilot 1 IP and hits the attacker back.
  - Machine Gun: two attacks, through the engine's two-weapon path.
  - Secondary Offensive: a free attack with a disabled weapon module.
- Heroics:
  - Steel Witch: swap, +5 spark or +10 mend.
  - Overload Burst: survive at 1 HP, eject, and the vehicle bursts on one foe.
  - Dynamic Synchronization: pick a partner, who may act next.
- HUD (approved r6):
  - The Vehicle panel docks above the control plate, with the r1 header, a cyber-blue fill and the silhouette with square slots. The other players see a read-only copy.
  - The Garage page in the Party Menu: drag and drop, hover tooltips, the System check list, and Vehicle look (default art, or the character's own sprite for each frame from the asset library).

## Animations (24 approved takes, module-borne family "tfa", migration 2026-12-15-tfa-anims)
- `tools/move-engine/moves/tfa/` holds byte copies of the approved mockup files; the build fails if they drift.
- Bundle: `scripts/tfa/tfa-anims.js`. Router: `scripts/tfa/tfa-anim.js`, plus the attack-takeover `tfa` line.
- Persistent battler layers (`scripts/tfa/tfa-layers.js`): the vehicle (default art, or the character's custom look) and the Mutant's lasting form looks. They hide while an animation plays.
- 104 new Forge assets under Animation/pixelfx/ and Animation/TFA/pilot/ (uploaded, sizes verified).
- Unavoidable differences from the mockup (the layers are drawn over the token, so nothing sits behind it):
  - Exoskeleton: front plate only.
  - Mecha: hides the token's body while driving.
  - Steed: the rider is not raised onto the seat.
  - Pterotheria: a ground shadow instead of a lift.
  - Dynamotheria: no body scale.
  - Clip back layers: drawn in front, faded.

## Checks
- Runner, headless:
  - tfa-esper: every scenario passes.
  - tfa-mutant: 21/21.
  - tfa-pilot and tfa-pilot-fsm: pass. Overload, Witch, Flex on Guard, Counterstrike, the Machine Gun double attack, Secondary Offensive, Heart and Board/Leave are all exercised.
- Anim tests: tfa-dry all pass; tfa-anim 20/20; tfa-layers 15/15.
- Integration on the merged branch with NFA v1.0.806:
  - hfa-classes, hfa-chanter, nfa-floralist and nfa-invoker show no regressions.
  - Two merge fixes:
    - the Chanter spec keeps the Esper's mc_hc step;
    - the Mutant migration ignores the anim steps.
  - All 8 new migrations run twice on a full world with 0 writes.
- check-esm passes on every changed module file.

## Not automated / deviations (decided by default while the user slept)
- Mutant:
  - The element retype is an automatic passive, switched off in the Passive Manager, not a switch on the action card.
  - Ending forms at will is done by the GM.
  - Genoclepsis fires once per NPC per battle.
- Pilot:
  - Power, Turbo, Sensor, Seafarer and Excavation are labels only.
  - Aerial's pauses (air, bolt or ice damage, Crisis, Guard) are not automated.
  - Dynamic Synchronization's die swap and its free attack with the partner's module are not automated.
  - Call is an Objective option, not an Inventory action.
  - Magistatic covers spells only.
  - The battle-start board prompt goes to the Pilot only.
- Esper:
  - Life Transference does not add the Cognitive Focus bonus.
  - Clairvoyance's once-per-NPC limit is shared by unlinked tokens of the same NPC.
  - Navigator is left to the GM.

## Owed
- A real-table look: the layers under the 3D camera, the docked Vehicle panel, and the Garage on a player client with spectators.
- Live checks:
  - Pilot DEF/MDEF while driving (the runner showed armor effects off for every armor swap);
  - the Board/Call panel buttons with the real action menu;
  - the Dynamic Synchronization hand-off;
  - Witch Mend;
  - Flexible Configuration on the Equipment action;
  - Ecdysis against non-physical damage.
- Level Up picks for the three classes.
