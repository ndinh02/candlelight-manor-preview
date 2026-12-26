# Candlelight Manor — Zones A, B & C (Phase 3)

**Live Interactive WebGL2 Preview:** [https://ndinh02.github.io/candlelight-manor-preview/](https://ndinh02.github.io/candlelight-manor-preview/)

A real-time multi-room browser photorealism engine built without Blender: **Three.js** core plumbing + **native C++20 4-bounce multi-room diffuse GI baker** (with a dedicated **2-channel split dynamic hearth fire GI volume**) + **custom GLSL WebGL2** shaders (Cook-Torrance GGX BRDF, analytical doorway portal visibility, Baroque Ormolu metalwork, Beer-Lambert melted beeswax SSS, blackbody candle & hearth fire, two-pass screen-space refractive cut lead crystal, zone-gated raymarched volumetric dust, Dual-Kawase bloom + 6-point crystal star glare + AgX filmic tone mapping).

Zero sunlight and zero sky light — illuminated exclusively by:
- **Zone A (Grand Baroque Frescoed Hall):** 108 candles of the collapsed monumental baroque crystal chandelier
- **Zone B (Dark Mahogany Library Study):** Victorian 6-arm antique brass chandelier, roaring Tudor limestone fireplace hearth (with real-time 4-bounce dynamic GI modulation), and downward brass banker lamp
- **Zone C (Walnut-Paneled Parlor Alcove):** Beaded fringed amber-glass pendant lamp and parlor side-table candle
- **Interactive Handheld Chamberstick Candle** with a live multi-room 1-bounce dynamic VPL

---

## Preview Captures

| Zone A · Grand Baroque Hall | Zone B · Library Study & Hearth | Zone C · Parlor Alcove & Portrait |
|---|---|---|
| ![Wide Hall](candlelight_test_01/audit_phase3/p3_01_zone_a_hall.png) | ![Library Study](candlelight_test_01/audit_phase3/p3_02_zone_b_study.png) | ![Parlor Alcove](candlelight_test_01/audit_phase3/p3_03_zone_c_parlor.png) |

| Doorway Portal (Hall → Study) | Melted Wax, Fire & Ormolu Rims | Two-Pass Refractive Cut Crystals |
|---|---|---|
| ![Doorway Portal](candlelight_test_01/audit_phase3/p3_04_doorway_portal.png) | ![Candle & Ormolu Macro](candlelight_test_01/audit_v3/v3_02_macro_candles_ormolu.png) | ![Crystal Macro](candlelight_test_01/audit_v3/v3_03_macro_crystals.png) |

---

## Interactive Controls

| Input | Action |
|---|---|
| `WASD` + `Q`/`E` | First-person walk across all 3 connected rooms (Hall ↔ Study ↔ Parlor) + elevation (`Shift` to sprint) |
| Mouse Drag / Double-Click | Look around / toggle Pointer Lock |
| `1` – `8` | Cinematic viewpoints (1–5 Grand Hall & Macros, `6` Library Study & Hearth, `7` Parlor Alcove & Portrait, `8` Doorway Portal) |
| `G` | Toggle native C++20 4-bounce multi-room diffuse GI ON / OFF |
| `V` | Cycle 9-mode Render-Pass Inspector (Final AgX HDR, Direct Fire, C++ GI Only, Handheld VPL, Albedo, Normals, Roughness/AO, Caustics/Refraction, Volumetrics) |
| `F` | Toggle Interactive Handheld Brass Chamberstick Candle + live 1-bounce dynamic VPL |
| `[` / `]` | Adjust photographic Exposure EV |
| `H` | Toggle HUD visibility |

---

## Local Run & Re-Baking C++20 Multi-Room GI

```bash
# Re-generate the shared scene layout and re-bake the light of all nine rooms
python3 candlelight_test_01/tools/generate_scene_spec.py
g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o candlelight_test_01/engine/cpp_gi/gi_baker
./candlelight_test_01/engine/cpp_gi/gi_baker --spec candlelight_test_01/engine/data/scene_spec.json --room all

# Run the game (Node 20+)
cd candlelight_test_01/engine
npm install
npm run dev                     # http://localhost:5173/ with hot reload
npm run build && npm run preview  # http://localhost:4173/, the built site from dist/
```

The old `engine/server.mjs` is gone; Vite serves `data/`, `textures/`, `assets/` and `audio/` itself. The page can no longer
be opened as raw files, because its modules import `three` from npm. Every change to `main` is
built and published by `.github/workflows/pages.yml` (Settings > Pages > Source must be "GitHub Actions").

| URL switch | What it does |
|---|---|
| `?capture=1` | Keeps the drawing buffer so screenshot tools can read the canvas |
| `?wing2=1` | Opens the west door of the hall from the start, so Wing 2 can be explored |
| `?reflections=0` | Leaves out the room reflections, to compare |
| `?depthfirst=0` | Skips the depth-only pass that comes before the rooms are lit, to compare speed |
| `?testSkin=1` | Shows the skinned-hand fixture in the viewmodel pass |

The build writes small copies of the textures into `dist/` (about 40 MB in all) and leaves the raw ones alone. On a slow graphics
card the game lowers its own sharpness, down to half, before it drops frames; the FPS line in the control panel shows the current
value, and **Speed** in the same panel sets it by hand. **Camera > Head movement** goes from none (0) to the full stride (1); it starts at 0.25.

The material lab is at `/lab/material_bullet_lab.html`. With the preview running,
`node candlelight_test_01/tools/verify_engine.mjs` checks the engine end to end (add `http://localhost:5173/` for the dev server).

