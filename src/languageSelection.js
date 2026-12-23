import { config } from './config.js';

const BASIS_PRIORITY = new Map([
  ['indigenous', 0],
  ['majority-native', 1]
]);

export function selectPrimaryLanguage(country, countryCode, settings = config) {
  const languages = country?.langs || [];
  const override = settings.PRIMARY_OVERRIDE[countryCode];
  if (override) {
    const language = languages.find(candidate => candidate.code === override);
    if (!language) {
      throw new Error(`Unknown primary language override ${countryCode}: ${override}`);
    }
    return language;
  }

  return [...languages].sort((a, b) =>
    (Number(b.weight) || 0) - (Number(a.weight) || 0) ||
    (BASIS_PRIORITY.get(a.basis) ?? 2) - (BASIS_PRIORITY.get(b.basis) ?? 2)
  )[0] || null;
}

export function selectedLanguages(love, settings = config) {
  const selected = new Map();
  for (const [countryCode, country] of Object.entries(love)) {
    if (countryCode === 'AQ') continue;
    const primary = selectPrimaryLanguage(country, countryCode, settings);
    if (primary) selected.set(countryCode, [primary]);
  }
  return selected;
}
