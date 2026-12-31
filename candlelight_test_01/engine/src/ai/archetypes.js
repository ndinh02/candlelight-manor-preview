import { buildWaxServant } from './waxPlaceholder.js';
import { buildVesper } from './vesperPlaceholder.js';
import { buildWarden } from './wardenPlaceholder.js';

/** The household (bible 02 §3.1). Speeds in m/s, ranges in m, times in s. */
export const ARCHETYPES = {
  wax_servant: {
    name: 'Wax-bound servant', clips: 'wax', sounds: 'enemy-wax',
    hp: 110, stagger: 80, radius: 0.27, height: 1.72, eye: 1.55,
    patrol: 0.78, chase: 1.65, stepFor: 0.39, stepForChase: 0.59, // steps as long as in his recorded walk and run
    sight: 10, fov: 110, sightGain: 1.0, hearing: 1.0,
    attack: { range: 1.5, windup: 0.62, active: 0.14, recovery: 0.85, damage: 24, lunge: 1.2 },
    blind: 0.8,
    glb: './assets/models/enemies/wax_servant.glb',
    build: buildWaxServant,
    voice: { idle: 'groan', alert: 'groan', spot: 'groan', attack: 'attack', step: 'step', stagger: 'stagger', down: 'down' },
  },
  /** Nearly blind, hears everything. A narrow beam in its face stops it; a shot while it is stopped sets it off again. */
  vesper_stalker: {
    name: 'Vesper stalker', clips: 'vesper', sounds: 'enemy-vesper',
    hp: 85, stagger: 55, radius: 0.24, height: 1.90, eye: 1.45,
    patrol: 0.95, chase: 2.45,
    sight: 4, fov: 90, sightGain: 1.0, hearing: 1.85,
    attack: { range: 2.0, windup: 0.48, active: 0.14, recovery: 0.80, damage: 28, lunge: 4.2, lungeFor: 0.45 },
    blind: 3.2, blindDamage: 1.8, enragedBy: 20, // a noise of that radius ends the blindness in a lunge
    glb: './assets/models/enemies/vesper_stalker.glb',
    build: buildVesper,
    voice: { idle: 'whisper', alert: 'whisper', spot: 'shriek', attack: 'shriek', step: 'scrape', stagger: 'blind', down: 'blind', blind: 'blind', stepEvery: 2 },
  },
  /** One of him, everywhere. Armour, no fear of light, opens doors. He is walked round, not fought. */
  wing_warden: {
    name: 'Wing warden', clips: 'warden', sounds: 'enemy-warden',
    hp: 750, stagger: 160, radius: 0.36, height: 2.18, eye: 2.0,
    patrol: 0.90, chase: 1.95,
    sight: 13, fov: 120, sightGain: 1.0, hearing: 1.25,
    attack: { range: 2.1, windup: 0.78, active: 0.14, recovery: 1.0, damage: 38, lunge: 1.2 },
    blind: 0, // the slot is too narrow
    zones: { head: [1.5 / 2.6, 1], visor: [2.2, 3.0], torso: [0.35, 1], arm: [0.5, 1.25], leg: [0.5, 1.85] }, // a gun's own numbers already hold 2.6 for the head
    roams: true, // he is on his way round even when he is three rooms off
    kneel: 6.0, decay: 5, stepFor: 0.62,
    glb: './assets/models/enemies/wing_warden.glb',
    build: buildWarden,
    voice: { idle: 'bell', alert: 'alert', spot: 'alert', attack: 'swing', step: 'step', stagger: 'clang', down: 'clang', every: [4.5, 6.5] },
  },
};

/** What a hit does, by zone: [damage, stagger]. A gun's own numbers already hold its head multiplier. */
export const ZONES = { head: [1.0, 1.0], torso: [1.0, 1.0], arm: [0.85, 1.25], leg: [0.80, 1.85] };

/**
 * Who starts where. `full`: only in the whole house. `after`: a world event that has to have happened first.
 * `route` is walked in order (points in rooms that cannot be reached are passed over);
 * `retreat` is where they go when the player is out of reach in the safe room. */
export const HOUSEHOLD = [
  { id: 'cloister-servant', arch: 'wax_servant', room: 'zone_d', route: [[-5.75, -2.75], [-5.6, -6.2], [-5.55, -10.3], [-5.7, -7.2]], retreat: [-4.68, -11.08] },
  { id: 'atelier-servant', arch: 'wax_servant', room: 'zone_f', route: [[-10.6, -9.7], [-8.4, -10.7], [-10.9, -7.6]], retreat: [-8.3, -10.8] },
  { id: 'glasshouse-stalker', arch: 'vesper_stalker', full: true, room: 'zone_h', route: [[-8.2, -17.6], [-12.3, -14.4], [-8.4, -13.6], [-4.9, -16.4], [-3.2, -13.2]], retreat: [-8.2, -17.6] },
  // The clock has struck: the majordomo comes to see who is up. His round goes wide of the steward's door.
  { id: 'warden', arch: 'wing_warden', full: true, after: 'EVT_WINCH_TOLL', room: 'zone_a', route: [[0.2, -9.9], [-2.6, -9.2], [-5.6, -10.6], [-5.2, -13.0], [-3.4, -13.4], [2.2, -13.1], [0.0, -10.0], [2.6, -3.4], [6.4, -6.0]], retreat: [0.2, -9.9] },
];
