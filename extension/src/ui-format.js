// "Format" section: size estimates grid (resolution x fps), audio volume and advanced options.
// getParams() returns { visual, audio, withSound, fit, crop } or null while sources are missing.
// getAudioOptions() returns the audio options ({ normalize, gainDecibels, syncMs }) chosen in the Audio section.
// getFeatures() says which parts apply to the current sticker: { grid, sound, still, limitBytes, blockedReason }.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const { createElement, translate, formatBytes } = StickerMaker.ui;

  const STATE_FITS = "fits";
  const STATE_LOWER = "lower";
  const STATE_OVER = "over";
  const STATE_UNAVAILABLE = "unavailable";
  const INDEPENDENT_FIT = "independent";

  const fileId = (file) => (file ? file.name + "|" + file.size + "|" + file.lastModified : "");
  const show = (element, visible) => { element.style.display = visible ? "" : "none"; };

  /** Creates the Format section controller. */
  function createFormat({ getParams, getFeatures, getAudioOptions, context }) {

    const state = { analysis: null, analysisKey: null, selected: null, calculating: false };
    const calculateButton = createElement("button", { class: "act", textContent: translate("format.calculate") });
    const cancelButton = createElement("button", { class: "sec paired", textContent: translate("create.cancel"), style: "display:none", onclick: () => context.abort() });
    const calculateInfo = createElement("span", { class: "muted", role: "status" }, translate("format.calcHint"));
    const blockedLabel = createElement("div", { class: "stale", style: "display:none" });
    const staleLabel = createElement("div", { class: "stale", style: "display:none" }, translate("format.stale"));
    const progressFill = createElement("div");
    const progressBar = createElement("div", { class: "bar", style: "display:none" }, progressFill);
    const gridHost = createElement("div");
    const selectedLabel = createElement("div", { class: "row", style: "font-weight:600" });
    const overLimitLegend = createElement("span");
    const legend = createElement("div", { class: "legend" },
      createElement("span", null, createElement("i", { style: "background:var(--ok-bg);border:1px solid var(--ok)" }), translate("format.legendFits")),
      createElement("span", null, createElement("i", { style: "background:var(--warn-bg);border:1px solid var(--warn)" }), translate("format.legendLower")),
      createElement("span", null, createElement("i", { style: "border:1px solid var(--line)" }), overLimitLegend),
      createElement("span", null, translate("format.legendRecommended")));
    const stillCheckbox = createElement("input", { type: "checkbox", onchange: () => api.onUpdate() });
    const stillRow = createElement("label", { class: "chk" }, stillCheckbox, createElement("span", null, translate("format.still"),
      createElement("div", { class: "muted" }, translate("format.stillHint"))));
    const advanced = createElement("details", null, createElement("summary", null, translate("format.advanced")), stillRow);
    const gridParts = createElement("div", null,
      createElement("div", { class: "row" }, calculateButton, cancelButton, calculateInfo), progressBar, staleLabel, gridHost, selectedLabel, legend);
    const noOptionsNote = createElement("div", { class: "muted" }, translate("format.noOptions"));

    // Analysis key: only what changes the sticker frames. The audio is uploaded separately (it doesn't add
    // to the sticker size), so only its duration matters, and only when the animation follows it.
    function analysisKey() {

      const params = getParams();

      if (!params) return null;

      const visual = params.visual;
      const followsAudio = !!params.audio && (visual.kind === "image" || params.fit !== INDEPENDENT_FIT);

      return JSON.stringify([
        visual.kind, fileId(visual.file), visual.start, visual.dur, visual.speed || 1, params.withSound,
        followsAudio ? params.fit : "", followsAudio ? +params.audio.dur.toFixed(3) : "", followsAudio ? params.audio.speed || 1 : "",
        StickerMaker.framing.rectKey(params.crop),
      ]);

    }

    // Result key: everything that changes the sticker or its audio (pack and author are applied at send time).
    function resultKey() {

      const params = getParams();

      if (!params) return null;

      const audio = params.audio;
      const audioKey = audio ? [fileId(audio.file), +audio.start.toFixed(3), +audio.dur.toFixed(3), audio.speed || 1] : null;

      return JSON.stringify([analysisKey(), audioKey, params.fit, state.selected, api.options()]);

    }

    const isFresh = () => !!state.analysis && state.analysisKey === analysisKey();

    function reset() {

      if (state.analysis) StickerMaker.release(state.analysis);

      state.analysis = null;
      state.selected = null;
      gridHost.textContent = "";
      selectedLabel.textContent = "";
      calculateInfo.textContent = translate("format.calcHint");

    }

    function cellTitle(cell, limit) {

      if (!cell || cell.status === STATE_UNAVAILABLE) return translate("format.cellUnavailable");
      if (cell.status === STATE_OVER) return translate("format.cellOver", { size: formatBytes(cell.estMin), limit });
      if (cell.status === STATE_LOWER) return translate("format.cellLower", { size: formatBytes(cell.est) });

      return translate("format.cellFits", { size: formatBytes(cell.est) });

    }

    function cellLabel(cell, isAuto) {

      if (!cell || cell.status === STATE_UNAVAILABLE) return "·";
      if (cell.status === STATE_OVER) return "✕";

      return (isAuto ? "★" : "") + Math.round(cell.est / 1000);

    }

    function renderGrid() {

      gridHost.textContent = "";

      const analysis = state.analysis;

      if (!analysis) return;

      const limits = StickerMaker.limits;
      const limit = formatBytes(analysis.maxBytes);
      const header = createElement("tr", null, createElement("th", { class: "side" }, "px \\ fps"), limits.FPS_LIST.map((fps) => createElement("th", null, String(fps))));
      const rows = limits.SIDES.map((side) => createElement("tr", null, createElement("th", { class: "side" }, String(side)), limits.FPS_LIST.map((fps) => {

        const cell = analysis.cells.find((candidate) => candidate.side === side && candidate.fps === fps);
        const isAuto = !!analysis.auto && analysis.auto.side === side && analysis.auto.fps === fps;
        const isSelected = !!state.selected && state.selected.side === side && state.selected.fps === fps;
        const selectable = !!cell && (cell.status === STATE_FITS || cell.status === STATE_LOWER);
        const title = cellTitle(cell, limit);

        return createElement("td", null, createElement("button", {
          class: (cell ? cell.status : STATE_UNAVAILABLE) + (isSelected ? " sel" : ""),
          textContent: cellLabel(cell, isAuto),
          title,
          "aria-label": `${side} px, ${fps} fps: ${title}`,
          disabled: !selectable,
          onclick: () => {

            state.selected = { side, fps };
            renderGrid();
            api.onUpdate();

          },
        }));

      })));

      gridHost.append(createElement("table", { class: "grid" }, header, rows));

      const selectedCell = state.selected && analysis.cells.find((candidate) => candidate.side === state.selected.side && candidate.fps === state.selected.fps);

      selectedLabel.textContent = selectedCell
        ? translate("format.selected", { side: selectedCell.side, fps: selectedCell.fps, size: formatBytes(selectedCell.est) }) + (selectedCell.status === STATE_LOWER ? translate("format.selectedLower") : "")
        : translate("format.noneFits", { limit });

    }

    calculateButton.addEventListener("click", async () => {

      const params = getParams();

      if (!params) return;

      reset();

      const key = analysisKey();

      state.calculating = true;
      api.onUpdate();

      try {

        const analysis = await context.run("analyze", (signal) => StickerMaker.analyze({
          ...params, signal,
          onProgress: (text, fraction) => {

            calculateInfo.textContent = text;
            api.setProgress(fraction);

          },
        }));

        state.analysis = analysis;
        state.analysisKey = key;
        state.selected = analysis.auto ? { side: analysis.auto.side, fps: analysis.auto.fps } : null;
        calculateInfo.textContent = translate("format.ready", { seconds: StickerMaker.ui.formatDecimal(analysis.ms / 1000) });
        renderGrid();

      } catch (error) {

        calculateInfo.textContent = error.name === "AbortError" ? translate("format.cancelled") : translate("format.error", { message: error.message });

      }

      state.calculating = false;
      api.setProgress(0);
      api.onUpdate();

    });

    const features = () => getFeatures() || {};

    const api = {
      body: [blockedLabel, gridParts, noOptionsNote, advanced],
      onUpdate: () => {},
      setProgress: (fraction) => {

        progressBar.style.display = fraction > 0 ? "" : "none";
        progressFill.style.width = Math.round(fraction * 100) + "%";

      },
      refresh() {

        const current = features();
        const stale = !!state.analysis && !isFresh();
        const blocked = !!current.blockedReason;

        show(gridParts, !!current.grid);
        show(noOptionsNote, !!current.limitBytes && !current.grid && !current.sound);
        show(advanced, !!current.still);
        show(blockedLabel, blocked);
        blockedLabel.textContent = current.blockedReason || "";
        overLimitLegend.textContent = translate("format.legendOver", { limit: formatBytes(current.limitBytes || 0) });
        show(staleLabel, stale);
        show(legend, !!state.analysis);
        gridHost.style.opacity = stale ? ".35" : "";
        gridHost.style.pointerEvents = stale ? "none" : "";
        calculateButton.disabled = context.isBusy() || !getParams() || blocked;
        cancelButton.style.display = state.calculating ? "" : "none";

      },
      // Ready to create? With the grid, options must be calculated and a cell selected.
      get ready() {

        const current = features();

        if (current.blockedReason || !getParams()) return false;

        return current.grid ? isFresh() && !!state.selected : true;

      },
      reset,
      fullKey: resultKey,
      options: () => {

        const current = features();

        return {
          still: !!current.still && stillCheckbox.checked,
          ...(current.sound ? getAudioOptions() : { normalize: false, gainDecibels: 0, syncMs: 0 }),
        };

      },
      // Returns the analysis and combination to create with. Without the grid, it analyzes on the spot.
      async prepare(signal, onProgress) {

        const params = getParams();

        if (features().grid) return { analysis: state.analysis, side: state.selected.side, fps: state.selected.fps, audio: params.audio, temporary: false };

        const analysis = await StickerMaker.analyze({ ...params, signal, onProgress });

        return { analysis, side: analysis.auto.side, fps: analysis.auto.fps, audio: params.audio, temporary: true };

      },
    };

    return api;

  }

  StickerMaker.ui.createFormat = createFormat;

})();
