const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { framing } = loadModules("framing.js");
const EPSILON = 1e-9;

const assertClose = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≉ ${expected}`);
const insideSource = (rect) => rect.x >= -EPSILON && rect.y >= -EPSILON && rect.x + rect.width <= 1 + EPSILON && rect.y + rect.height <= 1 + EPSILON;

test("normalizedRatio converts pixel aspect to normalized units", () => {

  assert.equal(framing.normalizedRatio("original", 1920, 1080), 1);
  assert.equal(framing.normalizedRatio("free", 1920, 1080), null);
  assertClose(framing.normalizedRatio("1:1", 1920, 1080), 1080 / 1920);
  assertClose(framing.normalizedRatio("16:9", 1920, 1080), 1);
  assert.equal(framing.normalizedRatio("unknown", 1920, 1080), null);

});

test("centeredRect is the largest centered rectangle", () => {

  assert.deepEqual(framing.centeredRect(null), { x: 0, y: 0, width: 1, height: 1 });

  const square = framing.centeredRect(1080 / 1920);

  assertClose(square.width, 0.5625);
  assertClose(square.height, 1);
  assertClose(square.x, (1 - 0.5625) / 2);

  const wide = framing.centeredRect(2);

  assertClose(wide.width, 1);
  assertClose(wide.height, 0.5);
  assertClose(wide.y, 0.25);

});

test("moveRect keeps the rectangle inside the source", () => {

  const rect = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };

  assert.deepEqual(framing.moveRect(rect, 0.1, -0.1), { x: 0.30000000000000004, y: 0.1, width: 0.5, height: 0.5 });
  assert.deepEqual(framing.moveRect(rect, 1, 1), { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  assert.deepEqual(framing.moveRect(rect, -1, -1), { x: 0, y: 0, width: 0.5, height: 0.5 });

});

test("resizeRect keeps the opposite corner anchored", () => {

  const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
  const resized = framing.resizeRect(rect, "se", 0.9, 0.7, null);

  assertClose(resized.x, 0.2);
  assertClose(resized.y, 0.2);
  assertClose(resized.width, 0.7);
  assertClose(resized.height, 0.5);

  const fromNorthWest = framing.resizeRect(rect, "nw", 0.1, 0.1, null);

  assertClose(fromNorthWest.x + fromNorthWest.width, 0.6);
  assertClose(fromNorthWest.y + fromNorthWest.height, 0.6);

});

test("resizeRect keeps the ratio and stays inside the source", () => {

  const rect = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };

  for (const corner of ["nw", "ne", "sw", "se"]) {

    for (const [pointX, pointY] of [[2, 2], [-1, -1], [0.5, 0.3], [0.12, 0.95]]) {

      const resized = framing.resizeRect(rect, corner, pointX, pointY, 1);

      assertClose(resized.width / resized.height, 1);
      assert.ok(insideSource(resized), `${corner} ${pointX},${pointY} → ${JSON.stringify(resized)}`);
      assert.ok(resized.width >= framing.MIN_SIZE - EPSILON);

    }

  }

});

test("resizeRect enforces the minimum size", () => {

  const rect = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
  const shrunk = framing.resizeRect(rect, "se", 0.4, 0.4, null);

  assertClose(shrunk.width, framing.MIN_SIZE);
  assertClose(shrunk.height, framing.MIN_SIZE);

});

test("fitInSquare centers and letterboxes", () => {

  assert.deepEqual(framing.fitInSquare(1600, 900, 512), { x: 0, y: 112, width: 512, height: 288 });
  assert.deepEqual(framing.fitInSquare(300, 300, 512), { x: 0, y: 0, width: 512, height: 512 });

});

test("toSourcePixels and rectKey", () => {

  assert.deepEqual(framing.toSourcePixels({ x: 0.25, y: 0.5, width: 0.5, height: 0.5 }, 200, 100), { x: 50, y: 50, width: 100, height: 50 });
  assert.equal(framing.rectKey(null), "0.0000,0.0000,1.0000,1.0000");
  assert.equal(framing.rectKey({ x: 0.123456, y: 0, width: 0.5, height: 1 }), "0.1235,0.0000,0.5000,1.0000");

});

test("drawCropped draws the crop region into the fitted target", () => {

  const calls = [];
  const context = { clearRect: (...args) => calls.push(["clear", ...args]), drawImage: (...args) => calls.push(["draw", ...args.slice(1)]) };
  const source = { videoWidth: 1920, videoHeight: 1080 };

  framing.drawCropped(context, source, { x: 0.25, y: 0, width: 0.5, height: 1 }, 512);

  assert.deepEqual(calls[0], ["clear", 0, 0, 512, 512]);
  assert.deepEqual(calls[1].slice(1, 5), [480, 0, 960, 1080]);
  assertClose(calls[1][7], 512 * (960 / 1080));
  assertClose(calls[1][8], 512);

});

test("drawCropped skips sources without dimensions", () => {

  const calls = [];
  const context = { clearRect: () => calls.push("clear"), drawImage: () => calls.push("draw") };

  framing.drawCropped(context, { videoWidth: 0, videoHeight: 0 }, null, 64);

  assert.deepEqual(calls, ["clear"]);

});
