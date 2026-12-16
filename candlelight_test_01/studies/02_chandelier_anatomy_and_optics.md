# Chandelier Construction, Optical Physics & Light-Reflection Study

> *"The light and details on chandeliers should be studied before executed: how a chandelier is built, how it shines, how it looks like and reflects lights on the walls, floors etc..."*

Reference Visual Sheet: [`sheets/01_chandelier_anatomy_and_lighting.jpg`](../sheets/01_chandelier_anatomy_and_lighting.jpg)

---

## 1. Structural Anatomy (Procedural 3D Synthesis Specification)

We study **two distinct chandelier archetypes** present in the references so our procedural Three.js/C++ mesh generator reproduces authentic craftsmanship at close inspection (no crude spheres or cones).

### Archetype A — Baroque Cascading Crystal Chandelier (Zone A Hero)
In `ref_01_palazzo_chandelier_hall.jpg`, this monumental tiered crystal chandelier has partially collapsed onto the diamond stone floor while its top crown remains suspended by a taut wrought-iron chain from the vaulted ceiling, creating a dramatic diagonal waterfall of glowing light across the room.

1. **Suspension & Spine Assembly**
   - **Ceiling Medallion & Heavy Chain:** Interlocking forged iron torus links (`Ø 0.045 m`, dark oxidized metallic `roughness 0.52`), descending along a catenary curve from `(0.0, 5.85, -5.6)` to the tilted upper crown at `(-0.75, 2.85, -5.8)`.
   - **Multi-Tier Armature Spine:** Tapered baroque cage of vertical gilded wrought-iron ribs (`8–12` primary ribs per tier) bound by horizontal hammered brass corona rings (`Tier 1 Ø 0.55 m`, `Tier 2 Ø 1.15 m`, `Tier 3 Ø 1.85 m`, `Tier 4 Ø 2.55 m`), tilted `~38°` and deformed organically where the lower tiers settle onto the stone floor.
2. **Candle Branches & Bobeches**
   - **S-Scroll Arms:** Swept cubic Bézier tube extrusions (`radius 0.008–0.014 m`) branching radially in 2–3 staggered rings per tier (`~96` total candle sockets).
   - **Bobeches (Wax Catch Saucers):** Turned fluted brass/crystal cups (`Ø 0.075 m`) with scalloped rims where crystal prism drops hang beneath.
   - **Candle Sleeves & Flames:** Slim cream beeswax tubes (`Ø 0.020 m × 0.085 m`) topped by teardrop luminous flames (`height 0.032 m`) with a translucent inner blue-white core (`3400K` at wick base) transitioning to saturated golden-amber (`2150K`) tip.
3. **Crystal Dressing (Where the Magic Happens)**
   - **Octagonal Crystal Bead Swags:** Catenary garlands of instanced faceted octagonal beads (`12–18` beads per swag) draped from upper crown to outer arms and pooling onto the stone floor.
   - **Faceted Pendeloques & Almond Prisms:** Instanced multi-faceted briolette / teardrop crystal drops (`IOR = 1.62` lead crystal, `Abbe = 35` chromatic dispersion) suspended from every bobeche and lower corona ring (`~1,200+` instanced crystals rendered in a single GPU draw call via `InstancedBufferGeometry`!).

### Archetype B — Victorian 6-Arm Antique Brass Chandelier (Zone B Study)
In `ref_02_manor_library_study.png`, an intimate symmetrical cast-brass chandelier hangs over the writing desk:
- **Turned Central Baluster:** Lathe-revolved profile (finial knob → bulbous bottom urn → tapered waist → decorative ring collar → upper loop), `height 0.72 m`.
- **6 Radial S-Curve Cast Brass Arms (`60°` spacing):** Swept Bézier profiles with cast acanthus volutes at the hub and turned saucer bobeches (`Ø 0.11 m`) at the tips.
- **6 Decorative Linked Chains:** Catenary brass chains connecting the upper collar ring down to mid-arm eyelets.
- **6 Candle Sleeves & Warm Flame Bulbs:** Positioned at radius `0.42 m`, height `Y = 2.88 m`.

---

## 2. How a Chandelier Shines (Photometric & Optical Behavior)

A real candlelight chandelier does **not** behave like a single point light! Treating it as one point light produces flat, plastic CGI. Instead, its appearance emerges from **five coupled physical phenomena**:

