// STU-PE2 Blender check, step 1: export a clip as BVH and .glb and write where every joint should be at each frame
// (Studio coordinates: Z-up, the figure faces -Y; Blender's importers turn both files into exactly these axes).
// usage: node test/blender/expect.js <clip.json | walk> <out dir>
const fs = require('node:fs');
const path = require('node:path');
const FK = require('../../public/js/pose/fk.js');
const A = require('../../public/js/pose/anim.js');
const BVH = require('../../public/js/pose/bvh.js');
const GL = require('../../public/js/pose/gltf.js');

const [src, out] = process.argv.slice(2);
const clip = src === 'walk' ? require('../../public/js/pose/clips.js').CLIPS.walk : JSON.parse(fs.readFileSync(src, 'utf8'));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'clip.bvh'), BVH.toBVH(clip));
fs.writeFileSync(path.join(out, 'clip.glb'), GL.toGLB(clip));
const names = BVH.jointNames(false);
const frames = A.frameTimes(clip).map((t, i) => {
  const w = FK.solve(A.sample(clip, t));
  return { frame: i, t, joints: Object.fromEntries(names.map((n) => [n, w.pos[n]])) };
});
fs.writeFileSync(path.join(out, 'expect.json'), JSON.stringify({ fps: clip.fps, frames }));
console.log(`wrote ${out}/clip.bvh, clip.glb and expect.json (${frames.length} frames, ${names.length} joints)`);
