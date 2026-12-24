# 03 — Technical Architecture, Lightweight Web Stack & Asset Pipeline

> **Target Bar:** Resident Evil 4 Remake / RE Village prop fidelity (real beveled curves, recessed moldings, crisp MikkTSpace normals, and skinned first-person gloved hands/firearms) running smoothly at **60 FPS** in desktop WebGL2 browsers within a **`< 35 MB` total palazzo download** (`< 12 MB` initial Wing 1 boot).  
> **Single Source of Truth:** `candlelight_test_01/engine/data/scene_spec.json` defines authoritative metric bounds (`1.0 unit = 1.0 m`, right-handed Y-up), doorway portals, lights, and GI grids across Blender, `gi_baker.cpp`, and the browser runtime.  
> **Codebase Note (Fact-Check):** `studies/01_3d_dimensions_and_layout.md` lists Zone B as `X: 3.80..9.60, Z: -5.20..-12.00`, whereas `tools/generate_scene_spec.py` and `engine/src/studyParlorBuilder.js` actually build Zone B at `X: 4.04..9.84, Z: -11.40..-5.20, Y: 0..3.70` and Zone C at `X: 4.04..9.24, Z: -5.20..0.00, Y: 0..3.65` with a `0.24 m` dividing wall (`X in [3.80, 4.04]`, center `3.92`). Keep `scene_spec.json` authoritative and align all new Wing 2/3 rooms to it.

---

## 1. Lightweight Web Package Stack & Architecture Upgrade

### 1.1 Audit of the Current Stack

| Layer | Current Repo State (`candlelight_test_01/`) | Bottleneck / Risk for Multi-Room Horror |
|---|---|---|
| Bundler / Server | Zero bundler; raw `engine/server.mjs` (no `.glb`/`.ktx2`/`.wasm` MIME types, no caching, `"type": "commonjs"` in `engine/package.json`) | Cannot tree-shake, import npm addons cleanly, or version-hash binary assets for browser caching |
| Core 3D | `engine/vendor/three.module.min.js` (`691,648 B` raw, r170) duplicated alongside `package.json` `"three": "^0.170.0"` | Duplicated artifact; no `GLTFLoader` / `KTX2Loader` / `MeshoptDecoder` wired |
| Textures | `textures/` = **`89 MB`** raw (`17 MB` albedo JPG, `37 MB` normal PNG, `13 MB` ao PNG, `11 MB` roughness PNG, `13 MB` unused height PNG) across 18 materials | Exceeds web budget by 3× before adding a single `.glb` prop; uncompressed PNGs decode to ~`96 MB+` VRAM with mips |
| GI Data | `engine/data/` = **`2.6 MB`** (`4 × 243,712 B` Float32 `34×16×28×4` 3D probe volumes + `1,572,864 B` Float32 `256×384×4` floor map + `132 KB` JSON) | `THREE.FloatType` falls back to blocky `NearestFilter` without `OES_texture_float_linear` (`main.js:260`); 2× larger than needed |
| Renderer Flags | `preserveDrawingBuffer: true` (`main.js:232`), DPR cap `1.5` | Forces full backbuffer preserve/copy on tiled/laptop GPUs every frame; gate to screenshot/debug flag only |
| Shaders | `engine/src/shaders.js` (`2,116 lines`, raw `THREE.ShaderMaterial` GLSL3) | Zero skeletal skinning, zero morph targets, zero MikkTSpace vertex tangents; hits **16/16** WebGL2 minimum sampler limit |
| Collision / Walk | `engine/src/walk.js` (2D top-down EDT SDF, `CELL = 0.03 m`, `BAND_LO = 0.15 m`, `BAND_HI = 1.75 m`) | Great for flat-room obstacle avoidance, but cannot handle stairs, vaults, crouch clearance, exact gunshot raycasts, or enemy LOS |
| Audio | `engine/src/sound.js` (bare `AudioContext`, flat `master` gain, 19 events, `sounds.json` currently `{}`) | Zero 3D spatial positioning (`PannerNode`), zero room acoustics (`ConvolverNode`), zero wall/door muffling |

**What we keep (already best-in-class for browser horror):**
- **C++20 SAH-BVH Multi-Bounce GI Baker** (`engine/cpp_gi/gi_baker.cpp`): pure C++20, zero external dependencies, OpenMP, compiles in `< 1 s`, produces true multi-bounce candlelight color bleeding.
- **Custom HDR Optical Post-Processing Stack** (`shaders.js`): `RGBA16F` linear scene target → Half-res GTAO → Half-res raymarched Henyey-Greenstein volumetric dust → Dual-Kawase bloom + 6-point crystal diffraction star → AgX filmic composite. Leaner and sharper than Three.js `EffectComposer` + `UnrealBloomPass`.

---

### 1.2 Recommended Lean Package Stack

Pin exact versions inside `candlelight_test_01/engine/package.json` and switch it to `"type": "module"`.

| Package | Role | Scope | Approx. Runtime Cost (gzip) | Why Chosen / Tradeoff |
|---|---|---|---|---|
| `three` (`^0.170.0`) | WebGL2 core renderer, scene graph, `MeshPhysicalMaterial`, skeletal skinning, `Data3DTexture` | `dependencies` | `~175 KB` (replaces `vendor/` copy) | Already used; eliminates duplicate `692 KB` vendor file via Vite tree-shaking |
| `vite` (`^6.x`) | Dev server, HMR, Rollup prod build, content-hashed assets, proper `.glb`/`.ktx2`/`.wasm` MIME types | `devDependencies` | **`0 KB`** | Replaces `server.mjs`; zero runtime overhead, instant dev reloads |
| `three/examples/jsm/loaders/GLTFLoader.js` | Loads Blender `.glb` scenes, props, skinned hands, weapons, animations | built-in (`three`) | `~28 KB` | Ships inside `three` (zero extra npm dep) |
| `three/examples/jsm/loaders/KTX2Loader.js` + Basis transcoder | Hardware block-compressed textures (`BC7`/`BC5`/`ASTC`/`ETC2`) via Web Worker | built-in (`three`) | `~8 KB` JS + `~160–200 KB` **lazy** `basis_transcoder.wasm` (cached once) | Cuts `textures/` VRAM by **4–8×** and download by **6–10×**; mandatory for `< 35 MB` target |
| `meshoptimizer` (`MeshoptDecoder`) | Fast `.glb` vertex/index/animation decompression (via `GLTFLoader.setMeshoptDecoder`) | `dependencies` | `~10–12 KB` JS/inline WASM | **Beats `DRACOLoader`** (`~250–350 KB` WASM, slower decode, breaks morph/skinning vertex ordering). Decodes at GB/s speed with better gzip synergy |
| `three-mesh-bvh` (`^0.8.x`) | Accelerated BVH for 3D capsule collision, exact-triangle gunshot raycasts, enemy LOS, stair/ground height queries | `dependencies` | `~30–38 KB` | Zero dependencies beyond `three`; eliminates heavy physics WASM (`rapier`/`ammo`) for deterministic survival-horror movement & gunplay |
| `@gltf-transform/cli` + system `toktx` (`KTX-Software`) | Build-time `.glb` optimization: `prune`, `dedup`, `meshopt`, `uastc` normals, `etc1s` albedos | `devDependencies` | **`0 KB`** | Reproducible CLI compression inside asset build script; requires `toktx` installed on artist/dev machine |
| **Room-Portal A* + Per-Room 2D SDF + BVH Steering** | Multi-room AI pathfinding, locked-door awareness, safe-room exclusion, sound routing | **Custom JS (`src/nav.js`)** | **`~3 KB` (`0 KB` npm dep)** | Reuses `walk.js`'s exact Felzenszwalb-Huttenlocher EDT per room (see comparison below) |
| **Native Web Audio API** | 3D HRTF `PannerNode`, per-room `ConvolverNode`, occlusion `BiquadFilterNode`, `DynamicsCompressorNode` | Browser native | **`0 KB`** | Extends `engine/src/sound.js` directly; zero Howler/Tone.js overhead |

