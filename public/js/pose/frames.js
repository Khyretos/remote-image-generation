(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});
  const need = (name, file) => (NS ? NS[name] : require(file));

  // --- fitView ---
  function fitView(clip, opts) {
    const A = need('anim', './anim.js');
    const FK = need('fk', './fk.js');
    const P = need('project', './project.js');
    
    const o = { width: 256, height: 384, yaw: 0, pitch: 0, pad: 0.08, ...opts };
    
    const all = {};
    for (const t of A.frameTimes(clip)) {
      const w = FK.solve(A.sample(clip, t));
      for (const [name, p] of Object.entries(w.pos)) {
        all[t + ':' + name] = p;
      }
    }
    
    return P.makeView({ width: o.width, height: o.height, yaw: o.yaw, pitch: o.pitch, pad: o.pad }, { pos: all });
  }

  // --- sequence ---
  function sequence(clip, opts) {
    const A = need('anim', './anim.js');
    const FK = need('fk', './fk.js');
    const P = need('project', './project.js');
    
    const view = fitView(clip, opts);
    return A.frameTimes(clip).map((t) => ({
      t,
      keypoints: P.keypoints(view, FK.solve(A.sample(clip, t)))
    }));
  }

  // --- strip ---
  function strip(clip, opts) {
    const A = need('anim', './anim.js');
    const FK = need('fk', './fk.js');
    const P = need('project', './project.js');
    const R = need('raster', './raster.js');
    const D = need('draw-openpose', './draw-openpose.js');
    
    const seq = sequence(clip, opts);
    const cols = opts.cols || seq.length;
    const rows = Math.ceil(seq.length / cols);
    
    const o = { width: 256, height: 384, yaw: 0, pitch: 0, pad: 0.08, ...opts };
    const img = R.create(o.width * cols, o.height * rows);
    
    for (let i = 0; i < seq.length; i++) {
      const cell = R.create(o.width, o.height);
      D.drawOpenPose(cell, seq[i].keypoints);
      
      const ox = (i % cols) * o.width;
      const oy = Math.floor(i / cols) * o.height;
      
      for (let y = 0; y < o.height; y++) {
        const srcStart = (y * o.width * 4);
        const dstStart = ((oy + y) * img.width + ox) * 4;
        img.data.set(cell.data.subarray(srcStart, srcStart + o.width * 4), dstStart);
      }
    }
    
    return img;
  }

  const api = {
    fitView,
    sequence,
    strip
  };

  if (NS) NS.frames = api; else module.exports = api;
})();
