const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { renderHtmlToMp4 } = require('./renderer');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA = process.env.VERCEL ? path.join('/tmp', 'html2mp4-studio') : path.join(ROOT, 'data');
const WORK = path.join(DATA, 'work');
const OUTPUT = path.join(DATA, 'output');
for (const dir of [DATA, WORK, OUTPUT]) fs.mkdirSync(dir, { recursive: true });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/workspaces', express.static(WORK));
app.use('/videos', express.static(OUTPUT));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 }
});
const jobs = new Map();
let queue = Promise.resolve();

function safeExtract(zipBuffer, destination) {
  const zip = new AdmZip(zipBuffer);
  const root = path.resolve(destination) + path.sep;
  for (const entry of zip.getEntries()) {
    const target = path.resolve(destination, entry.entryName);
    if (!target.startsWith(root) && target !== path.resolve(destination)) {
      throw new Error('ZIP contains an unsafe file path.');
    }
    if (entry.isDirectory) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.getData());
  }
}

function findHtml(folder) {
  const preferred = path.join(folder, 'index.html');
  if (fs.existsSync(preferred)) return preferred;
  const found = [];
  const walk = dir => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.name.toLowerCase().endsWith('.html')) found.push(full);
    }
  };
  walk(folder);
  return found[0] || null;
}

app.post('/api/upload', upload.single('project'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose an HTML or ZIP file first.' });
    const id = crypto.randomUUID();
    const folder = path.join(WORK, id);
    fs.mkdirSync(folder, { recursive: true });
    const name = req.file.originalname.toLowerCase();
    if (name.endsWith('.zip')) {
      safeExtract(req.file.buffer, folder);
    } else if (name.endsWith('.html') || name.endsWith('.htm')) {
      fs.writeFileSync(path.join(folder, 'index.html'), req.file.buffer);
    } else {
      fs.rmSync(folder, { recursive: true, force: true });
      return res.status(400).json({ error: 'Only .html, .htm and .zip files are supported.' });
    }
    const html = findHtml(folder);
    if (!html) {
      fs.rmSync(folder, { recursive: true, force: true });
      return res.status(400).json({ error: 'No HTML file was found in the ZIP.' });
    }
    const relative = path.relative(folder, html).split(path.sep).map(encodeURIComponent).join('/');
    res.json({ id, previewUrl: '/workspaces/' + id + '/' + relative, message: 'Project uploaded.' });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Could not read this project.' });
  }
});

app.post('/api/render', (req, res) => {
  const { id } = req.body || {};
  const folder = path.join(WORK, String(id || ''));
  if (!id || !fs.existsSync(folder) || !findHtml(folder)) {
    return res.status(404).json({ error: 'Project not found. Upload it again.' });
  }
  const jobId = crypto.randomUUID();
  const outputName = jobId + '.mp4';
  const outputPath = path.join(OUTPUT, outputName);
  const job = {
    id: jobId, projectId: id, status: 'queued', progress: 0,
    message: 'Waiting for renderer…', createdAt: Date.now(), videoUrl: null, error: null
  };
  jobs.set(jobId, job);
  const settings = {
    fps: Math.min(60, Math.max(1, Number(req.body.fps) || 30)),
    width: 1920,
    height: 1080,
    duration: Math.min(180, Math.max(1, Number(req.body.duration) || 10))
  };
  queue = queue.then(async () => {
    job.status = 'rendering';
    try {
      await renderHtmlToMp4({
        folder, htmlPath: findHtml(folder), outputPath, settings,
        onProgress: (progress, message) => { job.progress = progress; job.message = message; }
      });
      job.status = 'completed';
      job.progress = 100;
      job.message = 'MP4 is ready.';
      job.videoUrl = '/videos/' + outputName;
    } catch (error) {
      job.status = 'failed';
      job.error = error.message || 'Rendering failed.';
      job.message = job.error;
    }
  });
  res.json({ jobId, status: job.status });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Render job not found.' });
  res.json(job);
});


app.post('/api/render-direct', upload.single('project'), async (req, res) => {
  const id = crypto.randomUUID();
  const folder = path.join(WORK, id);
  const outputPath = path.join(OUTPUT, id + '.mp4');
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose an HTML or ZIP file first.' });
    fs.mkdirSync(folder, { recursive: true });
    const name = req.file.originalname.toLowerCase();
    if (name.endsWith('.zip')) safeExtract(req.file.buffer, folder);
    else if (name.endsWith('.html') || name.endsWith('.htm')) fs.writeFileSync(path.join(folder, 'index.html'), req.file.buffer);
    else return res.status(400).json({ error: 'Only .html, .htm and .zip files are supported.' });
    const htmlPath = findHtml(folder);
    if (!htmlPath) return res.status(400).json({ error: 'No HTML file was found in this project.' });
    const settings = {
      fps: Math.min(60, Math.max(1, Number(req.body.fps) || 30)),
      width: 1920, height: 1080,
      duration: Math.min(180, Math.max(1, Number(req.body.duration) || 10))
    };
    console.log('[render-direct] starting', id, req.file.originalname);
    await renderHtmlToMp4({ folder, htmlPath, outputPath, settings,
      onProgress: (progress, message) => console.log('[render-direct]', id, progress, message)
    });
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', 'attachment; filename="html2mp4-export.mp4"');
    res.sendFile(outputPath, error => {
      fs.rmSync(folder, { recursive: true, force: true });
      fs.rmSync(outputPath, { force: true });
      if (error) console.error('[render-direct] send failed', error);
    });
  } catch (error) {
    console.error('[render-direct] failed', error);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.rmSync(outputPath, { force: true });
    if (!res.headersSent) res.status(500).json({ error: error.message || 'Rendering failed.' });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'HTML2MP4 Studio' }));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('HTML2MP4 Studio running at http://localhost:' + PORT);
    console.log('Chromium + FFmpeg renderer is ready for local jobs.');
  });
}

// Vercel's Express runtime invokes the exported app as a serverless handler.
module.exports = app;
