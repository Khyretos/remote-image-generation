// One GPU (the GPU PC, 16 GB) shared by ComfyUI, HeartMuLa and MOSS: only one of them fits at a time.
// Drafted by the local Coder; Claude rewrote the mutex (the draft let two waiting callers run at once
// and cleared the lock under a queued turn) and the URL handling (new URL() + '/x' gave '//x').

class Gpu {
  constructor({ comfyUrl, musicUrl, sfxUrl }) {
    this._tail = Promise.resolve(); // end of the chain of turns
    this._running = 0;
    const trim = (u) => String(u).replace(/\/+$/, '');
    this._comfyUrl = trim(comfyUrl);
    this._musicUrl = trim(musicUrl);
    this._sfxUrl = trim(sfxUrl);
  }

  /**
   * Executes a function exclusively after ensuring other services are unloaded.
   * @param {string} owner - "comfy", "music", or "sfx"
   * @param {Function} fn - The async function to run
   */
  async exclusive(owner, fn) {
    const run = async () => {
      this._running++;
      try {
        // Free what the OTHER services hold before this turn starts
        if (owner === 'comfy') {
          await this._unloadServices(['music', 'sfx']);
        } else {
          await this._freeComfy();
          this._comfyFamily = null;
          await this._unloadService(owner === 'music' ? 'sfx' : 'music');
        }
        const result = await fn();
        // A ComfyUI turn keeps the card until ComfyUI's own queue is empty
        if (owner === 'comfy') await this._waitForComfyQueueClear();
        return result;
      } finally {
        this._running--;
      }
    };
    // Chain after the previous turn, whether it succeeded or failed
    const turn = this._tail.then(run, run);
    this._tail = turn.catch(() => {});
    return turn;
  }

  /**
   * Helper to POST /free to ComfyUI
   */
  async _freeComfy() {
    try {
      await fetch(`${this._comfyUrl}/free`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
        signal: AbortSignal.timeout(30000),
      });
    } catch (e) {
      console.warn('Failed to free ComfyUI:', e.message);
    }
  }

  /**
   * Helper to POST /unload to Music or SFX
   */
  async _unloadService(service) {
    const url = service === 'music' ? this._musicUrl : this._sfxUrl;
    if (!url) return; // that service is not set up
    try {
      await fetch(`${url}/unload`, {
        method: 'POST',
        signal: AbortSignal.timeout(60000),
      });
    } catch (e) {
      console.warn(`Failed to unload ${service}:`, e.message);
    }
  }

  /**
   * Helper to POST /unload to both Music and SFX
   */
  async _unloadServices(services) {
    for (const svc of services) {
      await this._unloadService(svc);
    }
  }

  /**
   * Polls ComfyUI queue until empty or timeout reached.
   */
  async _waitForComfyQueueClear() {
    const startTime = Date.now();
    const maxTime = 30 * 60 * 1000; // 30 minutes

    while (true) {
      const elapsed = Date.now() - startTime;
      if (elapsed > maxTime) break;

      try {
        const res = await fetch(`${this._comfyUrl}/queue`, { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`Comfy queue check failed: ${res.status}`);
        
        const data = await res.json();
        if (data.queue_running.length === 0 && data.queue_pending.length === 0) {
          return; // Queue is empty
        }
      } catch (e) {
        console.warn('Error checking Comfy queue:', e.message);
      }

      await new Promise(resolve => setTimeout(resolve, 3000)); // Wait 3 seconds
    }
  }

  /**
   * Runs a music generation request.
   */
  async music(params, onStart) {
    return this.exclusive('music', async () => {
      onStart?.();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20 * 60 * 1000); // 20 mins

      try {
        const res = await fetch(`${this._musicUrl}/music`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Music API error ${res.status}: ${text.substring(0, 300)}`);
        }

        return await res.json();
      } catch (e) {
        clearTimeout(timeoutId);
        throw e;
      }
    });
  }

  /**
   * Runs a sound effect generation request.
   */
  async sfx(params, onStart) {
    return this.exclusive('sfx', async () => {
      onStart?.();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10 * 60 * 1000); // 10 mins

      try {
        const res = await fetch(`${this._sfxUrl}/sfx`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`SFX API error ${res.status}: ${text.substring(0, 300)}`);
        }

        return await res.json();
      } catch (e) {
        clearTimeout(timeoutId);
        throw e;
      }
    });
  }

  /**
   * Queues a ComfyUI prompt.
   */
  // family: "image" or "video". Switching model family frees ComfyUI first, so the SDXL and
  // Wan weights never sit on the 16 GB card together (that spilled Wan into RAM).
  async comfyTurn(fn, family = 'image') {
    return this.exclusive('comfy', async () => {
      if (this._comfyFamily && this._comfyFamily !== family) await this._freeComfy();
      this._comfyFamily = family;
      return fn();
    });
  }

  /**
   * Fetches a generated file from Music or SFX service.
   */
  async fetchFile(kind, name) {
    const baseUrl = kind === 'music' ? this._musicUrl : this._sfxUrl;
    const path = `${baseUrl}/files/${encodeURIComponent(name)}`;
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60 * 1000); // 60s

    try {
      const res = await fetch(path, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`Fetch file error ${res.status}`);
      }
      return res;
    } catch (e) {
      clearTimeout(timeoutId);
      throw e;
    }
  }

  /**
   * Returns true if a turn is currently running.
   */
  busy() {
    return this._running > 0;
  }
}

module.exports = { Gpu };
