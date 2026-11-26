// Volume processing for the sticker audio: optional loudness normalization, manual gain and a soft limiter.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const TARGET_RMS = 0.126;           // about -18 dBFS: typical level of speech and music on phones
  const PEAK_CEILING = 0.89;          // about -1 dBFS: normalization never pushes peaks past this
  const MAXIMUM_NORMALIZE_GAIN = 10;  // +20 dB: avoids turning near-silent clips into loud noise
  const SILENCE_RMS = 1e-4;
  const LIMITER_THRESHOLD = 0.9;      // samples above this (only reachable with manual gain) are compressed smoothly
  const LIMITER_CEILING = 0.98;       // the limiter output approaches this level and never reaches full scale
  const MINIMUM_GAIN_DB = -20;
  const MAXIMUM_GAIN_DB = 20;

  const decibelsToLinear = (decibels) => 10 ** (decibels / 20);

  /** Returns the root mean square level of the samples. */
  function rootMeanSquare(samples) {

    let sumOfSquares = 0;

    for (let index = 0; index < samples.length; index++) sumOfSquares += samples[index] * samples[index];

    return samples.length ? Math.sqrt(sumOfSquares / samples.length) : 0;

  }

  /** Returns the largest absolute sample value. */
  function peakLevel(samples) {

    let peak = 0;

    for (let index = 0; index < samples.length; index++) peak = Math.max(peak, Math.abs(samples[index]));

    return peak;

  }

  /**
   * Returns the gain that brings the samples towards the target loudness (1 for silence).
   * The gain is capped so the loudest peak stays below the ceiling: clips with strong peaks get
   * less boost instead of being squashed by the limiter (which distorts them).
   */
  function normalizationGain(samples) {

    const level = rootMeanSquare(samples);

    if (level < SILENCE_RMS) return 1;

    return Math.min(MAXIMUM_NORMALIZE_GAIN, TARGET_RMS / level, PEAK_CEILING / peakLevel(samples));

  }

  /** Compresses one sample above the threshold so the output never reaches full scale. */
  function softLimit(sample) {

    const magnitude = Math.abs(sample);

    if (magnitude <= LIMITER_THRESHOLD) return sample;

    const headroom = LIMITER_CEILING - LIMITER_THRESHOLD;
    const limited = LIMITER_THRESHOLD + headroom * Math.tanh((magnitude - LIMITER_THRESHOLD) / headroom);

    return Math.sign(sample) * limited;

  }

  /**
   * Applies normalization (optional) and a gain in dB to the samples in place, then soft-limits them.
   * Returns the total linear gain applied before limiting.
   */
  function applyLoudness(samples, { normalize = false, gainDecibels = 0 } = {}) {

    const clampedGain = Math.min(MAXIMUM_GAIN_DB, Math.max(MINIMUM_GAIN_DB, +gainDecibels || 0));
    const gain = (normalize ? normalizationGain(samples) : 1) * decibelsToLinear(clampedGain);

    if (gain === 1) return gain;

    for (let index = 0; index < samples.length; index++) samples[index] = softLimit(samples[index] * gain);

    return gain;

  }

  StickerMaker.loudness = { applyLoudness, normalizationGain, rootMeanSquare, peakLevel, softLimit, PEAK_CEILING, MINIMUM_GAIN_DB, MAXIMUM_GAIN_DB };

})();
