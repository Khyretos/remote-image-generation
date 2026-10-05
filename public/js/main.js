// public/js/main.js
// Since the prompt forbids CDNs, we assume a local implementation or native fetch usage for SSE if available.
// For strict vanilla JS without external libs, we will implement a basic SSE listener using native fetch/streams if supported, 
// or fallback to polling if strictly necessary. However, standard modern browsers support EventSource natively.
// We will use native EventSource.

const API_BASE = '/api';

// State
let currentUser = null;
let isAdult = false;
let currentPreset = 'oc';
let uploadedFile = null;
let eventSource = null;
let reconnectingTimer = null;

// DOM Elements
const userEmailEl = document.getElementById('user-email');
const presetBtns = document.querySelectorAll('.preset-btn');
const promptInput = document.getElementById('prompt-input');
const charCountEl = document.getElementById('char-count');
const fileUpload = document.getElementById('file-upload');
const previewContainer = document.getElementById('preview-container');
const previewImage = document.getElementById('preview-image');
const removePhotoBtn = document.getElementById('remove-photo');
const likenessGroup = document.getElementById('likeness-group');
const faceWeightInput = document.getElementById('face-weight');
const ratingSelect = document.getElementById('rating-select');
const advancedDetails = document.getElementById('advanced-details');
const seedInput = document.getElementById('seed-input');
const generateBtn = document.getElementById('generate-btn');
const errorMsg = document.getElementById('error-msg');
const jobsList = document.getElementById('jobs-list');
const reconnectingNotice = document.querySelector('.reconnecting');

// Initialization
document.addEventListener('DOMContentLoaded', async () => {
    await loadUser();
    await loadPresets();
    await loadJobs();
    setupEventSource();
    
    // Setup Listeners
    setupPresetListeners();
    setupFileUpload();
    setupFormSubmit();
});

async function loadUser() {
    try {
        const res = await fetch(`${API_BASE}/me`);
        if (!res.ok) throw new Error('Failed to load user');
        currentUser = await res.json();
        userEmailEl.textContent = currentUser.email;
        isAdult = currentUser.adult;
        updateRatingOptions();
    } catch (err) {
        console.error(err);
        userEmailEl.textContent = "Guest";
    }
}

async function loadPresets() {
    // Hardcoded based on prompt description to ensure layout works immediately
    // In a real app, this would fetch /api/presets
    const presets = [
        { id: 'oc', label: 'OC', hint: 'Front, side and back views of your hero' },
        { id: 'portrait', label: 'Portrait', hint: 'Upper-body character for visual novels' },
        { id: 'scene', label: 'Scene', hint: 'Wide scene with background' }
    ];
    
    presetBtns.forEach(btn => {
        const presetId = btn.dataset.preset;
        const preset = presets.find(p => p.id === presetId);
        if (preset) {
            btn.querySelector('.preset-label').textContent = preset.label;
            btn.querySelector('.preset-hint').textContent = preset.hint;
        }
    });
}

function setupPresetListeners() {
    presetBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            presetBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentPreset = btn.dataset.preset;
        });
    });
}

function setupFileUpload() {
    fileUpload.addEventListener('change', handleFileSelect);
    removePhotoBtn.addEventListener('click', removePhoto);
    
    // Drag and drop
    const dropZone = document.querySelector('.drop-zone');
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.style.borderColor = 'var(--orange)'; });
    dropZone.addEventListener('dragleave', (e) => { e.preventDefault(); dropZone.style.borderColor = ''; });
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '';
        if (e.dataTransfer.files.length) {
            fileUpload.files = e.dataTransfer.files;
            handleFileSelect({ target: fileUpload });
        }
    });
}

function handleFileSelect(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    uploadedFile = file;
    likenessGroup.style.display = 'flex';
    
    const reader = new FileReader();
    reader.onload = (evt) => {
        previewImage.src = evt.target.result;
        previewContainer.style.display = 'block';
    };
    reader.readAsDataURL(file);
}

function removePhoto() {
    uploadedFile = null;
    fileUpload.value = '';
    previewContainer.style.display = 'none';
    likenessGroup.style.display = 'none';
    faceWeightInput.value = '0.85';
}

function updateRatingOptions() {
    ratingSelect.innerHTML = '<option value="general">General</option><option value="sensitive">Sensitive</option>';
    if (isAdult) {
        ratingSelect.innerHTML += '<option value="questionable">Questionable</option><option value="explicit">Explicit</option>';
    }
}

