// The database behind the API, through Cloudflare D1's interface (SQLite). For
// another database write a function that returns these same functions.
const TABLES = [
  'CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, updated TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, place TEXT NOT NULL, added TEXT NOT NULL, ' +
    'thumb TEXT NOT NULL, data TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS photos_by_place ON photos (place, added)',
  'CREATE TABLE IF NOT EXISTS failures (address TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS failures_by_address ON failures (address, at)'
];

export function createStore(database) {
  const query = (sql, ...values) => database.prepare(sql).bind(...values);
  return {
    // Creates what is missing, so that a new database only has to be connected.
    prepare: () => database.batch(TABLES.map(sql => database.prepare(sql))),

    // Every place that has a note or photos; `photos` is how many.
    async all() {
      const [notes, photos] = await Promise.all([
        query('SELECT id, text, updated FROM memories').all(),
        query('SELECT place, COUNT(*) AS count FROM photos GROUP BY place').all()
      ]);
      const places = Object.fromEntries(notes.results.map(({ id, text, updated }) => [id, { text, updated, photos: 0 }]));
      for (const { place, count } of photos.results) places[place] = { ...places[place], photos: count };
      return places;
    },
    put: (id, { text, updated }) => query(
      'INSERT INTO memories (id, text, updated) VALUES (?, ?, ?) ' +
      'ON CONFLICT (id) DO UPDATE SET text = excluded.text, updated = excluded.updated',
      id, text, updated
    ).run(),
    remove: id => query('DELETE FROM memories WHERE id = ?', id).run(),

    async photos(place) {
      const { results } = await query('SELECT id, thumb FROM photos WHERE place = ? ORDER BY added, id', place).all();
      return results.map(({ id, thumb }) => ({ id, thumb }));
    },
    async photo(place, id) {
      const { results } = await query('SELECT data FROM photos WHERE place = ? AND id = ?', place, id).all();
      return results[0]?.data ?? null;
    },
    addPhoto: (place, { id, thumb, data, added }) => query(
      'INSERT INTO photos (id, place, added, thumb, data) VALUES (?, ?, ?, ?, ?)', id, place, added, thumb, data
    ).run(),
    removePhoto: (place, id) => query('DELETE FROM photos WHERE place = ? AND id = ?', place, id).run(),

    // Wrong passwords; those from before `since` are forgotten.
    async countFailures(address, since) {
      const { results } = await query(
        'SELECT COUNT(*) AS count FROM failures WHERE address = ? AND at > ?', address, since
      ).all();
      return results[0].count;
    },
    addFailure: (address, at, since) => database.batch([
      query('DELETE FROM failures WHERE at <= ?', since),
      query('INSERT INTO failures (address, at) VALUES (?, ?)', address, at)
    ])
  };
}
