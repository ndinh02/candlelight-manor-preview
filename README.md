<div align="center">

# 🕯️ Candlelight Manor: The Frozen Hour

**A survival-horror game that runs in your browser. It is 11:47 PM in Palazzo Bellamore, and it has been for a long time.**

[**▶ Play it now**](https://ndinh02.github.io/candlelight-manor-preview/) · [Controls](#controls) · [Run it yourself](#run-it-yourself) · [Design bible](candlelight_test_01/BIBLE.md)

![The Wax-Bound Servant, lit only by the candles melted onto his head and shoulders](docs/screenshots/hero_wax_servant.jpg)

*The Wax-Bound Servant. Every light on him comes from his own candles.*

</div>

You walk nine candlelit rooms with a lantern, three old guns and not enough ammunition. The clocks have stopped, the servants have not. It is built with Three.js and WebGL2, and nothing needs installing.

All pictures on this page are taken in the game, except the grey studio strip of his walk and attack.

## How it plays

You wake on the floor of the hall, beside the fallen chandelier. The front door is held shut by three brass seals, and the way to open it runs through the whole house. There is one game, all nine rooms of it: the short first game that used to come before it is gone.

Look closely, read what was left behind, and carry a light. Three weapons can be found: a Webley revolver, a coach gun and a percussion pistol. The game saves in your browser as you go.

## The house

| Grand Baroque Hall | Library Study | Cut crystal and candle wax |
|---|---|---|
| ![A fallen chandelier burning in the hall](docs/screenshots/hall.jpg) | ![The study by firelight](docs/screenshots/library.jpg) | ![Crystal drops and a melting candle, close up](docs/screenshots/crystal.jpg) |

| Clockwork Rotunda | Moonlit Conservatory | Steward's Hearth, the safe room |
|---|---|---|
| ![The stopped clockwork under a vaulted dome](docs/screenshots/rotunda.jpg) | ![Moonlight through the glasshouse windows](docs/screenshots/conservatory.jpg) | ![A fire burning in the safe room](docs/screenshots/safe_room.jpg) |

| Buttoned leather armchair | Bronze rabbit | Longcase clock |
|---|---|---|
| ![A red leather armchair with a gilt crest by lantern light](docs/screenshots/armchair.jpg) | ![A rearing bronze rabbit on a stone column](docs/screenshots/rabbit.jpg) | ![The brass dial of a walnut clock, stopped at 11:47](docs/screenshots/clock.jpg) |

| Wing | Rooms | Light |
|---|---|---|
| **1** | Grand Baroque Hall, Library Study, Parlor Alcove | firelight only, 1820–2400 K |
| **2** | Servants' Cloister, Steward's Hearth, Mason's Atelier | firelight, and cold moonlight in the atelier |
| **3** | Clockwork Rotunda, Moonlit Conservatory, Horologist's Reliquary | firelight, and 7000 K moonlight in the conservatory |

## Who else is in it

| Enemy | How it hunts | State |
|---|---|---|
| **Wax-Bound Servant** | slow and limping, until he sees you | rebuilt from its design sheet, with recorded walking and a coat that swings |
| **Vesper Choir Stalker** | nearly blind, hunts by sound | moves with recorded motion now; its body is still being rebuilt |
| **Wing Warden** | armoured, follows with a cracked bell | first version |

| By lantern | By candle |
|---|---|
| ![The servant in lantern light](docs/screenshots/servant_lantern.jpg) | ![The servant in candlelight](docs/screenshots/servant_candle.jpg) |

![Six frames of his limping walk, then six of his attack](docs/screenshots/servant_motion.jpg)

*Top: his walk, from a motion recording of a limping person. Bottom: his attack, posed by hand.*

## Your own hands

![Gloved hands with a candle, a lantern, a bull's-eye lantern, a coach gun, a revolver being loaded, and pushing away](docs/screenshots/hands.jpg)

*Every finger closes where it meets the real object. Guns kick, cartridges are fetched one at a time, and the left hand shoves.*

## Under the hood

- **Light:** four-bounce global illumination, baked by a C++20 tool, for all nine rooms. Doorways let light from one room into the next.
- **Materials:** custom GLSL for wax that light passes through, gilded metal, refracting crystal and fire.
- **Furniture:** doors, chairs, tables, shelves and clocks modelled for this house from turnaround sheets, with worn edges and wax in the hollows baked in.
- **Characters:** mocap walking, planted feet, a simulated coat, and candles that light whoever wears them.
- **Sound:** 3D audio with a different echo in each room. Enemies hear you through walls and doors.
- **Size:** the whole built game is 53 MB.

The character workflow is written down as a skill for AI coding agents: [candlelight-3d-model-pipeline](.agents/skills/candlelight-3d-model-pipeline/SKILL.md). It covers baking, motion, cloth, hands and grips, review and blind tests.

## Controls

| Input | Action |
|---|---|
| `WASD` | First-person walk across all connected rooms |
| `Shift` / `Ctrl` or `C` | Jog / crouch |
| `Q` / `S+Space` | 180° quick-turn |
| Mouse / Click / Double-Click | Look around (Pointer Lock) / interact / examine |
| `F` | Your lamp on or off. It burns from the start, and stays lit at your side while a gun is drawn |
| `X` / `MMB` | Open or shut bull's-eye lantern shutter (ADS glare stuns servants / blinds stalker) |
| `1` – `4` / `Tab` or `I` | Equip light & arsenal (`revolver_webley`, `coach_gun`, `percussion_pistol`) / open bag |
| `R` | Staged interruptible reload |
| `V` / `Space` (standing) | Shove / parry |
| `H` | Toggle HUD panel |
| `Alt+` chords | Dev overlays (`G` GI, `V` pass inspector, `[` / `]` exposure EV, camera presets) |

## Run it yourself

Needs Node 20 or newer.

```bash
cd candlelight_test_01/engine
npm ci
npm run dev                     # http://localhost:5173/ with hot reload
npm run build && npm run preview  # http://localhost:4173/, built site from dist/
```

Run everything below from the repository root:

```bash
# Re-generate scene layout & re-bake C++20 4-bounce L1-SH GI for all nine rooms
python3 candlelight_test_01/tools/generate_scene_spec.py
g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o candlelight_test_01/engine/cpp_gi/gi_baker
./candlelight_test_01/engine/cpp_gi/gi_baker --spec candlelight_test_01/engine/data/scene_spec.json --room all

# Verification suite
node candlelight_test_01/tools/validate_assets.mjs
node candlelight_test_01/tools/validate_assets.mjs --dist candlelight_test_01/engine/dist
node candlelight_test_01/tools/test_weapons.mjs
node candlelight_test_01/tools/verify_engine.mjs
```

The last command drives the built game in a headless browser, so keep `npm run preview` running. It needs Playwright installed.

Vite serves `data/`, `textures/`, `assets/` and `audio/` directly; every push to `main` builds and publishes via `.github/workflows/pages.yml` (Settings > Pages > Source: "GitHub Actions"). Master design docs live in [`candlelight_test_01/BIBLE.md`](candlelight_test_01/BIBLE.md).

### URL switches

| URL switch | What it does |
|---|---|
| `?wing2=1` | Opens the west hall door from the start to explore Wing 2 |
| `?capture=1` | Keeps `preserveDrawingBuffer` on for automated screenshot capture |
| `?reflections=0` | Disables room-local PMREM reflections for comparison |
| `?depthfirst=0` | Skips the depth-only pre-pass before room lighting, to compare speed |
| `?testSkin=1` | Shows the 2-bone skinned-hand fixture in the viewmodel pass |

### Settings worth knowing

On a slow graphics card the game automatically lowers render sharpness (down to half resolution) before dropping frames; the FPS line in the control panel shows the current sharpness, and **Speed** sets it manually (`autoSharp` / `sharpness`). **Camera > Head movement** scales walking/breathing camera motion from `0` (off) to `1` (full stride), defaulting to `0.25`.

For looking round, **Inspect** in the panel has *No enemies* and *Unlock every door*. Neither is saved. **Lighting > Lights in the house** sets how strongly the house's own lamps burn (0.5 to begin with), **Your own light** how strong yours is.

Lamps with `"power": 0` in `scene_spec.json` are burnt out. Change them in `tools/generate_scene_spec.py`, then run the generator and the light baker again (above).

The standalone material & ballistics lab is at `/lab/material_bullet_lab.html`.

## Tests

197 checks drive the built game in a real browser and pass on this version. Motion, cloth, footwork and weapons have their own test scripts in `candlelight_test_01/tools/`.

## Credits

- Walking, running and standing motion: [The 100STYLE Dataset - Ian Mason](https://zenodo.org/records/8127870), CC BY 4.0.
- Vases, books, candleholders, a commode and surface scans: [Poly Haven](https://polyhaven.com), CC0.
- Every asset and its source: [PROVENANCE.md](candlelight_test_01/assets/PROVENANCE.md).
