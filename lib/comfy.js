const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { randomUUID } = require('crypto');

class Comfy extends EventEmitter {
  constructor(baseUrl) {
    super();
    this.baseUrl = baseUrl.replace(/\/$/, '');
    
    // Derive WS URL: http -> ws, https -> wss
    const protocol = this.baseUrl.startsWith('https') ? 'wss' : 'ws';
    const host = this.baseUrl.replace(/^https?:\/\//, '');
    this.clientId = randomUUID();
    this.wsUrl = `${protocol}://${host}/ws?clientId=${this.clientId}`;
    this.ws = null;
    this.reconnectTimer = null;
    this.isClosed = false;
    this._currentPromptId = null;
  }

  _generateErrorBody(errorResponse) {
    let message = errorResponse.error?.message || 'Unknown error';
    if (errorResponse.node_errors) {
      for (const [nodeId, nodeErr] of Object.entries(errorResponse.node_errors)) {
        const nodeMsg = nodeErr.errors?.[0]?.message || `Node ${nodeId} failed`;
        message += `\n[${nodeId}] ${nodeMsg}`;
      }
    }
    return new Error(message);
  }

  async _fetch(endpoint, options = {}) {
    // Fixed by Claude after two drafts kept a manual AbortController and always sent JSON headers
    const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers };
    let response;
    try {
      response = await fetch(`${this.baseUrl}${endpoint}`, { ...options, headers, signal: AbortSignal.timeout(30000) });
    } catch (err) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') throw new Error(`ComfyUI did not answer ${endpoint} within 30 s`);
      throw err;
    }
    const text = await response.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!response.ok) {
      throw typeof body === 'object' && body ? this._generateErrorBody(body) : new Error(`ComfyUI ${response.status}: ${String(body).slice(0, 300)}`);
    }
    return body;
  }

  async queue(graph, promptId) {
    // promptId (optional): our own id, so a job can be tracked before ComfyUI has accepted it
    const result = await this._fetch('/prompt', {
      method: 'POST',
      body: JSON.stringify({ prompt: graph, client_id: this.clientId, ...(promptId ? { prompt_id: promptId } : {}) })
    });
    
    if (result.number === undefined) {
      throw new Error('Invalid response from queue endpoint');
    }
    
    return result.prompt_id;
  }

  async upload(buffer, filename, subfolder = '') {
    const ext = filename.split('.').pop().toLowerCase();
    let mimeType = 'image/jpeg';
    if (ext === 'png') mimeType = 'image/png';
    else if (ext === 'webp') mimeType = 'image/webp';

    const formData = new FormData();
    const blob = new Blob([buffer], { type: mimeType });
    formData.append('image', blob, filename);
    formData.append('subfolder', subfolder);
    formData.append('overwrite', 'true');

    const response = await fetch(`${this.baseUrl}/upload/image`, {
      method: 'POST',
      body: formData, // FormData sets its own multipart Content-Type
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Upload failed: ${text}`);
    }

    const json = await response.json();
    return `${json.subfolder ? json.subfolder + '/' : ''}${json.name}`;
  }

  async history(promptId) {
    return await this._fetch(`/history/${encodeURIComponent(promptId)}`);
  }

  async queueLength() {
    const data = await this._fetch('/queue');
    return data.queue_pending.length + data.queue_running.length;
  }

  async interrupt() {
    const response = await fetch(`${this.baseUrl}/interrupt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    // POST /interrupt returns an empty body, so we don't parse JSON
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Interrupt failed: ${text}`);
    }
  }

  async stats() {
    return await this._fetch('/system_stats');
  }

  connect() {
    if (this.isClosed) return;
    
    // Clear any pending reconnect timer
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
    // If a socket exists but is closed, close it explicitly before opening a new one
    if (this.ws && this.ws.readyState === WebSocket.CLOSED) {
      this.ws = null;
    }

    this.ws = new WebSocket(this.wsUrl);

    this.ws.onopen = () => {
      console.log(`WebSocket connected to ${this.wsUrl}`);
    };

    this.ws.onmessage = (event) => {
      if (event.data instanceof Buffer) {
        this._handleBinaryPreview(event.data);
      } else {
        try {
          const json = JSON.parse(event.data);
          this.emit('message', json);
          
          // Track current prompt ID based on message types
          if (json.type === 'execution_start') {
            this._currentPromptId = json.data.prompt_id;
          } else if (json.type === 'executing') {
            if (json.data.node !== null) {
              this._currentPromptId = json.data.prompt_id;
            } else {
              // node is null means the prompt finished
              this._currentPromptId = null;
            }
          }
        } catch (e) {
          console.error('Failed to parse WebSocket message:', e);
        }
      }
    };

    this.ws.onclose = () => {
      console.log('WebSocket closed');
      if (!this.isClosed) {
        this._reconnect();
      }
    };

    this.ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  }

  _reconnect() {
    if (this.isClosed) return;
    console.log('Attempting to reconnect...');
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, 3000);
  }

  close() {
    this.isClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  _handleBinaryPreview(buffer) {
    if (buffer.length < 8) return;

    // Bytes 0-3: Big-endian uint32 event type
    const eventType = buffer.readUInt32BE(0);
    // Bytes 4-7: Big-endian uint32 format
    const format = buffer.readUInt32BE(4);

    if (eventType !== 1) {
      console.warn('Unknown preview event type:', eventType);
      return;
    }

    const imageBuffer = buffer.slice(8);
    let mimeType = 'image/jpeg';
    if (format === 2) {
      mimeType = 'image/png';
    }

    const payload = {
      promptId: this._currentPromptId,
      mime: mimeType,
      buffer: imageBuffer
    };

    this.emit('preview', payload);
  }
}

module.exports = { Comfy };
