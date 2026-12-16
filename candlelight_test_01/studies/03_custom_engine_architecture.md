# Candlelight Manor — Custom Hybrid Engine Architecture

Target Quality Benchmark: **Afterlight · Piscine des Ormes** (Browser-native real-time photorealism combining Three.js shell + C++ multi-bounce diffuse GI + custom GLSL BRDF + custom HDR + custom volumetric lighting — **no Blender required**).

---

## 1. Pipeline Overview

```
┌──────────────────────────────────────────────────────────────────────────┐
│  ASSET PRE-PRODUCTION (Phase 1 — Completed)                              │
│  Banana (Imagen/Pro 3) -> Orthographic Turnarounds + Flat-Lit Albedos    │
│  derive_pbr_maps.py    -> OpenGL Normal (+Y), Calibrated Roughness, AO   │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  C++20 MULTI-BOUNCE DIFFUSE GI BAKER  (engine/cpp_gi/)                   │
│  - Exact scene BVH (triangles + material albedos + emissive candles)     │
│  - Monte Carlo Hemisphere Path Tracing (4 bounces, Russian Roulette)     │
│  - Outputs:                                                              │
│     1. 3D Irradiance Probe Volume (L2 Spherical Harmonics, RGB16F .bin)  │
│     2. Static Architecture Lightmap Atlas (Directional RNM / SH, .bin)   │
│     3. Chandelier Self-Occlusion & Floor Caustic Projection Mask (.bin)  │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  REAL-TIME BROWSER ENGINE  (Three.js Core + Custom GLSL WebGL2)          │
│                                                                          │
│  [Pass 1] Shadow Atlas (PCF + PCSS soft shadows for key emitters)        │
│  [Pass 2] Main HDR Scene Pass (RGBA16F Linear RenderTarget)              │
│           - Custom GLSL Cook-Torrance GGX BRDF + Multi-Scatter Energy    │
│           - Clustered Specular Candle Array (32 representative emitters) │
│           - Sampled C++ L2-SH 3D GI Volume + Lightmap Bounce             │
│           - Custom Lead-Crystal Faceted Refraction/Dispersion Shader     │
│           - Animated Convection Candle Flame & Hearth Fire Shaders       │
│  [Pass 3] Custom Volumetric Scattering Pass (Half-res Bilateral Upsample)│
│           - Raymarched Beer-Lambert + Henyey-Greenstein dusty air        │
│           - 3D Animated Floating Dust Motes in Warm Light Cones          │
│  [Pass 4] Custom HDR Optical Post-Processing                             │
│           - Dual-Kawase Physical Bloom + 6-Point Crystal Diffraction Star│
│           - Auto-Exposure / Photographic EV & Focal Length Controls      │
│           - AgX Filmic Tone Mapping (prevents orange-to-yellow clipping) │
│           - Subtle Optical Lens Vignette, Micro-CA, Sensor Film Grain    │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Why AgX Tone Mapping Matters for Candlelight

Standard Reinhard or naive ACES often turns intense `2200K` candlelight cores into harsh neon yellow or flat white clipping. **AgX (Inset Matrix + Log2 Shaper)** naturally desaturates extreme HDR candle cores (`radiance > 15.0`) into creamy pearlescent incandescent white while preserving lush, saturated amber-gold falloff in the midtones and velvety umber in the shadows — matching real cinema film photography of candlelit interiors.

---

## 3. C++20 Multi-Bounce Diffuse GI Design (`engine/cpp_gi/`)

- **Zero external C++ dependencies**: pure C++20 (`g++ -O3 -march=native -fopenmp`), compiles cleanly on this VM in `< 1 second`.
- **Shared Scene Manifest (`scene_layout.json`)**: Both the C++ GI baker and the Three.js runtime read the exact same metric geometry & light-emitter JSON so every probe, shadow, and bounced irradiance texel aligns to sub-millimeter precision.
- **4-Bounce Monte Carlo GI**:
  - Evaluates **every** individual candle flame (`96` in Hall chandelier + `6` in Study chandelier + hearth fire area emitter + banker lamp cone + parlor pendant) with true cosine-weighted hemisphere sampling and BVH ray occlusion.
  - Encodes indirect irradiance into **9-coefficient L2 Spherical Harmonics** per 3D probe (plus Chebyshev visibility/normal offset bias to eliminate wall light-leaking between rooms!).
  - Generates a **2-channel split GI buffer** (`static_gi` + `hearth_flicker_gi`) so fireplace flicker dynamically modulates the bounced firelight across the entire library study in real time!

---

## 4. Folder Layout (`candlelight_test_01/`)

```
candlelight_test_01/
├── refs/               # Original user reference photographs
├── sheets/             # Banana orthographic room blueprint, chandelier study & 3D object turnarounds
├── studies/            # 3D dimensions, chandelier optics study, and engine architecture specs
├── textures/
│   ├── albedo/         # Banana flat-lit seamless PBR albedos + extracted portrait canvas
│   ├── normal/         # OpenGL (+Y) tangent-space normal maps
│   ├── roughness/      # Physically calibrated per-material roughness maps
│   ├── ao/             # Multi-scale cavity ambient occlusion maps
│   ├── height/         # Normalized relief height maps
│   └── material_manifest.json
├── tools/
│   └── derive_pbr_maps.py
└── engine/             # Ready for Phase 2 build
    ├── cpp_gi/         # C++20 BVH + 4-bounce Monte Carlo SH GI baker
    ├── shaders/        # Custom GLSL (GGX BRDF, Crystal, Flame, Volumetric, AgX HDR)
    └── src/            # Three.js core shell, procedural geometry builders, camera controls
```
