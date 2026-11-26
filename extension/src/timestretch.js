// Changes the speed of audio while keeping its pitch (WSOLA: waveform-similarity overlap-add).
// Short windowed frames are copied from the input at a stretched pace; each frame is shifted slightly
// to the position that best continues the previous one, so voices and music stay natural.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const FRAME_SECONDS = 0.04;        // analysis frame (about 40 ms, typical for speech)
  const TOLERANCE_SECONDS = 0.01;    // how far a frame may shift to match the previous one
  const CORRELATION_STEP = 2;        // compare every other sample: much faster, same choice in practice
  const UNCHANGED_EPSILON = 1e-3;
  const NORMALIZATION_FLOOR = 1e-6;

  function hannWindow(length) {

    const window = new Float32Array(length);

    for (let index = 0; index < length; index++) window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (length - 1));

    return window;

  }

  function correlation(samples, first, second, length) {

    let sum = 0;

    for (let index = 0; index < length; index += CORRELATION_STEP) sum += samples[first + index] * samples[second + index];

    return sum;

  }

  // Finds the input position near `nominal` whose start best matches the natural continuation at `target`.
  function bestOffset(samples, nominal, target, overlap, tolerance, lastStart) {

    let best = Math.max(0, Math.min(lastStart, nominal));
    let bestScore = -Infinity;
    const from = Math.max(0, nominal - tolerance);
    const to = Math.min(lastStart, nominal + tolerance);

    for (let candidate = from; candidate <= to; candidate++) {

      const score = correlation(samples, candidate, target, overlap);

      if (score > bestScore) {

        bestScore = score;
        best = candidate;

      }

    }

    return best;

  }

  // Fallback for clips shorter than one frame: plain linear resampling (changes pitch, but they are tiny).
  function resample(samples, speed) {

    const length = Math.max(1, Math.round(samples.length / speed));
    const output = new Float32Array(length);

    for (let index = 0; index < length; index++) {

      const position = Math.min(samples.length - 1, index * speed);
      const left = Math.floor(position);
      const right = Math.min(samples.length - 1, left + 1);
      const fraction = position - left;

      output[index] = samples[left] * (1 - fraction) + samples[right] * fraction;

    }

    return output;

  }

  /**
   * Returns the samples played at a speed (2 = twice as fast, half as long) with the same pitch.
   * The output lasts round(samples.length / speed) samples.
   */
  function timeStretch(samples, speed, sampleRate) {

    if (Math.abs(speed - 1) < UNCHANGED_EPSILON) return Float32Array.from(samples);

    const frameLength = Math.round(FRAME_SECONDS * sampleRate);
    const synthesisHop = Math.floor(frameLength / 2);
    const tolerance = Math.round(TOLERANCE_SECONDS * sampleRate);
    const outputLength = Math.max(1, Math.round(samples.length / speed));

    if (samples.length < frameLength * 2) return resample(samples, speed);

    const window = hannWindow(frameLength);
    const output = new Float32Array(outputLength + frameLength);
    const weight = new Float32Array(outputLength + frameLength);
    const lastStart = samples.length - frameLength;
    let previous = 0;

    for (let frame = 0; frame * synthesisHop < outputLength; frame++) {

      const nominal = Math.min(lastStart, Math.round(frame * synthesisHop * speed));
      const target = Math.min(lastStart, previous + synthesisHop);
      const start = frame === 0 ? 0 : bestOffset(samples, nominal, target, synthesisHop, tolerance, lastStart);
      const outputStart = frame * synthesisHop;

      for (let index = 0; index < frameLength; index++) {

        output[outputStart + index] += samples[start + index] * window[index];
        weight[outputStart + index] += window[index];

      }

      previous = start;

    }

    const result = new Float32Array(outputLength);

    for (let index = 0; index < outputLength; index++) result[index] = weight[index] > NORMALIZATION_FLOOR ? output[index] / weight[index] : 0;

    return result;

  }

  StickerMaker.timestretch = { timeStretch };

})();
