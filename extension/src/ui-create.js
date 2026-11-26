// "Create & preview" and "Send" sections: creation, result preview (animation + sound with playback
// controls), sticker metadata and sending.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const { createElement, translate, formatTime, formatBytes, formatSpeed, store, download } = StickerMaker.ui;

  const METADATA_STORAGE_KEY = "sticker-maker-metadata";
  const DESTINATION_STORAGE_KEY = "sticker-maker-send-destination";
  const FORWARD_STORAGE_KEY = "sticker-maker-open-forward";
  const DESTINATION_SELF = "self";
  const DESTINATION_OPEN = "open";
  const PREVIEW_MAXIMUM_SIDE = 512;
  const SEEK_STEP = 0.01;
  const PLAY_ICON = "▶";
  const PAUSE_ICON = "⏸";
  const SENT_FEEDBACK_MS = 2500;
  const ACTIVATION_KEYS = ["Enter", " "];

  /**
   * Plays the created sticker like WhatsApp does when it is tapped: the animation once and the sound once,
   * starting together. Offers play/pause, a seek bar and the elapsed time.
   */
  function createStickerPreview({ context }) {

    const player = StickerMaker.createAnimationPlayer({ maximumSide: PREVIEW_MAXIMUM_SIDE });
    const sound = new Audio();
    const frame = createElement("div", { class: "sticker-frame", role: "button", tabIndex: 0, title: translate("create.previewHint"), "aria-label": translate("create.previewAlt") }, player.element);
    const playButton = createElement("button", { class: "sec icon preview-play" });
    const seekBar = createElement("input", { type: "range", min: 0, max: 0, step: SEEK_STEP, value: 0, class: "preview-seek", "aria-label": translate("create.seek") });
    const timeLabel = createElement("span", { class: "muted preview-time" });
    const controls = createElement("div", { class: "preview-controls" }, playButton, seekBar, timeLabel);
    const element = createElement("div", { class: "result-media" }, frame, controls);
    const state = { soundUrl: null, soundDuration: 0, frameRequest: 0 };

    const totalDuration = () => Math.max(player.duration, state.soundDuration);
    // The encoded audio can be a few milliseconds longer than its nominal duration: clamp to the total.
    const position = () => Math.min(totalDuration(), Math.max(player.currentTime, sound.currentTime || 0));
    const isPlaying = () => !player.paused || !sound.paused;

    function render() {

      const playing = isPlaying();

      playButton.textContent = playing ? PAUSE_ICON : PLAY_ICON;
      playButton.title = translate(playing ? "create.pause" : "create.play");
      playButton.setAttribute("aria-label", playButton.title);
      frame.classList.toggle("playing", playing);

      if (seekBar.getRootNode().activeElement !== seekBar) seekBar.value = position().toFixed(2);

      timeLabel.textContent = formatTime(position()) + " / " + formatTime(totalDuration());

    }

    function track() {

      cancelAnimationFrame(state.frameRequest);

      const step = () => {

        render();

        if (isPlaying()) state.frameRequest = requestAnimationFrame(step);

      };

      state.frameRequest = requestAnimationFrame(step);

    }

    function seek(seconds) {

      player.currentTime = Math.min(seconds, player.duration);
      sound.currentTime = Math.min(seconds, state.soundDuration);
      render();

    }

    function pause() {

      player.pause();
      sound.pause();
      context.playback.release(pause);
      render();

    }

    // Each part only plays if the position is still within it (they may have different durations).
    function play() {

      if (position() >= totalDuration()) seek(0);

      const from = position();

      context.playback.claim(pause);

      if (from < player.duration) player.play();
      if (from < state.soundDuration) sound.play().catch((error) => StickerMaker.log("warn", "ui:play-failed", error));

      track();

    }

    const toggle = () => {

      if (frame.classList.contains("static")) return;

      if (isPlaying()) pause();
      else play();

    };

    frame.addEventListener("click", toggle);
    frame.addEventListener("keydown", (event) => {

      if (!ACTIVATION_KEYS.includes(event.key)) return;

      event.preventDefault();
      toggle();

    });
    playButton.addEventListener("click", toggle);
    seekBar.addEventListener("input", () => {

      const resume = isPlaying();

      player.pause();
      sound.pause();
      seek(parseFloat(seekBar.value) || 0);

      if (resume) play();

    });
    ["pause", "ended"].forEach((type) => {

      player.addEventListener(type, render);
      sound.addEventListener(type, render);

    });

    function clear() {

      pause();
      player.clear();

      if (state.soundUrl) URL.revokeObjectURL(state.soundUrl);

      state.soundUrl = null;
      state.soundDuration = 0;
      sound.removeAttribute("src");

    }

    /** Loads a created sticker ({ webp, ogg, info }) and shows its first frame. */
    async function load(created) {

      clear();
      // A sticker without sound only plays its animation.
      if (created.ogg) {

        state.soundUrl = URL.createObjectURL(created.ogg);
        state.soundDuration = created.info.audioDuration;
        sound.src = state.soundUrl;

      }

      await player.load(created.webp);
      // A still sticker without sound has nothing to play.
      const playable = created.info.isAnimated || !!created.ogg;

      controls.style.display = playable ? "" : "none";
      frame.classList.toggle("static", !playable);
      seekBar.max = totalDuration().toFixed(2);
      render();

    }

    return { element, load, clear, pause };

  }

  /** Creates the controller for the Create & preview and Send sections. */
  function createCreator({ format, getBaseName, context }) {

    const createButton = createElement("button", { class: "act", textContent: translate("create.create") });
    const cancelButton = createElement("button", { class: "sec paired", textContent: translate("create.cancel"), style: "display:none", onclick: () => context.abort() });
    const progressFill = createElement("div");
    const progressBar = createElement("div", { class: "bar", style: "display:none" }, progressFill);
    const createStatus = createElement("div", { class: "status", role: "status", "aria-live": "polite" });
    const preview = createStickerPreview({ context });
    const imageDetails = createElement("dl", { class: "result-info" });
    const audioDetails = createElement("dl", { class: "result-info" });
    const audioBlock = createElement("div", { class: "info-block" }, createElement("h4", null, translate("create.infoAudio")), audioDetails);
    const staleNote = createElement("div", { class: "stale", style: "display:none;margin-top:8px" }, translate("create.stale"));
    const resultBox = createElement("div", { class: "result" },
      preview.element,
      createElement("div", { class: "result-side" },
        createElement("div", { class: "info-block" }, createElement("h4", null, translate("create.infoImage")), imageDetails),
        audioBlock));
    const result = createElement("div", { style: "display:none" }, staleNote, resultBox);

    const packInput = createElement("input", { type: "text", maxLength: 128, placeholder: translate("create.packPlaceholder") });
    const authorInput = createElement("input", { type: "text", maxLength: 128, placeholder: translate("create.authorPlaceholder") });
    const destinationSelect = createElement("select", { "aria-label": translate("create.destination") },
      createElement("option", { value: DESTINATION_SELF, textContent: translate("create.destSelf") }),
      createElement("option", { value: DESTINATION_OPEN, textContent: translate("create.destOpen") }));
    const forwardCheckbox = createElement("input", { type: "checkbox", checked: !!store.get(FORWARD_STORAGE_KEY, false) });
    const sendButton = createElement("button", { class: "act", textContent: translate("create.send") });
    const downloadButton = createElement("button", { class: "sec paired", textContent: translate("create.download") });
    const sendStatus = createElement("div", { class: "status", role: "status", "aria-live": "polite" });
    const state = { result: null, key: null };

    destinationSelect.value = store.get(DESTINATION_STORAGE_KEY, DESTINATION_SELF) === DESTINATION_OPEN ? DESTINATION_OPEN : DESTINATION_SELF;
    destinationSelect.addEventListener("change", () => store.set(DESTINATION_STORAGE_KEY, destinationSelect.value));
    forwardCheckbox.addEventListener("change", () => store.set(FORWARD_STORAGE_KEY, forwardCheckbox.checked));

    function loadMetadata() {

      const metadata = store.get(METADATA_STORAGE_KEY, {}) || {};

      packInput.value = metadata.pack || "";
      authorInput.value = metadata.author || "";

    }

    const saveMetadata = () => store.set(METADATA_STORAGE_KEY, { pack: packInput.value, author: authorInput.value });

    loadMetadata();
    packInput.addEventListener("change", saveMetadata);
    authorInput.addEventListener("change", saveMetadata);

    function showStatus(target, text, isError) {

      target.textContent = text || "";
      target.className = "status" + (isError ? " err" : "");

    }

    function setCreateStatus(text, fraction, isError) {

      showStatus(createStatus, text, isError);

      if (fraction == null) return;

      progressBar.style.display = fraction > 0 && fraction < 1 ? "" : "none";
      progressFill.style.width = Math.round(fraction * 100) + "%";

    }

    function clear() {

      preview.clear();
      Object.assign(state, { result: null, key: null });
      result.style.display = "none";
      setCreateStatus("", 0);
      showStatus(sendStatus, "");

    }

    // Fills a definition list from [labelKey, value] pairs, skipping empty values.
    function fillDetails(list, rows) {

      list.textContent = "";

      for (const [labelKey, value] of rows) {

        if (value == null) continue;

        list.append(createElement("dt", null, translate(labelKey)), createElement("dd", null, value));

      }

    }

    function describe(info) {

      fillDetails(imageDetails, [
        ["create.duration", info.duration > 0 ? formatTime(info.duration) : null],
        ["create.speed", info.speed && info.speed !== 1 ? formatSpeed(info.speed) : null],
        ["create.resolution", info.side + " px"],
        ["create.frameRate", info.fps ? info.fps + " fps" : null],
        ["create.size", formatBytes(info.webpBytes)],
        ["create.estimate", info.estimate ? formatBytes(info.estimate) : null],
        ["create.qualityLabel", String(Math.round(info.quality * 100))],
      ]);
      audioBlock.style.display = info.withSound ? "" : "none";

      if (!info.withSound) return;

      fillDetails(audioDetails, [
        ["create.duration", formatTime(info.audioDuration)],
        ["create.size", formatBytes(info.oggBytes)],
        ["create.bitrate", info.audioKbps + " kbps"],
      ]);

    }

    // Success is shown on the Send button itself for a moment instead of as a status line.
    function flashSent() {

      sendButton.textContent = "✓ " + translate("create.sent");
      sendButton.classList.add("done");
      setTimeout(() => {

        sendButton.textContent = translate("create.send");
        sendButton.classList.remove("done");

      }, SENT_FEEDBACK_MS);

    }

    async function showResult(created) {

      clear();
      state.result = created;
      await preview.load(created);
      describe(created.info);
      result.style.display = "";
      resultBox.scrollIntoView({ behavior: "smooth", block: "nearest" });

    }

    createButton.addEventListener("click", async () => {

      if (!format.ready) return;

      result.style.display = "none";

      try {

        const key = format.fullKey();
        const created = await context.run("create", async (signal) => {

          const prepared = await format.prepare(signal, (text, fraction) => setCreateStatus(text, fraction * 0.3));

          try {

            return await StickerMaker.create(prepared.analysis, {
              side: prepared.side, fps: prepared.fps, audio: prepared.audio, ...format.options(),
              packName: packInput.value, publisher: authorInput.value,
              onProgress: (text, fraction) => setCreateStatus(text, fraction), signal,
            });

          } finally {

            if (prepared.temporary) StickerMaker.release(prepared.analysis);

          }

        });

        await showResult(created);
        state.key = key;
        setCreateStatus(translate("create.ready"), 1);

      } catch (error) {

        setCreateStatus(error.name === "AbortError" ? translate("format.cancelled") : translate("format.error", { message: error.message }), 0, error.name !== "AbortError");

      }

      // run() unlocks the panel before the result is stored: refresh again here
      // (without this, the Send button stayed grey until switching tabs).
      api.onUpdate();

    });

    sendButton.addEventListener("click", async () => {

      if (!state.result) return;

      const destination = destinationSelect.value;
      const openForward = forwardCheckbox.checked;

      preview.pause();

      try {

        await context.run("send", async () => {

          // Applies the pack and author typed now (they may have changed after creating).
          const info = state.result.info;

          if (packInput.value.trim() !== (info.pack || "") || authorInput.value.trim() !== (info.author || "")) {

            state.result.webp = await StickerMaker.retagWebp(state.result.webp, { packName: packInput.value, publisher: authorInput.value, soundSha: info.soundSha256 });
            info.pack = packInput.value.trim();
            info.author = authorInput.value.trim();
            StickerMaker.log("info", "metadata:updated", { pack: info.pack, author: info.author, webpBytes: state.result.webp.size });

          }

          saveMetadata();
          await StickerMaker.wa.publish(state.result, { destination, openForward, onProgress: (text) => showStatus(sendStatus, text) });

        });

        showStatus(sendStatus, "");
        flashSent();
        api.onSent({ openForward });

      } catch (error) {

        showStatus(sendStatus, translate("create.sendError", { message: error.message }), true);

      }

    });

    downloadButton.addEventListener("click", () => {

      if (!state.result) return;

      const base = getBaseName();

      download(state.result.webp, base + ".webp");
      if (state.result.ogg) download(state.result.ogg, base + ".ogg");
      StickerMaker.log("info", "ui:files-downloaded", { base });

    });

    const api = {
      createBody: [createElement("div", { class: "row" }, createButton, cancelButton), progressBar, createStatus, result],
      sendBody: [
        createElement("div", { class: "muted" }, translate("create.metaHint")),
        createElement("div", { class: "meta" }, createElement("span", null, translate("create.pack")), packInput, createElement("span", null, translate("create.author")), authorInput),
        createElement("div", { class: "row" }, destinationSelect,
          createElement("label", { class: "row", style: "margin:0" }, forwardCheckbox, translate("create.openForward"))),
        createElement("div", { class: "row" }, sendButton, downloadButton),
        sendStatus,
      ],
      onSent: () => {},
      onUpdate: () => {},
      isActive: () => true,
      clear, loadMetadata,
      stopPreview: () => preview.pause(),
      get hasResult() { return !!state.result; },
      refresh() {

        const stale = !!state.result && state.key !== format.fullKey();
        const done = !!state.result && !stale;

        createButton.textContent = done ? translate("create.created") : state.result ? translate("create.recreate") : translate("create.create");
        createButton.disabled = context.isBusy() || !format.ready || done;
        staleNote.style.display = stale ? "" : "none";
        resultBox.style.opacity = stale ? ".45" : "";
        sendButton.disabled = context.isBusy() || !state.result;
        downloadButton.disabled = !state.result;
        cancelButton.style.display = context.isBusy() && context.currentOperation() === "create" && api.isActive() ? "" : "none";

      },
    };

    return api;

  }

  StickerMaker.ui.createCreator = createCreator;

})();
