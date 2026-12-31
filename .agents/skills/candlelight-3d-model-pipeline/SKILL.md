---
name: candlelight-3d-model-pipeline
description: >-
  Guides building, conformal cloth-tailoring, dual-atlas PBR baking, auto-rigging,
  animating, meshopt-compressing, shading, and verifying 3D enemy characters, first-person hands,
  Poly Haven CC0 palazzo props and script-built antique furniture GLBs for Candlelight Manor (and similar Three.js
  WebGL2 horror games), and for judging whether a model matches its reference sheet.
  Use this skill whenever creating, upgrading, re-baking, re-tailoring, compressing, furnishing,
  reviewing or auditing GLB assets, walk cycles and other body clips, coats that swing, cloth simulation scripts,
  enemy micro-detail shaders, or skinned shadow casters in candlelight_test_01/.
---

# Candlelight Manor 3D Model Pipeline

End-to-end production runbook for generating, tailoring, baking, compressing, shading, and verifying game-ready GLB assets inside `candlelight_test_01/`.

## When a model is done

Bones, clips and triangle counts say a model will load. They do not say it looks right: `wing_warden.glb` passes them with a helmet floating 55 mm above its coat. A model is done when all of these hold:

1. **It matches its reference sheet.** Run the review and open `compare.jpg`:
   ```bash
   python3 candlelight_test_01/tools/review_asset.py <model.glb> --kind enemy|hand|prop --sheet <reference.jpg>
   ```
   Go through the sheet part by part (silhouette, head, hands, each garment, each prop, colours) and write down what is missing, wrong or added. If a stranger could not pair the model with its sheet, stop: that is a blockout, and no texture or shader work will rescue it.
2. **Every measured check passes**, or is accepted with a reason: `--allow "untextured=uses fp_hand_rig materials at runtime"`.
3. **`validate_glb_contract.mjs` passes**, with `--strict` for enemies (otherwise inward faces are only a warning). Hands go without `--strict`, since their optional clips count as warnings.
4. **It beats the version it replaces in a blind test** (see the review reference).
5. **It moves like a person in its clothes**: `review_motion.mjs` passes, and you looked at film strips of every clip ([Motion Reference](./references/motion-and-coat.md)).
6. **It holds up in the game**, in the 6 in-engine shots. A hand also has to hold every item convincingly ([Hands and Grips Reference](./references/hands-and-grips.md)).

Report each as pass, fail or **not measured**. Never report a check as met if it did not run.

How to look, what to blame first, and the blind test: [Review Reference](./references/review-and-blind-test.md).

## Setup

- `npm ci` in `candlelight_test_01/engine`. The meshopt, SDF and Poly Haven tools import from its `node_modules`.
- Blender: the Python tools look at `$BLENDER`, then `PATH`, then `/Applications/Blender.app`. For the raw commands below, set `BLENDER` yourself, e.g. `export BLENDER=/Applications/Blender.app/Contents/MacOS/Blender`.
- Always pass `--python-exit-code 1`. Without it Blender exits 0 when a script crashes.
- Working files go to `$MANOR_SCRATCH`, by default `candlelight_test_01/.scratch/` (git-ignored).
- The scripts were written on Blender 4.0.2. On 5.2.3 the SDF builders, the sheet bake at 2048 and the cloth-sim bake at 512 px run through; the cloth-sim bake at 2048 is untested there.
- The sheet bake also needs a Python with `numpy` and `opencv-python-headless` for `register_sheet_views.py`. Use a venv, not Blender's Python.

Set these before the Track A commands below:

```bash
T=candlelight_test_01/tools
SHEET=candlelight_test_01/sheets/08_wax_servant_enemy_turnaround.jpg
SCR=candlelight_test_01/.scratch  RAW_OUT=$SCR/raw/raw_wax_servant.glb
```

For another character, get a raw TRELLIS.2 mesh first (step 1 has no script) and save it in `assets/blender_src/`, next to the front view it was made from (`vesper_stalker_front.png`). `blender_bake_from_sheet.py` and `register_sheet_views.py` are still written for the servant: eyes, hollows, insets and view boxes are constants at the top that need values for the new character.

