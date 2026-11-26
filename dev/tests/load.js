// Loads extension modules (browser IIFEs that attach to globalThis.StickerMaker) into Node for testing.
const path = require("node:path");

const SOURCE_DIRECTORY = path.join(__dirname, "..", "..", "extension", "src");

function loadModules(...names) {

  for (const name of names) require(path.join(SOURCE_DIRECTORY, name));

  return globalThis.StickerMaker;

}

module.exports = { loadModules, SOURCE_DIRECTORY };
