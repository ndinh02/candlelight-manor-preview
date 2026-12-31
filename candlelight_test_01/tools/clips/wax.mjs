/** The wax servant's motion, read by build_enemy_clips.mjs. Dead weight, a lame right leg, one arm that strikes. */

/**
 * 100STYLE loops: file, start and length in seconds, stoop in degrees, speed in the game in m/s.
 * `look` turns the head on top of a recording: [seconds, degrees to his left, degrees down].
 */
export const recorded = {
  idle: { file: 'DragRightLeg_ID.bvh', from: 15, length: 4.6, look: [[0, 0, 0], [1.2, -5, 5], [2.4, 6, 9], [2.65, 11, -3], [3.6, 4, 2], [4.6, 0, 0]] },
  walk: { file: 'LimpRight_FW.bvh', from: 9.43, length: 1.1333, stoop: 9, speed: 0.78 },
  investigate: { file: 'DragRightLeg_ID.bvh', from: 19.05, length: 5.8, look: [[0, 0, 0], [0.8, 46, -14], [1.9, 52, -10], [2.5, 8, 4], [3.2, -48, -14], [4.5, -56, -8], [5.8, 0, 0]] },
  chase: { file: 'Zombie_FR.bvh', from: 8.9, length: 0.7667, stoop: 8, speed: 1.65 },
};

const STOOP = {
  at: [-0.012, -0.022, 0.01], hips: [4, 0, 1.5], spine: [8, 0, 1], chest: [10, 0, -3], neck: [6, 0, 4], head: [-8, -3, 7],
  upper_arm_l: [-6, 0, 7], forearm_l: [-20, 0, 0], hand_l: [-6, 0, 0], upper_arm_r: [-10, 0, -9], forearm_r: [-32, 0, 0], hand_r: [-12, 0, 0],
  foot_l: [0.01, 0, 0.05, 0, 8], foot_r: [-0.015, 0, -0.07, 0, 16],
};
const s = (o) => ({ ...STOOP, ...o });

