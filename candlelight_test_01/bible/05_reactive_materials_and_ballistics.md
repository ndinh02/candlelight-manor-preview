# 05 — Light-Reactive Materials, PMREM Reflections & Ballistic Surface Damage

> **Target Bar:** Resident Evil 4 Remake / RE Village tactile materiality inside **WebGL2 at 60 FPS** — ormolu brass and blued revolver steel genuinely reflecting burning candle clusters and fresco vaults, rough hammered iron retaining metallic brilliance, and `.455` bullets carving real **3D parallax-occluded craters, stripped bright metal rims, splintered lacquer, and cooling `2000K` hot edges** in real time.  
> **Architecture Compatibility:** Extends `patchManorPhysicalMaterial` (`MeshPhysicalMaterial.onBeforeCompile`) defined in [`03_tech_and_asset_pipeline.md`](03_tech_and_asset_pipeline.md) §2.2 with **0 KB extra npm dependencies** (all core BRDFs already ship inside Three.js r170!).  
> **Companion Visual Sandbox:** Validated interactively in `engine/lab/material_bullet_lab.html` (independent test harness built alongside this spec).

---

## 1. Gap Audit of Current Engine (`engine/src/shaders.js`)

Verified directly against [`candlelight_test_01/engine/src/shaders.js`](../engine/src/shaders.js) (2,116 lines, Three.js r170) and [`material_manifest.json`](../textures/material_manifest.json):

| # | Defect | Exact Repo Location | Visual / Gameplay Symptom |
|---|---|---|---|
| 1 | **Scalar `uMetallic` uniform (no per-texel patina mask)** | `createManorSurfaceMaterial` (`shaders.js:423, 507, 548`); `uIsIron` (`shaders.js:610, 666–670`) | A single mesh cannot hold matte dielectric oxide/verdigris (`metalness = 0.0, rough = 0.75`) beside scraped raw brass (`metalness = 1.0, rough = 0.14`). `createOrmoluMetalMaterial` fakes patina via `smoothstep(0.38, 0.78, h)` clamping `metallic` to `[0.75, 0.96]` (never dielectric oxide!). |
| 2 | **Unused `uRoughMap` in metalwork shader** | `createOrmoluMetalMaterial` (`shaders.js:607, 634, 664, 669`) | Declares and binds `uRoughMap` (wasting 1 sampler unit!) but hardcodes `rough = mix(0.58, 0.14, raisedMask)` and iron `rough = 0.50`, discarding calibrated map micro-variation. |
| 3 | **Zero PMREM specular cubemap IBL** | `shaders.js:551–553`, `705–706`, `724` | Specular reflections sample `sampleMultiBounceGI(vWorldPos, R)` — a **4-coefficient L1-SH diffuse irradiance grid** (`34×16×28`). L1-SH encodes only constant + linear hemisphere gradients, so smooth gold bobeches and gun steel reflect flat warm-orange smudges instead of chandelier flames and arches. |
| 4 | **Single-scatter GGX energy loss** | `evalPointBRDF` (`shaders.js:200–252`) | Pure `D_GGX * V_SmithGGX * F_Schlick` omits multi-bounce microfacet scattering, darkening rough hammered wrought iron (`rough = 0.50–0.64`) and tarnished bronze by ~25–40%. |
| 5 | **No anisotropic GGX** | `D_GGX` (`shaders.js:200–204`) | Strictly isotropic lobe. Spun lathe-turned brass (`bullseye_lantern`, banker lamp dome, candle collars) and brushed gun barrels/cylinders miss authentic directional streak highlights. |
| 6 | **No thin-film oxide iridescence** | `F_Schlick` (`shaders.js:213–216`) | Flat RGB `F0` cannot produce constructive/destructive interference shifts (midnight steel-blue → violet → bronze) across `380–520 nm` hot-blued firearm steel (`revolver_webley`) or heat-tarnished ormolu. |
| 7 | **No dual-lobe `clearcoat`** | `createManorSurfaceMaterial` (`shaders.js:404–595`) | Varnished dark walnut boiserie, glazed porcelain teacups, wet `zone_h` conservatory limestone, and pooled melted wax cannot layer a sharp specular varnish over a rougher wood/stone substrate. |
| 8 | **Ad-hoc sheen & rim hacks** | `shaders.js:573–576`, `702–709` | Uses `pow(1.0 - NoV_s, 3.2) * uSheen` tinted toward hardcoded `vec3(1.0, 0.78, 0.52)` instead of energy-conserving `Charlie` microfiber BRDF, plus unphysical `fireRimGlow` compensating for missing PMREM reflections. |
| 9 | **Beeswax SSS locked to upright taper `vLocalY`** | `createMeltedBeeswaxMaterial` (`shaders.js:824–835`) | `exp(-distBelowRim * k)` assumes a vertical candle cylinder with its own top wick. Breaks on horizontal dripping wax mounds on `wax_servant` or external flashlight/muzzle-flash backlighting. |
| 10 | **Manual `pow(rgb, 2.2)` & sampler saturation** | `shaders.js:472, 647`, `COMMON_LIGHTING_GLSL:51–64` | Approximate gamma decode instead of GPU `SRGB8_ALPHA8`; `createManorSurfaceMaterial` hits **16/16** WebGL2 minimum samplers (`createOrmoluMetalMaterial` hits **12/16**). |
| 11 | **Zero ballistic decal / dent system** | Entire `engine/src/` | No ring-buffered decal pool, impact atlas, POM crater parallax, RNM normal blending, patina-strip/scorch override, grazing ricochet streak, or cooling hot-metal rim. |

