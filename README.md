# Candlelight Manor — Grand Chamber (Phase 2)

**Live Interactive WebGL2 Preview:** [https://ndinh02.github.io/candlelight-manor-preview/](https://ndinh02.github.io/candlelight-manor-preview/)

A real-time browser photorealism vertical slice built without Blender: **Three.js** core plumbing + **native C++20 4-bounce diffuse GI baker** + **custom GLSL WebGL2** shaders (Cook-Torrance GGX BRDF, Baroque Ormolu metalwork, Beer-Lambert melted beeswax SSS, blackbody candle fire, two-pass screen-space refractive cut lead crystal, raymarched volumetric dust, Dual-Kawase bloom + 6-point crystal star glare + AgX filmic tone mapping).

Zero sunlight and zero sky light — illuminated exclusively by the 108 candles of the collapsed monumental baroque crystal chandelier and an interactive handheld chamberstick candle with a live 1-bounce dynamic VPL.

---

## Preview Captures

| Wide Hall (C++20 4-Bounce GI) | Melted Wax, Fire & Ormolu Rims | Two-Pass Refractive Cut Crystals |
|---|---|---|
| ![Wide Hall](candlelight_test_01/audit_v3/v3_01_wide_hall.png) | ![Candle & Ormolu Macro](candlelight_test_01/audit_v3/v3_02_macro_candles_ormolu.png) | ![Crystal Macro](candlelight_test_01/audit_v3/v3_03_macro_crystals.png) |

---

## Interactive Controls

| Input | Action |
|---|---|
| `WASD` + `Q`/`E` | First-person walk + elevation (`Shift` to sprint) |
| Mouse Drag / Double-Click | Look around / toggle Pointer Lock |
| `1` – `5` | Cinematic viewpoints (Hall Wide, Floor Streaks, Candles & Ormolu Macro, Transparent Crystal Macro, Vaulted Ceiling GI) |
| `G` | Toggle native C++20 4-bounce diffuse GI ON / OFF |
| `V` | Cycle 9-mode Render-Pass Inspector (Final AgX HDR, Direct Fire, C++ GI Only, Handheld VPL, Albedo, Normals, Roughness/AO, Caustics/Refraction, Volumetrics) |
| `F` | Toggle Interactive Handheld Brass Chamberstick Candle + live 1-bounce dynamic VPL |
| `[` / `]` | Adjust photographic Exposure EV |
| `H` | Toggle HUD visibility |

---

## Local Run & Re-Baking C++20 GI

```bash
# Re-generate shared scene layout & re-bake C++20 4-bounce SH GI (~1s)
python3 candlelight_test_01/tools/generate_scene_spec.py
g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o candlelight_test_01/engine/cpp_gi/gi_baker
./candlelight_test_01/engine/cpp_gi/gi_baker

# Serve locally
node candlelight_test_01/engine/server.mjs
# Open http://localhost:4173/engine/index.html
```
