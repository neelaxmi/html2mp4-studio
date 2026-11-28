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
let previewUrl = null;
let busy = false;

projectInput.addEventListener('change', () => {
  const file = projectInput.files[0];
  fileName.textContent = file ? file.name + ' · ' + (file.size / 1024 / 1024).toFixed(2) + ' MB' : 'Choose an HTML file or ZIP project.';
  renderButton.disabled = !file;
  downloadArea.hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewFrame.innerHTML = '';
  if (file && /\.html?$/i.test(file.name)) {
    previewUrl = URL.createObjectURL(file);
    const iframe = document.createElement('iframe');
    iframe.src = previewUrl;
    iframe.title = 'HTML project preview';
    previewFrame.appendChild(iframe);
    previewState.textContent = 'LOCAL PREVIEW';
  } else if (file) {
    previewState.textContent = 'ZIP READY TO RENDER';
    previewFrame.textContent = 'ZIP projects are unpacked by the renderer when you start export.';
  }
});
for (const event of ['dragenter', 'dragover']) dropzone.addEventListener(event, e => { e.preventDefault(); dropzone.classList.add('drag'); });
for (const event of ['dragleave', 'drop']) dropzone.addEventListener(event, e => { e.preventDefault(); dropzone.classList.remove('drag'); });
dropzone.addEventListener('drop', e => {
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const transfer = new DataTransfer(); transfer.items.add(file); projectInput.files = transfer.files;
  projectInput.dispatchEvent(new Event('change'));
});

uploadButton.addEventListener('click', () => {
  const file = projectInput.files[0];
  if (!file) return alert('Please choose an HTML or ZIP file.');
  if (/\.html?$/i.test(file.name)) {
    previewState.textContent = 'LOCAL PREVIEW READY';
    jobMessage.textContent = 'Your HTML is ready. Tap Render MP4 to export it.';
  } else {
    previewState.textContent = 'ZIP READY';
    jobMessage.textContent = 'ZIP will be unpacked and rendered in one request.';
  }
});

renderButton.addEventListener('click', async () => {
  const file = projectInput.files[0];
  if (!file || busy) return;
  busy = true; renderButton.disabled = true; uploadButton.disabled = true; downloadArea.hidden = true; progressWrap.hidden = false;
  setProgress(0, 'Rendering', 'Uploading project and starting Chromium…');
  try {
    const body = new FormData();
    body.append('project', file);
    body.append('fps', document.getElementById('fps').value);
    body.append('duration', document.getElementById('duration').value);
    const response = await fetch('/api/render-direct', { method: 'POST', body });
    if (!response.ok) {
      let message = 'Render failed.';
      try { const data = await response.json(); message = data.error || message; } catch (_) {}
      throw new Error(message);
    }
    setProgress(95, 'Finalizing', 'MP4 received. Preparing download…');
    const blob = await response.blob();
    if (!blob.size) throw new Error('Renderer returned an empty MP4.');
    const url = URL.createObjectURL(blob);
    downloadLink.href = url;
    downloadLink.download = 'html2mp4-export.mp4';
    downloadArea.hidden = false;
    setProgress(100, 'Completed', 'MP4 ready · ' + (blob.size / 1024 / 1024).toFixed(1) + ' MB');
    previewState.textContent = 'MP4 READY';
    downloadLink.click();
  } catch (error) {
    setProgress(0, 'Render failed', error.message);
  } finally {
    busy = false; renderButton.disabled = false; uploadButton.disabled = false;
  }
});

function setProgress(value, status, message) {
  progressBar.style.width = value + '%';
  progressValue.textContent = value + '%';
  jobStatus.textContent = status.toUpperCase();
  jobMessage.textContent = message;
}