**Total Eager JS Payload:** `~255–265 KB` gzipped (barely `~85 KB` more than raw Three.js alone!) + `~180 KB` lazy Basis transcoder WASM fetched once and cached.

#### Build & Compression Tooling — `DRACOLoader` vs `MeshoptDecoder`

| Criterion | `MeshoptDecoder` (**CHOSEN**) | `DRACOLoader` |
|---|---|---|
| Runtime payload | `~10–12 KB` | `~250–350 KB` WASM + JS wrapper |
| Decode speed (desktop/laptop) | Very fast (near `memcpy`) | 3–6× slower |
| Skinned hands / animations / MikkTSpace tangents | Preserves attribute alignment & compresses animation tracks | Does not compress animation tracks; risk of seam splits |
| Compression ratio (with Brotli/gzip CDN) | Equal or better than Draco on real beveled meshes | Slightly smaller raw `.glb` bytes before HTTP compression |

#### Multi-Room Navigation Comparison

| Option | Extra Runtime Size | Multi-Room Doors / Safe Rooms | Vertical / Stairs | Verdict |
|---|---|---|---|---|
| **Room-Portal Graph A* + Per-Room 2D SDF + BVH Local Avoidance** | **`~3 KB` (`0 KB` dep)** | Native! Each portal edge carries `locked`, `safeRoom`, `soundAttenuation`, `clearance` flags | Portal ramp edges map `(x, z) -> y = lerp(y0, y1, t)` between stacked room planes | **CHOSEN (Primary)** — Ideal for 1–4 active enemies across 6–12 connected palazzo rooms |
| `yuka` | `~75–100 KB` gz | Manual graph glue still required | Requires authoring custom navmesh | **Rejected** — Too heavy for 1–4 agents; duplicates simple steering we already need against `three-mesh-bvh` |
| `@recast-navigation/core` + `three` | `~400–600 KB` WASM + JS | Needs runtime off-mesh link updates + tile flag toggles | Native Detour navmesh over arbitrary ramps | **Deferred fallback only** — Adopt solely if scope expands to multi-tier courtyards with `10+` concurrent AI agents |

**Explicitly Do NOT Add:**
- **`rapier3d` / `ammo.js` (`600 KB – 2 MB` WASM):** Unnecessary unless full destructible rigid-body ragdolls are required; player capsule + gunshots + enemy hit zones run cleaner and deterministically on `three-mesh-bvh`.
- **React / Vue / Tailwind:** HUD and diegetic overlays are minimal DOM/CSS; keep `0 KB` UI framework weight.
- **Three.js `EffectComposer` / `postprocessing`:** Keep our custom linear `RGBA16F` Kawase + AgX pass graph.
- **`howler.js`:** Cannot beat native `PannerNode` HRTF + per-room `ConvolverNode` routing with `0 KB` dep.

#### Minimal `vite.config.js` Contract
- Serve `candlelight_test_01/` as `publicDir` alias (or mount `assets/`, `audio/`, `engine/data/gi/` under `public/`) so existing `./` relative URLs stay intact (`./assets/models/...`, `./data/gi/...`, `./audio/...`, migrating `engine/audio/sounds.json` → `candlelight_test_01/audio/sounds.json`).
- Copy `node_modules/three/examples/jsm/libs/basis/*` to `public/basis/` once via script or `vite-plugin-static-copy` (`0 KB` runtime).
- Configure `assetsInlineLimit: 0` for `.glb`/`.ktx2`/`.wasm`/`.bin` so binaries never bloat the JS bundle.
- Set HTTP caching in production host: `immutable, max-age=31536000` for content-hashed JS/CSS/KTX2/GLB; `no-cache` for `index.html`, `sounds.json`, and `scene_spec.json`.

---

## 2. Shader, Skinning & Multi-Room Performance Architecture

### 2.1 Exact Bottlenecks in Current `shaders.js` + `gi_baker.cpp`

1. **No Skeletal Skinning or MikkTSpace Tangents (`shaders.js:182, 404–444`):**
   - `createManorSurfaceMaterial` constructs a raw `THREE.ShaderMaterial` whose vertex shader transforms only `modelMatrix * position` and optional `instanceMatrix`. It has **no** `USE_SKINNING` (bone matrices), **no** `USE_MORPHTARGETS`, and **no** `attribute vec4 tangent` (`vTBN`).
   - `perturbNormal` (`shaders.js:182–197`) computes tangent frames via screen-space `dFdx`/`dFdy` derivatives. That works on flat walls, but breaks along UV seams, mirrors inconsistently on curved brass/gun barrels, and smears grazing candlelight highlights across animated Blender `.glb` gloved fingers and AI enemy faces.
2. **Texture Sampler Exhaustion (`16 / 16` WebGL2 Minimum Limit):**
   - `COMMON_LIGHTING_GLSL` (`lines 51–64`) binds **7 shared samplers**: `uGiShR`, `uGiShG`, `uGiShB`, `uGiHearth`, `uShadowChandelier`, `uShadowParlor`, `uShadowSpotAtlas`.
   - `createManorSurfaceMaterial` (`lines 447–454`) binds **8 surface samplers**: `uAlbedoMap`, `uNormalMap`, `uRoughMap`, `uAoMap`, `uRubbleAlbedo`, `uRubbleNormal`, `uRubbleRough`, `uFloorCausticAo`.
   - Optional portrait reveal (`line 375`) adds **`uRevealMap` (+1)** = **`16` samplers total** — literally **zero headroom** below WebGL2's guaranteed minimum `MAX_TEXTURE_IMAGE_UNITS = 16` (risks silent shader failure on integrated/Safari/mobile GPUs when adding `metalnessMap` or `emissiveMap`!).
3. **SH Order & Float32 Precision Mismatch (`gi_baker.cpp:756–848` vs `studies/03_custom_engine_architecture.md`):**
   - `03_custom_engine_architecture.md` planned 9-coefficient **L2-SH**, but the actual `gi_baker.cpp` and `shaders.js:311–322` implement **L1-SH (4 floats/channel)** stored in `Float32` (`RGBA32F`).
   - **Decision:** Keep **L1-SH** (4 coefficients per channel: DC + linear XYZ) and upgrade storage from `Float32` → **IEEE-754 Half-Float (`RGBA16F` / `THREE.HalfFloatType`)**. Diffuse multi-bounce GI gains almost nothing visually from L2 over L1 once cosine-weighted (and L2 introduces ringing artifacts around sharp doorway transitions), whereas L2 Float32 costs **4.5× more VRAM and extra 3D texture samplers** than L1 Half-Float. `RGBA16F` also has **mandatory linear filtering** in WebGL2, eliminating the `NearestFilter` fallback bug (`main.js:260`).

---

### 2.2 Chosen Primary Shader Architecture (Single Path for Claude Code)

