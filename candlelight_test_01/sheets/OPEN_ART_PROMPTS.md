# Open prompts for Gemini Neon and Banana Pro 3

What the code cannot make for itself. Everything below has a stand-in built in code, so the game runs without it; a file that
appears under the given name is picked up at the next load, with no code change unless the entry says so.

The long modelling checklists for sheets 06 to 09 are in [`BANANA_PRO_3_PROMPTS.md`](BANANA_PRO_3_PROMPTS.md). This list holds what came up
while Prompts 2 to 9 were built: exact file names, node names and sizes that the engine looks for.

## Rules for every model

- 1 unit = 1 m, Y up, glTF binary, tangents on, **normals recalculated outside** (the hare that is in the repo has 278 triangles wound inwards; the loader repairs them and says so in the console).
- No Draco. Raw files go through `tools/compress_assets.sh`, then `tools/validate_assets.mjs`.
- One ORM texture per material: R occlusion, G roughness, B metalness.
- Nothing may glow blue, nothing may look modern.

## 1. Models the engine already asks for (Blender, from the turnaround sheets)

| File under `assets/models/` | From sheet | What it must contain | Budget |
|---|---|---|---|
| `viewmodel/fp_hand_rig.glb` | 07 | right hand, the 25 bones that `engine/src/fpRig.js` lists, incl. `socket_prop`, `prop_part_a`, `prop_part_b`; own clips by the same names replace ours, missing ones are filled in | 12k tris |
| `viewmodel/revolver_webley.glb` | 07 | nodes `part_a` (barrel, tips about the hinge), `part_b` (cylinder, inside `part_a`), `hammer`, `muzzle`, `round_0` to `round_5`; same origin as `engine/src/weaponModels.js` | 14k tris |
| `viewmodel/bullseye_lantern.glb` | 06 | node `shutter`, turning about the drum's upright axis; stands on y = 0, lens towards +X | 9k tris |
| `enemies/wax_servant.glb` | 08 | one skinned mesh, the 17 bones named in `engine/src/ai/bodyKit.js`, facing +Z; clips `wax_idle`, `wax_walk` … exactly as `waxPlaceholder.js` names them | 24k tris |
| `enemies/vesper_stalker.glb` | new, 2.1 | same bones, clips `vesper_*` as in `vesperPlaceholder.js` | 24k tris |
| `enemies/wing_warden.glb` | new, 2.2 | same bones, clips `warden_*` as in `wardenPlaceholder.js` | 24k tris |
| `props/obj_09_leaping_hare.glb` | | the same hare with its winding corrected | as it is |

Not asked for yet (a loader line is needed): coach gun, percussion pistol, clock movement, heliostat, bells, reliquary.

## 2. Banana Pro 3: turnaround sheets

Common tail for each: `Four strictly orthographic views on one horizontal line (front, left side, back, three-quarter), flat neutral studio light, solid #808080 background, no cast shadows, no text, no labels, photographic material detail, 16:9, highest resolution.`

**2.1 `sheets/10_vesper_stalker_turnaround.jpg`**
```text
A 19th-century choir nun of a decayed Venetian palazzo, seen as a character modeling turnaround in a neutral A-pose. Tall and gaunt, 1.78 m, long neck bent forward, very long forearms and thin fingers. A threadbare plum-black habit of heavy wool with damp salt-stained hems, a torn dark veil that hides the brow, bare bloodless feet. Skin like old tallow, cracked at the joints. Two milk-white cataract eyes, large and wide open, the only bright thing on the figure. No blood, no gore, no weapons, no religious lettering.
```

**2.2 `sheets/11_wing_warden_turnaround.jpg`**
```text
The majordomo of a Venetian palazzo turned jailer, character modeling turnaround in a neutral A-pose. Massive, 2.05 m, sloping shoulders. An oxblood tailcoat livery gone stiff with candle wax, a blackened riveted iron breastplate over it, iron pauldrons, a closed iron helm with one narrow horizontal visor slit, a ring of keys at the belt, and a cast bronze hand bell the size of a head carried in the right fist like a mace. Leather gauntlets, buckled boots. Aged iron, tarnished bronze, worn wool. No glow in the visor, no fantasy spikes.
```

