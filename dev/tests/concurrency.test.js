const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { concurrency } = loadModules("concurrency.js");

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

test("mapWithLimit keeps item order", async () => {

  const results = await concurrency.mapWithLimit([30, 10, 20], 3, async (value) => {

    await delay(value);

    return value * 2;

  });

  assert.deepEqual(results, [60, 20, 40]);

});

test("mapWithLimit never exceeds the limit", async () => {

  let running = 0;
  let highest = 0;

  await concurrency.mapWithLimit(Array.from({ length: 20 }, (_, index) => index), 4, async () => {

    running++;
    highest = Math.max(highest, running);
    await delay(2);
    running--;

  });

  assert.equal(highest, 4);

});

test("mapWithLimit stops starting tasks after a failure", async () => {

  const started = [];

  await assert.rejects(concurrency.mapWithLimit(Array.from({ length: 10 }, (_, index) => index), 2, async (value) => {

    started.push(value);
    await delay(1);

    if (value === 1) throw new Error("boom");

  }), /boom/);

  await delay(20);
  assert.ok(started.length < 10, `started ${started.length}`);

});

test("mapWithLimit handles an empty list", async () => {

  assert.deepEqual(await concurrency.mapWithLimit([], 4, async () => 1), []);

});

test("defaultParallelism stays within bounds", () => {

  const value = concurrency.defaultParallelism();

  assert.ok(value >= 2 && value <= 8);

});
