# Banana Pro 3 Prompt Pack & Blender 4.x Modeling Checklists

> **Continues:** `sheets/01_chandelier_anatomy_and_lighting.jpg` through `05_study_parlor_props_reference.jpg`.  
> **Aligned Specs:** [`01_world_story_and_puzzles.md`](../bible/01_world_story_and_puzzles.md) · [`02_gameplay_ai_and_feel.md`](../bible/02_gameplay_ai_and_feel.md) · [`03_tech_and_asset_pipeline.md`](../bible/03_tech_and_asset_pipeline.md) · [`material_manifest.json`](../textures/material_manifest.json)  
> **Core Rule:** Strict 18th/19th-century European palazzo palette (zero modern plastics, chrome, LEDs, or painted steel), **`1.0 unit = 1.0 m` right-handed Y-up**, real **`2–8 mm` physical bevels** with Weighted Normals, and flat `#808080` studio lighting on all modeling turnarounds & tileable swatches (so lighting comes 100% from our C++20 GI + `1820K–2400K` firelight / `7000K` moonlight renderer).

---

## Quick Generation & Archive Checklist

| Deliverable | Save Path (Excluded from `dist/`) | Aspect / Res | Downstream Export Target (`SHIPPED`) |
|---|---|---|---|
| Sheet `06` | `candlelight_test_01/sheets/06_bullseye_lantern_turnaround.jpg` | `16:9` (`≥ 2048 px` W) | `assets/models/viewmodel/bullseye_lantern.glb` *(+ `pickups/` copy if placed)* |
| Sheet `07` | `candlelight_test_01/sheets/07_gloved_hands_revolver_turnaround.jpg` | `16:9` (`≥ 2048 px` W) | `assets/models/viewmodel/fp_hand_rig.glb` + `revolver_webley.glb` |
| Sheet `08` | `candlelight_test_01/sheets/08_wax_servant_enemy_turnaround.jpg` | `16:9` (`≥ 2048 px` W) | `assets/models/enemies/wax_servant.glb` |
| Sheet `09` | `candlelight_test_01/sheets/09_wing2_rooms_moodboard.jpg` | `16:9` (`≥ 2048 px` W) | `assets/models/architecture/zone_{d,e,f}.glb` + `zone_{d,e,f}_col.glb` + `proxies/zone_{d,e,f}_gi.obj` |
| 5× PBR Albedos | `candlelight_test_01/assets/textures/tileable/<name>.jpg` *(or `textures/albedo/` while running legacy script)* | `1:1` (`1024–2048 px`) | `derive_pbr_maps.py` → `assets/textures/ktx2/<name>_{albedo,normal,orm}.ktx2` |

> **Workflow Tip:** Generate turnarounds at the highest available resolution. Reject any output with perspective foreshortening, cast floor shadows, colored rim lights, text labels, or hands/scenery cluttering silhouettes.

---

## 1. Hero Turnaround & Moodboard Sheets (`06`–`09`)

### 1.1 `06_bullseye_lantern_turnaround.jpg` — 19th-Century Brass Bull's-Eye Dark Lantern

**Canonical Spec Anchor:** Restyle/alias of legacy `flashlight` (`ITEM.torch`). Drum body **`~0.108 m Ø × 0.175 m H`**, plano-convex magnifying lens **`~0.068 m Ø`** (`IOR 1.54`), hinged curved iron dark-shutter rotated by rear thumb-tab, **`2400 K`** collimated whale-oil beam (**`~25.7°` inner / `~55.5°` outer**, `smoothstep(0.885, 0.975)` preserving [`portraitClue.js`](../engine/src/portraitClue.js) raking reveal). Stealth visibility: `0.60` open / `0.08` shutter closed.

**Banana Pro 3 Prompt (Copy-Paste Ready):**
```text
Technical 3D modeling orthographic turnaround reference sheet of an authentic 1880s European brass bull's-eye dark lantern (police / gentleman's night lantern). Four strictly orthographic views aligned cleanly on one horizontal grid with generous margins: Front (showing thick circular plano-convex magnifying glass lens inside stepped brass bezel), Right Side (showing cylindrical riveted drum body, curved sliding blackened-iron dark shutter hood, rear thumb-tab lever, and hinged rear wire bail grip), Back (showing hinged circular oil reservoir door, riveted hinge pin, brass latch, and twin curved finger-loop carrying strap), and Top-Down (showing domed heat-vented brass chimney cap with stamped crescent vents and brass wick adjuster wheel). Flat uniform overcast studio lighting, zero cast shadows, zero dramatic rim glow, zero lit flame halo, zero perspective distortion. Solid neutral mid-gray #808080 background. Materials: tarnished patinated antique brass with dark olive-umber crevice oxidation, soot-darkened wrought iron shutter and rivets, cracked dark oxblood leather sleeve wrap on the rear wire handle, subtle aged clear convex glass lens. Crisp 2–4 mm mechanical bevels, folded seams, rivets, knurled brass wick knob, and hinges clearly legible. No text labels, no callout lines, no hands, no scenery, no film grain.
```

