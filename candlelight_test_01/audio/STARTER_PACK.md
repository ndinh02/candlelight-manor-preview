# Starter Procedural Audio Pack

This directory contains a complete, zero-dependency starter audio pack generated procedurally by [`generate_starter_audio.mjs`](../tools/generate_starter_audio.mjs) using pure Node.js 22 `Float32Array` DSP (22050 Hz, 16-bit PCM WAV — mono for SFX/ambiences, stereo for room reverb impulse responses).

It is intentionally kept separate from `sounds.json` so active engine work can proceed undisturbed.

## Contents

- **Manifest:** `sounds.starter.json` (backward-compatible flat `event -> string | string[]` plus optional `"reverbs"` map matching `bible/02_gameplay_ai_and_feel.md` §4.4)
- **Footsteps & Movement (`starter/footstep-*`, `land-soft`, `crouch-cloth`):** 3 pitch/timbre variants per surface (`stone`, `wood`, `rug`) and pace (`walk`, `jog`, `crouch`). Legacy `footstep` maps to the `footstep-stone` walk variants.
- **Room Ambiences (`starter/ambience*.wav`):** 8 s seamless equal-power crossfade loops (`ambience`, `ambience-hall`, `ambience-study`, `ambience-parlor`, `ambience-safe-room`).
- **UI & Lights/Tools:** All legacy UI and light events plus `equip-bullseye_lantern` (aliased by legacy `equip-flashlight`), `shutter-open`, `shutter-close`, and `lantern-creak`.
- **Wing 1 Puzzle & Period Combat:** Full lock/drawer/dial/box/door suite plus `equip-revolver`, `revolver-fire` (2 takes), `revolver-dry`, `revolver-open`, `revolver-shell`, `revolver-close`, `shove-whoosh`, `shove-hit`, `parry-clang`, and `bullet-impact-{stone,wood,flesh,metal}`.
- **Enemy & Tension:** `enemy-wax-{step,groan,attack,stagger,down}`, seamless tension loops (`heartbeat-slow` 2.4 s, `heartbeat-fast` 1.1 s, `player-breath-tense` 3.2 s), `player-hurt`, `sting-spotted`, `sting-safe-room`, and `door-slam-far`.
- **Stereo Room Reverb IRs (`starter/ir/`):** Velvet-noise early reflections + air-absorption damped tails for `hall` (RT60 1.85 s), `study` (RT60 0.75 s), `parlor` (RT60 0.62 s), and `safe_room` (RT60 0.48 s).

- **The other two and the clock (`tools/generate_world_audio.mjs`):** `enemy-vesper-*`, `enemy-warden-*`, `winch-ratchet`, `clock-toll`, `bell-bronze`, `bell-dull`, `sluice-drain`.

Total size: **115 WAV files, ~6.8 MB** (0.8 MB over the 6 MB starter budget; mono OGG at 96 kbit would bring it under 2 MB).

## Activate the Pack (One Command)

Once Prompt 1 lands and you are ready to wire the starter pack into the runtime:

```bash
cp candlelight_test_01/audio/sounds.starter.json candlelight_test_01/audio/sounds.json
```

Reload the page and click once to unlock `AudioContext`. Legacy `sound.js` loaders automatically pick up all 19 original events and ignore the extra events and `"reverbs"` block until the spatial audio upgrade reads them.

To roll back to silent defaults, restore `sounds.json` to `{}`.

## Regenerate

All synthesis is deterministic (seeded per sound ID). To rebuild `starter/` and `sounds.starter.json` after tweaking any recipe:

```bash
node candlelight_test_01/tools/generate_starter_audio.mjs
```

No external packages (`numpy`, `scipy`, `ffmpeg`) are required to generate the starter WAV pack.

## Convert to Production Opus (`.webm` / `.ogg`)

For shipping builds, compress SFX and ambience loops to Opus while keeping the short stereo reverb IRs (`starter/ir/*.wav`) **uncompressed `.wav`** to preserve exact impulse phase and zero encoder pre-ringing.

On a machine with `ffmpeg` installed:

```bash
# Convert SFX and ambience WAVs (excluding starter/ir/) to Opus .ogg and .webm
mkdir -p candlelight_test_01/audio/prod/ir
cp candlelight_test_01/audio/starter/ir/*.wav candlelight_test_01/audio/prod/ir/

for f in candlelight_test_01/audio/starter/*.wav; do
  name="$(basename "$f" .wav)"
  case "$name" in
    ambience*|heartbeat-*|player-breath-tense) bitrate="64k" ;;
    *)                                         bitrate="48k" ;;
  esac
  ffmpeg -y -i "$f" -c:a libopus -b:a "$bitrate" -vbr on -application audio \
    "candlelight_test_01/audio/prod/${name}.ogg"
  ffmpeg -y -i "$f" -c:a libopus -b:a "$bitrate" -vbr on -application audio -dash 1 \
    "candlelight_test_01/audio/prod/${name}.webm"
done
```

For Safari versions lacking Opus-in-Ogg/WebM fallback support on older OS releases, optionally emit `.m4a` (`-c:a aac -b:a 64k`) and update the manifest paths accordingly (or rewrite `starter/` → `prod/` and `.wav` → `.webm`/`.ogg` in `sounds.json`).
