# Candlelight Manor — The Frozen Hour (Zones A–I)

**Live Interactive WebGL2 Preview:** [https://ndinh02.github.io/candlelight-manor-preview/](https://ndinh02.github.io/candlelight-manor-preview/)

A real-time **3-wing / 9-room** first-person WebGL2 survival-horror game set in **Palazzo Bellamore**, frozen at **11:47 PM**: **Three.js** + **`three-mesh-bvh`** + **native C++20 4-bounce multi-room L1-SH GI baker** + **custom GLSL WebGL2** shaders (Cook-Torrance multi-scatter GGX, analytical doorway portals, parallax-corrected `RGBA16F` PMREM room probes, Baroque Ormolu metalwork, Beer-Lambert melted beeswax SSS, blackbody fire, two-pass refractive cut crystal, POM/RNM bullet decals, pooled combat VFX, Dual-Kawase bloom + AgX filmic tone mapping) + native Web Audio HRTF/`ConvolverNode` spatial audio.

Dual-Kelvin lighting rule: **Wing 1** is 100% firelight (`1820K–2400K`); **Wings 2 & 3** introduce cold `7000K` moonlight only at exterior apertures (`zone_f` atelier slit and `zone_h` conservatory glasshouse):
- **Wing 1 (Default Demo):** `zone_a` Grand Baroque Hall, `zone_b` Library Study & Hearth, `zone_c` Parlor Alcove & Portrait
- **Wing 2 (`?wing2=1` / `?mode=full`):** `zone_d` Servants' Cloister, `zone_e` Steward's Hearth (**Safe Room**, Ledger & Trunk), `zone_f` Mason's Atelier (`7000K` slit, slate & mold)
- **Wing 3 (`?mode=full`):** `zone_g` Clockwork & Bell Rotunda, `zone_h` Moonlit Conservatory (`7000K` dominant, cistern & bells), `zone_i` Horologist's Reliquary (climax altar)

**Verified Build (`b9c977e`):** `29.96 MB` full `dist/` (`< 35.00 MB` cap) · `7.02 MB` Wing 1 boot (`< 12.00 MB` cap) · `9` MikkTSpace `.glb` models (`3.87 MB`, all `inward=0`) · `124` audio files / `91` events (`6.69 MB`) · `118` / `154` / `84` draw calls (`wing1` / `wing2` / `rotunda`) · `167` / `179` draw calls w/ 1–4 active `wax_servant`s (`< 180` cap) · `18/18` `verify_engine.mjs` PASS · `17/17` `test_weapons.mjs` PASS.

---

## Preview Captures

| Zone A · Grand Baroque Hall | Zone B · Library Study & Hearth | Zone C · Parlor Alcove & Portrait |
|---|---|---|
| ![Wide Hall](candlelight_test_01/audit_phase3/p3_01_zone_a_hall.png) | ![Library Study](candlelight_test_01/audit_phase3/p3_02_zone_b_study.png) | ![Parlor Alcove](candlelight_test_01/audit_phase3/p3_03_zone_c_parlor.png) |

| Doorway Portal (Hall → Study) | Melted Wax, Fire & Ormolu Rims | Two-Pass Refractive Cut Crystals |
|---|---|---|
| ![Doorway Portal](candlelight_test_01/audit_phase3/p3_04_doorway_portal.png) | ![Candle & Ormolu Macro](candlelight_test_01/audit_v3/v3_02_macro_candles_ormolu.png) | ![Crystal Macro](candlelight_test_01/audit_v3/v3_03_macro_crystals.png) |

---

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

---

## Local Run, Build & Re-Baking GI

```bash
# Run or build with Vite (Node 20+)
cd candlelight_test_01/engine
npm ci
npm run dev                     # http://localhost:5173/ with hot reload
npm run build && npm run preview  # http://localhost:4173/, built site from dist/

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

Vite serves `data/`, `textures/`, `assets/` and `audio/` directly; every push to `main` builds and publishes via `.github/workflows/pages.yml` (Settings > Pages > Source: "GitHub Actions"). Master design docs live in [`candlelight_test_01/BIBLE.md`](candlelight_test_01/BIBLE.md).

| URL switch | What it does |
|---|---|
| `?mode=full` | Launches the full 3-wing / 9-room campaign (default is Wing 1 demo) |
| `?wing2=1` | Opens the west hall door from the start to explore Wing 2 |
| `?capture=1` | Keeps `preserveDrawingBuffer` on for automated screenshot capture |
| `?reflections=0` | Disables room-local PMREM reflections for comparison |
| `?depthfirst=0` | Skips the depth-only pre-pass before room lighting, to compare speed |
| `?testSkin=1` | Shows the 2-bone skinned-hand fixture in the viewmodel pass |

On a slow graphics card the game automatically lowers render sharpness (down to half resolution) before dropping frames; the FPS line in the control panel shows the current sharpness, and **Speed** sets it manually (`autoSharp` / `sharpness`). **Camera > Head movement** scales walking/breathing camera motion from `0` (off) to `1` (full stride), defaulting to `0.25`.

For looking round, **Inspect** in the panel has *No enemies* and *Unlock every door*. Neither is saved. **Lighting > Lights in the house** sets how strongly the house's own lamps burn (0.5 to begin with), **Your own light** how strong yours is.

Lamps with `"power": 0` in `scene_spec.json` are burnt out. Change them in `tools/generate_scene_spec.py`, then run the generator and the light baker again (below).

The standalone material & ballistics lab is at `/lab/material_bullet_lab.html`.