function setupFormSubmit() {
    generateBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        
        // Validation
        const prompt = promptInput.value.trim();
        if (!prompt) {
            showError("Please enter a prompt.");
            return;
        }
        
        if (uploadedFile && faceWeightInput.value < 0.3) {
            showError("Likeness must be at least 0.3 if a photo is provided.");
            return;
        }

        generateBtn.disabled = true;
        errorMsg.textContent = "";

        const formData = new FormData();
        formData.append('preset', currentPreset);
        formData.append('prompt', prompt);
        formData.append('rating', ratingSelect.value);
        formData.append('faceWeight', faceWeightInput.value);
        
        if (uploadedFile) formData.append('face', uploadedFile);
        if (seedInput.value) formData.append('seed', seedInput.value);

        try {
            const res = await fetch(`${API_BASE}/generate`, { method: 'POST', body: formData });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || 'Generation failed');
            }
            const result = await res.json();
            // Success handled by SSE usually, but we can log or show toast
            console.log('Generation started:', result.promptId);
        } catch (err) {
            showError(err.message);
        } finally {
            generateBtn.disabled = false;
        }
    });
}

function showError(msg) {
    errorMsg.textContent = msg;
}

// SSE: the server sends named "job" and "preview" events. EventSource reconnects by itself.
// (Fixed by Claude: the draft listened on onmessage, which never sees named events.)
function setupEventSource() {
    eventSource = new EventSource(`${API_BASE}/events`);
    eventSource.onopen = () => reconnectingNotice && reconnectingNotice.classList.remove('visible');
    eventSource.onerror = () => reconnectingNotice && reconnectingNotice.classList.add('visible');
    eventSource.addEventListener('job', (e) => updateJob(JSON.parse(e.data)));
    eventSource.addEventListener('preview', (e) => {
        const d = JSON.parse(e.data);
        updatePreview(d.promptId, d.url);
    });
}

// Oldest first, because renderJobCard prepends: the newest ends up on top
function renderJobs(jobs) {
    jobsList.textContent = '';
    [...jobs].reverse().forEach(renderJobCard);
}

async function loadJobs() {
    try {
        const res = await fetch(`${API_BASE}/jobs`);
        if (!res.ok) throw new Error('Failed to load jobs');
        const jobs = await res.json();
        renderJobs(jobs);
    } catch (err) {
        console.error(err);
    }
}

function updateJob(job) {
    // Find existing card
    let card = document.querySelector(`[data-prompt-id="${job.promptId}"]`);
    
    if (card) {
        // Update status, progress, images, etc.
        updateCardContent(card, job);
    } else {
        // Create new card
        renderJobCard(job);
    }
}

function renderJobCard(job) {
    const card = document.createElement('div');
    card.className = 'job-card';
    card.dataset.promptId = job.promptId;
    
    // Status Class
    const statusClass = `status-${job.status}`;
    
    // Face Tags
    const faceTagsHtml = job.faceTags ? `<span class="job-face-tags">From your photo: ${escapeHtml(Array.isArray(job.faceTags) ? job.faceTags.join(', ') : job.faceTags)}</span>` : '';
    
    // Images HTML
    let imagesHtml = '';
    if (job.images && job.images.length > 0) {
        imagesHtml = job.images.map(img => `
            <a href="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder)}" 
               target="_blank" class="job-image-link">
                <img src="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder)}" 
                     alt="Generated Image" loading="lazy">
            </a>
        `).join('');
    } else if (job.status === 'running' && job.previewUrl) {
        imagesHtml = `
            <a href="${job.previewUrl}" target="_blank" class="job-image-link">
                <img src="${job.previewUrl}" alt="Live Preview">
            </a>
        `;
    }

    // Progress Bar
    let progressHtml = '';
    if (job.status === 'running') {
        progressHtml = `
            <div class="progress-bar-bg">
                <div class="progress-bar-fill" style="width: ${job.progress * 100}%"></div>
            </div>
        `;
    }

    // Actions
    let actionsHtml = '';
    if (job.status === 'running') {
        actionsHtml = `<button class="secondary-btn" onclick="cancelJob('${job.promptId}')">Cancel</button>`;
    } else if (job.status === 'done') {
        actionsHtml = `<a href="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(job.images[0].filename)}&subfolder=${encodeURIComponent(job.images[0].subfolder)}" download class="secondary-btn">Download</a>`;
    }

    card.innerHTML = `
        <div class="job-header">
            <span>${getPresetLabel(job.preset)}</span>
            <span>${getRelativeTime(job.created)}</span>
        </div>
        <div class="job-prompt">${escapeHtml(job.prompt.length > 120 ? job.prompt.slice(0, 120) + '…' : job.prompt)}</div>
        ${faceTagsHtml}
        <div class="job-images">${imagesHtml}</div>
        <div class="job-actions">
            <span class="job-status ${statusClass}">${escapeHtml(statusText(job))}</span>
            ${actionsHtml}
        </div>
        ${progressHtml}
    `;
    
    jobsList.prepend(card);
}