**Avoid / Regenerate If:** Body elongates into a modern tubular flashlight, shows electric bulb/reflector dish/rubber switch, uses silver chrome or matte black powder-coat, or illuminates a glowing beam cone.

**Blender 4.x Modeling, UV, Bake & Export Checklist (`bullseye_lantern.glb`):**
- [ ] **Scale & Origin:** `1.0 m` metric scale; drum `0.108 m Ø × 0.175 m H`, lens `0.068 m Ø`; origin placed at **rear handle grip center** so `socket_prop` attaches flush into `fp_hand_rig`.
- [ ] **Real Curves & Bevels:** Lathe-revolve drum, stepped lens bezel, and domed chimney (`32–40` radial segments). Boolean-cut crescent chimney vents (real thickness `1.5 mm`, never flat alpha cards). Add **Bevel modifier (`width = 2 mm`, `segments = 2`, Angle `32°`)** + **Weighted Normal modifier (`Keep Sharp`, `Face Influence = ON`)** on latch plates, thumb-tab, and hinge knuckles.
- [ ] **Rig / Moving Sub-Parts (matching `02` §2.1):**
  - Separate hinged iron shutter hood mesh named/weighted to **`prop_part_a`** (pivots cleanly around drum vertical center axis so `X`/`MMB` slides shutter `0° → 95°` without clipping the stepped bezel).
  - Knurled brass wick knob named/weighted to **`prop_part_b`**.
  - Empty/locator **`socket_fx`** centered `0.015 m` ahead of the convex lens outer face, local `-Z` pointing forward down the beam axis (feeds `uHandPos` / `uHandDir`).
  - Internal wick + glass oil reservoir rim subtle emissive socket for chimney-vent warm leak.
- [ ] **UV & Bake:** Non-overlapping `UV0` (`6 px` island margin). If sculpting dents/rivets in `_HI`, bake Cycles `16-bit PNG` OpenGL **`+Y` tangent-space Normal (MikkTSpace)**, local AO (`0.15 m` dist, `64 spp`), and Curvature → composite over `patinated_antique_brass` & `patinated_iron_grate` → pack **ORM (`R=AO, G=Rough, B=Metal`)**.
- [ ] **Glass Lens Slot:** Assign separate material slot (`lens_glass`, `MeshPhysicalMaterial` translucent amber-clear `IOR 1.54`, roughness `0.08`, subtle inner wick glow) so Three.js keeps brass/iron opaque and renders glass cleanly.
- [ ] **Budgets:** **`5,500 – 9,500` tris** (within `8–18K` held-item LOD0 budget; lens close to lens in ADS!), **`1024²`–`2048²`** KTX2, **`≤ 3` material slots** (`brass`, `iron_shutter`, `lens_glass`), **`0.8 – 1.4 MB`** compressed `.glb`.
- [ ] **Export Target:** `candlelight_test_01/assets/models/viewmodel/bullseye_lantern.glb` *(+ separate pickup version with static shutter in `assets/models/pickups/bullseye_lantern_pickup.glb` if placed on Study desk)*. Include **MikkTSpace Tangents (`ON`)**.

---

### 1.2 `07_gloved_hands_revolver_turnaround.jpg` — First-Person Gloved Hand Rig & 1887 `.455` Top-Break Revolver

**Canonical Spec Anchor:** Master **25-bone** right-hand rig (`fp_hand_rig.glb`, mirrored left-hand instance exported cleanly in Blender — **never** negative runtime scale!), dark oxblood/charcoal kidskin riding glove + stiff pleated ivory linen cuff + heavy charcoal worsted wool frock-coat sleeve. Paired weapon: **`revolver_webley.glb`** (1887 `.455` top-break double-action, 6-chamber fluted cylinder, checkered walnut grip, blued steel frame, tarnished brass trigger guard/front sight blade, hinged barrel latch). Found in `zone_d` locked cabinet (`[-6.95, 1.05, -6.40]`).

**Banana Pro 3 Prompt (Copy-Paste Ready):**
```text
Hyper-realistic 3D modeling orthographic reference sheet split cleanly into two organized horizontal rows on a solid neutral mid-gray #808080 background. TOP ROW — 19th-century gentleman's right forearm and hand in relaxed anatomical neutral pose (Side Outer view, Palm-Down Top view, and Wrist/Cuff Close-Up): fitted dark oxblood-espresso kidskin leather riding glove with fine hand-stitched raised knuckle ridges, gusseted finger seams, tiny tarnished brass snap stud on a short split wrist gauntlet; emerging from a stiff creased off-white ivory pleated linen dress-shirt cuff and heavy charcoal worsted wool frock-coat sleeve with two horn cuff buttons and subtle cloth weave. BOTTOM ROW — antique 1887 European .455 top-break double-action revolver (Left Side profile closed, Right Side profile closed, Side profile hinged half-open showing 6-chamber fluted cylinder and star extractor, and Top Spine view showing stepped U-notch rear stirrup latch and brass blade front sight): worn dark blued gun-steel frame with polished silver-gray holstered edge wear, diamond-checkered aged dark walnut bird's-head grip with steel lanyard ring, checkered spur hammer, curved blued trigger, tarnished antique brass trigger guard. Flat uniform diffuse studio lighting, zero cast shadows, zero rim highlights, zero muzzle flash, zero perspective distortion. Crisp mechanical bevels, machining marks, screws, serial flats, and leather stitching legible at Resident Evil 4 Remake / Village material fidelity. No text labels, no hands gripping the gun in the weapon row, no scenery.
```

