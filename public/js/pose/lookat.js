(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});
  const need = (name, file) => (NS ? NS[name] : require(file));

  // --- lookAt implementation ---
  function lookAt(pose, op) {
    const V = need('vec', './vec.js');
    const FK = need('fk', './fk.js');

    let yaw = 0;
    let pitch = 0;

    if (Array.isArray(op.target) && op.target.length === 3) {
      const w = FK.solve(pose);
      const chestFrame = V.transpose(w.rot.chest);
      const headPos = w.pos.head;
      const target = op.target;
      const dl = V.matVec(chestFrame, V.norm(V.sub(target, headPos)));

      yaw = Math.atan2(dl[0], -dl[1]) * (180 / Math.PI);
      pitch = Math.asin(Math.max(-1, Math.min(1, dl[2]))) * (180 / Math.PI);
    } else if (typeof op.yaw === 'number' && typeof op.pitch === 'number') {
      yaw = op.yaw;
      pitch = op.pitch;
    } else {
      throw new Error('look_at needs a target [x,y,z] or yaw and pitch.');
    }

    const getSide = (name) => {
      const j = pose.joints[name];
      return j && j.side !== undefined ? j.side : 0;
    };

    const neckSide = getSide('neck');
    const headSide = getSide('head');

    const neckBend = (-0.4 * pitch) || 0;
    const neckSideVal = neckSide || 0;
    const neckTwist = (0.4 * yaw) || 0;

    const headBend = (-0.6 * pitch) || 0;
    const headSideVal = headSide || 0;
    const headTwist = (0.6 * yaw) || 0;

    // Apply the calculated rotations to the head joint
    // The head should follow the target direction with proper orientation
    return {
      joints: {
        neck: { bend: neckBend, side: neckSideVal, twist: neckTwist },
        head: { 
          bend: headBend, 
          side: headSideVal, 
          twist: headTwist
        }
      }
    };
  }

  const api = {
    lookAt
  };

  if (NS) NS.lookat = api; else module.exports = api;
})();
