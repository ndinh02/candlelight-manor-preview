# Candlelight Manor — Master Game Bible & Index

> **Title:** *Candlelight Manor — The Frozen Hour*  
> **Genre:** Hyper-realistic first-person web browser survival-horror (inspired by *Resident Evil 4 Remake* & *Resident Evil Village*)  
> **Setting:** **Palazzo Bellamore** (*Casa della Lepre*) — an abandoned 18th/19th-century European palazzo frozen at **11:47 PM**  
> **Target:** Desktop WebGL2, **60 FPS** (`≤ 16.6 ms`), **`< 35 MB`** full download (`< 12 MB` Wing 1 boot), **1–4** active AI enemies  
> **Status:** Complete design & engineering specification (`bible/01..05` + live WebGL2 lab verified against the preview codebase)

---

## Documentation Index

| Document | Scope | Key Contents |
|---|---|---|
| **[`01_world_story_and_puzzles.md`](./bible/01_world_story_and_puzzles.md)** | World, Story, Architecture & Puzzles | *The Frozen Hour* lore, Act I–III arc, opening wake-up beat, 9-room non-overlapping floorplan & 13 portals, acyclic Wing 1–3 puzzle graph, 7 world-reaction events, 6-material palette, Dual-Kelvin lighting rule, `flashlight` → **Bull's-eye lantern** restyle, diegetic/literary voice contract |
| **[`02_gameplay_ai_and_feel.md`](./bible/02_gameplay_ai_and_feel.md)** | Movement, Combat, AI & Spatial Audio | RE-style speed matrix & asymmetric inertia, 180° quick-turn, phase-locked 4-axis figure-8 head bob, spring-damped viewmodel lag, 25-bone gloved-hand rig & 19th-century arsenal, 3 Gothic-fantasy AI archetypes, 7-state FSM, light/shutter/sound sensory model, hit zones & safe-room barrier, HRTF `PannerNode` + dual `ConvolverNode` audio |
| **[`03_tech_and_asset_pipeline.md`](./bible/03_tech_and_asset_pipeline.md)** | Tech Stack, Shaders & Blender Pipeline | Lean npm stack (`vite`, `meshoptimizer`, `three-mesh-bvh`, `KTX2Loader`), hybrid `MeshPhysicalMaterial` + `onBeforeCompile` shader (`patchManorPhysicalMaterial`), L1-SH `RGBA16F` per-room GI chunks, portal culling, Room-Portal A* nav decision, Banana Pro 3 → Blender 4.x (`2–8 mm` bevels) → `gltf-transform` SOP, tier budgets & folder map |
| **[`04_claude_code_prompts.md`](./bible/04_claude_code_prompts.md)** | Implementation Playbook (9 Prompts) | Copy-paste-ready Claude Code desktop prompts (1 branch/PR each) taking the repo from current Wing 1 preview through full 9-room campaign, AI enemies, headless Blender/KTX2 validation scripts, and light-reactive metals / bullet dents |
| **[`05_reactive_materials_and_ballistics.md`](./bible/05_reactive_materials_and_ballistics.md)** | Reactive Metals, PMREM & Bullet Dents | `shaders.js` gap audit, parallax-corrected room-local `RGBA16F` PMREM probes, multi-scatter GGX, anisotropy, thin-film iridescence, per-texel ORM patina, clearcoat/`Charlie` sheen/universal beeswax SSS, `512×512` impact atlas, `96`/`64` ring-buffered decal pool, 4-step POM + RNM + ricochet + `0.9 s` `2000K` cooling rim |
| **[`06_character_hand_glb_pipeline.md`](./bible/06_character_hand_glb_pipeline.md)** | Sculpted Hand & Mob GLB Pipeline | Banana Pro 3 turnarounds (`06..11`), Image-to-3D → Blender 4.x → Mixamo bone-rename script → `gltf-transform` (KTX2 + Meshopt), exact 25-bone hand / 17-bone enemy contracts, `tools/validate_glb_contract.mjs` |
| **[`engine/lab/material_bullet_lab.html`](./engine/lab/material_bullet_lab.html)** | Interactive WebGL2 Test Lab | Standalone live sandbox (`npm run dev`, then `/lab/material_bullet_lab.html`) validating PMREM ON/OFF, 6 beveled/curved material specimens, orbiting `2100K` candle / `2400K` bull's-eye lantern, and reactive POM/RNM bullet dents vs flat sticker mode |