**Avoid / Regenerate If:** Modern tactical fingerless gloves, Velcro straps, matte synthetic sleeve fabric, modern semi-auto pistol/Picatinny rail, swing-out crane instead of top-break hinge, shiny mirror chrome, or dramatic lighting shadows.

**Blender 4.x Modeling, Rigging, UV, Bake & Export Checklist (`fp_hand_rig.glb` + `revolver_webley.glb`):**
- [ ] **Hand Scale & Silhouette:** True adult male right forearm (`~0.38 m` sleeve entry to middle fingertip, wrist width `0.064 m`). Model continuous **stitched leather knuckle seams**, cuff split flare, pleated linen cuff (`2–3 mm` physical cloth thickness with beveled edge), and wool sleeve hem (`10–14K` tris total; low-spec fallback optional at `4.5–6K`).
- [ ] **Exact 25-Bone Hierarchy (`fp_hand_rig`, per `02` §2.1):**
  `rig_root` → `sleeve_upper` → `forearm_twist` (50% roll auto-twist) → `cuff_linen` → `hand_wrist` → 5 fingers × 3 (`thumb_01..03`, `index_01..03`, `middle_01..03`, `ring_01..03`, `pinky_01..03`) + `socket_prop` → (`prop_part_a`, `prop_part_b`, `prop_hammer`, `socket_fx`).
- [ ] **Weights & Mirrored Left Hand:** Max **`4` bone influences/vertex**. Paint smooth knuckle fold weights in pose test (`90°` finger curls with zero pinching). Export **left-hand variant** as a true X-mirrored mesh with **flipped normals recalculated outside** (never scale `-1` at runtime!).
- [ ] **Revolver Dimensions & Real Bevels (`revolver_webley.glb`):** Overall length `~0.285 m` (`0.152 m` 6-inch octagonal-to-ribbed barrel, `0.044 m` cylinder Ø). Model true **recessed cylinder flutes**, hollow barrel muzzle bore (`8 mm` depth!), separate brass cartridge rims inside rear chambers (powers diegetic `R` ammo inspection!), checkered walnut grip panels, slotted screws, and lanyard ring. Add **Bevel modifier (`width = 1.5–2.5 mm`, `segments = 2`)** + **Weighted Normal (`Keep Sharp`)**.
- [ ] **Mechanical Rigging (`revolver_webley` parts bound to `fp_hand_rig` prop bones):**
  - Barrel + front half + top stirrup latch → **`prop_part_a`** (pivots forward around lower frame hinge for break-open reload).
  - 6-chamber cylinder → **`prop_part_b`** (rotates `60°` per double-action shot / spins cleanly on reload).
  - Checkered spur hammer → **`prop_hammer`**.
  - Muzzle locator **`socket_fx`** placed `0.01 m` past barrel crown, pointing `-Z` forward.
- [ ] **Required Animation Clips (`30 FPS`, NO root motion, NLA strips named verbatim):**
  - Shared: `fp_idle_empty`, `fp_walk_empty`, `fp_interact_reach`, `fp_shove_parry`, `fp_shove_connect`, `fp_guard_loop`
  - Revolver: `fp_revolver_draw`, `fp_revolver_idle`, `fp_revolver_walk`, `fp_revolver_ads_in`, `fp_revolver_ads_loop`, `fp_revolver_fire_hip`, `fp_revolver_fire_ads`, `fp_revolver_fire_dry`, `fp_revolver_reload_open` (`22f`), `fp_revolver_reload_shell` (`16f` × missing), `fp_revolver_reload_close` (`16f` — full 6-round reload `134f ≈ 4.47 s`), `fp_revolver_inspect`, `fp_revolver_holster`.
  - Bull's-eye Lantern (authored on same rig!): `fp_bullseye_draw`, `fp_bullseye_idle`, `fp_bullseye_walk`, `fp_bullseye_ads_in`, `fp_bullseye_ads_loop`, `fp_bullseye_shutter_close`, `fp_bullseye_shutter_open`, `fp_bullseye_holster`.
- [ ] **UV & Bake:** Unique non-overlapping `UV0` per mesh; cage bake (`2–3 mm` extrusion to avoid finger-to-finger bleed!) of Cycles `16-bit PNG` OpenGL `+Y` Normal (MikkTSpace), AO (`0.12 m` dist), Curvature → composite over `calfskin_riding_glove` (hands) and `blued_gun_steel` + `dark_walnut_boiserie` + `patinated_antique_brass` (revolver) → pack ORM.
- [ ] **Budgets:** Hands **`10,000 – 14,000` tris** (`2048²` KTX2, `2` slots: `glove_leather` + `sleeve_cuff`); Revolver **`9,000 – 15,000` tris** (combined on-screen **`19 – 29K`**, inside `18–32K` LOD0 budget; `2048²` KTX2, `2–3` slots); combined compressed `.glb` **`1.8 – 2.8 MB`**.
- [ ] **Export Targets:** `assets/models/viewmodel/fp_hand_rig.glb` and `assets/models/viewmodel/revolver_webley.glb` (`export_tangents=True`, `export_all_influences=False`).

