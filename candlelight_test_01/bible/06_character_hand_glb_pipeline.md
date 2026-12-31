# 06 — Character, Mob & First-Person Hand GLB Pipeline

> **Current runbook:** `.agents/skills/candlelight-3d-model-pipeline/`. Where budgets or steps differ, the skill and the validators win.

> **Goal:** Replace procedural tube/sphere placeholder meshes (`fpRig.js` fallback glove and `tools/generate_enemy_glbs.mjs`) with sculpted, motion-captured, high-detail 18th/19th-century European palazzo models matching *Resident Evil 4 Remake* / *Resident Evil Village* visual quality — while keeping the total `dist/` bundle under `35 MB` and `enemies four` under `180` draw calls.

Both loaders already auto-swap drop-in `.glb` exports with zero JS changes once bones and clip names match the contract below:
- **Player hand:** `candlelight_test_01/assets/models/viewmodel/fp_hand_rig.glb` (`createFpRig` in `engine/src/fpRig.js`)
- **Enemies:** `candlelight_test_01/assets/models/enemies/{wax_servant,vesper_stalker,wing_warden}.glb` (`bodyKit.fromFile` in `engine/src/ai/bodyKit.js`)

---

## 1. Existing Reference Turnaround Sheets

| Asset | Turnaround Sheet | Status |
| :--- | :--- | :--- |
| Bull's-eye Lantern | `sheets/06_bullseye_lantern_turnaround.jpg` | Ready |
| Gloved Hands + Webley Revolver | `sheets/07_gloved_hands_revolver_turnaround.jpg` | Ready (see extra orthographic hand prompt below) |
| Wax-Bound Servant | `sheets/08_wax_servant_enemy_turnaround.jpg` | Ready |
| Vesper Stalker | `sheets/10_vesper_stalker_turnaround.jpg` | Ready (generated Dec 27) |
| Wing Warden | `sheets/11_wing_warden_turnaround.jpg` | Ready (generated Dec 27) |

### Extra Prompt for Clean Image-to-3D First-Person Hand (`Banana Pro 3`)
```text
Orthographic product turnaround sheet on flat neutral mid-grey background (#6e6e6e),
three views side-by-side: dorsal (back of hand), palmar (palm side), and lateral profile.
Single right human forearm and hand extending to mid-forearm, fingers relaxed slightly
apart in neutral open rigging pose. Wearing fitted 19th-century dark oxblood-brown
kidskin leather gentleman's driving glove with fine saddle stitching along knuckles,
subtle leather grain and wear highlights across finger joints, emerging from a pleated
aged ecru linen shirt cuff with small horn button and dark charcoal tailored wool coat
sleeve. Photorealistic PBR fabric weave, even overcast studio lighting, zero cast shadows,
clean silhouette separation for 3D reconstruction. No text, no labels, no props, no gun.
```

---

## 2. End-to-End Pipeline

```text
Banana Pro 3 Turnaround Sheet (10/11/08 + Hand)
        │
        ▼
Image-to-3D (Tripo P2.0 Smart Mesh / Meshy / Hunyuan3D 2 / TRELLIS.2)
        │  export high-detail + low-poly mesh w/ baked 2K PBR maps
        ▼
Blender 4.x Cleanup & Retopo
  • Target tris: Enemies 12,000–20,000 (strictly 6,000–24,000 for verify_engine.mjs)
  • Target tris: fp_hand_rig 4,500–8,500
  • Apply Scale/Rotation (1 unit = 1 m, +Z forward for enemies, -Z forward for hand)
  • Ensure outward-facing normals (Mesh -> Normals -> Recalculate Outside)
  • Keep <= 4 material slots per enemy (share albedo/normal/ORM atlases)
        │
        ▼
Rigging & Mocap Animation
  • Enemies: Upload FBX/OBJ to Adobe Mixamo (free), auto-rig, download horror
    shamble / walk / chase / swipe / stagger / kneel / death FBX clips,
    then run the Mixamo -> Manor rename script below in Blender!
  • Player Hand: Skin to the 25-bone rig below in Blender (or adapt Rigify hand),
    author/bake clips matching CLIP_NAMES.
        │
        ▼
Export glTF Binary (.glb) -> Compress with @gltf-transform/cli + toktx
        │
        ▼
Verify in 1 second:
  node candlelight_test_01/tools/validate_glb_contract.mjs <path-to.glb>
```

---

## 3. Exact Bone & Clip Contracts

### A. Enemy Skeletons (`wax_servant`, `vesper_stalker`, `wing_warden`)
- **World space:** Bind pose standing upright on `y = 0`, facing **`+Z`**, right-handed Y-up (`1 unit = 1 m`).
- **Required 17 bone names** (must exist verbatim; `head` is checked by `bodyKit.fromFile`, all 17 are used by `zones()`, `shadow` capsules, `applyHitImpulse()`, and Rapier ragdolls):
  ```
  hips, spine, chest, neck, head,
  upper_arm_l, forearm_l, hand_l,
  upper_arm_r, forearm_r, hand_r,
  thigh_l, shin_l, foot_l,
  thigh_r, shin_r, foot_r
  ```
- **Required 12 animation clips** (may be unprefixed `idle` or prefixed `wax_idle` / `vesper_idle` / `warden_idle`):
  ```
  Shared (11): idle, walk, chase, investigate,
               attack_windup, attack_strike,
               stagger_head, stagger_leg,
               open_door, death, down_loop
  Archetype (1): blind_recoil (wax_servant, vesper_stalker) | kneel_loop (wing_warden)
  ```
