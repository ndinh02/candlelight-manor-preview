# Adding sounds

1. Put the audio file in this folder (`.mp3`, `.wav` or `.ogg`).
2. Add it to `sounds.json` under the event that should play it.
3. Reload the page and click once (browsers block audio until the first click).

No code changes are needed. An event with no file is silent.

| Event | When it plays | Good length |
|---|---|---|
| `ambience` | Loops the whole time: fire crackle, room tone, wind | 20-60 s, seamless loop |
| `footstep` | Every step while walking. Give several files and one is picked at random | 0.2-0.4 s each |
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
