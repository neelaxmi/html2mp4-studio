const projectInput = document.getElementById('project');
const dropzone = document.getElementById('dropzone');
const uploadButton = document.getElementById('upload-btn');
const renderButton = document.getElementById('render-btn');
const fileName = document.getElementById('file-name');
const previewFrame = document.getElementById('preview-frame');
const previewState = document.getElementById('preview-state');
const progressWrap = document.getElementById('progress-wrap');
const progressBar = document.getElementById('progress-bar');
const progressValue = document.getElementById('progress-value');
const jobStatus = document.getElementById('job-status');
const jobMessage = document.getElementById('job-message');
const downloadArea = document.getElementById('download-area');
const downloadLink = document.getElementById('download-link');
let projectId = null;
let polling = false;

projectInput.addEventListener('change', () => {
  const file = projectInput.files[0];
  fileName.textContent = file ? file.name + ' · ' + (file.size / 1024 / 1024).toFixed(2) + ' MB' : 'Your ZIP should include an index.html and its assets.';
  projectId = null;
  renderButton.disabled = true;
});
for (const event of ['dragenter', 'dragover']) dropzone.addEventListener(event, e => { e.preventDefault(); dropzone.classList.add('drag'); });
for (const event of ['dragleave', 'drop']) dropzone.addEventListener(event, e => { e.preventDefault(); dropzone.classList.remove('drag'); });
dropzone.addEventListener('drop', e => {
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const transfer = new DataTransfer(); transfer.items.add(file); projectInput.files = transfer.files;
  projectInput.dispatchEvent(new Event('change'));
});

uploadButton.addEventListener('click', async () => {
  const file = projectInput.files[0];
  if (!file) return alert('Please choose an HTML or ZIP file.');
  uploadButton.disabled = true; uploadButton.textContent = 'Uploading project…';
  try {
    const body = new FormData(); body.append('project', file);
    const response = await fetch('/api/upload', { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Upload failed.');
    projectId = result.id;
    previewFrame.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.src = result.previewUrl;
    iframe.title = 'HTML project preview';
    previewFrame.appendChild(iframe);
    previewState.textContent = 'PROJECT LOADED';
    renderButton.disabled = false;
  } catch (error) { alert(error.message); }
  finally { uploadButton.disabled = false; uploadButton.innerHTML = 'Upload &amp; prepare preview <span>↗</span>'; }
});

renderButton.addEventListener('click', async () => {
  if (!projectId || polling) return;
  renderButton.disabled = true; downloadArea.hidden = true; progressWrap.hidden = false;
  setProgress(0, 'Queued', 'Sending project to render engine…');
  try {
    const response = await fetch('/api/render', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: projectId, fps: Number(document.getElementById('fps').value), duration: Number(document.getElementById('duration').value) })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not start render.');
    polling = true;
    await pollJob(result.jobId);
  } catch (error) {
    setProgress(0, 'Render failed', error.message);
    renderButton.disabled = false;
  } finally { polling = false; }
});

async function pollJob(id) {
  while (true) {
    const response = await fetch('/api/jobs/' + encodeURIComponent(id));
    const job = await response.json();
    if (!response.ok) throw new Error(job.error || 'Could not read render status.');
    setProgress(job.progress || 0, job.status, job.message || '');
    if (job.status === 'completed') {
      downloadLink.href = job.videoUrl;
      downloadArea.hidden = false;
      previewState.textContent = 'MP4 READY';
      renderButton.disabled = false;
      return;
    }
    if (job.status === 'failed') {
      renderButton.disabled = false;
      throw new Error(job.error || 'Render failed.');
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
function setProgress(value, status, message) {
  progressBar.style.width = value + '%';
  progressValue.textContent = value + '%';
  jobStatus.textContent = status.toUpperCase();
  jobMessage.textContent = message;
}
