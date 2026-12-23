export const config = {
  // Address of the API in front of the database (server/), on the same host.
  // Empty: no database connected. Set by .env.connected, which
  // `npm run deploy` builds with.
  API_URL: import.meta.env?.VITE_API_URL ?? '',
  LANGS_PER_COUNTRY: 1,
  PRIMARY_OVERRIDE: {},
  CLUSTER_GAP_DEG: 15,
  // Each row gets a random font size (degrees of latitude) between min and
  // max, seeded per country. In clusters narrower than the range, the ceiling
  // drops to FONT_MAX_SHORT_EDGE_FRACTION x the real short edge, so a small
  // country does not show only fragments of oversized words; tinyMin is the
  // floor for clusters whose short edge is below min.
  FONT_RANGE_DEG: { min: 0.35, max: 1, tinyMin: 0.2 },
  FONT_MAX_SHORT_EDGE_FRACTION: 0.5,
  // Glyphs below this many texture pixels are unreadable, so each texture
  // tier raises the degree floor to at least this size (4096 tier: ~0.62 deg).
  MIN_FONT_PX: 7,
  // Clusters whose short edge (capped by 2 x the polylabel inner radius) is
  // below TINY_CLUSTER_DEG (Lebanon, Luxembourg, Qatar, Cyprus,
  // small islands) may use glyphs down to TINY_MIN_FONT_PX and keep words
  // with only TINY_WORD_MIN_VISIBLE of their box inside, so their flag reads
  // from several cut words instead of a single anchor word.
  TINY_CLUSTER_DEG: 0.8,
  TINY_MIN_FONT_PX: 4.5,
  TINY_WORD_MIN_VISIBLE: 0.2,
  // Tight packing: rows are spaced by the phrase's measured ink height (not
  // its em size) plus ROW_GAP_EM, and words in a row are laid side by side
  // with their real widths plus WORD_GAP_EM, so the flag under the words
  // reads as one surface.
  ROW_GAP_EM: 0.1,
  WORD_GAP_EM: 0.22,
  FONT_JITTER: 0.06,
  // Opening text stays at least this long (both lines read), and until the
  // textures are ready; then it fades out while the camera approaches.
  INTRO_TEXT_MIN_SECONDS: 4.8,
  REDUCED_INTRO_TEXT_MIN_SECONDS: 2.5,
  INTRO_DURATION: 9,
  REDUCED_INTRO_DURATION: 1.5,
  AUTO_ROTATE_DELAY: 5000,
  START_VIEW: { lon: 35, lat: 39 },
  CAMERA_DISTANCE: 3.15,
  // Closest camera distance (globe radius 1). At 1.35 the screen height
  // spans ~14 degrees: ~60 CSS px per degree on a phone, so Luxembourg or
  // Lebanon is a ~40 px tap target, while the texture is magnified at most
  // ~10x (phone, 4096) / ~3x (desktop, 8192) instead of 31x / 8x at 1.12.
  // Rotate and zoom speed scale with the altitude.
  MIN_DISTANCE: 1.35,
  MAX_DISTANCE: 7,
  // Closest distance on the province map, which is drawn as vectors and
  // stays sharp: ~135 CSS px per degree on a phone, enough for every name.
  PROVINCE_MIN_DISTANCE: 1.12,
  DPR_MAX: 2,
  MAX_LAT_STRETCH: 5,
  DESKTOP_TEXTURE: [8192, 4096],
  MOBILE_TEXTURE: [4096, 2048],
  // Countries are told apart by their words, not by fills or border lines:
  // land is one dark tint, each country's words are filled with its flag
  // (public/data/flags.webp, stretched over each cluster's box), and the
  // text stops BORDER_GAP_DEG short of every edge, leaving a dark seam.
  // Codes in FLAG_EXCLUDE keep a palette color picked by greedy neighbor
  // coloring (first entries are the most distinct) instead of a flag.
  // Disputed territories start excluded until a person decides;
  // for PS that is done: it shows its flag.
  FLAG_EXCLUDE: ['XK', 'TW', 'EH'],
  // Areas with a polygon but no love.json entry. Language data is taken from
  // another entry; `text` replaces its phrase. Northern Cyprus: Turkish, in
  // the local dialect. Flag SVG: data/flags/<code>.svg.
  EXTRA_COUNTRIES: {
    XC: { name: 'Northern Cyprus', from: 'TR', language: 'tr', text: 'Sana gurban olurum' }
  },
  LAND_COLOR: '#2a2046',
  ICE_COLOR: '#eaf5fb',
  // The sea from the open ocean to the coast: dark enough for the flags on
  // the land to stay the brightest thing on the globe.
  OCEAN_COLORS: { deep: '#0a2c5e', open: '#12508c', coast: '#2a94b4' },
  // Color of the empty intro globe (skeleton core); the ocean fades from it.
  INTRO_GLOBE_COLOR: '#151329',
  TEXT_PALETTE: [
    '#ff6b8b', '#ffc46b', '#c9a2ff', '#ff8f5a',
    '#f6dce6', '#ff4d6d', '#ffd9b0', '#e58cff'
  ],
  BORDER_GAP_DEG: 0.12,
  // A word is drawn only when at least this share of its box (sampled on a
  // 5 x 3 grid) is inside the country: border words are still cut, but thin
  // slivers, which read as scribbles without border lines, are dropped.
  WORD_MIN_VISIBLE: 0.4,
  // Border and coastline lines draw during the skeleton intro and fade out
  // as the words land; this is their opacity once the intro ends.
  BORDER_LINE_FINAL_OPACITY: 0,
  // No border or coastline lines at all, also not during the intro: the
  // globe starts empty (grid only) and the landing words build the
  // countries, whose land fades in with them.
  INTRO_COUNTRY_BORDERS: false,
  FRAME_SAMPLE_MS: 28
};
