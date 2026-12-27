/**
 * Keeps the game smooth on slow graphics cards: the 3D picture is drawn at `scale` times the size of the canvas and
 * stretched to fit. A slow stretch lowers it, a long smooth one raises it again. The panel and its text stay sharp.
 */
const MIN = 0.5, SLOW_MS = 19.5, SMOOTH_MS = 17.6, TARGET_MS = 15.5;
const START_PIXELS = 1.6e6; // a big or dense screen does not start at its full size

export function createResolutionGovernor({ pixels, apply, auto = true, saved = null }) {
  let scale = 1, ceiling = 1, on = auto;
  let sum = 0, n = 0, sinceChange = 0, calm = 0, raisedAt = -1, clock = 0, holdUntil = 0;
  let before = null; // { scale, ms, tries } while waiting to see whether going lower helps

  function set(v) {
    v = Math.round(Math.min(1, Math.max(MIN, v)) * 20) / 20;
    if (v === scale) return false;
    scale = v; sinceChange = 0; sum = n = 0; calm = 0;
    apply(scale);
    return true;
  }
  if (on) set(saved ?? Math.sqrt(Math.min(1, START_PIXELS / pixels)));

  /** `ms` is the time since the last frame. */
  function frame(ms) {
    if (!on || !(ms > 0) || ms > 400) return; // a hidden tab or a loading hitch says nothing about speed
    clock += ms; sinceChange += ms;
    if (sinceChange < 400) return; // new buffers cost a frame or two
    sum += ms; n++;
    if (sum < 600 || n < 12) return;
    const avg = sum / n;
    sum = n = 0;

    if (before && avg > before.ms * 0.94) {
      // Fewer pixels did not help, so pixels are not what is slow (or the screen itself runs at 30). Give the sharpness back.
      if (++before.tries >= 2) { const back = before.scale; before = null; holdUntil = clock + 60000; set(back); return; }
    } else before = null;

    if (avg > SLOW_MS) {
      calm = 0;
      if (clock < holdUntil) return;
      if (raisedAt >= 0 && clock - raisedAt < 8000) ceiling = scale - 0.05; // it was fine one step lower
      raisedAt = -1;
      const was = scale;
      if (set(Math.min(scale - 0.05, scale * Math.max(0.7, Math.sqrt(TARGET_MS / avg))))) before = { scale: before?.scale ?? was, ms: before?.ms ?? avg, tries: before?.tries ?? 0 };
    } else if (avg < SMOOTH_MS) {
      calm++;
      if (calm >= 10 && scale + 0.05 <= ceiling + 1e-6) { raisedAt = clock; set(scale + 0.05); }
      else if (calm >= 150) { ceiling = 1; calm = 0; } // a minute and a half later the house may be quieter
    } else calm = 0;
  }

  return {
    frame,
    scale: () => scale,
    auto: () => on,
    /** true: look after itself. A number: stay there. */
    choose(v) {
      on = v === true;
      before = null; ceiling = 1; holdUntil = 0; raisedAt = -1;
      if (typeof v === 'number') set(v);
    },
  };
}
