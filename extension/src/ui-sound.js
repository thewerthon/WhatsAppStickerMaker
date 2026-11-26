// "Sound" section: no sound, the video's own sound, or another audio file (with its own clip),
// plus what to do when the image and the audio last differently.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const ui = StickerMaker.ui;
  const { createElement, translate, formatTime, formatDecimal, store, createPicker } = ui;
  const log = (level, event, data) => StickerMaker.log(level, event, data);

  const MODE_NONE = "none";
  const MODE_OWN = "own";
  const MODE_OTHER = "other";
  const FIT_STORAGE_KEY = "sticker-maker-fit";
  const MODE_STORAGE_KEY = "sticker-maker-audio-mode";
  const MODES = [MODE_NONE, MODE_OWN, MODE_OTHER];
  const NORMALIZE_STORAGE_KEY = "sticker-maker-normalize";
  const GAIN_STORAGE_KEY = "sticker-maker-gain-db";
  const SYNC_STORAGE_KEY = "sticker-maker-sync-ms";
  const FIT_INDEPENDENT = "independent";
  const FIT_LOOP = "loop";
  const FIT_FREEZE = "freeze";
  const SAME_DURATION = 0.05;
  const NO_SOUND_PEAK = 0.001;
  const AUDIO_ACCEPT = "audio/*,video/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac,.mp4,.mov,.webm";

  let groupCounter = 0;

  /** Creates the Sound section. onChange fires whenever the sound choice or the audio clip changes. */
  function createSoundSection({ context, onChange }) {

    const groupName = "sticker-maker-sound-" + ++groupCounter;
    const state = { mode: MODE_NONE, file: null, visualKind: null, ownAvailable: false, visualLength: 0 };
    const picker = createPicker({ label: translate("audio.choose"), accept: AUDIO_ACCEPT, hint: translate("audio.hint") });
    const trimmer = ui.createTrimmer({ kind: "audio", hint: translate("audio.trimHint"), context });
    const trimmerWrapper = createElement("div", { style: "display:none" }, trimmer.element);
    const fitSelect = createElement("select", null,
      createElement("option", { value: FIT_INDEPENDENT, textContent: translate("sound.fitIndependent") }),
      createElement("option", { value: FIT_LOOP, textContent: translate("sound.fitLoop") }),
      createElement("option", { value: FIT_FREEZE, textContent: translate("sound.fitFreeze") }));
    const summary = createElement("div", { class: "summary" });
    const fitRow = createElement("div", { class: "row" }, createElement("span", null, translate("sound.ifDiffer")), fitSelect);
    const durationParts = createElement("div", null, summary, fitRow);
    const otherWrapper = createElement("div", { class: "sound-other", style: "display:none" }, picker.element, trimmerWrapper, durationParts);
    const ownHint = createElement("span", { class: "muted" });
    const normalizeCheckbox = createElement("input", { type: "checkbox", checked: !!store.get(NORMALIZE_STORAGE_KEY, true) });
    const gainInput = createElement("input", { type: "number", min: StickerMaker.loudness.MINIMUM_GAIN_DB, max: StickerMaker.loudness.MAXIMUM_GAIN_DB, step: 1, value: store.get(GAIN_STORAGE_KEY, 0) });
    const volumeRow = createElement("div", { class: "row sound-volume", style: "gap:8px 24px" },
      createElement("span", null, translate("sound.volume")),
      createElement("label", { class: "row", style: "margin:0", title: translate("sound.normalizeHint") }, normalizeCheckbox, translate("sound.normalize")),
      createElement("label", { class: "row", style: "margin:0" }, translate("sound.gain"), gainInput));

    const syncInput = createElement("input", { type: "number", min: 0, max: 1000, step: 10, value: store.get(SYNC_STORAGE_KEY, 0) });
    const advanced = createElement("details", { class: "sound-advanced" }, createElement("summary", null, translate("format.advanced")),
      createElement("div", { class: "row" }, createElement("span", null, translate("sound.syncOffset")), syncInput,
        createElement("span", { class: "muted" }, translate("sound.syncHint"))));

    syncInput.addEventListener("change", () => {

      store.set(SYNC_STORAGE_KEY, +syncInput.value || 0);
      onChange();

    });
    normalizeCheckbox.addEventListener("change", () => {

      store.set(NORMALIZE_STORAGE_KEY, normalizeCheckbox.checked);
      onChange();

    });
    gainInput.addEventListener("change", () => {

      const value = Math.max(StickerMaker.loudness.MINIMUM_GAIN_DB, Math.min(StickerMaker.loudness.MAXIMUM_GAIN_DB, Math.round(+gainInput.value || 0)));

      gainInput.value = value;
      store.set(GAIN_STORAGE_KEY, value);
      onChange();

    });

    function option(mode, labelKey, extra) {

      const input = createElement("input", { type: "radio", name: groupName, value: mode, onchange: () => setMode(mode) });
      const label = createElement("label", null, input, translate(labelKey), extra);

      return { mode, input, label };

    }

    const options = [option(MODE_NONE, "sound.none"), option(MODE_OWN, "sound.own", ownHint), option(MODE_OTHER, "sound.other")];
    const optionGroup = createElement("div", { class: "sound-options", role: "radiogroup", "aria-label": translate("section.sound") }, options.map((item) => item.label));

    fitSelect.value = store.get(FIT_STORAGE_KEY, FIT_INDEPENDENT);
    fitSelect.addEventListener("change", () => {

      store.set(FIT_STORAGE_KEY, fitSelect.value);
      changed();

    });

    const audioReady = () => !!state.file && trimmer.loaded;

    function summaryText(imageLength, audioLength) {

      const base = translate("sound.summaryBase", { image: formatTime(imageLength), audio: formatTime(audioLength) });
      const fit = fitSelect.value;

      if (fit === FIT_INDEPENDENT) return base + translate("sound.summaryIndependent");
      if (imageLength > audioLength) return base + translate("sound.summaryTrimmed", { duration: formatTime(audioLength) });
      if (fit === FIT_LOOP) return base + translate("sound.summaryLoop", { duration: formatTime(audioLength), times: formatDecimal(audioLength / imageLength) });

      return base + translate("sound.summaryFreeze", { duration: formatTime(audioLength), at: formatTime(imageLength) });

    }

    function render() {

      options.forEach((item) => {

        const disabled = item.mode === MODE_OWN && !state.ownAvailable;

        item.input.checked = item.mode === state.mode;
        item.input.disabled = disabled;
        item.label.classList.toggle("disabled", disabled);

      });
      ownHint.textContent = state.visualKind && !state.ownAvailable ? translate(state.visualKind === "video" ? "sound.ownSilent" : "sound.ownNotVideo") : "";
      otherWrapper.style.display = state.mode === MODE_OTHER ? "" : "none";
      volumeRow.style.display = state.mode === MODE_NONE ? "none" : "";
      advanced.style.display = state.mode === MODE_NONE ? "none" : "";

      // The duration choice only matters for an animation with a separate audio clip.
      const animated = state.visualKind === "video" || state.visualKind === "gif";
      const comparable = state.mode === MODE_OTHER && animated && audioReady();

      durationParts.style.display = comparable ? "" : "none";

      if (!comparable) return;

      const audioLength = trimmer.len;
      const same = Math.abs(state.visualLength - audioLength) < SAME_DURATION;

      fitRow.style.display = same ? "none" : "";
      summary.textContent = same ? translate("sound.summarySame", { duration: formatTime(audioLength) }) : summaryText(state.visualLength, audioLength);

    }

    function changed() {

      render();
      onChange();

    }

    // Remembers the user's choice so the next media opens with it (when it applies).
    function setMode(mode) {

      if (mode === MODE_OWN && !state.ownAvailable) return;

      state.mode = mode;
      store.set(MODE_STORAGE_KEY, mode);

      if (mode !== MODE_OTHER) trimmer.stop();

      changed();

    }

    picker.onPick(async (file) => {

      picker.setInfo(translate("picker.reading", { name: file.name }));

      await context.run("audio", async () => {

        try {

          const audio = await StickerMaker.probeAudio(file);

          state.file = file;
          await trimmer.load(file, { duration: audio.duration, peaks: audio.peaks, peakMax: audio.peakMax });
          trimmerWrapper.style.display = "";
          picker.setLoaded(true);
          picker.setInfo(`${file.name} · ${formatTime(audio.duration)}${audio.peakMax < NO_SOUND_PEAK ? translate("audio.noSound") : ""}`);
          trimmer.drawWave();
          state.mode = MODE_OTHER;
          store.set(MODE_STORAGE_KEY, MODE_OTHER);
          log("info", "ui:audio-chosen", { type: file.type, bytes: file.size, duration: audio.duration, channels: audio.channels, peak: +audio.peakMax.toFixed(4) });

        } catch (error) {

          log("error", "ui:audio-error", error);
          picker.setInfo(translate("picker.couldNotRead", { message: error.message }), true);
          state.file = null;
          picker.setLoaded(false);
          trimmer.clear();
          trimmerWrapper.style.display = "none";

        }

      });

      changed();

    });
    trimmer.onChange(changed);
    render();

    return {
      body: [optionGroup, otherWrapper, volumeRow, advanced],
      picker,
      stop: () => trimmer.stop(),
      get mode() { return state.mode; },
      get withSound() { return state.mode !== MODE_NONE; },
      /** Volume processing and image delay (sync offset, ms) for the sticker audio. */
      get options() { return { normalize: normalizeCheckbox.checked, gainDecibels: +gainInput.value || 0, syncMs: +syncInput.value || 0 }; },
      // Ready when no audio is needed, or the other audio file is loaded.
      get ready() { return state.mode !== MODE_OTHER || audioReady(); },
      get fit() {

        if (state.mode === MODE_OWN) return FIT_LOOP;
        if (state.mode === MODE_NONE) return FIT_INDEPENDENT;

        return state.visualKind === "image" ? FIT_LOOP : fitSelect.value;

      },
      /** Audio clip for a visual ({ file, start, dur, speed }), or null without sound. The own audio follows the video speed. */
      audioFor(visual) {

        if (state.mode === MODE_OWN) return { file: visual.file, start: visual.start, dur: visual.dur, speed: visual.speed };
        if (state.mode === MODE_OTHER && audioReady()) return { file: state.file, start: trimmer.start, dur: trimmer.len };

        return null;

      },
      /** Updates what the visual allows and how long it lasts (the length also feeds the duration summary). */
      setVisual({ kind, ownAvailable, length }) {

        state.visualKind = kind;
        state.ownAvailable = ownAvailable;
        state.visualLength = length;

        if (state.mode === MODE_OWN && !ownAvailable) state.mode = MODE_NONE;

        render();

      },
      /**
       * Picks the choice for newly opened media: the last one the user made, when it applies to this media;
       * otherwise its own audio when it has one, or no audio.
       */
      chooseDefault() {

        const preferred = store.get(MODE_STORAGE_KEY, null);
        const fallback = state.ownAvailable ? MODE_OWN : MODE_NONE;
        const applies = MODES.includes(preferred) && (preferred !== MODE_OWN || state.ownAvailable);

        state.mode = applies ? preferred : fallback;
        render();

      },
    };

  }

  StickerMaker.ui.createSoundSection = createSoundSection;

})();