The public TRELLIS.2 pages give a visitor without an account only a few runs, then answer "ZeroGPU runs limit", and Microsoft's own page refuses the long export step to visitors. Say so to the user and wait or ask; do not look for a way round it. Meanwhile do the motion: clips are matched by bone name, so they carry over to the new body.

## Track Selector

Pick the track matching the asset type:

### Track A — Hero AI Enemies (TRELLIS.2 Scan + Sheet Bake)
Best for flagship enemies (e.g., `wax_servant`) needing character-sheet fidelity and RE4-Remake-style WebGL2 presentation.

1. **Image-to-3D base mesh**: Crop front/reference views from the character sheet and generate a raw full-PBR GLB via TRELLIS.2-4B on Hugging Face Spaces (Gradio queue SSE API, reading `$HF_TOKEN` from environment — never print token values). The generator invents detail: keep only what more than one view of the sheet shows.
2. **Line the sheet up with the scan** (`blender_bake_from_sheet.py --views-only`, then `register_sheet_views.py`): renders the scan flat from front, back and both sides, then warps the sheet's drawings onto those views.
3. **Bake** (`blender_bake_from_sheet.py`): shape from the scan, colour and fine relief from the sheet, two 2048 atlases, 21 body bones and 32 for the coat. Keep the scan's own coat, hem and fingers. How it works and what goes wrong: [Sheet Bake Reference](./references/sheet-bake.md).
   - The older cloth-sim bake (`blender_rig_ai_enemy.py --cloth-sim`) cuts the scan's skirts off and colours by height. Use it only when a scan has no usable skirts: [Cloth Tailoring & Baking Reference](./references/cloth-tailoring-and-baking.md).
4. **Clip transfer, packing & meshopt** (`candlelight_test_01/tools/attach_enemy_clips.mjs`):
   - Transfers 12 animation clips by bone name from the donor GLB. Where clips come from and how the coat moves: [Motion Reference](./references/motion-and-coat.md).
   - Normalizes cross-primitive `TEXCOORD_0` and `indices` `componentType` (for `mergeGeometries`), compacts `WEIGHTS_0`/`TEXCOORD_0`, and applies `EXT_meshopt_compression`.
5. **AO wiring & attachment sync**:
   - Run `wire_glb_ao.mjs` to set `occlusionTexture` (`strength: 0.85`) reusing the packed ORM map at zero extra byte cost.
   - Compare the wick offsets printed at the end of the bake against `GLB_TAPER_OFFSETS` in `candlelight_test_01/engine/src/ai/waxPlaceholder.js`; update any tip drifting `> 1 mm`.
6. **WebGL2 RE4 shader & shadow integration**:
   - Procedural mipmapped micro-detail textures (`wax_skin`, `fabric`, `metal`, `leather`) in `shaders.js`, per-material dispatch via `enemyMaterialOpts` in `main.js`, and live `SkinnedMesh` shadow casters via `createShadowDepthMaterial()` + `skinnedShadows` + `bodyKit.js`.
   - Budgets, compression, shaders, and test setup: [Contracts, Compression & Shaders Reference](./references/contracts-compression-and-shaders.md).

### Track B — First-Person Hands and SDF Humanoids

**The player's hands** (`fp_hand_rig.glb`, `fp_hand_left.glb`) use the sheet bake, without a scan, because a glove is simple enough to build from its outline and its bones:

1. Build both raw hands. The bones live in `blender_build_fp_hands.py`, the glove in `blender_fp_glove.py`, the cuff and sleeve in `blender_fp_sleeve.py`:
   ```bash
   "$BLENDER" -b --python-exit-code 1 --python $T/blender_build_fp_hands.py -- --out <raw>
   ```
2. For each hand, wire, pack and check:
   ```bash
   node $T/wire_glb_ao.mjs <raw>/fp_hand_rig.glb
   node $T/attach_enemy_clips.mjs fp_hand_rig --pack --raw <raw>/fp_hand_rig.glb --out candlelight_test_01/assets/models/viewmodel/fp_hand_rig.glb
   node $T/validate_glb_contract.mjs --kind hand candlelight_test_01/assets/models/viewmodel/fp_hand_rig.glb
   ```
3. Judge them in the game, with every item held. A hand sits centimetres from a flame, so light that suits a room burns leather to the colour of skin.

