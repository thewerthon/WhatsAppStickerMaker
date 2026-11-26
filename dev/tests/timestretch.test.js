const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { timestretch } = loadModules("timestretch.js");
const SAMPLE_RATE = 48000;

const sine = (frequency, seconds) => Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, index) => 0.5 * Math.sin((2 * Math.PI * frequency * index) / SAMPLE_RATE));

// Estimates the dominant frequency from upward zero crossings, ignoring the edges.
function frequencyOf(samples) {

  const from = Math.floor(samples.length * 0.1);
  const to = Math.floor(samples.length * 0.9);
  let crossings = 0;

  for (let index = from + 1; index < to; index++) if (samples[index - 1] < 0 && samples[index] >= 0) crossings++;

  return crossings / ((to - from) / SAMPLE_RATE);

}

for (const speed of [0.5, 0.75, 1.5, 2]) {

  test(`speed ${speed} changes the length and keeps the pitch`, () => {

    const input = sine(440, 2);
    const output = timestretch.timeStretch(input, speed, SAMPLE_RATE);

    assert.equal(output.length, Math.round(input.length / speed));
    assert.ok(Math.abs(frequencyOf(output) - 440) < 6, `frequency ${frequencyOf(output)}`);

  });

}

test("speed 1 returns an equal copy", () => {

  const input = sine(220, 0.5);
  const output = timestretch.timeStretch(input, 1, SAMPLE_RATE);

  assert.notEqual(output, input);
  assert.deepEqual(output, input);

});

test("very short clips are resampled to the right length", () => {

  const input = sine(440, 0.03);
  const output = timestretch.timeStretch(input, 2, SAMPLE_RATE);

  assert.equal(output.length, Math.round(input.length / 2));

});

test("output stays within the input amplitude", () => {

  const output = timestretch.timeStretch(sine(300, 1), 1.5, SAMPLE_RATE);
  const peak = output.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0);

  assert.ok(peak <= 0.55, `peak ${peak}`);

});
