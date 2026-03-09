const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const API_TARGET = process.env.API_TARGET || 'https://your-sdnext-instance.com';
const DISABLE_AUTH = process.env.DISABLE_AUTH === 'true';

console.log(`🚀 Proxying API requests to: ${API_TARGET}`);
console.log(`🔐 Login page ${DISABLE_AUTH ? 'disabled' : 'enabled'}`);

app.use(
  '/sdapi',
  createProxyMiddleware({
    target: API_TARGET,
    changeOrigin: true,
    secure: process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0',
    onProxyReq: (proxyReq, req, res) => {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    },
  })
);

// Inject DISABLE_AUTH into index.html
app.get('/', (req, res) => {
  let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  html = html.replace('<!-- AUTH_CONFIG -->', `<script>window.DISABLE_AUTH = ${DISABLE_AUTH};</script>`);
  res.send(html);
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🌐 Frontend server running at http://localhost:${PORT}`);
});