function updateCardContent(card, job) {
    const statusClass = `status-${job.status}`;
    const faceTagsHtml = job.faceTags ? `<span class="job-face-tags">From your photo: ${escapeHtml(Array.isArray(job.faceTags) ? job.faceTags.join(', ') : job.faceTags)}</span>` : '';
    
    // Update Images
    const imagesDiv = card.querySelector('.job-images');
    if (job.images && job.images.length > 0) {
        imagesDiv.innerHTML = job.images.map(img => `
            <a href="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder)}" 
               target="_blank" class="job-image-link">
                <img src="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder)}" 
                     alt="Generated Image" loading="lazy">
            </a>
        `).join('');
    } else if (job.status === 'running' && job.previewUrl) {
        imagesDiv.innerHTML = `
            <a href="${job.previewUrl}" target="_blank" class="job-image-link">
                <img src="${job.previewUrl}" alt="Live Preview">
            </a>
        `;
    }

    // Update Progress
    const progressDiv = card.querySelector('.progress-bar-fill');
    if (progressDiv) {
        progressDiv.style.width = `${job.progress * 100}%`;
    }

    // Update Status Text
    const statusSpan = card.querySelector('.job-status');
    if (statusSpan) {
        statusSpan.textContent = statusText(job);
        statusSpan.className = `job-status ${statusClass}`;
    }

    // Update Actions
    const actionsDiv = card.querySelector('.job-actions');
    if (actionsDiv) {
        if (job.status === 'running') {
            actionsDiv.innerHTML = `<button class="secondary-btn" onclick="cancelJob('${job.promptId}')">Cancel</button>`;
        } else if (job.status === 'done') {
            actionsDiv.innerHTML = `<a href="/api/image?promptId=${encodeURIComponent(job.promptId)}&filename=${encodeURIComponent(job.images[0].filename)}&subfolder=${encodeURIComponent(job.images[0].subfolder)}" download class="secondary-btn">Download</a>`;
        } else {
            actionsDiv.innerHTML = '';
        }
    }
}

function updatePreview(promptId, url) {
    // This is called when a preview arrives for a running job
    // We need to find the running card and update its image
    const card = document.querySelector(`[data-prompt-id="${promptId}"]`);
    if (card) {
        const imagesDiv = card.querySelector('.job-images');
        if (imagesDiv) {
            imagesDiv.innerHTML = `
                <a href="${url}" target="_blank" class="job-image-link">
                    <img src="${url}" alt="Live Preview">
                </a>
            `;
        }
    }
}

function cancelJob(promptId) {
    fetch(`${API_BASE}/jobs/${promptId}/cancel`, { method: 'POST' })
        .then(res => {
            if (!res.ok) throw new Error('Cancel failed');
            // Refresh list
            loadJobs();
        })
        .catch(err => alert(err.message));
}

// Helpers
function getPresetLabel(id) {
    const map = { 'oc': 'OC', 'portrait': 'Portrait', 'scene': 'Scene' };
    return map[id] || id;
}

function getRelativeTime(timestamp) {
    const now = Date.now();
    const diff = now - timestamp;
    const minutes = Math.floor(diff / 60000);
    
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours} hr ago`;
}

function statusText(job) {
    // Errors show ComfyUI's message, so friends can tell what went wrong
    return job.status === 'error' && job.error ? `Error: ${job.error}` : formatStatus(job.status);
}

function formatStatus(status) {
    const map = {
        'queued': 'Waiting in line',
        'running': 'Generating...',
        'done': 'Done',
        'error': 'Error',
        'cancelled': 'Cancelled'
    };
    return map[status] || status;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
