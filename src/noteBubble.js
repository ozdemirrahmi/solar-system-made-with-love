import { button, element } from './elements.js';
import { shrinkPhoto } from './photos.js';
import { PhotoView, photoUrl } from './photoView.js';
import { strings } from './strings.js';

// Space between the bubble and its place, and the edges of the screen (CSS px).
const GAP = 20;
const EDGE = 12;
// The tail keeps this far from the bubble's round corners.
const TAIL_EDGE = 24;
// As in server/api.js.
const MAX_TEXT = 20_000;
// Photos in the bubble that shows when the mouse is over a place.
const PREVIEW_PHOTOS = 3;

// The bubble of a place ({ id, title }). Hovering a place that has a note or
// photos shows them ('preview'); a click opens the bubble ('view'), where a
// note is added, changed ('edit') or deleted ('confirm') and photos are added
// and opened. Without a connected database the bubble says so when one tries.
// More about a place:
//   empty   what to say while it keeps nothing
//   beside  with touch, too, the bubble stands beside it and moves to the top
//           of the screen only while the user writes
export class NoteBubble {
  constructor(before, memories) {
    this.memories = memories;
    this.place = null;
    this.mode = null;
    this.touch = false;
    this.docked = false;
    this.busy = false;
    this.root = element('section', 'note-bubble');
    this.root.hidden = true;
    this.photoView = new PhotoView(before);
    // Place id -> what the bubble says about photos being added there.
    this.photoNews = new Map();
    this.adding = new Set();
    this.picker = element('input', '');
    this.picker.type = 'file';
    // iPhones turn their own format (HEIC) into JPEG for this list.
    this.picker.accept = 'image/jpeg,image/png,image/webp';
    this.picker.multiple = true;
    this.picker.hidden = true;
    this.picker.addEventListener('change', () => {
      this.addPhotos(this.pickingFor, [...this.picker.files]);
      this.picker.value = '';
    });
    before.after(this.root, this.picker);
  }

  // The place whose bubble was opened by a click.
  get selected() {
    return this.mode && this.mode !== 'preview' ? this.place : null;
  }

  // Mouse over a place (null: over none).
  preview(place) {
    if (this.selected) return;
    const shown = place && (place.empty || this.memories.get(place.id)) ? place : null;
    if (shown?.id === this.place?.id) return;
    this.touch = false;
    this.show(shown, shown && 'preview');
  }

  // Click or tap.
  async open(place, touch) {
    if (this.selected?.id === place.id || !await this.leave()) return;
    this.touch = touch;
    if (!this.adding.has(place.id)) this.photoNews.delete(place.id);
    this.show(place, 'view');
  }

  // Escape: closes the open photo, then the bubble. False: nothing was open.
  back() {
    if (this.photoView.open) this.photoView.close();
    else if (this.selected) this.leave();
    else return false;
    return true;
  }

  // Closes the bubble. Whatever was typed is kept: only "Vazgeç" drops it.
  // False when it could not be saved; then the bubble stays.
  async leave() {
    if (this.mode === 'edit' && !await this.save()) return false;
    this.show(null, null);
    return true;
  }

  async save() {
    const text = this.field.value.trim();
    const changed = text && text !== this.memories.get(this.place.id)?.text;
    return !changed || this.change(() => this.memories.set(this.place.id, { text }));
  }

  async change(action) {
    if (this.busy) return false;
    this.busy = true;
    this.message.textContent = strings.noteSaving;
    try {
      await action();
      return true;
    } catch (error) {
      console.warn(`Note: ${error?.message}`);
      this.message.textContent = strings.noteFailed;
      return false;
    } finally {
      this.busy = false;
    }
  }

  // Goes on when the bubble is closed or moves to another place.
  async addPhotos(place, files) {
    if (!files.length) return;
    let problem = '';
    this.adding.add(place.id);
    for (const [index, file] of files.entries()) {
      const count = files.length > 1 ? ` (${index + 1}/${files.length})` : '';
      this.tell(place, strings.photoAdding + count);
      const photo = await shrinkPhoto(file).catch(() => null);
      if (!photo) {
        problem = strings.photoUnreadable;
        continue;
      }
      try {
        await this.memories.addPhoto(place.id, photo);
      } catch (error) {
        console.warn(`Photo: ${error?.message}`);
        problem = strings.photoFailed;
      }
    }
    this.adding.delete(place.id);
    this.tell(place, problem);
  }

  tell(place, news) {
    this.photoNews.set(place.id, news);
    this.refresh(place);
  }

  refresh(place) {
    if (this.mode === 'view' && this.place.id === place.id) this.show(place, 'view');
  }

