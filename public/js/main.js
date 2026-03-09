// ===== Global state =====
let authHeader = '';
let currentTask = 'txt2img';
let pollingInterval = null;
let startTime = null;
let referenceImageBase64 = null;

// Auth toggle from server
const DISABLE_AUTH = window.DISABLE_AUTH || false;

// DOM elements
const loginContainer = document.getElementById('loginContainer');
const appContainer = document.getElementById('appContainer');
const loginUsername = document.getElementById('loginUsername');
const loginPassword = document.getElementById('loginPassword');
const rememberMe = document.getElementById('rememberMe');
const loginBtn = document.getElementById('loginBtn');
const loginError = document.getElementById('loginError');
const logoutBtn = document.getElementById('logoutBtn');
const themeToggle = document.getElementById('themeToggle');
const body = document.body;
const tabs = document.querySelectorAll('.tab-btn');
const img2imgExtra = document.getElementById('img2imgExtra');
const generateBtn = document.getElementById('generateBtn');
const progressArea = document.getElementById('progressArea');
const progressStatus = document.getElementById('progressStatus');
const progressFill = document.getElementById('progressFill');
const previewImage = document.getElementById('previewImage');
const elapsedTimeSpan = document.getElementById('elapsedTime');
const resultArea = document.getElementById('resultArea');
const generatedImage = document.getElementById('generatedImage');
const downloadLink = document.getElementById('downloadLink');
const placeholderImage = document.getElementById('placeholderImage');
const modelSelect = document.getElementById('modelSelect');
const modelLoading = document.getElementById('modelLoading');
const currentModelName = document.getElementById('currentModelName');
const styleSelect = document.getElementById('styleSelect'); // will be replaced by custom dropdown
const samplerSelect = document.getElementById('sampler');
const loraContainer = document.getElementById('loraContainer');
const embeddingContainer = document.getElementById('embeddingContainer');
const enhanceBtn = document.getElementById('enhancePromptBtn');
const promptTextarea = document.getElementById('prompt');
const negativePrompt = document.getElementById('negativePrompt');
const widthInput = document.getElementById('width');
const heightInput = document.getElementById('height');
const stepsInput = document.getElementById('steps');
const cfgScaleInput = document.getElementById('cfgScale');
const seedInput = document.getElementById('seed');
const clipSkipInput = document.getElementById('clipSkip');
const aspectBtns = document.querySelectorAll('.aspect-btn');

// Custom dropdown elements
const styleDropdownButton = document.getElementById('styleDropdownButton');
const selectedStyleText = document.getElementById('selectedStyleText');
const styleDropdownMenu = document.getElementById('styleDropdownMenu');

// Img2Img elements
const dropzone = document.getElementById('dropzone');
const initImageInput = document.getElementById('initImage');
const denoisingSlider = document.getElementById('denoisingStrength');
const denoisingValue = document.getElementById('denoisingValue');
const referencePreview = document.getElementById('referencePreview');
const referenceImage = document.getElementById('referenceImage');
const removeReference = document.getElementById('removeReference');

// Modal elements
const openSettingsBtn = document.getElementById('openSettingsBtn');
const settingsModal = document.getElementById('settingsModal');
const closeModal = document.querySelector('.close');
const enhancerEnabled = document.getElementById('enhancerEnabled');
const llmBaseUrl = document.getElementById('llmBaseUrl');
const llmModel = document.getElementById('llmModel');
const llmApiKey = document.getElementById('llmApiKey');
const llmSystemPrompt = document.getElementById('llmSystemPrompt');
const saveLlmSettings = document.getElementById('saveLlmSettings');

// Tooltip
const tooltipEl = document.getElementById('customTooltip');

// ===== Theme =====
function setTheme(isDark) {
    if (isDark) {
        body.classList.add('dark');
        themeToggle.innerHTML = '☀️ Light';
    } else {
        body.classList.remove('dark');
        themeToggle.innerHTML = '🌙 Dark';
    }
    localStorage.setItem('sdnext-theme', isDark ? 'dark' : 'light');
}
const savedTheme = localStorage.getItem('sdnext-theme');
setTheme(savedTheme === 'dark');
themeToggle.addEventListener('click', () => setTheme(!body.classList.contains('dark')));

