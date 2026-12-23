import { test, expect } from '@playwright/test';
import { MAX_FAILURES, WAIT_MS } from '../server/api.js';
import { PASSWORDS, createApi } from './database.js';

const { edit, view } = PASSWORDS;
const KONYA = 'memories/province/TR-42';

test('the edit password reads and writes, the view password only reads', async () => {
  const { call } = await createApi();
  const text = "Mevlana'da \"ilk\" gün; DROP TABLE memories; <b>ş</b>";
  const saved = await call('PUT', KONYA, { password: edit, body: { text: `  ${text}\n` } });
  expect(saved.status).toBe(200);
  expect((await saved.json()).text).toBe(text);

  const seen = await call('GET', 'memories', { password: view });
  expect(seen.headers.get('cache-control')).toBe('no-store');
  const { role, memories } = await seen.json();
  expect(role).toBe('view');
  expect(memories['province/TR-42'].text).toBe(text);
  expect(Date.parse(memories['province/TR-42'].updated)).toBeGreaterThan(0);

  for (const method of ['PUT', 'DELETE']) {
    expect((await call(method, KONYA, { password: view, body: { text: 'x' } })).status).toBe(403);
  }
  // Written again: replaced, not added.
  await call('PUT', KONYA, { password: edit, body: { text: 'ikinci' } });
  expect(Object.values((await (await call('GET', 'memories', { password: edit })).json()).memories)
    .map(memory => memory.text)).toEqual(['ikinci']);
  expect((await call('DELETE', KONYA, { password: edit })).status).toBe(200);
  expect((await (await call('GET', 'memories', { password: edit })).json())).toEqual({ role: 'edit', memories: {} });
});

test('without the right password nothing is answered, and guessing is stopped', async () => {
  const { call } = await createApi();
  await call('PUT', KONYA, { password: edit, body: { text: 'gizli' } });
  for (const password of [undefined, '', 'düzenleme', `${edit} `]) {
    for (const [method, path] of [['GET', 'memories'], ['PUT', KONYA], ['DELETE', KONYA]]) {
      const response = await call(method, path, { password, body: method === 'PUT' ? { text: 'x' } : undefined, address: `198.51.100.${password?.length ?? 99}` });
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain('gizli');
    }
  }
  const now = Date.now();
  for (let guess = 0; guess < MAX_FAILURES; guess++) {
    expect((await call('GET', 'memories', { password: `${guess}`, now })).status).toBe(401);
  }
  // Now even the right one has to wait, but only from that address.
  expect((await call('GET', 'memories', { password: edit, now })).status).toBe(429);
  expect((await call('GET', 'memories', { password: edit, now, address: '203.0.113.8' })).status).toBe(200);
  expect((await call('GET', 'memories', { password: edit, now: now + WAIT_MS + 1 })).status).toBe(200);
});

test('bad requests change nothing; missing passwords or database say so', async () => {
  const { call, store } = await createApi();
  const put = (path, body) => call('PUT', path, { password: edit, body });
  expect((await put(KONYA, { text: '  ' })).status).toBe(400);
  expect((await put(KONYA, { text: 5 })).status).toBe(400);
  expect((await put(KONYA, 'not json')).status).toBe(400);
  expect((await put(KONYA, { text: 'a'.repeat(20_001) })).status).toBe(413);
  for (const [method, path] of [['PUT', 'memories/province/TR 42/x'], ['POST', KONYA], ['PUT', 'memories']]) {
    expect((await call(method, path, { password: edit, body: { text: 'a' } })).status).toBe(404);
  }
  expect((await call('GET', 'other', { password: edit })).status).toBe(404);
  expect(await store.all()).toEqual({});

  const unset = await createApi({ edit: '', view: '' });
  expect((await unset.call('GET', 'memories', { password: '' })).status).toBe(503);
  expect((await call('GET', 'memories', { password: edit, store: null })).status).toBe(503);
  // Without a view password an empty one does not get in.
  const editOnly = await createApi({ edit, view: undefined });
  expect((await editOnly.call('GET', 'memories', { password: '' })).status).toBe(401);
});

test('photos are kept beside the note, listed small and read one by one', async () => {
  const { call } = await createApi();
  const PHOTOS = 'photos/province/TR-42';
  const [thumb, data] = ['/9j/c21hbGw=', `/9j/${'abcd'.repeat(100_000)}`];
  const add = body => call('POST', PHOTOS, { password: edit, body });
  const memories = async () => (await (await call('GET', 'memories', { password: view })).json()).memories;

  const { id } = await (await add({ thumb, data })).json();
  expect(await memories()).toEqual({ 'province/TR-42': { photos: 1 } });
  await call('PUT', KONYA, { password: edit, body: { text: 'not' } });
  const second = await (await add({ thumb, data: '/9j/aWtp' })).json();
  expect((await memories())['province/TR-42']).toMatchObject({ text: 'not', photos: 2 });

  const list = await (await call('GET', PHOTOS, { password: view })).json();
  expect(new Set(list.photos.map(photo => photo.id))).toEqual(new Set([id, second.id]));
  expect(list.photos[0]).toEqual({ id: expect.any(String), thumb });
  expect(await (await call('GET', `${PHOTOS}/${id}`, { password: view })).json()).toEqual({ data });
  // Only with a password, and only at its own place.
  expect((await call('GET', `${PHOTOS}/${id}`)).status).toBe(401);
  expect((await call('GET', `photos/province/TR-06/${id}`, { password: view })).status).toBe(404);

  expect((await call('POST', PHOTOS, { password: view, body: { thumb, data } })).status).toBe(403);
  expect((await call('DELETE', `${PHOTOS}/${id}`, { password: view })).status).toBe(403);
  expect((await add({ thumb, data: 'PHN2Zz4=' })).status).toBe(400);
  expect((await add({ thumb, data: '/9j/<svg onload=x>' })).status).toBe(400);
  expect((await add({ data })).status).toBe(400);
  expect((await add({ thumb, data: `/9j/${'a'.repeat(900_000)}` })).status).toBe(413);

  // Deleting the note keeps the photos, and the other way round.
  await call('DELETE', KONYA, { password: edit });
  expect((await memories())['province/TR-42']).toEqual({ photos: 2 });
  for (const photo of [id, second.id]) await call('DELETE', `${PHOTOS}/${photo}`, { password: edit });
  expect(await memories()).toEqual({});
});
