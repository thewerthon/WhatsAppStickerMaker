// Startup: mounts the panel and waits for WhatsApp Web to finish loading.
(() => {
  const StickerMaker = window.StickerMaker;
  if (!StickerMaker || StickerMaker._started) return;
  StickerMaker._started = true;

  async function waitForWA(maxMs = 180000) {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      try {
        if (StickerMaker.wa.hasLoader()) {
          const CC = StickerMaker.wa.ns("WAWebChatCollection");
          if (CC && CC.ChatCollection) return Date.now() - t0;
        }
      } catch (e) { /* still loading */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("WhatsApp Web did not finish loading within 3 minutes (logged out or code changed?)");
  }

  (async () => {
    try {
      StickerMaker.mountUI(); // mounted even before WhatsApp is ready, so the log can still be saved
    } catch (e) {
      StickerMaker.error("ui:mount-error", e);
    }
    try {
      const ms = await waitForWA();
      StickerMaker.info("wa:ready", { ms });
      // The account options (AB props) arrive a few seconds after the interface loads.
      await new Promise((r) => setTimeout(r, 8000));
      // await StickerMaker.wa.diagnose(); // Disabled automatic startup chat/module probe
    } catch (e) {
      StickerMaker.error("wa:not-ready", e);
    }
  })();
})();
