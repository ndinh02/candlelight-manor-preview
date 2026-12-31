# Review & Blind Test Reference

How to tell whether a model is good, and whether a change made it better. The method comes from the "Nobody" and PhotoSkin write-ups at lab.edizegemercan.com; the numbers come from reviewing the models in this repo.

## 1. The review

```bash
python3 candlelight_test_01/tools/review_asset.py <model.glb> --kind enemy|hand|prop --sheet <reference.jpg> [--allow "check=reason"]
```

It takes seconds, decodes meshopt files itself, and writes to `candlelight_test_01/.scratch/review/<model>/`: `compare.jpg` (sheet above, renders below), one PNG per view, and `review.json`. Exit 1 if a check fails.

| Check | Fails when | Seen here |
|---|---|---|
| `floating` | a piece is over 2 mm from the body and crosses nothing | warden's helmet, 55 mm |
| `buried` | a piece sits wholly under another surface | the previous servant's eyes, 3-4 mm deep |
| `zero_area`, `non_manifold` | any | lantern 20, warden 10 |
| `open_edges` | any, on enemies; only reported for hands and props | warden 224 |
| `untextured`, `texture_size` | no base colour image; under 1024 px (512 for props) or not a power of two | lantern, 64 px |
| `uv_overlap` | over 0.5% of a packed atlas is used twice; not measured for tiling UVs | |
| `sheen` | sheen colour above 0.5 | the previous servant's coat, 0.76 |
| `likeness` | never decided by the script | you decide, from `compare.jpg` |

The limits are working values set from these models, not standards. A failing check is a question: fix it, or accept it with a reason.

It does not catch parts that cut through each other, since touching parts normally do. Look for those.

## 2. How to look

- **Clay first.** The `clay_*` views have no colour to hide behind. If the shape is wrong there, stop and fix the shape. "Nobody" lost its first evening to good skin on a bad head.
- **Then `low`, `top` and `head_low`.** That author missed closed nostrils for three days by only looking from the front and side.
- **Then the parts nobody thinks about.** Ears drew 51 of 96 complaints in one of the author's blind tests. Here: wrists, neck joint, hem, boot tops, the back.
- **Name faults by place**: "sawtooth edge along the lower gorget", not "looks a bit off".
- **Trust the sheet only where its views agree.** Generated sheets shift features between angles and invent creases.

## 3. When something looks wrong, check in this order

A blurry, flat or dark area is often not the texture. Two of the author's skin "texture" faults were a lamp that did not turn with the head and a wrong pixel scale.

1. Light and shadow: does the fault move with the light? Is the shadow caster in place?
2. Geometry: overlapping surfaces, flipped faces, buried parts.
3. Scale: texels per metre (`review.json`, `texels_per_m`) and the shader's `uvScale`.
4. Material values: sheen, clearcoat, metalness.
5. Only then the texture itself.

## 4. Blind test: is the new one better?

Numbers can all improve while the model gets worse. One night of measured fixes on "Nobody" lost 25 to 0 against the old version. Before replacing a shipped model:

```bash
python3 candlelight_test_01/tools/review_asset.py <old.glb> --kind enemy --out "$SCR/old"
python3 candlelight_test_01/tools/review_asset.py <new.glb> --kind enemy --out "$SCR/new"
python3 candlelight_test_01/tools/blind_ab.py make "$SCR/old" "$SCR/new" "$SCR/ab" --sheet <reference.jpg>
# give "$SCR/ab/prompt.txt" to a fresh agent, save its JSON reply as answers.json
python3 candlelight_test_01/tools/blind_ab.py score "$SCR/ab" answers.json
```

- The judge must start fresh: no diff, no stats, no project notes, and never the `.key.json`. A judge that has seen the notes is not blind.
- Use a judge that did not build the model, and preferably two from different model families.
- Do not write your own view of the change into the prompt.
- If the old one wins overall, do not ship. If it wins on some views, keep the old version of those parts.
- Fewer than 8 decided pairs proves nothing.

Result for `wax_servant`, sheet bake against the older cloth-sim version, two judges from different model families: new 24, old 2. The judges still disliked the soft face without colour, the missing drips on the fingertips and the stiff, flat-edged drips on the shoulders. This compared still pictures only, before the leg, collar and candle fixes.

## 5. Compare two versions in the engine

- Judge contrast on the final picture, after grading and grain, not on the material.
- Take pictures at several moments of a clip or flicker, and again after the last edit.
- Measure frame rate against an empty page on the same machine.
- Watch the first time something appears: a new shader compiles then, and the game can hitch.

## 6. Left out on purpose

PhotoSkin also stores surfaces as code instead of images. Not useful here: it skips skinned meshes, and `wax_servant.glb` is already over 2 MB with its clips.
