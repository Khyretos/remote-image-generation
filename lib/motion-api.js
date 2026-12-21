// STU-M2: text to motion in the Studio. The motion service (Kompanion tools/motion, MoMask on the CPU) turns a prompt
// into a clip; this route checks the request, calls it and adds OpenPose keypoints per frame (front view) so the pose
// tools and ControlNet can use the motion (STU-M4: motion to images). The BVH is passed through for Blender and engines.
const express = require('express');

const MAX_SECONDS = 9.8;
// HumanML3D joint index for each OpenPose BODY18 point (nose, eyes and ears are made from the head below)
const BODY = { 1: 12, 2: 17, 3: 19, 4: 21, 5: 16, 6: 18, 7: 20, 8: 2, 9: 5, 10: 8, 11: 1, 12: 4, 13: 7 };

function checkRequest(b) {
  if (!b || typeof b !== 'object') throw new Error('Send a JSON object.');
  const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';
  if (!prompt || prompt.length > 300) throw new Error('prompt must be 1 to 300 characters.');
  const seconds = b.seconds === undefined ? 0 : b.seconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || !(seconds === 0 || (seconds >= 1 && seconds <= MAX_SECONDS))) {
    throw new Error('seconds is 0 (the model picks) or 1 to 9.8.');
  }
  const seed = b.seed === undefined ? 1 : b.seed;
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 31) throw new Error('seed must be a whole number from 0.');
  return { prompt, seconds, seed };
}

// joints: frames x 22 x [x, y, z], metres, y up, the person facing +z. Front view: the character's left (+x) is on the
// image right. One scale and offset for the whole clip, so the figure moves and the canvas does not.
function toOpenPose(joints, { width = 512, height = 768, margin = 0.08 } = {}) {
  const pts = (j) => {
    // HumanML3D's head joint sits low in the skull, close to the neck: a face drawn there read as the back of a head
    // in ControlNet (every frame of the first jump test came out from behind), so the face is put higher up.
    const head = [j[12][0] + 1.6 * (j[15][0] - j[12][0]), j[12][1] + 1.6 * (j[15][1] - j[12][1])];
    const side = [j[16][0] - j[17][0], j[16][2] - j[17][2]];
    const n = Math.hypot(side[0], side[1]) || 1;
    const sx = side[0] / n;
    const p = [];
    p[0] = [head[0], head[1]];
    for (const [k, i] of Object.entries(BODY)) p[k] = [j[i][0], j[i][1]];
    p[14] = [head[0] - 0.035 * sx, head[1] + 0.035];
    p[15] = [head[0] + 0.035 * sx, head[1] + 0.035];
    p[16] = [head[0] - 0.075 * sx, head[1] + 0.02];
    p[17] = [head[0] + 0.075 * sx, head[1] + 0.02];
    return p;
  };
  const all = joints.map(pts);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of all) for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = Math.min((width * (1 - 2 * margin)) / Math.max(x1 - x0, 1e-6), (height * (1 - 2 * margin)) / Math.max(y1 - y0, 1e-6));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return all.map((p) => ({
    canvas_width: width,
    canvas_height: height,
    people: [{
      pose_keypoints_2d: p.flatMap(([x, y]) => [width / 2 + (x - cx) * s, height / 2 - (y - cy) * s, 1]),
      hand_left_keypoints_2d: [],
      hand_right_keypoints_2d: [],
    }],
  }));
}

function motionRouter({ motionUrl = '', fetch: fetchImpl = globalThis.fetch } = {}) {
  const router = express.Router();
  router.get('/motion/info', (req, res) => res.json({ enabled: Boolean(motionUrl), maxSeconds: MAX_SECONDS }));
  router.post('/motion', async (req, res) => {
    let body;
    try {
      body = checkRequest(req.body);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    if (!motionUrl) return res.status(503).json({ error: 'Motion from text is not set up yet (no motion service).' });
    try {
      const r = await fetchImpl(motionUrl + '/motion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(502).json({ error: `The motion service failed: ${data.error || 'HTTP ' + r.status}` });
      res.json({ fps: data.fps, frames: data.joints.length, bvh: data.bvh, openpose: toOpenPose(data.joints) });
    } catch (e) {
      res.status(502).json({ error: 'The motion service did not answer: ' + e.message });
    }
  });
  return router;
}

module.exports = { motionRouter, toOpenPose, checkRequest, MAX_SECONDS };
