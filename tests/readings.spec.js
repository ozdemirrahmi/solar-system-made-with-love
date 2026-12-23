import fs from "node:fs";
import { test, expect } from "@playwright/test";
import { config } from "../src/config.js";
import { selectedLanguages } from "../src/languageSelection.js";
import { withExtraCountries } from "../src/extraCountries.js";

const love = JSON.parse(fs.readFileSync("data/love.json", "utf8"));
const readings = JSON.parse(fs.readFileSync("data/readings.json", "utf8"));
const shown = [...selectedLanguages(withExtraCountries(love, config))].map(
  ([country, [language]]) => ({
    country,
    code: language.code,
    text: language.text,
  }),
);

test("every shown phrase that is not Turkish has a Turkish reading", () => {
  const missing = shown.filter(
    ({ code, text }) => code !== "tr" && !readings[code]?.[text],
  );
  expect(missing).toEqual([]);
});

test("Northern Cyprus shows its own dialect phrase, Turkey keeps its phrase", () => {
  const textOf = (code) => shown.find(({ country }) => country === code).text;
  expect(textOf("XC")).toBe("Sana gurban olurum");
  expect(textOf("TR")).toBe("Seni Seviyorum");
});

test("readings use only Turkish letters and match a shown phrase", () => {
  const used = new Set(shown.map(({ code, text }) => `${code}|${text}`));
  for (const [code, byText] of Object.entries(readings)) {
    for (const [text, reading] of Object.entries(byText)) {
      expect(reading, `${code}: ${text}`).toMatch(
        /^[abcçdefgğhıijklmnoöprsştuüvyz’ ]+$/,
      );
      expect(
        used.has(`${code}|${text}`),
        `unused reading ${code}: ${text}`,
      ).toBe(true);
    }
  }
});
