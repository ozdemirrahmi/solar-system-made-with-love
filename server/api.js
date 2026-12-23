// The site's API: what the user keeps in the world, behind two passwords.
// Knows neither the host nor the database: server/cloudflare.js connects it to
// Cloudflare, server/store.js to the database.
//
//   GET    /api/memories           { role, memories: { place: { text, updated, photos } } }
//   PUT    /api/memories/<place>   { text } -> { text, updated }
//   DELETE /api/memories/<place>   the note; its photos stay
//   GET    /api/photos/<place>     { photos: [{ id, thumb }] }
//   POST   /api/photos/<place>     { thumb, data } -> { id }
//   GET    /api/photos/<place>/<id>    { data }
//   DELETE /api/photos/<place>/<id>
//
// Both passwords read, only the edit password writes. A place is an id such as
// province/TR-06. Photos are JPEGs in base64, all the way from the browser to
// the database and back: the server never has to decode one.
//
// The password comes with every request: Authorization: Bearer base64(UTF-8).
const ROUTE = /\/api\/(memories|photos)(?:\/([a-z]{1,20}\/[A-Za-z0-9-]{1,40})(?:\/([0-9a-f-]{36}))?)?$/;
const MAX_TEXT = 20_000;
// Base64 letters. The page shrinks its photos well below this
// (src/photos.js); a row of D1 holds 2 MB.
const MAX_PHOTO = 900_000;
const MAX_THUMB = 60_000;
const MAX_BODY = 1_000_000;
const JPEG = /^\/9j\/[A-Za-z0-9+/]+={0,2}$/;
// Wrong passwords from one address before it has to wait.
export const MAX_FAILURES = 10;
export const WAIT_MS = 15 * 60_000;

const encoder = new TextEncoder();
const answer = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

// Takes the same time wherever the two differ.
async function same(given, expected) {
  const [a, b] = await Promise.all([digest(given.normalize('NFC')), digest(expected.normalize('NFC'))]);
  return a.reduce((difference, byte, index) => difference | byte ^ b[index], 0) === 0;
}

function passwordIn(request) {
  const [, encoded] = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '') ?? [];
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded ?? ''), letter => letter.charCodeAt(0)));
  } catch {
    return '';
  }
}

// Addresses are kept only as hashes. An IPv6 user owns a whole /64 network.
async function addressKey(address, secret) {
  const network = address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
  return Array.from(await digest(`${secret}|${network}`), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function handleApi(request, { store, passwords, address = '', now = Date.now() }) {
  if (!store || !passwords.edit) return answer(503, { error: 'setup' });

  const who = await addressKey(address, passwords.edit);
  if (await store.countFailures(who, now - WAIT_MS) >= MAX_FAILURES) return answer(429, { error: 'tooMany' });
  const password = passwordIn(request);
  const role = await same(password, passwords.edit) ? 'edit'
    : passwords.view && await same(password, passwords.view) ? 'view' : null;
  if (!role) {
    if (password) await store.addFailure(who, now, now - WAIT_MS);
    return answer(401, { error: 'password' });
  }

  const [, kind, place, photo] = ROUTE.exec(new URL(request.url).pathname) ?? [];
  const action = `${request.method} ${kind}${place ? '/place' : ''}${photo ? '/photo' : ''}`;
  if (request.method !== 'GET' && role !== 'edit') return answer(403, { error: 'viewOnly' });
  if (Number(request.headers.get('content-length')) > MAX_BODY) return answer(413, { error: 'tooLong' });
  switch (action) {
    case 'GET memories':
      return answer(200, { role, memories: await store.all() });
    case 'PUT memories/place': {
      const body = await request.json().catch(() => null);
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      if (!text) return answer(400, { error: 'text' });
      if (text.length > MAX_TEXT) return answer(413, { error: 'tooLong' });
      const memory = { text, updated: new Date(now).toISOString() };
      await store.put(place, memory);
      return answer(200, memory);
    }
    case 'DELETE memories/place':
      await store.remove(place);
      return answer(200, {});
    case 'GET photos/place':
      return answer(200, { photos: await store.photos(place) });
    case 'POST photos/place': {
      const { thumb, data } = await request.json().catch(() => null) ?? {};
      if (thumb?.length > MAX_THUMB || data?.length > MAX_PHOTO) return answer(413, { error: 'tooLong' });
      if (![thumb, data].every(image => typeof image === 'string' && JPEG.test(image))) {
        return answer(400, { error: 'photo' });
      }
      const id = crypto.randomUUID();
      await store.addPhoto(place, { id, thumb, data, added: new Date(now).toISOString() });
      return answer(200, { id });
    }
    case 'GET photos/place/photo': {
      const data = await store.photo(place, photo);
      return data ? answer(200, { data }) : answer(404, { error: 'unknown' });
    }
    case 'DELETE photos/place/photo':
      await store.removePhoto(place, photo);
      return answer(200, {});
    default:
      return answer(404, { error: 'unknown' });
  }
}