**2.3 `sheets/12_coach_gun_and_pistol_turnaround.jpg`**
```text
Two antique firearms as modeling references. Top row: a short double-barrelled 12-gauge coach gun, English, 1880s, exposed hammers, heat-blued Damascus barrels 0.46 m long, walnut stock with worn chequering, shown closed and broken open. Bottom row: a single-shot .50 percussion pocket pistol, 1840s, browned octagonal barrel, engraved lock, bag-shaped walnut grip with a silver cap.
```

**2.4 `sheets/13_wing3_rooms_moodboard.jpg`**
```text
A 2x2 moodboard of three rooms in one abandoned Venetian palazzo at night, eye-level 35 mm photographs. Top left: a stone rotunda with a tall wrought-iron clock movement, bronze gears and hanging weights, two iron braziers. Top right: the same rotunda looking down at a stepped limestone floor ring. Bottom left: a wrought-iron glasshouse, half the panes gone, kentia palms in terracotta, a drained black basalt basin, cold moonlight through glazing bars, three hanging bells of different metals. Bottom right: a small vaulted reliquary with a closed tabernacle, three votive candles and a brass heliostat mirror on a stand. No people.
```

## 3. Banana Pro 3: tileable albedos (save to `textures/albedo/<name>.jpg`, then `tools/derive_pbr_maps.py`)

Wing 2 and 3 borrow the Wing 1 textures with a tint. These would end the borrowing, most visible first.
Common tail: `Seamless tileable texture, straight-on orthographic, perfectly even light, no shadows, no vignette, no text, 1:1, 2048 px.`

| Name | Stands in now | Prompt |
|---|---|---|
| `wet_basalt_flagstone` | tinted limestone in the glasshouse basin | `Large black basalt flagstones, damp, thin moss in the mortar joints, faint lime scale tide marks.` |
| `cloister_ashlar_soot` | tinted limestone in the cloister | `Coarse grey limestone ashlar blocks 40 by 25 cm, soot-stained, chipped arrises, dry mortar.` |
| `blackened_iron_plate` | flat colour on the warden's armour | `Hand-hammered wrought iron plate, blackened with oil, brown rust in the hollows, bright worn high points.` |
| `heat_blued_steel` | flat colour on the guns | `Polished antique gun steel, deep midnight blue bluing worn to grey along fine parallel polishing lines.` |
| `wool_livery_oxblood` | tinted velvet on the warden | `Heavy felted oxblood wool broadcloth, fulled surface, faint moth wear, spots of old candle wax.` |
| `tallow_skin` | tinted beeswax on the stalker | `Pale translucent tallow-like skin, fine cracks, faint grey-violet veins under the surface, no hair.` |

## 4. Gemini Neon: jobs that need a tool or ear this session did not have

```text
Repository ndinh02/candlelight-manor-preview, folder candlelight_test_01. Read bible/03_tech_and_asset_pipeline.md and assets/README.md first.

1. textures/ holds 89 MB of raw JPG and PNG, which the build shrinks to small JPG and WebP copies; engine/dist is about 40 MB against a budget of 35 MB, and the maps still fill graphics memory uncompressed. Install KTX-Software and
   run tools/compress_assets.sh (ETC1S albedo, UASTC normal and ORM). Then teach loadTextureSet in engine/src/main.js to prefer
   assets/textures/ktx2/<name>_{albedo,normal,orm}.ktx2 and to fall back to textures/. Do not change material_manifest.json. The albedo
   is decoded in the shader with a 2.2 power while a KTX2 file is an sRGB texture: patchManorPhysicalMaterial already tells them apart by
   colorSpace, the ShaderMaterials (createOrmoluMetalMaterial, createMeltedBeeswaxMaterial) do not.

2. audio/starter/ is synthesised. Replace it by recordings or better synthesis, event by event, under the same names (audio/README.md lists
   them). Most wanted: revolver-fire, the three enemies' voices, clock-toll, bell-bronze, hearth and wind beds.

3. On a computer with a real graphics card open the game at 1920x1080 in ?mode=full and measure frame time in zone_a, zone_h, and in
   zone_e with four servants in view. The budget is 16.6 ms. All checks so far ran on a software renderer, which says nothing about speed.
   First things to turn down if it is too slow: the 32-candle loop in manorRoomDirect, the second GI lookup in roomReflection, the decal
   shader's four parallax steps.
```
