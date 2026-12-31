# Conformal Cloth Tailoring & Dual-Atlas Baking Reference

Blender 4.0.2 patterns and pitfalls from `candlelight_test_01/tools/blender_cloth_tailor.py` and `candlelight_test_01/tools/blender_rig_ai_enemy.py`.

**This is the older route.** The shipped `wax_servant.glb` no longer comes from it; see [Sheet Bake](./sheet-bake.md). Use this one only when a scan has no usable skirts. Notes below about the "shipped" model mean the version at commit `a8c9d3f`.

## 1. Conformal Tailoring vs. Full-Body Cylinder Replacement

Never replace an organic sculpted torso, shoulders, lapels, sleeves, or cravat with analytical cylinders — it introduces boxy open shoulders, jagged waist seams, and starves `wax_skin` triangles (dropping the face from `~8,500` to `~5,000` tris).

- **Decimation budget**: set `body_target_tris = 17400` and `target_lo_tris = 3300`.
- **Hero protection (`_CollapseWt`)**: protect **only** head/gorget `(gy > 1.32 and gx < 0.24)` and hands `(gx > 0.29 and 0.72 < gy < 0.96)` (weight `0.38`, `vertex_group_factor = 0.50`). Do **not** over-protect boots (`gy < 0.38`), which steals triangles from the face (`wax_skin` should stay `>= 8,400` tris).
- **Dress-form breeches trim (`prepare_dress_form_and_trim_body`)**:
  - Trim **only** lower fused clay coat-skirts: `0.41 <= gy <= 0.89`, ramp `w = _smoothstep(0.41, 0.46, gy) * (1.0 - _smoothstep(0.83, 0.89, gy))`.
  - **Critical hand guard**: `if abs(gx) > 0.265: continue` — otherwise lower hanging fingertips (`y = 0.87..0.89`) get pulled horizontally inward toward the thighs.
  - Protect front waistcoat tip & inner crotch (`gz > 0.08 and gy > 0.78 and abs(gx) < 0.095`).

## 2. BVH-Fitted 2D Pattern Drafting & Virtual Sewing

Apply the Marvelous Designer / CLO 3D workflow natively in Blender 4.0.2:

1. **Waist ring sampling (`_sample_waist_radius_curve`)**:
   - Start inward raycasts at `r = 0.255` (inside the air gap between torso and forearms/wrists), NOT `0.45`.
   - Reject hits with `|hit.x| >= 0.245` and clamp `r_arr` to `[0.135, 0.236]` with 4 periodic smoothing passes. On `wax_servant`, this yields `min=0.139 max=0.222 front=0.169 sideL=0.211 back=0.139`.
2. **4-panel cutaway frock-coat skirts (`y = 0.46..0.945`)**:
   - Flat metric `UV_Pattern` per panel (`nu=10, nv=12`), front cutaway `±34° → ±68°`, open center-back vent slit below `y = 0.80`, gentle `hem_wave` (`0.009` / `0.005`).
   - Keep top row `tv >= 0.90` at `radial_off = _lerp(0.008, 0.002, ...)` (slightly outward, never negative `-0.002`, which exposes a bald gray strip along the back waist).
   - Flare lower hem `+0.044..0.058` over thighs with sinusoidal pleats.
3. **Smooth analytical collider (`_build_leg_collider`)**:
   - Never collide cloth directly against a raw decimated body mesh — it snags and spikes.
   - Use smooth thigh/breeches tubes widened `+10–12 mm` past the trimmed breeches (`thickness_outer = 0.010`, `thickness_inner = 0.018`).
   - Run Blender `CLOTH` solver with `use_self_collision = False`, `use_sewing_springs = True`, `sewing_force_max = 22.0`, `quality = 7`, `frames = 34`, `bending = 1.5`.
4. **Seam welding (never global `remove_doubles`)**:
   - Always call `bm.verts.ensure_lookup_table()` before indexing `bm.verts[vi]`.
   - Pre-resolve exact 1-to-1 `weld_pairs_idx` vertex references and merge pairwise with `bmesh.ops.pointmerge` (keeps `boundary = 0`, `non_manifold = 0`).
