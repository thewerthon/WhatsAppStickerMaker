// Runs asynchronous tasks with a cap on how many run at the same time.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const MINIMUM_PARALLELISM = 2;
  const MAXIMUM_PARALLELISM = 8;
  const FALLBACK_CORES = 4;

  /** Returns a sensible number of parallel tasks for this device. */
  function defaultParallelism() {

    const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || FALLBACK_CORES;

    return Math.max(MINIMUM_PARALLELISM, Math.min(MAXIMUM_PARALLELISM, cores));

  }

  /**
   * Calls task(item, index) for every item, at most limit at a time, and resolves with the results in
   * item order. On the first failure no new tasks start and the returned promise rejects with that error.
   */
  async function mapWithLimit(items, limit, task) {

    const results = new Array(items.length);
    const state = { next: 0, failed: false };

    async function runNext() {

      while (!state.failed && state.next < items.length) {

        const index = state.next++;

        try {

          results[index] = await task(items[index], index);

        } catch (error) {

          state.failed = true;
          throw error;

        }

      }

    }

    const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, runNext);

    await Promise.all(runners);

    return results;

  }

  StickerMaker.concurrency = { mapWithLimit, defaultParallelism };

})();
