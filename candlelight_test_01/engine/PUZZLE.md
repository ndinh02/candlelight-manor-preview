# Candlelight Manor: escape puzzle (v1)

You are shut in three rooms (hall, study, parlor) with a broken chandelier in the middle of the hall.
Goal: open the new locked door in the hall.

## Tone
- Door, lock, drawer and box messages: short, plain, clear ("The door is locked. The keyhole has a double bow.").
- Clues in the letter, on objects and in the notes page: oblique and a little poetic. Never name the mechanism
  (no "torch", "flashlight", "numbers", "digits", "code", "pick", "shine a light"). Say it the way a house would.
- Failure is informative, never silent: every wrong use says what is wrong in one line.
- No dead ends and no soft locks: no item can be lost or used up, and every step can be redone.
- All UI docks to a side or corner, never the middle of the screen. Everything is built in code (no
  generated textures, models or audio; sounds are events only, see audio/README.md).

## The chain
| # | Where | Player does | Result |
|---|---|---|---|
| 1 | Hall | Clicks the door or its lock | "The door is locked. The keyhole has a double bow." Goal is clear |
| 2 | Parlor | Reads the letter | Poetic pointers: a leaning bust, a portrait that answers only to light from the side |
| 3 | Study bookcase | Examines the leaning bust and flips it over | Etched line under the base and a small brass pick taped there; Take pick |
| 4 | Study desk | Uses the pick on the drawer | Drawer slides open: a brass box with four dials |
| 5 | Study | Tries codes | Wrong: a click and "Nothing gives." After 3 wrong tries a poetic nudge lands in the notes |
| 6 | Parlor | Holds the torch at the portrait from the side | Four numerals rise out of the glaze (CODE), a note is written |
| 7 | Study | Enters the code | The box opens: the key |
| 8 | Hall | Uses the key on the door | Door opens, light floods in, end card (Play again) |
The pick used on the door says: "The pick is too slight for this lock." The key on the drawer or box: "It does not fit."
The candle and lantern do NOT reveal the painted numerals; only the torch beam, and only when it strikes the
canvas at a glancing angle (raking light).

## Ids and events
See `src/puzzleConfig.js` (CODE, ITEM, TARGET, EVENT, CLUE, announceClue, giveItem). Clue authors dispatch
`manor:clue` with their own title and text; the notes page only stores and shows them. The pick reaches the bag
through `manor:give` {id:'pick'}.

## Who owns what (three agents in parallel; keep edits inside your area)
- **core** (branch puzzle-core): `src/puzzle.js` (state, use rules, persistence in localStorage `manor-progress`,
  event listeners), door + lock + hanging hare knocker + desk drawer + brass box with four dials (new
  `src/puzzleProps.js`), "Use" mode in the bag, a Notes tab in the bag, the dial panel (docked left), end card,
  New game in the panel, new sound events, the `pick` item def and model, key becomes the box's reward (no longer
  lying on the desk). Test hooks: `__MANOR__.puzzleState()`, `__MANOR__.giveItem(id)`.
- **portrait** (branch puzzle-portrait): hidden numerals in the portrait canvas that only the torch beam reveals at a
  raking angle, `src/portraitClue.js`, a small hook in animate(), and the poetic letter text in items.js.
- **bust** (branch puzzle-bust): one distinct leaning bust on the study bookcase, an etched underside with a pick taped
  to it, examine view that tumbles fully (see the underside), underside detection, a Take-pick action in the
  examine card that calls `giveItem('pick')`.