// ===== Custom tooltips with HTML support =====
function initTooltips() {
    const elements = document.querySelectorAll('[data-tooltip]');
    elements.forEach(el => {
        el.addEventListener('mouseenter', (e) => {
            const content = e.target.getAttribute('data-tooltip');
            tooltipEl.style.opacity = '1';
            if (content.includes('<') && content.includes('>')) {
                tooltipEl.innerHTML = content;
            } else {
                tooltipEl.textContent = content;
            }
            const rect = e.target.getBoundingClientRect();
            tooltipEl.style.left = rect.left + 'px';
            tooltipEl.style.top = rect.top - tooltipEl.offsetHeight - 10 + 'px';
        });
        el.addEventListener('mouseleave', () => {
            tooltipEl.style.opacity = '0';
        });
    });
}

// ===== API helper with auth =====
async function apiFetch(endpoint, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (authHeader) headers['Authorization'] = authHeader;
    return fetch(endpoint, { ...options, headers });
}

// ===== Test credentials and load data =====
async function testAuthAndLoad() {
    try {
        const res = await apiFetch('/sdapi/v1/sd-models');
        return res.ok;
    } catch (err) {
        return false;
    }
}

async function loadAllData() {
    await loadModels();
    await loadSamplers();
    await loadStyles();
    await loadLoras();
    await loadEmbeddings();
}

// ===== Login / Auth =====
(async function init() {
    if (DISABLE_AUTH) {
        loginContainer.style.display = 'none';
        appContainer.style.display = 'block';
        loadAllData();
        initTooltips();
        return;
    }
    const savedAuth = sessionStorage.getItem('sdnext-auth');
    if (savedAuth) {
        authHeader = savedAuth;
        if (await testAuthAndLoad()) {
            loginContainer.style.display = 'none';
            appContainer.style.display = 'block';
            loadAllData();
            initTooltips();
            return;
        } else {
            sessionStorage.removeItem('sdnext-auth');
            authHeader = '';
        }
    }
    loginContainer.style.display = 'flex';
    appContainer.style.display = 'none';
    initTooltips(); // tooltips for login page
})();

loginBtn.addEventListener('click', async () => {
    const user = loginUsername.value.trim();
    const pass = loginPassword.value.trim();
    if (!user || !pass) {
        loginError.textContent = 'Please enter both username and password';
        return;
    }
    authHeader = 'Basic ' + btoa(user + ':' + pass);
    loginError.textContent = '';

    const ok = await testAuthAndLoad();
    if (ok) {
        if (rememberMe.checked) {
            sessionStorage.setItem('sdnext-auth', authHeader);
        }
        loginContainer.style.display = 'none';
        appContainer.style.display = 'block';
        loadAllData();
        initTooltips(); // re-init for app elements
    } else {
        authHeader = '';
        loginError.textContent = 'Authentication failed. Check credentials.';
    }
});

logoutBtn.addEventListener('click', () => {
    authHeader = '';
    sessionStorage.removeItem('sdnext-auth');
    appContainer.style.display = 'none';
    loginContainer.style.display = 'flex';
    loginUsername.value = '';
    loginPassword.value = '';
    loginError.textContent = '';
});

// ===== Tabs =====
tabs.forEach(btn => {
    btn.addEventListener('click', () => {
        tabs.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentTask = btn.dataset.tab;
        if (currentTask === 'img2img') {
            img2imgExtra.style.display = 'block';
            if (referenceImageBase64) referencePreview.style.display = 'block';
        } else {
            img2imgExtra.style.display = 'none';
            referencePreview.style.display = 'none';
        }
    });
});

