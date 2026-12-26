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

export function createBag({ hud, canvas, examiner, sound, getEquipped, equip, examine, isBlocked, canUse, onUse, counts = {} }) {
  const items = [];
  let selected = null;
  let open = false;
  let tab = 'items';     // 'items' | 'notes'
  let notes = [];        // [{ id, title, text }], oldest first
  let unseenNotes = false;

  const root = el('div', 'bag');
  const chip = el('button', 'bag-chip');
  chip.type = 'button';
  const toasts = el('div', 'bag-toasts');
  toasts.setAttribute('role', 'status');
  const panel = el('aside', 'bag-panel');
  const header = el('header');
  const closeBtn = el('button', 'bag-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close bag');
  const tabs = el('div', 'bag-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabItems = el('button', 'bag-tab', 'Items');
  const tabNotes = el('button', 'bag-tab', 'Notes');
  for (const b of [tabItems, tabNotes]) { b.type = 'button'; b.setAttribute('role', 'tab'); }
  tabs.append(tabItems, tabNotes);
  header.append(el('h2', '', 'Bag'), tabs, closeBtn);
  const grid = el('div', 'bag-grid');
  const detail = el('div', 'bag-detail');
  const notesView = el('div', 'bag-notes');
  panel.append(header, grid, detail, notesView);
  root.append(chip, toasts, panel);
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
    if (canUse?.(selected)) {
      actions.append(button('Use', () => { const def = selected; setOpen(false); onUse(def); }, true));
    }
    for (const a of actionsFor(selected)) {
      actions.append(button(a.text, () => { a.run(); setOpen(false); }, a.primary));
    }
    actions.append(button('Examine', () => {
      const def = selected;
      setOpen(false);
      examine(def.object, def, actionsFor(def));
    }));
    detail.replaceChildren(el('h3', '', selected.stack ? `${selected.name} ×${count(stackKey(selected))}` : selected.name), el('p', '', selected.text), actions);
  }

  function renderNotes() {
    const list = [...notes].reverse().map((n) => {
      const card = el('article', 'bag-note');
      card.append(el('h3', '', n.title), el('p', '', n.text));
      return card;
    });
    notesView.replaceChildren(...(list.length ? list : [el('p', 'bag-empty', 'Nothing noted yet.')]));
  }

  function renderTabs() {
    tabItems.setAttribute('aria-selected', String(tab === 'items'));
    tabNotes.setAttribute('aria-selected', String(tab === 'notes'));
    tabItems.classList.toggle('on', tab === 'items');
    tabNotes.classList.toggle('on', tab === 'notes');
    tabNotes.textContent = notes.length ? `Notes · ${notes.length}` : 'Notes';
    grid.hidden = detail.hidden = tab !== 'items';
    notesView.hidden = tab !== 'notes';
  }

  function render() {
    renderTabs();
    renderNotes();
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
        if (def.stack) cell.append(el('i', 'bag-count', `×${count(stackKey(def))}`));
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
    if (unseenNotes) {
      const dot = el('i', 'bag-dot');
      dot.setAttribute('aria-label', 'New note');
      chip.append(dot);
    }
  }

  function setTab(next) {
    tab = next;
    if (tab === 'notes') unseenNotes = false;
    render();
  }
  tabItems.addEventListener('click', (e) => { setTab('items'); if (e.detail !== 0) tabItems.blur(); });
  tabNotes.addEventListener('click', (e) => { setTab('notes'); if (e.detail !== 0) tabNotes.blur(); });

  function setOpen(on) {
    if (open === on || (on && isBlocked())) return;
    open = on;
    root.classList.toggle('open', open);
    if (open) {
      document.exitPointerLock?.();
      if (!items.includes(selected)) selected = items[0] ?? null;
      if (tab === 'notes') unseenNotes = false;
      render();
    } else if (panel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    sound.play(open ? 'bag-open' : 'bag-close');
  }

  /** A short message docked bottom-left above the bag button. Several can stack. */
  function showToast(text, ms = 2400) {
    const t = el('div', 'bag-toast', text);
    toasts.append(t);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    requestAnimationFrame(() => t.classList.add('on'));
    setTimeout(() => {
      t.classList.remove('on');
      setTimeout(() => t.remove(), 300);
    }, ms);
  }

  function add(def, announce = true) {
    if (items.includes(def) || items.length >= SLOTS) return false;
    items.push(def);
    selected = def;
    render();
    if (announce) showToast(`${def.name} added to bag`);
    return true;
  }

  function remove(def) {
    const i = items.indexOf(def);
    if (i < 0) return false;
    items.splice(i, 1);
    if (selected === def) selected = items[0] ?? null;
    render();
    return true;
  }

  // Things that stack (cartridges, tonic) share one slot. `counts` is the saved tally, by item/stack id.
  const stackKey = (def) => def.stackId ?? def.id;
  const count = (id) => counts[id] ?? 0;
  /** Puts up to `n` more on the pile. Returns how many fitted. */
  function addStack(def, n = def.stack.pickup) {
    const key = stackKey(def);
    const fits = Math.min(n, def.stack.max - count(key));
    if (fits <= 0) { showToast(`No room for more ${def.name.toLowerCase()}`); return 0; }
    if (!items.some((d) => stackKey(d) === key) && !add(def, false)) return 0;
    counts[key] = count(key) + fits;
    render();
    showToast(`${def.name} ×${fits}`);
    return fits;
  }
  /** Takes up to `n` off the pile; an empty pile leaves the bag. Returns how many there were. */
  function takeStack(id, n = 1) {
    const got = Math.min(n, count(id));
    if (!got) return 0;
    counts[id] -= got;
    const def = items.find((d) => stackKey(d) === id);
    if (counts[id] <= 0) { delete counts[id]; if (def) remove(def); } else render();
    return got;
  }

  /** Replace the notes list. `fresh` marks a newly arrived note: a dot on the chip until the Notes tab is seen. */
  function setNotes(list, fresh = false) {
    notes = list.slice();
    if (fresh && !(open && tab === 'notes')) unseenNotes = true;
    render();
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
    add, remove, addStack, takeStack, count, handleKey, setOpen, refresh: render, toast: showToast, setNotes,
    isOpen: () => open,
    ids: () => items.map((d) => stackKey(d)),
    noteCount: () => notes.length,
    hasUnseenNotes: () => unseenNotes,
  };
}
