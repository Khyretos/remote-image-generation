(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});

  const CONTACT = { version: 1, root: { pos: [0, 0, 0.895] }, joints: {
    l_hip: { bend: 25 }, l_knee: { bend: -5 }, l_ankle: { bend: -10 },
    r_hip: { bend: -15 }, r_knee: { bend: -15 }, r_ankle: { bend: 10 },
    l_shoulder: { bend: -20 }, r_shoulder: { bend: 20 }, l_elbow: { bend: 10 }, r_elbow: { bend: 25 },
    spine: { twist: 4 }, chest: { twist: -8 }
  }};

  const PASSING = { version: 1, root: { pos: [0, 0, 0.95] }, joints: {
    l_hip: { bend: 0 }, l_knee: { bend: -5 }, l_ankle: { bend: 0 },
    r_hip: { bend: 25 }, r_knee: { bend: -50 }, r_ankle: { bend: 15 },
    l_shoulder: { bend: 0 }, r_shoulder: { bend: 0 }, l_elbow: { bend: 15 }, r_elbow: { bend: 15 }
  }};

  function mirrored(pose) {
    const result = {
      version: pose.version,
      root: { ...pose.root },
      joints: {}
    };

    for (const name in pose.joints) {
      const j = pose.joints[name];
      let newName = name;
      let isCentre = false;

      if (name.startsWith('l_')) {
        newName = 'r_' + name.slice(2);
      } else if (name.startsWith('r_')) {
        newName = 'l_' + name.slice(2);
      } else {
        isCentre = true;
      }

      result.joints[newName] = {
        bend: j.bend || 0,
        side: isCentre ? -(j.side || 0) || 0 : (j.side || 0),
        twist: isCentre ? -(j.twist || 0) || 0 : (j.twist || 0)
      };
    }

    return result;
  }

  const CLIPS = {
    walk: {
      version: 1,
      fps: 24,
      length: 1,
      loop: true,
      keys: [
        { t: 0, pose: CONTACT, ease: 'linear' },
        { t: 0.25, pose: PASSING, ease: 'linear' },
        { t: 0.5, pose: mirrored(CONTACT), ease: 'linear' },
        { t: 0.75, pose: mirrored(PASSING), ease: 'linear' }
      ]
    }
  };

  const NAMES = Object.keys(CLIPS);

  if (NS) {
    NS.clips = { CLIPS, NAMES, mirrored };
  } else {
    module.exports = { CLIPS, NAMES, mirrored };
  }
})();
