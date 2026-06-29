# Discord Compressor — Raycast Extension

Shrink videos and images below a target size (10 MB by default — Discord's
free-tier upload limit) directly from Raycast, then paste the result straight
into Discord with `Ctrl+V`. No browser-based converters, no uploading your
files to a random website.

## Features

- **Video & image compression** — two-pass ffmpeg bitrate targeting for video,
  iterative quality/scale reduction for images.
- **Clipboard-first workflow** — compress one file and it's copied to your
  clipboard automatically; paste it anywhere, including directly into Discord.
- **Mute audio** — optional checkbox to strip the audio track from a video
  entirely, freeing up bitrate for video quality.
- **Self-cleaning temp output** — compressed files are written to your OS temp
  folder, not next to your originals, and anything older than 24h is swept on
  each run. Nothing piles up on disk.
- **Guided ffmpeg install** — if ffmpeg isn't found, the extension offers a
  one-click install via `winget` instead of failing silently.

## Does this require ffmpeg?

**Yes — but it's not bundled, and you don't have to install it by hand.**

This extension does **not** ship ffmpeg binaries inside the extension package
(that would mean tracking a large, platform-specific, license-encumbered
binary in this repo, which is bad practice for a small open-source tool).
Instead:

- On first run, it checks if `ffmpeg`/`ffprobe` are already on your system
  (checks `PATH`, common install folders, and your winget package cache).
- If not found, it shows a screen with an **"Install ffmpeg"** button that
  runs `winget install --id Gyan.FFmpeg -e` for you (Windows' built-in package
  manager — no extra trust beyond what `winget` itself requires).
- Prefer to do it yourself? Run that same command in a terminal, then re-open
  the extension.

This is Windows-only for now (uses `winget` and Windows-style paths).

## Installing

1. Clone this repo.
2. `npm install`
3. `npx ray develop` — this loads the extension into your local Raycast and
   hot-reloads on save.
4. Open Raycast and search for **"Compress for Discord"**.

To install it permanently (not tied to a dev session):

```
npx ray build
```

Then use Raycast's "Import Extension" / install flow on the built output.

## How it works

- `src/compress.tsx` — the Raycast UI: a form (pick files, set target size,
  optional mute) and a results list with per-file progress and clipboard/open
  actions.
- `src/compressor.ts` — compression logic: two-pass video encode sized to hit
  the target bitrate, iterative image quality/scale reduction, and temp-file
  cleanup.
- `src/ffmpeg.ts` — locates `ffmpeg`/`ffprobe` on the system, and can trigger
  a `winget` install if missing.

Compressed files land in `%TEMP%\discord-compressor\` and are deleted
automatically after 24 hours.

## License

MIT