**Confirmed Built-In Support in Repo's Three.js r170 (`engine/vendor/three.module.min.js`):**  
`DFGApprox`, `computeMultiscattering`, `evalIridescence` / `iridescenceThickness`, `USE_ANISOTROPY` (`D_GGX_Anisotropic`, `V_GGX_SmithCorrelated_Anisotropic`), `D_Charlie`, `clearcoatNormal`, `PMREMGenerator`, and `AgXToneMapping` are **all natively compiled into Three.js r170** (`DecalGeometry` ships in `three/examples/jsm/geometries/DecalGeometry.js`). Zero new npm packages required.

---

## 2. Reflective Metals & Light-Reactive Material Models

### 2.1 Room-Local Parallax-Corrected PMREM Specular Cubemaps

Each of the 9 canonical rooms (`zone_a..zone_i` in `scene_spec.json`) gets **one** prefiltered specular environment probe (**`CubeUV` 2D atlas**, `THREE.CubeUVReflectionMapping`, **1 sampler**!).

- **Resolution & Size:** Capture `CubeCamera` at **`128 px` (small/intimate rooms: `zone_b`, `zone_c`, `zone_e`, `zone_f`) or `256 px` (hero reflective rooms: `zone_a`, `zone_g`, `zone_h`, `zone_i`)**, `THREE.HalfFloatType` (`RGBA16F`), converted via `PMREMGenerator.fromCubemap()`.
  - Offline optional KTX2/HDR cache: **`~180–250 KB`/room** (`~1.8 MB` total across 9 rooms; or baked at room load in **`< 8 ms`** per room at boot hiding characters/viewmodel!).
- **Capture Position:** Centered at eye-height focal axis inside the room (e.g., `zone_a`: `[0.0, 1.85, -3.60]`, viewing collapsed chandelier + vault arches + diamond floor). Exclude `fp_hand_rig`, AI enemies, and dynamic decals during probe capture.
- **Box-Parallax Correction (Lagarde & Zanuttini 2012):** Inside `patchManorPhysicalMaterial`'s `#include <envmap_physical_pars_fragment>`, warp reflection vector `R` using the active room's canonical `boxMin` / `boxMax` (from `scene_spec.json` `rooms[]`):

```glsl
vec3 boxParallaxCorrect(vec3 P, vec3 R, vec3 probePos, vec3 boxMin, vec3 boxMax) {
  vec3 safeR = vec3(
    abs(R.x) < 1e-5 ? 1e-5 : R.x,
    abs(R.y) < 1e-5 ? 1e-5 : R.y,
    abs(R.z) < 1e-5 ? 1e-5 : R.z
  );
  vec3 tMax = (boxMax - P) / safeR;
  vec3 tMin = (boxMin - P) / safeR;
  vec3 tFar = max(tMax, tMin);
  float tHit = min(min(tFar.x, tFar.y), tFar.z);
  vec3 hitPos = P + R * max(tHit, 0.0);
  return normalize(hitPos - probePos);
}
```
- **Dynamic World-Beat Invalidation:** Do **not** re-render `CubeCamera` per frame. Re-bake the active room's PMREM **only** on discrete major lighting shifts (`EVT_HEARTH_FLARE`, `EVT_MOONLIGHT_THRESHOLD`, `EVT_MIDNIGHT_UNBIND`, or bull's-eye shutter? No — handheld light stays direct-BRDF only!). Optionally modulate PMREM intensity smoothly (`0.96–1.04`) with room-aggregate candle flicker so reflections feel alive at `0.0 ms` cost.
- **Cross-Portal Reflection Fallback:** Blend PMREM tint/intensity down gently inside deep doorway alcoves (`0.25 m` transition across `portal_*`), avoiding jarring reflection snaps when stepping between `zone_g` (`2050K`) and `zone_h` (`7000K` moonlight).

