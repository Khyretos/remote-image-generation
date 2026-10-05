const express = require('express');
const multer = require('multer');
const { build, mergeTags, PRESETS } = require('./lib/graphs');
const { Comfy } = require('./lib/comfy');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const stream = require('stream');

// --- Configuration ---
const PORT = process.env.PORT || 3000;
const COMFY_URL = process.env.COMFY_URL || 'http://gpu-pc:8188';
const OVMS_URL = process.env.OVMS_URL || 'http://ovms:8000';
const OVMS_KEY = process.env.OVMS_KEY || '';
const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB) || 12;
const OLLAMA_URL = process.env.OLLAMA_URL || ''; // the GPU PC's Ollama: unload its models before a run
const ADULT_USERS = (process.env.ADULT_USERS || '').split(',').map(u => u.trim().toLowerCase()).filter(Boolean);

// the GPU PC has one 16 GB GPU and 30 GB RAM: an Ollama model left loaded makes ComfyUI swap.
async function freeOllama() {
  if (!OLLAMA_URL) return;
  try {
    const ps = await (await fetch(`${OLLAMA_URL}/api/ps`, { signal: AbortSignal.timeout(5000) })).json();
    for (const m of ps.models || []) {
      await fetch(`${OLLAMA_URL}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m.name, keep_alive: 0 }), signal: AbortSignal.timeout(60000) });
      console.log(`unloaded Ollama model ${m.name}`);
    }
  } catch (e) {
    console.error('Ollama check failed:', e.message);
  }
}

// --- Identity & Helpers ---
function getSafeUserId(email) {
  if (!email) return null;
  let id = email.toLowerCase();
  // Keep [a-z0-9._-], replace everything else with "_"
  id = id.replace(/[^a-z0-9._-]/g, '_');
  return id;
}

function isAdultUser(email) {
  if (!email) return false;
  const lowerEmail = email.toLowerCase();
  return ADULT_USERS.includes(lowerEmail);
}

function isValidRating(rating, email) {
  if (!rating) return true; // default allowed
  if (isAdultUser(email)) return ['general', 'sensitive', 'explicit', 'questionable'].includes(rating);
  return ['general', 'sensitive'].includes(rating);
}

// --- Globals ---
const app = express();
const comfy = new Comfy(COMFY_URL);
const jobs = new Map(); // promptId -> job object
let jobCount = 0;

// SSE Clients: userId -> Set of Response objects
const sseClients = new Map();

// Multer config for memory storage
const storage = multer.memoryStorage();
const upload = multer({ 
  storage, 
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, or WebP images are allowed.'), false);
    }
  }
});

// --- Middleware ---
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Auth check for API routes
app.use('/api', (req, res, next) => {
  const email = req.headers['x-forwarded-email'] || req.headers['x-auth-request-email'];
  if (!email) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.userEmail = email;
  req.userId = getSafeUserId(email);
  if (!req.userId) {
    return res.status(400).json({ error: 'Invalid user identity' });
  }
  next();
});

// --- Global Event Listeners (Single Instance) ---

// 1. Message Events
// Finished jobs: read the outputs once from history. Used by the websocket listener and the
// poller (Claude rewrote this part: two drafts appended images twice and compared status_str
// against "Success" while ComfyUI sends "success").
async function finishFromHistory(job, entry) {
  if (job.finished) return;
  const st = entry.status || {};
  if (st.status_str === 'success') {
    job.images = Object.values(entry.outputs || {})
      .flatMap(o => o.images || [])
      .filter(i => i.type === 'output')
      .map(i => ({ filename: i.filename, subfolder: i.subfolder }));
    job.status = 'done';
    job.progress = 1;
  } else if (st.status_str === 'error') {
    const m = (st.messages || []).find(x => x[0] === 'execution_error');
    const interrupted = (st.messages || []).some(x => x[0] === 'execution_interrupted');
    job.status = interrupted ? 'cancelled' : 'error';
    job.error = interrupted ? undefined : (m?.[1]?.exception_message || 'ComfyUI reported an error');
  } else {
    return; // not finished yet
  }
  job.finished = true;
  notify(job);
}

comfy.on('message', async ({ type, data }) => {
  const job = data && jobs.get(data.prompt_id);
  if (!job || job.finished) return;
  try {
    if (type === 'execution_start') {
      job.status = 'running';
      notify(job);
    } else if (type === 'progress' && data.max) {
      job.progress = data.value / data.max;
      notify(job);
    } else if (type === 'execution_success' || type === 'execution_error' || type === 'execution_interrupted') {
      const h = await comfy.history(data.prompt_id);
      if (h[data.prompt_id]) await finishFromHistory(job, h[data.prompt_id]);
      else if (type === 'execution_error') { job.status = 'error'; job.error = data.exception_message; job.finished = true; notify(job); }
      else if (type === 'execution_interrupted') { job.status = 'cancelled'; job.finished = true; notify(job); }
    }
  } catch (e) {
    console.error('job update failed:', e.message);
  }
});

// 2. Preview Events
comfy.on('preview', (msg) => {
  const { promptId, mime, buffer } = msg;
  const job = jobs.get(promptId);
  
  if (job) {
    // Throttle previews: at most one per 1.5s per job
    const lastPreviewTime = job.lastPreviewTime || 0;
    if (Date.now() - lastPreviewTime >= 1500) {
      const base64 = buffer.toString('base64');
      notifyPreview(job, {
        promptId,
        url: `data:${mime};base64,${base64}`
      });
      job.lastPreviewTime = Date.now();
    }
  }
});

// 3. Polling fallback every 5 s, in case a websocket event was missed
setInterval(async () => {
  for (const job of jobs.values()) {
    if (job.finished) continue;
    try {
      const h = await comfy.history(job.promptId);
      if (h[job.promptId]) await finishFromHistory(job, h[job.promptId]);
    } catch { /* ComfyUI busy or down; try again next round */ }
  }
}, 5000);

// Helper to notify all SSE clients for a specific user's job
function notify(job) {
  const clients = sseClients.get(job.user);
  if (clients) {
    clients.forEach(res => {
      const payload = JSON.stringify(job);
      res.write(`event: job\ndata: ${payload}\n\n`);
    });
  }
}

function notifyPreview(job, previewData) {
  const clients = sseClients.get(job.user);
  if (clients) {
    clients.forEach(res => {
      const payload = JSON.stringify(previewData);
      res.write(`event: preview\ndata: ${payload}\n\n`);
    });
  }
}

// --- Routes ---

// 1. GET /api/me
app.get('/api/me', async (req, res) => {
  try {
    res.json({
      email: req.userEmail,
      adult: isAdultUser(req.userEmail)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. GET /api/presets
app.get('/api/presets', async (req, res) => {
  try {
    const presets = Object.entries(PRESETS).map(([id, label]) => ({
      id,
      label,
      width: PRESETS[id].width,
      height: PRESETS[id].height
    }));
    res.json(presets);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. POST /api/generate
app.post('/api/generate', upload.single('face'), async (req, res) => {
  try {
    const { preset, prompt, rating = 'general', seed, faceWeight = 0.85 } = req.body;

    // Validation
    if (!prompt || prompt.length > 2000) {
      return res.status(400).json({ error: 'Prompt is required and must be under 2000 characters.' });
    }
    if (!preset || !PRESETS[preset]) {
      return res.status(400).json({ error: 'Invalid preset.' });
    }
    if (!isValidRating(rating, req.userEmail)) {
      return res.status(403).json({ error: 'Rating not allowed for this user.' });
    }

    let faceTags = '';
    let faceBuffer = null;
    let faceFilename = null;

    if (req.file) {
      // Validate mimetype explicitly
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
        return res.status(400).json({ error: 'Invalid image format.' });
      }

      // Upload to ComfyUI
      const subfolder = `faces/${req.userId}`;
      const ext = path.extname(req.file.originalname).toLowerCase();
      const randomHex = crypto.randomBytes(8).toString('hex');
      faceFilename = `${randomHex}${ext}`;
      
      faceFilename = await comfy.upload(req.file.buffer, faceFilename, subfolder); // LoadImage name
      faceBuffer = req.file.buffer; // Keep for OVMS description
    }

    // Step 3a: Describe with OVMS if key exists and face provided
    if (OVMS_KEY && faceBuffer) {
      try {
        const describePrompt = "Describe this person's appearance as comma-separated Danbooru-style tags, at most 12, lowercase, nothing else. Cover: 1man or 1woman, skin tone (for example dark skin, brown skin, tan skin, pale skin), hair colour, hair length and style, facial hair, glasses, eye colour, build. Do not describe clothing, pose, background or age.";
        
        const response = await fetch(`${OVMS_URL}/v3/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${OVMS_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: "Coder",
            max_tokens: 120,
            temperature: 0.2,
            chat_template_kwargs: { enable_thinking: false },
            messages: [{
              role: "user",
              content: [
                { type: "text", text: describePrompt },
                { 
                  type: "image_url", 
                  image_url: { url: `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}` } 
                }
              ]
            }]
          }),
          signal: AbortSignal.timeout(90000)
        });

        if (!response.ok) throw new Error(`OVMS Error: ${response.status}`);
        const data = await response.json();
        const rawContent = data.choices[0]?.message?.content || '';
        
        // Parse tags
        const potentialTags = rawContent.split(/[,\n]+/).map(t => t.trim().toLowerCase()).filter(t => t);
        
        // Filter out forbidden words
        const forbidden = ['child', 'kid', 'teen', 'young', 'boy', 'girl', 'loli', 'shota', 'minor'];
        const cleanTags = potentialTags.filter(tag => {
          if (tag.startsWith('no ') || tag.startsWith('without ')) return false;
          if (forbidden.some(f => tag.includes(f))) return false;
          return true;
        });

        faceTags = mergeTags(cleanTags, prompt);
      } catch (e) {
        console.error('OVMS Description failed:', e.message);
        // Continue with no tags
      }
    }

    // Build Graph
    // Seed: parse with parseInt; if missing or NaN use crypto.randomInt(0, 2 ** 31)
    let finalSeed = parseInt(seed, 10);
    if (Number.isNaN(finalSeed) || finalSeed < 0) {
      finalSeed = crypto.randomInt(0, 2 ** 31);
    }

    // faceWeight: parseFloat, clamp to 0..1.2, default 0.85 when missing or NaN
    let finalFaceWeight = parseFloat(faceWeight);
    if (isNaN(finalFaceWeight)) finalFaceWeight = 0.85;
    if (finalFaceWeight < 0) finalFaceWeight = 0;
    if (finalFaceWeight > 1.2) finalFaceWeight = 1.2;

    const graph = build({
      preset,
      prompt,
      seed: finalSeed,
      rating,
      face: faceFilename || null,
      faceWeight: finalFaceWeight,
      faceTags: faceTags
    });

    // Set filename prefix
    // Timestamp: YYYYMMDD-HHMMSS in local time (pad every part)
    const now = new Date();
    const dateStr = 
      String(now.getFullYear()).padStart(4, '0') +
      String(now.getMonth() + 1).padStart(2, '0') +
      String(now.getDate()).padStart(2, '0') + '-' +
      String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0') +
      String(now.getSeconds()).padStart(2, '0');
    
    graph["20"].inputs.filename_prefix = `${req.userId}/${preset}/${dateStr}-${preset}`;

    // Queue Job
    await freeOllama();
    const promptId = await comfy.queue(graph);
    
    const newJob = {
      user: req.userId,
      preset,
      prompt, // Store full prompt
      created: Date.now(),
      status: 'queued',
      progress: 0,
      images: [],
      faceTags: faceTags,
      lastPreviewTime: 0
    };

    jobs.set(promptId, newJob);
    jobCount++;

    // Trim jobs Map to 500 entries (delete the oldest)
    if (jobs.size > 500) {
      const firstKey = jobs.keys().next().value;
      jobs.delete(firstKey);
    }

    // Logging
    console.log(`[${new Date().toISOString()}] Generate: user=${req.userId}, preset=${preset}, rating=${rating}, promptId=${promptId}`);

    res.json({ promptId, faceTags });

  } catch (err) {
    console.error('Generate error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// 4. GET /api/jobs
app.get('/api/jobs', async (req, res) => {
  try {
    const userJobs = Array.from(jobs.values())
      .filter(job => job.user === req.userId)
      .sort((a, b) => b.created - a.created)
      .slice(0, 50);
    
    res.json(userJobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. GET /api/jobs/:id
app.get('/api/jobs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const job = jobs.get(id);
    
    if (!job || job.user !== req.userId) {
      return res.status(404).json({ error: 'Job not found or unauthorized' });
    }
    
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. POST /api/jobs/:id/cancel
app.post('/api/jobs/:id/cancel', async (req, res) => {
  try {
    const { id } = req.params;
    const job = jobs.get(id);
    
    if (!job || job.user !== req.userId) {
      return res.status(404).json({ error: 'Job not found or unauthorized' });
    }

    if (job.status === 'running') {
      await comfy.interrupt();
      job.status = 'cancelled';
      notify(job);
    } else if (job.status === 'queued') {
      return res.status(409).json({ error: 'only a running job can be cancelled' });
    } else {
      return res.status(400).json({ error: 'Job cannot be cancelled in current state' });
    }

    res.json({ status: job.status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. GET /api/events (Server-Sent Events)
app.get('/api/events', (req, res) => {
  // Security: Use req.userId only, never query string
  const userId = req.userId;
  if (!userId) {
    return res.status(401).send('Unauthorized');
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  // Store client reference to remove on close
  const clientSet = new Set();
  let pingInterval = null;

  const sendEvent = (type, data) => {
    const payload = typeof data === 'object' ? JSON.stringify(data) : data;
    res.write(`event: ${type}\ndata: ${payload}\n\n`);
  };

  const sendPing = () => {
    res.write(': ping\n\n');
  };

  // Initial state
  const userJobs = Array.from(jobs.values()).filter(j => j.user === userId);
  userJobs.forEach(job => {
    clientSet.add(job.promptId);
    sendEvent('job', job);
  });

  // Interval for pings
  pingInterval = setInterval(sendPing, 20000);

  // Cleanup on close
  res.on('close', () => {
    clearInterval(pingInterval);
    const set = sseClients.get(userId);
    if (set) { set.delete(res); if (!set.size) sseClients.delete(userId); }
  });

  // Register client
  if (!sseClients.has(userId)) {
    sseClients.set(userId, new Set());
  }
  sseClients.get(userId).add(res);

});

// 8. GET /api/image
app.get('/api/image', async (req, res) => {
  try {
    const { promptId, filename } = req.query;
    // subfolder may be an empty string, so only require promptId and filename
    
    if (!promptId || !filename) {
      return res.status(400).json({ error: 'Missing parameters' });
    }

    const job = jobs.get(promptId);
    if (!job || job.user !== req.userId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Check if image belongs to this job
    const foundImage = job.images.find(img => img.filename === filename && img.subfolder === (req.query.subfolder || ''));
    if (!foundImage) {
      return res.status(404).json({ error: 'Image not found in job' });
    }

    // Stream from ComfyUI
    const imageUrl = `${COMFY_URL}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(req.query.subfolder || '')}&type=output`;
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    const response = await fetch(imageUrl, { signal: controller.signal });
    
    if (!response.ok) {
      clearTimeout(timeoutId);
      return res.status(500).json({ error: 'Failed to fetch image from ComfyUI' });
    }

    clearTimeout(timeoutId);

    // Copy headers except host
    const contentType = response.headers.get('content-type');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    
    // Pipe stream using Readable.fromWeb
    stream.Readable.fromWeb(response.body).pipe(res);

  } catch (err) {
    console.error('Image fetch error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// 9. Static files
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  // Ensure connection is established
  comfy.connect();
  console.log(`Kreative Studio server running on port ${PORT}`);
});
