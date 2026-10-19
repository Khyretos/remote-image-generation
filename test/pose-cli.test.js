// STU-PE1: tools/pose-cli.js, the pose ops and renders without the browser (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../tools/pose-cli.js');

const run = argv => {
  let out = '', err = '';
  const code = main(argv, { out: s => { out += s; }, err: s => { err += s; } });
  return { code, out, err };
};

test('an inline op on the rest pose prints the pose and notes', () => {
  const r = run(['--op', '{"op":"set_joint","joint":"r_knee","bend":20}']);
  assert.strictEqual(r.code, 0, r.err);
  const j = JSON.parse(r.out);
  assert.deepStrictEqual(j.pose.joints, {});
  assert.deepStrictEqual(j.notes, ['r_knee bend 20 limited to 0']);
});

test('--pose, --ops and --out write the pose and its pictures', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pose-cli-'));
  fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify({ id: 'x', pose: { version: 1, root: { pos: [0, 0, 0.95] }, joints: { l_elbow: { bend: 40, side: 0, twist: 0 } } } }));
  fs.writeFileSync(path.join(dir, 'ops.json'), JSON.stringify([{ op: 'curl_finger', hand: 'l', finger: 'all', amount: 1 }]));
  const out = path.join(dir, 'out');
  const r = run(['--pose', path.join(dir, 'in.json'), '--ops', path.join(dir, 'ops.json'), '--out', out, '--width', '128', '--height', '192', '--yaw', '30']);
  assert.strictEqual(r.code, 0, r.err);
  const pose = JSON.parse(fs.readFileSync(path.join(out, 'pose.json'), 'utf8'));
  assert.strictEqual(pose.joints.l_elbow.bend, 40);
  assert.strictEqual(pose.joints.l_index_pip.bend, 110);
  assert.strictEqual(fs.readFileSync(path.join(out, 'openpose.png')).readUInt32BE(16), 128);
  assert.strictEqual(fs.readFileSync(path.join(out, 'depth.png')).readUInt32BE(20), 192);
  assert.strictEqual(fs.readFileSync(path.join(out, 'parts.png')).readUInt32BE(16), 128); // STU-PE3
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(out, 'keypoints.json'), 'utf8')).canvas_height, 192);
  assert.ok(r.err.includes(path.join(out, 'openpose.png')));
});

test('errors go to stderr with exit code 1', () => {
  let r = run(['--op', '{"op":"fly"}']);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /^error: Unknown op "fly"/);
  r = run(['--colour', 'red']);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.err.trim(), 'error: unknown flag --colour');
});
