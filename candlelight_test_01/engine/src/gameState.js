import { setup, assign, createActor } from 'xstate';

/**
 * Hierarchical game, UI, and camera statechart (xstate v5).
 * Replaces scattered boolean flags in main.js (uiOpen, posed, freeCam, resting)
 * with explicit states and deterministic transitions.
 */

const VALID_MODES = new Set(['playing', 'intro', 'examine', 'bag', 'modal', 'defeat']);
const VALID_CAM_MODES = new Set(['posed', 'live', 'freeCam']);

const manorMachine = setup({
  actions: {
    setMode: assign({
      mode: ({ event }) => (VALID_MODES.has(event.mode) ? event.mode : 'playing'),
    }),
    setCameraMode: assign({
      cameraMode: ({ event }) => (VALID_CAM_MODES.has(event.cameraMode) ? event.cameraMode : 'posed'),
    }),
    syncAll: assign({
      mode: ({ context, event }) => (event.mode && VALID_MODES.has(event.mode) ? event.mode : context.mode),
      cameraMode: ({ context, event }) => (event.cameraMode && VALID_CAM_MODES.has(event.cameraMode) ? event.cameraMode : context.cameraMode),
    }),
  },
}).createMachine({
  id: 'candlelightManor',
  type: 'parallel',
  context: {
    mode: 'playing',
    cameraMode: 'posed',
  },
  states: {
    activity: {
      initial: 'active',
      states: {
        active: {
          on: {
            SET_MODE: [
              {
                guard: ({ event }) => event.mode === 'intro',
                target: 'intro',
                actions: 'setMode',
              },
              {
                guard: ({ event }) => event.mode === 'defeat',
                target: 'defeat',
                actions: 'setMode',
              },
              {
                guard: ({ event }) => event.mode === 'examine',
                target: 'examine',
                actions: 'setMode',
              },
              {
                guard: ({ event }) => event.mode === 'bag',
                target: 'bag',
                actions: 'setMode',
              },
              {
                guard: ({ event }) => event.mode === 'modal',
                target: 'modal',
                actions: 'setMode',
              },
              {
                target: 'active',
                actions: assign({ mode: 'playing' }),
              },
            ],
            SYNC: [
              {
                guard: ({ event }) => event.mode === 'intro',
                target: 'intro',
                actions: 'syncAll',
              },
              {
                guard: ({ event }) => event.mode === 'defeat',
                target: 'defeat',
                actions: 'syncAll',
              },
              {
                guard: ({ event }) => event.mode === 'examine',
                target: 'examine',
                actions: 'syncAll',
              },
              {
                guard: ({ event }) => event.mode === 'bag',
                target: 'bag',
                actions: 'syncAll',
              },
              {
                guard: ({ event }) => event.mode === 'modal',
                target: 'modal',
                actions: 'syncAll',
              },
              {
                target: 'active',
                actions: 'syncAll',
              },
            ],
          },
        },
        intro: {
          on: {
            SET_MODE: { target: 'active', actions: 'setMode' },
            SYNC: [
              { guard: ({ event }) => event.mode === 'intro', actions: 'syncAll' },
              { target: 'active', actions: 'syncAll' },
            ],
          },
        },
        examine: {
          on: {
            SET_MODE: [
              { guard: ({ event }) => event.mode === 'modal', target: 'modal', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'bag', target: 'bag', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'setMode' },
              { target: 'active', actions: assign({ mode: 'playing' }) },
            ],
            SYNC: [
              { guard: ({ event }) => event.mode === 'examine', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'modal', target: 'modal', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'bag', target: 'bag', actions: 'syncAll' },
              { target: 'active', actions: 'syncAll' },
            ],
          },
        },
        bag: {
          on: {
            SET_MODE: [
              { guard: ({ event }) => event.mode === 'examine', target: 'examine', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'modal', target: 'modal', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'setMode' },
              { target: 'active', actions: assign({ mode: 'playing' }) },
            ],
            SYNC: [
              { guard: ({ event }) => event.mode === 'bag', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'examine', target: 'examine', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'modal', target: 'modal', actions: 'syncAll' },
              { target: 'active', actions: 'syncAll' },
            ],
          },
        },
        modal: {
          on: {
            SET_MODE: [
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'examine', target: 'examine', actions: 'setMode' },
              { guard: ({ event }) => event.mode === 'bag', target: 'bag', actions: 'setMode' },
              { target: 'active', actions: assign({ mode: 'playing' }) },
            ],
            SYNC: [
              { guard: ({ event }) => event.mode === 'modal', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'defeat', target: 'defeat', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'examine', target: 'examine', actions: 'syncAll' },
              { guard: ({ event }) => event.mode === 'bag', target: 'bag', actions: 'syncAll' },
              { target: 'active', actions: 'syncAll' },
            ],
          },
        },
        defeat: {
          on: {
            SET_MODE: { target: 'active', actions: 'setMode' },
            SYNC: [
              { guard: ({ event }) => event.mode === 'defeat', actions: 'syncAll' },
              { target: 'active', actions: 'syncAll' },
            ],
          },
        },
      },
    },
    camera: {
      initial: 'posed',
      states: {
        posed: {
          on: {
            SET_CAMERA: [
              { guard: ({ event }) => event.cameraMode === 'live', target: 'live', actions: 'setCameraMode' },
              { guard: ({ event }) => event.cameraMode === 'freeCam', target: 'freeCam', actions: 'setCameraMode' },
            ],
            SYNC: [
              { guard: ({ event }) => event.cameraMode === 'live', target: 'live', actions: 'syncAll' },
              { guard: ({ event }) => event.cameraMode === 'freeCam', target: 'freeCam', actions: 'syncAll' },
            ],
          },
        },
        live: {
          on: {
            SET_CAMERA: [
              { guard: ({ event }) => event.cameraMode === 'posed', target: 'posed', actions: 'setCameraMode' },
              { guard: ({ event }) => event.cameraMode === 'freeCam', target: 'freeCam', actions: 'setCameraMode' },
            ],
            SYNC: [
              { guard: ({ event }) => event.cameraMode === 'posed', target: 'posed', actions: 'syncAll' },
              { guard: ({ event }) => event.cameraMode === 'freeCam', target: 'freeCam', actions: 'syncAll' },
            ],
          },
        },
        freeCam: {
          on: {
            SET_CAMERA: [
              { guard: ({ event }) => event.cameraMode === 'posed', target: 'posed', actions: 'setCameraMode' },
              { guard: ({ event }) => event.cameraMode === 'live', target: 'live', actions: 'setCameraMode' },
            ],
            SYNC: [
              { guard: ({ event }) => event.cameraMode === 'posed', target: 'posed', actions: 'syncAll' },
              { guard: ({ event }) => event.cameraMode === 'live', target: 'live', actions: 'syncAll' },
            ],
          },
        },
      },
    },
  },
});