  // The small photos of the place. Their boxes are there at once, so the
  // bubble keeps its size while they load.
  photoRow() {
    const { place, mode, memories } = this;
    const count = memories.get(place.id)?.photos ?? 0;
    if (!count) return [];
    const most = mode === 'preview' ? PREVIEW_PHOTOS : Infinity;
    const row = element('div', 'note-bubble__photos');
    row.append(...Array.from({ length: Math.min(count, most) }, () => element('span', 'note-bubble__photo')));
    memories.photos(place.id).then(photos => row.replaceChildren(...photos.slice(0, most).map(({ id, thumb }, index) => {
      const image = element('img', '');
      image.src = photoUrl(thumb);
      image.alt = '';
      if (mode === 'preview') {
        const box = element('span', 'note-bubble__photo');
        box.append(image);
        return box;
      }
      const box = button('', () => this.photoView.show({
        title: place.title,
        thumb,
        load: () => memories.photo(place.id, id),
        remove: memories.editable ? async () => {
          await memories.removePhoto(place.id, id);
          this.refresh(place);
        } : null
      }), 'note-bubble__photo');
      box.setAttribute('aria-label', `${strings.photoOpen} ${index + 1}`);
      box.append(image);
      return box;
    })), () => { if (mode === 'view') this.message.textContent = strings.photosNotLoaded; });
    return [row];
  }

  show(place, mode) {
    this.place = place;
    this.mode = mode;
    // At the top of the screen, clear of the keyboard.
    this.docked = this.touch && (mode === 'edit' || !place?.beside);
    this.root.hidden = !mode;
    this.root.className = `note-bubble${mode === 'preview' ? ' is-preview' : ''}${this.docked ? ' docked' : ''}`;
    this.root.replaceChildren(...(mode ? this.content() : []));
    this.root.setAttribute('aria-label', place?.title ?? '');
    if (mode === 'edit') {
      this.field.focus();
      this.field.setSelectionRange(this.field.value.length, this.field.value.length);
    }
  }

  content() {
    const { place, mode, memories } = this;
    const kept = memories.get(place.id);
    const text = kept?.text;
    const title = element('h2', '', place.title);
    const note = text ? [element('p', 'note-bubble__text', text)]
      : !kept && place.empty ? [element('p', 'note-bubble__empty', place.empty)] : [];
    if (mode === 'preview') return [title, ...note, ...this.photoRow()];

    const to = next => () => this.show(place, next);
    const actions = (...buttons) => {
      const row = element('div', 'note-bubble__actions');
      row.append(...buttons);
      return row;
    };
    const close = button('×', () => this.leave(), 'note-bubble__close');
    close.setAttribute('aria-label', strings.closeBubble);
    this.message = element('p', 'note-bubble__message');
    this.message.setAttribute('role', 'status');
    if (mode === 'edit') {
      this.field = element('textarea', '');
      this.field.rows = 5;
      this.field.maxLength = MAX_TEXT;
      this.field.placeholder = strings.notePlaceholder;
      this.field.setAttribute('aria-label', strings.notePlaceholder);
      this.field.value = text ?? '';
      const save = async () => { if (await this.save()) this.show(place, 'view'); };
      return [title, this.field, this.message, actions(
        button(strings.noteSave, save, 'primary'), button(strings.noteCancel, to('view'))
      )];
    }
    if (mode === 'confirm') {
      this.message.textContent = strings.noteDeleteQuestion;
      const remove = async () => {
        if (await this.change(() => memories.remove(place.id))) this.show(place, 'view');
      };
      return [title, ...note, this.message, actions(
        button(strings.noteDeleteConfirm, remove, 'primary'), button(strings.noteCancel, to('view'))
      )];
    }
    this.message.textContent = this.photoNews.get(place.id) ?? '';
    if (memories.connected && !memories.editable) {
      if (!kept && !place.empty) this.message.textContent = strings.noteEmpty;
      return [close, title, ...note, ...this.photoRow(), this.message];
    }
    const start = action => (memories.connected ? action : () => { this.message.textContent = strings.databaseNeeded; });
    return [close, title, ...note, ...this.photoRow(), this.message, actions(
      ...(text
        ? [button(strings.noteEdit, to('edit')), button(strings.noteDelete, to('confirm'))]
        : [button(strings.noteAdd, start(to('edit')), 'primary')]),
      button(strings.photoAdd, start(() => {
        this.pickingFor = place;
        this.picker.click();
      }))
    )];
  }

  // Beside a point on the screen (`radius`: of what stands there): above it
  // where there is room, else below.
  placeAt({ x, y, radius = 0 }) {
    if (!this.mode || this.docked) {
      this.root.style.transform = '';
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = this.root;
    const left = Math.max(EDGE, Math.min(x - width / 2, window.innerWidth - width - EDGE));
    const gap = GAP + radius;
    const above = y - gap - height >= EDGE;
    const top = above ? y - gap - height : Math.min(y + gap, window.innerHeight - height - EDGE);
    this.root.classList.toggle('below', !above);
    this.root.style.setProperty('--tail', `${Math.max(TAIL_EDGE, Math.min(x - left, width - TAIL_EDGE))}px`);
    this.root.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
}