5. **Hip pocket flaps & turned-back gauntlet cuffs**:
   - Pocket flaps (`y = 0.835..0.915`) raycast onto the settled `skirt_obj` (not `body_obj`) with a 10-frame stiff drape.
   - Gauntlet cuffs (`y = 0.965..1.070`) start rays at `c + radial * 0.115` up to `0.095 m`, rejecting torso hits (`|hit.x| < 0.265`, `(hit - c).length > 0.088`, or `nrm.dot(radial) < 0.15`), with periodic median fallback and 2 smoothing passes — eliminates inward triangular cuff fins.
6. **Skirt skinning weights (`verify_and_fix_weights`)**:
   - Tag `_ClothSkirt`, `_ClothSleeveL`, `_ClothSleeveR`.
   - For `_ClothSkirt`, use `th = _sstep(0.93, 0.54, gy) * 0.80` and `lr = _sstep(-0.04, 0.04, gx)` so the vented tails track each thigh cleanly during stride without poke-through.

## 3. Non-Overlapping Solidify UVs (`_cloth_side`)

Solidifying single-sided cloth sheets duplicates outer and inner faces onto identical `UV_Pattern` coordinates, causing AO and normal bakes to overwrite each other and inflating `[UV_B] tot_uv > 1.0`.

- In `_make_lo_game_mesh()`, use `sol.offset = 0.0` (symmetric centered thickness `0.0045` so open-sheet `recalc_face_normals` cannot push `4.5 mm` inward), append 3 temporary materials (`_sol0`, `_sol1`, `_sol2`), set `sol.material_offset = 1` and `sol.material_offset_rim = 2`, apply `Solidify`, copy `f.material_index` into face int layer `_cloth_side` (`0=outer`, `1=inner`, `2=rim`), reset `f.material_index = 0`, and delete the temp materials.
- In `unwrap_subset_atlas(..., keep_cloth_pattern_uv=True)`:
  - Send non-cloth faces **and** rim faces (`_cloth_side == 2`) through `smart_project`.
  - Copy `UV_Pattern` onto `UVMap` at **`0.85×`** for outer faces (`_cloth_side == 0`) and **`0.40× + (1.20, 0.0)`** for inner lining faces (`_cloth_side == 1`).
  - Drops Atlas B `tot_uv` from `1.078` → `0.462` (`46.1%` coverage, zero overlap).
- Ensure `obj` has `_cloth_side` before `bpy.ops.object.join()`, and remove `_cloth_part`, `_cloth_side`, `_micro_kind`, `_seam_prox`, `_hem_prox`, and secondary `UV_Pattern` before GLB export.

## 4. Additive `_UpperClothHi` Normal Baking & Seamless Color Match

- Subdivide a copy of the real upper coat & sleeves (`0.90 <= gy <= 1.42`, excluding gorget, cravat, waistcoat, hands, and wax), pin border loops / `gy >= 1.38`, run a 14-frame `CLOTH` tension pass (`shrink = -0.018`, `bending = 1.1`), sculpt subtle center-back and side-seam grooves, and join into `cloth_hi`.
- Defer `_BakeClothNrm` compositing until **after** `coat_w` is computed:
  - On `cloth_mask` (floating skirts/flaps/cuffs): **replace** `(nx, ny, nz)` with baked `(c_nx, c_ny, c_nz)`.
  - On `(~cloth_mask) & (gy_m >= 0.90)` (preserved upper coat/sleeves): **add** `0.72 * c_nx`, `0.72 * c_ny` weighted by `coat_w`. Missed Cycles `NORMAL` rays emit `(0.5, 0.5, 1.0)` (`c_nx=c_ny=0`), adding zero artifacts while preserving crisp sculpt folds.
- **Seamless waist/cuff color match**: compute `base_olive = np.median(rgb_lin[(coat_w > 0.55) & (gy_m >= 0.92) & (gy_m <= 1.25)], axis=0)` and blend `base_olive * (1.0 + br2_hp * 1.35) * 0.84 + br2_lin * 0.16`.

## 5. Blender 4.0.2 Baking Quirks & Speedups

Without these optimizations, a dual-2048 cloth bake exceeds the ~600s command ceiling (`exit -1`):