### 2.1 Spectral Blackbody Emission & Dynamic Flicker
- **Color Temperature:** Pure wax candle / warm antique filament sits at **`2050K – 2350K`** (linear RGB approx `(1.00, 0.52, 0.16)`), with the hottest core spiking toward `(1.00, 0.84, 0.58)` at HDR radiance **`18.0 – 45.0`**.
- **Convection Flicker:** Each flame has an independent phase-offset low-frequency + turbulent flicker:
  $$\Phi_i(t) = \Phi_0 \left(1 + 0.045 \sin(5.2 t + \phi_i) + 0.028 \sin(13.7 t + 2.3 \phi_i) + 0.015\,\text{noise}(t, i)\right)$$
  The **aggregate room bounce (GI)** fluctuates much more gently (central limit theorem across 96 flames → `< 1.5%` variance), whereas **close crystal glints & near-wall highlights** shimmer noticeably!

### 2.2 Crystal Refraction, Internal Reflection & Micro-Glints (GLSL Custom Crystal Shader)
Because lead crystal has **`IOR = 1.62`** (`F0 = ((1.62 - 1)/(1.62 + 1))^2 ≈ 0.056`), its critical angle for total internal reflection is only **`38.1°`**:
- Light from adjacent flames enters a crystal facet, bounces internally 2–3 times, and exits as razor-sharp **view-dependent glints** exceeding `HDR > 15.0` — even on facets facing *away* from the flame!
- **Chromatic Dispersion:** Using slightly offset reflection/refraction vectors for `R` (`IOR 1.61`), `G` (`IOR 1.62`), and `B` (`IOR 1.64`) produces subtle warm prismatic rainbow fringes along crystal edges when viewed up close.
- **HDR Star-Glare & Bloom:** High-intensity crystal glints and flame cores pass into our custom HDR **Dual-Kawase Bloom + 6-Point Diffraction Star** post-process so the chandelier visually *radiates* like a camera lens capturing real fire in a dark room.

### 2.3 Floor Specular Reflections — Why `IMG_2034.JPG` Looks So Photorealistic
Look closely at the foreground diamond stone floor in `ref_01_palazzo_chandelier_hall.jpg`:
- You do **not** see a single blurry orange blob. You see **dozens of distinct elongated vertical specular streaks** mirroring the exact vertical silhouette of the chandelier's individual bulbs!
- **Physical Reason:** GGX microfacet specular reflection on a slightly rough planar surface (`roughness = 0.16 – 0.32` on polished tile centers) stretches point-like lights vertically along the view reflection axis (the grazing-angle Fresnel boost `F(θ)` approaches `1.0` at low viewing angles!).
- **Spatial Roughness Breakup:** Where dust and mortar seams sit (`roughness = 0.65 – 0.82`), those specular streaks abruptly break apart into matte darkness, instantly selling photographic age and scale!
- **Engine Implementation:** In GLSL, we evaluate **clustered specular candle lobes** (top 24–32 representative emitters from the chandelier cluster + a smooth area-light fallback for the full 96-flame envelope) directly against our tangent-space normal + calibrated roughness map, so moving the camera slides real shimmering candle streaks across every individual beveled diamond tile!

### 2.4 Wall & Vault Illumination — Multi-Bounce Diffuse Global Illumination (C++ GI Solver)
- **Direct Light Falloff:** Direct light from the low-lying fallen chandelier illuminates the lower walls brightly and grazes up the fluted pilasters and frescoed relief, throwing dramatic upward shadows behind the chandelier's own iron armature.
- **Warm Multi-Bounce Color Bleeding (Why C++ GI Is Essential):**
  - Bounce 1: Floor tiles (`warm limestone & basalt`) + lower fresco walls (`aged ochre`) reflect intense warm light **upward** onto the vaulted fresco ceiling (`Y = 4.6 – 5.85 m`) and into recessed arch niches that have zero direct line-of-sight to lower flames.
  - Bounce 2–4: Light reverberates softly through the open East doorway into the darker reaches of the hall and across the dark walnut paneling, lifting shadow floors from dead digital black (`0,0,0`) to velvety warm burnt-umber (`0.015, 0.008, 0.003`) — preserving rich chiaroscuro contrast with zero artificial ambient fill!

### 2.5 Volumetric Dusty Air Halo (Custom Raymarched Scattering)
- A closed historic manor holds fine suspended dust and wax smoke.
- Around the chandelier core, fireplace hearth, and brass banker lamp cone, we raymarch **Henyey-Greenstein phase-function volumetric scattering** (`g = 0.62` forward scattering, low density `σ_s = 0.018 m⁻¹`) modulated by 3D curl-noise dust density + subtle rising convection embers/motes.
- This wraps the chandelier in a tangible golden atmospheric aura without washing out the deep nocturnal shadows in the room's corners.