// ===== Load models =====
async function loadModels() {
    try {
        modelLoading.style.display = 'inline';
        const res = await apiFetch('/sdapi/v1/sd-models');
        if (!res.ok) throw new Error('Failed to load models');
        const models = await res.json();
        modelSelect.innerHTML = '';
        models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.model_name;
            option.text = model.model_name;
            modelSelect.appendChild(option);
        });
        if (models.length > 0) {
            modelSelect.value = models[0].model_name;
            updateModelName(models[0].model_name);
        }
    } catch (err) {
        console.error(err);
    } finally {
        modelLoading.style.display = 'none';
    }
}

function updateModelName(name) {
    currentModelName.innerText = name;
}
modelSelect.addEventListener('change', (e) => updateModelName(e.target.value));

// ===== Load samplers =====
async function loadSamplers() {
    try {
        const res = await apiFetch('/sdapi/v1/samplers');
        if (!res.ok) throw new Error('Failed to load samplers');
        const samplers = await res.json();
        samplerSelect.innerHTML = '';
        samplers.forEach(s => {
            const option = document.createElement('option');
            option.value = s.name;
            option.text = s.name;
            samplerSelect.appendChild(option);
        });
        if (samplers.some(s => s.name === 'Euler a')) samplerSelect.value = 'Euler a';
    } catch (err) {
        console.error(err);
    }
}

// ===== Load styles (custom dropdown) =====
async function loadStyles() {
    try {
        const res = await apiFetch('/sdapi/v1/prompt-styles');
        if (!res.ok) return;
        const styles = await res.json();

        // Clear existing items
        styleDropdownMenu.innerHTML = '';

        // Add "None" option
        const noneItem = document.createElement('li');
        noneItem.className = 'dropdown-item';
        noneItem.setAttribute('data-value', '');
        noneItem.innerHTML = `<span>None</span>`;
        noneItem.addEventListener('click', () => {
            selectedStyleText.innerText = 'None';
            styleDropdownMenu.classList.remove('show');
            window.selectedStyle = '';
        });
        styleDropdownMenu.appendChild(noneItem);

        // Add each style
        styles.forEach(style => {
            const item = document.createElement('li');
            item.className = 'dropdown-item';
            item.setAttribute('data-value', style.name);

            let imgHtml = '';
            if (style.preview) {
                imgHtml = `<img src="${style.preview}" class="style-thumbnail" alt="" data-tooltip="<img src='${style.preview}' style='max-width:200px; max-height:200px; border-radius:8px;'>">`;
            }

            item.innerHTML = `${imgHtml}<span>${style.name}</span>`;

            item.addEventListener('click', () => {
                selectedStyleText.innerText = style.name;
                styleDropdownMenu.classList.remove('show');
                window.selectedStyle = style.name;
            });

            styleDropdownMenu.appendChild(item);
        });

        // Toggle dropdown on button click
        styleDropdownButton.addEventListener('click', (e) => {
            e.stopPropagation();
            styleDropdownMenu.classList.toggle('show');
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!styleDropdownButton.contains(e.target) && !styleDropdownMenu.contains(e.target)) {
                styleDropdownMenu.classList.remove('show');
            }
        });

        // Re-initialize tooltips for new elements (the images)
        initTooltips();
    } catch (err) {
        console.error(err);
    }
}

// ===== Load LoRAs =====
async function loadLoras() {
    try {
        const res = await apiFetch('/sdapi/v1/loras');
        if (!res.ok) throw new Error('Failed to load LoRAs');
        const loras = await res.json();
        loraContainer.innerHTML = '';
        loras.forEach(lora => {
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = lora.name;
            tag.setAttribute('data-tooltip', `LoRA: ${lora.name}`);
            tag.addEventListener('click', () => addToPrompt(`<lora:${lora.name}:1.0>`));
            loraContainer.appendChild(tag);
        });
    } catch (err) {
        console.error(err);
    }
}

// ===== Load Embeddings =====
async function loadEmbeddings() {
    try {
        const res = await apiFetch('/sdapi/v1/embeddings');
        if (!res.ok) return;
        const data = await res.json();
        const embeddings = Object.keys(data.loaded || {});
        embeddingContainer.innerHTML = '';
        embeddings.forEach(emb => {
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = emb;
            tag.setAttribute('data-tooltip', `Embedding: ${emb}`);
            tag.addEventListener('click', () => addToPrompt(`embedding:${emb}`));
            embeddingContainer.appendChild(tag);
        });
    } catch (err) {
        console.error(err);
    }
}

