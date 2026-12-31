# Motion and Moving Cloth

For body clips and coats. The first `wax_servant` clips had 2 to 7 typed poses each: he slid about 60 cm per step, and his coat was glued to his thighs. The user called that terrible, and it passed every model check. **Film the clips; numbers about the mesh say nothing about motion.**

## Order of work

1. **Record, don't type, anything a person does for more than a second**: walking, running, standing. Type only short actions no recording has.
2. Bake with coat bones (`blender_bake_from_sheet.py` adds them), then build the clips, attach, measure and film:
   ```bash
   T=candlelight_test_01/tools  SCR=candlelight_test_01/.scratch
   node $T/build_enemy_clips.mjs wax --rig <baked.glb> --mocap $SCR/mocap_100style --out $SCR/clips/wax_clips.glb
   node $T/attach_enemy_clips.mjs wax_servant --raw <baked.glb> --donor $SCR/clips/wax_clips.glb --out $SCR/wax_servant.glb
   node $T/wire_glb_ao.mjs $SCR/wax_servant.glb
   node $T/review_motion.mjs $SCR/wax_servant.glb        # every check must pass
   node $T/film_enemy.mjs $SCR/wax_servant.glb /tmp/f.jpg 'side|8|2|3|idle,1|walk,2.2,.78,.2' 'hipback|8|2|3|idle,1|chase,2.2,1.65,.2'
   ```
3. Look at every clip from the side and front, and at the coat from `hip`, `hipback` and, for a body on the floor, `top`.

The first word of `build_enemy_clips.mjs` picks `tools/clips/<name>.mjs` (`wax`, `vesper`), and `review_motion.mjs` finds the enemy's speeds by the same prefix. A new enemy needs a new file there, not a new tool.

`test_retarget_bvh.mjs`, `test_coat_sim.mjs` and `test_footwork.mjs` (all in `$T`) test the libraries.

## Recorded motion

- Source: [The 100STYLE Dataset - Ian Mason](https://zenodo.org/records/8127870), CC BY 4.0. Credit it in `assets/PROVENANCE.md`. Ask the user before downloading. The recordings stay in `.scratch/`, out of git: without them the clips can still be taken from the shipped GLB.
- `*_ID` files are only standing still. `Punch_ID` has no punch in it.
- `recorded` in `tools/clips/<name>.mjs` names file, start and length of each loop. A good loop is straight (turn under 3°), its first and last pose differ by a few centimetres, and its speed is within about 20% of the game's. The clip is then sped up to the speed in `archetypes.js`, so feet and floor agree. After changing a speed there, rebuild the clips.
- Feet: pin the ball of the foot for as long as it bears weight and let the correction fade over the whole swing. Switching foot IK on and off in one frame made the knees snap at 1900°/s.
- No recording has the arms you want? `hold` bends bones towards a pose and keeps a share of the recording, so the hands still sway. The stalker's groping arms are made that way.
- **A knee faster than about 600°/s is a fault in the conversion, not in the recording.** The step is longer than the game's legs, so the leg is pulled straight and snaps. Measure the knee in the `.bvh` before touching a limit: the stalker's was 310°/s recorded and 834°/s in the clip. `sink` lowers the hips a few centimetres (0.03 m was enough; 0.04 pushed a toe through the floor).
- A body with recorded walking must not have an entry in `GAIT_STYLES` (`bodyKit.js`), or the calculated gait of a healthy person replaces its clips.
- Set `stepFor` and `stepForChase` to the step lengths the clip tool prints, or the sound of the steps drifts off.

## Posed actions

- Give each bone its own delay. When he acts, the hips start and the hand ends; when he is hit, it runs the other way from the head.
- Hips start to unwind before the windup ends, while the arm is still going back.
- Feet are places on the floor and stay there. Knees, toes and hands may not go below it: the tool lifts the body instead.

## In the game, on top of the clips

`footwork.js` runs after the clip, for bodies with `footwork: true`:
- The body leans into starts, stops and turns, on a spring. Lean follows acceleration, not speed.
- When he stands or turns on the spot, planted feet stay where they are and step round one at a time. Without this he spins like a statue.
- The head look in `bodyKit.js` aims the face itself, not the head bone. The clips bow his head, so aiming the bone made him stare at the floor.

## Check that no bone is rolled

A bone aimed with one axis flipped points the right way and still wrings its skin by 180°. Thighs and shins were like that in all 12 clips: joints, feet and speeds were right, 51 checks passed, and the trouser legs looked pinched. It was blamed on weights first. `review_motion.mjs` now measures the roll of each limb bone about its own length (`limb roll`). When a limb looks pinched, check roll before weights.

## The coat

- 8 chains of 4 bones (`coat_<chain>_<joint>`), hung from the hips. No clip has them; `coatSim.js` moves them after the clip, the flinch and the ragdoll. `validate_assets.mjs` counts them apart from the 32 body bones.
- The skirt has to be cut free from the breeches in the mesh, or a web stretches between them.
- **Weights at the waist decide whether it looks like cloth.** Automatic weights gave the thighs up to 55% of the waist and the hand a hold on the pocket flaps: the coat pinched like a lampshade and tore when an arm went up. `weight_waist` fixes both. `film_enemy.mjs --rigid` tells the two apart: what stays wrong without the simulation is a weight or mesh fault.
- `weight_legs` gives each breeches leg to its own side only. `weight_shells` keeps the iron and candles rigid on the chest, and gives the inside of a thin garment the weights of the outside; with different weights the lining pokes through.
- Pushing the lining deeper to hide it was tried and dropped: it turned triangles inside out.
- Chains are lines, cloth is not. Each panel must be kept on its own side of its leg, or tails slip between the thighs of a body on the floor.

## Which limits are measured

In `review_motion.mjs` the joint speed limits for walk and run come from the servant's clips. When another enemy breaks one, find the cause before raising it. Those for posed actions are a choice. Slip is how far the ball of the foot gets from where it landed.
