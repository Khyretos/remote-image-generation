(function () {
  'use strict';
  const NS = typeof module === 'object' && module.exports ? null : (globalThis.KKPose = globalThis.KKPose || {});

  // --- Quaternion helpers [x, y, z, w] ---
  function identity() {
    return [0, 0, 0, 1];
  }

  function normalize(q) {
    const lenSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
    if (lenSq < 1e-24) {
      return [0, 0, 0, 1];
    }
    const l = Math.sqrt(lenSq);
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }

  function fromAxisAngle(axis, deg) {
    const u = axis.map((v) => v / Math.hypot(axis[0], axis[1], axis[2]));
    const h = deg * Math.PI / 360;
    const s = Math.sin(h);
    const c = Math.cos(h);
    return [u[0] * s, u[1] * s, u[2] * s, c];
  }

  function toMat(q) {
    const qn = normalize(q);
    const xx = qn[0] * qn[0];
    const yy = qn[1] * qn[1];
    const zz = qn[2] * qn[2];
    const xy = qn[0] * qn[1];
    const xz = qn[0] * qn[2];
    const yz = qn[1] * qn[2];
    const xw = qn[0] * qn[3];
    const yw = qn[1] * qn[3];
    const zw = qn[2] * qn[3];

    return [
      1 - 2 * (yy + zz),
      2 * (xy - zw),
      2 * (xz + yw),
      2 * (xy + zw),
      1 - 2 * (xx + zz),
      2 * (yz - xw),
      2 * (xz - yw),
      2 * (yz + xw),
      1 - 2 * (xx + yy)
    ];
  }

  function fromMat(M) {
    const m00 = M[0], m01 = M[1], m02 = M[2];
    const m10 = M[3], m11 = M[4], m12 = M[5];
    const m20 = M[6], m21 = M[7], m22 = M[8];

    const tr = m00 + m11 + m22;

    if (tr > 0) {
      const s = 2 * Math.sqrt(tr + 1);
      return normalize([
        (m21 - m12) / s,
        (m02 - m20) / s,
        (m10 - m01) / s,
        s / 4
      ]);
    } else if (m00 > m11 && m00 > m22) {
      const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
      return normalize([
        s / 4,
        (m01 + m10) / s,
        (m02 + m20) / s,
        (m21 - m12) / s
      ]);
    } else if (m11 > m22) {
      const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
      return normalize([
        (m01 + m10) / s,
        s / 4,
        (m12 + m21) / s,
        (m02 - m20) / s
      ]);
    } else {
      const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
      return normalize([
        (m02 + m20) / s,
        (m12 + m21) / s,
        s / 4,
        (m10 - m01) / s
      ]);
    }
  }

  function mul(a, b) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz
    ];
  }

  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

    if (d < 0) {
      b = b.map((x) => -x);
      d = -d;
    }

    if (d > 0.9995) {
      const diff = [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]];
      return normalize([a[0] + t * diff[0], a[1] + t * diff[1], a[2] + t * diff[2], a[3] + t * diff[3]]);
    }

    const th = Math.acos(d);
    const sinTh = Math.sin(th);
    const sa = Math.sin((1 - t) * th) / sinTh;
    const sb = Math.sin(t * th) / sinTh;

    const saA = [sa * a[0], sa * a[1], sa * a[2], sa * a[3]];
    const sbB = [sb * b[0], sb * b[1], sb * b[2], sb * b[3]];

    return normalize(saA.map((v, i) => v + sbB[i]));
  }

  const api = {
    identity,
    normalize,
    fromAxisAngle,
    toMat,
    fromMat,
    mul,
    slerp
  };

  if (NS) NS.quat = api; else module.exports = api;
})();
