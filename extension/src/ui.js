// Panel: Shadow DOM overlay opened with the extension button, holding the sticker form (ui-form.js).
// No innerHTML (WhatsApp Web enforces Trusted Types): the DOM is built with createElement.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});
  const ui = StickerMaker.ui;
  const { createElement, translate } = ui;
  const log = (level, event, data) => StickerMaker.log(level, event, data);

  const MAXIMUM_LOG_LINES = 200;
  const LOG_PREVIEW_CHARACTERS = 260;
  const INITIAL_LOG_LINES = 30;
  const FILES_TRANSFER_TYPE = "Files";
  const EXTENSION_NAME = "WhatsApp Sticker Maker";

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }
  .overlay { position: fixed; inset: 0; z-index: 2147483001; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; }
  .panel { --bg:#ffffff; --fg:#111b21; --muted:#667781; --card:#f0f2f5; --line:#d1d7db; --accent:#00a884; --accent-fg:#fff;
           --ok:#25d366; --ok-bg:rgba(37,211,102,.18); --warn:#d29a00; --warn-bg:rgba(240,180,0,.2); --no:#8696a0; --err:#d13b3b;
           width: min(680px, 96vw); max-height: 94vh; overflow: auto; background: var(--bg); color: var(--fg);
           border-radius: 14px; padding: 18px 20px 14px; box-shadow: 0 12px 48px rgba(0,0,0,.45); font-size: 14px; }
  .panel.dark { --bg:#111b21; --fg:#e9edef; --muted:#8696a0; --card:#202c33; --line:#2a3942; --ok-bg:rgba(37,211,102,.22); --warn-bg:rgba(240,180,0,.22); }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .header-text { display: flex; flex-direction: column; gap: 4px; }
  h2 { margin: 0 0 4px; font-size: 19px; line-height: 1.2; }
  .muted { color: var(--muted); font-size: 12px; }
  .error-text { color: var(--err); font-size: 12.5px; font-weight: 600; }
  .note { color: var(--warn); font-size: 12.5px; }
  .header-text .subtitle { font-size: 13px; }
  .drop-hint { margin-top: 2px; }
  .sound-options { display: flex; flex-direction: column; gap: 8px; margin: 2px 0 6px; }
  .sound-options label { display: flex; gap: 8px; align-items: center; cursor: pointer; }
  .sound-options label.disabled { opacity: .5; cursor: default; }
  .sound-other, .sound-volume { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
  .drop-notice { margin: 6px 2px 0; min-height: 0; }
  section { background: var(--card); border-radius: 10px; padding: 12px 14px; margin: 10px 0; outline: 2px dashed transparent; outline-offset: -2px; }
  section.off { opacity: .45; pointer-events: none; }
  section.drop-target { outline-color: var(--accent); }
  h3 { margin: 0 0 8px; font-size: 14px; display: flex; align-items: center; gap: 8px; }
  h3 .n { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; background: var(--accent); color: var(--accent-fg); align-items: center; justify-content: center; font-size: 12px; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  .grow { flex: 1; }
  button { font: inherit; cursor: pointer; }
  button:disabled { opacity: .45; cursor: default; }
  .act { padding: 8px 16px; border-radius: 18px; border: none; background: var(--accent); color: var(--accent-fg); font-weight: 600; }
  .sec { padding: 5px 11px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); font-size: 12.5px; }
  .sec.on { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  .sec.paired { padding: 7px 16px; border-radius: 18px; font-size: 14px; }  /* same height as an .act button beside it */
  .icon { width: 28px; padding: 4px 0; text-align: center; }
  .icon.lock { width: 34px; }
  .close { background: none; border: none; font-size: 22px; color: var(--muted); line-height: 1; }
  input[type=text] { width: 200px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); font: inherit; }
  .meta { display: grid; grid-template-columns: auto 1fr; gap: 8px 10px; align-items: center; margin: 10px 0 12px; }
  input[type=number] { width: 78px; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); font: inherit; }
  select { padding: 4px 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); font: inherit; max-width: 100%; }
  label.chk { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; }
  .track { position: relative; height: 34px; margin: 12px 16px 6px; background: var(--line); border-radius: 6px; cursor: pointer; touch-action: none; user-select: none; }
  .track.audio { height: 48px; }
  .track canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .track .sel { position: absolute; top: 0; bottom: 0; background: rgba(0,168,132,.35); border-top: 2px solid var(--accent); border-bottom: 2px solid var(--accent); cursor: grab; }
  .track .handle { position: absolute; top: -5px; bottom: -5px; width: 12px; background: var(--accent); cursor: ew-resize; }
  .track .handle.start { margin-left: -12px; border-radius: 4px 0 0 4px; }
  .track .handle.end { margin-left: 0; border-radius: 0 4px 4px 0; }
  .track .handle::after { content: ""; position: absolute; left: 4px; top: 10px; bottom: 10px; width: 3px; border-left: 1px solid rgba(255,255,255,.8); border-right: 1px solid rgba(255,255,255,.8); }
  .track .ph { position: absolute; top: -8px; bottom: -8px; width: 2px; margin-left: -1px; background: var(--fg); pointer-events: none; }
  .times { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin: 0 16px; }
  .trim { display: grid; grid-template-columns: auto auto 1fr; gap: 6px 10px; align-items: center; }
  .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 16px; overflow: hidden; }
  .seg button { border: none; padding: 5px 10px; background: var(--bg); color: var(--fg); font-size: 12.5px; }
  .seg button.on { background: var(--accent); color: var(--accent-fg); }
  .seg.presets { justify-self: start; }
  .summary { background: var(--bg); border-radius: 8px; padding: 8px 10px; margin: 6px 0; font-size: 13px; }
  table.grid { border-collapse: separate; border-spacing: 3px; margin: 6px 0; font-size: 11.5px; }
  table.grid th { color: var(--muted); font-weight: 600; padding: 2px 4px; text-align: center; }
  table.grid th.side { text-align: right; }
  table.grid td button { width: 52px; padding: 5px 0; border-radius: 6px; border: 1px solid transparent; font-size: 11.5px; background: transparent; color: var(--no); }
  table.grid td button.fits { background: var(--ok-bg); color: var(--fg); }
  table.grid td button.lower { background: var(--warn-bg); color: var(--fg); }
  table.grid td button.over, table.grid td button.unavailable { cursor: default; opacity: .6; }
  table.grid td button.sel { border-color: var(--fg); font-weight: 700; }
  .legend { display: flex; gap: 6px 12px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted); margin-top: 8px; }
  .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -2px; margin-right: 4px; }
  .stale { color: var(--warn); font-size: 12.5px; font-weight: 600; }
  .bar { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin-top: 8px; }
  .bar > div { height: 100%; width: 0; background: var(--accent); transition: width .2s; }
  .status { font-size: 13px; margin: 6px 0 0; min-height: 18px; }
  .status.err { color: var(--err); font-weight: 600; }
  .status:empty { min-height: 0; margin: 0; }
  .result { display: grid; grid-template-columns: 224px 1fr; gap: 16px; align-items: start; margin-top: 10px; }
  .result-media { display: flex; flex-direction: column; gap: 6px; width: 224px; }
  .sticker-frame { width: 224px; height: 224px; border-radius: 12px; border: 1px solid var(--line); overflow: hidden; cursor: pointer;
                   background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 50% / 18px 18px; }
  .sticker-frame.static { cursor: default; }
  .sticker-frame:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .sticker-frame canvas { width: 100%; height: 100%; object-fit: contain; display: block; }
  .preview-controls { display: flex; align-items: center; gap: 8px; }
  .preview-play { flex: none; }
  .preview-seek { flex: 1; min-width: 0; accent-color: var(--accent); }
  .preview-time { flex: none; font-variant-numeric: tabular-nums; }
  .result-side { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; align-content: start; }
  .info-block h4 { margin: 0 0 8px; font-size: 13px; }
  .result-info { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; font-size: 12.5px; }
  .result-info dt { color: var(--muted); }
  .result-info dd { margin: 0; }
  .act.done { background: var(--ok); }
  @media (max-width: 560px) { .result { grid-template-columns: 1fr; } }
  details { margin-top: 8px; }
  summary { cursor: pointer; color: var(--muted); font-size: 12.5px; }
  .logbox { max-height: 150px; overflow: auto; font: 11px/1.35 ui-monospace, Consolas, monospace; background: var(--bg); padding: 6px 8px; border-radius: 6px; white-space: pre-wrap; margin-top: 6px; }
  .logbox .e { color: var(--err); } .logbox .w { color: var(--warn); }
  ` + StickerMaker.cropper.STYLES;

  function attachStyles(root) {

    try {

      const sheet = new CSSStyleSheet();

      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];

    } catch (error) {

      log("warn", "ui:styles-fallback", error);
      root.append(createElement("style", { textContent: CSS }));

    }

  }

  async function saveLog() {

    const stored = await StickerMaker.getStoredLog();
    const entries = stored && stored.length ? stored : StickerMaker.entries;
    const content = JSON.stringify({ exported: new Date().toISOString(), version: StickerMaker.VERSION, ua: navigator.userAgent, entries }, null, 1);
    const blob = new Blob([content], { type: "application/json" });
    const name = "sticker-maker-log-" + new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + ".json";

    if (window.showSaveFilePicker) {

      try {

        const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: translate("tools.jsonLog"), accept: { "application/json": [".json"] } }] });
        const writable = await handle.createWritable();

        await writable.write(blob);
        await writable.close();
        log("info", "log:saved", { name: handle.name, entries: entries.length });

        return;

      } catch (error) {

        if (error && error.name === "AbortError") return;

        log("warn", "log:picker-failed", error);

      }

    }

    ui.download(blob, name);
    log("info", "log:downloaded", { name, entries: entries.length });

  }

  StickerMaker.saveLog = saveLog;

  const isDark = () => {

    try {

      return document.body.classList.contains("dark") || document.documentElement.classList.contains("dark") || matchMedia("(prefers-color-scheme: dark)").matches;

    } catch (error) {

      return false;

    }

  };

  // Shared panel state: only one operation at a time across the whole panel.
  function createContext() {

    const context = {
      busy: false,
      operation: null,
      controller: null,
      forms: [],
      playback: ui.createPlaybackCoordinator(),
      isBusy: () => context.busy,
      currentOperation: () => context.operation,
      abort: () => context.controller && context.controller.abort(),
    };

    const setBusy = (busy, operation) => {

      context.busy = busy;
      context.operation = busy ? operation : null;
      context.forms.forEach((form) => form.refresh());

    };

    context.run = async (name, task) => {

      const controller = new AbortController();

      context.controller = controller;
      setBusy(true, name);

      try {

        return await StickerMaker.run(name, () => task(controller.signal));

      } finally {

        context.controller = null;
        setBusy(false);

      }

    };

    return context;

  }

  // ============================================================ dropped and pasted files
  // A file dropped on a section goes to that section's picker when it accepts it; anywhere else (or pasted),
  // the form decides: media first, then the sound file.
  function createFileRouter({ context, form, notice }) {

    function zoneFor(path) {

      return path.find((node) => form.dropZones.has(node)) || null;

    }

    function route(file, zone) {

      notice.textContent = "";

      if (context.busy) {

        notice.textContent = translate("panel.dropBusy");

        return;

      }

      if (!form.route(file, zone)) {

        notice.textContent = translate("panel.dropUnsupported", { name: file.name });

        return;

      }

      log("info", "ui:file-dropped", { type: file.type, bytes: file.size });

    }

    let highlighted = null;

    function highlight(zone) {

      if (highlighted === zone) return;

      if (highlighted) highlighted.classList.remove("drop-target");

      highlighted = zone;

      if (zone) zone.classList.add("drop-target");

    }

    const carriesFiles = (event) => !!event.dataTransfer && Array.from(event.dataTransfer.types || []).includes(FILES_TRANSFER_TYPE);

    return {

      bind(overlay) {

        overlay.addEventListener("dragover", (event) => {

          if (!carriesFiles(event)) return;

          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          highlight(zoneFor(event.composedPath()));

        });
        overlay.addEventListener("dragleave", (event) => {

          if (event.target === overlay) highlight(null);

        });
        overlay.addEventListener("drop", (event) => {

          if (!carriesFiles(event)) return;

          event.preventDefault();

          const zone = zoneFor(event.composedPath());
          const files = StickerMaker.files.filesFromTransfer(event.dataTransfer);

          highlight(null);

          if (files.length) route(files[0], zone);

        });

      },

      handlePaste(event) {

        const files = StickerMaker.files.filesFromTransfer(event.clipboardData);

        if (!files.length) return false;

        event.preventDefault();
        event.stopPropagation();
        route(files[0], null);

        return true;

      },

    };

  }

  function mount() {

    if (document.getElementById("sticker-maker-root")) return;

    const host = createElement("div", { id: "sticker-maker-root", lang: StickerMaker.language === "pt" ? "pt-BR" : "en" });

    document.body.append(host);

    const root = host.attachShadow({ mode: "open" });

    attachStyles(root);

    const context = createContext();
    const form = ui.createStickerForm(context);

    context.forms = [form];

    const logBox = createElement("div", { class: "logbox" });
    const tools = createElement("details", null, createElement("summary", null, translate("tools.summary")),
      createElement("div", { class: "row" },
        createElement("button", { class: "sec", textContent: translate("tools.diagnostics"), onclick: () => StickerMaker.wa.diagnose().catch((error) => log("error", "diagnostics:error", error)) }),
        createElement("button", { class: "sec", textContent: translate("tools.saveLog"), onclick: () => saveLog().catch((error) => log("error", "log:error", error)) }),
        createElement("button", { class: "sec", textContent: translate("tools.viewLog"), onclick: () => window.postMessage({ __stickerMaker: "openLog" }, location.origin) })),
      logBox);
    const dropNotice = createElement("div", { class: "error-text drop-notice", role: "status" });
    const closeButton = createElement("button", { class: "close", title: translate("panel.close"), "aria-label": translate("panel.close"), textContent: "×" });
    const panel = createElement("div", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": EXTENSION_NAME, tabIndex: -1 },
      createElement("header", null,
        createElement("div", { class: "header-text" },
          createElement("h2", null, EXTENSION_NAME),
          createElement("div", { class: "muted subtitle" }, translate("panel.subtitle"))),
        closeButton),
      dropNotice,
      form.element, tools);
    const overlay = createElement("div", { class: "overlay", style: "display:none" }, panel);
    const router = createFileRouter({ context, form, notice: dropNotice });

    root.append(overlay);
    router.bind(overlay);

    const showEntry = (entry) => {

      const level = entry.level === "error" ? "e" : entry.level === "warn" ? "w" : "";

      logBox.append(createElement("div", { class: level },
        entry.ts.slice(11, 19) + " " + entry.event + (entry.data != null ? " " + JSON.stringify(entry.data).slice(0, LOG_PREVIEW_CHARACTERS) : "")));

      while (logBox.childNodes.length > MAXIMUM_LOG_LINES) logBox.firstChild.remove();

      logBox.scrollTop = logBox.scrollHeight;

    };

    StickerMaker.entries.slice(-INITIAL_LOG_LINES).forEach(showEntry);
    StickerMaker.onLog(showEntry);

    const isOpen = () => overlay.style.display !== "none";

    function open() {

      panel.classList.toggle("dark", isDark());
      overlay.style.display = "";
      form.creator.loadMetadata();
      form.refresh();
      panel.focus();
      log("info", "ui:open", null);

    }

    function close(force) {

      if (context.busy && force !== true) return;

      context.playback.stopAll();
      form.stop();
      dropNotice.textContent = "";
      overlay.style.display = "none";

    }

    // The panel stays open after sending unless the Forward dialog has to show on top of WhatsApp.
    form.creator.onSent = ({ openForward }) => {

      if (openForward) close(true);

    };

    const toggle = () => (isOpen() ? close() : open());

    window.addEventListener("message", (event) => {

      if (event.source === window && event.data && event.data.__stickerMaker === "togglePanel") toggle();

    });
    window.addEventListener("paste", (event) => {

      if (isOpen()) router.handlePaste(event);

    }, true);
    window.addEventListener("keydown", (event) => {

      if (!isOpen() || event.key !== "Escape") return;

      event.stopPropagation();
      close();

    }, true);

    StickerMaker.togglePanel = toggle;
    closeButton.addEventListener("click", () => close());

    // Closes only when the whole click happened on the backdrop (not a drag that ended there).
    let pressedOnBackdrop = false;

    overlay.addEventListener("pointerdown", (event) => { pressedOnBackdrop = event.target === overlay; });
    overlay.addEventListener("click", (event) => {

      if (pressedOnBackdrop && event.target === overlay) close();

    });

    form.refresh();
    log("info", "ui:mounted", null);
    window.postMessage({ __stickerMaker: "uiReady" }, location.origin);

  }

  StickerMaker.mountUI = mount;

})();