---

### 2.2 Physically Based Metallic & Oxide Upgrades (Inside `patchManorPhysicalMaterial`)

#### A. Multi-Scatter GGX Energy Compensation (Turquin 2019 / Fdez-Agüera)
For indirect PMREM IBL and built-in lobes, **Three.js r170 automatically invokes `computeMultiscattering`** (`DFGApprox` → `singleScattering` + `multiScattering`). For our **custom injected direct candle/spot loop** (`evalPointBRDF`), replace pure single-scatter specular with Turquin's closed-form energy compensation so hammered iron and tarnished bronze never turn dull black at grazing angles:

```glsl
// Analytic single-scatter directional albedo approximation (Lazarov / Karis fit)
vec2 envDFGApprox(float NoV, float roughness) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4( 1.0,  0.0425,  1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

// Energy-conserving Fdez-Agüera / Turquin multi-scatter direct specular multiplier
vec3 evalMultiScatterSpec(vec3 f_ss, vec3 F0, float NoV, float roughness) {
  vec2 dfg = envDFGApprox(NoV, roughness);
  float E_ss = clamp(dfg.x + dfg.y, 0.08, 1.0);
  // Restores (1 - E_ss)/E_ss energy lost to multiple microfacet bounces, tinted by F0
  return f_ss * (1.0 + F0 * (1.0 / E_ss - 1.0));
}
```
*Sanity check:* Smooth mirror brass (`rough = 0.08`) → `E_ss ≈ 1.0` (`1.0×`, unchanged). Rough hammered iron (`rough = 0.60, F0 = 0.56`) → `E_ss ≈ 0.67` → `1.28×` energy boost (realistic warm metallic sheen without fake `fireRimGlow`!).

#### B. Anisotropic GGX (`USE_ANISOTROPY`)
Enable `mat.anisotropy` (`0.0–1.0`) + `mat.anisotropyRotation` on lathe-turned and brushed metals (zero extra texture sampler when driven by UV tangent direction via MikkTSpace `vTBN`!):
- **`bullseye_lantern.glb` spun brass bezel & drum:** `anisotropy = 0.55`, UV aligned circumferentially.
- **`revolver_webley.glb` brushed barrel flats & fluted cylinder:** `anisotropy = 0.45`, aligned along barrel machining axis (`-Z`).
- **Brass candle collars & Zone B banker lamp dome (`OBJ_04`):** `anisotropy = 0.60`.
- Inside the injected direct candle loop, route anisotropic materials to Three.js r170's built-in `D_GGX_Anisotropic(alphaT, alphaB, dotNH, dotTH, dotBH)` + `V_GGX_SmithCorrelated_Anisotropic(...)` so both PMREM IBL **and** direct flames streak identically!

#### C. Thin-Film Oxide Iridescence (`iridescence`)
Three.js r170 provides `evalIridescence(outsideIOR, eta2, cosTheta1, thinFilmThickness, baseF0)` natively — **0 extra samplers**:
- **`blued_gun_steel` (`revolver_webley.glb`, `coach_gun.glb`):**
  - `iridescence = 0.85`, `iridescenceIOR = 1.48` (iron-oxide magnetite film `Fe3O4`), `iridescenceThicknessRange = [380, 520]` nm (modulated across worn edges to shift midnight steel-blue → muted violet → warm bronze under `2000K–2400K` grazing lantern light!).
- **Heat-tarnished antique ormolu / brass candle bobeches (`OBJ_01`, `OBJ_02`):**
  - `iridescence = 0.35`, `iridescenceIOR = 1.65`, `iridescenceThicknessRange = [260, 440]` nm (subtle heat-straw/plum tint near wicks).
- Always respect **`metalness`** masking: oxidized matte soot pockets (`metalness = 0.0`) suppress iridescence naturally via Fresnel blending.