---

## 1. Core Vision & Cohesion Rules

1. **The Frozen Hour:** Count Anselmo Bellamore dropped his 96-candle chandelier at **11:47 PM** so unbroken firelight would pin down what entered through the glasshouse. *Fire pins (`1820K–2400K`); cold moonlight (`6800K–7200K`, target `7000K`) wakes.* Wing 1 remains **0% daylight / 0% sky light** in normal play; `7000K` moonlight enters only through Wing 2/3 exterior apertures (`zone_f` slit, `zone_h` glasshouse, and final exit).
2. **Strict 6-Material Palazzo Palette** (zero modern plastic, drywall, chrome, or LED cool-white):
   - Lime-plaster fresco & carved limestone · Diamond limestone/basalt floor · Dark walnut & aged mahogany · Tarnished ormolu, brass & dark bronze · Heavy damask, velvet & oxblood leather · Cut lead crystal (`IOR 1.62`), blown glass & melted beeswax (SSS).
   - *Archival exceptions already in repo:* `parlor_oil_portrait`, `kentia_palm_frond`.
3. **Real Curves & Corners:** Zero textured flat 90° boxes. Close-range candlelight realism comes from **physical `2–8 mm` bevels + Weighted Normals**, recessed panels/moldings (`2–5 cm`), high→low baked OpenGL `+Y` normals, and crevice AO/curvature patina.
4. **First-Person Presence & Diegetic UI:** Single **25-bone** dark calfskin riding-glove + pleated linen cuff + charcoal wool sleeve rig (`assets/models/viewmodel/fp_hand_rig.glb`) rendered in a depth-cleared pass (`~52°–55°` FOV). Corner-docked dark walnut/brass panels, no center-screen blocking modals, no permanent hip crosshair.
5. **Zero Soft-Locks & Backward Compatibility:** Existing Wing 1 IDs (`CODE = '1147'`, `ITEM.*`, `CLUE.*`, `TARGET.*`, `19` sound events, `window.__MANOR__` hooks) stay intact. `CAMPAIGN_MODE = 'demo' | 'full'` preserves the v1 8-step demo escape alongside the full 9-room campaign.

---

## 2. Interconnected 9-Room Palazzo Map (`scene_spec.json` Canonical)

Total envelope: **`X ∈ [-13.44, +9.84]` (`23.28 m W`) × `Z ∈ [-18.44, 0.00]` (`18.44 m D`) × `Y ∈ [0.00, 7.20]`** · Right-handed, Y-up, `1.0 unit = 1.0 m`, standing eye height `Y = 1.60 m`, shared partition walls `0.24 m` thick (zero overlapping volumes).

> **Traceability Note:** `studies/01_3d_dimensions_and_layout.md` lists early nominal bounds for Zones B/C. Runtime geometry (`generate_scene_spec.py`, `studyParlorBuilder.js`, `scene_spec.json`) shifts Zone B/C `+0.24 m` in `X` for the East Hall partition wall (`X ∈ [3.80, 4.04]`) and aligns Zone B north wall flush with `Z = -11.40`. All new rooms, GI chunks, portals, and Blender exports use the **canonical bounds below**.

```text
   X = -13.44       -7.48/-7.24         -4.04/-3.80          +3.80/+4.04        +9.84
     +------------------+-------------------+---------------------+----------------+  Z = -18.44
     |  zone_h (W3)     |                  zone_g (W3)            |  zone_i (W3)   |
     |  Conservatory    |--[portal_gh]-- Clockwork Rotunda --[gi]-|  Reliquary     |
     |  (7000K Hero)    |                (Y apex 7.20)            |  (Climax)      |
     +----[portal_fh]---+---[portal_dg]-----+----[portal_ag]------+---[portal_bi]--+  Z = -11.64 / -11.40
     |  zone_f (W2)     |                   |                     |  zone_b (W1)   |
     |  Mason's Atelier |---[portal_df]--   |    zone_a (W1)      |  Library Study |
     +---[portal_ef]----+    zone_d (W2)    |    Grand Hall       |  (Hearth/Desk) |  Z = -5.84 / -5.60
     |  zone_e (W2)     |    Portrait  [ad] |    (Chandelier)     +-[portal_bc]----+  Z = -5.20 (arch)
     |  Steward's Hearth|---[portal_de]--   |                     |  zone_c (W1)   |  X max = +9.24
     |  (SAFE ROOM)     |    Cloister       |                     |  Parlor Alcove |
     +------------------+-------------------+----[portal_exit]----+----------------+  Z = 0.00
```

