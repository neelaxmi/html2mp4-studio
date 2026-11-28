# HTML2MP4 Studio

A local HTML animation renderer. It uses Puppeteer/Chromium to capture frames and FFmpeg to encode an H.264 MP4.

## Requirements

- Node.js 20 or newer
- npm
- A desktop OS supported by Puppeteer and the bundled `ffmpeg-static` binary

## Run locally

```bash
npm install
npm start
```

Open http://localhost:3000.

1. Upload a single `.html` file or a `.zip` containing an HTML project and its assets.
2. Check the browser preview.
3. Choose 24, 30 or 60 FPS and a duration.
4. Click **Render MP4** and wait for the progress indicator.
5. Download the MP4.

The renderer outputs H.264 MP4 at up to 1920×1080. Audio is not included in this first version.

## Deterministic animation API (recommended)

For frame-accurate results, expose these two functions on `window`:

```js
window.getInfo = () => ({
  fps: 30,
  numberOfFrames: 180,
  width: 1920,
  height: 1080
});

window.seekToFrame = (frameNumber) => {
  // Set every animated property to the exact state for this frame.
};
```

The renderer calls `seekToFrame(frameNumber)` for each frame. The `fps`, `numberOfFrames`, `width`, and `height` returned by `getInfo()` define the export. See [examples/deterministic/index.html](examples/deterministic/index.html).

## Ordinary HTML fallback

If the two functions are not present, the renderer captures the page for the duration selected in the UI. It seeks Web Animations API animations and HTML video elements to the corresponding timestamp when possible. This is best-effort: scripts driven by wall-clock timers, canvas loops, external media, and other nondeterministic effects may not be frame-accurate. Use the deterministic API for reliable output.

## Project layout

- `server.js` — upload API, preview hosting, render job queue and status API
- `renderer.js` — Puppeteer frame capture and FFmpeg encoding
- `public/` — web interface
- `examples/` — sample deterministic animation

## Current limitations

- One render runs at a time in this local MVP.
- Jobs are held in server memory; restarting the server clears job status.
- No audio mixing, timeline editor, cloud storage, or multi-user authentication yet.
- Keep uploaded projects self-contained; remote assets require an internet connection in Chromium.
- Large projects and long videos need sufficient RAM, disk space, and CPU.

Do not expose this development server directly to the public internet. Add authentication, upload scanning, resource limits, and isolated worker execution before public deployment.