#### D. Per-Texel ORM Metalness (`B` channel)
Every metallic asset packs **ORM (`R = AO`, `G = Roughness`, `B = Metalness`)** into **1 linear UASTC KTX2 texture**:
- **Tarnished & Polished Ormolu Brass:** Raised edges / finger-rubbed handles encode `B = 1.0, G = 0.14–0.22` (bright raw gold `F0 ≈ (0.98, 0.78, 0.34)`), recessed verdigris/soot crevices encode **`B = 0.0, G = 0.68–0.82`** (true matte dielectric patina!).
- **Forged Wrought Iron (`patinated_iron_grate`):** Flat scale `B = 0.0–0.25, G = 0.65–0.80`; peened high ridges & beveled bar corners `B = 0.90–1.0, G = 0.32–0.44`.
- **Single-Mesh Mixed Materials:** A walnut door with riveted iron hinges & brass keyhole escutcheon now renders in **1 draw call** with zero `uMetallic` uniform limitation!

---

### 2.3 Light-Reactive Dielectrics (Period-Accurate Palazzo Surfaces)

| Material Class | Three.js `MeshPhysicalMaterial` Extension | Exact Recommended Values | Lighting Payoff |
|---|---|---|---|
| **Varnished Dark Walnut / Mahogany** | Dual-lobe `clearcoat` | `clearcoat: 0.75–0.90`, `clearcoatRoughness: 0.12–0.20`, `roughness` (wood base): `0.34–0.58` | Crisp grazing firelight varnish streak floating over textured wood grain |
| **Glazed Porcelain Teacups (`OBJ_10`) & Oil Portrait (`OBJ_11`)** | Dual-lobe `clearcoat` | Porcelain `clearcoat: 1.0, clearcoatRoughness: 0.06`; Oil varnish `clearcoat: 0.65, clearcoatRoughness: 0.24` | Authentic museum oil-varnish sheen during raking `bullseye_lantern` clues |
| **Wet `zone_h` Conservatory Limestone** | Dual-lobe `clearcoat` | `clearcoat: 0.85–1.0`, `clearcoatRoughness: 0.06–0.14`, stone `roughness: 0.28–0.44` | Sharp `7000K` moonlight film over matte mossy mortar seams |
| **Heavy Velvet, Damask, Wool Sleeve, Persian Rug** | Built-in **`Charlie` Sheen** (`D_Charlie`) | `sheen: 0.75–1.0`, `sheenRoughness: 0.55–0.82`, `sheenColor` matched per textile (champagne ivory / crimson / charcoal wool) | Replaces ad-hoc `pow(1-NoV, 3.2)` hack; energy-conserving grazing microfiber glow |
| **Melted Beeswax & `wax_servant` Crust** | **Dual SSS** (Beer-Lambert wrap + backlit thickness) | `clearcoat: 0.30, clearcoatRoughness: 0.28`; injected wrap diffuse `max(0.0, (NoL + 0.55) / 1.55)` + backlit `pow(clamp(dot(V, -L), 0.0, 1.0), 3.0) * thicknessMask * vec3(1.0, 0.42, 0.08)` | Works for **both** upright candles (plus legacy own-flame top glow) **and** horizontal wax mounds on `wax_servant` lit by `bullseye_lantern` or muzzle flash! |
| **Raking-Light Micro-Glint Relief** | Preserved MikkTSpace `normalMap` + crisp low `roughness` bevels (`2–8 mm`) | `normalScale: (1.0, 1.0)`–`(1.4, 1.4)` (avoid `> 2.0` artifacts on curved geometry) | Chiseled moldings, stitch lines, and `portraitClue.js` relief catch glancing `2400K` light effortlessly |

---

### 2.4 WebGL2 Sampler Budget Proof (Strictly `< 16` Guaranteed Minimum)

Every active material variant stays strictly below WebGL2's minimum `MAX_TEXTURE_IMAGE_UNITS = 16`:

| Variant | Shared GI (4×3D) | Shadows (Cube+Atlas) | Room PMREM (`sampler2D`) | Base PBR (`map`, `normal`, packed `ORM`) | Extra Variant Samplers | **Total** | Free Units (vs 16) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Legacy `createManorSurfaceMaterial`** | 4 | 3 | 0 | 4 *(unpacked)* | 4 floor + 1 reveal | **16** | **0** *(unsafe!)* |
| **Standard Lit Asset** *(walls, props, `fp_hand_rig`, guns, enemies)* | 4 | 2 | 1 | 3 *(packed ORM)* | 0 *(aniso/irid/coat/sheen = 0 extra!)* | **10** | **6** |
| **Emissive Prop / Lantern** | 4 | 2 | 1 | 3 | 1 (`emissiveMap`) | **11** | **5** |
| **Clue Canvas (`hasReveal`)** | 4 | 2 | 1 | 3 | 1 (`uRevealMap`) | **11** | **5** |
| **Floor Variant (`isFloor`)** | 4 | 2 | 1 | 3 | 4 (`uFloorCausticAo`, `uRubbleAlb`, `uRubbleNrm`, `uRubbleOrm`) | **14** | **2** |
| **Ballistic Decal Overlay** *(separate pass!)* | 4 | 2 | 1 | 0 *(uses base params)* | 1 (`uImpactAtlas`) *(or 2 w/ optional `uImpactScorch`)* | **8–9** | **7–8** |

*Key Win:* Adding **PMREM specular reflections**, **per-texel ORM patina**, **anisotropy**, **iridescence**, **clearcoat**, **`Charlie` sheen**, **and** **ballistic POM decals** still uses **6 fewer samplers on standard meshes** than the legacy shader!

---

## 3. Real-Time Light-Reactive Bullet Dents & Ballistic Surface Damage

> **Design Rule:** Bullet holes are **not** opaque black stickers floating in front of walls. Every shot carves a **3D parallax-occluded crater** whose raw exposed interior (bright gold brass, silver steel, chalky plaster, pale splintered wood, glowing wax) reacts live to moving candlelight, the `2400K` bull's-eye lantern, and room PMREM reflections!

### 3.1 Ring-Buffered Decal Pool Architecture (`src/decals.js`)

- **Capacity:** Fixed ring buffer of **`96` persistent decals** (`64` on low tier). When index wraps (`cursor = (cursor + 1) % maxDecals`), oldest decal slot is recycled in-place — **zero runtime allocations, zero GC stutters**.
- **Placement:** Exact `three-mesh-bvh` hit (`point`, triangle `normal`, world `tangent` from UV or orthonormal fallback), offset **`+1.5 mm` along `normal`** (`0.0015 m`) + `polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2`, `depthWrite: false` (eliminates z-fighting on beveled walls & cabinets).
- **Flat vs. Curved Geometry Handling:**
  - **Flat architecture & large planes (`!hit.isCurved`):** Lightweight pooled oriented **instanced quad** (`2` tris/decal, **1 draw call per material class** — max `5` calls for all 96 decals!).
  - **Curved hero props, barrels, cylinders, & armored enemies (`hit.isCurved`):** Either clip via `three/examples/jsm/geometries/DecalGeometry.js` (bounded `0.06–0.09 m` cube projection, welded into a small `16`-slot dynamic curved buffer attached to the hit mesh/bone so decals **move with animated enemies or swinging doors!**) OR vertex-project quad corners inward along `-normal` onto a local BVH/sphere wrap.
- **Physical Decal Scale:** `.455` revolver `0.042–0.056 m` Ø (crater + scorch halo), `12g` coach gun buckshot cluster `6–8` tighter `0.022–0.030 m` Ø decals, ricochet graze streak elongated **`2.8–3.8×`** along tangent ray projection (`~0.14 × 0.035 m`).

---

### 3.2 Single Packed `512×512` Impact Atlas (1 Sampler Total!)

Generate procedurally at boot (zero download cost!) OR author as a UASTC KTX2 linear atlas (`~90 KB` compressed). Layout: **`4×4` grid (`128×128 px` per cell, `4 px` gutter margin to stop mip bleed)**.

| Row | `matClass` Key | 4 Variants (`col 0..3`) | Typical Palazzo Targets |
|---:|---|---|---|
| `0` | **`metal_dent`** *(covers `metal_brass`, `metal_steel`, `metal_iron`)* | Direct crater, off-center dimple, deep rivet shear, **ricochet graze furrow** | Chandelier arms, brass cabinet hardware, `bullseye_lantern`, iron grates, `wing_warden` iron mask/armor |
| `1` | **`stone_crater`** | Limestone chip, marble spall, mortar gouge, flaking fresco crater | `zone_a`/`zone_d`/`zone_g` walls, diamond floor tiles, hearth surround, `zone_h` wet limestone |
| `2` | **`wood_splinter`** | Cross-grain puncture, vertical split crack, deep entry trough, edge chip | Boiserie paneling, Study desk, doors, crates, gun cabinet |
| `3` | **`wax_gouge`** | Concave melted pit, asymmetric splash crater, smeared graze scoop, deep bore | Collapsed chandelier wax pools, `wax_servant` torso/shoulders |
| *(Special)* | **`glass_crack`** *(reuses procedural radial SDF or Row 3 col 3 alt)* | Spiderweb hairline fracture + central chip | Conservatory mullions, cabinet panes, porcelain glaze (separate Fresnel additive glint) |