---

### 1.3 `08_wax_servant_enemy_turnaround.jpg` — `wax_servant` Gothic-Horror Enemy

**Canonical Spec Anchor (`02` §3.1):** **The Wax-Bound Servant** — stooped **`1.72 m` tall** 18th-century palazzo footman in frayed soot-dark livery fused with dripping ivory beeswax mounds and **2–3 dim melted shoulder tapers** (subtle amber tell drifting around corners). `110 HP`, `80` stagger, patrol `0.78 m/s` / chase `1.65 m/s`, flinches `0.8 s` to ADS `bullseye_lantern` glare.

**Banana Pro 3 Prompt (Copy-Paste Ready):**
```text
Technical 3D character modeling orthographic turnaround sheet of a Gothic-fantasy survival-horror creature: "The Wax-Bound Servant", an eerie stooped 1.72-meter-tall 18th-century European palazzo footman fused with layers of cooled dripping beeswax. Four strictly orthographic full-body views aligned on one horizontal baseline in neutral A-pose with slight forward hunch: Front, Left Side, Back, and Three-Quarter Head/Shoulder Close-Up. Costume & anatomy: tattered dark charcoal-and-ochre damask wool livery tailcoat with tarnished brass buttons and frayed cuffs, sunken pale wax-masked face where heavy melted ivory tallow drips softly over sealed eyes and parted mouth (no cartoon gore, no exposed modern bone sci-fi), asymmetrical thick encrusted mounds of golden-ivory aged beeswax fused across collar, left shoulder, and forearms with 3 short stubby unlit/smoldering beeswax taper candles embedded organically into the shoulder wax, stained rough ivory linen cravat and breeches, cracked black buckled leather 18th-century shoes. Flat uniform neutral overcast lighting, zero cast shadows, zero bright flame glow, zero perspective distortion. Solid neutral mid-gray #808080 background. High-craft historical fabric folds, solidified wax drip rivulets, and Resident Evil Village / Bloodborne Gothic restraint. No text labels, no weapons, no floor rubble, no blood-red neon accents.
```

**Avoid / Regenerate If:** Generic rotting green zombie, sci-fi armor/glowing veins, modern suit/jeans, overly gory slasher viscera, giant exaggerated comic candles, or dynamic action pose that ruins rigging symmetry.

**Blender 4.x Modeling, Rigging, UV, Bake & Export Checklist (`wax_servant.glb`):**
- [ ] **Scale & Ground Datum:** Exactly **`1.72 m` tall** (with hunch standing pose; base soles flat on `Y = 0.00 m`, facing `-Z` matching glTF convention!).
- [ ] **Real Silhouette Forms:** Model **layered physical coat skirts, cuffs, collar lapels, and thick sculpted wax drip mounds** (`_HI` Sub-D/Sculpt → retopologized low-poly keeping shoulder wax silhouettes & 3 candle stubs clean!). Attach 3 tiny wick tips as empties (`flame_01..03`) so runtime mounts existing `createCandleFlameMaterial` HDR flickering flames (never bake bright flames onto textures!).
- [ ] **Skeleton & Hit-Zone Capsules (`18–32` bones, target `~26` bones):**
  - `root` → `pelvis` → `spine_01` → `spine_02` → `neck` → `head` (head hit zone `2.6×` dmg)
  - `clavicle_{L,R}` → `upperarm_{L,R}` → `forearm_{L,R}` → `hand_{L,R}` (wrist/swipe reach `1.5 m`)
  - `thigh_{L,R}` → `calf_{L,R}` → `foot_{L,R}` → `toe_{L,R}` (leg stagger target `2.4 s`)
  - `coat_tail_{L,R}` (secondary subtle cloth bone) + `wax_jaw` (optional subtle groan twitch).
- [ ] **Required Animation Clips (`30 FPS`, NO root motion — AI steering owns transform):**
  `wax_idle`, `wax_walk`, `wax_investigate`, `wax_chase`, `wax_attack_windup` (`0.62 s` clear parryable telegraph!), `wax_attack_strike` (`0.14 s` active swipe), `wax_stagger_head` (`1.9 s`), `wax_stagger_leg` (`2.4 s`), `wax_blind_recoil` (`0.8 s`), `wax_down_loop` (flat, non-blocking corpse), `wax_death`, `wax_open_door` *(add `wax_kneel_loop` only if shared tooling requires all 13 clip slots)*.