- Which grasp fits which thing, how to find it with `solve_grip.mjs`, and how to measure it in the game with `grip_lab.mjs`: [Hands and Grips Reference](./references/hands-and-grips.md). Do this again whenever a held object changes shape.
- Never move a bone: `fpRig.js` holds the grips. The fingers therefore lie parallel, unlike on the sheet.
- The left hand has no pictures on purpose. It takes the right hand's materials by **name**, so both need the same names and the same UV atlas.
- Glove, bare wrist, cuff and sleeve are separate shells with real gaps. That gap is what reads as clothing.

**SDF humanoids** (`vesper_stalker.glb`, `wing_warden.glb` today) come from `node $T/extract_sdf_bases.mjs` and `blender_build_enemies.py`. Likeness is their weak point: compare **clay** renders with the sheet before any texture work, and prefer Track A.

### Track C — Poly Haven CC0 Palazzo Props & Surfaces
Best for realistic 18th/19th-century palazzo furniture, vessels, and PBR room surfaces.

1. Fetch and convert CC0 assets (automatically writes CC0 attribution to `candlelight_test_01/assets/PROVENANCE.md`):
   ```bash
   python3 candlelight_test_01/tools/fetch_polyhaven_palazzo.py
   ```
2. For single custom scans, invoke `candlelight_test_01/tools/blender_convert_polyhaven.py` directly (`--keep-objects`, `--strip-materials`, max triangle target) and finish with `wire_glb_ao.mjs`.
3. When a prop "does not belong", look for these causes first. Each one was found in this house:
   - **Wet or mirror-like wood:** measure the roughness picture (mean and spread) before touching clearcoat. `aged_hardwood_planks_roughness.png` is flat at 0.10 (spread 0.007).
   - **Flat, dead wood or leather:** the same flat picture multiplied by `roughScale`. That trades wet for chalk. Old wood needs a roughness picture that varies (spread about 0.1): use the `antique_*` sets, or make one with `tools/make_antique_surfaces.py`.
   - **Mauve wood, grey-pink silk:** the colour grade, not the model. Look at `coolShadow` in `createAgxCompositeMaterial` (`shaders.js`) before repainting anything.
   - **Tinsel or crumpled foil on small parts:** the texture shows a whole wall (`walnutBoiserie`, `carvedLimestone`, the fresco) and a small box shows a sliver of it. Use `agedOak`, `darkWood` or `carvedStone` for anything smaller than a panel.
   - **Pale "black" holes:** a lit black surface goes grey under a lamp. `darkVoid` is unlit on purpose.
   - **Black after a colour change:** do not `clone()` a house material. The copy loses the baked light. Change the loaded one once.
   - **Black door:** light is split between rooms at the middle of the wall. `evalPointBRDF` tests the doorway 14 cm along the surface normal, so each face gets the light of the room it looks into. Keep that offset.
   - **Crowding:** one or two of a kind per shelf run, and nothing that crosses a pilaster, a door swing or the camera's path.
   Photograph every room from fixed cameras before and after, and put the pairs side by side.

---

### Track D — Antique Furniture Built by Script (chairs, tables, doors, shelves, clocks, small statues)
Use this when furniture must match one style, or a scan looks like a stranger in the room. One sheet, one script, one GLB per piece.

1. **Sheet:** a turnaround on plain grey (front, side, back, three-quarter), saved in `candlelight_test_01/sheets/`. Pictures from the web are for looking only.
2. **Script:** `candlelight_test_01/tools/props/<piece>.py` on `prop_kit.py`. Read the kit's header, then `side_chair.py` as the example. Build it the way a joiner would: posts, rails, mouldings run round a path, carved leaves, scrolls and shells. Boxes and plain tubes read as a blockout.
3. **Form first:** run with `--shape` (seconds) and put the four views beside the sheet. Legs too thin, a flat apron and square feet are the usual misses. Only then bake (`--draft`, then in full).
4. **Two faces in one plane:** the lower one shows through in blotches. Lift inlays and panels at least 4 mm.
5. **Repeated parts** take `share='name'`, so they use one piece of the atlas.
6. **Into the game:** `node tools/wire_glb_ao.mjs <file>`, copy to `assets/models/props/`, add the name to `PIECES` in `furniture.js` and place it with `furniture(parent, key, {pos, rotY, scale, rooms})`. Leave copies unnamed, or they are left out of the batches. Put the feet in `FEET` in `contactShadows.js`.
7. **Animals and figures:** look at photos of the real animal and a skeleton first, and write down its proportions. Chains of balls gave a goat with human arms. `Clay` in `bronze_hare.py` blends egg shapes and tapering limbs with soft seams; keep the seam small (5 mm) where a thigh or shoulder must stand out.
8. **Limits:** 25,000 triangles and 2.2 MB per piece, 55 MB for the built game (`validate_assets.mjs --dist`).
9. **After placing:** run the whole browser suite. A deeper clock once stood in the line of sight to a lever and blocked a puzzle.

