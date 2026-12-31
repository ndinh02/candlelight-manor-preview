# Sheet Bake Reference

How `blender_bake_from_sheet.py` and `register_sheet_views.py` make `wax_servant.glb`. The commands are in SKILL.md.

## 1. Where each thing comes from

| Part | Source |
|---|---|
| Shape, torn hem, cuffs, ruffles, fingers | the original scan, `assets/blender_src/wax_servant_trellis2.glb` |
| Colour, buttons, veins, stitching | sheet 08, wherever one of its views sees the surface |
| Colour where no view sees it (under arms, inside skirts) | the scan's own texture, matched to the sheet colour around it |
| Eye, mouth and cheek hollows | `HOLLOWS` in the script; the scan is too shallow there |
| Wicks, eyes, two lower back buttons | small added pieces (`EYES`, `BACK_PITS`) |
| Bone positions | the shipped GLB, so the 12 clips still fit |

The positions in `HOLLOWS`, `EYES`, `BACK_PITS` and `INSETS` were measured on this servant. Measure them again for another character.

## 2. What went wrong, and the fix

| Fault | Cause | Fix |
|---|---|---|
| Hands matched to the wrong place | feature matching is unreliable on fingers | fixed starting positions for the insets |
| Pale patches between fingers and in the back vent | sheet paper copied onto the model | mask the paper |
| Dark or streaked areas on head, boots, hands | texture islands with holes or folds got crushed | cut islands into discs, split folded ones; the `thin_texels` gate catches it |
| Coat too coarse | extra triangles for the head in both reductions | favour the head in the first reduction only |
| Web between coat and arm | lids closing removed inner walls could be seen | drop lids that have a line of sight |
| Inward faces on torn cloth | smooth normals across a thin edge | hard edges above 95 degrees |

## 3. Tune it in the game, not in Blender

- **Face**: by candlelight colour hardly shows, so the hollows have to be real shape.
- **Wax glow**: `sssWrap` for `wax_skin` is 0.3. At 0.72 the face became a flat orange shape.
- **Coat**: the lantern bleaches it, so the bake darkens the coat to 0.72 and the rest to 0.85.
- **Relief**: strength that looks right in a turnaround is about twice too strong close up.

## 4. Known limits

- The sheet is 1344x756, which caps coat detail. A larger sheet would help more than larger textures.
- In kneeling poses (`death`, `stagger_leg`) the torn front strips spread into thin, stiff spikes.
- Fingertip wax drips from the sheet are not modelled.
- Close up, the lantern still makes the coat paler than the sheet, less than before (`uHandSpot` in `shaders.js`).
