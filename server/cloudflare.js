// Cloudflare Worker: the built site (dist/) and its API, on one address.
// wrangler.jsonc connects the database (DB); EDIT_PASSWORD and VIEW_PASSWORD
// are secrets of the Worker.
import { handleApi } from './api.js';
import { createStore } from './store.js';

let prepared = false;

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      const store = env.DB ? createStore(env.DB) : null;
      if (store && !prepared) {
        await store.prepare();
        prepared = true;
      }
      return await handleApi(request, {
        store,
        passwords: { edit: env.EDIT_PASSWORD, view: env.VIEW_PASSWORD },
        address: request.headers.get('cf-connecting-ip') ?? ''
      });
    } catch (error) {
      console.error(error);
      return Response.json({ error: 'failed' }, { status: 500, headers: { 'cache-control': 'no-store' } });
    }
  }
};
