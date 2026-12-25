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

## The opening and what the house does by itself
- `src/introBeat.js`: a new game wakes on the hall floor and stands up (6.6 s). Esc or Space skips it, reduced motion
  shortens it to a 0.8 s fade, and `introSeen` in the save keeps it to once. `?capture` and `?skipIntro` leave it out.
- `src/worldEvents.js`: each happens once, is saved, and never takes the controls. Test hooks:
  `__MANOR__.triggerWorldEvent(id)`, `resetWorldEvent(id?)`, `worldEventState()`.

| Event | When | What |
|---|---|---|
| `EVT_CHAIN_GROAN` | Back into the hall from the study once the drawer is open or the key is held | The chain sways, the wreck shifts 2 cm, lime dust falls |
| `EVT_HEARTH_FLARE` | The pick is taken; it waits for the examine card to close, which hides the room | The fire surges, nearly dies, recovers |
| `EVT_DOOR_FOOTSTEPS` | Within 2.2 m of the west door, after the letter or the box | The door rattles; three slow wet steps behind it; the latch is tried |
| `EVT_PORTRAIT_WHISPER` | The numerals have been showing for 0.4 s | A draught in the curtain, the lamp dips, a rustle |
| `EVT_MOONLIGHT_THRESHOLD` | Only from the test hook until Wing 3 exists | 7000 K moonlight. Wing 1 never has any |

## Wing 2 (Act II)
The rooms west of the hall. `CAMPAIGN_MODE` in `puzzleConfig.js` is `'demo'`: the west door stays locked and the brass key
opens the front door, as before. `?wing2=1` opens the west door for a look round, `?campaign=full` makes the brass key open it.

1. **Cloister** (`zone_d`). A slate says the mason fled and that his key "is where the hare was" (`workman-fled`). With the wing
   open, the revolver and its cartridges are in the walnut cabinet instead of the study.
2. **Steward's hearth** (`zone_e`). The safe room. Its door draws itself shut behind the player. Clicking the ledger saves, and the
   next visit starts at the desk. The door in its north wall is bolted from the other side.
3. **Mason's atelier** (`zone_f`). The sooted slate on the trestle shows a drawing when a torch or lantern skims it
   (`atelier-slate`): third shelf, a hare that comes apart down the middle. The mould on that shelf has two brass pins low on its
   back left; pull them and the key is inside (`mold-seam`, item `mason_key`). The slate is a hint, not a gate.
4. The bolt on the atelier's side opens the way straight back to the hearth, for good.
5. The iron door at the north end of the cloister takes the mason's key, but stays shut until Wing 3 exists.

Code: `portals.js` (which rooms are in sight, which doorways light passes), `giStream.js` (baked light per room), `wing2Builder.js`
(geometry), `wing2.js` (what things do), `batch.js` (joins static meshes).
Test hooks: `__MANOR__.portalState()`, `setPortalState(id, state)`, `getCurrentRoom()`, `teleportToRoom(id)`.

## The household

Two wax-bound servants keep Wing 2: one walks the cloister, one the atelier. They are in the house only once the west door is no
longer locked, so the demo that ends in the hall never meets them. `?calm=1` leaves them out.

- They see light, not people: a held flame at five metres is noticed in under a second, a dark crouching player hardly at all, and
  nobody from behind. A hooded lantern counts as dark.
- They hear steps (by floor and gait), doors, shots, the shutter and a reload. Sound goes through doorways; shut doors dull it.
- They open closed doors, never locked ones, and never enter the steward's office. One that follows the player there stops outside,
  tries the handle once and goes to the far end of the cloister, so the doorway is always free to leave by.
- A swing costs 24 of 100. Shove as it lands to turn it aside. Two shots to the head put one down, a leg brings it to its knees,
  the aimed bull's-eye blinds it for a moment (the light must leave its face before that works again).
- Beaten, the player wakes at the ledger if a page was sealed there, otherwise in the hall. Bag, doors and notes stay as they were.
  Servants that were put down stay down; the others are back at their posts.

Code: `nav.js` (routes through doors, A* inside a room), `ai/enemyManager.js` (what they notice and do), `ai/archetypes.js` (all the
numbers and who starts where), `ai/soundBus.js` (`emitSound`, the noise table), `ai/waxPlaceholder.js` (body and clips built in code
until `assets/models/enemies/wax_servant.glb` exists; same bone and clip names), `ai/defeat.js` (the card).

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