| Room ID | Wing | Name | `X` Bounds (m) | `Z` Bounds (m) | `Y` (m) | Lighting & Role |
|---|---|---|---|---|---|---|
| `zone_a` | 1 | Grand Baroque Frescoed Hall *(existing)* | `-3.80 .. +3.80` | `-11.40 .. 0.00` | `4.60 / 5.85` | `1820K–2120K` (98+10 live candles); wake-up, hub, exit |
| `zone_b` | 1 | Dark Mahogany Library Study *(existing)* | `+4.04 .. +9.84` | `-11.40 .. -5.20` | `3.70` | `1840K–2380K` hearth/chandelier/banker; bust, watch, desk box |
| `zone_c` | 1 | Walnut-Paneled Parlor Alcove *(existing)* | `+4.04 .. +9.24` | `-5.20 .. 0.00` | `3.65` | `2050K–2280K`; letter, `OBJ_11` portrait (`Z=-0.07`, canvas `-0.095`), hare |
| `zone_d` | 2 | Portrait & Servants' Cloister | `-7.24 .. -4.04` | `-11.40 .. -1.00` | `3.60` | Sparse `2000K–2200K`; `wax_servant` patrol, `revolver_webley` cabinet |
| `zone_e` | 2 | **Steward's Hearth Room (SAFE ROOM)** | `-12.04 .. -7.48` | `-5.60 .. -1.00` | `3.10` | Bright `1900K–2200K`; Save Ledger, Item Trunk, **zero AI entry** |
| `zone_f` | 2 | Mason's Atelier & Workshop | `-13.44 .. -7.48` | `-11.40 .. -5.84` | `4.10` | `2100K` + 1× `7000K` slit; raking slate + bust mold → `mason_key` |
| `zone_g` | 3 | Clockwork & Bell Rotunda | `-7.24 .. +3.80` | `-18.44 .. -11.64` | `5.20 / 7.20` | `2050K–2250K` + `7000K` bleed; clock-weight winch → `escapement_wheel` |
| `zone_h` | 3 | **Moonlit Conservatory & Cistern** | `-13.44 .. -7.48` | `-18.44 .. -11.64` | `5.20` | **Dominant `7000K` moonlight**; prism + bells → `chime_clapper`, `winch_crank` |
| `zone_i` | 3 | Horologist's Reliquary & Vault | `+4.04 .. +9.84` | `-18.44 .. -11.64` | `4.40` | `1950K–2300K` votive ring; `watch` cradle climax → `hare_signet_key` |

**13 Portals:** Open (`portal_ab`, `portal_bc` — `0.24 m` panel centered at `Z=-5.20`), Locked progression (`portal_ad` via `key` in full mode, `portal_dg` via `mason_key`, `portal_gi` via `escapement_wheel` + `chime_clapper`, `portal_exit` via `key` demo / `hare_signet_key` full), Safe Room (`portal_de`, `safe_seal`), Latched threshold (`portal_gh` → `EVT_MOONLIGHT_THRESHOLD`), Unkeyed access (`portal_df`), and **4 RE-style shortcuts** (`portal_ef`, `portal_ag` Hall north doors, `portal_fh`, `portal_bi` Study bookcase).

**7 Scripted World Reactions:** `EVT_CHAIN_GROAN` · `EVT_HEARTH_FLARE` · `EVT_DOOR_FOOTSTEPS` · `EVT_PORTRAIT_WHISPER` · `EVT_MOONLIGHT_THRESHOLD` · `EVT_WINCH_TOLL` · `EVT_MIDNIGHT_UNBIND`.

---

## 3. Key Items, Arsenal & Enemy Roster