- [ ] **UV & Bake:** Unique non-overlapping `UV0` (`2048²` body +coat/wax; optional `1024²` head/hands/tapers). Bake Cycles `16-bit PNG` OpenGL `+Y` Normal (MikkTSpace), AO (`0.35 m` dist for deep lapel/wax drip crevices), Curvature → composite over `wax_crusted_linen` + `melted_beeswax_texture` + `vintage_damask_green` / charcoal cloth → pack **ORM**.
- [ ] **Collision Proxy:** Simple capsule **`wax_servant_COL`** (`radius 0.28 m`, `height 1.72 m`, disabled on `Downed` state so player never traps in doorways).
- [ ] **Budgets:** **`14,000 – 22,000` tris LOD0** (`12–24K` tier), **`5,500 – 8,500` tris LOD1** (`5–9K` tier via manual check / `gltf-transform simplify --ratio 0.40`), **`2048²` + `1024²`** KTX2, **`2–3` material slots** (`body_livery`, `head_wax`, `tapers_sss`), **`1.4 – 2.4 MB`** compressed `.glb`.
- [ ] **Export Target:** `candlelight_test_01/assets/models/enemies/wax_servant.glb` (+ optional `_lod1.glb`). Max `4` bone weights/vertex, MikkTSpace Tangents `ON`.

---

### 1.4 `09_wing2_rooms_moodboard.jpg` — Wing 2 Architecture & Lighting Moodboard (`zone_d`, `zone_e`, `zone_f`)

**Canonical Spec Anchor (`01` §2.3 & §4.2):**
- **`zone_d` — Portrait & Servants' Cloister:** `X[-7.24, -4.04]` (`3.20 m W`) × `Z[-11.40, -1.00]` (`10.40 m D`) × `Y[0, 3.60 m]` ribbed arch; worn diamond stone runner over dusty mortar; sparse `2000K–2200K` iron wall sconces; heavy shadows; framed ancestral portraits; locked dark walnut gun cabinet at `[-6.95, 1.05, -6.40]` housing `revolver_webley`.
- **`zone_e` — Steward's Hearth Room (SAFE ROOM):** `X[-12.04, -7.48]` (`4.56 m W`) × `Z[-5.60, -1.00]` (`4.60 m D`) × `Y[0, 3.10 m]`; wide aged oak planks + worn crimson hearth rug; comforting `1900K–2200K` cast-iron brazier + tallow desk lamp; open leather Save Ledger & iron-bound walnut Item Trunk. **Zero cold moonlight inside.**
- **`zone_f` — Mason's Atelier & Restoration Workshop:** `X[-13.44, -7.48]` (`5.96 m W`) × `Z[-11.40, -5.84]` (`5.56 m D`) × `Y[0, 4.10 m]`; dusty limestone slabs + plaster sawdust; heavy carpenter bench lit by `2100K` brass lantern + **1× narrow `7000K` cold moonlight slit** from high cracked clerestory window (rim contrast at `~15–30%` of adjacent firelight EV!), wooden easel holding Blueprint Slate, cracked plaster/limestone Hare Bust Mold on side table.

**Banana Pro 3 Prompt (Copy-Paste Ready):**
```text
Cohesive 3-panel architectural environment moodboard for an 18th/19th-century European palazzo survival-horror game in Resident Evil 4 Remake / RE Village photorealistic style. Three framed widescreen interior panels side-by-side separated by thin black dividers, strict period materials (lime plaster, worn diamond limestone/basalt, dark walnut boiserie, tarnished brass/iron, faded velvet/damask, beeswax): LEFT PANEL — Narrow vaulted Portrait & Servants' Cloister (3.2 m wide x 10.4 m deep x 3.6 m ribbed groin-vault ceiling): worn diamond stone floor runner, weathered ochre plaster pilasters with aged portraits in dull gilded frames, heavy oak paneled doors on left wall, one antique locked walnut cabinet halfway down, lit exclusively by sparse dying 2100K wall sconce candles casting deep velvety chiaroscuro shadows. CENTER PANEL — Intimate Steward's Hearth Safe Room (4.5 m x 4.6 m x 3.1 m low beamed ceiling): wide hand-waxed aged oak floorboards partially covered by a worn crimson Persian rug, dark walnut wainscoting, warm glowing 1950K cast-iron coal brazier beside a sturdy reading desk with tallow lamp, open leather ledger book, and iron-bound walnut storage trunk; comforting safe golden refuge, zero moonlight. RIGHT PANEL — Mason's Atelier & Restoration Workshop (6.0 m x 5.6 m x 4.1 m high ceiling): dusty gray-ivory stone slabs scattered with pale plaster dust and wood shavings, timber worktable holding chisels, calipers, and a 2100K oil bench lantern beside a tall arched easel with a dark chalk blueprint slate and a cracked gypsum hare bust mold; ONE razor-thin shaft of cold 7000K blue-white moonlight slicing diagonally downward from a high cracked clerestory slit, grazing pale plaster edges against warm amber firelight. Realistic architectural proportions, physical beveled moldings, cinematic AgX filmic color grading, no characters, no UI, no text captions.
```

**Avoid / Regenerate If:** Modern lightbulb fixtures, bare white drywall, glossy game-engine bloom/neon cyan moonlight, wide sunny exterior windows inside `zone_d`/`zone_e`, sci-fi workshops, or mismatched architectural centuries between panels.

