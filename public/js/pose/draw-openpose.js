(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});
  const need = (name, file) => (NS ? NS[name] : require(file));

  // --- Helpers ---

  function hsvToRgb(h, s, v) {
    let i = Math.floor(h * 6);
    let f = h * 6 - i;
    let q = 1 - f;
    let t = f;
    let r, g, b;

    if (i % 6 === 0) { r = 1; g = t; b = 0; }
    else if (i % 6 === 1) { r = q; g = 1; b = 0; }
    else if (i % 6 === 2) { r = 0; g = 1; b = t; }
    else if (i % 6 === 3) { r = 0; g = q; b = 1; }
    else if (i % 6 === 4) { r = t; g = 0; b = 1; }
    else { r = 1; g = 0; b = q; }

    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function ellipsePolygon(cx, cy, rx, ry, angle) {
    const pts = [];
    for (let k = 0; k < 36; k++) {
      const t = 2 * Math.PI * k / 36;
      const ex = rx * Math.cos(t);
      const ey = ry * Math.sin(t);
      const px = cx + ex * Math.cos(angle) - ey * Math.sin(angle);
      const py = cy + ex * Math.sin(angle) + ey * Math.cos(angle);
      pts.push([px, py]);
    }
    return pts;
  }

  // --- Module API ---

  const COLORS = [
    [255, 0, 0],
    [255, 85, 0],
    [255, 170, 0],
    [255, 255, 0],
    [170, 255, 0],
    [85, 255, 0],
    [0, 255, 0],
    [0, 255, 85],
    [0, 255, 170],
    [0, 255, 255],
    [0, 170, 255],
    [0, 85, 255],
    [0, 0, 255],
    [85, 0, 255],
    [170, 0, 255],
    [255, 0, 255],
    [255, 0, 170],
    [255, 0, 85],
  ];

  const LIMBS = [
    [1, 2],
    [1, 5],
    [2, 3],
    [3, 4],
    [5, 6],
    [6, 7],
    [1, 8],
    [8, 9],
    [9, 10],
    [1, 11],
    [11, 12],
    [12, 13],
    [1, 0],
    [0, 14],
    [14, 16],
    [0, 15],
    [15, 17],
  ];

  const HAND_EDGES = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [0, 9], [9, 10], [10, 11], [11, 12],
    [0, 13], [13, 14], [14, 15], [15, 16],
    [0, 17], [17, 18], [18, 19], [19, 20],
  ];

  /**
   * Draw OpenPose keypoints.
   * @param {Object} img - Raster image object with data buffer and width/height.
   * @param {Object} kp - Keypoints: { width, height, body: [18], left: [21], right: [21] }.
   */
  function drawOpenPose(img, kp) {
    const R = need('raster', './raster.js');
    const w = Math.max(4, Math.round(4 * img.height / 512));
    const lw = Math.max(2, Math.round(2 * img.height / 512));
    const hw = Math.max(2, Math.round(3 * img.height / 512));

    // 1. Body limbs
    for (let i = 0; i < LIMBS.length; i++) {
      const [a, b] = LIMBS[i];
      const pa = kp.body[a];
      const pb = kp.body[b];
      if (!pa || !pb) continue;

      const x1 = pa[0], y1 = pa[1];
      const x2 = pb[0], y2 = pb[1];
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      const halfLen = dist / 2;
      const angle = Math.atan2(dy, dx);

      const pts = ellipsePolygon(cx, cy, halfLen, w, angle);
      const col = COLORS[i].map(c => Math.floor(c * 0.6));
      R.fillPolygon(img, pts, col);
    }

    // 2. Body joints
    for (let j = 0; j < 18; j++) {
      const p = kp.body[j];
      if (!p) continue;
      R.fillCircle(img, p[0], p[1], w, COLORS[j]);
    }

    // 3. Hands (left then right)
    // Left hand edges
    for (let i = 0; i < HAND_EDGES.length; i++) {
      const [a, b] = HAND_EDGES[i];
      const pa = kp.left[a];
      const pb = kp.left[b];
      if (!pa || !pb) continue;
      const rgb = hsvToRgb(i / 20, 1, 1);
      R.thickLine(img, pa[0], pa[1], pb[0], pb[1], lw, rgb);
    }
    // Right hand edges
    for (let i = 0; i < HAND_EDGES.length; i++) {
      const [a, b] = HAND_EDGES[i];
      const pa = kp.right[a];
      const pb = kp.right[b];
      if (!pa || !pb) continue;
      const rgb = hsvToRgb(i / 20, 1, 1);
      R.thickLine(img, pa[0], pa[1], pb[0], pb[1], lw, rgb);
    }

    // Hand points
    const handPoints = [...kp.left, ...kp.right];
    for (let i = 0; i < handPoints.length; i++) {
      const p = handPoints[i];
      if (!p) continue;
      R.fillCircle(img, p[0], p[1], hw, [0, 0, 255]);
    }
  }

  const api = {
    COLORS,
    LIMBS,
    HAND_EDGES,
    drawOpenPose,
  };

  if (NS) NS.draw = api;
  else module.exports = api;
})();
