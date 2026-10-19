// STU-PE3: tools/posecheck-cli.js, the pose check without the browser, for scripts and agents (Claude, a local model):
// exit 0 = passes, 2 = does not pass (the report has the fix), 1 = error (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');
const { main } = require('../tools/posecheck-cli.js');

const run = (argv) => {
  let out = '', err = '';
  const code = main(argv, { out: (s) => { out += s; }, err: (s) => { err += s; } });
  return { code, out, err };
};
const withJoints = (pose, joints) => ({ ...pose, joints: { ...pose.joints, ...joints } });
const T = withJoints(FK.defaultPose(), { l_shoulder: { bend: 0, side: 80, twist: 0 } });
const WRONG = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
const openpose = (pose) => { const w = FK.solve(pose); return P.openposeJSON(P.keypoints(P.makeView({ width: 512, height: 768 }, w), w)); };

function files() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'posecheck-cli-'));
  const put = (name, v) => { fs.writeFileSync(path.join(dir, name), JSON.stringify(v)); return path.join(dir, name); };
  return { dir, put };
}

test('a matching image: exit 0 and a report that passes', () => {
  const { put } = files();
  const r = run(['--pose', put('pose.json', T), '--keypoints', put('kp.json', openpose(T))]);
  assert.strictEqual(r.code, 0, r.err);
  const j = JSON.parse(r.out);
  assert.deepStrictEqual(Object.keys(j), ['pass', 'worst', 'bones', 'ops', 'regions']);
  assert.strictEqual(j.pass, true);
  assert.deepStrictEqual(j.ops, []);
  assert.strictEqual(j.bones.length, 10);
});

test('a wrong arm: exit 2, the ops in the report, and --out writes the fixed pose', () => {
  const { dir, put } = files();
  const out = path.join(dir, 'fixed.json');
  // a saved pose file ({id, pose}) works as well as a bare pose; the ComfyUI list form of the keypoints too
  const r = run(['--pose', put('saved.json', { id: 'x', pose: T }), '--keypoints', put('kp.json', [openpose(WRONG)]), '--out', out]);
  assert.strictEqual(r.code, 2, r.err);
  const j = JSON.parse(r.out);
  assert.strictEqual(j.pass, false);
  assert.strictEqual(j.worst, 'l_upper_arm');
  assert.deepStrictEqual(j.ops.map((o) => o.joint), ['l_shoulder']);
  assert.ok(j.regions.length >= 1);
  const fixed = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(fixed.version, 1);
  assert.ok(r.err.includes(out));
  // the fixed pose passes
  const again = run(['--pose', out, '--keypoints', path.join(dir, 'kp.json')]);
  assert.strictEqual(again.code, 0, again.out);
});

test('--tol, --yaw and --strict', () => {
  const { put } = files();
  const kp = put('kp.json', openpose(WRONG));
  assert.strictEqual(run(['--pose', put('p.json', T), '--keypoints', kp, '--tol', '80']).code, 0);
  const missing = openpose(T);
  missing.people[0].pose_keypoints_2d[7 * 3 + 2] = 0;
  const m = put('m.json', missing);
  assert.strictEqual(run(['--pose', put('p2.json', T), '--keypoints', m]).code, 0);
  assert.strictEqual(run(['--pose', put('p3.json', T), '--keypoints', m, '--strict']).code, 2);
  assert.strictEqual(run(['--pose', put('p4.json', T), '--keypoints', put('k2.json', openpose(T)), '--yaw', '10']).code, 0);
});

test('errors go to stderr with exit code 1', () => {
  const { put } = files();
  let r = run(['--keypoints', put('kp.json', openpose(T))]);
  assert.deepStrictEqual([r.code, r.err.trim()], [1, 'error: --pose and --keypoints are required.']);
  r = run(['--pose', put('p.json', T), '--keypoints', put('none.json', { canvas_width: 1, canvas_height: 1, people: [] })]);
  assert.deepStrictEqual([r.code, r.err.trim()], [1, 'error: No person in the keypoints.']);
  r = run(['--pose', put('p2.json', T), '--keypoints', put('k.json', openpose(T)), '--tol', '0']);
  assert.deepStrictEqual([r.code, r.err.trim()], [1, 'error: --tol must be a number of degrees from 1 to 90.']);
  r = run(['--colour', 'red']);
  assert.deepStrictEqual([r.code, r.err.trim()], [1, 'error: unknown flag --colour']);
  r = run(['--pose', '/nonexistent/p.json', '--keypoints', '/nonexistent/k.json']);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /^error: cannot read \/nonexistent\/p\.json/);
});