// ===== Add to prompt =====
function addToPrompt(text) {
    const current = promptTextarea.value;
    const prefix = current ? (current.endsWith(' ') ? '' : ' ') : '';
    promptTextarea.value = current + prefix + text;
    promptTextarea.focus();
}

// ===== Aspect ratio buttons =====
aspectBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        aspectBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        widthInput.value = btn.dataset.width;
        heightInput.value = btn.dataset.height;
    });
});
aspectBtns[0].classList.add('active');

// ===== Denoising slider display =====
denoisingSlider.addEventListener('input', () => {
    denoisingValue.innerText = denoisingSlider.value;
});

// ===== Drag & drop image =====
dropzone.addEventListener('click', () => initImageInput.click());
dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--accent)';
});
dropzone.addEventListener('dragleave', () => {
    dropzone.style.borderColor = '';
});
dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = '';
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
        handleImageFile(file);
    }
});
initImageInput.addEventListener('change', (e) => {
    if (e.target.files[0]) handleImageFile(e.target.files[0]);
});

function handleImageFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        referenceImageBase64 = e.target.result.split(',')[1];
        referenceImage.src = e.target.result;
        referencePreview.style.display = 'block';
    };
    reader.readAsDataURL(file);
}
removeReference.addEventListener('click', () => {
    referenceImageBase64 = null;
    referencePreview.style.display = 'none';
    initImageInput.value = '';
});

// ===== Prompt enhancer settings =====
openSettingsBtn.addEventListener('click', () => {
    settingsModal.style.display = 'block';
    loadEnhancerSettings();
});
closeModal.addEventListener('click', () => {
    settingsModal.style.display = 'none';
});
window.addEventListener('click', (e) => {
    if (e.target === settingsModal) settingsModal.style.display = 'none';
});

function loadEnhancerSettings() {
    enhancerEnabled.checked = localStorage.getItem('enhancerEnabled') === 'true';
    llmBaseUrl.value = localStorage.getItem('llmBaseUrl') || 'http://localhost:11434';
    llmModel.value = localStorage.getItem('llmModel') || 'llama3';
    llmApiKey.value = localStorage.getItem('llmApiKey') || '';
    llmSystemPrompt.value = localStorage.getItem('llmSystemPrompt') || 'You are a prompt engineering assistant. Improve the given prompt for Stable Diffusion. Add details about lighting, composition, style, and quality. Keep it concise but descriptive. Only output the enhanced prompt.';
}

saveLlmSettings.addEventListener('click', () => {
    localStorage.setItem('enhancerEnabled', enhancerEnabled.checked);
    localStorage.setItem('llmBaseUrl', llmBaseUrl.value);
    localStorage.setItem('llmModel', llmModel.value);
    localStorage.setItem('llmApiKey', llmApiKey.value);
    localStorage.setItem('llmSystemPrompt', llmSystemPrompt.value);
    settingsModal.style.display = 'none';
});

// ===== Enhance prompt =====
enhanceBtn.addEventListener('click', async () => {
    if (localStorage.getItem('enhancerEnabled') !== 'true') {
        alert('Prompt enhancer is disabled. Enable it in settings (⚙️).');
        return;
    }
    const prompt = promptTextarea.value;
    if (!prompt) return;

    const baseUrl = localStorage.getItem('llmBaseUrl') || 'http://localhost:11434';
    const model = localStorage.getItem('llmModel') || 'llama3';
    const apiKey = localStorage.getItem('llmApiKey') || '';
    const systemPrompt = localStorage.getItem('llmSystemPrompt') || 'You are a prompt engineering assistant. Improve the given prompt for Stable Diffusion. Add details about lighting, composition, style, and quality. Keep it concise but descriptive. Only output the enhanced prompt.';

    let url, body;
    if (baseUrl.includes('openai.com')) {
        url = `${baseUrl}/chat/completions`;
        body = {
            model: model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt }
            ],
            temperature: 0.7,
        };
    } else {
        url = `${baseUrl}/api/chat`;
        body = {
            model: model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt }
            ],
            stream: false,
        };
    }

    try {
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

        const res = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
        });
        if (!res.ok) throw new Error('LLM request failed');
        const data = await res.json();
        let enhanced = data.message?.content || data.choices?.[0]?.message?.content;
        if (enhanced) {
            promptTextarea.value = enhanced.trim();
        } else {
            alert('No enhanced prompt received.');
        }
    } catch (err) {
        console.error(err);
        alert('Failed to enhance prompt. Check settings and connection.');
    }
});

