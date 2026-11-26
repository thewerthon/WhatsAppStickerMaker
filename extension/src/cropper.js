// Crop tool: a movable, resizable box over the media preview, with aspect presets.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const { createElement } = StickerMaker.dom;
  const framing = StickerMaker.framing;

  const ASPECT_STORAGE_KEY = "sticker-maker-crop-aspect";
  const DEFAULT_ASPECT = "original";
  const CORNERS = ["nw", "ne", "sw", "se"];
  const PRESET_LABEL_KEYS = { original: "crop.original", free: "crop.free" };

  // Corner handles are L-shaped brackets: two borders of a transparent square that is also the hit area.
  const STYLES = `
  .stage { position: relative; margin: 0 auto; width: min(100%, calc(260px * var(--aspect, 1.7778))); aspect-ratio: var(--aspect, 1.7778);
           background: #000; border-radius: 8px; overflow: hidden; }
  .stage.checker { background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 50% / 18px 18px; }
  .stage > video, .stage > canvas, .stage > img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .crop-layer { position: absolute; inset: 0; touch-action: none; }
  .crop-layer.disabled { pointer-events: none; }
  .crop-box { position: absolute; box-shadow: 0 0 0 9999px rgba(0,0,0,.55); outline: 1px solid rgba(255,255,255,.85); outline-offset: -1px; cursor: move; }
  .crop-handle { position: absolute; width: 22px; height: 22px; border: 0 solid #fff; filter: drop-shadow(0 0 1px rgba(0,0,0,.9)); }
  .crop-handle.nw { left: 0; top: 0; border-top-width: 4px; border-left-width: 4px; cursor: nwse-resize; }
  .crop-handle.ne { right: 0; top: 0; border-top-width: 4px; border-right-width: 4px; cursor: nesw-resize; }
  .crop-handle.sw { left: 0; bottom: 0; border-bottom-width: 4px; border-left-width: 4px; cursor: nesw-resize; }
  .crop-handle.se { right: 0; bottom: 0; border-bottom-width: 4px; border-right-width: 4px; cursor: nwse-resize; }
  .crop-tools { margin: 12px 0; }
  .crop-presets { flex-wrap: wrap; }
  `;

  const readAspect = () => {

    try {

      const stored = JSON.parse(localStorage.getItem(ASPECT_STORAGE_KEY));

      return stored in framing.ASPECT_RATIOS ? stored : DEFAULT_ASPECT;

    } catch (error) {

      return DEFAULT_ASPECT;

    }

  };

  const writeAspect = (aspect) => {

    try {

      localStorage.setItem(ASPECT_STORAGE_KEY, JSON.stringify(aspect));

    } catch (error) {

      // Storage unavailable: the preset just won't be remembered.

    }

  };

  /** Sets the stage aspect ratio so the media fills it exactly (crop coordinates then map 1:1). */
  function setStageAspect(stage, width, height) {

    if (width && height) stage.style.setProperty("--aspect", String(width / height));

  }

  /** Creates the crop tool. onChange fires when the committed crop changes (not while dragging). */
  function createCropper({ translate, onChange }) {

    const state = { aspect: readAspect(), rect: { ...framing.FULL_RECT }, committed: { ...framing.FULL_RECT }, width: 0, height: 0 };
    const box = createElement("div", { class: "crop-box", title: translate("crop.box") });
    const handles = CORNERS.map((corner) => createElement("div", { class: "crop-handle " + corner, title: translate("crop.corner"), "data-corner": corner }));
    const layer = createElement("div", { class: "crop-layer" }, box);
    const presetButtons = Object.keys(framing.ASPECT_RATIOS).map((aspect) => createElement("button", {
      textContent: PRESET_LABEL_KEYS[aspect] ? translate(PRESET_LABEL_KEYS[aspect]) : aspect,
      onclick: () => selectAspect(aspect),
      "data-aspect": aspect,
    }));
    const toolbar = createElement("div", { class: "crop-tools" },
      createElement("div", { class: "row", style: "margin:0" },
        createElement("span", null, translate("crop.label")),
        createElement("span", { class: "seg crop-presets" }, presetButtons)),
      createElement("div", { class: "muted", style: "margin-top:6px" }, translate("crop.hint")));

    box.append(...handles);

    const ratio = () => framing.normalizedRatio(state.aspect, state.width, state.height);

    function layoutBox() {

      const percent = (value) => value * 100 + "%";

      box.style.left = percent(state.rect.x);
      box.style.top = percent(state.rect.y);
      box.style.width = percent(state.rect.width);
      box.style.height = percent(state.rect.height);
      presetButtons.forEach((button) => button.classList.toggle("on", button.dataset.aspect === state.aspect));

    }

    function commit() {

      const changed = framing.rectKey(state.committed) !== framing.rectKey(state.rect);

      state.committed = { ...state.rect };
      layoutBox();

      if (changed) onChange();

    }

    function selectAspect(aspect) {

      state.aspect = aspect;
      writeAspect(aspect);
      state.rect = framing.centeredRect(ratio());
      commit();

    }

    function pointFrom(event) {

      const bounds = layer.getBoundingClientRect();

      return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };

    }

    let drag = null;

    layer.addEventListener("pointerdown", (event) => {

      const corner = event.target.dataset && event.target.dataset.corner;

      if (!corner && event.target !== box) return;

      event.preventDefault();
      layer.setPointerCapture(event.pointerId);
      drag = { corner, origin: pointFrom(event), rect: { ...state.rect } };

    });

    layer.addEventListener("pointermove", (event) => {

      if (!drag) return;

      const point = pointFrom(event);

      state.rect = drag.corner
        ? framing.resizeRect(drag.rect, drag.corner, point.x, point.y, ratio())
        : framing.moveRect(drag.rect, point.x - drag.origin.x, point.y - drag.origin.y);
      layoutBox();

    });

    const endDrag = () => {

      if (!drag) return;

      drag = null;
      commit();

    };

    layer.addEventListener("pointerup", endDrag);
    layer.addEventListener("pointercancel", endDrag);

    function detach() {

      layer.remove();

    }

    /** Shows the crop box over a stage holding media of the given size, starting from the chosen preset. */
    function attach({ stage, width, height }) {

      detach();
      Object.assign(state, { width, height });
      state.rect = framing.centeredRect(ratio());
      state.committed = { ...state.rect };
      setStageAspect(stage, width, height);
      stage.append(layer);
      layoutBox();

    }

    return {
      toolbar, attach, detach,
      setDisabled: (disabled) => layer.classList.toggle("disabled", disabled),
      get rect() { return { ...state.committed }; },
      get key() { return framing.rectKey(state.committed); },
    };

  }

  StickerMaker.cropper = { createCropper, setStageAspect, STYLES };

})();
