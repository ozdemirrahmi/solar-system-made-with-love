import lock from '../data/password.json';
import { opensLock } from './password.js';
import { strings } from './strings.js';

// The password field of the opening. The opening text stays until `accepted`.
// With a database connected its API knows the passwords, otherwise
// data/password.json does.
export class PasswordField {
  constructor(form, memories) {
    this.form = form;
    this.memories = memories;
    this.input = form.querySelector('input');
    this.error = form.querySelector('.intro-password__error');
    this.accepted = false;
    this.checking = false;
    this.input.placeholder = strings.passwordPlaceholder;
    this.input.setAttribute('aria-label', strings.passwordPlaceholder);
    form.querySelector('button').setAttribute('aria-label', strings.passwordEnter);
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.submit();
    });
    this.input.addEventListener('input', () => this.showError(''));
    // With touch this would bring up the keyboard over the opening.
    if (window.matchMedia('(pointer: fine)').matches) this.input.focus();
  }

  async submit() {
    if (this.checking || this.accepted || !this.input.value) return;
    this.checking = true;
    const { connected } = this.memories;
    try {
      this.accepted = connected
        ? await this.memories.enter(this.input.value)
        : await opensLock(lock, this.input.value);
      if (!this.accepted) this.showError(strings.passwordWrong);
    } catch (error) {
      // Without a database: browsers offer crypto.subtle on https and
      // localhost only.
      this.showError(connected
        ? strings.databaseErrors[error.message] ?? strings.databaseErrors.unreachable
        : strings.passwordUnavailable);
    }
    this.checking = false;
    if (!this.accepted) {
      this.input.select();
      return;
    }
    this.input.value = '';
    this.input.blur();
    this.input.disabled = true;
    this.form.classList.add('accepted');
    // iOS can leave the page scrolled after its keyboard closes.
    window.scrollTo(0, 0);
  }

  showError(text) {
    this.error.textContent = text;
    this.form.classList.toggle('wrong', Boolean(text));
  }
}
