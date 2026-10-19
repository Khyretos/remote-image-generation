(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});
  const need = (name, file) => (NS ? NS[name] : require(file));

  // STU-PE3: part-colour map of the mannequin.
  // Each body part is one flat colour; nearest shape wins per pixel.
  // Pixels with no shape stay as they are (black background).

  const PARTS = [
    { part: 'head', label: 'Head', rgb: [230, 25, 75] },
    { part: 'neck', label: 'Neck', rgb: [245, 130, 48] },
    { part: 'chest', label: 'Chest', rgb: [255, 225, 25] },
    { part: 'abdomen', label: 'Belly', rgb: [210, 245, 60] },
    { part: 'pelvis', label: 'Hips', rgb: [170, 110, 40] },
    { part: 'l_upper_arm', label: 'Left upper arm', rgb: [0, 130, 200] },
    { part: 'l_forearm', label: 'Left forearm', rgb: [70, 240, 240] },
    { part: 'l_hand', label: 'Left hand', rgb: [0, 0, 128] },
    { part: 'r_upper_arm', label: 'Right upper arm', rgb: [240, 50, 230] },
    { part: 'r_forearm', label: 'Right forearm', rgb: [250, 190, 212] },
    { part: 'r_hand', label: 'Right hand', rgb: [145, 30, 180] },
    { part: 'l_thigh', label: 'Left thigh', rgb: [60, 180, 75] },
    { part: 'l_shin', label: 'Left shin', rgb: [170, 255, 195] },
    { part: 'l_foot', label: 'Left foot', rgb: [128, 128, 0] },
    { part: 'r_thigh', label: 'Right thigh', rgb: [128, 0, 0] },
    { part: 'r_shin', label: 'Right shin', rgb: [255, 215, 180] },
    { part: 'r_foot', label: 'Right foot', rgb: [128, 128, 128] }
  ];

  function colorOf(part) {
    for (const p of PARTS) {
      if (p.part === part) return p.rgb;
    }
    return null;
  }

  function render(view, w, img) {
    const DEPTH = need('depth', './depth.js');
    const shapes = DEPTH.toScreenShapes(view, w);
    const zbuf = new Float64Array(img.width * img.height).fill(-Infinity);
    const owner = new Int32Array(img.width * img.height).fill(-1);

    for (let iShape = 0; iShape < shapes.length; iShape++) {
      const s = shapes[iShape];
      const x0 = Math.max(0, Math.floor(s.box[0]));
      const x1 = Math.min(img.width - 1, Math.ceil(s.box[1]));
      const y0 = Math.max(0, Math.floor(s.box[2]));
      const y1 = Math.min(img.height - 1, Math.ceil(s.box[3]));

      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const t = DEPTH.hit(s, px + 0.5, py + 0.5);
          const i = py * img.width + px;
          if (t > zbuf[i]) {
            zbuf[i] = t;
            owner[i] = iShape;
          }
        }
      }
    }

    for (let i = 0; i < owner.length; i++) {
      if (owner[i] !== -1) {
        const col = colorOf(shapes[owner[i]].part);
        if (col !== null) {
          const idx = i * 4;
          img.data[idx] = col[0];
          img.data[idx + 1] = col[1];
          img.data[idx + 2] = col[2];
          img.data[idx + 3] = 255;
        }
      }
    }

    return img;
  }

  function legend(img) {
    const counts = {};
    for (const p of PARTS) {
      counts[p.part] = 0;
    }

    for (let i = 0; i < img.data.length; i += 4) {
      const r = img.data[i];
      const g = img.data[i + 1];
      const b = img.data[i + 2];
      let found = false;
      for (const p of PARTS) {
        if (r === p.rgb[0] && g === p.rgb[1] && b === p.rgb[2]) {
          counts[p.part]++;
          found = true;
          break;
        }
      }
      if (!found) {
        // Background or unknown part, ignore
      }
    }

    const result = [];
    for (const p of PARTS) {
      if (counts[p.part] > 0) {
        result.push({ part: p.part, label: p.label, rgb: p.rgb, pixels: counts[p.part] });
      }
    }

    return result;
  }

  const api = { PARTS, colorOf, render, legend };
  if (NS) NS.partmap = api; else module.exports = api;
})();
