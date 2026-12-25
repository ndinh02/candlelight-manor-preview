/** What happens when the player has nothing left: the dark, one line, and waking somewhere quieter. */
const LINES = {
  ledger: ['The page remembers', 'You come to at the steward\'s desk with ink on your fingers. Someone has turned the lamp up.'],
  hall: ['Not yet', 'You come to on the marble of the hall. The candles are the same length they were.'],
};
const el = (tag, cls, text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };

/** `onWake()` puts everything back; `sealed()` says whether a ledger page was signed. */
export function createDefeat({ onWake, sealed }) {
  const pain = el('div', 'hurt-edge'), fall = el('div', 'fall'), title = el('h2', ''), line = el('p', ''), wake = el('button', 'ix-btn primary', 'Get up');
  pain.setAttribute('aria-hidden', 'true');
  fall.setAttribute('role', 'dialog'); fall.setAttribute('aria-modal', 'true'); fall.setAttribute('aria-label', 'You fell');
  wake.type = 'button';
  const card = el('div', 'fall-card');
  card.append(title, line, wake); fall.append(card);
  document.body.append(pain, fall);
  let active = false, fade = 0;

  wake.addEventListener('click', () => {
    if (!active) return;
    onWake();
    active = false;
    fall.classList.remove('on');
    pain.classList.remove('low');
    wake.blur();
  });
  // While the card is up nothing else hears the keyboard. Enter and Space still press the button.
  window.addEventListener('keydown', (e) => { if (active) e.stopPropagation(); }, true);

  return {
    active: () => active,
    /** A blow landed: the edges of the picture redden for a moment, and stay a little red while the player is weak. */
    flash(hp) {
      clearTimeout(fade);
      pain.classList.add('on');
      fade = setTimeout(() => pain.classList.remove('on'), 160);
      pain.classList.toggle('low', hp > 0 && hp < 30);
    },
    healed(hp) { if (hp >= 30) pain.classList.remove('low'); },
    fall() {
      if (active) return;
      active = true;
      [title.textContent, line.textContent] = LINES[sealed() ? 'ledger' : 'hall'];
      document.exitPointerLock?.();
      fall.classList.add('on');
      wake.focus({ preventScroll: true });
    },
  };
}
