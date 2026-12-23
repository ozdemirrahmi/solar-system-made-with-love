// What the user keeps in the world (so far notes and photos on provinces), in
// the database behind the site's API (server/). An item is { text, updated,
// photos }, found by the id of its place, such as 'province/TR-06'; `text` may
// be missing and `photos` is how many there are. Without an API address no
// database is connected and nothing can be kept.
export class Memories {
  constructor(url) {
    this.url = url;
    this.connected = Boolean(url);
    this.items = new Map();
    // Place -> promise of its photos, loaded when they are first shown.
    this.lists = new Map();
    this.role = null;
    this.authorization = '';
  }

  get editable() {
    return this.role === 'edit';
  }

  // The password opens the world: false when it is wrong.
  async enter(password) {
    this.authorization = `Bearer ${btoa(String.fromCharCode(...new TextEncoder().encode(password)))}`;
    try {
      const { role, memories } = await this.request('GET', 'memories');
      this.role = role;
      this.items = new Map(Object.entries(memories));
      return true;
    } catch (error) {
      if (error.message === 'password') return false;
      throw error;
    }
  }

  get(id) {
    return this.items.get(id) ?? null;
  }

  async set(id, { text }) {
    const note = await this.request('PUT', `memories/${id}`, { text });
    this.items.set(id, { photos: 0, ...this.items.get(id), ...note });
  }

  // The note; photos of the place stay.
  async remove(id) {
    await this.request('DELETE', `memories/${id}`);
    this.keepPhotos(id, this.items.get(id)?.photos ?? 0, true);
  }

  // The photos of a place, small: [{ id, thumb }].
  photos(id) {
    if (!this.lists.has(id)) {
      const list = this.items.get(id)?.photos
        ? this.request('GET', `photos/${id}`).then(({ photos }) => photos)
        : Promise.resolve([]);
      list.catch(() => this.lists.delete(id));
      this.lists.set(id, list);
    }
    return this.lists.get(id);
  }

  async photo(id, photo) {
    return (await this.request('GET', `photos/${id}/${photo}`)).data;
  }

  async addPhoto(id, { data, thumb }) {
    const list = await this.photos(id);
    list.push({ id: (await this.request('POST', `photos/${id}`, { data, thumb })).id, thumb });
    this.keepPhotos(id, list.length);
  }

  async removePhoto(id, photo) {
    const list = await this.photos(id);
    await this.request('DELETE', `photos/${id}/${photo}`);
    list.splice(list.findIndex(item => item.id === photo), 1);
    this.keepPhotos(id, list.length);
  }

  // A place with neither a note nor photos is empty again.
  keepPhotos(id, photos, withoutNote = false) {
    const item = { ...(withoutNote ? {} : this.items.get(id)), photos };
    if (item.text || photos) this.items.set(id, item);
    else this.items.delete(id);
  }

  // Throws an error whose message is the API's reason, or 'unreachable'.
  async request(method, path, body) {
    let response;
    let result;
    try {
      response = await fetch(`${this.url}/${path}`, {
        method,
        headers: { authorization: this.authorization, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body)
      });
      result = await response.json();
    } catch {
      throw new Error('unreachable');
    }
    if (!response.ok) throw new Error(result.error ?? 'failed');
    return result;
  }
}
