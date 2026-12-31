# Hands and Grips Reference

A hand has two jobs: look like the sheet, and hold things the way a person does. A perfect glove with a wrong grip still reads as fake, so judge both.

## 1. Rig facts

- Right hand: wrist at the origin, straight fingers to -Z, thumb side +Y, palm to -X, back of the hand +X. Metres. The left is its mirror.
- 25 bones; names and rest positions in `engine/src/fpRig.js` (`BONES`) and `tools/blender_build_fp_hands.py` must stay equal.
- Where things live:

| What | Where |
|---|---|
| Finger and thumb angles (`POSES`) and clips (`CLIPS`) | `engine/src/fpRig.js` |
| Where the palm sits on each held thing, and the elbow direction (`GRIPS`) | `engine/src/combat.js` |
| The left hand under the coach gun (`FOREND`), feeding rounds, the shove (`poseLeft`) | `engine/src/combat.js` |
| Where a held thing rests on screen, its lag and swing | `updateViewmodel` in `engine/src/main.js`, `VIEWMODEL` in `engine/src/feel.js` |

- `setSocketWorld` puts the palm socket on the object. It knows nothing about fingers, so nothing stops a finger from missing the object or passing through it.
- It solves the arm **at rest**, then lets the clip move the arm on top. If the clip's arm is still in place while it solves, the last correction cancels recoil, draw, reload and shove, and only the fingers move. That bug was in the game for a while and nobody saw it in still pictures.

## 2. Building the glove

- Keep glove, bare wrist, cuff and sleeve as separate shells with real gaps. The gap is what reads as clothing.
- Sheet landmarks (seams, pintucks, holes, pads) drive relief, colour and outline from **one** table, so they stay on top of each other.
- Triangulate faces with five or more corners before export. One such face and Blender leaves the tangents out of the whole mesh.
- Bake the right hand only. The left mirrors the shape, keeps the UVs and takes the right hand's materials by name.
- Test the skin in a closed fist, not only flat: folds and stretched pixels only show there.

## 3. Light on a hand

- A hand is centimetres from the flame. Light tuned for walls burns it out and dark leather turns the colour of skin. The viewmodel shader rolls the held light off for this reason.
- Glow-through (`sssWrap`) belongs on skin and wax only. On leather it adds orange light that ignores the leather's own colour.
- Roll off the *light*, not the finished colour. Rolling off the colour lifts dark wool to the same pale value as linen, with a hard edge where the light begins.
- Rough cloth gets almost no highlight from a held flame. With one it looks like oilcloth.
- Judge with every held light, not only with the lamp that happens to be on.

## 4. Which grasp for which thing

Numbers marked (E) are estimates, not measurements. Start from them and trust the picture.

| Thing | Grasp | Thumb | Forearm |
|---|---|---|---|
| Chamberstick | first finger through the ring, second under the pan, the rest rolled in | flat on top of the ring | from below, pan level |
| Hurricane lantern | a fist round the bail, bail along the knuckles; it hangs and swings | closes the fist from below | from below, clear of the hot glass |
| Bull's-eye lantern | three fingers through the rear wire handles, never round the hot drum | on top of the handles | nearly straight behind |
| Revolver, pistol | web high on the butt, three fingers stacked round it, first finger straight along the frame until it is time to fire | along the left side | straight behind the barrel |
| Coach gun | right hand as above; left palm under the fore-end, fingers up the far side | left: up the near side | left: from low on the left |

What makes a hand look alive or fake:

- The end joint bends about 0.7 times as much as the middle one. A straight tip on a bent finger looks broken.
- At rest the fingers curl more from first to little: about 25/35/15 degrees to 40/50/30 (E).
- Wrist: about 20 to 30 degrees back in a strong grip, and as a whole under about 30 off the forearm in this game (E).
- Fingers touch within about 1 mm and sink in no more than 1 to 2 mm (E). Leather gives a little, brass does not.
- Fingers close and open 20 to 50 ms apart (E). All at once looks like a machine.
- Before a pull or shove the hand moves back first, then thrusts, holds, and comes home more slowly.
- Loaded fingers stay planted. Idle movement belongs to the arm.

## 5. Finding a grip

1. **Give the object room.** A gloved finger is about 21 mm thick. A ring pressed against the pan, or wire handles lying on the drum, cannot be held by anyone: change the object first.
2. Start the dev server in `engine/` (`npx vite --port 4190`) and measure. `grip_lab.mjs` needs Playwright on `NODE_PATH`:
   ```
   node candlelight_test_01/tools/grip_lab.mjs <out> --only lantern
   ```
   It prints the gap of every finger link in mm and the wrist angle, writes the object's surface to `<out>/<item>.points.json`, and photographs the grip from the eye and four sides.
3. Describe the grasp in `SPEC` in `solve_grip.mjs` (where the palm starts, which fingers carry, how the fingers enter), then solve:
   ```
   node candlelight_test_01/tools/solve_grip.mjs <out> lantern
   ```
   It searches palm place and finger angles **together**. Solving the fingers alone for a palm put there by eye gives fingers that stop in the air.
4. Copy `pos` and `rot` into `GRIPS`, the angles into `POSES`, and measure again. The game should show the solver's gaps.
5. Turn the elbow (`arm` in `GRIPS`) until the wrist is under about 30 degrees. If it will not go, turn the object on screen in `updateViewmodel`.

Things that cost time:

- A straight finger cannot enter a ring or a handle: give it a bent starting shape (`pre`).
- To pass a ring beside its neighbours a finger has to spread sideways: the optional fourth number of a finger in `POSES`.
- Each gun needs its own pose, because butts differ. `coach_gun` and `percussion_gun` replace `gun` in clips of the same prefix.
- The left hand is solved as a right hand on the mirrored gun, then mirrored back.
- The solver only knows contact. It will happily hold a gun by the barrel, so the grasp is your decision.
- One finger can touch with its tip only: a large gap at the first link with a small one at the last is normal round a thin stock.

## 6. Checking

- Look from the eye **and** from the side. From the eye alone, a finger floating 10 mm away still looks attached.
- Judge movement in a strip of 6 frames per action: fire, reload, shove, draw. Print the wrist's world position too. If only the fingers' numbers change, the arm is not moving.

## 7. Sources

- Loaded wrists stay near neutral sideways: [wrist deviation in handling](https://researchconnect.buffalo.edu/en/publications/experiments-on-wrist-deviation-in-manual-materials-handling/)
- Types of grasp: [Feix et al., the GRASP taxonomy](https://www.eng.yale.edu/grablab/pubs/Feix_THMS2016.pdf)
- Revolver grip: [Shooting Illustrated](https://shootingillustrated.com/content/defensive-revolver-grip); an early manual: [Gutenberg 41535](https://gutenberg.org/cache/epub/41535/pg41535-images.html)
- Loading a muzzle-loader: [Texas Parks and Wildlife](https://tpwd.texas.gov/education/hunter-education/online-course/primitive-hunting/firing-muzzleloaders)
- Police lanterns: [Falkirk collection](https://collections.falkirk.gov.uk/objects/55671/lamp-police), [Heritage Arms](https://heritagearmssa.com/2018/06/26/victorian-police-lanterns/)

Not confirmed by any source: exactly how the fingers sit on a chamberstick, and whether both bull's-eye handles were held together.