| Optimization | Impact |
|---|---|
| `image_to_np()` via `img.pixels.foreach_get(buf)` (never `img.pixels[:]`) | Saves ~250s (avoids 16.78M boxed Python floats per 2048 image × 14 calls) |
| Sparse padded-frontier `inpaint_misses()` (never 16× `np.roll` per pass) | Saves ~120s (avoids 50 MB copies per pass × 12 passes × 13 calls) |
| Bake Cycles AO at `min(tex_sz, args.orm_size)` (`1024×1024`, `16` samples) + `np.repeat` + 2 blur passes | ~6× faster AO bake |
| Bake `_BakeNrm` and `_BakeClothNrm` at `4` samples | ~2× faster normal bakes |
| Dual-atlas WebP quality ladder `(76, 70, 64)` | Skips wasted `q=82` export (>3.5 MB) |
| Bake and review in separate shell calls | Total bake finishes in `~446.8s` |

Additional quirks:
- **No double-gamma in `build_hi_wax_checker`**: Blender `Image.pixels` on sRGB JPEGs already returns sRGB-encoded floats; never apply `**(1.0 / 2.2)`. Use `image_to_np(alb_src)`.
- **Atlas B `poll() failed`**: Always explicitly unhide `target_obj` (`hide_viewport = False`, `hide_render = False`, `hide_set(False)`) at the top of `bake_and_synthesize_atlas()`.
- **Eye beads**: the seats in the script (`((0.030, 1.617, 0.1435), (-0.028, 1.618, 0.1435))`, `r=0.0068`) are **too deep**. In the shipped `wax_servant.glb` both eyes sit 3-4 mm under the facial skin and cannot be seen. On the next bake, find the skin with a ray from the front and seat each sphere so its front breaks the surface between the lids. The review's `buried` check catches this.
- **Sheen**: the glTF exporter writes the sheen tint and drops the weight. The shipped coat therefore carries `0.76` instead of `0.55 x 0.76` and turns chalky in any standard viewer. The script now puts the weight into the tint.
- **Material borders**: assigning materials per face on coarse triangles leaves a sawtooth edge (visible on the shipped gorget, cuffs and boot tops). Cut an edge loop along the border before assigning.
- **Fingers**: voxel remeshing fuses fingers closer together than a few voxels. Check `clay_hand` for a mitten and separate them before the remesh.
- **Ankle buckles**: Cast boot ankle-buckle rays at `z = -0.045, x = ±0.36, dist = 0.30` (rays at `z = +0.02` miss the shaft).
- **Preview material slot**: In `--preview-cloth-only`, assign a distinct olive-emerald `cloth_preview` material to `f[cp_l] > 0` faces so sewn skirts/flaps/cuffs seams pop cleanly in turnaround QA.
- **Fast CLI checks**: Add `[TIME]` phase logs (`cloth_sim`, `atlas_a`, `atlas_b`, `rigging`, `export`) and wrap piped `blender ... | grep` inside `bash -o pipefail -c`.

## 6. Commands

```bash
SRC_GLB=candlelight_test_01/assets/blender_src/wax_servant_trellis2.glb
TEX=candlelight_test_01/sheets/pbr_sources/baked
# preview, 2-3 min: add --preview-cloth-only and drop the --detail options
"$BLENDER" --background --python-exit-code 1 --python candlelight_test_01/tools/blender_rig_ai_enemy.py -- \
  --input "$SRC_GLB" --enemy wax_servant \
  --tex-size 2048 --orm-size 1024 --voxel-size 0.0034 --smooth-factor 0.15 --normal-strength 1.05 \
  --image-format WEBP --max-raw-mb 3.10 --add-wax-details --dual-atlas --cloth-sim \
  --detail-brocade "$TEX/wax_servant_brocade_albedo.jpg" --detail-wax "$TEX/melted_funerary_wax_albedo.jpg" \
  --detail-iron "$TEX/warden_oxidized_iron_albedo.jpg" --detail-leather "$TEX/oxblood_glove_leather_albedo.jpg" \
  --out "$RAW_OUT" --stats-json "$SCR/wax_stats.json"
```

Preview first and look at the clay views: eyes not buried, hands not pulled towards the thighs, skirts flush at the waist, no fins on the cuffs. The bake takes about 445 s on Blender 4.0.2.