**Exact RGBA Channel Packing (`uImpactAtlas`, linear, `ClampToEdgeWrapping` per cell):**
- **`R`, `G`:** Tangent-space OpenGL **`+Y` Normal** of the dent crater **plus raised outer displaced burr rim** (`mapN.xy = rg * 2.0 - 1.0`, `z = sqrt(max(0.0, 1.0 - dot(xy, xy)))`).
- **`B`:** Normalized **Crater Height** (`1.0` = flat untouched surface, `0.6–0.99` = raised displaced lip/burr, `0.0` = deepest pit floor) — drives 4-step POM!
- **`A`:** **Packed PBR Zone Ramp Mask** (decodes cleanly without a 2nd texture!):
  - `A < 0.05` → Transparent (outside decal)
  - `0.05 ≤ A < 0.38` → **Outer Halo Zone** (matte gunpowder scorch soot on metal / dust apron on stone / cracked clearcoat ring on wood)
  - `0.38 ≤ A < 0.65` → **Mid Transition / Raised Rim** (sheared edge highlight + subtle cooling glow)
  - `A ≥ 0.65` → **Fresh Inner Exposed Core** (stripped patina → raw gleaming gold brass / bright raw silver steel / chalky plaster / pale raw wood!)

*(Optional `uImpactScorch` 2nd sampler brings decal shader from `8 → 9` samplers if artists want explicit RGB wood-grain splinters or tinted fresco dust underneath.)*

---

### 3.3 Three-Stage Light-Reactive Decal Shader (`createBallisticDecalMaterial`)

#### Stage 1 — 4-Step Tangent-Space Parallax Occlusion Mapping (POM) + Grazing Self-Shadow
```glsl
vec2 pomImpactUV(vec2 cellUV, vec2 cellOrigin, vec2 cellSize, vec3 Vts, float depthScale, out float outHeight) {
  float zSafe = max(abs(Vts.z), 0.25); // clamp grazing stretch
  vec2 maxShift = -Vts.xy / zSafe * depthScale;
  const int STEPS = 4;
  float layerStep = 1.0 / float(STEPS);
  float curDepth = 0.0;
  vec2 curUV = cellUV;
  float h = texture(uImpactAtlas, cellOrigin + clamp(curUV, 0.02, 0.98) * cellSize).b;
  float prevDepth = 0.0;
  float prevH = h;

  for (int i = 0; i < STEPS; i++) {
    if (curDepth >= (1.0 - h)) break;
    prevDepth = curDepth;
    prevH = h;
    curDepth += layerStep;
    curUV += maxShift * layerStep;
    h = texture(uImpactAtlas, cellOrigin + clamp(curUV, 0.02, 0.98) * cellSize).b;
  }
  // 1 secant interpolation step eliminates stair-stepping (5 fetches total)
  float dAfter = max(0.0, curDepth - (1.0 - h));
  float dBefore = max(0.0, (1.0 - prevH) - prevDepth);
  float w = clamp(dAfter / max(dAfter + dBefore, 1e-4), 0.0, 1.0);
  outHeight = mix(h, prevH, w);
  return clamp(mix(curUV, curUV - maxShift * layerStep, w), 0.02, 0.98);
}
```
- **Raking-Light Micro-Shadowing inside Crater:** Sample 1 extra height tap `hLight` offset slightly toward tangent-space light vector `Lts` (for the active candle or `bullseye_lantern` cone!). Where `hLight > outHeight`, darken crater floor to `0.18–0.45` — grazing `2400K` lantern sweeps make tiny `.455` dents pop like deep punched metal!

#### Stage 2 — Reoriented Normal Mapping (RNM, Barré-Brisebois & Hill 2012)
```glsl
vec3 blendRNM(vec3 baseN, vec3 detailN) {
  vec3 t = baseN + vec3(0.0, 0.0, 1.0);
  vec3 u = detailN * vec3(-1.0, -1.0, 1.0);
  return normalize(t * dot(t, u) / max(t.z, 1e-5) - u);
}
```
Blends the impact crater cavity + raised outer burr directly onto the surface normal inside `TBN` space so **both** the pit wall and the curled raised lip catch opposite candlelight rims simultaneously.

