/**
 * Inventory grid, docked to the left edge. Tab (or I) opens it. Slot pictures are rendered from
 * the items' own 3D geometry, so there are no icon assets to maintain.
 */

const SLOTS = 12;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createBag({ hud, canvas, examiner, sound, getEquipped, equip, examine, isBlocked }) {
  const items = [];
  let selected = null;
  let open = false;

  const root = el('div', 'bag');
  const chip = el('button', 'bag-chip');
  chip.type = 'button';
  const toast = el('div', 'bag-toast');
  const panel = el('aside', 'bag-panel');
  const header = el('header');
  const closeBtn = el('button', 'bag-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close bag');
  header.append(el('h2', '', 'Bag'), closeBtn);
  const grid = el('div', 'bag-grid');
  const detail = el('div', 'bag-detail');
  panel.append(header, grid, detail);
  root.append(chip, toast, panel);
  hud.append(root);

  function button(text, onClick, primary = false) {
    const b = el('button', primary ? 'ix-btn primary' : 'ix-btn', text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function actionsFor(def) {
    if (!def.equip) return [];
    const held = getEquipped() === def.equip;
    return [{ text: held ? 'Put away' : 'Hold', primary: !held, run: () => equip(held ? null : def.equip) }];
  }

  function renderDetail() {
    if (!selected) {
      detail.replaceChildren(el('p', 'bag-empty', items.length ? 'Select an item.' : 'Nothing here yet.'));
      return;
    }
    const actions = el('div', 'ix-actions');
    for (const a of actionsFor(selected)) {
      actions.append(button(a.text, () => { a.run(); setOpen(false); }, a.primary));
    }
    actions.append(button('Examine', () => {
      const def = selected;
      setOpen(false);
      examine(def.object, def, actionsFor(def));
    }));
    detail.replaceChildren(el('h3', '', selected.name), el('p', '', selected.text), actions);
  }

  function render() {
    const cells = [];
    for (let i = 0; i < SLOTS; i++) {
      const def = items[i];
      const cell = el('button', 'bag-slot');
      cell.type = 'button';
      if (!def) {
        cell.disabled = true;
        cell.setAttribute('aria-label', 'Empty slot');
      } else {
        cell.setAttribute('aria-label', def.name);
        cell.title = def.name;
        const img = el('img');
        img.alt = '';
        img.src = (def.iconUrl ??= examiner.icon(def.object, def.view));
        cell.append(img);
        cell.classList.toggle('selected', def === selected);
        if (def.equip && def.equip === getEquipped()) cell.append(el('i', 'bag-held', 'In hand'));
        cell.addEventListener('click', (e) => {
          selected = def;
          render();
          // Only keyboard activation (detail 0) keeps focus; after a mouse click, Tab must close the bag.
          if (e.detail === 0) grid.children[items.indexOf(def)]?.focus();
        });
      }
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
    renderDetail();
    chip.replaceChildren(el('span', '', `Bag · ${items.length}`), el('kbd', '', 'Tab'));
  }

  function setOpen(on) {
    if (open === on || (on && isBlocked())) return;
    open = on;
    root.classList.toggle('open', open);
    if (open) {
      document.exitPointerLock?.();
      if (!items.includes(selected)) selected = items[0] ?? null;
      render();
    } else if (panel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    sound.play(open ? 'bag-open' : 'bag-close');
  }

  let toastTimer = 0;
  function add(def, announce = true) {
    if (items.includes(def) || items.length >= SLOTS) return false;
    items.push(def);
    selected = def;
    render();
    if (announce) {
      toast.textContent = `${def.name} added to bag`;
      toast.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('on'), 2400);
    }
    return true;
  }

  chip.addEventListener('click', () => { chip.blur(); setOpen(!open); });
  closeBtn.addEventListener('click', () => setOpen(false));
  // A click on the room behind the bag closes it.
  canvas.addEventListener('mousedown', () => setOpen(false));

  /** Returns true if the key was used here and the rest of the app should ignore it. */
  function handleKey(e) {
    const inUi = document.activeElement && document.activeElement !== document.body && document.activeElement !== canvas;
    // Tab keeps its normal job of moving focus while the user is inside the control panel or bag.
    const tab = e.code === 'Tab' && !e.shiftKey && !inUi;
    if ((tab || e.key.toLowerCase() === 'i') && !e.repeat) {
      if (!open && isBlocked()) return false;
      e.preventDefault();
      setOpen(!open);
      return true;
    }
    if (!open) return false;
    if (e.code === 'Escape') { setOpen(false); return true; }
    return true;
  }

  render();
  return {
    add, handleKey, setOpen, refresh: render,
    isOpen: () => open,
    ids: () => items.map((d) => d.id),
  };
}