// ===== Progress polling =====
function stopPolling() {
    if (pollingInterval) {
        clearInterval(pollingInterval);
        pollingInterval = null;
    }
}

async function pollProgress() {
    try {
        const res = await apiFetch('/sdapi/v1/progress');
        if (!res.ok) throw new Error('Progress fetch failed');
        const data = await res.json();
        const progress = data.progress || 0;
        progressFill.style.width = (progress * 100) + '%';
        progressStatus.innerText = `Step ${data.current_step || 0} / ${data.total_steps || '?'}`;

        if (startTime) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            elapsedTimeSpan.innerText = `⏱️ ${elapsed}s`;
        }

        if (data.current_image) {
            previewImage.src = 'data:image/png;base64,' + data.current_image;
            previewImage.style.display = 'block';
        }

        if (progress >= 1.0) {
            stopPolling();
            progressStatus.innerText = 'Finalizing...';
        }
    } catch (err) {
        console.warn('Progress poll error:', err);
    }
}

// ===== Generation =====
generateBtn.addEventListener('click', async () => {
    resultArea.style.display = 'none';
    placeholderImage.style.display = 'none';
    progressArea.style.display = 'block';
    previewImage.style.display = 'none';
    progressFill.style.width = '0%';
    progressStatus.innerText = 'Starting generation...';
    elapsedTimeSpan.innerText = '⏱️ 0.0s';
    stopPolling();

    startTime = Date.now();

    const payload = {
        prompt: promptTextarea.value,
        negative_prompt: negativePrompt.value,
        steps: parseInt(stepsInput.value),
        cfg_scale: parseFloat(cfgScaleInput.value),
        width: parseInt(widthInput.value),
        height: parseInt(heightInput.value),
        seed: parseInt(seedInput.value),
        sampler_name: samplerSelect.value,
        override_settings: {
            sd_model_checkpoint: modelSelect.value,
            CLIP_stop_at_last_layers: parseInt(clipSkipInput.value)
        }
    };

    if (window.selectedStyle) {
        payload.styles = [window.selectedStyle];
    }

    if (currentTask === 'img2img') {
        if (!referenceImageBase64) {
            alert('Please select a reference image for img2img.');
            progressArea.style.display = 'none';
            placeholderImage.style.display = 'flex';
            return;
        }
        payload.init_images = [referenceImageBase64];
        payload.denoising_strength = parseFloat(denoisingSlider.value);
        payload.resize_mode = 0;
    }

    const endpoint = currentTask === 'txt2img' ? '/sdapi/v1/txt2img' : '/sdapi/v1/img2img';

    try {
        pollingInterval = setInterval(pollProgress, 600);

        const response = await apiFetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`API error ${response.status}: ${await response.text()}`);
        }

        const data = await response.json();
        if (!data.images || data.images.length === 0) {
            throw new Error('No image returned');
        }

        const imageBase64 = data.images[0];
        generatedImage.src = 'data:image/png;base64,' + imageBase64;
        downloadLink.href = generatedImage.src;
        resultArea.style.display = 'block';
        progressArea.style.display = 'none';
        stopPolling();
        generatedImage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
        stopPolling();
        progressArea.style.display = 'none';
        placeholderImage.style.display = 'flex';
        alert('Generation failed: ' + error.message);
    }
});