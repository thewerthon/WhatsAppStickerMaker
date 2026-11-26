# WhatsAppStickerMaker

A Chromium extension (Chrome, Edge, Brave) that turns videos, GIFs, and images into WhatsApp stickers, with or without audio, and sends them from WhatsApp Web. Everything is processed locally in the browser.

## Features

The panel opens inside WhatsApp Web and walks through a single flow: media, clip, audio, format, sticker, and sending.

- **Any media**: videos, animated GIFs (also animated WebP and APNG), and still images, detected automatically.
- **Clip and crop**: a timeline with handles, editable start, end, and duration (with a lock), and a crop box with aspect presets (original, 1:1, 4:3, 3:4, 16:9, 9:16, free).
- **Speed**: 0.25× to 4×, linked to a final duration; the video's own audio keeps its pitch.
- **Audio**: none, the video's own audio, or another audio file with its own clip, plus loudness normalization, gain, and a sync offset.
- **Size estimates**: a resolution × fps grid with the estimated size of each combination, within WhatsApp's limits.
- **Preview and sending**: plays the sticker with its audio, then sends it to yourself or to the open chat, optionally opening the Forward dialog.
- **Interface language**: English, or Brazilian Portuguese when the browser is in Portuguese.

Stickers without audio follow WhatsApp's official sticker guide (still up to 100 KB, animated up to 500 KB and 10 s); stickers with audio can weigh up to 1 MB. See [How It Works](docs/how-it-works.md) for the technical details.

## Installation

The extension isn't published in a store; it is loaded unpacked.

1. Download the `.zip` from the [latest release](../../releases/latest) and extract it to a permanent folder.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
4. Open or reload [WhatsApp Web](https://web.whatsapp.com) and click the extension icon.

To run it from a clone of this repository instead, select its `extension` folder in step 3.

> [!NOTE]
> This is an unofficial extension. It relies on WhatsApp Web's internal modules, which may change at any time.

## Folder Structure

The repository separates the extension itself from development tools and documentation.

- **`extension/`**: the unpacked extension (manifest, icons, locales, log page, background worker).
- **`extension/src/`**: content scripts loaded into WhatsApp Web, in manifest order: pure modules (framing, timeline, loudness, time-stretching), the conversion engine, the WhatsApp integration, and the panel UI.
- **`dev/`**: test pages, unit tests, and a sync calibration video (see [dev/README.md](dev/README.md)).
- **`docs/`**: technical documentation.

## Development

Unit tests cover the pure modules and run on Node.js 20 or later, with no dependencies:

```sh
node --test dev/tests/
```

## Credits

Based on [WA-audio-stickers](https://github.com/Shirtep/WA-audio-stickers) by Shirtep, which created the media conversion (WebCodecs, WebP and Ogg/Opus muxing) and the WhatsApp Web integration, and on its English, privacy-hardened edition [WA-audio-stickers-en](https://github.com/vish-4-1/WA-audio-stickers-en) by vish-4-1.

## License

Non-commercial use only, under the [PolyForm Noncommercial 1.0.0](LICENSE.md) license inherited from the original project.
