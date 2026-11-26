# WhatsAppStickerMaker

Chromium Manifest V3 extension that creates WhatsApp stickers (with or without audio) inside WhatsApp Web. No build step, no dependencies: plain JavaScript loaded as content scripts.

## Structure

- `extension/manifest.json` lists the content scripts in load order; every new file in `extension/src/` must be added there and to `dev/ui-test.html` (and `dev/harness.html` when the conversion depends on it).
- `extension/src/bridge.js` runs in the isolated world (storage and messages); everything else in `extension/src/` runs in the page's MAIN world.
- Each file is an IIFE that attaches its API to the global `StickerMaker` namespace (`globalThis.StickerMaker`). Pure modules (`framing`, `timeline`, `loudness`, `timestretch`, `concurrency`, `files`, `i18n`) have no DOM dependency and are unit-tested in Node.
- `convert.js` is the conversion engine (`analyze` then `create`); `wa.js` is the only file that touches WhatsApp Web's internal modules.
- The panel UI is split by responsibility: `ui.js` (panel shell, file routing), `ui-form.js` (the sticker flow), `ui-trimmer.js`, `ui-sound.js`, `ui-format.js`, `ui-create.js`, with shared helpers in `ui-common.js` and `dom.js`.
- `extension/log.html` is the options page that shows the stored log; `extension/background.js` handles the toolbar button.

## Conventions

- WhatsApp Web enforces Trusted Types: never use `innerHTML`; build the DOM with `StickerMaker.dom.createElement`.
- Every user-visible string goes through `StickerMaker.t(key, params)` with entries in both `en` and `pt` in `i18n.js`; `dev/tests/i18n.test.js` checks key and placeholder parity and that every used key exists.
- Preferences live in `localStorage` under keys prefixed with `sticker-maker-`; page/extension messages use the `__stickerMaker` key.
- Code, comments, log event names, and documentation are in English.

## Testing

- `node --test dev/tests/` runs the unit tests.
- Browser checks: serve the repository root (`python -m http.server 8765`) and open `dev/ui-test.html` (panel) or `dev/harness.html` (conversion).
