// Bridge (extension isolated world):
// - stores the log in chrome.storage.local (survives reloads, shown on the log page);
// - forwards the "open panel" command (extension button) to the page and notifies the background.
(() => {
  const MAX_ENTRIES = 5000;
  let queue = [];
  let timer = null;
  let writing = Promise.resolve();

  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    const batch = queue;
    queue = [];
    if (!batch.length) return writing;
    writing = writing.then(() => new Promise((resolve) => {
      chrome.storage.local.get({ log: [] }, (res) => {
        let log = (res.log || []).concat(batch);
        if (log.length > MAX_ENTRIES) log = log.slice(log.length - MAX_ENTRIES);
        chrome.storage.local.set({ log }, resolve);
      });
    }));
    return writing;
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || typeof d !== "object") return;
    if (d.__stickerMaker === "log" && d.entry) {
      queue.push(d.entry);
      if (!timer) timer = setTimeout(flush, 400);
    } else if (d.__stickerMaker === "getLog") {
      flush().then(() => {
        chrome.storage.local.get({ log: [] }, (res) => {
          window.postMessage({ __stickerMaker: "logResponse", reqId: d.reqId, log: res.log || [] }, location.origin);
        });
      });
    } else if (d.__stickerMaker === "clearLog") {
      queue = [];
      writing = writing.then(() => new Promise((r) => chrome.storage.local.set({ log: [] }, r)));
    } else if (d.__stickerMaker === "openLog") {
      chrome.runtime.sendMessage({ stickerMaker: "openLog" }).catch(() => {});
    } else if (d.__stickerMaker === "uiReady") {
      chrome.runtime.sendMessage({ stickerMaker: "pageReady" }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.stickerMaker === "togglePanel") window.postMessage({ __stickerMaker: "togglePanel" }, location.origin);
  });

  window.addEventListener("pagehide", () => { flush(); });
})();
