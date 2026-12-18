/**
 * Shared contract for the escape puzzle. Three features are built in parallel against this file
 * (see ../PUZZLE.md). Do not change names or values here without telling the other authors.
 */

/** The box's four-digit code: the time the pocket watch stopped (11:47). */
export const CODE = '1147';

/** Item ids (the `id` of an item def in items.js). */
export const ITEM = {
  key: 'key',
  pick: 'pick',
  torch: 'flashlight',
  letter: 'letter',
  watch: 'watch',
};

/** Things in the room that items can be used on. */
export const TARGET = {
  door: 'door',
  drawer: 'drawer',
  box: 'box',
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
};

export function announceClue(id, title, text) {
  window.dispatchEvent(new CustomEvent(EVENT.clue, { detail: { id, title, text } }));
}

export function giveItem(id) {
  window.dispatchEvent(new CustomEvent(EVENT.give, { detail: { id } }));
}