- **Key Items:** Existing `candle`, `flashlight` (`ITEM.torch`, restyled **Bull's-eye lantern** ↔ alias `bullseye_lantern`, `2400 K`, `~25.7° / ~55.5°` cone), `lantern` (`2280 K`), `letter`, `watch` (`11:47`), `pick`, `key` · New `mason_key`, `winch_crank`, `crystal_prism`, `escapement_wheel`, `chime_clapper`, `hare_signet_key`.
- **Arsenal & Defense** (canonical `assets/models/viewmodel/*.glb`):
  - **`fp_hand_rig.glb`** — Master 25-bone gloved hand/cuff/sleeve rig (`10–14K` tris hands + `8–18K` weapon/lantern = `18–32K` total on-screen).
  - **`revolver_webley.glb`** (primary, `zone_d` cabinet `[-6.95, 1.05, -6.40]`) — 6-round `.455` top-break, `4.42 s` staged interruptible reload (`134f @ 30fps`), ADS `41°` converging reticle, `24 m` alert.
  - Optional: **`coach_gun.glb`** (SxS 12-ga, `34 m` alert), **`percussion_pistol.glb`** (single cap-lock, `26 m` alert), **`bullseye_lantern.glb`** (hinged shutter `X`/`MMB`, ADS glare stun), **`shove_parry`** (`V` / standing `Space`; `S+Space` = 180° quick-turn).
- **Enemy Roster** (canonical `assets/models/enemies/*.glb`, `12–24K` LOD0 / `5–9K` LOD1, **hard cap: 4 active simultaneous**):

| ID | Archetype | Role | HP / Stagger | Light / Sound Signature |
|---|---|---|---|---|
| `wax_servant` | **Wax-Bound Servant** | Patrol / ambusher (Wings 2+) | `110` / `80` | Drawn weakly to flames; flinches `0.8 s` to ADS bull's-eye glare; wet wax drag & groan |
| `vesper_stalker` | **Vesper Choir Stalker** | Photophobic sound predator (Wing 3) | `85` / `55` | `1.85×` hearing (hears wood walk at `10.7 m`!); **blinded `3.2 s`** by ADS bull's-eye glare |
| `wing_warden` | **Wing Warden (Bell-Bearer)** | Relentless apex stalker (1 roaming) | `750` armor / `160` kneel (`6.0 s`) | Visor immune to glare; opens unlocked doors; respects `safe_seal`; heavy bootsteps & cracked bell |

---

## 4. Lightweight Tech Stack & Budgets

| Layer | Choice | Runtime Cost (gz) | Why |
|---|---|---|---|
| Bundler / Dev | `vite` (`^6.x`), `"type": "module"` | `0 KB` | Replaces `server.mjs`; clean MIME/caching; `assetsInlineLimit: 0` |
| Core 3D & Loaders | `three` (`^0.170.0`), `GLTFLoader`, `KTX2Loader` | `~211 KB` + `~180 KB` lazy Basis WASM | Drops duplicate `vendor/three.module.min.js`; `6–10×` smaller textures |
| `.glb` Compression | `meshoptimizer` (`MeshoptDecoder`) + `@gltf-transform/cli` (`toktx`) | `~10–12 KB` | Beats Draco (`~250–350 KB` WASM); preserves MikkTSpace tangents & skinning |
| Collision / Raycasts | `three-mesh-bvh` (`^0.8.x`) | `~30–38 KB` | Deterministic capsule slide, gunshots, enemy LOS; zero physics WASM |
| Multi-Room Nav | **Custom Room-Portal A* + per-room 2D SDF** (`src/nav.js`, `walk.js` EDT) | `~3 KB` (`0 KB` dep) | Beats `yuka` (~75–100 KB) & `recast` (~400–600 KB) for 1–4 enemies |
| Shader & Skinning | **Hybrid `MeshPhysicalMaterial` + `onBeforeCompile`** (`patchManorPhysicalMaterial`) + `pmremBaker.js` + `decals.js` | `0 KB` dep | Drops samplers `16/16` → `10/16` std w/ PMREM (`14/16` floor, `8–9/16` decals); native bone skinning, MikkTSpace `vTBN`, multi-scatter GGX, anisotropy, iridescence, clearcoat, `Charlie` sheen |
| Multi-Bounce GI | **C++20 L1-SH `RGBA16F` per-room chunks** (`gi_baker.cpp`) | `~1.8–2.3 MB` total data | Half-Float fixes `NearestFilter` fallback; ~50% smaller than legacy Float32 |
| Audio | **Native Web Audio API** (`PannerNode` HRTF + dual `ConvolverNode` + LPF) | `0 KB` | Zero Howler/Tone overhead; `candlelight_test_01/audio/sounds.json` (`.webm`/`.m4a`/`.ogg`) |

**Hard Budgets:** `~255–265 KB` gz eager JS · `70–120` draw calls (`180` cap) · `180K–350K` tris (`500K` cap) · `≤ 256 MB` VRAM · **`< 12 MB`** Wing 1 boot · **`< 35.0 MB`** full palazzo `dist/`.  
**Explicitly Rejected:** `DRACOLoader`, `rapier3d`, `ammo.js`, `yuka`, `@recast-navigation/core`, React/Vue/Tailwind, Three.js `EffectComposer`, `howler.js`.

---

## 5. Four-Tool Workflow & Canonical Folder Layout

```mermaid
flowchart LR
  G["Neon Gemini\n(Lore, Dimensions, Specs, Math)"] --> B["Banana Pro 3\n(Turnarounds & Flat-Lit Albedos)"]
  G --> C["Claude Code (Desktop)\n(Engine, Shaders, AI, GI, Tests)"]
  B --> L["Blender 4.x\n(Bevels, Sculpt, Rig, Bake, ORM)"]
  L -->|".glb + _COL + _GI.obj + markers"| C
  C -->|"gltf-transform + gi_baker + Vite"| W["Browser Runtime\n(WebGL2, 60 FPS, <35 MB)"]
```

- **Shipped runtime assets:** `candlelight_test_01/assets/models/{architecture,props,pickups,viewmodel,enemies}/` · `assets/textures/ktx2/` · `audio/{sfx,ambience,ir,music,vo}/` + `audio/sounds.json` (migrated from `engine/audio/` in P2) · `engine/data/gi/` + `floor_caustic_ao.bin` + `scene_spec.json`.
- **Build-excluded authoring sources:** `assets/blender_src/` (incl. `proxies/<room>_gi.obj`), `assets/textures/{tileable,baked}/`, `sheets/`, `refs/`.
- **Automation scripts:** `tools/generate_scene_spec.py`, `tools/derive_pbr_maps.py` (`--pack-orm`, zero out 4 dielectric `metallic` values), `tools/blender_export_batch.py`, `tools/compress_assets.sh`, `tools/validate_assets.mjs`.

---

## 6. Milestone Order (One Branch / PR per Prompt)

Execute sequentially via **[`bible/04_claude_code_prompts.md`](./bible/04_claude_code_prompts.md)**:

1. **Prompt 1** (`feat/fp-feel-and-spatial-audio`) — RE movement, crouch, 180° quick-turn, phase-locked figure-8 bob, spring-damped viewmodel lag, hotkey cleanup, `walk.js` floor materials, native HRTF/`ConvolverNode` audio *(pre-Vite)*.
2. **Prompt 2** (`feat/vite-glb-physical-shader`) — Vite + `"type": "module"`, `GLTFLoader`/`MeshoptDecoder`/`KTX2Loader`, `patchManorPhysicalMaterial` (9–10/12 samplers), `preserveDrawingBuffer` gated to `?capture=1`, `./audio/` migration, PoC `.glb` swap, dielectric metallic cleanup.
3. **Prompt 3** (`feat/bvh-collision-and-fp-arsenal`) — `three-mesh-bvh` capsule/raycasts/LOS, `bullseye_lantern` restyle (`flashlight` alias), 25-bone `fpRig.js` placeholder + `revolver_webley` + `shove_parry`.
4. **Prompt 4** (`feat/wing1-story-and-reactivity`) — Opening floor wake-up beat, `EVT_CHAIN_GROAN`/`EVT_HEARTH_FLARE`/`EVT_DOOR_FOOTSTEPS`/`EVT_PORTRAIT_WHISPER`/`EVT_MOONLIGHT_THRESHOLD` handler, period-accurate copy audit.
5. **Prompt 5** (`feat/wing2-rooms-portals-gi-chunks`) — Canonical `rooms[]`/`portals[]`, `gi_baker.cpp` `--room`/`--format f16`/`.obj` chunks, `portals.js`, `giStream.js`, Wing 2 (`zone_d`, `zone_e` safe room, `zone_f` Act II puzzle).
6. **Prompt 6** (`feat/ai-portal-nav-wax-servant`) — `src/nav.js` (Room-Portal A* + per-room 2D SDF + BVH whiskers), `soundBus.js`, light/shutter sensory model, 7-state FSM, hit zones, safe-room backoff, `wax_servant`.
7. **Prompt 7** (`feat/wing3-campaign-loop`) — Wing 3 (`zone_g`, `zone_h` 7000K, `zone_i`), 4 shortcuts, dual-relic Act III climax (`EVT_WINCH_TOLL`/`EVT_MIDNIGHT_UNBIND`), `vesper_stalker` + `wing_warden`, `CAMPAIGN_MODE = 'demo' | 'full'`.
8. **Prompt 8** (`feat/blender-export-and-validate-tools`, *runnable anytime after P2*) — `tools/blender_export_batch.py`, `tools/compress_assets.sh`, `tools/validate_assets.mjs` (`dist/ < 35 MB`, `TANGENT` checks), `derive_pbr_maps.py --pack-orm`, `assets/README.md`.
9. **Prompt 9** (`feat/reactive-metals-and-bullet-dents`, *min prereq P3; multi-room probes after P5*) — Parallax-corrected `RGBA16F` PMREM (`src/pmremBaker.js`), multi-scatter GGX, anisotropy, iridescence, per-texel ORM patina, clearcoat/`Charlie` sheen/universal beeswax SSS, and ring-buffered `96`/`64` POM/RNM bullet-dent pool (`src/decals.js`, `0.9 s` `2000K` rim, grazing ricochets; benchmarked in `engine/lab/material_bullet_lab.html`).

---

## 7. Current Implementation Status (`main` @ `b9c977e`)

| Milestone | Commit | Summary |
|---|---|---|
| **M1** | `d834575` | `dist/` texture optimization (`88.73 → 26.00 MB`), `batch.js` tangent & `dynamicShadowCaster` fixes, enemy 3-slot batching (`enemies four 235 → 179`), `SkeletonUtils.clone` multi-instance support, `obj_09_leaping_hare.glb` winding fix (`278 → 0`), `zone_f` GI rebake, Wing 2–3 bevel/grounding polish |
| **M2** | `69c7abe` | Full 19th-century arsenal (`coach_gun`, `percussion_pistol`, `laudanum_tonic`, scarce ammo), `combatVfx.js` pooled VFX (`0` idle / `≤ 4` active), 9 new starter audio cues (`124` files / `91` events, `6.69 MB`), `test_skinned_hand.glb` winding fix (`104 → 0`), 4 procedural MikkTSpace hero viewmodel `.glb`s |
| **M3** | `b9c977e` | 3 rigged 17-bone MikkTSpace enemy `.glb`s (`wax_servant`, `vesper_stalker`, `wing_warden`, `inward=0`, `3` mats, `12` clips, visor/flame hooks preserved), cloth moiré & honey-tallow wax polish, Safe-Room Save Ledger timestamps, enriched Wings 1–3 lore, double muzzle-flash fix, smooth PMREM transition overlap, `34` instanced Wing 3 contact shadows |

**Verified Metrics:** `dist/` **`29.96 MB`** (`< 35.00 MB`) · Wing 1 boot **`7.02 MB`** (`< 12.00 MB`) · `9` MikkTSpace `.glb`s (**`3.87 MB`**, all `inward=0`) · `124` audio files / `91/91` events (**`6.69 MB`**) · draw calls `118`/`154`/`84` (`wing1`/`wing2`/`rotunda`), `167`/`179` (`enemies one`/`four`, `< 180`) · samplers `≤ 13/16` (`floor`), `≤ 11/16` (`reveal`), `≤ 10/16` (`ormolu`/`beeswax`/`coat`) · **`18/18`** `verify_engine.mjs` PASS · **`17/17`** `test_weapons.mjs` PASS.

**Remaining Manual / External Items:**
- Bespoke Blender sculpts from sheets `06–13` (`fp_hand_rig.glb`, high-detail replacements for procedural viewmodel & enemy `.glb`s, architectural hero props).
- 6 missing Wing 2–3 tileable albedos listed in [`sheets/OPEN_ART_PROMPTS.md`](./sheets/OPEN_ART_PROMPTS.md).
- Real KTX2 (`toktx` ETC1S/UASTC) + Meshopt (`@gltf-transform/cli`) compression to clear `validate_assets.mjs` WARNs.
- Recorded foley/ambience replacing synthesized `audio/starter/` cues (`6.69 MB`).
- Real-GPU `1920×1080` `?mode=full` frame-time benchmark (`16.6 ms` budget across `zone_a`, `zone_h`, `zone_e` w/ 4 servants).