| Candidate | Skinning / Morphs / MikkTSpace | `GLTFLoader` Interop | Maintenance / Future WebGPU | Verdict |
|---|---|---|---|---|
| Extend raw `ShaderMaterial` | Must hand-port ~500 lines of Three.js `#include <skinning_*>` / tangent / instancing chunks | Broken (`GLTFLoader` emits `MeshStandardMaterial` / `MeshPhysicalMaterial`) | Fragile on every Three.js bump | **Rejected** |
| **`MeshPhysicalMaterial` + `onBeforeCompile` (`patchManorPhysicalMaterial`) on WebGL2** | **100% native** (`USE_SKINNING`, `USE_MORPHTARGETS`, `USE_TANGENT`, `vTBN`, `USE_INSTANCING`, `clearcoat`, `sheen`, packed ORM) | **Zero conversion** — patch loaded `.glb` materials in place | Stable across r170+; custom GLSL functions stay pure for future TSL port | **CHOSEN (Primary)** |
| WebGPU TSL / `NodeMaterial` (`three/webgpu`) | Native | Native (new pipeline) | Best long-term, **but** uneven browser WebGPU support today and requires rewriting `2,116 lines` of working GLSL3 optics/bloom/AgX | **Deferred (Phase 3+ target)** |

#### Exact Hybrid Split
- **Patched `MeshPhysicalMaterial` (`patchManorPhysicalMaterial(mat, sharedUniforms, opts)`):** **ALL** lit 3D geometry — modular palazzo architecture, beveled `.glb` props, pickups, portrait/reveal canvases, first-person gloved hands + firearms, and skinned AI enemies.
- **Custom Raw `ShaderMaterial` (kept untouched in `shaders.js`):** Optical & post-FX specials only — faceted lead-crystal refraction/dispersion (`createRefractCrystalMaterial`), wax candle flames, charred wicks, hearth fire, ember bed, volumetric dust raymarch, dust motes, half-res GTAO, Dual-Kawase bloom, and AgX HDR composite.

