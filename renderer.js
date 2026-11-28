const path = require('path');
const fs = require('fs');
const { once } = require('events');

const ffmpegPath = require('ffmpeg-static');
const { spawn } = require('child_process');

async function writeChunk(stream, chunk) {
  if (!stream.write(chunk)) await once(stream, 'drain');
}

async function renderHtmlToMp4({ folder, htmlPath, outputPath, settings, onProgress }) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg binary is unavailable on this platform.');
  let browser;
  let ffmpeg;
  try {
    onProgress(1, 'Launching Chromium…');
    const isVercel = Boolean(process.env.VERCEL);
    const puppeteer = require(isVercel ? 'puppeteer-core' : 'puppeteer');
    const chromium = isVercel ? (await import('@sparticuz/chromium')).default : null;
    browser = await puppeteer.launch(isVercel ? {
      args: chromium.args,
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: chromium.headless
    } : {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--allow-file-access-from-files']
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    await page.setViewport({ width: settings.width, height: settings.height, deviceScaleFactor: 1 });
    const pageUrl = 'file://' + path.resolve(htmlPath);
    await page.goto(pageUrl, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    const info = await page.evaluate(() => {
      if (typeof window.getInfo === 'function') {
        const value = window.getInfo();
        return {
          fps: Number(value.fps),
          numberOfFrames: Number(value.numberOfFrames),
          width: Number(value.width || document.querySelector('#scene')?.offsetWidth || 1920),
          height: Number(value.height || document.querySelector('#scene')?.offsetHeight || 1080),
          deterministic: typeof window.seekToFrame === 'function'
        };
      }
      return { deterministic: false };
    });

    let fps = settings.fps;
    let frames = Math.round(settings.duration * fps);
    let width = settings.width;
    let height = settings.height;
    if (info.deterministic) {
      if (!(info.fps > 0 && info.numberOfFrames > 0 && info.width > 0 && info.height > 0)) {
        throw new Error('getInfo() must return valid fps, numberOfFrames, width and height values.');
      }
      fps = Math.min(60, Math.max(1, Math.round(info.fps)));
      frames = Math.min(Math.max(1, Math.floor(settings.duration * fps)), Math.floor(info.numberOfFrames));
      width = Math.min(1920, Math.max(2, Math.floor(info.width)));
      height = Math.min(1080, Math.max(2, Math.floor(info.height)));
    }
    width = Math.max(2, width - (width % 2));
    height = Math.max(2, height - (height % 2));
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    onProgress(3, info.deterministic ? 'Deterministic animation detected.' : 'Capturing browser animation…');

    ffmpeg = spawn(ffmpegPath, [
      '-y', '-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(fps), '-i', 'pipe:0',
      '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath
    ], { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffmpegError = '';
    ffmpeg.stderr.on('data', data => { ffmpegError += data.toString(); });
    const ffmpegDone = new Promise((resolve, reject) => {
      ffmpeg.on('error', reject);
      ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error('FFmpeg failed: ' + ffmpegError.slice(-1200))));
    });

    for (let frame = 0; frame < frames; frame++) {
      if (info.deterministic) {
        await page.evaluate(async frameNumber => {
          await window.seekToFrame(frameNumber);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, frame);
      } else {
        await page.evaluate(async ({ frameNumber, frameRate }) => {
          const time = frameNumber * 1000 / frameRate;
          for (const animation of document.getAnimations()) {
            try { animation.pause(); animation.currentTime = time; } catch (_) {}
          }
          for (const video of document.querySelectorAll('video')) {
            try { video.pause(); video.currentTime = time / 1000; } catch (_) {}
          }
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, { frameNumber: frame, frameRate: fps });
      }
      const png = await page.screenshot({ type: 'png' });
      await writeChunk(ffmpeg.stdin, png);
      if (frame % Math.max(1, Math.floor(frames / 100)) === 0) {
        const progress = 5 + Math.floor((frame / frames) * 90);
        onProgress(progress, 'Rendering frame ' + (frame + 1) + ' / ' + frames);
      }
    }
    ffmpeg.stdin.end();
    await ffmpegDone;
    onProgress(98, 'Finalizing MP4…');
    const stat = fs.statSync(outputPath);
    if (!stat.size) throw new Error('FFmpeg produced an empty video file.');
    onProgress(100, 'MP4 ready (' + (stat.size / 1024 / 1024).toFixed(1) + ' MB).');
  } catch (error) {
    if (ffmpeg && !ffmpeg.killed) ffmpeg.kill('SIGKILL');
    if (fs.existsSync(outputPath)) fs.rmSync(outputPath, { force: true });
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

module.exports = { renderHtmlToMp4 };