// The game throws him 0.19 m forward in the last quarter of the windup and 0.17 m in the first 0.14 s of the strike, so a foot that
// stands still slides back by as much here. The left foot takes the step, the lame right one is dragged after.
const LOADED = s({
  at: [-0.045, -0.075, -0.06], hips: [2, -16, 3], spine: [-2, -14, -3], chest: [-4, -20, -5], neck: [8, 24, 2], head: [0, 22, 4],
  collar_r: [0, 0, -12], upper_arm_r: [-122, 6, -34], forearm_r: [-78, 0, 0], hand_r: [-26, 0, 0],
  upper_arm_l: [-48, 0, 14], forearm_l: [-42, 0, 0], hand_l: [12, 0, 0], foot_l: [0.02, 0.05, 0.10, 14, 4], foot_r: [-0.02, 0, -0.26, 10, 22],
});
// The hips are already on their way while the arm is still going back.
const DRIVE = { ...LOADED, at: [-0.02, -0.085, -0.02], hips: [6, -4, 1], spine: [2, -9, -2] };
const HIT = s({
  at: [0.03, -0.125, 0.10], hips: [12, 14, -2], spine: [18, 14, 2], chest: [18, 20, 3], neck: [-10, -18, 0], head: [-16, -16, 3],
  collar_r: [0, 14, 4], upper_arm_r: [-66, 0, 20], forearm_r: [-14, 0, 0], hand_r: [22, 0, 0],
  upper_arm_l: [12, 0, 24], forearm_l: [-46, 0, 0], foot_l: [0.02, 0, 0.27, 0, 6], foot_r: [-0.02, 0.02, -0.42, 24, 20],
});
const SPENT = s({
  at: [0.04, -0.14, 0.11], hips: [16, 22, -4], spine: [24, 16, 6], chest: [22, 18, 6], neck: [-4, -14, 0], head: [-8, -14, 6],
  upper_arm_r: [-34, 0, 32], forearm_r: [-24, 0, 0], hand_r: [10, 0, 0], upper_arm_l: [16, 0, 20], forearm_l: [-34, 0, 0],
  foot_l: [0.02, 0, 0.27, 0, 6], foot_r: [-0.02, 0.02, -0.40, 34, 20],
});
const HEAD_HIT = s({
  at: [-0.02, -0.03, -0.09], hips: [-5, 6, 2], spine: [-10, 8, 5], chest: [-13, 10, 6], neck: [-18, 14, 8], head: [-24, 18, 14],
  upper_arm_l: [-26, 0, 30], forearm_l: [-52, 0, 0], upper_arm_r: [-14, 0, -34], forearm_r: [-58, 0, 0], foot_r: [-0.05, 0, -0.24, 6, 20],
});
const KNEEL = s({
  at: [-0.02, -0.425, 0.03], hips: [10, 0, 5], spine: [20, 0, 4], chest: [16, 0, 0], neck: [10, 0, 4], head: [6, 0, 6],
  upper_arm_l: [-46, 0, 8], forearm_l: [-40, 0, 0], hand_l: [20, 0, 0], upper_arm_r: [-16, 0, -20], forearm_r: [-20, 0, 0],
  foot_l: [0.02, 0, 0.32, 0, 8], foot_r: [-0.02, 0.025, -0.36, 62, 6],
});
const SHIELD = s({
  at: [-0.02, -0.055, -0.08], hips: [0, -10, 2], spine: [2, -14, 0], chest: [4, -18, 0], neck: [12, -18, 0], head: [16, -24, 8],
  upper_arm_r: [-104, 0, 24], forearm_r: [-104, 0, 0], hand_r: [-22, 0, 0], upper_arm_l: [-74, 0, -6], forearm_l: [-88, 0, 0], foot_r: [-0.04, 0, -0.20, 4, 22],
});
const DOWN = {
  at: [0.02, -0.775, 0.30], hips: [84, 0, 6], spine: [2, 0, 4], chest: [-4, 0, 6], neck: [-14, 30, 0], head: [-6, 38, 0],
  upper_arm_l: [-122, 0, 34], forearm_l: [-30, 0, 0], hand_l: [20, 0, 0], upper_arm_r: [-14, 0, -30], forearm_r: [-20, 0, 0],
  foot_l: [0.10, -0.02, -0.50, 158, 14], foot_r: [-0.06, -0.02, -0.54, 162, 24],
};
const FOLD = s({
  at: [0.01, -0.50, 0.10], hips: [34, 4, 8], spine: [30, 2, 8], chest: [22, 0, 6], neck: [16, 8, 4], head: [14, 12, 8],
  upper_arm_l: [-84, 0, 14], forearm_l: [-30, 0, 0], hand_l: [40, 0, 0], upper_arm_r: [-34, 0, -22], forearm_r: [-26, 0, 0],
  foot_l: [0.02, 0.02, -0.26, 60, 4], foot_r: [-0.02, 0.025, -0.34, 62, 6],
});
const PUSH = s({ at: [0, -0.04, 0.05], hips: [10, 0, 1], spine: [14, 0, 0], chest: [12, 0, 0], neck: [-6, 0, 2], head: [-8, 0, 4], upper_arm_l: [-74, 0, 2], forearm_l: [-30, 0, 0], hand_l: [-34, 0, 0], upper_arm_r: [-62, 0, 0], forearm_r: [-44, 0, 0], hand_r: [-30, 0, 0], foot_l: [0.01, 0, 0.16, 0, 6] });

