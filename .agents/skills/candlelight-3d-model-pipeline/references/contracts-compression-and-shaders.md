# GLB Contracts, Compression, WebGL2 Shaders & QA Reference

## 1. Asset Budgets & Contracts

| Asset Kind | Hard Limits | Required Structure |
|---|---|---|
| **Enemy (`--kind enemy`)** | `< 24,000` tris (`< 23,800` bake target), `<= 2.40 MB` packaged GLB, `<= 5` materials (4 standard: `wax_skin`, `corroded_iron`, `brocade_coat`, `worn_leather`) | `21` bones (17 core humanoid + collar/toe), `12` clips (`idle`, `walk`, `chase`, `investigate`, `attack_windup`, `attack_strike`, `stagger_head`, `stagger_leg`, `open_door`, `death`, `down_loop`, plus `kneel_loop` for warden or `blind_recoil` otherwise), `boundary=0`, `non_manifold=0`, `inward 0/<tris>`, `fixed_residual=0` |
| **FP Hand (`--kind hand`)** | Rigged viewmodel budget | `25` bones (`rig_root`..`pinky_03`, `socket_prop`, `prop_part_a/b`, `prop_hammer`, `socket_fx`), 8 core clips (`fp_idle_empty`, `fp_revolver_draw`, `fp_revolver_idle`, `fp_revolver_fire_hip`, `fp_revolver_reload_open/shell/close`, `fp_shove_parry`) |
| **Runtime / `dist/`** | `TOTAL dist/ < 55.00 MB`, `four - one < 60` draw calls, hall `<= 180` draw calls | `0` console/page/HTTP errors across `enemies` (`18/18`), `wing1` (`5/5`), `techstack` (`8/8`) |

Reference verified baseline (`wax_servant.glb`, commit `a8c9d3f`): `2.36 MB` (`2420.3 KB`), `22,224` tris, `4` prims, `4` mats (`4` AO wired), `12` tex (`2048×2048` baseColor/normal, `1024×1024` ORM), `12` clips, `inward 0/22224`, `EXT_meshopt_compression`, `dist/ 43.22 MB`, `enemies` `one=152 / four=167` (`+15` draw calls, `2.46 ms`), hall `141` draw calls.

## 2. Clip Transfer, Attribute Packing & `EXT_meshopt_compression`

`candlelight_test_01/tools/attach_enemy_clips.mjs`:
- **Cross-primitive uniform types**: Three.js `mergeGeometries` (used in `bodyKit.js`) requires identical attribute/index `componentType` across all primitives of a multi-material mesh. Normalize `TEXCOORD_0` and `indices` `componentType` uniformly across primitives before writing.
- **Core attribute packing** (`~-421 KB` on `wax_servant`): compact `WEIGHTS_0` to `uint8` and `TEXCOORD_0` to `uint16`.
- **`EXT_meshopt_compression`** (`~-494 KB` on `wax_servant`): uses `engine/node_modules/meshoptimizer/meshopt_encoder.js` with `filter: 'NONE'` and `buffers[1]` fallback when compressing mesh bufferViews.
- **AO wiring** (`candlelight_test_01/tools/wire_glb_ao.mjs`): sets `mat.occlusionTexture = { index: metallicRoughnessTexture.index, strength: 0.85 }` (preserving `texCoord`) on every packed ORM material at zero extra byte cost.
- **Contract validation** (`candlelight_test_01/tools/validate_glb_contract.mjs`): async + lazy `MeshoptDecoder` decoding (`engine/node_modules/meshoptimizer/meshopt_decoder.mjs`) so winding checks inspect real decompressed geometry (`inward 0/<tris>`).

## 3. RE4-Remake-in-WebGL2 Shader & Shadow Stack

- **Procedural micro-detail (`candlelight_test_01/engine/src/shaders.js`)**:
  - Cached mipmapped `256×256` RGBA `DataTexture` presets:
    - `wax_skin`: `{ uvScale: 14.0, strength: 0.36, roughMod: 0.12, aoMod: 0.16 }` (fine pores + cooled wax crackle)
    - `fabric`: `{ uvScale: 42.0, strength: 0.48, roughMod: 0.12, aoMod: 0.14 }` (woven brocade)
    - `metal` / `leather`: matched bump, roughness, and AO modulation with distance fade (`1.2–6.5 m`).
- **Per-material dispatch (`candlelight_test_01/engine/src/main.js`)**:
  - `enemyMaterialOpts(mat)` maps material names (`wax_skin` -> `{ sssWrap: 0.72, detail: 'wax_skin' }`, `brocade_coat` -> `{ detail: 'fabric' }`, plus `corroded_iron` and `worn_leather`).
- **Live skinned silhouette shadows**:
  - `createShadowDepthMaterial()` in `shaders.js` includes `#ifdef USE_SKINNING` vertex skinning.
  - `bodyKit.js` exposes `shadow.mesh` on `fromFile()`.
  - `main.js` clones live `SkinnedMesh` shadow casters into `skinnedShadows` inside `handShadowScene` → `shadowSpotAtlas`.
- **Candle flame / socket offsets**:
  - Update `GLB_TAPER_OFFSETS` in `candlelight_test_01/engine/src/ai/waxPlaceholder.js` whenever `rig_stats_re4.json` reports any wick tip drifting `> 1 mm` (and ensure `MAX_TAPERS` matches).

## 4. Playwright Verification & 6-Shot Capture

Always run verification against the freshly built `candlelight_test_01/engine/dist/` using an ephemeral `127.0.0.1` server torn down via `trap`, with SwiftShader Chromium env vars:

```bash
bash -o pipefail -c '
PORT=4189
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory candlelight_test_01/engine/dist >/dev/null 2>&1 &
SRV_PID=$!
trap "kill $SRV_PID 2>/dev/null || true; wait $SRV_PID 2>/dev/null || true" EXIT
sleep 1
NODE_PATH="$PW_MODULES" PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
  node candlelight_test_01/tools/verify_engine.mjs "http://127.0.0.1:${PORT}/" enemies,techstack,wing1
'
```

Note: `enemies` takes ~240s, `wing1` ~114s, `techstack` ~58s under SwiftShader; do not run two Chromium instances concurrently.

### Required 6-Shot Visual QA Checklist
Capture and visually inspect all 6 views (verify `ERRORS 0 []`):
1. **`front`**: full silhouette, seamless upper-coat-to-skirt olive brocade color, cutaway framing waistcoat/breeches, boots seated on floor.
2. **`head_closeup`**: zero dark cheek dot, symmetric recessed eyes behind brow ridge, all flames seated on charred wicks, oxidized iron gorget rivets & cross-pins, antique cravat pleats.
3. **`hand_detail`**: sculpted fingers & dripping wax icicles, linen wrist ruffle, turned-back cuff clearance, hip pocket flap, micro-weave grain.
4. **`shadow`**: looming skinned silhouette shadow on the wall matching animated pose and candle crown horns.
5. **`walk`**: mid-stride swinging coat skirts tracking thighs cleanly with zero breeches poke-through.
6. **`back`**: flush waist seam, draped cloth tails, open center-back vent slit, zero blotchy AO.

## 5. Pre-Commit Hygiene
- Remove `candlelight_test_01/tools/__pycache__/` before checking `git status --short`.
- Confirm untouched enemy GLBs (`vesper_stalker.glb`, `wing_warden.glb`) and prop assets have no unintended diffs.
- Stage only the intended files and commit only when requested.
