import * as THREE from 'three';

/**
 * The opening: the player comes to on the hall floor and gets up. About 6.6 s, once per playthrough; Esc or Space ends
 * it at once. With reduced motion it is only a short fade. Nothing is written on the screen.
 *
 * `poseAt` is the whole camera move as a function of time, so it can be checked without a browser.
 */
export const INTRO = { seconds: 6.6, reduced: 0.8, at: [0, -1.2], brace: 3.0, bolt: 4.1 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Eye height, pitch and roll (radians) and the darkness over the picture at `t` seconds. */
export function poseAt(t, eye = 1.6, out = { y: 0, pitch: 0, roll: 0, black: 0, haze: 0 }) {
  const lift = smooth(2.6, 3.7, t), push = smooth(3.8, 4.75, t), stand = smooth(4.7, 6.3, t);
  out.y = 0.24 + 0.05 * lift + 0.43 * push + (eye - 0.72) * stand + 0.004 * Math.sin(t * 2.1) * (1 - push);
  // Weight going onto the hand: the eye sags a little before each effort.
  out.y -= 0.018 * Math.exp(-(((t - 3.85) / 0.16) ** 2)) + 0.035 * Math.exp(-(((t - 4.85) / 0.2) ** 2));
  out.pitch = 0.05 - 0.30 * smooth(2.7, 3.6, t) * (1 - smooth(4.3, 5.9, t)) - 0.05 * smooth(5.2, 6.4, t);
  out.roll = 0.16 * (1 - smooth(2.2, 3.8, t)) - 0.05 * push * (1 - stand);
  // Two slow blinks on the way out of the dark.
  out.black = Math.max(0, 1 - 0.75 * smooth(0.25, 0.95, t) + 0.5 * smooth(0.95, 1.2, t) - 0.75 * smooth(1.3, 1.9, t));
  out.haze = 0.85 * (1 - smooth(2.2, 5.2, t));
  return out;
}

export function createIntro({ camera, rig, sound, reduced, eye, onEnd }) {
  const veil = document.createElement('div');
  veil.setAttribute('aria-hidden', 'true');
  veil.style.cssText = 'position:fixed;inset:0;z-index:20;pointer-events:none;background:#000;opacity:1';
  const haze = document.createElement('div');
  haze.setAttribute('aria-hidden', 'true');
  haze.style.cssText = 'position:fixed;inset:0;z-index:8;pointer-events:none;opacity:0;'
    + 'background:radial-gradient(ellipse 62% 58% at 50% 46%,rgba(34,26,18,0) 0%,rgba(34,26,18,.45) 62%,rgba(14,10,7,.94) 100%)';
  document.body.append(haze, veil);

  const p = { y: 0, pitch: 0, roll: 0, black: 1, haze: 0 };
  const palm = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), elbow = new THREE.Vector3();
  const flat = new THREE.Euler();
  const cues = [
    [0.35, () => sound.play('watch-tick')], [1.35, () => sound.play('watch-tick', { gain: 0.8 })], [2.35, () => sound.play('watch-tick', { gain: 0.6 })],
    [3.55, () => sound.play('land-soft', { gain: 0.5 })],
    [INTRO.bolt, () => sound.play('door-bolt', { pos: [0, 1.1, 0] })],
    [4.7, () => sound.play('crouch-cloth')],
  ];
  let t = 0, live = true;

  function end() {
    if (!live) return;
    live = false;
    rig.left.root.visible = false;
    haze.remove();
    veil.style.transition = 'opacity 0.25s';
    veil.style.opacity = '0';
    setTimeout(() => veil.remove(), 300);
    onEnd();
  }

  return {
    active: () => live,
    time: () => t,
    skip: end,
    /** Places the camera. Call after the ordinary camera code, while active() is true. */
    update(dt) {
      t += dt;
      if (reduced) {
        poseAt(INTRO.seconds, eye, p);
        p.black = 1 - smooth(0, INTRO.reduced, t);
        p.haze = 0;
      } else {
        poseAt(t, eye, p);
        while (cues.length && t >= cues[0][0]) cues.shift()[1]();
      }
      camera.position.set(INTRO.at[0], p.y, INTRO.at[1]);
      camera.rotation.set(p.pitch, 0, p.roll, 'YXZ');
      veil.style.opacity = p.black.toFixed(3);
      haze.style.opacity = p.haze.toFixed(3);
      if (t >= (reduced ? INTRO.reduced : INTRO.seconds)) end();
    },
    /** The left glove, flat on the tiles, taking the weight. Call after everything else that moves the hands. */
    poseHand() {
      const show = live && !reduced && t > 2.4 && t < 5.6;
      rig.left.root.visible = show;
      if (!show) return;
      rig.left.play('fp_floor_brace', { fade: 0 });
      const reach = smooth(2.4, INTRO.brace, t), plant = smooth(INTRO.brace, INTRO.brace + 0.35, t), leave = smooth(4.75, 5.5, t);
      // In from the left, over the spot, down flat, then pushed away behind as the player rises.
      pos.set(-0.20 - 0.25 * (1 - reach) - 0.1 * leave, 0.030 + 0.075 * (1 - plant) + 0.32 * leave, -1.80 + 0.22 * (1 - reach) + 0.35 * leave);
      // At rest the left palm faces +X, thumb up; a quarter turn lays it on the floor with the fingers ahead.
      q.setFromEuler(flat.set(-0.05 + 0.25 * (1 - plant) + 0.6 * leave, -0.28, -Math.PI / 2 + 0.10 * (1 - plant), 'YXZ'));
      palm.compose(pos, q, one);
      rig.setSocketWorld(rig.left, palm, elbow.set(-0.20, 0.30 + 0.45 * smooth(3.8, 4.8, t), 0.80).normalize());
      rig.left.root.updateMatrixWorld(true);
    },
  };
}
