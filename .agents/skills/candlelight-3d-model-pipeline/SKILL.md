---
name: candlelight-3d-model-pipeline
description: >-
  Guides building, conformal cloth-tailoring, dual-atlas PBR baking, auto-rigging,
  meshopt-compressing, shading, and verifying 3D enemy characters, first-person hands,
  and Poly Haven CC0 palazzo prop GLBs for Candlelight Manor (and similar Three.js
  WebGL2 horror games). Use this skill whenever creating, upgrading, re-baking,
  re-tailoring, compressing, or auditing GLB assets, cloth simulation scripts,
  enemy micro-detail shaders, or skinned shadow casters in candlelight_test_01/.
---

# Candlelight Manor 3D Model Pipeline

End-to-end production runbook for generating, tailoring, baking, compressing, shading, and verifying game-ready GLB assets inside `candlelight_test_01/`.

## Track Selector

Pick the track matching the asset type:

### Track A — Hero AI Enemies (TRELLIS.2 + Conformal Cloth + Dual-2048 Bake)
Best for flagship enemies (e.g., `wax_servant`) needing character-sheet fidelity and RE4-Remake-style WebGL2 presentation.

1. **Image-to-3D base mesh**: Crop front/reference views from the character sheet and generate a raw full-PBR GLB via TRELLIS.2-4B on Hugging Face Spaces (Gradio queue SSE API, reading `$HF_TOKEN_` / `$HF_TOKEN` from environment — never print token values).
2. **Pre-bake cloth & geometry pass** (`candlelight_test_01/tools/blender_cloth_tailor.py` + `blender_rig_ai_enemy.py`):
   - Preserves TRELLIS.2's sculpted head, shoulders, lapels, sleeves, cravat, hands, and boots.
   - Trims only lower clay coat-skirts into anatomical breeches (`|x| <= 0.265` hand guard).
   - Drafts 4-panel sewn cutaway frock-coat skirts, hip pocket flaps, and torso-filtered gauntlet cuffs with flat `UV_Pattern` UVs, Blender `CLOTH` solver drape, and `_UpperClothHi` tension-fold baking.
   - Tags Solidify outer/inner/rim faces (`_cloth_side`) so UVs never overlap.
   - Seats BVH raycast micro-pieces (wicks, fingertip wax drips, gorget rivets/cross-pins, brass buttons/buckles, deeply recessed glossy eye spheres).
3. **Dual-2048 WebP bake + 21-bone auto-rig** (`blender_rig_ai_enemy.py`):
   - Two independent `2048×2048` baseColor/normal + `1024×1024` ORM WebP atlases (`wax_skin` + `corroded_iron` on Atlas A; `brocade_coat` + `worn_leather` on Atlas B).
   - Detailed workflow, parameters, and Blender 4.0.2 pitfalls: [Cloth Tailoring & Baking Reference](./references/cloth-tailoring-and-baking.md).
4. **Clip transfer, packing & meshopt** (`candlelight_test_01/tools/attach_enemy_clips.mjs`):
   - Transfers 12 animation clips by bone name from the donor GLB.
   - Normalizes cross-primitive `TEXCOORD_0` and `indices` `componentType` (for `mergeGeometries`), compacts `WEIGHTS_0`/`TEXCOORD_0`, and applies `EXT_meshopt_compression`.
5. **AO wiring & attachment sync**:
   - Run `wire_glb_ao.mjs` to set `occlusionTexture` (`strength: 0.85`) reusing the packed ORM map at zero extra byte cost.
   - Compare candle `wick_tip` offsets in `rig_stats_re4.json` against `GLB_TAPER_OFFSETS` in `candlelight_test_01/engine/src/ai/waxPlaceholder.js`; update any tip drifting `> 1 mm`.
6. **WebGL2 RE4 shader & shadow integration**:
   - Procedural mipmapped micro-detail textures (`wax_skin`, `fabric`, `metal`, `leather`) in `shaders.js`, per-material dispatch via `enemyMaterialOpts` in `main.js`, and live `SkinnedMesh` shadow casters via `createShadowDepthMaterial()` + `skinnedShadows` + `bodyKit.js`.
   - Budgets, compression, shaders, and test setup: [Contracts, Compression & Shaders Reference](./references/contracts-compression-and-shaders.md).

### Track B — Seamless SDF Humanoids & First-Person Hands
Best for fast, zero-external-account anatomical meshes and articulated hands (`fp_hand_rig.glb`, `vesper_stalker.glb`, `wing_warden.glb`).

1. Extract seamless SDF base OBJs in pure Node.js using `threejs-skills/people` (`implicit.js`, `anatomy.js`, `face.js`):
   ```bash
   node candlelight_test_01/tools/extract_sdf_bases.mjs
   ```
2. Sculpt/rig/bake in Blender using `candlelight_test_01/tools/blender_build_fp_hands.py` or `candlelight_test_01/tools/blender_build_enemies.py`.
3. Wire ORM occlusion with `node candlelight_test_01/tools/wire_glb_ao.mjs <out.glb>` and validate with `--kind hand` or `--kind enemy`.

### Track C — Poly Haven CC0 Palazzo Props & Surfaces
Best for realistic 18th/19th-century palazzo furniture, vessels, and PBR room surfaces.

1. Fetch and convert CC0 assets (automatically writes CC0 attribution to `candlelight_test_01/assets/PROVENANCE.md`):
   ```bash
   python3 candlelight_test_01/tools/fetch_polyhaven_palazzo.py
   ```
