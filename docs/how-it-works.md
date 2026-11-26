# How It Works

Technical notes gathered from real stickers and from WhatsApp Web's code (November 2026). WhatsApp may change any of these details.

## Stickers

A WhatsApp sticker is a 512 × 512 WebP image, either still or animated, sent as a `sticker` message.

- **EXIF metadata**: a big-endian TIFF block with a single `0x5741` ("WA") tag holding a JSON object with `sticker-pack-id`, `sticker-pack-name` (pack), `sticker-pack-publisher` (author) and `emojis`. Stickers with the same pack and author share the pack id, so WhatsApp groups them.
- **Server limit**: WhatsApp's server rejects stickers heavier than about 1 MB (HTTP 413).
- **Official sticker guide**: still stickers up to 100 KB, animated stickers up to 500 KB and 10 s, every frame lasting at least 8 ms. The extension applies these limits to stickers without audio, so every client shows and animates them.

## Stickers with Audio

A sticker with audio is **two separate files** in a single message:

1. the `.webp` sticker, uploaded as `sticker`;
2. an Ogg/Opus (or M4A) audio clip, uploaded as `audio`, like a voice note.

The `.webp` **doesn't contain the audio**. Its EXIF JSON only carries a `"sound-sha256"` key: the base64 SHA-256 of the unencrypted audio. The real link between the two files lives in the message.

### Message structure (protobuf)

```text
Message {
  audioStickerMessage (134): FutureProofMessage {
    message (1): Message {
      stickerMessage (26): StickerMessage {
        url, fileSha256, fileEncSha256, mediaKey, mimetype = "image/webp",
        height, width, directPath, fileLength, mediaKeyTimestamp, isAnimated, emojis, …
        audioMessage (26): AudioMessage {            // oneof "audio"
          url, directPath, mediaKey, mediaKeyTimestamp,
          fileSha256, fileEncSha256, fileLength,
          seconds, mimetype = "audio/ogg; codecs=opus"
        }
      }
    }
  }
}
```

- WhatsApp Web builds `{stickerMessage: {…, audioMessage}}` and wraps it in `audioStickerMessage` only when there is audio.
- It is sent with `<message type="media">` and `<enc mediatype="sticker">`.
- On receipt, the audio is dropped if `mediaKey`, `fileSha256` or `fileEncSha256` aren't 32 bytes long, if `directPath`/`url` is missing, or if the `mimetype` isn't valid.

### Audio

| Aspect | Value |
| ------ | ----- |
| Accepted formats | `audio/ogg; codecs=opus`, `audio/mp4`, `audio/m4a`, `audio/x-m4a` |
| Maximum size | 1,000,000 bytes (WhatsApp Web doesn't play larger clips) |
| Upload type | `audio` ("WhatsApp Audio Keys") |
| Usual format | Opus mono, 48 kHz, about 32 kbps |

### Duration

WhatsApp doesn't require the audio and the animation to last the same; it checks neither when sending nor when receiving. When the sticker is tapped, WhatsApp Web plays the animation once and the audio once, each on its own. In the real stickers observed, both last the same. With different durations, the phone test looped the audio; the sticker can't control that.

All real stickers with audio observed are animated. A still sticker with audio is valid for the protocol, but it isn't confirmed that clients play it.

### Account options

WhatsApp enables the feature per account with these options (AB props):

- `sound_stickers_consumption_enabled`
- `sound_stickers_creation_enabled`
- `sound_stickers_audio_playing_enabled`

When creation isn't enabled, WhatsApp Web drops the audio when sending. The extension enables the three options **only in your browser**, and only for stickers with audio.

## What the Extension Does

The conversion runs entirely in the browser, independent of WhatsApp; only sending uses WhatsApp Web's internal modules.

1. **Sources**: the image can be a video (`<video>`), a GIF, animated WebP or APNG (WebCodecs' `ImageDecoder`) or a still image. The audio can be none, the video's own audio, or another audio or video file with its own clip.
2. **Clip and crop**: the timeline counts from the first real frame (some trimmed videos have timestamps starting at, for example, 130 s). The crop is a normalized rectangle of the source, fitted into the 512 px square with transparent bands.
3. **Speed**: video and GIF clips play at 0.25× to 4×. Frames are sampled at the sped-up source times, and the video's own audio is time-stretched with WSOLA so it keeps its pitch.
4. **Analysis** (`analyze`):
   - Captures the clip once, frame by frame, taking each frame in the middle of its interval (seeking exactly onto a frame boundary sometimes returns the previous frame).
   - Keeps a 32 × 32 fingerprint of each frame to detect repeated ones.
   - Encodes a sample of frames at each resolution, in parallel, and estimates the size of every resolution × fps combination against the applicable limit. Estimates are usually within ±5 %.
5. **Creation** (`create`):
   - With audio: decodes it with WebAudio, mixes it to mono at 48 kHz, applies the speed, the optional loudness normalization (peaks capped at −1 dBFS) and gain, encodes it to Opus with WebCodecs and wraps it in Ogg. A separate audio clip gets 8 ms fades at its edges to avoid clicks.
   - Encodes the frames to WebP with the browser's canvas and assembles the animated WebP, merging repeated frames and lowering the quality only when needed to fit the limit.
6. **Sending**: with audio, uploads it (`encryptAndUpload`) and sends the sticker with `stickerAudio` (`MediaPrep.sendToChat`); without audio, sends the sticker alone. Optionally opens the native **Forward** dialog.
