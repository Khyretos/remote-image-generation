const express = require('express');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');
const PC = require('../public/js/pose/posecheck.js');
const FIT = require('../public/js/pose/posefit.js');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function posecheckRouter({ detectUrl = '', fetch: fetchImpl = globalThis.fetch } = {}) {
  const router = express.Router();

  router.get('/pose/check/info', (req, res) => {
    try {
      const hasDetector = !!detectUrl;
      res.json({
        detector: hasDetector,
        tol: 20,
        bones: PC.BONES.map((b) => b.name),
      });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  router.post('/pose/check', async (req, res) => {
    try {
      const body = req.body;
      const pose = body.pose;
      const keypoints = body.keypoints;
      const image = body.image;
      let detected;
      let view;
      let tol = body.tol ?? 20;
      let swap = body.swap;
      let strict = body.strict;

      // 1. Validate pose version
      if (!pose || typeof pose !== 'object' || !pose.version || pose.version !== 1) {
        throw new HttpError(400, 'pose must be a version 1 pose.');
      }

      // 2. Validate tol
      if (typeof tol !== 'number' || !Number.isFinite(tol) || tol < 1 || tol > 90) {
        throw new HttpError(400, 'tol must be a number of degrees from 1 to 90.');
      }

      // 3. Get detected keypoints
      if (keypoints) {
        detected = PC.fromOpenPose(keypoints);
      } else if (image) {
        const match = image.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/s);
        if (!match) {
          throw new HttpError(400, 'image must be a PNG or JPEG data URL.');
        }

        if (!detectUrl) {
          throw new HttpError(503, 'Pose detection is not set up yet (the DWPose model is not installed), so send OpenPose keypoints instead.');
        }

        const base64Data = match[2];
        const r = await fetchImpl(detectUrl + '/pose', {
          method: 'POST',
          headers: { 'Content-Type': match[1] },
          body: Buffer.from(base64Data, 'base64'),
        });

        if (!r.ok) {
          throw new HttpError(502, 'The pose detector failed (HTTP ' + r.status + ').');
        }

        detected = PC.fromOpenPose(await r.json());
      } else {
        throw new HttpError(400, 'Send keypoints (OpenPose JSON) or an image.');
      }

      // 4. Run check
      view = {
        yaw: (body.view && body.view.yaw) || 0,
        pitch: (body.view && body.view.pitch) || 0,
        width: detected.width,
        height: detected.height,
      };

      const w = FK.solve(pose);
      const targetKp = P.keypoints(P.makeView(view, w), w);
      const fitResult = FIT.fit(pose, detected, { view, tol, swap });

      const check = strict
        ? PC.compare(targetKp, detected, { tol, swap, strict: true })
        : fitResult.before;

      const result = {
        pass: check.pass,
        check,
        suggestion: check.pass ? null : { ops: fitResult.ops, pose: fitResult.pose, after: fitResult.after },
        regions: FIT.regions(targetKp, detected, check),
        target: P.openposeJSON(targetKp),
        detected: P.openposeJSON(detected),
      };

      res.json(result);
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  return router;
}

function runCheck(pose, detected, opts = {}) {
  const tol = opts.tol ?? 20;
  const view = {
    yaw: (opts.view && opts.view.yaw) || 0,
    pitch: (opts.view && opts.view.pitch) || 0,
    width: detected.width,
    height: detected.height,
  };
  const w = FK.solve(pose);
  const targetKp = P.keypoints(P.makeView(view, w), w);
  const fitResult = FIT.fit(pose, detected, { view, tol, swap: opts.swap });
  const check = opts.strict
    ? PC.compare(targetKp, detected, { tol, swap: opts.swap, strict: true })
    : fitResult.before;

  return {
    pass: check.pass,
    check,
    suggestion: check.pass ? null : { ops: fitResult.ops, pose: fitResult.pose, after: fitResult.after },
    regions: FIT.regions(targetKp, detected, check),
    target: P.openposeJSON(targetKp),
    detected: P.openposeJSON(detected),
  };
}

module.exports = { posecheckRouter, runCheck };
