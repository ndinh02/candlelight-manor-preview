import { BehaviourTree, State } from 'mistreevous';

/**
 * Modular enemy AI behavior tree built with mistreevous (MDSL).
 * All timers are driven by simulated `dt` passed from enemyManager.js so hand-stepped
 * headless runs (verify_engine.mjs) remain 100% deterministic — no wall-clock `wait` nodes.
 */
export const ENEMY_BT_MDSL = `
root {
  selector {
    sequence {
      condition [IsDowned]
      action [HoldDowned]
    }
    sequence {
      condition [IsStaggered]
      action [ProcessStagger]
    }
    sequence {
      condition [IsSafeRoomBlocked]
      action [HandleSafeRoom]
    }
    sequence {
      condition [IsAttacking]
      action [RunAttack]
    }
    sequence {
      condition [IsChasing]
      action [RunChase]
    }
    sequence {
      condition [IsSuspicious]
      action [RunSuspicious]
    }
    sequence {
      condition [IsInvestigating]
      action [RunInvestigate]
    }
    action [RunPatrol]
  }
}
`;

/**
 * Attaches a mistreevous BehaviourTree to an enemy record `e`.
 * `hooks` provides the manager's sensing/combat/navigation callbacks.
 */
export function createEnemyBT(e, hooks) {
  let stepDt = 0;

  const agent = {
    IsDowned: () => e.state === 'downed',
    HoldDowned: () => State.SUCCEEDED,

    IsStaggered: () => e.state === 'staggered',
    ProcessStagger: () => {
      if (e.rage) {
        e.rage = false;
        e.S = 1;
        e.immune = hooks.IMMUNE;
        e.known = [hooks.player.x, hooks.player.z];
        e.yaw = Math.atan2(hooks.player.x - e.x, hooks.player.z - e.z);
        if (e.los && e.dist < e.arch.attack.range * 1.7) hooks.enter(e, 'attack', { struck: false });
        else hooks.enter(e, 'chase', { lost: 0 });
        hooks.say(e, 'attack', { gain: 0.95, priority: 2 });
        return State.SUCCEEDED;
      }
      if (e.t > e.down) {
        e.immune = hooks.IMMUNE;
        if (e.los) hooks.spot(e);
        else hooks.enter(e, 'suspicious', { atKnown: false, S: Math.max(e.S, 0.6) });
        return State.SUCCEEDED;
      }
      return State.SUCCEEDED;
    },

    IsSafeRoomBlocked: () => {
      if (hooks.player.room !== 'zone_e') return false;
      if (e.hold > 0) return true;
      if (['chase', 'suspicious', 'investigate'].includes(e.state) && !e.rattled) {
        e.S = Math.min(e.S, 0.2);
        e.hold = hooks.LISTEN;
        e.rattled = false;
        hooks.enter(e, 'suspicious', { atKnown: false });
        return true;
      }
      return false;
    },
    HandleSafeRoom: () => {
      const dt = stepDt;
      if (e.hold > 0) {
        // The clock runs once standing outside the door, or if the enemy cannot reach zone_d.
        if (e.atKnown || e.room !== 'zone_d' || e.t > 14) e.hold -= dt;
        if (e.atKnown) {
          const [wx, wz] = hooks.nav.midOf(hooks.nav.portal('portal_de'));
          e.face = Math.atan2(wx - e.x, wz - e.z);
        }
        if (e.hold < hooks.LISTEN - 1.6 && !e.rattled && !e.tried && e.room === 'zone_d') {
          e.tried = true;
          hooks.rattleDoor('portal_de');
        }
        if (e.hold <= 0) {
          e.S = 0;
          e.tried = false;
          e.rattled = true;
          hooks.enter(e, 'patrol', { wait: 0 });
          return State.SUCCEEDED;
        }
      }
      return State.SUCCEEDED;
    },

    IsAttacking: () => e.state === 'attack',
    RunAttack: () => {
      const { attack } = e.arch;
      if (e.t < attack.windup) {
        e.face = Math.atan2(hooks.player.x - e.x, hooks.player.z - e.z);
      }
      if (!e.struck && e.t >= attack.windup) {
        e.struck = true;
        hooks.strike(e);
      }
      if (e.state === 'attack' && e.t > attack.windup + attack.active + attack.recovery) {
        hooks.enter(e, 'chase', { lost: 0 });
        return State.SUCCEEDED;
      }
      return State.SUCCEEDED;
    },

    IsChasing: () => e.state === 'chase',
    RunChase: () => {
      const dt = stepDt;
      if (e.los) {
        e.lost = 0;
        e.known = [hooks.player.x, hooks.player.z];
      } else {
        e.lost += dt;
        if (e.lost > hooks.LOSE) {
          e.S = 0.8;
          hooks.enter(e, 'suspicious', { atKnown: false });
          return State.SUCCEEDED;
        }
        if (e.lost < 0.7) e.known = [hooks.player.x, hooks.player.z];
      }
      // Subtle light-shy lateral weave for Vesper Stalker when partially lit by bull's-eye beam.
      if (e.archId === 'vesper_stalker' && e.glare > 0.04 && !e.blinded) {
        e.weaveSide = e.weaveSide ?? (Math.random() < 0.5 ? -1 : 1);
      } else {
        e.weaveSide = 0;
      }
      // Flanking offset when multiple enemies chase the player simultaneously.
      e.flankOffset = hooks.flankOffsetOf(e);
      if (e.los && e.dist <= e.arch.attack.range && e.facing > 0.82 && hooks.player.out) {
        hooks.enter(e, 'attack', { struck: false });
        hooks.say(e, 'attack', { gain: 0.95, priority: 2 });
        return State.SUCCEEDED;
      }
      return State.SUCCEEDED;
    },

    IsSuspicious: () => e.state === 'suspicious',
    RunSuspicious: () => {
      if (e.V >= 0.2) {
        e.face = Math.atan2(hooks.player.x - e.x, hooks.player.z - e.z);
      }
      if (e.S >= 1) {
        hooks.spot(e);
        return State.SUCCEEDED;
      }
      if (e.S <= 0) {
        hooks.enter(e, 'patrol', { wait: 1 });
        return State.SUCCEEDED;
      }
      return State.SUCCEEDED;
    },

    IsInvestigating: () => e.state === 'investigate',
    RunInvestigate: () => {
      const dt = stepDt;
      if (e.V >= 0.25) {
        hooks.enter(e, 'suspicious', { atKnown: false });
        hooks.say(e, 'alert', { gain: 0.8 });
        return State.SUCCEEDED;
      }
      if (e.arrived) {
        e.scan = (e.scan ?? 0) + dt;
        e.face = (e.base ??= e.yaw) + Math.sin(e.scan * 0.72) * 1.15 + Math.sin(e.scan * 1.44) * 0.12;
        if (e.scan > hooks.SCAN) {
          e.scan = 0;
          e.base = undefined;
          hooks.enter(e, 'patrol', { wait: 0 });
          return State.SUCCEEDED;
        }
      } else {
        e.scan = 0;
        e.base = undefined;
      }
      return State.SUCCEEDED;
    },

    RunPatrol: () => {
      const dt = stepDt;
      if (e.V >= 0.25) {
        hooks.enter(e, 'suspicious', { atKnown: false });
        hooks.say(e, 'alert', { gain: 0.8 });
        return State.SUCCEEDED;
      }
      if (e.wait > 0) e.wait -= dt;
      return State.SUCCEEDED;
    },
  };

  const tree = new BehaviourTree(ENEMY_BT_MDSL, agent);

  return {
    /** Steps the behavior tree by `dt` simulated seconds. */
    step(dt) {
      stepDt = dt;
      tree.step();
    },
    reset() {
      tree.reset();
    },
    /** Debug snapshot of the active branch/state. */
    state: () => tree.getState(),
    details: () => tree.getTreeNodeDetails?.() ?? null,
  };
}
