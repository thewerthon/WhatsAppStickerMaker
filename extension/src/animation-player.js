// Plays an animated image (GIF, animated WebP, APNG) on a canvas with a media-element-like interface
// (currentTime, playbackRate, play, pause, paused, "seeked"/"play"/"pause"/"ended" events), so it can drive the trimmer.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const DEFAULT_MAXIMUM_SIDE = 480;
  const END_EPSILON_MS = 0.001;

  /** Creates a canvas-based player for animated images. */
  function createAnimationPlayer({ maximumSide = DEFAULT_MAXIMUM_SIDE } = {}) {

    const events = new EventTarget();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    const state = { decoder: null, ends: [], duration: 0, time: 0, paused: true, shownIndex: -1, renderToken: 0, rendering: false, frameRequest: 0, clockOrigin: 0, timeOrigin: 0, muted: false, rate: 1 };

    const dispatch = (type) => events.dispatchEvent(new Event(type));
    const totalMilliseconds = () => state.ends[state.ends.length - 1] || 0;
    const indexAt = (seconds) => StickerMaker.timeline.frameIndexAt(state.ends, Math.min(seconds * 1000, totalMilliseconds() - END_EPSILON_MS));

    async function render(index, token) {

      if (!state.decoder || index === state.shownIndex) return;

      state.rendering = true;

      try {

        const { image } = await state.decoder.decode({ frameIndex: index });

        if (token === state.renderToken) {

          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          state.shownIndex = index;

        }

        image.close();

      } finally {

        state.rendering = false;

      }

    }

    function seek(seconds) {

      state.time = Math.max(0, Math.min(state.duration, seconds));
      const token = ++state.renderToken;

      render(indexAt(state.time), token)
        .catch((error) => StickerMaker.log && StickerMaker.log("warn", "player:frame", error))
        .then(() => {

          if (token === state.renderToken) dispatch("seeked");

        });

    }

    function tick() {

      state.time = Math.min(state.duration, state.timeOrigin + ((performance.now() - state.clockOrigin) / 1000) * state.rate);

      if (!state.rendering) render(indexAt(state.time), state.renderToken).catch(() => {});

      if (state.time >= state.duration) {

        pause();
        dispatch("ended");

        return;

      }

      state.frameRequest = requestAnimationFrame(tick);

    }

    function play() {

      if (!state.decoder) return Promise.resolve();

      if (state.time >= state.duration) state.time = 0;

      state.paused = false;
      state.clockOrigin = performance.now();
      state.timeOrigin = state.time;
      cancelAnimationFrame(state.frameRequest);
      state.frameRequest = requestAnimationFrame(tick);
      dispatch("play");

      return Promise.resolve();

    }

    function pause() {

      if (state.paused) return;

      state.paused = true;
      cancelAnimationFrame(state.frameRequest);
      dispatch("pause");

    }

    function clear() {

      pause();
      state.renderToken++;

      if (state.decoder) state.decoder.close();

      Object.assign(state, { decoder: null, ends: [], duration: 0, time: 0, shownIndex: -1 });
      context.clearRect(0, 0, canvas.width, canvas.height);

    }

    /** Loads an animated image file or blob and shows its first frame. Returns its info. */
    async function load(file) {

      clear();

      const info = await StickerMaker.probeAnimation(file);
      const scale = Math.min(1, maximumSide / Math.max(info.width, info.height));

      canvas.width = Math.max(1, Math.round(info.width * scale));
      canvas.height = Math.max(1, Math.round(info.height * scale));
      state.decoder = await StickerMaker.openAnimationDecoder(file);
      state.ends = StickerMaker.timeline.frameEnds(info.durs);
      state.duration = totalMilliseconds() / 1000;
      await render(0, state.renderToken);
      dispatch("loadeddata");

      return info;

    }

    return {
      element: canvas,
      load, clear, play, pause,
      addEventListener: (...args) => events.addEventListener(...args),
      removeEventListener: (...args) => events.removeEventListener(...args),
      get currentTime() { return state.time; },
      set currentTime(seconds) { seek(seconds); },
      get duration() { return state.duration; },
      get paused() { return state.paused; },
      get muted() { return state.muted; },
      set muted(value) { state.muted = !!value; },
      get playbackRate() { return state.rate; },
      set playbackRate(value) {

        // Restart the clock from the current position so the speed change doesn't make it jump.
        state.timeOrigin = state.time;
        state.clockOrigin = performance.now();
        state.rate = value > 0 ? value : 1;

      },
    };

  }

  StickerMaker.createAnimationPlayer = createAnimationPlayer;

})();
