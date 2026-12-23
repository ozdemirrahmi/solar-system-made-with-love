// The opening's password is never stored: data/password.json holds a salted
// hash of it, written by `npm run set-password`. Used by the page and by that
// script.
export const PASSWORD_ITERATIONS = 600_000;

const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const fromHex = text => Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16));

async function hash(password, salt, iterations) {
  // The same letters can reach us composed or decomposed (ş = s + cedilla).
  const bytes = new TextEncoder().encode(password.normalize('NFC'));
  const key = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations }, key, 256
  );
  return toHex(new Uint8Array(bits));
}

export async function createLock(password, iterations = PASSWORD_ITERATIONS) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return { iterations, salt, hash: await hash(password, salt, iterations) };
}

// Until a password is set (an empty lock) anything opens it.
export async function opensLock(lock, password) {
  if (!lock.hash) return true;
  return await hash(password, lock.salt, lock.iterations) === lock.hash;
}