**Blender 4.x Modular Architecture, Proxy & Export Checklist (`zone_{d,e,f}.glb`):**
- [ ] **Exact Metric Envelopes (matching `01` §2.3 & `scene_spec.json`, `0.24 m` solid walls!):**
  - `zone_d`: `X[-7.24, -4.04]`, `Z[-11.40, -1.00]`, `Y[0, 3.60]`
  - `zone_e`: `X[-12.04, -7.48]`, `Z[-5.60, -1.00]`, `Y[0, 3.10]`
  - `zone_f`: `X[-13.44, -7.48]`, `Z[-11.40, -5.84]`, `Y[0, 4.10]`
- [ ] **Exact Doorway Portals (`PORTAL_<id>` quads for culling + AI nav + audio LPF):**
  - `portal_ad` (`x_wall = -3.92`, `Z[-9.80,-8.60]`, `Y[0,2.58]`, `1.20×2.58 m`)
  - `portal_de` (`x_wall = -7.36`, `Z[-4.40,-3.30]`, `Y[0,2.30]`, `1.10×2.30 m`)
  - `portal_df` (`x_wall = -7.36`, `Z[-10.40,-9.20]`, `Y[0,2.50]`, `1.20×2.50 m`)
  - `portal_ef` (`z_wall = -5.72`, `X[-10.20,-9.10]`, `Y[0,2.35]`, `1.10×2.35 m`, bolted `zone_f` side)
  - `portal_dg` (`z_wall = -11.52`, `X[-6.20,-5.00]`, `Y[0,2.40]`, `1.20×2.40 m`)
  - `portal_fh` (`z_wall = -11.52`, `X[-11.00,-9.90]`, `Y[0,2.30]`, `1.10×2.30 m`, bolted `zone_h` side)
- [ ] **Real Moldings & Bevels (Zero Flat Boxes):** Model `3–5 cm` recessed walnut boiserie frames, stone dado rails (`0.90 m`), vaulted plaster ribs, timber beams, mullioned clerestory slit (`zone_f`), and real `4–8 mm` **Bevel modifier** (`1–2` segments, Angle `30°–35°`) + **Weighted Normal (`Keep Sharp`)**. Scale `UV0` strictly in meters matching `material_manifest.json` `tile_meters`.
- [ ] **Required Proxies & Markers:**
  - `COL_zone_{d,e,f}` → low-poly convex `<name>_COL` floors/walls/cabinet/bench blockers → `assets/models/architecture/zone_{d,e,f}_col.glb`.
  - `GI_zone_{d,e,f}` → watertight `<name>_GI` shell with Blender material names matching `material_manifest.json` keys → `assets/blender_src/proxies/zone_{d,e,f}_gi.obj` (`export_materials=True` for `usemtl` albedo lookup in `gi_baker.cpp`!).
  - `LIGHT_zone_{d,e,f}_*` empties with custom props (`kelvin`, `power`, `spot_angle`, `dynamic_channel`) — include `zone_f` `7000K` slit directional/spot marker!
  - `INTERACT_*` empties: gun cabinet (`[-6.95, 1.05, -6.40]`), Safe Room ledger + trunk, `zone_f` blueprint slate + hare bust mold.
- [ ] **Budgets:** `1,500 – 4,500` tris per modular `3–4 m` bay (`600–1,500` LOD1); shared `1024²`–`2048²` KTX2 tileables; **`1–2` material slots/bay**; merge static meshes by material per room so each room stays **`≤ 12–20` draw calls**!
- [ ] **GI Bake After Export:** Run `gi_baker --spec engine/data/scene_spec.json --room zone_d --format f16` (and `zone_e`, `zone_f`) → outputs `RGBA16F` L1-SH chunks (~`24–48 KiB`/channel).

---

## 2. Seamless Flat-Lit PBR Albedo Material Prompts (5 New Materials)

Save raw outputs at `1024×1024` (or `2048×2048` source resized to `1024×1024` by `derive_pbr_maps.py`) under `candlelight_test_01/assets/textures/tileable/<name>.jpg` (or mirror into `candlelight_test_01/textures/albedo/<name>.jpg` while using the legacy script path).

> **Dielectric Metalness Rule (`03` §3.1):** Strictly `metallic: 0.0` on leather, linen, and limestone; metalness `0.85–0.94` ONLY on bare/blued steel and patinated iron.

### 2.1 Master `material_manifest.json` / `derive_pbr_maps.py` Parameter Table

