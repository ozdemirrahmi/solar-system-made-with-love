// Shared by the tests: Cloudflare D1's interface over Node's own SQLite, and
// the API on top of it, as server/cloudflare.js puts them together.
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../server/api.js';
import { createStore } from '../server/store.js';

export function createDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, values = []) => ({
    bind: (...bound) => statement(sql, bound),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => { sqlite.prepare(sql).run(...values); }
  });
  return {
    prepare: sql => statement(sql),
    batch: async statements => { for (const each of statements) await each.run(); }
  };
}

export const PASSWORDS = { edit: 'düzenleme şifresi', view: 'görüntüleme şifresi' };

export async function createApi(passwords = PASSWORDS) {
  const store = createStore(createDatabase());
  await store.prepare();
  return {
    store,
    answer: request => handleApi(request, { store, passwords, address: '203.0.113.7' }),
    // A request as the page sends it; `more` goes to the handler (address, now).
    call: (method, path, { password, body, ...more } = {}) => handleApi(new Request(`https://world.test/api/${path}`, {
      method,
      headers: password === undefined ? {} : { authorization: `Bearer ${Buffer.from(password).toString('base64')}` },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    }), { store, passwords, address: '203.0.113.7', ...more })
  };
}
