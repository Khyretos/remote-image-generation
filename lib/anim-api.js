const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const express = require('express');

const A = require('../public/js/pose/anim.js');
const IK = require('../public/js/pose/ik.js');
const BVH = require('../public/js/pose/bvh.js');
const GL = require('../public/js/pose/gltf.js');
const F = require('../public/js/pose/frames.js');
const R = require('../public/js/pose/raster.js');
const P = require('../public/js/pose/project.js');

const FORMATS = ['bvh', 'glb', 'strip', 'frames'];

function checkClip(clip) {
  if (typeof clip !== 'object' || clip === null || clip.version !== 1) {
    throw new Error('clip must be a version 1 clip.');
  }
  if (!Number.isInteger(clip.fps) || clip.fps < 1 || clip.fps > 60) {
    throw new Error('fps must be a whole number from 1 to 60.');
  }
  if (typeof clip.length !== 'number' || !Number.isFinite(clip.length) || clip.length <= 0 || clip.length > 60) {
    throw new Error('length must be a number of seconds above 0, up to 60.');
  }
  if (!Array.isArray(clip.keys)) {
    throw new Error('keys must be a list.');
  }
  if (clip.keys.length > 200) {
    throw new Error('A clip has at most 200 keys.');
  }
  const maxFrames = Math.round(clip.length * clip.fps);
  if (maxFrames > 1800) {
    throw new Error('A clip has at most 1800 frames (fps x length).');
  }
  const ikNames = Object.keys(IK.CHAINS);

  for (let i = 1; i <= clip.keys.length; i++) {
    const key = clip.keys[i - 1];
    if (key.pose == null || typeof key.pose !== 'object' || key.pose.version !== 1) {
      throw new Error('key ' + i + ': pose must be a version 1 pose.');
    }
    if (!A.EASES.includes(key.ease)) {
      throw new Error('key ' + i + ': unknown ease: ' + key.ease);
    }
    if (typeof key.t !== 'number' || !Number.isFinite(key.t)) {
      throw new Error('key ' + i + ': key time ' + key.t + ' is outside the clip.');
    }
    if (key.t < 0 || (clip.loop !== false && key.t >= clip.length) || (clip.loop === false && key.t > clip.length)) {
      throw new Error('key ' + i + ': key time ' + key.t + ' is outside the clip.');
    }
    if (key.ik !== undefined) {
      if (typeof key.ik !== 'object' || key.ik === null) {
        throw new Error('key ' + i + ': ik must map l_arm, r_arm, l_leg or r_leg to [x, y, z].');
      }
      const ikKeys = Object.keys(key.ik);
      for (const k of ikKeys) {
        if (!ikNames.includes(k)) {
          throw new Error('key ' + i + ': ik must map l_arm, r_arm, l_leg or r_leg to [x, y, z].');
        }
        const v = key.ik[k];
        if (!Array.isArray(v) || v.length !== 3 || !Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) {
          throw new Error('key ' + i + ': ik must map l_arm, r_arm, l_leg or r_leg to [x, y, z].');
        }
      }
    }
  }

  const loop = clip.loop !== false;
  const sortedKeys = [...clip.keys].sort((a, b) => a.t - b.t);
  
  return {
    version: 1,
    fps: clip.fps,
    length: clip.length,
    loop,
    keys: sortedKeys.map((k) => ({ t: k.t, pose: k.pose, ease: k.ease, ...(k.ik ? { ik: k.ik } : {}) }))
  };
}

function checkView(view = {}) {
  let width = view.width ?? 256;
  let height = view.height ?? 384;
  let cols = view.cols;

  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error('width and height must be whole numbers from 32 to 1024.');
  }
  if (width < 32 || width > 1024 || height < 32 || height > 1024) {
    throw new Error('width and height must be whole numbers from 32 to 1024.');
  }
  if (cols !== undefined && (!Number.isInteger(cols) || cols < 1 || cols > 60)) {
    throw new Error('cols must be a whole number from 1 to 60.');
  }

  return {
    yaw: view.yaw ?? 0,
    pitch: view.pitch ?? 0,
    width,
    height,
    ...(cols !== undefined && { cols })
  };
}

function slug(name) {
  let s = String(name || '');
  s = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'clip';
}

function render(clip, format, opts) {
  const c = checkClip(clip);
  const v = checkView(opts.view);
  const hands = !!opts.hands;

  if (format === 'bvh') {
    const body = Buffer.from(BVH.toBVH(c, { hands }));
    return { body, type: 'text/plain; charset=utf-8', ext: '.bvh' };
  }
  if (format === 'glb') {
    const body = Buffer.from(GL.toGLB(c, { hands }));
    return { body, type: 'model/gltf-binary', ext: '.glb' };
  }
  if (format === 'strip') {
    const img = F.strip(c, v);
    const body = Buffer.from(R.encodePNG(img, zlib.deflateSync));
    return { body, type: 'image/png', ext: '.png' };
  }
  if (format === 'frames') {
    const seq = F.sequence(c, v);
    const frames = seq.map((s) => ({
      t: s.t,
      openpose: P.openposeJSON(s.keypoints)
    }));
    return {
      body: { fps: c.fps, frames },
      type: 'application/json',
      ext: '-openpose.json'
    };
  }
  throw new Error('format must be one of bvh, glb, strip, frames.');
}