#### Implementation Contract for `patchManorPhysicalMaterial`
1. **Program Cache Key:** Always override `mat.customProgramCacheKey = () => 'manor-phys-v1:' + flags` (where `flags` encodes `isFloor`, `hasReveal`, `hasClearcoat`, `hasSheen`, `isViewmodel`) so Three.js compiles minimal variants without leaking shader code between materials.
2. **Disable Duplicate Built-In Tone Mapping / Gamma:** Render the main scene into our existing `RGBA16F` linear `opaqueHDR` target with `renderer.toneMapping = THREE.NoToneMapping` and `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` (Three.js automatically bypasses output tonemap/encoding when targeting a `WebGLRenderTarget`, ensuring **AgX runs strictly once** in Pass 6).
3. **Preserve Native Vertex Attributes & MikkTSpace:** Let Three.js handle `skinning_vertex`, `morphtarget_vertex`, `project_vertex`, and `normal_fragment_begin` untouched — this gives **bone-transformed MikkTSpace `vTBN` normals** automatically on rigged fingers, gun slides, and moving enemies. Use `map` (albedo), `normalMap` (OpenGL `+Y`), **packed ORM** (`aoMap` + `roughnessMap` + `metalnessMap` referencing the **same** texture object = **1 sampler**!), and optional `emissiveMap` / `sheen` / `clearcoat`.
4. **Replace Built-In Direct/Indirect Loops in Fragment Shader:** Place **zero** `THREE.PointLight`s in the scene. Inject `COMMON_LIGHTING_GLSL` helpers into `#include <lights_pars_begin>`, and inside `#include <lights_fragment_begin>` / `#include <lights_fragment_end>`:
   - Evaluate the **active room's clustered candle/lamp array** (up to `32` lights in Grand Hall, `8–16` in smaller rooms — uniform buffer swapped or offset per room/portal group!).
   - Evaluate the **handheld light** (chamberstick / oil lantern / **brass bull's-eye dark lantern** cone spot with shutter openness scalar) + shadow atlas sample + **live 1-bounce dynamic VPL**.
   - Sample the **active room's C++ L1-SH 3D GI probe volume** (`uGiShR/G/B` + optional dynamic `uGiDynamic` channel e.g. hearth fire or storm-flash moonlight) with portal-aware clamp.
   - Apply **optional floor hook** (`isFloor`: `uFloorCausticAo` + rubble blend + honed tile specular streak) — **only** compiled on the floor material, NEVER on props/walls/hands/enemies!
   - Apply **optional raking-light reveal hook** (`hasReveal`: `uRevealMap`) — **only** compiled on clue canvases!
   - **Viewmodel pass (`isViewmodel`):** Render FP gloved hands + weapon in a second depth-cleared pass (`renderer.clearDepth()`, fixed FOV `~52°–55°` matching `walkFov = 55°` even during world ADS zoom `40°–46°` to prevent distortion & wall clipping) sampling the current room's L1-SH GI volume + active handheld light + muzzle flash burst so hands always match room firelight and never clip into doors/walls.

#### Fixed WebGL2 Sampler Budget (Before vs After)

| Material Class | Shared GI + Shadows | Surface Maps | Total Samplers | Headroom (vs min 16) |
|---|---|---|---|---|
| **Legacy `createManorSurfaceMaterial`** | 7 | 8 + 1 optional | **15–16** | **0** (unsafe!) |
| **New Standard Asset (wall/prop/hand/gun/enemy)** | 6 (3 GI + 1 dyn + 2 shadow*) | 3 (`albedo`, `normal`, packed `ORM`) + 1 opt `emissive` | **9–10** | **6–7 free** |
| **New Floor Variant (`isFloor`)** | 6 | 3 + 3 rubble/caustic (packed rubble ORM) | **12** | **4 free** |
| **New Clue Canvas (`hasReveal`)** | 6 | 3 + 1 `uRevealMap` | **10** | **6 free** |

*\*Note: Consolidate active key shadows into **1 cube shadow map + 1 2D spot atlas** (`2` shadow samplers total instead of `3`) by assigning the cube map dynamically to whichever room's primary chandelier/lantern the player occupies or faces nearest.*

**Future WebGPU TSL Readiness:** Keep the injected lighting evaluators (`evalPointBRDF`, `sampleMultiBounceGI`, `handCone`, `evalHandheldVPL`) as pure, side-effect-free math functions taking `(worldPos, N, V, albedo, rough, metal, F0)` so they translate 1:1 to TSL `Fn(...)` nodes when Firefox/Safari/Linux WebGPU support reaches parity.

---

### 2.3 Multi-Room Portal Visibility Culling

Stop hardcoding `wallX = 3.92` (`shaders.js:169, 302`). Every doorway becomes a **portal record** in `scene_spec.json`:

```json
{
  "id": "portal_ab",
  "rooms": ["zone_a", "zone_b"],
  "center": [3.92, 1.29, -9.20],
  "normal": [1, 0, 0],
  "width": 1.20,
  "height": 2.58,
  "state": "open",
  "door_thickness": 0.24,
  "sound_attenuation_db": 18,
  "nav_enabled": true
}
```

**Runtime Portal Culler (`src/portals.js`, runs once per frame before rendering, `< 0.1 ms`):**
1. **Locate Camera Room:** Point-in-AABB test against `spec.rooms[]` (with `0.05 m` hysteresis inside doorway jambs).
2. **Recursive Screen-Space Frustum Clipping (max depth = `3` rooms):**
   - Start with `room = cameraRoom`, screen clip rect `[-1, 1] × [-1, 1]`.
   - For each outgoing portal where `state !== 'closed'` (closed solid doors immediately halt traversal — **massive GPU win** and enables instant sound occlusion!):
     - Project the portal's 4 world corners into NDC. Discard if entirely behind camera or outside the parent clip rect.
     - Intersect projected portal AABB with parent clip rect → new tighter rect. If area `> 0`, mark neighbor room visible and recurse with depth `d - 1`.
3. **Apply Visibility & Scopes:**
   - Toggle `roomGroup.visible = visibleSet.has(room.id)`.
   - Also hide room-specific volumetric cones, floating dust motes, and distant candle flame instanced clusters.
   - Shadow-map updates skip hidden rooms entirely; AI animation skinning runs **throttled (`15–20 Hz`)** in non-visible adjacent rooms and pauses animation matrices when `> 2` hops away (keeping pure nav/timer logic ticking).
4. **Analytical Light Leakage Guard:** Replace hardcoded `doorwayVisibility()` with a per-room active light list (max `2` bleed lights borrowed across open portals from an immediate neighbor room, tested against the connecting portal quad).

---

### 2.4 Per-Room GI Probe Chunking & Half-Float Upgrade

Instead of one monolithic `34×16×28` Float32 volume covering the entire palazzo (which scales poorly to 9 rooms across 3 wings), **chunk GI volumes per room**:

- **File Naming:** `engine/data/gi/<room_id>_sh_{r,g,b}.bin` + optional `<room_id>_sh_dyn.bin` (flickering hearth/moonlight channel) + `meta` entry in `scene_spec.json` (`nx, ny, nz, min, max, format: "rgba16f", sh_order: 1`).
- **Probe Spacing:** `~0.40 m` horizontal, `~0.35 m` vertical in grand rooms (`zone_a`: `~20×16×28` = `8,960` probes → **`70 KB` per `RGBA16F` file**, `~210 KB` RGB total!) and tighter `~0.30 m` in intimate rooms (`~24–48 KB` per file!).
- **Data Size Comparison (3-Zone Wing 1):**
  - Legacy Float32 monolithic: `4 × 243.7 KB` = **`975 KB`** (and `NearestFilter` bug risk!).
  - New Half-Float per-room chunks (`floor_caustic_ao.bin` also converted to `RGBA16F` = **`768 KiB`** vs `1,536 KiB` Float32): **~50% smaller download AND GPU VRAM**, mandatory WebGL2 hardware linear filtering, **~1.2–2.2 MB total across an entire 9-room palazzo**.
- **Streaming Policy:** Keep `activeRoom` + all `1-hop` connected rooms loaded into `Data3DTexture` objects; prefetch `2-hop` rooms asynchronously on idle frames (`requestIdleCallback` / background `fetch`). Dispose textures only if VRAM exceeds budget on low-memory devices.
- **Boundary Sampling:** Clamp each mesh's GI lookup to `room.min + 0.14 m .. room.max - 0.14 m` **unless** the point sits inside an open portal AABB (blend smoothly across `0.25 m` through the doorway using portal interpolation weights).

---

### 2.5 Blender → `gi_baker.cpp` / `scene_spec.json` Proxy Pipeline

Currently `gi_baker.cpp` (`lines 470–618`) hardcodes Zone A/B/C triangles inside `build_manor_geometry()`. Replace hardcoded C++ boxes with **lightweight Blender-exported GI & collision proxies**:

| Blender Naming Suffix | Purpose | Export Target | Consumer |
|---|---|---|---|
| `<name>_GI` | Ultra-low-poly watertight architectural shell & major opaque furniture (desk, bookcase monoliths, piers, vaults). **Material name = key in `material_manifest.json`!** | `assets/blender_src/proxies/<room_id>_gi.obj` (excluded from browser `dist/`!) | `gi_baker.cpp` (adds ~50-line `.obj` + `usemtl` parser reading albedo RGB from `material_manifest.json`) |
| `<name>_OCCLUDER` | Thin shadow-blocking cards / closed door proxies / chandelier cage silhouette | Same `_gi.obj` tagged `is_occluder_only` | `gi_baker.cpp` occlusion rays |
| `<name>_COL` | Simple convex boxes/capsules/ramps representing walkable floors, stairs, walls, furniture blockers | Exported as invisible meshes inside `<room_id>_col.glb` (or `scene_spec.json` metadata) | `three-mesh-bvh` capsule collision, gunshot blocking, AI floor height |
| `PORTAL_<id>` | Quad plane centered inside every doorway frame | Parsed into `scene_spec.json` `portals[]` | Portal culling, AI nav graph, audio occlusion, GI blend |
| `LIGHT_<room>_<type>_<n>` | Empty/Point/Spot markers with custom props (`kelvin`, `power`, `spot_angle`, `dynamic_channel`) | Parsed into `scene_spec.json` `lights[]` | `gi_baker.cpp` AND runtime shader uniforms (100% synced!) |
| `INTERACT_<id>` | Trigger bounds / examine pivot for puzzles, doors, pickups | Parsed into `scene_spec.json` `interactables[]` | `interact.js` / `puzzle.js` |

**Bake Command Workflow:**
```bash
# 1. Blender batch export emits scene_spec.json + proxies/<room_id>_gi.obj
# 2. Recompile & bake ONLY changed room(s) (zero external C++ deps, < 3–8 s per room on desktop)
g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o /tmp/gi_baker
/tmp/gi_baker --spec candlelight_test_01/engine/data/scene_spec.json --room zone_a --format f16
```
*Note: Add `--room <id>` and `--format f16` flags + minimal Wavefront `.obj` reader to `gi_baker.cpp` (zero new libraries). Keep legacy hardcoded fallback until Wing 1 `.glb` room shells replace `roomBuilder.js` / `studyParlorBuilder.js`.*

---

### 2.6 Hard Performance & Download Budgets

Target hardware baseline: **Desktop / mid-range laptop GPU** (e.g., GTX 1650 / RX 580 / Apple M1 / Intel Arc), `1920×1080` (`DPR ≤ 1.5`, capped at `1.25` on low tier), **60 FPS (`16.6 ms` frame budget)**.

#### Frame Time Budget (`16.6 ms` total)
| Pass | Budget | Enforcement Lever |
|---|---|---|
| JS gameplay, AI, portal culling, `three-mesh-bvh` queries | `≤ 2.5 ms` | Cap `1–4` active enemies; throttle off-screen AI animation |
| Shadow atlas + cube shadow map update | `≤ 2.0 ms` | Max `2` dynamic shadow casters/frame; static chandelier cube map refreshed only on chain-event/toggle |
| Main linear HDR pass (`MeshPhysicalMaterial` + FX + viewmodel) | `≤ 6.5 ms` | Portal culling, packed ORM, KTX2 VRAM bandwidth win, instanced crystals |
| Half-res GTAO + Half-res Volumetric Dust | `≤ 3.0 ms` | Half-resolution render targets + bilateral upsample |
| Dual-Kawase Bloom + 6-Point Star + AgX Composite | `≤ 1.5 ms` | Already built in `shaders.js` |
| **Driver / GC / Headroom** | **`1.1 ms`** | Zero per-frame `new THREE.Vector3()` allocations in hot loops |

#### Scene Complexity & Download Budgets
| Metric | Typical Active View | Hard Ceiling | Notes |
|---|---|---|---|
| **Draw calls** (main pass) | `70 – 120` | `180` | Merge static room kit pieces by material; `InstancedMesh` for books, chandelier crystals (`1` call for `1,200+` prisms!), dust motes, debris |
| **Rendered triangles** (camera view) | `180K – 350K` | `500K` | Achieved via portal culling + LOD1 swaps beyond `8 m` |
| **Shadow-casting triangles** | `≤ 80K` | `140K` | Cast shadows from simplified `_COL`/LOD1 proxies, never filigree crystal beads |
| **GPU VRAM (total resident)** | `140 – 220 MB` | `256 MB` | KTX2 block-compressed (`BC7`/`BC5`/`ASTC`) textures + `RGBA16F` RTs + GI volumes |
| **Initial Boot Download (Wing 1: Zones A–C + core rig)** | `~8 – 11 MB` | **`12 MB`** | Streams Wing 2 & Wing 3 `.glb` + GI chunks on approach / behind locked doors |
| **Full Multi-Room Palazzo Download (total)** | **`~24 – 31 MB`** | **`< 35 MB`** | Breakdown below |

#### Full Palazzo Download Byte Budget (`< 35 MB`)
| Bucket | Target Budget | Notes |
|---|---|---|
| JS Engine Bundle + Lazy Basis WASM | `~0.5 MB` | `~260 KB` gz JS + `~180 KB` gz WASM |
| Modular Architecture + Props `.glb` (Meshopt) | `~6 – 8 MB` | 9 connected palazzo rooms with beveled geometry |
| KTX2 Textures (ETC1S albedo + UASTC normals + ORM) | `~11 – 14 MB` | Replaces `89 MB` raw PNG/JPGs (`6–8×` reduction!) |
| Viewmodel Rig (Gloved Hands + Tools/Guns) + 3 Enemy Rigs | `~3 – 4 MB` | Meshopt + quantized animation tracks + KTX2 |
| Audio (compressed Opus `.webm` / `.ogg` / `.m4a` SFX + room IRs + tension loops) | `~3 – 5 MB` | Per-room IRs are `15–40 KB` each; SFX loaded lazily by wing |
| GI Probe Chunks (`RGBA16F`) + `scene_spec.json` + Caustic Map | `~1.8 – 2.3 MB` | `~1.2 MB` per-room L1-SH + `768 KB` caustic map + `~250 KB` JSON |
| **TOTAL** | **`~25.3 – 33.8 MB`** | **Hard cap: `35.0 MB` (CI/script check on `dist/`)** |

---

## 3. Blender + Banana Pro 3 Hyper-Real Prop Workflow ("Real Curves & Corners")

> **Core Aesthetic Rule:** Never wrap flat-shaded 90° boxes in strong normal maps and call it finished. In close-range `1900K–2400K` candlelight, RE4 Remake realism comes from **physical `2–8 mm` chamfered bevels catching warm grazing rim speculars**, true recessed panels/drawers/mullions, lathe-turned curves, and baked AO/curvature grime settling into crevices.

### 3.1 Step-by-Step Prop & Architecture SOP

1. **Pre-Production in Banana Pro 3:**
   - Generate an orthographic turnaround sheet (`Front / Side / Back / Top`, neutral `#808080` gray, flat overcast lighting, zero cast shadows) → save to `candlelight_test_01/sheets/`.
   - Generate flat-lit seamless tileable albedo swatches (`1024–2048 px`, zero directional highlights/shadows) → save to `candlelight_test_01/assets/textures/tileable/`.
   - Use Neon Gemini to double-check real-world 18th/19th-century European dimensions (door height `2.55–3.25 m`, dado rail `0.90 m`, desk `0.78 m`, chair seat `0.45 m`, wainscot depth `0.03–0.05 m`).

2. **Blender Modeling (Scale `1.0 unit = 1.0 m`, Apply Scale/Rot):**
   - Import turnaround sheets as background orthographic reference planes at exact `scene_spec.json` dimensions.
   - **Hard-Surface Architecture & Furniture (`real bevels, real depth`):**
     - Model actual recesses (panel frames, molding steps, keyhole escutcheons, shelf backs, drawer gaps — `2–5 cm` real depth, zero flat painted books or flat panel lines).
     - Add a **Bevel modifier**:
       - Hero props / pickups / firearm receivers: `width = 2–4 mm`, `segments = 2` (smooth silhouette specular roll-off).
       - Doors, boiserie moldings, desk/cabinet rails, fireplace masonry: `width = 4–8 mm`, `segments = 1–2`, `Limit Method = Angle (30°–35°)`.
     - Stack a **Weighted Normal modifier** below Bevel (`Keep Sharp` checked, `Face Influence` ON, `Weight = 50`). This bends flat-face normals cleanly onto the flat surface while dedicating the bevel strip to smooth grazing highlights — **no blurry shading gradients and no high-poly bake needed on mid-distance trim!**
   - **Organic & Baroque Hero Assets** (`OBJ_01` chandelier cage/scrolls, `OBJ_09` bronze leaping hare, busts, gloved hands, enemies):
     - Build **Sub-D / Sculpt high-poly** (`_HI` collection) with crisp drapery folds, acanthus reliefs, leather stitching, and wax drips → retopologize clean quad low-poly cage respecting silhouette curves and animation edge loops around finger/elbow/jaw joints.
   - **Create Required Proxies:** Add low-poly `<name>_COL` (walk/bullet bounds) and `<name>_GI` (simple architectural bounce shell) meshes in dedicated `COL` / `GI` collections.

3. **UV Unwrapping & High-to-Low Baking (Cycles):**
   - **Architecture & Modular Kits:** Tileable `UV0` scaled consistently to real-world meters matching `material_manifest.json` `tile_meters` (so wood grain & limestone blocks align identically across walls!). Optional `UV1` for unique macro AO / grime decals.
   - **Hero Props, Pickups, Hands, Weapons, Enemies:** Non-overlapping `UV0`, texel density **uniform within each asset tier**, `4–8 px` UV island margin (prevents mip bleeding in KTX2).
   - **Cycles Bake Settings** (for high-poly → low-poly assets):
     - Output `16-bit PNG` linear intermediate maps (never bake normals straight to JPEG!).
     - Cage extrusion: `2–5 mm` (use explicit cage mesh for guns/hands/busts to prevent finger-to-finger bleed).
     - **Normal Map:** Tangent space, **OpenGL (`+Y` green up)**, **MikkTSpace** basis.
     - **Ambient Occlusion:** Local distance `0.15–0.35 m` (props/hands) or `0.60–1.20 m` (room kits), `64–128` samples.
     - **Curvature / Pointiness Map:** Baked via Geometry `Pointiness` / Bevel-shader diff or `ShaderNodeNewGeometry` ramp — drives edge wear & burnished brass!

4. **Compositing Baked Maps over Banana Pro 3 Tileables & Packing ORM:**
   - Composite inside Blender Compositor/Shader Baker or Python (`Pillow`/`numpy` extension of `tools/derive_pbr_maps.py`):
     - **Albedo (sRGB):** `albedo_final = albedo_tile * mix(1.0, ao_baked, 0.45..0.65)` (subtle crevice patina only — **do not crush albedo black**, let GI/GTAO do dynamic shading!). Brighten raised ormolu/brass edges slightly via `curvature`.
     - **Roughness (Linear):** `rough_final = clamp(rough_tile + (1.0 - ao_baked) * 0.25 - max(0.0, curv - 0.5) * 0.18, r_min, r_max)` — dust settles rough in crevices; touched leather/brass rims polish smooth!
     - **Metalness (Linear):** Strictly binary (`0.0` dielectric wood/plaster/stone/fabric vs `0.88–1.0` bare gold/brass/iron/gun steel). **Cleanup note for `derive_pbr_maps.py` & `material_manifest.json`:** Zero out all **four** small non-zero dielectric metallic values — `baroque_fresco_wall` (`0.04`), `fresco_vault_ceiling` (`0.05`), `vintage_damask_green` (`0.05`), and `antique_bookshelf_spines` (`0.08`) — to `0.0` unless masking genuine gold-leaf foil/threads, keeping energy conservation clean in `MeshPhysicalMaterial`.
     - **Normal (Linear, OpenGL `+Y`):** Reoriented Normal Mapping (RNM) blend combining macro **baked high-poly normal** + micro **Banana tileable detail normal** (`strength 0.35–0.65`).
     - **Pack ORM (Linear RGB):** `R = AO`, `G = Roughness`, `B = Metalness` → **drop runtime `height` textures** (`13 MB` saved immediately, zero visual loss!).

5. **glTF 2.0 Export from Blender:**
   - Format: **glTF Binary (`.glb`)**, Transform: **`+Y Up` = ON**.
   - Geometry: Apply Modifiers = **ON**, UVs = **ON**, Normals = **ON**, **Tangents = ON (mandatory for MikkTSpace!)**, Vertex Colors = only if used for blending.
   - Materials: Export PBR Metallic-Roughness with linked **baseColor**, **normal** (OpenGL +Y), and **packed ORM** (`ao`/`rough`/`metal` sharing one image node).
   - Skinning/Animation: Max **`4` bone influences per vertex**, Bake Animation NLA strips named canonically, zero `Simplify`/compression inside Blender (delegate all compression to `gltf-transform` below).

6. **Exact `gltf-transform` CLI Compression Pipeline:**
   Requires Node `@gltf-transform/cli` + `KTX-Software` (`toktx` on `PATH`). Run **per exported `.glb`**:

   ```bash
   # Step A: Clean unused nodes/data & deduplicate identical materials/accessors
   npx gltf-transform dedup input_raw.glb step1.glb
   npx gltf-transform prune step1.glb step2.glb

   # Step B: KTX2 ETC1S for sRGB color/emissive maps (6-10x smaller; crisp in candlelight)
   # (Check your installed CLI version's regex syntax via `npx gltf-transform etc1s --help`)
   npx gltf-transform etc1s step2.glb step3.glb \
     --slots "(baseColorTexture|emissiveTexture)" \
     --quality 208 --compression 3

   # Step C: KTX2 UASTC + Zstd for LINEAR normal + packed ORM maps (zero blocky normal banding!)
   npx gltf-transform uastc step3.glb step4.glb \
     --slots "(normalTexture|metallicRoughnessTexture|occlusionTexture)" \
     --level 3 --rdo --rdo-lambda 1.0 --zstd 18

   # Step D: Meshopt geometry + animation compression (preserves tangents & rig order)
   npx gltf-transform meshopt step4.glb output_compressed.glb --level medium

   # Cleanup intermediates
   rm -f step1.glb step2.glb step3.glb step4.glb
   ```
   - **Rule:** **Never** apply `gltf-transform simplify` automatically to hero props, pickups, or first-person weapons (it collapses crisp `2–4 mm` bevels). Only use `simplify` for manually checked LOD1 variants (`--ratio 0.45 --error 0.01`).
   - **Standalone Tileable KTX2s** (for procedural fallback walls/floors before `.glb` conversion): encode directly with `toktx --t2 --bcmp --qlevel 208 --assign_oetf srgb out_albedo.ktx2 in_albedo.png` (albedo) and `toktx --t2 --uastc 3 --uastc_rdo_l 1.0 --zcmp 18 --normal_mode --assign_oetf linear out_normal.ktx2 in_normal.png` (normals).
   - **Verification:** Always test `output_compressed.glb` in the engine and check `npx gltf-transform inspect output_compressed.glb` to verify MikkTSpace `TANGENT` attributes survived, normals are `UASTC`, albedos are `ETC1S`, and total size meets the tier budget below.

---

### 3.2 Triangle, Texture & Material Slot Budgets per Asset Tier

| Asset Tier | Examples | Tris (LOD0 / LOD1) | Texture Res (KTX2) | Packed Budget (`.glb` w/ tex) | Material Slots | Collision / GI Proxy |
|---|---|---|---|---|---|---|
| **Modular Room Kit** *(per 3–4 m bay, door, arch, vault)* | Frescoed pilaster bay, walnut boiserie wall, shuttered door frame, fireplace surround | `1,500 – 4,500` / `600 – 1,500` | `1024²`–`2048²` shared tileables (ETC1S/UASTC) | `60 – 250 KB` *(shared tex)* | `1 – 2` | `_COL` box/convex + `_GI` watertight shell |
| **Hero Prop** | `OBJ_01` collapsed chandelier *(crystals instanced!)*, twin-pedestal desk, leaping hare bronze, parlor altar/clock | `8,000 – 25,000` *(chandelier frame + wax)* / `3,500 – 9,000` | `2048²` hero (1024² fallback) | `0.8 – 2.2 MB` | `2 – 4` *(crystal = separate instanced mesh)* | `_COL` simple convex + `_GI` silhouette box |
| **Standard Prop** | Armchair, tea table, sconce, ceramic urn, candle cluster, bust | `1,500 – 5,000` / `600 – 1,800` | `1024²` *(or shared trim)* | `150 – 500 KB` | `1 – 2` | `_COL` box/cylinder |
| **Pickup / Inspectable** | Pocket watch (`11:47`), brass key, wax seal, clue box, ammo box, notes | `1,200 – 4,500` *(examined inches from lens!)* | `1024²` | `200 – 650 KB` | `1 – 2` | Sphere/box trigger + examine pivot |
| **FP Gloved Hands + Tool / Firearm** | ~25-bone riding glove + linen cuff + wool sleeve + bull's-eye dark lantern / break-action revolver / coach gun | `18,000 – 32,000` total on-screen *(hands `~10–14K` + gun/lantern `~8–18K`)* | `2048²` *(hands)* + `2048²` *(hero gun/lantern)* | `1.5 – 2.8 MB` | `2 – 3` | N/A (viewmodel depth-cleared pass) |
| **AI Enemy Archetype** | Wax-bound servant / sound-light stalker / wing warden (body + clothing + hit-zone rig) | `12,000 – 24,000` / `5,000 – 9,000` | `2048²` *(body)* + `1024²` *(props/hair/head)* | `1.2 – 2.4 MB` | `2 – 3` | Capsule `_COL` + bone-attached hit-zone capsules (`head`, `torso`, `limbs`) |

---

### 3.3 Ready-to-Use Banana Pro 3 Prompt Templates

Replace bracketed `[VARIABLES]` directly; generate at highest square/landscape output and archive source PNGs under `sheets/` or `assets/textures/tileable/`.

#### Template 1 — Orthographic Prop Turnaround Sheet (for Blender Modeling)
> `Technical 3D modeling orthographic turnaround reference sheet of [OBJECT, e.g., an antique 19th-century European brass bull's-eye dark lantern with rotating shutter hood, hinged rear oil reservoir door, riveted chimney vents, and leather-wrapped wire bail handle]. Four strictly orthographic views aligned on one clean grid: Front, Right Side, Back, and Top-Down. Neutral flat uniform studio lighting, zero cast shadows, zero dramatic rim glow, zero perspective distortion. Solid neutral mid-gray #808080 background. Authentic worn materials: [e.g., tarnished antique brass with verdigris crevices, dark soot on inner chimney, cracked oxblood leather strap]. Crisp mechanical bevels, rivets, hinges, and glass lens housing clearly legible. No text labels, no hands, no scenery, no film grain.`

#### Template 2 — Seamless Tileable Flat-Lit PBR Albedo Swatch
> `Seamless tileable top-down flat-lit PBR albedo texture swatch of [MATERIAL, e.g., 18th-century Italian palazzo honed dark basalt and warm ivory limestone diamond floor tiles with dusty recessed lime mortar seams and subtle hairline age cracks]. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero specular glare, zero directional shadows, zero vignette, zero perspective. Repeatable seamlessly on all four edges (left matches right, top matches bottom). Physical scale represents [e.g., 2.2 m x 2.2 m]. High micro-surface material fidelity matching Resident Evil 4 Remake photogrammetry scans.`

#### Template 3 — Carved Architectural Trim Sheet / Relief Strip
> `Seamless horizontally tileable orthographic PBR albedo trim sheet of [TRIM SET, e.g., 18th-century dark carved European walnut boiserie moldings: top horizontal band of dentil cornice, middle band of gilded ormolu acanthus bead-and-reel, bottom band of deeply recessed beveled wainscot panel rails and dark bronze keyhole escutcheon]. Strictly straight horizontal bands aligned edge-to-edge, flat even diffuse illumination, zero cast shadows, zero perspective warp, crisp carved depth variations suitable for height/normal derivation, aged wax patina without neon saturation.`

#### Template 4 — Period Firearm / First-Person Riding Glove Detail Sheet
> `Hyper-realistic orthographic close-up reference sheet of [ASSET, e.g., a 19th-century European dark brown kidskin leather riding glove over a starched off-white ruffled linen cuff and dark charcoal worsted wool coat sleeve / top-break antique blued-steel revolver with walnut checkered grip and tarnished brass trigger guard]. Side profile, top spine view, and three-quarter detail inset showing stitching, creases, knurling, serial engraving, and worn edge bluing. Neutral flat studio lighting, #808080 background, zero shadows, museum archival photography sharpness, Resident Evil Village / RE4 Remake material accuracy.`

---

### 3.4 Blender Python (`bpy`) Batch-Export Automation Blueprint

Save as `candlelight_test_01/tools/blender_export_batch.py` and invoke headless:  
`blender --background assets/blender_src/<scene>.blend --python tools/blender_export_batch.py -- --room zone_a`

Key automated responsibilities (keep script compact & deterministic):

```python
# Blueprint outline for tools/blender_export_batch.py (run inside Blender 4.x)
import bpy, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS_OUT = ROOT / "assets" / "models"
PROXY_OUT = ROOT / "assets" / "blender_src" / "proxies"
BUDGETS = {"architecture": 4500, "props": 25000, "pickups": 4500, "viewmodel": 32000, "enemies": 24000}

def validate_object(obj, tier):
    if obj.type != "MESH" or obj.name.endswith("_HI"):
        return
    if tuple(round(s, 4) for s in obj.scale) != (1.0, 1.0, 1.0):
        raise RuntimeError(f"[SCALE] Apply scale (Ctrl+A) on {obj.name}: {obj.scale[:]}")
    deps = bpy.context.evaluated_depsgraph_get()
    eval_mesh = obj.evaluated_get(deps).to_mesh()
    tris = sum(max(0, len(p.vertices) - 2) for p in eval_mesh.polygons)
    if tris > BUDGETS[tier] and not obj.name.endswith(("_COL", "_GI")):
        print(f"[WARN] {obj.name} ({tier}) has {tris} tris > budget {BUDGETS[tier]}")
    if not eval_mesh.uv_layers:
        raise RuntimeError(f"[UV] Missing UV0 on {obj.name}")
    obj.evaluated_get(deps).to_mesh_clear()

def export_tier_glb(collection_name, tier, out_name):
    col = bpy.data.collections.get(collection_name)
    if not col: return
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        if obj.name.endswith(("_HI", "_GI", "_COL")): continue
        validate_object(obj, tier)
        obj.select_set(True)
    out_path = MODELS_OUT / tier / f"{out_name}.glb"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path), use_selection=True, export_format="GLB",
        export_yup=True, export_apply=True, export_texcoords=True,
        export_normals=True, export_tangents=True,      # MikkTSpace tangents!
        export_materials="EXPORT", export_skins=True, export_all_influences=False,
        export_nla_strips=True, export_animations=True,
    )
    print(f"[EXPORT] {out_path}")

def export_gi_obj(room_id):
    col = bpy.data.collections.get(f"GI_{room_id}")
    if not col: return
    PROXY_OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in col.objects: o.select_set(True)
    # Blender 4.x built-in C++ OBJ exporter (Y-up matches scene_spec.json!)
    bpy.ops.wm.obj_export(
        filepath=str(PROXY_OUT / f"{room_id}_gi.obj"), export_selected_objects=True,
        forward_axis="NEGATIVE_Z", up_axis="Y", export_materials=True, export_triangulated_mesh=True,
    )
    # Also write sidecar material assignment JSON or enable export_materials=True to keep `usemtl`
```
- **Additional hooks to add in implementation:**
  1. Walk `LIGHT_*` and `PORTAL_*` empties/quads in the scene and update `engine/data/scene_spec.json` non-destructively (preserving manual gameplay flags like `locked` or `safe_room`).
  2. Chain-call `npx gltf-transform ...` immediately after `export_tier_glb()` so artists only click **one** export command and receive compressed, budget-checked `.glb` files.
  3. Keep `export_materials=True` (or emit `usemtl` tags) on `_gi.obj` so `gi_baker.cpp` looks up each patch's albedo straight from `textures/material_manifest.json`.
  4. Validate that Blender vertex groups on rigged assets have `≤ 4` bone weights per vertex (`export_all_influences=False`) and zero unapplied `Mirror`/`Bevel` modifiers before tangent computation.

---

## 4. Exact 4-Tool Workflow Division & Folder Structure

### 4.1 Tool Ownership Matrix (Zero Overlap)

```mermaid
flowchart LR
    G["Neon Gemini\n(Design, Lore, Math, Specs)"] -->|"Dimensions, palettes, prompts, puzzle graph"| B["Banana Pro 3\n(Visuals & Flat-Lit Textures)"]
    G -->|"JSON specs, shader math, AI FSM"| C["Claude Code (Desktop)\n(Engine, GI Baker, Compression, Tests)"]
    B -->|"Turnaround sheets + tileable albedos"| L["Blender 4.x\n(Beveled Modeling, Rigging, Baking)"]
    L -->|".glb (MikkTSpace) + _COL + _GI.obj + lights/portals"| C
    C -->|"gltf-transform KTX2/Meshopt + gi_baker.cpp + Vite dist"| W["Browser Runtime\n(WebGL2, 60 FPS, <35 MB)"]
```

| Tool | Owns | Delivers | Must NOT Do |
|---|---|---|---|
| **Neon Gemini** | Game/narrative bibles, metric floorplan bounds, historical accuracy, puzzle dependency graphs, Banana Pro 3 prompt crafting, shader/AI math specs | Markdown specs (`bible/*.md`), prompt templates, architecture/package evaluations | Final production `.glb` geometry or unverified runtime code edits |
| **Banana Pro 3** | Reference sheets, orthographic prop turnarounds, seamless flat-lit tileable albedos, portrait/clue artwork, relief trim sheets | High-res PNG/JPG in `sheets/`, `assets/textures/tileable/`, `refs/` | Baked perspective lighting/shadows, final 3D topology, UI chrome |
| **Blender (4.x)** | Metric blockouts, beveled `2–8 mm` hard-surface kits, Weighted Normals, sculpted hero assets, UV unwraps, high→low AO/Normal/Curvature baking, ORM packing, ~25-bone FP hand rig + enemy rigs + NLA animations, `_COL`/`_GI`/`PORTAL_`/`LIGHT_` markers | Raw `.glb` (with MikkTSpace tangents), `_gi.obj` proxies, `scene_spec.json` spatial updates, source `.blend` files in `assets/blender_src/` | Hand-editing JS/GLSL runtime shaders or shipping uncompressed raw PNGs to `dist/` |
| **Claude Code (desktop)** | Vite + npm setup, `patchManorPhysicalMaterial`, portal culler, `three-mesh-bvh` collision/raycasts, `nav.js` portal A*, AI FSM, Web Audio HRTF + `ConvolverNode`, `gi_baker.cpp` `.obj`/HalfFloat/`--room` upgrade, `gltf-transform` compression script, automated build/size/FPS verification | Working `dist/` web app, compiled GI chunks, compressed `.glb`/`.ktx2` assets, `sounds.json` wiring | Sculpting complex hero meshes procedurally out of `BoxGeometry` (`makeBox`) once Blender assets exist |

---

### 4.2 Canonical Repository Folder Structure

Extends `candlelight_test_01/` cleanly while separating **build-excluded authoring sources** (`assets/blender_src/`, `sheets/`, `refs/`) from **shipped runtime assets** (`assets/models/`, `assets/textures/ktx2/`, `audio/`, `engine/data/gi/`):

```text
candlelight_test_01/
├── BIBLE.md                              # Master hub index linking bible/01..04
├── bible/                                # Specs (01_world, 02_gameplay, 03_tech, 04_claude_code_prompts)
├── refs/                                 # Original reference photos (excluded from dist)
├── sheets/                               # Banana Pro 3 orthographic turnarounds (excluded from dist)
├── studies/                              # Legacy technical & dimension studies
├── assets/
│   ├── blender_src/                      # Source .blend files + proxies/<room>_gi.obj (Git LFS, excluded from dist!)
│   ├── models/                           # SHIPPED compressed .glb (Meshopt + KTX2 + MikkTSpace tangents)
│   │   ├── architecture/                 # room_<id>.glb, modular bays, doors, frames, <room>_col.glb
│   │   ├── props/                        # OBJ_01..OBJ_N hero & standard beveled props
│   │   ├── pickups/                      # Pocket watch, keys, notes, bull's-eye lantern, ammo
│   │   ├── viewmodel/                    # fp_hand_rig.glb, bullseye_lantern.glb, revolver_webley.glb, coach_gun.glb, percussion_pistol.glb
│   │   └── enemies/                      # wax_servant.glb, vesper_stalker.glb, wing_warden.glb (rigged + animations)
│   └── textures/
│       ├── tileable/                     # Source Banana Pro 3 flat-lit swatches (migrate from textures/albedo/)
│       ├── baked/                        # Intermediate 16-bit PNG Normal/AO/Curvature/ORM (excluded from dist)
│       ├── ktx2/                         # SHIPPED standalone tileables (ETC1S albedo, UASTC normal/ORM)
│       └── lut/                          # Optional tiny grading / reveal masks
├── audio/                                # SHIPPED Opus (.webm/.ogg/.m4a) + sounds.json (migrated from engine/audio/)
│   ├── sfx/                              # Footsteps (stone/wood/rug), weapons, reloads, latches, puzzle foley
│   ├── ambience/                         # Per-room drones, hearth crackle, distant drafts/groans
│   ├── ir/                               # Short mono/stereo Impulse Responses (15-40 KB/room for ConvolverNode)
│   ├── music/                            # Sparse safe-room cue & dynamic tension/chase stems
│   ├── vo/                               # Optional voice/whisper fragments
│   └── sounds.json                       # Master event -> file list + room reverb/bus config (served at ./audio/)
├── textures/                             # Legacy Phase 1–3 textures (89 MB raw — phase out once KTX2 migrates!)
├── tools/
│   ├── generate_scene_spec.py            # Generates/merges scene_spec.json
│   ├── derive_pbr_maps.py                # Upgrade with --pack-orm + metallic=0 dielectric fix
│   ├── blender_export_batch.py           # Headless bpy validator + glb / _gi.obj / spec exporter
│   └── compress_assets.sh                # Batch gltf-transform + toktx pipeline + 35 MB dist budget check
└── engine/
    ├── package.json                      # "type": "module"; three, three-mesh-bvh, meshoptimizer, vite, @gltf-transform/cli
    ├── vite.config.js                    # Replaces server.mjs; copies basis transcoder; proper MIME/caching
    ├── index.html
    ├── public/basis/                     # basis_transcoder.js + .wasm (lazy-loaded once by KTX2Loader)
    ├── cpp_gi/
    │   └── gi_baker.cpp                  # Add Wavefront .obj proxy parser, --room <id>, --format f16
    ├── data/
    │   ├── scene_spec.json               # Authoritative rooms, portals, lights, interactables, GI metadata
    │   ├── floor_caustic_ao.bin          # Upgraded to RGBA16F (768 KB vs 1.5 MB Float32)
    │   └── gi/                           # Per-room RGBA16F L1-SH chunks (<room_id>_sh_{r,g,b,dyn}.bin)
    └── src/
        ├── shaders.js                    # Keep FX/optics raw ShaderMaterials + add patchManorPhysicalMaterial()
        ├── loaders.js                    # Shared GLTFLoader + MeshoptDecoder + KTX2Loader singleton
        ├── portals.js                    # Portal visibility culling + doorway light/audio occlusion
        ├── physics.js                    # three-mesh-bvh 3D capsule, gunshot raycasts, enemy LOS
        ├── nav.js                        # Room-portal A* + per-room 2D SDF (reusing walk.js EDT) + steering
        ├── giStream.js                   # Per-room RGBA16F Data3DTexture loader/eviction manager
        ├── sound.js                      # Upgrade with PannerNode HRTF + per-room ConvolverNode + low-pass
        └── ...                           # Existing main.js, items.js, interact.js, puzzle.js, etc.
```

---

### 4.3 Concrete Migration Order (For Claude Code — Zero Broken Builds)

1. **Tooling & Bundler:** Move `engine/package.json` to `"type": "module"`, install `three`, `meshoptimizer`, `three-mesh-bvh`, `vite`, `@gltf-transform/cli`, remove `vendor/three.module.min.js`, add `vite.config.js`, copy `basis/` transcoder to `public/basis/`, and gate `preserveDrawingBuffer` behind `?capture=1`.
2. **Texture & GI Quick Wins (Biggest instant drop!):** Add `--pack-orm` to `derive_pbr_maps.py` (fixing `metallic` on fresco/damask), encode existing 18 materials to KTX2 (**`89 MB` → `~6–10 MB`**), and add `--format f16` + per-room chunking + `.obj` proxy parsing to `gi_baker.cpp` (`main.js` switches `FloatType` → `HalfFloatType`, fixing `NearestFilter` fallback forever).
3. **Material Migration:** Implement `patchManorPhysicalMaterial()` (`MeshPhysicalMaterial.onBeforeCompile`) in `shaders.js`, verify visual parity against Zone A chandelier reflections & AgX composite, and confirm non-floor sampler count drops from `16` → `9–10`.
4. **Portals, BVH & Nav:** Add `portals.js` reading `scene_spec.json` `portals[]` (replacing hardcoded `wallX = 3.92`), add `physics.js` (`three-mesh-bvh` capsule + raycast + LOS), and refactor `walk.js`'s EDT into per-room chunks inside `nav.js`.
5. **Audio & First `.glb` Vertical Slice:** Upgrade `sound.js` with `PannerNode` HRTF + per-room `ConvolverNode`, migrate one room bay + `fp_hand_rig.glb` + `bullseye_lantern.glb` + `wax_servant.glb` from Blender via `compress_assets.sh`, and lock CI/build check at **`dist/ < 35 MB`** (Wing 1 boot `< 12 MB`) and **`60 FPS`**.
