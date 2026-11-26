// The sticker form, a single flow for every kind of sticker:
// 1 Media (video, GIF or image) → 2 Clip/Crop → 3 Sound → 4 Format → 5 Sticker → 6 Send.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const ui = StickerMaker.ui;
  const { createElement, translate, formatTime, baseName, createSection, createPicker } = ui;
  const log = (level, event, data) => StickerMaker.log(level, event, data);

  const MEDIA_ACCEPT = "video/*,image/*,.mov,.mp4,.webm,.mkv,.gif,.apng";
  const VIDEO_EXTENSIONS = /\.(mp4|mov|webm|mkv|m4v)$/i;
  const NO_SOUND_PEAK = 0.001;
  const DURATION_TOLERANCE = 0.05;

  const show = (element, visible) => { element.style.display = visible ? "" : "none"; };

  // Tells a video apart from an animated image (GIF, WebP, APNG) and a still image.
  async function detectKind(file) {

    const type = file.type || "";

    if (type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name || "")) return { kind: "video" };

    if (!StickerMaker.isAnimationFile(file)) return { kind: "image" };

    try {

      const animation = await StickerMaker.probeAnimation(file);

      return animation.animated ? { kind: "gif", animation } : { kind: "image" };

    } catch (error) {

      log("warn", "ui:animation-unreadable", error);

      return { kind: "image" };

    }

  }

  // The media's own sound, for the waveform and the "own sound" option (null when it has none).
  async function probeOwnSound(file) {

    try {

      const sound = await StickerMaker.probeAudio(file);

      return sound.peakMax < NO_SOUND_PEAK ? null : sound;

    } catch (error) {

      log("warn", "ui:video-without-audio", error);

      return null;

    }

  }

  /** Creates the sticker form. context is the shared panel state (busy flag, runner, playback). */
  function createStickerForm(context) {

    const mediaPicker = createPicker({ label: translate("media.choose"), accept: MEDIA_ACCEPT, hint: translate("media.hint") });
    const videoTrimmer = ui.createTrimmer({ kind: "video", hint: translate("media.videoTrimHint"), context, waveform: true });
    const gifTrimmer = ui.createTrimmer({ kind: "animation", hint: translate("media.gifTrimHint"), context });
    const image = createElement("img", { alt: translate("media.imageAlt") });
    const imageStage = createElement("div", { class: "stage checker" }, image);
    const cropper = StickerMaker.cropper.createCropper({ translate, onChange: () => changed() });
    const views = {
      crop: createElement("div", { style: "display:none" }, cropper.toolbar),
      video: createElement("div", { style: "display:none" }, videoTrimmer.element),
      gif: createElement("div", { style: "display:none" }, gifTrimmer.element),
      image: createElement("div", { style: "display:none" }, imageStage),
    };
    const state = { file: null, kind: null, ownSound: false, imageUrl: null };
    const sound = ui.createSoundSection({ context, onChange: () => changed() });
    const trimmerFor = (kind) => (kind === "video" ? videoTrimmer : kind === "gif" ? gifTrimmer : null);
    const activeTrimmer = () => trimmerFor(state.kind);
    const animated = () => state.kind === "video" || state.kind === "gif";
    // How long the image lasts in the sticker (the clip at its playback speed).
    const visualLength = () => (animated() ? activeTrimmer().outputLength : 0);

    function visualParams() {

      if (state.kind === "image") return { kind: "image", file: state.file };

      const trimmer = activeTrimmer();

      return { kind: state.kind, file: state.file, start: trimmer.start, dur: trimmer.len, speed: trimmer.speed };

    }

    function mediaReady() {

      if (!state.file) return false;

      return state.kind === "image" || activeTrimmer().loaded;

    }

    const format = ui.createFormat({
      context,
      getAudioOptions: () => sound.options,
      getParams: () => {

        if (!mediaReady() || !sound.ready) return null;

        const visual = visualParams();
        const audio = sound.audioFor(visual);

        return { visual, audio, withSound: !!audio, fit: sound.fit, crop: cropper.rect };

      },
      getFeatures: () => {

        if (!state.file) return {};

        const withSound = sound.withSound;
        const maximumSilent = StickerMaker.limits.MAX_SILENT_DURATION;
        const tooLong = !withSound && animated() && visualLength() > maximumSilent + DURATION_TOLERANCE;

        return {
          grid: animated(),
          sound: withSound,
          still: state.kind === "image" && withSound,
          limitBytes: StickerMaker.limits.stickerByteLimit(state.kind, withSound),
          blockedReason: tooLong ? translate("format.silentTooLong", { seconds: maximumSilent }) : null,
        };

      },
    });
    const creator = ui.createCreator({ format, getBaseName: () => baseName(state.file), context });

    const mediaSection = createSection(1, translate("section.media"), mediaPicker.element,
      createElement("div", { class: "muted drop-hint" }, translate("panel.dropHint")));
    const clipSection = createSection(2, translate("section.clip"), views.crop, views.video, views.gif, views.image);
    const soundSection = createSection(3, translate("section.sound"), ...sound.body);
    const formatSection = createSection(4, translate("section.format"), ...format.body);
    const stickerSection = createSection(5, translate("section.create"), ...creator.createBody);
    const sendSection = createSection(6, translate("section.send"), ...creator.sendBody);
    const element = createElement("div", null,
      mediaSection, clipSection, soundSection, formatSection, stickerSection, sendSection);
    const dropZones = new Map([[mediaSection, mediaPicker], [clipSection, mediaPicker], [soundSection, sound.picker]]);

    function changed() {

      sound.setVisual({ kind: state.kind, ownAvailable: state.ownSound, length: visualLength() });
      form.refresh();

    }

    function showKind(kind) {

      show(views.crop, !!kind);
      show(views.video, kind === "video");
      show(views.gif, kind === "gif");
      show(views.image, kind === "image");
      clipSection.querySelector("h3").lastChild.textContent = translate(kind === "image" ? "section.crop" : "section.clip");

    }

    function clearMedia() {

      videoTrimmer.clear();
      gifTrimmer.clear();
      cropper.detach();

      if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);

      image.removeAttribute("src");
      Object.assign(state, { file: null, kind: null, ownSound: false, imageUrl: null });

    }

    async function loadVideo(file) {

      const meta = await StickerMaker.probeVideo(file);
      const ownSound = await probeOwnSound(file);

      await videoTrimmer.load(file, { ...meta, peaks: ownSound && ownSound.peaks, peakMax: ownSound ? ownSound.peakMax : 1 });
      videoTrimmer.drawWave();
      Object.assign(state, { ownSound: !!ownSound });
      mediaPicker.setInfo(translate("media.videoInfo", { name: file.name, duration: formatTime(meta.duration), width: meta.width, height: meta.height }) + (ownSound ? "" : translate("audio.noSound")));
      log("info", "ui:video-chosen", { type: file.type, bytes: file.size, withAudio: !!ownSound, ...meta });

      return { stage: videoTrimmer.stage, width: meta.width, height: meta.height };

    }

    async function loadAnimation(file, animation) {

      await gifTrimmer.load(file, { duration: animation.duration, width: animation.width, height: animation.height });
      mediaPicker.setInfo(translate("media.gifInfo", { name: file.name, duration: formatTime(animation.duration), frames: animation.frames, width: animation.width, height: animation.height }));
      log("info", "ui:gif-chosen", { type: file.type, bytes: file.size, frames: animation.frames, duration: animation.duration, width: animation.width, height: animation.height });

      return { stage: gifTrimmer.stage, width: animation.width, height: animation.height };

    }

    async function loadImage(file) {

      const meta = await StickerMaker.probeImage(file);

      state.imageUrl = URL.createObjectURL(file);
      image.src = state.imageUrl;
      mediaPicker.setInfo(translate("media.imageInfo", { name: file.name, width: meta.width, height: meta.height }));
      log("info", "ui:image-chosen", { type: file.type, bytes: file.size, ...meta });

      return { stage: imageStage, width: meta.width, height: meta.height };

    }

    mediaPicker.onPick(async (file) => {

      form.stop();
      format.reset();
      creator.clear();
      mediaPicker.setInfo(translate("picker.reading", { name: file.name }));

      await context.run("media", async () => {

        try {

          clearMedia();

          const { kind, animation } = await detectKind(file);
          const loaded = kind === "video" ? await loadVideo(file) : kind === "gif" ? await loadAnimation(file, animation) : await loadImage(file);

          Object.assign(state, { file, kind });
          cropper.attach(loaded);
          mediaPicker.setLoaded(true);
          showKind(kind);
          sound.setVisual({ kind, ownAvailable: state.ownSound, length: visualLength() });
          sound.chooseDefault();

        } catch (error) {

          log("error", "ui:media-error", error);
          mediaPicker.setInfo(translate("picker.couldNotRead", { message: error.message }), true);
          clearMedia();
          mediaPicker.setLoaded(false);
          showKind(null);

        }

      });

      changed();

    });
    videoTrimmer.onChange(() => changed());
    gifTrimmer.onChange(() => changed());

    const form = {
      element, creator, dropZones,
      refresh() {

        const busy = context.busy;
        const creating = busy && context.operation === "create";

        mediaSection.classList.toggle("off", busy);
        clipSection.classList.toggle("off", busy || !mediaReady());
        soundSection.classList.toggle("off", busy || !mediaReady());
        formatSection.classList.toggle("off", !mediaReady() || !sound.ready);
        stickerSection.classList.toggle("off", !format.ready && !creator.hasResult && !creating);
        sendSection.classList.toggle("off", !creator.hasResult);
        cropper.setDisabled(busy);
        format.refresh();
        creator.refresh();

      },
      stop() {

        videoTrimmer.stop();
        gifTrimmer.stop();
        sound.stop();
        creator.stopPreview();

      },
      /** Sends a dropped or pasted file to the right picker. Returns false when nothing accepts it. */
      route(file, zone) {

        const zonePicker = zone ? dropZones.get(zone) : null;
        const picker = [zonePicker, mediaPicker, sound.picker].find((candidate) => candidate && candidate.accepts(file));

        if (!picker) return false;

        picker.pick(file);

        return true;

      },
    };

    format.onUpdate = () => form.refresh();
    creator.onUpdate = () => form.refresh();
    showKind(null);

    return form;

  }

  StickerMaker.ui.createStickerForm = createStickerForm;

})();
