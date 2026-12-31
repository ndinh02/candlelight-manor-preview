/** The vesper stalker's motion, read by build_enemy_clips.mjs. Nearly blind: it creeps bent forward, listens, and throws itself at a sound. */

/**
 * 100STYLE loops, as in wax.mjs. `hold` bends bones towards a pose, [degrees x, y, z] with the share (0 to 1) of the recording that stays:
 * the recorded people let their arms hang, this one feels its way.
 */
const FEEL = {
  neck: [-22, 0, 4, 0.3], head: [-32, 0, 6, 0.3],
  upper_arm_l: [-92, 0, 16, 0.3], forearm_l: [-28, 0, 0, 0.4], hand_l: [30, 0, 0, 0.5], upper_arm_r: [-44, 0, -10, 0.4], forearm_r: [-84, 0, 0, 0.4], hand_r: [14, 0, 0, 0.5],
};
const GRASP = {
  neck: [-24, 0, 0, 0.3], head: [-34, 0, 0, 0.3],
  upper_arm_l: [-132, 0, 10, 0.3], forearm_l: [-30, 0, 0, 0.35], hand_l: [34, 0, 0, 0.4], upper_arm_r: [-122, 0, -10, 0.3], forearm_r: [-40, 0, 0, 0.35], hand_r: [36, 0, 0, 0.4],
};
// Standing it is less bent, so the arms need less.
const LISTEN = { hand_l: [16, 0, 0, 0.35], hand_r: [10, 0, 0, 0.35], upper_arm_l: [-58, 0, 16, 0.4], forearm_l: [-30, 0, 0, 0.4], upper_arm_r: [-30, 0, -10, 0.4], forearm_r: [-66, 0, 0, 0.4] };
export const recorded = {
  idle: { file: 'InTheDark_ID.bvh', from: 20.23, length: 4.4667, stoop: 26, hold: LISTEN, look: [[0, 0, 0], [0.9, 16, 4], [2.0, 18, 6], [3.0, -16, 4], [3.6, -17, 7], [4.4667, 0, 0]] },
  walk: { file: 'BentForward_FW.bvh', from: 16.97, length: 1.0667, speed: 0.95, sink: 0.03, hold: FEEL },
  investigate: { file: 'InTheDark_ID.bvh', from: 10.9, length: 5.6, stoop: 4, look: [[0, 0, 0], [0.7, 44, -8], [1.7, 48, -4], [2.7, -30, -8], [3.5, -46, -6], [4.4, -42, 2], [5.6, 0, 0]] },
  chase: { file: 'BentForward_FR.bvh', from: 8.1, length: 0.6667, speed: 2.45, hold: GRASP },
};

const CREEP = {
  at: [0, -0.075, -0.03], hips: [12, 0, 0], spine: [20, 0, 2], chest: [18, 3, -3], neck: [-10, 0, 4], head: [-16, 4, 8],
  upper_arm_l: [-58, 0, 16], forearm_l: [-34, 0, 0], hand_l: [26, 0, 0], upper_arm_r: [-30, 0, -10], forearm_r: [-66, 0, 0], hand_r: [14, 0, 0],
  foot_l: [0.01, 0, 0.07, 0, 6], foot_r: [-0.01, 0, -0.07, 0, 10],
};
const s = (o) => ({ ...CREEP, ...o });