export const acted = ({ posed, mixed, WILL, BLOW }) => [
  posed('attack_windup', 0.62, STOOP, [
    [0, s({ upper_arm_r: [-46, 0, -6], upper_arm_l: [-34, 0, 8] })],
    [0.16, s({ at: [-0.03, -0.05, 0.0], hips: [6, -6, 2], spine: [10, -4, 0], upper_arm_r: [-30, 0, -20], forearm_r: [-60, 0, 0], foot_r: [-0.02, 0, -0.07, 0, 20] })],
    [0.46, mixed(STOOP, { ...LOADED, foot_l: [0.02, 0.0, 0.05, 0, 6], foot_r: [-0.02, 0, -0.07, 0, 22] }, 0.92)],
    [0.62, DRIVE],
  ]),
  posed('attack_strike', 0.99, STOOP, [
    [0, DRIVE], [0.11, HIT], [0.30, SPENT],
    [0.52, mixed(SPENT, STOOP, 0.25)],
    [0.74, mixed(SPENT, { ...STOOP, foot_l: [0.01, 0.03, 0.14, 4, 8], foot_r: [-0.02, 0.005, -0.18, 14, 18] }, 0.78)],
    [0.99, STOOP],
  ], { order: { ...WILL, spine: 0.01, chest: 0.035, neck: 0.02, head: 0.02, collar_r: 0.045, upper_arm_r: 0.05, forearm_r: 0.075, hand_r: 0.10 } }),
  posed('stagger_head', 1.9, STOOP, [
    [0, STOOP], [0.16, HEAD_HIT], [0.42, mixed(HEAD_HIT, s({ at: [-0.05, -0.06, -0.10], head: [14, 10, 10], neck: [14, 8, 6] }), 0.7)],
    [0.85, s({ at: [0.02, -0.055, -0.03], spine: [16, -4, -3], chest: [16, -4, -4], neck: [16, 0, -2], head: [16, -6, -8], upper_arm_l: [-30, 0, 16], forearm_l: [-60, 0, 0], upper_arm_r: [-8, 0, -18], foot_r: [-0.04, 0, -0.24, 4, 20] })],
    [1.3, s({ at: [0.01, -0.04, 0], spine: [12, 2, 0], neck: [12, 2, 2], head: [4, -2, 4], foot_r: [-0.03, 0.012, -0.15, 8, 18] })],
    [1.9, STOOP],
  ], { order: BLOW }),
  posed('stagger_leg', 2.4, STOOP, [
    [0, STOOP], [0.14, s({ at: [-0.05, -0.13, 0.02], hips: [8, 6, 8], spine: [14, 0, -4], upper_arm_l: [-24, 0, 34], upper_arm_r: [-20, 0, -40], foot_l: [0.02, 0.02, 0.16, 0, 8], foot_r: [-0.02, 0.02, -0.18, 26, 12] })],
    [0.36, KNEEL], [0.62, { ...KNEEL, at: [-0.03, -0.44, 0.05], spine: [27, 0, 5], chest: [22, 0, 0], head: [16, 0, 8] }],
    [1.35, { ...KNEEL, at: [-0.01, -0.425, 0.04], spine: [22, 0, 3], head: [-4, 0, 5] }],
    [1.62, { ...KNEEL, at: [0.03, -0.39, 0.11], hips: [22, 0, 2], spine: [28, 0, 0], upper_arm_l: [-58, 0, 6], foot_r: [-0.02, 0.03, -0.32, 62, 8] }],
    [2.05, s({ at: [0.02, -0.12, 0.06], hips: [16, 0, 0], spine: [20, 0, 0], chest: [12, 0, 0], foot_l: [0.02, 0, 0.20, 0, 8], foot_r: [-0.02, 0.03, -0.18, 26, 14] })],
    [2.4, STOOP],
  ]),
  posed('blind_recoil', 0.8, STOOP, [[0, STOOP], [0.28, SHIELD], [0.52, { ...SHIELD, at: [-0.03, -0.07, -0.09], head: [20, -28, 8] }], [0.8, mixed(SHIELD, STOOP, 0.55)]], { order: { head: 0, neck: 0.01, chest: 0.03, spine: 0.04, hips: 0.05, upper_arm_r: 0.02, forearm_r: 0.04, hand_r: 0.06, upper_arm_l: 0.06, forearm_l: 0.08, hand_l: 0.10 } }),
  posed('down_loop', 2.0, DOWN, [[0, DOWN], [2, DOWN]], { loop: true, breath: 0.25 }),
  posed('death', 1.8, STOOP, [
    [0, STOOP], [0.17, mixed(STOOP, HEAD_HIT, 0.75)], [0.55, { ...KNEEL, at: [-0.01, -0.40, -0.02], spine: [6, 0, 4], neck: [18, 0, 2], head: [18, 0, 4], foot_l: [0.02, 0.025, -0.28, 58, 6] }],
    [0.86, FOLD], [1.32, DOWN], [1.44, { ...DOWN, at: [0.02, -0.762, 0.30], neck: [-10, 30, 0] }], [1.8, DOWN],
  ], { order: BLOW }),
  posed('open_door', 1.2, STOOP, [[0, STOOP], [0.40, PUSH], [0.78, { ...PUSH, at: [0, -0.05, 0.10], hips: [14, 0, 1], spine: [18, 0, 0], forearm_l: [-10, 0, 0], forearm_r: [-20, 0, 0] }], [1.2, STOOP]]),
];
