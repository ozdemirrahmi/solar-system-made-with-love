// Adds config.EXTRA_COUNTRIES to the loaded love.json data (in memory only:
// data/love.json itself stays untouched).
export function withExtraCountries(love, config) {
  const result = { ...love };
  for (const [code, extra] of Object.entries(config.EXTRA_COUNTRIES || {})) {
    const source = love[extra.from];
    const langs = (source?.langs || [])
      .filter(language => language.code === extra.language)
      .map(language => extra.text ? { ...language, text: extra.text, short: extra.text } : language);
    if (!langs.length) throw new Error(`No ${extra.language} phrase in ${extra.from} for ${code}`);
    result[code] = { name: extra.name, confidence: source.confidence, langs };
  }
  return result;
}