export function createGameState({ mode = 'playing', cameraMode = 'posed' } = {}) {
  const actor = createActor(manorMachine);
  actor.start();
  actor.send({ type: 'SYNC', mode, cameraMode });

  const ctx = () => actor.getSnapshot().context;
  const setMode = (next) => {
    const cur = ctx().mode;
    if (next && next !== cur) actor.send({ type: 'SET_MODE', mode: next });
  };
  const setCameraMode = (next) => {
    const cur = ctx().cameraMode;
    if (next && next !== cur) actor.send({ type: 'SET_CAMERA', cameraMode: next });
  };
  const sync = ({ mode: m, cameraMode: c } = {}) => {
    const cur = ctx();
    const nm = m && VALID_MODES.has(m) ? m : cur.mode;
    const nc = c && VALID_CAM_MODES.has(c) ? c : cur.cameraMode;
    if (nm !== cur.mode || nc !== cur.cameraMode) {
      actor.send({ type: 'SYNC', mode: nm, cameraMode: nc });
    }
    return snapshot();
  };

  /** Computes the highest-priority activity mode from live UI subsystem queries. */
  const resolveMode = ({ intro = false, defeat = false, examining = false, modal = false, bag = false } = {}) => {
    if (intro) return 'intro';
    if (defeat) return 'defeat';
    if (examining) return 'examine';
    if (modal) return 'modal';
    if (bag) return 'bag';
    return 'playing';
  };
  const resolveCameraMode = ({ freeCam = false, posed = false } = {}) => (freeCam ? 'freeCam' : posed ? 'posed' : 'live');

  const isUiOpen = () => {
    const m = ctx().mode;
    return m === 'bag' || m === 'modal' || m === 'intro' || m === 'defeat';
  };
  const isExamining = () => ctx().mode === 'examine';
  const isEnemiesResting = () => ctx().mode !== 'playing';
  const isPosed = () => ctx().cameraMode === 'posed';
  const isFreeCam = () => ctx().cameraMode === 'freeCam';
  const isLive = () => ctx().cameraMode === 'live';
  const canMove = () => ctx().mode === 'playing' && !isFreeCam();
  const canAim = () => ctx().mode === 'playing' && !isFreeCam();
  const canFire = () => ctx().mode === 'playing' && !isFreeCam();

  const snapshot = () => {
    const { mode: m, cameraMode: c } = ctx();
    return {
      backend: 'xstate',
      mode: m,
      cameraMode: c,
      uiOpen: m === 'bag' || m === 'modal' || m === 'intro' || m === 'defeat',
      examining: m === 'examine',
      live: c === 'live',
      posed: c === 'posed',
      freeCam: c === 'freeCam',
      enemiesResting: m !== 'playing',
      canMove: m === 'playing' && c !== 'freeCam',
    };
  };

  return {
    setMode,
    setCameraMode,
    sync,
    resolveMode,
    resolveCameraMode,
    isUiOpen,
    isExamining,
    isEnemiesResting,
    isPosed,
    isFreeCam,
    isLive,
    canMove,
    canAim,
    canFire,
    snapshot,
    stop: () => actor.stop(),
  };
}