- **Optional Wing Warden hit zone:** Align `head` at `~1.95 m` (`visor` proxy derives from `head`/`neck` in `wardenPlaceholder.js`).
- **Triangle budget:** `6,000 <= tris <= 24,000` (sweet spot: `12,000–18,000`).
- **Draw-call budget:** Max `<= 4` primitives/materials per enemy (ideally `1–3` baked atlases).

### B. First-Person Hand Rig (`fp_hand_rig.glb`)
- **Rig space:** Origin at wrist, fingers pointing along **`-Z`**, right palm facing **`-X`**, up is **`+Y`**.
- **Required 25 bone names** (`fpRig.js:21–38`; missing even one falls back to the built-in glove!):
  ```
  rig_root, sleeve_upper, forearm_twist, cuff_linen, hand_wrist,
  thumb_01, thumb_02, thumb_03,
  index_01, index_02, index_03,
  middle_01, middle_02, middle_03,
  ring_01, ring_02, ring_03,
  pinky_01, pinky_02, pinky_03,
  socket_prop, prop_part_a, prop_part_b, prop_hammer, socket_fx
  ```
- **Animation clips** (`fpRig.js` auto-fills any missing clips from the built-in set, so you can upgrade them incrementally!):
  - Lights: `fp_idle_empty`, `fp_candle_{draw,idle,holster}`, `fp_lantern_{draw,idle,holster}`, `fp_bullseye_{draw,idle,holster}`
  - Guns (`revolver`, `coach`, `percussion`): `fp_<gun>_{draw,idle,ads_loop,holster,trigger,fire_hip,fire_ads,fire_dry,reload_open,reload_shell,reload_close,inspect,feed}`
  - Left hand / parry: `fp_guard_loop`, `fp_floor_brace`, `fp_shove_parry`, `fp_shove_connect`
- **Triangle budget:** `3,500–10,000` tris (`1K` leather + linen + wool PBR maps).

---

## 4. Blender Python Script: Mixamo → Manor Bone Rename

Run inside Blender **Scripting** tab after importing a Mixamo-rigged character:

```python
import bpy

MIXAMO_TO_MANOR = {
    "mixamorig:Hips": "hips",
    "mixamorig:Spine": "spine",
    "mixamorig:Spine2": "chest",   # or Spine1 if Spine2 absent
    "mixamorig:Neck": "neck",
    "mixamorig:Head": "head",
    "mixamorig:LeftArm": "upper_arm_l",
    "mixamorig:LeftForeArm": "forearm_l",
    "mixamorig:LeftHand": "hand_l",
    "mixamorig:RightArm": "upper_arm_r",
    "mixamorig:RightForeArm": "forearm_r",
    "mixamorig:RightHand": "hand_r",
    "mixamorig:LeftUpLeg": "thigh_l",
    "mixamorig:LeftLeg": "shin_l",
    "mixamorig:LeftFoot": "foot_l",
    "mixamorig:RightUpLeg": "thigh_r",
    "mixamorig:RightLeg": "shin_r",
    "mixamorig:RightFoot": "foot_r",
}

arm = next((o for o in bpy.context.selected_objects if o.type == "ARMATURE"), None)
if not arm:
    raise RuntimeError("Select the Mixamo armature first.")

# Rename bones and strip prefix inside animation fcurve data_paths
for bone in arm.data.bones:
    if bone.name in MIXAMO_TO_MANOR:
        bone.name = MIXAMO_TO_MANOR[bone.name]

for action in bpy.data.actions:
    for fc in action.fcurves:
        for old, new in MIXAMO_TO_MANOR.items():
            key = f'pose.bones["{old}"]'
            if key in fc.data_path:
                fc.data_path = fc.data_path.replace(key, f'pose.bones["{new}"]')

# Also remap vertex groups on child meshes
for obj in bpy.data.objects:
    if obj.type == "MESH":
        for vg in obj.vertex_groups:
            if vg.name in MIXAMO_TO_MANOR:
                vg.name = MIXAMO_TO_MANOR[vg.name]

print("Renamed Mixamo rig to Candlelight Manor contract.")
```

> **Tip:** Before exporting `.glb`, make sure `File -> Export -> glTF 2.0`:
> - Format: **glTF Binary (`.glb`)**
> - Include: Selected Objects (Armature + Mesh)
> - Transform: **`+Y Up`** checked
> - Animation: **Animations** + **NLA Tracks** checked, **Always Sample Animations** checked
> - Leave **Compression** OFF in Blender; apply Meshopt + KTX2 cleanly in the step below.

---

## 5. Web Compression (`@gltf-transform/cli` + `toktx`)

Install once on your local workstation (with KTX-Software `toktx` on `PATH`):
```bash
npm install -g @gltf-transform/cli
```

Compress an exported enemy or hand `.glb` (`~70–85%` smaller with near-lossless normals):
```bash
# Resize PBR textures to 1024px (2048px optional for Wing Warden), encode KTX2, apply Meshopt
gltf-transform optimize input.glb output.glb \
  --texture-compress ktx2 \
  --texture-size 1024 \
  --compress meshopt \
  --weld \
  --prune \
  --dedup

# Optional: use higher-quality UASTC strictly for normal maps while keeping ETC1S for albedo/ORM
gltf-transform uastc output.glb output.glb --slots normalTexture --level 2
```

Then validate against our engine contract:
```bash
node candlelight_test_01/tools/validate_glb_contract.mjs output.glb --kind enemy
# or for the first-person hand:
node candlelight_test_01/tools/validate_glb_contract.mjs fp_hand_rig.glb --kind hand
```

Drop passing files directly into:
- `candlelight_test_01/assets/models/viewmodel/fp_hand_rig.glb`
- `candlelight_test_01/assets/models/enemies/wax_servant.glb`
- `candlelight_test_01/assets/models/enemies/vesper_stalker.glb`
- `candlelight_test_01/assets/models/enemies/wing_warden.glb`
