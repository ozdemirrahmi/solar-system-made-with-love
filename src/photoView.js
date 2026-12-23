import { button, element } from './elements.js';
import { strings } from './strings.js';

export const photoUrl = base64 => `data:image/jpeg;base64,${base64}`;

// One photo over the whole page. Its small version shows until it is loaded.
export class PhotoView {
  constructor(before) {
    this.root = element('section', 'photo-view');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.hidden = true;
    // Beside the photo and the buttons.
    this.root.addEventListener('click', event => { if (event.target === this.root) this.close(); });
    before.after(this.root);
  }

  get open() {
    return !this.root.hidden;
  }

  // `load` gives the large photo; `remove` (null: not allowed) deletes it.
  // Both may fail.
  show({ title, thumb, load, remove }) {
    const image = element('img', '');
    image.alt = title;
    image.src = photoUrl(thumb);
    this.message = element('p', 'photo-view__message');
    this.message.setAttribute('role', 'status');
    this.actions = element('div', 'photo-view__actions');
    const close = button('×', () => this.close(), 'photo-view__close');
    close.setAttribute('aria-label', strings.closePhoto);
    this.root.setAttribute('aria-label', title);
    this.root.replaceChildren(image, this.message, this.actions, close);
    this.root.hidden = false;
    close.focus();
    if (remove) this.offerRemoval(remove);
    load().then(data => { image.src = photoUrl(data); }, () => {
      if (image.isConnected) this.message.textContent = strings.photoNotLoaded;
    });
  }

  offerRemoval(remove) {
    this.message.textContent = '';
    this.actions.replaceChildren(button(strings.noteDelete, () => {
      this.message.textContent = strings.photoDeleteQuestion;
      this.actions.replaceChildren(
        button(strings.noteDeleteConfirm, async () => {
          this.actions.replaceChildren();
          try {
            await remove();
            this.close();
          } catch {
            this.offerRemoval(remove);
            this.message.textContent = strings.photoNotDeleted;
          }
        }, 'primary'),
        button(strings.noteCancel, () => this.offerRemoval(remove))
      );
    }));
  }

  close() {
    this.root.hidden = true;
    this.root.replaceChildren();
  }
}