#### Stage 3 — Per-Material PBR Override Table & Special Effects

| Target Material (`matClass`) | Fresh Inner Core (`A ≥ 0.65`) | Outer Halo / Transition (`0.05 ≤ A < 0.65`) | `0.9 s` Cooling / FX | Grazing Ricochet (`θ > 72°`, `abs(dot(rayDir, N)) < 0.309`) |
|---|---|---|---|---|
| **Reflective Brass / Ormolu** (`metal_brass`) | **Patina stripped:** `metalness → 1.0`, `roughness → 0.10–0.15`, bright raw gold `albedo (0.98, 0.78, 0.34)` catching sharp PMREM + candle glint | Gunpowder scorch soot: `metalness → 0.0`, `roughness → 0.88`, charcoal `(0.025, 0.022, 0.020)` | **`0.9 s` `2000K` hot rim** (`exp(-age * 3.8)` HDR amber emissive along raised lip!) + 8–12 amber spark burst | Stretch quad `2.8–3.8×` along tangent ray, shallow `0.45×` depth, bright scraped gold furrow, suppress circular soot, ricochet spark cone + high-pitch `bullet-impact-metal` clang |
| **Blued Gun Steel / Warden Armor** (`metal_steel`, `metal_iron`) | Raw bright pewter-silver steel exposed: `metalness → 1.0`, `roughness → 0.12–0.18`, `albedo (0.68, 0.70, 0.74)`, thin-film oxide stripped (`iridescence → 0.0`) | Matte carbon scorch halo (`metalness → 0.0`, `roughness → 0.88`) + bruised rim | `0.9 s` `2000K` hot-metal rim + white-orange spark shower | Long bright scraped silver-steel graze streak; metallic deflect clang (triggers zero stagger on `wing_warden` iron mask unless staggered!) |
| **Baroque Fresco / Limestone** (`stone`) | Deep POM chip (`depthScale = 0.045`), chalky dusty core `albedo × 1.18` desaturated pale lime `(0.58, 0.54, 0.48)`, `roughness → 0.94`, `metalness = 0.0` | Crumbled mortar ring + subtle soot smudge `roughness → 0.96` | Zero hot glow; billowing pale lime dust puff (`0.6 s` curl fade) + falling plaster grit | Shallow chipped white scrape line + muted stone debris |
| **Varnished Walnut / Mahogany** (`wood`) | Splintered raw pale sapwood interior `albedo (0.36, 0.24, 0.14)`, **`clearcoat → 0.0` (lacquer shattered!)**, `roughness → 0.85` | Fractured milky-white varnish craze ring (`clearcoatRoughness → 0.55`) | Zero hot glow; fine wood splinter burst | Torn longitudinal grain groove + splinter chips |
| **Melted Beeswax / `wax_servant`** (`wax`) | Concave gouged wax pit (`depthScale = 0.055`), **`roughness → 0.24`** (smooth smeared wax), **boosted warm SSS backlight glow** (`1.6×`) | Soft matte waxy ridge (`roughness → 0.58`), pale honey flake halo | Brief warm wax puff + `0.4 s` faint melted sheen | Long waxy scoop furrow exposing pale honeycomb core |
| **Heavy Velvet / Glass** *(special handling)* | Velvet: frayed dark tear (`sheen → 0.0` inside cut, darkened core). Glass: radial **spiderweb normal fracture** with crisp **Fresnel crack glints (`F0 = 0.045 → 1.0` at grazing!)** | Velvet soot ring; Glass faint frosted ring | Glass shard micro-burst + crisp chime; velvet tiny lint puff | Glass skips/cracks without circular hole; velvet rips elongated |

**Cooling `2000K` Rim Equation (`age = now - spawnTime`):**
```glsl
float heat = (matIsMetal > 0.5 && age < 0.9) ? exp(-age * 3.8) : 0.0;
float lipMask = smoothstep(0.55, 0.88, outHeight) * (1.0 - smoothstep(0.88, 0.99, outHeight));
vec3 hotGlow = vec3(1.0, 0.36, 0.07) * heat * lipMask * (ricochet > 0.5 ? 6.5 : 10.5);
```
Because `hotGlow` outputs linear HDR radiance `> 6.0` directly into `opaqueHDR`, our existing **Pass 4–6 Dual-Kawase bloom + AgX composite** turns every fresh `.455` metal impact into a fleeting white-amber incandescent spark!