// It rises to its full height, claws up, and comes down on the sound. The game throws it more than a metre forward meanwhile.
const RISE = s({
  at: [0, -0.055, -0.10], hips: [-3, 0, 0], spine: [-7, 0, 0], chest: [-10, 0, 0], neck: [6, 0, 0], head: [6, 0, 4],
  upper_arm_l: [-138, 0, 20], forearm_l: [-58, 0, 0], hand_l: [-22, 0, 0], upper_arm_r: [-146, 0, -20], forearm_r: [-50, 0, 0], hand_r: [-22, 0, 0],
  foot_l: [0.02, 0.0, 0.10, 0, 6], foot_r: [-0.02, 0, -0.26, 10, 14],
});
const TIP = { ...RISE, at: [0, -0.075, -0.02], hips: [6, 0, 0], spine: [0, 0, 0] };
const RAKE = s({
  at: [0, -0.17, 0.12], hips: [18, 0, 0], spine: [24, 0, 0], chest: [24, 0, 0], neck: [-18, 0, 0], head: [-22, 0, 0],
  upper_arm_l: [-74, 0, -4], forearm_l: [-16, 0, 0], hand_l: [30, 0, 0], upper_arm_r: [-68, 0, 4], forearm_r: [-18, 0, 0], hand_r: [32, 0, 0],
  foot_l: [0.02, 0, 0.30, 0, 4], foot_r: [-0.02, 0.02, -0.42, 26, 14],
});
const SPENT = { ...RAKE, at: [0, -0.20, 0.11], spine: [30, 0, 0], chest: [28, 0, 0], neck: [-10, 0, 0], head: [-12, 0, 0], upper_arm_l: [-34, 0, 4], upper_arm_r: [-28, 0, -4] };
const HEAD_HIT = s({
  at: [0.01, -0.05, -0.10], hips: [-4, 6, 0], spine: [-9, 10, 5], chest: [-12, 12, 6], neck: [-16, 14, 10], head: [-20, 18, 16],
  upper_arm_l: [8, 0, 42], forearm_l: [-58, 0, 0], upper_arm_r: [10, 0, -46], forearm_r: [-54, 0, 0], foot_r: [-0.04, 0, -0.26, 8, 16],
});
const KNEEL = s({
  at: [0, -0.46, 0.02], hips: [10, 0, 4], spine: [22, 0, 4], chest: [18, 0, 0], neck: [4, 0, 4], head: [2, 0, 6],
  upper_arm_l: [-44, 0, 10], forearm_l: [-46, 0, 0], hand_l: [20, 0, 0], upper_arm_r: [-10, 0, -20], forearm_r: [-20, 0, 0],
  foot_l: [0.02, 0, 0.33, 0, 6], foot_r: [-0.02, 0.025, -0.38, 62, 6],
});
// Both hands before the eyes that hardly see, folded away from the light.
const BURN = s({
  at: [0, -0.15, -0.12], hips: [6, -8, 0], spine: [18, -14, 0], chest: [18, -16, 0], neck: [14, -14, 0], head: [16, -18, 8],
  upper_arm_l: [-66, 0, -14], forearm_l: [-126, 0, 0], hand_l: [-14, 0, 0], upper_arm_r: [-74, 0, 14], forearm_r: [-122, 0, 0], hand_r: [-14, 0, 0], foot_r: [-0.03, 0, -0.24, 6, 18],
});
const DOWN = {
  at: [0.02, -0.85, 0.30], hips: [84, 0, -6], spine: [3, 0, -4], chest: [-4, 0, -6], neck: [-12, -30, 0], head: [-6, -36, 0],
  upper_arm_l: [-130, 0, 28], forearm_l: [-24, 0, 0], hand_l: [14, 0, 0], upper_arm_r: [-96, 0, -26], forearm_r: [-62, 0, 0],
  foot_l: [0.08, -0.02, -0.54, 158, 14], foot_r: [-0.06, -0.02, -0.58, 162, 20],
};
const FOLD = s({
  at: [0, -0.54, 0.10], hips: [34, 0, -5], spine: [30, 0, -5], chest: [24, 0, -4], neck: [10, -8, 0], head: [10, -12, 0],
  upper_arm_l: [-86, 0, 14], forearm_l: [-30, 0, 0], hand_l: [40, 0, 0], upper_arm_r: [-50, 0, -18], forearm_r: [-40, 0, 0],
  foot_l: [0.02, 0.02, -0.28, 60, 4], foot_r: [-0.02, 0.025, -0.36, 62, 6],
});
const PUSH = s({ at: [0, -0.08, 0.05], hips: [14, 0, 0], spine: [22, 0, 0], chest: [18, 0, 0], upper_arm_l: [-88, 0, 4], forearm_l: [-16, 0, 0], hand_l: [-40, 0, 0], upper_arm_r: [-74, 0, -4], forearm_r: [-36, 0, 0], hand_r: [-34, 0, 0] });