function animRouter({ dataDir }) {
  const router = express.Router();

  const baseFolder = (req) => path.join(dataDir, 'anims', req.userId);

  router.get('/anim/info', (req, res) => {
    try {
      res.json({ eases: A.EASES, formats: FORMATS });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/anim/sample', async (req, res) => {
    try {
      const { clip, t } = req.body;
      if (typeof t !== 'number' || !Number.isFinite(t)) {
        throw new Error('t must be a number of seconds.');
      }
      const c = checkClip(clip);
      const pose = A.sample(c, t);
      res.json({ pose });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/anim/export', async (req, res) => {
    try {
      const { clip, format, hands, view, name } = req.body;
      const out = render(clip, format, { hands, view });
      
      const filename = slug(name) + out.ext;
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      if (format === 'frames') {
        res.json(out.body);
      } else {
        res.type(out.type).send(out.body);
      }
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/anims', async (req, res) => {
    try {
      const folder = path.join(baseFolder(req));
      let anims = [];

      if (await fs.access(folder).then(() => true).catch(() => false)) {
        const files = await fs.readdir(folder);
        for (const file of files) {
          if (file === 'meta.json') continue;
          const metaPath = path.join(folder, file, 'meta.json');
          try {
            const meta = JSON.parse(await fs.readFile(metaPath, 'utf-8'));
            anims.push(meta);
          } catch {
            // skip broken meta.json
          }
        }
        anims.sort((a, b) => new Date(b.provenance.created) - new Date(a.provenance.created));
      }

      res.json({ anims });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/anims', async (req, res) => {
    try {
      const { name, clip, view, provenance } = req.body;
      let n = String(name || '').trim();
      if (n.length < 1 || n.length > 80) {
        throw new Error('Give the clip a name (up to 80 characters).');
      }
      const c = checkClip(clip);
      const v = checkView(view);
      const id = crypto.randomUUID();

      const meta = {
        id,
        name: n,
        clip: c,
        view: v,
        provenance: {
          source: String(provenance?.source || 'editor'),
          parent: provenance?.parent || null,
          by: req.userEmail,
          created: new Date().toISOString()
        }
      };

      const folder = path.join(baseFolder(req), id);
      await fs.mkdir(folder, { recursive: true });

      await fs.writeFile(path.join(folder, 'meta.json'), JSON.stringify(meta, null, 2));
      const { body: bvhBody } = render(c, 'bvh', { hands: !!provenance?.hands, view: v });
      await fs.writeFile(path.join(folder, 'clip.bvh'), bvhBody);
      const { body: glbBody } = render(c, 'glb', { hands: !!provenance?.hands, view: v });
      await fs.writeFile(path.join(folder, 'clip.glb'), glbBody);
      const { body: stripBody } = render(c, 'strip', { view: v });
      await fs.writeFile(path.join(folder, 'strip.png'), stripBody);
      const { body: framesBody } = render(c, 'frames', { view: v });
      await fs.writeFile(path.join(folder, 'frames.json'), JSON.stringify(framesBody, null, 2));

      res.status(201).json({ id });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/anims/:id', async (req, res) => {
    try {
      const { id } = req.params;
      if (!/^[0-9a-f-]{36}$/.test(id)) {
        return res.status(404).json({ error: 'No such clip.' });
      }
      const folder = path.join(baseFolder(req), id);
      const metaPath = path.join(folder, 'meta.json');
      if (!(await fs.access(metaPath).then(() => true).catch(() => false))) {
        return res.status(404).json({ error: 'No such clip.' });
      }
      const meta = JSON.parse(await fs.readFile(metaPath, 'utf-8'));
      res.json(meta);
    } catch (e) {
      res.status(404).json({ error: 'No such clip.' });
    }
  });

  router.get('/anims/:id/:file', async (req, res) => {
    try {
      const { id, file } = req.params;
      if (!/^[0-9a-f-]{36}$/.test(id)) {
        return res.status(404).json({ error: 'No such file.' });
      }
      const allowed = ['clip.bvh', 'clip.glb', 'strip.png', 'frames.json'];
      if (!allowed.includes(file)) {
        return res.status(404).json({ error: 'No such file.' });
      }
      const folder = path.join(baseFolder(req), id);
      const filePath = path.join(folder, file);
      if (!(await fs.access(filePath).then(() => true).catch(() => false))) {
        return res.status(404).json({ error: 'No such file.' });
      }
      const ext = path.extname(file);
      let contentType = 'application/octet-stream';
      if (ext === '.bvh') contentType = 'text/plain; charset=utf-8';
      else if (ext === '.glb') contentType = 'model/gltf-binary';
      else if (ext === '.png') contentType = 'image/png';
      else if (ext === '.json') contentType = 'application/json';

      res.setHeader('Content-Type', contentType);
      await fs.readFile(filePath).then((d) => res.send(d));
    } catch (e) {
      res.status(404).json({ error: 'No such file.' });
    }
  });

  router.delete('/anims/:id', async (req, res) => {
    try {
      const { id } = req.params;
      if (!/^[0-9a-f-]{36}$/.test(id)) {
        return res.status(404).json({ error: 'No such clip.' });
      }
      const folder = path.join(baseFolder(req), id);
      await fs.rm(folder, { recursive: true, force: true });
      res.json({ ok: true });
    } catch (e) {
      res.status(404).json({ error: 'No such clip.' });
    }
  });

  return router;
}

module.exports = { animRouter, checkClip, checkView, render, slug };
