// STU-R2: the Refine form -> a Kompanion refine run (type, prompt, params, rating); refuses what a step cannot take.
const ACTIONS = {
  '4k': {
    type: 'refine-4k',
    prompt: 'same picture',
    params: { size: [2048, 4096, 'int'] },
    mask: false,
    face: false,
    rating: false
  },
  change: {
    type: 'refine-change',
    prompt: null,
    params: { strength: [0.2, 1, 'float'], keep: [0, 1, 'float'] },
    mask: false,
    face: false,
    rating: true
  },
  repaint: {
    type: 'refine-repaint',
    prompt: null,
    params: { strength: [0.3, 1, 'float'] },
    mask: true,
    face: true,
    rating: true
  },
  chibi: {
    type: 'refine-chibi',
    prompt: 'chibi version',
    params: { likeness: [0, 1, 'float'] },
    mask: false,
    face: false,
    rating: true
  },
  parts: {
    type: 'refine-parts',
    prompt: 'parts',
    params: { head: [0, 400, 'int'] },
    mask: false,
    face: false,
    rating: false
  }
};

function refineRequest(body, { hasMask, hasFace }) {
  const a = Object.prototype.hasOwnProperty.call(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!a) throw new Error('Pick what to do with the picture.');

  let prompt = String(body.prompt ?? '').trim();
  if (prompt.length > 2000) throw new Error('Keep the description under 2000 characters.');
  if (!prompt) {
    if (a.prompt === null) throw new Error('Say what should change.');
    prompt = a.prompt;
  }

  if (a.mask && !hasMask) throw new Error('Paint the area to change.');
  if (!a.mask && hasMask) throw new Error('Only Repaint takes a painted area.');
  if (!a.face && hasFace) throw new Error('Only Repaint takes a face photo.');

  const params = {};
  for (const [key, [lo, hi, kind]] of Object.entries(a.params)) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < lo || n > hi || (kind === 'int' && !Number.isInteger(n))) {
      throw new Error(`${key} must be between ${lo} and ${hi}.`);
    }
    params[key] = n;
  }

  let rating;
  if (a.rating) {
    rating = ['general', 'sensitive', 'questionable', 'explicit'].includes(body.rating) ? body.rating : 'general';
    if (body.action === 'chibi' && !['general', 'sensitive'].includes(rating)) {
      throw new Error('Chibi comes in general or sensitive only.');
    }
  }

  return { type: a.type, prompt, params, rating };
}

module.exports = { refineRequest, ACTIONS };
