// Shared pieces of the panel: formatting, local preferences, downloads, sections and file pickers.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const { createElement } = StickerMaker.dom;
  const translate = StickerMaker.t;

  const MINUTE = 60;
  const MEGABYTE = 1e6;
  const KILOBYTE = 1000;
  const DOWNLOAD_URL_LIFETIME_MS = 2000;
  const LOCALES = { pt: "pt-BR", en: "en-US" };

  const twoDecimals = new Intl.NumberFormat(LOCALES[StickerMaker.language] || LOCALES.en, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const oneDecimal = new Intl.NumberFormat(LOCALES[StickerMaker.language] || LOCALES.en, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const upToTwoDecimals = new Intl.NumberFormat(LOCALES[StickerMaker.language] || LOCALES.en, { maximumFractionDigits: 2 });

  /** Formats seconds as "1.50 s" or "1:05.20", using the interface locale. */
  function formatTime(seconds) {

    if (seconds < MINUTE) return twoDecimals.format(seconds) + " s";

    const minutes = Math.floor(seconds / MINUTE);
    const rest = twoDecimals.format(seconds % MINUTE).padStart(5, "0");

    return minutes + ":" + rest;

  }

  /** Formats a byte count as KB or MB, using the interface locale. */
  function formatBytes(bytes) {

    if (bytes >= MEGABYTE) return twoDecimals.format(bytes / MEGABYTE) + " MB";

    return Math.round(bytes / KILOBYTE) + " KB";

  }

  /** Formats a number with one decimal place, using the interface locale. */
  function formatDecimal(value) {

    return oneDecimal.format(value);

  }

  /** Formats a playback speed as "1.5×", using the interface locale. */
  function formatSpeed(speed) {

    return upToTwoDecimals.format(speed) + "×";

  }

  /** Small JSON wrapper over localStorage that never throws. */
  const store = {

    get(key, fallback) {

      try {

        const value = localStorage.getItem(key);

        return value == null ? fallback : JSON.parse(value);

      } catch (error) {

        return fallback;

      }

    },

    set(key, value) {

      try {

        localStorage.setItem(key, JSON.stringify(value));

      } catch (error) {

        // Storage unavailable: the preference just won't be remembered.

      }

    },

  };

  /** Saves a blob through a temporary link. */
  function download(blob, name) {

    const link = createElement("a", { href: URL.createObjectURL(blob), download: name });

    document.body.append(link);
    link.click();
    setTimeout(() => {

      URL.revokeObjectURL(link.href);
      link.remove();

    }, DOWNLOAD_URL_LIFETIME_MS);

  }

  /** Returns a file name without its extension, or a generic name. */
  function baseName(file) {

    return (file && file.name.replace(/\.[^.]+$/, "")) || "sticker";

  }

  /** Creates a numbered panel section, initially disabled. */
  function createSection(number, title, ...body) {

    return createElement("section", { class: "off" },
      createElement("h3", null, createElement("span", { class: "n" }, String(number)), title),
      ...body);

  }

  /** Creates a file picker (button + status text) that can also receive dropped or pasted files. */
  function createPicker({ label, accept, hint }) {

    const input = createElement("input", { type: "file", accept, style: "display:none" });
    const button = createElement("button", { class: "act", textContent: label, onclick: () => input.click() });
    const info = createElement("span", { class: "muted" }, hint);
    const handlers = [];
    const state = { loaded: false };
    const pick = (file) => handlers.forEach((handler) => handler(file));

    input.addEventListener("change", () => {

      const file = input.files && input.files[0];

      input.value = "";

      if (file) pick(file);

    });

    return {
      element: createElement("div", { class: "row" }, button, info, input),
      button,
      pick,
      onPick: (handler) => handlers.push(handler),
      accepts: (file) => StickerMaker.files.acceptsFile(accept, file),
      setInfo(text, isError = false) {

        info.textContent = text;
        info.className = isError ? "error-text" : "muted";

      },
      setLoaded: (loaded) => { state.loaded = loaded; },
      get loaded() { return state.loaded; },
    };

  }

  StickerMaker.ui = Object.assign(StickerMaker.ui || {}, {
    translate, createElement, formatTime, formatBytes, formatDecimal, formatSpeed, store, download, baseName, createSection, createPicker,
  });

})();
