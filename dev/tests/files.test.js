const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { files } = loadModules("files.js");

test("acceptsFile matches wildcards, exact types and extensions", () => {

  const accept = "video/*,image/gif,.mkv";

  assert.ok(files.acceptsFile(accept, { type: "video/mp4", name: "clip.mp4" }));
  assert.ok(files.acceptsFile(accept, { type: "image/gif", name: "loop.gif" }));
  assert.ok(files.acceptsFile(accept, { type: "", name: "MOVIE.MKV" }));
  assert.ok(!files.acceptsFile(accept, { type: "image/png", name: "still.png" }));
  assert.ok(!files.acceptsFile(accept, { type: "audio/mpeg", name: "song.mp3" }));

});

test("acceptsFile does not confuse type prefixes", () => {

  assert.ok(!files.acceptsFile("video/*", { type: "videox/foo", name: "foo" }));

});

test("filesFromTransfer returns an empty list without files", () => {

  assert.deepEqual(files.filesFromTransfer(null), []);
  assert.deepEqual(files.filesFromTransfer({}), []);
  assert.equal(files.filesFromTransfer({ files: [{ name: "a" }] }).length, 1);

});
