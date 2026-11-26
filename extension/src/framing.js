// Crop geometry: which part of the source image goes into the square sticker, and where.
// Rectangles are normalized (0..1) relative to the source width and height.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const FULL_RECT = Object.freeze({ x: 0, y: 0, width: 1, height: 1 });
  const MIN_SIZE = 0.05;

  // Pixel aspect ratios (width / height); null means "not locked".
  const ASPECT_RATIOS = Object.freeze({
    "original": "source",
    "1:1": 1,
    "4:3": 4 / 3,
    "3:4": 3 / 4,
    "16:9": 16 / 9,
    "9:16": 9 / 16,
    "free": null,
  });

  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

  /** Returns the width of any drawable source (video, image, bitmap, frame or canvas). */
  function mediaWidth(source) {

    return source.videoWidth || source.displayWidth || source.naturalWidth || source.width || 0;

  }

  /** Returns the height of any drawable source (video, image, bitmap, frame or canvas). */
  function mediaHeight(source) {

    return source.videoHeight || source.displayHeight || source.naturalHeight || source.height || 0;

  }

  /** Converts a named aspect into a normalized width/height ratio, or null when unlocked. */
  function normalizedRatio(aspectName, sourceWidth, sourceHeight) {

    const pixelRatio = ASPECT_RATIOS[aspectName];

    if (pixelRatio === undefined || pixelRatio === null) return null;
    if (pixelRatio === "source") return 1;

    return (pixelRatio * sourceHeight) / sourceWidth;

  }

  /** Returns the largest centered rectangle with the given normalized ratio. */
  function centeredRect(ratio) {

    if (!ratio) return { ...FULL_RECT };

    const width = ratio >= 1 ? 1 : ratio;
    const height = ratio >= 1 ? 1 / ratio : 1;

    return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };

  }

  /** Moves a rectangle by a normalized delta, keeping it inside the source. */
  function moveRect(rect, deltaX, deltaY) {

    return {
      ...rect,
      x: clamp(rect.x + deltaX, 0, 1 - rect.width),
      y: clamp(rect.y + deltaY, 0, 1 - rect.height),
    };

  }

  /**
   * Resizes a rectangle by dragging one corner to a normalized point; the opposite corner stays put.
   * Corner names are "nw", "ne", "sw" and "se". A ratio keeps the normalized width/height proportion.
   */
  function resizeRect(rect, corner, pointX, pointY, ratio) {

    const east = corner.includes("e");
    const south = corner.includes("s");
    const anchorX = east ? rect.x : rect.x + rect.width;
    const anchorY = south ? rect.y : rect.y + rect.height;
    const maximumWidth = east ? 1 - anchorX : anchorX;
    const maximumHeight = south ? 1 - anchorY : anchorY;
    let width = clamp(east ? pointX - anchorX : anchorX - pointX, MIN_SIZE, maximumWidth);
    let height = clamp(south ? pointY - anchorY : anchorY - pointY, MIN_SIZE, maximumHeight);

    if (ratio) {

      width = Math.max(width, height * ratio);
      width = Math.min(width, maximumWidth, maximumHeight * ratio);
      width = Math.max(width, MIN_SIZE * Math.max(1, ratio));
      height = width / ratio;

    }

    return {
      x: east ? anchorX : anchorX - width,
      y: south ? anchorY : anchorY - height,
      width,
      height,
    };

  }

  /** Converts a normalized rectangle into source pixels. */
  function toSourcePixels(rect, sourceWidth, sourceHeight) {

    return {
      x: rect.x * sourceWidth,
      y: rect.y * sourceHeight,
      width: rect.width * sourceWidth,
      height: rect.height * sourceHeight,
    };

  }

  /** Returns where a width x height region lands when fitted and centered in a square of the given side. */
  function fitInSquare(width, height, side) {

    const scale = Math.min(side / width, side / height);
    const fittedWidth = width * scale;
    const fittedHeight = height * scale;

    return { x: (side - fittedWidth) / 2, y: (side - fittedHeight) / 2, width: fittedWidth, height: fittedHeight };

  }

  /** Clears a square canvas and draws the cropped source fitted and centered in it (transparent bands). */
  function drawCropped(context, source, rect, side) {

    const sourceWidth = mediaWidth(source);
    const sourceHeight = mediaHeight(source);

    context.clearRect(0, 0, side, side);

    if (!sourceWidth || !sourceHeight) return;

    const region = toSourcePixels(rect || FULL_RECT, sourceWidth, sourceHeight);
    const target = fitInSquare(region.width, region.height, side);

    context.drawImage(source, region.x, region.y, region.width, region.height, target.x, target.y, target.width, target.height);

  }

  /** Returns a stable text key for a rectangle, rounded to avoid floating-point noise. */
  function rectKey(rect) {

    const value = rect || FULL_RECT;

    return [value.x, value.y, value.width, value.height].map((number) => number.toFixed(4)).join(",");

  }

  StickerMaker.framing = {
    FULL_RECT, ASPECT_RATIOS, MIN_SIZE,
    mediaWidth, mediaHeight, normalizedRatio, centeredRect, moveRect, resizeRect,
    toSourcePixels, fitInSquare, drawCropped, rectKey,
  };

})();
