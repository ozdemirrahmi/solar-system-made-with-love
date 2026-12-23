import { test, expect } from '@playwright/test';
import { selectPrimaryLanguage } from '../src/languageSelection.js';

test('primary language uses weight, basis tie-break, and configured override', () => {
  const country = {
    langs: [
      { code: 'major', weight: 0.5, basis: 'majority-native' },
      { code: 'other', weight: 0.4, basis: 'fallback' },
      { code: 'native', weight: 0.5, basis: 'indigenous' }
    ]
  };
  expect(selectPrimaryLanguage(country, 'XX').code).toBe('native');
  expect(selectPrimaryLanguage(country, 'XX', {
    PRIMARY_OVERRIDE: { XX: 'major' }
  }).code).toBe('major');
  expect(() => selectPrimaryLanguage(country, 'XX', {
    PRIMARY_OVERRIDE: { XX: 'missing' }
  })).toThrow(/Unknown primary language override/);
});