| Material Key | Palette Family (`01` §4.1) | `metallic` | `roughness_range` | `normal_strength` | `ao_strength` | `ior` | `invert_rough_from_height` | `tile_meters` | Primary Assets / Zones |
|---|---|---:|---:|---:|---:|---:|---|---|---|
| `calfskin_riding_glove` | #5 Damask / Velvet / Leather | `0.0` | `[0.28, 0.58]` | `2.6` | `0.68` | `1.49` | `True` | `[0.28, 0.28]` | `fp_hand_rig.glb` riding glove palm/fingers/gauntlet |
| `blued_gun_steel` | #4 Tarnished Ormolu / Iron / Steel | `0.94` | `[0.18, 0.46]` | `1.6` | `0.50` | `1.0` | `True` | `[0.22, 0.22]` | `revolver_webley.glb`, `coach_gun.glb`, `percussion_pistol.glb` |
| `wax_crusted_linen` | #5/#6 Fabric & Beeswax | `0.0` | `[0.42, 0.90]` | `3.2` | `0.78` | `1.44` | `True` | `[0.55, 0.55]` | `wax_servant.glb`, `zone_f` atelier rags, shroud drapes |
| `wet_conservatory_limestone` | #2 Stone Floor (damp variant) | `0.0` | `[0.06, 0.44]` | `2.5` | `0.62` | `1.54` | `True` | `[2.0, 2.0]` | `zone_h` Moonlit Conservatory & Cistern Loggia (`7000K` sheen!) |
| `patinated_iron_grate` | #4 Tarnished Ormolu / Iron | `0.85` | `[0.38, 0.78]` | `3.4` | `0.78` | `1.0` | `True` | `[0.65, 0.65]` | `bullseye_lantern.glb` shutter, `zone_h` floor drain/roof ribs, `zone_g` winch & grates, locked iron gates |

> **Special Derivation Note:** For `wet_conservatory_limestone`, consider a custom roughness clamp in `derive_pbr_maps.py` (like `mode="honed_stone_tiles"` for `diamond_stone_floor`) so flat stone faces read glossy wet (`0.06–0.22`) while recessed mossy mortar seams jump to matte (`0.55–0.78`), selling `7000K` moonlight streaks across the cistern!

---

### 2.2 Ready-to-Paste Banana Pro 3 Material Prompts

#### `calfskin_riding_glove`
```text
Seamless tileable top-down flat-lit PBR albedo texture swatch of antique 19th-century dark oxblood-espresso calfskin riding glove leather. Fine supple natural pebble grain, delicate micro-creases from hand flexing, subtle warm russet oil wear along tiny raised ridges, faint darker patina settling into pores, no large stitched panel seams cutting across the frame. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero specular glare, zero directional shadows, zero vignette. Seamlessly repeatable on all four edges (left matches right, top matches bottom). Physical scale represents 0.28 m x 0.28 m. Photogrammetry scan fidelity matching Resident Evil 4 Remake leather gear.
```

#### `blued_gun_steel`
```text
Seamless tileable top-down flat-lit PBR albedo texture swatch of authentic 1880s antique hot-blued firearm gun steel. Deep charcoal-midnight blue-slate metallic tone with faint directional micro-machining brush lines, ultra-subtle oil film mottling, tiny pinprick freckles of light brown surface aging and faint worn bright pewter-gray highlights along slight scratches — zero deep rust chunks, zero paint flakes. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero harsh specular hotspots, zero directional shadows, zero vignette. Seamlessly repeatable on all four edges. Physical scale represents 0.22 m x 0.22 m. Museum-grade archival metal photogrammetry texture.
```

#### `wax_crusted_linen`
```text
Seamless tileable top-down flat-lit PBR albedo texture swatch of frayed 18th-century unbleached charcoal-gray and aged oatmeal coarse woven linen cloth heavily encrusted with organic splashes, dribbles, and solidified translucent golden-ivory pools of aged beeswax. Distinct woven linen warp-and-weft fiber texture visible between thick raised matte wax crusts and darker soot/damp staining in creases. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero bright wax glow, zero cast shadows, zero vignette. Seamlessly repeatable on all four edges. Physical scale represents 0.55 m x 0.55 m. Resident Evil Village photogrammetry fabric fidelity.
```

#### `wet_conservatory_limestone`
```text
Seamless tileable top-down flat-lit PBR albedo texture swatch of damp weathered dark charcoal-slate basalt and pale cool-gray limestone paving flagstones from an abandoned 19th-century European glass conservatory floor. Subtle damp dark moisture darkening along stone faces and bevel edges, fine calcite hairline cracks, recessed narrow dark mortar joints carrying faint muted olive-brown damp moss and silt. NO bright green neon moss, NO puddle sky reflections, NO sun glare. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero directional shadows, zero vignette. Seamlessly repeatable on all four edges. Physical scale represents 2.0 m x 2.0 m. Neutral cool-stone undertone ideal for 7000K moonlight rendering.
```

#### `patinated_iron_grate`
```text
Seamless tileable top-down flat-lit PBR albedo texture swatch of antique forged wrought iron metalwork for Victorian grates, dark-lantern shutters, and palazzo gate bars. Hammered dark graphite-charcoal forged iron grain with subtle peened dimples, fine dark umber-sienna dry oxidation pockets, faint powdery soot accumulation, and slightly burnished warm gunmetal sheen along tiny high spots — zero bright orange modern rust. Orthographic 90-degree flat camera, 100% even overcast diffuse lighting, zero specular highlights, zero cast shadows, zero vignette. Seamlessly repeatable on all four edges. Physical scale represents 0.65 m x 0.65 m.
```
*Note on Grates:* Model drain/gate bars as **real beveled 3D geometry** (`4–8 mm` square/round iron bars mapped to `patinated_iron_grate`), NOT flat planes with painted holes! That catches grazing `1900K–2400K` and `7000K` edge speculars cleanly without alpha-sorting overhead.

