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
The torch (the bull's-eye lantern) is in the bag from the start. The candle and lantern do NOT reveal the painted numerals; only the torch beam, and only when it strikes the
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
| `EVT_MOONLIGHT_THRESHOLD` | The glazed doors to the conservatory open for the first time | 7000 K moonlight comes up in the glass house. Wing 1 never has any |
| `EVT_WINCH_TOLL` | The first turn of the winch | One stroke of the great clock through the whole house. The majordomo hears it too |
| `EVT_MIDNIGHT_UNBIND` | The watch goes into the cradle | Every flame dips, and the clocks begin to move |

## Wing 2 (Act II)
The rooms west of the hall. In the demo (the default) the west door stays locked and the brass key opens the front door.
`?mode=full` is the whole house: the brass key opens the west door instead, and the front door is sealed until the end. The two keep separate
saves (`manor-progress`, `manor-progress-full`), and the demo's end card leads into the full house. `?wing2=1` opens the west door of the demo for a look round.

1. **Cloister** (`zone_d`). A slate says the mason fled and that his key "is where the hare was" (`workman-fled`). In the whole house
   the revolver lies in the study and its spare cartridges are in the walnut cabinet here; with `?wing2=1` both are in the cabinet.
2. **Steward's hearth** (`zone_e`). The safe room. Its door draws itself shut behind the player. Clicking the ledger saves, and the
   next visit starts at the desk. The door in its north wall is bolted from the other side.
3. **Mason's atelier** (`zone_f`). The sooted slate on the trestle shows a drawing when a torch or lantern skims it
   (`atelier-slate`): third shelf, a hare that comes apart down the middle. The mould on that shelf has two brass pins low on its
   back left; pull them and the key is inside (`mold-seam`, item `mason_key`). The slate is a hint, not a gate.
4. The bolt on the atelier's side opens the way straight back to the hearth, for good.
5. The iron door at the north end of the cloister takes the mason's key. In the demo it stays shut all the same.

Code: `portals.js` (which rooms are in sight, which doorways light passes), `giStream.js` (baked light per room), `wing2Builder.js`
(geometry), `wing2.js` (what things do), `batch.js` (joins static meshes).
Test hooks: `__MANOR__.portalState()`, `setPortalState(id, state)`, `getCurrentRoom()`, `teleportToRoom(id)`.

## Wing 3 (Act III, `?mode=full` only)
Two relics open the bronze door, in either order. Everything is saved as it happens in `progress.wing3`.

1. **Rotunda** (`zone_g`), by the mason's key. The bar on the tall doors lifts from this side and joins it to the hall for good. The winch
   wants a crank; the horologist's log says what he hid in the clock's weight.
2. **Conservatory** (`zone_h`). The iron crank and a cut crystal are lying there. The crystal goes in the heliostat, which then throws the
   moon on three marble stones under the black water: VII on the lowest step, IV, XI on the highest (`cistern-plaques`). The log says the bells
   speak in the order of the stair. Struck so, they drain the basin and the **bell clapper** is on the step. A wrong bell only starts the
   count again. The garden door unbolts from here into the atelier.
3. Back in the rotunda three turns of the winch lower the weight, and the **escapement wheel** is behind its hatch. The first turn is loud.
4. **Reliquary** (`zone_i`). The lever beside the bookcase opens it into the study for good. The Count's confession says why every clock stands at
   11:47. The pocket watch from the study goes in the cradle, runs to midnight, and the collar lets go of the **hare signet key**.
5. That key opens the front door on the morning.

No way to get stuck: relics, crank, crystal and watch leave the bag only when they are set where they belong; the bells can be tried for ever; and
from the reliquary the bookcase always leads back to the study, where the watch is.

Code: `wing3Builder.js` (geometry), `wing3Puzzles.js` (what things do). Test hook: `__MANOR__.wing3.state()`.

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

In the whole house there are two more, so four at most:

- **The vesper stalker**, in the glasshouse. Nearly blind: a lantern beyond four metres is nothing to it. It hears almost twice as well as the
  others, and lunges. The aimed bull's-eye stops it for three seconds, and whatever hits it then counts 1.8 times; but a shot tells it exactly
  where to go. Quiet and dark is the way past.
- **The wing warden**, from the clock's first stroke on. He walks the hall, the cloister, the rotunda and the study, and you hear his bell before you
  see him. No light troubles him and his breastplate turns two thirds of a shot. The slot in his mask does not; enough shots there put him on
  one knee for six seconds. He is slow. Walk round him.

Code: `nav.js` (routes through doors, A* inside a room), `ai/enemyManager.js` (what they notice and do), `ai/archetypes.js` (all the
numbers and who starts where), `ai/soundBus.js` (`emitSound`, the noise table), `ai/bodyKit.js` (skeleton, sculpting and clips) with
`ai/waxPlaceholder.js`, `vesperPlaceholder.js` and `wardenPlaceholder.js` (bodies built in code until `assets/models/enemies/<archetype>.glb` exists; same bone and clip names), `ai/defeat.js` (the card).

## Bullet holes and reflections

- `decals.js`: 96 holes in one instanced mesh, the oldest makes room for the newest. What a hole looks like comes from the material's name
  (`matterOf` in `physics.js`). It is cut by a height map made at start-up, lit by the room's own lights, and goes with a door or a body.
  A flat shot (more than 72 degrees off the normal) on metal glances off. Test hooks: `__MANOR__.decalStats()`, `clearDecals()`.
- `pmremBaker.js`: what polished things reflect. The player's room is drawn once into a cube, a face a frame, and again only when a world event
  changes its light. The baked GI stands in outside that room. Test hooks: `__MANOR__.reflections()`, `rebakePMREM(room)`; `?reflections=0` turns it off.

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
