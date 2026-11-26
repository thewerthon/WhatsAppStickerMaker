// Clip selection math (start, end, duration, optional locked duration) and animation frame timing.
// A selection is { start, end } in seconds within [0, total], at least minimumLength long.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

  const MINIMUM_SPEED = 0.25;
  const MAXIMUM_SPEED = 4;

  /** Moves the start; with a locked duration the whole selection slides instead. */
  function withStart(selection, value, { total, minimumLength, locked }) {

    const length = selection.end - selection.start;

    if (locked) return slideTo(value, length, total);

    return { start: clamp(value, 0, selection.end - minimumLength), end: selection.end };

  }

  /** Moves the end; with a locked duration the whole selection slides instead. */
  function withEnd(selection, value, { total, minimumLength, locked }) {

    const length = selection.end - selection.start;

    if (locked) return slideTo(value - length, length, total);

    return { start: selection.start, end: clamp(value, selection.start + minimumLength, total) };

  }

  /** Changes the duration keeping the start; if it would pass the end of the media, the start moves back. */
  function withLength(selection, value, { total, minimumLength }) {

    const length = clamp(value, Math.min(minimumLength, total), total);
    const start = Math.min(selection.start, total - length);

    return { start, end: start + length };

  }

  /** Shifts the whole selection by a delta in seconds, keeping its duration. */
  function shifted(selection, delta, { total }) {

    return slideTo(selection.start + delta, selection.end - selection.start, total);

  }

  function slideTo(start, length, total) {

    const clampedStart = clamp(start, 0, Math.max(0, total - length));

    return { start: clampedStart, end: clampedStart + length };

  }

  /** Returns the cumulative end time (ms) of each frame from a list of frame durations (ms). */
  function frameEnds(durations) {

    const ends = [];
    let accumulated = 0;

    for (const duration of durations) {

      accumulated += duration;
      ends.push(accumulated);

    }

    return ends;

  }

  /** Returns the index of the frame shown at a time (ms), looping over the animation. */
  function frameIndexAt(ends, milliseconds) {

    const total = ends[ends.length - 1] || 1;
    const time = ((milliseconds % total) + total) % total;
    let index = 0;

    while (index < ends.length - 1 && ends[index] <= time) index++;

    return index;

  }

  /** Keeps a playback speed within the supported range (1 for invalid values). */
  function clampSpeed(speed) {

    return Number.isFinite(speed) && speed > 0 ? clamp(speed, MINIMUM_SPEED, MAXIMUM_SPEED) : 1;

  }

  /** Returns how long a clip lasts when played at a speed. */
  function outputLength(clipLength, speed) {

    return clipLength / clampSpeed(speed);

  }

  /** Returns the speed that makes a clip last the target length (clamped to the supported range). */
  function speedForLength(clipLength, targetLength) {

    if (!(targetLength > 0)) return 1;

    return clampSpeed(clipLength / targetLength);

  }

  StickerMaker.timeline = {
    withStart, withEnd, withLength, shifted, frameEnds, frameIndexAt,
    clampSpeed, outputLength, speedForLength, MINIMUM_SPEED, MAXIMUM_SPEED,
  };

})();
