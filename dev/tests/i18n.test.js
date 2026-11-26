const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadModules, SOURCE_DIRECTORY } = require("./load.js");

const { i18n } = loadModules("i18n.js");
const KEY_USAGE = /\b(?:t|translate)\("([a-z]+\.[A-Za-z]+)"/g;
const PLACEHOLDER = /\{(\w+)\}/g;

const placeholdersOf = (text) => [...text.matchAll(PLACEHOLDER)].map((match) => match[1]).sort();

test("pickLanguage chooses Portuguese for any pt variant", () => {

  assert.equal(i18n.pickLanguage(["pt-BR"]), "pt");
  assert.equal(i18n.pickLanguage(["PT"]), "pt");
  assert.equal(i18n.pickLanguage(["en-US"]), "en");
  assert.equal(i18n.pickLanguage([]), "en");
  assert.equal(i18n.pickLanguage(undefined), "en");

});

test("translate fills placeholders and falls back to the key", () => {

  assert.equal(i18n.translate("picker.reading", { name: "foo.mp4" }).includes("foo.mp4"), true);
  assert.equal(i18n.translate("missing.key"), "missing.key");
  assert.equal(i18n.translate("trim.cursor", {}).includes("{time}"), true);

});

test("English and Portuguese have the same keys and placeholders", () => {

  const english = i18n.MESSAGES.en;
  const portuguese = i18n.MESSAGES.pt;

  assert.deepEqual(Object.keys(portuguese).sort(), Object.keys(english).sort());

  for (const key of Object.keys(english)) assert.deepEqual(placeholdersOf(portuguese[key]), placeholdersOf(english[key]), key);

});

test("every key used in the source exists", () => {

  const sources = fs.readdirSync(SOURCE_DIRECTORY).filter((name) => name.endsWith(".js"));
  const missing = [];

  for (const name of sources) {

    const content = fs.readFileSync(path.join(SOURCE_DIRECTORY, name), "utf8");

    for (const match of content.matchAll(KEY_USAGE)) if (!(match[1] in i18n.MESSAGES.en)) missing.push(`${name}: ${match[1]}`);

  }

  assert.deepEqual(missing, []);

});
