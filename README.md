# SD.Next Simple Frontend

A clean, modern, and mobile‑friendly web interface for [SD.Next](https://github.com/vladmandic/sdnext).  
It uses a built‑in Node.js proxy to avoid CORS issues – you only need to point it to your SD.Next instance.

![screenshot](./images/image.png)

## ✨ Features

- 🌙 Dark / light theme (persists in browser)

- 🖼️ Live progress preview with step counter and elapsed timer

- 📝 Text‑to‑Image and 🖼️ Image‑to‑Image tabs

- ⚙️ Advanced settings (steps, CFG, seed, sampler, CLIP skip) in an accordion

- 🧩 LoRAs & Embeddings as clickable tags (add to prompt)

- 🎨 Model & style selection with loading indicator

  - Style dropdown includes thumbnail previews – hover over an image to see a larger version

- 📱 Fully responsive – works great on phones and desktops

- 🔧 Custom tooltips on every control for clarity (modern, top‑left)

- ✨ Configurable prompt enhancer (Ollama / OpenAI‑compatible) – improve your prompts with AI

- 🖼️ Img2Img with drag‑and‑drop image upload, live reference preview, and denoising slider

- 🔒 Optional login page – can be toggled off via environment variable for testing or when authentication is handled elsewhere

- 🐳 Easy Docker deployment – set your backend URL with an environment variable

## 🚀 Quick Start with Docker

1. **Clone or download** this repository.
2. **Edit** `docker-compose.yml` and change `API_TARGET` to your SD.Next URL (e.g., `https://sd.your-domain.com`).
3. Run:

   ```bash
   docker-compose up -d
    ```

4. Open `<http://your-server-ip:3000>` and start generating!

## 🛠️ Manual (without Docker)

1. Install [Node.js](https://nodejs.org/) (version 18 or later).

2. In the project folder:

    ```bash
    npm install
    ```

3. Set the environment variable (optional – defaults to `<https://your-sdnext-instance.com>`):

    ```bash
    export API_TARGET=<https://your-sdnext-instance.com>
    ```

4. Start the server:

    ```bash
    npm start
    ```

5. Visit `<http://localhost:3000>`.

## 🔧 Configuration

All configuration is done via environment variables (can be set in `docker-compose.yml` or your shell).

|Variable| Description| Default|
| -|-|-|
|`API_TARGET`| Your SD.Next backend URL (e.g., `<https://sd.your-domain.com>`).| `<https://your-sdnext-instance.com>`|
|`DISABLE_AUTH`| Set to `true` to bypass the login page (useful for testing or if you handle authentication at the proxy level).| `false`|
|`PORT`| The port the frontend server listens on.| `3000`|
|`NODE_TLS_REJECT_UNAUTHORIZED`| Set to `0` if your backend uses a self‑signed certificate (not recommended for production).| (unset)|

## Example `docker-compose.yml`

```yaml
version: '3.8'

services:
  frontend:
    build: .
    container_name: sdnext-frontend
    ports:
      - "3000:3000"
    environment:
      - API_TARGET=https://sd.your-domain.com
      - DISABLE_AUTH=false
      # - NODE_TLS_REJECT_UNAUTHORIZED=0  # uncomment for self‑signed certs
    restart: unless-stopped
```

## 📖 Usage

### Login

- If `DISABLE_AUTH=false`, you'll be prompted for your SD.Next credentials (the ones used with `--auth`). The credentials are stored in `sessionStorage` and cleared when you close the browser tab.

- Use the **Logout** button (🚪) in the header to clear the session and return to the login page.

### Tabs

- **Text to Image** – generate from a text prompt.

- **Image to Image** – upload a reference image and use the denoising slider to control how much the image changes.

### Common Settings

- **Prompt / Negative prompt** – describe what you want (and don't want).

- **Model** – select from available models (loaded from your SD.Next instance).

- **Style** – choose a predefined style; the dropdown shows a thumbnail preview. Hover over the thumbnail to see a larger preview.

- **Aspect ratio** – quick presets (1:1, 2:3, 3:2, 1:1 HD). You can also manually adjust width/height (must be multiples of 64).

- **Advanced settings** – steps, CFG scale, seed, sampler, CLIP skip (collapsible).

- **LoRAs & Embeddings** – click any tag to insert it into your prompt with the correct syntax.

### Generation

- Click **Generate** – the image will appear on the right with a live progress preview (step count, elapsed time, and intermediate image).

- Once finished, you can **download** the image.

### Prompt Enhancer

Click the ⚙️ icon in the header to configure the prompt enhancer:

- Enable/disable.

- Base URL (e.g., `<http://localhost:11434>` for Ollama, or `<https://api.openai.com/v1>` for OpenAI).

- Model name (e.g., `llama3`, `gpt-3.5-turbo`).

- API key (if required).

- System prompt (customise how the LLM improves your prompts).

- After saving, click the ✨ **Enhance** button below the prompt to have the LLM rewrite your prompt.

## 📁 Project Structure

```text
.
├── public/
│   ├── index.html          # Main HTML
│   ├── css/
│   │   └── style.css       # All styles (dark/light theme, layout, custom dropdown, etc.)
│   └── js/
│       └── main.js          # All JavaScript (auth, API calls, UI logic)
├── server.js                # Express server with proxy and auth injection
├── package.json
├── Dockerfile
├── docker-compose.yml
└── README.md
```

## 📄 License

```text
MIT License

Copyright (c) 2026 Khyretos

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
