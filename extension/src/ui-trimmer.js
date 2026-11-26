// Clip trimmer: a timeline with handles, start/end/duration fields with an optional duration lock,
// and play buttons that show their play/pause state. Works with a video, an audio file (waveform)
// or an animated image (through the animation player).
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const { createElement, translate, formatTime, formatSpeed, store } = StickerMaker.ui;
  const timeline = StickerMaker.timeline;

  const FRAME = 1 / 30;            // fine-adjustment step
  const MINIMUM_LENGTH = 0.3;      // shortest allowed clip
  const DEFAULT_LENGTH = 10;       // initial clip when a file is opened
  const ENDING_LENGTH = 2;         // "last seconds" playback
  const SPEED_PRESETS = [0.5, 1, 1.5, 2];
  const DURATION_PRESETS = [3, 5, 10, 15];   // seconds, for both the clip and the final duration
  const SAME_LENGTH = 0.005;
  const SPEED_STEP = 0.05;
  const SAME_SPEED = 1e-3;
  const CURSOR_END_MARGIN = 0.1;   // the cursor must be this far from the end to play from it
  const SLIDE_THRESHOLD_PX = 4;    // a press inside the selection that moves less than this is a seek
  const LOCK_STORAGE_KEY = "sticker-maker-duration-lock";
  const PLAY_ICON = "▶ ";
  const PAUSE_ICON = "⏸ ";

  const PLAY_MODES = [
    { mode: "clip", labelKey: "trim.playStart", titleKey: "trim.playStartTitle" },
    { mode: "cursor", labelKey: "trim.playCursor", titleKey: "trim.playCursorTitle" },
    { mode: "ending", labelKey: "trim.playEnding", titleKey: "trim.playEndingTitle" },
  ];

  /** A row of quick-pick buttons; render() marks the active value and disables those that don't apply. */
  function createPresetGroup(values, formatLabel, onPick) {

    const buttons = values.map((value) => createElement("button", { textContent: formatLabel(value), onclick: () => onPick(value) }));

    return {
      element: createElement("span", { class: "seg presets" }, buttons),
      render(isActive, isEnabled) {

        buttons.forEach((button, index) => {

          button.classList.toggle("on", isActive(values[index]));
          button.disabled = !isEnabled(values[index]);

        });

      },
    };

  }

  const formatSeconds = (seconds) => seconds + " s";

  /**
   * Coordinates playback across the panel: whoever starts playing stops whatever was playing before.
   * claim() takes a stop function; release() forgets it if it is still the current one.
   */
  function createPlaybackCoordinator() {

    let current = null;

    return {

      claim(stop) {

        if (current && current !== stop) current();

        current = stop;

      },

      release(stop) {

        if (current === stop) current = null;

      },

      stopAll() {

        if (current) current();

        current = null;

      },

    };

  }

  // Wraps a native <video>/<audio> element: object URL management and the "ready" signal.
  function createNativeSource(media) {

    let url = null;

    return {

      load(file) {

        if (url) URL.revokeObjectURL(url);

        url = URL.createObjectURL(file);

        return new Promise((resolve, reject) => {

          media.addEventListener("loadeddata", resolve, { once: true });
          media.addEventListener("error", () => reject(new Error(translate("error.videoUnreadable"))), { once: true });
          media.src = url;

        });

      },

      clear() {

        if (url) URL.revokeObjectURL(url);

        url = null;
        media.removeAttribute("src");

      },

    };

  }

  /**
   * Creates a trimmer. kind is "video", "audio" or "animation". waveform also shows the sound waves
   * behind the timeline of a video (an audio trimmer always shows them). Video and animation trimmers
   * also have a playback speed, linked to the final duration (the clip length divided by the speed).
   * context provides isBusy() and the playback coordinator.
   */
  function createTrimmer({ kind, hint, context, waveform = false }) {

    const isAudio = kind === "audio";
    const showsWave = isAudio || waveform;
    const player = kind === "animation" ? StickerMaker.createAnimationPlayer() : null;
    const media = player || createElement(isAudio ? "audio" : "video", { playsInline: true, preload: "auto" });
    const source = player || createNativeSource(media);
    const visual = isAudio ? null : (player ? player.element : media);
    const stage = isAudio ? null : createElement("div", { class: "stage" }, visual);
    const wave = showsWave ? createElement("canvas") : null;
    const selectionBar = createElement("div", { class: "sel", title: translate("trim.selection") });
    const startHandle = createElement("div", { class: "handle start", title: translate("trim.handleStart") });
    const endHandle = createElement("div", { class: "handle end", title: translate("trim.handleEnd") });
    const playhead = createElement("div", { class: "ph" });
    const track = createElement("div", { class: "track" + (showsWave ? " audio" : ""), title: translate("trim.track") }, wave, selectionBar, playhead, startHandle, endHandle);
    const totalLabel = createElement("span");
    const cursorLabel = createElement("span", { class: "muted grow", style: "text-align:right" });
    const startInput = createElement("input", { type: "number", min: 0, step: 0.01 });
    const endInput = createElement("input", { type: "number", min: 0, step: 0.01 });
    const lengthInput = createElement("input", { type: "number", min: MINIMUM_LENGTH, step: 0.01 });
    const lockButton = createElement("button", { class: "sec icon lock", title: translate("trim.lock") });
    const showsSpeed = !isAudio;
    const speedInput = createElement("input", { type: "number", min: StickerMaker.timeline.MINIMUM_SPEED, max: StickerMaker.timeline.MAXIMUM_SPEED, step: SPEED_STEP });
    const finalInput = createElement("input", { type: "number", min: MINIMUM_LENGTH, step: 0.01 });
    const speedPresets = createPresetGroup(SPEED_PRESETS, formatSpeed, (speed) => setSpeed(speed));
    const lengthPresets = createPresetGroup(DURATION_PRESETS, formatSeconds, (seconds) => setLength(seconds));
    const finalPresets = createPresetGroup(DURATION_PRESETS, formatSeconds, (seconds) => setSpeed(StickerMaker.timeline.speedForLength(state.end - state.start, seconds)));
    const playButtons = PLAY_MODES.map(({ mode, titleKey }) => createElement("button", { class: "sec play", title: translate(titleKey), onclick: () => togglePlay(mode) }));
    const state = { start: 0, end: 0, playhead: 0, stopAt: null, duration: 0, offset: 0, peaks: null, peakMax: 1, muted: false, locked: !!store.get(LOCK_STORAGE_KEY, false), playMode: null, lastLength: DEFAULT_LENGTH, speed: 1 };
    const changeListeners = new Set();
    const stepButton = (text, titleKey, handler) => createElement("button", { class: "sec icon", textContent: text, title: translate(titleKey), onclick: handler });
    const cursorButton = (titleKey, handler) => createElement("button", { class: "sec", textContent: translate("trim.toCursor"), title: translate(titleKey), onclick: handler });

    const element = createElement("div", null,
      stage, track,
      createElement("div", { class: "times" }, createElement("span", null, formatTime(0)), totalLabel),
      createElement("div", { class: "row" }, playButtons, cursorLabel),
      createElement("div", { class: "trim" },
        createElement("span", null, translate("trim.start")),
        createElement("span", { class: "row", style: "margin:0" },
          stepButton("−", "trim.frameBack", () => setStart(state.start - FRAME)), startInput, stepButton("+", "trim.frameForward", () => setStart(state.start + FRAME))),
        createElement("span", { class: "row", style: "margin:0" }, cursorButton("trim.startToCursor", () => setStart(state.playhead))),
        createElement("span", null, translate("trim.end")),
        createElement("span", { class: "row", style: "margin:0" },
          stepButton("−", "trim.frameBack", () => setEnd(state.end - FRAME)), endInput, stepButton("+", "trim.frameForward", () => setEnd(state.end + FRAME))),
        createElement("span", { class: "row", style: "margin:0" }, cursorButton("trim.endToCursor", () => setEnd(state.playhead))),
        createElement("span", null, translate("trim.duration")),
        createElement("span", { class: "row", style: "margin:0" }, lengthInput, lockButton),
        lengthPresets.element,
        showsSpeed ? [
          createElement("span", null, translate("trim.speed")),
          createElement("span", { class: "row", style: "margin:0" }, speedInput, "×"),
          speedPresets.element,
          createElement("span", null, translate("trim.finalDuration")),
          createElement("span", { class: "row", style: "margin:0" }, finalInput, "s"),
          finalPresets.element,
        ] : null),
      hint ? createElement("div", { class: "muted", style: "margin-top:6px" }, hint) : null);

    const isPlaying = () => !media.paused;
    const cursorPlayable = () => state.playhead >= state.start && state.playhead < state.end - CURSOR_END_MARGIN;

    function renderPlayButtons() {

      PLAY_MODES.forEach(({ mode, labelKey }, index) => {

        const active = state.playMode === mode && isPlaying();
        const button = playButtons[index];

        button.textContent = active ? PAUSE_ICON + translate("trim.pause") : PLAY_ICON + translate(labelKey);
        button.classList.toggle("on", active);
        button.setAttribute("aria-pressed", String(active));
        button.disabled = !state.duration || (mode === "cursor" && !active && !cursorPlayable());

      });

    }

    function layout() {

      const total = state.duration || 1;
      const percent = (value) => Math.max(0, Math.min(100, (value / total) * 100)) + "%";

      selectionBar.style.left = percent(state.start);
      selectionBar.style.width = Math.max(0, ((state.end - state.start) / total) * 100) + "%";
      startHandle.style.left = percent(state.start);
      endHandle.style.left = percent(state.end);
      playhead.style.left = percent(state.playhead);
      totalLabel.textContent = formatTime(state.duration);
      cursorLabel.textContent = translate("trim.cursor", { time: formatTime(state.playhead) });

      const focused = element.getRootNode().activeElement;

      if (focused !== startInput) startInput.value = state.start.toFixed(2);
      if (focused !== endInput) endInput.value = state.end.toFixed(2);
      if (focused !== lengthInput) lengthInput.value = (state.end - state.start).toFixed(2);

      lengthInput.max = state.duration.toFixed(2);
      lengthPresets.render((seconds) => Math.abs(state.end - state.start - seconds) < SAME_LENGTH, (seconds) => !!state.duration && seconds <= state.duration + SAME_LENGTH);

      if (showsSpeed) {

        if (focused !== speedInput) speedInput.value = state.speed.toFixed(2);
        if (focused !== finalInput) finalInput.value = StickerMaker.timeline.outputLength(state.end - state.start, state.speed).toFixed(2);

        const length = state.end - state.start;
        const output = StickerMaker.timeline.outputLength(length, state.speed);
        const reachableSpeed = (seconds) => length / seconds >= StickerMaker.timeline.MINIMUM_SPEED - SAME_SPEED && length / seconds <= StickerMaker.timeline.MAXIMUM_SPEED + SAME_SPEED;

        speedPresets.render((speed) => Math.abs(speed - state.speed) < SAME_SPEED, () => !!state.duration);
        finalPresets.render((seconds) => Math.abs(output - seconds) < SAME_LENGTH, (seconds) => !!state.duration && reachableSpeed(seconds));

      }

      lockButton.textContent = state.locked ? "🔒" : "🔓";
      lockButton.classList.toggle("on", state.locked);
      lockButton.setAttribute("aria-pressed", String(state.locked));
      renderPlayButtons();

    }

    function drawWave() {

      if (!wave) return;

      const width = track.clientWidth;
      const height = track.clientHeight;

      if (!width) return;

      const pixelRatio = window.devicePixelRatio || 1;

      wave.width = Math.round(width * pixelRatio);
      wave.height = Math.round(height * pixelRatio);

      const context2d = wave.getContext("2d");

      context2d.clearRect(0, 0, wave.width, wave.height);

      if (!state.peaks) return;

      context2d.fillStyle = getComputedStyle(track).getPropertyValue("--muted").trim() || "#667781";

      const count = state.peaks.length;
      const columns = wave.width;
      const middle = wave.height / 2;
      const scale = 1 / (state.peakMax || 1);

      for (let column = 0; column < columns; column++) {

        const from = Math.floor((column / columns) * count);
        const to = Math.max(from + 1, Math.floor(((column + 1) / columns) * count));
        let peak = 0;

        for (let index = from; index < to && index < count; index++) if (state.peaks[index] > peak) peak = state.peaks[index];

        const barHeight = Math.max(1, peak * scale * (wave.height - 4));

        context2d.fillRect(column, middle - barHeight / 2, 1, barHeight);

      }

    }

    if (wave && typeof ResizeObserver !== "undefined") new ResizeObserver(drawWave).observe(track);

    // Chained seeks: the next one is requested when the previous one finished (smooth dragging).
    let seeking = false;
    let pendingSeek = null;

    function seekTo(seconds) {

      pendingSeek = seconds;

      if (!seeking) performSeek();

    }

    function performSeek() {

      if (pendingSeek == null) return;

      const seconds = pendingSeek;

      pendingSeek = null;
      seeking = true;
      state.playhead = seconds;
      media.currentTime = state.offset + seconds;
      layout();

    }

    media.addEventListener("seeked", () => {

      seeking = false;

      if (pendingSeek != null) performSeek();

    });

    const emitChange = () => {

      layout();
      changeListeners.forEach((listener) => listener());

    };

    const selectionOptions = () => ({ total: state.duration, minimumLength: MINIMUM_LENGTH, locked: state.locked });

    function applySelection(selection, seekTarget) {

      if (!state.duration) return;

      state.start = selection.start;
      state.end = selection.end;
      state.lastLength = state.end - state.start;
      emitChange();

      if (seekTarget == null) return;

      stop();
      seekTo(seekTarget(selection));

    }

    const seekStart = (selection) => selection.start;
    const seekEnd = (selection) => Math.max(selection.start, selection.end - FRAME);

    function setStart(value) {

      applySelection(timeline.withStart(state, value, selectionOptions()), seekStart);

    }

    function setEnd(value) {

      applySelection(timeline.withEnd(state, value, selectionOptions()), seekEnd);

    }

    function setLength(value) {

      applySelection(timeline.withLength(state, value, selectionOptions()), null);

    }

    function slideBy(delta) {

      applySelection(timeline.shifted(drag.originSelection, delta, selectionOptions()), null);

    }

    // Number fields: invalid input restores the previous value instead of collapsing the clip.
    function bindNumber(input, apply) {

      input.addEventListener("change", () => {

        const value = parseFloat(input.value);

        if (Number.isFinite(value)) apply(value);

        layout();

      });

    }

    bindNumber(startInput, setStart);
    bindNumber(endInput, setEnd);
    bindNumber(lengthInput, setLength);
    bindNumber(speedInput, (value) => setSpeed(value));
    bindNumber(finalInput, (value) => setSpeed(StickerMaker.timeline.speedForLength(state.end - state.start, value)));

    function setSpeed(value) {

      state.speed = StickerMaker.timeline.clampSpeed(value);
      media.playbackRate = state.speed;
      emitChange();

    }
    lockButton.addEventListener("click", () => {

      state.locked = !state.locked;
      store.set(LOCK_STORAGE_KEY, state.locked);
      layout();

    });

    const timeAt = (event) => {

      const bounds = track.getBoundingClientRect();

      return Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * state.duration;

    };

    let drag = null;

    track.addEventListener("pointerdown", (event) => {

      if (!state.duration || context.isBusy()) return;

      const time = timeAt(event);
      const insideSelection = time > state.start && time < state.end;
      const target = event.target === startHandle ? "start" : event.target === endHandle ? "end" : insideSelection ? "pending" : "seek";

      drag = { target, originX: event.clientX, originTime: time, originSelection: { start: state.start, end: state.end } };
      track.setPointerCapture(event.pointerId);
      stop();

      // Handles only move with the pointer movement (no jump to the click point); other targets act at once.
      if (target === "seek") applyDrag(event);

    });

    track.addEventListener("pointermove", (event) => {

      if (!drag) return;

      if (drag.target === "pending" && Math.abs(event.clientX - drag.originX) >= SLIDE_THRESHOLD_PX) drag.target = "slide";

      if (drag.target !== "pending") applyDrag(event);

    });

    const endDrag = () => {

      if (drag && drag.target === "pending") seekTo(drag.originTime);
      if (drag && drag.target === "slide") seekTo(state.start);

      drag = null;

    };

    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);

    function applyDrag(event) {

      const time = timeAt(event);

      const delta = time - drag.originTime;

      if (drag.target === "start") setStart(drag.originSelection.start + delta);
      else if (drag.target === "end") setEnd(drag.originSelection.end + delta);
      else if (drag.target === "slide") slideBy(delta);
      else seekTo(time);

    }

    let frameRequest = 0;

    function tick() {

      state.playhead = Math.max(0, media.currentTime - state.offset);
      layout();

      if (state.stopAt != null && media.currentTime >= state.offset + state.stopAt) {

        stop();

        return;

      }

      if (!media.paused) frameRequest = requestAnimationFrame(tick);

    }

    ["play", "pause", "ended"].forEach((type) => media.addEventListener(type, () => {

      // A pause queued by switching ranges arrives after the new play() call: keep the new mode then.
      if (type !== "play" && media.paused) state.playMode = null;

      layout();

    }));

    function stop() {

      cancelAnimationFrame(frameRequest);

      if (!media.paused) media.pause();

      state.stopAt = null;
      state.playMode = null;
      context.playback.release(stop);
      layout();

    }

    /** Plays a range for a play button mode, stopping any other playback in the panel first. */
    function play(from, to, mode) {

      stop();
      context.playback.claim(stop);
      state.stopAt = to;
      state.playMode = mode;
      media.muted = state.muted;
      media.playbackRate = state.speed;
      seeking = false;
      pendingSeek = null;
      media.currentTime = state.offset + from;

      return media.play()
        .then(() => { frameRequest = requestAnimationFrame(tick); })
        .catch((error) => StickerMaker.log("warn", "ui:play-failed", error));

    }

    function rangeFor(mode) {

      if (mode === "cursor") return [state.playhead, state.end];
      if (mode === "ending") return [Math.max(state.start, state.end - ENDING_LENGTH), state.end];

      return [state.start, state.end];

    }

    function togglePlay(mode) {

      if (state.playMode === mode && isPlaying()) {

        stop();

        return;

      }

      const [from, to] = rangeFor(mode);

      play(from, to, mode);

    }

    /** Loads a file. meta: { duration, offset, peaks, peakMax, width, height }. */
    async function load(file, { duration, offset = 0, peaks = null, peakMax = 1, width = 0, height = 0 }) {

      stop();

      const length = state.locked ? state.lastLength : DEFAULT_LENGTH;

      // A new file starts at normal speed: the speed belongs to the content being trimmed.
      Object.assign(state, { duration, offset, start: 0, end: Math.min(duration, length), playhead: 0, peaks, peakMax, speed: 1 });

      if (stage) StickerMaker.cropper.setStageAspect(stage, width, height);

      emitChange();
      requestAnimationFrame(drawWave);
      await source.load(file);
      media.playbackRate = state.speed;
      seekTo(0);

    }

    function clear() {

      stop();
      source.clear();
      Object.assign(state, { duration: 0, start: 0, end: 0, playhead: 0, peaks: null });
      emitChange();
      drawWave();

    }

    layout();

    return {
      element, stage, load, clear, stop, drawWave,
      onChange: (listener) => changeListeners.add(listener),
      setMuted: (muted) => {

        state.muted = muted;
        media.muted = muted;

      },
      get loaded() { return state.duration > 0; },
      get start() { return state.start; },
      get len() { return state.end - state.start; },
      get speed() { return state.speed; },
      /** How long the clip lasts in the sticker at the chosen speed. */
      get outputLength() { return StickerMaker.timeline.outputLength(state.end - state.start, state.speed); },
    };

  }

  StickerMaker.ui.createTrimmer = createTrimmer;
  StickerMaker.ui.createPlaybackCoordinator = createPlaybackCoordinator;

})();