---

### 2.3 Copy-Paste `MATERIAL_PROFILES` Entry Snippet (For `tools/derive_pbr_maps.py`)

```python
    "calfskin_riding_glove": {
        "normal_strength": 2.6,
        "roughness_range": (0.28, 0.58),
        "metallic": 0.0,
        "ior": 1.49,
        "ao_strength": 0.68,
        "invert_rough_from_height": True,
        "tile_meters": (0.28, 0.28),
        "notes": "Antique oxblood-espresso calfskin riding glove leather for fp_hand_rig.glb.",
    },
    "blued_gun_steel": {
        "normal_strength": 1.6,
        "roughness_range": (0.18, 0.46),
        "metallic": 0.94,
        "ior": 1.0,
        "ao_strength": 0.50,
        "invert_rough_from_height": True,
        "tile_meters": (0.22, 0.22),
        "notes": "1880s hot-blued firearm steel with micro-machining grain for revolver_webley.glb.",
    },
    "wax_crusted_linen": {
        "normal_strength": 3.2,
        "roughness_range": (0.42, 0.90),
        "metallic": 0.0,
        "ior": 1.44,
        "ao_strength": 0.78,
        "invert_rough_from_height": True,
        "tile_meters": (0.55, 0.55),
        "notes": "Coarse soot-stained linen encrusted with aged beeswax pools for wax_servant.glb.",
    },
    "wet_conservatory_limestone": {
        "normal_strength": 2.5,
        "roughness_range": (0.06, 0.44),
        "metallic": 0.0,
        "ior": 1.54,
        "ao_strength": 0.62,
        "invert_rough_from_height": True,
        "tile_meters": (2.0, 2.0),
        "notes": "Damp dark basalt & limestone pavers with mossy seams for zone_h 7000K moonlight.",
    },
    "patinated_iron_grate": {
        "normal_strength": 3.4,
        "roughness_range": (0.38, 0.78),
        "metallic": 0.85,
        "ior": 1.0,
        "ao_strength": 0.78,
        "invert_rough_from_height": True,
        "tile_meters": (0.65, 0.65),
        "notes": "Forged hammered dark wrought iron for bullseye_lantern shutter, grates, and hinges.",
    },
```

---

## 3. Shared Export & Compression Command Reference (Copied from `03` §3.1)

Run sequentially after generating Banana Pro 3 outputs & authoring `.blend` files:

```bash
# 1. Derive PBR maps (mirror tileables into candlelight_test_01/textures/albedo/ until Prompt 8 lands)
python3 candlelight_test_01/tools/derive_pbr_maps.py \
  calfskin_riding_glove blued_gun_steel wax_crusted_linen wet_conservatory_limestone patinated_iron_grate

# 2. Export standalone tileable KTX2s (ETC1S albedo sRGB + UASTC linear OpenGL +Y normal)
toktx --t2 --bcmp --qlevel 208 --assign_oetf srgb \
  candlelight_test_01/assets/textures/ktx2/<name>_albedo.ktx2 <name>_albedo.png
toktx --t2 --uastc 3 --uastc_rdo_l 1.0 --zcmp 18 --normal_mode --assign_oetf linear \
  candlelight_test_01/assets/textures/ktx2/<name>_normal.ktx2 <name>_normal.png

# 3. Export raw .glb from Blender 4.x (Y-up, Apply Modifiers, Tangents = ON for MikkTSpace, max 4 bone influences)
#    then compress via @gltf-transform/cli (check regex syntax with `npx gltf-transform etc1s --help`):
npx gltf-transform dedup input_raw.glb s1.glb
npx gltf-transform prune s1.glb s2.glb
npx gltf-transform etc1s s2.glb s3.glb \
  --slots "(baseColorTexture|emissiveTexture)" --quality 208 --compression 3
npx gltf-transform uastc s3.glb s4.glb \
  --slots "(normalTexture|metallicRoughnessTexture|occlusionTexture)" \
  --level 3 --rdo --rdo-lambda 1.0 --zstd 18
npx gltf-transform meshopt s4.glb output_compressed.glb --level medium
rm -f s1.glb s2.glb s3.glb s4.glb

# 4. Inspect compressed .glb (verify TANGENT survived, normals=UASTC, albedos=ETC1S, size inside budget)
npx gltf-transform inspect output_compressed.glb
```

**Hard Compression Guardrails:**
- **Never** run `simplify` on `bullseye_lantern.glb`, `fp_hand_rig.glb`, or `revolver_webley.glb` — it collapses crisp `2–4 mm` bevels!
- **Never** bake directional shadows or orange candle glow into albedo/turnaround textures.
- **Never** exceed **`< 35 MB`** full palazzo `dist/` (**`< 12 MB`** Wing 1 initial boot), **`9–10`** non-floor samplers (`12` max floor), or **`4`** bone influences/vertex.
