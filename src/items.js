import { balloon, book, bottle, crystal, flag, lighthouse, rover, sundial } from './itemShapes.js';

// The hidden items: one on the Moon and on every planet, found by turning the
// body it is on. Each keeps a note and photos, like the provinces do. To make
// the world your own, change the names, places and shapes here; what is kept
// belongs to the body ('item/moon'), so it stays when its item is replaced.
//
// name    title of its bubble
// shape   from itemShapes.js: about 1 high or wide, standing on the origin
// size    of the shape, in radii of the body
// at      longitude and latitude on the body
// turn    degrees it is turned on the spot, from facing south
// upright a tall thing: it turns to the camera and leans back a little when it
//         is seen from above, where it would only show its top
// above   how high it floats, in radii of the body
export const ITEMS = {
  moon: { name: 'Kalpli bayrak', shape: flag, size: 0.13, at: [-90, 8], upright: true },
  mercury: { name: 'Güneş saati', shape: sundial, size: 0.17, at: [60, 18] },
  venus: { name: 'Bulut balonu', shape: balloon, size: 0.2, at: [120, 20], upright: true, above: 0.05 },
  mars: { name: 'Keşif aracı', shape: rover, size: 0.17, at: [30, -4], turn: 30 },
  // At the edge of the Great Red Spot.
  jupiter: { name: 'Şişedeki mektup', shape: bottle, size: 0.19, at: [-38, -9], turn: 205 },
  saturn: { name: 'Buz kristali', shape: crystal, size: 0.24, at: [75, 26] },
  uranus: { name: 'Eski kitap', shape: book, size: 0.18, at: [10, 16], turn: 12 },
  neptune: { name: 'Deniz feneri', shape: lighthouse, size: 0.19, at: [140, 20], upright: true }
};
