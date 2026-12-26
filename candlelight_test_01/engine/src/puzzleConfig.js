/**
 * Shared contract for the escape puzzle. Three features are built in parallel against this file
 * (see ../PUZZLE.md). Do not change names or values here without telling the other authors.
 */

/** The box's four-digit code: the time the pocket watch stopped (11:47). */
export const CODE = '1147';

/** 'demo': the brass key opens the hall's front door and that is the end. 'full' (?mode=full): it opens the west door, and the front door wants another key. */
export const CAMPAIGN_MODE = 'demo';

/** Item ids (the `id` of an item def in items.js). */
export const ITEM = {
  key: 'key',
  pick: 'pick',
  torch: 'flashlight',
  letter: 'letter',
  watch: 'watch',
  masonKey: 'mason_key',
  winch_crank: 'winch_crank',
  crystal_prism: 'crystal_prism',
  escapement_wheel: 'escapement_wheel',
  chime_clapper: 'chime_clapper',
  hare_signet_key: 'hare_signet_key',
  coachGun: 'coach_gun',
  percussionPistol: 'percussion_pistol',
};

/** Things in the room that items can be used on. */
export const TARGET = {
  door: 'door',
  drawer: 'drawer',
  box: 'box',
  westDoor: 'west-door',
  slate: 'target_slate',
  mold: 'hare-mold',
  winch: 'target_winch',
  heliostat: 'target_heliostat',
  bell_low: 'bell_low',
  bell_mid: 'bell_mid',
  bell_high: 'bell_high',
  portal_gi: 'portal_gi',
  cradle: 'target_cradle',
};

/**
 * Window CustomEvents. Authors of a clue dispatch them; the puzzle core listens.
 *   manor:clue  detail { id, title, text }   a clue was found; the notes page records it once per id
 *   manor:give  detail { id }                give the player an item (the pick from under the bust)
 */
export const EVENT = {
  clue: 'manor:clue',
  give: 'manor:give',
};

/** Clue ids, one per discoverable clue, so notes never duplicate. */
export const CLUE = {
  letter: 'letter',
  bust: 'bust-underside',
  portrait: 'portrait-digits',
  watch: 'watch-time',
  door: 'door-lock',
  box: 'box-nudge',
  workman_fled: 'workman-fled',
  atelier_slate: 'atelier-slate',
  mold_seam: 'mold-seam',
  chime_order: 'chime-order',
  cistern_plaques: 'cistern-plaques',
  midnight_truth: 'midnight-truth',
};

export function announceClue(id, title, text) {
  window.dispatchEvent(new CustomEvent(EVENT.clue, { detail: { id, title, text } }));
}

export function giveItem(id) {
  window.dispatchEvent(new CustomEvent(EVENT.give, { detail: { id } }));
}
