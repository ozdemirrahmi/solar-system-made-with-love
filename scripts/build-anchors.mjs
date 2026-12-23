import fs from 'node:fs';
import * as topojson from 'topojson-client';
import { geoArea } from 'd3-geo';
import { config } from '../src/config.js';
import {
  groupPolygonComponents,
  polygonComponents,
  polylabelDetails
} from '../src/polygonClusters.js';

const worldModule = await import('world-atlas/countries-50m.json', { with: { type: 'json' } });
const world = worldModule.default;
const features = topojson.feature(world, world.objects.countries).features;
const groups = groupPolygonComponents(
  polygonComponents(features),
  config.CLUSTER_GAP_DEG
);
const anchors = {};

for (const [code, clusters] of groups) {
  anchors[code] = clusters.map(cluster => {
    const component = cluster.components.reduce((largest, candidate) =>
      geoArea(candidate.feature) > geoArea(largest.feature) ? candidate : largest);
    const label = polylabelDetails(component);
    return {
      anchor: label.point,
      // Inner radius (degrees): tiny or thin clusters are sized by it.
      radius: Number(label.radius.toFixed(3)),
      component: [component.featureIndex, component.componentIndex],
      components: cluster.components.map(item => [
        item.featureIndex,
        item.componentIndex
      ])
    };
  });
}

fs.mkdirSync('public/data', { recursive: true });
fs.writeFileSync('public/data/world.json', JSON.stringify(world));
fs.writeFileSync('public/data/anchors.json', JSON.stringify({
  version: 1,
  clusterGapDegrees: config.CLUSTER_GAP_DEG,
  countries: anchors
}));
for (const staleFile of ['public/data/layout.json', 'public/data/layout-report.json']) {
  if (fs.existsSync(staleFile)) fs.unlinkSync(staleFile);
}
console.log(`Built polylabel anchors for ${Object.keys(anchors).length} polygon countries`);
