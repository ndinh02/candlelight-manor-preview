# 🔔 Candlelight Manor: Adding Sounds

![The Moonlit Conservatory, where the bells hang](../../docs/screenshots/conservatory.jpg)

1. Put the audio file in this folder (`.mp3`, `.wav` or `.ogg`).
2. Add it to `sounds.json` under the event that should play it.
3. Reload the page and click once (browsers block audio until the first click).

No code changes are needed. An event with no file is silent.

| Event | When it plays | Good length |
|---|---|---|
| `ambience` | Loops the whole time: fire crackle, room tone, wind | 20-60 s, seamless loop |
| `footstep` | Every step while walking. Give several files and one is picked at random. Also the fallback for every surface-specific footstep below | 0.2-0.4 s each |
| `pickup` | An item goes into the bag | under 1 s |
| `examine-open` | The close-up view opens | under 1 s |
| `examine-close` | The close-up view closes | under 1 s |
| `bag-open` | The bag opens | under 1 s |
| `bag-close` | The bag closes | under 1 s |
| `equip-candle` | The candle comes into the hand | about 1 s (a match strike) |
| `equip-flashlight` | The torch comes into the hand | under 0.5 s (a switch click) |
| `equip-lantern` | The lantern comes into the hand | about 1 s (a match strike, or a wick-winder squeak) |
| `door-locked` | The locked door, its lock or knocker is tried | under 1 s (a dull rattle of the latch) |
| `pick-use` | The pick works at the desk drawer's lock | about 1 s (small metal scratching, a click) |
| `drawer-open` | The desk drawer slides open | about 1 s (wood on wood) |
| `dial-click` | A wheel of the brass box turns one digit | under 0.2 s (a small ratchet click) |
| `box-wrong` | A wrong four-digit number is tried on the box | under 0.5 s (a dull clunk) |
| `box-open` | The right number: the lid of the brass box opens | about 1 s (a spring, a soft lid) |
| `key-turn` | The key turns in the door's lock | about 1 s (a heavy mechanism) |
| `door-open` | The door swings open | 2-3 s (old hinges, then a deep breath of air) |
| `note-added` | A new note lands in the Notes tab | under 1 s (a pen, or a soft chime) |

Example `sounds.json`:

```json
{
  "ambience": "fire-loop.mp3",
  "footstep": ["step-1.mp3", "step-2.mp3", "step-3.mp3"],
  "bag-open": "leather.mp3"
}
```

## More events

Every event below is optional. `sounds.json` stays valid with none of them (an empty `{}` is fine, nothing 404s), and an event without a file is silent.

| Group | Events |
|---|---|
| Footsteps by surface and stance | `footstep-stone`, `footstep-wood`, `footstep-rug`, the same with `-jog` and with `-crouch` (9 in all), `land-soft`, `crouch-cloth` |
| Tools | `equip-bullseye_lantern` (the torch; `equip-flashlight` and this name stand in for each other), `shutter-open`, `shutter-close`, `oil-refill`, `lantern-creak`, `candle-extinguish` |
| Weapons | `equip-revolver`, `revolver-fire`, `revolver-dry`, `revolver-open`, `revolver-shell`, `revolver-close`, `revolver-tail-hall`, `revolver-tail-study`, `equip-coach_gun`, `coach-fire`, `coach-break`, `coach-shell`, `coach-snap`, `equip-percussion`, `percussion-fire`, `percussion-reload`, `shove-whoosh`, `shove-hit`, `parry-clang`, `bullet-impact-stone`, `-wood`, `-flesh`, `-metal` |
| Enemies | `enemy-wax-step`, `-groan`, `-attack`, `-stagger`, `-down`; `enemy-vesper-scrape`, `-whisper`, `-shriek`, `-blind`; `enemy-warden-step`, `-bell`, `-alert`, `-swing`, `-clang` |
| The house in Wing 3 | `winch-ratchet`, `clock-toll`, `bell-bronze` (pitched per bell), `bell-dull`, `sluice-drain` |
| Tension and the player | `heartbeat-slow`, `heartbeat-fast`, `player-breath-tense` (all three are loops), `player-hurt`, `player-heal`, `sting-spotted`, `sting-safe-room`, `door-slam-far` |
| Room beds | `ambience-hall`, `ambience-study`, `ambience-parlor`, `ambience-safe-room` (loops; the bed of the room you are in plays, and the old `ambience` plays in any room without one) |

Fallbacks, so a small pack still works:

- `footstep-<surface>-jog` and `-crouch` use `footstep-<surface>`, then `footstep`. A plain `footstep` file used for a jog is played 25% louder and 6% slower; used for a crouch, half as loud and 8% faster.
- `ambience-<room>` falls back to `ambience`.
- `equip-flashlight` and `equip-bullseye_lantern` fall back to each other.

Loops (the ambience beds, heartbeats and breath) should be seamless. A loop keeps running while it is faded out, so switching rooms never clicks.

## How it sounds in the room

Nothing here needs configuring. It works with no files at all, and the moment you add some.

- **Where things are.** Anything played with a `pos` is positioned in 3D (HRTF, inverse distance, reference 1.6 m, rolloff 1.35, silent past 38 m; gunshots reach further). The listener follows the camera each frame.
- **The player's own footsteps** are not positioned. They sit a hair left and right of centre with each foot (`panOffset` ±0.08) and keep their volume at any distance, but still feed the room reverb.
- **Room reverb.** The room you stand in (`hall`, `study`, `parlor`; also `cloister`, `safe_room`, `atelier`, `rotunda`, `conservatory`, `reliquary`, and `zone_a`...`zone_i` for the same rooms) picks the tail. Changing room crossfades the old tail into the new over 0.85 s. With no impulse response files the tail is generated, one per room, the same every time. To use a recorded one, add a `reverbs` block (a mono or stereo file, 0.3-4 s):

  ```json
  { "reverbs": { "hall": "ir-hall.wav", "study": "ir-study.wav" } }
  ```

- **Walls and doors.** `occlusion` takes a name or a number from 0 to 4 (in-between numbers blend): `clear` 0 (18000 Hz, full level), `open` 1 (6500 Hz, 0.85), `ajar` 2 (3200 Hz, 0.68), `closed` 3 (650 Hz, 0.48), `wall` 4 (320 Hz, 0.30). A playing sound can be changed with `handle.setOcclusion(level)` and moved with `handle.setPosition([x, y, z])`.
- **At most 16 sounds play at once.** When the limit is reached the oldest of the lowest-priority sounds is faded out in 5 ms. Gunshots, attacks and stings (priority 3) outrank enemy tells and doors (2), which outrank footsteps and debris (1). A new sound that is outranked by everything playing is dropped.
- **Tension.** `setTension(t, hp)` (both 0 to 1) fades in `heartbeat-slow` from t 0.28, hands over to `heartbeat-fast` by t 0.95, brings in `player-breath-tense` at high tension or low health, and pulls the room ambience down up to 6 dB and darker. `duckAmbience(dB, seconds)` does a one-off dip.

For code that plays sounds: `play(name, { pos, gain, pitch, rateJitter, roomId, occlusion, priority, panOffset, maxDist, refDist })`, `setListener(camera)`, `setRoom(id)`, `setTension(t, hp)`, `duckAmbience(dB, seconds)` and `state()` (`context`, `decoded`, `loops`, `levels`, `roomId`, `activeVoices`). `play(name)` with no options still works as before.

