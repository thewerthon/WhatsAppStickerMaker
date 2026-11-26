// File type matching against an <input accept> list, used to route dropped or pasted files.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const WILDCARD_SUFFIX = "/*";

  /** Returns whether a file matches an accept list such as "video/*,image/gif,.mp4". */
  function acceptsFile(acceptList, file) {

    const type = (file.type || "").toLowerCase();
    const name = (file.name || "").toLowerCase();
    const tokens = acceptList.split(",").map((token) => token.trim().toLowerCase()).filter(Boolean);

    return tokens.some((token) => matchesToken(token, type, name));

  }

  function matchesToken(token, type, name) {

    if (token.startsWith(".")) return name.endsWith(token);
    if (token.endsWith(WILDCARD_SUFFIX)) return type.startsWith(token.slice(0, -1));

    return type === token;

  }

  /** Returns the files carried by a drop or paste event (empty when there are none). */
  function filesFromTransfer(transfer) {

    if (!transfer || !transfer.files) return [];

    return Array.from(transfer.files);

  }

  StickerMaker.files = { acceptsFile, filesFromTransfer };

})();
