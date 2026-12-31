/**
 * First-person feel: the numbers and the small pure functions behind them (bible 02 §1.2–1.4).
 * No three.js here, so everything can be run and checked on its own. main.js owns the state and calls these each frame.
 */

// Speeds in m/s for forward / strafe / backpedal, eye height in m, and the stride length `step` in m.
// A full stride (left + right foot) is 2π of stride phase, so one footstep is π.
export const STANCES = {
  walk:      { key: 'walk',      fwd: 1.30, side: 1.04, back: 0.85, eye: 1.60, step: 0.66 },
  jog:       { key: 'jog',       fwd: 2.55, side: 1.91, back: 0.85, eye: 1.56, step: 0.88 }, // backpedal is never a jog
  crouch:    { key: 'crouch',    fwd: 0.85, side: 0.72, back: 0.64, eye: 1.02, step: 0.50 },
  ads:       { key: 'ads',       fwd: 0.72, side: 0.62, back: 0.55, eye: 1.60, step: 0.48 }, // the revolver's; other tools scale it
  crouchAds: { key: 'crouchAds', fwd: 0.52, side: 0.45, back: 0.40, eye: 1.02, step: 0.42 },
};
export const EYE_REF = 1.60; // stance eye heights are fractions of the player's eye-height setting, taken at this height

export const JOG_TIRE_AFTER = 6.0;   // s of continuous jogging before the cap trims
export const JOG_CAP_TIRED = 2.28;   // m/s
export const JOG_TIRE_RAMP = 2.0;    // s to reach the trimmed cap
export const JOG_RECOVER = 3.0;      // s of not jogging to get it all back

/** Speed along the elliptical cap for a unit input (ix right, iz forward). A diagonal lands between the two axes. */
export function targetSpeed(stance, ix, iz, scale = 1) {
  return Math.hypot(ix * stance.side, iz * (iz >= 0 ? stance.fwd : stance.back)) * scale;
}

/**
 * How fast the velocity chases the wanted one, in 1/s. Heavy off the mark, planted on release, hard on a reversal.
 * (The caller applies it as `v += (target - v) * (1 - exp(-dt * k))`.)
 */
export function inertiaRate(vx, vz, tx, tz) {
  const velLen = Math.hypot(vx, vz);
  const tgtLen = Math.hypot(tx, tz);
  if (tgtLen <= 0.01) return 12.5;                          // release
  const align = velLen > 0.05 ? (vx * tx + vz * tz) / (velLen * tgtLen) : 1;
  if (align < -0.25) return 16.0;                           // pivot / reversal
  return tgtLen > velLen ? 8.5 : 11.0;                      // accelerate / stance step-down
}
export const EYE_RATE = 9.0;      // crouch and stand
export const BOB_RATE = 10.0;     // bob envelope and amplitude set
export const STRAFE_ROLL_RATE = 9.0;

export function easeInOutCubic(u) {
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export const QUICK_TURN = { duration: 0.34, reducedDuration: 0.12, cooldown: 0.60, roll: -0.0384, stepAt: 0.30, damp: 0.25, mousePitch: 0.4, horizon: 0.35 };

// Head-bob amplitudes per stance family: vertical m, lateral m, roll rad, pitch rad. Aiming steadies it to 0.22x.
export const BOB = {
  walk:   { y: 0.022, x: 0.016, roll: 0.011, pitch: 0.0065 },
  jog:    { y: 0.038, x: 0.026, roll: 0.020, pitch: 0.012 },
  crouch: { y: 0.011, x: 0.009, roll: 0.006, pitch: 0.0035 },
};
export const BOB_ADS = 0.22;
export const AMP_MAX = 1.35;

/** The four unit-size bob curves at stride phase `phi`; heel strike is phi = k·π (y = -1 there). */
export function bobCurves(phi, out = { y: 0, x: 0, roll: 0, pitch: 0 }) {
  out.y = Math.pow(Math.abs(Math.sin(phi)), 0.72) * 2.0 - 1.0;
  out.x = Math.cos(phi);
  out.roll = Math.sin(phi);
  out.pitch = -Math.pow(Math.max(0, Math.cos(phi * 2.0 - 0.24)), 2.0);
  return out;
}

// Heel strike: a velocity kick (m/s) into a stiff damped spring on the eye height.
export const HEEL = { omega: 18, zeta: 0.85, jog: -0.14, walk: -0.05, crouch: -0.02 };

/** Semi-implicit Euler step of one damped spring toward 0 (pos, vel are written back into `st`). */
export function stepHeelSpring(st, dt) {
  const n = dt > 0.025 ? Math.ceil(dt / 0.0125) : 1;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    st.vel += (-HEEL.omega * HEEL.omega * st.pos - 2 * HEEL.zeta * HEEL.omega * st.vel) * h;
    st.pos += st.vel * h;
  }
}

// Breathing: calm 0.22 Hz, 0.58 Hz at full tension.
export function breathRate(tension) { return 0.22 + (0.58 - 0.22) * tension; }
export const BREATH = { y: 0.0045, yTension: 0.0065, pitch: 0.0018, pitchTension: 0.0028, whileMoving: 0.3, pitchLag: 0.45 };

// Hand / viewmodel springs (bible 02 §1.4). kPos: m per rad/s of view turn; kRot: rad per rad/s; clamps in m and degrees.
export const VIEWMODEL = {
  candle:     { kPos: 0.011, kRot: 0.042, w0: 10.5, zeta: 0.68, pos: 0.055, rotDeg: 7,  upright: 0.92, aimable: false },
  lantern:    { kPos: 0.015, kRot: 0.065, w0: 7.2,  zeta: 0.42, pos: 0.080, rotDeg: 14, upright: 0.88, aimable: false, pendulum: 0.5, pivotY: 0.322 },
  flashlight: { kPos: 0.009, kRot: 0.036, w0: 12.0, zeta: 0.78, pos: 0.045, rotDeg: 6,  upright: 0,    aimable: true }, // the bull's-eye
  gun:        { kPos: 0.010, kRot: 0.040, w0: 11.0, zeta: 0.72, pos: 0.050, rotDeg: 7,  upright: 0,    aimable: true },
};
export const VIEWMODEL_ADS = { lag: 0.35, w0: 1.35, zeta: 0.90, pos: 0.018, rotDeg: 2.5 };
export const VIEW_RATE_MAX = 12;  // rad/s, cap on the view's turn speed fed to the springs
export const SWAY = { roll: 0.014, tuck: 0.008 };

/** Semi-implicit Euler for a bank of springs (state `s`, velocity `v`, target `t`), sub-stepped on long frames. */
export function stepSprings(s, v, t, w0, zeta, dt) {
  const n = dt > 0.025 ? Math.ceil(dt / 0.0125) : 1;
  const h = dt / n;
  const w2 = w0 * w0, c = 2 * zeta * w0;
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < s.length; i++) {
      v[i] += (w2 * (t[i] - s[i]) - c * v[i]) * h;
      s[i] += v[i] * h;
    }
  }
}

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const wrapAngle = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