---

## 4. Integration Contract for Claude Code (Feeds Prompt 9)

| Module | Status | Required Exports / Hooks |
|---|---|---|
| [`engine/src/shaders.js`](../engine/src/shaders.js) | Existing *(extend)* | Upgrade `patchManorPhysicalMaterial(mat, sharedUniforms, opts)` with `{ roomPmrem, boxMin, boxMax, anisotropy, anisotropyRotation, iridescence, iridescenceIOR, iridescenceThicknessRange, clearcoat, clearcoatRoughness, sheen, sheenRoughness, sheenColor, ormMap, sssWrap }` (reuse r170 built-ins + inject `boxParallaxCorrect` + `evalMultiScatterSpec`). Export `blendRNM`, `pomImpactUV`, and `createBallisticDecalMaterial(sharedUniforms, impactAtlas)`. Deprecate `createOrmoluMetalMaterial` & `createMeltedBeeswaxMaterial` once callers migrate. |
| `engine/src/pmremBaker.js` | **New** *(planned)* | `createRoomPMREMBaker(renderer)` → `bakeRoom(roomId, scene, roomSpec, { size, hideList })`, `loadRoomKtx2(roomId)`, `bindActiveRoom(roomId, mat)`, `invalidateRoom(roomId)` (hooked to `EVT_HEARTH_FLARE`, `EVT_MOONLIGHT_THRESHOLD`, `EVT_MIDNIGHT_UNBIND`), `dispose()`. |
| `engine/src/decals.js` | **New** *(planned)* | `createDecalPool({ maxDecals = 96, lowTierMax = 64, sharedUniforms, atlasMode = 'procedural' })` → `spawnBulletDecal({ point, normal, tangent, rayDir, mesh, matClass, roomId, isCurved, now })`, `update(dt, now)` (cools `0.9 s` metal rim + updates sparks/dust), `clearRoom(roomId)`, `clearAll()`, `getStats()`. Uses instanced quad pool for flat hits + capped `16`-slot `DecalGeometry` bone-parented buffer for curved props/enemies. |
| `engine/src/physics.js` | Planned *(Prompt 3)* | `raycastShot(origin, dir, maxDist)` returns `{ point, normal, tangent, faceIndex, mesh, matClass, roomId, dist, isCurved, hitZone }`. Resolve `matClass` via `mesh.userData.matClass` → `material.name` prefix fallback → `'stone'`. |
| `engine/src/weapons.js` | Planned *(Prompt 3)* | On hit from `raycastShot`: compute `cosInc = Math.abs(rayDir.dot(normal))`, `isRicochet = isMetal && cosInc < 0.309`, call `decalPool.spawnBulletDecal(...)`, fire `bullet-impact-{stone,wood,flesh,metal}` (pitch `+0.25` on ricochet!), emit pooled spark/dust/splinter burst (`max 128` shared particles, zero physics lib). |
| `engine/src/main.js` | Existing *(wire)* | Create `pmremBaker` + `decalPool` after renderer init; expose `window.__MANOR__.decalStats()`, `clearDecals()`, and `rebakePMREM(roomId)` for automated verification. |

### Performance & Quality Acceptance Gates
- **PMREM memory:** `≤ 2.0 MB` VRAM total across resident active + 1-hop room probes (`128–256 px` `RGBA16F` CubeUV).
- **Decal draw overhead:** `≤ 5` instanced draw calls for all `96` flat decals + `≤ 16` curved/bone-parented `DecalGeometry` meshes (`< 0.35 ms` GPU @ 1080p!).
- **Sampler cap:** Every `patchManorPhysicalMaterial` variant `≤ 14 / 16` samplers; `createBallisticDecalMaterial` `≤ 9 / 16` samplers.
- **No z-fighting / zero GC:** Verify `+1.5 mm` normal bias + `polygonOffset` with `bullseye_lantern` raking at `10°` grazing angle; verify `spawnBulletDecal()` performs zero `new THREE.ShaderMaterial()` or `new THREE.Texture()` allocations per shot.
- **No runtime regression:** `window.__MANOR__` error arrays stay empty, desktop frame time stays within `≤ 16.6 ms` (`60 FPS`), and `dist/` stays `< 35 MB`.
