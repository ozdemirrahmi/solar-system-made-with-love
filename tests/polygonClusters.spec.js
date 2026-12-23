import { test, expect } from '@playwright/test';
import { geoContains } from 'd3-geo';
import {
  groupPolygonComponents,
  polygonComponents,
  polylabelForComponent
} from '../src/polygonClusters.js';

test('polygon clusters split when bbox gaps exceed the configured threshold', () => {
  const features = [{
    type: 'Feature',
    id: 840,
    properties: { name: 'United States of America' },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
        [[[4, 0], [5, 0], [5, 1], [4, 1], [4, 0]]],
        [[[30, 0], [31, 0], [31, 1], [30, 1], [30, 0]]]
      ]
    }
  }];
  const groups = groupPolygonComponents(polygonComponents(features), 15);

  expect(groups.get('US')).toHaveLength(2);
  expect(groups.get('US')[0].components).toHaveLength(2);
});

test('polylabel returns an interior point for a tiny polygon with a hole', () => {
  const feature = {
    type: 'Feature',
    id: 840,
    properties: { name: 'United States of America' },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [[0, 0], [0, 0.2], [0.2, 0.2], [0.2, 0], [0, 0]],
        [[0.08, 0.08], [0.08, 0.12], [0.12, 0.12], [0.12, 0.08], [0.08, 0.08]]
      ]
    }
  };
  const [component] = polygonComponents([feature]);
  const anchor = polylabelForComponent(component, 0.05);

  expect(geoContains(component.feature, anchor)).toBe(true);
});
