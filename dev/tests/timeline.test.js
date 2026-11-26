const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { timeline } = loadModules("timeline.js");
const OPTIONS = { total: 20, minimumLength: 0.3, locked: false };
const LOCKED = { ...OPTIONS, locked: true };

const assertSelection = (actual, start, end) => {

  assert.ok(Math.abs(actual.start - start) < 1e-9, `start ${actual.start} ≠ ${start}`);
  assert.ok(Math.abs(actual.end - end) < 1e-9, `end ${actual.end} ≠ ${end}`);

};

test("withStart clamps to the end minus the minimum length when unlocked", () => {

  assertSelection(timeline.withStart({ start: 2, end: 5 }, 3, OPTIONS), 3, 5);
  assertSelection(timeline.withStart({ start: 2, end: 5 }, 9, OPTIONS), 4.7, 5);
  assertSelection(timeline.withStart({ start: 2, end: 5 }, -4, OPTIONS), 0, 5);

});

test("withEnd clamps to the start plus the minimum length and the total", () => {

  assertSelection(timeline.withEnd({ start: 2, end: 5 }, 8, OPTIONS), 2, 8);
  assertSelection(timeline.withEnd({ start: 2, end: 5 }, 1, OPTIONS), 2, 2.3);
  assertSelection(timeline.withEnd({ start: 2, end: 5 }, 99, OPTIONS), 2, 20);

});

test("locked duration slides the selection when moving start or end", () => {

  assertSelection(timeline.withStart({ start: 2, end: 5 }, 10, LOCKED), 10, 13);
  assertSelection(timeline.withStart({ start: 2, end: 5 }, 19, LOCKED), 17, 20);
  assertSelection(timeline.withEnd({ start: 2, end: 5 }, 10, LOCKED), 7, 10);
  assertSelection(timeline.withEnd({ start: 2, end: 5 }, 1, LOCKED), 0, 3);

});

test("withLength keeps the start and moves it back at the end of the media", () => {

  assertSelection(timeline.withLength({ start: 2, end: 5 }, 10, OPTIONS), 2, 12);
  assertSelection(timeline.withLength({ start: 15, end: 18 }, 10, OPTIONS), 10, 20);
  assertSelection(timeline.withLength({ start: 2, end: 5 }, 0.01, OPTIONS), 2, 2.3);
  assertSelection(timeline.withLength({ start: 2, end: 5 }, 99, OPTIONS), 0, 20);

});

test("withLength on media shorter than the minimum uses the whole media", () => {

  assertSelection(timeline.withLength({ start: 0, end: 0.2 }, 5, { total: 0.2, minimumLength: 0.3 }), 0, 0.2);

});

test("shifted moves the selection keeping its length", () => {

  assertSelection(timeline.shifted({ start: 2, end: 5 }, 3, OPTIONS), 5, 8);
  assertSelection(timeline.shifted({ start: 2, end: 5 }, -10, OPTIONS), 0, 3);
  assertSelection(timeline.shifted({ start: 2, end: 5 }, 100, OPTIONS), 17, 20);

});

test("frameEnds accumulates durations", () => {

  assert.deepEqual(timeline.frameEnds([100, 50, 200]), [100, 150, 350]);
  assert.deepEqual(timeline.frameEnds([]), []);

});

test("frameIndexAt finds the frame on screen and loops", () => {

  const ends = [100, 150, 350];

  assert.equal(timeline.frameIndexAt(ends, 0), 0);
  assert.equal(timeline.frameIndexAt(ends, 99), 0);
  assert.equal(timeline.frameIndexAt(ends, 100), 1);
  assert.equal(timeline.frameIndexAt(ends, 349), 2);
  assert.equal(timeline.frameIndexAt(ends, 350), 0);
  assert.equal(timeline.frameIndexAt(ends, 460), 1);
  assert.equal(timeline.frameIndexAt(ends, -10), 2);

});

test("clampSpeed keeps speeds within range", () => {

  assert.equal(timeline.clampSpeed(1.5), 1.5);
  assert.equal(timeline.clampSpeed(10), timeline.MAXIMUM_SPEED);
  assert.equal(timeline.clampSpeed(0.01), timeline.MINIMUM_SPEED);
  assert.equal(timeline.clampSpeed(NaN), 1);
  assert.equal(timeline.clampSpeed(-2), 1);

});

test("outputLength and speedForLength are inverse", () => {

  assert.equal(timeline.outputLength(15, 1.5), 10);
  assert.equal(timeline.speedForLength(15, 10), 1.5);
  assert.equal(timeline.speedForLength(15, 0), 1);
  assert.equal(timeline.speedForLength(40, 1), timeline.MAXIMUM_SPEED);

});
