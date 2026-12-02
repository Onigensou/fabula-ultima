# Party menu item link + items in Party Talk (v1.0.721)

From a pain point at the 11-28 session: a player couldn't show another player an item from the party menu. The Item view drew its own detail pane and never used the Item Window. The menu also covers the chat, so the Shift+click "link into chat box" flow can't work there.

Approved mockup (round 5): https://claude.ai/artifact/5ASuqi4eCRGUMBufFhNP3U

## What players get

- **Item and Equip views** now have two buttons in the item card's top-right corner, plus key hints in the bottom bar:
  - **Pin (window icon, I):** pins that item's Item Window. Press it again to close the window. Clicking a row is unchanged (select; click again for Move to…).
  - **Show party (chain, L):**
    - On exploration / dungeon / camp maps (Party Talk on), it puts `【Name】` into the Party Talk box **at the cursor**. Type "Hey, check this", press the chain, keep typing "out!", Enter. If the box is closed, the chain opens it with the item already in.
    - Where Party Talk is off (battle, events, other maps), it posts the item link straight to Foundry chat. The same item twice within 3 s posts once.
- **T inside the party menu** opens Party Talk, which draws above the menu (z 10050; Item Windows stay above at 10075). In the Ability view's skill list, T still opens the skill tree.
- **Teammates** see the item in the bubble as the game's normal item link: hover = full card, click = pinned Item Window, and the click doesn't dismiss the bubble. The talk log shows it too.
- **Ledger:** a talk line with items is also written to Foundry chat as the speaker, with real `@UUID` links.

## How it works

- `party-talk-core.js`:
  - A line now carries `items: [{ uuid, name }]` (max 3) beside its text. Each `【Name】` on that list renders as an item; edit inside the brackets and it falls back to plain text.
  - `sanitizeItems` accepts item uuids only (`Item.x` or `Actor.x.Item.y`).
  - `insertItemToken` places an item at the cursor with spacing.
  - Tests: 91 pass (`node scripts/party-talk/party-talk-core.test.mjs`).
- `party-talk-ui.js`:
  - `insertItem(uuid, name)` returns true / "full" / "too-long" / false (false = Talk off, caller posts to chat).
  - The box stays a plain `<input>` (Thai/Japanese IME); a tint layer behind it marks the items.
  - Each client resolves the item itself (`resolveUuid` + `linkHTML`); an id it can't find shows as plain `【Name】`.
- `party-menu-itemlink.js` (new): the buttons, hints, keys and the talk-or-chat decision, shared by the Item and Equip views.
- `party-menu-app.js`: keys from the Party Talk box pass through the menu; I / L reach the views; T opens Talk.
- `lt-itemwindow.js`:
  - New `isItemWindowOpen(uuid)` + `fuItemWindowChanged` hook (the menu's pin button follows).
  - Esc typed in a text box (Party Talk, chat) now belongs to that box instead of closing the top Item Window.

## Tested (lab copy of the Staging World, GM + Blumairwen + Rinri + Spectator)

- **Typing over the menu:** typed over the open menu with real keys (no menu hotkeys fired).
- **Chain:**
  - Mouse chain mid-sentence inserted at the cursor.
  - L with the box closed opened it with the item.
  - Enter sent; the bubble showed on Rinri and the Spectator.
- **On the teammate (Rinri):**
  - Hover card worked.
  - Click pinned the window and the bubble stayed up.
  - Log and chat copy were correct.
- **Pin and Esc:** pin button + I toggle the window; Esc order: talk box → pinned window → menu back.
- **Equip view:** worn slot and candidate list.
- **Talk off (scene set to conflict):** chat post once, repeat within 3 s ignored.
- **Edge cases:**
  - The 4th item was refused.
  - An edited item fell back to plain text.
  - T in the skill list stayed with the skill tree.

**Not tested:** real Thai/Japanese IME typing, two GMs, a real battle scene (only the scene-mode gate was flipped).
