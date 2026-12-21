// public/js/pose-motion.js: STU-M2 "Motion from text" in the Pose tab. Sends the prompt to /api/motion, plays the
// answer's OpenPose frames on a small canvas and offers the BVH and the frames (OpenPose JSON list) as downloads.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let last = null;
  let timer = null;

  function setError(msg) { $('error-msg-motion').textContent = msg || ''; }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'motion';
  }

  function play() {
    const K = window.KKPose;
    const canvas = $('motion-preview');
    canvas.hidden = false;
    const ctx = canvas.getContext('2d');
    let i = 0;
    clearInterval(timer);
    const draw = () => {
      const f = last.openpose[i % last.openpose.length];
      const img = K.raster.create(f.canvas_width, f.canvas_height);
      K.draw.drawOpenPose(img, K.posecheck.fromOpenPose(f));
      const off = document.createElement('canvas');
      off.width = f.canvas_width;
      off.height = f.canvas_height;
      off.getContext('2d').putImageData(new ImageData(img.data, f.canvas_width, f.canvas_height), 0, 0);
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
      i++;
    };
    draw();
    timer = setInterval(draw, 1000 / (last.fps || 20));
  }

  async function run() {
    setError('');
    const prompt = $('motion-prompt').value.trim();
    if (!prompt) {
      setError('Describe a movement first.');
      return;
    }
    $('motion-run').disabled = true;
    $('motion-summary').textContent = 'Making the motion…';
    try {
      const r = await fetch('/api/motion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, seconds: Number($('motion-seconds').value), seed: Math.floor(Math.random() * 100000) }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      last = { ...data, prompt };
      $('motion-summary').textContent = `${data.frames} frames, ${(data.frames / data.fps).toFixed(1)} s.`;
      $('motion-bvh').disabled = false;
      $('motion-frames').disabled = false;
      play();
    } catch (e) {
      $('motion-summary').textContent = '';
      setError('Motion failed: ' + e.message);
    } finally {
      $('motion-run').disabled = false;
    }
  }

  async function setup() {
    $('motion-seconds').addEventListener('input', () => {
      const v = Number($('motion-seconds').value);
      $('motion-seconds-val').textContent = v === 0 ? 'auto' : v + ' s';
    });
    $('motion-run').addEventListener('click', run);
    $('motion-prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    $('motion-bvh').addEventListener('click', () => last && download(slug(last.prompt) + '.bvh', last.bvh, 'text/plain'));
    $('motion-frames').addEventListener('click', () => last && download(slug(last.prompt) + '-openpose.json', JSON.stringify(last.openpose), 'application/json'));
    try {
      const info = await (await fetch('/api/motion/info')).json();
      if (!info.enabled) {
        $('motion-hint').textContent = 'Motion from text is not set up on this server yet (it needs the motion service).';
        $('motion-run').disabled = true;
      }
    } catch { /* the hint stays */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
