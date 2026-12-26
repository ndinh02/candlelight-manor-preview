/**
 * What the household can hear. Anything loud calls emitSound() (or dispatches `manor:sound` itself, as the guns do);
 * listeners get it with the distance it had to travel through the doors.
 */
/** Metres at which a step is heard: [crouch, walk, jog] (bible 02 §3.3 B). */
export const STEP_NOISE = { rug: [1.2, 3.2, 7.5], wood: [2.4, 5.8, 12.5], stone: [2.0, 5.2, 11.5] };
export const NOISE = { shutter: 4.0, door: 8.5, rattle: 8.5, reload: 4.8, shove: 5.0 };

export function emitSound(kind, radius, pos, source = 'player') {
  window.dispatchEvent(new CustomEvent('manor:sound', { detail: { kind, radius, pos: [...pos], source } }));
}

/** `ears()` lists { x, z, hearing, hear(event, distance) }. */
export function createSoundBus({ nav, ears }) {
  const log = [];
  const onSound = ({ detail }) => {
    if (!detail || detail.source === 'household') return;
    log.push({ kind: detail.kind, radius: detail.radius, pos: detail.pos });
    if (log.length > 40) log.shift();
    for (const e of ears()) {
      if (Math.hypot(e.x - detail.pos[0], e.z - detail.pos[2]) > detail.radius * e.hearing) continue; // no way through doors is shorter than this
      const d = nav.soundDistance(detail.pos[0], detail.pos[2], e.x, e.z);
      if (d <= detail.radius * e.hearing) e.hear(detail, d);
    }
  };
  window.addEventListener('manor:sound', onSound);
  return { log, dispose: () => window.removeEventListener('manor:sound', onSound) };
}
