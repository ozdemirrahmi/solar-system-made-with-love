import { strings } from './strings.js';

const PICK_INTERVAL_MS = 50;

// The hidden item of the body the camera is at: hovering shows what it keeps,
// a click opens its bubble, where a note and photos are added, changed and
// deleted as on the provinces. An item that keeps nothing says that its data
// is encrypted.
export class ItemView {
  constructor({ canvas, camera, solarSystem, notes }) {
    Object.assign(this, { canvas, camera, solarSystem, notes });
    this.hovered = false;
    this.pointer = null;
    this.lastPickAt = 0;
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse') return;
      this.pointer = { x: event.clientX, y: event.clientY, dragging: event.buttons !== 0 };
    }, { passive: true });
    canvas.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') this.pointer = null;
    }, { passive: true });
  }

  // The item whose bubble a click has opened.
  get selected() {
    return Boolean(this.notes.selected?.item);
  }

  // The body stands still meanwhile, or the item would turn away.
  get busy() {
    return this.hovered || this.selected;
  }

  at(clientX, clientY, touch) {
    const item = this.solarSystem.item;
    const rect = this.canvas.getBoundingClientRect();
    return item?.isAt(clientX, clientY, this.camera, rect, touch) ? item : null;
  }

  // A click or tap: on the item it opens the bubble, beside it it closes it.
  // False when neither is the case.
  tap(event) {
    const touch = event.pointerType !== 'mouse';
    const item = this.at(event.clientX, event.clientY, touch);
    if (item) this.notes.open(this.placeOf(item), touch);
    else if (this.selected) this.notes.leave();
    else return false;
    return true;
  }

  // As the note bubble knows it.
  placeOf(item) {
    return { id: `item/${item.body.data.id}`, title: item.data.name, empty: strings.itemEmpty, beside: true, item };
  }

  // After the scene is rendered, so the bubble stands where the item is.
  // `active`: the camera is at the body, not on its way.
  update(now, active) {
    if (now - this.lastPickAt >= PICK_INTERVAL_MS || !active) {
      this.lastPickAt = now;
      const { pointer } = this;
      this.hover(active && pointer && !pointer.dragging ? this.at(pointer.x, pointer.y, false) : null);
    }
    this.solarSystem.itemLit = this.busy;
    const item = this.notes.place?.item;
    if (!item) return;
    const spot = item.spot(this.camera, this.canvas.getBoundingClientRect());
    if (spot) this.notes.placeAt(spot);
  }

  hover(item) {
    this.hovered = Boolean(item);
    this.canvas.classList.toggle('on-item', this.hovered);
    this.notes.preview(item && this.placeOf(item));
  }
}
