const test = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./load.js");

const { loudness } = loadModules("loudness.js");

const sine = (amplitude, length = 4800) => Float32Array.from({ length }, (_, index) => amplitude * Math.sin((2 * Math.PI * 440 * index) / 48000));
const peakOf = (samples) => samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);

test("no processing leaves samples untouched", () => {

  const samples = sine(0.3);
  const copy = Float32Array.from(samples);

  assert.equal(loudness.applyLoudness(samples, {}), 1);
  assert.deepEqual(samples, copy);

});

test("normalization raises quiet audio towards the target level", () => {

  const samples = sine(0.02);
  const before = loudness.rootMeanSquare(samples);

  loudness.applyLoudness(samples, { normalize: true });

  assert.ok(loudness.rootMeanSquare(samples) > before * 5);
  assert.ok(peakOf(samples) < 1);

});

test("normalization never pushes peaks past the ceiling", () => {

  // Quiet speech-like signal with one strong transient (high crest factor, like the reported clip).
  const samples = sine(0.03);

  samples[100] = 0.5;

  const gain = loudness.normalizationGain(samples);

  assert.ok(Math.abs(gain - loudness.PEAK_CEILING / 0.5) < 1e-6);

  loudness.applyLoudness(samples, { normalize: true });

  assert.ok(Math.abs(peakOf(samples) - loudness.PEAK_CEILING) < 1e-6);

});

test("normalization lowers audio that is louder than the target", () => {

  assert.ok(loudness.normalizationGain(sine(0.8)) < 1);

});

test("normalization gain is capped for near-silent audio", () => {

  assert.equal(loudness.normalizationGain(new Float32Array(100)), 1);
  assert.equal(loudness.normalizationGain(sine(0.001)), 10);

});

test("positive gain never clips thanks to the soft limiter", () => {

  const samples = sine(0.9);

  loudness.applyLoudness(samples, { gainDecibels: 20 });

  assert.ok(peakOf(samples) < 1);
  assert.ok(peakOf(samples) > 0.9);

});

test("gain is clamped to the allowed range", () => {

  const samples = sine(0.5);
  const gain = loudness.applyLoudness(samples, { gainDecibels: -100 });

  assert.ok(Math.abs(gain - 10 ** (loudness.MINIMUM_GAIN_DB / 20)) < 1e-9);

});

test("softLimit is transparent below the threshold and bounded above", () => {

  assert.equal(loudness.softLimit(0.5), 0.5);
  assert.equal(loudness.softLimit(-0.5), -0.5);
  assert.ok(loudness.softLimit(5) < 1);
  assert.ok(loudness.softLimit(-5) > -1);
  assert.ok(loudness.softLimit(0.9) > 0.8);

});