export const acted = ({ posed, mixed, BLOW }) => [
  posed('attack_windup', 0.48, CREEP, [
    [0, s({ upper_arm_l: [-84, 0, 10], upper_arm_r: [-74, 0, -10], forearm_r: [-46, 0, 0] })],
    [0.08, s({ at: [0, -0.13, -0.02], spine: [26, 0, 0], chest: [22, 0, 0], upper_arm_l: [-70, 0, 14], upper_arm_r: [-62, 0, -14] })],
    [0.39, RISE], [0.48, TIP],
  ]),
  posed('attack_strike', 0.94, CREEP, [
    [0, TIP], [0.12, RAKE], [0.30, SPENT], [0.52, mixed(SPENT, CREEP, 0.25)],
    [0.72, mixed(SPENT, { ...CREEP, foot_l: [0.01, 0.03, 0.14, 4, 6], foot_r: [-0.01, 0.01, -0.20, 14, 12] }, 0.75)], [0.94, CREEP],
  ], { order: { hips: 0, spine: 0.02, chest: 0.04, neck: 0.02, head: 0.02, upper_arm_l: 0.05, upper_arm_r: 0.055, forearm_l: 0.075, forearm_r: 0.08, hand_l: 0.10, hand_r: 0.105 } }),
  posed('stagger_head', 1.9, CREEP, [
    [0, CREEP], [0.22, HEAD_HIT], [0.50, mixed(HEAD_HIT, s({ head: [10, 10, 10] }), 0.7)],
    [0.95, s({ at: [0.02, -0.11, -0.04], spine: [28, -4, 0], chest: [24, -4, 0], neck: [8, 0, 0], head: [10, -12, -8], foot_r: [-0.03, 0, -0.24, 6, 16] })],
    [1.4, s({ at: [0, -0.09, -0.02], head: [-10, 8, 6], foot_r: [-0.02, 0.012, -0.15, 8, 12] })], [1.9, CREEP],
  ], { order: BLOW }),
  posed('stagger_leg', 2.4, CREEP, [
    [0, CREEP], [0.14, s({ at: [-0.04, -0.17, 0.02], hips: [12, 4, 7], upper_arm_r: [-24, 0, -36], foot_l: [0.02, 0.02, 0.18, 0, 6], foot_r: [-0.02, 0.02, -0.20, 26, 10] })],
    [0.36, KNEEL], [0.7, { ...KNEEL, at: [0, -0.475, 0.04], spine: [29, 0, 5], chest: [24, 0, 0], head: [12, 0, 8] }],
    [1.4, { ...KNEEL, head: [-18, 10, 4] }], [1.68, { ...KNEEL, at: [0, -0.42, 0.11], hips: [22, 0, 2], spine: [28, 0, 0] }],
    [2.08, s({ at: [0, -0.16, 0.05], hips: [18, 0, 0], foot_l: [0.02, 0, 0.21, 0, 6], foot_r: [-0.02, 0.03, -0.18, 26, 12] })], [2.4, CREEP],
  ]),
  posed('blind_recoil', 3.2, CREEP, [
    [0, s({ upper_arm_l: [-84, 0, 10], upper_arm_r: [-74, 0, -10], forearm_r: [-46, 0, 0] })], [0.27, BURN],
    [0.75, { ...BURN, chest: [22, -20, 5], head: [20, -22, 14], at: [0.02, -0.17, -0.13] }], [1.3, { ...BURN, chest: [14, -6, -5], head: [14, -4, 0], at: [-0.02, -0.16, -0.12] }],
    [2.0, { ...BURN, chest: [22, -18, 5], head: [20, -22, 12], at: [0.01, -0.17, -0.13] }], [2.6, BURN], [3.2, mixed(BURN, CREEP, 0.6)],
  ], { order: { head: 0, neck: 0.01, chest: 0.03, spine: 0.04, hips: 0.05, upper_arm_l: 0.02, upper_arm_r: 0.03, forearm_l: 0.04, forearm_r: 0.05, hand_l: 0.06, hand_r: 0.07 } }),
  posed('down_loop', 2.0, DOWN, [[0, DOWN], [2, DOWN]], { loop: true, breath: 0.25 }),
  posed('death', 1.7, CREEP, [
    [0, CREEP], [0.16, mixed(CREEP, HEAD_HIT, 0.8)], [0.55, { ...KNEEL, spine: [8, 0, 4], neck: [12, 0, 0], head: [14, 0, 4], foot_l: [0.02, 0.025, -0.30, 58, 6] }],
    [0.86, FOLD], [1.30, DOWN], [1.42, { ...DOWN, at: [0.02, -0.838, 0.30] }], [1.7, DOWN],
  ], { order: BLOW }),
  posed('open_door', 1.2, CREEP, [[0, CREEP], [0.40, PUSH], [0.78, { ...PUSH, at: [0, -0.09, 0.10], forearm_l: [-8, 0, 0], forearm_r: [-18, 0, 0] }], [1.2, CREEP]]),
];
