// KS-01: Kreative Studio's jobs go through Kompanion's Studio service API (placement, GPU
// scheduler, "Studio runs on"). Drafted by the local Coder; Claude fixed videoFrames and the retry count.

function presetType(preset) {
  const map = { oc: 'oc-sheet', portrait: 'vn-portrait', scene: 'vn-scene', video: 'video' };
  return map.hasOwnProperty(preset) ? map[preset] : null;
}

function sizeName(w, h) {
  if (w > h) return 'wide';
  if (w < h) return 'tall';
  return 'square';
}

function videoFrames(seconds) {
  return Math.floor(Math.floor(seconds * 24) / 4) * 4 + 1;
}

function jobState(run) {
  const state = run.state;
  if (state === 'done') {
    return { status: 'done', finished: true };
  }
  if (state === 'failed') {
    return { status: 'error', finished: true, error: run.error || 'failed' };
  }
  return { status: 'running', finished: false };
}

class Kompanion {
  constructor({ url, token, pollMs = 2000 }) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.token = token || '';
    this.pollMs = pollMs;
  }

  get enabled() {
    return Boolean(this.url && this.token);
  }

  async _call(method, path, email, { body, json } = {}) {
    const headers = {
      Authorization: `Bearer ${this.token}`,
      'X-Studio-User': email
    };
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000);
    try {
      const r = await fetch(`${this.url}/api/studio/service${path}`, {
        method,
        headers,
        body,
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (!r.ok) {
        let msg = `Kompanion answered ${r.status}`;
        try {
          const text = await r.text();
          const err = JSON.parse(text).error;
          if (err) msg = err;
        } catch {
          // ignore parse errors
        }
        throw new Error(msg);
      }
      return r;
    } catch (e) {
      clearTimeout(timeoutId);
      throw e;
    }
  }

  async makeImage(email, { type, prompt, size, rating, seed, length, face, faceWeight }) {
    const fd = new FormData();
    fd.append('type', type);
    fd.append('prompt', prompt);
    fd.append('size', size);
    if (rating !== undefined && rating !== null) fd.append('rating', String(rating));
    if (seed !== undefined && seed !== null) fd.append('seed', String(seed));
    if (length !== undefined && length !== null) fd.append('length', String(length));
    if (face) {
      fd.append('face', new Blob([face.buffer], { type: face.mime }), face.name);
    }
    if (faceWeight !== undefined && faceWeight !== null) {
      fd.append('face_weight', String(faceWeight ?? 0.85));
    }
    const r = await this._call('POST', '/make', email, { body: fd });
    return (await r.json()).ids[0];
  }

  async makeAudio(email, { kind, prompt, lyrics, seconds }) {
    const r = await this._call('POST', '/audio', email, {
      json: { kind, prompt, lyrics, seconds }
    });
    return (await r.json()).ids[0];
  }

  async run(email, id) {
    const r = await this._call('GET', `/runs/${encodeURIComponent(id)}`, email);
    return r.json();
  }

  async file(email, id, n) {
    return this._call('GET', `/runs/${encodeURIComponent(id)}/files/${Number(n)}`, email);
  }

  async follow(email, id, job, notify) {
    let failures = 0;
    while (!job.finished) {
      let run;
      try {
        run = await this.run(email, id);
      } catch (e) {
        failures++;
        if (failures >= 5) {
          job.status = 'error';
          job.error = e.message;
          job.finished = true;
          notify(job);
          return;
        }
        await new Promise(r => setTimeout(r, this.pollMs));
        continue;
      }
      failures = 0;
      const st = jobState(run);
      if (st.status !== job.status) {
        Object.assign(job, st);
        if (st.status === 'done') {
          job.progress = 1;
          job.outputs = Array.isArray(run.outputs) ? run.outputs : [];
          job.gpu = run.gpu;
        }
        notify(job);
      }
      if (job.finished) break;
      await new Promise(r => setTimeout(r, this.pollMs));
    }
  }
}

module.exports = { Kompanion, presetType, sizeName, videoFrames, jobState };
