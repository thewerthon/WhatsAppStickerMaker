// Event and error log (runs in the page world).
// Each entry is kept in memory and sent to bridge.js, which persists it in chrome.storage.
(() => {
  const StickerMaker = (window.StickerMaker = window.StickerMaker || {});
  if (StickerMaker.log) return;

  StickerMaker.VERSION = "1.0.0";
  StickerMaker.sessionId = Math.random().toString(36).slice(2, 10);
  StickerMaker.entries = [];
  StickerMaker.activeRun = null; // id of the running operation (create/send)
  const MAX_MEM = 3000;
  const listeners = new Set();

  function maskIds(s) {
    // Hides long numbers (phone numbers, group ids), keeping the last 3 digits.
    return s.replace(/\d{7,}/g, (m) => "…" + m.slice(-3));
  }

  function sanitize(value, depth = 0) {
    if (value == null) return value;
    if (depth > 4) return "[maximum depth]";
    if (value instanceof Error || (value && typeof value === "object" && "stack" in value && "message" in value)) {
      return { name: value.name, message: maskIds(String(value.message)), stack: maskIds(String(value.stack || "")).slice(0, 4000) };
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) return { blob: true, size: value.size, type: value.type };
    if (value instanceof ArrayBuffer) return { arrayBuffer: value.byteLength };
    if (ArrayBuffer.isView(value)) return { bytes: value.byteLength };
    if (typeof value === "string") return maskIds(value.length > 3000 ? value.slice(0, 3000) + "…" : value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "bigint") return String(value);
    if (typeof value === "function") return "[function " + (value.name || "anonymous") + "]";
    if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitize(v, depth + 1));
    if (typeof value === "object") {
      const out = {};
      let n = 0;
      for (const k of Object.keys(value)) {
        if (n++ > 60) { out["…"] = "more keys omitted"; break; }
        try { out[k] = sanitize(value[k], depth + 1); } catch (e) { out[k] = "[unreadable]"; }
      }
      return out;
    }
    return String(value);
  }

  function log(level, event, data) {
    // Logging is turned off in this build for privacy: nothing is kept, stored or shown.
    return null;
    const entry = {
      ts: new Date().toISOString(),
      level,
      event,
      run: StickerMaker.activeRun,
      session: StickerMaker.sessionId,
      data: sanitize(data),
    };
    StickerMaker.entries.push(entry);
    if (StickerMaker.entries.length > MAX_MEM) StickerMaker.entries.splice(0, StickerMaker.entries.length - MAX_MEM);
    try { window.postMessage({ __stickerMaker: "log", entry }, location.origin); } catch (e) { /* no bridge */ }
    // console.debug only: console.warn/error would list the event on the chrome://extensions errors page
    // as if it were an extension failure. The level is kept in the log entry.
    console.debug("[StickerMaker]", level, event, entry.data ?? "");
    for (const l of listeners) { try { l(entry); } catch (e) { /* ignore */ } }
    return entry;
  }

  StickerMaker.log = log;
  StickerMaker.info = (event, data) => log("info", event, data);
  StickerMaker.warn = (event, data) => log("warn", event, data);
  StickerMaker.error = (event, data) => log("error", event, data);
  StickerMaker.onLog = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  StickerMaker.maskIds = maskIds;

  // Runs fn as an "operation" with its own id; logs its start, end, duration and error.
  StickerMaker.run = async function (name, fn) {
    const prev = StickerMaker.activeRun;
    const id = name + "-" + Date.now().toString(36);
    StickerMaker.activeRun = id;
    const t0 = performance.now();
    log("info", name + ":start", null);
    try {
      const r = await fn();
      log("info", name + ":end", { ms: Math.round(performance.now() - t0) });
      return r;
    } catch (err) {
      log("error", name + ":error", { ms: Math.round(performance.now() - t0), error: err });
      throw err;
    } finally {
      StickerMaker.activeRun = prev;
    }
  };

  // Global errors: logged when they come from the extension or happen during an operation.
  const EXT_MARK = "chrome-extension://";
  window.addEventListener("error", (ev) => {
    const stack = (ev.error && ev.error.stack) || "";
    const fromExt = (ev.filename || "").startsWith(EXT_MARK) || stack.includes(EXT_MARK);
    if (!fromExt && !StickerMaker.activeRun) return;
    log("error", fromExt ? "global-error-extension" : "global-error-page", {
      message: ev.message, file: ev.filename, line: ev.lineno, col: ev.colno, error: ev.error,
    });
  }, true);
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const stack = (r && r.stack) || "";
    const fromExt = stack.includes(EXT_MARK);
    if (!fromExt && !StickerMaker.activeRun) return;
    log("error", fromExt ? "rejected-promise-extension" : "rejected-promise-page", { reason: r });
  });

  // Requests the full persisted log (through the bridge). Resolves null when there is no answer.
  StickerMaker.getStoredLog = function () {
    return new Promise((resolve) => {
      const reqId = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => { window.removeEventListener("message", onMsg); resolve(null); }, 3000);
      function onMsg(ev) {
        const d = ev.data;
        if (ev.source !== window || !d || d.__stickerMaker !== "logResponse" || d.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(d.log || []);
      }
      window.addEventListener("message", onMsg);
      window.postMessage({ __stickerMaker: "getLog", reqId }, location.origin);
    });
  };

  log("info", "logger:ready", { version: StickerMaker.VERSION, url: location.href, ua: navigator.userAgent });
})();
