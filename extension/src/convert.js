// In-browser conversion: video, GIF or image (+ audio) -> WebP sticker (+ Ogg/Opus audio), in WhatsApp's format.
// Independent of WhatsApp; uses <video>, ImageDecoder (GIF), canvas (WebP), WebAudio and WebCodecs.
(() => {
  const StickerMaker = (window.StickerMaker = window.StickerMaker || {});
  const log = (lvl, ev, data) => (StickerMaker.log ? StickerMaker.log(lvl, ev, data) : console.log(ev, data));
  const t = (key, params) => (StickerMaker.t ? StickerMaker.t(key, params) : key);

  const SIDE = 512;                    // maximum side (WhatsApp uses 512; larger doesn't look better and weighs 4 times more)
  const MAX_STICKER_BYTES = 1_000_000; // WhatsApp's server rejects heavier stickers (HTTP 413)
  // Stickers without sound follow WhatsApp's official sticker guide so every client shows and animates them.
  const MAX_SILENT_ANIMATED_BYTES = 500_000;
  const MAX_SILENT_STILL_BYTES = 100_000;
  const MAX_SILENT_DURATION = 10;      // seconds
  const DURATION_TOLERANCE = 0.05;     // seconds
  const SAFE_RATIO = 0.9;              // margin for estimates (green = estimate within 90% of the limit)
  const SOUND_EMOJIS = ["🔊"];
  const MAX_AUDIO_BYTES = 1_000_000;   // WhatsApp Web's limit for the sticker audio
  const SAMPLE_RATE = 48000;
  const CAPTURE_MEM_BYTES = 320e6;     // memory budget for captured frames (10 s at 30 fps fit at 512 px)
  const SIDES = [512, 448, 384, 320, 256, 224, 192, 160, 128, 96, 64];
  const FPS_LIST = [30, 25, 20, 15, 12, 10, 8, 6, 5];
  const Q_MIN = 0.15;
  const Q_MIDDLE = 0.35;      // extra estimation quality used to interpolate between the side quality and the minimum
  const PROGRESS_EVERY = 8;   // progress updates while estimating (one per this many encoded samples)
  // WebP quality per side: fewer pixels call for less compression.
  const Q_BY_SIDE = { 512: 0.75, 448: 0.7, 384: 0.65, 320: 0.6, 256: 0.55, 224: 0.55, 192: 0.5, 160: 0.5, 128: 0.45, 96: 0.45, 64: 0.4 };

  // Preference for the automatic choice: smoothness matters more than resolution (a sticker is small
  // on screen), without going below ~160 px unless nothing else fits.
  // More than 20 fps barely adds (it only breaks ties); going below 192 px is penalized.
  const FPS_SCORE = { 30: 101, 25: 100.5, 20: 100, 15: 80, 12: 55, 10: 40, 8: 25, 6: 12, 5: 5 };
  function score(side, fps) {
    return (FPS_SCORE[fps] || 0) + (40 * side) / 512 - (side < 192 ? (192 - side) / 3 : 0);
  }

  // Capture fps by duration: what can fit in 1 MB.
  function captureFpsFor(dur) {
    return dur <= 10 ? 30 : dur <= 20 ? 25 : dur <= 40 ? 20 : dur <= 80 ? 15 : 12;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const te = new TextEncoder();

  function checkAbort(signal) {
    if (signal && signal.aborted) throw new DOMException(t("error.cancelled"), "AbortError");
  }

  // ---------------------------------------------------------------- video
  function loadVideo(file) {
    return new Promise((resolve, reject) => {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      const url = URL.createObjectURL(file);
      const timer = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error(t("error.videoTimeout"))); }, 30000);
      v.onloadeddata = async () => {
        clearTimeout(timer);
        // Some trimmed videos keep timestamps that don't start at 0 (e.g. they start at 130 s).
        // Chrome positions itself on the first frame: that is the offset.
        v._sourceOffset = Number.isFinite(v.currentTime) ? v.currentTime : 0;
        if (v.readyState < 4) {
          await new Promise((r) => { const t = setTimeout(r, 5000); v.addEventListener("canplaythrough", () => { clearTimeout(t); r(); }, { once: true }); });
        }
        // Chrome only corrects the duration when it reaches the end of the file: seek to the end
        // while the duration keeps growing, then go back to the start.
        const seekWait = (t) => new Promise((r) => {
          const to = setTimeout(r, 3000);
          v.addEventListener("seeked", () => { clearTimeout(to); r(); }, { once: true });
          v.currentTime = t;
        });
        const initialDuration = v.duration;
        for (let i = 0; i < 8 && Number.isFinite(v.duration); i++) {
          const d = v.duration;
          await seekWait(Math.max(0, d - 0.01));
          await sleep(40);
          if (!(v.duration > d + 0.01)) break;
        }
        await seekWait(v._sourceOffset);
        if (v.duration !== initialDuration) log("info", "video:duration-corrected", { initial: initialDuration, final: v.duration, offset: v._sourceOffset });
        resolve(v);
      };
      v.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        const e = v.error;
        reject(new Error(t("error.videoUnreadable") + (e ? t("error.videoCode", { code: e.code, message: e.message || t("error.unsupportedFormat") }) : "")));
      };
      v.src = url;
      v._objectUrl = url;
    });
  }

  function seek(v, time) {
    return new Promise((resolve, reject) => {
      if (Math.abs(v.currentTime - time) < 0.0005 && v.readyState >= 2) return resolve();
      const timer = setTimeout(() => { v.removeEventListener("seeked", done); reject(new Error(t("error.seekTimeout", { time: time.toFixed(2) }))); }, 8000);
      function done() { clearTimeout(timer); resolve(); }
      v.addEventListener("seeked", done, { once: true });
      v.currentTime = time;
    });
  }

  async function probeVideo(file) {
    const v = await loadVideo(file);
    try {
      const offset = v._sourceOffset || 0;
      return { duration: v.duration - offset, offset, width: v.videoWidth, height: v.videoHeight };
    } finally {
      URL.revokeObjectURL(v._objectUrl);
    }
  }

  // crop: normalized source rectangle (StickerMaker.framing); null uses the whole frame.
  function makeSnapper(side, crop) {
    const canvas = new OffscreenCanvas(side, side);
    const ctx = canvas.getContext("2d");
    const fpCanvas = new OffscreenCanvas(32, 32);
    const fpCtx = fpCanvas.getContext("2d", { willReadFrequently: true });
    return (v) => {
      StickerMaker.framing.drawCropped(ctx, v, crop, side);
      fpCtx.clearRect(0, 0, 32, 32);
      fpCtx.drawImage(canvas, 0, 0, 32, 32);
      const fp = fpCtx.getImageData(0, 0, 32, 32).data;
      return { bmpPromise: createImageBitmap(canvas), fp, used: false };
    };
  }

  // Captures by playing the video and taking each presented frame (requestVideoFrameCallback).
  // Much faster than seeking frame by frame on long videos.
  // speed: source seconds per sticker second (2 = the sticker plays the clip twice as fast).
  function captureByPlayback(v, t0, dur, fps, side, crop, onProgress, signal, speed = 1) {
    return new Promise((resolve, reject) => {
      if (typeof v.requestVideoFrameCallback !== "function") return reject(new Error("sin requestVideoFrameCallback"));
      const n = Math.max(1, Math.round(dur * fps));
      const T = Array.from({ length: n }, (_, k) => t0 + ((k + 0.5) * speed) / fps);
      const tEnd = t0 + dur * speed;
      const slots = new Array(n);
      const snap = makeSnapper(side, crop);
      let next = 0, last = null, pendingFirst = 0, done = false, presented = 0;
      // The element is attached to the document (nearly invisible) so Chrome composites its frames.
      v.style.cssText = "position:fixed;right:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1";
      document.body.appendChild(v);
      let watchdog = setTimeout(() => finish(new Error("Playback produced no frames")), 4000);
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        v.pause();
        v.remove();
        if (err) {
          for (const s of new Set(slots.filter(Boolean).concat(last ? [last] : []))) s.bmpPromise.then((b) => b.close());
          return reject(err);
        }
        while (next < n && last) slots[next++] = last;
        if (last) last.used = true;
        resolve({ slots, presented });
      };
      const cb = (now, meta) => {
        if (done) return;
        if (signal && signal.aborted) return finish(new DOMException(t("error.cancelled"), "AbortError"));
        clearTimeout(watchdog);
        watchdog = setTimeout(() => finish(new Error("Playback stalled")), 4000);
        presented++;
        const mt = meta.mediaTime;
        // Sample points before this frame belong to the previous frame.
        while (next < n && T[next] < mt - 1e-4) {
          if (last) { slots[next++] = last; last.used = true; } else { pendingFirst++; next++; }
        }
        if (last && !last.used) last.bmpPromise.then((b) => b.close());
        last = snap(v);
        if (pendingFirst) { for (let i = 0; i < pendingFirst; i++) slots[i] = last; last.used = true; pendingFirst = 0; }
        if (onProgress && presented % 10 === 0) onProgress(t("convert.readingFrames", { current: next, total: n }), next / n);
        if (next >= n || mt >= tEnd || v.ended) return finish();
        v.requestVideoFrameCallback(cb);
      };
      v.addEventListener("ended", () => finish(), { once: true });
      seek(v, t0).then(() => {
        v.requestVideoFrameCallback(cb);
        v.playbackRate = speed;
        return v.play();
      }).catch((e) => finish(e));
    });
  }

  // Captures by seeking frame by frame (fallback: slower, but doesn't depend on playback).
  async function captureBySeeking(v, t0, dur, fps, side, crop, onProgress, signal, speed = 1) {
    const n = Math.max(1, Math.round(dur * fps));
    const snap = makeSnapper(side, crop);
    const maxT = Math.max(0, v.duration - 0.001);
    const slots = [];
    for (let i = 0; i < n; i++) {
      checkAbort(signal);
      // Each frame is taken in the middle of its interval: seeking exactly onto the boundary between
      // two frames sometimes returns the previous one, and frames get lost.
      await seek(v, Math.min(t0 + ((i + 0.5) * speed) / fps, maxT));
      const s = snap(v);
      s.used = true;
      slots.push(s);
      if (onProgress && (i % 5 === 0 || i === n - 1)) onProgress(t("convert.readingFrames", { current: i + 1, total: n }), (i + 1) / n);
    }
    return { slots, presented: n };
  }

  // Seeking frame by frame is the default: slower but exact (every instant gets its own frame).
  // Playback is the fallback when a seek gets stuck.
  async function captureFrames(file, start, dur, fps, side, crop, onProgress, signal, speed = 1, method = "seeking") {
    const t0 = performance.now();
    let v = await loadVideo(file);
    try {
      if (!v.videoWidth || !v.videoHeight) throw new Error(t("error.noVideoTrack"));
      const offset = v._sourceOffset || 0;
      const methods = method === "playback" ? ["playback", "seeking"] : ["seeking", "playback"];
      let res, currentMethod;
      for (let i = 0; i < methods.length; i++) {
        currentMethod = methods[i];
        try {
          res = currentMethod === "seeking"
            ? await captureBySeeking(v, offset + start, dur, fps, side, crop, onProgress, signal, speed)
            : await captureByPlayback(v, offset + start, dur, fps, side, crop, onProgress, signal, speed);
          break;
        } catch (e) {
          if ((e && e.name === "AbortError") || i === methods.length - 1) throw e;
          log("info", "video:capture-fallback", { failed: currentMethod, reason: String(e && e.message || e) });
          URL.revokeObjectURL(v._objectUrl);
          v = await loadVideo(file);
        }
      }
      // Resolve the bitmaps and deduplicate references.
      const frames = [];
      const cache = new Map();
      for (const s of res.slots) {
        if (!cache.has(s)) cache.set(s, { bmp: await s.bmpPromise, fp: s.fp });
        frames.push(cache.get(s));
      }
      let unique = 0;
      for (let i = 0; i < frames.length; i++) if (i === 0 || !sameBytes(frames[i].fp, frames[i - 1].fp)) unique++;
      log("info", "video:frames", { method: currentMethod, frames: frames.length, distinct: unique, presented: res.presented, captureFps: fps, captureSide: side, ms: Math.round(performance.now() - t0), width: v.videoWidth, height: v.videoHeight, videoDuration: v.duration, offset });
      if (offset > 0) log("info", "video:offset", `The video starts at ${offset.toFixed(3)} s; compensated`);
      return frames;
    } finally {
      URL.revokeObjectURL(v._objectUrl);
      v.removeAttribute("src");
      v.load();
    }
  }

  // ---------------------------------------------------------------- GIFs and images
  // GIF, animated WebP and APNG are decoded with ImageDecoder (WebCodecs): <video> can't open them.
  const animCache = new WeakMap(); // File -> { durs (ms per frame), width, height }

  function isAnimationFile(file) {
    return /^image\/(gif|webp|png|apng)$/i.test(file.type || "") || /\.(gif|webp|png|apng)$/i.test(file.name || "");
  }

  function imageType(file) {
    if (file.type && file.type.startsWith("image/")) return file.type;
    const ext = (file.name || "").split(".").pop().toLowerCase();
    return { gif: "image/gif", webp: "image/webp", png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg" }[ext] || "image/gif";
  }

  async function openDecoder(file) {
    if (typeof ImageDecoder === "undefined") throw new Error(t("error.noImageDecoder"));
    const type = imageType(file);
    if (!(await ImageDecoder.isTypeSupported(type))) throw new Error(t("error.imageTypeUnsupported", { type }));
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type });
    await dec.completed;
    await dec.tracks.ready;
    return dec;
  }

  // Duration of each frame. Browsers show GIF frames that claim 10 ms or less (many old GIFs say 0)
  // for 100 ms; the same is done here so the sticker looks the same.
  async function probeAnimation(file) {
    if (animCache.has(file)) return animCache.get(file);
    const dec = await openDecoder(file);
    try {
      const track = dec.tracks.selectedTrack;
      const n = track ? track.frameCount : 1;
      const durs = [];
      let width = 0, height = 0;
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        if (!i) { width = image.displayWidth; height = image.displayHeight; }
        const ms = image.duration != null ? image.duration / 1000 : 0;
        durs.push(ms > 10 ? ms : 100);
        image.close();
      }
      const info = { frames: n, durs, duration: n > 1 ? durs.reduce((a, b) => a + b, 0) / 1000 : 0, width, height, animated: n > 1 };
      animCache.set(file, info);
      return info;
    } finally {
      dec.close();
    }
  }

  // Captures an animation at a fixed fps for dur seconds from start (it loops if it runs past the end).
  async function captureAnimation(file, start, dur, fps, side, crop, onProgress, signal, speed = 1) {
    const t0 = performance.now();
    const info = await probeAnimation(file);
    const ends = StickerMaker.timeline.frameEnds(info.durs);
    const n = Math.max(1, Math.round(dur * fps));
    const want = [];
    for (let i = 0; i < n; i++) want.push(StickerMaker.timeline.frameIndexAt(ends, start * 1000 + ((i + 0.5) * 1000 * speed) / fps));
    const needed = [...new Set(want)].sort((a, b) => a - b);
    const snap = makeSnapper(side, crop);
    const byIndex = new Map();
    const dec = await openDecoder(file);
    try {
      for (let j = 0; j < needed.length; j++) {
        checkAbort(signal);
        const { image } = await dec.decode({ frameIndex: needed[j] });
        const s = snap(image);
        image.close();
        byIndex.set(needed[j], { bmp: await s.bmpPromise, fp: s.fp });
        if (onProgress && (j % 5 === 0 || j === needed.length - 1)) onProgress(t("convert.readingGifFrames", { current: j + 1, total: needed.length }), (j + 1) / needed.length);
      }
    } finally {
      dec.close();
    }
    const frames = want.map((k) => byIndex.get(k));
    log("info", "gif:frames", { start, gifFrames: info.frames, used: needed.length, frames: frames.length, captureFps: fps, captureSide: side, gifDuration: info.duration, ms: Math.round(performance.now() - t0) });
    return frames;
  }

  // Still image (JPG, PNG, WebP…). For a GIF, the first frame is used.
  async function probeImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error(t("error.imageUnreadable", { message: e && e.message ? e.message : e })); }
    const out = { width: bmp.width, height: bmp.height, animated: false };
    bmp.close();
    if (isAnimationFile(file) && typeof ImageDecoder !== "undefined") {
      try { out.animated = (await probeAnimation(file)).animated; } catch (e) { /* used as a still image */ }
    }
    return out;
  }

  async function captureImage(file, side, crop) {
    const bmp = await createImageBitmap(file);
    try {
      const s = makeSnapper(side, crop)(bmp);
      return { bmp: await s.bmpPromise, fp: s.fp };
    } finally {
      bmp.close();
    }
  }

  // Sticker timeline: the captured frames (covering capDur) are spread over dur seconds.
  // When dur is longer, the animation loops ("loop") or stays on its last frame.
  function fitTimeline(captured, capDur, dur, fps, fit) {
    const n = Math.max(1, Math.round(dur * fps));
    if (n === captured.length) return captured;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / fps;
      const tv = fit === "loop" ? t % capDur : Math.min(t, capDur);
      out[i] = captured[Math.max(0, Math.min(captured.length - 1, Math.floor(tv * fps)))];
    }
    return out;
  }

  // ---------------------------------------------------------------- WebP
  function readChunks(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WEBP") throw new Error("Canvas did not return a valid WebP");
    const chunks = [];
    let i = 12;
    while (i + 8 <= bytes.length) {
      const fourcc = tag(i);
      const size = dv.getUint32(i + 4, true);
      chunks.push({ fourcc, data: bytes.subarray(i + 8, i + 8 + size) });
      i += 8 + size + (size & 1);
    }
    return chunks;
  }

  function chunk(fourcc, data) {
    const pad = data.length & 1;
    const out = new Uint8Array(8 + data.length + pad);
    out.set(te.encode(fourcc), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  }

  function concat(parts) {
    const len = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  function u24(arr, off, v) { arr[off] = v & 255; arr[off + 1] = (v >> 8) & 255; arr[off + 2] = (v >> 16) & 255; }

  // Encodes a frame as a still WebP and returns its image sub-chunks (ALPH + VP8 / VP8L).
  async function encodeStaticFrame(bitmap, quality, canvas, ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") throw new Error(t("error.webpEncode", { type: blob.type }));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parts = readChunks(bytes).filter((c) => c.fourcc === "ALPH" || c.fourcc === "VP8 " || c.fourcc === "VP8L");
    if (!parts.some((c) => c.fourcc === "VP8 " || c.fourcc === "VP8L")) throw new Error("WebP missing image data");
    const payload = concat(parts.map((c) => chunk(c.fourcc, c.data)));
    const hasAlpha = parts.some((c) => c.fourcc === "ALPH" || c.fourcc === "VP8L");
    return { payload, hasAlpha };
  }

  function buildAnimatedWebp(frames, exif, side = SIDE) {
    // frames: [{payload, hasAlpha, durationMs}]
    const anyAlpha = frames.some((f) => f.hasAlpha);
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (anyAlpha ? 0x10 : 0) | (exif ? 0x08 : 0); // animation, alpha, EXIF
    u24(vp8x, 4, side - 1);
    u24(vp8x, 7, side - 1);
    const anim = new Uint8Array(6); // background color 0 (transparent), infinite loop
    const parts = [chunk("VP8X", vp8x), chunk("ANIM", anim)];
    for (const f of frames) {
      const hdr = new Uint8Array(16);
      u24(hdr, 0, 0); u24(hdr, 3, 0);
      u24(hdr, 6, side - 1); u24(hdr, 9, side - 1);
      u24(hdr, 12, Math.max(1, Math.min(0xffffff, f.durationMs)));
      hdr[15] = 0x02; // no blending (each frame replaces the previous one), no disposal
      parts.push(chunk("ANMF", concat([hdr, f.payload])));
    }
    if (exif) parts.push(chunk("EXIF", exif));
    const body = concat(parts);
    const riff = new Uint8Array(12);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
    riff.set(te.encode("WEBP"), 8);
    return concat([riff, body]);
  }

  // Still WebP (a single frame, no animation) with WhatsApp's metadata.
  function buildStillWebp(frame, exif, side = SIDE) {
    const vp8x = new Uint8Array(10);
    vp8x[0] = (frame.hasAlpha ? 0x10 : 0) | (exif ? 0x08 : 0);
    u24(vp8x, 4, side - 1);
    u24(vp8x, 7, side - 1);
    const body = concat([chunk("VP8X", vp8x), frame.payload].concat(exif ? [chunk("EXIF", exif)] : []));
    const riff = new Uint8Array(12);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
    riff.set(te.encode("WEBP"), 8);
    return concat([riff, body]);
  }

  function exifWhatsApp(meta) {
    // Big-endian TIFF block with a single 0x5741 ("WA") tag holding the JSON (same as WhatsApp).
    const js = te.encode(JSON.stringify(meta));
    const out = new Uint8Array(26 + js.length);
    const dv = new DataView(out.buffer);
    out.set([0x4d, 0x4d, 0x00, 0x2a], 0);
    dv.setUint32(4, 8);
    dv.setUint16(8, 1);
    dv.setUint16(10, 0x5741);
    dv.setUint16(12, 7);
    dv.setUint32(14, js.length);
    dv.setUint32(18, 26);
    dv.setUint32(22, 0);
    out.set(js, 26);
    return out;
  }

  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // Chooses which captured frames to use for an fps and how long each one lasts.
  function plan(nCaptured, dur, fps, captureFps) {
    const totalMs = Math.round(dur * 1000);
    const count = Math.max(1, Math.round(dur * fps));
    const out = [];
    for (let k = 0; k < count; k++) {
      const startMs = Math.round((k * 1000) / fps);
      const endMs = k === count - 1 ? totalMs : Math.min(totalMs, Math.round(((k + 1) * 1000) / fps));
      const idx = Math.min(nCaptured - 1, Math.round((k * captureFps) / fps));
      out.push({ idx, durationMs: Math.max(1, endMs - startMs) });
    }
    return out;
  }

  // Encodes the sticker for a given side and fps. Starts with the side's quality and lowers it
  // only when needed to stay within the size limit.
  async function encodeWebp(an, side, fps, exifMeta, { onProgress, signal, syncMs = 0, still = false }) {
    const { frames, dur, captureFps } = an;
    const canvas = new OffscreenCanvas(side, side);
    const ctx = canvas.getContext("2d");
    const p = plan(frames.length, dur, fps, captureFps);
    const qStart = Q_BY_SIDE[side] || 0.5;
    const qList = [];
    for (let q = qStart; q >= Q_MIN - 1e-9; q -= 0.1) qList.push(+q.toFixed(2));
    if (qList[qList.length - 1] > Q_MIN) qList.push(Q_MIN);
    const attempts = [];
    let best = null;
    for (let i = 0; i < qList.length; i++) {
      const q = qList[i];
      // The analysis sample allows jumping straight to a quality that probably fits.
      if (best && an.sampleBytes && i < qList.length - 1) {
        const ratio = sampleAvg(an, side, q) / sampleAvg(an, side, best.q);
        if (ratio > 0 && best.bytes.length * ratio > an.maxBytes * 0.98) { attempts.push({ q, saltado: true, previsto: Math.round(best.bytes.length * ratio) }); continue; }
      }
      const cache = new Map();
      const out = [];
      let prevF = null;
      for (let k = 0; k < p.length; k++) {
        checkAbort(signal);
        const f = frames[p[k].idx];
        const prev = out[out.length - 1];
        // Repeated frame (same rule as the estimate): the previous one is lengthened instead of encoded.
        if (prev && prevF && (f === prevF || sameBytes(f.fp, prevF.fp))) { prev.durationMs += p[k].durationMs; continue; }
        let enc = cache.get(f);
        if (!enc) { enc = await encodeStaticFrame(f.bmp, q, canvas, ctx); cache.set(f, enc); }
        prevF = f;
        if (prev && sameBytes(prev.payload, enc.payload)) prev.durationMs += p[k].durationMs;
        else out.push({ payload: enc.payload, hasAlpha: enc.hasAlpha, durationMs: p[k].durationMs });
        if (onProgress && k % 10 === 0) onProgress(t("convert.encoding", { side, fps, quality: Math.round(q * 100), current: k + 1, total: p.length }), (k + 1) / p.length);
      }
      // Sync offset: the first frame is shown syncMs longer, so the image waits for the audio.
      if (syncMs > 0 && !still) out[0] = { ...out[0], durationMs: out[0].durationMs + syncMs };
      const bytes = still ? buildStillWebp(out[0], exifWhatsApp(exifMeta), side) : buildAnimatedWebp(out, exifWhatsApp(exifMeta), side);
      attempts.push({ q, bytes: bytes.length, frames: out.length });
      best = { bytes, side, fps, q, frames: out.length };
      if (bytes.length <= an.maxBytes) break;
    }
    log("info", "webp:attempts", { side, fps, attempts });
    if (!best || best.bytes.length > an.maxBytes) {
      throw new Error(t("error.tooBig", { size: Math.round(best.bytes.length / 1000), limit: Math.round(an.maxBytes / 1000) }));
    }
    return best;
  }

  // Encodes the sample frames at every side and estimation quality and returns the average size
  // as { [side]: { [quality]: bytes } }. The browser encodes WebP off the main thread, so several
  // encodes run at once (each with its own canvas); the result is the same as encoding one by one.
  async function measureSampleSizes(sample, sides, signal, onProgress) {
    const jobs = [];
    for (const side of sides) {
      for (const quality of new Set([Q_BY_SIDE[side], Q_MIDDLE, Q_MIN])) {
        for (const frame of sample) jobs.push({ side, quality, frame });
      }
    }
    let completed = 0;
    const idleCanvases = new Map(); // side -> canvases not in use (one per concurrent encode at most)
    const sizes = await StickerMaker.concurrency.mapWithLimit(jobs, StickerMaker.concurrency.defaultParallelism(), async ({ side, quality, frame }) => {
      checkAbort(signal);
      const idle = idleCanvases.get(side) || [];
      const canvas = idle.pop() || new OffscreenCanvas(side, side);
      const encoded = await encodeStaticFrame(frame.bmp, quality, canvas, canvas.getContext("2d"));
      idleCanvases.set(side, idle.concat(canvas));
      completed++;
      if (completed % PROGRESS_EVERY === 0 || completed === jobs.length) onProgress(completed / jobs.length);
      return encoded.payload.length;
    });
    const totals = {};
    jobs.forEach(({ side, quality }, index) => {
      totals[side] = totals[side] || {};
      totals[side][quality] = (totals[side][quality] || 0) + sizes[index];
    });
    for (const side of Object.keys(totals)) for (const quality of Object.keys(totals[side])) totals[side][quality] /= sample.length;
    return totals;
  }

  function sampleAvg(an, side, q) {
    const m = an.sampleBytes && an.sampleBytes[side];
    if (!m) return 0;
    if (m[q] != null) return m[q];
    // Linear interpolation between the measured qualities.
    const qs = Object.keys(m).map(Number).sort((x, y) => x - y);
    if (q <= qs[0]) return m[qs[0]];
    if (q >= qs[qs.length - 1]) return m[qs[qs.length - 1]];
    for (let i = 0; i < qs.length - 1; i++) if (q >= qs[i] && q <= qs[i + 1]) {
      const t = (q - qs[i]) / (qs[i + 1] - qs[i]);
      return m[qs[i]] + t * (m[qs[i + 1]] - m[qs[i]]);
    }
    return 0;
  }

  // ---------------------------------------------------------------- audio
  // Decoded audio is cached per file: the waveform and the creation don't decode it twice.
  const audioCache = new WeakMap();
  function decodeAudioFile(file) {
    if (!audioCache.has(file)) {
      const p = (async () => {
        const buf = await file.arrayBuffer();
        try {
          const dctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
          return await dctx.decodeAudioData(buf);
        } catch (e) {
          const err = new Error(t("error.audioUnreadable", { message: e && e.message ? e.message : e }));
          err.cause = e;
          throw err;
        }
      })();
      p.catch(() => audioCache.delete(file));
      audioCache.set(file, p);
    }
    return audioCache.get(file);
  }

  // Duration and waveform (peaks per bucket) of an audio or video file.
  async function probeAudio(file, buckets = 1200) {
    const d = await decodeAudioFile(file);
    const chans = Array.from({ length: d.numberOfChannels }, (_, c) => d.getChannelData(c));
    const per = Math.max(1, Math.floor(d.length / buckets));
    const peaks = new Float32Array(Math.ceil(d.length / per));
    let max = 0;
    for (let b = 0; b < peaks.length; b++) {
      let p = 0;
      const end = Math.min(d.length, (b + 1) * per);
      for (const ch of chans) for (let i = b * per; i < end; i += 4) { const a = Math.abs(ch[i]); if (a > p) p = a; }
      peaks[b] = p;
      if (p > max) max = p;
    }
    return { duration: d.duration, channels: d.numberOfChannels, peaks, peakMax: max };
  }

  // loudness: { normalize, gainDecibels } (StickerMaker.loudness), applied after the edge fades.
  // speed: plays the clip faster or slower keeping its pitch (StickerMaker.timestretch); dur is the source length.
  async function extractAudio(file, start, dur, fadeMs = 0, loudness = {}, speed = 1) {
    const decoded = await decodeAudioFile(file);
    if (decoded.duration < start + 0.05) throw new Error(t("error.audioTooShort", { duration: decoded.duration.toFixed(2), start: start.toFixed(2) }));
    const len = Math.max(1, Math.round(dur * SAMPLE_RATE));
    const octx = new OfflineAudioContext(1, len, SAMPLE_RATE);
    const src = octx.createBufferSource();
    src.buffer = decoded;
    src.connect(octx.destination); // mixes down to mono
    src.start(0, start, dur);
    const rendered = await octx.startRendering();
    const pcm = StickerMaker.timestretch.timeStretch(rendered.getChannelData(0), speed, SAMPLE_RATE);
    // Very short fade at the edges: a cut in the middle of a wave sounds like a "click".
    if (fadeMs > 0) {
      const f = Math.min(Math.floor(pcm.length / 2), Math.round((fadeMs / 1000) * SAMPLE_RATE));
      for (let i = 0; i < f; i++) { const g = i / f; pcm[i] *= g; pcm[pcm.length - 1 - i] *= g; }
    }
    const gain = StickerMaker.loudness.applyLoudness(pcm, loudness);
    let peak = 0, sumsq = 0;
    for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; sumsq += pcm[i] * pcm[i]; }
    const rms = Math.sqrt(sumsq / pcm.length);
    log("info", "audio:pcm", { speed, gain: +gain.toFixed(3), normalize: !!loudness.normalize, gainDecibels: +loudness.gainDecibels || 0, originalChannels: decoded.numberOfChannels, originalRate: decoded.sampleRate, audioDuration: decoded.duration, samples: pcm.length, peak: +peak.toFixed(4), rms: +rms.toFixed(4) });
    if (peak < 0.0005) log("warn", "audio:silence", "The chosen clip seems to have no sound");
    return pcm;
  }

  async function encodeOpus(pcm, bitrate = 32000) {
    if (typeof AudioEncoder === "undefined") throw new Error(t("error.noAudioEncoder"));
    const base = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate };
    const candidates = [
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000, complexity: 10, application: "voip", signal: "voice" } },
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000 } },
      base,
    ];
    let config = null;
    for (const c of candidates) {
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch (e) { /* try the next one */ }
    }
    if (!config) throw new Error(t("error.noOpus"));
    const packets = [];
    let description = null;
    let encError = null;
    const enc = new AudioEncoder({
      output: (chunkOut, meta) => {
        const b = new Uint8Array(chunkOut.byteLength);
        chunkOut.copyTo(b);
        packets.push(b);
        if (!description && meta && meta.decoderConfig && meta.decoderConfig.description) {
          const d = meta.decoderConfig.description;
          description = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        }
      },
      error: (e) => { encError = e; },
    });
    enc.configure(config);
    const BLOCK = 960 * 50;
    for (let i = 0; i < pcm.length; i += BLOCK) {
      const n = Math.min(BLOCK, pcm.length - i);
      const data = new Float32Array(pcm.subarray(i, i + n));
      const ad = new AudioData({ format: "f32-planar", sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    enc.close();
    if (encError) throw encError;
    let preSkip = 312;
    if (description && description.length >= 12 && String.fromCharCode(...description.subarray(0, 8)) === "OpusHead") {
      preSkip = description[10] | (description[11] << 8);
    }
    return { packets, preSkip, config };
  }

  // Ogg (RFC 3533) + Opus encapsulation (RFC 7845)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i << 24;
      for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
      t[i] = r >>> 0;
    }
    return t;
  })();
  function oggCrc(bytes) {
    let c = 0;
    for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
    return c >>> 0;
  }
  function oggPage(headerType, granule, serial, seq, packetList) {
    const lacing = [];
    for (const p of packetList) {
      let len = p.length;
      while (len >= 255) { lacing.push(255); len -= 255; }
      lacing.push(len);
    }
    if (lacing.length > 255) throw new Error("Ogg page has too many segments");
    const dataLen = packetList.reduce((a, p) => a + p.length, 0);
    const page = new Uint8Array(27 + lacing.length + dataLen);
    const dv = new DataView(page.buffer);
    page.set(te.encode("OggS"), 0);
    page[4] = 0;
    page[5] = headerType;
    dv.setBigInt64(6, BigInt(granule), true);
    dv.setUint32(14, serial, true);
    dv.setUint32(18, seq, true);
    dv.setUint32(22, 0, true);
    page[26] = lacing.length;
    page.set(lacing, 27);
    let o = 27 + lacing.length;
    for (const p of packetList) { page.set(p, o); o += p.length; }
    dv.setUint32(22, oggCrc(page), true);
    return page;
  }
  function buildOggOpus(packets, preSkip, totalSamples) {
    const serial = (Math.random() * 0xffffffff) >>> 0;
    const head = new Uint8Array(19);
    head.set(te.encode("OpusHead"), 0);
    head[8] = 1; head[9] = 1;
    new DataView(head.buffer).setUint16(10, preSkip, true);
    new DataView(head.buffer).setUint32(12, SAMPLE_RATE, true);
    const vendor = te.encode("WhatsAppStickerMaker");
    const tags = new Uint8Array(8 + 4 + vendor.length + 4);
    tags.set(te.encode("OpusTags"), 0);
    new DataView(tags.buffer).setUint32(8, vendor.length, true);
    tags.set(vendor, 12);
    const pages = [oggPage(0x02, 0, serial, 0, [head]), oggPage(0x00, 0, serial, 1, [tags])];
    const finalGranule = preSkip + totalSamples;
    const PER_PAGE = 50; // ~1 s per page with 20 ms frames
    let seq = 2;
    for (let i = 0; i < packets.length; i += PER_PAGE) {
      const group = packets.slice(i, i + PER_PAGE);
      const last = i + PER_PAGE >= packets.length;
      const granule = last ? finalGranule : Math.min(finalGranule, preSkip + (i + group.length) * 960);
      pages.push(oggPage(last ? 0x04 : 0x00, granule, serial, seq++, group));
    }
    return concat(pages);
  }

  async function sha256b64(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    let s = "";
    for (const b of h) s += String.fromCharCode(b);
    return btoa(s);
  }

  async function verifyOgg(bytes) {
    try {
      const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
      const buf = await ctx.decodeAudioData(bytes.slice().buffer);
      return { ok: true, duration: +buf.duration.toFixed(3) };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  // ---------------------------------------------------------------- sticker metadata
  // WhatsApp shows the pack name and the author below the sticker. Stickers with the same pack and
  // author share an identifier (derived from both) so they are grouped together.
  async function packIdFor(packName, publisher) {
    if (!packName && !publisher) return crypto.randomUUID();
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("whatsapp-sticker-maker|" + packName + "|" + publisher)));
    const x = Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
  }
  // soundSha: SHA-256 (base64) of the sticker audio, or null for a sticker without sound.
  async function stickerMeta({ packName = "", publisher = "", soundSha = null }) {
    packName = String(packName || "").trim().slice(0, 128);
    publisher = String(publisher || "").trim().slice(0, 128);
    const meta = { "sticker-pack-id": await packIdFor(packName, publisher) };
    if (packName) meta["sticker-pack-name"] = packName;
    if (publisher) meta["sticker-pack-publisher"] = publisher;
    meta.emojis = soundSha ? SOUND_EMOJIS : [];
    if (soundSha) meta["sound-sha256"] = soundSha;
    return meta;
  }

  // How long a clip ({ dur, speed }) lasts in the sticker.
  const clipLength = (clip) => StickerMaker.timeline.outputLength(clip.dur, clip.speed || 1);

  // Size limit (bytes) for a sticker of this kind, with or without sound.
  function stickerByteLimit(kind, withSound) {
    if (withSound) return MAX_STICKER_BYTES;
    return kind === "image" ? MAX_SILENT_STILL_BYTES : MAX_SILENT_ANIMATED_BYTES;
  }
  // Changes the metadata (EXIF) of an already created sticker without re-encoding it.
  async function retagWebp(blob, { packName, publisher, soundSha }) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunks = readChunks(bytes).filter((c) => c.fourcc !== "EXIF");
    const vp8x = chunks.find((c) => c.fourcc === "VP8X");
    if (vp8x) { const d = new Uint8Array(vp8x.data); d[0] |= 0x08; vp8x.data = d; }
    const meta = await stickerMeta({ packName, publisher, soundSha });
    const body = concat([te.encode("WEBP")].concat(chunks.map((c) => chunk(c.fourcc, c.data)), [chunk("EXIF", exifWhatsApp(meta))]));
    const riff = new Uint8Array(8);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, body.length, true);
    return new Blob([concat([riff, body])], { type: "image/webp" });
  }

  // ---------------------------------------------------------------- public API
  // Step 1: captures the clip once and estimates how much each resolution × fps combination would
  // weigh. The frames stay in memory so the sticker can be created without capturing again.
  //
  // Sources:
  // - visual: { kind: "video" | "gif" | "image", file, start, dur, speed }  (dur is the source clip length)
  // - audio:  { file, start, dur, speed }  (may be another file; by default, the same video and clip)
  // - fit, when the image and the audio last differently:
  //   "loop"        the sticker lasts as long as the audio and the animation loops;
  //   "freeze"      the sticker lasts as long as the audio and stays on the last frame;
  //   "independent" each keeps its own duration (WhatsApp doesn't require them to match).
  // When the animation is longer than the audio, "loop"/"freeze" trim it to the audio length.
  // A still image always lasts as long as the audio.
  // withSound false makes a sticker without sound (audio is ignored): a still WebP for an image, or an
  // animation of the visual clip (at most MAX_SILENT_DURATION seconds), within the official size limits.
  // crop: normalized source rectangle (StickerMaker.framing) or null for the whole frame.
  async function analyze({ file, start = 0, duration, crop = null, visual, audio, withSound = true, fit = "loop", onProgress, signal }) {
    if (!visual) visual = { kind: "video", file, start, dur: duration };
    if (!withSound) audio = null;
    else if (!audio) audio = { file: visual.file, start: visual.start, dur: visual.dur, speed: visual.speed };
    if (!audio && visual.kind !== "image" && clipLength(visual) > MAX_SILENT_DURATION + DURATION_TOLERANCE) {
      throw new Error(t("error.silentTooLong", { seconds: MAX_SILENT_DURATION }));
    }
    const prog = onProgress || (() => {});
    const t0 = performance.now();
    const followsAudio = !!audio && (visual.kind === "image" || fit !== "independent");
    const vDur = visual.kind === "image" ? (audio ? clipLength(audio) : 0) : clipLength(visual);
    const dur = followsAudio ? clipLength(audio) : vDur;  // sticker duration
    const visualSpeed = StickerMaker.timeline.clampSpeed(visual.speed || 1);
    const capDur = Math.min(vDur, dur);          // what gets captured
    const maxBytes = stickerByteLimit(visual.kind, !!audio);
    const safeBytes = maxBytes * SAFE_RATIO;
    const base = { file: visual.file, start: visual.start || 0, visual, audio, fit, dur, vDur, crop, maxBytes };

    if (visual.kind === "image") {
      // A single frame lasting the whole audio: there are no fps combinations to choose from.
      log("info", "analyze:parameters", { kind: "image", file: visual.file.name, bytes: visual.file.size, audioDuration: audio && clipLength(audio), crop });
      prog(t("convert.readingImage"), 0.3);
      const f = await captureImage(visual.file, SIDE, crop);
      const cells = SIDES.map((side) => ({ side, fps: 1, status: "fits", score: side }));
      const an = { ...base, frames: [f], captureFps: 1, captureSide: SIDE, distinct: { 1: 1 }, cells, auto: cells[0], ms: Math.round(performance.now() - t0) };
      prog(t("convert.imageReady"), 1);
      return an;
    }

    const captureFps = captureFpsFor(dur);
    const slots = Math.ceil(capDur * captureFps);
    const captureSide = Math.max(64, Math.min(SIDE, Math.floor(Math.sqrt(CAPTURE_MEM_BYTES / (4 * slots)))));
    log("info", "analyze:parameters", {
      kind: visual.kind, file: visual.file.name, bytes: visual.file.size, start: visual.start || 0, imageDuration: vDur, speed: visualSpeed,
      withSound: !!audio, separateAudio: !!audio && audio.file !== visual.file, audioDuration: audio && clipLength(audio), fit, stickerDuration: dur, crop, captureFps, captureSide,
    });
    const capProg = (t, f) => prog(t, f * 0.8);
    const captured = visual.kind === "gif"
      ? await captureAnimation(visual.file, visual.start || 0, capDur, captureFps, captureSide, crop, capProg, signal, visualSpeed)
      : await captureFrames(visual.file, visual.start || 0, capDur, captureFps, captureSide, crop, capProg, signal, visualSpeed);
    const frames = fitTimeline(captured, capDur, dur, captureFps, fit);
    try {
      const sides = SIDES.filter((x) => x <= captureSide);
      const fpsList = FPS_LIST.filter((x) => x <= captureFps);
      // Distinct frames for each fps (repeated ones are merged and barely add weight).
      const distinct = {};
      for (const f of fpsList) {
        const p = plan(frames.length, dur, f, captureFps);
        let d = 0;
        for (let k = 0; k < p.length; k++) {
          const a = frames[p[k].idx], b = k ? frames[p[k - 1].idx] : null;
          if (!b || (a !== b && !sameBytes(a.fp, b.fp))) d++;
        }
        distinct[f] = d;
      }
      // Sample: up to 24 distinct frames spread over the clip, with an irregular offset so it
      // doesn't line up with content that repeats in cycles (e.g. every second).
      const uniq = [];
      for (let i = 0; i < frames.length; i++) if (!i || (frames[i] !== frames[i - 1] && !sameBytes(frames[i].fp, frames[i - 1].fp))) uniq.push(frames[i]);
      const M = Math.min(24, uniq.length);
      const sample = Array.from({ length: M }, (_, i) => uniq[Math.min(uniq.length - 1, Math.floor(((i + ((i * 0.618) % 1)) * uniq.length) / M))]);
      const sampleBytes = await measureSampleSizes(sample, sides, signal, (fraction) => prog(t("convert.calculating"), 0.8 + 0.2 * fraction));
      const overhead = 32; // ANMF header + chunk
      const cells = [];
      for (const side of SIDES) for (const fps of FPS_LIST) {
        if (!sampleBytes[side] || distinct[fps] == null) { cells.push({ side, fps, status: "unavailable" }); continue; }
        const n = distinct[fps];
        const est = (sampleBytes[side][Q_BY_SIDE[side]] + overhead) * n + 400;
        const estMin = (sampleBytes[side][Q_MIN] + overhead) * n + 400;
        const status = est <= safeBytes ? "fits" : estMin <= safeBytes ? "lower" : "over";
        cells.push({ side, fps, est: Math.round(est), estMin: Math.round(estMin), status, score: score(side, fps) });
      }
      const pick = (st) => cells.filter((c) => c.status === st).sort((x, y) => y.score - x.score)[0];
      const auto = pick("fits") || pick("lower") || null;
      const an = { ...base, frames, captureFps, captureSide, sampleBytes, distinct, cells, auto, ms: Math.round(performance.now() - t0) };
      log("info", "analyze:result", {
        ms: an.ms, captureFps, captureSide, distinct, sample: M,
        auto: auto && { side: auto.side, fps: auto.fps, est: auto.est, status: auto.status },
        fitting: cells.filter((c) => c.status === "fits").length, withLowerQuality: cells.filter((c) => c.status === "lower").length,
      });
      prog(t("convert.optionsReady"), 1);
      return an;
    } catch (e) {
      release({ frames });
      throw e;
    }
  }

  function release(an) {
    if (!an || !an.frames) return;
    for (const f of new Set(an.frames)) { try { f.bmp.close(); } catch (e) { /* already closed */ } }
    an.frames = null;
  }

  // Encodes the sticker audio clip to Ogg/Opus (bitrate lowered for long clips to stay under 1 MB).
  async function createAudio(A, visualFile, { normalize, gainDecibels, prog, signal }) {
    const length = clipLength(A);
    const bitrate = Math.max(12000, Math.min(32000, Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / length)));
    if ((bitrate / 8) * length > 0.97 * MAX_AUDIO_BYTES) throw new Error(t("error.audioTooLong", { seconds: Math.round(length), minutes: Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / 12000 / 60) }));
    prog(t("convert.extractingAudio"), 0);
    // A separate audio is cut wherever the user wants: the cut is softened to avoid clicks.
    const pcm = await extractAudio(A.file, A.start, A.dur, A.file !== visualFile ? 8 : 0, { normalize, gainDecibels }, StickerMaker.timeline.clampSpeed(A.speed || 1));
    checkAbort(signal);
    prog(t("convert.encodingAudio"), 0.05);
    const { packets, preSkip, config } = await encodeOpus(pcm, bitrate);
    const ogg = buildOggOpus(packets, preSkip, pcm.length);
    if (ogg.length > MAX_AUDIO_BYTES) throw new Error(t("error.audioSize", { size: Math.round(ogg.length / 1000) }));
    const soundSha = await sha256b64(ogg);
    const oggCheck = await verifyOgg(ogg);
    log(oggCheck.ok ? "info" : "error", "audio:ogg", { bytes: ogg.length, packets: packets.length, preSkip, config, check: oggCheck, soundSha256: soundSha });
    if (!oggCheck.ok) throw new Error(t("error.audioUnplayable", { message: oggCheck.error }));
    return { ogg, soundSha, bitrate };
  }

  // Step 2: encodes the audio (if any) and the sticker with the chosen combination.
  // normalize / gainDecibels: audio volume processing (StickerMaker.loudness).
  async function create(an, { side, fps, syncMs = 0, still = false, audio = null, normalize = false, gainDecibels = 0, onProgress, signal, packName = "", publisher = "" }) {
    if (!an || !an.frames) throw new Error(t("error.calculateFirst"));
    const withSound = !!an.audio;
    syncMs = withSound ? Math.max(0, Math.min(1000, Math.round(+syncMs || 0))) : 0;
    // An image without sound is always a still sticker; with sound, still is an experimental option.
    still = an.visual.kind === "image" && (!withSound || !!still);
    const prog = onProgress || (() => {});
    const t0 = performance.now();
    const { dur } = an;
    // The audio may change after the analysis without recalculating: with "independent" it doesn't affect the frames.
    const A = withSound ? audio || an.audio : null;
    if (withSound && (an.visual.kind === "image" || an.fit !== "independent")) {
      if (Math.abs(clipLength(A) - clipLength(an.audio)) > 0.002) throw new Error(t("error.audioChanged"));
    }
    const cell = an.cells.find((c) => c.side === side && c.fps === fps);
    log("info", "create:parameters", { side, fps, withSound, syncMs, still, estimate: cell && cell.est, status: cell && cell.status });

    const sound = withSound ? await createAudio(A, an.visual.file, { normalize, gainDecibels, prog, signal }) : null;
    const exifMeta = await stickerMeta({ packName, publisher, soundSha: sound && sound.soundSha });
    const w = await encodeWebp(an, side, fps, exifMeta, { onProgress: prog, signal, syncMs, still });
    const info = {
      kind: an.visual.kind, fit: an.fit, withSound,
      duration: dur, audioDuration: withSound ? clipLength(A) : null, audioSeconds: withSound ? Math.max(1, Math.round(clipLength(A))) : null,
      speed: an.visual.kind === "image" ? null : StickerMaker.timeline.clampSpeed(an.visual.speed || 1),
      fps: an.visual.kind === "image" ? null : w.fps, quality: w.q, side: w.side, frames: w.frames, isAnimated: !still,
      syncMs, webpBytes: w.bytes.length, estimate: cell && cell.est, limitBytes: an.maxBytes,
      oggBytes: sound ? sound.ogg.length : null, audioKbps: sound ? Math.round(sound.bitrate / 1000) : null, soundSha256: sound ? sound.soundSha : null,
      pack: exifMeta["sticker-pack-name"] || "", author: exifMeta["sticker-pack-publisher"] || "",
      totalMs: Math.round(performance.now() - t0),
    };
    log("info", "create:result", info);
    prog(t("convert.ready"), 1);
    return {
      webp: new Blob([w.bytes], { type: "image/webp" }),
      ogg: sound ? new Blob([sound.ogg], { type: "audio/ogg; codecs=opus" }) : null,
      info,
    };
  }

  // Shortcut (tests): analyze + choose (automatic or fixed) + create.
  async function convert({ file, start = 0, duration, crop = null, visual, audio, withSound = true, fit, still = false, syncMs = 0, side = "auto", fps = "auto", normalize = false, gainDecibels = 0, onProgress, signal }) {
    const an = await analyze({ file, start, duration, crop, visual, audio, withSound, fit, onProgress, signal });
    try {
      let c = an.auto;
      if (side !== "auto" || fps !== "auto") {
        const ok = an.cells.filter((x) => (side === "auto" || x.side === +side) && (fps === "auto" || x.fps === +fps) && x.status !== "over" && x.status !== "unavailable");
        c = ok.sort((x, y) => y.score - x.score)[0];
      }
      if (!c) throw new Error("No combination fits the size limit for this clip");
      const r = await create(an, { side: c.side, fps: c.fps, syncMs, still, normalize, gainDecibels, onProgress, signal });
      r.analysis = { auto: an.auto, cells: an.cells, ms: an.ms, captureFps: an.captureFps, captureSide: an.captureSide };
      return r;
    } finally {
      release(an);
    }
  }

  // Browser checks for the diagnostics.
  async function capabilities() {
    const out = { offscreenCanvas: typeof OffscreenCanvas !== "undefined", webCodecsAudio: typeof AudioEncoder !== "undefined" };
    try {
      const c = new OffscreenCanvas(4, 4);
      c.getContext("2d").fillRect(0, 0, 2, 2);
      const b = await c.convertToBlob({ type: "image/webp", quality: 0.5 });
      out.webpEncode = b.type;
    } catch (e) { out.webpEncode = "error: " + e.message; }
    if (out.webCodecsAudio) {
      try { out.opus = (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 1, bitrate: 32000 })).supported; } catch (e) { out.opus = "error: " + e.message; }
    }
    return out;
  }

  StickerMaker.convert = convert;
  StickerMaker.probeVideo = probeVideo;
  StickerMaker.probeAudio = probeAudio;
  StickerMaker.probeImage = probeImage;
  StickerMaker.probeAnimation = probeAnimation;
  StickerMaker.openAnimationDecoder = openDecoder;
  StickerMaker.isAnimationFile = isAnimationFile;
  StickerMaker.capabilities = capabilities;
  StickerMaker.analyze = analyze;
  StickerMaker.retagWebp = retagWebp;
  StickerMaker.create = create;
  StickerMaker.release = release;
  StickerMaker.limits = { SIDE, MAX_STICKER_BYTES, MAX_SILENT_ANIMATED_BYTES, MAX_SILENT_STILL_BYTES, MAX_SILENT_DURATION, MAX_AUDIO_BYTES, SIDES, FPS_LIST, stickerByteLimit };
  StickerMaker._internals = { buildOggOpus, buildAnimatedWebp, buildStillWebp, fitTimeline, exifWhatsApp, readChunks, plan, sha256b64, score };
})();