2. For single custom scans, invoke `candlelight_test_01/tools/blender_convert_polyhaven.py` directly (`--keep-objects`, `--strip-materials`, max triangle target) and finish with `wire_glb_ao.mjs`.

---

## Mandatory Fast Pre-Bake Gate (Track A)

Never launch a full ~7-minute dual-2048 Cycles bake until geometry, hands, eyes, and cloth seams pass visual inspection:

1. **Syntax check & cache cleanup**:
   ```bash
   python3 -m py_compile candlelight_test_01/tools/blender_cloth_tailor.py candlelight_test_01/tools/blender_rig_ai_enemy.py \
     && rm -rf candlelight_test_01/tools/__pycache__
   ```
2. **Fast cloth preview (~2–3 min, skips Cycles baking)**:
   Always use `bash -o pipefail -c` so piped `grep` never hides Blender failures, and pass a clean system `PATH`:
   ```bash
   bash -o pipefail -c '
   env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
     blender --background --python candlelight_test_01/tools/blender_rig_ai_enemy.py -- \
     --input candlelight_test_01/assets/blender_src/wax_servant_trellis2.glb --enemy wax_servant \
     --cloth-sim --dual-atlas --add-wax-details --preview-cloth-only \
     --out "$SCR/cloth_preview.glb"
   '
   ```
3. **Render 4-panel studio turnaround** (`render_turnaround.py` -> `cloth_preview_turnaround.png`) and inspect visually:
   - `wax_skin >= 8,400` tris; crisp facial planes, symmetric recessed eye sockets, zero cheek dot.
   - Hanging hands & dripping fingertips intact (no inward thigh pull).
   - Upper shoulders, lapels, sleeves, and cravat organic and untouched.
   - Sewn skirts flush at waist, clean center-back vent slit, zero thigh poke-through, cuffs free of inward torso fins.
   - `final_tris < 23,800`, `boundary = 0`, `non_manifold = 0`.

---

## Full Bake, Packaging & Verification Sequence (Exact Order)

1. **Run the full dual-2048 bake as a standalone command** (do NOT chain `render_turnaround.py` in the same shell call so runtime stays safely under command ceilings — target `~445s`):
   ```bash
   bash -o pipefail -c '
   TEX="candlelight_test_01/sheets/pbr_sources/baked"
   env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
     blender --background --python candlelight_test_01/tools/blender_rig_ai_enemy.py -- \
     --input candlelight_test_01/assets/blender_src/wax_servant_trellis2.glb --enemy wax_servant \
     --tex-size 2048 --orm-size 1024 --voxel-size 0.0034 --smooth-factor 0.15 --normal-strength 1.05 \
     --image-format WEBP --max-raw-mb 3.10 \
     --add-wax-details --dual-atlas --cloth-sim \
     --detail-brocade "$TEX/wax_servant_brocade_albedo.jpg" \
     --detail-wax "$TEX/melted_funerary_wax_albedo.jpg" \
     --detail-iron "$TEX/warden_oxidized_iron_albedo.jpg" \
     --detail-leather "$TEX/oxblood_glove_leather_albedo.jpg" \
     --out "$RAW_OUT" --stats-json "$STATS_JSON"
   '
   ```
   Confirm exit `0`, `[UV_B] tot_uv < 0.85`, `final_tris < 23,800`, `boundary=0`, `non_manifold=0`, `fixed_residual=0`.
2. **Render & inspect the baked studio turnaround** in a separate Blender call; verify seamless olive brocade transition across waist/cuffs/flaps/skirts and clean face/eyes.
3. **Package & wire AO**:
   ```bash
   node candlelight_test_01/tools/attach_enemy_clips.mjs wax_servant
   node candlelight_test_01/tools/wire_glb_ao.mjs candlelight_test_01/assets/models/enemies/wax_servant.glb
   ```
   Verify final size `<= 2.40 MB`, `4` AO textures wired, `12` clips, `EXT_meshopt_compression` active. Sync `GLB_TAPER_OFFSETS` in `waxPlaceholder.js` if any candle tip shifted `> 1 mm`.
4. **GLB contract validator** (`PASS`, `< 24,000` tris, `4` mats, `12` clips, `inward 0/<tris>`, `0` warnings):
   ```bash
   node candlelight_test_01/tools/validate_glb_contract.mjs candlelight_test_01/assets/models/enemies/wax_servant.glb --kind enemy
   ```
5. **Production build & dist budget check** (`TOTAL dist/ < 55.00 MB`, enemy GLB `<= 2.40 MB`):
   ```bash
   npm --prefix candlelight_test_01/engine run build
   node candlelight_test_01/tools/validate_assets.mjs --dist candlelight_test_01/engine/dist
   ```
6. **End-to-end headless Chromium verification** (ephemeral `127.0.0.1` server on `dist/` torn down via `trap`):
   - Run `verify_engine.mjs` for `enemies,techstack,wing1` (`enemies` **18/18** `four - one < 60`, `wing1` **5/5** hall `<= 180` draw calls, `techstack` **8/8**, `0` errors).
7. **6-shot in-engine visual QA** (`ERRORS 0 []`):
   - Visually inspect `front`, `head_closeup`, `hand_detail`, `shadow`, `walk`, and `back` screenshots before committing (zero eye artifacts, crisp face/weave, clean stride clearance, clean back vent, looming skinned wall shadow).
   - Remove `candlelight_test_01/tools/__pycache__/` and verify `git status --short` leaves untouched enemy GLBs unmodified before committing.
