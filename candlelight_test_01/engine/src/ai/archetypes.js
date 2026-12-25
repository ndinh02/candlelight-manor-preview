import { buildWaxServant } from './waxPlaceholder.js';

/** The household (bible 02 §3.1). Speeds in m/s, ranges in m, times in s. */
export const ARCHETYPES = {
  wax_servant: {
    name: 'Wax-bound servant', clips: 'wax', sounds: 'enemy-wax',
    hp: 110, stagger: 80, radius: 0.27, height: 1.72, eye: 1.55,
    patrol: 0.78, chase: 1.65,
    sight: 10, fov: 110, sightGain: 1.0, hearing: 1.0,
    attack: { range: 1.5, windup: 0.62, active: 0.14, recovery: 0.85, damage: 24, lunge: 1.2 },
    blind: 0.8,
    glb: './assets/models/enemies/wax_servant.glb',
    build: buildWaxServant,
  },
};

/** What a hit does, by zone: [damage, stagger]. A gun's own numbers already hold its head multiplier. */
export const ZONES = { head: [1.0, 1.0], torso: [1.0, 1.0], arm: [0.85, 1.25], leg: [0.80, 1.85] };

/** Who starts where. `route` is walked in order; `retreat` is where they go when the player is out of reach in the safe room. */
export const HOUSEHOLD = [
  { id: 'cloister-servant', arch: 'wax_servant', room: 'zone_d', route: [[-5.75, -2.75], [-5.6, -6.2], [-5.55, -10.3], [-5.7, -7.2]], retreat: [-4.68, -11.08] },
  { id: 'atelier-servant', arch: 'wax_servant', room: 'zone_f', route: [[-10.6, -9.7], [-8.4, -10.7], [-10.9, -7.6]], retreat: [-8.3, -10.8] },
];