---

## Track A Bake Sequence (Exact Order)

1. **Make and check the views**:
   ```bash
   "$BLENDER" -b --python-exit-code 1 --python $T/blender_bake_from_sheet.py -- --views-only
   python $T/register_sheet_views.py     # the Python that has OpenCV
   ```
   It stops if an outline overlaps by less than 0.92. Open the `w_*.png` files in `$SCR/wax_servant_views/` and check that eyes, fingers and buttons sit where the scan has them.
2. **Bake**:
   ```bash
   "$BLENDER" -b --python-exit-code 1 --python $T/blender_bake_from_sheet.py -- --out "$RAW_OUT"
   ```
   About two minutes from an empty scratch folder, 80 s once the remeshed master is cached. Add `--rebuild-mesh` after changing the mesh settings or the views. `--mesh-only` and `--uv-only` stop early for a quick look. Run only one mesh build at a time: three at once pushed a 16 GB Mac into swap.
   The gates must all print `[GATE] ok`. `--no-gates` is for debugging only.
3. **Package & wire AO**:
   ```bash
   node candlelight_test_01/tools/attach_enemy_clips.mjs wax_servant --raw "$RAW_OUT" --out "$SCR/wax_servant.glb"
   node candlelight_test_01/tools/wire_glb_ao.mjs "$SCR/wax_servant.glb"
   ```
   The clips come from the shipped GLB unless you pass `--donor`. Keep the result in scratch until steps 4 and 5 pass, then copy it over the shipped file.
   Verify final size `<= 2.40 MB`, `4` AO textures wired, `12` clips, `EXT_meshopt_compression` active. Sync `GLB_TAPER_OFFSETS` in `waxPlaceholder.js` if any candle tip shifted `> 1 mm`.
4. **GLB contract validator** (`PASS`, `< 24,000` tris, `4` mats, `12` clips, `inward 0/<tris>`, `0` warnings):
   ```bash
   node $T/validate_glb_contract.mjs "$SCR/wax_servant.glb" --kind enemy --strict
   python3 $T/review_asset.py "$SCR/wax_servant.glb" --kind enemy --sheet "$SHEET"
   ```
5. **Blind test against the shipped version** (Review Reference). Then copy the winner into `assets/models/enemies/`.
6. **Production build & dist budget check** (`TOTAL dist/ < 55.00 MB`, enemy GLB `<= 2.40 MB`):
   ```bash
   npm --prefix candlelight_test_01/engine run build
   node candlelight_test_01/tools/validate_assets.mjs --dist candlelight_test_01/engine/dist
   ```
7. **End-to-end headless Chromium verification** (ephemeral `127.0.0.1` server on `dist/` torn down via `trap`):
   - Run `verify_engine.mjs` for `enemies,techstack,wing1` (every check passes, exit `0`; includes `four - one < 60` and hall `<= 180` draw calls).
8. **6-shot in-engine visual QA** (taken and judged by hand: no script makes these shots):
   - Look in the dark, by candle **and** by lantern, near and far. The grey studio hid the worst fault here: his own candles lit nothing, and his face was black. The Blender review does not show the engine's wax glow or lantern, and both changed what had to be fixed on `wax_servant`.
   - Pose all 12 clips, `death` and `stagger_leg` included.
   - Visually inspect `front`, `head_closeup`, `hand_detail`, `shadow`, `walk`, and `back` screenshots before committing (zero eye artifacts, crisp face/weave, clean stride clearance, clean back vent, looming skinned wall shadow).
   - Remove `candlelight_test_01/tools/__pycache__/` and verify `git status --short` leaves untouched enemy GLBs unmodified before committing.
